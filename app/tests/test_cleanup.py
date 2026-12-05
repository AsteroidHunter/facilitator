"""`facilitator cleanup`: what dragging the downloaded app to the Trash leaves
behind, taken away with uninstall's own questions and functions.

Everything happens in one scratch folder (FACILITATOR_TEST_SCRATCH names where
it is made, else the system's temporary folder), with HOME inside it and every
path having a space. Before each run the test checks that HOME and every folder
the command could reach are inside that scratch folder. The fixture is a
downloaded app's Library folder at HOME/Library/Application Support/Facilitator:
the board folder with the program copy (this checkout's own CLI and Python
modules, a stand-in operator that writes down what it was asked) and its data
(cards, attachments, a phone sign-in, settings, an agent key, our copies of the
agents, a stand-in .venv), the Python copy beside it with its list, and the
app's own files; the command link, both skill links and their record, a
.zshrc holding the PATH block and a .bashrc holding an edited one, and Claude
Code's settings with Facilitator's status line and its record. Beside it are a
Facilitator Uno Library folder and a cloned folder, which must never change.
/Applications is a folder in the scratch folder too, and Tailscale is never
asked anything. The command runs in a child process, with a terminal (a pty)
when a test answers its questions.

  refuse    a downloaded app in /Applications, in ~/Applications or where this
            board's record says, and a board answering on its port, each
            change nothing; an app in the Trash, or one built from a cloned
            folder, does not count
  keep      Enter keeps data/ and the app's own files (its page storage holds
            unsent drafts) byte for byte and takes the rest away; no terminal
            keeps it; a no and then anything but yes keeps it
  delete    a no and then a yes, or --delete-data and a yes, takes the data
            and the whole Library folder, but the app's own files while a
            Facilitator app is still installed (one in the Trash is not)
  links     a command link or skill links into another folder, someone else's
            status line and a wrapped one given back are as uninstall leaves
            them, byte for byte
  last      the Python copy goes after everything else
  here      a cloned folder, or a board folder anywhere but the app's own
            Library folder, is refused with one line and nothing changes
  again     a kept board loses the app's setup mark, so an app downloaded
            again sets up the command and the links again; a removal that
            fails after data/.venv is gone names a line that runs cleanup
            again on the Python copy, with no python3 on PATH
  updates   the update Squirrel.Mac downloaded for the app's ID goes, and
            Facilitator Uno's own folder stays

    python3 -m unittest tests/test_cleanup.py
"""

import hashlib
import http.server
import json
import os
import pty
import re
import shlex
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))
import shell_integration  # noqa: E402

CARDS = [{"id": "m1", "title": "first"}, {"id": "m2", "title": "second"}]
# the release build's app ID (desktop/electron/ts/scripts/kinds.mts) and Squirrel.Mac's
# folder for it, and Facilitator Uno's
RELEASE_ID = "com.theonetrueakash.facilitator"
UPDATES = RELEASE_ID + ".ShipIt"
UNO_UPDATES = RELEASE_ID + ".uno.ShipIt"
SETUP_MARK = ".facilitator-app-setup.json"
BLOCK = shell_integration.block(b"\n")
SCRATCH = os.environ.get("FACILITATOR_TEST_SCRATCH") or None
# the two questions, as uninstall asks them
KEEP_Q = "Keep your board's data (cards, attachments, settings, logs, phone sign-in and backups)? [Y/n] "
SURE_Q = "Are you sure? Your cards, attachments, settings, logs, phone sign-in and backups will be deleted for good. [y/N] "

# runs the CLI copied into the fixture's board folder, from where it finds its
# folder, as the command link would: /Applications is the fixture's, and no
# Tailscale is looked for. With FAKE_BRIDGE a phone link is set up and taking it
# off is a stand-in that writes down how it was asked, and whether the program was
# still there ("off"), or fails as a stopped Tailscale would ("fails")
LOAD = r"""
import importlib.machinery, importlib.util, json, os, sys
from pathlib import Path
board, apps, *argv = sys.argv[1:]
loader = importlib.machinery.SourceFileLoader("facilitator_cli", str(Path(board) / "app" / "facilitator"))
cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
loader.exec_module(cli)
"""
DRIVER = LOAD + r"""
cli.SYSTEM_APPS = Path(apps)
cli.find_tailscale = lambda: None
bridge = os.environ.get("FAKE_BRIDGE")
if bridge:
    cli.find_tailscale = lambda: "/fake/tailscale"
    cli.bridge_set_up = lambda: True
    def switch(requested, dry, port, quiet=False, wait=None):
        if bridge == "fails":
            raise SystemExit("tailscale: the daemon is not running")
        with open(os.environ["BRIDGE_LOG"], "a") as log:
            log.write(json.dumps([requested, dry, port, quiet, (cli.HERE / "facilitator").exists()]) + "\n")
    cli.switch_bridge = switch
# FAKE_PROCESS: one made-up process, {pid, started, exe}, as the process table would
# show it; every other pid is read as it really is
fake = json.loads(os.environ.get("FAKE_PROCESS") or "null")
if fake:
    real_started, real_argv = cli.process_started, cli.process_argv
    cli.process_started = lambda pid: tuple(fake["started"]) if pid == fake["pid"] else real_started(pid)
    cli.process_argv = lambda pid: (fake["exe"], [fake["exe"]]) if pid == fake["pid"] else real_argv(pid)
sys.argv = ["facilitator", *argv]
cli.main()
"""

# the operator's stand-in: it writes down each word it is given and says it worked
OPERATOR = """import os, sys
with open(os.environ["OPERATOR_LOG"], "a") as log:
    log.write(sys.argv[-1] + "\\n")
"""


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
                found[rel] = ("dir", None, None)
            else:
                found[rel] = ("file", hashlib.sha256(path.read_bytes()).hexdigest(), path.stat().st_mode)
    return found


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def app_bundle(where, layout="app"):
    """A stand-in Facilitator.app whose baked file has the downloaded app's
    layout, or a checkout's."""
    resources = Path(where) / "Contents" / "Resources"
    (Path(where) / "Contents" / "MacOS").mkdir(parents=True)
    resources.mkdir(parents=True)
    baked = {"layout": "app"} if layout == "app" else {"checkout": "/somewhere/facilitator"}
    (resources / "facilitator-app.json").write_text(json.dumps(baked))
    return Path(where)


class Fixture:
    def __init__(self):
        self.dir = Path(os.path.realpath(tempfile.mkdtemp(prefix="facilitator cleanup ", dir=SCRATCH)))
        self.home = self.dir / "Fake Home"
        self.library = self.home / "Library" / "Application Support" / "Facilitator"
        self.board = self.library / "board"
        self.data = self.board / "data"
        self.python = self.library / "python"
        self.apps = self.dir / "Applications"
        self.uno = self.home / "Library" / "Application Support" / "Facilitator Uno"
        self.clone = self.dir / "Cloned Facilitator"
        self.log = self.dir / "operator.log"
        self.port = free_port()
        self.env = {"PATH": "/usr/bin:/bin", "HOME": str(self.home), "OPERATOR_LOG": str(self.log)}
        self.apps.mkdir()
        self.make_board()
        self.make_home()
        self.make_others()

    def clean(self):
        for here, folders, _ in os.walk(self.dir):
            for name in folders:
                path = Path(here) / name
                if not path.is_symlink():
                    path.chmod(0o755)
        shutil.rmtree(self.dir, ignore_errors=True)

    def make_board(self):
        board = self.board
        (board / "app" / "agent_operator").mkdir(parents=True)
        for path in APP.glob("*.py"):
            shutil.copy2(path, board / "app" / path.name)
        shutil.copy2(APP / "facilitator", board / "app" / "facilitator")
        shutil.copy2(APP.parent / "facilitator-command", board / "facilitator-command")
        shutil.copy2(APP.parent / "facilitator", board / "facilitator")
        (board / "app" / "agent_operator" / "agent_operator.py").write_text(OPERATOR)
        (board / "LICENSE.md").write_text("licence\n")
        (board / "program.json").write_text(json.dumps({"layout": "app", "version": "0.4.69", "files": {}}))
        self.skill = board / ".agents" / "skills" / "facilitator"
        self.skill.mkdir(parents=True)
        (self.skill / "SKILL.md").write_text("---\nname: facilitator\n---\n")
        data = self.data
        # the operator's stand-in runs on it, so it is this test's own Python, with no
        # pyvenv.cfg that would send it looking for the stand-in copy's library
        (data / ".venv" / "bin").mkdir(parents=True)
        (data / ".venv" / "bin" / "python3").symlink_to(sys.executable)
        (data / "uploads" / "m1").mkdir(parents=True)
        (data / "uploads" / "m1" / "photo one.png").write_bytes(bytes(range(256)) * 40)
        (data / "state.json").write_text(json.dumps({"boxes": CARDS}))
        (data / "transcript.jsonl").write_text(json.dumps({"ts": 1, "kind": "msg", "box": "m1", "text": "hi"}) + "\n")
        (data / "settings.json").write_text('{"theme": "dark"}')
        (data / "run.config.json").write_text(json.dumps({"port": self.port}))
        (data / "bridge-auth.json").write_text('{"phone": "signed in"}')
        (data / "agent.key").write_text("k" * 43)
        (data / "logs").mkdir()
        (data / "logs" / "board-2026-11-10.log").write_text("line\n")
        # our copies of Claude Code and Codex, which live in data/ and go or stay with it
        agents = data / "operator" / "agents" / "claude" / "0123456789ab"
        (agents / "node_modules" / ".bin").mkdir(parents=True)
        (agents / "node_modules" / "cli.js").write_text("// claude\n")
        (agents / "node_modules" / ".bin" / "claude").symlink_to("../cli.js")
        (data / "operator" / "mac.json").write_text(json.dumps({"board": f"http://127.0.0.1:{self.port}"}))
        (data / "desktop-app.json").write_text(json.dumps({"engine": "electron", "bundle": str(self.apps / "Facilitator.app")}))
        (data / SETUP_MARK).write_text(json.dumps({"version": 1, "at": "2026-11-13T10:00:00Z"}))
        # the Python copy beside the board folder, and the app's own files
        (self.python / "bin").mkdir(parents=True)
        (self.python / "bin" / "python3.14").write_text("#!/bin/sh\n")
        (self.python / "bin" / "python3").symlink_to("python3.14")
        (self.python / "lib").mkdir()
        (self.python / "lib" / "os.py").write_text("# os\n")
        (self.python / "python.json").write_text("{}\n")
        (self.library / "Local Storage" / "leveldb").mkdir(parents=True)
        (self.library / "Local Storage" / "leveldb" / "000003.log").write_text("page storage")
        (self.library / "Preferences").write_text("{}")
        (self.library / "app-settings.json").write_text("{}")
        (self.library / ".python-old").mkdir()

    def make_home(self):
        home = self.home
        bin_dir = home / ".local" / "share" / "facilitator" / "bin"
        bin_dir.mkdir(parents=True)
        (bin_dir / "facilitator").symlink_to(self.board / "facilitator-command")
        self.zshrc = home / ".zshrc"
        self.zshrc_before = b"export A=1\nalias ll='ls -l'\n"
        self.zshrc.write_bytes(self.zshrc_before + b"\n" + BLOCK)   # as shell_integration.install adds it
        self.bashrc = home / ".bashrc"
        self.bashrc.write_bytes(b"x=1\n" + BLOCK.replace(b"$PATH", b"$PATH:/opt"))
        (home / ".local" / "share" / "facilitator" / "profiles.json").write_text(json.dumps({str(self.zshrc): False}))
        links = {}
        for host in (".claude", ".agents"):
            (home / host / "skills").mkdir(parents=True)
            link = home / host / "skills" / "facilitator"
            link.symlink_to(self.skill)
            stat = link.lstat()
            links[str(link)] = {"target": str(self.skill), "dev": stat.st_dev, "ino": stat.st_ino,
                                "ctime_ns": stat.st_ctime_ns, "parent": str(link.parent.resolve())}
        (self.data / ".facilitator-skills.json").write_text(json.dumps({"version": 1, "links": links, "dirs": {}}))
        self.settings = home / ".claude" / "settings.json"
        self.status_line(None)

    def status_line(self, kind):
        """Claude Code's settings with Facilitator's status line and its record
        (None), someone else's that the record does not match ("theirs"), or
        Facilitator's wrapping an earlier command ("wrapped"). Returns the text
        the settings should hold after cleanup."""
        python = self.data / ".venv" / "bin" / "python3"
        script = self.board / "app" / "claude-statusline.py"
        ours = shlex.quote(str(python)) + " " + shlex.quote(str(script))
        theirs = "bash ~/my status.sh \"q\""
        before = '{\n  "model": "opus",\n  "env": {"K": "x\\u00e9y"},\n  "n": 1.0\n}\n'
        original = None
        if kind == "wrapped":
            original = json.dumps(theirs)
            command = ours + " " + shlex.quote(theirs)
            before = '{\n  "statusLine": {\n    "type": "command",\n    "command": ' + original + '\n  },\n  "z": true\n}\n'
            text = before.replace(original, json.dumps(command))
        else:
            command = ours if kind is None else theirs
            text = before[:-2] + ',\n  "statusLine": ' + json.dumps({"type": "command", "command": command}) + "\n}\n"
        self.settings.write_text(text)
        (self.data / ".facilitator-statusline.json").write_text(json.dumps({
            "version": 1, "settings": str(self.settings), "script": str(script), "created": False,
            "original": original, "entry": {"type": "command", "command": ours if kind != "wrapped" else command}}))
        return text if kind == "theirs" else before

    def make_others(self):
        for folder in (self.uno / "board" / "data", self.clone / "data", self.clone / "app"):
            folder.mkdir(parents=True)
        # an update Squirrel.Mac downloaded for the app, and one for Facilitator Uno
        self.caches = self.home / "Library" / "Caches"
        for name in (UPDATES, UNO_UPDATES):
            update = self.caches / name / "update.Ab12Cd" / "Facilitator.app" / "Contents"
            update.mkdir(parents=True)
            (update / "Info.plist").write_text("<plist/>")
            (self.caches / name / "ShipItState.plist").write_text("<plist/>")
        (self.uno / "board" / "data" / "state.json").write_text(json.dumps({"boxes": CARDS}))
        (self.uno / "python").mkdir()
        (self.uno / "python" / "python.json").write_text("{}")
        (self.uno / "Preferences").write_text("{}")
        (self.clone / "data" / "state.json").write_text(json.dumps({"boxes": CARDS}))
        # a port of its own, so its uninstall never asks the default port anything
        (self.clone / "data" / "run.config.json").write_text(json.dumps({"port": free_port()}))
        for path in APP.glob("*.py"):
            shutil.copy2(path, self.clone / "app" / path.name)
        shutil.copy2(APP / "facilitator", self.clone / "app" / "facilitator")
        (self.clone / "facilitator-command").write_text("#!/bin/sh\n")
        (self.clone / ".agents" / "skills" / "facilitator").mkdir(parents=True)

    def outside(self):
        """Everything of the fixture that cleanup must never change."""
        return {"uno": tree(self.uno), "clone": tree(self.clone), "apps": tree(self.apps),
                "trash": tree(self.home / ".Trash"), "uno updates": tree(self.caches / UNO_UPDATES)}

    def check_contained(self, test):
        """HOME and every folder the command can reach are in the scratch folder."""
        for path in (self.home, self.library, self.board, self.python, self.apps, self.uno, self.clone,
                     Path(self.env["HOME"]), Path(self.env["OPERATOR_LOG"])):
            test.assertTrue(str(Path(os.path.realpath(path))).startswith(str(self.dir) + os.sep), path)
        test.assertNotEqual(os.path.realpath(self.env["HOME"]), os.path.realpath(os.path.expanduser("~")))

    def run(self, test, *args, answers=None, board=None, command="cleanup", env=None):
        """The command (cleanup unless named), in a child process: with a
        terminal on which answers are typed, or with no terminal when answers
        is None."""
        self.check_contained(test)
        config = Path(board or self.board) / "data" / "run.config.json"
        if config.is_file() and not config.is_symlink():
            test.assertNotEqual(json.loads(config.read_text()).get("port"), 8877, "a test board on the default port")
        argv = [sys.executable, "-I", "-B", "-c", DRIVER, str(board or self.board), str(self.apps), command, *args]
        env = {**self.env, **(env or {})}
        if answers is None:
            return subprocess.run(argv, capture_output=True, text=True, env=env, cwd=str(self.dir),
                                  stdin=subprocess.DEVNULL, timeout=120)
        primary, secondary = pty.openpty()
        try:
            os.write(primary, answers.encode())
            return subprocess.run(argv, capture_output=True, text=True, env=env, cwd=str(self.dir),
                                  stdin=secondary, timeout=120)
        finally:
            os.close(secondary)
            os.close(primary)


class Board(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"boxes": [], "listening": {}, "busy": {}, "listenerGap": {}}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class CleanupTest(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.clean)

    def assertUnchanged(self, before, done):
        self.assertEqual(tree(self.f.dir), before, done.stdout + done.stderr)

    def assertOthersUntouched(self, outside):
        self.assertEqual(self.f.outside(), outside)

    def app_files(self):
        """The app's own files in its Library folder: all but the board folder,
        the Python copy and a copy of it left half way."""
        return {k: v for k, v in tree(self.f.library).items()
                if k.split(os.sep)[0] not in ("board", "python", ".python-old", ".python-new")}

    def kept_data(self):
        """data/ as cleanup should leave it on a keep: all but .venv, the app's
        record and the two records shell_integration takes out with what they
        name."""
        gone = (".venv", "desktop-app.json", ".facilitator-skills.json", ".facilitator-statusline.json", SETUP_MARK)
        return {k: v for k, v in tree(self.f.data).items() if k.split(os.sep)[0] not in gone}

    def test_refused_while_a_downloaded_app_is_outside_the_trash(self):
        f = self.f
        for where in (f.apps / "Facilitator.app", f.home / "Applications" / "Facilitator.app",
                      f.dir / "Somewhere Else" / "Facilitator.app"):
            if where.parent.name == "Somewhere Else":
                (f.data / "desktop-app.json").write_text(json.dumps({"engine": "electron", "bundle": str(where)}))
            app_bundle(where)
            before = tree(f.dir)
            done = f.run(self, "--keep-data")
            self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
            self.assertIn(f"⚠ The Facilitator app is still at {where}.\n  Drag it to the Trash first, then run cleanup again.",
                          done.stderr)
            self.assertUnchanged(before, done)
            self.assertFalse(f.log.exists(), "the operator was stopped")
            shutil.rmtree(where)

    def test_an_app_in_the_trash_or_built_from_a_clone_does_not_count(self):
        f = self.f
        app_bundle(f.home / ".Trash" / "Facilitator.app")
        app_bundle(f.home / "Applications" / "Facilitator.app", layout="checkout")
        (f.data / "desktop-app.json").write_text(json.dumps({"engine": "electron",
                                                             "bundle": str(f.home / ".Trash" / "Facilitator.app")}))
        outside = f.outside()
        done = f.run(self, "--keep-data")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("Cleanup finished.", done.stdout)
        self.assertTrue((f.home / "Applications" / "Facilitator.app").is_dir())
        self.assertOthersUntouched(outside)

    def test_refused_while_the_board_answers(self):
        f = self.f
        server = http.server.ThreadingHTTPServer(("127.0.0.1", f.port), Board)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        before = tree(f.dir)
        done = f.run(self, "--keep-data")
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn(f"⚠ The board is running on port {f.port}.\n  Quit Facilitator or stop that board, then run cleanup again.", done.stderr)
        self.assertUnchanged(before, done)
        self.assertFalse(f.log.exists(), "the operator was stopped")

    def test_enter_keeps_the_data_byte_for_byte_and_takes_the_rest(self):
        f = self.f
        kept = self.kept_data()
        app_files = self.app_files()
        outside = f.outside()
        settings_after = f.status_line(None)
        done = f.run(self, answers="\n")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn(KEEP_Q, done.stdout)
        self.assertNotIn(SURE_Q, done.stdout)
        # the operator was stopped, before its files went
        self.assertEqual(f.log.read_text().split(), ["status", "stop"])
        # data/ is as it was, but for what only the app and the links used, and the
        # app's own files (its page storage holds unsent drafts) stay with it
        self.assertEqual(tree(f.data), kept)
        self.assertEqual(self.app_files(), app_files)
        self.assertEqual(sorted(os.listdir(f.library)), ["Local Storage", "Preferences", "app-settings.json", "board"])
        self.assertEqual(sorted(os.listdir(f.board)), ["data"])
        # the links, the PATH block and the status line are gone; an edited block stays
        self.assertFalse(os.path.lexists(f.home / ".local/share/facilitator/bin/facilitator"))
        for host in (".claude", ".agents"):
            self.assertFalse(os.path.lexists(f.home / host / "skills/facilitator"))
        self.assertEqual(f.zshrc.read_bytes(), f.zshrc_before)
        self.assertIn(b"$PATH:/opt", f.bashrc.read_bytes())
        self.assertEqual(f.settings.read_text(), settings_after)
        self.assertOthersUntouched(outside)
        out = done.stdout
        self.assertIn(f"Removed the board's program in {f.board}.", out)
        self.assertNotIn("stored settings", out)
        self.assertIn("If Facilitator is still listed in System Settings > General > Login Items, remove it there.", out)
        self.assertTrue(out.rstrip().endswith(f"Your board's data was kept in {f.data}."), out)
        self.assertLess(out.index("Login Items"), out.index("Cleanup finished."))
        # nothing of the app's own is called an install's
        self.assertNotIn("not recorded as installer-owned", out)
        self.assertEqual(out.count("Removed the board's Python."), 1)

    def test_what_an_install_record_names_goes_as_uninstall_takes_it(self):
        f = self.f
        seed = f.data / "seed.json"
        seed.write_text('{"title": "mine"}')
        config = hashlib.sha256(b"not what the install wrote").hexdigest()
        (f.data / ".facilitator-install.json").write_text(json.dumps({
            ".venv": "directory", "seed.json": hashlib.sha256(seed.read_bytes()).hexdigest(), "run.config.json": config}))
        done = f.run(self, "--keep-data")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("Removed seed.json.", done.stdout)
        self.assertIn("Kept run.config.json: it has changed since install.", done.stdout)
        self.assertEqual(done.stdout.count("Removed the board's Python."), 1)
        self.assertFalse(seed.exists())
        self.assertTrue((f.data / "run.config.json").exists())
        self.assertFalse((f.data / ".facilitator-install.json").exists())

    def test_no_terminal_keeps_the_data(self):
        f = self.f
        kept = self.kept_data()
        done = f.run(self)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("Keeping your board's data: there is no terminal to ask on.", done.stdout)
        self.assertNotIn("Run uninstall", done.stdout)
        self.assertEqual(tree(f.data), kept)
        self.assertFalse(f.python.exists())

    def test_a_no_then_anything_but_yes_keeps_the_data(self):
        f = self.f
        kept = self.kept_data()
        done = f.run(self, answers="n\nmaybe\n")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn(SURE_Q, done.stdout)
        self.assertIn("Keeping your board's data.", done.stdout)
        self.assertEqual(tree(f.data), kept)

    def test_a_no_then_a_yes_deletes_the_data_and_the_whole_library_folder(self):
        f = self.f
        outside = f.outside()
        done = f.run(self, answers="n\ny\n")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn(f"Removed your board's data in {f.data}.", done.stdout)
        self.assertIn(f"Removed the Facilitator app's stored settings in {f.library}.", done.stdout)
        self.assertNotIn("was kept", done.stdout)
        self.assertFalse(os.path.lexists(f.library), sorted(tree(f.library)) if f.library.exists() else "")
        self.assertTrue((f.home / "Library" / "Application Support").is_dir())
        self.assertFalse(os.path.lexists(f.home / ".local/share/facilitator/bin/facilitator"))
        self.assertOthersUntouched(outside)

    def test_delete_data_asks_only_are_you_sure(self):
        f = self.f
        done = f.run(self, "--delete-data", answers="y\n")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertNotIn(KEEP_Q, done.stdout)
        self.assertIn(SURE_Q, done.stdout)
        self.assertFalse(os.path.lexists(f.library))

    def test_deleted_data_leaves_the_app_files_while_a_facilitator_app_is_installed(self):
        f = self.f
        # one built from a cloned folder, which keeps its settings in the same folder
        app_bundle(f.home / "Applications" / "Facilitator.app", layout="checkout")
        app_files = self.app_files()
        done = f.run(self, "--delete-data", answers="y\n")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertNotIn("stored settings", done.stdout)
        self.assertEqual(self.app_files(), app_files)
        self.assertEqual(sorted(os.listdir(f.library)), ["Local Storage", "Preferences", "app-settings.json"])
        # one in the Trash is not installed: the record may name it there
        g = Fixture()
        self.addCleanup(g.clean)
        app_bundle(g.home / ".Trash" / "Facilitator.app")
        (g.data / "desktop-app.json").write_text(json.dumps({"engine": "electron",
                                                             "bundle": str(g.home / ".Trash" / "Facilitator.app")}))
        done = g.run(self, "--delete-data", answers="y\n")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse(os.path.lexists(g.library))

    def test_links_into_another_folder_and_someone_elses_status_line_are_kept(self):
        f = self.f
        bin_link = f.home / ".local/share/facilitator/bin/facilitator"
        bin_link.unlink()
        bin_link.symlink_to(f.clone / "facilitator-command")
        for host in (".claude", ".agents"):
            link = f.home / host / "skills" / "facilitator"
            link.unlink()
            link.symlink_to(f.clone / ".agents" / "skills" / "facilitator")
        settings = f.status_line("theirs")
        homes = {p: tree(f.home / p) for p in (".local", ".claude", ".agents")}
        rc = (f.zshrc.read_bytes(), f.bashrc.read_bytes())
        done = f.run(self, "--keep-data")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(f.settings.read_text(), settings)
        self.assertEqual({p: tree(f.home / p) for p in (".local", ".claude", ".agents")}, homes)
        self.assertEqual((f.zshrc.read_bytes(), f.bashrc.read_bytes()), rc)
        self.assertIn("Kept the PATH block: the command is not owned by this checkout.", done.stdout)

    def test_a_wrapped_status_line_is_given_back_byte_for_byte(self):
        f = self.f
        original = f.status_line("wrapped")
        done = f.run(self, "--keep-data")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(f.settings.read_text(), original)

    def test_the_python_copy_goes_after_everything_else(self):
        f = self.f
        (f.python / "lib").chmod(0o555)   # its files cannot be removed
        done = f.run(self, "--delete-data", answers="y\n")
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn(f"Could not remove the copy of the app's Python in {f.python}", done.stderr)
        self.assertIn("Delete that folder by hand.", done.stderr)
        self.assertIn("Cleanup finished.", done.stdout)
        # by then everything else was gone, the data and the app's files too; only the
        # folders the data step emptied wait for after the copy
        self.assertEqual(sorted(os.listdir(f.library)), ["board", "python"])
        self.assertEqual(sorted(os.listdir(f.board)), ["data"])
        self.assertEqual(os.listdir(f.data), [])
        self.assertFalse(os.path.lexists(f.home / ".local/share/facilitator/bin/facilitator"))
        self.assertTrue((f.python / "lib" / "os.py").exists())

    def test_a_note_for_the_app_in_the_profile_changes_nothing_cleanup_or_uninstall_does(self):
        """A Chrome-version board's update leaves move-from.json beside the app's board folder
        until the app moves the board in or refuses; it is the app's file like its settings, and
        every command ends as it does without it."""
        for command, args, answers, board in (("cleanup", (), "\n", None), ("cleanup", ("--delete-data",), "y\n", None),
                                              ("uninstall", ("--keep-data",), None, "clone"),
                                              ("uninstall", ("--delete-data",), "y\n", "clone")):
            with_note, without = Fixture(), Fixture()
            self.addCleanup(with_note.clean)
            self.addCleanup(without.clean)
            (with_note.library / "move-from.json").write_text(json.dumps({"version": 1, "old": "/somewhere/clone", "board_up": True}))
            a = with_note.run(self, *args, answers=answers, command=command, board=with_note.clone if board else None)
            b = without.run(self, *args, answers=answers, command=command, board=without.clone if board else None)
            self.assertEqual(a.returncode, b.returncode, (command, args, a.stdout + a.stderr))
            # what is left, by name and kind (the files hold their own fixture's paths)
            kinds = lambda root: {k: v[0] for k, v in tree(root).items() if k != "move-from.json"}
            self.assertEqual(kinds(with_note.library), kinds(without.library), (command, args))
            normal = lambda done, f: (done.stdout + done.stderr).replace(str(f.dir), "<dir>")
            self.assertEqual(normal(a, with_note), normal(b, without), (command, args))
            # a note left where the profile is taken goes with it, and stays where it is kept
            kept = os.path.lexists(without.library)
            self.assertEqual(os.path.lexists(with_note.library / "move-from.json"), kept, (command, args))

    def test_refused_anywhere_but_the_downloaded_apps_own_board_folder(self):
        f = self.f
        # a cloned folder
        before = tree(f.dir)
        done = f.run(self, "--delete-data", board=f.clone)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(done.stderr.strip(), "⚠ cleanup is only for the downloaded Facilitator app. Here, run facilitator uninstall.")
        self.assertUnchanged(before, done)
        # an app's board folder copied anywhere else, named board or not
        for where in (f.dir / "Elsewhere" / "board", f.dir / "Application Support" / "Facilitator" / "board",
                      f.uno / "board"):
            shutil.copytree(f.board, where, symlinks=True, dirs_exist_ok=True)
            before = tree(f.dir)
            done = f.run(self, "--delete-data", board=where)
            self.assertEqual(done.returncode, 1, where)
            self.assertIn("cleanup is only for the downloaded Facilitator app.", done.stderr)
            self.assertUnchanged(before, done)

    def test_help_and_options(self):
        f = self.f
        before = tree(f.dir)
        done = f.run(self, "--help")
        self.assertEqual(done.returncode, 0)
        self.assertTrue(done.stdout.startswith("usage: facilitator cleanup [--keep-data | --delete-data]"))
        for words in (["--keep-data", "--delete-data"], ["--force"]):
            done = f.run(self, *words)
            self.assertEqual(done.returncode, 1)
        self.assertIn("cleanup takes --keep-data or --delete-data.", f.run(self, "--force").stderr)
        self.assertUnchanged(before, done)

    def test_the_phone_link_is_taken_off_while_the_command_that_does_it_is_still_there(self):
        f = self.f
        log = f.dir / "bridge.log"
        done = f.run(self, "--keep-data", env={"FAKE_BRIDGE": "off", "BRIDGE_LOG": str(log)})
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual([json.loads(line) for line in log.read_text().splitlines()], [["off", False, f.port, True, True]])
        self.assertNotIn("bridge off", done.stdout + done.stderr)
        self.assertFalse(f.python.exists())

    def test_a_phone_link_that_cannot_be_taken_off_stops_cleanup_before_anything_goes(self):
        f = self.f
        before = tree(f.dir)
        done = f.run(self, "--delete-data", answers="y\n", env={"FAKE_BRIDGE": "fails"})
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn("⚠ The phone link could not be taken off. Open Tailscale, then run cleanup again. Nothing was removed.\n"
                      "  tailscale: the daemon is not running", done.stderr)
        self.assertUnchanged(before, done)
        self.assertFalse(f.log.exists(), "the operator was stopped")

    def test_a_data_folder_that_is_a_link_is_not_followed(self):
        f = self.f
        elsewhere = f.dir / "Data Elsewhere"
        f.data.rename(elsewhere)
        f.data.symlink_to(elsewhere)
        before = tree(f.dir)
        done = f.run(self, "--delete-data", answers="y\n")
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn(f"⚠ The board's data folder {f.data} is a link, which cleanup does not follow.\n  Nothing was removed.\n"
                      "  Remove that link yourself, then run cleanup again. The folder it points to is not touched.",
                      done.stderr)
        self.assertUnchanged(before, done)

    def test_an_app_still_open_from_the_trash_is_caught_with_its_board_down(self):
        f = self.f
        # the app's own process, read back from the process table as running from a
        # bundle in the Trash, where it was dragged while open; the record still names
        # where it was started, and its board is down
        program = str(f.home / ".Trash" / "Facilitator.app" / "Contents" / "MacOS" / "Facilitator")
        process = {"pid": 999999, "started": [1762770000, 5], "exe": program}
        (f.data / "desktop-app.json").write_text(json.dumps({"engine": "electron", "bundle": str(f.apps / "Facilitator.app"),
                                                             "app_pid": process["pid"], "app_started": process["started"]}))
        before = tree(f.dir)
        done = f.run(self, "--keep-data", env={"FAKE_PROCESS": json.dumps(process)})
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn("⚠ The Facilitator app is open.\n  Quit Facilitator first, then run cleanup again.", done.stderr)
        self.assertUnchanged(before, done)
        # the same record with nothing running is a stale one, and cleanup goes on
        done = f.run(self, "--keep-data")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)

    def test_a_kept_board_loses_the_setup_mark_so_an_app_downloaded_again_sets_up_again(self):
        f = self.f
        kept = self.kept_data()
        done = f.run(self, answers="\n")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse(os.path.lexists(f.data / SETUP_MARK))
        # what made the command and the links is gone with them, and the cards stay
        self.assertFalse(os.path.lexists(f.home / ".local/share/facilitator/bin/facilitator"))
        self.assertEqual(tree(f.data), kept)
        self.assertEqual(json.loads((f.data / "state.json").read_text()), {"boxes": CARDS})
        # the mark is what the app reads to skip its setup (board-folder.ts, SETUP_MARKER)
        board_folder = (APP.parent / "desktop" / "electron" / "ts" / "board-folder.ts").read_text()
        self.assertIn(f'const SETUP_MARKER = path.join("data", "{SETUP_MARK}");', board_folder)

    def test_the_update_the_app_downloaded_goes_and_facilitator_unos_stays(self):
        kinds = (APP.parent / "desktop" / "electron" / "ts" / "scripts" / "kinds.mts").read_text()
        self.assertEqual(re.search(r'release: \{[^}]*appId: "([^"]+)"', kinds).group(1), RELEASE_ID)
        for args, answers in ((("--keep-data",), None), (("--delete-data",), "y\n")):
            f = Fixture()
            self.addCleanup(f.clean)
            outside = f.outside()
            done = f.run(self, *args, answers=answers)
            self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
            self.assertFalse(os.path.lexists(f.caches / UPDATES), args)
            self.assertIn(f"Removed the update the Facilitator app downloaded, in {f.caches / UPDATES}.", done.stdout)
            self.assertEqual(f.outside(), outside)
        # none downloaded: nothing said
        f = self.f
        shutil.rmtree(f.caches / UPDATES)
        done = f.run(self, "--keep-data")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertNotIn("downloaded", done.stdout)

    def test_a_removal_that_fails_after_the_venv_is_gone_names_a_line_that_runs_with_no_python3(self):
        f = self.f
        stuck = f.board / ".agents" / "skills" / "facilitator"
        stuck.chmod(0o555)   # its files cannot be removed
        done = f.run(self, "--keep-data")
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn("Removed the board's Python.", done.stdout)
        self.assertFalse(os.path.lexists(f.data / ".venv"))
        self.assertTrue((f.board / "app" / "facilitator").is_file(), "the program went before the failed removal")
        said = done.stderr.strip().splitlines()
        self.assertEqual(said[0], "⚠ Could not remove .agents: Permission denied.")
        lead = "  Fix that, then run cleanup again: "
        self.assertTrue(said[1].startswith(lead), said)
        line = shlex.split(said[1][len(lead):])
        self.assertEqual(line, [str(f.python / "bin" / "python3"), str(f.board / "app" / "facilitator"), "cleanup"])
        # the line, with the cause fixed, on a Mac with no python3 on PATH: the Python copy
        # runs the program it names (a real Python stands in for the copy's)
        stuck.chmod(0o755)
        (f.python / "bin" / "python3").unlink()
        (f.python / "bin" / "python3").symlink_to(sys.executable)
        empty = f.dir / "Empty Bin"
        empty.mkdir()
        env = {**f.env, "PATH": str(empty)}
        f.check_contained(self)
        again = subprocess.run([line[0], "-I", "-B", "-c", DRIVER, str(f.board), str(f.apps), *line[2:]],
                               capture_output=True, text=True, env=env, cwd=str(f.dir), stdin=subprocess.DEVNULL,
                               timeout=120)
        self.assertEqual(again.returncode, 0, again.stdout + again.stderr)
        self.assertIn("Cleanup finished.", again.stdout)
        self.assertEqual(sorted(os.listdir(f.board)), ["data"])
        self.assertFalse(os.path.lexists(f.python))
        self.assertEqual(json.loads((f.data / "state.json").read_text()), {"boxes": CARDS})


class UninstallBesideAppTest(unittest.TestCase):
    """uninstall from a cloned folder on a Mac where the downloaded app keeps its
    board in ~/Library/Application Support/Facilitator: that board, its cards and
    the app's files survive every answer, whether or not the app is still in
    Applications; with no such board, uninstall is as it was."""

    def fixture(self, app=True, board=True):
        f = Fixture()
        self.addCleanup(f.clean)
        if app:
            app_bundle(f.apps / "Facilitator.app")
        if not board:
            for name in ("board", "python"):
                shutil.rmtree(f.library / name)
        return f

    def test_the_downloaded_apps_board_survives_every_answer(self):
        for app in (True, False):
            for args, answers in (((), "\n"), ((), "n\ny\n"), (("--delete-data",), "y\n"), (("--keep-data",), None)):
                f = self.fixture(app=app)
                library, outside = tree(f.library), f.outside()
                links = {p: tree(f.home / p) for p in (".local", ".claude", ".agents")}
                done = f.run(self, *args, answers=answers, board=f.clone, command="uninstall")
                self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
                self.assertEqual(tree(f.library), library, (app, args, answers))
                self.assertEqual({p: tree(f.home / p) for p in (".local", ".claude", ".agents")}, links)
                self.assertEqual({k: v for k, v in f.outside().items() if k != "clone"},
                                 {k: v for k, v in outside.items() if k != "clone"})
                self.assertIn("This folder was left in place.", done.stdout)

    def test_a_clone_alone_is_as_it_was(self):
        f = self.fixture(app=False, board=False)
        uno = tree(f.uno)
        kept = f.run(self, "--keep-data", board=f.clone, command="uninstall")
        self.assertEqual(kept.returncode, 0, kept.stdout + kept.stderr)
        self.assertTrue(f.library.is_dir())
        done = f.run(self, "--delete-data", answers="y\n", board=f.clone, command="uninstall")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn(f"Removed the Facilitator app's stored settings in {f.library}.", done.stdout)
        self.assertFalse(os.path.lexists(f.library))
        self.assertEqual(tree(f.uno), uno)
        self.assertTrue(done.stdout.rstrip().endswith("This folder was left in place."))

    def test_left_in_place_is_said_only_while_it_is(self):
        f = self.fixture(app=False)
        done = f.run(self, "--delete-data", answers="y\n", command="uninstall")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse(os.path.lexists(f.board))
        self.assertTrue(done.stdout.rstrip().endswith("Uninstall finished."), done.stdout)


if __name__ == "__main__":
    unittest.main()
