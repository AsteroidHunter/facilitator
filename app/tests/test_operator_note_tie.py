"""A worker started after a handoff from a note is tied to that note's card by the operator itself (the note's file
name in its brief), with no /worker-card call: acp passes the brief, and Orchestrator ties the worker (_subagent_started,
_bind_one, _tie_to_note). A scripted board and no program."""
import sys
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import lanes  # noqa: E402
from test_worker_card import FakeBoard, NAME  # noqa: E402

NOTE_ONE = "worker-20261124-facilitator-1052-1.md"
NOTE_TWO = "worker-20261124-facilitator-1052-2.md"
FOLDER = "/Users/someone/Library/Application Support/Facilitator Uno/board/data/operator/handoffs/facilitator/"


class Client(unittest.TestCase):
    """What acp passes with a subagent's start: the brief of the call that started it."""

    def client(self, told):
        client = acp.Client(["x"], "/", background_subagents=True, on_subagent=lambda key, info: told.append((key, info)))
        client.session_id = "s1"
        client._send = lambda message: None
        with client._lock:
            client._turns.append(acp.Turn(tag="card one"))
        return client

    @staticmethod
    def update(client, **update):
        client._dispatch({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "s1", "update": update}})

    @staticmethod
    def raw(client, **message):
        client._dispatch({"jsonrpc": "2.0", "method": acp.RAW_SDK, "params": {"sessionId": "s1", "message": message}})

    def test_a_claude_agent_calls_brief_comes_with_its_start_and_a_resumed_run_has_none(self):
        told = []
        client = self.client(told)
        self.update(client, sessionUpdate="tool_call", toolCallId="toolu_A", title="Build", status="in_progress",
                    rawInput={"description": "Build"}, _meta={"claudeCode": {"toolName": "Agent"}})
        # the complete input comes as a refinement before the task starts
        self.update(client, sessionUpdate="tool_call_update", toolCallId="toolu_A",
                    rawInput={"description": "Build", "prompt": "Carry on from " + FOLDER + NOTE_ONE})
        self.raw(client, type="system", subtype="task_started", task_id="a1", tool_use_id="toolu_A", run_id="r1",
                 description="Build", subagent_type="general-purpose", is_backgrounded=True, task_type="local_agent")
        self.assertEqual(told[0][1]["prompt"], "Carry on from " + FOLDER + NOTE_ONE)
        # a run that SendMessage carries on has no brief of its own
        self.raw(client, type="system", subtype="task_notification", task_id="a1", tool_use_id="toolu_A", run_id="r1",
                 status="completed", output_file="/nowhere", summary="done")
        self.update(client, sessionUpdate="tool_call", toolCallId="toolu_S", title="SendMessage", status="completed",
                    rawInput={"to": "a1", "message": "go on"}, _meta={"claudeCode": {"toolName": "SendMessage"}})
        self.raw(client, type="system", subtype="task_started", task_id="a1", tool_use_id="toolu_S", run_id="r2",
                 description="Build", subagent_type="general-purpose", is_backgrounded=True, task_type="local_agent")
        self.assertIsNone(told[1][1]["prompt"])

    def test_a_call_with_no_brief_gives_none(self):
        told = []
        client = self.client(told)
        self.update(client, sessionUpdate="tool_call", toolCallId="toolu_A", title="Build", status="in_progress",
                    _meta={"claudeCode": {"toolName": "Agent"}})
        self.raw(client, type="system", subtype="task_started", task_id="a1", tool_use_id="toolu_A", run_id="r1",
                 description="Build", subagent_type="general-purpose", is_backgrounded=True, task_type="local_agent")
        self.assertIsNone(told[0][1]["prompt"])

    def test_a_codex_spawns_prompt_comes_with_its_start_and_a_followup_has_none(self):
        told = []
        client = self.client(told)
        self.update(client, sessionUpdate="tool_call", toolCallId="call_1", kind="other", title="Spawn", status="in_progress",
                    rawInput={"receiverThreadIds": ["T1"], "prompt": "Read " + NOTE_ONE})
        self.assertEqual((told[0][0], told[0][1]["prompt"]), ("thread T1", "Read " + NOTE_ONE))
        self.update(client, sessionUpdate="tool_call", toolCallId="call_2", kind="other", title="Resume", status="in_progress",
                    rawInput={"agentThreadId": "T2", "agentPath": "/root/other", "activityKind": "interacted"})
        self.assertIsNone(told[1][1]["prompt"])


class Words(unittest.TestCase):
    """The wake message tells Claude Code to name the note in the brief, and Codex, whose adapter reports a
    spawned worker without its brief, to make the call first."""

    NOTES = [("one", "m1", FOLDER + NOTE_ONE)]

    def test_claude_is_told_the_note_in_the_brief_ties_the_worker(self):
        text = lanes.cards.woken_text(self.NOTES, "claude")
        self.assertIn(NOTE_ONE, text)
        self.assertIn("put the note's file name in its brief", text)
        self.assertIn("A /worker-card call made first still wins.", text)
        self.assertEqual(text, lanes.cards.woken_text(self.NOTES))

    def test_codex_is_told_to_call_first(self):
        text = lanes.cards.woken_text(self.NOTES, "codex")
        self.assertIn(NOTE_ONE, text)
        self.assertIn("call /worker-card for that card first, naming the fresh worker, then start a fresh worker from the note",
                      text)
        self.assertNotIn("by itself", text)
        self.assertIn("the card and the board are right", text)


class Tie(unittest.TestCase):
    """Orchestrator ties a subagent to the card of the note its brief names."""

    def orchestrator(self, board, notes=None):
        self.recorded = []
        owner = SimpleNamespace(base="http://127.0.0.1:1", key_file="/nonexistent", seal_file=None, door=None, notes=[],
                                record=SimpleNamespace(get=lambda lane: {}, update=lambda lane, **fields: None,
                                                      start_no_card_turn=lambda lane: None,
                                                      end_no_card_turn=lambda lane: None))
        owner.note = owner.notes.append
        mine = lanes.Orchestrator(owner, "demo", "claude", NAME, "Opus 5.5", "/", "demo")
        mine.api = board
        mine._notes_open = mine._open_notes(notes if notes is not None else [
            ("one", "m1", FOLDER + NOTE_ONE), ("two", "m2", FOLDER + NOTE_TWO), ("none", None, FOLDER + "x.md")])
        mine._record_workers = lambda: self.recorded.append(dict(mine._task_cards))
        thread = threading.Thread(target=mine._binder, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(mine.stopping.set)
        return mine, owner

    @staticmethod
    def info(prompt, task="a1", kind="task"):
        return {"name": "beta", "tag": lanes._Hand({"box": "wake"}, 1, "text"), "task": task, "run": "r1", "id": task,
                "prompt": prompt, "kind": kind}

    def card(self, mine, key, info):
        return mine._card_for(key, info["id"], info["tag"], wait=True)

    def test_the_notes_open_are_file_names_to_cards_in_the_order_listed(self):
        self.assertEqual(lanes.Orchestrator._open_notes([("a", "m1", "/x/n1.md"), ("b", None, "/x/n2.md"),
                                                         ("c", "m3", "/y/n3.md")]), {"n1.md": "m1", "n3.md": "m3"})
        self.assertEqual(lanes.Orchestrator._open_notes(None), {})

    def test_a_worker_whose_brief_names_a_note_is_tied_to_that_notes_card_with_no_call(self):
        mine, owner = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        info = self.info("Your code name is x.\nCarry on from the note %s%s." % (FOLDER, NOTE_TWO))
        mine._subagent_started("toolu_1", info)
        self.assertEqual(self.card(mine, "toolu_1", info), "m2")
        self.assertEqual(mine._task_cards, {"a1": "m2"})     # later runs of it keep the card
        self.assertTrue(self.recorded and self.recorded[-1] == {"a1": "m2"})
        self.assertTrue(any("handoff note its brief names" in n for n in owner.notes), owner.notes)
        # the file name alone, with the path written another way, ties it too
        other = self.info("see ~/Library/Application\\ Support/.../%s" % NOTE_ONE, task="a2")
        mine._subagent_started("toolu_2", other)
        self.assertEqual(self.card(mine, "toolu_2", other), "m1")

    def test_an_explicit_call_wins_over_the_note(self):
        mine, owner = self.orchestrator(FakeBoard(200, {"ok": True, "box": "m9"}))
        info = self.info("Carry on from " + NOTE_ONE)
        mine._subagent_started("toolu_1", info)
        self.assertEqual(self.card(mine, "toolu_1", info), "m9")
        self.assertEqual(mine._task_cards, {"a1": "m9"})
        self.assertFalse(any("handoff note its brief names" in n for n in owner.notes))

    def test_a_brief_naming_no_note_behaves_as_today(self):
        mine, owner = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        for number, prompt in enumerate(("Build the parser.", None, "worker-other-note.md", "x.md"), 1):
            info = self.info(prompt, task="a%d" % number)
            mine._subagent_started("toolu_%d" % number, info)
            self.assertEqual(self.card(mine, "toolu_%d" % number, info), "wake", prompt)    # the card of its turn
        self.assertEqual(mine._task_cards, {})     # "x.md" has no card: left out of the notes

    def test_a_brief_naming_two_notes_takes_the_first_one_listed(self):
        mine, _ = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        info = self.info("First %s then %s" % (NOTE_TWO, NOTE_ONE))
        mine._subagent_started("toolu_1", info)
        self.assertEqual(self.card(mine, "toolu_1", info), "m1")

    def test_no_notes_open_leaves_every_worker_as_before(self):
        mine, owner = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}), notes=[])
        info = self.info("Carry on from " + NOTE_ONE)
        mine._subagent_started("toolu_1", info)
        self.assertEqual(self.card(mine, "toolu_1", info), "wake")

    def test_a_board_that_cannot_be_asked_or_does_not_know_the_ask_still_ties_it(self):
        for board in (FakeBoard(raises=lanes.cards.BoardError("no answer")), FakeBoard(404, {"error": "not found"})):
            mine, _ = self.orchestrator(board)
            info = self.info("Carry on from " + NOTE_ONE)
            mine._subagent_started("toolu_1", info)
            self.assertEqual(self.card(mine, "toolu_1", info), "m1")
        # and one already known not to know it, with no ask made
        mine, _ = self.orchestrator(FakeBoard())
        mine._worker_card_known = False
        info = self.info("Carry on from " + NOTE_ONE)
        mine._subagent_started("toolu_1", info)
        self.assertEqual(self.card(mine, "toolu_1", info), "m1")

    def test_a_worker_the_agent_moved_meanwhile_keeps_the_moved_card(self):
        mine, _ = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        info = self.info("Carry on from " + NOTE_ONE)
        mine._subagent_started("toolu_1", info)
        mine._bindings["toolu_1"].moved = True
        mine._bindings["toolu_1"].card = "m7"
        self.assertFalse(mine._tie_to_note("a1", mine._bindings["toolu_1"]))
        self.assertEqual(mine._bindings["toolu_1"].card, "m7")

    def test_a_later_run_of_a_worker_keeps_its_card_whatever_its_brief_names(self):
        mine, owner = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        first = self.info("Carry on from " + NOTE_ONE, task="T1", kind="thread")
        mine._subagent_started("thread T1", first)
        self.assertEqual(self.card(mine, "thread T1", first), "m1")
        # a Codex followup_task carries the same thread on, its message naming another note: it keeps m1
        later = self.info("Now also read " + NOTE_TWO, task="T1", kind="thread")
        mine._subagent_started("thread T1 again", later)
        self.assertEqual(self.card(mine, "thread T1 again", later), "m1")
        self.assertEqual(mine._task_cards, {"T1": "m1"})
        self.assertEqual(sum("handoff note its brief names" in n for n in owner.notes), 1, owner.notes)

    def test_a_worker_a_restart_tied_back_keeps_its_recorded_card(self):
        mine, _ = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        mine._tie_recorded([{"id": "a1", "card": "m5", "name": "beta"}])
        info = self.info("Carry on from " + NOTE_ONE)
        mine._subagent_started("toolu_S", info)
        self.assertEqual(self.card(mine, "toolu_S", info), "m5")
        self.assertEqual(mine._task_cards, {"a1": "m5"})

    def test_the_brief_is_never_written_to_the_log(self):
        mine, owner = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        secret = "Carry on from %s with the words only-in-the-brief" % NOTE_ONE
        mine._subagent_started("toolu_1", self.info(secret))
        self.card(mine, "toolu_1", self.info(secret))
        self.assertTrue(owner.notes)
        self.assertFalse(any("only-in-the-brief" in n or NOTE_ONE in n for n in owner.notes), owner.notes)

    def test_a_codex_subagent_whose_prompt_names_a_note_is_tied_too(self):
        mine, _ = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        info = self.info("Carry on from " + NOTE_TWO, task="T1", kind="thread")
        mine._subagent_started("thread T1", info)
        self.assertEqual(self.card(mine, "thread T1", info), "m2")
        self.assertEqual(mine._task_cards, {"T1": "m2"})


class Untied(unittest.TestCase):
    """A worker the wake's turn started that is tied to no card (Codex made no /worker-card call and the operator could
    not read its brief, or a brief that names no note) is told to the agent once that turn is answered, with the notes
    whose cards have no worker (Orchestrator._check_ties): the agent ties it with /worker-card/move. A note whose card
    has no worker is told whether or not a worker is tied to no card: when the agent started none, or none for that
    note, it is asked to start a fresh worker for each card still open, once."""

    NOTES = [("one", "m1", FOLDER + NOTE_ONE), ("two", "m2", FOLDER + NOTE_TWO), ("none", None, FOLDER + "x.md")]
    orchestrator = Tie.orchestrator

    def wake(self, board=None):
        mine, owner = self.orchestrator(board or FakeBoard(200, {"ok": True, "box": None}))
        mine._wake_left = tuple(self.NOTES)
        mine.stopping.clear()
        self.sent, self.hands = [], []
        mine._prompt = lambda hand, text: self.sent.append(text) or SimpleNamespace(stop_reason="end_turn")
        mine._finish_told = lambda hand, turn: self.hands.append(hand)
        hand = lanes._Hand({"box": None}, None, "the message that wakes it")
        hand.wake, hand.recorded = True, False
        return mine, owner, hand

    @staticmethod
    def start(mine, hand, key, prompt, task, path=None):
        info = {"name": "beta", "tag": hand, "task": task, "run": "r1", "id": task, "prompt": prompt, "path": path,
                "kind": "thread" if path else "task", "call": None}
        mine._subagent_started(key, info)
        with mine._ask_lock:
            mine._workers[key] = {name: info.get(name) for name in ("name", "tag", "id", "call", "path", "kind")}
        mine._card_for(key, task, hand, wait=True)      # the board's answer to the ask made as it started
        return info

    def test_a_worker_with_no_card_is_told_of_with_the_notes_whose_cards_have_no_worker(self):
        mine, owner, hand = self.wake()
        self.start(mine, hand, "thread T1", "Build the parser.", "T1", "/root/beta")
        told = mine._check_ties(hand)
        self.assertEqual(self.sent, [told])
        self.assertEqual(told, lanes.cards.untied_text(
            [("beta", "/root/beta")], [("one", "m1", FOLDER + NOTE_ONE), ("two", "m2", FOLDER + NOTE_TWO)]))
        self.assertIn("- beta, worker ID /root/beta", told)
        self.assertIn("- one, for card m1: " + FOLDER + NOTE_ONE, told)
        self.assertIn("/worker-card/move", told)
        self.assertNotIn("x.md", told)          # a note with no card is left out
        self.assertEqual(len(self.hands), 1)
        self.assertIsNone(self.hands[0].card)   # a message with no card: nothing it holds is posted
        self.assertFalse(self.hands[0].wake)
        self.assertTrue(any("tied to no card, while 2 note(s) have no worker" in n for n in owner.notes), owner.notes)

    def test_a_worker_stopped_before_it_wrote_its_note_is_named_with_its_card_alone(self):
        # the wake listed it with no note file (a path of None): the message names it with its card, never "None"
        mine, _, hand = self.wake()
        mine._wake_left = (("one", "m1", FOLDER + NOTE_ONE), ("bare", "m3", None))
        self.start(mine, hand, "thread T1", "Build the parser.", "T1", "/root/beta")
        told = mine._check_ties(hand)
        self.assertIn("- one, for card m1: " + FOLDER + NOTE_ONE, told)
        self.assertIn("- bare, for card m3\n", told)
        self.assertNotIn("None", told)

    def test_it_is_told_only_once(self):
        mine, _, hand = self.wake()
        self.start(mine, hand, "thread T1", "Build the parser.", "T1", "/root/beta")
        self.assertTrue(mine._check_ties(hand))
        self.assertIsNone(mine._check_ties(hand))
        self.assertEqual(len(self.sent), 1)

    def test_a_worker_a_note_in_its_brief_tied_leaves_only_the_other_notes_to_tell(self):
        mine, _, hand = self.wake()
        self.start(mine, hand, "thread T1", "Carry on from " + NOTE_ONE, "T1", "/root/beta")
        told = mine._check_ties(hand)
        self.assertEqual(told, lanes.cards.untied_text([], [("two", "m2", FOLDER + NOTE_TWO)]))
        self.assertEqual(self.sent, [told])
        self.assertNotIn("- one, for card m1", told)
        self.assertNotIn("beta", told)      # it is tied: nothing to say of it

    def test_a_worker_the_agent_named_a_card_for_leaves_only_the_other_notes_to_tell(self):
        mine, _, hand = self.wake(FakeBoard(200, {"ok": True, "box": "m1"}))
        self.start(mine, hand, "thread T1", "Build the parser.", "T1", "/root/beta")
        told = mine._check_ties(hand)
        self.assertEqual(told, lanes.cards.untied_text([], [("two", "m2", FOLDER + NOTE_TWO)]))
        self.assertEqual(self.sent, [told])

    def test_notes_whose_cards_have_no_worker_are_told_when_the_agent_started_no_worker_at_all(self):
        # Dec 2: none of five stopped workers was started again and nothing said so
        mine, owner, hand = self.wake()
        told = mine._check_ties(hand)
        both = [("one", "m1", FOLDER + NOTE_ONE), ("two", "m2", FOLDER + NOTE_TWO)]
        self.assertEqual(told, lanes.cards.untied_text([], both))
        self.assertIn("have no worker tied to their cards yet", told)
        self.assertIn("put the note's file name in its brief", told)        # Claude Code's way
        self.assertIn("Leave alone a worker whose card is done or whose work the person stopped", told)
        self.assertIn("Nothing you write in this turn is posted on any card", told)
        self.assertEqual(self.sent, [told])
        self.assertIsNone(mine._check_ties(hand))       # once
        self.assertEqual(len(self.sent), 1)
        self.assertTrue(any("2 note(s) of the workers stopped for its handoff have no worker tied to their cards" in n
                            for n in owner.notes), owner.notes)

    def test_a_codex_agent_is_told_of_such_notes_with_the_call_first(self):
        mine, _, hand = self.wake()
        mine.agent = "codex"
        told = mine._check_ties(hand)
        self.assertIn("call /worker-card for that card first", told)
        self.assertNotIn("put the note's file name in its brief", told)

    def test_a_conversation_a_card_started_is_asked_about_the_notes_in_its_first_message_once_its_card_is_answered(self):
        mine, _, _ = self.wake()        # _wake_left holds what a card's first message listed (Orchestrator.start, reload)
        card = lanes._Hand({"box": "m9"}, 1, "the card that started it")
        told = mine._check_ties(card, SimpleNamespace(stop_reason="end_turn"))
        self.assertIn("have no worker tied to their cards yet", told)
        self.assertIn("- one, for card m1: " + FOLDER + NOTE_ONE, told)
        self.assertEqual(self.sent, [told])

    def test_nothing_is_told_when_every_notes_card_has_a_worker(self):
        mine, _, hand = self.wake()
        self.start(mine, hand, "thread T1", "Carry on from " + NOTE_ONE, "T1", "/root/one")
        self.start(mine, hand, "thread T2", "Carry on from " + NOTE_TWO, "T2", "/root/two")
        self.start(mine, hand, "thread T3", "A build the doc promised.", "T3", "/root/three")
        self.assertIsNone(mine._check_ties(hand))
        self.assertEqual(self.sent, [])

    def test_a_worker_of_another_turn_is_not_told_of(self):
        mine, _, hand = self.wake()
        other = lanes._Hand({"box": None}, None, "another message")
        self.start(mine, other, "thread T1", "Build the parser.", "T1", "/root/beta")
        told = mine._check_ties(hand)
        self.assertNotIn("beta", told)
        self.assertEqual(told, lanes.cards.untied_text([], [("one", "m1", FOLDER + NOTE_ONE),
                                                             ("two", "m2", FOLDER + NOTE_TWO)]))

    def test_nothing_is_told_when_the_wake_listed_no_note_with_a_card(self):
        mine, _, hand = self.wake()
        mine._wake_left = (("none", None, FOLDER + "x.md"),)
        self.start(mine, hand, "thread T1", "Build the parser.", "T1", "/root/beta")
        self.assertIsNone(mine._check_ties(hand))
        mine._wake_left = ()
        self.assertIsNone(mine._check_ties(hand))
        self.assertEqual(self.sent, [])

    def test_a_worker_whose_id_is_not_known_is_left_out(self):
        mine, _, hand = self.wake()
        self.start(mine, hand, "toolu_1", "Build the parser.", None)
        told = mine._check_ties(hand)       # it cannot be named, so only the notes are told
        self.assertEqual(told, lanes.cards.untied_text([], [("one", "m1", FOLDER + NOTE_ONE),
                                                             ("two", "m2", FOLDER + NOTE_TWO)]))

    def test_a_claude_worker_is_named_by_its_agent_id(self):
        mine, _, hand = self.wake()
        self.start(mine, hand, "toolu_1", "Build the parser.", "a1")
        told = mine._check_ties(hand)
        self.assertIn("- beta, worker ID a1", told)

    def test_a_wake_turn_that_went_on_in_the_next_messages_turn_is_checked_once_that_one_ended(self):
        # Claude Code took a card that came meanwhile into the wake's model turn (acp.Turn.folded_into): a worker it
        # starts for a note in the turn that goes on is counted, and that note's card is not named as having none
        mine, _, hand = self.wake()
        self.start(mine, hand, "thread T1", "Build the parser.", "T1", "/root/beta")
        later = lanes._Hand({"box": "m9"}, None, "a card that came meanwhile")
        folded = SimpleNamespace(done=threading.Event())
        found = []
        checking = threading.Thread(target=lambda: found.append(mine._check_ties(
            hand, SimpleNamespace(stop_reason="end_turn", folded_into=[folded]))), daemon=True)
        checking.start()
        time.sleep(0.3)
        self.assertEqual(self.sent, [])         # nothing is told while the turn that goes on runs
        self.start(mine, later, "thread T2", "Carry on from " + NOTE_ONE, "T2", "/root/one")
        folded.done.set()
        checking.join(5)
        self.assertEqual(found, [lanes.cards.untied_text([("beta", "/root/beta")], [("two", "m2", FOLDER + NOTE_TWO)])])
        self.assertEqual(self.sent, found)

    def test_the_message_names_the_turn_the_workers_were_started_in_not_the_last_one(self):
        # it may reach the agent after a card's turn, so it names the wake's message, not "your last turn"
        text = lanes.cards.untied_text([("beta", "a1")], [("one", "m1", FOLDER + NOTE_ONE)])
        self.assertIn("Workers you started for this conversation's first message, the one that listed the handoff's "
                      "notes, are tied to no card", text)
        self.assertNotIn("last turn", text)

    def test_the_end_of_the_wakes_turn_makes_the_check_and_no_other_turns_end_does(self):
        mine, _, hand = self.wake()
        self.start(mine, hand, "thread T1", "Build the parser.", "T1", "/root/beta")
        mine._wait_turn = lambda h, turn: turn
        mine._unfold = lambda h, turn: turn
        mine._answered = lambda: None
        mine._finished = lambda h: None
        mine._let_go = lambda h: None
        turn = SimpleNamespace(stop_reason="end_turn", last_message=lambda: "")
        finish = lanes.Orchestrator._finish_told
        finish(mine, hand, turn)
        self.assertEqual(len(self.sent), 1)
        plain = lanes._Hand({"box": None}, None, "a message that tells")
        plain.recorded = False
        mine._wake_left = tuple(self.NOTES)
        finish(mine, plain, turn)
        self.assertEqual(len(self.sent), 1)
        # a first message that did not end well tells nothing, and fails the conversation, which the poll starts again
        failed = []
        mine._fail = failed.append
        finish(mine, hand, SimpleNamespace(stop_reason="max_tokens", last_message=lambda: ""))
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(failed, ["its first message after the handoff ended with max_tokens, not end_turn"])
        finish(mine, plain, SimpleNamespace(stop_reason="max_tokens", last_message=lambda: ""))     # no wake's: as before
        self.assertEqual(len(failed), 1)
        # one the operator stopped itself, for the person's words on its request for an OK, which come next as a card,
        # fails nothing: the conversation and the workers it started go on
        finish(mine, hand, SimpleNamespace(stop_reason="cancelled", last_message=lambda: ""))
        self.assertEqual((len(self.sent), len(failed)), (1, 1))


if __name__ == "__main__":
    unittest.main()
