"""An orchestrator started and stopped through the board, live: the board's window
asks for the Claude Code agent of a project on Haiku, the operator starts it,
hands it one card from a scratch board, the agent's answer lands on that card,
and the window stops it.

This starts a real agent on the person's own Claude login and spends a few
tokens of their plan, so it never runs by itself:

  - it skips unless FACILITATOR_LIVE_AGENTS=1 is set
  - it skips whenever CI is set, so GitHub's CI can never run it (CI also
    lists only the files directly in app/tests, and this one is a folder below)
  - it skips when no Node 22 or newer is found

The board is a scratch copy on a free port in /tmp/acp-proof-<8 hex digits>,
never 8877, with its lock on and its own home; HOME stays the real one for the
agent, where Claude Code's login is. The operator runs in a thread of this test
(its folder fence set to the scratch home, since the agent's home is the real
one); the request to start comes through the board's route with the window's
cookie. The session asks Claude Code to load no user settings, so the person's
hooks, plugins and connectors stay out and the turns stay small. The operator
starts nothing before the model is Haiku: it picks the model by name before the
agent's first message and refuses to go on when the agent's answer does not show
that model as the current one.

After the card's answer the test watches one more thing and only prints it, so
nothing the model decides can fail the run: a turn that starts a background
worker, ended by the next prompt (as the next card's would), and what arrives
and when, including the worker's result. Nothing here answers a request for an
OK (the operator would ask it on a card and wait), so the worker only reads a
file.

Whatever happens, it ends the agent's process group, stops the operator and the
board, deletes the scratch folder, and deletes Claude Code's transcript folder
for the scratch project (named from the scratch folder, checked to hold its
unique part). Nothing else under ~/.claude is touched. The whole test has 300
seconds.

    cd app && FACILITATOR_LIVE_AGENTS=1 python3 -B -m unittest tests/live/test_operator_orchestrator_live.py -v

The operator installs the Claude Code ACP program into the scratch operator
folder the first time it starts the agent, unless the checkout holds one
installed by hand, which it uses.
"""

import json
import os
import secrets
import shutil
import signal
import sys
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TESTS = HERE.parent
sys.path.insert(0, str(TESTS))
sys.path.insert(0, str(TESTS.parent / "agent_operator"))

import agent_operator  # noqa: E402
import agents  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

TIME_LIMIT = 300
WITHOUT_USER_SETTINGS = {"claudeCode": {"options": {"settingSources": []}}}
# the Claude entry as the operator has it, at the lowest effort, so a proof on Haiku stays cheap
CHEAP = {"claude": dict(agents.KNOWN["claude"], effort="low")}
PROBE_A = ("Start one background subagent with the Agent tool, with run_in_background set to true and model set to "
           "haiku. Its whole job is to read the file probe.txt in the current folder and report the first word in it. "
           "Once it is started, tell me in one short sentence that it is running, and end your turn.")
PROBE_B = "Reply with only this word and nothing else: second"


class TookTooLong(Exception):
    pass


def transcript_folder_name(real_path):
    """The folder name Claude Code keeps a project's transcripts under: the
    project's real path with each / made -. Exact for paths of letters, digits,
    hyphens and slashes, which is all a scratch folder here has."""
    return str(real_path).replace("/", "-")


@unittest.skipUnless(os.environ.get("FACILITATOR_LIVE_AGENTS") == "1",
                     "live test: set FACILITATOR_LIVE_AGENTS=1 to run it (it starts a real agent on your login)")
@unittest.skipIf(os.environ.get("CI"), "live test: never run in CI")
class OrchestratorLive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        node, _ = agents.find_node(agents.KNOWN["claude"]["node"])
        if node is None:
            raise unittest.SkipTest("Claude Code's ACP program needs Node %s or newer, and none was found"
                                    % agents.KNOWN["claude"]["node"])

    def test_started_through_the_board_answers_one_card_on_haiku_and_is_stopped(self):
        # -- the whole test has a time limit, lifted first when it is cleaned up
        def too_long(*_):
            raise TookTooLong("the live test took more than %d seconds" % TIME_LIMIT)

        signal.signal(signal.SIGALRM, too_long)
        signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT)
        started = time.monotonic()

        # -- the scratch place: letters, digits and hyphens only, for the owner alone
        unique = secrets.token_hex(4)
        root = Path("/tmp") / ("acp-proof-" + unique)
        self.assertRegex(root.name, r"^[A-Za-z0-9-]+$")
        os.mkdir(str(root), 0o700)
        self.addCleanup(shutil.rmtree, str(root), True)

        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        self.addCleanup(os.environ.pop, "FACILITATOR_TEST_LOCK", None)
        board = WindowBoard(root)
        self.assertNotEqual(board.port, 8877)
        folder = board.home / "work"
        folder.mkdir()
        real_folder = folder.resolve()
        (real_folder / "probe.txt").write_text("pineapple is the first word of this file\n")

        # whatever happens from here on, this runs, last in first out: the signal first, then the
        # operator and its agent, then the board, and the transcript folder once they are all gone
        self.addCleanup(self.remove_transcripts, real_folder, unique)
        self.addCleanup(board.stop)

        # -- the board, a project on the scratch folder, the operator in a thread of this test
        board.start()
        lane = board.add_project("proof", real_folder)
        operator_folder = board.data / "operator"
        operator_folder.mkdir(mode=0o700)
        (operator_folder / "mac.json").write_text(json.dumps({"board": board.base, "key": str(board.key_file)}))
        notes = []
        mine = lanes.Lanes(operator_folder, board.base, board.key_file, table=CHEAP, home=str(board.home),
                           session_meta=WITHOUT_USER_SETTINGS, note=notes.append)
        agent_operator.FOLDER = operator_folder
        stopping = threading.Event()
        thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), mine, stopping), daemon=True)
        pgids = []
        self.addCleanup(self.end_operator, mine, stopping, thread, pgids)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)        # runs first: the alarm is lifted
        thread.start()
        self.assertTrue(until(lambda: self.operator_connected(board), 30), "the operator did not connect")

        # -- started through the route, with the window's cookie
        began = time.monotonic()
        status, said = board.call("POST", "/orchestrator/start?owner=" + lane,
                                  json.dumps({"agent": "claude", "name": "haiku", "model": "haiku"}), page=True)
        self.assertEqual(status, 200, "%s\nthe operator's log: %s" % (said, notes))
        print("\nstarted through the route in %.1f s: %s" % (time.monotonic() - began, json.dumps(said)))
        self.assertEqual((said["state"], said["agent"]), ("running", "claude"))
        self.assertRegex(said["name"], r"^%s-haiku-\d{8}_\d{6}Z$" % lane)
        self.assertIn("haiku", said["model"].lower(), "the model is not Haiku")
        orchestrator = mine._running[lane]
        pgid = orchestrator.client.pgid
        pgids.append(pgid)
        events = []
        self.tap(orchestrator.client, events)

        # -- one card, answered
        card = board.new_card(lane, "Tangerine")
        word = "tangerine-%d" % (1000 + secrets.randbelow(9000))
        asked = time.monotonic()
        board.say(card, "Reply with only this word and nothing else: " + word)
        reply = until(lambda: board.card(card).get("reply"), 120)
        took = time.monotonic() - asked
        self.assertTrue(reply, "no reply came on the card; the operator's log: %s" % notes)
        landed = board.card(card)
        print("model: %s | card to reply took %.1f s | whole test so far %.1f s" % (
            said["model"], took, time.monotonic() - started))
        print("agent said: %r" % landed["reply"])
        self.assertIn(word, landed["reply"])
        self.assertEqual(landed["agent"], "haiku")
        self.assertTrue(until(lambda: not board.holds_claim(lane), 10))
        record = json.loads((operator_folder / "agents.json").read_text())["agents"]
        entry = next(e for e in record if e["lane"] == lane)
        print("record: state %s, cards %d, token use %s" % (entry["state"], len(entry["cards"]), json.dumps(entry["usage"])))
        self.assertEqual((entry["state"], entry["cards"], entry["agent"], entry["name"], entry["mode"]),
                         ("running", [card], "claude", said["name"], "auto"))
        self.assertIsNotNone(entry["usage"])

        # -- what a turn that starts a worker does when the next prompt ends it (printed, never asserted)
        try:
            self.watch_a_worker(orchestrator.client, events)
        except Exception as problem:
            print("the worker watch stopped: %s: %s" % (type(problem).__name__, problem))

        # -- stopped through the route
        status, said = board.call("POST", "/orchestrator/stop?owner=" + lane, "", page=True)
        self.assertEqual((status, said), (200, {"ok": True, "state": "stopped"}))
        with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
            os.killpg(pgid, 0)
        record = json.loads((operator_folder / "agents.json").read_text())["agents"]
        self.assertEqual(next(e for e in record if e["lane"] == lane)["state"], "stopped")
        print("whole test %.1f s" % (time.monotonic() - started))

    # -- the worker watch
    @staticmethod
    def tap(client, events):
        """Every update the agent sends, in order, with when it came."""
        was = client.on_update

        def seen(params):
            update = params.get("update") if isinstance(params, dict) else None
            if isinstance(update, dict):
                content = update.get("content")
                text = content.get("text") if isinstance(content, dict) else None
                events.append((time.monotonic(), update.get("sessionUpdate"),
                               str(update.get("title") or text or "")[:60].replace("\n", " ")
                               + (" [%s %s]" % (update.get("kind") or "", update.get("status") or "")
                                  if update.get("kind") or update.get("status") else "")))
            if was is not None:
                was(params)

        client.on_update = seen

    def watch_a_worker(self, client, events):
        del events[:]
        marks = []
        begun = time.monotonic()

        def mark(words):
            marks.append((time.monotonic() - begun, words))

        def started_worker():
            return any(kind == "tool_call" and any(w in title.lower() for w in ("agent", "task", "subagent"))
                       for _, kind, title in events)

        first = client.start_prompt(PROBE_A)
        mark("prompt A sent")
        until(started_worker, 15)
        second = client.start_prompt(PROBE_B)
        mark("prompt B sent, with a worker tool call seen before it: %s" % started_worker())
        for name, turn in (("A", first), ("B", second)):
            try:
                turn.wait(60)
                mark("turn %s ended with %s" % (name, turn.stop_reason))
            except Exception as problem:
                mark("turn %s did not end: %s" % (name, problem))
        quiet_since = time.monotonic()
        count = len(events)
        while time.monotonic() - quiet_since < 20:
            time.sleep(1)
            if len(events) != count:
                count, quiet_since = len(events), time.monotonic()
        mark("nothing more for 20 s")
        print("\n--- worker watch: what the agent sent, in order (seconds after prompt A) ---")
        rows = [(when - begun, "update  " + kind + "  " + label) for when, kind, label in events] + marks
        for when, words in sorted(rows, key=lambda row: row[0]):
            print("%7.1f  %s" % (when, words))
        print("--- A: blocked %s, last message %r | B: blocked %s, last message %r ---" % (
            first.blocked, first.last_message(), second.blocked, second.last_message()))

    # -- cleanup
    @staticmethod
    def operator_connected(board):
        status, said = board.call("GET", "/machines")
        return status == 200 and next((m for m in said["machines"] if m["id"] == "this"), {}).get("operator", {}).get("connected")

    def end_operator(self, mine, stopping, thread, pgids):
        """The operator and its agent ended, whatever state the test was left in, and the
        agent's process group checked gone."""
        stopping.set()
        mine.close_all()
        thread.join(30)
        agent_operator.FOLDER = None
        for pgid in pgids:
            with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
                os.killpg(pgid, 0)

    def remove_transcripts(self, real_folder, unique):
        """Claude Code's transcript folder for the scratch project, deleted when its name
        holds the scratch folder's unique part, and said so when it is not there."""
        name = transcript_folder_name(real_folder)
        projects = Path.home() / ".claude" / "projects"
        found = projects / name
        if not found.is_dir() or found.is_symlink() or found.parent != projects or unique not in name:
            print("no transcript folder %s under ~/.claude/projects to remove" % name)
            return
        shutil.rmtree(str(found))
        print("removed ~/.claude/projects/%s" % name)


if __name__ == "__main__":
    unittest.main()
