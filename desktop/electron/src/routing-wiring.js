// the routing table of root S9 attached to electron: the board window's new windows
// and navigations, the spotify popup (a child window that keeps its opener), and
// downloads. every other web address opens outside: in the default browser, or, in
// agent runs, as a line in FACILITATOR_APP_OPEN_LOG and nothing else
const fs = require("node:fs");
const { Menu, clipboard, shell } = require("electron");
const { boardNavigation, boardNewWindow, popupNavigation, popupNewWindow, describe } = require("./pure/routing");
const { popupOptions } = require("./pure/window-options");
const { contextMenuItems } = require("./pure/context-menu");

function createOpenOutside({ openLog, log }) {
  return function openOutside(url, why, kind = "open-outside") {
    const d = describe(url);
    if (d.scheme !== "http" && d.scheme !== "https") return;   // only web addresses ever leave
    log({ kind, why, scheme: d.scheme, host: d.host });
    if (openLog) {
      try { fs.appendFileSync(openLog, url + "\n"); } catch (e) { /* the log is the test's */ }
    } else {
      shell.openExternal(url).catch(() => {});
    }
  };
}

function attachContextMenu(win, wc) {
  wc.on("context-menu", (event, params) => {
    const items = contextMenuItems(params, {
      replaceMisspelling: word => wc.replaceMisspelling(word),
      copyLink: url => { clipboard.writeText(url).catch(() => {}); },
    });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

function denyNavigation(details, verdict, openOutside, log, why) {
  if (verdict.action === "allow") return;
  details.preventDefault();
  if (verdict.action === "outside") openOutside(details.url, why);
  else log({ kind: "nav-denied", why: verdict.why, ...describe(details.url) });
}

function wirePopup(popup, url, { origin, openOutside, log }) {
  const wc = popup.webContents;
  const host = describe(url).host;
  log({ kind: "popup", event: "opened", host });
  const onNav = details => {
    if (!details.isMainFrame) return;
    denyNavigation(details, popupNavigation(details.url, origin), openOutside, log, "popup-navigation");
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
  popup.on("closed", () => log({ kind: "popup", event: "closed", host }));
}

function wireBoard(win, { origin, openOutside, log }) {
  const wc = win.webContents;
  wc.setWindowOpenHandler(details => {
    const verdict = boardNewWindow(details.url, details.frameName, origin);
    if (verdict.action === "popup") return { action: "allow", overrideBrowserWindowOptions: popupOptions(win) };
    if (verdict.action === "outside") openOutside(details.url, "new-window");
    else log({ kind: "nav-denied", why: verdict.why, ...describe(details.url) });
    return { action: "deny" };
  });
  const onNav = details => {
    if (!details.isMainFrame) return;
    denyNavigation(details, boardNavigation(details.url, origin), openOutside, log, "navigation");
  };
  wc.on("will-navigate", onNav);
  wc.on("will-redirect", onNav);
  wc.on("did-create-window", (popup, details) => wirePopup(popup, details.url, { origin, openOutside, log }));
  attachContextMenu(win, wc);
}

// a download is handed outside, so the default browser downloads it as it does today
function wireDownloads(ses, openOutside) {
  ses.on("will-download", (event, item) => {
    const url = item.getURL();
    event.preventDefault();
    openOutside(url, "download", "download");
  });
}

module.exports = { createOpenOutside, wireBoard, wireDownloads, attachContextMenu };
