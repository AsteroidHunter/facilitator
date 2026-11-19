// A restart that quits the app to replace it carries on when the app closing ends
// whatever started it.
//
// The app owns its own terminal, and the shells in it, so closing the app ends a
// restart that was run there, before the new copy is put in place and opened. (The
// agents are the board's operator's, not the app's: closing the app leaves them.)
// The restart therefore detaches (detach_from_caller) just before it asks the app to
// close: a session of its own, standard input from /dev/null, its lines in a file
// in the logs folder and, while anything reads them, on the terminal it was run
// from. These tests run the CLI in a nested temporary folder against stand-ins that
// are real processes: a stand-in terminal's shell that starts the app (/bin/sleep), its
// board guard and the restart command in one process group, and a guard that kills
// that whole group the moment it is asked to close the app, as the app's closing
// ended its terminal. Building, placing and opening the app are stubbed, and the new
// copy is a stand-in too, so nothing outside the folder is built, opened or quit,
// and each test stops only what it started.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { afterEach, before, after, test }: typeof import("node:test") = require("node:test");
const { execFile, spawn }: typeof import("node:child_process") = require("node:child_process");
const { createServer }: typeof import("node:net") = require("node:net");
const { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const DARWIN = process.platform === "darwin";

let nest: string;        // everything here lives inside this folder
let clone: string;       // the checkout: app/facilitator copied, app/server.py a stand-in, data/
let cli: string;
let bundle: string;      // a stand-in app's bundle; the app itself is /bin/sleep
let port: number;
let guardScript: string;
const started: (number | undefined)[] = [];

const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));
async function until<T>(check: () => T | Promise<T>, ms: number, what: string): Promise<NonNullable<T>> {
  const deadline = Date.now() + ms;
  for (;;) {
    const got = await check();
    if (got) return got as NonNullable<T>;
    if (Date.now() > deadline) throw new Error("timed out waiting for " + what);
    await sleep(50);
  }
}

function alive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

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

const here = (...parts: string[]) => path.join(nest, ...parts);
const lines = async (file: string) => {
  try { return (await readFile(file, "utf8")).split("\n").filter(Boolean); } catch { return []; }
};
const restartLogs = async () => (await readdir(here("logs"))).filter(name => /^restart-.*\.log$/.test(name));
const boardPids = () => execFileAsync("/usr/sbin/lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"])
  .then(r => r.stdout.split(/\s+/).filter(Boolean).map(Number), () => [] as number[]);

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

// the app's board guard, as far as the CLI sees it. Asked to close the app (SIGINFO) it
// notes that, then ends the app and itself, and with STANDIN_KILL_GROUP the whole
// process group it is in, as the app's closing ended its terminal and what ran there. The group is only
// killed when it is the stand-in host's own (STANDIN_KILL_PGID), never any other. A guard
// with STANDIN_ADOPT_PID takes that running board over, as the new copy of the app does;
// SIGUSR1 restarts the board
const STANDIN_GUARD = String.raw`import os, signal, subprocess, sys, time
args = sys.argv[1:]
checkout = args[args.index("--checkout") + 1]
marker = os.environ["STANDIN_MARKER"]
app_pid = int(os.environ["STANDIN_APP_PID"])
adopt = os.environ.get("STANDIN_ADOPT_PID")
server = os.path.join(checkout, "app", "server.py")
def start():
    return subprocess.Popen([sys.executable, server], cwd=os.path.join(checkout, "app"), start_new_session=True,
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def note(word):
    with open(marker, "a") as f:
        f.write(word + "\n")
child = None if adopt else start()
board = int(adopt) if adopt else child.pid
def gone(pid):
    try:
        os.kill(pid, 0)
    except OSError:
        return True
    return False
def restart(signum, frame):
    global child, board
    note("usr1")
    os.kill(board, signal.SIGTERM)
    if child is not None:
        child.wait()
    while not gone(board):
        time.sleep(0.05)
    child = start()
    board = child.pid
def close_asked(signum, frame):
    note("info")
    if os.environ.get("STANDIN_KILL_GROUP") == "1" and os.getpgrp() == int(os.environ["STANDIN_KILL_PGID"]):
        os.killpg(os.getpgrp(), signal.SIGKILL)
    os.kill(app_pid, signal.SIGKILL)
    os._exit(0)
signal.signal(signal.SIGUSR1, restart)
signal.signal(signal.SIGINFO, close_asked)
signal.signal(signal.SIGTERM, lambda *a: os._exit(0))
while True:
    time.sleep(0.1)
`;

// the CLI as a module, with nothing outside the nest opened or asked. The stand-in app is
// /bin/sleep where it lies: its pid is read as the bundle's executable, as for the real
// app, and its start time is read for real
function loadCli() {
  return [
    "import importlib.machinery, importlib.util, json, os, pathlib, signal, subprocess, sys, time",
    `loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(cli)})`,
    "spec = importlib.util.spec_from_loader(loader.name, loader)",
    "cli = importlib.util.module_from_spec(spec)",
    "loader.exec_module(cli)",
    "cli.bridge_set_up = lambda: False",
    "cli.bridge_note = lambda port: None",
    "OPENED = []",
    `cli.USER_APPS = pathlib.Path(${JSON.stringify(nest)}) / "Applications"`,
    "_kernel_argv = cli.process_argv",
    "def _standin_argv(pid):",
    "    read = _kernel_argv(pid)",
    "    if read is not None and str(pid) in os.environ.get('STANDIN_APP_PIDS', '').split():",
    `        return ${JSON.stringify(path.join(bundle || "", "Contents", "MacOS", "Facilitator"))}, read[1]`,
    "    return read",
    "cli.process_argv = _standin_argv",
  ].join("\n");
}

// what stands in for building, placing and opening the app (on a Uno board, the only one
// that builds an app; the cloned folder here stands in for it, with app_change saying the
// code changed, since in any other cloned folder app_change says nothing did). The steps and what the new
// copy does are written to files as they happen, so a command that is killed still shows
// how far it got. The new copy is an app (/bin/sleep) and a guard that takes the running
// board over, started in sessions of their own and noted in spawned.txt for the cleanup
function standIns(newCopyOpens: boolean, changed = true) {
  return [
    `GUARD = ${JSON.stringify(guardScript)}`,
    `CLONE = ${JSON.stringify(clone)}`,
    `def _write(name, text):`,
    `    with open(os.path.join(${JSON.stringify(nest)}, name), 'a') as f:`,
    `        f.write(text + '\\n')`,
    "OLD_APP = cli.desktop_app()['app_pid']",
    `cli.app_change = lambda app: (${changed ? "True" : "False"}, False)`,
    "cli.build_new_copy = lambda packages: _write('steps.txt', 'build') or None",
    "def _step(verb, folder):",
    "    _write('steps.txt', verb + ' old_app_alive=' + str(cli.pid_alive(OLD_APP)))",
    "    return None",
    "cli.app_install_step = _step",
    "def _open(bundle, dry, background=False):",
    "    OPENED.append(str(bundle))",
    "    _write('opened.txt', str(bundle))",
    ...(newCopyOpens ? [
      "    port = int(cli.load_config()['port'])",
      "    board = next(iter(cli.listener_pids(port)))",
      "    quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)",
      "    app = subprocess.Popen(['/bin/sleep', '600'], **quiet)",
      "    os.environ['STANDIN_APP_PIDS'] = (os.environ.get('STANDIN_APP_PIDS', '') + ' ' + str(app.pid)).strip()",
      "    env = dict(os.environ, STANDIN_APP_PID=str(app.pid), STANDIN_ADOPT_PID=str(board), STANDIN_KILL_GROUP='0')",
      "    guard = subprocess.Popen([sys.executable, GUARD, '--checkout', CLONE, '--port', str(port)], env=env, **quiet)",
      "    _write('spawned.txt', str(app.pid))",
      "    _write('spawned.txt', str(guard.pid))",
      "    rec = {'engine': 'electron', 'bundle': str(bundle), 'app_pid': app.pid,",
      "           'app_started': list(cli.process_started(app.pid)), 'guard_pid': guard.pid,",
      "           'guard_started': list(cli.process_started(guard.pid)), 'board_pid': board, 'port': port}",
      "    cli.DESKTOP_APP.write_text(json.dumps(rec))",
    ] : []),
    "    return True",
    "cli.open_desktop_app = _open",
  ].join("\n");
}

// a command as main() would run it, its words in argv; the detached part's own facts
// follow it, then the JSON line that says how it ended
function commandScript(words: string[], tail = "") {
  return [
    "print('command pid', os.getpid(), 'session', os.getsid(0), flush=True)",
    `sys.argv = ['facilitator', ${words.map(word => JSON.stringify(word)).join(", ")}]`,
    "try:",
    "    cli.main()",
    "    code = 0",
    "except SystemExit as stop:",
    "    code = stop.code",
    tail,
    "print('carried on as pid', os.getpid(), 'session', os.getsid(0), 'parent', os.getppid())",
    "print(json.dumps({'exit': code if isinstance(code, (int, type(None))) else str(code), 'opened': OPENED}))",
  ].join("\n");
}

// the stand-in host (the app's own terminal's shell): the app, its guard and (when it runs one) the restart command, all in
// the host's own process group, which the guard kills when asked to close the app. It
// writes the app's record as the guard would, and ready.json once it has
function hostScript(runCommand: boolean) {
  return [
    loadCli(),
    "app = subprocess.Popen(['/bin/sleep', '600'])",
    "env = dict(os.environ, STANDIN_APP_PID=str(app.pid), STANDIN_APP_PIDS=str(app.pid),",
    `           STANDIN_KILL_GROUP='${runCommand ? "1" : "0"}', STANDIN_KILL_PGID=str(os.getpid()))`,
    `guard = subprocess.Popen([sys.executable, ${JSON.stringify(guardScript)}, '--checkout', ${JSON.stringify(clone)}, '--port', '${port}'], env=env)`,
    "import urllib.request",
    "for _ in range(300):",
    "    try:",
    `        urllib.request.urlopen('http://127.0.0.1:${port}/state', timeout=1).read()`,
    "        break",
    "    except Exception:",
    "        time.sleep(0.05)",
    "os.environ['STANDIN_APP_PIDS'] = str(app.pid)",
    "rec = {'engine': 'electron', 'bundle': " + JSON.stringify(bundle) + ", 'app_pid': app.pid,",
    "       'app_started': list(cli.process_started(app.pid)), 'guard_pid': guard.pid,",
    `       'guard_started': list(cli.process_started(guard.pid)), 'port': ${port}}`,
    "cli.DESKTOP_APP.write_text(json.dumps(rec))",
    `open(${JSON.stringify(here("ready.json"))}, 'w').write(json.dumps({'host': os.getpid(), 'app': app.pid, 'guard': guard.pid}))`,
    ...(runCommand ? [
      `term = open(${JSON.stringify(here("terminal.txt"))}, 'w')`,
      `subprocess.Popen([sys.executable, ${JSON.stringify(here("restart.py"))}], stdout=term, stderr=term,`,
      "                 stdin=subprocess.DEVNULL, env=env)",
    ] : []),
    // the app and its guard are the host's children: reaped as they end, as their parent in the real app does
    "while True:",
    "    app.poll()",
    "    guard.poll()",
    "    time.sleep(0.1)",
  ].join("\n");
}

const COMMAND_ENV = () => ({
  FACILITATOR_LOG_DIR: here("logs"),
  STANDIN_PORT: String(port),
  STANDIN_MARKER: here("marker.txt"),
});

// the host started in a session of its own, so its group is its own
async function startHost(runCommand: boolean, restartCode: string) {
  await writeFile(here("restart.py"), `${loadCli()}\n${restartCode}`);
  await writeFile(here("host.py"), hostScript(runCommand));
  const host = spawn("python3", [here("host.py")],
    { env: { ...process.env, ...COMMAND_ENV() }, stdio: "ignore", detached: true });
  host.unref();
  started.push(host.pid);
  const ready = JSON.parse(await until(async () => {
    try { return await readFile(here("ready.json"), "utf8"); } catch { return ""; }
  }, 20000, "the stand-in app to be up"));
  return { host, ready };
}

async function forgetEverything() {
  // everything the cases started: the host, the new copy's app and guard, and a detached
  // restart a case left running (named in its log)
  const detached: number[] = [];
  for (const name of await restartLogs()) {
    const said = / restart carrying on as pid (\d+)/.exec(await readFile(here("logs", name), "utf8"));
    if (said) detached.push(Number(said[1]));
  }
  // a host leads a process group of its own (started detached): its app and guard go with it
  for (const pid of started.splice(0)) {
    try { process.kill(-pid!, "SIGKILL"); } catch { /* gone */ }
  }
  for (const pid of [...(await lines(here("spawned.txt"))).map(Number), ...detached]) {
    try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
  }
  // the boards the guards started are in sessions of their own: stopped by port
  for (const pid of await boardPids()) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
  await until(async () => (await canBind(port)) && (await canBind(port + 1)), 10000, "the ports to be free");
  for (const name of ["ready.json", "marker.txt", "steps.txt", "opened.txt", "spawned.txt", "terminal.txt",
                      "restart.py", "host.py"]) {
    await rm(here(name), { force: true });
  }
  await rm(path.join(clone, "data", "desktop-app.json"), { force: true });
  for (const name of await readdir(here("logs"))) await rm(here("logs", name), { force: true });
}

before(async () => {
  if (!DARWIN) return;
  nest = await realpath(await mkdtemp(path.join(tmpdir(), "facilitator-cli-detach-")));
  clone = path.join(nest, "clone");
  await mkdir(path.join(clone, "app"), { recursive: true });
  await mkdir(path.join(clone, "data"), { recursive: true });
  await mkdir(path.join(nest, "logs"));
  await mkdir(path.join(nest, "guard"));
  cli = path.join(clone, "app", "facilitator");
  await copyFile(path.join(ROOT, "facilitator"), cli);
  // main() asks it whether the board's files are all in data/
  await copyFile(path.join(ROOT, "data_folder.py"), path.join(clone, "app", "data_folder.py"));
  await writeFile(path.join(clone, "app", "server.py"), STANDIN_SERVER);
  guardScript = path.join(nest, "guard", "board_guard.py");
  await writeFile(guardScript, STANDIN_GUARD);
  bundle = path.join(nest, "Facilitator.app");
  await mkdir(path.join(bundle, "Contents", "MacOS"), { recursive: true });
  port = await freePair();
  await writeFile(path.join(clone, "data", "run.config.json"), JSON.stringify({ port, lanes: [] }));
});

afterEach(async () => {
  if (!DARWIN) return;
  await forgetEverything();
});

after(async () => {
  if (nest) await rm(nest, { recursive: true, force: true });
});

test("a restart that replaces the app finishes after the app's closing kills the process group it was run in",
  { skip: !DARWIN }, async () => {
    const { host, ready } = await startHost(true, [
      standIns(true),
      commandScript(["restart"]),
    ].join("\n"));
    const before = await boardPids();
    assert.equal(before.length, 1, "the stand-in board is not up once");
    // the command is run from the host, which the guard kills as soon as it is asked to close the app
    const log = await until(async () => {
      const [name] = await restartLogs();
      const text = name ? await readFile(here("logs", name), "utf8") : "";
      return text.includes('"exit"') ? text : "";
    }, 60000, "the detached restart to finish");
    assert.deepEqual(await lines(here("marker.txt")), ["info", "usr1"],
      "the app was asked to close, then the new copy's guard restarted the board");
    // the whole group is gone, the host and the restart command it ran, and nobody ended the restart
    const terminal = await readFile(here("terminal.txt"), "utf8");
    const commandPid = Number(/^command pid (\d+)/m.exec(terminal)![1]);
    assert.equal(alive(host.pid!), false, "the host outlived the kill");
    assert.equal(alive(commandPid), false, "the command that was run outlived the kill");
    assert.equal(alive(ready.app), false);
    // the lines the caller read before the app closed, and where the log is
    const logName = (await restartLogs())[0];
    assert.match(terminal, new RegExp(
      `^app: closing Facilitator could end whatever started this command, so it carries on in the background; `
      + `its lines go on here and in ${here("logs", logName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.$`, "m"));
    // the rest of the restart ran in the detached part, which the log has line by line
    assert.match(log, /^app: closing Facilitator; the board keeps running\.$/m);
    assert.match(log, /^app: Facilitator rebuilt and opened again; it took the running board over\.$/m);
    assert.match(log, /^Board restarted\.$/m);
    assert.match(log, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d restart carrying on as pid \d+, detached from the command that was run$/m);
    assert.deepEqual(JSON.parse(log.trim().split("\n").at(-1)!), { exit: 0, opened: [bundle] });
    assert.deepEqual(await lines(here("steps.txt")), ["build", "stage old_app_alive=True", "switch old_app_alive=False"],
      "the new copy was put in place after the app closed");
    assert.deepEqual(await lines(here("opened.txt")), [bundle]);
    // the new board answers as the replacement, and the detached part was no descendant and in no session of the host's
    const after = await boardPids();
    assert.equal(after.length, 1);
    assert.notEqual(after[0], before[0], "the board was not restarted");
    const facts = /^carried on as pid (\d+) session (\d+) parent (\d+)$/m.exec(log)!;
    assert.notEqual(Number(facts[2]), host.pid, "the detached part stayed in the host's session");
    assert.equal(Number(facts[3]), 1, "the detached part is still a child of what ran it");
    assert.equal((await restartLogs()).length, 1);
  });

test("the same stand-in ends a restart that does not detach, so the first case proves something",
  { skip: !DARWIN }, async () => {
    const { host } = await startHost(true, [
      standIns(true),
      "cli.detach_from_caller = lambda why: False",
      commandScript(["restart"]),
    ].join("\n"));
    const before = await boardPids();
    await until(() => !alive(host.pid!), 20000, "the host to be killed");
    await until(async () => (await lines(here("marker.txt"))).includes("info"), 5000, "the guard's note");
    await sleep(2500);
    assert.deepEqual(await lines(here("marker.txt")), ["info"]);
    assert.deepEqual(await lines(here("steps.txt")), ["build", "stage old_app_alive=True"],
      "the new copy was put in place by a command that was killed");
    assert.deepEqual(await lines(here("opened.txt")), []);
    assert.deepEqual(await boardPids(), before);
    assert.deepEqual(await restartLogs(), [], "a restart that did not detach made a log");
  });

test("the command that was run echoes the detached part's lines in order and ends with its status",
  { skip: !DARWIN }, async () => {
    const { ready } = await startHost(false, "");
    const run = async (code: string) => {
      await writeFile(here("restart.py"), `${loadCli()}\n${code}`);
      try {
        const got = await execFileAsync("python3", [here("restart.py")], {
          cwd: clone, timeout: 90000,
          env: { ...process.env, ...COMMAND_ENV(), STANDIN_APP_PIDS: String(ready.app), STANDIN_KILL_GROUP: "0" },
        });
        return { status: 0, out: got.stdout, err: got.stderr };
      } catch (error) {
        return { status: error.code, out: error.stdout || "", err: error.stderr || "" };
      }
    };
    // a restart that works: its own lines, in order, once, and status 0
    const worked = await run([standIns(true), commandScript(["restart"])].join("\n"));
    assert.equal(worked.status, 0, worked.out + worked.err);
    const said: string[] = worked.out.split("\n");
    const at = (pattern: RegExp) => said.findIndex(line => pattern.test(line));
    assert.ok(at(/^app: closing Facilitator could end whatever started this command, so it carries on in the background/) >= 0, worked.out);
    assert.ok(at(/^app: closing Facilitator could end whatever started this command/) < at(/^app: closing Facilitator; the board keeps running\.$/));
    assert.ok(at(/^app: closing Facilitator; the board keeps running\.$/) < at(/^app: Facilitator rebuilt and opened again/));
    assert.ok(at(/^app: Facilitator rebuilt and opened again/) < at(/^Board restarted\.$/));
    assert.equal(said.filter(line => line === "Board restarted.").length, 1);
    assert.deepEqual(JSON.parse(said.filter(Boolean).at(-1)!), { exit: 0, opened: [bundle] });
    assert.equal(worked.err, "");
    const [name] = await restartLogs();
    const log = await readFile(here("logs", name), "utf8");
    assert.match(log, /^Board restarted\.$/m);
    assert.equal((await stat(here("logs", name))).mode & 0o777, 0o600, "the log is readable by others");
  });

test("a command run with child exits ignored still detaches once, and the restart runs once",
  { skip: !DARWIN }, async () => {
    const { ready } = await startHost(false, "");
    // SIGCHLD ignored, as a parent that ignores it hands on to what it runs: the first fork is
    // then reaped by the kernel and waitpid fails, which must not read as a detach that failed
    // while the detached part goes on, so that two copies close and replace the app
    await writeFile(here("restart.py"), `${loadCli()}\n${[
      "signal.signal(signal.SIGCHLD, signal.SIG_IGN)", standIns(true), commandScript(["restart"])].join("\n")}`);
    let got: { status: number; out: string; err: string };
    try {
      const done = await execFileAsync("python3", [here("restart.py")], {
        cwd: clone, timeout: 90000,
        env: { ...process.env, ...COMMAND_ENV(), STANDIN_APP_PIDS: String(ready.app), STANDIN_KILL_GROUP: "0" },
      });
      got = { status: 0, out: done.stdout, err: done.stderr };
    } catch (error) {
      got = { status: error.code, out: error.stdout || "", err: error.stderr || "" };
    }
    // a second copy, had there been one, still writes its steps after the first ended
    await sleep(1500);
    assert.equal(got.status, 0, got.out + got.err);
    assert.doesNotMatch(got.out + got.err, /could not carry on in the background/);
    assert.deepEqual(await lines(here("steps.txt")), ["build", "stage old_app_alive=True", "switch old_app_alive=False"]);
    assert.deepEqual(await lines(here("opened.txt")), [bundle]);
    assert.deepEqual(await lines(here("marker.txt")), ["info", "usr1"]);
    assert.equal(got.out.split("\n").filter(line => line === "Board restarted.").length, 1, got.out);
  });

test("a restart that fails after it detached ends the command that was run with status 1 and its message on standard error",
  { skip: !DARWIN }, async () => {
    const { ready } = await startHost(false, "");
    // main() lets the exit through, as the real command does: the script has no handler
    await writeFile(here("restart.py"), `${loadCli()}\n${[
      standIns(false), "cli.APP_WAIT = 1.0", "sys.argv = ['facilitator', 'restart']", "cli.main()"].join("\n")}`);
    let got: { status: number; out: string; err: string };
    try {
      await execFileAsync("python3", [here("restart.py")], {
        cwd: clone, timeout: 90000,
        env: { ...process.env, ...COMMAND_ENV(), STANDIN_APP_PIDS: String(ready.app), STANDIN_KILL_GROUP: "0" },
      });
      got = { status: 0, out: "", err: "" };
    } catch (error) {
      got = { status: error.code, out: error.stdout || "", err: error.stderr || "" };
    }
    assert.equal(got.status, 1, got.out + got.err);
    assert.match(got.err, /The new Facilitator did not open within 1 s, so no app shows the board; /);
    assert.match(got.out, /^app: closing Facilitator; the board keeps running\.$/m);
    const [name] = await restartLogs();
    assert.match(await readFile(here("logs", name), "utf8"), /The new Facilitator did not open within 1 s/);
  });

test("a restart that only restarts the board, and one that opens an app that is not running, never detach",
  { skip: !DARWIN }, async () => {
    const { ready } = await startHost(false, "");
    const forbid = ["def _no(why):", "    raise AssertionError('detached: ' + why)", "cli.detach_from_caller = _no"].join("\n");
    const run = async (code: string) => {
      await writeFile(here("restart.py"), `${loadCli()}\n${code}`);
      try {
        const got = await execFileAsync("python3", [here("restart.py")], {
          cwd: clone, timeout: 90000,
          env: { ...process.env, ...COMMAND_ENV(), STANDIN_APP_PIDS: String(ready.app), STANDIN_KILL_GROUP: "0" },
        });
        return { status: 0, out: got.stdout, err: got.stderr };
      } catch (error) {
        return { status: error.code, out: error.stdout || "", err: error.stderr || "" };
      }
    };
    // the app runs and did not change: the board restarts through it, nothing closes
    const board = await run([standIns(false, false), forbid, commandScript(["restart"])].join("\n"));
    assert.equal(board.status, 0, board.out + board.err);
    assert.match(board.out, /^Board restarted\.$/m);
    assert.doesNotMatch(board.out, /background|carries on|closing/);
    assert.deepEqual(JSON.parse(board.out.trim().split("\n").at(-1)!), { exit: 0, opened: [] });
    assert.deepEqual(await lines(here("marker.txt")), ["usr1"], "only the board was restarted");
    assert.deepEqual(await restartLogs(), []);
    // the app is installed and not running: app restart opens it, and nothing closes
    process.kill(ready.guard, "SIGKILL");
    process.kill(ready.app, "SIGKILL");
    await until(() => !alive(ready.guard) && !alive(ready.app), 5000, "the stand-ins to go");
    const idle = await run([standIns(true, false), forbid, commandScript(["app", "restart"])].join("\n"));
    assert.equal(idle.status, 0, idle.out + idle.err);
    assert.match(idle.out, /^app: Facilitator opened again; it took the running board over\.$/m);
    assert.doesNotMatch(idle.out, /background|carries on/);
    assert.deepEqual(await lines(here("opened.txt")), [bundle]);
    assert.deepEqual(await restartLogs(), []);
  });

test("a dry run says it would detach, when it would close the app, and does nothing",
  { skip: !DARWIN }, async () => {
    const { ready } = await startHost(false, "");
    const run = async (code: string) => {
      await writeFile(here("restart.py"), `${loadCli()}\n${code}`);
      const got = await execFileAsync("python3", [here("restart.py")], {
        cwd: clone, timeout: 90000,
        env: { ...process.env, ...COMMAND_ENV(), STANDIN_APP_PIDS: String(ready.app), STANDIN_KILL_GROUP: "0" },
      });
      return got.stdout;
    };
    const forbid = ["def _no(why):", "    raise AssertionError('detached: ' + why)", "cli.detach_from_caller = _no"].join("\n");
    const would = new RegExp(`^app: it would first carry on in the background, so that closing Facilitator cannot end it, `
      + `and write its lines here and to a restart-\\*\\.log file in ${here("logs").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m");
    for (const words of [["restart", "--dry-run"], ["app", "restart", "--dry-run"]]) {
      const said = await run([standIns(true), forbid, commandScript(words)].join("\n"));
      assert.match(said, would, words.join(" ") + "\n" + said);
      assert.deepEqual(JSON.parse(said.trim().split("\n").at(-1)!), { exit: 0, opened: [] });
    }
    // with nothing to replace and the app not running, there is nothing to say about it
    const unchanged = await run([standIns(true, false), forbid, commandScript(["restart", "--dry-run"])].join("\n"));
    assert.doesNotMatch(unchanged, /carry on in the background/);
    assert.deepEqual(await lines(here("marker.txt")), [], "a dry run signalled the guard");
    assert.deepEqual(await lines(here("opened.txt")), []);
    assert.deepEqual(await restartLogs(), []);
  });

test("restart, app restart and the update's step for the app each detach before they close the app, once",
  { skip: !DARWIN }, async () => {
    const calls = [
      "CALLS = []",
      "cli.detach_from_caller = lambda why: (CALLS.append('detach'), True)[1]",
      "cli.close_for_new_copy = lambda app: (CALLS.append('close'), True)[1]",
      "cli.wait_for_new_copy = lambda old, port: cli.desktop_app()",
      "cli.restart_through_app = lambda app, port, dry: CALLS.append('board')",
      "cli.lift_env = lambda dry, stop=False: None",
      "def _record(verb, folder):",
      "    CALLS.append(verb)",
      "cli.app_install_step = _record",
      "cli.open_desktop_app = lambda bundle, dry, background=False: (CALLS.append('open'), True)[1]",
      "cli.board_port = lambda: int(cli.load_config()['port'])",
    ].join("\n");
    const { ready } = await startHost(false, "");
    const run = async (call: string) => {
      await writeFile(here("restart.py"), [loadCli(), calls,
        "cli.app_change = lambda app: (True, False)",
        "cli.build_new_copy = lambda packages: None",
        call, "print(json.dumps(CALLS))"].join("\n"));
      const got = await execFileAsync("python3", [here("restart.py")], {
        cwd: clone, timeout: 90000,
        env: { ...process.env, ...COMMAND_ENV(), STANDIN_APP_PIDS: String(ready.app) },
      });
      return JSON.parse(got.stdout.trim().split("\n").at(-1)!);
    };
    const replaced = ["stage", "detach", "close", "switch", "open"];
    assert.deepEqual(await run("cli.cmd_restart(['restart'])"), [...replaced, "board"]);
    assert.deepEqual(await run("cli.cmd_app(['app', 'restart'])"), replaced);
    assert.deepEqual(await run("cli.bring_in_app_after_pull(True)"), replaced);
  });
