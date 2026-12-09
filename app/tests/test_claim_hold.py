"""A lane's claim on a card is taken back after 15 minutes with no reply, except
while the listener it was handed to keeps listening through its agent's turn
(server.py: _wait_poll, _listener_in_touch, LISTENER_TOUCH), driven through the
board's own application with the lane's clock in the test's hands and the
claim's age set back by the test.

  held      a claim whose listener keeps listening (/wait keep= naming the
            claim's receipt, as the operator's does) is kept past 15 minutes
            while that /wait is open, and for LISTENER_TOUCH after it ends; then
            it is taken back
  none      a claim with no listener is taken back after 15 minutes, its card
            first in the lane's queue again, and not before
  clock     the board clock does the same with no listen call on any lane
            (_steal_back in _sweep_clocks), and keeps a claim its listener
            keeps listening through
  terminal  a listener in a terminal holds no /wait while it works, so its
            claim is taken back after 15 minutes as before, even when a /wait of
            its own (no keep) is open on the lane again
  successor a listener that was never handed the claim (an operator that
            replaced the one holding it) keeps nothing, whatever it names
  again     /fresh with held=1 gives the claim's receipt, and a listener that
            names it (an operator handing the card to its agent again) keeps it
  restart   after the board starts, a lane counts as in touch for
            LISTENER_TOUCH, so a long turn's claim is not taken back before the
            operator's listener comes back
  reply     a reply naming its claim lands only while the lane holds the card
            under that claim: sent again after its answer was lost, when new
            words have put the card back with the lane, it is refused and the
            newer claim stands
  take      a listen call with take=0 hands over no card, even one that waits
            once the claim's reply lands, and keeps the claim it names as any
            does; the next call that takes cards is handed it
  release   the lane's agent lets its claim go with nothing posted: what the
            claim handed over leaves the queue unanswered but stays on the card
            as read until the next reply takes it, words that came after
            it wait and put the card back in the lane's queue, a card answered
            before goes back to the person's turn it had (yellow, not grey) with
            no new turn time, and a never-answered card stays new; a release
            naming an older receipt, or a card the lane does not hold, lets
            nothing go, and a page is refused

    python3 -m unittest tests/test_claim_hold.py
"""

import asyncio
import importlib.util
import json
import os
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="claim-hold-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_claim_hold", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
MINUTE = 60.0
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
PAGE_WRITE = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
              "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141", "origin": f"http://127.0.0.1:{S.PORT}"}


def scope_of(method, path, query="", headers=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None, until=None):
    """One request through app: (status, answer). until, when given, holds the
    connection open until it is set, as a listener's long poll is held."""
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        if until is not None:
            await until.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class ClaimHold(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="claim-hold-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "claim hold", "items": [
            {"id": "m1", "bucket": "meta", "title": "A long job", "project": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Another card", "project": "facilitator"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        # the lane's clock is the test's: it moves only when the test moves it
        self.now = 1_000_000.0
        self.clock = mock.patch.object(S, "_lane_now", lambda: self.now)
        self.clock.start()
        self.start = S._lane_start
        S._lane_start = self.now - 10 * MINUTE      # the board started a while ago
        S._lane_heard.clear()
        S._keepers.clear()
        S._keep_ended.clear()
        S._load()
        # a second lane, whose listen calls sweep the steal-back too
        S._state["projects"] = [{"id": "demo", "name": "demo", "dir": "/home/you/demo"}]
        S._register_lane("demo")
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault("demo", empty)
        for lane in S.LANES:
            S._waiters[lane] = 0
            S._last_wait[lane] = 0.0
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.clock.stop()
        self.paths.stop()
        S._lane_start = self.start
        S._lane_heard.clear()
        S._keepers.clear()
        S._keep_ended.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def run_(self, coro):
        return asyncio.run(coro)

    def agent(self, method, path, query="", body=b""):
        return self.run_(ask(self.app, method, path, query, body, CURL))

    def later(self, seconds):
        self.now += seconds

    def claimed(self, keep, words=b"please do the long job"):
        """The person writes on m1 and the lane's listener claims it and confirms
        the claim; with keep, its next listen call names the claim's receipt, as
        the operator's does, and has ended. The receipt."""
        status, _ = self.run_(ask(self.app, "POST", "/send", "box=m1", words, PAGE_WRITE))
        self.assertEqual(status, 200)
        S._typed_at.clear()     # past the person's typing hold
        status, claim = self.listen()
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        status, said = self.agent("POST", "/ack", "project=facilitator&token=" + claim["ack"])
        self.assertEqual((status, said.get("ok")), (200, True), said)
        self.assertEqual(S._state["busy"]["facilitator"], "m1")
        if keep:
            self.assertEqual(self.listen(keep=claim["ack"]), (200, {"idle": True}))
        return claim["ack"]

    def listen(self, keep=None, take=True):
        """One listen call on the lane that answers at once: (status, answer).
        take False asks it to hand over no card (take=0)."""
        query = ("project=facilitator&timeout=0&agent=opus" + ("&keep=" + keep if keep else "")
                 + ("" if take else "&take=0"))

        async def listen():
            stays = asyncio.Event()     # the listener stays on the line until it is answered
            return await ask(self.app, "GET", "/wait", query, headers=CURL, until=stays)

        return self.run_(listen())

    def aged(self, minutes):
        """The claim is this many minutes old."""
        S._state["busy_ts"]["facilitator"] = time.time() - minutes * MINUTE

    def sweep(self):
        """One pass of the steal-back, as another lane's /wait makes it."""
        with S._lock:
            S._wait_poll("demo")

    def held(self):
        return S._state["busy"]["facilitator"] == "m1"

    # -- held
    def test_a_claim_whose_listener_keeps_listening_is_kept_past_15_minutes(self):
        receipt = self.claimed(keep=True)

        async def listening():
            done = asyncio.Event()
            listen = asyncio.ensure_future(ask(self.app, "GET", "/wait",
                                               "project=facilitator&timeout=60&agent=opus&keep=" + receipt,
                                               headers=CURL, until=done))
            while not S._keepers.get("facilitator", {}).get(receipt):
                await asyncio.sleep(0.01)
            seen = []
            for minutes in (16, 60, 180):
                self.aged(minutes)
                self.later(30 * MINUTE)
                self.sweep()
                seen.append(self.held())
            done.set()      # the listener hangs up, as between two of the operator's listen calls
            await listen
            return seen

        self.assertEqual(self.run_(listening()), [True, True, True])
        self.assertEqual(S._keepers["facilitator"], {})
        # its listener counts as in touch for LISTENER_TOUCH after its /wait ended
        self.later(S.LISTENER_TOUCH - 1)
        self.sweep()
        self.assertTrue(self.held())
        self.later(1)
        self.sweep()
        self.assertFalse(self.held())
        self.assertEqual(S._state["inbox"][0], "m1")

    # -- none
    def test_a_claim_with_no_listener_is_taken_back_after_15_minutes_and_not_before(self):
        self.claimed(keep=True)
        self.later(2 * MINUTE)      # its listener went away
        self.aged(14)
        self.sweep()
        self.assertTrue(self.held())
        self.aged(16)
        self.sweep()
        self.assertFalse(self.held())
        self.assertEqual(S._state["claimed"]["facilitator"], [])
        self.assertEqual(S._state["inbox"][0], "m1")

    def test_the_board_clock_takes_a_claim_back_with_no_listen_call_on_any_lane(self):
        receipt = self.claimed(keep=True)
        self.later(2 * MINUTE)      # its listener went away mid-turn, and nothing listens anywhere
        self.assertEqual(sum(S._waiters.values()), 0)
        self.aged(14)
        with S._lock:
            S._board_tick()
        self.assertTrue(self.held())
        self.aged(16)
        with S._lock:
            S._board_tick()
        self.assertFalse(self.held())
        self.assertEqual(S._state["claimed"]["facilitator"], [])
        self.assertEqual(S._state["inbox"][0], "m1")
        # a claim the operator keeps listening through is kept by the board clock too
        status, _ = self.run_(ask(self.app, "POST", "/send", "box=m2", b"another long job", PAGE_WRITE))
        self.assertEqual(status, 200)
        S._typed_at.clear()
        S._state["inbox"].remove("m1")
        status, claim = self.listen()
        self.assertEqual((status, claim.get("box")), (200, "m2"), claim)
        self.assertEqual(self.agent("POST", "/ack", "project=facilitator&token=" + claim["ack"])[0], 200)
        self.assertNotEqual(claim["ack"], receipt)
        S._wait_enter("facilitator", "opus", claim["ack"])
        try:
            self.aged(40)
            self.later(30 * MINUTE)
            with S._lock:
                S._board_tick()
            self.assertEqual(S._state["busy"]["facilitator"], "m2")
        finally:
            S._wait_leave("facilitator", claim["ack"])

    # -- terminal
    def test_a_terminal_listeners_claim_is_taken_back_even_while_it_waits_again(self):
        self.claimed(keep=False)
        self.aged(16)
        # a /wait with no keep, open on the lane again (a new session in a terminal), keeps nothing
        S._wait_enter("facilitator", "opus")
        try:
            self.assertEqual(S._waiters["facilitator"], 1)
            self.sweep()
            self.assertFalse(self.held())
        finally:
            S._wait_leave("facilitator")
        self.assertFalse(S._keepers.get("facilitator"))

    # -- successor
    def test_a_listener_that_was_never_handed_the_claim_keeps_nothing(self):
        receipt = self.claimed(keep=True)
        self.later(2 * MINUTE)      # the operator holding it ended, with its turn's answer unposted
        self.aged(16)
        # the operator that replaced it listens on the lane, naming a claim of its own or none
        for named in ("0123456789ab", "1", None):
            S._wait_enter("facilitator", "opus", named)
        try:
            self.assertNotIn(receipt, S._keepers["facilitator"])
            self.sweep()
            self.assertFalse(self.held())
        finally:
            for named in ("0123456789ab", "1", None):
                S._wait_leave("facilitator", named)
        self.assertEqual(S._state["inbox"][0], "m1")

    # -- again
    def test_held_1_gives_the_claims_receipt_and_a_listener_naming_it_keeps_the_claim(self):
        receipt = self.claimed(keep=True)
        self.later(2 * MINUTE)      # the operator holding it ended
        status, fresh = self.agent("GET", "/fresh", "project=facilitator")
        self.assertEqual((status, fresh.get("box")), (200, "m1"))
        self.assertNotIn("ack", fresh)
        status, fresh = self.agent("GET", "/fresh", "project=facilitator&held=1")
        self.assertEqual((status, fresh.get("box"), fresh.get("ack")), (200, "m1", receipt))
        # the operator that came back hands the card to its agent again and names the claim
        S._wait_enter("facilitator", "opus", receipt)
        try:
            self.aged(40)
            self.later(30 * MINUTE)
            self.sweep()
            self.assertTrue(self.held())
        finally:
            S._wait_leave("facilitator", receipt)
        self.later(S.LISTENER_TOUCH)
        self.sweep()
        self.assertFalse(self.held())
        # a lane holding nothing gives no receipt
        status, fresh = self.agent("GET", "/fresh", "project=facilitator&held=1")
        self.assertEqual((status, fresh.get("box"), "ack" in fresh), (200, None, False))

    def test_a_terminal_listeners_claim_is_kept_for_15_minutes_as_before(self):
        self.claimed(keep=False)
        self.aged(14)
        self.sweep()
        self.assertTrue(self.held())

    # -- restart
    def test_after_the_board_starts_a_lane_counts_as_in_touch_for_a_moment(self):
        self.claimed(keep=True)
        self.aged(40)
        S._keep_ended.clear()
        S._lane_start = self.now        # the board has just started, with the claim saved from before
        self.later(S.LISTENER_TOUCH - 1)
        self.sweep()
        self.assertTrue(self.held())
        self.later(1)
        self.sweep()
        self.assertFalse(self.held())

    # -- reply
    def test_a_reply_naming_its_claim_lands_only_while_the_lane_holds_the_card_under_it(self):
        first = self.claimed(keep=True)
        status, said = self.agent("POST", "/reply", "box=m1&claim=" + first, b"the first answer")
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertFalse(self.held())
        # its answer was lost on the way back, and new words put the card back with the lane
        second = self.claimed(keep=True, words=b"and one more thing")
        self.assertNotEqual(second, first)
        status, said = self.agent("POST", "/reply", "box=m1&claim=" + first, b"the first answer")
        self.assertEqual((status, said.get("held")), (409, False), said)
        self.assertTrue(self.held())
        self.assertEqual(S._state["ack"]["facilitator"]["token"], second)
        self.assertEqual(S._box("m1")["reply_full"], "the first answer")
        self.assertEqual(S._box("m1")["full_replies"], 1)
        # the newer claim's own reply lands, and once it has, its receipt lands nothing more
        status, said = self.agent("POST", "/reply", "box=m1&claim=" + second, b"the second answer")
        self.assertEqual((status, said), (200, {"ok": True}))
        status, said = self.agent("POST", "/reply", "box=m1&claim=" + second, b"the second answer")
        self.assertEqual((status, said.get("held")), (409, False), said)
        self.assertEqual((S._box("m1")["reply_full"], S._box("m1")["full_replies"]), ("the second answer", 2))
        # a card of the lane that it does not hold is refused the same way
        status, said = self.agent("POST", "/reply", "box=m2&claim=" + second, b"not this card")
        self.assertEqual((status, said.get("held")), (409, False), said)

    # -- take
    def test_a_listen_call_with_take_0_hands_over_no_card_and_keeps_the_claim_it_names(self):
        receipt = self.claimed(keep=True)
        status, _ = self.run_(ask(self.app, "POST", "/send", "box=m2", b"words that wait", PAGE_WRITE))
        self.assertEqual(status, 200)
        S._typed_at.clear()     # past the person's typing hold

        async def listening():
            done = asyncio.Event()
            listen = asyncio.ensure_future(ask(self.app, "GET", "/wait",
                                               "project=facilitator&timeout=60&agent=opus&take=0&keep=" + receipt,
                                               headers=CURL, until=done))
            while not S._keepers.get("facilitator", {}).get(receipt):
                await asyncio.sleep(0.01)
            # it keeps the claim it names past 15 minutes, as any listen call naming it does
            self.aged(16)
            self.later(30 * MINUTE)
            self.sweep()
            kept = self.held()
            # the claim's reply lands while it is open, and m2, which waits, is not handed to it
            status, said = await ask(self.app, "POST", "/reply", "box=m1&claim=" + receipt, b"the long job is done",
                                     CURL)
            await asyncio.sleep(0.2)
            done.set()
            return kept, (status, said), await listen

        kept, replied, answer = self.run_(listening())
        self.assertTrue(kept)
        self.assertEqual(replied, (200, {"ok": True}))
        self.assertNotEqual((answer[1] or {}).get("box"), "m2", answer)
        self.assertIsNone(S._state["busy"]["facilitator"])
        self.assertIn("m2", S._state["inbox"])
        self.assertEqual(self.listen(take=False), (200, {"idle": True}))
        self.assertIsNone(S._state["busy"]["facilitator"])
        # a call that takes cards is handed it
        status, claim = self.listen()
        self.assertEqual((status, claim.get("box")), (200, "m2"), claim)

    # -- release
    def test_a_release_lets_the_claim_go_with_nothing_posted(self):
        receipt = self.claimed(keep=True)
        # words that came after the claim was handed over are not in it
        status, _ = self.run_(ask(self.app, "POST", "/send", "box=m1", b"and one more thing", PAGE_WRITE))
        self.assertEqual(status, 200)
        self.later(1)
        status, said = self.agent("POST", "/release", "box=m1&claim=" + receipt)
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertFalse(self.held())
        self.assertEqual(S._lane_heard["facilitator"], self.now)
        self.assertIsNone(S._state["ack"]["facilitator"])
        box = S._box("m1")
        self.assertEqual((box.get("full_replies", 0), box.get("reply_full") or ""), (0, ""))
        # the claim's words left unanswered; the later ones wait, with the card in the lane's queue for them
        self.assertEqual([m["text"] for m in box["pending"]], ["and one more thing"])
        self.assertIn("m1", S._state["inbox"])
        self.assertEqual(S._shown(box), "queued")
        S._typed_at.clear()
        status, claim = self.listen()
        self.assertEqual((status, claim.get("box"), claim.get("messages")), (200, "m1", ["and one more thing"]))
        status, said = self.agent("POST", "/ack", "project=facilitator&token=" + claim["ack"])
        self.assertEqual(status, 200, said)
        # with nothing after the claim, the card rests as it was before anything waited, still the agent's turn
        status, said = self.agent("POST", "/release", "box=m1&claim=" + claim["ack"])
        self.assertEqual((status, said), (200, {"ok": True}))
        box = S._box("m1")
        self.assertEqual((box["pending"], S._shown(box), box["ball"]), ([], "new", "me"))
        self.assertNotIn("m1", S._state["inbox"])
        self.assertEqual(self.listen(), (200, {"idle": True}))

    def test_a_release_lets_go_only_the_claim_it_names_and_only_for_an_agent(self):
        first = self.claimed(keep=True)
        status, said = self.agent("POST", "/reply", "box=m1&claim=" + first, b"the first answer")
        self.assertEqual(status, 200, said)
        second = self.claimed(keep=True, words=b"and one more thing")
        # an older receipt lets nothing go, nor does a card the lane does not hold
        for query in ("box=m1&claim=" + first, "box=m2&claim=" + second, "box=m2"):
            status, said = self.agent("POST", "/release", query)
            self.assertEqual((status, said.get("held")), (409, False), query)
        self.assertEqual(self.agent("POST", "/release", "box=m99")[0], 400)
        status, said = self.run_(ask(self.app, "POST", "/release", "box=m1", b"", PAGE_WRITE))
        self.assertEqual(status, 403, said)
        self.assertTrue(self.held())
        self.assertEqual(S._state["ack"]["facilitator"]["token"], second)
        # with no receipt named, the claim the lane holds on the card goes
        status, said = self.agent("POST", "/release", "box=m1")
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertFalse(self.held())
        # the card keeps its earlier reply and goes back to the person's turn it had, not to grey
        box = S._box("m1")
        self.assertEqual((box["reply_full"], box["full_replies"], box["pending"]), ("the first answer", 1, []))
        self.assertEqual((box["state"], box["ball"]), ("yours", "you"))
        self.assertIn("/release", S.LANE_ROUTES)

    def test_a_card_answered_before_goes_back_to_yellow_when_the_turn_posts_nothing(self):
        first = self.claimed(keep=True)
        status, said = self.agent("POST", "/reply", "box=m1&claim=" + first, b"the first answer")
        self.assertEqual(status, 200, said)
        turn = S._box("m1").get("agent_ts")
        second = self.claimed(keep=True, words=b"ok")
        self.assertEqual(S._box("m1")["ball"], "me")
        status, said = self.agent("POST", "/release", "box=m1&claim=" + second)
        self.assertEqual((status, said), (200, {"ok": True}))
        box = S._box("m1")
        self.assertEqual((box["pending"], box["state"], S._shown(box), box["ball"]), ([], "yours", "yours", "you"))
        self.assertNotIn("m1", S._state["inbox"])
        self.assertEqual(box.get("agent_ts"), turn)   # no new turn time, so no new alert
        self.assertEqual(self.listen(), (200, {"idle": True}))

    def test_words_a_turn_read_and_posted_nothing_for_stay_on_the_card_until_the_next_reply(self):
        # Dec 8: a short message sent from the phone, read by the agent, whose turn posted
        # nothing; the bubble went from Read to nothing, on the phone and the Mac
        first = self.claimed(keep=True)
        status, said = self.agent("POST", "/reply", "box=m1&claim=" + first, b"the first answer")
        self.assertEqual(status, 200, said)
        # dictated, as most of the person's words are: its bubble wears the microphone
        status, _ = self.run_(ask(self.app, "POST", "/send", "box=m1&via=dictation&from=0", b"Sure.", PAGE_WRITE))
        self.assertEqual(status, 200)
        S._typed_at.clear()
        status, claim = self.listen()
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        self.agent("POST", "/ack", "project=facilitator&token=" + claim["ack"])
        status, said = self.agent("POST", "/release", "box=m1&claim=" + claim["ack"])
        self.assertEqual((status, said), (200, {"ok": True}))
        box = S._box("m1")
        # out of the queue, so never handed out again, and the person's turn as before
        self.assertEqual((box["pending"], box["ball"]), ([], "you"))
        self.assertEqual(self.listen(), (200, {"idle": True}))
        # but still on the card, read, where the sent panel draws it on the Mac and the phone,
        # with the microphone it wore while it was queued
        status, state = self.run_(ask(self.app, "GET", "/state", "", b"", PAGE_WRITE))
        self.assertEqual(status, 200)
        seen = next(b for b in state["boxes"] if b["id"] == "m1")
        with S._lock:
            phone = S._phone_box(box)
        for reading in (seen, phone):
            self.assertEqual((reading["pendingTexts"], reading["notedTexts"]), ([], ["Sure."]))
            self.assertEqual([(m["text"], m.get("via"), m.get("viaFrom")) for m in reading["noted"]],
                             [("Sure.", "dictation", 0)])
        # the next words are handed over alone, and the reply to them takes both, oldest first
        status, _ = self.run_(ask(self.app, "POST", "/send", "box=m1", b"If it comes back I will say so then", PAGE_WRITE))
        self.assertEqual(status, 200)
        S._typed_at.clear()
        status, claim = self.listen()
        self.assertEqual((status, claim.get("box"), claim.get("messages")),
                         (200, "m1", ["If it comes back I will say so then"]))
        self.agent("POST", "/ack", "project=facilitator&token=" + claim["ack"])
        status, said = self.agent("POST", "/reply", "box=m1&claim=" + claim["ack"], b"the second answer")
        self.assertEqual(status, 200, said)
        box = S._box("m1")
        self.assertEqual([m["text"] for m in box["answered"]], ["Sure.", "If it comes back I will say so then"])
        self.assertEqual(S._noted_texts(box), [])
        with S._lock:
            self.assertNotIn("noted", S._phone_box(box))

    def test_a_settle_during_the_nothing_to_post_turn_still_lands_white(self):
        first = self.claimed(keep=True)
        self.agent("POST", "/reply", "box=m1&claim=" + first, b"the first answer")
        second = self.claimed(keep=True, words=b"ok")
        status, said = self.agent("POST", "/settle", "box=m1")
        self.assertEqual(status, 200, said)
        self.agent("POST", "/release", "box=m1&claim=" + second)
        box = S._box("m1")
        self.assertTrue(box.get("settled"), box)


if __name__ == "__main__":
    unittest.main()
