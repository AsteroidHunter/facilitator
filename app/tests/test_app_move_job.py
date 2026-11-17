"""The job that moves a Chrome-version board into the Mac app (app_download.run_job and
`facilitator _app-move`): the download, the checks, the placing, the note and the opening,
then the watch for the app's move to finish.

  states    the state file in data/ names the run, the state (running, opened,
            moved, failed) and the stage (downloading, checking, installing,
            opening), in that order, with the bytes while downloading; every
            refusal is a failed state with its one word
  lock      one job at a time: a second one follows the first's state file
  watch     the marker the app's move writes ends the job well; the note gaining
            "failed" is why move; the app's process seen and gone is closed;
            never seen in 60 seconds is open
  where     an app already in Applications that is ours is used and nothing is
            downloaded, unless its board already holds cards (holds-board); another
            app of that name is other-app
  terminal  on a terminal it prints the section's lines (W24 to W29) and nothing
            when it is not one; its exit status is 0 for moved and 1 for failed

The release is a loopback stand-in serving a small ad hoc signed fixture; the
requirement is its cdhash pair; Applications and the profile are folders made here;
the app is never opened (the opening program is a script that writes the marker the
app's move would write). Every disk image is detached.

    python3 -m unittest tests/test_app_move_job.py
"""

import atexit
import json
import os
import pty
import re
import select
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
import app_fixtures as fixtures  # noqa: E402
from app_fixtures import StandIn  # noqa: E402

try:
    import app_download as dl  # noqa: E402
except ImportError:      # seen failing first
    dl = None

IMAGE = "Facilitator-0.5.0.dmg"
_fixture = {}


def fixture():
    """The fixture app and its image, made once for the whole file (an image takes seconds)."""
    if not _fixture:
        base = Path(os.path.realpath(tempfile.mkdtemp(prefix="app move job fixture ")))
        atexit.register(shutil.rmtree, str(base), True)
        src = base / "source"
        src.mkdir()
        app = fixtures.make_app(src)
        image = fixtures.make_image(src, base / IMAGE)
        _fixture.update(base=base, image=image, requirement=fixtures.pinned(app, image), bytes=image.read_bytes())
    return _fixture


class World(unittest.TestCase):
    """A clone folder, an Applications folder, a profile, a release stand-in serving the fixture
    image, and the environment that points the job at them. The image is made once."""

    @classmethod
    def setUpClass(cls):
        shared = fixture()
        cls.base, cls.image, cls.requirement, cls.bytes = shared["base"], shared["image"], shared["requirement"], shared["bytes"]

    def setUp(self):
        self.assertIsNotNone(dl, "app/app_download.py does not exist yet")
        self.dir = Path(os.path.realpath(tempfile.mkdtemp(prefix="app move job ")))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.clone = self.dir / "Old Clone"
        (self.clone / "app").mkdir(parents=True)
        (self.clone / "data").mkdir()
        (self.clone / "app" / "index.html").write_text('<span id="npversion">v0.5.0</span>')
        (self.clone / "data" / "state.json").write_text('{"boxes": []}')
        self.apps = self.dir / "Applications"
        self.apps.mkdir()
        self.profile = self.dir / "Profile"
        self.profile.mkdir()
        self.site = StandIn()
        self.addCleanup(self.site.close)
        self.site.release("0.5.0", {IMAGE: self.bytes})
        guard = mock.patch.dict(os.environ, {
            "FACILITATOR_APP_SOURCE": self.site.source, "FACILITATOR_APP_TEST_REQUIREMENT": self.requirement,
            "FACILITATOR_APP_FOLDER": str(self.apps), "FACILITATOR_APP_PROFILE": str(self.profile)})
        guard.start()
        self.addCleanup(guard.stop)
        self.addCleanup(self.assertDetached)
        self.seen = []

    def assertDetached(self):
        self.assertEqual(fixtures.attached_under(self.dir), [])

    @property
    def marker(self):
        return self.clone / "data" / ".moved-to-app.json"

    def observe(self, state):
        self.seen.append(state)

    def steps(self):
        """The (state, stage) of each state the job wrote, one after another, repeats dropped."""
        out = []
        for state in self.seen:
            pair = (state["state"], state["stage"])
            if not out or out[-1] != pair:
                out.append(pair)
        return out

    def job(self, ticks=None, processes=None, opened=True, board_up=False, **options):
        """run_job with a clock the test turns: each tick of the watch is one call of the fake
        sleep, which runs ticks.pop(0)() when there is one."""
        queue = list(ticks or [])
        clock = [0.0]

        def sleep(seconds):
            clock[0] += seconds
            if queue:
                queue.pop(0)()
        with mock.patch.object(dl, "open_app", return_value=opened) as asked:
            self.opened = asked
            return dl.run_job(self.clone, observe=self.observe, board_up=lambda: board_up, sleep=sleep,
                              clock=lambda: clock[0], processes=processes or (lambda: []), **options)

    def move_ends_well(self):
        self.marker.write_text(json.dumps({"version": 1, "board": str(self.dir / "App Board")}))


class Order(World):
    def test_the_states_come_in_order_and_the_app_is_in_place_with_its_note(self):
        done = self.job(ticks=[lambda: None, self.move_ends_well], board_up=True)
        self.assertEqual(self.steps(), [("running", "downloading"), ("running", "checking"), ("running", "installing"),
                                        ("running", "opening"), ("opened", None), ("moved", None)])
        self.assertEqual(done["state"], "moved")
        self.assertEqual(done["run"], 1)
        self.assertEqual(done["release"], "0.5.0")
        self.assertEqual(done["bundle"], str(self.apps / "Facilitator.app"))
        self.assertEqual(json.loads((self.clone / "data" / "app-move.json").read_text())["state"], "moved")
        self.assertEqual((self.clone / "data" / "app-move.json").stat().st_mode & 0o777, 0o600)
        self.assertEqual(sorted(os.listdir(self.apps)), ["Facilitator.app"])
        fixtures.pinned(self.apps / "Facilitator.app")
        note = json.loads((self.profile / "move-from.json").read_text())
        self.assertEqual((note["old"], note["board_up"], note["version"]), (str(self.clone), True, 1))
        self.assertEqual((self.profile / "move-from.json").stat().st_mode & 0o777, 0o600)
        self.opened.assert_called_once_with(self.apps / "Facilitator.app")
        left = self.clone / "data" / ".app-download"
        self.assertEqual(os.listdir(left) if left.exists() else [], [])
        self.assertEqual(self.seen[0]["why"], None)

    def test_the_bytes_are_in_the_state_while_it_downloads(self):
        self.job(ticks=[self.move_ends_well])
        downloading = [s for s in self.seen if s["stage"] == "downloading"]
        self.assertEqual((downloading[-1]["done"], downloading[-1]["total"]), (len(self.bytes), len(self.bytes)))
        self.assertEqual([s["done"] for s in downloading], sorted(s["done"] for s in downloading))

    def test_a_second_run_is_the_next_run(self):
        self.job(ticks=[self.move_ends_well])
        self.marker.unlink()
        shutil.rmtree(self.apps / "Facilitator.app")
        again = self.job(ticks=[self.move_ends_well])
        self.assertEqual(again["run"], 2)

    def test_a_folder_that_may_not_move_is_left_alone(self):
        self.marker.write_text("{}")
        self.assertIsNone(self.job())
        self.assertFalse((self.clone / "data" / "app-move.json").exists())
        self.assertEqual(os.listdir(self.apps), [])

    def test_the_version_is_the_boards_own_label(self):
        (self.clone / "app" / "index.html").write_text('<span id="npversion">v0.6.1</span>')
        self.site.release("0.6.1", {"Facilitator-0.6.1.dmg": b"x"})
        done = self.job()
        self.assertEqual(done["release"], "0.6.1")
        (self.clone / "app" / "index.html").write_text("no label")
        done = self.job()
        self.assertEqual((done["state"], done["why"]), ("failed", "other"))


class Refusals(World):
    def failed(self, why, **options):
        done = self.job(**options)
        self.assertEqual((done["state"], done["why"]), ("failed", why), done)
        self.assertTrue(done["detail"])
        self.assertEqual(sorted(os.listdir(self.apps)), [])
        self.assertFalse(self.opened.called)
        self.assertFalse((self.profile / "move-from.json").exists())
        data = self.clone / "data" / ".app-download"
        self.assertEqual(os.listdir(data) if data.exists() else [], [])
        return done

    def test_no_site_is_the_network(self):
        self.site.close()
        self.failed("network")

    def test_no_release_is_the_server(self):
        self.site.routes.clear()
        self.failed("server")

    def test_a_changed_download_is_a_checksum(self):
        answer = json.loads(self.site.routes["/releases/tags/v0.5.0"][2])
        answer["assets"][0]["digest"] = "sha256:" + "0" * 64
        self.site.routes["/releases/tags/v0.5.0"] = (200, {}, json.dumps(answer).encode())
        self.failed("checksum")

    def test_another_signature_is_a_signature_and_nothing_is_installed(self):
        with mock.patch.dict(os.environ, {"FACILITATOR_APP_TEST_REQUIREMENT": 'cdhash H"' + "0" * 40 + '"'}):
            self.failed("signature")

    def test_no_team_id_and_no_stand_in_is_other(self):
        with mock.patch.dict(os.environ), mock.patch.object(dl, "feed", return_value={**dl.feed(), "team_id": None}):
            os.environ.pop("FACILITATOR_APP_SOURCE")
            self.failed("other")

    def test_a_failure_after_the_copy_leaves_nothing_in_applications_or_the_download_folder(self):
        with mock.patch.object(dl, "place", side_effect=dl.AppMoveError("no room", "install")):
            self.failed("install")

    def test_a_note_that_cannot_be_written_is_install_with_the_app_in_place_and_not_opened(self):
        with mock.patch.object(dl, "write_note", side_effect=OSError("read only")):
            done = self.job()
        self.assertEqual((done["state"], done["why"]), ("failed", "install"))
        self.assertEqual(sorted(os.listdir(self.apps)), ["Facilitator.app"])
        self.assertFalse(self.opened.called)

    def test_the_app_not_opening_is_open(self):
        done = self.job(opened=False)
        self.assertEqual((done["state"], done["why"]), ("failed", "open"))
        self.assertEqual(sorted(os.listdir(self.apps)), ["Facilitator.app"])
        self.assertTrue((self.profile / "move-from.json").exists())

    def test_an_unexpected_error_is_other_and_is_not_left_running(self):
        with mock.patch.object(dl, "find_asset", side_effect=RuntimeError("boom")):
            done = self.job()
        self.assertEqual((done["state"], done["why"]), ("failed", "other"))


class Where(World):
    def put_ours(self):
        return fixtures.make_app(self.apps)

    def test_an_app_that_is_ours_is_used_and_nothing_is_downloaded(self):
        # the app that is there is the fixture's own, signed as the requirement names
        shutil.copytree(self.base / "source" / "Facilitator.app", self.apps / "Facilitator.app", symlinks=True)
        self.site.close()
        done = self.job(ticks=[self.move_ends_well])
        self.assertEqual(done["state"], "moved", done)
        self.assertEqual([stage for _, stage in self.steps() if stage == "downloading"], [])
        self.assertEqual(done["bundle"], str(self.apps / "Facilitator.app"))
        self.opened.assert_called_once()
        self.assertEqual(json.loads((self.profile / "move-from.json").read_text())["old"], str(self.clone))

    def test_an_app_that_is_ours_whose_board_already_holds_cards_is_holds_board_and_nothing_changed(self):
        shutil.copytree(self.base / "source" / "Facilitator.app", self.apps / "Facilitator.app", symlinks=True)
        (self.profile / "board" / "data").mkdir(parents=True)
        (self.profile / "board" / "data" / "state.json").write_text("{}")
        done = self.job()
        self.assertEqual((done["state"], done["why"]), ("failed", "holds-board"))
        self.assertFalse(self.opened.called)
        self.assertFalse((self.profile / "move-from.json").exists())

    def test_another_app_of_that_name_is_other_app_and_stays_as_it_is(self):
        other = fixtures.make_app(self.apps, identifier="com.example.other")
        before = fixtures.cdhash(other)
        done = self.job()
        self.assertEqual((done["state"], done["why"]), ("failed", "other-app"))
        self.assertEqual(fixtures.cdhash(other), before)
        self.assertFalse(self.opened.called)
        self.assertEqual(self.site.asked, [])


class Watch(World):
    def processes_for(self, *timeline):
        """A fake `ps`: the next answer of timeline at each look, the last one for ever."""
        queue = list(timeline)
        mine = str(self.apps / "Facilitator.app" / "Contents" / "MacOS" / "Facilitator")

        def look():
            present = queue.pop(0) if len(queue) > 1 else queue[0]
            return [mine] if present else []
        return look

    def test_the_marker_ends_the_job_well(self):
        done = self.job(ticks=[lambda: None, lambda: None, self.move_ends_well])
        self.assertEqual(done["state"], "moved")

    def test_the_note_gaining_failed_is_a_move_that_was_refused(self):
        def refused():
            note = json.loads((self.profile / "move-from.json").read_text())
            note["failed"] = "This board already holds cards."
            (self.profile / "move-from.json").write_text(json.dumps(note))
        done = self.job(ticks=[lambda: None, refused])
        self.assertEqual((done["state"], done["why"]), ("failed", "move"))
        self.assertEqual(done["detail"], "This board already holds cards.")

    def test_the_app_seen_and_then_gone_with_no_marker_is_closed(self):
        done = self.job(processes=self.processes_for(False, True, True, False))
        self.assertEqual((done["state"], done["why"]), ("failed", "closed"))

    def test_the_app_never_seen_is_open_after_sixty_seconds(self):
        done = self.job(processes=self.processes_for(False))
        self.assertEqual((done["state"], done["why"]), ("failed", "open"))

    def test_the_app_seen_and_the_marker_is_moved_even_when_it_closed_in_the_same_look(self):
        done = self.job(processes=self.processes_for(True, False), ticks=[self.move_ends_well])
        self.assertEqual(done["state"], "moved")

    def test_the_sixty_seconds_can_be_set_and_the_look_is_once_a_second(self):
        looks = []

        def fake():
            looks.append(1)
            return []
        done = self.job(processes=fake, open_wait=5, poll=1.0)
        self.assertEqual(done["why"], "open")
        self.assertGreaterEqual(len(looks), 4)
        self.assertLessEqual(len(looks), 7)


class Lock(World):
    def test_a_second_job_follows_the_first_ones_state_and_says_the_same(self):
        held = dl.take_lock(self.clone)
        self.assertIsNotNone(held)
        self.assertTrue(dl.job_running(self.clone))
        dl.write_state(self.clone, run=1, state="running", stage="downloading", done=5, total=10)

        def first():
            time.sleep(0.6)
            dl.write_state(self.clone, stage="checking")
            time.sleep(0.6)
            dl.write_state(self.clone, state="opened", stage=None)
            time.sleep(0.6)
            dl.write_state(self.clone, state="moved")
            held.close()
        threading.Thread(target=first, daemon=True).start()
        with mock.patch.object(dl, "download", side_effect=AssertionError("the second job downloaded")):
            done = dl.run_or_follow(self.clone, observe=self.observe, board_up=lambda: False)
        self.assertEqual(done["state"], "moved")
        self.assertEqual(self.steps(), [("running", "downloading"), ("running", "checking"), ("opened", None), ("moved", None)])
        self.assertFalse(dl.job_running(self.clone))

    def test_a_job_that_died_with_the_lock_gone_is_not_followed_for_ever(self):
        dl.write_state(self.clone, run=1, state="running", stage="downloading")
        held = dl.take_lock(self.clone)
        threading.Timer(0.5, held.close).start()
        # the first job took the lock before this one asked and lets it go with no end state
        self.assertIsNone(dl.take_lock(self.clone))
        done = dl.follow(self.clone, observe=self.observe, poll=0.1)
        self.assertEqual((done["state"], done["why"]), ("failed", "closed"))

    def test_a_job_that_ends_between_two_looks_is_followed_to_its_own_end(self):
        """The job writes its end and lets the lock go just after the follower read the state:
        the follower takes that end, and never writes closed over it."""
        dl.write_state(self.clone, run=1, state="opened", stage=None)
        held = dl.take_lock(self.clone)
        real = dl.job_running

        def ends_now(folder):
            if not held.closed:
                dl.write_state(self.clone, state="moved", stage=None)
                held.close()
            return real(folder)
        with mock.patch.object(dl, "job_running", side_effect=ends_now):
            done = dl.follow(self.clone, observe=self.observe, poll=0.05)
        self.assertEqual(done["state"], "moved")
        self.assertEqual(dl.read_state(self.clone)["state"], "moved")
        self.assertEqual(self.steps(), [("opened", None), ("moved", None)])

    def test_the_end_of_the_run_before_is_not_taken_for_the_running_jobs(self):
        """A job that holds the lock and has not yet written its first state leaves the last run's
        failure in the file: the follower waits for this run's own states."""
        dl.write_state(self.clone, run=1, state="failed", stage=None, why="network")
        held = dl.take_lock(self.clone)

        def second():
            time.sleep(0.3)
            dl.write_state(self.clone, run=2, state="running", stage="downloading", why=None)
            time.sleep(0.3)
            dl.write_state(self.clone, state="moved", stage=None)
            held.close()
        threading.Thread(target=second, daemon=True).start()
        done = dl.follow(self.clone, observe=self.observe, poll=0.05)
        self.assertEqual((done["run"], done["state"]), (2, "moved"))
        self.assertEqual(self.steps(), [("running", "downloading"), ("moved", None)])

    def test_a_job_already_over_when_followed_is_its_own_end(self):
        """The job wrote its end and let the lock go before the follower's first look."""
        dl.write_state(self.clone, run=2, state="failed", stage=None, why="network")
        done = dl.follow(self.clone, observe=self.observe, poll=0.05)
        self.assertEqual((done["run"], done["state"], done["why"]), (2, "failed", "network"))
        self.assertEqual(dl.read_state(self.clone)["why"], "network")
        self.assertEqual(self.steps(), [("failed", None)])

    def test_the_lock_is_let_go_when_the_job_ends(self):
        self.job(ticks=[self.move_ends_well])
        self.assertFalse(dl.job_running(self.clone))


# ---- the command, on a terminal and not ---------------------------------------------

ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


class Command(World):
    """`facilitator _app-move` run as the board runs it, in a clone laid out as a checkout is, with
    its own Python and a program standing in for open."""

    def setUp(self):
        super().setUp()
        for path in APP.glob("*.py"):
            shutil.copy2(path, self.clone / "app" / path.name)
        for name in ("facilitator", "release-feed.json"):
            shutil.copy2(APP / name, self.clone / "app" / name)
        shutil.copy2(APP.parent / "facilitator", self.clone / "facilitator")
        (self.clone / "data" / ".venv" / "bin").mkdir(parents=True)
        (self.clone / "data" / ".venv" / "bin" / "python3").symlink_to(sys.executable)
        self.fake_open = self.dir / "fake-open"
        self.fake_open.write_text("#!/bin/sh\n" + "echo '{\"board\": \"/x\"}' > '%s'\n" % self.marker)
        self.fake_open.chmod(self.fake_open.stat().st_mode | stat.S_IXUSR)
        self.env = {**os.environ, "HOME": str(self.dir / "Home"), "PYTHONDONTWRITEBYTECODE": "1",
                    "FACILITATOR_APP_OPEN": str(self.fake_open), "FACILITATOR_APP_FOLDER": str(self.apps)}
        (self.dir / "Home").mkdir()
        self.env.pop("FACILITATOR_APP_ENV", None)
        self.env.pop("FACILITATOR_UPDATE_FROM_BOARD", None)

    def command(self):
        return [sys.executable, str(self.clone / "facilitator"), "_app-move"]

    def on_terminal(self, env=None):
        parent, child = pty.openpty()
        proc = subprocess.Popen(self.command(), cwd=str(self.clone), env=env or self.env, stdin=subprocess.DEVNULL,
                                stdout=child, stderr=child, close_fds=True)
        os.close(child)
        out = b""
        ends = time.monotonic() + 120
        while time.monotonic() < ends:
            ready, _, _ = select.select([parent], [], [], 0.5)
            if ready:
                try:
                    piece = os.read(parent, 4096)
                except OSError:
                    break
                if not piece:
                    break
                out += piece
            elif proc.poll() is not None:
                break
        os.close(parent)
        proc.wait(timeout=30)
        return proc.returncode, ANSI.sub("", out.decode("utf-8", "replace")).replace("\r\n", "\n")

    def lines(self, text):
        # the spinner redraws one line with carriage returns; only what stays is read
        return [line.split("\r")[-1].strip() for line in text.split("\n") if line.split("\r")[-1].strip()]

    def test_on_a_terminal_it_prints_the_sections_lines_and_ends_well(self):
        code, text = self.on_terminal()
        self.assertEqual(code, 0, text)
        lines = self.lines(text)
        self.assertEqual(lines[0], "The Facilitator app")
        self.assertIn("Facilitator now runs as a Mac app. This installs it and moves your board into it.", lines)
        size = [line for line in lines if line.startswith("✓ Downloaded the Facilitator app (")]
        self.assertEqual(len(size), 1, lines)
        self.assertRegex(size[0], r"^✓ Downloaded the Facilitator app \(\d+(\.\d+)? (bytes|KB|MB)\)\.$")
        self.assertIn("✓ It is signed by Facilitator's developer and approved by Apple.", lines)
        self.assertIn("✓ Put Facilitator in %s." % self.apps, lines)
        self.assertIn("Opening Facilitator. It moves your cards and settings in", lines)
        self.assertEqual(lines[-1], "✓ Your board is in the Facilitator app now. Open Facilitator from your Applications folder from now on.")
        order = [lines.index(x) for x in ("The Facilitator app", size[0], "✓ It is signed by Facilitator's developer and approved by Apple.",
                                          "✓ Put Facilitator in %s." % self.apps,
                                          "Opening Facilitator. It moves your cards and settings in", lines[-1])]
        self.assertEqual(order, sorted(order))
        self.assertEqual(json.loads((self.clone / "data" / "app-move.json").read_text())["state"], "moved")

    def test_off_a_terminal_it_prints_nothing_and_its_status_is_the_states(self):
        done = subprocess.run(self.command(), cwd=str(self.clone), env=self.env, capture_output=True, text=True, timeout=120,
                              stdin=subprocess.DEVNULL)
        self.assertEqual((done.returncode, done.stdout, done.stderr), (0, "", ""))
        self.marker.unlink()
        shutil.rmtree(self.apps / "Facilitator.app")
        self.site.close()
        failed = subprocess.run(self.command(), cwd=str(self.clone), env=self.env, capture_output=True, text=True, timeout=120,
                                stdin=subprocess.DEVNULL)
        self.assertEqual((failed.returncode, failed.stdout, failed.stderr), (1, "", ""))
        self.assertEqual(json.loads((self.clone / "data" / "app-move.json").read_text())["why"], "network")

    def test_a_failure_on_a_terminal_says_why_and_when_it_is_tried_again(self):
        self.site.close()
        code, text = self.on_terminal()
        self.assertEqual(code, 1, text)
        lines = self.lines(text)
        self.assertIn("⚠ The Facilitator app could not be downloaded. Check that the Mac is connected to the internet, then try again.", lines)
        self.assertEqual(lines[-1], "Facilitator tries again the next time the board starts. To try again now, run: facilitator app install")
        self.assertIn("  Facilitator tries again the next time the board starts. To try again now, run: facilitator app install", text.split("\n"))

    def test_an_app_that_is_not_ours_names_its_own_line_and_no_next_try(self):
        fixtures.make_app(self.apps, identifier="com.example.other")
        code, text = self.on_terminal()
        self.assertEqual(code, 1, text)
        self.assertIn("⚠ Your Applications folder already holds a different app named Facilitator, so nothing was installed. Move it to the Trash, then try again.", self.lines(text))


class Words(unittest.TestCase):
    """The words for each cause are said twice, on the terminal (facilitator) and on the page
    (card-logic.js); they are the same."""

    def test_the_terminals_words_for_each_cause_are_the_pages(self):
        import importlib.machinery
        import importlib.util
        loader = importlib.machinery.SourceFileLoader("words_facilitator", str(APP / "facilitator"))
        cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cli)
        page = (APP / "card-logic.js").read_text(encoding="utf-8")
        self.assertEqual(set(cli.APP_MOVE_WHY), set(dl.WHYS))
        for why, line in cli.APP_MOVE_WHY.items():
            self.assertIn('"%s"' % line, page, why)
        self.assertEqual(set(dl.AUTOMATIC) - set(dl.WHYS), set())


if __name__ == "__main__":
    unittest.main()
