// The anonymous visitor id is issued by the server as an HttpOnly cookie, which the browser
// sends automatically. Nothing is written to browser storage. If cookies are unavailable
// (e.g. a sandboxed preview frame) the id the server returns is held in memory and echoed
// back, so preferences work for the session but won't survive a reload.
let memory: string | null = null;

export function visitorHeaders(): Record<string, string> {
  return memory ? { "X-Tiny-Visitor": memory } : {};
}

export function rememberVisitor(res: Response) {
  if (memory) return; // first id wins
  const id = res.headers.get("X-Tiny-Visitor");
  if (id && /^[A-Za-z0-9_-]{16,64}$/.test(id)) memory = id;
}
