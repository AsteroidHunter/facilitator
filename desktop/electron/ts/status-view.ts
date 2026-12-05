// the status view (root S2, S7): a separate small page laid over the board window's
// content while the board starts, until it is usable, or showing a refusal with Try again.
// while the board starts it is the board's own startup globe, the page's copy of the
// curtain the board page carries (#loading in app/index.html), on that curtain's white
// and with its turn, so that the window is never a still or empty page while the board
// starts, and the board page's own curtain, under it, is what the window is left with when
// the view goes. over a board that has loaded once the view shows without unloading it, so
// nothing on the page is lost. its renderer is closed whenever the view goes, so it costs
// nothing once the board is up. an error that is a failure (not a board someone stopped)
// can carry a report, which the page's "Report to developer" sends from the app itself
// (failure-report.js): the page asks to see it and to send it, and the report is the one
// shown with the error, never one from the page.
// the first-open setup screen is below this view once the board starts after it (raise(), so
// that the globe is what the window shows), and an error is told to the window (onError)
// once its page has loaded, so that the setup screen can go and the error is seen
const path: typeof import("node:path") = require("node:path");
const { WebContentsView, app, ipcMain }: typeof import("electron") = require("electron");
const { PAPER }: import("./pure/window-options").Api = require("./pure/window-options");

// the globe's ground: the board page's curtain is white (app/index.html #loading), and the view is that
// white before its page has painted, so there is no paper between the window and the globe
const CURTAIN_WHITE = "#FFFFFF";

// a packaged app keeps the page beside app.asar: with the file protocol's extra
// privileges fused off, chromium's own file loader reads file:// pages, and it cannot
// look inside the archive. the preload is read by electron itself, from the archive
const PAGE = app.isPackaged ? path.join(process.resourcesPath, "status.html")
                            : path.join(__dirname, "status", "status.html");
const PRELOAD = path.join(__dirname, "status", "status-preload.js");

class StatusView {
  declare win: Electron.BrowserWindow;
  declare view: Electron.WebContentsView | null;
  declare state: "none" | "starting" | "error";
  declare text: string | null;
  declare code: string;
  declare onRetry: (() => void) | null;
  declare report: ReportFields | null;
  declare reports: AppReportsApi | null;
  declare onError: () => void;
  declare fit: () => void;
  constructor(win: Electron.BrowserWindow, reports: AppReportsApi | null = null, onError: () => void = () => {}) {
    this.win = win;
    this.view = null;
    this.state = "none";
    this.text = null;
    this.code = "";
    this.onRetry = null;
    this.report = null;
    this.reports = reports;
    this.onError = onError;
    this.fit = () => this._fit();
    win.on("resize", this.fit);
    ipcMain.on("facilitator-status-retry", event => {
      if (this.view && event.sender === this.view.webContents && this.state === "error" && this.onRetry) {
        const retry = this.onRetry;
        this.show("starting", "Starting the board");
        retry();
      }
    });
    const mine: (event: Electron.IpcMainInvokeEvent) => boolean =
      event => !!this.view && event.sender === this.view.webContents && this.state === "error" && !!this.report && !!this.reports;
    ipcMain.handle("facilitator-status-report-preview", event => (mine(event) ? this.reports!.preview(this.report!) : null));
    ipcMain.handle("facilitator-status-report-send", event => (mine(event) ? this.reports!.send(this.report!, "start") : null));
  }

  _fit() {
    if (!this.view || this.win.isDestroyed()) return;
    const [width, height] = this.win.getContentSize();
    this.view.setBounds({ x: 0, y: 0, width, height });
  }

  // state is starting or error; button is the error's button words (Try again, or
  // Start the board for a board someone stopped); code is a raw line shown under the
  // words in a code block, for a step that failed without saying why; report is what
  // "Report to developer" sends for an error that is a failure, or null for none; the
  // promise settles once the page has loaded
  show(state: "starting" | "error", text: string, onRetry: (() => void) | null = null, button = "Try again", code = "",
       report: ReportFields | null = null) {
    this.state = state;
    this.text = text;
    this.code = code;
    this.onRetry = state === "error" ? onRetry : null;
    this.report = state === "error" ? report : null;
    if (!this.view) {
      this.view = new WebContentsView({
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: PRELOAD,
                          spellcheck: false },
      });
      const wc = this.view.webContents;
      wc.setWindowOpenHandler(() => ({ action: "deny" }));
      wc.on("will-navigate", event => event.preventDefault());
      this.win.contentView.addChildView(this.view);
      this._fit();
    }
    this.view.setBackgroundColor(state === "starting" ? CURTAIN_WHITE : PAPER);
    const query: Record<string, string> = { state, text, button, code };
    if (this.report && this.reports) query.report = "1";
    const loaded = this.view.webContents.loadFile(PAGE, { query }).catch(() => {});
    if (state === "error") loaded.then(() => this.onError());
    return loaded;
  }

  // over every other view of the window: the globe is what the person sees while the board starts after the
  // first-open setup, whose screen stays below it (the setup screen's own end, release(), takes it away)
  raise() {
    if (!this.view || this.win.isDestroyed()) return;
    try { this.win.contentView.addChildView(this.view); } catch (e) { /* the window is gone */ }
  }

  hide() {
    this.state = "none";
    this.text = null;
    this.code = "";
    this.onRetry = null;
    this.report = null;
    const view = this.view;
    if (!view) return;
    this.view = null;
    try { this.win.contentView.removeChildView(view); } catch (e) { /* the window is gone */ }
    try { view.webContents.close(); } catch (e) { /* already closed */ }
  }

  webContents() {
    return this.view ? this.view.webContents : null;
  }
}

module.exports = { StatusView } satisfies Api;
export type Api = { StatusView: typeof StatusView };
