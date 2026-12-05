// View > Show Terminal: a page of its own (desktop/shared/terminal) laid over the
// bottom of the board window, as the status view is laid over
// it, with a tab per shell. the shells live here in the main process (shells.js);
// every message between them and the page goes over electron's own ipc and is taken
// only from this view: no port, no route, nothing on the board's server. the panel
// follows the project the board shows, read from the board page once a second while
// the panel shows, and takes that project's folder from the board's own /state; a
// project whose folder is on a server gets a shell in this Mac's home folder.
// the terminal's keys are taken before the page or the menu sees them, so the menu's
// Command+W, which closes the window, never closes it from the terminal.
// the panel is the board's glass: its view is clear, the page draws the glass's
// face, and the board's own page blurs what lies under it (board/board-preload.js),
// told the panel's place whenever it moves. it slides up from below the window's foot
// as it opens and back down as it closes, its own foot always out of view, and its
// green button expands it and puts it back, each on the magic box's zoom
// (pure/panel.js); with Reduce motion it fades where it stands instead of sliding.
// while it is up the board behind it is dimmed as the expanded magic box dims it
// (#mbshade in app/index.html: the board's ink at 24%, by its strength), the shade
// coming up as the panel slides up and going as it slides down, set at every frame
// from the same point of the curve. the shade is a clear view of its own between the
// board's page and the panel's, so the board never hears a press on it, and a click
// on it closes the panel and leaves its shells running, as a click on the box's
// shade puts the box back
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { WebContentsView, app, dialog, ipcMain, shell, systemPreferences }: typeof import("electron") = require("electron");
const { Shells }: import("./shells").Api = require("./shells");
const { panelBounds, belowBounds, panelHeight, dragged, between, bezier, turnShare, parsePanelState, BIG_MS, BIG_EASE,
        FADE_MS, ROUND, BELOW }: import("./pure/panel").Api = require("./pure/panel");
const { describeJobs }: import("./pure/jobs").Api = require("./pure/jobs");
const { inputForwarder }: import("./pure/app-input").Api = require("./pure/app-input");
const { isHeldRepeat }: import("./pure/key-repeat").Api = require("./pure/key-repeat");
const { readLanes, projectFor }: import("./pure/projects").Api = require("./pure/projects");

// beside the archive in a packaged app, as the status page is (status-view.js); the
// key table is the page's own, read here too
const SHARED = app.isPackaged ? path.join(process.resourcesPath, "terminal")
                              : path.resolve(__dirname, "..", "..", "shared", "terminal");
const PAGE = path.join(SHARED, "terminal.html");
const { commandFor }: FacilitatorTerminalKeys = require(path.join(SHARED, "keys.js"));
const PRELOAD = path.join(__dirname, "terminal", "terminal-preload.js");
// the shade's page: nothing but the board's ink at 24%, at no strength until it is set
const SHADE_PRELOAD = path.join(__dirname, "terminal", "shade-preload.js");
const SHADE_PAGE = "data:text/html;charset=utf-8," + encodeURIComponent(
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shade</title><style>' +
  "html{height:100%; margin:0; opacity:0; background:transparent}" +
  "body{height:100%; margin:0; cursor:default; background-color:color-mix(in srgb, #211D17 24%, transparent)}" +
  "</style></head><body></body></html>");
// node-pty's runtime files beside the archive (scripts/build.mjs), node_modules in a
// development launch; loaded at the first shell, so a launch never waits for it
const PTY = app.isPackaged ? path.join(process.resourcesPath, "node-pty") : "node-pty";
const FOLLOW_MS = 1000;
const FIT_AFTER_MS = 80;
const STATE_WAIT_MS = 5000;
const FRAME_MS = 1000 / 60;
const CLEAR = "#00000000";
// the lane the board shows: its own activeProject, else the one it saved
const LANE_SCRIPT = `(() => {
  try { if (typeof activeProject === "string" && activeProject) return activeProject; } catch (e) {}
  try { return localStorage.getItem("activeproj"); } catch (e) { return null; }
})()`;

let ptyModule: typeof import("node-pty") | null = null;
const pty: PtySpawner = { spawn: (...args) => (ptyModule || (ptyModule = require(PTY))).spawn(...args) };

// the Mac's Reduce motion: the panel then opens, closes, expands and comes back
// without travelling, as the magic box does
function reducedMotion() {
  try { return !!systemPreferences.getAnimationSettings().prefersReducedMotion; } catch (e) { return false; }
}
// a move and the one that goes back along its way
const BACK = { open: "close", close: "open", expand: "reduce", reduce: "expand" };

class TerminalPanel {
  declare win: Electron.BrowserWindow;
  declare origin: () => string | null;
  declare keyHeaders: () => Record<string, string>;
  declare log: Logger;
  declare stateFile: string;
  declare focus: boolean;
  declare answers: string[] | null;
  declare present: () => void;
  declare contextMenu: (wc: Electron.WebContents) => void;
  declare onChange: (shown: boolean) => void;
  declare onKey: () => void;
  declare still: () => boolean;
  declare view: Electron.WebContentsView | null;
  declare loaded: Promise<void> | null;
  declare visible: boolean;
  declare drawn: boolean;
  declare lane: string | null;
  declare known: Lanes | null;
  declare timer: NodeJS.Timeout | null;
  declare following: boolean;
  declare saveTimer: NodeJS.Timeout | null;
  declare fitTimer: NodeJS.Timeout | undefined;
  declare lastAsk: { why: string; jobs: RunningJobs[]; answer: string; t: number } | null;
  declare big: boolean;
  declare move: PanelMove | null;
  declare lastGlass: object | null;
  declare shade: Electron.WebContentsView | null;
  declare shadeLoaded: Promise<void> | null;
  declare dimmed: number;
  declare height: number | null;
  declare shells: InstanceType<import("./shells").Api["Shells"]>;
  // focus: whether showing and hiding move the keyboard focus, which test runs never
  // do; answers: a test run's queue of answers for the question before ending a job,
  // asked of nobody; present: puts the board window up, for a question asked while
  // it is closed; contextMenu(wc): the app's right-click menu; onChange(shown); onKey(): a key was
  // pressed in the panel's page, which the board's update pop-up counts as the person's hands;
  // origin: a function, the board's address now, which a move to another pair changes;
  // keyHeaders: a function, the board's agent key as a header, read fresh at each call,
  // for its /state (the board's lock asks it of anything but its own window);
  // still: a test run's stand-in for the Mac's Reduce motion
  constructor(win: Electron.BrowserWindow, { origin, keyHeaders = () => ({}), log, stateFile, version = "", focus = true, answers = null, present = () => {},
                     contextMenu = () => {}, onChange = () => {}, onKey = () => {}, still = false }: TerminalPanelOptions) {
    Object.assign(this, { win, origin, keyHeaders, log, stateFile, focus, answers, present, contextMenu, onChange, onKey });
    this.still = () => still || reducedMotion();
    this.view = null;
    this.loaded = null;
    this.visible = false;   // shown, as the menu and the keys have it
    this.drawn = false;     // the view is up: from its opening until its closing has landed
    this.lane = null;
    this.known = null;
    this.timer = null;
    this.following = false;
    this.saveTimer = null;
    this.lastAsk = null;
    this.big = false;
    this.move = null;
    this.lastGlass = null;
    this.shade = null;
    this.shadeLoaded = null;
    this.dimmed = 0;   // the shade's strength, 0 to 1
    let saved = null;
    try { saved = parsePanelState(fs.readFileSync(stateFile, "utf8")); } catch (e) { saved = null; }
    this.height = saved ? saved.height : null;
    // Command+J is the menu's registered key, which a held key repeats; the first press
    // goes through, and the repeats are taken before the menu sees them
    win.webContents.on("before-input-event", (event, input) => {
      if (isHeldRepeat(input, commandFor(input) === "toggle" ? "toggle" : null)) event.preventDefault();
    });
    this.shells = new Shells({
      pty, env: process.env, locale: app.getSystemLocale(), version, log,
      onData: (id, data) => this.send({ type: "data", id, data }),
      onExit: (id, code, signal) => this.send({ type: "exit", id, code, signal }),
    });
    win.on("resize", () => {
      this.fitShade();
      this.fit();
    });
    // a board page loaded again has lost the glass under the panel
    win.webContents.on("dom-ready", () => { if (this.drawn && this.view) this.glass(this.view.getBounds()); });

    const mine: (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => boolean = event => !!this.view && event.sender === this.view.webContents;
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
    ipcMain.on("facilitator-terminal-expand", event => { if (mine(event)) this.expand(!this.big); });
    ipcMain.on("facilitator-terminal-shade-click", event => {
      if (this.shade && event.sender === this.shade.webContents && this.visible) {
        this.log({ kind: "terminal", event: "shade-click" });
        this.hide();
      }
    });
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
    this.view.setBackgroundColor(CLEAR);
    const wc = this.view.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", event => event.preventDefault());
    // a key or a press in the panel never reaches the board page, so the page is told, with an event
    // that carries nothing, at most every ten seconds, for its active minutes (pure/app-input.js)
    const heard = inputForwarder(() => { if (!this.win.isDestroyed()) this.win.webContents.send("facilitator-app-input"); });
    wc.on("input-event", (event, input) => { heard(input); });
    wc.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown") return;
      this.onKey();
      const name = commandFor(input);
      if (!name) return;
      event.preventDefault();
      // a held New Tab or Command+J acts once, on the first press
      if (isHeldRepeat(input, name)) return;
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
      try { this.win.contentView.removeChildView(view!); } catch (e) { /* the window is gone */ }
    });
    this.contextMenu(wc);
    this.createShade();
    this.win.contentView.addChildView(this.view);
    this.fit();
    this.loaded = wc.loadFile(PAGE).catch(() => {});
    this.log({ kind: "terminal", event: "page-opened" });
  }

  // the shade: over the whole window, under the panel, at no strength and put away
  // until the panel comes up. a shade whose page goes is made again at the next showing
  createShade() {
    this.shade = new WebContentsView({
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: SHADE_PRELOAD,
                        spellcheck: false, backgroundThrottling: false },
    });
    this.shade.setBackgroundColor(CLEAR);
    const wc = this.shade.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", event => event.preventDefault());
    wc.on("render-process-gone", () => {
      const shade = this.shade;
      this.shade = null;
      try { this.win.contentView.removeChildView(shade!); } catch (e) { /* the window is gone */ }
    });
    this.shade.setVisible(false);
    this.win.contentView.addChildView(this.shade);
    this.fitShade();
    this.dimmed = 0;
    this.shadeLoaded = wc.loadURL(SHADE_PAGE).catch(() => {});
  }

  fitShade() {
    if (!this.shade || this.win.isDestroyed()) return;
    const [width, height] = this.win.getContentSize();
    this.shade.setBounds({ x: 0, y: 0, width, height });
  }

  // the shade's strength, at once or over ms on ease
  dim(to: number, ms = 0) {
    this.dimmed = to;
    const wc = this.shade ? this.shade.webContents : null;
    if (wc && !wc.isDestroyed()) wc.send("facilitator-terminal-shade", { to, ms });
  }

  // the shade put away with the panel
  undim() {
    this.dim(0);
    if (this.shade) this.shade.setVisible(false);
  }

  // where the panel stands while it shows, at its own size or expanded, its foot below
  // the window's; and where it slides up from and back down to, under the window's foot
  target() {
    return panelBounds(this.win.getContentSize(), this.height, this.big);
  }

  below() {
    return belowBounds(this.win.getContentSize(), this.height, this.big);
  }

  // the view at its place, and the board's glass under it while it is up
  place(bounds: Rect) {
    this.view!.setBounds(bounds);
    if (this.drawn) this.glass(bounds);
  }

  // the board's page blurs what lies under the panel (board/board-preload.js): the
  // panel's place in the window's points, the card's corner, the page's zoom and, for
  // a fade, the strength it goes to and over how long; or nothing while it is away
  glass(bounds: Rect | null, fade: { opacity?: number; fade?: number } = {}) {
    const wc = this.win.isDestroyed() ? null : this.win.webContents;
    if (!wc || wc.isDestroyed()) return;
    const at: TerminalGlass = bounds && this.drawn ? { shown: true, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
                                        radius: ROUND, zoom: wc.getZoomFactor(), ...fade }
                                    : { shown: false };
    this.lastGlass = at;
    wc.send("facilitator-terminal-glass", at);
  }

  // the panel's strength, the page's and the glass's together: at once, or over ms
  fade(to: number, ms: number) {
    this.send({ type: "command", name: "fade", to, ms });
    if (this.view) this.glass(this.view.getBounds(), { opacity: to, fade: ms });
  }

  // the page is told its new size a moment after its bounds change: a window that
  // other windows cover does not pass the size on to its pages until it is drawn.
  // a panel on its way is placed by its move, which lands it here; one put away
  // waits under the window's foot
  fit() {
    if (!this.view || this.win.isDestroyed() || this.move) return;
    const bounds = this.drawn ? this.target() : this.below();
    this.place(bounds);
    clearTimeout(this.fitTimer);
    this.fitTimer = setTimeout(() => {
      if (this.visible) this.send({ type: "command", name: "fit", width: bounds.width, height: bounds.height });
    }, FIT_AFTER_MS);
  }

  // a move of the panel, frame by frame from where it stands to where to() says, its
  // edges eased on the magic box's zoom (pure/panel.js, between). one that goes back
  // along the move before it sets off in the time that one had spent; one that sizes
  // the panel holds the shells' size until it lands, so each is resized once. a slide
  // takes the shade with it to dimTo, from the strength it had, at the same point of
  // the curve as the panel's edges. landed runs when it is there
  moveTo(kind: PanelMove["kind"], to: () => Rect, landed: () => void, dimTo: number | null = null) {
    const spent = this.move && BACK[this.move.kind] === kind ? Date.now() - this.move.t0 : null;
    const from = this.view!.getBounds();
    const dimFrom = this.dimmed;
    this.stopMove();
    const sizes = kind === "expand" || kind === "reduce";
    if (sizes) this.send({ type: "command", name: "moving", on: true });
    const move: PanelMove = this.move = { kind, sizes, t0: Date.now(), duration: BIG_MS * turnShare(spent), timer: null };
    const step = () => {
      if (this.move !== move || this.win.isDestroyed() || !this.view) return;
      const p = Math.min(1, (Date.now() - move.t0) / move.duration!);
      this.place(between(from, to(), p));
      if (dimTo !== null) this.dim(dimFrom + (dimTo - dimFrom) * bezier(BIG_EASE, p));
      if (p < 1) {
        move.timer = setTimeout(step, FRAME_MS);
        return;
      }
      this.move = null;
      if (sizes) this.send({ type: "command", name: "moving", on: false });
      landed();
    };
    step();
  }

  // a move stopped where it has got to
  stopMove() {
    const move = this.move;
    if (!move) return;
    clearTimeout(move.timer);
    this.move = null;
    if (move.sizes) this.send({ type: "command", name: "moving", on: false });
  }

  // the green button: the panel expanded to nine tenths of the window's height at its
  // own width, its foot still out of view, or put back to its own height, on the box's
  // zoom; with Reduce motion it does not travel. answers whether it is now expanded
  expand(on: boolean) {
    if (!this.visible || !this.view || this.win.isDestroyed() || on === this.big) return this.big;
    this.big = on;
    this.send({ type: "command", name: "big", on });
    this.log({ kind: "terminal", event: on ? "expanded" : "reduced" });
    if (this.still()) {
      this.stopMove();
      this.fit();
      return on;
    }
    this.moveTo(on ? "expand" : "reduce", () => this.target(), () => this.fit());
    return on;
  }

  // opening: the panel slides up from under the window's foot to its place as the
  // board dims behind it, or with Reduce motion both fade in where they stand
  open() {
    const was = this.drawn;
    this.drawn = true;
    if (!this.shade) this.createShade();
    this.win.contentView.addChildView(this.shade!);   // under the panel, over the rest
    this.win.contentView.addChildView(this.view!);
    this.shade!.setVisible(true);
    if (this.still()) {
      this.stopMove();
      this.fade(0, 0);
      this.dim(0);
      this.place(this.target());
      this.view!.setVisible(true);
      this.fade(1, FADE_MS);
      this.dim(1, FADE_MS);
      this.fit();
      return;
    }
    if (!was) this.view!.setBounds(this.below());
    this.fade(1, 0);
    this.view!.setVisible(true);
    this.moveTo("open", () => this.target(), () => this.fit(), 1);
  }

  // closing: the panel slides back down under the window's foot as the shade goes, or
  // with Reduce motion both fade out where they stand; there it is put away, back at
  // its own size, as the magic box goes back before it closes
  close() {
    const away = () => {
      if (this.win.isDestroyed()) return;
      this.undim();
      if (!this.view) return;
      this.drawn = false;
      this.glass(null);
      this.view.setVisible(false);
      this.send({ type: "command", name: "fade", to: 1, ms: 0 });
      if (this.big) {
        this.big = false;
        this.send({ type: "command", name: "big", on: false });
      }
      this.fit();
    };
    if (this.still()) {
      this.stopMove();
      this.fade(0, FADE_MS);
      this.dim(0, FADE_MS);
      const move: PanelMove = this.move = { kind: "close", sizes: false, t0: Date.now(), timer: null };
      move.timer = setTimeout(() => {
        if (this.move !== move) return;
        this.move = null;
        away();
      }, FADE_MS);
      return;
    }
    this.moveTo("close", () => this.below(), away, 0);
  }

  // the page first, so nothing slides up empty; then up from under the foot, unless
  // it is up already or on its way
  async show() {
    if (this.win.isDestroyed()) return;
    if (!this.view) this.create();
    else this.win.contentView.addChildView(this.view);   // above anything laid over since
    const was = this.visible;
    this.visible = true;
    if (!was) this.onChange(true);
    await Promise.all([this.loaded, this.shadeLoaded]);
    if (!this.visible || !this.view) return;
    this.send({ type: "command", name: "below", points: BELOW });
    if (!this.drawn || (this.move && this.move.kind === "close")) this.open();
    await this.follow(true);
    if (!this.visible || !this.view) return;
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
    if (this.view) this.close();
    else {
      this.stopMove();
      this.drawn = false;
      this.glass(null);
      this.undim();
    }
    if (this.focus && !this.win.isDestroyed()) this.win.webContents.focus();
    this.onChange(false);
    this.log({ kind: "terminal", event: "hidden" });
  }

  // the test channel's held frame: the panel where its opening slide has it ms into
  // its time, with the shade as strong as the slide has it then, left there until a
  // fit or a move takes it on
  hold(ms: number) {
    if (!this.visible || !this.view || !this.drawn) return;
    this.stopMove();
    const p = Math.max(0, Math.min(1, ms / BIG_MS));
    this.place(between(this.below(), this.target(), p));
    this.dim(bezier(BIG_EASE, p));
  }

  toggle() {
    return this.visible ? this.hide() : this.show();
  }

  // a terminal key or a Shell menu item: the page acts on its active tab
  command(name: string) {
    if (name === "toggle") return this.toggle();
    if (!this.visible) {
      // the menu's New Tab on a hidden panel shows it, with a shell if it has none
      if (name === "new-tab") return this.show();
      return undefined;
    }
    this.send({ type: "command", name });
    return undefined;
  }

  send(message: TerminalMessage) {
    const wc = this.webContents();
    if (wc && !wc.isDestroyed()) wc.send("facilitator-terminal", message);
  }

  // the board's lanes and their folders, from its own /state: the checkout for the
  // built-in lanes, run.config.json's lanes, and the projects it keeps, with the
  // server a project's folder is on (pure/projects.js)
  async folders(fresh: boolean): Promise<Lanes> {
    if (this.known && !fresh) return this.known;
    try {
      const got = await fetch(this.origin() + "/state", { headers: this.keyHeaders(), signal: AbortSignal.timeout(STATE_WAIT_MS) });
      this.known = readLanes(await got.json() as UncheckedJson);
    } catch (e) {
      this.log({ kind: "terminal", event: "folders-unread", level: "error" });
      if (!this.known) return readLanes({});
    }
    return this.known;
  }

  async project(lane: string, fresh: boolean) {
    let known = await this.folders(fresh);
    if (!fresh && !(lane in known.pwds)) known = await this.folders(true);
    return projectFor(known, lane, os.homedir());
  }

  async readLane() {
    const wc = this.win.isDestroyed() ? null : this.win.webContents;
    if (!wc || wc.isDestroyed() || !wc.getURL().startsWith(this.origin() + "/")) return this.lane;
    try {
      const lane = await wc.mainFrame.executeJavaScript(LANE_SCRIPT);
      return typeof lane === "string" && lane ? lane : this.lane;
    } catch (e) {
      return this.lane;
    }
  }

  // the shown project, sent when it changes (or always, when forced), and the tabs'
  // foreground processes; and the glass under the panel again, for a board page that
  // was zoomed or loaded again meanwhile
  async follow(force: boolean) {
    if (this.following) return;
    this.following = true;
    try {
      const lane = (await this.readLane()) || "facilitator";
      if (force || lane !== this.lane) {
        this.lane = lane;
        const project = await this.project(lane, true);
        this.send({ type: "project", ...project, visible: this.visible });
        this.log({ kind: "terminal", event: "project", folder_known: !!project.folder,
                   on_server: project.server ? true : undefined });
      }
      for (const t of this.shells.titles()) this.send({ type: "title", ...t });
      if (this.drawn && this.view && !this.move) this.glass(this.view.getBounds());
    } finally {
      this.following = false;
    }
  }

  async startShell({ lane, cols, rows }: { lane?: string; cols?: number; rows?: number }) {
    const name = typeof lane === "string" && lane ? lane : this.lane || "facilitator";
    const project = await this.project(name, false);
    const started = this.shells.start({ lane: name, folder: project.folder, cols, rows });
    return { id: started.id, lane: started.lane, folder: started.folder, shell: started.shell };
  }

  async closeShell(id: number) {
    if (!this.shells.get(id)) return true;
    const jobs = this.shells.runningJobs([id]);
    if (jobs.length && !(await this.ask("close", jobs))) return false;
    this.shells.end(id);
    return true;
  }

  // Terminal.app's question before a job is ended. a test run answers through the
  // test channel and nothing is shown; with no answer queued, nothing is ended
  async ask(why: string, jobs: RunningJobs[]) {
    const names = describeJobs(jobs, why === "quit");
    let ok;
    if (this.answers) {
      ok = this.answers.length ? this.answers.shift() === "terminate" : false;
    } else {
      // a window see-through while it leaves full screen to close (board-window.js) is put up as a hidden one is
      if (!this.win.isDestroyed() && (!this.win.isVisible() || this.win.getOpacity() < 1)) this.present();
      const quitting = why === "quit";
      const options: Electron.MessageBoxOptions = {
        type: "warning",
        message: quitting ? "Do you want to terminate running processes in the terminal?"
                          : "Do you want to terminate running processes in this tab?",
        detail: (quitting ? "Quitting" : "Closing this tab") + ` will terminate the running processes: ${names}.`,
        buttons: ["Terminate", "Cancel"], defaultId: 1, cancelId: 1, noLink: true,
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

  endAll(deadline?: number) {
    return this.shells.endAll(deadline);
  }

  endAllNow() {
    this.shells.endAllNow();
  }

  // the top edge dragged: only at the panel's own size, which is what it sets. the
  // height is the part that shows, from the panel's top to the window's foot
  drag(dy: number) {
    if (this.win.isDestroyed() || this.big || this.move) return;
    const [, contentHeight] = this.win.getContentSize();
    const now = this.view && this.drawn ? contentHeight - this.view.getBounds().y : panelHeight(this.height, contentHeight);
    this.setHeight(dragged(now, dy, contentHeight));
  }

  // the panel's own height, kept while it is expanded for when it comes back
  setHeight(height: number) {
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
          .catch((): null => null)
      : null;
    return { visible: this.visible, bounds: this.view ? this.view.getBounds() : null, height: this.height,
             content: this.win.isDestroyed() ? null : this.win.getContentSize(), lane: this.lane,
             big: this.big, drawn: this.drawn, moving: this.move ? this.move.kind : false, below: BELOW, dim: this.dimmed,
             glass: this.lastGlass,
             sessions: this.shells.list(), page, lastAsk: this.lastAsk };
  }

  // a call on the page's test surface (facilitatorTerminalPage), by name, with JSON
  // arguments; only these few, never a script of the caller's own
  async pageCall(name: string, arg?: unknown) {
    const wc = this.webContents();
    if (!wc || wc.isDestroyed()) throw new Error("the terminal is not open");
    if (!["lines", "type", "selection", "run"].includes(name)) throw new Error("unknown page call");
    return wc.executeJavaScript(`window.facilitatorTerminalPage.${name}(${arg === undefined ? "" : JSON.stringify(arg)})`);
  }
}

module.exports = { TerminalPanel, LANE_SCRIPT } satisfies Api;
export type Api = { TerminalPanel: typeof TerminalPanel; LANE_SCRIPT: typeof LANE_SCRIPT };
