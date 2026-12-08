"""The operator counts what its agents run from the agent programs' own lists (acp.py, lanes.py):
Claude Code's list of live tasks (background_tasks_changed), its main-thread state
(session_state_changed) and Codex's agentsStates, and sets every count right against them.

  recorded  Claude Code's own messages from two throwaway sessions (fixtures/recorded-claude-code-tasks.json:
            a worker that pauses on a background command, is stopped with TaskStop and is resumed with
            SendMessage; one whose own command ends and which Claude Code then runs again), played back at a
            tenth of their time by a stand-in adapter (fixtures/replay_acp_agent.py) to the real client:
            a waiting worker that is stopped ends as killed, once; the empty list before a resume does not
            end a waiting worker; a waiting worker whose list empties with no new run is ended once, with its
            line in the log
  waiting   a worker that waits on its own commands ends when it is stopped, interrupted or fails, with or
            without the list, and the repeat of the end that paused it ends nothing; one the list holds
            nothing of while Claude Code wakes it (WAKE_GAP) counts on
  lost      a running worker whose end messages were lost ends when the list holds nothing of it; one the list
            holds that no start message named counts from now, and the start message that comes after takes
            that count over; a list that came late with a run that ended counts nothing again; an ambient task,
            on the list or in its start, counts for nothing; a worker that runs on through hundreds of other
            tasks is never forgotten
  state     the main thread going idle closes a cycle whose result never came (and the placeholder results kept
            for it) and the tool calls that never reported an end; a request for an OK that Claude Code no
            longer waits on is closed, one it did not say it waited on, or made after another was answered, is not
  commands  the agent's own background commands count from the list, tied to the card of the call that started
            them, a worker's own left out on request
  codex     a child agentsStates show ended is ended, one shown running counts, a call that only names an ended
            child never starts it again
  later run the operator's side, with no program: a paused worker the agent carries on in front of its turn,
            and the list's count of a worker its start message then names, leave the count to the later run
  lanes     the operator's side (against the scripted agent): a worker stopped while it waits stops counting
            and its card leaves the lists of cards with work running; one the list drops with no end message
            does the same, with its line in the log; a background command the list holds keeps the agent from
            going off until it ends

    python3 -B -m unittest tests/test_operator_live_tasks.py -v
"""

import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import lanes  # noqa: E402
from scratch_board import until  # noqa: E402

REPLAY = str(HERE / "fixtures" / "replay_acp_agent.py")
RECORDED = str(HERE / "fixtures" / "recorded-claude-code-tasks.json")
SCALE = 0.1         # the recorded seconds are played at a tenth of their length


class Recorded(unittest.TestCase):
    """The recorded messages, played to a real client by a stand-in adapter."""

    def play(self, session, drop=None):
        self.started, self.ended, self.lines = [], [], []
        # a tenth of a second of the recording is a hundredth
        for patch in (mock.patch.object(acp, "LIVE_GAP", 0.3), mock.patch.object(acp, "WAKE_GAP", 0.3)):
            patch.start()
            self.addCleanup(patch.stop)
        argv = [sys.executable, REPLAY, RECORDED, session, str(SCALE)] + ([] if drop is None else [str(drop)])
        client = acp.Client(argv, "/", background_subagents=True,
                            on_worker=lambda key, info: self.started.append((key, info["run"])),
                            on_worker_end=lambda key, info, status: self.ended.append((key, info["run"], status)),
                            on_correction=self.lines.append)
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session("/")
        return client

    def test_a_waiting_worker_that_is_stopped_ends_as_killed_once_and_the_resumed_run_counts_again(self):
        client = self.play("pause_stop_resume")
        # the pause, read at 9.0 s of the recording: the worker's command is on the list, parent_task_id naming it
        self.assertTrue(until(lambda: len(self.ended) == 1, 5), self.ended)
        self.assertEqual(self.ended[0][2], acp.PAUSED)
        self.assertEqual(len(self.started), 1)
        # TaskStop (18.8 s): Claude Code sends task_updated killed for the worker's run and no notification for it,
        # then an empty list: the worker ends as killed, once
        self.assertTrue(until(lambda: len(self.ended) == 2, 8), self.ended)
        self.assertEqual(self.ended[1][2], "killed")
        self.assertEqual(self.ended[1][1], self.ended[0][1], "the run that paused is the run that was stopped")
        self.assertEqual(client.subagents(), [])
        self.assertEqual(client.own_tasks(), [])
        # SendMessage (47.1 s): a new run, which counts, and ends normally
        self.assertTrue(until(lambda: len(self.ended) == 3, 10), self.ended)
        self.assertEqual([e[2] for e in self.ended], [acp.PAUSED, "killed", "completed"])
        self.assertEqual(len(self.started), 2)
        self.assertNotEqual(self.started[1][1], self.started[0][1])
        time.sleep(0.5)
        self.assertEqual(len(self.ended), 3, "nothing ends twice")
        self.assertEqual(self.lines, [], "every end was read from a message, so the list corrected nothing")

    def test_the_empty_list_before_a_resume_does_not_end_a_waiting_worker(self):
        client = self.play("pause_then_resume")
        # the worker's own command ended (20.8 s): the list is empty, and within the same moment names its new run
        self.assertTrue(until(lambda: len(self.ended) == 2, 10), self.ended)
        self.assertEqual([e[2] for e in self.ended], [acp.PAUSED, "completed"])
        self.assertEqual(len(self.started), 2, "the new run counted from its start")
        time.sleep(0.6)
        self.assertEqual((len(self.ended), self.lines), (2, []))
        self.assertEqual(client.subagents(), [])

    def test_a_waiting_worker_whose_list_empties_with_no_new_run_is_ended_once(self):
        with open(RECORDED) as recorded:
            rows = json.load(recorded)["sessions"]["pause_then_resume"]
        # the recording up to and including the empty list, with the new run it was followed by left out
        empty = next(i for i, (at, m) in enumerate(rows) if m.get("subtype") == "background_tasks_changed"
                     and at > 20 and not m["tasks"])
        client = self.play("pause_then_resume", drop=empty + 1)
        self.assertTrue(until(lambda: len(self.ended) == 1 and self.ended[0][2] == acp.PAUSED, 5), self.ended)
        self.assertTrue(until(lambda: len(self.ended) == 2, 10), self.ended)
        self.assertEqual(self.ended[1][2], "completed")
        time.sleep(0.8)
        self.assertEqual(len(self.ended), 2, "ended once")
        self.assertEqual(len(self.lines), 1, self.lines)
        self.assertIn("no longer holds the waiting worker", self.lines[0])
        self.assertIn("source: background_tasks_changed", self.lines[0])
        self.assertEqual(client.subagents(), [])


class Counts(unittest.TestCase):
    """The client's own bookkeeping, fed the messages of the agent programs, with no program."""

    def setUp(self):
        for patch in (mock.patch.object(acp, "LIVE_GAP", 0.15), mock.patch.object(acp, "WAKE_GAP", 0.15)):
            patch.start()
            self.addCleanup(patch.stop)
        self.started, self.ended, self.cycles, self.asked, self.lines = [], [], [], [], []
        self.client = acp.Client(["x"], "/", background_subagents=True, on_permission=self.asked.append,
                                 on_cycle=self.cycles.append, on_correction=self.lines.append,
                                 on_worker=lambda key, info: self.started.append((key, info["id"], info["run"])),
                                 on_worker_end=lambda key, info, status: self.ended.append((key, info["id"], status)))
        self.client.session_id = "s1"
        self.client._send = lambda message: None
        self.addCleanup(lambda: self.client._recheck and self.client._recheck.cancel())

    def raw(self, **message):
        self.client._dispatch({"jsonrpc": "2.0", "method": acp.RAW_SDK,
                               "params": {"sessionId": "s1", "message": message}})

    def update(self, **update):
        self.client._dispatch({"jsonrpc": "2.0", "method": "session/update",
                               "params": {"sessionId": "s1", "update": update}})

    def live(self, *tasks, **flags):
        """The list of live tasks: each task is (task id, run, parent or None, task type)."""
        self.raw(type="system", subtype="background_tasks_changed", tasks=[
            {"task_id": task, "run_id": run, "task_type": kind, "description": "task " + task,
             **({"subagent_type": "general-purpose"} if kind == "local_agent" else {}),
             **({"parent_task_id": parent} if parent else {}), **flags.get(task, {})}
            for task, run, parent, kind in tasks])

    def worker(self, call="toolu_A", task="a1", run="r1"):
        self.update(sessionUpdate="tool_call", toolCallId=call, title="Agent", status="in_progress",
                    _meta={"claudeCode": {"toolName": "Agent"}})
        self.live((task, run, None, "local_agent"))
        self.raw(type="system", subtype="task_started", task_id=task, tool_use_id=call, run_id=run,
                 description="Build", task_type="local_agent", subagent_type="general-purpose", is_backgrounded=True)

    def pause(self, call="toolu_A", task="a1", run="r1", child="b1"):
        """The worker starts a command of its own, then completes while it runs."""
        self.live((task, run, None, "local_agent"), (child, "rb", task, "local_bash"))
        self.raw(type="system", subtype="task_updated", task_id=task, run_id=run, patch={"status": "completed"})
        self.raw(type="system", subtype="task_notification", task_id=task, tool_use_id=call, run_id=run,
                 status="completed", summary="done")
        self.live((child, "rb", task, "local_bash"))

    def state(self, name):
        self.raw(type="system", subtype="session_state_changed", state=name)

    # -- waiting
    def test_a_waiting_worker_stopped_by_taskstop_the_interrupt_or_a_failure_ends_with_that_status(self):
        for how, status in (("task_updated", "killed"), ("task_updated", "failed"), ("task_notification", "stopped"),
                            ("task_notification", "failed")):
            self.setUp()
            self.worker()
            self.pause()
            self.assertEqual(self.ended, [("toolu_A", "a1", acp.PAUSED)])
            body = {"patch": {"status": status}} if how == "task_updated" else {"status": status, "summary": "x"}
            self.raw(type="system", subtype=how, task_id="a1", run_id="r1", **body)
            self.assertEqual(self.ended[1:], [("toolu_A", "a1", status)], how + " " + status)
            # the list that follows, empty, ends nothing again
            self.live()
            time.sleep(0.3)
            self.assertEqual(len(self.ended), 2)

    def test_the_repeat_of_the_end_that_paused_a_worker_ends_nothing_and_a_later_runs_end_does(self):
        self.worker()
        self.pause()
        self.raw(type="system", subtype="task_updated", task_id="a1", run_id="r1", patch={"status": "completed"})
        self.assertEqual(self.ended, [("toolu_A", "a1", acp.PAUSED)])
        self.live()
        self.live(("a1", "r2", None, "local_agent"))
        self.raw(type="system", subtype="task_notification", task_id="a1", run_id="r2", status="completed",
                 summary="done")
        self.assertEqual(self.ended[1:], [("toolu_A", "a1", "completed")])

    def test_a_pause_needs_a_task_the_list_holds_below_the_worker_not_an_ambient_one(self):
        self.worker()
        self.live(("a1", "r1", None, "local_agent"), ("m1", "rm", "a1", "monitor"), m1={"ambient": True})
        self.raw(type="system", subtype="task_updated", task_id="a1", run_id="r1", patch={"status": "completed"})
        self.assertEqual(self.ended, [("toolu_A", "a1", "completed")], "an ambient watcher is no work to wait on")

    def test_a_task_a_command_below_a_subagent_below_the_worker_keeps_the_worker_waiting(self):
        self.worker()
        self.live(("a1", "r1", None, "local_agent"), ("n1", "rn", "a1", "local_agent"), ("c1", "rc", "n1", "local_bash"))
        self.raw(type="system", subtype="task_updated", task_id="a1", run_id="r1", patch={"status": "completed"})
        self.assertEqual(self.ended, [("toolu_A", "a1", acp.PAUSED)])

    def test_a_waiting_worker_listed_again_with_no_start_message_counts_from_now(self):
        self.worker()
        self.pause()
        self.live()
        self.live(("a1", "r2", None, "local_agent"))     # its start message never came
        self.assertTrue(until(lambda: len(self.started) == 2, 3), self.started)
        self.assertEqual(self.started[1][1:], ("a1", "r2"))
        self.assertEqual(len(self.lines), 1)
        self.assertIn("counted from now", self.lines[0])
        self.assertIn("source: background_tasks_changed", self.lines[0])
        # and its end is read
        self.raw(type="system", subtype="task_updated", task_id="a1", run_id="r2", patch={"status": "completed"})
        self.assertEqual(self.ended[-1][2], "completed")

    def test_a_waiting_worker_the_list_holds_nothing_of_while_claude_code_wakes_it_is_never_ended(self):
        # Claude Code lists the new run only once its wake has read the worker's conversation and waited on the MCP
        # servers, which can take longer than a start's gap: the worker counts on through it
        with mock.patch.object(acp, "WAKE_GAP", 0.8):
            self.worker()
            self.pause()
            self.live()         # its command ended, and the wake has not listed the new run yet
            time.sleep(0.5)
            self.assertEqual((self.ended, self.lines), ([("toolu_A", "a1", acp.PAUSED)], []))
            self.assertTrue(self.client._waiting)
            self.live(("a1", "r2", None, "local_agent"))
            self.raw(type="system", subtype="task_started", task_id="a1", tool_use_id="toolu_A", run_id="r2",
                     description="Build", task_type="local_agent", subagent_type="general-purpose",
                     is_backgrounded=True)
            time.sleep(0.9)
            self.assertEqual((len(self.ended), self.lines), (1, []))
            self.raw(type="system", subtype="task_updated", task_id="a1", run_id="r2", patch={"status": "completed"})
        self.assertEqual(self.ended, [("toolu_A", "a1", acp.PAUSED), ("toolu_A", "a1", "completed")])

    def test_a_task_claude_code_starts_as_ambient_is_no_worker(self):
        self.live(("o1", "ro", None, "local_agent"), o1={"ambient": True})
        self.raw(type="system", subtype="task_started", task_id="o1", tool_use_id="toolu_O", run_id="ro",
                 description="Watch", task_type="local_agent", subagent_type="general-purpose", is_backgrounded=True,
                 ambient=True)
        self.raw(type="system", subtype="task_notification", task_id="o1", tool_use_id="toolu_O", run_id="ro",
                 status="completed", summary="done")
        time.sleep(0.3)
        self.assertEqual((self.started, self.ended, self.client.subagents(), self.client.own_tasks()),
                         ([], [], [], []))

    def test_a_start_that_comes_after_the_list_counted_its_worker_takes_that_count_over(self):
        self.live(("a7", "r7", None, "local_agent"))
        self.assertTrue(until(lambda: len(self.started) == 1, 3), self.started)     # counted from the list
        self.raw(type="system", subtype="task_started", task_id="a7", tool_use_id="toolu_7", run_id="r7",
                 description="Build", task_type="local_agent", subagent_type="general-purpose", is_backgrounded=True)
        self.assertEqual([one["id"] for one in self.client.subagents()], ["a7"], "one task, one entry")
        self.raw(type="system", subtype="task_updated", task_id="a7", run_id="r7", patch={"status": "completed"})
        self.live()
        time.sleep(0.4)
        self.assertEqual(self.ended, [("toolu_7", "a7", "completed")], "ended once")
        self.assertEqual(self.client.subagents(), [])

    def test_a_list_that_came_late_holding_a_run_that_ended_counts_nothing_again(self):
        self.worker()
        self.raw(type="system", subtype="task_updated", task_id="a1", run_id="r1", patch={"status": "completed"})
        self.assertEqual(self.ended, [("toolu_A", "a1", "completed")])
        self.live(("a1", "r1", None, "local_agent"))       # from before the end
        time.sleep(0.4)
        self.assertEqual((len(self.started), len(self.ended), self.lines), (1, 1, []))
        self.assertEqual(self.client.subagents(), [])

    # -- lost
    def test_a_running_worker_whose_end_messages_were_lost_ends_when_the_list_holds_nothing_of_it(self):
        self.worker()
        self.live(("x9", "rx", None, "local_bash"))      # a list that does not hold it: moments of doubt first
        self.assertEqual(self.ended, [])
        self.assertTrue(until(lambda: len(self.ended) == 1, 3), self.ended)
        self.assertEqual(self.ended, [("toolu_A", "a1", "completed")])
        self.assertEqual(len(self.lines), 1)
        self.assertIn("no longer holds the worker", self.lines[0])
        self.assertEqual(self.client.subagents(), [])
        time.sleep(0.4)
        self.assertEqual(len(self.ended), 1, "ended once")

    def test_a_worker_the_list_holds_again_within_the_gap_is_never_ended(self):
        self.worker()
        self.live()
        self.live(("a1", "r1", None, "local_agent"))
        time.sleep(0.5)
        self.assertEqual((self.ended, self.lines), ([], []))

    def test_no_count_is_judged_by_a_list_that_came_before_it_or_by_none(self):
        # no list yet: a worker counted from its start message alone is judged by nothing
        self.update(sessionUpdate="tool_call", toolCallId="toolu_A", title="Agent", status="in_progress")
        self.raw(type="system", subtype="task_started", task_id="a1", tool_use_id="toolu_A", run_id="r1",
                 description="Build", task_type="local_agent", subagent_type="general-purpose", is_backgrounded=True)
        self.client.reconcile()
        time.sleep(0.4)
        self.client.reconcile()
        self.assertEqual((self.ended, self.lines), ([], []))
        # the first list, which does not hold it, is one that came after it: it is judged by that
        self.live(("x1", "rx", None, "local_bash"))
        self.assertTrue(until(lambda: len(self.ended) == 1, 3), self.ended)

    def test_a_decision_asks_the_list_again_and_an_ended_worker_leaves_the_count_at_once(self):
        with mock.patch.object(self.client, "_schedule_recheck", lambda at: None):
            self.worker()
            self.live()
            time.sleep(0.25)        # WAKE_GAP passed, and no other list or timer ran yet
            self.assertEqual(self.ended, [])
            self.client.reconcile("a decision")
        self.assertEqual([e[2] for e in self.ended], ["completed"])
        self.assertIn("source: a decision", self.lines[0])

    def test_a_subagent_the_list_holds_with_no_start_message_counts_from_now_and_ambient_ones_never(self):
        self.live(("a7", "r7", None, "local_agent"), ("a8", "r8", None, "local_agent"), a8={"ambient": True})
        self.assertEqual(self.started, [], "a start message may be about to come")
        self.assertTrue(until(lambda: len(self.started) == 1, 3), self.started)
        self.assertEqual(self.started[0][1:], ("a7", "r7"))
        self.assertEqual([one["id"] for one in self.client.subagents()], ["a7"])
        self.assertIn("counted from now", self.lines[0])

    def test_a_worker_that_runs_on_through_hundreds_of_other_tasks_is_never_forgotten(self):
        self.worker()
        for n in range(acp.CALLS_KEPT + 100):
            task, call = "s%d" % n, "toolu_s%d" % n
            self.live(("a1", "r1", None, "local_agent"), (task, "r%d" % n, None, "local_agent"))
            self.raw(type="system", subtype="task_started", task_id=task, tool_use_id=call, run_id="r%d" % n,
                     description="small", task_type="local_agent", subagent_type="general-purpose",
                     is_backgrounded=False)
            self.raw(type="system", subtype="task_notification", task_id=task, tool_use_id=call, run_id="r%d" % n,
                     status="completed", summary="done")
        self.live(("a1", "r1", None, "local_agent"))
        self.assertEqual([one["id"] for one in self.client.subagents()], ["a1"])
        self.raw(type="system", subtype="task_updated", task_id="a1", run_id="r1", patch={"status": "killed"})
        self.assertEqual(self.ended, [("toolu_A", "a1", "killed")])

    # -- state
    def test_idle_closes_a_cycle_whose_result_never_came_and_the_placeholders_kept_for_it(self):
        self.state("running")
        self.update(sessionUpdate="agent_message_chunk", content={"type": "text", "text": "The worker ended."})
        self.assertTrue(self.client.cycle_open())
        # a placeholder result for the run of an end this cycle was to answer, whose own result is lost
        self.raw(type="result", subtype="success", is_error=False, num_turns=0, origin={"kind": "task-notification",
                                                                                      "runId": "r1"})
        self.state("idle")
        self.assertFalse(self.client.cycle_open())
        self.assertEqual([(c.runs, c.last_message()) for c in self.cycles], [([], "The worker ended.")])
        self.assertIn("source: session_state_changed", self.lines[0])
        # the run the placeholder named is no later cycle's
        self.state("running")
        self.update(sessionUpdate="agent_message_chunk", content={"type": "text", "text": "Something else."})
        self.raw(type="result", subtype="success", is_error=False, num_turns=1, origin={"kind": "task-notification",
                                                                                      "runId": "r2"})
        self.assertEqual(self.cycles[-1].runs, ["r2"])
        # idle with no cycle open closes nothing
        self.state("idle")
        self.assertEqual(len(self.cycles), 2)

    def test_idle_closes_tool_calls_that_never_reported_an_end_but_not_a_workers(self):
        self.worker()
        self.update(sessionUpdate="tool_call_update", toolCallId="toolu_A", status="completed")     # it ends at once
        self.update(sessionUpdate="tool_call", toolCallId="t1", title="ls", status="pending", kind="execute",
                    _meta={"claudeCode": {"toolName": "Bash"}})
        self.update(sessionUpdate="tool_call", toolCallId="w1", title="npm test", status="pending", kind="execute",
                    _meta={"claudeCode": {"toolName": "Bash", "parentToolUseId": "toolu_A"}})
        self.assertEqual(self.client.open_calls(), 2)       # the agent's step and the worker's
        self.state("idle")
        self.assertEqual([d["id"] for d in self.client.open_call_details()], ["w1"])
        self.assertTrue(any("1 tool call(s)" in line for line in self.lines), self.lines)
        # not while a turn is open: the agent itself decides what ends then
        with self.client._lock:
            self.client._turns.append(acp.Turn(tag="card"))
        self.update(sessionUpdate="tool_call", toolCallId="t2", title="ls", status="pending", kind="execute")
        self.state("idle")
        self.assertEqual(self.client.open_calls(workers=False), 1)

    def request(self, ident):
        self.client._dispatch({"jsonrpc": "2.0", "id": ident, "method": "session/request_permission",
                               "params": {"sessionId": "s1", "toolCall": {"toolCallId": "c%d" % ident, "title": "x"},
                                          "options": [{"optionId": "allow", "name": "Allow", "kind": "allow_once"}]}})

    def test_a_request_claude_code_no_longer_waits_on_is_closed_and_one_it_never_said_it_waited_on_is_not(self):
        # the state came first, then the request: it is the one the state is about
        self.state("requires_action")
        self.request(1)
        self.assertEqual([r.id for r in self.client.asking()], [1])
        first = self.client.asking()[0]
        self.state("running")           # the adapter forgot it, and no $/cancel_request came
        self.assertEqual(self.client.asking(), [])
        self.assertEqual(first.ended, "withdrawn")
        self.assertIn("source: session_state_changed", self.lines[-1])
        # a request made after the last one closed, while the state of that one still stands, is no judge's yet
        self.state("requires_action")
        self.request(2)
        self.client.answer_permission(2, "allow")
        self.request(3)
        self.state("running")           # about request 2's answer, which came before request 3
        self.assertEqual([r.id for r in self.client.asking()], [3])
        # until Claude Code says it waits on it
        self.state("requires_action")
        self.state("idle")
        self.assertEqual(self.client.asking(), [])

    # -- commands
    def test_the_agents_own_background_commands_count_from_the_list_with_the_card_of_their_call(self):
        with self.client._lock:
            self.client._turns.append(acp.Turn(tag="card one"))
        self.update(sessionUpdate="tool_call", toolCallId="toolu_C", title="sleep 99", status="pending",
                    kind="execute", _meta={"claudeCode": {"toolName": "Bash"}})
        self.live(("c1", "rc", None, "local_bash"))
        self.raw(type="system", subtype="task_started", task_id="c1", tool_use_id="toolu_C", run_id="rc",
                 description="sleep 99", task_type="local_bash", is_backgrounded=True)
        with self.client._lock:
            self.client._turns.clear()
        [one] = self.client.own_tasks()
        self.assertEqual((one["id"], one["call"], one["tag"], one["worker"]), ("c1", "toolu_C", "card one", None))
        # a monitor Claude Code flags as ambient is none, and a worker's own command is the worker's
        self.worker("toolu_A", "a1", "r1")
        self.live(("c1", "rc", None, "local_bash"), ("a1", "r1", None, "local_agent"), ("w1", "rw", "a1", "local_bash"),
                  ("m1", "rm", None, "monitor"), m1={"ambient": True})
        self.assertEqual([(t["id"], t["worker"]) for t in self.client.own_tasks()], [("c1", None), ("w1", "a1")])
        self.assertEqual([t["id"] for t in self.client.own_tasks(workers=False)], ["c1"])
        # its end leaves the count with the list
        self.live(("a1", "r1", None, "local_agent"))
        self.assertEqual(self.client.own_tasks(), [])

    # -- codex
    def collab(self, tool, states, receivers, status="completed", ident="call1"):
        self.update(sessionUpdate="tool_call_update", toolCallId=ident, title=tool, status=status,
                    rawInput={"receiverThreadIds": receivers, "agentsStates": states, "prompt": "check the docs"})

    def test_codex_children_are_counted_from_agentsstates_and_a_call_that_names_an_ended_one_never_starts_it_again(self):
        self.collab("spawnAgent", {"T1": {"status": "pendingInit", "message": None}}, ["T1"], ident="c1")
        self.assertEqual(self.started, [("thread T1", "T1", None)])
        # the child shown running by a later call is no new start
        self.collab("wait", {"T1": {"status": "running", "message": None}}, ["T1"], ident="c2")
        self.assertEqual(len(self.started), 1)
        # shown completed by a wait: ended, once
        self.collab("wait", {"T1": {"status": "completed", "message": "done"}}, ["T1"], ident="c3")
        self.assertEqual(self.ended, [("thread T1", "T1", "completed")])
        self.assertEqual(self.client.subagents(), [])
        # a close that names it and a late snapshot of it running start nothing
        self.collab("closeAgent", {"T1": {"status": "running", "message": None}}, ["T1"], ident="c4")
        self.collab("wait", {}, ["T1"], ident="c5")
        self.assertEqual((len(self.started), self.client.subagents()), (1, []))
        # a call that carries it on does
        self.collab("followupTask", {"T1": {"status": "running", "message": None}}, ["T1"], ident="c6")
        self.assertEqual(len(self.started), 2)
        # a child never seen, shown ended, starts nothing and ends nothing; one shown errored ends
        self.collab("wait", {"T2": {"status": "interrupted", "message": None}}, ["T2"], ident="c7")
        self.assertEqual(len(self.started), 2)
        self.collab("wait", {"T1": {"status": "errored", "message": "boom"}}, ["T1"], ident="c8")
        self.assertEqual(self.ended[-1], ("thread T1", "T1", "errored"))

    def test_a_codex_child_agentsstates_name_without_a_receiver_counts_and_ends_too(self):
        self.collab("wait", {"T5": {"status": "running", "message": None}}, [], ident="c1")
        self.assertEqual([one["id"] for one in self.client.subagents()], ["T5"])
        self.collab("sendInput", {"T5": {"status": "running", "message": None}}, ["T5"], ident="c2")
        self.assertEqual(len(self.started), 1)
        self.collab("wait", {"T5": {"status": "shutdown", "message": None}}, [], ident="c3")
        self.assertEqual(self.ended, [("thread T5", "T5", "shutdown")])


class Lanes(unittest.TestCase):
    """The operator's side of a worker's later run, with no program and no board."""

    def orchestrator(self):
        owner = SimpleNamespace(base="http://127.0.0.1:1", key_file="/nonexistent", seal_file=None, door=None,
                                notes=[], records=[])
        owner.record = SimpleNamespace(get=lambda lane: {}, update=lambda lane, **fields: owner.records.append(fields))
        owner.note = owner.notes.append
        mine = lanes.Orchestrator(owner, "demo", "claude", "opus-test-1", "Opus 5.5", "/", "demo")
        mine._worker_card_known = False         # no board to ask which card a subagent is for
        self.addCleanup(mine.stopping.set)
        return mine, owner

    def test_a_paused_worker_the_agent_carries_on_in_front_of_its_turn_leaves_the_count(self):
        mine, owner = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        info = {"name": "beta", "tag": hand, "task": "a1", "run": "r1", "id": "a1", "call": "toolu_1", "path": None,
                "kind": "task"}
        mine._subagent_started("toolu_1", info)
        mine._worker_started("toolu_1", info)
        mine._worker_ended("toolu_1", info, acp.PAUSED)
        self.assertEqual((list(mine._workers), mine.live_cards()), (["toolu_1"], {"m1"}))
        # the cycle that answers the pause posts the report it handed back
        self.assertEqual([(r.card, r.status) for r in mine._results], [("m1", acp.PAUSED)])
        mine._settle(list(mine._results), "posted")
        # SendMessage carries it on in front of the agent's turn: a run of the same task, not in the background,
        # which the turn waits on and whose end is no worker's
        mine._subagent_started("toolu_2", dict(info, run="r2", call="toolu_1"))
        self.assertEqual((mine._workers, mine.live_cards(), mine._results), ({}, set(), []))
        self.assertEqual(owner.records[-1]["workers"], [])

    def test_a_later_run_in_the_background_takes_the_earlier_ones_place(self):
        mine, _ = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        info = {"name": "beta", "tag": hand, "task": "a1", "run": "r1", "id": "a1", "call": "toolu_1", "path": None,
                "kind": "task"}
        # the list counted it before its start message came (key "task a1"); the start message names its call
        mine._subagent_started("task a1", info)
        mine._worker_started("task a1", info)
        later = dict(info, call="toolu_1")
        mine._subagent_started("toolu_1", later)
        mine._worker_started("toolu_1", later)
        self.assertEqual(list(mine._workers), ["toolu_1"])
        mine._worker_ended("toolu_1", later, "stopped")
        self.assertEqual((mine._workers, mine.live_cards()), ({}, set()))


if __name__ == "__main__":
    unittest.main()
