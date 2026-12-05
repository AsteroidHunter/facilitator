// the routing table of root S9 as four functions: where each navigation or new
// window the page starts goes. the app's own navigations (its status page, its
// loads of / and /page, the blank page at quit) never pass through here
function parse(url: string): URL | null {
  try { return new URL(url); } catch (e) { return null; }
}
const web: (u: URL | null) => boolean = u => !!u && (u.protocol === "http:" || u.protocol === "https:");

// a top-level navigation in the board window (will-navigate, will-redirect)
function boardNavigation(url: string, origin: string | null): Verdict {
  const u = parse(url);
  if (u && u.origin === origin) return { action: "allow" };
  if (web(u)) return { action: "outside" };
  return { action: "deny", why: "scheme" };                 // file:, data:, javascript:, others
}

// a new window the board asks for (setWindowOpenHandler)
function boardNewWindow(url: string, frameName: string, origin: string | null): Verdict {
  const u = parse(url);
  // the spotify sign-in popup, recognised by its window name (app/index.html,
  // "spotify-connect") and an address on accounts.spotify.com or the board itself
  // (its return, and 5.6)
  if (frameName === "spotify-connect" && u &&
      (u.origin === "https://accounts.spotify.com" || u.origin === origin))
    return { action: "popup" };
  // tab tear-out (app/index.html and app/page.html, a project dragged out) is out of scope
  if (u && u.origin === origin && (u.pathname === "/" || u.pathname === "/page") && u.searchParams.has("project"))
    return { action: "deny", why: "tear-out" };
  if (web(u)) return { action: "outside" };
  return { action: "deny", why: "scheme" };
}

// a top-level navigation inside the spotify popup: https anywhere, and back to the board
function popupNavigation(url: string, origin: string | null): Verdict {
  const u = parse(url);
  if (u && (u.protocol === "https:" || u.origin === origin)) return { action: "allow" };
  if (web(u)) return { action: "outside" };
  return { action: "deny", why: "scheme" };
}

// a new window the popup asks for
function popupNewWindow(url: string): Verdict {
  return web(parse(url)) ? { action: "outside" } : { action: "deny", why: "scheme" };
}

// what a log line may say about a url: its scheme, nothing more. which site someone
// opened is theirs, so a host is never written (root S13; the board's own rule since
// it writes website hosts as a type, a count or a fixed word)
function describe(url: string): { scheme: string | null } {
  const u = parse(url);
  return { scheme: u ? u.protocol.replace(/:$/, "") : null };
}

module.exports = { boardNavigation, boardNewWindow, popupNavigation, popupNewWindow, describe } satisfies Api;
export type Api = { boardNavigation: typeof boardNavigation; boardNewWindow: typeof boardNewWindow; popupNavigation: typeof popupNavigation; popupNewWindow: typeof popupNewWindow; describe: typeof describe };
