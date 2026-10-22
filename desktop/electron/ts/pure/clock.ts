// which board events start the usable clock, and with which trigger (root S13): the
// first main-frame commit of / is launch, every later one is reload; a commit of
// /page or about:blank starts nothing; the window shown again after the app's own
// Close hid it is reopen
function parse(url: string): URL | null {
  try { return new URL(url); } catch (e) { return null; }
}

function triggerFor(event: UsableEvent, state: { boardCommitted?: boolean }, origin: string): "launch" | "reload" | "reopen" | null {
  if (event.type === "commit") {
    const u = parse(event.url);
    if (!u || u.origin !== origin || u.pathname !== "/") return null;
    return state.boardCommitted ? "reload" : "launch";
  }
  if (event.type === "shown") return event.wasClosed ? "reopen" : null;
  return null;
}

module.exports = { triggerFor } satisfies Api;
export type Api = { triggerFor: typeof triggerFor };
