"""A phone push a network drop held back (server.py: _push_turn, _push_let_go,
_push_late_look, _push_late_clock). The Node file push-held.test.cts plays it
end to end on a board; these cases pin the rules one at a time, with the bridge
check and the push service stood in for:

  holds      a drop reason holds this phone and every phone after it, a send the
             service could not be reached for holds that phone, and any other
             answer or skip holds nothing and lets a held phone go
  fold       two quick turns on one card keep the newer, whichever finishes last
  let go     each reason a held push needs no sending any more, and the one
             pushdrop line it writes (the reason, nothing else)
  look       it asks nothing while nothing is held, writes nothing while the link
             is down, and sends once it is back, saying how late; the send asks
             again what the look asked
  clock      the wait doubles to its longest after rounds that reached no phone and
             goes back after one that did; no thread exists until main() starts it

The server is loaded as a module, every file it writes moved into a temporary folder.

    python3 -B -m unittest tests/test_push_held.py -v
"""

import asyncio
import importlib.util
import json
import os
import shutil
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="push-held-logs-"))


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_push_held", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
UP = (True, "", "https://board.example")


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


def clear_held():
    with S._lock:
        S._push_held.clear()


def held():
    with S._lock:
        return dict(S._push_held)


class PushHeld(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="push-held-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "held", "items": [
            {"id": "m2", "bucket": "meta", "title": "Which sender address", "project": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "An ordinary card", "project": "facilitator"}]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        clear_held()
        S._load()
        self.app = S.build_app()
        # no phone is subscribed yet, so this reply queues no push of its own
        status, said = self.call("POST", "/reply", "box=m2&agent=claude", b"Which sender address should the invoices use?")
        self.assertEqual(status, 200, said)
        card = S._box("m2")
        self.assertTrue(S._answer_in(card) and card["turn_ts"], "the card is the person's turn")
        self.assertLess(card.get("seen", 0), card.get("replies", 0), "and unread")
        self.turn = card["turn_ts"]
        # what the code wrote down and what the services were asked
        self.log, self.errors, self.sent = [], [], []
        self.answers = {}   # endpoint -> (status, words) a push service gives; 201 by default
        self.bridge_asked = []
        self.bridge = [UP]   # the answers the bridge check gives in turn; the last one stays
        auth = mock.Mock()
        auth.has_session_digest.return_value = True

        def info(kind, box="", /, **fields):
            self.log.append((kind, box, fields))

        def error(kind, box="", /, **fields):
            self.errors.append((kind, box, fields))

        def bridge():
            self.bridge_asked.append(1)
            return self.bridge.pop(0) if len(self.bridge) > 1 else self.bridge[0]

        def push_one(sub, payload):
            self.sent.append(sub["endpoint"])
            return self.answers.get(sub["endpoint"], (201, ""))

        for patch in (mock.patch.object(S, "_BRIDGE_AUTH", auth),
                      mock.patch.object(S, "_info", info), mock.patch.object(S, "_error", error),
                      mock.patch.object(S, "_push_bridge_available", bridge),
                      mock.patch.object(S, "_push_one", push_one)):
            patch.start()
            self.addCleanup(patch.stop)

    def tearDown(self):
        clear_held()
        self.paths.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    def call(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body))

    def subscribe(self, *names):
        with S._lock:
            S._state["push_subs"] = [{"endpoint": f"https://push.example/{n}", "session": "s", "keys": {}}
                                     for n in names]
        return [f"https://push.example/{n}" for n in names]

    def lines(self, kind):
        return [fields for k, _, fields in self.log if k == kind]

    # ---- what a turn holds ----

    def test_a_drop_holds_this_phone_and_every_phone_after_it(self):
        one, two, three = self.subscribe("one", "two", "three")
        self.bridge = [UP, (False, "tailscale disconnected", "")]
        self.assertTrue(S._push_turn("m2"), "the first phone's service answered")
        self.assertEqual(self.sent, [one], "the second phone was not tried")
        self.assertEqual(held(), {("m2", two): self.turn, ("m2", three): self.turn})
        self.assertEqual(self.lines("pushskip"), [{"reason": "tailscale disconnected"}])

    def test_each_drop_reason_holds_and_each_choice_holds_nothing(self):
        for reason, holds in (("tailscale disconnected", True), ("tailscale status unavailable", True),
                              ("serve status unavailable", True), ("bridge not serving this board", False),
                              ("tailscale unavailable", False), ("no bridge in the test", False)):
            with self.subTest(reason=reason):
                clear_held()
                one, two = self.subscribe("one", "two")
                self.bridge = [(False, reason, "")]
                self.assertFalse(S._push_turn("m2"), "no service was reached")
                self.assertEqual(held(), {("m2", one): self.turn, ("m2", two): self.turn} if holds else {})
        self.assertEqual(S.PUSH_DROP_REASONS, ("tailscale disconnected", "tailscale status unavailable",
                                               "serve status unavailable"))

    def test_a_service_out_of_reach_holds_that_phone_and_any_other_answer_lets_it_go(self):
        one, = self.subscribe("one")
        self.answers[one] = (0, "timed out")
        self.assertFalse(S._push_turn("m2"))
        self.assertEqual(held(), {("m2", one): self.turn})
        self.assertEqual(self.lines("push")[-1]["reason"], "unreachable timed out")
        self.assertNotIn("late", self.lines("push")[-1], "a live send does not say it was late")
        for code in (201, 410, 403):
            with self.subTest(status=code):
                with S._lock:
                    S._push_held[("m2", one)] = self.turn
                    S._state["push_subs"] = [{"endpoint": one, "session": "s", "keys": {}}]
                self.answers[one] = (code, "")
                self.assertTrue(S._push_turn("m2"), "the service answered")
                self.assertEqual(held(), {}, "the notification was taken or refused")

    def test_a_signing_failure_lets_the_phone_go(self):
        one, = self.subscribe("one")
        with S._lock:
            S._push_held[("m2", one)] = self.turn
        with mock.patch.object(S, "_push_one", side_effect=ValueError("bad key")):
            self.assertFalse(S._push_turn("m2"))
        self.assertEqual(held(), {}, "a later try would fail the same way")
        self.assertEqual([k for k, _, _ in self.errors], ["pushfail"])

    def test_a_card_with_no_turn_holds_nothing(self):
        self.subscribe("one")
        self.bridge = [(False, "tailscale disconnected", "")]
        S._push_turn("m3")
        self.assertEqual(held(), {})

    def test_two_quick_turns_keep_the_newer(self):
        one, = self.subscribe("one")
        self.bridge = [(False, "tailscale disconnected", "")]
        S._push_turn("m2")
        self.assertEqual(held(), {("m2", one): self.turn})
        newer = self.turn + 5
        S._box("m2")["turn_ts"] = newer
        S._push_turn("m2")
        self.assertEqual(held(), {("m2", one): newer})
        # the older turn's thread finishing last changes nothing, held or answered
        S._box("m2")["turn_ts"] = self.turn
        S._push_turn("m2")
        self.assertEqual(held(), {("m2", one): newer}, "the older turn did not replace the newer")
        self.bridge = [UP]
        S._push_turn("m2")
        self.assertEqual(held(), {("m2", one): newer}, "the older turn's answer did not let the newer go")

    # ---- what a look lets go ----

    def hold(self, endpoint, ts=None):
        with S._lock:
            S._push_held[("m2", endpoint)] = self.turn if ts is None else ts

    def let_go(self, reason, box="m2", now=None):
        """One look over the held push for this phone: it is let go, with one
        line saying why and nothing else, and Tailscale is never asked. What the
        route that arranged the card wrote is cleared first."""
        self.log.clear()
        if now is None:
            found = S._push_late_look()
        else:
            with mock.patch.object(S.time, "time", return_value=now):
                found = S._push_late_look()
        self.assertEqual(found, "idle")
        self.assertEqual(held(), {})
        self.assertEqual(self.lines("pushdrop"), [{"reason": reason}])
        self.assertEqual([k for k, _, _ in self.log], ["pushdrop"], "nothing else was written")
        self.assertEqual([b for k, b, _ in self.log], [box])
        self.assertEqual(self.bridge_asked, [], "nothing was left to send, so Tailscale was not asked")
        self.assertEqual(self.sent, [])

    def test_a_deleted_card_is_let_go(self):
        one, = self.subscribe("one")
        with S._lock:
            S._push_held[("m9", one)] = self.turn   # no card has this id
        self.let_go("card deleted", box="m9")

    def test_a_newer_turn_is_let_go_for_it_pushes_for_itself(self):
        one, = self.subscribe("one")
        self.hold(one, self.turn - 1)
        self.let_go("newer turn")

    def test_a_card_the_person_answered_is_let_go(self):
        one, = self.subscribe("one")
        self.hold(one)
        self.assertEqual(self.call("POST", "/send", "box=m2", b"use billing")[0], 200)
        self.assertFalse(S._answer_in(S._box("m2")))
        self.let_go("not the person's turn")

    def test_a_card_settled_after_its_turn_is_let_go(self):
        one, = self.subscribe("one")
        self.hold(one)
        self.assertEqual(self.call("POST", "/settle", "box=m2&agent=claude")[0], 200)
        self.let_go("card settled")

    def test_a_card_the_person_opened_is_let_go(self):
        one, = self.subscribe("one")
        self.hold(one)
        S._box("m2")["seen"] = S._box("m2")["replies"]
        self.let_go("card opened")

    def test_a_turn_older_than_a_day_is_let_go(self):
        one, = self.subscribe("one")
        self.hold(one)
        self.let_go("turn older than a day", now=self.turn + S.PUSH_TTL + 1)

    def test_a_subscription_taken_away_is_let_go(self):
        one, = self.subscribe("one")
        self.hold(one)
        self.subscribe()
        self.let_go("subscription gone")

    def test_a_push_the_person_still_needs_is_kept_a_day_less_a_second(self):
        one, = self.subscribe("one")
        self.hold(one)
        self.bridge = [(False, "tailscale disconnected", "")]
        with mock.patch.object(S.time, "time", return_value=self.turn + S.PUSH_TTL - 1):
            self.assertEqual(S._push_late_look(), "down")
        self.assertEqual(held(), {("m2", one): self.turn})
        self.assertEqual(self.lines("pushdrop"), [])

    # ---- the look ----

    def test_a_look_with_nothing_held_asks_nothing_and_writes_nothing(self):
        self.subscribe("one")
        self.assertEqual(S._push_late_look(), "idle")
        self.assertEqual(self.bridge_asked, [])
        self.assertEqual(self.log, [])

    def test_a_look_while_the_link_is_down_writes_nothing_and_keeps_the_push(self):
        one, = self.subscribe("one")
        self.hold(one)
        self.bridge = [(False, "tailscale disconnected", "")]
        self.assertEqual(S._push_late_look(), "down")
        self.assertEqual(self.bridge_asked, [1])
        self.assertEqual(self.log, [], "no line while the link is down")
        self.assertEqual(self.sent, [])
        self.assertEqual(held(), {("m2", one): self.turn})

    def test_a_look_once_the_link_is_back_sends_to_the_phones_held_and_says_how_late(self):
        one, two = self.subscribe("one", "two")
        self.hold(two)   # the first phone was reached live; only the second was held
        before = dict(S._box("m2"))
        with mock.patch.object(S.time, "time", return_value=self.turn + 41.7):
            self.assertEqual(S._push_late_look(), "sent")
        self.assertEqual(self.sent, [two])
        self.assertEqual(held(), {})
        late = self.lines("push")
        self.assertEqual(len(late), 1)
        self.assertEqual(late[0]["late"], 41)
        self.assertEqual({"host", "rec", "status", "reason", "late"}, set(late[0]))
        # a late push leaves the card as it was: the chime follows turn_ts, the unread mark seen and replies
        after = S._box("m2")
        for key in ("turn_ts", "seen", "replies", "state", "ball"):
            self.assertEqual(after.get(key), before.get(key), key)

    def test_a_look_that_reaches_no_phone_keeps_the_push_for_the_next(self):
        one, = self.subscribe("one")
        self.hold(one)
        self.answers[one] = (0, "timed out")
        self.assertEqual(S._push_late_look(), "missed")
        self.assertEqual(held(), {("m2", one): self.turn})
        self.answers[one] = (201, "")
        self.assertEqual(S._push_late_look(), "sent")
        self.assertEqual(held(), {})

    def test_a_late_send_asks_again_at_the_send_what_the_look_asked(self):
        """The look lets the lock go while it asks Tailscale, so a late send
        checks again: what changed in that moment sends nothing."""
        one, = self.subscribe("one")
        # the live path reached the phone since the look, and let it go
        self.assertFalse(S._push_turn("m2", [one]))
        self.assertEqual(self.sent, [], "a phone already reached was told again")
        # the card turned again since the look: that turn pushes for itself
        self.hold(one, self.turn - 1)
        self.assertFalse(S._push_turn("m2", [one]))
        # the person opened the card since the look
        self.hold(one)
        S._box("m2")["seen"] = S._box("m2")["replies"]
        self.assertFalse(S._push_turn("m2", [one]))
        self.assertEqual(self.sent, [], "a late notification went out for a card read or turned again")
        self.assertEqual(held(), {("m2", one): self.turn}, "the next look lets it go and says why")
        # still unread and still held for this turn: it goes, once
        S._box("m2")["seen"] = 0
        self.assertTrue(S._push_turn("m2", [one]))
        self.assertEqual(self.sent, [one])
        self.assertEqual(held(), {})

    # ---- the clock ----

    def run_clock(self, looks):
        """Runs the clock over these looks (a name, or an exception to raise) and
        returns the waits it asked for, the last of which stopped it."""
        waits = []

        class Stopping:
            def wait(self, seconds):
                waits.append(seconds)
                return len(waits) > len(looks)

        order = iter(looks)

        def look():
            found = next(order)
            if isinstance(found, Exception):
                raise found
            return found

        with mock.patch.object(S, "_STOPPING", Stopping()), mock.patch.object(S, "_push_late_look", look):
            S._push_late_clock()
        return waits

    def test_the_wait_doubles_after_rounds_that_reached_no_phone_up_to_the_longest(self):
        self.assertEqual((S.PUSH_RETRY_WAIT, S.PUSH_RETRY_MAX), (30.0, 300.0))
        self.assertEqual(self.run_clock(["missed"] * 5), [30, 60, 120, 240, 300, 300])

    def test_the_wait_goes_back_after_a_round_that_reached_a_phone_or_when_idle(self):
        self.assertEqual(self.run_clock(["missed", "missed", "sent", "missed", "idle", "missed"]),
                         [30, 60, 120, 30, 60, 30, 60])

    def test_a_link_still_down_leaves_the_wait_as_it_was(self):
        self.assertEqual(self.run_clock(["missed", "down", "down", "missed", "sent"]),
                         [30, 60, 60, 60, 120, 30])

    def test_a_look_that_fails_is_written_once_for_each_kind_and_the_clock_goes_on(self):
        waits = self.run_clock([RuntimeError("x"), RuntimeError("y"), ValueError("z"), "missed"])
        self.assertEqual(waits, [30, 30, 30, 30, 60])
        self.assertEqual([k for k, _, _ in self.errors], ["pushclock", "pushclock"])

    def test_no_clock_thread_exists_until_main_starts_it(self):
        self.assertNotIn("push-late", [t.name for t in threading.enumerate()])


if __name__ == "__main__":
    unittest.main()
