"""The agent writing: while the words of a project's agent's message stream in
through the operator, the board names the card it is writing on (agentTyping),
and the Mac board and the phone draw three dots under the person's last message
there. This file is the signal's path, from the agent to the readings; the
pages' dots are agent-typing-dots-unit.test.cts and
agent-typing-dots-browser.test.cts.

  words      the ACP client tells on_words of each piece of the agent's message
             for the oldest open turn, with its tag, and of nothing else: its
             thinking, a tool call, a usage report, its line about the mode, an
             empty piece, another session's update, or words with no turn open
  teller     the operator's lane tells the board at once when words start, then
             at most once every TYPING_EVERY seconds while they come, from a
             thread of its own, naming the claim's receipt; words of a turn that
             is no hand-over, or of one that holds no claim, tell nothing; a
             call still waiting when the turn ends is dropped; the board's no
             ends the telling for that hand-over, and the card's next hand-over
             is told anew; a board that does not know the call (a 404, sealed or
             not: a board older than the operator) is told nothing more by that
             agent; a board that cannot be reached changes nothing
  routes     the call is sealed for this Mac's operator and let through the
             agent door by the card, as /release is
  board      POST /agent-typing is the lane's agent's alone, on a card its lane
             holds under the claim whose receipt it names; it rings the pages'
             line at once with nothing saved, names the card on the board's
             reading and the phone's, and leaves the card's own state, spinner
             and green as they were; the name runs out AGENT_TYPING_HOLD after
             the last word and goes the moment the reply lands; a word from
             before the lane's claim does not count, and a call that comes late,
             after the reply and a new claim on the card, is refused and shows
             nothing
  operator   end to end, the real operator and the scripted agent writing a
             piece at a time (fixtures/fake_acp_agent.py, FAKE_ACP_DRIP and
             FAKE_ACP_THINK) on a scratch board with its lock on: the board
             names the card while the words come, not while the agent only
             thinks, and not once the reply has landed; no real claude, codex
             or node is started

    python3 -B -m unittest tests/test_agent_typing.py -v
"""

import asyncio
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
import test_events_stream as E  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
S = E.S


def chunk(text, kind="agent_message_chunk", session="s1"):
    return {"sessionId": session, "update": {"sessionUpdate": kind, "content": {"type": "text", "text": text}}}


class Words(unittest.TestCase):
    def client(self):
        told = []
        client = acp.Client(["true"], "/", on_words=told.append)
        client.session_id = "s1"
        return client, told

    def test_only_the_words_of_the_agents_message_are_told_with_the_turns_tag(self):
        client, told = self.client()
        older, newer = acp.Turn(tag="older"), acp.Turn(tag="newer")
        client._turns.extend([older, newer])
        client._on_update(chunk("Let me "))
        client._on_update(chunk("look."))
        self.assertEqual(told, ["older", "older"])
        self.assertEqual(older.last_message(), "Let me look.")
        for update in (chunk("Thinking.", "agent_thought_chunk"),
                       {"sessionId": "s1", "update": {"sessionUpdate": "tool_call", "toolCallId": "t1",
                                                      "title": "Read a file", "status": "pending"}},
                       {"sessionId": "s1", "update": {"sessionUpdate": "usage_update", "used": 1, "size": 2}},
                       chunk(acp.AUTO_UNAVAILABLE + " the selected model does not support it"),
                       chunk(""),
                       {"sessionId": "s1", "update": {"sessionUpdate": "agent_message_chunk",
                                                      "content": {"type": "image", "data": "x"}}},
                       chunk("words of another session", session="s2")):
            client._on_update(update)
        self.assertEqual(told, ["older", "older"])

    def test_words_with_no_turn_open_are_not_told(self):
        client, told = self.client()
        client._on_update(chunk("Worker result: done."))
        self.assertEqual(told, [])

    def test_a_teller_that_throws_does_not_stop_the_turn(self):
        def throws(tag):
            raise RuntimeError("no")
        client = acp.Client(["true"], "/", on_words=throws)
        client.session_id = "s1"
        turn = acp.Turn(tag="t")
        client._turns.append(turn)
        client._on_update(chunk("still kept"))
        self.assertEqual(turn.last_message(), "still kept")


class FakeBoard:
    """The calls a lane's board was asked, with when; answers status and said, or raises."""

    def __init__(self, status=200, said=None, raises=None):
        self.calls, self.status, self.said, self.raises = [], status, said, raises

    def call(self, method, route, query=None, body=None, timeout=30):
        self.calls.append((time.monotonic(), method, route, dict(query or {}), timeout))
        if self.raises is not None:
            raise self.raises
        return self.status, ({"ok": True} if self.said is None else self.said)


class Owner:
    base, key_file, seal_file, door = "http://127.0.0.1:1", "/nonexistent", "/nonexistent", None


class Teller(unittest.TestCase):
    def orchestrator(self, board):
        mine = lanes.Orchestrator(Owner(), "demo", "claude", "demo-opus", "Opus 5.5", "/", "demo")
        mine.api = board
        thread = threading.Thread(target=mine._typing, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(mine.stopping.set)
        return mine

    def hand(self, card, ack="a1"):
        """A hand-over of card under the claim with receipt ack, its turn open."""
        hand = lanes._Hand({"box": card, "ack": ack}, 1, "text")
        hand.turns.append(acp.Turn(tag=hand))
        return hand

    def test_the_board_is_told_at_once_then_at_most_every_typing_every(self):
        board = FakeBoard()
        mine = self.orchestrator(board)
        hand = self.hand("m7")
        started = time.monotonic()
        while time.monotonic() - started < 2.3:
            mine._words(hand)
            time.sleep(0.05)
        # the words of the last second are told at the next turn of the teller, and then nothing more
        time.sleep(lanes.TYPING_EVERY + 0.5)
        told = len(board.calls)
        time.sleep(lanes.TYPING_EVERY + 0.5)
        self.assertEqual(len(board.calls), told, "the board was told again with no new words")
        times = [at for at, *_ in board.calls]
        self.assertTrue(times, "the board was never told")
        self.assertLess(times[0] - started, 0.3, "the first words were not told at once")
        self.assertIn(len(times), (3, 4), times)
        for before, later in zip(times, times[1:]):
            self.assertGreaterEqual(later - before, lanes.TYPING_EVERY - 0.05)
        self.assertEqual({(m, r, q["box"], q["claim"]) for _, m, r, q, _ in board.calls},
                         {("POST", "/agent-typing", "m7", "a1")})
        self.assertEqual({t for *_, t in board.calls}, {cards.TYPING_TIMEOUT})

    def test_words_of_no_hand_over_tell_nothing(self):
        board = FakeBoard()
        mine = self.orchestrator(board)
        mine._words("a tag that is no hand-over")
        mine._words(None)
        time.sleep(0.5)
        self.assertEqual(board.calls, [])

    def test_a_board_that_cannot_be_reached_or_says_no_changes_nothing(self):
        board = FakeBoard(raises=cards.BoardError("an answer to /agent-typing could not be checked as your board's"))
        mine = self.orchestrator(board)
        mine._words(self.hand("m7"))
        self.assertTrue(until(lambda: board.calls, 2))
        time.sleep(lanes.TYPING_EVERY + 0.2)
        mine._words(self.hand("m8"))
        self.assertTrue(until(lambda: len(board.calls) == 2, 2), "a failed call stopped the teller")
        self.assertEqual(board.calls[1][3], {"box": "m8", "claim": "a1"})
        self.assertIsNone(mine.failed)

    def test_the_boards_no_ends_the_telling_for_that_hand_over_and_the_next_is_told(self):
        board = FakeBoard(409, {"error": "the lane holds no claim on this card", "held": False})
        mine = self.orchestrator(board)
        answered = self.hand("m7")
        mine._words(answered)
        self.assertTrue(until(lambda: board.calls, 2))
        for _ in range(3):
            mine._words(answered)
            time.sleep(lanes.TYPING_EVERY / 2)
        time.sleep(lanes.TYPING_EVERY + 0.2)
        self.assertEqual(len(board.calls), 1, "the board was asked again for words it will not show")
        board.status, board.said = 200, None
        mine._words(self.hand("m7"))      # the card handed over again
        self.assertTrue(until(lambda: len(board.calls) == 2, 3), "the next hand-over was not told")

    def test_a_call_still_waiting_when_the_turn_ends_is_dropped(self):
        board = FakeBoard()
        mine = self.orchestrator(board)
        hand = self.hand("m7")
        mine._words(hand)
        self.assertTrue(until(lambda: board.calls, 2))
        mine._words(hand)                   # the turn's last words, told at the teller's next turn
        hand.turns[0].done.set()            # and the turn ends before it comes: the reply is being posted
        time.sleep(lanes.TYPING_EVERY + 0.5)
        self.assertEqual(len(board.calls), 1, "a call was made for a turn that had ended")
        # and the end of the hand-over drops one too, its turn open or not
        other = self.hand("m8")
        mine._words(other)
        self.assertTrue(until(lambda: len(board.calls) == 2, 3))
        mine._words(other)
        mine._finished(other)
        time.sleep(lanes.TYPING_EVERY + 0.5)
        self.assertEqual(len(board.calls), 2, "a call was made for a hand-over that had finished")

    def test_a_hand_over_with_no_claim_tells_nothing(self):
        board = FakeBoard()
        mine = self.orchestrator(board)
        told = lanes._Hand({"box": "m7"}, None, "a message with no card's claim")
        told.turns.append(acp.Turn(tag=told))
        mine._words(told)
        time.sleep(0.5)
        self.assertEqual(board.calls, [])

    def test_a_board_that_does_not_know_the_call_is_told_nothing_more(self):
        for board in (FakeBoard(404, {"error": "not found"}),
                      FakeBoard(raises=cards.Unsealed("an answer to /agent-typing could not be checked as your "
                                                      "board's", 404))):
            mine = self.orchestrator(board)
            mine._words(self.hand("m7"))
            self.assertTrue(until(lambda: board.calls, 2))
            time.sleep(lanes.TYPING_EVERY + 0.2)
            for card in ("m7", "m8", "m9"):
                mine._words(self.hand(card))
                time.sleep(0.3)
            time.sleep(lanes.TYPING_EVERY)
            self.assertEqual(len(board.calls), 1, "a board with no such call was asked again")
            self.assertIsNone(mine.failed)

    def test_cards_typing_names_the_claim_and_is_true_only_for_the_boards_yes(self):
        board = FakeBoard()
        self.assertIs(cards.typing(board, "m1", "a1"), True)
        self.assertEqual(board.calls[0][1:4], ("POST", "/agent-typing", {"box": "m1", "claim": "a1"}))
        self.assertIs(cards.typing(FakeBoard(409, {"error": "the lane holds no such claim on this card",
                                                   "held": False}), "m1", "a1"), False)
        # a board from before the call answers it as no route of its own, sealed through the door, and
        # on this Mac with no seal, since it seals only the calls it knows
        self.assertIsNone(cards.typing(FakeBoard(404, {"error": "not found"}), "m1", "a1"))
        self.assertIsNone(cards.typing(FakeBoard(raises=cards.Unsealed("unchecked", 404)), "m1", "a1"))
        with self.assertRaises(cards.BoardError):
            cards.typing(FakeBoard(raises=cards.Unsealed("unchecked", 200)), "m1", "a1")


class Routes(unittest.TestCase):
    def test_sealed_for_this_macs_operator_and_let_through_the_door_by_the_card(self):
        self.assertIn(("POST", "/agent-typing"), operator_link.SEALED_ROUTES)
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/agent-typing")], "box")
        self.assertEqual(S.LANE_ROUTES["/agent-typing"], "box")
        [route] = [r for r in S.ROUTES if getattr(r, "path", None) == "/agent-typing"]
        self.assertEqual(route.methods, {"POST"})


class BoardSide(E.Board):
    """The route and the readings, through the board's own application."""

    async def typing(self, claim, box="m1", page=False):
        ask = self.page if page else self.agent
        return await ask("POST", "/agent-typing", "box=" + box + ("&claim=" + claim if claim else ""))

    async def named(self):
        _, desk = await self.page("GET", "/state")
        _, phone = await E.ask(self.app, "GET", "/m/state", "", headers=E.PAGE_READ, server=E.PHONE)
        self.assertEqual(desk["agentTyping"], phone["live"]["agentTyping"])
        return desk["agentTyping"]

    def test_only_the_lanes_agent_on_a_card_its_lane_holds(self):
        async def go():
            self.assertEqual(await self.typing("x", page=True),
                             (403, {"error": "only the lane's agent asks this"}))
            self.assertEqual((await self.typing("x", "m404"))[0], 400)
            self.assertEqual(await self.typing("x"),
                             (409, {"error": "the lane holds no such claim on this card", "held": False}))
            self.assertEqual(await self.named(), {})
            ack = await self.claim()
            for claim, box in ((ack, "m2"), (None, "m1"), ("", "m1"), ("not-the-receipt", "m1")):
                self.assertEqual((await self.typing(claim, box))[0], 409, (claim, box))
            self.assertEqual(await self.named(), {})
        self.run_(go())

    def test_a_word_rings_the_line_at_once_with_nothing_saved_and_names_the_card(self):
        async def go():
            ack = await self.claim()
            with S._lock:
                S._board_tick()     # the mark as the clock has it after the claim, so only the word moves it
            _, before = await self.page("GET", "/state")
            line = E.Line(self.app)
            first = await line.first()
            disk = self.saved()["rev"]
            status, said = await self.typing(ack)
            self.assertEqual((status, said), (200, {"ok": True}))
            rang = await line.until(lambda: line.data[-1][1]["quiet"] != first["quiet"], 0.3)
            await line.close()
            self.assertTrue(rang, "the line did not ring")
            self.assertEqual(line.data[-1][1]["rev"], first["rev"])
            self.assertEqual(self.saved()["rev"], disk, "a word saved the board")
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            # the card itself reads as it did: held, its spinner and its state
            _, after = await self.page("GET", "/state")
            card = lambda reading: next(b for b in reading["boxes"] if b["id"] == "m1")  # noqa: E731
            for field in ("writing", "bg", "state", "pending", "ball"):
                self.assertEqual(card(after)[field], card(before)[field], field)
            self.assertEqual(after["busy"], before["busy"])
        self.run_(go())

    def test_the_name_runs_out_after_the_hold_and_the_clock_rings_it_away(self):
        async def go():
            await self.typing(await self.claim())
            with S._lock:
                S._board_tick()
                lit = S._quiet
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            await asyncio.sleep(0.5)
            self.assertEqual(await self.named(), {})
            with S._lock:
                S._board_tick()
                self.assertNotEqual(S._quiet, lit, "the board clock did not ring the dots away")
        with mock.patch.object(S, "AGENT_TYPING_HOLD", 0.4):
            self.run_(go())

    def test_the_reply_takes_it_away_and_a_word_after_it_is_refused(self):
        async def go():
            ack = await self.claim()
            await self.typing(ack)
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            self.assertEqual((await self.agent("POST", "/reply", "box=m1", b"The answer."))[0], 200)
            self.assertEqual(await self.named(), {})
            self.assertEqual((await self.typing(ack))[1].get("held"), False)
            self.assertEqual(await self.named(), {})
        self.run_(go())

    def test_a_word_from_before_the_lanes_claim_does_not_count(self):
        async def go():
            await self.typing(await self.claim())
            self.assertEqual((await self.agent("POST", "/reply", "box=m1", b"The answer."))[0], 200)
            await asyncio.sleep(0.05)
            # a new message, claimed again at once, within the hold of the old word
            ack = await self.claim()
            self.assertEqual(await self.named(), {})
            await self.typing(ack)
            self.assertEqual(await self.named(), {"facilitator": "m1"})
        self.run_(go())


    def test_a_late_call_after_the_reply_with_the_card_claimed_again_is_refused_and_shows_nothing(self):
        async def go():
            first = await self.claim()
            self.assertEqual((await self.typing(first))[0], 200)
            self.assertEqual(await self.named(), {"facilitator": "m1"})
            self.assertEqual((await self.agent("POST", "/reply", "box=m1", b"The answer."))[0], 200)
            # the person writes again, and the card is claimed again as soon as the reply landed
            second = await self.claim()
            self.assertNotEqual(second, first)
            self.assertEqual(await self.named(), {}, "the old claim's word shows on the new one")
            # the operator's last call for the turn that ended comes now, a second late
            self.assertEqual(await self.typing(first),
                             (409, {"error": "the lane holds no such claim on this card", "held": False}))
            self.assertEqual(await self.named(), {}, "a late call brought the dots back")
            await asyncio.sleep(0.3)
            self.assertEqual(await self.named(), {})
            # the new claim's own words show
            self.assertEqual((await self.typing(second))[0], 200)
            self.assertEqual(await self.named(), {"facilitator": "m1"})
        self.run_(go())


class Operator(unittest.TestCase):
    """The real operator and the scripted agent, writing a piece at a time, on a
    scratch board with its lock on, as a real board runs."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="agent-typing-operator-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.allowed = cls.board.home / "allowed"
            cls.allowed.mkdir()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            agents.write_chosen(cls.folder, {"claude": True, "codex": False})
            cls.drips = cls.root / "drips.log"
            cls.table = {"claude": {"label": "Claude Code", "program": sys.executable, "args": [FAKE],
                                    "model": "Opus 5.5", "model_alias": "opus", "effort": "xhigh",
                                    "pick_env": agents.KNOWN["claude"]["pick_env"],
                                    "env": {"FAKE_ACP_MODELS": "named", "FAKE_ACP_DRIP": "0.3,6",
                                            "FAKE_ACP_THINK": "6", "FAKE_ACP_DRIP_LOG": str(cls.drips)}}}
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table=cls.table,
                                    home=str(cls.allowed), note=cls.notes.append)
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                           cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.lanes.setting is not None, 30), "the operator heard no poll answer"
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "stopping", None) is not None:
            cls.stopping.set()
            cls.thread.join(30)
        agent_operator.FOLDER = None
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)

    def stop_quietly(self, lane):
        try:
            self.lanes.stop(lane)
        except lanes.Refusal:
            pass

    def reading(self):
        status, state = self.board.call("GET", "/state", page=True)
        self.assertEqual(status, 200)
        return state

    def test_the_card_is_named_while_the_words_come_and_not_while_it_thinks_or_after_the_reply(self):
        folder = self.allowed / "dots"
        folder.mkdir()
        lane = self.board.add_project("dots", folder)
        self.addCleanup(self.stop_quietly, lane)
        card = self.board.new_card(lane, "Dots")
        other = self.board.new_card(lane, "Another card")
        self.board.say(card, "write slowly")
        seen = []           # (epoch seconds, the lane's card named, the reply on the card)
        ends = time.time() + 60
        while time.time() < ends:
            state = self.reading()
            box = next(b for b in state["boxes"] if b["id"] == card)
            seen.append((time.time(), state["agentTyping"].get(lane), box.get("reply") or ""))
            if box.get("reply"):
                break
            time.sleep(0.1)
        replied = next((at for at, _, reply in seen if reply), None)
        self.assertIsNotNone(replied, self.notes[-8:])
        self.assertEqual(seen[-1][2], "Piece 1. Piece 2. Piece 3. Piece 4. Piece 5. Piece 6. ECHO: write slowly")
        pieces = [json.loads(line) for line in self.drips.read_text().splitlines()]
        words = [p["at"] for p in pieces if p["piece"] == "words"]
        thought = [p["at"] for p in pieces if p["piece"] == "thought"]
        self.assertEqual(len(words), 12)
        named = [at for at, name, _ in seen if name == card]
        self.assertTrue(any(words[0] <= at <= words[5] + 1 for at in named), "not named while the first words came")
        self.assertTrue(any(words[6] <= at <= replied for at in named), "not named while the reply's words came")
        # while it only thinks, the name runs out: from the hold and a tick after its last word until it writes again
        quiet = [name for at, name, _ in seen if words[5] + 3.5 <= at <= thought[-1]]
        self.assertTrue(quiet, "the test read nothing while the agent thought")
        self.assertEqual(set(quiet), {None}, "the card was named while the agent only thought")
        self.assertFalse(any(name not in (None, card) for _, name, _ in seen), "another card was named")
        # and once the reply has landed, at once and from then on
        self.assertIsNone(seen[-1][1])
        time.sleep(1.0)
        state = self.reading()
        self.assertEqual(state["agentTyping"], {})
        self.assertNotIn(other, state["agentTyping"].values())


if __name__ == "__main__":
    unittest.main()
