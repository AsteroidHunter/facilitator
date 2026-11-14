// the first-open screen (root P6): a separate page laid over the board window on the
// board's paper, with the logo and a white box in which the board folder's own install.sh
// runs in a pseudo terminal, through the person's login shell, so that claude and codex
// are found as in their Terminal. keys the person presses go to the installer, the y or n
// of its two agent questions included; when it ends well the view goes and the board
// starts; when it stops (exit status 3: no to both questions, or a yes whose agent is not
// signed in; anything else: a failure, a download that did not finish, or Ctrl+C) the box
// stays and a button with the words for that runs the whole installer again, both
// questions too. a person who already has a board, in an older cloned Facilitator, gets
// the same box: the installer finds that board and shows the steps that move it into the
// app in place of its own (install.sh, move_steps), with Try again where a step stops,
// and the board starts when they end well. a page that could not start shows Try
// again, which loads it again; the official install pages the installer shows, and
// only those (LINKS), open in the person's default browser. nothing here reaches the
// board. where a run stopped with Try again (not one the person cancelled themselves),
// and where the setup could not run at all, a "Report to developer" button sends what
// the box showed (setupReport) from the app itself (failure-report.js): the page asks to
// see it and to send it, and the report is built here from the run's own output, never
// from the page. the installer's shell is ended like any terminal job when the app quits
const path: typeof import("node:path") = require("node:path");
const { WebContentsView, app, ipcMain }: typeof import("electron") = require("electron");
const { PAPER }: import("./pure/window-options").Api = require("./pure/window-options");
const { pythonCopyOf }: import("./pure/board-folder").Api = require("./pure/board-folder");
const { Shells }: import("./shells").Api = require("./shells");
const { setupOutcome, setupReport, BUTTONS, LINKS }: import("./pure/setup").Api = require("./pure/setup");

// a packaged app keeps the page and xterm's files beside the archive, where chromium's
// own file loader reads them (as the status page is kept); the preload is read by
// electron itself, from the archive
const PAGE = app.isPackaged ? path.join(process.resourcesPath, "setup", "setup.html")
                            : path.join(__dirname, "setup", "setup.html");
const VENDOR = app.isPackaged ? path.join(process.resourcesPath, "terminal", "vendor")
                              : path.resolve(__dirname, "..", "..", "shared", "terminal", "vendor");
const PRELOAD = path.join(__dirname, "setup", "setup-preload.js");

const OUTPUT_KEPT = 65536;   // characters of the run's output kept for a report: far more than its last lines

// a test run may keep the finished box on screen this long (FACILITATOR_APP_SETUP_HOLD_MS), to
// take its picture; a person's run never does
const HOLD_MS = process.env.FACILITATOR_APP_PROFILE ? Number(process.env.FACILITATOR_APP_SETUP_HOLD_MS) || 0 : 0;

let ptyModule: typeof import("node-pty") | null = null;
const PTY = app.isPackaged ? path.join(process.resourcesPath, "node-pty") : "node-pty";
const pty: PtySpawner = { spawn: (...args) => (ptyModule || (ptyModule = require(PTY))).spawn(...args) };

class SetupView {
  declare win: Electron.BrowserWindow;
  declare folder: string;
  declare version: string;
  declare log: Logger;
  declare onDone: () => void;
  declare openOutside: OpenOutside;
  declare reports: AppReportsApi | null;
  declare output: string;
  declare report: ReportFields | null;
  declare shells: InstanceType<typeof Shells>;
  declare view: Electron.WebContentsView | null;
  declare running: number | null;
  declare stopped: string | null;
  declare ending: boolean;
  declare fit: () => void;
  constructor(win: Electron.BrowserWindow, { folder, version, log, onDone, openOutside, reports = null }: SetupViewOptions) {
    Object.assign(this, { win, folder, version, log, onDone, openOutside, reports });
    this.view = null;
    this.running = null;     // the installer's shell, while it runs
    this.stopped = null;     // the button's words, while it has stopped
    this.ending = false;
    this.output = "";        // what the box has shown of this run, its last OUTPUT_KEPT characters
    this.report = null;      // what "Report to developer" sends, while the run has stopped with one
    this.shells = new Shells({
      pty, env: process.env, locale: app.getSystemLocale(), version, log,
      onData: (id, text) => {
        if (id !== this.running) return;
        this.output = (this.output + text).slice(-OUTPUT_KEPT);
        this.send({ type: "data", text });
      },
      onExit: (id, code, signal) => this.exited(id, code, signal),
    });
    this.fit = () => this._fit();
    win.on("resize", this.fit);
    const mine: (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => boolean =
      event => !!this.view && event.sender === this.view.webContents;
    ipcMain.handle("facilitator-setup-start", async (event, size) => {
      if (!mine(event)) throw new Error("only the setup page starts the installer");
      if (this.running === null && this.stopped === null) this.run(size);
      return true;
    });
    ipcMain.on("facilitator-setup-write", (event, m) => {
      if (mine(event) && m && this.running !== null) this.shells.write(this.running, m.text);
    });
    ipcMain.on("facilitator-setup-resize", (event, m) => {
      if (mine(event) && m && this.running !== null) this.shells.resize(this.running, m.cols, m.rows);
    });
    ipcMain.on("facilitator-setup-again", (event, size) => { if (mine(event)) this.again(size); });
    ipcMain.on("facilitator-setup-reload", event => { if (mine(event)) this.reload(); });
    ipcMain.on("facilitator-setup-open", (event, url) => {
      if (mine(event) && typeof url === "string" && LINKS.includes(url)) this.openOutside(url, "setup-link");
    });
    // the report the box's button sends, shown first; null when there is none to send now
    ipcMain.handle("facilitator-setup-report-preview", event => {
      if (!mine(event) || !this.report || !this.reports) return null;
      return this.reports.preview(this.report);
    });
    ipcMain.handle("facilitator-setup-report-send", async event => {
      if (!mine(event) || !this.report || !this.reports) return null;
      return this.reports.send(this.report, "setup");
    });
  }

  _fit() {
    if (!this.view || this.win.isDestroyed()) return;
    const [width, height] = this.win.getContentSize();
    this.view.setBounds({ x: 0, y: 0, width, height });
  }

  // lays the page over the window; the installer starts when the page asks, once it knows
  // the box's size
  show() {
    if (this.view) return Promise.resolve();
    this.view = new WebContentsView({
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: PRELOAD, spellcheck: false },
    });
    this.view.setBackgroundColor(PAPER);
    const wc = this.view.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", event => event.preventDefault());
    this.win.contentView.addChildView(this.view);
    this._fit();
    this.log({ kind: "setup", event: "shown" });
    return wc.loadFile(PAGE, { query: { vendor: VENDOR, version: this.version ? "v" + this.version : "" } }).catch(() => {});
  }

  run(size: { cols?: number; rows?: number }) {
    this.stopped = null;
    this.output = "";
    this.report = null;
    this.send({ type: "clear" });
    try {
      // the copy of the app's Python beside the board folder, which the app makes data/.venv
      // from at every start (board-folder.js), and the only Python the installer may make
      // it again from
      this.running = this.shells.startSetup({ folder: this.folder, cols: size && size.cols, rows: size && size.rows,
                                               appPython: path.join(pythonCopyOf(this.folder), "bin", "python3") }).id;
      this.log({ kind: "setup", event: "started" });
    } catch (error) {
      this.running = null;
      this.stopped = BUTTONS["try-again"];
      const detail = error instanceof Error ? error.message : String(error);
      this.log({ kind: "setup", event: "not-started", detail, level: "error" });
      this.report = { step: "setup: not started", reason: "Facilitator could not run its setup.", error: detail };
      this.send({ type: "data", text: "Facilitator could not run its setup.\r\n" });
      this.send({ type: "stopped", button: this.stopped, report: !!this.reports });
    }
  }

  again(size: { cols?: number; rows?: number }) {
    if (this.running === null && this.stopped !== null) this.run(size);
  }

  // the page could not start (its Try again): it is loaded again, and starts the installer
  // once it can. never while the installer runs
  reload() {
    if (!this.view || this.running !== null) return;
    this.stopped = null;
    this.log({ kind: "setup", event: "reload" });
    this.view.webContents.reload();
  }

  exited(id: number, code: number, signal = 0) {
    if (id !== this.running) return;
    this.running = null;
    if (this.ending) return;
    const outcome = setupOutcome(code);
    this.log({ kind: "setup", event: "ended", code, outcome });
    if (outcome === "done") {
      setTimeout(() => {
        this.hide();
        this.onDone();
      }, HOLD_MS);
      return;
    }
    this.stopped = BUTTONS[outcome];
    this.report = setupReport(this.output, code, signal);
    this.send({ type: "stopped", button: this.stopped, report: !!this.report && !!this.reports });
  }

  send(message: SetupMessage) {
    const wc = this.webContents();
    if (wc && !wc.isDestroyed()) wc.send("facilitator-setup", message);
  }

  hide() {
    const view = this.view;
    if (!view) return;
    this.view = null;
    try { this.win.contentView.removeChildView(view); } catch (e) { /* the window is gone */ }
    try { view.webContents.close(); } catch (e) { /* already closed */ }
  }

  // the installer is ended as quitting ends a terminal's shells
  endAll(deadline: number) {
    this.ending = true;
    return this.shells.endAll(deadline);
  }

  endAllNow() {
    this.ending = true;
    this.shells.endAllNow();
  }

  active() {
    return !!this.view;
  }

  webContents() {
    return this.view ? this.view.webContents : null;
  }

  // what a test run reads: whether the installer runs, the button's words and the box's
  // lines as the page holds them
  facts() {
    return { shown: !!this.view, running: this.running !== null, button: this.stopped, report: !!this.report };
  }
}

module.exports = { SetupView } satisfies Api;
export type Api = { SetupView: typeof SetupView };
