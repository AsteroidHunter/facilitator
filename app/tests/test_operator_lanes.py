"""The operator starts and stops a project's agent when the board asks, and works
the project's cards, against a scratch copy of the board with its lock on (the
agent key and the window's cookie asked for, as on a real board) on a free pair
of ports in a /tmp folder, never 8877, and a scripted agent that needs no model
and no network (fixtures/fake_acp_agent.py). The operator runs in a thread of
this test, with its own table of agents holding the scripted one and the folder
fence set to the scratch home; everything else is the code that runs.

  who       the window's cookie (with its own origin) starts and stops an agent;
            the board's agent key, a window cookie with another site's origin, a
            call with neither, and a call with both are each refused; the phone's
            sign-in is let in (the check itself, in test_remote_gate.py, also
            refuses the door's callers, who never reach these routes)
  refused   an agent the table does not hold, a folder outside the operator's
            home, a folder that is hidden, a model the agent does not offer, a
            project that does not exist, a second start for the same project, and
            a stop with nothing running are each refused in plain words, and
            nothing is left running or recorded for the ones that never started
  told      the agent is first told what it is, in the project's words
  name      the operator names the agent lane-class-yyyymmdd_hhmmssZ, the
            time in UTC, whatever name the start was given; the record keeps
            when it started, the model, the effort and the mode
  word      the listen call names the agent by its model's class, which the
            board shows for the lane and on the cards it answers
  order     cards are answered one after another, oldest first, each reply
            credited to the model's class
  lines     a turn that stopped before its end, one that wrote no message and
            a reply the board kept turning down each put one plain line on the
            card in place of a reply, which lets the lane's claim go; after five
            rounds of new words the reply is posted with no check for more, and
            the words that came after it are handed over as the card again
  manual    an agent that will not take auto mode is in Manual mode, and its
            first reply, and no other, says so in one line
  later     a reply the board could not be reached for is posted once it can be,
            while the lane still holds the card; until then its turn stays open
            in the record (an operator of a later version waits for it) and the
            listen calls name its claim; a reply that reached the board with its
            answer lost is not posted again, even on a newer claim
  itself    an agent that answered the card itself is not answered for: one reply
  refusals  a request that needed the person's OK is refused and the card's reply
            says so in one plain line; past five, the rest are counted in one line
  held      a turn held open for a worker does not stop the next card, which is
            handed over at once and answered; the worker's late result is posted
            nowhere
  again     a card the person writes on again while the agent's turn on it is
            held open (after the agent's own reply) is answered by the newer
            turn alone: the held turn's last words are not posted as well
  stop     stopping ends the agent's whole process group and the listening, and
            records it stopped; the operator ending ends it too (a SIGTERM to a
            real operator process, as the app's Quit and `facilitator stop` send)
            and leaves the record saying it ran
  record    agents.json is for this account alone and holds no key and no message
            text

    python3 -B -m unittest tests/test_operator_lanes.py -v
"""

import calendar
import json
import os
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agent_operator  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
FIXED = calendar.timegm((2026, 11, 6, 22, 13, 51))        # the clock at a start, in the tests that fix it


class Lanes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-lanes-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.allowed = cls.board.home / "allowed"
            cls.allowed.mkdir()
            (cls.board.home / "outside").mkdir()
            (cls.board.home / "allowed" / ".hidden").mkdir()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            cls.table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE], "env": {}}}
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table=cls.table,
                                    home=str(cls.allowed), note=cls.notes.append)
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            rec = agent_operator.record()
            cls.thread = threading.Thread(target=agent_operator.run, args=(rec, cls.lanes, cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.this_mac()["operator"]["connected"], 30), "the operator did not connect"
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

    @classmethod
    def this_mac(cls):
        status, said = cls.board.call("GET", "/machines")
        return next(m for m in said["machines"] if m["id"] == "this") if status == 200 else {"operator": {}}

    # -- helpers
    def setUp(self):
        self.table["fake"]["env"] = {}
        self.prompts = self.root / ("prompts-%s.log" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts))

    def use_env(self, **env):
        self.table["fake"]["env"] = {**self.table["fake"]["env"], **env}

    def lane(self, name, inside=True):
        folder = (self.allowed if inside else self.board.home / "outside") / name
        folder.mkdir(exist_ok=True)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        return made["id"]

    def start(self, lane, name="helper", model="haiku", agent="fake", **kw):
        body = json.dumps({"agent": agent, "name": name, "model": model})
        return self.board.call("POST", "/orchestrator/start?owner=" + lane, body, **{"page": True, **kw})

    def stop(self, lane, **kw):
        return self.board.call("POST", "/orchestrator/stop?owner=" + lane, "", **{"page": True, **kw})

    def running(self, lane, **kw):
        status, said = self.start(lane, **kw)
        self.assertEqual(status, 200, said)
        self.addCleanup(self.stop_quietly, lane)
        return said

    def stop_quietly(self, lane):
        self.stop(lane)

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def reply_of(self, card, seconds=40):
        return until(lambda: self.board.card(card).get("reply"), seconds)

    def prompts_seen(self):
        if not self.prompts.exists():
            return []
        return [json.loads(line)["prompt"] for line in self.prompts.read_text().splitlines()]

    def record(self):
        return json.loads((self.folder / "agents.json").read_text())["agents"]

    def entry(self, lane):
        return next((e for e in self.record() if e["lane"] == lane), None)

    # -- who may ask
    def test_the_window_starts_and_stops_an_agent_and_the_agent_is_told_what_it_is(self):
        lane = self.lane("window-start")
        with mock.patch.object(lanes, "now", lambda: FIXED + 0.7):
            status, said = self.start(lane, name="Orchestrator")
        name = lane + "-haiku-20261106_221351Z"
        self.assertEqual((status, said), (200, {"ok": True, "state": "running", "agent": "fake",
                                               "name": name, "model": "Haiku"}))
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["agent"], entry["state"], entry["model"], entry["effort"],
                          entry["mode"]), (name, "fake", "running", "Haiku", None, "auto"))
        self.assertEqual(entry["session"], "fake-session-1")
        self.assertEqual(entry["folder"], str((self.allowed / "window-start").resolve()))
        self.assertEqual(entry["started"], FIXED)
        self.assertIsNone(entry["reason"])
        told = self.prompts_seen()
        self.assertEqual(len(told), 1)
        self.assertIn('the project "window-start"', told[0])
        self.assertIn('board lane "%s"' % lane, told[0])
        self.assertIn("You never listen to the board", told[0])
        self.assertIn("Agents the operator starts", told[0])
        self.assertEqual(self.stop(lane), (200, {"ok": True, "state": "stopped"}))
        self.assertEqual(self.entry(lane)["state"], "stopped")

    def test_the_agent_key_and_other_callers_are_refused(self):
        lane = self.lane("who")
        body = json.dumps({"agent": "fake", "name": "helper", "model": "haiku"})
        route = "/orchestrator/start?owner=" + lane
        wrong_origin = {**self.board.window(), "Origin": "http://evil.example"}
        no_origin = {k: v for k, v in self.board.window().items() if k == "Cookie"}
        both = {**self.board.window(), **self.board.agent()}
        cases = (("the board's agent key", self.board.agent(), 403),
                 ("a window cookie with another site's origin", wrong_origin, 403),
                 ("a window cookie with no origin", no_origin, 403),
                 ("the key and the cookie together", both, 403),
                 ("neither", {}, 401))
        for words, headers, expected in cases:
            for path, data in ((route, body), ("/orchestrator/stop?owner=" + lane, "")):
                with self.subTest(words, path=path.split("?")[0]):
                    status, said = self.board.call("POST", path, data, headers=headers)
                    self.assertEqual(status, expected, said)
        self.assertNotIn(lane, self.lanes.running())     # nothing was started
        self.assertFalse(self.prompts_seen())

    # -- refusals
    def test_what_is_refused_is_refused_in_plain_words_and_leaves_nothing(self):
        lane = self.lane("refusals")
        outside = self.lane("refusals-outside", inside=False)
        status, said = self.start(lane, agent="rm")
        self.assertEqual(status, 400)
        self.assertEqual(said["error"], 'this operator does not know an agent called "rm"')
        status, said = self.start(outside)
        self.assertEqual(status, 400)
        self.assertIn("no agent is started in that project's folder: outside the home folder", said["error"])
        status, said = self.start(lane, model="sonnet")
        self.assertEqual(status, 400)
        self.assertRegex(said["error"], r"did not start: .*no model with 'sonnet'.*offers: haiku, opus")
        status, said = self.start("no-such-project")
        self.assertEqual((status, said), (400, {"error": "unknown project"}))
        status, said = self.board.call("POST", "/orchestrator/start?owner=" + lane, "not json", page=True)
        self.assertEqual(status, 400)
        for body in ({"agent": "fake", "name": "helper"}, {"agent": "fake", "model": "haiku", "colour": "red"},
                     {"agent": "fake", "model": 3}):
            status, said = self.board.call("POST", "/orchestrator/start?owner=" + lane, json.dumps(body), page=True)
            self.assertEqual((status, said), (400, {"error": "a start names the agent and the model"}), body)
        status, said = self.stop(lane)
        self.assertEqual((status, said), (400, {"error": "no agent is running for this project"}))
        self.assertIsNone(self.entry(lane))
        self.assertIsNone(self.entry(outside))
        self.assertEqual(self.lanes.running(), [])

    def test_a_hidden_folder_is_refused_by_the_folder_pickers_fence(self):
        # the operator is handed a folder, and checks it itself
        for folder, why in ((str(self.allowed / ".hidden"), "that folder is hidden"),
                            (str(self.allowed / "not-there"), "no folder there"),
                            (str(self.board.home), "outside the home folder"),
                            ("/", "outside the home folder")):
            with self.subTest(folder=folder):
                with self.assertRaisesRegex(lanes.Refusal, why):
                    self.lanes.start("any-lane", "fake", "helper", "haiku", folder, "A project")
        self.assertEqual(self.lanes.running(), [])

    def test_a_second_start_for_the_same_project_is_refused(self):
        lane = self.lane("twice")
        self.running(lane)
        status, said = self.start(lane)
        self.assertEqual((status, said), (400, {"error": "this project already has an agent. Stop it first."}))
        self.assertEqual(len(self.prompts_seen()), 1)

    def test_the_name_is_made_by_the_operator_and_any_name_given_is_not_used(self):
        lane = self.lane("named")
        body = json.dumps({"agent": "fake", "model": "opus"})       # no name at all
        with mock.patch.object(lanes, "now", lambda: FIXED):
            status, said = self.board.call("POST", "/orchestrator/start?owner=" + lane, body, page=True)
        self.addCleanup(self.stop_quietly, lane)
        self.assertEqual((status, said["name"], said["model"]), (200, lane + "-opus-20261106_221351Z", "Opus"))
        self.assertEqual(self.entry(lane)["name"], said["name"])
        # the longest lane fits, with the longest class
        longest = "a" * 100
        self.assertEqual(len(lanes.agent_name(longest, "x" * lanes.CLASS_MAX, FIXED)), lanes.NAME_MAX)
        self.assertRegex(lanes.agent_name("facilitator", "opus", FIXED), r"^facilitator-opus-\d{8}_\d{6}Z$")
        self.assertIsNone(self.lanes._unusable({"lane": longest, "agent": "fake", "name": lanes.agent_name(
            longest, "x" * lanes.CLASS_MAX, FIXED), "model": "Opus", "folder": "/tmp", "session": "s"}))

    def test_a_models_class_comes_from_its_name_its_id_or_its_description(self):
        self.assertEqual(lanes.model_class({"value": "opus", "name": "Opus 5.5"}), "opus")
        self.assertEqual(lanes.model_class({"value": "default", "name": "Default (recommended)",
                                            "description": "Opus 5.5 for complex work"}), "opus")
        self.assertEqual(lanes.model_class({"value": "claude-sonnet-5-5", "name": "Custom"}), "sonnet")
        self.assertEqual(lanes.model_class({"value": "gpt-5.5-astra", "name": "Astra"}), "astra")
        self.assertEqual(lanes.model_class({"value": "Some Model/9 with a very long id", "name": "Mine"}),
                         "somemodel9withav")
        self.assertEqual(lanes.model_class({}), "agent")

    # -- the cards
    def test_cards_are_answered_in_order_credited_to_the_models_class(self):
        lane = self.lane("order")
        self.running(lane, name="helper")
        # the listen call names the agent by its model's class, which the board shows for the lane
        self.assertTrue(until(lambda: self.board.state()["agents"][lane]["name"] == "haiku", 10))
        first = self.say(lane, "First", "words of the first card")
        second = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(first), "ECHO: words of the first card")
        self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        self.assertEqual(self.board.card(first)["agent"], "haiku")
        self.assertEqual(self.board.card(second)["agent"], "haiku")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        cards_seen = [p for p in self.prompts_seen() if p.startswith("Card ")]
        self.assertEqual([p.split(":")[0] for p in cards_seen], ["Card " + first, "Card " + second])
        self.assertEqual(self.entry(lane)["cards"], [first, second])
        self.assertEqual(self.entry(lane)["usage"], {"used": 1234, "size": 200000})

    def test_a_card_the_agent_answered_itself_is_not_answered_twice(self):
        lane = self.lane("itself")
        self.use_env(FAKE_ACP_POST_REPLY="1", FAKE_ACP_BOARD=self.board.base, FAKE_ACP_KEY_FILE=str(self.board.key_file))
        self.running(lane)
        card = self.say(lane, "Answer yourself", "please answer this one")
        self.assertEqual(self.reply_of(card), "Posted by the agent itself.")
        # the turn ends after the agent's own reply; the operator has checked the card by then
        self.assertTrue(until(lambda: len(self.prompts_seen()) == 2, 10))
        time.sleep(1.5)
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(status, 200)
        rows = [m["text"] for m in thread["messages"] if m["kind"] == "agent"]
        self.assertEqual(rows, ["Posted by the agent itself."])
        self.assertEqual(self.board.card(card)["reply"], "Posted by the agent itself.")
        self.assertFalse(self.board.holds_claim(lane))

    def test_a_refused_request_for_an_ok_puts_one_plain_line_on_the_card(self):
        lane = self.lane("refused-ok")
        self.use_env(FAKE_ACP_PERMISSION="both")
        self.running(lane)
        card = self.say(lane, "Needs an OK", "run something please")
        reply = self.reply_of(card)
        self.assertEqual(reply, "ECHO: run something please\n\nFacilitator refused a request from the agent: Run a command. "
                                "Asking you for an OK on a card is not built yet, so every request that needs one is turned down.")

    def test_refused_requests_are_worded_once_and_listed(self):
        class Turn:
            def __init__(self, *titles):
                self.refused = list(titles)

        def many(n):
            return Turn(*["Step %d" % i for i in range(1, n + 1)])

        reason = "because asking you for an OK on a card is not built yet:"
        self.assertEqual(cards.refusal_lines([Turn()]), "")
        self.assertEqual(cards.refusal_lines([]), "")
        self.assertEqual(cards.refusal_lines([Turn("Run a command")]),
                         "Facilitator refused a request from the agent: Run a command. Asking you for an OK on a card "
                         "is not built yet, so every request that needs one is turned down.")
        self.assertEqual(cards.refusal_lines([Turn("")]),
                         "Facilitator refused a request from the agent: no title was given. Asking you for an OK on a "
                         "card is not built yet, so every request that needs one is turned down.")
        self.assertEqual(cards.refusal_lines([many(2)]),
                         "Facilitator refused 2 requests from the agent, %s\n\n- Step 1\n- Step 2" % reason)
        # a missing title is listed as such, and the requests of several turns are counted together
        self.assertEqual(cards.refusal_lines([Turn("Run a command"), Turn(None)]),
                         "Facilitator refused 2 requests from the agent, %s\n\n- Run a command\n- no title was given"
                         % reason)
        self.assertEqual(cards.refusal_lines([many(5)]),
                         "Facilitator refused 5 requests from the agent, %s\n\n%s"
                         % (reason, "\n".join("- Step %d" % i for i in range(1, 6))))
        seven = cards.refusal_lines([many(7)])
        self.assertEqual(seven, "Facilitator refused 7 requests from the agent, %s\n\n%s\n- and 2 more"
                         % (reason, "\n".join("- Step %d" % i for i in range(1, 6))))
        self.assertNotIn("Step 6", seven)
        self.assertNotIn("the same way", seven)
        six = cards.refusal_lines([many(6)])
        self.assertTrue(six.endswith("- Step 5\n- and 1 more"))

    def test_a_turn_held_for_a_worker_does_not_stop_the_next_card(self):
        lane = self.lane("held")
        self.use_env(FAKE_ACP_HOLD="1", FAKE_ACP_BOARD=self.board.base, FAKE_ACP_KEY_FILE=str(self.board.key_file))
        self.running(lane)
        first = self.say(lane, "Long job", "please start a worker for me")
        # the agent posts its dispatched note itself and keeps its turn open
        self.assertEqual(self.reply_of(first), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        second = self.say(lane, "Short one", "a plain question")
        # the next card is handed over while the first turn is still open, which the agent ends first
        self.assertEqual(self.reply_of(second), "ECHO: a plain question")
        # the worker's late result arrives with no card's turn open: it is posted nowhere
        self.assertTrue(until(lambda: (self.entry(lane)["usage"] or {}).get("used") == 2345, 10))
        time.sleep(1)
        self.assertEqual(self.board.card(first)["reply"], "Dispatched. The worker is running.")
        self.assertEqual(self.board.card(second)["reply"], "ECHO: a plain question")
        status, thread = self.board.call("GET", "/thread?box=" + first + "&n=50", page=True)
        self.assertEqual([m["text"] for m in thread["messages"] if m["kind"] == "agent"],
                         ["Dispatched. The worker is running."])

    def test_a_card_handed_over_again_is_answered_by_the_newer_turn_alone(self):
        lane = self.lane("again")
        self.use_env(FAKE_ACP_HOLD="1", FAKE_ACP_BOARD=self.board.base, FAKE_ACP_KEY_FILE=str(self.board.key_file))
        self.running(lane)
        card = self.say(lane, "Long job", "please start a worker for me")
        self.assertEqual(self.reply_of(card), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        # the person writes again on the same card while its turn is still held: the
        # card is handed over anew, and that prompt ends the held turn
        self.board.say(card, "and how is it going")
        self.assertTrue(until(lambda: self.board.card(card).get("reply") == "ECHO: and how is it going", 20))
        self.assertTrue(until(lambda: (self.entry(lane)["usage"] or {}).get("used") == 2345, 10))
        time.sleep(1.5)
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(status, 200)
        self.assertEqual([m["text"] for m in thread["messages"] if m["kind"] == "agent"],
                         ["Dispatched. The worker is running.", "ECHO: and how is it going"])
        self.assertEqual(self.entry(lane)["cards"], [card, card])
        self.assertFalse(self.board.holds_claim(lane))

    # -- a line in place of a reply
    def test_a_turn_that_stops_early_or_writes_nothing_puts_one_line_on_the_card(self):
        lane = self.lane("lines")
        self.use_env(FAKE_ACP_STOP="max_tokens")
        self.running(lane)
        stopped = self.say(lane, "Long answer", "please stop early")
        self.assertEqual(self.reply_of(stopped), "The agent stopped before it finished: it reached the most it can "
                                                 "write in one answer. Write on this card again to have it carry on.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        silent = self.say(lane, "Quiet", "please say nothing")
        self.assertEqual(self.reply_of(silent), cards.NO_MESSAGE_LINE)
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        # and the lane goes on
        card = self.say(lane, "Next", "a plain question")
        self.assertEqual(self.reply_of(card), "ECHO: a plain question")

    def test_a_reply_the_board_keeps_turning_down_gives_way_to_one_line(self):
        lane = self.lane("turned-down")
        self.board.new_card(lane, "Quarterly budget review")
        self.use_env(FAKE_ACP_REPLY="See [[Quarterly budget reviw]] for this.")
        self.running(lane)
        card = self.say(lane, "Asks about the budget", "where is it")
        self.assertEqual(self.reply_of(card), cards.REFUSED_LINE)
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        asked = [p for p in self.prompts_seen() if p.startswith("The board refused your reply:")]
        self.assertEqual(len(asked), cards.MORE_ROUNDS)

    def test_an_agent_not_in_auto_mode_says_so_on_its_first_reply_only(self):
        lane = self.lane("manual")
        self.use_env(FAKE_ACP_MODES="accept-edits")
        self.running(lane)
        self.assertEqual(self.entry(lane)["mode"], "default")
        first = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(first), "ECHO: words of the first card\n\n" + cards.MANUAL_LINE)
        second = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        self.assertNotIn("Auto mode unavailable", self.board.card(first)["reply"])
        self.assertIn("the agent is in acceptEdits mode, not auto, so it is put in default mode (lane %s)" % lane,
                      self.notes)

    # -- the end
    def test_stop_ends_the_program_and_the_listening(self):
        lane = self.lane("stopping")
        log = self.root / "child.log"
        self.use_env(FAKE_ACP_CHILD="1", FAKE_ACP_LOG=str(log))
        self.running(lane)
        child = until(lambda: next((json.loads(l)["child"] for l in log.read_text().splitlines()
                                    if "child" in l), None) if log.exists() else None, 10)
        self.assertTrue(child)
        pgid = self.lanes._running[lane].client.pgid
        os.killpg(pgid, 0)
        self.assertEqual(self.stop(lane), (200, {"ok": True, "state": "stopped"}))
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        self.assertTrue(until(lambda: _gone(child), 5))
        self.assertEqual(self.entry(lane)["state"], "stopped")
        self.assertEqual(self.stop(lane)[0], 400)
        # nothing listens for the lane now: a new card waits
        card = self.say(lane, "Nobody home", "anyone there")
        time.sleep(5)
        self.assertFalse(self.board.card(card).get("reply"))
        self.assertFalse(self.board.holds_claim(lane))
        # and it can be started again
        self.running(lane)
        self.assertEqual(self.reply_of(card), "ECHO: anyone there")

    def test_the_operator_ending_ends_the_agents_and_leaves_the_record_saying_it_ran(self):
        lane = "ending-lane"
        folder = self.allowed / "ending"
        folder.mkdir()
        (self.root / "other-record").mkdir()
        other = lanes.Lanes(self.root / "other-record", self.board.base, self.board.key_file, table=self.table,
                            home=str(self.allowed))
        log = self.root / "ending.log"
        self.use_env(FAKE_ACP_CHILD="1", FAKE_ACP_LOG=str(log))
        other.start(lane, "fake", "helper", "haiku", str(folder), "Ending")
        mine = other._running[lane]
        child = until(lambda: next((json.loads(l)["child"] for l in log.read_text().splitlines() if "child" in l), None), 10)
        os.killpg(mine.client.pgid, 0)
        other.close_all()
        with self.assertRaises(ProcessLookupError):
            os.killpg(mine.client.pgid, 0)
        self.assertTrue(until(lambda: _gone(child), 5))
        kept = json.loads((self.root / "other-record" / "agents.json").read_text())["agents"]
        self.assertEqual([(e["lane"], e["state"]) for e in kept], [(lane, "running")])

    def test_a_sigterm_to_the_operator_process_ends_the_agents_it_started(self):
        folder = self.root / "op2"
        folder.mkdir(mode=0o700)
        (folder / "mac.json").write_text(json.dumps({"board": self.board.base, "key": str(self.board.key_file)}))
        project = self.allowed / "sigterm"
        project.mkdir()
        log = self.root / "sigterm.log"
        script = LAUNCH % {"agent": str(HERE.parent / "agent_operator"), "folder": str(folder), "fake": FAKE,
                           "env": {"FAKE_ACP_CHILD": "1", "FAKE_ACP_LOG": str(log)}, "home": str(self.allowed),
                           "project": str(project)}
        proc = subprocess.Popen([sys.executable, "-B", "-c", script], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.addCleanup(proc.kill)
        self.addCleanup(proc.stdout.close)
        self.addCleanup(proc.stderr.close)
        self.assertEqual(proc.stdout.readline().decode().strip(), "started", proc.stderr.read1(2000) if proc.poll() else "")
        child = until(lambda: next((json.loads(l)["child"] for l in log.read_text().splitlines() if "child" in l), None), 10)
        self.assertTrue(child)
        self.assertTrue(until(lambda: (folder / "operator.lock").exists(), 10))
        time.sleep(1)      # it is polling the board now
        proc.send_signal(signal.SIGTERM)
        self.assertEqual(proc.wait(timeout=20), 0)
        self.assertTrue(until(lambda: _gone(child), 5), "the agent's program was left running")
        kept = json.loads((folder / "agents.json").read_text())["agents"]
        self.assertEqual([(e["lane"], e["state"]) for e in kept], [("sigterm-lane", "running")])

    # -- the record
    def test_the_record_is_for_this_account_and_holds_no_key_and_no_message_text(self):
        lane = self.lane("private")
        self.running(lane)
        card = self.say(lane, "A private title", "words nobody should find in the record")
        self.reply_of(card)
        self.assertTrue(until(lambda: self.entry(lane)["cards"] == [card], 10))
        path = self.folder / "agents.json"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        raw = path.read_text()
        for secret in (self.board.key(), self.board.value, "words nobody should find", "A private title",
                       "ECHO"):
            self.assertNotIn(secret, raw)
        entry = self.entry(lane)
        self.assertEqual(sorted(entry), ["agent", "cards", "effort", "folder", "lane", "mode", "model", "name",
                                        "program_folder", "reason", "session", "started", "state", "usage",
                                        "working"])
        self.assertIsNone(entry["program_folder"])      # the fake agent is not an installed package
        log = (self.folder / "operator.log").read_text()
        self.assertNotIn(self.board.key(), log)
        self.assertNotIn(self.board.base, log)


class Turn:
    def __init__(self, text, stop="end_turn"):
        self.stop_reason, self.text, self.refused = stop, text, []

    def last_message(self):
        return self.text


class Scripted:
    """A board answering finish_card from a script: the card the lane holds, what
    each /fresh hands over, and whether a reply is taken."""

    def __init__(self, held="m1", fresh=(), take=True, down=0):
        self.held, self.fresh, self.take, self.down = held, list(fresh), take, down
        self.asked, self.posted = [], []

    def call(self, method, route, query=None, body=None, timeout=30):
        self.asked.append(route)
        if self.down:
            self.down -= 1
            raise cards.BoardError("the board did not answer %s" % route)
        if route == "/state":
            return 200, {"busy": {"lane": self.held}, "boxes": []}
        if route == "/fresh":
            return 200, {"box": self.held, "messages": self.fresh.pop(0) if self.fresh else []}
        if route == "/reply":
            if not self.take:
                return 400, {"error": "small card reply over 100 words: 140 words"}
            self.posted.append(body.decode())
            self.held = None
            return 200, {"ok": True}
        raise AssertionError(route)


class Claimed:
    """A board on which the lane holds m1 under the claim with the receipt t1,
    answering finish_card and a later post. A reply naming a claim lands only
    while the lane holds the card under it, as on the board. down: replies that
    find no board, before one lands. drop: the first reply lands, then new words
    put the card back with the lane under a newer claim (t2), and the reply's
    answer is lost. seen is called at each call."""

    def __init__(self, down=0, drop=False, seen=None):
        self.held, self.receipt = "m1", "t1"
        self.down, self.drop, self.seen = down, drop, seen
        self.asked, self.posted = [], []

    def call(self, method, route, query=None, body=None, timeout=30):
        query = query or {}
        self.asked.append((route, query.get("claim")))
        if self.seen is not None:
            self.seen()
        if route == "/fresh":
            return 200, {"box": self.held, "messages": []}
        if route == "/state":
            return 200, {"busy": {"lane": self.held}, "boxes": []}
        if route != "/reply":
            raise AssertionError(route)
        if self.down:
            self.down -= 1
            raise cards.BoardError("the board did not answer /reply")
        claim = query.get("claim")
        if claim and (self.held != query["box"] or self.receipt != claim):
            return 409, {"error": "the claim this reply was written for is no longer held", "held": False}
        self.posted.append(body.decode())
        self.held = None
        if self.drop:
            self.drop = False
            self.held, self.receipt = "m1", "t2"
            raise cards.BoardError("the board did not answer /reply")
        return 200, {"ok": True}


class Lines(unittest.TestCase):
    """cards.finish_card's outcomes against a scripted board."""

    def finish(self, board, turns, newest=None, notice=None):
        given = iter(turns)
        return cards.finish_card(board, "lane", {"box": "m1", "title": "A card"}, lambda: next(given),
                                 lambda text: next(given), newest, notice)

    def test_a_turn_stopped_early_puts_its_line_on_a_card_the_lane_still_holds_read_off_the_state(self):
        board = Scripted()
        done = self.finish(board, [Turn("half an answer", "max_turn_requests")])
        self.assertEqual(board.posted, ["The agent stopped before it finished: it reached the most steps it can take "
                                        "in one turn. Write on this card again to have it carry on."])
        self.assertEqual(board.asked, ["/state", "/reply"])      # no /fresh, which would hand words over
        self.assertEqual((done["reply"], done["why"]), (board.posted[0], "the turn stopped with 'max_turn_requests', "
                                                                          "not at its end"))
        self.assertEqual(cards.stopped_line("something_new"), "The agent stopped before it finished: its turn ended "
                         "with \"something_new\". Write on this card again to have it carry on.")

    def test_nothing_is_posted_for_a_card_answered_or_handed_over_again(self):
        board = Scripted(held=None)
        done = self.finish(board, [Turn("", "refusal")])
        self.assertEqual((board.posted, done["reply"]), ([], None))
        board = Scripted()
        done = self.finish(board, [Turn("an answer"), Turn("", "cancelled")], newest=lambda: False)
        self.assertEqual((board.asked, done["reply"]), ([], None))

    def test_after_five_rounds_of_new_words_the_reply_is_posted_with_no_check_for_more(self):
        board = Scripted(fresh=[["more"]] * 10)
        turns = [Turn("answer %d" % i) for i in range(cards.MORE_ROUNDS + 1)]
        done = self.finish(board, turns)
        self.assertEqual(board.asked, ["/fresh"] * cards.MORE_ROUNDS + ["/state", "/reply"])
        self.assertEqual(board.posted, ["answer %d" % cards.MORE_ROUNDS])
        self.assertEqual((done["reply"], done["why"]), (board.posted[0], None))

    def test_a_reply_turned_down_round_after_round_gives_way_to_the_line(self):
        board = Scripted(take=False)
        turns = [Turn("a long answer")] * (cards.MORE_ROUNDS + 1)
        with self.assertRaises(cards.Refused):      # and the line too, here: the lane's operator tries it later
            self.finish(board, turns)
        self.assertEqual(board.asked.count("/reply"), cards.MORE_ROUNDS + 2)

    def test_the_notice_rides_on_the_first_reply_posted_only(self):
        notice = cards.Notice(cards.MANUAL_LINE)
        board = Scripted()
        self.assertEqual(self.finish(board, [Turn("", "max_tokens")], notice=notice)["reply"],
                         cards.stopped_line("max_tokens"))
        self.assertEqual(notice.line(), cards.MANUAL_LINE)       # a line in place of a reply does not carry it
        board = Scripted()
        self.finish(board, [Turn("the answer")], notice=notice)
        self.assertEqual(board.posted, ["the answer\n\n" + cards.MANUAL_LINE])
        board = Scripted()
        self.finish(board, [Turn("the next answer")], notice=notice)
        self.assertEqual(board.posted, ["the next answer"])

    def test_a_reply_the_board_could_not_be_reached_for_is_posted_once_it_answers(self):
        class Owner:
            base, key_file, seal_file = "http://127.0.0.1:9", "/nowhere", None
            record = None

            def note(self, words):
                pass

        mine = lanes.Orchestrator(Owner(), "lane", "fake", "lane-haiku-20261106_221351Z", "haiku", "/tmp", "Lane")
        for down, turn, posted in ((2, Turn("the answer"), ["the answer"]),
                                   (1, Turn("", "max_tokens"), [cards.stopped_line("max_tokens")])):
            with self.subTest(posted[0]):
                board = Scripted(down=down)
                mine.api = board
                with mock.patch.object(lanes, "BACKOFF", (0.01,)):
                    mine._post_later({"box": "m1"}, 7, [turn])
                self.assertEqual(board.posted, posted)
                self.assertEqual(board.asked, ["/state"] * (down + 1) + ["/reply"])
        # handed over again meanwhile: nothing is posted
        board = Scripted()
        mine.api = board
        mine._handed["m1"] = 8
        mine._post_later({"box": "m1"}, 7, [Turn("the answer")])
        self.assertEqual(board.asked, [])

    def orchestrator(self):
        """An orchestrator with a record of its own, in a folder of its own, whose
        agent ends each turn with "the answer"."""
        folder = Path(tempfile.mkdtemp(prefix="operator-later-", dir="/tmp"))
        self.addCleanup(shutil.rmtree, str(folder), True)

        class Owner:
            base, key_file, seal_file = "http://127.0.0.1:9", "/nowhere", None

            def __init__(self):
                self.notes, self.record = [], lanes.Record(folder)

            def note(self, words):
                self.notes.append(words)

        class Ended:
            def wait(self):
                return Turn("the answer")

        class Client:
            def start_prompt(self, text):
                return Ended()

        owner = Owner()
        owner.record.put({"name": "lane-haiku-20261106_221351Z", "agent": "fake", "lane": "lane", "cards": [],
                          "working": [], "state": "running"})
        mine = lanes.Orchestrator(owner, "lane", "fake", "lane-haiku-20261106_221351Z", "haiku", "/tmp", "Lane")
        mine.client = Client()
        return mine

    def hand(self, mine, board):
        """mine hands m1, claimed with the receipt t1, to its agent and finishes
        the card against board."""
        mine.api = board
        with mock.patch.object(lanes, "BACKOFF", (0.01,)):
            mine._hand_over({"box": "m1", "title": "A card", "messages": ["the question"], "ack": "t1"})
            for thread in mine._threads:
                thread.join(20)

    def test_a_later_post_keeps_the_turn_open_and_its_claim_named_until_it_is_done(self):
        mine = self.orchestrator()
        folder = mine.owner.record.path.parent
        seen = []
        board = Claimed(down=3, seen=lambda: seen.append((lanes.mid_turn(folder), mine._kept)))
        self.hand(mine, board)
        self.assertEqual(board.posted, ["the answer"])
        # finish_card's reply and the later post's first two found no board; the third named the claim
        self.assertEqual(board.asked, [("/fresh", None), ("/reply", None), ("/reply", "t1"), ("/reply", "t1"),
                                       ("/reply", "t1")])
        # while the reply waited for the board, the record said the turn was open, so an operator of a later
        # version would not have replaced this one, and the listen calls named the claim
        self.assertEqual(seen, [(["lane"], (1, "t1"))] * 5)
        self.assertEqual(lanes.mid_turn(folder), [])
        self.assertIsNone(mine._kept)
        self.assertIn("posted on a card once the board answered again", mine.owner.notes)

    def test_a_reply_whose_answer_was_lost_is_not_posted_again_on_a_newer_claim(self):
        mine = self.orchestrator()
        board = Claimed(drop=True)
        self.hand(mine, board)
        # the reply landed, its answer was lost, and new words put the card back with the lane under a
        # newer claim before the later post: the board turned the post naming the old claim down
        self.assertEqual(board.posted, ["the answer"])
        self.assertEqual(board.asked, [("/fresh", None), ("/reply", None), ("/reply", "t1")])
        self.assertEqual((board.held, board.receipt), ("m1", "t2"))
        self.assertNotIn("posted on a card once the board answered again", mine.owner.notes)
        self.assertEqual(lanes.mid_turn(mine.owner.record.path.parent), [])
        self.assertIsNone(mine._kept)
        # a line put in place of a reply is not posted on a newer claim either
        board = Claimed()
        board.receipt = "t2"
        self.assertFalse(cards.let_go(board, "lane", "m1", cards.NO_MESSAGE_LINE, "t1"))
        self.assertEqual(board.posted, [])

    def test_the_listen_call_names_the_receipt_of_the_claim_kept(self):
        class Listened:
            def __init__(self):
                self.query = None

            def call(self, method, route, query=None, body=None, timeout=30):
                self.query = query
                return 200, {"idle": True}

        board = Listened()
        self.assertIsNone(cards.take_card(board, "lane", "opus", 5))
        self.assertEqual(board.query, {"owner": "lane", "timeout": 5, "agent": "opus"})
        self.assertIsNone(cards.take_card(board, "lane", "opus", 5, keep="t1"))
        self.assertEqual(board.query, {"owner": "lane", "timeout": 5, "agent": "opus", "keep": "t1"})


LAUNCH = """
import signal, sys
from pathlib import Path
sys.path.insert(0, %(agent)r)
import agent_operator, lanes
folder = Path(%(folder)r)
agent_operator.FOLDER = folder
rec = agent_operator.record()
table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [%(fake)r], "env": %(env)r}}
mine = lanes.Lanes(folder, rec["board"], rec["key"], table=table, home=%(home)r)
mine.start("sigterm-lane", "fake", "helper", "haiku", %(project)r, "Sigterm")
print("started", flush=True)
signal.signal(signal.SIGTERM, agent_operator.terminated)
try:
    agent_operator.run(rec, mine)
except KeyboardInterrupt:
    pass
"""


def _gone(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


if __name__ == "__main__":
    unittest.main()
