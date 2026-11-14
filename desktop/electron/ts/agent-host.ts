// the agent host: where the app runs the board's agents. the board's operator, a python
// program in data/operator, decides which agent starts and drives its conversation over
// ACP; the host starts each agent's adapter in a utility process of its own, on
// electron's own node (agent-shim.js), and relays its lines to and from the operator.
// no other node is looked for or carried, and the RunAsNode fuse stays off.
//
// it listens on a socket made fresh at each launch with mode 600, in a folder of this
// account's alone (mode 700, checked for its ownership and mode before use) under macOS's
// per-user temporary folder, named after the board's operator folder (socketFor; the
// facilitator command works the same path out, agent_host_socket), so the path stays
// short enough for a socket and is the same for every copy of the app: an operator left
// running across an app crash or an update finds the next copy's host at the same place.
// each connection runs one agent, one JSON object per line both ways:
//
//   host to operator  {"challenge": c}                    at once
//   operator to host  {"agent", "folder", "cwd", "env",   the first line: start this agent, with the proof
//                      "nonce": n, "proof": p}            that it holds the operator's key (below)
//   host to operator  {"refused": reason[, "seal"]}       it is not started, and the connection closes
//   host to operator  {"pid": n, "seal": s}               the utility process runs
//   operator to host  {"in": line}                        one ACP line for the adapter
//   host to operator  {"out": line}                       one ACP line from the adapter
//   host to operator  {"err": text}                       the adapter's standard error
//   operator to host  {"end": true}                       end this agent (closing the connection does too)
//   host to operator  {"exit": code}                      it has ended, and the connection closes;
//                                                         "closing": true when the app's own quit ended it
//
// only the board's operator is answered: it proves it holds the key it shares with the
// board (data/operator/operator.key, the key of board.py's own proofs and seals) with p,
// an HMAC-SHA256 under that key of "facilitator-agent-host-start", c and n, one per line,
// and the host seals its first answer to it with an HMAC of "facilitator-agent-host-answer",
// n and c, so the operator acts on no other program's socket. a caller with no such proof
// is refused, unsealed, and nothing is started.
//
// nothing in a request is run as a program or used as a path to run. the agent's name
// picks the adapter's entry from the table below, in the folder of the copy the board's
// own pinned lockfile names (data/operator/agents/<agent>/<the first 16 digits of its
// SHA-256>), which must hold its stamp and its own lockfile with that SHA-256; the
// request's folder must be that folder. the working folder must be inside the home
// folder, and the environment may hold only the keys the operator's clean one has
// (acp.KEEP, the entry's own, the codex variables, which must name places inside the pin
// folder, and lanes.MARK_ENV). nothing from the app's own environment is added. the
// shim runs from the app itself (app.asar).
//
// an agent ends in the order acp.Client.close used for a program it started itself: its
// input is ended first, so each adapter shuts its own agent down, then the utility
// process and every process below it, found by parent pid (read just before the input
// ends), get SIGTERM, and whatever is left after GRACE_MS gets SIGKILL. never a signal to
// a process group: a utility process shares the app's. the app's quit ends every agent
// before the app exits. a utility process that fails with a fatal error is logged, and
// its end goes to the operator as any end does
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const net: typeof import("node:net") = require("node:net");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { execFile, execFileSync }: typeof import("node:child_process") = require("node:child_process");
const { StringDecoder }: typeof import("node:string_decoder") = require("node:string_decoder");

const SOCKET = "agent-host.sock";
const FOLDER_PREFIX = "facilitator-";    // the socket's folder: this and 12 digits of the operator folder's SHA-256
const SOCKET_MAX = 103;                  // bytes a socket's path may take on macOS
const KEY_FILE = "operator.key";         // board.KEY_FILE, in the operator folder
const KEY_SHAPE = /^[0-9a-f]{64}$/;      // board.KEY_SHAPE
const NONCE = /^[0-9a-f]{32}$/;
const STAMP = "installed-lock.sha256";   // agents.STAMP: the SHA-256 of the lockfile a pin folder was installed from
const PIN = /^[0-9a-f]{16}$/;            // agents.PIN_CHARS hex digits of that SHA-256 name the folder
// acp.KEEP: what an agent program may know of the operator's environment
const KEEP = ["HOME", "USER", "LOGNAME", "PATH", "SHELL", "LANG", "TMPDIR", "CODEX_HOME"];
const MARK = "FACILITATOR_OPERATOR_AGENT";   // lanes.MARK_ENV, set for every agent the operator starts
// agents.KNOWN, as far as the host needs it: the folder in the board holding each agent's
// pinned lockfile, its adapter's entry inside its pin folder, the variables its entry adds,
// and those of them that name a place, which must be inside the pin folder
const AGENTS: Record<string, HostAgent> = {
  claude: { package: "app/agent_operator/agents/claude", entry: "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js",
            env: ["CLAUDE_AGENT_ACP_PROTOCOL"], inside: [] },
  codex: { package: "app/agent_operator/agents/codex", entry: "node_modules/@agentclientprotocol/codex-acp/dist/index.js",
           env: ["INITIAL_AGENT_MODE", "NO_BROWSER", "CODEX_PATH", "CODEX_MANAGED_BY_NPM", "CODEX_MANAGED_PACKAGE_ROOT"],
           inside: ["CODEX_PATH", "CODEX_MANAGED_PACKAGE_ROOT"] },
};
const SERVICE = "Facilitator agent";
const GRACE_MS = 4000;           // between SIGTERM and SIGKILL, as acp.Client.close
const LOOK_MS = 100;             // how often the processes of an ending agent are looked at
const DRAIN_MS = 1000;           // after the process ends, how long its output may still come
const REQUEST_MAX = 1 << 20;     // characters the first line may take
const PS = "/bin/ps";

// the real path, or null when there is none
function real(place: string): string | null {
  try { return fs.realpathSync(place); } catch (e) { return null; }
}

function inside(place: string, top: string): boolean {
  return place === top || place.startsWith(top + path.sep);
}

function sha256(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function fileSha256(file: string): string | null {
  try { return sha256(fs.readFileSync(file)); } catch (e) { return null; }
}

// board.py's _mac: an HMAC-SHA256 under the key of the parts, one per line, in hex
function mac(key: string, ...parts: string[]): string {
  return crypto.createHmac("sha256", key).update(parts.join("\n")).digest("hex");
}

function sameHex(a: unknown, b: string): boolean {
  return typeof a === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

// the operator's key, or "" when there is none to read
function readKey(operatorFolder: string): string {
  try {
    const key = fs.readFileSync(path.join(operatorFolder, KEY_FILE), "utf8").trim();
    return KEY_SHAPE.test(key) ? key : "";
  } catch (e) {
    return "";
  }
}

// macOS's per-user temporary folder, as getconf names it, else node's (TMPDIR)
function userTemp(): string {
  try {
    const named = execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8", timeout: 5000 }).trim();
    if (path.isAbsolute(named)) return named;
  } catch (e) { /* not macOS, or getconf did not answer */ }
  return os.tmpdir();
}

// the socket the host of the board whose operator folder this is listens on: in a folder
// of its own under the per-user temporary folder, named after the operator folder's real path
function socketFor(operatorFolder: string): string {
  return path.join(userTemp(), FOLDER_PREFIX + sha256(fs.realpathSync(operatorFolder)).slice(0, 12), SOCKET);
}

// the request, checked: what to fork, or the reason it is refused. board is the board's
// folder, whose app/ holds the pinned lockfiles and whose data/operator the copies
function checkRequest(request: unknown, board: string, home: string): HostStart | { refused: string } {
  if (!request || typeof request !== "object" || Array.isArray(request)) return { refused: "the request is not an object" };
  const { agent, folder, cwd, env } = request as Record<string, unknown>;
  if (typeof agent !== "string" || !Object.hasOwn(AGENTS, agent)) return { refused: "it names an agent the app does not run" };
  const known = AGENTS[agent];
  const pinned = fileSha256(path.join(board, known.package, "package-lock.json"));
  if (!pinned) return { refused: "the board has no pinned copy of this agent" };
  const room = real(path.join(board, "data", "operator", "agents", agent));
  const pin = room ? real(path.join(room, pinned.slice(0, 16))) : null;
  if (!room || !pin || path.dirname(pin) !== room || !PIN.test(path.basename(pin)))
    return { refused: "the pinned copy of the agent is not downloaded" };
  const asked = typeof folder === "string" && path.isAbsolute(folder) ? real(folder) : null;
  if (asked !== pin) return { refused: "its folder is not the pinned copy of the agent" };
  let stamp = "";
  try { stamp = fs.readFileSync(path.join(pin, STAMP), "utf8").trim(); } catch (e) { stamp = ""; }
  if (stamp !== pinned || fileSha256(path.join(pin, "package-lock.json")) !== pinned)
    return { refused: "the pinned copy of the agent is not fully downloaded" };
  const entry = real(path.join(pin, known.entry));
  if (!entry || !inside(entry, pin) || !fs.statSync(entry).isFile()) return { refused: "its copy of the agent has no adapter" };
  const top = real(home);
  const where = typeof cwd === "string" && path.isAbsolute(cwd) ? real(cwd) : null;
  if (!top || !where || !inside(where, top) || !fs.statSync(where).isDirectory())
    return { refused: "its working folder is not a folder inside the home folder" };
  if (!env || typeof env !== "object" || Array.isArray(env)) return { refused: "its environment is not an object" };
  const allowed = new Set([...KEEP, ...known.env, MARK]);
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (!allowed.has(name)) return { refused: `its environment holds ${JSON.stringify(name.slice(0, 40))}, which no agent is given` };
    if (typeof value !== "string" || value.includes("\0")) return { refused: `its environment's ${name} is not text` };
    if (known.inside.includes(name)) {
      const named = path.isAbsolute(value) ? real(value) : null;
      if (!named || !inside(named, pin)) return { refused: `its environment's ${name} is not inside its copy of the agent` };
    }
    kept[name] = value;
  }
  return { agent, pin, entry, cwd: where, env: kept };
}

// every process now as [pid, parent pid, zombie], from one read of ps; null when it cannot be read
function readProcesses(): Promise<ProcessRow[] | null> {
  return new Promise(resolve => {
    execFile(PS, ["-A", "-o", "pid=,ppid=,stat="], { timeout: 10000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      if (error) {
        resolve(null);
        return;
      }
      const rows: ProcessRow[] = [];
      for (const line of String(stdout).split("\n")) {
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 3 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1]))
          rows.push({ pid: Number(parts[0]), ppid: Number(parts[1]), zombie: parts[2].startsWith("Z") });
      }
      resolve(rows);
    });
  });
}

// the live processes below root, root left out, by parent pid
function below(rows: ProcessRow[], root: number): number[] {
  const children = new Map<number, number[]>();
  for (const row of rows) {
    if (row.zombie) continue;
    if (!children.has(row.ppid)) children.set(row.ppid, []);
    children.get(row.ppid)!.push(row.pid);
  }
  const found = new Set<number>();
  const waiting = [root];
  while (waiting.length) {
    for (const pid of children.get(waiting.pop()!) || []) {
      if (pid !== root && !found.has(pid)) {
        found.add(pid);
        waiting.push(pid);
      }
    }
  }
  return [...found];
}

// lines out of a stream of bytes, the last one held until its end comes
function lineSplitter(onLine: (line: string) => void) {
  const decoder = new StringDecoder("utf8");
  let held = "";
  return {
    push(chunk: Buffer | string) {
      held += typeof chunk === "string" ? chunk : decoder.write(chunk);
      let at;
      while ((at = held.indexOf("\n")) >= 0) {
        const line = held.slice(0, at);
        held = held.slice(at + 1);
        onLine(line);
      }
    },
    end() {
      held += decoder.end();
      if (held) onLine(held);
      held = "";
    },
  };
}

const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));

class AgentHost {
  declare board: string;
  declare folder: string;
  declare home: string;
  declare shim: string;
  declare fork: AgentHostOptions["fork"];
  declare log: Logger;
  declare kill: (pid: number, signal: NodeJS.Signals | 0) => void;
  declare processes: () => Promise<ProcessRow[] | null>;
  declare graceMs: number;
  declare server: import("node:net").Server | null;
  declare agents: Set<HostedAgent>;
  declare closed: boolean;
  declare socket: string;
  declare named: string | null;
  // board: the board's folder (its data/operator is the operator's); home: the folder every
  // agent's working folder must be inside; shim: agent-shim.js, in the app; fork: electron's
  // utilityProcess.fork (a test passes a stand-in, with its own kill, processes and socket)
  constructor({ board, home, shim, fork, log, kill, processes, graceMs, socket }: AgentHostOptions) {
    Object.assign(this, { board, home, shim, fork, log });
    this.folder = path.join(board, "data", "operator");
    this.named = socket || null;
    this.socket = "";
    this.kill = kill || ((pid, signal) => { process.kill(pid, signal); });
    this.processes = processes || readProcesses;
    this.graceMs = graceMs === undefined ? GRACE_MS : graceMs;
    this.server = null;
    this.agents = new Set();
    this.closed = false;
  }

  // listening, made fresh: true once it is, false (said in the log) when it cannot be.
  // the operator folder is made when it is missing, in a data folder that must be there;
  // the socket's folder too, with mode 700, and it is used only while it is a folder of
  // this account's that no other can open
  async start(): Promise<boolean> {
    if (this.server) return true;
    const fail = (why: string) => {
      // the log never holds a path: a fixed reason, or the error's code
      this.log({ kind: "agent-host", event: "not-listening", why, level: "error" });
      return false;
    };
    try {
      for (const folder of ["operator", "socket"]) {
        if (folder === "socket") {
          this.socket = this.named || socketFor(this.folder);
          if (Buffer.byteLength(this.socket) > SOCKET_MAX) return fail("socket-path-too-long");
        }
        const dir = folder === "operator" ? this.folder : path.dirname(this.socket);
        try {
          fs.mkdirSync(dir, { mode: 0o700 });
        } catch (e) {
          if (e.code !== "EEXIST") throw e;
        }
        const seen = fs.lstatSync(dir);
        if (!seen.isDirectory() || seen.isSymbolicLink() || (process.getuid && seen.uid !== process.getuid()))
          return fail(`${folder}-folder-not-own`);
        if (folder === "operator") fs.chmodSync(dir, 0o700);
        else if ((seen.mode & 0o077) !== 0) return fail("socket-folder-not-private");
      }
      fs.rmSync(this.socket, { force: true });
    } catch (e) {
      return fail(String(e.code || "unexpected"));
    }
    return new Promise(resolve => {
      const server = net.createServer(connection => this.connection(connection));
      server.on("error", error => {
        this.log({ kind: "agent-host", event: "not-listening", why: String((error as NodeJS.ErrnoException).code || "unexpected"),
                   level: "error" });
        if (!server.listening) this.server = null;
        resolve(false);
      });
      server.listen(this.socket, () => {
        try { fs.chmodSync(this.socket, 0o600); } catch (e) { /* the folder's mode keeps others out */ }
        this.log({ kind: "agent-host", event: "listening" });
        resolve(true);
      });
      this.server = server;
    });
  }

  // one connection: a challenge goes at once; the first line is the request, with its
  // proof, and each line after it goes to the agent
  connection(connection: import("node:net").Socket) {
    let agent: HostedAgent | null = null;
    let decided = false;
    const challenge = crypto.randomBytes(16).toString("hex");
    connection.on("error", () => {});
    connection.write(JSON.stringify({ challenge }) + "\n");
    const split = lineSplitter(line => {
      if (!decided) {
        decided = true;
        agent = this.begin(connection, line, challenge);
        return;
      }
      if (agent) agent.from(line);
    });
    connection.on("data", chunk => {
      if (decided && !agent) return;
      split.push(chunk);
      if (!decided && chunk.length && connection.bytesRead > REQUEST_MAX) {
        decided = true;
        this.refuse(connection, "the request is too long");
      }
    });
    connection.on("close", () => {
      if (agent) agent.end(false);
    });
  }

  // seal: the operator proved itself, and the answer carries the host's seal. closing:
  // the app is closing, which the operator takes as the host being away. the log gets the
  // reason without anything a fork's error may name (logged)
  refuse(connection: import("node:net").Socket, reason: string, { seal = "", closing = false, logged = reason } = {}) {
    this.log({ kind: "agent-host", event: "refused", why: logged });
    connection.end(JSON.stringify({ refused: reason, ...(seal ? { seal } : {}), ...(closing ? { closing } : {}) }) + "\n");
  }

  // the request read, its proof and then its contents checked, and the agent's utility
  // process forked
  begin(connection: import("node:net").Socket, line: string, challenge: string): HostedAgent | null {
    if (this.closed) {
      this.refuse(connection, "the app is closing", { closing: true });
      return null;
    }
    let request: unknown = null;
    try { request = JSON.parse(line); } catch (e) { request = null; }
    const { nonce, proof } = (request && typeof request === "object" ? request : {}) as { nonce?: unknown; proof?: unknown };
    const key = readKey(this.folder);
    if (!key || typeof nonce !== "string" || !NONCE.test(nonce)
        || !sameHex(proof, mac(key, "facilitator-agent-host-start", challenge, nonce))) {
      this.refuse(connection, "the request did not prove it comes from this board's operator");
      return null;
    }
    const seal = mac(key, "facilitator-agent-host-answer", nonce, challenge);
    let checked: ReturnType<typeof checkRequest>;
    try {
      checked = checkRequest(request, this.board, this.home);
    } catch (e) {
      checked = { refused: "the request could not be checked" };
    }
    if ("refused" in checked) {
      this.refuse(connection, checked.refused, { seal });
      return null;
    }
    let child: HostChild;
    try {
      // neither allowLoadingUnsignedLibraries nor disclaim: the agent's file access is
      // asked of the person in the app's name, as before
      child = this.fork(this.shim, [checked.entry], { cwd: checked.cwd, env: checked.env, stdio: ["ignore", "pipe", "pipe"],
                                                      serviceName: SERVICE });
    } catch (e) {
      this.refuse(connection, `its process did not start (${e instanceof Error ? e.message : String(e)})`,
                  { seal, logged: "its process did not start" });
      return null;
    }
    const agent = new HostedAgent(this, connection, child, checked.agent, seal);
    this.agents.add(agent);
    return agent;
  }

  // every agent ended, for the app's quit: no connection is taken from here on, and
  // this resolves once each has ended, or at the deadline (Date.now() milliseconds), with
  // how many were running and how many are left
  async endAll(deadline: number): Promise<{ ended: number; left: number }> {
    this.close();
    const all = [...this.agents];
    if (!all.length) return { ended: 0, left: 0 };
    await Promise.race([Promise.all(all.map(a => a.end(true))), sleep(Math.max(0, deadline - Date.now()))]);
    return { ended: all.length, left: all.filter(a => !a.exited).length };
  }

  // no more connections, and the socket taken away
  close() {
    this.closed = true;
    if (this.server) this.server.close();
    this.server = null;
    if (this.socket) {
      try { fs.rmSync(this.socket, { force: true }); } catch (e) { /* the next launch makes it fresh */ }
    }
  }
}

class HostedAgent {
  declare host: AgentHost;
  declare connection: import("node:net").Socket;
  declare child: HostChild;
  declare name: string;
  declare pid: number | null;
  declare exited: boolean;
  declare closing: boolean;
  declare ending: Promise<void> | null;
  // lines for the operator held until the pid has gone
  declare waiting: string[];
  declare streamsOpen: number;
  declare exitCode: number | null;
  declare told: boolean;
  declare exitWaiters: (() => void)[];
  declare seal: string;
  constructor(host: AgentHost, connection: import("node:net").Socket, child: HostChild, name: string, seal: string) {
    Object.assign(this, { host, connection, child, name, seal });
    this.pid = null;
    this.exited = false;
    this.closing = false;
    this.ending = null;
    this.waiting = [];
    this.streamsOpen = 0;
    this.exitCode = null;
    this.told = false;
    this.exitWaiters = [];
    child.on("spawn", () => {
      this.pid = child.pid || null;
      this.write({ pid: this.pid, seal: this.seal });
      for (const held of this.waiting.splice(0)) this.send(held);
      host.log({ kind: "agent-host", event: "started", agent: name, pid: this.pid });
    });
    child.on("exit", code => this.onExit(code));
    // a fatal error in the utility process: logged, never left to electron's error box; its
    // exit comes after it and goes to the operator as any end does
    child.on("error", type => host.log({ kind: "agent-host", event: "crashed", agent: name, type: String(type),
                                         level: "error" }));
    const out = lineSplitter(line => this.say({ out: line }));
    this.pipe(child.stdout, chunk => out.push(chunk), () => out.end());
    const decoder = new StringDecoder("utf8");
    this.pipe(child.stderr, chunk => {
      const text = decoder.write(chunk);
      if (text) this.say({ err: text });
    }, () => {});
  }

  // one of its output pipes read to its end
  pipe(stream: NodeJS.ReadableStream | null, take: (chunk: Buffer) => void, finish: () => void) {
    if (!stream) return;
    this.streamsOpen += 1;
    stream.on("data", (chunk: Buffer) => take(chunk));
    stream.on("error", () => {});
    stream.on("end", () => {
      finish();
      this.streamsOpen -= 1;
      this.maybeTell();
    });
  }

  // one line to the operator, held back until the pid has gone first
  say(message: Record<string, unknown>) {
    const line = JSON.stringify(message);
    if (this.pid === null && !this.exited) this.waiting.push(line);
    else this.send(line);
  }

  write(message: Record<string, unknown>) {
    this.send(JSON.stringify(message));
  }

  send(line: string) {
    if (!this.connection.destroyed && this.connection.writable) this.connection.write(line + "\n");
  }

  // one line from the operator: an ACP line for the adapter, or the end
  from(line: string) {
    let said: unknown = null;
    try { said = JSON.parse(line); } catch (e) { return; }
    if (!said || typeof said !== "object") return;
    const { in: text, end } = said as { in?: unknown; end?: unknown };
    if (typeof text === "string") {
      if (!this.exited && !this.ending) {
        try { this.child.postMessage({ line: text }); } catch (e) { /* it has ended; its exit says so */ }
      }
    } else if (end === true) {
      this.end(false);
    }
  }

  onExit(code: number) {
    this.exited = true;
    this.exitCode = typeof code === "number" ? code : null;
    for (const done of this.exitWaiters.splice(0)) done();
    // what it wrote last may still be on its way: told once both pipes end, or after DRAIN_MS
    setTimeout(() => this.tell(), DRAIN_MS).unref();
    this.maybeTell();
  }

  maybeTell() {
    if (this.exited && this.streamsOpen <= 0) this.tell();
  }

  // the operator told it has ended, and the connection closed
  tell() {
    if (this.told) return;
    this.told = true;
    for (const held of this.waiting.splice(0)) this.send(held);
    this.host.agents.delete(this);
    this.host.log({ kind: "agent-host", event: "ended", agent: this.name, pid: this.pid, code: this.exitCode,
                    closing: this.closing || undefined });
    if (!this.connection.destroyed) {
      this.connection.end(JSON.stringify(this.closing ? { exit: this.exitCode, closing: true } : { exit: this.exitCode }) + "\n");
    }
  }

  waitExit(ms: number): Promise<boolean> {
    if (this.exited) return Promise.resolve(true);
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(this.exited), ms);
      this.exitWaiters.push(() => { clearTimeout(timer); resolve(true); });
    });
  }

  alive(pid: number): boolean {
    try {
      this.host.kill(pid, 0);
      return true;
    } catch (e) {
      return e.code === "EPERM";
    }
  }

  signal(pid: number, signal: NodeJS.Signals) {
    try { this.host.kill(pid, signal); } catch (e) { /* gone already */ }
  }

  // its input ended, then SIGTERM to its process and every one below it, then SIGKILL to
  // what is left after the grace; never to a group. closing: the app's own quit ends it
  end(closing: boolean): Promise<void> {
    if (closing) this.closing = true;
    if (this.ending) return this.ending;
    this.ending = (async () => {
      const root = this.pid;
      // the processes below it are read before its input ends: one its adapter leaves
      // behind as it shuts down is then no longer below it, but is still ended here
      const rows = root === null ? null : await this.host.processes();
      try { this.child.postMessage({ end: true }); } catch (e) { /* it has ended */ }
      if (root === null) {
        // never started: nothing below it to look for
        if (!this.exited) this.child.kill();
        await this.waitExit(this.host.graceMs);
        return;
      }
      const tree = new Set<number>([root]);
      for (const pid of rows ? below(rows, root) : []) tree.add(pid);
      if (!this.exited) this.child.kill();
      for (const pid of tree) if (pid !== root) this.signal(pid, "SIGTERM");
      const stop = Date.now() + this.host.graceMs;
      let left = [...tree];
      while (Date.now() < stop) {
        const now = await this.host.processes();
        // a process ended into a zombie counts as gone; one whose parent ended is still looked for by its pid
        const zombies = new Set((now || []).filter(r => r.zombie).map(r => r.pid));
        const found: number[] = [];
        for (const pid of tree) {
          if (!now || !this.alive(pid) || zombies.has(pid)) continue;
          for (const more of below(now, pid)) if (!tree.has(more)) found.push(more);
        }
        for (const pid of found) {
          tree.add(pid);
          this.signal(pid, "SIGTERM");    // started since: it ends the same way
        }
        left = [...tree].filter(pid => (pid === root ? !this.exited : this.alive(pid) && !zombies.has(pid)));
        if (!left.length) break;
        await sleep(LOOK_MS);
      }
      for (const pid of left) this.signal(pid, "SIGKILL");
      if (left.length) this.host.log({ kind: "agent-host", event: "killed", agent: this.name, pid: root, left: left.length });
      await this.waitExit(this.host.graceMs);
    })();
    return this.ending;
  }
}

module.exports = { AgentHost, checkRequest, below, mac, socketFor, AGENTS, KEEP, MARK } satisfies Api;
export type Api = { AgentHost: typeof AgentHost; checkRequest: typeof checkRequest; below: typeof below; mac: typeof mac; socketFor: typeof socketFor; AGENTS: typeof AGENTS; KEEP: typeof KEEP; MARK: typeof MARK };
