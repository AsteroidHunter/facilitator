// View > Show Terminal: a page of its own (desktop/shared/terminal) laid over the
// bottom of the board window, as the find field and the status view are laid over
// it, with a tab per shell. the shells live here in the main process (shells.js);
// every message between them and the page goes over electron's own ipc and is taken
// only from this view: no port, no route, nothing on the board's server. the panel
// follows the project the board shows, read from the board page once a second while
// the panel shows, and takes that project's folder from the board's own /state.
// the terminal's keys are taken before the page or the menu sees them, so the menu's
// Command+W, which closes the window, never closes it from the terminal
const fs = require("node:fs");
const path = require("node:path");
const { WebContentsView, app, dialog, ipcMain, shell } = require("electron");
const { Shells } = require("./shells");
const { PAPER } = require("./pure/window-options");
const { panelBounds, panelHeight, dragged, parsePanelState } = require("./pure/panel");
const { describeJobs } = require("./pure/jobs");

// beside the archive in a packaged app, as the status page is (status-view.js); the
// key table is the page's own, read here too
const SHARED = app.isPackaged ? path.join(process.resourcesPath, "terminal")
                              : path.resolve(__dirname, "..", "..", "shared", "terminal");
const PAGE = path.join(SHARED, "terminal.html");
const { commandFor } = require(path.join(SHARED, "keys.js"));
const PRELOAD = path.join(__dirname, "terminal", "terminal-preload.js");
// node-pty's runtime files beside the archive (scripts/build.mjs), node_modules in a
// development launch; loaded at the first shell, so a launch never waits for it
const PTY = app.isPackaged ? path.join(process.resourcesPath, "node-pty") : "node-pty";
const FOLLOW_MS = 1000;
const FIT_AFTER_MS = 80;
const STATE_WAIT_MS = 5000;
// the lane the board shows: its own activeOwner, else the one it saved
const LANE_SCRIPT = `(() => {
  try { if (typeof activeOwner === "string" && activeOwner) return activeOwner; } catch (e) {}
  try { return localStorage.getItem("activeproj"); } catch (e) { return null; }
})()`;

let ptyModule = null;
const pty = { spawn: (...args) => (ptyModule || (ptyModule = require(PTY))).spawn(...args) };

class TerminalPanel {
  // focus: whether showing and hiding move the keyboard focus, which test runs never
  // do; answers: a test run's queue of answers for the question before ending a job,
  // asked of nobody; present: puts the board window up, for a question asked while
  // it is closed; contextMenu(wc): the app's right-click menu; onChange(shown)
  constructor(win, { origin, log, stateFile, version = "", focus = true, answers = null, present = () => {},
                     contextMenu = () => {}, onChange = () => {} }) {
    Object.assign(this, { win, origin, log, stateFile, focus, answers, present, contextMenu, onChange });
    this.view = null;
    this.loaded = null;
    this.visible = false;
    this.lane = null;
    this.known = null;
    this.timer = null;
    this.following = false;
    this.saveTimer = null;
    this.lastAsk = null;
    let saved = null;
    try { saved = parsePanelState(fs.readFileSync(stateFile, "utf8")); } catch (e) { saved = null; }
    this.height = saved ? saved.height : null;
    this.shells = new Shells({
      pty, env: process.env, locale: app.getSystemLocale(), version, log,
      onData: (id, data) => this.send({ type: "data", id, data }),
      onExit: (id, code, signal) => this.send({ type: "exit", id, code, signal }),
    });
    win.on("resize", () => this.fit());

    const mine = event => !!this.view && event.sender === this.view.webContents;
    ipcMain.handle("facilitator-terminal-start", async (event, request) => {
      if (!mine(event)) throw new Error("only the terminal starts a shell");
      return this.startShell(request || {});
    });
    ipcMain.handle("facilitator-terminal-close", async (event, request) => {
      if (!mine(event) || !request) return false;
      return this.closeShell(request.id);
    });
    ipcMain.on("facilitator-terminal-write", (event, m) => { if (mine(event) && m) this.shells.write(m.id, m.text); });
    ipcMain.on("facilitator-terminal-resize", (event, m) => {
      if (mine(event) && m) this.shells.resize(m.id, m.cols, m.rows);
    });
    ipcMain.on("facilitator-terminal-hide", event => { if (mine(event)) this.hide(); });
    ipcMain.on("facilitator-terminal-drag", (event, m) => {
      if (mine(event) && m && Number.isFinite(m.dy)) this.drag(m.dy);
    });
    ipcMain.on("facilitator-terminal-bell", event => { if (mine(event)) shell.beep(); });
  }

  webContents() {
    return this.view ? this.view.webContents : null;
  }

  create() {
    this.view = new WebContentsView({
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: PRELOAD,
                        spellcheck: false, backgroundThrottling: false },
    });
    this.view.setBackgroundColor(PAPER);
    const wc = this.view.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", event => event.preventDefault());
    wc.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown") return;
      const name = commandFor(input);
      if (!name) return;
      event.preventDefault();
      this.command(name);
    });
    // the page holds the tabs: without it the shells have no screen, so they end, and
    // the next showing starts afresh
    wc.on("render-process-gone", (event, details) => {
      this.log({ kind: "terminal", event: "page-gone", reason: details && details.reason, level: "error" });
      const view = this.view;
      this.view = null;
      this.hide();
      this.shells.endAll();
      try { this.win.contentView.removeChildView(view); } catch (e) { /* the window is gone */ }
    });
    this.contextMenu(wc);
    this.win.contentView.addChildView(this.view);
    this.fit();
    this.loaded = wc.loadFile(PAGE).catch(() => {});
    this.log({ kind: "terminal", event: "page-opened" });
  }

  // the page is told its new size a moment after its bounds change: a window that
  // other windows cover does not pass the size on to its pages until it is drawn
  fit() {
    if (!this.view || this.win.isDestroyed()) return;
    const bounds = panelBounds(this.win.getContentSize(), this.height);
    this.view.setBounds(bounds);
    clearTimeout(this.fitTimer);
    this.fitTimer = setTimeout(() => {
      if (this.visible) this.send({ type: "command", name: "fit", width: bounds.width, height: bounds.height });
    }, FIT_AFTER_MS);
  }

  async show() {
    if (this.win.isDestroyed()) return;
    if (!this.view) this.create();
    else this.win.contentView.addChildView(this.view);   // above anything laid over since
    this.view.setVisible(true);
    const was = this.visible;
    this.visible = true;
    this.fit();
    if (!was) this.onChange(true);
    await this.loaded;
    if (!this.visible || !this.view) return;
    await this.follow(true);
    this.send({ type: "command", name: "shown" });
    if (this.focus) this.view.webContents.focus();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.follow(false), FOLLOW_MS);
    if (!was) this.log({ kind: "terminal", event: "shown" });
  }

  hide() {
    clearInterval(this.timer);
    this.timer = null;
    if (!this.visible) return;
    this.visible = false;
    if (this.view) this.view.setVisible(false);
    if (this.focus && !this.win.isDestroyed()) this.win.webContents.focus();
    this.onChange(false);
    this.log({ kind: "terminal", event: "hidden" });
  }

  toggle() {
    return this.visible ? this.hide() : this.show();
  }

  // a terminal key or a Shell menu item: the page acts on its active tab
  command(name) {
    if (name === "toggle") return this.toggle();
    if (!this.visible) {
      // the menu's New Tab on a hidden panel shows it, with a shell if it has none
      if (name === "new-tab") return this.show();
      return undefined;
    }
    this.send({ type: "command", name });
    return undefined;
  }

  send(message) {
    const wc = this.webContents();
    if (wc && !wc.isDestroyed()) wc.send("facilitator-terminal", message);
  }

  // the board's lanes and their folders, from its own /state: the checkout for the
  // built-in lanes, run.config.json's lanes, and the projects it keeps
  async folders(fresh) {
    if (this.known && !fresh) return this.known;
    try {
      const got = await fetch(this.origin + "/state", { signal: AbortSignal.timeout(STATE_WAIT_MS) });
      const state = await got.json();
      const names = {};
      for (const p of Array.isArray(state.projects) ? state.projects : [])
        if (p && typeof p.id === "string") names[p.id] = typeof p.name === "string" && p.name ? p.name : p.id;
      this.known = { pwds: state.pwds && typeof state.pwds === "object" ? state.pwds : {}, names };
    } catch (e) {
      this.log({ kind: "terminal", event: "folders-unread", level: "error" });
      if (!this.known) return { pwds: {}, names: {} };
    }
    return this.known;
  }

  async project(lane, fresh) {
    let known = await this.folders(fresh);
    if (!fresh && !(lane in known.pwds)) known = await this.folders(true);
    const folder = typeof known.pwds[lane] === "string" ? known.pwds[lane] : "";
    return { lane, name: known.names[lane] || lane, folder };
  }

  async readLane() {
    const wc = this.win.isDestroyed() ? null : this.win.webContents;
    if (!wc || wc.isDestroyed() || !wc.getURL().startsWith(this.origin + "/")) return this.lane;
    try {
      const lane = await wc.mainFrame.executeJavaScript(LANE_SCRIPT);
      return typeof lane === "string" && lane ? lane : this.lane;
    } catch (e) {
      return this.lane;
    }
  }

  // the shown project, sent when it changes (or always, when forced), and the tabs'
  // foreground processes
  async follow(force) {
    if (this.following) return;
    this.following = true;
    try {
      const lane = (await this.readLane()) || "facilitator";
      if (force || lane !== this.lane) {
        this.lane = lane;
        const project = await this.project(lane, true);
        this.send({ type: "project", ...project, visible: this.visible });
        this.log({ kind: "terminal", event: "project", folder_known: !!project.folder });
      }
      for (const t of this.shells.titles()) this.send({ type: "title", ...t });
    } finally {
      this.following = false;
    }
  }

  async startShell({ lane, cols, rows }) {
    const name = typeof lane === "string" && lane ? lane : this.lane || "facilitator";
    const project = await this.project(name, false);
    const started = this.shells.start({ lane: name, folder: project.folder, cols, rows });
    return { id: started.id, lane: started.lane, folder: started.folder, shell: started.shell };
  }

  async closeShell(id) {
    if (!this.shells.get(id)) return true;
    const jobs = this.shells.runningJobs([id]);
    if (jobs.length && !(await this.ask("close", jobs))) return false;
    this.shells.end(id);
    return true;
  }

  // Terminal.app's question before a job is ended. a test run answers through the
  // test channel and nothing is shown; with no answer queued, nothing is ended
  async ask(why, jobs) {
    const names = describeJobs(jobs, why === "quit");
    let ok;
    if (this.answers) {
      ok = this.answers.length ? this.answers.shift() === "terminate" : false;
    } else {
      if (!this.win.isDestroyed() && !this.win.isVisible()) this.present();
      const quitting = why === "quit";
      const options = {
        type: "warning",
        message: quitting ? "Do you want to terminate running processes in the terminal?"
                          : "Do you want to terminate running processes in this tab?",
        detail: (quitting ? "Quitting" : "Closing this tab") + ` will terminate the running processes: ${names}.`,
        buttons: ["Terminate", "Cancel"], defaultId: 0, cancelId: 1, noLink: true,
      };
      const { response } = this.win.isDestroyed() ? await dialog.showMessageBox(options)
                                                  : await dialog.showMessageBox(this.win, options);
      ok = response === 0;
    }
    this.lastAsk = { why, jobs: jobs.map(j => ({ id: j.id, lane: j.lane, names: j.names })), answer: ok ? "terminate" : "cancel",
                     t: Date.now() };
    this.log({ kind: "terminal", event: "asked", why, jobs: jobs.length, answer: this.lastAsk.answer });
    return ok;
  }

  // quit: true when nothing runs, or the person said Terminate
  async confirmQuit() {
    const jobs = this.shells.runningJobs();
    return jobs.length ? this.ask("quit", jobs) : true;
  }

  endAll(deadline) {
    return this.shells.endAll(deadline);
  }

  endAllNow() {
    this.shells.endAllNow();
  }

  drag(dy) {
    if (this.win.isDestroyed()) return;
    const [, contentHeight] = this.win.getContentSize();
    const now = this.view ? this.view.getBounds().height : panelHeight(this.height, contentHeight);
    this.setHeight(dragged(now, dy, contentHeight));
  }

  setHeight(height) {
    if (this.win.isDestroyed()) return null;
    const [, contentHeight] = this.win.getContentSize();
    this.height = panelHeight(height, contentHeight);
    this.fit();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 500);
    return this.height;
  }

  save() {
    clearTimeout(this.saveTimer);
    if (!this.height) return;
    try {
      const tmp = this.stateFile + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify({ height: this.height }) + "\n");
      fs.renameSync(tmp, this.stateFile);
    } catch (e) {
      /* the next launch starts at the first height */
    }
  }

  // the test channel's reading: the panel, its shells and the page's own tabs
  async facts() {
    const wc = this.webContents();
    const page = wc && !wc.isDestroyed()
      ? await wc.executeJavaScript("window.facilitatorTerminalPage ? window.facilitatorTerminalPage.state() : null")
          .catch(() => null)
      : null;
    return { visible: this.visible, bounds: this.view ? this.view.getBounds() : null, height: this.height,
             content: this.win.isDestroyed() ? null : this.win.getContentSize(), lane: this.lane,
             sessions: this.shells.list(), page, lastAsk: this.lastAsk };
  }

  // a call on the page's test surface (facilitatorTerminalPage), by name, with JSON
  // arguments; only these few, never a script of the caller's own
  async pageCall(name, arg) {
    const wc = this.webContents();
    if (!wc || wc.isDestroyed()) throw new Error("the terminal is not open");
    if (!["lines", "type", "selection", "run"].includes(name)) throw new Error("unknown page call");
    return wc.executeJavaScript(`window.facilitatorTerminalPage.${name}(${arg === undefined ? "" : JSON.stringify(arg)})`);
  }
}

module.exports = { TerminalPanel, LANE_SCRIPT };
