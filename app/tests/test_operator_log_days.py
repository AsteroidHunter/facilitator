"""The operator's log is a file for each day, kept 30 days, as the board's own logs are. It needs no board and
no network: the operator's note() on a scratch folder, with the clock in the test's hands.

  file       a line goes to operator-YYYYMMDD.log in the operator's folder, in the format it always had, for
             this account alone; nothing is written to operator.log any more
  roll       a day's file that holds LOG_MAX goes on in operator-YYYYMMDD.1.log, then .2.log; a line larger than
             the cap is not lost; a program that starts after that goes on in the file with room; the next day
             starts at its own first file
  prune      the files of days before the last 30 are removed, by the day in the name (so a day with many files
             does not shorten how far back the log reaches), once a day by the program; operator.log and
             operator.log.1 from before go the same way, by the day they last changed; the state, the lock,
             the key and any other name are never touched
  midnight   a run that passes midnight writes each line into the file of its own date
  never      note() raises nothing: a folder that is not there or cannot be written, words that are not text
  start      the program the operator starts in the background puts its output in today's file, and the next
             one when today's is full
  readers    update.py's last_log_line reads the newest file that has a line, and operator.log when a server's
             operator is of before; the facilitator command names today's newest file

    python3 -B -m unittest tests/test_operator_log_days.py -v
"""

import ast
import importlib.machinery
import importlib.util
import os
import shutil
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP / "agent_operator"))

import agent_operator  # noqa: E402
from scratch_board import operator_log, operator_log_files  # noqa: E402


def at(year, month, day, hour=12, minute=0, second=0):
    """A reading of the clock (time.localtime) at that moment."""
    return time.struct_time((year, month, day, hour, minute, second, 0, 1, -1))


def clock(*readings):
    """time.localtime, in the test's hands: each call gives the next reading, and the last one goes on."""
    left = list(readings)
    return lambda *args: left.pop(0) if len(left) > 1 else left[0]


def load_update():
    spec = importlib.util.spec_from_file_location("update_under_test", APP / "agent_operator" / "update.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Base(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-log-days-"))
        self.addCleanup(shutil.rmtree, str(self.root), True)
        self.folder = self.root / "home"
        self.folder.mkdir(mode=0o700)
        self.rec = {"board": "http://127.0.0.1:1", "home": str(self.folder), "key": "/k", "mac": True}
        agent_operator.LOG_ROLLS.clear()
        agent_operator.LOG_PRUNED.clear()

    def names(self):
        return sorted(p.name for p in self.folder.iterdir())

    def note_at(self, moment, words):
        with mock.patch.object(agent_operator.time, "localtime", clock(moment)):
            agent_operator.note(self.rec, words)


class TheFile(Base):
    def test_a_line_goes_to_the_file_of_the_day_in_the_format_it_always_had(self):
        self.note_at(at(2026, 12, 2, 13, 5, 9), "connected to the board")
        self.note_at(at(2026, 12, 2, 13, 6, 10), "second line")
        self.assertEqual(self.names(), ["operator-20261202.log"])
        self.assertEqual((self.folder / "operator-20261202.log").read_text(),
                         "2026-12-02 13:05:09 connected to the board\n2026-12-02 13:06:10 second line\n")

    def test_the_file_is_for_this_account_alone(self):
        self.note_at(at(2026, 12, 2), "a line")
        self.assertEqual(stat.S_IMODE((self.folder / "operator-20261202.log").stat().st_mode), 0o600)

    def test_operator_log_is_not_written_any_more(self):
        self.note_at(at(2026, 12, 2), "a line")
        self.assertFalse((self.folder / "operator.log").exists())
        self.assertFalse((self.folder / "operator.log.1").exists())
        self.assertNotIn("log", agent_operator.files(self.rec))

    def test_the_test_helper_reads_the_files_oldest_first(self):
        self.note_at(at(2026, 12, 3), "later")
        self.note_at(at(2026, 12, 2), "earlier")
        self.assertEqual([p.name for p in operator_log_files(self.folder)], ["operator-20261202.log", "operator-20261203.log"])
        self.assertTrue(operator_log(self.folder).endswith("later\n"))


class TheRoll(Base):
    def test_a_full_file_goes_on_in_the_next_one_of_the_day(self):
        moment = at(2026, 12, 2, 8, 0, 0)
        line = "2026-12-02 08:00:00 " + "x" * 30 + "\n"
        with mock.patch.object(agent_operator, "LOG_MAX", len(line) * 2):
            for _ in range(5):
                self.note_at(moment, "x" * 30)
        self.assertEqual(self.names(), ["operator-20261202.1.log", "operator-20261202.2.log", "operator-20261202.log"])
        for name in self.names():
            self.assertLessEqual((self.folder / name).stat().st_size, len(line) * 2, name)
        self.assertEqual(len(operator_log(self.folder).splitlines()), 5)
        self.assertEqual((self.folder / "operator-20261202.2.log").read_text(), line)
        for name in self.names():
            self.assertEqual(stat.S_IMODE((self.folder / name).stat().st_mode), 0o600, name)

    def test_a_line_larger_than_the_cap_is_kept_whole_in_a_file_of_its_own(self):
        with mock.patch.object(agent_operator, "LOG_MAX", 50):
            self.note_at(at(2026, 12, 2), "short")
            self.note_at(at(2026, 12, 2), "y" * 200)
            self.note_at(at(2026, 12, 2), "after")
        self.assertEqual(self.names(), ["operator-20261202.1.log", "operator-20261202.2.log", "operator-20261202.log"])
        self.assertIn("y" * 200, (self.folder / "operator-20261202.1.log").read_text())
        self.assertEqual(len(operator_log(self.folder).splitlines()), 3)

    def test_a_program_that_starts_later_goes_on_in_the_file_with_room(self):
        with mock.patch.object(agent_operator, "LOG_MAX", 100):
            for n in range(4):
                self.note_at(at(2026, 12, 2), "line %d" % n)          # three lines fill the first file
            self.assertEqual(self.names(), ["operator-20261202.1.log", "operator-20261202.log"])
            agent_operator.LOG_ROLLS.clear()   # another program: it knows nothing of the first one's place
            self.note_at(at(2026, 12, 2), "from the next program")
        self.assertEqual(self.names(), ["operator-20261202.1.log", "operator-20261202.log"])
        self.assertEqual((self.folder / "operator-20261202.1.log").read_text().splitlines()[-1],
                         "2026-12-02 12:00:00 from the next program")
        self.assertEqual(len((self.folder / "operator-20261202.log").read_text().splitlines()), 3)

    def test_the_next_day_starts_at_its_own_first_file(self):
        with mock.patch.object(agent_operator, "LOG_MAX", 40):
            for _ in range(3):
                self.note_at(at(2026, 12, 2), "a line that fills a file")
            self.note_at(at(2026, 12, 3), "new day")
        self.assertIn("operator-20261203.log", self.names())
        self.assertNotIn("operator-20261203.1.log", self.names())
        self.assertEqual((self.folder / "operator-20261203.log").read_text(), "2026-12-03 12:00:00 new day\n")

    def test_the_cap_and_the_reach_are_the_boards(self):
        """The board's own numbers (server.py), read out of its source: it is not imported here."""
        tree = ast.parse((APP / "server.py").read_text())
        board = {node.targets[0].id: eval(compile(ast.Expression(node.value), "server.py", "eval"), {})
                 for node in tree.body if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
                 and node.targets[0].id in ("LOG_MAX_BYTES", "LOG_KEEP")}
        self.assertEqual(agent_operator.LOG_MAX, board["LOG_MAX_BYTES"])
        self.assertEqual(agent_operator.LOG_DAYS, board["LOG_KEEP"])


class ThePruning(Base):
    LEGACY = ("operator.state", "operator.lock", "operator.key", "quiet.json",
              "update.log", "operator-20260101.txt", "operator-2026010.log", "xoperator-20260101.log",
              "operator-20260101.log.bak", "operator-20260101.x.log")

    def make(self, name, text="old\n"):
        (self.folder / name).write_text(text)

    def days(self, count, last=(2026, 12, 2)):
        import datetime
        end = datetime.date(*last)
        return [(end - datetime.timedelta(days=n)).strftime("%Y%m%d") for n in range(count)]

    def test_files_of_days_before_the_last_30_go_and_nothing_else(self):
        for day in self.days(40):
            self.make("operator-%s.log" % day)
        for name in self.LEGACY:
            self.make(name)
        self.note_at(at(2026, 12, 2), "today")
        kept = [n for n in self.names() if n.startswith("operator-2026") and n.endswith(".log") and n[9:17].isdigit()
                and len(n) == 21]
        self.assertEqual(len(kept), 30)
        self.assertIn("operator-20261103.log", self.names())     # today and the 29 days before it
        self.assertNotIn("operator-20261102.log", self.names())
        self.assertIn("operator-20261202.log", self.names())
        for name in self.LEGACY:
            self.assertIn(name, self.names())

    def test_operator_log_and_its_second_file_from_before_go_by_the_day_they_last_changed(self):
        self.make("operator.log")
        self.make("operator.log.1")
        os.utime(str(self.folder / "operator.log.1"), (time.mktime(at(2026, 11, 2, 23, 59)),) * 2)   # the day before the 30
        os.utime(str(self.folder / "operator.log"), (time.mktime(at(2026, 11, 3, 0, 1)),) * 2)       # the first of the 30
        self.note_at(at(2026, 12, 2), "today")
        self.assertNotIn("operator.log.1", self.names())
        self.assertIn("operator.log", self.names())
        self.note_at(at(2026, 12, 3), "the next day")
        self.assertNotIn("operator.log", self.names())
        self.assertIn("operator-20261203.log", self.names())

    def test_a_day_with_many_files_does_not_shorten_how_far_back_the_log_reaches(self):
        for roll in range(1, 6):
            self.make("operator-20261103.%d.log" % roll)
        self.make("operator-20261103.log")
        self.make("operator-20261102.log")
        self.make("operator-20261102.1.log")
        for day in self.days(29, (2026, 12, 1)):
            self.make("operator-%s.log" % day)
        self.note_at(at(2026, 12, 2), "today")
        for roll in range(1, 6):
            self.assertIn("operator-20261103.%d.log" % roll, self.names())
        self.assertIn("operator-20261103.log", self.names())
        self.assertNotIn("operator-20261102.log", self.names())
        self.assertNotIn("operator-20261102.1.log", self.names())

    def test_it_counts_days_across_a_month_and_a_leap_year(self):
        self.make("operator-20280131.log")
        self.make("operator-20280130.log")
        self.note_at(at(2028, 2, 29), "leap day")     # 29 days before Feb 29 is Jan 31
        self.assertIn("operator-20280131.log", self.names())
        self.assertNotIn("operator-20280130.log", self.names())

    def test_the_program_prunes_once_a_day(self):
        self.note_at(at(2026, 12, 2, 9), "first of the day")
        self.make("operator-20260101.log")
        self.note_at(at(2026, 12, 2, 10), "second of the day")
        self.assertIn("operator-20260101.log", self.names(), "listed the folder again the same day")
        self.note_at(at(2026, 12, 3, 0, 0, 1), "next day")
        self.assertNotIn("operator-20260101.log", self.names())

    def test_a_folder_that_cannot_be_listed_does_not_stop_the_line(self):
        with mock.patch.object(agent_operator.os, "listdir", side_effect=OSError("no")):
            self.note_at(at(2026, 12, 2), "still written")
        self.assertEqual((self.folder / "operator-20261202.log").read_text(), "2026-12-02 12:00:00 still written\n")

    def test_a_file_that_cannot_be_removed_does_not_stop_the_pruning_of_the_rest(self):
        self.make("operator-20260101.log")
        self.make("operator-20260102.log")
        real = os.unlink

        def unlink(path, *args, **kwargs):
            if str(path).endswith("operator-20260101.log"):
                raise PermissionError("kept")
            return real(path, *args, **kwargs)
        with mock.patch.object(agent_operator.os, "unlink", unlink):
            self.note_at(at(2026, 12, 2), "today")
        self.assertIn("operator-20260101.log", self.names())
        self.assertNotIn("operator-20260102.log", self.names())


class Midnight(Base):
    def test_a_run_that_passes_midnight_puts_each_line_in_the_file_of_its_own_date(self):
        for moment, words in ((at(2026, 12, 2, 23, 59, 58), "before"), (at(2026, 12, 2, 23, 59, 59), "last second"),
                              (at(2026, 12, 3, 0, 0, 0), "at midnight"), (at(2026, 12, 3, 0, 0, 1), "after")):
            self.note_at(moment, words)
        self.assertEqual(self.names(), ["operator-20261202.log", "operator-20261203.log"])
        self.assertEqual((self.folder / "operator-20261202.log").read_text(),
                         "2026-12-02 23:59:58 before\n2026-12-02 23:59:59 last second\n")
        self.assertEqual((self.folder / "operator-20261203.log").read_text(),
                         "2026-12-03 00:00:00 at midnight\n2026-12-03 00:00:01 after\n")

    def test_one_reading_of_the_clock_serves_the_name_and_the_line(self):
        """A line whose date came from a second reading could land in a file of the other day."""
        with mock.patch.object(agent_operator.time, "localtime", clock(at(2026, 12, 2, 23, 59, 59), at(2026, 12, 3, 0, 0, 0))):
            agent_operator.note(self.rec, "at the turn")
        self.assertEqual(self.names(), ["operator-20261202.log"])
        self.assertEqual((self.folder / "operator-20261202.log").read_text(), "2026-12-02 23:59:59 at the turn\n")


class NeverRaises(Base):
    def test_a_folder_that_is_not_there(self):
        self.rec["home"] = str(self.root / "gone")
        self.note_at(at(2026, 12, 2), "nowhere to go")
        self.assertFalse((self.root / "gone").exists())

    def test_a_folder_that_cannot_be_written(self):
        self.folder.chmod(0o500)
        self.addCleanup(self.folder.chmod, 0o700)
        if os.access(str(self.folder), os.W_OK):
            self.skipTest("this account can write anywhere")
        self.note_at(at(2026, 12, 2), "cannot be written")
        self.assertEqual(self.names(), [])

    def test_words_that_are_not_text_or_cannot_be_encoded(self):
        self.note_at(at(2026, 12, 2), None)
        self.note_at(at(2026, 12, 2), "a lone surrogate \ud800 in the words")
        self.note_at(at(2026, 12, 2), "plain after")
        self.assertIn("plain after", operator_log(self.folder))
        self.assertIn("a lone surrogate", operator_log(self.folder))


class InBackground(Base):
    def started(self, moment):
        """in_background with the program it starts stood in for: the file its output goes to."""
        with mock.patch.object(agent_operator.time, "localtime", clock(moment)), \
                mock.patch.object(agent_operator.subprocess, "Popen") as popen:
            agent_operator.in_background(self.rec, "run")
        kwargs = popen.call_args[1]
        self.assertEqual(kwargs["stdout"], kwargs["stderr"])
        return kwargs

    def test_its_output_goes_to_the_file_of_today(self):
        self.started(at(2026, 12, 2))
        self.assertEqual(self.names(), ["operator-20261202.log"])
        self.assertEqual(stat.S_IMODE((self.folder / "operator-20261202.log").stat().st_mode), 0o600)

    def test_and_to_the_next_file_when_today_is_full(self):
        (self.folder / "operator-20261202.log").write_text("x" * 100)
        with mock.patch.object(agent_operator, "LOG_MAX", 100):
            self.started(at(2026, 12, 2))
        self.assertEqual(self.names(), ["operator-20261202.1.log", "operator-20261202.log"])

    def test_the_path_it_names_when_the_operator_could_not_start(self):
        with mock.patch.object(agent_operator.time, "localtime", clock(at(2026, 12, 2))):
            self.assertEqual(agent_operator.log_path(self.rec), self.folder / "operator-20261202.log")
        (self.folder / "operator-20261202.log").write_text("x" * 100)
        with mock.patch.object(agent_operator, "LOG_MAX", 100), \
                mock.patch.object(agent_operator.time, "localtime", clock(at(2026, 12, 2))):
            self.assertEqual(agent_operator.log_path(self.rec), self.folder / "operator-20261202.1.log")


class Readers(Base):
    def last(self):
        update = load_update()
        return update.Update(self.folder).last_log_line()

    def test_update_reads_the_last_line_of_the_newest_file(self):
        self.note_at(at(2026, 12, 1), "yesterday's line")
        self.note_at(at(2026, 12, 2), "first of today")
        self.note_at(at(2026, 12, 2), "last of today")
        self.assertEqual(self.last(), "2026-12-02 12:00:00 last of today")

    def test_and_goes_back_a_day_when_the_newest_file_has_no_line(self):
        self.note_at(at(2026, 12, 1), "yesterday's last line")
        (self.folder / "operator-20261202.log").write_text("")
        self.assertEqual(self.last(), "2026-12-01 12:00:00 yesterday's last line")

    def test_and_reads_the_latest_roll_of_the_day(self):
        with mock.patch.object(agent_operator, "LOG_MAX", 50):
            for words in ("one of the day, which fills a file", "two of the day, which fills one", "three"):
                self.note_at(at(2026, 12, 2), words)
        self.assertIn("operator-20261202.2.log", self.names())
        self.assertEqual(self.last(), "2026-12-02 12:00:00 three")

    def test_and_reads_the_file_of_an_operator_from_before_when_no_file_of_a_day_has_a_line(self):
        (self.folder / "operator.log").write_text("2026-12-01 10:00:00 an earlier line\n2026-12-01 10:00:05 the last one\n")
        self.assertEqual(self.last(), "2026-12-01 10:00:05 the last one")
        (self.folder / "operator-20261202.log").write_text("2026-12-02 00:00:05 the new one\n")
        self.assertEqual(self.last(), "2026-12-02 00:00:05 the new one")

    def test_and_says_nothing_when_there_is_no_log(self):
        self.assertEqual(self.last(), "")
        self.assertEqual(load_update().Update(self.root / "gone").last_log_line(), "")

    def test_and_reads_only_the_end_of_a_long_file(self):
        update = load_update()
        (self.folder / "operator-20261202.log").write_text("first line\n" + "padding\n" * (update.LOG_TAIL // 4) + "the end\n")
        self.assertEqual(update.Update(self.folder).last_log_line(), "the end")

    def test_the_two_programs_name_a_days_file_alike(self):
        update = load_update()
        self.assertEqual(update.LOG_FILE, "update.log", "update.py's own log keeps its name")
        for name in ("operator-20261202.log", "operator-20261202.12.log"):
            self.assertEqual(update.OPERATOR_LOG_FILE.fullmatch(name).groups(), agent_operator.LOG_FILE.fullmatch(name).groups())
        for name in ("operator.log", "operator.log.1", "operator-2026120.log", "operator-20261202.x.log", "operator-20261202.log.1"):
            self.assertIsNone(update.OPERATOR_LOG_FILE.fullmatch(name), name)
            self.assertIsNone(agent_operator.LOG_FILE.fullmatch(name), name)


class TheCommand(Base):
    def cli(self):
        loader = importlib.machinery.SourceFileLoader("facilitator_under_test", str(APP / "facilitator"))
        spec = importlib.util.spec_from_loader(loader.name, loader)
        module = importlib.util.module_from_spec(spec)
        loader.exec_module(module)
        return module

    def test_the_command_names_todays_newest_file(self):
        cli = self.cli()
        with mock.patch.object(cli, "OPERATOR_FOLDER", self.folder), mock.patch.object(cli.time, "localtime", clock(at(2026, 12, 2))):
            self.assertEqual(cli.operator_log_file(), self.folder / "operator-20261202.log")
            (self.folder / "operator-20261201.5.log").write_text("yesterday\n")
            (self.folder / "operator.log").write_text("from before\n")
            self.assertEqual(cli.operator_log_file(), self.folder / "operator-20261202.log")
            (self.folder / "operator-20261202.log").write_text("x\n")
            (self.folder / "operator-20261202.1.log").write_text("x\n")
            (self.folder / "operator-20261202.10.log").write_text("x\n")
            (self.folder / "operator-20261202.2.log").write_text("x\n")
            self.assertEqual(cli.operator_log_file(), self.folder / "operator-20261202.10.log")

    def test_it_names_a_file_in_a_folder_that_is_not_there(self):
        cli = self.cli()
        with mock.patch.object(cli, "OPERATOR_FOLDER", self.root / "gone"), mock.patch.object(cli.time, "localtime", clock(at(2026, 12, 2))):
            self.assertEqual(cli.operator_log_file(), self.root / "gone" / "operator-20261202.log")

    def test_the_command_and_the_operator_name_the_same_file(self):
        cli = self.cli()
        (self.folder / "operator-20261202.log").write_text("x" * 100)
        with mock.patch.object(cli, "OPERATOR_FOLDER", self.folder), \
                mock.patch.object(agent_operator, "LOG_MAX", 100), \
                mock.patch.object(agent_operator.time, "localtime", clock(at(2026, 12, 2))):
            agent_operator.note(self.rec, "x")
            self.assertEqual(cli.operator_log_file(), agent_operator.log_path(self.rec))


if __name__ == "__main__":
    unittest.main()
