"""The rule for an agent's code name (agent_names.py), which lanes.py (the
operator) and the board share: {model}-{month code}-{day}-{number},
opus-irm-15-1, the month code being the months since year 0 in base 36, the day
two digits, and the number counting that model's conversations on that project
and day from 1.

  base36     0, 35, 36 and 24,322 (November 2026) come out right
  date       the examples in the plan: Nov 5, 2026 is irm-05, Nov 15 is irm-15,
             Dec 1 is irn-01 and Jan 1, 2027 is iro-01; a date, a struct_time and
             epoch seconds all give the same code; the month code alone is the
             same as it was inside the old date code
  order      names sorted as text come out in date order, across a month, a year
             end and whole years (the day keeps its leading zero)
  free       a name already given is never given again: the next conversation of
             a model on a day takes the next number, an old-form name of that
             model and day having its own number
  form       the one table for the form of a name and its number (test_joined_form)
  is         code names are told from the form before this one, from the older
             form of all and from free names; subagent paths of both forms
  old        the names given before this form (opus-irm15, opus-irm15.2,
             opus-irm15/sonnet-irm15.2) are still read: is_code_name, model_of,
             date_of and number_of take them, in a path mixed with the new form too
  renamed    a model switch changes the model part, keeps the date, takes the new
             model's own number, and gives an old name the new form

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
        for day, code in ((datetime.date(2026, 11, 5), "irm-05"), (datetime.date(2026, 11, 15), "irm-15"),
                          (datetime.date(2026, 12, 1), "irn-01"), (datetime.date(2027, 1, 1), "iro-01"),
                          (datetime.date(2026, 11, 30), "irm-30"), (datetime.date(2026, 1, 31), "irc-31")):
            self.assertEqual(agent_names.date_code(day), code, day)

    def test_three_characters_for_the_month_from_year_108_until_year_3887(self):
        # 36 squared months is 108 years: from there the month is three characters, until zzz in Dec 3887
        self.assertEqual(agent_names.date_code(datetime.date(108, 1, 1)), "100-01")
        self.assertEqual(agent_names.date_code(datetime.date(3887, 12, 31)), "zzz-31")
        self.assertEqual(agent_names.date_code(datetime.date(3888, 1, 1)), "1000-01")
        for name in ("opus-100-01-1", "opus-zzz-31-1", "opus-1000-01-1"):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_same_code_from_a_date_a_struct_time_and_epoch_seconds(self):
        noon = calendar.timegm((2026, 11, 15, 12, 0, 0))
        for given in (datetime.date(2026, 11, 15), datetime.datetime(2026, 11, 15, 23, 59), time.gmtime(noon),
                      time.struct_time((2026, 11, 15, 1, 2, 3, 6, 319, 0))):
            self.assertEqual(agent_names.date_code(given), "irm-15", given)
            self.assertEqual(agent_names.month_code(given), "irm", given)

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

    def test_the_month_code_is_what_it_was_in_the_old_date_code(self):
        # the month code is the old date code without its two digits of day
        for day in (datetime.date(2026, 11, 5), datetime.date(2026, 12, 1), datetime.date(2027, 1, 31)):
            self.assertEqual(agent_names.month_code(day) + "%02d" % day.day,
                             agent_names.date_code(day).replace("-", ""))

    def test_the_leading_zero_keeps_the_order(self):
        # without it, irm-5 would sort after irm-15
        self.assertLess("opus-" + agent_names.date_code(datetime.date(2026, 11, 5)) + "-1",
                        "opus-" + agent_names.date_code(datetime.date(2026, 11, 15)) + "-1")


class Free(unittest.TestCase):
    NOV15 = datetime.date(2026, 11, 15)

    def test_the_model_then_the_date_code_then_the_number(self):
        for model in ("opus", "sonnet", "haiku", "fable", "astra", "sol", "terra", "luna", "codex"):
            self.assertEqual(agent_names.code_name(model, self.NOV15, []), model + "-irm-15-1")

    def test_a_taken_name_is_never_given_again(self):
        taken = []
        for _ in range(6):
            name = agent_names.code_name("opus", self.NOV15, taken)
            self.assertNotIn(name, taken)
            taken.append(name)
        self.assertEqual(taken, ["opus-irm-15-%d" % n for n in range(1, 7)])

    def test_another_model_or_day_is_not_taken(self):
        taken = ["opus-irm-15-1", "opus-irm-15-2"]
        self.assertEqual(agent_names.code_name("sonnet", self.NOV15, taken), "sonnet-irm-15-1")
        self.assertEqual(agent_names.code_name("opus", datetime.date(2026, 11, 16), taken), "opus-irm-16-1")
        self.assertEqual(agent_names.code_name("opus", datetime.date(2026, 12, 15), taken), "opus-irn-15-1")

    def test_a_name_with_no_usable_characters_is_agent(self):
        for model in (None, "", "---", " "):
            self.assertEqual(agent_names.code_name(model, self.NOV15, []), "agent-irm-15-1", repr(model))
        self.assertEqual(agent_names.code_name("GPT 6.1", self.NOV15, []), "gpt61-irm-15-1")
        self.assertEqual(agent_names.code_name("5opus", self.NOV15, []), "opus-irm-15-1")

    def test_taken_may_be_any_iterable(self):
        self.assertEqual(agent_names.code_name("opus", self.NOV15, iter(["opus-irm-15-1"])), "opus-irm-15-2")
        self.assertEqual(agent_names.code_name("opus", self.NOV15), "opus-irm-15-1")
        self.assertEqual(agent_names.code_name("opus", self.NOV15, None), "opus-irm-15-1")

    def test_the_number_is_the_first_free_one(self):
        # a name never given again, and none is skipped: a number a record lost is given next
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm-15-1", "opus-irm-15-3"]),
                         "opus-irm-15-2")

    def test_names_of_other_models_and_days_or_that_are_no_names_take_no_number(self):
        taken = ["sonnet-irm-15-1", "opus-irm-14-1", "opus-irm-15-1/sonnet-irm-15-1", "nonsense", None, 5]
        self.assertEqual(agent_names.code_name("opus", self.NOV15, taken), "opus-irm-15-1")

    def test_an_old_name_of_that_model_and_day_has_its_number(self):
        # the first of a day was opus-irm15 and the later ones opus-irm15.2, opus-irm15.3
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm15"]), "opus-irm-15-2")
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm15", "opus-irm15.2"]), "opus-irm-15-3")
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm15.2"]), "opus-irm-15-1")
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm15", "opus-irm-15-2"]), "opus-irm-15-3")
        # another day or model of the old form takes no number
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm14", "sonnet-irm15", "opus-irn15"]),
                         "opus-irm-15-1")

    def test_joined_form(self):
        """The one table a name is pinned by: the model, the date code and
        the number, each after a hyphen. Every form stays in lower-case
        letters, digits and hyphens, with no slash, which marks a subagent,
        and is not an old name."""
        for model, code, number, name in (("opus", "irm-15", 1, "opus-irm-15-1"), ("opus", "irm-15", 2, "opus-irm-15-2"),
                                          ("astra", "irn-01", 3, "astra-irn-01-3"),
                                          ("opus", "irm-15", 10, "opus-irm-15-10")):
            self.assertEqual(agent_names.joined(model, code, number), name)
            self.assertRegex(name, r"^[a-z0-9-]+$")
            self.assertNotRegex(name, r"[./_]")
            self.assertTrue(agent_names.is_code_name(name), name)
        # code_name walks that table: the next number that is free
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm-15-1"]),
                         agent_names.joined("opus", "irm-15", 2))
        self.assertEqual(agent_names.code_name("opus", self.NOV15, ["opus-irm-15-1", agent_names.joined("opus", "irm-15", 2)]),
                         agent_names.joined("opus", "irm-15", 3))


class IsCodeName(unittest.TestCase):
    def test_code_names(self):
        for name in ("opus-irm-15-1", "astra-irn-01-1", "sonnet-irc-31-4", "opus-irm-15-2", "opus-irm-15-12",
                     "haiku-iro-01-1", "opus-irm-15-1/sonnet-irm-15-2", "opus-irm-15-2/sonnet-irm-15-1",
                     "opus-irm-15-1/sonnet-irm-15-1/haiku-irm-15-1", agent_names.joined("opus", "irm-15", 2)):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_the_form_before_is_still_a_code_name(self):
        # names given before the number form: they stay as they are, and are read wherever a name is read
        for name in ("opus-irm15", "astra-irn01", "sonnet-irc31", "opus-irm15.2", "opus-irm15.12", "haiku-iro01",
                     "opus-irm18", "opus-irm18.2", "opus-irm18.2/sonnet-irm19.7",
                     "opus-irm15/sonnet-irm15.2", "opus-irm15.2/sonnet-irm15.1",
                     "opus-irm15/sonnet-irm15.1/haiku-irm15.1"):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_the_two_forms_mix_in_one_path(self):
        # an old conversation told of the new form starts workers in it, and a worker's own workers follow it
        for name in ("opus-irm18.2/sonnet-irm-19-3", "opus-irm18/sonnet-irm-19-1", "opus-irm-19-1/sonnet-irm19.7",
                     "opus-irm-19-1/sonnet-irm19.1/haiku-irm-19-1", "opus-irm18.2/sonnet-irm19.7/haiku-irm-19-2"):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_free_names_are_not(self):
        for name in ("facilitator-opus-20261106_221351Z", "opus", "claude", "claude-code", "my-agent", "opus-irm5",
                     "opus-irm32", "opus-irm00", "OPUS-IRM15", "opus_irm15", "opus-irm15/", "/opus-irm15",
                     "opus-irm15/sonnet", "opus-irm15/sonnet-irm15", "opus-irm15 ", "", None, 5, ["opus-irm15"],
                     "opus-irm-15-1/", "/opus-irm-15-1", "opus-irm-15-1/sonnet", "opus-irm-15-1/sonnet-irm-15",
                     "opus-irm-15-1 ", "OPUS-IRM-15-1", "opus_irm_15_1", ["opus-irm-15-1"]):
            self.assertFalse(agent_names.is_code_name(name), repr(name))

    def test_a_number_or_day_out_of_range_is_not_a_name(self):
        for name in ("opus-irm-15-0", "opus-irm-15-01", "opus-irm-15-", "opus-irm-15", "opus-irm-5-1", "opus-irm-32-1",
                     "opus-irm-00-1", "opus-irm-15-1-1", "opus-ir-15-1", "opus-irm-15-x", "opus-irm--15-1",
                     "opus--irm-15-1", "-irm-15-1", "opus-irm-15-1.2", "opus-irm-15-1.", "opus-irm-15-1_sonnet-irm-15-1",
                     "opus-irm-15-1/sonnet-irm-15-0", "opus-irm-15-1/sonnet-irm-15-1.1", "opus-irm-15-1/sonnet-irm15",
                     "opus-irm15-2", "opus-irm15-12", "opus-irm15/sonnet-irm15-2", "opus-irm15.", "opus-irm15.x",
                     "opus-irm15..2"):
            self.assertFalse(agent_names.is_code_name(name), name)

    def test_what_code_name_makes_is_one(self):
        taken = []
        for day in (datetime.date(2026, 11, 5), datetime.date(2027, 1, 1)):
            for model in ("opus", "astra", "agent"):
                for _ in range(3):
                    name = agent_names.code_name(model, day, taken)
                    taken.append(name)
                    self.assertTrue(agent_names.is_code_name(name), name)
        self.assertEqual(taken[:3], ["opus-irm-05-1", "opus-irm-05-2", "opus-irm-05-3"])

    def test_the_name_is_made_of_its_parts(self):
        for model, at, number in (("opus", datetime.date(2026, 11, 15), 1), ("astra", datetime.date(2027, 1, 1), 4)):
            taken = ["%s-%s-%d" % (model, agent_names.date_code(at), n) for n in range(1, number)]
            name = agent_names.code_name(model, at, taken)
            self.assertEqual((agent_names.model_of(name), agent_names.date_of(name), agent_names.number_of(name)),
                             (model, agent_names.date_code(at), number))


class Renamed(unittest.TestCase):
    def test_the_model_part_changes_and_the_date_stays(self):
        self.assertEqual(agent_names.renamed("opus-irm-15-1", "fable", []), "fable-irm-15-1")
        self.assertEqual(agent_names.renamed("opus-irm-15-2", "astra"), "astra-irm-15-1")

    def test_the_new_model_takes_its_own_number(self):
        # the number counts that model's conversations of the day, not the old model's
        self.assertEqual(agent_names.renamed("opus-irm-15-3", "fable", ["opus-irm-15-1", "opus-irm-15-2", "opus-irm-15-3"]),
                         "fable-irm-15-1")
        self.assertEqual(agent_names.renamed("opus-irm-15-1", "fable", ["opus-irm-15-1", "fable-irm-15-1"]),
                         "fable-irm-15-2")
        self.assertEqual(agent_names.renamed("opus-irm-15-1", "fable", ["fable-irm-15-1", "fable-irm-15-3"]),
                         "fable-irm-15-2")

    def test_the_free_name_rule_holds(self):
        self.assertEqual(agent_names.renamed("opus-irm-15-1", "fable", ["opus-irm-15-1", "fable-irm-15-1"]),
                         "fable-irm-15-2")
        # an old name of the new model on that day has its number
        self.assertEqual(agent_names.renamed("opus-irm-15-1", "fable", ["fable-irm15", "fable-irm15.2"]),
                         "fable-irm-15-3")

    def test_the_same_model_keeps_its_name(self):
        self.assertEqual(agent_names.renamed("opus-irm-15-2", "opus", ["opus-irm-15-1", "opus-irm-15-2"]),
                         "opus-irm-15-2")
        self.assertEqual(agent_names.renamed("opus-irm15.2", "opus", ["opus-irm15", "opus-irm15.2"]), "opus-irm15.2")

    def test_an_old_name_gets_the_new_form_when_its_model_changes(self):
        self.assertEqual(agent_names.renamed("opus-irm15", "fable", []), "fable-irm-15-1")
        self.assertEqual(agent_names.renamed("opus-irm15.2", "astra"), "astra-irm-15-1")
        self.assertEqual(agent_names.renamed("opus-irm18.2", "sonnet", ["opus-irm18.2", "sonnet-irm18"]),
                         "sonnet-irm-18-2")

    def test_a_renamed_name_is_a_code_name_of_its_model_and_date(self):
        for name in ("opus-irm-15-1", "opus-irm-15-4", "opus-irm15", "opus-irm15.3"):
            new = agent_names.renamed(name, "astra", [])
            self.assertTrue(agent_names.is_code_name(new), new)
            self.assertEqual((agent_names.model_of(new), agent_names.date_of(new)), ("astra", "irm-15"))

    def test_not_a_code_name_is_none(self):
        for name in ("facilitator-opus-20261106_221351Z", "", None, "opus-irm-15-1/sonnet-irm-15-2",
                     "opus-irm15/sonnet-irm15.2"):
            self.assertIsNone(agent_names.renamed(name, "fable"), repr(name))

    def test_model_date_and_number_of_a_name(self):
        for name, parts in (("opus-irm-15-2", ("opus", "irm-15", 2)), ("opus-irm-15-1", ("opus", "irm-15", 1)),
                            ("opus-irm15.2", ("opus", "irm-15", 2)), ("opus-irm15", ("opus", "irm-15", 1)),
                            ("astra-irn-01-12", ("astra", "irn-01", 12)), ("opus-irm18.2", ("opus", "irm-18", 2))):
            self.assertEqual((agent_names.model_of(name), agent_names.date_of(name), agent_names.number_of(name)),
                             parts, name)
        for name in ("nonsense", None, "opus-irm-15-1/sonnet-irm-15-1", "opus-irm-15"):
            self.assertEqual((agent_names.model_of(name), agent_names.date_of(name), agent_names.number_of(name)),
                             (None, None, None), repr(name))


if __name__ == "__main__":
    unittest.main()
