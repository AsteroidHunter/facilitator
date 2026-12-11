"""An agent that stopped unexpectedly, and a reply that says a failure: the
board's side, through the board's own application, and the operator's pieces
that need no board.

  crash     POST /crash is the lane's operator's alone, by the card; the readings
            of the Mac board and the phone carry the notice (crashes) with the
            approved words filled in: restartable, the agent for the project
            stopped unexpectedly while working on the card and Facilitator is
            restarting it; otherwise, why it could not be restarted and the one
            step that fixes it, by the operator's kind and the agent; with the
            report "Report to developer" sends; it rings the pages at once with
            nothing saved; a later notice for the same agent replaces its earlier
            one, so a page never shows what is no longer true
  seen      OK on either page (POST /crash/seen) takes it off both; a page on
            another site cannot; a notice older than CRASH_SHOWN is not shown
  reply     a reply the operator posts with report= and error= (an agent that
            could not start) carries replyReport on both readings, and the next
            reply takes it away; a page cannot set it
  routes    /crash is sealed for this Mac's operator, let through the agent door
            by the card, and counts as the lane heard
  operator  the ACP client keeps the subagents running by the exact id that
            started each (the Claude agent's Agent call, as Claude Code's own
            task messages name it; a Codex thread) until each ends, and a
            command's task is none of them; the line the agent is told after
            its program stopped names why and the subagents; the reason is said
            by its exit status and last words; the message that tells the agent a
            network drop stopped its workers while it lived on (cards.NETWORK_CUT)
            says the connection to Anthropic's server was lost and is back, never
            that Facilitator quit or that the agent is running again, and keeps its
            handoff form

    python3 -B -m unittest tests/test_crash_notices.py -v
"""

import json
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
import test_events_stream as E  # noqa: E402

S = E.S
RESTARTING = ('Your agent for facilitator stopped unexpectedly while working on "First card". Facilitator is '
              "restarting it, and it will pick up where it left off. You don't need to do anything.")
SIGNED_OUT = ("Your agent for facilitator stopped and couldn't be restarted: Claude Code isn't signed in. Sign in to "
              "Claude Code, and Facilitator will start it again.")


class Routes(unittest.TestCase):
    def test_sealed_for_this_macs_operator_and_let_through_the_door_by_the_card(self):
        self.assertIn(("POST", "/crash"), operator_link.SEALED_ROUTES)
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/crash")], "box")
        self.assertEqual(S.LANE_ROUTES["/crash"], "box")
        for path in ("/crash", "/crash/seen", "/report"):
            [route] = [r for r in S.ROUTES if getattr(r, "path", None) == path]
            self.assertEqual(route.methods, {"POST"}, path)


class Board(E.Board):
    def setUp(self):
        super().setUp()
        S._crashes.clear()
        self.addCleanup(S._crashes.clear)
        # the lane's folder is the one the pill's name comes from
        patch = mock.patch.dict(S._LANE_DIRS, {"facilitator": "/Users/fixture/facilitator"})
        patch.start()
        self.addCleanup(patch.stop)

    async def crash(self, body, box="m1", page=False):
        ask = self.page if page else self.agent
        return await ask("POST", "/crash", "box=" + box, json.dumps(body).encode())

    async def readings(self):
        _, desk = await self.page("GET", "/state")
        _, phone = await E.ask(self.app, "GET", "/m/state", "", headers=E.PAGE_READ, server=E.PHONE)
        self.assertEqual(desk["crashes"], phone["live"]["crashes"])
        return desk["crashes"]

    def test_a_crash_is_the_operators_alone_and_both_pages_read_it_with_the_approved_words(self):
        async def go():
            body = {"restartable": True, "why": "", "agent": "claude", "error": "the agent's program ended (exit 1)",
                    "lines": "Error: boom"}
            self.assertEqual((await self.crash(body, page=True))[0], 403)
            self.assertEqual((await self.crash(body, box="m404"))[0], 400)
            for bad in ({}, {"restartable": "yes"}, {"restartable": True, "why": 5}, {"restartable": True, "lines": 5}):
                self.assertEqual((await self.crash(bad))[0], 400, bad)
            self.assertEqual(await self.readings(), [])
            disk = self.saved()["rev"]
            line = E.Line(self.app)
            first = await line.first()
            status, said = await self.crash(body)
            self.assertEqual((status, said["ok"]), (200, True))
            rang = await line.until(lambda: line.data[-1][1]["quiet"] != first["quiet"], 0.3)
            await line.close()
            self.assertTrue(rang, "the pages were not told at once")
            self.assertEqual(self.saved()["rev"], disk, "a crash saved the board")
            [notice] = await self.readings()
            self.assertEqual(notice["text"], RESTARTING)
            self.assertEqual((notice["box"], notice["project"], notice["restartable"]), ("m1", "facilitator", True))
            self.assertEqual(notice["report"], {"step": "agent stopped unexpectedly: claude", "reason": RESTARTING,
                                                "error": "the agent's program ended (exit 1)", "lines": "Error: boom"})
        self.run_(go())

    def test_the_pop_up_names_the_project_as_its_pill_does_by_its_folder(self):
        with S._lock:
            S._box("m3")["project"] = "scratchy"
            self.assertEqual(S._lane_name("scratchy"), "scratchy", "a lane with no folder is named by its id")
            S._state["projects"] = [{"id": "scratchy", "name": "Not what the pill reads", "dir": "/Users/fixture/scratch/"}]
            self.assertEqual(S._lane_name("scratchy"), "scratch")
        async def go():
            await self.crash({"restartable": True, "agent": "claude"}, box="m3")
            [notice] = await self.readings()
            self.assertTrue(notice["text"].startswith('Your agent for scratch stopped unexpectedly while working on "Third card".'),
                            notice["text"])
        self.run_(go())

    def test_not_restartable_names_the_reason_and_the_one_step_that_fixes_it(self):
        async def go():
            cases = [
                ("sign-in", "claude", SIGNED_OUT),
                ("sign-in", "codex", "Your agent for facilitator stopped and couldn't be restarted: Codex isn't signed "
                                     "in with ChatGPT. Sign in to Codex with ChatGPT, and Facilitator will start it again."),
                ("program", "codex", "Your agent for facilitator stopped and couldn't be restarted: Codex's program "
                                     "won't start. Send a new message on the card, and Facilitator will try to start "
                                     "it again."),
                ("download", "claude", "Your agent for facilitator stopped and couldn't be restarted: Facilitator "
                                       "couldn't download Claude Code. Check your internet connection, then send a "
                                       "new message on the card."),
                ("limit", "claude", "Your agent for facilitator stopped and couldn't be restarted: your Claude plan's "
                                    "usage limit is reached. Send a new message on the card once the limit resets, "
                                    "and Facilitator will start it again."),
                ("again", "claude", 'Your agent for facilitator stopped and couldn\'t be restarted: it stopped a second '
                                    'time while working on "First card". Send a new message on the card, and '
                                    "Facilitator will start it again."),
                ("what", "", "Your agent for facilitator stopped and couldn't be restarted: the agent couldn't be "
                             "started again. Send a new message on the card, and Facilitator will try to start it again."),
            ]
            for n, (why, agent, words) in enumerate(cases):
                await self.crash({"restartable": False, "why": why, "agent": agent})
                [notice] = await self.readings()        # the agent's later notice replaces its earlier
                self.assertEqual(notice["text"], words)
                self.assertFalse(notice["restartable"])
                if n == 0:
                    self.assertEqual(notice["report"]["step"], "agent could not be restarted (sign-in): claude")
                # none of the app's words mention the terminal or a command
                self.assertNotRegex(notice["text"], r"terminal|install\.sh|run |auth login")
        self.run_(go())

    def test_a_gemini_notice_of_kind_own_gets_the_drafted_words_and_the_agents_name(self):
        # the words are a draft, each in one named constant (server.py CRASH_OWN_REASON and CRASH_OWN_FIX)
        async def go():
            await self.crash({"restartable": False, "why": "own", "agent": "gemini"})
            [notice] = await self.readings()
            self.assertEqual(notice["text"], "Your agent for facilitator stopped and couldn't be restarted: "
                             "%s isn't installed on this Mac or is too old. Install or update it (in Terminal: "
                             "agy update), then send a new message on the card." % S.GEMINI_NAME)
            self.assertEqual(notice["report"]["step"], "agent could not be restarted (own): gemini")
            # an agent the board does not know is still "the agent", and the other two read as before
            await self.crash({"restartable": False, "why": "own", "agent": "other"})
            [notice] = await self.readings()
            self.assertIn("the agent isn't installed on this Mac or is too old", notice["text"])
        self.run_(go())
        # the board's name and the operator's are the same words, and the operator sends the name of any agent it knows
        import agents
        self.assertEqual(S.GEMINI_NAME, agents.GEMINI_NAME)
        self.assertEqual(S.CRASH_AGENTS["gemini"], agents.KNOWN["gemini"]["label"])
        self.assertEqual(lanes.CRASH_WHY["own"], "own")
        self.assertEqual(lanes.START_STEPS["own"], "program")

    def test_a_gemini_notice_of_kind_sign_in_gets_the_drafted_words_and_claudes_and_codexs_stay(self):
        # the words are a draft, each in one named constant (server.py CRASH_WHY, CRASH_SIGNED_OUT_FIX)
        async def go():
            await self.crash({"restartable": False, "why": "sign-in", "agent": "gemini"})
            [notice] = await self.readings()
            self.assertEqual(notice["text"], "Your agent for facilitator stopped and couldn't be restarted: "
                             "%s isn't signed in. Sign in to it (in Terminal: agy), then send a new message on "
                             "the card." % S.GEMINI_NAME)
            self.assertEqual(notice["report"]["step"], "agent could not be restarted (sign-in): gemini")
            self.assertFalse(notice["restartable"])
            await self.crash({"restartable": False, "why": "sign-in", "agent": "claude"})
            [notice] = await self.readings()
            self.assertEqual(notice["text"], SIGNED_OUT)
        self.run_(go())
        self.assertEqual(lanes.CRASH_WHY["sign-in"], "sign-in")
        self.assertEqual(lanes.START_STEPS["sign-in"], "sign-in")

    def test_a_later_notice_for_the_same_agent_replaces_the_earlier_and_another_agents_stays(self):
        async def go():
            with S._lock:
                S._box("m3")["project"] = "other"      # a second project's agent
            await self.crash({"restartable": True, "agent": "claude"})
            await self.crash({"restartable": True, "agent": "claude"}, box="m3")
            # the agent could not be restarted after all: the earlier "is restarting it" is no longer true
            _, said = await self.crash({"restartable": False, "why": "sign-in", "agent": "claude"}, box="m1")
            shown = await self.readings()
            self.assertEqual([(c["project"], c["restartable"]) for c in shown], [("other", True), ("facilitator", False)])
            self.assertEqual(shown[1]["id"], said["id"])
            self.assertEqual(shown[1]["text"], SIGNED_OUT)
        self.run_(go())

    def test_ok_on_either_page_takes_it_off_both_and_an_old_one_is_not_shown(self):
        async def go():
            with S._lock:
                S._box("m2")["project"] = "other"      # two projects' agents keep a notice each
            await self.crash({"restartable": True})
            _, said = await self.crash({"restartable": True}, box="m2")
            first, second = await self.readings()
            self.assertEqual((await self.page("POST", "/crash/seen", "id=" + str(first["id"])))[0], 200)
            self.assertEqual([c["id"] for c in await self.readings()], [second["id"]])
            # the phone's OK, through its own door
            status, _ = await E.ask(self.app, "POST", "/crash/seen", "id=" + str(second["id"]), headers=E.PAGE_WRITE,
                                    server=E.PHONE)
            self.assertEqual(status, 200)
            self.assertEqual(await self.readings(), [])
            # another site's page cannot
            await self.crash({"restartable": True})
            [third] = await self.readings()
            status, _ = await self.agent("POST", "/crash/seen", "id=" + str(third["id"]))
            self.assertEqual(status, 403)
            self.assertEqual(len(await self.readings()), 1)
            with mock.patch.object(S, "CRASH_SHOWN", 0.2):
                time.sleep(0.3)
                self.assertEqual(await self.readings(), [])
        self.run_(go())

    def test_a_reply_that_says_a_failure_carries_its_report_until_the_next_reply(self):
        async def go():
            await self.claim()
            status, _ = await self.agent("POST", "/reply", "box=m1&report=agent+start%3A+sign-in&error=not+signed+in",
                                         b"Claude Code is not signed in.")
            self.assertEqual(status, 200)
            _, desk = await self.page("GET", "/state")
            _, phone = await E.ask(self.app, "GET", "/m/state", "", headers=E.PAGE_READ, server=E.PHONE)
            card = lambda reading: next(b for b in reading["boxes"] if b["id"] == "m1")  # noqa: E731
            want = {"step": "agent start: sign-in", "error": "not signed in"}
            self.assertEqual(card(desk)["replyReport"], want)
            self.assertEqual(card(phone)["replyReport"], want)
            self.assertNotIn("replyReport", next(b for b in desk["boxes"] if b["id"] == "m2"))
            # a reply that is not the lane's agent's carries none
            status, _ = await self.page("POST", "/reply", "box=m2&report=x&error=y", b"A page's words.")
            _, desk = await self.page("GET", "/state")
            self.assertNotIn("replyReport", next(b for b in desk["boxes"] if b["id"] == "m2"), status)
            await self.page("POST", "/send", "box=m1", b"Try again")
            await self.agent("GET", "/wait", "project=facilitator&timeout=2&agent=claude")
            await self.agent("POST", "/reply", "box=m1", b"Started now.")
            _, desk = await self.page("GET", "/state")
            self.assertNotIn("replyReport", card(desk))
        self.run_(go())


class Operator(unittest.TestCase):
    def client(self):
        client = acp.Client(["true"], "/")
        client.session_id = "s1"
        return client

    @staticmethod
    def update(client, **update):
        client._on_update({"sessionId": "s1", "update": update})

    @staticmethod
    def task(client, session="s1", **message):
        client._dispatch({"jsonrpc": "2.0", "method": acp.RAW_SDK,
                          "params": {"sessionId": session, "message": dict(message, type="system")}})

    @staticmethod
    def names(client):
        return [one["name"] for one in client.subagents()]

    def test_the_subagents_running_are_kept_by_the_exact_id_that_started_each_until_each_ends(self):
        c = self.client()
        self.update(c, sessionUpdate="tool_call", toolCallId="a1", title="Check the docs", status="in_progress",
                    rawInput={"description": "Check the docs"}, _meta={"claudeCode": {"toolName": "Agent"}})
        self.task(c, subtype="task_started", task_id="ta1", tool_use_id="a1", run_id="r1", description="Check the docs",
                  subagent_type="general-purpose", is_backgrounded=False)
        self.task(c, subtype="task_started", task_id="tt1", tool_use_id="t1", run_id="r2", description="Older task",
                  subagent_type="general-purpose", is_backgrounded=True)
        # a command's task is no subagent's, and neither is one a subagent started
        self.task(c, subtype="task_started", task_id="tb1", tool_use_id="b1", run_id="r3", description="npm test",
                  task_type="local_bash", is_backgrounded=True)
        self.task(c, subtype="task_started", task_id="tn1", tool_use_id="n1", run_id="r4", description="Inner",
                  subagent_type="general-purpose", parent_task_id="ta1")
        self.update(c, sessionUpdate="tool_call", toolCallId="sp", title="spawnAgent", status="completed",
                    rawInput={"receiverThreadIds": ["th1"], "prompt": "Read the logs"})
        self.assertEqual(self.names(c), ["Check the docs", "Older task", "Read the logs"])
        # each is named by its ID, which the crash message gives the agent: a Claude subagent's task, a Codex one's thread
        self.assertEqual([(one["id"], one["path"]) for one in c.subagents()],
                         [("ta1", None), ("tt1", None), ("th1", None)])
        # the command's end, and the Agent call's own tool call ending, end no subagent
        self.task(c, subtype="task_notification", task_id="tb1", tool_use_id="b1", run_id="r3", status="completed")
        self.update(c, sessionUpdate="tool_call_update", toolCallId="a1", status="completed",
                    _meta={"claudeCode": {"toolName": "Agent"}})
        self.assertEqual(self.names(c), ["Check the docs", "Older task", "Read the logs"])
        self.task(c, subtype="task_updated", task_id="ta1", run_id="r1", patch={"status": "completed"})
        self.update(c, sessionUpdate="tool_call_update", toolCallId="w", status="completed",
                    rawInput={"agentThreadId": "th1", "activityKind": "completed"})
        self.assertEqual(self.names(c), ["Older task"])
        # another session's messages are not this one's
        self.task(c, session="other", subtype="task_notification", task_id="tt1", tool_use_id="t1", run_id="r2",
                  status="completed")
        self.assertEqual(self.names(c), ["Older task"])
        self.task(c, subtype="task_notification", task_id="tt1", tool_use_id="t1", run_id="r2", status="completed")
        self.assertEqual(self.names(c), [])

    def test_the_agent_is_told_why_its_program_stopped_and_the_workers_it_lost_with_their_ids_and_what_to_do(self):
        claim = {"box": "m1", "title": "stt", "messages": ["fix it"]}
        # a name alone is how a record an earlier operator left names one
        lost = [{"name": "Check the docs", "id": "ta1"}, "Read the logs"]
        text = cards.crash_text(claim, "exit 1: Error: boom", lost)
        self.assertTrue(text.startswith(cards.prompt_text(claim) + "\n\n"))
        self.assertIn("Your last turn on this card ended because the agent's program stopped (exit 1: Error: boom). "
                      "Check what you already did, such as files, branches and posts, before redoing anything, "
                      "then carry on.", text)
        tail = text.split("then carry on.\n\n", 1)[1]
        self.assertEqual(tail, "These workers were running when it stopped, and stopped with it:\n\n"
                               "- Check the docs (agent ID ta1)\n"
                               "- Read the logs (its agent ID is in the result of the call that started it)\n\n"
                               + cards.CUT_OFF_RULES["claude"] % (cards.CARRY_ON, cards.NEW_WORKER))
        self.assertIn("with the SendMessage tool, with to set to its agent ID", tail)
        self.assertNotIn("workers", cards.crash_text(claim, "exit 1"))
        # Codex's are named by their paths and carried on with followup_task
        codex = cards.crash_text(claim, "exit 1", [{"name": "counter", "id": "T1", "path": "/root/counter"}], "codex")
        self.assertIn("- counter (path /root/counter)", codex)
        self.assertIn("with followup_task, to its path", codex)
        self.assertNotIn("SendMessage", codex)

    def test_the_reason_is_said_by_the_exit_status_and_the_last_words(self):
        self.assertEqual(lanes._crash_reason("the agent's program ended (exit 1): Error: boom"), "exit 1: Error: boom")
        self.assertEqual(lanes._crash_reason("the agent's program ended (exit -9)"), "exit -9")
        self.assertEqual(lanes._crash_reason("the agent's program ended"), "its connection closed with no exit status")
        self.assertEqual(lanes._crash_reason("something else"), "something else")


class Cause(unittest.TestCase):
    """The words the agent is told after a stop name what stopped it, and say Facilitator quit only for a real quit."""

    def test_a_real_quit_keeps_the_words_facilitator_quit(self):
        self.assertEqual(cards.cause_words(None), "Facilitator quit")
        self.assertEqual(cards.cause_words(""), "Facilitator quit")
        text = cards.workers_cut_off_text("c1", [{"name": "alpha", "id": "x1"}], "claude", held_open=True)
        self.assertIn("Facilitator quit while workers you started for card c1 were running", text)
        self.assertIn("Facilitator is open again:", text)
        self.assertIn(cards.CARRY_ON, text)
        self.assertEqual(text, cards.workers_cut_off_text("c1", [{"name": "alpha", "id": "x1"}], "claude",
                                                          held_open=True, cause=cards.QUIT))

    def test_a_dropped_connection_is_named_for_the_agents_own_server(self):
        said = "the agent refused: Internal error: API Error: Can't reach the API server \u2014 check your internet or DNS (ENOTFOUND)"
        cause = cards.cause_words(said, "claude")
        self.assertEqual(cause, "the agent stopped because the connection to Anthropic's server was lost")
        self.assertEqual(cards.cause_words(said, "codex"), "the agent stopped because the connection to OpenAI's server was lost")
        for text in (cards.workers_cut_off_text("c1", [{"name": "alpha", "id": "x1"}], "claude", held_open=True, cause=cause),
                     cards.workers_cut_off_text("c1", [{"name": "alpha"}], "claude", gone=True, cause=cause),
                     cards.workers_paragraph([{"name": "alpha", "id": "x1"}], "claude", cause),
                     cards.workers_paragraph([{"name": "alpha", "id": "x1"}], "codex", cause)):
            self.assertNotIn("Facilitator quit", text)
            self.assertNotIn("the quit", text)
            self.assertIn("the connection to", text)
        self.assertIn("Your agent is running again:", cards.workers_cut_off_text("c1", [], "claude", cause=cause))

    def test_workers_a_network_drop_stopped_while_the_agent_lived_on_are_told_the_connection_is_back(self):
        workers = [{"name": "alpha", "id": "a1", "card": "m5", "call": "toolu_w1"}]
        text = cards.workers_cut_off_text("m5", workers, "claude", cause=cards.NETWORK_CUT)
        self.assertEqual(cards.NETWORK_CUT, "the connection to Anthropic's server was lost")
        self.assertTrue(text.startswith(
            "This message is from Facilitator's operator, not from a card. The connection to Anthropic's server was "
            "lost while workers you started for card m5 were running, which stopped them part-way. The connection is "
            "back:\n\n- alpha (agent ID a1)\n\nFor each worker in the list:\n"), text)
        self.assertIn('with the SendMessage tool, with to set to its agent ID: "The connection to Anthropic\'s server '
                      'was lost while you were working, which stopped you part-way. Your last step may have run '
                      'partly or not at all, so check what it did before you run it again. Then carry on with your '
                      'task."', text)
        self.assertIn('this added: "A worker on this job was stopped part-way when the connection to Anthropic\'s '
                      'server was lost. Check what it left (its branch, files and commits) and carry on from there '
                      'instead of starting over."', text)
        self.assertTrue(text.endswith(cards.CUT_OFF_END % "m5"), text)
        # the agent never stopped, and nothing quit
        for words in ("Facilitator quit", "Facilitator is open again", "Your agent is running again", "the quit"):
            self.assertNotIn(words, text)
        # a worker with no ID recorded is still named, and the rules are the same
        self.assertIn("- alpha (its agent ID is in the result of the call that started it)",
                      cards.workers_cut_off_text("m5", [{"name": "alpha"}], "claude", cause=cards.NETWORK_CUT))

    def test_the_handoff_form_of_the_message_still_works_for_workers_a_network_drop_stopped(self):
        workers = [{"name": "alpha", "id": "a1", "card": "m5"}]
        handoff = ([("alpha", "m5", "/handoffs/worker-alpha.md", False)], "20261127", 10)
        text = cards.workers_cut_off_text("m5", workers, "claude", cause=cards.NETWORK_CUT, handoff=handoff)
        self.assertIn("The connection to Anthropic's server was lost while workers you started for card m5 were "
                      "running, which stopped them part-way. The connection is back:\n\n- alpha (agent ID a1)", text)
        self.assertIn("This conversation is due for a handoff", text)
        self.assertIn("/handoffs/worker-alpha.md", text)
        self.assertIn("The connection to Anthropic's server was lost while you were working, which stopped you "
                      "part-way.", text)
        self.assertTrue(text.endswith(cards.CUT_OFF_HANDOFF_END), text)
        for words in ("Facilitator quit", "Your agent is running again", "the quit"):
            self.assertNotIn(words, text)
        # the paragraph inside a card's hand-over keeps its own words for a cause
        self.assertIn("The connection to Anthropic's server was lost while you were working",
                      cards.workers_paragraph(workers, "claude", cards.NETWORK_CUT))

    def test_a_program_that_stopped_and_any_other_failure_are_named(self):
        self.assertEqual(cards.cause_words("the agent's program ended (exit 1): Error: broke"),
                         "the agent's program stopped (exit 1: Error: broke)")
        self.assertEqual(cards.cause_words("the agent refused: Internal error: something broke"),
                         "the agent failed (the agent refused: Internal error: something broke)")
        claim = {"box": "c1", "title": "T", "messages": ["hi"]}
        crash = cards.crash_text(claim, "exit 1: Error: broke", [], "claude", cards.cause_words(
            "the agent's program ended (exit 1): Error: broke"))
        self.assertIn("Your last turn on this card ended because the agent's program stopped (exit 1: Error: broke). "
                      "Check what you already did", crash)
        self.assertEqual(crash, cards.crash_text(claim, "exit 1: Error: broke", [], "claude"))
        failed = cards.crash_text(claim, "x", [{"name": "alpha", "id": "x1"}], "claude", cards.cause_words("boom"))
        self.assertIn("ended because the agent failed (boom). Check what you already did", failed)
        self.assertNotIn("Facilitator quit", failed)
        self.assertIn("The agent failed (boom) while you were working", failed)

    def test_a_program_that_ended_is_named_so_whatever_its_last_words_say(self):
        said = "the agent's program ended (exit 1): Error: Connection closed"
        self.assertEqual(cards.cause_words(said), "the agent's program stopped (exit 1: Error: Connection closed)")

    def test_a_card_given_up_on_is_answered_with_the_reason(self):
        text = cards.give_up_text("the agent refused: Internal error: something broke", 2)
        self.assertEqual(text, "The agent stopped on this card 2 times in a row, so Facilitator stopped handing it "
                               "over. The last time, the agent failed (the agent refused: Internal error: something "
                               "broke). Write on the card to try again.")

    def test_the_note_for_a_turn_sent_again_after_a_network_drop(self):
        self.assertEqual(cards.network_text("Card c1: T"), "Card c1: T\n\n" + cards.NETWORK_NOTE)
        self.assertIn("Check what you already did", cards.NETWORK_NOTE)


if __name__ == "__main__":
    unittest.main()
