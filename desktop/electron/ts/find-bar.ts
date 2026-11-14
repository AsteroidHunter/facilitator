// Edit > Find: a small field over the board window's top right corner, a page of its
// own laid over the window's content as the status view is, driving the board
// window's own find (findInPage, stopFindInPage and found-in-page). the board leaves
// Command+F to the browser on purpose (app/index.html, chromeShortcutBlocked) and
// keeps Command+G, so the field steps with Return and Shift+Return. a new page in
// the window closes it
const path: typeof import("node:path") = require("node:path");
const { WebContentsView, app, ipcMain }: typeof import("electron") = require("electron");
const { inputForwarder }: import("./pure/app-input").Api = require("./pure/app-input");

// beside the archive in a packaged app, as the status page is (status-view.js)
const PAGE = app.isPackaged ? path.join(process.resourcesPath, "find.html")
                            : path.join(__dirname, "find", "find.html");
const PRELOAD = path.join(__dirname, "find", "find-preload.js");
const WIDTH = 380;
const HEIGHT = 42;
const MARGIN = 12;
const MEASURE_WAIT_MS = 5000;

class FindBar {
  declare win: Electron.BrowserWindow;
  declare log: Logger;
  declare focus: boolean;
  declare view: Electron.WebContentsView | null;
  declare text: string;
  declare last: { active: number; matches: number } | null;
  declare fit: () => void;
  declare loaded: Promise<void>;
  // focus: whether opening and closing move the keyboard focus, which test runs
  // never do, since focusing a window can make the app the active one
  constructor(win: Electron.BrowserWindow, { log, focus = true }: { log: Logger; focus?: boolean }) {
    Object.assign(this, { win, log, focus });
    this.view = null;
    this.text = "";
    this.last = null;
    this.fit = () => this._fit();
    win.on("resize", this.fit);
    const board = win.webContents;
    board.on("found-in-page", (event, result) => {
      this.last = { active: result.activeMatchOrdinal, matches: result.matches };
      if (this.view && result.finalUpdate) this.view.webContents.send("facilitator-find-result", this.last);
    });
    board.on("did-start-navigation", (event, url, inPlace, isMainFrame) => {
      if (isMainFrame && !inPlace) this.close();
    });
    ipcMain.on("facilitator-find", (event, request) => {
      if (this.view && event.sender === this.view.webContents && request) this.find(request.text, request.forward);
    });
    ipcMain.on("facilitator-find-close", event => {
      if (this.view && event.sender === this.view.webContents) this.close();
    });
  }

  isOpen() {
    return !!this.view;
  }

  webContents() {
    return this.view ? this.view.webContents : null;
  }

  _fit() {
    if (!this.view || this.win.isDestroyed()) return;
    const [width] = this.win.getContentSize();
    this.view.setBounds({ x: Math.max(0, width - WIDTH - MARGIN), y: MARGIN, width: Math.min(WIDTH, width), height: HEIGHT });
  }

  // the field over the board, with the last words in it, selected; a promise that
  // settles once its page has loaded
  async open() {
    if (this.win.isDestroyed()) return;
    if (!this.view) {
      this.view = new WebContentsView({
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: PRELOAD,
                          spellcheck: false },
      });
      this.view.setBackgroundColor("#00000000");
      const wc = this.view.webContents;
      wc.setWindowOpenHandler(() => ({ action: "deny" }));
      wc.on("will-navigate", event => event.preventDefault());
      // typing in the field never reaches the board page: the page is told, with an event that carries
      // nothing, at most every ten seconds, for its active minutes (pure/app-input.js)
      const heard = inputForwarder(() => { if (!this.win.isDestroyed()) this.win.webContents.send("facilitator-app-input"); });
      wc.on("input-event", (event, input) => { heard(input); });
      this.win.contentView.addChildView(this.view);
      this._fit();
      this.loaded = wc.loadFile(PAGE).catch(() => {});
      this.log({ kind: "window", event: "find-opened" });
    } else {
      // above anything laid over the window since, such as the status view
      this.win.contentView.addChildView(this.view);
    }
    await this.loaded;
    if (!this.view) return;
    this.view.webContents.send("facilitator-find-open", { text: this.text });
    if (this.text && this.last) this.view.webContents.send("facilitator-find-result", this.last);
    if (this.focus) this.view.webContents.focus();
  }

  // look for the words, or step to the next (forward) or previous match of the same
  // words; the board window's request id, or null when there is nothing to find
  find(text: string, forward = true) {
    if (this.win.isDestroyed()) return null;
    const board = this.win.webContents;
    const words = String(text || "");
    if (!words) {
      board.stopFindInPage("clearSelection");
      this.text = "";
      return null;
    }
    const again = words === this.text;
    this.text = words;
    return board.findInPage(words, { forward: forward !== false, findNext: !again });
  }

  close() {
    const view = this.view;
    if (!view) return;
    this.view = null;
    if (!this.win.isDestroyed()) {
      this.win.webContents.stopFindInPage("keepSelection");
      try { this.win.contentView.removeChildView(view); } catch (e) { /* the window is gone */ }
      if (this.focus) this.win.webContents.focus();
    }
    try { view.webContents.close(); } catch (e) { /* already closed */ }
    this.log({ kind: "window", event: "find-closed" });
  }

  // the test channel's find: the field opened with the words in it and the final
  // count of a new search, without moving the focus
  async measure(text: string) {
    const board = this.win.webContents;
    const result: Promise<{ matches?: number; active?: number; timedOut?: boolean }> = new Promise(resolve => {
      let id: number | null = null;
      const timer = setTimeout(() => { board.removeListener("found-in-page", done); resolve({ timedOut: true }); },
                               MEASURE_WAIT_MS);
      const done = (event: Electron.Event, found: Electron.Result) => {
        if (id === null || found.requestId !== id || !found.finalUpdate) return;
        clearTimeout(timer);
        board.removeListener("found-in-page", done);
        resolve({ matches: found.matches, active: found.activeMatchOrdinal });
      };
      board.on("found-in-page", done);
      this.text = "";
      id = this.find(text, true);
    });
    await this.open();
    return { ...(await result), open: this.isOpen() };
  }
}

module.exports = { FindBar } satisfies Api;
export type Api = { FindBar: typeof FindBar };
