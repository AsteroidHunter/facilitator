"""This Mac's operator acts only on answers the real board sealed. A program that
answers on the board's port without the key the operator shares with the board
(as a program of another account could, after taking the port while the board is
down) gets nothing done: a fake board on a free port, never 8877, in a /tmp
folder, answers the operator's polls with a project whose agent to start, a
request to list a folder and one to make one, and a listen call with a card,
each with no seal, with a made-up seal, and with a seal made with another key.

  ignored   none of those is acted on: no agent is started or recorded, no folder
            is made, no answer is sent back, and the card is not handed over
  nothing   the fake board is never sent the shared key, the agent key or a
            proof made with the shared key, so it learns nothing it could use
            to pass as the board or as the operator; a board that cannot show
            it holds the agent key is not even asked for a card
  logged    the operator's log says why, in plain words, and its state says it
            is not connected
  earlier   a challenge from another board process (an earlier one, before a
            restart) proves nothing, and neither does a proof over other words
  key       the operator makes the shared key, for this account alone; the
            board only reads it and never makes the operator's folder

The real board's side, end to end with the scripted agent, is in
test_operator_lanes.py and test_operator_mac.py.

    python3 -B -m unittest tests/test_operator_board_check.py -v
"""

import json
import os
import secrets
import shutil
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agent_operator  # noqa: E402
import board as wire  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
from scratch_board import REAL_PORTS, operator_log, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")


class FakeBoard:
    """A board that does not hold the shared key. mode says how it seals its
    answers: "none" (as a board from before the check, or anything else that
    took the port), "made-up" (a seal of the right shape) or "other-key" (a
    real seal, with a key of its own). Every request it gets is kept."""

    def __init__(self, mode, asks, wanted=(), proves=None):
        self.mode, self.asks, self.wanted = mode, asks, list(wanted)
        self.proves = proves        # the agent key it answers a board nonce's question with a proof of, or None
        self.other = secrets.token_hex(32)
        self.seen = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"       # the proof's question and the call share a connection

            def log_message(self, *a):
                pass

            def answer(self, status, payload):
                body = json.dumps(payload).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                nonce = self.headers.get(wire.NONCE_HEADER) or ""
                asked = self.headers.get(wire.BOARD_NONCE_HEADER)
                if asked and fake.proves:
                    self.send_header(wire.BOARD_PROOF_HEADER, wire.board_proof(fake.proves, fake.port, asked))
                if fake.mode == "made-up":
                    self.send_header(wire.SEAL_HEADER, secrets.token_hex(32))
                elif fake.mode == "other-key":
                    self.send_header(wire.SEAL_HEADER, wire.answer_seal(fake.other, nonce, self.command, self.path,
                                                                        status, body))
                self.end_headers()
                self.wfile.write(body)

            def keep(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length) if length else b""
                fake.seen.append({"method": self.command, "path": self.path, "headers": dict(self.headers.items()),
                                  "body": body})
                return body

            def do_POST(self):
                self.keep()
                if self.path.startswith("/operator/poll"):
                    polls = sum(1 for r in fake.seen if r["path"].startswith("/operator/poll"))
                    challenge = "%d.%s.%s" % (int(time.monotonic()), secrets.token_hex(16), secrets.token_hex(16))
                    if polls % 2:
                        # the board's first answer to a poll with no proof: refused, with a challenge
                        self.answer(401, {"error": "only this Mac's operator asks this", "challenge": challenge})
                    else:
                        self.answer(200, {"asks": fake.asks, "wanted": fake.wanted, "challenge": challenge})
                elif self.path.startswith("/ack"):
                    self.answer(200, {"ok": True})
                else:
                    self.answer(404, {"error": "not found"})

            def do_GET(self):
                self.keep()
                if self.path.startswith("/wait"):
                    self.answer(200, {"box": "m1", "title": "Made up", "ack": "t", "messages": ["words the board never sent"]})
                else:
                    self.answer(404, {"error": "not found"})

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        assert self.port not in REAL_PORTS
        self.base = "http://127.0.0.1:%d" % self.port
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()

    def polls(self):
        return [r for r in self.seen if r["path"].startswith("/operator/poll")]


class SquatterIgnored(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-check-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.home = self.root / "home"
        self.allowed = self.home / "projects"
        self.allowed.mkdir(parents=True)
        # the folder questions are fenced to the account's home: here the scratch one
        patched = mock.patch.dict(os.environ, {"HOME": str(self.home)})
        patched.start()
        self.addCleanup(patched.stop)
        self.folder = self.root / "operator"
        self.folder.mkdir(mode=0o700)
        self.agent_key = secrets.token_urlsafe(32)
        (self.root / "agent.key").write_text(self.agent_key + "\n")
        self.secret = secrets.token_hex(32)
        (self.folder / "operator.key").write_text(self.secret + "\n")
        os.chmod(self.folder / "operator.key", 0o600)
        self.prompts = self.root / "prompts.log"
        self.table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                               "env": {"FAKE_ACP_PROMPTS": str(self.prompts)}}}
        self.asks = [
            {"id": "2-bbbb", "op": "dirs", "args": [str(self.home), ""]},
            {"id": "3-cccc", "op": "mkdir", "args": [str(self.allowed), "made-by-squatter"]},
        ]
        self.wanted = [{"lane": "squat", "folder": str(self.allowed), "project": "Squat", "since": time.time(),
                        "trusted": True}]

    def run_operator_against(self, fake):
        (self.folder / "mac.json").write_text(json.dumps({"board": fake.base, "key": str(self.root / "agent.key")}))
        mine = lanes.Lanes(self.folder, fake.base, self.root / "agent.key", table=self.table, home=str(self.allowed),
                           agent="fake")
        agent_operator.FOLDER = self.folder
        self.addCleanup(setattr, agent_operator, "FOLDER", None)
        stopping = threading.Event()
        rec = agent_operator.record()
        with mock.patch.object(agent_operator, "BACKOFF", (0.2,)):
            thread = threading.Thread(target=agent_operator.run, args=(rec, mine, stopping), daemon=True)
            thread.start()
            try:
                self.assertTrue(until(lambda: len(fake.polls()) >= 6, 20), "the operator stopped polling")
                time.sleep(0.5)     # anything it would do with the last answer has had its moment
            finally:
                stopping.set()
                thread.join(10)
        self.assertFalse(thread.is_alive())
        return mine

    def check_nothing_done(self, fake, mine):
        # no agent started or recorded, and the scripted agent never prompted
        self.assertEqual(mine.running(), [])
        self.assertFalse((self.folder / "agents.json").exists())
        self.assertFalse(self.prompts.exists())
        # no folder made
        self.assertFalse((self.allowed / "made-by-squatter").exists())
        # no answer sent back, and no proof: the operator never had a challenge it trusted
        for poll in fake.polls():
            self.assertEqual(json.loads(poll["body"])["answers"], [])
            names = {k.lower() for k in poll["headers"]}
            self.assertNotIn(wire.PROOF_HEADER.lower(), names)
            self.assertNotIn("authorization", names)
        # neither key went out in any form
        for request in fake.seen:
            sent = json.dumps(request["headers"]) + request["path"] + request["body"].decode("latin-1")
            self.assertNotIn(self.secret, sent)
            self.assertNotIn(self.agent_key, sent)
        log = operator_log(self.folder)
        self.assertIn("an answer on the board's port could not be checked as your board's, "
                      "so nothing in it was done; trying again", log)
        self.assertNotIn("connected to the board", log)
        self.assertIs(json.loads((self.folder / "operator.state").read_text())["connected"], False)

    def test_a_fake_board_with_no_seal_gets_nothing_done(self):
        with FakeBoard("none", self.asks, self.wanted) as fake:
            mine = self.run_operator_against(fake)
        self.check_nothing_done(fake, mine)

    def test_a_fake_board_with_a_made_up_seal_gets_nothing_done(self):
        with FakeBoard("made-up", self.asks, self.wanted) as fake:
            mine = self.run_operator_against(fake)
        self.check_nothing_done(fake, mine)

    def test_a_fake_board_sealing_with_a_key_of_its_own_gets_nothing_done(self):
        with FakeBoard("other-key", self.asks, self.wanted) as fake:
            mine = self.run_operator_against(fake)
        self.check_nothing_done(fake, mine)

    def test_a_card_from_a_fake_board_is_not_handed_to_an_agent(self):
        # a program that cannot show it holds the agent key is sent nothing, not even the call for a card
        for mode in ("none", "made-up", "other-key"):
            with self.subTest(mode=mode), FakeBoard(mode, []) as fake:
                api = cards.Board(fake.base, self.root / "agent.key", self.folder / "operator.key")
                with self.assertRaisesRegex(cards.BoardError, "could not show it is yours"):
                    cards.take_card(api, "squat", "helper", 1)
                self.assertEqual([r["path"].split("?")[0] for r in fake.seen], ["/state"])
                self.assertNotIn("authorization", {k.lower() for k in fake.seen[0]["headers"]})
        # one that does show it, and whose answers carry no seal of the key the operator shares with the
        # board, is sent the call, and the card it made up is not taken
        for mode in ("none", "made-up", "other-key"):
            with self.subTest(mode=mode, proves="the agent key"), FakeBoard(mode, [], proves=self.agent_key) as fake:
                api = cards.Board(fake.base, self.root / "agent.key", self.folder / "operator.key")
                with self.assertRaisesRegex(cards.BoardError, "could not be checked as your board's"):
                    cards.take_card(api, "squat", "helper", 1)
                # the confirmation was never sent: the claim was not taken up
                self.assertEqual([r["path"].split("?")[0] for r in fake.seen], ["/state", "/wait"])
        # with no shared key to check with, no call is made at all
        api = cards.Board("http://127.0.0.1:9", self.root / "agent.key", self.root / "missing.key")
        with self.assertRaisesRegex(cards.BoardError, "key file cannot be read"):
            cards.take_card(api, "squat", "helper", 1)


class Challenges(unittest.TestCase):
    """The board's side of the proof, without a board running."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-proof-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.board = operator_link.Remote(self.root / "data", self.root)
        self.assertIsNone(self.board.mac_key())
        self.assertFalse((self.root / "data" / "operator").exists())
        (self.root / "data" / "operator").mkdir(mode=0o700, parents=True)
        self.key = agent_operator.make_secret(self.root / "data" / "operator" / "operator.key")

    def proof(self, challenge, body, key=None):
        nonce = wire.new_nonce()
        return challenge + " " + wire.poll_proof(key or self.key, challenge, nonce, body), nonce

    def test_the_operator_makes_the_key_for_this_account_alone_and_the_board_reads_it(self):
        path = self.root / "data" / "operator" / "operator.key"
        self.assertTrue(wire.KEY_SHAPE.fullmatch(self.key))
        self.assertEqual(path.read_text().strip(), self.key)
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.board.mac_key(), self.key)
        self.assertEqual(wire.read_secret(path), self.key)
        path.write_text("not a key\n")
        self.assertIsNone(self.board.mac_key())
        self.assertEqual(wire.read_secret(path), "")

    def test_a_challenge_is_good_once_on_the_board_that_made_it(self):
        body = b'{"answers": []}'
        said, nonce = self.proof(self.board.mac_challenge(), body)
        # looked at before the body is read: live until it is used
        self.assertTrue(self.board.mac_live(said, nonce))
        self.assertTrue(self.board.mac_proven(said, nonce, body))
        self.assertFalse(self.board.mac_live(said, nonce))
        self.assertFalse(self.board.mac_proven(said, nonce, body))
        for junk in ("", "x", said.split(" ")[0], "1.2.3 " + "0" * 64):
            self.assertFalse(self.board.mac_live(junk, nonce), junk)
        # another board process (the same folder, after a restart) never made it
        later = operator_link.Remote(self.root / "data", self.root)
        said, nonce = self.proof(self.board.mac_challenge(), body)
        self.assertFalse(later.mac_proven(said, nonce, body))
        self.assertTrue(self.board.mac_proven(said, nonce, body))

    def test_a_proof_over_other_words_or_with_another_key_is_refused(self):
        body = b'{"answers": []}'
        challenge = self.board.mac_challenge()
        said, nonce = self.proof(challenge, body)
        self.assertFalse(self.board.mac_proven(said, nonce, b'{"answers": [{"id": "1"}]}'))
        self.assertFalse(self.board.mac_proven(said, wire.new_nonce(), body))
        said, nonce = self.proof(challenge, body, key=secrets.token_hex(32))
        self.assertFalse(self.board.mac_proven(said, nonce, body))
        for bad in ("", challenge, "x " + said.split(" ")[1], said + " more"):
            self.assertFalse(self.board.mac_proven(bad, nonce, body), bad)
        # none of those used the challenge up
        said, nonce = self.proof(challenge, body)
        self.assertTrue(self.board.mac_proven(said, nonce, body))

    def test_a_challenge_runs_out(self):
        body = b"{}"
        challenge = self.board.mac_challenge()
        said, nonce = self.proof(challenge, body)
        with mock.patch.object(operator_link.time, "monotonic",
                               return_value=time.monotonic() + operator_link.CHALLENGE_LIFE + 2):
            self.assertFalse(self.board.mac_proven(said, nonce, body))


if __name__ == "__main__":
    unittest.main()
