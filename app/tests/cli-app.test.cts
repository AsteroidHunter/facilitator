// run, restart, stop, status, uninstall and app install on a Mac with the
// Facilitator app (desktop/electron), which owns the board while it runs.
//
// The app is found through data/desktop-app.json, which its board guard writes,
// and believed only once both pids read back: the guard by its command line naming
// this checkout, the app by an executable inside the bundle, each by its start
// time. These tests run a copy of the CLI in a nested temporary folder against
// stand-ins that are real processes: a guard script that answers SIGUSR1 by
// starting the board again and SIGUSR2 by quitting the app, a board server that
// answers /state as this folder's board on an ephemeral pair of ports, and an app
// read back as running from inside a bundle. Opening the app and the phone link are
// stubbed, so nothing outside the folder is opened, asked or changed; each test
// stops only what it started.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, afterEach, before, test }: typeof import("node:test") = require("node:test");
const { execFile, spawn }: typeof import("node:child_process") = require("node:child_process");
const { createServer }: typeof import("node:net") = require("node:net");
const { copyFile, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const DARWIN = process.platform === "darwin";

let nest: string;        // everything here lives inside this folder
let clone: string;       // the checkout: app/facilitator copied, app/server.py a stand-in, data/
let cli: string;
let bundle: string;      // a stand-in app's bundle; the app itself is /bin/sleep (appRunning)
let port: number;
const started: (number | undefined)[] = [];   // every process these tests spawned
const appPids: (number | undefined)[] = [];   // the stand-in apps among them

function listenOn(number: number): Promise<PortProbeNetServer> {
  const server = createServer() as PortProbeNetServer;
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(number, "127.0.0.1", () => resolve(server));
  });
}

async function canBind(number: number) {
  try {
    const server = await listenOn(number);
    await new Promise(resolve => server.close(resolve));
    return true;
  } catch {
    return false;
  }
}

async function freePair() {
  for (let tries = 0; tries < 50; tries += 1) {
    const probeServer = await listenOn(0);
    const chosen = probeServer.address().port;
    await new Promise(resolve => probeServer.close(resolve));
    if (chosen < 65000 && await canBind(chosen + 1)) return chosen;
  }
  throw new Error("no free pair of ports");
}

const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));
async function until(check: () => unknown, ms: number, what: string) {
  const deadline = Date.now() + ms;
  for (;;) {
    const got = await check();
    if (got) return got;
    if (Date.now() > deadline) throw new Error("timed out waiting for " + what);
    await sleep(50);
  }
}

function alive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// a board server that answers /state as this checkout's board on both ports, and
// ends with status 0 on SIGTERM, as the real one does
const STANDIN_SERVER = String.raw`import json, os, signal, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
port = int(os.environ["STANDIN_PORT"])
checkout = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BODY = json.dumps({"boxes": [], "queued": 0, "listening": {}, "busy": {}, "listenerGap": {},
                   "pwd": checkout}).encode()
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        if os.environ.get("STANDIN_REFUSE"):   # a board that turns this folder's key away
            self.send_response(401)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(BODY)))
        self.end_headers()
        self.wfile.write(BODY)
    def log_message(self, *args):
        pass
servers = [ThreadingHTTPServer(("127.0.0.1", p), H) for p in (port, port + 1)]
for s in servers:
    threading.Thread(target=s.serve_forever, daemon=True).start()
signal.signal(signal.SIGTERM, lambda *a: os._exit(0))
while True:
    time.sleep(1)
`;

// the app's board guard, as far as the CLI sees it: started with --checkout naming
// the checkout, it starts the server; SIGUSR1 starts it again; SIGUSR2 quits the
// app, stopping the server first unless STANDIN_MODE says the stop was refused
const STANDIN_GUARD = String.raw`import os, signal, subprocess, sys, time
args = sys.argv[1:]
checkout = args[args.index("--checkout") + 1]
marker = os.environ["STANDIN_MARKER"]
mode = os.environ.get("STANDIN_MODE", "normal")
app_pid = int(os.environ["STANDIN_APP_PID"])
server = os.path.join(checkout, "app", "server.py")
def start():
    return subprocess.Popen([sys.executable, server], cwd=os.path.join(checkout, "app"), start_new_session=True,
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
child = start()
def note(word):
    with open(marker, "a") as f:
        f.write(word + "\n")
def restart(signum, frame):
    global child
    note("usr1")
    child.send_signal(signal.SIGTERM)
    child.wait()
    child = start()
def quit_asked(signum, frame):
    note("usr2")
    if mode != "keep-board":
        child.send_signal(signal.SIGTERM)
        child.wait()
    os.kill(app_pid, signal.SIGKILL)
    os._exit(0)
signal.signal(signal.SIGUSR1, restart)
signal.signal(signal.SIGUSR2, quit_asked)
signal.signal(signal.SIGTERM, lambda *a: (child.send_signal(signal.SIGTERM), os._exit(0)))
while True:
    time.sleep(0.1)
`;

function loadCli() {
  return [
    "import importlib.machinery, importlib.util, json, os, pathlib, signal, subprocess, sys, time",
    `loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(cli)})`,
    "spec = importlib.util.spec_from_loader(loader.name, loader)",
    "cli = importlib.util.module_from_spec(spec)",
    "loader.exec_module(cli)",
    // nothing outside the nest is opened or asked: the app, the phone link
    "cli.bridge_set_up = lambda: False",
    "cli.bridge_note = lambda port: None",
    "OPENED = []",
    "cli.open_desktop_app = lambda bundle, dry, background=False: OPENED.append(str(bundle))",
    `cli.USER_APPS = pathlib.Path(${JSON.stringify(nest)}) / "Applications"`,
    // the stand-in app is /bin/sleep where it lies: a copy of a system binary run
    // from a bundle is refused by Gatekeeper, which says on the Mac's screen that
    // Facilitator is damaged. the kernel's path for its pid is read as the bundle's
    // executable, as for the real app; its start time is read for real
    "_kernel_argv = cli.process_argv",
    "def _standin_argv(pid):",
    "    read = _kernel_argv(pid)",
    "    if read is not None and str(pid) in os.environ.get('STANDIN_APP_PIDS', '').split():",
    `        return ${JSON.stringify(path.join(bundle || "", "Contents", "MacOS", "Facilitator"))}, read[1]`,
    "    return read",
    "cli.process_argv = _standin_argv",
  ].join("\n");
}

// a CLI command in a python of its own: its printed lines and exit status, and the
// JSON the last code line prints
async function py(code: string, env: Record<string, string> = {}) {
  try {
    const got = await execFileAsync("python3", ["-c", `${loadCli()}\n${code}`],
      { cwd: clone, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(nest, "logs"),
                           STANDIN_APP_PIDS: appPids.join(" "), ...env }, timeout: 90000 });
    return { status: 0, out: got.stdout, err: got.stderr };
  } catch (error) {
    return { status: error.code, out: error.stdout || "", err: error.stderr || "" };
  }
}
// a command run as main() would, catching its exit
const command = (call: string, after = "") => [
  "try:",
  `    ${call}`,
  "    code = 0",
  "except SystemExit as stop:",
  "    code = stop.code",
  after,
  "print(json.dumps({'exit': code if isinstance(code, (int, type(None))) else str(code), 'opened': OPENED}))",
].join("\n");
const lastJson: (out: string) => any = out => JSON.parse(String(out).trim().split("\n").at(-1)!);

function spawnTracked(argv: string[], env: Record<string, string> = {}) {
  const child = spawn(argv[0], argv.slice(1), { env: { ...process.env, ...env }, stdio: "ignore", detached: true });
  child.unref();
  started.push(child.pid);
  return child;
}

// the app and its guard running, with the record the guard would have written
async function appRunning({ mode = "normal" }: { mode?: string } = {}) {
  const marker = path.join(nest, `marker-${Date.now()}.txt`);
  const app = spawnTracked(["/bin/sleep", "600"]);
  appPids.push(app.pid);
  const guard = spawnTracked(["python3", path.join(nest, "guard", "board_guard.py"), "--checkout", clone,
                              "--port", String(port), "--engine", "electron", "--own-board"],
                             { STANDIN_MARKER: marker, STANDIN_MODE: mode, STANDIN_APP_PID: String(app.pid),
                               STANDIN_PORT: String(port) });
  await until(() => fetch(`http://127.0.0.1:${port}/state`).then(r => r.ok, () => false), 15000, "the stand-in board");
  const wrote = await py([
    `rec = {'engine': 'electron', 'bundle': ${JSON.stringify(bundle)}, 'app_pid': ${app.pid},`,
    `       'app_started': list(cli.process_started(${app.pid})), 'guard_pid': ${guard.pid},`,
    `       'guard_started': list(cli.process_started(${guard.pid})), 'port': ${port}}`,
    "cli.DESKTOP_APP.write_text(json.dumps(rec))",
    "print(json.dumps(cli.desktop_app()))",
  ].join("\n"));
  assert.equal(wrote.status, 0, wrote.err);
  return { app, guard, marker, seen: lastJson(wrote.out) };
}

async function marks(marker: string) {
  try { return (await readFile(marker, "utf8")).split("\n").filter(Boolean); } catch { return []; }
}

async function stopAll() {
  while (started.length) {
    const pid = started.pop();
    try { process.kill(pid!, "SIGKILL"); } catch { /* gone */ }
  }
  // servers the stand-in guards started are in sessions of their own: stopped by port
  const pids = await execFileAsync("/usr/sbin/lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"])
    .then(r => r.stdout.split(/\s+/).filter(Boolean).map(Number), () => []);
  for (const pid of pids) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
  await until(async () => (await canBind(port)) && (await canBind(port + 1)), 10000, "the ports to be free");
}

before(async () => {
  if (!DARWIN) return;
  nest = await realpath(await mkdtemp(path.join(tmpdir(), "facilitator-cli-app-")));
  clone = path.join(nest, "clone");
  await mkdir(path.join(clone, "app"), { recursive: true });
  await mkdir(path.join(clone, "data"), { recursive: true });
  await mkdir(path.join(nest, "logs"));
  await mkdir(path.join(nest, "guard"));
  cli = path.join(clone, "app", "facilitator");
  await copyFile(path.join(ROOT, "facilitator"), cli);
  // what the move into the app needs beside the command (app_download.py and what it reads)
  for (const name of ["app_download.py", "app_move.py", "data_folder.py", "release-feed.json"])
    await copyFile(path.join(ROOT, name), path.join(clone, "app", name));
  await writeFile(path.join(clone, "app", "server.py"), STANDIN_SERVER);
  await writeFile(path.join(nest, "guard", "board_guard.py"), STANDIN_GUARD);
  bundle = path.join(nest, "Facilitator.app");
  await mkdir(path.join(bundle, "Contents", "MacOS"), { recursive: true });
  // this app was built for another checkout, which the uninstall case reads
  await mkdir(path.join(bundle, "Contents", "Resources"), { recursive: true });
  await writeFile(path.join(bundle, "Contents", "Resources", "facilitator-app.json"),
                  JSON.stringify({ checkout: "/somewhere/else/facilitator" }));
  port = await freePair();
  await writeFile(path.join(clone, "data", "run.config.json"), JSON.stringify({ port, lanes: [] }));
});

afterEach(async () => {
  if (!DARWIN) return;
  await stopAll();
  await rm(path.join(clone, "data", "desktop-app.json"), { force: true });
});

after(async () => {
  if (nest) await rm(nest, { recursive: true, force: true });
});

test("run opens the app and waits for the board it brings up; no Chrome, no server of its own",
  { skip: !DARWIN }, async () => {
    await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
    // the app brings the board up: here a stand-in started a moment after the open
    const board = spawnTracked(["python3", path.join(clone, "app", "server.py")], { STANDIN_PORT: String(port) });
    const got = await py(command("cli.cmd_run(['run'])"));
    assert.equal(got.status, 0, got.err);
    const said = lastJson(got.out);
    assert.equal(said.exit, 0, got.out);
    assert.deepEqual(said.opened, [bundle]);
    assert.match(got.out, new RegExp(`Board up on http://127\\.0\\.0\\.1:${port}`));
    assert.match(got.out, /Facilitator is live!/);
    assert.doesNotMatch(got.out, /facilitator app install/, "run through the app said to install it");
    assert.ok(alive(board.pid!));
    // a dry run says what it would open, and opens nothing
    const dry = await py(command("cli.cmd_run(['run', '--dry-run'])"));
    assert.deepEqual(lastJson(dry.out).opened, [bundle], "the dry run reached the opener, which says it");
  });

test("run times out with its sentence when the app brings no board up", { skip: !DARWIN }, async () => {
  await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
  const got = await py(command("cli.APP_WAIT = 1.0\n    cli.cmd_run(['run'])"));
  const said = lastJson(got.out);
  assert.equal(said.exit, "The Facilitator app did not bring the board up within 1 s; see its window.");
  assert.deepEqual(said.opened, [bundle]);
});

test("run ends at once when macOS will not open the app, says to install it again, and names no address", { skip: !DARWIN }, async () => {
  await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
  const started = Date.now();
  const got = await py(command("cli.APP_WAIT = 30.0\n"
    + "    cli.open_desktop_app = lambda bundle, dry, background=False: (print('could not open the Facilitator app (stand-in)'), False)[1]\n"
    + "    cli.cmd_run(['run'])"));
  const said = lastJson(got.out);
  assert.equal(said.exit, "Try installing it again: facilitator app install", got.out + got.err);
  assert.match(got.out, /^could not open the Facilitator app \(stand-in\)$/m);
  assert.ok(Date.now() - started < 15000, "run waited for the app's board");
  assert.doesNotMatch(got.out, /see its window|http:\/\/127/);
});

test("run says the key was turned away, at once, when the app's board refuses it", { skip: !DARWIN }, async () => {
  await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
  const board = spawnTracked(["python3", path.join(clone, "app", "server.py")],
                             { STANDIN_PORT: String(port), STANDIN_REFUSE: "1" });
  const started = Date.now();
  const got = await py(command("cli.APP_WAIT = 30.0\n    cli.cmd_run(['run'])"));
  const said = lastJson(got.out);
  assert.equal(typeof said.exit, "string", got.out + got.err);
  assert.match(said.exit, new RegExp(`^the board on port ${port} is running but turned away this folder's key `
                                     + `\\(.*agent\\.key\\), which was removed or changed while it ran; facilitator restart gives it a new one$`));
  assert.ok(Date.now() - started < 15000, "run waited for the app's board");
  assert.doesNotMatch(said.exit, /did not bring the board up|within/);
  assert.ok(alive(board.pid!));
});

test("run says what cmd_run says when the app moved the board to another pair", { skip: !DARWIN }, async () => {
  await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
  const moved = await freePair();
  // the app's guard moved the board: the config names the new pair when run looks again
  const board = spawnTracked(["python3", path.join(clone, "app", "server.py")], { STANDIN_PORT: String(moved) });
  const got = await py(command("def _opener(bundle, dry, background=False):\n"
    + "        OPENED.append(str(bundle))\n"
    + `        pathlib.Path('data/run.config.json').write_text(json.dumps({'port': ${moved}, 'lanes': []}))\n`
    + "        return True\n"
    + "    cli.open_desktop_app = _opener\n"
    + "    cli.cmd_run(['run'])"));
  await writeFile(path.join(clone, "data", "run.config.json"), JSON.stringify({ port, lanes: [] }));   // for the cases after
  assert.equal(lastJson(got.out).exit, 0, got.out + got.err);
  assert.match(got.out, new RegExp(`^Board moved to port ${moved}: something else is using ${port} or ${port + 1}\\. `
                                   + `It stays on ${moved}, and run\\.config\\.json now says so\\.$`, "m"));
  assert.match(got.out, new RegExp(`Board up on http://127\\.0\\.0\\.1:${moved}`));
  assert.ok(alive(board.pid!));
});

test("restart signals the app's guard, reports the new server, and never asks Chrome", { skip: !DARWIN }, async () => {
  const running = await appRunning();
  assert.equal(running.seen.running, true, JSON.stringify(running.seen));
  const before = (await execFileAsync("/usr/sbin/lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"])).stdout.trim();
  const got = await py(command("cli.cmd_restart(['restart'])", "print('reloaded_in_app=' + str(cli.reloaded_in_app))"));
  const said = lastJson(got.out);
  assert.equal(said.exit, 0, got.out + got.err);
  assert.match(got.out, /Board restarted\./);
  assert.doesNotMatch(got.out, /Reload the board/);   // the app's window loads the board again itself
  assert.match(got.out, /^reloaded_in_app=True$/m, "the update's last lines would still ask for a reload");
  assert.equal(got.out.split("\n").filter((l: string) => /^Board restarted\./.test(l)).length, 1);
  assert.deepEqual(said.opened, []);
  assert.deepEqual(await marks(running.marker), ["usr1"]);
  const after = (await execFileAsync("/usr/sbin/lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"])).stdout.trim();
  assert.notEqual(after, before, "the server was not replaced");
  const dry = await py(command("cli.cmd_restart(['restart', '--dry-run'])"));
  assert.match(dry.out, /restart: would ask the Facilitator app to restart the board/);
  assert.deepEqual(await marks(running.marker), ["usr1"], "a dry run signalled the guard");
});

test("stop asks the app to quit, waits for it and both ports, and says so", { skip: !DARWIN }, async () => {
  const running = await appRunning();
  const got = await py(command("cli.cmd_stop(['stop'])"));
  const said = lastJson(got.out);
  assert.equal(said.exit, 0, got.out + got.err);
  assert.match(got.out, /Board stopped\. Facilitator quit\./);
  assert.deepEqual(await marks(running.marker), ["usr2"]);
  assert.equal(alive(running.app.pid!), false);
  assert.ok(await canBind(port) && await canBind(port + 1));
});

test("stop falls back to the direct stop when the app quit and the board kept its port", { skip: !DARWIN }, async () => {
  const running = await appRunning({ mode: "keep-board" });
  const got = await py(command("cli.cmd_stop(['stop'])"));
  const said = lastJson(got.out);
  assert.equal(said.exit, 0, got.out + got.err);
  assert.match(got.out, /Facilitator quit, but the board is still running; stopping it directly\./);
  assert.match(got.out, /Board stopped\./);
  assert.deepEqual(await marks(running.marker), ["usr2"]);
  assert.ok(await canBind(port) && await canBind(port + 1));
});

test("in the app's own terminal stop refuses and signals nothing", { skip: !DARWIN }, async () => {
  const running = await appRunning();
  const got = await py(command("cli.cmd_stop(['stop'])"), { TERM_PROGRAM: "Facilitator" });
  assert.equal(lastJson(got.out).exit,
               "This is Facilitator's own terminal: quit Facilitator (Command + Q) to stop the board.");
  assert.deepEqual(await marks(running.marker), []);
  assert.ok(alive(running.app.pid!));
});

test("status says the app runs the board", { skip: !DARWIN }, async () => {
  await appRunning();
  const got = await py(command("cli.cmd_status()"));
  assert.match(got.out, /server up, 0 boxes, 0 queued \| .*\| run by the Facilitator app/);
});

// the board folder of a downloaded app: the app copied the program here and wrote program.json
// with "layout": "app". there is no desktop/electron in it, because the app is the bundle that
// copied the program, not something built from this folder
const APP_LAYOUT = JSON.stringify({ layout: "app", version: "0.4.15", files: {} });
// a stand-in that fails the case when the command looks at the app's own code or builds the app
const NO_REBUILD = [
  "def _no(*a, **k):",
  "    raise AssertionError('the command looked at the app\\'s own code')",
  "cli.app_change = _no",
  "cli.app_fingerprints_now = _no",
  "cli.build_new_copy = _no",
  "cli.app_install_step = _no",
].join("\n");

// a stand-in that fails the case when the command builds the app or reads its source; the
// comparison itself (app_change) is left real, since a cloned folder's answers without either
const NO_BUILD = [
  "def _no(*a, **k):",
  "    raise AssertionError('the command built the app or read its source')",
  "cli.app_fingerprints_now = _no",
  "cli.build_new_copy = _no",
  "cli.app_install_step = _no",
].join("\n");

test("in an app layout restart goes through the app and never looks at, or rebuilds, the app", { skip: !DARWIN }, async () => {
  await writeFile(path.join(clone, "program.json"), APP_LAYOUT);
  try {
    const running = await appRunning();
    const before = (await execFileAsync("/usr/sbin/lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"])).stdout.trim();
    const got = await py(`${NO_REBUILD}\n${command("cli.cmd_restart(['restart'])")}`);
    const said = lastJson(got.out);
    assert.equal(said.exit, 0, got.out + got.err);
    assert.match(got.out, /Board restarted\./);
    assert.doesNotMatch(got.out, /app: |rebuilt|building/);
    assert.deepEqual(said.opened, []);
    assert.deepEqual(await marks(running.marker), ["usr1"]);
    const after = (await execFileAsync("/usr/sbin/lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"])).stdout.trim();
    assert.notEqual(after, before, "the server was not replaced");
    // the dry run says what the plain one does, and signals nothing
    const dry = await py(`${NO_REBUILD}\n${command("cli.cmd_restart(['restart', '--dry-run'])")}`);
    assert.match(dry.out, /restart: would ask the Facilitator app to restart the board/);
    assert.deepEqual(await marks(running.marker), ["usr1"]);
  } finally {
    await rm(path.join(clone, "program.json"), { force: true });
  }
});

test("in an app layout run opens the app, status says the app runs the board, and stop asks the app to quit", { skip: !DARWIN }, async () => {
  await writeFile(path.join(clone, "program.json"), APP_LAYOUT);
  try {
    const running = await appRunning();
    const run = await py(`${NO_REBUILD}\n${command("cli.cmd_run(['run'])")}`);
    assert.equal(lastJson(run.out).exit, 0, run.out + run.err);
    assert.deepEqual(lastJson(run.out).opened, [bundle]);
    assert.match(run.out, new RegExp(`Board up on http://127\\.0\\.0\\.1:${port}`));
    assert.doesNotMatch(run.out, /facilitator app install/);
    const status = await py(command("cli.cmd_status()"));
    assert.match(status.out, /server up, 0 boxes, 0 queued \| .*\| run by the Facilitator app/);
    const stop = await py(`${NO_REBUILD}\n${command("cli.cmd_stop(['stop'])")}`);
    assert.equal(lastJson(stop.out).exit, 0, stop.out + stop.err);
    assert.match(stop.out, /Board stopped\. Facilitator quit\./);
    assert.deepEqual(await marks(running.marker), ["usr2"]);
    assert.equal(alive(running.app.pid!), false);
  } finally {
    await rm(path.join(clone, "program.json"), { force: true });
  }
});

test("app_layout is true only for a program.json of the app's layout", { skip: !DARWIN }, async () => {
  const layoutNow = async () => lastJson((await py("print(json.dumps(cli.app_layout()))")).out);
  assert.equal(await layoutNow(), false, "a cloned folder has no program.json");
  try {
    for (const [text, want] of [[APP_LAYOUT, true], ['{"layout": "checkout"}', false], ["[]", false], ["not json", false], ["null", false]] as [string, boolean][]) {
      await writeFile(path.join(clone, "program.json"), text);
      assert.equal(await layoutNow(), want, text);
    }
  } finally {
    await rm(path.join(clone, "program.json"), { force: true });
  }
});

test("a cloned folder builds no app: restart goes through the app as it is, whatever desktop/electron holds", { skip: !DARWIN }, async () => {
  // a developer's folder with the app's source in it: nothing is compared, built or put in place
  await mkdir(path.join(clone, "desktop", "electron", "scripts"), { recursive: true });
  await writeFile(path.join(clone, "desktop", "electron", "package.json"), "{}");
  await writeFile(path.join(clone, "desktop", "electron", "scripts", "source.mjs"), "throw new Error('read the app source');");
  try {
    const running = await appRunning();
    const got = await py(`${NO_BUILD}\n`
      + command("cli.cmd_restart(['restart'])", "print('change=' + json.dumps(cli.app_change(cli.desktop_app())))"));
    assert.equal(lastJson(got.out).exit, 0, got.out + got.err);
    assert.match(got.out, /^change=\[false, false\]$/m);
    assert.doesNotMatch(got.out, /app: |rebuilt|building/);
    assert.deepEqual(lastJson(got.out).opened, []);
    assert.deepEqual(await marks(running.marker), ["usr1"]);
  } finally {
    await rm(path.join(clone, "desktop"), { recursive: true, force: true });
  }
});

test("facilitator app restart in a cloned folder builds nothing and opens the recorded app again as it is", { skip: !DARWIN }, async () => {
  await mkdir(path.join(clone, "desktop", "electron"), { recursive: true });
  await writeFile(path.join(clone, "desktop", "electron", "package.json"), "{}");
  try {
    await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
    const got = await py(`${NO_BUILD}\ncli.wait_for_new_copy = lambda old, port: cli.desktop_app()\n`
      + command("cli.cmd_app(['app', 'restart'])"));
    assert.equal(lastJson(got.out).exit, 0, got.out + got.err);
    assert.deepEqual(lastJson(got.out).opened, [bundle]);
    assert.doesNotMatch(got.out, /rebuilt|building/);
    // with no app installed it says so, and does not send a developer to a command that does nothing
    await rm(path.join(clone, "data", "desktop-app.json"));
    const none = await py(command("cli.cmd_app(['app', 'restart'])"));
    assert.equal(lastJson(none.out).exit, "Facilitator is not installed for this folder; run facilitator app install first.");
    await writeFile(path.join(clone, "data", ".facilitator-install.json"), JSON.stringify({ ".venv": "directory", "tests/node_modules": "directory" }));
    const dev = await py(command("cli.cmd_app(['app', 'restart'])"));
    assert.equal(lastJson(dev.out).exit, "Facilitator is not installed for this folder.");
  } finally {
    await rm(path.join(clone, "desktop"), { recursive: true, force: true });
    await rm(path.join(clone, "data", ".facilitator-install.json"), { force: true });
  }
});

test("a stale record is not believed: dead pids, or a pid whose start time differs", { skip: !DARWIN }, async () => {
  const running = await appRunning();
  const got = await py([
    "rec = json.loads(cli.DESKTOP_APP.read_text())",
    "fresh = cli.desktop_app()",
    "rec['guard_started'] = [rec['guard_started'][0] - 5, 0]",
    "cli.DESKTOP_APP.write_text(json.dumps(rec))",
    "moved = cli.desktop_app()",
    "rec = json.loads(cli.DESKTOP_APP.read_text())",
    "rec['guard_started'] = list(cli.process_started(rec['guard_pid']))",
    "rec['app_pid'] = os.getpid()",
    "cli.DESKTOP_APP.write_text(json.dumps(rec))",
    "not_app = cli.desktop_app()",
    "print(json.dumps({'fresh': fresh['running'], 'moved': moved['running'], 'not_app': not_app['running'],",
    "                  'installed': not_app['installed']}))",
  ].join("\n"));
  assert.deepEqual(lastJson(got.out), { fresh: true, moved: false, not_app: false, installed: true });
  // and once the processes are gone the record still names them, and is not believed
  process.kill(running.guard.pid!, "SIGKILL");
  process.kill(running.app.pid!, "SIGKILL");
  await until(() => !alive(running.guard.pid!) && !alive(running.app.pid!), 5000, "the stand-ins to go");
  const gone = await py("print(json.dumps(cli.desktop_app()))");
  assert.equal(lastJson(gone.out).running, false);
});

// what a developer's folder is, three ways: set up with the tests, a built app recorded with its node, or
// both (app_move.is_dev_install)
const DEVELOPER_MARKS: [string, (dataDir: string) => Promise<void>][] = [
  ["its install record lists the tests' packages", async dir =>
    writeFile(path.join(dir, ".facilitator-install.json"), JSON.stringify({ ".venv": "directory", "tests/node_modules": "directory" }))],
  ["its app record names a node", async dir =>
    writeFile(path.join(dir, "desktop-app.json"), JSON.stringify({ engine: "electron", bundle: "/gone/Facilitator.app", node: "/usr/bin/node" }))],
];

test("app install in a developer's folder prints nothing, builds nothing and changes nothing", { skip: !DARWIN }, async () => {
  // the app's source is there, as in a developer's clone; with no data/.venv, with a bad npm, with nothing
  // to move into: nothing is looked for, run, written or said, whatever the folder holds
  await mkdir(path.join(clone, "desktop", "electron"), { recursive: true });
  await writeFile(path.join(clone, "desktop", "electron", "package.json"), "{}");
  try {
    for (const [why, mark] of DEVELOPER_MARKS) {
      await mark(path.join(clone, "data"));
      const before = (await execFileAsync("/bin/ls", ["-lAR", "--", path.join(clone, "data"), path.join(clone, "desktop")])).stdout;
      const got = await py(command([
        "RAN = []",
        "    def boom(*a, **k):",
        "        RAN.append('looked for or ran a tool')",
        "        raise AssertionError('looked for or ran a tool')",
        "    cli.find_node_tools = boom",
        "    cli.app_npm = boom",
        "    cli.app_node = boom",
        "    cli.run_held = boom",
        "    cli.shutil.which = boom",
        "    cli.subprocess.run = boom",
        "    cli.open_desktop_app = boom",
        "    cli.cmd_app(['app', 'install'])",
      ].join("\n"), "print(json.dumps({'ran': RAN}))"));
      const lines = String(got.out).trim().split("\n");
      assert.equal(lines.length, 2, `${why}: it printed:\n${got.out}${got.err}`);
      assert.deepEqual(JSON.parse(lines[0]).ran, [], why);
      assert.equal(lastJson(got.out).exit, 0, `${why}: ${got.out}${got.err}`);
      assert.equal(got.err, "", why);
      assert.equal((await execFileAsync("/bin/ls", ["-lAR", "--", path.join(clone, "data"), path.join(clone, "desktop")])).stdout, before,
                   `${why}: a file was written`);
      assert.equal(await stat(path.join(clone, "data", "desktop-app.json")).then(() => true, () => false),
                   why.includes("app record"), `${why}: the app was noted as installed`);
      await rm(path.join(clone, "data", ".facilitator-install.json"), { force: true });
      await rm(path.join(clone, "data", "desktop-app.json"), { force: true });
    }
  } finally {
    await rm(path.join(clone, "desktop"), { recursive: true, force: true });
    await rm(path.join(clone, "data", ".facilitator-install.json"), { force: true });
    await rm(path.join(clone, "data", "desktop-app.json"), { force: true });
  }
});

test("run in a developer's folder with no app points at Facilitator Uno, not at app install, which does nothing there", { skip: !DARWIN }, async () => {
  await writeFile(path.join(clone, "data", ".facilitator-install.json"), JSON.stringify({ ".venv": "directory", "tests/node_modules": "directory" }));
  try {
    const got = await py(command([
      "cli.place_board = lambda port, dry: (port, None)",
      "    cli.OPERATOR_PROGRAM = pathlib.Path('/no/operator')",
      "    cli.cmd_run(['run'])",
    ].join("\n")));
    assert.equal(lastJson(got.out).exit, 0, got.out + got.err);
    assert.match(got.out, /^To see the board on your Mac, set up Facilitator Uno from this folder, as desktop\/electron\/README\.md says\.$/m);
    assert.doesNotMatch(got.out, /facilitator app install/);
    // and macOS not opening a recorded app gets the same pointer
    await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle, node: "/usr/bin/node" }));
    const failed = await py(command("cli.APP_WAIT = 1.0\n    cli.open_desktop_app = lambda bundle, dry, background=False: (print('could not open the Facilitator app (stand-in)'), False)[1]\n    cli.cmd_run(['run'])"));
    assert.equal(lastJson(failed.out).exit, "Set up Facilitator Uno from this folder instead, as desktop/electron/README.md says.", failed.out + failed.err);
  } finally {
    await rm(path.join(clone, "data", ".facilitator-install.json"), { force: true });
    await rm(path.join(clone, "data", "desktop-app.json"), { force: true });
  }
});

test("app install in a cloned folder that is not a developer's moves into the app the release holds, with no node or npm", { skip: !DARWIN }, async () => {
  await mkdir(path.join(clone, "desktop", "electron"), { recursive: true });
  await writeFile(path.join(clone, "desktop", "electron", "package.json"), "{}");
  const got = await py(command([
    "ran = []",
    "    def boom(*a, **k):",
    "        raise AssertionError('looked for node or npm')",
    "    cli.find_node_tools = boom",
    "    cli.run_held = boom",
    "    cli.shutil.which = boom",
    "    import app_download",
    "    app_download.run_or_follow = lambda folder, observe=None, board_up=None, **k: (",
    "        ran.append(str(folder)), observe({'state': 'moved', 'stage': None}), {'state': 'moved'})[2]",
    "    cli.cmd_app(['app', 'install'])",
  ].join("\n"), "print(json.dumps({'ran': ran}))"));
  const lines = String(got.out).trim().split("\n");
  assert.deepEqual(JSON.parse(lines.at(-2)!).ran, [clone], got.out + got.err);
  assert.equal(lastJson(got.out).exit, 0, got.out + got.err);
  assert.match(got.out, /Your board is in the Facilitator app now\. Open Facilitator from your Applications folder from now on\./);
  assert.equal(await stat(path.join(clone, "data", "desktop-app.json")).then(() => true, () => false), false, "nothing was built or noted");
  // a move that did not end well is a failed command
  const failed = await py(command([
    "    import app_download",
    "    app_download.run_or_follow = lambda folder, observe=None, board_up=None, **k: (",
    "        observe({'state': 'failed', 'stage': None, 'why': 'network'}), {'state': 'failed'})[1]",
    "    cli.cmd_app(['app', 'install'])",
  ].join("\n").replace(/^    /, "")));
  assert.equal(lastJson(failed.out).exit, 1, failed.out + failed.err);
  assert.match(failed.err, /The Facilitator app could not be downloaded/);
  await rm(path.join(clone, "desktop"), { recursive: true, force: true });
});

test("app install in the app's own board folder says there is nothing to install and builds nothing", { skip: !DARWIN }, async () => {
  await writeFile(path.join(clone, "program.json"), JSON.stringify({ layout: "app" }));
  try {
    const got = await py(command([
      "RAN = []",
      "    cli.find_node_tools = lambda: RAN.append('node') or '/usr/bin/npm-stand-in'",
      "    cli.run_held = lambda argv, cwd=None: RAN.append(argv)",
      "    cli.cmd_app(['app', 'install'])",
    ].join("\n"), "print(json.dumps({'ran': RAN}))"));
    const lines = String(got.out).trim().split("\n");
    assert.deepEqual(JSON.parse(lines.at(-2)!).ran, []);
    assert.equal(lastJson(got.out).exit, 0, got.out + got.err);
    assert.ok(got.out.includes("This is the Facilitator app's own board, so there is nothing to install.\n"), got.out);
  } finally {
    await rm(path.join(clone, "program.json"), { force: true });
  }
});

// the folder here stands in for a Uno board's cloned folder: the rebuild runs the same
// steps (npm ci and the Electron download only when asked, then build:uno)
test("the app's rebuild runs on the pinned node, not the one an old record names, where the board's PATH has none",
  { skip: !DARWIN }, async (t) => {
    // the pinned Node as install_node leaves it in data/build-node, with node and npm that write down their calls
    await mkdir(path.join(clone, "app", "agent_operator"), { recursive: true });
    for (const name of ["fetch.py", "node.json"])
      await copyFile(path.join(ROOT, "agent_operator", name), path.join(clone, "app", "agent_operator", name));
    const pin = JSON.parse(await readFile(path.join(ROOT, "agent_operator", "node.json"), "utf8"));
    const release = path.join(clone, "data", "build-node", pin.version, "node", `v${pin.version}`);
    const tools = path.join(release, "bin");
    await mkdir(tools, { recursive: true });
    await writeFile(path.join(release, "installed-node.sha256"), pin.sha256[`darwin-${process.arch}`] + "\n");
    // an old record's node and npm, which must never run
    const old = path.join(nest, "recorded-tools");
    await mkdir(old, { recursive: true });
    for (const name of ["node", "npm"])
      await writeFile(path.join(old, name), '#!/bin/sh\necho "old $0 ran" >> "$RECORDED_CALLS"\nexit 97\n', { mode: 0o755 });
    await mkdir(path.join(clone, "desktop", "electron", "scripts"), { recursive: true });
    await mkdir(path.join(clone, "desktop", "electron", "node_modules"), { recursive: true });
    await writeFile(path.join(clone, "desktop", "electron", "scripts", "source.mjs"), "");
    const node = path.join(tools, "node");
    const npm = path.join(tools, "npm");
    const calls = path.join(nest, "recorded-calls.txt");
    await writeFile(node, '#!/bin/sh\necho "node $*" >> "$RECORDED_CALLS"\necho \'{"source":"s","packages":"p"}\'\n', { mode: 0o755 });
    await writeFile(npm, '#!/bin/sh\necho "npm $* PATH=$PATH IDENTITY=$FACILITATOR_SIGN_IDENTITY" >> "$RECORDED_CALLS"\n', { mode: 0o755 });
    await writeFile(path.join(clone, "data", "desktop-app.json"),
      JSON.stringify({ engine: "electron", bundle, node: path.join(old, "node"), npm: path.join(old, "npm"), sign_identity: "Local Identity" }));
    const got = await py([
      "import importlib.util",
      `spec_ = importlib.util.spec_from_file_location('board_guard', ${JSON.stringify(path.join(ROOT, "..", "desktop", "shared", "board_guard.py"))})`,
      "guard = importlib.util.module_from_spec(spec_)",
      "spec_.loader.exec_module(guard)",
      "os.environ['PATH'] = guard.FIXED_PATH",
      "os.environ.pop('FACILITATOR_SIGN_IDENTITY', None)",
      "import shutil",
      "bare = shutil.which('node')",
      "now = cli.app_fingerprints_now()",
      "failed = cli.build_new_copy(False)",
      "print(json.dumps({'bare': bare, 'now': now, 'failed': failed}))",
    ].join("\n"), { RECORDED_CALLS: calls });
    const facts = lastJson(got.out);
    if (facts.bare !== null) {
      // a Mac with a node on the board's own PATH (GitHub's macOS runners have Homebrew's in
      // /opt/homebrew/bin) can never show a rebuild that needs none there, so the case is skipped
      await rm(path.join(clone, "desktop"), { recursive: true, force: true });
      return t.skip(`this Mac has a node on the board's PATH (${facts.bare}), so the case proves nothing here`);
    }
    assert.deepEqual(facts.now, [{ source: "s", packages: "p" }, null]);
    assert.equal(facts.failed, null);
    const written = (await readFile(calls, "utf8")).trim().split("\n");
    assert.match(written[0], /^node .*source\.mjs$/);
    assert.equal(written.length, 2, written.join("\n"));
    assert.match(written[1], /^npm --prefix \S+ run build:uno PATH=/, "the rebuild is Uno's, and only that");
    const record = JSON.parse(await readFile(path.join(clone, "data", "desktop-app.json"), "utf8"));
    assert.deepEqual([record.node, record.npm, record.sign_identity], [node, npm, "Local Identity"], "the old record was not rewritten");
    for (const line of written.slice(1)) {
      assert.match(line, new RegExp(`PATH=${tools}:`), "the pinned node's folder leads PATH");
      assert.match(line, /IDENTITY=Local Identity$/);
    }
    await rm(path.join(clone, "desktop"), { recursive: true, force: true });
  });

test("uninstall with the app open and the board stopped says the app is open, not that the board is up", { skip: !DARWIN }, async () => {
  await appRunning();
  const up = await py(command("cli.cmd_uninstall(['uninstall'])"));
  assert.match(lastJson(up.out).exit, /^\s*⚠ The board is up on port \d+, run by the Facilitator app\.\n  Quit Facilitator first, then run uninstall again\.$/,
    "the refusal for the app open with the board up changed");
  // the board stops, the app stays open
  const pids = await execFileAsync("/usr/sbin/lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"])
    .then(r => r.stdout.split(/\s+/).filter(Boolean).map(Number), () => []);
  for (const pid of pids) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
  await until(async () => (await canBind(port)) && (await canBind(port + 1)), 10000, "the board's ports to be free");
  const down = await py(command("cli.cmd_uninstall(['uninstall'])"));
  assert.match(lastJson(down.out).exit, /^\s*⚠ The Facilitator app is open\.\n  Quit Facilitator first, then run uninstall again\.$/);
  assert.doesNotMatch(down.out, /Your board's data|Uninstall finished/, "uninstall went on");
});

test("uninstall refuses while the app runs, and keeps an app built for another checkout", { skip: !DARWIN }, async () => {
  await appRunning();
  const refused = await py(command("cli.cmd_uninstall(['uninstall'])"));
  assert.match(lastJson(refused.out).exit, /run by the Facilitator app\.\n.*Quit Facilitator first, then run uninstall again\./s);
  await stopAll();
  // an app whose baked checkout is another folder is kept and said where it is
  await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
  const kept = await py("cli.remove_desktop_app(cli.desktop_app())\nprint(json.dumps({'record': cli.DESKTOP_APP.exists()}))");
  assert.equal(lastJson(kept.out).record, false, "the record was kept");
  assert.match(kept.out, /Kept the Facilitator app at .*it was built for another checkout\./);
  assert.doesNotMatch(kept.out, /Login Items/, "an app that is still installed was said to be listed in Login Items");
  assert.ok((await stat(bundle)).isDirectory(), "the other checkout's app was removed");
  // one built for this checkout, and not running, goes
  const other = path.join(nest, "Here.app");
  await mkdir(path.join(other, "Contents", "Resources"), { recursive: true });
  await mkdir(path.join(other, "Contents", "MacOS"), { recursive: true });
  await writeFile(path.join(other, "Contents", "Resources", "facilitator-app.json"), JSON.stringify({ checkout: clone }));
  await writeFile(path.join(clone, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle: other }));
  const gone = await py("cli.remove_desktop_app(cli.desktop_app())");
  assert.match(gone.out, /Removed the Facilitator app at [^\n]*\nIf Facilitator is still listed in System Settings > General > Login Items, remove it there\.\n/);
  await assert.rejects(stat(other));
});
