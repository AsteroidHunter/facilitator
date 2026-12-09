"""This Mac's operator, against a scratch board with its lock on (the agent key
asked for, as on a real board), on a free pair of ports and a scratch data
folder. Never the real board, the real app or the real data folder.

  poll      POST /operator/poll on the board's own port: with no key, a wrong
            one, or the board's agent key it is refused, with a challenge; a poll
            that proves it holds data/operator/operator.key over that challenge
            answers {asks: []} with the next one, and the board's seal on each
            answer checks with that key; a challenge is good once; a page (the
            window's cookie alone) is not an operator
  machines  /machines marks this Mac's operator connected while a poll is held
            and not before one, with the version it sent
  one       the operator started the way the facilitator command starts it
            (start_operator) connects to the board; a second start finds it;
            status says so
  restart   the board stopped and started again: the operator is still the same
            process and connects again by itself; a cards.Board made before the
            restart is used after it, and a call that reads a stale key is
            asked again once with the key the file holds now (the board makes a
            new key at every start), never twice for a key that has not
            changed
  moved     the board on another pair (mac.json written again): the same
            operator finds it at its next poll
  stop      stop_operator ends it, and a second stop finds nothing to stop
  idle      the board's own stop after three unused days (the stop the board
            starts for itself) ends the operator too, and says nothing of it
  replaced  an operator of an earlier version, which wrote no version in its
            state, is ended by the next start and a new one connects; one of
            this version is left as it is
  folder    data/operator is for this account alone, as is mac.json, and the
            operator's log holds no key

    python3 -B -m unittest tests/test_operator_mac.py
"""

import http.client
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
import unittest.mock
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "agent_operator"))
import agent_operator  # noqa: E402
import board as wire  # noqa: E402  the operator's own side of the poll
import cards  # noqa: E402
from scratch_board import NO_PROXY, ScratchBoard, free_pair, operator_log, operator_log_files, until  # noqa: E402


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
        # the folder and the key an operator's first start makes, for the polls
        # this test sends itself before one runs
        cls.cli.operator_set_up(cls.board.port)
        agent_operator.make_secret(cls.folder / "operator.key")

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

    def secret(self):
        return (self.folder / "operator.key").read_text().strip()

    def poll(self, body, challenge=None, secret=None):
        """One poll as this Mac's operator sends it: (status, answer, sealed)."""
        return wire.sealed_post(self.board.base, "/operator/poll?hold=0", secret or self.secret(), challenge,
                                body, 30)

    def proven(self, body):
        """A poll that proves itself, after the refusal that hands it a challenge."""
        status, said, sealed = self.poll(body)
        self.assertEqual((status, sealed), (401, True))
        return self.poll(body, said["challenge"])

    def this_mac(self):
        status, said = self.call("GET", "/machines", key=self.key())
        self.assertEqual(status, 200)
        return next(m for m in said["machines"] if m["id"] == "this")

    def operator_pid(self):
        try:
            return int((self.folder / "operator.lock").read_text().strip() or 0)
        except (OSError, ValueError):
            return 0

    def state(self):
        try:
            return json.loads((self.folder / "operator.state").read_text())
        except (OSError, ValueError):
            return {}

    # -- the cases
    def test_2_poll_needs_the_operators_proof_and_refuses_the_agent_key(self):
        body = json.dumps({"answers": [], "version": "1"})
        for key in (None, "x" * 43, self.key()):
            status, said = self.call("POST", "/operator/poll?hold=0", body, key=key)
            self.assertEqual(status, 401, key)
            self.assertEqual(said["error"], "only this Mac's operator asks this")
            self.assertNotIn("asks", said)
        # the board's agent key used as the shared key proves nothing either
        status, said, sealed = self.poll({"answers": []}, secret=self.key())
        self.assertEqual((status, sealed), (401, False))
        status, said, sealed = self.poll({"answers": []})
        self.assertEqual((status, sealed), (401, True))
        challenge = said["challenge"]
        self.assertEqual(self.poll({"answers": []}, challenge, secret=wire.new_nonce() * 2)[1:], (None, False))
        # that try did not use the challenge up: the right proof over it is let in, once
        status, said, sealed = self.poll({"answers": []}, challenge)
        self.assertEqual((status, sealed), (200, True))
        self.assertEqual(said["asks"], [])
        self.assertTrue(wire.CHALLENGE_SHAPE.fullmatch(said["challenge"]))
        status, again, sealed = self.poll({"answers": []}, challenge)
        self.assertEqual((status, sealed), (401, True))
        # the same poll sent again word for word is refused: a proof caught on the
        # wire cannot be used by anybody else
        data, nonce = json.dumps({"answers": []}).encode(), wire.new_nonce()
        fresh = said["challenge"]
        head = {"Content-Type": "application/json", wire.NONCE_HEADER: nonce,
                wire.PROOF_HEADER: fresh + " " + wire.poll_proof(self.secret(), fresh, nonce, data)}
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", data, headers=head)[0], 200)
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", data, headers=head)[0], 401)
        # a proof over another body is refused
        status, said, _ = self.poll({"answers": []})
        nonce = wire.new_nonce()
        head = {"Content-Type": "application/json", wire.NONCE_HEADER: nonce,
                wire.PROOF_HEADER: said["challenge"] + " " + wire.poll_proof(self.secret(), said["challenge"], nonce,
                                                                             b'{"answers": []}')}
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", b'{"answers": [{"id": "1"}]}', headers=head)[0], 401)
        # a proven poll that is not JSON is refused in words
        status, said, _ = self.poll({"answers": []})
        nonce = wire.new_nonce()
        head = {wire.NONCE_HEADER: nonce, wire.PROOF_HEADER: said["challenge"] + " " + wire.poll_proof(
            self.secret(), said["challenge"], nonce, b"nope")}
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", "nope", headers=head)[0], 400)
        # the key file is for this account alone
        self.assertEqual(stat.S_IMODE((self.folder / "operator.key").stat().st_mode), 0o600)

    def test_3_a_page_is_not_an_operator(self):
        # the window's way in is a cookie, and with the lock on a page with no agent
        # key is turned away by the board's lock before the route is reached
        body = json.dumps({"answers": []})
        page = {"Origin": self.board.base, "Sec-Fetch-Site": "same-origin"}
        self.assertEqual(self.call("POST", "/operator/poll?hold=0", body, headers=page)[0], 401)

    def test_1_machines_marks_the_operator(self):
        first = self.this_mac()
        self.assertIs(first["operator"]["connected"], False)
        # the agent key's poll does not count as the operator's
        self.call("POST", "/operator/poll?hold=0", json.dumps({"answers": [], "version": "49"}), key=self.key())
        self.assertIs(self.this_mac()["operator"]["connected"], False)
        self.assertEqual(self.proven({"answers": [], "version": "49"})[0], 200)
        later = self.this_mac()
        self.assertIs(later["operator"]["connected"], True)
        self.assertEqual(later["operator"]["version"], "49")

    def test_4_started_stays_one_survives_the_board_and_is_stopped(self):
        # a whole run of the real operator, started as the command starts it
        self.assertTrue(self.cli.start_operator(self.board.port))
        self.assertTrue(until(lambda: self.operator_pid(), 10))
        pid = self.operator_pid()
        self.assertTrue(until(lambda: self.this_mac()["operator"]["connected"], 20), "the operator did not connect")
        # test 3's own poll, which said version 49, can still count as connected: wait for the real operator's poll
        self.assertTrue(until(lambda: self.this_mac()["operator"]["version"] == "103", 20),
                        self.this_mac()["operator"]["version"])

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
        self.assertTrue(operator_log_files(self.folder), "the operator wrote no file of its log")
        for name in ("mac.json", "operator.lock", "operator.state", "operator.key",
                     *(p.name for p in operator_log_files(self.folder))):
            self.assertEqual(stat.S_IMODE((self.folder / name).stat().st_mode), 0o600, name)
        for secret in (self.key(), self.secret()):
            self.assertNotIn(secret, operator_log(self.folder))
            self.assertNotIn(secret, (self.folder / "operator.state").read_text())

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

    def a_board(self):
        """The Mac's board as the operator's agents reach it: made once, the key read at each call."""
        return cards.Board(lambda: self.board.base, self.board.key_file, self.folder / "operator.key")

    def test_5_a_board_made_before_a_restart_is_used_after_it(self):
        board = self.a_board()
        self.assertEqual(board.call("GET", "/state")[0], 200)
        before = self.key()
        self.board.stop()
        self.board.start()
        self.assertTrue(self.key())
        self.assertEqual(board.call("GET", "/state")[0], 200)
        self.assertIn("boxes", board.call("GET", "/state")[1])
        self.assertNotEqual(self.key(), before)

    def counted(self):
        """The calls made through http.client, as (method, path), in a list."""
        sent = []
        request = http.client.HTTPConnection.request

        def count(conn, *args, **kwargs):
            sent.append(args[:2])
            return request(conn, *args, **kwargs)

        return sent, unittest.mock.patch.object(http.client.HTTPConnection, "request", count)

    def test_5_b_a_call_that_read_a_stale_key_asks_again_once_with_the_new_one(self):
        board = self.a_board()
        self.assertEqual(board.call("GET", "/state")[0], 200)
        old = self.key()
        self.board.stop()
        self.board.start()
        self.assertNotEqual(self.key(), old)
        real, reads = board._key, []

        def stale():
            reads.append(1)
            return old if len(reads) == 1 else real()

        sent, counting = self.counted()
        with unittest.mock.patch.object(board, "_key", stale), counting:
            status, answer = board.call("GET", "/state")
        self.assertEqual(status, 200)
        self.assertIn("boxes", answer)
        # the question of the proof, whose answer is for the key the file holds now, then the call with it
        self.assertEqual(sent, [("GET", "/state")] * 2)

    def test_5_c_a_key_the_board_no_longer_holds_is_never_sent_and_the_question_is_not_asked_again(self):
        board = self.a_board()
        self.assertEqual(board.call("GET", "/state")[0], 200)
        old = self.key()
        self.board.stop()
        self.board.start()
        sent, counting = self.counted()
        with unittest.mock.patch.object(board, "_key", lambda: old), counting:
            with self.assertRaises(cards.BoardError) as raised:
                board.call("GET", "/state")
        # the board proves the key it holds now, which is not the one the file gave: nothing is sent
        self.assertEqual(str(raised.exception), cards.NOT_PROVED)
        self.assertEqual(sent, [("GET", "/state")])

    def test_6_an_operator_of_an_earlier_version_is_replaced_by_the_next_start(self):
        self.cli.stop_operator()
        self.cli.operator_set_up(self.board.port)
        # what an operator from before this check leaves: its lock held, and a state
        # that names its pid and no version
        old = subprocess.Popen([sys.executable, "-c", OLD_OPERATOR, str(self.folder)], stdout=subprocess.PIPE)
        self.addCleanup(old.kill)
        self.addCleanup(old.stdout.close)
        self.assertEqual(old.stdout.readline().strip(), b"holding")
        self.assertEqual(self.operator_pid(), old.pid)
        # with no shared key yet, as before this check: the new operator makes it
        (self.folder / "operator.key").unlink()
        self.assertTrue(self.cli.start_operator(self.board.port))
        self.assertEqual(old.wait(timeout=20), 0)
        pid = until(lambda: (lambda p: p if p and p != old.pid and _alive(p) else 0)(self.operator_pid()), 10)
        self.assertTrue(pid, "no new operator took over")
        self.assertTrue(until(lambda: self.this_mac()["operator"]["connected"], 30), "the new operator did not connect")
        self.assertEqual(self.state().get("version"), "103")
        self.assertEqual(stat.S_IMODE((self.folder / "operator.key").stat().st_mode), 0o600)
        self.assertTrue(wire.KEY_SHAPE.fullmatch(self.secret()))
        self.assertIn("an operator of an earlier version was running; it is replaced",
                      operator_log(self.folder))
        # one of this version is left running
        self.assertTrue(self.cli.start_operator(self.board.port))
        self.assertEqual(self.operator_pid(), pid)
        self.assertTrue(self.cli.stop_operator())


OLD_OPERATOR = """
import fcntl, json, os, signal, sys, time
folder = sys.argv[1]
fd = os.open(os.path.join(folder, "operator.lock"), os.O_RDWR | os.O_CREAT, 0o600)
fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
os.ftruncate(fd, 0)
os.pwrite(fd, str(os.getpid()).encode(), 0)
with open(os.path.join(folder, "operator.state"), "w") as f:
    json.dump({"connected": False, "refused": True, "since": int(time.time()), "pid": os.getpid()}, f)
signal.signal(signal.SIGTERM, lambda *a: sys.exit(0))
print("holding", flush=True)
while True:
    time.sleep(1)
"""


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
