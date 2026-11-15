"""The rule for an agent's code name (agent_names.py), which lanes.py (the
operator) and the board share: {model}-{date code}, opus-irm15, the date code
being the months since year 0 in base 36 and then the day as two digits.

  base36     0, 35, 36 and 24,322 (November 2026) come out right
  date       the examples in the plan: Nov 5, 2026 is irm05, Nov 15 is irm15,
             Dec 1 is irn01 and Jan 1, 2027 is iro01; a date, a struct_time and
             epoch seconds all give the same code
  order      names sorted as text come out in date order, across a month, a year
             end and whole years (the day keeps its leading zero)
  free       a name already given is never given again: the second orchestrator
             of a model on a day takes again's form
  again      the one table for the form of that second name, opus-irm15.2
             (test_again_form), the only test a different form changes; a number
             after a hyphen is no code name
  is         code names are told from the old form and from free names
  renamed    a model switch changes the model part and keeps the date part

    python3 -B -m unittest tests/test_agent_code_names.py -v
"""

import calendar
import datetime
import sys
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import agent_names  # noqa: E402


class Base36(unittest.TestCase):
    def test_digits_and_places(self):
        self.assertEqual([agent_names.base36(n) for n in (0, 9, 10, 35, 36, 37, 1295, 1296)],
                         ["0", "9", "a", "z", "10", "11", "zz", "100"])

    def test_november_2026_is_irm(self):
        # 2026 * 12 + 10 = 24322 = 18 * 36^2 + 27 * 36 + 22, which is i, r, m
        self.assertEqual(2026 * 12 + (11 - 1), 24322)
        self.assertEqual(18 * 36 ** 2 + 27 * 36 + 22, 24322)
        self.assertEqual(agent_names.base36(24322), "irm")

    def test_whole_numbers_from_zero_only(self):
        for bad in (-1, 1.5, "3", None, True):
            with self.assertRaises(ValueError, msg=repr(bad)):
                agent_names.base36(bad)


class DateCode(unittest.TestCase):
    def test_examples(self):
        for day, code in ((datetime.date(2026, 11, 5), "irm05"), (datetime.date(2026, 11, 15), "irm15"),
                          (datetime.date(2026, 12, 1), "irn01"), (datetime.date(2027, 1, 1), "iro01"),
                          (datetime.date(2026, 11, 30), "irm30"), (datetime.date(2026, 1, 31), "irc31")):
            self.assertEqual(agent_names.date_code(day), code, day)

    def test_three_characters_for_the_month_from_year_108_until_year_3887(self):
        # 36 squared months is 108 years: from there the month is three characters, until zzz in Dec 3887
        self.assertEqual(agent_names.date_code(datetime.date(108, 1, 1)), "10001")
        self.assertEqual(agent_names.date_code(datetime.date(3887, 12, 31)), "zzz31")
        self.assertEqual(agent_names.date_code(datetime.date(3888, 1, 1)), "100001")

    def test_same_code_from_a_date_a_struct_time_and_epoch_seconds(self):
        noon = calendar.timegm((2026, 11, 15, 12, 0, 0))
        for given in (datetime.date(2026, 11, 15), datetime.datetime(2026, 11, 15, 23, 59), time.gmtime(noon),
                      time.struct_time((2026, 11, 15, 1, 2, 3, 6, 319, 0))):
            self.assertEqual(agent_names.date_code(given), "irm15", given)

    def test_epoch_seconds_are_read_as_local_time(self):
        at = calendar.timegm((2026, 11, 15, 12, 0, 0))
        self.assertEqual(agent_names.date_code(at), agent_names.date_code(time.localtime(at)))

    def test_text_order_is_date_order(self):
        # across a month, a year end, and a run of years
        for first, last in ((datetime.date(2026, 11, 1), datetime.date(2026, 12, 31)),
                            (datetime.date(2026, 12, 20), datetime.date(2027, 1, 12)),
                            (datetime.date(2026, 1, 1), datetime.date(2030, 12, 31))):
            codes = []
            day = first
            while day <= last:
                codes.append(agent_names.date_code(day))
                day += datetime.timedelta(days=1)
            self.assertEqual(codes, sorted(codes), (first, last))
            self.assertEqual(len(set(codes)), len(codes), (first, last))

    def test_the_leading_zero_keeps_the_order(self):
        # without it, irm5 would sort after irm15
        self.assertLess("opus-" + agent_names.date_code(datetime.date(2026, 11, 5)),
                        "opus-" + agent_names.date_code(datetime.date(2026, 11, 15)))


class Free(unittest.TestCase):
    NOV15 = datetime.date(2026, 11, 15)

    def test_the_model_then_the_date_code(self):
        for model in ("opus", "sonnet", "haiku", "fable", "astra", "sol", "terra", "luna", "codex"):
            self.assertEqual(agent_names.code_name(model, self.NOV15, []), model + "-irm15")

    def test_a_taken_name_is_never_given_again(self):
        taken = []
        for _ in range(6):
            name = agent_names.code_name("opus", self.NOV15, taken)
            self.assertNotIn(name, taken)
            taken.append(name)
        self.assertEqual(len(set(taken)), 6)

    def test_another_model_or_day_is_not_taken(self):
        taken = ["opus-irm15", "opus-irm15.2"]
        self.assertEqual(agent_names.code_name("sonnet", self.NOV15, taken), "sonnet-irm15")
        self.assertEqual(agent_names.code_name("opus", datetime.date(2026, 11, 16), taken), "opus-irm16")

    def test_a_name_with_no_usable_characters_is_agent(self):
        for model in (None, "", "---", " "):
            self.assertEqual(agent_names.code_name(model, self.NOV15, []), "agent-irm15", repr(model))
        self.assertEqual(agent_names.code_name("GPT 6.1", self.NOV15, []), "gpt61-irm15")
        self.assertEqual(agent_names.code_name("5opus", self.NOV15, []), "opus-irm15")

    def test_taken_may_be_any_iterable(self):
        self.assertEqual(agent_names.code_name("opus", self.NOV15, iter(["opus-irm15"])), "opus-irm15.2")
        self.assertEqual(agent_names.code_name("opus", self.NOV15), "opus-irm15")

    def test_again_form(self):
        """The one table the second orchestrator's name is pinned by: the dot
        and the count after the first name of the day. Every form stays in
        lower-case letters, digits, hyphens and dots, with no slash, sorts
        after the first name of the day, and is never the old hyphen form."""
        for base, count, name in (("opus-irm15", 2, "opus-irm15.2"), ("opus-irm15", 3, "opus-irm15.3"),
                                  ("astra-irn01", 2, "astra-irn01.2"), ("opus-irm15", 10, "opus-irm15.10")):
            self.assertEqual(agent_names.again(base, count), name)
            self.assertRegex(name, r"^[a-z0-9.-]+$")
            self.assertGreater(name, base)
        # code_name walks that table: the next count that is free
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm15"]), agent_names.again("opus-irm15", 2))
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm15", agent_names.again("opus-irm15", 2)]),
                         agent_names.again("opus-irm15", 3))


class IsCodeName(unittest.TestCase):
    def test_code_names(self):
        for name in ("opus-irm15", "astra-irn01", "sonnet-irc31", "opus-irm15.2", "opus-irm15.12", "haiku-iro01",
                     "opus-irm15/sonnet-irm15.2", "opus-irm15.2/sonnet-irm15.1",
                     "opus-irm15/sonnet-irm15.1/haiku-irm15.1", agent_names.again("opus-irm15", 2)):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_the_old_form_and_free_names_are_not(self):
        for name in ("facilitator-opus-20261106_221351Z", "opus", "claude", "claude-code", "my-agent", "opus-irm5",
                     "opus-irm32", "opus-irm00", "OPUS-IRM15", "opus_irm15", "opus-irm15/", "/opus-irm15",
                     "opus-irm15/sonnet", "opus-irm15/sonnet-irm15", "opus-irm15 ", "", None, 5, ["opus-irm15"]):
            self.assertFalse(agent_names.is_code_name(name), repr(name))

    def test_no_hyphen_number_form_is_left(self):
        # a number after a hyphen was the first draft of the second name and of a subagent's number
        for name in ("opus-irm15-2", "opus-irm15-12", "opus-irm15/sonnet-irm15-2", "opus-irm15-2/sonnet-irm15.1",
                     "opus-irm15/sonnet-irm15-1/haiku-irm15.1", "opus-irm15.", "opus-irm15.x", "opus-irm15..2"):
            self.assertFalse(agent_names.is_code_name(name), name)
        taken = ["opus-irm15"]
        for _ in range(3):
            taken.append(agent_names.code_name("opus", datetime.date(2026, 11, 15), taken))
        self.assertEqual(taken, ["opus-irm15", "opus-irm15.2", "opus-irm15.3", "opus-irm15.4"])

    def test_what_code_name_makes_is_one(self):
        taken = []
        for day in (datetime.date(2026, 11, 5), datetime.date(2027, 1, 1)):
            for model in ("opus", "astra", "agent"):
                for _ in range(3):
                    name = agent_names.code_name(model, day, taken)
                    taken.append(name)
                    self.assertTrue(agent_names.is_code_name(name), name)


class Renamed(unittest.TestCase):
    def test_the_model_part_changes_and_the_date_part_stays(self):
        self.assertEqual(agent_names.renamed("opus-irm15", "fable", []), "fable-irm15")
        self.assertEqual(agent_names.renamed("opus-irm15.2", "astra"), "astra-irm15")

    def test_the_free_name_rule_holds(self):
        self.assertEqual(agent_names.renamed("opus-irm15", "fable", ["opus-irm15", "fable-irm15"]), "fable-irm15.2")

    def test_the_same_model_keeps_its_name(self):
        self.assertEqual(agent_names.renamed("opus-irm15.2", "opus", ["opus-irm15", "opus-irm15.2"]), "opus-irm15.2")

    def test_not_a_code_name_is_none(self):
        for name in ("facilitator-opus-20261106_221351Z", "", None, "opus-irm15/sonnet-irm15.2"):
            self.assertIsNone(agent_names.renamed(name, "fable"), repr(name))

    def test_model_and_date_of_a_name(self):
        self.assertEqual((agent_names.model_of("opus-irm15.2"), agent_names.date_of("opus-irm15.2")), ("opus", "irm15"))
        self.assertEqual((agent_names.model_of("nonsense"), agent_names.date_of("nonsense")), (None, None))


if __name__ == "__main__":
    unittest.main()
