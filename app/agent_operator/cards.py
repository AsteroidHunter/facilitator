"""The board's hand-off to an agent and the agent's reply back, the operator
listening and posting for the agent it started, so the agent spends no model
turn on waiting.

    cards.serve_card(board, lane, agent_name, ask)        # one card, start to end

is made of two steps the lane loop (lanes.py) also uses on their own:

    claim = cards.take_card(board, lane, agent_name)      # listen (GET /wait), confirm (POST /ack)
    cards.finish_card(board, lane, claim, first, ask)     # the turn's end, the check, the reply

take_card listens for the lane's next card and confirms it. Given the receipt
(ack) of a claim whose turn is still open, its listen call names it (keep=):
the board then keeps that claim for as long as this listener is in touch,
however long the agent's turn takes, where a claim no listen names is taken
back after 15 minutes. Only a listener that was handed the claim knows its
receipt, so an operator that never received a claim cannot keep it. finish_card is
given the agent's first turn (a function that returns it once it has ended),
asks the board whether anything new came meanwhile (GET /fresh), and, when
nothing did and the agent has not answered the card itself, posts the turn's
last message as the reply (POST /reply). When something did come, the agent is
handed what came, in one more prompt, and the same check is made again. A
reply the board refuses is handed back to the agent, with the board's words,
to be written again. After MORE_ROUNDS of either, the next reply is posted
with no check for new words: the check hands them over (they become part of
what the reply answers), so words that come after it wait on the card, and the
board hands the card out again for them.

A turn that stopped before its end (a length or step limit, a refusal, a
cancel, Codex's Auto review ending it) has what it wrote posted as it is, cut
short or not, with no check for new words: whether the lane still holds the
card is read from the board's state (GET /state), since /fresh would hand over
words that came meanwhile and the reply would answer them unseen. Words that
came wait on the card, and the board hands the card out again for them.

While the words of the agent's message come in, the lane says so on the card
it is writing for (typing, POST /agent-typing), and the board shows three dots
under the person's last message there until the words stop or the reply lands.
The board's no, or no answer, changes nothing else.

As a subagent the agent started begins, the lane asks the board which card the
agent named for it, by the code name the start carries, in its call right before
(take_worker_card, POST /worker-card/take): handed over once, and the subagent's results, requests and
notices go on that card. A board that does not know the route, or cannot be
reached, leaves the subagent with the card of the turn it started in.

A claim is never left held. Nothing is posted for a turn that wrote nothing,
nor for a reply the board kept refusing: the lane's claim on the card is let go
with nothing posted (release, POST /release, naming the claim's receipt), so
the card does not stay with the agent.

The card's reply is never posted when the lane no longer holds this card
after the turn. A reply posted by the agent itself (the reply command, before
its turn ended) releases the claim, so a claim no longer held is how the
operator knows the card was already answered, and nothing is posted twice.
Nor is it posted when the card was handed over again while the turn was open
(the person wrote again after the agent's own reply): the lane holds the card
then, but under the newer claim, whose turn answers it.

A card whose turn was cut off by the operator's own end is dealt with when the
operator comes back (cut_off_cards, again_text, workers_cut_off_text). The lane may
still hold the card's claim, since nothing answered it, and then the card's title
and the words still waiting on it are read from the board (GET /state), with the
reminders the claim handed over and the claim's receipt (GET /fresh with
held=1), and given to the agent anew, with a line saying its earlier turn was
lost. A card the lane
no longer holds was answered by the agent itself in that turn: its reply is on
the card, work it started then died with the agent's program, and nothing would
hand the card back. So is a card a worker running in the background was started
for (lanes.py, the record's workers). The agent is told so in a message with no
card attached (workers_cut_off_text), which names each worker with its ID and says
how to carry it on from where it stopped, or to start a new one on the same job
where that is refused (below), and, for a card with a turn of the agent's cut off,
to finish whatever the agent was doing for it there itself; a worker's card the lane
still holds gets that in the same hand-over as the card itself (workers_paragraph).
When words wait on such a card the board hands it out on its own, and nothing is
done.

Workers a quit cut off. The Claude agent's worker is carried on with the SendMessage
tool, to its agent ID, which resumes it in the background with its whole
conversation; Codex's subagent with followup_task, to its path, which restarts it
with its own thread. Where that is refused (the Claude agent's "was stopped and
won't be resumed", a missing transcript), the agent starts a new worker on the
same job from the old one's brief, told to check what the old one left. A worker
the agent or the person stopped on purpose stays stopped. A conversation that
could not be picked up again has none of the briefs and cannot reach the workers,
so the new conversation is told, with the card's title, only to check what each
one left and start a new worker or ask the person (gone).

A request the agent makes for the person's OK to take a step is asked on a card
as a reply of steps alone, the Stopped box (post_stopped): the step that waits,
with the short explanation of it when there is one, and the turn's blocked steps
not shown yet, and the board draws the two buttons, "Allow it" and "Ask for
another way". The person answers with a button: a message of theirs whose via is
allow or another (pressed), which lanes.py passes on as the request's allow-once
option, or as No with ANOTHER_WAY_NOTE. A request that is not a step to take
(plan approval, entering plan mode), one with no allow-once option, and any
request a board that does not take steps (or turned the box down) is asked on,
is asked as text (ask_text): a header naming the agent and the step, the agent's
own options numbered in the order it sent them, and a closing line. The person
answers that on the card: one message of theirs that is a listed number picks
that option (picked), and anything else counts as No (lanes.py does both).
Anything else of theirs counts as No for a box too, a typed number included.

Each step auto mode blocked go to the board whole (POST /steps, stage_steps): the
board keeps them under a stage name, and the reply that is posted names it
(steps=), so the card shows them under the reply and the board words their header. A turn whose
card gets no post from it (handed over again, or answered by the agent itself)
leaves its steps in the result's unposted, for the operator to hand the board
as steps the card's current reply shows (attach_steps) or to keep for the
card's next reply. A turn that wrote no message posts its steps alone
(alone=1), since they are all it gave; a reply the board kept refusing takes
its steps with it, and nothing is posted; a reply the board refused with its
steps is posted without them, and they are left in unposted. A board that
does not know /steps (an older one) gets today's lines instead
(blocked_lines): one after the reply for each step, the first BLOCKED_SHOWN of
them, then one line counting the rest. A Notice given to finish_card adds its
line after the reply too, once: the line saying the agent runs in Manual mode,
since auto mode is not available to it, and the line saying a handoff could not
be made (NO_HANDOFF_LINE, NO_DOC_LINE), which waits in the Notice until a reply
is posted (Notice.add).

Work an agent started in a turn that ends after the turn closed (a background
command, a subagent) is told, when the agent wrote nothing about it that could
be posted (lanes.py), in one message with no card attached (late_text): it
names the card and the work, and what the agent writes in answer is posted on
that card. Such a result, and what the Claude agent writes in a cycle of its
own when a worker ends, is posted with post_result: on the card with no claim,
under an operation id made once for it, so a post sent again after its answer
was lost lands once; only while the card's last reply is still the one it was
when the result began, so a reply the agent posted there itself meanwhile is
never followed by the same words (the operator's own posts there meanwhile,
which the board's answers name, do not count: lanes.py); and only while no words of the person's
wait on the card and the lane does not hold it, since the result never saw
them. A result not posted for words that came is told with the card's next
hand-over (result_held_text), and the agent answers them with it.

Claude Code can take several waiting messages into one model turn, or a message
into a turn that runs, and only that turn's last message is posted, on the last
card. So a message for a card (a hand-over, or work that ended) sent while the
agent's turns on other cards are open opens with lines naming every card the turn
may hold, in order, and saying the last message is posted only on the last one
(bundle_text): the agent answers each other card with its own reply call. A
card it left unanswered is sent to it again, in a turn of its own, with a line
saying so (folded_text; lanes.py).

A conversation due for a handoff is asked, in one message with no card
attached (handoff_text), to write its handoff doc by Facilitator's own handoff
instructions (the file handoff-instructions.md, which ships with the operator's
files and which the message names by its path, so no skill of the person's
stands in for it), into the one file the operator names in the project's handoffs
folder, starting it with the person's frontmatter, which links [[handover]] (lanes.py);
the message also gives the project's lessons file (lessons.md in that folder: the person's
complaints about how the agent works, understood with their intent, which the agent keeps up
to date each time) with its word count, and asks it to bring the file up to date before
it writes the doc (the doc holds no copy of it); nothing it writes is posted. Workers it still runs then are first brought to a
close (wind_down_text): the ones the agent expects to end soon run on, and
their results are posted as any worker's; every other one commits its work,
writes a note to the file the operator names for it in the same folder, and
stops. The handoff doc then names each note (handoff_text's notes), so the
next conversation starts a fresh worker from it.

When the agent the operator starts by itself for a project cannot start, the
operator answers the project's next card itself (start_failed_texts): the
reason, as the refusal words it (agents.py's sentences for Node, the install
and the sign-in each say what fixes them), and, for a failure the
next try may get past, a line saying when that is. These are the only words of
the operator's own that reach a card besides MANUAL_LINE, NO_HANDOFF_LINE and
NO_DOC_LINE, the request text and the blocked-step lines.

`ask(text)` is any function that gives the text to the agent and returns what
the turn gave back, once it has ended: an object with `stop_reason`,
`blocked` (steps, each {id, title, reason}) and `last_message()` (acp.Turn is
one). The board's address
and the file holding its key are parameters, either of them a function when it
can change. The board is called on its own port with its key as a bearer
header, never through a proxy, which would be handed the key, and only once
the board has proved it holds the key without being sent it (board_proof): each
call first sends a nonce of its own and no key on its connection, and the
board answers with the key's HMAC over its port and the nonce; only the call
itself goes on that same connection, so a program that took the port while the
board was down, the instant before or the instant after any earlier call, is
sent nothing. Given the file
of the key the operator shares with the board (seal_file), each call carries a
new nonce and its answer must carry the board's seal (board.py): one that does
not is a BoardError, so no card a program on the board's port made up while
the board was down is handed to an agent. On a paired server the same holds at
the agent door (door.py), where whoever holds the Mac's tailnet address while
the server's Tailscale is down could answer.

Runs on python3 3.7 and newer, standard library only."""

import hashlib
import hmac
import http.client
import json
import os
import re
import secrets
import socket
import threading
import time
import urllib.parse
from pathlib import Path

import acp
from board import (BOARD_NONCE_HEADER, BOARD_PROOF_HEADER, NONCE_HEADER, SEAL_HEADER, board_proof, new_nonce,
                   read_secret, sealed, sealed_digest)

MORE_ROUNDS = 5         # most times new words or a refused reply go back to the agent, per card
TYPING_TIMEOUT = 5      # seconds the board's answer to the word that the agent is writing may take
WORKER_CARD_TIMEOUT = 10    # seconds the board's answer to the ask which card a subagent is for may take
LIVE_TIMEOUT = 10           # seconds the board's answer to a lane's list of cards with work running may take

VIA_WORDS = {"mini": "typed in the small card", "voice": "spoken",
             "dictation": "dictated with speech to text",
             "mini-dictation": "typed in the small card, dictated with speech to text"}
# the line under a card's first line (under NAME_IT when the board named the card) that says what the board knows
# about time on the card (prompt_text, catch_up_line): when the person last wrote before the messages handed over, the
# replies posted after that, when they last opened the card with replies new to them, and how many
# are unread still. Facts
# only: the runbook's Replies section says why they matter, and the agent judges what to do
SAID_LINE = "Before these messages, the person last wrote on this card %s."
SINCE_NONE = "Nothing was posted on it since then."
SINCE_ONE = "1 reply was posted on it since then%s."
SINCE_MANY = "%d replies were posted on it since then%s."
LAST_REPLY_LINE = "The last reply on this card was posted %s."
OPENED_LINE = "The person last opened the card with unread replies %s, %s of them"
OPENED_BEFORE = "; before that, %s"
UNREAD_ONE = "1 reply on it is still unread."
UNREAD_MANY = "%d replies on it are still unread."
# beside each message, when it was sent
SENT_WORDS = "sent %s"
# a reminder's fields that are not among its details: the mark, its words and its
# line, which have places of their own, and when it went off, which due and late say
REMINDER_SHOWN = ("from", "text", "line", "ts")
BLOCKED_SHOWN = 5       # blocked steps one post names a line each; the rest are counted in one line (an older board)
STEPS_ROUTE = "/steps"  # the board's route for blocked steps kept as data (stage_steps, attach_steps)
STEPS_MOST = 100        # steps one call to STEPS_ROUTE takes; the newest are sent
EXPLAIN_MOST = 2000     # characters of a waiting step's explanation the board takes (a longer one is left out, never cut)
STEP_SHORT = 60         # characters of a step's title in the shorter request, for a board that turned the first down
# what the agent is told with a message when the person put the card away after writing to it
# (filed, in the claim and in what comes after it), and in a message of its own when its reply or
# a worker's result lands on a card in a section the person put it in: the section, and the one
# call that brings the card back to Doing, which works on a server too. The card stays where the
# person put it, and a reply there is easy for them to miss, so the agent decides for each reply
# whether it needs them: nothing is decided here, and doing nothing is the answer for one that does not
FILED_SECTIONS = {"done": "Done", "docked": "Docked", "deferred": "Deferred"}
FILED_NOTE = ("The person put this card in %s after writing to it, and it stays there while you answer, so your "
              "answer is posted in %s. A reply there is easy for them to miss: if your answer needs them, such as a "
              "question, a result to look at or a failure, or their message needs work now, bring the card back to "
              "Doing with POST /doing?box=%s, as the runbook's Replies rules say. If it needs nothing from them, "
              "such as an answer to a thanks or a goodbye, leave it.")
# the message with no card attached, for a reply or a result that landed on a card the person put away
# while the agent worked, which no earlier line of this claim told of. Nothing written in answer is posted
FILED_AFTER = ("What you wrote for card %s was posted on it, and the card is in %s: the person put it there while "
               "you were working on it, and it stays there. A reply there is easy for them to miss: if what you "
               "wrote needs them, such as a question, a result to look at or a failure, bring the card back to "
               "Doing with POST /doing?box=%s, as the runbook's Replies rules say. If it needs nothing from them, "
               "leave it. Nothing you write in answer to this message is posted.")
# the line under the first line of a card whose title the board made up (named_by_board), where the agent
# sees the made-up name and has to replace it. Words only: nothing checks the title the agent sets. Agent-facing
NAME_IT = "Name it in about four words, from the person's words."
AGAIN_NOTE = ("The operator restarted while you were working on this card, so your earlier turn on it was lost. "
              "Answer it again, in full.")

# what the agent is told when Facilitator quit while workers it started were running and is open again (lanes.py,
# Workers): in a message with no card attached, or inside the hand-over of the card, or inside a crash message.
# Agent-facing. {words} below are the words a worker itself is sent (CARRY_ON), and what a new worker's brief gets
# added (NEW_WORKER)
# What stopped the agent, in the words these messages use. Facilitator quit is the one real quit; any other cause is
# the clause cause_words gives for a failure the record kept (state "failed" and its reason), so the agent is never
# told Facilitator quit when its program broke or the connection dropped. The templates below hold {Cause} (the
# clause starting a sentence), {cause} (inside one), {back} (what is open again) and {stop} (what the refusal of a
# stopped worker comes from); _say fills them.
QUIT = "Facilitator quit"
# the one cause that did not stop the agent: the connection to Anthropic's server was lost while it ran workers (Claude
# Code only; Codex never comes here), which stopped them part-way, and the agent itself lived on, so what is "open
# again" is the connection, not the agent (lanes.py, Orchestrator._tell_dropped)
NETWORK_CUT = "the connection to Anthropic's server was lost"
NETWORK_WORDS = acp.CLAUDE_NETWORK_WORDS


def cause_words(reason, agent="claude"):
    """The clause that says what stopped an agent, from the reason the record kept for its failure (lanes.py
    _fail: the agent's program ended, or the agent refused a turn). A program that ended says so first, whatever
    its last words; a refused turn in words of a dropped connection says that; None or an empty reason is QUIT,
    the one real quit."""
    reason = " ".join(str(reason or "").split())
    if not reason:
        return QUIT
    found = re.match(r"the agent's program ended(?: \((exit [^)]*)\))?(?:: (.*))?$", reason, re.S)
    if found:
        why = ": ".join(part for part in found.groups() if part) or "its connection closed with no exit status"
        return "the agent's program stopped (%s)" % why
    if any(words in reason for words in NETWORK_WORDS):
        server = "OpenAI's" if agent == "codex" else "Anthropic's"
        return "the agent stopped because the connection to %s server was lost" % server
    return "the agent failed (%s)" % reason


def _say(template, cause=None):
    cause = cause or QUIT
    quit_ = cause == QUIT
    back = ("Facilitator is open again" if quit_ else "The connection is back" if cause == NETWORK_CUT
            else "Your agent is running again")
    return (template.replace("{Cause}", cause[:1].upper() + cause[1:]).replace("{cause}", cause)
            .replace("{back}", back).replace("{stop}", "the quit" if quit_ else "that stop"))


CARRY_ON_FOR = ("{Cause} while you were working, which stopped you part-way. Your last step may have run partly "
                "or not at all, so check what it did before you run it again. Then carry on with your task.")
NEW_WORKER_FOR = ("A worker on this job was stopped part-way when {cause}. Check what it left (its branch, files "
                  "and commits) and carry on from there instead of starting over.")
CUT_OFF_OPEN_FOR = ("This message is from Facilitator's operator, not from a card. {Cause} while workers you "
                    "started for card %s were running, which stopped them part-way. {back}:")
CUT_OFF_CARD_FOR = ("Also, {cause} while workers you started for this card were running, which stopped them "
                    "part-way:")
CARRY_ON = _say(CARRY_ON_FOR)
NEW_WORKER = _say(NEW_WORKER_FOR)
CUT_OFF_OPEN = _say(CUT_OFF_OPEN_FOR)
CUT_OFF_CARD = ("Facilitator also quit while workers you started for this card were running, which stopped them "
                "part-way:")
CUT_OFF_CRASH = "These workers were running when it stopped, and stopped with it:"
CUT_OFF_ITEM = {"claude": "- %s (agent ID %s)", "codex": "- %s (path %s)", "gemini": "- %s"}
CUT_OFF_NO_ID = {"claude": "- %s (its agent ID is in the result of the call that started it)",
                 "codex": "- %s (its path is in the result of the call that started it)",
                 "gemini": "- %s"}
CUT_OFF_GONE_ITEM = "- %s"
# a worker of the earlier conversation that had ended, whose result was not posted (lanes.py _gone_ended)
CUT_OFF_GONE_ENDED_ITEM = "- %s (it had already ended, and what that conversation wrote about it was not posted)"
CUT_OFF_UNNAMED = {"claude": "the workers you started for it (each one's agent ID is in the result of the call that "
                             "started it)",
                   "codex": "the workers you started for it (each one's path is in the result of the call that "
                            "started it)",
                   "gemini": "the subagents you started for it"}
CUT_OFF_RULES_FOR = {
    "claude": ("For each worker in the list:\n"
               "- If you stopped it yourself, or the person asked for it to be stopped, leave it stopped.\n"
               "- Otherwise send it this message with the SendMessage tool, with to set to its agent ID: \"%s\" "
               "It goes on in the background with its whole conversation.\n"
               "- If the message is refused, for example because the worker \"was stopped and won't be resumed\" or "
               "part of its transcript is missing, start a new worker in the background on the same job, with the "
               "brief you gave the old one and this added: \"%s\" That refusal comes from {stop}, not from a stop "
               "by the person, so do start the new worker."),
    "codex": ("For each worker in the list:\n"
              "- If you stopped it yourself, or the person asked for it to be stopped, leave it stopped.\n"
              "- Otherwise send it this message with followup_task, to its path: \"%s\" It goes on with its own "
              "thread.\n"
              "- If that fails, start a new subagent with spawn_agent on the same job, with the task you gave the old "
              "one and this added: \"%s\""),
    # a draft: agy gives a subagent no ID and has no call that carries one on, so each is started again (the
    # recording of Dec 6); only the new-worker words are used (_worker_rules)
    "gemini": ("For each worker in the list:\n"
               "- If you stopped it yourself, or the person asked for it to be stopped, leave it stopped.\n"
               "- Otherwise start a new subagent with invoke_subagent on the same job, with the brief you gave the old "
               "one and this added: \"%s\"")}
CUT_OFF_RULES = {kind: _say(text) for kind, text in CUT_OFF_RULES_FOR.items()}
CUT_OFF_END = ("End your turn once each worker is on its way. Nothing you write in answer to this message is posted, "
               "and nothing needs posting now: when a worker ends, what you write is posted on its card, as for any "
               "worker. Only if a job cannot go on at all, post on card %s yourself what happened and what is left, "
               "with the two calls the runbook gives for a reply.")
CUT_OFF_CARD_END = "When a worker ends, what you write is posted on this card, as for any worker."
# the frontmatter a worker's note starts with (a day, twice), in the messages that ask for notes
NOTE_FRONTMATTER = ("Start each note with this YAML frontmatter, and set importance to one of ultra high, very "
                    "high, high, medium, low or very low, and description to one or two plain sentences saying which "
                    "work it holds:\n\n---\ntags:\nlinks:\n  - \"[[handover]]\"\ncreated: %s\nupdated: %s\n"
                    "status: active\nimportance:\ndescription:\n---")
# what comes before the rules above (carry each on) for workers a quit cut off while this conversation's
# handoff was winding, so they were being brought to a close for it (lanes.py, Orchestrator._cut_off_handoff): the
# agent judges as it did when it was first told, carrying on only one it let run on to finish (the rules above then
# say how), and writing the note of every other one where it is not written yet, for the next conversation
CUT_OFF_HANDOFF = ("This conversation is due for a handoff, so the project's work moves to a new conversation, which "
                   "cannot reach these workers, and you were bringing them to a close for it when they stopped. "
                   "These are the notes named for them:\n\n%s\n\n"
                   "- A worker you let run on, expecting it to finish within %d minutes: you may carry it on, as "
                   "below. What you write about its result when it ends is posted on its card, as for any worker, "
                   "and the handoff doc is asked for once no worker runs.\n"
                   "- Every other worker: leave it stopped and start no new worker in its place. If its note is not "
                   "written yet, write it now from what you know of that worker's job and what it left (its branch, "
                   "files and commits), holding where its work is, what is done, what is left and the next step, so "
                   "that a fresh worker can carry on from the note alone. Leave a note that is written as it is. The "
                   "next conversation starts a fresh worker from each note, and nothing about a worker stopped this "
                   "way is posted on its card.\n\n"
                   + NOTE_FRONTMATTER +
                   "\n\nTo carry a worker on:\n%s")
CUT_OFF_HANDOFF_ITEM = "- %s, for card %s: %s (%s)"
CUT_OFF_HANDOFF_WRITTEN = "written"
CUT_OFF_HANDOFF_MISSING = "not written yet"
CUT_OFF_HANDOFF_END = ("End your turn once each worker you carry on is on its way and each other one's note is "
                       "written. Nothing you write in answer to this message is posted. The handoff doc is asked for "
                       "once no worker runs.")
CUT_OFF_HANDOFF_CARD_END = "Then answer the card as asked above."
# added for a card with a turn of the agent's still open at the quit, which the lane did not hold (the agent had
# answered the card itself and went on, or was writing what a message with no card attached asked, a worker's
# result say, which the operator would have posted)
CUT_OFF_OWN_TURN_FOR = ("A turn of yours on card %s was still open when {cause}, so it was cut off too. If in that "
                        "turn you were doing something for the card yourself, not only through a worker (writing up a "
                        "worker's result, say), finish it now as well, and post on the card what the person needs, with "
                        "the two calls the runbook gives for a reply.")
CUT_OFF_OWN_TURN = _say(CUT_OFF_OWN_TURN_FOR)
# the same, for a new conversation that cannot reach them: the one before could not be picked up again
CUT_OFF_GONE_FOR = ("This message is from Facilitator's operator, not from a card. {Cause} while workers that "
                "this project's earlier conversation started for card %s%s were running, which stopped them "
                "part-way. That conversation could not be picked up again, so you cannot reach those workers and do "
                "not have their briefs:\n\n%s\n\nCheck what each worker left (its branch, files and commits). If the "
                "card's work still needs doing, start a new worker in the background for it, with a brief made from "
                "the card's title, the worker's name and what you found, telling it to carry on from what the old "
                "worker left. Otherwise, or if you cannot tell what the job was, post on card %s what you found and "
                "ask the person what is left, with the two calls the runbook gives for a reply. Nothing you write in "
                "answer to this message is posted.")
CUT_OFF_GONE = _say(CUT_OFF_GONE_FOR)

# the same three for workers whose card is a headless ticket (the board's list of tickets no card shows, one
# for each message of the operator's own with no card attached that a worker started in), which the agent was
# not told a number for: they say it was a message with no card attached, and that nothing is posted when a
# worker ends, since a ticket has no card to post on (lanes.py, "Headless tickets"). The first two are for
# workers a quit cut off, the third for a conversation that cannot be picked up again
CUT_OFF_OPEN_NO_CARD_FOR = ("This message is from Facilitator's operator, not from a card. {Cause} while workers "
                            "you started in a message from Facilitator's operator with no card attached were "
                            "running, which stopped them part-way. {back}:")
CUT_OFF_END_NO_CARD = ("End your turn once each worker is on its way. Nothing you write in answer to this message is "
                       "posted. These workers are tied to no card the person sees, so nothing is posted when one "
                       "ends: if one is for a card, move it there with /worker-card/move once it runs again, or post "
                       "what it found on that card yourself, with the two calls the runbook gives for a reply.")
CUT_OFF_GONE_NO_CARD_FOR = ("This message is from Facilitator's operator, not from a card. {Cause} while workers that "
                            "this project's earlier conversation started in a message from Facilitator's operator "
                            "with no card attached were running, which stopped them part-way. That conversation "
                            "could not be picked up again, so you cannot reach those workers and do not have their "
                            "briefs:\n\n%s\n\nCheck what each worker left (its branch, files and commits). If the "
                            "work still needs doing, start a new worker in the background for it, with a brief made "
                            "from the worker's name and what you found, telling it to carry on from what the old "
                            "worker left. Otherwise, or if you cannot tell what the job was, post on the card it was "
                            "for what you found and ask the person what is left, with the two calls the runbook "
                            "gives for a reply. Nothing you write in answer to this message is posted.")

# the line above the first message an agent gets after its project's folder was renamed (lanes.py: the
# record's moved_from, the folder it was last told of): where the project is now, and that the old path is
# gone, for the paths earlier in its conversation too. agent-facing
MOVED_FOLDER = ("This project's folder was renamed: it is now %s. %s no longer exists, so use the new path, "
                "also for any path earlier in this conversation.")

# what the agent is told with a card handed straight back to it after its program stopped while it
# worked on it (lanes.py, a crash), and the workers that stopped with it, by name and ID
CRASH_NOTE = ("Your last turn on this card ended because the agent's program stopped (%s). Check what you "
              "already did, such as files, branches and posts, before redoing anything, then carry on.")
# the same for a turn the agent failed on with its program still there (a refused turn), and for one a network
# drop cut off, which is sent again when the connection is back (lanes.py, Lanes._wait_turn)
FAILED_NOTE = ("Your last turn on this card ended because {cause}. Check what you already did, such as files, "
               "branches and posts, before redoing anything, then carry on.")
NETWORK_NOTE = ("Your last turn on this card was cut off because the network dropped, and the connection is back. "
                "Check what you already did, such as files, branches and posts, before redoing anything, then "
                "carry on.")

# the line the first reply posted carries when the agent runs in Manual mode
MANUAL_LINE = "Auto mode is not available to this agent, so it asks before any step that needs an OK."
# the line the next reply of a project carries when a handoff that was due could not start (lanes.py,
# Orchestrator.write_handoff), with why in words, and the line the first reply of an agent that started in a new
# conversation after a switch to it carries when no handoff doc could be written for the switch (Lanes.switch_off)
NO_HANDOFF_LINE = "Facilitator could not hand this conversation off to a new one (%s), so it goes on as it is."
NO_DOC_LINE = ("Facilitator could not write a handoff doc for the switch of this project's agent (%s), so this "
               "conversation starts without one.")

# the sentence every message that asks the agent for an answer on a card ends with, the runbook's "Post only what is
# new for the person" in one line: when nothing is new, the whole answer is the phrase, which acp.Turn.last_message
# takes for a turn with no message, so nothing is posted and the card goes as a turn with no message lets it go
NOTHING_NEW = ("If you have nothing new for the person, such as a result the card already shows, answer with "
               "exactly %s and nothing else: nothing is posted." % acp.NOTHING_TO_POST)

# what an agent is told when work it started ends after its turn and nothing it wrote about it could be posted
LATE_NOTE = ("Work you started for card %s ended after the turn you started it in closed:\n%s\n\nCheck the result. "
             "What you write in answer to this message is posted on card %s, unless you post on that card yourself. "
             + NOTHING_NEW)
LATE_WORK = "- %s (%s)"
# the same, for work that ended before Facilitator quit (or the agent stopped), whose result was not posted
# (lanes.py _restore_ended): the cause, and each worker with its agent ID
LATE_RESTART_NOTE = ("This message is from Facilitator's operator, not from a card. {Cause} after work you started "
                     "for card %s ended and before what you wrote about it was posted:\n%s\n\nCheck the result: "
                     "your report on it may not be in your conversation, so look at what each worker left (its "
                     "branch, files and commits). What you write in answer to this message is posted on card %s, "
                     "unless you post on that card yourself. " + NOTHING_NEW)
LATE_RESTART_WORK = "- %s (%s; agent ID %s)"
# a pause (acp.PAUSED): Claude Code handed the worker's report back while it still waits on work of its own (lanes.py,
# _paused), so the worker has not ended yet; a stop (killed, stopped): the only stop told of is one after the worker
# handed its report back (lanes.py, _stopped)
_LATE_STOPPED = "handed back its report, then was stopped"
LATE_STATUS = {"completed": "finished", "failed": "failed",
               "paused": "handed back its report, and still waits on background work of its own",
               "killed": _LATE_STOPPED, "stopped": _LATE_STOPPED}
LATE_UNNAMED = "a step it did not name"
# the same, for work that ended with no card known for it (lanes.py _tell_unplaced): nothing the agent writes in answer
# is posted, as no card holds the message
UNPLACED_NOTE = ("Work you started ended, and Facilitator does not know which card it was for:\n%s\n\nIf it was for a "
                 "card, post what it found there yourself, with the two calls the runbook gives for a reply (/fresh, "
                 "then /reply). Nothing you write in answer to this message is posted.")
# above a message for a card sent while the agent's turns on other cards are still open (lanes.py, several messages in
# one turn): Claude Code can take them into one model turn, and only that turn's last message is posted, on its card
BUNDLE_NOTE = ("This message came while %s still open, so they can reach you in one turn. The cards in this turn, in "
               "order: %s. Your last message in the turn is posted only on card %s, the last one. Answer each other "
               "card with its own reply call (the runbook's \"Agents the operator starts\"), unless you answered it "
               "already. A card you leave unanswered comes back to you after this turn, in a turn of its own.")
# the same, for a message for a card sent while a turn of the agent's that answers no card is open, or while work of
# its own that ended may hand a report back in the same model turn (lanes.py _bundled): that turn's later words are
# the card's, and its last message is posted there, so the agent is told which card it lands on
JOINED_NOTE = ("This message came while another turn of yours was still open, so they can reach you in one turn. Your "
               "last message in the turn is posted only on card %s, this one: make it your answer to this card alone.")
JOINED_NO_CARD = ("That turn holds a message from Facilitator's operator with no card attached: what you do for it "
                  "needs no words in your last message, and what it says about nothing being posted holds only for "
                  "what you wrote before this message came.")
# (only another card's report: one for this card's own work is this card's, and a line under the card's first lines
# says when its result was held back for these words, RESULT_HELD)
JOINED_CYCLE = ("A report on work you started for another card may come into this turn too: keep it out of your last "
                "message. Post it on that card with its own reply call, or leave it, and a message about it comes "
                "after this turn.")
# under the first lines of a card, or of a message about work that ended, sent again in a turn of its own because the
# agent's turn on it ended as the next message was taken into it, and the card got no answer (lanes.py)
FOLDED_NOTE = ("This comes to you again: your turn on it ended when the next message was taken into the same turn, "
               "and card %s got no answer from you there, since only a turn's last message is posted, on its last "
               "card. Answer it now; your last message in this turn is posted on card %s. " + NOTHING_NEW)
# under the first line of a card handed over after a result for it was not posted, because the person's words came
RESULT_HELD = ("What you wrote about work you started for this card, which ended after that card's turn, was not "
               "posted, because the person wrote on the card before it could be. Answer the words below, and "
               "include that work's result in full.")

# what a conversation due for a handoff is told while workers it started still run (lanes.py, the handoff):
# the ones it expects to end soon run on; every other one writes a note to the file named for it and stops
WIND_DOWN = ("This message is from Facilitator's operator, not from a card. This conversation has used %d%% of its "
             "context window, at or above the auto-handoff threshold of %d%%, so the project's work moves to a new "
             "conversation, which cannot reach the workers you started. These workers are still running:\n\n%s\n\n"
             "%s\n\n" + NOTE_FRONTMATTER + "\n\n"
             "- In this turn, post nothing on any card, start no new worker or background command, and ask the "
             "person nothing: nothing you write here is posted. A step that needs the person's OK is asked on the "
             "project's newest free Omni ticket or a new one, and the turn waits for the answer.\n"
             "- End your turn once each worker has been told what to do. Workers still finishing or stopping go on "
             "in the background, and cards reach you again meanwhile. The handoff doc is asked for once no worker "
             "runs; going past the auto-handoff threshold until then is expected.")
WIND_DOWN_SOON = ("Bring each one to a close before the handoff:\n"
                  "- A worker you expect to finish within %d minutes: let it run. What you write about its result "
                  "when it ends is posted on its card, as for any worker.\n"
                  "- Every other worker: stop it at a clean point. Have it commit its work and write a short note "
                  "to the note file listed for it above, holding where its work is (branch and files), what is "
                  "done, what is left and the next step, so that a fresh worker can carry on from the note alone. "
                  "Then stop it. Nothing about a worker stopped this way is posted on its card.")
WIND_DOWN_LATE = ("These workers were given %d minutes to finish and are still running. Stop each one now at a clean "
                  "point: have it commit its work and write a short note to the note file listed for it above, "
                  "holding where its work is (branch and files), what is done, what is left and the next step, so "
                  "that a fresh worker can carry on from the note alone. Then stop it. Nothing about a worker "
                  "stopped this way is posted on its card.")
# a stop now said again (each HANDOFF_FINISH after the last, for as long as they run): the facts, and the agent sees
# to each, since one may be doing just what it was asked, its commit or its note
WIND_DOWN_AGAIN = ("These workers were asked to stop %d minutes ago and are still running, so the handoff doc still "
                   "waits for them. Check on each one: one still committing its work or writing its note to the note "
                   "file listed for it above can finish that; stop any other one at a clean point, with its work "
                   "committed and a short note written to that file, holding where its work is (branch and files), "
                   "what is done, what is left and the next step, so that a fresh worker can carry on from the note "
                   "alone. Nothing about a worker stopped this way is posted on its card.")
WIND_DOWN_WORKER = "- %s, started for card %s: note to %s"
# what a conversation due for a handoff is told while background work of its own still runs and nothing else of it does
# (lanes.py, Orchestrator._tell_background): the new conversation cannot reach it, and the handoff doc is asked for
# once none of it runs. The agent decides what to stop, and what a long-running one is still needed for
BACKGROUND = ("This message is from Facilitator's operator, not from a card. This conversation has used %d%% of its "
              "context window, at or above the auto-handoff threshold of %d%%, so the project's work moves to a new "
              "conversation, which cannot reach what runs in the background here. The handoff doc is asked for once "
              "none of it runs, and these are still running:\n\n%s\n\n"
              "%s\n\n"
              "- In this turn, post nothing on any card, start no new worker or background command, and ask the "
              "person nothing: nothing you write here is posted. A step that needs the person's OK is asked on the "
              "project's newest free Omni ticket or a new one, and the turn waits for the answer.\n"
              "- End your turn once each one has been dealt with. Cards reach you again meanwhile, and Facilitator "
              "asks for the doc once nothing of yours runs; going past the auto-handoff threshold until then is "
              "expected.")
BACKGROUND_SOON = ("Bring each one to a close before the handoff:\n"
                   "- One you expect to end within %d minutes: let it run.\n"
                   "- Every other one: stop it, a background command or monitor with the tool that stops a "
                   "background task (its ID is above), and a process with no ID by ending it. If you still need what "
                   "it was doing or watching, take note of where that stands first, for the handoff doc.")
BACKGROUND_LATE = ("These were given %d minutes to end and are still running. Stop each one now, a background "
                   "command or monitor with the tool that stops a background task (its ID is above), and a process "
                   "with no ID by ending it. If you still need what it was doing or watching, take note of where that "
                   "stands first, for the handoff doc.")
# the same, said again (as WIND_DOWN_AGAIN)
BACKGROUND_AGAIN = ("These were asked to stop %d minutes ago and are still running, so the handoff doc still waits "
                    "for them. Check on each one: one that did not stop with the tool that stops a background task "
                    "(its ID is above) may need its process ended, and one you still need holds the handoff until it "
                    "ends. If you still need what one was doing or watching, take note of where that stands first, "
                    "for the handoff doc.")
# the same for a conversation whose handoff doc is kept already (lanes.py, Orchestrator._tell_background): it ends for the
# new conversation once none of it runs, so nothing waits to be noted for the doc
BACKGROUND_KEPT = ("This message is from Facilitator's operator, not from a card. This conversation's handoff doc is "
                   "written, and the project's work moves to a new conversation, which cannot reach what runs in the "
                   "background here. This conversation ends for the new one once none of it runs, and these are still "
                   "running:\n\n%s\n\n"
                   "%s\n\n"
                   "- In this turn, post nothing on any card, start no new worker or background command, and ask the "
                   "person nothing: nothing you write here is posted.\n"
                   "- End your turn once each one has been dealt with. Facilitator ends this conversation once nothing "
                   "of yours runs; going on until then is expected.")
BACKGROUND_KEPT_SOON = ("Bring each one to a close before this conversation ends:\n"
                        "- One you expect to end within %d minutes: let it run.\n"
                        "- Every other one: stop it, a background command or monitor with the tool that stops a "
                        "background task (its ID is above), and a process with no ID by ending it.")
BACKGROUND_KEPT_LATE = ("These were given %d minutes to end and are still running. Stop each one now, a background "
                        "command or monitor with the tool that stops a background task (its ID is above), and a process "
                        "with no ID by ending it.")
BACKGROUND_KEPT_AGAIN = ("These were asked to stop %d minutes ago and are still running, so this conversation still "
                         "cannot end. Check on each one: one that did not stop with the tool that stops a background "
                         "task (its ID is above) may need its process ended.")
BACKGROUND_TASK = '- "%s" (a background command or monitor of yours, task ID %s)'
BACKGROUND_CALL = '- %s (a tool call of yours that is still open, ID %s, started %s)'
BACKGROUND_PROCESS = '- process %s, started %s: %s, run by %s'
BACKGROUND_MORE = "- and %d more"
# added to the handoff doc's message when workers stopped for the handoff left notes
HANDOFF_NOTES = ("\n\nWorkers you stopped for this handoff left these notes. Name each in the doc with its card, and "
                 "say that the next conversation starts a fresh worker from each note:\n%s")
HANDOFF_NOTES_ITEM = "- %s, for card %s: %s"
# a worker stopped for the handoff that left no note: it is named too, so the next conversation hears of it
HANDOFF_NO_NOTE = ("\n\nWorkers you stopped for this handoff were stopped before they wrote a note. Name each in the "
                   "doc with its card, and say that the next conversation starts a fresh worker for its work from the "
                   "card and from what the worker left (its branch, files and commits):\n%s")
HANDOFF_NO_NOTE_ITEM = "- %s, for card %s"
UNKNOWN_CARD = "not known"      # in place of a card id, for a worker whose card the operator could not tell

# the line of that message that tells the writer its code name (agent_names.py)
HANDOFF_NAME = ("Your code name is %s. Name yourself by it as the author in the doc's description, and name earlier "
                "conversations and workers by their code names (a worker's begins with its conversation's, as in "
                "claude-opus-5-5-xhigh-irm-15-1/claude-sonnet-5-5-xhigh-irm-15-2).")

# what the writer is told of the project's earlier handoff docs: the new conversation is given the one doc, not them
# (SEPARATE_OPENING says the first half, as SEPARATE_SOURCES names where they are)
HANDOFF_EARLIER = ("It is not given the project's earlier handoff docs either; they stay in the handoffs folder, which "
                   "handover.md lists.")

# what a conversation is asked in the operator's own turn to write its handoff doc (lanes.py, the handoff
# turn): Facilitator's handoff instructions (handoff-instructions.md, in the operator's own folder) are followed
# to write the doc, into the one file the operator names in the project's
# handoffs folder, with the person's frontmatter linking the folder's list of docs ([[handover]]). The turn
# has an opening, which says why (HANDOFF_OPENING for a conversation due for a handoff, SWITCH_OPENING for one
# the person's pick of the other agent moves), then, for a conversation with a code name, HANDOFF_NAME, then
# the body, the same for both (HANDOFF_BODY)
HANDOFF_OPENING = ("This message is from Facilitator's operator, not from a card. This conversation has used %d%% of "
                   "its context window, at or above the auto-handoff threshold of %d%%, so the project's work moves "
                   "to a new conversation, which starts from the handoff doc you write now. The new conversation "
                   "receives the doc in its first message, beside the project's cards, and knows nothing else of "
                   "this conversation. " + HANDOFF_EARLIER + "\n\n")
SWITCH_OPENING = ("This message is from Facilitator's operator, not from a card. The person switched this project's "
                  "agent to %s in Facilitator's Settings, so the project's work moves to a new conversation on %s, "
                  "which starts from the handoff doc you write now. The new conversation receives the doc in its "
                  "first message, beside the project's cards, and knows nothing else of this conversation. "
                  + HANDOFF_EARLIER + "\n\n")
HANDOFF_RUN = ("Follow Facilitator's handoff instructions, which are in the file %s, to write the doc. Read that "
               "file first: it is Facilitator's own and is not a skill, so no skill of yours stands in for it. "
               "Write the doc to exactly this file, in this project's own handoffs folder, which Facilitator keeps "
               "for the project's handoff docs and which you can write in:\n\n%s\n\n")
# the rules for the one file and its frontmatter, which the separate agent's message (separate_text) keeps as they are
HANDOFF_FILE = ("- Write that one file. It does not exist yet; do not choose another name or folder.\n"
                "- Start the doc with this YAML frontmatter. "
                "Keep \"[[handover]]\" in its links: handover.md, in the same folder, lists the project's handoff "
                "docs, and the operator adds this doc to it. Add a link in the same form for each other file the "
                "doc is directly about. Set importance to one of ultra high, very high, high, medium, low or very "
                "low, and description to one or two plain sentences saying what the doc covers.\n\n"
                "---\ntags:\nlinks:\n  - \"[[handover]]\"\ncreated: %s\nupdated: %s\nstatus: complete\n"
                "importance:\ndescription:\n---\n\n")
HANDOFF_TAIL = ("- In this turn, post nothing on any card, start no worker or background command, and ask the "
                "person nothing: nothing you write here is posted. A step that needs the person's OK is asked on the "
                "project's newest free Omni ticket or a new one, and the turn waits for the answer.\n"
                "- Where Facilitator's handoff instructions, or anything you read for them, say to ask the person "
                "(the frontmatter's importance, for one), make the choice yourself and write it into the doc; "
                "never ask.\n"
                "- Once the doc is written and checked, end your turn with its path as your last message.")
HANDOFF_BODY = HANDOFF_RUN + HANDOFF_FILE + HANDOFF_TAIL
# a conversation due for a handoff is asked: its opening, the line that gives it its code name (%s, empty when
# it has none), the body's first part, the lessons file's part (%s, empty when none is given: _lessons_part), then the
# rest of the body
HANDOFF_NOTE = HANDOFF_OPENING + "%s" + HANDOFF_RUN + "%s" + HANDOFF_FILE + HANDOFF_TAIL

# the project's lessons file (lessons.md in its handoffs folder, which the agent keeps up to date each time the person
# corrects it or complains about how it works): a lesson is the person's complaint understood with its intent, not
# their words. It is given in the first message of a new conversation (LESSONS_STANDING, LESSONS_NONE) and in a handoff
# request (LESSONS_GIVEN, LESSONS_NONE_YET, LESSONS_SEPARATE_ADD); the operator never cuts or refuses its text
LESSONS_WORDS = 1000          # the most words the lessons file holds (the agent keeps to it; the operator cuts nothing)
LESSONS_OVER = ("The file is over the 1,000-word cap: merge lessons that say the same thing and shorten it first, "
                "then delete the one least likely to matter again.")
LESSONS_RULE = ("A lesson is what the person was complaining about or asking for, understood properly with the intent "
                "behind their words, and how to work from now on: not a copy of their words, and never about where "
                "the work stands. ")
LESSONS_KEEP = ("Each time the person corrects you or complains about how you work, revise the file right then: add "
                "the lesson, merge lessons that say the same thing, delete one that is stale, and keep it at or "
                "under 1,000 words. ")
LESSONS_WINS = "Where a lesson and a note you keep for yourself disagree, the lesson is right."
# the end of a new conversation's first message, after the handoff doc (if any) and before the first card; it says
# what a lesson is too, since the agent revises the file all through the conversation, not only at a handoff
LESSONS_STANDING = ("These are this project's standing lessons for the whole conversation, from the lessons file "
                    "%(path)s (%(words)s). " + LESSONS_RULE + LESSONS_KEEP + "%(over)s" + LESSONS_WINS + "\n\n%(text)s")
LESSONS_NONE = ("This project has no lessons file yet. The first time the person corrects you or complains about how "
                "you work, make it at %(path)s, headed \"## Lessons\". " + LESSONS_RULE + "Keep it at or under "
                "1,000 words and revise it each time the person corrects you again. " + LESSONS_WINS)
# in a handoff request, after the line naming the doc's file and before the rules for it
LESSONS_GIVEN = ("This project's lessons file, which you can write in, is %(path)s. It holds %(words)s; its text "
                 "follows. Before writing the doc, bring it up to date from this conversation as Facilitator's "
                 "handoff instructions say.%(over)s%(extra)s\n\n----- the lessons file begins -----\n%(text)s\n"
                 "----- the lessons file ends -----\n\n")
LESSONS_NONE_YET = ("This project has no lessons file yet. Before writing the doc, make it at %(path)s from this "
                    "conversation as Facilitator's handoff instructions say.%(extra)s\n\n")
LESSONS_SEPARATE_ADD = (" You may also revise the lessons file, as the one file besides the doc that you change. You "
                        "were not in that conversation, so add a lesson only where the conversation shows it.")

# what a separate agent is asked in the operator's own message (lanes.py, _Helper.write_doc): the old conversation
# could not write its own doc because its plan's usage limit is reached, so an agent of the other kind, started only for
# this, writes it from the old conversation as the old agent's program read it back into a file. The one file and its
# frontmatter are the handoff turn's (HANDOFF_FILE); the rest is its own. The doc's path and the conversation file's
# each sit alone on a line; the doc the old agent left half written (SEPARATE_PARTIAL) is named inside a sentence
SEPARATE_OPENING = ("This message is from Facilitator's operator, not from a card. The person switched this project's "
                    "agent from %(old_label)s to %(new_label)s in Facilitator's Settings. The %(old_label)s "
                    "conversation that worked on this project, %(old_name)s, could not write its own handoff doc, "
                    "because its %(old_plan)s plan's usage limit is reached (%(old_label)s said: \"%(words)s\"). "
                    "You are a separate %(new_label)s agent, started only to write that doc in its place, and you "
                    "were not in that conversation. A new %(new_label)s conversation takes the project's work over: "
                    "it receives the doc you write in its first message, beside the project's cards, and knows "
                    "nothing else of %(old_name)s. It is not given the project's earlier handoff docs either.\n\n"
                    "%(old_label)s read the conversation back from its saved file into this file, oldest first, with "
                    "the newest part at the end (%(size)d bytes in %(lines)d lines):\n\n%(transcript)s\n\n")
SEPARATE_SOURCES = ("Its last message is the operator's request that %(old_name)s write this doc, which the plan's "
                    "limit stopped. %(partial)sEarlier handoff docs of this project are in the same folder, listed in "
                    "handover.md; if the conversation began from one, its first message holds it. That file, the "
                    "earlier docs and the project's own files are your only sources: read as much of the "
                    "conversation as you need, from the end back, to know where the work stands.\n\n")
SEPARATE_PARTIAL = ("It had started writing its doc in %s before its plan ran out; that file may be unfinished, and "
                    "you may use what it holds. ")
SEPARATE_RUN = ("Follow Facilitator's handoff instructions, which are in the file %(instructions)s, on what you "
                "read. Read that file first: it is Facilitator's own and is not a skill, so no skill of yours stands "
                "in for it. Write the doc to exactly this file, in this project's own handoffs folder, which you can "
                "write in:\n\n%(path)s\n\n")
SEPARATE_RULES = ("- The doc is %(old_name)s's handoff: name %(old_name)s as the conversation it hands on, and name "
                  "earlier conversations and workers by the code names it uses. In the description, say that a "
                  "separate %(new_label)s agent wrote it from the saved conversation because the %(old_plan)s "
                  "plan's usage limit was reached.\n"
                  "- Write only what the conversation or the project's files show. Never write that the person "
                  "approved, decided or asked for something the conversation does not show them saying; where "
                  "something is unclear, say so in the doc.\n"
                  "- In this turn, change no file but the doc, post nothing on any card, start no worker or "
                  "background command, and ask the person nothing: no one can answer you here, and a request for an "
                  "OK is refused. Where Facilitator's handoff instructions, or anything you read for them, say to ask "
                  "the person, make the choice yourself and write it into the doc.\n"
                  "- Once the doc is written and checked, end your turn with its path as your last message.")

# the one reply a card gets when both plans are used up during a switch (Lanes._elsewhere_doc): the old agent's plan and
# the other agent's, then the other agent's name. The words are the person's, approved as written
BOTH_PLANS_OUT = ("Your %s and %s plans have both reached their usage limits, so this project can't switch to %s "
                  "yet. Send a new message on the card once either limit resets, and Facilitator will try again.")

# a request for the person's OK, as the card shows it
ASK_HEADER = "%s asks before going on: %s"
ASK_CLOSING = "Reply with a number, or write what to do instead."
NO_TITLE = "a step it did not name"
# the lines for steps auto mode blocked
BLOCKED_LINE = "Auto mode blocked a step: %s (%s)."
BLOCKED_BARE = "Auto mode blocked a step: %s."
BLOCKED_MORE = "Auto mode blocked %d more steps."
BLOCKED_ONE_MORE = "Auto mode blocked 1 more step."

# the tools whose requests are asked as text, not as the Stopped box: plan approval and entering plan mode
# (the Claude agent's names, and the kind its calls for them carry)
PLAN_TOOLS = ("ExitPlanMode", "EnterPlanMode", "switch_mode")
BOX_BUTTONS = ("allow", "another")      # the via of the two buttons of the Stopped box ("Allow it", "Ask for another way")

# what the agent is told with a card whose message answers a request of its own
ANSWERED_NOTE = ("This message answers your request for permission for the step \"%s\": the person picked option %d, "
                 "\"%s\", and that answer was passed to you. Your reply to this message is posted on this card.")
ANOTHER_WAY_NOTE = ("This message answers your request for permission for the step \"%s\": the person chose \"Ask "
                    "for another way\", so the step did not run. Do what it was for another way, or say why there "
                    "is none.")
ENDED_NOTE = ("Your earlier request for permission on this card had ended before this message came (the operator "
              "restarted, or the request was withdrawn), so the step it asked about did not run. The message above "
              "was sent in answer to it: \"Allow it\" means the person allowed the step, \"Ask for another way\" "
              "means they want it done another way, and a number names one of the options in the order you offered "
              "them. Run the step again if the person allowed it.")

# the reply a card gets when its project's agent cannot start (lanes.py): the
# folder refused, the program that did not get as far as listening, and the line
# for a failure the next try may get past. The other reasons are agents.py's
START_FOLDER = "No agent can start in this project's folder, %s: %s."
START_STOPPED = "%s did not start: %s"
# a DRAFT for the final words: the reply when the agent says it is not signed in (agy's "Authentication
# required"), whatever sign-in Facilitator comes to offer
SIGNED_OUT = "%s is not signed in. Sign in to it (in Terminal: agy), then send a new message on the card."
START_AGAIN = "The next message or reminder on this project tries again."
START_SHORT = 240       # characters of the reason the shorter reply keeps, for a board that turned the first down

WAIT_ROUTE = "/wait"     # the listen call, which Board.cut can end early
OMNI = re.compile(r"Omni Ticket #([1-9][0-9]*)")
OMNI_ASKED = "Omni ticket"      # the title /create turns into the lane's next Omni ticket
# a board's proof that it holds its key (board_proof): a SHA-256 HMAC in lowercase hex. Anything
# else proves nothing and is never handed to compare_digest, which raises on a character past ASCII
BOARD_PROOF_SHAPE = re.compile(r"[0-9a-f]{64}")
NOT_PROVED = "the board on this port could not show it is yours"
NOT_KEPT = "the board closed the connection after showing it is yours"
PROOF_TIMEOUT = 5       # seconds a board has to answer the question of its proof
DOWNLOAD_PIECE = 64 * 1024      # bytes of a download read, hashed and written at a time (Board.download)
DOWNLOAD_ANSWER = 64 * 1024     # most bytes of an answer that is not a file (a refusal's few words) that download reads
MARKDOWN = re.compile(r"([\\`*_\[\]~|])")      # what the card's markdown would read as marks


class BoardError(Exception):
    """The board did not answer, or answered something the operator cannot go on from."""


class Refused(BoardError):
    """The board answered, and turned down what was posted."""


class Cut(BoardError):
    """The call was cut on purpose (Board.cut): the next one may go ahead."""


class Unsealed(BoardError):
    """The board's answer could not be checked as the board's (no seal, or a
    wrong one); status is the status it came with, which nothing is done on
    but a call that is only for show (typing)."""

    def __init__(self, words, status):
        super().__init__(words)
        self.status = status


class TooBig(BoardError):
    """The board's answer was larger than the most it may be (Board.download)."""


class TooSlow(BoardError):
    """The board's answer did not finish within the time it had (Board.download)."""


class Board:
    """The board on its own port, or on a paired server its agent door
    (door.py). base and key_file may each be a function returning the current
    one, for a board that can move to another port or make a new key while the
    operator runs. seal_file, when given, is the file of the key the operator
    shares with the board: every answer must then carry the board's seal.
    headers are sent with every call besides (on a server, its id)."""

    def __init__(self, base, key_file, seal_file=None, headers=None):
        self._base = base
        self._key_file = key_file
        self._seal_file = seal_file
        self._headers = dict(headers or {})
        self._calls = {}                # connection -> the route it calls
        self._cut = set()               # the connections cut on purpose (cut)
        self._lock = threading.Lock()
        self.aborted = False

    def _key(self):
        path = self._key_file() if callable(self._key_file) else self._key_file
        try:
            with open(str(path)) as held:
                key = held.read().strip()
        except OSError:
            raise BoardError("the board's key file cannot be read")
        if not key:
            raise BoardError("the board's key file is empty")
        return key

    def call(self, method, route, query=None, body=None, timeout=30):
        """(status, answer) for one call: answer is the JSON the board sent, or None.
        The board makes a new key at every start, so a key read an instant
        before one is turned away with a 401 (unsealed, when the call is
        sealed): the file is read again and, when it holds another key, the
        call is made once more with it."""
        if self.aborted:
            raise BoardError("the board is no longer called")
        key = self._key()
        try:
            status, answer = self._send(method, route, query, body, timeout, key)
        except Unsealed as turned_away:
            newer = self._newer(key) if turned_away.status == 401 else None
            if newer is None:
                raise
            return self._send(method, route, query, body, timeout, newer)
        if status == 401:
            newer = self._newer(key)
            if newer is not None:
                return self._send(method, route, query, body, timeout, newer)
        return status, answer

    # whether a call turned away is made again with a key read anew, and whether the
    # key goes only to a board that proves, on the call's own connection, that it
    # holds it (_prove); a board through a server's door joins for a new key itself
    # and sends its lane's key, which the door's seal checks (door.DoorBoard)
    _renews = True
    _proves = True

    def _prove(self, conn, port, key):
        """Ask the board on this connection, which nothing has been sent on, for
        its proof that it holds the key, and return the key to send on it: this
        one, or the one the file holds now when that is the key the board
        proved. Asked at every call, never remembered: a call with a new nonce
        and no key is answered with the key's HMAC over the port and the nonce,
        and the connection is the one the call then goes on, which a program that
        took the port after an earlier proof, or one that passes the question on
        to the board, never is. A BoardError when the answer gives no proof, a
        proof that is not the key's, or one of the wrong shape (it proves
        nothing); the call is then not sent, whatever any lock file says."""
        nonce = new_nonce()
        conn.connect()
        # a connection the board closed after its answer is not opened again: the key
        # goes only to the connection the proof came on
        conn.auto_open = 0
        conn.request("GET", "/state", headers={BOARD_NONCE_HEADER: nonce})
        response = conn.getresponse()
        response.read()
        given = response.getheader(BOARD_PROOF_HEADER)
        if given is not None and BOARD_PROOF_SHAPE.fullmatch(given.strip()):
            # the file read again, since a board that has just made a new key is the one that answered
            for candidate in dict.fromkeys((key, self._read_key())):
                if candidate and hmac.compare_digest(given.strip(), board_proof(candidate, port, nonce)):
                    if conn.sock is None:
                        raise BoardError(NOT_KEPT)      # nothing is sent on a connection it ended
                    return candidate
        raise BoardError(NOT_PROVED)

    def _read_key(self):
        try:
            return self._key()
        except BoardError:
            return None

    def _newer(self, sent):
        """The key the file holds now when it is not the one just sent, else None."""
        if not self._renews:
            return None
        try:
            key = self._key()
        except BoardError:
            return None
        return key if key != sent else None

    def _request(self, method, route, query, body, timeout, key):
        """The start of one call carrying this key: (conn, response, path, secret, nonce), the board's
        answer begun and its body not yet read. The key is sent only on a connection whose other end has
        just proved it holds a key (_prove) when this board asks for that: the call is the second request
        on the connection the question was the first on. path is the path and query as sent, which the
        board's seal covers; secret and nonce are those the seal is checked with (None when this board
        seals nothing). The caller reads the answer and, in its own finally, calls _done(conn). A call
        that fails here is done with already."""
        if self.aborted:
            raise BoardError("the board is no longer called")
        base = self._base() if callable(self._base) else self._base
        where = urllib.parse.urlsplit(base)
        port = where.port or (443 if where.scheme == "https" else 80)
        path = route + ("?" + urllib.parse.urlencode(query) if query else "")
        headers = {**self._headers, "Authorization": "Bearer " + key}
        secret = nonce = None
        if self._seal_file is not None:
            secret = read_secret(self._seal_file)
            if not secret:
                raise BoardError("the operator's key file cannot be read")
            nonce = headers[NONCE_HEADER] = new_nonce()
        # http.client never reads a proxy from the environment: one named in this
        # account's settings would be handed the key
        proving = self._proves
        wait = min(timeout, PROOF_TIMEOUT) if proving else timeout
        if where.scheme == "https":
            conn = http.client.HTTPSConnection(where.hostname, port, timeout=wait)
        else:
            conn = http.client.HTTPConnection(where.hostname, port, timeout=wait)
        with self._lock:
            self._calls[conn] = route
        begun = False
        try:
            if proving:
                headers["Authorization"] = "Bearer " + self._prove(conn, port, key)
                proving = False
                conn.sock.settimeout(timeout)
            conn.request(method, path, body=body, headers=headers)
            response = conn.getresponse()
            begun = True
        except (OSError, http.client.HTTPException, ValueError):
            lost = self._lost(conn, route)
            if proving and not isinstance(lost, Cut):
                raise BoardError(NOT_PROVED)    # nothing answered the question: nothing was sent
            raise lost
        finally:
            if not begun:
                self._done(conn)
        return conn, response, path, secret, nonce

    def _lost(self, conn, route):
        """The error for a call whose connection failed: Cut when it was cut on purpose (cut), else
        that the board did not answer."""
        with self._lock:
            cut = conn in self._cut
        if cut:
            return Cut("the call to %s was cut" % route)
        return BoardError("the board did not answer %s" % route)

    def _done(self, conn):
        """A call's end: it can no longer be cut, and its connection is closed."""
        with self._lock:
            self._calls.pop(conn, None)
            self._cut.discard(conn)
        conn.close()

    def _send(self, method, route, query, body, timeout, key):
        """One call carrying this key: (status, answer), the whole answer read and its seal checked
        (_request says how the call is made)."""
        conn, response, path, secret, nonce = self._request(method, route, query, body, timeout, key)
        try:
            try:
                raw, status = response.read(), response.status
                seal = response.getheader(SEAL_HEADER)
            except (OSError, http.client.HTTPException, ValueError):
                raise self._lost(conn, route)
        finally:
            self._done(conn)
        if secret is not None and not sealed(secret, nonce, method, path, status, raw, seal):
            raise Unsealed("an answer to %s could not be checked as your board's" % route, status)
        try:
            return status, json.loads(raw)
        except ValueError:
            return status, None

    def download(self, route, query, dest, most, stall=60, total=600):
        """GET route into the new file dest, and give the status. Only a 200 writes dest, which is made
        for this account alone (0600, never through a link, and not at all when something is already
        there) and holds the answer's body whole. Any failure after dest was made deletes it before it
        raises, so a file here is a whole, checked one.

        Nothing is held in memory but a piece at a time (DOWNLOAD_PIECE): the body is hashed as it is
        written, and the board's seal, which covers the body through its SHA-256 (board.sealed_digest),
        is checked at the end, so a file that is not the board's is thrown away. An answer that is not a
        file (a refusal) is read to the end, at most DOWNLOAD_ANSWER bytes, and its seal checked as any
        call's is. Unsealed when a seal does not check; TooBig when the body is, or says it is, larger
        than most bytes (nothing is written for a body that says so); TooSlow when it is not whole
        within total seconds from the start; BoardError when the board does not answer, no data comes
        for stall seconds (each wait of the connection is that long) or the connection ends before the
        body does. Cut and abort end a download as they end any call. A 401 is met as call meets it: the
        key file read again once, and the download made once more when it holds another key."""
        if self.aborted:
            raise BoardError("the board is no longer called")
        deadline = time.monotonic() + total
        key = self._key()
        try:
            status = self._fetch(route, query, dest, most, stall, deadline, key)
        except Unsealed as turned_away:
            newer = self._newer(key) if turned_away.status == 401 else None
            if newer is None:
                raise
            return self._fetch(route, query, dest, most, stall, deadline, newer)
        if status == 401:
            newer = self._newer(key)
            if newer is not None:
                return self._fetch(route, query, dest, most, stall, deadline, newer)
        return status

    def _fetch(self, route, query, dest, most, stall, deadline, key):
        """One try of download carrying this key: the status."""
        if time.monotonic() > deadline:
            raise TooSlow("the board's answer to %s did not finish within the time it had" % route)
        conn, response, path, secret, nonce = self._request("GET", route, query, None, stall, key)
        written = False
        try:
            status, seal = response.status, response.getheader(SEAL_HEADER)
            if status == 200:
                digest = self._to_file(conn, response, route, dest, most, deadline)
                written = True
            else:
                try:
                    raw = response.read(DOWNLOAD_ANSWER + 1)
                except (OSError, http.client.HTTPException, ValueError):
                    raise self._lost(conn, route)
                if len(raw) > DOWNLOAD_ANSWER:
                    raise BoardError("too long an answer to %s" % route)
                digest = hashlib.sha256(raw).hexdigest()
        finally:
            self._done(conn)
        if secret is not None and not sealed_digest(secret, nonce, "GET", path, status, digest, seal):
            if written:
                _remove(dest)
            raise Unsealed("an answer to %s could not be checked as your board's" % route, status)
        return status

    def _to_file(self, conn, response, route, dest, most, deadline):
        """The body of a 200 written to dest, and its SHA-256 (hex). dest is deleted when this raises."""
        length = response.getheader("Content-Length")
        declared = int(length) if length is not None and re.fullmatch(r"[0-9]{1,18}", length.strip()) else None
        if declared is not None and declared > most:
            raise TooBig("the board's answer to %s was larger than the most it may be" % route)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
        out = os.fdopen(os.open(dest, flags, 0o600), "wb")      # an OSError here made no file: nothing to delete
        try:
            with out:
                os.fchmod(out.fileno(), 0o600)
                digest, count = hashlib.sha256(), 0
                while True:
                    try:
                        piece = response.read1(DOWNLOAD_PIECE)      # one read of the connection, so a silent one ends
                    except (OSError, http.client.HTTPException, ValueError):
                        raise self._lost(conn, route)
                    if not piece:
                        break
                    count += len(piece)
                    if count > most:
                        raise TooBig("the board's answer to %s was larger than the most it may be" % route)
                    digest.update(piece)
                    out.write(piece)
                    if time.monotonic() > deadline:
                        raise TooSlow("the board's answer to %s did not finish within the time it had" % route)
                if declared is not None and count != declared:
                    raise self._lost(conn, route)       # the connection ended before the body did
        except BaseException:
            _remove(dest)
            raise
        return digest.hexdigest()

    def abort(self):
        """No more calls, and the ones open now are cut: a listen call that
        would otherwise sit for the rest of its wait ends at once."""
        self.aborted = True
        with self._lock:
            held = list(self._calls)
        self._shut(held)

    def cut(self, route):
        """Cut the calls to route open now, as abort does, but go on calling:
        a listen call (WAIT_ROUTE) ends at once with Cut, and the next one is
        made as usual."""
        with self._lock:
            held = [conn for conn, called in self._calls.items() if called == route]
            self._cut.update(held)
        self._shut(held)

    @staticmethod
    def _shut(held):
        for conn in held:
            sock = conn.sock
            if sock is not None:
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass


def _remove(path):
    """A file taken away if it is there."""
    try:
        os.remove(path)
    except OSError:
        pass


def _who(by, agent):
    if by == "agent":
        return "an agent (%s) sending for the person" % agent if agent else "an agent sending for the person"
    return "the person"


def _count(n, word):
    return "%d %s%s" % (n, word, "" if n == 1 else "s")


def ago(seconds):
    """How long ago, in plain words: under a minute, then minutes, then hours
    and minutes under a day, then days and hours."""
    minutes = max(0, int(seconds)) // 60
    if minutes < 1:
        return "under a minute ago"
    if minutes < 60:
        return _count(minutes, "minute") + " ago"
    hours, minutes = divmod(minutes, 60)
    if hours < 24:
        return _count(hours, "hour") + (" and " + _count(minutes, "minute") if minutes else "") + " ago"
    days, hours = divmod(hours, 24)
    return _count(days, "day") + (" and " + _count(hours, "hour") if hours else "") + " ago"


def _stamp(value):
    """value when it is a time the board gave, else None."""
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0 else None


def _messages(texts, vias, bys, agents, stamps=(), now=None):
    lines = []
    for i, text in enumerate(texts):
        via = vias[i] if i < len(vias) else None
        by = bys[i] if i < len(bys) else None
        agent = agents[i] if i < len(agents) else None
        sent = _stamp(stamps[i]) if i < len(stamps) else None
        marks = [m for m in (VIA_WORDS.get(via), SENT_WORDS % ago(now - sent) if sent else None) if m]
        lines.append("Message from %s%s:\n%s" % (_who(by, agent), "".join(", " + m for m in marks), text))
    return "\n\n".join(lines)


def catch_up_line(claim, now):
    """The line under a card's first line (under NAME_IT when the board named
    the card) with what the board knows about time on the card (SAID_LINE and
    the rest): when the person last wrote before these messages and the
    replies since, else when the last reply was, when they last opened the
    card with unread replies, and how many are unread still. '' when the
    board gave none of it."""
    parts = []
    said, last = _stamp(claim.get("said_ts")), _stamp(claim.get("last_reply_ts"))
    since = claim.get("replies_since")
    if said and isinstance(since, int) and not isinstance(since, bool):
        parts.append(SAID_LINE % ago(now - said))
        when = ago(now - last) if last else None
        if since <= 0:
            parts.append(SINCE_NONE)
        elif since == 1:
            parts.append(SINCE_ONE % (", " + when if when else ""))
        else:
            parts.append(SINCE_MANY % (since, ", the last one " + when if when else ""))
    elif last:
        parts.append(LAST_REPLY_LINE % ago(now - last))
    opened, new = _stamp(claim.get("opened_ts")), claim.get("opened_new")
    if opened and isinstance(new, int) and not isinstance(new, bool) and new > 0:
        before = _stamp(claim.get("opened_before_ts"))
        parts.append(OPENED_LINE % (ago(now - opened), new) + (OPENED_BEFORE % ago(now - before) if before else "")
                     + ".")
    unread = claim.get("unread")
    if isinstance(unread, int) and not isinstance(unread, bool) and unread > 0:
        parts.append(UNREAD_ONE if unread == 1 else UNREAD_MANY % unread)
    return " ".join(parts)


def _widget_messages(entries):
    """Each message typed in the card's widget (widget_messages), marked as typed
    there, with the widget's name and the item it is about, which an answer in
    the widget names."""
    parts = []
    for entry in entries:
        if not isinstance(entry, dict) or not entry.get("text"):
            continue
        mark = "Message typed in the card's widget"
        if entry.get("widget"):
            mark += " " + json.dumps(str(entry["widget"]))
        if entry.get("about"):
            mark += ", about item " + json.dumps(str(entry["about"]))
        parts.append("%s:\n%s" % (mark, entry["text"]))
    return "\n\n".join(parts)


def _detail(value):
    if value is None:
        return "none"
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, dict):
        return ", ".join("%s %s" % (name, _detail(inner)) for name, inner in value.items())
    return str(value)


def _reminders(entries):
    """Each reminder or follow-up that went off on the card (reminder_messages),
    marked as the board's and not the person's: the line the board wrote about
    it, its words, and every detail beside them."""
    parts = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        lines = ["%s from the board, not the person's words:" % ("Follow-up" if entry.get("followUp") else "Reminder")]
        if entry.get("line"):
            lines.append(entry["line"])
        lines.append(entry.get("text") or "")
        details = "; ".join("%s: %s" % (name, _detail(value)) for name, value in entry.items()
                            if name not in REMINDER_SHOWN)
        if details:
            lines.append("Details: " + details)
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def _named(filed):
    """filed (the section the board names for a card, in a claim, a check for new
    words or the answer to a post) when it is one the operator knows, else None."""
    return filed if isinstance(filed, str) and filed in FILED_SECTIONS else None


def _filed(card, filed):
    """The line that says the person put the card in a section after writing to it
    (filed), and that it stays there, with the call that brings it back to Doing,
    or nothing when the board named no section it knows."""
    section = FILED_SECTIONS.get(_named(filed))
    if section is None or not card:
        return ""
    return FILED_NOTE % (section, section, card)


def filed_after_text(card, filed):
    """The message, with no card attached, telling an agent that what it wrote for
    the card was posted on a card in the section filed (done, docked or deferred),
    where the person put it while the agent worked, or '' when filed names none the
    operator knows."""
    section = FILED_SECTIONS.get(_named(filed))
    if section is None or not card:
        return ""
    return FILED_AFTER % (card, section, card)


def card_line(claim):
    """The first line of a card's prompt: "Card ID: TITLE", or "Card ID, named by
    the board: TITLE" when the board says (named_by_board) that the title is a name
    it made up, so the agent names the card as it answers (RUNBOOK.md, Titles).
    The id is the word after "Card", up to the comma or the colon, and the title is
    everything after the first colon and space."""
    named = ", named by the board" if claim.get("named_by_board") is True else ""
    return "Card %s%s: %s" % (claim.get("box"), named, claim.get("title") or "(no title)")


def prompt_text(claim, now=None):
    """The prompt for a claim the board handed over: the card's id and title,
    with NAME_IT under it when the board named the card, and the line of what the
    board knows about time on the card under that
    (catch_up_line, as of now), then each message with how it was typed, when
    it was sent and who sent it, the last message last, then each message typed
    in the card's widget, then each reminder or follow-up that went off on the
    card."""
    now = time.time() if now is None else now
    parts = [_messages(claim.get("messages") or [], claim.get("message_via") or [], claim.get("message_by") or [],
                       claim.get("message_agent") or [], claim.get("message_ts") or [], now),
             _widget_messages(claim.get("widget_messages") or []),
             _reminders(claim.get("reminder_messages") or []),
             _filed(claim.get("box"), claim.get("filed"))]
    facts = catch_up_line(claim, now)
    lines = [card_line(claim), NAME_IT if claim.get("named_by_board") is True else "", facts]
    lines = [line for line in lines if line]
    return "%s\n\n%s" % ("\n".join(lines), "\n\n".join(p for p in parts if p))


HELD_BACK = ("The user sent additional messages after you read and replied, so your last reply was not posted. "
             "Review the new message alongside the previous ones and modify the previous response or draft a "
             "new, better response.")


def more_text(card, fresh):
    """The prompt for what came on the card after it was handed over, with
    HELD_BACK under its first line: the reply the agent wrote before it was not posted."""
    parts = [_messages(fresh.get("messages") or [], fresh.get("message_via") or [],
                       fresh.get("message_by") or [], fresh.get("message_agent") or []),
             _widget_messages(fresh.get("widget_messages") or []),
             _filed(card, fresh.get("filed"))]
    return "More came on card %s:\n\n%s\n\n%s" % (card, HELD_BACK, "\n\n".join(p for p in parts if p))


def again_text(claim):
    """The prompt for a card whose earlier turn was lost when the operator
    ended: the card as prompt_text gives it, with any words typed in its widget,
    and a last line saying so."""
    return prompt_text(claim) + "\n\n" + AGAIN_NOTE


def _kind(agent):
    """Which way a worker is carried on: Codex's, Gemini's (started again), else Claude Code's (the Claude agent, and
    every other)."""
    return agent if agent in ("codex", "gemini") else "claude"


def _worker_lines(workers, agent):
    """One line for each worker, naming it and its ID (the Claude agent's agent ID, Codex's path; agy gives none, so a
    Gemini worker is named alone), or saying where its ID is when none was recorded; an entry may be a name alone (a
    record an earlier operator left)."""
    kind, lines = _kind(agent), []
    for one in workers or ():
        name = str(one.get("name") if isinstance(one, dict) else one).strip()
        found = (one.get("path" if kind == "codex" else "id") if isinstance(one, dict) and kind != "gemini" else None)
        if name:
            lines.append(CUT_OFF_ITEM[kind] % (name, found) if found else CUT_OFF_NO_ID[kind] % name)
    return lines


def _worker_rules(agent, cause=None, handoff=None):
    """What the agent does for each worker in a list: carry it on, or start a new one on the same job. cause: what
    stopped the agent (cause_words), None for a real quit. handoff: (notes, day, minutes) when the workers were being
    brought to a close for the conversation's handoff when they were cut off, notes (name, card, note file, whether
    it is written) of each: one the agent let run on to finish within minutes may be carried on by the rules, and
    every other one stays stopped, its missing note written (CUT_OFF_HANDOFF)."""
    kind = _kind(agent)
    carry, new = _say(CARRY_ON_FOR, cause), _say(NEW_WORKER_FOR, cause)
    rules = _say(CUT_OFF_RULES_FOR[kind], cause) % ((new,) if kind == "gemini" else (carry, new))
    if handoff is not None:
        notes, day, minutes = handoff
        listed = "\n".join(CUT_OFF_HANDOFF_ITEM % (name, card or UNKNOWN_CARD, place,
                                                   CUT_OFF_HANDOFF_WRITTEN if written else CUT_OFF_HANDOFF_MISSING)
                           for name, card, place, written in notes)
        # the rules for carrying a worker on, without their first line ("For each worker in the list:")
        return CUT_OFF_HANDOFF % (listed, minutes, day, day, rules.split("\n", 1)[1])
    return rules


def workers_cut_off_text(card, workers, agent, title=None, gone=False, held_open=False, cause=None, handoff=None):
    """The message, with no card attached, telling the agent that Facilitator quit
    while workers it started for the card were running, which stopped them
    (workers: {name, id, call, path} of each, as the record keeps them; none
    for a card whose worker was not recorded, which the message says without
    naming one). It says how to carry each on (the Claude agent's SendMessage to
    its agent ID, Codex's followup_task to its path), to leave one the agent or
    the person stopped alone, and to start a new worker on the same job where
    that is refused. held_open: a turn of the agent's on the card was still open
    (it had answered the card itself, or was answering a message with no card
    attached tied to it), so it was cut off too, and the agent is told to
    finish whatever it was doing for the card there itself (CUT_OFF_OWN_TURN).
    gone: the conversation that started them could not be picked up again, so
    the agent cannot reach them: it is told only their names and the card's
    title (when the board shows it), to check what each left; one that had
    ended with what was written about it not posted (ended_unposted) says so
    on its line. cause: what stopped the agent
    (cause_words), None for a real quit, which is the only time the words say Facilitator quit. handoff: (notes,
    day, minutes) when the workers were being brought to a close for the conversation's handoff (_worker_rules):
    the handoff and its notes come first, the rules then say how to carry on one the agent let run on, and the end
    of the message is the handoff's."""
    ticket = is_ticket(card)
    if gone:
        items = [(str(one.get("name") if isinstance(one, dict) else one).strip(),
                  CUT_OFF_GONE_ENDED_ITEM if isinstance(one, dict) and one.get("ended_unposted") else CUT_OFF_GONE_ITEM)
                 for one in workers or ()]
        listed = "\n".join(item % name for name, item in items if name) or CUT_OFF_UNNAMED[_kind(agent)]
        if ticket:
            return _say(CUT_OFF_GONE_NO_CARD_FOR, cause) % listed
        named = ' ("%s")' % " ".join(str(title).split())[:200] if title else ""
        return _say(CUT_OFF_GONE_FOR, cause) % (card, named, listed, card)
    lines = _worker_lines(workers, agent)
    listed = "\n".join(lines) if lines else CUT_OFF_UNNAMED[_kind(agent)]
    if ticket:
        # a headless ticket is no card: the words name none, and a turn of the agent's the ticket holds open
        # is never a card's (held_open does not apply)
        return "\n\n".join([_say(CUT_OFF_OPEN_NO_CARD_FOR, cause), listed, _worker_rules(agent, cause, handoff),
                             CUT_OFF_HANDOFF_END if handoff is not None else CUT_OFF_END_NO_CARD])
    parts = [_say(CUT_OFF_OPEN_FOR, cause) % card, listed, _worker_rules(agent, cause, handoff),
             CUT_OFF_HANDOFF_END if handoff is not None else CUT_OFF_END % card]
    if held_open:
        parts.append(_say(CUT_OFF_OWN_TURN_FOR, cause) % card)
    return "\n\n".join(parts)


def workers_paragraph(workers, agent, cause=None, handoff=None):
    """The paragraph that goes inside the hand-over of a card the lane still
    holds, when workers the agent started for it were cut off too (the rest
    is again_text's): the list and the same rules as workers_cut_off_text
    (handoff as there)."""
    listed = "\n".join(_worker_lines(workers, agent))
    first = CUT_OFF_CARD if not cause or cause == QUIT else _say(CUT_OFF_CARD_FOR, cause)
    return "\n\n".join([first, listed, _worker_rules(agent, cause, handoff),
                         CUT_OFF_HANDOFF_CARD_END if handoff is not None else CUT_OFF_CARD_END])


def crash_text(claim, reason, subagents=(), agent="claude", cause=None, handoff=None):
    """The prompt for a card handed straight back after the agent's program
    stopped while it worked on it: the card as prompt_text gives it, then
    CRASH_NOTE with why it stopped, and the workers that stopped with it, each on
    a line of its own with its ID, and the rules for carrying each on
    (workers_cut_off_text), when there were any. subagents: {name, id, path} of
    each, or a name alone, as a record an earlier operator left has them.
    handoff: (notes, day, minutes) when they were being brought to a close for
    the conversation's handoff (_worker_rules)."""
    note = CRASH_NOTE % reason if not cause or cause == QUIT else _say(FAILED_NOTE, cause)
    text = prompt_text(claim) + "\n\n" + note
    lines = _worker_lines(subagents, agent)
    if lines:
        parts = [CUT_OFF_CRASH, "\n".join(lines), _worker_rules(agent, cause, handoff)]
        if handoff is not None:
            parts.append(CUT_OFF_HANDOFF_CARD_END)
        text += "\n\n" + "\n\n".join(parts)
    return text


GIVE_UP_NOTE = ("The agent stopped on this card %d times in a row, so Facilitator stopped handing it over. The last "
                "time, %s. Write on the card to try again.")


def give_up_text(reason, count):
    """What a card is answered with when the agent failed on it count times running and wrote nothing."""
    return GIVE_UP_NOTE % (count, cause_words(reason))


def network_text(text):
    """text, a turn's message, sent again once a dropped network is back: with NETWORK_NOTE after it."""
    return text + "\n\n" + NETWORK_NOTE


def moved_text(old, new):
    """The line telling an agent its project's folder was renamed from old to new."""
    return MOVED_FOLDER % (new, old)


def plain(text):
    """text shown as it is on the card: each character the card's markdown reads
    as a mark is escaped, so a command's * or [[ shows as typed and names no card."""
    return MARKDOWN.sub(r"\\\1", str(text))


def ask_text(label, request, short=False):
    """The card's words for a permission request (an acp.Request): the header
    naming the agent (label) and the step, the options numbered in the agent's
    order and named as the agent names them, and the closing line. short cuts
    the step to STEP_SHORT characters, for a board that turned the full text
    down (a reply to the small card has at most 100 words)."""
    title = request.title or NO_TITLE
    if short and len(title) > STEP_SHORT:
        title = title[:STEP_SHORT - 1].rstrip() + "\u2026"
    options = ["%d. %s" % (n, plain(" ".join(str(o.get("name") or o["optionId"]).split())))
               for n, o in enumerate(request.options, 1)]
    return "%s\n\n%s\n\n%s" % (ASK_HEADER % (label, plain(title)), "\n".join(options), ASK_CLOSING)


def picked(claim, count):
    """The option (1 to count) a claim picks: exactly one message, the person's
    own, whose trimmed text is a listed number, with nothing typed in the card's
    widget and no reminder beside it. None for anything else, which counts as
    No: words, a number not listed, several messages, a widget message, a
    reminder, or a message an agent sent."""
    texts = claim.get("messages") or []
    if len(texts) != 1 or claim.get("widget_messages") or claim.get("reminder_messages"):
        return None
    bys = claim.get("message_by") or []
    if (bys[0] if bys else None) == "agent":
        return None
    said = str(texts[0]).strip()
    if not re.fullmatch(r"[0-9]{1,4}", said) or not 1 <= int(said) <= count:
        return None
    return int(said)


def allow_once(request):
    """The option of a request that allows the step once (kind allow_once), the first
    one, or None. Never an option that allows always."""
    return next((o for o in request.options if o.get("kind") == "allow_once"), None)


def boxed(request):
    """Whether a request is asked as the Stopped box, a step to take with the two
    buttons "Allow it" and "Ask for another way": it offers an option that allows
    once, and is not plan approval or entering plan mode (PLAN_TOOLS), which keep
    the numbered text (ask_text)."""
    step = getattr(request, "step", None)
    tool = step.get("tool") if isinstance(step, dict) else None
    return tool not in PLAN_TOOLS and allow_once(request) is not None


def pressed(claim):
    """The button a claim presses ("allow" or "another"): exactly one message, the
    person's own, whose via is that of a button, with nothing typed in the card's
    widget and no reminder beside it. None for anything else, which counts as No:
    words (a typed number included), several messages, a widget message, a
    reminder, or a message an agent sent."""
    texts = claim.get("messages") or []
    if len(texts) != 1 or claim.get("widget_messages") or claim.get("reminder_messages"):
        return None
    bys = claim.get("message_by") or []
    if (bys[0] if bys else None) == "agent":
        return None
    vias = claim.get("message_via") or []
    via = vias[0] if vias else None
    return via if via in BOX_BUTTONS else None


def another_text(claim, title):
    """The prompt for a card whose message is the person's "Ask for another way" to
    a request of the agent's: the card as prompt_text gives it, and a line saying
    which step it was and that it did not run."""
    return prompt_text(claim) + "\n\n" + ANOTHER_WAY_NOTE % (title or NO_TITLE)


def answered_text(claim, picks):
    """The prompt for a card whose messages picked options of requests that no
    open turn waits on: the card as prompt_text gives it, and for each pick
    (the request's title, the option's number and its name), in order, a line
    saying which option of which request was passed on."""
    return prompt_text(claim) + "".join("\n\n" + ANSWERED_NOTE % (title or NO_TITLE, number, name)
                                        for title, number, name in picks)


def ended_text(claim):
    """The prompt for a card whose message answers a request that ended first
    (the operator restarted, or the agent withdrew it)."""
    return prompt_text(claim) + "\n\n" + ENDED_NOTE


def start_failed_texts(reason, again=False):
    """The replies for a card whose project's agent could not start, the one to
    post first: the reason, shown as it is, with START_AGAIN after it when the
    next start may get past it (again); then the same with the reason cut to
    START_SHORT characters, for a board that turned the first down (a reply to
    the small card has at most 100 words)."""
    texts = []
    for words in (reason, _cut(reason, START_SHORT)):
        text = plain(words) + ("\n\n" + START_AGAIN if again else "")
        if text not in texts:
            texts.append(text)
    return texts


def _cut(text, most):
    """text cut to most characters, the cut marked."""
    text = str(text)
    return text if len(text) <= most else text[:most - 1].rstrip() + "\u2026"


def blocked_line(step):
    """The line one blocked step puts on the card."""
    title = plain((step or {}).get("title") or NO_TITLE)
    reason = (step or {}).get("reason")
    return BLOCKED_LINE % (title, plain(reason)) if reason else BLOCKED_BARE % title


def blocked_lines(steps):
    """The lines for the blocked steps, one each for the first BLOCKED_SHOWN and
    one counting the rest, or ''."""
    steps = list(steps or [])
    lines = [blocked_line(step) for step in steps[:BLOCKED_SHOWN]]
    more = len(steps) - BLOCKED_SHOWN
    if more > 0:
        lines.append(BLOCKED_ONE_MORE if more == 1 else BLOCKED_MORE % more)
    return "\n".join(lines)


def steps_of(turns):
    """Every blocked step of the turns that no post showed yet, in order (a stopped
    reply lists the steps blocked before it, and the turn's own reply does not
    repeat them: acp.Turn.show)."""
    return [step for turn in turns
            for step in (turn.unshown() if hasattr(turn, "unshown") else getattr(turn, "blocked", None) or [])]


def _text_or_none(value):
    return value if isinstance(value, str) else None


def step_records(steps):
    """The blocked steps as the board's /steps takes them: only the fields it
    knows (id, name, command, tool, reason, state, cut when the command went on,
    and explain, the explanation of a waiting step, when it has one), none of
    the operator's own (title, worker, cycle). A step with no
    command gives its title in its place, and one with no id a number's. A step
    of an id seen already replaces it where it stands, as the board does, and
    only the newest STEPS_MOST are kept, so the board never turns a call down
    for how many it holds."""
    kept = {}
    for n, step in enumerate(steps or ()):
        step = step if isinstance(step, dict) else {}
        ident = step.get("id") if isinstance(step.get("id"), str) and step.get("id") else "step-%d" % n
        command = step.get("command")
        if not isinstance(command, str):
            command = _text_or_none(step.get("title")) or ""
        one = {"id": ident, "name": _text_or_none(step.get("name")), "command": command,
               "tool": _text_or_none(step.get("tool")), "reason": _text_or_none(step.get("reason")),
               "state": step.get("state") if step.get("state") in ("carried", "waiting") else "carried"}
        if step.get("cut") is True:
            one["cut"] = True
        said = step.get("explain")
        if one["state"] == "waiting" and isinstance(said, str) and said.strip() and len(said) <= EXPLAIN_MOST:
            one["explain"] = said
        kept[ident] = one
    return list(kept.values())[-STEPS_MOST:]


def _put_steps(board, query, steps):
    """POST /steps with the steps: True when the board took them, False when it
    does not take them: a board that does not know the route (an unsealed 404 from
    an older board, the 403 of a server's door that does not let it through,
    sealed or not, as for take_worker_card) or one that turned the body down
    (a 400, which a step it could not read would be: the block is then
    posted as a line, never lost). Raises BoardError when the board cannot be
    reached, or answers anything else."""
    body = json.dumps({"steps": step_records(steps)}).encode("utf-8")
    try:
        status, said = board.call("POST", STEPS_ROUTE, query, body=body)
    except Unsealed as unsealed:
        if unsealed.status in (404, 403):
            return False
        raise
    if status in (404, 403, 400):
        return False
    if status != 200 or not _ok(said):
        raise BoardError("the board answered %s to the steps auto mode blocked" % status)
    return True


def stage_steps(board, card, steps, stage=None):
    """Hand the board blocked steps for the reply that names the stage (steps=
    on /reply): the stage, a name made here unless one is given (steps staged
    again under a name replace the earlier), or None when the board does not
    take them (_put_steps), and the steps go as lines then (blocked_lines).
    Staging is not bound to a claim, and nothing on the card moves. Raises
    BoardError."""
    stage = stage or secrets.token_hex(8)
    return stage if _put_steps(board, {"box": card, "stage": stage}, steps) else None


def attach_steps(board, card, steps):
    """Hand the board blocked steps that came after the card's reply (POST /steps
    with attach=1): it shows them under the card's current reply at once and
    gives them to its next reply, and moves nothing, colours nothing and
    notifies nobody. True when it took them, False when it does not
    (_put_steps), and the steps go as a reply of lines then (post_lines).
    Raises BoardError."""
    return _put_steps(board, {"box": card, "attach": "1"}, steps)


def _carried(board, card, found, stage=None):
    """(the stage the steps were staged under, the lines to put after the words)
    for the blocked steps found: the stage and no lines when the board took
    them, no stage and their lines (blocked_lines) when it does not, and (None,
    "") for no steps. Raises BoardError."""
    if not found:
        return None, ""
    named = stage_steps(board, card, found, stage)
    return named, "" if named else blocked_lines(found)


def post_lines(board, lane, card, text, op=None):
    """Post text on the card on its own, when the lane holds no claim on it (a
    post would let a claim go, and answer words it never saw). The lines of
    blocked steps go this way only for a board that does not take steps
    (attach_steps). The board's answer when posted, False when the lane holds
    the card. Under the operation id op, when given, the answer names the
    reply made and the one it followed. Raises Refused and BoardError."""
    if holding(board, lane) == card:
        return False
    return _line(board, card, text, op)


def post_ask(board, card, text, op=None):
    """Post a request for the person's OK on the card, as a reply that brings the
    card back to Doing (doing=1): a worker waits on the answer, so it must not sit
    unseen in Done, Docked or Deferred. The board's answer, which names the reply
    made and the one it followed under the operation id op, when given. Raises
    Refused when the board turns it down and BoardError when it cannot be
    reached."""
    return _line(board, card, text, op, doing=True)


def post_stopped(board, card, steps, op=None, stage=None):
    """Post a request for the person's OK as the Stopped box: a reply of steps alone
    (alone=1) that takes the steps staged under stage (a name made here when none
    is given; staged again under the same name on a retry), the last of which
    is the step that waits, with its explanation, if any. It brings the card back
    to Doing (doing=1), as post_ask does. The board's answer when posted, or None
    when the board does not take steps (an older one: ask with text). Raises
    Refused when the board turns the reply down (a stage it no longer holds,
    say) and BoardError when it cannot be reached."""
    named = stage_steps(board, card, steps, stage)
    if named is None:
        return None
    return _line(board, card, "", op, doing=True, steps=named, alone=True)


def free_omni(board, lane):
    """The lane's newest Omni ticket that is free (nothing waiting on it, no
    claim on it, not in Done, Docked or Deferred), read off the board's state,
    or None. Raises BoardError."""
    status, state = board.call("GET", "/state", timeout=60)
    if status != 200 or not isinstance(state, dict):
        raise BoardError("the board answered %s to the request for its state" % status)
    busy = state.get("busy") if isinstance(state.get("busy"), dict) else {}
    best = None
    for box in state.get("boxes") or []:
        if not isinstance(box, dict) or box.get("project") != lane:
            continue
        number = OMNI.fullmatch(str(box.get("title") or ""))
        if number is None or box.get("pendingTexts") or busy.get(lane) == box.get("id") \
                or box.get("done") or box.get("docked") or box.get("parked"):
            continue
        if best is None or int(number.group(1)) > best[0]:
            best = (int(number.group(1)), box.get("id"))
    return best[1] if best is not None else None


def beside(state, unread, lane, card):
    """Whether a widget message or a reminder may wait on the card, which the
    board's state (GET /state, read as state) does not show. unread is the
    lane's GET /unread, which hands nothing over: its queued counts all that
    waits in the lane outside its claim, so the messages the state shows
    waiting outside the claim leave the widget messages and reminders. Each
    card of the lane but this one and the one held that waits in the lane's
    queue (queuePos) with no message holds one at least. True when those cards
    do not account for them all, or when the count is not there."""
    queued = unread.get("queued") if isinstance(unread, dict) else None
    if not isinstance(queued, int):
        return True
    busy = state.get("busy") if isinstance(state.get("busy"), dict) else {}
    messages = placed = 0
    for box in state.get("boxes") or []:
        if not isinstance(box, dict) or box.get("project") != lane:
            continue
        texts = box.get("pendingTexts") or []
        if box.get("id") == busy.get(lane):
            # the messages the claim handed over are not waiting
            messages += len(texts) - sum(1 for how in box.get("pendingStates") or [] if how == "delivered")
            continue
        messages += len(texts)
        if not texts and box.get("queuePos") and box.get("id") != card:
            placed += 1
    return queued - messages > placed


def new_omni(board, lane, op):
    """A new Omni ticket in the lane (POST /create), made once for the operation
    id op however often it is sent. Its id; BoardError when it was not made."""
    status, made = board.call("POST", "/create", {"project": lane, "op": op}, body=OMNI_ASKED.encode("utf-8"))
    if status != 200 or not isinstance(made, dict) or not isinstance(made.get("id"), str):
        raise BoardError("the board answered %s to the request for a new card" % status)
    return made["id"]


def late_text(card, works, restarted=False, cause=None):
    """The message, with no card attached, telling an agent that work it started
    for card ended after the turn it started it in closed: the card the agent
    tied it to (the runbook's /worker-card call), else the card of that turn.
    works: (title, status) for each, status completed, failed, paused, or killed
    or stopped (after its report was handed back), and for a
    restarted one an agent ID as a third item. restarted: the work ended
    before a restart (or the agent's stop) and what the agent wrote about it
    was not posted (LATE_RESTART_NOTE); cause is what stopped the agent
    (cause_words), None for a quit."""
    if restarted:
        lines = [LATE_RESTART_WORK % (w[0] or LATE_UNNAMED, LATE_STATUS.get(w[1], w[1]), w[2])
                 if len(w) > 2 and w[2] else LATE_WORK % (w[0] or LATE_UNNAMED, LATE_STATUS.get(w[1], w[1]))
                 for w in works]
        return _say(LATE_RESTART_NOTE, cause) % (card, "\n".join(lines), card)
    lines = [LATE_WORK % (title or LATE_UNNAMED, LATE_STATUS.get(status, status)) for title, status, *_ in works]
    return LATE_NOTE % (card, "\n".join(lines), card)


def unplaced_text(works):
    """The message, with no card attached, telling an agent that work it started
    ended and Facilitator does not know which card it was for (UNPLACED_NOTE):
    works: (title, status) of each, one line each as late_text makes them. What
    the agent writes in answer is posted nowhere."""
    lines = [LATE_WORK % (title or LATE_UNNAMED, LATE_STATUS.get(status, status)) for title, status, *_ in works]
    return UNPLACED_NOTE % "\n".join(lines)


def bundle_text(others, card, loose=False, cycle=False):
    """The lines above a message for card sent while the agent's turns on the
    cards others (in the order they were sent) are still open (BUNDLE_NOTE):
    every card the turn may hold, in order, and that its last message is posted
    only on card, the last one. With no others, JOINED_NOTE says the same for a
    turn that holds no card; loose adds that such a turn is open (JOINED_NO_CARD),
    cycle that a worker's report may come into it (JOINED_CYCLE)."""
    if others:
        if len(others) == 1:
            open_now = "your turn on card %s was" % others[0]
        else:
            open_now = "your turns on cards %s and %s were" % (", ".join(others[:-1]), others[-1])
        parts = [BUNDLE_NOTE % (open_now, ", ".join(list(others) + [card]), card)]
    else:
        parts = [JOINED_NOTE % card]
    if loose:
        parts.append(JOINED_NO_CARD)
    if cycle:
        parts.append(JOINED_CYCLE)
    return " ".join(parts)


def folded_text(text, card):
    """text, a card's prompt or a message about work that ended for card, with
    FOLDED_NOTE under its first lines (its first paragraph): it is sent again
    because its turn ended as the next message was taken into it, and the card
    got no answer."""
    first, _, rest = text.partition("\n\n")
    return first + "\n\n" + FOLDED_NOTE % (card, card) + ("\n\n" + rest if rest else "")


def result_held_text(text):
    """A card's prompt (prompt_text, again_text) with RESULT_HELD under its
    first line: a result for the card was not posted, because the person's
    words came first."""
    first, _, rest = text.partition("\n\n")
    return first + "\n\n" + RESULT_HELD + ("\n\n" + rest if rest else "")


def _word_count(words):
    """words as "1 word" or "250 words"."""
    return "%d word%s" % (words, "" if words == 1 else "s")


def lessons_standing(path, text, words):
    """The part of a new conversation's first message that gives the project's lessons file (path, its text and its
    word count words, or None for text when there is no file yet), after the handoff doc and before the first card."""
    if text is None:
        return LESSONS_NONE % {"path": path}
    return LESSONS_STANDING % {"path": path, "words": _word_count(words), "text": text.strip(),
                               "over": LESSONS_OVER + " " if words > LESSONS_WORDS else ""}


def _lessons_part(lessons, separate=False):
    """What a handoff request says of the lessons file: lessons is (path, text, words), text None when there is no
    file yet, or None for no word of it (the message then is what it was before). separate says the writer is a
    separate agent, which was not in the conversation."""
    if lessons is None:
        return ""
    path, text, words = lessons
    fields = {"path": path, "extra": LESSONS_SEPARATE_ADD if separate else ""}
    if text is None:
        return LESSONS_NONE_YET % fields
    return LESSONS_GIVEN % {**fields, "words": _word_count(words), "text": text.strip(),
                            "over": " " + LESSONS_OVER if words > LESSONS_WORDS else ""}


def _handoff_body(instructions, path, day, lessons):
    """HANDOFF_BODY filled in for a switch (switch_text), with the lessons file's part (_lessons_part) after its
    first part (HANDOFF_RUN)."""
    return HANDOFF_RUN % (instructions, path) + _lessons_part(lessons) + HANDOFF_FILE % (day, day) + HANDOFF_TAIL


def handoff_text(filled, threshold, instructions, path, day, notes=(), name=None, lessons=None):
    """The message, with no card attached, asking a conversation due for a
    handoff to write its handoff doc by Facilitator's handoff instructions
    (the file instructions) into the file path, with the person's
    frontmatter dated day (yyyymmdd): filled is how full its context window is
    and threshold the auto-handoff threshold, in whole percent. notes: (name,
    card, path) of each note a worker stopped for the handoff left, which the
    doc is to name (HANDOFF_NOTES). name is the conversation's code name, which
    the doc names it by as its author, and which it names earlier conversations
    and workers by (HANDOFF_NAME); none when it has none. lessons is the
    project's lessons file as (path, text, words), text None when it does not
    exist yet; none adds nothing. Nothing the turn writes is posted."""
    text = HANDOFF_NOTE % (filled, threshold, HANDOFF_NAME % name + "\n\n" if name else "", instructions, path,
                           _lessons_part(lessons), day, day)
    if notes:
        text += _notes_text(notes)
    return text


def switch_text(new_label, instructions, path, day, notes=(), name=None, lessons=None):
    """The message, with no card attached, asking a conversation whose project
    the person's pick of the other agent moves (to new_label, the other
    agent's name for the person) to write its handoff doc: the same turn as
    handoff_text's, with the opening that says the person switched the
    project's agent, so the other agent starts from the doc. instructions, path, day,
    notes, name and lessons are as there."""
    text = SWITCH_OPENING % (new_label, new_label) + (HANDOFF_NAME % name + "\n\n" if name else "") \
        + _handoff_body(instructions, path, day, lessons)
    if notes:
        text += _notes_text(notes)
    return text


def separate_text(old_label, new_label, old_plan, words, old_name, transcript, size, lines, partial, instructions,
                  path, day, lessons=None):
    """The message, with no card attached, asking a separate agent (a new session of the other agent's kind, started
    only for this, new_label) to write the handoff doc of a conversation (old_name, on old_label) that could not write
    it, since its plan (old_plan) has reached its usage limit, which old_label said in words. transcript is the file
    the conversation was read back into (size bytes, lines lines, oldest first), partial the file the old agent had
    begun its own doc in, when it holds something (else None), instructions the file of Facilitator's handoff
    instructions, path the one file the doc goes in and day (yyyymmdd) the date of its frontmatter. lessons is the
    project's lessons file as for handoff_text. Nothing the turn writes is posted."""
    fields = {"old_label": old_label, "new_label": new_label, "old_plan": old_plan, "words": words,
              "old_name": old_name, "transcript": transcript, "size": size, "lines": lines,
              "instructions": instructions, "path": path, "partial": SEPARATE_PARTIAL % partial if partial else ""}
    rules = SEPARATE_RULES % fields
    if lessons is not None:
        rules = rules.replace("change no file but the doc", "change no file but the doc and the lessons file", 1)
    return (SEPARATE_OPENING % fields + SEPARATE_SOURCES % fields + SEPARATE_RUN % fields
            + _lessons_part(lessons, separate=True) + HANDOFF_FILE % (day, day) + rules)


def no_handoff_line(why):
    """The line a project's next reply ends with when its conversation was due for a handoff and none could start
    (NO_HANDOFF_LINE), why saying so in words."""
    return NO_HANDOFF_LINE % _plain(why)


def no_doc_line(why):
    """The line the first reply of an agent that took over a project in a new conversation, with no handoff doc
    from a switch, ends with (NO_DOC_LINE), why saying in words that no doc could be written."""
    return NO_DOC_LINE % _plain(why)


def _plain(why):
    """why on one line, with no full stop at its end, so it reads inside the brackets of a line."""
    return " ".join(str(why).split()).rstrip(".")


def both_plans_out(old_plan, new_plan, new_label):
    """The reply for a card when the plan of the agent that was to write a switch's handoff doc (old_plan) and the
    plan of the agent the project moves to (new_plan) have both reached their usage limits: the project cannot
    switch to new_label yet."""
    return BOTH_PLANS_OUT % (old_plan, new_plan, new_label)


# the first message of a conversation the operator started right after a handoff, with no card attached
# (lanes.py, Lanes._wake_lane, carry_handoffs): it names each note a stopped worker left, or says there is none
WOKEN = ("This message is from Facilitator's operator, not from a card. This conversation started right after the "
         "previous conversation's handoff, so that work stopped for the handoff carries on now and does not wait for "
         "the next card. Nothing you write in this turn is posted on any card, so a question for the person goes on "
         "its card with your own reply call.")
# no worker was stopped for the handoff: nothing waits in a note, and what the doc says to start is started only with
# the person's go, which the doc or the cards give; else nothing is written, since nothing of this turn is posted
WOKEN_NO_NOTES = ("This message is from Facilitator's operator, not from a card. This conversation started right after "
                  "the previous conversation's handoff, and no worker was stopped for it, so no note waits. If the "
                  "handoff doc names work to start and the person has already given the go for it, in the doc or on a "
                  "card, start it now. Otherwise end your turn with nothing written. Nothing you write in this turn is "
                  "posted on any card, so a question for the person goes on its card with your own reply call.")
WOKEN_NOTES = ("\n\nWorkers the previous conversation stopped for the handoff left these notes:\n%s\n\n%s Where a "
               "note and the card or the board differ, the card and the board are right. Leave alone a worker whose card "
               "is done or whose work the person stopped.")
# what to do for each note: Claude Code's adapter passes each new worker's brief, so the operator ties a worker whose
# brief names a note to the note's card (lanes.py, Orchestrator._note_card); Codex's reports a spawned worker by its
# thread and path alone, so a Codex agent names the card with the call first, as before
WOKEN_TIE = ("For each one whose card is still open, start a fresh worker from the note, as the handoff doc says, and "
             "put the note's file name in its brief: Facilitator ties that worker to the note's card by itself. A "
             "/worker-card call made first still wins.")
WOKEN_CALL = ("For each one whose card is still open, call /worker-card for that card first, naming the fresh worker, "
              "then start a fresh worker from the note, as the handoff doc says.")
# a stopped worker that left no note: only the card and what the worker left say where its work stands, so nothing
# can tie a fresh worker to the card by a file name: every agent calls /worker-card first
WOKEN_NONE = ("\n\nWorkers the previous conversation stopped for the handoff were stopped before they wrote a note:\n%s"
              "\n\nFor each one whose card is still open, read the card and check what the worker left (its branch, "
              "files and commits), call /worker-card for that card first, naming the fresh worker, then start a fresh "
              "worker for that work. "
              "Where what the worker left and the card or the board differ, the card and the board are right. "
              "Leave alone a worker whose card is done or whose work the person stopped.")
# a conversation the next card started, not the wake (the wake was skipped, failed or lost to a restart): the same
# list goes inside that card's first message, after the handoff doc
CARD_NOTES = ("This part is from Facilitator's operator, not from the handoff doc. The work stopped for the handoff "
              "did not start again before this message.")


def woken_text(notes=(), agent="claude"):
    """The message, with no card attached, that a conversation started right
    after a handoff is first handed (WOKEN): it says so, and lists each note a
    worker stopped for the handoff left, as (name, card, path), with what to do
    for each (WOKEN_NOTES): for Codex (agent "codex") the call first
    (WOKEN_CALL), for Claude Code the note's file name in the brief (WOKEN_TIE).
    A worker that was stopped before it wrote a note has no path (None): it is
    listed apart, with the card and what the worker left to go by (WOKEN_NONE).
    With no notes the message says that none waits, and what the doc says to
    start is started only with the person's go (WOKEN_NO_NOTES)."""
    return WOKEN + _woken_lists(notes, agent) if notes else WOKEN_NO_NOTES


def card_notes_text(notes=(), agent="claude"):
    """What goes into the first message of a conversation a card started from a
    handoff, after the doc, when workers stopped for the handoff left notes and
    no message of their own woke the conversation (CARD_NOTES): the same lists
    woken_text makes, as (name, card, path) each. "" when there are none."""
    return CARD_NOTES + _woken_lists(notes, agent) if notes else ""


def _woken_lists(notes, agent):
    """The lists of a message about workers stopped for a handoff, each beginning with a blank line: the notes
    left (WOKEN_NOTES) and the workers stopped with none (WOKEN_NONE)."""
    kept = [one for one in notes if one[2]]
    bare = [one for one in notes if not one[2]]
    text = ""
    if kept:
        listed = "\n".join(HANDOFF_NOTES_ITEM % (name, card or UNKNOWN_CARD, place) for name, card, place in kept)
        text += WOKEN_NOTES % (listed, WOKEN_CALL if agent == "codex" else WOKEN_TIE)
    if bare:
        text += WOKEN_NONE % "\n".join(HANDOFF_NO_NOTE_ITEM % (name, card or UNKNOWN_CARD) for name, card, _ in bare)
    return text


# what a conversation started right after a handoff is told, once its first message (WOKEN) was answered, when workers it
# started then are tied to no card while a note's card has no worker (lanes.py, Orchestrator._check_ties): the call that
# ties a worker to a card is the agent's own, so it gets the facts and says which worker is for which note
UNTIED = ("This message is from Facilitator's operator, not from a card. Workers you started for this conversation's "
          "first message, the one that listed the handoff's notes, are tied to no card, so what they write is "
          "posted on no card and no card turns green for them:\n%s\n\n"
          "These notes' cards have no worker tied to them yet:\n%s\n\n"
          "Tie each worker that is for one of those cards with the /worker-card/move call (the runbook's \"Agents the "
          "operator starts\"), naming the worker by the ID above. A worker that is for no card needs nothing. Nothing "
          "you write in this turn is posted on any card.")
UNTIED_WORKER = "- %s, worker ID %s"
# the same when the conversation started no worker that is tied to no card, and notes' cards still have none: it is told
# of the notes again, once, whether the first message came with no card or in a card's message (lanes.py,
# Orchestrator._check_ties), and starts a fresh worker for each card still open, or leaves one alone
UNPICKED = ("This message is from Facilitator's operator, not from a card. These notes of the workers stopped for the "
            "handoff, which this conversation's first message listed, have no worker tied to their cards yet:\n%s\n\n"
            "%s Leave alone a worker whose card is done or whose work the person stopped. Nothing you write in this turn "
            "is posted on any card.")


def untied_text(workers, notes, agent="claude"):
    """The message, with no card attached, that tells a conversation started right after a handoff of the workers it
    started in its first message that are tied to no card (UNTIED): workers is (name, ID) of each, ID being what the
    /worker-card/move call names it by (a Claude Code worker's agent ID, for Codex the subagent's path), and notes
    (name, card, path) of each note whose card has no worker tied to it, a path of None for a worker stopped before
    it wrote its note, which is named with its card alone (HANDOFF_NO_NOTE_ITEM). With no such worker it only lists
    the notes and says what to do for each (UNPICKED): for Codex (agent "codex") the call first (WOKEN_CALL), for
    Claude Code the note's file name in the brief (WOKEN_TIE)."""
    left = "\n".join(HANDOFF_NOTES_ITEM % (name, card or UNKNOWN_CARD, place) if place
                     else HANDOFF_NO_NOTE_ITEM % (name, card or UNKNOWN_CARD) for name, card, place in notes)
    if not workers:
        return UNPICKED % (left, WOKEN_CALL if agent == "codex" else WOKEN_TIE)
    listed = "\n".join(UNTIED_WORKER % (name or "a worker", ident) for name, ident in workers)
    return UNTIED % (listed, left)


def _notes_text(notes):
    """What the message adds when workers stopped for the handoff left notes (HANDOFF_NOTES), or were stopped before
    they wrote one, which is a path of None (HANDOFF_NO_NOTE)."""
    text = ""
    kept = [one for one in notes if one[2]]
    bare = [one for one in notes if not one[2]]
    if kept:
        text += HANDOFF_NOTES % "\n".join(HANDOFF_NOTES_ITEM % (name, card or UNKNOWN_CARD, place)
                                          for name, card, place in kept)
    if bare:
        text += HANDOFF_NO_NOTE % "\n".join(HANDOFF_NO_NOTE_ITEM % (name, card or UNKNOWN_CARD)
                                            for name, card, _ in bare)
    return text


def wind_down_text(filled, threshold, workers, minutes, late, day, again=None):
    """The message, with no card attached, telling a conversation due for a
    handoff that workers it started still run: workers is (name, card, note
    file) of each; the ones it expects to end within minutes run on, and every
    other one writes its note and stops (WIND_DOWN_SOON), or, late, each one
    still running stops now (WIND_DOWN_LATE), or, again (the minutes since
    they were asked to stop now), they were asked to stop that long ago and
    the agent sees to each (WIND_DOWN_AGAIN). The notes take the person's
    frontmatter dated day (yyyymmdd). Nothing the turn writes is posted."""
    listed = "\n".join(WIND_DOWN_WORKER % (name, card or UNKNOWN_CARD, place) for name, card, place in workers)
    rule = WIND_DOWN_AGAIN % again if again is not None else WIND_DOWN_LATE % minutes if late \
        else WIND_DOWN_SOON % minutes
    return WIND_DOWN % (filled, threshold, listed, rule, day, day)


def background_text(filled, threshold, items, minutes, late, again=None, kept=False):
    """The message, with no card attached, telling a conversation due for a
    handoff that background work of its own still runs and nothing else does:
    items is one line (BACKGROUND_TASK, BACKGROUND_CALL, BACKGROUND_PROCESS) for
    each; the ones it expects to end within minutes run on and it stops every
    other one (BACKGROUND_SOON), or, late, each one still running stops now
    (BACKGROUND_LATE), or, again (the minutes since it was asked to stop now),
    it was asked that long ago and the agent sees to each (BACKGROUND_AGAIN).
    kept: the handoff doc is written already, so the conversation ends once none
    of it runs (BACKGROUND_KEPT and its rules). Nothing the turn writes is posted."""
    if kept:
        rule = BACKGROUND_KEPT_AGAIN % again if again is not None else BACKGROUND_KEPT_LATE % minutes if late \
            else BACKGROUND_KEPT_SOON % minutes
        return BACKGROUND_KEPT % ("\n".join(items), rule)
    rule = BACKGROUND_AGAIN % again if again is not None else BACKGROUND_LATE % minutes if late \
        else BACKGROUND_SOON % minutes
    return BACKGROUND % (filled, threshold, "\n".join(items), rule)


class Notice:
    """The lines the next reply posted carries at its end, once each (MANUAL_LINE, NO_HANDOFF_LINE, NO_DOC_LINE),
    one after another with a blank line between. A line is one paragraph: it holds no blank line."""

    SEPARATOR = "\n\n"

    def __init__(self, line=""):
        self._lines = [line] if line else []
        self._lock = threading.Lock()

    def line(self):
        with self._lock:
            return self.SEPARATOR.join(self._lines)

    def add(self, line):
        """line waits for the next reply posted, unless it waits already."""
        with self._lock:
            if line and line not in self._lines:
                self._lines.append(line)

    def posted(self, line):
        """A reply carrying line (what line() gave) was posted: those lines are not added again, and a line added
        since stays."""
        with self._lock:
            for one in line.split(self.SEPARATOR) if line else ():
                if one in self._lines:
                    self._lines.remove(one)


def take_card(board, lane, agent_name, wait_seconds=30, keep=None, take=True):
    """Listen for the lane's next card and confirm it. keep, when given, is the
    receipt (ack) of the claim whose turn is still open, which the board keeps
    while this listener is in touch. take False asks the board to hand over no
    card on this call (take=0), which only keeps the claim and the lane in
    touch; a board from before it hands one over as on any call. The claim the
    board handed over, or None when no card came within wait_seconds. Raises
    BoardError when the board cannot be reached or refuses a call, and Cut
    when the listen call was cut (Board.cut)."""
    query = {"project": lane, "timeout": wait_seconds, "agent": agent_name}
    if keep:
        query["keep"] = keep
    if not take:
        query["take"] = 0
    status, claim = board.call("GET", WAIT_ROUTE, query, timeout=wait_seconds + 15)
    if status != 200 or not isinstance(claim, dict):
        raise BoardError("the board answered %s to the listen call" % status)
    if claim.get("idle") or not claim.get("box"):
        return None
    status, confirmed = board.call("POST", "/ack", {"project": lane, "token": claim.get("ack") or ""})
    if status != 200 or not isinstance(confirmed, dict) or confirmed.get("ok") is not True:
        raise BoardError("the board did not take the confirmation of the card")
    return claim


def cut_off_cards(board, lane, cut_off, titles=None):
    """What the cards a restart cut off (ids, in cut_off) need. A pair: the claim
    to hand to the agent again, and the ids of the cards to tell it about. titles,
    a dict, is given {card id: title} of every card the board shows, which a
    message about workers that cannot be reached names the card by.

    The claim is the card the lane still holds, when it is one of cut_off; None
    when the lane holds no card or another one, or nothing waits on the card.
    The board's own claim is not handed out twice, so the card's title and the
    words waiting on it are read off the board's state; where each was typed
    (the small card, voice) is not there, and what the person typed in the card's
    widget since comes from the check for new words, which hands it over once.
    The reminders and follow-ups the claim handed over are never in the board's
    state: the same check, asked with held=1, gives them again, with the claim's
    receipt (ack), which the operator names on its listen calls once it hands
    the card over again, so the board keeps the claim through the new turn.

    The ids are the cards of cut_off the lane does not hold that the board shows
    with no words waiting: the agent answered each itself and held its turn open
    for a worker, which the restart ended. A card with words waiting is handed
    out by the board on its own, and a card the board does not show is gone.
    Raises BoardError when the board cannot be reached or refuses a call."""
    status, fresh = board.call("GET", "/fresh", {"project": lane, "held": "1"})
    if status != 200 or not isinstance(fresh, dict):
        raise BoardError("the board answered %s to the check for new words" % status)
    held = fresh.get("box")
    status, state = board.call("GET", "/state", timeout=60)
    if status != 200 or not isinstance(state, dict):
        raise BoardError("the board answered %s to the request for its state" % status)
    boxes = {b.get("id"): b for b in state.get("boxes") or [] if isinstance(b, dict)}
    if titles is not None:
        titles.update({i: b["title"] for i, b in boxes.items() if isinstance(i, str) and isinstance(b.get("title"), str)})
    claim = None
    if isinstance(held, str) and held in cut_off and held in boxes:
        found = boxes[held]
        texts = [t for t in found.get("pendingTexts") or [] if isinstance(t, str)]
        by = list(found.get("pendingBy") or [])
        widget = [w for w in fresh.get("widget_messages") or [] if isinstance(w, dict)]
        reminders = [r for r in fresh.get("reminder_messages") or [] if isinstance(r, dict)]
        if texts or widget or reminders:
            claim = {"box": held, "title": found.get("title"), "messages": texts, "message_via": [],
                     "message_by": by[:len(texts)], "message_agent": [], "widget_messages": widget,
                     "reminder_messages": reminders}
            if fresh.get("named_by_board") is True:
                claim["named_by_board"] = True
            if isinstance(fresh.get("filed"), str) and fresh["filed"]:
                claim["filed"] = fresh["filed"]
            if isinstance(fresh.get("ack"), str) and fresh["ack"]:
                claim["ack"] = fresh["ack"]
    told = []
    for card in cut_off:
        found = boxes.get(card)
        if card != held and card not in told and found is not None and not found.get("pendingTexts"):
            told.append(card)
    return claim, told


def holding(board, lane):
    """The card the lane holds now, or None, read off the board's state (GET
    /state), which hands nothing over. Raises BoardError when the board cannot
    be reached or refuses."""
    status, state = board.call("GET", "/state", timeout=60)
    if status != 200 or not isinstance(state, dict):
        raise BoardError("the board answered %s to the request for its state" % status)
    busy = state.get("busy")
    held = busy.get(lane) if isinstance(busy, dict) else None
    return held if isinstance(held, str) else None


def let_go(board, lane, card, text, claim=None, report=None, doing=False, steps=None, alone=False):
    """Post text on the card when the lane still holds it, which lets the claim
    go. claim, when given, is the claim's receipt (ack): the post then names it,
    and the board takes it only while the lane holds the card under that same
    claim, so text sent again after its answer was lost never lands twice, nor
    on a newer claim made by words that came since. report, when given, is
    (where it failed, the raw error) of a failure the reply says (an agent
    that could not start): the board then shows "Report to developer" under
    the reply. doing, for the operator's own word that the agent failed, which
    needs the person wherever the card stands, brings a card they put in Done,
    Docked or Deferred back to Doing with the post (doing=1), as post_ask does.
    steps, when given, is the stage of blocked steps (stage_steps) the reply
    takes (steps=), alone that it is those steps and no words (text is then
    ""); a board that no longer holds the stage turns the post down (Refused).
    The board's answer when it was posted (a dict, so true, which
    names the section the post landed in, filed, when there is one),
    False when the lane holds no claim on the card, or not that one (it was
    answered, or taken back). Raises Refused when the board turns the text
    down, and BoardError when it cannot be reached."""
    if not claim:
        if holding(board, lane) != card:
            return False
        status, posted = _post(board, card, text, report=report, doing=doing, steps=steps, alone=alone)
    else:
        status, posted = _post(board, card, text, claim, report, doing=doing, steps=steps, alone=alone)
        if status == 409 and isinstance(posted, dict) and posted.get("held") is False:
            return False
    _refused_unless_ok(status, posted)
    return posted


def let_go_answer(board, lane, card, attempt, steps, stage, claim=None, doing=False):
    """let_go for one of the posts of a turn's answer made outside finish_card
    (lanes.py, _answer_texts): attempt is (the words, whether the turn's blocked
    steps go with it, whether they are all it is). The steps are staged under
    the name stage (the same name each try, so a try again never leaves
    another stage behind) and the reply takes them; a board that does not take
    steps (stage_steps) is given their lines after the words in place, or alone
    for a reply that is the steps and nothing else. As let_go otherwise,
    claim and doing included; Refused too when the board no longer holds
    the stage."""
    words, with_steps, alone = attempt
    named, lines = _carried(board, card, steps, stage) if with_steps else (None, "")
    if lines:
        words = words + "\n\n" + lines if words else lines
    return let_go(board, lane, card, words, claim, doing=doing, steps=named, alone=alone and bool(named))


def release(board, card, claim=None):
    """Let the lane's claim on the card go with nothing posted (POST /release),
    for a turn that left nothing to post. claim, when given, is the claim's
    receipt (ack): the board then lets go only that claim, never a newer one
    made by words that came since. True when it was let go, False when the lane
    holds no claim on the card, or not that one. Raises Refused when the board
    turns it down, and BoardError when it cannot be reached."""
    query = {"box": card, "claim": claim} if claim else {"box": card}
    status, said = board.call("POST", "/release", query)
    if status == 409 and isinstance(said, dict) and said.get("held") is False:
        return False
    if status != 200 or not _ok(said):
        problem = said.get("error") if isinstance(said, dict) else None
        raise Refused("the board did not let the claim go: %s" % (problem or status))
    return True


def last_reply(board, card):
    """The id of the card's last reply ("" for a card with none), read off the
    board's state (GET /state, through a server's door as the lane's own
    cards), or None when the card is gone or an older board does not say.
    Raises BoardError when the board cannot be reached or refuses."""
    box = _box_of(board, card)
    shown = box.get("replyId") if box is not None else None
    return shown if isinstance(shown, str) else None


def last_reply_at(board, card):
    """(the id of the card's last reply, when it was completed): last_reply's
    answer with the reply's time (the state's replyTs, in seconds since the
    epoch, None when the board does not say), read from the same state;
    (None, None) when the card is gone or an older board does not say. Raises
    BoardError as last_reply does."""
    box = _box_of(board, card)
    shown = box.get("replyId") if box is not None else None
    at = box.get("replyTs") if box is not None else None
    return (shown if isinstance(shown, str) else None,
            at if isinstance(at, (int, float)) and not isinstance(at, bool) else None)


def _box_of(board, card):
    """The card's box in the board's state (GET /state), or None when the card is gone. Raises BoardError when the
    board cannot be reached or refuses."""
    status, state = board.call("GET", "/state", timeout=60)
    if status != 200 or not isinstance(state, dict):
        raise BoardError("the board answered %s to the request for its state" % status)
    return next((b for b in state.get("boxes") or [] if isinstance(b, dict) and b.get("id") == card), None)


def post_result(board, card, text, op, last):
    """Post a result on the card, which the lane holds no claim for (POST
    /reply naming no claim): under the operation id op, made once for it, so
    the same post sent again after its answer was lost lands once (the board
    answers it as it did the first time); only while the card's last reply is
    still last (last_reply); and only while nothing of the person's waits on
    the card and the lane does not hold it (idle). (outcome, answer): outcome
    "posted" once it is on the card (or was, by this op), with the board's
    answer, which names the reply made and the one it followed; "waiting" when
    words wait on the card or the lane holds it, and "answered" when the card
    got another reply since, each with None. Raises Refused when the board
    turns the text down, and BoardError when it cannot be reached."""
    query = {"box": card, "op": op, "last": last, "idle": "1"}
    status, posted = board.call("POST", "/reply", query, body=text.encode("utf-8"))
    if status == 409 and isinstance(posted, dict) and posted.get("waiting") is True:
        return "waiting", None
    if status == 409 and isinstance(posted, dict) and posted.get("answered") is True:
        return "answered", None
    _refused_unless_ok(status, posted)
    return "posted", posted


def typing(board, card, claim, timeout=TYPING_TIMEOUT):
    """Tell the board the agent's words are coming in for the card now, under
    the claim with the receipt claim (POST /agent-typing), which shows three
    dots under the person's last message there for a moment. True when the
    board took it; False when the lane holds no such claim on the card (the
    reply landed, and the card may be claimed again since); None when the
    board does not know the call (a 404: a board older than this operator,
    whose answer to a call it does not know carries no seal). Raises
    BoardError when the board cannot be reached, or another answer cannot be
    checked as the board's."""
    try:
        status, said = board.call("POST", "/agent-typing", {"box": card, "claim": claim}, timeout=timeout)
    except Unsealed as unsealed:
        if unsealed.status == 404:
            return None
        raise
    if status == 404:
        return None
    return status == 200 and _ok(said)


def take_worker_card(board, lane, agent, worker=None, timeout=WORKER_CARD_TIMEOUT):
    """Ask the board which card the agent named for the subagent that is
    starting (POST /worker-card/take, which the agent's own call before the
    start made): with worker, the code name the start carries, the call for
    that worker is handed over, once, else the agent's call that names no
    worker (the runbook's call from before worker=), and every other call
    stays; with
    none, the agent's oldest call is, and the board forgets every other call
    of the lane. (card, known): card is the card's id when the board
    answered 200, ok, with a box that is a non-empty string, else None (no call
    waited, or its card is gone or another project's now); known is False for
    a 404 or a 403, sealed or not (an Unsealed with that status too): a board
    older than this operator, or a door that does not let the route through,
    which is asked no more. Raises BoardError when the board cannot be reached,
    or another answer cannot be checked as the board's."""
    asked = {"project": lane, "agent": agent}
    if worker:
        asked["worker"] = worker
    try:
        status, said = board.call("POST", "/worker-card/take", asked, timeout=timeout)
    except Unsealed as unsealed:
        if unsealed.status in (404, 403):
            return None, False
        raise
    if status in (404, 403):
        return None, False
    box = said.get("box") if status == 200 and _ok(said) else None
    return (box if isinstance(box, str) and box else None), True


# a headless ticket's id (the board's list of tickets no card shows, one for each message of the operator's own with
# no card attached that a subagent started in, and one for each request on an Omni ticket): h and a number, which a
# card's id never is (lanes.py, "Headless tickets")
TICKET_ID = re.compile(r"h[1-9][0-9]*")


def is_ticket(card):
    """Whether a card id is a headless ticket's: the operator ties a subagent started with no card to one, and the
    board shows the person no card of that id."""
    return isinstance(card, str) and TICKET_ID.fullmatch(card) is not None


def new_ticket(board, lane, kind, op, timeout=WORKER_CARD_TIMEOUT):
    """Ask the board to make a headless ticket for a turn of the agent's that has no card (POST /headless), once for
    the operation id op however often it is sent: kind names the turn (handoff, wake, ...). (id, known): id is the
    ticket's when the board answered 200, ok, with one; known is False, with no id, for a 404 or a 403, sealed or
    not (an Unsealed with that status too): a board older than this operator, or a door that does not let the route
    through, which is asked no more, as for /worker-card/take. Raises BoardError when the board cannot be reached,
    or another answer cannot be checked as the board's or is not a ticket."""
    asked = {"project": lane, "kind": kind, "op": op}
    try:
        status, said = board.call("POST", "/headless", asked, timeout=timeout)
    except Unsealed as unsealed:
        if unsealed.status in (404, 403):
            return None, False
        raise
    if status in (404, 403):
        return None, False
    ticket = said.get("id") if status == 200 and _ok(said) else None
    if not is_ticket(ticket):
        raise BoardError("the board answered %s to the request for a headless ticket" % status)
    return ticket, True


def send_live_work(board, lane, run, seq, ids, timeout=LIVE_TIMEOUT, turns=None, events=None, waiting=None,
                   green=None, paused=None):
    """Tell the board, whole, which cards of the lane have work running
    (POST /live-work): the board makes exactly those cards' flags up and every
    other card of the lane's down, so which cards are green is the operator's
    to say. run is made once for each start of the operator, seq counted for
    each lane within it, so the board takes a message that arrives late or
    twice for what it is (stale). turns and events are the rules' view of the
    same moment (events and rules in the board's server.py): the cards a turn
    of the agent is open on, and what started or ended since the last list the
    board took, each with its n. waiting is the listed cards that are green only
    for workers a network drop killed: the board holds their time. paused is the cards that are not on the list
    because their workers were stopped for a handoff, whose notes the new conversation is to carry on: the board
    keeps them green and holds their time too, and its pages draw them paused (an older board ignores the field).
    green, from a paired server's operator alone,
    is its own count of the seconds its agent worked on cards, {card: seconds}: the board takes it as the cards'
    totals (its door only; on this Mac's own port it is ignored). (said, known): said is the board's answer
    when it took the list, {"ok": true, "cards": [the ids it took]}, or
    {"ok": true, "stale": true}; known is False, with no answer, for a 404 or a
    403, sealed or not (an Unsealed with that status too): a board older than
    this operator, or a door that does not let the route through, which then
    gets the list at the 30-second rounds only. Raises Refused when the board
    turns the list down (a 400, as for a project that is gone from it), and
    BoardError when it cannot be reached, answers something else or the answer
    cannot be checked as the board's."""
    sent = {"run": run, "seq": seq, "cards": sorted(ids)}
    if turns is not None:
        sent["turns"] = sorted(turns)       # the cards a turn is open on, for the board's rules (card.settled)
    if events:
        sent["events"] = list(events)       # turns and workers that started or ended, each once by its n
    if waiting:
        sent["waiting"] = sorted(waiting)   # the listed cards green only for workers a network drop killed
    if paused:
        sent["paused"] = sorted(paused)     # the cards whose work is paused for a handoff, none of them on the list
    if green:
        sent["green"] = {card: round(seconds, 1) for card, seconds in green.items()}    # a server's own count
    body = json.dumps(sent).encode("utf-8")
    try:
        status, said = board.call("POST", "/live-work", {"project": lane}, body=body, timeout=timeout)
    except Unsealed as unsealed:
        if unsealed.status in (404, 403):
            return None, False
        raise
    if status in (404, 403):
        return None, False
    if status == 400:
        problem = said.get("error") if isinstance(said, dict) else None
        raise Refused("the board turned down the list of cards with work running: %s" % (problem or status))
    if status != 200 or not _ok(said):
        raise BoardError("the board answered %s to the list of cards with work running" % status)
    return said, True


def _line(board, card, text, op=None, doing=False, steps=None, alone=False):
    status, posted = _post(board, card, text, op=op, doing=doing, steps=steps, alone=alone)
    _refused_unless_ok(status, posted)
    return posted


def _refused_unless_ok(status, posted):
    if status != 200 or not _ok(posted):
        problem = (posted or {}).get("error") if isinstance(posted, dict) else None
        raise Refused("the board refused a line on the card: %s" % (problem or status))


def finish_card(board, lane, claim, first, ask, newest=None, notice=None, owed=None, released=None):
    """Have the agent's turn for a claim end well and post its answer. `first`
    is a function that returns the first turn once it has ended (the prompt for
    the claim, prompt_text, was sent already); `ask(text)` sends more and returns
    that turn ended. `newest`, when given, says whether this claim is still the
    newest hand-over of its card; one that is not posts nothing. `notice`, when
    given, is a Notice whose line the reply posted carries. `owed`, when given,
    is a function returning the blocked steps earlier turns left for this card,
    called once, when the post is made: they are staged with the turns' own
    (stage_steps) for the reply to take. `released`, when given, says whether the
    operator itself let the card's claim go (it asked the person for an OK on
    the card, and no answer took the claim's place): a card the lane no longer
    holds then was not answered by the agent, and the reply is posted on it all
    the same. A dict: card, title, turns (every turn
    asked), reply (the text posted: what the agent wrote, cut short or not, with
    the Notice's line after it, and an older board's lines for its blocked steps;
    "" for a reply of its blocked steps alone, which the board words itself; or
    None),
    released (nothing was posted and the lane's claim on the card was let go),
    why, a plain sentence, when the agent's whole reply was not posted, again
    (the card was handed over again), and unposted, the blocked steps no post
    carried, and held, how many replies the agent wrote that were not posted because new
    words came, folded, how many times the card was sent again because a turn on it
    ended as the next message was taken into it (a turn's folded_into, acp.Turn) with
    no answer for the card (folded_text; `ask` then sends it in a turn of its own, and
    after MORE_ROUNDS what such a turn wrote is posted as any), and filed, the
    section the reply's post landed in (done, docked or
    deferred), a turn cut short's too, when the person put the card there and no line
    of this claim told the agent so (the claim's own, or the words that came after it),
    else None: the caller then tells the agent, in a message of its own, which it
    decides on (FILED_AFTER).
    Raises BoardError when the board cannot be reached or refuses a
    call or a post, and whatever `first` and `ask` raise."""
    card = claim["box"]
    done = {"card": card, "title": claim.get("title"), "turns": [], "reply": None, "released": False, "why": None,
            "again": False, "unposted": [], "held": 0, "filed": None, "folded": 0}
    taken = []
    shown = _named(claim.get("filed"))    # the section the agent was last told the card stands in

    def landed(posted):
        # the section a post of what the agent wrote landed in, kept when no line told the agent of it
        section = _named(posted.get("filed")) if isinstance(posted, dict) else None
        if section and section != shown:
            done["filed"] = section

    def steps():
        if owed is not None and not done.get("owed"):
            done["owed"] = True
            taken.extend(owed() or [])
        return taken + steps_of(done["turns"])

    def let_claim_go():
        """Nothing is posted: the lane's claim on the card goes, unless a request let it go already."""
        if not (released is not None and released()):
            done["released"] = release(board, card, claim.get("ack"))
        return done

    rounds, turn = 0, first()
    while True:
        done["turns"].append(turn)
        if newest is not None and not newest():
            # checked before /fresh, which would hand the newer claim's words to this turn
            done["why"] = "the card was handed over again, so the newer turn answers it"
            done["again"] = True
            done["unposted"] = steps()
            return done
        if turn.stop_reason != "end_turn":
            # cut short: what it wrote is posted as it is, read against the board's state (see the top)
            done["why"] = "the turn stopped with %r, not at its end" % (turn.stop_reason,)
            unheld = released is not None and released()
            reply, found = turn.last_message(), steps()
            told = notice.line() if notice is not None and reply.strip() else ""
            stage, old = _carried(board, card, found)       # the steps staged, or an older board's lines
            lines = "\n\n".join(part for part in (told, old) if part)
            # what is tried, in order: (the words, the stage its reply takes, whether the steps are all it is)
            if reply.strip():
                attempts = [(reply + "\n\n" + lines if lines else reply, stage, False)] if lines or stage else []
                attempts.append((reply, None, False))
            else:
                attempts = [("", stage, True)] if stage else [(old, None, False)] if old else []     # the steps are all it gave

            def put(words, staged, alone):
                if unheld:
                    return _line(board, card, words, steps=staged, alone=alone)
                return let_go(board, lane, card, words, steps=staged, alone=alone)
            for text, staged, alone in attempts:
                try:
                    posted = put(text, staged, alone)
                except Refused:
                    continue
                if not posted:
                    done["unposted"] = found        # the card was answered, or taken back
                    return done
                done["reply"] = text
                landed(posted)
                if staged is None and text == reply and (lines or stage):
                    done["unposted"] = found        # the reply went alone: the steps are still to be posted
                elif told:
                    notice.posted(told)
                return done
            return let_claim_go()       # nothing to post, or the board turned it down: its steps go with it
        if rounds >= MORE_ROUNDS or (released is not None and released()):
            # no more checks for new words: what comes now waits for the next hand-over. A card
            # whose claim a request let go is not the lane's, and /fresh would hand over the
            # words of the card the lane holds instead
            fresh = {"box": holding(board, lane)}
        else:
            status, fresh = board.call("GET", "/fresh", {"project": lane})
            if status != 200 or not isinstance(fresh, dict):
                raise BoardError("the board answered %s to the check for new words" % status)
        held = fresh.get("box")
        if held != card and not (released is not None and released()):
            # the claim is gone or moved on: the agent answered the card itself
            # (a reply releases the claim), or the board took the card back
            done["why"] = ("the agent answered the card itself, so nothing was posted" if held is None
                           else "the lane's claim moved to another card, so nothing was posted")
            done["unposted"] = steps()
            return done
        if held == card and (fresh.get("messages") or fresh.get("widget_messages")):
            text = more_text(card, fresh)
            shown = _named(fresh.get("filed")) or shown
            if turn.last_message().strip():
                done["held"] += 1       # a reply was written and is not posted: the new words went instead
        elif getattr(turn, "folded_into", None) and rounds < MORE_ROUNDS:
            # the turn ended as the next message was taken into it (acp.Turn.folded_into), and the agent did not
            # answer the card itself in the turns that went on: what it wrote before is no answer, so the card
            # goes to it again
            done["folded"] += 1
            text = folded_text(prompt_text(claim), card)
        else:
            reply = turn.last_message()
            if not reply.strip():
                done["why"] = "the agent wrote no message to post"
                found = steps()
                if not found:
                    return let_claim_go()
                stage, old = _carried(board, card, found)
                if stage:
                    _line(board, card, "", steps=stage, alone=True)     # the blocked steps are all the turn gave
                    done["reply"] = ""
                else:
                    _line(board, card, old)
                    done["reply"] = old
                return done
            told = notice.line() if notice is not None else ""
            found = steps()
            stage, old = _carried(board, card, found)
            lines = "\n\n".join(part for part in (told, old) if part)
            status, posted = _post(board, card, reply + ("\n\n" + lines if lines else ""), steps=stage)
            if (status != 200 or not _ok(posted)) and (lines or stage):
                status, posted = _post(board, card, reply)      # the steps were not worth losing the answer for
                lines = told = ""
                done["unposted"] = found
            if status == 200 and _ok(posted):
                done["reply"] = reply + ("\n\n" + lines if lines else "")
                if told:
                    notice.posted(told)
                landed(posted)
                return done
            done["unposted"] = []
            problem = (posted or {}).get("error") if isinstance(posted, dict) else None
            if not problem or rounds >= MORE_ROUNDS:
                done["why"] = "the board refused the reply: %s" % (problem or status)
                return let_claim_go()       # nothing more is posted: its blocked steps go with it
            text = "The board refused your reply: %s\n\nWrite the whole reply again." % problem
        rounds += 1
        turn = ask(text)


REPORT_ERROR_MOST = 1500  # characters of a failure's raw error a reply's report carries


def _post(board, card, reply, claim=None, report=None, op=None, doing=False, steps=None, alone=False):
    query = {"box": card, "claim": claim} if claim else {"box": card}
    if op is not None:
        query["op"] = op
    if doing:
        query["doing"] = "1"
    if steps:
        query["steps"] = steps      # the stage of blocked steps the reply takes (stage_steps)
        if alone:
            query["alone"] = "1"    # the reply is those steps and no words
    if report is not None:
        query["report"], query["error"] = str(report[0]), _cut(report[1], REPORT_ERROR_MOST)
    return board.call("POST", "/reply", query, body=reply.encode("utf-8"))


def _ok(posted):
    return isinstance(posted, dict) and posted.get("ok") is True


def serve_card(board, lane, agent_name, ask, wait_seconds=30):
    """Take the lane's next card, have the agent answer it, post the answer.
    None when no card came within wait_seconds. Otherwise what finish_card
    gives."""
    claim = take_card(board, lane, agent_name, wait_seconds)
    if claim is None:
        return None
    return finish_card(board, lane, claim, lambda: ask(prompt_text(claim)), ask)
