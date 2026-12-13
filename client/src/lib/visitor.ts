// Anonymous visitor token. Random, generated in this browser, never tied to a name,
// email or account. Stored only in this browser's own storage when available;
// otherwise it lives in memory for the session (preferences then won't persist).
const KEY = "tiny-outings.visitor";
let memory: string | null = null;

function randomId(): string {
  const c: Crypto | undefined = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes); else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

export function getVisitorId(): string {
  if (memory) return memory;
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored && /^[A-Za-z0-9_-]{16,64}$/.test(stored)) { memory = stored; return stored; }
    const id = randomId();
    window.localStorage.setItem(KEY, id);
    memory = id;
    return id;
  } catch {
    memory = randomId();
    return memory;
  }
}
