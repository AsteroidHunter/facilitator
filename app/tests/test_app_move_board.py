"""The board's side of moving a Chrome-version board into the Mac app (server.py,
"the move into the Mac app"; app/app_download.py is the job it starts).

  hand-over  a board started on this branch's code lets in a window cookie whose
             hash is in a window-keys.json written the way v0.3.72 writes it, once
             the file holds it (the board reads the file again for a cookie it does
             not hold), and nothing without it. A board whose folder is still to
             move into the app (a move state, and the folder may move) keeps every
             cookie it was started over: the Chrome window that pressed Update
             reloads onto this board and is let in by the cookie it already has,
             which the whole move rests on. Any other board lets go of them, as it
             makes a new agent key at each start, so the app's window gets a new
             one from its guard, and the lock's page until then
  readings   every reading carries appMove, {run, state, stage, done, total, why},
             only where the folder may move and the job has a state file;
             GET /app-move answers the same, with the board's run
  start      the board starts the job (facilitator _app-move, in a session of its
             own, its output to a file) at its start when the state is wanted or
             failed for a cause the board tries again by itself, and with each daily
             look; never for a refusal only the person can settle (another app of that
             name, a board of its own in the app, the app not opening, closing or
             refusing the move); a state of running or opened with no job holding the
             lock and no marker becomes failed, closed
  offer      the job is started only when the release for the board's version has a disk
             image for this Mac's chip (or the app is already installed); with none, or with
             GitHub not reachable, nothing starts, nothing is logged but one line, and a
             wanted state with no job running is no reading, so no page is covered; a later
             start or daily look asks again
  again      POST /app-move/again from the board's own page starts it once more for
             a failed state; 409 while one runs or nothing failed; 403 for an agent
             or another origin

Everything here is a scratch board on a free pair of ports, with its own data
folder and its own home. Nothing real is read, started, stopped or moved.

    python3 -m unittest tests/test_app_move_board.py
"""

import atexit
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
from scratch_board import ScratchBoard, WindowBoard  # noqa: E402

try:
    import app_download  # noqa: E402
except ImportError:      # seen failing first
    app_download = None
from app_fixtures import StandIn  # noqa: E402

REAL_WHY_NOT_OFFERED = getattr(app_download, "why_not_offered", None)


class HandOver(unittest.TestCase):
    """The file v0.3.72's board wrote, in its shape, is the one this board reads."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="app-move-board-")).resolve()
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        with mock.patch.dict(os.environ, {"FACILITATOR_TEST_LOCK": "1"}):
            cls.board.start()

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    def test_the_cookie_written_the_way_v0372_writes_it_is_let_in_and_nothing_else_is(self):
        board = self.board
        # v0.3.72's _new_window_key: {"keys": [{"hash": sha256(value), "made": time}]}, here put
        # in the file once the board is up, as the app's guard puts a pass in at each ready
        written = json.loads((board.data / "window-keys.json").read_text())
        self.assertEqual(sorted(written), ["keys"])
        self.assertEqual(sorted(written["keys"][0]), ["hash", "made"])
        for route in ("/update", "/state"):
            status, said = board.call("GET", route, page=True)
            self.assertEqual(status, 200, (route, said))
            status, said = board.call("GET", route, headers={})
            self.assertEqual(status, 401, (route, said))


class HandOverRestart(unittest.TestCase):
    """A cookie in the file before the board starts is let go by the start."""

    def test_a_cookie_the_file_held_before_the_start_is_let_go_and_one_put_in_after_it_is_let_in(self):
        root = Path(tempfile.mkdtemp(prefix="app-move-board-")).resolve()
        board = WindowBoard(root)
        try:
            with mock.patch.dict(os.environ, {"FACILITATOR_TEST_LOCK": "1"}):
                board.start()
                self.assertEqual(board.call("GET", "/state", page=True)[0], 200)
                board.stop()
                board.let_window_in()      # the file as the first run left it
                ScratchBoard.start(board)  # the same board again, the file as the first run left it
            self.assertEqual(json.loads((board.data / "window-keys.json").read_text()), {"keys": []})
            self.assertEqual(board.call("GET", "/state", page=True)[0], 401, "a cookie of the run before opened the board")
            time.sleep(1.2)                # the board reads the file again for a cookie it lacks once a second
            board.let_window_in()
            self.assertEqual(board.call("GET", "/state", page=True)[0], 200)
        finally:
            board.stop()
            shutil.rmtree(root, ignore_errors=True)


class HandOverMoving(unittest.TestCase):
    """A folder still to move into the app keeps the cookies the file held: its window is
    the Chrome window of before the app, which no guard gives a new one."""

    def test_a_cookie_the_file_held_before_the_start_is_kept_while_the_folder_is_to_move(self):
        self.assertIsNotNone(app_download, "app/app_download.py does not exist yet")
        root = Path(tempfile.mkdtemp(prefix="app-move-board-")).resolve()
        board = WindowBoard(root)
        try:
            with mock.patch.dict(os.environ, {"FACILITATOR_TEST_LOCK": "1"}):
                board.start()
                self.assertEqual(board.call("GET", "/state", page=True)[0], 200)
                board.stop()
                # the board's clone folder (board.outer) holds no program.json and no install
                # record, so it may move on this Mac. A failed move only the person can try
                # again: the board starts no job and asks GitHub nothing for it, as it would
                # for wanted
                self.assertTrue(app_download.may_move(board.outer))
                app_download.write_state(board.outer, run=1, state="failed", why="closed")
                board.let_window_in()      # the file as the first run left it
                held = json.loads((board.data / "window-keys.json").read_text())
                ScratchBoard.start(board)  # the same board again, the file as the first run left it
            self.assertEqual(json.loads((board.data / "window-keys.json").read_text()), held)
            self.assertEqual(board.call("GET", "/state", page=True)[0], 200,
                             "the window of a folder still moving lost its cookie at the start")
            self.assertEqual(board.call("GET", "/state", headers={})[0], 401)
        finally:
            board.stop()
            shutil.rmtree(root, ignore_errors=True)


def _load_server():
    logs = tempfile.mkdtemp(prefix="app-move-board-logs-")
    atexit.register(shutil.rmtree, logs, True)
    os.environ["FACILITATOR_LOG_DIR"] = logs
    spec = importlib.util.spec_from_file_location("facilitator_server_app_move_test", HERE.parent / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module._save = lambda: None
    module._notify = lambda *a, **k: None
    return module


S = _load_server()


class Fake:
    """The job the board starts, standing in: every Popen is written down and answers as a
    process that runs until told it has ended."""

    def __init__(self):
        self.started = []
        self.running = True

    def popen(self, argv, **kwargs):
        self.started.append({"argv": argv, "kwargs": kwargs})
        outer = self

        class Proc:
            def poll(self):
                return None if outer.running else 0

            def wait(self, timeout=None):
                return 0
        return Proc()


class Board(unittest.TestCase):
    """The board's side, in this process with the clone folder a temporary one."""

    def setUp(self):
        self.assertIsNotNone(app_download, "app/app_download.py does not exist yet")
        self.dir = Path(os.path.realpath(tempfile.mkdtemp(prefix="app move board ")))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.clone = self.dir / "Clone"
        (self.clone / "data").mkdir(parents=True)
        self.fake = Fake()
        self.lines = []
        patches = [mock.patch.object(S, "CLONE", self.clone), mock.patch.object(S, "DATA", self.clone / "data"),
                   mock.patch.object(S.subprocess, "Popen", self.fake.popen),
                   mock.patch.object(S, "_info", lambda kind, box="", **f: self.lines.append((kind, f))),
                   mock.patch.object(S, "_app_move_proc", None),
                   mock.patch.object(app_download.sys, "platform", "darwin")]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        # the look at GitHub is stubbed to "on offer": no test here reaches GitHub. The Offer tests
        # below say otherwise, and one lets the real lookup ask a stand-in
        gate = mock.patch.object(app_download, "why_not_offered", return_value=None)
        self.gate = gate.start()
        self.addCleanup(gate.stop)

    def state(self, **fields):
        return app_download.write_state(self.clone, **fields)

    def query(self, local=True, same_origin=True, agent=False, gated=False):
        q = S.Query()
        q.local, q.same_origin, q.agent, q.gated = local, same_origin, agent, gated
        return q


class Readings(Board):
    def test_a_reading_carries_the_state_only_where_the_folder_may_move_and_has_one(self):
        self.assertIsNone(S._app_move_reading())                    # no state file
        self.state(run=2, state="running", stage="downloading", done=5, total=10)
        self.assertEqual(S._app_move_reading(), {"run": 2, "state": "running", "stage": "downloading", "done": 5,
                                                 "total": 10, "why": None})
        self.state(state="failed", stage=None, why="network", detail="a line for the log")
        self.assertEqual(S._app_move_reading()["why"], "network")
        self.assertNotIn("detail", S._app_move_reading())
        (self.clone / "data" / ".moved-to-app.json").write_text("{}")   # moved: nothing to cover
        self.assertIsNone(S._app_move_reading())
        (self.clone / "data" / ".moved-to-app.json").unlink()
        (self.clone / "program.json").write_text(json.dumps({"layout": "app"}))    # the app's own board
        self.assertIsNone(S._app_move_reading())
        (self.clone / "program.json").unlink()
        (self.clone / "data" / ".facilitator-install.json").write_text(json.dumps({"tests/node_modules": "x"}))
        self.assertIsNone(S._app_move_reading())

    def test_the_readings_and_what_moves_without_a_save_carry_it(self):
        # the other fields of the mark are not what is looked at here
        others = ("_listening", "_agents_reading", "_remote_reading", "_agent_typing_reading", "_crash_reading",
                  "_check_reading", "_update_reading", "_setup_reading", "_profile_needed", "_settings_rev",
                  "_reading_version", "_phone_code_mark", "_board_code_mark", "_speech_reading")
        with mock.patch.multiple(S, **{name: (lambda: None) for name in others}):
            self.state(run=1, state="running", stage="checking")
            self.assertEqual(S._quiet_fields()["appMove"]["stage"], "checking")
            mark = S._quiet_mark()
            self.state(stage="installing")
            self.assertNotEqual(S._quiet_mark(), mark, "the pages are not told it moved")

    def test_get_app_move_answers_the_same_and_the_run_of_the_board_to_a_local_page_only(self):
        self.state(run=1, state="opened", stage=None)
        status, said = S._get_app_move(self.query(), None)
        self.assertEqual(status, 200)
        self.assertEqual(said, {**S._app_move_reading(), "epoch": S.PHONE_EPOCH})
        self.assertEqual(S._get_app_move(self.query(local=False), None)[0], 404)
        (self.clone / "data" / "app-move.json").unlink()
        self.assertEqual(S._get_app_move(self.query(), None), (200, {"epoch": S.PHONE_EPOCH}))

    def test_the_routes_are_in_the_table(self):
        routes = {(route.path, tuple(sorted(route.methods - {"HEAD"}))) for route in S.ROUTES}
        self.assertIn(("/app-move", ("GET",)), routes)
        self.assertIn(("/app-move/again", ("POST",)), routes)


class Starting(Board):
    def test_the_board_starts_the_job_at_its_start_for_wanted_and_for_a_failure_it_tries_again_by_itself(self):
        for state, why in (("wanted", None), *(("failed", w) for w in app_download.AUTOMATIC)):
            self.fake.started.clear()
            self.state(run=1, state=state, why=why, stage=None)
            S._app_move_at_start()
            self.assertEqual(len(self.fake.started), 1, (state, why))
            S._app_move_proc = None
        call = self.fake.started[0]
        self.assertEqual(call["argv"], [sys.executable, str(self.clone / "facilitator"), "_app-move"])
        kwargs = call["kwargs"]
        self.assertTrue(kwargs["start_new_session"])
        self.assertEqual(kwargs["stdin"], subprocess.DEVNULL)
        self.assertEqual(kwargs["cwd"], str(self.clone))
        self.assertTrue((self.clone / "data" / "app-move-output.txt").exists())

    def test_never_for_a_refusal_only_the_person_can_settle_nor_a_finished_or_absent_move(self):
        for state, why in (("failed", "other-app"), ("failed", "holds-board"), ("failed", "open"), ("failed", "closed"),
                           ("failed", "move"), ("moved", None), ("opened", None)):
            self.state(run=1, state=state, why=why, stage=None)
            with mock.patch.object(app_download, "job_running", return_value=True):     # a live job: none of the above is touched
                S._app_move_at_start()
            self.assertEqual(self.fake.started, [], (state, why))
        (self.clone / "data" / "app-move.json").unlink()
        S._app_move_at_start()
        self.assertEqual(self.fake.started, [])

    def test_a_state_of_running_or_opened_with_no_job_and_no_marker_becomes_failed_closed(self):
        for state in ("running", "opened"):
            self.state(run=4, state=state, stage="downloading", why=None)
            S._app_move_at_start()
            after = app_download.read_state(self.clone)
            self.assertEqual((after["state"], after["why"], after["run"]), ("failed", "closed", 4), state)
            self.assertEqual(self.fake.started, [], "closed is not tried again by itself")
        # a job that holds the lock is left alone
        self.state(run=4, state="running", stage="checking", why=None)
        held = app_download.take_lock(self.clone)
        try:
            S._app_move_at_start()
        finally:
            held.close()
        self.assertEqual(app_download.read_state(self.clone)["state"], "running")
        # and so is a folder whose move is done: the marker is the end
        (self.clone / "data" / ".moved-to-app.json").write_text("{}")
        S._app_move_at_start()
        self.assertEqual(app_download.read_state(self.clone)["state"], "running")

    def test_one_job_at_a_time_ours_or_another_process(self):
        self.state(run=1, state="wanted")
        self.assertTrue(S._app_move_start("test"))
        self.assertFalse(S._app_move_start("test"), "a second job while ours runs")
        self.assertEqual(len(self.fake.started), 1)
        self.fake.running = False
        with mock.patch.object(app_download, "job_running", return_value=True):
            self.assertFalse(S._app_move_start("test"), "a job another process runs")
        self.assertTrue(S._app_move_start("test"))

    def test_the_daily_look_starts_it_once_while_it_is_still_so(self):
        self.state(run=1, state="failed", why="network", stage=None)
        S._app_move_after_look()
        self.assertEqual(len(self.fake.started), 1)
        S._app_move_after_look()
        self.assertEqual(len(self.fake.started), 1, "a job runs: not started again")
        self.fake.running = False
        self.state(state="failed", why="other-app")
        S._app_move_after_look()
        self.assertEqual(len(self.fake.started), 1)

    def test_the_update_clock_makes_the_look_and_then_the_move(self):
        self.state(run=1, state="wanted")
        calls = []
        with mock.patch.object(S, "_update_wanted", lambda: True), mock.patch.object(S, "_update_look", lambda: calls.append("look")), \
                mock.patch.object(S, "_app_move_after_look", lambda: calls.append("move")), \
                mock.patch.object(S, "_update_due", 0.0), mock.patch.object(S, "UPDATE_TICK", 0.01):
            S._STOPPING.clear()
            thread = threading.Thread(target=S._update_clock, daemon=True)
            thread.start()
            ends = time.monotonic() + 5
            while "move" not in calls and time.monotonic() < ends:
                time.sleep(0.02)
            S._STOPPING.set()
            thread.join(5)
            S._STOPPING.clear()
        self.assertEqual(calls[:2], ["look", "move"])


class Offer(Board):
    """The job starts only when a download is on offer for this version and chip."""

    def test_no_offer_starts_nothing_shows_nothing_and_leaves_the_state_as_it_is(self):
        self.gate.return_value = "release v0.5.20 has no Facilitator-0.5.20.dmg"
        for state, why in (("wanted", None), *(("failed", w) for w in app_download.AUTOMATIC)):
            self.lines.clear()
            self.state(run=1, state=state, why=why, stage=None, detail="")
            before = app_download.read_state(self.clone)
            S._app_move_at_start()
            S._app_move_after_look()
            self.assertEqual(self.fake.started, [], (state, why))
            self.assertEqual(app_download.read_state(self.clone), before, "the state file is left as it is")
            self.assertEqual([kind for kind, _ in self.lines], ["appmove", "appmove"], "one log line for each look")
            self.assertEqual({fields["outcome"] for _, fields in self.lines}, {"notoffered"})
        self.assertTrue((self.clone / "data" / "app-move.json").exists())

    def test_a_download_on_offer_starts_it_as_before(self):
        self.gate.return_value = None
        self.state(run=1, state="wanted", stage=None)
        S._app_move_at_start()
        self.assertEqual(len(self.fake.started), 1)
        self.gate.assert_called_once_with(self.clone)

    def test_a_job_that_runs_is_not_looked_for_a_download_again(self):
        self.state(run=1, state="wanted", stage=None)
        S._app_move_at_start()
        self.assertEqual(self.gate.call_count, 1)
        S._app_move_after_look()
        self.assertEqual(self.gate.call_count, 1, "no look at GitHub while a job runs")

    def test_wanted_with_no_job_running_is_no_reading_and_a_job_running_makes_it_one(self):
        self.state(run=1, state="wanted", stage=None)
        self.assertIsNone(S._app_move_reading())
        self.assertEqual(S._get_app_move(self.query(), None), (200, {"epoch": S.PHONE_EPOCH}))
        self.assertTrue(S._app_move_start("test"))
        self.assertEqual(S._app_move_reading()["state"], "wanted", "the job is starting: the cover may come up")
        self.fake.running = False
        self.assertIsNone(S._app_move_reading(), "the job is gone and the state is still wanted")
        with mock.patch.object(app_download, "job_running", return_value=True):
            self.assertEqual(S._app_move_reading()["state"], "wanted", "a job another process runs")

    def test_a_failed_run_is_still_a_reading_whether_or_not_a_download_is_on_offer(self):
        self.gate.return_value = "no release"
        self.state(run=3, state="failed", why="network", stage=None)
        S._app_move_at_start()
        self.assertEqual(self.fake.started, [])
        self.assertEqual(S._app_move_reading()["why"], "network")

    def test_an_unreachable_github_is_no_offer_and_nothing_is_shown_or_raised(self):
        # the real lookup, against a stand-in that is not there: not the stub
        self.gate.side_effect = REAL_WHY_NOT_OFFERED
        index = self.clone / "app" / "index.html"
        index.parent.mkdir(parents=True)
        index.write_text('<span id="npversion">v0.5.20</span>')
        site = StandIn()
        source = site.source
        site.close()
        env = {"FACILITATOR_APP_SOURCE": source, "FACILITATOR_APP_TEST_REQUIREMENT": 'cdhash H"00"',
               "FACILITATOR_APP_FOLDER": str(self.dir / "Applications"), "FACILITATOR_APP_PROFILE": str(self.dir / "Profile")}
        self.state(run=1, state="wanted", stage=None)
        with mock.patch.dict(os.environ, env), mock.patch.object(app_download, "chip", return_value="arm64"):
            S._app_move_at_start()
            self.assertIsNone(S._app_move_reading())
        self.assertEqual(self.fake.started, [])
        self.assertEqual(app_download.read_state(self.clone)["state"], "wanted")
        self.assertEqual([(kind, fields["outcome"]) for kind, fields in self.lines], [("appmove", "notoffered")])
        self.assertIn("GitHub could not be reached", self.lines[0][1]["reason"])


class Again(Board):
    def test_a_failed_state_is_started_again_from_the_boards_own_page(self):
        for why in ("network", "other-app", "holds-board", "open", "closed", "move", "signature"):
            self.fake.started.clear()
            S._app_move_proc = None
            self.state(run=1, state="failed", why=why, stage=None)
            status, said = S._post_app_move_again(self.query(), b"")
            self.assertEqual((status, said), (200, {"ok": True}), why)
            self.assertEqual(len(self.fake.started), 1, why)

    def test_nothing_failed_or_a_job_running_is_a_409(self):
        self.state(run=1, state="wanted")
        self.assertEqual(S._post_app_move_again(self.query(), b"")[0], 409)
        self.state(state="failed", why="network")
        self.assertEqual(S._post_app_move_again(self.query(), b"")[0], 200)
        self.assertEqual(S._post_app_move_again(self.query(), b"")[0], 409, "a job runs now")
        (self.clone / "data" / "app-move.json").unlink()
        S._app_move_proc = None
        self.assertEqual(S._post_app_move_again(self.query(), b"")[0], 409)

    def test_an_agent_another_origin_or_a_remote_page_is_refused(self):
        self.state(run=1, state="failed", why="network")
        self.assertEqual(S._post_app_move_again(self.query(agent=True), b"")[0], 403)
        self.assertEqual(S._post_app_move_again(self.query(same_origin=False), b"")[0], 403)
        self.assertEqual(S._post_app_move_again(self.query(local=False, gated=True), b"")[0], 403)
        self.assertEqual(self.fake.started, [])


if __name__ == "__main__":
    unittest.main()
