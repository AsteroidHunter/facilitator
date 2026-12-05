"""The Mac operator's word that nothing of its agents runs, which the board reads (server.py,
_agents_quiet) to pick the moment a downloaded update's pop-up may come up.

  lanes     Lanes.nothing_running is the test going off and a handoff's safe moment use
            (Orchestrator._nothing_running, only looking) asked of every agent the operator
            runs, and false while an agent is being started or brought back
  file      quiet.json in the operator's folder carries {t, quiet, pid}, for this account
            alone, written again every few seconds while the operator runs, and removed
            when it ends, since its agents end with it

No board, no agent program and no network: the agents are stand-ins that answer the one call.

    python3 -B -m unittest tests/test_operator_verdict.py -v
"""

import json
import os
import shutil
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agent_operator  # noqa: E402
import lanes  # noqa: E402


class Agent:
    """An orchestrator, as far as the verdict asks: whether nothing runs, and whether it is ending."""

    def __init__(self, nothing, ending=False):
        self.nothing = nothing
        self.stopping = threading.Event()
        if ending:
            self.stopping.set()
        self.asked = []

    def _nothing_running(self, hold=True):
        self.asked.append(hold)
        return self.nothing


class Verdict(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-verdict-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.mine = lanes.Lanes(self.dir, "http://127.0.0.1:9", self.dir / "board.key")

    def test_no_agent_running_is_nothing_running(self):
        self.assertTrue(self.mine.nothing_running())

    def test_every_agent_is_asked_by_the_handoffs_own_test_and_each_must_have_nothing_running(self):
        a, b = Agent(True), Agent(True)
        self.mine._running = {"one": a, "two": b}
        self.assertTrue(self.mine.nothing_running())
        self.assertEqual((a.asked, b.asked), ([False], [False]), "looking must never hold an agent off from cards")
        b.nothing = False
        self.assertFalse(self.mine.nothing_running(), "a turn, subagent, command or request of one agent is work")

    def test_an_agent_that_is_ending_runs_nothing_and_one_being_started_is_about_to(self):
        self.mine._running = {"one": Agent(False, ending=True)}
        self.assertTrue(self.mine.nothing_running())
        self.mine._starting.add("two")
        self.assertFalse(self.mine.nothing_running())
        self.mine._starting.clear()
        self.mine._loading = {"three": Agent(True)}
        self.assertFalse(self.mine.nothing_running())


class Word(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-verdict-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.rec = {"home": str(self.dir), "mac": True, "board": "http://127.0.0.1:9", "key": str(self.dir / "board.key")}
        self.mine = lanes.Lanes(self.dir, "http://127.0.0.1:9", self.dir / "board.key")

    def read(self):
        return json.loads(agent_operator.files(self.rec)["quiet"].read_text())

    def test_the_word_is_a_private_file_with_the_time_the_verdict_and_the_operators_pid(self):
        before = time.time()
        agent_operator.write_quiet(self.rec, self.mine)
        said = self.read()
        self.assertEqual(set(said), {"t", "quiet", "pid"})
        self.assertTrue(before <= said["t"] <= time.time())
        self.assertEqual((said["quiet"], said["pid"]), (True, os.getpid()))
        self.assertEqual(stat.S_IMODE(agent_operator.files(self.rec)["quiet"].stat().st_mode), 0o600)
        self.mine._running = {"one": Agent(False)}
        agent_operator.write_quiet(self.rec, self.mine)
        self.assertIs(self.read()["quiet"], False)

    def test_it_is_written_again_while_the_operator_runs_and_removed_when_it_ends(self):
        ending = threading.Event()
        thread = threading.Thread(target=agent_operator.publish_quiet, args=(self.rec, self.mine, ending, 0.05))
        thread.start()
        try:
            path = agent_operator.files(self.rec)["quiet"]
            ends = time.monotonic() + 5
            while not path.exists() and time.monotonic() < ends:
                time.sleep(0.02)
            first = self.read()["t"]
            self.mine._running = {"one": Agent(False)}
            ends = time.monotonic() + 5
            while self.read()["quiet"] and time.monotonic() < ends:
                time.sleep(0.02)
            self.assertIs(self.read()["quiet"], False, "a turn that started was not said")
            self.assertGreater(self.read()["t"], first, "the word was not written again")
        finally:
            ending.set()
            thread.join(5)
        self.assertFalse(path.exists(), "the operator ended and left its word behind")

    def test_the_period_is_a_few_seconds_inside_what_the_board_counts_fresh(self):
        self.assertLessEqual(agent_operator.QUIET_PUBLISH * 3, 30)
        self.assertGreaterEqual(agent_operator.QUIET_PUBLISH, 1)


if __name__ == "__main__":
    unittest.main()
