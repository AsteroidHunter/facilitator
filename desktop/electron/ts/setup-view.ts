// the first-open screen (root P6): a separate page laid over the board window on the
// board's paper, with the logo and a white box in which the board folder's own install.sh
// runs in a pseudo terminal, through the person's login shell, so that claude and codex
// are found as in their Terminal. keys the person presses go to the installer, the y or n
// of its two agent questions included; when it ends well the view goes and the board
// starts; when it stops (exit status 3: no to both questions, or a yes whose agent is not
// signed in; anything else: a failure, a download that did not finish, or Ctrl+C) the box
// stays and a button with the words for that runs the whole installer again, both
// questions too. the box is shown only when no board set up earlier was found: a move of
// such a board at first open that did not end well shows the move's own output here
// instead, and its Try again looks and moves again (onRetry), never the installer, so a
// person who already has a board is never shown the setup. nothing here reaches the
// board. the installer's shell is ended like any terminal job when the app quits
const path: typeof import("node:path") = require("node:path");
const { WebContentsView, app, ipcMain }: typeof import("electron") = require("electron");
const { PAPER }: import("./pure/window-options").Api = require("./pure/window-options");
const { Shells }: import("./shells").Api = require("./shells");
const { setupOutcome, BUTTONS }: import("./pure/setup").Api = require("./pure/setup");

// a packaged app keeps the page and xterm's files beside the archive, where chromium's
// own file loader reads them (as the status page is kept); the preload is read by
// electron itself, from the archive
const PAGE = app.isPackaged ? path.join(process.resourcesPath, "setup", "setup.html")
                            : path.join(__dirname, "setup", "setup.html");
const VENDOR = app.isPackaged ? path.join(process.resourcesPath, "terminal", "vendor")
                              : path.resolve(__dirname, "..", "..", "shared", "terminal", "vendor");
const PRELOAD = path.join(__dirname, "setup", "setup-preload.js");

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
  declare onRetry: () => void;
  declare shells: InstanceType<typeof Shells>;
  declare view: Electron.WebContentsView | null;
  declare running: number | null;
  declare stopped: string | null;
  declare refusal: string | null;
  declare size: { cols?: number; rows?: number } | null;
  declare ending: boolean;
  declare fit: () => void;
  constructor(win: Electron.BrowserWindow, { folder, version, log, onDone, onRetry }: { folder: string; version: string; log: Logger; onDone: () => void; onRetry: () => void }) {
    Object.assign(this, { win, folder, version, log, onDone, onRetry });
    this.view = null;
    this.running = null;     // the installer's shell, while it runs
    this.stopped = null;     // the button's words, while it has stopped
    this.refusal = null;     // what a move at first open said when it did not end well
    this.size = null;        // the box's size, once the page has said it
    this.ending = false;
    this.shells = new Shells({
      pty, env: process.env, locale: app.getSystemLocale(), version, log,
      onData: (id, text) => { if (id === this.running) this.send({ type: "data", text }); },
      onExit: (id, code) => this.exited(id, code),
    });
    this.fit = () => this._fit();
    win.on("resize", this.fit);
    const mine: (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => boolean =
      event => !!this.view && event.sender === this.view.webContents;
    ipcMain.handle("facilitator-setup-start", async (event, size) => {
      if (!mine(event)) throw new Error("only the setup page starts the installer");
      if (this.running === null && this.stopped === null && this.size === null) {
        this.size = size;
        if (this.refusal !== null) this.refused();
        else this.run(size);
      }
      return true;
    });
    ipcMain.on("facilitator-setup-write", (event, m) => {
      if (mine(event) && m && this.running !== null) this.shells.write(this.running, m.text);
    });
    ipcMain.on("facilitator-setup-resize", (event, m) => {
      if (mine(event) && m && this.running !== null) this.shells.resize(this.running, m.cols, m.rows);
    });
    ipcMain.on("facilitator-setup-again", (event, size) => { if (mine(event)) this.again(size); });
  }

  _fit() {
    if (!this.view || this.win.isDestroyed()) return;
    const [width, height] = this.win.getContentSize();
    this.view.setBounds({ x: 0, y: 0, width, height });
  }

  // lays the page over the window; the installer starts when the page asks, once it knows
  // the box's size. refusal: what a move at first open said, shown in place of the
  // installer. shown again (after Try again looked and moved again), the box takes the
  // new outcome: the move's output again, or the installer when no board was found
  show(refusal: string | null = null) {
    this.refusal = refusal;
    if (this.view) {
      if (this.size !== null && this.running === null) {
        if (refusal !== null) this.refused();
        else this.run(this.size);
      }
      return Promise.resolve();
    }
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
    this.send({ type: "clear" });
    try {
      this.running = this.shells.startSetup({ folder: this.folder, cols: size && size.cols, rows: size && size.rows }).id;
      this.log({ kind: "setup", event: "started" });
    } catch (error) {
      this.running = null;
      this.stopped = BUTTONS["try-again"];
      this.log({ kind: "setup", event: "not-started", detail: error instanceof Error ? error.message : String(error), level: "error" });
      this.send({ type: "data", text: "Facilitator could not run its setup.\r\n" });
      this.send({ type: "stopped", button: this.stopped });
    }
  }

  // the move's output, with Try again
  refused() {
    this.stopped = BUTTONS["try-again"];
    this.log({ kind: "setup", event: "move-refused" });
    this.send({ type: "clear" });
    this.send({ type: "data", text: this.refusal!.replace(/\r?\n/g, "\r\n") + "\r\n" });
    this.send({ type: "stopped", button: this.stopped });
  }

  again(size: { cols?: number; rows?: number }) {
    if (this.running !== null || this.stopped === null) return;
    this.size = size;
    if (this.refusal === null) {
      this.run(size);
      return;
    }
    // after a refused move: look and move again, with no window; show() comes back with
    // what that found
    this.stopped = null;
    this.onRetry();
  }

  exited(id: number, code: number) {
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
    this.send({ type: "stopped", button: this.stopped });
  }

  send(message: SetupMessage) {
    const wc = this.webContents();
    if (wc && !wc.isDestroyed()) wc.send("facilitator-setup", message);
  }

  hide() {
    const view = this.view;
    if (!view) return;
    this.view = null;
    this.size = null;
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
    return { shown: !!this.view, running: this.running !== null, button: this.stopped };
  }
}

module.exports = { SetupView } satisfies Api;
export type Api = { SetupView: typeof SetupView };
