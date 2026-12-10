"""A client for an agent that speaks ACP (the Agent Client Protocol), written by
hand with the standard library so it runs on python3 3.7 and newer.

ACP is JSON-RPC 2.0 over the agent program's standard input and output, one
message per line. This client starts the program in a process group of its
own with a clean environment, talks to it from a reader thread, and offers
the few steps the operator needs:

    client = Client(argv, cwd, env_extra)
    client.start()
    client.initialize()
    client.new_session("/an/absolute/folder")
    client.set_model("haiku")
    client.set_mode("auto")                 # the mode the agent is in after, which may differ
    client.set_option("thought_level", "xhigh")
    turn = client.prompt("a message")      # turn.stop_reason, turn.messages
    client.close()

The session's mode is tracked from the agent's answers and its updates
(current_mode_update, and config_option_update for the mode option), since
session/set_mode answers nothing and the agent may put the session in another
mode than the one asked for: the Claude agent puts a session asked for "auto"
in "acceptEdits" when the model does not support auto mode, says so with
current_mode_update, and writes a quoted line of its own beginning
AUTO_UNAVAILABLE into the conversation, which no Turn keeps.

A conversation the agent already holds is picked up again after the program
was ended and started anew (resume_session): with session/resume when the agent
offers it, which sends no history, else with session/load, which sends the
whole history back as session/update messages; those are read, and neither the
callback nor any turn sees them: they are thrown away, or handed one by one to
the history sink resume_session is given, which a read-back of the conversation
uses (way_back says which the agent offers). An agent that no longer knows the conversation answers with ACP's
Resource not found error (NOT_FOUND), which both the Claude agent and Codex
give for an unknown session; not_found says whether a refusal was that one.

A request the agent refused is an AcpError that keeps the error's code, its data
(when an object) and its own message (said). plan_used_up says whether such an
error is that agent's own usage-limit error, the one definite sign that its plan
has run out: Claude Code's (code -32603, the message "Internal error: " and then
one of the Claude SDK's usage-limit phrases, CLAUDE_LIMIT_PREFIXES) or Codex's
(code -32603, usageLimitExceeded in the data). A rate limit, any other error and
a full bar on the home page are not.

A session can be opened, or picked up again, with folders beside its own
(directories: ACP's additionalDirectories, absolute paths) when the agent
offers that at initialize (offers_directories): the Claude agent passes them
to Claude Code as working folders (its --add-dir), and Codex's adapter adds
them to the writable folders of its workspace-write sandbox.

A prompt can also be sent without waiting for its turn to end (start_prompt),
which is how the operator hands a second card to an agent whose first turn is
still open: the Claude agent queues the prompt and, if the first turn is only
held open for a worker it started (a client that does not take background
subagents, below), ends that turn first. The agent works its
prompts in the order they were sent, so what it streams belongs to the oldest
turn that has not ended. Each piece of the agent's message that comes for that
turn (an agent_message_chunk with text; never its thinking, a tool call, or its
own line about the mode) is told to on_words with the turn's tag as it comes,
on the reader thread, which is how the operator tells the board the agent is
writing (lanes.py).

It tells the agent it offers no file reading, file writing or terminals, so
the agent does its own file work and runs its own commands. A request from
the agent for permission (session/request_permission) is not answered at
once: it is kept, with its tool call and its options in the agent's order,
and handed to on_permission off the reader thread, in the order the requests
came (Request). It is answered with answer_permission(id, optionId); cancel()
sends session/cancel and then answers every request still open "cancelled",
as ACP asks of a client that cancels (the Claude agent withdraws its own
request first, with $/cancel_request). A $/cancel_request from the agent, or
its program ending, drops a request. A request that offers no option is
answered "cancelled", the only answer it leaves.

A step that auto mode blocked (the Claude agent's tool_call_update with
status failed, and either _meta.claudeCode.toolResponse.decisionReasonType
"classifier" or a _meta.claudeCode.nonExecutionKind starting "automode") is
counted once per tool call, since two updates come for each and the first can
go missing: its title is the one the call's own tool_call gave, its reason the
words after "Permission denied: ". A step Codex's Auto review blocked is its
review's own tool call (an id starting "guardian_assessment:") ending failed:
its title is the review's "Action:" line, its reason the "Rationale:" line.
Either goes to the oldest open turn's blocked list, or to on_blocked when no
turn is open (the Claude agent can start work of its own after a background
task ends; a step of such a cycle names it, "cycle"). A turn marks the steps a
post showed already (Turn.show: the stopped reply of a request for an OK lists
the steps blocked before it), so its own reply lists only those blocked after
(Turn.unshown).

A step the agent started in a turn can end after that turn closed: a
background command, or a subagent. The agent then reports a tool call ending
(completed or failed) with no prompt open, which goes to on_late with the tag
of the turn the step was started in (a subagent's end names its thread, which
the call that started it named), or None when that turn is not known.

What the client counts as running is the agent program's own word. Claude Code's list of
every live task (background_tasks_changed, which the SDK says a consumer replaces its set
with, so a missed end cannot wedge a count) holds each worker, running or waiting (PAUSED),
and each task a worker started, by parent_task_id; a task flagged ambient is no activity and
is never counted, nor is a task whose start says so. reconcile compares the counts with the
newest list at every list and before every decision the operator makes (going off, a handoff's
safe moment, the lists of cards at work, the record, the quiet word): a worker the list holds
nothing of for WAKE_GAP seconds has ended (the gap covers the wake of a waiting worker whose
last command ended, which Claude Code lists only once the new run starts, so it only ever makes
work count longer), a subagent it holds that no start message named counts from now, after
LIVE_GAP, and each correction is one line to on_correction naming its source. A list is late,
and counts nothing, only for a run that sorts before the last one that ended (the SDK's run ids
sort in the order the runs opened) or for the last one when Claude Code's own end message said
it ended; a run the operator ended only by its own reading, a hand-back (WAKE_GAP) or the list's
absence, counts again once the list holds it past the gap, on the card of the run that ended.
One task is one entry: a run that starts replaces any other entry of its task. The main thread's state
(session_state_changed) closes what a lost message left open: idle ends a cycle whose
result never came, the placeholder results kept for it and the tool calls that never reported
an end, and a request for an OK that Claude Code said it waited on, and no longer does, is
closed (withdrawn). The agent's own background commands and monitors count while the list holds
them (own_tasks), tied to the card of the call that started them. The start and end messages
below only say which card a task is for and what is posted; a waiting worker is also ended by
any end of it that is not the repeat of the one that paused it. For Codex, a collab call's
agentsStates show each child it names: one shown ended is ended, and one shown running
counts, which a call that only names an ended child (a wait, a close) never starts again. The
process tree stays for what no list holds (group_check).

The client keeps the subagents running now (subagents), each by an exact id,
never by matching a tool's name or a line of text: a Claude subagent by the id
of the Agent call that started it, a Codex one by its thread. The Claude agent
names them in messages of Claude Code's own that it passes on as they come
(RAW_SDK, the session option emitRawSDKMessages asking for SDK_MESSAGES, which
the operator opens each session with): a subagent's task starts (task_started,
naming its task, the call that started it, its run and whether it runs in the
background), may move to the background (task_updated), and ends
(task_notification, or a task_updated whose status is an end; whichever comes
first). A task that is no subagent's (a background command's) is never kept,
so its end never ends a subagent's entry, and two subagents' ends each name
their own call. A subagent another subagent started is its starter's business
and not kept. A Codex call naming the threads it hands work to
(receiverThreadIds) starts a subagent on each thread, named by the call's
prompt, which runs until an update names that thread (agentThreadId) as ended.
The same entries serve the operator twice: the ones running are named to the
conversation it picks up again after its program stopped (lanes.py, a crash),
and the workers among them (below) are followed to their ends.

An agent whose entry names subagent_call (Gemini's agy, invoke_subagent) tells no start or
end of a subagent: only the tool call that starts one, completed at once, with no id of the
subagent's. Such a call starts a subagent (kind agy), kept by the call's own id and named by
the code name its brief (rawInput.Prompt) opens with, else its Role, tagged by the turn the
call was started in, and told to on_subagent and on_worker as a Codex one is. agy keeps the
turn that waited for it open until it reports back, so the answer to the last prompt open
ends every one (_agy_ended): completed, killed when the turn was cancelled, failed when the
agent refused; an answer given while a later prompt was open (agy cut the turn short for it)
and the program's end end none. A step of a subagent's own carries the id "<its uuid>:<call
id>", and the uuid is learned from the first such step when exactly one subagent has none yet
(_agy_key): a request or a blocked step is then its own, else it stays the agent's. A call a
subagent makes is its starter's business, as a Claude subagent's below one is.

A client made with background_subagents declares, at initialize, that it takes
background subagents (BACKGROUND_SUBAGENTS_META): the Claude agent then answers
a prompt as soon as the model is done writing, while a subagent it started in
the background goes on, where it would otherwise hold its answer until every
such subagent ended. Each subagent the agent itself started is told to
on_subagent as it begins, in the foreground or the background, before
on_worker (the operator asks the board then which card the agent named for it,
lanes.py). A subagent that runs in the background is a worker: tied to the
tag of the turn its Agent call was started in (or to the cycle open then,
below), told to on_worker once it runs in the background, and to
on_worker_end with its status and run when it ends. Every update a subagent
makes is stamped with the call that started it (_meta.claudeCode.
parentToolUseId), which the client keeps for each tool call (a later update of
the same call can come without it): a subagent's own words never count as the
agent's, and a permission request (Request.worker) or a blocked step (its
"worker") from a tool call of a worker, or of a subagent below one, names that
worker. When background tasks end, Claude Code runs a model cycle of its own
with no prompt open: for such a client, what the agent writes and does then is
a Cycle, from its first update until the result that ends it (a client that
does not take background subagents keeps no cycles, since no result would end
one), which names the run of the task
whose end started it (the result's origin, kind task-notification, runId), or,
for the cycle that hands a finished subagent's report back to the agent (origin
kind peer, handback, senderTaskId), that subagent's task, whose last run's end
it answers (handed_back). A hand-back is no end of a run that began after the result
before it, and an end message naming a run that sorts before the one counted (or
waiting) is that earlier run's end: neither ends a later run (_ended_cycle, _task).
Several things answered by one model call (ends, prompts) come with one result
each, all but the last a placeholder (num_turns 0) that comes before the cycle:
the cycle's runs are each of the ends' placeholders' too. The result that ends
the model call, whatever its origin, takes those runs, so none is left over for
a later cycle, which may be for another card. The cycle goes to on_cycle. A
prompt sent while a cycle is open waits in Claude Code's queue, so what comes
meanwhile is still the cycle's: its words, a subagent it starts, a request it
makes (_taken_in). The cycle's result says what happened: one that took the
prompt in (took_prompt: it names the prompt, user_message_uuids) means Claude
Code folded the prompt into the cycle, whose words are then the turn's, and the
cycle goes to on_cycle as taken by that turn (Cycle.taken), with no words; any
other ends the cycle on its own, and the prompt's turn comes next. A result that
ends background tasks' cycle while a turn is open names runs that turn took in,
and goes to on_cycle as a cycle taken by that turn, with no words, as does a
prompt's result that ends a model call whose placeholders answered ends. A
cycle that sent nothing before a prompt went is not seen until its result, so
its words go to the prompt's turn meanwhile: a result that ends background
tasks' cycle, did not take the prompt in, and finds that turn holding words
and no result of its own, takes those words back, and the cycle goes to
on_cycle with them, taken by no turn. A result whose origin names no run, a
placeholder's included, attributes nothing to any run; one whose model call
failed names no run, and leaves none over (failed_result: a result flagged an
error only because auto mode refused actions it could not check, and ran to
its end, is no failed call).

A worker that Claude Code reports completed while its list of live tasks holds a task
below it (parent_task_id) only waits on that work: its end is told to on_worker_end as
PAUSED, and the end of its later run, or of the run that paused it as killed, failed or
stopped, or the list's no longer holding it, is its real end.

Claude Code can also take several waiting prompts into one model turn, or a
prompt into a turn that runs; the Claude agent then answers each earlier
prompt end_turn as the next one is taken in, with no result of its own, and
the answer comes in the turns that go on. For such a client every turn knows
whether a result of Claude Code's came for it (Turn.resulted), and one answered
end_turn without one while later prompts were open keeps those prompts' turns
(Turn.folded_into), so the operator knows nothing in it answered its card.

The client also keeps what the operator needs to tell whether the agent is
quiet (Lanes: an agent goes off after QUIET_SECONDS with nothing running): the
tool calls seen starting whose end has not come (open_calls, a subagent's and a
background terminal's included; open_call_tags names the turn each was started in,
so a command that runs on after its turn is known for its card, which the card
list the operator tells the board is made of), when the last session/update came (idle_seconds),
and, for an agent whose background shells no list holds (group_check), the
processes below it (by parent process id, so a shell in a session of its own counts) that were not there when it was ready (mark_ready,
new_processes) and are its work. A process is work when the one at the head
of its branch is in a process group of its own, not the program's, and
started while one of the agent's commands ran: a tool call of
kind execute (the Claude agent's Bash) or of a tool in COMMAND_TOOLS, from
when the call was first seen to its end, COMMAND_SLACK seconds either side.
A process's head is found by going up from it while the parent is new and is
not a direct child of the program. Claude Code starts the shell of each command
in a session of its own, and starts what it runs for itself (an MCP server such
as docent, a language server such as sourcekit-lsp) in the program's own
group, whenever it likes, even seconds late, by chance inside a command's span.
So a branch whose head stays in the program's group, and everything that
helper starts at any time, is the agent's own and not work, whatever it is
and whenever it started; a command left running in the background, and
everything below it, is.
The times of the newest COMMANDS_KEPT commands are kept. open_call_details and
new_process_details say which calls and which processes those counts are made of
(id, tool, title, when each started, which worker it belongs to, each process's
command and parent), for the line the operator logs while a due handoff finds no
safe moment (Lanes, _say_what_blocks). close_session sends
session/close when the agent offers it.

Any other request from the agent is answered "method not found". The program's
standard error is kept, a tail of it only, for the sentences that say what went
wrong, and is never written anywhere whole.

The program is the client's own child on the Mac and on a server alike, started
in a process group of its own and talked to over the pipes the client opened, which no
other process can reach. Ending it (close) takes everything it started: the
processes below the program are read by parent process id before its input
closes, since a shell an agent started in a session of its own is outside the
program's group, and each is ended with it.

For the Claude agent a close first ends Claude Code, the adapter's own child
with what it started, by TERM sent to those pids alone (close(program_first),
end_program, _end_program), while the adapter's input is open and the adapter
has had no signal; only then does the close go on as above. The adapter, as it
shuts down, interrupts Claude Code, which takes that for a person's stop and
marks every background worker stopped by the person, so Claude Code refuses
later to carry one on; with Claude Code already gone nothing receives the
interrupt, and Claude Code's own handling of TERM marks no worker. So a quit
leaves its background workers able to carry on when the conversation is picked
up again (lanes.py, Workers)."""

import json
import os
import re
import signal
import subprocess
import threading
import time

import steps

PROTOCOL = 1
CLIENT_NAME = "facilitator-operator"
CLIENT_TITLE = "Facilitator operator"
# the version of Facilitator this operator belongs to, which Google asks an app to send truthfully
# (clientInfo, antigravity-cli issue 1708): the label the board's page shows, read from the page that sits
# beside this folder; "unknown" when it cannot be read, never a number that is not the app's
CLIENT_VERSION_FROM = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "index.html")
CLIENT_VERSION_LABEL = re.compile(rb'id="npversion">v(\d+\.\d+\.\d+)<')
CLIENT_VERSION_READ = 16 * 1024 * 1024      # bytes of the page read looking for the label
_client_version = []

# what the program may know of the caller, and no more: never a key, never the
# variables a Claude Code session sets for its own children. CODEX_HOME is the
# folder Codex keeps its sign-in and settings in, passed on only when it is set
KEEP = ("HOME", "USER", "LOGNAME", "PATH", "SHELL", "LANG", "TMPDIR", "CODEX_HOME")

STDERR_KEPT = 4000      # characters of the program's standard error kept
STDERR_SHOWN = 400      # and the most of them a message carries
TITLE_SHOWN = 300       # characters of a step's title that are kept, the rest marked cut
REASON_SHOWN = 200      # characters of the reason auto mode gave for blocking a step
COMMAND_KEPT = 8000     # characters of a step's command that are kept whole (the record says when it went on)
CALLS_KEPT = 500        # tool calls whose titles, and blocked steps whose ids, are remembered
PICK_UP_SECONDS = 120   # how long session/resume or session/load may take
NOT_FOUND = -32002      # ACP's Resource not found: the agent's answer for a session it does not know
METHOD_NOT_FOUND = -32601
DENIED = "Permission denied: "     # how the Claude agent's report of a blocked step begins
REVIEW = "guardian_assessment:"     # how the id of the tool call of a Codex Auto review begins
REVIEW_ACTION = "Action: "          # the lines of its text naming the step and the reason
REVIEW_REASON = "Rationale: "
REVIEW_SOURCES = ("shell ", "exec ")    # how Codex starts the action of a command, before the command
ENDED = ("completed", "failed")     # the statuses a tool call ends with
CLOSE_SECONDS = 5       # how long session/close may take
COMMAND_TOOLS = ("Monitor",)    # the Claude agent's tools besides Bash (kind execute) that start a process
COMMAND_SLACK = 2.0     # seconds either side of a command's tool call that a process it started may start in
COMMANDS_KEPT = 5000    # commands whose times are kept, the newest
# how the Claude agent's own line saying it put the session in Accept edits in place of
# auto mode begins (its session-mode.js, written as an agent message when the client
# does not take notices, as a blockquote paragraph: session-notices.js, transcriptBlock)
AUTO_UNAVAILABLE = "> **Auto mode unavailable:**"
# the whole last message an agent writes to post nothing: a turn whose last message is only this has no message
# (Turn.last_message), whichever card turn, reminder or message about work that ended it answers, for the Claude agent
# and for Codex. A turn with no text at all is a poorer way to say it: Claude Code (not the operator, the adapter or
# the board) answers a model call that wrote no text with a line of its own in the conversation, "[Your previous
# response had no visible output. Please continue and produce a user-visible response.]", and calls the model
# again, so what the agent writes after it is the turn's last message
NOTHING_TO_POST = "Nothing to post"
# that message as says_nothing reads it: the phrase and no other word, in any case; the marks an agent may wrap it in
# (the runbook shows it as `Nothing to post`; bold or quoted is the same) and a full stop after it add nothing
NOTHING_SAID = re.compile(r'[\s`*_"]*' + r"\s+".join(map(re.escape, NOTHING_TO_POST.split())) + r'[\s`*_".]*',
                          re.IGNORECASE)
# the Claude agent sends the plan limit its Claude Code reports as a usage_update's _meta
# "_claude/rateLimit" (the SDK's SDKRateLimitInfo). An ordinary event holds the windows under
# unifiedWindows: five_hour, seven_day and seven_day_overage_included (the one Claude Code
# calls the Fable limit), each there only when the API's answer carried that window's
# headers (one can come alone, and a window the plan does not have never comes: Ultra has
# no five_hour), each {utilization (a fraction, 0 or more, above 1 once usage runs past the
# window's cap, written capped at 100), resetsAt (seconds since 1970)}; the top-level
# utilization is there only while Claude Code warns about one window, so it is not read.
# The home page's box reads them as used_percentage from 0 to 100 and resets_at in seconds
# (app/limits.py).
RATE_LIMIT_META = "_claude/rateLimit"
LIMIT_WINDOWS = ("five_hour", "seven_day", "seven_day_overage_included")
WEEKLY_WINDOW = "seven_day"
FABLE_WINDOW = "seven_day_overage_included"      # the weekly Fable limit, which only a conversation on Fable draws on
# kept with a window, other than the weekly one, when an update that came after the
# window's reset time had passed carried the weekly window and not this one (left out,
# or null): the home page drops such a window (app/limits.py, settle)
LEFT_OUT = "left_out"
_limits_lock = threading.Lock()
EXIT_SECONDS = 5            # how long the program's exit status is waited for once its output has closed, or its
                            # input has broken: the pipe closes a moment before the system lets the program be reaped
STDERR_SECONDS = 1          # and how long its last error words are waited for after it has exited
TREE_LOOK = 0.25            # seconds between a close's looks for new processes below the program
CLOSE_GRACE = 4.0           # seconds a close gives the program and what it started after SIGTERM, before SIGKILL
PROGRAM_FIRST_GRACE = 3.0   # seconds an agent whose own program is ended before its adapter (end_program_first in
                            # agents.py) gives that program after SIGTERM, before SIGKILL
PROGRAM_KILL_WAIT = 1.0     # seconds that close then waits for what SIGKILL was sent to
# the log line for an agent's own program that needed SIGKILL before its adapter was ended
KILLED_FIRST = "an agent's own program did not end on TERM within %d seconds, so it was killed before its adapter was ended"
SAME_START = 3.0            # seconds either way two reads of a process's start time may differ and still be one process


# the activities of a Codex subagent's thread that end it
SUBAGENT_ENDS = ("completed", "failed", "errored", "interrupted", "cancelled", "shutdown")
# and those that start it, or start it again (followup_task on a subagent that ended or that this client never saw)
SUBAGENT_STARTS = ("started", "interacted")
# what the client tells of a worker (on_worker, on_worker_end): its name, the tag of the turn it belongs to, its
# task and run (a Claude worker's), the Agent call that first started it (call), its ID (a Claude worker's task, a
# Codex one's thread), its path (Codex) and its kind: "task" (Claude Code's) or "thread" (Codex's). handed is the
# time (wall clock) of the cycle that handed the worker's report back before Claude Code said the worker ended,
# else None. error is Claude Code's own words for a worker that ended failed (the end's error, or its notice's
# summary), else None: worker_network_lost reads them to tell a worker a dropped network killed
WORKER_INFO = ("name", "tag", "task", "run", "call", "id", "path", "kind", "prompt", "handed", "error")
# what a client that takes background subagents declares at initialize, in clientCapabilities' _meta: the
# Claude agent then answers a prompt when the model is done writing, while a background subagent it started
# goes on (its air-extension.js, clientSupportsAirCapability, which reads version and capabilities here;
# acp-agent.js, endsTurnsWithLiveSubagents)
BACKGROUND_SUBAGENTS_META = {"jetbrains": {"air": {"version": 1, "capabilities": ["backgroundSubagents"]}}}
# the Claude agent's notification carrying one of Claude Code's own messages (params: sessionId, message),
# sent for the messages its session option emitRawSDKMessages names: the starts, changes and ends of
# background tasks, and each result, which says what started the model cycle it ends (origin)
RAW_SDK = "_claude/sdkMessage"
SDK_MESSAGES = [{"type": "system", "subtype": "task_started"}, {"type": "system", "subtype": "task_updated"},
                {"type": "system", "subtype": "task_notification"}, {"type": "system", "subtype": "background_tasks_changed"},
                {"type": "system", "subtype": "session_state_changed"}, {"type": "result"}]
TASK_ENDS = ("completed", "failed", "killed", "stopped")     # a task's status once it has ended
TASK_ORIGIN = "task-notification"   # a result's origin kind when background tasks' ends started its cycle
HANDBACK_ORIGIN = "peer"            # and when Claude Code hands a finished subagent's report back (handback, senderTaskId)
# the origin kinds of a result of a model cycle Claude Code ran by itself, no prompt's (the Claude agent's
# result-end.js, AUTONOMOUS_RESULT_ORIGINS); such a result answers a prompt only when it names one it took in
# (user_message_uuid, user_message_uuids)
AUTONOMOUS_ORIGINS = ("task-notification", "peer", "coordinator", "observer", "observer-activity")
PAUSED = "paused"                   # how a worker's end is told when it only waits on background work of its own
LIVE_GAP = 1.0                      # seconds a live task may be missing from the client's workers before the list is
                                    # believed: a task that starts in the background joins the list just before its
                                    # task_started, which then names its call. It only ever makes a start come later
WAKE_GAP = 60.0                     # seconds a worker may be missing from Claude Code's newest list of live tasks before
                                    # the list is believed: when a waiting worker's last command ends, Claude Code wakes
                                    # it, and its new run is listed only once the wake has read the worker's
                                    # conversation and waited, up to 2 seconds, on MCP servers still connecting, and a
                                    # wake that fails is tried again; Claude Code gives a wake 60 seconds before it
                                    # takes it for stuck (its wakeRouter). It only ever makes work count longer
REQUIRES_ACTION = "requires_action"     # Claude Code's main-thread state while a request for a person's OK waits
SUBAGENT_RUNNING = ("running", "pendingInit")   # what Codex's agentsStates show of a child that is not ended
SUBAGENT_ENDS_SHOWN = ("completed", "interrupted", "errored", "shutdown", "notFound")   # and of one that is
SUBAGENT_RESUMES = ("resumeAgent", "sendInput", "followupTask")     # the Codex calls that carry an ended child on
AGY_WORKER_ID = re.compile(r"^([0-9a-fA-F]{8}-[0-9a-fA-F-]{27}):")  # the start of the id of a step an agy worker makes:
                                    # "<the worker's uuid>:<call id>" (the recording of Dec 6)
NESTING_MOST = 20                   # calls walked up from a tool call to the worker it belongs to
MAIN_SESSION = "main-session"       # the subagent_type of a main session Claude Code ran in the background: no subagent's


class AcpError(Exception):
    """Something went wrong talking to the agent; the message says what, in plain words.
    For a request the agent refused: code is the JSON-RPC error's code (else None), data its
    data when that is an object (else None), and said its own message when that is a string
    (else None), apart from the words this client puts before it ("the agent refused: ...").
    plan_used_up reads them."""

    def __init__(self, *args, code=None, data=None, said=None):
        super().__init__(*args)
        self.code = code
        self.data = data
        self.said = said


class AcpClosed(AcpError):
    """The agent's program has ended, or its pipe is gone."""


# What tells that agy (Gemini) has no sign-in to use: it answers session/new (and session/load and
# session/resume) with code -32000 and "Authentication required" (Google's ACP page; the recorder's signed-out
# stop). Read by code and words together, so no other -32000 is taken for it.
AUTH_REQUIRED = -32000
AUTH_REQUIRED_WORDS = "authentication required"


def sign_in_refused(error):
    """Whether error, a refused request of an agent, is the agent saying it is not signed in
    (AUTH_REQUIRED, "Authentication required"). A closed program, any other error and None are not."""
    if not isinstance(error, AcpError) or isinstance(error, AcpClosed) or error.code != AUTH_REQUIRED:
        return False
    return AUTH_REQUIRED_WORDS in str(error.said or error).lower()


# What tells that an agent's own plan has run out, read from the pinned adapters' installed code. Both
# answer a failed session/prompt with a plain JSON-RPC error, since the operator declares no AIR
# sessionFailure capability. Claude Code's (claude-agent-acp 0.116.0): code -32603 and the message
# "Internal error: " followed by Claude Code's own words, which for a usage limit start with one of the
# SDK's USAGE_LIMIT_ERROR_PREFIXES (sdk.d.ts line 11129 of claude-agent-sdk 0.3.337), copied exactly below;
# a pin change that alters that list is a one-line update here, and test_operator_acp.py fails whenever the
# pinned SDK is not the one named in CLAUDE_LIMIT_PREFIXES_CHECKED_SDK, so no pin moves without a re-check
# of the list. Its errorKind "rate_limit" alone is not
# definite, since a passing 429 gives it too. Codex's (codex-acp 2.13.0): code -32603 and, in the error's
# data, codexErrorInfo "usageLimitExceeded"; "rateLimitExceeded" is a separate, passing category. A full
# bar on the home page is no sign either: with usage credits an agent keeps working past it.
INTERNAL_ERROR = -32603
INTERNAL_ERROR_WORDS = "Internal error: "       # before the words of Claude Code's own in the Claude agent's error
CLAUDE_LIMIT_PREFIXES_CHECKED_SDK = "0.3.337"   # the claude-agent-sdk version the list below was last checked against
CLAUDE_LIMIT_PREFIXES = (
    "You've hit your",
    "You've reached your",
    "You're out of usage credits",
    "Your org is out of usage \u00b7 add funds to continue",
    "Your org is out of usage \u00b7 contact your admin",
    "Your seat type doesn't include usage credits",
    "Your seat type doesn't include usage",
    "Your usage allocation has been disabled by your admin",
    "Your group's usage limit is set to $0",
    "Fable 5 requires usage credits",
    "You're out of extra usage",
    "Your seat type doesn't include extra usage",
)
CODEX_USAGE_LIMIT = "usageLimitExceeded"


def plan_used_up(kind, error):
    """Whether error, a refused request of an agent of this kind ("claude" or "codex", an entry's
    limit_error in agents.py), is that agent's own usage-limit error: its plan has run out. Only
    that is True; a rate limit, any other error, a closed program, another kind, and None are not."""
    if not isinstance(error, AcpError) or isinstance(error, AcpClosed) or error.code != INTERNAL_ERROR:
        return False
    if kind == "claude":
        said = error.said
        return (isinstance(said, str) and said.startswith(INTERNAL_ERROR_WORDS)
                and said[len(INTERNAL_ERROR_WORDS):].startswith(CLAUDE_LIMIT_PREFIXES))
    if kind == "codex":
        return isinstance(error.data, dict) and error.data.get("codexErrorInfo") == CODEX_USAGE_LIMIT
    return False


# What tells that a turn failed because the network dropped, from Claude Code's own list of errors
# (code.claude.com/docs/en/errors, read 2026-11-24) and what the operator's log recorded on Nov 19 and Nov 23
# ("API Error: Can't reach the API server \u2014 check your internet or DNS (ENOTFOUND)"). Claude Code retries
# 10 times over about 3 minutes and then answers the prompt with code -32603 and "Internal error: " followed by
# its own words, so the words are matched after that start, anywhere in the message, once a usage limit's have
# been ruled out. Only connection words are here: a certificate, a malformed answer and a passing 429 are not a
# dropped network. Codex (codex-acp 2.10.0 to 2.13.0, same code; @openai/codex 0.172.0) mostly never fails a
# turn on a dead network: a connection it cannot make is retried with no end (feature
# unbounded_connection_retries, on by default). A retryable error that outlasts its five retries ends the turn
# differently: the adapter sends a retry notice per retry (session_info_update, _meta.codex.error.willRetry,
# createErrorEvent), and at the end the error's words as plain agent text with no messageId, then answers
# end_turn. It never sends a JSON-RPC error for these, since the operator declares no sessionFailure
# capability. Turn.cut_off recognises that shape (a notice, then only id-less text) and Client._finish turns it
# into the AcpError below, whose data holds the notice's codexErrorInfo, always {"responseStreamDisconnected":
# ...}; that name tells only that Codex was retrying, and lanes._network_back decides whether the network is
# down. Nothing is matched in the text. A pin change must re-check the two signs: test_operator_acp.py fails
# whenever the pinned codex-acp is not the one named in CODEX_CUT_OFF_CHECKED_ACP. A pin change that alters
# Claude Code's words is a one-line update here, and test_operator_acp.py fails whenever the pinned SDK is
# not the one named in CLAUDE_NETWORK_WORDS_CHECKED_SDK. The same words tell a worker the network killed: Claude
# Code ends a worker whose own requests fail ten times with "Agent terminated early due to an API error: " and
# then the same API words (task_updated's error, task_notification's summary, which also holds the worker's name
# before them, so the words are looked for only after WORKER_API_ERROR). That start was checked against the same
# pinned SDK (CLAUDE_NETWORK_WORDS_CHECKED_SDK), so a pin change re-checks it with the words.
CODEX_CUT_OFF_CHECKED_ACP = "2.13.0"
CLAUDE_NETWORK_WORDS_CHECKED_SDK = "0.3.337"
CLAUDE_NETWORK_WORDS = (
    "Unable to connect to API",
    "Connection refused",
    "Can't reach the API server",
    "No internet route",
    "Couldn't connect through your proxy",
    "Connection dropped",
    "Socket is closed",
    "Request timed out",
    "No response from API",
    "Stream idle timeout",
    "Connection lost",
    "Connection closed",
    "Response stalled mid-stream",
    "The response stopped arriving",
    "The response stream stopped arriving",
    "ENOTFOUND",
)
CODEX_NETWORK_ERRORS = ("httpConnectionFailed", "responseStreamConnectionFailed", "responseStreamDisconnected")
WORKER_API_ERROR = "Agent terminated early due to an API error: "      # before the API words of a worker that failed


def network_lost(kind, error):
    """Whether error, a refused request of an agent of this kind ("claude" or "codex"), says the turn failed
    because the network dropped. A usage limit is checked first and is never one (plan_used_up); a closed
    program, any other error, another kind and None are not."""
    if not isinstance(error, AcpError) or isinstance(error, AcpClosed) or error.code != INTERNAL_ERROR:
        return False
    if plan_used_up(kind, error):
        return False
    if kind == "claude":
        said = error.said
        return (isinstance(said, str) and said.startswith(INTERNAL_ERROR_WORDS)
                and any(words in said[len(INTERNAL_ERROR_WORDS):] for words in CLAUDE_NETWORK_WORDS))
    if kind == "codex":
        found = error.data.get("codexErrorInfo") if isinstance(error.data, dict) else None
        if isinstance(found, dict):
            return any(name in found for name in CODEX_NETWORK_ERRORS)
        return found in CODEX_NETWORK_ERRORS
    return False


def worker_network_lost(words):
    """Whether words, Claude Code's own for a worker that ended failed (WORKER_INFO's error), say its own requests
    failed because the network dropped: WORKER_API_ERROR and then, anywhere after it, one of CLAUDE_NETWORK_WORDS.
    Words before its last appearance (a worker's own name holds any text) never count; any other failure, a
    usage limit and None are not."""
    if not isinstance(words, str):
        return False
    start = words.rfind(WORKER_API_ERROR)
    return start >= 0 and any(found in words[start + len(WORKER_API_ERROR):] for found in CLAUDE_NETWORK_WORDS)


def client_version(path=None):
    """The version of Facilitator this operator is part of, as the label of the page beside it says it ("0.5.337"),
    for clientInfo; "unknown" when the page is not there or holds no label. Read once."""
    if path is None and _client_version:
        return _client_version[0]
    try:
        with open(path or CLIENT_VERSION_FROM, "rb") as page:
            found = CLIENT_VERSION_LABEL.search(page.read(CLIENT_VERSION_READ))
    except OSError:
        found = None
    said = found.group(1).decode("ascii") if found else "unknown"
    if path is None:
        _client_version[:] = [said]
    return said


def clock():
    """Seconds on a clock that only goes forward; one function, so a test can move it."""
    return time.monotonic()


def descendant_pids(root):
    """{pid: state} of the processes below the process root, found by parent
    process id from one read of ps (a shell a program starts in a session of its
    own is still its child); None when ps could not be read."""
    found = processes_below(root)
    return None if found is None else {pid: seen[1] for pid, seen in found.items()}


def processes_below(root):
    """{pid: (parent pid, state, when it started)} of the processes below the
    process root, as descendant_pids finds them, when it started being epoch
    seconds from ps's elapsed time (up to a second late), or None when ps did
    not say; None when ps could not be read."""
    return processes_below_any([root])


def processes_below_any(roots):
    """processes_below for each of roots at once, from one read of ps: the
    processes below any of them, the roots themselves left out. A close reads
    the tree below a program and then goes on looking below every process it
    found, since the program's own end hands what it started to process 1."""
    table = process_table()
    if table is None:
        return None
    children = {}
    for pid, (parent, _, _) in table.items():
        children.setdefault(parent, []).append(pid)
    found = {}
    roots = set(roots)
    waiting = list(roots)
    while waiting:
        for pid in children.get(waiting.pop(), []):
            if pid not in found and pid not in roots:
                found[pid] = table[pid]
                waiting.append(pid)
    return found


def process_table():
    """{pid: (parent pid, state, when it started)} of every process, one read of
    ps, the start being epoch seconds from ps's elapsed time (up to a second
    late) or None when ps did not say; None when ps could not be read."""
    try:
        out = subprocess.run(["ps", "-A", "-o", "pid=,ppid=,stat=,etime="], stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, timeout=10, universal_newlines=True)
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    read_at = time.time()
    table = {}
    for line in out.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 3 and parts[0].isdigit() and parts[1].isdigit():
            elapsed = _elapsed(parts[3]) if len(parts) >= 4 else None
            table[int(parts[0])] = (int(parts[1]), parts[2], None if elapsed is None else read_at - elapsed)
    return table


def same_process(started, seen):
    """Whether a process seen now, (parent pid, state, when it started) or None
    for none, is the one that started at started: it is there, it is not a
    zombie, and the two reads of its start time agree to within SAME_START
    seconds (a pid the system handed to another process later starts later).
    A start either read did not give counts as the same."""
    if seen is None or seen[1].startswith("Z"):
        return False
    return started is None or seen[2] is None or abs(started - seen[2]) <= SAME_START


def signal_pids(pids, number):
    """number sent to each pid, those that are gone or are not ours ignored."""
    for pid in pids:
        try:
            os.kill(pid, number)
        except (ProcessLookupError, PermissionError):
            pass


def any_running(tree):
    """Whether any pid in tree ({pid: start}) answers a signal 0, which is
    cheap to ask often; a pid the system gave another process since counts as
    running here, which only makes a close wait out its grace (still_running
    tells them apart before anything is killed)."""
    for pid in tree:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            continue
        except PermissionError:
            pass
        return True
    return False


def still_running(tree):
    """The pids in tree ({pid: start}) that are still the same running
    processes (same_process), from one read of ps."""
    if not tree:
        return []
    table = process_table()
    if table is None:
        return []
    return [pid for pid, started in tree.items() if same_process(started, table.get(pid))]


def _below(table, roots):
    """The pids in table ({pid: (parent pid, ...)}) that are below any of
    roots, found by parent pid, the roots themselves left out."""
    children = {}
    for pid, seen in table.items():
        children.setdefault(seen[0], []).append(pid)
    found, waiting, known = [], list(roots), set(roots)
    while waiting:
        for pid in children.get(waiting.pop(), []):
            if pid not in known:
                known.add(pid)
                found.append(pid)
                waiting.append(pid)
    return found


def _end_program(adapter, grace=None):
    """The agent's own program (Claude Code, whose adapter is the process
    adapter) ended before the adapter is touched: everything below the
    adapter, read from one look at the process table, is sent TERM by its pid
    (never the group, which holds the adapter; the adapter's input stays open
    and it gets no signal); new processes that come below any of them
    meanwhile are sent TERM too; whatever is left after grace seconds is sent
    KILL and waited for, PROGRAM_KILL_WAIT seconds at most. Why: the adapter,
    as it shuts down, sends Claude Code an interrupt, which Claude Code takes
    for a person's stop and so marks each background worker stopped by the
    person, and refuses to carry one on later (lanes.py, Workers); with
    Claude Code already gone when the adapter's input ends, nothing receives
    that interrupt, and Claude Code's own handling of TERM marks no worker.
    Returns (whether anything was below the adapter, the pids that needed
    KILL). grace is PROGRAM_FIRST_GRACE when not given."""
    grace = PROGRAM_FIRST_GRACE if grace is None else grace
    table = process_table()
    if table is None:
        return False, []
    tree = {pid: table[pid][2] for pid in _below(table, [adapter]) if not table[pid][1].startswith("Z")}
    if not tree:
        return False, []
    signal_pids(list(tree), signal.SIGTERM)
    stop = time.monotonic() + grace
    while time.monotonic() < stop:
        time.sleep(TREE_LOOK)
        table = process_table()
        alive = [] if table is None else [pid for pid, started in tree.items() if same_process(started, table.get(pid))]
        if not alive:
            break
        fresh = [pid for pid in _below(table, alive) if pid not in tree]
        for pid in fresh:
            tree[pid] = table[pid][2]
        signal_pids(fresh, signal.SIGTERM)
    left = still_running(tree)
    if left:
        signal_pids(left, signal.SIGKILL)
        stop = time.monotonic() + PROGRAM_KILL_WAIT
        while still_running({pid: tree[pid] for pid in left}) and time.monotonic() < stop:
            time.sleep(0.05)
    return True, left


def end_program(pid, started, grace=None, note=None):
    """The own program of the agent whose adapter is the process pid ended,
    and nothing else touched: the first part of a close that ends the program
    first (_end_program), for a stop that has to kill the operator while the
    adapters' input is still held open. pid is the adapter's process id as the
    record holds it, and started when it started (epoch seconds, as
    Client.started_at gave it), so a pid the system gave another process since
    is never touched. note, when given, is called with one line when KILL was
    needed. True when a program was found below the adapter, False when there
    was nothing there to end."""
    table = process_table()
    if table is None or not same_process(started, table.get(pid)):
        return False
    found, killed = _end_program(pid, grace)
    if killed and note is not None:
        note(KILLED_FIRST % (PROGRAM_FIRST_GRACE if grace is None else grace))
    return found


def end_leftover(pid, started, grace=CLOSE_GRACE, program_first=False):
    """End the program a dead operator left running, and everything below it:
    pid is the program's process id, which was started in a process group of its
    own, and started when it started (epoch seconds, as Client.started_at gave
    it), so a pid the system gave another process since is never touched. The
    group and each process below the program are sent TERM, and what is left
    after the grace, KILL. program_first, for an agent whose entry says
    end_program_first (Claude Code), ends the agent's own program before any of
    that (_end_program), as a close does. True when it was found running and
    is gone, False when there was nothing of it to end (not running, or
    another process now)."""
    table = process_table()
    if table is None or not same_process(started, table.get(pid)):
        return False
    if program_first:
        _end_program(pid)
        table = process_table()
        if table is None or not same_process(started, table.get(pid)):
            return True
    tree = {pid: table[pid][2]}
    for below, seen in (processes_below_any([pid]) or {}).items():
        tree[below] = seen[2]
    try:
        os.killpg(pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError):
        pass
    signal_pids(list(tree), signal.SIGTERM)
    stop = time.monotonic() + grace
    looked = time.monotonic()
    while time.monotonic() < stop and any_running(tree):
        if time.monotonic() - looked >= TREE_LOOK:
            looked = time.monotonic()
            for new, seen in (processes_below_any(set(tree)) or {}).items():
                if new not in tree:
                    tree[new] = seen[2]
                    signal_pids([new], signal.SIGTERM)
        time.sleep(0.05)
    left = still_running(tree)
    if left:
        try:
            os.killpg(pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
        signal_pids(left, signal.SIGKILL)
        stop = time.monotonic() + 5
        while still_running({p: tree[p] for p in left}) and time.monotonic() < stop:
            time.sleep(0.05)
    return True


def _elapsed(text):
    """Seconds in ps's elapsed time, [[dd-]hh:]mm:ss, or None."""
    days, _, clock_part = text.rpartition("-")
    parts = clock_part.split(":")
    if not 2 <= len(parts) <= 3 or not all(p.isdigit() for p in parts) or (days and not days.isdigit()):
        return None
    seconds = 0
    for part in parts:
        seconds = seconds * 60 + int(part)
    return seconds + int(days or 0) * 86400


def work_below(found, baseline, root, spans, groups=None):
    """How many processes work_pids finds."""
    return len(work_pids(found, baseline, root, spans, groups))


def work_pids(found, baseline, root, spans, groups=None):
    """The pids, in order, of the processes in found (processes_below(root)) that are work: not in
    baseline (the pids below root when the agent was ready), not a zombie, and
    the head of their branch started within one of spans ((from, to) epoch
    seconds, slack included). A process's head is found by going up from it
    while the parent is not in baseline and is not a direct child of root (see
    the top of this file). A start ps did not give counts as within. groups
    ({pid: process group id}, as process_groups gives it) leaves out every
    branch whose head is in root's own group: a helper Claude Code started for
    itself, where a command's shell is in a group of its own; a head whose
    group is not known counts."""
    own = (groups or {}).get(root)

    def helper(pid):
        return own is not None and (groups or {}).get(pid) == own

    def head(pid):
        for _ in range(len(found)):
            parent = found[pid][0]
            if parent not in found or parent in baseline or found[parent][0] == root:
                break
            pid = parent
        return pid

    def within(started):
        return started is None or any(start <= started <= end for start, end in spans)

    return [pid for pid, (_, state, _) in sorted(found.items())
            if pid not in baseline and not state.startswith("Z") and within(found[head(pid)][2])
            and not helper(head(pid))]


def process_groups():
    """{pid: process group id} of every process, one read of ps; None when ps
    could not be read."""
    try:
        out = subprocess.run(["ps", "-A", "-o", "pid=,pgid="], stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, timeout=10, universal_newlines=True)
    except (OSError, subprocess.SubprocessError):
        return None
    groups = {}
    for line in (out.stdout or "").splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
            groups[int(parts[0])] = int(parts[1])
    return groups


def process_commands(pids):
    """{pid: the command line ps shows, on one line} for those of pids still
    running; {} when there are none or ps could not be read."""
    wanted = sorted({pid for pid in pids if isinstance(pid, int) and pid > 0})
    if not wanted:
        return {}
    try:
        out = subprocess.run(["ps", "-o", "pid=,command=", "-p", ",".join(str(pid) for pid in wanted)],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10,
                             universal_newlines=True)
    except (OSError, subprocess.SubprocessError):
        return {}
    found = {}
    for line in (out.stdout or "").splitlines():
        pid, _, command = line.strip().partition(" ")
        if pid.isdigit():
            found[int(pid)] = " ".join(command.split())
    return found


def call_tool(update):
    """The tool a tool call update is of: the Claude agent's tool name
    (_meta.claudeCode.toolName), else the call's kind, else ''."""
    meta = update.get("_meta") if isinstance(update.get("_meta"), dict) else {}
    claude = meta.get("claudeCode") if isinstance(meta.get("claudeCode"), dict) else {}
    name = claude.get("toolName") if isinstance(claude.get("toolName"), str) else None
    kind = update.get("kind") if isinstance(update.get("kind"), str) else None
    return name or kind or ""


MASKS = (
    (re.compile(r"(?i)(--?[\w-]*(?:key|token|secret|passw\w*|auth\w*|credential\w*)[\w-]*)(=|\s+)\S+"), r"\1\2***"),
    (re.compile(r"(?i)\b([\w-]*(?:key|token|secret|passw\w*|credential\w*)[\w-]*)=\S+"), r"\1=***"),
    (re.compile(r"(?i)\b(bearer)\s+\S+"), r"\1 ***"),
    (re.compile(r"(?i)\b(authorization)\s*[:=]\s*\S+(?:\s+\S+)?"), r"\1: ***"),
    (re.compile(r"\b[a-z][a-z0-9+.-]*://\S+", re.I), "<url>"),
    (re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b"), "<address>"),
    (re.compile(r"\b(?=[A-Za-z_+=-]*\d)(?=[\d_+=-]*[A-Za-z])[A-Za-z0-9_+=-]{28,}\b"), "***"),
)


def masked(text, most):
    """text on one line with what looks like a key, a token, a password, a web
    address or an IP address hidden, then cut to most characters with the cut
    marked: a command or title that goes to the log (the operator's log never holds a
    key or an address)."""
    plain = " ".join(str(text or "").split())
    for pattern, hidden in MASKS:
        plain = pattern.sub(hidden, plain)
    return one_line(plain, most)


def clean_environment(extra=None, environ=None):
    """The environment an agent program is started with: the few variables in
    KEEP, as the caller has them, then the entry's own."""
    source = os.environ if environ is None else environ
    env = {name: source[name] for name in KEEP if name in source}
    for name, value in (extra or {}).items():
        env[name] = value
    return env


def model_options(config_options):
    """The select options whose category is model, in the order given."""
    return options_of(config_options, "model")


def _items(option):
    """The choices of a select option, grouped ones flattened: dicts with a
    string value."""
    found = []
    for item in option.get("options") or []:
        if isinstance(item, dict) and isinstance(item.get("options"), list):
            found.extend(_items(item))
        elif isinstance(item, dict) and isinstance(item.get("value"), str):
            found.append(item)
    return found


def _values(option):
    """The (value, name) pairs of a select option, grouped ones flattened."""
    return [(item["value"], str(item.get("name") or "")) for item in _items(option)]


def options_of(config_options, category):
    """The select options of a category (model, mode, thought_level, ...), in the order given."""
    return [o for o in config_options or [] if isinstance(o, dict) and o.get("category") == category
            and isinstance(o.get("options"), list)]


def choose_model(config_options, wanted, value=None):
    """(option id, value, name) of the model whose id or name holds the wanted
    word: an exact id first, then an exact name (which is how a recorded model,
    kept by its name, is found again), then, when a value is given (the id the
    agent listed the model under when it was recorded), the row whose value is
    that exactly, then a word inside either id or name. With no value, or one the
    agent does not list, it is as if none were given. Raises AcpError when the
    agent offers no model option or no such model."""
    options = model_options(config_options)
    if not options:
        raise AcpError("the agent offers no model option, so the model cannot be chosen")
    word = wanted.strip().lower()
    if not word:
        raise AcpError("no model was asked for")
    saved = value if isinstance(value, str) and value else None
    for how in ("id", "name", "saved", "inside"):
        if how == "saved" and saved is None:
            continue
        for option in options:
            for row, name in _values(option):
                if how == "id":
                    found = row.lower() == word
                elif how == "name":
                    found = name.lower() == word
                elif how == "saved":
                    found = row == saved
                else:
                    found = word in row.lower() or word in name.lower()
                if found:
                    return option.get("id"), row, name
    offered = ", ".join(row for option in options for row, _ in _values(option))
    raise AcpError("the agent offers no model with %r in its id or name (it offers: %s)" % (wanted, offered))


def current_model(config_options):
    """(value, name) of the model the agent is set to, or None."""
    item = current_item(config_options, "model")
    return (item["value"], str(item.get("name") or "")) if item is not None else None


def current_item(config_options, category):
    """The choice the agent is set to in the first option of a category (a dict
    with value, name and maybe description), or None."""
    for option in options_of(config_options, category):
        for item in _items(option):
            if item["value"] == option.get("currentValue"):
                return item
        return None
    return None


def _words(text):
    return re.findall(r"[a-z]+|[0-9]+", str(text or "").lower())


def names(text, wanted):
    """Whether text names wanted: wanted's words and numbers, side by side and in
    order, are among text's ("Opus 5.5" is named by "Opus 5.5 (1M context)" and
    by "claude-opus-5-5", not by "Opus 5" or "Opus 15.5")."""
    have, want = _words(text), _words(wanted)
    return bool(want) and any(have[i:i + len(want)] == want for i in range(len(have) - len(want) + 1))


def model_named(config_options, wanted, alias=None):
    """(option id, value, name) of the model the agent offers that is wanted
    (such as "Opus 5.5", or Codex's "gpt-6-astra"): the one whose id is wanted
    exactly; else the one whose id is alias, when its name or description names
    wanted; else the first whose id or name names it; else None."""
    for how in ("id", "alias", "named"):
        for option in model_options(config_options):
            for item in _items(option):
                value, name = item["value"], str(item.get("name") or "")
                if how == "id":
                    found = value == wanted
                elif how == "alias":
                    found = alias is not None and value == alias and (
                        names(name, wanted) or names(item.get("description"), wanted))
                else:
                    found = names(value, wanted) or names(name, wanted)
                if found:
                    return option.get("id"), value, name
    return None


def one_line(text, most):
    """text with every run of white space made one space, cut to most characters
    with the cut marked."""
    plain = " ".join(str(text or "").split())
    return plain if len(plain) <= most else plain[:most - 1].rstrip() + "\u2026"


def auto_blocked(update):
    """Whether a session update reports a step that auto mode blocked, in either
    of the two shapes the Claude agent sends."""
    if update.get("sessionUpdate") != "tool_call_update" or update.get("status") != "failed":
        return False
    meta = update.get("_meta") if isinstance(update.get("_meta"), dict) else {}
    claude = meta.get("claudeCode") if isinstance(meta.get("claudeCode"), dict) else {}
    response = claude.get("toolResponse") if isinstance(claude.get("toolResponse"), dict) else {}
    kind = claude.get("nonExecutionKind")
    return response.get("decisionReasonType") == "classifier" or (isinstance(kind, str) and kind.startswith("automode"))


def is_command(update):
    """Whether a tool call update is of a command, which can leave a process
    running: kind execute, or a tool in COMMAND_TOOLS (_meta.claudeCode.toolName)."""
    meta = update.get("_meta") if isinstance(update.get("_meta"), dict) else {}
    claude = meta.get("claudeCode") if isinstance(meta.get("claudeCode"), dict) else {}
    return update.get("kind") == "execute" or claude.get("toolName") in COMMAND_TOOLS


def codex_retry_notice(update):
    """The error object of Codex's retry notice (a session_info_update with _meta.codex.error.willRetry
    true, which only the codex-acp adapter sends), or None."""
    meta = update.get("_meta") if isinstance(update.get("_meta"), dict) else {}
    codex = meta.get("codex") if isinstance(meta.get("codex"), dict) else {}
    error = codex.get("error")
    return error if isinstance(error, dict) and error.get("willRetry") is True else None


def parent_stamp(update):
    """The call of the subagent an update is from (_meta.claudeCode.parentToolUseId), or None."""
    meta = update.get("_meta") if isinstance(update, dict) and isinstance(update.get("_meta"), dict) else {}
    claude = meta.get("claudeCode") if isinstance(meta.get("claudeCode"), dict) else {}
    parent = claude.get("parentToolUseId")
    return parent if isinstance(parent, str) and parent else None


def task_runs(message):
    """(whether a result message ends a cycle background tasks' ends started,
    the run it names or None): its origin's kind is TASK_ORIGIN, with no
    subkind (a scheduled task's or another session's delivery has one)."""
    origin = message.get("origin") if isinstance(message.get("origin"), dict) else {}
    if origin.get("kind") != TASK_ORIGIN or origin.get("subkind"):
        return False, None
    run = origin.get("runId")
    return True, run if isinstance(run, str) and run else None


def handed_back(message):
    """The task id of the subagent whose final report a result's model cycle
    handed back (origin kind peer, handback true, its senderTaskId), else None:
    Claude Code hands a finished background subagent's report back so, and the
    origin names its task, not its run."""
    origin = message.get("origin") if isinstance(message.get("origin"), dict) else {}
    task = origin.get("senderTaskId")
    if origin.get("kind") != HANDBACK_ORIGIN or origin.get("handback") is not True:
        return None
    return task if isinstance(task, str) and task else None


def failed_result(message):
    """Whether a result message says its model call failed: its is_error flag,
    but not on a success result that ran to its end (terminal_reason completed)
    and holds a permission denial with auto_mode_unchecked, which Claude Code
    2.1.337 flags when auto mode refused actions it could not check: the call
    did not fail, and its last words are Claude's own. The Claude agent's
    isFailedResult (result-end.js) reads a result the same way; an API error
    that ends such a turn has another terminal_reason and still fails it."""
    if message.get("is_error") is not True:
        return False
    denials = message.get("permission_denials")
    unchecked = isinstance(denials, list) and any(
        isinstance(one, dict) and "auto_mode_unchecked" in one for one in denials)
    return not (message.get("subtype") == "success" and message.get("terminal_reason") == "completed" and unchecked)


def took_prompt(message):
    """Whether a result is a prompt's: one of an origin that is no model cycle
    Claude Code ran by itself (AUTONOMOUS_ORIGINS; none named counts as a
    prompt's), or one of such a cycle that names a prompt it took in
    (user_message_uuid, user_message_uuids)."""
    origin = message.get("origin") if isinstance(message.get("origin"), dict) else {}
    if origin.get("kind") not in AUTONOMOUS_ORIGINS:
        return True
    uuids = message.get("user_message_uuids")
    return bool(message.get("user_message_uuid")) or (isinstance(uuids, list) and bool(uuids))


def review_blocked(update):
    """Whether a session update reports a step Codex's Auto review blocked: its
    review's tool call ending failed (denied, aborted or timed out)."""
    ident = update.get("toolCallId")
    return (update.get("sessionUpdate") in ("tool_call", "tool_call_update") and update.get("status") == "failed"
            and isinstance(ident, str) and ident.startswith(REVIEW))


def call_facts(update):
    """What one tool call update tells of the call: {raw (the command in
    rawInput.command), title (the call's title, as sent), name (the agent's
    description, rawInput.description, else _meta.jetbrains.air.commandTitle),
    tool (_meta.claudeCode.toolName, else the kind), prompt (rawInput.prompt, an Agent call's brief)}, each None when the update
    has none."""
    raw = update.get("rawInput") if isinstance(update.get("rawInput"), dict) else {}
    meta = update.get("_meta") if isinstance(update.get("_meta"), dict) else {}
    air = meta.get("jetbrains") if isinstance(meta.get("jetbrains"), dict) else {}
    air = air.get("air") if isinstance(air.get("air"), dict) else {}

    def text(value):
        return value if isinstance(value, str) and value.strip() else None
    return {"raw": text(raw.get("command")), "title": text(update.get("title")),
            "name": text(raw.get("description")) or text(air.get("commandTitle")), "tool": call_tool(update) or None,
            "prompt": text(raw.get("prompt"))}


def _remember(calls, ident, facts):
    """Put what an update told of call ident into calls: a field the update
    lacks keeps what an earlier update gave, so a later update with no command
    never loses the first's."""
    seen = calls.get(ident)
    if seen is None:
        seen = calls[ident] = {"raw": None, "title": None, "name": None, "tool": None, "prompt": None}
    for key, value in facts.items():
        if value:
            seen[key] = value
    _trim(calls)
    return seen


def waiting_reason(params):
    """The words after "Reason: " in a request's _meta.jetbrains.air.permission.description (on
    the request or on its tool call), or None."""
    call = params.get("toolCall") if isinstance(params.get("toolCall"), dict) else {}
    for holder in (params, call):
        meta = holder.get("_meta") if isinstance(holder.get("_meta"), dict) else {}
        air = meta.get("jetbrains") if isinstance(meta.get("jetbrains"), dict) else {}
        air = air.get("air") if isinstance(air.get("air"), dict) else {}
        permission = air.get("permission") if isinstance(air.get("permission"), dict) else {}
        said = permission.get("description")
        if isinstance(said, str) and "Reason: " in said:
            return said.split("Reason: ", 1)[1].strip() or None
    return None


def review_parts(update, most=TITLE_SHOWN):
    """(the step, the reason) a Codex review's text names on its "Action:" and
    "Rationale:" lines, each on one line, masked and then cut, or None for one it does not
    name. A command's step is the command, without the word Codex puts before
    it. The reason is the review's last line and may run on past it."""
    action = reason = None
    for item in update.get("content") or []:
        inner = item.get("content") if isinstance(item, dict) else None
        text = inner.get("text") if isinstance(inner, dict) else None
        if not isinstance(text, str):
            continue
        lines = text.split("\n")
        for n, line in enumerate(lines):
            if line.startswith(REVIEW_ACTION) and action is None:
                action = line[len(REVIEW_ACTION):]
                for source in REVIEW_SOURCES:
                    if action.startswith(source):
                        action = action[len(source):]
                        break
            elif line.startswith(REVIEW_REASON) and reason is None:
                reason = " ".join([line[len(REVIEW_REASON):]] + lines[n + 1:])
    action = (steps.line_of(action, most) if most else action.strip()) if action and action.strip() else None
    reason = steps.line_of(reason, REASON_SHOWN).rstrip(".") if reason and reason.strip() else None
    return action, reason


def denied_reason(update):
    """The words after "Permission denied: " in an update's text content, or None."""
    for item in update.get("content") or []:
        inner = item.get("content") if isinstance(item, dict) else None
        text = inner.get("text") if isinstance(inner, dict) else None
        if isinstance(text, str) and text.startswith(DENIED):
            reason = steps.line_of(text[len(DENIED):], REASON_SHOWN).rstrip(".")
            return reason or None
    return None


def way_back(capabilities):
    """How an agent offers to pick up a conversation it holds, from the
    capabilities it gave at initialize: "resume" (session/resume, no history
    sent back) when it offers that, else "load" (session/load, the whole history
    sent back), else None."""
    caps = capabilities if isinstance(capabilities, dict) else {}
    offered = caps.get("sessionCapabilities")
    if isinstance(offered, dict) and isinstance(offered.get("resume"), dict):
        return "resume"
    if caps.get("loadSession") is True:
        return "load"
    return None


def offers_directories(capabilities):
    """Whether an agent offers, in the capabilities it gave at initialize,
    to open a session with folders beside its own
    (sessionCapabilities.additionalDirectories), which new_session and
    resume_session send as directories."""
    caps = capabilities if isinstance(capabilities, dict) else {}
    offered = caps.get("sessionCapabilities")
    return isinstance(offered, dict) and isinstance(offered.get("additionalDirectories"), dict)


def _directories(directories):
    """The folders a session is opened with beside its own, as sent
    (additionalDirectories), or None for none. Raises AcpError for one that
    is not an absolute path."""
    if not directories:
        return None
    if any(not isinstance(d, str) or not os.path.isabs(d) for d in directories):
        raise AcpError("a session's added folders must be absolute")
    return list(directories)


def not_found(problem):
    """Whether the agent refused a request with ACP's Resource not found, as it
    answers session/resume or session/load for a conversation it does not know.
    A timeout, a program that ended or any other refusal is not."""
    return isinstance(problem, AcpError) and not isinstance(problem, AcpClosed) and problem.code == NOT_FOUND


def _finite(value):
    ok = isinstance(value, (int, float)) and not isinstance(value, bool)
    return ok and value == value and abs(value) != float("inf")


def _unified(update):
    """The unifiedWindows a usage_update carries, or None."""
    meta = update.get("_meta") if isinstance(update, dict) else None
    info = meta.get(RATE_LIMIT_META) if isinstance(meta, dict) else None
    windows = info.get("unifiedWindows") if isinstance(info, dict) else None
    return windows if isinstance(windows, dict) else None


def limit_window(update):
    """{window name: {"used_percentage", "resets_at"}} for each of the limits of
    LIMIT_WINDOWS a usage_update carries in unifiedWindows, empty when it carries
    none. A window whose utilization is not a number of 0 or more or whose resetsAt
    is not a number is left out."""
    windows = _unified(update)
    found = {}
    if windows is None:
        return found
    for name in LIMIT_WINDOWS:
        window = windows.get(name)
        if not isinstance(window, dict):
            continue
        used, resets = window.get("utilization"), window.get("resetsAt")
        if _finite(used) and used >= 0 and _finite(resets):
            found[name] = {"used_percentage": min(round(used * 100, 4), 100), "resets_at": resets}
    return found


def write_limit(path, update):
    """Keep the limit windows a usage_update carries in the limits file (on the Mac the board's
    data/claude-limits.json, which app/limits.py reads; on a paired server the operator folder's
    own claude-limits.json, which only the stops at 98 and 99 percent read): only those windows are
    replaced, the others stay, and the file is written whole, mode 600, and moved
    into place. When the update carries the weekly window, each other window kept
    whose reset time has passed and that the update does not carry (left out, or
    null) is marked LEFT_OUT; a window an update carries is written afresh, with no
    mark. Anything else the update holds is left alone, and so is a file that
    cannot be written."""
    found = limit_window(update)
    if not found or not path:
        return False
    carried = _unified(update) or {}
    left_out = [name for name in LIMIT_WINDOWS if name != WEEKLY_WINDOW and carried.get(name) is None] \
        if WEEKLY_WINDOW in found else []
    now = time.time()
    path = str(path)
    with _limits_lock:
        try:
            with open(path) as handle:
                kept = json.load(handle)
        except (OSError, ValueError):
            kept = {}
        windows = {key: kept[key] for key in LIMIT_WINDOWS
                   if isinstance(kept, dict) and isinstance(kept.get(key), dict)}
        windows.update(found)
        for name in left_out:
            resets = windows.get(name, {}).get("resets_at")
            if _finite(resets) and resets <= now:
                windows[name] = dict(windows[name], **{LEFT_OUT: True})
        temp = "%s.%d.%s.tmp" % (path, os.getpid(), os.urandom(4).hex())
        try:
            fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as out:
                os.fchmod(fd, 0o600)
                out.write(json.dumps(windows, separators=(",", ":")))
            os.replace(temp, path)
        except OSError:
            try:
                os.unlink(temp)
            except OSError:
                pass
            return False
    return True


def says_nothing(text):
    """Whether text is NOTHING_TO_POST and no other word (NOTHING_SAID): trimmed, in any case, with the marks it may
    be wrapped in or a full stop after it."""
    return NOTHING_SAID.fullmatch(text) is not None


class Turn:
    """What one prompt gave back: the messages the agent wrote, in order, the
    last usage report, the steps auto mode blocked, and why the turn stopped.
    tag is whatever the caller gave start_prompt, kept with the turn, so a
    request that comes while it is the oldest open can be tied back to it."""

    def __init__(self, tag=None):
        self.stop_reason = None
        self.response = None    # the agent's whole answer to the prompt
        self.messages = []      # [{"id": messageId or None, "text": str}]
        self.usage = None       # the last usage_update
        self.blocked = []       # each step auto mode blocked while this turn was the oldest open: {id, title, reason}
        self.shown = set()      # ids of those a post already showed (a stopped reply), which the turn's own reply
                                # does not show again (unshown, show)
        self.tag = tag
        self.done = threading.Event()
        self.error = None
        self.resulted = False   # a result of Claude Code's came for it while it was the oldest open (took_prompt)
        self.folded_into = []   # the turns open when it ended end_turn with no result of its own: Claude Code took
                                # the next prompt into its model turn, so what answers it comes in those (Client)
        self._last_chunk = False
        self.retrying = None    # the error object of Codex's last retry notice the turn has not got past (cut_off)
        self._retry_at = None   # len(messages) when that notice came

    def wait(self, timeout=None):
        """This turn once it has ended. AcpError when the agent's program ended
        first, or when timeout seconds passed (None waits for as long as it
        takes: a turn held open for a worker can be hours)."""
        if not self.done.wait(timeout):
            raise AcpError("the agent did not finish its turn within %d seconds" % timeout)
        if self.error is not None:
            raise self.error
        return self

    def add(self, update):
        """Takes one update of the session in; True when it brought words of
        the agent's message (text of an agent_message_chunk), and False for
        anything else: its thinking, a tool call, a usage report, the agent's
        own line about the mode, or a subagent's words (stamped with the call
        that started it)."""
        kind = update.get("sessionUpdate")
        if kind == "usage_update":
            self.usage = update
        if parent_stamp(update) is None:
            if kind == "session_info_update":
                notice = codex_retry_notice(update)
                if notice is not None:
                    self.retrying, self._retry_at = notice, len(self.messages)
                    self._last_chunk = False
                    return False
            elif kind in ("agent_thought_chunk", "tool_call") or (
                    kind == "agent_message_chunk" and isinstance(update.get("messageId"), str)
                    and update.get("messageId")):
                # the turn got going again after a retry: the adapter's own sign that it recovered
                self.retrying = None
        if kind != "agent_message_chunk" or parent_stamp(update) is not None:
            self._last_chunk = False
            return False
        content = update.get("content")
        text = content.get("text") if isinstance(content, dict) and content.get("type") == "text" else None
        if not isinstance(text, str):
            return False
        if text.lstrip().startswith(AUTO_UNAVAILABLE):
            # the agent's own line about the mode, not words of its reply: the
            # operator says so on the card in its own words
            self._last_chunk = False
            return False
        mid = update.get("messageId")
        mid = mid if isinstance(mid, str) and mid else None
        target = None
        if mid is not None:
            target = next((m for m in self.messages if m["id"] == mid), None)
        elif self._last_chunk and self.messages and self.messages[-1]["id"] is None:
            target = self.messages[-1]
        if target is None:
            target = {"id": mid, "text": ""}
            self.messages.append(target)
        target["text"] += text
        self._last_chunk = True
        return bool(text)

    def cut_off(self):
        """The AcpError a Codex turn cut off after Codex's own retries stands for, or None. The turn ended
        end_turn; the adapter's retry notice (willRetry) came while it was open; nothing showed the turn
        getting going again after it (a message with an id, thinking, a tool call); and everything written
        after it is in messages with no id, the last saying something: the adapter's error text, which it
        sends as plain agent text. No words are matched. See the comment above network_lost."""
        if self.retrying is None or self._retry_at is None or self.stop_reason != "end_turn":
            return None
        after = self.messages[self._retry_at:]
        if not after or any(m["id"] is not None for m in after):
            return None
        words = next((m["text"].strip() for m in reversed(after) if m["text"].strip()), "")
        if not words:
            return None
        return AcpError("the agent refused: " + words, code=INTERNAL_ERROR,
                        data={"codexErrorInfo": self.retrying.get("codexErrorInfo"), "message": words},
                        said=words)

    def last_message(self):
        """The text of the last message that says anything, or '' when there is none or that message is only
        NOTHING_TO_POST and no other word (says_nothing): the turn then has no message, and an earlier
        message of it is no answer."""
        for message in reversed(self.messages):
            if message["text"].strip():
                return "" if says_nothing(message["text"]) else message["text"]
        return ""

    def unshown(self):
        """The steps auto mode blocked in this turn that no post showed yet, in order."""
        return [step for step in self.blocked if step.get("id") not in self.shown]

    def show(self, steps):
        """Steps a post showed: the turn's own reply does not list them again."""
        self.shown.update(step.get("id") for step in steps)


class Cycle(Turn):
    """A model cycle the Claude agent ran with no prompt open (see the top of
    this file): what it wrote, as a Turn holds it; runs, the runs of the tasks
    whose ends it answered, which its result named; taken, the turn of a
    prompt sent while it was open, which took it over (it then holds no words
    of its own); the operator's card, the card it was found to be for; opened,
    when it was made (wall clock); and handed, the task whose report it hands
    back, when it is the turn Claude Code runs to hand one back."""

    def __init__(self):
        super().__init__()
        self.runs = []
        self.taken = None
        self.card = None
        self.opened = time.time()
        self.handed = None


class Request:
    """A permission request the agent waits on (session/request_permission): its
    JSON-RPC id, the tool call it is about, that call's title on one line (cut
    to TITLE_SHOWN), step (the whole step it asks for, a steps.record with
    state "waiting"), the options it offers in the agent's order (each with its
    optionId, name and kind), turn, the oldest open turn when it came (None
    when none was), and worker, the worker whose step it is, when a worker
    asks (see the top of this file), else None. explaining is the Job of the
    explanation of its step (explain.py) once the operator started one, else
    None. done is set once it is no longer open, and ended says how:
    "answered", "cancelled", "withdrawn" (by the agent) or "ended" (its program
    ended)."""

    def __init__(self, ident, params, turn, worker=None, remembered=None):
        self.id = ident
        self.session_id = params.get("sessionId")
        call = params.get("toolCall") if isinstance(params.get("toolCall"), dict) else {}
        self.title = steps.line_of(call.get("title"), TITLE_SHOWN)       # masked, then cut: the ask's words and the log
        # the whole step, as the board keeps one: from the call the client remembered under the request's
        # toolCallId, a field it lacks from the request's own toolCall (which for an AIR client carries no tool name)
        own, held = call_facts(call), remembered or {}
        facts = {key: held.get(key) or own.get(key) for key in own}
        command, cut = steps.command_of(facts["raw"] or facts["title"] or "", COMMAND_KEPT)
        called = call.get("toolCallId")
        self.step = steps.record(called if isinstance(called, str) and called else str(ident), command,
                                 facts["name"], facts["tool"], waiting_reason(params), "waiting", cut)
        self.options = [o for o in params.get("options") or []
                        if isinstance(o, dict) and isinstance(o.get("optionId"), str) and o["optionId"]]
        self.turn = turn
        self.worker = worker
        self.ended = None
        self.confirmed = False  # Claude Code's state said it waits for an OK (requires_action) since it was made
        self.explaining = None  # the explanation of its step (explain.Job), started when it came, or None
        self.done = threading.Event()

    def close(self, how):
        if not self.done.is_set():
            self.ended = how
            self.done.set()


class _Waiter:
    def __init__(self, turn=None):
        self.done = threading.Event()
        self.result = None
        self.error = None
        self.turn = turn        # the Turn a session/prompt request is for


class Client:
    def __init__(self, argv, cwd, env_extra=None, on_update=None, environ=None, on_permission=None,
                 on_blocked=None, on_late=None, limits_file=None, on_words=None,
                 background_subagents=False, on_worker=None, on_worker_end=None, on_cycle=None, on_subagent=None,
                 on_correction=None, one_turn=False, subagent_call=None):
        self.argv = list(argv)
        self.subagent_call = subagent_call  # the name of the tool call that starts a subagent (agy's invoke_subagent), for
                                            # an agent that reports no start or end of one of its own (_agy_subagent)
        self.one_turn = one_turn            # an agent that ends the turn it runs when sent another prompt (agy): a
                                            # prompt sent while a turn is open is held, and sent when that ends
        self.background_subagents = background_subagents   # declared at initialize (BACKGROUND_SUBAGENTS_META)
        self.on_subagent = on_subagent      # called with (its key, its WORKER_INFO) as a subagent the agent itself
                                            # started begins, in the foreground or the background (a Codex one as
                                            # its thread starts), on the reader thread, before on_worker
        self.on_worker = on_worker          # called with (its key, {name, tag, task, run}) as a subagent comes to
                                            # run in the background, on the reader thread
        self.on_worker_end = on_worker_end  # called with (its key, {name, tag, task, run}, status) as a worker
                                            # ends, on the reader thread
        self.on_cycle = on_cycle            # called with each Cycle once its result came, on the reader thread
        self.on_correction = on_correction  # called with one line of words for each count the agent program's own
                                            # list or state set right (reconcile), naming its source
        self.cwd = str(cwd)
        self.env = clean_environment(env_extra, environ)
        self.on_update = on_update
        self.on_permission = on_permission  # called with each Request as it comes, on a thread of its own
        self.on_blocked = on_blocked        # called with each blocked step that comes while no turn is open, or
                                            # that a worker's step was (its "worker")
        self.on_late = on_late              # called with (update, tag) for a tool call ending while no turn is open
        self.on_words = on_words            # called with the turn's tag each time words of the agent's message
                                            # come for the oldest open turn, on the reader thread
        self.limits_file = limits_file      # where the plan limits the agent reports are kept (write_limit), or None
        self.session_id = None
        self.config_options = []
        self.mode_id = None                 # the session's mode, from the agent's answers and updates
        self.capabilities = {}
        self.pgid = None
        self.program_killed = []            # the pids of the agent's own program a close had to KILL (program_first)
        self._proc = None
        self._lock = threading.RLock()      # the program's input, and the tables below
        self._next_id = 0
        self._pending = {}
        self._turns = []                    # the prompts sent whose turn has not ended, oldest first
        self._prompts_held = []             # one_turn: [(request id, turn, message)] of the prompts in _turns not sent yet
        self._ended = None                  # why the program ended, once it has
        self._replaying = False             # a session/load is under way: its history is read and dropped
        self._history = None                # called with each update of that history, or None to drop them
        self._stderr = ""
        self._stderr_done = threading.Event()   # set once the program's error output has ended
        self._threads = []
        self._asking = {}                   # the permission requests open now, by id, oldest first
        self._untold = []                   # requests not handed to on_permission yet, oldest first
        self._telling = False
        self._titles = {}                   # tool call id -> its title, the newest CALLS_KEPT
        self._calls = {}                    # tool call id -> what its updates told (call_facts), the newest CALLS_KEPT
        self._blocked = {}                  # tool call id -> its blocked step, the newest CALLS_KEPT
        self._tags = {}                     # tool call id, or "thread " and a subagent's thread id -> the tag of
                                            # the turn the call was started in, the newest CALLS_KEPT
        self._open = {}                     # tool call id -> True: seen starting, its end not seen yet
        self._opened = {}                   # tool call id -> [epoch seconds it was first seen starting, its tool]
        self._seen_at = clock()             # when the last session/update came
        self._own_at = clock()              # when the last one of the main conversation came (own_idle_seconds)
        self._baseline = None               # the pids below the program when it was ready
        self._commands = {}                 # tool call id of a command -> [first seen, ended or None], epoch seconds
        self._subagents = {}                # a subagent running now -> {name, tag, task, run, background}: a Claude
                                            # one by its call's id, a Codex one by "thread " and its thread id
        self._agy_uuids = {}                # subagent_call: the uuid an agy worker's steps start their ids with -> the key
                                            # of its subagent, learned from the first step that names it (_agy_key)
        self._tasks = {}                    # task id -> the key of its subagent, the newest CALLS_KEPT
        self._done_tasks = {}               # task id -> its subagent once it ended, for a run resumed later
        self._replaced = {}                 # task id -> (key, entry) of a run another run of its task replaced while it
                                            # was counted, so a late end or hand-back of it is told under its own name
        self._resulted_at = 0.0             # when the last result that was no placeholder came, time.time()
        self._aliases = {}                  # the Agent call that first started a subagent -> the key of its run now:
                                            # a resumed run's steps are stamped with the original call
        self._resumed = {}                  # task id -> the Agent call that first started it, for the workers a quit
                                            # cut off (set_resumed_calls), so a run resumed in a new client finds them
        self._parents = {}                  # tool call id -> the call of the subagent that made it, CALLS_KEPT
        self._cycle = None                  # the Cycle open now, or None
        self._joined = []                   # runs placeholder results answered, for the result that ends their model
                                            # call (_result)
        self._live = None                   # Claude Code's newest list of live tasks, {task id: {run, type, parent,
                                            # ambient, subagent, name}}, or None until it has sent one (it belongs to
                                            # one Claude Code process, so a client starts with none)
        self._live_seq = 0                  # how many lists came, so a count made after one is judged by a later one
        self._parent_of = {}                # task id -> the task that started it (parent_task_id), the newest kept
        self._cmds = {}                     # task id -> {call, tag, name} of each task that is no subagent's, from its
                                            # start: the card an agent's own background command is tied to
        self._waiting = {}                  # task id -> {key, one, seq}: a worker that only waits on background work of
                                            # its own (PAUSED), counted until the list holds nothing of it
        self._absent = {}                   # task id -> when the newest list first held nothing of a worker counted
        self._unseen = {}                   # task id -> when the list first held a subagent no start message named
        self._state = None                  # Claude Code's main-thread state (session_state_changed) last said
        self._state_at = 0                  # how many requests were closed when it said so (_answered)
        self._answered = 0                  # how many requests for a person's OK were closed, so a state that came
                                            # before the last one closed is not taken for a request made after it
        self._over = {}                     # Codex thread -> True once its subagent ended, until a call carries it on
        self._recheck = None                # the timer that looks at the list again once a doubt's gap has passed
        self._recheck_at = 0                # and the clock() time it is due at

    # -- the program
    def start(self):
        try:
            self._proc = subprocess.Popen(self.argv, cwd=self.cwd, env=self.env, stdin=subprocess.PIPE,
                                          stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                          start_new_session=True)
        except OSError as problem:
            raise AcpError("the agent's program did not start: %s" % (problem.strerror or type(problem).__name__))
        self.pgid = self._proc.pid
        for target in (self._read, self._read_stderr):
            thread = threading.Thread(target=target, daemon=True)
            thread.start()
            self._threads.append(thread)

    def stderr_tail(self):
        with self._lock:
            return self._stderr[-STDERR_SHOWN:].strip()

    def _ended_words(self, wait=0):
        """Why the program ended. wait is how many seconds to wait for its exit
        status when it is not known yet (a broken input is seen before the
        program is reaped; the reader has waited already when it ended)."""
        proc = self._proc
        code = proc.poll() if proc else None
        if code is None and wait and proc:
            try:
                code = proc.wait(wait)
            except subprocess.TimeoutExpired:
                pass
        tail = self.stderr_tail()
        words = "the agent's program ended" + (" (exit %s)" % code if code is not None else "")
        return words + (": " + tail if tail else "")

    def _read_stderr(self):
        try:
            for line in iter(self._proc.stderr.readline, b""):
                with self._lock:
                    self._stderr = (self._stderr + line.decode("utf-8", "replace"))[-STDERR_KEPT:]
        except (OSError, ValueError):
            pass
        finally:
            self._stderr_done.set()

    def _read(self):
        proc = self._proc
        try:
            for line in iter(proc.stdout.readline, b""):
                try:
                    message = json.loads(line.decode("utf-8", "replace"))
                except ValueError:
                    continue
                if isinstance(message, dict):
                    try:
                        self._dispatch(message)
                    except Exception:
                        pass    # one message the client could not follow does not end the reading
        except (OSError, ValueError):
            pass
        # the program has closed its output: whatever waits is told, once, and says why. Its exit
        # status and its last words on standard error can come a moment after its output closes,
        # so they are waited for first
        try:
            proc.wait(EXIT_SECONDS)
        except subprocess.TimeoutExpired:
            pass
        if proc.poll() is not None:
            self._stderr_done.wait(STDERR_SECONDS)
        with self._lock:
            self._ended = True
            self._cycle, self._joined = None, []    # the model never reported it done: nothing of it is told
            if self._recheck is not None:
                self._recheck.cancel()
            waiting, self._pending = list(self._pending.values()), {}
            asked, self._asking = list(self._asking.values()), {}
            self._prompts_held = []
        for request in asked:
            request.close("ended")
        for waiter in waiting:
            waiter.error = AcpClosed(self._ended_words())
            self._finish(waiter)
            waiter.done.set()

    def _finish(self, waiter):
        """The agent's answer to a prompt (or the end of its program) is in
        waiter: the turn it was for is over."""
        turn = waiter.turn
        if turn is None:
            return
        with self._lock:
            if turn in self._turns:
                self._turns.remove(turn)
            over = self._agy_ended(waiter)
            if self._cycle is not None and waiter.error is None:
                # it was sent while the cycle ran and its answer came first, with no result for the cycle: Claude
                # Code took it into the cycle, so what the cycle wrote is the turn's; nothing of the cycle is told
                turn.messages[:0] = self._cycle.messages
                self._cycle = None
            if self.background_subagents and waiter.error is None and not turn.resulted and self._turns \
                    and isinstance(waiter.result, dict) and waiter.result.get("stopReason") == "end_turn":
                # answered with no result of its own while later prompts were open: the Claude agent ends a turn so
                # when Claude Code takes the next prompt into its model turn, which goes on in those
                turn.folded_into = list(self._turns)
        if waiter.error is not None:
            turn.error = waiter.error
        else:
            turn.response = waiter.result
            turn.stop_reason = waiter.result.get("stopReason")
            cut = turn.cut_off()
            if cut is not None:
                del turn.messages[turn._retry_at:]
                turn.error = cut
        self._tell_workers([], over)    # before the turn is over, so the lane never sees a turn ended and its worker running
        turn.done.set()

    def _dispatch(self, message):
        method = message.get("method")
        if method is None:
            with self._lock:
                waiter = self._pending.pop(message.get("id"), None)
            if waiter is not None:
                if isinstance(message.get("error"), dict):
                    error = message["error"]
                    code = error.get("code") if isinstance(error.get("code"), int) else None
                    waiter.error = AcpError("the agent refused: %s" % (error.get("message") or error.get("code")),
                                            code=code,
                                            data=error["data"] if isinstance(error.get("data"), dict) else None,
                                            said=error["message"] if isinstance(error.get("message"), str) else None)
                else:
                    waiter.result = message.get("result") if isinstance(message.get("result"), dict) else {}
                self._finish(waiter)
                waiter.done.set()
                if self.one_turn and self._prompts_held:
                    self._send_held()
        elif "id" in message:
            self._answer_request(message)
        elif method == "$/cancel_request" and isinstance(message.get("params"), dict):
            with self._lock:
                request = self._asking.pop(message["params"].get("requestId"), None)
                if request is not None:
                    self._answered += 1
            if request is not None:
                request.close("withdrawn")
        elif method == "session/update" and isinstance(message.get("params"), dict):
            self._on_update(message["params"])
        elif method == RAW_SDK and isinstance(message.get("params"), dict):
            self._raw(message["params"])

    def _on_update(self, params):
        update = params.get("update")
        if isinstance(update, dict):
            with self._lock:
                replaying, sink = self._replaying, self._history
                turn = self._taken_in()
            if replaying:
                # the history of a conversation being loaded: read, and thrown away, or handed to the sink, which is
                # called outside the lock and never feeds on_update, a turn or the limits file
                if sink is not None and params.get("sessionId") == self.session_id:
                    try:
                        sink(update)
                    except Exception:
                        pass
                return
            step = late = worker = cycle = None
            mine = params.get("sessionId") == self.session_id
            if mine:
                if self.limits_file and update.get("sessionUpdate") == "usage_update":
                    write_limit(self.limits_file, update)
                parent = self._parent(update)
                if parent is None:
                    with self._lock:
                        self._own_at = clock()
                late = self._late(update, turn)
                self._seen(update)
                self._follow(update)
                step = self._step(update)
                if step is not None:
                    worker = self._worker_of(step["id"])
                if turn is None and parent is None and self.background_subagents:
                    cycle = self._in_cycle(update)
            if cycle is not None:
                cycle.add(update)
            if step is not None and worker is not None:
                # a worker's blocked step is its card's, whatever turn is open
                if self.on_blocked is not None:
                    try:
                        self.on_blocked(dict(step, worker=worker))
                    except Exception:
                        pass
            elif turn is not None and mine:
                if turn.add(update) and self.on_words is not None:
                    try:
                        self.on_words(turn.tag)
                    except Exception:
                        pass
                if step is not None:
                    turn.blocked.append(step)
            elif step is not None and self.on_blocked is not None:
                try:
                    # a step of a cycle of the agent's own names the cycle, whose card is known once it ended
                    self.on_blocked(dict(step, cycle=cycle) if cycle is not None else step)
                except Exception:
                    pass
            elif late is not None and self.on_late is not None:
                try:
                    self.on_late(update, late[0])
                except Exception:
                    pass
            if self.on_update is not None:
                try:
                    self.on_update(params)
                except Exception:
                    pass

    def _step(self, update):
        """A new blocked step this update reports ({id, title, reason} and the
        whole step, steps.record's name, command, tool and state "carried"), or
        None. Every tool call's title, command, description and tool are
        remembered on the way, and a step seen before only gets the reason it
        lacked."""
        ident = update.get("toolCallId")
        if not isinstance(ident, str) or not ident:
            return None
        with self._lock:
            if update.get("sessionUpdate") in ("tool_call", "tool_call_update"):
                if update.get("title"):
                    self._titles[ident] = steps.line_of(update["title"], TITLE_SHOWN)      # masked, then cut
                    _trim(self._titles)
                if not ident.startswith(REVIEW):
                    _remember(self._calls, ident, call_facts(update))
            if review_blocked(update):
                if ident in self._blocked:
                    return None
                title, reason = review_parts(update)
                full, _ = review_parts(update, None)
                step = self._blocked[ident] = self._whole(
                    ident, title or "", reason, {"raw": full, "title": None, "name": None, "tool": call_tool(update) or None})
                _trim(self._blocked)
                return step
            if not auto_blocked(update):
                return None
            reason = denied_reason(update)
            seen = self._blocked.get(ident)
            if seen is not None:
                if reason and not seen["reason"]:
                    seen["reason"] = steps.mask_secrets(reason)
                return None
            step = self._blocked[ident] = self._whole(ident, self._titles.get(ident, ""), reason,
                                                      self._calls.get(ident) or {})
            _trim(self._blocked)
            return step

    @staticmethod
    def _whole(ident, title, reason, facts):
        """A blocked step: the line's {id, title, reason}, with the whole step beside them."""
        command, cut = steps.command_of(facts.get("raw") or facts.get("title") or title, COMMAND_KEPT)
        one = steps.record(ident, command, facts.get("name"), facts.get("tool"), reason, "carried", cut)
        return dict(one, title=steps.mask_secrets(title))

    def _seen(self, update):
        """An update of the session: the quiet's clock starts again, a tool
        call is open from its start to its end (completed or failed), a
        command's times are kept (see the top of this file), and Codex's
        subagents running are kept with their names (_subagent) and told to the
        operator as workers."""
        ident = update.get("toolCallId")
        with self._lock:
            self._seen_at = clock()
            if update.get("sessionUpdate") not in ("tool_call", "tool_call_update") or not isinstance(ident, str) \
                    or not ident or ident.startswith(REVIEW):
                return
            started, ended = self._subagent(ident, update)
            status = update.get("status")
            if status in ENDED:
                self._open.pop(ident, None)
                self._opened.pop(ident, None)
            elif update.get("sessionUpdate") == "tool_call" or isinstance(status, str):
                self._open[ident] = True
                _trim(self._open)
                seen = self._opened.get(ident)
                if seen is None:
                    self._opened[ident] = [time.time(), call_tool(update)]
                    _trim(self._opened)
                elif not seen[1]:
                    seen[1] = call_tool(update)
            command = self._commands.get(ident)
            if command is None and is_command(update):
                command = self._commands[ident] = [time.time(), None]
                _trim(self._commands, COMMANDS_KEPT)
            if command is not None and status in ENDED and command[1] is None:
                command[1] = time.time()
        self._tell_workers(started, ended)

    def _subagent(self, ident, update):
        """Keeps Codex's subagents running now, and gives back ([(key, one)]
        that started, [(key, one, how it ended)] that ended), which the caller
        tells the operator of once it let go of _lock (_tell_workers). A call
        naming the threads it hands work to (receiverThreadIds) starts a
        subagent on each thread, named by the call's prompt. A call naming a
        thread (agentThreadId) with the activity started or interacted
        (followup_task, which also starts one this client never saw: a
        conversation picked up again) starts one on that thread, named by the
        last part of its path (agentPath), tagged by the turn the call was
        started in; it is started by the call itself, never by the later update
        that ends the call, so an end that came first is not undone. Each runs
        until an update naming that thread as ended (SUBAGENT_ENDS). The
        Claude agent's are kept from its own messages of their tasks (_task).
        Callers hold _lock."""
        raw = update.get("rawInput") if isinstance(update.get("rawInput"), dict) else {}
        ended = update.get("status") in ENDED
        began, over = [], []
        # Codex's adapter shows the last known state of each child a collab call names (agentsStates), which is
        # the child's own word: one shown ended is ended, and one shown running (or starting) counts, which a call
        # that only names a child that ended (a wait, a close) never starts again, as one that carries it on does
        states = raw.get("agentsStates") if isinstance(raw.get("agentsStates"), dict) else {}
        named = raw.get("receiverThreadIds") if isinstance(raw.get("receiverThreadIds"), list) else []
        resumes = update.get("title") in SUBAGENT_RESUMES
        for thread in [t for t in named if isinstance(t, str) and t] + [t for t in states if t not in named]:
            state = states.get(thread)
            shown = state.get("status") if isinstance(state, dict) else None
            key = "thread " + thread
            if shown in SUBAGENT_ENDS_SHOWN:
                one = self._subagents.pop(key, None)
                self._over[thread] = True
                _trim(self._over)
                if one is not None:
                    over.append((key, one, shown))
                continue
            if key in self._subagents or (shown is None and thread not in named) \
                    or (self._over.get(thread) and not resumes):
                continue
            if shown is not None and shown not in SUBAGENT_RUNNING:
                continue
            prompt = raw.get("prompt") if isinstance(raw.get("prompt"), str) else update.get("title")
            one = self._subagents[key] = self._thread_subagent(
                one_line(prompt or "a subagent", TITLE_SHOWN), self._tags.get(ident), thread, None,
                raw.get("prompt") if isinstance(raw.get("prompt"), str) else None)
            self._over.pop(thread, None)
            began.append((key, one))
        thread, kind = raw.get("agentThreadId"), raw.get("activityKind")
        if isinstance(thread, str) and thread:
            key = "thread " + thread
            if kind in SUBAGENT_STARTS and key not in self._subagents \
                    and not (ended and update.get("sessionUpdate") == "tool_call_update"):
                path = raw.get("agentPath") if isinstance(raw.get("agentPath"), str) and raw.get("agentPath") else None
                name = (path or "").rstrip("/").rsplit("/", 1)[-1] or "a subagent"
                one = self._subagents[key] = self._thread_subagent(
                    one_line(name, TITLE_SHOWN), self._tags.get(key) or self._tags.get(ident), thread, path)
                self._over.pop(thread, None)
                began.append((key, one))
            elif ended and kind in SUBAGENT_ENDS:
                one = self._subagents.pop(key, None)
                self._over[thread] = True
                _trim(self._over)
                if one is not None:
                    over.append((key, one, kind))
        if self.subagent_call and update.get("sessionUpdate") == "tool_call" and update.get("name") == self.subagent_call \
                and not ended and ident not in self._subagents and not self._over.get(ident) \
                and AGY_WORKER_ID.match(ident) is None:
            # agy tells no start of its subagents but the call that starts one (never marked as running: it is
            # completed at once, and names no id): the call's own id is the worker's. A call a worker makes (its
            # id starts with the worker's uuid) is its starter's business, as a Claude subagent's below one is
            one = self._subagents[ident] = self._agy_subagent(ident, raw, self._tags.get(ident))
            self._over.pop(ident, None)
            began.append((ident, one))
        return began, over

    @staticmethod
    def _agy_subagent(ident, raw, tag):
        """An agy subagent's entry from its invoke_subagent call's input (Prompt, Role, TypeName): kind agy, its
        brief the Prompt, named by the code name the brief opens with, else by its Role, else by its first line.
        agy gives it no id, so the call's own id (ident, the key) stands for it."""
        brief = raw.get("Prompt") if isinstance(raw.get("Prompt"), str) else None
        found = re.match(r"\s*Your code name is (?!now )(\S+)", brief or "")
        role = raw.get("Role") if isinstance(raw.get("Role"), str) else None
        name = (found.group(1).strip(".,:;") if found else "") or role or brief or "a subagent"
        return {"name": one_line(name, TITLE_SHOWN), "tag": tag, "task": None, "run": None, "background": True,
                "id": ident, "call": None, "path": None, "kind": "agy", "prompt": brief, "handed": None, "error": None}

    def _agy_key(self, ident):
        """The key of the agy subagent a step of its own is from, or None: a step's id is "<the worker's uuid>:<call id>",
        which no start message names, so the uuid is learned from the first such step, and only when exactly one
        running subagent has none yet (with several that could be it, nothing says which, and the step stays the
        agent's own). Callers hold _lock."""
        found = AGY_WORKER_ID.match(ident) if self.subagent_call and isinstance(ident, str) else None
        if found is None:
            return None
        key = self._agy_uuids.get(found.group(1))
        if key is None:
            free = [k for k, one in self._subagents.items() if one["kind"] == "agy" and k not in self._agy_uuids.values()]
            if len(free) != 1:
                return None
            key = self._agy_uuids[found.group(1)] = free[0]
        return key if key in self._subagents else None

    def _agy_ended(self, waiter):
        """The agy subagents over when the answer to a prompt came: agy sends no end of a subagent either, and keeps
        a prompt's turn open until its subagent reports back, so the answer to the last prompt open is the end of
        every subagent it is waiting on: completed, killed for a cancelled turn, failed for one the agent refused. An
        answer while a later prompt was sent (agy cut the turn short for it) ends none, and neither does the
        program's end. [(key, one, status)]; callers hold _lock."""
        if not self.subagent_call or isinstance(waiter.error, AcpClosed) or not self._subagents:
            return []
        held = [one[1] for one in self._prompts_held]
        if any(turn not in held for turn in self._turns):
            return []
        stop = waiter.result.get("stopReason") if isinstance(waiter.result, dict) else None
        how = "failed" if waiter.error is not None else "killed" if stop == "cancelled" else "completed"
        over = []
        for key in [k for k, one in self._subagents.items() if one["kind"] == "agy"]:
            over.append((key, self._subagents.pop(key), how))
            self._over[key] = True
        _trim(self._over)
        self._agy_uuids = {}
        return over

    @staticmethod
    def _thread_subagent(name, tag, thread, path, prompt=None):
        """A Codex subagent's entry: kind thread, its ID the thread, prompt its brief when the call that
        spawned it holds it."""
        return {"name": name, "tag": tag, "task": None, "run": None, "background": True, "id": thread, "call": None,
                "path": path, "kind": "thread", "prompt": prompt, "handed": None, "error": None}

    def _tell_workers(self, started, ended):
        """The operator told of Codex's subagents that started (on_subagent,
        then on_worker) and ended (on_worker_end, with how: the activity that
        ended it), outside _lock, on the reader thread."""
        for key, one in started:
            if self.on_subagent is not None:
                try:
                    self.on_subagent(key, {k: one[k] for k in WORKER_INFO})
                except Exception:
                    pass
            if self.on_worker is not None:
                try:
                    self.on_worker(key, {k: one[k] for k in WORKER_INFO})
                except Exception:
                    pass
        for key, one, how in ended:
            if self.on_worker_end is not None:
                try:
                    self.on_worker_end(key, {k: one[k] for k in WORKER_INFO}, how)
                except Exception:
                    pass

    def subagents(self):
        """[{name, tag, id, path}] of each subagent running now, oldest first,
        tag being that of the turn (or cycle) it was started in, when known; id
        a Claude subagent's task id or a Codex one's thread, path a Codex
        one's (else None): what a program that stops takes with it, which the
        operator names to the conversation it picks up again (lanes.py, a
        crash)."""
        with self._lock:
            return [{"name": one["name"], "tag": one["tag"], "id": one["id"], "path": one["path"]}
                    for one in self._subagents.values()]

    def set_resumed_calls(self, calls):
        """{task id: the Agent call that first started it} for the workers a
        restart cut off (the operator's record keeps each one's call): a run
        resumed in this client, which starts with a SendMessage call of its own
        while the steps it makes still name the original Agent call, is found
        by them (_task, _worker_of)."""
        with self._lock:
            self._resumed = {task: call for task, call in (calls or {}).items()
                             if isinstance(task, str) and task and isinstance(call, str) and call}

    def cycle_open(self):
        """Whether a cycle of the agent's own is open: it writes, or runs a
        step, with no turn open, and its result has not come yet."""
        with self._lock:
            return self._cycle is not None

    def _parent(self, update):
        """The call of the subagent an update is from: the one it is stamped
        with, else the one an earlier update of its tool call was stamped with,
        which is kept; None for the main conversation's."""
        ident = update.get("toolCallId")
        stamp = parent_stamp(update)
        with self._lock:
            if isinstance(ident, str) and ident:
                if stamp is not None:
                    self._parents[ident] = stamp
                    _trim(self._parents)
                else:
                    stamp = self._parents.get(ident)
        return stamp

    def _worker_of(self, ident):
        """The key of the worker a tool call is a step of (its own, or one of a
        subagent below it, walked up by the calls their updates were stamped
        with), or None."""
        with self._lock:
            for _ in range(NESTING_MOST):
                if not isinstance(ident, str) or not ident:
                    return None
                kept = self._agy_key(ident)
                if kept is not None:
                    return kept
                # a run resumed later has a key of its own, while its steps name the call that first started it
                key = self._aliases.get(ident)
                if key is None or key not in self._subagents:
                    key = ident
                one = self._subagents.get(key)
                if one is not None and one["background"]:
                    return key
                ident = self._parents.get(ident)
        return None

    def _in_cycle(self, update):
        """The cycle an update of the main conversation with no turn open goes
        to: the one open, or a new one when the agent writes, thinks or starts
        a tool call (see the top of this file); else None."""
        with self._lock:
            if self._cycle is None and update.get("sessionUpdate") in ("agent_message_chunk", "agent_thought_chunk",
                                                                      "tool_call"):
                self._cycle = Cycle()
            return self._cycle

    def _raw(self, params):
        """One of Claude Code's own messages, which the Claude agent passed on
        (RAW_SDK): a background task's start, change or end (_task), the list
        of live tasks (_live_list), the main thread's state (_session_state)
        or a result (_result)."""
        message = params.get("message")
        if params.get("sessionId") != self.session_id or not isinstance(message, dict):
            return
        with self._lock:
            if self._replaying:
                return
            self._seen_at = clock()
            if message.get("type") == "result":
                self._own_at = self._seen_at
        subtype = message.get("subtype") if message.get("type") == "system" else None
        if subtype in ("task_started", "task_updated", "task_notification"):
            self._task(message)
        elif subtype == "background_tasks_changed":
            self._live_list(message)
        elif subtype == "session_state_changed":
            self._session_state(message)
        elif message.get("type") == "result":
            self._result(message)

    def _task(self, message):
        """A background task started, changed or ended: which card a task is for
        and what is posted for it. Whether it still runs is the list's word
        (_live_list, reconcile). A subagent's task that its own starter is not
        another subagent's is kept from its start, by its call's id, with the
        tag of the turn that call was started in (or the cycle open then, else
        the oldest open turn's); it runs in the background while its start or a
        change says so, and ends at its first end (a notification, or a change
        to an ending status). A run that ends with no start of its own, a
        resumed subagent's, is one of the subagent its task names, in the
        background, tied to the turn the call that resumed it was started in
        when known. A task that is no subagent's is kept only for the call that
        started it, which says its card. Each subagent's start is told
        (on_subagent), in the foreground or the background; workers are told
        (on_worker, on_worker_end). A worker that completed while the list held
        a task it started itself only waits (PAUSED); any end of it after that
        but the repeat of the end that paused it, a stop or a failure of the
        run that paused it too, ends it, which Claude Code reports with no
        notification when the worker is stopped while it waits. An end message
        that names a run sorting before the run counted or waiting is that
        earlier run's end, told under its own name and card, and ends nothing
        that runs (_earlier_end); the end message of the run the operator
        ended by a hand-back or by the list confirms that end ("said")."""
        kind, task = message.get("subtype"), message.get("task_id")
        if not isinstance(task, str) or not task:
            return
        run = message.get("run_id") if isinstance(message.get("run_id"), str) and message.get("run_id") else None
        call = message.get("tool_use_id") if isinstance(message.get("tool_use_id"), str) else None
        patch = message.get("patch") if isinstance(message.get("patch"), dict) else {}
        began = started = ended = status = None
        earlier = False
        with self._lock:
            key = self._tasks.get(task)
            one = self._subagents.get(key) if key is not None else None
            parent = message.get("parent_task_id")
            wait = self._waiting.get(task)
            over = kind == "task_notification" or (kind == "task_updated" and patch.get("status") in TASK_ENDS)
            counted = one if one is not None else wait["one"] if wait is not None else None
            if over and run is not None:
                # an end message of Claude Code's names a run: the one of the last end the operator read is a repeat
                # that confirms it, and one sorting before the run counted (or waiting) is that earlier run's end,
                # which never ends the later run
                done = self._done_tasks.get(task)
                if done is not None and done["run"] == run:
                    done["how"] = "said"
                earlier = counted is not None and counted["run"] is not None and run < counted["run"]
            if earlier:
                ended, status = self._earlier_end(task, run, counted, patch.get("status") if kind == "task_updated"
                                                  else message.get("status"), call)
            elif kind == "task_started":
                if isinstance(parent, str) and parent:
                    self._parent_of[task] = parent
                    _trim(self._parent_of, COMMANDS_KEPT)
                if message.get("ambient") is True:
                    return      # Claude Code says it is no activity (a watcher, a task kept out of the transcript)
                if not message.get("subagent_type"):
                    # an agent's own background command, monitor or the like: its card is its call's
                    now = self._taken_in()
                    self._cmds[task] = {"call": call, "name": one_line(message.get("description") or "a task",
                                                                        TITLE_SHOWN),
                                        "tag": self._tags[call] if call in self._tags
                                        else (now.tag if now is not None else self._cycle)}
                    _trim(self._cmds, COMMANDS_KEPT)
                    return
                if parent:
                    return      # a subagent another subagent started: its starter's business, which the list holds
                key = call or "task " + task
                waiting = self._waiting.pop(task, None)
                self._absent.pop(task, None)
                self._unseen.pop(task, None)
                if waiting is not None:
                    self._subagents.pop(waiting["key"], None)
                began, started = self._begin(key, task, run, call, message.get("description"),
                                             message.get("is_backgrounded") is True)
            elif one is None:
                status = patch.get("status") if kind == "task_updated" else message.get("status")
                if wait is not None:
                    repeat = status == "completed" and (run is None or run == wait["one"]["run"])
                    if status in TASK_ENDS and not repeat:
                        ended = (wait["key"], wait["one"])
                elif kind == "task_notification":
                    done = self._done_tasks.get(task)
                    if done is not None and not (run is not None and run == done["run"]) and not (
                            run is None and not done.get("paused")):
                        # a resumed subagent's run that ended with no start of its own
                        tag = self._tags.get(call, done["tag"]) if call else done["tag"]
                        ended = (done["key"], {"name": done["name"], "tag": tag, "task": task, "run": run,
                                               "background": True, "id": task, "call": done.get("call"),
                                               "path": None, "kind": "task", "prompt": None, "handed": None,
                                               "error": None})
                if ended is None:
                    return
            elif kind == "task_updated":
                if patch.get("is_backgrounded") is True and not one["background"]:
                    one["background"] = True
                    started = (key, one)
                elif patch.get("is_backgrounded") is False:
                    one["background"] = False
                if patch.get("status") in TASK_ENDS:
                    ended, status = (key, one), patch["status"]
            else:
                ended, status = (key, one), message.get("status")
            if ended is not None:
                if status == "failed":
                    # Claude Code's words for why it failed: the change's error, or the notice's summary
                    words = patch.get("error") if kind == "task_updated" else message.get("summary")
                    ended[1]["error"] = words if isinstance(words, str) else None
                if not earlier:
                    status = self._worker_over(task, ended, status, run, "said")
        self._tell_task(began, started, ended, status)

    def _earlier_end(self, task, run, counted, status, call):
        """An end message that names a run sorting before the run of this task counted or waiting now (callers
        hold _lock): it ends nothing that runs. Gives back ((key, entry), status) to tell the end of, with the
        name, card and call of that run (the one a later run replaced, else built as for a resumed run that ended
        with no start of its own), or (None, None) for the repeat of an end read already. The last end the
        operator read is kept for the run that sorts last."""
        done = self._done_tasks.get(task)
        if done is not None and done["run"] == run:
            return None, None
        gone = self._replaced.get(task)
        if gone is not None and gone[1]["run"] == run:
            del self._replaced[task]
            ended = gone
        else:
            like = done if done is not None else counted
            tag = self._tags.get(call, like["tag"]) if call else like["tag"]
            ended = ("task %s run %s" % (task, run),
                     {"name": like["name"], "tag": tag, "task": task, "run": run, "background": True, "id": task,
                      "call": like.get("call"), "path": None, "kind": "task", "prompt": None, "handed": None,
                      "error": None})
        if done is None or done["run"] is None or run > done["run"]:
            self._done_tasks[task] = {"key": ended[0], "name": ended[1]["name"], "tag": ended[1]["tag"],
                                      "run": run, "call": ended[1].get("call"), "paused": False, "how": "said",
                                      "at": clock()}
            _trim_but(self._done_tasks, CALLS_KEPT, set(self._waiting))
        return ended, status

    def _worker_over(self, task, ended, status, run, how):
        """A worker's task ended (callers hold _lock): it leaves the subagents and the waiting, and the status
        it is told with, PAUSED when it completed while the list holds a task it started itself. how says whose
        word ended it: "said" (an end message of Claude Code's), "handback" (a hand-back, which answers an end
        and so is the end only when that message came after it) or "list" (the list's absence); only the first
        makes a list that still holds the run a late one for good (_ended_run)."""
        key, one = ended
        if run is not None:
            one["run"] = run
        self._waiting.pop(task, None)
        self._absent.pop(task, None)
        paused = bool(one.get("background")) and status == "completed" and self._held_below(task)
        if paused:
            status = PAUSED
            self._waiting[task] = {"key": key, "one": one, "seq": self._live_seq}
        self._subagents.pop(key, None)
        self._done_tasks[task] = {"key": key, "name": one["name"], "tag": one["tag"], "run": one["run"],
                                  "call": one["call"], "paused": paused, "how": how, "at": clock()}
        _trim_but(self._done_tasks, CALLS_KEPT, set(self._waiting))
        return status

    def _begin(self, key, task, run, call, description, background, tag=None):
        """A subagent's task starts (callers hold _lock): its entry, kept under key and tied to the turn or
        cycle its call was started in, or to tag when one is given (a run counted again, which keeps the card of
        the run that ended). Gives back ((key, entry) to tell on_subagent of, (key, entry) to tell on_worker of
        or None). A run of the task counted under another key, with another run, is kept in _replaced, so a late
        end of it is told under its own name."""
        now = self._taken_in()
        if tag is None:
            if key in self._tags:
                tag = self._tags[key]
            elif now is not None:
                tag = now.tag
            else:
                tag = self._cycle
        # the Agent call that first started the task: a run resumed later (a SendMessage call's) is
        # known by it from the one that ended here, or from the call the operator's record kept
        origin = (self._done_tasks.get(task) or {}).get("call") or self._resumed.get(task) or call
        if origin is not None and origin != key:
            self._aliases[origin] = key
            _trim(self._aliases)
        # a task has one run at a time: an entry of its kept under another key (one the list counted before its
        # start message came, or a run whose end was never read) is this run's, and goes
        for other in [k for k, o in self._subagents.items() if k != key and o.get("task") == task]:
            gone = self._subagents.pop(other)
            if gone["run"] is not None and run is not None and gone["run"] != run:
                self._replaced[task] = (other, gone)
                _trim(self._replaced)
        one = self._subagents[key] = {
            "name": one_line(description or "a subagent", TITLE_SHOWN), "tag": tag,
            "task": task, "run": run, "background": background, "seq": self._live_seq, "began": time.time(),
            "id": task, "call": origin, "path": None, "kind": "task",
            # the brief of the Agent call that started this run (None for a run a SendMessage call carried on)
            "prompt": ((self._calls.get(call) or {}).get("prompt") if call else None), "handed": None,
            "error": None}
        self._tasks[task] = key
        kept = {o["task"] for o in self._subagents.values()} | set(self._waiting)
        _trim_but(self._tasks, CALLS_KEPT, kept)
        return (key, one), ((key, one) if background else None)

    def _tell_task(self, began, started, ended, status):
        """The operator told, outside _lock, of a subagent that began, one that runs in the background now, and
        a worker that ended (with its status)."""
        if began is not None and self.on_subagent is not None:
            try:
                self.on_subagent(began[0], {k: began[1][k] for k in WORKER_INFO})
            except Exception:
                pass
        if started is not None and self.on_worker is not None:
            try:
                self.on_worker(started[0], {k: started[1][k] for k in WORKER_INFO})
            except Exception:
                pass
        if ended is not None and ended[1]["background"] and self.on_worker_end is not None:
            try:
                self.on_worker_end(ended[0], {k: ended[1][k] for k in WORKER_INFO}, status)
            except Exception:
                pass

    # -- Claude Code's own count: the list of live tasks and the main thread's state
    def _live_list(self, message):
        """Claude Code's list of every live background task (background_tasks_changed): replaces the one
        before, as the SDK's own doc says a consumer should, and the counts are compared with it
        (reconcile). A task is a worker's, or the starter's of the others, by parent_task_id; a task flagged
        ambient is not activity and is kept out."""
        listed = {}
        for entry in message.get("tasks") if isinstance(message.get("tasks"), list) else ():
            if not isinstance(entry, dict) or not isinstance(entry.get("task_id"), str) or not entry["task_id"]:
                continue
            parent, run, kind = entry.get("parent_task_id"), entry.get("run_id"), entry.get("subagent_type")
            listed[entry["task_id"]] = {
                "run": run if isinstance(run, str) and run else None,
                "type": entry.get("task_type") if isinstance(entry.get("task_type"), str) else None,
                "parent": parent if isinstance(parent, str) and parent else None,
                "ambient": entry.get("ambient") is True,
                "agent": kind if isinstance(kind, str) and kind else None,
                "name": one_line(entry.get("description") or "a task", TITLE_SHOWN)}
        with self._lock:
            if self._replaying:
                return
            self._live = listed
            self._live_seq += 1
            for task, entry in listed.items():
                if entry["parent"]:
                    self._parent_of[task] = entry["parent"]
            _trim(self._parent_of, COMMANDS_KEPT)
        self.reconcile("background_tasks_changed")

    def _chain(self, task):
        """The tasks above a task, nearest first: its parent_task_id, that task's own, and so on (the newest
        list first, else what the start messages said), NESTING_MOST at most. Callers hold _lock."""
        above, seen = [], {task}
        live = self._live or {}
        while len(above) < NESTING_MOST:
            entry = live.get(task)
            parent = (entry or {}).get("parent") or self._parent_of.get(task)
            if not parent or parent in seen:
                break
            above.append(parent)
            seen.add(parent)
            task = parent
        return above

    def _held(self, task):
        """Whether the newest list holds a task, or any task that was started below it (a worker's own
        commands and subagents, the ones below those). Ambient entries are no activity. Callers hold _lock."""
        live = self._live or {}
        return any(not entry["ambient"] and (name == task or task in self._chain(name))
                   for name, entry in live.items())

    def _held_below(self, task):
        """Whether the newest list holds a task started below this one, not the task itself. Callers hold _lock."""
        live = self._live or {}
        return any(not entry["ambient"] and name != task and task in self._chain(name) for name, entry in live.items())

    def reconcile(self, source="a decision"):
        """Compare what the client counts with Claude Code's newest list of live tasks, and correct it:
        a worker, running or waiting, the list holds nothing of for WAKE_GAP seconds has ended; a subagent
        the list holds that the client does not count, past LIVE_GAP, counts from now (a worker that
        waited and runs again, a run whose start was never read, a run a hand-back or the list's absence
        ended that the list still holds), unless the run it holds ended already as Claude Code's own end
        message said, or sorts before the last run that ended, which makes the list a late one
        (_ended_run). Each correction is told to
        on_correction in one line naming its source, and a worker is told on_worker_end (completed: an
        end no result came for) or on_worker as any other. Called at every list, and by the operator
        before every decision (going off, the handoff's safe moment, the lists of cards at work, an
        operator update, the record). Nothing is compared before the first list of this program came."""
        with self._lock:
            if self._live is None or self._ended:
                return
            ends, begins, notes = self._reconcile(source)
        self._fire(ends, begins, notes)

    def _reconcile(self, source):
        """What reconcile finds: ([(key, one, status)] ended, [(began, started)] begun, [lines for the log]);
        callers hold _lock."""
        ends, begins, notes = [], [], []
        now, due = clock(), []
        # a subagent in front is not a background task, so the list says nothing of it until it moves to the background
        counted = [(key, one, one["seq"], False) for key, one in self._subagents.items()
                   if one["kind"] == "task" and one["background"]]
        counted += [(w["key"], w["one"], w["seq"], True) for w in self._waiting.values()]
        for key, one, seq, wait in counted:
            task = one["task"]
            if self._held(task):
                self._absent.pop(task, None)
                continue
            if seq >= self._live_seq:
                continue        # no list has come since it was counted: the one at hand is older than the count
            since = self._absent.setdefault(task, now)
            if now - since < WAKE_GAP:
                due.append(since + WAKE_GAP)
                continue
            status = self._worker_over(task, (key, one), "completed", None, "list")
            ends.append((key, one, status))
            notes.append("Claude Code's list of live tasks no longer holds %s %s, so it is counted as ended (source: %s)"
                         % ("the waiting worker" if wait else "the worker", _named(one), source))
        running = {o["task"] for o in self._subagents.values()}
        for task, entry in self._live.items():
            if entry["ambient"] or entry["parent"] or not entry["agent"] or entry["agent"] == MAIN_SESSION \
                    or entry["type"] != "local_agent":
                continue
            wait = self._waiting.get(task)
            done = self._done_tasks.get(task)
            if task in running or (wait is not None and (wait["seq"] >= self._live_seq or entry["run"] is None
                                                         or entry["run"] == wait["one"]["run"])) \
                    or self._ended_run(task, entry["run"], now, due):
                # counted, or a run whose end was read already: a run that ended never runs again, so a list that
                # holds it is one that came late (_ended_run)
                self._unseen.pop(task, None)
                continue
            since = self._unseen.setdefault(task, now)
            if now - since < LIVE_GAP:
                due.append(since + LIVE_GAP)
                continue
            self._unseen.pop(task, None)
            if wait is not None:
                self._waiting.pop(task, None)
                self._absent.pop(task, None)
            began, started = self._begin("task " + task, task, entry["run"], None, entry["name"], True,
                                         tag=done["tag"] if done is not None else None)
            begins.append((began, started))
            if done is not None and entry["run"] is not None and entry["run"] == done["run"]:
                notes.append("Claude Code's list of live tasks still holds the worker %s that the operator had "
                             "counted as ended, so it is counted again (source: %s)" % (_named(began[1]), source))
            else:
                notes.append("Claude Code's list of live tasks holds %s %s that no start message told of, so it "
                             "is counted from now (source: %s)" % ("the worker" if wait is None
                                                                  else "the resumed worker",
                                                                  _named(began[1]), source))
        for task in [t for t in self._unseen if t not in self._live]:
            del self._unseen[task]
        if due:
            self._schedule_recheck(min(due))
        return ends, begins, notes

    def _ended_run(self, task, run, now, due):
        """Whether the newest list naming this run of a task is a late one (callers hold _lock): the run, or
        one the run sorts after, ended already, and a run that ended never runs again. A run sorting before the
        last one that ended is late (the SDK's run ids sort in the order the runs opened). The last one that
        ended is, when Claude Code's own end message said it (a list drops a task only after its end messages),
        and, when only the operator's reading did, for the gap that reading may be early in: WAKE_GAP after a
        hand-back (the end message may follow it), none after the list's absence; past it the list is believed
        and the run counts again. A run or a last run not known is never late. due gets the time a doubt ends."""
        done = self._done_tasks.get(task)
        if done is None or run is None or done["run"] is None:
            return False
        if run != done["run"]:
            return run < done["run"]
        how = done.get("how", "said")
        if how == "handback" and now - done["at"] < WAKE_GAP:
            due.append(done["at"] + WAKE_GAP)
            return True
        return how == "said"

    def _schedule_recheck(self, at):
        """Look at the list again at clock() time at, when the gap of the first doubt it holds has passed, unless a
        look is due sooner already (callers hold _lock)."""
        if self._ended or (self._recheck is not None and self._recheck_at <= at):
            return
        if self._recheck is not None:
            self._recheck.cancel()
        timer = threading.Timer(max(0.0, at - clock()) + 0.05, self._rechecked)
        timer.daemon = True
        self._recheck, self._recheck_at = timer, at
        timer.start()

    def _rechecked(self):
        with self._lock:
            if self._recheck is threading.current_thread():
                self._recheck = None
        self.reconcile("background_tasks_changed")

    def _fire(self, ends, begins, notes):
        """Tell the operator what a reconcile found, outside _lock."""
        for line in notes:
            if self.on_correction is not None:
                try:
                    self.on_correction(line)
                except Exception:
                    pass
        for began, started in begins:
            self._tell_task(began, started, None, None)
        for key, one, status in ends:
            self._tell_task(None, None, (key, one), status)

    def own_tasks(self, workers=True):
        """The agent's own tasks the newest list holds that no worker counts: its background commands and
        monitors (and a subagent running in front), one dict each: id (the task), call (the call that started
        it), tag (the turn's or cycle's it was started in, whose card it is for), name, and worker (the task
        of the worker whose command it is, else None). A task flagged ambient is none. workers=False leaves
        out what a worker's own commands started. Empty before the first list came."""
        with self._lock:
            live = self._live or {}
            counted = {o["task"] for o in self._subagents.values()} | set(self._waiting)
            found = []
            for task, entry in live.items():
                if entry["ambient"] or task in counted:
                    continue
                owner = next((t for t in self._chain(task) if t in counted), None)
                if owner is not None and not workers:
                    continue
                kept = self._cmds.get(task) or {}
                found.append({"id": task, "call": kept.get("call"), "tag": kept.get("tag"),
                              "name": kept.get("name") or entry["name"], "worker": owner})
        return found

    def _session_state(self, message):
        """Claude Code's main-thread state (session_state_changed). While it is not requires_action no request
        for a person's OK waits: one the adapter forgot, with no $/cancel_request, that the state said it
        waited on is closed ("withdrawn"). Idle closes whatever the model's last cycle left open: a cycle of
        the agent's own whose result never came (its runs unknown, so nothing is taken as answered), the
        placeholder results kept for it, and the main thread's tool calls that never reported an end."""
        state = message.get("state")
        if not isinstance(state, str):
            return
        cycle, gone, stale, notes = None, [], 0, []
        with self._lock:
            if self._replaying:
                return
            self._state, self._state_at = state, self._answered
            if state == REQUIRES_ACTION:
                for request in self._asking.values():
                    request.confirmed = True
            else:
                gone = [r for r in self._asking.values() if r.confirmed]
                for request in gone:
                    del self._asking[request.id]
                    self._answered += 1
            if state == "idle":
                self._joined = []
                if self._cycle is not None:
                    cycle, self._cycle = self._cycle, None
                    cycle.runs = []
                if not self._turns:
                    for ident in [i for i in self._open if self._worker_of(i) is None]:
                        self._open.pop(ident, None)
                        self._opened.pop(ident, None)
                        command = self._commands.get(ident)
                        if command is not None and command[1] is None:
                            command[1] = time.time()
                        stale += 1
        if gone:
            notes.append("%d request(s) for the person's OK that Claude Code no longer waits on were closed "
                         "(source: session_state_changed)" % len(gone))
        if cycle is not None:
            notes.append("a model cycle of the agent's own whose result never came was closed, as Claude Code is "
                         "idle (source: session_state_changed)")
        if stale:
            notes.append("%d tool call(s) that never reported an end were closed, as Claude Code is idle "
                         "(source: session_state_changed)" % stale)
        for request in gone:
            request.close("withdrawn")
        for line in notes:
            if self.on_correction is not None:
                try:
                    self.on_correction(line)
                except Exception:
                    pass
        if cycle is not None and self.on_cycle is not None:
            try:
                self.on_cycle(cycle)
            except Exception:
                pass

    def _result(self, message):
        """A result: what ends a model cycle. One that ends background tasks'
        cycle (task_runs) names the run of the task whose end started it; a
        placeholder (num_turns 0, no error) keeps its run for the result that
        ends the same model call, which is the next result that is no
        placeholder, whatever its origin: that one takes every run kept, so
        none is left over for a later cycle. With no turn open, the cycle open
        now (or one that wrote nothing) ends with those runs and goes to
        on_cycle; with a turn open, that turn took those runs in, and a cycle
        taken by it is told as such, holding no words: so does a prompt's
        result that ends a model call whose placeholders answered ends. But
        when that turn holds words and no result of its own yet, and the result
        did not take its prompt in, those words are the cycle's (_taken_in):
        they leave the turn, and the cycle goes to on_cycle with them, taken by
        no turn. A result whose model call failed (failed_result: its is_error
        flag, unless auto mode only refused actions it could not check and the
        call ran to its end) ends the cycle with no runs, and takes the runs
        kept, so nothing is taken as answered. A result of
        another origin with no turn open ends the cycle open now with no
        runs. A hand-back that comes before Claude Code says its worker ended
        is that worker's end: the worker ends here (a pause when a task of its
        own is still listed, as for any end), with the time the cycle opened
        (WORKER_INFO's handed), and the operator is told of it before the
        cycle, so the cycle's words are posted on the worker's card; the end
        message that follows is a repeat (_task). It ends only a run that
        began before the result that came before this one: Claude Code hands a
        report back once its run ended, and the model call that answers it
        begins after that, so a run begun since (one SendMessage carried on
        inside that very call) is not the run handed back; the end the
        hand-back answers is the earlier run's, which waits, or, when that
        run's end message has not come yet, the run the new one replaced,
        which ends here (its end message then is a repeat)."""
        over = []
        cycle = self._ended_cycle(message, over)
        for ended, status in over:
            self._tell_task(None, None, ended, status)
        if cycle is not None and self.on_cycle is not None:
            try:
                self.on_cycle(cycle)
            except Exception:
                pass

    def _ended_cycle(self, message, over):
        """The cycle a result ends, or None when it ends none (_result); the
        worker ends a hand-back of a report that came before them makes are
        added to over, each (its entry, its status), for _result to tell. A
        hand-back ends only a run that began before the last result that was
        no placeholder (_resulted_at)."""
        ends, run = task_runs(message)
        back = handed_back(message)
        failed = failed_result(message)
        took = took_prompt(message)
        placeholder = message.get("num_turns") == 0 and not failed
        with self._lock:
            since = self._resulted_at
            if not placeholder:
                self._resulted_at = time.time()
            if back is not None:
                # a hand-back of a subagent's report answers the end of that subagent's last run; one that came
                # before Claude Code said the worker ended is the worker's end, unless the run counted began after
                # the result before this one: Claude Code hands a report back only once its run ended, and this
                # model call began after that, so a run started since (a SendMessage in this very call) is no run
                # that is handed back, and the end it answers is the earlier run's, which waits, or, when that
                # run's end message has not come yet, the run the new one replaced, which ends here
                key = self._tasks.get(back)
                one = self._subagents.get(key) if key is not None else None
                handed = self._cycle.opened if self._cycle is not None else time.time()
                if one is not None and one["kind"] == "task" and one["background"] and one.get("began", 0) <= since:
                    one["handed"] = handed
                    over.append(((key, one), self._worker_over(back, (key, one), "completed", one["run"],
                                                               "handback")))
                elif one is not None and one["kind"] == "task" and one["background"]:
                    gone, done = self._replaced.get(back), self._done_tasks.get(back)
                    if gone is not None and gone[1]["background"] and one["run"] is not None \
                            and gone[1]["run"] < one["run"] and (
                            done is None or done["run"] is None or gone[1]["run"] > done["run"]):
                        del self._replaced[back]
                        gone[1]["handed"] = handed
                        self._done_tasks[back] = {"key": gone[0], "name": gone[1]["name"], "tag": gone[1]["tag"],
                                                  "run": gone[1]["run"], "call": gone[1]["call"], "paused": False,
                                                  "how": "handback", "at": clock()}
                        _trim_but(self._done_tasks, CALLS_KEPT, set(self._waiting))
                        over.append((gone, "completed"))
                ends, run = True, (self._done_tasks.get(back) or {}).get("run")
            if ends and placeholder:
                if run is not None:
                    self._joined.append(run)
                return
            joined = []
            if not placeholder:
                # any other result ends the model call the placeholders before it came in, whatever started that
                # call: their runs are its own, and none is left over for a later cycle, for another card
                joined, self._joined = self._joined, []
            if failed:
                runs = []
            elif ends:
                runs = [r for r in joined + [run] if r is not None]
            else:
                # a prompt's result with its turn open: that turn took in the ends the placeholders answered
                runs = list(joined) if took and self._turns else []
            cycle = self._cycle
            if self._turns and cycle is not None:
                # a prompt was sent while this cycle ran, and waited (_taken_in): a result that took it in says
                # Claude Code folded it into the cycle, whose words are then the turn's; any other ends the cycle
                # on its own, and the prompt comes next
                self._cycle = None
                if took:
                    turn = self._turns[0]
                    turn.messages[:0], cycle.messages = cycle.messages, []
                    turn.resulted = True
                    cycle.taken = turn
            elif self._turns:
                turn = self._turns[0]
                if took:
                    turn.resulted = True
                if not runs:
                    return
                cycle = Cycle()
                if not took and not turn.resulted and turn.messages:
                    # this cycle's words, which came after the prompt was sent and before anything else of the
                    # cycle did (_taken_in): the prompt is taken in only by a later model call, so they are the
                    # cycle's, and go with it to the card of the end it answered
                    cycle.messages, turn.messages = turn.messages, []
                    turn._last_chunk = False
                else:
                    cycle.taken = turn
            else:
                if cycle is None and not ends:
                    return
                self._cycle = None
                cycle = cycle if cycle is not None else Cycle()
            cycle.runs = runs
            if back is not None:
                cycle.handed = back
        return cycle

    def turns_open(self):
        """How many prompts were sent and not ended."""
        with self._lock:
            return len(self._turns)

    def open_tags(self):
        """The tags of the turns open now, oldest first."""
        with self._lock:
            return [turn.tag for turn in self._turns]

    def _taken_in(self):
        """The oldest open turn whose prompt Claude Code has taken in, as far as
        the client can tell, or None (callers hold _lock). A prompt sent while a
        cycle of the agent's own runs waits in Claude Code's queue, so until the
        cycle's result what comes is the cycle's (_result): a worker it starts,
        a request it makes, its words. A cycle that sent nothing before the
        prompt went is not seen here: its words go to the turn until its result
        says they were the cycle's (_result)."""
        if self._cycle is not None:
            return None
        return self._turns[0] if self._turns else None

    def open_calls(self, workers=True):
        """How many tool calls were seen starting and not ending; workers=False
        leaves out a worker's own steps (and those of subagents below it)."""
        with self._lock:
            if workers:
                return len(self._open)
            idents = list(self._open)
        return sum(1 for ident in idents if self._worker_of(ident) is None)

    def open_call_details(self, workers=True):
        """What open_calls counts: one dict for each tool call seen starting and
        not ending, oldest first: id, tool (the Claude agent's tool name, else
        the call's kind, '' when neither came), title (one line, as the agent
        gave it), worker (whether it is a step of a worker, or of a subagent
        below one) and started (epoch seconds it was first seen, None when not
        known). workers=False leaves out a worker's own steps, as open_calls
        does."""
        with self._lock:
            rows = [(ident, self._opened.get(ident), self._titles.get(ident, "")) for ident in self._open]
        found = []
        for ident, seen, title in rows:
            worker = self._worker_of(ident) is not None
            if worker and not workers:
                continue
            found.append({"id": ident, "tool": seen[1] if seen else "", "title": title, "worker": worker,
                          "started": seen[0] if seen else None})
        return found

    def open_call_tags(self, workers=True):
        """The tag of the turn each tool call that was seen starting and not
        ending was started in (None when that is not known, as for a call
        started with no turn open), one for each call, oldest first: what says
        which card a command that runs on after its turn is for (open_calls
        counts them). workers=False leaves out a worker's own steps (and those
        of subagents below it), as open_calls does."""
        with self._lock:
            tags = [(ident, self._tags.get(ident)) for ident in self._open]
        return [tag for ident, tag in tags if workers or self._worker_of(ident) is None]

    def idle_seconds(self):
        """Seconds since the agent's last session/update (or since it was ready)."""
        with self._lock:
            return clock() - self._seen_at

    def own_idle_seconds(self):
        """Seconds since the main conversation's last session/update, or the
        last result of a model cycle (or since it was ready): what its
        subagents do does not count."""
        with self._lock:
            return clock() - self._own_at

    def mark_ready(self):
        """The program is set up: its quiet clock starts, and the processes below
        it now are the ones it needs."""
        with self._lock:
            self._seen_at = self._own_at = clock()
        self._baseline = descendant_pids(self._proc.pid) if self._walked() else None

    def _walked(self):
        """Whether the processes below the program can be looked at: it is one
        this client started."""
        return bool(self.pgid)

    def new_processes(self, workers=True):
        """How many processes below it that were not there at mark_ready are
        its work, as the top of this file says (a
        zombie does not count); None when that cannot be told. workers=False
        leaves out what a worker's own commands started."""
        if self._baseline is None or not self._walked():
            return None
        now = processes_below(self._proc.pid)
        if now is None:
            return None
        with self._lock:
            ends = time.time()
            commands = list(self._commands.items())
        spans = [(start - COMMAND_SLACK, (ends if end is None else end) + COMMAND_SLACK)
                 for ident, (start, end) in commands if workers or self._worker_of(ident) is None]
        return work_below(now, self._baseline, self._proc.pid, spans, process_groups())

    def new_process_details(self, workers=True):
        """What new_processes counts: one dict for each process that is the
        agent's work now, in pid order: pid, parent (its parent's pid),
        parent_command, started (epoch seconds, from ps's elapsed time) and
        command (its command line, as ps shows it, one line); None when that
        cannot be told, as for new_processes."""
        if self._baseline is None or not self._walked():
            return None
        now = processes_below(self._proc.pid)
        if now is None:
            return None
        with self._lock:
            ends = time.time()
            commands = list(self._commands.items())
        spans = [(start - COMMAND_SLACK, (ends if end is None else end) + COMMAND_SLACK)
                 for ident, (start, end) in commands if workers or self._worker_of(ident) is None]
        pids = work_pids(now, self._baseline, self._proc.pid, spans, process_groups())
        lines = process_commands(pids + [now[pid][0] for pid in pids])
        return [{"pid": pid, "parent": now[pid][0], "parent_command": lines.get(now[pid][0], ""),
                 "started": now[pid][2], "command": lines.get(pid, "")} for pid in pids]

    def close_session(self):
        """Ask the agent to close the session (session/close) when it offers that.
        True when it answered; never raises."""
        offered = self.capabilities.get("sessionCapabilities") if isinstance(self.capabilities, dict) else None
        if not isinstance(offered, dict) or not isinstance(offered.get("close"), dict) or self.session_id is None:
            return False
        try:
            self.request("session/close", {"sessionId": self.session_id}, timeout=CLOSE_SECONDS)
        except AcpError:
            return False
        return True

    def _late(self, update, turn):
        """For a tool call update: while a turn is open, the call (and each
        subagent thread it names) is remembered with that turn's tag, and None
        is given back; with none open, a call ending (completed or failed) that
        is not a review gives back a one-item tuple, the tag of the turn it was
        started in (None when that is not known); anything else gives None."""
        ident = update.get("toolCallId")
        if update.get("sessionUpdate") not in ("tool_call", "tool_call_update") or not isinstance(ident, str) \
                or not ident or ident.startswith(REVIEW):
            return None
        raw = update.get("rawInput") if isinstance(update.get("rawInput"), dict) else {}
        with self._lock:
            if turn is not None:
                self._tags[ident] = turn.tag
                threads = raw.get("receiverThreadIds") if isinstance(raw.get("receiverThreadIds"), list) else []
                if isinstance(raw.get("agentThreadId"), str) and raw.get("activityKind") in SUBAGENT_STARTS:
                    # a subagent started, or carried on, in this turn: its end belongs to this turn's card
                    threads = list(threads) + [raw["agentThreadId"]]
                for thread in threads:
                    if isinstance(thread, str) and thread:
                        self._tags["thread " + thread] = turn.tag
                _trim_but(self._tags, CALLS_KEPT, set(self._open) | set(self._subagents))
                return None
            if update.get("status") not in ENDED:
                return None
            if ident in self._tags:
                return (self._tags[ident],)
            thread = raw.get("agentThreadId")
            return (self._tags.get("thread " + thread) if isinstance(thread, str) and thread else None,)

    def _follow(self, update):
        """The session's options and mode, as the agent changes them."""
        kind = update.get("sessionUpdate")
        if kind == "config_option_update" and isinstance(update.get("configOptions"), list):
            self._options(update["configOptions"])
        elif kind == "current_mode_update" and isinstance(update.get("currentModeId"), str):
            self.mode_id = update["currentModeId"]

    def _options(self, config_options, modes=None):
        """The session's options as the agent gave them, and its mode: the one in
        modes (an answer's modes field) when given, else the mode option's."""
        self.config_options = config_options or []
        current = modes.get("currentModeId") if isinstance(modes, dict) else None
        if not isinstance(current, str):
            for option in options_of(self.config_options, "mode"):
                current = option.get("currentValue")
                break
        if isinstance(current, str):
            self.mode_id = current

    def _answer_request(self, message):
        params = message.get("params") if isinstance(message.get("params"), dict) else {}
        if message.get("method") != "session/request_permission":
            self._send({"jsonrpc": "2.0", "id": message["id"],
                        "error": {"code": METHOD_NOT_FOUND, "message": "Method not found"}})
            return
        call = params.get("toolCall") if isinstance(params.get("toolCall"), dict) else {}
        called = call.get("toolCallId")
        # a client the agent tells the call's subagent in the request itself is told so; another holds it
        worker = self._worker_of(parent_stamp(call)) if parent_stamp(call) else self._worker_of(called)
        with self._lock:
            # an id that is not text finds no remembered call (a list or an object cannot be looked up)
            remembered = self._calls.get(called) if isinstance(called, str) and called else None
            request = Request(message["id"], params, self._taken_in(), worker, remembered)
            # Claude Code said it waits for an OK since the last request closed: this is the one it waits on
            request.confirmed = self._state == REQUIRES_ACTION and self._state_at == self._answered
            if request.options:
                self._asking[request.id] = request
        if not request.options:
            request.close("cancelled")
            self._send({"jsonrpc": "2.0", "id": request.id, "result": {"outcome": {"outcome": "cancelled"}}})
            return
        if self.on_permission is not None:
            with self._lock:
                self._untold.append(request)
                if self._telling:
                    return
                self._telling = True
            threading.Thread(target=self._tell, daemon=True).start()

    def _tell(self):
        """Hand each request to on_permission, in the order the requests came, off
        the reader thread."""
        while True:
            with self._lock:
                if not self._untold:
                    self._telling = False
                    return
                request = self._untold.pop(0)
            try:
                self.on_permission(request)
            except Exception:
                pass

    def title(self, ident):
        """The title the agent last gave the tool call ident, on one line, masked and cut, or ''."""
        with self._lock:
            return self._titles.get(ident, "")

    def asking(self):
        """The permission requests open now, oldest first."""
        with self._lock:
            return list(self._asking.values())

    def answer_permission(self, ident, option_id):
        """Answer the open request ident with its option option_id. True when the
        answer was sent; False when the request is no longer open (answered,
        withdrawn, or its program ended). AcpError for an option the request
        does not offer."""
        with self._lock:
            request = self._asking.get(ident)
            if request is None:
                return False
            if option_id not in [o["optionId"] for o in request.options]:
                raise AcpError("the request offers no option %r" % (option_id,))
            del self._asking[ident]
            self._answered += 1
        request.close("answered")
        self._send({"jsonrpc": "2.0", "id": ident,
                    "result": {"outcome": {"outcome": "selected", "optionId": option_id}}})
        return True

    def cancel(self):
        """Stop the session's work (session/cancel), then answer every request
        still open "cancelled", as ACP asks of a client that cancels. The prompts
        sent before it end "cancelled", the ones still queued behind the turn
        that is running included. AcpError when the program has ended."""
        if self.session_id is None:
            raise AcpError("there is no session to cancel")
        self._send({"jsonrpc": "2.0", "method": "session/cancel", "params": {"sessionId": self.session_id}})
        with self._lock:
            self._open = {}     # the work a cancel stops reports no end
            self._opened = {}
            asked, self._asking = list(self._asking.values()), {}
            self._answered += len(asked)
        for request in asked:
            request.close("cancelled")
            try:
                self._send({"jsonrpc": "2.0", "id": request.id, "result": {"outcome": {"outcome": "cancelled"}}})
            except AcpError:
                pass

    def _send(self, message):
        line = (json.dumps(message) + "\n").encode("utf-8")
        with self._lock:
            if self._ended:
                raise AcpClosed(self._ended_words())
            try:
                self._proc.stdin.write(line)
                self._proc.stdin.flush()
                return
            except OSError:
                wait = EXIT_SECONDS     # a broken pipe: the program has gone, and its exit status is a moment behind
            except ValueError:
                wait = 0                # its input was closed by close()
        raise AcpClosed(self._ended_words(wait))

    def request(self, method, params, timeout=60):
        """The result of one request, or AcpError: the agent refused, the
        program ended, or no answer came in time."""
        waiter = _Waiter()
        with self._lock:
            if self._ended:
                raise AcpClosed(self._ended_words())
            self._next_id += 1
            ident = self._next_id
            self._pending[ident] = waiter
        try:
            self._send({"jsonrpc": "2.0", "id": ident, "method": method, "params": params})
        except AcpError:
            with self._lock:
                self._pending.pop(ident, None)
            raise
        if not waiter.done.wait(timeout):
            with self._lock:
                self._pending.pop(ident, None)
            raise AcpError("the agent did not answer %s within %d seconds" % (method, timeout))
        if waiter.error is not None:
            raise waiter.error
        return waiter.result

    # -- the steps
    def initialize(self):
        capabilities = {"fs": {"readTextFile": False, "writeTextFile": False}, "terminal": False}
        if self.background_subagents:
            capabilities["_meta"] = json.loads(json.dumps(BACKGROUND_SUBAGENTS_META))
        result = self.request("initialize", {
            "protocolVersion": PROTOCOL,
            "clientCapabilities": capabilities,
            "clientInfo": {"name": CLIENT_NAME, "title": CLIENT_TITLE, "version": client_version()},
        })
        if result.get("protocolVersion") != PROTOCOL:
            raise AcpError("the agent speaks ACP version %s, and this operator speaks version %s"
                           % (result.get("protocolVersion"), PROTOCOL))
        self.capabilities = result.get("agentCapabilities") or {}
        return result

    def new_session(self, folder, meta=None, directories=None):
        """Open a new session in folder, with directories (absolute paths)
        beside it when given, which only an agent that offers_directories
        takes."""
        if not isinstance(folder, str) or not os.path.isabs(folder):
            raise AcpError("a session needs an absolute folder")
        params = {"cwd": folder, "mcpServers": []}
        added = _directories(directories)
        if added:
            params["additionalDirectories"] = added
        if meta:
            params["_meta"] = meta
        result = self.request("session/new", params, timeout=120)
        if not isinstance(result.get("sessionId"), str):
            raise AcpError("the agent gave no session id")
        self.session_id = result["sessionId"]
        self.mode_id = None
        self._options(result.get("configOptions"), result.get("modes"))
        return result

    def resume_session(self, session_id, folder, how, meta=None, directories=None, history=None):
        """Pick up the conversation session_id, which this agent held before its
        program was ended, in folder: how is "resume" or "load" (way_back), with
        directories beside the folder as for new_session. The history a load
        sends back is read and thrown away, unless history is given (a function
        of one update): it is called with each update of the loaded session's
        history, in order, on the reader thread, until the load is answered; a
        resume sends no history, so it is never called then. Raises AcpError
        when the agent will not (it no longer knows the conversation, say)."""
        if how not in ("resume", "load"):
            raise AcpError("the agent offers neither session/resume nor session/load")
        if not isinstance(folder, str) or not os.path.isabs(folder):
            raise AcpError("a session needs an absolute folder")
        if not isinstance(session_id, str) or not session_id:
            raise AcpError("there is no recorded conversation to pick up")
        params = {"sessionId": session_id, "cwd": folder, "mcpServers": []}
        added = _directories(directories)
        if added:
            params["additionalDirectories"] = added
        if meta:
            params["_meta"] = meta
        self.session_id = session_id
        with self._lock:
            self._replaying = how == "load"
            self._history = history if self._replaying and callable(history) else None
        try:
            result = self.request("session/" + how, params, timeout=PICK_UP_SECONDS)
        finally:
            # the program sends the history before it answers, and this reads in order
            with self._lock:
                self._replaying = False
                self._history = None
        self.mode_id = None
        self._options(result.get("configOptions"), result.get("modes"))
        return result

    def model(self):
        """(value, name) of the model the session is set to, or None."""
        return current_model(self.config_options)

    def set_model(self, wanted, value=None):
        """Set the session to the model whose id or name holds the wanted word,
        found by the value it was listed under when it is given, before any
        word inside (choose_model). Raises AcpError, and nothing is set, when
        there is none; and when the agent's answer does not show the choice as
        the current one."""
        option_id, chosen, _ = choose_model(self.config_options, wanted, value)
        self._set_config(option_id, chosen)
        now = self.model()
        if now is None or now[0] != chosen:
            raise AcpError("the agent did not switch to the %s model" % wanted)
        return now

    def _set_config(self, option_id, value):
        result = self.request("session/set_config_option",
                              {"sessionId": self.session_id, "configId": option_id, "value": value})
        if isinstance(result.get("configOptions"), list):
            self._options(result["configOptions"])

    def mode(self):
        """The id of the mode the session is in, or None when the agent never said."""
        return self.mode_id

    def set_mode(self, mode_id):
        """Ask the agent to put the session in mode_id (session/set_mode) and
        return the mode it is in after, which may be another: the agent's
        updates sent before its answer are read by then. Raises AcpError when
        the agent refuses."""
        self.request("session/set_mode", {"sessionId": self.session_id, "modeId": mode_id})
        return self.mode_id

    def option(self, category):
        """The value the session is set to in the option of a category, or None."""
        item = current_item(self.config_options, category)
        return item["value"] if item is not None else None

    def offers(self, category):
        """The values the agent offers in the option of a category, in order."""
        return [item["value"] for option in options_of(self.config_options, category) for item in _items(option)]

    def set_option(self, category, value):
        """Set the session's option of a category (thought_level for the effort,
        say) to value, exactly as the agent names it. Raises AcpError, and nothing
        is set, when the agent offers no such option or no such value; and when
        its answer does not show the value as the current one."""
        options = options_of(self.config_options, category)
        if not options:
            raise AcpError("the agent offers no %s option" % category)
        if value not in [item["value"] for item in _items(options[0])]:
            raise AcpError("the agent offers no %s %r (it offers: %s)"
                           % (category, value, ", ".join(item["value"] for item in _items(options[0]))))
        self._set_config(options[0].get("id"), value)
        if self.option(category) != value:
            raise AcpError("the agent did not set its %s to %s" % (category, value))
        return value

    def start_prompt(self, text, tag=None):
        """Send one prompt and return its Turn at once, not waiting for the
        agent. turn.wait() gives it back when the turn has ended. tag is kept as
        turn.tag before the prompt goes. For an agent that takes one turn at a
        time (one_turn: a prompt sent during a turn ends that turn at once),
        a prompt sent while another is open is held, not sent: its turn is open
        from now (turns_open counts it), and it goes out when the turn before it
        has ended, in the order given (_send_held)."""
        if self.session_id is None:
            raise AcpError("there is no session to prompt")
        turn = Turn(tag)
        waiter = _Waiter(turn)
        message = None
        with self._lock:
            if self._ended:
                raise AcpClosed(self._ended_words())
            self._next_id += 1
            ident = self._next_id
            message = {"jsonrpc": "2.0", "id": ident, "method": "session/prompt",
                       "params": {"sessionId": self.session_id, "prompt": [{"type": "text", "text": text}]}}
            self._pending[ident] = waiter
            held = self.one_turn and bool(self._turns)
            self._turns.append(turn)
            if held:
                self._prompts_held.append((ident, turn, message))
                return turn
        try:
            self._send(message)
        except AcpError:
            with self._lock:
                self._pending.pop(ident, None)
                if turn in self._turns:
                    self._turns.remove(turn)
            raise
        return turn

    def _send_held(self):
        """one_turn: send the oldest held prompt when no prompt that was sent is open, and the next ones
        the same way. A held prompt the program's input will not take fails its turn as the program's end
        does (AcpClosed). Called on the reader thread after each answer to a prompt."""
        while True:
            with self._lock:
                held = [one[1] for one in self._prompts_held]
                if not self._prompts_held or any(turn not in held for turn in self._turns):
                    return
                ident, turn, message = self._prompts_held.pop(0)
                waiter = self._pending.get(ident)
            try:
                self._send(message)
                return
            except AcpError as problem:
                with self._lock:
                    self._pending.pop(ident, None)
                if waiter is None:
                    continue
                waiter.error = problem
                self._finish(waiter)
                waiter.done.set()

    def prompt(self, text, timeout=300, tag=None):
        """One turn: the text as one text block, waited for. Returns a Turn.
        timeout=None waits for as long as the turn takes."""
        turn = self.start_prompt(text, tag)
        try:
            return turn.wait(timeout)
        except AcpError:
            if not turn.done.is_set():
                with self._lock:
                    if turn in self._turns:
                        self._turns.remove(turn)
            raise

    # -- the end
    def _group_alive(self):
        try:
            os.killpg(self.pgid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            return True
        return True

    def _signal_group(self, number):
        try:
            os.killpg(self.pgid, number)
        except (ProcessLookupError, PermissionError):
            pass

    def _tree(self, tree, program_running):
        """The processes below the program and below each one already in tree,
        {pid: start}, added to tree (a new one is returned too), from one read
        of ps. The program is a root only while it is running here (its pid
        is not reused before it is reaped); the rest are looked below by their
        own pids, since a program's end hands what it started to process 1."""
        roots = set(tree)
        if program_running:
            roots.add(self._proc.pid)
        found = processes_below_any(roots) if roots else {}
        fresh = {}
        for pid, seen in (found or {}).items():
            if pid not in tree:
                tree[pid] = fresh[pid] = seen[2]
        return fresh

    def started_at(self):
        """When the program's process started, as the process table says it
        (epoch seconds, up to a second late), or None when it cannot be told:
        recorded with its pid, so a later operator knows the process it finds
        there is this one (end_leftover)."""
        proc = self._proc
        seen = (process_table() or {}).get(proc.pid) if proc is not None else None
        return seen[2] if seen is not None else None

    def close(self, grace=CLOSE_GRACE, program_first=False):
        """End the program and everything below it: the processes below it are
        read by parent process id before its input closes (a shell an agent
        started in a session of its own is outside the program's group), then
        its input is closed and the group and each of them is sent TERM; new
        processes that come below the program or below any of them meanwhile
        are sent TERM too, and whatever is left after the grace gets KILL.
        Reaps the program. Safe to call twice.

        program_first (an agent whose entry says end_program_first: Claude
        Code) ends the agent's own program, which the adapter started, before
        any of that, while the adapter's input is open and it has had no signal
        (_end_program); the pids it had to KILL are kept in program_killed."""
        proc = self._proc
        if proc is None:
            return
        with self._lock:
            if self._recheck is not None:
                self._recheck.cancel()
        if program_first and proc.poll() is None and self._walked():
            self.program_killed = _end_program(proc.pid)[1]
        tree = {}
        if self._walked():
            self._tree(tree, proc.poll() is None)
        try:
            proc.stdin.close()
        except (OSError, ValueError):
            pass
        self._signal_group(signal.SIGTERM)
        signal_pids(list(tree), signal.SIGTERM)
        stop = time.monotonic() + grace
        looked = time.monotonic()
        while time.monotonic() < stop and not (proc.poll() is not None and not self._group_alive()
                                               and not any_running(tree)):
            if time.monotonic() - looked >= TREE_LOOK:
                looked = time.monotonic()
                signal_pids(list(self._tree(tree, proc.poll() is None)), signal.SIGTERM)
            time.sleep(0.05)
        if proc.poll() is None or self._group_alive():
            self._signal_group(signal.SIGKILL)
        signal_pids(still_running(tree), signal.SIGKILL)
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            pass
        stop = time.monotonic() + 5
        while (self._group_alive() or any_running(tree)) and time.monotonic() < stop:
            time.sleep(0.05)
        for thread in self._threads:
            thread.join(timeout=2)
        for pipe in (proc.stdout, proc.stderr):
            try:
                pipe.close()
            except (OSError, ValueError):
                pass
        self._proc = None


def _trim(kept, most=None):
    """Drop the oldest entries of a dict past most, or past CALLS_KEPT."""
    while len(kept) > (CALLS_KEPT if most is None else most):
        del kept[next(iter(kept))]


def _trim_but(kept, most, alive):
    """Drop the oldest entries of a dict past most whose keys are not in alive: what still runs is never
    forgotten for the want of room."""
    for key in list(kept):
        if len(kept) <= most:
            break
        if key not in alive:
            del kept[key]


def _named(one):
    """A worker as the log names it: its name in quotes, cut."""
    return '"%s"' % one_line(one.get("name") or "a worker", 40)
