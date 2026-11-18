// signing in to Claude Code or Codex again from Settings, in the agent's row on the board's page
// (Settings, Default orchestrator). the page has no terminal and the board's server cannot serve one, so the
// sign-in runs here, in the app's main process, exactly as the first-open screen's does: the
// setup's runner (setup-sign-in.ts) asks the operator's own `sign-in --agent NAME` command what to
// run, runs Facilitator's own copy of the agent's sign-in in a pseudo terminal through shells of
// this module's own, and after it ends asks the operator again, whose read decides when it is
// done. the board's page reaches it through facilitatorApp.signIn (board/board-preload.ts), and
// only the board's own page, in the board window's main frame, on the board's address, is
// answered (Share.fromBoard). the page is handed what it needs to draw the box once, as text:
// xterm's script and sheet, the shared box's script and sheet (setup/sign-in-box) and the layout
// numbers (SIGN_IN_LAYOUT); nothing else is ever loaded into the page this way. at most one
// sign-in runs at a time. the program ends when the page's x is pressed, Settings closes, the page
// leaves (a reload, another address, the board moving to another port, its process ending: main
// says so, end) and when the app quits. a sign-in page's address opens in the person's default
// browser only for the sign-in pages (SIGN_IN_HOSTS) and only while a program runs. what the box
// shows is never logged or reported: its output holds the sign-in page's one-time address; the
// log gets only that a sign-in started, ended (with its exit and the operator's read of it) or
// was stopped, and the agent
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { ipcMain }: typeof import("electron") = require("electron");
const { SignInRunner }: import("./setup-sign-in").Api = require("./setup-sign-in");
const { SIGN_IN_LAYOUT, SIGN_IN_WORDS, SIGN_IN_AGENTS, isSignInAddress }: import("./pure/setup").Api = require("./pure/setup");

class SettingsSignIn {
  declare folder: string;
  declare env: () => EnvVars;
  declare send: (message: SetupMessage) => void;
  declare log: Logger;
  declare openOutside: OpenOutside;
  declare fromBoard: (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => boolean;
  declare files: { box: string; vendor: string };
  declare runHelper: RunHelper | undefined;
  declare holdMs: number | undefined;
  declare shells: InstanceType<import("./shells").Api["Shells"]>;
  declare runner: InstanceType<typeof SignInRunner> | null;
  // folder: the board folder; env(): the environment the operator is started with; makeShells: the
  // shells this module's programs run in, made with the hooks that hear their output and exits;
  // send: a message to the board's page; files: the folders of the box's own files and of xterm's
  constructor({ folder, env, makeShells, send, log, openOutside, fromBoard, files, runHelper, holdMs }: SettingsSignInOptions) {
    Object.assign(this, { folder, env, send, log, openOutside, fromBoard, files, runHelper, holdMs });
    this.runner = null;
    this.shells = makeShells({
      onData: (id, text) => { if (this.runner) this.runner.data(id, text); },
      onExit: (id, code, signal) => { if (this.runner) this.runner.exited(id, code, signal); },
    });
    const mine = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => this.fromBoard(event);
    ipcMain.handle("facilitator-settings-signin-assets", event => (mine(event) ? this.assets() : null));
    ipcMain.handle("facilitator-settings-signin-begin", (event, name) => (mine(event) ? this.begin(name) : "refused"));
    ipcMain.handle("facilitator-settings-signin-start", (event, size) => mine(event) && !!this.runner && this.runner.start(size));
    ipcMain.on("facilitator-settings-signin-write", (event, m) => { if (mine(event) && m && this.runner) this.runner.write(m.text); });
    ipcMain.on("facilitator-settings-signin-resize", (event, m) => { if (mine(event) && m && this.runner) this.runner.resize(m.cols, m.rows); });
    ipcMain.on("facilitator-settings-signin-again", (event, size) => { if (mine(event) && this.runner) this.runner.again(size); });
    ipcMain.on("facilitator-settings-signin-stop", event => { if (mine(event)) this.end(); });
    ipcMain.on("facilitator-settings-signin-closed", event => { if (mine(event) && this.runner) this.runner.closed(); });
    ipcMain.on("facilitator-settings-signin-open", (event, url) => {
      if (!mine(event) || typeof url !== "string") return;
      if (this.runner && this.runner.running() && isSignInAddress(url)) this.openOutside(url, "settings-sign-in");
    });
  }

  // the files the page puts into itself, as text: xterm's script and sheet, the shared box's script and
  // sheet and the layout numbers; null where one cannot be read
  assets() {
    try {
      const read = (folder: string, name: string) => fs.readFileSync(path.join(folder, name), "utf8");
      return { xtermJs: read(this.files.vendor, "xterm.js"), xtermCss: read(this.files.vendor, "xterm.css"),
               boxJs: read(this.files.box, "sign-in-box.js"), boxCss: read(this.files.box, "sign-in-box.css"), layout: SIGN_IN_LAYOUT };
    } catch (error) {
      this.log({ kind: "settings", event: "sign-in-assets-missing", detail: error instanceof Error ? error.message : String(error), level: "error" });
      return null;
    }
  }

  // the Sign in press on an agent's row: "ok" when it is signed in already (the page only updates the row),
  // "busy" while another sign-in runs, "refused" for a name that is not an agent, or "opening": the box is
  // told to open (signin-open), and the page asks for the program once it has opened and knows its size
  async begin(name: unknown): Promise<"ok" | "busy" | "opening" | "refused"> {
    if (typeof name !== "string" || !Object.prototype.hasOwnProperty.call(SIGN_IN_AGENTS, name)) return "refused";
    if (this.runner) return "busy";
    const runner: InstanceType<typeof SignInRunner> = new SignInRunner({
      folder: this.folder, env: this.env(), shells: this.shells, log: this.log, runHelper: this.runHelper, holdMs: this.holdMs,
      send: message => this.send(message),
      words: ["--agent", name], offerSkip: false, logKind: "settings", closeWords: SIGN_IN_WORDS.close,
      onFinished: () => { if (this.runner === runner) this.runner = null; },
      onBroken: () => { if (this.runner === runner) this.runner = null; },
    });
    this.runner = runner;
    const result = await runner.begin();
    if (result === "nothing") return "ok";
    if (result === "opening") return "opening";
    if (this.runner === runner && !runner.active()) this.runner = null;
    return "refused";
  }

  // the program ends now and nothing more is said of it: the x, Settings closing, the page leaving
  end() {
    const runner = this.runner;
    this.runner = null;
    if (runner) runner.end();
  }

  // the app quits: a sign-in program ends as quitting ends a terminal's shells
  endAll(deadline: number) {
    this.end();
    return this.shells.endAll(deadline);
  }

  endAllNow() {
    this.end();
    this.shells.endAllNow();
  }

  // keys for the program, as the person types them (a test run's way to; the page's own go through write above)
  write(text: string) {
    return !!this.runner && this.runner.write(text);
  }

  // what a test run reads: where the sign-in stands
  facts() {
    return this.runner ? this.runner.facts() : { phase: "idle", agent: null, button: null, question: null, running: false };
  }
}

module.exports = { SettingsSignIn } satisfies Api;
export type Api = { SettingsSignIn: typeof SettingsSignIn };
