// the routing table of root S9 attached to electron: the board window's new windows
// and navigations, the spotify popup (a child window that keeps its opener), and
// downloads. every other web address opens outside: in the default browser, or, in
// agent runs, as a line in FACILITATOR_APP_OPEN_LOG and nothing else. a log line says
// a url's scheme and why, never its host. origin is a function, the board's address
// at the moment a verdict is asked, which a board moved to another pair changes
const fs: typeof import("node:fs") = require("node:fs");
const { Menu, app, clipboard, shell }: typeof import("electron") = require("electron");
const { boardNavigation, boardNewWindow, popupNavigation, popupNewWindow, describe }: import("./pure/routing").Api = require("./pure/routing");
const { downloadVerdict, savePath }: import("./pure/downloads").Api = require("./pure/downloads");
const { popupOptions }: import("./pure/window-options").Api = require("./pure/window-options");
const { contextMenuItems }: import("./pure/context-menu").Api = require("./pure/context-menu");

function createOpenOutside({ openLog, log }: { openLog: string; log: Logger }): OpenOutside {
  return function openOutside(url, why, kind = "open-outside") {
    const d = describe(url);
    if (d.scheme !== "http" && d.scheme !== "https") return;   // only web addresses ever leave
    log({ kind, why, scheme: d.scheme });
    if (openLog) {
      try { fs.appendFileSync(openLog, url + "\n"); } catch (e) { /* the log is the test's */ }
    } else {
      shell.openExternal(url).catch(() => {});
    }
  };
}

function attachContextMenu(win: Electron.BrowserWindow, wc: Electron.WebContents) {
  wc.on("context-menu", (event, params) => {
    const items = contextMenuItems(params, {
      replaceMisspelling: word => wc.replaceMisspelling(word),
      copyLink: url => { clipboard.writeText(url).catch(() => {}); },
    });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

function denyNavigation(details: NavigationDetails, verdict: Verdict, openOutside: OpenOutside, log: Logger, why: string) {
  if (verdict.action === "allow") return;
  details.preventDefault();
  if (verdict.action === "outside") openOutside(details.url, why);
  else log({ kind: "nav-denied", why: verdict.why, ...describe(details.url) });
}

function wirePopup(popup: Electron.BrowserWindow, url: string, { origin, openOutside, log }: RouteWiring) {
  const wc = popup.webContents;
  log({ kind: "popup", event: "opened", why: "spotify" });
  const onNav: (details: NavigationDetails) => void = details => {
    if (!details.isMainFrame) return;
    denyNavigation(details, popupNavigation(details.url, origin()), openOutside, log, "popup-navigation");
  };
  wc.on("will-navigate", onNav);
  wc.on("will-redirect", onNav);
  wc.setWindowOpenHandler(details => {
    const verdict = popupNewWindow(details.url);
    if (verdict.action === "outside") openOutside(details.url, "popup-new-window");
    else log({ kind: "nav-denied", why: verdict.why, ...describe(details.url) });
    return { action: "deny" };
  });
  wc.on("render-process-gone", () => { if (!popup.isDestroyed()) popup.close(); });
  attachContextMenu(popup, wc);
  popup.on("closed", () => log({ kind: "popup", event: "closed", why: "spotify" }));
}

function wireBoard(win: Electron.BrowserWindow, { origin, openOutside, log, background = false }: RouteWiring & { background?: boolean }) {
  const wc = win.webContents;
  wc.setWindowOpenHandler(details => {
    const verdict = boardNewWindow(details.url, details.frameName, origin());
    if (verdict.action === "popup")
      return { action: "allow", overrideBrowserWindowOptions: popupOptions(win, background) };
    if (verdict.action === "outside") openOutside(details.url, "new-window");
    else log({ kind: "nav-denied", why: verdict.why, ...describe(details.url) });
    return { action: "deny" };
  });
  // only the main frame's navigations are the board's: the magic box shows websites
  // and the narrow phone view in frames, and those load where they are
  const onNav: (details: NavigationDetails) => void = details => {
    if (!details.isMainFrame) return;
    denyNavigation(details, boardNavigation(details.url, origin()), openOutside, log, "navigation");
  };
  wc.on("will-navigate", onNav);
  wc.on("will-redirect", onNav);
  wc.on("did-create-window", (popup, details) => {
    wirePopup(popup, details.url, { origin, openOutside, log });
    if (background && !popup.isDestroyed()) popup.showInactive();
  });
  attachContextMenu(win, wc);
}

// a download the board makes itself (the token chart's picture) is saved into the
// Downloads folder, or FACILITATOR_APP_DOWNLOAD_DIR in agent runs; a web address is
// handed outside, so the default browser downloads it as it does today
function wireDownloads(ses: Electron.Session, { origin, openOutside, log, folder = "", isBoard = () => false }: DownloadWiring) {
  ses.on("will-download", (event, item, wc) => {
    const url = item.getURL();
    const { scheme } = describe(url);
    const verdict = downloadVerdict(url, origin(), isBoard(wc));
    if (verdict.action === "save") {
      let target;
      try {
        const dir = folder || app.getPath("downloads");
        target = savePath(dir, item.getFilename());
        item.setSavePath(target);
      } catch (e) {
        event.preventDefault();
        log({ kind: "download", scheme, state: "unwritable", level: "error" });
        return;
      }
      log({ kind: "download", scheme, state: "started" });
      item.once("done", (e, state) => log({ kind: "download", scheme, state,
                                             level: state === "completed" ? undefined : "error" }));
      return;
    }
    event.preventDefault();
    if (verdict.action === "outside") openOutside(url, "download", "download");
    else log({ kind: "download", scheme, state: "denied", why: verdict.why });
  });
}

module.exports = { createOpenOutside, wireBoard, wireDownloads, attachContextMenu } satisfies Api;
export type Api = { createOpenOutside: typeof createOpenOutside; wireBoard: typeof wireBoard; wireDownloads: typeof wireDownloads; attachContextMenu: typeof attachContextMenu };
