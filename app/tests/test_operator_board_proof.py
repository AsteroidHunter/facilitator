"""This Mac's operator sends the board's agent key only to a board that has
proved it holds it (cards.Board): a call with a nonce of its own and no key is
answered with the key's HMAC over the board's port and the nonce. A program
that took the port while the board was down cannot make that, so it is sent
nothing, and neither is one that passes the question on to the board from
another port. Fake boards on free ports, never 8877, record every call.

  proof     the key goes to a board that proves it holds it, once for each key
            (a new key is proved anew), and the answer is read as before
  none      a program that gives no proof, a proof made with another key, one
            for another port, or one of the wrong shape (a character past ASCII
            included) is sent no key, and the call is a BoardError the operator
            treats as a board it cannot reach yet; nothing answering is the same
  before    a board from before the proof (no proof header) is sent the key only
            when the lock beside the key file names its port and a live pid
            this account may signal
  door      a board through a server's agent door asks for no proof: it is sent
            its lane's key, which its seal checks

    python3 -B -m unittest tests/test_operator_board_proof.py
"""

import json
import os
import secrets
import shutil
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import board as wire  # noqa: E402
import cards  # noqa: E402
import door  # noqa: E402
from scratch_board import REAL_PORTS  # noqa: E402

KEY = "k" * 43
NEW = "n" * 43
OTHER = "p" * 43
FILE = "the key file as it is when the board answers"


class Fake:
    """A board on a free port. It takes `takes`, turns any other key away with a
    401 and records every call as (path, Authorization, board nonce). proves says
    how it answers a call with a board nonce: None, with a proof made with the key
    it takes; False, with none; FILE, with the key file's key as it is then; or a
    function of the nonce and the port. It never seals an answer."""

    def __init__(self, takes, proves=None, key_file=None, after_proof=None, port=0):
        fake = self
        self.takes, self.proves, self.key_file, self.after_proof = takes, proves, key_file, after_proof
        self.seen = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                given, nonce = self.headers.get("Authorization"), self.headers.get(wire.BOARD_NONCE_HEADER)
                fake.seen.append((self.path, given, nonce))
                head = {}
                if nonce is not None:
                    made = fake.proof(nonce)
                    if made is not None:
                        head[wire.BOARD_PROOF_HEADER] = made
                if fake.takes is not None and given != "Bearer " + fake.takes:
                    status, body = 401, {"error": "locked"}
                else:
                    status, body = 200, {"boxes": [], "path": self.path}
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(data)))
                for name, value in head.items():
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(data)
                if nonce is not None and fake.after_proof is not None and len(fake.probes()) == 1:
                    fake.after_proof()

            do_POST = do_GET

        self.server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self.port = self.server.server_address[1]
        assert self.port not in REAL_PORTS
        self.base = "http://127.0.0.1:%d" % self.port
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def proof(self, nonce):
        if self.proves is False:
            return None
        if self.proves is None:
            return wire.board_proof(self.takes, self.port, nonce)
        if self.proves is FILE:
            return wire.board_proof(self.key_file.read_text().strip(), self.port, nonce)
        return self.proves(nonce, self.port)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()

    def keyed(self):
        return [given for _, given, _ in self.seen if given is not None]

    def probes(self):
        return [seen for seen in self.seen if seen[2] is not None]


class Proof(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-proof-", dir=os.environ.get("TMPDIR") or None)).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.key_file = self.root / "agent.key"
        self.key_file.write_text(KEY + "\n")

    def board(self, fake):
        return cards.Board(fake.base, self.key_file)

    def write(self, key):
        self.key_file.write_text(key + "\n")

    def test_the_key_goes_to_a_board_that_proves_it_holds_it(self):
        with Fake(KEY) as fake:
            status, answer = self.board(fake).call("GET", "/state")
        self.assertEqual((status, answer["path"]), (200, "/state"))
        self.assertEqual([(path, given is None, nonce is not None) for path, given, nonce in fake.seen],
                         [("/state", True, True), ("/state", False, False)])
        self.assertRegex(fake.probes()[0][2], r"^[0-9a-f]{32}$")
        self.assertEqual(fake.keyed(), ["Bearer " + KEY])

    def test_a_key_is_proved_once_and_a_new_key_is_proved_anew(self):
        with Fake(KEY) as fake:
            board = self.board(fake)
            for _ in range(3):
                self.assertEqual(board.call("GET", "/state")[0], 200)
            self.assertEqual(len(fake.probes()), 1)
            fake.takes = NEW
            self.write(NEW)
            self.assertEqual(board.call("GET", "/state")[0], 200)
        self.assertEqual(len(fake.probes()), 2)
        self.assertEqual(fake.keyed(), ["Bearer " + KEY] * 3 + ["Bearer " + NEW])

    def test_a_board_that_just_made_a_new_key_is_sent_it_at_once(self):
        # the file was read before the new key was in it: the proof is for the key it holds now
        with Fake(KEY) as fake:
            board = self.board(fake)
            real, reads = board._key, []

            def stale():
                reads.append(1)
                return OTHER if len(reads) == 1 else real()

            board._key = stale
            self.assertEqual(board.call("GET", "/state")[0], 200)
        self.assertEqual(fake.keyed(), ["Bearer " + KEY])

    def test_a_program_that_gives_no_proof_is_sent_no_key(self):
        with Fake(None, proves=False) as fake:
            with self.assertRaises(cards.BoardError) as raised:
                self.board(fake).call("GET", "/state")
        self.assertEqual(str(raised.exception), "the board on this port could not show it is yours")
        self.assertEqual(fake.keyed(), [])

    def test_a_proof_made_with_another_key_or_for_another_port_or_of_the_wrong_shape_is_sent_no_key(self):
        for name, proves in (("other key", lambda nonce, port: wire.board_proof(OTHER, port, nonce)),
                             ("other port", lambda nonce, port: wire.board_proof(KEY, port + 1, nonce)),
                             ("relayed", lambda nonce, port: wire.board_proof(KEY, 1, nonce)),
                             ("empty", lambda nonce, port: ""), ("short", lambda nonce, port: "0" * 63),
                             ("zeros", lambda nonce, port: "0" * 64),
                             # a byte past ASCII, read as latin-1, cannot be compared as a digest: no proof, and
                             # never an error that ends the thread that called
                             ("not ascii", lambda nonce, port: "\xe9" * 64),
                             ("ends past ascii", lambda nonce, port: wire.board_proof(KEY, port, nonce)[:63] + "\xe9")):
            with self.subTest(name):
                with Fake(KEY, proves=proves) as fake:
                    with self.assertRaises(cards.BoardError):
                        self.board(fake).call("GET", "/state")
                self.assertEqual(fake.keyed(), [])

    def test_a_call_that_gets_no_answer_drops_the_proof(self):
        # the operator runs for days: a program that takes the port while the board is down is not sent the key
        with Fake(KEY) as first:
            board = self.board(first)
            self.assertEqual(board.call("GET", "/state")[0], 200)
            self.assertEqual(board.call("GET", "/state")[0], 200)
            self.assertEqual(len(first.probes()), 1)
            port = first.port
        with self.assertRaises(cards.BoardError):
            board.call("GET", "/state")
        with Fake(None, proves=False, port=port) as squatter:
            with self.assertRaises(cards.BoardError):
                board.call("GET", "/state")
        self.assertEqual(squatter.keyed(), [])
        self.assertEqual(len(squatter.probes()), 1)

    def test_nothing_answering_is_a_board_error_and_sends_nothing(self):
        with Fake(KEY) as fake:
            base = fake.base
        with self.assertRaises(cards.BoardError):
            cards.Board(base, self.key_file).call("GET", "/state")

    def test_a_board_from_before_the_proof_is_sent_the_key_only_for_this_folders_live_server(self):
        with Fake(KEY, proves=False) as fake:
            lock = self.root / "server.lock"
            for name, record, held in (
                    ("no lock", None, False),
                    ("this port and a live pid", {"pid": os.getpid(), "port": fake.port, "bridge": fake.port + 1}, True),
                    ("another port", {"pid": os.getpid(), "port": fake.port + 2, "bridge": fake.port + 3}, False),
                    ("a dead pid", {"pid": 2 ** 22 + 12345, "port": fake.port}, False),
                    # the board runs as this account: a pid that may not be signalled is another account's
                    # process now (the number was used again), never this folder's board (pid 1 is launchd's)
                    ("another account's pid", {"pid": 1, "port": fake.port}, False),
                    ("no pid", {"port": fake.port}, False),
                    ("a text pid", {"pid": "1", "port": fake.port}, False),
                    ("a pid that is a group", {"pid": -1, "port": fake.port}, False),
                    ("broken", "not json", False)):
                with self.subTest(name):
                    lock.unlink(missing_ok=True)
                    if record is not None:
                        lock.write_text(record if isinstance(record, str) else json.dumps(record))
                    before = len(fake.keyed())
                    board = self.board(fake)
                    if held:
                        self.assertEqual(board.call("GET", "/state")[0], 200)
                        self.assertEqual(len(fake.keyed()), before + 1)
                    else:
                        with self.assertRaises(cards.BoardError):
                            board.call("GET", "/state")
                        self.assertEqual(len(fake.keyed()), before)

    def test_a_proof_that_does_not_match_is_never_made_up_for_by_the_lock(self):
        (self.root / "server.lock").write_text(json.dumps({"pid": os.getpid(), "port": 1}))
        with Fake(KEY, proves=lambda nonce, port: wire.board_proof(OTHER, port, nonce)) as fake:
            (self.root / "server.lock").write_text(json.dumps({"pid": os.getpid(), "port": fake.port}))
            with self.assertRaises(cards.BoardError):
                self.board(fake).call("GET", "/state")
        self.assertEqual(fake.keyed(), [])

    def test_a_board_through_a_servers_door_asks_for_no_proof(self):
        self.assertIs(cards.Board._proves, True)
        self.assertIs(door.DoorBoard._proves, False)
        self.assertIs(door.DoorBoard._renews, False)


if __name__ == "__main__":
    unittest.main()
