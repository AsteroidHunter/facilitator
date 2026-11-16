"""The text helpers in app/shell_integration.py that read and edit a person's
JSON settings text in place (text in, value out, no file or process).

  remove_member     the last member of that name goes and nothing else changes:
                    first, middle and last of three, one alone, multi-line
                    indented text, a nested value, a string holding a comma or
                    a brace, a repeated key; text that is not an object is refused
  statusline_spans  where the statusLine value and its command value sit, or
                    None for the part that is not there: no statusLine, a
                    statusLine that is not an object, one with no command
  plain_words       a command that is only spaces, tabs and plain words, with
                    '...' and "..." quoting, comes back as its words; a pipe, a
                    second command, a variable, a glob or a line break gives None
  members_of        the object's brackets and each member's key and value spans
  last_member       the last member of a name, or None
  block             the installer block, in either line ending
  problem           the text a stop prints (problem, plain_problem), with a blank
                    line first only after something was printed

These record what the code does today. Every text here is invented.

    python3 -B -m unittest tests/test_shell_integration_text.py
"""

import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import shell_integration as si  # noqa: E402


class RemoveMember(unittest.TestCase):
    def test_one_of_two(self):
        self.assertEqual(si.remove_member('{"a": 1, "b": 2}', "b"), '{"a": 1}')
        self.assertEqual(si.remove_member('{"a": 1, "b": 2}', "a"), '{"b": 2}')

    def test_the_only_member_leaves_an_empty_object(self):
        self.assertEqual(si.remove_member('{"a": 1}', "a"), "{}")

    def test_first_middle_and_last_of_three(self):
        text = '{"a": 1, "b": 2, "c": 3}'
        self.assertEqual(si.remove_member(text, "a"), '{"b": 2, "c": 3}')
        self.assertEqual(si.remove_member(text, "b"), '{"a": 1, "c": 3}')
        self.assertEqual(si.remove_member(text, "c"), '{"a": 1, "b": 2}')

    def test_indented_lines_and_the_text_around_are_kept(self):
        text = '{\n  "a": 1,\n  "b": 2,\n  "c": 3\n}\n'
        self.assertEqual(si.remove_member(text, "b"), '{\n  "a": 1,\n  "c": 3\n}\n')
        self.assertEqual(si.remove_member('{\n  "a": 1\n}\n', "a"), "{}\n")

    def test_a_nested_value_goes_whole(self):
        text = '{"a": 1, "b": {"x": [1, 2], "y": {"z": 3}}, "c": 4}'
        self.assertEqual(si.remove_member(text, "b"), '{"a": 1, "c": 4}')

    def test_only_a_member_of_the_outer_object_counts(self):
        # "b" inside "a" is not the object's own member
        self.assertEqual(si.remove_member('{"a": {"b": 1, "c": 2}, "b": 3}', "b"), '{"a": {"b": 1, "c": 2}}')

    def test_a_comma_or_brace_inside_a_string_is_part_of_the_string(self):
        self.assertEqual(si.remove_member('{"a": "x, y }", "b": 2}', "a"), '{"b": 2}')
        self.assertEqual(si.remove_member('{"a": 1, "b": "x, }{ y"}', "b"), '{"a": 1}')

    def test_a_repeated_key_takes_out_the_last(self):
        self.assertEqual(si.remove_member('{"a": 1, "b": 2, "a": 3}', "a"), '{"a": 1, "b": 2}')

    def test_a_member_that_is_not_there_does_not_return_text(self):
        # Today the error is a StopIteration from an unguarded next(); only
        # that it is an error is pinned
        with self.assertRaises(Exception):
            si.remove_member('{"a": 1}', "z")

    def test_text_that_is_not_an_object_is_refused(self):
        with self.assertRaises(ValueError):
            si.remove_member("[1]", "a")
        with self.assertRaises(ValueError):
            si.remove_member('{"a" 1}', "a")


class StatuslineSpans(unittest.TestCase):
    def test_a_command_status_line(self):
        text = '{"statusLine": {"type": "command", "command": "x"}}'
        whole, command = si.statusline_spans(text)
        self.assertEqual((whole, command), ((15, 50), (46, 49)))
        self.assertEqual((text[slice(*whole)], text[slice(*command)]), ('{"type": "command", "command": "x"}', '"x"'))

    def test_no_status_line(self):
        self.assertEqual(si.statusline_spans('{"a": 1}'), (None, None))

    def test_a_status_line_that_is_not_a_command(self):
        self.assertEqual(si.statusline_spans('{"statusLine": "plain"}'), ((15, 22), None))
        self.assertEqual(si.statusline_spans('{"statusLine": {"type": "static"}}'), ((15, 33), None))

    def test_the_last_of_a_repeated_key(self):
        text = '{"statusLine": {"command": "a"}, "statusLine": {"command": "bb"}}'
        self.assertEqual(si.statusline_spans(text), ((47, 64), (59, 63)))

    def test_text_that_is_not_an_object_is_refused(self):
        with self.assertRaises(ValueError):
            si.statusline_spans("[1]")


class PlainWords(unittest.TestCase):
    def test_words_split_on_spaces_and_tabs(self):
        self.assertEqual(si.plain_words("a b"), ["a", "b"])
        self.assertEqual(si.plain_words("  a \t b  "), ["a", "b"])

    def test_double_and_single_quotes_hold_a_space(self):
        self.assertEqual(si.plain_words('python3 "/x y/s.py"'), ["python3", "/x y/s.py"])
        self.assertEqual(si.plain_words("python3 '/x y/s.py'"), ["python3", "/x y/s.py"])

    def test_quoted_and_bare_parts_join_into_one_word(self):
        self.assertEqual(si.plain_words("'a b'\"c d\"e"), ["a bc de"])

    def test_a_shell_sign_inside_single_quotes_is_a_letter(self):
        self.assertEqual(si.plain_words("a 'b$c' 'd|e'"), ["a", "b$c", "d|e"])

    def test_nothing_or_only_blanks_is_no_words(self):
        self.assertEqual(si.plain_words(""), [])
        self.assertEqual(si.plain_words("   "), [])

    def test_more_than_plain_words_gives_none(self):
        for command in (
            "a | b",
            "a;b",
            "a && b",
            "a & b",
            "a > f",
            "a $HOME",
            'a "$x"',
            "a `x`",
            "a *.py",
            "a\nb",
            "a\\ b",
            "a 'b",
        ):
            with self.subTest(command=command):
                self.assertIsNone(si.plain_words(command))


class SmallHelpers(unittest.TestCase):
    def test_members_of_gives_the_brackets_and_each_members_spans(self):
        self.assertEqual(si.members_of('{"a": 1, "b": [2]}'),
                         (0, [("a", 1, 4, 6, 7), ("b", 9, 12, 14, 17)], 17))
        self.assertEqual(si.members_of("  {}  "), (2, [], 3))
        self.assertEqual(si.members_of('xx{"a":1}', 2), (2, [("a", 3, 6, 7, 8)], 8))

    def test_members_of_refuses_what_is_not_an_object(self):
        with self.assertRaises(ValueError):
            si.members_of('{"a": 1 "b": 2}')

    def test_last_member_is_the_last_of_that_name(self):
        found = [("a", 1, 2, 3, 4), ("b", 5, 6, 7, 8), ("a", 9, 10, 11, 12)]
        self.assertEqual(si.last_member(found, "a"), ("a", 9, 10, 11, 12))
        self.assertEqual(si.last_member(found, "b"), ("b", 5, 6, 7, 8))
        self.assertIsNone(si.last_member(found, "z"))

    def test_block_takes_the_line_ending_it_is_given(self):
        self.assertEqual(si.block(b"\r\n"), si.BEGIN + b"\r\n" + si.PATH_LINE + b"\r\n" + si.END + b"\r\n")

    def test_problem_opens_with_a_blank_line_only_after_something_was_printed(self):
        with mock.patch.object(si, "_printed", False):
            self.assertEqual(si.problem("H", "one", "two"), "⚠ H\n  one\n  two")
        with mock.patch.object(si, "_printed", True):
            self.assertEqual(si.problem("H", "one", "two"), "\n⚠ H\n  one\n  two")
            self.assertEqual(si.plain_problem("H", "p1", "p2"), "\n⚠ H\n\np1\n\np2")


if __name__ == "__main__":
    unittest.main()
