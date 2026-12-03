"""The project's lessons file (lessons.md in its handoffs folder): the person's complaints about how the agent works,
understood with their intent, which the agent keeps up to date each time. The operator gives its text and word count
in the first message of every new conversation and in each handoff request (threshold, switch, separate agent),
and the handoff instructions and the runbook say what a lesson is and that the agent keeps the file up to date."""
import os
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_operator_handoff import MomentCase, SEPARATE_ARGS  # noqa: E402
import lanes  # noqa: E402

cards = lanes.cards
INSTRUCTIONS = "/s/handoff-instructions.md"
TEXT = "- Reply in under 100 words: the person wants an answer read at a glance, not a report.\n- Ask before building."
FILE = ("/h/lessons.md", TEXT, len(TEXT.split()))


def between(text, first, last):
    """The part of text after first and before last."""
    return text.split(first, 1)[1].split(last, 1)[0]


class RequestTexts(unittest.TestCase):
    """Each handoff request gives the file's text and count after the line naming the doc and before the rules for it."""

    def check(self, text, path="/h/doc.md"):
        run, file_rules = "which you can write in:\n\n%s\n\n" % path, "- Write that one file."
        given = between(text, run, file_rules)
        self.assertIn("This project's lessons file, which you can write in, is /h/lessons.md. It holds %d words; its "
                      "text follows." % FILE[2], given)
        self.assertIn("bring it up to date from this conversation as Facilitator's handoff instructions say", given)
        self.assertIn('end the doc with a section headed "## Lessons" holding a copy of the file as it stands', given)
        self.assertIn("----- the lessons file begins -----\n%s\n----- the lessons file ends -----" % TEXT, given)
        self.assertNotIn("1,000-word cap", given)
        return given

    def test_a_threshold_handoff_carries_the_file_with_its_count(self):
        text = cards.handoff_text(75, 67, INSTRUCTIONS, "/h/doc.md", "20261106", name="n", lessons=FILE)
        self.check(text)

    def test_a_switch_carries_the_file_with_its_count(self):
        for label in ("Codex", "Claude Code"):
            self.check(cards.switch_text(label, INSTRUCTIONS, "/h/doc.md", "20261106", name="n", lessons=FILE))

    def test_a_separate_agent_carries_the_file_and_may_revise_it(self):
        text = cards.separate_text(*SEPARATE_ARGS, None, INSTRUCTIONS, "/h/doc.md", "20261106", lessons=FILE)
        given = self.check(text)
        self.assertIn("You may also revise the lessons file", given)
        self.assertIn("change no file but the doc and the lessons file", text)
        plain = cards.separate_text(*SEPARATE_ARGS, None, INSTRUCTIONS, "/h/doc.md", "20261106")
        self.assertNotIn("lessons", plain)
        self.assertIn("change no file but the doc,", plain)

    def test_no_file_yet_says_so_and_where_to_make_it(self):
        none = ("/h/lessons.md", None, 0)
        for text in (cards.handoff_text(75, 67, INSTRUCTIONS, "/h/doc.md", "20261106", lessons=none),
                     cards.switch_text("Codex", INSTRUCTIONS, "/h/doc.md", "20261106", lessons=none),
                     cards.separate_text(*SEPARATE_ARGS, None, INSTRUCTIONS, "/h/doc.md", "20261106", lessons=none)):
            self.assertIn("This project has no lessons file yet. Before writing the doc, make it at /h/lessons.md", text)
            self.assertNotIn("the lessons file begins", text)

    def test_a_file_over_the_cap_is_carried_whole_with_one_sentence_saying_so(self):
        big = " ".join(["word"] * 1200)
        text = cards.handoff_text(75, 67, INSTRUCTIONS, "/h/doc.md", "20261106", lessons=("/h/lessons.md", big, 1200))
        self.assertIn("It holds 1200 words;", text)
        self.assertIn(big, text)
        self.assertEqual(text.count("is over the 1,000-word cap"), 1)

    def test_no_lessons_argument_adds_nothing(self):
        for text in (cards.handoff_text(75, 67, INSTRUCTIONS, "/h/doc.md", "20261106"),
                     cards.switch_text("Codex", INSTRUCTIONS, "/h/doc.md", "20261106")):
            self.assertNotIn("lessons", text.lower())


class FirstMessage(MomentCase):
    """The first message of a new conversation: what the agent is, the doc, the lessons file, then the first card."""

    def write(self, text):
        Path(self.mine.handoffs, lanes.LESSONS).write_text(text, encoding="utf-8")

    def test_the_file_comes_after_the_doc_with_its_count_and_path_and_the_standing_line(self):
        self.write(TEXT + "\n")
        path = str(Path(self.mine.handoffs, lanes.LESSONS))
        text, _ = self.mine._lead((" The previous doc.\n", "claude-opus-5-5-xhigh-irm-15-1"))
        doc_at, lessons_at = text.index("The previous doc."), text.index("These are this project's standing lessons")
        self.assertLess(doc_at, lessons_at)
        self.assertIn("from the lessons file %s (%d words)." % (path, FILE[2]), text)
        self.assertIn("for the whole conversation", text)
        # what a lesson is, since the agent revises the file all through the conversation
        self.assertIn("understood properly with the intent behind their words", text)
        self.assertIn("not a copy of their words", text)
        self.assertIn("Each time the person corrects you or complains about how you work, revise the file right then",
                      text)
        self.assertIn("Where a lesson and a note you keep for yourself disagree, the lesson is right.", text)
        self.assertTrue(text.rstrip().endswith(TEXT))

    def test_a_first_conversation_has_the_file_too(self):
        self.write(TEXT)
        text, _ = self.mine._lead((None, None))
        self.assertIn("standing lessons", text)
        self.assertNotIn("previous conversation", text)

    def test_no_file_says_so_and_where_to_make_it(self):
        text, _ = self.mine._lead((None, None))
        path = str(Path(self.mine.handoffs, lanes.LESSONS))
        self.assertIn("This project has no lessons file yet.", text)
        self.assertIn("make it at %s" % path, text)
        self.assertIn("the lesson is right", text)

    def test_a_link_or_an_empty_file_counts_as_none(self):
        target = Path(self.root, "elsewhere.md")
        target.write_text(TEXT)
        os.symlink(target, Path(self.mine.handoffs, lanes.LESSONS))
        self.assertIn("no lessons file yet", self.mine._lead((None, None))[0])
        os.unlink(Path(self.mine.handoffs, lanes.LESSONS))
        self.write("  \n")
        self.assertIn("no lessons file yet", self.mine._lead((None, None))[0])

    def test_an_over_cap_file_is_given_whole(self):
        big = " ".join(["word"] * 1100)
        self.write(big)
        text, _ = self.mine._lead((None, None))
        self.assertIn(big, text)
        self.assertIn("(1100 words)", text)
        self.assertIn("over the 1,000-word cap", text)

    def test_no_handoffs_folder_gives_nothing(self):
        self.mine.handoffs = None
        self.assertNotIn("lessons", self.mine._lead((None, None))[0])

    def test_a_card_after_the_first_message_gets_no_lessons(self):
        self.write(TEXT)
        self.mine._lead((None, None))
        self.owner.record.update("demo", told={"name": self.mine.name, "day": lanes.agent_names.date_code(
            lanes.local_time(lanes.now()))})
        self.assertEqual(self.mine._lead(None), (None, None))

    def test_the_log_line_says_the_files_word_count(self):
        folder = self.mine.handoffs
        self.assertEqual(lanes._words_note(folder), "no lessons file yet")
        self.write(TEXT)
        self.assertEqual(lanes._words_note(folder), "its lessons file is %d words" % FILE[2])
        self.assertEqual(lanes._lessons_file(folder), (os.path.join(folder, "lessons.md"), TEXT, FILE[2]))


class Wording(unittest.TestCase):
    ROOT = Path(__file__).resolve().parent.parent

    def test_the_instructions_say_what_a_lesson_is_and_to_update_the_file_and_copy_it_into_the_doc(self):
        text = (self.ROOT / "agent_operator" / "handoff-instructions.md").read_text(encoding="utf-8")
        for words in ("## The lessons file",
                      "A lesson is what the user was complaining about or asking for, understood properly, including "
                      "the intent behind their words",
                      "It is not a copy of their words.",
                      "Before you write the doc, bring the file up to date from this conversation",
                      "Keep the file at or under 1,000 words.",
                      'End the doc with a section headed exactly "## Lessons", holding a copy of the file',
                      "Check the lessons file and the doc's Lessons section the same way: the file is at most 1,000 "
                      "words, the section is a copy of it, no lesson that still holds was dropped"):
            self.assertIn(words, text)
        self.assertEqual([line[:3] for line in text.splitlines() if re.match(r"\d+\. ", line)], ["1. ", "2. "])

    def test_the_runbook_says_the_same_in_plain_sentences(self):
        text = (self.ROOT / "RUNBOOK.md").read_text(encoding="utf-8")
        for words in ("also gives the project's lessons file (`lessons.md` in the project's handoffs folder) after the "
                      "doc and before the first card, with its word count and path, or says there is none yet",
                      "it is not a copy of their words.",
                      "each time the person corrects you or complains about how you work, revise the file right then",
                      "Where a lesson and a note you keep for yourself disagree, the lesson is right.",
                      "end the doc with a `## Lessons` section that is a copy of the file as it stands"):
            self.assertIn(words, text)

    def test_the_operator_version_is_the_placeholder(self):
        import agent_operator
        self.assertEqual(agent_operator.VERSION, "89")


if __name__ == "__main__":
    unittest.main()
