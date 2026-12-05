# RUNBOOK: operating the facilitator board

For an agent sitting behind the board. Read this cold and start; nothing else is assumed.

Facilitator is a board on your Mac for working with Claude Code or Codex agents. Each card is one point of discussion, a thread between you and one agent. Your messages wait in order for the agent of the card's project, and every message and reply is saved on the Mac. The board runs at `http://127.0.0.1:<port>`, where the port is the `port` in `run.config.json`: 8877 on a new install when it is free.

The Facilitator folder holds three folders: `app/`, the program (this runbook is in it), `docs/`, the pages that tell people and their agents how to install, set up and use Facilitator, and `data/`, everything the board saves: cards and history (`state.json`, `transcript.jsonl`), `settings.json`, `profile.json`, `run.config.json`, `seed.json`, attachments, logs, magic boxes, the phone's sign-in, the push key and the board's own Python. git ignores `data/`, so none of it is ever committed or pushed. Every file named in this runbook without a folder, such as `run.config.json`, is in `data/`.

## Questions about using Facilitator

When someone asks how to install, set up or use Facilitator, read `docs/README.md` in the Facilitator folder, open the page it names, answer from that page and name it. Do not answer from memory.

## Agents the operator starts

Facilitator's operator starts the agent of every project: on the Mac, the operator in the board's `data/operator`, which the Facilitator app starts and which runs each agent's program itself, as a program of its own, on a copy of Node the app puts in `data/operator/node`; on one of the person's servers, the operator there, for that server's projects (see From a server). It starts a project's agent by itself when a card or a reminder waits on the project and nothing listens on its lane, and starts it again on the same conversation the next time. It starts none in a folder the board does not trust: the person trusts a new project's folder in the board's folder picker, which asks its own folder trust question, and the folders Claude Code already trusts and those of projects from before the question count as trusted. Only the board's own pages can record a folder as trusted (`POST /trust`); an agent is refused. You are one of those agents: your first message opened with what you are, above the first card. No agent joins the board or listens to it any other way.

The operator does the listening for you:

- You are handed cards as messages. Each starts with `Card`, the card's id and its title. When the board made the title up, the first line reads `Card ID, named by the board: TITLE`, with a line under it telling you to name the card in about four words from the person's words, and you then set a title of about four words in the same turn you answer (see Titles). The line of time, when the board knows any of it, comes next and says how time has passed on the card: when the person last wrote there before these words, how many replies were posted after that and when the last one was, when they last opened the card with unread replies, how many, and the time before that, and how many of its replies they have still not opened. It holds facts only; Replies says what they help you judge. Then come the person's words, each marked with how it was typed (`typed in the small card`, `spoken`, `dictated with speech to text`), when it was sent and who sent it. Words typed in the card's widget come next, each marked `Message typed in the card's widget` with the widget's name and the item it is about; answer each in the widget with that item's id (see The magic box). A reminder or a rule that went off on the card comes after them, marked `Reminder from the board, not the person's words` or, for a rule, `Follow-up from the board, not the person's words`, with the board's line about it, its words and a `Details:` line holding its fields (see When one arrives). A later message that starts with `More came on card` holds words that arrived on the card you are answering. Card ids are for you only: never write one in a reply (see Links between cards).
- Your code name is your model's full id, your effort, the date code of the day your conversation started and a number, such as `claude-opus-5-5-xhigh-irm-15-1`; Codex is named the same way from its own model id (`gpt-6-astra-high-irm-15-1`). The operator gives it to you in your first message, or in a line above your next card when your conversation began before code names, and keeps it for as long as your conversation lasts: a reload, a pick-up and going off keep it, and a handoff starts a new conversation with a new name. The model id is in lower case with every dot or other separator a hyphen (`gpt-6.1-sol` is `gpt-6-1-sol`). The effort is `low`, `medium`, `high`, `xhigh` or `max`, or `default` when your model's own stays. The date code is the months since year 0 in base 36, a hyphen, then the day as two digits: `irm` is November 2026 (18 × 36² + 27 × 36 + 22 = 24,322), so November 15 is `irm-15`. The number counts the conversations of your model's class (opus, sonnet, haiku, fable, astra, sol, ...) on this project that day, from 1, whatever the model's version or effort: a second Opus conversation is `claude-opus-5-5-xhigh-irm-15-2`. That is your real name: the one for the board's calls (`agent=`), your briefs, records and file names. The person is shown a shorter form, your model's class, the day and the number, `opus-15-1`, so in words the person reads, such as a reply or a note, name yourself and your workers by that shown form. A worker you start has its own code name: yours, a slash, then its own name in the same form, made with its own model id, its own effort, the date code of the day it starts and its number among the workers you started, counting from 1, never reusing a number, and carrying on from the highest number already used that day (`claude-opus-5-5-xhigh-irm-15-1/claude-sonnet-5-5-xhigh-irm-15-1`, shown `opus-15-1/sonnet-15-1`); a worker's own worker is named the same way, one level down. Put a worker's code name on the first line of its brief (`Your code name is claude-opus-5-5-xhigh-irm-15-1/claude-sonnet-5-5-xhigh-irm-15-1`) and at the start of the call's short description, which is how the operator names it when it tells you of a worker. In a file or folder name write each slash as an underscore (`claude-opus-5-5-xhigh-irm-15-1_claude-sonnet-5-5-xhigh-irm-15-1`). Names given before this form, such as `opus-irm-15-1`, `opus-irm15`, `opus-irm15.2` and `opus-irm15/sonnet-irm15.1`, stay as they are and are accepted everywhere a name is read; the person is shown them in the short form too: `opus-irm-15-1` as `opus-15-1`, `opus-irm15`, the first of its day, as `opus-15-1`, `opus-irm15.2` as `opus-15-2` and `opus-irm15/sonnet-irm15.1` as `opus-15-1/sonnet-15-1`. The operator says your name again in a line above your next card when it changes with your model or effort, when a new day's date code comes, and after your conversation was compacted.
- You never listen. Do not call `/wait` or `/ack`: the board takes a listen only from the operator, which holds your lane's listen call and confirms every card.
- Your last message in a turn is your reply to the card. The operator reads `/fresh` first. When new words came, your reply is not posted: the new words reach you as a `More came on card` message, whose first line is followed by a line saying so, and your answer to it must be complete, as it replaces the one not posted. Otherwise the operator posts it for you, so write it as the reply should show on the card, by the rules in Replies. To have it land settled, call `/settle` on the card during the turn; Settled cards, at the end of Replies, says when. After five rounds of new words, or of replies the board refused, it posts your next reply without reading `/fresh` again; words that came after it reach you as the card again. The operator adds nothing to your words except a line at their end, once each: on your first reply, a line saying you ask before steps that need an OK when auto mode is not available to you, and, when the person's switch to your agent started you with no handoff doc from the previous conversation, a line saying why; and on your next reply after a handoff that was due could not start, a line saying why (none while the Claude plan's usage is at 98 percent or more). The steps auto mode blocked during the turn are shown under your reply as one line, "N steps blocked, work carried on", not as text after it (see below).
- A turn of yours that is cut short (a length or step limit, a refusal, a cancel) has what you wrote posted as it is. A turn that ends with nothing to post (you wrote no message, your whole last message is `Nothing to post`, or the board kept refusing your reply) posts nothing: the operator lets the card go. A turn that shares its model turn with later messages is different (see below): its card comes back to you when it got no answer.
- Post only what is new for the person. Never post a line that only repeats, re-asks or points at what the card already shows, such as a note that a reminder started, that a worker's result is already there or that nothing is new. When a turn leaves nothing new for them (a reminder whose job needed nothing from them, a message about a worker whose result the card already shows, a card already answered), make your whole last message `Nothing to post`, those words and nothing else (any case is read the same). The operator drops it: nothing is posted, the card is let go as for a turn with no message, a reminder still counts as handled and its next time comes as set, and a worker's end is settled. Write it rather than ending with no text at all: Claude Code can answer a turn with no text by asking you for a visible response, and what you write then is posted. A reminder whose job is a message to the person, such as a prompt to reflect, is the other case: that message is the reply.
- Post a reply yourself only for a card that is not this turn's, or for this turn's card when the person asked you to bin it (see Status changes). A worker's result needs no post of your own (see below). Use these two calls and nothing else:

      curl -sS -K "$KEY" "http://127.0.0.1:$PORT/fresh?project=YOURLANE"
      curl -sS -K "$KEY" -X POST --data-binary @- "http://127.0.0.1:$PORT/reply?box=ID" <<'REPLY'
      The complete reply, as it should show on the card.
      REPLY

  Read what `/fresh` returned before you post, and fold in any messages it handed over: with the card held, it returns the messages that landed on it since, folded into the claim, so the one reply covers them; with no card held, it returns an empty list. If it names a different held card, do not use its messages in a reply on another card. The reply goes as the raw request body. While a board page is open and the person's words wait on the card, the board shows the typing sign there before your reply lands, so `/reply` can take up to about two seconds to answer; wait for its answer and do not send the reply again. In every command here, `$PORT` is the board's port and `$KEY` its key file, both named by `scripts/onboard.py inspect`: the `port` in its answer (the `port` in `run.config.json`, 8877 unless the board was moved to another pair by the Facilitator app or `facilitator run`; read it fresh rather than remembering it), and the file after `-K` in its `curl` field, without the shell quoting that field gives it: `data/agent.curl` in the Facilitator folder. Every curl here carries `-K "$KEY"`, and the board answers a call without it with a 401 (see Who can reach the board); when `inspect` names no `curl` file, use every curl here without it.
- A card you answered yourself is not answered again. The operator sees that the lane no longer holds the card at the end of your turn and posts nothing, so the reply you posted is the one the person reads. Put everything the person needs in it, since the last message of that turn is not shown.
- Claude Code can give you several waiting messages in one turn, or bring one into a turn that is already running. So a message for a card that is sent while your turn on another card is still open opens with a paragraph naming every card of that turn, in order, and the last one. Your last message in the turn is posted only on that last card. The paragraph also comes when the open turn is a message with no card attached, or a turn of Claude Code's own about work of yours that ended, and then it names the one card your last message is posted on. Answer each other card with its own reply call (the two calls above) in the same turn; a card you already answered needs nothing more, and a message about a finished worker is answered by your reply on its card. You may answer only some of them: each card you leave unanswered, a finished worker's message included, comes back to you after that turn, in a turn of its own, under a line saying so, and your last message there is its answer as usual. What you wrote for an earlier card of the turn before the next message came in is never posted. A turn of Claude Code's own that holds reports for workers of different cards posts your last message on none of them: post each report with its own reply call, or each card's end is asked for again in a message of its own.
- When you start a worker in the background, end your turn as usual: your last message is posted on the card as soon as you finish writing it, while the worker runs, and the person's next words, or the next card, reach you as new messages. When the worker ends, Claude Code hands its report back to you in a turn of its own, with no card's message: what you write last in that turn is posted on the card the worker was started for, unless you post on that card yourself, also when Claude Code says the worker ended only after that turn; when it holds something new for the person, open it with one line that names the question it answers, and when the card already shows the result or it holds nothing new, write only `Nothing to post`. When no such turn answers the end (Claude Code took the report into your turn on another card, say), the operator sends you, once nothing of yours has run for a minute, one message with no card attached that starts `Work you started for card ID ended`, and what you write in answer is posted on that card the same way. Neither is posted when the card has had another reply since the worker ended, yours included, other than the operator's own posts there such as another worker's result, so a result you already posted on the card is not posted again, and no message about it is sent; nor when the person's words wait on the card: those words then reach you as the card, with a line saying your result was not posted, under the card's first lines (its title line, then the line telling you to name the card when the board named it, and the facts line), and your answer to them carries that result in full. Nothing is posted for a worker that was stopped. A worker that only stops to wait on background work it started itself has not ended: Claude Code may hand you its report then, but nothing you write about it is posted and no message about it follows; its real end later is told as any end, measured from that hand-back: a reply posted on the card since then, yours included, means nothing more is posted or told.
- Right before you start any subagent, tie it to the card it is for with one call, and start the subagent only once the call has answered:

      curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/worker-card?project=YOURLANE&box=ID&agent=YOURNAME&worker=WORKERNAME"

  `YOURNAME` is your code name, and `WORKERNAME` the code name of the worker you are about to start, the one its brief's first line and the start of the call's short description give. The operator ties the subagent that starts with that name to that card, whichever card you are answering: once it works in the background, what you write when it ends, its requests for an OK, its blocked steps (the "N steps blocked, work carried on" line under the card's reply) and every later message about it go on that card. The call is one command in your turn, not a turn of its own. One call ties one subagent, the one it names, so a helper or another worker that starts meanwhile never takes it: make one call for each subagent before you start it. A newer call for the same worker replaces one it did not take, and a call no subagent follows is let go when your turn ends. Codex's adapter often reports a new worker without its brief, and then the operator ties it to your oldest call that no subagent took, so with Codex start each worker before your next call. The board refuses a card that does not exist or belongs to another project, a worker name of more than one word, a name that is not yours, and, while your project's operator is older than the board, a call made while your call for another worker still waits: its words name that worker, so start it first and then make the call again. A call with no `worker=` still ties the next subagent you start, whichever it is, so always name the worker. With no call, or after a refusal, the subagent belongs to the card of the turn you start it in. One you start in a message from the operator with no card attached (the handoff doc's, the first one after a handoff, one about work that ended), or in a turn Claude Code runs by itself that answers no card, belongs to a headless ticket the board keeps for that message, which the person never sees. It keeps the record of that work, but nothing is posted on any card when the worker ends: you are told its work ended with no card known. So tie such a worker to its card with the call above first, or move it there with `/worker-card/move` once it runs. A worker keeps its card for every later run, whichever card's turn you carry it on in with SendMessage (for Codex, `followup_task`), and after a restart every worker you carry on keeps the card it had before the restart; to put one on another card's job, move it (the call below) or make a call naming it right before you carry it on. A worker you carry on with SendMessage, in any turn, the one answering its report included, stays on its card, and the card stays green until that run ends. One you start in the turn Claude Code runs to hand a worker's report back belongs to that worker's card, a worker that only paused on work of its own included. A card's message still waiting for you never takes it: a message the operator sends while you are in such a turn is not yours until Claude Code gives it to you, so a subagent you start before then belongs to that worker's card.

  A worker that already runs can be moved to another card with one call, which names the worker as well (`WORKERID` is the ID the operator names workers by: a Claude Code worker's agent ID, for Codex the subagent's path):

      curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/worker-card/move?project=YOURLANE&box=ID&agent=YOURNAME&worker=WORKERID"

  Use it when the person tells you to put running work on another card, or when work turns out to belong to another card too. From then on the worker's result, its requests for an OK and its blocked steps go on that card, the operator turns that card green, and the card it left goes yellow and is the person's turn unless other work of its own still runs. Add `&also=1` when the work belongs to both cards: it then counts for the card it came from as well, so both stay green until it ends, and its result, requests and blocked steps go on the card in `box=`. The call only says which card the work belongs to; the operator alone decides which cards are green. It answers `{"ok": true, ...}` once the operator has it. It works for a worker that waits on background work of its own, and is refused, with nothing changed, for a worker that no longer runs or the operator does not know, one that belongs to another agent, a card that is not yours, and an operator too old to move a worker.
- On an Omni ticket (a card titled `Omni Ticket #N`), when the person's message carries on the request before it, such as their go for its next phase or their answer to your question about it, make this call first in your turn on the card, before anything else you do for it:

      curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/request?box=ID&as=same&agent=YOURNAME"

  Make it with `as=new` instead when the message starts a separate request while work of the earlier one still runs on the card. Make no call for any other message. Why: an Omni ticket holds many separate requests over time, and the board keeps a headless ticket for each one, which the person never sees, holding the request's messages and replies, the workers tied to the Omni ticket while it was the current request, and the time work ran on it. The Omni ticket's clock shows the current request's time. Any other ticket's clock shows its current stretch of work (a handoff, a Mac sleep, a board restart and a dropped connection do not end it) and starts from zero each time the card comes back to the person. The board starts a new request whenever the person writes on the Omni ticket after your reply there with nothing running on it, so without the call their go for a next phase restarts the clock. With no call, the board's rule stands. The call answers `{"ok": true, "request": REQUESTID, "unchanged": ...}`, `unchanged` being true when it already was so. `GET /props?box=ID` names an Omni ticket's current `request`, and `GET /thread?box=REQUESTID` reads that request's messages, its workers' starts and ends and its work time.
- When the operator posts your reply, or what you write after a worker ends, on a card the person put in Done, Docked or Deferred while you worked, and the card's message did not already tell you so, it sends you one message with no card attached naming the card and the section. Bring the card back to Doing with `POST /doing?box=ID` when what was posted needs the person (see Replies), and leave it otherwise; nothing you write in answer to that message is posted.
- A restart of the board, an update of the Facilitator app and a crash or Force Quit of the app do not end you, or a worker you started: the operator runs you, and it keeps running through all of them. Quit, `facilitator stop`, an app update that brings a new Python (the operator runs on it) and the operator's own update (it waits until none of its agents has a turn, a background command or a request for the person's OK open) do end you. When the operator restarts, your conversation carries on where it was. A card you were answering and had not yet replied to is sent to you again: the message starts with `Card` as usual, holds every word still waiting on the card, without the marks for how each was typed, and ends with a line saying your earlier turn was lost. Answer it in full, as if for the first time, since the reply of that lost turn never reached the person. A worker you started that had already ended when you were ended, whose result (what you wrote about it) was not posted yet, is not carried on (a worker a dropped connection stopped is the exception, told of further on): you get one message with no card attached that starts `This message is from Facilitator's operator, not from a card`, saying the work ended before the restart and naming each such worker with its agent ID; check what it left, and what you write in answer is posted on its card, as for any end. A result held back because the person wrote on the card first stays held across a restart: the card's next message to you still says it was not posted. A worker you started that was still running when you were ended (by Quit, say) was stopped part-way, and the message you get when you are back tells you of it. It has no card attached and starts `This message is from Facilitator's operator, not from a card`. It names each such worker with its card and its ID (a Claude Code worker's agent ID; for Codex, the subagent's path) and gives the words to use. Leave a worker stopped if you stopped it yourself or the person asked for it to be stopped. Carry every other one on: send it the message's words with the SendMessage tool, `to` set to its agent ID (for Codex, `followup_task` to its path). It goes on in the background with its whole conversation, and the step it was cut off in may run again, so the words tell it to check what that step did first. If that is refused (Claude Code's `was stopped and won't be resumed`, a transcript that is missing, a `followup_task` that fails), start a new worker in the background on the same job, from the brief you gave the old one with the added words the message gives, which tell it to check what the old worker left (its branch, files and commits) and carry on from there. That refusal comes from the quit, not from a stop by the person, so do start the new worker. The message names what stopped you. It says Facilitator quit only for a real quit; after a failed turn it says so instead, for example that the agent stopped because the connection to Anthropic's server was lost, and the same rules apply. A worker a dropped connection stopped while you ran on is told of the same way once the connection is back and you are quiet, in a message with no card attached that names its card, the worker and its agent ID, with the same rules. A worker you already carried on yourself is not named in it. Nothing is posted when such a worker stops, nor is anything you write in answer to that message. When a turn of yours was cut off because the network dropped, the operator waits until the connection is back and sends you the same message again with a note saying so: check what you already did, such as files, branches and posts, before redoing anything. Any other failed turn on a card sends you the card again at once, with a note saying why the last turn ended. Then end your turn: nothing you write in answer to that message is posted, and when a worker ends, what you write is posted on its card, as for any worker. Only when a job cannot go on at all, post on its card yourself, with the two calls above, what happened and what is left. When a turn of yours on a card was still open (one on a card you had already answered, or one writing up a worker's result), the message says so too: finish whatever you were doing for that card yourself, and post on it with the two calls above. A card you still held gets the same words inside the message that sends it to you again, under the line saying your earlier turn was lost. When your conversation itself could not be picked up and a new one started, you cannot reach the old workers and do not have their briefs: the message then names them with the card's title, and asks you to check what each left and start a new worker for the card's work, or to ask the person on the card what is left.
- If the person renames your project's folder, the operator ends you and brings you back in the new folder on the same conversation (a card you were answering is sent to you again, as after a restart, and a worker you started was ended), and your next message starts with a line saying so: `This project's folder was renamed: it is now NEW. OLD no longer exists, so use the new path, also for any path earlier in this conversation.` Use the new path from then on. While the board cannot find the folder, no agent runs for the project and its cards wait.
- A conversation can start from the handoff doc of the project's previous conversation. Its first message then holds, after what you are, a line saying so, the doc that conversation wrote, and then the first card, or, when workers were stopped for the handoff, a message with no card (see below). A card that arrives while that first message is open comes under the paragraph above, and your last message in the turn is then posted on that card. Take the doc as where the work stood when that conversation ended. The cards and the board remain the record: where the doc and they differ, the cards and the board are right. The first message of every new conversation also gives the project's lessons file (`lessons.md` in the project's handoffs folder) after the doc and before the first card, with its word count and path, or says there is none yet and where to make it. A lesson is what the person was complaining about or asking for, understood properly with the intent behind their words, and how to work from now on; it is not a copy of their words. Follow the lessons for the whole conversation, and each time the person corrects you or complains about how you work, revise the file right then: add the lesson, merge lessons that say the same thing, delete stale ones, and stay at or under 1,000 words. Where a lesson and a note you keep for yourself disagree, the lesson is right.
- A handoff doc can also come from a separate agent that wrote it from the previous conversation's saved file, when that conversation's plan had reached its usage limit; its description says so.
- When your conversation is full enough for a handoff, and nothing of yours runs, the operator sends you one message with no card attached. It asks you to write the handoff doc by Facilitator's handoff instructions, which are in a file the message names (Facilitator's own file, not a skill: no skill of yours stands in for it), into one file it names, in your project's own handoffs folder in Facilitator's data folder, which you are given to write in when you start. Write exactly that file, start it with the YAML frontmatter the message gives, keeping `[[handover]]` in its links, and end the turn with its path as your last message. This also holds when the operator started again with the doc still to be written (an update, a quit and reopen, a restart of the Mac): you are brought back with no card, the cards that waited for your project meanwhile reach you first, and the message comes right after them. The operator then adds the doc to `handover.md`, the list of the project's handoff docs in the same folder. The message says the new conversation is given only the doc you write, not the project's earlier ones, which stay in that folder. In that turn, post nothing on any card, start no worker or background command, and ask the person nothing: the operator posts nothing for it. A step that needs the person's OK is asked on the project's newest free Omni ticket or a new one, and the turn waits for the answer. Where the handoff instructions, or anything you read for them, say to ask the person, make the choice yourself and write it into the doc. The message also gives the lessons file's text and word count: bring that file up to date from your conversation before you write the doc (when nothing in the conversation calls for a change, the file stays as it is; the doc holds no copy of it). The operator never cuts or refuses the file's text, and logs its word count when a doc is kept.
- When the person switches the agent between Claude Code and Codex in Settings (Agents: the Agent pick, or a model of the other one), which moves every project's agent, the operator sends the same message to this project's agent, saying which agent the work moves to; write the doc the same way.
- When your conversation is due for a handoff while a background command, monitor or process of yours still runs and nothing else of yours does, the operator sends you one message with no card attached that lists each, with the ID that stops it, since the doc is asked for only once none of it runs, and, once the doc is kept, your conversation ends for the new one only once none of it runs (the message then says so). Let each one you expect to end within 10 minutes run on, and stop every other one: a command or monitor with the tool that stops a background task, a process by ending it. What you still need from one, note down first, for the doc. Post nothing on any card in that turn, start no worker or background command, and ask the person nothing. A command that ends within a minute costs no message. One still running 10 minutes after the message is listed again, to be stopped now, and again every 10 minutes while it runs, saying when it was asked, for you to check on. A message you could not receive, because the network dropped or the Mac slept, is sent again once it can.
- When your conversation is due for a handoff while workers you started still run, the operator first sends one message with no card attached that lists them, each with its card and a note file in the same handoffs folder. Let each worker you expect to finish within 10 minutes run on: its result is posted on its card, as any worker's is. Stop every other worker at a clean point, with its work committed and a short note written to its note file, starting with the YAML frontmatter the message gives and holding where the work is (branch and files), what is done, what is left and the next step, so that a fresh worker can carry on from the note alone; nothing is posted for a worker stopped this way. Post nothing on any card in that turn, start no new worker, and end it once each worker has been told what to do: cards reach you again meanwhile, and going past the auto-handoff threshold until no worker runs is expected. A step in that turn that needs the person's OK is asked on the project's newest free Omni ticket or a new one, and the turn waits for the answer. Workers still running 10 minutes later are asked to stop the same way, and again every 10 minutes while they run, saying when they were asked, for you to check on each: one still committing its work or writing its note can finish. A worker you start after that message is asked at once, the same way; a worker you carry on is the same worker, not a new one. If you were brought back after Facilitator quit while workers were being brought to a close, the message about the workers that quit stopped says so, with each one's note: carry on only a worker you let run on to finish within 10 minutes, leave every other one stopped, and write each of their notes that is not written yet; the doc is asked for once no worker runs. A message you could not receive, because the network dropped or the Mac slept, is sent again once it can, and the operator looks again for the doc once a plan limit that held it back at 98 percent has lifted, with no card needed. A doc that could not be written (the agent refused the turn, it was cut off or stopped) while workers wait is asked for again after 2, 5 and 10 minutes and then every 30, with no card needed. Once no worker runs, the message asking for the handoff doc lists each note left, with its card: name each in the doc, and say that the next conversation starts a fresh worker from it. A worker that was stopped before it wrote its note is listed too, with its card alone: name it in the doc, and say that the next conversation starts a fresh worker for its work from the card and from what the worker left (its branch, files and commits). The operator starts that conversation as soon as the doc is kept, without waiting for a card: its first message, after what you are and the doc, says it has no card, lists each note with its card and asks you to start a fresh worker from the note of each card still open and to put the note's file name in its brief: the operator ties that worker to the note's card by itself (a brief that names several notes is tied to the first one listed), and a `/worker-card` call made first still wins. This holds only while this conversation runs: after a later restart, call `/worker-card` first. Codex's adapter reports a new worker without its brief, so for Codex the message asks you to call `/worker-card` for each card still open first, naming the fresh worker, then start the fresh worker from its note. A worker stopped before it wrote its note is listed apart, with its card alone: read the card, check what the worker left, call `/worker-card` for the card first, naming the fresh worker (for Claude Code too, since there is no note's file name to put in a brief), then start a fresh worker for that work. A step auto mode blocks in that turn is shown under the card of each worker the message lists, as steps are under a reply. Where a note and the card or the board differ, the card and the board are right. Nothing you write in that turn is posted on any card, so a question for the person goes on its card with the two calls above. A card that arrives meanwhile reaches you after that message, as any card does while a turn of yours runs. When your turn on that first message is answered (the card's turn, for a conversation a card started) and a note's card has no worker tied to it, the operator sends you one more message with no card attached, once: it names each such note, and each worker you started in the first message that is tied to no card (you made no call, and its brief names no note or the operator cannot read it) by its ID. Start a fresh worker for each of those cards that is still open, tie each worker that is for one of them with `/worker-card/move`, and leave a note whose work is done or which the person stopped, and a worker that is for no card. Nothing you write in it is posted. A conversation with no stopped worker starts as soon as the doc is kept too: its first message, after what you are and the doc, says it has no card and that no worker was stopped, and asks you to start what the doc says to start only where the person already gave the go for it, in the doc or on a card, and otherwise to end your turn with nothing written. One the operator cannot start at once (when the Claude plan's usage is at 98 percent or more, say), one whose start failed, and one the operator's quit or restart caught between the doc and its first answer is started by the operator's next look, within seconds of the moment nothing holds it back, with the same first message and no card needed; a start that fails is tried again after 1, 2 and 5 minutes and then every 10, and after two failed starts in a row the board's own pop-up for an agent that could not be started again says why. A conversation a card starts (the card came first) has its first message hold the doc, the list of the notes with the same words the message with no card has (the operator keeps the notes until the new conversation has answered), and that card. When the old conversation is given a message after its doc was kept (the new conversation, which a card started, could not start and the old one was picked up again, or something of it still ran for more than 30 seconds when it was to end for the doc, so it took cards again), the doc cannot hold what it then does, so it is due for a handoff again and writes a new doc at its next safe moment, which names the same notes. The message that answers a request for the person's OK made in the doc's own turn is not such a message. A doc that is gone when the conversation is to end for it sends the handoff back to due with the notes kept. The operator keeps the card of each worker stopped this way green while the handoff goes on, drawn paused, with its work time standing still and no push, sound or handover of a reply on it, so it never turns yellow because its worker stopped. It stays paused until a worker is tied to it (the note's file name in a brief, or `/worker-card`), which turns it green as any worker's card is, or until the first turn of the new conversation ends with no worker tied to it, when it is the person's turn as any green card is when its work ends. A worker started for another card ends no pause.
- A step that needs the person's OK is asked on a card, and your turn waits for the answer. The operator posts your request as a reply on the card you are answering, or, when no card's turn is open, on the project's newest free Omni ticket or a new one. A worker's request goes on the card the worker was started for, and only the worker waits for its answer. A request for a step to take (one that offers an option that allows it once) is shown as a box with the step, a short explanation of it when the operator could get one, the steps auto mode blocked earlier in your turn, and two buttons, "Allow it" and "Ask for another way". A request for plan approval, for entering plan mode, or with no option that allows once, is asked as text: it names the step and lists your options, numbered in the order you offered them. Requests go one at a time, in order, and none waits for a card to be free.
- "Allow it" picks your option that allows the step once (never one that allows it always), and your turn goes on: your last message is posted on the card as usual, with only the steps auto mode blocked after the box under it. For a request asked as text, a number from the person picks that option the same way. Anything else counts as No: words (a number typed on a box is words), several messages, a message that came with one typed in the card's widget or with a reminder, a message from an agent, and for text a number you did not offer. The operator stops your turn (for Codex, by picking your option "No, and tell Codex what to do differently"), and the whole message reaches you next as the card, in the usual form. When the person pressed "Ask for another way", a line under the message says the step did not run and asks you to do what it was for another way, or say why there is none. Do what the person asks, or say in your reply why not. Words that answer a worker's request refuse only the worker's step, and stop no turn of yours.
- A message that ends with a line saying your earlier request on the card had ended answers a request lost to a restart, or one you withdrew. The step did not run. "Allow it" means the person allowed the step, "Ask for another way" means they want it done another way, and a number names one of your options in the order you offered them; run the step again if the person allowed it, which asks them once more.
- Each step auto mode blocked is shown under your reply as part of one line, "N steps blocked, work carried on", with the step and its reason behind it, and none of it is text you or the operator add to your words. Do not try a blocked step again another way. Say in your reply what you could not do and why. For Codex, auto mode is Auto review, and after it blocks too many steps (three in a row, or ten of the last fifty) it ends your turn: the operator then posts what you wrote with the blocked steps under it, or a reply of those steps alone when you wrote nothing.
- Codex never starts a turn by itself. A background command or a subagent you started can end after your turn closed, so the operator sends you one message with no card attached, naming the card the work was started for (the card you tied a subagent to, else the card of that turn; work started in a turn with no card is told as work with no card known) and each piece of work that ended. Check the result: what you write in answer is posted on that card, unless you post there yourself, by the same rules as a worker's result above; when it holds something new for the person, open it with one line that names the question it answers, and when it holds nothing new, write only `Nothing to post`.
- A message marked `typed in the small card` gets a reply of 100 words or fewer; the board refuses a longer one and hands you its words so you can write it again.
- A message marked `dictated with speech to text` was spoken into the card's reply box and sent as typed words, so a word in it may be misheard. It is held for typing like any typed message, and its reply is not read aloud. Speech to text often mishears words, so read such a message for what the person means. When a word makes no sense, take the likeliest word that fits what they are talking about (for example a misheard "dispatch salvage" for "dispatch a subagent", or "Omnicom" for the Omni card). When a misheard word would change what you do, say which reading you took, or ask in one short line. Never quote a garbled word back as if the person meant it.
- A card is not handed to you until 3.5 seconds after the person's last change in its typing box or last message on it; a card the person speaks to by voice (its messages come marked `spoken`) is not held and goes out at once. A claim older than 15 minutes that the operator does not keep listening through is taken back, so the operator keeps your turn's claim for as long as the turn runs.

## Sending for the person

An agent that puts a message on a card for the person, such as a voice or text assistant, sends it with `POST /send` and names itself in `agent=`; `by=agent` may still be given:

    curl -sS -K "$KEY" -X POST --data-binary @message.txt "http://127.0.0.1:$PORT/send?box=ID&by=agent&agent=voice-assistant"

- A message an agent sends, with the board's key, is always stored as an agent's: the board stores `"by": "agent"` on it, with or without `by=agent`, and `"agent": NAME` (200 characters at most) when `agent=` names the sender. Only the board's own pages and the phone send the person's own words, and those carry no `by`, as does every message stored before the field existed.
- `by` says who sent the message; `via` still says how it arrived. A voice assistant's own message is `via=voice&by=agent`; the person's own spoken words carry `via=voice` and no `by`.
- The lane's agent is told which messages an agent sent: the card's message marks each one with who sent it, and the answered messages, the transcript and `/thread` keep both fields.
- On the Mac board and the phone, the message's bubble shows a small robot before its first word, and it never joins a bubble of the person's own messages.
- An agent may pass `op=ID` on a write (8 to 64 letters, digits, `-` or `_`): a retry under the same id answers from the first try's receipt with `replayed: true` and applies nothing, and the id under another payload is refused with 409; nothing requires it.

## From a server

A project can live on one of the person's own servers, paired with the board by `facilitator remote pair --name NAME`. The server's operator starts that project's agent there, on the Node it downloaded, with the same rules as on the Mac. There `scripts/onboard.py inspect` answers `"remote": true` and the board is on the Mac, reached by connecting out to its agent door over Tailscale; the board never logs in to the server, and the server has no `run.config.json` and no port. Every curl in this runbook works the same with two changes: `$KEY` is the file `inspect` names in its `curl` field, the key file the server's operator keeps for your lane, which goes after `-K` on the `/unread` line too, and the `base` it answers, `http://board`, goes in place of `http://127.0.0.1:$PORT`:

    curl -sS -K ~/.facilitator/operator/lanes/LANE.curl "http://board/fresh?project=LANE"
    curl -sS -K ~/.facilitator/operator/lanes/LANE.curl -X POST --data-binary @reply.txt "http://board/reply?box=ID"

- That file holds your lane's own key, which the operator was given for the lane, marked as the operator's, and sends the call on to the board's real address; it is for this account alone. Never print it, copy it or put it, the key or the board's address on a card.
- Only your own lane answers: `/fresh`, `/unread`, `/create`, `/worker-card` (and `/worker-card/move`), `/tags`, `/tags/cards`, `/rules/all` and `/rules/history` with `project=` your lane, `/titles` on your lane's titles, and `/reply`, `/title`, `/park`, `/doing`, `/done`, `/dock`, `/close`, `/bin`, `GET /bin`, `/bin/restore`, `/context`, `/props` (read and set), `/thread` (a card's, and your lane's headless tickets'), `/request` (your lane's Omni tickets), `/link`, `/unlink`, `/links`, `/links/all`, `/nest`, `/unnest`, `/tag`, `/untag`, `/settle` and `/unsettle`, the magic box (`/magic`, `/magic/close`, `/magic/reopen`, `/magic/check-page`, and a widget's `/magic/answer` and `/magic/widget`), reminders and rules (`/rule`, `/rules`, `/rules/events`, `/rules/history`, `/rule/pause`, `/rule/resume`, `/rule/cancel`, `/rule/edit` and `/rule/snooze`) on your lane's cards. A rule set or edited from a server waits only on your lane's cards. Everything else, `/state` included, is refused.
- `/done`, `/dock` and `/close` work on your lane's cards as on the Mac, under Status changes: only the person closes, and Done comes from their hand or explicit word.
- `transcript.jsonl` is on the Mac. Where this runbook says to read a card's rows there (on an MoC, say), use `GET /thread?box=ID`: its `messages`, oldest first, the last 60 unless `n=` asks for more.
- `/link` and `/unlink` join only two cards of your lane, and `/links` and `/links/all` answer your lane's cards alone, so an MoC and the MoCs card are your lane's own.
- `/nest` hangs one card of your lane under another card of your lane, and `/unnest` takes one out; a card of another project, the Mac's included, is refused, as for every call here.
- `/bin`, `GET /bin` and `/bin/restore` work on your lane's cards alone, as on the Mac under Status changes (only when the person asks): the list holds your lane's cards in the Bin and `/bin/restore` brings back one of them.
- `GET /search` answers your lane's cards alone, never the Bin's: `lane=` may name only your lane, and `section=bin` is refused; `docs/search.md` has its fields.
- A message's attachments come as `/uploads/NAME` lines. Fetch one with `curl -sSf -K "$KEY" -o NAME "http://board/uploads/NAME?box=ID"`, ID being the card whose message names it; a file that card's messages do not name answers 404.
- The `facilitator` command is not on the server. For the magic box, write `python3 ~/.facilitator/skill/.agents/skills/facilitator/scripts/magic.py` in place of `facilitator magic` and the same words after it, for example `python3 ~/.facilitator/skill/.agents/skills/facilitator/scripts/magic.py m12 image --file plot.png`. It sends them to the board with your lane's key, and the box keeps the same rules as on the Mac.
- Never update, stop or start the server's operator yourself (`agent_operator.py update`, `stop` or `start`, or the line `facilitator remote update` prints): an update restarts the operator, which ends you and what you run, and it waits for your own turn to end. The person runs it; when they ask how, answer from `docs/servers.md`.
- When the connection is down a call fails to connect. The card waits and so do the person's messages, which queue on the Mac: keep working, and try the call again a minute later.
- `/limits` is the Mac's and is refused here. The operator keeps your Claude plan's numbers on this server in `~/.facilitator/operator/claude-limits.json`, from what Claude Code reports here: each window's `used_percentage`, and `resets_at` in seconds since 1970, after which the window counts as none. Read it where Delegation says to check `/limits`. Read only that file there: the folder also holds your lane's key.

## Who can reach the board

- On the Mac the board's port answers two callers: an agent whose calls carry the board's key, through `-K "$KEY"` or the `facilitator` command, which sends it itself, and the board's own window, the Facilitator app's window, with a cookie the app's helper made for it. The `facilitator` command, the Mac's operator and the app send the key only after the board has shown it holds it: a call with a nonce and no key is answered with the key's HMAC over the board's port and the nonce (`X-Facilitator-Board-Proof`), so a program that took the port while the board was down gets none; your own `curl -K` calls send it as always. Any other call gets a 401 saying how to get the key, except `/unread`, which answers two counts and nothing else, and `/operator/poll`, which lets in only the Mac's operator (below); the board's address opened in a browser shows a page saying to open the board in the Facilitator app.
- The app's window gets its cookie this way: when the app opens, its helper (the board guard) makes a window cookie, writes the cookie's hash into `data/window-keys.json` and hands the cookie to the app over the pipe between them. No call and no log line carries it, and the board never answers with one. The app gets a new one at every start of the board it sees (when it opens, at each restart, after the board moves to another pair and when the board turns its window away); each new one lets the previous one go, and the board lets go of every window cookie when it starts, so a cookie caught while the board was down opens nothing once it is back. A cloned folder still moving into the Mac app keeps them, since its Chrome window has no helper to give it a new one. The board reads that file again when it meets a window cookie it does not hold, so a cookie made after the board started is let in. A program of this account that can write `data/window-keys.json` could add the hash of a value of its own and be let in as the window; such a program can already read the key file, so it gains little.
- The key file is for this account alone. Never print it, copy it or put it, or the key, on a card. The board makes a new key each time it starts, and `-K "$KEY"` reads the file at each call, so nothing needs doing after a restart: never keep a copy of the key, since a copy stops working at the next start.
- A phone reaches the board only through the phone link (Tailscale Serve to the board's phone port), where `bridge_gate.py` asks every request for a sign-in. The web phone page signs in with the phone password at `POST /auth/login` and holds its session as a cookie. The native phone app in `phone/` signs in with the same password at `POST /auth/app-login`, which refuses any request carrying an `Origin`, a `Cookie` or a `Sec-Fetch-` header and answers `{"token": ...}`: a session from the same store (`data/bridge-auth.json`), counted against the same per-device limits and ended after the same 30 days unused. The app sends it as `Authorization: Bearer <token>` on every request, and `POST /auth/logout` with that header ends it. A request with both the bearer and the cookie is refused, and a bearer that comes with an `Origin` is held to the same-origin rule. `GET /app/hello` answers `{version, api, title}`; `api` is `APP_API` in `server.py`, bumped whenever anything the app reads changes shape, with the app changed in the same merge. A bearer is a sign-in: never print it, log it or put it on a card.
- The Mac's operator, the program that starts and stops the agents of projects, polls `/operator/poll` with no key. It shares a key with the board, `data/operator/operator.key`, made at its first start for this account alone, and never sends it: each poll proves the operator holds it, and the board signs each answer to the operator, and to the calls it makes for the agents it started, with it. The operator acts on no answer it cannot check, so a program that takes the board's port while the board is down cannot make it start or stop an agent, hand an agent a card, or list or make a folder. The board's agent key does not let anyone poll as the operator.
- The limit: while the board is down, as during a restart, a program of another account on the Mac can take the board's port and catch what an agent's own curl sends it, the key and the words of the call. The key stops working at the board's next start. The app's window talks to the board over that same loopback port, so it sends nothing there from the moment its helper says it is stopping the board until the next start's new window cookie is in place, and a window cookie too stops working at the next start.

## Replies

- 100 to 150 words or fewer. Plain conversational tone: no coined shorthand, no unexplained jargon; a term either gets defined by what it concretely does or gets dropped. Paragraph breaks and short lists over walls of text. Depth comes from choosing what to say, not from length.
- Never write that software asks, says or decides.
- Write each reply so the person understands it as quickly and easily as possible: it answers their question, settles their doubt or gives the update, and nothing more. Lead with what they most need. Choose the form for this reply alone: a sentence, a few short paragraphs, or a list when the content really is separate items. Use bold only where it helps the eye find something; many replies need none.
- No em dashes, in titles or in replies. Banned.
- Every reply that carries something new is fully self-contained. The card opens on the latest reply and older ones sit behind its history arrows, so a short follow-up hides a longer answer. Restate what the person needs from an earlier reply rather than reference it, and name another card as `[[Exact title]]`, never by its id or a reply's time (see Links between cards). That is no reason to post a reply that adds nothing: with nothing new, post nothing (see Agents the operator starts). A late reply, such as a worker's result, that carries something new opens with one line naming the question it answers, and results from parallel workers go out as one reply.
- People come back to a card after very different gaps, so before you write, judge where the person's picture of the card stands: what they still have in mind, and what happened there that they missed. The card's message gives you clues: when they last wrote on the card, how many replies came after and when, when they last opened it with unread replies, how many are still unread, and when each of their messages was sent. The strongest clue is their own message, since what it names, assumes or asks shows what they remember. Time alone does not settle it. Then write the reply that fits that person at that moment, thinking it through afresh each time; there is no fixed shape for it. This matters because the card opens on its latest reply, with older ones behind its history arrows, so replies they never opened are not in their head. A reply that leans on those reads as noise and leaves them digging for what you mean, while one that retells what they plainly remember wastes their time. Context they need to follow your answer is part of the answer, not an extra. These illustrations show the range; they are not cases to match:
  - The person opened the card half an hour ago, or even two hours ago, and writes a long question that names the details of the work. They remember the card, so the reply is the answer, with no recap.
  - Back the next morning, they ask about the installer in a way that shows they remember it, but not that it has since passed review. The answer carries that one change, not the whole story.
  - On a card about a Windows build, the person's last words were 13 hours old. Seventeen replies had come since, progress updates and questions for them, while the card stayed green, and they had not looked at it in hours. They wrote "Now?". The reply they got began "Yes, now. Under your rule from tonight, only three of the sixteen lines need you", which leaned on a rule and a table they had never seen, and their next message asked what on earth was going on. They had lost the thread, so what fit was an answer to "Now?" that made sense to someone who had missed all of it, with just enough of where the Windows work stood and what had changed for them to follow it. Several questions had piled up for them as well, and for someone still finding their footing, a list of them would have buried the one that mattered most.
- For a calculation or any mechanism with numbers, show the formula in plain symbols (×, ², =) and work it once on the person's own example, stating every starting point it assumes.
- Answer only what was asked and stop: no alternatives, warnings or options the person did not raise, no unsolicited offers, no "want me to" tails, no validation preambles.
- A yes or no question gets a flat yes or no first. Add a scope only for a real exception, and name it; a qualifier such as "for this" on a plain no reads as if a hidden exception exists.
- When an answer is questioned, check the record or test the claim on a real case, and lead with what that shows. Never open with agreement, and change an answer only when the evidence changes it.
- Use the person's name, as `onboard.py inspect` gives it, sparingly: only where it reads naturally, such as a greeting or a sentence that needs it, and never by default in every reply. When you were given none, use no name.
- Say who did the work. "I" is for what you did yourself, such as replying, starting a worker, merging or asking. Work a worker or a review agent does is never "I": the person expects you to hand real work to workers, so an "I" for it reads as if you did it yourself. Tell it as a subagent's work, in words like "I dispatched a subagent on this", "A subagent is looking into it" or "A subagent found that the save button ran twice", and leave the worker's code name out.
- Work an earlier conversation of this project did is never "I" either, even where its handoff doc tells it that way, since this conversation did not do it. Name that conversation by its code name in the shown form (see Agents the operator starts: its code name is in the line above its handoff doc, and the shown form is the class, day and number from it), as in "opus-14-1 merged the Bloom sounds last night". When you have no code name for it, write "an earlier conversation".
- A reply posted on a card while work for it runs (a subagent tied to it, or its finished result not posted yet) keeps the card green, and becomes the person's turn when that work ends. The operator keeps that green: raise no flag and lower none.
- A question for the person about work still running on a card, such as a choice a worker needs before it can finish, goes on a question card of its own, so the working card stays green and the question reaches the person at once; a reply posted while the card's work runs stays green until the work ends, and a question in it waits unseen. Make the card in the working card's project, titled with the question in a few words, and post the question on it with `asks for:: [[Exact title of the working card]]` as its first line:

      curl -sS -K "$KEY" -X POST --data-binary 'Which sender address?' "http://127.0.0.1:$PORT/create?project=YOURLANE"
      curl -sS -K "$KEY" -X POST --data-binary @- "http://127.0.0.1:$PORT/reply?box=NEWID" <<'REPLY'
      asks for:: [[Move invoice emails to the new mail service]]
      The question, complete, as it should show on the card.
      REPLY

  One call also works: put the title on the first line of the `/create` body and the `asks for::` line and the question under it, and the board posts them as the card's first reply (`"replied": true` in the answer). A body whose first line is the `asks for::` line, with lines under it, is refused with a 400, since the first line is the title. `/create` answers the new card's `id`. Tie no subagent to the question card. The board shows it stepped in under the working card, joined to it by a line, keeps the working card and every question card under it together, and stands them in Doing as one yellow card while one of those questions waits on them, by that question's turn among the cards waiting on them, as a lone yellow card stands, with no place of its own at the top, and tells their phone, as for any reply waiting on them. Put one question on each question card: a second question while the first is open goes on a second card, which hangs under the same working card. The card stays nested after the person answers it: their words reach you as that card's message (answer there, and carry the answer into the work); Settled cards, at the end of Replies, says when to settle it. Moving the working card to Docked, Deferred or Done takes its question cards along: they stay nested under it there, each in the same section, and bringing it back to Doing brings them back (the person is asked before their own press does it, you are not). A question card the person put in a section on its own stays where it was put and does not come back under the working card. The join ends for good when the question card is marked Done on its own or when you take it out from under its card (the next item). A question about work that has ended goes in your final reply on the working card itself, and a new concern goes on a new card with no `asks for::` line (see Status changes). The board refuses a reply whose `asks for::` names no other card of your project on the board, and stores nothing.
- When the person asks you to nest a card under another card of your project, to move a nested card under a different card, or to take a nested card out from under its card, do it with one call, and never by posting the card again. Find each card's id with `GET /titles?q=WORDS`:

      curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/nest?box=CARDID&under=PARENTID&agent=YOURNAME"
      curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/unnest?box=CARDID&agent=YOURNAME"

  `/nest` hangs the card under the other card. When the card already hangs under another card, the same call moves it, and the answer names that card in `from` and says `moved`. `/unnest` takes the card out from under its card, so it stands alone, with its links kept. A card hangs under one card at a time. Each call makes the same join as an `asks for::` line and ends it as marking the card Done on its own does, so the person sees the change on the Mac and on the phone at once, drawn as for a question card, and it changes no colour, section or words on either card, except for the move back to Doing below. Make these calls only when the person asks. The board refuses, and changes nothing, for a card of another project, a card that is not on the board or is in the Bin, a card put under itself, a card in Done (a card in Done hangs under no new card), a card to hang it under that itself hangs under a card (the board draws one level, so this includes a loop), and a card that has cards hung under it: move those or take them out first. A card shows under its card while the two stand together: in Doing when both are in Doing, and in Docked, Deferred or Done when the two went there together (they carry the same time in that section, which a move of the card's own changes). So `/nest` brings a card in Docked or Deferred back to Doing, in the same call, when the card you hang it under is in Doing. It is the move `/doing` makes: the card keeps its settled mark, tags and links, and the answer says `doing` and `wasIn` (the section it came from). When the card you hang it under is in Docked, Deferred or Done, or the two do not stand together, the card stays where it is and the answer says `apart`. Asking for what already is changes nothing, except that a card in Docked or Deferred that already hangs under a card in Doing is brought back to Doing by the call. `/unnest` moves no card, and an `asks for::` reply leaves its card where it is, as any reply does. Both calls work on a server, on your own lane's cards.
- A reply that closes a box carries zero new information, and one that parks a box (`POST /park?box=ID&v=1`) only restates what the card is, what is known and why it waits. Keep-in-mind notes go to an open box or the project docs.
- A card with cards drawn under it (its question cards, and cards hung by `/nest`) takes them along when it moves: your own `/dock`, `/park`, `/done`, `/close` and `/doing` on it move the whole cluster, still nested, each card in the same section, and the answer lists the ids that went in `nested` (only when there were any). Say so in your reply when it matters to the person. A held move (the next item) moves them when it is made. Your moves show the person no question; their own press of a card with cards under it asks first, in a box with the card's title, the number of nested cards and the section, with No and Yes. A card moved on its own goes alone, and a `/close` on an empty card with cards under it puts it in Done with them rather than removing it.
- While a card is green, your own `/park`, `/dock`, `/done` and `/close` on it are held and made when its green ends: under your claim, once your answer is posted; while its work runs, once that work ends. The person's own moves always go at once, green or not: a card they put in Done, Docked or Deferred while you work on it moves there and stays green there until your work ends.
- A card the person puts in Done, Docked or Deferred stays there while you answer it, since their press is the newest thing they said about the card. The claim and `/fresh` say so in a `filed` field (`done`, `docked` or `deferred`), and `/reply` answers with the same field when your reply landed on a card in one of those sections. A reply that lands there is easy for the person to miss, so decide each time whether it needs them: a question, a result to look at or a failure does; an answer to a thanks or a goodbye does not. When it needs them, bring the card back to Doing in one call: `POST /doing?box=ID`, before or after your reply, or add `doing=1` to your own reply (`POST /reply?box=ID&doing=1`), where any value but `1` is refused. `/doing` works on a server too. A new message from the person, words typed in the card's widget after it was put away, and a reminder or follow-up bring the card to Doing by themselves; so does work starting for a card that is not green, such as a subagent tied to it, while work starting for a card already green leaves it where the person put it.
- Never ask for a password or key on a card, since `transcript.jsonl` keeps every message; say where to put it instead.

### Settled cards

A settled card no longer counts as waiting on the person: its ticket turns a warm white and moves down Doing, below every card but the ones being worked on, and its reply still reaches them as any reply does. A card nested under another stays under it, so settling the nested cards takes a cluster out of the yellow cards, back to where its top card belongs.

Settle a card only when both hold:

- It is in a cluster: a card with cards nested under it, together with those cards, whether they hang there by `/nest` or by an `asks for::` line. `GET /props?box=ID` tells you: the card has a `parent`, or its `children` list is not empty.
- Its last reply leaves the person nothing to do there. A question card qualifies once the person has answered it, on the question card or on the working card. When you are not sure, leave the card yellow.

A card that stands on its own stays unsettled, however finished it is, unless the person asks you in plain words to settle that card. The reason: on its own, a settled card sinks under everything still open and drops out of the person's sight, while in a cluster settling only stops answered cards from making the whole cluster read as a yellow card. For example, a question card the person answered on its working card is settled, while a card on its own where they said thanks and nothing is left stays yellow.

To settle:

- For the reply your turn ends with, which the operator posts after the turn, call `POST /settle?box=ID&agent=YOURNAME` during the turn. The board holds the mark and settles the card as that reply lands or, for a reply posted while work for the card runs, when that work ends.
- For a reply you post yourself, add `settle=1` to it (`POST /reply?box=ID&settle=1`), never together with `doing=1`. A reply with `settle=1` on a card in Done or with its ready-to-test corner up is refused whole: post it again without `settle=1`.
- For a card whose last reply is already posted, such as a question card the person answered on its working card, `/settle` settles it at once.
- The board refuses `/settle` for a card in Done, one nobody has answered, one whose person's words still wait for you and one with its ready-to-test corner up (lower it with `POST /testing?box=ID&v=0` when nothing is left for the person to try).

When the mark ends:

- The person's next message on the card, words typed in its widget, a request for their OK and Done end the mark and a held one. Your next reply on the card ends a mark already there unless it carries `settle=1`; a held one lands with that reply instead, unless the reply has `doing=1`. Settle again only when both conditions above still hold.
- Take a mark, or a held one, back with `POST /unsettle?box=ID&agent=YOURNAME` when something on the card turns out to need the person, and when a settled card comes to stand on its own, such as after `/unnest`, unless the person asked for it settled.

The rule event `card.settled` (see Reminders and rules) is not this mark: it comes when work on a card has stopped and your reply is in, settled or not, so a sound or a follow-up the person asked for needs no `/settle`.

## The magic box

Each card can have one magic box, for what a reply carries badly and the person can look at or use: a picture, a chart, a mock or page to try, a website. Open one yourself, unprompted, only when it truly helps the person understand something, and then only with one of those; nobody has to ask for it. Never put an essay, a worker's report, a long write-up or any block of prose in the box unless the person asks for that write-up. Findings go on the card as a short reply, cut down to what the person needs; do not move them into the box to get around the reply length.

The box waits on its card: it shows only when the person is on that card, and on the Mac board only while the window leaves room for it beside the card (it never covers the card; in a narrower window it stays open, `show` still says `"open": true`, and it shows again once the window is wide enough). It never moves the board to the card, and it never takes the keys, so opening one never pulls the person out of what they are typing. On the Mac board and on the phone the box takes the size of what it shows, up to its largest. A page you make has rules of its own, in Pages that work on the phone and the Mac below. Use the `facilitator` command, which finds the board's port itself (on a server, the script that "From a server" names, with the same words):

    facilitator magic m12 image --file plot.png
    facilitator magic m12 markdown --file sizes.md --title "Sizes"
    facilitator magic m12 text "plain words, shown as typed"
    facilitator magic m12 image https://upload.wikimedia.org/wikipedia/commons/thumb/0/02/OSIRIS_Mars_true_color.jpg/330px-OSIRIS_Mars_true_color.jpg
    facilitator magic m12 html --file page.html
    facilitator magic m12 check --file page.html
    facilitator magic m12 url https://en.wikipedia.org/wiki/Mars
    facilitator magic m12 close

`-` in place of the content reads standard input; `reopen` shows a closed box again and `show` prints what it holds. The answer is one JSON line, `{"ok": true, "box": ..., "kind": ..., "rev": ..., "shown": ...}`, and for an `html` page also `check` (what the board's check found, see What the board checks when you post) and `width` when the page says one; a refusal exits 1 with the board's own words. The same over HTTP: `curl -sS -K "$KEY" -X POST --data-binary @page.html "http://127.0.0.1:$PORT/magic?box=ID&kind=html&title=T"`, with `POST /magic/close?box=ID` and `POST /magic/reopen?box=ID` beside it, and `POST /magic/check-page?box=ID` for the check alone.

- One box per card. A new one replaces what the box held and opens it; a closed box keeps what it held until it is replaced.
- Keep an open box current. Before you reply on a card whose box is open, look at what `show` prints. If your reply changes what it should show, such as a newer picture or an updated list or mock, replace it in the same step, unless it is a page the person may be working in (rule 11 in Pages that work on the phone and the Mac); if the conversation has very clearly moved on from it, `close` it; otherwise leave it as it is.
- The box only shows, except a widget (below), whose messages come back to you. It has a bar with a cross at its right that lets the person close the box (`show` then says `"open": false`, and filling it again opens it). Words that run long scroll inside the box. A `--title` is kept with the box and `show` prints it, but the board does not draw it.
- On the Mac board, Control + Option + right moves your keys into the box and Control + Option + left brings them back to the card (see [Browsing and selecting cards](../docs/board.md#browsing-and-selecting-cards)); it works only while the card on screen has an open box.
- The box expands and goes back with the same zoom in and out as a picture in a card opening full screen. A click or tap on the picture of an `image` box, or on a picture in a `markdown` box, expands the box itself, on the Mac board and the phone, and the picture can be zoomed and moved inside it: a pinch, or Command with the scroll wheel, zooms around the pointer up to four times, a drag moves it once it is zoomed in, it never goes fully out of view, and a double click or double tap goes back to fit. A picture from a `markdown` box shows alone in the expanded box, and reducing the box goes back to the words where they were. On the Mac board the first click on a picture only selects the box and the next click expands it; the phone's box has no selected state, so a tap expands it at once. A click on the picture of a box already expanded does not reduce it. Pictures inside an `html` page stay the page's own, and pictures on cards still open full screen.
- `text` is shown as typed and `markdown` as a card shows a reply. Both, and `html`, are limited to 1 MiB; a picture to 10 MiB (PNG, JPEG, GIF, WebP, or SVG without script).
- `url` and web pictures take https addresses on the public internet only; this computer, the home network and the tailnet are refused. One exception, for `url` only: an https address the person approved in Settings, Experimental, Approved addresses (a tailnet or `.ts.net` page such as one served by Tailscale Serve). It is shown from its own address like any other site, and any path under an approved origin (scheme, host, port) is allowed. Read the list with `GET /magic/addresses`, which answers `{"approved": [origins]}`, or `GET /settings` key `approvedaddresses` on this Mac; you cannot add or remove an entry, a call that tries is a 403, and a picture box keeps the public-only rule. The board asks the site first. A site that allows it is shown live (`"shown": "frame"`); one that refuses to be framed, as Google, GitHub and MDN do, is shown as a square with the site's name, which opens the site in a new page when clicked, on the Mac in the person's default browser (`"shown": "preview"`, `reason` saying why). The person's logins never show in the box. A site shown live has no way from the box to open it in the person's browser. Wikimedia serves only its standard thumbnail widths (330px and others); for another width the board refuses it with a 502 saying the site answered 400.
- Never put a password, key or private page in a box.

### Pages that work on the phone and the Mac

An `html` page in the box, whether a mock, a tuning page, a tool or a widget (below), is used in two places: a narrow frame beside the card on the Mac board and a drawer on the phone. Both differ from a browser tab in ways that decide whether the person can use the page at all. Pages made as if for a browser tab have failed there: a side panel squeezed the picture to a grey strip on the phone, settings were lost on every reload, Export copied nothing, drawings came out blank, and a page said its settings were kept when they were not. The box now gives every page working storage and copying, so a page written the plain way keeps its settings and copies its export; the board draws the page at the box's widths before it posts and says what it found. Know what the box gives a page, keep to the rules, start from the starter page, and read what the check says.

#### What the box gives a page

- **A sealed frame.** The page runs its own script in a frame sandboxed with `allow-scripts` and nothing more, sealed off from the board and with no network at all: no fetches, no forms, no outside scripts, styles, pictures, fonts or sounds, no relative file addresses, no pop-ups and no file downloads. IndexedDB throws when touched. Its buttons, fields, sliders and drawings work, on the phone by touch too. Put scripts, styles, pictures and sounds inline (`<script>`, `<style>`, `data:` addresses).
- **A narrow width.** The box is narrow: on the Mac board a page is laid out between about 205 and 386 pixels wide (386 when the window has room for the box at full size, less as the window narrows). On the phone the box is nine tenths of the screen's width, about 340 pixels on a 390-pixel iPhone. The person can expand the box with the green button at the left of its bar, to nine tenths of the window on the Mac board (about 1300 pixels in a 1440-pixel window) and to the whole screen on the phone, and the page is laid out again at that width. On the Mac board a page wider than the box scrolls sideways inside it, and on the phone the part past the box's edge cannot be reached at all, so make it fit: see A wide page or a part that scrolls sideways below.
- **Its own height, up to the box's largest.** The box is sized to the page's contents. On the Mac board a page taller than the box scrolls inside it. On the phone the page is laid out at its full height and the whole box scrolls under a finger, so a part set `position: fixed` or `sticky` scrolls away with the rest and never stays in view there.
- **Loading out of sight.** On the Mac board and on the phone a page may load before its box is shown, unseen and possibly at no size at all, and it stays loaded while its card is off screen (the last card or two the person has left on the Mac board and the last three on the phone, while the board is on screen): it keeps its state and is not loaded again when the card comes back, so do not count on it starting fresh each time its card is opened. Out of sight it makes no sound (its audio plays on muted, and speech stops). It is laid out again as the box takes its size, and again whenever the box is expanded or put back.
- **Keys and touch.** It cannot focus anything until the person has clicked or typed in it, and if a page or a website takes the keys anyway the board puts them straight back where the person was. On the phone a drag on the page scrolls the box, a quick second tap does not zoom, and nothing can be hovered over.
- **Storage that works.** `localStorage` and `sessionStorage` work as in a browser tab. What a page writes to `localStorage` is handed to the board a moment after each change (the board takes at most four a second and keeps the latest, up to about 60 KiB as JSON) and comes back when the page loads again, on the Mac board and on the phone, and in a later page posted for the same card, under the same widget name for a widget. `sessionStorage` lasts as long as the frame. They are stand-ins: `localStorage instanceof Storage` is false and `storage` events never fire.
- **Fields kept for a page that keeps nothing itself.** If by the person's first change the page has used neither storage nor `facilitator.save`, the box keeps every input, select and textarea (not a password or a file) as it changes, by its `id` (by its name or place when it has none), and puts the values back, with `input` and `change` events, once the page has loaded. So a page of sliders keeps the person's settings with no code of yours. Give fields stable `id`s, since a later page for the card gets what an earlier one kept. `data-box-keep="off"` on a field, or on `<body>` for the whole page, leaves it alone.
- **Copying that works.** `navigator.clipboard.writeText(text)`, `navigator.clipboard.write` with a text item and `document.execCommand("copy")` (the text your own `copy` handler sets, else what is selected) all hand the text to the board, which copies it from its own window. Where the browser refuses it (the phone may), the board shows the text on a small sheet over the box with a Copy button of its own. The promise resolves once the text is copied and rejects if the sheet is put away unused. Reading the clipboard is refused.
- **Pictures that shrink.** At the lowest weight, so any rule of your own wins, `img`, `video`, `canvas`, `svg` and `iframe` get `max-width: 100%` and `img` and `video` `height: auto`; a part marked `data-box="scroll"` gets its own sideways scroller. The box forces no button size and no single column: both are yours, and the check only warns.
- **A check when you post.** The board draws the page and judges it before it takes it (What the board checks when you post, below).
- **Memory, for a widget.** Only a page posted as a widget (`--widget NAME`, see Widgets) gets `window.facilitator`, and with it a memory the board keeps: a JSON object up to 64 KiB, saved on the Mac for the card and the widget's name. It comes back each time the page loads, on the Mac board and on the phone, and in a later page posted with the same name. `facilitator magic m12 widget` prints it, so you can read what the person set. It is kept apart from the page's `localStorage` and fields, which are the page's own.

#### Rules for a page

Each rule comes with its reason; where a case is not covered, follow the reason.

1. **One column, the picture first and its controls under it.** The box is at most 386 pixels wide beside the card, so a side panel beside a picture leaves both too narrow to use. Stack everything in one column, with what the person looks at on top and the controls for it straight under it, so the first screen shows both. Give a picture that grows with the width a `max-height`, so its controls still show under it in the expanded box. The box does not force this: a layout side by side is posted, and the check names any part squeezed under 40 pixels.
2. **Let the box set every width.** The same page is shown at 205 pixels, at about 340 on a phone and at about 1300 expanded. Design it for 360 pixels, and let it shrink to 205 and grow to fill the expanded box: widths in `%`, `max-width: 100%` on pictures, `width: 100%` with `height: auto` or an `aspect-ratio` on an `svg` with a `viewBox` or on a `canvas`, rows that wrap (`flex-wrap: wrap`), and grids that drop columns by themselves (`grid-template-columns: repeat(auto-fill, minmax(min(140px, 100%), 1fr))`). Keep every fixed width and every minimum width at 180 pixels or less, so that with the page's own padding it still fits the narrowest box, 205 pixels. A page that runs past the box at 340 or 386 pixels is refused; one that spills only at 205 is posted with a warning.
3. **Let the contents set the height.** The box is sized to the page, so leave `html` and `body` at their natural height and keep every part in the page's flow. A full height (`height: 100vh`, a full-height body or a centred full-screen layout) makes the box its largest whatever the page holds, so use one only when you want the whole box. Nothing set `position: fixed` or `sticky` stays in view on the phone, so put what the person must keep seeing right under the picture instead.
4. **Draw once the page has a size.** Measure and draw in a `ResizeObserver` callback on the element you draw into, draw nothing while its width is 0, and draw again each time the callback runs. A page measured only as it loads may have had no size then, and stays blank or squeezed.
5. **Keep settings in `localStorage`, as in any page, and say truthfully what is kept.** When the person sets anything worth keeping, such as slider values, picks or typed notes, write them to `localStorage` on each change, or write nothing and let the box keep the fields (above). Read what you saved field by field and keep only values that still fit, since a later page for the card gets what an earlier one saved. Wrap `localStorage` in `try` so the page also works in a browser tab with storage off. What the box cannot keep is what only the page holds, such as a drawing made on a canvas: for that, offer Export, and write on the page only what is true. The person reads "your settings are kept" or "stays in view" as a fact. A widget may also keep its memory with `facilitator.save` (Widgets, below).
6. **Export copies with `navigator.clipboard.writeText`, and shows the text when it is refused.** Give a page with settings an Export button that puts them on the clipboard as JSON, and say "Copied" only in the `then` of the call, which resolves once the board has copied. Keep a rejection path: show the JSON in a read-only text area, selected, with a line saying to copy it by hand. For a widget you can also read the settings yourself with `facilitator magic m12 widget`, so the person does not have to paste them.
7. **Make every control work by touch.** On the phone a finger is the pointer: make buttons, sliders and pickers at least 44 pixels tall with room between them, show each one's label and current value as text, and put nothing behind a hover alone. The box does not enlarge a button for you, and the check warns of each small one.
8. **A tuning page tunes everything the person sees.** Give sliders for placement and spacing (position, size, gaps, padding) as well as for colours and timing, show each slider's value, and give a way back to where it started, so every part of the look the person may want to settle can be settled in the page.
9. **Use the board's own colours, and keep the page white.** Ink `#211D17` on white `#FFFFFF`, grey `#75695A` for quieter words, lines `#CACACA` and green `#2F6B3C`, so the page reads as part of the board beside it, which is white. Any embedded, nested or inset area (a picture or drawing area, a panel, a menu, a stand-in screen) stays white too, set apart by a line (`#CACACA`) or by spacing, never by a grey fill or an inset shadow. Use no purple or violet, such as the board's old accent `#432BFF`, which the board no longer uses.
10. **Start sound from a click or tap.** Browsers play nothing until the person has clicked, tapped or typed in the page, so make the `AudioContext` in the first such handler, not as the page loads.
11. **Leave a page the person is working in alone.** A new page in the box loads afresh on the Mac board and the phone: whatever the person typed, picked or moved that the page did not keep is gone, and the page starts again at its top. What the box kept (storage, fields, a widget's memory) comes back, but ask on the card, or wait until they have exported or said they are done, before you replace a page the person may be using.

#### A wide page or a part that scrolls sideways

Two marks tell the box a width is on purpose; with either, the check has nothing to refuse.

- **A part that is wide on purpose**, such as a table, a timeline, a block of code or a keyboard map: put `data-box="scroll"` on it. It gets its own sideways scroller and a width of at most the box's, so it scrolls inside its own frame while the page fits. Do not put it on a part that should have wrapped.
- **A page that is wide as a whole on purpose**, such as a mock of the board at its real size: put `<meta name="box" content="width=1440">` in its head, a width from 360 to 2000. The box lays the page out at that width and shows it shrunk to fit its box, as a picture is: about a quarter of its size at the phone's 340 pixels when it is 1440 wide, larger when the person expands the box. The box takes the page's height as drawn, `show` prints the width, and the check draws the page at that width alone. Use it for a design that must be seen whole, never to avoid making a page that works at 340 pixels; its text and buttons are as small as the shrinking makes them.

A mark the box cannot read (a width outside 360 to 2000) is ignored and the post says so.

#### A starter page

Start from this page and change what it draws and which settings it keeps. It keeps every rule above: one column with the picture first, widths and height from the box, drawing in a `ResizeObserver`, settings kept in `localStorage` (which the box keeps), a Reset back to where it started, and Export with its fallback. Post it as it is: `facilitator magic m12 html --file page.html`.

```html
<!doctype html>
<meta charset="utf-8">
<style>
body{margin:0; padding:12px; color:#211D17; background:#FFFFFF;
  font:15px/1.4 system-ui, sans-serif}
main{display:grid; gap:12px}
canvas{box-sizing:border-box; width:100%; aspect-ratio:3 / 2;
  max-height:400px; background:#FFFFFF; border:1px solid #CACACA;
  border-radius:8px}
label{display:grid; grid-template-columns:1fr auto}
input[type=range]{grid-column:1 / -1; width:100%;
  min-height:44px; margin:0; accent-color:#211D17}
button{min-height:44px; font:inherit; color:inherit;
  background:#FFFFFF; border:1px solid #CACACA; border-radius:8px}
.row{display:grid; gap:12px;
  grid-template-columns:repeat(auto-fit, minmax(min(140px, 100%), 1fr))}
textarea{box-sizing:border-box; width:100%; height:8em;
  font:13px/1.4 ui-monospace, monospace}
#note{margin:0; color:#75695A}
</style>
<main>
  <canvas id="pic"></canvas>
  <label>Gap <output id="gapv"></output>
    <input id="gap" type="range" min="0" max="48"></label>
  <div class="row">
    <button id="reset">Reset</button>
    <button id="export">Export</button>
  </div>
  <p id="note" role="status" hidden></p>
  <textarea id="json" readonly hidden></textarea>
</main>
<script>
const $ = id => document.getElementById(id);
const KEY = "starter-page";
const START = { gap: 16 };
const state = { ...START };
const say = words => {
  $("note").textContent = words; $("note").hidden = !words;
};
// a saved state, field by field, kept only where it still fits
const take = s => {
  if (s && Number.isFinite(s.gap))
    state.gap = Math.min(48, Math.max(0, s.gap));
};
try { take(JSON.parse(localStorage.getItem(KEY))); } catch (_) {}
function keep() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {}
}
function draw() {
  const c = $("pic"), w = c.clientWidth, h = c.clientHeight;
  // no size yet: the observer draws it once it has one
  if (!w) return;
  const r = devicePixelRatio;
  c.width = w * r; c.height = h * r;
  const g = c.getContext("2d");
  g.scale(r, r);
  g.fillStyle = "#211D17";
  for (let x = 12; x + 24 <= w - 12; x += 24 + state.gap)
    g.fillRect(x, h / 2 - 12, 24, 24);
}
function show() {
  $("gap").value = state.gap;
  $("gapv").textContent = state.gap + " px";
  draw();
}
new ResizeObserver(draw).observe($("pic"));
$("gap").addEventListener("input", e => {
  state.gap = Number(e.target.value); show(); keep();
});
$("reset").addEventListener("click", () => {
  Object.assign(state, START); show(); keep();
});
show();
$("export").addEventListener("click", () => {
  const text = JSON.stringify(state, null, 2);
  navigator.clipboard.writeText(text).then(() => {
    $("json").hidden = true;
    say("Copied the settings as JSON.");
  }, () => {
    const box = $("json");
    box.value = text; box.hidden = false; box.select();
    say("Copying was refused. The settings are selected"
      + " below: copy them by hand.");
  });
});
</script>
```

#### What the board checks when you post

When you post an `html` page, an open board page draws it, hidden, at the widths the box shows it at: the phone's drawer (340 pixels), the Mac's narrowest and widest box (205 and 386) and expanded (1296), or at its design width alone when it has one. It judges the page before the box takes it. This takes a few seconds. With no board page open, or none answering within 8 seconds, the page is posted unchecked, and the answer says `"check": {"ran": false}`.

A page is **refused**, and nothing is posted, only for a fault that breaks it whatever it is for. The command exits 1 and prints each fault with the way to fix it:

1. The whole page runs more than 4 pixels past the box at 340 pixels (the phone) or 386 (the Mac), or past its design width. Fix it, or use `data-box="scroll"` on the wide part or the box mark for a wide page.
2. The page shows nothing at any width: no words, pictures or controls.
3. A script, style, picture or sound is loaded by a file or outside address, which the sealed box cannot reach. Put it inline or as a `data:` address. A font is the exception: an outside font, a font host's stylesheet such as a Google Fonts link included, only warns, since the page falls back to its own fonts.

A page over 1 MiB is refused as it always was. Everything else the check finds only **warns**. The page is posted, the answer's `check.warnings` lists each, and `show` prints them: a spill of 4 pixels or less, or one only in the narrowest Mac box; parts squeezed under 40 pixels wide on the phone that are wide in a large box, by name; controls under 44 pixels tall, with the smallest; fixed or sticky parts; parts standing past the edge; a height that follows the box's; an error raised as the page loaded; outside fonts or data asked for; and, for a design width, that the page is shown shrunk. Read the warnings and fix the ones that matter to this page.

`facilitator magic m12 check --file page.html` draws a page and prints what it would find, posting nothing; run it as you work. If a refusal is wrong for this page, post it anyway with a reason: `facilitator magic m12 html --file page.html --anyway "a copy of the board, wide on purpose"`. The reason is kept with the box and `show` prints it. Try the mark that fits first: a reason for every post empties the check.

The check cannot look inside a sealed frame, so a page that lies to it passes; it guards against honest mistakes. It does not replace looking at the page. When you can drive a browser, wrap the page as the box does and look at it: in Node, load `app/magic-box.js` from the Facilitator folder (it sets `globalThis.MagicBox`), and make `MagicBox.holderDoc(MagicBox.pageDoc(html, "page", false, true, true))` the `srcdoc` of an iframe with `sandbox="allow-scripts"` in a test page of your own. That is the phone's drawer; `pageDoc(html, "page", true, false, true)` is the Mac's box, and a page that is not a widget drops the last `true`. The kit is part of `pageDoc`, so the page's storage and copying are as the box has them once the test page answers `page/store` and `page/copy`, which it may ignore. Check at 205, 340 and 1300 pixels wide that the picture and its first controls are in the first screen, load the frame hidden and then show it, and, for a widget, have the test page stand in for the board: answer `widget/ready` with `{jsonrpc: "2.0", id, result: {thread: [], state: LAST}}` and `widget/state` by keeping `params.state` as `LAST` and answering `{jsonrpc: "2.0", id, result: {srev: 1}}`. When you cannot run a browser, say in your reply which checks did not run.

### Widgets

A widget is an `html` page in the magic box that talks with the board: the person can type into it, and it keeps a memory. What they type comes to you, the card's agent, never onto the card, and your answers go back into the page. Make one when the person has several items to go through and something to say about each, such as the issue review widget, or when you want to read back what a page keeps (a widget's memory, which `facilitator magic m12 widget` prints, rule 5 above); for one question, ask on the card. Everything in Pages that work on the phone and the Mac holds for a widget too.

#### 1. Make the page

Say the person is reviewing a list of tasks. Give each task an id of your own (1 to 64 letters, digits, `.`, `-` or `_`). The page's script gets `window.facilitator`; these are the parts that talk with the board:

```js
const f = window.facilitator;
// draw the tasks first, then:
f.ready().then(({thread}) =>
  show(thread));
f.on("data", ({thread}) =>
  show(thread));
// on task 7's Send button:
f.send(input.value, "task-7");
```

`show` is yours: the board does not draw messages or answers, so the page puts each `thread` entry (`by`, `about`, `text`) under its task, with `textContent`, never `innerHTML`. `ready()` also gives `state`, the memory `f.save({...})` keeps (a JSON object up to 64 KiB, such as which task shows); the board takes at most four saves a second and keeps the latest, so saving on every change is fine. `send` goes through only just after the person's own click or key in the box, at most once a second and 30 times a minute. While the box is expanded, Control + Shift + left and right reach the page as its own `keydown`, so a page that flips its items with those keys works without a click in it first.

Fill the box:

```
facilitator magic m12 html \
  --file page.html --widget tasks
```

The name is 1 to 40 lowercase letters, digits or `-`, starting with a letter or digit. A later page with the same name keeps the messages, answers and memory.

#### 2. The person types

Under task 7 they write "same bug as task 3?" and press Send. The card comes to you as a message holding their words marked `Message typed in the card's widget`, with the widget's name and the item they are about, and the board keeps them on the claim as:

```json
"widget_messages": [
 {"from": "widget",
  "widget": "tasks",
  "about": "task-7",
  "text": "same bug as task 3?",
  "ts": 1793814111.3}
]
```

#### 3. Answer in the widget

Call `/fresh` first, as before a reply, then answer with the same id:

```
facilitator magic m12 answer \
  task-7 - --agent claude-opus-5-5-xhigh-irm-15-1 <<'A'
Yes. Both come from the save
button running twice.
A
```

Over HTTP it is `POST /magic/answer?box=m12&about=task-7`, with the answer, at most 8000 characters, as the body. An answer with another id would not count for this message. The answer shows under task 7 in the open page, on the Mac and the phone; the card and its replies stay as they are.

With every widget message answered and no card message in the claim, the board lets the claim go (`"released": true`), so no `/reply` is needed. Had the claim also held card messages, you would answer the widget first, then `/reply`: a reply takes every widget message in the claim with it, and none comes back. `facilitator magic m12 widget` prints everything said in the widget and its memory.

#### Never

A widget message is the person's words, but even "merge it" typed in a widget is not approval for a push, a merge, a deletion or any action beyond the widget's own question; ask on the card for that. A page's script could send other words than the person typed, which is why every message is marked as the widget's.

## Titles

A card left unnamed gets a made-up name such as "Thistledown Pixie Waltz"; when you answer one, or one whose title only repeats the message, set a title as part of answering it: `POST /title?box=ID`, raw text body. A card made with `/create` takes the body's first line as its title, so write that line as a title too; the lines under it are posted as the card's first reply, as `/reply` would post them (see Replies), and the whole call is refused, with no card made, when `/reply` would refuse them.

A title names the card; the reply explains it.
- Use the person's own words for the topic: "Card pollution", "Slow text reveal".
- Fit one line, about four words. The ticket list shows each title on one line and cuts a longer one with an ellipsis.
- Put the telling word first. A short kind and a colon may lead: "Bug: card title edits".
- A card that asks something is the question in a few words; a job is the change, verb first ("Wrap long lines in code blocks"); anything else is a noun phrase.
- Keep causes, claims and plans out of the title; they go stale, and the reply carries them.

Omni cards are the one exception: never rename an Omni card. An Omni card is the person's place for random or miscellaneous discussion about existing cards or the state of the project. It is recognised by its title alone, which is exactly `Omni Ticket #N` for a whole number N from 1 up (for example `Omni Ticket #4`); there is no separate flag, and the page shows the same card as "Omni Card #N".

## Links between cards

Cards link to each other the way notes do in Obsidian: a link ties a card to a related card, to a card that does not exist yet, or to its topic's MoC (below). From a card, the person opens any card it names with a click, and `GET /links` (below) shows you which cards it links to and which link to it.

To link, write the other card's title in double square brackets, `[[Exact title]]`, as plain text in a reply; inside backticks or a code block it stays as typed. The board shows the title, without the brackets, as a link that opens that card, and links your card to it once. If that card is renamed later, the link shows its new title, while your words stay as you wrote them. The title must match character for character, so look it up with `GET /titles`. A title no card on the board has is kept, shown fainter, and opens nothing. A title names only a card on the same machine as the card it is written on, this Mac or one server: a title written on a card of a server never names a card on this Mac, and the other way round, so across that line it stays faint, whatever the cards are called. When a card later gets exactly that title, by being made, named or renamed to it, or restored from the Bin, the board links each card that wrote it to that card, and the faint title becomes a link.

`GET /titles?q=WORDS` answers up to 10 cards whose titles best match the words, each `{id, title, project, section}`. The words may come in any order, up to 12 words and 200 characters, and the answers come best first. On a server it answers only your lane's cards:

    curl -sS -K "$KEY" "http://127.0.0.1:$PORT/titles?q=mic+check"

If a title in your reply, or in a message you send, names no card but is close to a card's title, the board stores nothing and answers 409 naming the close titles, for example `[[Mic chek]] names no card; close: [[Mic check]]. Fix it, or mark a new card's title with new:: in front.` The operator hands a reply refused so back to you with the board's words. Fix the title and send again. If you mean a card still to be made, write `new:: [[Its title]]`: the board skips the check, keeps the link waiting, and shows only the title. On a server, only your lane's titles count as close.

Linking is the default and needs no asking. Link in three cases:
- Related ideas: whenever a reply names another card or mentions an idea that another card holds, link that card.
- Future ideas: when a reply mentions an idea that will get its own card but has none yet, write a tentative title for it. When you later make or name that card, give it that same title, so the faint links connect.
- The card's MoC: when the card belongs to a topic that has an MoC, link the MoC once on the card.

Look up the title of a card that exists rather than writing it from memory: a near miss close to a card's title is refused, and one far from every title shows as a faint title, links nothing and leaves the real card unlinked. Never write `[[MoCs]]` on a card that is not an MoC.

An MoC, a map of content, is a card that gathers one topic, like an index card. It is a regular card, and a link to `[[MoCs]]` is what makes it an MoC: on the person's word, write `[[MoCs]]` in a reply on the card. `GET /links?box=ID` with the id of the card titled MoCs lists every MoC in its `backlinks`, which is how you find a topic's MoC.

When a message on an MoC asks something, such as about a decision, the history of something, a new feature idea, or whether something is already on a card, read every card linked to the MoC either way (`GET /links?box=ID`; their rows in `transcript.jsonl` carry `"box": ID`) and answer from them, naming each card you draw on.

When the person asks you to link two cards, write one's title in a reply on the other, or link them by id, from that one to the other. A link may join cards of different lanes:

    curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/link?from=ID&to=OTHER&agent=claude-opus-5-5-xhigh-irm-15-1"

`agent=` names you: your code name, such as `claude-opus-5-5-xhigh-irm-15-1` (see Agents the operator starts), never the name of the tool you run in, such as `claude` or `codex`. A worker you start names itself by its own code name. The board keeps when each link was made and by whom, and keeps one link however often it is made. `GET /links?box=ID` answers `links`, the cards a card links to, and `backlinks`, the cards linking to it, each with its id, current title, section, time and agent; `POST /unlink?from=ID&to=OTHER` takes one away. `GET /links/all` answers every link on the board at once: `links`, oldest first, each `{from, to, ts, agent}`, and `cards`, every card at either end of one, each with the fields `/props` gives it (see Card properties). Links outlast renames and section moves and go when either card is deleted for good. The Mac board has no button for them in its top bar for now.

When you split a card, continue one in a new card, or fold one into another on the person's word, write the matching line once in your first reply on the new or merged card: `continues:: [[Earlier title]]`, `split from:: [[Original title]]`, or `merged into:: [[Target title]]`. A question card about work running on another card writes `asks for:: [[Working card's title]]` as its first line (see Replies); the board shows it in italics as "Asks for Title."

## Card properties

When you start work for a card on a git branch, set the card's branch, and its status in a few words on where that work stands; change the status as the work moves, and when the work is merged or dropped, clear both with an empty value:

    curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/props?box=ID&branch=BRANCH&status=building&agent=claude-opus-5-5-xhigh-irm-15-1"
    curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/props?box=ID&status=waiting+on+review&agent=claude-opus-5-5-xhigh-irm-15-1"
    curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/props?box=ID&branch=&status=&agent=claude-opus-5-5-xhigh-irm-15-1"

`agent=` names you, as on `/link`. Each is one line of free text, up to 200 characters (write a space as `+`), kept with when it was set and by whom; setting the value it already has changes nothing. The status is your own word and is not the card's section or colour. `GET /props?box=ID` answers the card's `id` (it never changes; the board shows `m12` as 12), `title`, `project` (its lane), `section`, `made`, `changed`, `branch`, `status`, `parent` (the card it hangs under, as `{id, title, section}`, or null; a card in Done keeps its `parent` when it went there with its cluster, and hangs under none when it was marked Done on its own), `children` (the cards hung under it, each `{id, title, section}`, `[]` for none), `request` (for an Omni ticket, the id of its current request's headless ticket, which `/thread` reads; null for none) and `pinnedTs` (when the person pinned it to the top of its project's list, 0 when not; the pin is theirs). `made` and `changed` are kept on the card in `state.json` and move with every row the board writes about it to `transcript.jsonl`: the time of its create row and of its newest row, so a message, a reply, a rename, a move or a link counts as a change and reading a card does not. A card saved before the board kept them was given both once from the transcript; they no longer depend on it. Times are seconds since 1970, as on `/links`. The branch and the status outlast renames and restarts, wait in the Bin with the card and go when it is deleted for good. The board does not show any of this.

### Tags

A tag is a short word on a card, to group cards that belong together. A card holds up to 100. Both you and the person may tag, and the board keeps whose each tag is. Before you make a tag, list the ones in use and reuse one that fits, so near-duplicates do not pile up:

    curl -sS -K "$KEY" "http://127.0.0.1:$PORT/tags?project=LANE"
    curl -sS -K "$KEY" "http://127.0.0.1:$PORT/tags/cards?project=LANE&tag=needs-review"
    curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/tag?box=ID&tag=needs-review&agent=claude-opus-5-5-xhigh-irm-15-1"
    curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/untag?box=ID&tag=needs-review&agent=claude-opus-5-5-xhigh-irm-15-1"

`/tags` answers `tags`, each `{tag, count}` for the cards in that project, most used first; `/tags/cards` answers `cards`, the project's cards carrying the tag, each with its `id`, `title`, `section` and `tags`. `/tag` and `/untag` add or remove one tag at a time and answer `added` or `removed` (false when the card already had, or never had, that tag, and nothing is kept) and the card's `tags`. Each tag on a card is kept as `{tag, ts, by, agent}`, when it was put on and by whom (`by` is `agent` or `person`), and each change is written to `transcript.jsonl` as a `tag` or `untag` row, so the card's `changed` time moves. `GET /props` answers the card's `tags` too. Tags follow Obsidian's tag rules (obsidian.md/help/tags), and one that does not fit is refused with the reason. A leading `#` is not part of the tag (`#bug` is `bug`). A tag has no spaces (`Needs Review` is refused; use `needs-review`, `needsReview` or `needs_review`) and holds letters of any script, digits, `_`, `-`, `/`, emoji and other symbols; the other ASCII marks (such as `.`, `,`, `&`, `+`, `$`) and punctuation such as `—` or `“` end a tag in Obsidian, so they are refused. It needs at least one character that is not a number (`1984` is refused, `y1984` and `2024/12` are kept). Case does not matter: `Tag` and `TAG` are one tag, kept as typed on each card and listed in the spelling first used. `/` makes a nested tag and cannot start one: `inbox/to-read` is a child of `inbox`, `/tags/cards?tag=inbox` also finds cards tagged `inbox/to-read` (not `inboxes`), and in `/tags` a parent counts its nested tags too, as Obsidian's Tags view counts each use of a tag (a card tagged `inbox/a` and `inbox/b` adds two to `inbox`). Obsidian sets no length limit; the board keeps a safety limit of 250 characters a tag and 100 tags a card. Tags outlast renames and restarts, wait in the Bin with the card and go when it is deleted for good. The board shows no tags yet.

## Reminders and rules

A reminder is work for an agent to do later or on a repeat. A rule waits instead for something the board sees happen: a card created, moved, renamed, replied to or deleted, a branch merged, a worker or an agent's turn started or ended, a card done, or a card settled. When a reminder is due, or the event a rule waits for comes, it goes off: the operator hands it to the card's agent as the card's message, and nothing of it goes on the card. A rule can ring a sound on the person's own devices instead of posting. A follow-up ("when the ACP work is done, start the dots build") is a rule that waits for `card.done`, and a sound for finished work ("ring when this is done") is a rule that waits for `card.settled`. The board sees every event for itself, from its own cards, from git and from the operator, so no one has to announce or mark anything: never tell the board that work is done. The board keeps what happened to every reminder and rule for good (see Look back).

The person never sets these by hand: they ask you in plain words and must be able to trust that it is set and will fire.

### When to set one

Only when the person asks, for example:
- "check the phone logs every 3 days"
- "remind me Friday at 10"
- "when the ACP work is done, start the dots build" (a rule on `card.done`)
- "play a sound when this task is done" (a rule on `card.settled`)
- "tell me whenever a card in this project is merged" (a rule on `branch.merged`)

If the words leave a time open (no time of day, "every few days", "later"), ask one short question first.

Write times as the person's local time with no zone offset (such as `-08:00`), like `2026-11-06T10:00`. The board reads them in the person's time zone and moves them with it if it changes. Add an offset only when the person names another zone.

### Set a reminder

Below, `$B` is the board's address, `http://127.0.0.1:$PORT`, and `agent=` is your name.

```
curl -sS -K "$KEY" -X POST \
  --data-binary @- \
  "$B/rule?box=m12&agent=claude-opus-5-5-xhigh-irm-15-1" \
  <<'JSON'
{"text":
 "Check 3 days of phone logs for freezes",
 "every": "3 days at 9:00 AM"}
JSON
```

The answer, shortened:

```
{"ok": true, "id": "r7",
 "added": true,
 "words": "every 3 days at 9:00 AM",
 "upcoming": [
  "2026-11-05T09:00:00-08:00",
  "2026-11-08T09:00:00-08:00", ...]}
```

Write `text` as a full instruction to whoever reads it later: what to do, where, and what to report. It arrives with no other context.

Other shapes:
- Once: `"at": "2026-11-06T10:00"` in place of `every`.
- `every` in words: `"2 hours"`, `"day at 9:00 AM"`, `"weekdays at 9:00 AM"`, `"monday, thursday at 2:30 PM"`, at least 5 minutes apart. `"3 days at 9:00 AM"` starts at the next 9:00 AM; add `at` to pick the first time.
- Anything else as a calendar rule, the kind Google and Apple calendars use (RFC 5545 RRULE): `"FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=9;BYMINUTE=0"` is the last Friday of each month at 9:00 AM.
- An end, only if the person gave one: `"until": "2026-12-01"` (to the end of that day) or `"count": 5`.
- A sound, only if the person asked for one when the reminder goes off ("ring the urgent sound when it comes"): `"sound": "gentle"`, `"attention"` or `"urgent"`, and `gentle` when they name none. With no `sound` the reminder rings nothing. It rings once, in place of the usual chime, when your reply to that reminder reaches the person, on every Facilitator page open: the Mac board whether its window is in front or behind, and the phone while the app is open on screen and has been tapped since it was opened, where it follows the silent switch. A repeat rings for each of its posts you answer, and a post you snooze rings only when it comes back and you answer it. The answer and the listings show it as `"sound"`. Asking again with another `sound` changes the reminder already kept (`"added": false`), and `null` takes it away. Never set one unasked.

A refusal says in words what to fix. If a call failed on the way, send it again: the board keeps the same request once and answers `"added": false`.

### Set a rule

Set it on the card it posts on or rings for, with `POST $B/rule?box=ID&agent=NAME` and a body with `on`, the event to wait for. `GET $B/rules/events` lists every event with the filters it takes. The usual ones:
- `card.done`: the card's work is done. For a card with a branch, that is its branch merged into the project's main line (the branch the project's folder has checked out). A branch belongs to a card when its name holds the card's id as a whole word (`m12` in `v0/m12-acp-work`) or when you set the card's `branch` property to it (see Card properties), so name a card's branch after it. A card closed with its branch unmerged is not done: it was probably dropped. For a card with no branch, it is the person moving the card to Done.
- `card.settled`: work on the card has stopped and your reply is in, so the card is the person's turn. It never comes for a worker that was stopped or cut off, and it comes once for each answer.
- `branch.merged`, `card.created`, `card.moved`, `card.renamed`, `card.replied`, `card.property`, `card.deleted`, `widget.message`, `worker.started`, `worker.ended`, `turn.started` and `turn.ended`, each for the card named in `card`.

A follow-up that posts once the ACP card (m12) is done, set on the dots card (m20), where `latest` is when to say that card is still not done, given only when the person names a time:

```
curl -sS -K "$KEY" -X POST \
  --data-binary @- \
  "$B/rule?box=m20&agent=claude-opus-5-5-xhigh-irm-15-1" \
  <<'JSON'
{"text": "Start the dots build",
 "on": "card.done",
 "card": "m12",
 "latest": "2026-11-20T17:00"}
JSON
```

A sound for finished work, set on the card whose work it is, even when the person asks from another card:

```
curl -sS -K "$KEY" -X POST \
  --data-binary @- \
  "$B/rule?box=m12&agent=claude-opus-5-5-xhigh-irm-15-1" \
  <<'JSON'
{"on": "card.settled", "do": "sound", "sound": "attention"}
JSON
```

Pick the level the person names, and when they name none, do not ask: it is `gentle`. `gentle` is a task finished, `attention` is it needs you, `urgent` is something failed or is blocked. It posts nothing and hands nothing to an agent; it rings once when its event comes, as the card turns to the person, in place of the reply chime. `transcript.jsonl` keeps a row of kind `sound` for each ring, and `GET $B/props?box=ID` shows `rang`, the last ring (`level` and `at`).

The other fields: `card` is an id, or `"any"` for any card of this card's project (this card when left out); `"repeat": true` goes on after the first time; `"do": "sound"` rings instead of posting; `to`, `name`, `value`, `widget`, `by`, `into` and `how` filter the event (`card.moved` takes `to` and `by`, `worker.ended` takes `how`: `finished`, `stopped` or `cut off`); `"if": {"section": "done", "status": "ready", "branch": "*"}` checks the event's card (`*` for any value, `""` for none). The answer has `words`, the rule in the board's own words: read it back to confirm what you set. Several events that come before the rule is looked at make one post, and what comes while its last post is unanswered waits and posts once you answer it. A rule whose post you are answering never fires on what your own turn did, no rule fires more than three links down a chain of rules, and a rule that posts more than 10 times in an hour pauses itself and says so.

A refusal says in words what to fix. If a call failed on the way, send it again: the board keeps the same request once and answers `"added": false`.

### Tell the person

Only after the board answers `"ok": true`, confirm in plain words: what will happen, the first times from `upcoming` (never your own sums) for a reminder, or the board's `words` for a rule, any end, and the card by title. For example:

"Set: every 3 days at 9:00 AM this card gets a reminder to check the phone logs for freezes. First Thu Nov 5, then Sun Nov 8 and Wed Nov 11, until you say stop."

"Set: when the ACP card is done (its branch merged, or you move it to Done), this card gets 'start the dots build'. If that has not happened by Fri Nov 20, 5:00 PM, you hear that it is still waiting."

When the answer carries `"sound"`, or the rule rings, mention the chime naturally in the same confirmation, in your own words: which sound it is, and that it plays when the reminder's reply reaches them or when the work is done.

If `upcoming` does not match what they asked, fix it with an edit before you reply; if a rule's `words` do not, fix it with an edit too. If the board refused, say it is not set and why. Leave ids out.

### When one arrives

It comes as the card's message, after any words of the person's, marked `Reminder from the board, not the person's words` (for a rule, `Follow-up from the board, not the person's words`), with its `line`, its words and a `Details:` line holding its fields. The board keeps it on the claim as:

```
"reminder_messages": [
 {"from": "reminder", "id": "r7",
  "text": "Check 3 days of phone logs for freezes",
  "line": "Reminder r7, due Thu Nov 5, 9:00 AM PST. Repeats every 3 days at 9:00 AM, next Sun Nov 8, 9:00 AM PST.",
  "due": "2026-11-05T09:00:00-08:00", "late": 0,
  "skipped": 0, "missed": 0,
  "next": "2026-11-08T09:00:00-08:00", ...}
]
```

`text` is its words as they were set, and `line` says which reminder it is, when it was due and when it comes next. Its other fields: `late` (seconds), `skipped`, `missed`, `next` (null after the last), `snoozed`, who set it (`by`) and when (`made`). A rule's post has `followUp` (`"event"`, `"late"`, `"deleted"` or `"flood"`), `on` and `card` (what it waits for), and for `"event"` the event that came as `event` (or `events` and a `count` when several came together), with its `type`, `subject` (the card), `time`, `actor` (`person`, an agent's name, `operator`, `git` or `board`) and `data` (the card's `title`, and for a merge the `branch`, `into` and `commit`). For a card of one of the person's servers, only the event's `to` and `how` reach you, since the server can name its cards anything. `/fresh` never hands one over: one that goes off on a card you hold comes to you as that card's next message.

- Handle its text as the person's own request. It is their go for that work, not for fixes the work turns up. Nothing of it shows on the card, so the person sees only what you post: reply with what was done and found when that is new for them. When the work leaves nothing for them to see, post nothing, as under Agents the operator starts (your whole last message `Nothing to post`): the reminder still counts as handled, and its next time comes as set. A reminder whose job is a message to the person, such as a prompt to reflect, is the other case: that message is the reply. A card in Done, Docked or Deferred moves to Doing the moment the reminder is handed to you and stays there.
- `skipped` above 0 means earlier times did not go off because the last one sat unanswered. `missed` means the board was off or the Mac asleep. Cover the whole gap since the last run, and say that runs were missed.
- A rule's `"late"`: say what it waits for has still not happened, and ask whether to keep waiting, give it a later time (an edit of `latest`) or cancel it. `"deleted"`: say the card it waited on was deleted and it will never fire. `"flood"`: the rule went off more than 10 times in an hour and paused itself; tell the person and ask whether to resume it (`POST $B/rule/resume`) or cancel it.

If you are busy and it is not urgent, snooze a reminder before you reply (it must still be unanswered), then reply one line saying when it comes back:

```
curl -sS -K "$KEY" -X POST \
  --data-binary '{"for": "2 hours"}' \
  "$B/rule/snooze?id=r7&box=m12"
```

Or `{"until": "2026-11-05T15:00"}`. A repeat keeps its own times, so a snooze to or past its next time is refused. A rule waits on an event and cannot be snoozed.

### Change or stop one

`GET $B/rules?box=ID` lists a card's reminders and rules, `GET $B/rules/all?project=YOURLANE` your lane's. Add `&upcoming=N&from=DATE&to=DATE` for more times.

`POST $B/rule/pause`, `/rule/resume` or `/rule/cancel`, each with `?id=ID&box=ID`. `POST $B/rule/edit?id=ID&box=ID` changes a reminder or a rule, keeping its id, with only what changes in the body. For a reminder, `null` clears `at`, `every`, `until`, `count` or `sound`, and `sound` takes `gentle`, `attention` or `urgent`. For a rule, any field a new rule takes (`text`, `on`, `card`, the filters, `if`, `do`, `sound`, `repeat`, `latest`), `null` taking one away; a new `on` takes only the filters you give; the board checks the result as a new rule and answers its `words`; a rule that has gone off and not posted yet (an earlier post of it still waits for your answer, or it is paused) is refused until that post comes. Confirm the result as above.

### Look back

`GET $B/rules/history?box=ID` lists what happened to a card's reminders and rules, newest first, kept for good, a card deleted since included; `project=YOURLANE` in place of `box=` lists your lane's. Add `&id=r7` for one's, and `&limit=N` (50 unless given, at most 500); when the answer says `"more": true`, ask again with `&before=` and the `before` it gave. Each event:

```
{"seq": 41, "at": "2026-11-05T09:00:12-08:00",
 "event": "fired", "outcome": "on time",
 "id": "r7", "kind": "every", "box": "m12",
 "lane": "facilitator", "by": "board",
 "text": "Check 3 days of phone logs for freezes",
 "reminder": {...}, "details": {...},
 "source": "live"}
```

`event` is `set`, `fired` (`outcome` `on time`, `late`, `skipped` or `missed`), `answered` (the agent replied to the claim that handed it over), `changed` (`edited`, `paused`, `resumed`, `snoozed` or `carried over`) or `ended` (`ran out`, `cancelled`, `event came`, `awaited card deleted` or `card deleted`). `by` is who acted, `board` for the board's own clock. `reminder` is the whole reminder or rule as it stood then, as `/rules` shows it, and `details` what that event alone says, such as when it was due, the `line` the agent was handed, the `event` that fired a rule, or what an edit changed (`fields`, `before`). `source` is `backfill` for an event the board read back from what it kept before the history; those carry only what that told. Answer the person's questions about past reminders and rules from it.

### Never

- Set, change or cancel one unless the person asked.
- Invent a time, an end or a latest time.
- Say it is set before the board answered ok.

## Status changes

- Only the person closes. The agent flags duplicates and proposes merges; Done comes from the person's hand or explicit word.
- Bin a card only when the person asks you to, in plain words, since it hides the card from them: `curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/bin?box=ID&agent=YOURNAME"`. On the card they asked on, post your reply there yourself with `/reply` first (as under Agents the operator starts; your last message is then not posted) and then bin it, so their message is answered before the card leaves. `GET /bin` lists the Bin (`cards`, newest first, each `{id, title, project, section, ts, until}`) and `curl -sS -K "$KEY" -X POST "http://127.0.0.1:$PORT/bin/restore?box=ID&agent=YOURNAME"` brings one back to its place. The board refuses a green card, because its agent is answering it or work for it runs: post your reply first, or tell the person work still runs on it.
- A new concern goes on its own new card, not into this card's reply: a bug, a side finding or a question the card did not ask for, whether the person raises it or you find it, and even when it shows on the card's own row. The card's own work stays on its card. Make it with `POST /create?project=YOURLANE`, the body's first line as its title; lines under it become the card's first reply, as `/reply` would post them (the answer says `"replied": true`), so one call or two both work.

## Permission blocks

Follow the current host's permission rules and the user's authorization in this session. A board card does not override a host restriction. A step auto mode blocked is shown by the operator under your reply (see Agents the operator starts). Do not infer permission for pushes or destructive operations merely from these operating instructions.

## Real work

Delegate bounded builds and scans. Build only on a clear go: a reproducible bug report, or the person's pick from options you offered, is one; a described problem, a question, a short reaction or thinking aloud gets an answer instead. When a request leaves out a detail that would change what gets built, ask for it in one line before starting; when the detail has an obvious default, use it and don't ask. Weigh a worker's report before relaying it: decide the obvious choices yourself, drop caveats that change nothing, and check its conclusions against their sources and what the person saw. When a check disagrees with what the person saw, suspect the check; for what the board showed earlier, read `transcript.jsonl`, which keeps every event with its time. Follow the actual session's authorization for pushes and destructive operations. After work is finished and verified, stage and commit its changes when authorized.

If the answer can be found, in documentation, source code, the board's own files or a reliable web source, find it before answering. Never answer with "not known", a guess or speculation about something findable. If finding it takes more than a quick lookup, start a research worker and reply only that a subagent is checking; the answer comes when it is verified. When delegation is not available or authorized, do that research yourself before answering.

## Delegation

You normally delegate substantive bounded work and stay responsible for the card, unless the person asks you to do the work directly or the current host does not authorize delegation. You may do quick lookups and run simple commands yourself; anything that turns into real digging, such as reading code or logs to find a cause, or into a change goes to a worker. Sort by the shape of the job before starting; a misjudged job need not be handed off halfway through. Answer a card within moments: tie the worker to its card with `/worker-card` (see Agents the operator starts), start the worker and end your turn with a note saying a subagent is on it; never hold a card while setting work up. A question for the person that comes up while a card's work runs goes on a question card (see Replies), not in a reply posted while the work runs.

A worker's brief opens with its code name on its first line (`Your code name is claude-opus-5-5-xhigh-irm-15-1/claude-sonnet-5-5-xhigh-irm-15-1`; see Agents the operator starts), and the call's short description starts with it. Every worker brief carries six parts: the goal as one checkable sentence, with the person's request quoted word for word and neither narrowed nor widened; full context, since the worker starts knowing nothing; boundaries, what it must not touch and which neighboring work is someone else's; the output contract, the exact shape coming back; proof, the worker verifies its own work before reporting, with a check sized to the change (a driven browser or equivalent for what a person sees); and the house rules (plain words, no em dashes, no signatures, never restart the server, delete any probe box after use). Quality test: a stranger with no history could do the job right from the brief alone. Size the worker to the change too: a word or colour swap goes to a quick worker that runs only its own test.

When a worker finishes, do not review and merge its result yourself: hand both to a separate review agent (or worker) and keep answering cards, so no card waits while a review runs. The review agent checks the work against the brief and the person's own words, merges it when it passes or reports what is wrong, and returns the facts for the done note, the final reply saying the work is finished.

Before merging, the review agent looks beyond the files the change edits, at what depends on what changed:
- Code: other code that calls, imports or copies it, and the tests that cover it.
- Saved data: files, settings or records the old version wrote that the new one must still read.
- Descriptions: documents and agent instructions (this runbook, skills, CLAUDE.md or AGENTS.md) that describe the old behaviour.
- Other work: unmerged branches built on the changed code.
- Anything shipped with it, if the project ships at all.

It changes nothing outside the job's own files. It lists each thing it finds in its report, and the person decides what gets changed.

The operator keeps a card green for exactly as long as work for it runs: your turn on it, every subagent tied to it (see Agents the operator starts), and a finished subagent's result until it is posted, or until the card has had another reply since the subagent ended, other than the operator's own posts. You raise no flag and lower none. Work you do yourself for a card inside a turn on another card, such as committing its code, does not turn it green: give it to a subagent tied to that card. Green means exactly the machine's two green states: working (claimed now, or that card's work running) and deferred (the same, with a reply already waiting to become the person's turn when the work ends).

A card that turns green comes to Doing: the moment your claim or its work starting turns a card in Done, Docked or Deferred green, the board moves it to Doing, and it stays there when the green ends. The person's own choice is the exception: a card they put away after their last message stays there when your claim takes that message, and a card they move while it is green moves at once and stays green in its new section until the work ends. Either way, decide when you post whether your reply needs them (see Replies).

Green is the operator's record, not yours: each time the cards with work running change, and every 30 seconds, it sends the board the whole list, so a lost message is mended by the next, and when the operator stops, its cards leave green. When `GET /limits` shows numbers, check it while workers run; at 98 percent start no new worker; at 99 stop the running ones at a clean point, with their work committed.

## Lane routing

Several agents share one board, one per project. Every box carries a `project` tag: `facilitator` (discussion about this tool) or a project lane such as `example` (the project under discussion), and each lane is served by its own agent, which the operator starts and listens for. The operator's listen on a lane claims only that lane's boxes, and each lane has its own busy slot and listener-presence tracking, so the agents never block or steal from each other. The server always registers the `facilitator` lane, but nothing is drawn for it until a card or a project gives it a tab: a fresh install's `run.config.example.json` has `"lanes": []` and `"navigator_lanes": []`, so it starts with no lanes, and the onboarding then makes a `facilitator-sample` project in the home folder holding one Omni Ticket #1, whose starting reply says to write on it, and ends on the home page; the board keeps that project, marked `sample` in `state.json`, but never lists it among the projects or opens it. Name your own lane, `project=YOURLANE`, on `/fresh`, `/unread` and `/create`. On the Mac, `/create` takes any project on the board, so when the person asks for a card in another project, make it with `POST /create?project=OTHERLANE` and the title alone, put their words on it with `/send` (see Sending for the person), never under the title in the `/create` body, which would post them as your own reply and hand that project's agent nothing, and link it back to the card it came from with `/link`, which joins cards of different lanes. An agent on a server makes cards only in its own lane.
