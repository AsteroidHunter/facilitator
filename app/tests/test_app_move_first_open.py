"""The move that a person's first open of the downloaded Facilitator app runs, when
the Mac already has a board from an older Terminal install (a cloned folder, the
Chrome version): install.sh in app mode looks for it (`facilitator _old-board`) and
moves it in with `facilitator _move-from <old folder> --steps` (app_move.py) in
place of the setup's own steps.

The old folder is v0.3.72's own tree (git archive of the tag), installed into a
fake home the way its own shell_integration.py does it: the command link, both
skill links and their record, the Claude Code status line entry and its record,
and the .zshrc block. Its data/ holds a made-up board in v0.3.72's shapes, with no
key or password files. Its own `facilitator stop` runs, as it does for a real
person. The board folder is a copy of this checkout's program laid out as the app
lays it out (program.json "layout": "app"), with data/.venv made from the Python
this test runs on, as the app makes it from its copy of its Python.

  running   the old board answers on a free pair of ports: a stand-in at the old
            folder's own app/server.py, on its data/.venv, so v0.3.72's stop knows
            it by its port and its process. The stop ends it with one SIGTERM and
            cannot ask Chrome to close the window that shows that board: the move runs
            the stop with an osascript in front that only fails, so the stand-in
            osascript is never run, no Apple Event could be sent, and the window is
            left open (test_app_move_old_stop.py has the other old versions); only
            then is data/ copied, so the save it made as it stopped is what lands. Every card,
            history row, attachment and setting lands with the SHA-256 it has in
            the old folder; its lock is not carried; the command link and both
            skill links lead to the app's board folder; the status line entry
            v0.3.72 added is gone and the settings file is as it was before that
            install; the old folder is as it was plus the marker, which names the
            board folder; Tailscale is only read. _move-check says ok with 7 days
            to go. A second look finds no board, a second setup asks its first
            question in place of moving again and changes nothing, and a second
            _move-from is refused without stopping anything. The board then starts
            from the moved data on the moved port and shows every card, its
            history, its attachment, its project and its settings.
  stopped   the old board is not running: the stop says so and the move goes on;
            a status line that wrapped the person's own command gives it back.
  stubborn  an old board that does not let go of its port in the old stop's wait:
            the move stops at step 2 with that stop's own reason and status 1,
            nothing is copied, no marker is left and the old board keeps
            running; once it is down, Try again moves it.

Nothing here reaches past its temporary folder: HOME is a fake one, PATH holds
stand-ins for osascript, open and tailscale before /usr/bin:/bin:/usr/sbin:/sbin,
the ports come from the operating system and are never 8877 or 8878, and the only
processes signalled are the stand-in old board and the board this test started.

    python3 -m unittest tests/test_app_move_first_open.py
"""

import hashlib
import json
import os
import random
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
REPO = APP.parent
sys.path.insert(0, str(HERE))
from scratch_board import REAL_PORTS, until  # noqa: E402

TAG = "v0.3.72"
BASE_PYTHON = os.path.realpath(getattr(sys, "_base_executable", None) or sys.executable)
NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))
MOVED = "✦ Your cards and settings are now in the Facilitator app!"
# what a running board keeps in data/ that the move never carries: its lock; and the
# marker the move leaves in the old folder
NOT_CARRIED = ("server.lock", ".moved-to-app.json")
PLAIN = '{\n  "theme": "dark"\n}\n'
WRAPPED = '{\n  "statusLine": {\n    "type": "command",\n    "command": "echo my own line"\n  }\n}\n'
UPLOAD = "1763300000000-garden-plan.png"
PICTURE = b"\x89PNG\r\n\x1a\n" + bytes(range(256)) * 16


def card(cid, title, owner="facilitator", reply=""):
    """A card as v0.3.72 saves one (server.py, _seed_state and the cards made since)."""
    return {"id": cid, "bucket": "meta", "title": title, "reply": reply, "reply_full": reply,
            "reply_short": reply, "pending": [], "done": False, "docked": False,
            "replies": 1 if reply else 0, "owner": owner, "ts": 1763300000.0}


LAST_CARD = card("m5", "Saved as the board stopped")
ROWS = [
    {"ts": 1763300001.0, "kind": "user", "box": "m1", "mid": 1,
     "text": "Which way should the beds face? /uploads/" + UPLOAD},
    {"ts": 1763300002.0, "kind": "agent", "box": "m1", "text": "Three beds, facing south.",
     "reply_full": "Three beds, facing south.", "reply_short": "Three beds, facing south."},
    {"ts": 1763300003.0, "kind": "user", "box": "m2", "mid": 2, "text": "Tomatoes and beans."},
]

# the old board's server while it runs: it answers on the pair data/run.config.json
# names and keeps data/server.lock as a running board does. On SIGTERM it saves
# state.json once more, with one more card, and ends; STAND_IN_MODE=stubborn keeps
# it running instead, as a board that will not let go does
STAND_IN = r'''import json, os, signal, socket
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

CLONE = Path(__file__).resolve().parent.parent
DATA = CLONE / "data"
PORT = int(json.loads((DATA / "run.config.json").read_text())["port"])


def note(line):
    with open(os.environ["STAND_IN_LOG"], "a") as out:
        out.write(line + "\n")


class Answer(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"pwd": str(CLONE), "boxes": []}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def stopped(signum, frame):
    note("SIGTERM")
    if os.environ.get("STAND_IN_MODE") == "stubborn":
        return
    state = json.loads((DATA / "state.json").read_text())
    state["rev"] += 1
    state["boxes"].append(json.loads(os.environ["STAND_IN_CARD"]))
    (DATA / "state.json.tmp").write_text(json.dumps(state))
    os.replace(DATA / "state.json.tmp", DATA / "state.json")
    note("saved")
    os._exit(0)


main = HTTPServer(("127.0.0.1", PORT), Answer)
phone = socket.socket()
phone.bind(("127.0.0.1", PORT + 1))
phone.listen(1)
(DATA / "server.lock").write_text(json.dumps({"pid": os.getpid(), "port": PORT}))
signal.signal(signal.SIGTERM, stopped)
note("listening")
main.serve_forever()
'''


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def tree(root, skip=()):
    """{relative path: (kind, sha256 or link text)} of everything under root, with no
    bytecode, and nothing under a relative path in skip."""
    found = {}
    for here, folders, files in os.walk(root):
        folders[:] = [f for f in folders if f != "__pycache__"
                      and str((Path(here) / f).relative_to(root)) not in skip]
        for name in folders + files:
            path = Path(here) / name
            rel = str(path.relative_to(root))
            if path.is_symlink():
                found[rel] = ("link", os.readlink(path))
            elif path.is_dir():
                found[rel] = ("dir", None)
            else:
                found[rel] = ("file", sha256(path))
    return found


def changes(before, after):
    """{relative path: "added" | "changed" | "removed"} between two trees."""
    out = {rel: "removed" for rel in before if rel not in after}
    out.update({rel: "added" for rel in after if rel not in before})
    out.update({rel: "changed" for rel in before if rel in after and before[rel] != after[rel]})
    return out


def script(path, text):
    path.write_text(text)
    path.chmod(0o755)


def quiet_pair():
    """A free port and the one above it, below macOS's range for outgoing connections
    (49152 and up), so no connection made meanwhile can take the one above, and far
    from the real board's pair."""
    rng = random.SystemRandom()
    for _ in range(200):
        port = rng.randrange(30000, 40000, 2)
        if port in REAL_PORTS or port + 1 in REAL_PORTS:
            continue
        held = []
        try:
            for one in (port, port + 1):
                probe = socket.socket()
                held.append(probe)
                probe.bind(("127.0.0.1", one))
        except OSError:
            continue
        finally:
            for probe in held:
                probe.close()
        return port
    raise AssertionError("no free pair of ports was found")


def tag_present():
    done = subprocess.run(["git", "-C", str(REPO), "rev-parse", "-q", "--verify", f"refs/tags/{TAG}"],
                          capture_output=True, text=True)
    return done.returncode == 0


@unittest.skipUnless(sys.platform == "darwin", "the app and its setup are for macOS")
@unittest.skipUnless(tag_present(), f"needs the {TAG} tag in this checkout's history")
class FirstOpenMove(unittest.TestCase):
    """One person's Mac: a fake home, the old v0.3.72 folder, the app's board folder."""

    def setUp(self):
        # Claude Code's settings before v0.3.72's install: with no status line, or, for
        # the case named for it, with the person's own, which that install wraps
        self.settings_before = WRAPPED if "wrapped" in self._testMethodName else PLAIN
        self.root = Path(os.path.realpath(tempfile.mkdtemp(prefix="facilitator first open ")))
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.children = []
        self.addCleanup(self.end_children)
        self.home = self.root / "Fake Home"
        self.old = self.root / "Old Facilitator"
        self.board = self.home / "Library" / "Application Support" / "Facilitator" / "board"
        self.tools = self.root / "tools"
        self.calls = self.root / "calls.log"
        self.board_log = self.root / "old-board.log"
        self.fake_tailscale = self.root / "fake-tailscale"
        self.port = quiet_pair()
        self.assertNotIn(self.port, REAL_PORTS)
        self.assertNotIn(self.port + 1, REAL_PORTS)
        for folder in (self.home / ".claude", self.tools, self.fake_tailscale, self.root / "tmp"):
            folder.mkdir(parents=True)
        self.calls.write_text("")
        self.board_log.write_text("")
        self.env = {"HOME": str(self.home), "PATH": f"{self.tools}:/usr/bin:/bin:/usr/sbin:/sbin",
                    "SHELL": "/bin/zsh", "TERM": "xterm-256color", "LANG": "en_US.UTF-8",
                    "TMPDIR": str(self.root / "tmp"), "PYTHONDONTWRITEBYTECODE": "1",
                    "TS_FAKE_DIR": str(self.fake_tailscale)}
        self.make_tools()
        self.make_old()
        self.install_old()
        self.make_board()

    # ---- the Mac ------------------------------------------------------------------

    def make_tools(self):
        """osascript answers as Chrome does with three windows open: 42 shows only the
        old board, 43 shows it beside another page, 44 shows something else; a close is
        written down and answered CLOSED. The move must never run it: the old stop it
        runs has an osascript that only fails in front of this one. open and tailscale
        are stand-ins too."""
        port = self.port
        script(self.tools / "osascript", f'''#!/bin/sh
if [ "$#" -ge 3 ]; then echo "osascript close $3" >> "{self.calls}"; echo CLOSED; exit 0; fi
echo "osascript windows" >> "{self.calls}"
printf '42\\thttp://127.0.0.1:{port}/\\n43\\thttps://example.com/\\thttp://127.0.0.1:{port}/\\n44\\thttps://example.org/\\n'
''')
        script(self.tools / "open", f'#!/bin/sh\necho "open $*" >> "{self.calls}"\nexit 1\n')
        script(self.tools / "tailscale",
               f'#!/bin/sh\nexec "{sys.executable}" "{HERE / "fixtures" / "fake-tailscale.py"}" "$@"\n')
        for name, value in (("status.json", {"BackendState": "Stopped"}), ("serve.json", {}), ("control.json", {})):
            (self.fake_tailscale / name).write_text(json.dumps(value))

    def make_old(self):
        """v0.3.72's tree with a made-up board in data/, as its install and its board left it."""
        self.old.mkdir()
        archive = subprocess.run(f'git -C "{REPO}" archive {TAG} | tar -x -C "{self.old}"', shell=True,
                                 capture_output=True, text=True)
        self.assertEqual(archive.returncode, 0, archive.stderr)
        (self.old / "app" / "server.py").write_text(STAND_IN)
        data = self.old / "data"
        data.mkdir(mode=0o700)
        made = subprocess.run([BASE_PYTHON, "-m", "venv", "--without-pip", str(data / ".venv")],
                              env=self.env, capture_output=True, text=True)
        self.assertEqual(made.returncode, 0, made.stderr)
        (self.home / "orchard").mkdir()
        config = {"port": self.port, "log_level": "error", "lanes": [{"owner": "orchard", "dir": str(self.home / "orchard")}],
                  "push_contact": "mailto:you@example.com"}
        (data / "run.config.json").write_text(json.dumps(config, indent=2) + "\n")
        (data / "seed.json").write_text(json.dumps({"title": "Facilitator", "items": []}, indent=2) + "\n")
        (data / ".facilitator-install.json").write_text(json.dumps(
            {".venv": "directory", "run.config.json": sha256(data / "run.config.json"),
             "seed.json": sha256(data / "seed.json")}, indent=2) + "\n")
        owners = ("facilitator", "orchard")
        state = {"title": "Facilitator", "rev": 41,
                 "boxes": [card("m1", "Plan the garden beds", reply="Three beds, facing south."),
                           card("m2", "Order seeds", "orchard"), card("m3", "Fix the gate")],
                 "bin": [{"card": card("m4", "An idea set aside"), "ts": 1763300000.0, "at": 1763300000.0}],
                 "inbox": [], "busy": {o: None for o in owners}, "claimed": {o: [] for o in owners},
                 "busy_ts": {o: 0.0 for o in owners}, "ack": {o: None for o in owners},
                 "next_mid": 3, "next_bid": 6}
        (data / "state.json").write_text(json.dumps(state))
        (data / "transcript.jsonl").write_text("".join(json.dumps(row) + "\n" for row in ROWS))
        (data / "uploads").mkdir()
        (data / "uploads" / UPLOAD).write_bytes(PICTURE)
        (data / "settings.json").write_text(json.dumps(
            {"rev": 3, "values": {"usagecounts": "0", "updatecheck": "0", "theme": "dark"}, "spotify": {}}))
        (data / "logs").mkdir()
        (data / "logs" / "server-20261101.log").write_text('{"kind": "start"}\n')

    def install_old(self):
        """v0.3.72's own shell_integration.py install, as its install.sh runs it."""
        self.settings = self.home / ".claude" / "settings.json"
        self.settings.write_text(self.settings_before)
        done = subprocess.run([BASE_PYTHON, str(self.old / "app" / "shell_integration.py"), "install"],
                              cwd=str(self.old), env=self.env, capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.command_link = self.home / ".local" / "share" / "facilitator" / "bin" / "facilitator"
        self.skill_links = [self.home / ".claude" / "skills" / "facilitator", self.home / ".agents" / "skills" / "facilitator"]
        self.assertEqual(os.readlink(self.command_link), str(self.old / "facilitator"))
        for link in self.skill_links:
            self.assertEqual(os.readlink(link), str(self.old / ".agents" / "skills" / "facilitator"))
        self.assertIn("claude-statusline.py", self.settings.read_text())
        self.assertTrue((self.old / "data" / ".facilitator-statusline.json").is_file())
        self.assertIn("# >>> Facilitator installer >>>", (self.home / ".zshrc").read_text())

    def make_board(self):
        """The app's board folder as the app lays it out at its first open: the program
        with program.json, and data/.venv made from the app's Python."""
        self.board.mkdir(parents=True)
        shutil.copytree(APP, self.board / "app",
                        ignore=shutil.ignore_patterns("tests", "ts", "node_modules", "__pycache__", "runner"))
        for name in ("facilitator", "facilitator-command", "install.sh", "uninstall.sh"):
            shutil.copy2(REPO / name, self.board / name)
        shutil.copytree(REPO / ".agents", self.board / ".agents")
        (self.board / "program.json").write_text(json.dumps({"layout": "app", "version": "0.0.0", "files": {}}))
        (self.board / "data").mkdir(mode=0o700)
        made = subprocess.run([BASE_PYTHON, "-m", "venv", "--without-pip", "--system-site-packages",
                               str(self.board / "data" / ".venv")], env=self.env, capture_output=True, text=True)
        self.assertEqual(made.returncode, 0, made.stderr)

    # ---- running things -------------------------------------------------------------

    def setup_box(self):
        """install.sh as the app's setup window runs it: app mode, the app's Python named."""
        env = dict(self.env, FACILITATOR_INSTALL_FROM_APP="1", FACILITATOR_APP_PYTHON=BASE_PYTHON)
        return subprocess.run(["/bin/bash", str(self.board / "install.sh")], cwd=str(self.board), env=env,
                              stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=240)

    def command(self, *args):
        """The board folder's command on its data/.venv, as the app runs it."""
        return subprocess.run([str(self.board / "data" / ".venv" / "bin" / "python3"),
                               str(self.board / "app" / "facilitator"), *args], cwd=str(self.board),
                              env=self.env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=240)

    def spawn(self, argv, cwd, env, err):
        """A child of this test, reaped as soon as it ends, so a stop that waits for it
        to be gone sees it gone."""
        with open(err, "ab") as said:
            proc = subprocess.Popen(argv, cwd=str(cwd), env=env, stdin=subprocess.DEVNULL,
                                    stdout=subprocess.DEVNULL, stderr=said)
        threading.Thread(target=proc.wait, daemon=True).start()
        self.children.append(proc)
        return proc

    def end_children(self):
        for proc in self.children:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=10)

    def start_old_board(self, mode="polite"):
        env = dict(self.env, STAND_IN_LOG=str(self.board_log), STAND_IN_MODE=mode, STAND_IN_CARD=json.dumps(LAST_CARD))
        proc = self.spawn([str(self.old / "data" / ".venv" / "bin" / "python3"), str(self.old / "app" / "server.py")],
                          self.old / "app", env, self.root / "old-board.err")
        self.assertTrue(until(lambda: self.answers(self.port), 20), (self.root / "old-board.err").read_text())
        return proc

    def answers(self, port, route="/state"):
        try:
            with NO_PROXY.open(urllib.request.Request(f"http://127.0.0.1:{port}{route}"), timeout=5) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, refused.read()
        except OSError:
            return None

    def logged(self):
        return [line for line in self.calls.read_text().splitlines() if line]

    def tailscale_calls(self):
        try:
            return [json.loads(line) for line in (self.fake_tailscale / "calls.jsonl").read_text().splitlines() if line]
        except OSError:
            return []

    def snapshot(self):
        """The old folder, the home without the board folder, and the board folder's data/."""
        return (tree(self.old), tree(self.home, skip=("Library/Application Support/Facilitator",)),
                tree(self.board / "data"))

    # ---- what every move leaves ------------------------------------------------------

    def check_moved(self, done, before):
        old_before, home_before, _ = before
        out = done.stdout + done.stderr
        self.assertEqual(done.returncode, 0, out)
        steps = ["1. Finding your board", "You already have a Facilitator board on this Mac. Setup moves it into the app.",
                 f"✓ Found your board in {self.old}.", "2. Stopping your board", "✓ Your board is stopped.",
                 "3. Copying your cards and settings", "✓ Put them in the app's board folder and checked each one again.",
                 "4. Command and skill", "✓ The facilitator command in your terminal now opens the app's board.",
                 "✓ Your agents now use the Facilitator skill from the app.", MOVED, "Starting the board"]
        at = -1
        for step in steps:
            found = done.stdout.find(step, at + 1)
            self.assertGreater(found, at, f"{step!r} missing or out of order in:\n{out}")
            at = found
        self.assertNotRegex(out, r"Your plan|\(y.\/.n\)|⚠")

        # every file of the old data/ but its Python, its lock and the marker, with its SHA-256
        data, new = self.old / "data", self.board / "data"
        carried = {rel: sha for rel, (kind, sha) in tree(data, skip=(".venv",)).items()
                   if kind == "file" and rel not in NOT_CARRIED}
        copied = re.search(r"✓ Copied (\d+) files \(", done.stdout)
        self.assertIsNotNone(copied, done.stdout)
        self.assertEqual(int(copied.group(1)), len(carried), sorted(carried))
        record = json.loads((new / ".moved-from.json").read_text())
        self.assertEqual(record["old"], str(self.old))
        self.assertEqual(record["board"], str(self.board))
        self.assertEqual(record["files"], carried)
        rewritten = (".facilitator-skills.json", ".facilitator-statusline.json")
        for rel, sha in carried.items():
            if rel not in rewritten:
                self.assertEqual(sha256(new / rel), sha, rel)
        for name in ("state.json", "transcript.jsonl", "settings.json", "run.config.json", f"uploads/{UPLOAD}"):
            self.assertIn(name, carried)
        self.assertEqual(json.loads((new / "state.json").read_text()), json.loads((data / "state.json").read_text()))
        self.assertFalse((new / "server.lock").exists(), "the old board's lock was carried")
        setup = json.loads((new / ".facilitator-app-setup.json").read_text())
        self.assertEqual(setup["moved_from"], str(self.old))

        # the old folder: as it was, plus the marker naming the board folder
        old_after = tree(self.old)
        expected = {"data/.moved-to-app.json": "added"}
        if "saved" in self.board_log.read_text():
            expected["data/state.json"] = "changed"   # the old board's own last save as it stopped
        self.assertEqual(changes(old_before, old_after), expected)
        marker = json.loads((data / ".moved-to-app.json").read_text())
        self.assertEqual(marker["board"], str(self.board))
        self.assertEqual(marker["moved_at"], record["moved_at"])

        # the home: the three links lead into the board folder, and the status line is gone
        self.assertEqual(os.readlink(self.command_link), str(self.board / "facilitator-command"))
        skill = str(self.board / ".agents" / "skills" / "facilitator")
        for link in self.skill_links:
            self.assertEqual(os.readlink(link), skill, link)
        skills = json.loads((new / ".facilitator-skills.json").read_text())
        self.assertEqual(sorted(skills["links"]), sorted(str(link) for link in self.skill_links))
        self.assertEqual({entry["target"] for entry in skills["links"].values()}, {skill})
        self.assertFalse((new / ".facilitator-statusline.json").exists())
        self.assertEqual(json.loads(self.settings.read_text()), json.loads(self.settings_before))
        self.assertNotIn("claude-statusline.py", self.settings.read_text())
        self.assertEqual(changes(home_before, tree(self.home, skip=("Library/Application Support/Facilitator",))),
                         {".local/share/facilitator/bin/facilitator": "changed",
                          ".claude/skills/facilitator": "changed", ".agents/skills/facilitator": "changed",
                          ".claude/settings.json": "changed"})
        self.assertIn("# >>> Facilitator installer >>>", (self.home / ".zshrc").read_text(),
                      "the PATH block stays: the command link it puts on PATH is the same")

        # Tailscale was only read, and nothing was opened
        for call in self.tailscale_calls():
            self.assertIn(call, (["status", "--json"], ["serve", "status", "--json"]))
        self.assertFalse([line for line in self.logged() if line.startswith("open")], self.logged())

        # the check the app makes at each start for 7 days
        check = self.command("_move-check")
        self.assertEqual(check.returncode, 0, check.stderr)
        answer = json.loads(check.stdout)
        self.assertEqual((answer["answer"], answer["old"]), ("ok", str(self.old)), answer)
        self.assertGreater(answer["days_left"], 6.9)

    # ---- the cases ---------------------------------------------------------------------

    def test_a_running_old_board_is_stopped_then_moved_and_the_board_starts_from_it(self):
        self.start_old_board()
        look = self.command("_old-board")
        self.assertEqual((look.returncode, look.stdout.strip()), (0, str(self.old)), look.stderr)
        before = self.snapshot()
        done = self.setup_box()
        self.check_moved(done, before)

        # the old board got one SIGTERM, saved, and its pair is free
        self.assertEqual(self.board_log.read_text().split(), ["listening", "SIGTERM", "saved"])
        self.assertIsNone(self.answers(self.port))
        self.assertIn("m5", {b["id"] for b in json.loads((self.board / "data" / "state.json").read_text())["boxes"]},
                      "the copy was made before the old board's last save")
        # v0.3.72's stop could not ask Chrome, so no window was asked about or closed
        self.assertEqual(self.logged(), [])

        # a second time: no board to move, and nothing changes
        after = tree(self.board / "data")
        look = self.command("_old-board")
        self.assertEqual((look.returncode, look.stdout), (0, ""), look.stderr)
        again = self.setup_box()
        self.assertEqual(again.returncode, 1, again.stdout + again.stderr)
        self.assertIn("1. Your plan", again.stdout)
        self.assertNotIn("Finding your board", again.stdout)
        self.assertIn("No answer was read. Nothing was changed.", again.stderr)
        twice = self.command("_move-from", str(self.old), "--steps")
        self.assertEqual(twice.returncode, 1, twice.stdout + twice.stderr)
        self.assertIn("This board already holds cards", twice.stdout + twice.stderr)
        self.assertNotIn("Stopping your board", twice.stdout)
        self.assertEqual(tree(self.board / "data"), after)
        self.assertEqual(self.logged(), [], "nothing was stopped again")

        # the board starts from the moved data, on the moved port. It runs on this test's
        # own Python, which has the board's packages; the board folder's data/.venv here is
        # made from a Python without them, where the app's copy of its Python carries them
        env = dict(self.env, FACILITATOR_TEST_PORT=str(self.port), FACILITATOR_POSTHOG_ENDPOINT="http://127.0.0.1:9/")
        server = self.spawn([sys.executable, "-B", str(self.board / "app" / "server.py")],
                            self.board / "app", env, self.root / "board.err")
        up = until(lambda: (self.answers(self.port) or (None,))[0] == 200, 40)
        self.assertTrue(up, (self.root / "board.err").read_text()[-3000:])
        state = json.loads(self.answers(self.port)[1])
        self.assertEqual({b["id"] for b in state["boxes"]}, {"m1", "m2", "m3", "m5"})
        self.assertEqual({b["id"]: b["title"] for b in state["boxes"]}["m1"], "Plan the garden beds")
        self.assertEqual({b["id"]: b.get("project") for b in state["boxes"]}["m2"], "orchard")
        thread = json.loads(self.answers(self.port, "/thread?box=m1")[1])
        self.assertEqual([m["text"] for m in thread["messages"]], [ROWS[0]["text"], ROWS[1]["text"]])
        self.assertEqual(self.answers(self.port, "/uploads/" + UPLOAD), (200, PICTURE))
        values = json.loads(self.answers(self.port, "/settings")[1])["values"]
        self.assertEqual((values.get("usagecounts"), values.get("updatecheck"), values.get("theme")), ("0", "0", "dark"))
        server.terminate()
        server.wait(timeout=20)

    def test_a_stopped_old_board_is_moved_and_a_wrapped_status_line_is_given_back(self):
        self.assertIn("echo my own line", self.settings.read_text())
        before = self.snapshot()
        done = self.setup_box()
        self.check_moved(done, before)
        self.assertEqual(self.settings.read_text(), self.settings_before, "the person's own status line came back as it was")
        self.assertEqual(self.board_log.read_text(), "", "no old board ran")
        # the old stop could not look for the board's window, so the window was left open
        self.assertEqual(self.logged(), [])

    def test_an_old_board_that_will_not_stop_leaves_everything_as_it_was_until_try_again(self):
        stubborn = self.start_old_board("stubborn")
        before = self.snapshot()
        done = self.setup_box()
        out = done.stdout + done.stderr
        self.assertEqual(done.returncode, 1, out)
        self.assertIn("2. Stopping your board", done.stdout)
        self.assertNotIn("3. Copying", done.stdout)
        self.assertRegex(done.stderr, rf"⚠ The old board in {re.escape(str(self.old))} could not be stopped: stop: "
                                      rf"the server on {self.port} had not let go")
        self.assertEqual(self.board_log.read_text().split(), ["listening", "SIGTERM"])
        self.assertIsNotNone(self.answers(self.port), "the old board is still running")
        self.assertEqual(self.snapshot(), before, "nothing changed in the old folder, the home or the board folder")
        # the person ends the old board; Try again runs the setup again and moves it
        stubborn.kill()
        stubborn.wait(timeout=10)
        self.assertTrue(until(lambda: self.answers(self.port) is None, 10))
        before = self.snapshot()
        self.check_moved(self.setup_box(), before)


if __name__ == "__main__":
    unittest.main()
