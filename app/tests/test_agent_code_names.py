"""The rule for an agent's code name (agent_names.py), which lanes.py (the
operator) and the board share: {model id}-{effort}-{month code}-{day}-{number},
claude-opus-5-5-xhigh-irm-19-1, the model id being the full id of the model the
conversation runs on with each separator a hyphen, the month code the months since
year 0 in base 36, the day two digits, and the number counting that model class's
conversations on that project and day from 1. The person is shown the name shorter,
opus-19-1 (shown_name).

  base36     0, 35, 36 and 24,322 (November 2026) come out right
  date       the examples in the plan: Nov 5, 2026 is irm-05, Nov 15 is irm-15,
             Dec 1 is irn-01 and Jan 1, 2027 is iro-01; a date, a struct_time and
             epoch seconds all give the same code; the month code alone is the
             same as it was inside the old date code
  order      names sorted as text come out in date order, across a month, a year
             end and whole years (the day keeps its leading zero)
  slug       a model id is written lower case with each dot or other separator a hyphen
  free       a name already given is never given again: the next conversation of
             a model class on a day takes the next number, whatever its version or
             effort, an old-form name of that class and day having its own number
  form       the one table for the form of a name and its number (test_joined_form)
  is         code names are told from the forms before this one and from free names;
             subagent paths of every form
  old        the names given before this form (opus-irm-19-1, opus-irm15, opus-irm15.2,
             opus-irm15/sonnet-irm15.2) are still read: is_code_name, model_of,
             date_of and number_of take them, in a path mixed with the new form too
  renamed    a change of model or effort changes the name's model and effort part,
             keeps the date, takes the next free number of the new model's class, and
             gives an old name the new form when its class changes
  shown      shown_name gives opus-19-1 for claude-opus-5-5-xhigh-irm-19-1 and shows
             an older form short too (opus-irm-19-3 is opus-19-3, opus-irm15.2 is
             opus-15-2), on the cases the page code's twin is run on too
             (fixtures/shown-names.json, agent-shown-name.test.cts)

    python3 -B -m unittest tests/test_agent_code_names.py -v
"""

import calendar
import datetime
import json
import re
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
        for name in ("opus-100-01-1", "opus-zzz-31-1", "opus-1000-01-1", "claude-opus-5-5-xhigh-100-01-1",
                     "claude-opus-5-5-xhigh-zzz-31-1", "claude-opus-5-5-xhigh-1000-01-1"):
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


class ModelSlug(unittest.TestCase):
    def test_a_model_id_is_lower_case_with_hyphens(self):
        for model, slug in (("claude-opus-5-5", "claude-opus-5-5"), ("claude-sonnet-5-5", "claude-sonnet-5-5"),
                            ("gpt-6-astra", "gpt-6-astra"), ("gpt-6.1-sol", "gpt-6-1-sol"),
                            ("gpt-6.1-terra", "gpt-6-1-terra"), ("claude-fable-5-2", "claude-fable-5-2"),
                            ("Claude Opus 5.5", "claude-opus-5-5"), ("GPT_6.1/Sol", "gpt-6-1-sol"),
                            ("opus", "opus"), ("claude--opus..5", "claude-opus-5")):
            self.assertEqual(agent_names.model_slug(model), slug, model)

    def test_it_starts_at_a_letter_and_is_never_empty(self):
        for model in (None, "", "---", " ", "5", "5.5", 7):
            self.assertEqual(agent_names.model_slug(model), "agent", repr(model))
        self.assertEqual(agent_names.model_slug("5opus"), "opus")
        self.assertEqual(agent_names.model_slug("-claude"), "claude")

    def test_it_is_cut_at_the_most_a_name_carries(self):
        slug = agent_names.model_slug("claude-" + "x" * 80)
        self.assertLessEqual(len(slug), agent_names.MODEL_ID_MAX)
        self.assertFalse(slug.endswith("-"))
        self.assertTrue(agent_names.is_code_name(agent_names.code_name("claude-" + "x" * 80, "high", datetime.date(2026, 11, 19))))

    def test_the_class_of_a_model(self):
        for model, word in (("claude-opus-5-5", "opus"), ("claude-sonnet-5-5", "sonnet"), ("claude-haiku-5-5", "haiku"),
                            ("claude-fable-5-2", "fable"), ("gpt-6-astra", "astra"), ("gpt-6.1-sol", "sol"),
                            ("gpt-6.1-terra", "terra"), ("gpt-6-luna", "luna"), ("gpt-5-mini", "codex"),
                            ("codex", "codex"), ("Opus 5.5", "opus"), ("opus", "opus"), ("console-5", "console"),
                            ("terraform", "terraform"), ("claude-xyz-5", "xyz"), (None, "agent"), ("", "agent")):
            self.assertEqual(agent_names.class_of(model), word, model)

    def test_the_effort_word(self):
        for effort in ("low", "medium", "high", "xhigh", "max"):
            self.assertEqual(agent_names.effort_word(effort), effort)
        for effort in (None, "", "default", "ultra", "XHIGH", 5, ["high"]):
            self.assertEqual(agent_names.effort_word(effort), "default", repr(effort))


class Free(unittest.TestCase):
    NOV19 = datetime.date(2026, 11, 19)

    def test_the_model_id_then_the_effort_then_the_date_code_then_the_number(self):
        for model, name in (("claude-opus-5-5", "claude-opus-5-5-xhigh-irm-19-1"),
                            ("claude-sonnet-5-5", "claude-sonnet-5-5-xhigh-irm-19-1"),
                            ("claude-haiku-5-5", "claude-haiku-5-5-xhigh-irm-19-1"),
                            ("claude-fable-5-2", "claude-fable-5-2-xhigh-irm-19-1"),
                            ("gpt-6-astra", "gpt-6-astra-xhigh-irm-19-1"), ("gpt-6.1-sol", "gpt-6-1-sol-xhigh-irm-19-1"),
                            ("gpt-6.1-terra", "gpt-6-1-terra-xhigh-irm-19-1"), ("gpt-6-luna", "gpt-6-luna-xhigh-irm-19-1")):
            self.assertEqual(agent_names.code_name(model, "xhigh", self.NOV19, []), name)

    def test_the_effort_is_the_one_in_use(self):
        for effort in ("low", "medium", "high", "xhigh", "max"):
            self.assertEqual(agent_names.code_name("claude-opus-5-5", effort, self.NOV19, []),
                             "claude-opus-5-5-%s-irm-19-1" % effort)
        # none: the model's own stays
        self.assertEqual(agent_names.code_name("claude-opus-5-5", None, self.NOV19, []), "claude-opus-5-5-default-irm-19-1")

    def test_a_codex_conversation_is_named_the_same_way_from_its_model_id(self):
        self.assertEqual(agent_names.code_name("gpt-6-astra", "high", self.NOV19, []), "gpt-6-astra-high-irm-19-1")
        self.assertEqual(agent_names.shown_name("gpt-6-astra-high-irm-19-1"), "astra-19-1")
        self.assertEqual(agent_names.model_of("gpt-6-astra-high-irm-19-1"), "astra")

    def test_a_taken_name_is_never_given_again(self):
        taken = []
        for _ in range(6):
            name = agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19, taken)
            self.assertNotIn(name, taken)
            taken.append(name)
        self.assertEqual(taken, ["claude-opus-5-5-xhigh-irm-19-%d" % n for n in range(1, 7)])

    def test_the_number_counts_the_model_class_whatever_its_effort(self):
        # two Opus conversations at different efforts on one day are 1 and 2, so the shown names stay different
        taken = []
        for effort in ("xhigh", "high", "xhigh", "max"):
            taken.append(agent_names.code_name("claude-opus-5-5", effort, self.NOV19, taken))
        self.assertEqual(taken, ["claude-opus-5-5-xhigh-irm-19-1", "claude-opus-5-5-high-irm-19-2",
                                 "claude-opus-5-5-xhigh-irm-19-3", "claude-opus-5-5-max-irm-19-4"])
        self.assertEqual(len({agent_names.shown_name(n) for n in taken}), 4)

    def test_the_number_counts_the_model_class_whatever_its_version(self):
        taken = ["claude-opus-5-5-xhigh-irm-19-1"]
        self.assertEqual(agent_names.code_name("claude-opus-5-6", "xhigh", self.NOV19, taken),
                         "claude-opus-5-6-xhigh-irm-19-2")

    def test_another_model_class_or_day_is_not_taken(self):
        taken = ["claude-opus-5-5-xhigh-irm-19-1", "claude-opus-5-5-high-irm-19-2"]
        self.assertEqual(agent_names.code_name("claude-sonnet-5-5", "xhigh", self.NOV19, taken),
                         "claude-sonnet-5-5-xhigh-irm-19-1")
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", datetime.date(2026, 11, 20), taken),
                         "claude-opus-5-5-xhigh-irm-20-1")
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", datetime.date(2026, 12, 19), taken),
                         "claude-opus-5-5-xhigh-irn-19-1")

    def test_a_model_with_no_usable_characters_is_named_agent(self):
        for model in (None, "", "---", " "):
            self.assertEqual(agent_names.code_name(model, "high", self.NOV19, []), "agent-high-irm-19-1", repr(model))
        self.assertEqual(agent_names.code_name("GPT 6.1", "high", self.NOV19, []), "gpt-6-1-high-irm-19-1")
        self.assertEqual(agent_names.code_name("5opus", "high", self.NOV19, []), "opus-high-irm-19-1")

    def test_taken_may_be_any_iterable(self):
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19, iter(["claude-opus-5-5-xhigh-irm-19-1"])),
                         "claude-opus-5-5-xhigh-irm-19-2")
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19), "claude-opus-5-5-xhigh-irm-19-1")
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19, None), "claude-opus-5-5-xhigh-irm-19-1")

    def test_the_number_is_the_first_free_one(self):
        # a name never given again, and none is skipped: a number a record lost is given next
        taken = ["claude-opus-5-5-xhigh-irm-19-1", "claude-opus-5-5-xhigh-irm-19-3"]
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19, taken),
                         "claude-opus-5-5-xhigh-irm-19-2")

    def test_names_of_other_classes_and_days_or_that_are_no_names_take_no_number(self):
        taken = ["claude-sonnet-5-5-xhigh-irm-19-1", "claude-opus-5-5-xhigh-irm-18-1",
                 "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-1", "nonsense", None, 5]
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19, taken), "claude-opus-5-5-xhigh-irm-19-1")

    def test_a_name_of_the_forms_before_has_its_number(self):
        # opus-irm-19-1 (no model id), and the first of a day opus-irm19 and the later opus-irm19.2, opus-irm19.3
        new = lambda taken: agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19, taken)
        self.assertEqual(new(["opus-irm-19-1"]), "claude-opus-5-5-xhigh-irm-19-2")
        self.assertEqual(new(["opus-irm19"]), "claude-opus-5-5-xhigh-irm-19-2")
        self.assertEqual(new(["opus-irm19", "opus-irm19.2"]), "claude-opus-5-5-xhigh-irm-19-3")
        self.assertEqual(new(["opus-irm19.2"]), "claude-opus-5-5-xhigh-irm-19-1")
        self.assertEqual(new(["opus-irm19", "opus-irm-19-2", "claude-opus-5-5-xhigh-irm-19-3"]),
                         "claude-opus-5-5-xhigh-irm-19-4")
        # another day or class of an old form takes no number
        self.assertEqual(new(["opus-irm18", "sonnet-irm19", "opus-irn19", "sonnet-irm-19-1"]),
                         "claude-opus-5-5-xhigh-irm-19-1")

    def test_joined_form(self):
        """The one table a name is pinned by: the model id, the effort, the date
        code and the number, each after a hyphen. Every form stays in lower-case
        letters, digits and hyphens, with no slash, which marks a subagent, and
        is a code name."""
        for model, effort, code, number, name in (
                ("claude-opus-5-5", "xhigh", "irm-19", 1, "claude-opus-5-5-xhigh-irm-19-1"),
                ("claude-opus-5-5", "high", "irm-19", 2, "claude-opus-5-5-high-irm-19-2"),
                ("gpt-6.1-sol", "max", "irn-01", 3, "gpt-6-1-sol-max-irn-01-3"),
                ("gpt-6-astra", None, "irm-19", 10, "gpt-6-astra-default-irm-19-10")):
            self.assertEqual(agent_names.joined(model, effort, code, number), name)
            self.assertRegex(name, r"^[a-z0-9-]+$")
            self.assertNotRegex(name, r"[./_]")
            self.assertTrue(agent_names.is_code_name(name), name)
        # code_name walks that table: the next number that is free
        taken = ["claude-opus-5-5-xhigh-irm-19-1"]
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19, taken),
                         agent_names.joined("claude-opus-5-5", "xhigh", "irm-19", 2))
        taken.append(agent_names.joined("claude-opus-5-5", "xhigh", "irm-19", 2))
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "xhigh", self.NOV19, taken),
                         agent_names.joined("claude-opus-5-5", "xhigh", "irm-19", 3))


class IsCodeName(unittest.TestCase):
    def test_code_names(self):
        for name in ("claude-opus-5-5-xhigh-irm-19-1", "gpt-6-astra-high-irm-19-1", "claude-sonnet-5-5-low-irc-31-4",
                     "claude-haiku-5-5-medium-iro-01-1", "gpt-6-1-sol-max-irm-19-12", "claude-fable-5-2-default-irm-19-2",
                     "opus-xhigh-irm-19-1",
                     "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-2",
                     "claude-opus-5-5-xhigh-irm-19-2/claude-sonnet-5-5-high-irm-19-1",
                     "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-1/claude-haiku-5-5-low-irm-19-1",
                     agent_names.joined("claude-opus-5-5", "xhigh", "irm-19", 2)):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_the_form_without_a_model_id_is_still_a_code_name(self):
        # the form before this one, which the branch before gave: opus-irm-19-1
        for name in ("opus-irm-15-1", "astra-irn-01-1", "sonnet-irc-31-4", "opus-irm-15-12", "haiku-iro-01-1",
                     "opus-irm-15-1/sonnet-irm-15-2", "opus-irm-15-1/sonnet-irm-15-1/haiku-irm-15-1"):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_the_form_before_is_still_a_code_name(self):
        # names given before the number form: they stay as they are, and are read wherever a name is read
        for name in ("opus-irm15", "astra-irn01", "sonnet-irc31", "opus-irm15.2", "opus-irm15.12", "haiku-iro01",
                     "opus-irm18", "opus-irm18.2", "opus-irm18.2/sonnet-irm19.7",
                     "opus-irm15/sonnet-irm15.2", "opus-irm15.2/sonnet-irm15.1",
                     "opus-irm15/sonnet-irm15.1/haiku-irm15.1"):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_the_forms_mix_in_one_path(self):
        # an old conversation told of the new form starts workers in it, and a worker's own workers follow it
        for name in ("opus-irm18.2/sonnet-irm-19-3", "opus-irm18/claude-sonnet-5-5-xhigh-irm-19-1",
                     "opus-irm-19-1/sonnet-irm19.7", "opus-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-1",
                     "opus-irm-19-1/sonnet-irm19.1/haiku-irm-19-1", "opus-irm18.2/sonnet-irm19.7/haiku-irm-19-2",
                     "claude-opus-5-5-xhigh-irm-19-1/sonnet-irm-19-3", "claude-opus-5-5-xhigh-irm-19-1/sonnet-irm19.3",
                     "claude-opus-5-5-xhigh-irm-19-1/sonnet-irm19.1/claude-haiku-5-5-low-irm-19-1"):
            self.assertTrue(agent_names.is_code_name(name), name)

    def test_free_names_are_not(self):
        for name in ("facilitator-opus-20261106_221351Z", "opus", "claude", "claude-code", "my-agent", "opus-irm5",
                     "opus-irm32", "opus-irm00", "OPUS-IRM15", "opus_irm15", "opus-irm15/", "/opus-irm15",
                     "opus-irm15/sonnet", "opus-irm15/sonnet-irm15", "opus-irm15 ", "", None, 5, ["opus-irm15"],
                     "opus-irm-15-1/", "/opus-irm-15-1", "opus-irm-15-1/sonnet", "opus-irm-15-1/sonnet-irm-15",
                     "opus-irm-15-1 ", "OPUS-IRM-15-1", "opus_irm_15_1", ["opus-irm-15-1"],
                     "claude-opus-5-5-xhigh-irm-19-1 ", "CLAUDE-OPUS-5-5-XHIGH-IRM-19-1", "claude-opus-5-5-xhigh-irm-19-1/",
                     "/claude-opus-5-5-xhigh-irm-19-1", "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5",
                     "claude-opus-5-5-xhigh-irm-19-1_claude-sonnet-5-5-xhigh-irm-19-1", ["claude-opus-5-5-xhigh-irm-19-1"]):
            self.assertFalse(agent_names.is_code_name(name), repr(name))

    def test_a_number_day_month_or_effort_out_of_range_is_not_a_name(self):
        for name in ("opus-irm-15-0", "opus-irm-15-01", "opus-irm-15-", "opus-irm-15", "opus-irm-5-1", "opus-irm-32-1",
                     "opus-irm-00-1", "opus-irm-15-1-1", "opus-ir-15-1", "opus-irm-15-x", "opus-irm--15-1",
                     "opus--irm-15-1", "-irm-15-1", "opus-irm-15-1.2", "opus-irm-15-1.", "opus-irm-15-1_sonnet-irm-15-1",
                     "opus-irm-15-1/sonnet-irm-15-0", "opus-irm-15-1/sonnet-irm-15-1.1", "opus-irm-15-1/sonnet-irm15",
                     "opus-irm15-2", "opus-irm15-12", "opus-irm15/sonnet-irm15-2", "opus-irm15.", "opus-irm15.x",
                     "opus-irm15..2",
                     "claude-opus-5-5-xhigh-irm-19-0", "claude-opus-5-5-xhigh-irm-19-01", "claude-opus-5-5-xhigh-irm-9-1",
                     "claude-opus-5-5-xhigh-irm-32-1", "claude-opus-5-5-xhigh-irm-00-1", "claude-opus-5-5-xhigh-ir-19-1",
                     "claude-opus-5-5-ultra-irm-19-1", "claude-opus-5-5-irm-19-1", "claude-opus-5-5-xhigh-irm-19",
                     "claude-opus-5-5-xhigh-irm-19-1.2", "claude-opus-5-5-xhigh-irm-19-1-1", "claude-opus-5-5-xhigh--irm-19-1",
                     "5-xhigh-irm-19-1", "-opus-xhigh-irm-19-1", "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-0"):
            self.assertFalse(agent_names.is_code_name(name), name)

    def test_what_code_name_makes_is_one(self):
        taken = []
        for day in (datetime.date(2026, 11, 5), datetime.date(2027, 1, 1)):
            for model, effort in (("claude-opus-5-5", "xhigh"), ("gpt-6-astra", "high"), ("agent", None), ("gpt-6.1-sol", "max")):
                for _ in range(3):
                    name = agent_names.code_name(model, effort, day, taken)
                    taken.append(name)
                    self.assertTrue(agent_names.is_code_name(name), name)
        self.assertEqual(taken[:3], ["claude-opus-5-5-xhigh-irm-05-1", "claude-opus-5-5-xhigh-irm-05-2",
                                     "claude-opus-5-5-xhigh-irm-05-3"])

    def test_the_name_is_made_of_its_parts(self):
        for model, effort, at, number in (("claude-opus-5-5", "xhigh", datetime.date(2026, 11, 19), 1),
                                          ("gpt-6-astra", "high", datetime.date(2027, 1, 1), 4)):
            taken = [agent_names.joined(model, effort, agent_names.date_code(at), n) for n in range(1, number)]
            name = agent_names.code_name(model, effort, at, taken)
            self.assertEqual((agent_names.model_of(name), agent_names.date_of(name), agent_names.number_of(name)),
                             (agent_names.class_of(model), agent_names.date_code(at), number))


class Renamed(unittest.TestCase):
    OPUS = "claude-opus-5-5-xhigh-irm-19-1"

    def test_a_change_of_model_changes_the_model_and_keeps_the_date(self):
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-fable-5-2", "xhigh", []), "claude-fable-5-2-xhigh-irm-19-1")
        self.assertEqual(agent_names.renamed("claude-opus-5-5-xhigh-irm-19-2", "gpt-6-astra", "xhigh"),
                         "gpt-6-astra-xhigh-irm-19-1")

    def test_a_change_of_effort_changes_the_effort_and_takes_the_next_number(self):
        taken = [self.OPUS]
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-opus-5-5", "high", taken), "claude-opus-5-5-high-irm-19-2")
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-opus-5-5", None, taken), "claude-opus-5-5-default-irm-19-2")
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-opus-5-5", "max", taken + ["claude-opus-5-5-high-irm-19-2"]),
                         "claude-opus-5-5-max-irm-19-3")

    def test_a_change_of_model_and_effort_together(self):
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-sonnet-5-5", "low", [self.OPUS]),
                         "claude-sonnet-5-5-low-irm-19-1")

    def test_a_new_version_of_the_class_is_a_new_name(self):
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-opus-5-6", "xhigh", [self.OPUS]),
                         "claude-opus-5-6-xhigh-irm-19-2")

    def test_the_new_model_takes_its_own_number(self):
        # the number counts that model class's conversations of the day, not the old model's
        taken = [self.OPUS, "claude-opus-5-5-xhigh-irm-19-2", "claude-opus-5-5-xhigh-irm-19-3"]
        self.assertEqual(agent_names.renamed("claude-opus-5-5-xhigh-irm-19-3", "claude-fable-5-2", "xhigh", taken),
                         "claude-fable-5-2-xhigh-irm-19-1")
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-fable-5-2", "xhigh", [self.OPUS, "claude-fable-5-2-high-irm-19-1"]),
                         "claude-fable-5-2-xhigh-irm-19-2")
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-fable-5-2", "xhigh",
                                             ["claude-fable-5-2-xhigh-irm-19-1", "claude-fable-5-2-xhigh-irm-19-3"]),
                         "claude-fable-5-2-xhigh-irm-19-2")

    def test_the_free_name_rule_holds(self):
        # an old name of the new model on that day has its number
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-fable-5-2", "xhigh", ["fable-irm19", "fable-irm19.2"]),
                         "claude-fable-5-2-xhigh-irm-19-3")
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-fable-5-2", "xhigh", ["fable-irm-19-1"]),
                         "claude-fable-5-2-xhigh-irm-19-2")

    def test_the_same_model_and_effort_keep_the_name(self):
        taken = [self.OPUS, "claude-opus-5-5-xhigh-irm-19-2"]
        self.assertEqual(agent_names.renamed("claude-opus-5-5-xhigh-irm-19-2", "claude-opus-5-5", "xhigh", taken),
                         "claude-opus-5-5-xhigh-irm-19-2")
        self.assertEqual(agent_names.renamed(self.OPUS, "claude-opus-5-5", "xhigh"), self.OPUS)
        # the model's id as the operator writes it, with its dots
        self.assertEqual(agent_names.renamed("gpt-6-1-sol-high-irm-19-1", "gpt-6.1-sol", "high"), "gpt-6-1-sol-high-irm-19-1")

    def test_an_old_name_of_the_same_class_keeps_its_name(self):
        # its model's version and effort are not known, so nothing says either changed
        for name in ("opus-irm-15-2", "opus-irm15.2", "opus-irm15"):
            self.assertEqual(agent_names.renamed(name, "claude-opus-5-5", "high", [name]), name)

    def test_an_old_name_gets_the_new_form_when_its_class_changes(self):
        self.assertEqual(agent_names.renamed("opus-irm-15-1", "claude-fable-5-2", "xhigh", []), "claude-fable-5-2-xhigh-irm-15-1")
        self.assertEqual(agent_names.renamed("opus-irm15", "claude-fable-5-2", "xhigh", []), "claude-fable-5-2-xhigh-irm-15-1")
        self.assertEqual(agent_names.renamed("opus-irm15.2", "gpt-6-astra", "high"), "gpt-6-astra-high-irm-15-1")
        self.assertEqual(agent_names.renamed("opus-irm18.2", "claude-sonnet-5-5", "xhigh", ["opus-irm18.2", "sonnet-irm18"]),
                         "claude-sonnet-5-5-xhigh-irm-18-2")

    def test_a_renamed_name_is_a_code_name_of_its_model_and_date(self):
        for name in (self.OPUS, "claude-opus-5-5-high-irm-19-4", "opus-irm-19-1", "opus-irm19", "opus-irm19.3"):
            new = agent_names.renamed(name, "gpt-6-astra", "high", [])
            self.assertTrue(agent_names.is_code_name(new), new)
            self.assertEqual((agent_names.model_of(new), agent_names.date_of(new)), ("astra", "irm-19"))

    def test_not_a_code_name_is_none(self):
        for name in ("facilitator-opus-20261106_221351Z", "", None, "opus-irm-15-1/sonnet-irm-15-2",
                     "opus-irm15/sonnet-irm15.2", self.OPUS + "/claude-sonnet-5-5-xhigh-irm-19-2"):
            self.assertIsNone(agent_names.renamed(name, "claude-fable-5-2", "xhigh"), repr(name))

    def test_model_date_and_number_of_a_name(self):
        for name, parts in (("claude-opus-5-5-xhigh-irm-19-2", ("opus", "irm-19", 2)),
                            ("claude-opus-5-5-xhigh-irm-19-1", ("opus", "irm-19", 1)),
                            ("gpt-6-astra-high-irn-01-12", ("astra", "irn-01", 12)),
                            ("gpt-6-1-sol-max-irm-19-3", ("sol", "irm-19", 3)),
                            ("opus-irm-15-2", ("opus", "irm-15", 2)), ("opus-irm-15-1", ("opus", "irm-15", 1)),
                            ("opus-irm15.2", ("opus", "irm-15", 2)), ("opus-irm15", ("opus", "irm-15", 1)),
                            ("astra-irn-01-12", ("astra", "irn-01", 12)), ("opus-irm18.2", ("opus", "irm-18", 2))):
            self.assertEqual((agent_names.model_of(name), agent_names.date_of(name), agent_names.number_of(name)),
                             parts, name)
        for name in ("nonsense", None, "opus-irm-15-1/sonnet-irm-15-1", "opus-irm-15", "claude-opus-5-5-xhigh-irm-19",
                     "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-1"):
            self.assertEqual((agent_names.model_of(name), agent_names.date_of(name), agent_names.number_of(name)),
                             (None, None, None), repr(name))


class ShownName(unittest.TestCase):
    CASES = json.loads((HERE / "fixtures" / "shown-names.json").read_text(encoding="utf-8"))["cases"]

    def test_each_case_of_the_list_both_sides_are_run_on(self):
        # the page code's shownName (card-logic.ts) is run on the same list: agent-shown-name.test.cts
        self.assertGreater(len(self.CASES), 30)
        for case in self.CASES:
            self.assertEqual(agent_names.shown_name(case["real"]), case["shown"], "%s: %r" % (case["why"], case["real"]))

    def test_the_examples(self):
        for real, shown in (("claude-opus-5-5-xhigh-irm-19-1", "opus-19-1"),
                            ("claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-3", "opus-19-1/sonnet-19-3"),
                            ("gpt-6-astra-high-irm-19-1", "astra-19-1"),
                            ("opus-irm-19-1", "opus-19-1"), ("opus-irm-19-3", "opus-19-3"), ("opus-irm18", "opus-18-1"),
                            ("opus-irm18.2", "opus-18-2"), ("opus-irm15.2", "opus-15-2"),
                            ("opus-irm18.2/sonnet-irm19.7", "opus-18-2/sonnet-19-7"),
                            ("opus-irm-19-3/sonnet-irm-19-4", "opus-19-3/sonnet-19-4"),
                            ("opus", "opus"), ("Claude Sonnet 4.6", "Claude Sonnet 4.6"),
                            ("facilitator-opus-20261106_221351Z", "facilitator-opus-20261106_221351Z")):
            self.assertEqual(agent_names.shown_name(real), shown)

    def test_what_is_no_string_is_shown_as_nothing(self):
        for name in (None, 5, True, ["opus-irm-19-1"], {}):
            self.assertEqual(agent_names.shown_name(name), "", repr(name))

    def test_a_shown_name_shown_again_is_the_same(self):
        for case in self.CASES:
            self.assertEqual(agent_names.shown_name(case["shown"]), case["shown"], case["why"])

    def test_the_name_code_name_makes_is_shown_by_its_class_day_and_number(self):
        taken = []
        for model, effort, class_word in (("claude-opus-5-5", "xhigh", "opus"), ("claude-opus-5-5", "high", "opus"),
                                          ("claude-sonnet-5-5", "xhigh", "sonnet"), ("gpt-6.1-sol", "max", "sol"),
                                          ("gpt-6-luna", None, "luna")):
            name = agent_names.code_name(model, effort, datetime.date(2026, 11, 19), taken)
            taken.append(name)
            self.assertEqual(agent_names.shown_name(name),
                             "%s-19-%d" % (class_word, agent_names.number_of(name)), name)
        # so the shown names of one day are never the same
        shown = [agent_names.shown_name(n) for n in taken]
        self.assertEqual(len(set(shown)), len(shown), shown)

    def test_a_worker_path_is_shown_part_by_part(self):
        self.assertEqual(agent_names.shown_name("claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-high-irm-19-3/gpt-6-astra-low-irm-19-2"),
                         "opus-19-1/sonnet-19-3/astra-19-2")
        self.assertEqual(agent_names.shown_name("claude-opus-5-5-xhigh-irm-19-1/sonnet-irm-19-3"), "opus-19-1/sonnet-19-3")
        self.assertEqual(agent_names.shown_name("opus-irm-19-3/sonnet-irm-19-4"), "opus-19-3/sonnet-19-4")

    def test_an_older_form_is_shown_short_and_is_a_code_name_as_much_as_before(self):
        for real in ("opus-irm-19-3", "opus-irm15", "opus-irm15.2", "opus-irm15/sonnet-irm15.2", "opus-irm-19-3/sonnet-irm-19-4"):
            self.assertTrue(agent_names.is_code_name(real), real)
            self.assertNotIn("irm", agent_names.shown_name(real), real)
        # a name that is no agent's name is not made short
        for other in ("opus-irm-19-0", "opus-irm-32-4", "opus-irm32", "Opus-irm-19-3", "facilitator-opus-20261106_221351Z"):
            self.assertFalse(agent_names.is_code_name(other), other)
            self.assertEqual(agent_names.shown_name(other), other)

    def test_the_runbook_tells_agents_how_an_older_form_is_shown(self):
        # RUNBOOK.md, Agents the operator starts: each older name it gives, `real` as `shown`, is shown so
        runbook = (HERE.parent / "RUNBOOK.md").read_text(encoding="utf-8")
        said = next(line for line in runbook.splitlines() if "Names given before this form" in line)
        older = said[said.index("Names given before this form"):]
        self.assertNotIn("shown as stored", older)
        pairs = re.findall(r"`([^`]+)`(?:, the first of its day,)? as `([^`]+)`", older)
        self.assertEqual(len(pairs), 4, pairs)
        for real, shown in pairs:
            self.assertTrue(agent_names.is_code_name(real), real)
            self.assertEqual(agent_names.shown_name(real), shown, real)


if __name__ == "__main__":
    unittest.main()
