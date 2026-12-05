"""Facilitator Uno's board as the command sees it (app/facilitator): restart,
app install, app restart, update, uninstall and cleanup on a Uno board, the
names the command takes there, and the board's own Python left alone.

Everything happens in one temporary folder whose path has a space in it. A
scratch HOME holds Library/Application Support with Uno's folder and its board
laid out as _uno-program and the move leave it: this checkout's command and
Python modules, program.json, uno.json naming the stand-in cloned folder, and
data/ with cards, a record naming node and npm and a .venv made as the app
makes one. The stand-in cloned folder's facilitator writes down that it ran
and, when asked, fails with W3; its desktop/electron holds node_modules, .cache
and out. A scratch Applications folder holds a stand-in Facilitator Uno.app
built from older code. node and npm are recording stand-ins named by absolute
path in the board's record: node answers source.mjs with newer fingerprints
and does to the stand-in bundle what build.mjs stage and switch do, npm writes
down what it was asked. Failing stand-ins for claude, codex, node, npm and npx
come first on PATH, with an open that writes down what it was asked, and the
test checks they catch a call; none of the real ones ever runs. The command
runs in a child process from the board's own copy, with the scratch
Applications folder as /Applications, no Tailscale, and stand-ins that write
down that they ran in place of starting a server, waiting on a running app or
closing one. One test leaves /Applications as it is and checks that it is only
named to the recording npm. Nothing outside the temporary folder is read or
written.

  update     W5, exactly, and nothing changed anywhere
  restart    the cloned folder's _uno-program first, on its own; W3 from it,
             or for a cloned folder with no command, and the restart goes on;
             the Uno build from the cloned folder, staged and switched by
             kind, then the board started once the old bundle is gone; with
             the app running it is closed, the new copy switched in and
             opened, and the board restarts through it; --dry-run runs nothing
  app        install runs build:uno with --install /Applications from the
             cloned folder and records Facilitator Uno.app with the recorded
             tools, with no .venv asked for; app restart builds, stages,
             switches and opens; never build:test (the owner build is gone)
  uninstall  the cloned folder is byte for byte as it was; the Uno app built
             for the board goes; the data stays; its lines name Facilitator
             Uno, and on a release board the Facilitator app as before
  cleanup    refused on a Uno board, and nothing changed
  names      on a Uno board the app's project, folder, bundle, Library folder
             and help are Uno's; on a release board and in a cloned folder
             they are as they were; an app in /Applications named Facilitator
             is not Uno's
  python     lift_env leaves a .venv made from the app's own Python alone

    python3 -B -m unittest tests/test_uno_command.py
"""

import contextlib
import hashlib
import importlib.machinery
import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
TOP = APP.parent
sys.path.insert(0, str(APP))
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP / "agent_operator"))
import scratch_board  # noqa: E402
import uno  # noqa: E402

# the specified words (W3, W5), exactly
W3 = "Facilitator Uno: the program was not copied ({}). facilitator restart tries again."
W5 = "This is Facilitator Uno: its program comes from {} after each merge, so there is nothing to update."
STAND_INS = ("claude", "codex", "node", "npm", "npx")
# the Python the app carries, which it makes the board's .venv from
PYTHON_BUILD = re.search(r'PYTHON_BUILD = "([0-9.]+)"',
                         (TOP / "desktop" / "electron" / "ts" / "scripts" / "python.mts").read_text()).group(1)

# the board's command, loaded from the board's own copy as the command link would
# run it, with the scratch Applications folder as /Applications (unless
# UNO_TEST_KEEP_APPS), no Tailscale, and stand-ins that write down that they ran
# in place of starting a server, waiting for a new copy of the app and, with
# UNO_TEST_RUNNING, of a running app's closing and the restart through it
DRIVER = r"""
import importlib.machinery, importlib.util, json, os, sys
from pathlib import Path
board, *argv = sys.argv[1:]
loader = importlib.machinery.SourceFileLoader("facilitator_cli", str(Path(board) / "app" / "facilitator"))
cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
loader.exec_module(cli)
def wrote(*words):
    with open(os.environ["UNO_TEST_LOG"], "a") as log:
        log.write(json.dumps(["driver", *words]) + "\n")
if not os.environ.get("UNO_TEST_KEEP_APPS"):
    cli.SYSTEM_APPS = cli.USER_APPS = Path(os.environ["UNO_TEST_APPS"])
cli.find_tailscale = lambda: None
cli.server_process = lambda port: (None, None)
cli.board_elsewhere = lambda port: None
cli.port_free = lambda port: True
def start(port, wait=None):
    wrote("start")
    return 4321, None
cli.start_and_confirm = start
def wait(old_pid, port):
    wrote("wait", old_pid)
    return {"installed": True, "running": True, "bundle": os.environ["UNO_TEST_BUNDLE"],
            "app_pid": 5555, "guard_pid": 5556}
cli.wait_for_new_copy = wait
running = json.loads(os.environ.get("UNO_TEST_RUNNING") or "null")
if running:
    cli.desktop_app = lambda: dict(running)
    def close(app):
        wrote("close", app["app_pid"])
        return True
    cli.close_for_new_copy = close
    def through(app, port, dry):
        wrote("restart through the app", app["app_pid"])
    cli.restart_through_app = through
sys.argv = ["facilitator", *argv]
cli.main()
"""

# the stand-in cloned folder's own command: it writes down that it ran, and where
CLONED_COMMAND = """import json, os, sys
with open(os.environ["UNO_TEST_LOG"], "a") as log:
    log.write(json.dumps(["cloned folder", *sys.argv[1:], os.getcwd()]) + "\\n")
if os.environ.get("UNO_TEST_W3"):
    sys.stderr.write("Facilitator Uno: the program was not copied (node was not found). "
                     "facilitator restart tries again.\\n")
    sys.exit(1)
"""

# the recording node: source.mjs answers with newer fingerprints than the
# installed copy's; build.mjs stage puts a newer copy beside the installed one and
# switch puts it in its place, the old one gone, as build.mjs does
NODE = """import json, os, shutil, sys
from pathlib import Path
args = sys.argv[1:]
with open(os.environ["UNO_TEST_LOG"], "a") as log:
    log.write(json.dumps(["node", *args]) + "\\n")
script = Path(args[0]).name if args else ""
if script == "source.mjs":
    print(json.dumps({"source": "newer source", "packages": "packages"}))
elif script == "build.mjs" and args[1] == "stage":
    staged = Path(args[2]) / ".Facilitator Uno.app.new"
    (staged / "Contents" / "MacOS").mkdir(parents=True)
    (staged / "Contents" / "Resources").mkdir(parents=True)
    (staged / "Contents" / "Resources" / "facilitator-app.json").write_text(
        json.dumps({"layout": "uno", "source": "newer source", "packages": "packages"}))
elif script == "build.mjs" and args[1] == "switch":
    target = Path(args[2]) / "Facilitator Uno.app"
    shutil.rmtree(target)
    os.rename(Path(args[2]) / ".Facilitator Uno.app.new", target)
else:
    sys.exit(98)
"""

# the recording npm, and open, which write down what they were asked
RECORDER = """import json, os, sys
with open(os.environ["UNO_TEST_LOG"], "a") as log:
    log.write(json.dumps([os.path.basename(sys.argv[0]), *sys.argv[1:]]) + "\\n")
"""


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def tree(root):
    """{relative path: (kind, sha256 or link text, mode)} of everything under root."""
    found = {}
    if not os.path.lexists(root):
        return found
    for here, folders, files in os.walk(root):
        for name in folders + files:
            path = Path(here) / name
            rel = str(path.relative_to(root))
            if path.is_symlink():
                found[rel] = ("link", os.readlink(path), None)
            elif path.is_dir():
                found[rel] = ("dir", None, path.lstat().st_mode)
            else:
                found[rel] = ("file", sha256(path), path.lstat().st_mode)
    return found


def script(path, text):
    path.write_text("#!%s\n%s" % (sys.executable, text))
    path.chmod(0o755)
    return path


def load_command(folder, home):
    """The command of a folder, loaded as a module as the board guard loads it,
    with HOME the scratch one while it loads."""
    loader = importlib.machinery.SourceFileLoader("uno_command_%d" % id(folder), str(Path(folder) / "app" / "facilitator"))
    module = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
    path, bytecode = list(sys.path), sys.dont_write_bytecode
    try:
        with mock.patch.dict(os.environ, {"HOME": str(home)}):
            loader.exec_module(module)
    finally:
        sys.path[:] = path
        sys.dont_write_bytecode = bytecode
    return module


class Fixture:
    def __init__(self):
        self.root = Path(os.path.realpath(tempfile.mkdtemp(prefix="facilitator uno command ")))
        self.home = self.root / "Home"
        (self.home / "Library" / "Application Support").mkdir(parents=True)
        self.tmp = self.root / "tmp"
        self.tmp.mkdir()
        self.log = self.root / "calls.log"
        self.caught = self.root / "stand-in calls.log"
        self.apps = self.root / "Applications"
        self.bundle = self.apps / "Facilitator Uno.app"
        self.port = scratch_board.free_pair()
        self.make_tools()
        self.make_checkout()
        self.make_bundle()
        self.board = uno.board(self.home)
        self.make_board(self.board)
        self.env = {"PATH": "%s:/usr/bin:/bin" % self.on_path, "HOME": str(self.home), "TMPDIR": str(self.tmp),
                    "LANG": "en_US.UTF-8", "UNO_TEST_LOG": str(self.log), "UNO_TEST_APPS": str(self.apps),
                    "UNO_TEST_BUNDLE": str(self.bundle), "FACILITATOR_NODE_PIN": str(self.pin)}

    def clean(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def make_tools(self):
        # first on PATH: the five that must never run, which fail and write down that
        # they were asked, and open, which writes down what it was asked
        self.on_path = self.root / "stand-ins"
        self.on_path.mkdir()
        for name in STAND_INS:
            (self.on_path / name).write_text('#!/bin/sh\necho "$0 $*" >> "%s"\nexit 97\n' % self.caught)
            (self.on_path / name).chmod(0o755)
        script(self.on_path / "open", RECORDER)
        # named by absolute path in the board's record, as an install from before the
        # pinned Node recorded the Homebrew ones: they must never run, and the record
        # is rewritten to name the pinned ones
        self.tools = self.root / "recorded tools"
        self.tools.mkdir()
        for name in ("node", "npm"):
            (self.tools / name).write_text('#!/bin/sh\necho "$0 $*" >> "%s"\nexit 97\n' % self.caught)
            (self.tools / name).chmod(0o755)
        self.old_node, self.old_npm = self.tools / "node", self.tools / "npm"

    def make_checkout(self):
        self.checkout = self.root / "Projects" / "facilitator clone"
        electron = self.checkout / "desktop" / "electron"
        (electron / "scripts").mkdir(parents=True)
        (electron / "package.json").write_text('{"name": "facilitator-electron"}\n')
        (electron / "scripts" / "source.mjs").write_text("// stand-in\n")
        (electron / "scripts" / "build.mjs").write_text("// stand-in\n")
        for name in ("node_modules", ".cache", "out"):
            (electron / name / "inside").mkdir(parents=True)
            (electron / name / "inside" / "kept.txt").write_text(name + "\n")
        (self.checkout / "facilitator").write_text(CLONED_COMMAND)
        (self.checkout / "data").mkdir(mode=0o700)
        (self.checkout / "data" / "state.json").write_text('{"boxes": [{"id": "m1", "title": "frozen"}]}')

    def make_bundle(self, where=None, source="older source"):
        bundle = Path(where or self.bundle)
        (bundle / "Contents" / "MacOS").mkdir(parents=True)
        (bundle / "Contents" / "MacOS" / "Facilitator Uno").write_text("the older copy\n")
        (bundle / "Contents" / "Resources").mkdir(parents=True)
        (bundle / "Contents" / "Resources" / "facilitator-app.json").write_text(
            json.dumps({"layout": "uno", "source": source, "packages": "packages"}))
        return bundle

    def make_board(self, board, record=True):
        """A board folder as the app lays it out: the program (this checkout's
        command and Python modules), program.json, and data/ as the move leaves it,
        with a .venv made as the app makes one; uno.json naming the cloned folder
        when record is set."""
        (board / "app").mkdir(parents=True)
        for path in APP.glob("*.py"):
            shutil.copy2(path, board / "app" / path.name)
        shutil.copy2(APP / "facilitator", board / "app" / "facilitator")
        shutil.copy2(TOP / "facilitator-command", board / "facilitator-command")
        shutil.copy2(TOP / "facilitator", board / "facilitator")
        (board / "program.json").write_text(json.dumps({"layout": "app", "version": "0.4.102", "files": {}}))
        if record:
            uno.write_record(board, self.checkout)
        (board / ".agents" / "skills" / "facilitator").mkdir(parents=True)
        (board / ".agents" / "skills" / "facilitator" / "SKILL.md").write_text("---\nname: facilitator\n---\n")
        data = board / "data"
        data.mkdir(mode=0o700)
        (data / "state.json").write_text('{"boxes": [{"id": "m1", "title": "the board\'s card"}]}')
        (data / "run.config.json").write_text(json.dumps({"port": self.port}))
        (data / "desktop-app.json").write_text(json.dumps({"engine": "electron", "bundle": str(self.bundle),
                                                           "node": str(self.old_node), "npm": str(self.old_npm)}))
        self.make_pinned(board)
        venv = data / ".venv"
        (venv / "bin").mkdir(parents=True)
        (venv / "bin" / "python3").symlink_to(sys.executable)
        python = board.parent / "python" / "bin"
        (venv / "pyvenv.cfg").write_text(f"home = {python}\ninclude-system-site-packages = true\n"
                                         f"version = {PYTHON_BUILD}\nexecutable = {python / 'python3.14'}\n"
                                         f"command = {python / 'python3'} -m venv --without-pip "
                                         f"--system-site-packages {venv}\n")

    def make_pinned(self, board):
        """The pinned Node as install_node leaves it in the board's data/build-node, its
        node and npm the recording stand-ins, with a pin file of this test's own."""
        import fetch
        shutil.copytree(APP / "agent_operator", board / "app" / "agent_operator",
                        ignore=shutil.ignore_patterns("__pycache__"))
        machine = "%s-%s" % fetch.this_machine()
        version = fetch.node_pin()[0]
        wanted = "ab" * 32
        self.pin = self.root / "pin.json"
        self.pin.write_text(json.dumps({"version": version, "sha256": {machine: wanted}}))
        folder = board / "data" / "build-node" / version / "node" / ("v" + version)
        (folder / "bin").mkdir(parents=True)
        self.node = script(folder / "bin" / "node", NODE)
        self.npm = script(folder / "bin" / "npm", RECORDER)
        (folder / fetch.NODE_STAMP).write_text(wanted + "\n")

    def run(self, *args, env=None):
        argv = [sys.executable, "-I", "-B", "-c", DRIVER, str(self.board), *args]
        return subprocess.run(argv, capture_output=True, text=True, env={**self.env, **(env or {})},
                              cwd=str(self.root), stdin=subprocess.DEVNULL, timeout=120)

    def calls(self):
        if not self.log.exists():
            return []
        return [json.loads(line) for line in self.log.read_text().splitlines()]

    def outside(self):
        """What the commands here must never change: the cloned folder."""
        return tree(self.checkout)


class UnoCommand(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.clean)
        # the stand-ins first on PATH catch a call
        caught = subprocess.run(["node", "--version"], env=self.f.env, capture_output=True, text=True)
        self.assertEqual(caught.returncode, 97)
        self.assertTrue(self.f.caught.read_text().startswith(str(self.f.on_path / "node") + " "))
        self.f.caught.unlink()
        self.addCleanup(self.no_stand_in_ran)

    def no_stand_in_ran(self):
        self.assertFalse(self.f.caught.exists(), self.f.caught.read_text() if self.f.caught.exists() else "")

    def npm_runs(self):
        return [call[1:] for call in self.f.calls() if call[0] == "npm"]

    # ---- update -----------------------------------------------------------

    def test_update_says_w5_and_changes_nothing(self):
        f = self.f
        before = (tree(f.board), f.outside(), tree(f.apps))
        done = f.run("update")
        self.assertEqual((done.returncode, done.stdout, done.stderr), (0, W5.format(f.checkout) + "\n", ""))
        self.assertEqual((tree(f.board), f.outside(), tree(f.apps)), before)
        self.assertEqual(f.calls(), [])

    # ---- restart ----------------------------------------------------------

    def test_restart_copies_the_program_first_goes_on_after_w3_and_starts_the_board_after_the_switch(self):
        f = self.f
        before = f.outside()
        done = f.run("restart", env={"UNO_TEST_W3": "1"})
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(done.stderr, W3.format("node was not found") + "\n")
        project = str(f.checkout / "desktop" / "electron")
        build = str(f.checkout / "desktop" / "electron" / "scripts" / "build.mjs")
        self.assertEqual(f.calls(), [
            ["cloned folder", "_uno-program", str(f.checkout)],
            ["node", str(f.checkout / "desktop" / "electron" / "scripts" / "source.mjs")],
            ["npm", "--prefix", project, "run", "build:uno"],
            ["node", build, "stage", str(f.apps), "--kind", "uno"],
            ["node", build, "switch", str(f.apps), "--kind", "uno"],
            ["driver", "start"],
            ["open", "-a", str(f.bundle)],
        ])
        self.assertIn("app: Facilitator Uno rebuilt; the next time it opens, it is the new copy.", done.stdout)
        self.assertIn("Board started.", done.stdout)
        # the copy in /Applications is the new one; nothing of the old one is left anywhere
        baked = json.loads((f.bundle / "Contents" / "Resources" / "facilitator-app.json").read_text())
        self.assertEqual(baked["source"], "newer source")
        self.assertFalse((f.bundle / "Contents" / "MacOS" / "Facilitator Uno").exists())
        self.assertEqual(sorted(os.listdir(f.apps)), ["Facilitator Uno.app"])
        self.assertEqual(f.outside(), before)

    def test_restart_with_the_app_running_switches_it_then_restarts_the_board_through_the_new_copy(self):
        f = self.f
        running = {"installed": True, "running": True, "bundle": str(f.bundle), "app_pid": 4242, "guard_pid": 4243}
        done = f.run("restart", env={"UNO_TEST_RUNNING": json.dumps(running)})
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(done.stderr, "")
        build = str(f.checkout / "desktop" / "electron" / "scripts" / "build.mjs")
        self.assertEqual(f.calls(), [
            ["cloned folder", "_uno-program", str(f.checkout)],
            ["node", str(f.checkout / "desktop" / "electron" / "scripts" / "source.mjs")],
            ["npm", "--prefix", str(f.checkout / "desktop" / "electron"), "run", "build:uno"],
            ["node", build, "stage", str(f.apps), "--kind", "uno"],
            ["driver", "close", 4242],
            ["node", build, "switch", str(f.apps), "--kind", "uno"],
            ["open", "-g", "-a", str(f.bundle)],
            ["driver", "wait", 4242],
            ["driver", "restart through the app", 5555],
        ])
        # closing the app could end whatever started this command, so it carries on in the
        # background first, and says where its lines are kept
        said = done.stdout.splitlines()
        self.assertEqual(said[1], "app: closing Facilitator Uno could end whatever started this command, so it "
                         "carries on in the background; its lines go on here and in "
                         + str(next((f.board / "data" / "logs").glob("restart-*.log"))) + ".")
        self.assertEqual(said[:1] + said[2:], [
            "app: Facilitator Uno's code changed since it was built; building the new copy.",
            "app: closing Facilitator Uno; the board keeps running.",
            "app: Facilitator Uno rebuilt and opened again; it took the running board over.",
        ])

    def test_a_cloned_folder_with_no_command_gives_w3_and_the_restart_goes_on(self):
        f = self.f
        (f.checkout / "facilitator").unlink()
        (f.board / "data" / "desktop-app.json").unlink()      # no app: the board alone restarts
        done = f.run("restart")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(done.stderr, W3.format(f"{f.checkout / 'facilitator'} is not there") + "\n")
        self.assertEqual(f.calls(), [["driver", "start"]])

    def test_a_dry_run_runs_nothing(self):
        f = self.f
        before = (tree(f.board), f.outside(), tree(f.apps))
        done = f.run("restart", "--dry-run")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(done.stdout.splitlines()[0], f"program: would copy the program in from {f.checkout} if it changed")
        self.assertIn("app: Facilitator Uno's code changed since it was built; would build it again", done.stdout)
        self.assertEqual([call[0] for call in f.calls()], ["node"])    # source.mjs, read only
        self.assertEqual((tree(f.board), f.outside(), tree(f.apps)), before)

    # ---- app install and app restart --------------------------------------

    def test_app_install_builds_uno_from_the_cloned_folder_into_applications(self):
        f = self.f
        shutil.rmtree(f.board / "data" / ".venv")     # the app makes it, as a downloaded app does
        before = f.outside()
        done = f.run("app", "install", env={"UNO_TEST_KEEP_APPS": "1"})
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        project = str(f.checkout / "desktop" / "electron")
        self.assertEqual(self.npm_runs(), [
            ["--prefix", project, "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
            ["--prefix", project, "run", "fetch-electron"],
            ["--prefix", project, "run", "build:uno", "--", "--install", "/Applications"],
        ])
        self.assertEqual([call[0] for call in f.calls()], ["npm"] * 3)
        record = json.loads((f.board / "data" / "desktop-app.json").read_text())
        self.assertEqual(record, {"engine": "electron", "bundle": "/Applications/Facilitator Uno.app",
                                  "node": str(f.node), "npm": str(f.npm)})
        self.assertNotIn(str(f.tools), json.dumps(record))
        self.assertIn("Facilitator Uno is in /Applications.", done.stdout)
        self.assertNotIn("build:test", done.stdout + done.stderr)
        self.assertEqual(f.outside(), before)

    def test_app_restart_builds_stages_switches_and_opens_the_new_copy(self):
        f = self.f
        done = f.run("app", "restart")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        build = str(f.checkout / "desktop" / "electron" / "scripts" / "build.mjs")
        self.assertEqual(f.calls(), [
            ["node", str(f.checkout / "desktop" / "electron" / "scripts" / "source.mjs")],
            ["npm", "--prefix", str(f.checkout / "desktop" / "electron"), "run", "build:uno"],
            ["node", build, "stage", str(f.apps), "--kind", "uno"],
            ["node", build, "switch", str(f.apps), "--kind", "uno"],
            ["open", "-g", "-a", str(f.bundle)],
            ["driver", "wait", None],
        ])
        self.assertEqual(done.stdout.splitlines()[-1],
                         "app: Facilitator Uno rebuilt and opened again; it took the running board over.")
        # with no app installed it says so, by name
        (f.board / "data" / "desktop-app.json").unlink()
        missing = f.run("app", "restart")
        self.assertEqual(missing.returncode, 1)
        self.assertEqual(missing.stderr.strip(),
                         "Facilitator Uno is not installed for this folder; run facilitator app install first.")

    # ---- uninstall and cleanup --------------------------------------------

    def test_uninstall_never_touches_the_cloned_folder(self):
        f = self.f
        before = f.outside()
        done = f.run("uninstall", "--keep-data")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(f.outside(), before)
        for name in ("node_modules", ".cache", "out"):
            self.assertTrue((f.checkout / "desktop" / "electron" / name / "inside" / "kept.txt").is_file(), name)
        self.assertNotIn("desktop/electron", done.stdout)
        # the Uno app built for this board goes, as an app built for a checkout does, named
        # as Facilitator Uno; the data stays
        self.assertIn("✓ Removed the Facilitator Uno app's record.\n", done.stdout)
        self.assertIn(f"✓ Removed the Facilitator Uno app at {f.bundle}.\n"
                      "If Facilitator Uno is still listed in System Settings > General > Login Items, "
                      "remove it there.\n", done.stdout)
        self.assertNotIn("Facilitator app", done.stdout)
        self.assertFalse(f.bundle.exists())
        self.assertFalse((f.board / "data" / "desktop-app.json").exists())
        self.assertTrue((f.board / "data" / "state.json").is_file())
        self.assertTrue(done.stdout.rstrip().endswith("This folder was left in place."), done.stdout)

    def test_uninstall_names_facilitator_uno_on_a_uno_board_and_the_facilitator_app_elsewhere(self):
        f = self.f
        release = f.home / "Library" / "Application Support" / "Facilitator" / "board"
        f.make_board(release, record=False)
        for folder, name, baked in ((f.board, "Facilitator Uno", {"layout": "uno"}),
                                    (release, "Facilitator", {"checkout": str(release)})):
            cli = load_command(folder, f.home)
            bundle = f.root / "Built" / (name + ".app")
            for built_here in (True, False):
                f.make_bundle(bundle)
                (bundle / "Contents" / "Resources" / "facilitator-app.json").write_text(
                    json.dumps(baked if built_here else {"layout": "app"}))
                said = io.StringIO()
                with contextlib.redirect_stdout(said):
                    cli.remove_desktop_app({"bundle": str(bundle)})
                if built_here:
                    # the record and the app built for this board go, the Login Items line after them
                    self.assertEqual(said.getvalue().splitlines(), [
                        f"✓ Removed the {name} app's record.",
                        f"✓ Removed the {name} app at {bundle}.",
                        f"If {name} is still listed in System Settings > General > Login Items, remove it there.",
                    ], folder)
                    self.assertFalse(bundle.exists())
                else:
                    # an app built for another board is kept, and said so
                    self.assertEqual(said.getvalue().splitlines(), [
                        f"⊘ Kept the {name} app at {bundle}: it was built for another checkout.",
                    ], folder)
                    self.assertTrue(bundle.is_dir())
                    shutil.rmtree(bundle)

    def test_cleanup_is_refused_on_a_uno_board(self):
        f = self.f
        before = (tree(f.home), f.outside(), tree(f.apps))
        done = f.run("cleanup", "--delete-data")
        self.assertEqual(done.returncode, 1)
        self.assertEqual(done.stderr.strip(), "⚠ cleanup is only for the downloaded Facilitator app. Here, run facilitator uninstall.")
        self.assertEqual((tree(f.home), f.outside(), tree(f.apps)), before)

    # ---- names --------------------------------------------------------------

    def test_names_on_a_uno_board_a_release_board_and_a_cloned_folder(self):
        f = self.f
        cli = load_command(f.board, f.home)
        self.assertEqual(cli.UNO_CHECKOUT, f.checkout)
        self.assertEqual(cli.APP_PROJECT, f.checkout / "desktop" / "electron")
        self.assertEqual(cli.SYSTEM_APPS, Path("/Applications"))
        self.assertEqual((cli.APP_TITLE, cli.APP_BUNDLE), ("Facilitator Uno", "Facilitator Uno.app"))
        self.assertEqual(cli.APP_PROFILE, f.home / "Library" / "Application Support" / "Facilitator Uno")
        self.assertEqual(cli.APP_HELP, cli.UNO_APP_HELP)
        self.assertIsNone(cli.app_library())
        # an app in /Applications named Facilitator is not Uno's, and leaves Uno's folder alone
        with mock.patch.object(cli, "SYSTEM_APPS", f.root / "Other Applications"), \
                mock.patch.object(cli, "USER_APPS", f.root / "Other Applications"):
            f.make_bundle(f.root / "Other Applications" / "Facilitator.app")
            self.assertFalse(cli.app_left_in_place(None))
            f.make_bundle(f.root / "Other Applications" / "Facilitator Uno.app")
            self.assertTrue(cli.app_left_in_place(None))
        # a release board, and a cloned folder, keep what they had
        release = f.home / "Library" / "Application Support" / "Facilitator" / "board"
        f.make_board(release, record=False)
        clone = f.root / "Projects" / "a clone"
        (clone / "app").mkdir(parents=True)
        shutil.copy2(APP / "facilitator", clone / "app" / "facilitator")
        shutil.copy2(APP / "uno.py", clone / "app" / "uno.py")
        for folder in (release, clone):
            other = load_command(folder, f.home)
            self.assertIsNone(other.UNO_CHECKOUT, folder)
            self.assertEqual(other.APP_PROJECT, folder / "desktop" / "electron")
            self.assertEqual(other.USER_APPS, f.home / "Applications")
            self.assertEqual((other.APP_TITLE, other.APP_BUNDLE), ("Facilitator", "Facilitator.app"))
            self.assertEqual(other.APP_PROFILE, f.home / "Library" / "Application Support" / "Facilitator")
            self.assertTrue(other.APP_HELP.startswith("usage: facilitator app install"))
            # in a developer's folder it does nothing, and nothing is said of building or of ~/Applications as the build's folder
            self.assertIn("it does nothing: it\nprints nothing, builds nothing and changes nothing", other.APP_HELP)
            self.assertNotIn("build:owner", other.APP_HELP)
            self.assertNotIn("puts it in ~/Applications as before", other.APP_HELP)
        self.assertEqual(load_command(release, f.home).app_library(), release.parent)
        # a board whose uno.json names no folder is no Uno board
        (f.board / uno.RECORD).write_text('{"version": 1}\n')
        self.assertIsNone(load_command(f.board, f.home).UNO_CHECKOUT)

    def test_the_command_loads_uno_py_without_writing_bytecode(self):
        f = self.f
        bytecode = f.root / "bytecode"
        probe = ("import importlib.machinery, importlib.util, sys\n"
                 "loader = importlib.machinery.SourceFileLoader('cli', sys.argv[1])\n"
                 "cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))\n"
                 "loader.exec_module(cli)\n"
                 "print(cli.UNO_CHECKOUT)\n")
        done = subprocess.run([sys.executable, "-c", probe, str(f.board / "app" / "facilitator")], capture_output=True,
                              text=True, env={**f.env, "PYTHONPYCACHEPREFIX": str(bytecode)}, timeout=60)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, str(f.checkout)), done.stderr)
        self.assertEqual(list(bytecode.rglob("uno.*")) if bytecode.exists() else [], [])

    # ---- the board's Python -------------------------------------------------

    def test_lift_env_leaves_a_venv_made_from_the_apps_python_alone(self):
        f = self.f
        cli = load_command(f.board, f.home)
        # the app's Python is one the command keeps a .venv on
        self.assertTrue(cli.env_python_kept(PYTHON_BUILD), (PYTHON_BUILD, cli.APP_PYTHON))
        self.assertEqual(cli.env_python(), PYTHON_BUILD)
        said = io.StringIO()
        with mock.patch.object(cli, "build_beside", side_effect=AssertionError("lift_env rebuilt the .venv")), \
                mock.patch.object(cli, "board_on_env", return_value=None), contextlib.redirect_stdout(said):
            cli.lift_env(False, stop=True)
            cli.lift_env(True, stop=True)
        self.assertEqual(said.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
