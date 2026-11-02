// the board guard as the app sees it (root S3, S12): started with three pipes, its
// events read one JSON line at a time, commands written to its input, started once
// more after an exit nobody asked for, and told to quit at the end. the app holds
// the only copy of the write end of the guard's input, so when the app dies for any
// reason the guard reads end of input; with --own-board, which this app passes, it
// then leaves the board running for the phone and the agents, and the app's next
// launch adopts it. only a quit the app sends stops the board; a detach, sent when a
// new copy of the app is to take over, leaves it running as a death does
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const readline: typeof import("node:readline") = require("node:readline");

const TWICE_TEXT = "The board helper stopped twice within a minute.";
const RESTART_WINDOW_MS = 60000;

function startGuard({ argv, cwd, env, onEvent, onExit }: GuardStart): GuardProcess {
  const child = spawn(argv[0], argv.slice(1), { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  let exited = false;
  let tail = "";
  const finish: (info: GuardExit) => void = info => {
    if (exited) return;
    exited = true;
    onExit(info);
  };
  readline.createInterface({ input: child.stdout }).on("line", line => {
    let event;
    try { event = JSON.parse(line); } catch (e) { return; }   // one json object per line (root S3)
    if (event && typeof event.event === "string") onEvent(event);
  });
  child.stderr.on("data", chunk => { tail = (tail + chunk).slice(-4096); });   // shown, never logged
  child.stdin.on("error", () => {});   // the guard may already be gone
  child.on("exit", (code, signal) => finish({ code, signal, tail }));
  child.on("error", error => finish({ code: null, signal: null, tail: String((error && error.message) || error) }));
  return {
    pid: child.pid,
    send: line => { if (!exited && child.stdin.writable) child.stdin.write(line + "\n"); },
    end: () => { try { child.stdin.end(); } catch (e) { /* gone */ } },
    exited: () => exited,
  };
}

class GuardClient {
  declare argv: string[];
  declare cwd: string;
  declare env: EnvVars;
  declare onEvent: (event: GuardEvent) => void;
  declare onFatal: (text: string, tail: string) => void;
  declare log: AppLog;
  declare now: () => number;
  declare restartWindowMs: number;
  declare current: GuardProcess | null;
  declare quitting: boolean;
  declare lastUnexpected: number;
  declare waiters: ((result: GuardQuit) => void)[];
  declare pid: number | null | undefined;
  // argv, cwd, env: how to start the guard; onEvent(event) for every event;
  // onFatal(text) when it stopped twice within a minute; log: the app's log
  constructor({ argv, cwd, env, onEvent, onFatal, log, now = Date.now, restartWindowMs = RESTART_WINDOW_MS }: GuardClientOptions) {
    Object.assign(this, { argv, cwd, env, onEvent, onFatal, log, now, restartWindowMs });
    this.current = null;
    this.quitting = false;
    this.lastUnexpected = 0;
    this.waiters = [];
    this.pid = null;
  }

  start() {
    const guard = startGuard({
      argv: this.argv, cwd: this.cwd, env: this.env,
      onEvent: event => this._event(guard, event),
      onExit: info => this._exit(guard, info),
    });
    this.current = guard;
    this.pid = guard.pid;
    return guard;
  }

  alive() {
    return !!this.current && !this.current.exited();
  }

  _event(guard: GuardProcess, event: GuardEvent) {
    if (guard !== this.current) return;
    if (event.event === "hello") this.log.attach(line => guard.send("log " + line));
    if (event.event === "bye") this._settle({ bye: true });
    this.onEvent(event);
  }

  _exit(guard: GuardProcess, info: GuardExit) {
    if (guard !== this.current) return;
    this.log.detach();
    if (this.quitting) {
      this._settle({ exited: true, code: info.code, signal: info.signal });
      return;
    }
    // an exit nobody asked for: noted through the next guard, and started once more
    this.log({ kind: "guard-exit", code: info.code, signal: info.signal, level: "error" });
    const now = this.now();
    if (this.lastUnexpected && now - this.lastUnexpected < this.restartWindowMs) {
      this.lastUnexpected = now;
      this.current = null;
      this.onFatal(TWICE_TEXT, info.tail);
      return;
    }
    this.lastUnexpected = now;
    this.start();
  }

  // the error page's Try again: the guard's own retry, or a new guard after it
  // stopped twice
  retry() {
    if (this.alive()) this.current!.send("retry");
    else this.start();
  }

  // a line to the guard's input (the window's `pass`); false when there is no guard
  // to hear it
  say(line: string): boolean {
    if (!this.alive()) return false;
    this.current!.send(line);
    return true;
  }

  // quit: send `quit` and resolve on `bye`, on the guard's exit, or after timeoutMs,
  // whichever comes first (root S12, step 3). detach is the same with `detach`, which
  // leaves the board running for a new copy of the app (facilitator restart)
  quit(timeoutMs: number, command = "quit"): Promise<GuardQuit> {
    this.quitting = true;
    if (!this.alive()) return Promise.resolve({ none: true });
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve({ timedOut: true }), Math.max(0, timeoutMs));
      this.waiters.push(result => { clearTimeout(timer); resolve(result); });
      this.current!.send(command);
    });
  }

  detach(timeoutMs: number) {
    return this.quit(timeoutMs, "detach");
  }

  _settle(result: GuardQuit) {
    const waiting = this.waiters.splice(0);
    for (const done of waiting) done(result);
  }
}

module.exports = { startGuard, GuardClient, TWICE_TEXT } satisfies Api;
export type Api = { startGuard: typeof startGuard; GuardClient: typeof GuardClient; TWICE_TEXT: typeof TWICE_TEXT };
