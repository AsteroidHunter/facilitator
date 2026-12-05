"""A card the board named itself (a whimsical name such as "Glowworm Court Jester",
which a card gets when naming is walked away from) says so on the first line of the
message that hands it to an agent, so the agent gives it a real title in the same
turn it answers (RUNBOOK.md, Agents the operator starts and Titles).

  board     /wait and /fresh say named_by_board while the card's title is one of
            the board's own made-up names, and stop the moment anyone renames it
  line      the first line reads "Card ID, named by the board: TITLE" for such a
            card, with no parentheses, and "Card ID: TITLE" for every other; the
            line under it tells the agent to name the card in about four words,
            from the person's words, and no other card carries that line
  words     the operator's first message to every agent (INTRO) says what a
            title is, and the runbook says the same where agents are sent (line
            19 and Titles); words only, nothing checks the title an agent sets
  reread    every message built on that line (the card again, folded, held, with
            the line of time under it) still opens with the card's id and title,
            the fixture agent that parses the line finds the id, and a card
            handed over again after a restart (cut_off_cards) keeps the mark
  version   the operator's version is above the one before the mark

The board is a scratch copy on a free pair of ports in a /tmp folder, never 8877.

    python3 -B -m unittest tests/test_named_by_board.py -v
"""

import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "fixtures"))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agent_operator  # noqa: E402
import cards  # noqa: E402
import fake_acp_agent  # noqa: E402
import lanes  # noqa: E402
from scratch_board import ScratchBoard, untimed  # noqa: E402

MADE_UP = "Glowworm Court Jester"
FIRST = "Card m1995, named by the board: " + MADE_UP
NAME_IT = "Name it in about four words, from the person's words."
RUNBOOK = (HERE.parent / "RUNBOOK.md").read_text(encoding="utf-8")
CARD_LINE = re.compile(r"Card (\S+?)(?:, named by the board)?: (.*)")
WORDS = {"messages": ["hello"], "message_via": [None], "message_by": [None], "message_agent": [None]}


def claim(**more):
    return {"box": "m1995", "title": MADE_UP, **WORDS, **more}


class Board(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="named-by-board-", dir="/tmp")).resolve()
        cls.board = ScratchBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            folder = cls.board.home / "allowed"
            folder.mkdir()
            cls.lane = cls.board.add_project("demo", folder)
        except BaseException:
            cls.board.stop()
            shutil.rmtree(cls.root, True)
            raise

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, True)

    def made_up(self, words="hello"):
        """A card whose naming was walked away from (an empty /create, then an
        empty /title, as the page does), with words waiting on it."""
        status, made = self.board.call("POST", "/create?project=" + self.lane, "", page=True)
        self.assertEqual(status, 200, made)
        card = made["id"]
        status, named = self.board.call("POST", "/title?box=" + card, "", page=True)
        self.assertEqual(status, 200, named)
        self.board.say(card, words)
        return card, named["title"]

    def claimed(self, card):
        # the board holds a message a moment for the reader's typing, so the wait is a few seconds
        status, got = self.board.call("GET", "/wait?project=%s&timeout=15" % self.lane)
        self.assertEqual((status, got.get("box")), (200, card), got)
        return got

    def answer(self, card):
        # the lane holds one claim, so each card is answered before the next is claimed
        status, reply = self.board.call("POST", "/reply?box=" + card, "done")
        self.assertEqual(status, 200, reply)

    def test_a_claim_on_a_card_the_board_named_says_so_and_one_on_a_real_title_does_not(self):
        card, name = self.made_up()
        got = self.claimed(card)
        self.assertEqual((got["title"], got["named_by_board"]), (name, True))
        self.assertTrue(cards.prompt_text(got).startswith("Card %s, named by the board: %s\n%s\n" % (card, name, NAME_IT)))
        self.answer(card)
        # a real title carries no mark, however it came
        real = self.board.new_card(self.lane, "A real title")
        self.board.say(real, "hello")
        got = self.claimed(real)
        self.assertNotIn("named_by_board", got)
        self.assertTrue(cards.prompt_text(got).startswith("Card %s: A real title\n" % real))
        self.assertNotIn(NAME_IT, cards.prompt_text(got))
        self.answer(real)

    def test_mid_work_words_carry_the_mark_until_the_card_is_renamed(self):
        card, name = self.made_up()
        self.claimed(card)
        status, fresh = self.board.call("GET", "/fresh?project=" + self.lane)
        self.assertEqual((status, fresh["box"], fresh["named_by_board"]), (200, card, True))
        # the agent names the card in the turn: nothing marks it from then on
        status, set_to = self.board.call("POST", "/title?box=" + card, "Short real title")
        self.assertEqual((status, set_to["title"]), (200, "Short real title"))
        status, fresh = self.board.call("GET", "/fresh?project=" + self.lane)
        self.assertEqual((status, fresh["box"]), (200, card))
        self.assertNotIn("named_by_board", fresh)
        self.answer(card)
        # a person renaming it, and the next claim after that, read the same way
        self.board.say(card, "one more thing")
        got = self.claimed(card)
        self.assertEqual(got["title"], "Short real title")
        self.assertNotIn("named_by_board", got)
        self.answer(card)

    def test_the_card_the_fixture_agent_reads_from_the_line_is_the_card_the_board_named(self):
        card, name = self.made_up()
        got = self.claimed(card)
        self.assertEqual(fake_acp_agent.card_of(untimed(cards.prompt_text(got))), card)
        self.answer(card)
        self.assertEqual(self.board.card(card)["title"], name)


class Line(unittest.TestCase):
    def test_a_name_the_board_made_up_is_marked_in_words_with_no_parentheses(self):
        text = cards.prompt_text(claim(named_by_board=True))
        self.assertEqual(text, FIRST + "\n" + NAME_IT + "\n\nMessage from the person:\nhello")
        self.assertNotIn("(", text.split("\n")[0])

    def test_every_other_card_reads_as_it_always_did(self):
        plain = "Card m1995: " + MADE_UP + "\n\nMessage from the person:\nhello"
        for mark in (None, False, "", 0, "true", 1, [True]):
            self.assertEqual(cards.prompt_text(claim(named_by_board=mark)), plain, mark)
            self.assertNotIn(NAME_IT, cards.prompt_text(claim(named_by_board=mark)))
        self.assertEqual(cards.prompt_text(claim()), plain)
        self.assertEqual(cards.prompt_text(claim(title="A real title")),
                         "Card m1995: A real title\n\nMessage from the person:\nhello")
        self.assertEqual(cards.prompt_text(claim(title=None)),
                         "Card m1995: (no title)\n\nMessage from the person:\nhello")

    def test_the_line_of_time_stays_under_the_marked_line(self):
        text = cards.prompt_text(claim(named_by_board=True, replies_since=1, last_reply_ts=100.0), now=3700.0)
        first, rule, facts, blank, rest = text.split("\n", 4)
        self.assertEqual((first, rule, blank), (FIRST, NAME_IT, ""))
        self.assertTrue(facts.startswith("The last reply on this card was posted 1 hour ago"), facts)
        self.assertTrue(rest.startswith("Message from the person"), rest)
        # and the test's own reading of that line takes the marked one whole
        self.assertEqual(untimed(text).split("\n")[0], FIRST)

    def test_each_message_built_on_the_card_keeps_the_marked_line_first_and_the_card_readable(self):
        made = claim(named_by_board=True)
        base = cards.prompt_text(made)
        for text in (cards.again_text(made), cards.crash_text(made, "it stopped"), cards.ended_text(made),
                     cards.folded_text(base, "m1995"), cards.result_held_text(base)):
            self.assertTrue(text.startswith(FIRST + "\n" + NAME_IT + "\n"), text)
            # the id and the title as a reader of the line finds them
            found = CARD_LINE.fullmatch(text.split("\n")[0])
            self.assertEqual((found.group(1), found.group(2)), ("m1995", MADE_UP), text)
            self.assertEqual(fake_acp_agent.card_of(text), "m1995")
        # words that come later never held the title, so they read as before
        later = cards.more_text("m1995", WORDS)
        self.assertTrue(later.startswith("More came on card m1995:\n\n"))
        self.assertIsNone(fake_acp_agent.card_of(later))

    def test_the_fixture_agent_finds_the_id_on_either_form_of_the_line(self):
        for text in ("Card m7: A job\n\nwords", "Card m7, named by the board: Mossbank Sprite Parade\n\nwords",
                     "Card m7: Windows: a title with a colon\n\nwords"):
            self.assertEqual(fake_acp_agent.card_of(text), "m7", text)

    def test_the_first_message_to_every_agent_says_what_a_title_is(self):
        # INTRO is the one first message, for every lane and every harness (Claude Code, Codex and later ones
        # are handed the same text), so the rule is there once, in the operator's own words
        said = ("A card's title is its name, not a summary: about four words, in the person's own words where "
                "they have them, with no cause or claim. This counts for a card you make with /create, whose "
                "body's first line is its title. The runbook's Titles section has examples.")
        for lane in ("facilitator", "garden", "notes"):
            text = lanes.intro_text(lane, lane, "claude-opus-5-5-xhigh-irn-01-6", "irn-01")
            self.assertEqual(text.count(said), 1, lane)
            self.assertTrue(text.startswith("You are the Facilitator orchestrator"), lane)

    def test_the_runbook_says_about_four_words_where_agents_are_sent_and_in_titles(self):
        line = next(l for l in RUNBOOK.splitlines() if "named by the board: TITLE" in l)
        self.assertIn("you then set a title of about four words in the same turn you answer (see Titles)", line)
        self.assertIn("a line under it telling you to name the card in about four words from the person's words", line)
        self.assertNotIn("short accurate title", RUNBOOK)
        # a card handed over after a held result names that line among the first lines the note goes under
        self.assertIn("under the card's first lines (its title line, then the line telling you to name the card when "
                      "the board named it, and the facts line)", RUNBOOK)
        titles = RUNBOOK.split("## Titles", 1)[1].split("\n## ", 1)[0]
        self.assertIn("Fit one line, about four words. The ticket list shows each title on one line and cuts a "
                      "longer one with an ellipsis.", titles)
        self.assertNotIn("60 characters", titles)
        self.assertNotIn("Past two lines", titles)

    def test_the_operator_version_is_above_the_one_before_the_mark(self):
        self.assertGreater(int(agent_operator.VERSION), 48)


class Again(unittest.TestCase):
    """A card handed over again after a restart (cut_off_cards) keeps the mark the board gave it."""

    class Scripted:
        def __init__(self, title, named):
            self.title, self.named = title, named

        def call(self, method, route, query=None, body=None, timeout=30):
            if route == "/fresh":
                return 200, {"box": "m1995", **({"named_by_board": True} if self.named else {}),
                             "messages": [], "ack": "receipt-1"}
            return 200, {"boxes": [{"id": "m1995", "title": self.title, "pendingTexts": ["still here"],
                                    "pendingBy": [None]}]}

    def test_a_card_the_board_named_is_handed_again_with_the_marked_line(self):
        made, told = cards.cut_off_cards(self.Scripted(MADE_UP, True), "lane", ["m1995"])
        self.assertEqual((made["box"], made["title"], made["named_by_board"], told), ("m1995", MADE_UP, True, []))
        self.assertTrue(cards.again_text(made).startswith(FIRST + "\n" + NAME_IT + "\n"), cards.again_text(made))

    def test_a_card_named_since_is_handed_again_with_the_plain_line(self):
        made, told = cards.cut_off_cards(self.Scripted("Short real title", False), "lane", ["m1995"])
        self.assertNotIn("named_by_board", made)
        self.assertTrue(cards.again_text(made).startswith("Card m1995: Short real title\n"), cards.again_text(made))


if __name__ == "__main__":
    unittest.main()
