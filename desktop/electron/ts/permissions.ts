// the permission allowlist (root S10, S11, S16). electron approves every request
// when no handler is set, so both handlers are set: the board's origin may write to
// the clipboard (the copy buttons) and go full screen (a video's own button), and
// nothing else, and no other page may do even that. the board's origin is read at
// each request, since a board moved to another pair answers on another address
const ALLOWED = new Set(["clipboard-sanitized-write", "fullscreen"]);

function allowed(permission: string, url: string, origin: string | null): boolean {
  try {
    return ALLOWED.has(permission) && !!origin && new URL(url).origin === origin;
  } catch (e) {
    return false;
  }
}

// origin: the board's address now, a function
function installPermissions(ses: Electron.Session, origin: () => string | null) {
  ses.setPermissionRequestHandler((wc, permission, callback, details) =>
    callback(allowed(permission, (details && details.requestingUrl) || "", origin())));
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => allowed(permission, requestingOrigin, origin()));
}

module.exports = { ALLOWED, allowed, installPermissions } satisfies Api;
export type Api = { ALLOWED: typeof ALLOWED; allowed: typeof allowed; installPermissions: typeof installPermissions };
