"""A settled card (server.py: _post_settle) waits on nobody, so the board's other
readers of "waiting on the person" agree without being taught about it:

  push       a phone is not woken for a card settled after its turn went out, and still
             is for any other card that turned to the person
  turn       the card is at rest with the ball on the agent's side, so the
             ready-to-test flag is refused on it (_await_reader_test); a settled card
             whose answer is in still counts for the sound a rule asks for at the
             person's turn (_sound_turn_now, _answer_in), one that rested before does not
  ends       the person's message, a reply and Done pop the mark where each sets the state
             itself, and /unsettle restores the card as it stood

The server is loaded as a module, every file it writes moved into a temporary folder.

    python3 -B -m unittest tests/test_settled_card.py -v
"""

import asyncio
import importlib.util
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="settled-logs-"))


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_settled", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}


async def ask(app, method, path, query="", body=b""):
    sent, given = [], [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
             "server": ("127.0.0.1", S.PORT), "root_path": "",
             "headers": [(k.encode(), v.encode()) for k, v in {"host": f"127.0.0.1:{S.PORT}", **CURL}.items()]}
    await app(scope, receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Settled(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="settled-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "settled", "items": [
            {"id": "m1", "bucket": "meta", "title": "Move invoices", "project": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Which sender address", "project": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "An ordinary card", "project": "facilitator"}]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        S._load()
        self.app = S.build_app()
        status, said = self.call("POST", "/reply", "box=m2&agent=claude", b"asks for:: [[Move invoices]]\nWhich address?")
        self.assertEqual(status, 200, said)

    def tearDown(self):
        self.paths.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    def call(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body))

    def card(self, bid):
        return S._box(bid)

    def test_a_settled_card_is_at_rest_and_waits_on_nobody(self):
        card = self.card("m2")
        self.assertEqual((card["state"], card["ball"]), ("yours", "you"))
        self.assertTrue(S._await_reader_test(card), "yellow: a test may be flagged ready")
        status, said = self.call("POST", "/settle", "box=m2&agent=claude")
        self.assertEqual((status, said["settled"]), (200, True), said)
        card = self.card("m2")
        self.assertEqual((card["state"], card["ball"]), ("rest", "me"))
        self.assertEqual(S._shown(card), "queued", "grey on every page")
        self.assertTrue(S._sound_turn_now(card), "the answer is in: a sound a rule left rings at once")
        self.assertTrue(S._answer_in(card))
        self.assertFalse(S._await_reader_test(card))
        self.assertEqual(S._settled_reading(card), {"settled": card["settled"]["ts"]})
        self.assertEqual(S._settled_reading(self.card("m3")), {})
        self.assertEqual(S._settled_row(self.card("m3")), {"settled": None})

    def test_a_phone_is_not_woken_for_a_card_settled_before_the_push_went_out(self):
        checks = []
        auth = mock.Mock()
        auth.has_session_digest.return_value = True

        def bridge():
            checks.append(1)
            return False, "no bridge in the test", ""
        S._state["push_subs"] = [{"endpoint": "https://push.example/1", "session": "s"}]
        with mock.patch.object(S, "_BRIDGE_AUTH", auth), mock.patch.object(S, "_push_bridge_available", bridge):
            S._push_turn("m3")
            self.assertEqual(len(checks), 1, "an ordinary card is pushed as it was")
            self.call("POST", "/settle", "box=m2&agent=claude")
            S._push_turn("m2")
            self.assertEqual(len(checks), 1, "a card settled after its turn sends nothing")
            self.call("POST", "/unsettle", "box=m2&agent=claude")
            S._push_turn("m2")
            self.assertEqual(len(checks), 2, "a card the person has to answer again is pushed")

    def test_unsettle_gives_back_the_turn_and_a_card_that_rested_stays_at_rest(self):
        self.call("POST", "/settle", "box=m2&agent=claude")
        self.call("POST", "/unsettle", "box=m2&agent=claude")
        card = self.card("m2")
        self.assertEqual((card["state"], card["ball"]), ("yours", "you"))
        self.assertNotIn("settled", card)
        # a question card that already rests (dismissed, say) is settled as it is and taken off the same
        card["ball"], card["state"] = "me", "rest"
        status, said = self.call("POST", "/settle", "box=m2&agent=claude")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.card("m2")["settled"]["was"], "rest")
        self.call("POST", "/unsettle", "box=m2&agent=claude")
        card = self.card("m2")
        self.assertEqual((card["state"], card["ball"]), ("rest", "me"), "it was not the person's turn before")
        # one that rested before it was settled has no answer in: nothing rings at once on it
        self.call("POST", "/settle", "box=m2&agent=claude")
        self.assertFalse(S._sound_turn_now(self.card("m2")))
        self.assertFalse(S._answer_in(self.card("m2")))

    def test_the_marks_end_where_the_state_is_set(self):
        for how in ("send", "reply", "done"):
            with self.subTest(end=how):
                self.card("m2")["ball"], self.card("m2")["state"] = "you", "yours"
                self.call("POST", "/settle", "box=m2&agent=claude")
                self.assertIn("settled", self.card("m2"))
                if how == "send":
                    self.assertEqual(self.call("POST", "/send", "box=m2", b"use billing")[0], 200)
                elif how == "reply":
                    self.assertEqual(self.call("POST", "/reply", "box=m2&agent=claude", b"One more thing")[0], 200)
                else:
                    S._mark_box_done(self.card("m2"))
                self.assertNotIn("settled", self.card("m2"))
                self.card("m2").update({"done": False, "pending": []})
                S._rest(self.card("m2"))


if __name__ == "__main__":
    unittest.main()
