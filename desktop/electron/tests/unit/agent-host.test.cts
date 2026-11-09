// the agent host (src/agent-host.js) under plain node, with nothing of electron: its fork
// is a stand-in that runs the real agent-shim.js in a node child process, with
// process.parentPort made from node's own message channel, and a stand-in adapter that
// echoes what it is sent. requests are checked (an unknown agent, a folder that is not
// one of the operator's pin folders or has no stamp, a working folder outside home, an
// environment key no agent is given, a codex variable naming a place outside the pin
// folder), the relay carries lines both ways, the input ending ends the adapter, and
// ending a tree of sleeping processes (one in a session of its own, some ignoring
// SIGTERM) leaves none, with no signal ever sent to a process group
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const cp: typeof import("node:child_process") = require("node:child_process");
const { EventEmitter }: typeof import("node:events") = require("node:events");
const fs: typeof import("node:fs") = require("node:fs");
const net: typeof import("node:net") = require("node:net");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const { AgentHost, below }: import("../../ts/agent-host").Api = require("../../src/agent-host");

const SHIM = path.resolve(__dirname, "..", "..", "src", "agent-shim.js");
const PIN = "0123456789abcdef";
const STAMP = PIN + "0".repeat(48);
const CLAUDE_ENTRY = "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js";
const CODEX_ENTRY = "node_modules/@agentclientprotocol/codex-acp/dist/index.js";

// a short folder: a unix socket's path must stay under 104 bytes
const scratch = fs.realpathSync(fs.mkdtempSync("/tmp/fah-"));
const home = path.join(scratch, "home");
const project = path.join(home, "project");
const operator = path.join(scratch, "board", "data", "operator");
const claudePin = path.join(operator, "agents", "claude", PIN);
const codexPin = path.join(operator, "agents", "codex", PIN);
const unstamped = path.join(operator, "agents", "claude", "fedcba9876543210");
const elsewhere = path.join(scratch, "elsewhere", PIN);
for (const dir of [project, path.join(scratch, "outside"), path.join(scratch, "board", "data")]) fs.mkdirSync(dir, { recursive: true });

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
function pin(folder: string, entry: string, stamp: string | null) {
  const file = path.join(folder, entry);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, ADAPTER);
  fs.writeFileSync(path.join(path.dirname(file), "..", "package.json"), JSON.stringify({ type: "module" }));
  if (stamp) fs.writeFileSync(path.join(folder, "installed-lock.sha256"), stamp + "\n");
}
pin(claudePin, CLAUDE_ENTRY, STAMP);
pin(codexPin, CODEX_ENTRY, STAMP);
pin(unstamped, CLAUDE_ENTRY, null);
pin(elsewhere, CLAUDE_ENTRY, STAMP);
const codexProgram = path.join(codexPin, "node_modules", "@openai", "codex-darwin-arm64", "vendor", "bin", "codex");
fs.mkdirSync(path.dirname(codexProgram), { recursive: true });
fs.writeFileSync(codexProgram, "");
// what a utility process has that a node child does not: process.parentPort
const preload = path.join(scratch, "parent-port.cjs");
fs.writeFileSync(preload, "process.parentPort = { on(event, listener) { process.on('message', data => listener({ data })); } };\n");

// a key in the test's own environment, which must never reach an agent
process.env.HOST_TEST_SECRET = "never-passed";

type Forked = { modulePath: string; args: string[]; options: HostForkOptions & Record<string, unknown> };
const forks: Forked[] = [];
const signals: [number, string | number][] = [];
const roots: number[] = [];

function fork(modulePath: string, args: string[], options: HostForkOptions): HostChild {
  forks.push({ modulePath, args, options: options as Forked["options"] });
  const child = cp.spawn(process.execPath, ["--require", preload, modulePath, ...args],
                         { cwd: options.cwd, env: options.env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  const events = new EventEmitter();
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
const host = new AgentHost({
  folder: operator, home, shim: SHIM, fork, log: line => logs.push(line), graceMs: 1500,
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
// one connection to the host, as the operator makes it
function connect() {
  const socket = net.createConnection(host.socket);
  const said: Said[] = [];
  let held = "";
  let closed = false;
  socket.on("data", chunk => {
    held += chunk.toString("utf8");
    let at;
    while ((at = held.indexOf("\n")) >= 0) {
      said.push(JSON.parse(held.slice(0, at)));
      held = held.slice(at + 1);
    }
  });
  socket.on("close", () => { closed = true; });
  socket.on("error", () => {});
  return {
    said,
    closed: () => closed,
    send: (message: Said) => socket.write(JSON.stringify(message) + "\n"),
    close: () => socket.end(),
    next: (match: (line: Said) => boolean, ms = 15000) => until(() => said.find(match), ms),
  };
}
const request = (fields: Said = {}) => ({
  agent: "claude", folder: claudePin, cwd: project,
  env: { HOME: home, PATH: "/usr/bin:/bin", CLAUDE_AGENT_ACP_PROTOCOL: "v1", FACILITATOR_OPERATOR_AGENT: "1" }, ...fields,
});

test("the socket is made fresh, for this account alone, in a folder of mode 700", async () => {
  fs.mkdirSync(operator, { recursive: true });
  fs.chmodSync(operator, 0o755);
  fs.writeFileSync(path.join(operator, "agent-host.sock"), "a stale file");
  assert.equal(await host.start(), true);
  assert.equal(fs.statSync(operator).mode & 0o777, 0o700);
  const sock = fs.lstatSync(host.socket);
  assert.ok(sock.isSocket(), "a socket replaced the stale file");
  assert.equal(sock.mode & 0o777, 0o600);
});

test("requests the host does not run are refused with their reason, and nothing is forked", async () => {
  const cases: [Said, RegExp][] = [
    [request({ agent: "opencode" }), /an agent the app does not run/],
    [request({ agent: "toString" }), /an agent the app does not run/],
    [request({ folder: elsewhere }), /not one of the operator's own copies/],
    [request({ folder: path.join(operator, "agents", "claude") }), /not one of the operator's own copies/],
    [request({ folder: unstamped }), /not fully downloaded/],
    [request({ folder: codexPin }), /not one of the operator's own copies/],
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
    c.send(asked);
    const answer = await c.next(line => "refused" in line);
    assert.match(String(answer.refused), reason);
    await until(() => c.closed());
  }
  const bad = connect();
  bad.send({ nonsense: true } as Said);
  assert.match(String((await bad.next(line => "refused" in line)).refused), /an agent the app does not run/);
  assert.equal(forks.length, before, "nothing was forked for a refused request");
});

test("an agent runs on the shim, with FACILITATOR_OPERATOR_AGENT, and its lines go both ways", async () => {
  const c = connect();
  c.send(request());
  const first = await c.next(line => "pid" in line || "refused" in line);
  assert.equal(typeof first.pid, "number", JSON.stringify(first));
  assert.deepEqual(Object.keys(c.said[0]), ["pid"], "the pid comes first");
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
  c.send(request({ agent: "codex", folder: codexPin,
                   env: { HOME: home, CODEX_PATH: codexProgram, CODEX_MANAGED_BY_NPM: "1", INITIAL_AGENT_MODE: "agent",
                          CODEX_MANAGED_PACKAGE_ROOT: path.join(codexPin, "node_modules", "@openai") } }));
  const first = await c.next(line => "pid" in line || "refused" in line);
  assert.equal(typeof first.pid, "number", JSON.stringify(first));
  c.close();
  await until(() => c.closed());
});

test("ending a tree of processes leaves none, and never signals a group", async () => {
  const c = connect();
  c.send(request());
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
  c.send(request());
  const pid = Number((await c.next(line => "pid" in line)).pid);
  c.close();
  await until(() => zombieOrGone(pid), 10000);
});

test("the app's quit ends every agent, says so, and takes no more", async () => {
  const c = connect();
  c.send(request());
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
