import { useEffect, useRef, useState, type ReactNode } from "react";

/** Horizontal chip row that fades its right edge while more chips are off-screen, so nothing looks cut off. */
export function ScrollRow({ children, className = "", ...rest }: { children: ReactNode; className?: string; "data-testid"?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    return () => { el.removeEventListener("scroll", update); ro?.disconnect(); };
  }, [children]);

  return (
    <div
      ref={ref}
      className={`flex gap-2 overflow-x-auto no-scrollbar ${className}`}
      style={more ? { WebkitMaskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent)", maskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent)" } : undefined}
      {...rest}
    >
      {children}
    </div>
  );
}
