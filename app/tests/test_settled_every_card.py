"""A settled card of any kind (server.py: _post_settle, settle=1 on _post_reply, _turn_to_you, _settle_held),
driven through the board's own application on the board tests/test_sounds.py sets up: m1 and m2 on the facilitator
lane. Its agent marks a card settled when its last reply leaves the person nothing to do there. The reply that ends
its turn is posted after the turn, so a /settle made during the turn is held on the card (settle_after) and lands
with that reply.

  hold      a card that is green, held by the claim or has a turn open on it keeps the mark held; one answered
            and standing still is settled at once; a held one is told so ("held")
  lands     the held mark lands as the reply lands (claim or the operator's own post), as a deferred turn is
            handed over, or when the turn ends with no reply; it lands as the person's turn was ("was: yours")
  ends      the person's message, a reply that needs them (doing=1, report=), Done and /unsettle end a held mark;
            words waiting on the card stop it from landing
  reply     settle=1 on a reply lands it settled; any other value, settle=1 with doing=1 or report=, a card in
            Done and a card with its ready-to-test corner up are refused
  reaches   a reply that lands settled still queues the phone's push (_settled_reply_notifies decides), stamps
            the turn, rings a sound the card was left, and makes the card.settled event; a card settled after
            its turn is not pushed
  readings  _settled_now shows nothing while a reminder waits for the agent

    python3 -B -m unittest tests/test_settled_every_card.py -v
"""

import json
import sys
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
try:
    from tests import test_sounds as sounds
except ImportError:
    sys.path.insert(0, str(HERE))
    import test_sounds as sounds  # noqa: E402

S = sounds.S
NAME = "claude"


class Base(sounds.Base):
    def settle(self, box="m1", extra=""):
        return self.agent("POST", "/settle", f"box={box}&agent={NAME}{extra}")

    def unsettle(self, box="m1"):
        return self.agent("POST", "/unsettle", f"box={box}&agent={NAME}")

    def post(self, box="m1", extra="", words=b"All done."):
        return self.agent("POST", "/reply", f"box={box}&agent={NAME}{extra}", words)

    def answered(self, box="m1"):
        """The card has had an agent's reply, so it is yellow and standing still."""
        self.send(box)
        self.take(box)
        self.reply(box)
        self.assertEqual(self.card(box)["state"], "yours")

    def settled(self, box="m1"):
        return S._settled_now(self.card(box)) is not None

    def row_kinds(self, box="m1"):
        return [(r["kind"], r.get("via"), r.get("held")) for r in
                map(json.loads, S.TRANSCRIPT_PATH.read_text().splitlines())
                if r.get("box") == box and r["kind"] in ("settle", "unsettle")]


class Hold(Base):
    def test_an_answered_card_standing_still_is_settled_at_once(self):
        self.answered()
        status, said = self.settle()
        self.assertEqual((status, said["settled"]), (200, True), said)
        card = self.card()
        self.assertEqual((card["state"], card["ball"], card["settled"]["was"]), ("rest", "me", "yours"))
        self.assertEqual(S._shown(card), "queued")
        self.assertNotIn("settle_after", card)

    def test_a_card_under_the_claim_keeps_the_mark_held_and_says_so(self):
        self.send()
        self.take()
        status, said = self.settle()
        self.assertEqual((status, said["settled"]), (200, "held"), said)
        self.assertEqual(said["note"], "the card is settled when your answer is posted")
        self.assertEqual(self.card()["settle_after"]["agent"], NAME)
        self.assertNotIn("settled", self.card())
        again = self.settle()[1]
        self.assertEqual((again["settled"], again["unchanged"]), ("held", True))
        self.assertEqual(self.row_kinds(), [("settle", None, True)], "one row for the hold, none for asking again")

    def test_a_card_with_a_turn_open_on_it_keeps_it_held(self):
        self.answered()
        self.live((), ("m1",), ("turn", "started", "m1"))
        status, said = self.settle()
        self.assertEqual((status, said["settled"]), (200, "held"), said)
        self.assertEqual(self.card()["state"], "yours", "nothing changes on the card until its reply lands")

    def test_a_card_under_a_working_flag_says_its_work_ends(self):
        self.send()
        self.live(("m1",), ())
        status, said = self.settle()
        self.assertEqual((status, said["settled"], said["note"]),
                         (200, "held", "the card is settled when its work ends"))

    def test_refusals(self):
        # a card nobody has answered
        status, said = self.settle("m2")
        self.assertEqual(status, 409, said)
        self.assertIn("nobody has answered", said["error"])
        # words of the person's waiting
        self.answered()
        self.send(words=b"One more thing")
        status, said = self.settle()
        self.assertEqual(status, 409, said)
        self.assertIn("does not wait on the person", said["error"])
        # the ready-to-test corner up
        self.take()
        self.reply()
        self.assertEqual(self.agent("POST", "/testing", "box=m1&v=1")[0], 200)
        status, said = self.settle()
        self.assertEqual(status, 409, said)
        self.assertIn("ready-to-test corner is up", said["error"])
        self.agent("POST", "/testing", "box=m1&v=0")
        # Done
        S._mark_box_done(self.card())
        status, said = self.settle()
        self.assertEqual(status, 409, said)
        self.assertIn("done", said["error"])
        self.assertEqual(self.row_kinds(), [], "a refusal leaves no row")
        # a page is no agent
        self.assertEqual(self.page("POST", "/settle", "box=m1")[0], 403)

    def test_a_docked_and_a_deferred_card_are_settled_as_well(self):
        for box, move in (("m1", "/dock"), ("m2", "/park")):
            with self.subTest(card=box, move=move):
                self.answered(box)
                self.assertEqual(self.page("POST", move, f"box={box}")[0], 200)
                status, said = self.settle(box)
                self.assertEqual((status, said["settled"]), (200, True), said)
                self.assertTrue(self.settled(box))


class Lands(Base):
    def test_the_mark_lands_with_the_reply_the_claim_answers(self):
        """cards.let_go: the agent's last message, posted under the claim."""
        self.send()
        self.take()
        self.settle()
        status, said = self.post()
        self.assertEqual((status, said["settled"]), (200, True), said)
        card = self.card()
        self.assertEqual((card["state"], card["ball"]), ("rest", "me"))
        self.assertEqual(card["settled"]["was"], "yours")
        self.assertEqual(card["settled"]["agent"], NAME)
        self.assertEqual(card["settled"]["ts"], card["turn_ts"], "it lands as the turn is stamped")
        self.assertNotIn("settle_after", card)
        self.assertEqual(S._settled_reading(card), {"settled": card["settled"]["ts"]})
        self.assertEqual(S._shown(card), "queued")
        self.assertEqual(self.row_kinds(), [("settle", None, True), ("settle", "reply", None)])

    def test_the_operators_own_post_for_a_turn_lands_it_too(self):
        """cards.post_result: no claim, an operation id, last= the card's last reply and idle=1."""
        self.answered()
        self.live((), ("m1",), ("turn", "started", "m1"))
        self.settle()
        last = self.card()["reply_id"]
        status, said = self.agent("POST", "/reply", f"box=m1&op=settleop0001&last={last}&idle=1", b"Found nothing to change.")
        self.assertEqual((status, said["settled"]), (200, True), said)
        self.assertTrue(self.settled())

    def test_a_reply_under_a_flag_lands_it_when_the_work_ends(self):
        self.send()
        self.live(("m1",), ("m1",))
        self.take()
        self.settle()
        status, said = self.post()
        self.assertEqual((status, said["settled"]), (200, "held"), said)
        self.assertEqual(self.card()["state"], "deferred")
        self.assertFalse(self.settled())
        self.live((), ())   # the work ended
        card = self.card()
        self.assertEqual((card["state"], card["ball"]), ("rest", "me"))
        self.assertEqual(card["settled"]["was"], "yours")
        self.assertNotIn("settle_after", card)
        self.assertIn(("settle", "handover", None), self.row_kinds())

    def test_a_turn_that_ends_with_no_reply_lands_it_on_the_card_as_it_stands(self):
        self.answered()
        self.live((), ("m1",), ("turn", "started", "m1"))
        self.settle()
        self.live((), ())   # the turn is over; nothing was posted
        card = self.card()
        self.assertEqual(card["settled"]["was"], "yours", "it still stood as the person's turn")
        self.assertEqual((card["state"], card["ball"]), ("rest", "me"))
        self.assertEqual(self.row_kinds(), [("settle", None, True), ("settle", "end", None)])

    def test_a_release_waits_for_the_turn_to_close_and_then_lands(self):
        self.answered()
        self.send(words=b"and the date?")
        self.live((), ("m1",))
        self.take()
        self.settle()
        self.assertEqual(self.agent("POST", "/release", f"box=m1&agent={NAME}")[0], 200)
        self.assertIn("settle_after", self.card(), "the turn is still open")
        self.live((), ())
        self.assertEqual(self.card()["settled"]["was"], "yours", "the words went unanswered and the card went back to the turn it had")
        self.assertNotIn("settle_after", self.card())

    def test_a_card_nobody_has_answered_lets_the_hold_go_when_its_turn_ends(self):
        self.send()
        self.live((), ("m1",))
        self.take()
        self.settle()
        self.agent("POST", "/release", f"box=m1&agent={NAME}")
        self.live((), ())
        self.assertNotIn("settled", self.card())
        self.assertNotIn("settle_after", self.card())
        self.assertEqual(self.row_kinds(), [("settle", None, True), ("unsettle", "end", True)])

    def test_words_waiting_when_it_would_land_let_it_go(self):
        self.send()
        self.take()
        self.settle()
        self.send(words=b"Wait, one more thing")     # the person writes while the agent works
        self.assertNotIn("settle_after", self.card(), "the person's message ended the hold")
        self.post()
        card = self.card()
        self.assertNotIn("settled", card)
        self.assertEqual(card["state"], "queued", "the person's words wait for the agent")
        # words that came before the hold but after the claim: the landing lets it go
        self.take()
        self.settle()
        self.card()["pending"].append({"mid": 99, "text": "late", "ts": 1.0})
        self.post()
        self.assertNotIn("settled", self.card())
        self.assertNotIn("settle_after", self.card())


class Ends(Base):
    def held(self):
        self.send()
        self.take()
        self.assertEqual(self.settle()[1]["settled"], "held")

    def test_the_persons_message_ends_it(self):
        self.held()
        self.send(words=b"and the date?")
        self.assertNotIn("settle_after", self.card())
        self.post()
        self.assertEqual(self.card()["state"], "queued")
        self.assertNotIn("settled", self.card())

    def test_the_blocked_step_lines_the_operator_posts_after_the_reply_end_the_mark(self):
        """cards.post_lines: a reply with no claim and no mark of its own, made once the turn's reply has landed."""
        self.held()
        self.post()
        self.assertTrue(self.settled())
        status, said = self.agent("POST", "/reply", "box=m1&op=blockedlines001", b"1 step was blocked by auto mode.")
        self.assertEqual(status, 200, said)
        self.assertNotIn("settled", said)
        self.assertFalse(self.settled())
        self.assertEqual((self.card()["state"], self.card()["ball"]), ("yours", "you"), "the card waits on them again")

    def test_a_reply_that_needs_them_ends_it_and_lands_yellow(self):
        """cards.post_ask (doing=1) and cards.let_go with a failure (report=) both need the person."""
        for extra in ("&doing=1", "&report=start&error=boom"):
            with self.subTest(extra=extra):
                self.held()
                status, said = self.post(extra=extra)
                self.assertEqual(status, 200, said)
                self.assertNotIn("settled", said)
                card = self.card()
                self.assertEqual((card["state"], card["ball"]), ("yours", "you"))
                self.assertNotIn("settle_after", card)
                self.assertNotIn("settled", card)

    def test_a_plain_reply_lands_it_but_a_later_plain_reply_ends_the_mark(self):
        self.held()
        self.post()
        self.assertTrue(self.settled())
        self.assertEqual(self.post(words=b"One more thing.")[0], 200)
        card = self.card()
        self.assertNotIn("settled", card)
        self.assertEqual((card["state"], card["ball"]), ("yours", "you"), "the reply without its own mark ends it")

    def test_done_ends_a_held_mark(self):
        self.held()
        S._mark_box_done(self.card())
        self.assertNotIn("settle_after", self.card())

    def test_unsettle_takes_a_held_mark_back(self):
        self.held()
        status, said = self.unsettle()
        self.assertEqual((status, said["settled"]), (200, False), said)
        self.assertNotIn("settle_after", self.card())
        self.assertEqual(self.unsettle()[1]["unchanged"], True)
        self.post()
        self.assertEqual(self.card()["state"], "yours", "the reply lands yellow as it always did")

    def test_the_hold_is_saved_with_the_board(self):
        self.held()
        self.assertEqual(self.saved_card()["settle_after"]["agent"], NAME)


class ReplyMark(Base):
    def test_settle_1_lands_the_reply_settled(self):
        self.send()
        self.take()
        status, said = self.post(extra="&settle=1")
        self.assertEqual((status, said["settled"]), (200, True), said)
        card = self.card()
        self.assertEqual((card["state"], card["settled"]["was"], card["settled"]["agent"]), ("rest", "yours", NAME))

    def test_a_reply_that_asks_and_cannot_land_says_so(self):
        self.send()
        self.take()
        self.card()["pending"].append({"mid": 98, "text": "late", "ts": 1.0})
        status, said = self.post(extra="&settle=1")
        self.assertEqual((status, said["settled"]), (200, False), said)

    def test_settle_1_under_a_live_flag_is_held_until_the_work_ends(self):
        self.send()
        self.live(("m1",), ())
        self.take()
        status, said = self.post(extra="&settle=1")
        self.assertEqual((status, said["settled"]), (200, "held"), said)
        self.live((), ())
        self.assertTrue(self.settled())

    def test_refusals(self):
        self.send()
        self.take()
        for extra, status in (("&settle=2", 400), ("&settle=yes", 400), ("&settle=1&doing=1", 400),
                              ("&settle=1&report=start&error=boom", 400)):
            with self.subTest(extra=extra):
                got, said = self.post(extra=extra)
                self.assertEqual(got, status, said)
        self.assertEqual(self.card()["replies"], 0, "nothing was stored")
        self.reply()
        self.assertEqual(self.agent("POST", "/testing", "box=m1&v=1")[0], 200)
        got, said = self.post(extra="&settle=1")
        self.assertEqual(got, 409, said)
        self.assertIn("ready-to-test corner is up", said["error"])
        S._mark_box_done(self.card())
        got, said = self.post(extra="&settle=1")
        self.assertEqual(got, 409, said)
        self.assertIn("in Done", said["error"])

    def test_an_operation_id_replays_the_answer_with_it(self):
        self.send()
        self.take()
        first = self.agent("POST", "/reply", f"box=m1&agent={NAME}&settle=1&op=replyop00001", b"Done.")
        again = self.agent("POST", "/reply", f"box=m1&agent={NAME}&settle=1&op=replyop00001", b"Done.")
        self.assertEqual((first[0], first[1]["settled"], again[0], again[1]["settled"], again[1]["replayed"]),
                         (200, True, 200, True, True))
        self.assertEqual(self.card()["replies"], 1)


class Reaches(Base):
    def spy(self):
        """Every card id the board queued a push for, as the turn moved."""
        queued = []
        real = S._turn_to_you

        def turn(b):
            landed = real(b)
            queued.extend(S._push_due)
            return landed
        patch = mock.patch.object(S, "_turn_to_you", turn)
        patch.start()
        self.addCleanup(patch.stop)
        S._state["push_subs"] = [{"endpoint": "https://push.example/1", "session": "s"}]
        return queued

    def test_a_reply_that_lands_settled_queues_the_phones_push(self):
        queued = self.spy()
        self.send()
        self.take()
        self.settle()
        before = self.card().get("turn_ts", 0)
        self.post()
        self.assertTrue(self.settled())
        self.assertIn("m1", queued, "the phone is told, as for any reply")
        self.assertGreater(self.card()["turn_ts"], before, "the turn is stamped, so the Mac chimes")

    def test_one_answer_decides_and_it_can_be_changed(self):
        self.assertTrue(S._settled_reply_notifies(self.card()))
        queued = self.spy()
        with mock.patch.object(S, "_settled_reply_notifies", lambda card: False):
            self.send()
            self.take()
            self.settle()
            self.post()
            self.assertTrue(self.settled())
            self.assertEqual(queued, [], "quieted: nothing queued for a reply that lands settled")
            # a reply that does not land settled is pushed as always
            self.send(words=b"again")
            self.take()
            self.post()
            self.assertEqual(queued, ["m1"])

    def test_the_push_is_sent_for_a_landed_card_and_skipped_for_one_settled_after_its_turn(self):
        checks = []
        auth = mock.Mock()
        auth.has_session_digest.return_value = True

        def bridge():
            checks.append(1)
            return False, "no bridge in the test", ""
        S._state["push_subs"] = [{"endpoint": "https://push.example/1", "session": "s"}]
        with mock.patch.object(S, "_BRIDGE_AUTH", auth), mock.patch.object(S, "_push_bridge_available", bridge), \
                mock.patch.object(S.threading, "Thread") as thread:   # the board's own push threads are held back
            self.send()
            self.take()
            self.settle()
            self.post()
            self.assertTrue(self.settled())
            self.assertEqual([c.kwargs["args"] for c in thread.call_args_list], [("m1",)], "queued for the phone")
            S._push_turn("m1")
            self.assertEqual(len(checks), 1, "it landed with its reply: the phone is reached")
            self.send("m2")
            self.take("m2")
            self.reply("m2")
            self.settle("m2")
            S._push_turn("m2")
            self.assertEqual(len(checks), 1, "settled after the turn went out: nothing sent")

    def test_the_card_settled_event_still_comes_and_a_sound_left_on_the_card_rings(self):
        self.send()
        self.sound(level="attention")
        self.live()
        self.take()
        self.live((), ("m1",), ("turn", "started", "m1"))
        self.settle()
        self.reply()
        self.assertTrue(self.settled())
        self.assertIsNone(self.rang(), "the turn has not ended: no ring at the reply")
        self.live((), (), ("turn", "ended", "m1"))
        self.assertEqual(self.card()["schedules"][0]["ready"]["why"], "event")
        self.assertEqual(self.settle_rules(), 1)
        self.assertEqual(self.rang()["level"], "attention")
        self.assertTrue(self.settled(), "ringing leaves the card settled")

    def settle_rules(self):
        return self.tick()

    def test_a_sound_left_by_a_reminder_rings_as_the_mark_lands(self):
        self.send()
        self.take()
        self.card()["sound_due"] = "urgent"
        self.settle()
        self.post()
        self.assertTrue(self.settled())
        self.assertEqual(self.rang()["level"], "urgent")
        self.assertNotIn("sound_due", self.card())


class Readings(Base):
    def test_a_reminder_waiting_for_the_agent_shows_the_card_grey_not_white(self):
        self.answered()
        self.settle()
        self.assertTrue(self.settled())
        self.card()["reminder_pending"] = [{"mid": 7, "text": "look again"}]
        self.assertIsNone(S._settled_now(self.card()))
        self.assertEqual(S._settled_reading(self.card()), {})
        self.assertEqual(S._settled_row(self.card()), {"settled": None})
        del self.card()["reminder_pending"]
        self.assertTrue(self.settled())


if __name__ == "__main__":
    unittest.main()
