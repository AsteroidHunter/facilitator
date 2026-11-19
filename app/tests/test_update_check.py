"""The board's update, on the server: the look for a newer version and what it offers.

  versions  v0.2.513 is compared number by number with main's label, and an
            offer is made only when main's is higher and both can be read
  look      main's index.html is read in its new place, then its old one, only
            as far as the version label; a look that fails waits an hour,
            twice as long after each failure in a row, never longer than a day
  checkout  only a checkout that `facilitator update` would bring up to main is
            looked for: on a branch that follows main, with no uncommitted
            changes and no commits of its own on top; a Facilitator Uno board
            answers "uno" before anything else is asked, and is never looked
            for or offered anything
  offer     /state carries update while a newer version waits for a yes, and
            not while the setting is off, the checkout cannot update or the
            person put it off until the next day's look
  progress  GET /update reads the stage lines the update writes, and its own
            one-line message when it stopped
  routes    the three routes answer only a page on this Mac
  app       in the downloaded app's board folder (program.json says "layout":
            "app", and no uno.json names a cloned folder) the look reads the
            update file for this Mac's chip on the "updates" release, or the
            same file by its name at the loopback stand-in; nothing is offered;
            GET /update says "app": true and hands the app the newer version
            and the file's address; POST /update/app keeps what the app says of
            its download, which the readings turn into the ready line or the
            error line; POST /update/look looks at once and clears Remind me
            later

Nothing reaches GitHub or any other machine: every look here reads a fake, and
every real connection fails the test, but for one look at a stand-in this test
runs on 127.0.0.1. The server is loaded as a module, its log folder and every
file it writes moved into a temporary directory.

    python3 -m unittest tests/test_update_check.py
"""

import asyncio
import atexit
import http.client
import http.server
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def _load_server():
    logs = tempfile.mkdtemp(prefix="update-test-logs-")
    atexit.register(shutil.rmtree, logs, True)
    os.environ["FACILITATOR_LOG_DIR"] = logs
    os.environ.pop("FACILITATOR_UPDATE_SOURCE", None)
    os.environ.pop("FACILITATOR_UPDATE_EVERY", None)
    spec = importlib.util.spec_from_file_location("facilitator_server_update_test", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module._save = lambda: None
    module._notify = lambda *a, **k: None
    return module


S = _load_server()
BASE = "https://raw.githubusercontent.com/AsteroidHunter/facilitator/main"
REAL_URLOPEN = urllib.request.urlopen
REAL_CONNECT = http.client.HTTPConnection.connect
FEED_BASE = "https://github.com/AsteroidHunter/facilitator/releases/download/updates"


def no_network(*args, **kwargs):
    raise AssertionError("the test tried to reach the network")


class Page:
    """One answer of the fake GitHub: its body in pieces, counting the pieces read."""

    def __init__(self, pieces):
        self.pieces = list(pieces)
        self.read_count = 0

    def read(self, n=-1):
        if not self.pieces:
            return b""
        self.read_count += 1
        return self.pieces.pop(0)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class Main:
    """GitHub's main, faked: rel path -> Page, or an HTTP status to refuse with."""

    def __init__(self, files):
        self.files = files
        self.asked = []

    def __call__(self, req, timeout=None):
        url = req.full_url
        self.asked.append(url)
        rel = url[len(BASE) + 1:]
        found = self.files.get(rel, 404)
        if isinstance(found, int):
            raise urllib.error.HTTPError(url, found, "refused", {}, io.BytesIO(b""))
        return found


def git(cwd, *args):
    done = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if done.returncode != 0:
        raise AssertionError(f"git {' '.join(args)}: {done.stderr}")
    return done.stdout.strip()


class Case(unittest.TestCase):
    def setUp(self):
        self.guards = [mock.patch("urllib.request.urlopen", no_network),
                       mock.patch.object(http.client.HTTPSConnection, "connect", no_network),
                       mock.patch.object(http.client.HTTPConnection, "connect", no_network)]
        for guard in self.guards:
            guard.start()
        self.dir = Path(tempfile.mkdtemp(prefix="update-test-"))
        self.lines = []
        self.patches = [
            mock.patch.multiple(S, UPDATE_RECORD=self.dir / "update-check.json",
                                UPDATE_OUTPUT=self.dir / "update-output.txt",
                                UPDATE_SOURCE=BASE, UPDATE_EVERY=S.UPDATE_DAY,
                                _update_kept=None, _update_due=0.0, _update_fit="unknown",
                                _update_proc=None, _update_from=None, _update_layout=(None, None),
                                _update_app=None, _update_asked=None),
            mock.patch.object(S, "_info", lambda kind, box="", **f: self.lines.append((kind, f))),
        ]
        for p in self.patches:
            p.start()
        self.version = "v0.2.513"
        self.board = mock.patch.object(S, "_board_version", lambda: self.version)
        self.board.start()
        self.wanted = True
        self.setting = mock.patch.object(S, "_update_wanted", lambda: self.wanted)
        self.setting.start()

    def tearDown(self):
        for p in [self.setting, self.board, *self.patches, *self.guards]:
            p.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    def kept(self):
        return json.loads(S.UPDATE_RECORD.read_text())


class Versions(Case):
    def test_a_higher_version_is_newer_number_by_number(self):
        self.assertTrue(S._newer("v0.2.514", "v0.2.513"))
        self.assertTrue(S._newer("v0.2.100", "v0.2.99"), "compared as text, not as numbers")
        self.assertTrue(S._newer("v0.3.0", "v0.2.999"))
        self.assertTrue(S._newer("v1.0.0", "v0.99.99"))

    def test_the_same_or_an_older_version_is_not_newer(self):
        self.assertFalse(S._newer("v0.2.513", "v0.2.513"))
        self.assertFalse(S._newer("v0.2.512", "v0.2.513"))
        self.assertFalse(S._newer("v0.2.99", "v0.2.100"))

    def test_a_label_that_cannot_be_read_never_makes_an_offer(self):
        for latest, current in [(None, "v0.2.513"), ("v0.2.514", None), ("0.2.514", "v0.2.513"),
                                ("v0.2.514", "unknown"), ("v0.2", "v0.1.0"), ("v0.2.514-rc", "v0.2.513"),
                                (514, "v0.2.513")]:
            self.assertFalse(S._newer(latest, current), (latest, current))
        self.assertEqual(S._version_key(" v0.2.513 "), (0, 2, 513))


class Look(Case):
    def test_main_is_read_in_the_old_place_when_the_new_one_has_nothing_and_only_to_the_label(self):
        page = Page([b"<html>" + b"x" * 100 + b'<span id="npver', b'sion">v0.2.516</span>', b"never read"])
        main = Main({"app/index.html": 404, "index.html": page})
        self.assertEqual(S._update_fetch(BASE, opener=main), "v0.2.516", "a label cut in two was not found")
        self.assertEqual(main.asked, [f"{BASE}/app/index.html", f"{BASE}/index.html"])
        self.assertEqual(page.read_count, 2, "it read on past the label")
        self.assertEqual(page.pieces, [b"never read"])

    def test_the_new_place_is_read_first_and_the_old_one_not_at_all(self):
        main = Main({"app/index.html": Page([b'<span id="npversion">v0.2.520</span>']), "index.html": 500})
        self.assertEqual(S._update_fetch(BASE, opener=main), "v0.2.520")
        self.assertEqual(main.asked, [f"{BASE}/app/index.html"])

    def test_a_refusal_other_than_not_found_and_a_main_with_no_label_are_failures(self):
        with self.assertRaises(OSError):
            S._update_fetch(BASE, opener=Main({"app/index.html": 429}))
        with self.assertRaises(ValueError):
            S._update_fetch(BASE, opener=Main({}))
        with self.assertRaises(ValueError):
            S._update_fetch(BASE, opener=Main({"app/index.html": Page([b"<html>no label</html>"])}))

    def test_a_failed_look_waits_an_hour_doubled_each_time_and_never_more_than_a_day(self):
        def refuse(base):
            raise urllib.error.URLError("no route")
        waits = []
        with mock.patch.object(S, "_update_checkout", lambda: None), mock.patch.object(S, "_update_fetch", refuse):
            for _ in range(7):
                before = time.time()
                S._update_look()
                waits.append(round((self.kept()["retry"] - before) / 3600))
                self.assertEqual(S._update_due, self.kept()["retry"])
        self.assertEqual(waits, [1, 2, 4, 8, 16, 24, 24])
        self.assertEqual(self.kept()["failures"], 7)
        with mock.patch.object(S, "_update_checkout", lambda: None), \
                mock.patch.object(S, "_update_fetch", lambda base: "v0.2.516"):
            S._update_look()
        kept = self.kept()
        self.assertEqual((kept["failures"], kept["retry"], kept["latest"]), (0, None, "v0.2.516"))
        self.assertAlmostEqual(S._update_due - kept["checked"], S.UPDATE_DAY, delta=1)

    def test_a_checkout_that_cannot_update_asks_nothing(self):
        with mock.patch.object(S, "_update_checkout", lambda: "notmain"), \
                mock.patch.object(S, "_update_fetch", lambda base: self.fail("asked GitHub")):
            S._update_look()
        self.assertEqual(S._update_fit, "notmain")
        self.assertFalse(S.UPDATE_RECORD.exists())
        self.assertGreater(S._update_due, time.time() + S.UPDATE_DAY - 5)

    def test_the_stand_in_for_github_is_honoured_only_on_this_mac(self):
        for stub, every, want in [
            ("http://127.0.0.1:9100/o/r/main", "20", ("http://127.0.0.1:9100/o/r/main", 20.0)),
            ("http://localhost:9100/", "", ("http://localhost:9100", S.UPDATE_DAY)),
            ("https://example.com/o/r/main", "20", (S.UPDATE_MAIN, S.UPDATE_DAY)),
            ("http://10.0.0.2:9100/", "20", (S.UPDATE_MAIN, S.UPDATE_DAY)),
            ("", "20", (S.UPDATE_MAIN, S.UPDATE_DAY)),
        ]:
            with mock.patch.dict(os.environ, {"FACILITATOR_UPDATE_SOURCE": stub, "FACILITATOR_UPDATE_EVERY": every}):
                self.assertEqual(S._update_source(), want, stub)


class Checkout(Case):
    """Real repositories in the test's own folder: a bare one for GitHub, and the clone."""

    def setUp(self):
        super().setUp()
        env = {"GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
               "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "test@example.com",
               "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "test@example.com"}
        self.env = mock.patch.dict(os.environ, env)
        self.env.start()
        self.origin = self.dir / "origin.git"
        git(self.dir, "init", "--bare", "-b", "main", str(self.origin))
        seed = self.dir / "seed"
        git(self.dir, "clone", str(self.origin), str(seed))
        git(seed, "checkout", "-b", "main")
        (seed / "app").mkdir()
        (seed / "app" / "index.html").write_text('<span id="npversion">v0.2.513</span>\n')
        git(seed, "add", "-A")
        git(seed, "commit", "-m", "Seed")
        git(seed, "push", "origin", "main")
        git(seed, "push", "origin", "main:premain")
        self.clone = self.dir / "user" / "facilitator"
        git(self.dir, "clone", str(self.origin), str(self.clone))
        self.where = mock.patch.object(S, "CLONE", self.clone)
        self.where.start()

    def tearDown(self):
        self.where.stop()
        self.env.stop()
        super().tearDown()

    def test_a_clean_checkout_following_main_can_update(self):
        self.assertIsNone(S._update_checkout())
        (self.clone / "notes.txt").write_text("mine\n")
        self.assertIsNone(S._update_checkout(), "an untracked file stops nothing")

    def test_uncommitted_changes_another_branch_own_commits_and_no_branch_cannot(self):
        (self.clone / "app" / "index.html").write_text("edited\n")
        self.assertEqual(S._update_checkout(), "changed")
        git(self.clone, "checkout", "--", "app/index.html")

        git(self.clone, "checkout", "-b", "premain", "--track", "origin/premain")
        self.assertEqual(S._update_checkout(), "notmain", "a developer's branch")
        git(self.clone, "checkout", "main")

        (self.clone / "local.txt").write_text("local\n")
        git(self.clone, "add", "local.txt")
        git(self.clone, "commit", "-m", "Local work")
        self.assertEqual(S._update_checkout(), "ahead", "a checkout with commits of its own")
        git(self.clone, "reset", "--hard", "origin/main")
        self.assertIsNone(S._update_checkout())

        git(self.clone, "checkout", "--detach")
        self.assertEqual(S._update_checkout(), "nobranch")
        git(self.clone, "checkout", "main")
        git(self.clone, "branch", "--unset-upstream")
        self.assertEqual(S._update_checkout(), "notmain")

    def test_a_uno_board_answers_uno_first_and_is_never_looked_for(self):
        # the clone that could update, holding what makes a folder a Uno board: its
        # program.json and a uno.json naming a cloned folder (both untracked, which
        # alone stops nothing)
        self.assertIsNone(S._update_checkout())
        (self.clone / "program.json").write_text(json.dumps({"layout": "app", "version": "0.2.513", "files": {}}))
        self.assertIsNone(S._update_checkout(), "program.json alone makes no Uno board")
        S.uno.write_record(self.clone, self.dir / "other clone")
        self.assertEqual(S._update_checkout(), "uno")
        with mock.patch.object(S, "_update_fetch", lambda base: self.fail("asked GitHub")):
            S._update_look()
        self.assertEqual(S._update_fit, "uno")
        with S._update_lock:
            S._update_write(checked=time.time(), latest="v0.2.516", failures=0, retry=None)
        self.assertIsNone(S._update_reading())
        # a board folder laid out by the app with no uno.json is no Uno board: it is the
        # downloaded app's, which updates itself, so it can update; with a uno.json it is
        # Uno's, and "uno" is answered before the app's layout is looked at
        board = self.dir / "Application Support" / "Facilitator" / "board"
        board.mkdir(parents=True)
        (board / "program.json").write_text(json.dumps({"layout": "app", "version": "0.2.513", "files": {}}))
        with mock.patch.object(S, "CLONE", board):
            self.assertIsNone(S._update_checkout())
            S.uno.write_record(board, self.clone)
            self.assertEqual(S._update_checkout(), "uno")

    def test_a_folder_inside_another_checkout_is_not_one_of_its_own(self):
        inner = self.clone / "app"
        with mock.patch.object(S, "CLONE", inner):
            self.assertEqual(S._update_checkout(), "notcheckout")
        with mock.patch.object(S, "CLONE", self.dir / "loose"):
            (self.dir / "loose").mkdir()
            self.assertEqual(S._update_checkout(), "notcheckout")


class Offer(Case):
    def seen(self, latest="v0.2.516", **more):
        with S._update_lock:
            S._update_write(checked=time.time(), latest=latest, failures=0, retry=None, **more)

    def test_a_newer_version_is_offered_with_the_boards_own(self):
        S._update_fit = None
        self.seen()
        self.assertEqual(S._update_reading(), {"offer": "v0.2.516", "version": "v0.2.513"})

    def test_nothing_is_offered_before_a_look_while_off_on_a_checkout_that_cannot_update_or_when_current(self):
        self.seen()
        self.assertIsNone(S._update_reading(), "offered before any look read the checkout")
        S._update_fit = None
        self.wanted = False
        self.assertIsNone(S._update_reading(), "offered with the setting off")
        self.wanted = True
        S._update_fit = "notmain"
        self.assertIsNone(S._update_reading(), "offered on a developer's checkout")
        S._update_fit = None
        self.version = "v0.2.516"
        self.assertIsNone(S._update_reading(), "offered the version the board already shows")
        self.version = "v0.2.517"
        self.assertIsNone(S._update_reading(), "offered an older version")

    def test_remind_me_later_keeps_it_down_until_the_next_days_look(self):
        S._update_fit = None
        self.seen()
        now = time.time()
        S._update_due = now + S.UPDATE_DAY - 60   # the next look, as the clock set it
        with S._update_lock:
            until = S._update_put_off()
        self.assertEqual(until, S._update_due)
        self.assertIsNone(S._update_reading())
        with mock.patch.object(S.time, "time", lambda: until + 1):
            self.assertEqual(S._update_reading()["offer"], "v0.2.516", "it did not come back at the next look")
        # put off just before a look, it waits for the look after that one
        S._update_due = now + 600
        with S._update_lock:
            self.assertEqual(S._update_put_off(), S._update_due + S.UPDATE_DAY)

    def test_an_update_running_is_said_instead(self):
        S._update_fit = "changed"
        S._update_proc = mock.Mock(poll=lambda: None)
        self.assertEqual(S._update_reading(), {"running": True})
        S._update_proc = mock.Mock(poll=lambda: 0)
        self.assertIsNone(S._update_reading())


class Progress(Case):
    def ran(self, text, code):
        S.UPDATE_OUTPUT.write_text(text)
        S._update_proc = mock.Mock(poll=lambda: code)
        return S._update_progress()

    def test_the_stage_is_the_last_stage_line_and_the_epoch_this_runs(self):
        self.assertEqual(S._update_progress()["state"], "idle")
        out = self.ran("updater\n@stage downloading\n1. Checkout\n@stage setting-up\n", None)
        self.assertEqual((out["state"], out["stage"], out["epoch"]), ("running", "setting-up", S.PHONE_EPOCH))
        out = self.ran("@stage downloading\n@stage setting-up\n@stage updating-app\n", None)
        self.assertEqual(out["stage"], "updating-app")
        out = self.ran("@stage downloading\n@stage setting-up\n@stage updating-app\n@stage restarting\n", None)
        self.assertEqual(out["stage"], "restarting")
        self.assertEqual(self.ran("@stage downloading\n@stage nonsense\n", None)["stage"], "downloading")

    def test_the_phone_hears_the_new_version_only_once_the_update_is_through(self):
        S._update_from = "v0.2.513"
        self.version = "v0.2.514"   # the pull has put the new pages on disk
        S._update_proc = mock.Mock(poll=lambda: None)
        self.assertEqual(S._reading_version(), "v0.2.513", "a phone would reload onto the board about to stop")
        S._update_proc = mock.Mock(poll=lambda: 0)
        self.assertEqual(S._reading_version(), "v0.2.514")
        S._update_proc = None
        self.assertEqual(S._reading_version(), "v0.2.514", "a board started on the new code names it")

    def test_an_update_that_ended_well_is_done_and_one_that_did_not_says_its_own_line(self):
        self.assertEqual(self.ran("@stage setting-up\nFacilitator updated.\n", 0)["state"], "done")
        out = self.ran("@stage downloading\n1. Checkout\n\n⚠ This checkout has uncommitted changes.\n"
                       "  M app/index.html\n  Nothing was changed.\n", 1)
        self.assertEqual((out["state"], out["message"]), ("failed", "This checkout has uncommitted changes."))
        self.assertEqual(self.ran("@stage downloading\n", 1)["message"], "The update did not finish.")
        self.assertNotIn("command", out, "an ordinary refusal came with a command")

    def test_a_first_line_that_ends_in_a_command_to_try_again_hands_it_over_to_the_page(self):
        # as the update writes them when the app could not be rebuilt: the line, the command under it
        # two spaces in, then the build's last lines
        rebuilt = ("@stage downloading\n@stage setting-up\n@stage updating-app\n"
                   "app: Facilitator's code changed since it was built; building the new copy.\n"
                   "Board restarted.\n\n"
                   "⚠ The board updated, but the app could not be rebuilt. To try again, run:\n"
                   "  facilitator app restart\n  Last lines from npm:\n    the build broke\n")
        out = self.ran(rebuilt, 1)
        self.assertEqual((out["state"], out["stage"]), ("failed", "updating-app"))
        self.assertEqual(out["message"], "The board updated, but the app could not be rebuilt. To try again, run:")
        self.assertEqual(out["command"], "facilitator app restart")
        both = self.ran("@stage downloading\n@stage setting-up\n\n"
                        "⚠ The board did not restart, and the app could not be rebuilt. To try both again, run:\n"
                        "  facilitator restart\n  restart: port 1 is still held by something\n", 1)
        self.assertEqual(both["message"], "The board did not restart, and the app could not be rebuilt. "
                                          "To try both again, run:")
        self.assertEqual(both["command"], "facilitator restart")
        # while it runs, and when it went through, there is no line to hand over
        self.assertNotIn("command", self.ran(rebuilt, None))
        self.assertNotIn("command", self.ran(rebuilt, 0))

    def test_only_a_line_ending_in_a_colon_over_a_facilitator_command_is_handed_over(self):
        # other refusals show as they did: the first line alone
        for text in (
            "⚠ Update step 0001.sh failed.\n  Its output is above.\n",
            "⚠ These files are in their old place and in data/ both, and they differ:\n  a  and  b\n",
            # a colon, but what is under it is not a command
            "⚠ This checkout has uncommitted changes:\n  M app/index.html\n",
            # a command under a line that does not ask for one to be run
            "⚠ The board was not restarted.\n  facilitator restart\n",
            # a command that is not indented, or not the facilitator's
            "⚠ Something stopped. Run:\nfacilitator restart\n",
            "⚠ Something stopped. Run:\n  rm -rf data\n",
            # nothing under it
            "⚠ Something stopped. Run:",
        ):
            out = self.ran("@stage downloading\n" + text, 1)
            self.assertNotIn("command", out, text)
            self.assertEqual(out["message"], text.splitlines()[0][2:], text)
        # only the first ⚠ line counts, with the command under it
        out = self.ran("⚠ First.\n  facilitator restart\n⚠ Second. Run:\n  facilitator update\n", 1)
        self.assertEqual((out["message"], "command" in out), ("First.", False))


class Routes(Case):
    def call(self, method, path, port=None, origin=True):
        head = {"host": f"127.0.0.1:{S.PORT}"}
        if origin:
            head["origin"] = f"http://127.0.0.1:{S.PORT}"
        scope = {"type": "http", "method": method, "path": path, "query_string": b"",
                 "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
                 "server": ("127.0.0.1", port or S.PORT),
                 "headers": [(k.encode(), v.encode()) for k, v in head.items()]}

        async def receive():
            return {"type": "http.request", "body": b"", "more_body": False}

        [route] = [r for r in S.ROUTES if r.path == path and method in r.methods]
        response = asyncio.run(route.endpoint(S.Request(scope, receive)))
        return response.status_code, json.loads(response.body)

    def test_only_a_page_on_this_mac_is_answered(self):
        import bridge_gate
        self.assertTrue({"/update", "/update/later"} <= bridge_gate.LOCAL_ONLY)
        self.assertEqual(self.call("GET", "/update", port=S.BRIDGE_PORT)[0], 404)
        self.assertEqual(self.call("POST", "/update", port=S.BRIDGE_PORT)[0], 404)
        self.assertEqual(self.call("POST", "/update", origin=False)[0], 403)
        self.assertEqual(self.call("POST", "/update/later", origin=False)[0], 403)
        status, answer = self.call("GET", "/update")
        self.assertEqual((status, answer["state"], answer["epoch"]), (200, "idle", S.PHONE_EPOCH))

    def test_remind_me_later_is_kept(self):
        status, answer = self.call("POST", "/update/later")
        self.assertEqual(status, 200)
        self.assertEqual(self.kept()["later"], answer["until"])
        self.assertIn(("update", {"outcome": "later"}), self.lines)

    def test_yes_starts_the_command_on_its_own_and_a_second_yes_is_refused_while_it_runs(self):
        started = []

        class Child:
            def __init__(self, argv, **kw):
                started.append((argv, kw))

            def poll(self):
                return None

            def wait(self):
                return 0

        with mock.patch.object(S.subprocess, "Popen", Child), mock.patch.object(S, "_update_ended", lambda proc: None):
            status, answer = self.call("POST", "/update")
            self.assertEqual((status, answer["epoch"]), (200, S.PHONE_EPOCH))
            self.assertEqual(self.call("POST", "/update")[0], 409)
        [(argv, kw)] = started
        self.assertEqual(argv[1:], [str(S.CLONE / "facilitator"), "update"])
        self.assertNotIn(".venv", argv[0], "the update ran on the .venv it may rebuild")
        self.assertTrue(kw["start_new_session"], "a restart would take the update down with the board")
        self.assertEqual(kw["env"]["FACILITATOR_UPDATE_FROM_BOARD"], "1")
        self.assertEqual(kw["stderr"], subprocess.STDOUT)
        self.assertNotEqual(kw["stdout"], subprocess.PIPE, "its output goes to a file, never a pipe back")
        self.assertEqual(self.call("GET", "/update")[1]["state"], "running")



def update_file(version="0.2.516", url="https://example.invalid/Facilitator-darwin-arm64.zip"):
    """An update file as the release job writes it (release.mts, updateFileBody)."""
    return json.dumps({"currentRelease": version, "releases": [{"version": version, "updateTo": {
        "version": version, "url": url, "name": "v" + version, "notes": "", "pub_date": "2026-11-13T00:00:00Z"}}]})


class AppLayout(Case):
    """A board folder laid out by the downloaded app, in the test's own folder."""

    def setUp(self):
        super().setUp()
        self.clone = self.dir / "Application Support" / "Facilitator" / "board"
        self.clone.mkdir(parents=True)
        (self.clone / "program.json").write_text(json.dumps({"layout": "app", "version": "0.2.513", "files": {}}))
        self.machine = os.uname().machine
        self.app_patches = [mock.patch.object(S, "CLONE", self.clone),
                            mock.patch.object(S, "UPDATE_CHIPS", {self.machine: "arm64"}),
                            mock.patch.object(S, "_update_git", lambda *a: self.fail("git was asked"))]
        for p in self.app_patches:
            p.start()
        self.feed = f"{FEED_BASE}/Facilitator-darwin-arm64.json"

    def tearDown(self):
        for p in self.app_patches:
            p.stop()
        super().tearDown()

    def fresh(self):
        S._update_layout = (None, None)
        return S._update_app_feed()

    def call(self, method, path, query="", port=None, origin=False):
        head = {"host": f"127.0.0.1:{S.PORT}"}
        if origin:
            head["origin"] = f"http://127.0.0.1:{S.PORT}"
        scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
                 "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
                 "server": ("127.0.0.1", port or S.PORT),
                 "headers": [(k.encode(), v.encode()) for k, v in head.items()]}

        async def receive():
            return {"type": "http.request", "body": b"", "more_body": False}

        [route] = [r for r in S.ROUTES if r.path == path and method in r.methods]
        response = asyncio.run(route.endpoint(S.Request(scope, receive)))
        return response.status_code, json.loads(response.body)

    def test_the_update_file_for_this_chip_on_the_updates_release(self):
        self.assertEqual(self.fresh(), self.feed)
        with mock.patch.object(S, "UPDATE_CHIPS", {self.machine: "x64"}):
            self.assertEqual(self.fresh(), f"{FEED_BASE}/Facilitator-darwin-x64.json")
        with mock.patch.object(S, "UPDATE_CHIPS", {}):
            self.assertIsNone(self.fresh(), "a chip with no update file")
        # it is what the release job publishes: the feed file's own patterns
        feed = json.loads((ROOT / "release-feed.json").read_text())
        self.assertEqual(feed["update_tag"], "updates")
        self.assertEqual(feed["update_file"], "Facilitator-darwin-{arch}.json")

    def test_the_stand_in_serves_the_same_file_by_its_name(self):
        with mock.patch.object(S, "UPDATE_SOURCE", "http://127.0.0.1:9100"):
            self.assertEqual(self.fresh(), "http://127.0.0.1:9100/Facilitator-darwin-arm64.json")

    def test_a_cloned_folder_a_uno_board_and_another_layout_are_not_the_app(self):
        (self.clone / "uno.json").write_text(json.dumps({"version": 1, "checkout": "/Users/someone/facilitator"}))
        self.assertIsNone(self.fresh(), "a Facilitator Uno board")
        (self.clone / "uno.json").unlink()
        (self.clone / "program.json").write_text(json.dumps({"layout": "uno"}))
        self.assertIsNone(self.fresh())
        (self.clone / "program.json").unlink()
        self.assertIsNone(self.fresh(), "a folder with no program.json")
        (self.clone / "program.json").write_text(json.dumps({"layout": "app"}))
        self.assertEqual(self.fresh(), self.feed)

    def test_the_apps_board_can_always_update_and_git_is_never_asked(self):
        self.assertIsNone(S._update_checkout())

    def test_the_update_file_is_read_for_its_current_release_and_nothing_else(self):
        def serve(body):
            return lambda req, timeout=None: Page([body.encode() if isinstance(body, str) else body])
        self.assertEqual(S._update_fetch_app(self.feed, opener=serve(update_file("0.5.0"))), "v0.5.0")
        for bad in ("not json", "[]", json.dumps({"currentRelease": "0.5"}), json.dumps({"currentRelease": "v0.5.0"}),
                    json.dumps({"releases": []}), json.dumps({"currentRelease": 5})):
            with self.assertRaises(ValueError, msg=bad):
                S._update_fetch_app(self.feed, opener=serve(bad))
        with self.assertRaises(ValueError):
            S._update_fetch_app(self.feed, opener=serve(b" " * (S.UPDATE_FEED_MAX + 1)))

        def missing(req, timeout=None):
            raise urllib.error.HTTPError(req.full_url, 404, "not found", {}, io.BytesIO(b""))
        with self.assertRaises(OSError) as refused:
            S._update_fetch_app(self.feed, opener=missing)
        refused.exception.close()

    def test_a_look_against_the_loopback_stand_in_reads_the_file_for_this_chip(self):
        asked = []

        class Feed(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                asked.append((self.path, self.headers.get("User-Agent")))
                body = update_file("0.2.516").encode()
                self.send_response(200 if self.path == "/Facilitator-darwin-arm64.json" else 404)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Feed)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def loopback_only(conn):
            if conn.host != "127.0.0.1":
                raise AssertionError("the test tried to reach the network")
            return REAL_CONNECT(conn)

        stub = f"http://127.0.0.1:{server.server_address[1]}"
        with mock.patch.dict(os.environ, {"FACILITATOR_UPDATE_SOURCE": stub, "no_proxy": "*", "NO_PROXY": "*"}):
            source, every = S._update_source()
        self.assertEqual(source, stub)
        with mock.patch.object(S, "UPDATE_SOURCE", source), mock.patch("urllib.request.urlopen", REAL_URLOPEN), \
                mock.patch.object(http.client.HTTPConnection, "connect", loopback_only), \
                mock.patch.dict(os.environ, {"no_proxy": "*", "NO_PROXY": "*"}):
            self.assertEqual(S._update_look(), "ok")
        self.assertEqual(asked, [("/Facilitator-darwin-arm64.json", "Facilitator")])
        self.assertEqual(self.kept()["latest"], "v0.2.516")
        self.assertIn(("updatecheck", {"outcome": "ok", "latest": "v0.2.516", "version": "v0.2.513", "app": True}),
                      self.lines)

    def test_nothing_is_offered_and_the_apps_download_is_said_once_it_is_ready_or_failed(self):
        S._update_fit = None
        with S._update_lock:
            S._update_write(checked=time.time(), latest="v0.2.516", failures=0, retry=None)
        self.assertIsNone(S._update_reading(), "the app's board offered an update")
        S._update_app = {"state": "downloading", "version": "v0.2.516"}
        self.assertIsNone(S._update_reading())
        S._update_app = {"state": "downloaded", "version": "v0.2.516"}
        with mock.patch.object(S, "_agents_quiet", lambda: True):
            self.assertEqual(S._update_reading(), {"app": True, "ready": "v0.2.516", "quiet": True, "version": "v0.2.513"})
        S._update_app = {"state": "failed", "version": "v0.2.516"}
        self.assertEqual(S._update_reading(), {"app": True, "failed": "v0.2.516", "version": "v0.2.513"})
        self.wanted = False
        self.assertIsNone(S._update_reading(), "said with the setting off")
        self.wanted = True
        with S._update_lock:
            S._update_put_off()
        self.assertIsNone(S._update_reading(), "said again after it was put away until the next day's look")
        with S._update_lock:
            S._update_write(later=None)
        S._update_app = {"state": "downloaded", "version": "v0.2.513"}
        self.assertIsNone(S._update_reading(), "the version the board already runs")

    def test_get_update_says_app_and_hands_over_the_newer_version_and_the_file(self):
        status, answer = self.call("GET", "/update")
        self.assertEqual(status, 200)
        self.assertEqual((answer["app"], answer["feed"], answer["download"]), (True, self.feed, None))
        self.assertNotIn("latest", answer, "nothing newer is known yet")
        checked = time.time()
        with S._update_lock:
            S._update_write(checked=checked, latest="v0.2.516", failures=0, retry=None, later=checked + 999)
        answer = self.call("GET", "/update")[1]
        self.assertEqual((answer["latest"], answer["checked"]), ("v0.2.516", checked),
                         "Remind me later held back the download")
        self.wanted = False
        self.assertNotIn("latest", self.call("GET", "/update")[1], "handed over with the setting off")
        S._update_asked = "v0.2.516"
        self.assertEqual(self.call("GET", "/update")[1]["latest"], "v0.2.516", "a look asked for by hand")
        self.wanted = True
        self.version = "v0.2.516"
        self.assertNotIn("latest", self.call("GET", "/update")[1], "the version the board runs")
        # a cloned folder's answer is as it was
        with mock.patch.object(S, "CLONE", self.dir / "user" / "facilitator"):
            self.assertNotIn("app", self.call("GET", "/update")[1])

    def test_the_app_says_how_its_download_goes(self):
        S._update_fit = None
        with S._update_lock:
            S._update_write(checked=time.time(), latest="v0.2.516", failures=0, retry=None)
        self.assertEqual(self.call("POST", "/update/app", "state=downloading&version=v0.2.516"), (200, {"ok": True}))
        self.assertEqual(self.call("GET", "/update")[1]["download"], {"state": "downloading", "version": "v0.2.516"})
        self.call("POST", "/update/app", "state=downloaded&version=v0.2.516")
        self.assertEqual(S._update_reading()["ready"], "v0.2.516")
        self.assertIn(("update", {"outcome": "app", "state": "downloaded", "latest": "v0.2.516"}), self.lines)
        for query in ("state=done&version=v0.2.516", "state=downloaded&version=0.2.516", "state=downloaded"):
            self.assertEqual(self.call("POST", "/update/app", query)[0], 400, query)
        self.assertEqual(self.call("POST", "/update/app", "state=failed&version=v0.2.516", port=S.BRIDGE_PORT)[0], 404)
        self.assertEqual(S._update_app, {"state": "downloaded", "version": "v0.2.516"})
        with mock.patch.object(S, "CLONE", self.dir / "user" / "facilitator"):
            self.assertEqual(self.call("POST", "/update/app", "state=failed&version=v0.2.516")[0], 404)

    def test_a_look_asked_for_by_hand_clears_remind_me_later_and_says_what_it_found(self):
        with S._update_lock:
            S._update_write(later=time.time() + 9999)
        with mock.patch.object(S, "_update_fetch_app", lambda address: "v0.2.516"):
            status, answer = self.call("POST", "/update/look")
        self.assertEqual(status, 200)
        self.assertEqual(answer, {"ok": True, "outcome": "ok", "version": "v0.2.513", "latest": "v0.2.516", "app": True,
                                  "download": None})
        self.assertIsNone(self.kept()["later"])
        self.assertEqual(S._update_asked, "v0.2.516")
        S._update_app = {"state": "downloaded", "version": "v0.2.516"}
        with mock.patch.object(S, "_update_fetch_app", lambda address: "v0.2.513"):
            answer = self.call("POST", "/update/look")[1]
        self.assertEqual((answer["outcome"], answer["latest"]), ("ok", None), "the same version is no newer one")

        def refuse(address):
            raise urllib.error.URLError("no route")
        with mock.patch.object(S, "_update_fetch_app", refuse):
            answer = self.call("POST", "/update/look")[1]
        self.assertEqual((answer["outcome"], answer["latest"]), ("failed", None))
        self.assertEqual(self.call("POST", "/update/look", port=S.BRIDGE_PORT)[0], 404)
        import bridge_gate
        self.assertTrue({"/update/look", "/update/app"} <= bridge_gate.LOCAL_ONLY)

    def test_the_phones_check_makes_the_same_look_and_answers_the_same_as_the_looks_route(self):
        # the Mac app's Check for Updates asks POST /update/look, which the gate keeps from the phone; the phone's
        # Settings has its own door, POST /update/check, and the look it makes is the same one
        import bridge_gate
        self.assertNotIn("/update/check", bridge_gate.LOCAL_ONLY, "the phone's door is shut like the others")
        self.assertTrue({"/update/look", "/update/app"} <= bridge_gate.LOCAL_ONLY, "the look's own route was opened")
        with S._update_lock:
            S._update_write(later=time.time() + 9999)
        with mock.patch.object(S, "_update_fetch_app", lambda address: "v0.2.516"):
            status, answer = self.call("POST", "/update/check", port=S.BRIDGE_PORT)
        self.assertEqual(status, 200)
        self.assertEqual(answer, {"ok": True, "outcome": "ok", "version": "v0.2.513", "latest": "v0.2.516", "app": True,
                                  "download": None})
        self.assertIsNone(self.kept()["later"], "the look did not clear Remind me later, as the Mac's does")
        self.assertEqual(S._update_asked, "v0.2.516", "the app is not handed the version, even with the setting off")
        self.assertIn(("update", {"outcome": "look", "found": "ok"}), self.lines)
        with mock.patch.object(S, "_update_fetch_app", lambda address: "v0.2.516"):
            self.assertEqual(self.call("POST", "/update/look")[1], answer, "the two routes answer differently")
        S._update_app = {"state": "downloading", "version": "v0.2.516"}
        with mock.patch.object(S, "_update_fetch_app", lambda address: "v0.2.513"):
            answer = self.call("POST", "/update/check", port=S.BRIDGE_PORT)[1]
        self.assertEqual((answer["outcome"], answer["latest"], answer["download"]),
                         ("ok", None, {"state": "downloading", "version": "v0.2.516"}))

        def refuse(address):
            raise urllib.error.URLError("no route")
        with mock.patch.object(S, "_update_fetch_app", refuse):
            answer = self.call("POST", "/update/check", port=S.BRIDGE_PORT)[1]
        self.assertEqual((answer["outcome"], answer["latest"], answer["app"]), ("failed", None, True))

    def test_the_phones_check_is_answered_to_the_mac_page_and_the_phone_and_never_to_an_agent(self):
        with mock.patch.object(S, "_update_fetch_app", lambda address: "v0.2.513"):
            self.assertEqual(self.call("POST", "/update/check", origin=True)[1]["outcome"], "ok", "the Mac's own page")
            self.assertEqual(self.call("POST", "/update/check", port=S.BRIDGE_PORT)[0], 200, "the phone")
            status, answer = self.call("POST", "/update/check", origin=False)
        self.assertEqual(status, 403, "an agent, which sends no Origin, was answered")
        self.assertIn("not an agent", answer["error"])

    def test_a_board_that_is_not_the_downloaded_app_looks_at_nothing_and_says_so(self):
        # a Facilitator Uno board, a checkout and a server: no look, no GitHub, nothing kept, nothing cleared
        (self.clone / "uno.json").write_text(json.dumps({"version": 1, "checkout": "/Users/someone/facilitator"}))
        with S._update_lock:
            S._update_write(later=time.time() + 9999)
        before = self.kept()
        with mock.patch.object(S, "_update_look", lambda: self.fail("the board looked")), \
                mock.patch.object(S, "_update_fetch", lambda *a, **k: self.fail("main was read")):
            for port in (S.BRIDGE_PORT, None):
                status, answer = self.call("POST", "/update/check", port=port, origin=port is None)
                self.assertEqual((status, answer), (200, {"ok": True, "app": False}), port)
            (self.clone / "uno.json").unlink()
            (self.clone / "program.json").write_text(json.dumps({"layout": "uno"}))
            self.assertEqual(self.call("POST", "/update/check", port=S.BRIDGE_PORT)[1], {"ok": True, "app": False})
            with mock.patch.object(S, "CLONE", self.dir / "user" / "facilitator"):
                self.assertEqual(self.call("POST", "/update/check", port=S.BRIDGE_PORT)[1], {"ok": True, "app": False})
        self.assertEqual(self.kept(), before, "Remind me later or the record was touched")
        self.assertIsNone(S._update_asked)
        self.assertEqual([line for line in self.lines if line[0] == "update"], [], "a look was logged")

    def downloaded(self):
        S._update_fit = None
        with S._update_lock:
            S._update_write(checked=time.time(), latest="v0.2.516", failures=0, retry=None)
        S._update_app = {"state": "downloaded", "version": "v0.2.516"}

    def test_the_ready_line_says_whether_nothing_of_any_agent_runs_and_the_error_line_does_not(self):
        self.downloaded()
        with mock.patch.object(S, "_agents_quiet", lambda: False):
            self.assertEqual(S._update_reading(), {"app": True, "ready": "v0.2.516", "quiet": False, "version": "v0.2.513"},
                             "due, but agents work: the page must wait")
        with mock.patch.object(S, "_agents_quiet", lambda: True):
            self.assertEqual(S._update_reading(), {"app": True, "ready": "v0.2.516", "quiet": True, "version": "v0.2.513"},
                             "hours later, with nothing running: the page may show it")
        S._update_app = {"state": "failed", "version": "v0.2.516"}
        with mock.patch.object(S, "_agents_quiet", lambda: self.fail("the error line waited for the agents")):
            self.assertEqual(S._update_reading(), {"app": True, "failed": "v0.2.516", "version": "v0.2.513"})

    def test_get_update_says_whether_nothing_runs_for_the_app_to_ask_before_it_restarts(self):
        with mock.patch.object(S, "_agents_quiet", lambda: False):
            self.assertIs(self.call("GET", "/update")[1]["quiet"], False)
        with mock.patch.object(S, "_agents_quiet", lambda: True):
            self.assertIs(self.call("GET", "/update")[1]["quiet"], True)
        with mock.patch.object(S, "CLONE", self.dir / "user" / "facilitator"):
            self.assertNotIn("quiet", self.call("GET", "/update")[1], "a cloned folder's answer is as it was")

    def test_later_on_the_ready_line_is_due_again_24_hours_on_and_never_restarts_anything(self):
        self.downloaded()
        now = 5_000_000.0
        with mock.patch.object(S.time, "time", lambda: now), mock.patch.object(S, "_agents_quiet", lambda: True):
            status, answer = self.call("POST", "/update/later", origin=True)
            self.assertEqual((status, answer["until"]), (200, now + S.UPDATE_DAY))
            self.assertEqual(self.kept()["later"], now + S.UPDATE_DAY)
            self.assertIsNone(S._update_reading())
        with mock.patch.object(S.time, "time", lambda: now + S.UPDATE_DAY - 1), mock.patch.object(S, "_agents_quiet", lambda: True):
            self.assertIsNone(S._update_reading(), "it came back before the day was out")
        with mock.patch.object(S.time, "time", lambda: now + S.UPDATE_DAY + 1), mock.patch.object(S, "_agents_quiet", lambda: False):
            self.assertEqual(S._update_reading()["quiet"], False, "due again, and again waiting for a quiet moment")
        with mock.patch.object(S.time, "time", lambda: now + S.UPDATE_DAY + 1), mock.patch.object(S, "_agents_quiet", lambda: True):
            self.assertEqual(S._update_reading()["ready"], "v0.2.516")
        self.assertEqual(S._update_app, {"state": "downloaded", "version": "v0.2.516"}, "the download is kept")

    def test_later_on_the_error_line_keeps_waiting_for_the_next_days_look_as_before(self):
        S._update_fit = None
        S._update_app = {"state": "failed", "version": "v0.2.516"}
        with S._update_lock:
            S._update_write(checked=time.time(), latest="v0.2.516", failures=0, retry=None)
        now = 5_000_000.0
        S._update_due = now + 20 * 3600
        with mock.patch.object(S.time, "time", lambda: now):
            self.assertEqual(self.call("POST", "/update/later", origin=True)[0], 200)
            self.assertEqual(self.kept()["later"], now + 20 * 3600, "the next look, not a day from now")
            self.assertIsNone(S._update_reading())


class Quiet(Case):
    """The board's word that nothing of any agent runs on this Mac: the operator's own test (the one
    going off and a handoff's safe moment use), which it writes every few seconds, and the board's own claims."""

    def setUp(self):
        super().setUp()
        self.file = self.dir / "quiet.json"
        self.operator_up = True
        self.more = [mock.patch.object(S, "OPERATOR_QUIET", self.file),
                     mock.patch.object(S, "_operator_connected", lambda: self.operator_up),
                     mock.patch.dict(S._state, {"busy": {}})]
        for p in self.more:
            p.start()

    def tearDown(self):
        for p in self.more:
            p.stop()
        super().tearDown()

    def said(self, quiet, age=0.0):
        self.file.write_text(json.dumps({"t": time.time() - age, "quiet": quiet, "pid": 1}))

    def test_the_operators_word_decides_while_it_is_fresh(self):
        self.said(True)
        self.assertTrue(S._agents_quiet())
        self.said(False)
        self.assertFalse(S._agents_quiet())
        self.said(True, age=S.QUIET_FRESH - 5)
        self.assertTrue(S._agents_quiet())

    def test_a_card_a_lane_holds_is_work_whatever_the_operator_last_said(self):
        self.said(True)
        S._state["busy"] = {"facilitator": "b7"}
        self.assertFalse(S._agents_quiet())
        S._state["busy"] = {"facilitator": None}
        self.assertTrue(S._agents_quiet())

    def test_a_word_gone_stale_from_an_operator_still_connected_is_never_a_quiet_moment(self):
        self.said(True, age=S.QUIET_FRESH + 5)
        self.assertFalse(S._agents_quiet())
        self.file.unlink()
        self.assertFalse(S._agents_quiet(), "an operator that says nothing is not known to be quiet")
        self.file.write_text("not json")
        self.assertFalse(S._agents_quiet())

    def test_with_no_operator_connected_no_agent_runs(self):
        self.operator_up = False
        self.assertTrue(S._agents_quiet())
        self.said(False, age=S.QUIET_FRESH + 5)
        self.assertTrue(S._agents_quiet(), "an operator that ended left its last word behind")
        self.said(False)
        self.assertFalse(S._agents_quiet(), "a fresh word that says it works is believed")


if __name__ == "__main__":
    unittest.main()
