"""This Mac's operator, against a scratch board with its lock on (the agent key
asked for, as on a real board), on a free pair of ports and a scratch data
folder. Never the real board, the real app or the real data folder.

  poll      POST /operator/poll on the board's own port: with no key, or a
            wrong one, it is refused; with the board's agent key it answers
            {asks: []}; a page (the window's cookie alone) is not an operator
  machines  /machines marks this Mac's operator connected while a poll is held
            and not before one, with the version it sent
  one       the operator started the way the facilitator command starts it
            (start_operator) connects to the board; a second start finds it;
            status says so
  restart   the board stopped and started again: the operator is still the same
            process and connects again by itself
  moved     the board on another pair (mac.json written again): the same
            operator finds it at its next poll
  stop      stop_operator ends it, and a second stop finds nothing to stop
  idle      the board's own stop after three unused days (the stop the board
            starts for itself) ends the operator too, and says nothing of it
  folder    data/operator is for this account alone, as is mac.json, and the
            operator's log holds no key

    python3 -B -m unittest tests/test_operator_mac.py
"""

import importlib.machinery
import importlib.util
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scratch_board import NO_PROXY, ScratchBoard, free_pair, until  # noqa: E402


def load_cli(board_root):
    """The scratch board's own facilitator command, loaded as a module, so its
    start_operator and stop_operator work on the scratch data folder."""
    loader = importlib.machinery.SourceFileLoader("scratch_facilitator", str(board_root / "app" / "facilitator"))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


class LockedBoard(ScratchBoard):
    """The scratch board with its lock on: its own readiness look carries the
    agent key once the board has made one."""

    def call(self, method, route, body=None, page=False):
        try:
            key = self.key_file.read_text().strip()
        except OSError:
            key = ""
        request = urllib.request.Request(self.base + route, method=method,
                                         headers={"Authorization": "Bearer " + key} if key else {})
        try:
            with NO_PROXY.open(request, timeout=30) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, None
        except (OSError, ValueError):
            return None, None


class MacOperator(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="om-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = LockedBoard(cls.root)
        cls.board.start()
        sys.dont_write_bytecode = True
        cls.cli = load_cli(cls.board.outer)
        cls.folder = cls.board.data / "operator"

    @classmethod
    def tearDownClass(cls):
        try:
            cls.cli.stop_operator()
        finally:
            cls.board.stop()
            os.environ.pop("FACILITATOR_TEST_LOCK", None)
            shutil.rmtree(cls.root, ignore_errors=True)

    # -- calls
    def key(self):
        return self.board.key_file.read_text().strip()

    def call(self, method, route, body=None, key=None, headers=None):
        head = dict(headers or {})
        if key:
            head["Authorization"] = "Bearer " + key
        request = urllib.request.Request(self.board.base + route, method=method, headers=head,
                                         data=body.encode() if isinstance(body, str) else body)
        try:
            with NO_PROXY.open(request, timeout=30) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                try:
                    return refused.code, json.load(refused)
                except ValueError:
                    return refused.code, None

    def this_mac(self):
        status, said = self.call("GET", "/machines", key=self.key())
        self.assertEqual(status, 200)
        return next(m for m in said["machines"] if m["id"] == "this")

    def operator_pid(self):
        try:
            return int((self.folder / "operator.lock").read_text().strip() or 0)
        except (OSError, ValueError):
            return 0

    # -- the cases
    def test_2_poll_needs_the_agent_key(self):
        body = json.dumps({"answers": [], "version": "1"})
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", body)[0], 401)
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", body, key="x" * 43)[0], 401)
        status, said = self.call("POST", "/operator/poll?hold=0", body, key=self.key())
        self.assertEqual((status, said), (200, {"asks": []}))
        # a poll that is not JSON is refused in words
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", "nope", key=self.key())[0], 400)

    def test_3_a_page_is_not_an_operator(self):
        # the window's way in is a cookie, and with the lock on a page with no agent
        # key is turned away by the board's lock before the route is reached
        body = json.dumps({"answers": []})
        page = {"Origin": self.board.base, "Sec-Fetch-Site": "same-origin"}
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", body, headers=page)[0], 401)

    def test_1_machines_marks_the_operator(self):
        first = self.this_mac()
        self.assertIs(first["operator"]["connected"], False)
        self.call("POST", "/operator/poll?hold=0", json.dumps({"answers": [], "version": "7"}), key=self.key())
        later = self.this_mac()
        self.assertIs(later["operator"]["connected"], True)
        self.assertEqual(later["operator"]["version"], "7")

    def test_4_started_stays_one_survives_the_board_and_is_stopped(self):
        # a whole run of the real operator, started as the command starts it
        self.assertTrue(self.cli.start_operator(self.board.port))
        self.assertTrue(until(lambda: self.operator_pid(), 10))
        pid = self.operator_pid()
        self.assertTrue(until(lambda: self.this_mac()["operator"]["connected"], 20), "the operator did not connect")
        self.assertEqual(self.this_mac()["operator"]["version"], "1")

        # a second start finds the one that runs
        self.assertTrue(self.cli.start_operator(self.board.port))
        self.assertEqual(self.operator_pid(), pid)
        def status():
            return subprocess.run([sys.executable, "-B", str(self.cli.OPERATOR_PROGRAM), "--folder",
                                   str(self.folder), "status"], capture_output=True, text=True, timeout=30).stdout
        # its first poll is held for the board's hold time before it says so
        self.assertTrue(until(lambda: "Connected to your board" in status(), 30), status())

        # the folder and its files are for this account alone, and no key is in the log
        self.assertEqual(stat.S_IMODE(self.folder.stat().st_mode), 0o700)
        for name in ("mac.json", "operator.lock", "operator.state", "operator.log"):
            self.assertEqual(stat.S_IMODE((self.folder / name).stat().st_mode), 0o600, name)
        self.assertNotIn(self.key(), (self.folder / "operator.log").read_text())
        self.assertNotIn(self.key(), (self.folder / "operator.state").read_text())

        # the board stopped and started again: the same operator, connected again
        self.board.stop()
        time.sleep(1)
        self.assertEqual(self.operator_pid(), pid)
        self.board.start()
        self.assertTrue(until(lambda: self.this_mac()["operator"]["connected"], 30), "the operator did not come back")
        self.assertEqual(self.operator_pid(), pid)

        # the board on another pair: the command writes mac.json again and the
        # operator that runs finds it at its next poll
        self.board.stop()
        moved = free_pair()
        self.board.port = moved
        self.board.base = "http://127.0.0.1:%d" % moved
        (self.board.data / "run.config.json").write_text(json.dumps({"port": moved, "lanes": []}))
        self.board.start()
        self.assertTrue(self.cli.start_operator(moved))
        self.assertEqual(self.operator_pid(), pid)
        self.assertTrue(until(lambda: self.this_mac()["operator"]["connected"], 30), "the operator did not follow the board")

        # stop ends it, once
        self.assertTrue(self.cli.stop_operator())
        self.assertTrue(until(lambda: not _alive(pid), 10))
        self.assertFalse(self.cli.stop_operator())

    def test_5_the_boards_own_idle_stop_ends_the_operator(self):
        self.board.stop()
        self.assertTrue(self.cli.start_operator(self.board.port))
        pid = self.operator_pid()
        self.assertTrue(pid and _alive(pid))
        os.environ["FACILITATOR_UPDATE_FROM_BOARD"] = "1"
        try:
            idle = load_cli(self.board.outer)
        finally:
            os.environ.pop("FACILITATOR_UPDATE_FROM_BOARD", None)
        self.assertTrue(idle.FROM_BOARD)
        import contextlib
        import io
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            idle.stop_directly(idle.load_config(), ["stop"])
        self.assertTrue(until(lambda: not _alive(pid), 10), "the idle stop left the operator running")
        self.assertNotIn("keeps your agents running", said.getvalue())
        self.board.start()


def _alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


if __name__ == "__main__":
    unittest.main()
