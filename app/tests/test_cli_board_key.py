"""The facilitator command and the board's key, which the board makes anew at
every start. The command reads data/agent.key at each call; a call made as the
board starts again can carry the key the file held an instant before, and
the board turns it away. The command then reads the file again and, when it
holds another key, asks once more with it. And the command sends the key only
to a board that has proved it holds it: a call with a nonce and no key is
answered with the key's HMAC over the board's port and the nonce.

  state      state() reads the board's state when the file changes its key
             between the call and the answer, and is REFUSED when the key was
             turned away and the file still holds it (no second call is made)
  calls      board_call() and the magic command's call, which share the helper,
             do the same; a call that is not a 401 is never made twice
  none       a file with no key is asked with none, and is not asked twice
  proof      the key goes to a board that proves it holds it, once for each key
             (a new key is proved anew), and to nothing else: no proof, a
             proof made with another key, a proof for another port (a program
             that passes the question on to the board), something that is not
             a proof's shape (a character past ASCII included, which raises
             nothing) and nothing answering all send no key; a question not
             answered within the call's own wait is the call's no answer, and
             no call goes on without the key; a board from before the proof
             is sent the key only when this folder's own server is what
             listens there

The fake board is a loopback server this test runs on a free port, never the
real board's. The command is loaded from this checkout, never run, and its
key file is a scratch file.

    python3 -B -m unittest tests/test_cli_board_key.py
"""

import hashlib
import hmac
import http.server
import importlib.machinery
import importlib.util
import json
import os
import shutil
import tempfile
import threading
import unittest
import unittest.mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent

OLD = "o" * 43
NEW = "n" * 43
OTHER = "p" * 43

STATE = {"title": "fixture board", "boxes": [], "listening": {}, "busy": {}, "listenerGap": {}}
NONCE = "X-Facilitator-Board-Nonce"
PROOF = "X-Facilitator-Board-Proof"
FILE = "the key file as it is when the board answers"


def proof_of(key, port, nonce):
    return hmac.new(key.encode(), f"facilitator-board-proof\n{port}\n{nonce}".encode(), hashlib.sha256).hexdigest()


def load_cli(logs):
    os.environ["FACILITATOR_LOG_DIR"] = str(logs)
    loader = importlib.machinery.SourceFileLoader("cli_under_test", str(APP / "facilitator"))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


class FakeBoard(http.server.ThreadingHTTPServer):
    """Takes one key, turns every other away with a 401, and records every call
    as (method, path, Authorization header, board nonce). A call with a board
    nonce is answered with a proof: made with the key it takes (proves=None),
    with another key or for another port (a function of the nonce and the
    port), with the key file's key as it is then (FILE), or none at all (False).
    `on_refusal` runs just before the first refusal of a call that carried a
    key, `before_probe` as the first question for a proof comes in and
    `after_probe` once it is answered, as a restart that finishes meanwhile
    would."""

    daemon_threads = True

    def __init__(self, takes, on_refusal=None, proves=None, after_probe=None, key_file=None, before_probe=None,
                 port=0):
        self.takes, self.on_refusal, self.proves = takes, on_refusal, proves
        self.after_probe, self.key_file, self.before_probe = after_probe, key_file, before_probe
        self.heard, self.refused = [], 0
        super().__init__(("127.0.0.1", port), Handler)

    @property
    def port(self):
        return self.server_address[1]

    def proof(self, nonce):
        if self.proves is False:
            return None
        if self.proves is None:
            return proof_of(self.takes, self.port, nonce)
        if self.proves is FILE:
            return proof_of(self.key_file.read_text().strip(), self.port, nonce)
        return self.proves(nonce, self.port)

    def keyed(self):
        return [h[2] for h in self.heard if h[2] is not None]

    def probes(self):
        return [h for h in self.heard if h[3] is not None]

    def handle_error(self, request, client_address):
        pass    # an answer written after the caller stopped waiting for it


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def answer(self, status, body, head=None):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for name, value in (head or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def serve(self):
        board = self.server
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(length)
        given, nonce = self.headers.get("Authorization"), self.headers.get(NONCE)
        board.heard.append((self.command, self.path, given, nonce))
        head = {}
        if nonce is not None:
            if board.before_probe is not None and len(board.probes()) == 1:
                board.before_probe()
            made = board.proof(nonce)
            if made is not None:
                head[PROOF] = made
        if board.takes is not None and given != "Bearer " + board.takes:
            if given is not None:
                board.refused += 1
                if board.on_refusal is not None and board.refused == 1:
                    board.on_refusal()
            self.answer(401, {"error": "this board answers only its own window and its agents"}, head)
        elif self.path.startswith("/state"):
            self.answer(200, STATE, head)
        elif self.path.startswith("/boom"):
            self.answer(500, {"error": "boom"}, head)
        else:
            self.answer(200, {"ok": True, "path": self.path}, head)
        if nonce is not None and board.after_probe is not None and len(board.probes()) == 1:
            board.after_probe()

    do_GET = do_POST = serve


class Base(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="cbk-", dir=os.environ.get("TMPDIR") or None)).resolve()
        self.logs = self.root / "logs"
        self.key_file = self.root / "agent.key"
        self.cli = load_cli(self.logs)
        self.cli.AGENT_KEY = self.key_file
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.addCleanup(os.environ.pop, "FACILITATOR_LOG_DIR", None)

    def board(self, takes, **more):
        board = FakeBoard(takes, key_file=self.key_file, **more)
        threading.Thread(target=board.serve_forever, daemon=True).start()
        self.addCleanup(board.server_close)
        self.addCleanup(board.shutdown)
        return board

    def write(self, key):
        self.key_file.write_text(key + "\n")

    def ours(self, yes=True):
        """What the command reads of the process on a port: this folder's own server, or not."""
        return unittest.mock.patch.object(self.cli, "server_process",
                                          lambda port: (((4321, ("x",)), None) if yes else (None, None)))


class BoardKey(Base):
    # -- state
    def test_state_is_the_state_when_the_key_changed_after_the_read(self):
        self.write(OLD)
        # the board has just made its new key: it is in the file by the time the proof is read
        board = self.board(NEW, before_probe=lambda: self.write(NEW))
        got = self.cli.state(board.port)
        self.assertIsNot(got, self.cli.REFUSED)
        self.assertEqual(got, STATE)
        self.assertEqual(board.keyed(), ["Bearer " + NEW])

    def test_a_call_turned_away_after_the_proof_is_asked_again_with_the_new_key(self):
        # a restart that finishes between the proof and the call: the board now takes the key the file now holds
        self.write(OLD)
        board = self.board(OLD, proves=FILE)

        def restarted():
            board.takes = NEW
            self.write(NEW)
        board.after_probe = restarted
        got = self.cli.state(board.port)
        self.assertEqual(got, STATE)
        self.assertEqual(board.keyed(), ["Bearer " + OLD, "Bearer " + NEW])
        self.assertEqual(len(board.probes()), 2, "a new key is proved anew")

    def test_a_key_turned_away_that_has_not_changed_is_refused_after_one_call(self):
        self.write(OLD)
        board = self.board(NEW, proves=lambda nonce, port: proof_of(OLD, port, nonce))
        self.assertIs(self.cli.state(board.port), self.cli.REFUSED)
        self.assertEqual(board.keyed(), ["Bearer " + OLD])

    def test_a_key_that_changed_to_one_that_is_turned_away_too_is_refused_after_two_calls(self):
        self.write(OLD)
        board = self.board(OTHER, proves=FILE, on_refusal=lambda: self.write(NEW))
        self.assertIs(self.cli.state(board.port), self.cli.REFUSED)
        self.assertEqual(board.keyed(), ["Bearer " + OLD, "Bearer " + NEW])

    def test_a_key_that_is_taken_is_sent_once(self):
        self.write(NEW)
        board = self.board(NEW)
        self.assertEqual(self.cli.state(board.port), STATE)
        self.assertEqual(board.keyed(), ["Bearer " + NEW])

    def test_the_boards_shape_is_still_read_from_a_state_got_on_the_second_call(self):
        self.write(OLD)
        board = self.board(OLD, proves=FILE)
        board.after_probe = lambda: (setattr(board, "takes", NEW), self.write(NEW))
        self.assertEqual(self.cli.board_state(board.port), STATE)

    # -- the other calls
    def test_board_call_asks_again_with_the_new_key(self):
        self.write(OLD)
        board = self.board(OLD, proves=FILE)
        board.after_probe = lambda: (setattr(board, "takes", NEW), self.write(NEW))
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("GET", "/remote/servers")
        self.assertEqual((status, said["ok"]), (200, True))
        self.assertEqual(board.keyed(), ["Bearer " + OLD, "Bearer " + NEW])

    def test_board_call_keeps_a_post_whole_on_the_second_call(self):
        self.write(OLD)
        board = self.board(OLD, proves=FILE)
        board.after_probe = lambda: (setattr(board, "takes", NEW), self.write(NEW))
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("POST", "/remote/forget?server=lab")
        self.assertEqual(status, 200)
        keyed = [(h[0], h[1]) for h in board.heard if h[2] is not None]
        self.assertEqual(keyed, [("POST", "/remote/forget?server=lab")] * 2)

    def test_board_call_gives_a_refusal_that_has_not_changed_as_it_is(self):
        self.write(OLD)
        board = self.board(NEW, proves=lambda nonce, port: proof_of(OLD, port, nonce))
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("GET", "/remote/servers")
        self.assertEqual(status, 401)
        self.assertEqual(len(board.keyed()), 1)

    def test_an_answer_that_is_not_a_401_is_never_asked_again(self):
        self.write(NEW)
        board = self.board(NEW)
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("GET", "/boom")
        self.assertEqual((status, said), (500, {"error": "boom"}))
        self.assertEqual(len(board.keyed()), 1)

    def test_the_magic_command_asks_again_with_the_new_key(self):
        self.write(OLD)
        board = self.board(OLD, proves=FILE)
        board.after_probe = lambda: (setattr(board, "takes", NEW), self.write(NEW))
        self.cli.board_port = lambda: board.port
        said = []
        with unittest.mock.patch("builtins.print", lambda *a, **k: said.append(a)):
            self.cli.cmd_magic(["magic", "0", "text", "hello"])
        self.assertEqual(board.keyed(), ["Bearer " + OLD, "Bearer " + NEW])
        self.assertTrue(json.loads(said[-1][0])["ok"])

    def test_a_file_with_no_key_asks_with_none_and_asks_once(self):
        board = self.board(NEW)
        self.assertIs(self.cli.state(board.port), self.cli.REFUSED)
        self.assertEqual(board.keyed(), [])
        self.assertEqual(board.probes(), [], "no key, so nothing to prove")

    def test_a_file_holding_something_else_is_no_key(self):
        self.key_file.write_text("not a key\n")
        board = self.board(NEW)
        self.assertIs(self.cli.state(board.port), self.cli.REFUSED)
        self.assertEqual(board.keyed(), [])


class Proof(Base):
    def test_the_key_goes_to_a_board_that_proves_it_holds_it(self):
        self.write(NEW)
        board = self.board(NEW)
        self.assertEqual(self.cli.state(board.port), STATE)
        # the question carries a nonce and no key; the key goes after
        self.assertEqual([(h[1], h[2] is None, h[3] is not None) for h in board.heard],
                         [("/state", True, True), ("/state", False, False)])
        self.assertRegex(board.probes()[0][3], r"^[0-9a-f]{32}$")

    def test_a_key_is_proved_once_and_a_new_key_is_proved_anew(self):
        self.write(NEW)
        board = self.board(NEW)
        for _ in range(3):
            self.assertEqual(self.cli.state(board.port), STATE)
        self.assertEqual(len(board.probes()), 1)
        board.takes = OLD
        self.write(OLD)
        self.assertEqual(self.cli.state(board.port), STATE)
        self.assertEqual(len(board.probes()), 2)
        self.assertEqual(board.keyed(), ["Bearer " + NEW] * 3 + ["Bearer " + OLD])

    def test_each_probe_has_a_nonce_of_its_own(self):
        self.write(NEW)
        first, second = self.board(NEW), self.board(NEW)
        self.cli.state(first.port)
        self.cli.state(second.port)
        self.assertNotEqual(first.probes()[0][3], second.probes()[0][3])

    def test_a_program_that_cannot_prove_is_sent_no_key(self):
        self.write(NEW)
        # it answers what it likes, and has no proof to give
        squatter = self.board(None, proves=False)
        with self.ours(False):
            self.assertEqual(self.cli.state(squatter.port), STATE)    # it answers a keyless call as it likes
        self.assertEqual(squatter.keyed(), [], "the key went to a program that gave no proof")

    def test_a_program_that_proves_with_another_key_is_sent_no_key(self):
        self.write(NEW)
        squatter = self.board(NEW, proves=lambda nonce, port: proof_of(OTHER, port, nonce))
        self.assertIs(self.cli.state(squatter.port), self.cli.REFUSED)
        self.assertEqual(squatter.keyed(), [])

    def test_a_program_that_passes_the_question_to_the_board_from_another_port_is_sent_no_key(self):
        self.write(NEW)
        real = self.board(NEW)
        # it relays the nonce to the board and gives back the board's proof, which is for the board's port
        relay = self.board(NEW, proves=lambda nonce, port: proof_of(NEW, real.port, nonce))
        self.assertIs(self.cli.state(relay.port), self.cli.REFUSED)
        self.assertEqual(relay.keyed(), [])
        self.assertEqual(self.cli.state(real.port), STATE)
        self.assertEqual(real.keyed(), ["Bearer " + NEW])

    def test_a_proof_of_a_wrong_shape_proves_nothing(self):
        self.write(NEW)
        for made in ("", "nope", "0" * 64, "0" * 63):
            with self.subTest(made=made):
                squatter = self.board(NEW, proves=lambda nonce, port, made=made: made)
                self.assertIs(self.cli.state(squatter.port), self.cli.REFUSED)
                self.assertEqual(squatter.keyed(), [])

    def test_a_proof_that_is_not_hex_proves_nothing_and_ends_nothing(self):
        # a header with a byte past ASCII (read as latin-1) cannot be compared as a digest: it is no proof, and
        # never an error the command, or the app's guard that loads it, falls over on
        self.write(NEW)
        for made in ("\xe9" * 64, proof_of(NEW, 0, "x")[:63] + "\xe9", " " * 64):
            with self.subTest(made=made):
                squatter = self.board(NEW, proves=lambda nonce, port, made=made: made)
                with self.ours(True):
                    self.assertIs(self.cli.state(squatter.port), self.cli.REFUSED)
                self.assertEqual(squatter.keyed(), [])

    def test_a_question_not_answered_in_time_is_no_answer_and_no_call_goes_without_the_key(self):
        # a board busy for a moment: had the call gone on without the key, the board would have turned it
        # away, which reads as a program that is not this folder's board (REFUSED, the guard's key-refused)
        self.write(NEW)
        free = threading.Event()
        busy, other = (self.board(NEW, before_probe=lambda: free.wait(5)) for _ in range(2))
        self.addCleanup(free.set)
        self.assertIsNone(self.cli.state(busy.port, timeout=0.5))
        self.cli.board_port = lambda: other.port
        self.assertEqual(self.cli.board_call("GET", "/remote/servers", timeout=0.5), (None, None))
        for board in (busy, other):
            self.assertEqual([h for h in board.heard if h[3] is None], [], "a call went on with no key")

    def test_the_question_waits_as_long_as_the_call_it_is_for(self):
        # a call that waits five seconds for its answer waits as long for the proof before it
        self.write(NEW)
        board = self.board(NEW, before_probe=lambda: threading.Event().wait(2.5))
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("GET", "/remote/servers", timeout=5)
        self.assertEqual((status, said["ok"]), (200, True))
        self.assertEqual(board.keyed(), ["Bearer " + NEW])

    def test_a_call_that_gets_no_answer_drops_the_proof(self):
        # a long-lived caller (the app's guard) must not send the key it proved a board for to a program that
        # took the port while the board was down
        self.write(NEW)
        board = self.board(NEW)
        port = board.port
        self.assertEqual(self.cli.state(port), STATE)
        self.assertEqual(self.cli.state(port), STATE)
        self.assertEqual(len(board.probes()), 1)
        board.shutdown()
        board.server_close()
        self.assertIsNone(self.cli.state(port))
        squatter = self.board(None, proves=False, port=port)
        with self.ours(False):
            self.assertEqual(self.cli.state(port), STATE)
        self.assertEqual(squatter.keyed(), [], "the key went to a program that took the port")
        self.assertEqual(len(squatter.probes()), 1, "the board was proved again")

    def test_nothing_answering_sends_nothing(self):
        self.write(NEW)
        board = self.board(NEW)
        port = board.port
        board.shutdown()
        board.server_close()
        self.assertIsNone(self.cli.state(port))

    def test_a_board_from_before_the_proof_is_sent_the_key_when_this_folders_server_listens_there(self):
        self.write(NEW)
        old = self.board(NEW, proves=False)
        with self.ours(True):
            self.assertEqual(self.cli.state(old.port), STATE)
        self.assertEqual(old.keyed(), ["Bearer " + NEW])

    def test_a_board_from_before_the_proof_is_sent_nothing_when_it_is_not_this_folders_server(self):
        self.write(NEW)
        old = self.board(NEW, proves=False)
        with self.ours(False):
            self.assertIs(self.cli.state(old.port), self.cli.REFUSED)
        self.assertEqual(old.keyed(), [])

    def test_a_proof_that_does_not_match_is_never_made_up_for_by_the_process(self):
        self.write(NEW)
        squatter = self.board(NEW, proves=lambda nonce, port: proof_of(OTHER, port, nonce))
        with self.ours(True):
            self.assertIs(self.cli.state(squatter.port), self.cli.REFUSED)
        self.assertEqual(squatter.keyed(), [])

    def test_board_call_and_the_magic_command_send_no_key_to_a_program_that_cannot_prove(self):
        self.write(NEW)
        squatter = self.board(None, proves=False)
        self.cli.board_port = lambda: squatter.port
        with self.ours(False):
            status, said = self.cli.board_call("POST", "/remote/pair/new?name=lab")
            self.assertEqual((status, said["ok"]), (200, True))
            with unittest.mock.patch("builtins.print", lambda *a, **k: None):
                self.cli.cmd_magic(["magic", "0", "text", "hello"])
        self.assertEqual(squatter.keyed(), [])
        self.assertEqual([h[1] for h in squatter.heard if h[3] is None],
                         ["/remote/pair/new?name=lab", "/magic?box=0&kind=text"])


if __name__ == "__main__":
    unittest.main()
