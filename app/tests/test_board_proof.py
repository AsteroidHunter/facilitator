"""The board proves it holds its agent key without sending it (server.py,
BoardLock; operator_link.board_proof), so the facilitator command, this Mac's
operator and the Mac app send the key only to the board and never to a program
that took its port while the board was down.

  proof     a request on the board's own port that carries a board nonce is
            answered with a proof header that matches the board's key and its
            own port, whatever the answer is: the lock's 401 and a route's 200
            alike
  none      no proof without the nonce, with a nonce of the wrong shape, on
            the phone's port, through the phone's door or the agent door, or
            while the board has no key; and the key is never in an answer
  new       a key made at the next start makes a proof of its own: the old key
            proves nothing for the new run
  port      the proof covers the board's own port, so a program on another port
            that relays the question to the board gets a proof that does not
            match the port it was asked on
  same      operator/board.py makes the same proof as operator_link.py
  logged    the key check (a GET of /state with a nonce and no key) is a DEBUG
            line of its own, not a refusal; every other refusal stays one

The board's application is driven in-process with its lock on, every file it
writes moved into a temporary folder; nothing listens on a port.

    python3 -B -m unittest tests/test_board_proof.py
"""

import asyncio
import hashlib
import hmac
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="board-proof-logs-"))
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "agent_operator"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_board_proof", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
operator_link = S.operator_link
import board as wire  # noqa: E402  the operator's own copy of the proof

CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
KEY = "k" * 43
NONCE = "0123456789abcdef" * 2
HEADER = "x-facilitator-board-proof"
NONCE_HEADER = "x-facilitator-board-nonce"


def scope_of(method, path, headers=None, server=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": b"",
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": server or ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, headers=None, server=None):
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": b"", "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, headers, server), receive, send)
    start = next(m for m in sent if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return start["status"], {k.decode().lower(): v.decode() for k, v in start.get("headers") or []}, body


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="board-proof-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "board proof", "items": [
            {"id": "m1", "bucket": "meta", "title": "First card", "project": "facilitator"}]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.lock = mock.patch.multiple(S, _board_lock=True, _agent_key=KEY)
        self.lock.start()
        S._load()
        self.app = S.BoardLock(S.build_app())

    def tearDown(self):
        self.lock.stop()
        self.paths.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    def ask(self, method="GET", path="/state", headers=None, server=None):
        return asyncio.run(ask(self.app, method, path, {**CURL, **(headers or {})}, server))

    def proof(self, key=KEY, port=None, nonce=NONCE):
        return operator_link.board_proof(key, S.PORT if port is None else port, nonce)


class Proof(Base):
    def test_the_locks_401_carries_a_proof_that_matches_the_key_and_the_port(self):
        status, head, body = self.ask(headers={NONCE_HEADER: NONCE})
        self.assertEqual(status, 401)
        self.assertEqual(head[HEADER], self.proof())
        self.assertNotIn(KEY.encode(), body)
        self.assertNotIn(KEY, "".join(head.values()))

    def test_a_routes_200_carries_it_too(self):
        status, head, _ = self.ask(headers={NONCE_HEADER: NONCE,
                                            "authorization": "Bearer " + KEY})
        self.assertEqual(status, 200)
        self.assertEqual(head[HEADER], self.proof())
        status, head, _ = self.ask("GET", "/unread", headers={NONCE_HEADER: NONCE})
        self.assertEqual((status, head[HEADER]), (200, self.proof()))

    def test_a_route_that_does_not_exist_and_a_post_carry_it_too(self):
        for method, path in (("GET", "/no-such-route"), ("POST", "/send"), ("POST", "/operator/poll")):
            with self.subTest(path=path):
                status, head, _ = self.ask(method, path, headers={NONCE_HEADER: NONCE})
                self.assertEqual(head.get(HEADER), self.proof(), (status, head))

    def test_the_headers_are_named_as_the_clients_send_them(self):
        self.assertEqual((operator_link.BOARD_NONCE_HEADER, operator_link.BOARD_PROOF_HEADER), (NONCE_HEADER, HEADER))
        self.assertEqual((wire.BOARD_NONCE_HEADER.lower(), wire.BOARD_PROOF_HEADER.lower()), (NONCE_HEADER, HEADER))

    def test_the_proof_is_the_hmac_of_the_port_and_the_nonce_under_the_key(self):
        wanted = hmac.new(KEY.encode(), f"facilitator-board-proof\n{S.PORT}\n{NONCE}".encode(),
                          hashlib.sha256).hexdigest()
        self.assertEqual(operator_link.board_proof(KEY, S.PORT, NONCE), wanted)
        self.assertEqual(wire.board_proof(KEY, S.PORT, NONCE), wanted)
        self.assertNotEqual(wire.board_proof(KEY, S.PORT + 1, NONCE), wanted)
        self.assertNotEqual(wire.board_proof("j" * 43, S.PORT, NONCE), wanted)
        self.assertNotEqual(wire.board_proof(KEY, S.PORT, "f" * 32), wanted)

    def test_a_new_key_makes_a_proof_of_its_own(self):
        other = "j" * 43
        with mock.patch.object(S, "_agent_key", other):
            _, head, _ = self.ask(headers={NONCE_HEADER: NONCE})
        self.assertEqual(head[HEADER], self.proof(key=other))
        self.assertNotEqual(head[HEADER], self.proof())

    def test_each_nonce_has_its_own_proof(self):
        other = "f" * 32
        _, first, _ = self.ask(headers={NONCE_HEADER: NONCE})
        _, second, _ = self.ask(headers={NONCE_HEADER: other})
        self.assertEqual(second[HEADER], self.proof(nonce=other))
        self.assertNotEqual(first[HEADER], second[HEADER])

    def test_the_proof_names_the_boards_own_port_whatever_the_request_names(self):
        # a program on another port that passes the question on gets the proof for the board's own port
        _, head, _ = self.ask(headers={NONCE_HEADER: NONCE, "host": "127.0.0.1:1"})
        self.assertEqual(head[HEADER], self.proof(port=S.PORT))
        self.assertNotEqual(head[HEADER], self.proof(port=1))


def server_lines(kind):
    found = []
    for path in sorted(LOGS.glob("server-*.log")):
        found += [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    return [line for line in found if line.get("kind") == kind]


class Logged(Base):
    def setUp(self):
        super().setUp()
        self.was = S.LOGGER.level
        S.LOGGER.setLevel(S.logging.DEBUG)
        self.before = (len(server_lines("refusal")), len(server_lines("proofcheck")))

    def tearDown(self):
        S.LOGGER.setLevel(self.was)
        super().tearDown()

    def written(self):
        return (len(server_lines("refusal")) - self.before[0], len(server_lines("proofcheck")) - self.before[1])

    def test_the_key_check_is_not_logged_as_a_refusal(self):
        for _ in range(3):
            status, head, _ = self.ask(headers={NONCE_HEADER: NONCE})
            self.assertEqual((status, head[HEADER]), (401, self.proof()))
        self.assertEqual(self.written(), (0, 3))

    def test_the_key_check_writes_nothing_at_the_usual_level(self):
        S.LOGGER.setLevel(S.logging.INFO)
        self.ask(headers={NONCE_HEADER: NONCE})
        self.assertEqual(self.written(), (0, 0))

    def test_a_stranger_with_no_key_is_still_logged(self):
        self.assertEqual(self.ask()[0], 401)
        self.assertEqual(self.written(), (1, 0))
        line = server_lines("refusal")[-1]
        self.assertEqual((line["route"], line["code"], line["reason"]), ("/state", 401, "no key or window cookie"))

    def test_a_nonce_on_another_route_or_of_the_wrong_shape_is_still_logged(self):
        self.ask("GET", "/thread", headers={NONCE_HEADER: NONCE})
        self.ask("GET", "/state", headers={NONCE_HEADER: "short"})
        self.ask("POST", "/send", headers={NONCE_HEADER: NONCE})
        self.assertEqual(self.written(), (3, 0))

    def test_a_board_with_no_key_logs_the_check_as_a_refusal(self):
        with mock.patch.object(S, "_agent_key", None):
            self.ask(headers={NONCE_HEADER: NONCE})
        self.assertEqual(self.written(), (1, 0))


class No(Base):
    def test_no_nonce_no_proof(self):
        for headers in ({}, {"authorization": "Bearer " + KEY}):
            status, head, _ = self.ask(headers=headers)
            self.assertNotIn(HEADER, head, status)

    def test_a_nonce_of_the_wrong_shape_gets_none(self):
        for nonce in ("", "short", "G" * 32, "0" * 31, "0" * 33, NONCE.upper(), NONCE + "\r\nX: y"):
            with self.subTest(nonce=nonce):
                status, head, _ = self.ask(headers={NONCE_HEADER: nonce})
                self.assertNotIn(HEADER, head)

    def test_the_operators_own_nonce_is_not_a_board_nonce(self):
        _, head, _ = self.ask(headers={operator_link.NONCE_HEADER: NONCE})
        self.assertNotIn(HEADER, head)

    def test_the_phones_port_gets_none(self):
        status, head, _ = self.ask(headers={NONCE_HEADER: NONCE},
                                   server=("127.0.0.1", S.BRIDGE_PORT))
        self.assertNotIn(HEADER, head, status)

    def test_a_request_through_tailscale_serve_gets_none(self):
        status, head, _ = self.ask(headers={NONCE_HEADER: NONCE,
                                            "x-forwarded-for": "100.64.0.9"})
        self.assertNotIn(HEADER, head, status)

    def test_a_board_with_no_key_gives_none(self):
        with mock.patch.object(S, "_agent_key", None):
            status, head, _ = self.ask(headers={NONCE_HEADER: NONCE})
        self.assertNotIn(HEADER, head, status)


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
