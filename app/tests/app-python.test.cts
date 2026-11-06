// The Python the board runs on: .venv stands on one Python, 3.14.10, that uv
// manages itself, and install and update rebuild a .venv that is missing,
// broken, on a 3.14 older than 3.14.10 or on any other Python. A board
// running on the old .venv is stopped before the rebuild, and only when it is
// this folder's own.
//
// Each test drives the CLI's own functions in a throwaway copy of the
// checkout, with uv faked by a stand-in for subprocess.run that makes the
// files uv would make. Every board lookup is stubbed, so nothing here asks a
// real port, installs a Python or touches a real .venv.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const fs: typeof import("node:fs/promises") = require("node:fs/promises");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const exec = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const UV = "/fake/uv";
const dirs: string[] = [];

after(async () => {
  for (const dir of dirs) await fs.rm(dir, { recursive: true, force: true });
});

// a checkout with only what ensure_env reads, one level down in its own
// folder: the command in app/, and data/ beside it, made by the command itself
async function checkout() {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "facilitator-app-python-")));
  dirs.push(base);
  const dir = path.join(base, "facilitator", "app");
  await fs.mkdir(dir, { recursive: true });
  for (const name of ["facilitator", "requirements.txt"]) await fs.copyFile(path.join(ROOT, name), path.join(dir, name));
  return dir;
}

// the checkout's data/, where its .venv is
const data: (dir: string) => string = dir => path.join(dir, "..", "data");

// a .venv in the folder given, as a past install left it: python3 is "exec"
// (a real executable file), "missing", "dangling" (a link to nothing) or
// "plain" (not executable)
async function makeVenv(dir: string, { version = "3.10.16", key = "version_info", python3 = "exec" }: { version?: string | null; key?: string; python3?: string } = {}) {
  const bin = path.join(dir, ".venv", "bin");
  await fs.mkdir(bin, { recursive: true });
  if (version !== null) await fs.writeFile(path.join(dir, ".venv", "pyvenv.cfg"), `home = /old\n${key} = ${version}\n`);
  const py = path.join(bin, "python3");
  if (python3 === "exec" || python3 === "plain") {
    await fs.writeFile(py, "#!/bin/sh\n");
    await fs.chmod(py, python3 === "exec" ? 0o755 : 0o644);
  } else if (python3 === "dangling") {
    await fs.symlink(path.join(dir, "no-such-python"), py);
  }
  await fs.writeFile(path.join(dir, ".venv", "old-marker"), "the old .venv");
}

const SETUP = String.raw`
import contextlib, importlib.machinery, importlib.util, io, json, os, shutil, sys, types
loader = importlib.machinery.SourceFileLoader("facilitator_cli", sys.argv[1])
spec = importlib.util.spec_from_loader(loader.name, loader)
cli = importlib.util.module_from_spec(spec)
loader.exec_module(cli)
UV = "/fake/uv"
CALLS, EVENTS, FAIL, MAKE = [], [], set(), ["3.14.10"]
def fake_run(argv, **kw):
    argv = [str(part) for part in argv]
    CALLS.append(argv)
    EVENTS.append(" ".join(argv[1:3]))
    if argv[0] != UV:
        raise AssertionError("unexpected subprocess: " + " ".join(argv))
    if argv[1] in FAIL:
        return types.SimpleNamespace(returncode=2, stdout="", stderr="uv failed at " + argv[1] + "\n")
    if argv[1] == "venv":
        venv = cli.DATA / argv[-1]
        if venv.exists():
            shutil.rmtree(venv)
        (venv / "bin").mkdir(parents=True)
        (venv / "pyvenv.cfg").write_text("home = /managed\nversion_info = " + MAKE[0] + "\n")
        for name in ("python", "python3"):
            (venv / "bin" / name).write_text("#!/bin/sh\n")
            os.chmod(venv / "bin" / name, 0o755)
    return types.SimpleNamespace(returncode=0, stdout="", stderr="")
cli.subprocess.run = fake_run
def never(*args, **kwargs):
    raise AssertionError("asked a real port")
cli.state = never
def finish(call):
    out = io.StringIO()
    code, value = None, None
    try:
        with contextlib.redirect_stdout(out):
            value = call()
    except SystemExit as stop:
        code = stop.code
    venv = cli.DATA / ".venv"
    cfg = venv / "pyvenv.cfg"
    print("RESULT " + json.dumps({"out": out.getvalue(), "exit": code, "value": value, "calls": CALLS,
        "events": EVENTS, "cfg": cfg.read_text() if cfg.exists() else None,
        "old": (venv / "old-marker").exists(), "stopped_flag": cli.env_stopped_board}))
`;

async function drive(dir: string, body: string): Promise<AppPythonResult> {
  const code = `${SETUP}\n${body}`;
  const env = { ...process.env, HOME: path.join(dir, "home"), FACILITATOR_LOG_DIR: path.join(dir, "logs") };
  const { stdout } = await exec(PYTHON, ["-c", code, path.join(dir, "facilitator")], { cwd: dir, env, timeout: 30000 })
    .catch(problem => { throw new Error(`python failed:\n${problem.stdout}\n${problem.stderr}`); });
  const line = stdout.trim().split("\n").find(l => l.startsWith("RESULT "));
  assert.ok(line, stdout);
  return JSON.parse(line.slice("RESULT ".length));
}

const VENV_CALL = `${UV} venv --clear --managed-python --python 3.14.10 .venv`;
const INSTALL_CALL = `${UV} python install --no-bin 3.14.10`;
// every sync checks the build tools too, against build-constraints.txt beside requirements.txt
const BUILD_PINS: (dir: string) => string = dir => `--require-build-hashes --build-constraints ${path.join(dir, "build-constraints.txt")}`;
const SYNC_CALL: (dir: string) => string = dir => `${UV} pip sync --require-hashes ${BUILD_PINS(dir)} --python .venv/bin/python ${path.join(dir, "requirements.txt")}`;
const lines: (res: AppPythonResult) => string[] = res => res.calls.map(c => c.join(" "));

test("the Python .venv is on is read from pyvenv.cfg, and a python3 that cannot run reads as none", async () => {
  const cases: [{ version: string | null; key?: string; python3?: string }, string | null][] = [
    [{ version: "3.14.0" }, "3.14.0"],
    [{ version: "3.14.10" }, "3.14.10"],
    [{ version: "3.10.16", key: "version" }, "3.10.16"],
    [{ version: "3.9.6" }, "3.9.6"],
    [{ version: "3.14" }, "3.14.0"],
    [{ version: null }, null],
    [{ version: "3.14.0", python3: "missing" }, null],
    [{ version: "3.14.0", python3: "dangling" }, null],
    [{ version: "3.14.0", python3: "plain" }, null],
  ];
  for (const [venv, want] of cases) {
    const dir = await checkout();
    await makeVenv(data(dir), venv);
    const res = await drive(dir, "finish(cli.env_python)");
    assert.equal(res.value, want, JSON.stringify(venv));
  }
  const bare = await checkout();
  assert.equal((await drive(bare, "finish(cli.env_python)")).value, null, "no .venv at all");
});

test("a .venv on another Python, or on a 3.14 older than 3.14.10, is rebuilt on 3.14.10 after uv installs it, and says so even when quiet", async () => {
  for (const [venv, why] of [
    [{ version: "3.10.16" }, "it was on Python 3.10.16"],
    [{ version: "3.13.5" }, "it was on Python 3.13.5"],
    [{ version: "3.14.0" }, "it was on Python 3.14.0"],
    [{ version: "3.14.9", key: "version" }, "it was on Python 3.14.9"],
    [{ version: "3.14.0", python3: "dangling" }, "its Python is missing or broken"],
  ] as [{ version: string; python3?: string }, string][]) {
    const dir = await checkout();
    await makeVenv(data(dir), venv);
    const res = await drive(dir, `finish(lambda: cli.ensure_env(UV, quiet=True))`);
    assert.equal(res.exit, null, res.out);
    assert.equal(res.value, false, "nothing was running, so nothing was stopped");
    assert.equal(res.out, `Rebuilding .venv on Python 3.14.10: ${why}.\n`);
    assert.deepEqual(lines(res), [INSTALL_CALL, VENV_CALL, SYNC_CALL(dir)]);
    assert.equal(res.cfg, "home = /managed\nversion_info = 3.14.10\n");
    assert.equal(res.old, false, "the old .venv was not cleared");
  }
});

test("a .venv already on 3.14.10 or a newer 3.14 is kept and only synced, wherever its Python came from", async () => {
  for (const version of ["3.14.10", "3.14.12"]) {
    const dir = await checkout();
    await makeVenv(data(dir), { version });
    const loud = await drive(dir, "finish(lambda: cli.ensure_env(UV))");
    assert.equal(loud.exit, null, loud.out);
    assert.equal(loud.out, `✓ Environment found in .venv (Python ${version}).\n✓ Packages installed.\n`);
    assert.deepEqual(lines(loud), [SYNC_CALL(dir)]);
    assert.equal(loud.old, true, `a .venv on ${version} was rebuilt`);
    const quiet = await drive(dir, "finish(lambda: cli.ensure_env(UV, quiet=True))");
    assert.equal(quiet.out, "", "a quiet sync of a good .venv printed something");
  }
});

test("a missing .venv is made quietly on update and named on install", async () => {
  const dir = await checkout();
  const quiet = await drive(dir, "finish(lambda: cli.ensure_env(UV, quiet=True))");
  assert.equal(quiet.out, "");
  assert.deepEqual(lines(quiet), [INSTALL_CALL, VENV_CALL, SYNC_CALL(dir)]);
  const other = await checkout();
  const loud = await drive(other, "finish(lambda: cli.ensure_env(UV))");
  assert.equal(loud.out, "✓ Python 3.14.10 environment ready.\n✓ Packages installed.\n");
});

test("a Python install that fails leaves .venv as it was, and a .venv uv makes on another Python is refused", async () => {
  const dir = await checkout();
  await makeVenv(data(dir), { version: "3.10.16" });
  const failed = await drive(dir, `FAIL.add("python")\nfinish(lambda: cli.ensure_env(UV, quiet=True))`);
  assert.match(String(failed.exit), /⚠ uv could not install Python 3\.14\.10\.\n  Last lines from uv:\n    uv failed at python\n  Nothing in \.venv was changed\.\n/);
  assert.deepEqual(lines(failed), [INSTALL_CALL], "uv went on after the failed install");
  assert.equal(failed.old, true);
  assert.equal(failed.cfg, "home = /old\nversion_info = 3.10.16\n");

  for (const version of ["3.13.5", "3.14.0"]) {
    const wrong = await checkout();
    const made = await drive(wrong, `MAKE[0] = "${version}"\nfinish(lambda: cli.ensure_env(UV, quiet=True))`);
    assert.ok(String(made.exit).includes(`⚠ uv made .venv on Python ${version}, not on Python 3.14.10.`), String(made.exit));
    assert.equal(made.calls.some(c => c[1] === "pip"), false, "packages went into the wrong Python");
  }
});

test("a .venv that is a link is never cleared through it", async () => {
  const dir = await checkout();
  const elsewhere = path.join(path.dirname(dir), "elsewhere");
  await makeVenv(elsewhere, { version: "3.10.16" });
  await fs.mkdir(data(dir));
  await fs.symlink(path.join(elsewhere, ".venv"), path.join(data(dir), ".venv"));
  const res = await drive(dir, "finish(lambda: cli.ensure_env(UV, quiet=True))");
  assert.match(String(res.exit), /⚠ \.venv is a link, and it is not on Python 3\.14\.10\./);
  assert.deepEqual(res.calls, [], "uv was asked anyway");
  assert.equal(await fs.readFile(path.join(elsewhere, ".venv", "old-marker"), "utf8"), "the old .venv");
});

// the board as the stubs describe it: where server.lock points, what answers
// there, and what the safe stop finds and does
function board({ pwd = "HERE", refuse = null, stopRefuse = null, listening = true }: { pwd?: string; refuse?: string | null; stopRefuse?: string | null; listening?: boolean } = {}) {
  return [
    "cli.lock_port = lambda: 9100",
    `cli.board_state = lambda port: (EVENTS.append("state " + str(port)), {"pwd": ${pwd === "HERE" ? "str(cli.CLONE)" : JSON.stringify(pwd)}, "boxes": []})[1]`,
    `cli.server_process = lambda port: (${listening ? "(4242, 'identity')" : "None"}, ${JSON.stringify(refuse)})`,
    `cli.stop_server = lambda owner, port: (EVENTS.append("stop " + str(port)), ${JSON.stringify(stopRefuse)})[1]`,
  ].join("\n").replace(/\bnull\b/g, "None");
}

test("this folder's board on the old .venv is stopped before uv touches .venv, and only then", async () => {
  const dir = await checkout();
  await makeVenv(data(dir), { version: "3.10.16" });
  const res = await drive(dir, `${board()}\nfinish(lambda: cli.ensure_env(UV, quiet=True))`);
  assert.equal(res.exit, null, res.out);
  assert.equal(res.value, true);
  assert.equal(res.stopped_flag, true);
  assert.deepEqual(res.events, ["python install", "state 9100", "stop 9100", "venv --clear", "pip sync"]);
  assert.equal(res.out, "Rebuilding .venv on Python 3.14.10: it was on Python 3.10.16.\n"
    + "Stopped the board on port 9100, which was running on the old .venv.\n");

  // another checkout's board on that port runs on its own .venv
  const other = await checkout();
  await makeVenv(data(other), { version: "3.10.16" });
  const theirs = await drive(other, `${board({ pwd: "/some/other/checkout" })}\nfinish(lambda: cli.ensure_env(UV, quiet=True))`);
  assert.equal(theirs.value, false);
  assert.deepEqual(theirs.events, ["python install", "state 9100", "venv --clear", "pip sync"]);

  // a board answering with nothing listening any more has nothing to stop
  const gone = await checkout();
  await makeVenv(data(gone), { version: "3.10.16" });
  const none = await drive(gone, `${board({ listening: false })}\nfinish(lambda: cli.ensure_env(UV, quiet=True))`);
  assert.equal(none.value, false);
  assert.equal(none.events.includes("stop 9100"), false);

  // a .venv already on 3.14.10 never asks after the board at all
  const good = await checkout();
  await makeVenv(data(good), { version: "3.14.10" });
  const kept = await drive(good, `${board()}\nfinish(lambda: cli.ensure_env(UV, quiet=True))`);
  assert.deepEqual(kept.events, ["pip sync"]);
});

test("a board that cannot be stopped safely stops the run with .venv unchanged", async () => {
  for (const options of [
    { refuse: "pid 4242 is listening on 9100 and it is not server.py; refusing to signal it" },
    { stopRefuse: "the server on 9100 had not let go 8s after SIGTERM and is still the same process; it was left alone and nothing was started" },
  ]) {
    const dir = await checkout();
    await makeVenv(data(dir), { version: "3.10.16" });
    const res = await drive(dir, `${board(options)}\nfinish(lambda: cli.ensure_env(UV, quiet=True))`);
    const why = options.refuse || options.stopRefuse;
    assert.ok(String(res.exit).includes(`⚠ The board could not be stopped to rebuild .venv: ${why}.\n`
      + "  Nothing in .venv was changed. Stop the board, then run ./install.sh again."), String(res.exit));
    assert.equal(res.events.includes("venv --clear"), false, "uv rebuilt .venv anyway");
    assert.equal(res.old, true);
  }
});

test("with no server.lock and no run.config.json, no port is asked", async () => {
  const dir = await checkout();
  await makeVenv(data(dir), { version: "3.10.16" });
  // board_state is left as it is, so asking it would reach the stubbed state(), which raises
  const res = await drive(dir, "finish(lambda: cli.ensure_env(UV, quiet=True))");
  assert.equal(res.exit, null, res.out);
  assert.deepEqual(res.events, ["python install", "venv --clear", "pip sync"]);
});

test("an install that fails after stopping the board says the board is down", async () => {
  const dir = await checkout();
  await makeVenv(data(dir), { version: "3.10.16" });
  const body = [
    board(),
    'FAIL.add("pip")',
    "cli.check_python = lambda: None",
    "cli.ensure_uv = lambda quiet=False: UV",
    "finish(lambda: cli.cmd_install(['install']))",
  ].join("\n");
  const res = await drive(dir, body);
  assert.match(String(res.exit), /⚠ uv could not sync requirements\.txt\./);
  assert.match(String(res.exit), /\n  The board was stopped to rebuild \.venv and is down\. Once this is fixed, start it with: facilitator run$/);
});

// run and restart, with the app and the board stubbed: what they did, in order
const STARTS = String.raw`
cli.ensure_uv = lambda quiet=False: (EVENTS.append("ensure_uv"), UV)[1]
cli.load_config = lambda: {"port": 9100}
cli.check_lanes = lambda cfg: None
cli.idle_stop_note = lambda: None
APP = {"installed": True, "running": True, "bundle": "/fake/Facilitator.app"}
cli.desktop_app = lambda: APP
cli.bring_in_new_copy = lambda app, port, dry: (EVENTS.append("app copy"), app)[1]
cli.restart_through_app = lambda app, port, dry: EVENTS.append("restart on " + str(cli.env_python()))
cli.run_through_app = lambda cfg, app, dry: EVENTS.append("run on " + str(cli.env_python()))
`;
const leftBeside: (dir: string) => Promise<string[]> = async dir =>
  (await fs.readdir(data(dir))).filter(name => name.startsWith(".facilitator-venv")).sort();
const LIFT_CALLS = (dir: string) => [`${UV} python install --no-bin 3.14.10`,
  `${UV} venv --relocatable --managed-python --python 3.14.10 .facilitator-venv-new`,
  `${UV} pip sync --require-hashes ${BUILD_PINS(dir)} --python .facilitator-venv-new/bin/python ${path.join(dir, "requirements.txt")}`];

test("restart, and run, move a .venv on a 3.14 older than 3.14.10 onto 3.14.10 before the board starts, building it beside the old one", async () => {
  for (const [command, started] of [["restart", "restart on 3.14.10"], ["run", "run on 3.14.10"]]) {
    const dir = await checkout();
    // as Robin's is: made from Homebrew's Python 3.14.0, not one uv manages
    await makeVenv(data(dir), { version: "3.14.0" });
    await fs.writeFile(path.join(data(dir), ".venv", "pyvenv.cfg"), "home = /opt/homebrew/opt/python@3.14/bin\nversion_info = 3.14.0\n");
    const res = await drive(dir, `${STARTS}\nfinish(lambda: cli.cmd_${command}(["${command}"]))`);
    assert.equal(res.exit, null, res.out);
    assert.equal(res.out, "Rebuilding .venv on Python 3.14.10: it was on Python 3.14.0.\n✓ Python 3.14.10 environment ready.\n");
    assert.deepEqual(lines(res), LIFT_CALLS(dir));
    assert.deepEqual(res.events.filter(e => !e.startsWith("python") && !e.startsWith("venv") && !e.startsWith("pip")),
      command === "restart" ? ["app copy", "ensure_uv", started] : ["ensure_uv", started], command);
    assert.equal(res.cfg, "home = /managed\nversion_info = 3.14.10\n");
    assert.equal(res.old, false, "the old .venv is still in place");
    assert.deepEqual(await leftBeside(dir), [], "the new or the old one was left beside .venv");
  }
});

test("a rebuild that fails leaves the old .venv as it was, says so in one line, and the board still starts on it", async () => {
  for (const [fail, why] of [
    ["python", "uv could not install Python 3.14.10"],
    ["venv", "uv could not create the new .venv"],
    ["pip", "uv could not sync requirements.txt"],
    ["uv", "could not download the uv installer"],
  ]) {
    const dir = await checkout();
    await makeVenv(data(dir), { version: "3.14.0" });
    const body = [STARTS,
      fail === "uv" ? 'cli.ensure_uv = lambda quiet=False: sys.exit(cli.problem("Could not download the uv installer.", "Check the internet connection, then run ./install.sh again."))'
        : `FAIL.add("${fail}")`,
      'finish(lambda: cli.cmd_restart(["restart"]))'].join("\n");
    const res = await drive(dir, body);
    assert.equal(res.exit, null, res.out);
    assert.equal(res.out, "Rebuilding .venv on Python 3.14.10: it was on Python 3.14.0.\n"
      + `⚠ The board starts on Python 3.14.0 for now: ${why}. Run ./install.sh to rebuild .venv.\n`, fail);
    assert.equal(res.events[res.events.length - 1], "restart on 3.14.0", `${fail}: the board was not started`);
    assert.equal(res.cfg, "home = /old\nversion_info = 3.14.0\n", fail);
    assert.equal(res.old, true, `${fail}: the old .venv was touched`);
    assert.deepEqual(await leftBeside(dir), [], `${fail}: the half-made one was left`);
  }
});

// this folder's board running on the old .venv: stopping it is recorded with
// the Python .venv is on at that moment
const RUNNING = String.raw`
cli.board_on_env = lambda: 9100
cli.stop_for_rebuild = lambda: (EVENTS.append("stop on " + str(cli.env_python())), True)[1]
`;

test("restart stops a board running on the old .venv once the new one is complete and before it goes in; run leaves it to restart", async () => {
  // once .venv points at the new Python, neither the command nor the app can
  // read a server still running on the old one back as this folder's, so a new
  // copy of the app takes the board over first, and the swap waits for the stop
  const dir = await checkout();
  await makeVenv(data(dir), { version: "3.14.0" });
  const res = await drive(dir, `${STARTS}\n${RUNNING}\nfinish(lambda: cli.cmd_restart(["restart"]))`);
  assert.equal(res.exit, null, res.out);
  assert.deepEqual(res.events, ["app copy", "ensure_uv", "python install", "venv --relocatable", "pip sync",
    "stop on 3.14.0", "restart on 3.14.10"]);
  assert.deepEqual(await leftBeside(dir), []);

  // a board that cannot be stopped: the new one is taken away, the old .venv stays
  const held = await checkout();
  await makeVenv(data(held), { version: "3.14.0" });
  const refused = await drive(held, [STARTS, RUNNING,
    'cli.stop_for_rebuild = lambda: sys.exit(cli.problem("The board could not be stopped to rebuild .venv: it is busy.", "Nothing in .venv was changed."))',
    'finish(lambda: cli.cmd_restart(["restart"]))'].join("\n"));
  assert.equal(refused.exit, null, refused.out);
  assert.equal(refused.out, "Rebuilding .venv on Python 3.14.10: it was on Python 3.14.0.\n"
    + "⚠ The board starts on Python 3.14.0 for now: the board could not be stopped to rebuild .venv: it is busy. "
    + "Run ./install.sh to rebuild .venv.\n");
  assert.equal(refused.events[refused.events.length - 1], "restart on 3.14.0");
  assert.equal(refused.old, true, "the old .venv was touched");
  assert.deepEqual(await leftBeside(held), []);

  for (const args of ['["run"]', '["run", "--dry-run"]']) {
    const running = await checkout();
    await makeVenv(data(running), { version: "3.14.0" });
    const ran = await drive(running, `${STARTS}\n${RUNNING}\nfinish(lambda: cli.cmd_run(${args}))`);
    assert.equal(ran.out, "", args);
    assert.deepEqual(ran.calls, [], args);
    assert.deepEqual(ran.events, ["run on 3.14.0"], args);
    assert.equal(ran.old, true, args);
  }
});

test("run and restart leave alone a .venv on 3.14.10 or newer, on another Python, or a link, and --dry-run only says what it would do", async () => {
  for (const version of ["3.14.10", "3.14.12", "3.13.5"]) {
    const dir = await checkout();
    await makeVenv(data(dir), { version });
    const res = await drive(dir, `${STARTS}\nfinish(lambda: cli.cmd_restart(["restart"]))`);
    assert.equal(res.out, "", version);
    assert.deepEqual(res.calls, [], version);
    assert.deepEqual(res.events, ["app copy", `restart on ${version}`], version);
  }
  const dir = await checkout();
  const elsewhere = path.join(path.dirname(dir), "elsewhere");
  await makeVenv(elsewhere, { version: "3.14.0" });
  await fs.mkdir(data(dir));
  await fs.symlink(path.join(elsewhere, ".venv"), path.join(data(dir), ".venv"));
  const linked = await drive(dir, `${STARTS}\nfinish(lambda: cli.cmd_restart(["restart"]))`);
  assert.deepEqual(linked.calls, [], "a linked .venv was rebuilt");

  const dry = await checkout();
  await makeVenv(data(dry), { version: "3.14.0" });
  const said = await drive(dry, `${STARTS}\nfinish(lambda: cli.cmd_restart(["restart", "--dry-run"]))`);
  assert.equal(said.out, "env: would rebuild .venv on Python 3.14.10: it is on Python 3.14.0\n");
  assert.deepEqual(said.calls, []);
  assert.equal(said.old, true);
});

test("the server refuses a Python older than 3.11 in one sentence and one log line, before its libraries load", async () => {
  const dir = await checkout();
  await fs.copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
  const logs = path.join(dir, "logs");
  // the standard library the server imports is loaded first, on the real
  // version; then the version is made 3.10 and the server's own code runs, as
  // a module and not as __main__, so nothing could start even if it went on
  const code = String.raw`
import json, runpy, sys
import asyncio, base64, contextlib, fcntl, gzip, hashlib, logging, logging.handlers, os, re, random
import secrets, shutil, signal, socket, stat, struct, subprocess, tempfile, threading, time, traceback
import urllib.error, urllib.request, urllib.parse, pathlib
sys.version_info = (3, 10, 4, "final", 0)
try:
    runpy.run_path(sys.argv[1], run_name="server_floor_check")
    print("RESULT " + json.dumps({"exit": "it went on", "libraries": "starlette" in sys.modules}))
except SystemExit as stop:
    print("RESULT " + json.dumps({"exit": str(stop.code), "libraries": "starlette" in sys.modules}))
`;
  const { stdout } = await exec(PYTHON, ["-c", code, path.join(dir, "server.py")],
    { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: logs }, timeout: 30000 });
  const res = JSON.parse(stdout.trim().split("\n").find(l => l.startsWith("RESULT "))!.slice("RESULT ".length));
  assert.equal(res.exit, "facilitator's server needs Python 3.11 or newer and this is 3.10.4. Start it with "
    + "facilitator run, which uses the Python 3.14 in .venv, or run ./install.sh to rebuild .venv.");
  assert.equal(res.libraries, false, "starlette was imported before the refusal");
  const written: any[] = [];
  for (const name of await fs.readdir(logs)) {
    for (const line of (await fs.readFile(path.join(logs, name), "utf8")).split("\n")) if (line) written.push(JSON.parse(line));
  }
  const refused = written.filter(event => event.kind === "startuprefused");
  assert.equal(refused.length, 1, JSON.stringify(written));
  assert.equal(refused[0].reason, "python is older than 3.11");
});

test("the server starts on a 3.14 older than 3.14.10 with one warning line and one log line, and on 3.14.10 without", async () => {
  // as above, the version is set after the standard library loads; anyio, the
  // first of the server's libraries, is blocked, so a version let past the
  // floor ends at the server's missing-libraries line instead of starting
  const code = String.raw`
import contextlib, io, json, runpy, sys
import asyncio, base64, fcntl, gzip, hashlib, logging, logging.handlers, os, re, random
import secrets, shutil, signal, socket, stat, struct, subprocess, tempfile, threading, time, traceback
import urllib.error, urllib.request, urllib.parse, pathlib
sys.version_info = tuple(json.loads(sys.argv[2]))
sys.modules["anyio"] = None
err = io.StringIO()
try:
    with contextlib.redirect_stderr(err):
        runpy.run_path(sys.argv[1], run_name="server_floor_check")
    print("RESULT " + json.dumps({"exit": "it went on", "said": err.getvalue()}))
except SystemExit as stop:
    print("RESULT " + json.dumps({"exit": str(stop.code), "said": err.getvalue()}))
`;
  const MISSING = "facilitator needs the packages in requirements.txt: beside server.py run ./install.sh, "
    + "which builds .venv on Python 3.14 and installs them, then start the board with facilitator run";
  const warned = (v: string) => `facilitator's server is running on Python ${v}, which does not block the compromised `
    + "eMudhra certificates; Python 3.14.10 does. Run ./install.sh to rebuild .venv on it.\n";
  for (const [version, said] of [
    [[3, 14, 0, "final", 0], warned("3.14.0")],
    [[3, 14, 9, "final", 0], warned("3.14.9")],
    [[3, 14, 10, "final", 0], ""],
    [[3, 14, 11, "final", 0], ""],
  ] as [(number | string)[], string][]) {
    const dir = await checkout();
    await fs.copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
    const logs = path.join(dir, "logs");
    const { stdout } = await exec(PYTHON, ["-c", code, path.join(dir, "server.py"), JSON.stringify(version)],
      { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: logs }, timeout: 30000 });
    const res = JSON.parse(stdout.trim().split("\n").find(l => l.startsWith("RESULT "))!.slice("RESULT ".length));
    assert.equal(res.exit, MISSING, `${version.join(".")}: it was not let past the floor`);
    assert.equal(res.said, said, version.join("."));
    const written: any[] = [];
    for (const name of await fs.readdir(logs)) {
      for (const line of (await fs.readFile(path.join(logs, name), "utf8")).split("\n")) if (line) written.push(JSON.parse(line));
    }
    const old = written.filter(event => event.kind === "oldpython");
    assert.deepEqual(old.map(event => [event.level, event.python, event.wants]),
      said ? [["warning", version.slice(0, 3).join("."), "3.14.10"]] : [], JSON.stringify(written));
  }
});

test("the pin is one Python and one uv, named the same in the command and the installer", async () => {
  const cli = await fs.readFile(path.join(ROOT, "facilitator"), "utf8");
  const sh = await fs.readFile(path.join(ROOT, "..", "install.sh"), "utf8");
  assert.match(cli, /^APP_PYTHON = "3\.14\.10"/m);
  assert.match(sh, /^MANAGED_PYTHON='3\.14\.10'/m);
  // and one uv installer, at the same address and fingerprint in both
  for (const name of ["UV_PIN", "UV_INSTALL_SHA256"]) {
    const [, value] = cli.match(new RegExp(`^${name} = "([^"]+)"`, "m"))!;
    assert.match(sh, new RegExp(`^${name}='${value.replace(/\./g, "\\.")}'`, "m"), name);
  }
  const [, major, minor, patch] = cli.match(/^UV_MIN = \((\d+), (\d+), (\d+)\)/m)!;
  assert.match(sh, new RegExp(`^UV_MIN='${major}\\.${minor}\\.${patch}'`, "m"));
  // every environment uv makes is made on the pinned, uv-managed Python: in
  // place by install and update, beside the old one by run and restart
  const made = cli.match(/\[uv, "venv"[^\]]*\]/g);
  assert.deepEqual(made, ['[uv, "venv", "--clear", "--managed-python", "--python", APP_PYTHON, ".venv"]',
    '[uv, "venv", "--relocatable", "--managed-python", "--python", APP_PYTHON, VENV_NEW.name]']);
  // no .python-version: it would change what python3 means here for pyenv users
  await assert.rejects(fs.access(path.join(ROOT, ".python-version")));
  await assert.rejects(fs.access(path.join(ROOT, "..", ".python-version")));
});

test("the command itself still runs on the python3 macOS ships", { skip: !require("node:fs").existsSync("/usr/bin/python3") }, async t => {
  const { stdout: said } = await exec("/usr/bin/python3", ["-c", "import sys; print('%d.%d' % sys.version_info[:2])"]);
  if (said.trim() !== "3.9") return t.skip(`/usr/bin/python3 is ${said.trim()}, not 3.9`);
  const dir = await checkout();
  await fs.copyFile(path.join(ROOT, "shell_integration.py"), path.join(dir, "shell_integration.py"));
  const cli = path.join(dir, "facilitator");
  const run: (args: string[]) => Promise<any> = args => exec("/usr/bin/python3", [cli, ...args], { cwd: dir }).then(ok => ({ code: 0, ...ok }), error => error);
  const nonsense = await run(["nonsense"]);
  assert.equal(nonsense.code, 1);
  assert.match(nonsense.stderr, /facilitator update/);
  for (const [args, usage] of [[["update", "--help"], /usage: facilitator update/], [["uninstall", "--help"], /usage: facilitator uninstall/]] as [string[], RegExp][]) {
    const done = await run(args);
    assert.equal(done.code, 0, `${args.join(" ")}: ${done.stderr}`);
    assert.match(done.stdout, usage);
  }
  const integration = await exec("/usr/bin/python3", [path.join(dir, "shell_integration.py")], { cwd: dir })
    .then(() => null, error => error);
  assert.match(integration.stderr, /usage: shell_integration\.py/);
  // the module that finds a git and a Python that can be run is standard library only
  await fs.copyFile(path.join(ROOT, "mac_tools.py"), path.join(dir, "mac_tools.py"));
  const tools = await exec("/usr/bin/python3", ["-c", "import mac_tools; print(bool(mac_tools.command_python()), mac_tools.dev_tools_present())"], { cwd: dir });
  assert.match(tools.stdout.trim(), /^True (True|False)$/);
});
