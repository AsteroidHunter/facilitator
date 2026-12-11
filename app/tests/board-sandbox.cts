// A whole board in a temporary folder, for the tests of where the board
// listens and where its settings live: the server, the CLI and the bridge
// files copied as they are (the server reads its port from the folder's own
// run.config.json, nothing is swapped), its own log folder, and the fake
// tailscale first on PATH, so neither the copied server nor the copied CLI
// can reach a real Tailscale. Every port comes from the operating system.
// The copy is locked as a real board is: a call on its own port carries the
// agent key the board made in the sandbox's data/ (keyed), as the CLI's own
// calls do, or a window's cookie (windowCookie), as the app's window does.
const fs: typeof import("node:fs") = require("node:fs");
const net: typeof import("node:net") = require("node:net");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { copyBridgeFiles, dataOf, freePortPair, windowLetIn, windowPass }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || path.join(ROOT, "..", "data", ".venv", "bin", "python3");
const HOST = "fixture.tail0000.ts.net";
const CONNECTED = { BackendState: "Running", CertDomains: [HOST], Self: { DNSName: HOST + "." } };

// The sandbox is laid out as a checkout: the code in app/ and what the board
// writes in data/ beside it, so the server, the command and their files all
// stay inside it. The board names the sandbox itself (clone) as its folder.
function sandbox(name: string, { config = {}, seed }: BoardSandboxOptions = {}) {
  const outer = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `facilitator-${name}-`)));
  const app = path.join(outer, "app");
  const data = dataOf(app);
  fs.mkdirSync(app);
  fs.mkdirSync(data, { mode: 0o700 });
  for (const file of ["server.py", "facilitator", "qr.py", "index.html", "card-logic.js",
                      "card-markdown.js", "card-report.js", "card-tokens.css", "compose-format.js",
                      "cm-markdown.js", "manifest.json", "sw.js", "board-settings.js"])
    if (fs.existsSync(path.join(ROOT, file))) fs.copyFileSync(path.join(ROOT, file), path.join(app, file));
  copyBridgeFiles(app);
  fs.writeFileSync(path.join(data, "seed.json"), JSON.stringify(seed || {
    title: "sandbox board",
    items: [{ id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" }],
  }));
  if (config !== null) writeConfig(app, { lanes: [], ...config });
  const bin = path.join(outer, "bin");
  const fake = path.join(outer, "fake-tailscale");
  fs.mkdirSync(bin);
  fs.mkdirSync(fake);
  fs.copyFileSync(path.join(ROOT, "tests", "fixtures", "fake-tailscale.py"), path.join(bin, "tailscale"));
  fs.chmodSync(path.join(bin, "tailscale"), 0o755);
  const place: BoardSandbox = { outer, clone: outer, app, data, bin, fake, logs: path.join(outer, "logs"), children: [] };
  setTailscale(place, {});
  return place;
}

// app is the copy's code folder; its run.config.json is in data/ beside it
function writeConfig(app: string, value: Record<string, unknown>) {
  fs.writeFileSync(path.join(dataOf(app), "run.config.json"), JSON.stringify(value, null, 2) + "\n");
}

function readConfig(place: BoardSandbox) {
  return JSON.parse(fs.readFileSync(path.join(place.data, "run.config.json"), "utf8"));
}

// what the fake tailscale answers: connected or not, and the Serve config
function setTailscale(place: BoardSandbox, { status = CONNECTED, serve = {}, control = {} }: BoardSandboxTailscale) {
  fs.writeFileSync(path.join(place.fake, "status.json"), JSON.stringify(status));
  fs.writeFileSync(path.join(place.fake, "serve.json"), JSON.stringify(serve));
  fs.writeFileSync(path.join(place.fake, "control.json"), JSON.stringify(control));
}

function serveState(place: BoardSandbox) {
  return JSON.parse(fs.readFileSync(path.join(place.fake, "serve.json"), "utf8"));
}

function tailscaleCalls(place: BoardSandbox) {
  try {
    return fs.readFileSync(path.join(place.fake, "calls.jsonl"), "utf8")
      .split("\n").filter(Boolean).map(JSON.parse as (line: string) => string[]);
  } catch { return []; }
}

// the environment every process in the sandbox runs with; the test seam
// FACILITATOR_TEST_PORT is never set, so the server reads the config
function env(place: BoardSandbox, extra: Record<string, string> = {}) {
  const out: NodeJS.ProcessEnv = { ...process.env, PATH: place.bin + path.delimiter + process.env.PATH,
                TS_FAKE_DIR: place.fake, FACILITATOR_LOG_DIR: place.logs, ...extra };
  delete out.FACILITATOR_TEST_PORT;
  if (extra.FACILITATOR_TEST_PORT) out.FACILITATOR_TEST_PORT = extra.FACILITATOR_TEST_PORT;
  return out;
}

// the header that carries the board's agent key, which the board makes at
// its first start; none before that
function keyed(place: Pick<BoardSandbox, "data">): Record<string, string> {
  try { return { Authorization: `Bearer ${fs.readFileSync(path.join(place.data, "agent.key"), "utf8").trim()}` }; }
  catch { return {}; }
}

// a window's cookie for the board on this port, as the Facilitator app's
// helper makes one: its hash written into the sandbox's data/window-keys.json,
// and the board asked until it lets it in
async function windowCookie(place: Pick<BoardSandbox, "data">, port: number) {
  return windowLetIn(port, windowPass(place.data, port));
}

function launch(place: BoardSandbox, extra: Record<string, string> = {}): BoardSandboxRun {
  const run = { child: spawn(PYTHON, [path.join(place.app, "server.py")],
                             { cwd: place.app, env: env(place, extra), stdio: ["ignore", "pipe", "pipe"] }),
                output: "", place };
  for (const stream of [run.child.stdout, run.child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", chunk => { run.output += chunk; });
  }
  place.children.push(run.child);
  return run;
}

async function waitReady(run: BoardSandboxRun | null, port: number, ms = 8000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (run && run.child.exitCode !== null) throw new Error(`the sandbox server exited:\n${run.output}`);
    try { if ((await fetch(`http://127.0.0.1:${port}/state`, { headers: run ? keyed(run.place) : {} })).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw new Error(`the sandbox server did not answer on ${port}:\n${run ? run.output : ""}`);
}

async function waitFree(port: number, ms = 8000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try { await fetch(`http://127.0.0.1:${port}/state`); } catch { return; }
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw new Error(`port ${port} is still answering`);
}

function events(place: BoardSandbox) {
  if (!fs.existsSync(place.logs)) return [];
  const out: any[] = [];
  for (const name of fs.readdirSync(place.logs).sort()) {
    if (!name.startsWith("server-")) continue;
    for (const line of fs.readFileSync(path.join(place.logs, name), "utf8").split("\n"))
      if (line) out.push(JSON.parse(line));
  }
  return out;
}

// something that is not this board, holding a port: a plain listener. What a
// caller sends is read and dropped, or the caller's own close is never seen
// and the listener could never be closed
async function foreign(port: number) {
  const server = net.createServer(socket => {
    socket.on("error", () => {});
    socket.resume();
    socket.end("not a board\n");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return server;
}

async function closeServer(server: import("node:net").Server) {
  await new Promise(resolve => server.close(resolve));
}

// whether every one of these processes is gone, asked until they are or the
// time is up
async function goneWithin(pids: number[], ms: number) {
  const alive = (pid: number) => {
    try { process.kill(pid, 0); return true; } catch (error: any) { return error.code === "EPERM"; }
  };
  const deadline = Date.now() + ms;
  while (pids.some(alive) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
  return !pids.some(alive);
}

// every server a test started, and any it started through the CLI (named in
// the folder's lock), is stopped and waited for; then the folder goes. A
// server writes into its own data folder as it stops (running.json, the stop
// line), and one the CLI started is no child of the test, so the folder is
// deleted only once its process is gone; one that will not stop is ended.
async function cleanup(place: BoardSandbox) {
  const pids = new Set(place.children.filter(c => c.exitCode === null).map(c => c.pid));
  try {
    const held = JSON.parse(fs.readFileSync(path.join(place.data, "server.lock"), "utf8"));
    if (Number.isInteger(held.pid) && held.pid > 1) pids.add(held.pid);
  } catch {}
  const signalled: number[] = [];
  for (const pid of pids) {
    // only a process still running this sandbox's own server.py is signalled
    if (!ownServer(place, pid)) continue;
    try { process.kill(pid, "SIGTERM"); signalled.push(pid); } catch {}
  }
  for (const child of place.children) if (child.exitCode === null) await once(child, "exit").catch(() => {});
  if (!await goneWithin(signalled, 10000)) {
    for (const pid of signalled) if (ownServer(place, pid)) try { process.kill(pid, "SIGKILL"); } catch {}
    await goneWithin(signalled, 3000);
  }
  await new Promise(resolve => setTimeout(resolve, 150));
  fs.rmSync(place.outer, { recursive: true, force: true });
}

function ownServer(place: BoardSandbox, pid: number | undefined): pid is number {
  const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
  try {
    const line = execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" });
    return line.includes(path.join(place.app, "server.py"));
  } catch { return false; }
}

module.exports = {
  ROOT, PYTHON, HOST, CONNECTED, sandbox, writeConfig, readConfig, setTailscale, serveState,
  tailscaleCalls, env, launch, waitReady, waitFree, events, foreign, closeServer, cleanup,
  freePortPair, keyed, windowCookie,
} satisfies Api;
export type Api = { ROOT: typeof ROOT; PYTHON: typeof PYTHON; HOST: typeof HOST; CONNECTED: typeof CONNECTED; sandbox: typeof sandbox; writeConfig: typeof writeConfig; readConfig: typeof readConfig; setTailscale: typeof setTailscale; serveState: typeof serveState; tailscaleCalls: typeof tailscaleCalls; env: typeof env; launch: typeof launch; waitReady: typeof waitReady; waitFree: typeof waitFree; events: typeof events; foreign: typeof foreign; closeServer: typeof closeServer; cleanup: typeof cleanup; freePortPair: typeof freePortPair; keyed: typeof keyed; windowCookie: typeof windowCookie };
