// the first-open screen (root P6): a separate page laid over the board window on the
// board's paper (it fades in over the status view's startup globe, as the phone's box does over the board), with the logo and a white box in which the board folder's own install.sh
// runs in a pseudo terminal, through the person's login shell, so that claude and codex
// are found as in their Terminal. keys the person presses go to the installer, the y or n
// of its two plan questions included; when it ends well the board starts, the page fades out
// from its last lines ("Starting the board") over the status view's startup globe under it, and
// the view stays, clear, until the board's home page has drawn (release()), so that the window
// is never a blank or still page between the two; when it stops (exit status 3: no
// to both questions; anything else: a failure, a
// download that did not finish, or Ctrl+C) the box stays and a button with the words for that
// runs the whole installer again, both questions too. when it ends with status 4, every other
// step is done and a yes whose agent is not signed in is left: the sign-in runner
// (setup-sign-in.js) signs the person in, one agent at a time, in a second box the page slides
// in beside the install box, and when the last one is done and the box has slid out the ready
// lines are written and the board starts, the view staying as above; where the sign-in cannot
// start, the install box says so, with Try again and the report. the sign-in pages (Claude Code's and Codex's), and only
// those (SIGN_IN_HOSTS), open in the default browser while a sign-in program runs, from the box
// they are shown in. a person who already has a board, in an older cloned Facilitator, gets
// the same box: the installer finds that board and shows the steps that move it into the
// app in place of its own (install.sh, move_steps), with Try again where a step stops,
// and the board starts when they end well. a page that could not start shows Try
// again, which loads it again; the official install pages the installer shows, and
// only those (LINKS), open in the person's default browser. nothing here reaches the
// board. where a run stopped with Try again (not one the person cancelled themselves),
// and where the setup could not run at all, a "Report to developer" button sends what
// the box showed (setupReport) from the app itself (failure-report.js): the page asks to
// see it and to send it, and the report is built here from the run's own output, never
// from the page. the installer's shell is ended like any terminal job when the app quits.
// the same box also runs the phone's steps (Set up your phone, from the bar's round button and Settings, after the board's
// pop-up asks whether to open the installer; show(true)), on the same screen: the window's whole size, on the paper, with the
// logo, the box and its buttons as a new user sees them, fading in over the board and out again (its view is clear, and its page
// fades itself). in place of install.sh the folder's app/phone-setup.sh runs, `facilitator
// bridge setup` and then `facilitator bridge on` with its QR code, or only the second for a phone already set up. there the box is the person's to put
// away: it carries a Close at every moment, a run that ends well keeps the code on show with Done, any other end
// keeps the box with Try again, and nothing starts the board or is reported. Close ends the steps' shell
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { WebContentsView, app, ipcMain }: typeof import("electron") = require("electron");
const { pythonCopyOf }: import("./pure/board-folder").Api = require("./pure/board-folder");
const { Shells }: import("./shells").Api = require("./shells");
const { setupOutcome, setupReport, phoneOutcome, boardVersionLabel, PHONE_WORDS, BUTTONS, LINKS, SIGN_IN_LAYOUT, SIGN_IN_WORDS, isSignInAddress, installLine }: import("./pure/setup").Api = require("./pure/setup");
const { SignInRunner }: import("./setup-sign-in").Api = require("./setup-sign-in");

// a packaged app keeps the page and xterm's files beside the archive, where chromium's
// own file loader reads them (as the status page is kept); the preload is read by
// electron itself, from the archive
const PAGE = app.isPackaged ? path.join(process.resourcesPath, "setup", "setup.html")
                            : path.join(__dirname, "setup", "setup.html");
const VENDOR = app.isPackaged ? path.join(process.resourcesPath, "terminal", "vendor")
                              : path.resolve(__dirname, "..", "..", "shared", "terminal", "vendor");
const PRELOAD = path.join(__dirname, "setup", "setup-preload.js");
// the view is clear, so that what is under it shows through its page until the page has faded in, and again as it fades out:
// the status view's startup globe under the first-open setup, the board under the phone's box
const CLEAR = "#00000000";

const OUTPUT_KEPT = 65536;   // characters of the run's output kept for a report: far more than its last lines

// a test run may keep the finished box on screen this long (FACILITATOR_APP_SETUP_HOLD_MS) before the board starts, to
// take its picture; a person's run never does
const HOLD_MS = process.env.FACILITATOR_APP_PROFILE ? Number(process.env.FACILITATOR_APP_SETUP_HOLD_MS) || 0 : 0;
// once the board has been started the view waits for its page this long at most: the board's own ends (a refusal in 20 s,
// the page's load failing, its usable clock giving up 60 s after it has loaded) all release it sooner, and this is the
// one end that none of them reaches, a board that says nothing; the window then shows what it has always shown there
const WAIT_MAX_MS = 120000;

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
  declare agentEnv: () => EnvVars;
  declare runHelper: RunHelper | undefined;
  declare focusBoard: () => void;
  declare phone: boolean;
  declare signIn: InstanceType<typeof SignInRunner> | null;
  declare view: Electron.WebContentsView | null;
  declare running: number | null;
  declare stopped: string | null;
  declare ending: boolean;
  declare waiting: boolean;
  declare waitMs: number;
  declare waitTimer: NodeJS.Timeout | null;
  declare fit: () => void;
  constructor(win: Electron.BrowserWindow, { folder, version, log, onDone, openOutside, reports = null, agentEnv = () => process.env, runHelper, focusBoard = () => {}, waitMs = WAIT_MAX_MS }: SetupViewOptions) {
    Object.assign(this, { win, folder, version, log, onDone, openOutside, reports, agentEnv, runHelper, focusBoard, waitMs });
    this.phone = false;      // the box holds the phone's steps, not the installer
    this.view = null;
    this.signIn = null;      // the sign-in runner, once the installer has ended with an agent left to sign in to
    this.running = null;     // the installer's shell, while it runs
    this.stopped = null;     // the button's words, while it has stopped
    this.ending = false;
    this.waiting = false;    // the installer ended well and the board is starting: the view stays until release()
    this.waitTimer = null;
    this.output = "";        // what the box has shown of this run, its last OUTPUT_KEPT characters
    this.report = null;      // what "Report to developer" sends, while the run has stopped with one
    this.shells = new Shells({
      pty, env: process.env, locale: app.getSystemLocale(), version, log,
      onData: (id, text) => {
        // a sign-in program's output goes to its own box and is never kept: it holds the sign-in page's address
        if (id !== this.running) { if (this.signIn) this.signIn.data(id, text); return; }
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
      if (this.running === null && this.stopped === null && !this.signing() && !this.waiting) this.run(size);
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
    // the phone box's Close (Done once the steps ended well): the installer's box has none, and is never put away by the page
    ipcMain.on("facilitator-setup-close", event => { if (mine(event) && this.phone) this.closePhone(); });
    ipcMain.on("facilitator-setup-open", (event, url) => {
      if (!mine(event) || typeof url !== "string") return;
      if (LINKS.includes(url)) this.openOutside(url, "setup-link");
      else if (this.signIn && this.signIn.running() && isSignInAddress(url)) this.openOutside(url, "setup-sign-in");
    });
    // the sign-in box beside the installer's: its program is started once the page has slid it in
    // and knows its size, and it takes keys, its new size and the buttons from this page alone
    ipcMain.handle("facilitator-setup-signin-start", async (event, size) => {
      if (!mine(event)) throw new Error("only the setup page starts the sign-in");
      return !!this.signIn && this.signIn.start(size);
    });
    ipcMain.on("facilitator-setup-signin-write", (event, m) => {
      if (mine(event) && m && this.signIn) this.signIn.write(m.text);
    });
    ipcMain.on("facilitator-setup-signin-resize", (event, m) => {
      if (mine(event) && m && this.signIn) this.signIn.resize(m.cols, m.rows);
    });
    ipcMain.on("facilitator-setup-signin-again", (event, size) => { if (mine(event) && this.signIn) this.signIn.again(size); });
    ipcMain.on("facilitator-setup-signin-skip", event => { if (mine(event) && this.signIn) this.signIn.skipThis(); });
    ipcMain.on("facilitator-setup-signin-closed", event => { if (mine(event) && this.signIn) this.signIn.closed(); });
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
  // the box's size. the page fades in over the clear view once its box has its size (setup.js). the phone's page fades in over the board and out again itself (setup.js): its view is clear, and is laid
  // over the window only once the page has read its mode, so the board is never covered by a frame of the page drawn whole
  show(phone = false) {
    if (this.view) return Promise.resolve();
    this.phone = phone;
    const view = new WebContentsView({
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: PRELOAD, spellcheck: false },
    });
    this.view = view;
    view.setBackgroundColor(CLEAR);
    const wc = view.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", event => event.preventDefault());
    let laid = false;
    const lay = () => {
      if (laid || this.view !== view || this.win.isDestroyed()) return;
      laid = true;
      this.win.contentView.addChildView(view);
    };
    if (phone) wc.once("dom-ready", lay);
    else lay();
    this._fit();
    this.log({ kind: "setup", event: "shown", ...(phone ? { phone: true } : {}) });
    // the sign-in box's layout constants go in the query, beside the vendor folder and the board's version; the phone's box
    // says so (mode), which gives the page its Close, with the words of its wait line
    const version = this.shownVersion();
    const loaded = wc.loadFile(PAGE, { query: { vendor: VENDOR, version: version ? "v" + version : "", layout: JSON.stringify(SIGN_IN_LAYOUT),
                                                ...(phone ? { mode: "phone", wait: PHONE_WORDS.wait } : {}) } })
      // a phone's page that did not load is never laid over the board, which it would cover unseen: the box is put away
      .catch(() => { if (phone && !laid && this.view === view) this.closePhone(); });
    // the board had the keys when the screen came over it: the screen takes them, for the installer's questions
    if (phone) loaded.then(() => { if (this.view && this.view.webContents === wc && !wc.isDestroyed()) wc.focus(); });
    return loaded;
  }

  // the version under the logo: the board folder's own, as its home page's label has it (boardVersionLabel), else the app's
  shownVersion() {
    let html: string | null = null;
    try { html = fs.readFileSync(path.join(this.folder, "app", "index.html"), "utf8"); } catch (e) { /* no program in the folder yet */ }
    return boardVersionLabel(html) || this.version;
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
      this.running = (this.phone ? this.shells.startPhone({ folder: this.folder, cols: size && size.cols, rows: size && size.rows })
        : this.shells.startSetup({ folder: this.folder, cols: size && size.cols, rows: size && size.rows,
                                  appPython: path.join(pythonCopyOf(this.folder), "bin", "python3") })).id;
      this.log({ kind: "setup", event: "started", ...(this.phone ? { phone: true } : {}) });
    } catch (error) {
      this.running = null;
      this.stopped = BUTTONS["try-again"];
      const detail = error instanceof Error ? error.message : String(error);
      this.log({ kind: "setup", event: "not-started", detail, level: "error" });
      // the phone's steps are never reported: what stops them is the person's own Tailscale or password, or a program
      // folder this app does not carry
      this.report = this.phone ? null : { step: "setup: not started", reason: "Facilitator could not run its setup.", error: detail };
      this.send({ type: "data", text: this.phone ? "Facilitator could not run the phone setup.\r\n" : "Facilitator could not run its setup.\r\n" });
      this.send({ type: "stopped", button: this.stopped, report: !!this.report && !!this.reports });
    }
  }

  again(size: { cols?: number; rows?: number }) {
    if (this.running === null && this.stopped !== null) this.run(size);
  }

  // the page could not start (its Try again): it is loaded again, and starts the installer
  // once it can. never while the installer runs
  reload() {
    if (!this.view || this.running !== null || this.signing() || this.waiting) return;
    this.stopped = null;
    this.log({ kind: "setup", event: "reload" });
    this.view.webContents.reload();
  }

  exited(id: number, code: number, signal = 0) {
    if (id !== this.running) {
      if (this.signIn && !this.ending) this.signIn.exited(id, code, signal);
      return;
    }
    this.running = null;
    if (this.ending) return;
    if (this.phone) { this.phoneEnded(code); return; }
    const outcome = setupOutcome(code);
    this.log({ kind: "setup", event: "ended", code, outcome });
    if (outcome === "done") {
      setTimeout(() => this.boardStarts(), HOLD_MS);
      return;
    }
    if (outcome === "sign-in") {
      this.signInBegins();
      return;
    }
    this.stopped = BUTTONS[outcome];
    this.report = setupReport(this.output, code, signal);
    this.send({ type: "stopped", button: this.stopped, report: !!this.report && !!this.reports });
  }

  // the phone's steps ended: well (the code is on show, and Done puts the box away) or not (Try again runs them
  // again, Close puts the box away); never reported, and the board is not started by it
  phoneEnded(code: number) {
    const outcome = phoneOutcome(code);
    this.log({ kind: "setup", event: "phone-ended", code, outcome });
    if (outcome === "done") {
      this.stopped = null;
      this.send({ type: "finished", button: PHONE_WORDS.done });
      return;
    }
    this.stopped = BUTTONS["try-again"];
    this.report = null;
    this.send({ type: "stopped", button: this.stopped, report: false });
  }

  // Close (or Done) on the phone's box: the steps' shell is ended as quitting ends a terminal's shells, the box goes
  // and the board has the keys again
  closePhone() {
    const id = this.running;
    this.running = null;
    this.stopped = null;
    this.log({ kind: "setup", event: "phone-closed", running: id !== null });
    if (id !== null) this.shells.end(id).catch(() => {});
    this.hide();
    try { this.focusBoard(); } catch (e) { /* the window is going */ }
  }

  // whether a sign-in is under way, which keeps the installer from starting again
  signing() {
    return !!this.signIn && this.signIn.active();
  }

  // the installer ended with an agent left to sign in to: the runner asks the operator what there
  // is to sign in to and does it, in the environment the board's operator runs with
  signInBegins() {
    this.signIn = new SignInRunner({
      folder: this.folder, env: this.agentEnv(), shells: this.shells, log: this.log, runHelper: this.runHelper,
      send: message => this.send(message),
      writeInstall: text => this.send({ type: "data", text }),
      onFinished: () => this.signedIn(),
      onBroken: detail => this.signInBroken(detail),
    });
    this.signIn.begin();
  }

  // every agent is signed in (or gone on without) and the sign-in box has slid out: the installer's
  // own last lines, and the board starts
  signedIn() {
    this.log({ kind: "setup", event: "signed-in" });
    this.send({ type: "data", text: "\r\n" + installLine(SIGN_IN_WORDS.ready) + "\r\n" + installLine(SIGN_IN_WORDS.starting) });
    setTimeout(() => {
      if (this.ending) return;
      this.boardStarts();
    }, HOLD_MS);
  }

  // the installer ended well, or the last sign-in is done: the board starts, and the page fades out from its lines that end
  // "Starting the board" over the status view's startup globe under it; the view stays, clear, until the board's page has
  // drawn (release). it is set to wait before the board starts, since a board that cannot start shows its refusal at once
  boardStarts() {
    this.waiting = true;
    this.waitTimer = setTimeout(() => this.release("gave-up"), this.waitMs);
    this.waitTimer.unref();
    this.send({ type: "board-starts" });
    this.onDone();
  }

  // the board's page has drawn (why: drawn), an error has to be seen (error), the page never became usable (not-usable), or
  // the board said nothing for WAIT_MAX_MS (gave-up): the view, faded out since the board started, goes, and the window shows
  // what is under it, the startup globe or what took its place. nothing when
  // the view is not waiting for the board (the phone's box, a setup that has not ended, a launch after the setup)
  release(why: string) {
    if (!this.waiting) return;
    this.log({ kind: "setup", event: "released", why });
    this.hide();
  }

  // the sign-in command could not run, or a chosen copy is not there: the install box says so, with
  // the same Try again, which runs the whole installer again (which downloads the copy again), and
  // the report, with what the command said
  signInBroken(detail: string) {
    this.signIn = null;
    this.stopped = BUTTONS["try-again"];
    this.log({ kind: "setup", event: "sign-in-not-started", detail, level: "error" });
    this.report = { step: "setup: 4. Signing in", reason: SIGN_IN_WORDS.couldNotStart.replace(/^⚠ /, ""), error: detail };
    this.send({ type: "data", text: "\r\n" + SIGN_IN_WORDS.couldNotStart + "\r\n" });
    this.send({ type: "stopped", button: this.stopped, report: !!this.reports });
  }

  send(message: SetupMessage) {
    const wc = this.webContents();
    if (wc && !wc.isDestroyed()) wc.send("facilitator-setup", message);
  }

  hide() {
    this.waiting = false;
    if (this.waitTimer) clearTimeout(this.waitTimer);
    this.waitTimer = null;
    const view = this.view;
    if (!view) return;
    this.view = null;
    this.phone = false;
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

  // what a test run reads: whether the installer runs, the button's words, the box's
  // lines as the page holds them, and where the sign-in stands (its phase, agent and buttons); phone: true
  // while the box holds the phone's steps (and nothing otherwise)
  facts() {
    return { shown: !!this.view, running: this.running !== null, button: this.stopped, report: !!this.report,
             ...(this.phone ? { phone: true } : {}), signIn: this.signIn ? this.signIn.facts() : null };
  }
}

module.exports = { SetupView } satisfies Api;
export type Api = { SetupView: typeof SetupView };
