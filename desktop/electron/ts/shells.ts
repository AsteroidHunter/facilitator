// the terminal's shells. no electron here, so plain node runs this in tests: each
// shell is the account's login shell in a pseudo terminal (node-pty), opened in a
// project's folder. output is gathered for a few milliseconds and handed on in one
// piece. a shell is ended as closing a terminal ends it, with SIGHUP, and killed if
// it is still there two seconds later; the jobs running under the shells come from
// one ps listing
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const { loginShell, shellArgs, shellEnv }: import("./pure/shell-env").Api = require("./pure/shell-env");
const { parsePs, jobsUnder, commandName }: import("./pure/jobs").Api = require("./pure/jobs");

const FLUSH_MS = 4;
const KILL_AFTER_MS = 2000;
const MAX_COLS = 1000;
const MAX_ROWS = 500;

function size(value: number | undefined, fallback: number, most: number): number {
  return Number.isInteger(value) && value! >= 2 && value! <= most ? value! : fallback;
}

class Shells {
  declare pty: PtySpawner;
  declare env: EnvVars;
  declare locale: string;
  declare version: string;
  declare log: Logger;
  declare onData: (id: number, text: string) => void;
  declare onExit: (id: number, code: number, signal: number) => void;
  declare sessions: Map<number, ShellSession>;
  declare next: number;
  // pty: node-pty; env: the app's environment, which each shell's is made from;
  // onData(id, text) and onExit(id, code, signal) are told everything a shell does
  constructor({ pty, env = process.env, locale = "", version = "", log = () => {}, onData = () => {},
                onExit = () => {} }: ShellsOptions) {
    Object.assign(this, { pty, env, locale, version, log, onData, onExit });
    this.sessions = new Map();
    this.next = 1;
  }

  home() {
    return this.env.HOME || os.homedir();
  }

  // the project's folder when it is one, else the home folder, where a new Terminal
  // window opens
  folderFor(folder: string) {
    try {
      if (typeof folder === "string" && path.isAbsolute(folder) && fs.statSync(folder).isDirectory()) return folder;
    } catch (e) { /* gone or unreadable */ }
    return this.home();
  }

  start({ lane = "", folder = "", cols, rows }: { lane?: string; folder?: string; cols?: number; rows?: number } = {}) {
    const account = os.userInfo();
    const shell = loginShell(account.shell, this.env.SHELL);
    const cwd = this.folderFor(folder);
    const env = shellEnv(this.env, { shell, home: this.home(), user: account.username, locale: this.locale,
                                     version: this.version });
    return this.launch({ argv: [shell, ...shellArgs(shell)], cwd, env, cols, rows, lane, shell });
  }

  // a program in a pseudo terminal in place of a shell, in the same session handling
  // as start: argv[0] is the program, env is its whole environment, and the folder
  // must be there (it is not replaced by the home folder)
  startCommand({ argv, cwd, env, cols, rows, lane = "" }: { argv: string[]; cwd: string; env: Environment; cols?: number; rows?: number; lane?: string }) {
    if (!Array.isArray(argv) || !argv.length || argv.some(a => typeof a !== "string") || !path.isAbsolute(argv[0]))
      throw new Error("a command needs an absolute program path");
    if (!fs.statSync(cwd).isDirectory()) throw new Error("the command's folder is not a folder");
    return this.launch({ argv, cwd, env, cols, rows, lane, shell: argv[0] });
  }

  // the board's installer for the app's first-open window: the account's login shell,
  // run as an interactive login shell (-l -i) that hands over to bash running the
  // folder's install.sh, so that claude and codex are found through the person's
  // .zprofile and .zshrc as they are in Terminal. the environment is a shell's, plus
  // the switch that puts the installer in app mode (shellEnv drops FACILITATOR_ names,
  // so the switch and the app's Python are added after)
  startSetup({ folder, cols, rows, appPython = "" }: { folder: string; cols?: number; rows?: number; appPython?: string }) {
    return this.startScript({ script: path.join(folder, "install.sh"), name: "facilitator-setup", lane: "setup", folder, cols, rows, appPython });
  }

  // the phone's steps for the same box ("Set up your phone", from the bar's phone button and Settings):
  // the folder's app/phone-setup.sh, which runs `facilitator bridge setup` and `facilitator bridge on`,
  // started exactly as the installer is, in the box's app mode
  startPhone({ folder, cols, rows }: { folder: string; cols?: number; rows?: number }) {
    return this.startScript({ script: path.join(folder, "app", "phone-setup.sh"), name: "facilitator-phone", lane: "phone", folder, cols, rows });
  }

  // a script of the board folder in the account's login shell, in a pseudo terminal: the same start for both
  startScript({ script, name, lane, folder, cols, rows, appPython = "" }: { script: string; name: string; lane: string; folder: string; cols?: number; rows?: number; appPython?: string }) {
    const account = os.userInfo();
    const shell = loginShell(account.shell, this.env.SHELL);
    const env = shellEnv(this.env, { shell, home: this.home(), user: account.username, locale: this.locale,
                                     version: this.version });
    env.FACILITATOR_INSTALL_FROM_APP = "1";
    // the copy of the app's Python beside the board folder (setup-view.js), to make
    // data/.venv again from if it is missing
    if (appPython) env.FACILITATOR_APP_PYTHON = appPython;
    return this.startCommand({
      argv: [shell, "-l", "-i", "-c", 'exec /bin/bash "$1"', name, script],
      cwd: folder, env, cols, rows, lane,
    });
  }

  launch({ argv, cwd, env, cols, rows, lane, shell }: { argv: string[]; cwd: string; env: Environment; cols?: number; rows?: number; lane: string; shell: string }) {
    const c = size(cols, 80, MAX_COLS);
    const r = size(rows, 24, MAX_ROWS);
    const p = this.pty.spawn(argv[0], argv.slice(1), { name: "xterm-256color", cols: c, rows: r, cwd, env });
    const s: ShellSession = { id: this.next++, lane: String(lane), folder: cwd, shell, pty: p, pid: p.pid, cols: c, rows: r,
                alive: true, out: "", timer: null, exit: null, process: commandName(shell), ending: null,
                ended: null, killTimer: null };
    this.sessions.set(s.id, s);
    p.onData(data => this.gather(s, data));
    p.onExit(({ exitCode, signal }) => this.exited(s, exitCode, signal));
    this.log({ kind: "terminal", event: "started", id: s.id, cols: c, rows: r, home: cwd === this.home() });
    return { id: s.id, lane: s.lane, folder: cwd, shell, pid: s.pid };
  }

  gather(s: ShellSession, data: string) {
    s.out += data;
    if (!s.timer) s.timer = setTimeout(() => this.flush(s), FLUSH_MS);
  }

  flush(s: ShellSession) {
    clearTimeout(s.timer);
    s.timer = null;
    const data = s.out;
    s.out = "";
    if (data) this.onData(s.id, data);
  }

  exited(s: ShellSession, code: number, signal: number | undefined) {
    if (!s.alive) return;
    this.flush(s);
    s.alive = false;
    s.exit = { code, signal };
    clearTimeout(s.killTimer);
    this.sessions.delete(s.id);
    this.log({ kind: "terminal", event: "exited", id: s.id, code, signal: signal || 0, asked: !!s.ending });
    this.onExit(s.id, code, signal || 0);
    if (s.ended) s.ended();
  }

  get(id: number) {
    const s = this.sessions.get(id);
    return s && s.alive ? s : null;
  }

  write(id: number, text: string) {
    const s = this.get(id);
    if (!s || typeof text !== "string" || !text) return false;
    s.pty.write(text);
    return true;
  }

  resize(id: number, cols: number, rows: number) {
    const s = this.get(id);
    if (!s || !Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2 ||
        cols > MAX_COLS || rows > MAX_ROWS) return false;
    if (cols === s.cols && rows === s.rows) return true;
    try { s.pty.resize(cols, rows); } catch (e) { return false; }
    s.cols = cols;
    s.rows = rows;
    return true;
  }

  // a promise that settles once the shell has gone
  end(id: number): Promise<void> {
    const s = this.sessions.get(id);
    if (!s || !s.alive) return Promise.resolve();
    if (s.ending) return s.ending;
    s.ending = new Promise(done => { s.ended = done; });
    try { s.pty.kill("SIGHUP"); } catch (e) { /* already gone */ }
    s.killTimer = setTimeout(() => {
      if (!s.alive) return;
      this.log({ kind: "terminal", event: "killed", id: s.id });
      try { process.kill(s.pid, "SIGKILL"); } catch (e) { /* gone */ }
    }, KILL_AFTER_MS);
    return s.ending;
  }

  // every shell asked to end; settles when all have gone or the deadline has passed
  endAll(deadline = Date.now() + KILL_AFTER_MS + 1000) {
    const all = [...this.sessions.keys()].map(id => this.end(id));
    if (!all.length) return Promise.resolve({ ended: 0, left: 0 });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise(done => { timer = setTimeout(done, Math.max(0, deadline - Date.now())); });
    return Promise.race([Promise.all(all), late]).then(() => {
      clearTimeout(timer);
      return { ended: all.length, left: this.sessions.size };
    });
  }

  // the last word, when nothing can wait: SIGHUP to every shell at once
  endAllNow() {
    for (const s of this.sessions.values()) { try { s.pty.kill("SIGHUP"); } catch (e) { /* gone */ } }
  }

  // [{ id, lane, names }] for each shell with a job under it; none when ps fails
  runningJobs(ids: number[] | null = null): RunningJobs[] {
    const live = [...this.sessions.values()].filter(s => s.alive && (!ids || ids.includes(s.id)));
    if (!live.length) return [];
    let rows;
    try {
      rows = parsePs(execFileSync("/bin/ps", ["-A", "-o", "pid=,ppid=,comm="], { encoding: "utf8", timeout: 3000 }));
    } catch (e) {
      this.log({ kind: "terminal", event: "ps-failed", level: "error" });
      return [];
    }
    return live.map(s => ({ id: s.id, lane: s.lane, names: jobsUnder(rows, s.pid) })).filter(j => j.names.length);
  }

  // [{ id, process }] for each shell whose foreground process changed since asked last
  titles() {
    const changed = [];
    for (const s of this.sessions.values()) {
      if (!s.alive) continue;
      let name = "";
      try { name = commandName(s.pty.process); } catch (e) { name = ""; }
      if (name && name !== s.process) {
        s.process = name;
        changed.push({ id: s.id, process: name });
      }
    }
    return changed;
  }

  list() {
    return [...this.sessions.values()].map(s => ({ id: s.id, lane: s.lane, folder: s.folder, pid: s.pid,
                                                   cols: s.cols, rows: s.rows, alive: s.alive, process: s.process,
                                                   tty: s.pty.ptsName || null }));
  }
}

module.exports = { Shells, KILL_AFTER_MS } satisfies Api;
export type Api = { Shells: typeof Shells; KILL_AFTER_MS: typeof KILL_AFTER_MS };
