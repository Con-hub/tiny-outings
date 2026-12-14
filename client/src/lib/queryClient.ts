import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { visitorHeaders, rememberVisitor } from "./visitor";

const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const res = await fetch(`${API_BASE}${url}`, {
    method,
    // No credentials mode: the published site is same-origin (cookie sent automatically); a
    // cross-origin preview would otherwise fail CORS. The in-memory id header covers that case.
    headers: { ...visitorHeaders(), ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
    keepalive: true, // lets a save finish even if the page is reloaded straight after
  });

  rememberVisitor(res);
  await throwIfResNotOk(res);
  return res;
}

function buildQueryUrl(queryKey: readonly unknown[]): string {
  let path = "";
  for (const part of queryKey) {
    const s = String(part);
    if (!path) path = s;
    else if (s.startsWith("?")) path += s;
    else path += "/" + s.replace(/^\/+/, "");
  }
  return path;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(`${API_BASE}${buildQueryUrl(queryKey)}`, { headers: visitorHeaders() });
    rememberVisitor(res);

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
