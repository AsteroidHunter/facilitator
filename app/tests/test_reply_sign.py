"""The typing sign before every reply: a reply an agent posts itself (POST
/reply, for a worker's result or a card outside its turn) used to land at once
with no sign, while the operator's reply, posted after the words came in, had
the sign standing. The board now takes every reply through one step
(server.py, _reply_sign_step), so both ways show the sign the pages draw for the
operator's words (the reading's agentTyping) for the same minimum before the
reply lands, on the Mac board's reading and the phone's.

  sign      a reply an agent posts with the reader's message waiting, while a page
            listens, names its card on both readings at once, with the reply not
            yet on the card, and lands once REPLY_SIGN_MIN has passed, the sign
            going in the same reading as the reply arrives; a reply with no claim
            (a worker's result) does the same
  operator  a reply the operator posts after its words came in lands at once when
            the sign has stood long enough, and otherwise when it has, counted from
            its first words, never from the reply's arrival
  none      nothing is held when no page listens, when no message of the reader's
            waits on the card, or when the reply is refused; a held reply refused
            when it is asked again takes its sign away
  quick     two replies in a row on one card keep their order and share one sign,
            one wait and one landing time; a reply after those have landed has its
            own sign; two cards of one lane are both named, as a list
  routes    the hold is the endpoint's: no thread sleeps in it and the board's lock
            is free for every other request while a reply waits
  restart   a real copy of the board stopped as a restart stops it, mid-wait: the
            reply is answered, and the board started again holds it once

    python3 -B -m unittest tests/test_reply_sign.py -v
"""

import asyncio
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import test_events_stream as E  # noqa: E402

S = E.S
MIN = 0.8       # the sign's minimum on the test board, so the checks stay short


class Sign(E.Board):
    """A board with a page listening and the sign's minimum shortened."""

    def setUp(self):
        super().setUp()
        self.default = getattr(S, "REPLY_SIGN_MIN", None)
        patch = mock.patch.object(S, "REPLY_SIGN_MIN", MIN, create=True)
        patch.start()
        self.addCleanup(patch.stop)

    async def message(self, box="m1", words=b"A message for the agent"):
        status, _ = await self.page("POST", "/send", "box=" + box, words)
        self.assertEqual(status, 200)

    async def named(self):
        """What the Mac board and the phone are each told, which are one."""
        _, desk = await self.page("GET", "/state")
        _, phone = await E.ask(self.app, "GET", "/m/state", "", headers=E.PAGE_READ, server=E.PHONE)
        self.assertEqual(desk["agentTyping"], phone["live"]["agentTyping"])
        return desk["agentTyping"]

    async def replies(self, box="m1"):
        _, desk = await self.page("GET", "/state")
        return next(b for b in desk["boxes"] if b["id"] == box)["replies"]

    async def reply(self, words, box="m1", ack=None, extra=""):
        """A reply an agent posts, with when it was answered, as a started task."""
        query = "box=" + box + ("&claim=" + ack if ack else "") + extra
        started = time.monotonic()

        async def post():
            answer = await self.agent("POST", "/reply", query, words)
            return answer, time.monotonic() - started
        return asyncio.ensure_future(post())

    async def typing(self, ack, box="m1"):
        return await self.agent("POST", "/agent-typing", f"box={box}&claim={ack}")


class AgentsOwnReply(Sign):
    def test_a_reply_the_agent_posts_shows_the_sign_on_both_readings_and_then_lands(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            ack = await self.claim()
            self.assertEqual(await self.named(), {})
            posted = await self.reply(b"The answer.", ack=ack)
            await asyncio.sleep(0.15)
            # the sign stands, on both readings, with the reply not yet on the card
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            self.assertEqual(await self.replies(), 0)
            self.assertFalse(posted.done())
            # and the pages' line rang for it, at once
            self.assertTrue(await line.until(lambda: len(line.data) >= 2, 0.3), "the line did not ring")
            (status, said), took = await posted
            self.assertEqual((status, said), (200, {"ok": True}))
            self.assertGreaterEqual(took, MIN - 0.02, "the reply landed before the sign had stood its minimum")
            self.assertLess(took, MIN + 0.6)
            # the reply is on the card and the sign went in the same reading
            self.assertEqual(await self.replies(), 1)
            self.assertEqual(await self.named(), {})
            _, desk = await self.page("GET", "/state")
            self.assertEqual(next(b for b in desk["boxes"] if b["id"] == "m1")["reply"], "The answer.")
            await line.close()
        self.run_(go())

    def test_a_reply_with_no_claim_shows_the_sign_too(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            await self.message("m2", b"Words the lane has not taken yet")
            posted = await self.reply(b"A worker's result.", box="m2")
            await asyncio.sleep(0.15)
            self.assertEqual(await self.named(), {"facilitator": "m2"})
            self.assertEqual(await self.replies("m2"), 0)
            (status, _), took = await posted
            self.assertEqual(status, 200)
            self.assertGreaterEqual(took, MIN - 0.02)
            self.assertEqual(await self.replies("m2"), 1)
            self.assertEqual(await self.named(), {})
            await line.close()
        self.run_(go())

    def test_the_sign_is_the_same_for_every_way_a_reply_comes(self):
        """With the operator's /agent-typing under the claim and with none, the reading names the card the same way."""
        async def go():
            line = E.Line(self.app)
            await line.first()
            ack = await self.claim()
            await self.typing(ack)
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            posted = await self.reply(b"The answer.", ack=ack)
            await asyncio.sleep(0.1)
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            self.assertEqual((await posted)[0][0], 200)
            self.assertEqual(await self.named(), {})
            await line.close()
        self.run_(go())


class OperatorsReply(Sign):
    def test_a_reply_after_the_sign_stood_long_enough_lands_at_once(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            ack = await self.claim()
            await self.typing(ack)
            await asyncio.sleep(MIN + 0.1)
            await self.typing(ack)
            posted = await self.reply(b"The long answer.", ack=ack)
            (status, _), took = await posted
            self.assertEqual(status, 200)
            self.assertLess(took, 0.25, "an operator's reply was held after its sign had stood")
            self.assertEqual(await self.replies(), 1)
            self.assertEqual(await self.named(), {})
            await line.close()
        self.run_(go())

    def test_a_short_message_lands_when_the_sign_has_stood_its_minimum_from_the_first_words(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            ack = await self.claim()
            await self.typing(ack)
            await asyncio.sleep(0.35)
            posted = await self.reply(b"Done.", ack=ack)
            (status, _), took = await posted
            self.assertEqual(status, 200)
            # counted from the first words, so the wait is what is left of the minimum, not all of it
            self.assertGreaterEqual(took, MIN - 0.35 - 0.05)
            self.assertLess(took, MIN - 0.35 + 0.5)
            self.assertEqual(await self.replies(), 1)
            await line.close()
        self.run_(go())

    def test_the_operators_own_post_under_its_claim_and_operation_id_goes_through_the_same_step(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            ack = await self.claim()
            await self.typing(ack)
            await asyncio.sleep(MIN + 0.1)
            started = time.monotonic()
            status, said = await self.agent("POST", "/reply", f"box=m1&claim={ack}&op=reply-sign-op-1&last=",
                                            b"The answer.")
            self.assertEqual(status, 200)
            self.assertTrue(said["replyId"])
            self.assertLess(time.monotonic() - started, MIN / 2)
            await line.close()
        self.run_(go())


class NothingHeld(Sign):
    def test_no_page_listening_holds_nothing(self):
        async def go():
            ack = await self.claim()
            started = time.monotonic()
            self.assertEqual((await self.agent("POST", "/reply", "box=m1&claim=" + ack, b"Done."))[0], 200)
            self.assertLess(time.monotonic() - started, MIN / 2)
        self.run_(go())

    def test_a_card_with_no_message_of_the_readers_waiting_holds_nothing(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            started = time.monotonic()
            self.assertEqual((await self.agent("POST", "/reply", "box=m3", b"Said on its own."))[0], 200)
            self.assertLess(time.monotonic() - started, MIN / 2)
            self.assertEqual(await self.named(), {})
            await line.close()
        self.run_(go())

    def test_a_reply_the_board_refuses_is_refused_at_once_and_shows_no_sign(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            await self.claim()
            started = time.monotonic()
            status, said = await self.agent("POST", "/reply", "box=m1&claim=not-the-receipt", b"No.")
            self.assertEqual(status, 409)
            self.assertFalse(said["held"])
            self.assertLess(time.monotonic() - started, MIN / 2)
            self.assertEqual(await self.named(), {})
            await line.close()
        self.run_(go())

    def test_a_held_reply_the_board_refuses_when_it_asks_again_takes_its_sign_away(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            ack = await self.claim()
            posted = await self.reply(b"Late.", ack=ack)
            await asyncio.sleep(0.15)
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            # the claim is let go under it, as the board's steal-back does
            self.assertEqual((await self.agent("POST", "/release", f"box=m1&claim={ack}"))[0], 200)
            (status, said), _ = await posted
            self.assertEqual(status, 409)
            self.assertFalse(said["held"])
            self.assertEqual(await self.named(), {})
            self.assertEqual(S._reply_signs, {})
            await line.close()
        self.run_(go())


class QuickReplies(Sign):
    def test_two_replies_in_a_row_keep_their_order_and_share_one_wait(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            await self.message("m2", b"A message for the second card")
            started = time.monotonic()
            first = await self.reply(b"First.", box="m2")
            await asyncio.sleep(0.2)
            second = await self.reply(b"Second.", box="m2")
            (status_a, _), took_a = await first
            (status_b, _), took_b = await second
            self.assertEqual((status_a, status_b), (200, 200))
            total = time.monotonic() - started
            self.assertLess(total, MIN + 0.6, "the second reply waited a minimum of its own")
            self.assertGreaterEqual(took_a, MIN - 0.02)
            self.assertGreaterEqual(took_b, MIN - 0.2 - 0.02)
            self.assertEqual(await self.replies("m2"), 2)
            _, desk = await self.page("GET", "/state")
            card = next(b for b in desk["boxes"] if b["id"] == "m2")
            self.assertEqual(card["reply"], "Second.", "the replies landed in the wrong order")
            self.assertEqual(await self.named(), {})
            self.assertEqual(S._reply_signs, {})
            await line.close()
        self.run_(go())

    def test_a_reply_after_those_have_landed_has_its_own_sign(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            await self.message("m2", b"One")
            (await (await self.reply(b"First.", box="m2")))
            await self.message("m2", b"Another")
            posted = await self.reply(b"Second.", box="m2")
            await asyncio.sleep(0.15)
            self.assertEqual(await self.named(), {"facilitator": "m2"})
            self.assertEqual(await self.replies("m2"), 1)
            (_, took) = await posted
            self.assertGreaterEqual(took, MIN - 0.02)
            self.assertEqual(await self.replies("m2"), 2)
            await line.close()
        self.run_(go())

    def test_two_cards_of_one_lane_are_both_named_as_a_list_and_one_alone_by_its_id(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            await self.message("m1")
            await self.message("m2", b"Another card's message")
            one = await self.reply(b"For the first.", box="m1")
            await asyncio.sleep(0.1)
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            two = await self.reply(b"For the second.", box="m2")
            await asyncio.sleep(0.1)
            self.assertEqual(await self.named(), {"facilitator": ["m1", "m2"]})
            self.assertEqual((await one)[0][0], 200)
            self.assertEqual((await two)[0][0], 200)
            self.assertEqual(await self.named(), {})
            await line.close()
        self.run_(go())

    def test_one_cards_held_reply_does_not_hold_another_cards_reply(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            await self.message("m1")
            held = await self.reply(b"Held.", box="m1")
            await asyncio.sleep(0.1)
            started = time.monotonic()
            self.assertEqual((await self.agent("POST", "/reply", "box=m3", b"Not held."))[0], 200)
            self.assertLess(time.monotonic() - started, MIN / 2)
            self.assertFalse(held.done())
            await held
            await line.close()
        self.run_(go())


class TheBoardStaysFree(Sign):
    def test_the_board_answers_every_other_request_while_a_reply_waits(self):
        async def go():
            line = E.Line(self.app)
            await line.first()
            await self.message("m1")
            held = await self.reply(b"Waiting.", box="m1")
            await asyncio.sleep(0.1)
            started = time.monotonic()
            for _ in range(5):
                self.assertEqual((await self.page("GET", "/state"))[0], 200)
            self.assertLess(time.monotonic() - started, 0.3)
            await held
            await line.close()
        self.run_(go())

    def test_the_boards_own_minimum_is_a_second_and_a_half(self):
        self.assertEqual(self.default, 1.5)


class ARestartMidWait(unittest.TestCase):
    """A real copy of the board, in a sandbox of its own (test_card_search_board's),
    stopped as a restart stops it (SIGTERM) while a reply waits under the sign: the
    stop gives open requests GRACEFUL_STOP_TIMEOUT, longer than the sign's minimum,
    so the reply lands and is answered, and the board started again on the same
    folder holds it once."""

    def test_a_reply_held_when_the_board_stops_lands_once_and_is_there_after_the_start(self):
        import http.client
        import json
        import threading
        import urllib.error
        import urllib.request
        from test_card_search_board import Sandbox

        self.assertLess(S.REPLY_SIGN_MIN, S.GRACEFUL_STOP_TIMEOUT)
        box = Sandbox(self, search=False)
        box.start()

        def ask(method, route, body=None, person=False):
            headers = {"Origin": f"http://127.0.0.1:{box.port}", "Sec-Fetch-Site": "same-origin"} if person else {}
            request = urllib.request.Request(f"http://127.0.0.1:{box.port}{route}", method=method,
                                             data=None if body is None else body.encode(), headers=headers)
            try:
                with urllib.request.urlopen(request, timeout=15) as answer:
                    return answer.status, json.loads(answer.read() or b"null")
            except urllib.error.HTTPError as error:
                with error:
                    return error.code, json.loads(error.read() or b"null")

        def card(cid):
            return next(b for b in ask("GET", "/state")[1]["boxes"] if b["id"] == cid)

        status, made = ask("POST", "/create?project=facilitator", "Held across a stop")
        self.assertEqual(status, 200)
        cid = made["id"]
        self.assertEqual(ask("POST", f"/send?box={cid}", "A message for the agent", person=True)[0], 200)
        self.assertTrue(card(cid)["pending"])
        # a page listening, so the reply is held for the sign
        line = http.client.HTTPConnection("127.0.0.1", box.port, timeout=10)
        self.addCleanup(line.close)
        line.request("GET", "/events", headers={"Accept": "text/event-stream"})
        listening = line.getresponse()      # kept, since a response let go closes the line
        self.assertEqual(listening.status, 200)

        answered = {}

        def post():
            started = time.monotonic()
            answered["reply"] = ask("POST", f"/reply?box={cid}", "The answer, held across the stop.")
            answered["took"] = time.monotonic() - started
        poster = threading.Thread(target=post)
        poster.start()
        deadline = time.monotonic() + 1.0
        while ask("GET", "/state")[1].get("agentTyping", {}).get("facilitator") != cid:
            self.assertLess(time.monotonic(), deadline, "the reply was not held under the sign")
            time.sleep(0.02)
        self.assertEqual(card(cid)["replies"], 0)
        box.child.terminate()           # the stop a restart sends, mid-wait
        poster.join(15)
        self.assertFalse(poster.is_alive())
        self.assertEqual(answered["reply"][0], 200, answered["reply"])
        self.assertGreaterEqual(answered["took"], S.REPLY_SIGN_MIN - 0.3, "the reply landed before its sign had stood")
        box.child.wait(15)
        box.stop()
        box.start()                     # the board again, on the same folder
        after = card(cid)
        self.assertEqual((after["replies"], after["reply"]), (1, "The answer, held across the stop."))


if __name__ == "__main__":
    unittest.main()
