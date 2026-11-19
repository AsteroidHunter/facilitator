"""The fixture board's own CLI, for lifecycle cases L2 and L7 (root step 5.1) and a
stop someone asks for.

`ensure` starts the board as `facilitator run` does (app/tests/cli-launch.test.cts)
and prints the new server's pid; `restart` runs `facilitator restart` and `stop` runs
`facilitator stop`, each with the Facilitator app's opening stubbed (the fixture
also writes it to its open log). `restart-old` and
`stop-old` are the same commands as an older CLI runs them, one that knows no app:
the record of a running app is never read. `status` prints the status line.
`restart-swap` and `app-restart` are facilitator restart and facilitator app
restart on a Facilitator Uno fixture whose cloned folder carries the app's source
(fixture.cts, makeUnoFixture with appSource), where a change to the app's code
brings in a new copy: the command's opening of that copy in the background is done
by the engine hook's launch (measure/hook.mjs), with this fixture's environment,
in place of LaunchServices, which would not carry it. The command is the board's
real one, app/facilitator, in the board folder: FACILITATOR_APP_BOARD when the
environment names one, else FACILITATOR_APP_CHECKOUT. The environment is the
fixture's env.json with the server's PATH (root S4), never this process's own;
the swap verbs add the folders of the node and uv the tests run on, which the
Uno build needs.

usage: <board>/data/.venv/bin/python3 cli_board.py ensure|restart|stop|restart-old|stop-old|status|restart-swap|app-restart <fixture env.json>
"""
import importlib.machinery
import importlib.util
import json
import os
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
FIXED_PATH = "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
HOOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "measure", "hook.mjs")


def load_cli(board):
    loader = importlib.machinery.SourceFileLoader("facilitator_cli", os.path.join(board, "app", "facilitator"))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    cli = importlib.util.module_from_spec(spec)
    loader.exec_module(cli)
    return cli


def main(verb, env_file):
    with open(env_file) as f:
        env = json.load(f)
    # the uv and node the tests run on, which a person's shell would have on its PATH;
    # the Uno build needs uv, and the app's build and the hook need node, whose folder
    # goes first so no other node on PATH comes before it
    tools = [os.environ.get("FACILITATOR_TEST_UV"), os.environ.get("FACILITATOR_TEST_NODE")]
    os.environ.clear()
    os.environ.update(env)
    os.environ["PATH"] = env["FACILITATOR_APP_PATH_PREFIX"] + ":" + FIXED_PATH
    if verb in ("restart-swap", "app-restart"):
        for tool in tools:
            if tool:
                os.environ["PATH"] = os.path.dirname(tool) + ":" + os.environ["PATH"]
    board = env.get("FACILITATOR_APP_BOARD") or env["FACILITATOR_APP_CHECKOUT"]
    os.chdir(board)
    cli = load_cli(board)
    if verb == "ensure":
        started = {}
        real_popen = cli.subprocess.Popen

        def popen(argv, **kw):
            child = real_popen(argv, **kw)
            started["pid"] = child.pid
            return child

        cli.subprocess.Popen = popen
        cli.ensure_server(int(env["FACILITATOR_APP_PORT"]), False)
        return started
    opened = []
    cli.open_desktop_app = lambda bundle, dry, background=False: opened.append("desktop-app")
    if verb in ("restart-swap", "app-restart"):
        def launch(bundle, dry, background=False):
            opened.append({"bundle": str(bundle), "background": background})
            if dry or not background:
                return
            got = subprocess.run([shutil.which("node"), HOOK, "launch", "--bundle", str(bundle), "--env-file",
                                  env_file, "--profile", env["FACILITATOR_APP_PROFILE"]],
                                 capture_output=True, text=True, check=False)
            opened[-1]["hook"] = (got.stdout or got.stderr).strip()[-300:]
        cli.open_desktop_app = launch
        code = None
        try:
            if verb == "restart-swap":
                cli.cmd_restart(["restart"])
            else:
                cli.cmd_app(["app", "restart"])
        except SystemExit as stop:
            code = stop.code if isinstance(stop.code, (int, type(None))) else str(stop.code)
        return {"opened": opened, "exit": code}
    if verb.endswith("-old"):
        cli.desktop_app = lambda: {"installed": False, "running": False, "bundle": None, "app_pid": None,
                                   "guard_pid": None}
    if verb in ("restart", "restart-old"):
        cli.cmd_restart(["restart"])
        return {"opened": opened}
    if verb in ("stop", "stop-old"):
        cli.cmd_stop(["stop"])
        return {"stopped": True}
    if verb == "status":
        import io
        import contextlib
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            cli.cmd_status()
        return {"status": said.getvalue().strip()}
    raise SystemExit("unknown verb: " + verb)


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1], sys.argv[2])), flush=True)
