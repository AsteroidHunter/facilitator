// the agent host (src/agent-host.js) under plain node, with nothing of electron: its fork
// is a stand-in that runs the real agent-shim.js in a node child process, with
// process.parentPort made from node's own message channel, and a stand-in adapter that
// echoes what it is sent. only a caller holding the operator's key is answered, and the
// host seals its answer to it; requests are checked (an unknown agent, a folder that is
// not the copy the board's pinned lockfile names, a copy not fully downloaded, a working
// folder outside home, an environment key no agent is given, a codex variable naming a
// place outside the pin folder); the socket's folder must be this account's alone and its
// path short enough; the relay carries lines both ways, the input ending ends the
// adapter, a fatal error in the utility process is logged, and ending a tree of sleeping
// processes (one in a session of its own, some ignoring SIGTERM) leaves none, with no
// signal ever sent to a process group
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const cp: typeof import("node:child_process") = require("node:child_process");
const crypto: typeof import("node:crypto") = require("node:crypto");
const { EventEmitter }: typeof import("node:events") = require("node:events");
const fs: typeof import("node:fs") = require("node:fs");
const net: typeof import("node:net") = require("node:net");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const { AgentHost, below, socketFor }: import("../../ts/agent-host").Api = require("../../src/agent-host");

const SHIM = path.resolve(__dirname, "..", "..", "src", "agent-shim.js");
const CLAUDE_ENTRY = "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js";
const CODEX_ENTRY = "node_modules/@agentclientprotocol/codex-acp/dist/index.js";
const KEY = crypto.randomBytes(32).toString("hex");
const sha256 = (text: string) => crypto.createHash("sha256").update(text).digest("hex");
const mac = (key: string, ...parts: string[]) => crypto.createHmac("sha256", key).update(parts.join("\n")).digest("hex");

// a short folder: a unix socket's path must stay under 104 bytes
const scratch = fs.realpathSync(fs.mkdtempSync("/tmp/fah-"));
const home = path.join(scratch, "home");
const project = path.join(home, "project");
const board = path.join(scratch, "board");
const operator = path.join(board, "data", "operator");
for (const dir of [project, path.join(scratch, "outside"), operator]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(operator, "operator.key"), KEY + "\n", { mode: 0o600 });

// the stand-in adapter: each line is a JSON-RPC request answered on stdout; "tree" starts
// a shell in a session of its own with a sleeping child, and another that ignores SIGTERM
const ADAPTER = `import { spawn } from "node:child_process";
import readline from "node:readline";
process.stderr.write("adapter up\\n");
readline.createInterface({ input: process.stdin }).on("line", line => {
  const msg = JSON.parse(line);
  if (msg.method === "tree") {
    const calm = spawn("/bin/sh", ["-c", "sleep 300 & sleep 300; wait"], { detached: true, stdio: "ignore" });
    const stubborn = spawn("/bin/sh", ["-c", "trap '' TERM; sleep 300 & sleep 300; wait"], { stdio: "ignore" });
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { calm: calm.pid, stubborn: stubborn.pid } }) + "\\n");
    return;
  }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: {
    echo: msg.params, argv: process.argv.slice(1), cwd: process.cwd(), mark: process.env.FACILITATOR_OPERATOR_AGENT ?? null,
    secret: process.env.HOST_TEST_SECRET ?? null } }) + "\\n");
});
process.stdin.on("close", () => { process.stderr.write("input closed\\n"); setTimeout(() => process.exit(0), 50); });
`;
// the board's pinned lockfile for an agent, and the copy it names, installed with its stamp
function pinned(agent: string, entry: string, lock: string) {
  const source = path.join(board, "app", "agent_operator", "agents", agent);
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, "package-lock.json"), lock);
  const folder = copy(agent, entry, lock);
  return folder;
}
function copy(agent: string, entry: string, lock: string, stamp: string | null = sha256(lock)) {
  const folder = path.join(operator, "agents", agent, sha256(lock).slice(0, 16));
  const file = path.join(folder, entry);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, ADAPTER);
  fs.writeFileSync(path.join(path.dirname(file), "..", "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(path.join(folder, "package-lock.json"), lock);
  if (stamp) fs.writeFileSync(path.join(folder, "installed-lock.sha256"), stamp + "\n");
  return folder;
}
const claudePin = pinned("claude", CLAUDE_ENTRY, '{"lockfileVersion": 3, "name": "claude"}');
const codexPin = pinned("codex", CODEX_ENTRY, '{"lockfileVersion": 3, "name": "codex"}');
// a stamped copy of an older pin, and one outside the operator's folder
const older = copy("claude", CLAUDE_ENTRY, '{"lockfileVersion": 3, "name": "claude", "older": true}');
const elsewhere = path.join(scratch, "elsewhere");
fs.cpSync(claudePin, elsewhere, { recursive: true });
const codexProgram = path.join(codexPin, "node_modules", "@openai", "codex-darwin-arm64", "vendor", "bin", "codex");
fs.mkdirSync(path.dirname(codexProgram), { recursive: true });
fs.writeFileSync(codexProgram, "");
// what a utility process has that a node child does not: process.parentPort
const preload = path.join(scratch, "parent-port.cjs");
fs.writeFileSync(preload, "process.parentPort = { on(event, listener) { process.on('message', data => listener({ data })); } };\n");

// a key in the test's own environment, which must never reach an agent
process.env.HOST_TEST_SECRET = "never-passed";

type Forked = { modulePath: string; args: string[]; options: HostForkOptions & Record<string, unknown>; events: InstanceType<typeof EventEmitter> };
const forks: Forked[] = [];
const signals: [number, string | number][] = [];
const roots: number[] = [];

function fork(modulePath: string, args: string[], options: HostForkOptions): HostChild {
  const child = cp.spawn(process.execPath, ["--require", preload, modulePath, ...args],
                         { cwd: options.cwd, env: options.env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  const events = new EventEmitter();
  forks.push({ modulePath, args, options: options as Forked["options"], events });
  child.on("spawn", () => { roots.push(child.pid!); events.emit("spawn"); });
  child.on("exit", (code, signal) => events.emit("exit", code ?? (signal ? 128 + os.constants.signals[signal] : -1)));
  child.on("error", () => {});
  return {
    get pid() { return child.pid; },
    stdout: child.stdout,
    stderr: child.stderr,
    postMessage: message => { if (child.connected) child.send(message as object); },
    kill: () => { signals.push([child.pid!, "kill()"]); return child.kill("SIGTERM"); },
    on: (event: string, listener: (...args: unknown[]) => void) => events.on(event, listener),
  } as HostChild;
}

const logs: LogLine[] = [];
const socket = path.join(scratch, "s", "agent-host.sock");
const host = new AgentHost({
  board, home, shim: SHIM, fork, log: line => logs.push(line), graceMs: 1500, socket,
  kill: (pid, signal) => { if (signal !== 0) signals.push([pid, signal]); process.kill(pid, signal); },
});
after(() => {
  host.close();
  for (const pid of roots) { try { process.kill(pid, "SIGKILL"); } catch (e) { /* gone */ } }
  fs.rmSync(scratch, { recursive: true, force: true });
});

const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));
async function until<T>(read: () => T, ms = 15000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > end) throw new Error("timed out");
    await sleep(50);
  }
}
const alive: (pid: number) => boolean = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
function zombieOrGone(pid: number): boolean {
  const seen = cp.spawnSync("/bin/ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });
  return seen.status !== 0 || !seen.stdout.trim() || seen.stdout.trim().startsWith("Z");
}

type Said = Record<string, unknown>;
// one connection to the host, as the operator makes it: the challenge is read, and the
// request goes with the proof made with key (none at all when key is null)
function connect(at = host.socket) {
  const sock = net.createConnection(at);
  const said: Said[] = [];
  let held = "";
  let closed = false;
  const nonce = crypto.randomBytes(16).toString("hex");
  sock.on("data", chunk => {
    held += chunk.toString("utf8");
    let index;
    while ((index = held.indexOf("\n")) >= 0) {
      said.push(JSON.parse(held.slice(0, index)));
      held = held.slice(index + 1);
    }
  });
  sock.on("close", () => { closed = true; });
  sock.on("error", () => {});
  const next = (match: (line: Said) => boolean, ms = 15000) => until(() => said.find(match), ms);
  return {
    said, nonce, next,
    closed: () => closed,
    challenge: async () => String((await next(line => "challenge" in line)).challenge),
    // the request, proved with key over the host's challenge (or over another, for a replay)
    start: async (request: Said, key: string | null = KEY, over?: string) => {
      const challenge = over || String((await next(line => "challenge" in line)).challenge);
      const proof = key === null ? {} : { nonce, proof: mac(key, "facilitator-agent-host-start", challenge, nonce) };
      sock.write(JSON.stringify({ ...request, ...proof }) + "\n");
      return challenge;
    },
    send: (message: Said) => sock.write(JSON.stringify(message) + "\n"),
    close: () => sock.end(),
  };
}
const request = (fields: Said = {}) => ({
  agent: "claude", folder: claudePin, cwd: project,
  env: { HOME: home, PATH: "/usr/bin:/bin", CLAUDE_AGENT_ACP_PROTOCOL: "v1", FACILITATOR_OPERATOR_AGENT: "1" }, ...fields,
});

test("the socket is made fresh, for this account alone, in a folder of mode 700, at a short path", async () => {
  fs.chmodSync(operator, 0o755);
  fs.mkdirSync(path.dirname(socket), { mode: 0o700 });
  fs.writeFileSync(socket, "a stale file");
  assert.equal(await host.start(), true);
  assert.equal(fs.statSync(operator).mode & 0o777, 0o700);
  const sock = fs.lstatSync(host.socket);
  assert.ok(sock.isSocket(), "a socket replaced the stale file");
  assert.equal(sock.mode & 0o777, 0o600);
  // where the app puts it by itself: under the per-user temporary folder, short enough for a socket
  const named = socketFor(operator);
  assert.match(path.basename(path.dirname(named)), /^facilitator-[0-9a-f]{12}$/);
  assert.ok(Buffer.byteLength(named) <= 103);
});

// the facilitator command's agent_host_socket, run on the python the test is named
// (FACILITATOR_TEST_PYTHON, never one looked up on PATH), works out the path the host does
const testPython = process.env.FACILITATOR_TEST_PYTHON || "";
test("the facilitator command works the socket's path out as the host does",
  { skip: !(path.isAbsolute(testPython) && fs.existsSync(testPython)) && "FACILITATOR_TEST_PYTHON names no python" }, () => {
    const cli = path.resolve(__dirname, "..", "..", "..", "..", "app", "facilitator");
    const code = ["import importlib.machinery, importlib.util, sys", "from pathlib import Path",
                  "loader = importlib.machinery.SourceFileLoader('facilitator_cli', sys.argv[1])",
                  "spec = importlib.util.spec_from_loader(loader.name, loader)",
                  "cli = importlib.util.module_from_spec(spec)", "loader.exec_module(cli)",
                  "cli.OPERATOR_FOLDER = Path(sys.argv[2])", "sys.stdout.write(cli.agent_host_socket())"].join("\n");
    const said = cp.spawnSync(testPython, ["-B", "-c", code, cli, operator], { encoding: "utf8", timeout: 30000 });
    assert.equal(said.stdout, socketFor(operator), said.stderr);
  });

test("a socket folder others could open, or a path too long for a socket, is not listened on, and the log says why", async () => {
  const open = path.join(scratch, "open");
  fs.mkdirSync(open, { mode: 0o755 });
  fs.chmodSync(open, 0o755);
  const seen: LogLine[] = [];
  for (const [at, why] of [[path.join(open, "agent-host.sock"), "socket-folder-not-private"],
                           [path.join(scratch, "x".repeat(110), "agent-host.sock"), "socket-path-too-long"]]) {
    const other = new AgentHost({ board, home, shim: SHIM, fork, log: line => seen.push(line), socket: at });
    assert.equal(await other.start(), false);
    assert.equal(seen[seen.length - 1].why, why);
    assert.ok(!fs.existsSync(at));
    other.close();
  }
});

test("a caller that cannot prove it holds the operator's key is refused, unsealed, and nothing is forked", async () => {
  const before = forks.length;
  for (const how of ["no proof", "another key", "another challenge"]) {
    const c = connect();
    if (how === "no proof") await c.start(request(), null);
    else if (how === "another key") await c.start(request(), crypto.randomBytes(32).toString("hex"));
    else await c.start(request(), KEY, crypto.randomBytes(16).toString("hex"));
    const answer = await c.next(line => "refused" in line);
    assert.equal(answer.refused, "the request did not prove it comes from this board's operator", how);
    assert.ok(!("seal" in answer), how);
    await until(() => c.closed());
  }
  assert.equal(forks.length, before);
});

test("requests the host does not run are refused, sealed, with their reason, and nothing is forked", async () => {
  const cases: [Said, RegExp][] = [
    [request({ agent: "opencode" }), /an agent the app does not run/],
    [request({ agent: "toString" }), /an agent the app does not run/],
    [request({ folder: elsewhere }), /its folder is not the pinned copy of the agent/],
    [request({ folder: older }), /its folder is not the pinned copy of the agent/],
    [request({ folder: path.join(claudePin, "node_modules") }), /its folder is not the pinned copy of the agent/],
    [request({ folder: codexPin }), /its folder is not the pinned copy of the agent/],
    [request({ cwd: path.join(scratch, "outside") }), /not a folder inside the home folder/],
    [request({ cwd: "relative" }), /not a folder inside the home folder/],
    [request({ env: { HOME: home, ANTHROPIC_API_KEY: "sk" } }), /holds "ANTHROPIC_API_KEY", which no agent is given/],
    [request({ env: { HOME: home, INITIAL_AGENT_MODE: "agent" } }), /holds "INITIAL_AGENT_MODE"/],
    [request({ agent: "codex", folder: codexPin, env: { CODEX_PATH: "/usr/bin/true" } }), /CODEX_PATH is not inside its copy/],
    [request({ env: { HOME: 7 } }), /HOME is not text/],
  ];
  const before = forks.length;
  for (const [asked, reason] of cases) {
    const c = connect();
    const challenge = await c.start(asked);
    const answer = await c.next(line => "refused" in line);
    assert.match(String(answer.refused), reason);
    assert.equal(answer.seal, mac(KEY, "facilitator-agent-host-answer", c.nonce, challenge));
    await until(() => c.closed());
  }
  // the pinned copy with a stamp that is not its lockfile's, or a lockfile of its own that is not the pinned one
  const stamp = path.join(claudePin, "installed-lock.sha256");
  const kept = fs.readFileSync(stamp, "utf8");
  for (const [file, text] of [[stamp, "0".repeat(64) + "\n"], [path.join(claudePin, "package-lock.json"), "{}"]]) {
    const was = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, text);
    const c = connect();
    await c.start(request());
    assert.match(String((await c.next(line => "refused" in line)).refused), /not fully downloaded/);
    fs.writeFileSync(file, was);
  }
  assert.equal(fs.readFileSync(stamp, "utf8"), kept);
  assert.equal(forks.length, before, "nothing was forked for a refused request");
});

test("an agent runs on the shim, with FACILITATOR_OPERATOR_AGENT, and its lines go both ways", async () => {
  const c = connect();
  const challenge = await c.start(request());
  const first = await c.next(line => "pid" in line || "refused" in line);
  assert.equal(typeof first.pid, "number", JSON.stringify(first));
  assert.equal(first.seal, mac(KEY, "facilitator-agent-host-answer", c.nonce, challenge), "the first answer is sealed");
  const forked = forks[forks.length - 1];
  assert.equal(forked.modulePath, SHIM);
  assert.deepEqual(forked.args, [path.join(claudePin, CLAUDE_ENTRY)]);
  assert.deepEqual(forked.options.stdio, ["ignore", "pipe", "pipe"]);
  assert.equal(forked.options.serviceName, "Facilitator agent");
  assert.equal(forked.options.cwd, project);
  assert.ok(!("allowLoadingUnsignedLibraries" in forked.options) && !("disclaim" in forked.options));
  assert.deepEqual(Object.keys(forked.options.env).sort(), ["CLAUDE_AGENT_ACP_PROTOCOL", "FACILITATOR_OPERATOR_AGENT", "HOME", "PATH"]);
  const big = "x".repeat(200000);
  c.send({ in: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { big } }) });
  const out = await c.next(line => typeof line.out === "string");
  const answer = JSON.parse(String(out.out));
  assert.equal(answer.id, 1);
  assert.equal(answer.result.echo.big, big, "a long line comes through whole");
  assert.deepEqual(answer.result.argv, [path.join(claudePin, CLAUDE_ENTRY)], "process.argv is [execPath, entry]");
  assert.equal(answer.result.cwd, project);
  assert.equal(answer.result.mark, "1");
  assert.equal(answer.result.secret, null, "nothing of the app's own environment is added");
  await c.next(line => typeof line.err === "string" && line.err.includes("adapter up"));
  c.send({ end: true });
  const exit = await c.next(line => "exit" in line);
  // its input ends, and SIGTERM follows at once, as acp.Client.close did: either may end it
  assert.equal(typeof exit.exit, "number");
  assert.ok(!("closing" in exit));
  await until(() => c.closed());
});

test("a fatal error in the utility process is logged, and its end goes to the operator", async () => {
  const c = connect();
  await c.start(request());
  const pid = Number((await c.next(line => "pid" in line)).pid);
  // an 'error' event with no listener would throw in the main process, which shows electron's error box
  forks[forks.length - 1].events.emit("error", "FatalError", "a place", "a report");
  process.kill(pid, "SIGKILL");
  const exit = await c.next(line => "exit" in line);
  assert.equal(typeof exit.exit, "number");
  assert.ok(logs.some(line => line.event === "crashed" && line.type === "FatalError" && !("location" in line)));
});

test("the shim's input ends and closes as a closed pipe does, and the adapter ends by itself", async () => {
  const child = fork(SHIM, [path.join(claudePin, CLAUDE_ENTRY)], { cwd: project, env: { HOME: home, PATH: "/usr/bin:/bin" },
                                                                    stdio: ["ignore", "pipe", "pipe"], serviceName: "test" });
  let err = "";
  let out = "";
  child.stderr!.on("data", chunk => { err += chunk; });
  child.stdout!.on("data", chunk => { out += chunk; });
  const code = new Promise<number>(resolve => child.on("exit", resolve));
  await new Promise<void>(resolve => child.on("spawn", resolve));
  child.postMessage({ line: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "ping" }) });
  await until(() => out.includes('"id":9'));
  child.postMessage({ end: true });
  assert.equal(await code, 0);
  assert.ok(err.includes("input closed"), err);
});

test("a codex request whose variables name places inside its pin folder runs", async () => {
  const c = connect();
  await c.start(request({ agent: "codex", folder: codexPin,
                          env: { HOME: home, CODEX_PATH: codexProgram, CODEX_MANAGED_BY_NPM: "1", INITIAL_AGENT_MODE: "agent",
                                 CODEX_MANAGED_PACKAGE_ROOT: path.join(codexPin, "node_modules", "@openai") } }));
  const first = await c.next(line => "pid" in line || "refused" in line);
  assert.equal(typeof first.pid, "number", JSON.stringify(first));
  c.close();
  await until(() => c.closed());
});

test("ending a tree of processes leaves none, and never signals a group", async () => {
  const c = connect();
  await c.start(request());
  const root = Number((await c.next(line => "pid" in line)).pid);
  c.send({ in: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tree" }) });
  const made = JSON.parse(String((await c.next(line => typeof line.out === "string" && line.out.includes('"id":2'))).out)).result;
  // the shells and their sleeping children, as ps reads them now
  const tree = await until(() => {
    const rows = cp.spawnSync("/bin/ps", ["-A", "-o", "pid=,ppid=,stat="], { encoding: "utf8" }).stdout.split("\n")
      .map(line => line.trim().split(/\s+/)).filter(p => p.length >= 3 && /^\d+$/.test(p[0]))
      .map(p => ({ pid: Number(p[0]), ppid: Number(p[1]), zombie: p[2].startsWith("Z") }));
    const found = below(rows, root);
    return found.length >= 6 ? found : null;
  });
  assert.ok(tree.includes(made.calm) && tree.includes(made.stubborn));
  const signalled = signals.length;
  c.send({ end: true });
  const exit = await c.next(line => "exit" in line, 20000);
  assert.equal(typeof exit.exit, "number");
  await until(() => tree.every(zombieOrGone), 10000);
  assert.ok(!alive(root) || zombieOrGone(root));
  const sent = signals.slice(signalled);
  assert.ok(sent.every(([pid]) => pid > 0), "no signal went to a process group");
  assert.ok(sent.some(([, signal]) => signal === "SIGKILL"), "what ignored SIGTERM was killed after the grace");
  assert.ok(sent.some(([pid, signal]) => pid === made.calm && signal === "SIGTERM"),
            "the shell in a session of its own was ended by its pid");
});

test("the operator closing its connection ends the agent", async () => {
  const c = connect();
  await c.start(request());
  const pid = Number((await c.next(line => "pid" in line)).pid);
  c.close();
  await until(() => zombieOrGone(pid), 10000);
});

test("the app's quit ends every agent, says so, and takes no more", async () => {
  const c = connect();
  await c.start(request());
  const pid = Number((await c.next(line => "pid" in line)).pid);
  const ended = await host.endAll(Date.now() + 10000);
  assert.deepEqual(ended, { ended: 1, left: 0 });
  const exit = await c.next(line => "exit" in line);
  assert.equal(exit.closing, true);
  await until(() => zombieOrGone(pid), 10000);
  assert.ok(!fs.existsSync(host.socket), "the socket is taken away");
  const refused = await new Promise<string>(resolve => {
    const late = net.createConnection(host.socket);
    late.on("error", error => resolve((error as NodeJS.ErrnoException).code || "error"));
    late.on("connect", () => { late.end(); resolve("connected"); });
  });
  assert.notEqual(refused, "connected");
  assert.ok(logs.some(line => line.kind === "agent-host" && line.event === "ended" && line.closing === true));
});
