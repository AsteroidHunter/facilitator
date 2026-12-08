"""A board a test or an agent starts sends nothing to PostHog; a real install
sends exactly as it did.

  mark      a copy of the board that a test or an agent runs is the one started
            with FACILITATOR_TEST_PORT (server.py reads it for its port, and
            for no lock, no private connection and no agent door); a real
            install never has it, nor an empty one
  held      with the mark and no stub named, nothing leaves: a look finds
            nothing to do (no day read, no token log opened, no file written,
            no log line), an identify waits and is kept, and a feedback, a
            failure report or any other message answers as on a Mac with no
            network ("failed", "test board")
  real      without the mark every message goes to PostHog's own address, and
            each one is the same message a sender with an opener of its own
            sends (the $identify, the day, the baseline, the feedback and the
            failure report)
  named     with the mark, a stub on this Mac named by
            FACILITATOR_POSTHOG_ENDPOINT still receives, and a sender handed
            an opener of its own still sends through it; a stub that names
            another machine is ignored, and the board stays home
  process   a scratch board run for real (app/tests/scratch_board.py, the way
            44 test files start one), with its sender looking every second:
            pointed at an address of its own it sends nothing and writes no
            baseline, day marker or install file; the same board with a stub
            named sends its baseline, so the board does send in that setup
  starts    nothing a real install runs sets the mark (only board_guard.py's
            rewrite, and only when it is already there), and every way a test
            starts a board names it: scratch_board.py, the helpers that Popen
            server.py, the page tests' fixtures, and the page tests that copy
            usage_counts.py

Nothing here reaches PostHog or any other machine: the in-process tests replace
urlopen with one that records and every real connection fails the test, and the
process tests send to a counter on this Mac alone. Each test sets the two
variables itself, so a shell that exports either cannot change the result.

    python3 -m unittest tests/test_usage_test_boards.py
"""

import datetime as dt
import http.client
import http.server
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
import uuid
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parent
sys.path.insert(0, str(ROOT / "tests"))
sys.path.insert(0, str(ROOT))
import usage_counts as uc  # noqa: E402
from scratch_board import ScratchBoard, until  # noqa: E402

MARK = "FACILITATOR_TEST_PORT"            # server.py reads it for the port of a copy
STUB_ENV = uc.ENDPOINT_ENV                # FACILITATOR_POSTHOG_ENDPOINT
STUB = "http://127.0.0.1:9/i/v0/e/"       # a stub on this Mac, as a test names one
DAY = dt.date(2026, 10, 4)                # the day the fixture board was used
BEFORE = DAY - dt.timedelta(days=1)
TODAY = DAY + dt.timedelta(days=2)        # two days on: one look sends DAY
FIRST = DAY - dt.timedelta(days=10)       # the board's first day
INSTALL = uuid.UUID("11111111-1111-4111-8111-111111111111")
EMAIL = "ada.lovelace@example.org"
PERSON = {"name": "Ada Lovelace", "email": EMAIL}
# Claude Code on a day before the first day, so the baseline has a week to say
TALLY = {"claude": {(FIRST - dt.timedelta(days=3)).isoformat(): [1, 10, 100, 2]}}
REPORT = {"step": "setup: 2. Python", "reason": "uv could not install Python.", "error": "error: timed out",
          "lines": ["one", "two"]}


def at(day: dt.date, hour: int, minute: int) -> float:
    return dt.datetime(day.year, day.month, day.day, hour, minute).timestamp()


def no_network(*args, **kwargs):
    raise AssertionError("the test tried to reach the network")


class Answer:
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class Net:
    """Stands in for urlopen, or is handed to a sender as its opener: keeps
    every request it is given, with the body as the message it holds."""

    def __init__(self):
        self.requests = []

    def __call__(self, req, timeout=None):
        self.requests.append({"url": req.full_url, "body": json.loads(req.data)})
        return Answer()

    @property
    def bodies(self):
        return [r["body"] for r in self.requests]

    @property
    def events(self):
        return [r["body"]["event"] for r in self.requests]

    @property
    def urls(self):
        return {r["url"] for r in self.requests}


class Case(unittest.TestCase):
    """A sender with a day to send, a token tally, a first day and a saved
    transcript in a folder of its own; urlopen replaced by a recorder and no
    real connection allowed; and neither variable set, the endpoint PostHog's."""

    def setUp(self):
        env = mock.patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        for name in (MARK, STUB_ENV):
            os.environ.pop(name, None)
        self.net = Net()
        for guard in (mock.patch("urllib.request.urlopen", self.net),
                      mock.patch.object(http.client.HTTPSConnection, "connect", no_network),
                      mock.patch.object(http.client.HTTPConnection, "connect", no_network),
                      mock.patch.object(uc, "ENDPOINT", uc.POSTHOG_ENDPOINT)):
            guard.start()
            self.addCleanup(guard.stop)
        self.dir = Path(tempfile.mkdtemp(prefix="usage-test-boards-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.lines = []

    def folder(self, name="a"):
        """A folder with a day to send (one message on DAY, the marker the day
        before it), and the page that says the version."""
        folder = self.dir / name
        folder.mkdir()
        (folder / "transcript.jsonl").write_text(json.dumps(
            {"ts": at(DAY, 10, 0), "kind": "user", "box": "7", "text": "a message", "device": "mac",
             "method": "typed", "words": 2}) + "\n")
        (folder / "usage-counts.json").write_text(json.dumps({"through": BEFORE.isoformat()}))
        (folder / "index.html").write_text('<span id="npversion">v0.2.259</span>')
        return folder

    def sender(self, folder=None, opener=None, reads=None, **over):
        """A sender over folder. reads, when given, is told each time the
        token counter or the first day is asked for."""
        folder = folder or self.folder()
        reads = [] if reads is None else reads
        args = dict(transcript=folder / "transcript.jsonl", marker=folder / "usage-counts.json",
                    index_html=folder / "index.html", sharing=lambda: True,
                    log=lambda kind, **fields: self.lines.append((kind, fields)), opener=opener,
                    today=lambda: TODAY, new_id=lambda: INSTALL, install_file=folder / "usage-install.json",
                    tokens=lambda: reads.append("tokens") or TALLY,
                    installed=lambda: reads.append("first day") or FIRST.isoformat())
        args.update(over)
        return uc.Sender(**args)

    def marked(self, value="47831"):
        os.environ[MARK] = value

    def names(self, folder):
        return sorted(p.name for p in folder.iterdir())

    def everything(self, board):
        """Every way a sender sends, in the order a board does: a saved email
        told, the days and the baseline, a feedback and a failure report.
        What each answered, in that order."""
        return [board.link_email(EMAIL, True), board.look(), board.send_feedback("a word", PERSON),
                board.send_report(REPORT)]


class TestBoardHoldsEverythingBack(Case):
    def setUp(self):
        super().setUp()
        self.marked()

    def test_a_look_sends_nothing_reads_nothing_and_marks_nothing(self):
        folder = self.folder()
        reads = []
        board = self.sender(folder, reads=reads)
        before = self.names(folder)
        self.assertTrue(board.look(), "a look that sent nothing is not a failure to try again soon")
        self.assertEqual(self.net.requests, [])
        self.assertEqual(reads, [], "the token logs or the first day were read")
        self.assertEqual(self.lines, [], "a look wrote a log line")
        self.assertEqual(self.names(folder), before, "a look wrote a file (a baseline, an install id)")
        self.assertEqual(json.loads((folder / "usage-counts.json").read_text()), {"through": BEFORE.isoformat()})

    def test_the_look_is_the_same_look_every_time(self):
        board = self.sender()
        self.assertEqual([board.look(), board.look(), board.look()], [True] * 3)
        self.assertEqual(self.net.requests, [])

    def test_a_saved_email_waits_and_is_told_the_day_the_mark_is_gone(self):
        folder = self.folder()
        board = self.sender(folder)
        self.assertEqual(board.link_email(EMAIL, True), "off")
        self.assertEqual(self.net.requests, [])
        saved = json.loads((folder / "usage-install.json").read_text())
        self.assertEqual((saved["email"], saved["identify_done"]), (EMAIL, False), "the address was not kept")
        del os.environ[MARK]
        self.assertEqual(board.identify(), "sent")
        self.assertEqual(self.net.events, ["$identify"])
        self.assertEqual(self.net.urls, {uc.POSTHOG_ENDPOINT})

    def test_a_feedback_goes_nowhere_and_says_it_could_not_get_through(self):
        self.assertEqual(self.sender().send_feedback("a word", PERSON), "failed")
        self.assertEqual(self.net.requests, [])
        self.assertIn(("usage", {"what": "feedback", "outcome": "failed", "reason": "test board"}), self.lines)

    def test_a_failure_report_goes_nowhere_and_says_it_could_not_get_there(self):
        self.assertEqual(self.sender().send_report(REPORT), ("failed", "test board"))
        self.assertEqual(self.net.requests, [])
        self.assertIn(("usage", {"what": "report", "outcome": "failed", "reason": "test board"}), self.lines)

    def test_a_message_posted_by_hand_goes_nowhere_too(self):
        self.assertEqual(uc.post({"event": "daily_usage"}), ("failed", "test board"))
        self.assertEqual(self.net.requests, [])

    def test_every_way_of_sending_in_a_row_sends_nothing(self):
        self.assertEqual(self.everything(self.sender()), ["off", True, "failed", ("failed", "test board")])
        self.assertEqual(self.net.requests, [])


class RealInstallSendsAsBefore(Case):
    def series(self, opener=None, folder=None):
        """Everything a sender sends, answered and recorded; the opener's own
        record when it was handed one, else urlopen's."""
        answers = self.everything(self.sender(folder, opener=opener))
        return answers, (opener or self.net)

    def test_without_the_mark_every_message_reaches_posthog_as_the_same_message(self):
        for label, value in (("unset", None), ("empty", "")):
            with self.subTest(mark=label):
                if value is not None:
                    self.marked(value)
                self.net.requests.clear()
                theirs = Net()
                answered, reached = self.series(folder=self.folder("own-" + label))
                expected, handed = self.series(opener=theirs, folder=self.folder("handed-" + label))
                self.assertEqual(answered, ["sent", True, "sent", ("sent", "")])
                self.assertEqual(answered, expected)
                self.assertEqual(reached.events, ["$identify", "daily_usage", "token_baseline", "feedback sent",
                                                  "something failed"])
                self.assertEqual(reached.bodies, handed.bodies, "a message differs from the one an opener is sent")
                self.assertEqual(reached.urls, {uc.POSTHOG_ENDPOINT})

    def test_without_the_mark_the_look_writes_its_marker_and_its_baseline(self):
        folder = self.folder()
        self.sender(folder).look()
        yesterday = TODAY - dt.timedelta(days=1)
        self.assertEqual(json.loads((folder / "usage-counts.json").read_text()), {"through": yesterday.isoformat()})
        self.assertEqual(json.loads((folder / "usage-baseline.json").read_text()), {"sent": True})
        self.assertTrue((folder / "usage-install.json").exists())

    def test_the_mark_is_the_whole_difference(self):
        self.marked()
        self.everything(self.sender(self.folder("held")))
        self.assertEqual(self.net.requests, [])
        del os.environ[MARK]
        self.everything(self.sender(self.folder("real")))
        self.assertEqual(len(self.net.requests), 5)


class NamedWhereToSend(Case):
    def setUp(self):
        super().setUp()
        self.marked()

    def test_a_stub_on_this_mac_still_receives_what_a_test_board_sends(self):
        with mock.patch.object(uc, "ENDPOINT", STUB):
            answered = self.everything(self.sender())
        self.assertEqual(answered, ["sent", True, "sent", ("sent", "")])
        self.assertEqual(self.net.urls, {STUB})
        self.assertEqual(self.net.events, ["$identify", "daily_usage", "token_baseline", "feedback sent",
                                           "something failed"])

    def test_a_sender_handed_an_opener_still_sends_through_it(self):
        theirs = Net()
        answered = self.everything(self.sender(opener=theirs))
        self.assertEqual(answered, ["sent", True, "sent", ("sent", "")])
        self.assertEqual(len(theirs.requests), 5)
        self.assertEqual(self.net.requests, [], "an opener's message went to urlopen as well")

    def test_the_variable_names_a_stub_only_on_this_mac(self):
        for given, where in ((STUB, STUB), ("http://localhost:5/x", "http://localhost:5/x"),
                             ("https://example.org/i/v0/e/", uc.POSTHOG_ENDPOINT),
                             ("http://192.168.1.5:9/", uc.POSTHOG_ENDPOINT), ("", uc.POSTHOG_ENDPOINT)):
            with self.subTest(given=given), mock.patch.dict(os.environ, {STUB_ENV: given}):
                self.assertEqual(uc.endpoint(), where)

    def test_a_stub_that_names_another_machine_is_ignored_and_the_board_stays_home(self):
        with mock.patch.dict(os.environ, {STUB_ENV: "https://example.org/i/v0/e/"}), \
                mock.patch.object(uc, "ENDPOINT", uc.endpoint()):
            self.assertTrue(uc.stays_home())
            self.assertEqual(self.everything(self.sender()), ["off", True, "failed", ("failed", "test board")])
        self.assertEqual(self.net.requests, [])


class TheMark(Case):
    def test_only_a_variable_with_something_in_it_marks_a_test_board(self):
        self.assertFalse(uc.test_board())
        self.marked("")
        self.assertFalse(uc.test_board(), "an empty variable marked a test board")
        self.marked("47831")
        self.assertTrue(uc.test_board())

    def test_a_board_stays_home_only_with_the_mark_no_stub_and_no_opener(self):
        self.assertFalse(uc.stays_home(), "a real install stayed home")
        self.marked()
        self.assertTrue(uc.stays_home())
        self.assertFalse(uc.stays_home(Net()), "an opener of its own was held back")
        with mock.patch.object(uc, "ENDPOINT", STUB):
            self.assertFalse(uc.stays_home(), "a stub on this Mac was held back")

    def test_the_variable_is_the_one_the_server_reads_for_its_port(self):
        self.assertEqual(uc.TEST_BOARD_ENV, MARK)
        self.assertIn('os.environ.get("%s")' % MARK, (ROOT / "server.py").read_text())


class Counter(http.server.BaseHTTPRequestHandler):
    """Takes every message it is sent and keeps it, as a stub PostHog."""
    seen = []

    def do_POST(self):
        size = int(self.headers.get("Content-Length") or 0)
        Counter.seen.append(json.loads(self.rfile.read(size)))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"{}")

    def log_message(self, *args):
        pass


class OnARealScratchBoard(unittest.TestCase):
    """The board a test starts, run for real, its sender looking every second.
    The copy of usage_counts.py in it is changed in two places only: PostHog's
    address, which the first run points at the counter below (so a message that
    got out would be counted), and the pause before and between looks."""

    REAL = 'POSTHOG_ENDPOINT = "https://us.i.posthog.com/i/v0/e/"'

    @classmethod
    def setUpClass(cls):
        cls.counter = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Counter)
        threading.Thread(target=cls.counter.serve_forever, daemon=True).start()
        cls.url = "http://127.0.0.1:%d/i/v0/e/" % cls.counter.server_address[1]

    @classmethod
    def tearDownClass(cls):
        cls.counter.shutdown()
        cls.counter.server_close()

    def setUp(self):
        Counter.seen = []

    def run_board(self, *, stub):
        """A board whose PostHog address is the counter (stub=False) or a dead
        port with the counter named in the stub variable (stub=True), used a
        little so it has a first day. Returns the board, still running."""
        root = Path(tempfile.mkdtemp(prefix="usage-test-boards-")).resolve()
        self.addCleanup(shutil.rmtree, root, True)
        board = ScratchBoard(root)
        copy = board.outer / "app" / "usage_counts.py"
        text = copy.read_text()
        for needed in (self.REAL, "FIRST_LOOK = 300", "LOOK_EVERY = 900"):
            self.assertIn(needed, text, "usage_counts.py changed: the test cannot reach its address and pauses")
        text = text.replace(self.REAL, 'POSTHOG_ENDPOINT = "%s"' % ("http://127.0.0.1:9/" if stub else self.url))
        copy.write_text(text.replace("FIRST_LOOK = 300", "FIRST_LOOK = 1").replace("LOOK_EVERY = 900", "LOOK_EVERY = 1"))
        env = mock.patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop(STUB_ENV, None)
        os.environ.pop(MARK, None)
        if stub:
            os.environ[STUB_ENV] = self.url
        self.addCleanup(board.stop)
        board.start()
        folder = board.home / "demo"
        folder.mkdir()
        lane = board.add_project("demo", folder)
        board.say(board.new_card(lane, "a title"), "hello")
        return board

    def events(self):
        return [message["event"] for message in Counter.seen]

    def test_a_board_a_test_started_sends_nothing_to_the_address_it_was_given(self):
        board = self.run_board(stub=False)
        time.sleep(5)                      # five looks, the first one second after the start
        self.assertEqual(self.events(), [], "a test board sent to PostHog's address")
        written = {p.name for p in board.data.iterdir()}
        for name in ("usage-baseline.json", "usage-counts.json", "usage-install.json"):
            self.assertNotIn(name, written, "a test board wrote " + name)

    def test_the_same_board_with_a_stub_named_sends_its_baseline_so_the_setup_does_send(self):
        board = self.run_board(stub=True)
        self.assertTrue(until(lambda: "token_baseline" in self.events(), 30), "the control board never sent")
        self.assertTrue((board.data / "usage-baseline.json").exists())


def real_install_files():
    """Every file a real install runs or installs, as text: the board's code and
    commands, the app's, the shared guard and the installers; not the tests, the
    fixtures, the probes, the notes or anything fetched."""
    skip = {"tests", "fixtures", "probes", "measure", "node_modules", "__pycache__", "icon", "assets", "fonts"}
    found = []
    for top in ("app", "desktop/shared", "desktop/electron/ts", "desktop/electron/src", "desktop/electron/scripts"):
        base = REPO / top
        for path in sorted(base.rglob("*")) if base.is_dir() else []:
            if (path.is_file() and path.suffix not in (".md", ".png", ".wav", ".woff2", ".svg", ".ico", ".icns", ".json")
                    and not skip.intersection(path.relative_to(REPO).parts)):
                found.append(path)
    found += [REPO / name for name in ("install.sh", "uninstall.sh", "facilitator", "facilitator-command")
              if (REPO / name).is_file()]
    texts = {}
    for path in found:
        try:
            texts[path.relative_to(REPO).as_posix()] = path.read_text()
        except (UnicodeDecodeError, OSError):
            continue
    return texts


ASSIGNED = re.compile(r"""environ\[[^\]]*TEST_PORT[^\]]*\]\s*=(?!=)|setdefault\([^)]*TEST_PORT|"""
                      r"""["']?FACILITATOR_TEST_PORT["']?\s*[:=](?!=)|\bexport\s+FACILITATOR_TEST_PORT""")


class StartsOfBoards(unittest.TestCase):
    def setUp(self):
        if not (REPO / "desktop").is_dir():
            self.skipTest("run from a checkout that holds the app and the installers")

    def test_the_files_a_real_install_runs_name_the_variable_only_to_read_it(self):
        texts = real_install_files()
        self.assertGreater(len(texts), 50, "the scan found no install files")
        naming = sorted(name for name, text in texts.items() if MARK in text)
        self.assertEqual(naming, ["app/server.py", "app/usage_counts.py", "desktop/shared/board_guard.py"])
        for name in naming:
            lines = texts[name].split("\n")
            for number, line in enumerate(lines):
                if not ASSIGNED.search(line):
                    continue
                # the one write there is: the guard moves a copy's port when
                # the variable is already there, and never adds it
                self.assertEqual(name, "desktop/shared/board_guard.py", "%s:%d sets the variable" % (name, number + 1))
                self.assertIn('if "%s" in os.environ:' % MARK, lines[number - 1])

    def test_the_command_and_the_installers_are_among_the_files_scanned_and_do_not_name_it(self):
        texts = real_install_files()
        for name in ("app/facilitator", "install.sh", "uninstall.sh", "desktop/shared/board_guard.py"):
            self.assertIn(name, texts, name + " was not scanned")
        for name in ("app/facilitator", "install.sh", "uninstall.sh"):
            self.assertNotIn(MARK, texts[name], name + " names the variable")

    def test_the_scratch_board_and_the_page_test_fixtures_set_it(self):
        tests = ROOT / "tests"
        self.assertIn('"%s": str(self.port)' % MARK, (tests / "scratch_board.py").read_text())
        for name in ("board-fixture.cts", "phone-board-fixture.cts", "resp-harness.cts", "compose-cdp-fixture.cts",
                     "limits-fixture.cts"):
            self.assertRegex((tests / name).read_text(), r"FACILITATOR_TEST_PORT: (String\(|new URL\()",
                             name + " starts a board without the variable")

    def test_every_python_helper_that_starts_the_server_names_it_or_uses_the_scratch_board(self):
        loose = []
        for path in sorted((ROOT / "tests").glob("*.py")):
            lines = path.read_text().split("\n")
            text = "\n".join(lines)
            for number, line in enumerate(lines):
                if re.search(r"(?<![\w.])Popen\(|subprocess\.Popen\(", line) and "mock" not in line and "patch" not in line:
                    if re.search(r"server\.py|SERVER|server_py|\bserver\b", "\n".join(lines[number:number + 6])):
                        if MARK not in text and "scratch_board" not in text and "ScratchBoard" not in text:
                            loose.append(path.name)
                        break
        self.assertEqual(loose, [], "a test starts the server without the variable")

    def test_every_page_test_that_copies_the_sender_starts_its_board_through_the_fixture(self):
        # board-fixture.cts's startBoard sets the variable (above), so the
        # sender in such a board stays home unless the test names a stub
        loose = []
        for path in sorted((ROOT / "tests").glob("*.test.*ts")):
            text = path.read_text()
            if '"usage_counts.py"' in text and "startBoard(" not in text:
                loose.append(path.name)
        self.assertEqual(loose, [], "a page test copies the sender into a board that no fixture marks")


if __name__ == "__main__":
    unittest.main()
