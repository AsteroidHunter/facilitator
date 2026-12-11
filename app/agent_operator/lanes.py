"""The orchestrators this operator runs, one per project, and its record of them.

The board's answer to each poll of this Mac's operator names the projects whose
agent the operator is to start by itself (wanted: a card or a reminder waits
on a project of this Mac, with no agent listening on its lane; server.py,
agents started by themselves). Each also says whether the board trusts the
project's folder (trusted; server.py, folder trust): the person said yes to the board's question about it in the
board's folder picker, or Claude Code trusts it, or it was a project before
the board asked. The operator never starts an agent in a folder that is not
trusted: it posts nothing on the card, and its log says so once for what waits.
For each other one it is not running or starting already, the operator (want),
on a thread of its own:

  - fences the project's folder (below);
  - picks the agent's conversation up again when the record has one: the same
    agent and name, its program started and the conversation given back, as a
    reload does (below), and the model, mode and effort set again. An agent
    that says it no longer knows the conversation (ACP's Resource not found,
    acp.not_found) gets a new one, with a new name, as follows. A pick-up that
    fails any other way (no answer in time, the program ending, another
    refusal) is tried again with a new program, PICK_UP_TRIES in all; after
    that the start has failed (below), and the record keeps the agent's name
    and conversation for the next try;
  - otherwise chooses the agent (agents.choose: Claude Code when it is signed
    in with a Claude plan, else Codex when it is signed in with ChatGPT) and
    starts it on the entry's defaults, or the harness, model and effort the
    person picked in Settings, Default orchestrator (below).

A start that fails answers the card itself: the operator takes the lane's next
card (a listen call and its confirmation, naming no agent, so the reply is
credited to none) and replies with the reason in plain words and what fixes it
(cards.start_failed_texts). That answers the card, so nothing loops, and the
lane is started again only once a message or a reminder newer than what waited
then comes (since, in the board's answer). The lane's other cards wait until then.

An agent that fails while it holds a card (its program ends or breaks in the
middle of the card's turn) leaves the lane's claim on it, which the board
takes back after 15 minutes; the card then makes the lane wanted again, and the
agent is picked up again and handed it. A crash is the exception, confirmed
only by the agent's program exiting or its pipe closing (acp.AcpClosed), never
by a slow turn or a long silence: the operator tells the board at once (POST
/crash, a pop-up on the Mac board and the phone that says Facilitator is
restarting the agent), starts that lane's agent again at once on the same
conversation, and hands it the card straight back under the same claim, with
a line saying its program stopped and why, to check what it already did
before redoing anything, and the subagents of that card (or of no card known)
that stopped with it by name (cards.crash_text; Lanes.crashed); a worker of
another card that stopped with it is told of on its own card, as after a
restart (below). The record keeps the card as working and
the crash (its card, the reason and the subagents' names) until the card is
handed back. When it cannot be started again (its sign-in, its download or
its program; the Claude plan's usage limit reached), the pop-up says why and
the one step that fixes it, and the card is answered as for a start that
failed. The record counts the failures on the
card (failures: the card and how many times running), and once the agent has
failed FAILS_PER_CARD times on the same card it is not handed it again: the
operator posts what the agent last wrote on it, or lets the claim go with
nothing posted (POST /release) when it wrote nothing, and starts the lane again
only once something newer than that comes, as after a failed start; a second
crash on the same card says so in a pop-up too. A turn on
the card that ends without a failure clears the count, and a new conversation
started for the lane (the agent no longer knew the old one) keeps it.

A lane's cards go to one agent at a time: only the operator listens on a lane
(the board refuses a listen call without its mark), so the agent it starts
there is the lane's only one.

Each program is started with MARK_ENV (FACILITATOR_OPERATOR_AGENT=1), by which
the facilitator skill's inspect tells an agent the operator started from one
started by hand, which it answers nothing.

Starting one:

  - looks the agent's name up in the agents table (agents.py), which nothing the
    board sends can add to, finds Node, installs the agent's pinned program into
    the operator's folder when it is not installed yet, and reads the agent's
    sign-in; a name that is not in the table, no Node new enough, an install
    that fails and a sign-in that is not a Claude plan's (for Claude Code) or
    ChatGPT's (for Codex) are each refused in a plain sentence, which goes to
    the operator's log as well. A start that names no agent gets the first that
    can start here (agents.choose): Claude Code when it is signed in, else Codex;
  - fences the project's folder as the folder picker does (folders.py): its real
    path inside the home folder, no hidden folder, no link out of it;
  - starts the agent's program (acp.py), opens a session in the folder, sets it
    up (below), gives it its code name and writes the record. What the agent is
    (INTRO, with its code name and the rule for its workers' names) rides at the
    top of the first card it is handed, which saves the agent a turn; the record
    says whether it went (introduced), so a conversation picked up before its
    first card came is told then;
  - then listens for the project's cards on its lane, one listen call for the
    project, and hands each card to the agent as it comes (cards.py): the next
    card is handed over as soon as the board gives it, even while the agent's
    last turn is still open, since the Claude agent queues a prompt and ends a
    turn that is only held open for a worker. The listen call names the agent
    by its code name (claude-opus-5-5-xhigh-irm-19-1; agent_names.py beside this
    folder, the board's own rule), which the board stores for the lane and on the
    cards the agent answers, and shows shortened (opus-19-1).

The program is started on the model the session is to be set up on (_launch,
agents.py start_env: ANTHROPIC_MODEL for Claude Code): the model the agent model
setting picks, else for a pick-up the one recorded, else the entry's alias for
Default; a conversation read back (_Helper.read_back) is loaded on the one
recorded. Claude Code and its adapter read that variable before the model saved
in the person's own settings, which the agent shares, so a session is never
begun on that model, switched through it, or put back on it by the adapter on
a pick-up or a load. A model the agent does not list (it makes up a row of its
own for the variable's value) is refused as a missing pick is; for Default, the
agent's own default row is set instead, with a line in the log naming the model
that row runs. The variable reaches the commands the agent runs too, so a
`claude` one starts without --model runs on it.

Setting a session up, after session/new and after every resume or load, goes
model, then mode, then effort: a model switch can change the mode the agent
allows, and the efforts it offers are the model's. The model is the one asked
for, or the one recorded, or the one the agent model setting picks (below), or
else the entry's default (agents.py: Opus 5.5 for Claude, gpt-6-astra for
Codex), found in the agent's live list. A picked model is one the agent's
pinned version knows (agent_names.MODELS). Claude Code can leave a model the
account has off its list (agents.py, pick_env), so a session a model is
picked for is opened naming that model by its id, which puts it on the list
(Orchestrator._meta), and the model is found there by its id when the list
has no row of its own for it. An agent that does not offer the picked model,
or refuses it, refuses the set-up, with a line in the log naming the models it
offers when it is not offered; no other model is ever set in its place. With
no pick, an agent that offers no such default model
stays on its own default (set to its default row when it was started on the
entry's alias, above), with a line in the log naming it. The
mode is the entry's: auto for Claude, Auto review (agent) for Codex, set with
session/set_mode, or with the session's mode option for an agent that answers
session/set_mode with nothing (Codex), and read back. An agent that will not
take it, or puts the session in another mode (the Claude agent uses Accept
edits when the model has no auto mode), is put in Manual mode (the entry's
manual_mode: Claude's default, Codex's workspace-write), never one that
accepts edits or skips the asking, and the first reply it posts says so in one
line of the operator's own (cards.MANUAL_LINE); an agent that takes neither is
not started. The effort is the one recorded, or the one the agent model
setting picks (below), or else the entry's default (xhigh), when the model
offers it; when it does not, the model's own default stays, with a line in
the log.

The agent's name is its code name, its real name: the full id of the model it
runs on, lower case with each separator a hyphen (claude-opus-5-5, gpt-6-astra;
for Default, the model it resolves to, agent_names.DEFAULT_MODELS), the effort the
session is set to (xhigh; "default" while the model's own stays), the date code of
the local day its conversation started and a number, as
claude-opus-5-5-xhigh-irm-19-1 (agent_names.code_name; the date code is the months
since year 0 in base 36, then the day, so irm is November 2026, and the number
counts the project's conversations of that model's class, opus, sonnet, haiku,
fable, astra, ... (model_class), on that day from 1, whatever their version or
effort). It is made at the start, which opens a new conversation, and kept for as
long as that conversation goes on: a reload, a pick-up, going off and a restart
keep it, and a switch of its model or effort (below) renames it (agent_names.renamed):
the new model and effort, the same day and the first free number of the new
model's class (claude-opus-5-5-xhigh-irm-19-1 is claude-fable-5-2-xhigh-irm-19-1,
or, for a change of effort alone, claude-opus-5-5-high-irm-19-2). A handoff, a
switch to the other agent and a conversation the agent no longer knows each start a
new conversation, which has a new name. A name is never given twice in a project:
the record's names lists every one the project has had (the newest PAST_KEPT), and
the number is the first of its class and day that none of them has, a name from
before this form (opus-irm-19-1, opus-irm15, opus-irm15.2) having its own. A name
already given keeps its form wherever it is read (agent_names.is_code_name); only a
new name takes the form above. The person is shown the name shorter (opus-19-1;
agent_names.shown_name): the board does that, the agent writes it in its replies.
A conversation an earlier operator named (lane, class and a UTC time) is given its
code name when it is picked up, from the day it started (_name_old), and its cards
keep the label they stored. The agent is told its name, how it is shown, the date
code of the day and how its workers are named (a worker's is its code name, a slash,
then its own model's id, effort, the date code of the day it starts and its number
among the workers it started: claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-2)
in INTRO; in a line above its next card when it was set up before the names (the
record's told: the name and day it was last told), when its name changes with a
switch of its model or effort, and when a new day's date code comes, once each
(_lead); a compaction of its conversation clears told, so the next card says it
again. INTRO also names the agent's harness's cheaper model, which its merge workers
and its workers' helpers run on (agents.py, cheaper_model; cheaper_line), or says none
is named; the record's told holds the line it was last told, and a line above its next
card tells it once when the line changes (TOLD_CHEAPER). The operator does not make or
check a worker's name: the agent gives it, as the first line of the worker's brief
and the start of the call's description, which is what the operator keeps for the
worker (below), so its wind-down, crash and late-work messages name workers by
their code names.

The agent model setting. The board's answer to each poll carries what the person
picked in Settings, Default orchestrator: the model (model: a value of
agent_names.MODELS, or "" for Default, Facilitator's own choice), the harness
(harness: claude or codex, "" for Default) and the effort (effort: a level of
agent_names.EFFORTS, "" for Default, which is xhigh), which the operator keeps
as one text (Lanes.follow; agent_names.setting_text, which is the model's value
alone while no harness and no effort is picked). They are the board's, the same
for every project: there is no harness of a project's own. A harness the person
said yes to at setup (agents/chosen.json) names the agent; a model of another
harness is then Default. With no harness picked, a model names its agent; one of
an agent the person did not say yes to, one not in the list, or one this
operator's pinned agent does not know (agent_names.offered), counts as Default,
whose agent is the first said yes to (Claude Code when both). A harness picked
with Default for its model is that agent on its own default model, and no other
agent is tried for it. An effort is the one the model accepts
(agent_names.EFFORT_LEVELS; one it does not is Default). A new conversation
starts on the picked agent, model and effort. A conversation set up before the setting changed (the
record's follows is the setting it was set up by, the text above; Default for a
record that has none) takes the new setting at the top of its next listen call
once no turn of it is open and no request for the person's OK waits: a pick of
its own agent, or Default with its own agent, switches the model of the
conversation in place (a change of the effort alone sets it again),
model, mode and effort set again as above, and the next listen call names the
new code name, with the model's class changed, so the card's ticket follows it.
A turn open when the setting changes ends on the model it began on, and a card
handed over while it is still open is worked on that model too; the switch
comes before the first
card handed over with no turn open. When the setting changes, the listen call
of each agent with no turn open is cut (cards.Board.cut) and opened again, so
the switch comes before the next card, and so does a turn's end that leaves no
turn open. A pick of the other agent has this conversation write the handoff
doc the other agent starts from, once nothing of it runs (the switch doc,
below), then ends it, as going off does (below), and the lane's next card or
reminder starts the agent asked for in a new conversation from that doc; the
old conversation's id goes to past_sessions. A conversation that is off when
the setting asks for the other agent is picked up on its own agent first, at
the lane's next card or reminder, to write that doc before any card is handed
to it. One whose own plan has run out has a separate agent write the doc (A
separate agent, below). Without a doc to write (below) the pick ends this one,
as going off does, and the other agent starts with no doc. A pick the agent lists only in a session opened naming it (the
session was not, and its list lacks the model) ends the agent the same way, and
the lane's next card or reminder picks the conversation up opened naming it. A
conversation picked up again after the setting changed (an agent that went
off, was stopped or failed) is set up by the new setting as it is picked up,
so a model the agent does not offer or refuses fails the pick-up, and the card
is answered as for any start that failed (above): one reply, and no new try
until a newer message or reminder. A switch in place that fails ends the
agent, recorded failed with the reason and with nothing posted, and the lane's
next message is answered so by its pick-up.

A refusal is the plain reason, with the step that refused (Refusal.kind);
nothing is recorded for one. A start that got as far as the program and then
failed (the model, the mode) is recorded as failed, with the reason.

The record is agents.json in the operator's folder, for this account alone,
written whole each time: per agent its name, which agent, the ACP
conversation id, the lane and folder, the folder its program was started from
(program_folder), the Node folder it runs on (node_folder), its program's process
id and when that process started (pid, pid_start: epoch seconds), by which an
operator that starts finds the program a dead operator left running and ends it
(Lanes.end_leftovers), the cards it has been handed (ids only), the cards whose
turns are open now (working, ids only), when it started (epoch seconds), the
model (by its name), and its id in the agent's list (model_id), by which a
pick-up finds it when its name is gone, the effort (None when the model's own
default stays), the mode, the agent model setting it was set up by (follows),
the workers running now (workers: each one's card, name and ID, below), the workers a quit cut off that
the agent has not been told of in a turn that ended (cut_off_workers, below), the last token use,
whether it was told what it is (introduced), the
code name and day it was last told (told), every code name the project has had
(names, the newest PAST_KEPT; the project's, so it carries over to a new
conversation), the
card it last failed on and how many times running (failures, or None), the
card its program stopped on, why and the subagents that stopped with it, each with
its name and ID, until that card is handed back (crash, or None), whether
its next start opens a new conversation from a handoff (fresh, below, or None),
where a handoff of its conversation stands (handoff, below, or None), the
agent model setting a switch to the other agent could not get a handoff doc for
(no_doc_for, below, only while it is so) and why in words (no_doc_why, a short
reason of the operator's own, kept until the other agent starts, whose first reply
says it), the folder it was last told of while
its project's folder has been renamed since (moved_from, or None), and its
state (running, stopped, failed with the reason). It holds no key and no
message text. A record written by an earlier operator, with the person's name
for an agent and no effort or mode, is brought back with that name, and set to
the default effort; one with no introduced was told in a turn of its own.

A project's folder renamed. The board follows a project's folder renamed in
Finder by itself (server.py, "the folder watch") and names each of its lanes'
folders in every answer to a poll (folders: lane to folder, a lane whose folder
is in question left out; follow_folders). A conversation is told of the move
once: when it is picked up in a folder other than the one the record names, the
record keeps the folder it was last told of (moved_from, kept through a second
rename that came before it was told) and the first message after the pick-up
says so (cards.MOVED_FOLDER). A running agent whose lane is named another
folder, or no folder, works from a path that is gone or doubtful, so it is
ended at once, as the operator's own end ends it, with the record still saying
it ran: with a turn, a worker or a request open, or a handoff doc still to be
written, it is brought back at once in
the folder named, on the same conversation, as a reload brings one back (its
cut card handed again, its workers named as stopped), or, with no folder named,
held until a later answer names one; one with nothing open is recorded off and
starts on its next card. An agent the record says ran, whose folder is not
there when the operator starts, is held until the board's first answer, and
then brought back where it names the folder, or recorded failed as before when
it names none. An answer with no folders (an older board's) changes nothing.

Each pin of an agent's package is installed in a folder of its own (agents.py),
so an agent keeps running from its folder while a new pin installs beside it.
The folders of other pins are removed when the operator starts and after each
start, but never one an agent of this operator uses or is still starting from,
nor one the record says a running agent was started from (tidy).

Going off. An agent that is quiet for QUIET_SECONDS (33 minutes), checked every
QUIET_EVERY seconds, is ended and the record says off, keeping its conversation,
name, model and effort; nothing is posted on any card for it, and the lane's
next card or reminder starts it again on the same conversation as any wanted
lane does. Quiet means nothing is running: no turn open, no worker running and
no cycle of the agent's own open (below), no worker's result waiting to be
posted, no card being handed over or answered, no request for the person's OK,
no step the operator owes a card, no
tool call the agent reported starting and not ending (a subagent's and a
background terminal's included), no background command or monitor on Claude
Code's own list of live tasks (acp.py, own_tasks), no session/update for the
whole time, and for an agent whose entry says group_check (no list holds what a
command left behind) no process below the program that one of its commands
started after it was ready (acp.py, new_processes; a server Claude Code starts
for the session is not one). Every count of what an agent runs is compared with
the agent program's own word before it is read: Claude Code's list of live
tasks (background_tasks_changed, which holds every worker, running or waiting,
and the commands each started, by parent_task_id) and its main-thread state, and
Codex's agentsStates; the client sets a count right and says so in one line of
the log naming the source (acp.Client.reconcile, called by _reconcile at the
green list, the going-off and handoff checks, the record and the quiet word the
operator publishes). A start or end message only says which card a task is for
and what is posted. Going off sends session/close when the agent offers it,
then ends the program's whole process group and the listen call, and writes a
line to the log.
The record also keeps the ids of the conversations the lane had before
(past_sessions, ids only), which the board reads to count their tokens as
board use (tokens.py).

A new conversation from a handoff. The operator's own step (Lanes.start_fresh;
no route, button or command calls it) is given a text the lane's conversation
wrote for the one after it, and the file it was kept in, if any. With the
lane's agent running, it goes ahead only when nothing of it runs
(Orchestrator._nothing_running), else nothing changes: the record's fresh is
written (doc: that file's path or None; since; session, below), the text is
kept in memory, and then the agent is ended as a switch to the other agent ends
it (moved_off). One that is off gets the mark alone. The lane's next card or
reminder then starts a new conversation, on the agent the record names unless
the agent model setting asks for the other one, model, mode and effort set up
as for any new one, and its first message is what the agent is (INTRO),
PREVIOUS_LINE, the text, the project's lessons file (the folder's lessons.md: its text with its word count and
path, or a line saying there is none yet and where to make it; Orchestrator._lead), then the card. After a restart the text is read from doc; with neither, the mark is
cleared, with a line in the log, and the lane goes on with its conversation. The
record stays on the previous conversation (its session, name, model, effort and
past_sessions as they were) until a turn of the new one ends well, with
end_turn and the agent not failing; until then it names the new conversation
only in fresh's session, which the board counts as board use too. Then the
record moves to the new conversation, the previous id goes to past_sessions,
and fresh is cleared. Until then fresh also keeps a copy of the new
conversation's own fields (entry; OWN_FIELDS). Before that, an operator
restart with a turn of the new
conversation open or a request of its own for the person's OK waiting, brings
the new conversation back, as a reload does (its cards handed to it again, it
told of the worker the restart ended), and the record stays on the previous
one until a turn of it ends well; with nothing of it open, the lane's next
card starts another new conversation. A new conversation that cannot start
has the previous one picked up in its place (not when the setting asks for the
other agent); and one that fails on its card
counts the failure on the card as any agent's does. The mark stays in each
case, so the lane's next start tries again, and a try that never answered is a
past conversation from then on.

When a handoff is due, and the safe moment. The board's answer to each poll
carries the auto-handoff threshold the person picked in Settings (handoff: a
percent, agent_names.handoff_percent), which the operator keeps
(Lanes.follow_handoff). Until the first one comes nothing is judged: the
operator has no threshold of its own. A conversation is due
whenever its agent's usage report says it is at or above that percent of its
context window (used of size; a report with no positive size says nothing), not
only when it crosses the threshold: one already above it when the operator
starts, or when the threshold is lowered, is due at its next report, and a
change of the threshold judges each running agent's conversation at once by its
last one. The record's handoff says so ({stage: "due", since, doc: None, tries:
0}), written once while it stays due. A due conversation whose report falls
under the threshold is due no more, with a line in the log: its agent compacted
it, or the threshold was raised, which clears it at once for a running agent and
at the next look for one picked up again. Only a merely due one is: a handoff
that is winding (its workers paused, their notes in the record), writing its
doc, or due again with the notes of workers it stopped, is kept, whatever the
threshold or a compaction says. The safe moment is
the first moment after that when nothing of the agent runs, by the test going off uses
(Orchestrator._nothing_running) with no quiet time, workers running and their
own steps left out (they are brought to a close first, below). Cards and
reminders waiting for the lane do not hold it back: once a handoff is due, the
next moment when the agent's turn has ended and nothing of the agent runs is the
safe moment, however much waits on the board, so a person writing on cards
never keeps a due handoff from going ahead (an agent just started is first
handed a card, the one that started it or the one a crash or a restart hands
it again, and the moment is looked for from that turn's end; one brought back
with no card to hand it, for a doc still to be written, say, waits for none:
the cards that waited for the lane when it listens are taken first, as after a
doc try that rolled back, and the moment comes at once after them). A turn already
running is never cut: the handoff waits for it to end. It is looked for at the
top of each listen call, after the agent model setting, and no listen call is
opened for it, since that would hand the old conversation a waiting card; the
waiting cards and reminders stay on the board and the new conversation takes
them after the handoff. The board hands a lane one card at a time, so a card
sent during a turn waits until that turn's reply lands, and it would hand that
card the instant the reply lands to the listen call open then: so while a
turn runs holding its card's claim, the listen calls hand over no card (take=0
on /wait) and only keep the turn's claim, unless a request for the person's OK
or its answer waits, since that answer comes as a claim (_claims_owed), and
only for an agent whose turns end while its workers go on (the Claude agent
taking background subagents, Codex): one that holds a turn open for a worker
until the next card comes is handed its cards as before.
Whatever else runs (a background command, a process one started, a worker,
steps owed to a card, a result being posted) leaves the listen calls handing
cards over as any, since its end does not come with a turn's. The
usage report that makes a conversation due comes as its turn ends: the listen
call open then, made before, is cut (_judge), which is safe while the lane
holds the turn's claim, as the board hands no card until its reply lands, so
the end of the turn that made it due is already the moment. A board
from before take=0 hands the card over all the same, and the moment comes at
the end of that card's turn. No listen call is ever cut for the
moment: the board may be handing it the lane's next card at that instant.
When a due handoff (or a step of one) finds no safe moment at a listen call's
check, one line in the operator's log names every condition that blocks it
(Orchestrator._say_what_blocks): the open tool calls (id, tool, title or
command cut, whether a worker's, when it started), the processes counted as
work (pid, start, command cut, parent), each non-empty list or flag of
_nothing_running, and the listen check's own holds (no card handed since the
agent started, cards to take first after a doc try rolled back), with a short
summary and no key, address, prompt or message text. It is looked at and said
at most once every HANDOFF_BLOCK_GAP seconds, so an agent at work, whose calls
change all the time, writes few lines: a block that changed is said at the
first look after that, and one that stays the same once every
HANDOFF_BLOCK_EVERY seconds.
Instead, once a handoff can go ahead (HANDOFF_GOES_AHEAD), the listen calls of
a due conversation wait HANDOFF_LISTEN seconds at most, so the loop looks again
soon after the agent's work ends. From the safe moment the lane takes no card:
no listen call is open, so the board keeps the lane's cards and reminders
waiting, and the lane's agent stays this operator's running one, so the board's
wanted lanes start no second agent for it. A moment that passes with no
handoff is not taken again until something of the agent has run, and going off
is never decided while the moment is (Orchestrator._settling). The moment goes
to the log, once each time the conversation becomes due, and on to
Lanes.hand_off; while a handoff cannot go ahead (HANDOFF_GOES_AHEAD is off) the
agent takes cards again at once (stay_on), and its listen calls wait as long as
any, so a due lane takes and answers its cards as before.

Background work at a handoff. A command, monitor or process of the agent's own
that keeps running (Claude Code's list of live tasks holds it, or a process a
command started, or a tool call left open with no turn open) holds the safe
moment for as long as it runs, and nothing told the agent so. When it alone holds
the moment (no turn, request, result or worker, and the plan's limit mark does
not hold the doc: Orchestrator._owed_while_busy), the agent is told, in a turn of
the operator's own with no card attached (cards.background_text,
Orchestrator._tell_background): what runs, each with the ID that stops it, and
that the doc is asked for once none of it runs. It lets run on what it expects to
end within HANDOFF_FINISH and stops every other, as it judges; nothing is cut
off by the operator, and nothing of the turn is posted. A command is told of
once it has been seen running for HANDOFF_BLOCK_GAP seconds (what ends at once
costs no message), told of again, to stop now, HANDOFF_FINISH after, and again
every HANDOFF_FINISH after that while it runs, then with when it was asked and
the agent seeing to each (cards.BACKGROUND_AGAIN); one that starts later is told
of as it is. A process is known by the first process of its branch, so what a
command told of starts later (a test run's next file) is that command's. The
operator keeps this in memory (_bg_told, _bg_late): the commands end with the
agent's program. Workers running at the same time are told first, which the
background work does not hold back. A message the agent refused is sent again
(below, "Holds only time lifts"). The conversation takes cards again meanwhile.

Holds only time lifts. The usage file the plan's limit mark is read from changes
only while an agent works, and nothing of a held agent runs, so a doc held back by
the mark was looked for again at the end of some card's turn, and without a card
not at all. Now the moment is looked for again HANDOFF_AGAIN seconds after the
hold (Orchestrator._look_later, _look_owed), with the file read anew: a window
whose reset time passed counts as none, and a lower usage another agent's turn
wrote is read. The same goes for what a dropped network cut off: a doc turn the
agent refused with a dropped network's words (acp.network_lost) rolls back as any
refused turn does, and is tried again once the agent's own servers can be reached
(Orchestrator._network_up; with none to know of, after the same minute); the same
goes for the message to workers and the message about background work. The
look is made on the listen thread and is silent; while one is pending the
listen calls end when it is due.

Workers at a handoff. The new conversation cannot reach the workers the old one
started, so at the safe moment of a due handoff with workers running, the doc
is not asked for yet: in a turn of the operator's own, with no card attached
(cards.wind_down_text, Orchestrator._wind_down), the agent is told which
workers still run, each with its card and a note file the operator names in
the project's handoffs folder (worker-<date>-<lane>-<time>-<n>.md, local time,
_note_path), and to let each one it expects to end within HANDOFF_FINISH run
on, its result posted on its card as any worker's is, and to stop every other
one at a clean point, its work committed and a note written to its file with
the person's frontmatter (where the work is, what is done, what is left and
the next step). How near done a worker is, is the agent's own judgement, the
only one that knows the work; the operator bounds it: each worker is told when
it first runs at a safe moment, the record keeping when (told, in its note's
entry, with the worker's ID); one still running HANDOFF_FINISH after it was told
is told to stop now, and again every HANDOFF_FINISH after that for as long as it
runs, then with when it was asked and the agent seeing to each, since one may
still be at its commit or its note (cards.WIND_DOWN_AGAIN), and one that started
after the others were told is told at once, as they were, though they are not
told again (_winding_late says one is owed). A later run of a worker (one a
SendMessage call carries on, or one that takes a paused run's place, told by a
call of its own) is the same worker, by its ID (_note_for), and is not told as
a new one. While the doc waits for
workers the log says which, and when each was told (once every
HANDOFF_BLOCK_EVERY seconds, or when it changes). A message the agent refused (a
dropped network, a Mac that slept) told no worker: it is sent again at the next
look (_look_later), not after the HANDOFF_FINISH. Nothing of that turn is
posted, and a request for the person's OK in it is asked on an Omni ticket and
waited for, as in the handoff turn below; a worker's own request is asked on
its card as any worker's. The record's handoff says winding, with each note's worker,
card and file (notes), and the conversation takes cards again meanwhile, past
the threshold. No result is posted for a worker that ended stopped, or that
left its note in the run that ended or paused (_noted_in_run: a run the agent carried on
after its note was written, which ends with no new note, is a result; a pause
is no end, so the run that goes on after it counts from the run that paused); a
worker that was stopped is marked so in its note's entry (stopped,
_note_stopped), a later run of it too, found by its ID, and a Codex subagent the
agent interrupted, cancelled or shut down (THREAD_STOPPED), so it is named even
when it wrote no note, and a later run that ends on its own takes the mark
away. Once no worker runs and their results are posted, the next
safe moment asks for the doc, naming each note that is there with its card
(cards.handoff_text's notes), so the doc names them and the next conversation
starts a fresh worker from each; a worker stopped before it wrote its note is
named with its card alone, for a fresh worker to start from the card and from
what the worker left (_note_list); the notes are made 0600 with the doc.

The handoff turn and the doc. Once a handoff can go ahead, the conversation
writes its handoff doc at the safe moment, in a turn of the operator's own
(Orchestrator.write_handoff) on the listen thread, so the lane takes no card
while it runs. The doc is written by Facilitator's own handoff instructions (the
file handoff-instructions.md in the operator's own folder, one of its files
that a server is given with the others, operator_link.OPERATOR_FILES;
Lanes.handoff_instructions is a test's own file instead), which the message names by its
path, for Claude Code and Codex alike, so no skill of the person's stands in for
it and nothing is read in or written to a home folder for it, into the project's
own handoffs folder in the operator's folder, handoffs/<lane> (handoff_folder;
the board's data/operator/handoffs/<lane> on the Mac, and
~/.facilitator/operator/handoffs/<lane> on a server), which holds that
project's handoff docs and nothing of another project's. Every level is for
this account alone (0700), and it is made, with its handover.md, when the
lane's agent starts: its session is opened, or picked up again, with that
folder and no other beside the project's (Orchestrator._directories,
acp.offers_directories), so the agent writes there as in its own project, in
auto mode and in Codex's workspace-write sandbox alike. handover.md (HANDOFF_MOC,
0600) is the list of the project's handoff docs, with the person's
frontmatter (status perpetual); once a doc is kept the operator adds the line
[[its name]] to it (list_doc), once, and makes the doc 0600. A doc kept before
an operator restart is listed when it is read again. Nothing is written in a
project's internal folder (<folder>-internal), nor is anything in one moved: a
doc an earlier operator wrote there is read where it is, and listed nowhere.
The operator names the file, one that does not exist yet
(handoff-<date>-<lane>-<code name>-auto-<time>.md, local time, _doc_path), the
turn tells the conversation its code name, that the new conversation is given
only the doc it writes and none of the project's earlier ones, which stay in the
folder (cards.HANDOFF_EARLIER), asks for exactly that file and for
the person's frontmatter with [[handover]] in its links (cards.handoff_text),
and only that file counts. The folder also holds the project's lessons file (lessons.md, LESSONS, 0600):
the person's complaints about how the agent works, understood with their intent and not in their words, which
the agent revises each time the person corrects it, and at most cards.LESSONS_WORDS words. The handoff message
gives its text and word count (_lessons_file; the operator never cuts or refuses it, and a file it cannot read
is none), the instructions have the writer bring it up to date first (the doc holds no copy of it),
and the log line of a kept doc says its word count. No handoff starts, with a line in the log once each
time the conversation becomes due, and with one line the project's next reply
ends with, once (cards.NO_HANDOFF_LINE, through the agent's Notice), when the
agent was not given the folder (one that
offers no added folders, or a folder that could not be made), or with the
instructions' file missing (such a lane listens as any does; the conversation
stays due, and its handoff goes ahead at its next safe moment once the file is
there, as an update brings it), nor, for Claude Code,
while the limits file (the Mac's, or on a paired server the server's own) shows
the plan's five-hour or weekly window at
or above HANDOFF_LIMIT_MARK percent (a window whose reset time has passed
counts as none), or the plan's weekly Fable window, which a conversation on
Fable alone reads: the conversation goes on as before, and that wait is silent,
with a line in the log alone, for the person's standing rule for their plan
is to start nothing new at 98. Before the turn goes,
the record's handoff says writing, with the doc's path and the try counted.
While it says so the agent counts as in the middle of a turn (mid_turn), as
it does for a turn on a card: a newer operator waits to replace this one until
the turn has ended (HANDOFF_TURN_SECONDS at most), and the operator is not
quiet (nothing_running). Nothing of the turn is posted on any card and the
board is not told the agent writes: the steps auto mode blocked in it are
counted in the log. A request for the person's OK in it is asked as a request
with no card's turn is (the project's newest free Omni ticket, or a new one),
and the turn waits for the answer: the lane holds no claim then, so the answer
is read off the board's state (_watch). A number goes on to the agent and the
turn goes on; words count as No, which stop the turn (session/cancel, or the
option the agents table names), and the handoff rolls back with the try
counted. The turn's time limit runs meanwhile. The
doc is kept when the turn ended with end_turn within HANDOFF_TURN_SECONDS and a
file is at the path, not a link, UTF-8 text, not empty and at most
HANDOFF_DOC_MOST bytes; the record then says written, with the path and never
the text. Otherwise the handoff rolls back: the record says due again with the
try counted, the agent takes cards again, and the handoff is tried again at its
next safe moment, once something of the agent has run since and the lane's cards
that waited when it rolled back are all taken (Orchestrator._catch_up), so a
failing handoff is tried once per stretch of work, never in a loop of its own,
and never leaves the person's cards one per try; there
is no limit to the tries, and the count stays in the record and the log. It
stops being due only when the conversation is due no more (its agent compacts
it, or the threshold is raised above it). A record an earlier operator left at
the stage left (after three tries) is read as due, its tries kept. A turn the
operator's own end cut short counts no try. A file a refused turn left is never removed. A turn that
does not end in time is stopped, and a program that ends in it, or that does
not stop, fails as any agent does: the lane's next card picks the conversation
up again.

The new conversation from the doc. With the doc kept, at the same safe moment,
the conversation is ended as Lanes.start_fresh ends one (its session closed,
its program's whole process group ended, the record saying off), with the
doc's text as the handoff text and its path as the mark's doc, and the record's
handoff saying fresh due with that path, in the same write as the mark. Something
of the agent that still runs at that moment (a turn's last seconds, a model cycle
that closes at once) is waited for: the end is looked at four times a second
(END_STEP) for up to END_WAIT seconds on the listen thread, with no listen call
open, so no card reaches the old conversation meanwhile and makes its doc stale;
if it still cannot end, the step is looked at again END_AGAIN seconds later by
time (_look_later), whatever ran, and only then may a card reach it. A new
conversation from a handoff starts (above) at once, with no card (Lanes._wake_lane,
on a thread of its own, the lane marked starting meanwhile, so no second start is
made and a card that comes then goes to that conversation after its first
message), and once a turn of it ends
well the record moves to it, the handoff and the mark cleared with the move,
and its own handoff starts from nothing. When workers were stopped for the
handoff and their note files are there, or they were stopped before they wrote
one (the record's handoff keeps the notes through written and fresh due, and
through a doc that has to be written again, and through a switch and its
undoing), the first message, which holds no card, is what
the agent is, the doc, then the notes, each with its card, and that the agent
starts a fresh worker from the note of each card still open, with the note's
file name in its brief, which ties that worker to the note's card, a
/worker-card call made first still winning (_note_card); Codex, whose adapter
reports a spawned worker by its thread and path alone, is asked to call
/worker-card first, as before (cards.woken_text, Orchestrator._wake_up). With no
stopped worker the first message says so, and that what the doc says to start is
started only where the person already gave the go, else the turn ends with
nothing written (cards.WOKEN_NO_NOTES), so promised work does not wait for a card.
That turn holds no
claim and is not recorded as a card's turn, but the record counts it open until it
ends (no_card_turns, which mid_turn reads, as it does for the messages below that tie workers
to cards and tell of work that ended for no card), and the operator is not quiet from the doc's
end until that start (Lanes.hand_off, nothing_running), so a newer operator waits to replace this
one, which would end the conversation with the message lost: nothing of it is posted (its
blocked steps go under the cards of its notes, below), it turns no card green, a request for the
person's OK in it is asked on an Omni ticket as any request with no card's
turn is, and work it started that ends after it tied to no card is only logged.
Its end_turn moves the record to the new conversation, as a first card's does.
When that turn is answered (and when the first turn of a conversation a card
started is answered, whose first message carried the notes: _finish) and a note's
card has no worker tied to it, whether or not the agent started a worker that is tied
to no card (no call, and a brief that names no note, or one the operator cannot
read), the agent is told once, in a message of the same kind (cards.untied_text,
Orchestrator._check_ties): each such note, and each such worker by its ID, for the
agent to tie the ones it judges are for those cards with /worker-card/move or to
start a fresh worker for each card still open, or to leave a note whose work is done
or which the person stopped; a turn Claude Code ended as it took the next
message in is checked once the turns that went on ended. The cards of the notes stay
paused until that message's turn ends. Nothing starts at the end here, and the poll
starts it as soon as it can (below), when a start is already
under way (a card's), the board does not trust the folder, the lane is held off
after a failed start, the Node is not ready, or, for Claude Code, the plan's
five-hour or weekly window is at HANDOFF_LIMIT_MARK or above (nothing new starts at
98, and the wait is silent). The notes stay in the record's
handoff (through a restart too, which loses the wake's own copy of them), and
a start that comes with a card, which has no wake of its own, puts
them in that card's first message, after the doc (cards.card_notes_text;
Lanes._start_from), so the stopped workers are not forgotten. A step auto
mode blocks in the wake's turn, which has no card, is shown under the card of
each note it lists (_finish_told). A wake turn that ends with no error and no
end_turn fails the conversation as an error does (_finish_told), unless the operator
stopped it for the person's words on its request for an OK (cancelled), which come
next as a card. When something of the
agent still ran after the END_WAIT seconds, the record's handoff stays written,
the agent takes cards again once the step has been looked at again, and the
conversation is ended for that doc, read again from
its file, at its next safe moment, unless a message reached it meanwhile: the
doc cannot hold what it did for that message, so the handoff goes back to due
with its tries and notes, and a new doc is written (Orchestrator._doc_aged).
The message that gives an Omni ticket the claim of the person's answer to a
request of the doc's own turn is not one: the doc holds that. Background work of
the agent's that still runs once the doc is kept holds its end as it held the
doc, and is told to it the same way (Orchestrator._owed_while_busy,
_tell_background, cards.BACKGROUND_KEPT), with words for a doc that is written.

A handoff no conversation carries on. On each answer to the operator's poll,
right after want (agent_operator.poll_loop), Lanes.carry_handoffs starts a
handoff that waits for a conversation that is not there, so none waits for the
person's next message: a doc kept and not answered yet (written, fresh due, or the
mark of a new conversation) with no conversation running, starting or loading (or
only one that failed), as after an idle end, an operator's restart or quit, a crash,
a start that failed (a lane held off by a card's failed start too: its tries have
their own schedule), a start held at the plan's mark, or a first turn that failed;
and a doc still to be written (due, winding or writing) while stopped workers'
notes wait, for an agent that is not running, which is brought back to write it with
no card (_reload_one), as after a crash in its doc turn. A kept doc starts the new
conversation as a handoff's own end does (_wake, _carry_start): the notes in its
first message, or the words for none, on a thread of its own, the lane marked
starting under the lock a card's start takes too (want), so a card and the poll
never make two starts. Nothing starts for a lane a handoff step runs for, a lane the
board's answer names no folder for (follow_folders would end it), a folder the board
does not trust, while the Node is not ready or the operator ends, and
nothing starts at HANDOFF_LIMIT_MARK of the Claude plan, silently: it starts
at the poll after the usage is under the mark, with no conversation to ask
(limit_near). A start that failed is tried again CARRY_GAPS seconds later (1, 2
and 5 minutes, then every 10), counted in memory (Lanes._carried), never in the
record; a start is a failed one when it was refused or when the handoff's tries
went up since the lane was last seen running (the first turn of the new
conversation failed, or the doc turn did: fresh_failed counts them). After
CARRY_TOLD failed tries in a row the board's own pop-up for an agent that could
not be started again says so, once for the handoff (Lanes._carry_failed,
_tell_crash, not restartable), on the card of the first stopped worker, else the
card the conversation was handed last, with the board's words for the refusal's
kind (CRASH_WHY: sign-in, download, program, other for a folder that moved or a
first turn that failed): nothing new on the person's screen. A new conversation that no
card started and that cannot start is never replaced by the previous one picked up
again (_start_from), which would listen with nothing to do and make a third doc at
the person's next message. A doc that is gone makes the handoff due again with its notes
(_drop_fresh), for the next look. A failed doc try (refused, cut off or stopped, or
a kept doc lost) while stopped workers wait is looked for again by time too, DOC_AGAIN
seconds after the tries so far (2, 5, 10, then every 30 minutes: Orchestrator._retry_doc),
with no card needed; with none waiting, the doc is tried again at the next stretch of
work, since nobody waits and each try costs a turn.

A handoff that fails half way. A stage is written before each step, so the
record says where a handoff stood when the operator restarted, the app quit or
a step failed, and nothing in it is ever deleted: the project keeps its
conversation in every case. Due stays due. A handoff the record still says is
writing (the operator or the app ended in its turn without the turn's end
being seen) goes back to due with the try counted when the conversation is
picked up. A doc kept (written) whose conversation was not ended for it is
ended for it by the poll (carry_handoffs) or, sooner, at the lane's next start,
which starts the new conversation from the doc. A doc that is gone or can no longer be read when the
conversation is to end for it, or when the new conversation is to start from
it, sends the handoff back to due with its tries and the notes of its stopped
workers, the mark cleared, so the conversation goes on and writes a new doc,
which names the notes, at its next safe moment. A handoff
turn the agent answers with an error, its program going on (the plan's limit
reached, say), rolls back as a refused doc does, and the agent goes on; one
under way when the Claude plan's five-hour or weekly window, or its weekly
Fable window for a conversation on Fable, reaches HANDOFF_LIMIT_STOP is
stopped and rolls back with no try counted. A new
conversation that cannot start, or that fails before it answered, counts a
try of the handoff, and the mark stays, whatever the count; when a card started
it, the previous conversation is picked up again and ended for the same doc at its
next safe moment when no message reached it, and the lane's next start tries the
new conversation again; when no card did, the poll starts it again (above). Its first message (a card's, most often) clears the mark
and makes the handoff due again with its tries and notes, since the doc cannot
hold what it does from there, so a new doc is written (Orchestrator._doc_aged). The
operator's own end at any stage posts nothing and counts no failure, as for any
agent: the stage stays, and goes on when the agent is brought back. One that
comes back while its workers were being brought to a close (winding) is told,
with the workers any quit cut off, that the conversation is due for a handoff and
which note each one's is (the note named for it, or a new one for a worker that
started after the others were told: Orchestrator._cut_off_handoff,
cards.CUT_OFF_HANDOFF), and judges as it did when first told: it may carry on,
by the usual rules, a worker it let run on to finish within HANDOFF_FINISH, and
leaves every other one stopped, writing each note not written yet; the doc is
asked for once no worker runs. That message counts as the stop, told now. A switch of
the agent model setting to the
other agent ends the conversation before the safe moment (above), once it has
written its switch doc (below); with a doc kept, the new conversation on the other agent starts from
it. Each lane's handoff is its own: lanes due at once each write their doc and
end at their own safe moment.

The switch doc. When the agent model setting asks for the other agent, the
conversation writes the handoff doc the other agent starts from, in the same
kind of turn of the operator's own as the handoff turn above
(Orchestrator.write_switch_doc, from Lanes.switch_off), at the first moment
nothing of the agent runs (workers running included: a switch has no wind-down
turn), on the listen thread with the lane taking no card, and the conversation
ends for the doc as for any handoff doc (the record saying fresh due). The turn
says that the person switched the project's agent to the other one and that the
doc is what the new conversation starts from (cards.switch_text, which shares
the rest of its words with the handoff turn's); the notes workers stopped for an
earlier handoff left are named in it. It is asked at the lane's quiet moment
whatever the conversation's fill, and the plan's marks do not hold it back (a
Claude plan limit at 98 or 99 percent): its time limit alone ends it. Its mark in
the record is writing, with switch (the agent asked for) and before (the
handoff as it was before, or none), which mid_turn reads like a handoff turn's;
once the doc is kept the stage is written, with switch. A turn that ends any
other way, an operator or app that ended in it, or a record left writing,
puts the handoff back as it was (before; Orchestrator._switch_back): the
conversation is picked up again and writes the switch doc again. A kept doc
whose agent the setting no longer asks for, before the conversation ended for
it (also when it went back while the doc was written), is not used: the handoff is cleared (or due again when the conversation is
at or above the threshold), and the doc stays in the handoffs folder. A
conversation that is off is picked up for it (above); one picked up that
cannot be, or whose agent no longer knows it, has the other agent start with no
doc, with a line in the log and nothing posted for it.

Reading a conversation back. A helper (_Helper) is an orchestrator that never
listens and is never one of the lane's running agents: a second program of the
operator's for a lane, started as any agent is and recorded in the lane's pid
fields while it runs (so an operator that dies leaves nothing the next one's
end_leftovers cannot end), and cleared once it ends. It judges no usage, hears no
worker, writes none of the lane's own record fields and posts nothing; a request
for the person's OK that comes to it is refused at once, with its reject option
or by cancelling (_refuse). _Helper.read_back starts the old agent's program
again and has it load the lane's conversation (session/load, which uses no
model, so it works with the agent's plan used up; each program reads its own
saved files), and writes every message, thought, tool call and plan of the
replay as plain text into one private file, a .txt in the lane's handoffs folder
(_ReadBack, written as the updates come, none of it held in memory but the
newest tool call titles), which the caller removes. An agent that offers no
session/load, does not know the conversation or does not answer in time fails it
with a why, leaving no file; the program is always ended.

A separate agent. The one definite sign that an agent's plan has run out is its own
usage-limit error answering a prompt (acp.plan_used_up: for Claude Code, the
Claude SDK's own usage-limit phrases after "Internal error: "; for Codex, the
adapter's usageLimitExceeded). Nothing else counts: not a rate limit, not any
other error, not a full bar of the plan's limits on the home page, which says
nothing of whether the agent has stopped. When the old agent's switch doc turn
ends in that error, a separate agent of the other kind writes the doc in its
place (Lanes._elsewhere_doc, on the old agent's listen thread, the switch's
settling lock held), and the project's work is held while it does: the lane is
in _elsewhere, so want starts nothing on it, nothing_running says the operator
is not quiet (the app's and the operator's own update wait for that, and so
does quiet.json), start_fresh and stop turn it away, and the old agent is ended
first (its program must be gone before it is started again, since Codex keeps a
lock on its saved conversation). The record keeps the lane's handoff writing,
with by (the agent writing the doc) and read_back (the file below), and says
off. A helper of the old agent's kind (_Helper) reads the conversation back
into one private file in the lane's handoffs folder, and one of the other kind
(started the way any agent is, in a session of its own in the project's folder
given the handoffs folder, the setting's model, Auto mode, its id a past
conversation of the lane at once, so the board counts its tokens as board use)
is asked to write the doc from that file by Facilitator's handoff instructions
(cards.separate_text, _Helper.write_doc): it may read as much of the file as it
needs, from the end back, and the doc has the 200 KB check of every doc. Each
helper's program is recorded in the lane's pid fields while it runs (so the next
operator's end_leftovers ends it if this one died), is held in _loading (so
close_all ends it, and one it ends before its program is there starts none,
and tidy leaves its install alone), judges no usage, posts
nothing, and has any request for the person's OK refused at once (_refuse). The
file is removed afterwards, whatever came of it. Then:

  - the doc is kept: the record says fresh due, with the doc and the mark, and the
    lane's next card or reminder starts the other agent from it as for any
    handoff doc; nothing was posted on any card. This is written even when the
    operator is ending, so the doc is never lost;
  - the other agent's plan has run out too: the handoff goes back as it was, the
    old conversation is kept as it is, and the lane's waiting card, when one
    comes within REFUSAL_WAIT, gets the one reply that says so (cards.both_plans_out,
    through the start failure's path, so it carries the "Report to developer"
    link, with no line saying the next message tries again, since its words say
    when); the lane is not started again until a message newer than that, which
    then tries the whole switch again from the start: the old agent writes the
    doc itself if its plan has reset, else a separate agent does;
  - anything else (the conversation could not be read back, the separate
    agent's program would not start or its turn failed, was stopped at the
    handoff turn's time limit or wrote no usable doc): the handoff goes back as
    it was and the record names the setting (no_doc_for), so the other agent
    starts with no doc at the lane's next card, with a line in the log;
  - the operator ends: nothing is written or posted, the programs end, and the
    record keeps writing, with by, off. The next time the old conversation is
    picked up it puts the handoff back as it was and removes the file
    (_writing_lost, _switch_back), and the switch runs again.

Without a doc. The switch is as it was, with no doc, for a conversation that
never got its first card (nothing to hand on), when no handoff goes ahead
(HANDOFF_GOES_AHEAD), for a conversation started from a doc that has not
answered its first card (its mark already carries that doc to the other agent),
and when the doc cannot be written for a reason other than the old agent's own
plan (no handoff instructions or folder, a turn that errors, ends in no doc or an
unusable one, a passing rate limit, an agent program that ends in it, or a
separate agent that fails the same way): the record then names the setting it
could not switch for (no_doc_for), the handoff is as it was, the agent ends,
and the lane's next card starts the other agent in a new conversation at once,
which picks the old one up no more for that setting. A new conversation's
record has no such field, and the old conversation drops it when it is picked
up again because the setting went back. A switch never waits for a doc. When
the doc could not be written, or the old conversation could not be picked up to
write it, the record keeps why in words (no_doc_why) until the other agent
starts, and that agent's first reply ends with one plain line saying so
(cards.NO_DOC_LINE, through its Notice), once; no line is added when there was
nothing to hand on or no handoff goes ahead. The operator's own
end in the turn is none of these: nothing is recorded, and the switch is tried
again from the start.

Stopping one (Lanes.stop, which a test calls) ends its program's whole process
group, cuts its listen call and records it stopped; its next card or reminder
starts it again on the same conversation. When the operator itself ends, the
programs are ended the same way and the record is left as it is, which says the
agent was running and which cards it was in the middle of. An agent whose entry
says end_program_first (the Claude agent) is ended in two stages: Claude Code, its
adapter's own program, first, by TERM to it and what it started alone, while the
adapter's input is open and it has had no signal (acp.Client.close, program_first),
and only then the adapter and what is left. The adapter's own shutdown interrupts
Claude Code, which takes that for a person's stop and marks every background
worker stopped by the person, so it would later refuse to carry one on; with
Claude Code gone first nothing receives the interrupt, and Claude Code's own
handling of TERM marks no worker. An agent that failed with its program still
running (Orchestrator._fail: a request it did not answer in time, a prompt it
answered with an error) is ended the same way, and the stop's backstop
(agent_operator.end) and the clean-up of a dead operator's programs
(Lanes.end_leftovers) do the same first stage. A worker is cut off in the same
way by the end of an agent in any other manner; one that the adapter's input
ending alone (an operator that died) or the Mac ending every process itself
stopped may be refused, which the new worker the agent starts covers (Workers,
below).

When the operator starts again (reload), every agent the record says was running
with a turn open or a request for the person's OK waiting, or with a handoff doc
still to be written (due, winding or writing, of a conversation that is not a new
one from a handoff that has not answered yet, and not a switch doc's: _doc_owed),
is brought back, so the doc is written with no card (an
agent the record says was running with nothing open is recorded off instead, and
starts on its next card, which saves the memory of agents nobody is talking to
after a restart of the Mac): its program is started, initialized, and given its conversation
again, with session/resume when the agent offers that (no history comes back),
else with session/load (the whole history comes back and is read and thrown
away), else the agent is recorded as failed, with that reason. It is set up
again with the model and effort recorded, and the agent is not told what it is
a second time.
The lane's claim on a card that was cut off still stands, since nothing answered
it, so that card is handed to the agent again, with a line saying its earlier
turn was lost. A card the lane no longer holds, with no words waiting on it, was
answered by the agent itself before its turn was held open for a worker, which
the restart ended: the agent is told so, in a message with no card attached, and
finishes the card itself (cards.py); so is it for each card the record's
workers were started for, since the restart ended those workers too, and an
agent whose record names workers (or cut-off workers it was not told of yet) is
brought back for that alone. The workers the record names move to cut_off_workers
as the conversation is picked up (with any left from an earlier opening, without
doubles: by ID, else by card and name; a worker a network drop killed before the
restart is among those left, Workers below), and workers is empty; the workers of a card
a crash hands straight back are named by that message instead. The agent is told
of each card's, in the hand-over of the card when the lane still holds it (a
paragraph after the line saying its earlier turn was lost), in the crash message
when one hands the card straight back, else in one message with no card attached
whose turn is tied to the card (cards.workers_cut_off_text): each worker named with
its ID, and how to carry it on (the Claude agent's SendMessage to its agent ID,
Codex's followup_task to its path), to leave one the agent or the person stopped, and
to start a new worker on the same job where that is refused (Workers, below). The
record lets go of a card's cut-off workers once the turn that told of them ends,
unless the operator is ending then, so a second quit tells them again. A new
conversation the lane starts because the old one could not be picked up
(Orchestrator.start) keeps the field, each marked gone, and is told, in a message of its
own, with the card's title, that it cannot reach them and has no briefs; a worker that
had ended with its result not posted is named there too, saying so (_gone_ended). A card with
words waiting is left to the board, which hands it out on its own. A program that cannot come back, a folder
that cannot be used any more and a conversation the agent no longer knows are
each recorded as failed, with the reason.

A request the agent makes for the person's OK (session/request_permission) is
asked on a card, one at a time; later ones wait in order. A worker's request
(a step of a worker's, or of a subagent below one, acp.py) is asked at once on
the card the worker was started for, as the request of that card's open turn
when the lane holds the card for one (that turn does not wait on it, so a
request still open once the turn's reply was posted after it is posted again,
_ask_again), else on its own, with no turn waiting on it: it never waits for a
card to be free, so no request waits on another
card's turn, which could wait on a request queued behind it. Words in answer
to it refuse the worker's step (its option that rejects once) and stop no
turn. Any other request is asked on the card whose turn was the oldest open
when the request came; with no turn open (the Claude agent can start work of
its own after a background task ends) on the project's newest free Omni
ticket (nothing waiting on it, no claim on it, not in Done, Docked or
Deferred), or a new one. A request for a step to take (one that offers an
option that allows once, and is not plan approval or entering plan mode:
cards.boxed) is posted there as the Stopped box, a reply of steps alone
(cards.post_stopped) with the step that waits, the turn's blocked steps not
shown yet, and the short explanation of the step from Claude Haiku 5.5
(explain.py): started the moment the request comes (_permission), waited for
up to EXPLAIN_WAIT seconds before the request is posted (_explanation), and left
out when it failed or is late, so the box shows its two buttons alone. Any other
request, and every request a board that does not take steps turns down, is
posted as text (cards.ask_text). The post turns the card to the person and
pushes to the phone like any reply, and lets go of the lane's claim on it. The
record keeps asking: that card and the number of options, never the step's
words.

The person's answer is the next claim the lane gets on that card. For a box, a
single message of the person's own that is the "Allow it" button (its via,
cards.pressed) goes back to the agent as the request's option that allows once,
never one that allows always, matched by its optionId; the claim then becomes
the open turn's claim, so the turn's end posts the reply on it (listing only the
steps blocked after the box), and with no turn open the card is handed to the
agent with a line saying which option was passed on. For text, one message of
the person's own whose text is a listed number (cards.picked) goes back as that
option. Anything else counts as No: words (for a box a typed number is words
too), several messages, a widget message, a reminder, or a message an agent
sent, and for text a number not listed. The button "Ask for another way" counts
as No and goes to the agent with a line saying so (cards.ANOTHER_WAY_NOTE). The
agent's turn is stopped first, the way the agents table says the agent takes
words: for the Claude agent with session/cancel, which also answers the request
(a plain No does not end its turn); for Codex by answering the request with its
option "No, and tell Codex what to do differently", which ends the turn itself.
Then the whole claim goes to the agent as its next message, in the usual card
form. Prompts the Claude agent had queued behind a turn stopped with
session/cancel end with it, and are sent again; Codex starts each prompt only
once the turn before it has ended, and they go on.
While the lane holds a claim on another card (a card handed over while the
request waited, which the agent works only after the waiting turn), the
person's answer cannot be handed over, so the operator reads it off the
board's state (GET /state) every WATCH_SECONDS and answers the same way. An
answer read so for an earlier request on the card still waits there, first in
line, so a later request is answered by the message after it. The state shows
no widget message and no reminder, so the lane's count of what waits (GET
/unread, which hands nothing over) is read with it, and a number one may wait
beside counts as No (cards.beside). The claim of those answers, when the
board hands it over later, becomes the turn's claim. A request the agent
withdraws, or one lost to a restart (the record's asking survives it), leaves
its card showing it: the next message there is handed to the agent with a
line saying the request had ended, and what came.

The steps auto mode blocked go to the board whole (cards.stage_steps) and the
reply posted on their turn's card takes them, so the card shows them under the
reply. A turn that wrote nothing posts them alone (a reply of steps and no
words), and a reply the board kept refusing takes them with it. Steps from a
turn whose card got no post from it (the agent answered the card itself) are
handed to the board as steps the card's current reply shows
(cards.attach_steps), with no new reply, when the turn ends, or kept for the
card's next reply when the card was handed over again. Steps that come with
no turn open, and a worker's steps whatever turn is open, are gathered for
GATHER_SECONDS and handed over the same way on the worker's card, or the card of
the cycle of the agent's own they came in (below), each found once the gather
is over, as the worker's result finds it, else on the agent's most recent card;
kept for the reply of the turn open on the card instead, when one is. A board
that does not take steps (an older one, cards.blocked_lines) is given the old
lines after the reply, and as a reply of their own when no reply is posted.

Workers. The Claude agent's entry takes background subagents (agents.py,
background_subagents): its turns end when the model is done writing, while a
subagent it started in the background goes on, so the turn's reply is posted
at once and the lane takes its next card and words. Such a subagent is a
worker, kept by the exact id of the Agent call that started it from Claude
Code's own task messages (acp.py), never by matching text, and tied to the
card the agent named for it right before it started it (below), else to the
card of the turn that call was started in (or of the cycle, below). A message
still waiting in Claude Code's queue never takes one: a prompt sent while a
cycle of the agent's own runs counts only once the cycle's result says Claude
Code took it in, so what the cycle starts meanwhile is the cycle's; the record
keeps each running worker's card, name and ID (workers: for the Claude agent its
task, which is the agent ID SendMessage takes, and the Agent call that first
started it, which the steps of a run resumed later still name; for Codex the
subagent's thread and path), written as one starts or ends and not at all once the
agent is being ended (Orchestrator.stopping), so the record holds exactly the
workers a quit cut off. A Claude worker that ended stays in the same list, marked
ended with how it ended (and the card's last reply as read then), until its result
settles (posted, held, dropped or told to the agent); a restart does not carry
it on, but tells the agent its end was not posted (_restore_ended, cards.late_text),
and a result held because the person wrote first is kept as held_cards. A worker a
dropped network killed is the exception: it is cut off, not ended (below). A Codex subagent (a call naming a thread with the activity
started or interacted, acp.py) is one too: it keeps the agent from going off and is
wound down before a handoff, and its end posts nothing itself, since its result
comes through late work, below. A run resumed in a new conversation of the client
(SendMessage) is told by a new call, which the client matches to the first one
(acp.Client.set_resumed_calls, from the record), so it keeps the card it had: a
bring-back ties every worker the record names, one marked ended too, back to its card by its ID
(_tie_recorded, filled into _task_cards), a card the board no longer shows
excepted, so a worker carried on in any card's turn reports on its own card, its
requests are asked there and its result posted there, unless the agent makes a
call or a move first. A worker that no call tied is kept the same way, by its ID, once
its card is known (_keep_card): the card of the turn it started in stays its card for
every later run. Claude Code reports each worker a quit cut off as stopped when the
conversation is picked up, which names a worker this client never started and
changes nothing. When a worker ends,
Claude Code runs a model cycle of the agent's own with no prompt open, whose
result names the run of each end it answers, or, for the cycle that hands the
worker's report back to the agent, the worker's task, whose last run it is
(acp.py): what the agent wrote last in it is posted on each such worker's card
(_cycle_ended), and the workers it starts with no call are that card's. A
report handed back before Claude Code says its worker ended is the worker's end
(acp.py), told before the cycle, and a reply the agent posted on the card in that
cycle (_read_ref, since) means nothing more is posted. A cycle that handed back a
worker's report and matched no result (a worker stopped for the handoff, say) is for
that worker's card (_handed_card), so what it starts is that card's. A hand-back
names the worker's task, not a run, and answers every end of that worker still
waiting (a worker a SendMessage call carried on after it ended has two): neither is
told to the agent again, and a worker whose ends were not answered is told of once.
What the agent writes as its whole last message, "Nothing to post" (acp.NOTHING_TO_POST),
is no message: a hand-back, a card turn, a reminder's turn and a message about work that
ended all take it as a turn that wrote nothing (acp.Turn.last_message). An
end a turn took in (a prompt Claude Code took into the cycle, or a cycle a
turn took in) is carried by that turn's reply when the turn was on the
worker's card; any other end no cycle answered is told to the agent, once its
own conversation has been quiet WORKER_SETTLE seconds, in one message per card
naming the card and the work (cards.late_text), whose answer is posted on the
card (an end with no card known is told in a message with no card,
cards.unplaced_text, whose answer is posted nowhere), measured against the card's last reply as it was when the worker ended,
so a reply the agent posted there since keeps it off. Nothing is posted for a
worker that was stopped, except one the agent stopped in the cycle that hands its
report back before Claude Code said it ended: that cycle's words are posted as for
the hand-back (_stopped). An end Claude Code reports while the worker only waits on
background work of its own (acp.PAUSED) is no end: the worker runs on and counts, in
the record too, and its card stays green; but its report was handed back, so the
pause has a result as an end has (_paused), whose cycle, or message once no cycle
answered it, posts what the agent wrote on the worker's card by the rules above (a
stop of the worker in that very cycle included, and none for one that left its
handoff note), and the record holds no ended entry for it until the worker is
stopped, which makes it the result of a report whose worker was stopped, as the
message that tells of it then says (_stopped). Its next end is its real
one, whether Claude Code reports
it (a later run's end, or killed, failed or stopped: a TaskStop, the agent's
interrupt, a session/cancel) or only its list of live tasks no longer holds
the worker or anything below it for a minute (acp.WAKE_GAP, the time Claude Code
gives itself to wake a waiting worker), which ends it as completed, once, and has the
agent told as for any end no cycle answered, measured against the card's last reply
as it was when the worker paused (_read_pause), so a result the agent posted itself
in the meantime is not posted a second time, while the operator's own post of what it
wrote at the pause keeps nothing off the card (_own_ref). A result waiting to be posted or told
whose card has had another reply since its worker ended (none of the operator's own)
can never be posted, so it is let go at once, and its card's green ends: the board's
answer to each list of cards with work running names each card's last reply
(replies_seen). A later run of a worker, in the
background or in front, replaces the entry of its earlier one (the same ID): one
the agent carries on in front of its turn is that turn's, and nothing is posted for
the earlier one. A
result is posted with no claim (cards.post_result) under one operation id for
every try, so a post sent again after the board's answer to it was lost shows
once; only while the card's last reply is the one read when the worker ended,
once no hand-over of the card was being posted (_ref_of), so a reply the agent
posted there itself, or any other since, means it is not posted, but for the
operator's own posts there with no claim (another worker's result, a request
for an OK, lines for blocked steps), each kept from the board's answer to it
(_own_ref); and only
while no words of the person's, widget message or reminder wait on the card
and the lane does not hold it, since the result never saw them, as the turn's
check for new words does for a reply. A result not posted for such words is
said, with the words, in the card's next hand-over (cards.result_held_text),
whose answer carries it.

A worker a dropped network killed. When the internet drops, a Claude Code worker's
own requests to Anthropic fail, and after ten tries over about three minutes
Claude Code ends it as failed, with the words "Agent terminated early due to an API
error" and then the API's own, which the client keeps with the end
(acp.WORKER_INFO's error) and acp.worker_network_lost reads. No one chose that end,
and the agent itself lives on through a drop, so no pick-up ever carries the worker
on: it is cut off, as a quit cuts one off, and not finished. It has no result, so
nothing is posted for it, and its card stays green (_dropped, which live_cards and
_nothing_running count, so the agent does not go off and a due handoff or the
operator's own update waits) until the agent is told to carry it on. The record
names it in cut_off_workers from its death, so a quit or a restart before then
carries it on through the pick-up above, and a crash message names it for the card
it stopped on (_fail). Once one of the agent's own servers answers again, and the
agent is quiet (no turn and no cycle of its own open, nothing of its own for
WORKER_SETTLE seconds, which gives Claude Code's own cycle, the one that hands the
agent the failure, the chance to carry the worker on first: a run of its ID that
starts takes it out of _dropped, _subagent_started), the agent is told, in one
message with no card attached for each card (_tell_dropped,
_tell_workers_cut_off), the words of a worker a quit cut off but saying that the
connection to Anthropic's server was lost and is back (cards.NETWORK_CUT). What the
agent writes in answer is posted nowhere, and the worker's own end, when it comes,
is posted on its card as any worker's is. A card the board no longer shows is left
out. A worker that failed for any other reason (overload, a usage limit, an error
of its own) ends as any other does, and one the person or the agent stopped stays
stopped.

A Gemini orchestrator's subagents (agy, acp.py's subagent_call) are workers of the same
record, tied to a card the same way (the board is asked for the card the agent named when
the call that starts one is seen, by the code name its brief opens with), kept green and
listed in the record and the handoff while they run, and shown as a worker's steps and
requests are. agy keeps the orchestrator's turn open until the subagent reports back, so
the subagent ends with the turn, and what the agent writes then is the turn's reply, posted
on the turn's card (the worker's own card when it is that one): an agy worker's end then makes
no result of its own and sends the agent no message (_worker_ended). One tied to another card
than its turn's, or started in a message with no card, stays green there while it runs and ends
as any worker does: the agent is told of it once it is quiet, and what it writes is posted on
the worker's card. A message that reaches the agent meanwhile
is held until the turn ends (agents.py, one_turn).

The card a subagent is for. An agent starts a subagent for a card it is not
answering, or in a model cycle, which has no card: so it names the card first,
with one call inside its turn (POST /worker-card with its project, the card, its
code name and the code name of the worker it starts, which the runbook gives), and
starts the subagent once the board answered. The call is a command in the turn, not a
turn of its own, and posts nothing. The board checks that the card is on the board and
in the agent's own project, keeps it, one for each worker of an agent of a project (the
newest call for a worker replacing an older one), and refuses a card it cannot tie in
plain words. A call that names no worker (an agent whose conversation began with the
runbook from before worker=) is kept as well, and the next start of that agent takes it
whatever name the start carries, as before worker=. As the client
tells that a subagent the agent started began (acp.py, on_subagent; a Codex
subagent as its thread starts), the lane
asks the board, on a thread of its own (_binder) so the client's reader thread
never waits, which card the agent named (cards.take_worker_card, POST
/worker-card/take, naming the worker by the code name the start carries: the first line
of its brief, else the first word of its short description; a Codex start that carries
neither takes the agent's oldest call), which the board hands over once, leaving every
other worker's call where it is. That subagent, once it
works in the background, is tied to the card for all its runs, whichever turn
or cycle each ran in: what the agent
writes when it ends, the idle notice for the end of a later run no cycle
answered (told by _settle_ends), its requests for an OK, its blocked steps,
the record and the handoff list all go to it (_card_for). A call no subagent
followed is let go (the same ask, its answer ignored) when the agent has no
turn open and no cycle open after a hand-over finishes or a cycle ends
(_let_go_if_quiet), asked only if, when the binder comes to it, nothing waits
behind it and the agent is still quiet (_still_quiet: a call a later turn or cycle
made is never dropped before its subagent's take, and the end of that turn or cycle
lets go instead), and once as the agent starts, so an old call is never
taken. With no call, a call the board refused, a board that does not know the
ask (asked no more by this agent), or one that cannot be reached, a subagent
started in a conversation woken after its handoff whose brief (the Agent call's
prompt, or the prompt of a Codex call that names the threads it hands work to,
which acp.py passes and nothing records or logs; Codex's pinned adapter reports
a spawn by its thread and path alone)
holds the file name of a note that conversation was told of, the exact name the
operator wrote, is tied to that note's card, the first listed when it names
several (_note_card, _tie_to_note), unless it has a card of its own already (a
later run's); any other
keeps the card of its turn or cycle, as before, found as it ends, and for a
blocked step of it once the gather is over, except one with no card of its turn or
cycle that the person sees, which is tied to a headless ticket (below). A subagent that ended before
the board answered keeps the card of its turn until it did, and takes the
named card then, unless a cycle of the agent's own answered its end first,
which is posted where it was before any call (_Result.later). A Codex
subagent's end comes as late work (_late), whose message names the card the
agent tied it to, else the card of its turn, as before. A subagent that runs now
can be moved to another card, or made to count for both (POST /worker-card/move,
which the board puts to this operator as a question of its poll,
agent_operator.answer_ask, Lanes.move_worker, Orchestrator.move_worker): the call
changes this record of which card the subagent is for and nothing else, as the
take does as one starts, so the same lookups follow it (_card_for: the result,
the requests, the blocked steps, the record), for all its runs (_task_cards), its
results not posted yet go with it (a paused worker's, whose report the cycle open
now may be handing back: _move_results), and
the board's rules hear it started on the new card; with also it keeps counting
for the cards it counted for (_task_also), which the lane's list names beside the
new one (live_cards). Which cards are green follows from that list alone: the
old card drops off it after LIVE_SETTLE seconds, and the call answers once the
board was told the new one (Lanes.live_flush). Refused, with nothing changed, for
a worker that does not run here and an agent that is not this lane's.

Headless tickets. A subagent never runs tied to nothing: one that starts in a message of
the operator's own with no card attached (the handoff turn, the switch turn, the turn that
brings workers to a close, the one that tells of background work, the first message of a
conversation woken after its handoff, the message about untied workers, the one about work
that ended and no card is known for), in a turn Claude Code runs by itself that answers no
card (a cycle), or with no turn and no cycle open, is tied to a headless ticket the board
keeps for that turn (POST /headless, cards.new_ticket, once for each turn under one
operation id however often it is asked, on the binder's thread: _ticket_for), when the board
named no card for it, the agent did not move it, no earlier run of it has a card, and no note
tied it (_needs_ticket, _tie_to_ticket). The ticket is the turn's: the tag of each such turn
holds it (ticket, ticket_op, kind), a second worker of the turn gets the same one, and
self._loose stands in for no tag at all. It is tied as a card is, by the worker's key and ID
(_card_for, _task_cards), so a later run keeps it, the record holds it (_record_workers) and a
restart ties it back (_tie_recorded). A cycle's subagents wait for the cycle to end, as the
card of the cycle is found then (_cycle_ended); when that is a card they follow it, as before
tickets, and only a cycle that ends with none (or with a ticket, a hand-back of a ticket
worker's report) ties them to a ticket (_tie_cycle_workers). The ticket is on the list of cards
with work running (live_cards) while a worker tied to it runs, its result waits, its late work
waits, or its turn is open (_open_tickets), and in the list of turns; the board keeps its
green and its time, and writes the worker and turn events on it. It is never a card: nowhere
is anything posted on it, read off the board for it or asked on it (_shown_card gives None
for one). A worker tied to one is treated as a worker with no card wherever a card decides:
its end is told to the agent once it is quiet, as work with no card known (_settle,
_settle_ends, _tell_unplaced; a Codex subagent's late work likewise, _late, _wake, and never
on the agent's most recent card), what the agent writes in answer is posted nowhere
(_post_result), its request for an OK goes where a cardless worker's does (_ask), its blocked
steps likewise (_post_stray), the agent's move of it answers from null (move_worker), and
the message about workers tied to no card counts it as one (_check_ties). A restart tells of
a ticket's cut-off workers in words that name no card (cards.CUT_OFF_OPEN_NO_CARD_FOR) and
keeps their tie; an ended one's result is told as unplaced (_restore_ended). A board that does
not know the ask (a 404, a door's 403) is asked no more (_tickets_known), and subagents are
tied to no card, as before.

Which cards are green. The operator, not the agent, says which cards have work
running, since it knows (the board's colour is its record): each lane's
Orchestrator.live_cards is the set of cards with a subagent tied to them (once the
board said which card the agent named for it: _Binding), a finished subagent's
result not posted yet (_results), the agent being told of an end (_telling) or of
late work (_late_work), a command still running after its turn for an agent that
never starts a turn by itself (acp.Client.open_call_tags), and a message turn that
holds no claim (cut-off workers told after a restart, late work told); less the
card a request for the person's OK is asked on, which is the person's turn. A turn
under the lane's claim is not on it: the claim already keeps that card green and
the board ends that green with the reply. Lanes sends each lane's whole list to
the board (POST /live-work, cards.send_live_work) at every change and every
LIVE_EVERY seconds, from a thread of its own (_live_loop); a card that joins goes
at once, one that drops out only after LIVE_SETTLE seconds, which covers the
instants between a worker's end and its result, and the board makes exactly those
cards green. A turn's end waits for the join of work it started to be told
(live_flush) before its reply is posted, so the reply lands under the green and the
turn is handed to the person when the work ends. A board that does not know the
route (older than this operator) is told at the rounds only, and the agent's own
/working calls keep working there; on a lane whose list the board holds they change
nothing. The operator's end tells every lane's list empty (close_all), and after a
restart of the board the next poll's connection tells every list again
(live_resend).

Waiting for the internet. Orchestrator.live_split gives the list together with the cards
that are on it only for workers a network drop killed (_dropped) and that nothing else
names; the list carries them as waiting, and a change in them alone sends a list at once.
The board keeps those cards green and holds their time, which counts again once the agent
carries the workers on.

Paused for a handoff. A worker stopped for a handoff leaves its card off the list (it is no longer running),
which would hand the card to the person. The list therefore carries a second set, paused: the cards of the
handoff's notes (the record's handoff, while its stage is one of PAUSE_STAGES) and, once the new conversation
answered, the record's paused field, less the cards whose work runs (they are listed), the card a request for
the person's OK is asked on, headless tickets, and each card a worker other than the stopped ones was tied to since
the notes were made (Orchestrator.note_work, Lanes._pause_worked): that card is in ordinary hands for good. The
board keeps a paused card green underneath and holds its time; the pages draw it paused. The new conversation's
first turn that ends (the wake turn with its ties message, or the first card's turn that carried the notes)
clears the field (Orchestrator._pause_over), so a card the new conversation did not take up goes to the person
then; an operator that finds the field set after a restart clears it at the end of its next turn. The operator's
end keeps sending the last paused set. An older board ignores the field.

A server's count. On a paired server (Lanes.door) the sender also counts, on the server's own
clock, the seconds each card's agent works (the third set of live_split: a worker running or
paused, a turn open, the agent told of an end, a command after its turn; never a result or a
reply that only waits to reach the Mac, and never a worker that only waits for the internet).
The seconds of each card are kept in green.json in the operator's folder and go as "green" with
the lists: the figure of each card on the list or its turns, and of each card whose count moved
since the board took a list. The board takes the figure as the card's total, so the time of a
card on a server stays right across a Mac asleep, a lost link or a board that was down. This
Mac's operator counts nothing and writes no file.

What the board's rules hear. The same call carries the rules' facts, so there is no
second report: the cards a turn of the agent is open on (Orchestrator.live_turns),
and each time a worker or a turn on a card started or ended, one fact with the next
n of the lane (work_event, kept at most WORK_KEPT until a board takes them, and
told at once, the sender being woken). A worker is reported as started once its
card is known (_report_workers: the card the agent named for it, else its turn's),
as ended when it ends (a stop as stopped; a pause is none), and as cut off when the
agent is ended with it running (end). The board makes each fact once, by its n.

Several messages in one turn. Claude Code can take several waiting messages
into one model turn, or a message into a turn that runs, and the Claude agent
then ends each earlier turn as the next message is taken in, with no result of
its own (acp.Turn.folded_into): only the last turn's message is posted, on its
card. So a message for a card (a hand-over, or work that ended) sent while
turns on other such cards are open opens with lines naming every card of the
turn, in the order sent, and saying the last message goes only to the last
card (cards.bundle_text, _bundled; for the Claude agent, which takes background
subagents, alone). The agent answers each other card with its own reply call.
A folded turn is judged once the turns it went on in ended: a card hand-over
by finish_card's check (the lane no longer holds the card: the agent answered
it; new words: More came), a message about work that ended by the card's last
reply against the one read when the work ended (_unfold). What the folded turn
wrote is never posted. A card it left unanswered is sent to the agent again,
with a line saying so (cards.folded_text), in a turn of its own: once no turn
and no cycle of the agent's is open, one at a time, in the order the
messages were first sent (_alone), at most cards.MORE_ROUNDS times, and after
that what the turn wrote is posted as any.

A card the person put in Done, Docked or Deferred stays there while the agent
works on it, and a reply there is easy to miss, so the agent decides whether
each reply needs the person and brings the card back to Doing when it does. The
claim and the check for new words say which section the card stands in (filed),
and when a reply, or a worker's result, lands on such a card with no line of
the claim having said so, the board's answer names it and the agent is sent one
message with no card attached (_tell_filed, cards.filed_after_text), whose
answer is posted nowhere. The operator's own word that the agent failed on a
card (it could not start, could not be started again, or kept failing) brings
the card back to Doing with the post, as a request for an OK does, since no
agent is left to judge it.

Codex never starts a turn by itself, so work it started in a turn that ends
after the turn closed (a background command, a subagent) would wait unseen
until its next message. Such an end comes as a tool call ending with no turn
open; for an agent whose entry says late_work "wake", the ends are gathered for
LATE_SECONDS and the agent is sent one message per card, naming the card the
turn was for (the agent's most recent card when that turn is not known) and
each piece of work that ended (cards.late_text). What it writes in answer is
posted on that card by the rules for a worker's result above, the card's last
reply read before the message goes: never when the person's words came on the
card first, nor after a reply the agent posted there itself.

A turn cut short has what it wrote posted (cards.finish_card). A turn that
leaves nothing to post (it wrote nothing, or the board kept refusing its reply)
posts nothing, and the lane's claim on its card is let go (cards.release): the
board keeps a claim for as long as the operator's listen call names it (by the
receipt the claim was handed over with, while its turn is open), so a claim
nothing answered would be held for good. A reply the board could not be reached
for is posted once it can be, or the claim let go when there is nothing to post,
while the lane still holds the card under the same claim: the post and the
release name the claim, so a reply that reached the board with its answer lost
is not posted a second time. Until then the turn stays
open in the record, so an operator of a later version waits for it, and one
that comes back after this one ended hands the card to the agent again. A
listen call names only a claim this operator was handed, so a claim the
operator before it held and nobody handed over again is left to the board's
15 minute steal-back.

While the words of the agent's message come in for a turn (acp.py, on_words),
the board is told the card that turn is for (cards.typing, POST
/agent-typing): at once when they start, then at most every TYPING_EVERY
seconds while they come, on a thread of the agent's own, so the words are never
held up. The board shows three dots under the person's last message on that
card for a moment after each, and only while the lane holds the card; the
agent's thinking and its tool calls show none. Nothing is posted or logged for
it. Each call names the claim's receipt, so the board shows nothing for a
call that comes after the reply landed, even once the card is claimed again;
the call still waiting when the turn ends is dropped. The board's no (the
agent answered the card itself and writes on) ends the telling for that
hand-over; a board that does not know the call (older than this operator) is
told nothing more by this agent; and a board that does not answer changes
nothing else.

On the Mac the operator starts each agent's program itself, as its own child
process on the copy of Node the Facilitator app puts in the operator folder
(node/, Lanes node_from; agents.py), so a restart of the board, an update of
the app and a crash of the app do not end the agents: only the operator's own
end does (Quit stops it). While that copy is not there, or does not say its
version (Lanes waiting), no agent starts or is brought back and nothing is posted
on any card, with a line in the log; once it is there the agents left running in
the record are brought back as at a reload, and the cards their turns were on
are handed to them again. An operator that starts first ends any program a
dead operator left running (end_leftovers), by the pid and start time its record
holds, and then brings those agents back.

On a paired server the server's operator runs the same lanes for that server's
projects, which the board names in its answer to that operator's poll at the
agent door, with the same rules for trust, defaults, the agent model setting
(the Mac's, which the door's answer carries too), modes, requests, blocked
steps, the quiet time, reloads and the replies for a start that failed. What
differs: each lane's calls go through the door with the lane's own key, which
the operator gets by joining the lane with the server's key (door.py), with no
seal, and a listen call there is DOOR_WAIT_SECONDS long; the agents' programs
are started as child processes on the Node the server downloaded and no other
(node_from), and while the server's downloads still run nothing starts and
nothing is posted; a start refused for want of that Node starts the downloads
again; the replies for a start that failed name the server where the Mac's
say this machine, and a sign-in's fix says to log in there
(agents.server_words); each agent is started with the lane as well
(door.LANE_ENV), by which onboard.py's inspect names the key file the operator
keeps for it; and the limits file is the server's own, in the operator's folder,
written from the plan limits the Claude Code there reports (the account signed in
on that server), so the stops at 98 and 99 percent run there as on the Mac.

Runs on python3 3.7 and newer, standard library only."""

import importlib.util
import json
import os
import queue
import re
import socket
import secrets
import ssl
import stat
import threading
import time
import urllib.parse
from pathlib import Path

import acp
import agents
import attachments
import cards
import coauthor
import explain
import fetch
import folders
from board import BACKOFF, KEY_FILE

HERE = Path(__file__).resolve().parent
RECORD_FILE = "agents.json"
LANE = re.compile(r"[a-z0-9][a-z0-9-]{0,99}")
CLASS_MAX = 16                  # characters of a model's class when it has to be made from the model's id
NAME_MAX = 100 + 1 + CLASS_MAX + 1 + 15 + 1     # an agent's name a record may hold: large enough for the form an
                                                # earlier operator wrote (lane, class and a UTC time), which is read
                                                # until the conversation's next pick-up gives it a code name
MODEL_MAX = 64
PROJECT_MAX = 80
WAIT_SECONDS = 120              # one listen call
DOOR_WAIT_SECONDS = 25          # one listen call through a paired server's agent door, short, so a call a
                                # tailnet drop cut off is gone from the board before a card is handed to it
WANTED_MAX = 64                 # lanes one answer of the board may want started
REFUSAL_WAIT = 5                # seconds the listen call that takes a card to answer a failed start waits
AGAIN_KINDS = ("install", "stopped")    # failed starts whose reply says the next message tries again
# where a start failed, by its refusal's kind, as the reply's report says it ("Report to developer").
START_STEPS = {"install": "download", "node": "node", "sign-in": "sign-in", "stopped": "program", "folder": "folder",
               "limit": "plan limit", "own": "program"}
# why an agent whose program stopped could not be started again, by the refusal's kind, as the
# board words it for its pop-up (server.py, CRASH_WHY)
CRASH_WHY = {"sign-in": "sign-in", "install": "download", "node": "program", "stopped": "program", "own": "own",
             "folder": "other"}     # a folder that moved is no program that will not start: the board's own "other" words
# what the log says of a Node that is not ready, and of it being ready (Lanes waiting_words): a paired
# server's, the default, and the Mac's
WAITING_WORDS = ("Node or an agent copy is still downloading on this server, so no agent starts or is brought "
                 "back until that is done",
                 "the downloads on this server are done; agents whose turns were cut off are brought back")
MAC_WAITING_WORDS = ("Facilitator's copy of Node is not in place in the operator folder yet, so no agent starts "
                     "or is brought back until the app has put it there",
                     "Facilitator's copy of Node is in place; agents whose turns were cut off are brought back")
CARDS_KEPT = 100                # cards a record names, the newest
STOP_JOIN = 6.0                 # seconds a stop waits for the listen to end
WATCH_SECONDS = 5               # how often a waiting request's card is read while the lane holds another card
GATHER_SECONDS = 60             # blocked steps that come with no turn open are gathered this long, then posted
EXPLAIN_WAIT = explain.EXPLAIN_WAIT     # seconds a request waits for its explanation before it is posted without one
UNPLACED = object()             # late work of a turn with no card, told as work with no card known (_late, _wake)
LATE_SECONDS = 3                # work that ends with no turn open is gathered this long, then the agent is told
WORKER_SETTLE = 60              # seconds the agent is quiet, with no turn and no cycle of its own open, before a
                                # worker's end that no cycle answered is told to it in a message (_settle_ends)
LIVE_EVERY = 30                 # seconds between the whole lists of cards with work running, told to the board for
                                # every lane whether or not they changed (Lanes._live_loop)
LIVE_SETTLE = 1.0               # seconds a card must stay off its lane's list before the board is told its work
                                # ended, so the instants between one holder of the card and the next show nothing
LIVE_FLUSH = 5.0                # seconds at most a turn's end waits for the board to be told of work it started
                                # (Lanes.live_flush), so its reply is never posted before the card turns green
WORK_KEPT = 200                 # facts for the board's rules (work_event) kept for a board that cannot be reached:
                                # the most one /live-work message may carry (the board's LIVE_EVENTS_MAX)
WORK_ID_MAX = 200               # characters of a worker's id or name in one fact, as the board takes it
LIVE_CLOSE = 3                  # seconds each empty list told at the operator's end may take (Lanes.close_all)
GREEN_FILE = "green.json"       # a server's count of the seconds its agents worked on each card, kept beside agents.json
GREEN_KEPT = 1000               # cards each lane's count keeps: the most recently counted
GREEN_SENT = 500                # figures one list carries at most (the board's LIVE_WORK_MAX)
RESULT_WAIT = 10                # seconds a hand-over waits for a result post on its card that is under way
STOPPED = ("stopped", "killed")     # how a worker someone stopped ends (acp.TASK_ENDS): nothing is posted for it
THREAD_STOPPED = ("interrupted", "cancelled", "shutdown")   # and how a Codex subagent the agent stopped ends
                                                            # (acp.SUBAGENT_ENDS, SUBAGENT_ENDS_SHOWN)
HANDOFF_FINISH = 10 * 60        # seconds the workers a due conversation expects to end soon are given, before
                                # each one still running is asked to stop (_wind_down)
OWN_POSTS_KEPT = 500            # the operator's own posts with no claim kept for a result's check (_own_ref)
ENDED_KEPT = 50                 # ended workers whose result waits to be posted that a lane's record keeps (_record_workers)
BINDINGS_KEPT = 500             # subagents whose card the agent named are remembered, the newest (_bindings)
PICK_UP_TRIES = 3               # programs started to pick a conversation up before the try is given up
NETWORK_TRY = 5                 # seconds one try at connecting to an agent's own server may take (Lanes._network_back)
ANSWER_TRY = 10                 # seconds the server then has to answer the try's TLS opening (reachable)
FAILS_PER_CARD = 2              # times an agent may fail on one card before the operator answers it and lets it go
GIVE_UP_TRIES = 6               # tries at answering such a card while the board cannot be reached
MARK_ENV = "FACILITATOR_OPERATOR_AGENT"     # set to 1 for the agents the operator starts (see the top of this file)
QUIET_SECONDS = 33 * 60         # an agent with nothing running for this long goes off (a test shortens it)
QUIET_EVERY = 60                # seconds between the checks
TYPING_EVERY = 1.0              # seconds between the board's words that an agent is writing on a card, at most
PAST_KEPT = 500                 # past conversation ids a record keeps
AWAIT_COPIES_STEP = 0.5         # seconds between a waiting start's looks at the run of the downloads ahead
UPDATE_RETRY_GAPS = (120, 300, 600, 900)    # seconds from an update copy's failed download to the next try, then to the one
                                # after it: 2, 5 and 10 minutes, and then every 15 minutes (Lanes.retry_updates)
# a conversation's own record fields, which a conversation started from a handoff keeps apart until it
# answers (Orchestrator._keep_back, _answered), and which its mark holds a copy of (fresh's entry)
OWN_FIELDS = ("name", "agent", "session", "program_folder", "started", "model", "model_id", "effort", "mode", "follows",
              "usage", "introduced", "told", "handoff", "workers", "cut_off_workers", "held_cards")
# the stages of a lane's handoff in which the cards of its notes are paused (the list's paused set, Lanes._paused_for)
PAUSE_STAGES = ("due", "winding", "writing", "written", "fresh due")
PAUSED_MOST = 500               # cards one list's paused set holds at most (the board's LIVE_WORK_MAX)
HANDOFF_GOES_AHEAD = True       # whether a handoff goes ahead at its safe moment (Lanes.hand_off). While it does
                                # not, a due lane's listen calls wait as long as any (Orchestrator._listen_wait), so
                                # it takes and answers its cards exactly as before (a test turns it off)
HANDOFF_LISTEN = 5              # seconds a listen call waits while a handoff is due and can go ahead, so the top of
                                # the listen loop, where the safe moment is taken, comes soon after the agent's work
HANDOFF_AGAIN = 60              # seconds before a due handoff's safe moment is looked for again, with nothing of the agent
                                # having run, after something only time lifts held it back: the plan's limit mark
                                # held the doc, a turn of the operator's own was cut off by a dropped network, or the
                                # message asking workers to stop was refused (Orchestrator._look_later)
END_WAIT = 30                   # seconds a conversation whose doc is kept waits for its next quiet second, looking four times a
                                # second with no listen call open, so no card reaches it meanwhile (Lanes._doc_ended)
END_STEP = 0.25                 # seconds between those looks
END_AGAIN = 5                   # seconds before the step is looked at again when it still could not end (Orchestrator._look_later)
DOC_AGAIN = (2 * 60, 5 * 60, 10 * 60, 30 * 60)  # seconds from a failed doc try (a refused, lost or stopped one) while stopped
                                # workers wait to the next try, by the tries so far, the last one over and over
                                # (Orchestrator._retry_doc)
CARRY_GAPS = (60, 2 * 60, 5 * 60, 10 * 60)      # seconds from a failed start of a stuck handoff's new conversation, by the poll
                                # (Lanes.carry_handoffs), to the next try: 1, 2 and 5 minutes, then every 10 minutes
CARRY_TOLD = 2                  # failed starts in a row after which the person is told, once (Lanes._carry_failed)
HANDOFF_BLOCK_EVERY = 10 * 60   # seconds a due handoff's block, unchanged, is said again in the log
                                # (Orchestrator._say_what_blocks); a block that changes is said at the next look
HANDOFF_BLOCK_GAP = 60          # seconds at least between two looks at what blocks a due handoff, and between two
                                # lines saying it (the log keeps 256 KB, and an agent at work changes its calls often)
BLOCK_SHOWN = 80                # characters of a tool call's title or a process's command the line holds
BLOCK_ROWS = 8                  # the most tool calls, processes or list items one condition names in the line
HANDOFF_TURN_SECONDS = 30 * 60  # how long a handoff turn may take before it is stopped
HANDOFF_STOP_SECONDS = 60       # how long a handoff turn may take to end once stopped, before its agent fails
HANDOFF_DOC_MOST = 200 * 1024   # bytes of the largest handoff doc that is kept
REGISTER_WAIT = 10              # seconds a switch waits for a pick-up to register its agent as the lane's (switch_off)
HANDOFF_LIMIT_MARK = 98         # percent of the Claude plan's five-hour or weekly window, or of its weekly Fable window
                                # for a conversation on Fable, at or above which no handoff starts for Claude Code
                                # (each operator writes its own limits file, the Mac's and a paired server's alike).
                                # The mark is the person's own
                                # standing rule for their plan: start nothing new at 98
HANDOFF_LIMIT_STOP = 99         # percent, and stop work at 99: a handoff turn under way is stopped at this percent
HANDOFF_INSTRUCTIONS = "handoff-instructions.md"   # Facilitator's own handoff instructions, in the operator's folder
HANDOFFS = "handoffs"           # in the operator's folder: a folder per lane for its project's handoff docs
                                # (handoff_folder), which can hold more of the project's files later
LESSONS = "lessons.md"          # in each lane's handoffs folder: the project's lessons file, the person's complaints about how
                                # the agent works understood with their intent, which the agent keeps up to date each
                                # time (cards.LESSONS_WORDS words at most); no handoff, list or note name is it
HANDOFF_MOC = "handover.md"     # in each lane's handoffs folder: the list of its handoff docs (handoff_folder,
                                # list_doc), the map of content each doc's frontmatter links as [[handover]]
HANDOFF_MOC_MOST = 1024 * 1024  # bytes of the largest handover.md a line is added to
READ_BACK = "conversation-"     # the start of the name of a conversation read back for a separate agent (_ReadBack),
                                # a .txt file in the lane's handoffs folder, which no doc, handover.md or note is
READ_BACK_TITLES = 2000         # tool call titles a read-back keeps, the newest, to head the updates of those calls
READ_BACK_TITLE = 300           # characters of a tool call's title a read-back writes
LIMIT_NAMES = {"five_hour": "five-hour", "seven_day": "weekly",
               acp.FABLE_WINDOW: "weekly Fable"}  # the limits file's windows, as the log names them

INTRO = """You are the Facilitator orchestrator for the project "{project}" (board lane "{lane}"). Facilitator's operator started you and listens to the board for you, so the cards of this project reach you as messages.

- A message that starts with "Card" and then a card's id and title is one card, with the person's words under it and, above them when the board knows it, a line on how time has passed on the card. A message that starts with "More came on card" holds further words on the card you are answering; when one comes, your last reply was not posted, so answer the whole card again in full.
- You never listen to the board. Do not open a listen call (/wait); the board takes one only from the operator.
- Your last message in a turn is your reply to the card. The operator posts it for you after it checks for new words, so write it as the reply should show on the card: complete, and understood without the question. A message that opens by naming the cards in your turn can share the turn with them: your last message is posted only on the last card, so answer each other card with its own reply call.
- Post a reply yourself only for a card that is not this turn's. A card you answered yourself is not answered again. When a worker you started ends, what you write about it is posted on the card it was started for. Right before you start a subagent, name the card it is for, and the worker, with one call, the runbook's POST /worker-card, so its results go there whichever card you are answering.
- On an Omni ticket, when the person's message carries on the request before it (their go for its next phase, or their answer to your question about it), make the runbook's POST /request call with as=same first in your turn, so the ticket's clock keeps counting that request.
- A message marked "typed in the small card" gets a reply of at most 100 words.
- A card's title is its name, not a summary: about four words, in the person's own words where they have them, with no cause or claim. This counts for a card you make with /create, whose body's first line is its title. The runbook's Titles section has examples.
- The rules for a reply, and the two calls that post one yourself, are in the sections "Agents the operator starts" and "Replies" of the Facilitator runbook, app/RUNBOOK.md in the Facilitator folder. The facilitator skill's scripts/onboard.py inspect names the board and its key file.
{cheaper}{naming}

The first card for you follows. Answer it by these rules."""

# the rule for the number in a worker's name, in every text that gives the rule (NAMING, TOLD_RENAMED, TOLD_DAY).
# agent-facing. A conversation that started workers before today's names (or earlier in the day) has numbers in use
# that it must not take again
WORKER_COUNT = ("count from 1, never reuse a number, and carry on from the highest number used that day "
                "(a worker you started earlier today counts, in whatever form its name has)")

# the lines of INTRO that give an agent its code name (agent_names.py: the full id of its model, its effort, the date
# code of the day and a number, claude-opus-5-5-xhigh-irm-19-1), the shorter form the person is shown for it
# (agent_names.shown_name, opus-19-1), and the rule for the names of the workers it starts. Also what a conversation
# from before the code names is told in a line above its next card (TOLD_NAMES). agent-facing. {worker} is a worker's
# name as the rule makes it, and {worker_shown} and {file} that name as the person sees it and as a file is named
NAMING = """- Your code name is {name}: your model's full id, then your effort, then the date code of the day (the months since year 0 in base 36, a hyphen, then the day), then a number, which counts the conversations of your model's class (opus, sonnet, ...) on this project that day from 1. Today's date code is {day}. Use your code name wherever you name yourself on the board's calls, such as agent= on them.
- The person is shown a shorter form of a code name: the model's class, the day and the number. It is {shown} for you and {worker_shown} for the worker below. In words the person reads, such as a reply or a note, name yourself and your workers by that shown form. The code name is for the board's calls, your briefs and file names.
- A worker you start is named with your code name, a slash, then its own name in the same form: its model's full id, its effort, the date code of the day it starts and its number among the workers you started, """ + WORKER_COUNT + """: {worker}. Put its code name on the first line of its brief ("Your code name is ...") and at the start of the call's short description (Claude Code's Agent call; for Codex the brief's first line is what the operator sees). A worker that starts workers names them the same way, one level down.
- In a file or folder name, write each slash of a code name as an underscore: {file}."""
# the model and effort a worker's name is shown as an example with, in NAMING
EXAMPLE_WORKER = ("claude-sonnet-5-5", "xhigh")

# above a later card of a conversation, from what its record's told says it was told last ({name, day}); agent-facing
TOLD_NAMES = "Facilitator's operator now gives each conversation a code name.\n" + NAMING
TOLD_RENAMED = ("Your code name is now {name} (shown to the person as {shown}), since this conversation's model or "
                "effort changed: it runs on {model} now. A worker you start now is named {worker} ({worker_shown} "
                "to the person), its number among the workers you started: " + WORKER_COUNT + ".")
TOLD_DAY = ("Today's date code is {day}: use it in the names of workers you start today, written as {worker} "
            "({worker_shown} to the person), the number among the workers you started: " + WORKER_COUNT + ". In "
            "words the person reads, such as a reply or a note, name yourself and your workers by the shown form "
            "({shown} for you); the code name is for the board's calls, your briefs and file names.")

# the line of INTRO that names the agent's harness's cheaper model (agents.py, cheaper_model), which a worker that
# merges finished work and the helpers a worker starts for checks and file scans run on (the runbook's Delegation
# section says which workers, and names no model). {name} is the model's name, {call} what to pass to start a worker
# on it and {unnamed} one of the two sentences below. agent-facing. A harness with no such model, or a conversation
# already on it or on a lighter one, gets CHEAPER_NONE: today's way, every worker on its own model and the review agent
# merging too. When the program was started with the variable that sets a subagent's model when it names none
# (agents.py, subagent_env), the lines tell the agent to pass its own model ({own}) for builds, research and reviews
CHEAPER = ("- Your harness's cheaper model is {name}: start a worker on it by passing the model \"{call}\". {unnamed} "
           "The runbook's Delegation section says which workers run on it.")
CHEAPER_UNNAMED = ("A subagent that names no model runs on your own model, so name none for builds, research and "
                   "reviews.")
CHEAPER_UNNAMED_SET = ("A subagent that names no model starts on it too, so pass \"{own}\", your own model, for "
                       "builds, research and reviews.")
CHEAPER_NONE = ("- No model cheaper than yours is named for your harness: every worker runs on your own model, and the "
                "review agent also merges (the runbook's Delegation section).")
CHEAPER_NONE_SET = " Pass \"{own}\" when you start one: a subagent that names no model starts on {name}."
# above a later card of a conversation that was last told another line (or none); agent-facing. With a new code name,
# TOLD_RENAMED comes first and the line follows it alone
TOLD_CHEAPER = "Facilitator's operator now tells you which model merge workers and helpers run on:\n"

# between INTRO and the handoff text on the first card of a conversation started from the previous one's
# handoff (Lanes.start_fresh); agent-facing. previous_line puts the previous conversation's code name in
PREVIOUS_LINE = ("This project's previous conversation%s has ended, and this one continues its work. The text below, "
                 "up to the first card, is the handoff that conversation wrote for you; where it differs from the "
                 "cards or the board, the cards and the board are the record.")


def _load_agent_names():
    """The board's own rule for a model's class (agent_names.py, beside this
    folder, or in it on a paired server, where pairing puts it), read from its
    file, so this folder needs nothing on the import path."""
    path = HERE / "agent_names.py"
    if not path.is_file():
        path = HERE.parent / "agent_names.py"
    spec = importlib.util.spec_from_file_location("facilitator_agent_names", str(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


agent_names = _load_agent_names()
CLASSES = tuple(word for word, _ in agent_names.CLASSES)


def now():
    """Epoch seconds; one function, so a test can fix the clock."""
    return time.time()


def previous_line(name=None):
    """PREVIOUS_LINE, naming the conversation it continues (name) when that one
    has a code name; one with the earlier form of name, or none, is not named."""
    return PREVIOUS_LINE % (", %s," % name if agent_names.is_code_name(name) else "")


def name_words(name, day, example=EXAMPLE_WORKER):
    """What NAMING, TOLD_RENAMED and TOLD_DAY are filled with for a conversation
    named name on the day whose date code is day: the name and the day, the name
    as the person sees it (agent_names.shown_name), and a worker's name made as the
    rule makes it (example, the model and effort of the worker it is shown with:
    EXAMPLE_WORKER, or example_worker's answer; the day's date code, number 1) with
    that name as the person sees it and as a file is named."""
    worker = "%s/%s" % (name, agent_names.joined(*example, day, 1))
    return {"name": name, "day": day, "shown": agent_names.shown_name(name), "worker": worker,
            "worker_shown": agent_names.shown_name(worker), "file": worker.replace("/", "_")}


def intro_text(project, lane, name, day, cheaper=None, example=EXAMPLE_WORKER):
    """INTRO for a conversation of the project's lane, naming it (name) and
    today's date code (day); cheaper, when given, is the line naming its
    harness's cheaper model (cheaper_line), put before the code name's lines;
    example is the model and effort a worker's name is shown with (name_words)."""
    return INTRO.format(project=project, lane=lane, cheaper=cheaper + "\n" if cheaper else "",
                        naming=NAMING.format(**name_words(name, day, example)))


def _call(row):
    """What to pass to start a worker on the model of an agent_names.MODELS row:
    the agent's short id for it where it has one (sonnet, opus, fable), else its
    id (gpt-6.1-sol)."""
    return row[3] or row[0]


def _model_row(text):
    """The agent_names.MODELS row whose id or short id is text, or None."""
    return next((m for m in agent_names.MODELS if text in (m[0], m[3])), None)


def cheaper_for(entry, word):
    """The agent_names.MODELS row (id, harness, name, short id, first version) of
    the agent entry's cheaper_model, when a conversation on a model of class word
    is told of it (word is in the entry's cheaper_than) and the pinned program
    offers it; else None, for an entry with none, a conversation on the cheaper
    model or on a lighter one, and a model the pin does not know."""
    entry = entry if isinstance(entry, dict) else {}
    wanted = entry.get("cheaper_model")
    if not wanted or word not in (entry.get("cheaper_than") or ()):
        return None
    row = next((m for m in agent_names.MODELS if m[0] == wanted), None)
    return row if row is not None and agent_names.offered(row) else None


def own_call(full_model, word):
    """What to pass to start a worker on the conversation's own model: its short
    id or id in agent_names.MODELS (_call) when the list has the model's full
    id (full_model), else its class (word)."""
    row = next((m for m in agent_names.MODELS if m[0] == full_model), None)
    return _call(row) if row is not None else word or full_model or "your own model"


def cheaper_line(entry, word, own, variable=None):
    """The line of INTRO about the cheaper model, for a conversation on a model of
    class word (cheaper_for): CHEAPER, with the cheaper model's name and what to
    pass for it, or CHEAPER_NONE. own is what to pass for the conversation's own
    model (own_call);
    variable is what the program was started with its subagent_env set to
    (Orchestrator.subagent_model), or None: with it set, a subagent that names no
    model starts on the cheaper model, which the line says, and tells the agent to
    pass its own model for builds, research and reviews."""
    row = cheaper_for(entry, word)
    if row is None:
        shown = _model_row(variable) if variable else None
        return CHEAPER_NONE + (CHEAPER_NONE_SET.format(own=own, name=shown[2] if shown else variable)
                               if variable else "")
    unnamed = CHEAPER_UNNAMED_SET.format(own=own) if variable else CHEAPER_UNNAMED
    return CHEAPER.format(name=row[2], call=_call(row), unnamed=unnamed)


def example_worker(entry, word, full_model):
    """(model id, effort) a worker's name is shown with in NAMING and the lines
    that repeat it (name_words): the entry's cheaper model when one applies to a
    conversation on class word (cheaper_for), else the conversation's own full
    model (full_model), else EXAMPLE_WORKER; at xhigh. So the example is never
    another harness's model."""
    row = cheaper_for(entry, word)
    model = row[0] if row is not None else full_model if isinstance(full_model, str) and full_model else None
    return (model, EXAMPLE_WORKER[1]) if model else EXAMPLE_WORKER


def local_time(at):
    """The time.struct_time of the epoch seconds at in local time, the Mac's own
    clock and zone: one function, so a test can fix the zone. The date code in
    an agent's name is read from it (agent_names.date_code)."""
    return time.localtime(at)


def model_class(item):
    """The class of a model the agent offers (item: its value, name and maybe
    description): the first class of agent_names.CLASSES that its name, id or
    description says (agent_names.agent_class), else its id cut to
    letters and digits."""
    item = item if isinstance(item, dict) else {}
    for text in (item.get("name"), item.get("value"), item.get("description")):
        found = agent_names.agent_class(text)
        if found in CLASSES:
            return found
    plain = re.sub(r"[^a-z0-9]+", "", str(item.get("value") or item.get("name") or "").lower())
    return plain[:CLASS_MAX] or "agent"


def _model_words(config_options):
    """The session's current model as a log line names it: its id, its name in
    quotes and, when the agent gives one, its description in brackets, which for
    Claude Code's default row is the model that row runs (default "Default
    (recommended)" (Sonnet 5.5)); "none named" when the agent names none."""
    item = acp.current_item(config_options, "model") or {}
    value = item.get("value")
    if not isinstance(value, str) or not value:
        return "none named"
    words = '%s "%s"' % (value, item.get("name") or value)
    described = item.get("description")
    return words + (" (%s)" % described if isinstance(described, str) and described.strip() else "")


class Refusal(Exception):
    """The start is turned down; the message is the plain reason. kind is the
    step that refused it: agents.AgentUnavailable's kinds ("node", "install",
    "sign-in"), "folder", "stopped" for a program that did not get as far as
    listening, or None. gone: the agent no longer knows the conversation it was
    to pick up. programs: a sign-in's programs (agents.AgentUnavailable)."""

    def __init__(self, message, kind=None, gone=False, programs=None):
        super().__init__(message)
        self.kind, self.gone = kind, gone
        self.programs = dict(programs or {})


def private_write(path, text):
    """Written whole, for this account alone."""
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), 0o600)
        f.write(text)
    os.replace(str(tmp), str(path))


# ---- the record -----------------------------------------------------------------------

class Record:
    """agents.json: one entry per project lane."""

    def __init__(self, folder):
        self.path = Path(folder) / RECORD_FILE
        self._lock = threading.Lock()
        self.entries = self._load()

    def _load(self):
        try:
            data = json.loads(self.path.read_text())
        except (OSError, ValueError):
            return []
        items = data.get("agents") if isinstance(data, dict) else None
        found = [e for e in items or [] if isinstance(e, dict) and isinstance(e.get("lane"), str)]
        for e in found:
            e.pop("no_card_turns", None)    # a turn an earlier run had open is over with that run
        return found

    def _save(self):
        try:
            private_write(self.path, json.dumps({"version": 1, "agents": self.entries}, indent=1) + "\n")
        except OSError:
            pass    # a record that could not be written is tried again at the next change

    def get(self, lane):
        with self._lock:
            return next((dict(e) for e in self.entries if e["lane"] == lane), None)

    def put(self, entry):
        with self._lock:
            self.entries = [e for e in self.entries if e["lane"] != entry["lane"]] + [dict(entry)]
            self._save()

    def update(self, lane, **fields):
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane:
                    entry.update(fields)
                    self._save()
                    return

    def all(self):
        with self._lock:
            return [dict(e) for e in self.entries]

    def keep_pending(self, lane, session, kept):
        """fresh's entry set to kept (a conversation's own fields that has not
        answered yet, OWN_FIELDS) when fresh names that conversation (session),
        in one step, so a mark cleared meanwhile is not written back."""
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane:
                    marks = entry.get("fresh")
                    if isinstance(marks, dict) and marks.get("session") == session:
                        entry["fresh"] = {**marks, "entry": dict(kept)}
                        self._save()
                    return

    def add_card(self, lane, card):
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane:
                    entry["cards"] = (list(entry.get("cards") or []) + [card])[-CARDS_KEPT:]
                    self._save()
                    return

    def start_turn(self, lane, card):
        """A turn on this card is open now. One entry for each open turn, so a
        card handed over again while its first turn is held has two."""
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane:
                    entry["working"] = (list(entry.get("working") or []) + [card])[-CARDS_KEPT:]
                    self._save()
                    return

    def end_turn(self, lane, card):
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane and card in (entry.get("working") or []):
                    working = list(entry["working"])
                    working.remove(card)
                    entry["working"] = working
                    self._save()
                    return

    def start_no_card_turn(self, lane):
        """A turn of a message with no card attached is open now (_Hand.counted): one count for each open one,
        which mid_turn reads, since such a turn is in no card's working list."""
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane:
                    entry["no_card_turns"] = (entry["no_card_turns"] if _whole(entry.get("no_card_turns"))
                                              and entry["no_card_turns"] > 0 else 0) + 1
                    self._save()
                    return

    def end_no_card_turn(self, lane):
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane and _whole(entry.get("no_card_turns")):
                    left = entry["no_card_turns"] - 1
                    if left > 0:
                        entry["no_card_turns"] = left
                    else:
                        del entry["no_card_turns"]
                    self._save()
                    return


def mid_turn(folder):
    """The lanes of the agents the record in this folder says are in the middle of
    work: running, with a turn open on a card, a worker running, workers a quit
    cut off that the agent has not been told of in a turn that ended yet, or the
    handoff turn under way (the record's handoff says writing: that turn has
    no card, and the card turn that made the conversation due has ended), or
    its workers paused for the handoff (winding: their notes are in the record
    and the doc is not yet asked for), or a turn of a message with no card
    attached under way (no_card_turns: the first message of a conversation
    woken after its handoff, say), which a restart would end. Read off the
    file, so another process can ask it: the next version of the operator,
    deciding whether it may replace this one, which it does only once none is
    named (update.mid_turn holds the same rule for a server's update)."""
    try:
        data = json.loads((Path(folder) / RECORD_FILE).read_text())
    except (OSError, ValueError):
        return []
    items = data.get("agents") if isinstance(data, dict) else None
    return [e["lane"] for e in items or []
            if isinstance(e, dict) and isinstance(e.get("lane"), str) and e.get("state") == "running"
            and (e.get("working") or e.get("workers") or e.get("cut_off_workers") or e.get("no_card_turns")
                 or _stage(e) in ("winding", "writing"))]


# ---- one orchestrator -----------------------------------------------------------------

def _shown_card(card):
    """The card as the person sees it: None for a headless ticket (cards.is_ticket), the card itself otherwise. A
    worker tied to a ticket is treated as one with no card wherever a card decides what is posted, told or asked:
    nothing is posted on a ticket, since the board shows the person none."""
    return None if cards.is_ticket(card) else card


class _Hand:
    """One hand-over of a card to the agent: the claim its answer is posted on
    (whose receipt changes when the person's answer to a request is bound to
    it), the text last sent, every turn asked for it, and what can change its
    course: superseded (an answer read off the board's state, or a newer
    message, answers the card instead), resend (the agent cancelled its queued
    prompt with a stopped turn, so it is sent again), bound (cleared while the
    claim of an answer read off the board's state is owed to it), and asked (a
    request posted on its card let its claim go, so a card the lane no longer
    holds was not answered by the agent itself). mine is None for a message
    with no claim (workers the restart cut off, or work that ended after its
    turn), and card is None too for the one message that names no card at all
    (the first message of a conversation woken after its handoff, _wake_up,
    whose wake is True);
    result is the _Result such a message's answer is posted as (_tell_late), else None;
    workers are the record's cut-off workers (cut_off_workers) this hand-over or message tells of,
    which the record lets go once its turn has ended. counted: the record counts its turn open
    (Record.start_no_card_turn, which mid_turn reads) until _finished, as a message with no card
    attached has no card whose working list holds it."""

    def __init__(self, claim, mine, text):
        self.claim, self.card, self.mine, self.text = claim, claim["box"], mine, text
        self.result = None
        self.workers = []
        self.note_cards = []    # the cards of the notes the wake message lists: where its blocked steps are posted
        self.turns = []
        self.taken = []         # blocked steps earlier turns left for the card, taken for this one's post
        self.passed = False     # it only gives the card the claim of answers already passed on to the agent (_route)
        self.superseded = False
        self.resend = False
        self.asked = False      # a request was posted on its card, which let its claim go, and no answer took its place
        self.recorded = True    # its turn is open in the record; not for a message that only tells (_tell_filed)
        self.counted = False    # its turn is counted open in the record, as one with no card is (_count_open)
        self.wake = False       # the first message of a conversation woken after its handoff (_wake_up)
        self.kind = None        # what a message with no card is, for its headless ticket (wake, ties, unplaced)
        self.ticket = None      # the headless ticket a subagent started in it with no card is tied to, once made
        self.ticket_op = None   # the operation id the ticket is asked under, so a retry makes one (_ticket_for)
        self.sent = 0           # the number of the last message sent for it, in the order the operator sent them
        self.finished = False
        self.bound = threading.Event()
        self.bound.set()
        self._lock = threading.Lock()

    def open(self):
        """Whether a turn asked for it has not ended yet."""
        return not self.finished and any(not turn.done.is_set() for turn in self.turns)

    def take_resend(self):
        with self._lock:
            again, self.resend = self.resend, False
            return again

    def take(self, steps):
        self.taken.extend(steps)
        return steps


class _Asking:
    """A permission request asked on a card: the request, the card, and the
    hand-over whose turn was the oldest open when it came (None when none was).
    steps are the steps its box shows (the turn's blocked steps not shown yet, in
    earlier, then the step that waits, with its explanation), None for a request
    asked as text; box says it was posted as the box, which its answer is read
    as (cards.pressed), not as a number."""

    def __init__(self, request, card, hand):
        self.request, self.card, self.hand = request, card, hand
        self.steps, self.earlier, self.box = None, [], False


class _Early:
    """An answer read off the board's state for a request on a card: the message
    that answered it and the option it picked, and the hand-over owed the claim
    of that message (None when no turn waits on it). A card keeps one for each
    of its requests answered so, in order."""

    def __init__(self, hand, text, title, number, name):
        self.hand, self.text, self.title, self.number, self.name = hand, text, title, number, name


class _Result:
    """What the agent wrote, or is to write, about work for a card that ended
    after the card's turn, to be posted on the card (Orchestrator._post_result):
    the card (None while not known), the run of the worker's end it is for
    (None for one written in answer to a message, _tell_late), the worker's key
    and name, how its work ended (acp.PAUSED for a pause, whose worker runs on:
    _paused), when that was (clock), and its state:
    "pending" (not written, or not posted yet), "posting", "posted", "answered"
    (the card had another reply first), "held" (words came on the card first),
    "woken" (the agent is told of it in a message, whose _Result takes its
    place), or "dropped" (nothing is posted for it). One made for a worker's
    end (a key) is kept in the record's workers, marked ended, until it
    settles; one made for a pause is not, until its worker is stopped
    (_stopped, which makes its status the stop's)."""

    def __init__(self, card, run=None, key=None, name=None, status=None):
        self.card, self.run, self.key, self.name, self.status = card, run, key, name, status
        self.at = acp.clock()
        self.state = "pending"
        self.ref = None         # the card's last reply before the agent wrote about it (_ref_of), None if unread
        self.ref_ready = threading.Event()      # set once ref was read, or could not be
        self.later = None       # (key, task) of a worker that ended before the board said which card the agent
                                # named for it: card is the card of its turn until _read_ref has the named one,
                                # and stays so once a cycle answered the end first (_cycle_ended)
        self.told = None        # the card the agent is told of its end for, once it is (_settle_ends)
        self.ident = None       # the worker's ID (a Claude worker's task) and the Agent call that first started it,
        self.call = None        # which the record keeps for an ended worker whose result waits (_record_workers)
        self.restarted = False  # brought back from the record at a restart (_restore_ended): the agent is told
        self.cause = None       # so, with what stopped it (cards.late_text)
        self.since = None       # when the cycle that handed the worker's report back opened (acp.Cycle.opened), for
                                # a worker whose report came before Claude Code said it ended (_read_ref)
        self.kept = None        # the card's last reply as read when the worker paused, for the pause's own result
                                # and the worker's real end (_pause_refs), which are measured from there


class _Binding:
    """The card the agent named for one subagent, as the board answered the ask
    made as the subagent started (Orchestrator._binder): card is None until
    then, and stays None when no card was named or the board could not be
    asked; done is set once the board answered, or failed to."""

    def __init__(self):
        self.card = None
        self.done = threading.Event()
        self.moved = False      # the agent moved the subagent to a card since (Orchestrator.move_worker): that one stays
        self.note = None        # the card of the handoff note whose file name the subagent's brief holds, or None
        self.worker = None      # the code name the subagent's start names its worker by (_worker_name), or None
        self.tag = None         # the tag of the turn or cycle it started in, or None: whose headless ticket it is tied to
        self.task = None        # its ID (a Claude Code worker's task, Codex's thread), or None


class _HandoffTurn:
    """The tag of a handoff turn (Orchestrator.write_handoff), or of the turn
    that brings a due conversation's workers to a close (_wind_down): it is for
    no card, so nothing of it is posted, and the board is not told the agent
    writes. words: the person answered a request for an OK in it with words,
    which stop it; stopped: why the operator stopped it, or None; uncounted: it
    was stopped for the plan's limit, which counts no try. kind says which turn it is (handoff, switch,
    wind-down, background, helper), for the headless ticket a subagent started in it is tied to (ticket, made once
    for the operation id ticket_op)."""

    def __init__(self, kind="handoff"):
        self.words = False
        self.stopped = None
        self.uncounted = False
        self.kind = kind
        self.ticket = None
        self.ticket_op = None


class Orchestrator:
    def __init__(self, owner, lane, agent, name, model, folder, project):
        self.owner = owner              # the Lanes that holds it
        self.lane, self.agent, self.name, self.model = lane, agent, name, model
        self.folder, self.project = folder, project
        self.word = None                # its model's class, for the checks on the model (opus, sonnet, astra, ...)
        self.model_id = None            # the id the agent lists the model under (its row's value), or None (_set_up)
        self.full_model = None          # the full id of the model it runs on, claude-opus-5-5, which its code name carries
        self.effort_set = None          # the effort the session was set to, or None while the model's own stays (_set_up)
        self._follows = None            # the agent model setting the session was set up by ("" for Default)
        self._named = None              # the id of the model the session was opened naming (_meta), or None
        self._started_on = None         # the model the program was started on (_launch, start_env) until the first set-up
                                        # after that start has looked at it (_set_up), or None
        self.subagent_model = None      # what the program was started with its subagent_env set to (the cheaper model's
                                        # short id, _launch), or None when it was not set
        self.notice = cards.Notice()    # a line the next reply posted carries
        self.client = None
        self.node_folder = None         # the Node folder its program runs on (the one node_from names), or None
        self._program = {}              # its program's record fields: pid, pid_start, node_folder (_record_program)
        self.api = board_of(owner, lane)
        self.stopping = threading.Event()
        self._bindings = {}             # subagent key -> its _Binding: the card the agent named for it, the newest
                                        # BINDINGS_KEPT
        self._tied_back = set()         # the IDs _tie_recorded filled into _task_cards from the record, until checked
        self._task_cards = {}           # a subagent's ID (Claude Code's task, Codex's thread) -> the card a call
                                        # tied it to, so a later run of the same subagent keeps it
        self._task_also = {}            # a subagent's ID -> the other cards it counts for besides its own, when the
                                        # agent moved it with also (move_worker), so a later run keeps them
        self._bind_lock = threading.Lock()      # guards the two tables above and nothing else (taken after _ask_lock)
        self._record_workers_lock = threading.Lock()    # one write of the record's workers at a time
        self._binds = queue.Queue()     # jobs for the binder, in order: ("take", "let go" or "let go if still quiet",
                                        # key, task, _Binding)
        self._solo = threading.Lock()   # held while a card or a message is sent again in a turn of its own (_alone)
        self._sending = threading.Lock()    # one message sent at a time, numbered in that order (_prompt, _Hand.sent)
        self._sent = 0
        self._worker_card_known = True  # False once the board did not know the ask (404, or a door's 403)
        self._tickets_known = True      # False once the board did not know the ask for a headless ticket (_ticket_for)
        self._ticket_lock = threading.Lock()    # one ticket asked for at a time, on the binder's thread
        self._loose = _HandoffTurn("loose")     # the stand-in tag of a subagent that starts with no turn and no cycle
                                                # open: only holds its ticket, never sent
        self._fail_lock = threading.Lock()
        self.failed = None
        self.reloaded_by = None         # "resume" or "load" once this agent was brought back
        self._intro = None              # (the previous conversation's handoff text or None, its code name or None)
                                        # while the agent is to be told what it is, on the first card it is handed
        self._woken = None               # a conversation started right after a handoff: the notes (name, card, path) of
                                        # the workers stopped for it, to be told in a message with no card (_wake_up)
        self._notes_open = {}           # the file name of each handoff note this conversation was told of, to its card:
                                        # a subagent whose brief holds one is tied to that card (_note_card)
        self._cut_off = []              # cards whose turns a restart cut off, to hand over again
        self._cause = None              # what stopped the agent before this start (cards.cause_words); None: a quit
        self._crash = None              # the record's crash: the card the program stopped on, why, its lost subagents
        self._threads = []
        self._last_use = None
        self._handed = {}               # card -> the number of its newest hand-over whose turn is not finished
        self._handings = 0
        self._handed_lock = threading.Lock()
        self._kept = None               # (hand-over number, receipt) of the newest claim whose turn is open
        self._open_hands = set()        # the hand-overs whose answer is not finished
        self.launched = False           # whether program_folder says yet where its program is started from
        self.program_folder = None      # that folder, or None for a program that is not an installed package
        self.table = {}
        self._last_card = None          # the card handed over last, where blocked steps of no turn go
        self._ask_lock = threading.Lock()
        self._ask_ready = threading.Condition(self._ask_lock)
        self._requests = []             # permission requests waiting to be asked, oldest first
        self._asking = None             # the request asked on a card now (_Asking)
        self._ended = set()             # cards showing a request that ended unanswered (withdrawn, or lost to a restart)
        self._early = {}                # card -> [_Early]: the answers read off the board's state, owed their claim
        self._another = {}              # card -> the title of a step whose request the person's "Ask for another way"
                                        # answered off the board's state: the card's next claim says so
        self._owed = {}                 # card -> blocked steps no post carried yet, for its next reply
        self._stray = []                # blocked steps with no turn open, being gathered
        self._gathering = False
        self._late_work = []            # (card or None, title, status) of work that ended with no turn open
        self._late_gathering = False
        self._telling = {}              # card -> how many messages telling the agent of work that ended are about to be
                                        # made for it (_wake, _settle_ends, until _tell_late has its _Result), so the
                                        # card stays on the list of cards with work running (live_cards) between
        self._workers = {}              # key of a worker running now -> {name, tag, id, call, path, kind}: the id is a
                                        # Claude worker's task or a Codex one's thread, the call the Agent call that
                                        # first started a Claude one, the path a Codex one's, kind "task" or "thread"
                                        # (acp.WORKER_INFO); its card is _card_for's, which the record's workers hold
        self._results = []              # the _Results not settled yet: pending, posting, or the agent being told
        self._settling_ends = False     # a thread waits to tell the agent of workers' ends no cycle answered
        self._dropped = []              # {card, name, id, call} of each Claude Code worker a network drop killed that the
                                        # agent is not told to carry on yet (_worker_ended, _tell_dropped); under _ask_lock
        self._telling_dropped = False   # a thread waits for the connection to come back and the agent to be quiet
        self._held_cards = set()        # cards whose next hand-over says a result for them was not posted
        self._cut_off_workers = []      # the record's cut-off workers this agent is still to be told of (_take_up_again)
        self._results_cv = threading.Condition(self._ask_lock)      # a result's state changed
        self._carried = {}              # card -> the cut-off workers its next hand-over tells of (_take_up_again)
        self._cut_off_lock = threading.Lock()   # one change of the record's cut_off_workers at a time (_let_go)
        self._own_lock = threading.Lock()
        self._own_posts = {}            # (card, the reply it followed) -> a reply the operator posted there itself
                                        # with no claim, as the board's answer named it (_mark_own, _own_ref)
        self._post_locks = {}           # card -> the lock the operator's own posts there with no claim go under
        self._claiming = False          # a card was taken and is not handed over yet
        self._listening = False         # set up and listening for its lane's cards (_go)
        self._off_now = False           # the agent is going off: no card is taken from here
        self._typed = None              # the hand-over the agent's words came for last, not told the board yet
        self._typed_lock = threading.Lock()
        self._typed_due = threading.Event()     # words came that the board was not told of yet
        self._pending = None            # this conversation's record fields, while the lane's record is still
                                        # the previous conversation's (a start from a handoff, _keep_back)
        self._pending_lock = threading.Lock()
        self._handoff_lock = threading.Lock()   # one judge of the auto-handoff rule at a time (_judge)
        self._settling = threading.Lock()       # held while going off or a handoff's safe moment is decided
        self._looked = False            # the listen loop took the safe moment of a due handoff, and nothing ran since
                                        # ("late": it took it for workers past their time, _winding_late)
        self._handed_one = False        # a card was handed to the agent since it started (_hand_over)
        self._backed = False            # a doc try rolled back since the safe moment was last taken (_handoff_back)
        self._catch_up = 0              # cards still to take before a due handoff is tried again: those that waited
                                        # when a doc try rolled back (_moment), or when the agent was brought back
                                        # (_back_cards)
        self._back_cards = False        # brought back at the operator's start (Lanes._reload_one): the cards
                                        # waiting for the lane go before a doc still to be written (_listen)
        self._moment_said = False       # the log says the safe moment came, since the conversation became due
        self._block_said = None         # (what the log last said blocks a due handoff's safe moment, when it said it,
                                        # when it last looked: acp.clock), None once nothing blocks or nothing is due
                                        # (_say_what_blocks)
        self._look_at = None            # acp.clock when a due handoff's safe moment is looked for again though nothing of
                                        # the agent ran since (_look_later), else None
        self._look_net = False          # ... and only once the agent's own servers can be reached again
        self._bg_told = {}              # key of each background command, monitor or process of the agent's that a due
                                        # handoff told it of -> when (acp.clock), until it ends (_tell_background)
        self._bg_late = set()           # ... those of them it was last told of to stop now
        self._bg_seen = {}              # the same keys -> when each was first seen running (acp.clock)
        self._bg_looked = None          # when the listen loop last looked at the agent's background work (acp.clock)
        self._handoff_skips = set()     # why a handoff did not start, as the log said, since the conversation became due
        self._moved_from = None         # the folder this conversation was last told of, while its project's folder has
                                        # been renamed since and the next message is to say so (_take_move)
        self.handoffs = None            # the lane's handoffs folder its session was opened with (_directories), or None
        self._handoffs_why = None       # why its session was opened without it, or None
        self.attachments = None         # the lane's attachments folder its session was opened with (_directories), or None
        self._shelf = None              # the attachments.Shelf that places the files a message names, made by _shelf_of
        self._shelf_lock = threading.Lock()     # one thread makes the shelf
        self._wake_left = ()            # (name, card, path) of the notes its first message after a handoff listed
        self._run_starts = {}           # a worker's key -> when its latest run started (time.time(), _noted_in_run)
        self._paused_runs = {}          # a paused worker's ID -> when the run that paused started (_worker_started)
        self._pause_refs = {}           # a paused worker's ID -> {run, card, ref, answered, ready}: its card's last reply
                                        # as read at the pause, which its real end is measured against (_read_paused)
        self._stops = {}                # a worker's ID -> {key, card, run, name, call, status, at} of its stop inside a
                                        # cycle of the agent's own, until that cycle ends (_stopped, _cycle_ended); under
                                        # _ask_lock
        self._tied_now = {}             # the key of each worker running at the last look (live_split) -> the cards it is
                                        # tied to, for the cards of workers the handoff's notes do not name (note_work)
        self._pause_stale = False       # brought back from a record whose paused field was set: the next turn that ends
                                        # clears it (_pause_over)

    # -- starting
    def start(self, table, previous=None, wake=None, notes=None):
        """Start the program, open the session, set it up, name the agent and
        record it; what it is goes with the first card it is handed, or with
        the message that wakes it (wake, _wake_up). previous
        is the handoff text of the lane's previous conversation for a start
        from one (Lanes.start_fresh): it goes with the first card after what
        the agent is, and the record stays on the previous conversation until a
        turn of this one ends well (_keep_back, _answered). notes: when no
        message wakes the conversation, the notes of the workers stopped for
        the handoff (name, card, path), which go after the handoff text
        (cards.card_notes_text). Raises Refusal, with the program ended, when
        it did not get as far as listening."""
        entry = table.get(self.agent) or {}
        self._follows = self.owner.setting or ""
        pick = self.owner.pick_for(self.agent, self._follows)
        argv, env = self._launch(table, self._start_model(entry, pick))
        self.table = table
        self.client = self._client(argv, env)
        reason = None
        try:
            self.client.start()
            self._record_program()
            self.client.initialize()
            self.client.new_session(self.folder, meta=self._meta(entry, pick), directories=self._directories())
            model, effort, mode = self._set_up(entry, self.model, self._effort(entry, self._follows, pick), None, pick)
            started = int(now())
            before = self.owner.record.get(self.lane) or {}
            if previous is None and isinstance(before.get("no_doc_why"), str) and before["no_doc_why"]:
                # a switch that could not get a handoff doc ends in this start, with no doc: the first reply says so
                self.notice.add(cards.no_doc_line(before["no_doc_why"]))
            # the code name: the full id of its model, its effort, the date code of the day it starts and the number of
            # its model's class's conversation that day, one the project has not had
            self.name = agent_names.code_name(self.full_model, effort, local_time(started), _taken(before))
            fresh = {
                "name": self.name, "agent": self.agent, "session": self.client.session_id, "lane": self.lane,
                "folder": self.folder, "program_folder": self.program_folder, "cards": [], "working": [],
                "workers": [], "started": started, "model": model, "model_id": self.model_id, "effort": effort,
                "mode": mode, "follows": self._follows, "usage": None, "asking": None, "introduced": False,
                "told": None, "state": "running", "reason": None, "names": _names_with(before, self.name),
                **self._program}
            # the failures counted on a card go on into the new conversation, so a card the agent keeps
            # failing on is let go after FAILS_PER_CARD however often its conversation was lost
            failures = before.get("failures")
            if failures is not None:
                fresh["failures"] = failures
            # the workers the earlier conversation had running, or was already to be told were cut off, which this
            # one cannot reach (the one before could not be picked up again, or a handoff started this one): it is
            # told of them as of work whose brief it does not have (_take_up_again); so is a worker that had ended
            # with its result not posted (_gone_ended), which is never dropped unsaid
            running = _merged_workers(before.get("cut_off_workers"), before.get("workers"))
            gone = [dict(one, gone=True) for one in running + _gone_ended(before.get("workers"), running)]
            if gone:
                fresh["cut_off_workers"] = gone
                self._cut_off_workers = [dict(one) for one in gone]
            if previous is not None:
                self._keep_back(before, fresh)
            else:
                past = [x for x in before.get("past_sessions") or [] if isinstance(x, str)]
                for old in (before.get("session"), (_marks(before) or {}).get("session")):
                    if isinstance(old, str) and old != self.client.session_id and old not in past:
                        past.append(old)
                if past:
                    fresh["past_sessions"] = past[-PAST_KEPT:]
                self.owner.record.put(fresh)
        except acp.AcpError as problem:
            reason = self._start_refusal(table, problem)
        if reason is not None:
            self.client.close()
            raise reason
        # what the agent is goes with its first card, made then (_hand_over); the record stays on the
        # previous conversation, whose name the first message says it continues, until this one answers
        if previous is not None and wake is None and notes:
            previous = previous.rstrip() + "\n\n" + cards.card_notes_text(notes, self.agent)
        self._intro = (previous, before.get("name") if previous is not None else None)
        self._woken = wake
        if wake is None and notes:
            self._wake_left = tuple(notes)      # told in the first card's message: checked once its turn ends (_finish)
        # each note's file name to its card, which a worker started from a note is tied to (_note_card)
        self._notes_open = self._open_notes(wake or notes)
        self._go()

    def _keep_back(self, before, entry):
        """A conversation started from the previous one's handoff: the lane's
        record stays the previous conversation's, its session, name, model and
        past conversations as they are, so a restart or the next start picks
        that one up, until a turn of this
        one ends well (_answered). This one's own fields are kept here until
        then (entry, as a start records them); the record names it only in
        fresh's session, so the board counts its tokens as board use, and keeps
        a copy of its own fields in fresh's entry, so a restart during its
        first turn brings this one back (Lanes._reload_one). A try before this
        one that never answered is a past conversation now."""
        with self._pending_lock:
            self._pending = dict(entry)
            marks = _marks(before) or {}
            fields = {"state": "running", "reason": None, "working": [], "workers": [], "asking": None,
                      "names": entry["names"], **self._program,
                      "fresh": {**marks, "session": entry["session"],
                                "entry": {name: entry.get(name) for name in OWN_FIELDS}}}
            tried = marks.get("session")
            past = [x for x in before.get("past_sessions") or [] if isinstance(x, str)]
            if isinstance(tried, str) and tried not in (before.get("session"), entry["session"]) and tried not in past:
                fields["past_sessions"] = (past + [tried])[-PAST_KEPT:]
            self.owner.record.update(self.lane, **fields)

    def _answered(self):
        """A turn of a conversation started from a handoff ended well (with
        end_turn, the agent not failing): the record moves to it, the previous
        conversation's id goes to past_sessions, and fresh is cleared. Nothing
        for any other conversation. True when the record moved. The record's paused field then names the cards
        of the handoff's notes that no other worker was tied to, still paused until the turn that follows
        (_pause_over)."""
        with self._pending_lock:
            entry = self._pending
            if entry is None:
                return False
            before = self.owner.record.get(self.lane) or {}
            # the cards of the notes of the workers stopped for the handoff stay paused, less the cards a worker
            # other than those took up since, until this conversation's first turn that ends (_pause_over)
            worked = set(getattr(self.owner, "pause_worked", lambda lane: ())(self.lane))
            paused = [card for card in dict.fromkeys(card for _, card, _ in _note_list(_notes(before.get("handoff")))
                                                     if isinstance(card, str) and card)
                      if card not in worked and not cards.is_ticket(card)] \
                if _stage(before) in PAUSE_STAGES else []
            past = [x for x in before.get("past_sessions") or [] if isinstance(x, str)]
            old = before.get("session")
            if isinstance(old, str) and old != entry["session"] and old not in past:
                past.append(old)
            # handoff is this conversation's own too: the previous one's goes with it, and so do the workers
            # it started meanwhile, which a restart is to tell it of
            fields = {name: entry.get(name) for name in OWN_FIELDS + ("folder",)}
            fields["workers"] = list(entry.get("workers") or [])      # the ones it started meanwhile, in memory
            if before.get("no_doc_for") is not None or before.get("no_doc_why") is not None:
                # a new conversation has not failed to write a doc
                fields["no_doc_for"] = fields["no_doc_why"] = None
            if paused or before.get("paused") is not None:
                fields["paused"] = paused or None       # a record that never paused a card says nothing of it
            self.owner.record.update(self.lane, past_sessions=past[-PAST_KEPT:], fresh=None, **fields)
            self._pending = None
        self.owner.fresh_done(self.lane)
        self.owner.note("a new conversation started from a handoff answered its first card, so the record moved to "
                        "it (%s, lane %s, session %s); the previous conversation (session %s) is kept as a past one"
                        % (self.agent, self.lane, entry["session"], old))
        return True

    def _own(self):
        """This conversation's record fields: the lane's record, or the ones kept
        for a conversation started from a handoff that has not answered yet."""
        with self._pending_lock:
            if self._pending is not None:
                return dict(self._pending)
        return self.owner.record.get(self.lane) or {}

    def _tie_recorded(self, recorded):
        """Tie each worker the record names (not one marked gone: that conversation
        could not be picked up) back to the card it had, by its ID, so a later run
        of it carried on in any turn keeps that card (_named_card), as before the
        restart. A call or a move the agent makes first still wins. The IDs
        filled in are kept (_tied_back), so _take_up_again can drop one whose
        card the board no longer shows."""
        tied = {one["id"]: one["card"] for one in recorded if one.get("id") and not one.get("gone")}
        with self._bind_lock:
            self._task_cards.update(tied)
            self._tied_back = set(tied)
            while len(self._task_cards) > BINDINGS_KEPT:
                self._task_cards.pop(next(iter(self._task_cards)))
        if tied:
            self.owner.note("tied %d worker(s) back to the cards the record names for them (lane %s)"
                            % (len(tied), self.lane))

    def _record_own(self, **fields):
        """Record fields of this conversation's own, kept for it alone while it
        has not answered after a start from a handoff (_keep_back), with their
        copy in the mark (Record.keep_pending)."""
        with self._pending_lock:
            if self._pending is not None:
                self._pending.update(fields)
                self.owner.record.keep_pending(self.lane, self._pending.get("session"),
                                               {name: self._pending.get(name) for name in OWN_FIELDS})
            else:
                self.owner.record.update(self.lane, **fields)

    def _client(self, argv, env):
        return acp.Client(argv, self.folder, env, on_update=self._update, on_permission=self._permission,
                          on_blocked=self._stray_step, on_late=self._late,
                          limits_file=self.owner.limits_file if self.agent == "claude" else None,
                          on_words=self._wrote,
                          background_subagents=bool((self.table.get(self.agent) or {}).get("background_subagents")),
                          on_worker=self._worker_started, on_worker_end=self._worker_ended, on_cycle=self._cycle_ended,
                          on_subagent=self._subagent_started, on_correction=self._corrected,
                          one_turn=bool((self.table.get(self.agent) or {}).get("one_turn")),
                          subagent_call=(self.table.get(self.agent) or {}).get("subagent_call"))

    def _corrected(self, line):
        """Claude Code's own list or state, or Codex's own word, set a count right (acp.Client.reconcile): one line in
        the log, naming its source."""
        self.owner.note("%s (lane %s)" % (line, self.lane))

    def _reconcile(self):
        """What this agent counts, compared with what the agent program says it runs, before a decision reads the
        counts (acp.Client.reconcile)."""
        client = self.client
        if client is not None and callable(getattr(client, "reconcile", None)):
            client.reconcile("a decision")

    def _record_program(self):
        """The program just started is written in the record: its process id and
        when that process started, and the Node folder it runs on, so an
        operator that starts after this one died without ending it finds the
        program and ends it (Lanes.end_leftovers). Written into the lane's
        entry when there is one; start's own entry carries them too."""
        started = self.client.started_at()
        self._program = {"pid": self.client.pgid, "pid_start": None if started is None else round(started),
                         "node_folder": self.node_folder}
        self.owner.record.update(self.lane, **self._program)

    def _go(self):
        """Listen for the lane's cards, ask the agent's requests on cards, and
        watch for the agent to go quiet."""
        self.client.mark_ready()
        self._listening = True
        # a card an agent named before this start (an earlier operator's, a reload) is never taken: it is let go first
        self._binds.put(("let go", None, None, None))
        for target in (self._listen, self._asker, self._quiet_watch, self._typing, self._binder):
            thread = threading.Thread(target=target, daemon=True)
            thread.start()
            self._threads.append(thread)

    def reload(self, table, entry, top, previous=None, previous_name=None, notes=None):
        """Bring this agent back from its record entry: start its program, pick
        its conversation up again, set the model recorded, and listen. Raises
        Refusal, with the program ended and the record saying failed with the
        reason, when it cannot be brought back; nothing is recorded when the
        operator ended meanwhile. A handoff the record says is writing was cut
        off with its turn (_writing_lost). A conversation whose name is not a
        code name (an earlier operator's) is given one once it is picked up
        (_name_old). previous is the handoff text of a conversation started
        from one that is brought back before its first card went
        (Lanes._reload_one), which goes with that card, and previous_name the
        code name of the conversation it continues, and notes the notes of the
        workers stopped for that handoff (name, card, path), which go after the
        text (cards.card_notes_text)."""
        self.table = table
        self._writing_lost()
        # a record from before the setting was Default's: that is what the operator ran then
        self._follows = entry["follows"] if isinstance(entry.get("follows"), str) else ""
        asked = entry.get("asking") if isinstance(entry.get("asking"), dict) else {}
        held = asked.get("card") if isinstance(asked.get("card"), str) else None
        # the turn that waited for an answer on that card is lost: the answer, when it comes, is
        # handed over with a line saying so, and the card is not taken for one cut off
        self._cut_off = [c for c in entry.get("working") or [] if isinstance(c, str) and c != held]
        # what stopped the agent, for the words it is told: the record's failure and its reason, read here before
        # the start clears them; a record that says running is a real quit, the only time the words say so
        self._cause = (cards.cause_words(entry.get("reason"), self.agent)
                       if entry.get("state") == "failed" and entry.get("reason") else None)
        if held is not None:
            self._ended.add(held)
            self.owner.record.update(self.lane, working=list(self._cut_off))
        known = [c for c in entry.get("cards") or [] if isinstance(c, str)]
        self._last_card = known[-1] if known else None
        # the card the program stopped on, handed straight back with what happened (_take_up_again)
        crash = entry.get("crash") if isinstance(entry.get("crash"), dict) else None
        self._crash = crash if crash is not None and crash.get("card") in self._cut_off else None
        # the workers the restart cut off, and any an earlier opening left untold: the agent is told of them, each
        # with its ID (_take_up_again), but for the workers of the card a crash hands straight back, whose
        # message names them
        crashed = self._crash.get("card") if self._crash is not None else None
        named = _merged_workers(entry.get("cut_off_workers"), entry.get("workers"))
        self._cut_off_workers = [one for one in named if one["card"] != crashed]
        # a worker that had already ended, whose result was not posted, is not carried on: it stays in the record
        # until its result settles, and the agent is told of it (_restore_ended); one the agent carries on all the
        # same keeps its card, as the others do
        ended = _ended_workers(entry.get("workers"))
        self._tie_recorded(named + ended)
        refused = self._come_back(table, entry, top)
        if refused is None and self.stopping.is_set():
            refused = Refusal("the operator ended first")
        if refused is not None:
            if self.client is not None:
                self.client.close()
            if not self.stopping.is_set():
                self.owner.record.update(self.lane, state="failed", reason=str(refused), working=[])
            raise refused
        # the record keeps them as cut off until the turn that tells of them ends, and the workers running are none
        self._record_own(cut_off_workers=[dict(one) for one in self._cut_off_workers],
                         workers=[dict(one) for one in ended])
        # a worker carried on in this conversation starts a run of its own, named by the call that carries it on,
        # while its steps still name the call that first started it, which the record kept
        self.client.set_resumed_calls({one["id"]: one["call"] for one in named + ended
                                       if not one.get("gone") and isinstance(one.get("id"), str)
                                       and isinstance(one.get("call"), str)})
        self._name_old(entry)
        if entry.get("introduced") is False:
            # the conversation never got as far as its first card: what the agent is goes with it
            if previous and notes:
                previous = previous.rstrip() + "\n\n" + cards.card_notes_text(notes, self.agent)
                self._wake_left = tuple(notes)
                self._notes_open = self._open_notes(notes)
            self._intro = (previous or None, previous_name if previous else None)
        # picked up in another folder than the one the conversation was last told of: its next message says so, once.
        # A move not told yet before this one stays the folder it was first told of
        told_of = entry.get("moved_from") if isinstance(entry.get("moved_from"), str) and entry["moved_from"] else None
        recorded = entry.get("folder")
        if told_of is None and isinstance(recorded, str) and recorded and os.path.realpath(recorded) != self.folder:
            told_of = recorded
        if told_of is not None and os.path.realpath(told_of) == self.folder:
            told_of = None
        self._moved_from = told_of
        # cards a handoff paused are still named in the record: the next turn that ends sets them free (_pause_over)
        self._pause_stale = bool(entry.get("paused"))
        self.owner.record.update(self.lane, state="running", reason=None, folder=self.folder, moved_from=told_of)
        restored = self._restore_ended(entry, ended)
        self._go()
        self._start_restored(restored)

    def _restore_ended(self, entry, ended):
        """Put back, from the record, what a restart would lose of workers' results: a _Result for each worker that
        ended before the restart whose result was not posted yet (ended: the record's workers marked ended), as
        old as WORKER_SETTLE so the agent is told of it as soon as it is quiet (_settle_ends), with the card's last
        reply as it was read then when the record has it (so an answer posted since is not posted again); and the
        cards a result was held for, whose next hand-over says it was not posted (_take_held). The _Results made."""
        self._held_cards.update(c for c in entry.get("held_cards") or [] if isinstance(c, str))
        made = []
        for one in ended:
            result = _Result(one["card"], None, one.get("call") or one.get("id") or one["name"], one["name"],
                             one["ended"])
            result.ident, result.call = one.get("id"), one.get("call")
            result.restarted, result.cause = True, self._cause
            result.at = acp.clock() - WORKER_SETTLE
            if isinstance(one.get("ref"), str):
                result.ref = one["ref"]
                result.ref_ready.set()
            made.append(result)
        with self._results_cv:
            self._results.extend(made)
        if made:
            self.owner.note("brought back %d worker result(s) that ended before the restart and were not posted "
                            "(lane %s)" % (len(made), self.lane))
        return made

    def _start_restored(self, made):
        """Read the card's last reply for each restored result that has none, and start the telling of them
        (_settle_ends), once the agent listens."""
        if not made:
            return
        with self._results_cv:
            start, self._settling_ends = not self._settling_ends, True
        targets = [(self._read_ref, (r,)) for r in made if not r.ref_ready.is_set()] \
            + ([(self._settle_ends, ())] if start else [])
        for target, args in targets:
            thread = threading.Thread(target=target, args=args, daemon=True)
            thread.start()
            self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _writing_lost(self):
        """A conversation being picked up again whose record's handoff says
        writing: the operator or the app ended in its handoff turn without the
        turn's end being seen (a graceful end rolls it back itself,
        _handoff_cut), so the turn is lost. The handoff rolls back to due, the
        try counted, as any turn that did not end well (_handoff_back)."""
        with self._handoff_lock:
            marks = self._own().get("handoff")
            if not (isinstance(marks, dict) and marks.get("stage") == "writing"):
                return
            tries = marks["tries"] if _whole(marks.get("tries")) and marks["tries"] >= 0 else 1
            since = marks["since"] if _whole(marks.get("since")) else int(now())
        self._handoff_back(since, tries, "the operator or the app ended during its turn, which was lost")

    def _come_back(self, table, entry, top):
        """None when the conversation was picked up again, else a Refusal saying
        why not, in plain words: gone when the agent no longer knows it, which
        only its definite answer says (acp.not_found), or when it offers no way
        back. A pick-up that fails any other way (no answer in time, the program
        ending, another refusal) is tried again with a new program, up to
        PICK_UP_TRIES in all; after that the Refusal is not gone, so the record
        keeps the agent's name and conversation for the next try."""
        real, why = folders.named(self.folder, "", top)
        if real is None:
            return Refusal("project folder unavailable: %s" % why, "folder")
        self.folder = real
        known = table.get(self.agent) or {}
        # the setting the session is set up by: a changed one now (due), else the one it was set up by
        due = self._setting_due()
        pick = due[1] if due is not None else self.owner.pick_for(self.agent, self._follows)
        recorded = entry.get("model_id")
        if not (isinstance(recorded, str) and recorded and len(recorded) <= MODEL_MAX and not _control(recorded)):
            recorded = None     # a record from before the id, or a bad one: found by its name alone
        try:
            # the program starts on the model the conversation is set up on: the setting's pick when one is due, else
            # the recorded model, which the agent's program would otherwise re-assert the person's own for
            argv, env = self._launch(table, self._start_model(known, pick, None if due is not None else recorded))
        except Refusal as refused:
            return Refusal(_short(refused), refused.kind)
        self._record_own(program_folder=self.program_folder)
        meta = self._meta(known, pick)
        tries = 0
        while True:
            tries += 1
            self.client = self._client(argv, env)
            try:
                self.client.start()
                self._record_program()
                self.client.initialize()
                how = acp.way_back(self.client.capabilities)
                if how is None:
                    return Refusal("%s offers neither session/resume nor session/load" % self._label(table),
                                   "stopped", gone=True)
                try:
                    self.client.resume_session(entry.get("session"), self.folder, how, meta=meta,
                                               directories=self._directories())
                except acp.AcpError as problem:
                    if acp.not_found(problem):
                        return Refusal("session/%s failed: %s" % (how, _short(problem)), "stopped", gone=True)
                    if tries >= PICK_UP_TRIES or self.stopping.is_set() or self._signed_out(known, problem):
                        raise
                    self.owner.note("session/%s failed (lane %s, try %d of %d): %s; trying again with a new program"
                                    % (how, self.lane, tries, PICK_UP_TRIES, _short(problem)))
                    self.client.close()
                    if self.stopping.wait(BACKOFF[min(tries - 1, len(BACKOFF) - 1)]):
                        return Refusal("the operator ended first")
                    continue
                if due is None:
                    effort = entry["effort"] if "effort" in entry else known.get("effort")
                    model, effort, mode = self._set_up(known, self.model, effort, entry.get("mode"),
                                                       model_id=recorded)
                    self._record_own(model=model, model_id=self.model_id, effort=effort, mode=mode)
                else:
                    # set up by the setting now, as a switch would be after it, so a model the agent
                    # does not offer fails the pick-up, whose refusal answers the card
                    model, effort, mode = self._set_up(known, "", self._effort(known, due[0], due[1]), entry.get("mode"),
                                                       due[1])
                    self._took(due[0], model, effort, mode)
                self.reloaded_by = how
            except acp.AcpError as problem:
                return self._start_refusal(table, problem)
            return None

    def _start_refusal(self, table, problem):
        """The Refusal for a session that did not open or come back: the person's own program saying it is not
        signed in (_signed_out: agy's "Authentication required") is a sign-in problem, kind "sign-in", in the
        words of cards.SIGNED_OUT; any other failure is a program that did not start (cards.START_STOPPED)."""
        if self._signed_out(table.get(self.agent) or {}, problem):
            return Refusal(cards.SIGNED_OUT % self._label(table), "sign-in")
        return Refusal(cards.START_STOPPED % (self._label(table), _short(problem)), "stopped")

    @staticmethod
    def _signed_out(entry, problem):
        """Whether problem is the person's own program (an entry with own: agy) saying it is not signed in
        (acp.sign_in_refused). Only there: Claude Code's and Codex's sign-ins are read before every start, and
        their adapters' own "Authentication required" (a gateway or organisation sign-in, a login gone since
        the read) stays a program that did not start, tried again on a pick-up, as before."""
        return bool(entry.get("own")) and acp.sign_in_refused(problem)

    def _effort(self, entry, setting, pick):
        """The effort a session is set to by the agent model setting (setting,
        the text agent_names.setting_text made; pick, the model it picks, as
        Lanes.wanted gives it): the effort it picks when the model, the pick or
        this agent's default, accepts it (agent_names.EFFORT_LEVELS), else the
        entry's default."""
        _, _, effort = agent_names.setting_parts(setting)
        return agent_names.effort_picked(effort, self.agent, pick[0] if pick else None) or entry.get("effort")

    def _set_up(self, entry, model, effort, was, pick=None, model_id=None):
        """Set the session up: the model (the one asked for, else the one the
        agent model setting picks, pick, an agent_names.MODELS entry, else the
        entry's default), then the mode, then the effort, as the top of this
        file says. was is the mode recorded before a reload (None at a start).
        model_id is the id the model asked for was listed under when it was
        recorded, by which it is found after its name and before any word
        inside (acp.choose_model); the id of the model the session is set to is
        kept in self.model_id. Returns the model's name, the effort set (None
        when the model's own stays) and the mode. Raises AcpError when the
        model asked for, or the one picked, is not offered or the agent takes
        neither mode. The first set-up after the program was started on a model
        (_launch) also checks that the agent listed that model: one it had to
        make up a row for is refused, but for the agent's default (no model
        asked for, no pick), which is then set to the agent's own default row,
        with a line in the log, so a session never runs on a model that fails
        its first request."""
        started, self._started_on = self._started_on, None
        if model:
            self.client.set_model(model, model_id)
        else:
            self._ask_model(entry, pick, started)
        if started is not None and (model or pick is not None):
            self._check_started(started)
        item = acp.current_item(self.client.config_options, "model") or {}
        self.word = model_class(item)
        listed = item.get("value")
        self.model_id = listed if isinstance(listed, str) and listed else None
        self.full_model = self._full_model(item, pick, model)
        mode = self._mode(entry, was)
        offered = self.client.offers("thought_level")
        if effort is not None and effort not in offered and (entry.get("effort_as") or {}).get(effort) in offered:
            # an agent that offers no such level and says which of its own stands in for it (agy 1.5.25 offered
            # no max: xhigh)
            stood = entry["effort_as"][effort]
            self.owner.note("the agent offers no %s effort, so it is set to %s (lane %s)" % (effort, stood, self.lane))
            effort = stood
        if effort is not None and effort not in offered:
            self.owner.note("the model offers no %s effort, so its own default stays (lane %s)" % (effort, self.lane))
            effort = None
        if effort is not None:
            self.client.set_option("thought_level", effort)
        self.effort_set = effort
        name = str(item.get("name") or item.get("value") or model or "")
        return name[:MODEL_MAX] or "default", effort, mode

    def _full_model(self, item, pick, asked):
        """The full id of the model the session runs on, which the code name
        carries (claude-opus-5-5, gpt-6-astra), from what the operator knows of
        it: the model the agent model setting picks (pick, an agent_names.MODELS
        entry, whose value is the id), or for Default the agent's own default
        (agent_names.DEFAULT_MODELS), unless a model was asked for by name
        (asked); then the id and the name the agent lists the model under (item),
        whatever of these says the class the agent reports (self.word) first.
        The agent's own id when none of them does."""
        listed = [one for one in (item.get("value"), item.get("name")) if isinstance(one, str) and one.strip()]
        wanted = [] if asked else [pick[0]] if pick is not None else [agent_names.DEFAULT_MODELS.get(self.agent)]
        for each in [one for one in wanted if isinstance(one, str) and one.strip()] + listed:
            if agent_names.class_of(each) == self.word:
                return each
        return listed[0] if listed else self.word or "agent"

    def _check_started(self, started):
        """Raises AcpError when the model the program was started on (started)
        is not one the agent lists: Claude Code adds a row of its own, named by
        the value it was given, for such a model, which the account may not
        have, so a session on it could fail every request. The model of the
        session's own opening (_named) is listed on purpose and is let be."""
        item = acp.current_item(self.client.config_options, "model") or {}
        value = item.get("value")
        if (isinstance(value, str) and value != self._named and item.get("name") == value
                and "custom model" in str(item.get("description") or "").lower()):
            self.owner.note("the agent offers no %s model (lane %s): it made up a row for it" % (value, self.lane))
            raise acp.AcpError("the agent offers no %s model" % value)

    def _ask_model(self, entry, pick, started=None):
        """The session set to the picked model, found in the agent's live list
        (_find), or, with no pick, to the entry's default, else left on the
        agent's own (its default row when the program was started on the
        entry's alias, started) with a line in the log naming that model
        (_model_words). Raises AcpError when the agent does
        not offer the picked model, with a line in the log naming the models it
        offers, and when the agent refuses it; no other model is set in its
        place. A session opened naming the model (_meta) lists it by its id."""
        options = self.client.config_options
        if pick is not None:
            found = self._find(pick)
            if found is None:
                offered = ", ".join('%s "%s"' % (value, name) for option in acp.model_options(options)
                                    for value, name in acp._values(option))
                self.owner.note("the agent offers no %s model (lane %s); it offers %s"
                                % (pick[2], self.lane, offered or "none"))
                raise acp.AcpError("the agent offers no %s model" % pick[2])
            self.client.set_model(found[1])
        elif entry.get("model"):
            found = acp.model_named(options, entry["model"], entry.get("model_alias"))
            if found is None:
                if started is not None:
                    # the program was started on the entry's alias, which the agent did not list under
                    # this model: the agent's own default row is set, never the made-up one
                    try:
                        self.client.set_model("default")
                    except acp.AcpError:
                        self.owner.note("the agent offers no default row to set (lane %s)" % self.lane)
                self.owner.note("the agent offers no %s model, so it stays on its own default, %s (lane %s)"
                                % (entry["model"], _model_words(self.client.config_options), self.lane))
            else:
                self.client.set_model(found[1])

    def _find(self, pick):
        """(option id, value, name) of the picked model in the agent's live list,
        or None: for a model the agent has a short id for (Claude's), the row its
        list gives it under that id and its name first, as the agent offers it
        in its own lineup, then the row of its id; for one with none (Codex's),
        the row of its id first, then the one whose id or name names it."""
        options = self.client.config_options
        by_id, by_name = (pick[0], None), (pick[2], pick[3])
        first, then = (by_name, by_id) if pick[3] else (by_id, by_name)
        return acp.model_named(options, *first) or acp.model_named(options, *then)

    def _directories(self):
        """The folders a session is opened with beside the project's, after
        initialize: the lane's own handoffs folder and its own attachments
        folder (where the files a message names are put, _attach) and no
        other, each made when it is not there yet (handoff_folder,
        attachments.lane_folder), when the agent offers added folders
        (acp.offers_directories); else None. The handoffs folder given is kept
        (handoffs), and why none was (_handoffs_why), for the handoff
        (_handoff_places); the attachments folder is kept too (attachments).
        A file a message names is still placed and named when the attachments
        folder could not be given to the session (_attach)."""
        self.handoffs = None
        self.attachments = None
        if not acp.offers_directories(self.client.capabilities):
            self._handoffs_why = "its agent offers no added folders for a session, so it was not given the " \
                                 "project's handoffs folder"
            return None
        folders = []
        path, why = handoff_folder(self.owner.folder, self.lane, self.project, now())
        if path is None:
            self._handoffs_why = why
        else:
            self.handoffs, self._handoffs_why = path, None
            folders.append(path)
        path, why = attachments.lane_folder(self.owner.folder, self.lane)
        if path is None:
            self.owner.note("the agent of lane %s was not given the project's attachments folder: %s"
                            % (self.lane, why))
        else:
            self.attachments = path
            folders.append(path)
        return folders or None

    def _meta(self, entry, pick):
        """What a session is opened with: the Lanes' session_meta, and, when the
        agent model setting picks a model (pick) and the entry names a
        pick_env, that variable set to the model's id among the Claude agent's
        options for Claude Code, so the agent lists the model by its id though
        its own list lacks it (agents.py). The model so named is kept (named).
        For an entry that takes background subagents, the session asks for the
        messages of Claude Code's own that name its subagents and the model
        cycles they start (emitRawSDKMessages: acp.SDK_MESSAGES), which tell
        each worker's end and the card it is for (acp.py)."""
        name = entry.get("pick_env")
        self._named = pick[0] if pick is not None and name else None
        meta = self.owner.session_meta
        if self._named is None and not entry.get("background_subagents"):
            return meta
        meta = json.loads(json.dumps(meta)) if isinstance(meta, dict) else {}     # the Lanes' own stays as it is
        claude = meta["claudeCode"] = meta["claudeCode"] if isinstance(meta.get("claudeCode"), dict) else {}
        if entry.get("background_subagents"):
            claude["emitRawSDKMessages"] = json.loads(json.dumps(acp.SDK_MESSAGES))
        if self._named is not None:
            options = claude["options"] = claude["options"] if isinstance(claude.get("options"), dict) else {}
            env = options["env"] = options["env"] if isinstance(options.get("env"), dict) else {}
            env[name] = self._named
        return meta

    def _unlisted(self, pick):
        """Whether the picked model is one the agent lists only in a session
        opened naming it (_meta), this session was not opened naming it, and its
        list lacks it: the session cannot be switched to it in place."""
        entry = self.table.get(self.agent) or {}
        if pick is None or not entry.get("pick_env") or self._named == pick[0]:
            return False
        return self._find(pick) is None

    def _mode(self, entry, was):
        """Put the session in the entry's mode (auto), else in its Manual mode,
        which puts MANUAL_LINE on the first reply unless the record already said
        so. The mode it is in; AcpError when it takes neither."""
        wanted = entry.get("mode") or agents.MODE
        manual = entry.get("manual_mode") or agents.MANUAL_MODE
        try:
            got = self._put_mode(entry, wanted)
        except acp.AcpError as problem:
            got = "none (%s)" % _short(problem)
        if got == wanted:
            return wanted
        self.owner.note("the agent is in %s mode, not %s, so it is put in %s mode (lane %s)"
                        % (got, wanted, manual, self.lane))
        try:
            got = self._put_mode(entry, manual)
        except acp.AcpError as problem:
            raise acp.AcpError("it could not be put in %s mode or %s mode: %s" % (wanted, manual, problem))
        if got != manual:
            raise acp.AcpError("it could not be put in %s mode or %s mode (it is in %s mode)" % (wanted, manual, got))
        if was != manual:
            self.notice.add(cards.MANUAL_LINE)
        return manual

    def _put_mode(self, entry, mode_id):
        """Ask the agent for mode_id the entry's way (mode_by) and return the
        mode the session is in after."""
        if entry.get("mode_by") == "option":
            self.client.set_option("mode", mode_id)
            return self.client.mode()
        return self.client.set_mode(mode_id)

    def _label(self, table):
        entry = table.get(self.agent)
        return (entry or {}).get("label") or self.agent

    def _start_model(self, entry, pick, recorded=None):
        """The model the program is started on (the entry's start_env), or None:
        the one the agent model setting picks (pick, its id), else the one
        recorded for a conversation picked up again or read back (recorded, but
        for the agent's own default row, which is no model to name, and a bad
        record), else the entry's model_alias, which is Default."""
        if not entry.get("start_env"):
            return None
        wanted = pick[0] if pick is not None else None
        if (wanted is None and isinstance(recorded, str) and recorded != "default" and len(recorded) <= MODEL_MAX
                and not _control(recorded)):
            wanted = recorded
        wanted = wanted or entry.get("model_alias")
        return wanted if isinstance(wanted, str) and wanted.strip() else None

    def _launch(self, table, start=None):
        """(argv, extra environment), with program_folder set to the folder the
        program is started from; Refusal with the reason when it cannot start.
        The environment carries MARK_ENV, by which the skill's inspect knows the
        agent as one the operator started (see the top of this file), and,
        when start names the model the session is to be set up on, the entry's
        start_env set to it, which the agent's program reads before any setting
        of the person's own (agents.py). The variable reaches the commands the
        agent runs too, as MARK_ENV does. When the entry names a subagent_env
        and start is a model its cheaper_model is cheaper than, that variable is
        set to the cheaper model's short id too (subagent_model), so a subagent
        that names no model starts on it; the operator's own environment never
        passes one on (acp.KEEP)."""
        node_from = getattr(self.owner, "node_from", None)
        downloads = getattr(self.owner, "downloads", None)     # the older copy stands in for one being downloaded
        try:
            argv, env, where = agents.launch_from(self.agent, table, environ=self.owner.environ,
                                                  folder=self.owner.folder, node_from=node_from,
                                                  server=getattr(self.owner, "door", None) is not None,
                                                  older=isinstance(downloads, agents.Downloads)
                                                  and self.agent in downloads.standing())
        except agents.AgentUnavailable as refused:
            raise Refusal(str(refused), refused.kind, programs=refused.programs)
        self.program_folder = str(where) if where is not None else None
        # the program is the Node, then the adapter's entry: the Node's folder is <folder>/bin/node's
        self.node_folder = str(Path(argv[0]).parent.parent) if node_from is not None and argv else None
        self.launched = True
        entry = table.get(self.agent) or {}
        name = entry.get("start_env")
        started = {name: start} if name and start else {}
        self._started_on = start if started else None
        # a subagent that names no model starts on the cheaper model when the program is started on a model the
        # cheaper one is cheaper than (cheaper_for); the first message says so (cheaper_line)
        helper = entry.get("subagent_env")
        row = cheaper_for(entry, agent_names.agent_class(start)) if helper and start else None
        self.subagent_model = _call(row) if row is not None else None
        if self.subagent_model:
            started[helper] = self.subagent_model
        return argv, {**env, **started, MARK_ENV: "1", **lane_env(self.owner, self.lane),
                      **coauthor.environment(self.owner.folder, self.owner.coauthor)}

    # -- the lane
    def _take_up_again(self):
        """The cards a restart cut off, and the workers it cut off. The card the
        lane still holds is handed to the agent again, with the workers the
        agent started for it in the same hand-over (or, after a crash, in the
        message that says what happened). For every other card the agent had
        answered itself and held its turn open on for a worker, and for each
        card workers in the background were started for (the record's
        cut_off_workers), it is told in a message with no card attached, its
        turn tied to the card, which names each worker with its ID and says how
        to carry it on (cards.workers_cut_off_text), and, for a card with a turn
        of its own open, to finish what it was doing for the card there itself;
        a worker it continues in that turn is the card's. Workers an earlier
        conversation started, which this one cannot reach (the record marks
        them gone: it could not be picked up again), are told of as of work
        whose brief it does not have, in a message of their own, with the
        card's title. The record keeps each card's workers as cut off until the
        turn that tells of them ends.
        Tries until the board answers or the agent is stopped."""
        fails = 0
        titles = {}
        while not self.stopping.is_set():
            try:
                claim, told = cards.cut_off_cards(self.api, self.lane, self._cut_off, titles)
                break
            except cards.BoardError as problem:
                if self.stopping.is_set():
                    return
                if fails == 0:
                    self.owner.note("could not read interrupted cards from the board (lane %s, cards %s): %s; trying again"
                                    % (self.lane, ", ".join(self._cut_off), problem))
                self.stopping.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
                fails += 1
        else:
            return
        # a card the board no longer shows takes no worker back: it falls to the card of the turn it is carried on in
        with self._bind_lock:
            for task in [t for t in self._tied_back
                         if self._task_cards.get(t) not in titles and not cards.is_ticket(self._task_cards.get(t))]:
                self._task_cards.pop(task, None)
            self._tied_back = set()
        by_card, gone = {}, {}
        for one in self._cut_off_workers:
            (gone if one.get("gone") else by_card).setdefault(one["card"], []).append(one)
        self._cut_off, self._cut_off_workers = [], []
        crash, self._crash = self._crash, None
        cause = self._cause
        # the hand-over below marks its own turn, and so does each message telling of a worker
        self.owner.record.update(self.lane, working=[], crash=None)
        if claim is None and not told and not by_card and not gone:
            self.owner.note("did not re-send interrupted cards (lane %s): already answered or left to the board" % self.lane)
        if claim is not None and crash is not None and claim.get("box") == crash.get("card"):
            # after a crash: what happened, and the workers that stopped with it
            self.owner.note("handed the card the agent's program stopped on straight back to it (lane %s)" % self.lane)
            self._hand_over(claim, cards.crash_text(claim, crash.get("reason") or "", crash.get("subagents") or (),
                                                    self.agent, crash.get("cause") or self._cause,
                                                    handoff=self._cut_off_handoff(crash.get("subagents") or (),
                                                                                  claim["box"])))
        elif claim is not None:
            held = by_card.pop(claim["box"], [])
            text = cards.again_text(claim)
            if held:
                text += "\n\n" + cards.workers_paragraph(held, self.agent, cause,
                                                          handoff=self._cut_off_handoff(held, claim["box"]))
            with self._handed_lock:
                self._carried[claim["box"]] = held
            self._hand_over(claim, text)
        for card in told + [c for c in by_card if c not in told]:
            self._tell_workers_cut_off(card, by_card.get(card, []), titles.get(card), False, card in told, cause)
        for card, workers in gone.items():
            self._tell_workers_cut_off(card, workers, titles.get(card), True, cause=cause)

    def _cut_off_handoff(self, workers, card=None):
        """(notes, day, minutes) for the messages that tell the agent of workers a quit cut off
        (cards.workers_cut_off_text, workers_paragraph, crash_text), when this conversation's handoff was winding, so
        they were being brought to a close for it (the record's handoff says winding), else None. notes is (name,
        card, note file, whether it is written) for each of workers (the record's cut-off workers: name, card, id,
        ...): the note the handoff named for it (by its ID, else its name), or, for a worker with none (it started
        after the others were told), a new one, which the record keeps. The agent is told of the handoff and the
        notes, and judges as it did when it was first told (cards.CUT_OFF_HANDOFF): it carries on a worker it let
        run on, expecting it to finish within minutes (HANDOFF_FINISH), and leaves every other one stopped, writing
        each missing note; the handoff goes on. The workers count as told now, so the message to stop is not sent
        again for HANDOFF_FINISH; one carried on is a later run of the same worker (_note_for), and one started
        afresh has no note and is told at once (_wind_down). card: the card of a worker that names none."""
        if not workers or self.handoffs is None:
            return None
        found, at = [], int(now())
        with self._handoff_lock:
            marks = self._own().get("handoff")
            if not (isinstance(marks, dict) and marks.get("stage") == "winding"):
                return None
            notes = _notes(marks)
            taken = [one["path"] for one in notes]
            for one in workers:
                name = one.get("name") if isinstance(one, dict) else str(one)
                ident = one.get("id") if isinstance(one, dict) else None
                mine = _shown_card(one.get("card") if isinstance(one, dict) and one.get("card") else card)
                note = (next((n for n in notes if n.get("id") == ident), None) if ident else None) \
                    or next((n for n in notes if n.get("name") == name and n.get("card") == mine), None) \
                    or next((n for n in notes if n.get("name") == name), None)
                if note is None:
                    path = _note_path(self.handoffs, self.lane, now(), taken)
                    if path is None:
                        continue
                    taken.append(path)
                    note = {"key": "cut off %s" % (ident or name), "card": mine, "name": name, "path": path,
                            "id": ident}
                    notes.append(note)
                elif ident and not note.get("id"):
                    note["id"] = ident      # a note an earlier operator named: the run carried on is known by it
                note["told"], note["late"] = at, False
                found.append((note.get("name") or "a worker", note.get("card"), note["path"],
                              os.path.isfile(note["path"])))
            if not found:
                return None
            self._record_own(handoff={**marks, "notes": notes, "wound": at, "late": False})
        return found, _day(now()), HANDOFF_FINISH // 60

    def _tell_workers_cut_off(self, card, workers, title, gone, held_open=False, cause=None):
        """Tell the agent, with no card attached, that Facilitator quit while
        workers it started for this card were running (cards.workers_cut_off_text;
        workers is none for a card the agent answered itself and held its turn
        open on for a worker). With cause cards.NETWORK_CUT it is a network drop
        that stopped them while the agent itself lived on (_tell_dropped). held_open: a turn of its own on the card was
        open (cards.cut_off_cards' told), and it is told to finish what it was
        doing for the card there itself too. The lane holds no claim on the
        card (the agent's
        own reply let it go), so the operator posts nothing for this turn: the
        agent carries the workers on, or starts new ones, itself. The turn is
        open in the record until it ends, so a second restart tells the agent
        again; it is tied to the card, so a worker it continues or starts there
        is the card's. A conversation that is not told what it is yet gets that
        on top of the first message, as on its first card."""
        text = cards.workers_cut_off_text(card, workers, self.agent, title, gone, held_open, cause,
                                          handoff=None if gone else self._cut_off_handoff(workers, card))
        intro = self._intro
        lead, told_names = self._lead(intro) if intro else (None, None)
        moved = self._take_move()       # the first message of a conversation picked up in another folder says so
        if moved:
            lead = (lead + "\n\n" + moved) if lead else moved
        hand = _Hand({"box": card}, None, lead + "\n\n" + text if lead else text)
        hand.workers = workers
        with self._handed_lock:
            self._open_hands.add(hand)
        self._work_event("turn", "started", card)
        self.owner.record.start_turn(self.lane, card)
        self._live()
        try:
            turn = self._prompt(hand, hand.text)
        except acp.AcpError as problem:
            self._finished(hand)
            self._fail(str(problem))
            return
        self._moved_told(moved)
        if intro:
            self._intro = None
            self._record_own(introduced=True, told=told_names)
        thread = threading.Thread(target=self._finish_told, args=(hand, turn), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _wake_up(self):
        """The first message of a conversation the operator started right after
        a handoff (Lanes._wake_lane), with no card attached (cards.woken_text): it
        says so and lists the notes the workers stopped for the handoff left,
        so they carry on now. It goes on top of what the agent is and the
        handoff doc, as a first card's message would. Nothing of its turn is
        posted: no card holds it, and a worker the agent starts from a note,
        with the note's file name in its brief, is tied to the note's card
        (_note_card), unless a /worker-card call named another first; Codex
        is asked to make that call first (cards.WOKEN_CALL)."""
        left, self._woken = self._woken, None
        text = cards.woken_text(left, self.agent)
        intro = self._intro
        lead, told_names = self._lead(intro) if intro else (None, None)
        moved = self._take_move()
        if moved:
            lead = (lead + "\n\n" + moved) if lead else moved
        hand = _Hand({"box": None}, None, lead + "\n\n" + text if lead else text)
        hand.recorded = False       # no card's turn is open in the record
        hand.note_cards = list(dict.fromkeys(card for _, card, _ in left if isinstance(card, str) and card))
        hand.wake = True            # once it is answered, a worker it started that no card was named for is told of
        hand.kind = "wake"
        self._wake_left = tuple(left)
        with self._handed_lock:
            self._open_hands.add(hand)
        self._count_open(hand)      # its turn is no card's: a replacement of the operator waits for it as for a card's
        try:
            turn = self._prompt(hand, hand.text)
        except acp.AcpError as problem:
            self._finished(hand)
            self._fail(str(problem))
            return
        self._moved_told(moved)
        if intro:
            self._intro = None
            self._record_own(introduced=True, told=told_names)
        self.owner.note("started the conversation of lane %s right after its handoff, with a message that has no "
                        "card (%d note(s) of stopped workers)" % (self.lane, len(left)))
        thread = threading.Thread(target=self._finish_told, args=(hand, turn), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _check_ties(self, hand, turn=None):
        """The first message of a conversation woken after its handoff (_wake_up), or of one a card started from it (_finish),
        listed the notes of the workers stopped for the handoff, and was answered: a worker it started that is tied to
        no card (no /worker-card call, and a brief that names no note, or one the operator cannot read, Codex's, say)
        would have its result posted on no card and turn none green. Whenever a note's card has no worker tied to it,
        the agent is told of those notes, once, in a message with no card attached (cards.untied_text), with the
        workers it started that are tied to no card, if any, and ties each worker it judges is for one of them with
        /worker-card/move, or starts a fresh worker for each card still open, or leaves a note whose work is done or
        which the person stopped. Nothing is told when every note's card has a worker (a worker the agent started for
        no card, a build the doc promised, say, needs none). A turn Claude Code ended as it took the next message
        into its model turn (acp.Turn.folded_into) is answered in the turns that went on, so they end first: a worker
        it starts for a note there is counted, not a note's card it has not got to yet. The text sent, or None."""
        left, self._wake_left = self._wake_left, ()
        notes = [one for one in left if isinstance(one[1], str) and one[1]]
        if not notes or self.stopping.is_set():
            return None
        if not self._wait_turns(getattr(turn, "folded_into", None) or ()):
            return None
        self._reconcile()
        with self._ask_lock:
            running = list(self._workers.items())
        loose, tied = [], set()
        for key, one in running:
            card = _shown_card(self._card_for(key, one.get("id"), one["tag"], wait=True))
            if card is None:        # a worker tied to a headless ticket counts as tied to no card
                if one["tag"] is hand:
                    loose.append((one.get("name"), one.get("path") or one.get("id")))
            else:
                tied.add(card)
                tied |= self._also_cards(key, one)
        waiting = [one for one in notes if one[1] not in tied]
        loose = [one for one in loose if one[1]]
        if not waiting or self.stopping.is_set():
            return None
        text = cards.untied_text(loose, waiting, self.agent)
        told = _Hand({"box": None}, None, text)
        told.recorded = False
        told.kind = "ties"
        with self._handed_lock:
            self._open_hands.add(told)
        self._count_open(told)
        try:
            turn = self._prompt(told, told.text)
        except acp.AcpError as problem:
            self._finished(told)
            self._fail(str(problem))
            return None
        if loose:
            self.owner.note("told an agent that %d worker(s) it started right after its handoff are tied to no card, "
                            "while %d note(s) have no worker (lane %s)" % (len(loose), len(waiting), self.lane))
        else:
            self.owner.note("told an agent that %d note(s) of the workers stopped for its handoff have no worker "
                            "tied to their cards (lane %s)" % (len(waiting), self.lane))
        thread = threading.Thread(target=self._finish_told, args=(told, turn), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]
        return text

    def _let_go(self, hand):
        """The turn that told the agent of cut-off workers ended: the record
        lets go of them (cut_off_workers), unless the operator is ending, which
        leaves them to be told again (_finish_told, _finish)."""
        if not hand.workers or self.stopping.is_set():
            return
        self._cut_off_let_go(hand.workers)

    def _cut_off_let_go(self, workers):
        """The record lets go of workers (record workers: card, name, ID) in its cut_off_workers."""
        with self._cut_off_lock:
            told = {_worker_id(one) for one in workers}
            kept = [one for one in self._own().get("cut_off_workers") or []
                    if not (isinstance(one, dict) and isinstance(one.get("card"), str) and isinstance(one.get("name"), str)
                            and _worker_id(one) in told)]
            self._record_own(cut_off_workers=kept)

    def _tell_filed(self, card, section):
        """Tell the agent, with no card attached (cards.filed_after_text), that what
        it wrote for the card was posted on a card in the section (done, docked or
        deferred) where the person put it while the agent worked, so it decides
        whether that needs the person and brings the card back to Doing when it
        does. Nothing is posted for this turn, as for workers a quit cut off
        (_tell_workers_cut_off). Unlike that one, its turn is not recorded: it holds
        nothing a restart should tell the agent of, and an operator update need
        not wait for it, since the card's answer is posted already."""
        text = cards.filed_after_text(card, section)
        if not text or self.stopping.is_set():
            return
        hand = _Hand({"box": card}, None, text)
        hand.recorded = False
        with self._handed_lock:
            self._open_hands.add(hand)
        self._work_event("turn", "started", card)
        try:
            turn = self._prompt(hand, hand.text)
        except acp.AcpError as problem:
            self._finished(hand)
            self._fail(str(problem))
            return
        self.owner.note("told an agent a card it answered stands in %s, where the person put it (lane %s)"
                        % (section, self.lane))
        thread = threading.Thread(target=self._finish_told, args=(hand, turn), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _finish_told(self, hand, turn):
        """The turn of a message with no card attached ended: the answer to one
        telling of work that ended after its turn (hand.result) is posted on
        the card (_post_result), and then the lines for the steps auto mode
        blocked in it."""
        try:
            turn = self._wait_turn(hand, turn)
            while turn.stop_reason == "cancelled" and hand.take_resend():
                turn = self._wait_turn(hand, self._prompt(hand, hand.text))
            turn = self._unfold(hand, turn)
            if not self.stopping.is_set():
                if hand.result is not None:
                    self._post_result(hand.card, turn.last_message(), hand.result.ref,
                                      self._take_results([hand.result]))
                steps = cards.steps_of(hand.turns)
                if steps and hand.card:
                    self._post_steps(hand.card, steps)
                elif steps and hand.note_cards:
                    # the message that wakes a conversation after its handoff has no card: its blocked steps go under
                    # the cards of the workers it lists, so the person sees that a restart did not go through
                    for card in hand.note_cards:
                        self._post_steps(card, steps)
                    self.owner.note("auto mode blocked %d step(s) in the message that wakes the conversation of lane "
                                    "%s; they are shown under the card(s) of the stopped workers"
                                    % (len(steps), self.lane))
                elif steps:
                    self.owner.note("auto mode blocked %d step(s) in a message with no card (lane %s); nothing was "
                                    "posted for them" % (len(steps), self.lane))
                # the cards of the handoff's notes are paused until the new conversation's first turn ends: the wake
                # turn when no ties message follows it, else that message's, or the first message that moves the record
                over = hand.kind == "ties"
                if turn.stop_reason == "end_turn":
                    moved = self._answered()        # a conversation started from a handoff: the record moves to it
                    if hand.wake:
                        over = self._check_ties(hand, turn) is None
                    elif moved:
                        over = True
                elif hand.wake and turn.stop_reason != "cancelled":
                    # the first message of a conversation started with no card ended with no error and no end_turn: the
                    # record would never move to it and nothing would carry on, so it fails as an error does, and the
                    # poll starts it again (Lanes.carry_handoffs). Not a turn the operator stopped itself (cancelled):
                    # the person's words on its request for an OK did, and come next as a card, which moves the record;
                    # failing it would end the workers it started
                    self._fail("its first message after the handoff ended with %s, not end_turn"
                               % _short(turn.stop_reason or "no stop reason"))
                    return
                if over:
                    self._pause_over()
        except acp.AcpError as problem:
            if not self.stopping.is_set():
                self._fail(str(problem))
            return
        finally:
            if hand.result is not None:
                self._settle([hand.result], "dropped")
            self._finished(hand)
            if not self.stopping.is_set():
                self._let_go(hand)
                if hand.recorded:
                    self.owner.record.end_turn(self.lane, hand.card)
                if self._pause_stale:
                    self._pause_over()      # brought back with cards paused: this turn is the next that ended

    def _unfold(self, hand, turn):
        """A message about work that ended for a card (hand.result) whose turn
        ended as the next message was taken into it (acp.Turn.folded_into):
        once the turns that went on ended, nothing more when the agent answered
        the card itself in them (_answered_since), else the message again, in a
        turn of its own (_alone), at most cards.MORE_ROUNDS times. The last
        turn, whose answer is posted by _post_result's rules."""
        base, rounds = hand.text, 0
        while hand.result is not None and getattr(turn, "folded_into", None) and rounds < cards.MORE_ROUNDS:
            if not self._wait_turns(turn.folded_into) or self._answered_since(hand.card, hand.result.ref):
                break
            rounds += 1
            self.owner.note("an agent's turn on a message about work for a card ended as the next message was taken "
                            "into it, and the card got no answer, so the message was sent again on its own (lane %s)"
                            % self.lane)
            turn = self._alone(hand, cards.folded_text(base, hand.card))
        return turn

    def _answered_since(self, card, ref):
        """Whether the card has had a reply since ref, its last reply as read
        for a result, other than the operator's own posts (_own_ref), or is
        gone. False when the board cannot be reached."""
        try:
            last = cards.last_reply(self.api, card)
        except cards.BoardError:
            return False
        return last is None or (ref is not None and last != self._own_ref(card, ref))

    def _listen(self):
        """Listen for the lane's cards until the agent is stopped, each listen
        call naming the receipt of the claim whose turn is open, so the board
        keeps it (see the top of this file)."""
        fails = 0
        if self._woken is not None:
            self._wake_up()     # before any card, on this thread, so a card that comes meanwhile waits for it
        if self._cut_off or self._cut_off_workers:
            self._take_up_again()
        if self._back_cards:
            self._back_cards = False
            if self._handoff_step() == "due":
                # brought back with a doc still to be written: the cards that waited for the lane meanwhile are
                # answered first, each as any card is, and the doc is asked at the first moment after them
                self._catch_up = self._waiting_cards()
        while not self.stopping.is_set():
            if not self._follow():
                return      # it ended: the agent model setting asks for the other agent
            # a due handoff whose safe moment may have come (_listen_wait): the agent's turn has ended and
            # nothing of it runs, so no listen call is opened, which would hand this conversation a waiting
            # card; the cards stay on the board for the new conversation (_moment). While the turn whose end
            # is that moment runs, holding its card's claim, the listen calls hand over no card (take)
            wait, near, take = self._listen_wait()
            if near:
                if not self._moment():
                    return      # it ended: its handoff went ahead
                continue
            with self._handed_lock:
                keep = self._kept[1] if self._kept is not None else None
            try:
                claim = cards.take_card(self.api, self.lane, self.name, wait, keep=keep, take=take)
                fails = 0
            except cards.Cut:
                # cut for the agent model setting (nudge), taken before the next call, or as the conversation
                # became due (_judge), whose next call hands over no card
                continue
            except cards.BoardError as problem:
                if self.stopping.is_set():
                    return
                if fails == 0:
                    self.owner.note("an agent could not listen to the board (%s); trying again" % problem)
                self.stopping.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
                fails += 1
                continue
            if self._catch_up:
                # the cards that waited when a doc try rolled back, or when the agent was brought back, taken
                # before the next try (_listen_wait): one fewer for each card taken, and none once a call with no
                # claim held finds nothing waiting
                if claim is not None:
                    self._catch_up -= 1
                    self._looked = False        # its turn runs: the next moment may come at its end
                elif keep is None:
                    self._catch_up = 0
            if claim is not None and not self._claim_taken(claim):
                return      # the agent is going off: the card was let go
            try:
                self._after_take(claim)
            finally:
                self._claiming = False

    # -- the agent model setting
    def _due(self):
        """Whether the agent model setting the board sent last is not the one
        the session was set up by."""
        setting = self.owner.setting
        return setting is not None and self._follows is not None and setting != self._follows

    def nudge(self):
        """The setting changed, or a turn ended: when it is due and no turn is
        open, the listen call open now is cut, and the loop takes the setting
        (_follow) before it listens again."""
        client = self.client
        if self._listening and not self.stopping.is_set() and self._due() and client is not None \
                and not client.turns_open():
            self.api.cut(cards.WAIT_ROUTE)

    def _follow(self):
        """At the top of each listen call: the agent model setting, when it
        changed since the session was set up, once no turn is open and no
        request for the person's OK waits (else at a later call). A setting
        for this agent switches the session's model in place (_switch), unless
        the agent lists the model only in a session opened naming it
        (_unlisted); that one ends this agent once nothing of it runs, so the
        lane's next card picks its conversation up naming the model
        (Lanes.moved_off). One for the other agent has this conversation write
        the handoff doc the other agent starts from, once nothing of it runs
        (Lanes.switch_off). False when the agent ended (it failed, or was ended
        for the setting)."""
        if not self._due():
            return True
        client = self.client
        if client is None or client.turns_open() or client.asking():
            return True
        with self._ask_lock:
            if self._asking is not None or self._requests:
                return True
        setting = self.owner.setting
        agent, pick = self.owner.wanted(setting)
        mine = agent is None or agent == self.agent
        if mine and not self._unlisted(pick):
            return self._switch(setting, pick)
        if not self._nothing_running():
            return True
        if mine:
            ended = self.owner.moved_off(self, pick[2])
        else:
            # the other agent: this conversation writes the handoff doc it starts from first (Lanes.switch_off)
            ended = self.owner.switch_off(self, agent)
        return not ended

    def _switch(self, setting, pick):
        """Switch the session to the model the setting asks for (pick, or the
        entry's default for Default), then the mode and the effort again, as a
        set-up does, and record it, with the agent's name now carrying the new
        model's class, which the next listen call names. False when the agent
        failed on it."""
        entry = self.table.get(self.agent) or {}
        before = self._own()
        try:
            model, effort, mode = self._set_up(entry, "", self._effort(entry, setting, pick), before.get("mode"), pick)
        except acp.AcpError as problem:
            self._fail("switching the model failed: %s" % problem)
            return False
        self._took(setting, model, effort, mode)
        return True

    def _setting_due(self):
        """(setting, pick) when the agent model setting the board sent last is
        not the one the session was set up by and asks for this agent (a pick
        of its own, or Default with it), so the session is to be set up by it;
        else None."""
        if not self._due():
            return None
        setting = self.owner.setting
        agent, pick = self.owner.wanted(setting)
        return (setting, pick) if agent is None or agent == self.agent else None

    def _took(self, setting, model, effort, mode):
        """The session was set up by the agent model setting: recorded, with the
        agent's code name now carrying the new model and effort and keeping its
        date (claude-opus-5-5-xhigh-irm-19-1 is claude-fable-5-2-xhigh-irm-19-1,
        and claude-opus-5-5-high-irm-19-2 when only the effort changed), a name
        the project has not had, which the next listen call names and the next
        card tells the agent of (_lead). A name that is not a code name is left
        to _name_old."""
        self._follows = setting
        self.model = model
        renamed = agent_names.renamed(self.name, self.full_model, effort,
                                      _taken(self.owner.record.get(self.lane), self._own()))
        if renamed is not None and renamed != self.name:
            self.name = renamed
            self._give()
        self._record_own(name=self.name, model=model, model_id=self.model_id, effort=effort, mode=mode,
                         follows=setting)
        self.owner.note("switched an agent to %s, as the agent model setting asks (lane %s, as %s)"
                        % (model, self.lane, self.name))

    def _give(self):
        """The name now given, added to the names the project's record lists
        (names), which a name is never given twice from. It is the project's,
        so it is written to the lane's record even while this conversation's
        own fields are kept back for a handoff."""
        record = self.owner.record
        record.update(self.lane, names=_names_with(record.get(self.lane), self.name))

    def _name_old(self, entry):
        """A conversation picked up again whose name is not a code name, one an
        earlier operator wrote (lane, class and a UTC time): it is given its
        code name now, from the class the set-up found and the day it started
        (the record's started, else the moment of this pick-up), a name the
        project has not had. Its cards keep the label they stored."""
        if agent_names.is_code_name(self.name):
            return
        started = entry.get("started")
        at = started if _whole(started) and started > 0 else int(now())
        old = self.name
        self.name = agent_names.code_name(self.full_model, self.effort_set, local_time(at),
                                          _taken(self.owner.record.get(self.lane), self._own()))
        self._give()
        self._record_own(name=self.name)
        self.owner.note("gave the agent of lane %s, which had the name %s, the code name %s"
                        % (self.lane, old, self.name))

    def _claim_taken(self, claim):
        """A card was taken. False, with the claim let go for the board to hand
        out again, when the agent is going off; else the card is marked as being
        handed over, which keeps the agent from going off before it is."""
        with self._handed_lock:
            going = self._off_now
            self._claiming = not going
        if going:
            api = board_of(self.owner, self.lane)
            try:
                cards.release(api, claim["box"], claim.get("ack"))
            except (cards.Refused, cards.BoardError):
                pass    # the board takes the claim back after its 15 minutes
        return not going

    def _after_take(self, claim):
        """What the listen does with a call's answer: the card, if any, to the
        agent."""
        if self.stopping.is_set():
            return
        if claim is None:
            return
        if not self._route(claim):
            self._hand_over(claim)

    def _prompt(self, hand, text):
        """Send text to the agent for a hand-over, its turn tied to it, and return the turn.
        A message for a card sent while turns on other cards are open opens with the lines
        naming the cards the agent's turn may hold (_bundled). Each message is numbered in the
        order sent (hand.sent). The files the text names are put on this computer first (_attach); the
        text sent is not kept."""
        text = self._attach(hand, text)
        if not getattr(hand, "passed", False):
            self._doc_aged()
        with self._sending:
            lead = self._bundled(hand)
            self._sent += 1
            hand.sent = self._sent
            turn = self.client.start_prompt(lead + "\n\n" + text if lead else text, tag=hand)
            hand.turns.append(turn)
        return turn

    def _shelf_of(self):
        """(the shelf that places this lane's files, None), or (None, why) when the lane's attachments folder
        cannot be made, which is tried again at the next message. The shelf is made once and kept, but made
        again when its folder is gone (removed by hand while the operator runs), so a placement never fails
        for a folder that is no longer there."""
        with self._shelf_lock:
            if self._shelf is not None and os.path.isdir(self._shelf.folder):
                return self._shelf, None
            self._shelf = None
            path, why = attachments.lane_folder(self.owner.folder, self.lane)
            if path is None:
                return None, why
            self._shelf = attachments.Shelf(path, self.owner.attachment_source(self.lane), note=self.owner.note,
                                            lane=self.lane)
            return self._shelf, None

    def _attach(self, hand, text):
        """text with each file the person attached (a line of /uploads/NAME words) replaced by a line giving
        the file's place on this computer, the file put there first (attachments.Shelf.render); a file that
        could not be put there is named with the reason. Nothing changes for a hand-over with no card or a
        text with no such address, which come back as they are.

        Done here, because every message for a card passes _prompt (the first, more words, a resend, a
        message after a network failure, a message after a crash), so none can miss it. On the thread that
        sends, so the lane's next cards wait for the downloads, as they wait for the turn itself; the
        total time is bounded (attachments.MESSAGE_TOTAL). The text is made new at each send:
        hand.text keeps the board's words."""
        card = getattr(hand, "card", None)
        if card is None or not isinstance(text, str) or attachments.ADDRESS not in text:
            return text
        until = time.monotonic() + attachments.MESSAGE_TOTAL
        shelf, why = self._shelf_of()
        if shelf is None:
            self.owner.note("the files of card %s were not put on this computer for lane %s: %s"
                            % (card, self.lane, why))
            return attachments.missing_all(text, why)
        return shelf.render(card, text, until)

    def _doc_aged(self):
        """A message goes to this conversation while its record's handoff says its doc is kept: fresh due, it ended
        for its doc once and was picked up again, since the new conversation could not start (Lanes._start_from),
        or written, it did not end for its doc since something of it ran first (Lanes._doc_ended). Whatever it does
        now, its doc cannot hold, so the handoff is due again at once and a new doc is written at its next safe
        moment, never the old one (Lanes.doc_aged). Not for a switch doc, which its own steps see to, nor for a
        conversation that is ending, nor for a message that only gives a card the claim of answers already passed on
        (_Hand.passed): the safe moment waits for those (_nothing_running), so with the doc kept they are the
        answers to the doc turn's own requests, which the doc holds."""
        aged = getattr(self.owner, "doc_aged", None)
        if aged is None or self.stopping.is_set():
            return
        marks = self._own().get("handoff")
        if isinstance(marks, dict) and marks.get("stage") in ("fresh due", "written") and not marks.get("switch"):
            aged(self.lane)

    @staticmethod
    def _answers(hand):
        """Whether what the agent writes last for hand is posted on its card: a
        card's hand-over, or a message about work that ended (hand.result)."""
        return isinstance(hand, _Hand) and (hand.mine is not None or hand.result is not None)

    def _bundled(self, hand):
        """The lines above a message for hand's card sent while another turn of
        the agent's is still open (cards.bundle_text), for an agent Claude Code
        runs (it takes background subagents), which can take them all into one
        model turn: every card, in the order sent, and that only the last is
        posted. Also when the open turn answers no card (a message of the
        operator's own, a handoff-like turn), or a cycle of the agent's own is
        open or due (a worker's end waits for its hand-back); else None."""
        client = self.client
        if client is None or not getattr(client, "background_subagents", False) or not self._answers(hand):
            return None
        others, loose = [], False
        for tag in client.open_tags():
            if tag is hand:
                continue
            if not self._answers(tag):
                loose = True        # a message of the operator's own, or a handoff-like turn: its later words are this card's
            elif tag.card != hand.card and tag.card not in others:
                others.append(tag.card)
        # Claude Code's own hand-back turn, open now or still to come for an end no cycle answered yet
        cycle_open = getattr(client, "cycle_open", None)
        cycle = bool(cycle_open()) if callable(cycle_open) else False
        if not cycle:
            with self._ask_lock:
                cycle = any(r.state == "pending" and r.run is not None for r in self._results)
        if not (others or loose or cycle):
            return None
        return cards.bundle_text(others, hand.card, loose=loose, cycle=cycle)

    def _wait_turn(self, hand, turn):
        """turn, once it ended (acp.Turn.wait). A turn that failed because the network dropped (acp.network_lost,
        an agent's own error) is not a failed agent: once the agent's own server answers again (reachable)
        (_network_back) the same message is sent again for hand, under the same claim, with what happened
        (cards.network_text), as often as the network drops. Any other error, and a drop that was over by the
        first look, is raised as it is, for the ordinary failure path."""
        while True:
            try:
                return turn.wait()
            except acp.AcpError as problem:
                if self.stopping.is_set() or not self._network_dropped(problem) or not self._network_back():
                    raise
                self.owner.note("an agent's turn on %s was cut off by a network drop and the connection is back, "
                                "so it was sent again (lane %s)" % (hand.card, self.lane))
                turn = self._prompt(hand, cards.network_text(hand.text))

    def _plan_used_up(self, error):
        return acp.plan_used_up((self.table.get(self.agent) or {}).get("limit_error"), error)

    def _network_dropped(self, error):
        """Whether error says a turn failed because the network dropped, in this agent's own words."""
        kind = (self.table.get(self.agent) or {}).get("limit_error")
        return acp.network_lost(kind, error)

    def _network_back(self, waiting="an agent's turn waits for it"):
        """After a turn failed on a dropped network: False when a first try at the agent's own servers (reachable:
        a connection, then an answer to a TLS opening; agents.own_servers: its entry's, or those its own settings
        name) works at once, or when they cannot be known, so the failure is an ordinary one; else waits, on
        BACKOFF's steps and with no end but the operator's own, until a try works and returns True; False when
        the operator ends first. Workers a drop killed wait here too before the agent is told of them
        (_tell_dropped). waiting: what waits, for the log line."""
        servers = agents.own_servers(self.table.get(self.agent) or {}, getattr(self.owner, "environ", None),
                                     self.folder)
        if not servers or any(reachable(one) for one in servers):
            return False
        self.owner.note("the network to the agent's server is down, so %s (lane %s)" % (waiting, self.lane))
        step = 0
        while not self.stopping.wait(BACKOFF[min(step, len(BACKOFF) - 1)]):
            if any(reachable(one) for one in servers):
                return True
            step += 1
        return False

    def _alone(self, hand, text):
        """Send text for hand in a turn of its own, the card's or the message's
        again: once no turn of the agent's is open and no cycle of its own
        runs, one such message at a time, and after each message sent before
        hand's that is to come back too (_folded_before), so the cards come back
        in the order they were first sent. The turn, once it ended."""
        while not self.stopping.is_set() and self._folded_before(hand):
            self.stopping.wait(0.2)
        with self._solo:
            while not self.stopping.is_set():
                client = self.client
                if client is not None and not client.turns_open() and not client.cycle_open():
                    break
                self.stopping.wait(0.2)
            if self.stopping.is_set():
                raise acp.AcpError("the operator is ending")
            return self._wait_turn(hand, self._prompt(hand, text))

    def _folded_before(self, hand):
        """Whether a message sent before hand's last one, a card's or one about
        work that ended, is still open with its last turn folded (acp.Turn.
        folded_into): it is not yet answered, nor sent again, so it goes first.
        One that waits for the claim of an answer read off the board's state
        (bound) does not count: that claim may wait on the lane's claim this
        hand holds. Holds no lock that _alone takes."""
        with self._handed_lock:
            earlier = [h for h in self._open_hands if h is not hand and self._answers(h) and h.sent < hand.sent
                       and h.bound.is_set()]
        return any(h.turns and h.turns[-1].done.is_set() and getattr(h.turns[-1], "folded_into", None)
                   for h in earlier)

    def _wait_turns(self, turns):
        """Wait for each of turns to end. False when the agent was stopped first."""
        for turn in turns:
            while not turn.done.wait(1):
                if self.stopping.is_set():
                    return False
        return True

    def _hand_over(self, claim, text=None, passed=False):
        """Send the card to the agent now, whatever the agent is still doing, and
        have a thread of its own wait for the turn's end and post the answer.
        The card is marked as handed over anew before the prompt goes, so an
        earlier turn on the same card that this prompt ends posts nothing. The
        listen calls name this claim's receipt until its turn is finished, so
        the board keeps the claim through it. text is what to send when it is
        not the card as it was claimed. A result for the card that was not
        posted, or now will not be, since these words came first, is said
        under the card's first line (_take_held). passed: the claim only
        holds answers already passed on to the agent (_route)."""
        card = claim["box"]
        text = text if text is not None else cards.prompt_text(claim)
        if self._take_held(card):
            text = cards.result_held_text(text)
        intro = self._intro
        lead, told = self._lead(intro)
        moved = self._take_move()
        if moved:
            lead = (lead + "\n\n" + moved) if lead else moved
        if lead:
            text = lead + "\n\n" + text
        with self._handed_lock:
            self._handed_one = True     # a due handoff's moment is looked for from this turn's end on (_listen_wait)
            self._handings += 1
            mine = self._handed[card] = self._handings
            if claim.get("ack"):
                self._kept = (mine, claim["ack"])
            hand = _Hand(claim, mine, text)
            hand.passed = passed
            hand.workers = self._carried.pop(card, [])      # the cut-off workers this hand-over tells of
            self._open_hands.add(hand)
        self._work_event("turn", "started", card)
        self._last_card = card
        self.owner.record.add_card(self.lane, card)
        self.owner.record.start_turn(self.lane, card)
        try:
            first = self._prompt(hand, text)
        except acp.AcpError as problem:
            self._fail(str(problem), hand, crash=isinstance(problem, acp.AcpClosed))
            self._finished(hand)
            return
        self._moved_told(moved)
        if intro:
            self._intro = None
            self._record_own(introduced=True, told=told)
        elif told is not None:
            self._record_own(told=told)
        thread = threading.Thread(target=self._finish, args=(hand, first), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _lead(self, intro):
        """(the lines to put above the next card, what to record as told): what
        the agent is, with its code name, when intro says it is not told yet
        (intro_text, then the handoff's line and text, then the project's lessons
        file, when the agent was given the handoffs folder); else, from the record's
        told ({name, day}), the code names given in a line, a rename, or a new
        day's date code, each only once (TOLD_NAMES, TOLD_RENAMED, TOLD_DAY), and
        the line about its harness's cheaper model (cheaper_line), when it is not
        the one it was last told (TOLD_CHEAPER; after TOLD_RENAMED it follows
        alone, and TOLD_NAMES carries it). (None, None) when it was told it all."""
        name, day = self.name, agent_names.date_code(local_time(now()))
        entry = self.table.get(self.agent) or {}
        cheaper = cheaper_line(entry, self.word, own_call(self.full_model, self.word), self.subagent_model)
        example = example_worker(entry, self.word, self.full_model)
        told = {"name": name, "day": day, "cheaper": cheaper}
        if intro:
            previous, was = intro
            text = intro_text(self.project, self.lane, name, day, cheaper, example)
            if previous is not None:
                text += "\n\n" + previous_line(was) + "\n\n" + previous.strip()
            if self.handoffs is not None:
                text += "\n\n" + cards.lessons_standing(*_lessons_file(self.handoffs))
            return text, told
        known = self._own().get("told")
        if not (isinstance(known, dict) and isinstance(known.get("name"), str) and isinstance(known.get("day"), str)):
            return TOLD_NAMES.format(**name_words(name, day, example)) + "\n" + cheaper, told
        lines = []
        if known["name"] != name:
            lines.append(TOLD_RENAMED.format(**name_words(name, day, example), model=self.model))
        if known["day"] != day:
            lines.append(TOLD_DAY.format(**name_words(name, day, example)))
        text = " ".join(lines)
        if known.get("cheaper") != cheaper:
            if known["name"] != name:
                text += "\n" + cheaper                 # TOLD_RENAMED says the conversation's model changed
            else:
                text += ("\n" if text else "") + TOLD_CHEAPER + cheaper
        return (text, told) if text else (None, None)

    def _take_move(self):
        """The line telling the agent its project's folder was renamed, once: it
        names the folder the agent was last told of and the one it runs in now
        (cards.moved_text); None when there is nothing to tell. The record's
        moved_from stays until the message carrying it was sent, so a message
        that failed, or an operator that ended first, leaves it to the next one."""
        with self._handed_lock:
            was, self._moved_from = self._moved_from, None
        return cards.moved_text(was, self.folder) if was else None

    def _moved_told(self, line):
        """The message carrying line was sent: it is not told again."""
        if line:
            self.owner.record.update(self.lane, moved_from=None)

    def _finished(self, hand):
        with self._typed_lock:
            if self._typed is hand:
                self._typed = None      # its words are over: a call still waiting for them is dropped
        with self._handed_lock:
            hand.finished = True
            self._open_hands.discard(hand)
            if self._kept is not None and hand.mine is not None and self._kept[0] == hand.mine:
                self._kept = None
        if hand.counted:
            hand.counted = False
            self.owner.record.end_no_card_turn(self.lane)
        self._work_event("turn", "ended", hand.card)
        self._live()
        self._let_go_if_quiet()

    def _count_open(self, hand):
        """The turn of a message with no card attached, which no card's working list holds, is open in the record
        until _finished: the agent counts as in the middle of a turn (mid_turn), so a newer operator waits to replace
        this one, which would end the conversation (an agent with nothing open is not brought back, _reload) and lose
        the message. Not for a message that only tells (_tell_filed), whose card's answer is posted already."""
        hand.counted = True
        self.owner.record.start_no_card_turn(self.lane)

    def _finish(self, hand, first):
        card, mine = hand.card, hand.mine
        turns = []

        def settle(turn):
            """A turn of this hand-over once it has ended. One the agent cancelled while
            it was queued behind a turn whose request the person answered with words is
            asked again; one whose request was answered off the board's state waits for
            the claim of that answer, which its reply is posted on."""
            turns.append(turn)
            if turn.stop_reason == "cancelled" and hand.take_resend():
                return settle(self._wait_turn(hand, self._prompt(hand, hand.text)))
            # it ended as the next message was taken into its model turn: the agent may answer the card itself in
            # the turns that went on, so they end before the card is checked (cards.finish_card)
            if not self._wait_turns(getattr(turn, "folded_into", None) or ()):
                raise acp.AcpError("the operator is ending")
            while not hand.bound.wait(1):
                if self.stopping.is_set():
                    raise acp.AcpError("the operator is ending")
            # work this turn started is on the board's list of cards with work running before its reply is posted,
            # so the reply lands under the green and the person is handed the card when the work ends
            self._live_flush()
            # and the sender looks at the lane the moment the turn is over, so a server's count of the time its agent
            # works on the card stops there and not at the next round
            self._live()
            return turn

        def ask(text):
            hand.text = text
            if turns and getattr(turns[-1], "folded_into", None):
                return settle(self._alone(hand, text))      # what follows a folded turn goes in a turn of its own
            return settle(self._wait_turn(hand, self._prompt(hand, text)))

        def newest():
            with self._handed_lock:
                return self._handed.get(card) == mine and not hand.superseded

        unreached = None
        try:
            try:
                done = cards.finish_card(self.api, self.lane, hand.claim, lambda: settle(self._wait_turn(hand, first)), ask, newest,
                                         self.notice, owed=lambda: hand.take(self._take_owed(card)),
                                         released=lambda: hand.asked)
            except acp.AcpError as problem:
                if not self.stopping.is_set():
                    # the program ending, or its pipe closing, is a crash; so is any other failure but a used-up
                    # plan (it is no use starting again), told to nobody (acp.AcpClosed says which was which)
                    self._fail(str(problem), hand, crash=not self._plan_used_up(problem),
                               quiet=not isinstance(problem, acp.AcpClosed))
                return
            except cards.BoardError as problem:
                unreached = problem
            finally:
                with self._handed_lock:
                    if self._handed.get(card) == mine:
                        del self._handed[card]
            if self.stopping.is_set():
                return
            self._card_went_through(card)
            if turns and turns[-1].stop_reason == "end_turn" and self._answered():
                # a conversation started from a handoff answered: the record moves to it, and the cards of the notes
                # it carried (its first card's message) that no worker was tied to are the person's now, unless it is
                # asked about them first (_check_ties), which keeps them paused until that turn ends
                if self._check_ties(hand, turns[-1]) is None:
                    self._pause_over()
            if unreached is not None:
                self.owner.note("an agent could not finish a card (%s); posting once the board answers" % unreached)
                self._post_later(hand.claim, mine, turns, hand.taken + cards.steps_of(turns))
            else:
                for _ in range(done["held"]):
                    self.owner.note("an agent's reply on %s was held back: new words came on the card, so they were "
                                    "sent to the agent instead" % card)
                for _ in range(done.get("folded", 0)):
                    self.owner.note("an agent's turn on %s ended as the next message was taken into it, and the card "
                                    "got no answer, so it was sent to the agent again on its own" % card)
                if done["why"] and done["reply"] is not None:
                    self.owner.note("an agent's turn gave no full reply (%s); what it gave was posted" % done["why"])
                elif done["released"]:
                    self.owner.note("nothing was posted for an agent's turn (%s); its claim on the card was let go"
                                    % done["why"])
                elif done["why"]:
                    self.owner.note("an agent's card was left unposted: %s" % done["why"])
                if done["unposted"] and done["again"]:
                    self._owe(card, done["unposted"])       # they go with the newer turn's reply
                elif done["unposted"]:
                    self._post_steps(card, done["unposted"])
                if done["reply"] is not None:
                    self._ask_again(hand)
                if done.get("filed"):
                    self._tell_filed(card, done["filed"])
        finally:
            # the turn is over once its answer is posted or given up on, a later post included: until
            # then the listen calls keep naming its claim and the record keeps it open, so an operator
            # of a later version waits for it. A turn cut off by the operator's own end, a later post
            # still waiting included, stays in the record: it is handed over again
            self._finished(hand)
            if not self.stopping.is_set():
                self._let_go(hand)
                self.owner.record.end_turn(self.lane, card)
                if self._pause_stale:
                    self._pause_over()      # brought back with cards paused: this turn is the next that ended
                self.nudge()        # a setting that waited for this turn is taken before the next card

    def _post_later(self, claim, mine, turns, steps=()):
        """The board could not be reached, or refused a post, while a card was
        finished: once it answers, and while the lane still holds the card
        under the same claim and it was not handed over again, what the last
        turn wrote, cut short or not, is posted with the steps auto mode
        blocked (alone when the board turns the reply with them down, and the
        steps then go under it), or those steps alone for a turn that wrote
        nothing (cards.finish_card). With nothing to
        post, or when the board turns what the turn wrote down again, nothing is
        posted and the claim is let go. The post and the release name the
        claim's receipt, so a reply that reached the board with its answer lost
        (which let the claim go) is not posted a second time, and no newer
        claim is let go, even when new words have since put the card back with
        the lane. Tries until then or until the agent is stopped."""
        card, receipt = claim["box"], claim.get("ack")
        texts = _answer_texts(turns[-1].last_message(), steps)
        stage, dropped, fails = secrets.token_hex(8), False, 0
        while not self.stopping.is_set():
            with self._handed_lock:
                if self._handed.get(card) not in (None, mine):
                    return          # handed over again: the newer turn answers it
            try:
                if texts:
                    if cards.let_go_answer(self.api, self.lane, card, texts[0], steps, stage, receipt):
                        self.owner.note("posted on a card once the board answered again")
                        if dropped:
                            self._post_steps(card, list(steps))     # the reply went without them: they go under it
                elif cards.release(self.api, card, receipt):
                    self.owner.note("let a card's claim go with nothing posted once the board answered again")
                return
            except cards.Refused as problem:
                if not texts:
                    self.owner.note("the board did not let a card's claim go (%s)" % problem)
                    return
                dropped = dropped or texts[0][1]
                texts.pop(0)
                continue
            except cards.BoardError:
                pass
            self.stopping.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
            fails += 1

    # -- requests for the person's OK
    def _permission(self, request):
        """The agent asks for the person's OK (on the client's thread for it): the
        explanation of a step to take is started at once (_explaining), and the
        request waits its turn to be asked on a card (_asker). One that comes in
        a handoff turn has no card's turn, so it is asked on the project's newest
        free Omni ticket and the turn waits for the answer; a worker's is asked
        on its card."""
        if cards.boxed(request):
            request.explaining = self._explaining(request)
        with self._ask_ready:
            self._requests.append(request)
            self._ask_ready.notify_all()

    def _explaining(self, request):
        """Start the explanation of the step a request asks for (explain.py), which runs on
        threads of its own: its Job, or None when this operator explains nothing (the
        Facilitator's own Claude Code is not here)."""
        start = getattr(self.owner, "explain_step", None)
        if start is None:
            return None
        try:
            return start(self.lane, request.step, self.folder)
        except Exception:
            return None

    def _explanation(self, request):
        """The explanation of a request's step, waited for up to EXPLAIN_WAIT seconds, or
        None: it failed, it is late (the request is then posted without it, and the log says
        so), or the request ended, or the agent is stopped, first (the caller posts nothing
        then)."""
        job = request.explaining
        if job is None:
            return None
        deadline = time.monotonic() + EXPLAIN_WAIT
        while not (request.done.is_set() or self.stopping.is_set() or job.finished()):
            left = deadline - time.monotonic()
            if left <= 0:
                self.owner.note("a request for an OK was posted without its explanation, which took more than "
                                "%g seconds (lane %s)" % (EXPLAIN_WAIT, self.lane))
                return None
            job.wait(min(left, 0.25))
        said = job.wait(0) if job.finished() else None
        return said if isinstance(said, str) and said.strip() else None

    def _unshown(self, request, hand):
        """The turn's blocked steps no post showed yet, which the box of its request lists
        before the step that waits: none for a request with no turn of a card, or a worker's,
        whose turn is another's."""
        turn = request.turn
        if hand is None or getattr(request, "worker", None) is not None or not hasattr(turn, "unshown"):
            return []
        return turn.unshown()

    def _asker(self):
        """Ask the agent's requests on cards, one at a time, in the order they came."""
        while not self.stopping.is_set():
            with self._ask_ready:
                if not self._requests:
                    self._ask_ready.wait(1)
                    continue
                request = self._requests.pop(0)
            if request.done.is_set():
                continue
            try:
                self._ask(request)
            except Exception as problem:
                self.owner.note("a request for an OK was not asked on a card (lane %s): unexpected %s"
                                % (self.lane, type(problem).__name__))

    def _ask(self, request):
        """Post one request on its card (the top of this file says which) and
        wait until it is answered or ends, reading the card off the board's
        state meanwhile when the lane holds another card's claim. A worker's
        request is asked at once on the card the worker was started for: as
        the request of that card's turn when the lane holds the card for an
        open turn, else on its own; it never waits for a card to be free, so
        no request waits on another card's. A step to take (cards.boxed) is posted as
        the Stopped box once its explanation is back or EXPLAIN_WAIT seconds
        passed; the card stays as it is meanwhile, and a request that ends in
        that time posts nothing."""
        boxed = cards.boxed(request)
        explanation = self._explanation(request) if boxed else None
        if request.done.is_set() or self.stopping.is_set():
            return
        card = _shown_card(self._worker_card(getattr(request, "worker", None)))   # a headless ticket's worker has none
        if card is not None:
            with self._handed_lock:
                kept = self._kept[0] if self._kept is not None else None
                hand = next((h for h in self._open_hands if h.card == card and h.mine is not None
                             and h.mine == kept and not h.finished), None)
        else:
            hand = request.turn.tag if request.turn is not None and isinstance(request.turn.tag, _Hand) else None
            card = (_shown_card(hand.card) if hand is not None else None) or self._omni(request)   # none for a message
                                                                                    # with no card, a ticket's included
        if card is None:
            return
        # asked before it is posted, so an answer that comes the moment it lands finds it
        asking = _Asking(request, card, hand)
        if boxed:
            asking.earlier = self._unshown(request, hand)
            asking.steps = asking.earlier + [dict(request.step, explain=explanation) if explanation else request.step]
        with self._ask_lock:
            self._asking = asking
            self._ended.discard(card)
        self._live()        # a card showing a request for the person's OK is the person's turn: off the list
        if not self._post_ask(card, request, asking):
            with self._ask_lock:
                if self._asking is asking:
                    self._asking = None
            self._live()
            return
        if asking.box and asking.earlier:
            request.turn.show(asking.earlier)       # the turn's own reply lists only the steps blocked after the box
        if hand is not None:
            hand.asked = True
        self.owner.record.update(self.lane, asking={"card": card, "options": len(request.options)})
        self.owner.note("asked the person for an OK on a card (lane %s, %d options%s)"
                        % (self.lane, len(request.options), ", as a box" if asking.box else ""))
        while not request.done.wait(WATCH_SECONDS):
            if self.stopping.is_set():
                return
            self._watch(asking)
        with self._ask_lock:
            if self._asking is not asking:
                return
            # it ended with no answer from the person (the agent withdrew it, or its turn was stopped):
            # the card still shows it, so the next message there goes over with a line saying so
            self._asking = None
            self._ended.add(card)
        self._live()
        self.owner.note("a request for an OK ended before an answer came (%s, lane %s)" % (request.ended, self.lane))

    def _ask_again(self, hand):
        """A worker's request asked on its card as the request of hand's turn,
        which does not wait on it, is still open once that turn's reply was
        posted after it: the request is posted on the card again, so it is the
        card's last reply, which the person answers."""
        with self._ask_lock:
            asking = self._asking
        if asking is None or asking.hand is not hand or getattr(asking.request, "worker", None) is None \
                or asking.request.done.is_set():
            return
        if self._post_ask(asking.card, asking.request, asking):
            self.owner.note("asked a worker's request for an OK on its card again, after the reply posted there "
                            "(lane %s)" % self.lane)

    def _omni(self, request):
        """The card for a request no turn was open for: the project's newest free
        Omni ticket, or a new one (made once, however often the board is asked).
        None when the request ended or the agent is stopped first."""
        op, fails = secrets.token_hex(16), 0
        while not self.stopping.is_set() and not request.done.is_set():
            try:
                return cards.free_omni(self.api, self.lane) or cards.new_omni(self.api, self.lane, op)
            except cards.BoardError as problem:
                if fails == 0:
                    self.owner.note("could not find a card for a request for an OK (lane %s): %s; trying again"
                                    % (self.lane, problem))
                self.stopping.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
                fails += 1
        return None

    def _post_ask(self, card, request, asking=None):
        """Post the request on the card; True once it is there. With asking, whose
        steps say it is a box, it is posted as the Stopped box (cards.post_stopped)
        and asking.box says so, set before the post, so an answer the moment it
        lands is read as a button's; a board that does not take steps, or turns
        the box down, gets the text instead. A board that turns the text down gets
        a shorter one; one that turns that down too leaves the agent answered with
        its first option that rejects once (or its turn stopped, when it offers
        none), since nobody can be asked: never with an option that rejects or
        allows always. Each post goes under an operation id of its own, so it is
        kept as the operator's own (_mark_own)."""
        label = self._label(self.table)
        texts = [cards.ask_text(label, request)]
        short = cards.ask_text(label, request, short=True)
        if short != texts[0]:
            texts.append(short)
        boxed = asking is not None and asking.steps is not None
        stage = secrets.token_hex(8)        # the same name at each try, so no stage is left behind
        fails, op = 0, secrets.token_hex(16)
        while not self.stopping.is_set() and not request.done.is_set():
            try:
                with self._card_lock(card):
                    posted = None
                    if boxed:
                        asking.box = True
                        posted = cards.post_stopped(self.api, card, asking.steps, op=op, stage=stage)
                    if posted is None:
                        boxed = False       # a board that does not take steps: asked as text
                        if asking is not None:
                            asking.box = False
                        posted = cards.post_ask(self.api, card, texts[0], op=op)
                    self._mark_own(card, posted)
                return True
            except cards.Refused as problem:
                if boxed:
                    boxed = False
                    asking.box = False
                    op = secrets.token_hex(16)
                    self.owner.note("the board turned down a request for an OK as a box (%s), so it is asked as text "
                                    "(lane %s)" % (problem, self.lane))
                    continue
                texts.pop(0)
                if texts:
                    op = secrets.token_hex(16)
                    continue
                self.owner.note("the board turned down a request for an OK (%s), so it was answered No (lane %s)"
                                % (problem, self.lane))
                reject = next((o for o in request.options if o.get("kind") == "reject_once"), None)
                if reject is None:
                    hand = request.turn.tag if request.turn is not None else None
                    self._stop(hand if isinstance(hand, _Hand) else None)
                    return False
                try:
                    self.client.answer_permission(request.id, reject["optionId"])
                except acp.AcpError as broke:
                    self._fail(str(broke), crash=isinstance(broke, acp.AcpClosed))
                return False
            except cards.BoardError as problem:
                if fails == 0:
                    self.owner.note("could not post a request for an OK (lane %s): %s; trying again" % (self.lane, problem))
                self.stopping.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
                fails += 1
        return False

    def _watch(self, asking):
        """While the lane holds another card's claim, the person's answer on the
        request's card is not handed over (the lane holds one claim, and that
        card's turn waits behind the request): it is read off the board's state.
        So it is for a request of a handoff turn, with the lane holding no claim
        at all and no listen call open (it takes no card from the safe moment).
        The answers to the card's earlier requests read that way wait first in
        line, so what comes after them answers this one. A widget message or a
        reminder the state cannot show may wait beside it (cards.beside): then
        it counts as No, as it would if it were handed over."""
        tag = asking.request.turn.tag if asking.request.turn is not None else None
        handoff = isinstance(tag, _HandoffTurn)
        with self._handed_lock:
            kept = self._kept
        if not handoff and (kept is None or (asking.hand is not None and kept[0] == asking.hand.mine)):
            return
        try:
            status, state = self.api.call("GET", "/state", timeout=60)
        except cards.BoardError:
            return
        if status != 200 or not isinstance(state, dict):
            return
        busy = (state.get("busy") or {}).get(self.lane) if isinstance(state.get("busy"), dict) else None
        if busy == asking.card or (busy is None and not handoff):
            return
        box = next((b for b in state.get("boxes") or [] if isinstance(b, dict) and b.get("id") == asking.card), None)
        texts, bys = list((box or {}).get("pendingTexts") or []), list((box or {}).get("pendingBy") or [])
        vias = list((box or {}).get("pendingVia") or [])
        vias += [None] * (len(texts) - len(vias))               # a board before pendingVia names none
        with self._ask_lock:
            used = [early.text for early in self._early.get(asking.card) or []]
        if used and texts[:len(used)] == used:
            texts, bys, vias = texts[len(used):], bys[len(used):], vias[len(used):]   # the answers before, still waiting
        if texts:
            try:
                status, unread = self.api.call("GET", "/unread", {"project": self.lane}, timeout=60)
            except cards.BoardError:
                status = unread = None      # not read, or not sealed by an older board: unsure, so No
            self._answer(asking, {"box": asking.card, "messages": texts, "message_by": bys, "message_via": vias},
                         early=True, beside=cards.beside(state, unread if status == 200 else None, self.lane, asking.card))

    def _answer(self, asking, claim, early=False, beside=False):
        """The person answered the request asked on a card: claim is the claim the
        lane got on that card, or what waits on it, read off the board's state
        (early), where beside says a widget message or a reminder may wait with
        it, which counts as No. True when the claim was dealt with here."""
        request, card, hand = asking.request, asking.card, asking.hand
        with self._ask_lock:
            if self._asking is not asking:
                return False
            self._asking = None
        self._live()        # the card is green again while work for it runs
        button = None
        if asking.box:
            # the Stopped box: its two buttons answer it; a typed number is words, as the box shows no numbers
            button = None if beside else cards.pressed(claim)
            allow = cards.allow_once(request) if button == "allow" else None
            number = request.options.index(allow) + 1 if allow is not None else None
        else:
            number = None if beside else cards.picked(claim, len(request.options))
        if not (early and number is not None):
            # an answer read off the board's state is kept in the record until its claim comes, so
            # one cut off by a restart in between still reaches the agent with the line saying so
            self.owner.record.update(self.lane, asking=None)
        if number is None:
            another = button == "another"
            if another:
                self.owner.note("the person answered a request for an OK with \"Ask for another way\", which counts as "
                                "No (lane %s)" % self.lane)
            else:
                self.owner.note("the person answered a request for an OK with words, which count as No (lane %s)"
                                % self.lane)
            self._words(asking)
            if early:
                if hand is not None:
                    hand.superseded = True      # the words wait on the card, and come over as the card again
                if another:
                    with self._ask_lock:
                        self._another[card] = request.title or ""
                return True
            self._hand_over(claim, cards.another_text(claim, request.title) if another else None)
            return True
        option = request.options[number - 1]
        try:
            sent = self.client.answer_permission(request.id, option["optionId"])
        except acp.AcpError as problem:
            self._fail(str(problem), crash=isinstance(problem, acp.AcpClosed))
            return True
        if not sent:
            self.owner.note("a request for an OK ended before the person's answer reached it (lane %s)" % self.lane)
            if early:
                with self._ask_lock:
                    self._ended.add(card)       # the record keeps asking: the answer goes over with the line
                return True
            self._hand_over(claim, cards.ended_text(claim))
            return True
        self.owner.note("passed the person's answer to a request for an OK to the agent (option %d of %d, lane %s)"
                        % (number, len(request.options), self.lane))
        name = " ".join(str(option.get("name") or option["optionId"]).split())
        live = hand is not None and hand.mine is not None and hand.open()
        if early:
            if live:
                hand.bound.clear()
            with self._ask_lock:
                answers = self._early.get(card)
                first = answers is None
                if first:
                    answers = self._early[card] = []
                answers.append(_Early(hand if live else None, claim["messages"][0], request.title, number, name))
            if first:
                thread = threading.Thread(target=self._wait_early, args=(card, answers), daemon=True)
                thread.start()
                self._threads = [t for t in self._threads if t.is_alive()] + [thread]
            return True
        if live:
            self._bind(hand, claim)
        else:
            self._hand_over(claim, cards.answered_text(claim, [(request.title, number, name)]))
        return True

    def _words(self, asking):
        """Words count as No: the agent's turn is stopped the way the agents
        table says (words): session/cancel, which answers its open requests too,
        or the request answered with the option that ends the turn. The words go
        to it next. A worker's request is answered with its option that
        rejects once: its step is refused, and no turn is stopped, since none
        waits on it (a turn of the card it was asked on as its request is
        answered by the words, handed over as the card again)."""
        if getattr(asking.request, "worker", None) is not None:
            # a worker's request: its step is refused, and nothing else is stopped
            reject = next((o for o in asking.request.options if o.get("kind") == "reject_once"), None)
            if reject is not None:
                try:
                    if self.client.answer_permission(asking.request.id, reject["optionId"]):
                        return
                except acp.AcpError as problem:
                    self._fail(str(problem), crash=isinstance(problem, acp.AcpClosed))
                    return
        tag = asking.request.turn.tag if asking.request.turn is not None else None
        if isinstance(tag, _HandoffTurn):
            tag.words = True       # the handoff turn they end rolls back (write_handoff)
        how = (self.table.get(self.agent) or {}).get("words") or agents.WORDS
        if how.startswith(agents.WORDS_OPTION):
            if self._end_with(asking.request, how[len(agents.WORDS_OPTION):]):
                return
        elif how != agents.WORDS:
            self.owner.note("the agents table names no known way for %s to take words (%s), so its turn is stopped"
                            % (self.agent, json.dumps(str(how)[:40])))
        self._stop(asking.hand)

    def _end_with(self, request, option_id):
        """Answer the request with its option option_id, which ends the agent's
        turn. False when the request offers no such option, or is no longer open."""
        if option_id not in [o["optionId"] for o in request.options]:
            self.owner.note("a request offered no %s option, so the agent's turn is stopped instead (lane %s)"
                            % (json.dumps(option_id[:40]), self.lane))
            return False
        with self._ask_ready:
            self._requests = []
        if request.turn is not None and isinstance(request.turn.tag, _Hand):
            # the words answer the card, as the card again: the turn they end posts nothing
            request.turn.tag.superseded = True
        try:
            return self.client.answer_permission(request.id, option_id)
        except acp.AcpError as problem:
            self._fail(str(problem), crash=isinstance(problem, acp.AcpClosed))
            return True

    def _stop(self, hand):
        """Stop the agent's turn (session/cancel, which answers its open requests
        too). The prompts it had queued behind that turn end with it, so they are
        sent again; hand's is not."""
        if (self.table.get(self.agent) or {}).get("cancel_ends_queued", True):
            with self._handed_lock:
                for other in self._open_hands:
                    if other is not hand and other.open():
                        other.resend = True
        with self._ask_ready:
            self._requests = []
        try:
            self.client.cancel()
        except acp.AcpError as problem:
            self._fail(str(problem), crash=isinstance(problem, acp.AcpClosed))

    def _bind(self, hand, claim):
        """The person's answer to a request came as a claim: it becomes the claim
        of the turn that waited, so that turn's end posts its reply on it."""
        with self._handed_lock:
            hand.claim["ack"] = claim.get("ack")
            hand.asked = False
            if claim.get("ack") and not hand.finished:
                self._kept = (hand.mine, claim["ack"])

    def _route(self, claim):
        """A claim the listen call got that belongs to a request: the answer to the
        one asked on its card, the claim owed to the answers read off the board's
        state, or the next message on a card whose request ended unanswered. True
        when it was dealt with here; False for a card to hand over as it is.

        A claim owed to answers read off the board's state starts with their
        messages, one per request, in order. With nothing after them it becomes
        the claim of the turn that waited; a message after them answers the
        request asked since, or goes to the agent as the card. One that does not
        start so goes over as the card, and the turns that waited post nothing."""
        card = claim["box"]
        with self._ask_lock:
            early = self._early.pop(card, None) or []
            asking = self._asking if self._asking is not None and self._asking.card == card else None
            was_ended = card in self._ended
            ended = not early and asking is None and was_ended
            self._ended.discard(card)
            said = self._another.pop(card, None)    # the step an "Ask for another way" read off the board's state was for

        def to_agent(one):
            """What goes to the agent for a claim no request takes: the card, or the card with the line saying
            the person asked for another way when that is what it holds (said), or that the request had ended."""
            if was_ended:
                return cards.ended_text(one)
            return cards.another_text(one, said) if said is not None and "another" in (one.get("message_via") or []) \
                else None
        if early:
            if asking is None:
                self.owner.record.update(self.lane, asking=None)
            count = len(early)
            texts, bys = claim.get("messages") or [], claim.get("message_by") or []
            head = texts[:count] == [answer.text for answer in early] and "agent" not in bys[:count]
            rest = _after(claim, count) if head else claim
            more = rest.get("messages") or claim.get("widget_messages") or claim.get("reminder_messages")
            hands = [answer.hand for answer in early if answer.hand is not None]
            if head and not more:
                live = [hand for hand in hands if not hand.finished]
                keep = live[-1] if live else None
                if keep is not None:
                    self._bind(keep, claim)
                else:
                    self._hand_over(claim, cards.answered_text(claim, [(answer.title, answer.number, answer.name)
                                                                       for answer in early]), passed=True)
                _go_on(hands, keep)
                return True
            if head and asking is not None:
                done = self._answer(asking, rest)       # the message after them answers the request asked since
                _go_on(hands, asking.hand)
                return done
            _go_on(hands, None)     # more came with the answers: the card goes over again, and that answers it
            if head:
                self._hand_over(rest, to_agent(rest))
                return True
        if asking is not None:
            return self._answer(asking, claim)
        if ended:
            self.owner.record.update(self.lane, asking=None)
            self._hand_over(claim, cards.ended_text(claim))
            return True
        if said is not None and "another" in (claim.get("message_via") or []):
            self._hand_over(claim, cards.another_text(claim, said))
            return True
        return False

    def _wait_early(self, card, early):
        """The answers read off the board's state for a card's requests (early,
        the card's list of them) wait for their claim. When the card no longer
        has them waiting and the lane does not hold it (the messages were taken
        off the card), the turns that waited post nothing on the card."""
        while not self.stopping.wait(WATCH_SECONDS):
            with self._ask_lock:
                if self._early.get(card) is not early:
                    return
            try:
                status, state = self.api.call("GET", "/state", timeout=60)
            except cards.BoardError:
                continue
            if status != 200 or not isinstance(state, dict):
                continue
            busy = (state.get("busy") or {}).get(self.lane) if isinstance(state.get("busy"), dict) else None
            box = next((b for b in state.get("boxes") or [] if isinstance(b, dict) and b.get("id") == card), None)
            if busy == card or (box is not None and box.get("pendingTexts")):
                continue
            with self._ask_lock:
                if self._early.get(card) is not early:
                    return
                del self._early[card]
                cleared = self._asking is None or self._asking.card != card
            if cleared:
                self.owner.record.update(self.lane, asking=None)
            _go_on([answer.hand for answer in early if answer.hand is not None], None)
            return

    # -- steps auto mode blocked
    def _stray_step(self, step):
        """A blocked step with no turn open, or a worker's (its "worker"), on
        the client's reader thread: gathered for GATHER_SECONDS, then posted on
        the card the worker was started for, or the card of the cycle of the
        agent's own the step was in (its "cycle"), else on the agent's most
        recent card."""
        worker, cycle = step.get("worker"), step.get("cycle")
        step = {k: v for k, v in step.items() if k not in ("worker", "cycle")}
        with self._ask_lock:
            one = self._workers.get(worker) if worker is not None else None
            # the card is found after the gather (_post_stray): the one the agent named for the worker, once the
            # board answered, else the card of its turn or cycle, which a cycle has once its result came
            if one is not None:
                owner = (worker, one.get("id"), one["tag"])
            else:
                owner = (None, None, cycle) if cycle is not None else None
            self._stray.append((owner, step))
            if self._gathering:
                return
            self._gathering = True
        threading.Thread(target=self._post_stray, daemon=True).start()

    def _post_stray(self):
        self.stopping.wait(GATHER_SECONDS)
        with self._ask_lock:
            stray, self._stray, self._gathering = self._stray, [], False
        if self.stopping.is_set() or not stray:
            return
        by_card = {}
        for owner, step in stray:
            found = self._card_for(*owner, wait=True) if owner is not None else None
            # a worker or a cycle tied to a hidden ticket has its steps shown under no card; any other whose card is
            # not known (a cycle still running, say) goes under the agent's most recent card, as before
            by_card.setdefault(None if cards.is_ticket(found) else found or self._last_card, []).append(step)
        for card, steps in by_card.items():
            if card is None:
                self.owner.note("auto mode blocked %d steps with no card to name them on (lane %s)"
                                % (len(steps), self.lane))
                continue
            with self._handed_lock:
                busy = any(h.card == card and h.open() for h in self._open_hands)
            if busy:
                self._owe(card, steps)      # they go with the reply of the turn open on it
            else:
                self._post_steps(card, steps)

    def _post_steps(self, card, steps):
        """Hand the board blocked steps that came after a card's reply: it shows
        them under the card's current reply and gives them to its next one, with
        no new reply, colour or notification, and no claim is touched (an attach,
        cards.attach_steps). A board that does not take steps (an older one) is
        given their lines as a reply of their own, kept as the operator's own
        (_mark_own), unless the lane holds the card now. The steps are kept for
        the card's next reply when the board cannot take them. A headless ticket
        is no card: nothing is posted on it."""
        if cards.is_ticket(card):
            self.owner.note("auto mode blocked %d step(s) in a message with no card; nothing was posted for them "
                            "(lane %s)" % (len(steps), self.lane))
            return
        try:
            if cards.attach_steps(self.api, card, steps):
                return
            with self._card_lock(card):
                posted = cards.post_lines(self.api, self.lane, card, cards.blocked_lines(steps), op=secrets.token_hex(16))
                self._mark_own(card, posted)
            if posted:
                return
        except cards.BoardError as problem:
            self.owner.note("could not post the steps auto mode blocked on a card (%s); they go with its next reply"
                            % problem)
        self._owe(card, steps)

    def _owe(self, card, steps):
        with self._ask_lock:
            self._owed.setdefault(card, []).extend(steps)

    def _take_owed(self, card):
        with self._ask_lock:
            return self._owed.pop(card, [])

    # -- the cards with work running, which the board paints green (see the top of this file)
    def _live(self):
        """The set of cards with work running may have changed: the lane's sender is woken (Lanes.live_changed),
        which never blocks the caller and tells the board of a card that joined at once and of one that left after
        LIVE_SETTLE seconds. An owner that is no Lanes (a test's) has no sender."""
        wake = getattr(self.owner, "live_changed", None)
        if wake is not None:
            wake(self.lane)

    def _work_event(self, what, state, card, ident=None, how=None):
        """One fact for the board's rules (events and rules, the top of the board's server.py): a worker or a turn
        of this agent on card started or ended. It joins the next message of the lane's list of cards with work
        running (Lanes.work_event), which goes at once. An owner that is no Lanes (a test's) keeps none."""
        send = getattr(self.owner, "work_event", None)
        if send is not None and card:
            ident = ident[:WORK_ID_MAX] if isinstance(ident, str) else None    # a longer one would be refused whole
            send(self.lane, {"card": card, "what": what, "state": state, "id": ident, "how": how})

    def _report_workers(self):
        """Tell the board of each worker running that it started, once its card is known: the card the agent named
        for it, once the board has said so (a worker named for card B is never reported on the card of the turn that
        started it), else the card of its turn. Called as a worker starts and as each answer of the board to which
        card the agent named for one comes in, so a worker tied to a card only after its start is reported once
        tied."""
        told = []
        with self._ask_lock:
            for key, one in self._workers.items():
                if one.get("reported"):
                    continue
                with self._bind_lock:
                    binding = self._bindings.get(key)
                if binding is not None and not binding.done.is_set():
                    continue
                card = self._card_for(key, one.get("id"), one["tag"], wait=False)
                if card is not None:
                    one["reported"] = card
                    self._keep_card(one.get("id"), card)
                    told.append((card, one.get("id") or one.get("name") or str(key)))
        for card, ident in told:
            self._work_event("worker", "started", card, ident)

    def _keep_card(self, ident, card):
        """The card a worker is for, once it is known, kept by the worker's ID for all its later runs, whichever
        card's turn the agent carries it on in (_named_card): the first card known stays, and a call, a move or a
        restart still replaces it. Callers may hold _ask_lock."""
        if not ident or card is None:
            return
        with self._bind_lock:
            self._task_cards.setdefault(ident, card)
            while len(self._task_cards) > BINDINGS_KEPT:
                self._task_cards.pop(next(iter(self._task_cards)))

    def _live_flush(self):
        """Wait, before a turn's reply is posted, until the board was told of the work the turn started
        (Lanes.live_flush), LIVE_FLUSH seconds at most."""
        wait = getattr(self.owner, "live_flush", None)
        if wait is not None:
            wait(self.lane)

    def _late_work_wakes(self):
        """Whether this agent is sent a message when work ends after its turn (Codex, which never starts a turn by
        itself)."""
        return (self.table.get(self.agent) or {}).get("late_work") == agents.LATE_WAKE

    def live_cards(self):
        """The cards of this lane with work running now, as the board is told them: the first of live_split's
        three sets."""
        return self.live_split()[0]

    def live_split(self):
        """(live, waiting, running): one look at the lane's work, as three sets of cards.

        live is the cards of this lane with work running now, as the board is told them (Lanes sends the lists, see
        the top of this file): the card of each worker (a subagent running, a paused one included; one whose card the
        board has not said yet counts for no card, so a worker named for card B never shows on the card of the
        turn that started it), of each result not posted yet (pending or posting, its card known), of each worker a network drop killed that the
        agent is not told to carry on yet (_dropped), of each card
        the agent is being told of an end for (_telling, which covers the seconds between a result and the message
        that replaces it) and of each piece of late work (_late_work); the card of a command still running after
        its turn, for an agent that never starts a turn by itself, and of a message turn that holds no claim (the
        message telling the agent of cut-off workers, or of work that ended); less the card a request for the
        person's OK is asked on, which is the person's turn. A turn under the lane's claim is not on it: the claim
        already keeps its card green. Each source is read under its own lock, one after the other; a card that
        slips between two reads is held by the sender's settle (LIVE_SETTLE). Empty once the agent is ending.

        waiting is the cards of live that are there only for workers a network drop killed (_dropped) and that
        nothing else names: no worker running, no result posting, and no turn of the agent's about the cut-off
        workers (_tell_dropped_card). Their green is the board's to hold, as no work runs on them until the
        connection is back.

        running is the cards with work really running now, for a server's count of the time its agent works on each
        card: a worker (running or paused), a card being told of an end, late work, a command after its turn, the
        headless ticket of an open turn and the card of every turn still running (claim turns and message turns
        alike). Not a result that only waits to be posted, not a worker that only waits for the internet and not a
        turn that ended whose reply waits to be posted: none of those is work on bob's side of the link."""
        if self.stopping.is_set():
            return set(), set(), set()
        self._reconcile()
        live, running, dropped, asking, tied = set(), set(), set(), None, {}
        with self._ask_lock:
            for key, one in self._workers.items():
                with self._bind_lock:
                    binding = self._bindings.get(key)
                if binding is not None and not binding.done.is_set():
                    continue
                card = self._card_for(key, one.get("id"), one["tag"], wait=False)
                if card is not None:
                    both = {card} | set(self._also_cards(key, one))
                    live.update(both)
                    running.update(both)
                    tied[key] = both
            self._tied_now = tied
            live.update(r.card for r in self._results
                        if r.state in ("pending", "posting") and r.card is not None and r.later is None)
            dropped.update(one["card"] for one in self._dropped)
            told = {card for card, count in self._telling.items() if count > 0}
            late = {card or self._last_card for card, _, _ in self._late_work
                    if card is not UNPLACED and (card or self._last_card)}
            live.update(told, late)
            running.update(told, late)
            if self._asking is not None:
                asking = self._asking.card
        with self._handed_lock:
            live.update(h.card for h in self._open_hands if h.mine is None and h.recorded and not h.finished)
            running.update(h.card for h in self._open_hands if h.card and h.open())
        client = self.client
        # the headless ticket of every turn open now (a subagent started in a message with no card made one): green
        # while the turn runs, and while a worker tied to it does (above)
        tickets = self._open_tickets()
        live.update(tickets)
        running.update(tickets)
        if client is not None and self._late_work_wakes():
            after = {tag.card or getattr(tag, "ticket", None) for tag in client.open_call_tags(workers=False)
                     if isinstance(tag, _Hand) and not tag.open() and (tag.card or getattr(tag, "ticket", None))}
            live.update(after)
            running.update(after)
        waiting = dropped - live
        live.update(dropped)
        for each in (live, waiting, running):
            each.discard(asking)
        return live, waiting, running

    def note_work(self, note_keys):
        """{key: the cards it is tied to} of each worker running at the last look (live_split) whose key is none of
        note_keys, the keys of the workers the lane's handoff stopped (its notes): a worker that is not one of those.
        A card such a worker runs on is in ordinary hands from then on and is never paused for the handoff again
        (Lanes._paused_for)."""
        with self._ask_lock:
            tied = dict(self._tied_now)
        return {key: set(cards_of) for key, cards_of in tied.items() if key not in note_keys}

    def asking_card(self):
        """The card a request for the person's OK is asked on now, or None."""
        with self._ask_lock:
            return self._asking.card if self._asking is not None else None

    def _pause_over(self):
        """The first turn that ends of a conversation that answered after a handoff (or, for one brought back from a
        record whose paused field was set, the next turn that ends): the record's paused field is cleared, so the
        cards it names that no worker took up turn to the person with the next list. Nothing while the operator is
        ending (a quit keeps the pause), nothing when the field is not set."""
        self._pause_stale = False
        if self.stopping.is_set():
            return
        if (self.owner.record.get(self.lane) or {}).get("paused") is None:
            return
        self.owner.record.update(self.lane, paused=None)
        self.owner.note("the cards paused for the handoff of lane %s are no longer paused: the conversation's first "
                        "turn ended" % self.lane)
        self._live()

    def replies_seen(self, replies):
        """The board's answer to a list of cards with work running names the last reply of each card it took
        (replies, {card: the reply's id}; an older board names none, and nothing changes). A result still pending
        for a worker's end (its card's last reply read, ref) whose card has had a reply since that is none of the
        operator's own posts (_own_chain) can never be posted, by _post_result's rule, and the agent is not told of
        it either: it is let go at once, "answered", so the green of its card ends with the next list. A result
        being told of (woken), one whose card is not known yet (later) and one whose ref is not read are left
        alone, and so is a card the operator itself is posting on just now (the next list looks again)."""
        if not isinstance(replies, dict):
            return
        with self._results_cv:
            held = [r for r in self._results if r.state == "pending" and r.key is not None and r.later is None
                    and r.ref_ready.is_set() and isinstance(r.ref, str) and isinstance(replies.get(r.card), str)]
        gone = []
        for result in held:
            lock = self._card_lock(result.card)
            if not lock.acquire(blocking=False):
                continue
            try:
                if replies[result.card] not in self._own_chain(result.card, result.ref):
                    gone.append(result)
            finally:
                lock.release()
        if gone and self._settle(gone, "answered"):
            self.owner.note("a card had another reply after its worker ended, so nothing more is told or posted for "
                            "it (lane %s)" % self.lane)

    def live_turns(self):
        """The cards a turn of this agent is open on now (a hand-over not finished, a message with no claim
        included), as the board is told them beside the list of cards with work running, for the rules'
        card.settled. Empty once the agent is ending."""
        if self.stopping.is_set():
            return set()
        with self._handed_lock:
            turns = {h.card for h in self._open_hands if not h.finished and h.card}
        return turns | self._open_tickets()

    def _open_tickets(self):
        """The headless tickets of the turns open now (a tag's ticket, made when a subagent started in it with no card).
        A cycle's is not among them: the client keeps no handle on the open cycle, so it is green while its workers
        run."""
        open_tags = getattr(self.client, "open_tags", None)
        return {ticket for ticket in (getattr(tag, "ticket", None) for tag in (open_tags() if callable(open_tags) else ()))
                if ticket}

    def live_bindings(self, ends):
        """Wait, until the monotonic time ends at most, for the board to say which card the agent named for each
        subagent running, which are on the list of cards with work running only after (live_cards). Called with no
        lock held."""
        with self._ask_lock:
            keys = list(self._workers)
        for key in keys:
            with self._bind_lock:
                binding = self._bindings.get(key)
            while binding is not None and not binding.done.is_set():
                left = ends - time.monotonic()
                if left <= 0 or self.stopping.is_set():
                    return
                binding.done.wait(min(left, 0.5))

    def _untell(self, card):
        with self._ask_lock:
            self._untell_held(card)
        self._live()

    def _untell_held(self, card):
        """The message telling the agent of work that ended for card is made, or will not be (_ask_lock held)."""
        if self._telling.get(card, 0) > 1:
            self._telling[card] -= 1
        else:
            self._telling.pop(card, None)

    # -- work that ended after its turn closed
    def _late(self, update, tag):
        """A tool call ended with no turn open (on the client's reader thread):
        for an agent that never starts a turn by itself (Codex), it is gathered
        for LATE_SECONDS, then the agent is told (_wake). tag is the hand-over
        of the turn the call was started in, when known: the work's card, but
        for a Codex subagent's (its thread, agentThreadId) that the agent tied
        to a card (_named_card, never waited for here); nothing is told or posted
        for one stopped for a handoff that left its note in the run that ended
        (_note_of, _noted_in_run). The Claude
        agent's workers are followed by their own ends (_worker_ended)."""
        if (self.table.get(self.agent) or {}).get("late_work") != agents.LATE_WAKE:
            return
        card = self._card_of(tag) if isinstance(tag, (_Hand, _HandoffTurn)) else None
        raw = update.get("rawInput") if isinstance(update.get("rawInput"), dict) else {}
        thread = raw.get("agentThreadId")
        if isinstance(thread, str) and thread:
            note = self._note_of("thread " + thread)
            if note is not None and self._noted_in_run("thread " + thread, note):
                # a Codex subagent's end comes only as late work, so the check a Claude Code worker's end makes
                # (_worker_ended) is made here: stopped for the handoff, with its note left, nothing is posted
                self.owner.note("a Codex subagent stopped for the handoff left its note, so nothing is posted for it "
                                "(lane %s)" % self.lane)
                return
            card = self._named_card("thread " + thread, thread, wait=False) or card
        if card is None and isinstance(tag, _HandoffTurn):
            # work of a handoff-like turn, which answers no card: told as work with no card known (_wake), never
            # as the agent's most recent card's
            card = UNPLACED
        if card is None and isinstance(tag, _Hand):
            # work of the message with no card that woke a conversation after its handoff (_wake_up), tied to no
            # card: nothing is told or posted for it, and it never falls to the agent's most recent card
            self.owner.note("work an agent started in a message with no card ended after its turn; nothing was told "
                            "or posted for it (lane %s)" % self.lane)
            return
        title = acp.one_line(update.get("title") or self.client.title(update.get("toolCallId")), acp.TITLE_SHOWN)
        with self._ask_lock:
            self._late_work.append((card, title, update.get("status")))
            gathering, self._late_gathering = self._late_gathering, True
        self._live()
        if gathering:
            return
        threading.Thread(target=self._wake, daemon=True).start()

    def _wake(self):
        """Tell the agent, in one message per card with no card attached, what
        work of that card's turn ended (_tell_late), whose answer is posted on
        that card."""
        self.stopping.wait(LATE_SECONDS)
        by_card, nameless, unplaced = {}, 0, []
        with self._ask_lock:
            work, self._late_work, self._late_gathering = self._late_work, [], False
            for card, title, status in work:
                if card is UNPLACED or cards.is_ticket(card):
                    # a headless ticket is no card: its work is told as work with no card known, never counted in
                    # _telling and never falling to the agent's most recent card
                    unplaced.append((title, status))
                    continue
                card = card or self._last_card
                if card is None:
                    nameless += 1
                    continue
                by_card.setdefault(card, []).append((title, status))
            if not self.stopping.is_set():
                # told in a message each, which holds the card on the list of cards with work running until its
                # _Result is made (_tell_late)
                for card in by_card:
                    self._telling[card] = self._telling.get(card, 0) + 1
        if self.stopping.is_set() or not work:
            return
        for _ in range(nameless):
            self.owner.note("work an agent started ended after its turn, with no card to name (lane %s)" % self.lane)
        waiting = list(by_card)
        if unplaced:
            self._live()        # the ticket's late work is no longer waiting: it leaves the list of work running
        try:
            if unplaced and not self._tell_unplaced(unplaced):
                return
            for card, works in by_card.items():
                waiting.remove(card)
                if not self._tell_late(card, works):
                    return
        finally:
            for card in waiting:
                self._untell(card)

    def _tell_late(self, card, works, ref=None, restarted=None):
        """Tell the agent, in one message with no card attached (cards.late_text),
        that work it started for the card ended after the card's turn (works:
        (title, status) of each). ref is the card's last reply as read when
        the work ended (a worker's _Result.ref); without one it is read now
        (_ref_of). What the agent writes in answer is posted on the card by
        _post_result's rules when its turn ends (_finish_told): never after a
        reply posted there since ref, the agent's own included, nor while words
        wait on the card. restarted: (what stopped the agent, cards.cause_words, or None for a quit) when the work
        ended before a restart and its result was not posted (_restore_ended), which the message then says, with
        each worker's agent ID (works then hold it as a third item). False when the agent failed, or was stopped, first."""
        if ref is None:
            ref = self._ref_of(card)
        if self.stopping.is_set():
            self._untell(card)
            return False
        if ref is None:
            self._untell(card)
            self.owner.note("work an agent started for a card ended after its turn, and the card is gone; nothing "
                            "was told (lane %s)" % self.lane)
            return True
        self.owner.note("told an agent that %d piece(s) of work it started ended after its turn (lane %s)"
                        % (len(works), self.lane))
        hand = _Hand({"box": card}, None, cards.late_text(card, works, restarted is not None, restarted))
        hand.result = _Result(card)
        hand.result.ref = ref
        hand.result.ref_ready.set()
        with self._results_cv:
            self._results.append(hand.result)
            self._untell_held(card)     # its _Result holds the card on the list from here
        with self._handed_lock:
            self._open_hands.add(hand)
        self._work_event("turn", "started", card)
        self.owner.record.start_turn(self.lane, card)
        self._record_results()      # the told end leaves the record's workers: the turn is in its working list now
        try:
            turn = self._prompt(hand, hand.text)
        except acp.AcpError as problem:
            self._settle([hand.result], "dropped")
            self._finished(hand)
            self._fail(str(problem))
            return False
        thread = threading.Thread(target=self._finish_told, args=(hand, turn), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]
        return True

    def _tell_unplaced(self, works):
        """Tell the agent, in one message with no card attached (cards.unplaced_text), that work it started ended and
        Facilitator does not know which card it was for (works: (title, status) of each): it is to post what the
        work found itself, on the card it was for. Nothing the agent writes in answer is posted: no card holds the
        message, and no result is made for it, as for _tell_filed. False when the agent failed, or was stopped,
        first."""
        if self.stopping.is_set():
            return False
        hand = _Hand({"box": None}, None, cards.unplaced_text(works))
        hand.recorded = False
        hand.kind = "unplaced"
        with self._handed_lock:
            self._open_hands.add(hand)
        self._count_open(hand)
        try:
            turn = self._prompt(hand, hand.text)
        except acp.AcpError as problem:
            self._finished(hand)
            self._fail(str(problem))
            return False
        self.owner.note("told an agent that %d piece(s) of work it started ended, and no card is known for it (lane %s)"
                        % (len(works), self.lane))
        thread = threading.Thread(target=self._finish_told, args=(hand, turn), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]
        return True

    # -- workers: subagents in the background, and what the agent writes when one ends (see the top of this file)
    def _card_of(self, tag):
        """The card a turn's or a cycle's tag is for: a hand-over's card, a
        cycle's once it was found, else the tag's headless ticket when a subagent
        started in it with no card made one (self._loose standing in for no tag at
        all), else None."""
        card = tag.card if isinstance(tag, (_Hand, acp.Cycle)) else None
        if card is not None:
            return card
        return getattr(tag if tag is not None else self._loose, "ticket", None)

    @staticmethod
    def _ticket_kind(tag):
        """What a headless ticket made for this tag is called on the board: the kind of a handoff-like turn, a
        message's own kind (wake, ties, unplaced) or "message", "cycle" for a cycle of the agent's own, else "loose"
        (a subagent started with no turn and no cycle open)."""
        if isinstance(tag, _HandoffTurn):
            return tag.kind
        if isinstance(tag, _Hand):
            return tag.kind or "message"
        return "cycle" if isinstance(tag, acp.Cycle) else "loose"

    def _subagent_started(self, key, info):
        """A subagent the agent itself started begins, in the foreground or the
        background (on the client's reader thread, which never waits here): the
        board is asked, in order on the binder's thread, which card the agent
        named for it in its call right before (_binder, cards.take_worker_card),
        by the code name the start carries (_worker_name): a Claude Code start
        that carries none asks nothing and takes nothing, so the call made for
        the worker that starts after it stays. Its _Binding is kept under key at once, so everything about the
        subagent waits for the answer where it may (_card_for). A board that
        does not know the ask is not asked again: the subagent keeps the card
        of its turn or cycle. A worker counted under another key with the same ID is
        an earlier run of this one, which is over (a run in front, which the
        agent's turn carries, takes its place too), so it goes."""
        ident = info.get("id")
        with self._ask_lock:
            earlier = [k for k, one in self._workers.items() if k != key and ident and one.get("id") == ident]
            for other in earlier:
                del self._workers[other]
            self._pause_refs.pop(ident, None)       # a later run of a paused worker: its end is measured afresh
            carried = [one for one in self._dropped if ident and one.get("id") == ident]
            if carried:
                self._dropped = [one for one in self._dropped if one not in carried]
        if carried:
            # a worker a network drop stopped runs again before the agent was told of it: the agent carried it on
            # itself (Claude Code's own cycle told it of the failure), so it is not told of it, and the record lets go
            self._cut_off_let_go(carried)
            self.owner.note("the agent carried on a worker a network drop stopped by itself, so it is not told of it "
                            "(lane %s)" % self.lane)
            self._live()
        if earlier:
            self._record_workers()
            self._live()
        binding = _Binding()
        binding.worker = _worker_name(info)
        binding.tag = info.get("tag")
        binding.task = info.get("id") or info.get("task")
        if self._notes_open:
            brief = info.get("prompt")
            binding.note = self._note_card(brief)
            self.owner.note("a subagent started with %s (lane %s)" % (
                "no brief the operator could read" if not isinstance(brief, str) else
                ("a brief naming a handoff note" if binding.note else "a brief naming no handoff note"), self.lane))
        with self._bind_lock:
            self._bindings[key] = binding
            while len(self._bindings) > BINDINGS_KEPT:
                self._bindings.pop(next(iter(self._bindings)))
        if not self._worker_card_known or (binding.worker is None and info.get("kind") == "task"):
            # no board to ask, or a Claude Code start that names no worker (one the agent's call cannot be for): it
            # takes nothing, so the call made for the worker that is yet to start stays. One that no note tied is
            # for its turn's headless ticket, which the binder asks for, so it is done when that is
            self._tie_to_note(info.get("id") or info.get("task"), binding)
            if self._needs_ticket(binding):
                self._binds.put(("ticket", key, binding.task, binding))
                return
            binding.done.set()
            return
        self._binds.put(("take", key, info.get("id") or info.get("task"), binding))

    def _binder(self):
        """Ask the board, one job at a time in the order they came, which card
        the agent named for a subagent that started (a "take"), or only to let
        a call no subagent followed go (a "let go", whose answer is ignored; the
        one queued as the agent went quiet, "let go if still quiet", is passed
        over when _still_quiet says no). A
        take ties the subagent to the card the board gave, if any, and the
        record then holds it (_record_workers). A board that cannot be reached
        leaves the subagent with the card of its turn, with a line in the log,
        and one that does not know the ask ends the asking for this agent
        (_worker_card_known). Every job's binding is done in the end, whatever
        happened, and nothing makes the thread end but the agent's."""
        while not self.stopping.is_set():
            try:
                job, key, task, binding = self._binds.get(timeout=1)
            except queue.Empty:
                continue
            if self.stopping.is_set():
                if binding is not None:
                    binding.done.set()
                break       # the agent is being ended (end puts a "stop" to wake this thread)
            try:
                self._bind_one(job, task, binding)
            except Exception as problem:
                if job == "take":
                    self.owner.note("could not ask the board which card a subagent is for (unexpected %s); it keeps "
                                    "the card of the turn it started in (lane %s)" % (type(problem).__name__, self.lane))
            finally:
                if binding is not None:
                    binding.done.set()
                    self._live()        # the worker's card is known now (or is its turn's): it joins the list
                    self._report_workers()

    @staticmethod
    def _open_notes(wake):
        """The notes of the workers stopped for a handoff, (name, card, path) each, as {file name: card}, in the
        order listed; a note with no card is left out."""
        return {os.path.basename(path): card for _, card, path in wake or () if isinstance(card, str) and card and path}

    def _note_card(self, brief):
        """The card of the handoff note whose file name (the notes this conversation was told of, _notes_open)
        the brief of a subagent holds, the first one listed when it holds several, else None. The file name,
        not the path: the handoffs folder is under a name with a space an agent may quote or escape."""
        if not isinstance(brief, str) or not brief:
            return None
        return next((card for name, card in self._notes_open.items() if name in brief), None)

    def _tie_to_note(self, task, binding):
        """Tie a subagent to the card of the handoff note its brief names (binding.note), when the board named no
        card for it (the agent made no call, the board could not be asked or did not know the ask), the agent
        did not move it and it has no card of its own yet (a later run of a worker, a Codex followup_task whose
        message names a note say, keeps the card its earlier run had, or the one a restart tied it back to):
        as for a card the board gave. True when it was tied."""
        if binding is None or binding.note is None:
            return False
        with self._bind_lock:
            if binding.card is not None or binding.moved or (task and task in self._task_cards):
                return False
            binding.card = binding.note
            if task:
                self._task_cards[task] = binding.note
                self._task_also.pop(task, None)
                while len(self._task_cards) > BINDINGS_KEPT:
                    self._task_cards.pop(next(iter(self._task_cards)))
        self.owner.note("tied a subagent to the card of the handoff note its brief names (lane %s)" % self.lane)
        self._record_workers()
        return True

    def _bind_one(self, job, task, binding):
        if job == "let go if still quiet" and not self._still_quiet():
            return      # a later turn or cycle may have named a card this would drop: its own end lets go instead
        if job == "ticket":
            self._tie_to_ticket(task, binding)      # a subagent no call could be for (_subagent_started), or a cycle's
            return
        if not self._worker_card_known:
            if job == "take":
                self._tie_to_note(task, binding)
                self._tie_to_ticket(task, binding)
            return
        try:
            card, known = cards.take_worker_card(self.api, self.lane, self.name,
                                                 binding.worker if job == "take" and binding is not None else None)
        except cards.BoardError as problem:
            if job == "take":
                self.owner.note("could not ask the board which card a subagent is for (%s); it keeps the card of the "
                                "turn it started in (lane %s)" % (problem, self.lane))
                self._tie_to_note(task, binding)
                self._tie_to_ticket(task, binding)
            return
        if not known:
            self._worker_card_known = False
            self.owner.note("the board does not know the ask which card a subagent is for, so subagents keep the "
                            "card of the turn they start in (lane %s)" % self.lane)
            if job == "take":
                self._tie_to_note(task, binding)
                self._tie_to_ticket(task, binding)
            return
        if job != "take":
            if card is not None:
                self.owner.note("let go of a card the agent named for a subagent it did not start (lane %s)" % self.lane)
            return
        with self._bind_lock:
            tied = card is not None and not binding.moved   # a subagent the agent moved meanwhile keeps that card
            if tied:
                binding.card = card
                if task:
                    self._task_cards[task] = card
                    self._task_also.pop(task, None)
                    while len(self._task_cards) > BINDINGS_KEPT:
                        self._task_cards.pop(next(iter(self._task_cards)))
        if tied:
            self.owner.note("tied a subagent to the card the agent named for it (lane %s)" % self.lane)
            self._record_workers()
        elif card is None:
            self._tie_to_note(task, binding)     # no call was made: the note its brief names, if any
            self._tie_to_ticket(task, binding)   # and with none, the headless ticket of its turn

    # -- headless tickets: a subagent never runs tied to no card (see "Headless tickets" at the top of this file)
    def _needs_ticket(self, binding):
        """Whether a subagent that started has no card the person sees and so is to be tied to a headless ticket: the
        board keeps tickets (_tickets_known), no card was named for it, the agent did not move it, no earlier run of it
        has a card (_task_cards), and the tag of the turn it started in has none (_shown_card: a card's turn needs
        none; a tag that already has its ticket still passes, and _ticket_for hands that ticket back with no call to
        the board). A subagent a cycle of the agent's own started waits until that cycle ends, whose card is found
        then (_cycle_ended), as before tickets."""
        if binding is None or not self._tickets_known or binding.card is not None or binding.moved:
            return False
        if isinstance(binding.tag, acp.Cycle) and not getattr(binding.tag, "over", False):
            return False
        with self._bind_lock:
            if binding.task and binding.task in self._task_cards:
                return False
        return _shown_card(self._card_of(binding.tag)) is None

    def _ticket_for(self, tag):
        """The headless ticket of a tag, made when none is: no tag (no turn and no cycle open) is self._loose. Asked of the
        board once for each tag, under one operation id however often it is sent (so a try that failed on a lost
        answer makes no second one) and tried twice on a failure; on the binder's thread, one at a time
        (_ticket_lock). A tag whose card is a ticket already (the message that tells of cut-off workers whose card
        is a ticket, a cycle that handed back a ticket worker's report) is that ticket. None when the board does not
        know the ask (_tickets_known is False from then on, and subagents are tied to no card as before) or could
        not be asked."""
        tag = tag if tag is not None else self._loose
        with self._ticket_lock:
            held = tag.card if cards.is_ticket(getattr(tag, "card", None)) else getattr(tag, "ticket", None)
            if held:
                return held
            if not self._tickets_known:
                return None
            if getattr(tag, "ticket_op", None) is None:
                tag.ticket_op = secrets.token_hex(16)
            ticket = None
            for attempt in range(2):
                try:
                    ticket, known = cards.new_ticket(self.api, self.lane, self._ticket_kind(tag), tag.ticket_op)
                except cards.BoardError as problem:
                    if attempt:
                        self.owner.note("could not ask the board for a headless ticket for a subagent started in a "
                                        "message with no card (%s); it stays tied to no card (lane %s)"
                                        % (problem, self.lane))
                    continue
                if not known:
                    self._tickets_known = False
                    self.owner.note("the board keeps no headless tickets, so a subagent started in a message with no "
                                    "card stays tied to no card, as before (lane %s)" % self.lane)
                    return None
                break
            if ticket is None:
                return None
            tag.ticket = ticket
        self._live()
        return ticket

    def _tie_to_ticket(self, task, binding):
        """Tie a subagent to the headless ticket of the turn it started in, when no card was named for it
        (_needs_ticket): as for a card the board gave, so every lookup by its key or ID finds it (_named_card), a
        later run of it keeps it, and the record holds it (_record_workers). True when it was tied. Nothing is posted
        on the ticket when the worker ends: the agent is told its work ended with no card known (_settle_ends)."""
        if not self._needs_ticket(binding):
            return False
        ticket = self._ticket_for(binding.tag)
        if ticket is None:
            return False
        with self._bind_lock:
            if binding.card is not None or binding.moved or (task and task in self._task_cards):
                return False        # a card was named for it, or the agent moved it, while the ticket was asked for
            binding.card = ticket
            if task:
                self._task_cards[task] = ticket
                self._task_also.pop(task, None)
                while len(self._task_cards) > BINDINGS_KEPT:
                    self._task_cards.pop(next(iter(self._task_cards)))
        self.owner.note("tied a subagent started in a message with no card to that message's headless ticket (lane %s)"
                        % self.lane)
        self._record_workers()
        return True

    def _tie_cycle_workers(self, cycle):
        """A cycle of the agent's own ended with no card the person sees found for it: each subagent started in it
        that no card was named for is tied to a headless ticket now (the binder's "ticket" job), the one the cycle's
        card is when that is a ticket (a hand-back of a ticket worker's report), else a ticket of the cycle's own. A
        cycle whose card was found leaves them to it, as before tickets (_cycle_ended)."""
        cycle.over = True
        if _shown_card(cycle.card) is not None:
            return
        with self._bind_lock:
            held = [(key, binding) for key, binding in self._bindings.items() if binding.tag is cycle]
        for key, binding in held:
            if self._needs_ticket(binding):
                self._binds.put(("ticket", key, binding.task, binding))

    def _let_go_if_quiet(self):
        """When nothing of the agent's runs (no turn open, no cycle of its own),
        ask the board to let go of a card the agent named that no subagent
        followed: the call was made inside a turn or a cycle, and the subagent
        would have started in that same one, so it is stale now. Called as each
        hand-over finishes and each cycle ends, both after the client read
        any start of a subagent of that turn or cycle, so the take of that
        subagent is queued first."""
        client = self.client
        if not self._worker_card_known or client is None:
            return
        if client.turns_open() == 0 and not client.cycle_open():
            self._binds.put(("let go if still quiet", None, None, None))

    def _still_quiet(self):
        """Whether the let-go _let_go_if_quiet queued may be asked now that the
        binder has come to it, perhaps after slow takes: no job waits behind it
        (a take there is of a subagent a later turn or cycle started, whose call
        it would drop before that take, and the end of that turn or cycle queues
        a let-go of its own), and the agent still has no turn and no cycle open
        (one that opened since may have named a card for a subagent it is yet to
        start, and its end queues one too). So a let-go only ever drops calls of
        turns and cycles that ended before it, and the last one is always asked.
        True with no program, as before."""
        client = self.client
        return self._binds.empty() and (client is None or (client.turns_open() == 0 and not client.cycle_open()))

    def _named_card(self, key, task, wait):
        """The card the agent named for a subagent, or None: the binding under
        key (waited for when wait is True, which only a caller holding no lock
        may do; else not counted until the board answered), or the one a call
        tied to a task of the same id (a later run of a subagent started
        earlier). Takes only _bind_lock, which nothing takes before _ask_lock."""
        with self._bind_lock:
            binding = self._bindings.get(key) if key is not None else None
        if binding is not None:
            if wait:
                while not binding.done.wait(1):
                    if self.stopping.is_set():
                        break
            if binding.done.is_set() and binding.card is not None:
                return binding.card
        with self._bind_lock:
            return self._task_cards.get(task) if task else None

    def _card_for(self, key, task, tag, wait):
        """The card everything about a subagent goes to: the card the agent
        named for it (_named_card), else the card of the turn or cycle it was
        started in (tag), as before any call was made."""
        named = self._named_card(key, task, wait)
        return named if named is not None else self._card_of(tag)

    def _worker_card(self, key):
        """The card the worker key was started for, or None: no such worker,
        or its card is not known yet. Waits for the board's answer to the ask
        made as it started, so it is called with no lock held."""
        if key is None:
            return None
        with self._ask_lock:
            one = self._workers.get(key)
        if one is None:
            return None
        return self._card_for(key, one.get("id"), one["tag"], wait=True)

    def _also_cards(self, key, one):
        """The cards a worker counts for besides its own, as the agent moved it with also (move_worker); empty
        for any other."""
        with self._bind_lock:
            return set(self._task_also.get(one.get("id") or key, ()))

    def move_worker(self, agent, worker, card, also):
        """The agent's call to say a worker that runs now (a Claude Code worker's agent ID, a Codex subagent's path
        or thread, a paused one included) belongs to another card from here: the board asked (POST
        /worker-card/move, Lanes.move_worker) and this is the operator's own record of which card a worker is for,
        which is all the call changes; which cards are green follows from it (live_cards), as for a worker tied as
        it started. The worker is tied to card for all its runs, so its result, its requests for an OK and its
        blocked steps go there from now (one already being asked stays where the person sees it), the board's
        rules hear it started there, and the record keeps it. With also it counts as well for each card it
        counted for until now, whose green stays; without, those cards are left. (True, {"ok", "from": the card it
        counted for, None for none, "unchanged": True when it already was so}), or (False, words), all checked
        before anything changes: not this project's agent, no such worker running (unknown, ended, another agent's
        or project's), the agent ending."""
        if agent != self.name:
            return False, ("%s is not this project's agent, which is %s: name yourself with the code name the "
                           "operator gave you. A worker does not make this call." % (agent, self.name))
        if self.stopping.is_set():
            return False, "this project's agent is ending, so no worker can be moved now: try again once it is back"
        self._reconcile()
        told = None
        with self._ask_lock:
            found = next(((k, one) for k, one in self._workers.items()
                          if worker and worker in (one.get("id"), one.get("path"))), None)
            if found is None:
                return False, ("no worker of this project's agent runs under that ID: it may have ended, or belong "
                               "to another agent or project. Name a running worker by its agent ID (for Codex, the "
                               "subagent's path)")
            key, one = found
            task = one.get("id")
            with self._bind_lock:
                binding = self._bindings.get(key)
                waiting = binding is not None and not binding.done.is_set()    # counts for no card until it is known
                named = binding.card if binding is not None and binding.card is not None else \
                    self._task_cards.get(task) if task else None        # (_named_card, whose lock this holds)
                before = None if waiting else (named if named is not None else self._card_of(one["tag"]))
                before = _shown_card(before)        # a worker tied to a headless ticket has no card to leave: null
                kept = set(self._task_also.get(task or key, ()))
                keep = (({before} if before is not None else set()) | kept) - {card} if also else set()
                if before == card and keep == kept:
                    return True, {"ok": True, "from": before, "unchanged": True}
                if binding is None:
                    binding = self._bindings[key] = _Binding()
                    binding.done.set()
                    while len(self._bindings) > BINDINGS_KEPT:
                        self._bindings.pop(next(iter(self._bindings)))
                binding.card, binding.moved = card, True
                if task:
                    self._task_cards[task] = card
                    while len(self._task_cards) > BINDINGS_KEPT:
                        self._task_cards.pop(next(iter(self._task_cards)))
                if keep:
                    self._task_also[task or key] = keep
                else:
                    self._task_also.pop(task or key, None)
                while len(self._task_also) > BINDINGS_KEPT:
                    self._task_also.pop(next(iter(self._task_also)))
            reported = one.get("reported")
            if reported not in (None, "cut off") and reported != card:
                one["reported"] = card      # the board's rules hear it started on the card it is for now
                told = one.get("id") or one.get("name") or str(key)
        if told is not None:
            self._work_event("worker", "started", card, told)
        self._move_results(key, task, card)
        self._record_workers()
        self._live()
        self._report_workers()
        self.owner.note("moved a worker to the card the agent named for it%s (lane %s)"
                        % (", which it also keeps counting for its other cards" if keep else "", self.lane))
        return True, {"ok": True, "from": before}

    def _move_results(self, key, task, card):
        """A worker moved to card (move_worker): its results not posted yet and not being posted (a pause's, whose
        worker waits on work of its own, or an earlier run's end) go there with it, so what the agent writes about
        them, in the cycle that hands its report back too, is posted there. Each is made again for card, whose last
        reply is read afresh (_read_ref); the one it replaces is posted nowhere."""
        made = []
        with self._results_cv:
            for i, old in enumerate(self._results):
                if old.state != "pending" or old.card == card or old.key is None \
                        or not (old.key == key or (task and old.ident == task)):
                    continue
                new = _Result(card, old.run, old.key, old.name, old.status)
                new.at, new.ident, new.call, new.since = old.at, old.ident, old.call, old.since
                new.restarted, new.cause = old.restarted, old.cause
                old.state = "dropped"
                self._results[i] = new
                made.append(new)
            self._results_cv.notify_all()
        for result in made:
            thread = threading.Thread(target=self._read_ref, args=(result,), daemon=True)
            thread.start()
            self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _worker_started(self, key, info):
        """A subagent runs in the background (on the client's reader thread):
        a worker for the card the agent named for it, else the card of the
        turn it was started in, which the record keeps (workers) with its ID,
        so a restart tells the agent of it. A Codex subagent (kind thread) is
        one too: it counts as work, and the record names its thread and path.
        When each run started is kept, for its end (_noted_in_run); a pause is
        no end, so the run that goes on after it (its wake, or one the agent
        sends on) keeps the start of the run that paused."""
        with self._ask_lock:
            # a run of a worker that paused (acp.PAUSED) told by a call of its own replaces the paused one
            for other in [k for k, one in self._workers.items() if k != key and one.get("paused")
                          and info.get("id") and one.get("id") == info.get("id")]:
                del self._workers[other]
                self._run_starts.pop(other, None)
            self._workers[key] = {name: info.get(name) for name in ("name", "tag", "id", "call", "path")}
            self._workers[key]["kind"] = info.get("kind") or "task"
        # its note, if any, counts for its end once written since
        self._run_starts[key] = self._paused_runs.pop(info.get("id"), None) or time.time()
        self._record_workers()
        self._live()
        self._report_workers()

    def _record_results(self):
        """The record's workers again, for a result that settled or whose card's last reply was read: it is kept
        until then (_record_workers), and a restart in between must not lose it."""
        self._record_workers(reconcile=False)

    def _record_workers(self, reconcile=True):
        """The record's workers: each worker running now, with its card (the
        one the agent named for it, else its turn's: _card_for), name, ID and,
        for a Claude worker the Agent call that first started it, for a Codex
        one its path (see the top of this file). Written whenever one starts or
        ends, and once the board said which card the agent named for one
        (_binder), one write at a time, so the later write is the newer list;
        and not at all once the agent is being ended (stopping): the ends
        Claude Code and its adapter report as they shut down are not written,
        so the record holds exactly the workers that were running when the end
        began, which are the ones it cut off. What the agent program's own list
        says is compared first (_reconcile), so a worker it no longer holds is
        not written. A worker that ended is kept too, marked ended with how it
        ended, until its result settles (see _Result): the agent's cycle that
        answers its end, or a message telling the agent of it, posts it, or it
        is dropped or held; so a quit between the end and the post does not
        lose it. At most ENDED_KEPT of those are kept, the newest. A pause's
        result is not one of them (_paused) while its worker still runs, and is
        once the worker was stopped (_stopped)."""
        if reconcile and not self.stopping.is_set():
            self._reconcile()
        with self._record_workers_lock:
            if self.stopping.is_set():
                return
            with self._ask_lock:
                kept = [{"card": self._card_for(key, one.get("id"), one["tag"], wait=False), "name": one["name"], **{
                    name: one[name] for name in ("id", "call", "path") if one.get(name)}}
                    for key, one in self._workers.items()]
                # a pause's result is no end: its worker is kept above, still running (_paused), unless it was stopped
                # since, which made the result's status the stop's (_stopped)
                waiting = [r for r in self._results if r.key is not None and r.card is not None
                           and r.state in ("pending", "posting") and r.status != acp.PAUSED]
            if len(waiting) > ENDED_KEPT:
                self.owner.note("more than %d ended workers' results wait to be posted; the oldest are no longer "
                                "kept in the record (lane %s)" % (ENDED_KEPT, self.lane))
                waiting = waiting[-ENDED_KEPT:]
            for r in waiting:
                one = {"card": r.card, "name": r.name or "", "ended": r.status or "completed"}
                one.update({name: value for name, value in (("id", r.ident), ("call", r.call), ("run", r.run))
                            if value})
                if r.ref_ready.is_set() and isinstance(r.ref, str):
                    one["ref"] = r.ref
                kept.append(one)
            self._record_own(workers=[one for one in kept if one["card"] is not None])

    def _worker_ended(self, key, info, status):
        """A worker ended (on the client's reader thread), matched by the
        exact id of the call that started it (acp.py). Nothing is posted for
        one that was stopped (STOPPED), except in the cycle that hands its report
        back (_stopped), nor for one stopped for a handoff that
        left its note (_noted_in_run); for any other, what the agent writes about
        it is to be posted on its card: the agent's own cycle that answers its
        end (_cycle_ended), else a message telling the agent of it once it is
        quiet (_settle_ends). The card's last reply is read at once, on a
        thread of its own (_read_ref), before the agent can write about the
        end, so a reply the agent then posts there itself is told apart. A
        Claude Code worker that failed because its own requests failed on a
        dropped network (acp.worker_network_lost) is cut off, not finished: it
        has no result, its card stays on the list of cards with work running, and
        the agent is told to carry it on once the connection is back (_drop,
        _tell_dropped). An end that is only a pause (acp.PAUSED: the worker waits on background
        work of its own) is no end: the worker runs on and counts, and its
        next end is its real one (_paused); what the agent writes about the
        report it handed back is posted all the same."""
        if status == acp.PAUSED:
            self._paused(key, info)
            return
        with self._ask_lock:
            gone = self._workers.pop(key, None)
            kept = self._pause_refs.pop((gone or {}).get("id") or info.get("id"), None)    # its pause ends here
        self._looked = False        # something ran outside the listen loop: a due handoff looks for its moment again
        # whether its end has a result to post is settled before the record is written, and the result kept before,
        # so the record lists the worker as ended until that result settles (_record_workers)
        why, result = None, None
        agy_tag = info.get("tag")
        if (gone or info).get("kind") == "agy" and self._answers(agy_tag) \
                and agy_tag.card == self._card_for(key, (gone or info).get("id") or info.get("task"), agy_tag, wait=False):
            # an agy worker ends with the turn that waited for it (acp.Client._agy_ended), and what the agent writes
            # in that turn is the turn's reply, posted on the turn's card: the worker's card when it is that one.
            # Nothing more is told to the agent about its end, so no message that nobody typed is sent to agy for
            # it. A worker tied to another card than its turn's, or started in a message with no card, takes the
            # ordinary path below, so its report is told to the agent and posted on its own card
            why = "an agy worker ended with its turn, whose reply is posted on the card, so nothing more is posted for it (lane %s)" % self.lane
            self._note_stopped(key, (gone or {}).get("id") or info.get("id"), status in STOPPED)
        elif gone is not None and gone.get("kind") == "thread":
            why = ""    # a Codex subagent: its result comes through late work (_late), which leaves one stopped for
                        # the handoff with its note unposted, as for any step it started. Its thread is the same for
                        # every run, so its last end says whether it was stopped
            self._note_stopped(key, gone.get("id"), status in THREAD_STOPPED)
        elif status in STOPPED:
            why = "a worker was stopped, so nothing is posted for it (lane %s)" % self.lane
            self._note_stopped(key, (gone or {}).get("id") or info.get("id"))
            self._stopped(key, gone, info, status)
        else:
            # a later run of the worker (one a SendMessage call carried on) has a key of its own: its note is the one
            # named for the worker's ID, and counts if it was written in this run
            ident = (gone or {}).get("id") or info.get("id")
            note = self._note_of(key, ident)
            if note is not None and self._noted_in_run(key, note):
                why = "a worker stopped for the handoff left its note, so nothing is posted for it (lane %s)" % self.lane
            # it ended on its own: an earlier run's stop (one a quit cut off, say) no longer holds (_note_list)
            self._note_stopped(key, ident, False)
        dropped, wake = False, False
        if why is None:
            task = info.get("id") or info.get("task")
            with self._bind_lock:
                binding = self._bindings.get(key)
            card = self._card_for(key, task, info["tag"], wait=False)
            if status == "failed" and info.get("kind") != "thread" and _shown_card(card) is not None \
                    and not self.stopping.is_set() \
                    and (binding is None or binding.done.is_set()) and acp.worker_network_lost(info.get("error")):
                # its own requests failed on a dropped network, which no one chose: it is cut off, as a quit cuts one
                # off, and no result is made for it (_drop)
                dropped, wake = True, self._drop(card, gone, info)
                why = ("a worker was cut off by a network drop, so the agent is told to carry it on once the "
                       "connection is back (lane %s)" % self.lane)
            else:
                result = _Result(card, info["run"], key, info["name"], status)
                result.since = info.get("handed")
                if kept is not None and kept["run"] == info.get("run"):
                    result.kept = kept      # the same run that paused: no later run came in between
                result.ident = (gone or {}).get("id") or info.get("id")
                result.call = (gone or {}).get("call") or info.get("call")
                if binding is not None and not binding.done.is_set():
                    # it ended within moments of starting, before the board said which card the agent named for it: the
                    # card of its turn holds until that is known (_read_ref), ahead of its card's last reply
                    result.later = (key, task)
                with self._results_cv:
                    self._results.append(result)
                    start, self._settling_ends = not self._settling_ends, True
        self._record_workers()
        self._live()        # its card stays on the list while its result waits (below); one stopped leaves
        if gone is not None and not self.stopping.is_set() and gone.get("reported") != "cut off":
            # the board's rules hear it: started first if no card was known yet, then ended (a stop is not a finish)
            card = gone.get("reported") or self._card_for(key, gone.get("id"), gone["tag"], wait=False)
            ident = gone.get("id") or gone.get("name") or str(key)
            if not gone.get("reported"):
                self._keep_card(gone.get("id"), card)
                self._work_event("worker", "started", card, ident)
            self._work_event("worker", "ended", card, ident, "stopped" if status in STOPPED or dropped else "finished")
        if gone is not None and gone.get("kind") != "thread":
            self._run_starts.pop(key, None)     # a later run has a key of its own; a Codex subagent's keeps it (_late)
        self._paused_runs.pop((gone or {}).get("id") or info.get("id"), None)     # its real end: no run goes on
        if result is None:
            if why:
                self.owner.note(why)
            if wake:
                self._start_thread(self._tell_dropped)
            return
        targets = [(self._read_ref, (result,))] + ([(self._settle_ends, ())] if start else [])
        for target, args in targets:
            thread = threading.Thread(target=target, args=args, daemon=True)
            thread.start()
            self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _paused(self, key, info):
        """A worker Claude Code said ended while it only waits on background work of its own (acp.PAUSED, on the
        client's reader thread): it runs on, counts and keeps its card green, and its next end is its real one,
        measured from the card's last reply as it was here (_read_pause). Its report was handed back all the same,
        so the pause has a result, as an end has (_Result, status acp.PAUSED): the agent's own cycle that answers
        it (by its run, or the hand-back naming the worker) posts what the agent wrote last on its card
        (_cycle_ended), as for any end, else the agent is told of it once it is quiet (_settle_ends). It holds
        no entry in the record's workers, where the worker is still running, and the board's rules hear no end.
        One that left its handoff note in this run (_noted_in_run) has none, as an end that did has none."""
        with self._ask_lock:
            one = self._workers.get(key)
            if one is not None:
                one["paused"] = True
                if one.get("id") and key in self._run_starts:
                    self._paused_runs[one["id"]] = self._run_starts[key]
            ident = (one or {}).get("id") or info.get("id")
            call = (one or {}).get("call") or info.get("call")
        kept = self._read_pause(key, info)
        note = self._note_of(key, ident)
        if note is not None and self._noted_in_run(key, note):
            self.owner.note("a worker stopped for the handoff left its note, so nothing is posted for it (lane %s)"
                            % self.lane)
            return
        self._looked = False        # its result runs outside the listen loop: a due handoff looks for its moment again
        task = info.get("id") or info.get("task")
        with self._bind_lock:
            binding = self._bindings.get(key)
        result = _Result(self._card_for(key, task, info["tag"], wait=False), info["run"], key, info["name"],
                         acp.PAUSED)
        result.since, result.kept, result.ident, result.call = info.get("handed"), kept, ident, call
        if binding is not None and not binding.done.is_set():
            result.later = (key, task)      # paused within moments of starting: as for an end (_read_ref)
        with self._results_cv:
            self._results.append(result)
            start, self._settling_ends = not self._settling_ends, True
        self.owner.note("a worker paused to wait on background work of its own: what the agent writes about its "
                        "report is posted on its card, which stays green until the worker ends (lane %s)" % self.lane)
        targets = [(self._read_ref, (result,))] + ([(self._settle_ends, ())] if start else [])
        for target, args in targets:
            thread = threading.Thread(target=target, args=args, daemon=True)
            thread.start()
            self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _stopped(self, key, gone, info, status):
        """A Claude Code worker was stopped (_worker_ended, on the client's reader thread): its stop has no result.
        A pause's result of it still waiting (_paused) is told as a report whose worker was stopped since, not as
        one whose worker waits on (cards.LATE_STATUS), and the record keeps it as ended. A stop inside a cycle of the
        agent's own is kept until that cycle ends (_stops): Claude Code may hand the worker's report back before
        it says the worker ended, and the agent may stop the worker in that very cycle, so the stop comes before
        the hand-back, and that cycle's words are posted as for any hand-back (_cycle_ended); for any other cycle
        it is let go. One that left its handoff note in this run is not kept (_noted_in_run)."""
        ident = (gone or {}).get("id") or info.get("id")
        if not ident:
            return
        with self._results_cv:
            for result in self._results:
                if result.status == acp.PAUSED and result.ident == ident:
                    result.status = status
        client = self.client
        if self.stopping.is_set() or client is None or not client.cycle_open():
            return
        note = self._note_of(key, ident)
        if note is not None and self._noted_in_run(key, note):
            return
        card = self._card_for(key, ident, info["tag"], wait=False)
        with self._ask_lock:
            self._stops[ident] = {"key": key, "card": card, "run": info.get("run"), "name": info["name"],
                                  "call": (gone or {}).get("call") or info.get("call"), "status": status,
                                  "at": time.time()}
            while len(self._stops) > BINDINGS_KEPT:
                self._stops.pop(next(iter(self._stops)))

    def _read_pause(self, key, info):
        """A worker paused (_paused): its card's last reply is read now, on a thread of its own
        (_read_paused), and kept under the worker's ID with the run that paused, for its real end (_read_ref),
        which is then measured from here and not from the end, when the agent may have posted on the card itself,
        and for the pause's own result. One kept for each worker, at most BINDINGS_KEPT. Gives back what is kept,
        or None for a worker with no ID."""
        ident = info.get("id")
        if not ident:
            return None
        kept = {"run": info.get("run"), "card": None, "ref": None, "answered": False, "ready": threading.Event()}
        with self._ask_lock:
            self._pause_refs.pop(ident, None)
            self._pause_refs[ident] = kept
            while len(self._pause_refs) > BINDINGS_KEPT:
                self._pause_refs.pop(next(iter(self._pause_refs)))
        thread = threading.Thread(target=self._read_paused, args=(kept, key, info), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]
        return kept

    def _read_paused(self, kept, key, info):
        """Read the card of a worker that paused, as _read_ref reads it for an end (read with its hand-back's time
        when its report was handed back before the pause), once the board has said which card the agent named for
        it."""
        try:
            card = self._card_for(key, info.get("id"), info["tag"], wait=True)
            kept["card"] = card
            if card is None:
                return
            if info.get("handed") is None:
                kept["ref"] = self._ref_of(card)
            else:
                kept["ref"], kept["answered"] = self._ref_since(card, info["handed"])
        finally:
            kept["ready"].set()

    def _ref_since(self, card, since):
        """(the card's last reply, whether it is the agent's own post): the reply was made at or after since, when
        the cycle that handed a worker's report back opened, and is none of the operator's own posts (_own_posts).
        A card with no reply, or one that is gone, has none the agent made, and its time is not read."""
        ref = self._ref_of(card)
        if not ref:
            return ref, False
        ref, replied = self._ref_at(card)
        with self._own_lock:
            own = ref in self._own_posts.values()
        return ref, bool(ref) and replied is not None and replied >= since and not own

    def _read_ref(self, result):
        """A worker's result's ref: its card's last reply, read once no
        hand-over of the card that holds a claim is open (_ref_of). A result
        whose worker ended before the board said which card the agent named
        for it (later) takes that card first, while nothing took the result:
        a cycle that answered the end meanwhile keeps it on its turn's card,
        as before any call (_cycle_ended). A worker whose report was handed
        back before Claude Code said it ended (since) is read after the agent
        wrote: a reply on the card made since that cycle opened, and none of
        the operator's own, is the agent's own post there, so nothing more is
        posted or told for the result. A pause's result, and the real end of a
        worker that paused in the same run, take the reply read at the pause
        instead (kept, _read_pause)."""
        try:
            later = result.later
            if later is not None:
                named = self._named_card(*later, wait=True)
                with self._results_cv:
                    if result.later is not None and result.state == "pending" and named is not None:
                        result.card = named
                    result.later = None
                    self._results_cv.notify_all()
            kept = result.kept
            if kept is not None:
                while not kept["ready"].wait(1):
                    if self.stopping.is_set():
                        break
            if kept is not None and kept["ready"].is_set() and kept["card"] == result.card \
                    and kept["ref"] is not None:
                # a worker that paused: measured from the pause (_read_pause)
                result.ref, answered = kept["ref"], kept["answered"]
            elif _shown_card(result.card) is not None and result.since is None:
                result.ref, answered = self._ref_of(result.card), False
            elif _shown_card(result.card) is not None:
                result.ref, answered = self._ref_since(result.card, result.since)
            else:
                answered = False        # no card, or a headless ticket: there is no reply to read
            if answered:
                self.owner.note("the agent posted on the card itself in a worker's hand-back, so nothing more is "
                                "posted (lane %s)" % self.lane)
                self._settle([result], "answered")
        finally:
            result.ref_ready.set()
            if result.key is not None:
                self._record_results()      # its ref, and the card it was named for, are kept with it
            self._live()        # the card of a worker that ended before its card was known is known now

    def _ref_of(self, card):
        """The id of the card's last reply ("" for a card with none), read off
        the board once no hand-over of the card that holds a claim is open, so
        the reply of a turn on the card that was being posted counts as
        before; None when the card is gone or the agent was stopped first.
        Tries until the board answers."""
        return self._card_read(card, cards.last_reply, None)

    def _ref_at(self, card):
        """(the id of the card's last reply, when it was made), read as _ref_of
        reads it: (None, None) when the card is gone or the agent was stopped
        first."""
        return self._card_read(card, cards.last_reply_at, (None, None))

    def _card_read(self, card, read, stopped):
        """What read (cards.last_reply or last_reply_at) says of the card, once
        no hand-over of it that holds a claim is open, trying until the board
        answers; stopped when the agent was stopped first."""
        fails = 0
        while not self.stopping.is_set():
            with self._handed_lock:
                busy = any(h.card == card and h.mine is not None and not h.finished for h in self._open_hands)
            if busy:
                self.stopping.wait(0.5)
                continue
            try:
                return read(self.api, card)
            except cards.BoardError:
                self.stopping.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
                fails += 1
        return stopped

    def _cycle_ended(self, cycle):
        """A cycle of the agent's own ended (on the client's reader thread). Its
        result names the runs of the workers' ends it answered (acp.Cycle.runs),
        so each is matched by its exact run. What the agent wrote last in it is
        posted on the card of each worker whose end it answered (_post_cycle), a
        pause's included (_paused: the worker waits on work of its own, and its
        report was handed back), and the workers started in it are for the first
        of those cards. A worker the agent stopped in the cycle that hands its
        report back, before Claude Code said it ended, has a result made here
        (_stopped), so those words are posted too; a stop the cycle kept for any
        other worker is let go. A cycle
        a turn took over (taken) holds no words of its own: an end it took in
        on its own card's turn is carried by that turn's reply, and any other
        is told to the agent once it is quiet (_settle_ends)."""
        self._let_go_if_quiet()
        made, start = None, False
        with self._ask_lock:
            # a hand-back names the worker's task, not a run (acp.Cycle.runs holds its last run only), and the report
            # it hands back is of every end of that worker still waiting: a worker a SendMessage carried on after it
            # ended has two, and the agent's words about it answer both, so neither is told to the agent again
            mine = [r for r in self._results if r.state == "pending" and (
                (r.run is not None and r.run in cycle.runs)
                or (cycle.handed is not None and r.ident is not None and r.ident == cycle.handed))]
            for result in mine:
                result.later = None     # answered before the board said which card was named: its turn's, as before
            stops, self._stops = self._stops, {}
            stop = stops.get(cycle.handed) if cycle.handed is not None and cycle.taken is None else None
            if stop is not None and stop["at"] >= cycle.opened and _shown_card(stop["card"]) is not None \
                    and not any(r.ident == cycle.handed for r in mine):
                # the worker was stopped in this cycle, which hands its report back: its result, as the hand-back
                # would have made it had it come first (acp.py), read as one made since the cycle opened (_read_ref)
                made = _Result(stop["card"], stop["run"], stop["key"], stop["name"], stop["status"])
                made.since, made.ident, made.call = cycle.opened, cycle.handed, stop["call"]
                self._results.append(made)
                mine.append(made)
                start, self._settling_ends = not self._settling_ends, True
        if made is not None:
            self.owner.note("a worker was stopped in the cycle that hands its report back, so what the agent wrote "
                            "is posted on its card (lane %s)" % self.lane)
            for target, args in [(self._read_ref, (made,))] + ([(self._settle_ends, ())] if start else []):
                thread = threading.Thread(target=target, args=args, daemon=True)
                thread.start()
                self._threads = [t for t in self._threads if t.is_alive()] + [thread]
        if mine:
            # the workers it started are for the card of the first end it answered: what a cycle ran before a
            # prompt was taken into it is the cycle's (acp.py), so a cycle a turn took over is no exception
            cycle.card = mine[0].card
        elif cycle.handed is not None:
            # it handed back the report of a worker that has no result waiting (one stopped for the handoff, say):
            # the workers it started are for that worker's card, as the runbook says
            cycle.card = self._handed_card(cycle.handed)
        self._tie_cycle_workers(cycle)      # none found: what it started is tied to a headless ticket, as for any message
        if cycle.card is not None:
            with self._ask_lock:
                launched = any(one["tag"] is cycle for one in self._workers.values())
            if launched:
                self._record_workers()
                self._live()
                self._report_workers()
        if cycle.taken is not None:
            tag = cycle.taken.tag
            own = isinstance(tag, _Hand) and tag.mine is not None
            took = [r for r in mine if own and r.card is not None and r.card == tag.card]
            self._settle(took, "dropped")
            if took:
                self.owner.note("a worker's end came in a turn on its own card, whose reply carries it (lane %s)"
                                % self.lane)
            return
        if not mine:
            if cycle.last_message().strip():
                self.owner.note("an agent wrote with no turn open about no worker's end the operator knows of; "
                                "nothing was posted (lane %s)" % self.lane)
            return
        text = cycle.last_message()
        if not text.strip():
            self._settle(mine, "dropped")
            self.owner.note("an agent wrote nothing when a worker ended, so nothing was posted (lane %s)" % self.lane)
            return
        by_card = {}
        for result in mine:
            if _shown_card(result.card) is not None:     # one with no card, or a headless ticket, is told to the agent
                by_card.setdefault(result.card, []).append(result)      # (_settle_ends)
        if len(by_card) > 1:
            # one model call answered ends for workers of several cards: its one text belongs to no single card, so
            # it is posted on none, and each card's end is told to the agent in a message of its own (_settle_ends),
            # unless the agent posted on the card itself first
            self.owner.note("an agent wrote one text about workers of %d cards, so it was posted on none and each "
                            "card's end is asked for on its own (lane %s)" % (len(by_card), self.lane))
            return
        for card, results in by_card.items():
            live = self._take_results(results)
            if not live:
                continue
            thread = threading.Thread(target=self._post_cycle, args=(card, text, live), daemon=True)
            thread.start()
            self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _handed_card(self, task):
        """The card of the worker whose ID is task, whose report a cycle handed back: the card a call, a move or a
        restart tied it to, else the card of the worker still counted under that ID (a paused one stays), or None."""
        with self._bind_lock:
            card = self._task_cards.get(task)
        if card is not None:
            return card
        with self._ask_lock:
            found = next(((key, one) for key, one in self._workers.items() if one.get("id") == task), None)
            if found is None:
                return None
            return self._card_for(found[0], task, found[1]["tag"], wait=False)

    def _post_cycle(self, card, text, results):
        """Post what a cycle wrote on a worker's card, by _post_result's rules,
        measured against the card's last reply as it was when the newest of
        those workers ended (_read_ref). When that could not be read (the card
        is gone, or the agent was stopped), nothing is posted: the results go
        back to pending, and are told to the agent once it is quiet
        (_settle_ends)."""
        for result in results:
            while not result.ref_ready.wait(1):
                if self.stopping.is_set():
                    return
        ref = results[-1].ref
        if ref is None:
            with self._results_cv:
                for result in results:
                    if result.state == "posting":
                        result.state = "pending"
                self._results_cv.notify_all()
            self.owner.note("a card's last reply could not be read when a worker ended, so its end is told to the "
                            "agent in a message instead (lane %s)" % self.lane)
            return
        self._post_result(card, text, ref, results)

    def _take_results(self, results):
        """The results still pending, now posting, so nothing else takes them."""
        with self._results_cv:
            live = [r for r in results if r.state == "pending"]
            for result in live:
                result.state = "posting"
            self._results_cv.notify_all()
        return live

    def _card_lock(self, card):
        """The lock the operator's own posts on the card with no claim (a
        worker's result, a request for an OK, the lines for blocked steps an
        older board is given) go under, one at a time, so each is kept
        (_mark_own) before the next."""
        with self._own_lock:
            return self._post_locks.setdefault(card, threading.Lock())

    def _mark_own(self, card, posted):
        """Keep a post of the operator's own on the card with no claim, from
        the board's answer to it (posted): the reply it made, and the one it
        followed. An answer that names neither (an older board) keeps nothing."""
        made = posted.get("replyId") if isinstance(posted, dict) else None
        followed = posted.get("after") if isinstance(posted, dict) else None
        if not (isinstance(made, str) and made and isinstance(followed, str)):
            return
        with self._own_lock:
            self._own_posts[(card, followed)] = made
            while len(self._own_posts) > OWN_POSTS_KEPT:
                self._own_posts.pop(next(iter(self._own_posts)))

    def _own_ref(self, card, ref):
        """ref, the card's last reply as read for a result, moved past each
        reply the operator itself posted there after it (_mark_own): another
        worker's result, a request for an OK or lines for blocked steps are
        no reply the result gives way to. A reply anyone else posted stops the
        move, so the result is not posted after it."""
        return self._own_chain(card, ref)[-1]

    def _own_chain(self, card, ref):
        """ref and each reply the operator itself posted on the card after it, one after the other (_own_ref
        gives the last)."""
        chain, seen = [ref], set()
        with self._own_lock:
            while (card, ref) in self._own_posts and ref not in seen:
                seen.add(ref)
                ref = self._own_posts[(card, ref)]
                chain.append(ref)
        return chain

    def _post_result(self, card, text, ref, results):
        """Post text, what the agent wrote about work for the card that ended
        after the card's turn, for results (taken for posting, _take_results;
        one a hand-over of the card settled meanwhile is not posted), with
        cards.post_result: under one operation id for every try, so a post sent
        again after its answer was lost shows once; only while the card's last
        reply is still ref, or a reply the operator itself posted there after
        it (_own_ref), so nothing goes after a reply anyone else posted there
        since (the agent's own, say); and only while nothing waits on the card
        and the lane does not hold it, as new words mean the text is not
        posted: the card's next hand-over then says so (_take_held). Tries
        until the board answers or the agent is stopped. A headless ticket is no
        card: nothing is posted on it, and its results are dropped."""
        with self._results_cv:
            live = [r for r in results if r.state == "posting"]
        if not live:
            return
        if cards.is_ticket(card):
            self.owner.note("an agent wrote about work that ended in a message with no card; nothing was posted "
                            "(lane %s)" % self.lane)
            self._settle(live, "dropped")
            return
        if not text.strip():
            self._settle(live, "dropped")
            return
        op, fails, outcome = secrets.token_hex(16), 0, "dropped"
        lock = self._card_lock(card)
        while not self.stopping.is_set():
            with lock:
                try:
                    outcome, posted = cards.post_result(self.api, card, text, op, self._own_ref(card, ref))
                    self._mark_own(card, posted)
                    break
                except cards.Refused as problem:
                    self.owner.note("the board turned down what an agent wrote about work that ended after its turn "
                                    "(%s, lane %s)" % (problem, self.lane))
                    break
                except cards.BoardError:
                    pass
            self.stopping.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
            fails += 1
        # held results and the card's mark change together, so a hand-over waiting on this post sees both
        moved = self._settle(live, "held" if outcome == "waiting" else outcome, card if outcome == "waiting" else None)
        if outcome == "posted":
            self.owner.note("posted what an agent wrote about work that ended after its turn on the card it was "
                            "for (lane %s)" % self.lane)
            filed = posted.get("filed") if isinstance(posted, dict) else None
            if filed:
                self._tell_filed(card, filed)
        elif outcome == "answered":
            self.owner.note("a card had another reply before what an agent wrote about work that ended after its "
                            "turn could be posted, so it was not posted (lane %s)" % self.lane)
        elif outcome == "waiting" and moved:
            self.owner.note("words came on a card before what an agent wrote about work for it could be posted, so "
                            "it was not posted, and the card's next hand-over says so (lane %s)" % self.lane)

    def _settle(self, results, state, held=None, telling=False):
        """The results still pending or posting take state; the ones moved.
        held, when given and any moved, is a card whose next hand-over says a
        result for it was not posted (_take_held), marked in the same step.
        telling: the agent is told of the ones moved, in a message for each card
        (_settle_ends, _tell_late), so each result keeps the card it is told for
        (told: its own, None for a result with no card, which no card holds) and the card is counted in
        _telling in the same step, which keeps it on the list of cards with work
        running (live_cards) until that message's _Result is made."""
        with self._results_cv:
            moved = [r for r in results if r.state in ("pending", "posting")]
            for result in moved:
                result.state = state
            if held is not None and moved:
                self._held_cards.add(held)
            if telling:
                for result in moved:
                    result.told = _shown_card(result.card)      # a headless ticket's end is told as one with no card
                for card in {r.told for r in moved if r.told is not None}:
                    self._telling[card] = self._telling.get(card, 0) + 1
            self._results = [r for r in self._results if r.state in ("pending", "posting")]
            self._results_cv.notify_all()
        if moved:
            self._live()
            if held is not None:
                self._record_held()
            if state != "woken" and any(r.key is not None for r in moved):
                # no longer waiting: its entry leaves the record's workers. For a result the agent is told of
                # (woken) that is _tell_late's to do once the message's turn is in the record, so a quit between
                # still tells the agent
                self._record_results()
        return moved

    def _record_held(self):
        """The cards a result was held for (the person wrote first), in the record, so a restart does not lose the
        line their next hand-over says (_take_held)."""
        if self.stopping.is_set():
            return
        with self._results_cv:
            held = sorted(self._held_cards)
        self._record_own(held_cards=held)

    def _take_held(self, card):
        """Whether a hand-over of the card says that a result for it was not
        posted, since the person's words came first: one a post found words
        waiting for (held_cards), and every one for the card still pending,
        which is now not posted. A post on the card under way is waited for,
        RESULT_WAIT at most, so one that landed before the words is not said."""
        ends = time.monotonic() + RESULT_WAIT
        with self._results_cv:
            while not self.stopping.is_set() and any(r.card == card and r.state == "posting" for r in self._results):
                left = ends - time.monotonic()
                if left <= 0:
                    break
                self._results_cv.wait(min(left, 0.5))
            held = card in self._held_cards
            self._held_cards.discard(card)
            mine = [r for r in self._results if r.card == card]
        if held:
            self._record_held()
        if self._settle(mine, "held"):
            held = True
            self.owner.note("words came on a card before what an agent wrote about work for it was posted, so it is "
                            "not posted, and the card's hand-over says so (lane %s)" % self.lane)
        return held

    def _settle_ends(self):
        """Workers' ends that no cycle of the agent's own answered (a turn took
        them in, the cycle's result named no run, or the card's last reply
        could not be read): once the agent is quiet, no turn and no cycle of
        its own open and nothing of its own (a worker's steps do not count)
        for WORKER_SETTLE seconds, it is told of them in one message per card
        (_tell_late), whose answer is posted on the card. An end with no card
        known is told in one message with no card (_tell_unplaced), whose
        answer is posted nowhere."""
        try:
            while not self.stopping.wait(1):
                with self._ask_lock:
                    pending = [r for r in self._results if r.state == "pending" and r.key is not None]
                    if not pending:
                        return
                client = self.client
                if client is None or client.turns_open() or client.cycle_open() \
                        or client.own_idle_seconds() < WORKER_SETTLE:
                    continue
                # every end of a worker whose end is due goes in the same message: one that a SendMessage carried on
                # after it ended is told of once, not once for each end
                late = {r.ident for r in pending if r.ident is not None and acp.clock() - r.at >= WORKER_SETTLE}
                due = self._settle([r for r in pending if acp.clock() - r.at >= WORKER_SETTLE or r.ident in late],
                                   "woken", telling=True)
                by_card = {}
                for result in due:
                    by_card.setdefault(result.told, []).append(result)
                waiting = [card for card in by_card if card is not None]
                try:
                    for card, results in by_card.items():
                        if card is None:
                            if not self._tell_unplaced([(r.name, r.status) for r in results]):
                                return
                            continue
                        waiting.remove(card)
                        # measured against the card's last reply as it was when the newest of these workers ended
                        # (_read_ref), so a reply posted there since, the agent's own included, means it is not posted
                        for result in results:
                            while not result.ref_ready.wait(1):
                                if self.stopping.is_set():
                                    self._untell(card)
                                    return
                        ref = results[-1].ref if results[-1].card == card else None
                        restored = [r for r in results if r.restarted]
                        last = {r.ident: r for r in results if r.ident is not None}
                        once = [r for r in results if r.ident is None or last[r.ident] is r]    # a worker once
                        works = [(r.name, r.status, r.ident) if r.restarted else (r.name, r.status) for r in once]
                        if not self._tell_late(card, works, ref, (restored[0].cause or cards.QUIT) if restored else None):
                            return
                finally:
                    for card in waiting:
                        self._untell(card)
        finally:
            # whatever was told or let go leaves the record's workers, whichever way this ended
            self._record_results()
            # an end that came as this thread was ending starts it again
            with self._ask_lock:
                self._settling_ends = any(r.state == "pending" and r.key is not None for r in self._results) \
                    and not self.stopping.is_set()
                again = self._settling_ends
            if again:
                thread = threading.Thread(target=self._settle_ends, daemon=True)
                thread.start()
                self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    # -- workers a network drop killed
    def _start_thread(self, target):
        thread = threading.Thread(target=target, daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _drop(self, card, gone, info):
        """A Claude Code worker a dropped network killed (_worker_ended) is kept as one cut off: in _dropped, which
        holds its card green and the agent from going off, with no doubles (by its ID), and in the record's
        cut_off_workers, so a quit or a restart before the agent is told of it carries it on as it does a worker the
        quit itself cut off (_take_up_again). True when the thread that tells the agent of it (_tell_dropped) is not
        running and is to be started."""
        found = {"card": card, "name": (gone or info).get("name") or "",
                 **{name: value for name, value in (("id", (gone or {}).get("id") or info.get("id")),
                                                    ("call", (gone or {}).get("call") or info.get("call"))) if value}}
        with self._ask_lock:
            if all(_worker_id(other) != _worker_id(found) for other in self._dropped):
                self._dropped.append(found)
            wake, self._telling_dropped = not self._telling_dropped, True
        with self._cut_off_lock:
            kept = [one for one in self._own().get("cut_off_workers") or [] if isinstance(one, dict)]
            if all(not (isinstance(one.get("card"), str) and _worker_id(one) == _worker_id(found)) for one in kept):
                self._record_own(cut_off_workers=kept + [dict(found)])
        return wake

    def _tell_dropped(self):
        """Workers a network drop killed (_dropped) are carried on once the connection is back and the agent is quiet,
        no turn and no cycle of its own open and nothing of its own for WORKER_SETTLE seconds, so Claude Code's own
        cycle, which hands it the failure, has the chance to carry them on first (_subagent_started then takes them
        out). Then, for each card, one message with no card attached names them with their IDs and the rules
        (_tell_workers_cut_off, cards.NETWORK_CUT), and its answer is posted nowhere. A worker whose ID runs again
        and a card the board no longer shows are left out; the workers leave _dropped only once the message is
        sent, so the card never leaves the list of cards with work running in between. An end that comes while this
        runs is told by it too, or starts it again."""
        try:
            # at once when a server answers at the first try or none can be known (agents.own_servers)
            self._network_back("workers a drop stopped wait for it")
            while not self.stopping.wait(1):
                with self._ask_lock:
                    if not self._dropped:
                        self._telling_dropped = False       # an end that comes after this starts the thread again
                        return
                client = self.client
                if client is None or client.turns_open() or client.cycle_open() \
                        or client.own_idle_seconds() < WORKER_SETTLE:
                    continue
                with self._ask_lock:
                    due = list(dict.fromkeys(one["card"] for one in self._dropped))
                for card in due:
                    if not self._tell_dropped_card(card):
                        return
        except Exception:
            with self._ask_lock:
                self._telling_dropped = False
            raise

    def _tell_dropped_card(self, card):
        """_tell_dropped's message for one card's workers; False when the agent failed or was stopped."""
        with self._ask_lock:
            mine = [dict(one) for one in self._dropped if one["card"] == card]
            running = {one.get("id") for one in self._workers.values() if one.get("id")}
        told = [one for one in mine if one.get("id") not in running]
        if told and self._ref_of(card) is None:
            if self.stopping.is_set():
                return False
            self.owner.note("workers a network drop stopped were started for a card the board no longer shows, so "
                            "the agent is not told of them (lane %s)" % self.lane)
            told = []
        try:
            if told:
                self._tell_workers_cut_off(card, told, None, False, False, cards.NETWORK_CUT)
                if not self.stopping.is_set():
                    self.owner.note("told an agent to carry on %d worker(s) a network drop stopped (lane %s)"
                                    % (len(told), self.lane))
        finally:
            if not self.stopping.is_set():
                with self._ask_lock:
                    self._dropped = [one for one in self._dropped
                                     if not any(_worker_id(one) == _worker_id(gone) for gone in mine)]
                left = [one for one in mine if one not in told]
                if left:
                    self._cut_off_let_go(left)      # not told of (a run again, a card gone): the record lets go of them
                self._live()
        return not self.stopping.is_set()

    # -- what the agent reports: every usage report is seen here as it arrives, in order,
    # between turns as well, so the last one kept is the agent's latest
    def _update(self, params):
        update = params.get("update") if isinstance(params, dict) else None
        if isinstance(update, dict) and update.get("sessionUpdate") == "usage_update":
            self._usage(update)
        elif isinstance(update, dict) and self._late_work_wakes() \
                and (update.get("sessionUpdate") == "tool_call" or update.get("status") in acp.ENDED):
            self._live()        # a tool call began or ended: a command that runs on after its turn is on the list

    def _usage(self, update):
        """The agent's token use, kept in the record when it changed, and the
        auto-handoff rule judged on it (_judge): a report that falls under the
        threshold from at or above it is the agent's own compaction."""
        if not isinstance(update, dict) or not isinstance(update.get("used"), int) \
                or not isinstance(update.get("size"), int):
            return
        use = {"used": update["used"], "size": update["size"]}
        before = self._last_use if self._last_use is not None else self._own().get("usage")
        if use != self._last_use:
            self._last_use = use
            self._record_own(usage=use)
        self._judge(use, "compacted" if _over(before, _threshold(self.owner)) else "threshold")

    # -- the auto-handoff: when it is due, and the safe moment (see the top of this file)
    def _judge(self, use, why):
        """The auto-handoff rule on a usage report (use, {used, size}), at the
        threshold now: a conversation at or above it is due, which the
        record's handoff says, written once while it stays due; a due one under
        it is due no more, with a line in the log saying why (why: "compacted",
        the report fell from at or above the threshold, so the agent compacted
        the conversation; else "threshold", the threshold was raised above it).
        A record an earlier operator left (stage left, after three tries) is read
        as due first (_left_is_due). Nothing is judged on a report with no
        positive size, and a handoff that is further on than due is left to its
        own steps. A conversation that becomes due while the lane holds the
        claim of a turn has the listen call open now cut (_listen_wait): the
        board hands that call no card while the lane holds the claim, and the
        next one, made while the turn runs, hands over none (take=0), so the
        end of the turn that made it due is its safe moment."""
        percent = _threshold(self.owner)
        over = _over(use, percent)
        if over is None:
            return
        self._left_is_due()
        became = False
        with self._handoff_lock:
            marks = self._own().get("handoff")
            stage = marks.get("stage") if isinstance(marks, dict) else None
            if over and stage is None:
                self._record_own(handoff={"stage": "due", "since": int(now()), "doc": None, "tries": 0})
                self._looked = self._moment_said = False
                self._catch_up = 0
                self._handoff_skips = set()
                became = True
                self.owner.note("a handoff is due for lane %s: its conversation is at %d%% of its context window "
                                "(%d of %d tokens), at or above the auto-handoff threshold of %d%%"
                                % (self.lane, _percent_of(use), use["used"], use["size"], percent))
            elif not over and stage == "due" and not _note_list(_notes(marks)):
                # only a handoff that is merely due is dropped. One that is winding has paused workers and
                # their notes in the record, one that is writing is writing its doc, and one that is due again
                # with the notes of workers it stopped (its doc turn rolled back, or its doc was lost, or the
                # new conversation could not start) still owes them to the new conversation: a compaction or a
                # raised threshold ends none of them (the doc is written, the new conversation starts with the
                # notes). Entries of workers that ended on their own, with no note and their result posted,
                # owe nothing (_note_list), so they keep no handoff due
                self._record_own(handoff=None)
                if why == "compacted":
                    self._record_own(told=None)     # the next card says its code name again
                    self.owner.note("a handoff is no longer due for lane %s: its agent compacted the conversation "
                                    "to %d%% of its context window, under the auto-handoff threshold of %d%%"
                                    % (self.lane, _percent_of(use), percent))
                else:
                    self.owner.note("a handoff is no longer due for lane %s: the auto-handoff threshold is now "
                                    "%d%%, above the conversation's %d%% of its context window"
                                    % (self.lane, percent, _percent_of(use)))
        if became:
            with self._handed_lock:
                holding = self._kept is not None
            if holding and self._listening and not self.stopping.is_set():
                self.api.cut(cards.WAIT_ROUTE)

    def _left_is_due(self):
        """A record whose handoff an earlier operator left (stage left, after
        three tries: tries are no longer limited) is due again with its tries
        kept, so it is tried at its next safe moment, with a line in the log
        saying so once."""
        with self._handoff_lock:
            marks = self._own().get("handoff")
            if not (isinstance(marks, dict) and marks.get("stage") == "left"):
                return
            tries = marks["tries"] if _whole(marks.get("tries")) and marks["tries"] >= 0 else 0
            self._record_own(handoff={"stage": "due", "since": int(now()), "doc": None, "tries": tries})
            self._looked = self._moment_said = False
            self._handoff_skips = set()
        self.owner.note("the handoff of lane %s was left by an earlier operator after %d tries; it is due again and "
                        "tried at its next safe moment" % (self.lane, tries))

    def rejudge(self):
        """The threshold changed: the rule judged at once on the conversation's
        last usage report (the record's), so a lower threshold makes it due and
        a higher one clears a due mark under it."""
        self._judge(self._own().get("usage"), "threshold")

    def _handoff_due(self):
        """Whether this conversation's handoff is due now: the record says so
        (due, or winding while its workers are brought to a close), and its
        last usage report is still at or above the threshold (one raised while
        the agent was off clears the mark here, as _judge does)."""
        marks = self._own().get("handoff")
        if not (isinstance(marks, dict) and marks.get("stage") in ("due", "winding")):
            return False
        self.rejudge()
        marks = self._own().get("handoff")
        return isinstance(marks, dict) and marks.get("stage") in ("due", "winding")

    def _handoff_step(self):
        """The step of this conversation's handoff that waits for a safe
        moment, or None: "due", its doc is to be written (_handoff_due);
        "written", its doc is kept and the conversation is to end for it; or
        "fresh due", it ended for its doc once and was picked up again when
        the new conversation could not start, so it is to end again. A
        conversation started from a handoff that has not answered yet waits
        for its own handoff until it has."""
        if self._pending is not None:
            return None
        self._left_is_due()
        marks = self._own().get("handoff")
        stage = marks.get("stage") if isinstance(marks, dict) else None
        if stage == "written" and _switch_unwanted(self.owner, marks):
            if _threshold(self.owner) is None:
                return None         # whether the kept doc is still due is judged once the board's threshold comes
            # the setting went back before the conversation ended for its switch doc: the doc is not used
            self._unswitch(marks)
            marks = self._own().get("handoff")
            stage = marks.get("stage") if isinstance(marks, dict) else None
        if stage in ("written", "fresh due"):
            return stage
        if stage in ("due", "winding") and _threshold(self.owner) is None:
            return None         # no safe moment is taken for a doc before the board's threshold has come
        return "due" if stage in ("due", "winding") and self._handoff_due() else None

    def _unswitch(self, marks):
        """The kept doc of a switch (marks, stage written) is not used: the
        agent model setting no longer asks for the agent it was written for,
        so the handoff is cleared, or is due again when the conversation is at
        or above the threshold (the doc stays in the handoffs folder), with a
        line in the log."""
        with self._handoff_lock:
            if self._own().get("handoff") != marks:
                return
            handoff = _unswitched(marks, self._own().get("usage"), self.owner)
            self._record_own(handoff=handoff)
            if handoff is not None:
                self._looked = self._moment_said = False
                self._handoff_skips = set()
        self.owner.note(_unswitched_words(self.lane, marks))

    def handoff_marks(self):
        """The record's handoff of this conversation (a copy), or None."""
        marks = self._own().get("handoff")
        return dict(marks) if isinstance(marks, dict) else None

    def _listen_wait(self):
        """At the top of each listen call, after the agent model setting: how
        long the call waits, and whether it settles the safe moment of a due
        handoff (_listen, then _moment). The moment may have come when a step
        of a handoff waits for it (_handoff_step), nothing of the agent runs
        (looked at only) and the loop has not taken this moment since something
        last ran (looked): no listen call is then opened at all, so none hands
        the conversation a card that waits (cards and reminders waiting for the
        lane do not hold the moment back). While a step waits for its moment and can go ahead
        (HANDOFF_GOES_AHEAD; for a doc still to be written, in a project where
        it can be: _handoff_places), the calls wait HANDOFF_LISTEN at most, so
        the next look comes soon after the agent's work; no listen call is ever
        cut for it, since the board may be handing it the lane's next card at
        that instant. Else the call waits as any does. (wait, settles, take):
        take False while such a step waits and can go ahead, the agent has
        been handed a card since it started, and a turn of it runs holding its
        card's claim (kept), for an agent whose turns end of themselves
        (_turns_end_of_themselves), so that turn's end may be the moment:
        the call hands over no card (cards.take_card, take=0), which the board
        would hand it the instant the turn's reply lands, and only keeps the
        turn's claim; not while a request for the person's OK, or its answer,
        waits, whose answer comes as a claim (_claims_owed). Whatever else
        runs (a background command, a process it started, a worker, steps owed
        to a card, a result being posted) leaves the calls handing cards over
        as any, since its end does not come with a turn's. After a doc try
        that rolled back, the cards that waited then are taken first, as any
        are, before the moment is looked for again (catch_up, _moment). A
        moment taken for workers past their time (_winding_late) is not taken
        again for them until something has run."""
        wait = getattr(self.owner, "wait_seconds", WAIT_SECONDS)
        step = self._handoff_step()
        if step is None:
            self._looked = False
            self._block_said = None
            self._look_at, self._look_net = None, False
            self._bg_looked, self._bg_seen, self._bg_told, self._bg_late = None, {}, {}, set()
            return wait, False, True
        can = HANDOFF_GOES_AHEAD and (step != "due" or self._handoff_places()[2] is None)
        short = min(wait, HANDOFF_LISTEN) if can else wait
        if not self._handed_one:
            # an agent just started takes the card that started it first, and the moment is looked for at its end
            self._say_what_blocks(step, [("_handed_one", "False (no card handed to the agent since it started)")])
            return short, False, True
        if self._catch_up:
            # a doc try rolled back, or the agent was brought back: the cards that waited then go first, each as
            # any card does (_listen), the calls waiting as long as any, so a card held back while the person may
            # still be writing comes too
            self._say_what_blocks(step, [("_catch_up", "%d card(s) to take first, that waited when a doc try "
                                                       "rolled back or the agent was brought back" % self._catch_up)])
            return wait, False, True
        if self._look_owed():
            self._looked = False        # only time lifts what held the moment back: looked for again, nothing having run
        if not self._nothing_running(hold=False, workers_ok=step == "due"):
            self._looked = False
            if can and self._owed_while_busy() is not None:
                return 0, True, True    # only the agent's own background work holds it: a message is owed (_moment)
            self._say_what_blocks(step)
            with self._handed_lock:
                kept = self._kept is not None
            return short, False, not (can and kept and self._turns_end_of_themselves()) or self._claims_owed()
        if self._looked and (self._looked == "late" or not self._winding_late()):
            # workers winding down for the doc: look again soon, so the doc and the "stop now" message come
            # within seconds of the last worker's end, not up to a whole call later; with none left running (a
            # doc held back by the plan's mark, say) the calls wait as any, up to the time it is looked at again
            marks = self._own().get("handoff")
            with self._ask_lock:
                running = bool(self._workers)
            winding = running and isinstance(marks, dict) and marks.get("stage") == "winding"
            if winding:
                # what the doc waits for is said as any block is: when it changes, and else every HANDOFF_BLOCK_EVERY
                self._say_what_blocks(step, self._winding_blocks)
            else:
                self._block_said = None
            return (short if winding else self._until_look(wait)), False, True
        self._block_said = None
        return 0, True, True

    def _look_later(self, network=False, seconds=None):
        """Something only time lifts held a due handoff's safe moment back (the plan's limit mark held the doc, a
        turn of the operator's own was cut off by a dropped network, the message asking workers to stop was
        refused, or a doc try failed while stopped workers wait: _retry_doc): nothing of the agent runs meanwhile, so
        nothing would look again, and the moment is looked for again in HANDOFF_AGAIN seconds (seconds, when given:
        _look_owed), with the usage file read anew. network: and only once the agent's own servers can be reached."""
        self._look_at = acp.clock() + (HANDOFF_AGAIN if seconds is None else seconds)
        self._look_net = self._look_net or network

    def _look_owed(self):
        """Whether the moment is to be looked for again by time (_look_later): its time has come and, where a dropped
        network held it, the agent's own servers can be reached; if they cannot, a minute more is waited."""
        if self._look_at is None or acp.clock() < self._look_at:
            return False
        if self._look_net and not self._network_up():
            self._look_at = acp.clock() + HANDOFF_AGAIN
            return False
        self._look_at, self._look_net = None, False
        return True

    def _until_look(self, wait):
        """A listen call's wait (seconds), cut so the call ends when the moment is to be looked for again."""
        if self._look_at is None:
            return wait
        return max(1, min(wait, int(self._look_at - acp.clock()) + 1))

    def _network_up(self):
        """Whether the agent's own servers (agents.own_servers) answer now (reachable); True when they
        cannot be known."""
        servers = agents.own_servers(self.table.get(self.agent) or {}, getattr(self.owner, "environ", None),
                                     self.folder)
        return not servers or any(reachable(one) for one in servers)

    def _turns_end_of_themselves(self):
        """Whether the agent's turns end while its workers and background work
        go on: a client that takes background subagents (the Claude agent's,
        acp.py), or an agent woken for work that ended after its turn
        (late_work wake, Codex). Any other may hold a turn open for a worker
        after posting the card's reply itself, until the next card comes
        (acp.py), which a listen call handing no card would never bring."""
        return bool(getattr(self.client, "background_subagents", False)) or self._late_work_wakes()

    def _claims_owed(self):
        """Whether a request for the person's OK waits, is asked, or has an
        answer read off the board's state that waits for its claim (_route):
        its answer comes as a claim on a listen call, which a turn waits on,
        so the calls hand cards over as any. A request that ended unanswered
        (ended) leaves no turn waiting: the next words on its card come as the
        card does."""
        client = self.client
        with self._ask_lock:
            owed = self._asking is not None or bool(self._requests) or bool(self._early)
        return owed or (client is not None and bool(client.asking()))

    def _waiting_cards(self):
        """How many of the lane's cards wait on the board now, in its queue
        (the board's state: queuePos), or 0 when the board does not say."""
        try:
            status, state = self.api.call("GET", "/state", timeout=60)
        except cards.BoardError:
            return 0
        if status != 200 or not isinstance(state, dict):
            return 0
        return sum(1 for box in state.get("boxes") or []
                   if isinstance(box, dict) and box.get("project") == self.lane and box.get("queuePos"))

    def _moment(self):
        """The safe moment, on the listen thread, when the loop found it may
        have come (_listen_wait) and opened no listen call: when a step
        of the handoff still waits for it (_handoff_step: the doc is to be
        written, or the conversation is to end for its doc) and nothing of the
        agent runs (_nothing_running),
        the lane takes no card from here (no listen call is open, and one taken
        by another thread would be let go). The moment goes to the log, once
        each time the conversation becomes due, and to Lanes.hand_off, on this
        thread; when the handoff does not go ahead the agent takes cards again
        at once (stay_on), and the loop takes this moment no more until
        something has run. When its doc try rolled back (_handoff_back), the
        lane's cards waiting then are counted (_waiting_cards), and taken
        before the next try (catch_up, _listen_wait), so a failing doc never
        leaves the person's cards one per try. Going off is decided apart from
        it (_settling). False when the agent ended (its handoff went ahead)."""
        if self._handoff_step() is None:
            self._looked = False
            return True
        holds = getattr(self.owner, "holds", None)
        if callable(holds) and not holds(self):
            # brought back at the operator's start: its listen loop runs before Lanes keeps it among the running
            # (_reload_one), and the handoff goes ahead only for one kept there; looked for again in a moment
            self._looked = False
            self.stopping.wait(0.05)
            return True
        if not self._settling.acquire(blocking=False):
            return True         # the quiet watch is deciding whether the agent goes off
        try:
            due = self._handoff_step() == "due"
            owed = None         # the agent's own background work alone holds the moment: a message is owed (below)
            if not self._nothing_running(workers_ok=due):
                if HANDOFF_GOES_AHEAD:      # the doc being asked for, or kept: only its background work may be told
                    owed = self._owed_while_busy(gate=False)
                if owed is None or not self._nothing_running(workers_ok=True, background_ok=True):
                    self._looked = False
                    return True
            telling = owed is not None and owed[0] == "background"
            if not telling:
                self._looked = True
            if owed is None and not self._moment_said:
                self._moment_said = True
                self.owner.note("reached a safe moment for the due handoff of lane %s: nothing of its agent runs"
                                % self.lane)
            went = False
            self._backed = False
            try:
                if telling:
                    self._tell_background(owed[1], owed[2])
                else:
                    went = self.owner.hand_off(self)     # with workers running, they are told first (_wind_down)
            finally:
                if not went:
                    self.stay_on()
            if not went and self._looked is True and self._winding_late():
                self._looked = "late"       # the message to the workers is still owed: not looked for again until
                                            # something ran, or the time set by _look_later
            backed = not went and self._backed
        finally:
            self._settling.release()
        if backed and not self.stopping.is_set():
            self._catch_up = self._waiting_cards()
        return not self.stopping.is_set()

    # -- the handoff turn and the doc (see the top of this file)
    def write_handoff(self):
        """At the safe moment of a due handoff, on the listen thread, with the
        lane taking no card (Lanes.hand_off): the conversation writes its
        handoff doc by Facilitator's handoff instructions, in a turn of the
        operator's own, into the file the operator names in the project's
        handoffs folder. (path, text) of the doc once it is kept, with the
        record saying written, the doc made 0600 and listed in handover.md
        (Lanes.list_doc); None when no turn went (nothing is due, no handoffs
        folder, no instructions, the plan's limit near), the doc was refused, which
        rolled the handoff back (_handoff_back), or workers still run, which
        are brought to a close first (_wind_down). The doc's message names the
        notes the workers stopped for the handoff left (marks' notes), for the
        doc to name."""
        with self._handoff_lock:
            marks = self._own().get("handoff")
            if not (isinstance(marks, dict) and marks.get("stage") in ("due", "winding")):
                return None
            tries = marks["tries"] if _whole(marks.get("tries")) and marks["tries"] >= 0 else 0
            since = marks["since"] if _whole(marks.get("since")) else int(now())
            notes = _notes(marks)
        handoffs, instructions, why = self._handoff_places()
        near = self._limit_near() if why is None else None
        if near is not None:
            why = "the Claude plan's %s limit is at %d%%, at or above %d%%" % (LIMIT_NAMES.get(near[0], near[0]),
                                                                            near[1], HANDOFF_LIMIT_MARK)
        use = self._own().get("usage")
        percent = _threshold(self.owner)
        if percent is None:
            return None         # the board's threshold has not come: the doc is asked for when it has
        filled = _percent_of(use) if _over(use, percent) is not None else percent
        workers = self._running_workers()
        if why is None and workers:
            self._wind_down(marks, workers, handoffs, filled, percent)
            return None
        if why is None and not self._nothing_running(hold=False):
            return None         # the moment was let by for the agent's background work: the doc waits for it to end
        path = _doc_path(handoffs, self.lane, self.name, now()) if why is None else None
        if why is None and path is None:
            why = "no free name for its doc in the project's handoffs folder"
        if why is not None:
            if why not in self._handoff_skips:
                self._handoff_skips.add(why)
                if near is None:
                    # the project's next reply says so, once. The plan's limit near is the person's own standing
                    # rule (start nothing new at HANDOFF_LIMIT_MARK) and stays silent, with its line in the log
                    self.notice.add(cards.no_handoff_line(why))
                self.owner.note("a handoff of lane %s did not start: %s; its conversation goes on" % (self.lane, why))
            if near is not None:
                self._look_later()      # the usage file changes only while an agent works: it is read again
            return None
        tries += 1
        with self._handoff_lock:
            marks = self._own().get("handoff")
            if not (isinstance(marks, dict) and marks.get("stage") in ("due", "winding")):
                return None         # due no more since: a compaction, or a raised threshold
            self._record_own(handoff={"stage": "writing", "since": int(now()), "doc": path, "tries": tries,
                                      "notes": notes})
        self.owner.note("asked the agent of lane %s to write its handoff doc by Facilitator's handoff instructions "
                        "(try %d)" % (self.lane, tries))
        left = _note_list(notes)
        tag = _HandoffTurn("handoff")
        try:
            turn = self.client.start_prompt(cards.handoff_text(filled, percent, instructions, path, _day(now()), left,
                                                               name=self.name, lessons=_lessons_file(handoffs)),
                                           tag=tag)
        except acp.AcpError as problem:
            self._handoff_cut(since, tries, "the turn could not be sent (%s)" % _short(problem))
            self._fail(str(problem))
            return None
        self._handoff_wait(turn, tag)
        # a prompt the agent answered with an error, its program going on (the plan's limit reached, say), is
        # a turn that did not end well: it rolls back, and the agent goes on
        refused = turn.error is not None and not isinstance(turn.error, acp.AcpClosed)
        if (turn.error is not None and not refused) or self.stopping.is_set():
            self._handoff_cut(since, tries, "its turn did not end (%s)" % _short(turn.error or "the agent ended"))
            if turn.error is not None and not self.stopping.is_set():
                self._fail(str(turn.error))
            return None
        if turn.blocked:
            self.owner.note("auto mode blocked %d step(s) in the handoff turn of lane %s; nothing was posted for them"
                            % (len(turn.blocked), self.lane))
        text = None
        if refused:
            why = "its agent refused the turn (%s)" % _short(turn.error)
        elif tag.words:
            why = "the person answered its request for an OK with words, which stop the turn"
        elif tag.stopped:
            why = tag.stopped
        elif turn.stop_reason != "end_turn":
            why = "its turn ended with %s, not end_turn" % _short(turn.stop_reason or "no stop reason")
        else:
            text, why = _handoff_doc(path)
        if why is not None:
            self._handoff_back(since, tries - 1 if tag.uncounted and not refused else tries, why)
            if refused and self._network_dropped(turn.error):
                self._look_later(network=True)      # no card turn comes to send it again: it is looked for again
            return None
        with self._handoff_lock:
            self._record_own(handoff={"stage": "written", "since": int(now()), "doc": path, "tries": tries,
                                      **({"notes": notes} if notes else {})})     # the notes wake the new conversation
        self.owner.note("the agent of lane %s wrote its handoff doc (%s, %d bytes; %s) in the project's handoffs folder"
                        % (self.lane, os.path.basename(path), len(text.encode("utf-8")), _words_note(handoffs)))
        _owner_only(path)
        _owner_only(os.path.join(handoffs, LESSONS))     # the lessons file is this account's alone too
        for one in notes:
            _owner_only(one["path"])        # the notes it names are this account's alone too
        self.owner.list_doc(self.lane, path)
        return path, text

    def write_switch_doc(self, agent):
        """The agent model setting moved the project to agent, the other one,
        and nothing of this conversation runs (Lanes.switch_off, on the listen
        thread, the lane taking no card): the conversation writes the handoff
        doc the other agent starts from, by Facilitator's handoff instructions, in a
        turn of the operator's own, as write_handoff's. The plan's marks do not
        apply to it: a limit left is enough (_handoff_wait). Returns
        ("kept", path, text) with the record saying written (with switch: agent)
        and the doc made 0600 and listed; ("out", words) when the agent
        answered with its own usage-limit error (acp.plan_used_up), the record
        still saying writing, for the caller to put back (_switch_back);
        ("failed", why) with the handoff put back as it was, for a turn that
        could not go (no folder, no instructions, a turn that could not be sent) or
        did not end in a doc, or one whose program ended; None when the
        operator ended meanwhile, which puts the handoff back too. The record
        says writing for the whole turn (the stage mid_turn names), and holds
        what the handoff was before (before) to put back."""
        handoffs, instructions, why = self._handoff_places()
        path = _doc_path(handoffs, self.lane, self.name, now()) if why is None else None
        if why is None and path is None:
            why = "no free name for its doc in the project's handoffs folder"
        if why is not None:
            self.owner.note("the switch doc of lane %s was not written (%s)" % (self.lane, why))
            return "failed", why
        with self._handoff_lock:
            before = self._own().get("handoff")
            before = dict(before) if isinstance(before, dict) else None
            notes = _notes(before)
            since = int(now())
            self._record_own(handoff={"stage": "writing", "since": since, "doc": path, "tries": 1, "switch": agent,
                                      "before": before})
        label = (self.table.get(agent) or {}).get("label") or agent
        self.owner.note("asked the agent of lane %s to write its handoff doc by Facilitator's handoff instructions, "
                        "since the agent model setting moves the project to %s" % (self.lane, label))
        left = _note_list(notes)
        tag = _HandoffTurn("switch")
        try:
            turn = self.client.start_prompt(cards.switch_text(label, instructions, path, _day(now()), left,
                                                              name=self.name, lessons=_lessons_file(handoffs)),
                                          tag=tag)
        except acp.AcpError as problem:
            self._handoff_cut(since, 1, "the turn could not be sent (%s)" % _short(problem))
            self._fail(str(problem))
            return ("failed", self.failed) if self.failed is not None else None
        self._handoff_wait(turn, tag, plan_marks=False)
        refused = turn.error is not None and not isinstance(turn.error, acp.AcpClosed)
        if (turn.error is not None and not refused) or self.stopping.is_set():
            self._handoff_cut(since, 1, "its turn did not end (%s)" % _short(turn.error or self.failed
                                                                              or "the agent ended"))
            if turn.error is not None and not self.stopping.is_set():
                self._fail(str(turn.error))
            # a program that ended is a turn that failed; the operator's own end is none of the agent's doing
            return ("failed", self.failed) if self.failed is not None else None
        if refused and acp.plan_used_up((self.table.get(self.agent) or {}).get("limit_error"), turn.error):
            return "out", _limit_words(self.table[self.agent]["limit_error"], turn.error)
        if turn.blocked:
            self.owner.note("auto mode blocked %d step(s) in the switch doc turn of lane %s; nothing was posted for "
                            "them" % (len(turn.blocked), self.lane))
        text = None
        if refused:
            why = "its agent refused the turn (%s)" % _short(turn.error)
        elif tag.words:
            why = "the person answered its request for an OK with words, which stop the turn"
        elif tag.stopped:
            why = tag.stopped
        elif turn.stop_reason != "end_turn":
            why = "its turn ended with %s, not end_turn" % _short(turn.stop_reason or "no stop reason")
        else:
            text, why = _handoff_doc(path)
        if why is not None:
            self._switch_back(why)
            return "failed", why
        with self._handoff_lock:
            self._record_own(handoff={"stage": "written", "since": int(now()), "doc": path, "tries": 1,
                                      "switch": agent, **({"notes": notes} if notes else {})})
        self.owner.note("the agent of lane %s wrote its handoff doc for the switch to %s (%s, %d bytes; %s) in the "
                        "project's handoffs folder" % (self.lane, label, os.path.basename(path),
                                                       len(text.encode("utf-8")), _words_note(handoffs)))
        _owner_only(path)
        _owner_only(os.path.join(handoffs, LESSONS))     # the lessons file is this account's alone too
        for one in notes:
            _owner_only(one["path"])        # the notes it names are this account's alone too
        self.owner.list_doc(self.lane, path)
        return "kept", path, text

    def _noted_in_run(self, key, note):
        """Whether the handoff note file note, named for the worker key, was written in the run of it that just
        ended: the file is there and was changed since that run started (_worker_started), or that start is not
        known. A worker the agent carries on after its note was written (a Codex subagent in its thread, a Claude Code
        worker in a run of its own, found by its ID: _note_for) has the note of its earlier run: a run that ends with
        no new note is a result, posted as any worker's is; one asked to stop again that writes its note again is
        not."""
        try:
            written = os.path.getmtime(note)
        except OSError:
            return False
        started = self._run_starts.get(key)
        return started is None or written >= started

    def _running_workers(self):
        """[(key, name, card)] of each worker running now, oldest first."""
        self._reconcile()
        with self._ask_lock:
            return [(key, one["name"], _shown_card(self._card_for(key, one.get("id"), one["tag"], wait=False)))
                    for key, one in self._workers.items()]

    def _note_of(self, key, ident=None):
        """The note file named for the worker key at the handoff (the record's
        handoff notes), or, for a run of it under a key of its own, the one named
        for the worker's earlier run, found by its ID ident (_note_for), or None."""
        one = _note_for(_notes(self._own().get("handoff")), key, ident)
        return one["path"] if one else None

    def _note_stopped(self, key, ident=None, stopped=True):
        """The worker key, whose ID is ident, was stopped (stopped), or ended on its own: a later run of it (a Codex
        subagent's, whose thread is the same for every run, or a Claude Code worker's, under a key of its own) says
        whether the worker was stopped in the end. When a note was named for it at the handoff (the record's handoff
        notes), its own or its earlier run's (_note_for), the note says so: the next conversation is told of the
        worker even when it was stopped before it wrote the note (_note_list), and a worker that ended on its own
        is not."""
        with self._handoff_lock:
            marks = self._own().get("handoff")
            notes = _notes(marks)
            one = _note_for(notes, key, ident)
            if one is None or one.get("stopped", False) is stopped:
                return
            one["stopped"] = stopped
            self._record_own(handoff={**marks, "notes": notes})

    def _winding_late(self):
        """Whether a message to workers is owed a due conversation: a worker runs that has no note yet (the first
        message, or it started after the workers were told to stop), or that was told HANDOFF_FINISH ago or more and
        still runs (_told_at). The safe moment is looked for again, for that message."""
        marks = self._own().get("handoff")
        if not (isinstance(marks, dict) and marks.get("stage") in ("due", "winding")):
            return False
        self._reconcile()
        with self._ask_lock:
            running = [(key, one.get("id")) for key, one in self._workers.items()]
        if not running:
            return False
        notes = _notes(marks)
        at = int(now())
        for key, ident in running:
            told = _told_at(_note_for(notes, key, ident), marks)
            if told is None or at - told >= HANDOFF_FINISH:
                return True
        return False

    def _winding_blocks(self):
        """What a handoff waiting on the workers it told to stop says in the log (_say_what_blocks): each worker
        still running, the card it is for, and when it was last told."""
        marks = self._own().get("handoff")
        notes = _notes(marks)
        with self._ask_lock:
            running = [(one.get("name") or key, _told_at(_note_for(notes, key, one.get("id")), marks))
                       for key, one in self._workers.items()]
        rows = ['[%s, %s]' % (acp.one_line(name, 40), "told to stop at %s" % _clock_of(told) if told is not None
                              else "not told yet") for name, told in running]
        return [("workers_told_to_stop", "%d running: %s" % (len(rows), _rows(rows)))] if rows else []

    def _wind_down(self, marks, workers, handoffs, filled, percent):
        """At the safe moment of a due handoff, with workers still running (the
        new conversation cannot reach them): in a turn of the operator's own,
        the agent is told to let the ones it expects to end within
        HANDOFF_FINISH run on, their results posted on their cards as any
        worker's are, and to stop every other one at a clean point, each
        writing a note to a file the operator names for it in the project's
        handoffs folder (_note_path); nothing of the turn is posted, and the
        record's handoff says winding, with each note's worker, card, file, ID,
        the time it was told (told) and whether that was to stop now (late).
        The agent takes cards again after it, and the doc is asked for at the
        first safe moment with no worker running. Each worker is told once,
        when it first runs at the moment; one still running HANDOFF_FINISH
        after it was told is told to stop now, and one still running
        HANDOFF_FINISH after that is told so again, with when it was asked,
        every HANDOFF_FINISH for as long as it runs, the agent seeing to each
        (cards.WIND_DOWN_AGAIN); one that started after the others were told
        is told at once, as the others were. A later run of a worker (its
        ID) is that worker (_note_for). A message the agent refused (a
        dropped network, say) did not tell any: it is sent again in
        HANDOFF_AGAIN seconds (_look_later). Workers all told within their
        time are not told again."""
        notes = _notes(marks)
        listed, taken = [], [one["path"] for one in notes]
        at = int(now())
        fresh, overdue = [], []
        with self._ask_lock:
            ids = {key: one.get("id") for key, one in self._workers.items()}
        for key, name, card in workers:
            one = _note_for(notes, key, ids.get(key))
            if one is None:
                path = _note_path(handoffs, self.lane, now(), taken)
                if path is None:
                    continue
                taken.append(path)
                one = {"key": key, "card": card, "name": name, "path": path, "told": None, "id": ids.get(key)}
                notes.append(one)
            elif any(one is other for other in fresh + overdue):
                continue        # two runs of one worker the list holds at once: it is named once
            told = _told_at(one, marks)
            if told is None:
                fresh.append(one)
            elif at - told >= HANDOFF_FINISH:
                overdue.append(one)
        late = bool(overdue)
        listed = overdue if late else fresh
        if not listed:
            self._say_what_blocks("due", self._winding_blocks)     # the doc waits for these, and the log says so
            return
        # asked to stop before, and still running: the message says when, and leaves the agent to see to each
        again = (at - max(_told_at(one, marks) for one in overdue)) // 60 \
            if late and all(one.get("late") for one in overdue) else None
        tries = marks["tries"] if _whole(marks.get("tries")) and marks["tries"] >= 0 else 0
        since = marks["since"] if _whole(marks.get("since")) else int(now())
        before = {one["key"]: dict(one) for one in listed}
        with self._handoff_lock:
            now_marks = self._own().get("handoff")
            if not (isinstance(now_marks, dict) and now_marks.get("stage") in ("due", "winding")):
                return
            stopped = {one["key"]: one["stopped"] for one in _notes(now_marks) if "stopped" in one}
            for one in notes:       # a worker's end since the marks were read stays as it was marked (_note_stopped)
                if one["key"] in stopped:
                    one["stopped"] = stopped[one["key"]]
            for one in listed:
                one["told"], one["late"] = at, late
            self._record_own(handoff={"stage": "winding", "since": since, "doc": None, "tries": tries,
                                      "wound": at, "late": late, "notes": notes})
        self.owner.note("asked the agent of lane %s to bring its %d running worker(s) to a close before its handoff%s"
                        % (self.lane, len(listed), ", now" if late else ""))
        tag = _HandoffTurn("wind-down")
        text = cards.wind_down_text(filled, percent, [(one["name"], one["card"], one["path"]) for one in listed],
                                    HANDOFF_FINISH // 60, late, _day(now()), again)
        try:
            turn = self.client.start_prompt(text, tag=tag)
        except acp.AcpError as problem:
            self._fail(str(problem))
            return
        self._handoff_wait(turn, tag)
        if turn.error is not None and not self.stopping.is_set():
            if isinstance(turn.error, acp.AcpClosed):
                self._fail(str(turn.error))
                return
            self.owner.note("the agent of lane %s refused the turn that brings its workers to a close (%s); it is "
                            "sent again" % (self.lane, _short(turn.error)))
            self._untold(before)
            self._look_later(network=self._network_dropped(turn.error))
            return
        elif turn.blocked:
            self.owner.note("auto mode blocked %d step(s) in the turn that brings the workers of lane %s to a close; "
                            "nothing was posted for them" % (len(turn.blocked), self.lane))
        if overdue and fresh:
            self._looked = False        # the workers that started later are told next, at once

    def _untold(self, before):
        """The message to workers was refused: each worker's note entry named in before ({key: the entry as it was
        before it}) is put back as it was, in the record's handoff, so it is told again."""
        with self._handoff_lock:
            marks = self._own().get("handoff")
            if not (isinstance(marks, dict) and marks.get("stage") == "winding"):
                return
            notes = [before.get(one["key"], one) for one in _notes(marks)]
            self._record_own(handoff={**marks, "notes": notes})

    def _background(self):
        """[(key, one line for the agent)] of the agent's own background work now, oldest first: the commands and
        monitors Claude Code's list of live tasks holds (with the ID that stops each), the tool calls left open with no
        turn open (a Codex background terminal, say) and, for an agent whose entry says group_check, the processes
        its commands started that still run (pid, start, command and the command that ran it, as the log says them:
        masked and cut). The counts alone, for a client that gives no details."""
        client = self.client
        if client is None:
            return []
        found = []
        for one in self._own_tasks(client, False):
            found.append(("task %s" % one.get("id"), cards.BACKGROUND_TASK % (
                acp.masked(one.get("name") or "a background task", BLOCK_SHOWN), acp.one_line(one.get("id"), 40))))
        details = getattr(client, "open_call_details", None)
        if callable(details):
            for one in details(workers=True):
                found.append(("call %s" % one.get("id"), cards.BACKGROUND_CALL % (
                    acp.masked(one.get("title") or one.get("tool") or "a tool call", BLOCK_SHOWN),
                    acp.one_line(one.get("id"), 40), _clock_of(one.get("started")))))
        elif client.open_calls():
            found.append(("calls", "- %d tool call(s) of yours that are still open" % client.open_calls()))
        if (self.table.get(self.agent) or {}).get("group_check"):
            details = getattr(client, "new_process_details", None)
            if callable(details):
                work = details(workers=True) or []
                parents = {one.get("pid"): one.get("parent") for one in work}
                for one in sorted(work, key=lambda w: (w.get("started") or 0, w.get("pid") or 0)):
                    # keyed by the first process of its branch: what a command told of starts later (a test run's
                    # next file, say) is that command's, and costs no message of its own
                    found.append(("pid %s" % _branch_head(one.get("pid"), parents), cards.BACKGROUND_PROCESS % (
                        one.get("pid"), _clock_of(one.get("started")), acp.masked(one.get("command"), BLOCK_SHOWN),
                        acp.masked(one.get("parent_command"), 40))))
            elif client.new_processes():
                found.append(("processes", "- %d processes your commands started that still run" %
                              client.new_processes()))
        return found

    def _owed_while_busy(self, gate=True):
        """What a due handoff, or one whose doc is kept and whose conversation is to end for it, owes the agent a message
        about while its own background work runs, when nothing else holds the safe moment (no turn, request or
        result, and the plan's limit mark does not hold the doc, which no message would lift, nor the end of a
        conversation whose doc is kept): ("workers", [], False) when workers run and one is owed its message (the
        first, one that started after the others were told, or a stop now: _winding_late), which the background work
        does not hold back; else ("background", [(key, line)], late) of the background work to tell it of, or None. The work is told
        of once it has been seen running for HANDOFF_BLOCK_GAP seconds, so what ends by itself at once costs no
        message; work told of that still runs HANDOFF_FINISH seconds after is told of again, to stop now, and again
        every HANDOFF_FINISH after that. gate: looked at no more than once every HANDOFF_BLOCK_GAP seconds (the listen
        loop's look, _listen_wait)."""
        at = acp.clock()
        if self._look_at is not None:
            return None         # a message was refused, and is sent again once its time has come (_look_later)
        if gate:
            if self._bg_looked is not None and at - self._bg_looked < HANDOFF_BLOCK_GAP:
                return None
            self._bg_looked = at
        marks = self._own().get("handoff")
        kept = isinstance(marks, dict) and marks.get("stage") in ("written", "fresh due")
        # the plan's limit mark holds the doc, never the end of a conversation whose doc is kept
        if (self._limit_near() is not None and not kept) or not self._nothing_running(hold=False, workers_ok=True,
                                                                                    background_ok=True):
            return None
        with self._ask_lock:
            running = bool(self._workers)
        if running:
            return ("workers", [], False) if self._winding_late() else None
        items = self._background()
        self._bg_seen = {key: self._bg_seen.get(key, at) for key, _ in items}
        self._bg_told = {key: told for key, told in self._bg_told.items() if key in self._bg_seen}
        self._bg_late &= set(self._bg_told)
        overdue = [one for one in items if one[0] in self._bg_told and at - self._bg_told[one[0]] >= HANDOFF_FINISH]
        fresh = [one for one in items if one[0] not in self._bg_told and at - self._bg_seen[one[0]] >= HANDOFF_BLOCK_GAP]
        if overdue:
            return "background", overdue, True
        return ("background", fresh, False) if fresh else None

    def _tell_background(self, items, late):
        """At the safe moment of a due handoff held only by the agent's own background work (_owed_while_busy), in a
        turn of the operator's own with no card attached, the agent is told what still runs, each with the ID that
        stops it, and that the handoff doc is asked for once none of it runs: it lets run on what it expects to end
        within HANDOFF_FINISH, and stops every other, as it judges; late, each one still running stops now, and one
        told so before that still runs is told so again, with when it was asked (cards.BACKGROUND_AGAIN). Nothing of
        the turn is posted. The agent takes cards again after it. A message the agent refused (a dropped network,
        say) told it nothing: it is sent again in HANDOFF_AGAIN seconds (_look_later)."""
        handoffs, instructions, why = self._handoff_places()
        percent = _threshold(self.owner)
        with self._handoff_lock:
            marks = self._own().get("handoff")
            stage = marks.get("stage") if isinstance(marks, dict) else None
        kept = stage in ("written", "fresh due")        # its doc is written: it ends once none of this runs
        if not items or (not kept and (why is not None or percent is None or stage not in ("due", "winding"))):
            return
        use = self._own().get("usage")
        filled = _percent_of(use) if _over(use, percent) is not None else percent
        at = acp.clock()
        keys = list(dict.fromkeys(key for key, _ in items))
        # told to stop now before, and still running: the message says when, and leaves the agent to see to each
        again = int(at - max(self._bg_told[key] for key in keys)) // 60 \
            if late and all(key in self._bg_late for key in keys) else None
        before = {key: (self._bg_told.get(key), key in self._bg_late) for key in keys}
        for key in keys:
            self._bg_told[key] = at
            (self._bg_late.add if late else self._bg_late.discard)(key)
        self.owner.note("asked the agent of lane %s to bring its %d background command(s) or process(es) to a close "
                        "before its handoff%s%s" % (self.lane, len(items), ", now" if late else "",
                                                    " (its doc is kept)" if kept else ""))
        lines = [line for _, line in items[:BLOCK_ROWS]]
        if len(items) > BLOCK_ROWS:
            lines.append(cards.BACKGROUND_MORE % (len(items) - BLOCK_ROWS))
        tag = _HandoffTurn("background")
        text = cards.background_text(filled, percent, lines, HANDOFF_FINISH // 60, late, again, kept=kept)
        try:
            turn = self.client.start_prompt(text, tag=tag)
        except acp.AcpError as problem:
            self._fail(str(problem))
            return
        self._handoff_wait(turn, tag)
        if turn.error is not None and not self.stopping.is_set():
            if isinstance(turn.error, acp.AcpClosed):
                self._fail(str(turn.error))
                return
            self.owner.note("the agent of lane %s refused the turn that brings its background work to a close (%s); "
                            "it is sent again" % (self.lane, _short(turn.error)))
            for key, (told, was_late) in before.items():
                if told is None:
                    self._bg_told.pop(key, None)
                else:
                    self._bg_told[key] = told
                (self._bg_late.add if was_late else self._bg_late.discard)(key)
            self._look_later(network=self._network_dropped(turn.error))
        elif turn.blocked:
            self.owner.note("auto mode blocked %d step(s) in the turn that brings the background work of lane %s to a "
                            "close; nothing was posted for them" % (len(turn.blocked), self.lane))

    def _handoff_places(self):
        """(the lane's handoffs folder, the handoff instructions' file, None) when a
        handoff doc can be written for this conversation: its session was
        opened with the folder (_directories), which is still there or is made
        again in the same place; (None, None, why) when it cannot."""
        if self.handoffs is None:
            return None, None, self._handoffs_why or "its session was opened without the project's handoffs folder"
        handoffs, why = handoff_folder(self.owner.folder, self.lane, self.project, now())
        if handoffs is None:
            return None, None, why
        if handoffs != self.handoffs:
            return None, None, "the project's handoffs folder is not the one its session was opened with"
        instructions = _instructions_file(self.owner)
        if not os.path.isfile(instructions):
            return None, None, "Facilitator's handoff instructions are missing"
        return handoffs, instructions, None

    def _limit_near(self, mark=HANDOFF_LIMIT_MARK):
        """(window, percent used) of the Claude plan's five-hour or weekly
        window, or its weekly Fable window when the conversation runs on Fable
        (its model's class, self.word, is fable: a conversation on any other
        model never touches the Fable limit, and one switched in place counts
        it from the switch on), at or above mark (HANDOFF_LIMIT_MARK), as the
        limits file the operator writes from Claude Code's reports says
        (acp.write_limit), or None. Only for Claude Code, and only where the
        operator names a file (the Mac's and a paired server's do); a window
        whose reset time has passed counts as none."""
        return limit_near(self.owner, self.agent, self.word, mark)

    def _handoff_wait(self, turn, tag, plan_marks=True):
        """Wait for the handoff turn's end. One that does not end within
        HANDOFF_TURN_SECONDS is stopped (tag.stopped says so), and so is one
        under way when the Claude plan's five-hour or weekly window, or its
        weekly Fable window for a conversation on Fable, reaches
        HANDOFF_LIMIT_STOP (_limit_near), which counts no try (tag.uncounted);
        one that does not end HANDOFF_STOP_SECONDS after its stop fails the
        agent. plan_marks False (a switch doc, write_switch_doc): the plan's
        marks do not stop the turn, and only the time limit does. Returns once
        the turn ended, or the agent ended."""
        ends = time.monotonic() + HANDOFF_TURN_SECONDS
        while not turn.done.wait(1):
            if self.stopping.is_set():
                return
            if tag.stopped is None:
                near = self._limit_near(HANDOFF_LIMIT_STOP) if plan_marks else None
                if near is not None:
                    tag.stopped = ("the Claude plan's %s limit reached %d%%, at or above %d%%, so its turn was stopped"
                                   % (LIMIT_NAMES.get(near[0], near[0]), near[1], HANDOFF_LIMIT_STOP))
                    tag.uncounted = True
                elif time.monotonic() >= ends:
                    tag.stopped = "its turn did not end within %s, so it was stopped" % _span(HANDOFF_TURN_SECONDS)
                if tag.stopped is not None:
                    ends = time.monotonic()
                    self._stop_handoff()
            elif time.monotonic() >= ends + HANDOFF_STOP_SECONDS:
                self._fail("the handoff turn did not end once it was stopped")
                return

    def _stop_handoff(self):
        """Stop the handoff turn (session/cancel). A program that ended is left
        to the turn's own end."""
        try:
            self.client.cancel()
        except acp.AcpError:
            pass

    def _handoff_back(self, since, tries, why):
        """The handoff rolled back: the record says due again (since: when it
        became due), with its tries, so it is tried again at the next safe
        moment, with no limit to the tries, once the cards waiting now are
        taken (backed, _moment). The conversation goes on; a file the
        turn left is not removed. A switch doc's turn (the marks carry switch)
        puts the handoff back as it was instead (_switch_back)."""
        with self._handoff_lock:
            marks = self._own().get("handoff")
            switching = isinstance(marks, dict) and isinstance(marks.get("switch"), str)
        if switching:
            self._switch_back(why)
            return
        with self._handoff_lock:
            notes = _notes(self._own().get("handoff"))     # the notes stopped workers left stay named
            self._record_own(handoff={"stage": "due", "since": since, "doc": None, "tries": tries,
                                      **({"notes": notes} if notes else {})})
        self._backed = True
        self.owner.note("the handoff of lane %s did not go ahead (%s); the conversation goes on, and the handoff "
                        "is tried again at its next safe moment (try %d done)" % (self.lane, why, tries))
        self._retry_doc()

    def _retry_doc(self):
        """A doc try failed (it was refused, cut off or stopped, or the kept doc was lost: _handoff_back, and
        Lanes._hand_off) and the record's handoff, due again, names notes of stopped workers: they wait for the new
        conversation, so the safe moment is looked for again by time too, DOC_AGAIN seconds after the tries so far (2,
        5, 10, then every 30 minutes), whether or not a card comes (_look_later). With none waiting, nothing is
        added: the doc is tried again at the next stretch of work, as before, since each try costs a turn."""
        marks = self._own().get("handoff")
        if not (isinstance(marks, dict) and marks.get("stage") == "due" and _note_list(_notes(marks))) \
                or self.stopping.is_set():
            return
        tries = marks["tries"] if _whole(marks.get("tries")) and marks["tries"] > 0 else 1
        self._look_later(seconds=DOC_AGAIN[min(tries, len(DOC_AGAIN)) - 1])

    def _switch_back(self, why):
        """The switch doc was not written (why): the handoff goes back as it
        was before the turn (the marks' before, or none), and the file the
        marks name as the conversation read back (read_back), when it sits in
        the lane's handoffs folder, is removed. Nothing when the marks are not
        a switch doc's."""
        with self._handoff_lock:
            marks = self._own().get("handoff")
            if not (isinstance(marks, dict) and isinstance(marks.get("switch"), str)):
                return
            before = marks.get("before")
            self._record_own(handoff=dict(before) if isinstance(before, dict) else None)
            read_back = marks.get("read_back")
        _remove_read_back(self.owner, self.lane, read_back)
        self.owner.note("the switch doc of lane %s was not written (%s); the handoff is back as it was"
                        % (self.lane, why))

    def _handoff_cut(self, since, tries, why):
        """The handoff turn was cut short by the agent's end: its program ended,
        or the operator ends. The handoff rolls back as for a refused doc, the
        try uncounted when the operator's own end cut it, as no failure is
        counted then."""
        ending = self.stopping.is_set() and self.failed is None
        self._handoff_back(since, tries - 1 if ending else tries, why)

    # -- the agent writing: words of its message coming in for a card are told to the board, which
    # shows three dots under the person's last message there while they come
    def _wrote(self, tag):
        """Words of the agent's message came for the turn of a hand-over (on the
        client's reader thread, which is never held up): the hand-over is noted,
        and the thread that tells the board (_typing) is woken."""
        if not isinstance(tag, _Hand):
            return
        with self._typed_lock:
            self._typed = tag
        self._typed_due.set()

    def _typing(self):
        """Tell the board the card the agent's words are coming in for, under
        the hand-over's claim (POST /agent-typing, naming its receipt), at
        once when they start and then at most every TYPING_EVERY seconds while
        they come, until the agent ends. The board shows the dots for a moment
        after each (server.py, AGENT_TYPING_HOLD), and only while that claim
        is the lane's. Nothing is posted and no line goes to the log for it. A
        hand-over whose turn has ended, or that holds no claim (a message with
        no card's claim, after a restart), is told nothing. The board's no
        (the lane no longer holds that claim: the agent answered the card
        itself and writes on in the same turn) ends the telling for that
        hand-over, so the board is not asked again for words it will not show;
        the card's next hand-over is told anew. A board that does not know the
        call is told nothing more by this agent. An answer that cannot be
        checked, or none, changes nothing: the next words try again."""
        refused = None          # the hand-over the board said no for
        while not self.stopping.is_set():
            if not self._typed_due.wait(1):
                continue
            self._typed_due.clear()
            with self._typed_lock:
                hand, self._typed = self._typed, None
            if hand is None or hand is refused or not hand.open() or self.stopping.is_set():
                continue
            receipt = hand.claim.get("ack")
            if not receipt:
                continue
            try:
                took = cards.typing(self.api, hand.card, receipt)
            except cards.BoardError:
                took = True
            if took is None:
                return          # the board has no such call: none is made again for this agent
            if not took:
                refused = hand
            self.stopping.wait(TYPING_EVERY)

    # -- going off after a quiet time
    def _quiet_watch(self):
        """Every QUIET_EVERY seconds, until the agent ends: when nothing has run
        for QUIET_SECONDS (quiet), the agent goes off (Lanes.went_off), which
        is never decided while the listen loop takes the safe moment of a due
        handoff (_settling): the two are each skipped while the other is
        decided."""
        while not self.stopping.wait(QUIET_EVERY):
            if not self._settling.acquire(blocking=False):
                continue
            try:
                if self.quiet() and self.owner.went_off(self):
                    return
            finally:
                self._settling.release()

    def quiet(self):
        """Whether nothing is running, as the top of this file says, and so the
        agent may go off. When it is, the agent takes no card from here on (a
        card taken just now is let go): the caller goes on to end it, or calls
        stay_on when it will not."""
        client = self.client
        if client is None or self.stopping.is_set():
            return False
        if client.idle_seconds() < QUIET_SECONDS:
            return False
        return self._nothing_running()

    def _nothing_running(self, hold=True, workers_ok=False, background_ok=False):
        """quiet without the quiet time: nothing runs, as the top of this file
        says. When nothing does, the agent takes no card from here on, as
        there; the caller ends it or calls stay_on. hold=False only looks: the
        agent goes on taking cards. workers_ok: workers running, and their
        tool calls, do not count (a handoff's safe moment brings them to a
        close, _wind_down). background_ok: the agent's own background
        commands, monitors and processes, and the tool calls left open with no
        turn open, do not count either (a due handoff tells the agent of them,
        _tell_background)."""
        client = self.client
        if client is None or self.stopping.is_set():
            return False
        self._reconcile()
        if client.turns_open() or client.asking() or client.cycle_open():
            return False
        with self._ask_lock:
            if self._asking is not None or self._requests or self._early or self._owed or self._stray \
                    or self._gathering or self._late_gathering or self._late_work or self._results \
                    or self._dropped or self._settling_ends or (self._workers and not workers_ok):
                return False
        with self._ask_lock:
            apart = workers_ok and bool(self._workers)      # the workers' own steps are left out
        if not background_ok:
            if (client.open_calls(workers=False) if apart else client.open_calls()):
                return False
            if self._own_tasks(client, apart):
                return False        # a background command or monitor Claude Code's list of live tasks holds
            if (self.table.get(self.agent) or {}).get("group_check"):
                # a process no list holds: no end of a background shell is reported, so a process a command started
                # is work
                if (client.new_processes(workers=False) if apart else client.new_processes()) != 0:
                    return False
        with self._handed_lock:
            if self._open_hands or self._claiming or self._kept is not None or self._cut_off \
                    or self._cut_off_workers or self._woken is not None:
                return False
            if hold:
                self._off_now = True
        return True

    @staticmethod
    def _own_tasks(client, apart):
        """The agent's own background commands and monitors that the agent program's list of live tasks holds
        (acp.Client.own_tasks), [] for a client that keeps none; apart leaves out a worker's own."""
        tasks = getattr(client, "own_tasks", None)
        return tasks(workers=not apart) if callable(tasks) else []

    def _blockers(self, workers_ok):
        """What _nothing_running finds, condition by condition, for the log
        (_say_what_blocks): [(the condition's name, a short summary of what
        holds it)] for each one that is false now, in _nothing_running's order,
        with no card or message text in a summary. It must follow
        _nothing_running: a condition added there is added here. [] when none
        is (the state moved on since the check)."""
        client = self.client
        if client is None:
            return [("client", "none")]
        if self.stopping.is_set():
            return [("stopping", "the agent is being ended")]
        found = []
        turns = client.turns_open()
        if turns:
            tags = getattr(client, "open_tags", None)
            cards = [self._card_of(tag) for tag in (tags() if callable(tags) else [])]
            found.append(("turns_open", "%d%s" % (turns, " (cards %s)" % _rows(c or "none" for c in cards)
                                                 if cards else "")))
        asking = client.asking()
        if asking:
            found.append(("asking", "%d request(s) for the person's OK: %s" % (
                len(asking), _rows('"%s"%s' % (acp.masked(getattr(r, "title", ""), BLOCK_SHOWN),
                                               " worker" if getattr(r, "worker", None) else "") for r in asking))))
        if client.cycle_open():
            found.append(("cycle_open", "a cycle of the agent's own is open"))
        with self._ask_lock:
            apart = workers_ok and bool(self._workers)      # the workers' own steps are left out
            lists = (
                ("_asking", "on card %s" % (self._asking.card,) if self._asking is not None else ""),
                ("_requests", "%d waiting to be asked" % len(self._requests) if self._requests else ""),
                ("_early", "answers owed their claim, cards %s" % _rows(
                    "%s x%d" % (card, len(each)) for card, each in self._early.items()) if self._early else ""),
                ("_owed", "blocked steps owed a reply, cards %s" % _rows(
                    "%s x%d" % (card, len(each)) for card, each in self._owed.items()) if self._owed else ""),
                ("_stray", "%d blocked step(s) being gathered" % len(self._stray) if self._stray else ""),
                ("_gathering", "True" if self._gathering else ""),
                ("_late_gathering", "True" if self._late_gathering else ""),
                ("_late_work", "%d item(s): %s" % (len(self._late_work), _rows(
                    "%s %s" % (one[0], one[2]) for one in self._late_work)) if self._late_work else ""),
                ("_results", "%d: %s" % (len(self._results), _rows(
                    "%s %s" % (one.card, one.state) for one in self._results)) if self._results else ""),
                ("_dropped", "%d: %s" % (len(self._dropped), _rows(
                    acp.one_line(one.get("name") or one.get("id") or "", 40) for one in self._dropped))
                 if self._dropped else ""),
                ("_settling_ends", "True" if self._settling_ends else ""),
                ("_workers", "%d running: %s" % (len(self._workers), _rows(
                    acp.one_line(one.get("name") or key, 40) for key, one in self._workers.items()))
                 if self._workers and not workers_ok else ""),
            )
        found.extend((name, said) for name, said in lists if said)
        tasks = self._own_tasks(client, apart)
        if tasks:
            found.append(("live_tasks", "%d: %s" % (len(tasks), _rows(
                acp.one_line(one["name"], 40) + (" (a worker's)" if one["worker"] else "") for one in tasks))))
        calls = None
        details = getattr(client, "open_call_details", None)
        if callable(details):
            calls = details(workers=not apart)
        if calls:
            found.append(("open_calls", "%d: %s" % (len(calls), _rows(_call_words(one) for one in calls))))
        elif not callable(details) and (client.open_calls(workers=False) if apart else client.open_calls()):
            found.append(("open_calls", str(client.open_calls())))
        if (self.table.get(self.agent) or {}).get("group_check"):
            details = getattr(client, "new_process_details", None)
            if callable(details):
                work = details(workers=not apart)
                if work is None:
                    found.append(("new_processes", "cannot be told (the agent's processes could not be read)"))
                elif work:
                    found.append(("new_processes", "%d: %s" % (len(work), _rows(_process_words(one) for one in work))))
            elif (client.new_processes(workers=False) if apart else client.new_processes()) != 0:
                found.append(("new_processes", str(client.new_processes())))
        with self._handed_lock:
            handed = (
                ("_open_hands", "%d: %s" % (len(self._open_hands), _rows(
                    "%s #%s" % (one.card, one.mine) for one in self._open_hands)) if self._open_hands else ""),
                ("_claiming", "True" if self._claiming else ""),
                ("_kept", "hand-over %s" % (self._kept[0],) if self._kept is not None else ""),
                ("_cut_off", "cards %s" % _rows(self._cut_off) if self._cut_off else ""),
                ("_cut_off_workers", "%d: %s" % (len(self._cut_off_workers), _rows(
                    acp.one_line(one.get("name") or one.get("id") or "", 40) for one in self._cut_off_workers
                    if isinstance(one, dict))) if self._cut_off_workers else ""),
                ("_woken", "the message with no card that wakes it after a handoff, %d note(s)" % len(self._woken)
                 if self._woken is not None else ""),
            )
        found.extend((name, said) for name, said in handed if said)
        return found

    def _say_what_blocks(self, step, found=None):
        """A due handoff (or a step of one: written, fresh due) found no safe
        moment at a listen call's check: one line in the log naming every
        condition that blocks it (found, the listen check's own, or a function
        that gives them, else _blockers), with the open tool calls (id, tool, title or command cut,
        whether a worker's, when it started) and the processes counted as work
        (pid, start, command cut, parent) that make up the counts. Looked at at
        most once every HANDOFF_BLOCK_GAP seconds, and said then when what
        blocks changed since the line before, or HANDOFF_BLOCK_EVERY seconds
        passed with it the same (a process's start, read from ps's elapsed
        time, may read a second apart, which is no change). No key, token,
        address, prompt or message text is in it (acp.masked). Never raises:
        the listen loop goes on whatever it finds."""
        at = acp.clock()
        said = self._block_said
        if said is not None and at - said[2] < HANDOFF_BLOCK_GAP:
            return
        try:
            if callable(found):
                found = found()
            elif found is None:
                found = self._blockers(workers_ok=step == "due")
            if not found:
                self._block_said = None
                return
            words = "handoff of lane %s (%s) found no safe moment, blocked by: %s" % (
                self.lane, step, "; ".join("%s = %s" % one for one in found))
        except Exception as problem:
            words = "could not tell what blocks the handoff of lane %s: %s" % (self.lane, type(problem).__name__)
        same = _PROCESS_START.sub(r"\1", words)
        if said is not None and said[0] == same and at - said[1] < HANDOFF_BLOCK_EVERY:
            self._block_said = (same, said[1], at)
            return
        self._block_said = (same, at, at)
        self.owner.note(words)

    def stay_on(self):
        """The agent will not go off after all: it takes cards again."""
        with self._handed_lock:
            self._off_now = False

    def close_session(self):
        """Ask the agent to close its session, when it offers that."""
        if self.client is not None:
            self.client.close_session()

    # -- the end
    def _fail(self, reason, hand=None, crash=False, quiet=False):
        """The agent's program ended or broke on its own: recorded as failed,
        with the reason, and the listening stops. hand is the hand-over the
        failure came in, when known. The card it failed on (_failing) is
        counted in the record (failures: the card and how many times running
        the agent failed on it); at FAILS_PER_CARD the operator answers that
        card itself and lets its claim go (Lanes.give_up), so the card is not
        handed to the agent again and again.

        crash says the failure is a crash: its program exited, or its pipe
        closed, while it worked on the card (acp.AcpClosed), never a turn that
        took too long. A crash on a card is told to the board (a pop-up on the
        Mac and the phone) and, below FAILS_PER_CARD, the lane's agent is
        started again at once on the same conversation and handed the card
        straight back, under the same claim, with what happened and the
        subagents that stopped with it (Lanes.crashed); the record keeps the
        card as working and the crash meanwhile. An operator that restarts in
        between does not start the agent again, because a reload brings back
        only an agent the record says is running and a crash records failed:
        the card then waits as it did before, and the record keeps the crash
        until the lane's agent is next brought back on its conversation. The
        second crash on the same card gives up on it as before, with a pop-up
        that says so.

        quiet marks a crash that was no crash of the program: the agent refused the turn with an error of its own
        (not a used-up plan, and not a dropped network, which waits instead: Lanes._wait_turn). It goes down the
        same restart, at once and under the same claim, but the board is told nothing and no pop-up shows, and
        a give-up on the second one posts why on the card (Orchestrator.give_up)."""
        with self._fail_lock:
            if self.stopping.is_set():
                return
            failing = self._failing(hand)
            self.failed = _short(reason)
            self.stopping.set()
        self._live()
        fields = {"state": "failed", "reason": self.failed, "working": []}
        crashed = None
        if failing is not None:
            before = (self.owner.record.get(self.lane) or {}).get("failures")
            count = 1
            if isinstance(before, dict) and before.get("card") == failing.card \
                    and isinstance(before.get("count"), int) and not isinstance(before["count"], bool):
                count = before["count"] + 1
            fields["failures"] = {"card": failing.card, "count": count}
            if crash and self._pending is None and self.client is not None:
                # the subagents that stopped with it for this card: a worker the record names for another
                # card, the one the agent's call tied it to included, is told of there when the agent is back
                # (the record's workers, _take_up_again), so it goes by the record, which nothing writes once
                # the agent is being ended; one the record does not name, in the foreground say, by its turn
                recorded = {one["id"]: one.get("card") for one in self._own().get("workers") or []
                            if isinstance(one, dict) and isinstance(one.get("id"), str)}
                lost = [{name: one[name] for name in ("name", "id", "path") if one.get(name)}
                        for one in self.client.subagents()
                        if recorded.get(one["id"], self._card_of(one["tag"])) in (None, failing.card)]
                # a worker a network drop killed before this failure, not carried on yet: the record names it for the
                # card too, which a crash message's workers are left out of at the pick-up
                with self._ask_lock:
                    killed = [one for one in self._dropped if one["card"] == failing.card]
                lost += [{name: one[name] for name in ("name", "id") if one.get(name)} for one in killed
                         if not one.get("id") or all(one["id"] != other.get("id") for other in lost)]
                crashed = {"card": failing.card, "reason": self.failed, "count": count,
                           "subagents": lost, "lines": self.client.stderr_tail(), "quiet": quiet}
                if count < FAILS_PER_CARD:
                    fields["working"] = [failing.card]
                    fields["crash"] = {"card": failing.card, "reason": _crash_reason(self.failed),
                                       "cause": cards.cause_words(self.failed, self.agent),
                                       "subagents": crashed["subagents"]}
        self.owner.record.update(self.lane, **fields)
        self.owner.note("an agent failed (lane %s): %s" % (self.lane, self.failed))
        if self._pending is not None:
            # a conversation started from a handoff that failed before it answered: a try of the handoff
            self.owner.fresh_failed(self.lane, "the new conversation failed before it answered (%s)" % self.failed)
        self.api.abort()
        self._close()       # its program may still run, with workers: Claude Code first, as end does
        if crashed is not None:
            self.owner.crashed(self, failing, crashed)
        elif failing is not None and fields["failures"]["count"] >= FAILS_PER_CARD:
            self.owner.give_up(self.lane, failing, fields["failures"]["count"], self.failed)

    def _failing(self, hand):
        """The hand-over of the card the agent failed on: the one whose claim the
        lane holds for it (the newest claim with its turn open), else hand when
        it came with a claim; None when the failure came with no card held."""
        with self._handed_lock:
            kept = self._kept
            held = next((h for h in self._open_hands if kept is not None and h.mine == kept[0]), None)
        if held is None and hand is not None and hand.mine is not None:
            held = hand
        return held

    def _card_went_through(self, card):
        """A turn on the card ended without the agent failing: the failures
        counted on it start again from none."""
        failures = (self.owner.record.get(self.lane) or {}).get("failures")
        if isinstance(failures, dict) and failures.get("card") == card:
            self.owner.record.update(self.lane, failures=None)

    def _close(self):
        """The client closed: the own program of an agent whose entry says
        end_program_first (Claude Code) before its adapter, so the workers it
        was running can carry on (acp.py, Client.close); one line in the log
        when that program needed KILL."""
        self.client.close(program_first=bool((self.table.get(self.agent) or {}).get("end_program_first")))
        if getattr(self.client, "program_killed", None):
            self.owner.note(acp.KILLED_FIRST % acp.PROGRAM_FIRST_GRACE)

    def end(self, state=None):
        """End the program's whole process group and cut the listen call; record
        the state given, if any. The own program of an agent whose entry says
        end_program_first (Claude Code) is ended before its adapter (see the top
        of this file). Safe to call twice."""
        with self._ask_lock:
            cut = [(one.get("reported"), one.get("id") or one.get("name") or str(key))
                   for key, one in self._workers.items() if one.get("reported") not in (None, "cut off")]
            for one in self._workers.values():
                one["reported"] = "cut off"
        self.stopping.set()
        for card, ident in cut:
            self._work_event("worker", "ended", card, ident, "cut off")     # a restart is not a finish
        self._live()        # nothing of this agent runs any more: the lane's list becomes empty
        with self._ask_ready:
            self._ask_ready.notify_all()
        self._binds.put(("stop", None, None, None))     # the binder ends at once, not at its next look
        if self.client is not None:
            self._close()
        self.api.abort()
        if state is not None and self.failed is None:
            self.owner.record.update(self.lane, state=state, reason=None, working=[])
        ends = time.monotonic() + STOP_JOIN
        for thread in list(self._threads):
            if thread is not threading.current_thread():
                thread.join(max(0.1, ends - time.monotonic()))


# -- a conversation read back, and the second program the operator starts for a lane

READ_BACK_HEADINGS = {"user_message_chunk": "Message to the agent", "agent_message_chunk": "The agent",
                      "agent_thought_chunk": "The agent's thinking"}
HELPER_ENDED = "the operator ended first"      # why a helper the operator ended before its program ran started none


def _read_back_path(handoffs, name, at):
    """The file a conversation of the code name name is read back into, in the lane's handoffs folder, at the epoch
    seconds at, local time: conversation-<name>-<yyyymmdd-hhmmss>.txt (a slash in the name is written as an
    underscore). It is .txt so that nothing takes it for a doc: docs, handover.md and notes are .md."""
    return os.path.join(handoffs, "%s%s-%s.txt" % (READ_BACK, (name or "agent").replace("/", "_"),
                                                   time.strftime("%Y%m%d-%H%M%S", time.localtime(at))))


def _read_back_head(name, label, session, project, at):
    """The first line of a conversation read back (_ReadBack): which conversation it is and when it was read."""
    stamp = time.localtime(at)
    return ("The conversation %s (%s, session %s) on the project %s, as %s read it back from its saved file on %s at "
            "%s. Oldest first; the newest part is at the end."
            % (name, label, session, project, label, time.strftime("%Y-%m-%d", stamp), time.strftime("%H:%M", stamp)))


def _compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)


def _block_text(block):
    """The words of one content block of a message, or None: text as it is, a link as "Linked: <uri>", a resource
    as its text else its uri, an image or audio as [image] or [audio]."""
    if not isinstance(block, dict):
        return None
    kind = block.get("type")
    if kind == "text":
        return block["text"] if isinstance(block.get("text"), str) else None
    if kind == "resource_link":
        return "Linked: %s" % block["uri"] if isinstance(block.get("uri"), str) else None
    if kind == "resource":
        one = block.get("resource") if isinstance(block.get("resource"), dict) else {}
        if isinstance(one.get("text"), str):
            return one["text"]
        return one["uri"] if isinstance(one.get("uri"), str) else None
    if kind in ("image", "audio"):
        return "[%s]" % kind
    return None


def _tool_text(item):
    """The words of one item of a tool call's content, or None: a block of content as that block, a diff as
    "Changed file: <path>", a terminal as "[terminal <id>]"."""
    if not isinstance(item, dict):
        return None
    kind = item.get("type")
    if kind == "content":
        return _block_text(item.get("content"))
    if kind == "diff":
        return "Changed file: %s" % item["path"] if isinstance(item.get("path"), str) else None
    if kind == "terminal":
        return "[terminal %s]" % item["terminalId"] if isinstance(item.get("terminalId"), str) else None
    return None


class _ReadBack:
    """The conversation an agent sends back at session/load, written as plain text into one private file (0600) as
    the updates come, on the client's reader thread, so none of it is held in memory but the titles of the newest
    READ_BACK_TITLES tool calls (add is the client's history sink, acp.Client.resume_session).

    The file starts with a line naming the conversation (head) and goes on in sections, oldest first, each a line
    "=== <heading> ===" (plain markers, since the content may hold Markdown) and its words, then a blank line:
    a message to the agent, the agent's own message, its thinking (chunks of one kind with the same message id, or
    none, that follow one another are one section; a machine update between them splits nothing), a tool call (its
    title, kind and status, its input as compact JSON, its content), an update of one (the title its id gave, its
    status, its content, else its output) and a plan. Usage reports and every other kind of update, which are the
    agent's machine talk, are left out.

    The file is made new with O_EXCL, after the earlier conversation files in its folder (a run that was cut off left
    them) were removed. problem is why a write failed, once one did, and after it nothing more is written. close
    returns (bytes, lines) as written."""

    def __init__(self, path, head):
        self.path = path
        self.problem = None
        self.bytes = self.lines = 0
        self._lock = threading.Lock()
        self._closed = False
        self._chunk = None              # (the kind, the message id) of the section chunks are being joined into
        self._open = False              # a section is open: its words may go on, and it ends with a blank line
        self._tail = "\n"               # the last character written
        self._titles = {}               # tool call id -> its title, the newest READ_BACK_TITLES
        folder = os.path.dirname(path)
        try:
            for name in os.listdir(folder):
                other = os.path.join(folder, name)
                if name.startswith(READ_BACK) and name.endswith(".txt") \
                        and (os.path.islink(other) or not os.path.isdir(other)):
                    try:
                        os.unlink(other)        # a link is removed, never followed
                    except OSError:
                        pass
        except OSError:
            pass
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
        try:
            os.fchmod(fd, 0o600)
        except OSError:
            pass
        self._file = os.fdopen(fd, "wb")
        self._write(head + "\n\n")

    def _write(self, text):
        if not text:
            return
        data = text.encode("utf-8", "replace")
        self._file.write(data)
        self.bytes += len(data)
        self.lines += data.count(b"\n")
        self._tail = text[-1]

    def _end(self):
        """The section open, if any, ends with a blank line."""
        if self._open:
            if self._tail != "\n":
                self._write("\n")
            self._write("\n")
            self._open = False
        self._chunk = None

    def _section(self, heading, lines):
        self._end()
        self._write("=== %s ===\n" % heading)
        for line in lines:
            self._write(line if line.endswith("\n") else line + "\n")
        self._write("\n")

    def add(self, update):
        """One update of the history, written. Never raises: a write that fails is kept as the problem."""
        with self._lock:
            if self._closed or self.problem is not None or not isinstance(update, dict):
                return
            try:
                self._add(update)
            except (OSError, ValueError) as problem:
                self.problem = "the conversation file could not be written (%s)" % (
                    getattr(problem, "strerror", None) or type(problem).__name__)

    def _add(self, update):
        kind = update.get("sessionUpdate")
        if kind in READ_BACK_HEADINGS:
            words = _block_text(update.get("content"))
            if not words:
                return
            key = (kind, update["messageId"] if isinstance(update.get("messageId"), str) else None)
            if self._chunk != key:
                self._end()
                self._write("=== %s ===\n" % READ_BACK_HEADINGS[kind])
                self._open, self._chunk = True, key
            self._write(words)
        elif kind == "tool_call":
            ident = update.get("toolCallId")
            title = " ".join(str(update.get("title") or "untitled").split())[:READ_BACK_TITLE]
            if isinstance(ident, str):
                self._titles.pop(ident, None)
                self._titles[ident] = title
                while len(self._titles) > READ_BACK_TITLES:
                    del self._titles[next(iter(self._titles))]
            lines = []
            if update.get("rawInput") is not None:
                lines.append("Input: " + _compact(update["rawInput"]))
            lines += self._content(update)
            self._section("Tool call: %s (%s, %s)" % (title, update.get("kind") or "other",
                                                      update.get("status") or "pending"), lines)
        elif kind == "tool_call_update":
            lines = self._content(update)
            if not lines and update.get("rawOutput") is not None:
                raw = update["rawOutput"]
                lines = ["Output: " + (raw if isinstance(raw, str) else _compact(raw))]
            if not lines:
                return          # a change of status alone says nothing
            ident = update.get("toolCallId")
            title = self._titles.get(ident) or (ident if isinstance(ident, str) else "a tool call")
            status = update.get("status")
            self._section("Tool call update: %s%s" % (title, " (%s)" % status if isinstance(status, str) else ""),
                          lines)
        elif kind == "plan":
            entries = update.get("entries") if isinstance(update.get("entries"), list) else []
            self._section("Plan", ["- [%s] %s" % (one.get("status") or "pending", one.get("content") or "")
                                   for one in entries if isinstance(one, dict)])

    @staticmethod
    def _content(update):
        items = update.get("content") if isinstance(update.get("content"), list) else []
        return [words for words in (_tool_text(item) for item in items) if words]

    def close(self):
        """The file ends: (bytes, lines) as written. An update that comes after it is ignored."""
        with self._lock:
            if not self._closed:
                self._closed = True
                try:
                    self._end()
                    self._file.close()
                except (OSError, ValueError) as problem:
                    if self.problem is None:
                        self.problem = "the conversation file could not be written (%s)" % (
                            getattr(problem, "strerror", None) or type(problem).__name__)
            return self.bytes, self.lines


class _Helper(Orchestrator):
    """An orchestrator that never listens and is never in Lanes._running: the operator's second program for a lane,
    started to read its conversation back (read_back) and to write its handoff doc in a session of its own. It is
    started the way any agent is (Orchestrator._launch: the pinned program, the sign-in check, MARK_ENV), and its
    program is recorded in the lane's pid fields (_record_program) while it runs, so an operator that dies leaves
    nothing the next one cannot end (Lanes.end_leftovers), and cleared once it ends (_done). It judges no usage,
    hears no worker, posts nothing and writes none of the lane's own record fields."""

    def _client(self, argv, env):
        return acp.Client(argv, self.folder, env, on_permission=self._refuse,
                          limits_file=self.owner.limits_file if self.agent == "claude" else None)

    def _fail(self, reason, hand=None, crash=False, quiet=False):
        """The program ended or broke: it counts as failed and ends. The lane's record is never written."""
        with self._fail_lock:
            if self.stopping.is_set():
                return
            self.failed = _short(reason)
            self.stopping.set()
        self.owner.note("the helper agent of lane %s failed: %s" % (self.lane, self.failed))
        if self.client is not None:
            self.client.close()

    def _limit_near(self, mark=HANDOFF_LIMIT_MARK):
        return None     # no plan mark applies to a helper

    def _record_own(self, **fields):
        pass            # the fields are the lane's conversation's, which a helper is not

    def _refuse(self, request):
        """A request for the person's OK comes to a helper, which has no card and no one to ask: it is answered at
        once with its reject_once option, or the session is cancelled when it has none. The log names the step, masked;
        nothing is posted."""
        option = next((one for one in request.options if one.get("kind") == "reject_once"), None)
        try:
            if option is not None:
                self.client.answer_permission(request.id, option["optionId"])
            else:
                self.client.cancel()
        except acp.AcpError:
            pass
        self.owner.note("refused a request for an OK from the helper agent of lane %s (%s): no one can answer it there"
                        % (self.lane, acp.masked(request.title, BLOCK_SHOWN) or "a step"))

    def _open(self, table, start=None):
        """Start the program and initialize it, recording its program in the lane's pid fields. Raises Refusal when it
        cannot start (its words) or the operator ended this helper first, acp.AcpError when it will not initialize;
        the caller ends it (_done). Lanes.close_all can end a helper before its client is made or while it starts,
        when end() has no program to reach: the program is then never started, or ended at once."""
        self.owner._await_copies(self.agent)
        argv, env = self._launch(table, start)
        self.table = table
        if self.stopping.is_set():
            raise Refusal(HELPER_ENDED, "stopped")
        self.client = self._client(argv, env)
        self.client.start()
        if self.stopping.is_set():
            self.client.close()
            raise Refusal(HELPER_ENDED, "stopped")
        self._record_program()
        self.client.initialize()

    def _done(self):
        """Close the session, end the program, and clear the lane's pid fields."""
        self.close_session()
        self.end()
        self.owner.record.update(self.lane, pid=None, pid_start=None)

    def read_back(self, entry, path):
        """Start the agent's program again and have it load the conversation the record entry names (session/load,
        which uses no model, so it works with the agent's plan used up), written as plain text into the file path
        (_ReadBack, in the lane's handoffs folder) as it comes. (bytes, lines, None) of the file once the
        conversation was read; (None, None, why) with no file left when it could not be: the program would not
        start, the agent offers no session/load or no longer knows the conversation, its load did not answer in
        time (acp.PICK_UP_SECONDS) or the file could not be written. The program is always ended."""
        writer, why, table = None, None, self.owner.table
        try:
            # started on the conversation's own model, which the agent's program would otherwise switch to the
            # person's saved one as it loads it (_launch)
            self._open(table, self._start_model(table.get(self.agent) or {}, None, entry.get("model_id")))
            if self.client.capabilities.get("loadSession") is not True:
                why = "its agent offers no session/load"
            else:
                head = _read_back_head(entry.get("name"), self._label(table), entry.get("session"), self.project,
                                       now())
                writer = _ReadBack(path, head)
                self.client.resume_session(entry.get("session"), self.folder, "load", history=writer.add)
        except Refusal as refused:
            why = _short(refused)
        except acp.AcpError as problem:
            why = _short(problem)
        except OSError as problem:
            why = "the conversation file could not be written (%s)" % (problem.strerror or type(problem).__name__)
        finally:
            done = writer.close() if writer is not None else None
            if why is None and writer is not None and writer.problem is not None:
                why = writer.problem
            self._done()
        if why is not None:
            if writer is not None:
                try:
                    os.unlink(path)
                except OSError:
                    pass
            return None, None, why
        return done[0], done[1], None

    def _operator_ended(self):
        """Whether the operator ended this helper (Lanes.close_all): it is stopping and did not fail."""
        return self.stopping.is_set() and self.failed is None

    def _count_session(self):
        """The session just opened is added to the lane's past conversations at once (the newest PAST_KEPT), which
        the board counts as board use (server._operator_session_ids), so its tokens are counted though it is
        never the lane's own conversation."""
        entry = self.owner.record.get(self.lane) or {}
        past = [x for x in entry.get("past_sessions") or [] if isinstance(x, str)]
        if self.client.session_id not in past:
            self.owner.record.update(self.lane, past_sessions=(past + [self.client.session_id])[-PAST_KEPT:])

    def write_doc(self, old, transcript, size, lines, words, partial):
        """Start this helper's agent (the agent the project moves to, as the setting asks) in a session of its own,
        set up as a new conversation on it would be (the setting's model, else the entry's default, its effort and
        Auto mode), in the project's folder and given the lane's handoffs folder, and ask it to write the handoff
        doc of the old conversation, old (its record entry), which its own agent could not write, because its plan's
        usage limit is reached (words is what that agent said), from the file transcript the conversation was read
        back into (size bytes, lines lines; Lanes._elsewhere_doc, _Helper.read_back). partial is the file the old
        agent began its own doc in, when it holds something, else None. It follows Facilitator's handoff
        instructions and
        writes the one file the message names (cards.separate_text), which is read as any handoff turn's doc is
        (_handoff_doc). The turn has the time limit of any handoff turn and no plan mark; a request for the person's
        OK is refused at once (_refuse). The session's id is a past conversation of the lane at once
        (_count_session). Returns ("kept", path, text); ("out", words) when this agent's own usage-limit error
        (acp.plan_used_up) refused the turn too, so both plans are used up; ("failed", why) for anything else (no
        instructions or folder, a program that would not start, a turn that was refused, stopped, did not end well or
        wrote no usable doc); None when the operator ended. The program is always ended."""
        outcome = None
        try:
            outcome = self._write_doc(old, transcript, size, lines, words, partial)
        except Refusal as refused:
            outcome = None if self._operator_ended() else ("failed", _short(refused))
        except acp.AcpError as problem:
            outcome = None if self._operator_ended() else ("failed", _short(problem))
        finally:
            self._done()
        return outcome

    def _write_doc(self, old, transcript, size, lines, words, partial):
        table = self.owner.table
        entry = table[self.agent]
        self._follows = self.owner.setting or ""
        pick = self.owner.pick_for(self.agent, self._follows)
        self._open(table, self._start_model(entry, pick))
        self.client.new_session(self.folder, meta=self._meta(entry, pick), directories=self._directories())
        self._count_session()
        self._set_up(entry, "", self._effort(entry, self._follows, pick), None, pick)
        handoffs, instructions, why = self._handoff_places()
        if why is not None:
            return "failed", why
        path = _doc_path(handoffs, self.lane, old.get("name"), now())
        if path is None:
            return "failed", "no free name for its doc in the project's handoffs folder"
        old_entry = table.get(old.get("agent")) or {}
        old_label = old_entry.get("label") or old.get("agent")
        text = cards.separate_text(old_label, entry.get("label") or self.agent, old_entry.get("plan") or old_label,
                                   words, old.get("name"), transcript, size, lines, partial, instructions, path,
                                   _day(now()), lessons=_lessons_file(handoffs))
        self.owner.note("asked a separate %s agent to write the handoff doc of lane %s from its saved conversation, "
                        "by Facilitator's handoff instructions" % (self._label(table), self.lane))
        tag = _HandoffTurn("helper")
        try:
            turn = self.client.start_prompt(text, tag=tag)
        except acp.AcpError as problem:
            if self._operator_ended():
                return None
            self._fail(str(problem))
            return "failed", "the turn could not be sent (%s)" % _short(problem)
        self._handoff_wait(turn, tag, plan_marks=False)
        if self._operator_ended():
            return None
        if self.failed is not None:
            return "failed", self.failed        # it did not end once it was stopped
        refused = turn.error is not None and not isinstance(turn.error, acp.AcpClosed)
        if turn.error is not None and not refused:
            self._fail(str(turn.error))
            return "failed", "its program ended (%s)" % _short(turn.error)
        if refused and acp.plan_used_up(entry.get("limit_error"), turn.error):
            return "out", _limit_words(entry["limit_error"], turn.error)
        if turn.blocked:
            self.owner.note("auto mode blocked %d step(s) in the separate agent's turn of lane %s; nothing was posted "
                            "for them" % (len(turn.blocked), self.lane))
        text = None
        if refused:
            why = "its agent refused the turn (%s)" % _short(turn.error)
        elif tag.stopped:
            why = tag.stopped
        elif turn.stop_reason != "end_turn":
            why = "its turn ended with %s, not end_turn" % _short(turn.stop_reason or "no stop reason")
        else:
            text, why = _handoff_doc(path)
        if why is not None:
            return "failed", why
        return "kept", path, text


def reachable(server):
    """Whether server, (host, port) of an agent's own server, answers now: its name is found, a connection opens
    within NETWORK_TRY, and the server answers the opening of a TLS handshake within ANSWER_TRY. Any answer
    counts, a certificate this Python cannot check, a server that speaks no TLS, a close and a reset included;
    only no answer at all is a link that carries none, as when connections still open but the answers stall. A
    test points it at a port of its own."""
    try:
        sock = socket.create_connection(tuple(server), timeout=NETWORK_TRY)
    except OSError:
        return False
    try:
        sock.settimeout(ANSWER_TRY)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        context.wrap_socket(sock, server_hostname=server[0]).close()
    except socket.timeout:
        return False
    except OSError:
        pass
    finally:
        sock.close()
    return True


def _crash_reason(reason):
    """Why a program stopped, as the line the agent is told says it: its exit
    status and its last words when the reason is the client's own (acp,
    the agent's program ended), else the reason as it is."""
    found = re.match(r"the agent's program ended(?: \((exit [^)]*)\))?(?:: (.*))?$", str(reason), re.S)
    if not found:
        return str(reason)
    return ": ".join(part for part in found.groups() if part) or "its connection closed with no exit status"


def _short(words):
    return " ".join(str(words).split())[:200]


def _rows(items):
    """Up to BLOCK_ROWS of items, joined, with how many more there are."""
    items = [str(one) for one in items]
    more = len(items) - BLOCK_ROWS
    return ", ".join(items[:BLOCK_ROWS]) + (", and %d more" % more if more > 0 else "")


def _clock_of(epoch):
    """The local time of day of epoch seconds, or 'unknown'."""
    if not isinstance(epoch, (int, float)) or isinstance(epoch, bool):
        return "unknown"
    return time.strftime("%H:%M:%S", time.localtime(epoch))


def _call_words(one):
    """One open tool call (acp.Client.open_call_details) as the log says it."""
    return '[id %s, tool %s, "%s", %s, started %s]' % (
        acp.one_line(one.get("id"), 40), acp.masked(one.get("tool") or "unknown", 30),
        acp.masked(one.get("title"), BLOCK_SHOWN), "a worker's" if one.get("worker") else "not a worker's",
        _clock_of(one.get("started")))


_PROCESS_START = re.compile(r"(\[pid \d+, started )\d\d:\d\d:\d\d")    # a process's start in the line (_process_words)


def _process_words(one):
    """One process counted as work (acp.Client.new_process_details) as the log says it."""
    return '[pid %s, started %s, "%s", parent %s "%s"]' % (
        one.get("pid"), _clock_of(one.get("started")), acp.masked(one.get("command"), BLOCK_SHOWN),
        one.get("parent"), acp.masked(one.get("parent_command"), 40))


def limit_near(owner, agent, word, mark=HANDOFF_LIMIT_MARK):
    """(window, percent used) of the Claude plan's five-hour or weekly window, or its weekly Fable window when the
    class of the model (word) is fable, at or above mark, as the limits file the owner names says
    (Orchestrator._limit_near), or None. Only for the Claude agent, which needs no conversation to be asked:
    a handoff's new conversation that no conversation is running for has its start held at the mark too
    (Lanes.carry_handoffs)."""
    path = getattr(owner, "limits_file", None) if agent == "claude" else None
    if not path:
        return None
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return None
    for name in acp.LIMIT_WINDOWS:
        if name == acp.FABLE_WINDOW and word != "fable":
            continue
        window = data.get(name) if isinstance(data, dict) else None
        used = window.get("used_percentage") if isinstance(window, dict) else None
        resets = window.get("resets_at") if isinstance(window, dict) else None
        if not isinstance(used, (int, float)) or isinstance(used, bool):
            continue
        if isinstance(resets, (int, float)) and not isinstance(resets, bool) and resets <= now():
            continue
        if used >= mark:
            return name, int(used)
    return None


def _limit_words(kind, error):
    """What an agent's own usage-limit error (acp.plan_used_up says so, for an agent of
    this kind) says, in its own words: Claude Code's message after "Internal error: ",
    Codex's data message."""
    if kind == "claude":
        return _short(error.said[len(acp.INTERNAL_ERROR_WORDS):])
    return _short((error.data or {}).get("message") or "")


def _switch_unwanted(owner, marks):
    """Whether marks, a kept doc's, say it was written to move the project to an agent (switch) that the
    agent model setting the owner heard last no longer asks for. False for a doc with no switch, and while
    no setting has been heard."""
    agent = marks.get("switch") if isinstance(marks, dict) else None
    if not isinstance(agent, str) or getattr(owner, "setting", None) is None:
        return False
    wanted = owner.wanted()[0]
    return wanted is not None and wanted != agent


def _unswitched(marks, usage, owner):
    """The handoff once a kept switch doc (marks) is not used: due again, with its tries, when the
    conversation's last usage report (usage) is at or above the threshold, else none. While the board's
    threshold has not come, one with a usage report is due again too, so it is judged by that threshold
    once it comes (_judge drops the mark of one under it), never by a value of the operator's own."""
    percent = _threshold(owner)
    if not _over(usage, 0 if percent is None else percent):
        return None
    notes = _notes(marks)       # the notes of workers stopped before the switch stay named
    return {"stage": "due", "since": int(now()), "doc": None,
            "tries": marks["tries"] if _whole(marks.get("tries")) and marks["tries"] >= 0 else 0,
            **({"notes": notes} if notes else {})}


def _unswitched_words(lane, marks):
    return ("the switch doc of lane %s is not used: the agent model setting no longer asks for %s, so the "
            "conversation goes on and its doc stays in the handoffs folder" % (lane, marks.get("switch")))


def _remove_read_back(owner, lane, path):
    """The file of a conversation read back for a switch doc (a switch's marks, read_back), removed when it
    is a .txt file in the lane's own handoffs folder in the operator's folder: no other file is ever removed."""
    if not isinstance(path, str) or not os.path.isabs(path) or not path.endswith(".txt"):
        return
    own = os.path.realpath(os.path.join(str(owner.folder), HANDOFFS, lane))
    if os.path.dirname(path) != own:
        return
    try:
        os.unlink(path)
    except OSError:
        pass


def _filled(path):
    """Whether path is a file with something in it: a doc an agent began is named to the separate agent that
    takes its place, an empty or missing one is not."""
    try:
        return isinstance(path, str) and os.path.isfile(path) and os.path.getsize(path) > 0
    except OSError:
        return False


def _span(seconds):
    """A time limit in words: whole minutes, else seconds."""
    seconds = int(seconds)
    if seconds >= 60 and seconds % 60 == 0:
        return "%d minute%s" % (seconds // 60, "" if seconds == 60 else "s")
    return "%d second%s" % (seconds, "" if seconds == 1 else "s")


def _marks(entry):
    """A record entry's fresh: the lane's next start opens a new conversation
    from a handoff (Lanes.start_fresh). None when unset, or when it is not a
    mark (a record written before the field reads as unset)."""
    marks = entry.get("fresh") if isinstance(entry, dict) else None
    return marks if isinstance(marks, dict) else None


def _first_turn(entry):
    """The own fields (OWN_FIELDS) of the conversation started from a handoff
    that had not answered yet, as the record entry's mark keeps them (fresh's
    entry, naming fresh's session), or None."""
    marks = _marks(entry) or {}
    kept = marks.get("entry")
    session = marks.get("session")
    if not isinstance(kept, dict) or not isinstance(session, str) or kept.get("session") != session:
        return None
    return {name: kept[name] for name in OWN_FIELDS if name in kept}


def _stage(entry):
    """The stage of a record entry's handoff, or None."""
    marks = entry.get("handoff") if isinstance(entry, dict) else None
    return marks.get("stage") if isinstance(marks, dict) else None


def _doc_owed(entry):
    """Whether a record entry's handoff doc is still to be written (stage due, winding or writing, of a conversation
    that is not a new one from a handoff that has not answered yet): the agent is brought back at an operator's start
    to write it with no card, as one with open work is; not a switch doc's."""
    marks = entry.get("handoff") if isinstance(entry, dict) else None
    return (_first_turn(entry) is None and _stage(entry) in ("due", "winding", "writing")
            and not marks.get("switch"))      # a switch doc (the agent model setting moved the lane) is written at its start


def _whole(number):
    return isinstance(number, int) and not isinstance(number, bool)


def _worker_id(one):
    """What tells one record worker from another: its ID (a Claude worker's task, a Codex subagent's thread) with
    its card, else, for a record an earlier operator left, its card and name."""
    return (one["card"], one["id"]) if one.get("id") else (one["card"], None, one.get("name"))


def _worker_name(info):
    """The code name a subagent's start names its worker by, which the agent's call before it names too (the
    runbook's /worker-card, worker=): the name on the first line of its brief ("Your code name is NAME"), else, for a
    Claude Code start (kind task), the first word of its short description, which starts with it; punctuation after
    the name is left off. None when the start names none (a Codex start, whose adapter reports no brief, and a
    Claude Code start with no description)."""
    brief = info.get("prompt")
    if isinstance(brief, str):
        found = re.match(r"\s*Your code name is (?!now )(\S+)", brief)
        named = found.group(1).strip(".,:;") if found else ""
        if named:
            return named
    if info.get("kind") == "task" and isinstance(info.get("name"), str):
        words = info["name"].split()
        return words[0].strip(".,:;") or None if words else None
    return None


def _ended_workers(kept):
    """The workers in the record's workers list that had ended, whose result was not posted yet (marked ended with
    how, _record_workers), each a dict with a card, a name and what it ended as, copied; the newest ENDED_KEPT."""
    return [dict(one) for one in (kept if isinstance(kept, list) else ())
            if isinstance(one, dict) and isinstance(one.get("card"), str) and isinstance(one.get("name"), str)
            and isinstance(one.get("ended"), str) and one["ended"]][-ENDED_KEPT:]


def _gone_ended(kept, known=()):
    """The workers in the record's workers list that had ended with their result not posted (_ended_workers), for
    a new conversation that cannot reach them (Orchestrator.start's gone list): each copied without what marks it
    ended (ended, ref, run), so a later reload's _merged_workers keeps it among the cut-off workers, and marked
    ended_unposted, so the message names it as work that had ended (cards.workers_cut_off_text). One already in
    known (the running workers' list) is left out."""
    seen = {_worker_id(one) for one in known}
    return [dict({k: v for k, v in one.items() if k not in ("ended", "ref", "run")}, ended_unposted=True)
            for one in _ended_workers(kept) if _worker_id(one) not in seen]


def _merged_workers(*lists):
    """The workers in the record lists given (workers, cut_off_workers), each a dict with a card and a name, copied
    and without doubles (a worker is the same by its ID, else by its card and name), in the order given; what is not
    one is left out, and so is a worker marked ended: its result waits, but it runs no more and is not carried on."""
    found, seen = [], set()
    for kept in lists:
        for one in kept if isinstance(kept, list) else ():
            if isinstance(one, dict) and isinstance(one.get("card"), str) and isinstance(one.get("name"), str) \
                    and not one.get("ended") and _worker_id(one) not in seen:
                seen.add(_worker_id(one))
                found.append(dict(one))
    return found


def _names(entry):
    """The code names a record entry lists (names), oldest first; a record
    without the field, or with something else in it, lists none."""
    found = entry.get("names") if isinstance(entry, dict) else None
    return [n for n in found if isinstance(n, str)] if isinstance(found, list) else []


def _taken(entry, own=None):
    """Every name the project has had that a new code name must not repeat: the
    record entry's names, its name, the one a conversation started from a
    handoff that has not answered yet keeps in the mark (fresh's entry), and
    the name of own, the fields a conversation keeps while the record is still
    the previous one's."""
    entry = entry if isinstance(entry, dict) else {}
    pending = (_marks(entry) or {}).get("entry")
    kept = _names(entry) + [entry.get("name"), pending.get("name") if isinstance(pending, dict) else None,
                            own.get("name") if isinstance(own, dict) else None]
    return [n for n in kept if isinstance(n, str)]


def _names_with(entry, name):
    """The record entry's names with name added at the end when it is not there,
    the newest PAST_KEPT of them."""
    kept = _names(entry)
    if name not in kept:
        kept.append(name)
    return kept[-PAST_KEPT:]


def _notes(marks):
    """The record's handoff notes: {key, card, name, path} of each worker the
    handoff asked to stop with a note, or []. One whose worker was stopped is
    marked so (stopped)."""
    found = marks.get("notes") if isinstance(marks, dict) else None
    return [dict(one) for one in found or [] if isinstance(one, dict) and isinstance(one.get("path"), str)
            and isinstance(one.get("key"), str)]


def _note_list(notes):
    """(name, card, path) of each worker the next conversation is told of (notes: _notes): the path of its note
    when the file is there, None for a worker that was stopped (the record's stopped) before it wrote one. A
    worker that ended on its own, whose result was posted on its card, left no note and is left out."""
    return [(one.get("name") or "a worker", one.get("card"), one["path"] if os.path.isfile(one["path"]) else None)
            for one in notes if os.path.isfile(one["path"]) or one.get("stopped") is True]


def _branch_head(pid, parents):
    """The first process of the branch pid is in, among the processes parents ({pid: its parent's pid}) holds:
    up from pid while its parent is one of them."""
    for _ in range(len(parents)):
        parent = parents.get(pid)
        if parent is None or parent not in parents or parent == pid:
            break
        pid = parent
    return pid


def _note_for(notes, key, ident):
    """The entry of notes (the record's handoff notes) named for the running worker key, whose ID (Claude Code's
    task, Codex's thread) is ident: its own, else the one named for the same worker's earlier run. A run that a
    SendMessage call carries on, or one that takes a paused run's place, is told by a call of its own, under a key
    of its own, and is the same worker, told when that one was. None when there is neither."""
    one = next((one for one in notes if one.get("key") == key), None)
    if one is None and ident:
        one = next((one for one in notes if one.get("id") == ident), None)
    return one


def _told_at(one, marks):
    """When a worker's note entry (one, from the record's handoff marks) was last told to stop, or None when it was
    not: its told, or, for an entry an earlier operator wrote with no told at all, the time its workers were
    wound (marks' wound)."""
    if not isinstance(one, dict):
        return None
    if "told" in one:
        return one["told"] if _whole(one["told"]) else None
    wound = marks.get("wound") if isinstance(marks, dict) else None
    return wound if _whole(wound) and marks.get("stage") == "winding" else None


def _over(use, percent):
    """Whether a usage report (use: {used, size}) is at or above percent of its
    context window; None when it cannot say (no report, no positive size, or
    no threshold yet: percent None)."""
    if not isinstance(use, dict) or not _whole(percent):
        return None
    used, size = use.get("used"), use.get("size")
    if not _whole(used) or not _whole(size) or size <= 0 or used < 0:
        return None
    return used * 100 >= percent * size


def _percent_of(use):
    """How full a usage report says the context window is, in whole percent."""
    return use["used"] * 100 // use["size"]


def _threshold(owner):
    """The auto-handoff threshold the Lanes follows, in percent: the one the
    board sent last, or None until the board has sent one. The operator never
    stands in a value of its own (a built-in one has dropped a person's saved
    threshold's handoff once, when a newer operator started before the board's
    answer came): until the threshold is known, nothing is judged by it
    (_over says None for it), no handoff is started or left, and one under way
    is kept as the record has it."""
    percent = getattr(owner, "handoff_percent", None)
    return percent if _whole(percent) else None


def handoff_folder(folder, lane, project, at):
    """(the real path of the lane's own handoffs folder, None): <folder>/
    HANDOFFS/<lane>, folder being the operator's, made when it is not there
    yet, each level for this account alone (0700), with its list of handoff
    docs (HANDOFF_MOC, 0600, _moc_text) made in it when that is not there,
    dated by the epoch seconds at and named for the project. (None, why) when
    the lane's name cannot name a folder, a link or something other than a
    folder is in the place of either level, or it cannot be made. A link or
    anything else at handover.md is left as it is (list_doc refuses it)."""
    if not isinstance(lane, str) or not LANE.fullmatch(lane):
        return None, "the lane's name cannot name its handoffs folder"
    top = os.path.join(str(folder), HANDOFFS)
    place = os.path.join(top, lane)
    try:
        for level in (top, place):
            try:
                os.mkdir(level, 0o700)
            except FileExistsError:
                pass
            seen = os.lstat(level)
            if not stat.S_ISDIR(seen.st_mode):
                return None, "something other than a folder is in the place of %s" % level
            if stat.S_IMODE(seen.st_mode) != 0o700:
                os.chmod(level, 0o700)
        moc = os.path.join(place, HANDOFF_MOC)
        if not os.path.lexists(moc):
            try:
                fd = os.open(moc, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
            except FileExistsError:
                fd = None
            if fd is not None:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    os.fchmod(f.fileno(), 0o600)
                    f.write(_moc_text(project or lane, _day(at)))
    except OSError as problem:
        return None, "the project's handoffs folder could not be made (%s)" % (problem.strerror or type(problem).__name__)
    return os.path.realpath(place), None


def _note_path(handoffs, lane, at, taken=()):
    """A file for a worker's note in the lane's handoffs folder, which does not
    exist yet and is not in taken: worker-<yyyymmdd>-<lane>-<hhmm>-<n>.md, local
    time, n from 1; None when the folder is not known or no name is free."""
    if not handoffs:
        return None
    stamp = time.localtime(at)
    for n in range(1, 100):
        path = os.path.join(handoffs, "worker-%s-%s-%s-%d.md" % (time.strftime("%Y%m%d", stamp), lane,
                                                               time.strftime("%H%M", stamp), n))
        if path not in taken and not os.path.lexists(path):
            return path
    return None


def _day(at):
    """The local date at the epoch seconds at, as the frontmatter writes it (yyyymmdd)."""
    return time.strftime("%Y%m%d", time.localtime(at))


def _moc_text(project, day):
    """A new handover.md for the project's handoffs folder, dated day: the
    person's frontmatter (status perpetual) and a title; list_doc adds each
    kept doc below it."""
    name = " ".join(str(project).split())
    description = ("The list of the handoff docs written for the project %s, one link per doc, oldest first. "
                   "Facilitator's operator adds each doc once it is written." % name)
    return ("---\ntags:\nlinks:\ncreated: %s\nupdated: %s\nstatus: perpetual\nimportance: medium\n"
            "description: %s\n---\n\n# Handoffs of %s\n\n" % (day, day, json.dumps(description, ensure_ascii=False),
                                                              name))


def list_doc(path, project, at):
    """Add the line linking the kept handoff doc at path ("- [[its name]]",
    the name without .md) to the end of handover.md beside it, once, and set
    that file's updated to the date at the epoch seconds at. A handover.md
    that is gone is made again first (_moc_text, for project). The file is
    written whole, 0600, in place of the old one. None once the line is
    there; else why: a link or anything but a file at handover.md, one over
    HANDOFF_MOC_MOST bytes or not UTF-8 text, or a write that failed."""
    folder = os.path.dirname(path)
    moc = os.path.join(folder, HANDOFF_MOC)
    name = os.path.basename(path)
    line = "- [[%s]]" % (name[:-len(".md")] if name.endswith(".md") else name)
    day = _day(at)
    try:
        fd = os.open(moc, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except FileNotFoundError:
        text = _moc_text(project, day)
    except OSError as problem:
        if os.path.islink(moc):
            return "a link, not a file, is at %s" % HANDOFF_MOC
        return "%s could not be read (%s)" % (HANDOFF_MOC, problem.strerror or type(problem).__name__)
    else:
        with os.fdopen(fd, "rb") as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                return "what is at %s is not a file" % HANDOFF_MOC
            data = f.read(HANDOFF_MOC_MOST + 1)
        if len(data) > HANDOFF_MOC_MOST:
            return "%s is over %d KB" % (HANDOFF_MOC, HANDOFF_MOC_MOST // 1024)
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            return "%s is not UTF-8 text" % HANDOFF_MOC
    if line in (each.strip() for each in text.splitlines()):
        return None
    if text.startswith("---\n"):
        end = text.find("\n---", 3)
        if end > 0:
            head = re.sub(r"(?m)^updated:.*$", "updated: " + day, text[:end], count=1)
            text = head + text[end:]
    text = (text if text.endswith("\n") or not text else text + "\n") + line + "\n"
    tmp = os.path.join(folder, "." + HANDOFF_MOC + ".tmp")
    try:
        try:
            os.unlink(tmp)      # one a cut-off write left, or a link, which is never followed
        except FileNotFoundError:
            pass
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            os.fchmod(f.fileno(), 0o600)
            f.write(text)
        os.replace(tmp, moc)
    except OSError as problem:
        return "%s could not be written (%s)" % (HANDOFF_MOC, problem.strerror or type(problem).__name__)
    return None


def _owner_only(path):
    """The kept doc at path made 0600, as the operator's other files are; a
    link is never followed, and a doc that cannot be changed stays as it is."""
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except OSError:
        return
    try:
        os.fchmod(fd, 0o600)
    except OSError:
        pass
    finally:
        os.close(fd)


def _instructions_file(owner):
    """The file of Facilitator's handoff instructions: the Lanes' own handoff_instructions when set (a test's),
    else HANDOFF_INSTRUCTIONS in the operator's own folder, which an update brings with the operator's files. No
    home folder is read: a skill of the person's own can never stand in for it."""
    given = getattr(owner, "handoff_instructions", None)
    if given:
        return str(given)
    return str(HERE / HANDOFF_INSTRUCTIONS)


def _doc_path(folder, lane, name, at):
    """The path of a new handoff doc in the handoffs folder folder, at the
    epoch seconds at, local time: handoff-<yyyymmdd>-<lane>-<code name>-auto-<hhmm>.md
    (handoff-20261115-facilitator-claude-opus-5-5-xhigh-irm-15-1-auto-1802.md), with -2, -3, ...
    before .md when the name is taken; a slash in the name is written as an
    underscore. None when no name is free."""
    stamp = time.localtime(at)
    base = "handoff-%s-%s-%s-auto-%s" % (time.strftime("%Y%m%d", stamp), lane, (name or "agent").replace("/", "_"),
                                         time.strftime("%H%M", stamp))
    for count in range(1, 100):
        path = os.path.join(folder, base + ("-%d" % count if count > 1 else "") + ".md")
        if not os.path.lexists(path):
            return path
    return None


def _handoff_doc(path):
    """(the doc's text, None) for the file a handoff turn was asked to write at
    path: a file, not a link, of at most HANDOFF_DOC_MOST bytes, UTF-8 text and
    not empty; else (None, why)."""
    try:
        seen = os.lstat(path)
    except FileNotFoundError:
        return None, "no file was written at the path its turn named"
    except OSError as problem:
        return None, "its file could not be read (%s)" % type(problem).__name__
    if stat.S_ISLNK(seen.st_mode):
        return None, "a link, not a file, is at the path its turn named"
    if not stat.S_ISREG(seen.st_mode):
        return None, "what is at the path its turn named is not a file"
    if seen.st_size > HANDOFF_DOC_MOST:
        return None, "its file is over %d KB" % (HANDOFF_DOC_MOST // 1024)
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, "rb") as f:
            data = f.read(HANDOFF_DOC_MOST + 1)
    except OSError as problem:
        return None, "its file could not be read (%s)" % type(problem).__name__
    if len(data) > HANDOFF_DOC_MOST:
        return None, "its file is over %d KB" % (HANDOFF_DOC_MOST // 1024)
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return None, "its file is not UTF-8 text"
    if not text.strip():
        return None, "its file is empty"
    return text, None


def _lessons_file(folder):
    """(the path of the project's lessons file in the handoffs folder folder, its text, its word count): the text
    and count are None and 0 when there is no file there, or it is a link, not a file, over HANDOFF_DOC_MOST bytes,
    not UTF-8 or empty (the checks of a handoff doc, _handoff_doc). Nothing is made or cut: a read that fails is
    a file that is not there."""
    path = os.path.join(folder, LESSONS)
    text, _ = _handoff_doc(path)
    return (path, None, 0) if text is None else (path, text, len(text.split()))


def _words_note(folder):
    """What a log line says of the lessons file in folder: its word count, or that there is none."""
    count = _lessons_file(folder)[2]
    return "its lessons file is %d words" % count if count else "no lessons file yet"


def _answer_texts(reply, steps):
    """What is posted for a turn's answer outside finish_card, in the order
    tried, each (the words, whether the steps auto mode blocked go with them,
    whether they are all it is; cards.let_go_answer posts it): what the agent
    wrote with the steps, then what it wrote alone; the steps alone for a turn
    that wrote nothing; nothing when there is neither."""
    if reply.strip():
        return ([(reply, True, False)] if steps else []) + [(reply, False, False)]
    return [("", True, True)] if steps else []


def _after(claim, count):
    """The claim without its first count messages (answers to requests read off
    the board's state), its widget messages and reminders kept."""
    rest = dict(claim)
    for name in ("messages", "message_via", "message_by", "message_agent", "message_ts"):
        rest[name] = list(claim.get(name) or [])[count:]
    return rest


def _go_on(hands, keep):
    """The turns that waited for the claim of answers read off the board's
    state go on to their end. Each but keep, whose course the claim already
    set, posts nothing."""
    for hand in hands:
        if hand is not keep:
            hand.superseded = True
        hand.bound.set()


# ---- all of them ----------------------------------------------------------------------

class Lanes:
    """The orchestrators of this operator.

        lanes = Lanes(folder, base, key_file)
        lanes.reload()          # the agents the record says were running, brought back
        lanes.want(wanted)      # the board's wanted lanes, from its answer to a poll
        lanes.close_all()       # the operator ends: every program ended

    base and key_file are the board's address and the file holding its key, each
    one or a function returning the current one; every answer to the calls made
    for an agent must carry the board's seal made with the key the operator
    shares with it, in seal_file (operator.key in folder by default). table is
    the agents table (agents.KNOWN by default; a test passes its own), home the
    folder every project folder must be inside (the account's home by default),
    session_meta what each session is opened with (nothing by default; the live
    test asks for no user settings), environ what Node, an installed agent
    program and the agents' environment are looked for in, and note a function
    that writes a line to the operator's log. agent and model are for a test
    alone: the agent an agent started by itself gets in place of the one the
    agent model setting or agents.choose picks, and a word in the model it is
    started on in place of the setting's or the entry's default (the operator
    itself passes neither). An agent program
    is installed into folder's agents/ the first time it is needed (agents.py).
    node_from is the operator's folder, whose own Node is the only one the agents
    run on: the one the Facilitator app put there on the Mac, the one the server
    downloaded on a paired server; left out (a test), the node FACILITATOR_NODE
    in environ names. waiting is a function saying whether that Node is not
    ready yet (a server's downloads still run; on the Mac its copy is not in
    place), while which no agent starts or is brought back, with nothing posted;
    waiting_words is the log's two lines about it, said once each: that nothing
    starts until it is ready, and that it is.

    On a paired server (see the top of this file) door is the door.Door that
    gives each lane its own key at the agent door, in place of base, key_file
    and seal_file; machine is the server's name on the board, which the replies
    for a start that failed name it by (agents.server_words); node_failed a
    function giving why the last download of Node failed, or None; and fetch a
    function that starts the downloads again, which a start refused for want of
    Node calls, so the next message tries with what it brings.

    explainer is for a test alone: the object that explains the steps waiting for
    an OK (its start(step, folder) gives an explain.Job) in place of the
    Explainer made from Facilitator's own Claude Code (explain_step)."""

    def __init__(self, folder, base, key_file, table=None, home=None, session_meta=None, environ=None, note=None,
                 seal_file=None, agent=None, model=None, limits_file=None,
                 door=None, node_from=None, machine=None, waiting=None, node_failed=None, fetch=None,
                 waiting_words=None, explainer=None, uploads=None):
        self.folder = Path(folder)
        self.record = Record(folder)
        self.base, self.key_file = base, key_file
        self.seal_file = seal_file if seal_file is not None else Path(folder) / KEY_FILE
        self.table = agents.KNOWN if table is None else table
        self.home = home
        self.session_meta = session_meta
        self.environ = environ
        self.agent, self.model = agent, model
        self._note = note
        self._explainer = explainer     # a test's own; None: the Explainers made in _explainer_of
        self._explainers = {}           # (Claude Code's program, the board's address) -> its explain.Explainer
        self._explain_lock = threading.Lock()
        self._lock = threading.Lock()
        self._running = {}              # lane -> Orchestrator
        self._loading = {}              # lane -> Orchestrator being started or brought back, ended with the others
        self._starting = set()
        self._elsewhere = set()         # lanes whose switch doc a separate agent writes now (_elsewhere_doc): held
        self._handing = set()           # lanes whose handoff step runs now (hand_off): not quiet (nothing_running)
        self._wake_notes = {}           # lane -> (name, card, path) of the notes of workers stopped for a handoff, until
                                        # the new conversation's start tells them (_wake_lane, _start_from)
        self._wake_threads = []         # the starts of _wake_lane, which a test can join
        self._carried = {}              # lane -> {fails, at, base, told} of a stuck handoff carry_handoffs starts: the
                                        # failed tries in a row, when the next may go, the handoff's tries when the lane
                                        # last ran, whether the person was told; gone once the handoff is answered
        self._held_off = {}             # lane -> since of the waiting cards a start failed for
        self._untrusted = {}            # lane -> since of the waiting cards not started for an untrusted folder
        self._held = {}                 # lane -> {entry, why} of an agent the record says ran that waits for the board to
                                        # name its folder: "gone" until the first answer, "question" until a later one
        self._fresh_texts = {}          # lane -> the handoff text its next start opens a new conversation with
        self._closing = threading.Event()   # the operator is ending: nothing more is started or answered
        self.limits_file = limits_file  # this operator's claude-limits.json (Mac or server), or None
        self._away = False              # the Node was not ready, so agents left running in the record wait to be brought back
        self.door = door                # on a paired server: the lanes' keys at the agent door (door.py)
        self.uploads = [str(f) for f in uploads] if uploads else []     # on the Mac: the board's folders of attachments,
                                        # newest first, which a message's files are cloned from (attachments.MacSource);
                                        # empty on a server
        self.node_from = node_from      # on a paired server: the operator folder whose Node alone is used
        self.machine = machine          # on a paired server: its name on the board
        self.wait_seconds = DOOR_WAIT_SECONDS if door is not None else WAIT_SECONDS
        self._waiting = waiting         # whether the Node the agents run on is not ready yet
        self._waiting_words = waiting_words or WAITING_WORDS
        self._node_failed = node_failed
        self._fetch = fetch
        self._wait_said = False         # the log says the Node holds the starts up, until it is ready
        self.setting = None             # the agent model setting the board sent last ("" for Default), or None
        self.downloads = agents.Downloads()     # the copies finish_installs downloads ahead, as the board is told
        self._finishing = None          # finish_installs's thread, while one runs
        self._tried = set()             # (agent, pin) of each copy a run of finish_installs set out to download
        self._update_retry = {}         # agent -> {pin, tries, at}: an update copy whose download failed, how many times,
                                        # and when (self._clock) it is downloaded again (retry_updates)
        self._clock = time.monotonic    # the seconds _update_retry counts by; a test turns it by hand
        self._quietly = False           # the thread of _finishing is a retry of updates, which the board is not told of
        self._queued = False            # a run asked for while a retry of updates ran: set out when it ends
        self.handoff_percent = None     # the auto-handoff threshold the board sent last, in percent, or None
                                        # (None until one comes: nothing is judged by it before)
        self.coauthor = True            # the co-author switch the board sent last (coauthor.py); on until it says 0
        self.handoff_instructions = None    # the handoff instructions' file, or None for HANDOFF_INSTRUCTIONS in HERE
        # the lists of cards with work running, told to the board (see the top of this file); all of it guarded by
        # _live_cv, whose lock is taken alone and never while _lock or an Orchestrator's lock is held by the thread
        self._live_cv = threading.Condition()
        self._live_run = secrets.token_hex(8)   # made once for each start of the operator, the same for all its lanes
        self._live_send_lock = threading.Lock()     # one list on the wire at a time: each lane's seq rises in the order sent
        self._work_out = {}             # lane -> the facts for the board's rules (turns and workers that started or
                                        # ended) not told yet, each with its n (WORK_KEPT at most); told beside the lists
        self._work_n = {}               # lane -> the n of the last fact made, counted from 1 within this run
        self._live_seq = {}             # lane -> the seq of the last list sent
        self._live_sent = {}            # lane -> the cards of the last list the board took
        self._live_waiting = {}         # lane -> the cards of it that only wait for the internet, as the board took them
        self._live_paused = {}          # lane -> the cards of it paused for a handoff, as the board took them
        self._pause_lock = threading.Lock()     # guards _pause_worked and nothing else, taken alone
        self._pause_worked = {}         # lane -> {the key of a worker other than the handoff's stopped ones: its cards}
                                        # since its notes were made: those cards are never paused again (_paused_for),
                                        # in memory only
        self._live_out = {}             # lane -> {card: when it left the list}, told gone once LIVE_SETTLE has passed
        self._live_dirty = set()        # lanes whose list may have changed since the sender last looked
        self._live_tick = 0
        self._live_want = {}            # lane -> the tick of the newest change signalled (live_changed, live_flush)
        self._live_done = {}            # lane -> the tick of the newest change the sender dealt with
        self._live_due = {}             # lane -> the monotonic time it is looked at again: a settle second ending,
                                        # or a list the board did not take being tried again
        self._live_fails = {}           # lane -> lists the board did not take, one after another
        self._live_all = False          # the next pass tells every lane, whether or not its list changed (live_resend)
        self._live_old = set()          # lanes whose board does not know the route: told at the rounds only
        self._live_gone = set()         # lanes the board has no project for: left out of the rounds until they run
        self._live_boards = {}          # lane -> the board the lane's lists are told to, kept so the board's proof of
                                        # itself is asked for once, not at every list
        # a server's count of the seconds its agents work on each card (see the top of this file), guarded by
        # _green_lock; counted and written by the sender thread, and once more at the operator's end
        self._green_lock = threading.Lock()
        self._green_clock = time.monotonic      # the clock the count runs on, the server's own; a test turns it by hand
        self._green = self._green_read() if door is not None else {}    # lane -> {card: seconds}, least recently counted first
        self._green_seen = {}           # lane -> (when, the cards with work running) at the last look
        self._green_moved = {lane: set(kept) for lane, kept in self._green.items()}    # lane -> the cards whose figure
                                        # the board was not told since it moved (all of them when this operator starts)
        self._green_dirty = False       # a count moved since green.json was written
        self._live_thread = threading.Thread(target=self._live_loop, name="live-work", daemon=True)
        self._live_thread.start()

    def attachment_source(self, lane):
        """Where the files of a message for lane are got from: through the agent door on a paired server
        (attachments.DoorSource, on a board of its own, so the listen's cuts never touch a download), else
        cloned from the board's uploads folders on the Mac (attachments.MacSource)."""
        if self.door is not None:
            return attachments.DoorSource(board_of(self, lane))
        return attachments.MacSource(self.uploads)

    def note(self, words):
        if self._note is not None:
            try:
                self._note(words)
            except Exception:
                pass

    # -- the board
    def board_for(self, lane):
        return board_of(self, lane)

    # -- the explanation of a step that waits for the person's OK
    def explain_step(self, lane, step, folder):
        """Start the explanation of a step (a masked steps.record) that waits for the OK of a
        request on the lane, for the agent working in folder: its explain.Job, which gives
        the text or None, or None at once when this operator has no Claude Code of
        Facilitator's own to explain with (explain.py)."""
        maker = self._explainer if self._explainer is not None else self._explainer_of()
        return None if maker is None else maker.start(step, folder)

    def _explainer_of(self):
        """The Explainer for the board these lanes call: it runs Facilitator's installed Claude
        Code (the pinned copy, or an older one that is whole while the new one downloads),
        or None when that is not installed. One for each program and board address, kept,
        so what it remembered and the calls running at once count across lanes."""
        entry = self.table.get("claude")
        if not isinstance(entry, dict) or not entry.get("claude_code"):
            return None
        where = agents.installed("claude", entry, self.environ, folder=self.folder, older=True)
        program = agents.claude_code(entry, where) if where is not None else None
        if program is None:
            return None
        if self.door is not None:
            base = self.door.base
        else:
            base = self.base() if callable(self.base) else self.base
        address = urllib.parse.urlsplit(str(base)).netloc or "127.0.0.1:8877"
        with self._explain_lock:
            one = self._explainers.get((str(program), address))
            if one is None:
                one = self._explainers[(str(program), address)] = explain.Explainer(
                    program, self.folder, board=address, home=self.home, note=self.note, environ=self.environ)
            return one

    def lane_env(self, lane):
        return lane_env(self, lane)

    # -- the Node the agents run on
    def _ready(self):
        """Whether agents can be started now: always, unless waiting says the
        Node they run on is not ready (a paired server's downloads still run; on
        the Mac the app has not put its copy in the operator folder). Then
        nothing starts, nothing is posted, and the log says so once; once it is
        ready the agents left running in the record are brought back
        (_reload), and the log says that once."""
        if self._waiting is not None and self._waiting():
            with self._lock:
                told, self._away, self._wait_said = self._wait_said, True, True
            if not told:
                self.note(self._waiting_words[0])
            return False
        with self._lock:
            back, self._away, self._wait_said = self._away, False, False
        if back:
            self.note(self._waiting_words[1])
            self._reload()
        return True

    # -- coming back
    def reload(self):
        """Bring back the agents the record says were running when the operator
        last ended (see the top of this file), each on a thread of its own since
        starting a program takes seconds. An agent already running or starting
        here is left alone. The program a dead operator left running is ended
        first (end_leftovers), and, while the Node is not ready (_ready),
        nothing is brought back yet. Returns the threads, which a test can
        join."""
        self.end_leftovers()
        if not self._ready():
            return []
        return self._reload()

    def end_leftovers(self):
        """The programs the record says were started by an operator that died
        without ending them: each recorded pid that still runs with the start
        time the record holds (acp.end_leftover) is ended, with everything below
        it, before any agent is brought back. A pid that no longer runs, or runs
        as another process, is left alone. Their cut-off turns come back as at
        any reload. Returns how many were ended."""
        ended = 0
        for entry in self.record.all():
            pid, started = entry.get("pid"), entry.get("pid_start")
            # a program whose start time was not recorded cannot be told from another process by the pid alone, so it is
            # never touched
            if not (_whole(pid) and pid > 1 and _whole(started)):
                continue
            lane = entry.get("lane")
            with self._lock:
                mine = self._running.get(lane) or self._loading.get(lane)
            if mine is not None and mine.client is not None and mine.client.pgid == pid:
                continue
            first = bool((self.table.get(entry.get("agent")) or {}).get("end_program_first"))
            if acp.end_leftover(pid, started, program_first=first):
                ended += 1
                self.note("ended the program of an agent a dead operator left running (%s, lane %s)"
                          % (entry.get("agent"), lane))
            self.record.update(lane, pid=None, pid_start=None)
        return ended

    def _reload(self):
        self.tidy()
        with self._lock:
            running = [e for e in self.record.all() if e.get("state") == "running"
                       and e["lane"] not in self._running and e["lane"] not in self._starting
                       and e["lane"] not in self._held]
            # one with a turn cut off, a request waiting for the person's OK, or a handoff doc still to be
            # written is brought back to finish it; one with nothing open is recorded off, and starts on its
            # next card
            todo = [e for e in running if e.get("working") or e.get("asking") or e.get("workers")
                    or e.get("cut_off_workers") or (_first_turn(e) or {}).get("workers")
                    or (_first_turn(e) or {}).get("cut_off_workers") or _doc_owed(e)]
            for e in running:
                if e not in todo:
                    self.record.update(e["lane"], state="off", reason=None)
                    self.note("an agent with nothing open is not brought back; it starts on its next card (lane %s)"
                              % e["lane"])
            # an agent whose folder is not there may have had it renamed while the operator was away: it waits for the
            # board's first answer, which names where each lane's folder is (follow_folders)
            for e in [e for e in todo if _folder_gone(e)]:
                todo.remove(e)
                self._held[e["lane"]] = {"entry": e, "why": "gone"}
                self.note("an agent whose project's folder is not there waits for the board to name it (lane %s)" % e["lane"])
            self._starting.update(e["lane"] for e in todo)
        threads = [threading.Thread(target=self._reload_one, args=(e,), daemon=True) for e in todo]
        for thread in threads:
            thread.start()
        return threads

    def finish_installs(self):
        """Download, on a thread of its own, the current pin of each agent the
        person said yes to at setup whose pin folder is missing (a new pin after
        an update, or a download cut short). A board set up before setup asked
        has no answers and has run agents before: it is told which agents the person is signed in to
        (agents.detect), those are recorded as the answers, and nothing is shown
        or asked; when that cannot be told yet, nothing is downloaded ahead and
        it is tried again at the next start. A start of such an agent in the
        meantime waits for this run to end (_await_copies; a start that comes
        before the run is set out waits under the install lock, agents.install),
        and if this one failed, makes its own try; except for an agent that has
        an older working copy on disk, whose copy is quiet (_run_of): the board
        is told nothing of it, neither while it downloads nor when it fails, no start waits
        for it, and starts, new or brought back, run on the older copy while it downloads and
        after it fails (agents.launch_from, older); a few minutes after a failure it is
        downloaded again, and again, until it is there or the pin moves (retry_updates). The copies it downloads, the
        bytes each is to bring (asked first, agents.download_size) and has
        brought, and how the run ended are kept in downloads (agents.Downloads),
        which each of the operator's polls tells the board, whose pages cover
        the board while it runs (downloads_report); with the answers on record,
        the run is set out before this returns, so the operator's next poll
        tells of it. One runs at a time: while one does, its thread is returned,
        and when that one only downloads updates again (retry_updates), this run
        is set out the moment it ends, so a Try again is never lost.
        Returns the thread, which a test can join."""
        with self._lock:
            running = self._finishing
            if running is not None:
                if self._quietly:
                    self._queued = True
                return running
            said = agents.chosen(self.folder)
            missing = self._missing(said) if said is not None else None
            if missing:
                self._run_of(missing)
            thread = threading.Thread(target=self._finish_installs, args=(said, missing), daemon=True)
            self._finishing = thread
            thread.start()
        return thread

    def _missing(self, said):
        """The agents answered yes whose copy of the current pin is not here, in order."""
        missing = []
        for name in agents.CHOICE:
            entry = self.table.get(name)
            if not said.get(name) or not isinstance(entry, dict) or not entry.get("package"):
                continue
            if agents.installed(name, entry, self.environ, folder=self.folder) is None:
                missing.append(name)
        return missing

    def _pin_of(self, name):
        return agents.lock_sha256(Path(agents.HERE) / self.table[name]["package"])

    def _run_of(self, missing):
        """A new run of these copies (downloads.start), each one's pin kept as tried. A copy of an
        agent with an older working copy on disk is quiet: the board is told nothing of it
        (agents.Downloads.report), no start waits for it, and starts run on the older copy
        (_older_copy)."""
        self._tried.update((name, self._pin_of(name)) for name in missing)
        self.downloads.start(missing, [n for n in missing if self._older_copy(n) is not None])

    def _older_copy(self, name):
        """The newest older fully installed copy of an agent whose copy of the current pin is not
        installed (agents.installed), or None."""
        return agents.installed(name, self.table[name], self.environ, folder=self.folder, older=True)

    def look_for_missing(self):
        """finish_installs, when the copy of an agent answered yes is missing for a
        pin no run has tried: a pull or an update moved the pin while this operator
        ran, which the operator's polls look for (an operator that starts after it
        looks at its start). A pin whose download failed is tried again only when
        the person asks for it (Try again), never by this; a failed update's is
        tried again by retry_updates. Never on a paired
        server, whose own downloads bring its copies (agent_operator.download).
        True when a run started."""
        if self.door is not None:
            return False
        said = agents.chosen(self.folder)
        if said is None or self.finishing():
            return False
        missing = self._missing(said)
        if not missing or all((name, self._pin_of(name)) in self._tried for name in missing):
            return False
        self.note("the current copy of %s is missing; it is downloaded" % ", ".join(missing))
        self.finish_installs()
        return True

    def retry_updates(self):
        """Download again an update copy (of an agent with an older working copy on disk) whose
        download failed, once its wait is over, and the board hears nothing of it: the
        older copy keeps running, and is replaced only by a copy that came whole (agents.install
        stamps a folder only after the program is there and every tarball matched its checksum;
        a download cut short is started again whole, and a folder with no stamp is never used).
        The wait is UPDATE_RETRY_GAPS[0] seconds after the first failure, and each failure
        since makes it the next, the last one over and over, so a Mac with no internet is asked
        a few times an hour and never in a loop. Called with every poll. Nothing starts while a
        run of finish_installs goes on (a first download, which is the person's to try again,
        or another update's retry), so a copy is never downloaded twice at once, and none
        for a pin that moved (a run of its own looks after it, look_for_missing) or a copy that is
        there. Never on a paired server. True when a retry started."""
        if self.door is not None or self._closing.is_set():
            return False
        with self._lock:
            if not self._update_retry or self._finishing is not None:
                return False
            said = agents.chosen(self.folder)
            if said is None:
                return False
            missing = self._missing(said)
            now, due = self._clock(), []
            for name, held in list(self._update_retry.items()):
                if name not in missing or held["pin"] != self._pin_of(name) or self._older_copy(name) is None:
                    del self._update_retry[name]
                elif now >= held["at"]:
                    due.append(name)
            if not due:
                return False
            tries = max(self._update_retry[n]["tries"] for n in due) + 1
            self._quietly = True
            self.downloads.retry(due)
            thread = threading.Thread(target=self._finish_installs, args=(said, due), daemon=True)
            self._finishing = thread
            thread.start()
        self.note("the update of %s is downloaded again (try %d)" % (", ".join(due), tries))
        return True

    def _update_failed(self, name):
        """The download of this copy failed: when it is a quiet one (an update), it is tried
        again after the next of UPDATE_RETRY_GAPS (retry_updates). A first download is not."""
        if name not in self.downloads.standing() or self._closing.is_set():
            return
        pin = self._pin_of(name)
        with self._lock:
            held = self._update_retry.get(name)
            tries = held["tries"] + 1 if held is not None and held["pin"] == pin else 1
            gap = UPDATE_RETRY_GAPS[min(tries, len(UPDATE_RETRY_GAPS)) - 1]
            self._update_retry[name] = {"pin": pin, "tries": tries, "at": self._clock() + gap}
        self.note("the older copy of %s keeps running; its update is downloaded again in %d minutes"
                  % (name, round(gap / 60)))

    def finishing(self):
        """Whether finish_installs's thread runs now."""
        with self._lock:
            return self._finishing is not None

    def covering(self):
        """Whether the board's pages cover the board for the downloads now: a copy that
        no start can do without is still to come (agents.Downloads.brings). A poll then
        asks the board to hold it a second at most, so the board hears how far the
        copies are every second; an update downloading, which is told to nobody, needs
        no such polls."""
        return self.downloads.brings()

    def _await_copies(self, agent=None):
        """A start, a pick-up or a bringing back of an agent whose copy the run of
        finish_installs is still to bring (any copy, for an agent not chosen yet)
        waits for the run to end, so the run is what downloads it and the board
        hears how far it is; then it goes on as before, and finds the copy there,
        or makes its own try. One that needs nothing of the run goes at once.
        Nothing is posted while it waits. A copy missing for a pin no run has
        tried is looked for first (look_for_missing), so it is the run's too."""
        self.look_for_missing()
        told = False
        while not self._closing.is_set() and self.downloads.brings(agent or None):
            if not told:
                told = True
                self.note("an agent waits for the copy being downloaded ahead (%s)" % (agent or "any agent"))
            self._closing.wait(AWAIT_COPIES_STEP)

    def downloads_report(self):
        """What the operator's next poll tells the board of the copies
        finish_installs downloads ahead (downloads.report). A copy its last run
        failed to download that a start has installed since counts as ready, so
        the board's pages never stay covered for a copy that is there."""
        told = self.downloads.report()
        if told is None or told["state"] != "failed":
            return told
        there = [item["agent"] for item in told["items"] if item["state"] == "failed"
                 and isinstance(self.table.get(item["agent"]), dict)
                 and agents.installed(item["agent"], self.table[item["agent"]], self.environ,
                                      folder=self.folder) is not None]
        if not there:
            return told
        self.downloads.settle(told["run"], there)
        return self.downloads.report()

    def _finish_installs(self, said=None, missing=None):
        try:
            self._finish(said, missing)
        finally:
            # the run ends as the thread lets go, together, so a run asked for once this one says it
            # ended is a new one
            with self._lock:
                if self._finishing is threading.current_thread():
                    self._finishing = None
                    self._quietly = False
                self.downloads.end()
                queued, self._queued = self._queued, False
            if queued and not self._closing.is_set():
                self.finish_installs()      # asked for while updates were downloaded again

    def _finish(self, said, missing):
        if said is None:
            if not agents.used_before(self.folder):
                return      # nothing to go by: a first start downloads as before, and a later operator start tells
            try:
                said = agents.detect(self.table, self.environ, folder=self.folder)
            except Exception as problem:
                self.note("could not tell which agents this person uses: %s" % type(problem).__name__)
                return
            if said is None:
                self.note("could not yet tell which agents this person uses; both stay open")
                return
            if agents.chosen(self.folder) is None and not self._closing.is_set():     # setup may have answered meanwhile
                agents.write_chosen(self.folder, said)
                self.note("recorded the agents this person is signed in to: %s"
                          % ", ".join(n for n in agents.CHOICE if said[n]))
            missing = self._missing(said)
            if missing:
                with self._lock:
                    self._run_of(missing)
        if not missing or self._closing.is_set():
            return
        for name in missing:
            try:
                size = agents.download_size(self.table[name])
            except Exception as problem:
                size = None
                self.note("could not tell the size of the current copy of %s: %s" % (name, type(problem).__name__))
            self.downloads.sized(name, size)
        for name in missing:
            if self._closing.is_set():
                return
            self.downloads.begin(name)
            try:
                agents.install(name, self.table[name], self.folder,
                               progress=lambda done, name=name: self.downloads.moved(name, done))
                self.downloads.ready(name)
                with self._lock:
                    self._update_retry.pop(name, None)
                self.note("downloaded the current copy of %s" % name)
            except agents.AgentUnavailable as refused:
                self.downloads.failed(name, refused.why)
                self.note("could not download the current copy of %s: %s" % (name, refused))
                self._update_failed(name)
            except Exception as problem:
                self.downloads.failed(name)
                self.note("could not download the current copy of %s: %s" % (name, type(problem).__name__))
                self._update_failed(name)

    def _reload_one(self, entry):
        """One agent the record says was running with a turn open or a request
        for the person's OK waiting, or one whose program stopped while it
        worked on a card (crashed), brought back: None once it listens, else
        the Refusal saying why not. When the lane's mark keeps
        the own fields of a conversation started from a handoff that had not
        answered yet (_first_turn), the open work is that conversation's: it
        is the one brought back, and the record stays on the previous
        conversation until a turn of it ends well, so the previous one is never
        told of a worker or a request it did not have."""
        lane = entry["lane"]
        mine = None
        try:
            own = _first_turn(entry)
            before_name = entry.get("name")     # the name of the conversation the mark's one continues
            stopped = entry.get("handoff")      # the previous conversation's, which keeps the notes of its stopped workers
            if own is not None:
                entry = {**entry, **own}
            why = self._unusable(entry)
            if why is not None:
                self.record.update(lane, state="failed", reason=why, working=[])
                self.note("could not reload an agent (lane %s): %s" % (lane, why))
                return Refusal(why)
            top = self.home if self.home is not None else folders.top()
            self._await_copies(entry["agent"])
            mine = Orchestrator(self, lane, entry["agent"], entry["name"], entry["model"], entry["folder"], lane)
            previous, notes = None, None
            if own is not None:
                mine._pending = dict(own)
                if own.get("introduced") is False:
                    previous, _ = self._fresh_text(lane, _marks(entry))
                    notes = _note_list(_notes(stopped)) or None
            # brought back with no card to hand it: a handoff doc still to be written goes ahead at once (a cut-off
            # card's turn still ends first, and so do the cards waiting for the lane when it listens; a request
            # waiting for the person's OK waits for the answer card)
            mine._handed_one = not entry.get("asking")
            mine._back_cards = True
            with self._lock:
                self._loading[lane] = mine
            try:
                mine.reload(self.table, entry, top, previous, before_name, notes)
            except Refusal as refused:
                if not mine.stopping.is_set():
                    self.note("could not reload an agent (lane %s): %s" % (lane, refused))
                mine = None
                return refused
            with self._lock:
                self._loading.pop(lane, None)
                self._running[lane] = mine
            self.note("reloaded an agent (%s, lane %s, session %s) with session/%s"
                      % (entry["agent"], lane, entry["session"], mine.reloaded_by))
            if own is not None:
                self.note("the agent reloaded for lane %s is the new conversation from a handoff, whose turn was cut "
                          "off before it answered; the record keeps the previous conversation until it answers" % lane)
        except Exception as problem:
            self.note("could not reload an agent (lane %s): unexpected %s" % (lane, type(problem).__name__))
            ended = mine is not None and mine.stopping.is_set()
            if mine is not None:
                mine.end()
            if not ended:
                self.record.update(lane, state="failed", reason="reload failed: unexpected %s" % type(problem).__name__,
                                   working=[])
            return Refusal("reload failed: unexpected %s" % type(problem).__name__)
        finally:
            with self._lock:
                self._starting.discard(lane)
                self._loading.pop(lane, None)
            self.tidy()

    def _unusable(self, entry):
        """Why a record entry cannot be brought back, in plain words, or None."""
        lane, name, model = entry.get("lane"), entry.get("name"), entry.get("model")
        bad = "agent record field missing or invalid: %s"
        if not isinstance(lane, str) or not LANE.fullmatch(lane):
            return bad % "lane"
        if not isinstance(entry.get("agent"), str) or entry["agent"] not in self.table:
            return "this operator does not know an agent called %s" % json.dumps(str(entry.get("agent"))[:40])
        if not isinstance(name, str) or not name.strip() or len(name) > NAME_MAX or _control(name):
            return bad % "name"
        if not isinstance(model, str) or not model.strip() or len(model) > MODEL_MAX or _control(model):
            return bad % "model"
        if "effort" in entry and entry["effort"] is not None and (
                not isinstance(entry["effort"], str) or not entry["effort"] or _control(entry["effort"])):
            return bad % "effort"
        if not isinstance(entry.get("folder"), str) or not os.path.isabs(entry["folder"]):
            return bad % "folder"
        if not isinstance(entry.get("session"), str) or not entry["session"]:
            return bad % "session"
        return None

    # -- the project folders the board names
    def follow_folders(self, value):
        """The folder the board names for each of its lanes (folders, a map of
        lane to folder, in its answer to a poll; None for an answer with none,
        as an older board's). Called with every answer, before want. With a map:
        an agent running for a lane whose folder differs from the one named, or
        whose lane is not named (its folder is in question), is ended on a
        thread of its own as the operator's own end ends it (the record keeps it
        running with its open turns, workers and requests) and, with a folder
        named, brought back there on the same conversation (_back_in), or, with
        none named, held until a later answer names one. An agent held for a
        folder that was gone when the operator started is brought back in the
        folder named, or, when none is, as a reload brings one back, which
        records it failed. With no map nothing running changes, and an agent
        held at start is let go as before. Returns the threads, which a test can
        join."""
        threads = []
        if self._closing.is_set():
            return threads
        named = None
        if isinstance(value, dict):
            named = {lane: folder for lane, folder in value.items()
                     if isinstance(lane, str) and LANE.fullmatch(lane) and isinstance(folder, str)
                     and os.path.isabs(folder)}
        with self._lock:
            held = list(self._held.items())
        for lane, hold in held:
            folder = named.get(lane) if named is not None else None
            if folder is None and hold["why"] == "question":
                continue        # until a later answer names its folder
            with self._lock:
                if self._held.get(lane) is not hold or lane in self._starting:
                    continue
                del self._held[lane]
                self._starting.add(lane)
            thread = threading.Thread(target=self._let_go, args=(lane, hold["entry"], folder), daemon=True)
            thread.start()
            threads.append(thread)
        if named is None:
            return threads
        with self._lock:
            mine = list(self._running.items())
        for lane, orch in mine:
            if orch.stopping.is_set() or orch.failed is not None:
                continue
            folder = named.get(lane)
            if folder is not None and os.path.realpath(folder) == orch.folder:
                continue
            with self._lock:
                if self._running.get(lane) is not orch or lane in self._starting:
                    continue
                self._starting.add(lane)
            thread = threading.Thread(target=self._leave_folder, args=(lane, orch, folder), daemon=True)
            thread.start()
            threads.append(thread)
        return threads

    def _let_go(self, lane, entry, folder):
        """An agent held for its folder: brought back in the folder the board
        names, or, when it names none, as a reload brings one back."""
        try:
            if folder is None:
                self._reload_one(entry)
            else:
                self._back_in(lane, entry, folder)
        except Exception as problem:
            self.note("could not bring an agent back (lane %s): unexpected %s" % (lane, type(problem).__name__))
        finally:
            with self._lock:
                self._starting.discard(lane)

    def _leave_folder(self, lane, orch, folder):
        """The running agent orch works from a folder the board no longer names for
        its lane (folder, or None for none): ended, as close_all ends it, then
        brought back in the folder named, held for one to be named, or, with
        nothing open, recorded off, so its next card starts it where the lane is."""
        try:
            with self._lock:
                if self._running.get(lane) is orch:
                    del self._running[lane]
            orch.end()
            self.note("ended an agent (%s, lane %s) whose project's folder %s"
                      % (orch.agent, lane, "was renamed" if folder is not None else "is in question"))
            entry = self.record.get(lane)
            if entry is None or entry.get("state") != "running":
                return
            if not (entry.get("working") or entry.get("asking") or entry.get("workers") or _doc_owed(entry)):
                self._moved_record(lane, entry, folder)
                self.record.update(lane, state="off", reason=None)
            elif folder is None:
                with self._lock:
                    self._held[lane] = {"entry": entry, "why": "question"}
            else:
                self._back_in(lane, entry, folder)
        except Exception as problem:
            self.note("could not follow a project's folder (lane %s): unexpected %s" % (lane, type(problem).__name__))
        finally:
            with self._lock:
                self._starting.discard(lane)

    def _moved_record(self, lane, entry, folder):
        """The record names the folder the board named, and the folder the
        conversation was last told of, for the line its next message carries."""
        if folder is None:
            return
        was = entry.get("moved_from") if isinstance(entry.get("moved_from"), str) and entry["moved_from"] else None
        was = was or (entry.get("folder") if isinstance(entry.get("folder"), str) else None)
        if was is not None and os.path.realpath(was) == os.path.realpath(folder):
            was = None
        self.record.update(lane, folder=folder, moved_from=was)

    def _back_in(self, lane, entry, folder):
        """The agent of entry, ended with turns, workers or requests open, brought
        back on its conversation in folder, as a reload brings one back: its cut
        card is handed again and its workers named as stopped, with the line for
        the move. Left for the next reload when the Node is not ready."""
        self._moved_record(lane, entry, folder)
        if not self._ready():
            return
        self._reload_one(self.record.get(lane))

    # -- the agent model setting
    def follow(self, value, harness="", effort=""):
        """The agent model setting from the board's sealed answer to a poll: the
        model, a value of agent_names.MODELS, the harness, claude or codex, and the
        effort, a level of agent_names.EFFORTS, anything else being Default ("");
        an answer with no harness or effort (an older board's) leaves them Default.
        Kept as one text (agent_names.setting_text) for the starts and the agents
        (see the top of this file); when it changed, each agent with no turn open
        has its listen call cut, so it takes the setting before its next card
        (Orchestrator.nudge)."""
        setting = agent_names.setting_text(value, harness, effort)
        with self._lock:
            changed, self.setting = setting != self.setting, setting
            mine = list(self._running.values())
        if changed:
            self.note("the agent model setting is %s" % (setting or "Default"))
            for one in mine:
                one.nudge()

    # -- the auto-handoff threshold
    def follow_handoff(self, value):
        """The auto-handoff threshold from the board's sealed answer to a poll,
        in percent (agent_names.handoff_percent: a value outside its range
        is the default). Kept for the agents (see the top of this file); when it
        changed, each running agent's conversation is judged by it at once on
        its last usage report (Orchestrator.rejudge), and so is each one being
        started or brought back (_loading; never a _Helper, which judges no
        usage), whose reports before the first threshold came were judged by
        none; the safe moment of one it makes due is looked for at the top of
        its next listen call."""
        percent = agent_names.handoff_percent(value)
        with self._lock:
            changed, self.handoff_percent = percent != self.handoff_percent, percent
            mine = list(self._running.values()) + [one for one in self._loading.values()
                                                   if not isinstance(one, _Helper)]
        if changed:
            self.note("the auto-handoff threshold is %d%% of a conversation's context window" % percent)
            for one in mine:
                one.rejudge()

    # -- the co-author switch
    def follow_coauthor(self, value):
        """The co-author switch from the board's sealed answer to a poll (1 or 0; anything but 0 is on): kept for
        the agents started from now on (_launch) and put in the hooks folder at once for the running ones
        (coauthor.py)."""
        on = value not in (0, "0", False)
        with self._lock:
            changed, self.coauthor = on != self.coauthor, on
        if changed:
            self.note("the co-author line is %s" % ("on" if on else "off"))
        coauthor.set_switch(self.folder, on)

    def holds(self, mine):
        """Whether mine is the running agent of its lane (_reload_one keeps it there once it listens)."""
        with self._lock:
            return self._running.get(mine.lane) is mine

    def hand_off(self, mine):
        """The safe moment of a step of mine's handoff (Orchestrator._moment,
        _handoff_step), on mine's listen thread: nothing of it runs, it takes
        no card and no listen call is open. True once the conversation ended
        for the handoff; False leaves it going on, and mine takes cards again
        at once. Nothing goes ahead unless HANDOFF_GOES_AHEAD. A due
        conversation writes its handoff doc first (Orchestrator.write_handoff);
        with the doc kept, the conversation is ended as start_fresh ends one,
        the record saying fresh due with the doc's path, and the new
        conversation is started from the doc at once (_wake_lane), or by the
        poll when it cannot be (carry_handoffs), or by the lane's next card or
        reminder, whichever comes first (E6). A
        conversation whose doc was kept earlier (written), or one picked up
        again after its new conversation could not start (fresh due), is
        ended for that doc now, read again from its file (_doc_ended).
        While this runs the lane is not quiet (_handing, nothing_running):
        from the doc's end until the new conversation's start marks it
        starting (_wake_lane), nothing of the agent runs and the record
        counts no turn, so a newer operator that read a quiet word written
        then would replace this one and lose the new conversation's first
        message."""
        if not HANDOFF_GOES_AHEAD or self._closing.is_set():
            return False
        with self._lock:
            if self._running.get(mine.lane) is not mine or mine.stopping.is_set():
                return False
            self._handing.add(mine.lane)
        try:
            return self._hand_off(mine)
        finally:
            with self._lock:
                self._handing.discard(mine.lane)

    def _hand_off(self, mine):
        step = mine._handoff_step()
        if step == "due":
            written = mine.write_handoff()
            if written is None:
                return False
            path, text = written
        elif step in ("written", "fresh due"):
            marks = mine.handoff_marks() or {}
            path = marks.get("doc")
            text, why = self._doc_text(mine.lane, path, step == "fresh due")
            if text is None:
                self._doc_lost(mine.lane, why)
                mine._retry_doc()
                return False
        else:
            return False
        return self._doc_ended(mine, path, text, wake=True)

    def _doc_ended(self, mine, path, text, wake=False):
        """End mine's conversation for its kept handoff doc (path, text), as
        start_fresh ends one, with the record's handoff saying fresh due in the
        same write as the mark. False, the record's handoff left as it was,
        when something of the agent still ran after END_WAIT seconds: the
        conversation goes on, and the step is looked at again in END_AGAIN
        seconds (Orchestrator._look_later). wake (a handoff's own end, hand_off):
        something of the agent that runs when the doc was kept (a turn's last
        seconds, a model cycle that closes at once) is waited for, looked at
        END_STEP seconds apart on mine's listen thread, with no listen call
        open, so no card is handed to the conversation meanwhile; then the new
        conversation is started at once, with no card (_wake_lane)."""
        marks = mine.handoff_marks() or {}
        tries = marks["tries"] if _whole(marks.get("tries")) else 0
        notes = _notes(marks)
        fresh = {"stage": "fresh due", "since": int(now()), "doc": path, "tries": tries,
                 **({"notes": notes} if notes else {})}
        went = self.start_fresh(mine.lane, text, path, handoff=fresh)
        if not went and wake:
            ends = time.monotonic() + END_WAIT
            while not went and not self._closing.is_set() and time.monotonic() < ends \
                    and not mine.stopping.wait(END_STEP):
                went = self.start_fresh(mine.lane, text, path, handoff=fresh)
        if not went:
            self.note("the conversation of lane %s did not end for its handoff doc: something of its agent ran first; "
                      "it ends at its next safe moment" % mine.lane)
            if wake and not mine.stopping.is_set():
                mine._look_later(seconds=END_AGAIN)     # looked at again within seconds, whatever ran
        elif wake:
            self._wake_lane(mine, notes)
        return went

    def _wake_lane(self, mine, notes):
        """The conversation of mine's lane ended for its handoff doc (_doc_ended):
        the new conversation starts now, with a first message that has no card
        (Orchestrator._wake_up): it lists the notes the workers stopped for the
        handoff left (each one's file is there), so their work carries on at
        once and does not wait for the lane's next card, or, with none, says it
        has no card and that what the doc says to start, with the person's go,
        is started now (cards.woken_text). A card that arrives while this start
        runs finds the lane starting and is handed to the conversation once it
        listens. Nothing starts here, and the poll starts it as soon as it can
        (carry_handoffs), when a start is under way already (a card's that came
        first), the operator is ending, the board does not trust the folder, a
        start failed there and nothing newer came (held off), the Node is not
        ready, or the Claude plan's five-hour or weekly window is at
        HANDOFF_LIMIT_MARK or above (start nothing new at 98). The notes are
        kept here only for this start's own (_wake_start), so none is left
        over for a later one."""
        why, _ = self._wake(mine.lane, mine.folder, mine.project, _note_list(notes), mine._limit_near())
        if why:
            self.note("did not start the new conversation of lane %s right after its handoff: %s; it is started as "
                      "soon as it can be" % (mine.lane, why))

    def _wake(self, lane, folder, project, left, near, carry=False):
        """The start of a handoff's new conversation with no card, for the lane (_wake_lane, carry_handoffs): the lane
        marked starting and the notes kept (left: (name, card, path) of each, none for a handoff that stopped no
        worker) for that start alone, then the start on a thread of its own (_wake_start; _carry_start for carry,
        which a held-off lane does not stop, since its tries have a schedule of their own, and which waits for a
        handoff step that runs). (None, its thread) once it goes; ("", None) when nothing starts and nothing is said
        (a start under way starts the new conversation from the doc, the operator ends, a conversation of the lane
        runs); else (why not, in words, None)."""
        why = None
        with self._lock:
            one = self._running.get(lane)
            if self._closing.is_set() or lane in self._starting or lane in self._loading \
                    or lane in self._elsewhere or (one is not None and getattr(one, "failed", None) is None) \
                    or (carry and lane in self._handing):
                return "", None
            if lane in self._untrusted:
                why = "the board does not trust the project's folder"
            elif lane in self._held_off and not carry:
                why = "a start failed for the lane and no newer card came"
            elif near is not None:
                why = "the Claude plan's %s limit is at %d%%, at or above %d%%" % (
                    LIMIT_NAMES.get(near[0], near[0]), near[1], HANDOFF_LIMIT_MARK)
            else:
                self._starting.add(lane)
                self._wake_notes[lane] = left
        if why is None and not self._ready():
            with self._lock:
                self._starting.discard(lane)
                self._wake_notes.pop(lane, None)
            why = "the Node the agents run on is not ready"
        if why is not None:
            return why, None
        thread = threading.Thread(target=self._carry_start if carry else self._wake_start,
                                  args=(lane, folder, project), daemon=True)
        thread.start()
        self._wake_threads = [t for t in self._wake_threads if t.is_alive()] + [thread]
        return None, thread

    def _wake_start(self, lane, folder, project):
        """The start of _wake_lane, for a lane marked starting there: the new
        conversation from the kept doc, as a card's start makes it (_bring_up),
        with the notes in its first message. A start that fails is only logged:
        a new conversation that no card started is never replaced by the
        previous one (_start_from), and the poll starts it again
        (carry_handoffs)."""
        try:
            try:
                self._bring_up(lane, folder, project)
            except Refusal as refused:
                if not self._closing.is_set():
                    self.note("did not start the new conversation of lane %s right after its handoff: %s; it is "
                              "tried again" % (lane, " ".join(str(self._on_server(refused)).split())))
        except Exception as problem:
            self.note("starting the new conversation of lane %s after its handoff broke: unexpected %s"
                      % (lane, type(problem).__name__))
        finally:
            with self._lock:
                self._starting.discard(lane)
                self._wake_notes.pop(lane, None)
            self.tidy()

    # -- a handoff that no conversation carries on: started from the poll
    def carry_handoffs(self, folders=None):
        """On each answer to the operator's poll, right after want (agent_operator.poll_loop): a lane whose record holds
        a handoff that waits for a conversation that is not there is started, so no handoff waits for the person's next
        message. The lanes: a doc kept and not answered yet (written, fresh due, or a mark of a new conversation) with
        no conversation running, starting or loading (or only one that failed), as after an idle end, an operator's
        restart or quit, a crash, a start that failed or a first turn that failed; and a doc still to be written
        (due, winding or writing) whose stopped workers' notes wait, for an agent that is not running, as after
        an idle end or a crash while the doc was written. A kept doc starts the new conversation as a handoff's own
        end does, with no card (_wake: the notes in its first message, or the words for none), a doc to be written brings
        the old conversation back to write it with no card (_reload_one). Nothing starts for a lane that a handoff
        step runs for, or the board does not trust the folder of, while the Node is not ready or the operator ends, nor
        at HANDOFF_LIMIT_MARK of the Claude plan (silently: it is started once the usage is under the mark), and
        a lane a card is starting (want) is left to that start (_starting, under the lock). A start that failed is tried
        again after CARRY_GAPS seconds (the last over and over), kept here, never in the record; after CARRY_TOLD tries
        in a row the board's pop-up says why, once for the handoff (_carry_failed). A try is a failed one when the
        start was refused, or when the handoff's tries went up since the lane was last seen running (a first turn that
        failed counts one, fresh_failed). folders: the board's folder of each of its lanes, in an answer that names
        them (follow_folders): a lane it does not name is left alone, since follow_folders ends an agent started there
        at the next poll, and the start would be made again and again. Returns the threads, which a test can join."""
        threads = []
        if self._closing.is_set() or not HANDOFF_GOES_AHEAD or not self._ready():
            return threads
        seen = set()
        for entry in self.record.all():
            lane = entry.get("lane")
            if isinstance(folders, dict) and lane not in folders:
                continue
            try:
                kind = self._stuck(entry)
                if kind is None:
                    continue
                seen.add(lane)
                thread = self._carry_one(entry, kind)
            except Exception as problem:
                self.note("looking at the handoff of lane %s broke: unexpected %s" % (lane, type(problem).__name__))
                continue
            if thread is not None:
                threads.append(thread)
        with self._lock:
            for lane in [lane for lane in self._carried if lane not in seen]:
                del self._carried[lane]     # answered, or not a handoff any more: what failed is forgotten
        return threads

    def _carry_one(self, entry, kind):
        """carry_handoffs for one stuck lane (kind: _stuck): the thread of the start it made, or None."""
        lane = entry["lane"]
        marks = entry["handoff"] if isinstance(entry.get("handoff"), dict) else {}
        tries = marks["tries"] if _whole(marks.get("tries")) else 0
        with self._lock:
            held = self._carried.setdefault(lane, {"fails": 0, "at": 0, "base": tries, "told": False})
            if self._busy(lane):
                held["base"] = tries        # a conversation of the lane runs: what failed before is another try
                return None
            late = tries > held["base"]
        if late:
            self._carry_failed(lane, entry, None)       # the lane's agent failed in its first turn, or in the doc's
        if self._clock() < held["at"]:
            return None
        held["base"] = tries
        if kind == "doc":
            with self._lock:
                if self._busy(lane):
                    return None
                self._starting.add(lane)
            thread = threading.Thread(target=self._carry_doc, args=(entry,), daemon=True)
            thread.start()
            return thread
        text, why = self._carry_text(entry)
        if text is None:
            self._drop_fresh(lane, why)     # the doc is gone: due again, with its notes, for the next look
            return None
        near = limit_near(self, entry.get("agent"), model_class({"value": entry.get("model_id"),
                                                                 "name": entry.get("model")}))
        return self._wake(lane, entry["folder"], lane, _note_list(_notes(marks)), near, carry=True)[1]

    def _busy(self, lane):
        """Whether a conversation of the lane runs, is starting or loading, is held for a switch doc, waits for the
        board to name its folder, or a handoff step of it runs (a conversation that failed is none). Called with the
        lock held."""
        one = self._running.get(lane)
        return (self._closing.is_set() or lane in self._starting or lane in self._loading or lane in self._elsewhere
                or lane in self._held or lane in self._handing
                or (one is not None and getattr(one, "failed", None) is None))

    def _stuck(self, entry):
        """What a record entry's handoff waits for with no conversation to carry it on (carry_handoffs): "start", the
        new conversation of a kept doc not answered yet; "doc", a doc still to be written while stopped workers' notes
        wait (the old conversation is brought back to write it); else None. A switch's doc the setting has gone back
        on, a record that cannot be brought back, and a lane the person stopped, are left to the lane's next card."""
        marks = entry.get("handoff") if isinstance(entry.get("handoff"), dict) else {}
        if self._unusable(entry) is not None or entry.get("state") == "stopped":     # stopped: the person's own word
            return None
        if marks.get("stage") == "written" and _switch_unwanted(self, marks):
            return None
        if marks.get("stage") in ("written", "fresh due") or _marks(entry) is not None:
            return "start"
        if _doc_owed(entry) and _note_list(_notes(marks)):
            return "doc"
        return None

    def _carry_text(self, entry):
        """(the text of the doc a stuck handoff's new conversation starts from, None), or (None, why): the doc as
        the mark or the record names it, read as a handoff turn's doc is checked (_doc_text)."""
        lane = entry["lane"]
        if _marks(entry) is not None:
            return self._fresh_text(lane, _marks(entry))
        return self._doc_text(lane, entry["handoff"].get("doc"))

    def _carry_start(self, lane, folder, project):
        """The start of carry_handoffs for a kept doc, for a lane marked starting there: as _wake_start's, and a
        refusal counts as a failed try (_carry_failed)."""
        failed = None
        try:
            try:
                self._bring_up(lane, folder, project)
            except Refusal as refused:
                if not self._closing.is_set():
                    failed = self._on_server(refused)
                    self.note("did not start the new conversation of lane %s from its kept handoff doc: %s; it is "
                              "tried again" % (lane, " ".join(str(failed).split())))
        except Exception as problem:
            self.note("starting the new conversation of lane %s from its kept handoff doc broke: unexpected %s"
                      % (lane, type(problem).__name__))
            failed = Refusal("unexpected %s" % type(problem).__name__)
        finally:
            with self._lock:
                self._starting.discard(lane)
                self._wake_notes.pop(lane, None)
            if failed is not None:
                self._carry_failed(lane, self.record.get(lane) or {}, failed)
            self.tidy()

    def _carry_doc(self, entry):
        """The start of carry_handoffs for a doc still to be written, for a lane marked starting there: the old
        conversation brought back with no card (_reload_one), which writes the doc at once; a refusal counts as a
        failed try (_carry_failed)."""
        lane = entry["lane"]
        self.note("brought back the conversation of lane %s to write its handoff doc, which the stopped workers' notes "
                  "wait for" % lane)
        refused = self._reload_one(entry)       # lets go of the lane's starting mark itself
        if refused is not None and not self._closing.is_set():
            self._carry_failed(lane, self.record.get(lane) or entry, refused)

    def _carry_failed(self, lane, entry, refused):
        """A try of carry_handoffs failed (refused: its Refusal, else the lane's agent failed, which the record's
        reason says): the next one waits CARRY_GAPS seconds, by the failures so far. At CARRY_TOLD failures in a row, once
        for the handoff, the board's pop-up for a start that keeps failing says why (_tell_crash, not restartable) on
        the card of the first stopped worker, else the card the conversation got last, by the refusal's kind
        (CRASH_WHY), "other" when no start was refused; never for what the plan's mark holds back, which is no failure."""
        marks = entry.get("handoff") if isinstance(entry.get("handoff"), dict) else {}
        with self._lock:
            held = self._carried.get(lane)
            if held is None:
                return
            held["fails"] += 1
            held["at"] = self._clock() + CARRY_GAPS[min(held["fails"], len(CARRY_GAPS)) - 1]
            held["base"] = marks["tries"] if _whole(marks.get("tries")) else held["base"]
            tell = held["fails"] >= CARRY_TOLD and not held["told"]
            if tell:
                held["told"] = True
            fails = held["fails"]
        reason = str(refused) if refused is not None else str(entry.get("reason") or "its first turn failed")
        self.note("the handoff of lane %s is stuck: %s (failed tries in a row: %d); it is tried again in %d minutes"
                  % (lane, _short(reason), fails, CARRY_GAPS[min(fails, len(CARRY_GAPS)) - 1] // 60))
        notes = _notes(marks)
        cards_ = [c for c in entry.get("cards") or [] if isinstance(c, str)]
        card = notes[0]["card"] if notes and isinstance(notes[0].get("card"), str) else (cards_[-1] if cards_ else None)
        if not tell or card is None:
            return
        why = CRASH_WHY.get(getattr(refused, "kind", None), "program") if refused is not None else "other"
        info = {"reason": reason, "lines": ""}
        thread = threading.Thread(target=self._tell_crash, args=(lane, card, False, why, entry.get("agent"), info),
                                  daemon=True)
        thread.start()
        self._wake_threads = [t for t in self._wake_threads if t.is_alive()] + [thread]

    def _doc_text(self, lane, path, kept=False):
        """(the text of the handoff doc at path, None), or (None, why): the
        file as the handoff turn's doc is checked (_handoff_doc). kept: the
        text start_fresh kept here for the lane is taken first."""
        if kept:
            with self._lock:
                text = self._fresh_texts.get(lane)
            if text:
                return text, None
        if not isinstance(path, str) or not os.path.isabs(path):
            return None, "the record names no file for its handoff doc"
        if not os.path.lexists(path):
            return None, "its handoff doc %s is gone" % os.path.basename(path)
        text, why = _handoff_doc(path)
        if text is None:
            return None, "its handoff doc %s can no longer be used (%s)" % (os.path.basename(path), why)
        self.list_doc(lane, path)       # a doc kept before a restart cut its listing off
        return text, None

    def list_doc(self, lane, path, project=None):
        """The kept handoff doc at path listed in handover.md in the lane's
        handoffs folder (list_doc), once. A doc outside that folder, as one an
        earlier operator wrote into a project's internal folder, is listed
        nowhere and nothing is written beside it. A line in the log when the
        list cannot be written; the doc is kept all the same. project names
        the project for a handover.md that has to be made again, for a lane
        that runs no agent of ours (a separate agent's doc); else the running
        agent's."""
        own = os.path.realpath(os.path.join(str(self.folder), HANDOFFS, lane))
        if not isinstance(path, str) or os.path.dirname(path) != own:
            return
        with self._lock:
            one = self._running.get(lane)
        why = list_doc(path, (one.project if one is not None else None) or project or lane, now())
        if why is not None:
            self.note("the handoff doc %s of lane %s is kept, but it was not added to %s: %s"
                      % (os.path.basename(path), lane, HANDOFF_MOC, why))

    def _doc_lost(self, lane, why):
        """The kept handoff doc of the lane's conversation can no longer be
        read: the handoff goes back to due, its tries kept, and the mark of a
        new conversation is cleared, so a new doc is written at the
        conversation's next safe moment."""
        self._drop_fresh(lane, why)

    def wanted(self, setting=None):
        """(agent, pick) for the agent model setting (setting, else the one the
        board sent last): pick is the agent_names.MODELS entry it names, or None
        for Default; agent is the harness the setting picks when the person said
        yes to it at setup (agents.wanted_names), and then pick is None for a
        model of the other harness; else the agent the pick runs on, or for
        Default the first the person said yes to at setup (Claude Code when
        both), or None when the table holds neither. A pick of an agent the
        person did not say yes to, one the table does not hold, or one its
        pinned version does not know (agent_names.picked), is Default."""
        model, harness, _ = agent_names.setting_parts(self.setting if setting is None else setting)
        pick = agent_names.picked(model)
        names = agents.wanted_names(self.table, self.folder)
        if harness in names:
            return harness, (pick if pick is not None and pick[1] == harness else None)
        if pick is not None and pick[1] in names:
            return pick[1], pick
        return (names[0] if names else None), None

    def harness_of(self, setting=None):
        """The agent a harness the setting picks names, when the person said yes
        to it at setup (agents.wanted_names), else None: Default, whose agent is
        the one agents.choose finds that can start, or a model's."""
        _, harness, _ = agent_names.setting_parts(self.setting if setting is None else setting)
        return harness if harness in agents.wanted_names(self.table, self.folder) else None

    def pick_for(self, agent, setting=None):
        """The MODELS entry the setting picks for an agent of this kind, or None."""
        found, pick = self.wanted(setting)
        return pick if pick is not None and found == agent else None

    def _moved_on(self, entry):
        """Whether the setting changed since the record's conversation was set up
        and asks for another agent than the one it runs on: that conversation is
        not picked up, and a new one starts on the agent asked for."""
        if self.setting is None or self.agent:
            return False
        follows = entry["follows"] if isinstance(entry.get("follows"), str) else ""
        if follows == self.setting:
            return False
        agent, _ = self.wanted()
        return agent is not None and agent != entry.get("agent")

    def moved_off(self, mine, agent):
        """mine runs another agent than the setting asks for (agent), or a
        session that cannot be switched to the model it asks for in place (agent
        is then that model's name, Orchestrator._unlisted), and nothing of it
        runs (Orchestrator._nothing_running): its session is closed when the
        agent offers that, its program ended and the record says off, as going
        off does, so the lane's next card or reminder starts the agent asked for
        in a new conversation, or picks this conversation up opened naming the
        model (_bring_up, _moved_on). Nothing is posted. False, with the agent
        taking cards again, when it is no longer this operator's agent on its
        lane."""
        with self._lock:
            if self._running.get(mine.lane) is not mine or mine.stopping.is_set():
                mine.stay_on()
                return False
        mine.close_session()
        mine.end("off")
        with self._lock:
            if self._running.get(mine.lane) is mine:
                del self._running[mine.lane]
        self.note("ended an agent (%s, lane %s), as the agent model setting asks for %s; the next card starts it"
                  % (mine.agent, mine.lane, agent))
        return True

    def switch_off(self, mine, agent):
        """mine runs another agent than the setting asks for (agent), and nothing
        of it runs (Orchestrator._follow, on mine's listen thread, no listen
        call open): the project moves to the other agent, which starts from a
        handoff doc this conversation writes first, so it takes up where the
        work stands. True once mine ended, as moved_off's; False, with mine
        taking cards again, when it did not (the quiet watch or a safe moment
        holds it, it is no longer this operator's agent on its lane, or the
        doc turn could not go on), so its next listen call tries again.

        With no doc to write it is moved_off's switch, as before: while no
        handoff goes ahead (HANDOFF_GOES_AHEAD), for a conversation that never
        got its first card (nothing to hand on), for one started from a doc
        that has not answered its first card (its mark already carries that
        doc to the other agent, _start_from), and for one that could not write
        the doc for this setting already (the record's no_doc_for). A doc
        already kept ends the conversation for it, as hand_off ends one
        (_doc_ended). Otherwise the conversation writes the switch doc
        (Orchestrator.write_switch_doc) and ends for it, the record saying fresh
        due, so the poll starts the other agent from it with no card
        (carry_handoffs), or the lane's next card does if it comes first. When it
        cannot write it, for any reason but its own plan's usage-limit error,
        the record names the setting (no_doc_for) and the switch is moved_off's:
        the other agent starts at the lane's next card with no doc, so a switch
        never waits on a doc. A conversation whose own plan has run out ends as
        a separate agent's doc is written for it (_elsewhere_doc)."""
        if not mine._settling.acquire(blocking=False):
            mine.stay_on()
            return False
        ended = False
        try:
            if not self._registered(mine):
                mine.stay_on()
                return False
            setting = self.setting
            own = mine._own()
            if not HANDOFF_GOES_AHEAD or own.get("introduced") is False or mine._pending is not None \
                    or (self.record.get(mine.lane) or {}).get("no_doc_for") == setting:
                ended = self.moved_off(mine, agent)
                return ended
            marks = mine.handoff_marks() or {}
            stage = marks.get("stage")
            if stage in ("written", "fresh due"):
                path = marks.get("doc")
                text, why = self._doc_text(mine.lane, path, stage == "fresh due")
                if text is not None:
                    ended = self._doc_ended(mine, path, text)
                    return ended
                self._doc_lost(mine.lane, why)      # the handoff is due again: a new doc is written below
            outcome = mine.write_switch_doc(agent)
            if outcome is None:
                return False        # the operator ended meanwhile, or the agent's program did
            if outcome[0] == "kept":
                kept = mine.handoff_marks()
                if _switch_unwanted(self, kept):
                    mine._unswitch(kept)    # the setting went back while the doc was written: it is not used
                    return False
                ended = self._doc_ended(mine, outcome[1], outcome[2])
                return ended
            if outcome[0] == "out":
                # its own plan's usage limit, the one definite sign that the plan has run out: a separate agent
                # on the other agent writes the doc from this conversation, read back, in its place
                ended = self._elsewhere_doc(mine, agent, outcome[1])
                return ended
            why = outcome[1]
            self.record.update(mine.lane, no_doc_for=setting, no_doc_why=_short(why))
            self.note("the agent of lane %s could not write its handoff doc for the switch (%s), so the other agent "
                      "starts with no doc at the lane's next card" % (mine.lane, why))
            ended = self.moved_off(mine, agent)
            return ended
        finally:
            if not ended:
                mine.stay_on()
            mine._settling.release()

    def _elsewhere_doc(self, mine, agent, words):
        """mine's switch doc turn ended in its own plan's usage-limit error (acp.plan_used_up; words is what the
        agent said, Orchestrator.write_switch_doc's "out"), so it cannot write the doc: a separate agent of the
        other kind (agent, the one the setting asks for) writes it in its place from mine's conversation, which
        mine's own program reads back. On mine's listen thread, from switch_off, with mine's settling lock held.
        The lane is held first (_elsewhere: want starts nothing there, nothing_running says the operator is not
        quiet, start_fresh and stop refuse it), mine ended as moved_off ends one (its program must be gone before
        it is started again, since Codex keeps a lock on its saved conversation), and the record's marks name the
        file the conversation is read back into (read_back) and who writes the doc (by); the stage stays writing.
        A helper of mine's kind reads the conversation back and one of the other kind writes the doc (_Helper),
        each held in _loading while it runs, so close_all, end_leftovers, tidy and nothing_running see it. What
        follows, with the file removed in each case:

          - kept: the record says fresh due with the doc and the mark for the next start, which starts the
            other agent from the doc at the lane's next card (_start_from); this is written even when the
            operator is ending, so the doc is never lost;
          - both plans used up (the other agent's own usage-limit error too): the handoff goes back as it was, the
            conversation stays as it is, the lane is held off until a message newer than now (as a start that
            failed is), and the card that waits is answered once with BOTH_PLANS_OUT (_answer_refusal);
          - anything else (the conversation could not be read back, the separate agent failed, for a reason of
            its own): the handoff goes back as it was and the record names the setting (no_doc_for), so the other
            agent starts at the next card with no doc, as for any doc that cannot be written;
          - the operator ending: nothing is written or posted; the record keeps writing, with by, and the
            conversation is picked up again later (_writing_lost, _switch_back), which switches again.

        True once mine ended; False, with mine going on taking cards, when it is no longer this operator's
        running agent."""
        lane = mine.lane
        with self._lock:
            if self._running.get(lane) is not mine or mine.stopping.is_set() or self._closing.is_set():
                mine.stay_on()
                return False
            self._elsewhere.add(lane)
        try:
            self._elsewhere_step(mine, agent, words)
        finally:
            with self._lock:
                self._elsewhere.discard(lane)
                self._loading.pop(lane, None)
        return True

    def _elsewhere_step(self, mine, agent, words):
        """_elsewhere_doc's work, the lane being held: end mine, mark the record, run the two helpers and act on
        the outcome."""
        lane, setting = mine.lane, self.setting
        marks = mine.handoff_marks() or {}
        before = marks["before"] if isinstance(marks.get("before"), dict) else None
        partial = marks.get("doc") if _filled(marks.get("doc")) else None
        entry = self.record.get(lane) or {}
        handoffs, _, why = mine._handoff_places()
        transcript = _read_back_path(handoffs, entry.get("name"), now()) if why is None else None
        if transcript is not None:
            self.record.update(lane, handoff={**marks, "by": agent, "read_back": transcript})
        mine.close_session()
        mine.end("off")
        with self._lock:
            if self._running.get(lane) is mine:
                del self._running[lane]
        old, new = self.table.get(mine.agent) or {}, self.table.get(agent) or {}
        old_label, new_label = old.get("label") or mine.agent, new.get("label") or agent
        old_plan, new_plan = old.get("plan") or old_label, new.get("plan") or new_label
        self.note("the agent of lane %s could not write its handoff doc for the switch to %s: its %s plan's usage limit "
                  "is reached (%s); a separate %s agent writes it from the conversation, read back"
                  % (lane, new_label, old_plan, words, new_label))
        outcome = ("failed", why) if why is not None else self._elsewhere_run(mine, entry, agent, words, partial,
                                                                              transcript)
        kept = outcome is not None and outcome[0] == "kept"
        both = outcome is not None and outcome[0] == "out"
        with self._lock:
            ending = self._closing.is_set()
            if kept:
                self._mark_fresh(self.record.get(lane) or entry, outcome[2], outcome[1],
                                 {"stage": "fresh due", "since": int(now()), "doc": outcome[1], "tries": 1})
                self._held_off.pop(lane, None)
            elif outcome is not None and not ending:
                if both:
                    self.record.update(lane, handoff=before)
                    self._held_off[lane] = now()
                else:
                    self.record.update(lane, handoff=before, no_doc_for=setting, no_doc_why=_short(outcome[1]))
            self._elsewhere.discard(lane)
            self._loading.pop(lane, None)
        if kept:
            _owner_only(outcome[1])
            _owner_only(os.path.join(os.path.dirname(outcome[1]), LESSONS))
            self.list_doc(lane, outcome[1], mine.project)
            self.note("a separate %s agent wrote the handoff doc of lane %s (%s, %d bytes; %s) from the saved "
                      "conversation, since the %s plan's usage limit is reached; the next card starts %s from it"
                      % (new_label, lane, os.path.basename(outcome[1]), len(outcome[2].encode("utf-8")),
                         _words_note(os.path.dirname(outcome[1])), old_plan, new_label))
        elif outcome is None or ending:
            self.note("the operator ended while a separate agent wrote the switch doc of lane %s; the switch is "
                      "tried again when the conversation is next picked up" % lane)
        elif both:
            self.note("the %s and %s plans have both reached their usage limits (lane %s): the switch to %s waits for "
                      "a newer message, and the conversation is kept as it is" % (old_plan, new_plan, lane, new_label))
            self._answer_refusal(lane, Refusal(cards.both_plans_out(old_plan, new_plan, new_label), "limit"))
        else:
            self.note("the doc for the switch of lane %s was not written by a separate agent (%s), so the other agent "
                      "starts with no doc at the lane's next card" % (lane, outcome[1]))

    def _elsewhere_run(self, mine, entry, agent, words, partial, transcript):
        """The two helpers of a separate agent's doc (_elsewhere_doc), one after the other: mine's kind reads the
        conversation back into transcript, then agent's writes the doc from it. Returns the writer's outcome,
        ("failed", why) when the conversation could not be read back or a helper broke, or None when the operator
        ended before the doc was asked for. transcript is removed at the end, whatever happened."""
        lane = mine.lane
        try:
            reader = self._helper(mine, mine.agent)
            if reader is None:
                return None
            try:
                size, lines, why = reader.read_back(entry, transcript)
            except Exception as problem:
                size = lines = None
                why = "reading it broke (unexpected %s)" % type(problem).__name__
            if why is not None:
                return "failed", "the conversation could not be read back (%s)" % why
            writer = self._helper(mine, agent)
            if writer is None:
                return None
            try:
                return writer.write_doc(entry, transcript, size, lines, words, partial)
            except Exception as problem:
                return "failed", "the separate agent broke (unexpected %s)" % type(problem).__name__
        finally:
            _remove_read_back(self, lane, transcript)

    def _helper(self, mine, agent):
        """A _Helper of mine's lane for agent, held in _loading from the start (close_all, end_leftovers, tidy and
        nothing_running read that), or None when the operator is ending: its program is never started then."""
        if self._closing.is_set():
            return None
        helper = _Helper(self, mine.lane, agent, None, "", mine.folder, mine.project)
        with self._lock:
            if self._closing.is_set():
                return None         # close_all took its list of what to end before this was in it
            self._loading[mine.lane] = helper
        return helper

    def _registered(self, mine):
        """Whether mine is this operator's running agent on its lane and is not
        ending. A pick-up that has not registered its agent yet (_pick_up
        does a moment after the agent's listen thread has begun) is waited
        for, REGISTER_WAIT seconds at most."""
        ends = time.monotonic() + REGISTER_WAIT
        while True:
            with self._lock:
                running = self._running.get(mine.lane) is mine
                coming = self._loading.get(mine.lane) is mine
            if mine.stopping.is_set():
                return False
            if running:
                return True
            if not coming or time.monotonic() >= ends:
                return False
            mine.stopping.wait(0.02)

    # -- the agents the board wants started
    def want(self, wanted):
        """The board's wanted lanes, [{lane, folder, project, since, trusted}],
        from its sealed answer to a poll (see the top of this file): an agent is
        started, or its conversation picked up, on a thread of its own for each
        lane this operator is not running or starting, unless a start failed
        there, or its agent kept failing on a card (give_up), and nothing newer
        than what waited then has come. No agent is ever started in a folder the
        board does not trust (trusted is not true): nothing is posted for it,
        and the log says so once for what waits. Called with every answer, so a
        lane wanted again while its agent starts is left to that start. Returns
        the threads, which a test can join."""
        threads = []
        if self._closing.is_set():
            return threads
        if not self._ready():
            return threads      # the Node is not ready: the lanes wait, and nothing is posted
        for item in wanted[:WANTED_MAX] if isinstance(wanted, list) else ():
            if not isinstance(item, dict):
                continue
            lane, folder, project = item.get("lane"), item.get("folder"), item.get("project")
            since = item.get("since")
            if not isinstance(lane, str) or not LANE.fullmatch(lane) or not isinstance(folder, str) \
                    or not os.path.isabs(folder) or not isinstance(project, str):
                continue
            if not isinstance(since, (int, float)) or isinstance(since, bool):
                since = None
            trusted = item.get("trusted") is True
            with self._lock:
                told = not trusted and lane in self._untrusted and self._untrusted[lane] == since
                if trusted:
                    self._untrusted.pop(lane, None)
                else:
                    self._untrusted[lane] = since
                mine = self._running.get(lane)
                held = self._held_off.get(lane)
                start = trusted and not (lane in self._starting or lane in self._elsewhere
                                         or (mine is not None and mine.failed is None)) \
                    and (held is None or (since is not None and since > held))
                if start:
                    self._starting.add(lane)
            if not trusted and not told:
                self.note("did not start an agent (lane %s): the board does not trust the project's folder" % lane)
            if not start:
                continue
            thread = threading.Thread(target=self._autostart, args=(lane, folder, project, since), daemon=True)
            thread.start()
            threads.append(thread)
        return threads

    def _autostart(self, lane, folder, project, since):
        """One wanted lane: its agent brought up, or the card answered with why not."""
        try:
            try:
                self._bring_up(lane, folder, project)
                with self._lock:
                    self._held_off.pop(lane, None)
            except Refusal as refused:
                if self._closing.is_set():
                    return      # the operator ending cut the start short: nothing to tell the person
                refused = self._on_server(refused)
                self.note("did not start an agent (lane %s): %s" % (lane, " ".join(str(refused).split())))
                with self._lock:
                    self._held_off[lane] = since if since is not None else now()
                self._answer_refusal(lane, refused)
        except Exception as problem:
            self.note("starting an agent broke (lane %s): unexpected %s" % (lane, type(problem).__name__))
        finally:
            with self._lock:
                self._starting.discard(lane)
            self.tidy()

    def _bring_up(self, lane, folder, project):
        """Pick the lane's recorded conversation up again, or start a new one.
        Raises Refusal with the reason."""
        top = self.home if self.home is not None else folders.top()
        real, why = folders.named(folder, "", top)
        if real is None:
            raise Refusal(cards.START_FOLDER % (folder, why), "folder")
        project = "".join(c for c in project if c.isprintable())[:PROJECT_MAX] or lane
        entry = self.record.get(lane)
        if entry is not None and self._unusable(entry) is None and _marks(entry) is None \
                and _stage(entry) == "written" and _switch_unwanted(self, entry["handoff"]):
            # a doc written for a switch the setting has gone back on since: not used
            self.record.update(lane, handoff=_unswitched(entry["handoff"], entry.get("usage"), self))
            self.note(_unswitched_words(lane, entry["handoff"]))
            entry = self.record.get(lane)
        if entry is not None and self._unusable(entry) is None and _marks(entry) is None \
                and _stage(entry) == "written":
            self._end_written(entry)
            entry = self.record.get(lane)
        if entry is not None and self._unusable(entry) is None and _marks(entry) is not None:
            if self._start_from(entry, real, project, top):
                return
            entry = self.record.get(lane)
        if entry is not None and self._unusable(entry) is None and _marks(entry) is None and self._moved_on(entry) \
                and HANDOFF_GOES_AHEAD and entry.get("introduced") is not False \
                and entry.get("no_doc_for") != self.setting:
            # the setting asks for the other agent and this conversation is off: it is picked up on its own agent
            # first, to write the doc the other agent starts from, which its listen loop does before any card
            # (Orchestrator._follow, switch_off). When it cannot be, the other agent starts with no doc.
            try:
                if self._pick_up(entry, real, project, top):
                    return
                # its agent no longer knows the conversation, so there is nothing to write the doc from
                self.record.update(lane, no_doc_why="its agent no longer knows its conversation")
            except Refusal as refused:
                if self._closing.is_set():
                    raise
                self.note("could not pick the conversation of lane %s up to write its handoff doc for the switch (%s); "
                          "the other agent starts with no doc" % (lane, " ".join(str(refused).split())))
                self.record.update(lane, no_doc_why="its conversation could not be picked up again: %s"
                                   % _short(refused))
            entry = self.record.get(lane)
        if entry is not None and self._unusable(entry) is None and not self._moved_on(entry):
            if entry.get("no_doc_for") is not None or entry.get("no_doc_why") is not None:
                # the conversation goes on, so the switch it could not write a doc for is over: a later switch to
                # that setting has it write the doc again
                self.record.update(lane, no_doc_for=None, no_doc_why=None)
            if self._pick_up(entry, real, project, top):
                return
        self._start(lane, self.agent or "", (self.model or "").strip(), real, project)

    # -- a new conversation from the previous one's handoff
    def start_fresh(self, lane, text, doc_path=None, handoff=None):
        """The operator's own step, which no route, button or command calls:
        the lane's next card or reminder starts a new conversation whose first
        message is what the agent is, PREVIOUS_LINE, text, then the card (see
        the top of this file). When the lane's agent runs, it is ended as
        moved_off ends one, and only when nothing of it runs
        (Orchestrator._nothing_running): otherwise nothing changes and the
        answer is False. When the lane's agent is off, only the mark is
        written. The mark (the record's fresh: doc_path, the file the text was
        kept in or None, and when) is written before the end, and the text is
        kept here; handoff, when given, is the record's handoff written in the
        same update (hand_off's fresh due). False, with nothing changed, for an
        empty text, a doc_path that is not absolute, a lane this operator has no
        usable record of, one starting now, or an operator that is ending."""
        if not isinstance(text, str) or not text.strip() or self._closing.is_set():
            return False
        if doc_path is not None and (not isinstance(doc_path, str) or not os.path.isabs(doc_path)):
            return False
        entry = self.record.get(lane)
        if entry is None or self._unusable(entry) is not None:
            return False
        with self._lock:
            if lane in self._starting or lane in self._loading or lane in self._elsewhere:
                return False
            mine = self._running.get(lane)
            if mine is None or mine.failed is not None or mine.stopping.is_set():
                self._mark_fresh(entry, text, doc_path, handoff)
                mine = None
        if mine is None:
            self.note("the next card of lane %s starts a new conversation from the previous one's handoff" % lane)
            return True
        if not mine._nothing_running():
            return False
        with self._lock:
            if self._running.get(lane) is not mine or mine.stopping.is_set():
                mine.stay_on()
                return False
            self._mark_fresh(entry, text, doc_path, handoff)
        mine.close_session()
        mine.end("off")
        with self._lock:
            if self._running.get(lane) is mine:
                del self._running[lane]
        self.note("ended an agent so that the next card of its lane starts a new conversation from the previous "
                  "one's handoff (%s, lane %s); the record keeps the previous conversation until the new one answers"
                  % (mine.agent, lane))
        return True

    def _mark_fresh(self, entry, text, doc_path, handoff=None):
        """The mark written and the text kept, under the lock, with the
        record's handoff in the same update when given. A try before this one
        that never answered stays named in it (session), for the next try to
        move into past_sessions."""
        tried = (_marks(entry) or {}).get("session")
        fields = {"fresh": {"doc": doc_path, "since": int(now()), "session": tried if isinstance(tried, str) else None}}
        if handoff is not None:
            fields["handoff"] = handoff
        self.record.update(entry["lane"], **fields)
        self._fresh_texts[entry["lane"]] = text

    def fresh_done(self, lane):
        """The lane's new conversation answered: its handoff text is not kept any longer."""
        with self._lock:
            self._fresh_texts.pop(lane, None)

    def _start_from(self, entry, real, project, top):
        """A lane whose record has the mark (start_fresh): a new conversation
        from the handoff text, on the agent the record names unless the agent
        model setting asks for the other one (_moved_on), set up as any new
        one. True once an agent listens; False, with the mark cleared, when the
        text is neither kept here nor in the mark's file (a restart, no file),
        so the lane goes on with its conversation. A new conversation that
        cannot start has the previous one picked up instead, the mark kept,
        unless the setting asks for the other agent; the refusal is raised when
        neither starts."""
        lane = entry["lane"]
        text, why = self._fresh_text(lane, _marks(entry))
        if text is None:
            self._drop_fresh(lane, why)
            return False
        moved = self._moved_on(entry)
        agent = self.agent or (self.wanted()[0] if moved else None) or entry["agent"]
        with self._lock:
            wake = self._wake_notes.get(lane)
        # no wake of its own for this start (it was skipped, it failed, or a restart lost it): the notes the record
        # keeps with the handoff go in this start's first message, so the stopped workers are not forgotten
        owed = None if wake is not None else _note_list(_notes(entry.get("handoff"))) or None
        try:
            self._start(lane, agent, (self.model or "").strip(), real, project, previous=text, wake=wake, notes=owed)
            with self._lock:
                self._wake_notes.pop(lane, None)
            return True
        except Refusal as refused:
            if moved or self._closing.is_set():
                raise
            if wake is not None:
                # no card started this one: the previous conversation listens with nothing to do and a card of the
                # person's would make a third doc, so it stays ended and the poll tries again (carry_handoffs)
                self.note("could not start the new conversation from the previous one's handoff, which no card "
                          "started (lane %s): %s; it is tried again" % (lane, " ".join(str(refused).split())))
                self.fresh_failed(lane, "the new conversation did not start (%s)" % _short(refused))
                raise
            self.note("could not start a new conversation from the previous one's handoff (lane %s): %s; the "
                      "previous conversation is picked up again" % (lane, " ".join(str(refused).split())))
            self.fresh_failed(lane, "the new conversation did not start (%s)" % _short(refused))
            entry = self.record.get(lane) or entry
            try:
                if self._pick_up(entry, real, project, top):
                    return True
            except Refusal as again:
                self.note("could not pick the previous conversation up either (lane %s): %s"
                          % (lane, " ".join(str(again).split())))
            raise refused

    def _fresh_text(self, lane, marks):
        """(the handoff text for the lane's new conversation, None) as kept
        here, else as read from the mark's file, checked as a handoff turn's
        doc is (_doc_text); (None, why) when there is none."""
        doc = (marks or {}).get("doc")
        with self._lock:
            text = self._fresh_texts.get(lane)
        if not text and (not isinstance(doc, str) or not os.path.isabs(doc)):
            return None, "its handoff text was not kept past a restart and no file holds it"
        return self._doc_text(lane, doc, kept=True)

    def _drop_fresh(self, lane, why):
        """The mark cleared: the lane goes on with its conversation. A try that
        never answered is a past conversation now. A handoff whose doc the mark
        was for (stage written or fresh due) goes back to due, its tries kept,
        so a new doc is written at the conversation's next safe moment."""
        entry = self.record.get(lane) or {}
        marks = _marks(entry)
        tried = (marks or {}).get("session")
        fields = {"fresh": None}
        past = [x for x in entry.get("past_sessions") or [] if isinstance(x, str)]
        if isinstance(tried, str) and tried != entry.get("session") and tried not in past:
            fields["past_sessions"] = (past + [tried])[-PAST_KEPT:]
        handoff = entry.get("handoff") if isinstance(entry.get("handoff"), dict) else {}
        tries = None
        if handoff.get("stage") in ("written", "fresh due"):
            tries = handoff["tries"] if _whole(handoff.get("tries")) else 0
            notes = _notes(handoff)     # the notes of the stopped workers stay named: the next doc names them
            fields["handoff"] = {"stage": "due", "since": int(now()), "doc": None, "tries": tries,
                                 **({"notes": notes} if notes else {})}
        self.record.update(lane, **fields)
        self.fresh_done(lane)
        with self._lock:
            self._wake_notes.pop(lane, None)
        if marks is not None:
            self.note("did not start a new conversation from a handoff (lane %s): %s; the lane goes on with its "
                      "conversation" % (lane, why))
        else:
            self.note("the handoff of lane %s did not go ahead: %s; its conversation goes on" % (lane, why))
        if tries is not None:
            self.note("the handoff of lane %s is due again: a new doc is written at its conversation's next safe moment "
                      "(try %d done)" % (lane, tries))

    def fresh_failed(self, lane, why):
        """A try at the new conversation from a handoff failed: it did not
        start, or it failed before a turn of it ended well. It counts as a try
        of the handoff (E9) on the record's handoff (stage fresh due); the mark
        stays, however many tries there are, so the lane's next start, or the
        previous conversation's next safe moment once it is picked up again,
        tries again. A mark outside a handoff (start_fresh called alone)
        counts nothing."""
        entry = self.record.get(lane) or {}
        marks = entry.get("handoff") if isinstance(entry.get("handoff"), dict) else None
        if marks is None or marks.get("stage") != "fresh due" or _marks(entry) is None:
            return
        tries = (marks["tries"] if _whole(marks.get("tries")) else 0) + 1
        self.record.update(lane, handoff={**marks, "tries": tries})
        self.note("the handoff of lane %s did not go ahead: %s; it is tried again (try %d done)" % (lane, why, tries))

    def doc_aged(self, lane):
        """The lane's conversation is given a message after its handoff doc was kept: picked up again after its new
        conversation could not start (the record's handoff says fresh due), or going on since something of it ran
        when it was to end for the doc (written). Its doc can no longer hold what it does from here, so the handoff
        goes back to due with its tries and the notes of its stopped workers kept, the mark of the new conversation
        cleared (_drop_fresh), and a new doc is written at its next safe moment. Nothing for a handoff that says
        anything else, or for a switch doc."""
        marks = (self.record.get(lane) or {}).get("handoff")
        if not isinstance(marks, dict) or marks.get("switch"):
            return
        if marks.get("stage") == "fresh due":
            self._drop_fresh(lane, "its conversation, picked up again, is at work again, which its handoff doc does "
                                   "not hold")
        elif marks.get("stage") == "written":
            self._drop_fresh(lane, "its conversation is at work again since its handoff doc was kept, which the doc "
                                   "does not hold")

    def _end_written(self, entry):
        """A lane whose conversation's handoff doc was kept (stage written) but
        which was not ended for it (the operator or the app ended first, or the
        agent went off after something ran): the mark is written from the doc
        now, the record saying fresh due, so this start is the new
        conversation's (_start_from). A doc that can no longer be read sends
        the handoff back to due (_drop_fresh), and this start picks the
        conversation up."""
        lane = entry["lane"]
        marks = entry["handoff"]
        path = marks.get("doc")
        text, why = self._doc_text(lane, path)
        if text is None:
            self._drop_fresh(lane, why)
            return
        tries = marks["tries"] if _whole(marks.get("tries")) else 0
        notes = _notes(marks)       # the notes of the stopped workers go on to the new conversation
        with self._lock:
            self._mark_fresh(entry, text, path, {"stage": "fresh due", "since": int(now()), "doc": path, "tries": tries,
                                                 **({"notes": notes} if notes else {})})
        self.note("the handoff doc of lane %s was kept before its conversation ended, so this start is the new "
                  "conversation's, from that doc" % lane)

    def _drop_try(self, lane):
        """The record's own conversation is picked up again: a copy the mark
        keeps of a try that has not answered (fresh's entry) is no longer the
        lane's open work, so a reload never brings that try back in its place.
        The try's id stays in the mark, for the next try to move into
        past_sessions."""
        entry = self.record.get(lane) or {}
        marks = _marks(entry)
        if marks is not None and "entry" in marks:
            self.record.update(lane, fresh={name: value for name, value in marks.items() if name != "entry"})

    def _pick_up(self, entry, real, project, top):
        """Bring the agent of a record entry back on its conversation, in real,
        the project's folder now. True once it listens; False when the agent no
        longer knows the conversation (a new one is to be started). Raises
        Refusal otherwise."""
        lane = entry["lane"]
        self._await_copies(entry["agent"])
        with self._lock:
            old = self._running.pop(lane, None)
        if old is not None:
            old.end()       # one that failed on its own is cleared away
        self._drop_try(lane)
        mine = Orchestrator(self, lane, entry["agent"], entry["name"], entry["model"], real, project)
        with self._lock:
            self._loading[lane] = mine
        try:
            mine.reload(self.table, entry, top)
        except Refusal as refused:
            with self._lock:
                self._loading.pop(lane, None)
            if refused.gone and not mine.stopping.is_set():
                self.note("the agent of lane %s no longer knows its conversation (%s); a new one is started"
                          % (lane, refused))
                return False
            raise
        except BaseException:
            with self._lock:
                self._loading.pop(lane, None)
            raise
        with self._lock:
            # registered in the same step the loading mark goes, so a switch that its listen thread decides
            # before this returns (switch_off) finds the agent in one place or the other
            self._loading.pop(lane, None)
            self._running[lane] = mine
        self.note("picked an agent's conversation up again (%s, lane %s, session %s) with session/%s"
                  % (entry["agent"], lane, entry["session"], mine.reloaded_by))
        return True

    def _on_server(self, refused):
        """A start's refusal as a paired server's card says it (none of this on
        the Mac): its words name the server (agents.server_words); a Node that is
        not there because its download failed says why; and a refusal for want of
        Node starts the downloads again, so the next message or reminder tries
        again with what they bring, and its reply says so."""
        if self.door is None:
            return refused
        text = str(refused)
        again = False
        if refused.kind == "node":
            failed = self._node_failed() if self._node_failed is not None else None
            if text == agents.NODE_NOT_DOWNLOADED and failed:
                text = agents.NODE_FAILED % (agents.NODE_SERVER, str(failed).rstrip("."))
            if text == agents.NODE_NOT_DOWNLOADED or text.startswith(agents.NODE_FAILED.split("%s")[0]):
                if self._fetch is not None:
                    try:
                        again = bool(self._fetch())
                    except Exception as problem:
                        self.note("could not start the downloads again: %s" % type(problem).__name__)
        out = Refusal(agents.server_words(text, self.machine, refused.programs), refused.kind, refused.gone,
                      refused.programs)
        out.again = again
        return out

    def _answer_refusal(self, lane, refused):
        """A start that failed answers the lane's next card itself: the card is
        taken (a listen call naming no agent, and its confirmation) and
        answered with the reason (cards.start_failed_texts). Nothing is posted
        when no card comes within REFUSAL_WAIT; when the board turns each reply
        down, the claim is let go with nothing posted."""
        api = self.board_for(lane)
        try:
            claim = cards.take_card(api, lane, "", REFUSAL_WAIT)
            if claim is None:
                self.note("no card waited to answer with why the agent did not start (lane %s)" % lane)
                return
            again = refused.kind in AGAIN_KINDS or getattr(refused, "again", False)
            # the reply carries what "Report to developer" under it sends: where the start failed and why
            report = ("agent start: %s" % (START_STEPS.get(refused.kind) or "other"), str(refused))
            for text in cards.start_failed_texts(str(refused), again):
                try:
                    # a failure needs the person wherever the card stands, and no agent is there to
                    # judge it: it brings a card they put away back to Doing (doing=1)
                    if cards.let_go(api, lane, claim["box"], text, claim.get("ack"), report=report, doing=True):
                        self.note("answered a card with why the agent did not start (lane %s)" % lane)
                    return
                except cards.Refused:
                    continue
            cards.release(api, claim["box"], claim.get("ack"))
            self.note("the board turned down why the agent did not start, so a card was let go with nothing "
                      "posted (lane %s)" % lane)
        except cards.BoardError as problem:
            self.note("could not answer a card with why the agent did not start (lane %s): %s" % (lane, problem))

    # -- a card the agent kept failing on
    def give_up(self, lane, hand, count, reason=None, told=False):
        """The lane's agent failed count times running on hand's card
        (FAILS_PER_CARD or more): the card is answered with what the agent
        wrote on it, or its claim let go when it wrote nothing (_give_up), and
        the lane is not started again until something newer than now comes, as
        after a start that failed. reason, why it failed the last time, is
        posted too (cards.give_up_text), under what the agent wrote; when a
        pop-up told the person why already (told), only in place of nothing.
        On a thread of its own."""
        with self._lock:
            self._held_off[lane] = now()
        self.note("an agent failed %d times on the same card (lane %s), so the card is answered with what it wrote "
                  "and not handed to it again" % (count, lane))
        thread = threading.Thread(target=self._give_up, args=(lane, hand, reason, count, told), daemon=True)
        thread.start()
        return thread

    def _give_up(self, lane, hand, reason=None, count=FAILS_PER_CARD, told=False):
        """Post what the agent last wrote on the card, with the steps auto mode
        blocked (the words alone when the board turns the reply with them down,
        and the steps then go under it, or as a reply of their lines on a board
        that does not take steps; the steps alone for a turn that wrote
        nothing), naming the claim's receipt, so
        nothing lands on a newer claim; with nothing to post, or when the board
        turns each text down, the claim is let go (POST /release). The one line
        of the operator's own is why the agent failed (give_up's reason and
        told), under what it wrote, so the card is never let go with no word of
        why. Tries until the board answers, at most GIVE_UP_TRIES times, or
        until the operator ends."""
        card, receipt = hand.card, hand.claim.get("ack")
        reply = hand.turns[-1].last_message() if hand.turns else ""
        if reason and not (told and reply.strip()):
            why = cards.give_up_text(reason, count)
            reply = reply.rstrip() + "\n\n" + why if reply.strip() else why
        found = list(hand.taken) + cards.steps_of(hand.turns)
        texts = _answer_texts(reply, found)
        api = self.board_for(lane)
        stage, dropped, fails = secrets.token_hex(8), False, 0
        while fails < GIVE_UP_TRIES and not self._closing.is_set():
            try:
                if texts:
                    # the agent failed on the card and is not handed it again, so it cannot judge
                    # what was posted: the card comes back to Doing (doing=1), as on any failure
                    if cards.let_go_answer(api, lane, card, texts[0], found, stage, receipt, doing=True):
                        self.note("answered a card the agent kept failing on with what it wrote (lane %s)" % lane)
                        if dropped:
                            try:
                                # the reply went without them: they go under it, or as their lines on an older board
                                if not cards.attach_steps(api, card, found):
                                    cards.post_lines(api, lane, card, cards.blocked_lines(found))
                            except cards.BoardError:
                                pass
                    else:
                        self.note("a card the agent kept failing on was answered or taken back already (lane %s)"
                                  % lane)
                elif cards.release(api, card, receipt):
                    self.note("let go of a card the agent kept failing on, with nothing posted (lane %s)" % lane)
                else:
                    self.note("a card the agent kept failing on was answered or taken back already (lane %s)" % lane)
                return
            except cards.Refused as problem:
                if texts:
                    dropped = dropped or texts[0][1]
                    texts.pop(0)
                    continue
                self.note("the board did not let a card's claim go (%s, lane %s)" % (problem, lane))
                return
            except cards.BoardError as problem:
                if fails == 0:
                    self.note("could not answer a card the agent kept failing on (lane %s): %s; trying again"
                              % (lane, problem))
            self._closing.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
            fails += 1

    # -- an agent whose program stopped while it worked on a card
    def crashed(self, mine, hand, info):
        """mine's program exited, or its pipe closed, while it worked on hand's
        card (Orchestrator._fail, a crash): the board is told at once, which
        the Mac board and the phone show as a pop-up (POST /crash), and, below
        FAILS_PER_CARD on that card, only this lane's agent is started again,
        at once, on the same conversation, and handed the card straight back
        under the same claim with what happened (Orchestrator._take_up_again,
        cards.crash_text). The board and the other lanes' agents are not
        touched. It is not started again, and the pop-up says why and the one
        step that fixes it, when the program will not start (its sign-in, its
        download or its program; the card is then answered with why, as a
        start that failed is, _answer_held), when the Claude plan's usage limit
        is reached (the limits file says a window is full), and on the second
        crash on the same card (give_up, as for any agent that keeps failing
        on a card). A start already in progress on the lane (a reload, or one
        a waiting card began) is waited for, never cut short: once it ends,
        mine is started again unless that start replaced it, which is then the
        restart (_after_start). info is the card, the reason, the count on the
        card, the subagents that stopped with it and the program's last lines.
        On a thread of its own; returns it, which a test can join."""
        lane = mine.lane
        with self._lock:
            restart = info["count"] < FAILS_PER_CARD and not self._closing.is_set()
            later = restart and lane in self._starting
            if restart and not later:
                self._starting.add(lane)
        thread = threading.Thread(target=self._crashed, args=(mine, hand, info, restart, later), daemon=True)
        thread.start()
        return thread

    def _after_start(self, mine):
        """Wait for the start in progress on mine's lane to end. True, with the
        lane marked starting for the caller, who starts mine's agent again;
        False when the operator ends first, or when that start replaced mine
        (a conversation picked up again is the restart)."""
        lane = mine.lane
        while not self._closing.is_set():
            with self._lock:
                if lane not in self._starting:
                    current = self._running.get(lane)
                    if current is not None and current is not mine:
                        return False
                    self._starting.add(lane)
                    return True
            self._closing.wait(0.1)
        return False

    def _crashed(self, mine, hand, info, restart, later=False):
        lane = mine.lane
        marked = restart and not later      # this thread holds the lane's starting mark
        try:
            if not restart:
                if info["count"] >= FAILS_PER_CARD:
                    if not info.get("quiet"):
                        self._tell_crash(lane, hand.card, False, "again", mine.agent, info)
                    self.give_up(lane, hand, info["count"], info["reason"], told=not info.get("quiet"))
                return
            if later and not info.get("quiet"):
                self._tell_crash(lane, hand.card, True, "", mine.agent, info)      # a start may take a while
            if later:
                marked = self._after_start(mine)
                if not marked:
                    return
            if mine._limit_near(100) is not None:
                self.record.update(lane, working=[], crash=None)
                self.note("the agent's program stopped while its plan's usage limit is reached, so it is not started "
                          "again (lane %s)" % lane)
                self._tell_crash(lane, hand.card, False, "limit", mine.agent, info)
                self.give_up(lane, hand, info["count"])
                return
            self.note("the agent's program stopped while it worked on a card (lane %s): %s; starting it again on the "
                      "same conversation" % (lane, info["reason"]))
            if not later and not info.get("quiet"):
                self._tell_crash(lane, hand.card, True, "", mine.agent, info)
            with self._lock:
                old = self._running.pop(lane, None)
            if old is not None:
                old.end()
            entry = self.record.get(lane)
            refused = self._reload_one(entry) if entry is not None else Refusal("the lane's record is gone")
            if refused is None:
                return
            self.record.update(lane, working=[], crash=None)
            if self._closing.is_set():
                return      # the operator ends: nothing to tell the person
            # a start refused for any other reason (its program not there, say) is its program not starting
            why = CRASH_WHY.get(getattr(refused, "kind", None), "program")
            self._tell_crash(lane, hand.card, False, why, mine.agent, {**info, "reason": str(refused)})
            self._answer_held(lane, hand, self._on_server(refused) if isinstance(refused, Refusal) else refused)
        except Exception as problem:
            self.note("restarting an agent after its program stopped broke (lane %s): unexpected %s"
                      % (lane, type(problem).__name__))
        finally:
            if marked:
                with self._lock:
                    self._starting.discard(lane)

    def _tell_crash(self, lane, card, restartable, why, agent, info):
        """The board's pop-up for a crash on card (POST /crash): whether the
        agent is being started again, else why not (a kind the board words,
        server.py CRASH_WHY), which agent, and the raw reason and the program's
        last lines, which its "Report to developer" sends."""
        body = {"restartable": restartable, "why": why, "agent": agent if agent in agents.KNOWN else "",
                "error": str(info.get("reason") or ""), "lines": str(info.get("lines") or "")}
        try:
            status, said = self.board_for(lane).call("POST", "/crash", {"box": card}, body=json.dumps(body).encode())
            if status != 200:
                self.note("the board did not take the word that an agent stopped (lane %s): %s"
                          % (lane, (said or {}).get("error") if isinstance(said, dict) else status))
        except cards.BoardError as problem:
            self.note("could not tell the board that an agent stopped (lane %s): %s" % (lane, problem))

    def _answer_held(self, lane, hand, refused):
        """An agent that could not be started again after its program stopped
        on hand's card: the card is answered with why, under the claim it still
        holds, as a start that failed answers a card (cards.start_failed_texts,
        with "Report to developer" under it), or let go with nothing posted when
        the board turns each reply down; and the lane is not started again
        until something newer comes, as after a start that failed."""
        with self._lock:
            self._held_off[lane] = now()
        api = self.board_for(lane)
        again = getattr(refused, "kind", None) in AGAIN_KINDS or getattr(refused, "again", False)
        report = ("agent start: %s" % (START_STEPS.get(getattr(refused, "kind", None)) or "other"), str(refused))
        receipt = hand.claim.get("ack")
        try:
            for text in cards.start_failed_texts(str(refused), again):
                try:
                    # a failure brings a card the person put away back to Doing (doing=1)
                    if cards.let_go(api, lane, hand.card, text, receipt, report=report, doing=True):
                        self.note("answered a card with why its agent could not be started again (lane %s)" % lane)
                    return
                except cards.Refused:
                    continue
            cards.release(api, hand.card, receipt)
        except cards.BoardError as problem:
            self.note("could not answer a card with why its agent could not be started again (lane %s): %s"
                      % (lane, problem))

    # -- going off after a quiet time
    def went_off(self, mine):
        """mine has been quiet for QUIET_SECONDS (Orchestrator.quiet): its session
        is closed when the agent offers that, its program ended and the record
        says off, keeping the conversation, name, model and effort, so the lane's
        next card or reminder starts it on the same conversation. Nothing is
        posted. False, with the agent taking cards again, when it is no longer
        this operator's agent on its lane."""
        with self._lock:
            if self._running.get(mine.lane) is not mine or mine.stopping.is_set():
                mine.stay_on()
                return False
        mine.close_session()
        mine.end("off")
        with self._lock:
            if self._running.get(mine.lane) is mine:
                del self._running[mine.lane]
        self.note("ended an agent that had nothing running for %d minutes (%s, lane %s)"
                  % (QUIET_SECONDS // 60, mine.agent, mine.lane))
        return True

    # -- the cards with work running, told to the board (POST /live-work, see the top of this file)
    def live_changed(self, lane):
        """The lane's list of cards with work running may have changed (an Orchestrator's event): wake the sender,
        which looks at the lane's list and tells the board when it differs. Never blocks the caller."""
        with self._live_cv:
            self._live_tick += 1
            self._live_want[lane] = self._live_tick
            self._live_dirty.add(lane)
            self._live_gone.discard(lane)       # something of the lane happens: it is running again
            self._live_cv.notify_all()

    def work_event(self, lane, fact):
        """A turn or a worker of the lane's agent started or ended (an Orchestrator's fact, for the board's rules):
        it is kept with the next n of the lane and the sender is woken, which tells it beside the lane's list in
        the same call (POST /live-work, so no second report runs beside it). The newest WORK_KEPT wait at most, for
        a board that cannot be reached. Never blocks the caller."""
        with self._live_cv:
            n = self._work_n[lane] = self._work_n.get(lane, 0) + 1
            kept = self._work_out.setdefault(lane, [])
            kept.append({"n": n, **{k: v for k, v in fact.items() if v is not None}})
            del kept[:-WORK_KEPT]
            self._live_tick += 1
            self._live_want[lane] = self._live_tick
            self._live_dirty.add(lane)
            self._live_gone.discard(lane)
            self._live_cv.notify_all()

    def live_resend(self):
        """The board may have forgotten every list (it was away, or restarted): the next pass tells every lane's
        list at once, and a lane an older board did not know the route for is tried again. Called where the poll
        loop notes that it connected to the board."""
        with self._live_cv:
            self._live_all = True
            self._live_old.clear()
            self._live_gone.clear()
            self._live_cv.notify_all()

    def move_worker(self, lane, agent, worker, card, also):
        """The board's question, from an agent's call, to move a worker of the lane's agent that runs now to a card
        (Orchestrator.move_worker): (True, answer) or (False, plain words). Returns once the board has been told
        the card the worker is for now (live_flush), so the agent's call answers after that card is green."""
        with self._lock:
            mine = self._running.get(lane)
        if mine is None or mine.stopping.is_set():
            return False, "no agent of this project runs now, so no worker can be moved"
        done, said = mine.move_worker(agent, worker, card, also)
        if done:
            self.live_flush(lane)
        return done, said

    def live_flush(self, lane, timeout=LIVE_FLUSH):
        """Return once the board has been told of every card that joined the lane's list before this call, or
        after timeout seconds: first the board's answer, for each subagent running, to which card the agent named
        for it (a subagent counts for no card before), then the sender's telling. At once when nothing is pending:
        no card is on the lane's list that the board was not told, the lane's board does not know the route (the
        list goes at its rounds), or the operator is ending. Called at the end of each turn of a card, before its
        reply is posted, so a worker the turn started is green before the reply lands, and the reply lands under
        the green, to become the person's turn when the work ends. No lock is held by the caller."""
        with self._lock:
            mine = self._running.get(lane)
        if mine is None or self._closing.is_set():
            return
        ends = time.monotonic() + timeout
        mine.live_bindings(ends)
        with self._live_cv:
            if lane in self._live_old or lane in self._live_gone:
                return
        current = mine.live_cards()
        with self._live_cv:
            if current <= self._live_sent.get(lane, frozenset()):
                return
            self._live_tick += 1
            tick = self._live_want[lane] = self._live_tick
            self._live_dirty.add(lane)
            self._live_cv.notify_all()
            while self._live_done.get(lane, 0) < tick and not self._closing.is_set():
                left = ends - time.monotonic()
                if left <= 0:
                    break
                self._live_cv.wait(left)

    def _live_loop(self):
        """The sender: on each wake (live_changed), and every LIVE_EVERY seconds whether or not anything changed,
        tell the board each lane's list of cards with work running (_live_pass). One thread for the operator, ending
        with it (_closing). Nothing here ever ends it but that."""
        next_round = time.monotonic() + LIVE_EVERY
        while not self._closing.is_set():
            with self._live_cv:
                while not self._closing.is_set() and not self._live_dirty and not self._live_all:
                    now = time.monotonic()
                    limit = min([next_round, *self._live_due.values()])
                    if now >= limit:
                        break
                    self._live_cv.wait(limit - now)
                if self._closing.is_set():
                    return
                now = time.monotonic()
                rounds = self._live_all or now >= next_round
                if rounds:
                    next_round = now + LIVE_EVERY
                everyone, self._live_all = self._live_all, False
                lanes = set(self._live_dirty) | {lane for lane, at in self._live_due.items() if at <= now}
                self._live_dirty = set()
                marks = dict(self._live_want)
            try:
                self._live_pass(lanes, rounds, everyone, marks)
            except Exception as problem:
                self.note("could not tell the board which cards have work running: unexpected %s"
                          % type(problem).__name__)
                self._closing.wait(1)

    def _live_lanes(self):
        """The lanes a round tells: every lane running here or in the record, and every lane told before; on a
        paired server a lane of the record that is not running only once its key is held (no join for it alone)."""
        with self._lock:
            lanes = set(self._running)
        with self._live_cv:
            lanes |= set(self._live_sent)
        for entry in self.record.all():
            lane = entry.get("lane")
            if isinstance(lane, str) and (self.door is None or self.door.key(lane) is not None):
                lanes.add(lane)
        return lanes

    def _live_pass(self, lanes, rounds, everyone, marks):
        """Tell the board the lists of lanes (every lane on a round), each as the lane's Orchestrator says it now,
        with a card that left held on the list until it has been off for LIVE_SETTLE seconds. A list goes when it
        differs from the last one the board took, and on every round."""
        if rounds:
            lanes = set(lanes) | self._live_lanes()
        with self._lock:
            running = dict(self._running)
        for lane in sorted(lanes):
            if self._closing.is_set():
                return
            now = time.monotonic()
            with self._live_cv:
                if lane in self._live_gone and not everyone:
                    self._work_out.pop(lane, None)
                    self._live_due.pop(lane, None)
                    self._live_done[lane] = marks.get(lane, 0)
                    continue
                old = lane in self._live_old
                sent = self._live_sent.get(lane)
                out = self._live_out.setdefault(lane, {})
            mine = running.get(lane)
            try:
                current, waiting, running_now = set(), set(), set()
                if mine is not None and not mine.stopping.is_set():
                    split = getattr(mine, "live_split", None)
                    if split is not None:
                        current, waiting, running_now = split()
                    else:
                        current = mine.live_cards()     # a stand-in that only lists its cards: nothing waits
                waiting = waiting & current
            except Exception as problem:
                self.note("could not tell which cards of lane %s have work running: unexpected %s"
                          % (lane, type(problem).__name__))
                with self._live_cv:
                    self._live_due[lane] = now + BACKOFF[-1]
                continue
            # a server counts the time the cards in running_now work, whether or not the board can be reached
            self._green_count(lane, running_now, self._green_clock())
            self._green_save()
            held, due = set(), None
            with self._live_cv:
                for card in list(out):
                    if card in current or card not in (sent or ()):
                        del out[card]
                for card in (sent or ()):
                    if card not in current:
                        since = out.setdefault(card, now)
                        if now - since < LIVE_SETTLE:
                            held.add(card)
                            due = min(due, since + LIVE_SETTLE) if due is not None else since + LIVE_SETTLE
                if due is not None:
                    self._live_due[lane] = due
                else:
                    self._live_due.pop(lane, None)
            wanted = current | held
            paused = self._paused_for(lane, mine, wanted)
            changed = sent is None or wanted != sent or waiting != self._live_waiting.get(lane, frozenset()) \
                or paused != self._live_paused.get(lane, frozenset())
            with self._live_cv:
                facts = bool(self._work_out.get(lane))
            # facts go at once to a board that takes them; one that knows no such route hears the rounds alone
            if not (rounds or ((facts or changed) and not old)):
                with self._live_cv:
                    self._live_done[lane] = marks.get(lane, 0)
                    self._live_cv.notify_all()
                continue
            self._live_tell(lane, wanted, now, marks, waiting, paused)

    def pause_worked(self, lane):
        """The cards of lane that a worker other than the handoff's stopped ones was tied to since the notes were made
        (a copy), which the record's paused field leaves out (Orchestrator._answered)."""
        with self._pause_lock:
            return set().union(*self._pause_worked.get(lane, {}).values())

    def _paused_for(self, lane, mine, wanted):
        """The cards of lane that are paused for a handoff now, a frozenset, as the list tells the board: the cards of
        the notes of its handoff (the record, while the stage is one of PAUSE_STAGES: no conversation need run) and
        the record's paused field (the notes' cards the new conversation did not take up yet, Orchestrator._answered),
        less the cards in wanted (their work runs: they are on the list), every card a worker other than the stopped
        ones was tied to since the notes were made (_pause_worked), the card a request for the person's OK is asked
        on and headless tickets. mine is the lane's running conversation or None."""
        try:
            entry = self.record.get(lane) or {}
            marks = entry.get("handoff")
            notes = _notes(marks) if _stage(entry) in PAUSE_STAGES else []
            named = {card for _, card, _ in _note_list(notes) if isinstance(card, str) and card}
            kept = entry.get("paused")
            kept = {card for card in kept if isinstance(card, str) and card} if isinstance(kept, list) else set()
            keys = {one["key"] for one in notes}
            worked_now = {}
            note_work = getattr(mine, "note_work", None) if mine is not None and not mine.stopping.is_set() else None
            if note_work is not None and (notes or kept):
                worked_now = note_work(keys)
            with self._pause_lock:
                if not (notes or kept):
                    self._pause_worked.pop(lane, None)
                    return frozenset()
                tied = self._pause_worked.setdefault(lane, {})
                for key in [key for key in tied if key in keys]:
                    del tied[key]       # a worker that started after the others was told to stop has its note now
                tied.update(worked_now)
                worked = set().union(*tied.values())
            asking = getattr(mine, "asking_card", None) if mine is not None else None
            asking = asking() if callable(asking) else None
            return frozenset(sorted(card for card in (named | kept) - worked - set(wanted)
                                    if card != asking and not cards.is_ticket(card))[:PAUSED_MOST])
        except Exception as problem:
            self.note("could not tell which cards of lane %s are paused for a handoff: unexpected %s"
                      % (lane, type(problem).__name__))
            return frozenset()

    def _live_tell(self, lane, wanted, now, marks, waiting=frozenset(), paused=frozenset()):
        """One list on the wire for lane. True when the board took it. A list the board did not take is tried
        again after the usual BACKOFF; a board with no such route is told at the rounds only (one line in the log),
        and one with no such project is left out of the rounds until the lane runs again."""
        with self._live_cv:
            facts = list(self._work_out.get(lane, ()))
        with self._lock:
            mine = self._running.get(lane)
        try:
            turns = mine.live_turns() if mine is not None else set()
        except Exception:
            turns = set()
        figures, told_figures = self._green_told(lane, set(wanted) | set(turns))
        try:
            said, known = self._live_send(lane, wanted, turns=turns, events=facts, waiting=waiting, green=figures,
                                          paused=paused)
        except cards.Refused as problem:
            with self._live_cv:
                self._work_out.pop(lane, None)
                self._live_gone.add(lane)
                self._live_sent.pop(lane, None)
                self._live_waiting.pop(lane, None)
                self._live_paused.pop(lane, None)
                self._live_due.pop(lane, None)
                self._live_done[lane] = marks.get(lane, 0)
                self._live_cv.notify_all()
            self.note("the board has no project for lane %s, so it is told no more of which cards have work running "
                      "until the lane runs again (%s)" % (lane, problem))
            return False
        except cards.BoardError as problem:
            with self._live_cv:
                fails = self._live_fails[lane] = self._live_fails.get(lane, 0) + 1
                self._live_due[lane] = now + BACKOFF[min(fails - 1, len(BACKOFF) - 1)]
            if fails == 1:
                self.note("could not tell the board which cards have work running (%s, lane %s); trying again"
                          % (problem, lane))
            return False
        replies_seen = getattr(mine, "replies_seen", None) if known and isinstance(said, dict) else None
        if replies_seen is not None:
            try:
                replies_seen(said.get("replies"))   # a result whose card had another reply since is let go
            except Exception:
                pass
        with self._live_cv:
            self._live_fails.pop(lane, None)
            # the board took these facts (or does not know them: an older board, which hears of none)
            if facts:
                last = facts[-1]["n"]
                left = [f for f in self._work_out.get(lane, ()) if f["n"] > last]
                if left:
                    self._work_out[lane] = left
                else:
                    self._work_out.pop(lane, None)
            if not known:
                told = lane in self._live_old
                self._live_old.add(lane)
                self._live_done[lane] = marks.get(lane, 0)
                self._live_cv.notify_all()
            else:
                told = True
                self._live_old.discard(lane)
                self._live_sent[lane] = frozenset(wanted)
                self._live_waiting[lane] = frozenset(waiting)
                self._live_paused[lane] = frozenset(paused)
                self._live_done[lane] = marks.get(lane, 0)
                self._live_cv.notify_all()
        if known:
            self._green_taken(lane, told_figures)
        if not known and not told:
            self.note("the board does not know the list of cards with work running (an older board, or a door that "
                      "does not let it through), so it is told at the rounds only and the agent's own working calls "
                      "keep the green (lane %s)" % lane)
        return known

    def _live_send(self, lane, ids, timeout=cards.LIVE_TIMEOUT, turns=None, events=None, waiting=None, green=None,
                   paused=None):
        """(said, known) of one list for lane, under the next seq, with the cards a turn is open on, the facts
        for the board's rules, the cards that only wait for the internet, the cards paused for a handoff and a
        server's count of the seconds its agent worked on cards, when they are given."""
        with self._live_send_lock:
            seq = self._live_seq[lane] = self._live_seq.get(lane, 0) + 1
            board = self._live_boards.get(lane)
            if board is None:
                board = self._live_boards[lane] = board_of(self, lane)
            more = {name: value for name, value in (("turns", turns), ("events", events), ("waiting", waiting),
                                                    ("green", green), ("paused", paused))
                    if value is not None}
            return cards.send_live_work(board, lane, self._live_run, seq, ids, timeout, **more)

    def _live_close(self, mine):
        """The operator ends: every lane told an empty list, best effort, one try each and a short wait, so the
        green of their cards ends at once (the agents are ended). The first board that cannot be reached ends it."""
        with self._live_cv:
            lanes = (set(self._live_sent) | {o.lane for o in mine}) - self._live_old - self._live_gone
        # a server makes its last count, nothing running any more, and writes it before the empty lists, which carry
        # the figures the board was not told
        with self._green_lock:
            seen = set(self._green_seen)
        now = self._green_clock()
        for lane in sorted(lanes | seen):
            self._green_count(lane, set(), now)
        self._green_save()
        for lane in sorted(lanes):
            try:
                # the cards paused for a handoff stay paused: the list ends with no card running, which is not a
                # card turning to the person
                with self._live_cv:
                    paused = self._live_paused.get(lane)
                self._live_send(lane, (), LIVE_CLOSE, green=self._green_told(lane, ())[0], paused=paused)
            except cards.Refused:
                continue
            except cards.BoardError:
                return

    # -- a server's count of the seconds its agents work on each card (see the top of this file)
    def _green_read(self):
        """green.json as far as it is good, {lane: {card: seconds}} with the GREEN_KEPT cards of a lane counted last;
        nothing for a file that is missing or cannot be read."""
        try:
            data = json.loads((self.folder / GREEN_FILE).read_text())
        except (OSError, ValueError):
            return {}
        found = data.get("lanes") if isinstance(data, dict) else None
        out = {}
        for lane, kept in (found.items() if isinstance(found, dict) else ()):
            if not isinstance(kept, dict):
                continue
            good = [(card, float(seconds)) for card, seconds in kept.items()
                    if isinstance(seconds, (int, float)) and not isinstance(seconds, bool) and 0 <= seconds < float("inf")]
            if good:
                out[lane] = dict(good[-GREEN_KEPT:])
        return out

    def _green_count(self, lane, running, now):
        """The sender looks at lane at now, on the server's own clock (only lengths of time ever leave it): the
        seconds since its last look go to each card that had work running then, and the cards running now are kept
        for the next look. A headless ticket is never counted. A card past GREEN_KEPT that was counted longest ago is
        dropped, and one that comes back starts again from zero, which the board takes as a new base. Only on a
        server."""
        if self.door is None:
            return
        with self._green_lock:
            at, was = self._green_seen.get(lane) or (now, ())
            self._green_seen[lane] = (now, {card for card in running if not cards.is_ticket(card)})
            if now <= at or not was:
                return
            kept = self._green.setdefault(lane, {})
            moved = self._green_moved.setdefault(lane, set())
            for card in sorted(was):
                kept[card] = kept.pop(card, 0.0) + (now - at)
                moved.add(card)
            while len(kept) > GREEN_KEPT:
                moved.discard(next(iter(kept)))
                del kept[next(iter(kept))]
            self._green_dirty = True

    def _green_save(self):
        """green.json written whole when a count moved since it was written, for this account alone; one that could
        not be written is tried again at the next change."""
        with self._green_lock:
            if not self._green_dirty:
                return
            counts = {lane: {card: round(seconds, 1) for card, seconds in kept.items()}
                      for lane, kept in self._green.items() if kept}
            try:
                private_write(self.folder / GREEN_FILE, json.dumps({"version": 1, "lanes": counts}) + "\n")
            except OSError:
                return
            self._green_dirty = False

    def _green_told(self, lane, ids):
        """({card: seconds}, the cards of it that moved since the board took a list): the figure of each card of ids
        (the list and its turns) that has a count and of each card whose count moved since the board last took a
        list, the GREEN_SENT counted last."""
        with self._green_lock:
            kept = self._green.get(lane)
            if not kept:
                return {}, set()
            moved = self._green_moved.get(lane, set())
            names = [card for card in kept if card in ids or card in moved][-GREEN_SENT:]
            return {card: round(kept[card], 1) for card in names}, {card for card in names if card in moved}

    def _green_taken(self, lane, told):
        """The board took a list with the figures of told: they are told again only when they move."""
        if told:
            with self._green_lock:
                self._green_moved.get(lane, set()).difference_update(told)

    # -- start and stop
    def start(self, lane, agent, name, model, folder, project):
        """Start the project's agent in a new conversation, on the model asked
        for, or on the setting's or the entry's default when model is empty, as
        a wanted lane's is when it has none to pick up (a test calls this). An
        empty agent is the one the agent model setting picks, else chosen
        (agents.choose): Claude Code when it can start here, else Codex.
        name is not used: the operator gives the agent its code name itself
        (agent_names.code_name)."""
        model, project = model.strip(), project.strip()
        if not LANE.fullmatch(lane):
            raise Refusal("that is not a project")
        project = "".join(c for c in project if c.isprintable())[:PROJECT_MAX] or lane
        top = self.home if self.home is not None else folders.top()
        real, why = folders.named(folder, "", top)
        if real is None:
            raise Refusal("no agent is started in that project's folder: %s" % why, "folder")
        with self._lock:
            old = self._running.get(lane)
            if lane in self._starting or lane in self._elsewhere or (old is not None and old.failed is None):
                raise Refusal("this project already has an agent. Stop it first.")
            self._starting.add(lane)
        try:
            return self._start(lane, agent, model, real, project)
        finally:
            with self._lock:
                self._starting.discard(lane)
            self.tidy()

    def _start(self, lane, agent, model, real, project, previous=None, wake=None, notes=None):
        """The start itself, for a lane marked starting by the caller, in its
        fenced folder real. The lane is running here before the caller lets the
        mark go, so it is never taken for neither. previous is the handoff text
        of a start from one (_start_from, Orchestrator.start), wake the notes
        of the message that wakes it and notes, with no such message, the ones
        its first card's message carries."""
        if not agent and lane in agents.gemini_trial(self.folder):
            agent = "gemini"
        self._await_copies(agent)
        if not agent:
            _, pick = self.wanted()
            harness = self.harness_of() if pick is None else None    # no walrus: servers run python3 3.7
            if pick is not None:
                agent = pick[1]     # the agent model setting picks it: no other is tried
            elif harness is not None:
                agent = harness     # so does a harness it picks, on that agent's own model
            else:
                try:
                    agent = agents.choose(self.table, environ=self.environ, folder=self.folder,
                                          node_from=self.node_from, server=self.door is not None,
                                          older=self.downloads.standing())
                except agents.AgentUnavailable as refused:
                    raise Refusal(str(refused), refused.kind, programs=refused.programs)
        if agent not in self.table:
            raise Refusal("this operator does not know an agent called %s" % json.dumps(agent[:40]))
        if len(model) > MODEL_MAX or _control(model):
            raise Refusal("the model must be named in at most %d characters" % MODEL_MAX)
        with self._lock:
            old = self._running.pop(lane, None)
        if old is not None:
            old.end()       # one that failed on its own is cleared away
        mine = Orchestrator(self, lane, agent, None, model, real, project)
        with self._lock:
            self._loading[lane] = mine
            if previous is None:
                self._fresh_texts.pop(lane, None)       # the record put below holds no mark
        try:
            mine.start(self.table, previous, wake, notes)
        finally:
            with self._lock:
                self._loading.pop(lane, None)
        with self._lock:
            self._running[lane] = mine
        if previous is None:
            self.note("started an agent (%s, lane %s, as %s)" % (agent, lane, mine.name))
        else:
            self.note("started an agent in a new conversation from the previous one's handoff (%s, lane %s, as %s); "
                      "the record keeps the previous conversation until this one answers" % (agent, lane, mine.name))
        return {"state": "running", "agent": agent, "name": mine.name, "model": (self.record.get(lane) or {}).get("model")}

    def stop(self, lane):
        with self._lock:
            if lane in self._starting or lane in self._elsewhere:
                raise Refusal("this project's agent is still starting. Try again in a moment.")
            mine = self._running.pop(lane, None)
        if mine is None:
            raise Refusal("no agent is running for this project")
        mine.end("stopped")
        self.note("stopped an agent (%s)" % mine.agent)
        return {"state": "stopped"}

    # -- the installs of other pins
    def tidy(self):
        """Remove the operator folder's installs of pins other than the one each
        package is pinned to now (agents.tidy), keeping every folder one of this
        operator's agents was started from and every folder the record says a
        running agent was started from. On the Mac it also removes the copies
        of Node in node/ that the pin has moved past, keeping each one an agent
        runs on (node_folder). Nothing is removed while one of this
        operator's agents is starting and has not got its folder yet. A failure
        is only logged: a folder left behind is removed at a later tidy."""
        try:
            with self._lock:
                mine = list(self._running.values()) + list(self._loading.values())
            if any(not o.launched for o in mine):
                return
            keep = {o.program_folder for o in mine if o.program_folder}
            keep.update(e["program_folder"] for e in self.record.all()
                        if e.get("state") == "running" and isinstance(e.get("program_folder"), str))
            keep.update((_first_turn(e) or {}).get("program_folder") for e in self.record.all()
                        if e.get("state") == "running" and isinstance((_first_turn(e) or {}).get("program_folder"),
                                                                      str))
            for n in self.downloads.standing():      # the older copy starts run on stays until the new one is in
                spare = self._older_copy(n)
                if spare is not None:
                    keep.add(str(spare))
            for name, entry in sorted(self.table.items()):
                if isinstance(entry, dict) and entry.get("package"):
                    for gone in agents.tidy(name, entry, self.folder, keep):
                        self.note("removed an unused install of %s (pin %s)" % (name, gone.name))
            if self.node_from is not None and self.door is None:
                # on the Mac the app puts each Node release in node/ and leaves the old one for the
                # agents that started on it; it goes once none of them runs from it
                keep_node = {o.node_folder for o in mine if o.node_folder}
                keep_node.update(e["node_folder"] for e in self.record.all()
                                 if e.get("state") == "running" and isinstance(e.get("node_folder"), str))
                for gone in fetch.tidy_node(self.node_from, keep_node):
                    self.note("removed an unused copy of Node (%s)" % gone.name)
        except Exception as problem:
            self.note("could not remove unused agent installs: %s" % type(problem).__name__)

    def close_all(self):
        """The operator is ending: every program ended, in parallel, and the
        record left as it is. A start under way is cut short, and nothing is
        posted for it."""
        self._closing.set()
        with self._live_cv:
            self._live_cv.notify_all()
        with self._lock:
            mine = list(self._running.values()) + list(self._loading.values())
            self._running = {}
        ends = [threading.Thread(target=o.end) for o in mine]
        for t in ends:
            t.start()
        for t in ends:
            t.join()
        self._live_close(mine)

    def running(self):
        with self._lock:
            return sorted(self._running)

    def nothing_running(self):
        """Whether nothing of any of this operator's agents runs, by the test going off and a handoff's safe moment
        use (Orchestrator._nothing_running, only looking: no agent is held off from cards): no turn open, no
        subagent, command or request for the person's OK, nothing handed over or owed. An agent being started or
        brought back is about to work, so it counts as running, and so does a lane a separate agent writes the
        switch doc for (_elsewhere_doc), and one whose handoff step runs (hand_off), which ends its conversation
        and starts the next; one that is ending runs nothing. The operator
        writes this every few seconds (agent_operator.write_quiet) for the board, which uses it to pick the moment
        a downloaded update's pop-up may come up, and for a newer operator waiting to replace this one."""
        with self._lock:
            mine = list(self._running.values())
            starting = bool(self._loading or self._starting or self._elsewhere or self._handing)
        if starting:
            return False
        return all(o.stopping.is_set() or o._nothing_running(hold=False) for o in mine)


def _control(text):
    return any(not c.isprintable() for c in text)


def _folder_gone(entry):
    """Whether a record entry's folder is a path that is not a folder now."""
    folder = entry.get("folder")
    return isinstance(folder, str) and os.path.isabs(folder) and not os.path.isdir(folder)


def board_of(owner, lane):
    """The board as the calls for a lane's agent reach it, `owner` being the
    Lanes that holds the agent: on the Mac its own port, with the board's agent
    key and the seal; on a paired server (owner.door) the agent door, with the
    lane's own key (door.py)."""
    door = getattr(owner, "door", None)
    if door is not None:
        return door.board(lane)
    return cards.Board(owner.base, owner.key_file, owner.seal_file)


def lane_env(owner, lane):
    """What a lane's agent program is started with besides MARK_ENV:
    on a paired server (owner.door), the lane, by which onboard.py's inspect
    names the key file the operator keeps for it (door.LANE_ENV)."""
    if getattr(owner, "door", None) is None:
        return {}
    import door as door_module
    return {door_module.LANE_ENV: lane}
