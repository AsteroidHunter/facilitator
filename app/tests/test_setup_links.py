"""The app's setup and the command and skill links an older Facilitator left
(shell_integration.py in app mode), and the look for a board set up earlier
that the app moves in at its first open (`facilitator _old-board`).

Everything happens in a temporary folder holding a board folder laid out as the
app's (under "Application Support", program.json saying "layout": "app") and a
fake HOME. shell_integration.py and the command run from that copy, as the app's
setup runs them, on this Python, with PATH holding only /usr/bin and /bin.

  links     in the app, a command or skill link into a developer's own copy that
            is still there is kept, with one line for the command and one for the
            skill links; a link into a deleted clone or into a clone that is not
            a developer's is pointed at the board folder, the skill links
            recorded as this install's own, so uninstall takes them out; a file,
            a real folder or a link that is not shaped like Facilitator's still
            stops the setup; outside the app every such link stops it as before
  import    shell_integration.py runs without app_move.py beside it outside the
            app, as the copies other tests make hold it
  old board the look finds a clone that is not a developer's through the command
            link or a skill link, and skips a developer install, a folder with
            no data/state.json and links that lead nowhere; it runs only in the
            app's board folder

    python3 -m unittest tests/test_setup_links.py
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
PROGRAM = ["facilitator", "shell_integration.py", "app_move.py", "data_folder.py", "mac_tools.py"]
COMMAND_LINE = ("The facilitator command in your terminal still opens your other Facilitator copy in {}. "
                "This app left it as it was.")
SKILL_LINE = "Your agents still use the Facilitator skill from your other copy in {}. This app left it as it was."


class Setup(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="setup links ")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.home = self.root / "home"
        self.home.mkdir()
        self.board = self.root / "Application Support" / "Facilitator" / "board"
        self.copy_program(self.board, PROGRAM)
        (self.board / "program.json").write_text(json.dumps({"layout": "app"}))
        self.command = self.home / ".local" / "share" / "facilitator" / "bin" / "facilitator"
        self.skills = {"agents": self.home / ".agents" / "skills" / "facilitator",
                       "claude": self.home / ".claude" / "skills" / "facilitator"}

    def copy_program(self, board, names):
        (board / "app").mkdir(parents=True)
        (board / "data").mkdir(mode=0o700)
        for name in names:
            shutil.copy2(APP / name, board / "app" / name)
        (board / "facilitator-command").write_text("#!/bin/sh\n")
        (board / "facilitator-command").chmod(0o755)
        skill = board / ".agents" / "skills" / "facilitator"
        skill.mkdir(parents=True)
        (skill / "SKILL.md").write_text("# skill\n")

    def env(self, in_app=True):
        env = {"HOME": str(self.home), "SHELL": "/bin/zsh", "PATH": "/usr/bin:/bin", "LANG": "en_US.UTF-8"}
        if in_app:
            env["FACILITATOR_INSTALL_FROM_APP"] = "1"
        return env

    def integration(self, operation, in_app=True, board=None):
        board = board or self.board
        words = [operation, "--quiet"] if operation == "install" else [operation]
        return subprocess.run([sys.executable, str(board / "app" / "shell_integration.py"), *words],
                              env=self.env(in_app), cwd=str(board), capture_output=True, text=True, timeout=60)

    def clone(self, name, dev=None, cards=True):
        """A folder shaped like a cloned Facilitator. dev: "record" (its install
        record lists tests/node_modules) or "app" (its desktop-app.json names a
        node and an npm), the two marks of a developer install."""
        folder = self.root / name
        (folder / "data").mkdir(parents=True)
        if cards:
            (folder / "data" / "state.json").write_text(json.dumps({"cards": []}))
        if dev == "record":
            (folder / "data" / ".facilitator-install.json").write_text(json.dumps({"tests/node_modules": True}))
        elif dev == "app":
            (folder / "data" / "desktop-app.json").write_text(json.dumps({"node": "/usr/bin/node", "npm": "/usr/bin/npm"}))
        (folder / ".agents" / "skills" / "facilitator").mkdir(parents=True)
        (folder / ".agents" / "skills" / "facilitator" / "SKILL.md").write_text("# skill\n")
        (folder / "facilitator-command").write_text("#!/bin/sh\n")
        (folder / "facilitator-command").chmod(0o755)
        return folder

    def link_into(self, folder, command=True, skills=("agents", "claude")):
        if command:
            self.command.parent.mkdir(parents=True, exist_ok=True)
            self.command.symlink_to(folder / "facilitator-command")
        for name in skills:
            self.skills[name].parent.mkdir(parents=True, exist_ok=True)
            self.skills[name].symlink_to(folder / ".agents" / "skills" / "facilitator")

    def skill_record(self):
        path = self.board / "data" / ".facilitator-skills.json"
        return json.loads(path.read_text()) if path.exists() else {"links": {}}


class Links(Setup):
    def test_a_developer_install_still_there_keeps_its_links_with_one_line_for_each_kind(self):
        for dev in ("record", "app"):
            with self.subTest(dev=dev):
                folder = self.clone("dev " + dev, dev=dev)
                self.link_into(folder)
                done = self.integration("install")
                self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
                self.assertEqual(done.stdout.count(COMMAND_LINE.format(folder)), 1, done.stdout)
                self.assertEqual(done.stdout.count(SKILL_LINE.format(folder)), 1, done.stdout)
                self.assertEqual(os.readlink(self.command), str(folder / "facilitator-command"))
                for name, link in self.skills.items():
                    self.assertEqual(os.readlink(link), str(folder / ".agents" / "skills" / "facilitator"), name)
                    self.assertNotIn(str(link), self.skill_record()["links"], name)
                for link in [self.command, *self.skills.values()]:
                    link.unlink()

    def test_links_into_a_deleted_clone_are_pointed_here_recorded_and_taken_out_by_uninstall(self):
        self.link_into(self.root / "deleted clone")
        done = self.integration("install")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertNotIn("left it as it was", done.stdout)
        self.assertEqual(os.readlink(self.command), str(self.board / "facilitator-command"))
        skill = str(self.board / ".agents" / "skills" / "facilitator")
        record = self.skill_record()
        for name, link in self.skills.items():
            self.assertEqual(os.readlink(link), skill, name)
            self.assertEqual(record["links"][str(link)]["target"], skill, name)
        self.assertFalse(any(p.name.endswith(".tmp") for p in self.command.parent.iterdir()), "a swap file was left")
        # the links are this install's own now: uninstall takes each of them out
        gone = self.integration("uninstall")
        self.assertEqual(gone.returncode, 0, gone.stdout + gone.stderr)
        for link in [self.command, *self.skills.values()]:
            self.assertFalse(os.path.lexists(link), link)

    def test_links_into_a_clone_that_is_not_a_developers_are_pointed_here(self):
        folder = self.clone("old clone")
        self.link_into(folder)
        done = self.integration("install")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(os.readlink(self.command), str(self.board / "facilitator-command"))
        for name, link in self.skills.items():
            self.assertEqual(os.readlink(link), str(self.board / ".agents" / "skills" / "facilitator"), name)
        # nothing of the clone itself changed
        self.assertEqual((folder / "data" / "state.json").read_text(), json.dumps({"cards": []}))
        self.assertEqual(sorted(p.name for p in (folder / "data").iterdir()), ["state.json"])

    def test_a_developer_install_whose_folder_is_gone_is_a_deleted_clone(self):
        folder = self.clone("dev gone", dev="app")
        self.link_into(folder, command=False, skills=("agents",))
        shutil.rmtree(folder)
        done = self.integration("install")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(os.readlink(self.skills["agents"]), str(self.board / ".agents" / "skills" / "facilitator"))

    def test_in_the_app_a_file_a_folder_or_a_link_of_another_shape_still_stops_the_setup(self):
        self.command.parent.mkdir(parents=True)
        self.command.symlink_to("/usr/bin/true")
        done = self.integration("preflight")
        self.assertNotEqual(done.returncode, 0)
        self.assertIn(f"a file already exists at {self.command}", done.stdout + done.stderr)
        self.assertEqual(os.readlink(self.command), "/usr/bin/true")
        self.command.unlink()
        self.skills["claude"].mkdir(parents=True)
        (self.skills["claude"] / "mine.txt").write_text("mine")
        done = self.integration("preflight")
        self.assertNotEqual(done.returncode, 0)
        self.assertIn(f"{self.skills['claude']} already exists.", done.stdout + done.stderr)
        self.assertEqual((self.skills["claude"] / "mine.txt").read_text(), "mine")

    def test_outside_the_app_a_link_into_another_folder_still_stops_the_setup(self):
        folder = self.clone("old clone")
        self.link_into(folder, command=False, skills=("agents",))
        done = self.integration("preflight", in_app=False)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn(f"{self.skills['agents']} already exists.", done.stdout + done.stderr)
        self.skills["agents"].unlink()
        self.link_into(self.root / "deleted clone", skills=())
        done = self.integration("preflight", in_app=False)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn(f"a file already exists at {self.command}", done.stdout + done.stderr)
        self.assertEqual(os.readlink(self.command), str(self.root / "deleted clone" / "facilitator-command"))


class Import(Setup):
    def test_outside_the_app_shell_integration_runs_with_no_app_move_beside_it(self):
        board = self.root / "a clone without app_move"
        self.copy_program(board, ["shell_integration.py", "data_folder.py"])
        self.link_into(self.root / "deleted clone", skills=())
        done = self.integration("preflight", in_app=False, board=board)
        self.assertIn("a file already exists at", done.stdout + done.stderr)
        self.command.unlink()
        done = self.integration("preflight", in_app=False, board=board)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)


class OldBoard(Setup):
    def look(self, board=None):
        board = board or self.board
        return subprocess.run([sys.executable, str(board / "app" / "facilitator"), "_old-board"],
                              env=self.env(in_app=False), cwd=str(board), capture_output=True, text=True, timeout=60)

    def test_a_clone_that_is_not_a_developers_is_found_through_the_command_link(self):
        folder = self.clone("old clone")
        self.link_into(folder, skills=())
        done = self.look()
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout, f"{folder}\n")

    def test_it_is_found_through_a_skill_link_alone(self):
        folder = self.clone("old clone")
        self.link_into(folder, command=False, skills=("claude",))
        done = self.look()
        self.assertEqual((done.returncode, done.stdout), (0, f"{folder}\n"), done.stderr)

    def test_a_developer_install_a_folder_with_no_cards_and_dead_links_are_skipped(self):
        cases = [("developer record", lambda: self.clone("dev", dev="record")),
                 ("developer app", lambda: self.clone("dev app", dev="app")),
                 ("no cards", lambda: self.clone("no cards", cards=False)),
                 ("deleted", lambda: self.root / "deleted clone")]
        for name, make in cases:
            with self.subTest(name):
                self.link_into(make())
                done = self.look()
                self.assertEqual((done.returncode, done.stdout), (0, ""), done.stderr)
                for link in [self.command, *self.skills.values()]:
                    link.unlink()

    def test_with_no_links_nothing_is_found(self):
        done = self.look()
        self.assertEqual((done.returncode, done.stdout), (0, ""), done.stderr)

    def test_it_runs_only_in_the_apps_board_folder(self):
        (self.board / "program.json").unlink()
        folder = self.clone("old clone")
        self.link_into(folder, skills=())
        done = self.look()
        self.assertNotEqual(done.returncode, 0)
        self.assertEqual(done.stdout, "")
        self.assertIn("facilitator _old-board runs only in the Facilitator app's board folder.", done.stderr)


if __name__ == "__main__":
    unittest.main()
