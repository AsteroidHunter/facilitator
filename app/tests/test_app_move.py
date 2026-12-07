"""The move of an old cloned Facilitator's board into the app's board folder
(app_move.py, `facilitator _move-from`, `facilitator _move-check`).

Everything here happens in a temporary folder with a fake HOME, and every path
has a space in it. The old clone is a fixture with cards, attachments, a phone
sign-in, an agent key and a port other than 8877, and the links, skill record
and Claude Code status line entry of an older install; its `facilitator stop` is a stand-in that only
writes down that it ran. Nothing real is read, stopped, marked or moved.

  move      the old board is stopped once; every copied file has the SHA-256 it
            had; the Python and the Chrome window's passes are not carried;
            the command link and both skill links now lead to the board folder;
            the status line entry the old install added is taken out, as
            uninstall takes it out, and one added by hand that runs the old
            folder's script alone or wrapping one command too; one it cannot
            take out is left with nothing said; the old folder is byte for
            byte as before plus one marker file
  refuse    a second run, an old folder mid-move, a board folder that already
            holds cards, a developer install and a folder with no cards
  uno       a Facilitator Uno board folder is never moved (W6); a Uno board
            takes only the cloned folder its uno.json names, a developer
            install, through a link to it too; every other folder is refused,
            another developer install with exit 3 as on every board; on an
            account with no status line, Claude Code's settings stay as they
            are, and none are made
  find      the old folder is found through the command link or a skill link
  marker    the old folder's own new code will not start a board with it
  check     ok, due after 7 days, and fail for a changed file, a missing
            marker, a missing card and a record that already failed; a card in
            the Bin or deleted for good since is not missing
  decide    the pure rule behind the check's answer

    python3 -m unittest tests/test_app_move.py
"""

import hashlib
import importlib.machinery
import importlib.util
import io
import json
import os
import shlex
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))
import app_move  # noqa: E402
import data_folder  # noqa: E402
import uno  # noqa: E402

CARDS = [{"id": "m1", "title": "first"}, {"id": "m2", "title": "second"}, {"id": "m3", "title": "third"}]


def tree(root):
    """{relative path: (kind, sha256 or link text, mode)} of everything under root."""
    found = {}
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


class Fixture:
    def __init__(self):
        self.dir = Path(os.path.realpath(tempfile.mkdtemp(prefix="facilitator app move ")))
        self.home = self.dir / "Fake Home"
        self.old = self.dir / "Old Clone"
        self.board = self.dir / "Application Support" / "Facilitator Board"
        self.stop_log = self.dir / "stops.log"
        self.run_log = self.dir / "runs.log"
        self.env = {"PATH": "/usr/bin:/bin", "HOME": str(self.home)}
        self.make_home()
        self.make_old()
        self.make_board()

    def clean(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def make_home(self):
        (self.home / ".claude").mkdir(parents=True)

    def make_old(self, dev=False):
        old = self.old
        (old / "app").mkdir(parents=True)
        (old / ".agents" / "skills" / "facilitator").mkdir(parents=True)
        (old / ".agents" / "skills" / "facilitator" / "SKILL.md").write_text("---\nname: facilitator\n---\n")
        (old / "facilitator-command").write_text("#!/bin/sh\n")
        (old / "facilitator").write_text(
            "import os, sys\n"
            "if sys.argv[1:] == ['stop']:\n"
            "    open(os.environ['STOP_LOG'], 'a').write(os.getcwd() + '\\n')\n"
            "    print('Board stopped.')\n"
            "if sys.argv[1:] == ['run']:\n"
            "    open(os.environ['RUN_LOG'], 'a').write(os.getcwd() + '\\n')\n"
            "    print('Board started.')\n")
        data = old / "data"
        (data / ".venv" / "bin").mkdir(parents=True)
        (data / ".venv" / "bin" / "python3").symlink_to(sys.executable)
        (data / "uploads" / "m1").mkdir(parents=True)
        (data / "uploads" / "m1" / "photo one.png").write_bytes(bytes(range(256)) * 40)
        (data / "magic-boxes").mkdir()
        (data / "magic-boxes" / "box.json").write_text("{}")
        (data / "state.json").write_text(json.dumps({"boxes": CARDS[:2], "bin": [{"card": CARDS[2], "ts": 1, "at": 0}]}))
        (data / "transcript.jsonl").write_text(json.dumps({"ts": 1, "kind": "msg", "box": "m1", "text": "hi"}) + "\n")
        (data / "settings.json").write_text('{"theme": "dark"}')
        (data / "run.config.json").write_text('{"port": 8123}')
        (data / "bridge-auth.json").write_text('{"phone": "signed in"}')
        (data / "vapid-key.pem").write_text("key")
        (data / "agent.key").write_text("agent secret")
        (data / "agent.curl").write_text("header = agent secret")
        (data / "window-keys.json").write_text('["chrome pass"]')
        (data / "server.lock").write_text("123")
        (data / "logs").mkdir()
        (data / "logs" / "board-2026-11-01.log").write_text("line\n")
        if dev:
            (data / ".facilitator-install.json").write_text(json.dumps({".venv": "directory", "tests/node_modules": "directory"}))
        # an install's links and records, all leading into the old folder
        bin_dir = self.home / ".local" / "share" / "facilitator" / "bin"
        bin_dir.mkdir(parents=True)
        (bin_dir / "facilitator").symlink_to(old / "facilitator-command")
        skill = old / ".agents" / "skills" / "facilitator"
        links = {}
        for host in (".claude", ".agents"):
            (self.home / host / "skills").mkdir(parents=True, exist_ok=True)
            link = self.home / host / "skills" / "facilitator"
            link.symlink_to(skill)
            stat = link.lstat()
            links[str(link)] = {"target": str(skill), "dev": stat.st_dev, "ino": stat.st_ino,
                                "ctime_ns": stat.st_ctime_ns, "parent": str(link.parent.resolve())}
        (data / ".facilitator-skills.json").write_text(json.dumps({"version": 1, "links": links, "dirs": {}}))
        python = data / ".venv" / "bin" / "python3"
        script = old / "app" / "claude-statusline.py"
        command = f"'{python}' '{script}'"
        self.settings = self.home / ".claude" / "settings.json"
        self.settings.write_text(json.dumps({"model": "x", "statusLine": {"type": "command", "command": command}}, indent=2) + "\n")
        (data / ".facilitator-statusline.json").write_text(json.dumps({
            "version": 1, "settings": str(self.settings), "script": str(script), "created": False,
            "original": None, "entry": {"type": "command", "command": command}}))
        (data / "desktop-app.json").write_text(json.dumps({"bundle": "/Applications/Facilitator.app", "note": str(old / "x")}))

    def make_board(self):
        board = self.board
        (board / "app").mkdir(parents=True)
        for path in APP.glob("*.py"):
            shutil.copy2(path, board / "app" / path.name)
        shutil.copy2(APP / "facilitator", board / "app" / "facilitator")
        shutil.copy2(APP.parent / "facilitator-command", board / "facilitator-command")
        (board / "facilitator-command").chmod(0o755)
        (board / "program.json").write_text(json.dumps({"layout": "app", "version": "0.0.0", "files": {}}))
        skill = board / ".agents" / "skills" / "facilitator"
        skill.mkdir(parents=True)
        (skill / "SKILL.md").write_text("---\nname: facilitator\n---\n")
        (board / "data" / ".venv" / "bin").mkdir(parents=True)
        (board / "data" / ".venv" / "bin" / "python3").symlink_to(sys.executable)

    def run(self, *args, board=None, extra=None):
        env = dict(self.env, STOP_LOG=str(self.stop_log), RUN_LOG=str(self.run_log), **(extra or {}))
        board = board or self.board
        return subprocess.run([sys.executable, str(board / "app" / "facilitator"), *args],
                              capture_output=True, text=True, env=env, cwd=str(self.dir), timeout=120)

    def move(self):
        return self.run("_move-from", str(self.old))


class MoveTest(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.clean)

    def test_move(self):
        f = self.f
        before = tree(f.old)
        done = f.move()
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
        self.assertEqual(done.stdout.strip(), "Your cards and settings are now in the Facilitator app!")
        # the old board was stopped, once, by the old folder's own command
        self.assertEqual(f.stop_log.read_text().splitlines(), [str(f.old)])
        # the old folder is as it was, plus the marker
        after = tree(f.old)
        marker = "data/" + data_folder.APP_MARKER
        self.assertEqual(set(after) - set(before), {marker})
        self.assertEqual({k: v for k, v in after.items() if k != marker}, before)
        # every file copied has the hash it had; the Python and the Chrome passes did not come
        data = f.board / "data"
        record = json.loads((data / ".moved-from.json").read_text())
        self.assertEqual(record["old"], str(f.old))
        self.assertAlmostEqual(record["moved_at"], time.time(), delta=60)
        self.assertIn("uploads/m1/photo one.png", record["files"])
        self.assertIn("state.json", record["files"])
        rewritten = (".facilitator-skills.json", "desktop-app.json")
        for rel, digest in record["files"].items():
            if rel == ".facilitator-statusline.json":
                continue    # taken out with the entry it recorded (below)
            same = hashlib.sha256((data / rel).read_bytes()).hexdigest() == digest
            self.assertEqual(same, rel not in rewritten, rel)   # the record keeps the old file's hash
        self.assertEqual(len(record["files"]), len([k for k, v in before.items()
                                                    if k.startswith("data/") and v[0] != "dir" and ".venv" not in k
                                                    and not k.endswith(("window-keys.json", "server.lock"))]))
        self.assertFalse((data / "window-keys.json").exists())
        self.assertFalse((data / "server.lock").exists())
        self.assertEqual(json.loads((data / "run.config.json").read_text())["port"], 8123)
        self.assertTrue((data / ".venv" / "bin" / "python3").is_symlink())
        # the links lead to the board folder
        self.assertEqual(os.readlink(f.home / ".local/share/facilitator/bin/facilitator"), str(f.board / "facilitator-command"))
        skill = str(f.board / ".agents/skills/facilitator")
        for host in (".claude", ".agents"):
            self.assertEqual(os.readlink(f.home / host / "skills/facilitator"), skill)
        skills = json.loads((data / ".facilitator-skills.json").read_text())
        self.assertEqual({entry["target"] for entry in skills["links"].values()}, {skill})
        for link, entry in skills["links"].items():
            self.assertEqual(Path(link).lstat().st_ino, entry["ino"])
        # the status line entry the old folder's install added is taken out, as uninstall does, and its record
        self.assertEqual(json.loads(f.settings.read_text()), {"model": "x"})
        self.assertFalse((data / ".facilitator-statusline.json").exists())
        self.assertNotIn("statusline_not_changed", json.loads((data / ".moved-from.json").read_text()))
        # desktop-app.json: the path inside the old folder follows, another stays
        app = json.loads((data / "desktop-app.json").read_text())
        self.assertEqual(app, {"bundle": "/Applications/Facilitator.app", "note": str(f.board / "x")})
        self.assertTrue((data / ".facilitator-app-setup.json").is_file())
        self.assertFalse((data / app_move.STAGING).exists())
        # and the check, just after, is ok with about 7 days to go
        answer = json.loads(f.run("_move-check").stdout)
        self.assertEqual(answer["answer"], "ok", answer)
        self.assertAlmostEqual(answer["days_left"], 7, delta=0.1)

    def test_a_file_both_sides_have_and_a_backups_folder_move_cleanly(self):
        f = self.f
        (f.old / "data" / "backups").mkdir()
        (f.old / "data" / "backups" / "from-old.json").write_text("old backup")
        board = f.board / "data"
        (board / "backups").mkdir()
        (board / "backups" / "own.json").write_text("the app's own")
        (board / "settings.json").write_text('{"theme": "app default"}')
        (board / "logs").mkdir()
        (board / "logs" / "app.log").write_text("app")
        done = f.move()
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
        self.assertEqual((board / "backups" / "from-old.json").read_text(), "old backup")
        self.assertEqual((board / "backups" / "own.json").read_text(), "the app's own")
        self.assertEqual((board / "logs" / "app.log").read_text(), "app")
        self.assertEqual((board / "logs" / "board-2026-11-01.log").read_text(), "line\n")
        self.assertEqual((board / "settings.json").read_text(), '{"theme": "dark"}')
        # what the move replaced is kept, not deleted
        kept = [p for p in (board / ".moving-from-aside").rglob("settings.json")]
        self.assertEqual([p.read_text() for p in kept], ['{"theme": "app default"}'])
        record = json.loads((board / ".moved-from.json").read_text())
        self.assertIn("backups/from-old.json", record["files"])
        self.assertEqual(json.loads(f.run("_move-check").stdout)["answer"], "ok")

    def test_no_marker_until_the_copy_is_whole_and_a_cut_off_move_can_run_again(self):
        f = self.f
        # a copy that does not match stops the move before the record or the marker
        real = data_folder.copy_entry
        def broken(src, dst):
            real(src, dst)
            if str(src).endswith("settings.json"):
                Path(dst).write_text("tampered")
        data_folder.copy_entry = broken
        try:
            with self.assertRaises(app_move.Refused):
                app_move.move_from(f.old, f.board, statusline=None)
        finally:
            data_folder.copy_entry = real
        self.assertFalse((f.old / "data" / data_folder.APP_MARKER).exists())
        self.assertFalse((f.board / "data" / ".moved-from.json").exists())
        self.assertFalse((f.board / "data" / "state.json").exists())
        # cut off after the marker and before state.json lands: run again
        self.assertEqual(f.move().returncode, 0)
        (f.board / "data" / "state.json").unlink()
        again = f.move()
        self.assertEqual(again.returncode, 0, again.stderr)
        self.assertTrue((f.board / "data" / "state.json").is_file())

    def test_a_status_line_that_cannot_be_taken_out_is_left_and_nothing_is_said(self):
        f = self.f
        broken = '{"statusLine": {"command": "' + str(f.old) + '/app/claude-statusline.py" BROKEN'
        f.settings.write_text(broken)
        done = f.move()
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.strip().splitlines(), ["Your cards and settings are now in the Facilitator app!"])
        self.assertNotIn("status line", done.stdout + done.stderr)
        self.assertEqual(f.settings.read_text(), broken)
        record = json.loads((f.board / "data" / ".moved-from.json").read_text())
        self.assertNotIn("statusline_not_changed", record)
        # a move that took it out says the same one line
        g = Fixture()
        self.addCleanup(g.clean)
        self.assertEqual(g.move().stdout.strip().splitlines(), ["Your cards and settings are now in the Facilitator app!"])

    def test_a_status_line_added_by_hand_that_runs_the_old_script_is_taken_out(self):
        f = self.f
        (f.old / "data" / ".facilitator-statusline.json").unlink()     # no install record of it
        script = shlex.quote(str(f.old / "app" / "claude-statusline.py"))
        f.settings.write_text(json.dumps({"model": "x", "statusLine": {
            "type": "command", "command": f"python3 {script} 'echo mine'", "padding": 1}}, indent=2) + "\n")
        done = f.move()
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.strip().splitlines(), ["Your cards and settings are now in the Facilitator app!"])
        self.assertEqual(json.loads(f.settings.read_text()),
                         {"model": "x", "statusLine": {"type": "command", "command": "echo mine", "padding": 1}})
        # alone, it is taken out; one running another folder's script is left as it is
        for alone in (True, False):
            g = Fixture()
            self.addCleanup(g.clean)
            (g.old / "data" / ".facilitator-statusline.json").unlink()
            ours = shlex.quote(str(g.old / "app" / "claude-statusline.py"))
            command = f"python3 {ours}" if alone else "python3 /elsewhere/app/claude-statusline.py"
            text = json.dumps({"model": "x", "statusLine": {"type": "command", "command": command}}, indent=2) + "\n"
            g.settings.write_text(text)
            self.assertEqual(g.move().returncode, 0)
            if alone:
                self.assertEqual(json.loads(g.settings.read_text()), {"model": "x"})
            else:
                self.assertEqual(g.settings.read_text(), text)

    def test_second_run_refuses_and_changes_nothing(self):
        f = self.f
        self.assertEqual(f.move().returncode, 0)
        old, board = tree(f.old), tree(f.board)
        again = f.move()
        self.assertEqual(again.returncode, 1)
        self.assertIn("already holds cards", again.stderr)
        self.assertEqual((tree(f.old), tree(f.board)), (old, board))
        self.assertEqual(len(f.stop_log.read_text().splitlines()), 1)

    def test_refusals_stop_before_the_old_board_is_touched(self):
        f = self.f
        cases = []
        (f.old / "data" / ".moving").write_text("{}")
        cases.append(("part way", f.move()))
        (f.old / "data" / ".moving").unlink()
        (f.board / "data" / "state.json").write_text("{}")
        cases.append(("already holds cards", f.move()))
        (f.board / "data" / "state.json").unlink()
        (f.old / "data" / "state.json").unlink()
        cases.append(("no data/state.json", f.move()))
        for words, done in cases:
            self.assertEqual(done.returncode, 1, words)
            self.assertIn(words, done.stderr)
        self.assertFalse(f.stop_log.exists())
        self.assertFalse((f.old / "data" / data_folder.APP_MARKER).exists())
        self.assertEqual(f.run("_move-from", str(f.board)).returncode, 1)

    def test_a_developer_install_is_skipped(self):
        f = self.f
        shutil.rmtree(f.dir / "Old Clone")
        shutil.rmtree(f.home)
        f.make_home()
        f.make_old(dev=True)
        self.assertIsNone(app_move.find_old_clone(f.board, f.home))
        done = f.move()
        self.assertEqual(done.returncode, 3)
        self.assertIn("developer install", done.stderr)
        self.assertFalse(f.stop_log.exists())
        self.assertFalse((f.old / "data" / data_folder.APP_MARKER).exists())
        # recorded node and npm count too
        (f.old / "data" / ".facilitator-install.json").unlink()
        (f.old / "data" / "desktop-app.json").write_text('{"node": "/x/node"}')
        self.assertTrue(app_move.is_dev_install(f.old))

    def test_the_command_only_runs_in_the_app_folder(self):
        f = self.f
        (f.board / "program.json").unlink()
        done = f.move()
        self.assertNotEqual(done.returncode, 0)
        self.assertFalse(f.stop_log.exists())

    def test_find_old_clone(self):
        f = self.f
        self.assertEqual(app_move.find_old_clone(f.board, f.home), f.old)
        (f.home / ".local/share/facilitator/bin/facilitator").unlink()
        self.assertEqual(app_move.find_old_clone(f.board, f.home), f.old)   # through a skill link
        for host in (".claude", ".agents"):
            (f.home / host / "skills/facilitator").unlink()
        self.assertIsNone(app_move.find_old_clone(f.board, f.home))
        (f.home / ".local/share/facilitator/bin/facilitator").symlink_to(f.board / "facilitator-command")
        self.assertIsNone(app_move.find_old_clone(f.board, f.home))         # the board folder is not an old one

    def test_the_marked_old_folder_will_not_start(self):
        f = self.f
        clone = f.dir / "Marked Clone"
        shutil.copytree(f.board, clone, symlinks=True)
        (clone / "program.json").unlink()
        (clone / "data" / data_folder.APP_MARKER).write_text("{}")
        for command in ("run", "restart"):
            done = f.run(command, board=clone)
            self.assertNotEqual(done.returncode, 0, command)
            self.assertIn("This board moved into the Facilitator app. Open the app to resume working on your projects.", done.stderr)
        self.assertIn("moved into the Facilitator app", " ".join(data_folder.moved_to_app(clone)))
        self.assertIsNone(data_folder.moved_to_app(f.board))


MOVED = "Your cards and settings are now in the Facilitator app!"
# the specified words (W6), exactly
W6 = "{} is a Facilitator Uno board, so it was not moved."


class UnoMoveTest(unittest.TestCase):
    """The move into a Facilitator Uno board (its uno.json names a cloned folder),
    and of one."""

    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.clean)

    def as_developer_install(self):
        f = self.f
        shutil.rmtree(f.old)
        shutil.rmtree(f.home)
        f.make_home()
        f.make_old(dev=True)

    def refused_untouched(self, done, code, line):
        f = self.f
        self.assertEqual(done.returncode, code, done.stderr + done.stdout)
        self.assertEqual(done.stderr.strip(), line)
        self.assertFalse(f.stop_log.exists())
        self.assertFalse((f.old / "data" / data_folder.APP_MARKER).exists())
        self.assertFalse((f.board / "data" / "state.json").exists())

    def test_a_uno_board_is_never_moved(self):
        f = self.f
        uno.write_record(f.old, f.dir / "Some Clone")
        (f.old / "program.json").write_text(json.dumps({"layout": "app", "version": "0.0.0", "files": {}}))
        before = tree(f.old)
        self.refused_untouched(f.move(), 1, W6.format(f.old))
        self.assertEqual(tree(f.old), before)
        # a Uno board refuses one too, its own cloned folder named or not
        uno.write_record(f.board, f.old)
        self.refused_untouched(f.move(), 1, W6.format(f.old))
        self.assertEqual(tree(f.old), before)

    def test_a_uno_board_takes_its_own_cloned_folder_a_developer_install(self):
        f = self.f
        self.as_developer_install()
        uno.write_record(f.board, f.old)
        before = tree(f.old)
        # named through a link, as a person may type it: real paths are compared
        link = f.dir / "Link to the clone"
        link.symlink_to(f.old)
        done = f.run("_move-from", str(link))
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
        self.assertEqual(done.stdout.strip(), MOVED)
        self.assertEqual(f.stop_log.read_text().splitlines(), [str(f.old)])
        marker = "data/" + data_folder.APP_MARKER
        self.assertEqual(set(tree(f.old)) - set(before), {marker})
        self.assertEqual({k: v for k, v in tree(f.old).items() if k != marker}, before)
        self.assertEqual(json.loads((f.board / "data" / ".moved-from.json").read_text())["old"], str(f.old))
        self.assertEqual(json.loads(f.run("_move-check").stdout)["answer"], "ok")

    def test_a_uno_board_refuses_every_other_folder(self):
        f = self.f
        other = f.dir / "Second Clone"
        uno.write_record(f.board, other)
        self.refused_untouched(f.move(), 1, f"Facilitator Uno is set up for {other}, so {f.old} was not moved.")
        # another developer install is refused as on every board
        self.as_developer_install()
        done = f.move()
        self.refused_untouched(done, 3, f"{f.old} is a developer install, which keeps running from its folder, so it was not moved.")
        # and on a board that is no Uno board, a developer install still is
        (f.board / uno.RECORD).unlink()
        self.refused_untouched(f.move(), 3, f"{f.old} is a developer install, which keeps running from its folder, so it was not moved.")

    def test_with_no_status_line_claude_codes_settings_stay_as_they_are(self):
        f = self.f
        (f.old / "data" / ".facilitator-statusline.json").unlink()
        text = '{\n  "model": "x",\n  "env": {"K": "x\\u00e9y"}\n}\n'
        f.settings.write_text(text)
        uno.write_record(f.board, f.old)
        done = f.move()
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
        self.assertEqual(f.settings.read_text(), text)
        # and with no settings file at all, none is made
        g = Fixture()
        self.addCleanup(g.clean)
        (g.old / "data" / ".facilitator-statusline.json").unlink()
        g.settings.unlink()
        uno.write_record(g.board, g.old)
        self.assertEqual(g.move().returncode, 0)
        self.assertFalse(os.path.lexists(g.settings))
        self.assertEqual(os.listdir(g.home / ".claude"), ["skills"])


# what each stage looks like when it is told: run in a child on the fixture's HOME, so
# shell_integration's links are the fake home's, never this account's
SAY_PROBE = """import json, os, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import app_move
old, board, stops = Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
link = Path.home() / ".local" / "share" / "facilitator" / "bin" / "facilitator"
told = []
def say(kind, *words):
    told.append({"kind": kind, "words": [w if isinstance(w, (int, list)) else str(w) for w in words],
                 "stopped": stops.exists(), "staging": (board / "data" / app_move.STAGING).exists(),
                 "state": (board / "data" / "state.json").exists(), "link": os.readlink(link),
                 "marker": (board / "data" / app_move.SETUP).exists()})
app_move.move_from(old, board, say=say)
print(json.dumps(told))
"""


class StepsTest(unittest.TestCase):
    """The move's steps as the app's setup window shows them (`_move-from <old> --steps`)."""

    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.clean)

    def steps(self, *extra):
        return self.f.run("_move-from", str(self.f.old), "--steps", *extra)

    def test_each_stage_is_told_in_order_as_it_runs(self):
        f = self.f
        env = dict(f.env, STOP_LOG=str(f.stop_log))
        done = subprocess.run([sys.executable, "-c", SAY_PROBE, str(f.board / "app"), str(f.old), str(f.board), str(f.stop_log)],
                              capture_output=True, text=True, env=env, timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr)
        told = json.loads(done.stdout)
        self.assertEqual([t["kind"] for t in told], ["stopping", "stopped", "copying", "copied", "placed", "linking", "linked", "moved"])
        at = {t["kind"]: t for t in told}
        old_link, new_link = str(f.old / "facilitator-command"), str(f.board / "facilitator-command")
        # told before its stage runs, or once it is done, never ahead of what happened
        self.assertEqual((at["stopping"]["stopped"], at["stopped"]["stopped"]), (False, True))
        self.assertEqual((at["copying"]["staging"], at["copied"]["staging"], at["copied"]["state"]), (False, True, False))
        self.assertEqual((at["placed"]["state"], at["placed"]["staging"], at["placed"]["link"]), (True, False, old_link))
        self.assertEqual((at["linking"]["link"], at["linked"]["link"]), (old_link, new_link))
        self.assertFalse(at["linked"]["marker"])
        self.assertTrue(at["moved"]["marker"])
        record = json.loads((f.board / "data" / ".moved-from.json").read_text())
        size = sum(os.lstat(f.old / "data" / rel).st_size for rel in record["files"])
        self.assertEqual(at["copied"]["words"], [len(record["files"]), size])
        self.assertEqual(sorted(line.split(" at ")[0] for line in at["linked"]["words"][0]),
                         ["Command linked", "Skill linked", "Skill linked"])

    def test_the_steps_show_two_to_four_then_the_moved_line(self):
        f = self.f
        done = self.steps()
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
        self.assertEqual(done.stderr, "")
        record = json.loads((f.board / "data" / ".moved-from.json").read_text())
        size = sum(os.lstat(f.old / "data" / rel).st_size for rel in record["files"])
        self.assertLess(size, 1024 * 1024)
        self.assertEqual(done.stdout, (
            "\n2. Stopping your board\n──────────────────────\n\n"
            "✓ Your board is stopped.\n"
            "\n3. Copying your cards and settings\n──────────────────────────────────\n\n"
            f"✓ Copied {len(record['files'])} files ({size / 1024:.1f} KB) and checked each one.\n"
            "✓ Put them in the app's board folder and checked each one again.\n"
            "\n4. Command and skill\n────────────────────\n\n"
            "✓ The facilitator command in your terminal now opens the app's board.\n"
            "✓ Your agents now use the Facilitator skill from the app.\n"
            "\n✦ Your cards and settings are now in the Facilitator app!\n"))
        # the move is the same one: stopped once, links and marker in place
        self.assertEqual(f.stop_log.read_text().splitlines(), [str(f.old)])
        self.assertEqual(os.readlink(f.home / ".local/share/facilitator/bin/facilitator"), str(f.board / "facilitator-command"))
        self.assertEqual(json.loads((f.board / "data" / ".facilitator-app-setup.json").read_text())["moved_from"], str(f.old))

    def test_links_that_were_not_changed_are_said_in_one_line(self):
        f = self.f
        # the links lead into the old folder by another path, so the move leaves them as they are
        detour = f.dir / "Detour"
        detour.symlink_to(f.old)
        for link, target in ((f.home / ".local/share/facilitator/bin/facilitator", detour / "facilitator-command"),
                             (f.home / ".claude/skills/facilitator", detour / ".agents/skills/facilitator"),
                             (f.home / ".agents/skills/facilitator", detour / ".agents/skills/facilitator")):
            link.unlink()
            link.symlink_to(target)
        done = self.steps()
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn("\n4. Command and skill\n────────────────────\n\n"
                      "⊘ The facilitator command and the agent skill were left as they were.\n\n✦ ", done.stdout)
        self.assertNotIn("✓ The facilitator command", done.stdout)

    def test_a_step_that_cannot_finish_stops_like_the_setup_with_its_reason(self):
        f = self.f
        # the old board will not stop: step 2 is shown, then the stop line, status 1
        (f.old / "facilitator").write_text("import sys\nsys.exit('the old board would not stop')\n")
        done = self.steps()
        self.assertEqual(done.returncode, 1)
        self.assertEqual(done.stdout, "\n2. Stopping your board\n──────────────────────\n\n")
        self.assertEqual(done.stderr, f"⚠ The old board in {f.old} could not be stopped: the old board would not stop\n")
        self.assertFalse((f.board / "data" / "state.json").exists())
        self.assertFalse((f.old / "data" / data_folder.APP_MARKER).exists())
        # a refusal before step 2, under the step that found the board: a blank line, then the stop line
        g = Fixture()
        self.addCleanup(g.clean)
        (g.board / "data" / "state.json").write_text("{}")
        refused = g.run("_move-from", str(g.old), "--steps")
        self.assertEqual(refused.returncode, 1)
        self.assertEqual(refused.stdout, "")
        self.assertEqual(refused.stderr, f"\n⚠ This board already holds cards ({g.board / 'data' / 'state.json'}), so {g.old} was not moved.\n")
        self.assertFalse(g.stop_log.exists())
        # a developer install, which plain _move-from answers with 3, is a stop like any other here
        h = Fixture()
        self.addCleanup(h.clean)
        (h.old / "data" / ".facilitator-install.json").write_text(json.dumps({"tests/node_modules": "directory"}))
        self.assertEqual(h.run("_move-from", str(h.old), "--steps").returncode, 1)

    def test_a_stop_that_fails_without_saying_why_gives_a_plain_reason_and_its_raw_line(self):
        f = self.f
        # the old board's stop ends with 1 and prints nothing: the plain reason, then the
        # raw line under it, which the app's box shows in a code block (plain off a terminal)
        (f.old / "facilitator").write_text("import sys\nsys.exit(1)\n")
        done = self.steps()
        self.assertEqual(done.returncode, 1)
        self.assertEqual(done.stdout, "\n2. Stopping your board\n──────────────────────\n\n")
        self.assertEqual(done.stderr, "⚠ Could not stop your old board.\n  facilitator stop ended with 1.\n")
        self.assertFalse((f.board / "data" / "state.json").exists())
        # the plain command says the same in two lines
        plain = f.move()
        self.assertEqual(plain.returncode, 1)
        self.assertEqual(plain.stderr, "Could not stop your old board.\n  facilitator stop ended with 1.\n")
        # on a terminal the raw line is on the paper colour, a space at each end
        loader = importlib.machinery.SourceFileLoader("move_steps_facilitator", str(f.board / "app" / "facilitator"))
        cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cli)

        class Terminal(io.StringIO):
            def isatty(self):
                return True
        with mock.patch("sys.stdout", new=Terminal()):
            self.assertEqual(cli.code_block("facilitator stop ended with 1."),
                             "\033[48;2;245;244;241m facilitator stop ended with 1. \033[0m")
        with mock.patch("sys.stdout", new=io.StringIO()):
            self.assertEqual(cli.code_block("facilitator stop ended with 1."), "facilitator stop ended with 1.")

    def test_a_stop_that_runs_too_long_or_cannot_start_gives_the_plain_reason_and_a_raw_line(self):
        # the raw line is what happened to the command, never the name of a Python error
        for error, raw in ((subprocess.TimeoutExpired(["facilitator", "stop"], app_move.STOP_SECONDS),
                            f"facilitator stop did not end in {app_move.STOP_SECONDS} seconds."),
                           (PermissionError(13, "Permission denied", "/old/facilitator"),
                            "[Errno 13] Permission denied: '/old/facilitator'")):
            with mock.patch.object(app_move.subprocess, "run", side_effect=error):
                with self.assertRaises(app_move.Refused) as caught:
                    app_move._stop_old_board(self.f.old, self.f.board)
            self.assertEqual((caught.exception.headline, caught.exception.raw, caught.exception.code),
                             ("Could not stop your old board.", raw, 1))
            self.assertNotIn("Expired", caught.exception.raw)

    def test_only_the_steps_word_is_taken(self):
        f = self.f
        done = self.steps("--more")
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("usage: facilitator _move-from <old folder> [--steps]", done.stderr)
        done = f.run("_move-from", str(f.old), "--stepz")
        self.assertIn("usage: facilitator _move-from <old folder> [--steps]", done.stderr)
        self.assertFalse(f.stop_log.exists())


class CheckTest(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.clean)
        self.assertEqual(self.f.move().returncode, 0)
        self.record = json.loads((self.f.board / "data" / ".moved-from.json").read_text())
        self.moved = self.record["moved_at"]

    def check(self, now=None):
        return app_move.move_check(self.f.board, now)

    def set_app_state(self, boxes, bin_=()):
        (self.f.board / "data" / "state.json").write_text(json.dumps({"boxes": boxes, "bin": [{"card": c} for c in bin_]}))

    def test_ok_then_due_after_seven_days(self):
        self.assertEqual(self.check(self.moved + 3600)["answer"], "ok")
        self.assertEqual(self.check(self.moved + 7 * 86400 - 1)["answer"], "ok")
        self.assertEqual(self.check(self.moved + 7 * 86400)["answer"], "due")
        # the person's own new cards and edits in the app change nothing
        self.set_app_state(CARDS + [{"id": "m9"}])
        (self.f.board / "data" / "settings.json").write_text('{"theme": "light"}')
        self.assertEqual(self.check(self.moved + 8 * 86400)["answer"], "due")

    def test_none_without_a_record(self):
        (self.f.board / "data" / ".moved-from.json").unlink()
        self.assertEqual(self.check()["answer"], "none")
        self.assertEqual(json.loads(self.f.run("_move-check").stdout)["answer"], "none")

    def test_a_changed_added_or_missing_file_fails(self):
        old = self.f.old / "data"
        (old / "settings.json").write_text('{"theme": "light"}')
        answer = self.check(self.moved + 8 * 86400)
        self.assertEqual(answer["answer"], "fail")
        self.assertIn("settings.json", answer["reason"])
        (old / "settings.json").write_text('{"theme": "dark"}')
        self.assertEqual(self.check()["answer"], "ok")
        (old / "new.txt").write_text("x")
        self.assertIn("new.txt", self.check()["reason"])
        (old / "new.txt").unlink()
        (old / "uploads/m1/photo one.png").unlink()
        self.assertIn("photo one.png", self.check()["reason"])

    def test_the_marker_and_the_folder_must_still_be_there(self):
        marker = self.f.old / "data" / data_folder.APP_MARKER
        text = marker.read_text()
        marker.unlink()
        self.assertEqual(self.check(self.moved + 9 * 86400)["answer"], "fail")
        marker.write_text(text)
        self.assertEqual(self.check()["answer"], "ok")
        shutil.rmtree(self.f.old)
        self.assertIn("no longer there", self.check()["reason"])

    def test_a_missing_card_fails_unless_it_is_in_the_bin_or_was_deleted_for_good(self):
        self.set_app_state([CARDS[0]])
        self.assertIn("m2", self.check()["reason"])
        self.set_app_state([CARDS[0]], bin_=[CARDS[1]])            # the Bin still holds m2; m3 is missing
        self.assertIn("m3", self.check()["reason"])
        data = self.f.board / "data"
        rows = [{"ts": self.moved - 5, "kind": "expire", "box": "m3", "text": ""}]       # before the move: no
        (data / "transcript.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
        self.assertEqual(self.check()["answer"], "fail")
        rows = [{"ts": self.moved + 5, "kind": "msg", "box": "m3", "text": ""}]          # not a deletion: no
        (data / "transcript.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
        self.assertEqual(self.check()["answer"], "fail")
        rows = [{"ts": self.moved + 5, "kind": "expire", "box": "m3", "text": "third"}]  # deleted for good: yes
        (data / "transcript.jsonl").write_text("garbage\n" + "".join(json.dumps(r) + "\n" for r in rows))
        self.assertEqual(self.check()["answer"], "ok")
        self.set_app_state([CARDS[0]])
        rows.append({"ts": self.moved + 6, "kind": "delete", "box": "m2", "text": "second"})
        (data / "transcript.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
        self.assertEqual(self.check(self.moved + 8 * 86400)["answer"], "due")

    def test_a_failed_record_stays_failed(self):
        path = self.f.board / "data" / ".moved-from.json"
        record = dict(self.record, failed={"reason": "File x changed.", "at": "now"})
        path.write_text(json.dumps(record))
        answer = self.check(self.moved + 30 * 86400)
        self.assertEqual((answer["answer"], answer["reason"]), ("fail", "File x changed."))

    def test_the_check_prints_one_json_line(self):
        done = self.f.run("_move-check")
        self.assertEqual(done.returncode, 0)
        self.assertEqual(len(done.stdout.strip().splitlines()), 1)
        self.assertEqual(json.loads(done.stdout)["answer"], "ok")
        self.assertNotIn("_move", self.f.run("--help").stdout)


class NoteTest(unittest.TestCase):
    """The note the Chrome-version board writes for the app (<profile>/move-from.json, the board
    folder's parent): the folder to move in, found before the links, deleted when it is moved
    and kept, with the reason, when it is not, and the old board started again when the
    move is refused after it was stopped (app_move.py, `facilitator _old-board`, `_move-from`)."""

    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.clean)
        self.note = self.f.board.parent / "move-from.json"
        self.other = self.f.dir / "Other Clone"
        shutil.copytree(self.f.old, self.other, symlinks=True)

    def write_note(self, old=None, **fields):
        self.note.write_text(json.dumps({"version": 1, "old": str(old or self.other), "at": "2026-11-15T10:00:00",
                                         "board_up": True, **fields}))

    def found(self):
        done = self.f.run("_old-board")
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout.strip()

    def test_the_note_names_the_folder_before_the_links_do(self):
        f = self.f
        self.assertEqual(self.found(), str(f.old))      # no note: today's look through the links
        self.write_note()
        self.assertEqual(self.found(), str(self.other))
        self.write_note(failed="an earlier refusal")    # a failed note still names it: Try again moves the same one
        self.assertEqual(self.found(), str(self.other))

    def test_a_note_that_names_nothing_usable_is_passed_over_for_the_links(self):
        f = self.f
        (self.other / "data" / "state.json").unlink()
        self.write_note()
        self.assertEqual(self.found(), str(f.old))       # no cards in it
        (self.other / "data" / "state.json").write_text("{}")
        for name, what in (("a missing folder", lambda: shutil.rmtree(self.other)),
                           ("a developer install", lambda: (self.other / "data" / ".facilitator-install.json")
                            .write_text(json.dumps({"tests/node_modules": "directory"}))),
                           ("a Uno board", lambda: (self.other / "uno.json").write_text("{}")),
                           ("a marker naming another board", lambda: (self.other / "data" / data_folder.APP_MARKER)
                            .write_text(json.dumps({"board": "/elsewhere"})))):
            if name == "a missing folder":
                what()
            else:
                shutil.rmtree(self.other, ignore_errors=True)
                shutil.copytree(f.old, self.other, symlinks=True)
                what()
            self.write_note()
            self.assertEqual(self.found(), str(f.old), name)
        self.write_note(old=f.board)                     # the board folder itself
        self.assertEqual(self.found(), str(f.old))
        self.note.write_text("not json")
        self.assertEqual(self.found(), str(f.old))
        self.note.write_text(json.dumps({"version": 1, "old": 5}))
        self.assertEqual(self.found(), str(f.old))

    def test_a_marker_naming_this_board_is_not_another_board(self):
        (self.other / "data" / data_folder.APP_MARKER).write_text(json.dumps({"board": str(self.f.board)}))
        self.write_note()
        self.assertEqual(self.found(), str(self.other))

    def test_a_move_deletes_the_note_that_names_its_folder_and_keeps_another_folders(self):
        f = self.f
        self.write_note(old=f.old)
        done = f.run("_move-from", str(f.old))
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertFalse(self.note.exists())
        g = Fixture()
        self.addCleanup(g.clean)
        shutil.copytree(g.old, g.dir / "Elsewhere", symlinks=True)
        (g.board.parent / "move-from.json").write_text(json.dumps({"version": 1, "old": str(g.dir / "Elsewhere")}))
        self.assertEqual(g.run("_move-from", str(g.old)).returncode, 0)
        self.assertTrue((g.board.parent / "move-from.json").exists())
        self.assertNotIn("failed", json.loads((g.board.parent / "move-from.json").read_text()))

    def test_a_refusal_writes_the_headline_into_the_note_and_keeps_it(self):
        f = self.f
        (f.board / "data" / "state.json").write_text("{}")
        self.write_note(old=f.old)
        done = f.run("_move-from", str(f.old))
        self.assertEqual(done.returncode, 1)
        headline = done.stderr.strip().splitlines()[0]
        self.assertIn("already holds cards", headline)
        note = json.loads(self.note.read_text())
        self.assertEqual(note["failed"], headline)
        self.assertEqual(note["old"], str(f.old))
        self.assertEqual(note["board_up"], True)
        self.assertFalse(f.run_log.exists())            # refused before the stop: nothing started
        # the app's Try again moves the same folder: the refusal gone, it goes, and the note with it
        (f.board / "data" / "state.json").unlink()
        self.assertEqual(f.run("_move-from", str(f.old)).returncode, 0)
        self.assertFalse(self.note.exists())

    def test_the_steps_route_keeps_the_note_in_step_with_the_move(self):
        f = self.f
        (f.board / "data" / "state.json").write_text("{}")
        self.write_note(old=f.old)
        self.assertEqual(f.run("_move-from", str(f.old), "--steps").returncode, 1)
        self.assertIn("failed", json.loads(self.note.read_text()))
        (f.board / "data" / "state.json").unlink()
        self.assertEqual(f.run("_move-from", str(f.old), "--steps").returncode, 0)
        self.assertFalse(self.note.exists())

    def cut_the_copy(self):
        """A move refused after the old board was stopped and before the marker: one file's copy
        comes out different."""
        real = data_folder.copy_entry

        def broken(src, dst):
            real(src, dst)
            if str(src).endswith("settings.json"):
                Path(dst).write_text("tampered")
        return mock.patch.object(data_folder, "copy_entry", broken)

    def test_a_refusal_after_the_stop_starts_the_old_board_again_when_asked(self):
        f = self.f
        with mock.patch.dict(os.environ, {"STOP_LOG": str(f.stop_log), "RUN_LOG": str(f.run_log)}):
            with self.cut_the_copy():
                with self.assertRaises(app_move.Refused):
                    app_move.move_from(f.old, f.board, restart_old=True)
        self.assertEqual(f.stop_log.read_text().splitlines(), [str(f.old)])
        self.assertEqual(f.run_log.read_text().splitlines(), [str(f.old)])
        self.assertFalse((f.old / "data" / data_folder.APP_MARKER).exists())

    def test_nothing_is_started_without_the_ask_before_the_stop_or_after_the_marker(self):
        f = self.f
        env = {"STOP_LOG": str(f.stop_log), "RUN_LOG": str(f.run_log)}
        with mock.patch.dict(os.environ, env):
            with self.cut_the_copy():
                with self.assertRaises(app_move.Refused):
                    app_move.move_from(f.old, f.board)                       # the download route: as it was
            self.assertFalse(f.run_log.exists())
            (f.board / "data" / "state.json").write_text("{}")
            with self.assertRaises(app_move.Refused):
                app_move.move_from(f.old, f.board, restart_old=True)         # refused before the stop
            self.assertFalse(f.run_log.exists())
            (f.board / "data" / "state.json").unlink()
            real = app_move._put_in_place
            calls = []

            def late(*args):
                calls.append(args[-1])
                if args[-1] is True:                                          # state.json, after the marker
                    raise app_move.Refused("cut after the marker")
                return real(*args)
            with mock.patch.object(app_move, "_put_in_place", late):
                with self.assertRaises(app_move.Refused):
                    app_move.move_from(f.old, f.board, restart_old=True)
            self.assertTrue((f.old / "data" / data_folder.APP_MARKER).exists())
        self.assertFalse(f.run_log.exists())

    def test_the_command_asks_for_the_restart_only_with_a_note_that_names_the_folder_and_says_the_board_was_up(self):
        f = self.f
        loader = importlib.machinery.SourceFileLoader("note_facilitator", str(f.board / "app" / "facilitator"))
        cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cli)
        asked = []
        real = app_move.move_from

        def spy(old, clone, **kwargs):
            asked.append(kwargs.get("restart_old"))
            raise app_move.Refused("refused for the test")
        for note, want in ((dict(old=f.old, board_up=True), True), (dict(old=f.old, board_up=False), False),
                           (dict(old=self.other, board_up=True), False), (None, False)):
            del asked[:]
            if note is None:
                self.note.unlink() if self.note.exists() else None
            else:
                self.write_note(**note)
            with mock.patch.object(app_move, "move_from", spy), self.assertRaises(SystemExit):
                cli.cmd_move_from(["_move-from", str(f.old)])
            self.assertEqual(asked, [want], note)
        self.assertIs(app_move.move_from, real)

    def test_the_jobs_own_files_are_never_copied_nor_watched(self):
        f = self.f
        data = f.old / "data"
        for name in ("app-move.json", "app-move.json.tmp", ".app-move.lock", "app-move-output.txt"):
            (data / name).write_text("the job's")
        (data / ".app-download").mkdir()
        (data / ".app-download" / "image.dmg").write_text("big")
        done = f.move()
        self.assertEqual(done.returncode, 0, done.stderr)
        record = json.loads((f.board / "data" / ".moved-from.json").read_text())
        for name in ("app-move.json", "app-move.json.tmp", ".app-move.lock", "app-move-output.txt", ".app-download"):
            self.assertNotIn(name, record["files"])
            self.assertFalse((f.board / "data" / name).exists(), name)
        # the job goes on writing its state after the move: the seven day check does not mind
        (data / "app-move.json").write_text("moved")
        self.assertEqual(json.loads(f.run("_move-check").stdout)["answer"], "ok")
        sys.path.insert(0, str(APP))
        import app_download
        self.assertEqual({app_download.STATE, app_download.STATE + ".tmp", app_download.LOCK, app_download.OUTPUT,
                          app_download.DOWNLOAD}, set(app_move.JOB_FILES))

    def test_the_boards_run_folder_is_never_copied(self):
        # a socket a killed board left in data/run/, which cannot be copied: bound by its short name from inside the
        # folder, since the fixture's path is longer than a socket's name can be
        f = self.f
        run = f.old / "data" / "run"
        run.mkdir(mode=0o700)
        here = os.getcwd()
        left = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        try:
            os.chdir(run)
            left.bind("board.sock")
        finally:
            os.chdir(here)
            left.close()
        self.assertTrue(stat.S_ISSOCK(os.lstat(run / "board.sock").st_mode))
        done = f.move()
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
        record = json.loads((f.board / "data" / ".moved-from.json").read_text())
        self.assertFalse([name for name in record["files"] if name == "run" or name.startswith("run/")], record["files"])
        self.assertFalse((f.board / "data" / "run").exists())

    def test_not_copied_names_the_socket_modules_folder(self):
        sys.path.insert(0, str(APP))
        import unix_socket
        self.assertIn(unix_socket.FOLDER, app_move.NOT_COPIED)


class DecideTest(unittest.TestCase):
    RECORD = {"old": "/x", "moved_at": 1000.0}

    def test_the_rule(self):
        week = 7 * 86400
        for record, problems, now, want in [
            (None, [], 5, "none"),
            ({}, [], 5, "none"),
            (self.RECORD, [], 1000 + week - 1, "ok"),
            (self.RECORD, [], 1000 + week, "due"),
            (self.RECORD, [], 500, "ok"),                                      # the clock went back
            (self.RECORD, ["bad"], 1000 + week * 2, "fail"),
            (self.RECORD, ["bad"], 1001, "fail"),
            (dict(self.RECORD, failed={"reason": "earlier"}), [], 1001, "fail"),
        ]:
            self.assertEqual(app_move.decide(record, problems, now)[0], want, (record, problems, now))
        self.assertEqual(app_move.decide(self.RECORD, ["bad", "worse"], 1)[1], "bad")


if __name__ == "__main__":
    unittest.main()
