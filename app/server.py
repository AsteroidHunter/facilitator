"""Triage facilitator — thinnest possible local server.

The board listens on a pair of loopback ports: the one run.config.json names
(port, 8877 when it names none) for the desktop and the agents, and the one
above it, which Tailscale Serve targets, separately gated. `facilitator run`
moves the pair to a free one when something else holds it and writes the new
port into the config. Every route on the gated socket requires a persistent
session, except the install/sign-in page, its manifest and icons, and auth
endpoints. An old Serve mapping to the board's own port prevents startup
until it is removed. One server per folder: server.lock beside state.json is
held for as long as the server runs, and names its pid and port.

Everything the board writes is in data/ at the top of the checkout, beside
app/, which holds this file and the pages; data_folder.py says what is there.

One page, one state file. The human types into per-item boxes; messages queue
FIFO; the operator (app/agent_operator) drains each lane's queue one box at a
time via GET /wait (long-poll) for the project's agent it started, and the
answer goes back via POST /reply.

Every page, script and sheet the board reads from its files (/, /page, /m and the
shared files they load) is gzip compressed on either port when the request's
Accept-Encoding takes gzip; pictures go as they are.

On the board's own port every request carries the agent key (data/agent.key,
sent as a bearer key; data/agent.curl carries it for curl -K) or the board
window's cookie, except GET /unread; any other is answered by BoardLock alone,
a page open of / or /m with a page saying to open the board in the
Facilitator app and anything else with a 401. The phone's port and the agent
door ask as they always did.

Endpoints:
  GET  /                    -> index.html, the card board
  GET  /page                -> page.html, the same lanes drawn as one typed page
  GET  /state               -> full UI state (pages read this), with rev, the
                               board's revision: every saved change moves it,
                               and settingsRev, the settings' own revision
                               (see /settings), code, the mark of the board
                               page's own files (_board_code_mark), and
                               onboarding: true while the profile is not
                               complete (see GET /profile), so
                               a page open across a restart puts the
                               onboarding up without a reload, and update
                               while there is one to tell of: {offer: main's
                               version, version: this board's} while a newer
                               version waits for the person's yes, {running:
                               true} while an update runs (GET /update),
                               setup while this Mac's operator says how the
                               copies its agents wait on download (see the
                               downloads the agents wait on; the phone's live
                               section carries it too, null when there is none),
                               and speech: {provider} while speech to text is
                               on, a key kept and wsproto installed (GET /speech)
  GET  /state?since=R[&delta=E] -> the same reading for a page that holds one
                               (the Mac board). since blank, or a reading
                               this run cannot build on, is the whole reading
                               with epoch beside it. With delta naming this
                               run's epoch and the board still remembering
                               what it sent at R (its last DESK_KEPT readings),
                               only what differs comes: {delta: R, rev, epoch,
                               count, gone, after or ids as on /m/state, keys:
                               the reading's field names in order, only when
                               they are not the ones held, set: the fields
                               that differ, each whole, boxes: the cards that
                               differ}. Laid over the reading held, that is
                               the reading /state gives
  GET  /m/state[?since=R][&delta=E][&ops=A,B] -> what the phone reads: {rev,
                               changed, live, epoch, page, ...}. epoch is this
                               server run's name for its readings and page the
                               mark of the phone page's own files
                               (_phone_code_mark), both on every answer. With
                               since naming the revision the phone already
                               holds and nothing saved since, only rev,
                               changed:false, those two and the live section
                               (who is listening) come back; otherwise the cards with
                               the fields the phone draws, the title, the tabs
                               and the lanes as well. delta names the epoch of the reading
                               the phone holds: when it is this run's and the
                               board still remembers the cards it sent at R
                               (its last PHONE_KEPT readings), the answer has
                               delta:R and only the cards that differ from
                               that reading, with gone (ids no longer on the
                               board), after (each new card's id mapped to the
                               id before it, "" for the first), count (cards on
                               the board) and, only when those cannot rebuild
                               the order, ids (the whole order). Without delta,
                               or with one that cannot be built on, every card
                               comes, as it always did. An answer of
                               PHONE_GZIP_MIN bytes or more is gzip compressed
                               when Accept-Encoding takes gzip. ops names up
                               to 32 operation ids and each is answered
                               {status: applied|unknown, result} in the same
                               reading. Every reading carries speech as /state
                               does, while speech to text is on
  GET  /op?id=OP            -> one operation id's receipt: {status, kind, box,
                               result, rev}; status unknown for an id the board
                               holds no receipt of. A receipt is kept well past
                               the point a phone stops retrying (never let go
                               while younger than OP_EVICT_FLOOR, and at most
                               OP_RETENTION), so unknown for an id a client
                               could still be sending means it never landed; a
                               much later query cannot tell a never-landed id
                               from one whose receipt has since aged out
  POST /send?box=ID[&via=mini|voice|dictation|mini-dictation][&by=agent][&agent=NAME][&op=OP][&device=mac-narrow][&stay=1] -> body = the message text (plain text).
                               via states where it was typed: mini is the small
                               card in the corner, voice is words spoken through
                               the voice layer (app/voice), whose reply is read
                               aloud, no via at all is the big card in the
                               middle. dictation is a message the big card or
                               the phone sent with words speech to text put in
                               the reply box still in it, and mini-dictation the
                               same from the small card, which keeps the small
                               card's rules; either is typed into the box as
                               any message is, held for typing the same way,
                               and its bubble shows a small microphone
                               (pendingVia). Only those literals are stored (as
                               the message's via field), so any other value and
                               any older caller land exactly as before. A card
                               sent a voice message is never held for typing
                               (see /wait).
                               device=mac-narrow is the one thing a page says of
                               where the message came from: the phone page in the
                               Mac's narrow window. The board works out the rest
                               itself, as it does how the message was sent, and
                               keeps both (device phone, mac, mac-small,
                               mac-narrow or unknown; method typed, dictation or
                               voice) with the number of words on the reader's
                               own message in the transcript row and on the
                               card's message, for the daily counts and the home
                               page's later chart alone: no answer carries
                               them. The phone's door says phone whatever the
                               page says, and a Mac page can never say phone;
                               any other value of device is ignored.
                               by states who sent it, apart from how: by=agent
                               is an agent that put the message on the card for
                               the reader (a voice or text assistant), and agent
                               is its name, cut to 24 characters. Every send an
                               agent makes (_agent_request: one with the agent
                               key, or through the agent door) is
                               stored as an agent's, whether or not it says
                               by=agent, so only the board's own pages and the
                               phone send the reader's own words. Only the
                               literal "agent" is stored (as the message's by
                               field, with agent beside it when named), and a
                               message without it is the reader's own, which is
                               every message stored before the field. It rides
                               with the message to /wait and /fresh
                               (message_by, message_agent), the answered batch,
                               the transcript row, /thread and the pages
                               (pendingBy), whose bubble shows a small robot.
                               Sending to a docked or parked card brings it back to
                               Doing in the same saved update, and lets go a move
                               held on a green card (_green_move), unless the
                               page says stay=1: a message that waited on the page
                               for the last words of speech to text, and
                               landed after the reader put the card in Docked
                               or Deferred meanwhile, leaves the card where the
                               reader put it, and is marked stay, so the claim
                               that brings the card to Doing for it remembers
                               the section the card was put in (_lit). Only the
                               literal 1 counts, any
                               other value and any older caller land exactly
                               as before. A done card is reopened by the page
                               once the message is in (/done v=0), never by
                               this route, and the page does not reopen one
                               the reader put in Done after pressing send. op is an
                               operation id the caller minted before its first
                               try, 8 to 64 letters, digits, - or _: the result
                               {ok, mid, box, rev} is committed beside the
                               message itself, the same id sent again answers
                               that result with replayed:true and stores
                               nothing, and the same id with other words is a
                               409. A receipt is never let go while a phone
                               could still be sending its id, so a retry always
                               finds it rather than landing twice. A send with
                               no op lands as it always did and is never
                               deduplicated.
                               With the board's expletives setting on
                               (Settings, Editor, "Replace curse words"), the
                               reader's own words are saved with each curse
                               word on expletives.txt replaced by [expletive]
                               (_curse_free), so the stored message, its
                               transcript row and every reading of it hold
                               only the masked words; an agent's message is
                               stored as it came. The receipt's fingerprint is
                               taken over the words as sent. A word list that
                               cannot be read is a 503 and nothing is stored
                               A title written inside [[ ]] that is the exact
                               title of a card on the board names that card:
                               its id is looked up as the message lands and
                               kept with it as refs ({title: id}, on the
                               message, its transcript row, the answered batch
                               and the readings as pendingRefs), and the card
                               the message is on is linked to it (/link), by
                               the agent when one sent it. The same holds for
                               /reply, whose refs are the card's replyRefs and
                               the history page's refs. A title that names no
                               card yet is kept as a waiting one (its id is
                               ""), and links once a card has that title; one
                               that sits in code stays as typed. A title
                               written directly after continues::, split
                               from:: or merged into:: also gives its link
                               that kind (GET /links, GET /links/all); see
                               "cards named in messages" below. An agent's
                               title that names no card but is close to a
                               card's title is refused (409, nothing stored,
                               the close titles named), on /reply too, unless
                               new:: stands before it; see "checked titles".
  POST /schedule?box=ID[&agent=NAME] -> an agent sets a scheduled message on the
                               card, body JSON: {"text": "...", "at":
                               "2026-11-05T09:00"} once, or {"text": "...",
                               "every": "3 days"} to repeat, every being the
                               board's words or a calendar rule (RFC 5545
                               RRULE, "FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=9;
                               BYMINUTE=0"); a repeat may also name its first
                               time with "at" and its end with "until" (a date
                               or a date and time) or "count" (how many times
                               in all). Times are the person's zone's (POST
                               /timezone) and move with it, keeping their local
                               time, unless they carry an offset. Answers
                               {ok, id, next, added, zone, every and words or
                               once, until, count and left, upcoming (the next
                               few times), more}. When the time comes the
                               reminder goes off: the card's agent is handed its
                               words, a line saying which reminder it is and
                               when it was due, and its details, in the next
                               /wait's reminder_messages, and nothing is put on
                               the card (see "scheduled messages" below).
                               {"text": "...", "after": "m12", "latest":
                               "2026-12-15T17:00"} sets a follow-up instead:
                               it goes off when card m12's work is marked done
                               (POST /work-done), or once at latest to say it
                               is still waiting and goes on waiting (see
                               "follow-ups" below). Only an agent asks this
  GET  /schedules?box=ID[&upcoming=N&from=T&to=T] -> the card's schedules,
                               each as set answers it plus its id, text, by,
                               made, paused, last run, misses, skips,
                               waiting (its last post still unanswered) and
                               snooze (one still to post: at, from, made, by), with
                               upcoming: its next N times (5 when not asked, at
                               most 500) from from (now when not given) and not
                               past to, and more when others follow. Nothing
                               is stored ahead: from and to may lie anywhere
                               from 1970 to 1000 years ahead, a 400 past that
  GET  /schedules/all?owner=O[&upcoming=N&from=T&to=T] -> the same for every
                               card of the lane, soonest first, each with its
                               box and title
  GET  /schedules/history?box=ID|owner=O[&id=ID&limit=N&before=S] -> what
                               happened to the card's reminders and follow-ups,
                               or the lane's, newest first, kept for good (see
                               "reminder history" below): {ok, box or owner,
                               events, more, before}, each event {seq, at, ts,
                               event (set, fired, answered, changed or ended),
                               outcome, id, kind, box, lane, by (who acted,
                               "board" for its own clock), text, reminder (as
                               it stood, as /schedules shows it), details,
                               source (live or backfill)}. id keeps one
                               reminder's; limit is 50 when not given, at most
                               500; before is the seq a page ended at, for the
                               one after it (more says whether there is one).
                               A card deleted for good
                               keeps its history. Agents only; a server's agent
                               reads its own lane's alone
  POST /schedule/cancel?id=ID&box=ID -> take one schedule away
  POST /schedule/snooze?id=ID&box=ID[&agent=NAME] -> body {"for": "2 hours"} or
                               {"until": "2026-11-05T15:00"}: put the
                               reminder's latest unanswered post off. It counts
                               as handled, so a repeat's next time does not
                               wait on it, and its words post again then, the
                               line saying "snoozed from" the time first due.
                               A repeat keeps its own times, and a snooze at or
                               past its next time is refused; so is one with no
                               post waiting. Answers {ok, id, snooze: {at,
                               from, made, by}, next}
  POST /schedule/pause?id=ID&box=ID -> hold it: nothing posts until resumed
  POST /schedule/resume?id=ID&box=ID -> let it run again from its next time
                               after now
  POST /schedule/edit?id=ID&box=ID -> body JSON with any of the fields POST
                               /schedule takes (null clears at, every, until or
                               count): its text, time, repeat or end, keeping
                               its id; a follow-up's are text and latest.
                               Each of these names the card the schedule is
                               on, as cancel does
  POST /work-done?box=ID[&agent=NAME] -> the agent working the card marks its
                               work finished: kept on the card as workDone
                               {ts, agent}, which GET /props reads, and every
                               follow-up waiting on the card posts. Closing a
                               card does not do this. Answers {ok, box,
                               workDone, posted, later}
  POST /done?box=ID&v=1|0[&sid=S&seq=N] -> mark a box done / not done
  POST /close?box=ID[&sid=S&seq=N] -> atomically close from the authoritative card:
                               a card with a reply, reply count, or pending
                               message is marked done; only a truly empty meta
                               card is removed
  POST /working?box=ID&v=1|0 -> a job runs behind this box: it shows green
                               without holding the lane's claim, for as long
                               as the card's lane's agent is in touch with the
                               board (LANE_QUIET, see _lane_in_touch). After
                               that long with no request from it the green
                               expires on its own and the flag goes with it.
                               v=0 and that expiry are also where a turn
                               deferred by a reply under the flag is handed
                               over
  POST /ping?box=ID         -> kept for agents from before the lane rule: it
                               changes nothing on the card and, like any
                               request an agent makes on its lane's cards,
                               keeps the lane in touch
  POST /testing?box=ID&v=1|0 -> raise or lower the ready-to-test marker: a
                               durable per-card flag the agent sets once a
                               delivered change is actually available for the
                               reader to try. v=1 is refused unless the card is
                               awaiting the reader (a completed reply waits and
                               no job runs), so it can never mark active, queued
                               or done work. v=0 always clears. The reader
                               answering the card, and close/done, clear it too.
                               The pages send v=0 when the reader unfolds the
                               ticket.
                               It adds no reply, consumes no claim and moves no card
  POST /doing?box=ID        -> the lane's agent keeps a card in Doing: the section
                               the person put it in, held for the moment the
                               claim ends (filed, in /wait and /fresh), is let
                               go, and a card in Done, Docked or Deferred comes
                               back to Doing. Under the claim or after the
                               answer, whether or not it has posted one, and
                               allowed on a server's lane too. Answers {ok,
                               doing: true} with the card's sections; a page
                               asking is 403, a card not on the board 400
  POST /dock?box=ID&v=1|0[&after=T&sid=S&seq=N] -> move a card to Docked / Doing
  POST /park?box=ID&v=1|0[&after=T&sid=S&seq=N] -> defer a card / bring it back.
                               Docked keeps the card's working or reply color.
                               Dock, park, done and close share an optional
                               per-page sid/seq order; an older command cannot
                               replace a newer one from that page. Dock and park
                               refuse a move decided before a message from the person
                               newer than after, when that basis is supplied.
                               A move to Done, Docked or Deferred (done, dock
                               and park with v=1, close, delete) of a green
                               card, one its lane holds the claim on or whose
                               working flag is live, leaves the card in Doing
                               and is held on it, saved with it, then made the
                               moment the card stops being green: when the
                               agent's answer is posted, its claim ends with
                               none, or its working flag is off (_green_move,
                               _move_after). The person's move is held under
                               the claim and under a live flag alike, and
                               answers {ok, pending, sections}; the agent's
                               under its claim answers {ok, pending, note, and
                               sections}; the agent's under a live flag is
                               refused (409, green true, with the card's
                               sections as they stand). A card the person put
                               in a section after writing to it is brought to
                               Doing by the claim that takes the message, which
                               holds that section the same way (filed, in
                               /wait and /fresh), so the card goes back there
                               when the answer is posted. Any newer move, a
                               move back to Doing (v=0, from the agent too: how
                               it keeps the card in Doing, as /reply's doing=1
                               and /doing do), a message from the person without stay, a
                               raised working flag (the person's held move
                               excepted) and the Bin let a held move go. A
                               reminder brings its card to Doing for good and
                               holds nothing. The dock and park of a person that
                               a message crossed (after) is judged before it is
                               held
  POST /context?box=ID      -> body = the box's two-line context strip (agent-kept)
  POST /title?box=ID        -> body = replacement title (agent keeps titles brief;
                               auto-names are just the chopped first message)
  POST /create?owner=O[&op=OP] -> body's first line titles a new meta box (empty =
                               "…", named later by its first message); ids m1, m2...;
                               `owner` defaults to facilitator. Answers {ok, id,
                               rev, card}, the card in the phone's shape. op
                               is an operation id, as on /send: the same id
                               again answers the first try's id and makes no
                               second card. A page may add src=WHAT, which only
                               the create line in the log carries (CREATE_SRC);
                               an agent's request logs as "agent"
  POST /project?name=N      -> body = the chosen folder's absolute path (under
                               the home directory): creates a new project lane
                               whose lane id is a slug of N, stores {id, name,
                               dir} in state.json so restarts keep it, and
                               returns the id; the lane starts with Omni Ticket #1,
                               holding a starting reply (a greeting and a pro-tip)
                               (_first_omni_reply); a taken id
                               walks numbered suffixes (-2, -3) until free;
                               empty names and bad folders are refused (400),
                               and so is a body past 4096 bytes, unread
  POST /mkdir?path=P&name=N[&machine=M] -> makes the folder N inside the folder
                               P for the folder picker and answers {ok, name,
                               path}. N is refused (400, in plain words) when it
                               is empty, holds a slash, starts with a dot, holds
                               < > : " | ? *, a control character or an
                               invisible one (the two joiners aside), runs past
                               255 bytes, is a name Windows keeps for itself
                               (on Windows), or is already there. P follows
                               /dirs's rules, and the folder is made inside P
                               reached from home without following a link. Past
                               30 new folders in a minute the board answers 429.
                               M is the machine, "this" (the only one) when it
                               is left out
  POST /delete?box=ID       -> legacy empty-meta removal route. A stale caller
                               that sends a nonempty meta card here closes it to
                               done instead, so old tabs cannot erase a thread
  POST /discard?box=ID      -> a page's card made by hand and left with no title
                               and nothing in its box typed: removed for good, not
                               to the Bin, the way an empty card's close ends. The
                               page judges the title and the box, the board the
                               rest: only a card a page made (by_hand, marked by
                               /create) can go; one with a message, a pending or
                               widget post, a reminder, a magic box, an agent's
                               context, link, work-done mark or worktree, a title
                               that is not the board's own made-up name, or any
                               typing ever reported on it (POST /typing) is left
                               as it is (never closed to done).
                               {ok, action}, action "deleted", "kept" or "gone"
                               (already not on the board)
  POST /bin?box=ID          -> move any card to the Bin, the Mac board's garbage
                               can: it leaves every section, its lane's queue and
                               any claim on it, and no reading or agent sees it.
                               Its queued messages, thread, attachments and magic
                               box are all kept. {ok, box, rev}
  GET  /bin                 -> the Bin, newest first: {cards: [{id, title, owner,
                               section, ts, until}], keepDays}, ts when it went
                               in, until when it is deleted for good
  POST /bin/restore?box=ID  -> put a card from the Bin back in its place and
                               section, its queued messages back on the queue.
                               A card BIN_KEEP_DAYS in the Bin is deleted for good,
                               checked when the board starts and once a day. The
                               three Bin routes are local only: the bridge refuses them
  POST /upload?name=F[&op=ID] -> body = raw attachment bytes; saves to data/uploads/ at
                               the top of the checkout (ignored by git, never
                               pushed), returns {"url": "/uploads/..."}
                               unchanged; GET /uploads/<file> serves it back. The
                               bytes stream to a hidden part file, readable only by this account, and
                               are put in place only once complete and only if
                               their first bytes are the kind the name says (415
                               otherwise; an SVG carrying script is refused too).
                               The body may go UPLOAD_STALL_TIMEOUT with nothing
                               arriving and UPLOAD_TIME_LIMIT in all (408). ID is
                               the caller's operation id: a repeat under the same
                               ID is answered with the file already stored
  GET  /upload?op=ID        -> the receipt of that upload: {"url": ...} once
                               stored, {"arriving": true} while it is still coming,
                               404 when this server run has no record of it
  GET  /uploads/<file>      -> a previously uploaded attachment: served from
                               data/uploads/, falling back to data/uploads-old/ for
                               images saved in the repo before attachments moved out
  GET  /laneimg/<lane>/<file> -> a picture out of that lane's OWN internal folder,
                               <lane dir>/<lane id>-internal, the same rule for
                               every lane, the built-in one included. The
                               lane dirs are the ones /state hands out as pwds.
                               <file> must be one plain file name and the resolved
                               path has to sit inside that folder, so .. segments,
                               nested paths, absolute names and symlinks pointing
                               out of it are all refused. Only the image content
                               types in IMG_TYPES are served; anything else,
                               an unknown lane, a missing folder or a missing file
                               is a 404. Lets an agent working in another project
                               show a picture on the board without writing a file
                               into this repo
  POST /magic?box=ID&kind=K[&title=T][&widget=NAME] -> fill the card's magic box, the box
                               beside the card on the Mac board (and above
                               it on the phone, pulled in from the right edge),
                               and open it, in place of whatever it held.
                               It waits on its card and never takes the
                               keys. K is text
                               (shown as typed), markdown (the card's renderer),
                               html (a whole page, run in a sealed frame with
                               no network), image (the picture's bytes: PNG,
                               JPEG, GIF, WebP, or SVG without script; or one
                               https address, which the board downloads once)
                               or url (one https address). The body is the
                               content: text and pages up to 1 MiB, pictures up
                               to 10 MiB (413). T is a title kept with the box
                               (the board does not draw it), 120 characters at
                               most. A web address
                               is asked for by the board first: https only,
                               every address its name resolves to public (this
                               computer, the home network and the tailnet are
                               refused, 400), at most 5 redirects each checked
                               again, no cookies. A website that lets this page
                               frame it is shown live (shown: frame); one that
                               refuses, or answers with an error or something
                               not a page, is shown as a square with the site's
                               name in a box in its middle, which opens it in
                               a new page (shown: preview, reason in fixed
                               words).
                               Answers {ok, box, kind, rev, shown[, reason,
                               url]}, never words from the site itself. 400 for
                               a card, kind, title or address that is wrong or
                               an empty body, 415 for a body that is not the
                               picture it should be, 502 for a site that could
                               not be reached. The content is kept in
                               magic-boxes/ beside state.json, readable only by this account; the
                               card carries only magic: {open, kind, rev, ts},
                               which /state sends for cards that have one; the
                               transcript gets the kind and size, never the
                               content. The phone bridge refuses every /magic
                               route; the agent door lets an agent on a server
                               fill, close, reopen and read back (GET /magic)
                               the box of its own lane's cards and no other.
                               widget=NAME (1 to 40 lowercase letters, digits
                               or -) makes an html page a widget: its page may
                               talk with the board (see /magic/widget), and the
                               card's magic field carries widget and wrev too.
                               The same name on a later page keeps the
                               widget's record
  POST /magic/close?box=ID  -> hide the box and keep what it holds; {ok, open}.
                               404 when the card has no box
  POST /magic/reopen?box=ID -> show it again; {ok, open}
  GET  /magic?box=ID        -> {box, open, kind, title, rev, ts, shown}: what an
                               agent may read back. 404 when there is no box
  GET  /magic/body?box=ID   -> what the box holds, for the page, as JSON (with
                               nosniff), never as a page: text, html, src for
                               a picture, or url, shown, reason and preview
                               {title, description, site} for a website
  GET  /magic/img?box=ID    -> the box's picture, with nosniff and a sandbox
                               policy, as a panel picture is served
  GET  /magic/widget?box=ID -> a widget's record, as JSON with nosniff: {box,
                               widget, rev, wrev, thread, trev, state, srev}.
                               thread is the person's messages typed in it and
                               the agent's answers, oldest first, each {id, by
                               (you or agent), about, text, ts[, agent]};
                               state is the widget's own memory or null. Kept
                               in magic-boxes/ per card and widget name, across
                               the box's revisions, and gone with the card.
                               404 when the box is not a widget
  POST /magic/send?box=ID&rev=N[&op=OP] -> body = {"text", "about"}: the
                               person's message typed in a widget, about one
                               of the agent's own ids (or ""). Only from the
                               board's own pages and the signed-in phone, never
                               from an agent (403); the page passes it on only
                               after the person's own click or key in the box.
                               Not put on the card: it is kept in the widget's
                               record, queues the card for its agent under the
                               typing hold like a message, and reaches it as
                               widget_messages in /wait and /fresh. 8000
                               characters at most; one a second and 30 a minute
                               from one box (429); a page replaced since (rev)
                               is a 409; op as /send takes it, and its words
                               lose their curse words as /send's do. {ok, box, id}
  POST /magic/state?box=ID&rev=N -> body = {"state": {...}}: the widget's own
                               memory, at most 64 KiB, kept whole. From the
                               board's own pages and the phone only; wakes no
                               agent and writes no transcript row. {ok, srev}
  POST /magic/answer?box=ID&about=A[&agent=NAME] -> body = the agent's answer
                               (plain text, 8000 characters at most) about one
                               of its own ids (or ""), shown in the widget's
                               open page and kept in its record, never on the
                               card. Only from an agent: a board page and the
                               phone are refused. It answers the widget
                               messages about A in the claim the agent holds on
                               the card, and once that claim holds nothing
                               else it is let go with the card as it was.
                               {ok, box, id, answered, released}
  GET  /cm-markdown.js      -> the vendored CodeMirror 6 bundle beside index.html,
                               fetched the first time the file navigator opens a file
  GET  /card-markdown.js    -> the shared, finite card-prose renderer used by
                               the board, page view and small card
  GET  /card-tokens.css     -> the card's shared sheet: the colour and font
                               tokens, the card's constants, the card prose
                               rules and the sent box's arrival dress, loaded
                               by the board and folded into the phone page as
                               /m serves it
  GET  /card-logic.js       -> the card's shared logic: the card state rules,
                               the lanes, the sent box's rows and the helpers
                               the board and the phone page carry in common
  GET  /compose-format.js   -> the composer's typed formatting: the setting,
                               and the editor layer the card pages put over a
                               composer while it is on. The board's default
                               for a page with no stored choice, from
                               run.config.json's compose_format_default (off
                               when the key is missing), is written in front
                               of the file as it goes out
  GET  /dictation.js, /dictation-worklet.js -> speech to text in a card's
                               reply box: the holds, the microphone and the
                               words, armed only while the reading's speech
                               flag is on, and the audio thread's half that
                               gathers the microphone for it
  GET  /fonts/<name>.css, /fonts/<name>.woff2 -> the pages' web fonts (IBM Plex,
                               Newsreader, Inter), plain files under fonts/ that
                               the pages' own sheets name, so no page asks
                               another site for a typeface. The files are kept
                               by the browser for a day (FONT_MAX_AGE)
  GET  /home-widgets.js, /home-widgets.css -> the home page's token panel: its
                               heatmap and line chart, the pill that switches
                               them, and their sheet, fetched by the board the
                               first time its home page opens
  GET  /board-line.js, /board-line-worker.js -> the pages' side of the live
                               line (GET /events): what a page does with each
                               line it hears, and the shared worker that holds
                               the one line for every board window of a browser
  GET  /mac-phone-view.js   -> the Mac's retained phone-view host and draft handoff;
                               /m on the local board port allows only same-origin
                               framing, while the root and bridge remain unframeable
  GET  /magic-box.js        -> where a card's magic box stands beside the card, and
                               the sealed page an agent's html is shown in
  GET  /hover-labels.js     -> the glass labels the Mac pages show over a control
                               the pointer rests on, in place of the browser's
                               tooltips
  GET  /folder-picker.js, /folder-picker.css -> the board's own folder picker
                               and its sheet, what "Open a new folder" opens on
                               the board, the typed page and the phone page,
                               fetched the first time a folder is asked for
  GET  /graph.js, /graph.css, /graph-force.js -> the links between cards
                               drawn as a graph and a timeline on a sheet over
                               the Mac board, its rules and the vendored
                               d3-force that lays the graph out, fetched the
                               first time the links are opened; the sheet
                               reads GET /links/all
  GET  /manifest.json, /sw.js -> what makes the board page installable as a Mac
                               app: its web app manifest, whose name the
                               installed app's bundle and dock icon are taken
                               from, and its service worker, which keeps nothing
                               and is there so the install offer cannot turn on
                               which Chrome is installed. The worker is served
                               from the root so its scope can be the whole
                               board; /m keeps its own worker, whose scope is
                               the longer of the two. The icons are the
                               phone's, served as below
  GET  /m                   -> m.html after bridge sign-in, the phone page: the project tabs, one
                               card filling the screen, the card list in a
                               drawer off the left edge; before sign-in the bridge
                               serves m-gate.html with PWA installation steps.
                               m.html goes out with card-tokens.css's and
                               home-widgets.css's text in place of their links,
                               so the startup curtain's first frame needs no
                               second file
  GET  /auth/check          -> bridge session status and password setup status
  POST /auth/login          -> JSON {password}; sets a persistent HttpOnly cookie
  POST /auth/app-login      -> JSON {password}, from the native phone app (phone/)
                               only, so refused with any Origin, Cookie or
                               Sec-Fetch- header; the same check, limits and
                               answers as /auth/login, but {token}, the session
                               itself, in the body and no cookie. The app sends
                               it on every request as Authorization: Bearer
                               <token>, through the same gate and sessions
  POST /auth/logout         -> invalidates that session and clears its cookie
                               (a bearer's session, with no cookie to clear)
  GET  /app/hello           -> {version, api, title}: what the native phone app
                               checks first, the board's version, APP_API (the
                               shape of what the app reads) and the board title
  GET  /m-manifest.json, /m-sw.js, /m-icon-<size>.png, /m-splash-squid.png, /m-splash.js
                            -> what makes the phone page installable: its web
                               app manifest, its service worker (network
                               first, shows the push notifications), its
                               home screen icons, cut from the board's own mark,
                               the mark on its own with no background, which
                               the page paints this phone's home screen launch
                               image from, and the painter itself, which the
                               sign-in page runs too, since iOS keeps the
                               picture of the page an icon is added from.
                               The manifest's name and short_name are answered
                               from the saved board title, so the install
                               prompt offers the one name the board goes by
                               (the untitled default, the lowercase lane name,
                               is offered as the app's name, Facilitator);
                               every other field is served as the file has it,
                               and a blank title leaves the file's own name
  GET  /assets/ticket-<1|2|3>.webp -> supplied Omni Ticket artwork
  GET  /push/key            -> {"key": ...}: the VAPID public key, base64url,
                               that the phone subscribes with. The key pair
                               lives in vapid-key.pem beside state.json,
                               gitignored and made by openssl on first need
  POST /push/subscribe      -> body = the browser's push subscription as JSON
                               ({endpoint, keys, ...}); kept in state.json under
                               push_subs, one per endpoint. Each time a card
                               turns to the person's turn (a plain reply with no
                               live working flag, or a working flag dropped or
                               expired while a reply waited in deferred) one
                               push with that event's encrypted card id and
                               title goes to every subscription with an active
                               bridge session
                               only while Tailscale is connected and its HTTPS
                               Serve proxy targets this board. The push is
                               signed with a VAPID token openssl produces; the
                               phone's worker uses that event identity directly.
                               A subscription the push service reports gone
                               (404, 410) is dropped, and so is one whose
                               bridge session has ended.
                               Each subscribe, unsubscribe, drop and skipped
                               session writes one log line with a short hash of
                               the endpoint and the number now stored
  POST /push/unsubscribe    -> JSON {endpoint}; remove this phone's subscription
  GET  /navfiles?lane=L&kind=K&rel=D -> the navigator's listing. Always the two
                               folders lane L owns (its internal folder and its
                               wiki, both named after the lane's own directory),
                               each with the kind it answers to and whether it
                               exists, for the panel's two tabs. Plus the
                               immediate children of ONE directory: folder K
                               (internal by default), directory D under it (its
                               root for a blank D). Every child carries its name
                               and type (dir, file or other), a file its ext, size
                               and stamp. All names are shown, dotfiles and
                               dotfolders included; a fifo/socket/device is named
                               but marked unavailable, and a symlink pointing out
                               of the folder is named but never resolved for its
                               content. Bounded to one directory per request, so a
                               folder holding a large archive costs nothing until
                               opened. A missing or empty directory, and a lane the
                               panel is not mounted on, come back present-and-empty
  GET  /navfile?lane=L&root=R&rel=P -> one text file's whole text plus the stamp
                               the save guard wants back, and crlf saying which
                               line endings it arrived in. R has to be one of lane
                               L's own two folder names, so one lane asking for
                               another lane's folder is refused, and P is a path
                               under it. The joined path is resolved and has to
                               land inside that folder: a path that resolves
                               OUTSIDE it is refused (400), whether it got there by
                               .. segments, an absolute rel, or a symlink pointing
                               out; a .. that still resolves inside names that same
                               in-root location and is served. The target has to
                               be a regular file (404 for a missing name, a
                               directory or a special file), within the editor size
                               cap (413), and actual text: not a recognized binary
                               type by extension and not bytes that merely decode
                               as utf-8 (415)
  GET  /navimg?lane=L&root=R&rel=P -> one in-root image for the inline preview.
                               Same lane and path rules as /navfile. The target has
                               to be a regular file whose extension is an image
                               type (415 otherwise) under a conservative size cap
                               (413). Served with nosniff and a sandbox CSP like
                               /uploads, so even an SVG runs no script; the bytes
                               are loaded into an <img>, never injected into the
                               board
  POST /navsave?lane=L&root=R&rel=P&mtime=S -> body = the file's whole new text,
                               raw and unstripped. Same lane and path rules as
                               /navfile. The target has to already exist as a
                               regular file (the navigator creates nothing), what
                               is on disk now has to itself be text (415, so a
                               binary is never overwritten by a text body) and the
                               new body has to be text too. S is the stamp handed
                               out on read: if the file's stamp has moved since,
                               somebody else wrote it and the save is refused with
                               409 and the current stamp, never merged and never
                               clobbered. Written temp-file-then-rename like
                               state.json, keeping the file's permission bits, and
                               answers the new stamp
  POST /tabs                -> body = the project tab bar's whole record as
                               JSON, {"order": [lane ids], "closed": [lane
                               ids]}: which tabs the bar shows and in what
                               order. Kept here rather than in one browser, so
                               the board and the phone show the same tabs in
                               the same order and either can reorder them.
                               Every id has to be a known lane (400
                               otherwise, nothing stored) and a repeated id is
                               dropped. Answers the stored record
  POST /seen                -> body = {"<box id>": <replies read>, ...}: how
                               many of each card's replies the person has read,
                               so a card read on the phone counts as read on
                               the board too. Counts are whole numbers, never
                               below zero; an unknown box or a bad count is a
                               400 with nothing stored at all. Answers the
                               stored counts for the ids it was given
  GET  /board-settings.js   -> the desktop pages' settings store, the file
                               beside this one, with the board's settings
                               written in front of it as
                               globalThis.BOARD_SETTINGS = {rev, values}, so a
                               page has them before its first line runs. The
                               settings are what the reader arranges on the
                               desktop pages: each lane's box places, sizes,
                               hides and shows, the background colour, the
                               outline's width, formatting while typing,
                               whether the daily usage counts are shared
                               (usagecounts, "0" when off), whether the board
                               looks for updates (updatecheck, "0" when off),
                               whether the cards
                               waiting on the reader are listed newest first
                               (waitnewest, "1" when so), whether the project
                               tabs wear the new layout (newlayout, "1" when
                               so), whether the reader's curse words are saved
                               as [expletive] (expletives, "1" when so), the
                               model the operators' agents run on (agentmodel,
                               a value of agent_names.MODELS, none for
                               Default; see /agent-models), the auto-handoff
                               threshold (autohandoff, the digits of a whole
                               percent from 10 to 80, agent_names.handoff_percent,
                               none for the default), the home chart,
                               the typed page's tasks and the one-time layout
                               passes, under the key names and
                               text values the browsers kept them under. They
                               live in settings.json beside state.json, so
                               every address the board is opened at shows the
                               same board. When run.config.json names a
                               background_default, a #rrggbb colour, it is
                               written after them as
                               globalThis.BOARD_BGCOLOR_DEFAULT, the colour a
                               page uses until a bgcolor is saved. While the
                               profile is not complete (GET /profile) it ends
                               with globalThis.BOARD_ONBOARDING=true, which the
                               board reads to put the onboarding up, after
                               globalThis.BOARD_STARTUP_SOUND=true while the
                               first run's startup sound has not come yet
                               (POST /startup-sound)
  GET  /settings            -> {rev, values}: the same settings, for a page
                               whose /state says settingsRev has moved
  POST /settings[?seed=1]   -> body = {"<key>": "<value>" or null, ...}: sets
                               or removes those keys and keeps every other, so
                               two windows changing different boxes both keep
                               theirs, and the last write to one key wins. A
                               key outside the fixed patterns (SETTINGS_KEY), a
                               value over SETTINGS_VALUE_MAX characters or a
                               store past SETTINGS_KEYS_MAX keys is a 400 with
                               nothing stored, and an agent's call that names
                               agentmodel or autohandoff is a 403 with nothing
                               stored: only the board's own pages and the
                               signed-in phone choose the agent model and the
                               auto-handoff threshold. seed=1 is a browser's one-time
                               copy of what it already held: applied only
                               while the store is empty, and seeded says
                               whether it was. Answers {ok, rev, values}.
                               Never moves the board's revision, so a box
                               dragged on the desktop sends no phone a new board
  GET  /agent-models        -> {models: [{value, name}]}: the list Settings
                               shows for the agent model, Default first (value
                               ""), then agent_names.MODELS of the agents the
                               person said yes to at setup (both when setup
                               never asked) that their pinned versions know
                               (agent_names.offered). A change of agentmodel goes to the
                               operators with their next poll's answer (model),
                               at once, and so does one of autohandoff (handoff)
  GET  /agent-sign-ins      -> {agents: [{name, label, state, used}]}: where
                               the sign-in of every agent stands, Claude Code
                               first, for Settings, Agents: state is ok,
                               signed-out, api-key, other-way or unread, and
                               used says whether the board uses the agent (the
                               person said yes at setup, or was never asked).
                               Read by the operator's own sign-in command
                               (sign-in --states), on Facilitator's copy of the
                               agent or the person's own program; one read runs
                               at a time, and a request that comes while one
                               runs waits for it and gets its answer; nothing is
                               kept. A read that fails answers each agent
                               unread and logs one error line with the reason,
                               never the output. Answered on the Mac and to the
                               phone as /agent-models is
  GET  /expletives          -> {on, rules}: whether "Replace curse words" is on,
                               and the word list as the pages need it to work
                               out a send's saved words at the press
                               (expletives.page_rules: anywhere, alone, never,
                               endings, infixes, tag, linkTag), or rules null
                               when the list cannot be read. The board still
                               does the swap itself (_curse_free), and its
                               words are the ones kept
  GET  /spotify/session     -> the Spotify sign-in magic box 1 plays with,
                               {access, refresh, expires, scopes}, or {} when
                               none is kept: in settings.json, readable only by this account, so a
                               board that moved needs no new sign-in. Answered
                               only to a local page: on the board's own port,
                               never the phone's, with no Tailscale forwarding
                               header, a loopback Host and no cross-site fetch;
                               a 404 to anything else. It never travels in
                               /state, /settings or /board-settings.js
  POST /spotify/session[?seed=1] -> body = those four fields as text, replacing
                               the kept sign-in ({} drops it). Local only as
                               above, and a 403 unless Origin is the page's own
                               loopback address. seed=1 is a browser's one-time
                               copy, applied only while none is kept
  POST /usage/email         -> body = {"email": "<address>", "yes": true}: the
                               onboarding's way to say that this person said
                               yes to being emailed for feedback. Keeps the yes
                               and the address in usage-install.json beside
                               state.json and tells PostHog once that the
                               install's random id belongs to that email (only
                               the email, no name). Answers {ok, sent}: sent is
                               false when the usagecounts switch is off or
                               PostHog could not be reached, and it goes later.
                               A 400 for a yes that is not true or something
                               that is not an address, with nothing kept or
                               sent. Local only like /spotify/session (a 404
                               to anything else, a 403 unless Origin is the
                               page's own loopback address), body capped at
                               2048 bytes, and the address is never logged or
                               answered back. Nothing calls it yet: the
                               onboarding and the Profile section in Settings
                               reach the same link through POST /profile
  GET  /update              -> {epoch, version, state}: this run's epoch, the
                               version the board shows now, and the update
                               this server started: idle (none), running with
                               stage (downloading, setting-up, updating-app or
                               restarting, the last its output named), done, or
                               failed with message, the update's own one-line
                               reason, and command when that line ends in the
                               command to try again. Answered only to a page
                               on this Mac, like /spotify/session
  POST /update              -> start `facilitator update` as a process of its
                               own (see the update below). Answers {ok, epoch};
                               a 409 with epoch while one runs. Local only and
                               a 403 unless Origin is the page's own address
  POST /update/later        -> "Remind me later": the offer is left out of
                               /state until the next day's look. Answers {ok,
                               until}. Local only, as POST /update
  POST /setup/again         -> Try again, on the cover a failed download of a
                               copy the agents wait on leaves up: the next
                               answer to this Mac's operator's poll asks for
                               those downloads again (see the downloads the
                               agents wait on). {ok}; 409 while no download
                               failed. From the Mac's own page or the
                               signed-in phone, never an agent
  POST /feedback            -> body = {"message": "<words>"}: the feedback box in
                               Settings, Improvements, on the Mac board and the
                               phone. Sends one "feedback sent" message to
                               PostHog now (usage_counts.Sender.send_feedback):
                               the words, the install's id, the version, and
                               the profile's name and email as person
                               properties. It goes whether or not the
                               usagecounts switch is on. The name and the email
                               are read from the profile, not the page. Answers
                               {ok} on success; 400 for an empty message, one
                               past 5000 characters, or a profile without a name
                               or an email; 502 when PostHog could not take it
                               (nothing is kept to send later). Answered to a
                               page on this Mac that names its own origin (a 403
                               otherwise) and to a signed-in phone, body capped
                               at 40960 bytes; the log line holds the outcome
                               and a character count, never a word of it
  POST /report[?preview=1]  -> body = {"step", "reason", "error", "lines"}:
                               "Report to developer" where something failed
                               on the Mac board or the phone. Sends one
                               "something failed" event to PostHog now
                               (usage_counts.Sender.send_report), in the shape
                               failure-report.json defines, with the version
                               and the macOS version added; preview=1 sends
                               nothing and answers {report}, the properties
                               exactly as they would go. Answers {ok, report};
                               400 for a body that is not those texts (step
                               needed); 502 {error, report} when PostHog could
                               not take it (nothing is kept or tried another
                               way). Asked as POST /feedback is, body capped at
                               65536 bytes; the log line holds the outcome only
  GET  /speech              -> {provider, providers: [{value, title, key,
                               refused}]}: the speech to text providers
                               Settings lists (speech_to_text.PROVIDERS), the
                               one in use, and for each whether a key is kept
                               and whether the provider refused it during a
                               session. Never a key. The speech routes are
                               answered to a page on this Mac (naming its own
                               origin to write) and to the signed-in phone; an
                               agent's call is a 403 and the agent door lets
                               none through
  POST /speech/key          -> body = {"provider": "<name>", "key": "<key>"}:
                               the key checked with the provider by a call
                               that makes no audio and costs nothing, and kept
                               in settings.json (readable only by this account, under speech)
                               when the provider takes it: {ok}, or {ok, kind:
                               no-credit} for a key whose account has run
                               out. A 422 {kind: refused} or a 502 {kind:
                               unreachable or failed} keeps nothing. "key":
                               null removes the provider's key and ends its
                               sessions. Body capped at 4096 bytes; the key is
                               never answered back or logged. A key added for a
                               provider makes it the one in use, and each
                               provider's key is kept apart from the others'
  POST /speech/provider     -> body = {"provider": "<name>"}: the provider in
                               use, one with a key kept: {ok}. 409 {kind:
                               no-key} when none is kept for it, and 400 for
                               any other body or a provider that is not one.
                               The reading's speech field names it at once
  POST /speech/start?box=B  -> {session, resend: true}: listening starts for
                               card B, its connection to the provider made
                               in the background (a failure comes back on the
                               next answer). resend says this board holds late
                               pieces, waits for the pieces before an end and
                               answers an end sent again, so a page may send an
                               end at once and a piece again until it is
                               answered; a board without it (an older one) is
                               not sent that. 409 {kind: no-key} with no key
                               kept, 429 {kind: busy} with two sessions open
  POST /speech/audio?session=S&seq=N&got=G -> body = the next piece of audio,
                               16 kHz 16-bit mono PCM, at most 64 KiB, numbered
                               from 0: {events: [{kind: update or final, text,
                               n}], error: kind when the provider failed}. An
                               update is the phrase heard so far, replacing the
                               one before; a final is a finished phrase; n
                               numbers them in the order heard. got is optional:
                               the highest n the page has applied in unbroken
                               order, a number, at most 1,000,000. With it the
                               answer carries every event above it, so a word
                               comes again in each answer until the page says it
                               has it (the page ignores a number it has applied),
                               and an answer lost on the way loses none; without
                               it the answer carries only the events heard since
                               the post before. A piece is sent again until it is
                               answered: one already taken is ignored, a piece
                               ahead of one still on its way is held (30 s of
                               audio at most, past that the missing one is given
                               up on); a session open 5 min 10 s is ended; one
                               with no audio for 30 s is ended as the end ends
                               it (below) and its provider's last words are kept
                               30 s in memory; 410 {kind: ended} for a session
                               that is gone, and while the board keeps words for
                               the page, with them: for a page that says got
                               {events}, the events above its got; for one that
                               does not {words}, the whole phrase to put in
                               place of the faint words, when the board ended the
                               session for want of audio and its provider had
                               words not yet handed out (answered to the next
                               post on that session, piece or end, and to each
                               after it until the 30 s are up). The kinds:
                               refused, no-credit, unreachable, failed
  POST /speech/end?session=S&seq=N&got=G -> body = the last piece, or nothing:
                               the pieces before it are waited for, up to 8 s,
                               the provider is told no more audio comes and its
                               last words are waited for, up to 3 s: {events,
                               error, done: true}; for a session the board ended
                               for want of audio, the 410 above. For a page that
                               says got, the events of the answer are kept 30 s
                               in memory, and an end sent again (its answer was
                               lost) is answered 410 {kind: ended, events,
                               done: true} with the events above its got, after
                               the first end has finished if it still runs.
                               Nothing heard is written down: the log lines say
                               the provider, the card, how long, how many bytes
                               and how the session ended
  GET  /profile             -> {name, email, emailYes, work, timeZone,
                               picture, complete}: who uses this board, kept in
                               profile.json beside state.json, readable only by this account, and
                               sent nowhere unless the person said yes to
                               feedback mail (see POST). A missing or
                               unreadable file answers every field null
                               and complete false; complete
                               is true once a name is kept. picture is a
                               number from 19 to 30, drawn at random by the
                               first GET from a page on this Mac once a name
                               is kept (and again, once, for a kept 3 to 5 of
                               the earlier set) and then kept; null before
                               that, and for the phone until then. It is
                               never sent anywhere. Answered to the
                               Mac's pages and, through the bridge, to a
                               signed-in phone, which shows it in its Settings
  POST /profile             -> body = {"<field>": <value>, ...}, any of the
                               fields above but complete: sets those and keeps
                               the rest. name and work are text (name at
                               most 200 characters and never empty, work 2000;
                               null or blank clears work), email an address or
                               null, emailYes true or false, timeZone an IANA
                               name the page read off the Mac. An agent, which
                               the profile once held, is accepted and dropped,
                               so a page from before still saves. A yes needs
                               an email, and clearing the email takes the yes
                               with it. Every field is checked before anything
                               is kept, and a refusal is a 400 naming the field
                               and never its value. Once kept, with the yes on,
                               the email, name, work and time zone go to
                               usage_counts.Sender.link_person, which tells
                               PostHog, as properties of the install's person,
                               only what it has not been told: everything at the
                               yes, then only an answer that changes. Without
                               the yes nothing leaves, and a yes taken back is
                               forgotten there (unlink_email) with nothing
                               sent. Answers the stored profile with ok at
                               once: PostHog is told afterwards, on a thread
                               the usage sender starts for it, so a slow or
                               unreachable PostHog never holds the save up. Local
                               only like /usage/email, body capped at 8192
                               bytes, and no log line holds a value
  POST /timezone            -> body = {"timeZone": "<IANA name>"}: the zone the
                               Mac's board page or the phone's page is in, sent
                               as each opens and each time it comes back to the
                               front, kept as the profile's time zone when it
                               changed (the most recent report wins, from
                               either). Every reminder moves to it at once,
                               keeping its local time. Answers {ok, timeZone,
                               changed}; a
                               400 for a name the time zone list does not have.
                               Answered to a page on this Mac that names its
                               own origin and to the signed-in phone, never to
                               an agent; nothing is told to PostHog here, and
                               the log line holds no zone
  GET  /onboarding          -> onboarding.html, the onboarding the Mac board
                               lays over itself while the profile is not
                               complete, with the board's version written into
                               it. Local only, and the one page besides /m that
                               the board's own origin may frame
  POST /onboarding/sample   -> makes the onboarding's sample project,
                               ~/facilitator-sample, holding its internal folder
                               and its wiki with one short example in each, the
                               first time it is missing; one that exists, as a
                               folder or anything else, is never touched. Its
                               lane is made with it the first time, as POST
                               /project makes one, and marked sample, which no
                               list of projects shows and nothing opens.
                               Answers {ok, path, made, id}; a 409 when
                               something that is not a folder holds the name.
                               Local only
  POST /startup-sound       -> body = page or mac: the first run's startup
                               sound is starting, played by the page itself or,
                               for mac, by this Mac with afplay
                               (assets/startup-sound.wav). Plays and keeps its
                               note in data/startup-sound.json only while the
                               profile is not complete and no note is kept, so
                               it comes once on a board; otherwise {ok,
                               played: false}. Answers {ok, played, by}. Local
                               only, and a 403 unless Origin is the page's own
  GET  /assets/phone_app_on_stand.webp
                            -> the onboarding's picture of the phone app, the
                               first line of its 101: Phone App card. Local
                               only, like the page that shows it
  The five quick note routes below are OFF in this version
  (QUICK_NOTES_ON is False): each answers 404, the same as an unknown route,
  and /state carries no quicknotes. The notes already stored in state.json
  are left as they are. The entries say what the routes do with the switch on.
  GET  /quicknotes          -> {notes, rev}: every quick note, oldest first, each
                               {id, text, created, updated, card}. A quick note
                               is plain text the person jots down from the
                               board's corner; card is the id of the card it is
                               attached to, or null while it stands alone. With
                               the switch on, /state carries the same list
                               without the text, which is enough for a card to
                               show it has a note; the text itself travels only
                               on these routes
  POST /quicknote/new[?card=ID] -> body = the note's text, kept as typed and
                               never stripped. Makes a note, ids qn1, qn2...
                               never reused, attached to card ID when one is
                               named; an unknown card is a 400 with nothing
                               stored. Answers {ok, note, rev}
  POST /quicknote/save?id=N -> body = the note's whole new text, as typed.
                               Replaces the text and moves updated; the same
                               text again changes nothing and saves nothing.
                               Answers {ok, note, rev}; an unknown id is a 400
  POST /quicknote/attach?id=N[&card=ID] -> attaches note N to card ID, or, with
                               no card, detaches it so it stands alone again. An
                               unknown note or card is a 400 with nothing
                               stored. Answers {ok, note, rev}
  POST /quicknote/del?id=N  -> removes note N for good. Answers {ok, id, rev}.
                               No quick note route writes a note's text to the
                               log or the transcript: the log line names the
                               note, its card and its length. They are served on
                               the local port like every route here, and the
                               phone bridge hands a signed-in session through to
                               them exactly as it does to every other route
  POST /active?age=N       -> a page is in front and its last touch, key,
                               scroll or spoken word was N seconds ago (a whole
                               number, 0 to 120; anything else is a 400 with
                               nothing kept). No body is read. The board takes
                               the device from the door the request came
                               through (phone through the phone's door, else
                               mac) and the minute from its own clock, and keeps
                               the minute for the daily usage counts in
                               usage-active.json (usage_counts.py ActiveMinutes),
                               at every log level and with the counts switch
                               off. Only the board's own pages on this Mac and
                               the signed-in phone may ask: an agent, the agent
                               door or the operator is a 403. Answers {ok}.
                               Each message the reader sends from a page
                               (/send without by, /magic/send) also marks its
                               minute, with age 0.
  POST /clientlog          -> body = {"page": "board"|"phone"|"page",
                               "client": "chrome"|"electron"|"tauri"|"safari"|
                               "phone"|"other", "window": 16 hex characters,
                               "reports": [...]}: what a page noticed and has no
                               other way to say. Client and window name the kind
                               of window and the page load that sent it, and are
                               kept on every line. One report per thrown error,
                               rejected promise, failed request, failed render
                               or timer that ran late, each carrying its kind,
                               its message, where it happened, the card that was
                               open and how many times it repeated. Never any
                               card text. The pages batch these and send them on
                               page hide through sendBeacon. Written to
                               client-DATE.jsonl beside the server's own log, at
                               most 10 writes per key per minute with the excess
                               dropped and counted, at most 20 reports per batch
                               and 500 characters per string field. A batch this
                               board cannot read is a 400 with nothing stored, a
                               body over 16 KB a 413. Phone incident histories
                               use a strict versioned schema: v1/v2 keep up to
                               40 events over 60 seconds; v3/v4 keep up to 128
                               over a 120-second lead-up and 20-second recovery.
                               V4 adds bounded Enter decisions and viewport
                               geometry without draft text. V5 adds response
                               scroll position, heights and finger direction
                               (never coordinates) and the no-scroll reason.
                               V6 adds the packed keyboard scroll timing. V7
                               adds the phone's live line (GET /events): when
                               it opened, each line the board wrote on it (its
                               revision, the time since the one before and
                               whether it moved) and when it was lost and why,
                               and only these reach back 15 minutes. V8 adds
                               the steps of each key press in a card's name
                               (its kind, the modifier keys held, never the
                               key, and the time each step took), the last
                               sixteen.
                               All versions share four writes per minute across
                               incident reasons. A linereport (schema 7 only)
                               sums the same line up for one stretch on screen:
                               lines, beats (the 15 second repeats), gapMax,
                               each gap over 20 s and each open and loss with
                               why, sent in developer mode every 5 minutes on
                               screen and once when the app is put away.
                               An inputtrail (phone only, developer mode)
                               says where the keys went: each key's kind and
                               never the key, the modifier keys held and the
                               place that held the keys, focus moving, the
                               app's own focus, the keyboard's height for 3 s
                               after each close and the bottom row hiding and
                               showing with why, at most 128 entries each at
                               ms after its start, sent at most once a minute
                               on screen and once when the app is put away.
                               An appreturn (phone only, developer mode) is
                               one return to the app: when the page was shown
                               and how long it was away, the window's focus
                               event, document.hasFocus() at the show and 1 s
                               later, what held the focus at the hide and at
                               the show (tag, id and classes, never text), the
                               first touch and its tag and id, the first key
                               press (never the key), each at ms after the
                               show, and the userAgent on a page load's first
                               record.
                               Six more kinds come from the phone alone, each
                               with fixed fields and nothing else: pushreceived
                               (its worker's record of one push, shown or
                               skipped and why), notifycheck (permission and
                               whether a subscription exists, at open and on
                               return), notifylost (permission granted, no
                               subscription), and three that follow one tap on
                               a notification by one tap id: notifytap (what
                               the worker did with the tap), notifyarrive (the
                               card reaching the page and what stood over it)
                               and notifyresult (whether the card was shown
                               once drawn). A field outside the list or a
                               value outside its words is a 400. A notifycheck
                               from a phone adds nothing to the daily counts.
                               Confirmation follows a successful log write/flush
  GET  /thread?box=ID&n=N   -> last N user/agent/note messages of a box from the
                               transcript (read by the page view's reply
                               history and the dormant chat in magic box 3); a
                               user message an agent sent for the reader
                               carries by and agent
  GET  /history?box=ID      -> {"replies": [...]}: one card's older final
                               replies, oldest first, without the one the card
                               is showing and without its progress notes, at
                               most HISTORY_MAX of them. What the reply-history
                               arrows walk, and the same rule that decides the
                               olderReplies count sent with the card, so the
                               marks a page draws before it asks and the list
                               it gets when it does agree. The filter runs
                               before the cap, so a long run of notes since the
                               last answer cannot push the answers out of the
                               window, and the live page is left out by the
                               card's own record rather than by matching text
  GET  /search?q=WORDS[&lane=L][&section=S][&from=A][&to=B][&date=D][&sort=O]
              [&mode=M][&prefix=1][&limit=N][&offset=K]
                            -> the cards that match, best first, from the
                               search index card_search.py keeps: {mode, q,
                               results, total, limit, offset, index, ms}, with
                               words (all or any) when the words were searched
                               and fallback when the mode asked for could not
                               be had, saying why. Each result is {card, title,
                               lane, section, created, changed, score, mode,
                               ranks: {keyword, semantic}, similarity, match:
                               {kind, message, ts, snippet, marks}}: marks are
                               the [start, end] of each matched word in the
                               snippet, which is plain text. q searches every
                               card's title and every user, agent, note and
                               progress message; with no words the answer
                               lists the cards the filters allow, newest
                               first. lane and section (doing, docked,
                               deferred, done, bin) may repeat or be comma
                               separated; the Bin is searched only when named.
                               from and to are a day (YYYY-MM-DD, in this Mac's
                               time zone, to taking the whole day), an ISO
                               8601 time or seconds, on when cards were made
                               (date=created, the default), last changed
                               (changed) or on the messages' own times
                               (message). sort is relevance (with words),
                               created or changed. mode is auto (hybrid when
                               the model is ready, keyword when not), keyword,
                               semantic or hybrid; prefix=1 lets the last word
                               match the start of longer ones. limit is 1 to
                               100 (20), offset up to 200. Times are seconds.
                               A bad request is a 400 that never repeats what
                               it asked, and a board without card_search.py,
                               or whose index could not start, answers 503
  GET  /search/status       -> {ready, building, keyword: fts5|like, cards,
                               binned, messages, chunks, file, semantic: {state:
                               off|loading|ready|unavailable, reason, backend,
                               model, dims, embedded, waiting}}: whether the
                               index is built and current, what it holds, and
                               where the search by meaning stands and why
  GET  /titles?q=WORDS      -> {cards: [{id, title, owner, section}]}: up to 10
                               cards on the board whose titles best match the
                               words, best first (see "checked titles"); every
                               lane's, or through a server's door its lane's
                               alone. No words, or more than 12 words or 200
                               characters, is a 400. Only an agent asks this
  GET  /log?lines=N         -> tail of the day's server log file, the dated one
                               in data/logs/;
                               $FACILITATOR_LOG names another file instead
  GET  /machines            -> the machines the folder picker may list, each
                               {id, name, kind, online, top, home, sep, places}:
                               this one first, id "this", named by its
                               system ("This Mac", "This PC", "This computer").
                               top is the highest folder it lists (home), sep
                               the system's path separator, places its home and
                               the Desktop, Documents and Downloads it has
                               (the XDG names where Linux keeps them), found
                               without reading inside them. Then each of the
                               person's servers (operator_link.py), kind "server",
                               its top and home the account's home there with
                               its links followed, and online while its link
                               is connected. /dirs and /mkdir with a server's
                               id for M ask that server's link, which connected
                               out to the board, to read and make its folders
                               there, by the same rules, limits and words as
                               this Mac's; a server that is not connected is
                               refused in plain words
  GET  /dirs?path=P[&from=F][&machine=M] -> one folder's subfolders for the
                               folder picker (folder-picker.js). Empty P is
                               home, ~ is home, and a relative P is taken from
                               the folder F; another account's ~name is never
                               looked up. Answers {machine, path, name,
                               short (home written as ~), top, parent (null at
                               home), trail (the folders from home down, each
                               {name, path}), dirs (each {name, path, modified,
                               items, itemsCut}), more (rows past the 2000
                               listed), cut (the folder was read only so far:
                               past 50000 names or 2 seconds), unreadable}.
                               Hidden folders (a leading dot, or the system's
                               own hidden mark) and links that lead out of home
                               or into a hidden folder are left out. items counts
                               the names inside a folder that do not start with
                               a dot, up to 9999 (itemsCut past that), within
                               0.4 seconds for one listing, not for a folder on
                               another disk, and on macOS not for
                               Desktop, Documents and Downloads until the board
                               has listed that one itself, so opening the picker
                               does not make macOS ask about all three. A P
                               outside home, through a hidden folder, missing,
                               a file or past 4096 bytes is refused (400) in
                               plain words; a folder the board may not read
                               answers unreadable: true. At most 8 listings and
                               new folders are under way at once; past that,
                               after 2 seconds, the board answers 503
  GET  /trust?path=P[&machine=M] -> whether the board trusts agents it starts
                               to work in folder P (see "folder trust"), which
                               the folder picker asks before a chosen folder
                               becomes a project, and asks the person Claude
                               Code's own question when it does not: {path,
                               trusted}. A folder of this Mac is trusted when
                               the board's record or Claude Code's own record
                               (read only) says so; a folder on server M when
                               the board's record does. P is read as /project
                               reads its body, and refused (400) the same way
  POST /trust[?machine=M]   -> body = a folder, as /project's: the person said
                               yes to that question, so the board records the
                               folder as trusted (data/state.json,
                               trusted_folders). {ok, path}. Only the board's
                               own pages ask this; an agent is refused (403)
  GET  /tokens/daily?days=N -> the tokens the local coding agents spent per
                               day, what the home page's charts draw: the last
                               N days (1 to 3660, 365 when absent) ending today,
                               oldest first, every day present, each {date,
                               total, input, cache_write, cache_read, output,
                               claude, codex}, then the range's total, its
                               kinds, each tool's share, and whether each
                               tool's log folder was found, and "installed",
                               the day the board first wrote to its
                               transcript (null before that), or
                               run.config.json's installed_on when that is a
                               YYYY-MM-DD calendar day not after today. The counts come
                               from the logs Claude Code and Codex already write under
                               the home folder by tokens.py beside this file,
                               which says what counts; run.config.json's
                               token_logs names other folders. Only counts
                               come back, and missing logs are zeros
  GET  /limits              -> how much of its plan each coding agent has used,
                               what the home page's limits box draws: {"claude":
                               {...}, "codex": {...}} holding only the tools with
                               a window to show, each window ("five_hour",
                               "weekly", and Claude's "fable") only when there
                               is one, {used, resets}: a whole percent from 0
                               to 100, 0 once the reset time has passed, and
                               the reset as epoch seconds or null, plus "fetched"
                               (epoch seconds when the Codex reading was taken,
                               a session log's own time for one from the logs,
                               or null), "now" (this server's clock) and
                               "refreshing" (a renewal is running). It answers
                               at once from the last reading; one five minutes
                               old is renewed in the background. limits.py
                               beside this file says where each number comes from
  POST /ws/goal?owner&ws    -> body = the workspace's goal text
  POST /ws/task?owner&ws[&id][&status][&del=1] -> body = task text; no id creates,
                               status one of pending|ongoing|done, del removes
  POST /ws/current?owner&ws&id -> set the workspace's current task
  POST /pages/new?owner=O   -> add a blank view page to O's page list and answer
                               {ok, id, pages}. A view page is one of the
                               environments a project can be looked at in: the
                               board page every project starts with, and blank
                               pages added since. It holds no cards and no
                               conversations of its own, so adding or removing
                               one moves no card, no workspace and no task. At
                               most PAGE_LIMIT per project; past that a 400
  POST /pages/del?owner=O&id=P -> remove one view page and answer {ok, pages}.
                               The project's cards, its conversations and its
                               internal workspaces are untouched; any page may
                               go, the board page included, and a project whose
                               pages have all been removed keeps an empty list
                               rather than being given a new one
  POST /assign?box=ID&task=T -> file a chat under a task (empty task unfiles)
  POST /dismiss?box=ID      -> drop the box's queued messages unanswered, and
                               the reminders that went off on it (they stay in
                               the transcript)
  POST /progress            -> removed (2026-10-19), as /note was: always a 400
                               saying progress updates were removed and to send
                               progress as a normal /reply under /working.
                               Nothing on the card, its claim, its messages or
                               the steal timer changes. Progress notes saved
                               before then keep loading and showing
  The person's servers (operator_link.py; a board without that file has none).
  The board never logs in to a server: each one connects out to the agent
  door, a listener on this Mac's tailnet addresses alone (DOOR_PORT), open
  while a server is paired or a pairing code waits:
  POST /project?name=N&machine=S -> body = a folder on server S: the board asks
                               the server's link for the folder's real path,
                               that it is a folder in that account's home and
                               not hidden, and its git repository, then makes
                               the lane as above with {server, git} stored
                               beside {id, name, dir}. 400 in plain words for
                               a folder that is not one, an unknown server or
                               one that is not connected. A server lane's
                               folder is never read on this Mac: no internal
                               folder, navigator or worktree list for it
  GET  /remote/servers      -> {servers: [{id, name, up, faded, heard,
                               paired}], door: {port, open}}: each server and
                               whether its link is connected, and whether the
                               door is listening, for `facilitator remote
                               list`. Local only
  POST /operator/poll       -> this Mac's operator's poll, the same poll as
                               /remote/link, on the board's own port, with no
                               key: it proves it holds data/operator/operator.key
                               over the last challenge the board handed it, and
                               the answer is sealed with that key:
                               {answers, version, setup} in, {asks, wanted,
                               model, handoff, setup, challenge} out, wanted
                               being the lanes whose agent the operator starts
                               by itself (see agents started by themselves):
                               [{lane, folder, project, since}], model the
                               agent model setting (agentmodel, "" for
                               Default), handoff the auto-handoff threshold, a
                               whole percent (autohandoff,
                               agent_names.handoff_percent), and setup, in: how
                               the copies the operator downloads ahead for its
                               agents stand (from operator_link.SETUP_VERSION
                               on), and out: "again", once, after the person
                               asked for a failed download to be tried again
                               (see the downloads the agents wait on).
                               401 with a new challenge to a poll that does not
                               prove itself (the agent key alone included); 403
                               to the phone or the agent door.
                               /machines marks this Mac's operator connected
                               while a poll is held (operator: {connected,
                               version})
  POST /remote/pair/new?name=N -> {code, minutes, port, addresses, setup}: a
                               pairing code for `facilitator remote pair
                               --name N`, good once for 10 minutes, for the
                               server named N, with where the door listens and
                               setup, the SHA-256 of the setup program the door
                               hands out, for the line to check it by. 400 with
                               no name, 503 when the setup program cannot be
                               read. Local only; the code is kept as its hash
                               and never written to the log
  POST /remote/forget?server=S -> the server off this board, its lanes' keys
                               with it, its operator key kept in
                               data/remote/forgotten.json to seal the answer
                               that tells its operator so. {ok}. Local only
  The folder picker lists each server beside this Mac (see /machines, /dirs
  and /mkdir). /state carries remote: {servers: {id: {name, up, faded[,
  outdated]}}}, and the phone's live section the same on every reading:
  faded once a server has gone unheard FADE_AFTER (30) seconds, which is when
  the pages fade that server's projects, and outdated (only when true) while
  the server's operator, by its last poll, starts no agents, which is when
  the pages say to pair it again. A
  request through the door is decided by RemoteGate before anything here
  sees it: GET /remote/setup is the setup program, with the SHA-256 of a
  pairing's files written in (operator_link.setup_program), POST
  /remote/pair trades a code for the server's key and its operator's key:
  the setup program proves the code over a challenge it is first answered
  with (401) and never sends it, and the keys come sealed with the code
  (operator_link, pairing: the code proven, the answer sealed); a pairing
  that sends the code as a bearer is refused (403) and the code spent,
  POST /remote/link is the link's poll: the server's operator proves it with
  its operator key, sending no key, and is answered {asks, challenge}, sealed,
  with wanted and model too once its version starts agents
  (operator_link.AGENTS_VERSION and later), wanted being that server's lanes
  whose agent it starts by itself, as /operator/poll's, and model the Mac's
  agent model setting; a link of before the proofs sends the server's
  key and is answered {asks}. POST /remote/join proven by the server's
  operator gives it its lane's key, marked its own, and the first word of the
  profile's name (none for no name), in a sealed answer; a join with the
  server's key is refused (403), since only the operator works a lane. GET
  /remote/cards answers that lane's cards as the operator reads them, and the
  agent routes answer for that lane alone
  GET  /fresh?owner=O[&held=1] -> while O's agent holds a card: any messages that
                               landed on that card after the claim, handed over
                               and folded into the claim, so the one reply
                               covers them and nothing is delivered twice.
                               Answers {box, messages, message_via, message_by,
                               message_agent, filed}, with filed as /wait has
                               it, only while the board holds a section the
                               person put the card in, and
                               message_via in the same shape /wait uses: one
                               entry per handed-over message in the same order,
                               "mini" for a small card message, "voice" for a
                               spoken one, "dictation" or "mini-dictation" for
                               one sent with dictated words in it, and null for
                               a big card one, and
                               message_by and message_agent as /wait has them.
                               A reminder that went off is never handed over
                               here: it waits for the next /wait. held=1 adds
                               reminder_messages, as /wait has it, holding the
                               reminders the claim handed over already, which
                               the operator gives an agent again after a
                               restart cut its turn off, and ack, the receipt
                               the claim was handed over with, which the
                               operator names on its listen calls (keep=) once
                               it hands the card to its agent again. A mini
                               message handed over here
                               becomes the newest message the claim covers, so
                               it is the one that decides /reply's 100 word cap,
                               and the agent has to be able to see it. Nothing
                               new is handed over until 3.5 seconds after the
                               reader's last change in the card's typing box or
                               last message on it, so the held card comes back
                               with an empty list until then, and a reply before
                               then leaves those messages queued for /wait. A
                               card sent a voice message is never held, so its
                               new messages come at once;
                               {"messages": [], "message_via": [], "message_by":
                               [], "message_agent": []} when nothing new or no
                               card held. widget_messages, as /wait has it,
                               when anything was typed in the card's widget
                               since, on the same hold. Agents only, as /wait:
                               a page asking it is a 403
  GET  /wait?owner=O&timeout=S[&agent=NAME][&keep=ACK] -> agent long-poll; claims the oldest
                               queued box owned by O (facilitator or a project
                               lane; defaults to facilitator) + its pending
                               messages. agent= states the caller's name; the card
                               rows' little tag shows the lane's live name or
                               offline, never a stored guess. keep= names a
                               claim by the receipt (ack) it was handed over
                               with, and says the listener keeps listening
                               through that claim's turn (the operator does):
                               the claim is then never taken back while a /wait
                               naming it is open on the lane or ended within
                               LISTENER_TOUCH seconds. Only a listener that was
                               handed the claim knows its receipt, so a later
                               listener on the lane keeps no claim it never
                               received. A claim no /wait names is taken back
                               after 15 minutes with no reply. A claim answers
                               {box, title, messages, message_via, message_by,
                               message_agent, queued_after, ack, filed}:
                               filed (only when it holds) names the section the
                               person put the card in after writing to it, done,
                               docked or deferred, which the card goes back to
                               when the answer is posted unless the agent keeps
                               it in Doing; messages stays
                               a list of plain strings and
                               message_via runs beside it, one entry per message
                               in the same order, "mini" for a small card message,
                               "voice" for a spoken one (its reply is read aloud),
                               "dictation" for one the big card or the phone sent
                               with words speech to text put in the box still in
                               it, "mini-dictation" for the same from the small
                               card, and null for a big card one. message_by and
                               message_agent run beside it the same way: "agent"
                               and the sending agent's name (null when it gave
                               none) for a message an agent sent for the reader
                               (/send by=agent), null for the reader's own.
                               A card with reminders that went off adds
                               reminder_messages, each {from: "reminder", text
                               (its words as set), line (which reminder, when it
                               was due and when it comes next), ts, and its
                               details: id, due, late, skipped, missed, every and
                               words or once, until, left, next, last, zone, by,
                               made, snoozed (from, made and by, or null), and
                               for a follow-up followUp, after, markedBy and
                               latest}, never in messages and never on the card;
                               the reply that answers the claim answers them,
                               and brings a card in Done, Docked or Deferred
                               back to Doing. A
                               card whose widget has messages waiting adds
                               widget_messages, each {from: "widget", widget,
                               about, text, ts}, which are never in messages
                               (messages may be empty). Also returns
                               {"idle":true} on timeout. Only the operator
                               listens: a /wait without its mark is a 403
                               (OPERATOR_ONLY, see the operator listens).
                               A card is not handed out until 3.5 seconds after
                               the reader's last change in its typing box or
                               last message on it, except a card sent a voice
                               message (via=voice), which goes out at once.
                               Delivery is confirmed, always: ack carries a short
                               token and the claim counts as provisional until
                               POST /ack names it. There is no unconfirmed mode.
                               An ack=1 in the query is accepted and ignored, so
                               a loop that learned the flag still works.
                               Agents only (_agent_request): no page of the
                               board asks it, so a page that does, such as a
                               board link opened in a tab, is a 403 before a
                               card is claimed
  POST /ack?owner=O&token=T -> confirms the provisional claim that token was
                               minted for and answers {"ok": true}; acking an
                               already confirmed claim again says the same, so a
                               resent ack is safe. An unknown or stale token is a
                               409 with a short reason. A provisional claim
                               nobody confirms within 90 seconds is released: the
                               box goes back to the FRONT of its lane's queue and
                               the card falls back to the queued grey, exactly
                               like an unpicked card, never yellow. That clock is
                               swept wherever the 15 minute steal-back is swept,
                               on every reading and every second by the board
                               clock, so it runs with no /wait open and no page
                               reading the board.
                               A loop that claims and never acks gets the same
                               card handed back every 90 seconds
  GET  /events              -> the pages' live line, Server-Sent Events, one way:
                               retry: 3000, then data: {"rev": R, "quiet": Q}
                               when it opens, whenever the revision on disk or
                               the board clock's mark Q of what moves with no
                               save changes, and every 15 seconds regardless.
                               A page that holds another R or Q reads the board.
                               Ends after 10 minutes, on the stop, and through
                               the phone's door when the sign-in is gone (checked
                               every beat). 16 lines at once, then 503. Pages
                               only in use; the agent door does not let it through
  GET  /unread?owner=O      -> {"queued": N, "claimed": M} for that lane: messages
                               still waiting to be handed over, and messages in
                               the claim that lane's agent holds right now. Read
                               only, it claims nothing and releases nothing; for
                               a Stop hook checking whether anything is waiting
                               before the agent goes idle, and for humans
  POST /reply?box=ID[&ctx=S][&short=S][&claim=ACK][&doing=1] -> body = the agent's full final reply
                               text (plain text). doing=1 keeps the card in
                               Doing with this reply: the section the person
                               put it in, held for the moment the claim ends
                               (filed, in /wait and /fresh), is let go, and a
                               card still in Done, Docked or Deferred comes
                               back to Doing. Only the literal 1 counts; any
                               other value is refused (400, nothing stored).
                               The answer says doing true. short is an OPTIONAL,
                               separately stored small-card version. When it
                               is absent, the full text is used in both places.
                               claim is an OPTIONAL receipt (ack) of the claim
                               the reply answers: the reply is then refused
                               (409, held false, nothing stored) unless the
                               lane holds the card under that same claim, so a
                               reply sent again after its answer was lost
                               never lands twice or on a newer claim.
                               Authored punctuation, including a line containing
                               only ---, always remains part of the reply.
                               ctx is an OPTIONAL urlencoded summary
                               strip, 50 words max, stored as the box's
                               context when passed. The summary box was taken
                               off the card 20260821 and nothing displays it;
                               an overlong strip is still refused (400), never
                               silently truncated.
                               When the newest message the claim covers came
                               from the small card (via=mini or
                               mini-dictation), its displayed
                               variant over 100 whitespace separated words is
                               refused (400, nothing stored). With no short
                               value that means the full body. A big card
                               message has no cap.
                               A normal reply hands the ball to you only when
                               no working flag is live on the box. While one
                               is, nothing awaits you yet: the card goes to
                               the deferred state and the turn is handed over
                               when that flag drops or expires, so a mid-work
                               reply cannot turn a green card yellow.
                               The removed quiet query is rejected so a stale
                               agent contract cannot turn progress into an
                               accidental final handover.
                               Progress goes out the same way: a normal reply
                               sent while /working is on, which always answers
                               the messages it was handed. This is the only
                               message an agent sends on a card; /note and
                               /progress were removed.
  POST /release?box=ID[&claim=ACK] -> the lane's claim on the card is let go
                               with nothing posted, for an agent the operator
                               runs whose turn ended with no reply to post.
                               What the claim handed over leaves the card
                               unanswered, so the card is not handed out again
                               for it; words that came after the claim stay
                               queued and the card goes back in its lane's
                               queue. The card lands as a dismissed card does:
                               no reply, no turn passed to you, no push. claim
                               is the claim's receipt, as on /reply. 409 (held
                               false) when the lane holds no claim on the card,
                               or not that one. Agents only; the agent door
                               does not let it through. {"ok": true}
  POST /agent-typing?box=ID&claim=ACK -> the lane's agent is writing words
                               on the card it holds: the operator says so
                               while the words of the agent's message come
                               in, at most once a second, and the readings
                               name the card (agentTyping) until
                               AGENT_TYPING_HOLD passes with no word more,
                               which the pages draw as a turning symbol and
                               a word under the person's last message. claim
                               is the claim's receipt, as on /release.
                               Nothing is saved. 409
                               (held false) when the lane holds no claim on the
                               card, or not that one. Agents only. {"ok": true}
  POST /crash?box=ID        -> body = {"restartable", "why", "agent", "error",
                               "lines"}: the lane's operator confirmed its
                               agent's program stopped on its own while it
                               worked on the card (it exited, or its pipe
                               closed). The readings carry the notice
                               (crashes) for CRASH_SHOWN, which the Mac board
                               and the phone show as a pop-up with OK and
                               "Report to developer": Facilitator is
                               restarting the agent, or why it could not be
                               restarted and the one step that fixes it
                               (CRASH_WHY). Kept in memory, nothing saved.
                               Agents only. {"ok": true, "id": N}
  POST /crash/seen?id=N     -> OK on a crash's pop-up, on the Mac board or the
                               phone: no page shows it again. Asked as POST
                               /feedback is. {"ok": true}
  POST /note                -> removed (2026-10-19): always a 400 saying
                               notes were removed and to send progress as a
                               normal /reply under /working. Nothing on the
                               card, its claim or its messages changes. Notes
                               saved before then keep loading and showing in
                               each card's history, and a card saved in the
                               note state leaves it as it always did.

Lane routing (2026-08-05): every box carries an `owner` tag, facilitator (tool
discussion, this repo's agent) or a project lane (the project under discussion,
its own agent). Each lane has its own busy/claim slot and listener-presence
tracking, so the lanes drain the same board without blocking each other. The
board also notes when each lane's agent last asked it anything, which is what
keeps that lane's working cards green.

State persists to state.json next to this file; every send/reply also appends
to transcript.jsonl so the discussion survives anything. search-index.sqlite
beside them is built from those two by a thread of its own (card_search.py)
and may be deleted at any time: the board builds it again. board.sqlite beside
them is the board's own database (board_db.py), which keeps the reminder
history for good. The desktop pages'
settings and the Spotify sign-in persist to settings.json beside it. A first-ever start
(no state.json) seeds the board title and boxes from seed.json if present;
the shipped seed.example.json holds a title and no boxes, so a new install
opens with no project. Real discussion content never ships in this code.

Once a day, unless the usagecounts setting is "0", a thread of the server's own
sends one message of counts about the day before to PostHog, the day's token
numbers from tokens.py among them, and once per install one token_baseline
message about the weeks before the board's first day (usage_counts.py lists
every field). The thread is no route and
answers nothing; usage-counts.json beside state.json holds the last day it dealt
with, and usage-install.json beside it holds the install's random id, which
every message carries, and the email and the profile's answers when the person
said yes to feedback mail (POST /profile); usage-active.json beside it holds the
minutes the person was active by device (usage_counts.py ActiveMinutes), and
usage-baseline.json says the baseline has gone. With the switch off nothing
is sent at all, except a message the person writes in the feedback box and
sends (POST /feedback) and a failure report the person sends with "Report to
developer" (POST /report), each their own choice and the only ones with words
in them; a report is shown whole before it goes.

At start and once a day, unless the updatecheck setting is "0", another thread
reads the version label in index.html on GitHub's main, with no token and
nothing sent but the request, on a checkout that `facilitator update` would
bring up to main and on no other; update-check.json beside state.json keeps
what it found. A newer version comes to the Mac board in /state, which asks
the person, and a yes runs the update as a process of its own (the update,
below).

A Mac board whose profile.json is missing or has no name has not been through
the onboarding: /board-settings.js says so in front of the store
(globalThis.BOARD_ONBOARDING), and the board lays /onboarding over itself
before it can be used. The profile stays on this Mac unless the person says
yes to feedback mail: then its email, name, work answer and time zone go to
PostHog once, as that person's properties, and again only when one of them
changes, never on a daily message. The one exception is the first word of the
name, which an agent on one of the person's servers is given when it joins.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import datetime
import difflib
import fcntl
import functools
import gzip
import hashlib
import http.client
import ipaddress
import itertools
import json
import logging
import logging.handlers
import os
import re
import random
import secrets
import shutil
import signal
import socket
import ssl
import stat
import struct
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import unicodedata
import urllib.error
import urllib.request
import zoneinfo
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, urljoin, urlparse, quote

# the person's servers and their links. A copy of the board without the file,
# as the tests' fixtures make, has no links, no socket for them and no gate
try:
    import operator_link
except ImportError:
    operator_link = None
# the board's own database (board_db.py), which keeps the reminder history. A
# copy of the board without the file, as the tests' fixtures make, keeps none
try:
    import board_db
except ImportError:
    board_db = None
# speech to text in the reply box (speech_to_text.py, and ws_client.py under
# it). A copy of the board without the files has none, and its routes answer
# not found; one without wsproto installed starts with it off (see speech to
# text, below)
try:
    import speech_to_text
except ImportError:
    speech_to_text = None
# Facilitator Uno's shared names (uno.py): a Uno board never looks for an update. A
# copy of the board without the file, as the tests' fixtures make, is no Uno board
try:
    import uno
except ImportError:
    uno = None

HERE = Path(__file__).resolve().parent
# the checkout, the folder that was cloned: app/, which holds this file and the
# pages, sits in it beside data/, which holds everything the board writes
CLONE = HERE.parent
DATA = CLONE / "data"

if __name__ == "__main__":
    # A board whose files are part way through moving into data/, or have not
    # moved there yet, stays down and says why, before anything below opens a
    # file in data/: the logger opens the day's file as this module loads.
    import data_folder
    _held = data_folder.unfinished(CLONE) or data_folder.moved_to_app(CLONE)
    if _held:
        sys.exit(" ".join(_held))
    # private to this account, like the files in it; made here, before the
    # logger below would make it with the ordinary folder mode
    DATA.mkdir(mode=0o700, exist_ok=True)

# ---- the log ----------------------------------------------------------------
# One event per line, as JSON, in a dated file, and that file is the only place
# the server's output lands. A terminal gets the same event in a short human
# form as well, but only when there is a terminal on the other end of standard
# output: a server started by hand should say what it is doing, and a server
# started by the CLI has nobody reading and would only be writing everything
# twice. Three levels and no more: INFO is what happened and is on by default,
# DEBUG is the noise switched on while hunting, ERROR is something that failed
# and was not meant to.
#
# Five things never appear in any line: message text, keys, whole push
# endpoints, file paths and addresses. The rule is kept HERE, where the line is
# written, by not passing those things in. A filter over a formatted line can be
# fooled; not passing the text cannot.
LOG_LEVELS = {"info": logging.INFO, "debug": logging.DEBUG, "error": logging.ERROR}
LOG_MAX_BYTES = 5 * 1024 * 1024   # one file's cap
LOG_KEEP = 30                     # files of one kind kept; older ones are deleted
# The folder is worked out from this file's own place, as DATA is, so no
# machine's home directory gets into tracked source and every test's copy of
# this file writes into its own sandbox. The variable points one run somewhere
# else, which is what a rotation test needs.
LOG_DIR = Path(os.environ.get("FACILITATOR_LOG_DIR") or (DATA / "logs"))


def _private_opener(path, flags):
    """An opener for open(): the file is readable by this account alone. The
    creation mode is cut by the umask and does not touch a file that already
    exists, so the mode is also set on the open file itself."""
    fd = os.open(path, flags, 0o600)
    try:
        os.fchmod(fd, 0o600)
    except OSError:
        pass   # a volume that keeps no modes still takes the write
    return fd


def _configured_level() -> str:
    """The level in force: the environment variable wins over run.config.json's
    log_level, which wins over info. Never raises, and a value that names no
    level falls back to info rather than stopping the board.

    Its own small read rather than a field on the lane config's read, because
    the level has to be known before the socket is bound (a refused bind is
    itself worth writing down) and that read deliberately refuses some files."""
    named = os.environ.get("FACILITATOR_LOG_LEVEL")
    if not named:
        try:
            named = json.loads((DATA / "run.config.json").read_text()).get("log_level")
        except Exception:
            named = None
    named = str(named or "").strip().lower()
    return named if named in LOG_LEVELS else "info"


def _image_panel_lane() -> str:
    """The lane whose own internal folder feeds the image panel (magic box 3),
    read from run.config.json (machine-local, gitignored). Empty when unset,
    which leaves the panel off on every tab and the feature idle."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        return ""
    return str(cfg.get("image_panel_lane") or "").strip()


def _navigator_lanes() -> tuple:
    """The lanes the file navigator is mounted on, read from run.config.json
    (machine-local, gitignored) under `navigator_lanes`. Empty when unset, which
    leaves the navigator off on every tab. A lane not listed here has no navigator
    folders and every navigator route refuses it. The former key `markdown_lanes`
    is no longer read; _warn_legacy_config names its replacement once at startup if
    it is still present."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        return ()
    lanes = cfg.get("navigator_lanes") or []
    return tuple(x.strip() for x in lanes if isinstance(x, str) and x.strip())


def _warn_legacy_config() -> None:
    """One startup line when run.config.json still carries a config key this
    server no longer reads, naming the key that replaced it. Best-effort and read
    fresh: a missing or unreadable config is simply nothing to warn about. Today
    that is `markdown_lanes`, which became `navigator_lanes` when the panel it
    named became the file navigator."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        return
    if isinstance(cfg, dict) and "markdown_lanes" in cfg:
        _warning("stale_config", key="markdown_lanes", use="navigator_lanes")


def _spotify_client_id() -> str:
    """The Spotify app client id the player signs in with, read from
    run.config.json (machine-local, gitignored). Empty when unset, which turns
    the connect stub into a prompt to create an app id rather than a sign-in."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        return ""
    return str(cfg.get("spotify_client_id") or "").strip()


def _compose_format_default() -> bool:
    """Whether formatting while typing starts on in a browser that has stored no
    choice of its own, read from run.config.json (machine-local, gitignored)
    under `compose_format_default`. Only true turns it on: a missing key, a
    missing file or any other value leaves it off. A browser's own stored
    choice always wins over this."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        return False
    return isinstance(cfg, dict) and cfg.get("compose_format_default") is True


def _background_default() -> str:
    """The colour a board's pages use until a background colour has been saved
    with the board's settings, read from run.config.json (machine-local,
    gitignored) under `background_default`. Only a string of the form #rrggbb
    counts, kept in lower case; a missing key, a missing file or anything else
    is empty, which leaves the pages' own paper colour as it is. A saved
    colour always wins over this."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        return ""
    value = cfg.get("background_default") if isinstance(cfg, dict) else None
    if isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        return value.lower()
    return ""


class DatedRotatingHandler(logging.handlers.RotatingFileHandler):
    """A file per day per kind, capped by size and pruned by count.

    Neither handler in the standard library does both. RotatingFileHandler takes
    its name once, so a process running past midnight keeps writing yesterday's
    date forever; TimedRotatingFileHandler rolls at midnight and has no size cap
    at all, and the thing most likely to write a lot is exactly the thing going
    wrong. This rolls on either, and prunes by listing the folder rather than
    shuffling numbered backups, which also clears files left by earlier runs."""

    def __init__(self, folder: Path, stem: str, suffix: str, delay: bool = False) -> None:
        self.folder, self.stem, self.suffix = folder, stem, suffix
        self.day, self.roll = time.strftime("%Y%m%d"), 0
        folder.mkdir(parents=True, exist_ok=True)
        super().__init__(str(self._file()), maxBytes=LOG_MAX_BYTES,
                         backupCount=0, encoding="utf-8", delay=delay)

    def _open(self):
        return open(self.baseFilename, self.mode, encoding=self.encoding,
                    errors=self.errors, opener=_private_opener)

    def _file(self) -> Path:
        """<stem>-<day><suffix>, and <stem>-<day>.1<suffix> for a second roll
        on the same day."""
        return self.folder / (f"{self.stem}-{self.day}"
                              + (f".{self.roll}" if self.roll else "") + self.suffix)

    def emit_confirmed(self, record: logging.LogRecord) -> None:
        """The manual phone marker needs to know whether its file was written.
        Standard logging swallows write errors; this path uses the same file,
        formatter and rotation but lets its caller answer failure honestly."""
        self.acquire()
        try:
            if self.shouldRollover(record):
                self.doRollover()
            if self.stream is None:
                self.stream = self._open()
            self.stream.write(self.format(record) + self.terminator)
            self.flush()
        finally:
            self.release()

    def _age(self, p: Path) -> tuple:
        """Oldest first, read out of the name rather than off a modification
        time, so files carried over from earlier runs still sort truthfully."""
        day, _, roll = p.name[len(self.stem) + 1:-len(self.suffix)].partition(".")
        return (day, int(roll) if roll.isdigit() else 0)

    def shouldRollover(self, record: logging.LogRecord) -> int:  # noqa: N802
        if time.strftime("%Y%m%d") != self.day:
            return 1
        return super().shouldRollover(record)

    def doRollover(self) -> None:  # noqa: N802
        if self.stream:
            self.stream.close()
            self.stream = None
        today = time.strftime("%Y%m%d")
        if today != self.day:
            self.day, self.roll = today, 0
        else:
            self.roll += 1
        while self._file().exists():   # never reopen a file this run already filled
            self.roll += 1
        self.baseFilename = str(self._file())
        self.stream = self._open()
        self._prune()

    def _prune(self) -> None:
        """Thirty of this kind kept, the oldest deleted. A folder that cannot be
        listed is left alone: pruning must never be the thing that stops a
        line from being written."""
        try:
            kept = sorted(self.folder.glob(f"{self.stem}-*{self.suffix}"), key=self._age)
        except OSError:
            return
        for old in kept[:-LOG_KEEP]:
            try:
                old.unlink()
            except OSError:
                pass


class JsonLineFormatter(logging.Formatter):
    """One event, one line: a UTC timestamp with the date in it, the level, the
    kind, the box when the event belongs to a card, then that kind's own fields.
    A traceback travels as an ordinary string field, whose newlines json.dumps
    escapes, so one event never becomes several lines."""

    def format(self, record: logging.LogRecord) -> str:
        line = {
            "ts": (time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(record.created))
                   + f".{int(record.msecs):03d}Z"),
            "level": record.levelname.lower(),
            "kind": record.getMessage(),
        }
        if getattr(record, "box", ""):
            line["box"] = record.box
        for name, value in (getattr(record, "fields", None) or {}).items():
            if value is not None:
                line[name] = value
        return json.dumps(line, default=str)


class HumanLineFormatter(logging.Formatter):
    """The terminal's copy of the same event, in local time and without the
    braces. The gap after the kind is never eaten however long the kind is,
    which the padded print this replaces could not promise. A traceback is not
    mirrored here; the file has it whole."""

    def format(self, record: logging.LogRecord) -> str:
        tag = f"[{record.box}]" if getattr(record, "box", "") else ""
        fields = getattr(record, "fields", None) or {}
        bits = " ".join(f"{name}={value}" for name, value in fields.items()
                        if name != "trace" and value is not None and value != "")
        return (f"{time.strftime('%H:%M:%S', time.localtime(record.created))}  "
                f"{record.getMessage():<9} {tag:<7} {bits}").rstrip()


LOG_LEVEL = _configured_level()
IMAGE_PANEL_LANE = _image_panel_lane()
SPOTIFY_CLIENT_ID = _spotify_client_id()
COMPOSE_FORMAT_DEFAULT = _compose_format_default()
BACKGROUND_DEFAULT = _background_default()
LOGGER = logging.getLogger("facilitator")
LOGGER.setLevel(LOG_LEVELS[LOG_LEVEL])
LOGGER.propagate = False
if not LOGGER.handlers:
    # delayed at errors only, so such a board's folder gains a file only when
    # something goes wrong; the other levels open it at start as they always did
    _to_file = DatedRotatingHandler(LOG_DIR, "server", ".log", delay=(LOG_LEVEL == "error"))
    _to_file.setFormatter(JsonLineFormatter())
    LOGGER.addHandler(_to_file)
    # A watching terminal sees INFO and above, in human form: JSON in a terminal
    # is unreadable, and making the terminal readable by making the file
    # unstructured would give up reading the file back with json.loads. Only a
    # terminal, though. Started any other way there is nobody on the other end
    # of standard output, and a copy written there is the same events a second
    # time in a second place, which is what this stopped doing.
    if sys.stdout is not None and sys.stdout.isatty():
        _to_terminal = logging.StreamHandler(sys.stdout)
        _to_terminal.setLevel(logging.INFO)
        _to_terminal.setFormatter(HumanLineFormatter())
        LOGGER.addHandler(_to_terminal)


def _event(level: int, kind: str, box: str = "", /, **fields) -> None:
    """One structured event: kind names it, box is the card it belongs to (empty
    when it belongs to none), and the rest are that kind's own fields. The three
    named parts are positional only, so an event may carry a field called level
    or kind without colliding with the call itself."""
    if LOGGER.isEnabledFor(level):
        LOGGER.log(level, kind, extra={"box": box, "fields": fields})


def _info(kind: str, box: str = "", /, **fields) -> None:
    _event(logging.INFO, kind, box, **fields)


def _debug(kind: str, box: str = "", /, **fields) -> None:
    _event(logging.DEBUG, kind, box, **fields)


def _warning(kind: str, box: str = "", /, **fields) -> None:
    _event(logging.WARNING, kind, box, **fields)


def _error(kind: str, box: str = "", /, **fields) -> None:
    _event(logging.ERROR, kind, box, **fields)


# ---- the transport's libraries -------------------------------------------------
# uvicorn speaks HTTP and Starlette routes the requests; both are installed
# into data/.venv from requirements.txt. Imported here, after
# the logger exists, so a board started without them writes one line saying
# so and says one sentence on the terminal, instead of dying of an import
# nobody is there to read. A Python older than 3.11 is turned away the same
# way, before them: the request bodies are read under asyncio.timeout, which
# 3.11 brought, so on an older one the board would start and then fail every
# change made on it. facilitator run starts it on the Python 3.14 in .venv.
if sys.version_info < (3, 11):
    _running = ".".join(str(part) for part in sys.version_info[:3])
    _error("startuprefused", reason="python is older than 3.11")
    sys.exit(f"facilitator's server needs Python 3.11 or newer and this is {_running}. Start it with "
             "facilitator run, which uses the Python 3.14 in .venv, or run ./install.sh to rebuild .venv.")
# A 3.14 older than 3.14.10 is warned about in one line and one log line, and
# the board still starts: 3.14.10 is the first whose ssl module distrusts the
# compromised eMudhra CA keys (CVE-2026-115557), but a board left down is worse.
# facilitator run and restart rebuild such a .venv before they start the board,
# and install and update rebuild it too. Keep in step with APP_PYTHON there.
if sys.version_info[:2] == (3, 14) and sys.version_info[:3] < (3, 14, 10):
    _running = ".".join(str(part) for part in sys.version_info[:3])
    _warning("oldpython", python=_running, wants="3.14.10")
    print(f"facilitator's server is running on Python {_running}, which does not block the compromised "
          "eMudhra certificates; Python 3.14.10 does. Run ./install.sh to rebuild .venv on it.", file=sys.stderr)
try:
    import anyio
    import h11
    import http_ece
    import uvicorn
    from cryptography.hazmat.primitives.asymmetric import ec
    from starlette.applications import Starlette
    from starlette.concurrency import run_in_threadpool
    from starlette.requests import ClientDisconnect, Request
    from starlette.responses import Response, FileResponse
    from starlette.routing import Route
    from uvicorn.protocols.http.h11_impl import H11Protocol
except ImportError:
    _error("startuprefused", reason="requirements are not installed")
    sys.exit("facilitator needs the packages in requirements.txt: beside server.py run ./install.sh, "
             "which builds .venv on Python 3.14 and installs them, then start the board with facilitator run")


CRASH_FRAMES = 12           # frames a crash line walks back through, innermost last
CRASH_MESSAGE_CHARS = 200   # of an exception's own words, the first this many
# What an exception's message may be made of for a line to carry it at all:
# plain words and the punctuation a sentence needs. An interpreter phrases some
# messages by quoting the value it choked on, and that value can be text out of
# a request, so a message that is anything but plain words is dropped whole and
# the line names the type alone.
CRASH_PLAIN = frozenset("abcdefghijklmnopqrstuvwxyz"
                        "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ,.:;()-")


def _crash_fields(error: BaseException) -> dict:
    """What a crash line says about an exception that got away, with nothing in
    it that is a path or could be something a caller sent.

    The type is always safe to write down and is what a line always carries.
    The message is checked before it is kept, by the rule above. The place is
    the innermost frame, named by the file's own name and never by where that
    file sits, and the frames behind it are the same three parts each: enough
    to walk back to the line without printing a machine's folders."""
    walked = [f"{os.path.basename(frame.filename)}:{frame.name}:{frame.lineno}"
              for frame in traceback.extract_tb(error.__traceback__)[-CRASH_FRAMES:]]
    words = str(error)
    return {"error": type(error).__name__,
            "message": words[:CRASH_MESSAGE_CHARS] if words and set(words) <= CRASH_PLAIN else None,
            "where": walked[-1] if walked else None,
            "frames": walked or None}


def _route_name(path: str) -> str:
    """What a line may say about a request path: one of the board's own routes
    as it is, a file route by its prefix alone, since the rest of it is an
    attachment's or a picture's name, and any other path as one word, since a
    path nobody serves is whatever the caller typed."""
    for route in ROUTES:
        prefix, braced, _ = route.path.partition("{")
        if braced and path.startswith(prefix):
            return prefix + "*"
        if not braced and path == route.path:
            return path
    return "other"


# What a line keeps of words it did not write itself: a page's error message and
# a refusal's sentence. A browser or the interpreter quotes the value it choked
# on, which can be a card's text, so anything quoted becomes one word saying so,
# as do a web address and any path that is not one of the board's own routes.
# What is left is kept only when it is plain words, the crash line's rule with
# an apostrophe inside a word allowed, so an email, a home folder or anything
# else left unquoted drops the whole message rather than reaching the file.
SAFE_QUOTED = re.compile(r'"(?:[^"\\]|\\.)*"|(?<![A-Za-z])\'[^\']*\'(?![A-Za-z])|`[^`]*`|“[^”]*”|‘[^’]*’')
SAFE_ADDRESS = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*://\S*")
SAFE_PATH = re.compile(r"[^\s,;()]*/[^\s,;()]*")
SAFE_PLAIN = CRASH_PLAIN | {"'", "/"}


def _safe_path(found) -> str:
    token = found.group()
    route = re.sub(r"(?::\d+){1,2}$", "", token.rstrip("."))
    return token if _route_name(route) == route else "(path)"


def _safe_words(text, cap: int = CRASH_MESSAGE_CHARS) -> str | None:
    if not isinstance(text, str) or not text:
        return None
    words = SAFE_PATH.sub(_safe_path, SAFE_ADDRESS.sub("(address)", SAFE_QUOTED.sub("(quoted)", text)))
    if not set(words) <= SAFE_PLAIN or re.search(r"(?<![A-Za-z])'|'(?![A-Za-z])", words):
        return None
    return words[:cap]


def _log_file() -> Path:
    """What GET /log tails: the day's server file, unless FACILITATOR_LOG names
    another one, which is the override that route has always had."""
    named = os.environ.get("FACILITATOR_LOG")
    return Path(named) if named else LOG_DIR / f"server-{time.strftime('%Y%m%d')}.log"


# ---- what the pages report ---------------------------------------------------
# The pages have no other way to say that something broke: 41 empty catch blocks
# and 61 swallowing .catch tails turn a failure into silence. A report is one
# thing a page noticed, and it goes in its own file beside the server's, never
# into the transcript. The caps below are what bound the disk: a page's own
# counters die on reload, so a page throwing during boot and reloading in a
# cycle has fresh counters every time and only the server's cap is a cap.
CLIENT_PAGES = ("board", "phone", "page")
CLIENT_KINDS = ("error", "rejection", "fetch", "render", "slow", "incident", "linereport", "inputtrail",
                "appreturn", "pushreceived", "notifycheck", "notifylost",
                "notifytapready", "notifytap", "notifyarrive", "notifyresult")
# the kind of window a page is open in, and its id for one page load: the same
# page in the Chrome window, the Electron app and the Tauri app is otherwise
# indistinguishable. Only these names and 16 hex characters are ever kept
CLIENT_NAMES = ("chrome", "electron", "tauri", "safari", "phone", "other")
CLIENT_WINDOW_ID = re.compile(r"[a-f0-9]{16}", re.ASCII)
CLIENT_MAX_BODY = 16 * 1024   # bytes in one batch
CLIENT_MAX_REPORTS = 20       # reports in one batch
CLIENT_MAX_CHARS = 500        # characters of any one string a report carries
CLIENT_PER_MINUTE = 10        # writes per key per minute; the rest are dropped and counted
# a phone that was out of reach sends everything its worker kept at once, and
# the worker keeps 50, so that kind may write more than the rest in a minute
CLIENT_KIND_PER_MINUTE = {"pushreceived": 60}
CLIENT_WINDOW = 60.0          # the minute that cap is measured over
CLIENT_KEYS_KEPT = 512        # keys the cap remembers before the stale ones are swept
# what a report may carry at all; anything else a page sends is dropped here
CLIENT_FIELDS = ("message", "file", "line", "col", "count", "late", "doing", "route")
INCIDENT_PER_MINUTE = 4      # one key, regardless of reason, card or operation
INCIDENT_EVENTS = frozenset(("create", "select", "focus", "send", "operation", "request",
                            "render", "stage", "observer", "drawer", "viewport", "lifecycle", "problem", "freeze", "mark"))
INCIDENT_EVENTS_V3 = INCIDENT_EVENTS | frozenset(("input", "scroll", "frame", "timer", "phase", "poll"))
INCIDENT_EVENTS_V4 = INCIDENT_EVENTS_V3 | {"enter"}
INCIDENT_EVENTS_V7 = INCIDENT_EVENTS_V4 | {"beat"}
INCIDENT_EVENTS_V8 = INCIDENT_EVENTS_V7 | {"key"}
INCIDENT_SCHEMA = 8          # what /m/state offers the phone; every older version is still read
# v7: the phone's live line (GET /events), as m.html's line probe hears it. Two
# lifecycle words, the line opened and the line lost, the loss saying why, and a
# beat for each line the board wrote (its revision, ms since the one before,
# whether it moved). Only these may reach back past the 120 seconds the rest
# keep, to 15 minutes, so ten minutes on screen fit in one save
INCIDENT_STREAM_LIFECYCLES = ("stream-open", "stream-lost")
INCIDENT_STREAM_WHY = ("error", "refused", "dead", "hidden", "pagehide")
INCIDENT_BEAT_FIELDS = frozenset(("event", "at", "visible", "online", "resume", "rev", "ms", "changed"))
# v8: one key press in a card's name. Its kind (never the key), the modifier keys held,
# whether it went to the field that holds the keyboard up before the card exists (early,
# with no box), how long the event waited for the thread (lag), and the time each step took:
# keydown to beforeinput (down), beforeinput to input (edit), the last step to the next
# frame (paint). A step that did not happen is left out
INCIDENT_KEY_KINDS = ("letter", "digit", "enter", "backspace", "arrow", "escape", "other")
INCIDENT_KEY_FLAGS = frozenset(("alt", "ctrl", "meta", "shift", "early"))
INCIDENT_KEY_NUMBERS = {"lag": 600000, "down": 600000, "edit": 600000, "paint": 600000}
INCIDENT_STREAM_AGE = 900000
INCIDENT_AGE = 120000
INCIDENT_REASONS = ("manual", "slow-ui", "slow-request", "invariant", "problem", "freeze")
INCIDENT_REASONS_V5 = INCIDENT_REASONS + ("no-scroll",)
INCIDENT_NUMBERS = {"ms": 600000, "seq": 1000000000, "status": 599, "serverMs": 600000,
                    "rev": 1000000000000, "boxes": 10000, "vh": 10000, "vt": 10000,
                    "late": 600000, "resume": 1000000000, "count": 1000000, "bytes": 16000000}
INCIDENT_FLAGS = frozenset(("present", "shown", "title", "titled", "emptyTitle", "editing", "known",
                            "kb", "lifting", "visible", "online", "editor", "editorReady", "inputReady",
                            "selectedDom", "paneBlank", "loading", "connected", "formatted", "active",
                            "changed", "persisted"))
INCIDENT_CHOICES = {"phase": ("start", "end"), "route": ("/send", "/create", "/m/state"),
                    "side": ("left", "right"), "source": ("settings", "shortcut"),
                    "outcome": ("minted", "applied", "retry", "unsure", "failed"),
                    "lifecycle": ("start", "hidden", "visible", "pageshow", "pagehide", "online", "offline"),
                    "problem": ("error", "rejection", "render", "fetch"),
                    "stage": ("create-response", "card-insertion", "editor-init", "selected-ready", "title-input"),
                    "observer": ("loop-limit", "undelivered")}
INCIDENT_BOX = re.compile(r"(?:[mt]?\d+(?:\.\d+)*|q)", re.ASCII)
INCIDENT_OP = re.compile(r"(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})")
INCIDENT_BUILD = re.compile(r"[a-z0-9._-]{1,64}", re.ASCII)
INCIDENT_SESSION = re.compile(r"[a-f0-9]{16}", re.ASCII)
INCIDENT_ACTIONS = ("drawer", "card", "response-scroll", "project", "state")
INCIDENT_PARTS = ("touch", "intent", "touch-end", "handler", "menu-commit", "frame-one",
                  "frame-two", "transition", "select", "tickets", "tabs", "blur", "scroll-view",
                  "fetch-headers", "json", "apply", "reconcile", "observer")
INCIDENT_PARTS_V5 = INCIDENT_PARTS + ("touch-cancel", "taken", "reply-swap")
# v5: where the response stood and which way the finger went, never where the
# finger was. Only the gesture events carry these
INCIDENT_SCROLL_EVENTS = frozenset(("input", "scroll", "phase"))
INCIDENT_SCROLL_NUMBERS = {"top": 1000000, "range": 1000000, "view": 10000, "lag": 600000,
                           "wait": 600000, "moved": 1000000}
INCIDENT_SCROLL_FLAGS = frozenset(("hist", "far", "same", "prevented"))
INCIDENT_SCROLL_CHOICES = {"edge": ("top", "bottom", "middle", "none"), "dir": ("up", "down"),
                           "focus": ("textarea", "editor", "other", "none"),
                           "by": ("drawer", "cardswipe", "focus", "scrim", "curtain", "panel")}
INCIDENT_ENTER_NUMBERS = {"base": 10000, "inner": 10000, "scale": 1000, "keyCode": 255}
INCIDENT_ENTER_FLAGS = frozenset(("shift", "repeat", "composing", "prevented", "draft", "minted"))
INCIDENT_ENTER_CHOICES = {
    "step": ("capture", "format", "editor", "handler", "beforeinput", "input"),
    "branch": ("seen", "other-key", "composition", "modifier", "send", "shift", "keyboard",
               "repeat", "empty", "held", "row-line", "empty-item", "editor", "no-caret",
               "line-intent", "line-applied"),
    "key": ("Enter", "Unidentified", "Other"),
    "code": ("Enter", "NumpadEnter", "Unidentified", "Other"),
    "target": ("textarea", "editor", "other"), "focus": ("textarea", "editor", "other"),
    "inputType": ("insertLineBreak", "insertParagraph"),
}


def _incident_integer(value, low: int, high: int) -> bool:
    return type(value) is int and low <= value <= high


def _incident_box(value) -> bool:
    return isinstance(value, str) and len(value) <= 32 and (not value or bool(INCIDENT_BOX.fullmatch(value)))


def _incident_timing_valid(timing) -> bool:
    """The packed keyboard trace: fixed words, bounded clocks and scroll offsets."""
    if (not isinstance(timing, dict) or set(timing) != {"lost", "longtasks", "rows"}
            or not _incident_integer(timing["lost"], 0, 1000000000)
            or type(timing["longtasks"]) is not bool or not isinstance(timing["rows"], list)
            or len(timing["rows"]) > 240):
        return False
    def number(value, low, high):
        # Bounds also reject NaN and infinity; bool is not a clock reading.
        return type(value) in (int, float) and low <= value <= high
    previous = -120000
    for row in timing["rows"]:
        if (not isinstance(row, list) or len(row) < 3 or not number(row[0], previous, 20000)
                or row[2] not in ("reply", "list")):
            return False
        previous = row[0]
        kind = row[1]
        if kind in ("start", "end"):
            valid = len(row) == 3
        elif kind == "step":
            valid = (len(row) == 7 and number(row[4], 0, 1000000)
                     and all(number(row[i], -120000, 20000) for i in (3, 5, 6)))
        elif kind == "frame":
            valid = len(row) == 4 and number(row[3], -120000, 20000)
        elif kind in ("job-start", "job-end"):
            valid = len(row) == 4 and row[3] in ("board", "json", "list", "reply", "glass")
        elif kind == "longtask":
            valid = len(row) == 4 and number(row[3], 0, 600000)
        else:
            valid = False
        if not valid:
            return False
    return len(json.dumps(timing, separators=(",", ":"))) <= 6144


def _incident_valid(page: str, report: dict) -> bool:
    """No free text; only bounded events and the packed keyboard timing rows. Reject
    unknown fields and bad types before any part of a batch reaches a log."""
    version = report.get("v")
    fields = {"kind", "v", "reason", "marked", "box", "lost", "suppressed", "events"}
    if version in (2, 3, 4, 5, 6, 7, 8): fields.add("build")
    if version in (3, 4, 5, 6, 7, 8): fields.update(("worker", "session"))
    if version in (6, 7, 8): fields.add("timing")
    reasons = INCIDENT_REASONS_V5 if version in (5, 6, 7, 8) else INCIDENT_REASONS
    if (page != "phone" or set(report) != fields
            or type(version) is not int or version not in (1, 2, 3, 4, 5, 6, 7, 8)
            or (version >= 2 and (not isinstance(report["build"], str) or not INCIDENT_BUILD.fullmatch(report["build"])))
            or (version >= 3 and (not isinstance(report["worker"], str) or not INCIDENT_BUILD.fullmatch(report["worker"])
                                  or not isinstance(report["session"], str) or not INCIDENT_SESSION.fullmatch(report["session"])))
            or report["reason"] not in reasons or not _incident_box(report["box"])
            or not _incident_integer(report["marked"], 0, 10000000000000)
            or not _incident_integer(report["lost"], 0, 1000000000)
            or not _incident_integer(report["suppressed"], 0, 1000000000)):
        return False
    if version >= 6 and not _incident_timing_valid(report["timing"]):
        return False
    entries = report["events"]
    if not isinstance(entries, list) or not 1 <= len(entries) <= (128 if version >= 3 else 40):
        return False
    previous = -INCIDENT_STREAM_AGE if version >= 7 else -INCIDENT_AGE if version >= 3 else -60000
    for entry in entries:
        if (not isinstance(entry, dict) or not {"event", "at", "visible", "online", "resume"} <= entry.keys()
                or not isinstance(entry["event"], str)
                or entry["event"] not in (INCIDENT_EVENTS_V8 if version >= 8 else INCIDENT_EVENTS_V7 if version >= 7
                                          else INCIDENT_EVENTS_V4 if version >= 4
                                          else INCIDENT_EVENTS_V3 if version == 3 else INCIDENT_EVENTS)
                or not _incident_integer(entry["at"], previous, 20000 if version >= 3 else 0)):
            return False
        stream = (entry["event"] == "beat"
                  or (entry["event"] == "lifecycle" and entry.get("lifecycle") in INCIDENT_STREAM_LIFECYCLES))
        if ((entry["at"] < -INCIDENT_AGE and not stream)
                or (entry["event"] == "beat" and not entry.keys() <= INCIDENT_BEAT_FIELDS)):
            return False
        if entry["event"] == "enter" and not {"step", "branch", "base", "inner", "vh", "vt",
                                                 "scale", "kb", "target", "focus", "draft"} <= entry.keys():
            return False
        previous = entry["at"]
        for name, value in entry.items():
            if name in ("event", "at"):
                continue
            if name in INCIDENT_FLAGS:
                if type(value) is not bool:
                    return False
            elif name in INCIDENT_NUMBERS:
                if not _incident_integer(value, 0, INCIDENT_NUMBERS[name]):
                    return False
            elif version >= 7 and name == "lifecycle" and value in INCIDENT_STREAM_LIFECYCLES:
                pass
            elif version >= 7 and name == "why" and entry.get("lifecycle") == "stream-lost":
                if value not in INCIDENT_STREAM_WHY:
                    return False
            elif name in INCIDENT_CHOICES:
                if value not in INCIDENT_CHOICES[name]:
                    return False
            elif name == "reason":
                if value not in reasons:
                    return False
            elif version >= 3 and name == "action":
                if value not in INCIDENT_ACTIONS:
                    return False
            elif version >= 3 and name == "part":
                if value not in (INCIDENT_PARTS_V5 if version >= 5 else INCIDENT_PARTS):
                    return False
            elif version >= 4 and entry["event"] == "enter" and name in INCIDENT_ENTER_NUMBERS:
                if not _incident_integer(value, 0, INCIDENT_ENTER_NUMBERS[name]):
                    return False
            elif version >= 4 and entry["event"] == "enter" and name in INCIDENT_ENTER_FLAGS:
                if type(value) is not bool:
                    return False
            elif version >= 4 and entry["event"] == "enter" and name in INCIDENT_ENTER_CHOICES:
                if value not in INCIDENT_ENTER_CHOICES[name]:
                    return False
            elif entry["event"] == "key" and name in INCIDENT_KEY_NUMBERS:
                if not _incident_integer(value, 0, INCIDENT_KEY_NUMBERS[name]):
                    return False
            elif entry["event"] == "key" and name in INCIDENT_KEY_FLAGS:
                if type(value) is not bool:
                    return False
            elif entry["event"] == "key" and name == "kind":
                if value not in INCIDENT_KEY_KINDS:
                    return False
            elif version >= 5 and entry["event"] in INCIDENT_SCROLL_EVENTS and name in INCIDENT_SCROLL_NUMBERS:
                if not _incident_integer(value, 0, INCIDENT_SCROLL_NUMBERS[name]):
                    return False
            elif version >= 5 and entry["event"] in INCIDENT_SCROLL_EVENTS and name in INCIDENT_SCROLL_FLAGS:
                if type(value) is not bool:
                    return False
            elif version >= 5 and entry["event"] in INCIDENT_SCROLL_EVENTS and name in INCIDENT_SCROLL_CHOICES:
                if value not in INCIDENT_SCROLL_CHOICES[name]:
                    return False
            elif name in ("box", "selected"):
                if not _incident_box(value):
                    return False
            elif name == "op":
                if not isinstance(value, str) or not INCIDENT_OP.fullmatch(value):
                    return False
            else:
                return False
    if version >= 3:
        marks = [e for e in entries if e["event"] == "mark"]
        return len(marks) == 1 and marks[0].get("reason") == report["reason"] and marks[0]["at"] == 0
    return entries[-1]["event"] == "mark" and entries[-1].get("reason") == report["reason"]


# What the phone says about its notifications: a push reaching its worker and
# whether it was shown, what the page finds when it opens or comes back, and
# what became of each tap on a notification (the worker's own line, the card
# reaching the page, and where the card stood once drawn). Every field is a
# fixed word, a flag or a bounded number, or a card id or tap id of a fixed
# form, so no report can carry an address, a key, a token or any text; a report
# with a field not listed, or a value not allowed, refuses the whole batch.
NOTICE_FIELDS = {
    "pushreceived": ("outcome", "reason", "ms", "status", "ago", "n", "worker"),
    "notifycheck": ("source", "perm", "reg", "sub"),
    "notifylost": ("source", "reg"),
    "notifytapready": ("stage", "tap", "box", "at", "worker", "windows", "visibility", "focused"),
    "notifytap": ("box", "tap", "windows", "route", "focus", "opened", "ms", "age"),
    "notifyarrive": ("tap", "box", "via", "reading", "found", "visible", "menu", "home", "hist"),
    "notifyresult": ("tap", "box", "shown", "covered", "pending"),
}
NOTICE_CHOICES = {
    "stage": ("received", "ready"),
    "visibility": ("visible", "hidden", "none"),
    "focused": ("yes", "no", "none"),
    "outcome": ("shown", "skipped"),
    "reason": ("check-failed", "timeout", "not-signed-in", "show-failed", "other"),
    "source": ("start", "return"),
    "perm": ("granted", "denied", "default", "unsupported"),
    "sub": ("yes", "no", "error"),
    "route": ("message", "open", "failed"),
    "focus": ("ok", "rejected", "none"),
    "opened": ("client", "null", "rejected"),
    "via": ("message", "url"),
    "reading": ("yes", "no"), "found": ("yes", "no"), "visible": ("yes", "no"),
    "home": ("yes", "no"), "hist": ("yes", "no"), "shown": ("yes", "no"), "pending": ("yes", "no"),
    "menu": ("cards", "settings", "projects", "none"),
    "covered": ("cards", "settings", "projects", "none"),
}
NOTICE_NUMBERS = {"ms": 600000, "status": 599, "ago": 7776000, "n": 1000000000000,
                  "windows": 1000, "age": 7776000, "at": 10000000000000}
# a tap's id is eight hex characters made by the worker; a page opened with no
# id, by an older worker, says "none"
NOTICE_TAP = re.compile(r"(?:[a-f0-9]{8}|none)", re.ASCII)


def _notice_valid(page: str, report: dict) -> bool:
    """Exactly the fields the kind allows, each of an allowed value. A push
    that was shown has no reason and one that was skipped must have one. A
    tap that asked for a window says how that went and no other tap does; the
    age of the notification is left out when the worker could not tell."""
    allowed = NOTICE_FIELDS[report["kind"]]
    wanted = {"kind", *allowed}
    if report["kind"] == "notifytapready":
        if report.get("stage") == "received":
            wanted.difference_update(("windows", "visibility", "focused"))
        elif report.get("stage") == "ready":
            no_window = report.get("windows") == 0
            if ((report.get("visibility") == "none") != no_window
                    or (report.get("focused") == "none") != no_window):
                return False
    if report["kind"] == "pushreceived":
        if report.get("outcome") == "shown":
            wanted.discard("reason")
        elif report.get("outcome") != "skipped":
            return False
    if report["kind"] == "notifytap":
        if report.get("route") != "open":
            wanted.discard("opened")
        if "age" not in report:
            wanted.discard("age")
    if page != "phone" or set(report) != wanted:
        return False
    for name, value in report.items():
        if name == "kind":
            continue
        if name in NOTICE_CHOICES:
            if not isinstance(value, str) or value not in NOTICE_CHOICES[name]:
                return False
        elif name in NOTICE_NUMBERS:
            if not _incident_integer(value, 0, NOTICE_NUMBERS[name]):
                return False
        elif name == "reg":
            if type(value) is not bool:
                return False
        elif name == "worker":
            if not isinstance(value, str) or not INCIDENT_BUILD.fullmatch(value):
                return False
        elif name == "tap":
            if (not isinstance(value, str) or not NOTICE_TAP.fullmatch(value)
                    or (value == "none" and report["kind"] in ("notifytap", "notifytapready"))):
                return False
        elif name == "box":
            if not _incident_box(value):
                return False
        else:
            return False
    return True


# What the phone's live line did in one stretch on screen (card-report.js
# lineReport, sent by m.html's line probe in developer mode every 5 minutes on
# screen and once when the app is put away). Only under incident schema 7, the
# one that names the line; an older v is refused. Counts and ms only: lines,
# the board's 15 second repeats among them, the longest silence between two
# lines and each one over LINE_REPORT_GAP, and each open and loss with why, at
# ms into the stretch, which began at start (the phone's clock, ms since 1970)
LINE_REPORT_FIELDS = ("kind", "v", "build", "n", "unsent", "reason", "start", "ms", "net",
                      "lines", "beats", "gapMax", "gaps", "stream", "omitted")
LINE_REPORT_REASONS = ("period", "hidden", "pagehide")
LINE_REPORT_NETS = ("bluetooth", "cellular", "ethernet", "mixed", "none", "other", "unknown", "wifi", "wimax")
LINE_REPORT_LIST = 16          # gaps and stream entries each; the rest are counted in omitted
LINE_REPORT_GAP = 20000        # a gap is listed past this many ms
LINE_REPORT_DAY = 86400000


def _line_report_valid(page: str, report: dict) -> bool:
    """Exactly the fields a line report has, each a bounded number, a flag or
    a fixed word, in order of time within its stretch. Anything else refuses
    the batch."""
    if (page != "phone" or set(report) != set(LINE_REPORT_FIELDS)
            or type(report["v"]) is not int or report["v"] != 7
            or not isinstance(report["build"], str) or not INCIDENT_BUILD.fullmatch(report["build"])
            or not _incident_integer(report["n"], 1, 1000000000)
            or not _incident_integer(report["unsent"], 0, 1000000000)
            or report["reason"] not in LINE_REPORT_REASONS
            or not _incident_integer(report["start"], 0, 10000000000000)
            or not _incident_integer(report["ms"], 0, LINE_REPORT_DAY)
            or report["net"] not in LINE_REPORT_NETS
            or not _incident_integer(report["lines"], 0, 1000000)
            or not _incident_integer(report["beats"], 0, report["lines"])
            or not _incident_integer(report["gapMax"], 0, LINE_REPORT_DAY)
            or not _incident_integer(report["omitted"], 0, 1000000000)):
        return False
    gaps, stream = report["gaps"], report["stream"]
    if (not isinstance(gaps, list) or not isinstance(stream, list)
            or len(gaps) > LINE_REPORT_LIST or len(stream) > LINE_REPORT_LIST):
        return False
    previous = 0
    for gap in gaps:
        if (not isinstance(gap, dict) or set(gap) != {"at", "ms"}
                or not _incident_integer(gap["at"], previous, report["ms"])
                or not _incident_integer(gap["ms"], LINE_REPORT_GAP + 1, report["gapMax"])):
            return False
        previous = gap["at"]
    previous = 0
    for entry in stream:
        if not isinstance(entry, dict) or entry.get("event") not in INCIDENT_STREAM_LIFECYCLES:
            return False
        lost = entry["event"] == "stream-lost"
        if (set(entry) != ({"at", "event", "ms", "online", "why"} if lost else {"at", "event", "ms", "online"})
                or not _incident_integer(entry["at"], previous, report["ms"])
                or not _incident_integer(entry["ms"], 0, INCIDENT_NUMBERS["ms"])
                or type(entry["online"]) is not bool
                or (lost and entry["why"] not in INCIDENT_STREAM_WHY)):
            return False
        previous = entry["at"]
    return True


# The phone's input trail (card-report.js inputTrail, in developer mode): where
# the keys went, sent at most once a minute on screen and once when the app is
# put away. Fixed words and bounded numbers only: a key's kind and never the
# key, the modifier keys held, the place that held the keys, focus and the
# app's own focus, the keyboard's height after a close and the bottom row of
# buttons hiding and showing with why. Each entry is at ms after the batch's
# start (the phone's clock, ms since 1970). Anything else refuses the batch
TRAIL_FIELDS = ("kind", "v", "n", "start", "lost", "reason", "events")
TRAIL_REASONS = ("period", "hidden", "pagehide")
TRAIL_EVENTS = 128             # entries in one batch
TRAIL_SPAN = 600000            # the latest entry's ms after the batch's start
TRAIL_KB_SAMPLES = 16          # keyboard height readings after one close
TRAIL_KEYS = ("letter", "digit", "enter", "backspace", "arrow", "escape", "other")
TRAIL_PLACES = ("reply", "field", "frame", "body", "none")
TRAIL_MODS = ("ctrl", "alt", "shift", "meta")
TRAIL_ROW_WHY = ("keyboard", "settle", "touch", "field")
# each event's fields, those it must have and those it may have
TRAIL_ENTRY = {"key": ({"at", "e", "k", "to"}, {"m", "n", "ms"}), "focus": ({"at", "e", "to"}, set()),
               "blur": ({"at", "e", "from"}, set()), "app": ({"at", "e", "s"}, set()),
               "kb": ({"at", "e", "h"}, set()), "row": ({"at", "e", "s"}, {"why"})}
TRAIL_STATES = {"app": ("focus", "blur", "hidden", "shown"), "row": ("hide", "show", "held")}


def _trail_words(value, words) -> bool:
    """One or more of words joined by +, each once and in the order given."""
    if not isinstance(value, str) or not value:
        return False
    parts = value.split("+")
    return all(p in words for p in parts) and [words.index(p) for p in parts] == sorted({words.index(p) for p in parts})


def _trail_valid(page: str, report: dict) -> bool:
    """Exactly the fields a trail has and each entry exactly its own, every one
    a fixed word or a bounded number. Anything else refuses the batch."""
    if (page != "phone" or set(report) != set(TRAIL_FIELDS)
            or type(report["v"]) is not int or report["v"] != 1
            or not _incident_integer(report["n"], 1, 1000000000)
            or not _incident_integer(report["start"], 0, 10000000000000)
            or not _incident_integer(report["lost"], 0, 1000000000)
            or report["reason"] not in TRAIL_REASONS
            or not isinstance(report["events"], list) or not 1 <= len(report["events"]) <= TRAIL_EVENTS):
        return False
    for entry in report["events"]:
        if not isinstance(entry, dict) or not isinstance(entry.get("e"), str) or entry["e"] not in TRAIL_ENTRY:
            return False
        must, may = TRAIL_ENTRY[entry["e"]]
        if not must <= set(entry) <= must | may or not _incident_integer(entry["at"], 0, TRAIL_SPAN):
            return False
        kind = entry["e"]
        if kind == "key":
            if (entry["k"] not in TRAIL_KEYS or entry["to"] not in TRAIL_PLACES
                    or ("m" in entry and not _trail_words(entry["m"], TRAIL_MODS))
                    or ("n" in entry) != ("ms" in entry)
                    or ("n" in entry and not _incident_integer(entry["n"], 2, 1000000))
                    or ("ms" in entry and not _incident_integer(entry["ms"], 0, TRAIL_SPAN))):
                return False
        elif kind == "focus" or kind == "blur":
            if entry["to" if kind == "focus" else "from"] not in TRAIL_PLACES:
                return False
        elif kind == "kb":
            h = entry["h"]
            if not isinstance(h, list) or not 1 <= len(h) <= TRAIL_KB_SAMPLES:
                return False
            previous = 0
            for sample in h:
                if (not isinstance(sample, list) or len(sample) != 2
                        or not _incident_integer(sample[0], previous, 60000)
                        or not _incident_integer(sample[1], 0, 10000)):
                    return False
                previous = sample[0]
        else:
            if entry["s"] not in TRAIL_STATES[kind]:
                return False
            if kind == "row" and (entry["s"] == "show") == ("why" in entry):
                return False
            if "why" in entry and not _trail_words(entry["why"], TRAIL_ROW_WHY):
                return False
    return True


# One return to the phone app (card-report.js inputTrail's appreturn, in developer
# mode): when the page was shown (start, the phone's clock, ms since 1970) and how
# long it had been away, the window's focus event, document.hasFocus() as it was
# shown and a second later, what held the focus as it hid and as it was shown (an
# element's tag, id and classes, never its text), the first touch and what it
# landed on (tag and id) and the first key press (never which key), each at ms
# after the show and below zero when it came before it, and the phone's userAgent
# on the first record of a page load. Why the record went: all of it was in
# (done), RETURN_WATCH passed, or the app was put away first. Anything else
# refuses the batch. The log leaves out a first that never came, as it leaves
# out every empty field
RETURN_FIELDS = ("kind", "v", "n", "start", "away", "reason", "hide", "show", "focus",
                 "hasFocus", "hasFocus1s", "touch", "touchOn", "key")
RETURN_REASONS = ("done", "timeout", "hidden", "pagehide")
RETURN_WATCH = 120000          # ms after the show a record is kept open
RETURN_BEFORE = 60000          # ms before the show an event between the hide and the show may be
RETURN_AWAY = 2592000000       # 30 days
RETURN_TAG = re.compile(r"[a-z0-9_-]{1,32}", re.ASCII)
RETURN_ID = re.compile(r"[A-Za-z0-9_-]{0,64}", re.ASCII)
RETURN_CLASSES = re.compile(r"(?:[A-Za-z0-9_-]{1,64}(?: [A-Za-z0-9_-]{1,64})*)?", re.ASCII)
RETURN_AGENT = re.compile(r"[A-Za-z0-9 ._/;:,()+-]{1,300}", re.ASCII)


def _return_place(value, classes: bool) -> bool:
    """An element as its tag and id, and its classes where they are asked for."""
    return (isinstance(value, dict) and set(value) == ({"tag", "id", "cls"} if classes else {"tag", "id"})
            and isinstance(value["tag"], str) and bool(RETURN_TAG.fullmatch(value["tag"]))
            and isinstance(value["id"], str) and bool(RETURN_ID.fullmatch(value["id"]))
            and (not classes or (isinstance(value["cls"], str) and len(value["cls"]) <= 160
                                 and bool(RETURN_CLASSES.fullmatch(value["cls"])))))


def _return_valid(page: str, report: dict) -> bool:
    """Exactly the fields a return record has, the userAgent only on a page
    load's first, each a bounded number, a flag, a fixed word or an element's
    tag, id and classes. A record that went as done has all of its firsts."""
    wanted = set(RETURN_FIELDS) | ({"ua"} if report.get("n") == 1 and "ua" in report else set())
    if (page != "phone" or set(report) != wanted
            or type(report["v"]) is not int or report["v"] != 1
            or not _incident_integer(report["n"], 1, 1000000000)
            or not _incident_integer(report["start"], 0, 10000000000000)
            or not _incident_integer(report["away"], 0, RETURN_AWAY)
            or report["reason"] not in RETURN_REASONS
            or type(report["hasFocus"]) is not bool
            or (report["hasFocus1s"] is not None and type(report["hasFocus1s"]) is not bool)
            or ("ua" in report and (not isinstance(report["ua"], str) or not RETURN_AGENT.fullmatch(report["ua"])))):
        return False
    for name in ("hide", "show"):
        if report[name] is not None and not _return_place(report[name], True):
            return False
    for name in ("focus", "touch", "key"):
        if report[name] is not None and not _incident_integer(report[name], -RETURN_BEFORE, RETURN_WATCH):
            return False
    if (report["touch"] is None) != (report["touchOn"] is None):
        return False
    if report["touchOn"] is not None and not _return_place(report["touchOn"], False):
        return False
    return report["reason"] != "done" or None not in (report["hasFocus1s"], report["touch"], report["key"])


# the page reports that still reach the client file when the level is error: the
# page's throws, and the phone marker someone asked for by hand
CLIENT_ERROR_KINDS = ("error", "rejection", "incident")
CLIENT_LOGGER = logging.getLogger("facilitator.client")
CLIENT_LOGGER.setLevel(logging.INFO)
CLIENT_LOGGER.propagate = False
if not CLIENT_LOGGER.handlers:
    # delayed, so a board no page has ever reported from has no file at all
    _client_file = DatedRotatingHandler(LOG_DIR, "client", ".jsonl", delay=True)
    _client_file.setFormatter(JsonLineFormatter())
    CLIENT_LOGGER.addHandler(_client_file)

_client_lock = threading.Lock()
_client_seen: dict = {}   # key -> [when its minute started, written, dropped]


def _client_event(kind: str, box: str = "", /, **fields) -> None:
    """One line in the client file. Its own logger and its own file: page
    reports are not board events and must never be read as if they were."""
    if LOG_LEVEL == "error" and kind not in CLIENT_ERROR_KINDS:
        return
    CLIENT_LOGGER.info(kind, extra={"box": box, "fields": fields})


def _client_key(page: str, report: dict) -> str:
    """A report's identity: what it says and where it happened. Two throws from
    the same line are one key, however many times they happen."""
    if report["kind"] == "incident":
        return "incident|phone"
    if report["kind"] == "linereport":
        return "linereport|phone"
    if report["kind"] == "inputtrail":
        return "inputtrail|phone"
    if report["kind"] == "appreturn":
        return "appreturn|phone"
    return "|".join(str(report.get(part, "")) for part in
                    ("kind", "message", "file", "line")) + "|" + page


def _client_fields(report: dict) -> dict:
    """Only the fields a report is allowed to carry, each string cut to its cap.
    A page cannot write whatever it likes into a file on this machine."""
    if report["kind"] == "incident":
        names = ("v", "reason", "marked", "lost", "suppressed", "events")
        return {k: report[k] for k in (*names, "build", "worker", "session", "timing") if k in report}
    if report["kind"] == "linereport":
        return {k: report[k] for k in LINE_REPORT_FIELDS if k != "kind"}
    if report["kind"] == "inputtrail":
        # the batch's start as a time too, so a minute the person names is
        # found by eye; each entry is at ms after it
        start = report["start"] / 1000
        started = (time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(start))
                   + f".{report['start'] % 1000:03d}Z")
        return {"started": started, **{k: report[k] for k in TRAIL_FIELDS if k != "kind"}}
    if report["kind"] == "appreturn":
        # the show as a time too, so a return the person names is found by eye
        start = report["start"] / 1000
        started = (time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(start))
                   + f".{report['start'] % 1000:03d}Z")
        return {"started": started, **{k: v for k, v in report.items() if k != "kind"}}
    if report["kind"] in NOTICE_FIELDS:
        # a card's id is the line's own box, written beside the kind
        out = {k: report[k] for k in NOTICE_FIELDS[report["kind"]] if k in report and k not in ("ago", "box")}
        if "ago" in report:
            # the worker says how long ago the push came; the line says when
            then = time.time() - report["ago"]
            out["at"] = (time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(then))
                         + f".{int(then * 1000) % 1000:03d}Z")
        return out
    out = {}
    for name in CLIENT_FIELDS:
        value = report.get(name)
        if isinstance(value, str) and name == "message":
            out[name] = _safe_words(value, CLIENT_MAX_CHARS)
        elif isinstance(value, str) and name in ("file", "route"):
            # a script's address names the host the page was opened on and can
            # carry a query; the route is the page's path, which for a file is
            # its name. Each is kept as the board's route name
            out[name] = _route_name(urlparse(value).path) if value else value
        elif isinstance(value, str):
            out[name] = value[:CLIENT_MAX_CHARS]
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            out[name] = value
    return out


def _client_who(batch: dict):
    """Which window sent a batch: its kind and its id for this page load. A page
    opened before the board was updated sends neither, so each may be missing,
    but neither may be anything else. None when one is not what a page sends."""
    who = {}
    if "client" in batch:
        if batch["client"] not in CLIENT_NAMES:
            return None
        who["client"] = batch["client"]
    if "window" in batch:
        value = batch["window"]
        if not isinstance(value, str) or not CLIENT_WINDOW_ID.fullmatch(value):
            return None
        who["window"] = value
    return who


def _client_batch(page: str, reports: list, who: dict) -> tuple:
    """One batch to the client file, under the per key per minute cap: how many
    were written and how many were dropped. What the cap drops is counted and
    said, so a file missing lines says how many are missing rather than quietly
    being short."""
    now = time.time()
    written = 0
    lost = {}
    deaths = []
    with _client_lock:
        if len(_client_seen) > CLIENT_KEYS_KEPT:   # a page inventing keys cannot grow this forever
            for stale in [k for k, w in _client_seen.items() if now - w[0] >= CLIENT_WINDOW]:
                del _client_seen[stale]
        for report in reports:
            if LOG_LEVEL == "error" and report["kind"] not in CLIENT_ERROR_KINDS:
                continue
            key = _client_key(page, report)
            window = _client_seen.get(key)
            if window is None or now - window[0] >= CLIENT_WINDOW:
                window = _client_seen[key] = [now, 0, 0]
            limit = (INCIDENT_PER_MINUTE if report["kind"] == "incident"
                     else CLIENT_KIND_PER_MINUTE.get(report["kind"], CLIENT_PER_MINUTE))
            if window[1] >= limit:
                window[2] += 1
                count, _ = lost.get(key, (0, None))
                lost[key] = (count + 1, report)
                continue
            fields = _client_fields(report)
            if report["kind"] in ("incident", "linereport", "inputtrail", "appreturn"):
                # written and flushed before the answer, so the phone's written
                # count is the file's and not the logging module's hope
                record = CLIENT_LOGGER.makeRecord(CLIENT_LOGGER.name, logging.INFO, "", 0, report["kind"], (), None,
                                                  extra={"box": report.get("box", ""), "fields": {"page": page, **who, **fields}})
                _client_file.emit_confirmed(record)
            else:
                _client_event(report["kind"], str(report.get("box") or "")[:64], page=page, **who, **fields)
            window[1] += 1
            written += 1
            if _is_page_death(report):
                deaths.append(report)
    for count, sample in lost.values():
        _client_event("dropped", str(sample.get("box") or "")[:64], page=page, **who,
                      report=sample["kind"], message=_safe_words(sample.get("message"), CLIENT_MAX_CHARS),
                      line=sample.get("line") if isinstance(sample.get("line"), int) else None,
                      dropped=count)
    for report in deaths:
        _chrome_log_start(now, report.get("late"))
    return written, sum(count for count, _ in lost.values())


# the macOS log's own lines about Chrome, kept when the board's page says it
# stopped without closing. One bounded query per death, run beside the request,
# written next to the client log. No process runs between deaths. The tool and
# its time limit can be moved by the environment, which is how the tests stub it.
CHROME_LOG_TOOL = os.environ.get("FACILITATOR_LOG_SHOW") or "/usr/bin/log"
CHROME_LOG_SECONDS = float(os.environ.get("FACILITATOR_LOG_SHOW_SECONDS") or 8)
CHROME_LOG_BYTES = 256 * 1024   # the most one file keeps
CHROME_LOG_FILES = 20           # files kept; the oldest go
CHROME_LOG_BEFORE = 5           # seconds before the page's last note
CHROME_LOG_SPAN = 90            # seconds after the last note when the page came back late
# Chrome's own lines about ending, crashing or memory, the lines other processes
# write when a client of theirs exits (that is where a renderer's end shows), the
# kernel's memory kills and a crash report being made
CHROME_LOG_PREDICATE = (
    '(process BEGINSWITH "Google Chrome" AND (eventMessage CONTAINS[c] "exit" '
    'OR eventMessage CONTAINS[c] "terminat" OR eventMessage CONTAINS[c] "crash" '
    'OR eventMessage CONTAINS[c] "renderer" OR eventMessage CONTAINS[c] "kill" '
    'OR eventMessage CONTAINS[c] "memory")) '
    'OR (eventMessage CONTAINS "client process (pid" AND eventMessage CONTAINS "exited") '
    'OR (process == "kernel" AND eventMessage CONTAINS[c] "memorystatus") '
    'OR process == "ReportCrash"')


def _is_page_death(report: dict) -> bool:
    """The board page's note of a page that ended without closing."""
    return (report.get("kind") == "error"
            and str(report.get("message") or "").startswith("the page stopped without closing"))


def _chrome_log_window(now: float, ago) -> tuple:
    """When to ask the macOS log about: from just before the page's last note
    to the load that found the death, and no wider than a minute and a half
    after the note when the page came back late."""
    ago = float(ago) / 1000 if isinstance(ago, (int, float)) and not isinstance(ago, bool) and ago >= 0 else 60.0
    noted = now - ago
    start = noted - CHROME_LOG_BEFORE
    end = min(now + 2, noted + CHROME_LOG_SPAN) if ago > CHROME_LOG_SPAN else now + 2
    return start, end


def _chrome_log_start(now: float, ago) -> None:
    threading.Thread(target=_chrome_log_save, args=(now, ago), daemon=True,
                     name="chrome-log").start()


def _chrome_log_save(now: float, ago) -> str:
    """One bounded `log show` for the window, saved as chromelog-DATE-TIME.log
    beside the client log. Skipped, and said in the server log, when the tool
    is missing, slow, or says nothing. Returns the file's name or ''."""
    start, end = _chrome_log_window(now, ago)
    stamp = lambda t: time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(t))
    cmd = [CHROME_LOG_TOOL, "show", "--style", "compact", "--start", stamp(start),
           "--end", stamp(end), "--predicate", CHROME_LOG_PREDICATE]
    try:
        done = subprocess.run(cmd, capture_output=True, timeout=CHROME_LOG_SECONDS, stdin=subprocess.DEVNULL)
    except FileNotFoundError:
        _info("chromelog_skipped", reason="no log tool")
        return ""
    except subprocess.TimeoutExpired:
        _info("chromelog_skipped", reason="too slow", seconds=CHROME_LOG_SECONDS)
        return ""
    except OSError as e:
        _info("chromelog_skipped", reason="could not run", error=type(e).__name__)
        return ""
    if done.returncode != 0:
        _info("chromelog_skipped", reason="tool failed", code=done.returncode)
        return ""
    body = done.stdout[:CHROME_LOG_BYTES]
    name = "chromelog-" + time.strftime("%Y%m%d-%H%M%S", time.localtime(now)) + ".log"
    head = (f"macOS log for Chrome, {stamp(start)} to {stamp(end)} local, asked at "
            f"{stamp(now)}" + (", cut at the size cap" if len(done.stdout) > CHROME_LOG_BYTES else "") + "\n").encode()
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        fd = os.open(LOG_DIR / name, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(head + body)
        for old in sorted(LOG_DIR.glob("chromelog-*.log"))[:-CHROME_LOG_FILES]:
            old.unlink(missing_ok=True)
    except OSError as e:
        _info("chromelog_skipped", reason="could not write", error=type(e).__name__)
        return ""
    _info("chromelog_saved", file=name, bytes=len(body))
    return name


class SaveFailed(RuntimeError):
    """The board's state could not be written to disk. Its own exception rather
    than a bare OSError, so the POST dispatch can answer this one and nothing
    else, and no other failure is quietly turned into a 500."""


def _lane_dirs() -> dict:
    """Per-lane project directory from run.config.json (machine-local, gitignored);
    served to the page for the pwd line, never part of tracked content."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        return {}
    lanes = cfg.get("lanes", [])
    return {ln["owner"]: str(Path(ln["dir"]).expanduser())
            for ln in lanes if ln.get("owner") and ln.get("dir")}
STATE_PATH = DATA / "state.json"
TRANSCRIPT_PATH = DATA / "transcript.jsonl"
# held by the running server for as long as it runs: one server per folder,
# and the pid and port it names are how the CLI finds this board on any port
SERVER_LOCK = DATA / "server.lock"
# attachments save in data/uploads (ignored by git, never pushed); reads fall
# back to data/uploads-old, where the move put the ones saved in the repo
# before attachments left it, so those keep resolving too
UPLOADS = DATA / "uploads"
OLD_UPLOADS = DATA / "uploads-old"
# Lane panels remain image-only. Uploads also accept media and documents.
IMG_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
             ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml"}
UPLOAD_TYPES = {**IMG_TYPES,
                ".mp4": "video/mp4", ".m4v": "video/x-m4v", ".mov": "video/quicktime",
                ".webm": "video/webm", ".ogv": "video/ogg",
                ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac",
                ".wav": "audio/wav", ".ogg": "audio/ogg", ".oga": "audio/ogg",
                ".opus": "audio/ogg", ".weba": "audio/webm",
                ".pdf": "application/pdf", ".doc": "application/msword",
                ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
# The board's pair of ports: PORT for the desktop and the agents, and the
# phone's guarded socket one above it. run.config.json's port names the pair,
# and `facilitator run` moves it to a free pair when something else holds this
# one, so the port is read rather than assumed. A test's copy of this file sets
# FACILITATOR_TEST_PORT, which wins over the config, so no config a test
# carries can steer it onto a real port; older tests swap the text of the line
# below for their own port, which lands the same way.
DEFAULT_PORT = 8877


def _configured_port() -> int:
    """FACILITATOR_TEST_PORT when it is set, else run.config.json's port when
    it is a whole number from 1 to 65534 (the pair needs the one above it),
    else DEFAULT_PORT. Read here, once, because the sockets are bound before
    anything else is read; a missing or unreadable config is the default, the
    way the agent skill's helper reads it."""
    named = os.environ.get("FACILITATOR_TEST_PORT")
    if named:
        return int(named)
    try:
        value = json.loads((DATA / "run.config.json").read_text()).get("port")
        number = None if isinstance(value, bool) else int(value)
    except Exception:
        number = None
    return number if number is not None and 1 <= number <= 65534 else DEFAULT_PORT


PORT = _configured_port()
BRIDGE_PORT = PORT + 1  # a distinct socket; never infer trust from Host or proxy headers


def _door_port() -> tuple:
    """(port, loopback) for the agent door the person's servers connect out to
    (operator_link.py): run.config.json's agent_port when it is a whole number
    from 1 to 65535, else operator_link.DOOR_PORT, on this Mac's tailnet
    addresses. A test's copy (FACILITATOR_TEST_PORT set) has a door only when
    FACILITATOR_TEST_AGENT_PORT names its port, and then on loopback alone, so
    no test board ever listens on the tailnet. (None, False) for no door, and
    for a port that is one of the board's own pair, since the door's
    connections are told apart by their port."""
    if operator_link is None:
        return None, False
    if os.environ.get("FACILITATOR_TEST_PORT"):
        named = os.environ.get("FACILITATOR_TEST_AGENT_PORT")
        port, loopback = (int(named) if named else None), True
    else:
        try:
            value = json.loads((DATA / "run.config.json").read_text()).get("agent_port")
            port = None if isinstance(value, bool) else int(value)
        except Exception:
            port = None
        port = port if port is not None and 1 <= port <= 65535 else operator_link.DOOR_PORT
        loopback = False
    if port in (PORT, BRIDGE_PORT):
        return None, False
    return port, loopback


DOOR_PORT, DOOR_LOOPBACK = _door_port()
# ---- the transport's bounds ------------------------------------------------------
# What the board accepts at once and how long it lets a peer sit on the line.
# The numbers are for one Mac serving one desktop, one phone through the
# tunnel and a few agent loops, with room for a runaway; how they protect the
# commands is explained with the Transport class below.
LISTEN_BACKLOG = 128
CONNECTION_LIMIT = 200          # connections open at once before uvicorn answers 503
WAIT_SLOTS = 32                 # agent long polls held open at once: one per project's agent, and room
STREAM_SLOTS = 16               # pages' live lines (GET /events) held open at once
READ_SLOTS = 32                 # board readings in flight at once, their sending included
THREAD_POOL_SIZE = 64           # worker threads the routes' locked work may use
FIRST_REQUEST_TIMEOUT = 15.0    # seconds a new connection may sit before its request arrives
KEEP_ALIVE_TIMEOUT = 5          # seconds an idle kept-alive connection is held between requests
WRITE_STALL_TIMEOUT = 30.0      # seconds an answer may sit unread in a full socket before the connection is cut
BODY_READ_TIMEOUT = 30.0        # seconds a request body may take to arrive
GRACEFUL_STOP_TIMEOUT = 3       # seconds a stop waits for open requests before cutting them
MAX_TEXT_BODY = 1024 * 1024     # bytes of a plain text body: a message, a reply, a text file
MAX_UPLOAD_BODY = 100 * 1024 * 1024   # bytes of one attachment
# an attachment is not held to BODY_READ_TIMEOUT: a phone video over a slow
# link can need minutes, and a flat total cuts a slow but steady upload as
# surely as a dead one. It is cut when nothing has arrived for the first clock,
# and in any case once the second has run out
UPLOAD_STALL_TIMEOUT = 60.0     # seconds an upload may go with no bytes arriving
UPLOAD_TIME_LIMIT = 3600.0      # seconds a whole upload may take
UPLOAD_RECEIPTS = 256           # finished uploads remembered by operation id, newest kept
MAX_IMG_PREVIEW = 25 * 1024 * 1024    # bytes of an in-root image the navigator will preview inline
# a card's magic box: the box beside the card an agent fills. What it
# holds lives here, beside state.json and as private as it, one file per card
# named by the box's revision; state.json only says that a box exists
MAGIC_DIR = DATA / "magic-boxes"
MAGIC_KINDS = ("text", "markdown", "html", "image", "url")
MAGIC_IMAGE_MAX = 10 * 1024 * 1024    # bytes of one picture in a box
MAGIC_TITLE_MAX = 120                 # characters of a box's title
# a website or a web picture is asked for by the board itself before anything
# is shown, and these bound how long and how much: one step (connecting, or
# one read) and the whole of it, redirects included
MAGIC_FETCH_STEP = 8.0                # seconds
MAGIC_FETCH_TOTAL = 15.0              # seconds
MAGIC_REDIRECTS = 5
MAGIC_PAGE_HEAD = 256 * 1024          # bytes of a page read for its preview
MAGIC_ADDRESS_MAX = 8192              # bytes of one web address
# a widget, an html box whose page talks with the board (see the widget
# below): its name, the ids of the agent's own data its messages are about,
# and how much a message, an answer and the widget's own memory may hold
WIDGET_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
WIDGET_ABOUT = re.compile(r"[A-Za-z0-9._-]{1,64}")
WIDGET_TEXT_MAX = 8000                # characters of one message or answer
WIDGET_STATE_MAX = 64 * 1024          # bytes of the widget's own memory, as JSON
WIDGET_SEND_GAP = 1.0                 # seconds between two of the person's messages in one box
WIDGET_SEND_MINUTE = 30               # and the most of them in a minute
# the control bytes a real text file never carries: every C0 control except tab,
# newline, carriage return and form feed. A file can decode as utf-8 and still be
# binary (an ascii-only payload, or bytes that merely validate), so the navigator
# treats any of these, or a decode failure, as "not text": such a file is never
# opened in the editor and never overwritten by an editor save.
_TEXT_FORBIDDEN = bytes(b for b in range(0x20) if b not in (0x09, 0x0a, 0x0c, 0x0d))
# ---- operation receipts ----------------------------------------------------------
# A receipt lives at most OP_RETENTION and is never let go by the count cap
# while it is younger than OP_EVICT_FLOOR. The phone stops retrying an operation
# far sooner than the floor (see OP_GIVE_UP in m.html), so an id a phone could
# still be sending is never dropped, and a retry never finds its receipt gone
# and lands a second time. The cap only trims receipts already older than any
# live retry; under one person's use the store never approaches it.
OP_RETENTION = 7 * 86400        # seconds a receipt is kept at the very most
OP_EVICT_FLOOR = 2 * 86400      # a receipt younger than this is kept whatever the cap
OP_KEEP = 4000                  # the soft cap the count is trimmed toward, oldest-and-old first
OP_ASK_MAX = 32                 # receipts one reading of the board may ask after
OP_ID_CHARS = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
LANE_QUIET = 600.0   # seconds a lane's agent may go unheard before its working cards stop counting as green
# view pages a project may hold at once. A page is four short fields, so the cap
# is not about disk: it is what keeps the switcher at the foot of the workspace a
# row of dots a hand can hit rather than a strip nobody can aim at
PAGE_LIMIT = 24
# seconds a claim may sit unconfirmed before it goes back to the queue. Short on
# purpose: the whole point is that a hand-off lost on the wire comes back while
# the message still matters, not fifteen minutes later
ACK_GRACE = 90.0
# seconds after the reader's last change in a card's typing box or last message
# on it before the card, or a new message on a card an agent holds, may be
# handed to an agent: the typing hold's one clock, kept here and nowhere else.
# The pages only say that a change happened, so a tab closed or a phone asleep
# mid-reply simply stops saying it and its last change runs out here
TYPING_HOLD = 3.5
# Version 1 removes the old convention that treated a line containing only ---
# as a hidden short/full delimiter. Existing state is split once in _migrate;
# every new reply has explicit fields and the Markdown renderer is never asked
# to infer application state from authored punctuation.
REPLY_VARIANTS_VERSION = 1
# Transcript rows written before this physical marker used the retired ---
# convention. Rows after it do not. File order, rather than event timestamps,
# is the durable boundary because transcript timestamps are authored data and
# may be missing, malformed, duplicated, or in the future.
TRANSCRIPT_REPLY_SCHEMA = "reply_variants"
# Version 1 gives every card its own count of final replies, which is what the
# reply-history arrows walk. The aggregate "replies" count includes progress
# notes and so cannot answer whether a card has an older page. Cards written
# before this are counted once from the transcript, since only the transcript
# holds what a card was answered with before now.
HISTORY_COUNTS_VERSION = 1
# How many older replies one card's history offers, on both sides of the same
# answer: the count sent with the card and the list GET /history hands out are
# capped here together, so neither can promise a page the other cannot reach.
# This is a cap on final replies only, unlike /thread's n, which counts every
# row of the conversation.
HISTORY_MAX = 200
# Answered batches (2026-09-11): which of the person's messages one completed
# reply was actually given. Only the board can state that, so it is recorded
# where a delivery happens (a claim, or a mid-work hand-over) and written down
# beside the reply that answers it. Version 1 is the boundary: a reply recorded
# before it carries no batch and never has one reconstructed for it, because
# nothing durable says what a reply of that age was handed. Unknown stays
# unknown, and is a different fact from a reply that was handed nothing.
ANSWERED_BATCH_VERSION = 1
# There is deliberately no cap on a batch, and no count, text or payload cap
# standing in for one. Every message a completed reply was handed belongs to
# it, with its own identity, its own words and its own send time, however many
# there are: the batch states an exact association, and a trimmed association
# is a false one. Nothing between the hand-over and the card, the history or
# the transcript row shortens it.
# HISTORY_MAX above is a different thing entirely: it caps how many PAGES of
# reply history one card offers, never what any one of those pages answered.
BUILTIN_OWNERS = ("facilitator",)  # the tool's own lane, always present
OWNERS = BUILTIN_OWNERS
# facilitator is the only built-in lane; every other lane is registered from
# data (run.config.json, saved cards, stored projects) at load and at creation


def _owner_word(owner: str) -> str:
    """A lane as a log line names it: a built-in lane by its name, and every
    other one as a project, since its id is made from the project's name."""
    return owner if owner in BUILTIN_OWNERS else "project"


# names for unnamed cards, handed out without repeats among live cards
FAIRY_NAMES = (
    "Thistledown Pixie Waltz", "Mossbank Sprite Parade", "Glowworm Court Jester",
    "Dewdrop Troll Picnic", "Bramble Elf Sonata", "Foxglove Gnome Errand",
    "Toadstool Fae Council", "Willow Wisp Detour", "Acorn Imp Heist",
    "Fernshade Nixie Riddle", "Clover Brownie Feast", "Pondlight Kelpie Drift",
    "Twilight Boggart Shuffle", "Honeymead Dryad Toast", "Frostbell Goblin March",
    "Starlit Selkie Crossing", "Buttercup Ogre Nap", "Silverfern Faun Prank",
    "Mushroom Hobgoblin Tea", "Cobweb Banshee Lullaby", "Riverbed Undine Chorus",
)
# The canonical Omni title and the typed words that ask for one. Both are kept
# character for character with card-logic.js (omniTicket, omniEntry), so the
# page and the board can never read one title two ways: ASCII digits with no
# leading zero, up to the largest whole number a page's script holds exactly,
# and the same explicit white space and line breaks on both sides.
OMNI_TITLE_RE = re.compile(r"Omni Ticket #([1-9][0-9]*)")
OMNI_MAX = 2 ** 53 - 1
_OMNI_BREAK = re.compile(r"[\n\r\v\f\x1c\x1d\x1e\x85\U00002028\U00002029]")
_OMNI_SPACE = re.compile(
    r"[\t\n\v\f\r \xa0\U00001680\U00002000-\U0000200a\U00002028\U00002029\U0000202f\U0000205f\U00003000]+")
_OMNI_NUMBER = re.compile(r"#?([1-9][0-9]*)")
_LANE_DIRS = {}

SEED_PATH = DATA / "seed.json"

_lock = threading.Condition()
_state: dict = {}
# runtime-only listener presence (not persisted), per lane: how the UI knows
# whether each agent's long-poll is actually connected right now
_waiters = {ow: 0 for ow in OWNERS}
# zero, not boot time: a lane counts as alive only once its agent actually asks
_last_wait = {ow: 0.0 for ow in OWNERS}
# the name each lane's agent last stated on its /wait call; None until stated
_agent_names: dict = {ow: None for ow in OWNERS}
# the listeners that keep listening through their agent's turn (/wait keep=ACK, the
# operator's), per lane and per claim they name by its receipt: how many such
# /waits are open ({ack: count}), and when the last one ended ({ack: time}, on
# _lane_now's clock); a claim not named since the board started counts from the
# start. While its listener is in touch the claim is not taken back; once none is, the
# 15 minute steal-back (_steal_back) returns it, with no listen call needed
_keepers: dict = {}
_keep_ended: dict = {}
LISTENER_TOUCH = 60.0   # seconds after such a /wait ends that its listener still counts as in touch
KEEP_MAX = 64           # characters of a receipt a /wait names; a receipt is 12
# the card each lane's agent is writing words on, the receipt of the claim it was
# said under, and when the operator last said so (POST /agent-typing): {lane: (card,
# receipt, epoch seconds)}, runtime only. The readings name the card for
# AGENT_TYPING_HOLD after that, while that claim is still the lane's
# (_agent_typing_reading). The operator says it at most once a second while the
# words come (lanes.py, TYPING_EVERY), so the hold rides over the gaps between its
# calls and runs out soon after the last word
_agent_typing: dict = {}
AGENT_TYPING_HOLD = 2.0


# ---- the lane's agent in touch ---------------------------------------------------
# A working card stays green for as long as its lane's agent is still talking to
# the board: any request it makes for its lane counts (LANE_ROUTES), from this
# Mac or through a server's door, and a /wait counts for the whole time it is
# open. After LANE_QUIET with none, the agent is taken to have stopped, and its
# working cards leave green as a dropped flag does (_sweep). What the board's
# own pages ask never counts: the person reading or acting on a card says
# nothing about whether the agent is still running.
#
# when each lane's agent was last heard, on _lane_now's clock: runtime only,
# like the rest of presence. A lane not heard since the board started counts
# from the start, since nothing could be heard while the board was down, so
# after a restart a working card keeps its green while its agent comes back
_lane_heard: dict = {}
_lane_start = time.monotonic()

# the routes an agent works its lane through, each with the field that names
# the lane: owner= itself, or the card (box=, and from= on a link) whose lane
# it is. /wait is the listener's own count, kept in _wait_enter and _wait_leave
LANE_ROUTES = {
    "/ack": "owner", "/fresh": "owner", "/unread": "owner", "/create": "owner",
    "/reply": "box", "/release": "box", "/agent-typing": "box", "/working": "box", "/ping": "box", "/title": "box",
    "/testing": "box", "/park": "box", "/doing": "box", "/props": "box", "/context": "box", "/link": "from",
    "/magic": "box", "/magic/close": "box", "/magic/reopen": "box",
    "/magic/answer": "box", "/magic/widget": "box",
    "/schedule": "box", "/schedules": "box", "/schedule/cancel": "box",
    "/schedule/pause": "box", "/schedule/resume": "box", "/schedule/snooze": "box", "/schedule/edit": "box", "/schedules/all": "owner",
    "/work-done": "box", "/crash": "box",
}


def _lane_now() -> float:
    """The clock a lane's silence is measured on. Monotonic, which on the Mac
    stands still while it sleeps, so a Mac asleep is never an agent gone
    quiet; one function, so the tests can move it."""
    return time.monotonic()


def _listener_in_touch(ow: str) -> bool:
    """The listener that was handed the lane's claim keeps listening through its
    agent's turn: a /wait naming the claim by its receipt (keep=ACK) is open on
    the lane, or one ended within LISTENER_TOUCH. A listener that never received
    the claim cannot name it, so it keeps nothing: an operator that replaced the
    one holding the claim leaves it to the 15 minute steal-back unless it handed
    the card to its agent again. Callers hold _lock."""
    rec = (_state.get("ack") or {}).get(ow) or {}
    token = rec.get("token")
    if not token or rec.get("box") != _state["busy"].get(ow):
        return False
    if (_keepers.get(ow) or {}).get(token, 0) > 0:
        return True
    return _lane_now() - (_keep_ended.get(ow) or {}).get(token, _lane_start) < LISTENER_TOUCH


def _lane_in_touch(ow: str) -> bool:
    """The lane's agent has a /wait open now, or has asked the board something
    within LANE_QUIET. Callers hold _lock."""
    if _waiters.get(ow, 0) > 0:
        return True
    return _lane_now() - _lane_heard.get(ow, _lane_start) < LANE_QUIET


# ---- the operator listens --------------------------------------------------------
# Every project's agent is started by the operator (see agents started by
# themselves), which listens on the lane for it: no other caller listens. This
# Mac's operator sends a nonce of its own with each of its calls and the calls
# it makes for its agents (operator_link.NONCE_HEADER), and the board seals its
# answer over it; no other caller sends one, so the nonce is the operator's mark
# (Query.operator). Through the agent door the mark is the lane's key, which
# only a paired server's operator is given (operator_link, RemoteGate). A /wait
# without the mark is refused (OPERATOR_ONLY), so no agent started by hand
# listens on a lane, nor does an agent the operator started, whose own calls
# carry the board's agent key alone (data/agent.curl). The mark is no proof: a
# caller with the agent key could copy it, and so could already do anything an
# agent can. A test's copy of the board that runs without the lock (see who may
# ask the board's own port) lets one through, as it does a call without the
# key.
OPERATOR_ONLY = "only Facilitator's operator listens on a lane; it starts each project's agent by itself"


# ---- agents started by themselves ---------------------------------------------------
# This Mac's operator starts a project's own agent by itself (app/agent_operator/
# lanes.py) when the board's answer to its poll names the project's lane among
# the wanted ones, picking up the agent's recorded conversation when it has one.
# A lane of a project on this Mac is wanted when all of these hold:
#   - a card waits that /wait would hand out now: in the lane's queue with the
#     person's words, words typed in its widget or a reminder that went off on
#     it, and not passed over for typing;
#   - the lane holds no claim, and no /wait is open on it;
#   - the newest of what waits on those cards came after agents_since, which
#     the board writes into its state the first time it runs with agents
#     started by the operator alone, so the cards left waiting from before
#     start no agent.
# Each names the lane's folder, its project's name and since, the time the
# newest of what waits came: when a start fails, the operator answers a card
# itself with the reason and starts nothing more there until something newer
# comes. A lane of a project on one of the person's servers is wanted by the
# same rule, and named to that server's operator alone, in the answer to its
# poll at the agent door, once its operator is of a version that starts agents
# (operator_link.runs_agents); this Mac's operator is never named one. The
# operator's held poll is woken when a lane becomes wanted (_wanted_watch), so
# a start begins at once. Each also says whether the board trusts the lane's
# folder (trusted, see "folder trust"): its own record, or, for a folder on this
# Mac, Claude Code's, which is read outside the lock (_wanted_now); a server's
# folder is trusted by the board's record alone, kept for that server. The
# operator starts no agent in a folder that is not.
WANTED_LOOK = 1.0   # seconds between looks for a lane that became wanted with no change to the board


def _wanted_lanes(server: str = "") -> list:
    """[{lane, folder, project, since, trusted}] for each lane wanted now, in
    lane order, trusted as the board's own record says, for the projects of
    this Mac, or of the paired server named server. Callers hold _lock."""
    since = _state.get("agents_since")
    if not isinstance(since, (int, float)) or not _state["inbox"]:
        return []
    now = time.monotonic()
    queued = set(_state["inbox"])
    newest: dict = {}
    for b in _state["boxes"]:
        if b["id"] not in queued or not _waiting(b) or _typing_left(b["id"], now):
            continue
        came = max((m.get("ts") or 0 for field in ("pending", "widget_pending", "reminder_pending")
                    for m in b.get(field) or [] if isinstance(m, dict)), default=0)
        ow = b.get("owner", "facilitator")
        newest[ow] = max(newest.get(ow, 0), came)
    if not newest:
        return []
    folders = _lane_pwds()
    names = {p.get("id"): p.get("name") for p in _state.get("projects", []) if isinstance(p, dict)}
    out = []
    for ow in sorted(newest):
        if ow not in OWNERS or (_lane_server(ow) or "") != server or not folders.get(ow) or newest[ow] <= since:
            continue
        if _state["busy"].get(ow) is not None or _waiters.get(ow, 0) > 0:
            continue
        out.append({"lane": ow, "folder": str(folders[ow]), "project": str(names.get(ow) or ow),
                    "since": newest[ow], "trusted": _trusted_by_board(server, str(folders[ow]))})
    return out


def _wanted_now(server: str = "") -> list:
    """The wanted lanes of this Mac, a folder the board's record does not trust
    looked up in Claude Code's own record, outside the lock; or those of the
    paired server named server, by the board's record alone, since Claude
    Code's record on this Mac says nothing of a folder there."""
    with _lock:
        wanted = _wanted_lanes(server)
    if not server:
        for w in wanted:
            if not w["trusted"]:
                w["trusted"] = _claude_trusts(w["folder"])
    return wanted


# ---- who may ask the board's own port ------------------------------------------
# Every account on this Mac, and any program allowed to connect out, can reach
# 127.0.0.1, so on its own port the board answers two callers and nobody else
# (BoardLock): an agent that carries the board's agent key, and the board's own
# window, which carries the window cookie. The phone's door and the agent door
# are not this port's: the bridge gate and RemoteGate decide those, as before.
#
# The agent key is made at the first start and kept in data/agent.key, with a
# curl config beside it, data/agent.curl, that sends it as a bearer key and
# never through a proxy, the way a paired server's lane key goes, so
# `curl -K data/agent.curl` carries it and it never shows in ps. Both are for
# this account alone, in a folder for this account alone.
#
# The board's window is the Facilitator app's, and it gets its cookie this
# way: its board guard has the facilitator command make a cookie's value
# (new_window_pass), add its hash to data/window-keys.json and hand the value
# to the app on the guard's own pipe, so it is in no route's answer and in no
# program's arguments, and the app sets it in its own window, HttpOnly and
# SameSite=Strict. The board keeps only the cookies' hashes, so that file
# alone opens nothing, and only the command writes it, holding a lock on the
# data folder while it reads the file and writes it again. A window cookie the
# board does not hold has it read the file again, at most once per
# WINDOW_KEYS_REREAD, so a cookie made after the board started is let in. A
# program of this account that can write the file can let a window in this
# way; it can read the agent key there too.
#
# The limit, which no secret sent over a loopback port can close: while the
# board is down, during a restart say, a program of another account can take
# its port and catch what the window or an agent sends it. A cookie also
# belongs to the host and not the port, so a browser holding a window cookie
# sends it to every port of 127.0.0.1, and a page another account serves on
# one of them could catch it when opened there.
AGENT_KEY_PATH = DATA / "agent.key"
AGENT_CURL_PATH = DATA / "agent.curl"
# the key with the operator's mark that the agents the operator started were given
# before only the operator listened; it is removed at the next start
OLD_OPERATOR_CURL_PATH = DATA / "operator-agent.curl"
WINDOW_KEYS_PATH = DATA / "window-keys.json"
# the shape of secrets.token_urlsafe(32), the key's own shape: a file holding
# anything else is made again
AGENT_KEY_SHAPE = re.compile(r"[A-Za-z0-9_-]{43}")
WINDOW_HASH_SHAPE = re.compile(r"[0-9a-f]{64}")
# a name per port, since a cookie is the host's: two boards on this Mac each
# keep their own window's, and one never takes the other's place
WINDOW_COOKIE = f"facilitator_window_{PORT}"
WINDOW_COOKIE_LIFE = 10 * 365 * 24 * 3600   # seconds, as the phone's sign-in; the app's pass sets this life
WINDOW_KEYS_KEPT = 16       # window cookies the board keeps; a new one past these drops the oldest
WINDOW_KEYS_REREAD = 1.0    # seconds: a window cookie the board does not hold reads the file again at most once in this long
LOCK_REFUSAL = ("this board answers only its own window and the agents Facilitator's operator starts, "
                "which carry its key: such an agent runs scripts/onboard.py inspect and puts -K and the "
                "file it names in front of every curl")
# the page a page open of / or /m gets without the cookie, which is all it gets
LOCKED_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Facilitator</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #F5F4F1;
         color: #1d1d1f; font: 17px/1.5 -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif; }
  main { max-width: 30em; padding: 0 28px; }
  h1 { font-size: 22px; font-weight: 600; margin: 0 0 10px; }
  p { margin: 0; color: #4a4a4f; }
  code { font: 15px ui-monospace, Menlo, monospace; background: #e9e7e2; padding: 1px 6px; border-radius: 5px; }
</style>
</head><body>@AGAIN@<main>
<h1>Open the board in the Facilitator app</h1>
<p>On this Mac, the board only opens in the Facilitator app. Open the app, or run <code>facilitator run</code> on your terminal.</p>
</main></body></html>
"""
# a page open another site set off, such as the Spotify sign-in coming back,
# carries no SameSite=Strict cookie, so the page opens itself once more from
# its own address, which does carry it. That second open comes from the
# board's own page, so a window without the cookie is shown the words above
# and nothing opens a third time
LOCKED_AGAIN = "<script>location.replace(location.href)</script>"

# whether this run asks callers on its own port for the key or the cookie.
# main() turns it on for every board it starts, except a test's copy
# (FACILITATOR_TEST_PORT set) that does not ask for it with
# FACILITATOR_TEST_LOCK=1. A module a test imports starts nothing and has it off
_board_lock = False
_agent_key: str | None = None
_window_keys: list = []          # [{hash, made}], oldest first
_window_keys_missed = float("-inf")   # the monotonic time a cookie the board did not hold last had it read the file


def _key_digest(text: str) -> str:
    return hashlib.sha256(text.encode("latin-1", "replace")).hexdigest()


def _write_private(path: Path, text: str) -> None:
    """Written whole beside itself and moved into place, for this account
    alone."""
    tmp = path.with_name(path.name + ".tmp")
    try:
        with open(tmp, "w", opener=_private_opener) as f:
            f.write(text)
        os.replace(tmp, path)
    except OSError:
        tmp.unlink(missing_ok=True)
        raise


def _agent_curl(key: str) -> str:
    return f'header = "Authorization: Bearer {key}"\nnoproxy = "*"\n'


def _read_window_keys() -> list:
    try:
        raw = json.loads(WINDOW_KEYS_PATH.read_text())
    except (OSError, ValueError):
        return []
    keys = raw.get("keys") if isinstance(raw, dict) else None
    if not isinstance(keys, list):
        return []
    return [k for k in keys if isinstance(k, dict) and isinstance(k.get("hash"), str)
            and WINDOW_HASH_SHAPE.fullmatch(k["hash"])][-WINDOW_KEYS_KEPT:]


def _lock_up() -> None:
    """As the board starts: whether this run asks for the key and the cookie,
    the agent key and its curl config, made when there is none and kept after,
    and the window cookies' hashes. A key that cannot be kept stops the start,
    since a board that could not be asked for one would answer anybody. The
    key file with the operator's mark an earlier board wrote is removed."""
    global _board_lock, _agent_key, _window_keys
    _board_lock = (not os.environ.get("FACILITATOR_TEST_PORT")
                   or os.environ.get("FACILITATOR_TEST_LOCK") == "1")
    try:
        key = AGENT_KEY_PATH.read_text().strip()
    except OSError:
        key = ""
    try:
        if not AGENT_KEY_SHAPE.fullmatch(key):
            key = secrets.token_urlsafe(32)
            _write_private(AGENT_KEY_PATH, key + "\n")
        try:
            kept = AGENT_CURL_PATH.read_text() == _agent_curl(key)
        except OSError:
            kept = False
        if not kept:
            _write_private(AGENT_CURL_PATH, _agent_curl(key))
        OLD_OPERATOR_CURL_PATH.unlink(missing_ok=True)
        for path in (AGENT_KEY_PATH, AGENT_CURL_PATH):
            if stat.S_IMODE(path.stat().st_mode) != 0o600:
                os.chmod(path, 0o600)
    except OSError as error:
        raise SystemExit(f"the board could not keep its agent key in {AGENT_KEY_PATH.parent}: "
                         f"{error.strerror or error}; it stayed down") from None
    _agent_key = key
    _window_keys = _read_window_keys()


def _keyed(scope: dict) -> bool:
    """Whether the request carries the board's agent key as its bearer key,
    compared in constant time."""
    key = _agent_key
    if not key:
        return False
    wanted = key.encode()
    for name, value in scope.get("headers") or ():
        if name.lower() == b"authorization":
            scheme, _, given = value.strip().partition(b" ")
            if scheme.lower() == b"bearer" and secrets.compare_digest(given.strip(), wanted):
                return True
    return False


def _cookie_values(scope: dict, wanted: str) -> list:
    """Every value the request's cookies give the name wanted. Read by hand,
    since a cookie another program on 127.0.0.1 set can be one a strict
    parser gives up on, and that must not hide the board's own."""
    found = []
    for name, value in scope.get("headers") or ():
        if name.lower() != b"cookie":
            continue
        for part in value.decode("latin-1").split(";"):
            key, eq, held = part.strip().partition("=")
            if eq and key.strip() == wanted:
                found.append(held.strip())
    return found


def _held_window_cookie(digests: list) -> bool:
    """Whether any of these hashes is one the board holds, each compared in
    constant time with each one kept."""
    kept = [entry["hash"] for entry in _window_keys]
    return any(secrets.compare_digest(digest, held) for digest in digests for held in kept)


def _windowed(scope: dict) -> bool:
    """Whether the request carries a window cookie the board holds. One it
    does not hold, which the Facilitator app's guard may have added to the
    file since the board read it, has the board read the file again and hold
    what it holds now, at most once per WINDOW_KEYS_REREAD, so a caller
    making cookies up costs it one small read in that time. A request with no
    window cookie, or with one held, never reads it."""
    global _window_keys, _window_keys_missed
    digests = [_key_digest(value) for value in _cookie_values(scope, WINDOW_COOKIE)]
    if not digests:
        return False
    if _held_window_cookie(digests):
        return True
    now = time.monotonic()
    if now - _window_keys_missed < WINDOW_KEYS_REREAD:
        return False
    _window_keys_missed = now
    _window_keys = _read_window_keys()
    return _held_window_cookie(digests)


def _agent_request(scope: dict) -> bool:
    """Whether an agent sent this request, rather than one of the board's own
    pages: one that came through the agent door, or that carries the board's
    agent key (see BoardLock). One on the phone's port or forwarded by
    Tailscale Serve is the phone, key or not. A test's copy that runs without
    the lock keeps the reading the key replaced: no Origin and no
    Sec-Fetch-Site, which a browser sends and curl does not."""
    if scope.get("facilitator.remote"):
        return True
    if _via_gate(scope):
        return False
    if _keyed(scope):
        return True
    if _board_lock:
        return False
    names = {k.lower() for k, _ in scope.get("headers") or ()}
    return b"origin" not in names and b"sec-fetch-site" not in names


# what /wait and /fresh answer a page. They claim a lane's card and hand over
# the messages waiting on it, which only the lane's agent does, and no page
# of the board asks either, so one opened from a link in a card claims nothing
AGENT_ONLY = "only the lane's agent asks this"


def _lane_of_request(q: Query) -> str | None:
    """The lane an agent's request on LANE_ROUTES is for, or None off those
    routes, for an unknown lane or for a card not on the board. Callers hold
    _lock."""
    field = LANE_ROUTES.get(q.path)
    if field == "owner":
        ow = q.one("owner", "facilitator")
        return ow if ow in OWNERS else None
    if field:
        b = _box(q.one(field))
        return b.get("owner", "facilitator") if b else None
    return None


def _heard(ow: str) -> None:
    """The lane's agent asked the board something just now. A lane that had
    gone quiet first has its working cards swept out of green, so their green
    ends LANE_QUIET after the last request whether or not anything read the
    board in between; a save that fails there is left for the next reading,
    as at /state. Callers hold _lock."""
    if not _lane_in_touch(ow):
        try:
            _sweep()
        except SaveFailed:
            pass
    _lane_heard[ow] = _lane_now()


def _agent_kind(name: str) -> str:
    """claude, codex or other: which agent a name is, given the name the card
    stores for the one that answered it (_post_reply's answerer), which
    outlives a restart as the lane's last /wait name does not; other for no
    name. A reply's transcript row carries this one word, never the name
    itself, so the daily usage counts (usage_counts.py) can split replies by
    agent. The word lists are agent_names.py's, the same ones the counts use;
    a copy of the board without that file, as the tests' fixtures make,
    stores other."""
    try:
        import agent_names
    except ImportError:
        return "other"
    return agent_names.agent_kind(name)


def _agent_class(owner: str) -> str:
    """The model's class name (opus, sonnet, astra, ...) of the agent the lane's
    listener last said it was, or empty when none has said. This is the name a
    card's ticket shows for the agent that answered it, stored on the card
    (agent_names.agent_class). A copy of the board without agent_names.py, as
    the tests' fixtures make, stores nothing."""
    try:
        import agent_names
    except ImportError:
        return ""
    return agent_names.agent_class(_agent_names.get(owner))


# ---- waking the listeners --------------------------------------------------------
# The agents' long polls and the pages' live lines (GET /events) wait on the
# event loop, not on the condition above. Every change to the board comes
# through _notify: every save that lands calls it (_save), the board clock
# calls it when a field that moves with no save changes (_board_tick), and a
# message send and a widget send each call it once more, right after their own
# save has rung and the typing hold has moved. A typing report (_post_typing)
# only moves the hold: it never calls _notify, so it wakes no page and no
# agent. _notify moves a version number and asks the loop to wake every waiter,
# and a waiter that reads the version before sleeping and again on waking can
# never miss a change that landed in between. _LOOP is the running loop, set by
# the application's lifespan; a change made before it runs, or after it has
# gone, wakes nobody, and that is right, since nobody is waiting then.
_change_version = 0
_LOOP = None
_wakers: set = set()
_STOPPING = threading.Event()   # set by the stop signal: waiters go home at once


def _wake_all() -> None:
    for ev in list(_wakers):
        ev.set()


def _notify() -> None:
    """The board changed: whoever is waiting for that should look again.
    Callers hold _lock."""
    global _change_version
    _change_version += 1
    loop = _LOOP
    if loop is not None:
        try:
            loop.call_soon_threadsafe(_wake_all)
        except RuntimeError:
            pass   # the loop is closed: nobody is left to wake


def _register_owner(ow: str) -> None:
    """A stored or just-created project lane joins the runtime lane set and
    the listener-presence structures; idempotent, so _migrate can re-run it."""
    global OWNERS
    if ow not in OWNERS:
        OWNERS = OWNERS + (ow,)
    _waiters.setdefault(ow, 0)
    _last_wait.setdefault(ow, 0.0)
    _agent_names.setdefault(ow, None)


def _sync_owner_registries() -> None:
    """Bring the runtime lane set and its presence maps back in step with the
    state: the built-in facilitator, the run.config.json lanes, the projects the
    state holds and any lane a saved card carries, in that order, and nothing
    else. Run after the state is put back by a failed save, so a lane a route
    registered before that save is forgotten with it, while the live counts of
    every lane that stays are kept. Callers hold _lock."""
    global OWNERS
    kept = list(BUILTIN_OWNERS)
    for ow in _LANE_DIRS:
        if ow not in kept:
            kept.append(ow)
    for p in _state.get("projects", []):
        if isinstance(p, dict) and p.get("id") and p["id"] not in kept:
            kept.append(p["id"])
    for b in _state.get("boxes", []) + [e.get("card") for e in _state.get("bin", []) if isinstance(e, dict)]:
        ow = b.get("owner") if isinstance(b, dict) else None
        if ow and ow not in kept:
            kept.append(ow)
    OWNERS = tuple(kept)
    for registry in (_waiters, _last_wait, _agent_names, _lane_heard, _keepers, _keep_ended):
        for ow in [ow for ow in registry if ow not in OWNERS]:
            del registry[ow]
    for ow in OWNERS:
        _waiters.setdefault(ow, 0)
        _last_wait.setdefault(ow, 0.0)
        _agent_names.setdefault(ow, None)


def _lane_pwds() -> dict:
    """Every lane's folder in one map: the built-in lanes sit in the checkout,
    run.config.json overrides them, project lanes carry their own stored dir.
    The page reads this as /state's pwds and /laneimg resolves against it, so
    the two can never disagree about where a lane lives."""
    return {**{ow: str(CLONE) for ow in OWNERS}, **_LANE_DIRS,
            **{p["id"]: p["dir"] for p in _state.get("projects", [])}}


def _lane_server(lane: str) -> str | None:
    """The server a project lane's folder is on, or None for a folder on this
    Mac. A server lane's dir is a path on that server, so nothing that reads
    this Mac's disk may follow it: the same path here is another folder."""
    for p in _state.get("projects", []):
        if isinstance(p, dict) and p.get("id") == lane:
            return p.get("server") or None
    return None


def _lane_internal(lane: str) -> Path | None:
    """A lane's own internal folder, <lane dir>/<lane id>-internal: where that
    project keeps the files that belong to it and never get pushed. A lane whose
    folder is this checkout keeps it at the checkout's top, where git ignores
    it. None for a lane nobody has heard of, and for a server lane."""
    d = _lane_pwds().get(lane)
    return Path(d) / (lane + "-internal") if d and not _lane_server(lane) else None


# the lanes the file navigator is mounted on, and the two folders each of them
# may read and write: that lane's own internal folder and its wiki beside it.
# The folder names come off the lane's own directory and not its lane id,
# because a lane can be named for its work while its folder is named for its
# project directory. Worked out per lane rather than written down as paths,
# the way _lane_internal already does it, so no one machine's home directory
# gets into tracked source and a lane moved on disk carries its folders with it.
# The lane list is what makes this a fence: a lane not on it has no folders at
# all here, and every route below then refuses it.
NAV_LANES = _navigator_lanes()
NAV_KINDS = ("internal", "wiki")


def _nav_roots(lane: str) -> list[tuple]:
    """One lane's allowed folders as (kind, folder) pairs, fully resolved, in the
    order the page's head offers them. Resolved once here so every path check
    downstream compares real paths against real paths: a root that is itself
    reached through a symlink still matches the files inside it. Each folder
    carries its kind rather than the caller counting on the order, so a folder
    that could not be resolved at all takes only its own place out of the list.
    A lane the panel is not mounted on, and a lane nobody has heard of, yield
    nothing, and every route then refuses."""
    d = _lane_pwds().get(lane) if lane in NAV_LANES else None
    if not d or _lane_server(lane):
        return []
    out = []
    for kind in NAV_KINDS:
        try:
            out.append((kind, (Path(d) / (Path(d).name + "-" + kind)).resolve()))
        except OSError:
            pass   # unreadable or a symlink loop: the folder simply is not offered
    return out


def _nav_path(lane: str, root: str, rel: str) -> Path | None:
    """The file a navigator request names, or None when it is not genuinely one
    of that lane's. root is a folder name and rel is a path under it, and the
    root has to be one of the two this lane itself owns: one lane asking for
    another lane's folder by name gets nothing, since that name is not among
    these. resolve() is what does the rest: it eats .. segments and follows
    every symlink, so the containment test below sees where the path really
    lands and not what it was spelled as. An absolute rel replaces the root
    outright under pathlib's join, which is exactly why the same test catches
    it. Any file type now, not markdown alone: what a file can be opened or saved
    as is decided by the caller's own regular-file and text checks, not by its
    name. Never the folder itself, and never a path that lands outside the root,
    so a symlink pointing out of the folder still resolves to nothing here."""
    bases = {p.name: p for _, p in _nav_roots(lane)}
    base = bases.get(root)
    if base is None or not rel:
        return None
    try:
        p = (base / rel).resolve()
    except OSError:
        return None
    return p if p != base and base in p.parents else None


def _looks_text(data: bytes) -> bool:
    """Whether a byte string is editable text rather than binary that happens to
    decode. NUL and the other C0 control bytes are the tell of a binary file, so
    their presence is a no up front; then a clean utf-8 decode is required. The
    control-byte scan is one C-level translate, so this stays cheap on a whole
    file. Kept separate from every path check because it is the gate that decides
    what may open in the editor and what may be written back over an existing
    file, and both sides have to apply exactly the same rule."""
    if data.translate(None, _TEXT_FORBIDDEN) != data:
        return False
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def _read_capped(p: Path, cap: int) -> bytes | None:
    """At most cap+1 bytes of an already-resolved path, or None when it is not a
    regular file the server may read. One reader for the editor read, the
    overwrite check and the image preview, so allocation is always bounded by
    cap+1 and never sized by the file on disk. The open is non-blocking, so a
    fifo swapped in at the path never stalls a worker: it opens at once and is
    then rejected by the regular-file test on the descriptor. O_NOFOLLOW guards
    the final component: _nav_path already resolved every symlink, so the real
    file is opened directly and a link planted at the path between resolve and
    open is refused rather than followed. A len of cap+1 is the caller's signal
    that the file is over its ceiling."""
    try:
        fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    except OSError:
        return None
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return None
        with os.fdopen(fd, "rb", closefd=True) as fh:
            fd = -1
            return fh.read(cap + 1)
    except OSError:
        return None
    finally:
        if fd >= 0:
            try:
                os.close(fd)
            except OSError:
                pass


# extensions whose files are a recognized binary container even when a stretch of
# their bytes happens to be ascii: a PDF, an office document, an archive, a media
# file, a compiled artifact, a database. _looks_text alone cannot catch these,
# since a minimal PDF is all printable ascii yet editing it as text corrupts its
# byte offsets. This is a deliberate, NOT exhaustive, deny-list for the one job of
# keeping the text editor from opening or overwriting a known container; it makes
# no claim to detect every binary format. svg is intentionally absent: it is text,
# editable, and separately previewable as an image. Unknown and extensionless
# names are left to _looks_text, so plain notes and source files still open.
_BINARY_EXTS = frozenset({
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp",
    "rtf", "pages", "numbers", "epub", "mobi",
    "zip", "tar", "gz", "tgz", "bz2", "xz", "zst", "7z", "rar", "jar", "war", "whl",
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "tif", "tiff",
    "heic", "heif",
    "mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "weba",
    "mp4", "m4v", "mov", "webm", "mkv", "avi", "wmv", "ogv",
    "woff", "woff2", "ttf", "otf", "eot",
    "exe", "dll", "so", "dylib", "class", "pyc", "wasm", "o", "a",
    "db", "sqlite", "sqlite3",
})


def _binary_ext(rel: str) -> bool:
    """Whether a name ends in a recognized binary/container extension the text
    editor must never open or overwrite. Extension only, by design: see
    _BINARY_EXTS. Not a universal binary test."""
    return Path(rel).suffix.lower().lstrip(".") in _BINARY_EXTS


def _nav_entry(e: "os.DirEntry", base: Path) -> dict:
    """One directory entry as the navigator lists it, without ever following a
    link that leaves the root. A symlink pointing outside the two folders is
    named but marked unavailable and never resolved for its content; a symlink
    inside is classified by what it points at; a fifo, socket or device is named
    but not offered. Dotfiles and dotfolders are listed like any other name, so
    the panel really does show everything that is in the folder."""
    name = e.name
    try:
        if e.is_symlink():
            try:
                real = Path(e.path).resolve()
                inside = real != base and base in real.parents
            except OSError:
                inside = False
            if not inside:
                return {"name": name, "type": "other", "avail": False,
                        "reason": "link outside the folder"}
        # after the guard above, is_dir/is_file may follow the link safely: it is
        # either not a link at all or one that already lands inside this root
        if e.is_dir():
            return {"name": name, "type": "dir", "avail": True}
        if e.is_file():
            st = e.stat()
            return {"name": name, "type": "file", "avail": True,
                    "ext": Path(name).suffix.lower().lstrip("."),
                    "size": st.st_size, "mtime": str(st.st_mtime_ns)}
    except OSError:
        return {"name": name, "type": "other", "avail": False, "reason": "unreadable"}
    return {"name": name, "type": "other", "avail": False, "reason": "not a regular file"}


def _nav_stamp(p: Path) -> str:
    """A file's modification time as the stale-write guard carries it: whole
    nanoseconds, as a decimal string. A string because the number is around
    1.8e18 and a browser would round it away as a double, and the guard has to
    compare exactly. Agents edit these files too, so this is the whole reason a
    save can be refused."""
    return str(p.stat().st_mtime_ns)


# the worktree names a lane can offer, cached per lane for a few seconds. the
# card's top bar asks for these, and it asks on every tab switch and every
# opening of the list, so a bare shell-out on each call would put a git process
# on the board's own thread several times a second. git itself is the only
# source: a worktree name has to point at a worktree that exists, and the page
# offers no way to type one in, so a stale or invented name cannot get in.
_WT_CACHE: dict = {}
_WT_TTL = 15.0


def _wt_list(d: Path) -> dict | None:
    """git's own worktree listing for one folder, parsed, or None when that
    folder is not a checkout at all. Read only: it runs git's list and writes
    nothing. None and not an empty answer, because the caller has to tell "no
    repository here, try the next folder" apart from "a repository with nothing
    to offer", and only the first of those is worth another look."""
    if not d.is_dir():
        return None
    import mac_tools
    git = mac_tools.real_git()
    if git is None:
        return None       # no git that can be run on this machine
    try:
        # --porcelain is the stable form: one paragraph per worktree, the path
        # on a "worktree " line and the ref on a "branch " line. a detached head
        # carries no branch line at all and is skipped, since it names nothing a
        # card could be moved onto
        raw = subprocess.run([git, "worktree", "list", "--porcelain"],
                             cwd=str(d), capture_output=True, text=True, timeout=5)
    except Exception:
        return None       # git failed to start, or the folder went away under us
    if raw.returncode != 0:
        return None       # exit 128, "not a git repository": nothing here to list
    out = {"current": "", "names": []}
    here, path = d.resolve(), None
    for line in raw.stdout.splitlines():
        if line.startswith("worktree "):
            path = Path(line[9:]).resolve()
        elif line.startswith("branch "):
            name = line[7:].removeprefix("refs/heads/")
            if name not in out["names"]:
                out["names"].append(name)
            if path == here:
                out["current"] = name
    return out


def _lane_worktrees(lane: str) -> dict:
    """The lane folder's own checked-out branch and the branches of every
    worktree of the same repository, newest listing first. Read only, and it
    never raises: a lane with no repository under it, or a machine with no git,
    hands back nothing at all, so the bar shows no name and offers no list.

    Two folders are tried, in this order. A lane's dir is often a wrapper rather
    than the checkout itself, with the repository one level in, in a child named
    after the wrapper: a wrapper folder holds a same-name checkout beside its
    own siblings. So the lane's own folder is asked first, and the same-name
    child only if that folder is not a checkout. Only ever the same-name child
    and never an arbitrary one: a wrapper may also hold an unrelated reference
    checkout under a different name, and offering its branches as the lane's own
    would be a quiet lie. A wrapper with no same-name checkout under it simply
    has no repository, which is the true answer for it."""
    d = _lane_pwds().get(lane)
    if not d or _lane_server(lane):
        return {"current": "", "names": []}
    hit = _WT_CACHE.get(lane)
    if hit and time.time() - hit[0] < _WT_TTL:
        return hit[1]
    out = None
    try:
        here = Path(d)
        for cand in (here, here / here.name):
            out = _wt_list(cand)
            if out is not None:
                break
    except Exception:
        out = None        # an unusable path: the lane simply offers nothing
    if out is None:
        out = {"current": "", "names": []}
    _WT_CACHE[lane] = (time.time(), out)
    return out


def _seed_state() -> dict:
    """First-ever start: board title and boxes come from seed.json if present
    (the item shape is under "Seeding a board" in docs/install.md); otherwise the
    board starts empty."""
    seed = json.loads(SEED_PATH.read_text()) if SEED_PATH.exists() else {}
    return {
        "title": seed.get("title", "facilitator"),
        # seeded ids are kept as written, and a numeric one is shown as its own
        # card number (ticketNum in card-logic.js). quick notes attach by that
        # number, so a change to how seeded ids are numbered has to be carried
        # into the quick note system as well: card-logic.js quickNoteRef and
        # quickNoteCard (which also settles a seeded 12 against a made m12),
        # _post_quicknote_new and _post_quicknote_attach in this file, and
        # parked/quick-note.js syncQuickNoteChip
        "boxes": [
            {
                "id": it["id"], "bucket": it["bucket"], "title": it["title"],
                "reply": it.get("context", ""),
                "reply_full": it.get("context", ""),
                "reply_short": it.get("context", ""),
                "pending": [], "done": False, "docked": False, "replies": 0,
                "owner": it.get("owner", "facilitator"),
            }
            for it in seed.get("items", [])
        ],
        "inbox": [],          # box ids, FIFO (shared; filtered by lane at claim time)
        "busy": {ow: None for ow in OWNERS},   # box id each agent is composing for
        "claimed": {ow: [] for ow in OWNERS},  # message ids in each current claim
        "busy_ts": {ow: 0.0 for ow in OWNERS},
        # confirmed delivery bookkeeping, one slot per lane beside the claim
        # itself: {box, token, ts, confirmed} for the claim in play, None when
        # the lane holds nothing
        "ack": {ow: None for ow in OWNERS},
        "next_mid": 1,
        "next_bid": 1,
    }


def _backup_state() -> None:
    """A copy of state.json beside it, taken once before the first save that
    adds the revision and the receipts: the way back to the server this file
    replaced is to stop the board and rename the copy over state.json. The
    name is the only thing written down about it; the folder is not."""
    stamp = time.strftime("%Y%m%dT%H%M%S")
    kept = STATE_PATH.with_name(f"state.json.bak-{stamp}")
    try:
        shutil.copy2(STATE_PATH, kept)
    except OSError as e:
        _error("backupfail", reason=e.strerror or type(e).__name__)
        return
    _info("backup", kept=kept.name)


def _load() -> None:
    global _state, _LANE_DIRS, _title_rows
    _LANE_DIRS = _lane_dirs()
    _title_rows = None
    if STATE_PATH.exists():
        _state = json.loads(STATE_PATH.read_text())
        if isinstance(_state, dict) and "rev" not in _state:
            _backup_state()
    else:
        _state = _seed_state()
    for b in _state["boxes"]:  # ages start counting from first sight
        b.setdefault("ts", time.time())
    _migrate()


def _legacy_reply_variants(value: str) -> tuple[str, str]:
    """Reproduce the retired browser split for pre-version-1 saved data only.

    This is deliberately a migration helper, not part of card formatting or a
    fallback for new writes. A --- inside a column-zero backtick fence remains
    content, and only the first outside fence was ever a delimiter.
    """
    text = value or ""
    lines = text.split("\n")

    def clipped(part: list[str]) -> str:
        while part and not part[0].strip():
            part.pop(0)
        while part and not part[-1].strip():
            part.pop()
        return "\n".join(part)

    in_code = False
    for index, line in enumerate(lines):
        if line.startswith("```"):
            in_code = not in_code
            continue
        if not in_code and line.strip() == "---":
            return clipped(lines[:index]), clipped(lines[index + 1:])
    return text, text


def _set_reply_variants(box: dict, full: str, short: str | None = None) -> None:
    """Store explicit full and small-card text; reply stays as a full-text shim."""
    box["reply_full"] = full
    box["reply_short"] = full if short is None else short
    box["reply"] = full


def _row_reply_full(event: dict, legacy: bool) -> str:
    """The full-text variant of one transcript reply row.

    legacy says the row stands before the durable schema marker, which is the
    only thing that may revive the retired --- delimiter. Every reader of a
    reply row goes through here, so /thread and the history count can never
    read the same row two different ways."""
    if "reply_full" in event or "reply_short" in event:
        return event.get("reply_full", event.get("text", ""))
    if legacy:
        return _legacy_reply_variants(event.get("text", ""))[1]
    return event.get("text", "")


def _answered_out(value, owner: str | None = None) -> list | None:
    """One answered batch as a client reads it: the words and the send time of
    each message that reply was given, in the order they were sent, by and
    agent on a message an agent sent for the reader (_sender), and via on one
    sent with dictated words in it (_dictated).

    None is the honest answer for a reply the board recorded nothing for, and an
    empty list is a reply that was handed nothing. Those are different facts and
    a caller may act on either, so they are never folded together. A stored
    entry that is not a message record is dropped rather than guessed at. `owner`
    is the lane of the card, for a waiting title that two cards now share."""
    if not isinstance(value, list):
        return None
    out = []
    for rec in value:
        if not isinstance(rec, dict):
            continue
        ts = rec.get("ts", 0)
        refs = _refs_out(rec, owner=owner)
        out.append({"text": rec.get("text", ""),
                    "ts": ts if isinstance(ts, (int, float)) else 0, **_sender(rec),
                    **_dictated(rec), **({"refs": refs} if refs else {})})
    return out


def _row_reply_meta(event: dict, owner: str | None = None) -> dict:
    """One history page's own identity, completion time and answered batch.

    The identity is the board's name for that reply, so two replies with the
    same words, or two completed in the same second, are still two pages a
    client can tell apart and hold its own state for. The time is when that
    reply was completed, read off the row itself and never off a later note.

    A row written before this feature carries none of it. Its identity and its
    batch are then null, which says the association is unknown, and nothing is
    rebuilt from the rows around it: the transcript records what was said, not
    which messages any one reply was handed."""
    rid = event.get("reply_id")
    ts = event.get("reply_ts", event.get("ts", 0))
    refs = _refs_out(event, "reply_refs", owner)
    return {
        "id": rid if isinstance(rid, str) and rid else None,
        "ts": ts if isinstance(ts, (int, float)) else 0,
        "answered": _answered_out(event.get("answered"), owner),
        # the cards the reply names by [[title]], as they were found when it was
        # written; absent for a page that named none
        **({"refs": refs} if refs else {}),
    }


def _older_replies(box: dict) -> int:
    """How many older pages this card's reply history holds: every final reply
    except the one the card is showing, and never more than the history route
    hands out. A progress note is not a page of the history and never hides the
    reply it was written over.

    This is the count /state sends and GET /history is the list of the same
    thing. One rule decides both: which rows count (final replies only) and
    which one is the page you are on (the card's reply_kind, never a guess made
    by comparing text). So the marks a page draws before it asks and the list
    it walks when it does cannot say different things."""
    count = box.get("full_replies", 0)
    if box.get("reply_kind") == "agent":
        count -= 1     # the newest final reply is the one on the card
    return max(min(count, HISTORY_MAX), 0)


def _is_reply_schema_boundary(event: dict) -> bool:
    """True only for our durable transcript schema marker."""
    try:
        version = int(event.get("version", 0))
    except (TypeError, ValueError):
        return False
    return (event.get("kind") == "schema" and
            event.get("schema") == TRANSCRIPT_REPLY_SCHEMA and
            version >= REPLY_VARIANTS_VERSION)


def _scan_transcript_replies() -> dict:
    """Per card: how many final replies the transcript holds, and what wrote
    the words the card is showing. One pass over the whole file, for the
    one-time count of cards answered before the board kept this itself.

    What wrote the card is the kind of the last row that writes one, in file
    order. Never by matching that row's text against the card, because a
    progress note that repeats the answer under it word for word would then
    read as the answer itself and hide a page that is really there.

    Rows are read the way /thread reads them, so the count a page is told and
    the list it walks are made of the same rows: rows written twice under one
    operation id are one event."""
    found: dict = {}   # box id -> [final replies, kind of the last row that wrote the card]
    seen_ops: set = set()
    try:
        with TRANSCRIPT_PATH.open(errors="replace") as transcript:
            for line in transcript:
                try:
                    event = json.loads(line)
                except (TypeError, ValueError):
                    continue
                if not isinstance(event, dict):
                    continue
                kind = event.get("kind")
                if kind not in ("agent", "note", "progress"):
                    continue
                bid = event.get("box")
                if not isinstance(bid, str):
                    continue
                op = event.get("op")
                if isinstance(op, str) and op:
                    if (kind, op) in seen_ops:
                        continue
                    seen_ops.add((kind, op))
                record = found.setdefault(bid, [0, ""])
                if kind == "agent":
                    record[0] += 1
                record[1] = kind
    except FileNotFoundError:
        pass
    return found


def _ensure_reply_schema_boundary() -> None:
    """Append the v1 transcript boundary exactly once.

    The transcript is append-only. Scanning for the marker makes this safe when
    a process stops between appending it and saving state: the next start sees
    the already-durable marker instead of appending another. The state version
    records that the migration ran, but readers deliberately trust file order.
    """
    found = False
    needs_separator = False
    try:
        with TRANSCRIPT_PATH.open(errors="replace") as transcript:
            for line in transcript:
                try:
                    event = json.loads(line)
                except (TypeError, ValueError):
                    continue
                if isinstance(event, dict) and _is_reply_schema_boundary(event):
                    found = True
                    break
    except FileNotFoundError:
        pass
    try:
        with TRANSCRIPT_PATH.open("rb") as transcript:
            transcript.seek(0, os.SEEK_END)
            if transcript.tell():
                transcript.seek(-1, os.SEEK_END)
                needs_separator = transcript.read(1) != b"\n"
    except FileNotFoundError:
        pass
    if not found or needs_separator:
        marker = {
            "kind": "schema",
            "schema": TRANSCRIPT_REPLY_SCHEMA,
            "version": REPLY_VARIANTS_VERSION,
        }
        with open(TRANSCRIPT_PATH, "a", opener=_private_opener) as transcript:
            # A crash or manual repair may have left a truncated final JSON
            # object with no newline. Separate it before the schema event so
            # the durable boundary is independently parseable and all later
            # appends start on their own records.
            if needs_separator:
                transcript.write("\n")
            if not found:
                transcript.write(json.dumps(marker) + "\n")
            transcript.flush()
            os.fsync(transcript.fileno())
    _state["transcript_reply_variants_version"] = REPLY_VARIANTS_VERSION


def _backfill_rest_stamps() -> None:
    """Give each docked, parked or done card missing its section time the time of
    the latest matching dock, park or done event, and its own ts
    when the transcript holds none. Only a missing stamp is filled and nothing
    else on a card is touched, so a start with every stamp in place reads no
    transcript and changes nothing. Callers hold _lock or run before serving."""
    missing = [(b, flag, stamp)
               for b in _state["boxes"]
               for flag, stamp in (("docked", "docked_ts"), ("parked", "parked_ts"), ("done", "done_ts"))
               if b.get(flag) and not isinstance(b.get(stamp), (int, float))]
    if not missing:
        return
    latest: dict = {}   # (box id, event kind) -> time of the last such row in file order
    try:
        with TRANSCRIPT_PATH.open(errors="replace") as transcript:
            for line in transcript:
                try:
                    event = json.loads(line)
                except (TypeError, ValueError):
                    continue
                if not isinstance(event, dict) or event.get("kind") not in ("dock", "park", "done"):
                    continue
                bid, ts = event.get("box"), event.get("ts")
                if isinstance(bid, str) and isinstance(ts, (int, float)) and not isinstance(ts, bool):
                    latest[(bid, event["kind"])] = ts
    except FileNotFoundError:
        pass
    now = time.time()
    for b, flag, stamp in missing:
        kind = {"docked": "dock", "parked": "park", "done": "done"}[flag]
        b[stamp] = latest.get((b["id"], kind)) or b.get("ts") or now


def _migrate() -> None:
    """Apply each versioned, idempotent upgrade to saved board state."""
    _state.pop("paused", None)   # the pause switch is gone; drop what an older board saved
    _state.pop("end", None)   # the end switch is gone; drop what an older board saved
    _state.setdefault("title", "facilitator")
    # the Bin (2026-10-10): a board from before it has none, and an entry that
    # is not a card is dropped. Its cards stand with the board's own through
    # every upgrade below, so one restored later is as current as the rest, and
    # leave again before the save
    entries = _state.get("bin")
    _state["bin"] = [e for e in (entries if isinstance(entries, list) else [])
                     if isinstance(e, dict) and isinstance(e.get("card"), dict)
                     and isinstance(e["card"].get("id"), str)]
    binned = {id(e["card"]) for e in _state["bin"]}
    _state["boxes"].extend(e["card"] for e in _state["bin"])
    # lanes come from data, not code: the built-in facilitator, the lanes named
    # in run.config.json, the stored project lanes, and any lane a saved card
    # already carries. Registered here, before the per-lane loops below lay out
    # each lane's slots, workspaces and pages
    for ow in _LANE_DIRS:
        _register_owner(ow)
    for p in _state.setdefault("projects", []):
        _register_owner(p["id"])
    for b in _state["boxes"]:
        if b.get("owner"):
            _register_owner(b["owner"])
    # monotonic box-id counter: count-based ids collided after a deletion.
    # it is the source of every card number, so a change to it has to be carried
    # into the quick note system too: card-logic.js quickNoteRef and quickNoteCard
    # (the "card N" / "cN" parser and its lookup), _post_quicknote_new and
    # _post_quicknote_attach in this file (the attach routes) and
    # parked/quick-note.js syncQuickNoteChip (the note chip);
    # _create_box_record lists them in full
    _state.setdefault("next_bid", 1 + max(
        [int(b["id"][1:]) for b in _state["boxes"]
         if b["id"].startswith("m") and b["id"][1:].isdigit()] or [0]))
    for b in _state["boxes"]:
        b.setdefault("owner", "facilitator")
        # Docked is a separate section flag; older cards begin in Doing and
        # old pages still read their usual working/queued/reply machine state.
        b.setdefault("docked", False)
    if not isinstance(_state.get("busy"), dict):  # scalar claim slots -> per-lane maps
        _state["busy"] = {ow: None for ow in OWNERS}
        _state["claimed"] = {ow: [] for ow in OWNERS}
        _state["busy_ts"] = {ow: 0.0 for ow in OWNERS}
    # confirmed delivery (2026-08-25): state written before it existed has no
    # ack map at all, and an empty one reads exactly like no claim in play
    _state.setdefault("ack", {})
    # a third lane appearing in OWNERS gets its claim slots on upgrade
    for slot in ("busy", "claimed", "busy_ts", "ack"):
        if isinstance(_state.get(slot), dict):
            for ow in OWNERS:
                _state[slot].setdefault(ow, [] if slot == "claimed" else (0.0 if slot == "busy_ts" else None))
    _state.setdefault("ever_listened", {})
    # agents started by themselves (2026-11-06): the lanes the operator has
    # listened on, and when the board first ran with agents started by the
    # operator alone (2026-11-09), so cards left waiting from before start no
    # agent. A board that never saved the stamp writes it now, and keeps it from
    # its next save; the stamp of the time agents in a terminal still worked
    # lanes (autostart_since) and their lanes ("terminal") are dropped
    listeners = _state.get("listeners")
    _state["listeners"] = {ow: kind for ow, kind in (listeners.items() if isinstance(listeners, dict) else ())
                           if isinstance(ow, str) and kind == "operator"}
    _state.pop("autostart_since", None)
    if not isinstance(_state.get("agents_since"), (int, float)):
        _state["agents_since"] = time.time()
    # folder trust (2026-11-07): the folders agents the board starts may work in
    # (see "folder trust"). A board that never saved the record trusts every
    # lane's folder it has now, so no project from before is asked again; an
    # entry that is not one is dropped
    kept = _state.get("trusted_folders")
    if not isinstance(kept, list):
        _state["trusted_folders"] = _trust_existing()
    else:
        _state["trusted_folders"] = [e for e in kept if isinstance(e, dict) and isinstance(e.get("dir"), str)
                                     and e["dir"] and e.get("source") in TRUST_SOURCES
                                     and isinstance(e.get("server", ""), str)]
    # the last push that actually worked (2026-09-03): null, like an absent
    # field, means none ever has, which is the truthful reading of older state
    _state.setdefault("push_last_ok", None)
    # the revision and the receipts (2026-09-06): every saved change moves the
    # revision, so a phone can name the reading it holds and be told whether it
    # is current; the receipts are what a command sent again is answered from
    _state.setdefault("rev", 0)
    if not isinstance(_state.get("ops"), dict):
        _state["ops"] = {}
    # workspaces (2026-08-09): each lane gets at least one, a named collection
    # of chats aimed at a goal, with a task list the human and agent both edit
    ws = _state.setdefault("workspaces", {})
    for ow in OWNERS:
        if not ws.get(ow):
            started = min([b.get("ts", time.time()) for b in _state["boxes"]
                           if b.get("owner") == ow] or [time.time()])
            ws[ow] = [{"id": "w1", "name": "main", "started": started,
                       "goal": "", "tasks": [], "current": None}]
    _state.setdefault("next_tid", 1)
    # view pages (2026-09-10): each project's own ordered list of the
    # environments it can be looked at in. This is a view record and nothing
    # more: it holds no cards, no chats and no tasks, and it is deliberately
    # separate from the workspaces above, which carry a goal and a task list
    # and are what the cards are filed under.
    # Only a project with no key at all is given its opening board page. An
    # empty list is a project whose pages were all removed by hand, and it is
    # left empty, so a deleted page cannot come back on the next reading
    pages = _state.setdefault("pages", {})
    for ow in OWNERS:
        if ow not in pages:
            pages[ow] = [_page_record("pg1", "board")]
    # never reused, like the box counter: a page id that has been deleted does
    # not come back on a later page and take a stale selection with it
    _state.setdefault("next_pgid", 1 + max(
        [int(p["id"][2:]) for lst in pages.values() if isinstance(lst, list) for p in lst
         if isinstance(p, dict) and str(p.get("id", "")).startswith("pg")
         and str(p["id"])[2:].isdigit()] or [0]))
    # the project tab bar (2026-09-02): which tabs are shown and in what order
    # is one board-wide record, not one browser's own. An empty order is a
    # board that has never had one written, and every page then falls back to
    # the natural lane order it always used
    if not isinstance(_state.get("tabs"), dict):
        _state["tabs"] = {}
    for field in ("order", "closed"):
        if not isinstance(_state["tabs"].get(field), list):
            _state["tabs"][field] = []
    # the onboarding's sample project (2026-10-23) is marked sample on its
    # record and never listed or opened. a board from before the mark holds the
    # lane the onboarding opened on the sample's folder, marked here once; a
    # lane opened on that folder by hand after this is an ordinary project
    if _state.get("sample_flag_version", 0) < SAMPLE_FLAG_VERSION:
        folder = _sample_folder()
        for p in _state["projects"]:
            if isinstance(p, dict) and not p.get("server") and p.get("dir") == folder:
                p["sample"] = True
        _state["sample_flag_version"] = SAMPLE_FLAG_VERSION
    for b in _state["boxes"]:
        b.setdefault("ws", ws[b.get("owner", "facilitator")][0]["id"])
        b.setdefault("task", None)
        b.setdefault("agent_ts", 0)
        # how many of this card's replies have been read (2026-09-02): a board
        # record, so opening a card on the phone marks it read on the board
        b.setdefault("seen", 0)
        # the ready-to-test marker (2026-09-21): a durable per-card flag the
        # agent sets once a delivered change is actually available for the
        # reader to try. Cards written before it default off.
        b.setdefault("testing", False)
        # the crease a ticket kept once that marker was lowered (2026-09-27) is
        # retired: the fold leaves no mark. Cards saved while it lived carry a
        # creased flag nothing reads, so it is dropped here.
        b.pop("creased", None)
    # the card state machine (2026-08-26): boxes written before it carry the
    # old scattered flags. bg and bg_ts collapse into the working flag; a
    # fresh heartbeat keeps its green (deferred if a turn was recorded under
    # the flag), a dead flag hands a recorded turn over now, and everything
    # else lands where it rests. ball_due dies here; ball stays as the
    # machine's turn register.
    # The lane rule (2026-10-20) retired the card's own heartbeat: hb, the
    # time of its last /ping, becomes the flag. One pinged within the 75
    # seconds that heartbeat allowed is still on, and its lane keeps it green
    # from here (_lane_in_touch); one gone quiet was out of green already, or
    # would have been at the first reading, so it comes back off
    for b in _state["boxes"]:
        b.setdefault("ball", "you")
        if "hb" in b or "state" not in b:
            hb = b.pop("hb", b.get("bg_ts", 0) if b.get("bg") else 0)
            b["flag"] = bool(hb) and time.time() - hb < 75.0
        if "state" not in b:
            if b["flag"]:
                b["state"] = "deferred" if b.get("ball_due") else "working"
            else:
                if b.get("ball_due"):
                    b["ball"] = "you"
                b["state"] = _rest(b)
        b.setdefault("flag", False)
        for k in ("ball_due", "bg", "bg_ts"):
            b.pop(k, None)
    # Reply variants (2026-09-01) are a one-time data representation migration.
    # A box that already has either explicit field is new-schema data even when
    # a top-level marker is absent, as happens for a fresh seed or a partially
    # migrated state. Only a genuine legacy box with neither field is split.
    if _state.get("reply_variants_version", 0) < REPLY_VARIANTS_VERSION:
        for b in _state["boxes"]:
            if "reply_full" in b or "reply_short" in b:
                full = b.get("reply_full", b.get("reply", ""))
                short = b.get("reply_short", full)
            else:
                short, full = _legacy_reply_variants(b.get("reply", ""))
            _set_reply_variants(b, full, short)
        _state["reply_variants_version"] = REPLY_VARIANTS_VERSION
    else:
        # Versioned state should already have both fields. Defaults make a box
        # manually added by an older helper safe without reviving the delimiter.
        for b in _state["boxes"]:
            full = b.get("reply_full", b.get("reply", ""))
            _set_reply_variants(b, full, b.get("reply_short", full))
    # The old first-pass timestamp cutoff was not a stable schema boundary.
    # Drop it and append a file-order marker after every pre-v1 transcript row.
    _state.pop("reply_variants_migrated_at", None)
    _ensure_reply_schema_boundary()
    # Older replies (2026-09-10): the card carries its own count of final
    # replies, so a page can draw the history arrows in the frame the card
    # appears in rather than after reading the transcript. reply_kind says what
    # wrote the text the card is showing, which is what decides whether the
    # newest final reply is the page you are on or a page behind you.
    # Cards answered before this are counted once, from the transcript, and
    # their reply_kind is the kind of the last row that wrote them, in file
    # order, which is the same thing the routes record from here on.
    if _state.get("history_counts_version", 0) < HISTORY_COUNTS_VERSION:
        counted = _scan_transcript_replies()
        for b in _state["boxes"]:
            count, kind = counted.get(b["id"], (0, ""))
            b["full_replies"] = count
            b["reply_kind"] = kind
        _state["history_counts_version"] = HISTORY_COUNTS_VERSION
    else:
        # a box added by an older helper or by hand carries neither field, and
        # no older page can be walked on a card the board knows no replies of
        for b in _state["boxes"]:
            b.setdefault("full_replies", 0)
            b.setdefault("reply_kind", "")
    # Answered batches (2026-09-11): the messages one completed reply was given,
    # kept beside the reply itself. None of it can be worked out after the fact,
    # so every card answered before now starts with the association unknown and
    # keeps it until that card is answered again. The box a card draws over its
    # answer is only ever filled from a batch the board itself recorded.
    #   handed     the messages the claim in force handed over, written whole by
    #              each claim and emptied when that claim is let go
    #   batch      what the progress notes on the way have already consumed
    #              toward the completed reply still to come. Since /note was
    #              removed only a saved card holds one between replies
    #   batch_gap  a hand-over reached the agent that this board has no record
    #              of, so the batch cannot be stated and the reply that follows
    #              says unknown rather than offering a part of itself as the
    #              whole. It is cleared by that reply, and the card records
    #              exactly from there on
    #   answered   what the last completed reply was given: a list, or None for
    #              unknown. An empty list is a reply that was handed nothing,
    #              which is a different fact and stays one. It is never capped
    #              or trimmed, however many messages one answer covers
    #   reply_id   that reply's own name, unique for the life of the board, so
    #              repeated words and one second holding two replies still name
    #              two pages
    #   reply_ts   when it was completed. agent_ts moves on progress notes too,
    #              so it cannot mean this and is left alone
    if _state.get("answered_batches_version", 0) < ANSWERED_BATCH_VERSION:
        for b in _state["boxes"]:
            b["handed"] = []
            b["batch"] = []
            # a claim, or a note's worth of messages, may already stand behind
            # the answer this card is about to be given, and nothing durable
            # says which messages those were: the first completed reply from
            # here says unknown, and every one after it is exact
            b["batch_gap"] = True
            b["answered"] = None
            b["reply_id"] = ""
            b["reply_ts"] = 0
        _state["answered_batches_version"] = ANSWERED_BATCH_VERSION
    else:
        # a box added by an older helper or by hand starts recorded and empty:
        # nothing has ever been handed over on it, and no claim of its own can
        # have stood across the upgrade
        for b in _state["boxes"]:
            b.setdefault("handed", [])
            b.setdefault("batch", [])
            b.setdefault("batch_gap", False)
            if not isinstance(b.get("answered"), list):
                b["answered"] = None
            b.setdefault("reply_id", "")
            b.setdefault("reply_ts", 0)
    _state.setdefault("next_reply_id", 1)
    # quick notes (2026-09-26): the person's jotted notes, each standing alone or
    # attached to one card. a board from before them simply has none, and the
    # id counter is never reused, like the box and page counters, so a stale
    # page holding a deleted note's id can never land on a newer note
    if not isinstance(_state.get("quicknotes"), list):
        _state["quicknotes"] = []
    _state.setdefault("next_qnid", 1 + max(
        [int(n["id"][2:]) for n in _state["quicknotes"]
         if isinstance(n, dict) and str(n.get("id", "")).startswith("qn")
         and str(n["id"])[2:].isdigit()] or [0]))
    # when each deferred or done card was put there, for the Deferred and Done
    # tabs to list by: cards saved before the board stamped them are filled once
    # from the transcript and from then on the routes keep the stamps
    _backfill_rest_stamps()
    # when each card was made and last changed (2026-10-19): kept on the card
    # from now on. cards saved before, in the Bin as well, are given both once
    # from the transcript and from then on _log keeps them
    _backfill_card_times()
    # a reminder's post waiting among a card's messages (2026-11-06): moved to
    # the card's reminder queue, where a reminder that goes off waits now
    _move_reminder_posts()
    _state["boxes"] = [b for b in _state["boxes"] if id(b) not in binned]
    # a green card is in Doing (2026-11-10, _lit): a board saved while a card
    # sat green in Done, Docked or Deferred, as one could before the rule,
    # starts with that card in Doing, each move written down like a move by
    # hand. Nothing else on the card changes, and the Bin is not looked at
    for b in _state["boxes"]:
        _lit(b, False)
    _save()


# the exact bytes of the last state.json this process durably wrote, kept so a
# save that fails can put memory back to what the disk holds. None until the
# first durable write of this run, which is the migration's own save
_last_durable: str | None = None
# the revision those bytes hold. The pages' live line names this one and never
# _state's own, which a save moves before its file is written and puts back if
# the write fails, so the line never names a revision the disk does not hold
_committed_rev = 0
# ---- what waits for the commit ----------------------------------------------------
# A mutation is one held stretch of _lock: change the state, note the events,
# save. Two kinds of thing must not happen before the save has installed the
# new file, because a save can fail and the state then goes back: the
# transcript row, log line and reminder history row of each event, and the
# push that tells a phone a card turned to the person. Both are queued here by
# the routes and helpers and written or started by _save once the rename has
# succeeded; a failed save drops them. So the transcript and the reminder
# history never present a rolled-back change as history, the log never says a
# rolled-back event happened, and no phone is woken for a reply the board does
# not have.
_transcript_due: list = []   # (event row, kind, box, chars, log fields), under _lock
_push_due: list = []         # box ids whose turn is to be pushed once the save lands, under _lock
_magic_sweep_due: list = []  # card ids whose older magic box files go once the save lands, under _lock
_history_due: list = []      # reminder history rows (see reminder history), under _lock


def _side_effect_failure(kind: str, box: str = "", **fields) -> None:
    """Record a post-commit failure when logging itself still works. Nothing
    after the state-file rename may raise back into the request and make an
    installed mutation look refused."""
    try:
        _error(kind, box, **fields)
    except Exception:
        pass


def _commit_side_effects() -> None:
    """After a successful rename: append the queued transcript rows in one
    open, write their log lines, and start the pushes. The state is already
    installed, so a transcript that cannot be appended is written down as its
    own failure and never fails the save; the state stays the source of truth
    and the transcript is the record that follows it."""
    global _transcript_due, _push_due, _magic_sweep_due, _history_due
    due, _transcript_due = _transcript_due, []
    pushes, _push_due = _push_due, []
    swept, _magic_sweep_due = _magic_sweep_due, []
    history, _history_due = _history_due, []
    if due:
        try:
            # Encode the batch before opening the file. A malformed internal
            # event then appends none of the batch instead of a prefix of it.
            encoded = "".join(json.dumps(event) + "\n"
                              for event, _kind, _box, _chars, _fields in due)
            with open(TRANSCRIPT_PATH, "a", opener=_private_opener) as f:
                f.write(encoded)
        except Exception as e:
            _side_effect_failure("transcriptfail", rows=len(due),
                                 reason=getattr(e, "strerror", None) or type(e).__name__)
        # the titles each card has had, once they have been read (see checked titles)
        if _title_rows is not None and _title_rows[0] == TRANSCRIPT_PATH:
            for event, kind, _box, _chars, _fields in due:
                if kind in ("title", "create"):
                    _note_title_row(_title_rows[1], event)
        for _event, kind, box, chars, fields in due:
            try:
                _info(kind, box, chars=chars, **fields)
            except Exception as e:
                _side_effect_failure("logfail", box, event=kind,
                                     reason=type(e).__name__)
    # the reminder history follows the state as the transcript does
    if history:
        try:
            _history_write(history)
        except Exception as e:
            _side_effect_failure("historyfail", rows=len(history),
                                 reason=getattr(e, "strerror", None) or type(e).__name__)
    for bid in pushes:
        try:
            threading.Thread(target=_push_turn, args=(bid,), daemon=True).start()
        except Exception as e:
            _side_effect_failure("pushfail", bid, reason=type(e).__name__)
    for bid in swept:
        try:
            _magic_sweep(bid)
        except Exception as e:
            _side_effect_failure("magicsweepfail", bid, reason=type(e).__name__)
    # the search index reads what this save installed, on its own thread
    if _card_search is not None:
        try:
            _card_search.wake()
        except Exception as e:
            _side_effect_failure("searchwakefail", reason=type(e).__name__)


def _discard_side_effects() -> None:
    """After a failed save: what was queued belongs to changes the board has
    just taken back, so none of it is written or sent."""
    _transcript_due.clear()
    _push_due.clear()
    _magic_sweep_due.clear()
    _history_due.clear()


def _restore_last_durable() -> None:
    """Put _state back to the last bytes that reached the disk, and everything
    that lives beside the state back in step with it. Callers hold _lock.
    After this, memory and disk agree again, so a command whose save failed
    did not happen: its retry re-applies from scratch, its receipt is not there
    to answer from, its transcript row and push are dropped, and a lane it
    registered is forgotten. Before the first durable write there is nothing
    to go back to, and the failing start is left to stop."""
    _discard_side_effects()
    if _last_durable is not None:
        restored = json.loads(_last_durable)
        _state.clear()
        _state.update(restored)
        _sync_owner_registries()


def _durable_fsync(fd: int) -> None:
    """Push a file's bytes as far toward the platter as the platform allows.
    On macOS a plain fsync only hands the bytes to the drive, which may still
    reorder them across a power cut; F_FULLFSYNC is the call that waits for the
    drive to actually persist them. Where that control is missing this is an
    ordinary fsync, which is the honest most other platforms give."""
    full = getattr(fcntl, "F_FULLFSYNC", None)
    if full is not None:
        try:
            fcntl.fcntl(fd, full)
            return
        except OSError:
            pass   # not offered on this filesystem; fall back to the ordinary flush
    os.fsync(fd)


def _save() -> None:
    """The board to disk: a temp file beside it, then one rename, so a reader
    never sees half a state, and so a save that cannot finish leaves the last
    good file exactly as it was.

    A failure here used to leave the lock and the whole POST dispatch with no
    answer ever written, so the page's fetch hung until the socket closed. Now
    it says which step failed, puts memory back to what the disk holds, and
    raises itself, and the dispatch answers 500. Putting memory back is what
    keeps the board's memory from ever running ahead of its file: a command
    whose save failed did not happen, so its retry re-applies honestly and its
    receipt is not left behind to answer a repeat from. The reason is the
    operating system's own word for it and never the name of the file it could
    not write: a log line is not the place for a path.

    Every save is a new revision of the board, and the effect, the receipt of
    the command that made it and the revision number are one serialization, so
    a reader or a restart sees all three or none. The revision only advances
    once the rename has installed the new file; a save that fails puts it back.

    What a successful save proves, exactly: the new file's bytes were flushed
    (F_FULLFSYNC where the platform offers it, an ordinary fsync elsewhere) and
    the rename installed it, so a crash after the rename keeps the new state, a
    crash before it the old, and there is no half file either way. The folder
    entry is flushed afterwards on a best effort: a folder that cannot be
    flushed does not undo the commit, since the rename has already happened and
    going back to old memory then would lie about the file that is installed,
    but it is written down as a syncfail line rather than passed over. None of
    this certifies a hardware power cut; it is as far as the calls reach.

    Every save that lands rings: the committed revision moves and _notify
    wakes the agents' long polls and the pages' live lines (GET /events), so
    no route has to remember to ring after its save."""
    global _last_durable, _committed_rev
    _state["rev"] = int(_state.get("rev", 0)) + 1
    payload = json.dumps(_state, indent=1)
    tmp = STATE_PATH.with_suffix(".tmp")
    try:
        with open(tmp, "w", opener=_private_opener) as f:
            f.write(payload)
            f.flush()
            _durable_fsync(f.fileno())
    except OSError as e:
        _restore_last_durable()   # nothing was installed; memory goes back to the file
        _error("savefail", step="write", reason=e.strerror or type(e).__name__)
        raise SaveFailed("write") from e
    try:
        os.replace(tmp, STATE_PATH)
    except OSError as e:
        tmp.unlink(missing_ok=True)
        _restore_last_durable()   # the rename did not happen; the old file still stands
        _error("savefail", step="replace", reason=e.strerror or type(e).__name__)
        raise SaveFailed("replace") from e
    # the new file is installed: this is the commit point, and nothing past it
    # may undo the save, so the folder sync that follows never fails it. It is
    # not silent either: a folder that cannot be flushed is a durability gap
    # worth a line, even though the commit stands
    _last_durable = payload
    _committed_rev = _state["rev"]
    _notify()
    try:
        fd = os.open(STATE_PATH.parent, os.O_RDONLY)
        try:
            _durable_fsync(fd)
        finally:
            os.close(fd)
    except OSError as e:
        _side_effect_failure("syncfail", step="folder",
                             reason=e.strerror or type(e).__name__)
    _commit_side_effects()


def _log(kind: str, box: str, text: str, log_fields: dict | None = None,
         log_box: str | None = None, **fields) -> None:
    """One board event: the transcript keeps it whole, text and all, because the
    transcript is the discussion's durable record. The log gets the same event
    without the text, only its length, since GET /log hands the log to any
    caller on this machine and what was said is not its business. log_fields
    carries what is safe to write down beside it and never reaches the
    transcript row, and log_box, when given, is the line's box in place of the
    row's, for an event whose box is a name.

    Nothing is written here. The row and the log line are held until the save
    that follows has installed the new state file, and are dropped if it does
    not, so neither the transcript nor the log can say that something happened
    which the board then rolled back. Every caller holds _lock and saves in the
    same held stretch; the save is what writes these out.

    Every row about a card comes through here, so this is also where the card's
    own made and changed times move (see card properties)."""
    event = {"ts": time.time(), "kind": kind, "box": box, "text": text}
    event.update(fields)
    _note_card_change(box, kind, event["ts"])
    _transcript_due.append((event, kind, box if log_box is None else log_box,
                            len(str(text or "")), dict(log_fields or {})))


# the window in which a page holds its own write on top of the server's answer,
# TAB_HOLD and SEEN_HOLD in card-logic.js. A second write landing inside it is
# one the losing page never sees, which is the whole reason it is invisible
OVERWRITE_HOLD = 3.0
_last_change: dict = {}   # (record, box, field) -> when that record last changed


def _overwrite(record: str, box: str, field: str, before, after) -> None:
    """A write that changed a record another write had only just changed.

    In memory and never in state.json, because this is diagnosis and must not
    add a write to the write it is diagnosing. Neither route carries any device
    identity, so the line cannot honestly say who lost: it says that a second
    write landed inside the hold window, what it changed, and how far apart the
    two were."""
    if before == after:
        return          # nothing was overwritten; the same record written twice
    now = time.time()
    was = _last_change.get((record, box, field))
    if was is not None and now - was < OVERWRITE_HOLD:
        _info("overwrite", box, record=record, field=field, ms=round((now - was) * 1000))
    _last_change[(record, box, field)] = now


def _box(bid: str) -> dict | None:
    return next((b for b in _state["boxes"] if b["id"] == bid), None)


def _box_has_content(box: dict) -> bool:
    """The persisted conversation test used by every destructive close path.
    What was said in the card's widget counts: wrev moves with every message
    and answer in it. So does a reminder that went off and waits for the
    card's agent."""
    return (box.get("replies", 0) > 0 or
            bool((box.get("reply") or "").strip()) or
            bool(box.get("pending")) or
            bool(box.get("widget_pending")) or
            bool(box.get("reminder_pending")) or
            bool((box.get("magic") or {}).get("wrev")))


def _stamp_rest(box: dict, now: float) -> None:
    """Keep docked_ts, parked_ts and done_ts in step with their flags: a stamp
    is written the moment its flag turns on, kept while the flag stays on, and
    dropped when it turns off. Docked, Deferred and Done list by these times.
    Callers hold _lock, change the flags first and save after."""
    for flag, stamp in (("docked", "docked_ts"), ("parked", "parked_ts"), ("done", "done_ts")):
        if box.get(flag):
            box.setdefault(stamp, now)
        else:
            box.pop(stamp, None)


def _mark_box_done(box: dict) -> str:
    box["done"] = True
    box["docked"] = False
    box["parked"] = False
    box["testing"] = False   # a closed card is not awaiting a test
    _stamp_rest(box, time.time())
    _log("done", box["id"], "")
    return "done"


def _remove_empty_meta_box(box: dict) -> str:
    """Remove one already-validated empty meta card. Caller holds _lock."""
    bid = box["id"]
    _state["boxes"].remove(box)
    if bid in _state["inbox"]:
        _state["inbox"].remove(bid)
    ow = box.get("owner", "facilitator")
    if _state["busy"][ow] == bid:
        _state["busy"][ow] = None
        _state["claimed"][ow] = []
    # a quick note attached to the card that is going stands alone again,
    # rather than naming a card the board no longer has. with the quick note
    # hidden the stored notes are left exactly as they are
    if QUICK_NOTES_ON:
        for note in _state.get("quicknotes", []):
            if note.get("card") == bid:
                note["card"] = None
    # its links go with it, both ways, what waits on its work is told, and
    # its own reminders end with it
    _drop_links(box)
    _followups_orphaned(box)
    _history_gone_with(box)
    # its magic box goes with it, once the save that removes the card lands
    if box.get("magic"):
        _magic_sweep_due.append(bid)
    _log("delete", bid, box["title"])
    return "deleted"


def _close_box(box: dict) -> str:
    """Close from current state; only an empty meta card may be destroyed."""
    if box["bucket"] != "meta" or _box_has_content(box):
        return _mark_box_done(box)
    return _remove_empty_meta_box(box)


# ---- the Bin ------------------------------------------------------------------
# The garbage can beside a ticket on the Mac board moves the card into the Bin:
# _state["bin"], newest first, each entry {card, ts, at}, where card is the
# card's whole record, ts when it went in and at its place in _state["boxes"].
# A card in the Bin is in no lane, queue or claim, so no agent is handed it and
# no reading (/state, /m/state, /wait, /fresh, /unread) can show it. Its thread
# stays in the transcript, its attachments in the uploads folder and its magic
# box in MAGIC_DIR, so a restore brings it back whole, where it was. After
# BIN_KEEP_DAYS it is deleted for good: checked when the board starts and every
# BIN_CHECK_EVERY seconds after.
BIN_KEEP_DAYS = 30
BIN_KEEP = BIN_KEEP_DAYS * 86400
BIN_CHECK_EVERY = 86400


def _bin_entries() -> list:
    """The Bin's entries, the list itself; a missing or malformed one reads empty."""
    entries = _state.get("bin")
    if not isinstance(entries, list):
        entries = _state["bin"] = []
    return entries


def _binned(bid: str) -> dict | None:
    return next((e for e in _bin_entries() if e["card"]["id"] == bid), None)


def _bin_box(box: dict) -> None:
    """Move one card from the board into the Bin. Its queued messages stay on
    it, unanswered; a claim held on it is let go without consuming them, so the
    agent holding it gets no answer through it and the messages are waiting
    again when it comes back. Caller holds _lock and saves."""
    bid = box["id"]
    at = _state["boxes"].index(box)
    _state["boxes"].remove(box)
    if bid in _state["inbox"]:
        _state["inbox"].remove(bid)
    ow = box.get("owner", "facilitator")
    if _state["busy"].get(ow) == bid:
        _state["busy"][ow] = None
        _state["claimed"][ow] = []
        _state["ack"][ow] = None
    # a move its agent asked for while it answered goes with the claim: the
    # Bin is a move of its own, and a restored card is back in its own section
    box.pop("move_after", None)
    _bin_entries().insert(0, {"card": box, "ts": time.time(), "at": at})
    _log("bin", bid, box["title"])


def _restore_binned(entry: dict) -> dict:
    """Put one card from the Bin back on the board as it was, in its own place
    and section; queued messages go back on its lane's queue. Caller holds
    _lock and saves."""
    _bin_entries().remove(entry)
    card = entry["card"]
    at = entry.get("at")
    at = at if isinstance(at, int) and 0 <= at <= len(_state["boxes"]) else len(_state["boxes"])
    _register_owner(card.get("owner", "facilitator"))
    _state["boxes"].insert(at, card)
    if _waiting(card) and card["id"] not in _state["inbox"]:
        _state["inbox"].append(card["id"])
    _log("restore", card["id"], card["title"])
    # a card in the Bin is green nowhere; one that comes back under a live
    # flag turns green here, and a green card is in Doing (_lit)
    _lit(card, False)
    _connect_waiting(card)
    return card


def _bin_expire(now: float | None = None) -> list:
    """Delete for good every card that has been in the Bin BIN_KEEP_DAYS or
    more: its record, its quick note link, its links to and from other cards
    and, once the save lands, its magic box's files. Answers the ids it
    deleted. Caller holds _lock and saves."""
    now = time.time() if now is None else now
    entries = _bin_entries()
    gone = [e for e in entries if now - e.get("ts", now) >= BIN_KEEP]
    for e in gone:
        entries.remove(e)
        card = e["card"]
        for note in _state.get("quicknotes", []):
            if note.get("card") == card["id"]:
                note["card"] = None
        _drop_links(card)
        _followups_orphaned(card)
        _history_gone_with(card)
        if card.get("magic"):
            _magic_sweep_due.append(card["id"])
        _log("expire", card["id"], card.get("title", ""))
    return [e["card"]["id"] for e in gone]


def _bin_clock() -> None:
    """The Bin's daily check, for a board that stays up for days."""
    while not _STOPPING.wait(BIN_CHECK_EVERY):
        with _lock:
            if _bin_expire():
                _save()


def _section_name(card: dict) -> str:
    """The section a card sits in, as the Bin and the links name it."""
    return ("done" if card.get("done") else "deferred" if card.get("parked")
            else "docked" if card.get("docked") else "doing")


# ---- links between cards ------------------------------------------------------
# An agent links two related cards by their ids, which never change, so a
# rename or a move between sections changes nothing here: titles and sections
# are read when the links are asked for. Each link is kept on the card it starts
# from, box["links"], oldest first, as {to, ts, agent}: the card it points at,
# when it was made and the agent that made it, and a kind, only on a link that has
# one: "continues" when the card goes on from the card it points at, "split" when
# it was split from that card and "merge" when it was folded into it. A link with
# no kind is a plain related one; a kind written later for the same pair is added
# to it (_add_link), and a kind a link has stays. A card never linked carries no
# field at all, so a board saved before links reads exactly as it was. The links
# pointing at a card are found by reading every card's own, so nothing is kept
# twice and the two ways cannot disagree. A card in the Bin keeps its links and
# brings them back on a restore, though no reading shows them meanwhile; a card
# deleted for good takes every link to and from it along.
LINK_KINDS = ("continues", "split", "merge")


def _link_kind(link: dict) -> str | None:
    """The kind a stored link has, None for a plain one or one whose kind is not
    one of LINK_KINDS."""
    kind = link.get("kind") if isinstance(link, dict) else None
    return kind if kind in LINK_KINDS else None


def _card_links(card: dict) -> list:
    """One card's own links; a missing or malformed list reads empty."""
    links = card.get("links")
    if not isinstance(links, list):
        return []
    return [l for l in links if isinstance(l, dict) and isinstance(l.get("to"), str)]


def _set_links(card: dict, links: list) -> None:
    """Keep a card's links, dropping the field once none are left."""
    if links:
        card["links"] = links
    else:
        card.pop("links", None)


def _add_link(card: dict, dst: str, agent: str, ts: float, kind: str | None = None) -> dict | None:
    """Keep a link from one card to the card with id dst and queue its row.
    Answers the link made, or None when the card already links to dst: one
    link is kept however often it is made. A kind (LINK_KINDS) is kept with the
    link; one that is made again with a kind, while it has none, is given that
    kind (the row is queued again, with the kind) and answered as it now stands,
    and one that has a kind keeps it. Caller holds _lock, has checked that both
    cards are on the board and saves."""
    kind = kind if kind in LINK_KINDS else None
    links = _card_links(card)
    kept = next((l for l in links if l["to"] == dst), None)
    if kept is not None:
        if kind is None or _link_kind(kept):
            return None
        kept["kind"] = kind
        _log("link", card["id"], "", log_fields={"to": dst, "link_kind": kind}, to=dst, agent=agent, link_kind=kind)
        return kept
    made = {"to": dst, "ts": ts, "agent": agent, **({"kind": kind} if kind else {})}
    _set_links(card, links + [made])
    _log("link", card["id"], "", log_fields={"to": dst, **({"link_kind": kind} if kind else {})},
         to=dst, agent=agent, **({"link_kind": kind} if kind else {}))
    return made


# ---- cards named in messages --------------------------------------------------------
# A message or a reply that holds [[the exact title of a card]] names that card.
# The title is looked up once, when the words reach the board, and the card's id
# is kept with the words as refs, {title: id}: a message, a reply and a
# transcript row each carry their own, so a card renamed afterwards, or a title
# given to another card, changes nothing about what was written. The pages draw
# a title that has an entry in refs as a link to that card, reading the title the
# card has now off their own reading of the board, so a rename shows wherever the
# card is named (card-logic.js, cardTitleNow), and every other [[...]] as the
# characters it was typed as. Each named card is also linked to,
# from the card the words are on, by the link store above, with the agent that
# wrote them (empty for the reader's own words). What counts as a title written
# out is card-markdown.js's reading, line by line: not in a fenced or indented
# block of code, not in a code span, and not behind a backslash.
#
# A title that is not the exact title of a card on the board, in the Bin or deleted,
# is a waiting one: it is kept in refs with the id "" (a title that begins or ends
# in a space is not, since no card is named so), and the pages draw it fainter and
# open nothing. The card the words are on remembers the title in box["waiting"],
# {title: agent}, small and absent until a card has one. A waiting id is read
# against the board whenever refs are handed out (_refs_live), so the title is a
# link as soon as a card on the board has it and waits again when none does. And
# whenever a card comes to hold a title (created with it, named or renamed to it,
# restored from the Bin) every card that remembers it is linked to that card
# (_connect_waiting), once, as for a card that was there to begin with.
#
# A title written directly after continues::, split from:: or merged into:: (the
# word, two colons, any spaces, then the title in [[ ]]) is named all the same,
# and its link also keeps how the cards follow one another, as the kind
# "continues", "split" or "merge" (LINK_KINDS). The line is written on the later
# card and names the earlier one, so the link runs from the card the words are on
# to the card named: continues:: [[A]] on B, B continues A; split from:: [[A]] on
# B, B split from A; merged into:: [[C]] on A, A merged into C. The word has to
# start where no letter or digit stands before it, and may be written in any
# case. Only the one title directly after the colons takes the kind, in the same
# places a title is read (_card_ref_titles). A title written after two of the
# forms in some words takes the kind of the first. A link the card already has to
# the card named, with no kind, is given the kind, and a link that has one keeps
# it. A waiting title keeps its kind beside it, in box["waiting_kinds"], for the
# link made when a card has the title. The pages draw the three forms as one short
# line in parentheses, "(Continued from Title.)", "(Split from Title.)" or "(Merged
# into Title.)", the title drawn as any other is (card-markdown.js).
#
# new:: before a title, written the same way, says the title is a card still to
# be made: it is named all the same, as a waiting title until a card has it, and
# is not checked against the board's titles (see checked titles below). It is no
# kind and keeps none; a title a card already has links as any other. The pages
# draw the title alone for new::, with the word and the colons left out.
CARD_REFS_MAX = 20        # distinct titles looked up in one message or reply
WAITING_MAX = 100         # titles one card remembers as waiting; the oldest go first
_CARD_REF = re.compile(r"\[\[([^\[\]\n]+)\]\]")
_CARD_REF_ESCAPABLE = "\\`*_[]{}()#+-.!~|"
_CARD_REF_FENCE = re.compile(r"^[ \t]*(`{3,}|~{3,})(.*)$")
_CARD_REF_LIST = re.compile(r"^[\t ]*(?:[-+*]|\d+[.)])[\t ]+")
# the three forms and new::, the word and its colons directly before a title
# (re.ASCII keeps the case folding to the letters a-z, as the page's reading does)
_CARD_REF_FORM = re.compile(r"(continues|split[ \t]+from|merged[ \t]+into|new)::[ \t]*\[\[([^\[\]\n]+)\]\]",
                            re.IGNORECASE | re.ASCII)
_CARD_REF_FORM_KINDS = {"continues": "continues", "split": "split", "merged": "merge", "new": None}


def _card_ref_titles(text: str, limit: int = CARD_REFS_MAX) -> list:
    """The distinct titles written inside [[ ]] in some words, in the order they
    first appear and no more than limit of them, left out where the pages draw
    no link: inside a fenced block (the opening line may sit in a quote), an
    indented block, a code span, or behind a backslash."""
    return _card_ref_scan(text, limit)[0]


def _card_ref_kinds(*texts: str) -> dict:
    """{title: kind} for each title written directly after continues::, split
    from:: or merged into:: in some words, where the title is read at all
    (_card_ref_titles). The first form a title is written after is its kind."""
    kinds: dict = {}
    for text in texts:
        for title, kind in _card_ref_scan(text, CARD_REFS_MAX)[1].items():
            kinds.setdefault(title, kind)
    return kinds


def _card_ref_new(*texts: str) -> set:
    """The titles written directly after new:: in some words, where the title is
    read at all (_card_ref_titles): the ones marked as cards still to be made."""
    marked: set = set()
    for text in texts:
        marked |= _card_ref_scan(text, CARD_REFS_MAX)[2]
    return marked


def _card_ref_scan(text: str, limit: int) -> tuple:
    """(titles, kinds, marked): the distinct titles written inside [[ ]] in the
    words (_card_ref_titles), for each one written directly after one of the
    three forms its kind (_card_ref_kinds), and the ones written directly after
    new:: (_card_ref_new)."""
    titles: list = []
    kinds: dict = {}
    marked: set = set()
    if "[[" not in str(text or ""):
        return titles, kinds, marked
    fence = None             # the fence character and length that ends the block
    prev_blank, in_code, in_list = True, False, False
    for raw in str(text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = re.sub(r"^(?:[ \t]*>)+[ \t]?", "", raw)
        if fence is not None:
            if re.fullmatch(r"[ \t]*" + re.escape(fence[0]) + "{" + str(fence[1]) + r",}[ \t]*", line):
                fence = None
            continue
        opened = _CARD_REF_FENCE.match(line)
        if opened and not (opened.group(1)[0] == "`" and "`" in opened.group(2)):
            fence = (opened.group(1)[0], len(opened.group(1)))
            prev_blank = in_code = False
            continue
        if not line.strip():
            prev_blank = True
            continue
        indented = line.startswith(("    ", "\t"))
        if _CARD_REF_LIST.match(line):
            in_list = True
        elif not indented:
            in_list = False
        code = indented and not in_list and (prev_blank or in_code)
        prev_blank, in_code = False, code
        if code or "[[" not in line:
            continue
        i, n = 0, len(line)
        while i < n:
            c = line[i]
            if c == "\\" and i + 1 < n and line[i + 1] in _CARD_REF_ESCAPABLE:
                i += 2
            elif c == "`":
                run = 1
                while i + run < n and line[i + run] == "`":
                    run += 1
                close = line.find("`" * run, i + run)
                i = close + run if close >= 0 else i + 1
            elif c in "cCsSmMnN" and not (i and re.match(r"[^\W_]", line[i - 1])) and (form := _CARD_REF_FORM.match(line, i)):
                title = form.group(2)
                kind = _CARD_REF_FORM_KINDS[form.group(1).split()[0].lower()]
                if kind:
                    kinds.setdefault(title, kind)
                else:
                    marked.add(title)
                if title not in titles:
                    titles.append(title)
                    if len(titles) >= limit:
                        return titles, kinds, marked
                i = form.end()
            elif c == "[" and line.startswith("[[", i):
                found = _CARD_REF.match(line, i)
                if found:
                    if found.group(1) not in titles:
                        titles.append(found.group(1))
                        if len(titles) >= limit:
                            return titles, kinds, marked
                    i = found.end()
                else:
                    i += 1
            else:
                i += 1
    return titles, kinds, marked


def _card_id_for_title(title: str, owner: str | None = None) -> str:
    """The id of the card on the board whose title is exactly title: the one in
    lane `owner` when two share it, else the first on the board; "" when no card
    on the board has it."""
    with _lock:
        found = [b for b in _state["boxes"] if b.get("title") == title]
        if not found:
            return ""
        return next((b for b in found if b.get("owner", "facilitator") == owner), found[0])["id"]


def _card_refs(box: dict, *texts: str) -> dict:
    """{title: id} for each title written inside [[ ]] in the words that is the
    exact title of a card on the board, and {title: ""} for each that is not
    (a waiting title). A title two cards share names the one in the same lane as
    box, else the first on the board. Caller holds _lock."""
    titles: list = []
    for text in texts:
        for title in _card_ref_titles(text):
            if title not in titles and len(titles) < CARD_REFS_MAX:
                titles.append(title)
    refs: dict = {}
    owner = box.get("owner", "facilitator")
    for title in titles:
        if not title.strip() or title == "…":    # a card not yet named reads …
            continue
        found = _card_id_for_title(title, owner)
        if found:
            refs[title] = found
        elif title == title.strip():
            refs[title] = ""
    return refs


def _link_refs(box: dict, refs: dict, agent: str, ts: float, kinds: dict | None = None) -> None:
    """Link box to every other card its words name (_card_refs), and let it
    remember each title that names none yet. kinds is what _card_ref_kinds read
    in the same words: the link to a card named after one of the forms keeps the
    kind, and so does a waiting title (box["waiting_kinds"], {title: kind}, kept
    beside box["waiting"]). A card never links to itself; one already linked to
    is left as it is, but for the kind (_add_link). Caller holds _lock and
    saves."""
    kinds = kinds or {}
    for title in [t for t, i in refs.items() if not i]:
        waiting = box.get("waiting")
        if not isinstance(waiting, dict):
            waiting = box["waiting"] = {}
        waiting.setdefault(title, agent)
        if kinds.get(title) in LINK_KINDS:
            waiting_kinds = box.get("waiting_kinds")
            if not isinstance(waiting_kinds, dict):
                waiting_kinds = box["waiting_kinds"] = {}
            if waiting_kinds.get(title) not in LINK_KINDS:
                waiting_kinds[title] = kinds[title]
        while len(waiting) > WAITING_MAX:
            oldest = next(iter(waiting))
            del waiting[oldest]
            if isinstance(box.get("waiting_kinds"), dict):
                box["waiting_kinds"].pop(oldest, None)
    for title, dst in refs.items():
        if dst and dst != box["id"]:
            _add_link(box, dst, agent, ts, kinds.get(title))


def _connect_waiting(card: dict, ts: float | None = None) -> None:
    """A card on the board has come to hold its title: link every card that
    remembers the title as a waiting one to it (once, with the agent that
    wrote it), the card in the Bin included. A card whose title names another
    card first (two share it) is not linked to this one, and no card links to
    itself. Caller holds _lock and saves."""
    title = card.get("title")
    if not isinstance(title, str) or not title.strip() or title == "…":
        return
    ts = time.time() if ts is None else ts
    for writer in _state["boxes"] + [e["card"] for e in _bin_entries()]:
        waiting = writer.get("waiting")
        if writer is card or not isinstance(waiting, dict) or title not in waiting:
            continue
        if _card_id_for_title(title, writer.get("owner", "facilitator")) != card["id"]:
            continue
        agent = waiting[title]
        waiting_kinds = writer.get("waiting_kinds")
        kind = waiting_kinds.get(title) if isinstance(waiting_kinds, dict) else None
        _add_link(writer, card["id"], agent if isinstance(agent, str) else "", ts, kind)


def _refs_of(record: dict | None, field: str = "refs") -> dict:
    """The refs a stored message, reply or transcript row carries: only entries
    that are a title and a card id (an empty one is a waiting title), and
    nothing for a record from before refs."""
    refs = record.get(field) if isinstance(record, dict) else None
    if not isinstance(refs, dict):
        return {}
    return {t: i for t, i in refs.items() if isinstance(t, str) and isinstance(i, str)}


def _refs_live(refs: dict, owner: str | None = None) -> dict:
    """refs as a reader gets them: each waiting title (its id is "") reads the
    id of the card on the board that has the title now, in lane `owner` first, and
    stays waiting when none does. The ids already kept are as they were."""
    if all(refs.values()):
        return refs
    return {t: i or _card_id_for_title(t, owner) for t, i in refs.items()}


def _refs_out(record: dict | None, field: str = "refs", owner: str | None = None) -> dict:
    """The refs of a stored record as a reader gets them (_refs_of, _refs_live)."""
    return _refs_live(_refs_of(record, field), owner)


REPLY_REPORT_STEP = 120      # characters of a reply's report's step, as failure-report.json caps it
REPLY_REPORT_ERROR = 2000    # and of its raw error


def _reply_report_reading(b: dict) -> dict:
    """{replyReport: {step, error}} for a card whose reply says a failure, the
    pages' "Report to developer" under it; nothing for every other card, so a
    card reads as it always did."""
    report = b.get("reply_report")
    return {"replyReport": dict(report)} if isinstance(report, dict) else {}


def _card_refs_reading(b: dict) -> dict:
    """The refs of a card as a reading carries them, only where there are any, so
    a card that names no other reads exactly as it always did: pendingRefs, one
    entry for each queued message (null for one that names none), and replyRefs,
    the cards the card's reply names."""
    out: dict = {}
    owner = b.get("owner", "facilitator")
    pending = [_refs_out(m, owner=owner) or None for m in b["pending"]]
    if any(pending):
        out["pendingRefs"] = pending
    reply = _refs_out(b, "reply_refs", owner)
    if reply:
        out["replyRefs"] = reply
    return out


def _drop_links(card: dict) -> None:
    """Every link to and from one card that is gone for good, off the cards on
    the board and in the Bin. Caller holds _lock and saves."""
    bid = card["id"]
    for link in _card_links(card):
        _log("unlink", bid, "", log_fields={"to": link["to"]}, to=link["to"], why="deleted")
    for other in _state["boxes"] + [e["card"] for e in _bin_entries()]:
        links = _card_links(other)
        kept = [l for l in links if l["to"] != bid]
        if len(kept) != len(links):
            _set_links(other, kept)
            _log("unlink", other["id"], "", log_fields={"to": bid}, to=bid, why="deleted")


# ---- checked titles -----------------------------------------------------------------
# An agent's [[title]] that names no card is either a card still to be made or a
# slip on one that is there. The board tells the two apart for an agent's own
# words (POST /reply, and POST /send with the board's key), never for the
# person's from the pages or the phone: a title that names no card and is close
# to a card's title (_close_titles) is refused, with nothing stored, by a 409
# that names the close titles, so the agent fixes it or marks a card still to be
# made with new:: in front. A title close to none is kept waiting, as before, so
# a new idea far from every title costs no second try.
#
# Close is weighed against every card on the board and in the Bin; for an agent
# on a paired server, only against its own lane's. A title is close to a card's
# when it was once that card's title (the transcript's create and title rows,
# and the title a rename leaves while the board runs: _title_rows_now), or when
# the two are alike (_title_likeness): the same once capitals, quote and dash
# styles, extra spaces and end punctuation are set aside (_title_norm); one held
# whole, word for word, in the other with the shorter TITLE_LIKE_WORDS words or
# more; or difflib's ratio of the two at TITLE_LIKE_RATIO or over. A title that
# is exactly a card's in the Bin waits for its restore, unchecked, as before.
#
# GET /titles?q=WORDS answers an agent the cards whose titles best match some
# words, by the same likeness and by the words in any order, so it can find a
# title before it writes one.
TITLE_LIKE_RATIO = 0.85   # two titles at or over this difflib ratio are alike
TITLE_LIKE_WORDS = 2      # a title held whole in another is alike from this many words up
TITLE_CLOSE_MAX = 3       # close titles one refusal names, closest first
TITLE_SEARCH_MAX = 10     # cards GET /titles answers at most
TITLE_SEARCH_MIN = 0.5    # the least score a card is answered with
TITLE_QUERY_WORDS = 12    # words GET /titles looks for at most
TITLE_QUERY_CHARS = 200   # characters GET /titles looks for at most
NEW_CARD_HINT = "mark a new card's title with new:: in front."
# quote and dash styles, each read as the plain one
_TITLE_MARKS = str.maketrans({**dict.fromkeys("\u2018\u2019\u201a\u201b\u2032`", "'"),
                              **dict.fromkeys("\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb", '"'),
                              **dict.fromkeys("\u2010\u2011\u2012\u2013\u2014\u2015\u2212\ufe58\ufe63", "-")})
_TITLE_END = " .,;:!?"
# the titles each card has had, by the transcript, read once: (path, {id: [titles]})
_title_rows: tuple | None = None


@functools.lru_cache(maxsize=8192)
def _title_norm(title: str) -> str:
    """A title with what likeness sets aside taken out: in lower case, with one
    quote and one dash style, single spaces and no punctuation at its end."""
    plain = unicodedata.normalize("NFKC", title).translate(_TITLE_MARKS).casefold()
    return " ".join(plain.split()).rstrip(_TITLE_END)


def _title_likeness(a: str, b: str, floor: float = TITLE_LIKE_RATIO, matcher=None) -> float:
    """How alike two titles are, both read by _title_norm, from 0 to 1: 1 for
    the same; for one held whole, word for word, in the other, the shorter
    having TITLE_LIKE_WORDS words or more, their ratio but at least
    TITLE_LIKE_RATIO; else difflib's SequenceMatcher ratio, read as 0 where it
    cannot reach floor. Two titles are alike at TITLE_LIKE_RATIO and over.
    matcher, when given, already holds b as its second sequence, for one title
    weighed against many."""
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    short, long = (a, b) if len(a) <= len(b) else (b, a)
    held = len(short.split()) >= TITLE_LIKE_WORDS and f" {short} " in f" {long} "
    if not held and 2 * len(short) / (len(a) + len(b)) < floor:
        return 0.0
    if matcher is None:
        matcher = difflib.SequenceMatcher(None, autojunk=False)
        matcher.set_seq2(b)
    matcher.set_seq1(a)
    if not held and matcher.quick_ratio() < floor:
        return 0.0
    ratio = matcher.ratio()
    return max(ratio, TITLE_LIKE_RATIO) if held else ratio if ratio >= floor else 0.0


def _read_title_rows(path: Path) -> dict:
    """{card id: [every title the transcript's create and title rows gave it,
    oldest first]}; nothing for a transcript that cannot be read."""
    rows: dict = {}
    try:
        with open(path, "rb") as f:
            for line in f:
                if b'"kind": "title"' not in line and b'"kind": "create"' not in line:
                    continue
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if isinstance(event, dict):
                    _note_title_row(rows, event)
    except OSError:
        pass
    return rows


def _note_title_row(rows: dict, event: dict) -> None:
    """Add one transcript row's title to rows, when it is a create or title row."""
    title, bid = event.get("text"), event.get("box")
    if event.get("kind") in ("title", "create") and isinstance(bid, str) and isinstance(title, str) \
            and title.strip() and title != "…":
        had = rows.setdefault(bid, [])
        if title not in had:
            had.append(title)


def _title_rows_now() -> dict:
    """{card id: [titles]}, every title each card has had by the transcript's
    rows: read whole the first time it is asked and kept up as rows are written
    (_commit_side_effects), with the title a rename leaves (_post_title).
    Caller holds _lock."""
    global _title_rows
    if _title_rows is None or _title_rows[0] != TRANSCRIPT_PATH:
        _title_rows = (TRANSCRIPT_PATH, _read_title_rows(TRANSCRIPT_PATH))
    return _title_rows[1]


def _titles_had(bid: str) -> list:
    """Every title one card has had (_title_rows_now). Caller holds _lock."""
    return _title_rows_now().get(bid, [])


def _titled(card: dict) -> bool:
    """Whether a card has a title to be named by: not blank, and not the … of a
    card not yet named."""
    title = card.get("title")
    return isinstance(title, str) and bool(title.strip()) and title != "…"


def _lane_cards(lane: str | None, binned: bool = True) -> list:
    """The cards on the board, and in the Bin when binned, in lane alone when it
    is named. Caller holds _lock."""
    cards = _state["boxes"] + ([e["card"] for e in _bin_entries()] if binned else [])
    return [c for c in cards if isinstance(c, dict) and _titled(c)
            and (lane is None or c.get("owner", "facilitator") == lane)]


def _close_titles(title: str, cards: list) -> list:
    """The titles of the cards a title is close to (see checked titles),
    closest first and no more than TITLE_CLOSE_MAX. Caller holds _lock."""
    want = _title_norm(title)
    if not want:
        return []
    matcher = difflib.SequenceMatcher(None, autojunk=False)
    matcher.set_seq2(want)
    close: dict = {}
    for card in cards:
        score = _title_likeness(_title_norm(card["title"]), want, matcher=matcher)
        if score < TITLE_LIKE_RATIO and any(_title_norm(t) == want for t in _titles_had(card.get("id", ""))):
            score = 1.0
        if score >= TITLE_LIKE_RATIO and score > close.get(card["title"], 0.0):
            close[card["title"]] = score
    return sorted(close, key=lambda t: -close[t])[:TITLE_CLOSE_MAX]


def _unsure_titles(q: Query, refs: dict, *texts: str) -> str:
    """The words a 409 refuses an agent's words with when a title in them names
    no card and is close to one (see checked titles), or "" when the words may
    be kept: the person's, and every title that names a card, is marked with
    new::, is exactly a card's in the Bin or is close to none. Caller holds
    _lock."""
    waiting = [t for t, found in refs.items() if not found]
    if not q.agent or not waiting:
        return ""
    marked = _card_ref_new(*texts)
    cards = _lane_cards(q.remote_lane)
    exact = {c["title"] for c in cards}
    said = []
    for title in waiting:
        if title in marked or title in exact:
            continue
        close = _close_titles(title, cards)
        if close:
            said.append(f"[[{title}]] names no card; close: " + ", ".join(f"[[{t}]]" for t in close) + ".")
    if not said:
        return ""
    return " ".join(said) + (" Fix it, or " if len(said) == 1 else " Fix them, or ") + NEW_CARD_HINT


def _get_titles(q: Query, _):
    """The cards whose titles best match some words, for an agent to find a
    title by: up to TITLE_SEARCH_MAX, best first, each {id, title, owner,
    section}. A card's score is the best of its titles, the one it has and the
    ones it had, each the larger of their likeness (_title_likeness) and the
    share of the words found among the title's words in any order, a word found
    when one of the title's is alike to it; one under TITLE_SEARCH_MIN is left
    out. Every lane's cards on the board, or one lane's alone through a server's
    door. The Bin's are not answered. More than TITLE_QUERY_WORDS words or
    TITLE_QUERY_CHARS characters is a 400. The titles are copied under the lock
    and weighed after it is let go."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    asked = q.one("q")
    want = _title_norm(asked) if len(asked) <= TITLE_QUERY_CHARS else ""
    if len(asked) > TITLE_QUERY_CHARS or len(re.findall(r"\w+", want)) > TITLE_QUERY_WORDS:
        return 400, {"error": f"look for {TITLE_QUERY_WORDS} words and {TITLE_QUERY_CHARS} characters at most"}
    if not want:
        return 400, {"error": "name the words to look for: q=WORDS"}
    matchers = {}
    for seq in [want, *re.findall(r"\w+", want)]:
        matchers[seq] = difflib.SequenceMatcher(None, autojunk=False)
        matchers[seq].set_seq2(seq)
    words = [w for w in matchers if w != want] or [want]

    def score(title: str) -> tuple:
        norm = _title_norm(title)
        own = set(re.findall(r"\w+", norm))
        found = sum(1 for w in words if w in own or
                    any(_title_likeness(t, w, matcher=matchers[w]) >= TITLE_LIKE_RATIO for t in own))
        like = _title_likeness(norm, want, TITLE_SEARCH_MIN, matchers[want])
        return max(like, found / len(words)), like

    with _lock:
        cards = [({"id": c["id"], "title": c["title"], "owner": c.get("owner", "facilitator"),
                   "section": _section_name(c)}, [c["title"], *_titles_had(c["id"])])
                 for c in _lane_cards(q.remote_lane, binned=False)]
    scored = []
    for at, (card, titles) in enumerate(cards):
        best = max(score(t) for t in titles)
        if best[0] >= TITLE_SEARCH_MIN:
            scored.append((best, at, card))
    scored.sort(key=lambda s: (-s[0][0], -s[0][1], s[1]))
    return 200, {"cards": [card for _, _, card in scored[:TITLE_SEARCH_MAX]]}


# ---- card properties ------------------------------------------------------------
# What an agent, and later a properties panel, reads about one card at a glance
# from GET /props. Most of it the board already keeps, and it is read from
# there each time and copied nowhere: the id, which never changes and is the
# number the pages show after the m; the lane (`owner`) and the section. When the
# card was made and when it last changed are kept on the card, box["made"] and
# box["changed"], so neither depends on the transcript being whole. Every
# change the board makes to a card writes one transcript row, and _log, which
# queues every row, moves the card's changed to that row's time, and its made
# too when the row is its create row; the two can never disagree. A message, a
# reply, a rename, a move or a link counts and a reading does not. A card saved
# before the board kept them is given both once, from the transcript, on the
# next start (_backfill_card_times), and the transcript is not read for them
# again. Two properties are set by agents and are kept on the card too, each as
# {value, ts, agent}: the value as the agent working the card gave it, when it
# was set and by which agent.
# box["branch"] is the git branch the card's work is on and box["status"] a
# short word on where that work stands. An agent sets either with POST /props
# and clears it with an empty one, and a card without one carries no field, so
# a board saved before them reads exactly as it was. The branch is not the
# card's worktree (_post_worktree), which a page picks from the lane's own
# checkouts. Both live on the card's own record, so they outlast renames and
# restarts, wait in the Bin with the card, and go when it is deleted for good.
# So does box["workDone"], {ts, agent}, the agent's mark that the card's work
# is finished (POST /work-done, see follow-ups), which /props reads beside them.
CARD_PROPS = ("branch", "status")
PROP_MAX = 200


def _a_time(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _card_prop(card: dict, name: str) -> dict | None:
    """One of the properties an agent sets on a card, as kept; a missing or
    malformed one is none."""
    prop = card.get(name)
    if not isinstance(prop, dict) or not isinstance(prop.get("value"), str) or not prop["value"]:
        return None
    ts, agent = prop.get("ts", 0), prop.get("agent", "")
    return {"value": prop["value"], "ts": ts if _a_time(ts) else 0,
            "agent": agent if isinstance(agent, str) else ""}


def _card_times(card: dict) -> tuple:
    """When one card was made and when it last changed, as the card keeps them.
    A time that is missing or malformed reads as the card's own ts, or None
    when it has none either."""
    own = card.get("ts")
    own = own if _a_time(own) else None
    return tuple(card[name] if _a_time(card.get(name)) else own for name in ("made", "changed"))


def _note_card_change(bid, kind: str, at: float) -> None:
    """One transcript row about a card is on its way: the card's last changed
    time is the row's, and a create row is when it was made. A card in the Bin
    is moved as well, since the row is about it all the same. Callers hold
    _lock; a save that fails puts the card back with the rest of the state."""
    if not isinstance(bid, str) or not bid:
        return
    card = _box(bid)
    if card is None:
        entry = _binned(bid)
        card = entry["card"] if entry else None
    if card is None:
        return
    if kind == "create":
        card["made"] = at
    card["changed"] = at


def _backfill_card_times() -> None:
    """Give each card missing its made or changed time both, read once from the
    transcript as /props read them before the card kept them (_logged_times),
    cards in the Bin with the rest. Nothing else on a card is touched, so a
    start with every card's times in place reads no transcript and changes
    nothing. Callers hold _lock or run before serving."""
    missing = [b for b in _state["boxes"]
               if not (_a_time(b.get("made")) and _a_time(b.get("changed")))]
    if not missing:
        return
    times = _logged_times([(b["id"], b.get("owner", "facilitator"), b.get("ts")) for b in missing])
    now = time.time()
    for b in missing:
        made, changed = times[b["id"]]
        b["made"] = now if made is None else made
        b["changed"] = now if changed is None else changed


# the card or lane a transcript row is about, as the row writes it, quotes and
# all: its box comes before its text, so the first box in a line is the row's
ROW_BOX = re.compile(r'"box"\s*:\s*("(?:[^"\\]|\\.)*")')


def _logged_times(cards: list) -> dict:
    """When each of several cards was made and when it last changed, read from
    the transcript in one pass, for the cards saved before the board kept these
    times itself (_backfill_card_times). cards holds (id, lane, ts) for each;
    the answer maps each id to (made, changed). Made is the card's create row.
    A card made without one, as a new project's first
    card is (the row is the project's) and the seed's cards are, takes the
    earliest record of it there is: its lane's project row, its own first row
    or its ts. Last changed is its newest row, or its ts if that is later. An
    id an older board handed out again after a deletion starts over there,
    since the rows before are another card's. Either is None only for a card
    the board has no time for at all."""
    seen = {bid: [None, None, None] for bid, _, _ in cards}   # created, first, newest
    owners = {owner for _, owner, _ in cards}
    project = {}   # lane -> the time of its project row
    # only lines about one of the cards or their lanes are read whole
    marks = {json.dumps(name) for name in (*seen, *owners)}
    try:
        with TRANSCRIPT_PATH.open(errors="replace") as transcript:
            for line in transcript:
                named = ROW_BOX.search(line)
                if named is None or named.group(1) not in marks:
                    continue
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(event, dict) or not _a_time(event.get("ts")):
                    continue
                row, kind, at = event.get("box"), event.get("kind"), event["ts"]
                if not isinstance(row, str):
                    continue
                if row in owners and kind == "project":
                    project[row] = at
                times = seen.get(row)
                if times is None:
                    continue
                if kind in ("delete", "expire"):
                    times[:] = [None, None, None]
                    continue
                if kind == "create":
                    times[0] = at
                times[1] = at if times[1] is None else times[1]
                times[2] = at if times[2] is None else max(times[2], at)
    except FileNotFoundError:
        pass
    answer = {}
    for bid, owner, ts in cards:
        created, first, newest = seen[bid]
        own = ts if _a_time(ts) else None
        made = created if created is not None else min(
            (t for t in (project.get(owner), first, own) if t is not None), default=None)
        changed = max((t for t in (newest, own) if t is not None), default=None)
        answer[bid] = (made, changed)
    return answer


def _ws(owner: str, wid: str) -> dict | None:
    return next((w for w in _state.get("workspaces", {}).get(owner, [])
                 if w["id"] == wid), None)


# ---- a project's view pages -------------------------------------------------
# The environments one project can be looked at in, in the order the switcher at
# the foot of the workspace draws them. kind is "board" for the page that shows
# the project's own board, the one every project opens with, and "blank" for a
# page added since, which shows an empty canvas in the same project. Nothing a
# project owns hangs off a page, so removing one never takes a card, a chat, a
# workspace or a task with it.
def _page_record(pid: str, kind: str) -> dict:
    return {"id": pid, "kind": kind, "created": time.time()}


def _pages(owner: str) -> list:
    return _state.setdefault("pages", {}).setdefault(owner, [])


# ---- the card's state machine ---------------------------------------------
# One explicit state per box, box["state"], moved only by events; the color is
# a pure read of it (_shown). Three things sit outside the machine and only
# mask that read, each already state of its own: the person's done and parked
# shelf bits, and the lane's claim slot (busy), all of which show their color
# while the flow keeps moving beneath, so lifting any of them shows exactly
# the card that went in. ball survives as the machine's turn register ("me" =
# the agent owes the reader, "you" = a reply awaits the reader): the page reads whose-turn
# off it, so it ships as written, but no color is ever computed from it.
#
# state (color)   new       untouched card (grey; yellow when born the reader's, ball
#                           "you": a seeded or standing card)
#                 queued    a message from the reader waits on the agent (grey)
#                 working   the flag is live (green)
#                 note      an interim progress note while its flag is live
#                           (green; no turn waits on the reader). Only a card
#                           saved before /note was removed can be in it
#                 deferred  working, plus a reply that becomes the reader's turn the
#                           moment the work ends (green)
#                 yours     an unanswered reply awaits the reader (yellow)
#                 rest      nothing pending either way (grey)
# event           /send                    -> clears parked, then queued; a
#                                          live flag keeps its
#                                          green, and a deferred turn dies:
#                                          the reader has answered
#                 /reply                   -> yours; flag still live ->
#                                          deferred; leftover msgs -> queued
#                 /working v=1             -> working (note/deferred stay)
#                 flag drop, or the lane   -> deferred hands its turn over and
#                 quiet for LANE_QUIET        lands yours; working/note land at _rest
#                 /dismiss                 -> _rest, a live flag excepted
# _rest, the landing rule: pending -> queued, never touched -> new, ball
# "you" -> yours, else rest. Expiry is swept every second by the board clock
# and again at /state and /wait, beside the unacked-claim clock, by /working
# itself and when a quiet lane is heard again (_heard).
# A card that turns green, by its raised flag or its lane's claim, leaves
# Done, Docked or Deferred for Doing in that same move (_lit), and stays in
# Doing when its flag's green ends. While it is green no move takes it out of
# Doing: the person's is held on the card and made when the green ends, and so
# is the agent's under its claim, while the agent's under a live flag is refused
# (_green_move, _move_after). A card the person filed after writing to it goes
# back to that section when its claim ends, unless its agent keeps it in Doing:
# the claim remembers the section the card came from (_lit), as a held move.

# note stays green, so a card saved in it still leaves it when its flag goes,
# exactly as it did while /note was taken
GREEN = ("working", "note", "deferred")


def _flag_live(b: dict) -> bool:
    """The card's working flag is on and its lane's agent is in touch
    (_lane_in_touch): what keeps a card green. A lane quiet for LANE_QUIET
    takes the flag down with the green (_sweep), so an agent that joins the
    lane later cannot turn green a card it never worked on; only /working
    raises it. Callers hold _lock."""
    return bool(b.get("flag")) and _lane_in_touch(b.get("owner", "facilitator"))


def _green(b: dict) -> None:
    """A raised flag turns the card green; semantic green states such as note
    and deferred stay exactly what they were."""
    if b["state"] not in GREEN:
        b["state"] = "working"


def _green_now(b: dict) -> bool:
    """Whether the card is green this moment, as both pages paint it: its
    working flag is live (_flag_live) or its lane holds the claim on it.
    Callers hold _lock."""
    return _flag_live(b) or _state["busy"].get(b.get("owner", "facilitator")) == b["id"]


def _section_of(b: dict) -> str | None:
    """The section a card stands in outside Doing, named as a move names it:
    done, deferred or docked, done outranking the other two as the pages draw
    it; None for a card in Doing."""
    if b.get("done"):
        return "done"
    if b.get("parked"):
        return "deferred"
    if b.get("docked"):
        return "docked"
    return None


# the stamp each section keeps, which a card put back in its section is given again
SECTION_STAMPS = {"done": "done_ts", "deferred": "parked_ts", "docked": "docked_ts"}


def _lit(b: dict, was: bool, remember: bool = False) -> None:
    """The one rule for a card that turns green: a green card is in Doing. was
    is whether the card was green (_green_now) before the move that may have
    lit it; a card that was not and is now leaves Done, Docked or Deferred
    the way those sections' own routes take it out (_to_doing).

    A card turns green in four places, and each calls this: its flag raised
    (/working v=1, which counts as lighting it every time, since an agent
    may have moved the card it held by its claim alone), its lane's claim on
    it (/wait, a reminder or a follow-up handed over with it included), its
    return from the Bin with a live flag, and a board starting on a saved
    state that held one green (_migrate). A reply or a message under a live
    flag keeps a green the card already had, so neither lights it. A green
    card is not moved out of Doing while it stays green (_green_move), and a
    card whose green ends stays in Doing.

    remember is the claim's: a card the person put in a section after writing
    to it was filed on purpose, so the claim keeps the section as a held move
    (move_after, by "filed") that is made when the claim ends, and the card
    goes back where it was put, unless its agent keeps it in Doing. Nothing is
    kept for a claim that hands over a reminder, which brings its card to
    Doing for good, or when a message was written to the card after the card
    was filed, which the person's page reopens a Done card for (a message sent
    with stay says the card was filed after it was pressed, and counts as
    filed after). Words typed in the card's widget count as a message here,
    though they move no card. A move already held on the card is left as it
    is. Callers hold _lock and save."""
    if was or not _green_now(b):
        return
    kept = None
    section = _section_of(b) if remember else None
    if section and "move_after" not in b and not b.get("reminder_pending"):
        filed = b.get(SECTION_STAMPS[section])
        filed = filed if isinstance(filed, (int, float)) else None
        written = [*b["pending"], *(b.get("widget_pending") or [])]
        if filed is None or all(m.get("stay") or m.get("ts", 0) <= filed for m in written):
            kept = {"to": section, "ts": time.time(), "by": "filed"}
            if filed is not None:
                kept["at"] = filed
    _to_doing(b)
    if kept:
        b["move_after"] = kept


# what a move of a green card out of Doing is answered, by the reason the card
# is green: its working flag, which refuses the agent's own move. The person's
# move is held, under the flag as under the claim
GREEN_FLAG_STAYS = "the card is green, so it stays in Doing: it moves only after its working flag is off"
# the sections a move out of Doing can ask for, and the name an agent is told
# its kept move goes to (_green_move)
MOVE_SECTIONS = {"deferred": "Deferred", "docked": "Docked", "done": "Done", "close": "Done"}


def _green_move(q: Query, b: dict, to: str | None):
    """The other half of the rule _lit keeps, a green card is in Doing: what a
    move of a card is answered when the card is green, or None when the route
    makes the move now and saves. to is the section the move asks for
    (deferred, docked or done, from /park, /dock and /done with v=1; close,
    from /close and /delete), None for a move back to Doing, which always goes.
    The Bin is no move: it holds a card in no section.

    Every move call lets go of a move pending on the card (_move_after), since
    it is newer: a move the person makes, the agent's next one, a move back
    to Doing, which is also how an agent keeps a card in Doing. A move out of
    Doing asked of a green card is held on the card as move_after, saved with
    it, and made the moment the card stops being green: when its agent's
    reply is posted, its claim ends without one, or its working flag is off
    (_move_after). The person's is held under the claim and under a live
    working flag alike (by "person"; the page is not told no, since the move
    stands); the agent's is held under its claim alone, and refused under a
    live working flag (_flag_live), which the agent can turn off first. A
    refusal is a 409 with green true and the card's sections as they stand
    (_section_fields), so a page puts the card back where the board holds it.
    Callers hold _lock."""
    dropped = b.pop("move_after", None) is not None
    answer = None
    if to is not None and _green_now(b):
        pending = "done" if to == "close" else to
        now = time.time()
        if not q.agent:
            b["move_after"] = {"to": to, "ts": now, "by": "person", "at": now}
            dropped = True   # the card changed: saved below
            answer = 200, {"ok": True, "pending": pending, **_section_fields(b)}
        elif _flag_live(b):
            answer = 409, {"error": GREEN_FLAG_STAYS, "green": True, **_section_fields(b)}
        else:
            b["move_after"] = {"to": to, "ts": now}
            dropped = True   # the card changed: saved below
            answer = 200, {"ok": True, "pending": pending,
                           "note": f"the card stays in Doing while you answer it: it moves to "
                                   f"{MOVE_SECTIONS[to]} when your answer is posted", **_section_fields(b)}
    # a pending move let go is saved here, whatever the route does next
    if dropped:
        _save()
    return answer


def _move_after(b: dict) -> bool:
    """Make the move that waited on the card while it was green (move_after,
    _green_move, _lit), once the card is no longer green: the same move its
    route makes, with the same transcript row, and the pending move let go in
    the same change, so it is made once. One still green waits; one naming no
    section this board knows is let go. A card put back in its section by the
    claim's memory (by "filed") or the person's own move (by "person") is given
    the time it was filed back, so it keeps its place in the section's list.
    Called where the claim ends with the answer (/reply, /release) and by
    _sweep for every other end, so a board that starts with one waiting makes it
    at its first sweep. True when the card changed. Callers hold _lock and
    save."""
    if "move_after" not in b or _green_now(b):
        return False
    move = b.pop("move_after")
    to = move.get("to") if isinstance(move, dict) else None
    if to in ("deferred", "docked"):
        flag = "parked" if to == "deferred" else "docked"
        b[flag] = True
        b["done"] = False
        b["parked" if flag == "docked" else "docked"] = False
        _stamp_rest(b, time.time())
        _log("park" if to == "deferred" else "dock", b["id"], "")
    elif to == "done":
        _mark_box_done(b)
    elif to == "close":
        _close_box(b)
    at = move.get("at") if isinstance(move, dict) else None
    if to in SECTION_STAMPS and isinstance(at, (int, float)) and b.get(SECTION_STAMPS[to]) is not None:
        b[SECTION_STAMPS[to]] = at
    return True


def _filed(b: dict) -> str | None:
    """The section the person put the card in, when the board holds it for the
    moment its green ends: the section the claim remembered (_lit) or a move
    the person made while the card was green (_green_move). What an agent is
    handed beside the person's message (filed, in /wait and /fresh), so it can
    keep the card in Doing when the work asks for it. None when no filing of
    the person's is held, and for a move the agent asked for itself."""
    move = b.get("move_after")
    if isinstance(move, dict) and move.get("by") in ("filed", "person"):
        to = "done" if move.get("to") == "close" else move.get("to")
        if to in SECTION_STAMPS:
            return to
    return None


def _rest(b: dict) -> str:
    """Where a card lands when no work holds it green."""
    if b["pending"]:
        return "queued"
    if not b.get("agent_ts", 0) and not b["replies"]:
        return "new"
    return "yours" if b.get("ball", "you") == "you" else "rest"


def _shown(b: dict) -> str:
    """The one value a card's color and sort come from: the masks first (the
    the person's shelf, then the lane's held claim), then the machine state. deferred
    wears working's green, rest wears queued grey, and note stays explicit for
    the page to paint with working's green. Docked adds no mask: it keeps these
    colors, and an older page that ignores the flag still puts it in Doing."""
    s = ("done" if b["done"] else "parked" if b.get("parked", False)
         else "working" if _state["busy"].get(b.get("owner", "facilitator")) == b["id"]
         else b["state"])
    return {"deferred": "working", "rest": "queued"}.get(s, s)


def _await_reader_test(b: dict) -> bool:
    """The one condition a card may be flagged ready-to-test in: a completed
    reply is waiting on the reader and no work is in flight. It reads the machine
    state through the same facts _shown does, but ignores the parked shelf so a
    deferred (shelved) card still awaiting the reader qualifies. Excluded: a done
    card, a live job, a held claim, and every state still owed to the agent
    (queued, new, working, note, the green deferred, and the quiet rest). This
    guards the set path so the marker can never declare active, queued or done
    work available."""
    if b.get("done"):
        return False
    if _flag_live(b):
        return False
    if _state["busy"].get(b.get("owner", "facilitator")) == b["id"]:
        return False
    return b.get("state") == "yours"


def _turn_to_you(b: dict) -> None:
    """The one move that makes a card the person's turn. The turn register
    flips, the moment is kept so the phone can tell which card turned last,
    and a push is queued for every phone subscribed. Callers hold _lock and
    save right after: the push starts only once that save has installed the
    turn, so a phone is never woken for a reply the board then rolled back. The
    bridge check and the push run on their own thread, so no request waits on
    either. Exactly two events lead here: a plain reply with no live working
    flag, and a deferred turn handed over when its flag drops or expires. A
    progress note never does."""
    b["ball"] = "you"
    b["turn_ts"] = time.time()
    if _state.get("push_subs"):
        _push_due.append(b["id"])


def _handover(b: dict) -> None:
    """A deferred card leaving green: the reply recorded under the flag is
    finally waiting on the reader, so the turn register flips as the state moves."""
    if b["state"] == "deferred":
        _turn_to_you(b)
        _log("handover", b["id"], "working flag down, deferred turn handed over")


def _release_claim(b: dict, for_answer: bool = False) -> str:
    """Consume this box's handed-over messages and free its lane. Messages sent
    while the agent was composing were not in the claim, so they stay pending
    and return to the queue exactly once. Callers hold _lock.

    for_answer says what becomes of the messages that claim handed over. The
    agent answering them passes it: the reply takes them, together with
    anything a note saved before /note was removed kept for it. Every other way of
    letting a claim go is discarding them unanswered, which is exactly what
    dismissing a card does -- drop what is queued and clear the claim -- so the
    default drops them from the answer as well as from the queue, and no later
    reply can inherit them.

    Nothing else here changes with it. The queue, the lane and the inbox are
    handled exactly as they always were either way, so a caller that knows
    nothing about answered batches keeps the behaviour it has always had and
    gets the safe reading of its own intent."""
    ow = b.get("owner", "facilitator")
    claimed = set(_state["claimed"][ow]) if _state["busy"][ow] == b["id"] else set()
    b["pending"] = [m for m in b["pending"] if m["mid"] not in claimed]
    _consume_claim(b, claimed, for_answer)
    # the widget messages the claim handed over go with it the same way: a
    # reply on the card takes them, so they are never handed over again
    _widget_let_go(b, _state["busy"][ow] == b["id"])
    # and so do the reminders it handed over (see scheduled messages)
    _reminder_let_go(b, _state["busy"][ow] == b["id"])
    if _state["busy"][ow] == b["id"]:
        _state["busy"][ow] = None
        _state["claimed"][ow] = []
    if _waiting(b) and b["id"] not in _state["inbox"]:
        _state["inbox"].append(b["id"])
    if not _waiting(b) and b["id"] in _state["inbox"]:
        _state["inbox"].remove(b["id"])
    return ow


def _waiting(b: dict) -> bool:
    """Whether anything on the card waits for its agent: the person's
    messages on the card, theirs typed in its widget, or a reminder that went
    off. What puts a card in its lane's queue and keeps it there."""
    return bool(b["pending"] or b.get("widget_pending") or b.get("reminder_pending"))


def _widget_let_go(b: dict, held: bool) -> None:
    """The widget messages a claim on the card handed over leave the card's
    widget queue with the claim (held: the lane's claim is this card's);
    the record of what was handed over goes either way. Callers hold _lock."""
    handed = set(b.pop("widget_held", None) or [])
    if held and handed and b.get("widget_pending"):
        b["widget_pending"] = [m for m in b["widget_pending"] if m.get("wid") not in handed]
    if "widget_pending" in b and not b["widget_pending"]:
        del b["widget_pending"]


def _sender(m: dict) -> dict:
    """Who sent a message, when it was not the reader: by and the agent's name
    as /send stored them, for every place the message is carried on to. The
    reader's own messages, and any record from before the field, give nothing,
    so they keep reading as the reader's."""
    if m.get("by") not in SEND_BYS:
        return {}
    out = {"by": m["by"]}
    if isinstance(m.get("agent"), str) and m["agent"]:
        out["agent"] = m["agent"]
    return out


def _dictated(m: dict) -> dict:
    """{"via": "dictation"} for a message the reader sent with words speech to
    text put in the reply box still in it (DICTATION_VIAS: the big card and the
    phone, or the small card), for every place the pages draw the message, whose
    bubble shows a small microphone before its first word. Nothing for any other
    message: a typed one, one spoken through the voice layer (via=voice), which
    keeps what it shows, an agent's, which wears the robot, and every record from
    before the field."""
    if m.get("via") not in DICTATION_VIAS or _sender(m):
        return {}
    return {"via": "dictation"}


def _reminder_let_go(b: dict, held: bool) -> None:
    """The reminders a claim on the card handed over leave the card's
    reminder queue with the claim (held: the lane's claim is this card's),
    which is what answers them; the record of what was handed over goes
    either way. Callers hold _lock."""
    handed = set(b.pop("reminder_held", None) or [])
    if held and handed and b.get("reminder_pending"):
        b["reminder_pending"] = [m for m in b["reminder_pending"] if m.get("mid") not in handed]
    if "reminder_pending" in b and not b["reminder_pending"]:
        del b["reminder_pending"]


def _reminder_entry(m: dict) -> dict:
    """One reminder that went off, as its card's agent is handed it in
    reminder_messages: marked as the reminder's, its words as they were set,
    the line the board writes about it, when it went off, and its details
    (_reminder_meta, or _followup_meta for a follow-up) beside them."""
    meta = m.get("reminder") if isinstance(m.get("reminder"), dict) else {}
    return {"from": "reminder", **meta, "text": m.get("text", ""), "line": m.get("line", ""),
            "ts": m.get("ts", 0)}


def _handed_record(m: dict) -> dict:
    """One handed-over message, in the shape the answered box draws it."""
    rec = {"mid": m.get("mid"), "text": m.get("text", ""), "ts": m.get("ts", 0)}
    if m.get("via"):
        rec["via"] = m["via"]
    rec.update(_sender(m))
    # where it was sent from and how, for the daily counts and a later chart
    # alone; _answered_out and every other reading leave them out
    rec.update(_sent_from(m))
    if _refs_of(m):
        rec["refs"] = _refs_of(m)
    return rec


def _pending_states(b: dict) -> list:
    """Where each of the card's queued messages stands with the agent, one entry
    per pending message in the same order, which is what the pages' sent panel
    draws its delivery marks from. Read only; callers hold _lock.

      "sent"       on the board, and no agent has confirmed receiving it: not yet
                   handed over, or handed over in a claim nobody has acked yet
      "delivered"  in the claim the lane's agent holds, and that claim was
                   confirmed through /ack. A message /fresh folds into a
                   confirmed claim counts from the moment it is handed over:
                   /fresh has no receipt of its own and nothing is ever handed
                   over twice

    Both belong to the claim in force. A claim that ends without an answer
    (dismissed, stolen back, never acked) leaves its messages waiting to be
    handed over again, and they are sent again until the next claim is
    confirmed. "read", written back about, came from a /progress note over the
    claim; /progress was removed and a claim never outlives a restart, so no
    queued message is read any more. What a note saved before /note was removed
    consumed has left the queue and is read there instead (_noted_texts); what a
    /reply answered is the reply's own batch."""
    ow = b.get("owner", "facilitator")
    rec = (_state.get("ack") or {}).get(ow) or {}
    held = _state["busy"].get(ow) == b["id"] and rec.get("box") == b["id"]
    claimed = set(_state["claimed"].get(ow) or []) if held else set()
    out = []
    for m in b["pending"]:
        mid = m.get("mid")
        if mid in claimed and rec.get("confirmed"):
            out.append("delivered")
        else:
            out.append("sent")
    return out


def _noted_texts(b: dict) -> list:
    """The messages a note has already consumed toward the completed reply still
    to come, in the order they were handed over. Only a card saved before /note
    was removed can hold any: a reply takes what its claim held in the same step
    it lets the claim go. They were delivered and written back about, so read,
    and they are no longer queued; the completed reply takes them as part of its
    batch. Empty while the association is unknown. Callers hold _lock."""
    if b.get("batch_gap"):
        return []
    batch = b.get("batch")
    return [rec.get("text", "") for rec in batch] if isinstance(batch, list) else []


def _hand_over(b: dict, messages: list) -> None:
    """A claim: these messages, and only these, are what the agent is holding on
    this card now. Callers hold _lock and save in the same held stretch.

    A claim is minted whole, so this is written whole. Whatever an earlier claim
    left here goes with that claim, which is what keeps a claim cleared by any
    other path -- a card dismissed, a hand-off nobody confirmed, a steal-back --
    from leaving anything behind for a later reply to inherit.

    A hand-over is the only thing that writes here: the claim /wait makes, and
    the mid-work delivery /fresh makes. A message that merely landed on the card
    while the agent was composing was handed over by neither, so no reply covers
    it and it stays in the pending box until something actually delivers it."""
    b["handed"] = [_handed_record(m) for m in messages]


def _hand_over_more(b: dict, messages: list) -> None:
    """A mid-work delivery, folded into the claim in force. Callers hold _lock.

    A mid already handed over is never written twice, so a second delivery, a
    retry or a re-claim cannot put one message in a batch twice."""
    held = b.get("handed")
    if not isinstance(held, list):
        held = b["handed"] = []
    seen = {rec.get("mid") for rec in held}
    for m in messages:
        mid = m.get("mid")
        if mid in seen:
            continue
        seen.add(mid)
        held.append(_handed_record(m))


def _consume_claim(b: dict, claimed: set, for_answer: bool) -> None:
    """What becomes of the messages a claim handed over, at the moment that
    claim is let go. This is _release_claim's own step; callers hold _lock.

    Only the lane's actual claim identities are folded in, and only when the
    agent is answering them. The reply takes the batch straight after, beside
    whatever a note saved before /note was removed left waiting here for it
    (those notes consumed a claim without finishing the answer). Anything else
    letting a claim go -- a card dismissed above all -- discards those messages
    unanswered, and they are dropped here so no later reply can inherit them.

    A record left behind by a claim that was cleared some other way cannot reach
    an answer either: nothing is folded in unless the lane still names the mid.
    So the batch is made of claim identities and never of an inference drawn
    from a message no longer being in the queue, which is a thing a saved note
    and a dismissal did alike and which therefore says nothing.

    A claim naming a mid this board has no record of is a hand-over it never
    saw, which is what a claim standing across the upgrade looks like. The batch
    cannot be stated then and says so, rather than offering a part of itself as
    the whole. What it can state it states entire: nothing here trims, caps or
    summarises a batch, however many messages one answer covers."""
    held = b.get("handed")
    b["handed"] = []
    if not for_answer or not claimed:
        return
    records = [rec for rec in held if rec.get("mid") in claimed] if isinstance(held, list) else []
    if len(records) != len(claimed):
        b["batch_gap"] = True     # handed over, and this board has no record of it
        return
    if b.get("batch_gap"):
        return                    # already unknown; a part of a batch is not the batch
    batch = b.get("batch")
    if not isinstance(batch, list):
        batch = b["batch"] = []
    seen = {rec.get("mid") for rec in batch}
    for rec in records:
        if rec.get("mid") in seen:
            continue
        seen.add(rec.get("mid"))
        batch.append(rec)


def _take_answered(b: dict) -> list | None:
    """The exact messages the reply being recorded answers, and the end of that
    association. Callers hold _lock and have let the claim go for_answer first,
    so the claim in force at the moment of the reply is already folded in.

    Every member is kept. Each message that was handed over stands here with its
    own identity, its own words and its own send time, however many there are,
    and nothing on the way to the card, to the history or to the transcript row
    trims, caps or summarises the list.

    None says the association is unknown: a hand-over reached the agent that
    this board has no record of, which is what a card carried across the upgrade
    looks like for its first answer. It is never the same fact as the empty
    list, which says this reply was handed nothing at all.

    The card starts from nothing again, so the next completed answer opens an
    association of its own and one message is answered exactly once."""
    batch = b.get("batch")
    gap = bool(b.get("batch_gap"))
    b["batch"] = []
    b["batch_gap"] = False
    if gap:
        return None
    return batch if isinstance(batch, list) else []


def _next_reply_id(bid: str) -> str:
    """A completed reply's own name. Callers hold _lock and save.

    Two replies with the same words, and two completed inside one second, are
    two pages of a card's history and every client has to be able to hold them
    apart: a page it is showing, a batch it is drawing and a fold the reader has chosen
    all hang off this name. The counter says what the words and the clock
    cannot."""
    n = int(_state.get("next_reply_id", 1))
    _state["next_reply_id"] = n + 1
    return f"{bid}:{n}"


def _release_unacked() -> None:
    """The short clock behind confirmed delivery: a claim whose token never came
    back through /ack went into a dead connection, so after ACK_GRACE the box
    goes back to the FRONT of its lane's queue, the same move the 15 minute
    steal-back makes. The card falls back to the queued grey the moment the
    claim mask lifts: beneath a claim the state is the "queued" a message from the reader
    put it in, never yellow.

    Only the claim a token was minted for can be released by it: a record left
    behind by a claim that already ended is stale bookkeeping, not a release.
    Callers hold _lock; this both saves and notifies when it moves anything."""
    now = time.time()
    moved = False
    for ow, rec in list(_state.get("ack", {}).items()):
        if not rec or rec.get("confirmed"):
            continue
        if _state["busy"].get(ow) != rec.get("box") or now - rec.get("ts", 0) <= ACK_GRACE:
            continue
        bid = rec["box"]
        _state["busy"][ow] = None
        _state["claimed"][ow] = []
        _state["ack"][ow] = None
        box = _box(bid)
        if box and _waiting(box) and bid not in _state["inbox"]:
            _state["inbox"].insert(0, bid)
        _debug("bounce", bid, owner=_owner_word(ow))
        _log("unacked", bid, f"{ow} hand-off unconfirmed after {ACK_GRACE:.0f}s, box re-queued")
        moved = True
    if moved:
        _save()


def _sweep(persist: bool = True) -> bool:
    """The lazy clock behind green: a flag whose lane's agent has gone quiet
    (_lane_in_touch) comes down, and a card whose flag is not live leaves the
    green states, deferred handing its turn over on the way out (a claim still
    held keeps showing green through _shown's mask regardless). Runs every
    second on the board clock and at /state and /wait, exactly where the ack
    clock is swept, so a drop or an expiry lands within about a second whether
    or not anything reads the board, inside /working itself, and when a quiet
    lane is heard again (_heard). Callers hold _lock. Ordinarily it saves and
    notifies when it moves anything; a route that is already building a
    larger mutation passes persist=False and includes the sweep in its one
    final save."""
    moved = False
    for b in _state["boxes"]:
        if b.get("flag") and not _lane_in_touch(b.get("owner", "facilitator")):
            b["flag"] = False
            moved = True
        if b["state"] in GREEN and not _flag_live(b):
            _handover(b)
            b["state"] = _rest(b)
            moved = True
    # a move an agent asked for under its claim, made once the claim has
    # ended by any way this sweep is behind (_move_after). A close can take
    # an empty card off the board, so the cards are walked from a copy
    for b in [b for b in _state["boxes"] if "move_after" in b]:
        moved = _move_after(b) or moved
    if moved and persist:
        _save()
    return moved


# ---- the phone page and its push notifications ------------------------------
# GET /m is the board for a phone: one card at a time, the project tabs across
# the top, the card list in a drawer off the left edge. The files below are
# what make it installable and let it be told when a card turns to the reader's turn.
PHONE_FILES = {
    "/m": (HERE / "m.html", "text/html; charset=utf-8"),
    "/m-sw.js": (HERE / "m-sw.js", "application/javascript; charset=utf-8"),
    "/m-manifest.json": (HERE / "m-manifest.json", "application/manifest+json; charset=utf-8"),
    "/m-icon-180.png": (HERE / "assets" / "m-icon-180.png", "image/png"),
    "/m-icon-192.png": (HERE / "assets" / "m-icon-192.png", "image/png"),
    "/m-icon-512.png": (HERE / "assets" / "m-icon-512.png", "image/png"),
    # the phone app's own manifest icons; the Mac app's manifest keeps the two above
    "/m-icon-phone-192.png": (HERE / "assets" / "m-icon-phone-192.png", "image/png"),
    "/m-icon-phone-512.png": (HERE / "assets" / "m-icon-phone-512.png", "image/png"),
    # the squid on its own, no background: the phone paints its own home-screen
    # launch image from it, sized to whichever iPhone is asking
    "/m-splash-squid.png": (HERE / "assets" / "m-splash-squid.png", "image/png"),
    # and the painter, shared by the phone page and the sign-in page in front
    # of it, which is the page every new icon is added from
    "/m-splash.js": (HERE / "m-splash.js", "application/javascript; charset=utf-8"),
}
OMNI_FILES = {
    f"/assets/ticket-{number}.webp":
        (HERE / "assets" / f"ticket-{number}.webp", "image/webp")
    for number in range(1, 4)
}
# Web push without a payload: the push service only has to be told "wake the
# phone's worker", and the worker reads /state itself, so nothing here is
# encrypted and the one piece of cryptography left is the VAPID signature, an
# ES256 JWT. The openssl command line does that, so this file stays standard
# library only: openssl makes the key pair once, into a gitignored file beside
# state.json, and signs each token. The DER signature it prints is turned into
# the raw r||s form the JWT wants, which is plain byte handling.
PUSH_KEY_PATH = DATA / "vapid-key.pem"
def _push_contact() -> str:
    """The signed push token's contact, a mailto: or https: address the push
    service may use to reach whoever runs this board. It is read from
    run.config.json (machine-local, gitignored) under "push_contact", so no
    personal address ever sits in the code; Apple's service refuses a token
    whose contact it cannot accept. The placeholder below is what a board with
    no configured contact sends."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
        contact = str(cfg.get("push_contact") or "").strip()
        if contact.startswith(("mailto:", "https:")):
            return contact
    except (OSError, ValueError):
        pass
    return "mailto:facilitator@localhost"


PUSH_CONTACT = _push_contact()   # the token's sub claim, a contact push services may use
PUSH_TTL = 86400                                # seconds a push may wait for a phone that is off
PUSH_REASON_CHARS = 200                         # of a refusing service's own words, the first this many
PUSH_BRIDGE_TIMEOUT = 3.0                       # one local Tailscale status command
TAILSCALE_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"
_push_lock = threading.Lock()
_push_public: bytes | None = None
_push_tokens: dict = {}                         # audience -> (expiry, token), one token serves an hour


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _openssl(args: list, data: bytes = b"") -> bytes:
    """One openssl command with data on its stdin; the bytes it printed.
    Its own words come back as the error when it fails."""
    r = subprocess.run(["openssl", *args], input=data, capture_output=True, timeout=30)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode(errors="replace").strip() or "openssl failed")
    return r.stdout


def _push_key_file() -> Path:
    """The P-256 key pair, made on first need and kept beside state.json."""
    with _push_lock:
        if not PUSH_KEY_PATH.is_file():
            pem = _openssl(["ecparam", "-genkey", "-name", "prime256v1", "-noout"])
            with open(PUSH_KEY_PATH, "wb", opener=_private_opener) as key_file:
                key_file.write(pem)
    return PUSH_KEY_PATH


def _push_public_key() -> bytes:
    """The 65 byte uncompressed point: the last 65 bytes of the DER public
    key openssl prints, which is what the page hands the browser as the
    application server key and what the k= part of the push header carries."""
    global _push_public
    if _push_public is None:
        der = _openssl(["ec", "-in", str(_push_key_file()), "-pubout", "-outform", "DER"])
        point = der[-65:]
        if len(point) != 65 or point[0] != 4:
            raise RuntimeError("unexpected public key shape from openssl")
        _push_public = point
    return _push_public


def _der_to_raw(sig: bytes) -> bytes:
    """An ECDSA signature as openssl prints it (a DER SEQUENCE of two
    INTEGERs) as the 64 raw bytes a JWT carries: r then s, 32 bytes each."""
    if len(sig) < 8 or sig[0] != 0x30:
        raise ValueError("not a DER signature")
    at = 2 if sig[1] < 0x80 else 2 + (sig[1] & 0x7F)
    out = b""
    for _ in range(2):
        if sig[at] != 0x02:
            raise ValueError("not a DER signature")
        n = sig[at + 1]
        value = sig[at + 2:at + 2 + n].lstrip(b"\x00")
        if len(value) > 32:
            raise ValueError("not a P-256 signature")
        out += value.rjust(32, b"\x00")
        at += 2 + n
    return out


def _vapid_token(aud: str) -> str:
    """The signed token for one push service origin, twelve hours long and
    reused for an hour so a burst of pushes does not spawn a burst of
    openssl processes."""
    now = int(time.time())
    hit = _push_tokens.get(aud)
    if hit and hit[0] > now:
        return hit[1]
    dumps = lambda obj: _b64url(json.dumps(obj, separators=(",", ":")).encode())
    signing = (dumps({"typ": "JWT", "alg": "ES256"}) + "." +
               dumps({"aud": aud, "exp": now + 12 * 3600, "sub": PUSH_CONTACT}))
    der = _openssl(["dgst", "-sha256", "-sign", str(_push_key_file())], signing.encode())
    token = signing + "." + _b64url(_der_to_raw(der))
    _push_tokens[aud] = (now + 3600, token)
    return token


def _push_one(sub: dict, payload: bytes) -> tuple:
    """One encrypted push to one subscription: the status the service
    answered and whatever it said about it, or 0 and the reason it could not be
    reached at all. The body is where a push service explains a refusal, and
    throwing it away is why a whole day of 403s could not be explained."""
    endpoint = sub["endpoint"]
    u = urlparse(endpoint)
    aud = f"{u.scheme}://{u.netloc}"
    keys = sub["keys"]
    body = http_ece.encrypt(
        payload,
        private_key=ec.generate_private_key(ec.SECP256R1()),
        dh=base64.urlsafe_b64decode(keys["p256dh"] + "=" * (-len(keys["p256dh"]) % 4)),
        auth_secret=base64.urlsafe_b64decode(keys["auth"] + "=" * (-len(keys["auth"]) % 4)),
        version="aes128gcm",
    )
    req = urllib.request.Request(endpoint, data=body, method="POST", headers={
        "TTL": str(PUSH_TTL),
        "Authorization": f"vapid t={_vapid_token(aud)}, k={_b64url(_push_public_key())}",
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "Content-Length": str(len(body)),
    })
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, ""
    except urllib.error.HTTPError as e:
        try:
            said = e.read().decode("utf-8", "replace")
        except OSError:
            said = ""
        return e.code, " ".join(said.split())   # one line, whatever it sent
    except (urllib.error.URLError, OSError) as e:
        return 0, " ".join(str(getattr(e, "reason", "") or e).split())


def _tailscale_command() -> str | None:
    """The same Tailscale command the bridge uses: PATH first, then the Mac
    app. Finding it afresh means installing or removing it takes effect on the
    next turn without restarting the board."""
    found = shutil.which("tailscale")
    if found:
        return found
    if os.access(TAILSCALE_APP, os.X_OK):
        return TAILSCALE_APP
    return None


def _tailscale_json(ts: str, args: list[str]) -> dict | None:
    """One bounded, read-only Tailscale query. No command output or exception
    text escapes this helper because either may contain private machine data.
    Tailscale's Mac app is also its command, and acts as the command only when
    it sees a terminal's variables; a board started by an app or at login has
    none, so TAILSCALE_BE_CLI, Tailscale's own switch for this, says it outright."""
    try:
        result = subprocess.run([ts, *args], capture_output=True, text=True,
                                encoding="utf-8", env={**os.environ, "TAILSCALE_BE_CLI": "1"},
                                timeout=PUSH_BRIDGE_TIMEOUT)
    except (OSError, subprocess.TimeoutExpired, UnicodeError):
        return None
    if result.returncode != 0:
        return None
    try:
        answer = json.loads(result.stdout)
    except (TypeError, ValueError):
        return None
    return answer if isinstance(answer, dict) else None


def _proxy_targets_board(proxy) -> bool:
    """True only for the IPv4 loopback target used by facilitator bridge."""
    if not isinstance(proxy, str):
        return False
    try:
        target = urlparse(proxy)
        return (target.scheme == "http" and
                target.hostname == "127.0.0.1" and
                target.port == BRIDGE_PORT and target.path in ("", "/") and
                not target.params and not target.query and not target.fragment and
                target.username is None and target.password is None)
    except ValueError:
        return False


def _serve_config_targets_board(config: dict) -> bool:
    """Whether a background or live foreground Serve config exposes this
    board at the root of HTTPS port 443."""
    configs = [config]
    foreground = config.get("Foreground")
    if isinstance(foreground, dict):
        configs.extend(c for c in foreground.values() if isinstance(c, dict))
    for candidate in configs:
        tcp = candidate.get("TCP")
        web = candidate.get("Web")
        if not isinstance(tcp, dict) or not isinstance(web, dict):
            continue
        https = tcp.get("443")
        if not isinstance(https, dict) or https.get("HTTPS") is not True:
            continue
        for host_port, server in web.items():
            if not isinstance(host_port, str) or not isinstance(server, dict):
                continue
            try:
                public = urlparse("//" + host_port)
                on_https = public.hostname is not None and public.port == 443
            except ValueError:
                on_https = False
            handlers = server.get("Handlers")
            root = handlers.get("/") if isinstance(handlers, dict) else None
            if (on_https and isinstance(root, dict) and
                    _proxy_targets_board(root.get("Proxy"))):
                return True
    return False


def _push_bridge_available() -> tuple[bool, str]:
    """A fresh, fail-closed check that this board's phone bridge is usable."""
    ts = _tailscale_command()
    if ts is None:
        return False, "tailscale unavailable"
    status = _tailscale_json(ts, ["status", "--json"])
    if status is None:
        return False, "tailscale status unavailable"
    if status.get("BackendState") != "Running":
        return False, "tailscale disconnected"
    serve = _tailscale_json(ts, ["serve", "status", "--json"])
    if serve is None:
        return False, "serve status unavailable"
    if not _serve_config_targets_board(serve):
        return False, "bridge not serving this board"
    return True, ""


def _push_rec(endpoint: str) -> str:
    """A short stable name for one stored subscription, so a phone's link can be
    followed through the log over days. It is a hash of the endpoint and the
    endpoint itself is never written; the same endpoint always gives the same
    name, a new subscription a new one."""
    return hashlib.sha256(endpoint.encode("utf-8", "replace")).hexdigest()[:8]


def _push_turn(bid: str) -> None:
    """Every subscribed phone is told once that a card turned to the reader's turn.
    Runs on its own thread: it reads the subscriptions under the lock, checks
    that Tailscale is connected and serving this board before each send, talks
    to push services with the lock released, and takes it again only to keep
    successes or drop subscriptions the services report gone and the ones
    whose sign-in has ended."""
    with _lock:
        subs = list(_state.get("push_subs", []))
        box = _box(bid)
        payload = json.dumps({"box": bid, "title": (box or {}).get("title") or "facilitator"},
                             separators=(",", ":")).encode()
    gone = []
    gone_status = {}
    ended = set()   # (endpoint, session) of the ones whose sign-in has ended
    worked = None
    for sub in subs:
        # A sign-out, a password change or 30 days unused ends a sign-in, and
        # with it delivery as well as HTTP access. Its subscription is skipped,
        # said so once, and dropped below; a phone that signs in again sends
        # its subscription again. Pre-upgrade subscriptions have no session and
        # go the same way.
        if _BRIDGE_AUTH is None or not _BRIDGE_AUTH.has_session_digest(sub.get("session")):
            _info("pushsession", bid, rec=_push_rec(sub.get("endpoint", "")),
                  reason="no live session", count=len(subs))
            if _BRIDGE_AUTH is not None:
                ended.add((sub.get("endpoint"), sub.get("session")))
            continue
        # Probe immediately before every service call. A bridge can go down
        # while an earlier phone's push service is answering, and that must
        # close the gate for every subscription still waiting in this turn.
        available, reason = _push_bridge_available()
        if not available:
            _info("pushskip", bid, reason=reason)
            break
        # the host, never the endpoint: the endpoint is the phone's own address
        # and identifies the device, so it is on the keep-out list
        host = urlparse(sub.get("endpoint", "")).netloc
        rec = _push_rec(sub.get("endpoint", ""))
        try:
            code, said = _push_one(sub, payload)
        except Exception as e:   # a signing failure: reported, never fatal
            # the type alone: openssl's own words name the key file's path
            _error("pushfail", bid, host=host, rec=rec, reason=type(e).__name__)
            continue
        reason = said[:PUSH_REASON_CHARS] if code else ("unreachable " + said).strip()
        _info("push", bid, host=host, rec=rec, status=code or None, reason=reason or None)
        if 200 <= code < 300:
            worked = host
        if code in (404, 410):
            gone.append(sub["endpoint"])
            gone_status[sub["endpoint"]] = code
    if gone or worked or ended:
        with _lock:
            if worked:
                # what the next start line reads, so a board coming back up can
                # say when a phone was last actually reached
                _state["push_last_ok"] = {"ts": time.time(), "host": worked}
            dropped = []
            if gone or ended:
                held = _state.get("push_subs", [])
                dropped = [s["endpoint"] for s in held if s.get("endpoint") in gone]
                # an ended one goes only if it still names the ended sign-in: a
                # phone that signed in again meanwhile has sent a new record
                _state["push_subs"] = [s for s in held if s.get("endpoint") not in gone
                                       and (s.get("endpoint"), s.get("session")) not in ended]
            _save()
            for endpoint in dropped:
                _info("pushgone", bid, rec=_push_rec(endpoint), status=gone_status[endpoint],
                      count=len(_state["push_subs"]))


# ---- operations: a receipt kept beside the effect ----------------------------
# A phone a room and a radio away from this server can lose a reply after the
# server has already done what it asked. It cannot tell a lost reply from a
# lost request, so it sends its command again, and without a receipt the
# board would carry the same message twice. A command may therefore name an
# operation id, minted by the caller before the first try and reused on every
# retry. The first try's result is written into state.json in the same rename
# that writes the effect, so a reader can never see one without the other, and
# a retry answers with the stored result and changes nothing. A used id with a
# different payload is refused rather than quietly applied. Callers that send
# no id, the desktop and the agents, land exactly as they always did.
#
# What is promised: a retry within OP_RETENTION of an id the board has
# committed returns the committed result and applies nothing. What is not: an
# id older than that is forgotten and would apply again, so a client stops
# retrying long before the window closes; and the transcript row is written
# only after the state is installed, so a crash between the two loses the row
# rather than duplicating it, and a replay writes none. Every row still carries
# the id and /thread reads each id once, as a guard for rows written by older
# code or by hand.

def _op_id_ok(op: str) -> bool:
    return 8 <= len(op) <= 64 and set(op) <= OP_ID_CHARS


def _fingerprint(*parts: str) -> str:
    """What a payload looks like to the receipt, so a reused id carrying other
    words is caught. A digest and never the words: the receipt outlives the
    request by days and message text has no business in it twice."""
    return hashlib.sha256("\x1f".join(parts).encode("utf-8", "surrogatepass")).hexdigest()[:32]


def _op_record(op: str) -> dict | None:
    """The receipt for an id, or None once it has aged past OP_RETENTION: a
    receipt past the window is forgotten whether or not the prune has run,
    so the answer to a client never depends on what else the board did."""
    rec = _state.get("ops", {}).get(op)
    if rec is None or time.time() - rec.get("ts", 0) > OP_RETENTION:
        return None
    return rec


def _op_lookup(op: str, fp: str) -> tuple[str, dict | None]:
    """"none" for an id the board has not seen, "same" with the stored record
    for a genuine retry, "mismatch" for the same id under other words."""
    rec = _op_record(op)
    if rec is None:
        return "none", None
    return ("same" if rec.get("fp") == fp else "mismatch"), rec


def _op_commit(op: str, fp: str, kind: str, box: str, result: dict) -> None:
    """The receipt, written into the state the caller is about to save, and the
    old receipts let go here rather than on a clock of their own.

    Two rules, so an eviction can never turn a live retry into a fresh action.
    A receipt past the retention window is dropped, always. If the store is
    still over the soft cap, the oldest are dropped toward it, but only ones
    already older than the floor: a receipt young enough that a phone could
    still be sending its id is kept whatever the count, so a retry always finds
    it and answers from it instead of landing twice. Under one person's use the
    count never nears the cap, so in practice only the retention rule ever runs."""
    ops = _state.setdefault("ops", {})
    now = time.time()
    ops[op] = {"kind": kind, "box": box, "fp": fp, "result": result, "ts": now}
    for k in [k for k, r in ops.items() if now - r.get("ts", 0) > OP_RETENTION]:
        del ops[k]
    if len(ops) > OP_KEEP:
        evictable = sorted((r.get("ts", 0), k) for k, r in ops.items()
                           if now - r.get("ts", 0) > OP_EVICT_FLOOR)
        for _ts, k in evictable[:len(ops) - OP_KEEP]:
            del ops[k]


def _op_status(op: str) -> dict:
    """What a phone asks on waking: did this land. unknown means the board has
    no receipt within the window, which within the window means it did not."""
    rec = _op_record(op)
    if rec is None:
        return {"status": "unknown"}
    return {"status": "applied", "kind": rec["kind"], "box": rec.get("box"), "result": rec["result"]}


# ---- what the phone reads ------------------------------------------------------
# The phone reads through a tunnel, so it names the
# revision it has and gets a short answer when nothing has changed, and when
# something has, the cards with the fields the phone draws and none of the
# rest. The live section rides on every answer because it is not part of the
# saved state and so never moves the revision.
#
# Those fields for 700 cards are about 800 KB, and every save sent all of it
# again, over a link that takes seconds for it. So the board remembers, for its
# last PHONE_KEPT readings, a fingerprint of each card exactly as it was sent,
# and a phone that names a reading this run made gets only the cards whose
# fingerprint has moved since. The fingerprint is of the bytes sent and not of
# the saved card, so no change the phone would see can be missed whatever made
# it. A card read twice at one revision that did not read the same both times
# (the clock alone moves no revision) is sent to every phone holding
# that revision. A restart forgets the readings, and a phone holding one from
# before it gets the whole board.

PHONE_KEPT = 32          # readings whose cards are remembered, the newest kept
PHONE_GZIP_MIN = 256     # a shorter answer goes as it is: gzip saves little on it
# this run's name for its readings: a phone names it back beside the revision
# it holds, and a reading made by any other run is never built on. every reading
# carries it, so a phone also learns from it that the board has started again
PHONE_EPOCH = secrets.token_hex(4)
# rev -> (the card ids in board order, {id: fingerprint, or None once the card
# has read two ways at that revision}), or None for a revision never built on
_phone_kept: dict = {}

# The files the phone page loads, beside this one: the page (with the two sheets
# it goes out with, PHONE_SHEETS), the shared scripts and sheets it asks for at
# load or on first use, and its worker, which the browser only takes up again
# when the page is opened. A merge changes them on disk without restarting the
# board, and an open page keeps running the code it loaded, so every phone
# reading names them by a mark ("page") and the page reloads itself when the
# mark moves (m.html). The vendored editor and the font files are left out: they
# are prebuilt and do not change with a merge, and the worker keeps its own copy
# of the editor and the board's font sheet until a new cache name in m-sw.js,
# which is in the list
PHONE_CODE = (
    "m.html", "m-sw.js", "card-tokens.css", "home-widgets.css",
    "card-markdown.js", "card-logic.js", "magic-box.js", "card-report.js", "compose-format.js",
    "dictation.js", "dictation-worklet.js", "home-widgets.js", "m-splash.js", "board-line.js",
    "folder-picker.js", "folder-picker.css",
)
_phone_code_seen: tuple = (None, None)   # (each file's stamp, the mark worked out from them)
# The files the Mac board's page loads, by the same rule: the page, its sheets
# and the shared scripts it asks for at load or on first use, and its two
# workers. Every /state reading names them by a mark ("code") and the board's
# page reloads itself when the mark moves (index.html), as the phone's does. The
# phone page the board shows as its narrow view is the phone's own mark's. The
# vendored editor, graph-force.js and the font files are left out, as above
BOARD_CODE = (
    "index.html", "sw.js", "card-tokens.css", "home-widgets.css",
    "card-markdown.js", "card-logic.js", "board-settings.js", "mac-phone-view.js", "board-line.js",
    "board-line-worker.js", "magic-box.js", "hover-labels.js", "card-report.js", "compose-format.js",
    "dictation.js", "dictation-worklet.js", "home-widgets.js", "folder-picker.js", "folder-picker.css",
    "graph.js", "graph.css",
)
_board_code_seen: tuple = (None, None)   # as _phone_code_seen, for BOARD_CODE


def _code_mark(names: tuple, seen: tuple) -> tuple:
    """(each file's stamp, the mark): the mark is the first 12 hex characters
    of a SHA-256 over names, each file's name then its bytes, in the list's
    order. Each file's stamp (modification time, size and inode) is read on
    every call and the files are read and hashed again only when a stamp has
    moved from the ones in seen, the pair last worked out."""
    stamps = []
    for name in names:
        try:
            info = (HERE / name).stat()
            stamps.append((info.st_mtime_ns, info.st_size, info.st_ino))
        except OSError:
            stamps.append(None)
    stamps = tuple(stamps)
    if seen[0] == stamps:
        return seen
    digest = hashlib.sha256()
    for name in names:
        try:
            data = (HERE / name).read_bytes()
        except OSError:
            data = None
        digest.update(name.encode() + b"\0")
        digest.update(b"\0" if data is None else b"\1" + len(data).to_bytes(8, "big") + data)
    return (stamps, digest.hexdigest()[:12])


def _phone_code_mark() -> str:
    """The mark of PHONE_CODE (_code_mark). While an update this server
    started runs, the mark from before it stands, for the reason
    _reading_version gives."""
    global _phone_code_seen
    if _update_running() and _phone_code_seen[1] is not None:
        return _phone_code_seen[1]
    _phone_code_seen = _code_mark(PHONE_CODE, _phone_code_seen)
    return _phone_code_seen[1]


def _board_code_mark() -> str:
    """The mark of BOARD_CODE, as _phone_code_mark is of PHONE_CODE."""
    global _board_code_seen
    if _update_running() and _board_code_seen[1] is not None:
        return _board_code_seen[1]
    _board_code_seen = _code_mark(BOARD_CODE, _board_code_seen)
    return _board_code_seen[1]


def _phone_box(b: dict) -> dict:
    ow = b.get("owner", "facilitator")
    return {
        "id": b["id"], "bucket": b["bucket"], "title": b["title"],
        "replyFull": b.get("reply_full", b.get("reply", "")),
        "done": b["done"], "replies": b["replies"], "olderReplies": _older_replies(b),
        "ball": b.get("ball", "you"),
        "docked": b.get("docked", False), "dockedTs": b.get("docked_ts", 0),
        "parked": b.get("parked", False), "ts": b.get("ts", 0), "owner": ow,
        "parkedTs": b.get("parked_ts", 0), "doneTs": b.get("done_ts", 0),
        "pending": len(b["pending"]),
        "pendingTexts": [m["text"] for m in b["pending"]],
        "pendingStamps": [m.get("ts", 0) for m in b["pending"]],
        # the operation id each queued message was sent under, or null for a
        # message that came without one: the phone matches its own rows by it
        "pendingOps": [m.get("op") for m in b["pending"]],
        # "agent" for each queued message an agent sent for the reader, null
        # for the reader's own: the bubble holding it carries the robot
        "pendingBy": [_sender(m).get("by") for m in b["pending"]],
        # "dictation" for each one sent with dictated words in it, null for
        # any other: its row carries the microphone (_dictated)
        "pendingVia": [_dictated(m).get("via") for m in b["pending"]],
        # where each queued message stands with the agent, and what a saved
        # note has already taken toward the answer still to come (_pending_states)
        "pendingStates": _pending_states(b),
        "notedTexts": _noted_texts(b),
        **_card_refs_reading(b),
        **_reply_report_reading(b),
        "agentTs": b.get("agent_ts", 0), "agent": b.get("agent", ""), "seen": b.get("seen", 0), "turnTs": b.get("turn_ts", 0),
        # the card's last COMPLETED reply: its own name, when it was completed,
        # and the messages it was given, which is what the box above the answer
        # is drawn from. replyKind says what wrote the words the card is
        # showing, so a page knows whether that reply is the text on the card or
        # a page standing behind a progress note. answered is null when the
        # board recorded no association, which is never a batch of none
        "replyKind": b.get("reply_kind", ""),
        "replyId": b.get("reply_id", ""),
        "replyTs": b.get("reply_ts", 0),
        "answered": _answered_out(b.get("answered"), b.get("owner", "facilitator")),
        "writing": _state["busy"].get(ow) == b["id"],
        "bg": _flag_live(b), "state": _shown(b),
        # the card's magic box, only on a card that has one, as the board's
        # reading carries it: the phone shows it in the card list's drawer
        **({"magic": b["magic"]} if b.get("magic") else {}),
        # the ready-to-test marker, a durable per-card flag; the page paints it
        # only while the card is actually awaiting the reader
        "testing": bool(b.get("testing", False)),
    }


def _operator_holds(ow: str, connected: bool) -> bool:
    """Whether the lane's agent is the operator's, which it starts again by
    itself on the lane's next card: the operator has listened on the lane and
    the lane's operator is connected now: this Mac's (connected), or for a
    lane on a paired server, that server's, when it starts agents. Such a lane
    is not offline when its agent is only off (agents that go off after a
    quiet time, app/agent_operator/lanes.py). Callers hold _lock."""
    if _state.get("listeners", {}).get(ow) != "operator":
        return False
    server = _lane_server(ow)
    if not server:
        return connected
    return _remote is not None and _remote.is_up(server) and _remote.starts_agents(server)


def _operator_connected() -> bool:
    return bool(_remote is not None and _remote.mac_operator()["connected"])


def _live_section() -> dict:
    now = time.time()
    connected = _operator_connected()
    return {
        "listening": _listening(),
        "listenerGap": {ow: round(now - _last_wait.get(ow, 0.0), 1) for ow in OWNERS},
        "agents": {ow: {
            "name": _agent_names.get(ow) or "claude",
            "alive": _waiters.get(ow, 0) > 0 or (now - _last_wait.get(ow, 0.0)) < 900 or bool(_state["busy"].get(ow))
                     or _operator_holds(ow, connected),
        } for ow in OWNERS},
        # each server's link, on every reading: it moves without the revision
        "remote": _remote_reading(),
        # and the card each lane's agent is writing words on, which moves without it too
        "agentTyping": _agent_typing_reading(),
        # and the agents that stopped unexpectedly, whose pop-ups are still to show
        "crashes": _crash_reading(),
        # and the downloads the agents wait on, which cover the board while they run
        "setup": _setup_reading(),
    }


def _agent_typing_reading() -> dict:
    """{lane: card} for each lane whose agent is writing words on the card it
    holds: the operator said so (POST /agent-typing) less than AGENT_TYPING_HOLD
    ago, under the claim the lane holds now. The reply landing ends that claim,
    so the sign goes with the reply, and a claim made on the card after it has a
    receipt of its own, so what was said under the last one shows nothing.
    Callers hold _lock."""
    now = time.time()
    out = {}
    for ow, (bid, claim, at) in list(_agent_typing.items()):
        if now - at >= AGENT_TYPING_HOLD:
            del _agent_typing[ow]
        elif _held_under(ow, bid, claim):
            out[ow] = bid
    return out


def _held_under(ow: str, bid: str, claim: str | None) -> bool:
    """Whether the lane holds the card under the claim with this receipt.
    Callers hold _lock."""
    rec = (_state.get("ack") or {}).get(ow) or {}
    return bool(claim) and _state["busy"].get(ow) == bid and rec.get("box") == bid and rec.get("token") == claim


def _remote_reading() -> dict:
    """{servers: {id: {name, up, faded}}}: what the pages fade a server's
    projects by. Empty on a board that runs no links."""
    return {"servers": _remote.status() if _remote is not None else {}}


def _phone_state(since: int | None, ops: list[str], epoch: str = "") -> bytes:
    """The reading, as the bytes that are sent. Callers hold _lock and have
    swept the clocks. epoch is the run the phone's held reading came from,
    named by a phone that can take the changed cards alone."""
    rev = _state.get("rev", 0)
    # the version the board shows, on every reading, changed or not: a phone
    # open across an update reloads itself onto the new one (m.html) once the
    # update is through (_reading_version). the run and the mark of the page's
    # own code go on every reading too: a phone shows the board restarting when
    # the run changes, and reloads onto new code when the mark does (m.html)
    out = {"rev": rev, "changed": since is None or since != rev, "now": time.time(), "incidentSchema": INCIDENT_SCHEMA,
           "version": _reading_version(), "epoch": PHONE_EPOCH, "page": _phone_code_mark(), "live": _live_section()}
    # speech to text, on every reading while it is on, as on the Mac's
    speech = _speech_reading()
    if speech:
        out["speech"] = speech
    cards: list[str] = []
    if out["changed"]:
        qpos, seen = {}, {ow: 0 for ow in OWNERS}
        for i in _state["inbox"]:
            ow = (_box(i) or {}).get("owner", "facilitator")
            seen[ow] += 1
            qpos[i] = seen[ow]
        ids, texts, marks = [], [], {}
        for b in _state["boxes"]:
            one = _phone_box(b)
            one["queuePos"] = qpos.get(b["id"], 0)
            text = json.dumps(one)
            ids.append(b["id"])
            texts.append(text)
            marks[b["id"]] = hashlib.blake2b(text.encode(), digest_size=16).digest()
        base = _phone_kept.get(since) if epoch == PHONE_EPOCH else None
        _phone_keep(rev, ids, marks)
        out.update({
            "title": _state.get("title", "facilitator"),
            "tabs": _state.get("tabs", {"order": [], "closed": []}),
            "pwds": _lane_pwds(), "projects": _state.get("projects", []),
        })
        if base is None:
            cards = texts
        else:
            out.update(_phone_delta(since, base, ids))
            cards = [t for i, t in zip(ids, texts) if base[1].get(i) != marks[i]]
    if ops:
        out["ops"] = {op: _op_status(op) for op in ops if _op_id_ok(op)}
    body = json.dumps(out)
    if out["changed"]:
        # the cards are JSON already, made once for their fingerprints, and go in
        # as the last field exactly as json.dumps would have written them
        body = body[:-1] + ', "boxes": [' + ", ".join(cards) + "]}"
    return body.encode()


def _phone_keep(rev: int, ids: list[str], marks: dict) -> None:
    """What was sent at this revision, kept for the phones that come to hold it.
    Read again at the same revision, a card that no longer reads the same is
    marked as unknown there, so every phone holding that revision is sent it;
    the board's order cannot move without a save, but if it ever did, nothing
    would be built on that revision again."""
    if rev not in _phone_kept:
        _phone_kept[rev] = (ids, marks)
        while len(_phone_kept) > PHONE_KEPT:
            del _phone_kept[next(iter(_phone_kept))]
        return
    kept = _phone_kept[rev]
    if kept is None:
        return
    if kept[0] != ids:
        _phone_kept[rev] = None
        return
    for i, mark in marks.items():
        if kept[1][i] != mark:
            kept[1][i] = None


def _phone_delta(since: int, base: tuple, ids: list[str]) -> dict:
    """Everything but the cards a phone holding the reading at since needs: the
    ids gone since, where each new card sits, and the count it checks its board
    by. The page's own rebuild (mergeReading in m.html) is played here first,
    and when it would not come out in the board's order the whole order is sent
    instead."""
    held, held_marks = base
    now = set(ids)
    out = {"delta": since, "count": len(ids)}
    gone = [i for i in held if i not in now]
    if gone:
        out["gone"] = gone
    after, prev = {}, ""
    for i in ids:
        if i not in held_marks:
            after[i] = prev
        prev = i
    order = [i for i in held if i in now]
    for i, before in after.items():
        order.insert(order.index(before) + 1 if before else 0, i)
    if order != ids:
        out["ids"] = ids
    elif after:
        out["after"] = after
    return out


def _takes_gzip(accept: str) -> bool:
    """Whether an Accept-Encoding header takes gzip: named with a weight above
    zero, or not named and covered by a * above zero. A request with no such
    header takes the bytes as they are."""
    star = False
    for part in accept.split(","):
        name, *params = [p.strip() for p in part.split(";")]
        weight = 1.0
        for p in params:
            key, _, value = p.partition("=")
            if key.strip().lower() == "q":
                try:
                    weight = float(value)
                except ValueError:
                    weight = 0.0
        if name.lower() == "gzip":
            return weight > 0
        if name == "*":
            star = weight > 0
    return star


def _phone_answer(body: bytes, gzip_ok: bool, ctype: str = "application/json") -> Response:
    """The phone's reading (or a page or file, by its ctype), gzip compressed
    when the phone takes it and it is long enough to be worth it. Vary says the
    bytes depend on what was accepted, so nothing between the board and the
    phone keeps one for another."""
    headers = {"Cache-Control": "no-store", "Vary": "Accept-Encoding"}
    if gzip_ok and len(body) >= PHONE_GZIP_MIN:
        body = gzip.compress(body, compresslevel=6, mtime=0)
        headers["Content-Encoding"] = "gzip"
    return Response(body, status_code=200, media_type=ctype, headers=headers)


# what the board sends as it is read from its files: pages, scripts and sheets.
# Pictures, fonts and the like are already compressed and go out as they are
PACKED_TYPES = ("text/", "application/javascript")


def _packed(q: Query, body: bytes, ctype: str):
    """A page, script or sheet of the board's, as the answer route takes it: the
    plain (200, body, ctype), or the same gzip compressed (as a reading is) when
    the browser takes gzip, on the board's port and the phone's alike."""
    if ctype.startswith(PACKED_TYPES):
        return _phone_answer(body, _takes_gzip(q.accept_encoding), ctype)
    return 200, body, ctype


def _ui_state() -> dict:
    """The whole board, for the desktop pages and any older caller. Callers hold _lock."""
    st = _state
    qpos, seen = {}, {ow: 0 for ow in OWNERS}  # queue position within each lane
    for i in st["inbox"]:
        ow = (_box(i) or {}).get("owner", "facilitator")
        seen[ow] += 1
        qpos[i] = seen[ow]
    return {
        "boxes": [
            {
                "id": b["id"], "bucket": b["bucket"], "title": b["title"],
                # reply remains the full-text compatibility field for older
                # clients. Current surfaces consume the explicit variants.
                "reply": b.get("reply_full", b.get("reply", "")),
                "replyFull": b.get("reply_full", b.get("reply", "")),
                "replyShort": b.get("reply_short", b.get("reply_full", b.get("reply", ""))),
                "done": b["done"], "replies": b["replies"],
                # how many older pages the card's reply history holds, the
                # live one excluded: exactly what the arrows in the card's top
                # bar walk. It rides in with the card so the marks are right in
                # the frame the card first draws in, rather than a thread
                # request later. replies above counts progress notes too and
                # is no answer to this
                "olderReplies": _older_replies(b),
                "ball": b.get("ball", "you"),
                "docked": b.get("docked", False),
                "parked": b.get("parked", False),
                # Each resting section lists by when the card entered it;
                # its time is 0 while the card is outside that section.
                "dockedTs": b.get("docked_ts", 0),
                "parkedTs": b.get("parked_ts", 0),
                "doneTs": b.get("done_ts", 0),
                "ts": b.get("ts", 0),
                "context": b.get("context", ""),
                "owner": b.get("owner", "facilitator"),
                "pending": len(b["pending"]),
                "pendingTexts": [m["text"] for m in b["pending"]],
                # send times matching pendingTexts one to one; 0 for
                # entries queued before times were recorded, which the
                # page shows unstamped
                "pendingStamps": [m.get("ts", 0) for m in b["pending"]],
                # the operation id each queued message was sent under, or null
                # for one that came without: the page keeps its own sent bubble
                # by it, as the phone does, since the words saved can differ
                # from the words typed (_curse_free)
                "pendingOps": [m.get("op") for m in b["pending"]],
                # who sent each, matching pendingTexts one to one: "agent" for
                # a message an agent sent for the reader, null for the reader's
                # own. the bubble holding an agent's message carries the robot
                "pendingBy": [_sender(m).get("by") for m in b["pending"]],
                # "dictation" for each sent with dictated words in it, null for
                # any other, one to one: its row carries the microphone
                "pendingVia": [_dictated(m).get("via") for m in b["pending"]],
                # where each queued message stands with the agent, one entry per
                # pendingTexts entry: sent or delivered, and the messages a
                # saved note has already taken toward the answer still to come,
                # which are read and no longer queued (_pending_states, _noted_texts)
                "pendingStates": _pending_states(b),
                "notedTexts": _noted_texts(b),
                # the cards the queued messages and the reply name by [[title]],
                # {title: id} as they were found when each was written, only on
                # a card that has any (_card_refs_reading)
                **_card_refs_reading(b),
                **_reply_report_reading(b),
                "ws": b.get("ws"), "task": b.get("task"),
                # the card's own worktree, empty for a card that has never
                # been moved; the bar reads the lane's standing branch then
                "worktree": b.get("worktree", ""),
                "agentTs": b.get("agent_ts", 0),
                # the class name of the agent whose reply last landed on the
                # card, empty for a card no named agent has answered
                "agent": b.get("agent", ""),
                # the card's last COMPLETED reply, which is what the box over
                # the answer is drawn from: the board's own name for it, when
                # it was completed, and the exact messages it was given. the
                # agent stamp above moves on a progress note as well and so
                # cannot mean any of this. replyKind says what wrote the words
                # the card is showing, so a page can tell a reply standing on
                # the card from one standing behind a note, and answered is
                # null when the board recorded no association at all, which is
                # never the same fact as a reply that was handed nothing
                "replyKind": b.get("reply_kind", ""),
                "replyId": b.get("reply_id", ""),
                "replyTs": b.get("reply_ts", 0),
                "answered": _answered_out(b.get("answered"), b.get("owner", "facilitator")),
                # replies already read, the board's record rather than one
                # browser's: the page bolds a card whose reply count has
                # passed this, on whichever device is looking
                "seen": b.get("seen", 0),
                # when the card last turned to the reader's turn: the phone's push
                # handler reads the board and names the card that turned last
                "turnTs": b.get("turn_ts", 0),
                "engine": b.get("engine", "claude"),
                "writing": st["busy"].get(b.get("owner", "facilitator")) == b["id"],
                # green only while the flag is up and the lane's agent is
                # in touch: an agent that stopped cannot keep a card green
                "bg": _flag_live(b),
                # the single source of truth for color and sort: the
                # machine's state through the shelf mask, beside the raw
                # flags above so the page never has to reconcile them
                "state": _shown(b),
                # the ready-to-test marker, a durable per-card flag; the page
                # paints it only while the card is actually awaiting the reader
                "testing": bool(b.get("testing", False)),
                "queuePos": qpos.get(b["id"], 0),
                # the card's magic box, only on a card that has one: whether it
                # is open, what kind it holds and its revision. what it holds
                # is read from /magic/body, so this reading stays small
                **({"magic": b["magic"]} if b.get("magic") else {}),
            }
            for b in st["boxes"]
        ],
        # the revision this snapshot is of: every saved change moves it, so a
        # reader holding one can tell whether a later answer is newer
        "rev": st.get("rev", 0),
        # the settings' own revision, apart from the board's: a page that sees
        # it move reads /settings again, so a box arranged in one window
        # reaches the others without the board itself changing
        "settingsRev": _settings_rev(),
        # the board's own clock when this reading was made, the way the phone's
        # readings already carry it: a page names the moment of a click by it,
        # so the times it sends back are the board's and not the browser's
        "now": time.time(),
        # the mark of the board page's own files: a page open across a merge
        # that changed them reloads itself onto them (index.html)
        "code": _board_code_mark(),
        # the board's folder is the checkout, not app/ inside it: the command
        # and the agent skill compare this with the checkout to know the board
        # is theirs, and a board from before the move named the checkout too
        "pwd": str(CLONE),
        "pwds": _lane_pwds(),
        "projects": st.get("projects", []),
        # each server's link: whether it is up, and whether it has been down
        # long enough that the pages fade that server's projects
        "remote": _remote_reading(),
        # what is off and why while Tailscale Serve is held (ServeHold), for
        # the board's own line; absent once the check has found no old rule
        **({"phoneOff": _serve_hold} if _serve_hold is not None else {}),
        "busy": st["busy"],
        # the card each lane's agent is writing words on now, {lane: card}: the
        # pages draw a turning symbol and a word under the person's last message
        # there
        "agentTyping": _agent_typing_reading(),
        # the agents that stopped unexpectedly while working on a card, whose
        # pop-ups are still to show (_crash_reading)
        "crashes": _crash_reading(),
        "queued": len(st["inbox"]),
        "title": st.get("title", "facilitator"),
        # the lane whose own internal folder feeds the image panel, read
        # from run.config.json; empty leaves the panel off on every tab
        "imagePanelLane": IMAGE_PANEL_LANE,
        # the Spotify app client id the player signs in with, read from
        # run.config.json; empty turns the connect stub into a create prompt
        "spotifyClientId": SPOTIFY_CLIENT_ID,
        # the lanes the file navigator mounts on, read from run.config.json;
        # empty leaves the panel off on every tab
        "navigatorLanes": list(NAV_LANES),
        # the one tab bar both pages draw: the lane order and the lanes that
        # are closed. An empty order means no arrangement has been saved
        "tabs": st.get("tabs", {"order": [], "closed": []}),
        "listening": _listening(),
        "everListened": st.get("ever_listened", {}),
        "workspaces": st.get("workspaces", {}),
        # each project's view pages, in the order the foot of the workspace
        # draws them. A lane with an empty list has had all of its pages
        # removed; a lane absent from the map has never been migrated
        "pages": st.get("pages", {}),
        # the quick notes without their words: enough for a card to show that a
        # note is attached to it. the words travel only on the note routes, so
        # a reading, taken far more often, never carries them
        **({"quicknotes": [_quicknote_meta(n) for n in st.get("quicknotes", [])]} if QUICK_NOTES_ON else {}),
        "listenerGap": {ow: round(time.time() - _last_wait.get(ow, 0.0), 1) for ow in OWNERS},
        "agents": _agents_reading(),
        # speech to text, only while it is on: {provider}, which arms the
        # reply boxes' holds (speech to text, below)
        **({"speech": speech} if (speech := _speech_reading()) else {}),
    }


def _listening() -> dict:
    """Whether each lane has a listener's /wait open now. Callers hold _lock."""
    return {ow: _waiters.get(ow, 0) > 0 for ow in OWNERS}


def _agents_reading() -> dict:
    """The row tag's truth, as the board's reading carries it: the lane's last
    stated agent name, and alive meaning connected now, seen within the steal
    window, or holding a card. Callers hold _lock."""
    st = _state
    connected = _operator_connected()
    return {ow: {
        "name": _agent_names.get(ow) or "claude",
        "alive": _waiters.get(ow, 0) > 0
                 or (time.time() - _last_wait.get(ow, 0.0)) < 900
                 or bool(st["busy"].get(ow))
                 or _operator_holds(ow, connected),
        # the operator's lane, its agent perhaps off: the offline banner stays away
        "operator": _operator_holds(ow, connected),
        # alive but absent from the listening call for over a minute,
        # holding nothing and with no live job registered: the agent is
        # working off the record and the bar says so
        "offrecord": _waiters.get(ow, 0) == 0 and st["busy"].get(ow) is None
                     and not _operator_holds(ow, connected)
                     and 60 < (time.time() - _last_wait.get(ow, 0.0)) < 900
                     and not any(
                         _flag_live(b)
                         for b in st["boxes"] if b.get("owner", "facilitator") == ow),
    } for ow in OWNERS}


# ---- what the Mac board reads, lean ---------------------------------------------
# The Mac page reads the board whenever its live line says the board changed,
# and every 1.2 s while that line is down, and on a board of about a thousand
# cards the whole board is 2.4 MB a time for the page to take in, almost all of
# it what it already holds. So it reads the way the phone does: it names the
# revision it holds (since) and the run that reading came from (delta, this
# run's PHONE_EPOCH), and when the board still remembers what it sent at that
# revision the answer is only what differs. The cards by the phone's rule, a
# fingerprint of the bytes each was sent as and the phone's rebuild of the order
# (_phone_delta); the reading's other fields by the same rule, each one whole.
# What is kept is the desk's own, its cards being another shape than the
# phone's. A field or card that read two ways at one revision (a listener
# coming, the clock) is sent to every page holding that
# revision, so whatever made a change, the page cannot miss it.
#
# Unlike the phone's, the answer never stops at "nothing new": the cards and
# fields are fingerprinted on every reading, since some of them move with no
# save at all. /state with no since answers exactly as it always has, so no
# other reader sees any of this.

DESK_KEPT = 32           # readings whose cards and fields are remembered, the newest kept
# rev -> [the card ids in board order, {id: fingerprint or None},
# {field: fingerprint or None}, fingerprint of the fields' names in order or
# None], or None for a revision never built on
_desk_kept: dict = {}


def _mark(text: str) -> bytes:
    return hashlib.blake2b(text.encode(), digest_size=16).digest()


def _desk_reading(reading: dict, since: int | None, epoch: str) -> bytes:
    """The /state reading as the bytes sent to a page that named since: whole,
    with epoch beside it, or, built on the reading the page holds, {delta: the
    revision built on, rev, epoch, count, the order's gone, after or ids as the
    phone's, keys: the reading's field names in order, only when they are not
    the ones held, set: the fields that differ, boxes: the cards that differ}.
    Callers hold _lock."""
    rev = reading.get("rev", 0)
    ids, texts, marks = [], [], {}
    for b in reading["boxes"]:
        text = json.dumps(b)
        ids.append(b["id"])
        texts.append(text)
        marks[b["id"]] = _mark(text)
    fields = {k: json.dumps(v) for k, v in reading.items() if k != "boxes"}
    field_marks = {k: _mark(t) for k, t in fields.items()}
    keys = list(reading)
    keys_mark = _mark(json.dumps(keys))
    base = _desk_kept.get(since) if since is not None and epoch == PHONE_EPOCH else None
    _desk_keep(rev, ids, marks, field_marks, keys_mark)
    if base is None or len(set(ids)) != len(ids):
        # whole, in the order /state writes it, epoch last
        rest = json.dumps({**{k: v for k, v in reading.items() if k != "boxes"}, "epoch": PHONE_EPOCH})
        return ('{"boxes": [' + ", ".join(texts) + "], " + rest[1:]).encode()
    out = {"delta": since, "rev": rev, "epoch": PHONE_EPOCH, **_phone_delta(since, (base[0], base[1]), ids)}
    if base[3] != keys_mark:
        out["keys"] = keys
    changed = [json.dumps(k) + ": " + t for k, t in fields.items() if base[2].get(k) != field_marks[k]]
    cards = [t for i, t in zip(ids, texts) if base[1].get(i) != marks[i]]
    body = json.dumps(out)
    return (body[:-1] + ', "set": {' + ", ".join(changed) + '}, "boxes": [' + ", ".join(cards) + "]}").encode()


def _desk_keep(rev: int, ids: list[str], marks: dict, field_marks: dict, keys_mark: bytes) -> None:
    """_phone_keep for the desk's readings, with the reading's fields and their
    order kept beside the cards by the same rule: one that reads another way
    at a revision already kept is marked unknown there."""
    if rev not in _desk_kept:
        _desk_kept[rev] = [ids, marks, dict(field_marks), keys_mark]
        while len(_desk_kept) > DESK_KEPT:
            del _desk_kept[next(iter(_desk_kept))]
        return
    kept = _desk_kept[rev]
    if kept is None:
        return
    if kept[0] != ids:
        _desk_kept[rev] = None
        return
    for i, mark in marks.items():
        if kept[1][i] != mark:
            kept[1][i] = None
    for k in set(kept[2]) | set(field_marks):
        if kept[2].get(k) != field_marks.get(k):
            kept[2][k] = None
    if kept[3] != keys_mark:
        kept[3] = None


# ---- the routes' locked work --------------------------------------------------
# Each function below is one route's whole answer: it takes the parsed query
# and the body, does its work under _lock where the board is touched, and hands
# back a status and a payload. A dict is answered as JSON; bytes come with
# their content type. None of them writes a socket, so none of them can be
# held up by one. The lines read as the old handler read, one route after
# another, because that is the order anyone looking for a route will use.

class Query(dict):
    """The query string parsed the way it always was, plus the raw string for
    the one route that has to tell a blank value from an absent one, the
    request path for the routes that read a name out of it, the encodings
    the caller takes, for the one route whose answer is compressed,
    whether the request is a local page's and names its own origin, for the
    routes only a page on this Mac may use (_local_request), whether an
    agent sent it rather than a page (_agent_request), the lane of a
    request that came through a server's agent door (None for every other),
    and whether the board itself posts it for a schedule (_schedule_fire),
    which no request from outside can say."""
    raw: str = ""
    path: str = ""
    accept_encoding: str = ""
    local: bool = False
    same_origin: bool = False
    gated: bool = False
    agent: bool = False
    operator: bool = False
    remote_lane: str | None = None

    def one(self, name: str, default: str = "") -> str:
        values = self.get(name)
        return values[0] if values else default


def _snapshot(payload: dict) -> tuple[bytes, str]:
    """A dict that points into the live state, made into bytes while the lock
    is still held, so the answer is one consistent reading of the board."""
    return json.dumps(payload).encode(), "application/json"


def _file(q: Query, p: Path, ctype: str):
    if p.is_file():
        return _packed(q, p.read_bytes(), ctype)
    return 404, {"error": "not found"}


# how long a browser keeps an Omni ticket artwork before it asks again. The
# file changes only when a release ships new artwork at the same address, so a
# day is long enough that a project switch never waits on the picture and short
# enough that a changed one reaches an installed phone by the next day
OMNI_ART_MAX_AGE = 86400


def _omni_art(p: Path, ctype: str):
    """One Omni ticket artwork, kept by the browser for OMNI_ART_MAX_AGE.
    private keeps shared caches out; a missing file still answers no-store."""
    if not p.is_file():
        return 404, {"error": "not found"}
    return Response(p.read_bytes(), status_code=200, media_type=ctype,
                    headers={"Cache-Control": f"private, max-age={OMNI_ART_MAX_AGE}"})


# how long a browser keeps a web font file before it asks again. The files in
# fonts/ change only with a release that names a new one beside them, so a day
# is long enough that a page open never waits on a typeface it has had
FONT_MAX_AGE = 86400
FONT_TYPES = {".css": "text/css; charset=utf-8", ".woff2": "font/woff2"}


def _get_font(q: Query, _):
    """One of the board's web font files under fonts/: a sheet of @font-face
    rules (.css, answered as every sheet is) or a font file (.woff2, kept by the
    browser for FONT_MAX_AGE; private keeps shared caches out). One plain file
    name of those two kinds; anything else, a path, or a file not there is 404."""
    name = q.path[len("/fonts/"):]
    ctype = FONT_TYPES.get(Path(name).suffix)
    p = HERE / "fonts" / name
    if (not ctype or "/" in name or "\\" in name or name.startswith(".")
            or not p.is_file()):
        return 404, {"error": "not found"}
    if ctype.startswith("text/"):
        return _packed(q, p.read_bytes(), ctype)
    return Response(p.read_bytes(), status_code=200, media_type=ctype,
                    headers={"Cache-Control": f"private, max-age={FONT_MAX_AGE}"})


def _get_root(q: Query, _):
    return _packed(q, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")


def _get_page(q: Query, _):
    # the second UI: the same lanes and the same cards drawn as one typed
    # page, in its own file so editing it can never touch the card board
    return _packed(q, (HERE / "page.html").read_bytes(), "text/html; charset=utf-8")


def _get_compose_format(q: Query, _):
    # the composer's file with the board's default written in front of it on the
    # same line, so every page knows it before its first composer is built and
    # the file's line numbers stay the file's own
    p = HERE / "compose-format.js"
    if not p.is_file():
        return 404, {"error": "not found"}
    lead = b"globalThis.COMPOSE_FORMAT_DEFAULT=" + (b"true" if COMPOSE_FORMAT_DEFAULT else b"false") + b";"
    return _packed(q, lead + p.read_bytes(), "application/javascript; charset=utf-8")


def _steal_back() -> None:
    """The 15 minute steal-back: a claim older than 15 minutes with no reply is
    a dead listener, and its card goes back to the FRONT of its lane's queue.
    Not while the listener it was handed to keeps listening through its agent's
    turn (the operator's /wait, keep= naming the claim), which can run for
    hours: that claim is answered when the turn ends. Runs with the other
    clocks (_sweep_clocks, _wait_poll), so a claim whose listener went away
    mid-turn, a server dropping off, comes back with no listen call on any
    lane. Callers hold _lock; this saves when it moves anything."""
    moved = False
    for ow in OWNERS:
        stale = _state["busy"].get(ow)
        if stale is not None and time.time() - _state["busy_ts"].get(ow, 0) > 900 \
                and not _listener_in_touch(ow):
            _state["busy"][ow] = None
            _state["claimed"][ow] = []
            if _box(stale) and _waiting(_box(stale)) and stale not in _state["inbox"]:
                _state["inbox"].insert(0, stale)
            moved = True
    if moved:
        _save()


def _sweep_clocks() -> None:
    """The three clocks the board clock runs every second, and a reading again
    before it answers: the unconfirmed hand-off clock, the working flags'
    lanes going quiet and the 15 minute steal-back. Callers hold _lock. Each
    can move a card and save; if that save fails, the state has already been
    put back to the file and the failure written down, and the reading answers
    that restored board rather than failing too. A reader must not be blacked
    out by a disk the commands are already refusing; the clock runs again on
    the next pass and lands when the disk is back."""
    try:
        _release_unacked()
        _sweep()
        _steal_back()
    except SaveFailed:
        pass


# ---- the board clock ------------------------------------------------------------
# One thread that keeps the board's own time, so nothing waits on a page
# reading the board: every BOARD_TICK, under the lock, it runs the 90 second
# hand-off clock, the 10 minute green clock and the 15 minute steal-back
# (_sweep_clocks), each of which saves when it moves a card and so rings, and
# then works out the mark of what the readings carry that moves with no save
# at all (_quiet_fields). When that mark changes it rings too. The pages' live
# line (GET /events) sends the committed revision and this mark, so between
# them every field a reading carries is covered: saved, marked, or worked out
# on the page from the time (now, listenerGap). The readings still sweep the
# clocks themselves, which finds nothing to move when the clock has just run.

BOARD_TICK = 1.0     # seconds between the board clock's passes
_quiet = ""          # the mark as the board clock last worked it out


def _quiet_fields() -> dict:
    """What the readings carry that moves with no save, as they carry it:
    who is listening, each lane's agent (its name, alive and off the
    record), each server's link, the card each lane's agent is writing words
    on, what is off while Serve is held, the update, the downloads the agents
    wait on, the onboarding, the settings' own revision, the version a phone
    reloads onto, the marks of the phone page's and the board page's own code
    (_phone_code_mark, _board_code_mark) and whether speech to text is on.
    Callers hold _lock."""
    return {
        "listening": _listening(),
        "agents": _agents_reading(),
        "remote": _remote_reading(),
        "agentTyping": _agent_typing_reading(),
        "crashes": _crash_reading(),
        "phoneOff": _serve_hold,
        "update": _update_reading(),
        "setup": _setup_reading(),
        "onboarding": _profile_needed(),
        "settingsRev": _settings_rev(),
        "version": _reading_version(),
        "page": _phone_code_mark(),
        "code": _board_code_mark(),
        "speech": _speech_reading(),
    }


def _quiet_mark() -> str:
    """A short mark of _quiet_fields: twelve hex characters that move when any
    of them does. Callers hold _lock."""
    text = json.dumps(_quiet_fields(), sort_keys=True, separators=(",", ":"))
    return hashlib.blake2b(text.encode(), digest_size=6).hexdigest()


def _board_tick() -> None:
    """One pass of the board clock: the three clocks, then the mark, rung
    when it moved. Callers hold _lock."""
    _sweep_clocks()
    _ring_quiet()


def _ring_quiet() -> None:
    """The mark worked out again, and rung when it moved: the board clock's
    own last step, and a route's that moves a field the mark covers, so the
    pages hear of it now rather than at the clock's next pass. Callers hold
    _lock."""
    global _quiet
    mark = _quiet_mark()
    if mark != _quiet:
        _quiet = mark
        _notify()


def _board_clock() -> None:
    """The board clock's thread, from the start until the stop. A pass that
    fails is written down once for each kind of failure and the clock goes on;
    while it fails the readings still run the three clocks."""
    said: set = set()
    while True:
        try:
            with _lock:
                _board_tick()
        except Exception as error:
            if type(error).__name__ not in said:
                said.add(type(error).__name__)
                _error("boardclock", **_crash_fields(error))
        if _STOPPING.wait(BOARD_TICK):
            return


def _get_state(q: Query, _):
    with _lock:
        # the board clock runs these every second; a reading runs them as
        # well, so it never answers a hand-off or a green a moment past due
        _sweep_clocks()
        reading = _ui_state()
        # while no profile is kept, every reading says so: a page loaded before
        # the profile went missing, a window left open across a restart above
        # all, learns it here within a second and puts the onboarding up, and
        # one showing it takes it away once the profile is saved anywhere
        if _profile_needed():
            reading["onboarding"] = True
        # an update waiting for the person's yes, or one running, on every
        # reading while there is one, so every open board window puts the
        # pop-up or the progress view up within a second (the update, below)
        update = _update_reading()
        if update:
            reading["update"] = update
        # and the downloads the agents wait on, while the operator says there are
        # some, so every open board window covers the board while they run
        setup = _setup_reading()
        if setup:
            reading["setup"] = setup
        # a page that names since reads lean (_desk_reading), and a blank since
        # is its first reading, so the blank is looked for in the raw query
        named = parse_qs(q.raw, keep_blank_values=True)
        if "since" not in named:
            return 200, *_snapshot(reading)
        try:
            since = int(named["since"][0]) if named["since"][0] else None
        except ValueError:
            return 400, {"error": "bad revision"}
        return 200, _desk_reading(reading, since, q.one("delta")), "application/json"


def _get_phone_state(q: Query, _):
    since_raw = q.one("since")
    try:
        since = int(since_raw) if since_raw else None
    except ValueError:
        return 400, {"error": "bad revision"}
    ops = [op for op in q.one("ops").split(",") if op][:OP_ASK_MAX]
    # the reading is made under the lock as one transaction, as a stateful
    # route's always is; compressing it, the longest step on a whole board,
    # waits until the lock is let go
    body = _run_state_request(_phone_reading, since, ops, q.one("delta"))
    return _phone_answer(body, _takes_gzip(q.accept_encoding))


def _phone_reading(since: int | None, ops: list[str], epoch: str) -> bytes:
    _sweep_clocks()
    return _phone_state(since, ops, epoch)


def _get_op(q: Query, _):
    op = q.one("id")
    if not _op_id_ok(op):
        return 400, {"error": "bad operation id"}
    with _lock:
        return 200, {**_op_status(op), "rev": _state.get("rev", 0)}


def _get_worktrees(q: Query, _):
    # the names the card's top bar offers, straight out of git. no lock:
    # nothing here reads or writes the board's state, it only asks the
    # lane's own folder what worktrees it has
    owner = q.one("owner", "facilitator")
    if owner not in OWNERS:
        return 400, {"error": "unknown owner"}
    return 200, _lane_worktrees(owner)


def _get_unread(q: Query, _):
    # a lane's unread count in one line, for a Stop hook deciding
    # whether the agent may go idle and for a human checking a lane
    # without reading the whole board. Read only: it claims nothing,
    # releases nothing and sweeps nothing
    owner = q.one("owner", "facilitator")
    if owner not in OWNERS:
        return 400, {"error": "unknown owner"}
    with _lock:
        held = set(_state["claimed"].get(owner) or [])
        # anything not already in the claim is still waiting, including
        # messages that landed on a held card after it was claimed
        queued = sum(1 for b in _state["boxes"]
                     if b.get("owner", "facilitator") == owner
                     for m in b["pending"] if m["mid"] not in held)
        # and the same for what was typed in the lane's widgets
        claimed = len(held)
        busy = _state["busy"].get(owner)
        for b in _state["boxes"]:
            if b.get("owner", "facilitator") != owner or not b.get("widget_pending"):
                continue
            handed = set(b.get("widget_held") or []) if b["id"] == busy else set()
            for m in b["widget_pending"]:
                if m["wid"] in handed:
                    claimed += 1
                else:
                    queued += 1
        # and the reminders that went off on the lane's cards
        for b in _state["boxes"]:
            if b.get("owner", "facilitator") != owner or not b.get("reminder_pending"):
                continue
            handed = set(b.get("reminder_held") or []) if b["id"] == busy else set()
            for m in b["reminder_pending"]:
                if m.get("mid") in handed:
                    claimed += 1
                else:
                    queued += 1
        return 200, {"queued": queued, "claimed": claimed}


def _get_fresh(q: Query, _):
    # mid-work delivery: while an agent holds a card, hand over anything
    # that landed on that card after the claim and fold it into the
    # claim, so the one reply covers it and nothing arrives twice. A page is
    # refused before anything is handed over (AGENT_ONLY)
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    owner = q.one("owner", "facilitator")
    if owner not in OWNERS:
        return 400, {"error": "unknown owner"}
    with _lock:
        fbid = _state["busy"].get(owner)
        fbox = _box(fbid) if fbid else None
        if fbox is None:
            return 200, {"messages": [], "message_via": [], "message_by": [], "message_agent": []}
        have = set(_state["claimed"][owner])
        # the typing hold covers a held card too: while the reader is still at
        # it, nothing new is handed over, so a reply before the hold runs out
        # does not cover those messages and they wait in the queue for /wait.
        # a voice card is never held, so its new messages come at once
        typing = _typing_left(fbid, time.monotonic())
        fresh = [] if typing else [m for m in fbox["pending"] if m["mid"] not in have]
        # what was typed in the card's widget since, on the same hold, folded
        # into the claim's widget part the same way
        handed = set(fbox.get("widget_held") or [])
        typed = [] if typing else [m for m in fbox.get("widget_pending") or [] if m["wid"] not in handed]
        if fresh:
            _state["claimed"][owner].extend(m["mid"] for m in fresh)
            # handed over, so the reply that follows covers them: folded into
            # the claim's own note in the same held stretch the claim itself is
            # extended in, and written durably by the save below
            _hand_over_more(fbox, fresh)
            _log("fresh", fbid, f"{len(fresh)} mid-work message(s) handed over")
        if typed:
            fbox["widget_held"] = [*handed, *(m["wid"] for m in typed)]
            _log("fresh", fbid, f"{len(typed)} mid-work widget message(s) handed over")
        if fresh or typed:
            _save()
        # the same marker /wait hands over, in the same shape and order:
        # "mini" for the small card, "voice" for a spoken message, "dictation"
        # and "mini-dictation" for one sent with dictated words in it, null for
        # the big one. A mini message that lands mid-work becomes the newest
        # claimed one and brings /reply's 100 word cap with it, so an agent
        # that never sees the marker gets its reply refused out of nowhere.
        # message_by and message_agent say which came from an agent sending
        # for the reader, as /wait says it
        # and widget_messages beside them, as /wait has it, only when there are any.
        # a reminder that went off since the claim is never handed over here: it
        # waits in the card's reminder queue, and the claim the reply lets go
        # puts the card back in the lane's queue, so the next /wait hands it
        # over with nothing folded into a reply written before it came.
        # held=1 gives again the reminders this claim handed over, as /wait
        # gave them: the operator asks it for a card whose turn its restart
        # cut off, since nothing else the board answers holds them. They were
        # handed over already, so nothing new is
        mids = set(fbox.get("reminder_held") or []) if q.one("held") == "1" else set()
        again = [_reminder_entry(m) for m in fbox.get("reminder_pending") or [] if m.get("mid") in mids]
        # and, with held=1, the claim's receipt, which the operator names on its
        # listen calls once it hands the card to its agent again (_listener_in_touch)
        rec = (_state.get("ack") or {}).get(owner) or {}
        receipt = rec.get("token") if q.one("held") == "1" and rec.get("box") == fbid else None
        # the section the person has put the card in since the claim, or the one
        # the claim remembered, while the board holds it (filed, as /wait has it)
        filed = _filed(fbox)
        return 200, *_snapshot({"box": fbid, "messages": [m["text"] for m in fresh],
                                "message_via": [m.get("via") for m in fresh],
                                "message_by": [_sender(m).get("by") for m in fresh],
                                "message_agent": [_sender(m).get("agent") for m in fresh],
                                **({"filed": filed} if filed else {}),
                                **({"widget_messages": [_widget_entry(m) for m in typed]} if typed else {}),
                                **({"reminder_messages": again} if again else {}),
                                **({"ack": receipt} if receipt else {})})


def _get_thread(q: Query, _):
    tbid = q.one("box")
    try:
        n = int(q.one("n", "60"))
    except ValueError:
        return 400, {"error": "bad count"}
    out = []
    legacy_reply_rows = True
    seen_ops: set = set()
    with _lock:
        thread_card = _box(tbid)
    thread_owner = thread_card.get("owner", "facilitator") if thread_card else None
    try:
        with TRANSCRIPT_PATH.open() as f:
            for line in f:
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(e, dict):
                    continue
                if _is_reply_schema_boundary(e):
                    legacy_reply_rows = False
                    continue
                if e.get("box") == tbid and e.get("kind") in ("user", "agent", "note"):
                    # a row written twice under one operation id is one event
                    # that a crash between the append and the save made the
                    # retry append again; it is read once
                    op = e.get("op")
                    if isinstance(op, str) and op:
                        if (e["kind"], op) in seen_ops:
                            continue
                        seen_ops.add((e["kind"], op))
                    item = {"kind": e["kind"], "text": e.get("text", ""), "ts": e.get("ts", 0)}
                    if e["kind"] == "user":
                        # a message an agent sent for the reader says so here
                        # too, and so does one sent with dictated words in it
                        item.update(_sender(e))
                        item.update(_dictated(e))
                        refs = _refs_out(e, owner=thread_owner)
                    else:
                        refs = _refs_out(e, "reply_refs", thread_owner)
                    if refs:
                        item["refs"] = refs
                    if e.get("kind") in ("agent", "note"):
                        # Only rows physically before the persisted schema
                        # marker get legacy compatibility. Timestamps never
                        # decide data representation.
                        full = _row_reply_full(e, legacy_reply_rows)
                        if "reply_full" in e or "reply_short" in e:
                            short = e.get("reply_short", full)
                        elif legacy_reply_rows:
                            short = _legacy_reply_variants(e.get("text", ""))[0]
                        else:
                            short = full
                        item.update({"text": full, "replyFull": full, "replyShort": short})
                    out.append(item)
    except FileNotFoundError:
        pass
    return 200, {"messages": out[-n:]}


def _get_history(q: Query, _):
    """One card's older replies, oldest first: what the history arrows walk.

    Only final replies are pages of a card's history, and the one the card is
    showing is left out here rather than guessed at by the page. Both of those
    decisions are the ones _older_replies counts with, so the number sent with
    the card and the length of this list are the same fact stated twice.

    The two things a page cannot do for itself are exactly why this exists
    beside /thread. /thread answers the last n rows of the whole conversation,
    so a card with a long run of progress notes since its last answer can hand
    a page a window with no reply in it at all; the filter here runs before the
    cap, so the cap counts replies. And a page can only tell which reply is the
    live one by comparing text, which gets it wrong when a progress note
    repeats the answer under it word for word; the card's own reply_kind says
    it outright.

    Beside the replies, in the same order and at the same length, replyMeta
    names each page: its own reply id, when it was completed, and the exact
    messages it was given. replies stays a plain list of strings, so a caller
    that only walks the words is untouched by it, and the two lists are trimmed
    and capped together so neither can promise a page the other cannot reach. A
    page written before the board kept batches carries a null id and a null
    batch, which says unknown; nothing is rebuilt for it out of the rows that
    happen to stand near it in the file."""
    hbid = q.one("box")
    with _lock:
        box = _box(hbid)
        if box is None:
            return 400, {"error": "bad box"}
        # read under the lock, scan the file outside it: the transcript is the
        # one thing here big enough that reading it must not hold the board
        live_is_reply = box.get("reply_kind") == "agent"
        history_owner = box.get("owner", "facilitator")
    replies: list = []
    # one entry per reply above, written in the same step so the two lists can
    # never fall out of step with each other
    meta: list = []
    legacy_reply_rows = True
    seen_ops: set = set()
    try:
        with TRANSCRIPT_PATH.open(errors="replace") as transcript:
            for line in transcript:
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(e, dict):
                    continue
                if _is_reply_schema_boundary(e):
                    legacy_reply_rows = False
                    continue
                if e.get("box") != hbid or e.get("kind") != "agent":
                    continue
                # a row written twice under one operation id is one event that
                # a crash between the append and the save made the retry append
                # again; it is read once, the way /thread reads it
                op = e.get("op")
                if isinstance(op, str) and op:
                    if op in seen_ops:
                        continue
                    seen_ops.add(op)
                replies.append(_row_reply_full(e, legacy_reply_rows))
                meta.append(_row_reply_meta(e, history_owner))
                if len(replies) > HISTORY_MAX + 1:
                    del replies[0]
                    del meta[0]
    except FileNotFoundError:
        pass
    if live_is_reply and replies:
        replies.pop()   # the newest final reply is the page the card is on
        meta.pop()      # and its entry goes with it, or the two would be a page apart
    return 200, {"replies": replies[-HISTORY_MAX:] if replies else [],
                 "replyMeta": meta[-HISTORY_MAX:] if meta else []}


# ---- card search ------------------------------------------------------------------
# The search over every card and message (GET /search) answers from an index
# that card_search.py keeps beside state.json, on a thread of its own: each save
# wakes it (_commit_side_effects), and it reads the board through _search_cards
# below, the only place it takes the lock. run.config.json's "search" entry
# names the model that searches by meaning, when there is one (docs/search.md),
# and its optional packages may sit in SEARCH_PACKAGES, which an update's sync of
# requirements.txt leaves alone. card_search.py is imported only here, so a copy
# of the board without it, as the tests' fixtures make, runs as it always did.
SEARCH_INDEX = DATA / "search-index.sqlite"
SEARCH_PACKAGES = DATA / "search-packages"
_card_search = None   # the one index, made at boot; the thread and the routes share it


def _search_card(card: dict, section: str, binned) -> dict:
    stamps = (card.get("docked_ts"), card.get("parked_ts"), card.get("done_ts"), binned)
    return {"id": card.get("id"), "title": card.get("title", ""),
            "lane": card.get("owner", "facilitator"), "section": section, "ts": card.get("ts", 0),
            "stamp": max((s for s in stamps if isinstance(s, (int, float))), default=0)}


def _search_cards() -> tuple[list, int]:
    """What the search index reads of the board, in one held stretch of the
    lock: each card on the board and in the Bin, and the transcript's size at
    that moment. Every append to the transcript happens inside a save under
    this same lock, so each row up to that size belongs to a card this reading
    names, or to one deleted for good. A card's stamp is the latest time it
    moved to its section or went into the Bin."""
    with _lock:
        try:
            size = TRANSCRIPT_PATH.stat().st_size
        except FileNotFoundError:
            size = 0
        cards = [_search_card(b, _section_name(b), None) for b in _state["boxes"]]
        entries = _state.get("bin")
        for e in entries if isinstance(entries, list) else ():
            if isinstance(e, dict) and isinstance(e.get("card"), dict):
                cards.append(_search_card(e["card"], "bin", e.get("ts")))
    return cards, size


def _start_card_search() -> None:
    global _card_search
    try:
        import card_search
    except Exception:
        return   # not installed, or not loadable: the board runs on without search
    try:
        config = json.loads((DATA / "run.config.json").read_text()).get("search")
    except Exception:
        config = None
    try:
        index = card_search.Index(SEARCH_INDEX, TRANSCRIPT_PATH, _search_cards,
                                  row_text=_row_reply_full, is_boundary=_is_reply_schema_boundary,
                                  config=config, packages=SEARCH_PACKAGES, log=_info)
        threading.Thread(target=index.run, args=(_STOPPING,), name="card-search", daemon=True).start()
    except Exception as e:
        _error("searchfail", step="start", reason=type(e).__name__)
        return
    _card_search = index


def _get_search(q: Query, _):
    if _card_search is None:
        return 503, {"error": "search is not running on this board"}
    return _card_search.search(q)


def _get_search_status(q: Query, _):
    if _card_search is None:
        return 503, {"error": "search is not running on this board"}
    return 200, _card_search.status()


def _get_log(q: Query, _):
    try:
        n = int(q.one("lines", "120"))
    except ValueError:
        return 400, {"error": "bad count"}
    try:
        lines = _log_file().read_text(errors="replace").splitlines()[-n:]
    except OSError:
        lines = []
    return 200, {"lines": lines}


# the token counter is its own file beside this one, loaded the first time the
# home page asks or the daily usage counts need a day's tokens, so a board
# nobody opens the home page on, with sharing off, never reads a log.
# its counts are kept in tokens-cache.json beside state.json (gitignored), so a
# restart reads only what the logs gained while the board was down
TOKENS_CACHE = DATA / "tokens-cache.json"
TOKENS_MAX_DAYS = 3660
_token_ledger = None
_token_ledger_lock = threading.Lock()


def _operator_session_ids() -> list:
    """The ids of every conversation this Mac's operator started for a project's
    agent, its present one, its past ones and one it is switching to (fresh's
    session: a new conversation from a handoff that has not answered yet, while
    the present one is still the previous), from the operator's record (ids
    only), each once: the usage counts take those sessions for board use."""
    try:
        data = json.loads((DATA / "operator" / "agents.json").read_text())
    except (OSError, ValueError):
        return []
    out = []
    for entry in data.get("agents", []) if isinstance(data, dict) else []:
        if isinstance(entry, dict):
            out.append(entry.get("session"))
            out.extend(entry.get("past_sessions") or [])
            fresh = entry.get("fresh")
            if isinstance(fresh, dict):
                out.append(fresh.get("session"))
    return list(dict.fromkeys(i for i in out if isinstance(i, str)))


def _ledger():
    import tokens
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        cfg = {}
    folders = tokens.roots(cfg)
    global _token_ledger
    with _token_ledger_lock:
        # the folders are read fresh like every other config key, and a change
        # to them starts a ledger over them from the same cache
        if _token_ledger is None or _token_ledger.roots != folders:
            _token_ledger = tokens.TokenLedger(folders, TOKENS_CACHE, _operator_session_ids)
        return _token_ledger


def _get_tokens_daily(q: Query, _):
    days = q.one("days", "365")
    if not re.fullmatch(r"[0-9]{1,4}", days) or not 1 <= int(days) <= TOKENS_MAX_DAYS:
        return 400, {"error": f"days must be a whole number from 1 to {TOKENS_MAX_DAYS}"}
    return 200, {**_ledger().daily(int(days)), "installed": _installed_on() or _installed_day()}


def _installed_on():
    """The day the token chart's picture marks as the install instead of
    _installed_day's, read fresh from run.config.json (machine-local,
    gitignored) under `installed_on`, so a page reload takes a change. Only a
    calendar day written YYYY-MM-DD and not after today counts; a missing key,
    a missing file or anything else is None, which leaves the mark where it
    was. It moves the mark alone: the usage counts keep _installed_day."""
    try:
        cfg = json.loads((DATA / "run.config.json").read_text())
    except Exception:
        return None
    value = cfg.get("installed_on") if isinstance(cfg, dict) else None
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return None
    try:
        time.strptime(value, "%Y-%m-%d")
    except ValueError:
        return None
    return value if value <= time.strftime("%Y-%m-%d") else None


def _installed_day():
    """The local calendar day of the earliest row in transcript.jsonl, which
    is the day this board first ran and wrote anything down: the file is only
    ever appended to, so its first row with a stamp is its earliest. The
    token chart's picture marks it. None while the file is missing or holds
    no stamped row."""
    try:
        with TRANSCRIPT_PATH.open(errors="replace") as transcript:
            for line in transcript:
                try:
                    stamp = json.loads(line).get("ts")
                except (ValueError, AttributeError):
                    continue
                if isinstance(stamp, bool) or not isinstance(stamp, (int, float)) or stamp <= 0:
                    continue
                try:
                    return time.strftime("%Y-%m-%d", time.localtime(stamp))
                except (ValueError, OverflowError, OSError):
                    continue
    except OSError:
        pass
    return None


# the limits box on the home page: the 5-hour and weekly windows of Claude Code
# and of Codex, and Claude's weekly Fable window, as a percent used, for the
# tools that have a number to show. Claude's come from the file the operator
# writes into data/ from what the agents it starts report (gitignored); Codex's
# from the app server of Facilitator's own copy of Codex in data/operator, for a
# person who uses Codex, at most once in five minutes, or, until it has answered
# once in this run, from its session logs, dated by their own time. limits.py is loaded when the page first asks. The first ask
# waits for Codex; every later one is answered at once from the last reading,
# with the time it was taken, while a stale reading is renewed in the
# background (`refreshing` says so). Each change of source writes one
# `limitsource` info line.
CLAUDE_LIMITS = DATA / "claude-limits.json"
_limits = None
_limits_lock = threading.Lock()


def _get_limits(q: Query, _):
    import limits
    global _limits
    with _limits_lock:
        if _limits is None:
            _limits = limits.Limits(
                CLAUDE_LIMITS, lambda: _ledger().latest_limits(), operator=DATA / "operator",
                note=lambda old, new, why: _info("limitsource", old=old, new=new, reason=why))
        reader = _limits
    shown = reader.answer()
    _debug("limits", source=reader.source,
           tools=sum(1 for tool in ("claude", "codex") if tool in shown))
    return 200, shown


# ---- the folder picker -------------------------------------------------------
# "Open a new folder" opens a picker the board draws itself (folder-picker.js),
# on the Mac board, the typed page and the phone page alike. It reads three
# routes: /machines names the machines it may list and their places, /dirs
# lists one folder of one machine, and /mkdir makes a folder in one. This
# machine is "this"; each of the person's servers (operator_link.py) is one more
# machine, asked through the link it keeps to the board, by the same rules and
# with the same answers. Everything is fenced to the home folder and hidden folders
# stay hidden. Paths go out the way each system writes them, and the page shows
# what it is given without taking a path apart
FOLDER_ROWS_MAX = 2000      # folders one listing names; the rest are only counted
FOLDER_SCAN_MAX = 50000     # names one listing reads in a folder before it stops
FOLDER_SCAN_TIME = 2.0      # seconds one listing may spend reading its folder
FOLDER_COUNT_MAX = 9999     # names counted inside one folder before it stops
FOLDER_COUNT_TIME = 0.4     # seconds the counts of one listing may take in all
FOLDER_PATH_MAX = 4096      # bytes in a typed path, the longest most systems take
FOLDER_NAME_MAX = 255       # bytes in a new folder's name, the usual file system limit
FOLDER_TURNS = 8            # listings and new folders under way at once
FOLDER_TURN_WAIT = 2.0      # seconds one waits for a turn before the board says it is busy
FOLDER_MAKES = 30           # new folders the board makes in any one minute
# refused on every system, so a folder made here keeps its name on any other
FOLDER_NAME_BAD = frozenset('<>:"|?*')
# the two joiners are the only invisible characters a name may hold: emoji
# and some scripts are written with them
FOLDER_NAME_JOINERS = frozenset((chr(0x200C), chr(0x200D)))
WINDOWS_NAMES = frozenset({"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)),
                           *(f"lpt{i}" for i in range(1, 10))})
# macOS asks once before a program reads inside Desktop, Documents or
# Downloads. A listing of home counts what is inside each folder it names,
# which would ask about all three at once the first time the picker opens, so
# those three are not counted until the board has listed that folder itself in
# this run: the reader opened it, and macOS asked then, once. A folder the
# board may not read says so in the picker, and the picker never asks again
# on its own
_folders_read: set = set()
# a listing waiting on a stalled disk (a network share that stopped
# answering) holds its worker thread until the system gives up. The turns
# keep such listings to a few threads, so the rest of the board goes on
_folder_turns = threading.BoundedSemaphore(FOLDER_TURNS)
_folders_made: list = []    # when each new folder of the last minute was made
_folders_made_lock = threading.Lock()
# a folder is reached from home one name at a time through open folders, and
# each folder on the way is opened only to look names up in where the system
# allows it, so one that may be passed through but not read still passes.
# Without those calls (Windows) a folder is reached by its path
FOLDER_PASS = getattr(os, "O_SEARCH", 0) or getattr(os, "O_PATH", 0) or os.O_RDONLY
FOLDER_FDS = (os.open in os.supports_dir_fd and os.mkdir in os.supports_dir_fd
              and os.scandir in os.supports_fd and hasattr(os, "O_NOFOLLOW") and hasattr(os, "O_DIRECTORY"))


def _home() -> Path:
    """The home folder with its links followed, so a home reached through a
    link is fenced the same as one that is not."""
    home = Path.home()
    try:
        return home.resolve()
    except OSError:
        return home


def _inside(p: Path, top: Path) -> bool:
    return p == top or top in p.parents


def _machine_name() -> str:
    return {"darwin": "This Mac", "win32": "This PC"}.get(sys.platform, "This computer")


def _machine(q: Query):
    """The machine a request names, "this" when it names none, None for one
    the board does not know. A server's id is answered by _server_machine."""
    named = q.one("machine") or "this"
    return named if named == "this" else None


def _server_machine(q: Query) -> str | None:
    """The id of one of the person's servers a request names, or None."""
    named = q.one("machine")
    return named if named and _remote is not None and _remote.server(named) else None


def _hidden_mark(st) -> bool:
    """The system's own hidden mark, where it keeps one: macOS's hidden flag
    (which ~/Library wears) and Windows's hidden and system attributes."""
    if getattr(st, "st_flags", 0) & getattr(stat, "UF_HIDDEN", 0):
        return True
    hidden = getattr(stat, "FILE_ATTRIBUTE_HIDDEN", 0) | getattr(stat, "FILE_ATTRIBUTE_SYSTEM", 0)
    return bool(getattr(st, "st_file_attributes", 0) & hidden)


def _hidden_below(p: Path, top: Path) -> bool:
    """Whether any folder from just under top down to p is hidden. One step
    per folder, so a deep path costs no more than its length."""
    try:
        names = p.relative_to(top).parts
    except ValueError:
        return False
    at = top
    for name in names:
        at = at / name
        if name.startswith("."):
            return True
        try:
            if _hidden_mark(at.stat()):
                return True
        except OSError:
            pass
    return False


def _guarded(home: Path) -> set:
    return {home / "Desktop", home / "Documents", home / "Downloads"} if sys.platform == "darwin" else set()


def _user_dirs(home: Path) -> dict:
    """Desktop, Documents and Downloads as this system names them: from the
    XDG user folders file where there is one (Linux, often in the reader's own
    language), the English names under home otherwise."""
    found = {"desktop": home / "Desktop", "documents": home / "Documents", "downloads": home / "Downloads"}
    try:
        text = (home / ".config" / "user-dirs.dirs").read_text(errors="replace")
    except OSError:
        return found
    keys = {"XDG_DESKTOP_DIR": "desktop", "XDG_DOCUMENTS_DIR": "documents", "XDG_DOWNLOAD_DIR": "downloads"}
    for line in text.splitlines():
        m = re.fullmatch(r'\s*(XDG_[A-Z]+_DIR)\s*=\s*"([^"]*)"\s*', line)
        if not m or m.group(1) not in keys:
            continue
        value = m.group(2)
        if value.startswith("$HOME"):
            value = str(home) + value[len("$HOME"):]
        try:
            p = Path(value).resolve()
        except (OSError, RuntimeError, ValueError):
            continue
        if p.is_absolute() and p != home and _inside(p, home):
            found[keys[m.group(1)]] = p
    return found


def _machines() -> list:
    home = _home()
    places = [{"id": "home", "name": home.name or str(home), "path": str(home)}]
    for place, p in _user_dirs(home).items():
        # is_dir reads the folder's own entry and nothing inside it, which
        # macOS does not ask about
        try:
            if p.is_dir() and not _hidden_below(p, home):
                places.append({"id": place, "name": p.name, "path": str(p)})
        except OSError:
            continue
    # then each of the person's servers, online while its link is up
    servers = _remote.machines() if _remote is not None else []
    # this Mac's own operator, connected while it holds a poll on the board's own port
    operator = _remote.mac_operator() if _remote is not None else {"connected": False, "version": None}
    return [{"id": "this", "name": _machine_name(), "kind": "computer", "online": True, "operator": operator,
             "top": str(home), "home": str(home), "sep": os.sep, "places": places}, *servers]


def _get_machines(q: Query, _):
    return 200, {"machines": _machines()}


def _typed_path(text: str, home: Path):
    """A typed path, with ~ alone or before a separator read as home. Another
    account's ~name is never looked up, so no answer can tell which accounts
    the machine has: it is None, which the fence refuses as outside home."""
    if not text.startswith("~"):
        return Path(text)
    if text != "~" and text[1] not in (os.sep, os.altsep or os.sep):
        return None
    return Path(str(home) + text[1:])


def _folder_named(q: Query, home: Path):
    """The folder a request's path names, resolved, and None; or None and
    the words for why not. The words never hold the path."""
    raw = q.one("path").strip()
    base = q.one("from").strip()
    if max(len(raw.encode("utf-8", "surrogatepass")), len(base.encode("utf-8", "surrogatepass"))) > FOLDER_PATH_MAX:
        return None, "that path is too long"
    try:
        p = _typed_path(raw, home) if raw else home
        if p is not None and not p.is_absolute():
            start = _typed_path(base, home) if base else home
            p = None if start is None else (start if start.is_absolute() else home) / p
        if p is None:
            return None, "outside the home folder"
        p = p.resolve()
    except (OSError, RuntimeError, ValueError):
        return None, "that path cannot be read"
    # the fence comes first, so nothing is said about anything outside home
    if not _inside(p, home):
        return None, "outside the home folder"
    if _hidden_below(p, home):
        return None, "that folder is hidden"
    try:
        if not p.exists():
            return None, "no folder there"
        if not p.is_dir():
            return None, "that is a file, not a folder"
    except (OSError, ValueError):
        return None, "that path cannot be read"
    return p, None


def _natural(name: str) -> list:
    """A name's sort key: case left out and numbers read as numbers, so
    run-9 comes before run-10. The split leaves the digits at odd places."""
    return [int(part) if i % 2 else part for i, part in enumerate(re.split(r"(\d+)", name.casefold()))]


@contextlib.contextmanager
def _folder_turn():
    """One of the FOLDER_TURNS, or False when none came free in time."""
    got = _folder_turns.acquire(timeout=FOLDER_TURN_WAIT)
    try:
        yield got
    finally:
        if got:
            _folder_turns.release()


@contextlib.contextmanager
def _opened(p: Path, home: Path, read: bool = True):
    """p, a folder the fence has passed, held open to be listed (read) or to
    have a folder made in it. It is reached from home one name at a time and
    no name on the way may be a link, so a link put in its place after the
    fence looked is refused (OSError) instead of followed out of home. Where
    the system cannot do that, p itself."""
    if not FOLDER_FDS:
        yield p
        return
    names = p.relative_to(home).parts
    last = len(names) - 1
    fd = os.open(home, (os.O_RDONLY if read and last < 0 else FOLDER_PASS) | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for i, name in enumerate(names):
            down = os.open(name, (os.O_RDONLY if read and i == last else FOLDER_PASS) | os.O_DIRECTORY | os.O_NOFOLLOW,
                           dir_fd=fd)
            os.close(fd)
            fd = down
        yield fd
    finally:
        os.close(fd)


def _folder_rows(at, p: Path, home: Path) -> tuple:
    """p's own subfolders, sorted, as (name, path, modified, disk), read
    through at (p opened, or p), and whether the reading stopped short: a
    folder of more than FOLDER_SCAN_MAX names, or a disk slower than
    FOLDER_SCAN_TIME, is read that far and no further. Raises OSError for a
    folder the board may not read."""
    rows, seen, cut = [], 0, False
    ends = time.monotonic() + FOLDER_SCAN_TIME
    with os.scandir(at) as entries:
        for e in entries:
            seen += 1
            if seen > FOLDER_SCAN_MAX or time.monotonic() > ends:
                cut = True
                break
            if e.name.startswith("."):
                continue
            try:
                if not e.is_dir():
                    continue
                st = e.stat()
                full = p / e.name
                # a link is listed only where it may be opened: inside home and
                # not into a hidden folder, since anything else is refused
                if e.is_symlink():
                    target = full.resolve()
                    if not _inside(target, home) or _hidden_below(target, home):
                        continue
            except (OSError, RuntimeError, ValueError):
                continue
            if not _hidden_mark(st):
                rows.append((e.name, full, st.st_mtime, st.st_dev))
    rows.sort(key=lambda row: _natural(row[0]))
    return rows, cut


def _count_names(p: Path):
    """How many names inside p do not start with a dot, stopped one past
    FOLDER_COUNT_MAX; None for a folder the board may not read."""
    n = 0
    try:
        with os.scandir(p) as entries:
            for e in entries:
                if not e.name.startswith("."):
                    n += 1
                    if n > FOLDER_COUNT_MAX:
                        break
    except OSError:
        return None
    return n


def _server_paths(q: Query):
    """A server's path and from, or None when either is past this Mac's own
    FOLDER_PATH_MAX, which is refused before anything goes over the link."""
    path, base = q.one("path").strip(), q.one("from").strip()
    if max(len(path.encode("utf-8", "surrogatepass")), len(base.encode("utf-8", "surrogatepass"))) > FOLDER_PATH_MAX:
        return None
    return path, base


def _get_dirs(q: Query, _):
    if _machine(q) is None:
        server = _server_machine(q)
        if server is None:
            return 400, {"error": "no such machine"}
        paths = _server_paths(q)
        if paths is None:
            return 400, {"error": "that path is too long"}
        # read on the server by its link, in this shape and by the same rules
        # (app/agent_operator/folders.py), and checked for that shape here
        return _remote.list_dirs(server, *paths)
    home = _home()
    p, why = _folder_named(q, home)
    if p is None:
        return 400, {"error": why}
    trail, at = [], p
    while True:
        trail.append({"name": at.name or str(at), "path": str(at)})
        if at == home:
            break
        at = at.parent
    trail.reverse()
    answer = {"machine": "this", "path": str(p), "name": p.name or str(p),
              "short": "~" if p == home else "~" + os.sep + str(p.relative_to(home)),
              "top": str(home), "parent": str(p.parent) if p != home else None,
              "trail": trail, "dirs": [], "more": 0, "cut": False, "unreadable": False}
    with _folder_turn() as turn:
        if not turn:
            return 503, {"error": "the board is still reading other folders"}
        try:
            with _opened(p, home) as at:
                disk = os.stat(at).st_dev
                rows, answer["cut"] = _folder_rows(at, p, home)
        except OSError:
            answer["unreadable"] = True
            return 200, answer
        guarded = _guarded(home)
        if p in guarded:
            _folders_read.add(p)
        unasked = guarded - _folders_read
        answer["more"] = max(0, len(rows) - FOLDER_ROWS_MAX)
        ends = time.monotonic() + FOLDER_COUNT_TIME
        for name, full, modified, on in rows[:FOLDER_ROWS_MAX]:
            # a folder on another disk is a share or a drive put there: counting
            # it would read that disk, which may be slow or gone
            items = _count_names(full) if full not in unasked and on == disk and time.monotonic() < ends else None
            row = {"name": name, "path": str(full), "modified": modified, "items": items}
            if items is not None and items > FOLDER_COUNT_MAX:
                row.update(items=FOLDER_COUNT_MAX, itemsCut=True)
            answer["dirs"].append(row)
    return 200, answer


def _folder_name_problem(name: str):
    """Why a new folder may not have this name, in plain words, or None."""
    if not name:
        return "a folder needs a name"
    if "/" in name or "\\" in name:
        return "a folder name cannot hold a slash"
    if name.startswith("."):
        return "a folder name cannot start with a dot"
    if any(unicodedata.category(c) == "Cc" for c in name):
        return "a folder name cannot hold a control character"
    # direction marks and overrides, zero-width spaces, line and paragraph
    # separators: a name holding one can read as another name, or another
    # ending, in the picker, in Finder and in a terminal
    if any(unicodedata.category(c) in ("Cf", "Cs", "Zl", "Zp") and c not in FOLDER_NAME_JOINERS for c in name):
        return "a folder name cannot hold an invisible character"
    if any(c in FOLDER_NAME_BAD for c in name):
        return 'a folder name cannot hold any of < > : " | ? *'
    if len(name.encode("utf-8", "surrogatepass")) > FOLDER_NAME_MAX:
        return "that name is too long"
    if sys.platform == "win32" and (name.rstrip(" .") != name or name.split(".")[0].lower() in WINDOWS_NAMES):
        return "Windows keeps that name for itself"
    return None


def _server_mkdir(q: Query, server: str):
    """/mkdir on one of the person's servers, held to this Mac's own rules
    first: the same names, the same longest path and the same count of new
    folders a minute, shared with this Mac's. The server then makes it inside
    its own home by the same fence (app/agent_operator/folders.py)."""
    name = q.one("name").strip()
    why = _folder_name_problem(name)
    if why:
        return 400, {"error": why}
    paths = _server_paths(q)
    if paths is None:
        return 400, {"error": "that path is too long"}
    now = time.monotonic()
    with _folders_made_lock:
        _folders_made[:] = [t for t in _folders_made if now - t < 60]
        if len(_folders_made) >= FOLDER_MAKES:
            return 429, {"error": "too many new folders in a minute, try again shortly"}
    status, answer = _remote.make_dir(server, paths[0], name)
    if status == 200:
        with _folders_made_lock:
            _folders_made.append(now)
    return status, answer


def _post_mkdir(q: Query, _text: str):
    if _machine(q) is None:
        server = _server_machine(q)
        if server is not None:
            return _server_mkdir(q, server)
        return 400, {"error": "no such machine"}
    name = q.one("name").strip()
    why = _folder_name_problem(name)
    if why:
        return 400, {"error": why}
    home = _home()
    parent, why = _folder_named(q, home)
    if parent is None:
        return 400, {"error": why}
    # a person names a folder at a time; a caller in a loop is stopped here
    # before it fills a folder with thousands
    now = time.monotonic()
    with _folders_made_lock:
        _folders_made[:] = [t for t in _folders_made if now - t < 60]
        if len(_folders_made) >= FOLDER_MAKES:
            return 429, {"error": "too many new folders in a minute, try again shortly"}
    made = parent / name
    with _folder_turn() as turn:
        if not turn:
            return 503, {"error": "the board is still reading other folders"}
        try:
            # made inside the folder held open, never by its path, so a link
            # put in its way since the fence looked cannot lead out of home.
            # the system's own answer decides a clash, so a disk that ignores
            # case refuses Notes beside notes
            with _opened(parent, home, read=False) as at:
                if isinstance(at, int):
                    os.mkdir(name, dir_fd=at)
                else:
                    os.mkdir(made)
        except FileExistsError:
            return 400, {"error": "a folder by that name is already here"}
        except PermissionError:
            return 400, {"error": "the board may not make a folder here"}
        except OSError:
            return 400, {"error": "that folder could not be made"}
    with _folders_made_lock:
        _folders_made.append(now)
    return 200, {"ok": True, "name": name, "path": str(made)}


def _get_upload(q: Query, _):
    fn = q.path[len("/uploads/"):]
    if not fn or "/" in fn or "\\" in fn or fn in (".", ".."):
        return 404, {"error": "not found"}
    for base in (UPLOADS, OLD_UPLOADS):
        p = base / fn
        if p.is_file() and p.resolve().parent == base.resolve() and p.suffix.lower() in UPLOAD_TYPES:
            disposition = "attachment" if q.one("download") == "1" or p.suffix.lower() in (".doc", ".docx") else "inline"
            return FileResponse(p, media_type=UPLOAD_TYPES[p.suffix.lower()], filename=re.sub(r"^\d{13,19}-", "", fn),
                                content_disposition_type=disposition,
                                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                                         "Content-Security-Policy": "sandbox"})
    return 404, {"error": "not found"}


def _get_laneimg(q: Query, _):
    # a picture out of the lane's own internal folder, so an agent
    # working in another project writes next to its own code instead of
    # reaching into this repo. one lane, one plain file name, images only
    lane, _sep, fn = q.path[len("/laneimg/"):].partition("/")
    base = _lane_internal(lane) if lane else None
    # a name with a separator in it is never a file in this folder, and
    # refusing it here kills nested and absolute paths before pathlib
    # gets a chance to be clever about them
    if base is None or not fn or "/" in fn or fn in (".", ".."):
        return 404, {"error": "not found"}
    try:
        # resolve both sides and check containment before reading a
        # byte: .. segments and symlinks pointing out of the folder
        # land somewhere that is not under base, and stop right here
        base = base.resolve()
        p = (base / fn).resolve()
        inside = p != base and base in p.parents
    except OSError:
        inside = False   # unreadable or a symlink loop: same as missing
    if inside and p.is_file() and p.suffix.lower() in IMG_TYPES:
        # the headers /uploads and /navimg use: an SVG here can carry script, and
        # opened by itself it would run in the board's origin without them
        return Response(p.read_bytes(), media_type=IMG_TYPES[p.suffix.lower()],
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                                 "Content-Security-Policy": "sandbox"})
    return 404, {"error": "not found"}


# the two sheets the phone page links in its head: the shared card sheet its
# first frame is drawn with, and Home's panel sheet. /m is served with each
# sheet's own text in place of its link, so the startup curtain is painted from
# the page's bytes alone instead of after a second request. Home's sheet keeps
# its id, which homeBundle looks for before it adds the link itself. the files
# stay the one copy: the desktop page still asks for them by name, and a sheet
# that cannot be read leaves its link, which asks for it the way the page
# always did. each entry is the link, the file, and the tag it goes out in
PHONE_SHEETS = (
    (b'<link rel="stylesheet" href="/card-tokens.css">', "card-tokens.css",
     b'<style data-sheet="/card-tokens.css">'),
    (b'<link id="homesheet" rel="stylesheet" href="/home-widgets.css">', "home-widgets.css",
     b'<style id="homesheet" data-sheet="/home-widgets.css">'),
)


def _get_phone_page(q: Query, _):
    p, ctype = PHONE_FILES["/m"]
    if not p.is_file():
        return 404, {"error": "not found"}
    page = p.read_bytes()
    for link, name, tag in PHONE_SHEETS:
        try:
            sheet = (HERE / name).read_bytes()
        except OSError:
            continue
        if b"</style" in sheet.lower():
            continue   # it would close the element it is put in
        page = page.replace(link, tag + b"\n" + sheet + b"</style>", 1)
    return _packed(q, page, ctype)


def _app_name(title: str) -> str:
    # a board that was never given a title carries the tool's lowercase lane
    # name, which the board and its lane keep. as the name under a home screen
    # icon it is the app's own name and is capitalised like one; a title the
    # person chose is used exactly as written. the phone page's appNameFor
    # makes the same one exception for its home screen tag
    return "Facilitator" if title == "facilitator" else title


def _get_manifest(q: Query, _):
    # the install prompt reads the app's name from here and the page
    # reads its own from the board title, so a name written into the
    # file could only ever disagree with it. That one field is answered
    # from the saved title; every other field is the file's own, and a
    # board with no title leaves even that alone
    p, ctype = PHONE_FILES["/m-manifest.json"]
    if not p.is_file():
        return 404, {"error": "not found"}
    raw = p.read_bytes()
    try:
        manifest = json.loads(raw)
    except ValueError:
        manifest = None
    if isinstance(manifest, dict):
        with _lock:
            title = (_state.get("title") or "").strip()
        if title:
            manifest["name"] = _app_name(title)
            manifest["short_name"] = _app_name(title)
        raw = json.dumps(manifest, indent=2).encode()
    return 200, raw, ctype


def _get_push_key(q: Query, _):
    try:
        key = _b64url(_push_public_key())
    except Exception as e:
        return 500, {"error": f"push key unavailable: {e}"}
    return 200, {"key": key}


def _get_navfiles(q: Query, _):
    # what the navigator lists: the two folders this lane owns, for the tabs, and
    # the immediate children of ONE directory under one of them. Bounded on
    # purpose. The old panel walked every folder's whole tree on every poll,
    # which is fine for a handful of notes but freezes on an internal folder that
    # holds large archived builds and reports; one directory per request reads
    # only what is on screen and costs nothing for a folder nobody has opened.
    # A directory that is missing or empty, or a lane the panel is not mounted
    # on, comes back present-and-empty so the panel can say so, not look broken.
    lane = q.one("lane")
    roots = _nav_roots(lane)
    meta = [{"root": base.name, "kind": kind, "exists": base.is_dir()}
            for kind, base in roots]
    kind = q.one("kind") or (roots[0][0] if roots else "")
    base = next((p for k, p in roots if k == kind), None)
    rel = q.one("rel")
    out = {"roots": meta, "kind": kind,
           "root": base.name if base is not None else "",
           "dir": rel, "exists": False, "entries": []}
    if base is None:
        return 200, out
    # the directory this listing is of: the root itself for a blank rel, else a
    # path under it, resolved and contained exactly like a file path. .. segments
    # and a symlinked directory pointing out of the root both land outside and
    # are refused here, before a single child is read
    try:
        target = (base / rel).resolve() if rel else base
    except OSError:
        return 200, out
    if not (target == base or base in target.parents) or not target.is_dir():
        return 200, out
    entries = []
    try:
        with os.scandir(target) as it:
            for e in it:
                entries.append(_nav_entry(e, base))
    except OSError:
        return 200, out
    # folders first, then files, each case-insensitively by name: the order the
    # panel used to build for itself, done once here so every reader agrees
    entries.sort(key=lambda x: (x["type"] != "dir", x["name"].casefold()))
    out["exists"] = True
    out["entries"] = entries
    return 200, out


def _get_navfile(q: Query, _):
    # one file's whole text for the editor, with the stamp the save guard will
    # want back. The path is resolved and contained like every navigator path;
    # then _read_capped opens it as a regular file only (never a directory, fifo,
    # socket or device, and without blocking or following a link swapped in at the
    # path), reading at most the cap plus one byte so the allocation is bounded.
    # A file that decodes as utf-8 but carries NUL or other control bytes, or that
    # is a known non-text media/document type, is refused, so the editor is never
    # handed bytes a later save would then write back over the real file.
    root, rel = q.one("root"), q.one("rel")
    p = _nav_path(q.one("lane"), root, rel)
    if p is None:
        return 400, {"error": "outside the navigator folders"}
    data = _read_capped(p, MAX_TEXT_BODY)
    if data is None:
        return 404, {"error": "no such file"}
    if len(data) > MAX_TEXT_BODY:
        return 413, {"error": "file is too large to open in the editor"}
    # both the requested name and the resolved target's name are checked: an
    # in-root alias named notes.txt pointing at doc.pdf must not slip a recognized
    # binary past the deny-list on its text-looking alias name. An in-root text
    # alias (its target a plain text file) still passes, since neither name is one
    if _binary_ext(rel) or _binary_ext(p.name):
        return 415, {"error": "this file type is not opened as text"}
    if not _looks_text(data):
        return 415, {"error": "not a text file"}
    text = data.decode("utf-8")
    # windows line endings are carried to the page rather than silently
    # flattened: the editor is told to keep them so a save writes the
    # file back in the endings it arrived in
    return 200, {"root": root, "rel": rel,
                 "text": text, "mtime": _nav_stamp(p), "crlf": "\r\n" in text}


def _get_navimg(q: Query, _):
    # one in-root image, for the navigator's inline preview. The same resolve and
    # containment as every navigator path, then a regular file whose extension is
    # one of the image types, read through the same bounded reader so a file that
    # grows after a size check can never be served past the cap. Served with the
    # exact headers /uploads uses: nosniff so the type cannot be reinterpreted, and
    # a sandbox CSP so even an SVG is dropped into an opaque origin where its
    # script, if any, cannot run. The bytes are a resource the browser loads into
    # an <img>, never markup injected into the board.
    p = _nav_path(q.one("lane"), q.one("root"), q.one("rel"))
    if p is None:
        return 400, {"error": "outside the navigator folders"}
    suffix = p.suffix.lower()
    if suffix not in IMG_TYPES:
        return 415, {"error": "not an image"}
    data = _read_capped(p, MAX_IMG_PREVIEW)
    if data is None:
        return 404, {"error": "no such file"}
    if len(data) > MAX_IMG_PREVIEW:
        return 413, {"error": "image is too large to preview"}
    return Response(data, media_type=IMG_TYPES[suffix],
                    headers={"Cache-Control": "no-store",
                             "X-Content-Type-Options": "nosniff",
                             "Content-Security-Policy": "sandbox"})


# -- the typing hold -------------------------------------------------------------
# The board does not hand a card to an agent while the reader is still typing on
# it. The Mac board and the phone page say "a change on this card" (POST /typing)
# each time the reader types, pastes or deletes in the card's typing box or moves
# its caret there, and the board keeps one thing for it: when the last change
# came in. A message the reader sends on the card is one more change, since a
# reader who sends a word at a time is still typing. /wait passes over a card
# whose last change is under TYPING_HOLD old, hands out the lane's next card
# instead, and wakes for the one it passed over the moment its hold runs out;
# /fresh hands an agent already holding the card none of its new messages until
# the same moment. A card the voice layer talks on, one sent a message with
# via=voice, is never held: each spoken message is whole when it lands and the
# person is waiting to hear the answer, so its sends and typing reports start
# nothing. Memory only: nothing here is saved, written to the transcript or
# shown, and the card itself is not touched, but for the one mark a card a page
# made is given by its first report (typed), which /discard reads (_post_typing).
_typed_at: dict[str, float] = {}   # card id -> time.monotonic() of the last change
_voice_cards: set[str] = set()     # card ids sent a via=voice message; ids are never reused


def _typing_left(bid: str, now: float) -> float:
    """Seconds left on this card's typing hold, 0 when it is not held. Callers
    hold _lock."""
    at = _typed_at.get(bid)
    if at is None or bid in _voice_cards:
        return 0.0
    return max(0.0, at + TYPING_HOLD - now)


def _typing_change(bid: str, now: float) -> None:
    """A change on the card at now. The latest change is kept, so a report
    that came in first but is read after a later send cannot move the card's
    time back. Callers hold _lock."""
    _typed_at[bid] = max(_typed_at.get(bid, now), now)


def _post_typing(q: Query, _):
    # when the change came in, read before the lock: a report that waits there
    # behind a send is still a change made before that send
    now = time.monotonic()
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        _typing_change(bid, now)
        # the words typed stay on the device they were typed on and never reach
        # the board, so /discard cannot see them: the first report on a card a
        # page made is written down on the card (typed), once and for good, since
        # the clock above is memory only and runs out after the typing hold. one
        # save a card, and none for any other card
        if box.get("by_hand") and not box.get("typed"):
            box["typed"] = True
            _save()
    return 200, {"ok": True}


# -- the agent's long poll, in three locked steps ------------------------------
# The waiting itself happens on the event loop (WaitRoute below), so a hundred
# agents waiting would cost a hundred coroutines and no threads at all. What
# needs the lock is short: entering, one attempt to claim, and leaving.

def _wait_enter(owner: str, agent: str | None, keep: str | None = None, operator: bool = False) -> None:
    """Count one more listener on this lane. The first ever listen for a lane
    records ever_listened and saves it, and the count is bumped only once that
    save has gone through: a save that fails raises before the bump and rolls
    _state back, so a lane can never be left showing a listener that a failed
    first wait never really had. Callers reach _wait_leave only when this
    returned, so the bump and the later decrement stay balanced. The wait is
    the lane's agent heard (_heard), and it stays in touch for as long as
    the count is up. keep, the receipt of a claim, counts it among the
    listeners that keep that claim (_listener_in_touch). operator says the
    listener carries the operator's mark: that the operator has listened on
    the lane (listeners) is saved the first time, the same way. The
    operator's listen that names no agent (one that answers a card itself
    because the project's agent could not start) clears the name the lane's
    agent last gave, so its reply is credited to no agent."""
    with _lock:
        if agent:
            _agent_names[owner] = agent[:24]
        elif operator:
            _agent_names[owner] = None
        ev = _state.setdefault("ever_listened", {})
        kinds = _state.setdefault("listeners", {})
        if not ev.get(owner) or (operator and kinds.get(owner) != "operator"):
            ev[owner] = True
            if operator:
                kinds[owner] = "operator"
            _save()   # raises SaveFailed on failure, before the count is touched
        _heard(owner)
        _waiters[owner] += 1
        if keep:
            open_ = _keepers.setdefault(owner, {})
            open_[keep] = open_.get(keep, 0) + 1


def _wait_leave(owner: str, keep: str | None = None) -> None:
    with _lock:
        _waiters[owner] -= 1
        _last_wait[owner] = time.time()
        # a wait is in touch until its very end, so the lane's quiet starts here
        _lane_heard[owner] = _lane_now()
        if keep:
            open_ = _keepers.setdefault(owner, {})
            if open_.get(keep, 0) > 1:
                open_[keep] -= 1
            else:
                open_.pop(keep, None)
            _keep_named(owner, keep)


def _keep_named(owner: str, keep: str) -> None:
    """A listener named the receipt keep just now: the claim it names stays in
    touch for LISTENER_TOUCH from here (_listener_in_touch). Callers hold _lock."""
    now = _lane_now()
    ended = _keep_ended.setdefault(owner, {})
    # a receipt last named LISTENER_TOUCH ago or more keeps nothing any more
    for gone in [t for t, at in ended.items() if now - at >= LISTENER_TOUCH]:
        del ended[gone]
    ended[keep] = now


def _wait_poll(owner: str):
    """One pass over the lane: the clocks, the steal-back, then a claim if a
    box is waiting. Answers the claim, or None when there is nothing to say
    yet, together with the seconds until the first card passed over for typing
    comes off its hold (None when none was), which is when to look again."""
    with _lock:
        # the short clock first: a hand-off nobody confirmed comes back
        # after 90 seconds, long before the steal-back below notices
        _release_unacked()
        # and a working flag whose lane went quiet drops its card out of
        # green, handing over a turn deferred under it
        _sweep()
        # and a claim whose listener is gone comes back after 15 minutes
        _steal_back()
        if _state["busy"][owner] is None:
            now = time.monotonic()
            queued = [i for i in _state["inbox"]
                      if (_box(i) or {}).get("owner", "facilitator") == owner]
            # a card the reader is typing on is passed over, and keeps its
            # place; a voice card never is
            bid = next((i for i in queued if not _typing_left(i, now)), None)
            if bid is not None:
                _state["inbox"].remove(bid)
                box = _box(bid)
                was = _green_now(box)
                _state["busy"][owner] = bid
                # the claim turns the card green, which brings it to Doing
                _lit(box, was, remember=True)
                _state["claimed"][owner] = [m["mid"] for m in box["pending"]]
                # and the widget messages waiting on it, which the claim hands
                # over beside them and never among them
                typed = box.get("widget_pending") or []
                if typed:
                    box["widget_held"] = [m["wid"] for m in typed]
                else:
                    box.pop("widget_held", None)
                # and the reminders that went off on it, the same way
                due = box.get("reminder_pending") or []
                if due:
                    box["reminder_held"] = [m["mid"] for m in due]
                else:
                    box.pop("reminder_held", None)
                # the hand-over itself, which is the one moment that can say
                # what a reply was given: this claim's own messages are noted
                # right here where the delivery happens. the claim is minted
                # whole and the note is written whole with it, so nothing an
                # earlier claim left behind can reach a later answer. a message
                # landing on this card after this line was handed over by
                # nothing, and nothing covers it until /fresh or a later claim
                # delivers it
                _hand_over(box, box["pending"])
                _state["busy_ts"][owner] = time.time()
                # who took it: the name this lane's listener gave on the /wait
                # that won the claim, kept on the card until the reply lands so a
                # later listener cannot change who is credited
                claimant = _agent_class(owner)
                if claimant:
                    box["claim_agent"] = claimant
                else:
                    box.pop("claim_agent", None)
                # every claim is provisional: the token below is what
                # POST /ack has to name, and until it does this claim is
                # on the 90 second clock. A lane holds one claim, so one
                # record per lane says everything about it
                token = secrets.token_hex(6)
                _state["ack"][owner] = {"box": bid, "token": token,
                                        "ts": time.time(), "confirmed": False}
                # that a receipt was minted, never the receipt itself
                _debug("claim", bid, owner=_owner_word(owner), token=bool(token))
                _save()
                payload = {
                    "box": bid, "title": box["title"],
                    "messages": [m["text"] for m in box["pending"]],
                    # where each message was typed, one entry per
                    # message in the same order: "mini" for the small
                    # card, "voice" for a spoken message, "dictation" and
                    # "mini-dictation" for one sent with dictated words in
                    # it, null for the big one. It rides beside messages instead of
                    # inside it because agent loops elsewhere read
                    # messages as plain strings
                    "message_via": [m.get("via") for m in box["pending"]],
                    # who sent each one, in the same shape: "agent" and the
                    # agent's name (or null when it gave none) for a message
                    # an agent sent for the reader, null and null for the
                    # reader's own. how it arrived stays message_via's
                    "message_by": [_sender(m).get("by") for m in box["pending"]],
                    "message_agent": [_sender(m).get("agent") for m in box["pending"]],
                    "queued_after": sum(1 for i in _state["inbox"]
                                        if (_box(i) or {}).get("owner", "facilitator") == owner),
                    # the receipt this hand-off has to come back with
                    "ack": token,
                }
                # the section the person put the card in after writing to it,
                # which the card goes back to when the reply is posted unless
                # the agent keeps it in Doing: only on a claim that holds one
                filed = _filed(box)
                if filed:
                    payload["filed"] = filed
                # what the person typed in the card's widget, in a list of its
                # own, each marked as the widget's: only on a claim that has
                # any, so every other claim reads exactly as it always did
                if typed:
                    payload["widget_messages"] = [_widget_entry(m) for m in typed]
                # the reminders that went off on the card, in a list of their own
                # in the order they went off, each with its words and details:
                # never among messages and never on the card, and only on a
                # claim that has any
                if due:
                    payload["reminder_messages"] = [_reminder_entry(m) for m in due]
                return payload, None
            return None, min((_typing_left(i, now) for i in queued), default=None)
        return None, None


def _rollback_claim(owner: str, bid: str, token: str) -> bool:
    """A hand-off that never reached its listener is undone: the box goes back
    to the FRONT of its lane's queue, exactly as a dead-socket write always
    did. Only the claim this token was minted for is touched. If the token has
    since been confirmed, the listener did get it and the claim stands; if the
    lane holds another claim or another token, that claim is somebody else's
    and stands too. True when something was rolled back."""
    with _lock:
        rec = _state.get("ack", {}).get(owner)
        if (not rec or rec.get("token") != token or rec.get("confirmed")
                or rec.get("box") != bid or _state["busy"].get(owner) != bid):
            return False
        _state["busy"][owner] = None
        _state["claimed"][owner] = []
        _state["ack"][owner] = None
        if bid not in _state["inbox"]:
            _state["inbox"].insert(0, bid)
        _log("dropped", bid, f"{owner} hand-off died on the wire, box re-queued")
        _save()
        return True


# -- POST -----------------------------------------------------------------------

# ---- attachments ----------------------------------------------------------------
# What an upload is allowed to be. The name only says which kind of file the
# sender means; the first bytes say which kind arrived, and the two have to
# agree, so a page renamed as a picture never reaches the uploads folder. The
# checks are loose within a kind on purpose (any of the box names a QuickTime
# file may open with, a bare frame as well as a tag for MP3, RTF as well as the
# Word binary for .doc), because a real file turned away is the worse mistake:
# what keeps an odd file harmless is how /uploads serves it, with nosniff and a
# sandbox, and this is the layer in front of that. The words are the phone's:
# it shows them to the person as they are.
UPLOAD_HEAD = 4096              # bytes of the start of a file its kind is read from
_ISO_BOXES = (b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip", b"pnot")
UPLOAD_KINDS = {
    ".png": ("a PNG picture", lambda h: h.startswith(b"\x89PNG\r\n\x1a\n")),
    ".jpg": ("a JPEG picture", lambda h: h.startswith(b"\xff\xd8\xff")),
    ".jpeg": ("a JPEG picture", lambda h: h.startswith(b"\xff\xd8\xff")),
    ".gif": ("a GIF picture", lambda h: h.startswith((b"GIF87a", b"GIF89a"))),
    ".webp": ("a WebP picture", lambda h: h[:4] == b"RIFF" and h[8:12] == b"WEBP"),
    ".svg": ("an SVG picture", lambda h: b"<svg" in h.lower()),
    ".mp4": ("an MP4 video", lambda h: h[4:8] in _ISO_BOXES),
    ".m4v": ("an M4V video", lambda h: h[4:8] in _ISO_BOXES),
    ".mov": ("a QuickTime video", lambda h: h[4:8] in _ISO_BOXES),
    ".webm": ("a WebM video", lambda h: h.startswith(b"\x1a\x45\xdf\xa3")),
    ".ogv": ("an Ogg video", lambda h: h.startswith(b"OggS")),
    ".mp3": ("an MP3 recording", lambda h: h.startswith(b"ID3") or (len(h) > 1 and h[0] == 0xFF and h[1] & 0xE0 == 0xE0)),
    ".m4a": ("an M4A recording", lambda h: h[4:8] in _ISO_BOXES),
    ".aac": ("an AAC recording", lambda h: h.startswith((b"ID3", b"ADIF")) or (len(h) > 1 and h[0] == 0xFF and h[1] & 0xF0 == 0xF0)),
    ".wav": ("a WAV recording", lambda h: h[:4] == b"RIFF" and h[8:12] == b"WAVE"),
    ".ogg": ("an Ogg recording", lambda h: h.startswith(b"OggS")),
    ".oga": ("an Ogg recording", lambda h: h.startswith(b"OggS")),
    ".opus": ("an Opus recording", lambda h: h.startswith(b"OggS")),
    ".weba": ("a WebM recording", lambda h: h.startswith(b"\x1a\x45\xdf\xa3")),
    ".pdf": ("a PDF", lambda h: b"%PDF-" in h[:1024]),
    ".doc": ("a Word document", lambda h: h.startswith((b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", b"{\\rtf"))),
    ".docx": ("a Word document", lambda h: h.startswith(b"PK\x03\x04")),
}
# what an SVG may not carry: script in any of the ways a document can hold it,
# an event handler on any element, a javascript: link, or HTML embedded in it.
# /uploads already serves an SVG where none of this could run; refusing it here
# means the folder never holds one that would run anywhere else
_SVG_SCRIPT = re.compile(rb"<script|<handler|<foreignobject|<iframe|<embed|<object|javascript:"
                         rb"|<[^<]{0,4096}?[\s\"'/]on[a-z]+\s*=", re.IGNORECASE)
_SVG_OVERLAP = 8192             # longer than any match above, so a read boundary never splits one
UPLOAD_WORDS = {
    "type": "That kind of file cannot be attached. Choose an image, video, audio, PDF or Word file.",
    "large": "The file is larger than 100 MiB, so it was not attached.",
    "empty": "The file is empty, so it was not attached.",
    "script": "That SVG carries script, so it was not attached.",
    "stalled": "The upload stopped arriving for a minute, so it was not saved.",
    "late": "The upload took longer than an hour, so it was not saved.",
    "op": "That upload id is not one this board can use.",
    "other": "That upload id belongs to another file.",
    "arriving": "That upload is still arriving.",
}
# the operation ids of finished uploads, oldest first, and the ones still
# coming in. Both are this server run's alone and touched only on the loop: an
# upload changes no board state, so a receipt lost to a restart costs a second
# copy of one file, never a second message
_upload_receipts: dict[str, dict] = {}
_uploads_arriving: set[str] = set()


def _upload_name(name: str) -> str:
    """The name a file is kept under after its stamp: letters, digits, dot,
    dash, underscore and space, the last 100 of them."""
    return "".join(c for c in name if c.isalnum() or c in "._- ").strip()[-100:] or "file"


def _upload_kind_error(ext: str, head: bytes) -> str | None:
    """Plain words when the start of a file is not the kind its name says."""
    kind = UPLOAD_KINDS.get(ext)
    if kind is None:
        return UPLOAD_WORDS["type"]
    words, matches = kind
    return None if matches(head) else f"That file is not {words}, whatever its name says, so it was not attached."


def _svg_carries_script(path: Path) -> bool:
    """The whole file is read for it, a MiB at a time with an overlap so a
    marker cut in two by the read is still seen whole."""
    tail = b""
    with path.open("rb") as source:
        while chunk := source.read(1024 * 1024):
            window = tail + chunk
            if _SVG_SCRIPT.search(window):
                return True
            tail = window[-_SVG_OVERLAP:]
    return False


# ---- the magic box -----------------------------------------------------------------
# One box per card, beside it on the Mac board, that the card's agent fills with
# text, markdown, a page of its own or a picture. The card carries magic =
# {open, kind, rev, ts} and nothing more, since /state is read so often;
# what the box holds is one file in MAGIC_DIR named by the card and the
# revision. A save that fails leaves the card naming the file it had, and the
# files of older revisions go only once the save that replaced them has landed
# (_magic_sweep). Nothing a box holds is ever served as a page from this
# address: the words travel as JSON, a picture with the upload's sandbox, and
# the page puts an agent's page in a sealed frame of its own.

_MAGIC_SAFE_ID = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._-]{0,63}")
# tried in this order: an SVG is the loosest check, so it comes last
MAGIC_PICTURES = (".png", ".jpg", ".gif", ".webp", ".svg")


def _magic_stem(bid: str) -> str:
    """The card's part of its box's file names: the id itself when it is a
    plain name, a hash of it otherwise, so no id can name a place outside the
    folder."""
    if _MAGIC_SAFE_ID.fullmatch(bid):
        return bid
    return "h" + hashlib.sha256(bid.encode()).hexdigest()[:24]


def _magic_file(bid: str, rev: int, ext: str = ".json") -> Path:
    return MAGIC_DIR / f"{_magic_stem(bid)}-{rev}{ext}"


def _magic_write(path: Path, data: bytes) -> None:
    """One file of a box, whole or not at all, readable by this account alone."""
    MAGIC_DIR.mkdir(mode=0o700, exist_ok=True)
    try:
        os.chmod(MAGIC_DIR, 0o700)
    except OSError:
        pass   # a volume that keeps no modes still takes the write
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(4)}.tmp")
    try:
        with open(tmp, "wb", opener=_private_opener) as f:
            f.write(data)
        os.replace(tmp, path)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def _magic_sweep(bid: str) -> None:
    """Every file of a card's box but the revision the card names now, and all
    of them for a card the board no longer has. A widget's own record is kept
    across the box's revisions, whatever the box holds now, and goes only with
    the card. Callers hold _lock."""
    box = _box(bid)
    if box is None:   # a card in the Bin keeps its box until it is deleted for good
        entry = _binned(bid)
        box = entry["card"] if entry else None
    keep = (box.get("magic") or {}).get("rev") if box else None
    mine = re.compile(re.escape(_magic_stem(bid)) + r"-([0-9]+)\.[a-z]+")
    widgets = re.compile(re.escape(_magic_stem(bid)) + r"@[a-z0-9-]+\.widget\.json")
    try:
        names = os.listdir(MAGIC_DIR)
    except OSError:
        return
    for name in names:
        hit = mine.fullmatch(name)
        if (hit and int(hit.group(1)) != keep) or (box is None and widgets.fullmatch(name)):
            (MAGIC_DIR / name).unlink(missing_ok=True)


def _magic_picture_ext(data: bytes) -> str | None:
    """Which picture the bytes are, read from their start the way an upload's
    are, or None."""
    head = data[:UPLOAD_HEAD]
    return next((ext for ext in MAGIC_PICTURES if UPLOAD_KINDS[ext][1](head)), None)


# A website, or a picture on one, is asked for by the board before the box
# shows anything. Only https, and only places on the public internet: a name
# that resolves to this computer, the home network, the tailnet or any other
# address that is not global is refused, at every hop of every redirect. The
# connection goes to the address that was checked, never to a second lookup of
# the name, which could answer differently. Nothing is sent with the request
# but the request: no cookies, no sign-in, nothing of the person's.

class _MagicRefused(Exception):
    def __init__(self, status: int, words: str) -> None:
        super().__init__(words)
        self.status, self.words = status, words


MAGIC_LOCAL_NAMES = (".local", ".localhost", ".internal", ".home.arpa", ".lan", ".ts.net")
_MAGIC_SHARED_SPACE = ipaddress.ip_network("100.64.0.0/10")   # the tailnet's addresses
MAGIC_NOT_PUBLIC = "addresses on this computer or the home network cannot be shown"
# the page is asked for as a browser asks for it, so the site answers with the
# framing headers it would send the person's Chrome
MAGIC_AGENT = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
               "(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 facilitator-board")


def _magic_public(ip: str) -> bool:
    """True for an address on the public internet. An IPv4 address written
    inside an IPv6 one is judged as the IPv4 address it carries."""
    try:
        addr = ipaddress.ip_address(ip.split("%")[0])
    except ValueError:
        return False
    if isinstance(addr, ipaddress.IPv6Address):
        if addr.ipv4_mapped is not None:
            addr = addr.ipv4_mapped
        elif addr.sixtofour is not None or addr.teredo is not None:
            return False
    return addr.is_global and not addr.is_multicast and addr not in _MAGIC_SHARED_SPACE


def _magic_address(text: str, resolve=None):
    """(the address, its host, its port, the addresses it resolves to) for an
    https address that names a public place, or _MagicRefused in plain words."""
    text = text.strip()
    if not text or len(text) > MAGIC_ADDRESS_MAX or re.search(r"[\x00-\x20\x7f\\]", text):
        raise _MagicRefused(400, "that is not one web address")
    try:
        url = urlparse(text)
        port = url.port or 443
    except ValueError:
        raise _MagicRefused(400, "that is not one web address") from None
    if url.scheme != "https":
        raise _MagicRefused(400, "only https addresses can be shown")
    if url.username or url.password:
        raise _MagicRefused(400, "an address with a name or password in it cannot be shown")
    host = (url.hostname or "").rstrip(".").lower()
    if not host:
        raise _MagicRefused(400, "that is not one web address")
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
    if literal is None and (host == "localhost" or host.endswith(MAGIC_LOCAL_NAMES) or "." not in host):
        raise _MagicRefused(400, MAGIC_NOT_PUBLIC)
    if literal is not None:
        ips = [str(literal)]
    else:
        try:
            found = (resolve or socket.getaddrinfo)(host, port, type=socket.SOCK_STREAM)
        except (OSError, UnicodeError):
            raise _MagicRefused(502, "that site's name could not be found") from None
        ips = list(dict.fromkeys(info[4][0] for info in found))
    if not ips or not all(_magic_public(ip) for ip in ips):
        raise _MagicRefused(400, MAGIC_NOT_PUBLIC)
    return text, host, port, ips


class _PinnedHTTPS(http.client.HTTPSConnection):
    """An https connection made to an address already checked, with the
    certificate checked against the name. The name is never looked up again,
    so the place that was checked is the place connected to."""

    def __init__(self, host: str, ip: str, port: int, timeout: float) -> None:
        super().__init__(host, port, timeout=timeout, context=ssl.create_default_context())
        self._pinned = ip

    def connect(self) -> None:
        sock = socket.create_connection((self._pinned, self.port), self.timeout)
        try:
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
        except BaseException:
            sock.close()
            raise


def _magic_fetch(url: str, limit: int, *, resolve=None, connect=None):
    """(final address, its host, status, headers, the first limit bytes, whether
    that was all of it) for an https address. Every hop is checked by
    _magic_address before it is asked, and redirects are followed here, at
    most MAGIC_REDIRECTS of them. Refusals and failures as _MagicRefused."""
    deadline = time.monotonic() + MAGIC_FETCH_TOTAL
    for _hop in range(MAGIC_REDIRECTS + 1):
        url, host, port, ips = _magic_address(url, resolve)
        parts = urlparse(url)
        path = (parts.path or "/") + ("?" + parts.query if parts.query else "")
        left = deadline - time.monotonic()
        if left <= 0:
            raise _MagicRefused(502, "that site took too long to answer")
        conn = None
        try:
            conn = (connect or _PinnedHTTPS)(host, ips[0], port, min(MAGIC_FETCH_STEP, left))
            conn.request("GET", path, headers={
                "User-Agent": MAGIC_AGENT, "Accept-Language": "en",
                "Accept": "text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.8",
                "Accept-Encoding": "identity"})
            res = conn.getresponse()
            where = res.getheader("Location")
            if res.status in (301, 302, 303, 307, 308) and where:
                url = urljoin(url, where.strip())
                continue
            got = bytearray()
            while len(got) <= limit:
                if time.monotonic() > deadline:
                    raise _MagicRefused(502, "that site took too long to answer")
                chunk = res.read(min(65536, limit + 1 - len(got)))
                if not chunk:
                    break
                got += chunk
            return url, host, res.status, res.headers, bytes(got[:limit]), len(got) <= limit
        except (OSError, http.client.HTTPException, UnicodeError, ValueError):
            raise _MagicRefused(502, "that site could not be reached") from None
        finally:
            if conn is not None:
                conn.close()
    raise _MagicRefused(502, f"that site redirected more than {MAGIC_REDIRECTS} times")


def _magic_frameable(headers) -> tuple[bool, str]:
    """Whether a site lets this board show it in a frame, by the rule
    browsers keep: an enforced policy's frame-ancestors wins over
    X-Frame-Options, and the board's page is http://127.0.0.1, so only a
    source of * or http: lets it in. With no frame-ancestors anywhere,
    X-Frame-Options DENY or SAMEORIGIN refuses; any other value is ignored, as
    browsers ignore it. The reason is fixed words, never the header's own
    text, since what a site says goes back to no agent."""
    named = False
    for value in headers.get_all("Content-Security-Policy") or []:
        for policy in value.split(","):
            for directive in policy.split(";"):
                words = directive.split()
                if words and words[0].lower() == "frame-ancestors":
                    named = True
                    if not any(w.lower() in ("*", "http:") for w in words[1:]):
                        return False, "Content-Security-Policy frame-ancestors"
                    break
    if named:
        return True, ""
    said = {v.strip().lower() for value in headers.get_all("X-Frame-Options") or [] for v in value.split(",")}
    for word in ("deny", "sameorigin"):
        if word in said:
            return False, "X-Frame-Options " + word.upper()
    return True, ""


class _MagicPreview(HTMLParser):
    """The few things a preview shows, out of the head of a page: its title
    and its description, from the page's own tags and its Open Graph ones."""
    WANTED = ("og:title", "og:description", "og:site_name", "description")

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.found: dict = {}
        self.title: list = []
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self._in_title = True
        elif tag == "meta":
            a = {k.lower(): v or "" for k, v in attrs}
            name = (a.get("property") or a.get("name") or "").lower()
            if name in self.WANTED and "content" in a:
                self.found.setdefault(name, a["content"])

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title.append(data)


def _magic_plain(text: str, cap: int) -> str:
    """One line of plain words: controls gone, spaces collapsed, at most cap
    characters, an ellipsis where it was cut."""
    words = " ".join(re.sub(r"[\x00-\x1f\x7f]", " ", text or "").split())
    return words if len(words) <= cap else words[:cap - 1].rstrip() + "…"


def _magic_preview(page: bytes, headers, host: str) -> dict:
    """{title, description, site} for a preview, as plain text."""
    charset = headers.get_content_charset() if headers is not None else None
    if not charset:
        named = re.search(rb"<meta[^>]+charset=[\"']?([A-Za-z0-9_-]+)", page[:4096], re.IGNORECASE)
        charset = named.group(1).decode("ascii") if named else "utf-8"
    try:
        text = page.decode(charset, "replace")
    except LookupError:
        text = page.decode("utf-8", "replace")
    reader = _MagicPreview()
    try:
        reader.feed(text)
        reader.close()
    except Exception:
        pass   # a page too broken to read keeps whatever was read before it broke
    found = reader.found
    return {"title": _magic_plain(found.get("og:title") or "".join(reader.title), 200),
            "description": _magic_plain(found.get("og:description") or found.get("description", ""), 500),
            "site": _magic_plain(found.get("og:site_name") or host, 80)}


def _magic_website(text: str, **fetching) -> tuple[dict, str]:
    """A website's record, shown in a frame when it allows that and as a
    preview when it does not, and its host."""
    url, host, status, headers, page, _whole = _magic_fetch(text, MAGIC_PAGE_HEAD, **fetching)
    html_page = headers.get_content_type() in ("text/html", "application/xhtml+xml")
    if not 200 <= status < 300:
        framed, reason = False, f"the site answered {status}"
    elif not html_page:
        framed, reason = False, "not a web page"
    else:
        framed, reason = _magic_frameable(headers)
    preview = _magic_preview(page, headers, host) if html_page else {"title": "", "description": "", "site": host}
    return {"url": url, "shown": "frame" if framed else "preview", "reason": reason, "preview": preview}, host


def _magic_web_picture(text: str, **fetching) -> tuple[bytes, str]:
    """A picture on the web, downloaded once, so its site never sees the
    person's browser; and its host."""
    _url, host, status, _headers, data, whole = _magic_fetch(text, MAGIC_IMAGE_MAX, **fetching)
    if not 200 <= status < 300:
        raise _MagicRefused(502, f"the picture's site answered {status}")
    if not whole:
        raise _MagicRefused(413, "the picture is larger than 10 MiB")
    return data, host


def _magic_one_address(body: bytes) -> str | None:
    """The body as one web address on one line, or None."""
    text = body.decode("utf-8", "replace").strip()
    if not text or len(body) > MAGIC_ADDRESS_MAX or "\n" in text:
        return None
    return text if re.match(r"(?i)[a-z][a-z0-9+.-]*://", text) else None


def _magic_store(bid: str, kind: str, title: str, record: dict, picture: bytes | None, note: dict,
                 widget: str | None = None):
    """The box's new content written and the card naming it, saved as one
    change. Run through _run_state_request, so a failure puts the board back.
    widget: the name of the widget an html page is, whose record (messages,
    answers, memory) the same name finds again on the page that replaces it."""
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        rev = int((box.get("magic") or {}).get("rev", 0)) + 1
        wrev = int((box.get("magic") or {}).get("wrev", 0))
        now = time.time()
        record = {"box": bid, "kind": kind, "title": title, "rev": rev, "ts": now, **record,
                  **({"widget": widget} if widget else {})}
        try:
            if picture is not None:
                _magic_write(_magic_file(bid, rev, record["ext"]), picture)
            _magic_write(_magic_file(bid, rev), json.dumps(record).encode())
        except OSError as e:
            _error("magicfail", bid, reason=e.strerror or type(e).__name__)
            return 500, {"error": "the box could not be written"}
        box["magic"] = {"open": True, "kind": kind, "rev": rev, "ts": now,
                        **({"widget": widget, "wrev": wrev} if widget else {})}
        _magic_sweep_due.append(bid)
        # the transcript keeps that a box was opened and what kind, never what
        # it holds, the way a quick note is kept by its length. The log line
        # leaves out the host as well: which site someone opened is theirs
        _log("magic", bid, "", log_fields={k: v for k, v in note.items() if k != "host"}, **note)
        _save()
        answer = {"ok": True, "box": bid, "kind": kind, "rev": rev, "shown": record.get("shown", "inline"),
                  **({"widget": widget} if widget else {})}
        for key in ("reason", "url"):
            if record.get(key):
                answer[key] = record[key]
        return 200, answer


def _post_magic(q: Query, body: bytes):
    """Fill a card's box and open it, in place of whatever it held."""
    bid, kind = q.one("box"), q.one("kind")
    title = " ".join(q.one("title").split())
    widget = q.one("widget") or None
    with _lock:
        if _box(bid) is None:
            return 400, {"error": "bad box"}
    if kind not in MAGIC_KINDS:
        return 400, {"error": "kind must be one of " + ", ".join(MAGIC_KINDS)}
    if widget is not None and kind != "html":
        return 400, {"error": "only an html page can be a widget"}
    if widget is not None and not WIDGET_NAME.fullmatch(widget):
        return 400, {"error": "a widget's name is 1 to 40 lowercase letters, digits or -, starting with a letter or digit"}
    if len(title) > MAGIC_TITLE_MAX:
        return 400, {"error": f"title over {MAGIC_TITLE_MAX} characters"}
    if not body.strip():
        return 400, {"error": "the box would be empty"}
    picture, host = None, None
    # the web is asked here, before the board's lock is taken, since a site
    # can take seconds to answer and the board must not wait on it
    try:
        if kind == "url":
            address = _magic_one_address(body)
            if address is None:
                return 400, {"error": "a website box takes one web address on one line"}
            record, host = _magic_website(address)
        elif kind == "image":
            ext = _magic_picture_ext(body)
            address = None if ext else _magic_one_address(body)
            if address is not None:
                body, host = _magic_web_picture(address)
                ext = _magic_picture_ext(body)
            if ext is None:
                return 415, {"error": "that is not a PNG, JPEG, GIF, WebP or SVG picture"}
            if ext == ".svg" and _SVG_SCRIPT.search(body):
                return 415, {"error": "that SVG carries script"}
            record, picture = {"ext": ext}, body
        else:
            if len(body) > MAX_TEXT_BODY:
                return 413, {"error": "text and pages are limited to 1 MiB"}
            words = body.decode("utf-8", "replace").strip()
            record = {"html": words} if kind == "html" else {"text": words}
    except _MagicRefused as refused:
        return refused.status, {"error": refused.words}
    # the host of a website or a web picture, never the rest of its address
    note = {"action": "open", "magic": kind, "bytes": len(body), "title_chars": len(title),
            **({"host": host} if host else {})}
    return _run_state_request(_magic_store, bid, kind, title, record, picture, note, widget)


def _magic_flag(q: Query, opened: bool):
    """Hide a card's box or show it again; what it holds is kept either way."""
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        magic = box.get("magic")
        if not magic:
            return 404, {"error": "this card has no magic box"}
        if magic.get("open") != opened:
            magic["open"] = opened
            action = "reopen" if opened else "close"
            _log("magic", bid, "", log_fields={"action": action}, action=action)
            _save()
        return 200, {"ok": True, "box": bid, "open": opened, "rev": magic["rev"]}


def _post_magic_close(q: Query, _):
    return _magic_flag(q, False)


def _post_magic_reopen(q: Query, _):
    return _magic_flag(q, True)


def _magic_record(bid: str):
    """(status, the card's magic field, its stored record): read under the lock,
    so the file read is the revision the card names."""
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, None, None
        magic = dict(box["magic"]) if box.get("magic") else None
        if magic is None:
            return 404, None, None
        try:
            return 200, magic, json.loads(_magic_file(bid, magic["rev"]).read_bytes())
        except (OSError, ValueError):
            return 404, None, None


def _magic_missing(status: int):
    return status, {"error": "bad box" if status == 400 else "this card has no magic box"}


def _get_magic(q: Query, _):
    """What an agent may read back about a box: never what a website said."""
    bid = q.one("box")
    status, magic, record = _magic_record(bid)
    if record is None:
        return _magic_missing(status)
    out = {"box": bid, "open": magic["open"], "kind": record["kind"], "title": record.get("title", ""),
           "rev": magic["rev"], "ts": record.get("ts", 0), "shown": record.get("shown", "inline")}
    for key in ("reason", "url", "widget"):
        if record.get(key):
            out[key] = record[key]
    return 200, out


def _get_magic_body(q: Query, _):
    """What the box holds, for the page, as JSON and never as a page."""
    bid = q.one("box")
    status, magic, record = _magic_record(bid)
    if record is None:
        return _magic_missing(status)
    out = {"box": bid, "open": magic["open"], "kind": record["kind"], "title": record.get("title", ""),
           "rev": magic["rev"]}
    if record["kind"] == "image":
        out["src"] = f"/magic/img?box={quote(bid, safe='')}&rev={magic['rev']}"
    for key in ("text", "html", "url", "shown", "reason", "preview", "widget"):
        if key in record:
            out[key] = record[key]
    return Response(json.dumps(out).encode(), media_type="application/json",
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


def _get_magic_img(q: Query, _):
    """A box's picture, served the way an upload is: its type cannot be
    reinterpreted and it sits in a sandbox, so an SVG runs nothing."""
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        magic = (box or {}).get("magic") or {}
        if magic.get("kind") != "image":
            return 404, {"error": "this card's box holds no picture"}
        try:
            ext = json.loads(_magic_file(bid, magic["rev"]).read_bytes())["ext"]
            data = _magic_file(bid, magic["rev"], ext).read_bytes()
        except (OSError, ValueError, KeyError):
            return 404, {"error": "this card's box holds no picture"}
    return Response(data, media_type=IMG_TYPES[ext],
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                             "Content-Security-Policy": "sandbox"})


# ---- a widget ----------------------------------------------------------------------
# An html box filled with widget=NAME is a widget: its page may talk with the
# board over the box's own message channel (MagicBox.pageDoc, magicView in
# card-logic.js), and no other box's may. What the person types in it and sends
# reaches the card's agent in /wait and /fresh as widget_messages, beside the
# card's own messages and never among them, and the agent answers into the
# widget with POST /magic/answer. Neither is put on the card: its messages, its
# replies, its answered batches and /thread stay as they are. Both are kept in
# the widget's own record, one file per card and widget name in MAGIC_DIR, with
# the widget's own memory (its state, such as what it shows), and both are
# written to the transcript as rows of their own kinds, widget and
# widget_answer. The card carries magic.widget and magic.wrev, which moves with
# every message and answer, so an open page reads the record again within one
# reading of the board. The board's own page passes a message on only after a
# click or key of the person's in the box, which no page can make (magicView);
# here only the page's own routes take one, and no agent's request does. The
# answer route is the agent's alone, and neither a page nor the phone reaches it.

_widget_sends: dict[str, list] = {}   # card id -> time.monotonic() of the widget's recent sends, under _lock


def _widget_of(box: dict) -> str | None:
    """The name of the widget the card's box holds now, or None."""
    magic = box.get("magic") or {}
    name = magic.get("widget")
    return name if magic.get("kind") == "html" and isinstance(name, str) and WIDGET_NAME.fullmatch(name) else None


def _widget_file(bid: str, name: str) -> Path:
    # an @ is never in a card's part of a name (_MAGIC_SAFE_ID), so no card's
    # widget file can be taken for another card's
    return MAGIC_DIR / f"{_magic_stem(bid)}@{name}.widget.json"


def _widget_raw(bid: str, name: str) -> bytes | None:
    try:
        return _widget_file(bid, name).read_bytes()
    except OSError:
        return None


def _widget_read(bid: str, name: str) -> dict:
    """The widget's record: thread, the person's messages and the agent's
    answers, oldest first; next, the next one's id; trev and srev, the
    thread's and the state's revisions; state, the widget's own memory or
    None. A record missing or unreadable reads empty."""
    try:
        rec = json.loads(_widget_raw(bid, name) or b"null")
    except ValueError:
        rec = None
    rec = rec if isinstance(rec, dict) else {}
    count = lambda v: v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else 0
    thread = [m for m in rec.get("thread") or [] if isinstance(m, dict)] if isinstance(rec.get("thread"), list) else []
    top = max((count(m.get("id")) for m in thread), default=0)
    return {"thread": thread, "next": max(count(rec.get("next")), top + 1), "trev": count(rec.get("trev")),
            "state": rec["state"] if isinstance(rec.get("state"), dict) else None, "srev": count(rec.get("srev"))}


def _widget_write(bid: str, name: str, rec: dict) -> None:
    _magic_write(_widget_file(bid, name), json.dumps({"box": bid, "widget": name, **rec}).encode())


def _widget_saved(bid: str, name: str, before: bytes | None) -> None:
    """The board saved after its widget's record was written: a save that
    fails puts the record back as it was, so the two never disagree."""
    try:
        _save()
    except BaseException:
        try:
            if before is None:
                _widget_file(bid, name).unlink(missing_ok=True)
            else:
                _magic_write(_widget_file(bid, name), before)
        except OSError:
            pass
        raise


def _widget_entry(m: dict) -> dict:
    """One message typed in a widget, as its agent is handed it, marked as
    the widget's."""
    return {"from": "widget", "widget": m.get("widget", ""), "about": m.get("about", ""),
            "text": m.get("text", ""), "ts": m.get("ts", 0)}


def _widget_card(q: Query):
    """(status, error or None, the card, its widget's name) for a widget
    route's box=, rev= checked against the page's revision when given.
    Callers hold _lock."""
    box = _box(q.one("box"))
    if box is None:
        return 400, {"error": "bad box"}, None, None
    name = _widget_of(box)
    if name is None:
        return 404, {"error": "this card's box is not a widget"}, None, None
    if "rev" in q and q.one("rev") != str(box["magic"]["rev"]):
        return 409, {"error": "this page was replaced"}, None, None
    return 200, None, box, name


def _widget_body(text: str) -> dict | None:
    try:
        said = json.loads(text or "")
    except ValueError:
        return None
    return said if isinstance(said, dict) else None


def _get_magic_widget(q: Query, _):
    """The widget's record, for the page showing it and for its agent."""
    with _lock:
        status, error, box, name = _widget_card(q)
        if error:
            return status, error
        rec = _widget_read(box["id"], name)
        out = {"box": box["id"], "widget": name, "rev": box["magic"]["rev"], "wrev": box["magic"].get("wrev", 0),
               "thread": rec["thread"], "trev": rec["trev"], "state": rec["state"], "srev": rec["srev"]}
    return Response(json.dumps(out).encode(), media_type="application/json",
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


def _post_magic_send(q: Query, text: str):
    """The person's message typed in a widget, about one of the agent's own ids
    (about, which may be empty). The body is {text, about}; rev is the page's
    revision and op the page's operation id, as /send takes one."""
    if q.agent:
        return 403, {"error": "a widget's messages come only from the board's own page"}
    bid, op = q.one("box"), q.one("op")
    if op and not _op_id_ok(op):
        return 400, {"error": "bad operation id"}
    said = _widget_body(text)
    if said is None:
        return 400, {"error": "a widget message is a JSON object"}
    words, about = said.get("text"), said.get("about", "")
    if not isinstance(words, str) or not words.strip():
        return 400, {"error": "a widget message needs words"}
    words = words.strip()
    if len(words) > WIDGET_TEXT_MAX:
        return 400, {"error": f"a widget message is at most {WIDGET_TEXT_MAX} characters"}
    if not isinstance(about, str) or (about and not WIDGET_ABOUT.fullmatch(about)):
        return 400, {"error": "about is one id of 1 to 64 letters, digits, ., - or _"}
    # the words lose their curse words as a card's messages do (_curse_free);
    # the receipt's fingerprint is over the words as sent
    kept = _curse_free(words)
    if kept is None:
        return 503, {"error": EXPLETIVES_UNREADABLE}
    now = time.monotonic()
    with _lock:
        fp = _fingerprint("widget", bid, about, words) if op else ""
        if op:
            found, rec = _op_lookup(op, fp)
            if found == "mismatch":
                return 409, {"error": "operation id reused with a different payload"}
            if found == "same":
                return 200, {**rec["result"], "replayed": True}
        status, error, box, name = _widget_card(q)
        if error:
            return status, error
        sent = [t for t in _widget_sends.get(bid, []) if now - t < 60]
        if (sent and now - sent[-1] < WIDGET_SEND_GAP) or len(sent) >= WIDGET_SEND_MINUTE:
            return 429, {"error": "too many messages from this widget; wait a moment"}
        words = kept
        before = _widget_raw(bid, name)
        rec = _widget_read(bid, name)
        wid, ts = rec["next"], time.time()
        rec["next"] += 1
        rec["trev"] += 1
        rec["thread"].append({"id": wid, "by": "you", "about": about, "text": words, "ts": ts})
        try:
            _widget_write(bid, name, rec)
        except OSError as e:
            _error("widgetfail", bid, reason=e.strerror or type(e).__name__)
            return 500, {"error": "the widget could not be written"}
        msg = {"wid": wid, "widget": name, "about": about, "text": words, "ts": ts, **({"op": op} if op else {})}
        box.setdefault("widget_pending", []).append(msg)
        box["magic"]["wrev"] = int(box["magic"].get("wrev", 0)) + 1
        ow = box.get("owner", "facilitator")
        if bid not in _state["inbox"] and _state["busy"].get(ow) != bid:
            _state["inbox"].append(bid)
        result = {"ok": True, "box": bid, "id": wid}
        if op:
            _op_commit(op, fp, "widget", bid, result)
        _log("widget", bid, words, log_fields={"widget": name}, widget=name, about=about, wid=wid,
             **({"op": op} if op else {}),
             device="phone" if q.gated else "mac", method="typed", words=_word_count(words))
        _widget_saved(bid, name, before)
        _widget_sends[bid] = sent + [now]
        # one more change on the card, so the typing hold covers a quick run
        # of them as it covers messages typed on the card
        _typing_change(bid, time.monotonic())
        _notify()
        _note_active(q)
        return 200, result


def _post_magic_state(q: Query, text: str):
    """The widget's own memory, a JSON object, whole: {state}. It is the
    page's to keep, wakes nobody and puts nothing in the transcript."""
    if q.agent:
        return 403, {"error": "a widget's memory is kept only by the board's own page"}
    said = _widget_body(text)
    state = said.get("state") if said is not None else None
    if not isinstance(state, dict):
        return 400, {"error": "a widget's state is a JSON object"}
    if len(json.dumps(state).encode()) > WIDGET_STATE_MAX:
        return 413, {"error": f"a widget's state is at most {WIDGET_STATE_MAX // 1024} KiB"}
    with _lock:
        status, error, box, name = _widget_card(q)
        if error:
            return status, error
        rec = _widget_read(box["id"], name)
        rec["state"] = state
        rec["srev"] += 1
        try:
            _widget_write(box["id"], name, rec)
        except OSError as e:
            _error("widgetfail", box["id"], reason=e.strerror or type(e).__name__)
            return 500, {"error": "the widget could not be written"}
        return 200, {"ok": True, "srev": rec["srev"]}


def _post_magic_answer(q: Query, text: str):
    """The card's agent answers in its widget, about one of its own ids
    (about, which may be empty). The answer goes into the widget's record and
    the open page, never onto the card. The widget messages about that id the
    agent holds in its claim on the card are answered by it; once its claim
    holds nothing else, neither the card's messages, the widget's nor a
    reminder, the claim is let go, and the card is left as it was."""
    if not q.agent:
        return 403, {"error": "only the card's agent answers in its widget"}
    bid, about = q.one("box"), q.one("about")
    agent = q.one("agent").strip()[:24]
    if about and not WIDGET_ABOUT.fullmatch(about):
        return 400, {"error": "about is one id of 1 to 64 letters, digits, ., - or _"}
    if not text:
        return 400, {"error": "the answer is empty"}
    if len(text) > WIDGET_TEXT_MAX:
        return 400, {"error": f"an answer is at most {WIDGET_TEXT_MAX} characters: this one is {len(text)}"}
    with _lock:
        status, error, box, name = _widget_card(q)
        if error:
            return status, error
        before = _widget_raw(bid, name)
        rec = _widget_read(bid, name)
        wid = rec["next"]
        rec["next"] += 1
        rec["trev"] += 1
        rec["thread"].append({"id": wid, "by": "agent", "about": about, "text": text, "ts": time.time(),
                              **({"agent": agent} if agent else {})})
        try:
            _widget_write(bid, name, rec)
        except OSError as e:
            _error("widgetfail", bid, reason=e.strerror or type(e).__name__)
            return 500, {"error": "the widget could not be written"}
        ow = box.get("owner", "facilitator")
        answered, released = 0, False
        if _state["busy"].get(ow) == bid:
            handed = box.get("widget_held") or []
            done = {m["wid"] for m in box.get("widget_pending") or []
                    if m["wid"] in handed and m.get("about", "") == about}
            if done:
                answered = len(done)
                box["widget_pending"] = [m for m in box["widget_pending"] if m["wid"] not in done]
                box["widget_held"] = [w for w in handed if w not in done]
                if not box["widget_pending"]:
                    del box["widget_pending"]
                if not box["widget_held"]:
                    del box["widget_held"]
                # a reminder the claim handed over is answered by a reply alone
                if not box.get("widget_held") and not _state["claimed"][ow] and not box.get("reminder_held"):
                    _state["busy"][ow] = None
                    _state["claimed"][ow] = []
                    _state["ack"][ow] = None
                    box.pop("claim_agent", None)
                    released = True
                    if _waiting(box) and bid not in _state["inbox"]:
                        _state["inbox"].append(bid)
                    elif not _waiting(box) and bid in _state["inbox"]:
                        _state["inbox"].remove(bid)
        _last_wait[ow] = time.time()   # an answer proves the lane's agent is alive, as a reply does
        box["magic"]["wrev"] = int(box["magic"].get("wrev", 0)) + 1
        _log("widget_answer", bid, text, log_fields={"widget": name, "answered": answered},
             widget=name, about=about, wid=wid, answered=answered, **({"agent": agent} if agent else {}))
        _widget_saved(bid, name, before)
        return 200, {"ok": True, "box": bid, "id": wid, "answered": answered, "released": released}


def _sweep_upload_parts() -> None:
    """Part files an upload left behind when the server stopped under it. One
    still younger than an upload may take could belong to a server starting
    beside this one, so only older ones go."""
    try:
        for part in UPLOADS.glob(".*.part"):
            try:
                if time.time() - part.stat().st_mtime > UPLOAD_TIME_LIMIT:
                    part.unlink()
            except OSError:
                pass
    except OSError:
        pass


# The files the board keeps about the person's work, by name, for the sweep
# below. server.py, the pages and run.config.json are not among them.
PRIVATE_FILES = ("state.json", "state.json.bak-*", "state.tmp", "transcript.jsonl", "settings.json",
                 "settings.json.tmp", "settings.json.bad-*", "vapid-key.pem", "bridge-auth.json",
                 "tokens-cache.json", "tokens-cache.json.tmp", "claude-limits.json",
                 "claude-limits.json.tmp", "usage-counts.json", "usage-counts.json.tmp",
                 "usage-install.json", "usage-install.json.tmp", "usage-active.json", "usage-active.json.tmp",
                 "usage-baseline.json", "usage-baseline.json.tmp", "profile.json", "profile.json.tmp",
                 "search-index.sqlite", "search-index.sqlite-wal", "search-index.sqlite-shm",
                 "board.sqlite", "board.sqlite-wal", "board.sqlite-shm",
                 "server.lock", "agent.key", "agent.key.tmp", "agent.curl", "agent.curl.tmp",
                 "window-keys.json", "window-keys.json.tmp")
PRIVATE_LOGS = ("server-*.log", "client-*.jsonl", "bridge-*.log", "chromelog-*.log")


def _tighten_private_files() -> None:
    """Files an earlier board, or an earlier version of this one, left readable
    by other accounts on the machine lose the group and other permissions.
    Only regular files under the board's own names are touched: never a link,
    a folder, or anything else that happens to sit in the same place."""
    places = ((DATA, PRIVATE_FILES), (LOG_DIR, PRIVATE_LOGS),
              (UPLOADS, ("*",)), (OLD_UPLOADS, ("*",)))
    narrowed = 0
    for folder, patterns in places:
        for pattern in patterns:
            try:
                found = list(folder.glob(pattern))
            except OSError:
                continue
            for path in found:
                try:
                    seen = path.lstat()
                    if stat.S_ISREG(seen.st_mode) and seen.st_mode & 0o077:
                        os.chmod(path, stat.S_IMODE(seen.st_mode) & ~0o077)
                        narrowed += 1
                except OSError:
                    pass
    if narrowed:
        _info("private", files=narrowed)


def _post_clientlog(q: Query, raw: bytes):
    # what a page noticed and has no other way to say: a thrown error, a
    # rejected promise, a fetch or a render that failed, a timer that ran
    # late. The size cap is applied to the body before it is read at all
    try:
        batch = json.loads(raw.decode("utf-8", "replace")) if raw else None
    except ValueError:
        batch = None
    page = batch.get("page") if isinstance(batch, dict) else None
    reports = batch.get("reports") if isinstance(batch, dict) else None
    who = _client_who(batch) if isinstance(batch, dict) else None
    if (page not in CLIENT_PAGES or who is None or not isinstance(reports, list) or not reports
            or not all(isinstance(r, dict) and r.get("kind") in CLIENT_KINDS
                       for r in reports)):
        # nothing of a batch this board cannot read is stored, the way
        # every other record-taking route on here already refuses
        return 400, {"error": "bad report batch"}
    if len(reports) > CLIENT_MAX_REPORTS:
        return 400, {"error": "too many reports in one batch"}
    if any(r["kind"] == "incident" and not _incident_valid(page, r) for r in reports):
        return 400, {"error": "bad incident history"}
    if any(r["kind"] in NOTICE_FIELDS and not _notice_valid(page, r) for r in reports):
        return 400, {"error": "bad notification report"}
    if any(r["kind"] == "linereport" and not _line_report_valid(page, r) for r in reports):
        return 400, {"error": "bad line report"}
    if any(r["kind"] == "inputtrail" and not _trail_valid(page, r) for r in reports):
        return 400, {"error": "bad input trail"}
    if any(r["kind"] == "appreturn" and not _return_valid(page, r) for r in reports):
        return 400, {"error": "bad return record"}
    try:
        written, dropped = _client_batch(page, reports, who)
    except OSError:
        return 503, {"error": "the diagnostic log could not be written"}
    return 200, {"ok": True, "written": written, "dropped": dropped}


def _post_navsave(q: Query, raw: bytes):
    # the body is taken raw because the shared text read strips it: a file's
    # trailing newline is content and losing it would break the round trip on the
    # very first save. The navigator never creates files, so the target has to
    # already exist as a regular file; what is there now has to itself be text, so
    # a binary is never overwritten through an arbitrary utf-8 body; and the new
    # body has to be text too. The endpoint has already capped the body at
    # MAX_TEXT_BODY before these bytes were kept.
    root, rel = q.one("root"), q.one("rel")
    p = _nav_path(q.one("lane"), root, rel)
    if p is None:
        return 400, {"error": "outside the navigator folders"}
    if not _looks_text(raw):
        return 415, {"error": "refusing to save non-text content"}
    # the resolved target's name too, so an alias name cannot hide a binary target
    if _binary_ext(rel) or _binary_ext(p.name):
        return 415, {"error": "this file type is not editable as text"}
    # what is on disk right now, through the same bounded regular-file reader: None
    # when the target is missing or not a regular file (the navigator creates
    # nothing and never writes a directory or a special file), and refused if it is
    # too large or is itself binary. This is the guard that stops a POST straight at
    # a binary path from clobbering it with a text body.
    current = _read_capped(p, MAX_TEXT_BODY)
    if current is None:
        return 404, {"error": "no such file"}
    if len(current) > MAX_TEXT_BODY or not _looks_text(current):
        return 415, {"error": "refusing to overwrite a non-text file"}
    # the stale-write guard: the stamp the page was handed on read comes
    # back here, and a file whose stamp has moved since is one somebody
    # else has written. Refused with the current stamp so the page can
    # say plainly what happened; the reader's text is never merged or dropped for
    # the reader, it stays in the editor where it can still be seen
    try:
        now = _nav_stamp(p)
    except OSError:
        return 400, {"error": "unreadable file"}
    was = q.one("mtime")
    if was and was != now:
        return 409, {"error": "changed on disk", "mtime": now}
    # the temp is a fresh, exclusive descriptor in the target's own directory:
    # mkstemp opens with O_CREAT|O_EXCL|O_NOFOLLOW, so it can neither reuse a real
    # neighbour (no data loss) nor follow a symlink planted at a predictable
    # <name>.tmp (no write or chmod outside the root), which the old fixed name
    # could. The permission bits are copied onto that descriptor with fchmod, then
    # one atomic rename puts it in place. Only the temp this request itself made is
    # ever cleaned up on failure; no pre-existing neighbour is touched.
    try:
        mode = os.stat(p).st_mode & 0o777
    except OSError:
        mode = None
    try:
        fd, tmpname = tempfile.mkstemp(dir=str(p.parent), prefix=p.name + ".", suffix=".tmp")
    except OSError as e:
        return 400, {"error": str(e)}
    tmp = Path(tmpname)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(raw)
            if mode is not None:
                os.fchmod(fh.fileno(), mode)
        os.replace(tmp, p)
    except OSError as e:
        tmp.unlink(missing_ok=True)
        return 400, {"error": str(e)}
    return 200, {"ok": True, "mtime": _nav_stamp(p)}


# ---- curse words saved as [expletive] ---------------------------------------------
# With the board's expletives setting "1" (Settings, Editor, "Replace curse
# words", on the Mac and the phone; off unless turned on), the words of each
# message the reader sends, typed or spoken, on a card or in its widget, from
# the Mac board or the phone, are saved with every curse word on
# expletives.txt replaced by [expletive]; expletives.py says how a word is
# matched. The swap happens here, before anything is kept, so state.json, the
# transcript, the search index, every page and every agent route only ever
# hold the masked words, and nothing swaps them back. An agent's own message
# (by=agent) is kept as it came, and so are card titles typed as titles,
# replies and attachments. A list that cannot be read refuses the message
# (None) rather than keep the words unmasked.
EXPLETIVES_SETTING = "expletives"
EXPLETIVES_UNREADABLE = "the curse word list could not be read, so the message was not saved"


def _curse_free(text: str) -> str | None:
    """The reader's words as they are to be kept: with the switch off, as
    sent; with it on, with their curse words replaced, or None when the word
    list cannot be read. Takes _settings_lock, so callers do not hold _lock."""
    with _settings_lock:
        on = _settings_file()["values"].get(EXPLETIVES_SETTING) == "1"
    if not on or not text:
        return text
    try:
        import expletives
        return expletives.mask(text)
    except (ImportError, OSError, ValueError) as e:
        _error("expletivesfail", reason=getattr(e, "strerror", None) or type(e).__name__)
        return None


def _get_expletives(q: Query, _):
    """The switch and the board's own word list as its pages need them to work
    out a message's saved words at the press (card-logic.js, curseWords), so a
    sent bubble takes them in the air rather than when the board's copy comes
    back: on, and the rules (expletives.page_rules), or null rules when the
    list cannot be read, which leaves the page to wait for the board's words."""
    with _settings_lock:
        on = _settings_file()["values"].get(EXPLETIVES_SETTING) == "1"
    try:
        import expletives
        rules = expletives.page_rules()
    except (ImportError, OSError, ValueError):
        rules = None
    return 200, {"on": on, "rules": rules}


# the via values /send keeps on a message: the small card, the voice layer, and a
# message sent with words speech to text put in the reply box still in it:
# dictation from the big card or the phone, mini-dictation from the small card,
# which keeps the small card's own rules as well
SEND_VIAS = ("mini", "voice", "dictation", "mini-dictation")
# the vias of a message from the small card, whose answer is held to its room
MINI_VIAS = ("mini", "mini-dictation")
# the vias of a message sent with dictated words in it, which the pages mark
DICTATION_VIAS = ("dictation", "mini-dictation")
# the by values /send keeps on a message: an agent that sent it for the reader
SEND_BYS = ("agent",)
# where the reader's own message came from, and how it was sent, as the board
# works them out (_send_device, _send_method) and keeps beside the message for
# the daily usage counts and a later chart. The same lists usage_counts.py
# counts by. No answer carries them
SEND_DEVICES = ("phone", "mac", "mac-small", "mac-narrow", "unknown")
SEND_METHODS = ("typed", "dictation", "voice")
# the one thing a page says of its device: the phone page in the Mac's narrow window
NARROW_DEVICE = "mac-narrow"


def _send_device(q: Query, via: str) -> str:
    """The device a message of the reader's came from. The board decides, not
    the page: the voice layer's words come through the phone's door from a
    device the board cannot know (unknown); anything through the phone's door
    is the phone, whatever the page says; the small card is mac-small; the
    phone page in the Mac's narrow window says so with device=mac-narrow, which
    is believed only here, on the Mac's own door; every other page on the Mac
    is mac. Never another value than SEND_DEVICES, whatever the request
    carries."""
    if via == "voice":
        return "unknown"
    if q.gated:
        return "phone"
    if via in MINI_VIAS:
        return "mac-small"
    return "mac-narrow" if q.one("device") == NARROW_DEVICE else "mac"


def _send_method(via: str) -> str:
    """How a message of the reader's was sent: dictation (speech to text put
    words in the reply box), voice (the voice layer) or typed."""
    return "dictation" if via in DICTATION_VIAS else "voice" if via == "voice" else "typed"


def _word_count(text: str) -> int:
    """The words of a message as it is saved: split on whitespace, a line that
    holds only the board's attachment links left out. A whole number, which is
    all the daily counts ever read of the words."""
    count = 0
    for line in text.split("\n"):
        words = line.split()
        if words and all(w.startswith("/uploads/") for w in words):
            continue
        count += len(words)
    return count


def _sent_from(m: dict) -> dict:
    """device and method of a message the reader sent, as /send kept them, for
    every place the message is carried on to; nothing for an agent's message
    or one stored before the fields, and nothing for a value outside the
    lists."""
    if m.get("by") in SEND_BYS or m.get("device") not in SEND_DEVICES or m.get("method") not in SEND_METHODS:
        return {}
    return {"device": m["device"], "method": m["method"]}


def _note_active(q: Query) -> None:
    """A message the reader sent from a page marks its minute active for the
    device its door says: the phone through the phone's door, else the Mac.
    Nothing without the daily counts' sender. Called only for the reader's own
    sends, never an agent's or the voice layer's, whose door may not be the
    device the reader is at."""
    if _usage_sender is None:
        return
    try:
        _usage_sender.active("phone" if q.gated else "mac", 0)
    except Exception as e:   # a count that fails must never fail the message it follows
        _error("activefail", reason=type(e).__name__)


def _post_send(q: Query, text: str):
    bid = q.one("box")
    via = q.one("via") if q.one("via") in SEND_VIAS else ""
    # an agent's send is an agent's whatever it says: only the board's own
    # pages and the phone put the reader's own words on a card
    by = "agent" if q.agent else q.one("by") if q.one("by") in SEND_BYS else ""
    # the sending agent's own name, cut as /wait cuts agent=, and kept only
    # beside by: a name alone says nothing about who sent the message
    agent = q.one("agent").strip()[:24] if by else ""
    op = q.one("op")
    if op and not _op_id_ok(op):
        return 400, {"error": "bad operation id"}
    # the reader's page says the card was put in Docked or Deferred after this
    # message was pressed, while it waited for the last spoken words: the
    # message must not undo that move. Only the literal 1 says so
    stay = q.one("stay") == "1"
    # the words to keep: the reader's lose their curse words while the switch
    # is on (_curse_free), an agent's are kept as they came. Read before the
    # board's lock, since the switch is behind the settings' own
    kept = text if by else _curse_free(text)
    if kept is None:
        return 503, {"error": EXPLETIVES_UNREADABLE}
    with _lock:
        # the sender joins the payload only when there is one, so the reader's
        # own sends keep the fingerprint their receipts were committed under.
        # it is taken over the words as sent, so a retry matches its first
        # try whatever the switch says now
        fp = _fingerprint("send", bid, via, text, *((by, agent) if by else ())) if op else ""
        if op:
            # the receipt is read before the box is even looked at: a message
            # that landed on a card since closed still landed
            found, rec = _op_lookup(op, fp)
            if found == "mismatch":
                return 409, {"error": "operation id reused with a different payload"}
            if found == "same":
                return 200, {**rec["result"], "rev": _state.get("rev", 0), "replayed": True}
        box = _box(bid)
        if box is None or not text:
            return 400, {"error": "bad box or empty text"}
        # an agent's [[title]] that names no card but is close to one is
        # refused before anything is kept (see checked titles)
        unsure = _unsure_titles(q, _card_refs(box, text), text) if q.agent else ""
        if unsure:
            return 409, {"error": unsure}
        text = kept
        msg = {"mid": _state["next_mid"], "text": text, "ts": time.time()}
        # where it came from and how, which the board works out itself and
        # keeps only on the reader's own messages (an agent's carry neither)
        sent_from = {} if by else {"device": _send_device(q, via), "method": _send_method(via)}
        msg.update(sent_from)
        # where it was typed: via=mini means the small card in the corner,
        # via=voice that it was spoken through the voice layer, and
        # via=dictation (mini-dictation from the small card) that words speech
        # to text put in the reply box were still in it at the send. Only
        # those literals are kept, so a caller that passes nothing (the big
        # card, any older sender) stores exactly what it always did
        if via:
            msg["via"] = via
        # who sent it, separate from where: by=agent is an agent that put the
        # message on the card (every agent's send, and a page's that says
        # by=agent), with its name in agent when it gave one. the reader's own
        # messages carry neither, so every message stored before the field
        # reads as theirs
        if by:
            msg["by"] = by
            if agent:
                msg["agent"] = agent
        if op:
            msg["op"] = op
        # the cards the words name by [[title]], found now and kept with the
        # message as {title: id} (see cards named in messages); a message that
        # names none carries no field, so every message stored before it reads
        # exactly as it was
        refs = _card_refs(box, text)
        if refs:
            msg["refs"] = refs
        # kept on the message, so a claim that finds the card put away can tell
        # a message written before it was filed from one written after
        if stay:
            msg["stay"] = True
        box["pending"].append(msg)
        # a message takes the card back to Doing from Docked and Deferred, unless
        # the page says the reader put it there after pressing send (stay)
        if not stay:
            box["docked"] = False
            box["parked"] = False
        # a message takes the card back to Doing, so a move held while the card
        # was green (_green_move), the agent's, the person's or the section the
        # claim remembered, is let go: the card stays in Doing with the message
        # waiting. Not for a message sent with stay, which the person pressed
        # before putting the card away: the held move is the later word
        if not stay:
            box.pop("move_after", None)
        _stamp_rest(box, msg["ts"])
        # fresh feedback lowers the ready-to-test marker: the reader has answered,
        # so any earlier "ready to try" no longer stands. This sits past the op
        # receipt above, so a deduplicated retry of an already-accepted send
        # returns without reaching here and cannot clear a later fresh marker.
        box["testing"] = False
        box["ball"] = "me"  # the message is sent: the ball is in the agent's court
        # the message queues the card; a live flag keeps its green,
        # and a deferred turn dies here, since the reader has read and
        # answered: it must not resurface when the flag goes down
        box["state"] = "working" if _flag_live(box) else "queued"
        box["ts"] = time.time()
        _state["next_mid"] += 1
        # untitled user-created meta box: its first message names it
        if box["bucket"] == "meta" and box["id"] != "0" and box["title"] == "…":
            first = text.splitlines()[0].strip()
            box["title"] = (first[:48] + "…") if len(first) > 48 else first
            _connect_waiting(box, msg["ts"])
        if bid not in _state["inbox"] and _state["busy"][box.get("owner", "facilitator")] != bid:
            _state["inbox"].append(bid)
        result = {"ok": True, "mid": msg["mid"], "box": bid}
        if op:
            _op_commit(op, fp, "send", bid, result)
        # the row is queued and written by the save once the new file is
        # installed, so a save that failed and rolled the message back leaves
        # no row for a message the board never durably had
        _log("user", bid, text, log_fields={"op": op} if INCIDENT_OP.fullmatch(op) else None,
             **({"op": op} if op else {}), **({"refs": refs} if refs else {}), **_sender(msg),
             **({"via": via} if _dictated(msg) else {}),
             **({**sent_from, "words": _word_count(text)} if sent_from else {}))
        _link_refs(box, refs, agent, msg["ts"], _card_ref_kinds(text))
        _save()
        # a send is one more change: the reader may be sending a word at a
        # time, so the card goes out TYPING_HOLD after the last key or send.
        # a spoken message marks the card as the voice layer's, past the save
        # so a send that failed marks nothing, and that card is never held
        if via == "voice":
            _voice_cards.add(bid)
        _typing_change(bid, time.monotonic())
        _notify()
        if sent_from and via != "voice":
            _note_active(q)
        return 200, {**result, "rev": _state["rev"]}


# ---- scheduled messages ----------------------------------------------------------
# An agent sets a schedule on a card (POST /schedule) and, when the time comes,
# it goes off: the board hands it to the card's agent and puts nothing on the
# card. The board keeps the time, so nothing runs on the Mac outside the board:
# no cron, no login item.
#
# Going off adds a post to the card's reminder queue, box["reminder_pending"],
# each {mid, id, text, line, ts, reminder}: a message id from the board's own
# counter, the reminder's id, its words as set, the line the board writes about
# it (_reminder_head, _followup_head), when it went off, and its details
# (_reminder_meta, _followup_meta). A post in the queue puts the card in its
# lane's queue as a message does. The claim /wait makes hands the whole queue
# over as reminder_messages, beside the card's messages and never among them,
# and notes what it handed over in reminder_held; the reply that answers the
# claim takes those posts off the queue, as it takes the messages, and the
# claim's other ways of ending leave them waiting for the next claim. /fresh
# never hands one over. /dismiss drops the queue with the card's messages. The
# card's messages, replies, answered batches, /thread and the pages' readings
# never see a post: the transcript keeps each as a row of its own kind,
# reminder, which none of them reads. The card keeps its section and its colour
# while a post waits; the claim that hands it over turns the card green as any
# claim does, and so brings it to Doing from Done, Docked or Deferred (_lit).
# The agent's reply to that claim brings it to Doing again if it left Doing
# meanwhile (_to_doing), and then makes any move the agent asked for under the
# claim (_move_after). A board from before kept a reminder's post among the
# card's messages, from the agent "reminder"; _migrate moves one still waiting
# into the queue.
#
# A schedule is kept on its card, box["schedules"], in state.json with the
# rest of the card, so it is written the way every card change is (atomic, in
# one save) and a restart reads it back. Going off queues the post and moves the
# schedule on in that same save: a crash lands before both or after both, so a
# reminder never goes off twice for one time and is never lost for want of the
# note that it went off. A card in the Bin takes its schedules and its queue
# with it and the board does not look at them there; a restore has them due
# again if their time went by. A card deleted for good takes them along.
#
# Each record: id, kind ("once" or "every", or "after" for a follow-up, see
# follow-ups), text, by (the agent that set it),
# made, next (the next time it is due, seconds since 1970), zone (the IANA time
# zone its times were last worked out in; a record from before zones has none,
# which is this machine's own clock), fixed (a once time given with its own
# offset, a moment that stays put), and for a repeat its rule, anchor (the first
# time, which the later ones keep step with), and start and said (what was
# asked, so the same request made twice is the one schedule already kept). A
# repeat may end: until (the last moment a time may fall on) or count (how many
# due times in all), with runs counting the due times gone by, posted, skipped
# or passed over. paused, with pausedAt, holds it. After a run: last (when it
# posted), lastDue (the time it was for), lastMid (the post it queued),
# missed (how many times came and went without a post on time: one that posted
# late counts, and so does each time a long gap passed over), skipped (times
# not posted because its last message still waited), and skipping and missing
# (the same two since its last post, which its next post tells). snooze holds
# a snooze still to post (_sched_snooze); snoozeOnly marks a schedule kept again
# for a snooze alone after its last post ("once" or "repeat"), let go when the
# snooze posts.
#
# Firing: a thread of the board's (_schedule_clock) looks every
# SCHEDULE_CHECK_EVERY seconds, once as the board starts too, and posts every
# schedule that is due. A time that went by while the board was down or the
# Mac slept posts once, when the board next looks; the repeat then goes on from
# the rule's next time after now, so nothing is ever posted in a burst. A once
# schedule is let go after it posts, and so is a repeat after its last time. A
# repeat whose last post is still unanswered (still in the card's reminder
# queue, which the reply that answers the claim holding it empties) does not
# post again: that time is skipped and counted, and the next post says how
# many were.
#
# Repeats ("every"): the board's words, "N minutes", "N hours" (at least
# SCHEDULE_SHORTEST apart), "N days" and "N days at 9:00 AM", "day at 9:00 AM",
# "weekdays at 9:00 AM", "weekends at ...", and one or more weekdays, "monday,
# thursday at 2:30 PM"; or a calendar rule, RFC 5545's RRULE as calendar files
# carry it (FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=9;BYMINUTE=0), checked part by part
# here and worked out by python-dateutil's rrule on the wall clock of the
# reminder's zone. The zone is the person's: the one their Mac or phone page
# last reported (POST /timezone, kept in the profile), else this machine's.
# When it changes, every reminder moves to it keeping its local time
# (_schedules_follow): a reminder for 9:00 AM set in Los Angeles posts at 9:00
# AM New York time once the person is there. Minutes and hours in words run in
# steps from the first time, which stay moments, as does a once time given with
# its own offset. A calendar rule is checked, and walked, without dateutil
# counting from far back: see _rrule_first and _rrule_start_near. Days, weekdays and
# calendar rules keep their clock time through clock changes: a time a change
# skips lands where the clock put it, and one it repeats posts once.
try:
    from dateutil import rrule as _rrule_lib
except ImportError:
    # a .venv not yet synced to requirements.txt (a restart before an update):
    # a calendar rule is refused in words and everything else runs
    _rrule_lib = None

SCHEDULE_CHECK_EVERY = 30.0     # seconds between the board's looks at its schedules
SCHEDULE_LATE = 120.0           # a post this long after its time counts as a miss
SCHEDULE_SHORTEST = 300         # seconds: the shortest step of a repeat
SCHEDULE_LONGEST = 366 * 86400  # seconds: the longest step in words, and the furthest ahead "at" may lie
SCHEDULE_TEXT_MAX = 10000       # characters in a scheduled message
SCHEDULE_PER_CARD = 20
SCHEDULE_PER_BOARD = 200
SCHEDULE_SENDER = "reminder"    # the agent name a post carried when it was put among a card's messages
HISTORY_BOARD = "board"         # who acted, in the reminder history, for what the board's own clock did
SCHEDULE_FIELDS = ("text", "at", "every", "until", "count")
SCHEDULE_COUNT_MAX = 10000      # due times in all, for a repeat that ends after a number of them
SCHEDULE_SHOWN = 5              # upcoming times an answer gives unless asked for another number
SCHEDULE_SHOWN_MAX = 500        # upcoming times one answer gives a schedule; the next page asks from past the last
SCHEDULE_RULE_YEARS = 10        # a calendar rule must come due within this many years of its start
SCHEDULE_RULE_LOOK = 1000       # due times a calendar rule is checked over for the shortest step
SCHEDULE_RULE_REACH = 100       # years one walk along a calendar rule goes before it stops
SCHEDULE_FURTHEST = 1000 * 366 * 86400   # seconds: the furthest ahead a listing's window or an end may lie
RRULE_CYCLE = 400               # years in which the calendar repeats, weekdays and leap days alike
RRULE_CHECK_FROM = 9887         # a rule is checked on a copy of itself moved to start at or before this year
SCHEDULE_BODY = ('the body is JSON: {"text": "...", "at": "2026-11-05T09:00"} to post once, '
                 'or {"text": "...", "every": "3 days"} to repeat, with "until" or "count" to end it')
RRULE_EXAMPLE = "FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=9;BYMINUTE=0"
SCHEDULE_EVERY_WORDS = ('every is a step like "15 minutes", "2 hours" or "3 days", a day like '
                        '"day at 9:00 AM", days like "weekdays at 9:00 AM" or "monday, thursday at 2:30 PM", '
                        f'or a calendar rule (RFC 5545 RRULE) like "{RRULE_EXAMPLE}"')
SNOOZE_BODY = 'the body is JSON: {"for": "2 hours"} or {"until": "2026-11-05T15:00"}'
SNOOZE_FOR_WORDS = 'for is a length like "30 minutes", "2 hours" or "1 day"'
SCHEDULE_NO_RULES = ("this board cannot read calendar rules until its Python libraries are brought up to "
                     "requirements.txt (facilitator update does it): meanwhile write every in words, like "
                     '"weekdays at 9:00 AM"')
SCHEDULE_DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
SCHEDULE_DAY_WORDS = {w: i for i, d in enumerate(SCHEDULE_DAYS) for w in (d, d[:3], d + "s", d[:3] + "s")}
SCHEDULE_DAY_WORDS.update({"tues": 1, "weds": 2, "thur": 3, "thurs": 3})
SCHEDULE_UNIT_WORDS = {"minute": "minutes", "minutes": "minutes", "min": "minutes", "mins": "minutes",
                       "hour": "hours", "hours": "hours", "hr": "hours", "hrs": "hours",
                       "day": "days", "days": "days"}
SCHEDULE_UNIT_SECONDS = {"minutes": 60, "hours": 3600}
SCHEDULE_AT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}")
SCHEDULE_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
SCHEDULE_CLOCK = re.compile(r"(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?")
MONTH_NAMES = ("January", "February", "March", "April", "May", "June", "July", "August", "September",
               "October", "November", "December")
# a calendar rule's parts as RFC 5545 names them, the frequencies (each with
# its unit in words; SECONDLY is refused, being under the shortest step), the
# days, and the parts that take numbers: (lowest, highest, may count from the end)
RRULE_PARTS = ("FREQ", "INTERVAL", "COUNT", "UNTIL", "BYSECOND", "BYMINUTE", "BYHOUR", "BYDAY",
               "BYMONTHDAY", "BYYEARDAY", "BYWEEKNO", "BYMONTH", "BYSETPOS", "WKST")
RRULE_FREQS = {"SECONDLY": "second", "MINUTELY": "minute", "HOURLY": "hour", "DAILY": "day", "WEEKLY": "week",
               "MONTHLY": "month", "YEARLY": "year"}
RRULE_DAYS = {"MO": "Monday", "TU": "Tuesday", "WE": "Wednesday", "TH": "Thursday", "FR": "Friday",
              "SA": "Saturday", "SU": "Sunday"}
RRULE_NUMBERS = {"BYSECOND": (0, 59, False), "BYMINUTE": (0, 59, False), "BYHOUR": (0, 23, False),
                 "BYMONTHDAY": (1, 31, True), "BYYEARDAY": (1, 366, True), "BYWEEKNO": (1, 53, True),
                 "BYMONTH": (1, 12, False), "BYSETPOS": (1, 366, True)}
RRULE_DAY = re.compile(r"([+-]?)([0-9]{1,2})?(MO|TU|WE|TH|FR|SA|SU)")
RRULE_NUMBER = re.compile(r"([+-]?)([0-9]{1,3})")
RRULE_WHOLE = re.compile(r"[0-9]{1,5}")
RRULE_UNTIL = re.compile(r"([0-9]{4})([0-9]{2})([0-9]{2})(?:T([0-9]{2})([0-9]{2})([0-9]{2})(Z?))?")
RRULE_ORDINALS = {1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth"}


def _sched_now() -> float:
    """The clock schedules run on: one function, so a test can move it."""
    return time.time()


# -- zones: the person's, kept in the profile, and this machine's

_sched_zones: dict = {}


def _sched_zone(name):
    """The ZoneInfo for an IANA name, or None (this machine's own clock) for no
    name or one the time zone list does not have."""
    if not isinstance(name, str) or not name or len(name) > TIME_ZONE_MAX or not TIME_ZONE.fullmatch(name):
        return None
    if name not in _sched_zones:
        try:
            _sched_zones[name] = zoneinfo.ZoneInfo(name)
        except (zoneinfo.ZoneInfoNotFoundError, ValueError, OSError):
            _sched_zones[name] = None
    return _sched_zones[name]


def _machine_zone() -> str | None:
    """This machine's own zone by name: TZ when it names one, else the zone
    /etc/localtime points into; None when neither names one."""
    name = os.environ.get("TZ", "").lstrip(":")
    if not name:
        try:
            name = os.readlink("/etc/localtime").partition("zoneinfo/")[2]
        except OSError:
            name = ""
    return name if _sched_zone(name) is not None else None


def _person_zone() -> str | None:
    """The zone a schedule set now is worked out in: the one the person's Mac
    or phone page last reported (the profile's time_zone), else this
    machine's. Read from the profile each time, which is one small file."""
    with _profile_lock:
        name = _profile_read()["time_zone"]
    return name if _sched_zone(name) is not None else _machine_zone()


def _sched_tz(s: dict):
    """A schedule's own zone, None for this machine's clock."""
    return _sched_zone(s.get("zone"))


def _sched_rebase(s: dict, zone) -> bool:
    """A schedule moved to the person's zone now, keeping its local times: one
    due at 9:00 AM in the zone it was worked out in is due at 9:00 AM in this
    one, and so are its first time, its start and its end. A step of minutes or
    hours, and a once time given with its own offset (fixed), are moments and
    stay where they are. True when it moved."""
    was = s.get("zone") or _machine_zone()
    if was == zone:
        return False
    old, new = _sched_zone(was), _sched_zone(zone)

    def local(name):
        if _a_time(s.get(name)):
            s[name] = _sched_from_wall(_sched_wall(s[name], old), new)

    rule = s.get("rule") if s["kind"] == "every" else None
    if rule is None:
        if not s.get("fixed"):
            local("next")
            local("start")
    elif rule["unit"] in SCHEDULE_UNIT_SECONDS:
        local("until")
    else:
        if rule["unit"] == "rrule":
            # its next time is the wall clock time it walks from
            s["next"] = _sched_from_wall(datetime.datetime.fromisoformat(rule["from"]), new)
        else:
            local("next")
        for name in ("anchor", "start", "until"):
            local(name)
    z = _sched_snooze(s)
    if z is not None:
        z["from"] = _sched_from_wall(_sched_wall(z["from"], old), new)
        if not z.get("fixed"):
            z["at"] = _sched_from_wall(_sched_wall(z["at"], old), new)
    if zone:
        s["zone"] = zone
    else:
        s.pop("zone", None)
    return True


def _schedules_follow(zone) -> bool:
    """Every schedule on the board moved to the person's zone (_sched_rebase),
    saved when any moved. Run by the board's
    look, by POST /timezone and by each schedule route before it works one
    out, so a change of zone from anywhere is followed. Callers hold _lock."""
    moved = 0
    for card in _state["boxes"]:
        for s in _card_schedules(card):
            moved += _sched_rebase(s, zone)
    if moved:
        _save()
        _info("schedule", outcome="rezoned", count=moved)
    return bool(moved)


def _sched_wall(ts: float, tz) -> datetime.datetime:
    """A moment as the wall clock of tz shows it, with no zone attached."""
    return datetime.datetime.fromtimestamp(ts, tz).replace(tzinfo=None)


def _sched_from_wall(wall: datetime.datetime, tz) -> float:
    """A wall clock time in tz as seconds since 1970. A time a clock change
    skipped lands where the clock put it (the offset from before the change)."""
    return (wall.replace(tzinfo=tz) if tz is not None else wall).timestamp()


# -- the board's words for a repeat

def _sched_show(hm) -> str:
    """A time of day as the board writes it: 9:00 AM."""
    return f"{hm[0] % 12 or 12}:{hm[1]:02d} {'AM' if hm[0] < 12 else 'PM'}"


def _sched_hhmm(text: str) -> list:
    """A time of day, [hour, minute] on a 24 hour clock: 9:30 AM, 2pm, 21:15,
    noon or midnight. A bare hour with no minutes and no AM or PM is refused,
    since 3 could be either."""
    word = text.strip().lower()
    if word in ("noon", "midnight"):
        return [12 if word == "noon" else 0, 0]
    found = SCHEDULE_CLOCK.fullmatch(word)
    wrong = ValueError(f'"{text.strip()}" is not a time of day: write it like 9:00 AM or 21:30')
    if not found or (not found[2] and not found[3]):
        raise wrong
    hour, minute, mark = int(found[1]), int(found[2] or 0), found[3]
    if minute > 59:
        raise wrong
    if mark:
        if not 1 <= hour <= 12:
            raise wrong
        hour = hour % 12 + (12 if mark[0] == "p" else 0)
    elif hour > 23:
        raise wrong
    return [hour, minute]


def _sched_rule(said) -> dict:
    """The parsed words of an "every". unit minutes or hours with n; days with n
    and time ([hour, minute], or None while the first time is still to be
    chosen); week with on (the weekdays, Monday 0) and time. A ValueError says
    what is wrong in words the agent can fix."""
    if not isinstance(said, str) or not said.strip():
        raise ValueError(SCHEDULE_EVERY_WORDS)
    text = " ".join(said.lower().replace(",", " ").split())
    if text.startswith("every "):
        text = text[6:]
    head, _, tail = text.partition(" at ")
    clock = _sched_hhmm(tail) if tail else None
    words = [w for w in head.split() if w != "and"]
    joined = " ".join(words)
    step = re.fullmatch(r"(\d+)\s*([a-z]+)", joined)
    if step and step[2] in SCHEDULE_UNIT_WORDS:
        n, unit = int(step[1]), SCHEDULE_UNIT_WORDS[step[2]]
    elif joined in ("minute", "hour", "day", "daily", "hourly"):
        n, unit = 1, {"minute": "minutes", "hour": "hours", "day": "days", "daily": "days", "hourly": "hours"}[joined]
    elif joined in ("weekday", "weekdays", "weekend", "weekends"):
        if clock is None:
            raise ValueError(f'{joined} needs a time of day, like "{joined} at 9:00 AM"')
        return {"unit": "week", "on": [0, 1, 2, 3, 4] if joined.startswith("weekday") else [5, 6], "time": clock}
    elif words and all(w in SCHEDULE_DAY_WORDS for w in words):
        if clock is None:
            raise ValueError(f'a day of the week needs a time of day, like "{words[0]} at 9:00 AM"')
        return {"unit": "week", "on": sorted({SCHEDULE_DAY_WORDS[w] for w in words}), "time": clock}
    else:
        raise ValueError(SCHEDULE_EVERY_WORDS)
    if n < 1:
        raise ValueError("every needs a step of at least 1")
    if unit in SCHEDULE_UNIT_SECONDS:
        if clock is not None:
            raise ValueError("a time of day goes with days and weekdays, not minutes or hours")
        if n * SCHEDULE_UNIT_SECONDS[unit] < SCHEDULE_SHORTEST:
            raise ValueError(f"a repeat is at least {SCHEDULE_SHORTEST // 60} minutes apart")
        if n * SCHEDULE_UNIT_SECONDS[unit] > SCHEDULE_LONGEST:
            raise ValueError("a repeat is at most a year apart")
    elif n * 86400 > SCHEDULE_LONGEST:
        raise ValueError("a repeat is at most a year apart")
    return {"unit": unit, "n": n, **({"time": clock} if unit == "days" else {})}


def _sched_rule_ok(rule) -> bool:
    """Whether a stored rule is one _sched_rule or _rrule_first makes,
    resolved: so a record damaged on disk is left alone rather than raising in
    the board's clock. A calendar rule needs dateutil."""
    if not isinstance(rule, dict):
        return False
    if rule.get("unit") == "rrule":
        if _rrule_lib is None or not isinstance(rule.get("rrule"), str) or not isinstance(rule.get("from"), str):
            return False
        try:
            datetime.datetime.fromisoformat(rule["from"])
        except ValueError:
            return False
        return True
    hm = rule.get("time")
    timed = isinstance(hm, list) and len(hm) == 2 and all(type(v) is int for v in hm) \
        and 0 <= hm[0] < 24 and 0 <= hm[1] < 60
    n = rule.get("n")
    if rule.get("unit") in SCHEDULE_UNIT_SECONDS:
        return type(n) is int and n * SCHEDULE_UNIT_SECONDS[rule["unit"]] > 0
    if rule.get("unit") == "days":
        return type(n) is int and n >= 1 and timed
    on = rule.get("on")
    return (rule.get("unit") == "week" and timed and isinstance(on, list) and bool(on)
            and all(type(v) is int and 0 <= v < 7 for v in on))


def _sched_words(rule: dict) -> str:
    """A rule in the board's own words, which _sched_rule reads back as the
    same rule: 3 days at 9:00 AM, weekdays at 9:00 AM, 15 minutes."""
    unit = rule["unit"]
    if unit in SCHEDULE_UNIT_SECONDS:
        return f"{rule['n']} {unit if rule['n'] != 1 else unit[:-1]}"
    clock = f" at {_sched_show(rule['time'])}" if rule.get("time") else ""
    if unit == "days":
        return f"{rule['n']} {'days' if rule['n'] != 1 else 'day'}{clock}"
    on = rule["on"]
    base = ("weekdays" if on == [0, 1, 2, 3, 4] else "weekends" if on == [5, 6]
            else ", ".join(SCHEDULE_DAYS[d] for d in on))
    return base + clock


def _sched_said_back(s: dict) -> str:
    """A repeat's every as an agent can send it back: the board's words, or
    the calendar rule (its end kept apart, as until or count)."""
    return s["rule"]["rrule"] if s["rule"]["unit"] == "rrule" else _sched_words(s["rule"])


def _sched_and(items: list) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def _sched_nth(n: int) -> str:
    """1st, 2nd, 3rd, 11th, 22nd."""
    tail = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{tail}"


def _rrule_ordinal(n: int) -> str:
    """first, second, last, second to last: a BYDAY number in words."""
    if n > 0:
        return RRULE_ORDINALS.get(n, _sched_nth(n))
    return "last" if n == -1 else f"{_rrule_ordinal(-n)} to last"


def _sched_rule_words(rule: dict) -> str:
    """A repeat in plain words, for the agent and the person reading the card:
    every 15 minutes, on weekdays at 9:00 AM, every month on the last Friday at
    9:00 AM."""
    unit = rule["unit"]
    if unit == "rrule":
        return _rrule_words(rule["rrule"], datetime.datetime.fromisoformat(rule["from"]))
    if unit in SCHEDULE_UNIT_SECONDS:
        return f"every {unit[:-1]}" if rule["n"] == 1 else f"every {rule['n']} {unit}"
    clock = f" at {_sched_show(rule['time'])}" if rule.get("time") else ""
    if unit == "days":
        return ("every day" if rule["n"] == 1 else f"every {rule['n']} days") + clock
    on = rule["on"]
    days = ("on weekdays" if on == [0, 1, 2, 3, 4] else "on weekends" if on == [5, 6]
            else "every " + _sched_and([SCHEDULE_DAYS[d].capitalize() for d in on]))
    return days + clock


def _rrule_words(text: str, first: datetime.datetime) -> str:
    """A calendar rule in plain words, with what it takes from its first time
    (the day, the time of day) said too. A rule past what these words cover
    is named as the rule itself."""
    parts = dict(p.split("=", 1) for p in text.split(";"))
    plain = f"by the calendar rule {text}"
    if set(parts) - {"FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "BYMONTH", "BYHOUR", "BYMINUTE", "BYSECOND", "WKST"} \
            or parts.get("BYSECOND", "0") != "0":
        return plain
    freq, n = parts["FREQ"], int(parts.get("INTERVAL", "1"))
    out = f"every {RRULE_FREQS[freq]}" if n == 1 else f"every {n} {RRULE_FREQS[freq]}s"
    if "BYMONTH" in parts:
        out += " in " + _sched_and([MONTH_NAMES[int(m) - 1] for m in parts["BYMONTH"].split(",")])
    if "BYMONTHDAY" in parts:
        days = [int(d) for d in parts["BYMONTHDAY"].split(",")]
        out += " on the " + _sched_and([_sched_nth(d) if d > 0 else f"{_rrule_ordinal(d)} day" for d in days])
    if "BYDAY" in parts:
        found = [RRULE_DAY.fullmatch(d) for d in parts["BYDAY"].split(",")]
        if all(not f[2] for f in found):
            names = sorted({f[3] for f in found}, key=list(RRULE_DAYS).index)
            out += (" on weekdays" if names == ["MO", "TU", "WE", "TH", "FR"]
                    else " on weekends" if names == ["SA", "SU"]
                    else " on " + _sched_and([RRULE_DAYS[d] for d in names]))
        else:
            out += " on " + _sched_and([(f"the {_rrule_ordinal(int(f[1] + f[2]))} " if f[2] else "every ")
                                        + RRULE_DAYS[f[3]] for f in found])
    taken = set(parts)
    if freq == "WEEKLY" and "BYDAY" not in taken:
        out += f" on {RRULE_DAYS[list(RRULE_DAYS)[first.weekday()]]}"
    elif freq == "MONTHLY" and not taken & {"BYDAY", "BYMONTHDAY"}:
        out += f" on the {_sched_nth(first.day)}"
    elif freq == "YEARLY" and not taken & {"BYDAY", "BYMONTHDAY"}:
        out += (f" on the {_sched_nth(first.day)}" if "BYMONTH" in taken
                else f" on {MONTH_NAMES[first.month - 1]} {first.day}")
    hours = [int(h) for h in parts["BYHOUR"].split(",")] if "BYHOUR" in parts else None
    minutes = [int(m) for m in parts["BYMINUTE"].split(",")] if "BYMINUTE" in parts else None
    if freq in ("MINUTELY", "HOURLY"):
        if hours is None and minutes is None:
            return out
        if freq == "HOURLY" and hours is None and len(minutes) == 1:
            return out + (" on the hour" if minutes[0] == 0 else f" at {minutes[0]} minutes past the hour")
        return plain
    times = sorted({(h, m) for h in hours or [first.hour] for m in minutes or [first.minute]})
    if len(times) > 6:
        return plain
    return out + " at " + _sched_and([_sched_show(t) for t in times])


# -- calendar rules: read, checked, and walked

def _sched_is_rule(said) -> bool:
    """Whether an "every" is a calendar rule rather than the board's words,
    which never hold an equals sign."""
    return isinstance(said, str) and ("=" in said or said.strip().upper().startswith("RRULE:"))


def _rrule_part_check(name: str, value: str) -> None:
    """One part of a calendar rule against RFC 5545's grammar, so dateutil is
    only ever handed a rule it reads as written."""
    given = f"{name}={value}"
    if name == "FREQ":
        if value not in RRULE_FREQS:
            raise ValueError(f"{given}: FREQ is one of " + ", ".join(RRULE_FREQS))
    elif name in ("INTERVAL", "COUNT"):
        if not RRULE_WHOLE.fullmatch(value) or not 1 <= int(value) <= SCHEDULE_COUNT_MAX:
            raise ValueError(f"{given}: {name} is a whole number from 1 to {SCHEDULE_COUNT_MAX}")
    elif name == "UNTIL":
        if not RRULE_UNTIL.fullmatch(value):
            raise ValueError(f"{given}: UNTIL is a date like 20261201 or a time like 20261201T170000, "
                             "with Z after it for UTC")
    elif name in ("BYDAY", "WKST"):
        items = value.split(",")
        for item in items:
            found = RRULE_DAY.fullmatch(item)
            ordinal = found and found[2]
            if not found or (found[1] and not ordinal) or (ordinal and not 1 <= int(ordinal) <= 53) \
                    or (name == "WKST" and (ordinal or len(items) > 1)):
                raise ValueError(f"{given}: " + ("WKST is one day, like MO" if name == "WKST" else
                                 "BYDAY takes days, MO TU WE TH FR SA SU, separated by commas, each with a "
                                 "number before it if it picks one in the month or year: -1FR is the last Friday"))
    else:
        low, high, ends = RRULE_NUMBERS[name]
        for item in value.split(","):
            found = RRULE_NUMBER.fullmatch(item)
            if not found or (found[1] and not ends) or not low <= int(found[2]) <= high:
                raise ValueError(f"{given}: {name} takes whole numbers from {low} to {high}"
                                 + (", or the same with a minus to count from the end" if ends else "")
                                 + ", separated by commas")


def _rrule_parts(said: str) -> dict:
    """A calendar rule's parts, {NAME: VALUE} in capitals, each checked. An
    RRULE: before it is taken off. A ValueError says what to fix."""
    text = said.strip()
    if text.upper().startswith("RRULE:"):
        text = text[6:]
    parts: dict = {}
    for piece in (p.strip() for p in text.split(";")):
        if not piece:
            continue
        name, eq, value = piece.partition("=")
        name, value = name.strip().upper(), value.strip().upper()
        if not eq or not name or not value:
            raise ValueError(f'"{piece}" is not NAME=VALUE: write a calendar rule like {RRULE_EXAMPLE}')
        if name not in RRULE_PARTS:
            raise ValueError(f"{name} is not a part of a calendar rule this board takes: it takes "
                             + ", ".join(RRULE_PARTS))
        if name in parts:
            raise ValueError(f"{name} is given twice")
        _rrule_part_check(name, value)
        parts[name] = value
    if "FREQ" not in parts:
        raise ValueError(f"a calendar rule needs FREQ, like {RRULE_EXAMPLE}")
    if parts["FREQ"] == "SECONDLY":
        raise ValueError(f"a repeat is at least {SCHEDULE_SHORTEST // 60} minutes apart, so FREQ=SECONDLY is refused")
    if "COUNT" in parts and "UNTIL" in parts:
        raise ValueError("give COUNT or UNTIL, not both")
    return parts


def _rrule_text(parts: dict) -> str:
    """The rule as the board keeps it: FREQ first, the rest as given, and its
    end (COUNT, UNTIL) kept apart, as the schedule's count and until."""
    names = ["FREQ"] + [n for n in parts if n not in ("FREQ", "COUNT", "UNTIL")]
    return ";".join(f"{n}={parts[n]}" for n in names)


def _rrule_until(value: str, tz) -> float:
    """An UNTIL as seconds since 1970: a date is the end of that day, a time is
    on the reminder's wall clock, and one with Z is UTC."""
    y, mo, d, h, mi, sec, utc = RRULE_UNTIL.fullmatch(value).groups()
    try:
        wall = (datetime.datetime(int(y), int(mo), int(d), 23, 59, 59) if h is None
                else datetime.datetime(int(y), int(mo), int(d), int(h), int(mi), int(sec)))
    except ValueError:
        raise ValueError(f"UNTIL={value} is not a real date and time") from None
    return wall.replace(tzinfo=datetime.timezone.utc).timestamp() if utc else _sched_from_wall(wall, tz)


_rrule_made: dict = {}


def _rrule_explicit(text: str, first: datetime.datetime) -> str:
    """The rule with the parts it takes from its first time written out, as
    dateutil takes them (the time of day, and the day of a weekly, monthly or
    yearly rule that names none), so the rule means the same walked from any
    start in step with it."""
    parts = dict(p.split("=", 1) for p in text.split(";"))
    freq = parts["FREQ"]
    rank = list(RRULE_FREQS).index
    for name, unit, value in (("BYSECOND", "SECONDLY", first.second), ("BYMINUTE", "MINUTELY", first.minute),
                              ("BYHOUR", "HOURLY", first.hour)):
        if rank(freq) > rank(unit):
            parts.setdefault(name, str(value))
    if not parts.keys() & {"BYWEEKNO", "BYYEARDAY", "BYMONTHDAY", "BYDAY"}:
        if freq == "YEARLY":
            parts.setdefault("BYMONTH", str(first.month))
            parts["BYMONTHDAY"] = str(first.day)
        elif freq == "MONTHLY":
            parts["BYMONTHDAY"] = str(first.day)
        elif freq == "WEEKLY":
            parts["BYDAY"] = list(RRULE_DAYS)[first.weekday()]
    return ";".join(f"{name}={value}" for name, value in parts.items())


def _rrule_start_near(text: str, first: datetime.datetime, low: datetime.datetime) -> datetime.datetime:
    """Where a walk to low may start instead of at first: a whole number of the
    rule's steps (INTERVAL times its frequency) after first, at or before low,
    so the times from there are the rule's own. dateutil walks from its start,
    so this keeps a walk to a time far ahead as short as one to a time near."""
    if low <= first:
        return first
    parts = dict(p.split("=", 1) for p in text.split(";"))
    freq, n = parts["FREQ"], int(parts.get("INTERVAL", "1"))
    step = {"MINUTELY": datetime.timedelta(minutes=n), "HOURLY": datetime.timedelta(hours=n),
            "DAILY": datetime.timedelta(days=n), "WEEKLY": datetime.timedelta(weeks=n)}.get(freq)
    if step is not None:
        return first + ((low - first) // step) * step
    # a month or a year: the start of the one a whole number of steps on
    if freq == "MONTHLY":
        months = ((low.year - first.year) * 12 + low.month - first.month) // n * n
        if months <= 0:
            return first
        year, month = divmod(first.month - 1 + months, 12)
        return datetime.datetime(first.year + year, month + 1, 1)
    years = (low.year - first.year) // n * n
    return first if years <= 0 else datetime.datetime(first.year + years, 1, 1)


def _rrule_of(text: str, first: datetime.datetime):
    """dateutil's rule for a kept rule, its parts from its first time written
    out (_rrule_explicit), made once; a walk sets its own start on it."""
    key = _rrule_explicit(text, first)
    made = _rrule_made.get(key)
    if made is None:
        if len(_rrule_made) >= 512:
            _rrule_made.clear()
        made = _rrule_made[key] = _rrule_lib.rrulestr("RRULE:" + key, dtstart=first, cache=False)
    return made


def _rrule_first(text: str, now: float, start, tz) -> tuple[dict, float]:
    """A calendar rule worked out from its start (the "at" asked, else now):
    the rule as kept, with from (the wall clock time of its first due time,
    which the rule takes the parts it does not give from), and that first time.
    Refused: a rule dateutil cannot read, one that does not come due within
    SCHEDULE_RULE_YEARS, one that does not come due again within
    SCHEDULE_RULE_REACH years, and one with two times closer than
    SCHEDULE_SHORTEST among its first SCHEDULE_RULE_LOOK.

    The search runs on a copy of the rule moved forward whole 400 year cycles
    of the calendar (which keep each date on its weekday and each leap day a
    leap day), to start in the century before the year 9999 where dateutil
    stops: a rule that can never come due (February 30) is searched for a few
    hundred years at most, a fraction of a second, where from today dateutil
    searched to the year 9999 for seconds on end."""
    if _rrule_lib is None:
        raise ValueError(SCHEDULE_NO_RULES)
    base = _sched_wall(start if start is not None else now, tz).replace(second=0, microsecond=0)
    years = RRULE_CYCLE * max(0, (RRULE_CHECK_FROM - base.year) // RRULE_CYCLE)
    moved = base.replace(year=base.year + years)
    back = lambda wall: wall.replace(year=wall.year - years)   # noqa: E731
    try:
        made = _rrule_lib.rrulestr("RRULE:" + text, dtstart=moved, cache=False)
        seen = list(itertools.islice(made.replace(until=moved + datetime.timedelta(days=366 * SCHEDULE_RULE_YEARS)),
                                     SCHEDULE_RULE_LOOK))
        first = next((w for w in seen if _sched_from_wall(back(w), tz) > now), None)
        again = None
        if first is not None:
            again = next((w for w in seen if w > first), None) or next(made.replace(
                until=first + datetime.timedelta(days=366 * SCHEDULE_RULE_REACH)).xafter(first), None)
    except (ValueError, TypeError, OverflowError) as refused:
        raise ValueError(f"every is not a calendar rule this board can read ({refused}): "
                         f"write one like {RRULE_EXAMPLE}") from None
    for a, b in zip(seen, seen[1:]):
        if (b - a).total_seconds() < SCHEDULE_SHORTEST:
            raise ValueError(f"a repeat is at least {SCHEDULE_SHORTEST // 60} minutes apart, and this rule comes "
                             f"due at {a:%H:%M} and {b:%H:%M} on {back(a):%Y-%m-%d}")
    if first is None:
        raise ValueError(f"this rule does not come due in the {SCHEDULE_RULE_YEARS} years from {base:%Y-%m-%d}: "
                         "check that its parts can all be true on one day, as BYMONTH=2;BYMONTHDAY=30 never is")
    if again is None:
        raise ValueError(f"this rule comes due on {back(first):%Y-%m-%d} and then not again within "
                         f"{SCHEDULE_RULE_REACH} years: give a rule that repeats sooner, or use at for one time")
    first = back(first)
    return {"unit": "rrule", "rrule": text, "from": first.isoformat()}, _sched_from_wall(first, tz)


def _rrule_times(rule: dict, t: float, tz):
    """A calendar rule's due times after t, in order, each with its wall clock
    time: the rule walked on the zone's wall clock, from a start in step with
    its from near t (_rrule_start_near). A time a clock change skipped lands
    where the clock put it, and a time that would fall at or before the one
    before it (an hour the change repeats) is passed over, so the times only
    ever go forward. A walk ends SCHEDULE_RULE_REACH years past t."""
    first = datetime.datetime.fromisoformat(rule["from"])
    low = max(first, _sched_wall(t, tz) - datetime.timedelta(hours=3))
    made = _rrule_of(rule["rrule"], first).replace(
        dtstart=_rrule_start_near(rule["rrule"], first, low),
        until=low + datetime.timedelta(days=366 * SCHEDULE_RULE_REACH))
    last = t
    for wall in made.xafter(low, inc=True):
        ts = _sched_from_wall(wall, tz)
        if ts > last:
            last = ts
            yield ts, wall


# -- due times

def _sched_day(ts: float, tz) -> datetime.date:
    return datetime.datetime.fromtimestamp(ts, tz).date()


def _sched_stamp(day: datetime.date, hm, tz=None) -> float:
    """A day and a time of day on the wall clock of tz (this machine's for
    None), as seconds since 1970. A time a clock change skipped lands where the
    clock put it."""
    return _sched_from_wall(datetime.datetime(day.year, day.month, day.day, hm[0], hm[1]), tz)


def _sched_clock_time(hm, on, low: float, strict: bool, tz=None) -> float:
    """The first time at hm, on one of the weekdays on (any day when None), that
    is after low (strict) or at it."""
    day = _sched_day(low, tz)
    for _ in range(9):
        if on is None or day.weekday() in on:
            at = _sched_stamp(day, hm, tz)
            if at > low or (not strict and at >= low):
                return at
        day += datetime.timedelta(days=1)
    raise ValueError("no such day comes")


def _sched_first(rule: dict, now: float, start, tz=None) -> tuple[float, dict]:
    """The first time a repeat in words is due, and the rule with its time of
    day filled in. start is the first time the agent named, or None."""
    unit = rule["unit"]
    if unit in SCHEDULE_UNIT_SECONDS:
        return (start if start is not None else now + rule["n"] * SCHEDULE_UNIT_SECONDS[unit]), rule
    low, strict = (start, False) if start is not None else (now, True)
    if unit == "days" and rule["time"] is None:
        # no time of day asked: the clock of the first time named, or of now
        ref = datetime.datetime.fromtimestamp(start if start is not None else now, tz)
        rule = {**rule, "time": [ref.hour, ref.minute]}
        if start is not None:
            return start, rule
        day = _sched_day(now, tz) + datetime.timedelta(days=rule["n"])
        return _sched_stamp(day, rule["time"], tz), rule
    return _sched_clock_time(rule["time"], rule.get("on"), low, strict, tz), rule


def _sched_after(rule: dict, anchor: float, t: float, tz=None) -> float | None:
    """The first time of a repeat strictly after t, keeping step with anchor,
    its first; None when a calendar rule comes due no more."""
    unit = rule["unit"]
    if unit == "rrule":
        return next(_rrule_times(rule, t, tz), (None,))[0]
    if unit in SCHEDULE_UNIT_SECONDS:
        step = rule["n"] * SCHEDULE_UNIT_SECONDS[unit]
        return anchor if t < anchor else anchor + (int((t - anchor) // step) + 1) * step
    if unit == "days":
        n, base = rule["n"], _sched_day(anchor, tz).toordinal()
        k = max(0, (_sched_day(t, tz).toordinal() - base) // n)
        while True:
            at = _sched_stamp(datetime.date.fromordinal(base + k * n), rule["time"], tz)
            if at > t:
                return at
            k += 1
    return _sched_clock_time(rule["time"], rule["on"], t, True, tz)


def _word_times(rule: dict, anchor: float, t: float, tz):
    """A repeat in words: its due times after t, in order, with no wall clock
    time beside them."""
    while True:
        t = _sched_after(rule, anchor, t, tz)
        yield t, None


def _sched_series(s: dict, t: float):
    """A repeat's due times after t, in order, each with its wall clock time
    (for a calendar rule; None for words), up to its until."""
    tz, rule = _sched_tz(s), s["rule"]
    until = s.get("until") if _a_time(s.get("until")) else None
    times = _rrule_times(rule, t, tz) if rule["unit"] == "rrule" else _word_times(rule, s["anchor"], t, tz)
    for at, wall in times:
        if until is not None and at > until:
            return
        yield at, wall


def _sched_left(s: dict) -> int | None:
    """How many due times a repeat with a count has left, its next among them;
    None for one with no count."""
    count = s.get("count")
    return count - _sched_int(s, "runs") if type(count) is int else None


def _sched_int(s: dict, name: str) -> int:
    value = s.get(name)
    return value if type(value) is int else 0


def _sched_add(s: dict, name: str, n: int) -> None:
    s[name] = _sched_int(s, name) + n


def _sched_advance(s: dict, due: float, now: float) -> tuple[float | None, datetime.datetime | None, int]:
    """Where a repeat goes after its time due, at now: its next time after now
    (None once it has ended, by its until, its count or its rule), that time's
    wall clock time for a calendar rule, and how many of its times between due
    and now went by. Bounded, so a board asleep for a year of five minute steps
    does not spin."""
    left = _sched_left(s)
    over = 0
    for at, wall in _sched_series(s, due):
        if left is not None and 1 + over >= left:
            return None, None, over
        if at > now:
            return at, wall, over
        over += 1
        if over >= 10000:
            return next(_sched_series(s, now), (None, None)) + (over,)
    return None, None, over


def _sched_move(s: dict, at: float, wall) -> None:
    """A repeat's next time set to at. A calendar rule is walked from there on
    (its from moves with it, an occurrence of the rule itself, so the times
    after it are the ones they were), which keeps each walk short."""
    s["next"] = at
    if s["rule"]["unit"] == "rrule" and wall is not None:
        s["rule"] = {**s["rule"], "from": wall.isoformat()}


def _sched_upcoming(s: dict, low: float, high, n: int) -> tuple[list, bool]:
    """Up to n of a schedule's due times at or after low (and not past high,
    when given), and whether more follow. Nothing is stored ahead: they are
    worked out from the rule each time, as far ahead as asked."""
    nxt = s["next"]
    if s["kind"] == "after" and _followup_due_at(s) != nxt:
        return [], False    # one that fired, or has said it still waits, has no time ahead
    if s["kind"] != "every":
        hit = low <= nxt and (high is None or nxt <= high)
        return ([nxt] if hit and n else []), bool(hit and not n)
    left = _sched_left(s)
    if left is not None and left <= 0:
        return [], False
    if low > nxt and left is None:
        # no count to keep: straight to the window
        times = (at for at, _ in _sched_series(s, low - 1))
    else:
        times = itertools.chain([nxt], (at for at, _ in _sched_series(s, nxt)))
    out, more = [], False
    for i, at in enumerate(times):
        if (left is not None and i >= left) or (high is not None and at > high):
            break
        if at < low:
            continue
        if len(out) >= n:
            more = True
            break
        out.append(at)
    return out, more


def _sched_at(value, tz=None, what: str = "at") -> float:
    """The time an agent named, as seconds since 1970: a date and a time, on
    the wall clock of tz unless it carries its own offset."""
    wrong = ValueError(f"{what} is a date and time like 2026-11-05T09:00 (in the person's time zone) "
                       "or 2026-11-05T09:00:00-07:00")
    if not isinstance(value, str) or not SCHEDULE_AT.match(value.strip()):
        raise wrong
    try:
        given = datetime.datetime.fromisoformat(value.strip())
        return given.timestamp() if given.tzinfo is not None else _sched_from_wall(given, tz)
    except (ValueError, OverflowError, OSError):
        raise wrong from None


def _sched_has_offset(value) -> bool:
    """Whether a time an agent named carries its own offset (or Z)."""
    try:
        return datetime.datetime.fromisoformat(value.strip()).tzinfo is not None
    except (ValueError, AttributeError):
        return False


def _sched_read_at(value, now: float, tz) -> float:
    start = _sched_at(value, tz)
    if start <= now:
        raise ValueError(f"at is already past: it is {_sched_iso(now, tz)} and at says {_sched_iso(start, tz)}")
    if start > now + SCHEDULE_LONGEST:
        raise ValueError("at is more than a year away")
    return start


def _sched_in_reach(ts: float, now: float, what: str) -> float:
    """A time an agent named, checked to lie between 1970 and SCHEDULE_FURTHEST
    from now, the span every walk along a rule can reach."""
    if ts < 0:
        raise ValueError(f"{what} is before 1970")
    if ts > now + SCHEDULE_FURTHEST:
        raise ValueError(f"{what} is more than {SCHEDULE_FURTHEST // (366 * 86400)} years away")
    return ts


def _sched_read_until(value, tz, what: str = "until") -> float:
    """until: a date, to the end of that day, or a date and time."""
    if isinstance(value, str) and SCHEDULE_DATE.fullmatch(value.strip()):
        try:
            day = datetime.date.fromisoformat(value.strip())
        except ValueError:
            day = None
        if day is not None:
            return _sched_from_wall(datetime.datetime(day.year, day.month, day.day, 23, 59, 59), tz)
    try:
        return _sched_at(value, tz, what)
    except ValueError:
        raise ValueError(f"{what} is a date like 2026-12-01 (to the end of that day) or a date and time like "
                         "2026-12-01T17:00, in the person's time zone unless it carries its own offset") from None


def _sched_read_count(value) -> int:
    if type(value) is not int or not 1 <= value <= SCHEDULE_COUNT_MAX:
        raise ValueError(f"count is how many times in all, a whole number from 1 to {SCHEDULE_COUNT_MAX}")
    return value


def _sched_plan(start, every, until, count, now: float, tz, fixed: bool = False) -> dict:
    """What an agent asked for, worked out: kind, said, start, rule, first,
    until, count and fixed. start, until and count come read; every is the
    words or the calendar rule, or None for a once schedule; fixed says a once
    schedule's time carried its own offset, a moment that stays where it is
    when the person's zone changes. A ValueError says why not."""
    if every is None:
        if start is None:
            raise ValueError('say when: "at" for one time, or "every" to repeat')
        if until is not None or count is not None:
            raise ValueError('until and count end a repeat, so they go with "every"')
        return {"kind": "once", "said": "", "start": start, "rule": None, "first": start, "until": None, "count": None,
                "fixed": fixed}
    if until is not None and count is not None:
        raise ValueError("give until or count, not both")
    if _sched_is_rule(every):
        parts = _rrule_parts(every)
        if parts.keys() & {"COUNT", "UNTIL"} and (until is not None or count is not None):
            raise ValueError("give the end once: in the rule (COUNT or UNTIL) or as until or count, not both")
        if "COUNT" in parts:
            count = int(parts["COUNT"])
        if "UNTIL" in parts:
            until = _rrule_until(parts["UNTIL"], tz)
        said = _rrule_text(parts)
        rule, first = _rrule_first(said, now, start, tz)
    else:
        rule = _sched_rule(every)
        said = _sched_words(rule)
        first, rule = _sched_first(rule, now, start, tz)
    if until is not None and until < first:
        raise ValueError(f"until is before the first time, {_sched_iso(first, tz)}")
    if until is not None:
        _sched_in_reach(until, now, "until")
    return {"kind": "every", "said": said, "start": start, "rule": rule, "first": first,
            "until": until, "count": count, "fixed": False}


# -- how a time is written

def _sched_shown(ts: float, tz) -> datetime.datetime:
    """A moment on the zone's wall clock with its offset (this machine's for None)."""
    return datetime.datetime.fromtimestamp(ts, tz) if tz is not None else datetime.datetime.fromtimestamp(ts).astimezone()


def _sched_iso(ts: float, tz=None) -> str:
    """A time as an agent reads it back: the zone's wall clock with its offset
    (this machine's for None)."""
    return _sched_shown(ts, tz).isoformat(timespec="seconds")


def _sched_when(ts: float, tz, now: float, clock: bool = True) -> str:
    """A time as a person reads it on the card: Tue Nov 3, 9:00 AM MST, with
    the year only when it is not this one."""
    shown = _sched_shown(ts, tz)
    year = "" if shown.year == datetime.datetime.fromtimestamp(now, tz).year else f", {shown.year}"
    day = f"{shown:%a %b} {shown.day}{year}"
    return f"{day}, {_sched_show((shown.hour, shown.minute))} {shown.tzname()}" if clock else day


def _sched_span(seconds: float) -> str:
    minutes = int(seconds // 60)
    if minutes < 120:
        return f"{minutes} minutes"
    hours = int(seconds // 3600)
    return f"{hours} hours" if hours < 48 else f"{int(seconds // 86400)} days"


def _sched_times_word(n: int) -> str:
    return "once" if n == 1 else "twice" if n == 2 else f"{n} times"


def _sched_end_words(s: dict, tz, now: float) -> str:
    """How a repeat ends, in words for its post: until a day or a time, or how
    many times are left after this one."""
    until = s.get("until")
    if _a_time(until):
        whole_day = datetime.datetime.fromtimestamp(until, tz).time() == datetime.time(23, 59, 59)
        return f" until {_sched_when(until, tz, now, clock=not whole_day)}"
    left = _sched_left(s)
    return f", {left} more {'time' if left == 1 else 'times'}" if left else ""


# -- the board's own records

def _card_schedules(card: dict) -> list:
    """One card's schedules, the well-formed ones; a missing or malformed list
    reads empty, and a damaged record is skipped, not raised on."""
    held = card.get("schedules")
    if not isinstance(held, list):
        return []
    return [s for s in held
            if isinstance(s, dict) and isinstance(s.get("id"), str) and isinstance(s.get("text"), str)
            and s["text"] and s.get("kind") in ("once", "every", "after") and _a_time(s.get("next"))
            and (s["kind"] == "once"
                 or (s["kind"] == "after" and isinstance(s.get("after"), str) and bool(s["after"]))
                 or (s["kind"] == "every" and _sched_rule_ok(s.get("rule")) and _a_time(s.get("anchor"))))]


def _set_schedules(card: dict, held: list) -> None:
    """Keep a card's schedules, dropping the field once none are left."""
    if held:
        card["schedules"] = held
    else:
        card.pop("schedules", None)


def _drop_schedule(card: dict, s: dict) -> None:
    _set_schedules(card, [x for x in card.get("schedules") or [] if x is not s])


def _move_reminder_posts() -> None:
    """Every card's reminder posts saved among its messages by a board from
    before the reminder queue, from the agent "reminder" with their details
    beside them, moved to its reminder queue in the order they came, their
    words parted from the line the board wrote over them. The message id
    stays, so a repeat still waits on its last one and a snooze still finds
    it. A card left with nothing from the person is set where it rests. Runs
    in _migrate; a board with none changes nothing."""
    for b in _state["boxes"]:
        held = b.get("pending") if isinstance(b.get("pending"), list) else []
        moved = [m for m in held if isinstance(m, dict) and isinstance(m.get("reminder"), dict)
                 and m.get("agent") == SCHEDULE_SENDER and isinstance(m.get("text"), str)]
        if not moved:
            continue
        b["pending"] = [m for m in held if not any(m is x for x in moved)]
        for m in moved:
            line, gap, words = m["text"].partition("\n\n")
            b.setdefault("reminder_pending", []).append(
                {"mid": m.get("mid"), "id": m["reminder"].get("id", ""), "text": words if gap else m["text"],
                 "line": line if gap else "", "ts": m.get("ts", 0), "reminder": m["reminder"]})
        if not b["pending"] and b.get("state") == "queued" and not b.get("flag"):
            b["state"] = _rest(b)


def _sched_unanswered(card: dict, s: dict) -> bool:
    """Whether the post a schedule last queued still waits on its card: it
    stays in the card's reminder queue until the reply that answers the claim
    holding it."""
    mid = s.get("lastMid")
    return type(mid) is int and any(m.get("mid") == mid for m in card.get("reminder_pending") or [])


def _schedule_copies(card: dict, zone) -> list:
    """A card's schedules for a listing, soonest first: copies, moved to the
    person's zone as the board's next look will move the schedules
    themselves, each with whether its last post still waits. Callers hold _lock."""
    rows = []
    for s in _card_schedules(card):
        copy = json.loads(json.dumps(s))
        _sched_rebase(copy, zone)
        if copy["kind"] == "after":
            copy = _followup_seen(copy)
        rows.append((copy, _sched_unanswered(card, s)))
    return sorted(rows, key=lambda row: row[0]["next"])


def _sched_snooze(s: dict) -> dict | None:
    """A schedule's pending snooze, or None for none or one damaged on disk:
    at (when it posts again), from (when the post it put off was first due),
    mid (that post), made and by (when and by whom it was snoozed), and fixed
    for a time that stays a moment when the person's zone changes."""
    z = s.get("snooze")
    ok = isinstance(z, dict) and _a_time(z.get("at")) and _a_time(z.get("from")) and _a_time(z.get("made"))
    return z if ok else None


def _sched_due_at(s: dict) -> float:
    """When a schedule next needs the board's look: its next time, or its
    snooze's when that is sooner; a follow-up's as _followup_due_at says."""
    if s["kind"] == "after":
        return _followup_due_at(s)
    z = _sched_snooze(s)
    return min(s["next"], z["at"]) if z else s["next"]


def _snooze_out(z: dict, tz, pending: bool = True) -> dict:
    """A snooze as an agent reads it: when it posts (for one still pending),
    the time the post it put off was first due, and when and by whom it was
    snoozed."""
    out = {"at": _sched_iso(z["at"], tz)} if pending else {}
    return {**out, "from": _sched_iso(z["from"], tz), "made": _sched_iso(z["made"], tz),
            "by": z.get("by") if isinstance(z.get("by"), str) else ""}


def _reminder_post(card: dict, sid: str) -> dict | None:
    """A reminder's latest post still waiting on its card (in its reminder
    queue, which the reply that answers the claim holding it empties), or
    None."""
    return next((m for m in reversed(card.get("reminder_pending") or [])
                 if isinstance(m.get("reminder"), dict) and m["reminder"].get("id") == sid), None)


def _schedule_out(s: dict, waiting: bool = False) -> dict:
    """One schedule as an agent reads it back."""
    tz = _sched_tz(s)
    out = {"id": s["id"], "text": s["text"], "by": s.get("by") if isinstance(s.get("by"), str) else "",
           "made": _sched_iso(s["made"], tz) if _a_time(s.get("made")) else None, "next": _sched_iso(s["next"], tz),
           "zone": s.get("zone") or _machine_zone()}
    if s["kind"] == "every":
        out["every"] = _sched_said_back(s)
        out["words"] = _sched_rule_words(s["rule"])
        if _a_time(s.get("until")):
            out["until"] = _sched_iso(s["until"], tz)
        if type(s.get("count")) is int:
            out["count"], out["left"] = s["count"], _sched_left(s)
    elif s["kind"] == "after":
        out.update(_followup_out(s, tz))
    else:
        out["once"] = True
    if s.get("paused"):
        out["paused"] = True
    if _a_time(s.get("last")):
        out["last"] = _sched_iso(s["last"], tz)
    if _a_time(s.get("lastDue")):
        out["lastDue"] = _sched_iso(s["lastDue"], tz)
    for name in ("missed", "skipped"):
        if _sched_int(s, name):
            out[name] = _sched_int(s, name)
    if waiting:
        out["waiting"] = True
    if _sched_snooze(s):
        out["snooze"] = _snooze_out(_sched_snooze(s), tz)
    return out


def _schedule_ahead(s: dict, low: float, high, n: int) -> dict:
    """The upcoming part of an answer: the times, in the schedule's zone, and
    whether more follow them."""
    tz = _sched_tz(s)
    times, more = _sched_upcoming(s, low, high, n)
    return {"upcoming": [_sched_iso(t, tz) for t in times], "more": more}


def _schedule_body(text: str):
    """The JSON body of a set or an edit: a dict of known fields, or the
    (status, answer) that refuses it."""
    try:
        asked = json.loads(text)
    except ValueError:
        asked = None
    if not isinstance(asked, dict):
        return None, (400, {"error": SCHEDULE_BODY})
    for name in asked:
        if name not in SCHEDULE_FIELDS and name not in FOLLOWUP_FIELDS:
            return None, (400, {"error": f"unknown field {name}: {SCHEDULE_BODY}"})
    return asked, None


def _schedule_words(asked: dict):
    """The text of a set or an edit, cleaned, or the refusal."""
    words = asked.get("text")
    words = _message_words(words) if isinstance(words, str) else ""
    if not words:
        return None, (400, {"error": "text is the message to post on the card, and cannot be empty"})
    if len(words) > SCHEDULE_TEXT_MAX:
        return None, (400, {"error": f"text is at most {SCHEDULE_TEXT_MAX} characters"})
    return words, None


def _post_schedule(q: Query, text: str):
    # only an agent sets a schedule for now: no page of the board does. The
    # schedule is worked out before the board's lock is taken, since checking
    # a calendar rule can take a moment, and kept under it (_schedule_add)
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    bid = q.one("box")
    if not bid:
        return 400, {"error": "name the card: box=ID"}
    asked, refused = _schedule_body(text)
    if refused:
        return refused
    words, refused = _schedule_words(asked)
    if refused:
        return refused
    if "after" in asked or "latest" in asked:
        return _post_followup(q, bid, asked, words)
    if "at" not in asked and "every" not in asked:
        return 400, {"error": 'say when: "at" for one time, or "every" to repeat'}
    now = _sched_now()
    zone = _person_zone()
    tz = _sched_zone(zone)
    try:
        start = _sched_read_at(asked["at"], now, tz) if "at" in asked else None
        if "every" in asked and not isinstance(asked["every"], str):
            raise ValueError(SCHEDULE_EVERY_WORDS)
        until = _sched_read_until(asked["until"], tz) if asked.get("until") is not None else None
        count = _sched_read_count(asked["count"]) if asked.get("count") is not None else None
        plan = _sched_plan(start, asked.get("every"), until, count, now, tz,
                           fixed="at" in asked and _sched_has_offset(asked["at"]))
    except ValueError as refused:
        return 400, {"error": str(refused)}
    return _run_state_request(_schedule_add, q, bid, words, plan, zone, now)


def _schedule_add(q: Query, bid: str, words: str, plan: dict, zone, now: float):
    """Keep a schedule worked out by _post_schedule, under the board's lock:
    the same request again is the one already kept."""
    box = _box(bid)
    if box is None:
        return 400, {"error": f"no card {bid} on the board"}
    _schedules_follow(zone)
    held = _card_schedules(box)
    same = next((s for s in held if s["text"] == words and s["kind"] == plan["kind"]
                 and s.get("said", "") == plan["said"] and s.get("start") == plan["start"]
                 and s.get("until") == plan["until"] and s.get("count") == plan["count"]
                 and bool(s.get("fixed")) == plan["fixed"]), None)
    if same is not None:
        return 200, {"ok": True, "id": same["id"], "next": _sched_iso(same["next"], _sched_tz(same)),
                     "added": False, **_schedule_answer(same, now)}
    if len(held) >= SCHEDULE_PER_CARD:
        return 400, {"error": f"a card holds at most {SCHEDULE_PER_CARD} schedules: cancel one first"}
    if sum(len(_card_schedules(b)) for b in _state["boxes"]) >= SCHEDULE_PER_BOARD:
        return 400, {"error": f"the board holds at most {SCHEDULE_PER_BOARD} schedules: cancel some first"}
    sid = f"r{int(_state.get('next_schedule', 1))}"
    _state["next_schedule"] = int(_state.get("next_schedule", 1)) + 1
    agent = "".join(c for c in q.one("agent").strip() if c.isprintable())[:24] \
        or _agent_class(box.get("owner", "facilitator"))
    rec = {"id": sid, "kind": plan["kind"], "text": words, "by": agent, "made": now, "next": plan["first"],
           "said": plan["said"], "start": plan["start"], "zone": zone}
    if plan["rule"]:
        rec["rule"], rec["anchor"] = plan["rule"], plan["first"]
    for name in ("until", "count"):
        if plan[name] is not None:
            rec[name] = plan[name]
    if plan["fixed"]:
        rec["fixed"] = True
    # the whole list is written back, so a damaged record already there is kept as it is
    _set_schedules(box, [*(box.get("schedules") or []), rec])
    _history("set", "", box, rec, actor=agent, ts=now)
    _save()
    _info("schedule", bid, outcome="set", id=sid, repeat=rec["kind"] == "every",
          rule=bool(plan["rule"]) and plan["rule"]["unit"] == "rrule" or None)
    return 200, {"ok": True, "id": sid, "next": _sched_iso(plan["first"], _sched_zone(zone)), "added": True,
                 **_schedule_answer(rec, now)}


def _schedule_answer(s: dict, now: float) -> dict:
    """What a set or an edit answers beside its id: the schedule as kept, in
    words, and its next few times, to check against what the person asked."""
    out = _schedule_out(s)
    for name in ("id", "text", "by", "made", "next"):
        out.pop(name, None)
    return {**out, **_schedule_ahead(s, now, None, SCHEDULE_SHOWN)}


def _schedule_window(q: Query, now: float, tz) -> tuple[float, float | None, int]:
    """A listing's window: upcoming=N times each (SCHEDULE_SHOWN when not
    asked), from= and to= (a date, or a date and time). A ValueError says why
    not."""
    shown = q.one("upcoming", str(SCHEDULE_SHOWN))
    if not RRULE_WHOLE.fullmatch(shown) or int(shown) > SCHEDULE_SHOWN_MAX:
        raise ValueError(f"upcoming is how many times to list for each, from 0 to {SCHEDULE_SHOWN_MAX}")
    low, high = now, None
    if q.one("from"):
        low = _sched_in_reach(_sched_at(q.one("from") + "T00:00", tz, "from") if SCHEDULE_DATE.fullmatch(q.one("from"))
                              else _sched_at(q.one("from"), tz, "from"), now, "from")
    if q.one("to"):
        high = _sched_in_reach(_sched_read_until(q.one("to"), tz, "to"), now, "to")
    return low, high, int(shown)


def _get_schedules(q: Query, _):
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    bid = q.one("box")
    if not bid:
        return 400, {"error": "name the card: box=ID"}
    now = _sched_now()
    zone = _person_zone()
    try:
        window = _schedule_window(q, now, _sched_zone(zone))
    except ValueError as refused:
        return 400, {"error": str(refused)}
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": f"no card {bid} on the board"}
        rows = _schedule_copies(box, zone)
    # the times are worked out outside the lock, so nothing on the board waits
    # for a long window
    return 200, {"ok": True, "box": bid, "schedules": [{**_schedule_out(s, waiting), **_schedule_ahead(s, *window)}
                                                       for s, waiting in rows]}


def _get_schedules_all(q: Query, _):
    """Every schedule on a lane's cards, soonest first, each with its card."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    owner = q.one("owner", "facilitator")
    if owner not in OWNERS:
        return 400, {"error": "unknown owner"}
    now = _sched_now()
    zone = _person_zone()
    try:
        window = _schedule_window(q, now, _sched_zone(zone))
    except ValueError as refused:
        return 400, {"error": str(refused)}
    with _lock:
        rows = [(b["id"], b.get("title", ""), s, waiting) for b in _state["boxes"]
                if b.get("owner", "facilitator") == owner for s, waiting in _schedule_copies(b, zone)]
    rows.sort(key=lambda row: row[2]["next"])
    return 200, {"ok": True, "owner": owner,
                 "schedules": [{"box": bid, "title": title, **_schedule_out(s, waiting), **_schedule_ahead(s, *window)}
                               for bid, title, s, waiting in rows]}


HISTORY_SHOWN = 50   # events a history read answers unless asked for another number
HISTORY_SEQ = re.compile(r"[0-9]{1,15}")


def _get_schedules_history(q: Query, _):
    """A card's reminder history (box=) or a lane's (owner=), newest first,
    from the board's database (see reminder history): id= keeps one
    reminder's, limit= says how many (HISTORY_SHOWN when not asked, at most
    board_db.READ_MAX) and before= names the seq the page before ended at. A
    card is read by its id, so a card deleted for good still has its history.
    An agent on a server reads only its own lane's."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    if board_db is None:
        return 503, {"error": "this board keeps no reminder history"}
    bid, owner = q.one("box"), q.one("owner")
    if bool(bid) == bool(owner):
        return 400, {"error": "name the card, box=ID, or the lane, owner=LANE"}
    if owner and owner not in OWNERS:
        return 400, {"error": "unknown owner"}
    limit, before = q.one("limit", str(HISTORY_SHOWN)), q.one("before")
    if not HISTORY_SEQ.fullmatch(limit) or not 1 <= int(limit) <= board_db.READ_MAX:
        return 400, {"error": f"limit is how many events to answer, from 1 to {board_db.READ_MAX}"}
    if before and not HISTORY_SEQ.fullmatch(before):
        return 400, {"error": "before is the seq of the oldest event already read"}
    lane = owner or None
    zone = _person_zone()
    with _lock:
        if q.remote_lane is not None:
            card = (_box(bid) or (_binned(bid) or {}).get("card")) if bid else None
            if (owner and owner != q.remote_lane) or (card and card.get("owner", "facilitator") != q.remote_lane):
                return 403, {"error": "this key is for another project"}
            lane = q.remote_lane
        path = _history_path()
    # read with no lock held and on a connection of its own, so the board
    # never waits for it
    try:
        rows, more = board_db.read(path, box=bid or None, lane=lane, reminder=q.one("id").strip() or None,
                                   before=int(before) if before else None, limit=int(limit))
    except Exception as e:
        _error("historyfail", step="read", reason=type(e).__name__)
        return 503, {"error": "the reminder history could not be read"}
    tz = _sched_zone(zone)
    events = [{"seq": r["seq"], "at": _sched_iso(r["ts"], tz), "ts": r["ts"], "event": r["event"],
               "outcome": r["outcome"], "id": r["reminder"], "kind": r["kind"], "box": r["box"],
               "lane": r["lane"], "by": r["actor"], "text": r["text"], "reminder": r["record"],
               "details": r["details"], "source": r["source"]} for r in rows]
    return 200, {"ok": True, **({"box": bid} if bid else {"owner": owner}), "events": events, "more": more,
                 "before": events[-1]["seq"] if more else None}


def _schedule_named(q: Query):
    """The card and the schedule id= and box= name, or (None, the refusal): the
    schedule must be on the card named, as with cancel."""
    sid, bid = q.one("id").strip(), q.one("box")
    if not sid:
        return None, (400, {"error": "name the schedule: id=ID"})
    if not bid:
        return None, (400, {"error": "name the card: box=ID"})
    for box in _state["boxes"]:
        s = next((x for x in _card_schedules(box) if x["id"] == sid), None)
        if s is None:
            continue
        if box["id"] != bid:
            return None, (400, {"error": f"schedule {sid} is not on card {bid}"})
        return box, s
    return None, (404, {"error": f"no schedule {sid} on the board: it may have run its last time already, "
                                 "or been cancelled"})


def _post_schedule_cancel(q: Query, text: str):
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    sid, bid = q.one("id").strip(), q.one("box")
    if not sid:
        return 400, {"error": "name the schedule: id=ID"}
    if not bid:
        return 400, {"error": "name the card: box=ID"}
    with _lock:
        for box in _state["boxes"]:
            held = box.get("schedules") if isinstance(box.get("schedules"), list) else []
            if not any(isinstance(s, dict) and s.get("id") == sid for s in held):
                continue
            if box["id"] != bid:
                return 400, {"error": f"schedule {sid} is not on card {bid}"}
            # the end of a well-formed one goes in the history, as it stood
            for s in _card_schedules(box):
                if s["id"] == sid:
                    _history("ended", "cancelled", box, s, actor=_history_actor(q, box))
            _set_schedules(box, [s for s in held if not (isinstance(s, dict) and s.get("id") == sid)])
            _save()
            _info("schedule", box["id"], outcome="cancelled", id=sid)
            return 200, {"ok": True, "id": sid, "cancelled": True}
        return 404, {"error": f"no schedule {sid} on the board: it may have run its last time already, "
                              "or been cancelled"}


def _snooze_time(asked: dict, now: float, tz) -> tuple[float, bool]:
    """When a snooze posts again, and whether that is a moment that stays put
    when the person's zone changes (a length, or a time with its own offset).
    A ValueError says why not."""
    if "for" in asked:
        said = asked["for"]
        found = re.fullmatch(r"(?:for\s+)?([0-9]{1,6})\s*([a-z]+)", said.strip().lower()) \
            if isinstance(said, str) else None
        unit = SCHEDULE_UNIT_WORDS.get(found[2]) if found else None
        if unit is None or int(found[1]) < 1:
            raise ValueError(SNOOZE_FOR_WORDS)
        at, fixed = now + int(found[1]) * {"minutes": 60, "hours": 3600, "days": 86400}[unit], True
    else:
        at, fixed = _sched_at(asked["until"], tz, "until"), _sched_has_offset(asked["until"])
        if at <= now:
            raise ValueError(f"until is already past: it is {_sched_iso(now, tz)} and until says {_sched_iso(at, tz)}")
    if at > now + SCHEDULE_LONGEST:
        raise ValueError("a snooze is at most a year")
    return at, fixed


def _post_schedule_snooze(q: Query, text: str):
    """Put a reminder's latest post off: it counts as handled now, so a repeat
    does not skip its next time for it, and its words post again at the
    snooze's time, saying what they were snoozed from. A repeat's own times
    stay; a snooze past its next time is refused, and so is one with no post
    of the reminder waiting on the card. A once reminder, or a repeat that has
    posted its last time, is kept again for the snooze alone (snoozeOnly)."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    sid, bid = q.one("id").strip(), q.one("box")
    if not sid:
        return 400, {"error": "name the schedule: id=ID"}
    if not bid:
        return 400, {"error": "name the card: box=ID"}
    try:
        asked = json.loads(text)
    except ValueError:
        asked = None
    if not isinstance(asked, dict) or len(asked) != 1 or not set(asked) <= {"for", "until"}:
        return 400, {"error": SNOOZE_BODY}
    now = _sched_now()
    zone = _person_zone()
    tz = _sched_zone(zone)
    try:
        at, fixed = _snooze_time(asked, now, tz)
    except ValueError as refused:
        return 400, {"error": str(refused)}
    with _lock:
        _schedules_follow(zone)
        box = _box(bid)
        if box is None:
            return 400, {"error": f"no card {bid} on the board"}
        if any(x["id"] == sid for b in _state["boxes"] if b is not box for x in _card_schedules(b)):
            return 400, {"error": f"schedule {sid} is not on card {bid}"}
        s = next((x for x in _card_schedules(box) if x["id"] == sid), None)
        if s is not None and s["kind"] == "after":
            return 400, {"error": f"follow-up {sid} is still waiting on its card's work: "
                                  "to be told again later, edit its latest time"}
        post = _reminder_post(box, sid)
        if post is None:
            if s is None:
                return 404, {"error": f"no reminder {sid} waits on card {bid}: it may have been answered, "
                                      "or cancelled"}
            if not _a_time(s.get("last")) and not _sched_snooze(s):
                return 400, {"error": f"reminder {sid} has not posted yet: edit its time instead"}
            return 400, {"error": f"reminder {sid}'s last post was answered already: nothing waits to snooze"}
        if s is not None and s["kind"] == "every" and at >= s["next"]:
            return 400, {"error": f"the snooze would land at or after its next time, {_sched_iso(s['next'], tz)}: "
                                  "snooze to before then, or leave it to that time"}
        meta = post["reminder"]
        # the time the post was first due: a post a snooze already put off keeps its first
        first = meta["snoozed"].get("from") if isinstance(meta.get("snoozed"), dict) else meta.get("due")
        origin = _sched_read_iso(first) or now
        agent = "".join(c for c in q.one("agent").strip() if c.isprintable())[:24] \
            or _agent_class(box.get("owner", "facilitator"))
        snooze = {"at": at, "from": origin, "mid": post["mid"], "made": now, "by": agent}
        if fixed:
            snooze["fixed"] = True
        if s is None:
            # the reminder let go after this post: kept again, for the snooze alone
            s = {"id": sid, "kind": "once", "text": post["text"],
                 "by": meta.get("by") if isinstance(meta.get("by"), str) else agent,
                 "made": _sched_read_iso(meta.get("made")) or now, "next": at, "said": "", "start": None,
                 "snoozeOnly": "repeat" if meta.get("every") else "once"}
            if zone:
                s["zone"] = zone
            if fixed:
                s["fixed"] = True
            _set_schedules(box, [*(box.get("schedules") or []), s])
        elif s.get("snoozeOnly"):
            s["next"] = at
            if fixed:
                s["fixed"] = True
            else:
                s.pop("fixed", None)
        if s.get("lastMid") == post["mid"]:
            s.pop("lastMid")    # handled: the repeat's next time does not wait on it
        s["snooze"] = snooze
        _history("changed", "snoozed", box, s, actor=agent, ts=now, snooze=_snooze_out(snooze, tz), post=post["mid"])
        _save()
        _info("schedule", bid, outcome="snoozed", id=sid, length=round(at - now))
        nxt = s["next"] if s["kind"] == "every" else None
        return 200, {"ok": True, "id": sid, "snooze": _snooze_out(snooze, tz),
                     "next": _sched_iso(nxt, tz) if nxt is not None else None}


def _sched_read_iso(value) -> float | None:
    """A time the board wrote back (an ISO time with its offset) as seconds
    since 1970, or None."""
    try:
        return datetime.datetime.fromisoformat(value).timestamp() if isinstance(value, str) else None
    except ValueError:
        return None


def _post_schedule_pause(q: Query, text: str):
    return _schedule_hold(q, True)


def _post_schedule_resume(q: Query, text: str):
    return _schedule_hold(q, False)


def _schedule_hold(q: Query, pause: bool):
    """Pause a schedule, or let it run again. Paused, it posts nothing and the
    board's look passes it by. Resumed, a once schedule whose time went by
    posts at the next look; a repeat goes on from its next time after now, the
    times it was paused through not posted (an end by count counts them)."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    now = _sched_now()
    zone = _person_zone()
    with _lock:
        box, s = _schedule_named(q)
        if box is None:
            return s
        _schedules_follow(zone)
        sid, tz = s["id"], _sched_tz(s)
        if bool(s.get("paused")) != pause:
            if pause:
                s["paused"], s["pausedAt"] = True, now
            else:
                s.pop("paused", None)
                s.pop("pausedAt", None)
                if s["kind"] == "every" and s["next"] <= now:
                    nxt, wall, over = _sched_advance(s, s["next"], now)
                    _sched_add(s, "runs", 1 + over)
                    if nxt is None:
                        _drop_schedule(box, s)
                        _history("changed", "resumed", box, s, actor=_history_actor(q, box), ts=now)
                        _history("ended", "ran out", box, s, ts=now)
                        _save()
                        _info("schedule", box["id"], outcome="ended", id=sid)
                        return 200, {"ok": True, "id": sid, "paused": False, "ended": True}
                    _sched_move(s, nxt, wall)
            _history("changed", "paused" if pause else "resumed", box, s, actor=_history_actor(q, box), ts=now)
            _save()
            _info("schedule", box["id"], outcome="paused" if pause else "resumed", id=sid)
        nxt = _followup_next(s) if s["kind"] == "after" else _sched_iso(s["next"], tz)
        return 200, {"ok": True, "id": sid, "paused": pause, "next": nxt}


def _post_schedule_edit(q: Query, text: str):
    """Change a schedule's text, its time, its repeat or its end, keeping its
    id. A new at or every works it out again, as a new schedule would be, and
    its count starts again; a new text, until or count leaves its times as
    they are. The change is worked out from a copy with no lock held (a
    calendar rule's check can take a moment) and kept under the lock only if
    the schedule did not change meanwhile; else it is worked out again."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    asked, refused = _schedule_body(text)
    if refused:
        return refused
    if not asked:
        return 400, {"error": "say what to change: any of " + ", ".join(SCHEDULE_FIELDS)}
    words = None
    if "text" in asked:
        words, refused = _schedule_words(asked)
        if refused:
            return refused
    for _ in range(3):
        now = _sched_now()
        zone = _person_zone()
        with _lock:
            box, s = _schedule_named(q)
            if box is None:
                return s
            if s["kind"] == "after":
                return _run_state_request(_followup_edit, box, s, asked, words, now, zone, _history_actor(q, box))
            if asked.keys() & set(FOLLOWUP_FIELDS):
                return 400, {"error": f"after and latest belong to a follow-up, and {s['id']} is a reminder"}
            seen = json.loads(json.dumps(s))
        _sched_rebase(seen, zone)
        try:
            change = _schedule_change(seen, asked, now, _sched_zone(zone))
        except ValueError as refused:
            return 400, {"error": str(refused)}
        answer = _run_state_request(_schedule_apply, q, seen, change, words, zone, now, asked)
        if answer is not None:
            return answer
    return 409, {"error": "the schedule kept changing while this edit was worked out: send the edit again"}


def _schedule_change(s: dict, asked: dict, now: float, tz) -> dict:
    """An edit worked out against a schedule (a copy, in the person's zone):
    its until and count, and a new plan when at or every changed. A
    ValueError says why not."""
    until = s.get("until") if _a_time(s.get("until")) else None
    count = s.get("count") if type(s.get("count")) is int else None
    if "until" in asked:
        until = None if asked["until"] is None else _sched_read_until(asked["until"], tz)
    if "count" in asked:
        count = None if asked["count"] is None else _sched_read_count(asked["count"])
    if "at" in asked or "every" in asked:
        start = s.get("start") if _a_time(s.get("start")) and s["start"] > now else None
        fixed = bool(s.get("fixed"))
        if "at" in asked:
            start = None if asked["at"] is None else _sched_read_at(asked["at"], now, tz)
            fixed = asked["at"] is not None and _sched_has_offset(asked["at"])
        every = asked["every"] if "every" in asked else None if s["kind"] == "once" else _sched_said_back(s)
        if every is not None and not isinstance(every, str):
            raise ValueError(SCHEDULE_EVERY_WORDS)
        return {"plan": _sched_plan(start, every, until, count, now, tz, fixed)}
    if until is not None or count is not None:
        if s["kind"] == "once":
            raise ValueError('until and count end a repeat, so they go with "every"')
        if until is not None and count is not None:
            raise ValueError("give until or count, not both: set the other to null")
        if until is not None and until < s["next"]:
            raise ValueError(f"until is before its next time, {_sched_iso(s['next'], tz)}: "
                             "cancel it to end it now")
        if until is not None:
            _sched_in_reach(until, now, "until")
        if count is not None and count <= _sched_int(s, "runs"):
            raise ValueError(f"count {count} is not more than the {_sched_int(s, 'runs')} times gone already: "
                             "cancel it to end it now")
    return {"plan": None, "until": until, "count": count}


def _schedule_apply(q: Query, seen: dict, change: dict, words, zone, now: float, asked: dict):
    """Keep an edit worked out by _post_schedule_edit, under the board's lock,
    when the schedule is still the one it was worked out from; None when it
    changed meanwhile."""
    box, s = _schedule_named(q)
    if box is None:
        return s
    _schedules_follow(zone)
    if json.loads(json.dumps(s)) != seen:
        return None
    before = _history_record(box, s)
    if words is not None:
        s["text"] = words
    plan = change["plan"]
    until, count = (plan["until"], plan["count"]) if plan else (change["until"], change["count"])
    if plan:
        s.update(kind=plan["kind"], said=plan["said"], start=plan["start"], next=plan["first"], runs=0)
        if zone:
            s["zone"] = zone
        if plan["rule"]:
            s["rule"], s["anchor"] = plan["rule"], plan["first"]
        else:
            s.pop("rule", None)
            s.pop("anchor", None)
        if plan["fixed"]:
            s["fixed"] = True
        else:
            s.pop("fixed", None)
        s.pop("skipping", None)
        s.pop("missing", None)
        s.pop("snoozeOnly", None)
    for name, value in (("until", until), ("count", count)):
        if value is None:
            s.pop(name, None)
        else:
            s[name] = value
    _history("changed", "edited", box, s, actor=_history_actor(q, box), ts=now, fields=sorted(asked),
             before=before)
    _save()
    _info("schedule", box["id"], outcome="edited", id=s["id"], fields=",".join(sorted(asked)))
    return 200, {"ok": True, "id": s["id"], "next": _sched_iso(s["next"], _sched_tz(s)), "edited": True,
                 **_schedule_answer(s, now)}


def _reminder_meta(s: dict, due: float, now: float, skipped: int, missed: int, nxt, snoozed=None) -> dict:
    """What a reminder's post carries beside its words, for the agent handed
    it (reminder_messages in /wait): which reminder, when it was due, how late
    it went off in seconds, how many of its times went unposted since its last
    post (skipped while that post waited, missed while the board was off), its
    repeat as given and in words, its end, its next time or that this was its
    last, its zone, who set it and when, and for a post a snooze put off,
    snoozed: the time it was first due, and when and by whom it was snoozed
    (null for any other post)."""
    tz = _sched_tz(s)
    meta = {"id": s["id"], "due": _sched_iso(due, tz), "late": max(0, round(now - due)),
            "skipped": skipped, "missed": missed}
    if s["kind"] == "every":
        meta["every"] = _sched_said_back(s)
        meta["words"] = _sched_rule_words(s["rule"])
        if _a_time(s.get("until")):
            meta["until"] = _sched_iso(s["until"], tz)
        if type(s.get("count")) is int:
            meta["left"] = _sched_left(s) if nxt is not None else 0
    else:
        meta["once"] = True
    meta["next"] = _sched_iso(nxt, tz) if nxt is not None else None
    meta["last"] = nxt is None
    meta["zone"] = s.get("zone") or _machine_zone()
    meta["by"] = s.get("by") if isinstance(s.get("by"), str) else ""
    meta["made"] = _sched_iso(s["made"], tz) if _a_time(s.get("made")) else None
    meta["snoozed"] = _snooze_out(snoozed, tz, False) if snoozed else None
    return meta


def _reminder_head(s: dict, due: float, now: float, skipped: int, missed: int, nxt, snoozed=None) -> str:
    """The line the board writes about a reminder that went off, handed to
    the agent beside its words (line in reminder_messages): which reminder,
    when it was due, how late, what it was snoozed from, what went unposted,
    and its repeat."""
    tz = _sched_tz(s)
    bits = [f"Reminder {s['id']}, due {_sched_when(due, tz, now)}"]
    if snoozed:
        bits.append(f"snoozed from {_sched_when(snoozed['from'], tz, now)}")
    if now - due > SCHEDULE_LATE:
        bits.append(f"went off {_sched_span(now - due)} late")
    if skipped:
        bits.append(f"skipped {_sched_times_word(skipped)} while the last one waited for an answer")
    if missed:
        bits.append(f"missed {_sched_times_word(missed)} while the board was off")
    line = ", ".join(bits) + "."
    if s.get("snoozeOnly") == "repeat":
        return line + " Its repeat has ended."
    if s["kind"] == "once":
        return line + " It does not repeat."
    if nxt is None:
        return line + f" Repeats {_sched_rule_words(s['rule'])}; that was the last time."
    return (line + f" Repeats {_sched_rule_words(s['rule'])}{_sched_end_words(s, tz, now)}, "
            f"next {_sched_when(nxt, tz, now)}.")


def _reminder_deliver(box: dict, s: dict, line: str, meta: dict, now: float,
                      ends: str = "", ended_by: str = HISTORY_BOARD) -> None:
    """A reminder going off: its post joins the card's reminder queue, for the
    card's agent and never on the card (see scheduled messages), the card goes
    in its lane's queue, the transcript keeps a row of the reminder kind, and
    the history an event, with the reminder's end after it when this was its
    last (ends, and who ended it), all in one save. Callers hold _lock and
    have moved the schedule on."""
    bid = box["id"]
    mid = _state["next_mid"]
    _state["next_mid"] += 1
    post = {"mid": mid, "id": s["id"], "text": s["text"], "line": line, "ts": time.time(), "reminder": meta}
    box.setdefault("reminder_pending", []).append(post)
    if bid not in _state["inbox"] and _state["busy"].get(box.get("owner", "facilitator")) != bid:
        _state["inbox"].append(bid)
    _log("reminder", bid, s["text"], line=line, reminder=meta, mid=mid)
    _history("fired", "late" if meta.get("late", 0) > SCHEDULE_LATE else "on time", box, s, ts=now,
             details={**meta, "line": line, "mid": mid})
    if ends:
        _history("ended", ends, box, s, actor=ended_by, ts=now)
    _save()


def _schedule_fire(bid: str, sid: str, now: float) -> bool:
    """One due schedule goes off: its post is queued for the card's agent
    (_reminder_deliver) and the schedule moves on, in one save. True when it
    went off. A repeat whose last post still waits unanswered is moved on
    without one, the time counted as skipped. Callers hold _lock; a save that
    fails puts the board back with nothing queued and the schedule still due,
    so the next look tries again."""
    box = _box(bid)
    s = next((x for x in _card_schedules(box) if x["id"] == sid), None) if box else None
    if s is None or s.get("paused"):
        return False
    if s["kind"] == "after":
        return _followup_fire(box, s, now)
    snooze = _sched_snooze(s)
    if snooze is not None and snooze["at"] <= now:
        return _snooze_fire(box, s, snooze, now)
    if s["next"] > now:
        return False
    due = s["next"]
    if s["kind"] == "every" and _sched_unanswered(box, s):
        nxt, wall, over = _sched_advance(s, due, now)
        _sched_add(s, "runs", 1 + over)
        _sched_add(s, "skipped", 1)
        _sched_add(s, "skipping", 1)
        if over:
            _sched_add(s, "missed", over)
            _sched_add(s, "missing", over)
        if nxt is None:
            _drop_schedule(box, s)
        else:
            _sched_move(s, nxt, wall)
        _history("fired", "skipped", box, s, ts=now, due=_sched_iso(due, _sched_tz(s)), waiting=s.get("lastMid"))
        if over:
            _history("fired", "missed", box, s, ts=now, count=over, after=_sched_iso(due, _sched_tz(s)))
        if nxt is None:
            _history("ended", "ran out", box, s, ts=now)
        _save()
        _info("schedule", bid, outcome="skipped", id=sid, ended=nxt is None or None)
        return False
    skipped, missed, nxt, over = _sched_int(s, "skipping"), _sched_int(s, "missing"), None, 0
    if s["kind"] == "once":
        _drop_schedule(box, s)
    else:
        nxt, wall, over = _sched_advance(s, due, now)
        _sched_add(s, "runs", 1 + over)
        missed += over
        if over or now - due > SCHEDULE_LATE:
            _sched_add(s, "missed", over + (1 if now - due > SCHEDULE_LATE else 0))
        s.pop("skipping", None)
        s.pop("missing", None)
        s["last"], s["lastDue"] = now, due
        if nxt is None:
            _drop_schedule(box, s)
        else:
            _sched_move(s, nxt, wall)
            # the post about to be queued, which the next time looks for
            s["lastMid"] = _state["next_mid"]
    meta = _reminder_meta(s, due, now, skipped, missed, nxt)
    if over:
        # the times passed over between the one due and now, which never go off
        _history("fired", "missed", box, s, ts=now, count=over, after=_sched_iso(due, _sched_tz(s)))
    _reminder_deliver(box, s, _reminder_head(s, due, now, skipped, missed, nxt), meta, now,
                      ends="ran out" if nxt is None else "")
    _info("schedule", bid, outcome="posted", id=sid, repeat=s["kind"] == "every", late=round(now - due),
          missed=missed or None, skipped=skipped or None, last=s["kind"] == "every" and nxt is None or None)
    return True


def _snooze_fire(box: dict, s: dict, snooze: dict, now: float) -> bool:
    """A snoozed reminder goes off again, its line saying what it was snoozed
    from, in one save with the snooze let go. A repeat's own times stay as
    they were, and this post is the one its next time looks for; a schedule
    kept only for the snooze goes with it. Callers hold _lock."""
    bid, sid = box["id"], s["id"]
    s.pop("snooze", None)
    only = s.get("snoozeOnly")
    if only:
        _drop_schedule(box, s)
        nxt = None
    else:
        nxt = s["next"] if s["kind"] == "every" else None
        # the post about to be queued, which the next time looks for
        s["lastMid"] = _state["next_mid"]
    meta = _reminder_meta(s, snooze["at"], now, 0, 0, nxt, snooze)
    _reminder_deliver(box, s, _reminder_head(s, snooze["at"], now, 0, 0, nxt, snooze), meta, now,
                      ends="ran out" if only else "")
    _info("schedule", bid, outcome="posted", id=sid, snoozed=True, late=round(now - snooze["at"]))
    return True


def _schedule_tick(now: float | None = None) -> int:
    """One look at every schedule: each that is due posts, the earliest first.
    Answers how many posted. The board's thread calls it every
    SCHEDULE_CHECK_EVERY seconds and a test calls it with the time in hand."""
    now = _sched_now() if now is None else now
    zone = _person_zone()
    posted = 0
    with _lock:
        try:
            _schedules_follow(zone)
        except SaveFailed:
            return 0    # the disk refused; the next look tries again
        due = sorted((_sched_due_at(s), b["id"], s["id"]) for b in _state["boxes"]
                     for s in _card_schedules(b) if _sched_due_at(s) <= now and not s.get("paused"))
        for _, bid, sid in due:
            try:
                posted += _schedule_fire(bid, sid, now)
            except SaveFailed:
                break   # the disk refused; the next look tries again
    return posted


def _schedule_clock() -> None:
    """The schedules' thread, from the start until the stop: a look as the board
    starts, then one every SCHEDULE_CHECK_EVERY seconds. A look that fails is
    written down once for each kind of failure and the thread goes on. The wait
    is the board's own, so a Mac that slept looks as soon as it wakes and posts
    what went by, once."""
    said: set = set()
    while True:
        try:
            _schedule_tick()
        except Exception as error:
            if type(error).__name__ not in said:
                said.add(type(error).__name__)
                _error("schedule", outcome="failed", **_crash_fields(error))
        if _STOPPING.wait(SCHEDULE_CHECK_EVERY):
            return


def _post_timezone(q: Query, text: str):
    """{"timeZone": "<IANA name>"}: the zone the Mac's page or the phone's is
    in, sent as each opens and comes back to the front, kept as the profile's
    time_zone when it changed, and every reminder moves to it, keeping its local
    times (_schedules_follow). The most recent report wins, from whichever page
    sent it. Answered to a
    page on this Mac that names its own origin and to the signed-in phone, never
    to an agent."""
    if q.agent:
        return 403, {"error": "the board's pages report the time zone, not an agent"}
    if not ((q.local and q.same_origin) or q.gated):
        return 403, {"error": "origin refused"}
    try:
        asked = json.loads(text) if text else None
    except ValueError:
        asked = None
    name = asked.get("timeZone") if isinstance(asked, dict) and set(asked) == {"timeZone"} else None
    if _clean_time_zone(name) is None or _sched_zone(name) is None:
        return 400, {"error": "bad time zone"}
    with _profile_lock:
        rec = _profile_read()
        if rec["time_zone"] == name:
            return 200, {"ok": True, "timeZone": name, "changed": False}
        rec["time_zone"] = name
        _profile_write(rec)
    _info("timezone", outcome="changed", by="phone" if q.gated else "mac")
    # every schedule moves to it now, keeping its local times; taken after the
    # profile's lock is let go, never inside it
    try:
        _run_state_request(_schedules_follow, name)
    except SaveFailed:
        pass    # the zone is kept; the board's next look moves them
    return 200, {"ok": True, "timeZone": name, "changed": True}


# ---- follow-ups ------------------------------------------------------------------
# A follow-up is a schedule that waits on another card's work instead of a
# time: "when the ACP work is done, start the dots build". An agent sets it on
# the card it is to post on, with POST /schedule and the body {"text": ...,
# "after": the card whose work it waits on, "latest": a date and time}. It is
# kept with the card's schedules (kind "after"), so it is listed, counted
# toward their limits, paused, resumed, edited and cancelled as a reminder is,
# and its latest time follows the person's zone as a reminder's time does.
#
# It fires on a mark, not on a card's state or on git: closing a card says
# nothing about whether its work is finished, and a branch can carry other
# work or be merged late or never. The agent working the other card marks its
# work done when it is (POST /work-done?box=ID), and the card keeps the mark,
# workDone {ts, agent}, which GET /props reads. Every follow-up waiting on that
# card is readied in the same save as the mark and goes off at once on its own
# card as a reminder does (_reminder_deliver): handed to that card's agent in
# reminder_messages, its line saying it is a follow-up and what it waited on,
# with nothing put on the card, and the follow-up is let go. One that cannot go
# off at once (its card in the Bin, it paused, or the save refused) goes off at
# the board's next look that finds it free. A mark fires only what waits at
# that moment: one set later waits for the next mark, so marking again is
# harmless and a card that is worked on again can be waited on again.
#
# Its latest time is when the mark should have come by. Past it with no mark,
# it posts once that it is still waiting (overdue holds when) and goes on
# waiting, for the mark or a cancel; an edit to a new latest time is how it
# is told again. The other card deleted for good (from the Bin after its days
# there, or an empty card removed) readies it in that deletion's save, and it
# posts at the board's next look that the card was deleted, and is let go.
#
# A record is a once reminder's (id, kind "after", text, by, made, next, said,
# start, zone, fixed), next and start its latest time, plus after (the other
# card's id), overdue (when its still-waiting post went) and ready (the mark or
# the deletion came and its post is still to go: at, why "done" or "deleted",
# and the agent that marked it and the card's title then). A server's agent
# waits only on its own lane's cards; an agent on this Mac on any card.
FOLLOWUP_FIELDS = ("after", "latest")


def _followup_ready(s: dict) -> dict | None:
    """What fired a follow-up, while its post is still to go, or None while it
    waits (and for a record damaged on disk)."""
    ready = s.get("ready")
    ok = isinstance(ready, dict) and _a_time(ready.get("at")) and ready.get("why") in ("done", "deleted")
    return ready if ok else None


def _followup_due_at(s: dict) -> float:
    """When a follow-up next needs the board's look: at once when it fired,
    at its latest time while that is to come, and never once it has said it
    still waits, until the mark or the deletion comes."""
    ready = _followup_ready(s)
    if ready is not None:
        return ready["at"]
    return float("inf") if _a_time(s.get("overdue")) else s["next"]


def _followup_card(bid: str) -> dict | None:
    """The card a follow-up waits on, on the board or in the Bin, or None."""
    card = _box(bid)
    if card is None:
        entry = _binned(bid)
        card = entry["card"] if entry else None
    return card


def _work_done(card: dict) -> dict | None:
    """A card's work-done mark, {ts, agent}, or None for none or one damaged on disk."""
    mark = card.get("workDone")
    if not isinstance(mark, dict) or not _a_time(mark.get("ts")):
        return None
    return {"ts": mark["ts"], "agent": mark.get("agent") if isinstance(mark.get("agent"), str) else ""}


def _followup_seen(s: dict) -> dict:
    """A follow-up as a listing or an answer shows it: a copy, with the card
    it waits on as it is now, its title and its mark. Callers hold _lock."""
    card = _followup_card(s["after"])
    return {**s, "afterCard": {"title": card.get("title", "") if card else "",
                               "done": _work_done(card) if card else None}}


def _followup_out(s: dict, tz) -> dict:
    """The fields a follow-up has in a listing in place of a reminder's
    repeat: the card it waits on (its title and its last mark, read when
    _followup_seen made the copy), its latest time, when it said it still
    waits, and what fired it while its post is still to go. Its next is its
    latest time while that is to come, and null after."""
    seen = s.get("afterCard") if isinstance(s.get("afterCard"), dict) else {}
    done = seen.get("done")
    out = {"after": {"box": s["after"], "title": seen.get("title", ""),
                     "done": {"at": _sched_iso(done["ts"], tz), "agent": done["agent"]} if done else None},
           "latest": _sched_iso(s["next"], tz)}
    if _a_time(s.get("overdue")):
        out["overdue"] = _sched_iso(s["overdue"], tz)
    ready = _followup_ready(s)
    if ready is not None:
        out["ready"] = {"at": _sched_iso(ready["at"], tz), "why": ready["why"]}
    if _followup_due_at(s) != s["next"]:
        out["next"] = None
    return out


def _followup_latest(value, now: float, tz) -> float:
    """A follow-up's latest time as an agent named it, to come and within a
    year. A ValueError says why not."""
    latest = _sched_at(value, tz, "latest")
    if latest <= now:
        raise ValueError(f"latest is already past: it is {_sched_iso(now, tz)} and latest says {_sched_iso(latest, tz)}")
    if latest > now + SCHEDULE_LONGEST:
        raise ValueError("latest is more than a year away")
    return latest


def _post_followup(q: Query, bid: str, asked: dict, words: str):
    """Set a follow-up on card bid (see follow-ups), from a body POST
    /schedule has read: after and latest, and none of a reminder's times."""
    if asked.keys() & {"at", "every", "until", "count"}:
        return 400, {"error": "a follow-up waits on a card's work, not on a time: "
                              "give after and latest, without at, every, until or count"}
    after = asked.get("after")
    if not isinstance(after, str) or not after.strip():
        return 400, {"error": 'after is the id of the card whose work it waits on, like "m12"'}
    if asked.get("latest") is None:
        return 400, {"error": "latest is the date and time to say it is still waiting, "
                              "if that card's work is not marked done by then, like 2026-12-15T17:00"}
    now = _sched_now()
    zone = _person_zone()
    try:
        latest = _followup_latest(asked["latest"], now, _sched_zone(zone))
    except ValueError as refused:
        return 400, {"error": str(refused)}
    return _run_state_request(_followup_add, q, bid, after.strip(), words, latest,
                              _sched_has_offset(asked["latest"]), zone, now)


def _followup_add(q: Query, bid: str, after: str, words: str, latest: float, fixed: bool, zone, now: float):
    """Keep a follow-up, under the board's lock: the same request again is the
    one already kept. The card it waits on must be on the board, and in the
    asking server's own lane when one asks."""
    box = _box(bid)
    if box is None:
        return 400, {"error": f"no card {bid} on the board"}
    other = _box(after)
    if other is None:
        return 400, {"error": f"after names no card on the board: {after}"}
    if q.remote_lane is not None and other.get("owner", "facilitator") != q.remote_lane:
        return 403, {"error": "after names another project's card: an agent on a server "
                              "waits only on its own project's cards"}
    _schedules_follow(zone)
    held = _card_schedules(box)
    same = next((s for s in held if s["kind"] == "after" and s["after"] == after and s["text"] == words
                 and s.get("start") == latest and bool(s.get("fixed")) == fixed), None)
    if same is not None:
        return 200, {"ok": True, "id": same["id"], "next": _followup_next(same), "added": False,
                     **_schedule_answer(_followup_seen(same), now)}
    if len(held) >= SCHEDULE_PER_CARD:
        return 400, {"error": f"a card holds at most {SCHEDULE_PER_CARD} schedules: cancel one first"}
    if sum(len(_card_schedules(b)) for b in _state["boxes"]) >= SCHEDULE_PER_BOARD:
        return 400, {"error": f"the board holds at most {SCHEDULE_PER_BOARD} schedules: cancel some first"}
    sid = f"r{int(_state.get('next_schedule', 1))}"
    _state["next_schedule"] = int(_state.get("next_schedule", 1)) + 1
    agent = "".join(c for c in q.one("agent").strip() if c.isprintable())[:24] \
        or _agent_class(box.get("owner", "facilitator"))
    rec = {"id": sid, "kind": "after", "text": words, "by": agent, "made": now, "next": latest,
           "said": "", "start": latest, "zone": zone, "after": after}
    if fixed:
        rec["fixed"] = True
    _set_schedules(box, [*(box.get("schedules") or []), rec])
    _history("set", "", box, rec, actor=agent, ts=now)
    _save()
    _info("schedule", bid, outcome="set", id=sid, repeat=False, followUp=True)
    return 200, {"ok": True, "id": sid, "next": _followup_next(rec), "added": True,
                 **_schedule_answer(_followup_seen(rec), now)}


def _followup_next(s: dict) -> str | None:
    """A follow-up's next time as a set or an edit answers it: its latest
    while that is to come, else null."""
    return _sched_iso(s["next"], _sched_tz(s)) if _followup_due_at(s) == s["next"] else None


def _followup_edit(box: dict, s: dict, asked: dict, words, now: float, zone, actor: str = ""):
    """Change a follow-up's text or its latest time, keeping its id. A new
    latest time sets it to say again that it still waits, if the mark has not
    come by then. Callers hold _lock."""
    if asked.keys() - {"text", "latest"}:
        return 400, {"error": "a follow-up changes only its text and latest: "
                              "to wait on other work, cancel it and set another"}
    latest = None
    if "latest" in asked:
        try:
            latest = _followup_latest(asked["latest"], now, _sched_zone(zone))
        except ValueError as refused:
            return 400, {"error": str(refused)}
    _schedules_follow(zone)
    before = _history_record(box, s)
    if words is not None:
        s["text"] = words
    if latest is not None:
        s["next"] = s["start"] = latest
        if _sched_has_offset(asked["latest"]):
            s["fixed"] = True
        else:
            s.pop("fixed", None)
        s.pop("overdue", None)
    _history("changed", "edited", box, s, actor=actor, ts=now, fields=sorted(asked), before=before)
    _save()
    _info("schedule", box["id"], outcome="edited", id=s["id"], fields=",".join(sorted(asked)))
    return 200, {"ok": True, "id": s["id"], "next": _followup_next(s), "edited": True,
                 **_schedule_answer(_followup_seen(s), now)}


def _followups_on(bid: str) -> list:
    """Every follow-up still waiting on one card's work, on the board's cards
    and in the Bin, each with the card it is on. Callers hold _lock."""
    return [(card, s) for card in _state["boxes"] + [e["card"] for e in _bin_entries()]
            for s in _card_schedules(card)
            if s["kind"] == "after" and s["after"] == bid and _followup_ready(s) is None]


def _followups_orphaned(card: dict) -> None:
    """A card deleted for good: every follow-up waiting on its work is
    readied, to post at the board's next look that the card was deleted.
    Caller holds _lock and saves."""
    now = _sched_now()
    for _, s in _followups_on(card["id"]):
        s["ready"] = {"at": now, "why": "deleted", "title": card.get("title", "")}


def _post_work_done(q: Query, text: str):
    """The agent working a card marks its work finished (see follow-ups). The
    mark is kept on the card, and every follow-up waiting on the card is
    readied in the same save and posted at once. Answers {ok, box, workDone,
    posted, later}: posted the follow-ups that posted now, later those that
    post when they can (their card in the Bin, paused, or a save refused)."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    bid = q.one("box")
    if not bid:
        return 400, {"error": "name the card: box=ID"}
    now = _sched_now()
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": f"no card {bid} on the board"}
        agent = "".join(c for c in q.one("agent").strip() if c.isprintable())[:24] \
            or _agent_class(box.get("owner", "facilitator"))
        box["workDone"] = {"ts": now, "agent": agent}
        waiting = _followups_on(bid)
        for _, s in waiting:
            s["ready"] = {"at": now, "why": "done", "agent": agent, "title": box.get("title", "")}
        _log("workdone", bid, "", agent=agent)
        _save()
        _info("schedule", bid, outcome="workdone", followUps=len(waiting) or None)
        mark, posted = _work_done(box), []
        for card, s in waiting:
            try:
                if _box(card["id"]) is card and _schedule_fire(card["id"], s["id"], now):
                    posted.append(s["id"])
            except SaveFailed:
                break   # the mark is kept; the board's next look posts the rest
        return 200, {"ok": True, "box": bid, "workDone": mark, "posted": posted,
                     "later": [s["id"] for _, s in waiting if s["id"] not in posted]}


def _followup_head(s: dict, why: str, due: float, title: str, now: float) -> str:
    """The line the board writes about a follow-up that went off: that it is
    one, and what it waited on."""
    tz = _sched_tz(s)
    if why == "done":
        return f'Follow-up {s["id"]}: the work on "{title}" was marked done {_sched_when(due, tz, now)}.'
    if why == "deleted":
        return f'Follow-up {s["id"]}: "{title}" was deleted, so its work will not be marked done.'
    return (f'Follow-up {s["id"]}: still waiting on "{title}", whose work was not marked done by '
            f'{_sched_when(due, tz, now)}. It goes on waiting.')


def _followup_meta(s: dict, why: str, due: float, title: str, marked: str | None, now: float) -> dict:
    """What a follow-up's post carries for the agent handed it, in
    reminder_messages: a reminder's fields, and followUp (done, late or
    deleted), after (the card it waited on), markedBy and latest."""
    tz = _sched_tz(s)
    return {"id": s["id"], "due": _sched_iso(due, tz), "late": max(0, round(now - due)), "skipped": 0, "missed": 0,
            "followUp": why, "after": {"box": s["after"], "title": title}, "markedBy": marked,
            "latest": _sched_iso(s["next"], tz), "next": None, "last": why != "late",
            "zone": s.get("zone") or _machine_zone(), "by": s.get("by") if isinstance(s.get("by"), str) else "",
            "made": _sched_iso(s["made"], tz) if _a_time(s.get("made")) else None, "snoozed": None}


def _followup_fire(box: dict, s: dict, now: float) -> bool:
    """A follow-up that fired goes off, and is let go; or, its latest time gone
    by with no mark, it goes off once to say it still waits, and is kept. One
    save each, as a reminder's. Callers hold _lock."""
    ready = _followup_ready(s)
    if ready is None:
        if _a_time(s.get("overdue")) or s["next"] > now:
            return False
        s["overdue"] = now
        why, due = "late", s["next"]
        card = _followup_card(s["after"])
        title = card.get("title", "") if card else s["after"]
    else:
        _drop_schedule(box, s)
        why, due = ready["why"], ready["at"]
        title = ready.get("title") if isinstance(ready.get("title"), str) else s["after"]
    marked = ready.get("agent") if ready is not None and why == "done" else None
    meta = _followup_meta(s, why, due, title, marked if isinstance(marked, str) else None, now)
    bid = box["id"]
    _reminder_deliver(box, s, _followup_head(s, why, due, title, now), meta, now,
                      ends={"done": "work done", "deleted": "awaited card deleted"}.get(why, ""),
                      ended_by=marked if isinstance(marked, str) and marked else HISTORY_BOARD)
    _info("schedule", bid, outcome="posted", id=s["id"], repeat=False, followUp=why, late=round(now - due))
    return True


# ---- reminder history -------------------------------------------------------------
# Every event of every reminder and follow-up is kept for good in the board's
# own database (board_db.py, board.sqlite beside state.json), one row each:
# set; fired, on time, late, skipped (a repeat's time passed by while its last
# post waited) or missed (times passed over while the board was off or the Mac
# slept); answered (the agent's reply to the claim that handed its post
# over); changed, edited, paused, resumed or snoozed; and ended, ran out,
# cancelled, work done or awaited card deleted (a follow-up), or card deleted
# (its own card deleted for good). Each row has the reminder as it stood then
# (as GET /schedules shows it), its card and that card's lane, when, who acted
# (the agent's name, or "board" for the board's own clock) and what the event
# alone says. The live reminders stay on their cards; this only records.
#
# A row is noted under the lock beside the change it records (_history) and
# written once the save that makes the change has landed (_commit_side_effects),
# so a change the board took back leaves no row and a row never stands for a
# change the board does not have. An agent reads a card's or a lane's rows,
# newest first, with GET /schedules/history.
#
# The record starts complete: as the board starts, the first time it opens the
# file, it writes in once what it kept before the file (_history_backfill): an
# event for each reminder and follow-up post in the transcript, read from the
# line the board wrote over it, and a set event for each one waiting on a card
# now. The file's meta key backfill says it was done, so a restart does not do
# it again.
_history_conn = None        # (path, connection) of the file beside the state file, under _lock
HISTORY_OLD_LINE = re.compile(r"(Reminder|Follow-up) (r[0-9]+)\b")
HISTORY_OLD_TIMES = r"(once|twice|[0-9]+ times)"


def _history_path() -> Path:
    return STATE_PATH.with_name(board_db.NAME)


def _history_db():
    """The board's connection to the file beside its state file, opened on
    first use. Callers hold _lock."""
    global _history_conn
    path = _history_path()
    if _history_conn is not None and _history_conn[0] == path:
        return _history_conn[1]
    if _history_conn is not None:
        try:
            _history_conn[1].close()
        except Exception:
            pass
        _history_conn = None
    db = board_db.connect(path)
    _history_conn = (path, db)
    return db


def _history_write(rows: list) -> None:
    board_db.record(_history_db(), rows)


def _history_record(box: dict, s: dict) -> dict:
    """A reminder as it stands, as GET /schedules shows it. Callers hold _lock."""
    return _schedule_out(_followup_seen(s) if s["kind"] == "after" else s, _sched_unanswered(box, s))


def _history_actor(q: Query, box: dict) -> str:
    """Who asked: the agent= name, as /schedule keeps it, or the lane's agent."""
    return ("".join(c for c in q.one("agent").strip() if c.isprintable())[:24]
            or _agent_class(box.get("owner", "facilitator")) or "agent")


def _history(event: str, outcome: str, box: dict, s: dict, actor: str = HISTORY_BOARD,
             ts: float | None = None, record: dict | None = None, details: dict | None = None,
             **more) -> None:
    """Note one event of reminder s on card box, to be written once the save
    that follows has landed (see reminder history): details, and more beside
    them, are what the event alone says. Callers hold _lock."""
    if board_db is None:
        return
    details = {**(details or {}), **more}
    _history_due.append({
        "ts": _sched_now() if ts is None else ts, "event": event, "outcome": outcome, "reminder": s["id"],
        "kind": s["kind"], "box": box["id"], "lane": box.get("owner", "facilitator"),
        "actor": actor or HISTORY_BOARD, "text": s["text"],
        "record": json.dumps(record if record is not None else _history_record(box, s)),
        "details": json.dumps(details), "source": "live"})


def _history_answered(box: dict, posts: list, actor: str) -> None:
    """The reminder and follow-up posts the agent's reply answered, the ones
    the claim it answers handed over: an answered event each, with the
    reminder as it stands when it is still on the card, else its id and words,
    and the post, when it was due, the line handed over and the reply. Callers
    hold _lock and save."""
    for post in posts:
        meta = post.get("reminder") if isinstance(post.get("reminder"), dict) else {}
        sid = str(post.get("id") or meta.get("id") or "")
        s = next((x for x in _card_schedules(box) if x["id"] == sid), None)
        record = None
        if s is None:
            s = {"id": sid, "text": post.get("text") if isinstance(post.get("text"), str) else "",
                 "kind": "after" if meta.get("followUp") else "every" if meta.get("every") else "once"}
            record = {"id": sid, "text": s["text"]}
        _history("answered", "", box, s, actor=actor, record=record, mid=post.get("mid"), due=meta.get("due"),
                 line=post.get("line", ""), reply=box.get("reply_id"))


def _history_gone_with(card: dict) -> None:
    """A card deleted for good: each reminder on it ends with it. Callers hold
    _lock and save."""
    for s in _card_schedules(card):
        _history("ended", "card deleted", card, s)


def _history_start() -> None:
    """The history as the board starts: the file opened, made when it is
    missing, and filled once with what the board kept before it. A file that
    cannot be opened is written down and the board runs on; the first event
    tries again. Callers hold _lock."""
    if board_db is None:
        return
    try:
        added = _history_backfill(_history_db())
    except Exception as e:
        _error("historyfail", step="start", reason=getattr(e, "strerror", None) or type(e).__name__)
        return
    if added is not None:
        _info("history", outcome="backfill", events=added)


def _history_old_times(line: str, word: str) -> int:
    found = re.search(rf"{word} {HISTORY_OLD_TIMES}", line)
    if not found:
        return 0
    said = found[1]
    return 1 if said == "once" else 2 if said == "twice" else int(said.split()[0])


def _history_old_post(e: dict, cards: dict) -> list:
    """The events one reminder or follow-up post kept in the transcript by a
    board from before the history stands for, read from the line the board
    wrote over its words: the times skipped and missed that its line counts,
    then the post itself, on time or late. Each carries its card's lane when
    the card is still kept, and the end its line tells as ending."""
    text = e.get("text") if isinstance(e.get("text"), str) else ""
    line, gap, words = text.partition("\n\n")
    found = HISTORY_OLD_LINE.match(line)
    if not found or not isinstance(e.get("box"), str) or not _a_time(e.get("ts")):
        return []
    follow, rid, ts = found[1] == "Follow-up", found[2], float(e["ts"])
    card = cards.get(e["box"])
    s = {"id": rid, "text": words if gap else text,
         "kind": "after" if follow else "every" if (" Repeats " in line or "Its repeat has ended." in line) else "once"}
    box = {"id": e["box"], "owner": card.get("owner", "facilitator") if card else ""}
    record = {"id": rid, "text": s["text"]}
    details = {"line": line}
    if follow:
        why = "done" if " was marked done " in line else "deleted" if " was deleted, " in line else "late"
        details["followUp"] = why
        ends = {"done": "work done", "deleted": "awaited card deleted"}.get(why)
    else:
        ends = "ran out" if (line.endswith(" It does not repeat.") or line.endswith(" Its repeat has ended.")
                             or line.endswith("; that was the last time.")) else None
        details["snoozed"] = ", snoozed from " in line
    late = re.search(r", posted (.+?) late", line)
    rows = []
    for outcome in ("skipped", "missed"):
        count = _history_old_times(line, outcome)
        if count:
            rows.append(("fired", outcome, {"count": count, "line": line}))
    rows.append(("fired", "late" if late else "on time", {**details, **({"late": late[1]} if late else {})}))
    out = []
    for event, outcome, said in rows:
        out.append({"ts": ts, "event": event, "outcome": outcome, "reminder": rid, "kind": s["kind"],
                    "box": box["id"], "lane": box["owner"], "actor": HISTORY_BOARD, "text": s["text"],
                    "record": json.dumps(record), "details": json.dumps(said), "source": "backfill"})
    return [(out, ends)]


def _history_backfill(db) -> int | None:
    """Write into a history file that has never been filled what the board
    kept before it (see reminder history), once: the events of each reminder
    and follow-up post in the transcript, from the agent "reminder", with an
    ended event after the last post of one that is no longer on its card when
    its line said that was its end; and a set event, with a paused or snoozed
    one after it, for each reminder on a card now (on the board or in the Bin)
    that the file holds nothing of. All in time order, in one transaction with
    the mark that it was done. Answers how many it wrote, or None when the
    file was filled before. Callers hold _lock."""
    if board_db.get_meta(db, "backfill") is not None:
        return None
    cards = {b["id"]: b for b in _state["boxes"]}
    for entry in _bin_entries():
        cards.setdefault(entry["card"]["id"], entry["card"])
    live = {(cid, s["id"]) for cid, card in cards.items() for s in _card_schedules(card)}
    posts = []      # (events of one post, the end its line tells), in the transcript's order
    try:
        with TRANSCRIPT_PATH.open(errors="replace") as f:
            for raw in f:
                if f'"{SCHEDULE_SENDER}"' not in raw:
                    continue
                try:
                    e = json.loads(raw)
                except ValueError:
                    continue
                if (isinstance(e, dict) and e.get("kind") == "user" and e.get("by") == "agent"
                        and e.get("agent") == SCHEDULE_SENDER):
                    posts.extend(_history_old_post(e, cards))
    except FileNotFoundError:
        pass
    last = {}
    for i, (events, _ends) in enumerate(posts):
        last[(events[-1]["box"], events[-1]["reminder"])] = i
    rows = []
    for i, (events, ends) in enumerate(posts):
        rows.extend(events)
        key = (events[-1]["box"], events[-1]["reminder"])
        if ends and last[key] == i and key not in live:
            rows.append({**events[-1], "event": "ended", "outcome": ends, "details": json.dumps({})})
    for cid, card in cards.items():
        for s in _card_schedules(card):
            if board_db.known(db, s["id"], cid):
                continue
            record = _history_record(card, s)
            noted = [("set", "", s.get("made"), s.get("by"), {})]
            if s.get("paused"):
                noted.append(("changed", "paused", s.get("pausedAt"), "", {}))
            snooze = _sched_snooze(s)
            if snooze is not None:
                noted.append(("changed", "snoozed", snooze["made"], snooze.get("by"),
                              {"snooze": _snooze_out(snooze, _sched_tz(s))}))
            for event, outcome, when, actor, said in noted:
                rows.append({"ts": float(when) if _a_time(when) else 0.0, "event": event, "outcome": outcome,
                             "reminder": s["id"], "kind": s["kind"], "box": cid,
                             "lane": card.get("owner", "facilitator"),
                             "actor": actor if isinstance(actor, str) and actor else "agent", "text": s["text"],
                             "record": json.dumps(record), "details": json.dumps(said), "source": "backfill"})
    rows.sort(key=lambda row: row["ts"])
    board_db.record(db, rows, meta={"backfill": json.dumps({"at": time.time(), "events": len(rows)})})
    return len(rows)


def _post_ack(q: Query, text: str):
    # the other half of the hand-off: the token /wait handed out
    # comes back here and the provisional claim becomes a real one.
    # Nothing else about the claim changes, so a confirmed claim is
    # exactly what /fresh, /reply and the steal-back always saw
    ow = q.one("owner", "facilitator")
    if ow not in OWNERS:
        return 400, {"error": "unknown owner"}
    token = q.one("token")
    with _lock:
        rec = _state.get("ack", {}).get(ow)
        if not token or not rec or rec.get("token") != token:
            return 409, {"error": "unknown or stale token"}
        if rec.get("confirmed"):
            # idempotent: a resent ack is the same ack, never a 409
            return 200, {"ok": True, "box": rec["box"]}
        if _state["busy"].get(ow) != rec.get("box"):
            # the claim this token names is already over: released by
            # the 90 second clock, stolen back, replied to or dismissed
            return 409, {"error": "claim no longer held"}
        rec["confirmed"] = True
        _debug("ackok", rec["box"], owner=_owner_word(ow), token=bool(token))
        _log("ack", rec["box"], f"{ow} confirmed delivery")
        _save()
        return 200, {"ok": True, "box": rec["box"]}


def _post_reply(q: Query, text: str):
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        if "quiet" in q:
            return 400, {"error": "quiet replies were removed; send progress as a normal /reply under /working"}
        # doing=1 is the agent keeping the card in Doing with this reply: the
        # section the person put it in (held for the moment the claim ends,
        # _filed) is let go. Only the literal 1 counts, and any other value is
        # refused before anything is stored, so an agent never thinks it kept
        # a card it did not
        keep = False
        if "doing" in q:
            if q.one("doing") != "1":
                return 400, {"error": "doing is 1, to keep the card in Doing, or left out"}
            keep = bool(q.agent)
        # the summary strip is optional as of 20260821: the person had
        # the summary box taken off the card, so nothing displays it and
        # the agent no longer writes one. a ctx that is passed is still
        # stored and still size checked, so older callers keep working
        ctx = q.one("ctx").strip()
        if ctx and len(ctx.split()) > 50:
            # refused outright, never silently chopped
            return 400, {"error": "context strip over 50 words"}
        ow = box.get("owner", "facilitator")
        # a reply naming its claim by the receipt lands only while the lane holds
        # the card under that same claim: one sent again after its answer was
        # lost finds the claim gone (its first copy let it go), or a newer claim
        # in its place, and is refused before anything is stored
        claim = q.one("claim")
        if claim:
            rec = (_state.get("ack") or {}).get(ow) or {}
            if _state["busy"].get(ow) != bid or rec.get("box") != bid or rec.get("token") != claim:
                return 409, {"error": "the claim this reply was written for is no longer held", "held": False}
        # a reply the lane's operator posts with no claim, for work its agent
        # started that ended after the card's turn (agent_operator/cards.py,
        # post_result), names three conditions, each checked before anything is
        # stored. An operation id (op): a reply sent again under the same id,
        # after its answer was lost, answers as the first did and stores
        # nothing. The card's last reply as the operator last read it (last,
        # "" for none): another reply since, such as one the agent posted
        # itself, refuses it. idle=1: words of the person's, a widget message
        # or a reminder waiting on the card, or the lane holding it, refuse it,
        # since the reply never saw them. A reply under an operation id is
        # answered with the id of the reply it made (replyId) and of the card's
        # last reply before it (after, "" for none), a replay as the first was,
        # so the operator tells its own posts on the card from anyone else's
        # (agent_operator/lanes.py, _own_ref)
        op = q.one("op")
        if op and not _op_id_ok(op):
            return 400, {"error": "bad operation id"}
        fp = _fingerprint("reply", bid, text) if op else ""
        if op:
            found, _rec = _op_lookup(op, fp)
            if found == "mismatch":
                return 409, {"error": "operation id reused with a different payload"}
            if found == "same":
                return 200, {**((_rec or {}).get("result") or {"ok": True}), "replayed": True}
        last_values = parse_qs(q.raw, keep_blank_values=True).get("last")
        if last_values is not None and box.get("reply_id", "") != last_values[0]:
            return 409, {"error": "the card has had another reply since", "answered": True}
        if q.one("idle") == "1" and (_waiting(box) or _state["busy"].get(ow) == bid):
            return 409, {"error": "words wait on the card for its agent", "waiting": True}
        # The compact version is data, not punctuation inside the full
        # prose. keep_blank_values distinguishes an intentionally empty
        # small card from an omitted version, which mirrors the full one.
        short_values = parse_qs(q.raw, keep_blank_values=True).get("short")
        short = short_values[0].strip() if short_values is not None else None
        # a message typed in the small card gets a small answer back:
        # that card is a few lines tall and a long reply is unreadable
        # in it. The newest message the claim covers is the one being
        # answered, so that one decides. Refused outright like the
        # context strip above, never silently chopped
        held = _state["claimed"][ow] if _state["busy"][ow] == bid else []
        answering = next((m for m in box["pending"] if m["mid"] == held[-1]), None) if held else None
        if answering is not None and answering.get("via") in MINI_VIAS:
            words = len((text if short is None else short).split())
            if words > 100:
                return 400, {"error": f"small card reply over 100 words: {words} words"}
        # the cards the reply names by [[title]] in either of its versions, found
        # now and kept as {title: id} (see cards named in messages). a reply
        # that names none leaves no field on the card, and the next reply
        # replaces these either way. A title that names no card but is close to
        # one refuses the reply before anything is kept (see checked titles)
        versions = (text, text if short is None else short)
        refs = _card_refs(box, *versions)
        unsure = _unsure_titles(q, refs, *versions)
        if unsure:
            return 409, {"error": unsure}
        _last_wait[ow] = time.time()  # a reply proves that agent is alive too
        _set_reply_variants(box, text, short)
        if refs:
            box["reply_refs"] = refs
        else:
            box.pop("reply_refs", None)
        # a reply that says a failure (the operator's, for an agent that could not
        # start) names where it failed and the raw error: the pages show "Report to
        # developer" under it, which sends those with the reply's words (POST
        # /report). The next reply replaces it, as with the refs above
        report = q.one("report").strip()[:REPLY_REPORT_STEP] if q.agent else ""
        if report:
            box["reply_report"] = {"step": report, "error": q.one("error")[:REPLY_REPORT_ERROR]}
        else:
            box.pop("reply_report", None)
        box["replies"] += 1
        # and the count the history arrows walk, which the aggregate above
        # cannot be: it counts progress notes too. The card is showing this
        # reply now, so it is the page you are on rather than one behind you
        box["full_replies"] = box.get("full_replies", 0) + 1
        box["reply_kind"] = "agent"
        # The machine's sole answer move, taken once the claim is let
        # go below. While a working flag is live, the final turn waits in
        # deferred and is handed over when that work ends.
        now = time.time()
        box["agent_ts"] = now  # when the agent last replied
        box["ts"] = now
        if ctx:
            box["context"] = ctx
        # a claim that handed over a reminder that went off: the reply is what
        # the agent did about it, so a card resting in Done, Docked or Deferred
        # comes back to Doing for the person to see it (_to_doing). The claim
        # already brought it there when it turned the card green (_lit), and no
        # move takes a green card out (_green_move); a move the agent asked for
        # under the claim is made after the reply (_move_after). Any other
        # reply leaves the card where it is: one under a live flag keeps a
        # green the card already had, and one with no flag turns it yellow
        reminded = _state["busy"][ow] == bid and bool(box.get("reminder_held"))
        # the posts it handed over, which the release below takes off the
        # card's reminder queue: each answered, in the reminder history
        handed = set(box.get("reminder_held") or []) if reminded else set()
        settled = [m for m in box.get("reminder_pending") or [] if m.get("mid") in handed]
        _release_claim(box, for_answer=True)
        if reminded or keep:
            _to_doing(box)
        # What this reply answers, recorded with the reply itself. It is made of
        # the board's own claim identities and of nothing else: what the claim
        # in force at this moment handed over, which the release above has just
        # folded in, and what a note saved before /note was removed consumed.
        # A claim that was dismissed unanswered is in neither, so this reply
        # cannot inherit it; a message that arrived after the claim was handed
        # over by nothing and waits in the queue for a reply that is given it.
        # Every member is kept, however many there are.
        # The card starts from nothing again, so the next completed answer opens
        # its own association and no message is ever answered twice. A hand-over
        # this board has no record of records null here, which says unknown and
        # is not the same as a reply that was handed nothing.
        box["answered"] = _take_answered(box)
        followed = box.get("reply_id", "")
        box["reply_id"] = _next_reply_id(bid)
        # when this reply was completed. agent_ts above cannot mean that: on a
        # card saved with a note over its answer that stamp is the note's, and
        # this one is what lets a card opened later age the box over its answer
        # by the answer's own clock
        box["reply_ts"] = now
        # which agent this reply is from, as its class name: the one that took
        # the claim, or the lane's listener now when the reply came unclaimed.
        # a reply nobody named leaves the card as it was
        answerer = box.pop("claim_agent", None) or _agent_class(ow)
        if answerer:
            box["agent"] = answerer
        _history_answered(box, settled, answerer or "agent")
        if _flag_live(box):
            box["state"] = "deferred"
        else:
            _turn_to_you(box)
            box["state"] = _rest(box)
        # the row carries the same three facts, so an older page of the history
        # states what it answered and when it was completed exactly as the card
        # states them for the live one. they ride on the transcript row and not
        # on the log line, like the words themselves, since what was said is not
        # the log's business
        _log("agent", bid, text, reply_full=text,
             reply_short=box["reply_short"],
             reply_variants_version=REPLY_VARIANTS_VERSION,
             reply_id=box["reply_id"], reply_ts=now,
             answered=box["answered"], agent_kind=_agent_kind(answerer),
             **({"reply_refs": refs} if refs else {}))
        # the reply ended the claim: a move held on the card, the agent's, the
        # person's or the section the claim remembered, is made now, when no
        # working flag keeps the card green, unless the agent keeps it in Doing
        if keep:
            box.pop("move_after", None)
        _move_after(box)
        _link_refs(box, refs, q.one("agent").strip()[:24] or answerer or "", now, _card_ref_kinds(text, box["reply_short"]))
        answer = {"ok": True, "replyId": box["reply_id"], "after": followed} if op else {"ok": True}
        if keep:
            answer["doing"] = True
        if op:
            _op_commit(op, fp, "reply", bid, answer)
        _save()
        return 200, answer


def _to_doing(box: dict) -> None:
    """Bring a card back to Doing from Done, Docked or Deferred the way their
    own routes take it out (/done, /dock and /park with v=0): each flag that is
    on goes off with a row in the transcript (undone, undock, unpark), and the
    stamps keep step. A card in Doing is left as it is. Callers hold _lock and
    save."""
    moved = False
    for flag, event in (("done", "undone"), ("docked", "undock"), ("parked", "unpark")):
        if box.get(flag):
            box[flag] = False
            _log(event, box["id"], "")
            moved = True
    if moved:
        _stamp_rest(box, time.time())


def _post_release(q: Query, text: str):
    """The lane's agent lets its claim on the card go with nothing posted: an
    agent the operator runs ended its turn with no reply to post. What the
    claim handed over leaves the card unanswered, as on every way of letting a
    claim go but a reply (_release_claim), so the card is not handed out again
    for it; words that came after the claim stay, and put the card back in its
    lane's queue. The card lands where the landing rule puts it, as a dismissed
    card does: no reply is added, the turn does not pass to the reader and no
    phone is woken. claim, when given, is the claim's receipt, as on /reply:
    only that claim is let go. 409 (held false) when the lane holds no claim on
    the card, or not that one."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        ow = box.get("owner", "facilitator")
        rec = (_state.get("ack") or {}).get(ow) or {}
        claim = q.one("claim")
        if _state["busy"].get(ow) != bid or (claim and (rec.get("box") != bid or rec.get("token") != claim)):
            return 409, {"error": "the lane holds no such claim on this card", "held": False}
        _release_claim(box)
        _state["ack"][ow] = None
        box.pop("claim_agent", None)
        if not _flag_live(box):
            _handover(box)
            box["state"] = _rest(box)
        _last_wait[ow] = time.time()   # the lane's agent is alive, as a reply shows
        _log("release", bid, "")
        _move_after(box)   # the turn ended with no answer: a move it asked for is made
        _save()
        return 200, {"ok": True}


# ---- an agent that stopped unexpectedly ------------------------------------------------
# The lane's operator tells the board the moment it has confirmed that its agent's
# program stopped on its own while working on a card (its program exited, or its
# connection closed; a slow turn or a long silence never counts): POST /crash, by the
# card. The board keeps each agent's newest notice for CRASH_SHOWN (a later one for the
# same agent replaces the earlier, which it makes untrue), and the Mac board and the
# phone each show the oldest one they have not shown as a pop-up with OK and "Report
# to developer" (crashes on every reading). OK on either takes it off both (POST
# /crash/seen). Kept in memory only: a board restart drops them, and with it what
# it was about. The words are the board's: restartable says Facilitator is
# restarting the agent; otherwise the reason the operator names (why) and the one
# step that fixes it, by the agent (CRASH_WHY). The log line names the card and the
# kind, never a word of the notice.
CRASH_SHOWN = 900            # seconds a notice waits to be shown
CRASH_KEPT = 20              # notices kept at most, the newest
CRASH_BODY_MAX = 16384
_crashes: list = []          # newest last: {id, at, box, owner, restartable, text, report}
_crash_count = 0
# the approved words of the two pop-ups
CRASH_RESTARTING = ("Your agent for {project} stopped unexpectedly while working on \"{title}\". Facilitator is "
                    "restarting it, and it will pick up where it left off. You don't need to do anything.")
CRASH_STOPPED = "Your agent for {project} stopped and couldn't be restarted: {why}. {fix}"
CRASH_AGENTS = {"claude": "Claude Code", "codex": "Codex"}
# why an agent could not be restarted, and the one step that fixes it, by the operator's
# kind and the agent. "sign-in" for Claude Code is the approved example
CRASH_WHY = {
    ("sign-in", "claude"): ("Claude Code isn't signed in", "Sign in to Claude Code, and Facilitator will start it again."),
    ("sign-in", "codex"): ("Codex isn't signed in with ChatGPT",
                           "Sign in to Codex with ChatGPT, and Facilitator will start it again."),
    ("program", ""): ("{agent}'s program won't start",
                      "Send a new message on the card, and Facilitator will try to start it again."),
    ("download", ""): ("Facilitator couldn't download {agent}",
                       "Check your internet connection, then send a new message on the card."),
    ("limit", "claude"): ("your Claude plan's usage limit is reached",
                          "Send a new message on the card once the limit resets, and Facilitator will start it again."),
    ("limit", "codex"): ("your ChatGPT plan's usage limit is reached",
                         "Send a new message on the card once the limit resets, and Facilitator will start it again."),
    ("again", ""): ("it stopped a second time while working on \"{title}\"",
                    "Send a new message on the card, and Facilitator will start it again."),
    ("other", ""): ("{agent} couldn't be started again",
                    "Send a new message on the card, and Facilitator will try to start it again."),
}


def _lane_name(ow: str) -> str:
    """The project's name as the board shows it on the project's pill (labelOf in
    the pages): the last name of its folder, or the lane's own when it has none.
    Callers hold _lock."""
    parts = [part for part in (_lane_pwds().get(ow) or "").split("/") if part]
    return parts[-1] if parts else ow


def _crash_words(restartable: bool, why: str, agent: str, project: str, title: str) -> str:
    """The pop-up's words for a crash: the approved two, filled in."""
    if restartable:
        return CRASH_RESTARTING.format(project=project, title=title)
    found = CRASH_WHY.get((why, agent)) or CRASH_WHY.get((why, "")) or CRASH_WHY[("other", "")]
    name = CRASH_AGENTS.get(agent, "the agent")
    reason, fix = (part.format(agent=name, title=title) for part in found)
    return CRASH_STOPPED.format(project=project, why=reason, fix=fix)


def _post_crash(q: Query, text: str):
    """{"restartable": bool, "why": kind, "agent": "claude"|"codex", "error":
    the raw reason, "lines": the program's last lines}, by the card the agent
    was working on, from the lane's operator alone. Answers {ok, id}."""
    global _crash_count
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    try:
        rec = json.loads(text) if text else None
    except ValueError:
        rec = None
    if not isinstance(rec, dict) or not isinstance(rec.get("restartable"), bool) \
            or any(not isinstance(rec.get(k, ""), str) for k in ("why", "agent", "error")) \
            or not isinstance(rec.get("lines", ""), (str, list)):
        return 400, {"error": "bad request"}
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        ow = box.get("owner", "facilitator")
        title = (box.get("title") or "").strip() or "…"
        words = _crash_words(rec["restartable"], rec.get("why", ""), rec.get("agent", ""), _lane_name(ow), title)
        _crash_count += 1
        _crashes[:] = [c for c in _crashes if c["owner"] != ow]    # a later notice for the same agent replaces the earlier
        step = "agent stopped unexpectedly" if rec["restartable"] else f"agent could not be restarted ({rec.get('why') or 'other'})"
        _crashes.append({"id": _crash_count, "at": time.time(), "box": bid, "owner": ow,
                         "restartable": rec["restartable"], "text": words,
                         "report": {"step": f"{step}: {rec.get('agent') or 'agent'}", "reason": words,
                                    "error": rec.get("error", "")[:2000], "lines": rec.get("lines", "")}})
        del _crashes[:-CRASH_KEPT]
        _ring_quiet()
        crash_id = _crash_count
    _info("crash", bid, restartable=rec["restartable"], why=(rec.get("why") or "")[:20])
    return 200, {"ok": True, "id": crash_id}


def _post_crash_seen(q: Query, text: str):
    """A page's OK on a crash's pop-up: it is shown on no page again."""
    if not ((q.local and q.same_origin) or q.gated):
        return 403, {"error": "origin refused"}
    try:
        crash = int(q.one("id"))
    except ValueError:
        return 400, {"error": "bad id"}
    with _lock:
        _crashes[:] = [c for c in _crashes if c["id"] != crash]
        _ring_quiet()
    return 200, {"ok": True}


def _crash_reading() -> list:
    """The crash notices still to show, oldest first: id, the card, the project,
    whether the agent is being restarted, the pop-up's words and the report
    "Report to developer" sends. Callers hold _lock."""
    now = time.time()
    _crashes[:] = [c for c in _crashes if now - c["at"] < CRASH_SHOWN]
    return [{"id": c["id"], "box": c["box"], "owner": c["owner"], "restartable": c["restartable"],
             "text": c["text"], "report": dict(c["report"])} for c in _crashes]


def _post_agent_typing(q: Query, text: str):
    """The lane's agent is writing words on the card it holds: the operator
    says so while the words of the agent's message come in, at most once a
    second (lanes.py), and the readings name the card (agentTyping) until
    AGENT_TYPING_HOLD passes with no word more (_agent_typing_reading), which
    the Mac board and the phone draw as a turning symbol and a word under the
    person's last message. The pages hear of it at once (_ring_quiet). Nothing
    is saved, and the card's own state, its spinner and its green are not
    touched. claim is the receipt of the claim the words are for, as on
    /release. 409 (held false) when the lane holds no claim on the card, or not
    that one: what an agent still writing after its reply landed is told, and
    what a call that comes late, after the reply and a new claim on the card,
    is told."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    bid = q.one("box")
    claim = q.one("claim")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        ow = box.get("owner", "facilitator")
        if not _held_under(ow, bid, claim):
            return 409, {"error": "the lane holds no such claim on this card", "held": False}
        _agent_typing[ow] = (bid, claim, time.time())
        _ring_quiet()
        return 200, {"ok": True}


def _post_note_removed(q: Query, text: str):
    # notes were removed 2026-10-19: a note released the claim and started a
    # green heartbeat of its own without answering, so a card could sit green
    # with the reader's message still waiting under it. progress is a normal
    # /reply under /working now, which always answers what it was handed. an
    # agent still calling this is told so, and nothing on the board moves
    return 400, {"error": "notes were removed; send progress as a normal /reply under /working"}


def _post_done(q: Query, text: str):
    bid = q.one("box")
    try:
        order = _park_order_read(q)
    except ValueError:
        return 400, {"error": "bad done order"}
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        if _section_order_stale(box, order):
            return 200, {"ok": False, "stale": "superseded", **_section_fields(box)}
        want = q.one("v", "1") == "1"
        held = _green_move(q, box, "done" if want else None)
        if held:
            return held
        box["done"] = want
        if box["done"]:
            box["docked"] = False
            box["parked"] = False
            box["testing"] = False   # a done card is not awaiting a test
        _stamp_rest(box, time.time())
        _log("done" if box["done"] else "undone", bid, "")
        _save()
        return 200, {"ok": True}


def _post_doing(q: Query, text: str):
    """The lane's agent keeps a card in Doing: whatever section the person put
    it in, held for the moment its claim ends (move_after, by "filed" or
    "person", the claim's filed field) or already made, is let go, and a card in
    Done, Docked or Deferred comes back to Doing the way their own routes take
    it out (_to_doing). Under the claim or after the answer, with or without a
    reply: the one call that works on a server too, where /done and /dock are
    not the agent's. A page asks 403, since a page has the sun and the moves
    back; a card not on the board is 400. Answers {ok, doing: true, sections};
    a card already in Doing with nothing held changes nothing and says the
    same."""
    if not q.agent:
        return 403, {"error": AGENT_ONLY}
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        held = box.pop("move_after", None) is not None
        before = _section_of(box)
        _to_doing(box)
        if held or before:
            _log("keep", bid, "agent kept the card in Doing")
            _save()
        return 200, {"ok": True, "doing": True, **_section_fields(box)}


def _post_working(q: Query, text: str):
    # a job runs behind this card: green without a claim, so the
    # lane stays free, for as long as the lane's agent stays in
    # touch with the board (_lane_in_touch)
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        box["flag"] = q.one("v", "1") == "1"
        if box["flag"]:
            _green(box)
            # raised, even again or over its lane's claim, the flag brings the
            # card to Doing, and the agent has chosen to work on it: a move it
            # asked for while it held the card by its claim alone, and the
            # section the claim remembered, are let go (_green_move). The flag
            # keeps the card green from here, and the agent's move out of Doing
            # is refused until it is off. A move the person made is theirs and
            # waits for the flag to drop
            if (box.get("move_after") or {}).get("by") != "person":
                box.pop("move_after", None)
            _lit(box, False)
        # v=0 is one of the two ways out of green, so the sweep runs
        # right here and a deferred turn is handed over at once. v=1
        # raises the flag again, so a deferred card just keeps
        # waiting, which is what raising it again should mean. This
        # route saves once below, including anything this sweep moves.
        _sweep(persist=False)
        _log("working" if box["flag"] else "workdone", bid, "")
        _save()
        return 200, {"ok": True}


def _post_ping(q: Query, text: str):
    # the old per-card heartbeat, kept so an agent from before the
    # lane rule keeps working: the request is its lane's agent in
    # touch like any other (LANE_ROUTES), and the card is left as it is
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        return 200, {"ok": True, "bg": bool(box.get("flag"))}


def _post_testing(q: Query, text: str):
    # The ready-to-test marker: an explicit per-card flag the agent raises once a
    # delivered change is actually available for the reader to try, and lowers by
    # hand. v=1 marks, v=0 clears. Marking is refused unless the card is genuinely
    # awaiting the reader (see _await_reader_test), so the flag can never claim
    # that active, queued or done work is ready; clearing is always allowed. This
    # route touches only the flag: it adds no reply or history row, consumes no
    # claim, marks nothing seen and moves no card. The reader answering the card,
    # and the card being closed or marked done, lower the flag on their own paths.
    # The pages lower it here when the reader unfolds the ticket.
    bid = q.one("box")
    want = q.one("v", "1") == "1"
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        held = bool(box.get("testing", False))
        if want and not held and not _await_reader_test(box):
            # nothing changes: a card not awaiting the reader stays as it is, and
            # the caller is told why rather than left to guess
            return 409, {"error": "card is not awaiting the reader", "testing": held}
        if held == want:
            # already in the asked-for state: no revision and no notice
            return 200, {"ok": True, "testing": want, "unchanged": True}
        box["testing"] = want
        _log("testmark" if want else "testclear", bid, "")
        _save()
        return 200, {"ok": True, "testing": want}


# ---- the order of each page's own section commands ----------------------------
# Dock, park, done and close share a stream so a late request cannot undo a
# newer move to a different section. The _park names are retained for callers
# and tests that inspect the original ordering guard.
# A page can stop waiting for an answer; it cannot recall the request. An abort
# there drops the answer, not the bytes already on their way here. So a snooze
# the phone gave up on can still arrive after the unsnooze that replaced it,
# and absolute values applied in arrival order would leave the board holding
# the value that was undone. Only this side sees the arrivals, so only this side can
# refuse them.
#
# The contract. A page names its own command stream (sid) and numbers every
# attempt in it (seq), rising and never reused. This remembers, for a card and
# a stream TOGETHER, the highest place already judged from that stream, and
# refuses anything from that same stream at or below it: a command the page
# that sent it has already replaced.
#
# One fact per stream, not one per card, and that distinction is the whole of
# it. A single fact per card fails this sequence: page A place 2 unsnoozes;
# page B place 1 unsnoozes, which is B's first command and so is applied; then
# A's abandoned place 1 snooze arrives. It is obsolete inside A's own stream,
# but B had taken the card's only slot, so it was applied and the card snoozed
# itself again behind the reader. Keeping A's fact beside B's answers that with no
# comparison of clocks or of tap times between devices: both newer commands
# agree, and the last one is simply behind A's own high water mark.
#
# Identity: sid names one page load. It is not a person, a device or a card, it
# is never logged and never saved, and nothing else reads it.
# Lifetime: this process only, and a finite time within it. A restart begins
# with no facts at all, so a command that crosses a restart is ordered against
# nothing. What becomes of requests already in transit across a restart is not
# something this code establishes, and nothing here relies on it.
# Limits: a name is at most _PARK_ID_MAX characters of letters, digits, dash
# and underscore; a place is a whole number in range. Accepting a newer ordered
# command prunes pairs older than _PARK_ORDER_TTL seconds and removes the oldest
# pairs once more than _PARK_ORDER_MAX are held. A pair that has been
# forgotten orders nothing, which is exactly where this route began.
# The record is read and written only under _lock, with the board it belongs to.
#
# What it is not. It is not a receipt: it answers "is this obsolete", not "has
# this been done before", and it keeps no results to replay. It orders nothing
# BETWEEN pages: a command that is not obsolete within its own stream is
# applied, so two devices stay last writer wins, exactly as they were.
_PARK_ORDER: dict[tuple[str, str], dict] = {}   # (card, stream) -> place, when
_PARK_ORDER_TTL = 900.0
_PARK_ORDER_MAX = 1024
_PARK_ID_MAX = 64
_PARK_ID_CHARS = frozenset(
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")


def _park_order_read(q: Query):
    """The stream and place a section move names itself by, or None from a caller that
    names none. A pair half given or malformed raises instead: that is a broken
    caller rather than an older one, and saying so is better than guessing."""
    sid, seq = q.one("sid", ""), q.one("seq", "")
    if not sid and not seq:
        return None
    if not sid or not seq:
        raise ValueError("half an order")
    if len(sid) > _PARK_ID_MAX or not set(sid) <= _PARK_ID_CHARS:
        raise ValueError("stream name")
    place = int(seq)   # anything that is not a whole number raises here
    if not 0 <= place <= 2 ** 53:
        raise ValueError("place out of range")
    return sid, place


def _park_order_keep(bid: str, sid: str, place: int, now: float) -> None:
    """This stream's place for this card, kept beside whatever other streams
    hold for the same card, and the record kept small: pairs go on age first,
    then the oldest go when there are more of them than the limit."""
    _PARK_ORDER[(bid, sid)] = {"seq": place, "at": now}
    for old in [k for k, v in _PARK_ORDER.items() if now - v["at"] > _PARK_ORDER_TTL]:
        del _PARK_ORDER[old]
    while len(_PARK_ORDER) > _PARK_ORDER_MAX:
        del _PARK_ORDER[min(_PARK_ORDER, key=lambda k: _PARK_ORDER[k]["at"])]


def _section_fields(box: dict) -> dict:
    """The authoritative sections and times, including in a refused command."""
    return {"docked": box.get("docked", False), "parked": box.get("parked", False),
            "done": box["done"], "dockedTs": box.get("docked_ts", 0),
            "parkedTs": box.get("parked_ts", 0), "doneTs": box.get("done_ts", 0),
            "rev": _state.get("rev", 0)}


def _section_order_stale(box: dict, order) -> bool:
    """Judge and remember a move in its page's stream. Caller holds _lock."""
    if order is None:
        return False
    sid, place = order
    prior = _PARK_ORDER.get((box["id"], sid))
    if prior is not None and place <= prior["seq"]:
        return True
    # A message refusal still consumes the position: this page already sent it.
    _park_order_keep(box["id"], sid, place, time.time())
    return False


def _post_shelf(q: Query, flag: str, event: str):
    bid = q.one("box")
    want = q.one("v", "1") == "1"
    try:
        order = _park_order_read(q)
    except ValueError:
        return 400, {"error": f"bad {event} order"}
    # What docking or deferring was decided on: the board's own clock at the
    # tap, which the page can name because every reading carries the
    # board's time. A move that crossed one of the reader's messages on the way here
    # was decided before that message existed, and a card the reader has just written to
    # is not a card the reader is snoozing, so the board keeps what it has and says so
    # rather than burying the message under a defer.
    #
    # The guard is deliberately the narrowest one that answers that: only a
    # move into Docked or Deferred, only against the reader's own queued messages,
    # and only when a basis is given. Undock/unpark, an older page that sends no
    # basis and an agent's progress note all behave exactly as they always did, and
    # a basis that will not read as a number is no basis at all.
    try:
        basis = float(q.one("after", "") or 0)
    except ValueError:
        basis = 0.0
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        # the card as it stands, for any answer that keeps it that way
        kept = _section_fields(box)
        if _section_order_stale(box, order):
            return 200, {"ok": False, "stale": "superseded", **kept}
        # a move decided before a message arrived is judged first, so a green
        # card holds no move the message has overtaken (_green_move)
        if want and basis:
            newest = max((m.get("ts", 0) for m in box["pending"]), default=0)
            if newest > basis:
                # nothing was written and nothing is being retried: the page is
                # told plainly which state the card is actually in
                return 200, {"ok": False, "stale": "message", **kept}
        held = _green_move(q, box, ("deferred" if flag == "parked" else "docked") if want else None)
        if held:
            return held
        box[flag] = want
        if want:
            box["done"] = False
            box["parked" if flag == "docked" else "docked"] = False
        _stamp_rest(box, time.time())
        _log(event if want else "un" + event, bid, "")
        _save()
        return 200, {"ok": True, **_section_fields(box)}


def _post_park(q: Query, text: str):
    return _post_shelf(q, "parked", "park")


def _post_dock(q: Query, text: str):
    return _post_shelf(q, "docked", "dock")


def _post_worktree(q: Query, text: str):
    # the card's own worktree, held on the card and not guessed from
    # a text convention. empty means the lane's standing branch,
    # which is what the bar falls back to, so a card that has never
    # been moved carries nothing and still shows a true name
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        name = q.one("name")
        if name and name not in _lane_worktrees(box.get("owner", "facilitator"))["names"]:
            return 400, {"error": "unknown worktree"}
        box["worktree"] = name
        _log("worktree", bid, name)
        _save()
        return 200, {"ok": True}


def _post_context(q: Query, text: str):
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        if len(text.split()) > 50:
            return 400, {"error": "context strip over 50 words"}
        box["context"] = text  # agent-maintained; refused over 50 words
        _save()
        return 200, {"ok": True}


def _post_link(q: Query, text: str):
    # one card linked to a card it is related to, by id (see _card_links). the
    # same link made again is the one already kept, answered as it stands
    src, dst = q.one("from"), q.one("to")
    agent = q.one("agent").strip()[:24]
    if not src or not dst:
        return 400, {"error": "name both cards: from=ID&to=ID"}
    if src == dst:
        return 400, {"error": "a card cannot link to itself"}
    with _lock:
        for bid in (src, dst):
            if _box(bid) is None:
                return 400, {"error": f"no card {bid} on the board"}
        card = _box(src)
        kept = next((l for l in _card_links(card) if l["to"] == dst), None)
        if kept is not None:
            return 200, {"ok": True, "added": False, "from": src, **kept}
        made = _add_link(card, dst, agent, time.time())
        _save()
        return 200, {"ok": True, "added": True, "from": src, **made}


def _post_unlink(q: Query, text: str):
    # a link taken away; one that is not there is answered as already gone
    src, dst = q.one("from"), q.one("to")
    agent = q.one("agent").strip()[:24]
    if not src or not dst:
        return 400, {"error": "name both cards: from=ID&to=ID"}
    with _lock:
        card = _box(src)
        if card is None:
            return 400, {"error": f"no card {src} on the board"}
        links = _card_links(card)
        kept = [l for l in links if l["to"] != dst]
        if len(kept) == len(links):
            return 200, {"ok": True, "removed": False}
        _set_links(card, kept)
        _log("unlink", src, "", log_fields={"to": dst}, to=dst, agent=agent)
        _save()
        return 200, {"ok": True, "removed": True}


def _get_links(q: Query, _):
    """One card's links both ways: the cards it links to and the cards linking
    to it, each oldest link first, with the other card's title and section as
    they are now, and the link's kind (LINK_KINDS) on each that has one. A card
    in the Bin is in neither list until it is restored."""
    bid = q.one("box")
    with _lock:
        card = _box(bid)
        if card is None:
            return 400, {"error": f"no card {bid} on the board"}

        def row(other: dict, link: dict) -> dict:
            ts, kind = link.get("ts", 0), _link_kind(link)
            return {"id": other["id"], "title": other.get("title", ""),
                    "owner": other.get("owner", "facilitator"), "section": _section_name(other),
                    "ts": ts if isinstance(ts, (int, float)) else 0,
                    "agent": link.get("agent", ""), **({"kind": kind} if kind else {})}
        links = []
        for link in _card_links(card):
            other = _box(link["to"])
            if other is not None:
                links.append(row(other, link))
        back = sorted((row(other, link) for other in _state["boxes"] if other is not card
                       for link in _card_links(other) if link["to"] == bid),
                      key=lambda r: r["ts"])
        return 200, {"box": bid, "title": card.get("title", ""),
                     "links": links, "backlinks": back}


def _get_links_all(q: Query, _):
    """Every link on the board and every card at either end of one, in one
    reading, for the page that draws them: links oldest first, each {from, to,
    ts, agent} and a kind (LINK_KINDS) where the link has one, and the cards in board order, each with its properties as
    /props reads them, all under the lock. A link with a card in the Bin at
    either end is in no reading, as on /links, and comes back with a restore.
    now is the board's clock, for the page's today."""
    with _lock:
        board = {card["id"] for card in _state["boxes"]}
        links, touched = [], set()
        for card in _state["boxes"]:
            for link in _card_links(card):
                if link["to"] not in board:
                    continue
                ts, agent, kind = link.get("ts", 0), link.get("agent", ""), _link_kind(link)
                links.append({"from": card["id"], "to": link["to"], "ts": ts if _a_time(ts) else 0,
                              "agent": agent if isinstance(agent, str) else "",
                              **({"kind": kind} if kind else {})})
                touched.update((card["id"], link["to"]))
        cards = []
        for card in _state["boxes"]:
            if card["id"] not in touched:
                continue
            made, changed = _card_times(card)
            cards.append({"id": card["id"], "title": card.get("title", ""),
                          "owner": card.get("owner", "facilitator"), "section": _section_name(card),
                          "made": made, "changed": changed,
                          **{name: _card_prop(card, name) for name in CARD_PROPS}, "workDone": _work_done(card)})
        now = time.time()
    links.sort(key=lambda link: link["ts"])   # stable, so a tie keeps board order
    return 200, {"now": now, "cards": cards, "links": links}


def _get_props(q: Query, _):
    """One card's properties (see card properties), all read from the card
    under the lock. A card in the Bin has none to read until it is restored,
    as with its links."""
    bid = q.one("box")
    if not bid:
        return 400, {"error": "name the card: box=ID"}
    with _lock:
        card = _box(bid)
        if card is None:
            return 400, {"error": f"no card {bid} on the board"}
        made, changed = _card_times(card)
        return 200, {"id": bid, "title": card.get("title", ""),
                     "owner": card.get("owner", "facilitator"), "section": _section_name(card),
                     "made": made, "changed": changed,
                     **{name: _card_prop(card, name) for name in CARD_PROPS}, "workDone": _work_done(card)}


def _post_props(q: Query, text: str):
    # a card's branch or status set by the agent working it, or cleared by an
    # empty one (see card properties). one that already holds the asked-for
    # value is kept as it stands, with its own time and agent
    bid = q.one("box")
    agent = q.one("agent").strip()[:24]
    # an empty value clears, so a blank one is told apart from none given
    given = parse_qs(q.raw, keep_blank_values=True)
    asked = {name: given[name][0].strip() for name in CARD_PROPS if name in given}
    if not bid:
        return 400, {"error": "name the card: box=ID"}
    if not asked:
        return 400, {"error": "name a property: branch=NAME or status=TEXT, empty to clear it"}
    for name, value in asked.items():
        if len(value) > PROP_MAX:
            return 400, {"error": f"a {name} is at most {PROP_MAX} characters"}
        if any(ord(c) < 32 or ord(c) == 127 for c in value):
            return 400, {"error": f"a {name} is one line of plain text"}
    with _lock:
        card = _box(bid)
        if card is None:
            return 400, {"error": f"no card {bid} on the board"}
        saved = False
        for name, value in asked.items():
            kept = _card_prop(card, name)
            if (kept["value"] if kept else "") == value:
                continue
            if value:
                card[name] = {"value": value, "ts": time.time(), "agent": agent}
            else:
                card.pop(name, None)
            _log(name, bid, "", log_fields={"action": "set" if value else "clear"},
                 agent=agent, **{name: value})
            saved = True
        if saved:
            _save()
        return 200, {"ok": True, "saved": saved, "id": bid,
                     **{name: _card_prop(card, name) for name in CARD_PROPS}}


def _omni_number(title: str) -> int | None:
    """The title is the whole v0 Omni contract; cards keep normal ids/state."""
    match = OMNI_TITLE_RE.fullmatch(title or "")
    if not match:
        return None
    number = int(match.group(1))
    return number if number <= OMNI_MAX else None


def _omni_entry(text: str) -> bool:
    """Whether a typed title asks for an Omni ticket. Its first line, cut at
    80 characters the way a stored title is, is split on white space,
    lowercased and read as a set of words, and it asks only when that set is
    exactly {omni}, {omni, card} or {omni, ticket}, or one of the last two with
    one number, written N or #N. Order and repeats do not matter, so "ticket
    omni" asks too; any other word, a second number or a bare {omni, N} does not."""
    line = _OMNI_BREAK.split(text or "")[0][:80]
    words = {w for w in _OMNI_SPACE.split(line.lower()) if w}
    if "omni" not in words:
        return False
    words.discard("omni")
    kinds = numbers = 0
    for word in words:
        match = _OMNI_NUMBER.fullmatch(word)
        if word in ("card", "ticket"):
            kinds += 1
        elif match and int(match.group(1)) <= OMNI_MAX:
            numbers += 1
        else:
            return False
    return kinds <= 1 and numbers <= (1 if kinds else 0)


def _next_omni_number(owner: str) -> int:
    """Allocate within one lane while the caller holds _lock."""
    # a card in the Bin keeps its number, so one restored never shares it
    used = [_omni_number(b.get("title", "")) for b in _state["boxes"] + [e["card"] for e in _bin_entries()]
            if b.get("owner", "facilitator") == owner]
    return max((number for number in used if number is not None), default=0) + 1


def _entered_title(owner: str, text: str) -> str:
    """Turn a title that asks for an Omni ticket (see _omni_entry) into the
    lane's next canonical one. A number typed with it is not honoured: the
    ticket takes the lane's highest number plus one, as every Omni ticket does."""
    title = (text or "").splitlines()[0][:80]
    if _omni_entry(title):
        return f"Omni Ticket #{_next_omni_number(owner)}"
    return title


def _create_box_record(owner: str, title: str, reply: str = "") -> dict:
    """Install one ordinary data-contract card; callers save and notify.
    reply is a starting reply, kept the way a seeded card's context is
    (_seed_state): the card shows it, and no agent has answered it."""
    # the card's number is made here: m plus the counter, and the pages show the
    # figure after the m (ticketNum in card-logic.js). quick notes attach by that
    # figure, so a change to the numbering has to be carried into the quick note
    # system as well: card-logic.js quickNoteRef and QUICK_NOTE_REF (the
    # "card N" / "cN" parser), quickNoteCard and quickNoteAttachStep; in this
    # file _post_quicknote_new and _post_quicknote_attach (the attach routes)
    # and _remove_empty_meta_box; parked/quick-note.js syncQuickNoteChip (the
    # note chip)
    bid_new = f"m{_state['next_bid']}"  # never reused, even after deletes
    _state["next_bid"] += 1
    # keep each meta section grouped: insert after its last same-lane meta box
    idx = max([i for i, b in enumerate(_state["boxes"])
               if b["bucket"] == "meta" and b.get("owner") == owner] or [-1]) + 1
    ws0 = (_state.get("workspaces", {}).get(owner) or [{}])[0].get("id")
    now = time.time()
    made = {
        "id": bid_new, "bucket": "meta", "title": title, "reply": reply,
        "reply_full": reply, "reply_short": reply,
        "pending": [], "done": False, "docked": False, "parked": False, "replies": 0,
        "full_replies": 0, "reply_kind": "",
        "state": "new", "flag": False,
        "ball": "me", "ts": now, "owner": owner,
        "ws": ws0, "task": None, "agent_ts": 0, "seen": 0, "testing": False,
        # its own made and changed times (see card properties); a create row
        # written for it moves both to that row's time
        "made": now, "changed": now,
    }
    _state["boxes"].insert(idx, made)
    return made


def _post_title(q: Query, text: str):
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None or (not text and box["title"]):
            return 400, {"error": "bad box or empty title"}
        # the title the card is leaving, kept with the ones it has had, since a
        # card's first title is not always on a row of its own (see checked titles)
        _note_title_row(_title_rows_now(), {"kind": "title", "box": bid, "text": box["title"]})
        if not text:
            # naming was abandoned: hand out a whimsical name no live
            # card is already wearing
            used = {b["title"] for b in _state["boxes"]}
            free = [n for n in FAIRY_NAMES if n not in used]
            box["title"] = random.choice(free or FAIRY_NAMES)
        else:
            box["title"] = _entered_title(box.get("owner", "facilitator"), text)
        _log("title", bid, box["title"])
        _connect_waiting(box)
        _save()
        return 200, {"ok": True, "title": box["title"]}


# what made a card, as the create line in the log says it: one short word or a few
# joined by commas, in the plain characters the pages write them in. A page names
# its own part of the board and, for a request it kept and sent again, why and how
# late (src=phone-plus,resent=reload,after=95s,pressed=project,on=facilitator,moved=1).
# Project names never go in a line (_lane_label), so a page says "project" for one
CREATE_SRC = re.compile(r"[a-z0-9][a-z0-9=,._-]{0,119}")


def _create_source(q: Query) -> str:
    """Who asked for a new card, for its create line: "agent" for any request an
    agent sent, whatever it says of itself, what a page says in src= when that is
    plain, and "page" for a page that says nothing or something else."""
    if q.agent:
        return "agent"
    said = q.one("src")
    return said if CREATE_SRC.fullmatch(said) else "page"


def _post_create(q: Query, text: str):
    owner = q.one("owner", "facilitator")
    op = q.one("op")
    if op and not _op_id_ok(op):
        return 400, {"error": "bad operation id"}
    with _lock:
        fp = _fingerprint("create", owner, text) if op else ""
        if op:
            found, rec = _op_lookup(op, fp)
            if found == "mismatch":
                return 409, {"error": "operation id reused with a different payload"}
            if found == "same":
                made = _box(rec["result"].get("id", ""))
                return 200, {**rec["result"], "rev": _state.get("rev", 0), "replayed": True,
                             "card": _phone_box(made) if made else None}
        if owner not in OWNERS:
            return 400, {"error": "unknown owner"}
        # born nameless; a whimsical name lands only if naming is walked
        # away from (the empty-body /title call below)
        title = _entered_title(owner, text) if text else ""
        made = _create_box_record(owner, title)
        if not q.agent:
            made["by_hand"] = True   # a page asked, for the reader: /discard may remove it
        bid_new = made["id"]
        result = {"ok": True, "id": bid_new}
        if op:
            _op_commit(op, fp, "create", bid_new, result)
        # the row is queued and written by the save once the card is
        # installed, so a rolled-back save leaves none
        _log("create", bid_new, title,
             log_fields={"src": _create_source(q), **({"op": op} if INCIDENT_OP.fullmatch(op) else {})},
             **({"op": op} if op else {}))
        _connect_waiting(made)
        _save()
        # the card itself rides back, so a phone can draw it from this answer
        # instead of waiting for its next reading of the board
        return 200, {**result, "rev": _state["rev"], "card": _phone_box(made)}


# ---- folder trust ------------------------------------------------------------------
# A project can carry settings that run as the person: hooks and an env block in
# its .claude/settings.json, tool servers in its .mcp.json. Claude Code asks
# whether the person trusts a folder the first time it opens there, but an agent
# the board starts through ACP is never asked, and codex-acp marks its session
# folder trusted by itself. So the board asks instead, in its folder picker,
# with Claude Code's own words (folder-picker.js), when a folder is chosen for
# a new project and before that project's board opens, and keeps the answer.
# This Mac's operator starts an agent only in a folder the board trusts
# (_wanted_lanes, and lanes.py).
#
# The board's record is _state["trusted_folders"], beside its projects: one
# entry per folder, {dir, server (only for a folder on one of the person's
# servers), source, at}. source is "existing" for a lane's folder the board
# already had when it first ran with this (so nothing from before is asked
# again), "accepted" for a folder the person trusted in the picker, and
# "sample" for the sample project's folder the board made itself. A folder on
# this Mac is kept by its real path; a server's by the real path its link named.
# A folder on this Mac is also trusted when Claude Code's own record says so
# (_claude_trusts); that record is only ever read.
TRUST_SOURCES = ("existing", "accepted", "sample")
TRUSTED_KEPT = 5000                  # entries the record holds; past that the oldest accepted go
CLAUDE_TRUST_FLAG = "hasTrustDialogAccepted"
CLAUDE_CONFIG_MAX = 64 * 1024 * 1024     # bytes of Claude Code's record read at most
_claude_read: dict = {"key": None, "trusted": frozenset()}


def _trust_dir(server: str, folder: str) -> str:
    """How the record keeps a folder: a server's as its link named it, one on
    this Mac by its real path."""
    if server:
        return folder
    try:
        return os.path.realpath(folder)
    except (OSError, ValueError):
        return folder


def _trusted_by_board(server: str, folder: str) -> bool:
    """Whether the board's own record trusts the folder. Callers hold _lock."""
    want = _trust_dir(server, folder)
    return any(isinstance(e, dict) and e.get("dir") == want and (e.get("server") or "") == (server or "")
               for e in _state.get("trusted_folders") or ())


def _trust(server: str, folder: str, source: str) -> bool:
    """Record the folder as trusted; False when it already was. Callers hold
    _lock and save."""
    if _trusted_by_board(server, folder):
        return False
    kept = _state.setdefault("trusted_folders", [])
    entry = {"dir": _trust_dir(server, folder), "source": source, "at": round(time.time(), 3)}
    if server:
        entry["server"] = server
    kept.append(entry)
    while len(kept) > TRUSTED_KEPT:
        oldest = next((i for i, e in enumerate(kept) if e.get("source") == "accepted"), 0)
        del kept[oldest]
    return True


def _trust_existing() -> list:
    """The record a board starts with the first time it runs with folder trust:
    every lane's folder it has now, this Mac's and the servers', as existing."""
    out, seen, now = [], set(), round(time.time(), 3)
    servers = {p.get("id"): p.get("server") for p in _state.get("projects", []) if isinstance(p, dict)}
    for lane, folder in _lane_pwds().items():
        if not isinstance(folder, str) or not folder:
            continue
        server = servers.get(lane) or ""
        key = (server, _trust_dir(server, folder))
        if key in seen:
            continue
        seen.add(key)
        out.append({"dir": key[1], "source": "existing", "at": now, **({"server": server} if server else {})})
    return out


def _claude_config_file() -> Path:
    """Claude Code's own record of the folders a person trusts, the file Claude
    Code itself keeps it in (read from its 2.1.316 build): .config.json in its
    folder (CLAUDE_CONFIG_DIR, else ~/.claude) when that is a file with
    something in it, else .claude.json in CLAUDE_CONFIG_DIR, else
    ~/.claude.json."""
    root = os.environ.get("CLAUDE_CONFIG_DIR")
    base = Path(root).expanduser() if root else None
    legacy = (base or Path.home() / ".claude") / ".config.json"
    try:
        if legacy.is_file() and legacy.stat().st_size > 0:
            return legacy
    except OSError:
        pass
    return (base or Path.home()) / ".claude.json"


def _claude_trusted_set() -> frozenset:
    """The folders Claude Code's record marks trusted (projects, each entry's
    hasTrustDialogAccepted true), read again only when the file changed. Read
    only: the board never writes there."""
    p = _claude_config_file()
    try:
        st = p.stat()
    except OSError:
        return frozenset()
    key = (str(p), st.st_mtime_ns, st.st_size)
    if _claude_read["key"] == key:
        return _claude_read["trusted"]
    data = None
    if st.st_size <= CLAUDE_CONFIG_MAX:
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError, UnicodeError):
            data = None
    projects = data.get("projects") if isinstance(data, dict) else None
    trusted = frozenset(k for k, v in (projects.items() if isinstance(projects, dict) else ())
                        if isinstance(k, str) and isinstance(v, dict) and v.get(CLAUDE_TRUST_FLAG) is True)
    _claude_read.update(key=key, trusted=trusted)
    return trusted


def _repo_top(at: Path) -> Path | None:
    """The top folder of the git repository at is in, or None."""
    for d in (at, *at.parents):
        try:
            if (d / ".git").exists():
                return d
        except OSError:
            return None
    return None


def _claude_trusts(folder: str) -> bool:
    """Whether Claude Code's own record says the person trusts this folder of
    this Mac: its entry says so, or the entry of a folder above it does, up to
    the top of the git repository it is in (to the top of the disk when it is in
    none), the way Claude Code looks a folder up."""
    trusted = _claude_trusted_set()
    if not trusted:
        return False
    try:
        at = Path(os.path.realpath(folder))
    except (OSError, ValueError):
        return False
    top = _repo_top(at)
    while True:
        if str(at) in trusted:
            return True
        if at == top or at.parent == at:
            return False
        at = at.parent


def _folder_here(text: str) -> Path | None:
    """A folder of this Mac named for a project or for trust, as /project reads
    one: its real path, a folder inside home, at most FOLDER_PATH_MAX bytes."""
    if not text or len(text.encode("utf-8", "surrogatepass")) > FOLDER_PATH_MAX:
        return None
    try:
        d = Path(text).expanduser().resolve()
    except (OSError, RuntimeError, ValueError):
        return None
    return d if d.is_dir() and _inside(d, _home()) else None


def _trust_folder_of(q: Query, text: str):
    """(status, server id, real path) for the folder a trust request names: one
    of this Mac's, or with machine= one on the person's server, read there by its
    link as /project reads it. A refusal is (status, None, answer)."""
    machine = q.one("machine")
    if not machine or machine == "this":
        d = _folder_here(text)
        if d is None:
            return 400, None, {"error": "body must be a folder under home"}
        return 200, "", str(d)
    if _remote is None:
        return 400, None, {"error": "no such machine"}
    if len(text.encode("utf-8", "surrogatepass")) > FOLDER_PATH_MAX:
        return 400, None, {"error": "that path is too long"}
    status, found = _remote.describe(machine, text)
    if status != 200 or not isinstance(found, dict):
        return status, None, found
    return 200, machine, found["path"]


def _get_trust(q: Query, _):
    """GET /trust?path=P[&machine=M]: whether the board trusts agents it starts
    to work in that folder, which the folder picker asks before it lets a folder
    become a project. {path, trusted}."""
    status, server, found = _trust_folder_of(q, q.one("path"))
    if server is None:
        return status, found
    with _lock:
        trusted = _trusted_by_board(server, found)
    if not trusted and not server:
        trusted = _claude_trusts(found)
    return 200, {"path": found, "trusted": trusted}


def _post_trust(q: Query, text: str):
    """POST /trust[?machine=M], body the folder: the person said yes to Claude
    Code's question in the folder picker, so the board keeps the folder as
    trusted. Only a page of the board's own asks this: an agent is refused."""
    if q.agent:
        return 403, {"error": "only the board's own page records that a folder is trusted"}
    status, server, found = _trust_folder_of(q, text)
    if server is None:
        return status, found
    with _lock:
        if _trust(server, found, "accepted"):
            _info("trust", place="server" if server else "this")
            _save()
    return 200, {"ok": True, "path": found}


def _post_project_route(q: Query, text: str):
    """/project for a folder on this Mac, or with machine= for a folder on
    one of the person's servers. The server is asked about its folder before
    the board's lock is taken, since that is a round trip to its link."""
    machine = q.one("machine")
    if not machine or machine == "this":
        return _run_state_request(_post_project, q, text)
    if _remote is None:
        return 400, {"error": "no such machine"}
    if len(text.encode("utf-8", "surrogatepass")) > FOLDER_PATH_MAX:
        return 400, {"error": "that path is too long"}
    status, found = _remote.describe(machine, text)
    if status != 200 or not isinstance(found, dict):
        return status, found
    return _run_state_request(_post_project, q, text,
                              {"server": machine, "dir": found["path"], "git": found.get("git")})


# the starting reply on a new project's Omni Ticket #1, shown as markdown like
# any reply: one greeting and one pro-tip, each picked at random, with a
# blank line between. only
# _post_project gives it; Omni cards made later start empty. {name} is the
# project's name as the board shows it; a greeting with no {name} needs none
FIRST_OMNI_GREETINGS = (
    "So, what is {name} all about?",
    "Hi, how can I help you today?",
    "Welcome to {name}. What are we building?",
    "A fresh project. Where would you like to start?",
    "Hello! Tell me about {name}, and we can get going.",
)
FIRST_OMNI_TIPS = (
    "Pro-tip: **Command + T** is the niftiest way to create a new card!",
    "Pro-tip: **Control + Shift + Left and Right arrows** move to the previous or next card, even while you type.",
    "Pro-tip: **Control + Shift + Backspace** marks a card Done, even while you type.",
)


def _first_omni_reply(name: str, pick=random.choice, pick_tip=random.choice) -> str:
    """The starting reply: pick(list) chooses the greeting and pick_tip(list)
    the tip, each on its own, so a test can choose each one. A project with no usable name is only given a greeting
    that does not use it."""
    name = name.strip() if isinstance(name, str) else ""
    pool = [g for g in FIRST_OMNI_GREETINGS if name or "{name}" not in g]
    return pick(pool).replace("{name}", name) + "\n\n" + pick_tip(FIRST_OMNI_TIPS)


def _post_project(q: Query, text: str, found: dict | None = None, sample: bool = False):
    # a new project lane from the page's plus tab: slug the name,
    # store {id, name, dir} so restarts keep it, give the lane its
    # per-lane slots; the tab appears with its one general-purpose Omni card.
    # found is a server's folder as _post_project_route read it, kept with
    # the server's id and its repository. sample marks the onboarding's
    # sample project (_sample_lane), which gets no tab
    name = q.one("name").strip()
    slug = "".join(c if c.isalnum() else "-" for c in name.lower())
    while "--" in slug:
        slug = slug.replace("--", "-")
    slug = slug.strip("-")
    if not name or not slug:
        return 400, {"error": "empty name"}
    # fenced as the folder picker is (_home), so a home reached through a
    # link takes the folders the picker shows in it. the folder is looked at
    # before the board's lock is taken, and a body longer than any path is
    # refused unread: resolving one takes time that grows with its square
    # a server's folder (found) was read on that server and is never looked
    # for on this Mac
    home = _home()
    d = None
    if found is None and text and len(text.encode("utf-8", "surrogatepass")) <= FOLDER_PATH_MAX:
        try:
            d = Path(text).expanduser().resolve()
        except (OSError, RuntimeError, ValueError):
            d = None
    if found is None and (d is None or not d.is_dir() or not _inside(d, home)):
        return 400, {"error": "body must be a folder under home"}
    with _lock:
        # a taken id walks numbered suffixes until free; built-in lane
        # ids (hidden internal lanes included) and stored project ids
        # both count as taken, so no folder name is ever refused for
        # colliding with a lane the page never shows
        taken = set(OWNERS) | {p["id"] for p in _state.get("projects", [])}
        if slug in taken:
            n = 2
            while f"{slug}-{n}" in taken:
                n += 1
            slug = f"{slug}-{n}"
        record = {"id": slug, "name": name, "dir": str(d)}
        if found is not None:
            record = {"id": slug, "name": name, "dir": found["dir"], "server": found["server"],
                      **({"git": found["git"]} if found.get("git") else {})}
            d = found["dir"]
        if sample:
            record["sample"] = True
        _state.setdefault("projects", []).append(record)
        _state["busy"].setdefault(slug, None)
        _state["claimed"].setdefault(slug, [])
        _state["busy_ts"].setdefault(slug, 0.0)
        _state.setdefault("ack", {}).setdefault(slug, None)
        _state.setdefault("workspaces", {})[slug] = [{
            "id": "w1", "name": "main", "started": time.time(),
            "goal": "", "tasks": [], "current": None}]
        # the lane opens on its board page, the same one migration gives every
        # project that predates the switcher
        _state.setdefault("pages", {})[slug] = [_page_record("pg1", "board")]
        # A newly added project begins with one ordinary-contract card whose
        # canonical title gives it the Omni presentation, and whose starting
        # reply is a greeting and a tip, picked at random (_first_omni_reply).
        # Writing on the card is what starts the project's agent. This happens only in this
        # creation transaction, never in migration, so restart and old
        # projects cannot gain duplicates or be backfilled.
        _create_box_record(slug, "Omni Ticket #1", _first_omni_reply(name))
        # the line says a project was added and how many there are now, and
        # nothing of it: the lane's id is its name, and the folder's own name
        # is the account's name when the folder is the home folder
        _log("project", slug, f"{name} -> {d}", log_box="",
             log_fields={"projects": len(_state["projects"])})
        _save()
        # the lane joins the runtime lane set only once its save has landed:
        # everything the lane needs in the state was saved above, and a save
        # that failed has put the state back without it, so registering it
        # earlier would have left a lane the reads and waits index that the
        # state does not know, until a restart
        _register_owner(slug)
        return 200, {"ok": True, "id": slug, "name": name, "dir": str(d),
                     **({"machine": found["server"]} if found is not None else {})}


# ---- the person's servers -----------------------------------------------------------
# operator_link.py keeps the servers that connect out to the board's agent door,
# their keys and the questions the board asks their links; here are the routes
# the Mac's own pages and command ask it through, and what its gate asks of the
# board. _remote and _door are made by main and stay None in a copy of the
# board that does not run, so nothing here opens the door by itself
_remote = None
_door = None
DOOR_OPEN_WAIT = 6.0     # seconds a first pairing code waits for the door to open


def _remote_projects(sid: str) -> list:
    with _lock:
        return [dict(p) for p in _state.get("projects", [])
                if isinstance(p, dict) and p.get("server") == sid]


def _remote_box_lane(bid: str) -> str | None:
    with _lock:
        b = _box(bid)
        return b.get("owner", "facilitator") if b else None


# what a server's operator reads of each of its lane's cards (GET /remote/cards), as
# lanes.py and cards.py read them off /state on this Mac, and nothing more
LANE_CARD_FIELDS = ("id", "owner", "title", "pendingTexts", "pendingBy", "pendingStates", "queuePos",
                    "done", "docked", "parked", "replyId")


def _remote_lane_cards(lane: str) -> dict:
    """{busy: {lane: the card the lane holds, or None}, boxes: [the lane's cards,
    each with LANE_CARD_FIELDS alone]}: the board's state as a server's operator
    reads it for one lane, in /state's shape, with nothing of any other lane."""
    with _lock:
        _sweep_clocks()
        reading = _ui_state()
        return {"busy": {lane: _state["busy"].get(lane)},
                "boxes": [{k: b[k] for k in LANE_CARD_FIELDS if k in b}
                          for b in reading["boxes"] if b.get("owner") == lane]}


class _RemoteBoard:
    """What RemoteGate asks of the board, each in its own short hold of the lock."""
    projects = staticmethod(_remote_projects)
    box_lane = staticmethod(_remote_box_lane)
    lane_cards = staticmethod(_remote_lane_cards)
    wanted = staticmethod(_wanted_now)

    @staticmethod
    def agent_model():
        return _agent_model_now()

    @staticmethod
    def handoff_percent():
        return _handoff_now()

    @staticmethod
    def first_name():
        return _profile_first_name()

    @property
    def remote(self):
        return _remote

    @staticmethod
    def log(kind: str, **fields) -> None:
        _info(kind, **fields)


def _get_remote_servers(q: Query, _):
    if not q.local:
        return 404, {"error": "not found"}
    door = {"port": _door.port, "open": bool(_door.open)} if _door is not None else None
    return 200, {"servers": _remote.listing() if _remote is not None else [], "door": door}


class OperatorPollRoute:
    """POST /operator/poll: this Mac's operator holding its poll on the board's own
    port, the same poll a paired server's operator holds at the agent door. It
    carries no key: it proves it holds the key the two share, in data/operator,
    over a challenge the board's last answer to it handed it (Remote.mac_proven),
    and the answer is sealed with that key (operator_link.MacSeal), so the
    operator can tell it came from this board. A poll that does not prove itself,
    the board's agent key alone included, is refused with a new challenge, and
    one with no live challenge before its body is read; the agent door's callers
    and the phone are refused outright. The board's lock
    lets this route through to make that check itself. The poll does not take a
    lane's card or count as a listener."""

    async def __call__(self, scope, receive, send) -> None:
        q = _query(scope)
        remote = _remote
        if scope.get("facilitator.remote") or q.gated:
            await _answer(403, {"error": "only this Mac's operator asks this"}, route=q.path)(scope, receive, send)
            return
        if remote is None:
            await _answer(503, {"error": "this board keeps no operator"}, route=q.path)(scope, receive, send)
            return
        nonce = operator_link.header_of(scope, operator_link.NONCE_HEADER)
        said = operator_link.header_of(scope, operator_link.PROOF_HEADER)
        await operator_link.serve_poll(scope, receive, send, remote.poll_mac, "only this Mac's operator asks this",
                                       screen=lambda: remote.mac_live(said, nonce),
                                       proven=lambda raw: remote.mac_proven(said, nonce, raw),
                                       extra=lambda: {"challenge": remote.mac_challenge()}, found=_wanted_answer,
                                       heard=remote.mac_heard)


async def _wanted_answer() -> dict:
    """What a proven poll of this Mac's operator is answered with besides its
    questions: the lanes it is to start an agent for (_wanted_lanes), the agent
    model setting (_agent_model_now), the auto-handoff threshold (_handoff_now,
    left out by a copy of the board without agent_names.py), and setup: "again"
    once after the person asked for the downloads that failed to be tried again
    (the downloads the agents wait on, below)."""
    answer = {"wanted": await run_in_threadpool(_wanted_now), "model": _agent_model_now()}
    handoff = _handoff_now()
    if handoff is not None:
        answer["handoff"] = handoff
    if _remote is not None and _remote.take_setup_again():
        answer["setup"] = "again"
    return answer


# ---- the agent model setting ------------------------------------------------------
# Settings > Agents > Model: the model the agents the operators start run on.
# The choices are agent_names.MODELS that the agents' pinned versions know, of
# the agents the person said yes to at setup (data/operator/agents/chosen.json;
# both when setup never asked), after Default, Facilitator's own choice, which
# is no value saved. The value is kept as a board setting (AGENT_MODEL_SETTING)
# and sent with every answer to an operator's poll, this Mac's and each paired
# server's, as model; a change wakes their held polls, so it reaches them at
# once (lanes.py takes it from there).
AGENT_MODEL_SETTING = "agentmodel"


def _agent_model_now() -> str:
    """The agent model setting as the operators are sent it: a value of
    agent_names.MODELS, or "" for Default (none saved, one not in the list, one
    the pinned agent does not know, or a copy of the board without
    agent_names.py, as the tests' fixtures make)."""
    with _settings_lock:
        value = _settings_file()["values"].get(AGENT_MODEL_SETTING)
    try:
        import agent_names
    except ImportError:
        return ""
    return value if agent_names.picked(value) is not None else ""


def _get_agent_models(q: Query, _):
    """GET /agent-models: the list Settings shows for the agent model, Default
    first, then the models of the agents the person said yes to at setup that
    their pinned versions know."""
    try:
        import agent_names
    except ImportError:
        return 200, {"models": [{"value": "", "name": "Default"}]}
    said = operator_link.chosen_agents(DATA)
    agents = [name for name in ("claude", "codex") if said is None or said[name]]
    return 200, {"models": agent_names.model_choices(agents)}


# Settings > Agents, the rows that say whether each agent is signed in, and whether the board
# uses it (GET /agent-sign-ins). The board never reads a sign-in itself: it asks the operator's
# own sign-in command, which reads each agent as the operator does when it starts one
# (app/agent_operator/agent_operator.py, sign-in --states), run on the board's Python
# with the board's environment, which the guard or `facilitator run` gave it, as the
# operator got its own. One read runs at a time; a request that comes while one runs
# waits for it and gets its answer, and nothing is kept once it is done.
AGENT_SIGN_IN_SECONDS = 50                   # the longest a read may take
AGENT_SIGN_IN_STATES = ("ok", "signed-out", "api-key", "other-way", "unread")
_agent_sign_in_lock = threading.Lock()
_agent_sign_in_read: dict | None = None      # the read running now: {"done": Event, "answer": list}


def _agent_sign_in_all_unread() -> list:
    """Every agent as unread, Claude Code first, each with whether the board uses it (answered
    yes at setup, both when setup never asked, as /agent-models picks them). CRASH_AGENTS holds
    the two agents' names as the board says them."""
    said = operator_link.chosen_agents(DATA) if operator_link is not None else None
    return [{"name": name, "label": label, "state": "unread", "used": said is None or said[name]}
            for name, label in CRASH_AGENTS.items()]


def _agent_sign_in_unread(reason: str) -> list:
    """A read that failed: one error line with the reason, never what the operator printed,
    and every agent the board uses as unread."""
    _error("agentsignin", reason=reason)
    return _agent_sign_in_all_unread()


def _agent_sign_in_shaped(text: str):
    """The agents list of the operator's one line of JSON, or None when it is not of the shape
    {"agents": [{"name", "label", "state", "used"}]} with names and states the board knows."""
    try:
        said = json.loads(text)
    except ValueError:
        return None
    if not isinstance(said, dict) or set(said) != {"agents"} or not isinstance(said["agents"], list):
        return None
    for entry in said["agents"]:
        if (not isinstance(entry, dict) or set(entry) != {"name", "label", "state", "used"}
                or entry["name"] not in CRASH_AGENTS or not isinstance(entry["label"], str)
                or entry["state"] not in AGENT_SIGN_IN_STATES or not isinstance(entry["used"], bool)):
            return None
    if len({entry["name"] for entry in said["agents"]}) != len(said["agents"]):
        return None
    return said["agents"]


def _agent_sign_in_run() -> list:
    """One read: the operator's sign-in --states, on this Python and in this environment."""
    program = CLONE / "app" / "agent_operator" / "agent_operator.py"
    if not program.is_file():
        return []                       # a copy of the board with no operator has no agent to ask about
    try:
        done = subprocess.run([sys.executable, "-B", str(program), "sign-in", "--folder", str(DATA / "operator"),
                               "--states"], cwd=str(CLONE), capture_output=True, text=True, errors="replace",
                              timeout=AGENT_SIGN_IN_SECONDS, stdin=subprocess.DEVNULL, env=dict(os.environ))
    except subprocess.TimeoutExpired:
        return _agent_sign_in_unread("the operator gave no answer within %d seconds" % AGENT_SIGN_IN_SECONDS)
    except (OSError, subprocess.SubprocessError) as e:
        return _agent_sign_in_unread("the operator could not be run (%s)" % (getattr(e, "strerror", None)
                                                                             or type(e).__name__))
    if done.returncode != 0:
        return _agent_sign_in_unread("the operator exited with status %d" % done.returncode)
    agents = _agent_sign_in_shaped(done.stdout)
    if agents is None:
        return _agent_sign_in_unread("the operator's answer was not of the shape the board reads")
    return agents


def _agent_sign_ins() -> list:
    """The answer of the read running now, started by this call when none is: a caller that
    comes while one runs waits for it, and no answer outlives its read."""
    global _agent_sign_in_read
    with _agent_sign_in_lock:
        read = _agent_sign_in_read
        leader = read is None
        if leader:
            read = _agent_sign_in_read = {"done": threading.Event(), "answer": []}
    if leader:
        try:
            read["answer"] = _agent_sign_in_run()
        except BaseException:
            read["answer"] = _agent_sign_in_all_unread()    # the callers waiting get an answer too
            raise
        finally:
            with _agent_sign_in_lock:
                _agent_sign_in_read = None
            read["done"].set()
    else:
        read["done"].wait(AGENT_SIGN_IN_SECONDS + 10)
    return read["answer"]


def _get_agent_sign_ins(q: Query, _):
    """GET /agent-sign-ins: where the sign-in of each agent the board uses stands."""
    return 200, {"agents": _agent_sign_ins()}


# Settings > Agents > Auto-handoff: the percent of a conversation's context
# window at or above which the operators hand a project's conversation off to
# a new one (agent_names.handoff_percent: a whole percent from 10 to 80, kept as
# its digits, none saved for the default). Kept as a board setting
# (HANDOFF_SETTING) and sent with every answer to an operator's poll, this
# Mac's and each paired server's, as handoff, a whole number; a change wakes
# their held polls as the agent model's does (lanes.py takes it from there)
HANDOFF_SETTING = "autohandoff"


def _handoff_now() -> int | None:
    """The auto-handoff threshold as the operators are sent it, in percent: the
    saved number, or the default for none or any other value; None for a copy
    of the board without agent_names.py, whose operators keep their own default."""
    with _settings_lock:
        value = _settings_file()["values"].get(HANDOFF_SETTING)
    try:
        import agent_names
    except ImportError:
        return None
    return agent_names.handoff_percent(value)


def _agent_model_changed() -> None:
    """The agent model setting or the auto-handoff threshold changed: the
    operators' held polls go home with it at once."""
    remote = _remote
    if remote is None:
        return
    remote.nudge_mac()
    for machine in remote.agents_on():
        remote.nudge(machine)


async def _wanted_watch() -> None:
    """Wake this Mac's operator's held poll when a lane becomes wanted, so its
    answer names the lane at once, and the held poll of the operator of a
    paired server that starts agents when one of that server's lanes does. It
    looks at every change to the board, and every WANTED_LOOK seconds besides,
    since a card passed over for typing comes off its hold with no change to
    say so. Runs for as long as the board's loop does."""
    gone = asyncio.Event()
    told: dict = {}
    while not _STOPPING.is_set():
        seen = _change_version
        remote = _remote
        if remote is not None:
            for machine in ["", *remote.agents_on()]:
                try:
                    now = {w["lane"] for w in await run_in_threadpool(_wanted_now, machine)}
                except Exception as e:
                    _error("wantedfail", reason=type(e).__name__)
                    now = told.get(machine, set())
                if now - told.get(machine, set()):
                    if machine:
                        remote.nudge(machine)
                    else:
                        remote.nudge_mac()
                told[machine] = now
        await _changed(seen, WANTED_LOOK, gone)


def _post_remote_pair_new(q: Query, _text: str):
    """A pairing code for `facilitator remote pair --name NAME`, with where
    the door listens, which the command prints for the person to run on the
    server. No name, no code: the server's name is the person's, never the
    server's own.
    The door opens with the first code, as a board that keeps no servers
    listens on no tailnet address, so this waits a moment for it. The answer
    goes to this Mac alone; neither the code nor an address is written to
    the log."""
    if not q.local:
        return 404, {"error": "not found"}
    if _remote is None or _door is None:
        return 400, {"error": "this board has no agent door"}
    try:
        setup = hashlib.sha256(_remote.setup_program()).hexdigest()
    except OSError:
        return 503, {"error": "the setup program is missing from the board"}
    try:
        code = _remote.new_code(q.one("name") or "")
    except ValueError as refused:
        return 400, {"error": str(refused)}
    _door.poke()
    return 200, {"code": code, "minutes": round(operator_link.CODE_LIFE / 60),
                 "port": _door.port, "addresses": _door.wait_open(DOOR_OPEN_WAIT), "setup": setup}


def _post_remote_forget(q: Query, _text: str):
    if not q.local:
        return 404, {"error": "not found"}
    if _remote is None:
        return 400, {"error": "this board keeps no servers"}
    if not _remote.forget_server(q.one("server")):
        return 400, {"error": "no such server"}
    return 200, {"ok": True}


def _post_close(q: Query, text: str):
    bid = q.one("box")
    try:
        order = _park_order_read(q)
    except ValueError:
        return 400, {"error": "bad close order"}
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        if _section_order_stale(box, order):
            return 200, {"ok": False, "stale": "superseded", **_section_fields(box)}
        held = _green_move(q, box, "close")
        if held:
            return held
        action = _close_box(box)
        _save()
        return 200, {"ok": True, "action": action}


def _post_delete(q: Query, text: str):
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None or box["bucket"] != "meta":
            return 400, {"error": "only meta boxes can be deleted"}
        held = _green_move(q, box, "close")
        if held:
            return held
        # Compatibility for already-open pages and other old clients:
        # the current persisted record decides, never their stale copy.
        action = _close_box(box)
        _save()
        return 200, {"ok": True, "action": action}


# what a card holds that only some other hand could have put there: a reminder, a magic
# box, the agent's context strip, a link from it (and one to it, which the other card
# holds), its work-done mark or its worktree. /discard leaves a card holding any of them
_DISCARD_KEEPS = ("schedules", "magic", "context", "links", "workDone", "worktree")


def _post_discard(q: Query, text: str):
    """The card a page made for the reader by hand, left with nothing typed in
    its title or its box: removed for good, through the removal an empty close
    ends in. Only the page sees the title and the box on its own screen, so it
    decides to ask; the board decides whether the card may go, and a card that
    may not is answered kept and left exactly as it is, where /close would have
    marked it done. Only a card a page made (by_hand, set by /create for a page's
    request) is ever removed: an agent's card and one made before the mark are
    not. A card goes no further than the board knows it is empty: a message, a
    reminder, a magic box and the rest of _DISCARD_KEEPS keep it, so does a title
    other than the board's own made-up name (typed, or set by an agent), and so
    does any typing reported on it from any page (POST /typing, kept as typed),
    which is how words in a box or a name typed on another device are seen: they
    are kept on that device alone, and a pause in the typing is not an empty box."""
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 200, {"ok": True, "action": "gone"}
        if (box["bucket"] != "meta" or not box.get("by_hand") or _box_has_content(box)
                or any(box.get(k) for k in _DISCARD_KEEPS)
                or any(link["to"] == bid for other in _state["boxes"] for link in _card_links(other))
                or (box["title"] and box["title"] not in FAIRY_NAMES)
                or box.get("typed") or _typing_left(bid, time.monotonic()) > 0):
            return 200, {"ok": True, "action": "kept"}
        action = _remove_empty_meta_box(box)
        _save()
        return 200, {"ok": True, "action": action}


def _post_bin(q: Query, text: str):
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "bad box"}
        _bin_box(box)
        _save()
        return 200, {"ok": True, "box": bid, "rev": _state["rev"]}


def _section_name(card: dict) -> str:
    """The section a card is in, by its flags: the one rule the Bin's list and
    the search index both read it by."""
    return ("done" if card.get("done") else "deferred" if card.get("parked")
            else "docked" if card.get("docked") else "doing")


def _get_bin(q: Query, _):
    """The Bin, newest first: each card's id, title, `owner`, the section it
    left and when it went in, with when it is deleted for good."""
    with _lock:
        cards = []
        for e in _bin_entries():
            c = e["card"]
            cards.append({"id": c["id"], "title": c.get("title", ""),
                          "owner": c.get("owner", "facilitator"),
                          "section": _section_name(c),
                          "ts": e.get("ts", 0), "until": e.get("ts", 0) + BIN_KEEP})
        return 200, {"cards": cards, "keepDays": BIN_KEEP_DAYS}


def _post_bin_restore(q: Query, text: str):
    bid = q.one("box")
    with _lock:
        entry = _binned(bid)
        if entry is None:
            return 400, {"error": "not in the bin"}
        _restore_binned(entry)
        _save()
        return 200, {"ok": True, "box": bid, "rev": _state["rev"]}


def _post_ws_goal(q: Query, text: str):
    ow = q.one("owner")
    if ow not in OWNERS:
        return 400, {"error": "unknown owner"}
    with _lock:
        w = _ws(ow, q.one("ws"))
        if w is None:
            return 400, {"error": "unknown workspace"}
        w["goal"] = text
        _log("goal", w["id"], text)
        _save()
        return 200, {"ok": True}


def _post_ws_task(q: Query, text: str):
    ow = q.one("owner")
    if ow not in OWNERS:
        return 400, {"error": "unknown owner"}
    with _lock:
        w = _ws(ow, q.one("ws"))
        if w is None:
            return 400, {"error": "unknown workspace"}
        tid = q.one("id")
        status = q.one("status")
        if not tid:  # create; body names it
            tid = f"t{_state['next_tid']}"
            _state["next_tid"] += 1
            w["tasks"].append({"id": tid, "text": text, "status": "pending"})
            _log("task+", tid, text)
        else:
            t = next((t for t in w["tasks"] if t["id"] == tid), None)
            if t is None:
                return 400, {"error": "unknown task"}
            if q.one("del") == "1":
                w["tasks"].remove(t)
                for b in _state["boxes"]:
                    if b.get("task") == tid:
                        b["task"] = None
                _log("task-", tid, t["text"])
            else:
                if status in ("pending", "ongoing", "done"):
                    t["status"] = status
                if text:
                    t["text"] = text
                _log("task", tid, f"{t['status']} {t['text']}")
        _save()
        return 200, {"ok": True, "id": tid}


def _post_ws_current(q: Query, text: str):
    ow = q.one("owner")
    if ow not in OWNERS:
        return 400, {"error": "unknown owner"}
    with _lock:
        w = _ws(ow, q.one("ws"))
        if w is None:
            return 400, {"error": "unknown workspace"}
        tid = q.one("id") or None
        w["current"] = tid
        _log("current", tid or "", "")
        _save()
        return 200, {"ok": True}


def _post_pages_new(q: Query, text: str):
    # one more environment for this project, blank: the switcher at the foot of
    # the workspace shows it as a new dot and opens it. No card, no chat and no
    # workspace is touched, here or anywhere this route leads
    ow = q.one("owner")
    if ow not in OWNERS:
        return 400, {"error": "unknown owner"}
    with _lock:
        pages = _pages(ow)
        if len(pages) >= PAGE_LIMIT:
            return 400, {"error": "too many pages"}
        pid = f"pg{_state['next_pgid']}"
        _state["next_pgid"] += 1
        pages.append(_page_record(pid, "blank"))
        # the page has no words of its own, so the id and the lane are the whole
        # event and there is nothing in it to keep out of the file
        _log("page+", pid, "", log_fields={"owner": _owner_word(ow)}, owner=ow)
        _save()
        return 200, {"ok": True, "id": pid, "pages": pages, "rev": _state["rev"]}


def _post_pages_del(q: Query, text: str):
    # any page may go, the board page included. What goes is the view record and
    # only that: the project's cards, their conversations, its internal
    # workspaces and their tasks are all somewhere else and stay exactly as they
    # were. A project left with no pages keeps an empty list, so nothing here
    # hands it a new page on the next reading
    ow = q.one("owner")
    if ow not in OWNERS:
        return 400, {"error": "unknown owner"}
    with _lock:
        pages = _pages(ow)
        pid = q.one("id")
        page = next((p for p in pages if isinstance(p, dict) and p.get("id") == pid), None)
        if page is None:
            return 400, {"error": "unknown page"}
        pages.remove(page)
        _log("page-", pid, "", log_fields={"owner": _owner_word(ow)}, owner=ow)
        _save()
        return 200, {"ok": True, "pages": pages, "rev": _state["rev"]}


def _post_assign(q: Query, text: str):
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "unknown box"}
        box["task"] = q.one("task") or None
        _log("assign", bid, box["task"] or "none")
        _save()
        return 200, {"ok": True}


def _post_progress_removed(q: Query, text: str):
    # progress updates were removed 2026-10-19 with /note: a progress update
    # put words on the card while the claim held the reader's message, so the
    # card stayed green with that message unanswered at the bottom. progress is
    # a normal /reply under /working now. an agent still calling this is told
    # so, and nothing moves: not the card, the claim, its messages or the steal
    # timer
    return 400, {"error": "progress updates were removed; send progress as a normal /reply under /working"}


def _post_dismiss(q: Query, text: str):  # drop a box's queued messages, unanswered
    bid = q.one("box")
    with _lock:
        box = _box(bid)
        if box is None:
            return 400, {"error": "unknown box"}
        # the reminders that went off on it are dropped with its messages,
        # which is what answers them (see scheduled messages)
        n = len(box["pending"]) + len(box.get("reminder_pending") or [])
        box["pending"] = []
        box.pop("reminder_pending", None)
        box.pop("reminder_held", None)
        if bid in _state["inbox"]:
            _state["inbox"].remove(bid)
        ow = box.get("owner", "facilitator")
        if _state["busy"].get(ow) == bid:
            _state["busy"][ow] = None
            _state["claimed"][ow] = []
        # what was typed in the card's widget is not the card's queue: it
        # stays, and waits for its agent again
        if box.get("widget_pending"):
            box.pop("widget_held", None)
            _state["inbox"].append(bid)
        # a live flag keeps its green through a dismissal; anything
        # else lands where the card rests, an unanswered reply beneath
        # the dropped queue showing again
        if not _flag_live(box):
            _handover(box)
            box["state"] = _rest(box)
        _log("dismiss", bid, f"{n} queued dropped")
        _save()
        return 200, {"ok": True, "dropped": n}


def _post_push_subscribe(q: Query, text: str):
    # the phone's push subscription, kept whole so a push can be
    # addressed to it; one record per endpoint, the newest wins
    try:
        sub = json.loads(text) if text else None
    except ValueError:
        sub = None
    endpoint = sub.get("endpoint") if isinstance(sub, dict) else None
    if (not isinstance(endpoint, str) or len(endpoint) > 2048
            or not endpoint.startswith(("https://", "http://"))):
        return 400, {"error": "bad subscription"}
    keys = sub.get("keys") if isinstance(sub.get("keys"), dict) else {}
    rec = {"endpoint": endpoint,
           "keys": {k: str(v) for k, v in keys.items() if k in ("p256dh", "auth")},
           "ts": time.time()}
    rec["session"] = _BRIDGE_AUTH.current_session_digest() if _BRIDGE_AUTH else ""
    with _lock:
        held = _state.get("push_subs", [])
        subs = [s for s in held if s.get("endpoint") != endpoint]
        replaced = len(subs) != len(held)
        subs.append(rec)
        _state["push_subs"] = subs
        _save()
        # whether this is a new link or the same one posted again, never the
        # endpoint or the keys; session says whether a live sign-in was named
        _info("pushsub", action="replaced" if replaced else "new", rec=_push_rec(endpoint),
              session=bool(rec["session"]), count=len(subs))
        return 200, {"ok": True, "count": len(subs)}


def _post_push_unsubscribe(q: Query, text: str):
    try:
        body = json.loads(text)
        endpoint = body.get("endpoint")
    except (ValueError, AttributeError):
        endpoint = None
    if not isinstance(endpoint, str) or len(endpoint) > 2048:
        return 400, {"error": "bad subscription"}
    with _lock:
        held = _state.get("push_subs", [])
        subs = [s for s in held if s.get("endpoint") != endpoint]
        _state["push_subs"] = subs
        _save()
        _info("pushunsub", rec=_push_rec(endpoint), removed=len(subs) != len(held), count=len(subs))
        return 200, {"ok": True}


def _post_tabs(q: Query, text: str):
    # the tab bar's whole record in one write, so a reorder can
    # never half land: the lane order and the lanes that are closed
    # arrive together and replace what was stored
    try:
        rec = json.loads(text) if text else None
    except ValueError:
        rec = None
    if (not isinstance(rec, dict) or not isinstance(rec.get("order"), list)
            or not isinstance(rec.get("closed"), list)):
        return 400, {"error": "bad tab record"}
    with _lock:
        # every id is checked before anything is stored, so a record
        # naming a lane this board does not have changes nothing
        clean = {}
        for field in ("order", "closed"):
            ids = []
            for ow in rec[field]:
                if not isinstance(ow, str) or ow not in OWNERS:
                    return 400, {"error": "unknown owner"}
                if ow not in ids:   # a repeat is the same tab twice; keep the first
                    ids.append(ow)
            clean[field] = ids
        stored = _state.get("tabs") or {}
        for field in ("order", "closed"):
            _overwrite("tabs", "", field, stored.get(field), clean[field])
        _state["tabs"] = clean
        _save()
        return 200, {"ok": True, "tabs": clean}


def _post_seen(q: Query, text: str):
    # the read marks: for each card named, how many of its replies
    # have been read. One record per card on the board itself, so the
    # phone and the board can never disagree about what is unread
    try:
        rec = json.loads(text) if text else None
    except ValueError:
        rec = None
    if not isinstance(rec, dict) or not rec:
        return 400, {"error": "bad seen record"}
    with _lock:
        marks = []
        for bid_, n in rec.items():
            box = _box(bid_)
            if box is None:
                return 400, {"error": "bad box"}
            # a bool is an int in this language and is not a count
            if isinstance(n, bool) or not isinstance(n, int) or n < 0:
                return 400, {"error": "bad count"}
            marks.append((box, n))
        out = {}
        for box, n in marks:
            _overwrite("seen", box["id"], "count", box.get("seen", 0), n)
            box["seen"] = n
            out[box["id"]] = n
        _save()
        return 200, {"ok": True, "seen": out}


# ---- the board's settings ---------------------------------------------------------
# What the reader arranges on the desktop pages: where each box sits and how
# big it is, which boxes are put away, the background colour, the outline's
# width, formatting while typing, the home chart, the typed page's tasks, and
# the one-time layout passes that go with them. They lived in each browser's
# own storage, filed under the board's address, so the board opened at another
# address (a port it moved to) started from nothing. Now they are the board's,
# kept under the browsers' own key names and text values so the pages read
# them exactly as before. In a file of their own and not in state.json: every
# state.json save moves the board's revision, and a box dragged on the desktop
# must not send every phone the board again.
#
# The Spotify sign-in is kept in the same file, under "spotify", and never
# travels on these routes: /spotify/session alone answers it, to a local page.
# The speech to text keys are kept there too, under "speech", and travel on no
# route at all (speech to text, below).
SETTINGS_PATH = DATA / "settings.json"
SETTINGS_VALUE_MAX = 65536      # characters in one value; a box's place is a few dozen
SETTINGS_KEYS_MAX = 4000        # keys in the whole store
# the keys a page may keep here, the same list as SETTINGS_KEY in
# board-settings.js. A lane is any printable text (a lane id keeps the letters
# of its folder's name), a box is one of the page's element ids
SETTINGS_KEY = re.compile(
    r"(?:(?:layoutbak\.)?(?:pos|size)|hide|show)\.[^\x00-\x1f\x7f]{1,200}\.[A-Za-z0-9_-]{1,64}"
    r"|doc\.tasks\.[^\x00-\x1f\x7f]{1,200}"
    r"|bgcolor|tocw|composeformat|chimemuted|usagecounts|updatecheck|waitnewest|newlayout|expletives|agentmodel"
    r"|autohandoff|home\.chart|folderview"
    r"|magicrename\.1|layoutsync\.1|hideseed\.1|layoutvisibility\.[12]|navrestore\.1")
SPOTIFY_FIELDS = frozenset({"access", "refresh", "expires", "scopes"})
SPOTIFY_VALUE_MAX = 4096
_settings_lock = threading.Lock()
_settings: dict | None = None   # the file as last written, read the first time it is asked for


def _settings_file() -> dict:
    """The settings as kept: {rev, values, spotify}, and speech while a
    speech to text section is kept (_speech_kept). Callers hold
    _settings_lock. A file that cannot be read as settings is moved aside
    under a dated name rather than written over, and the board starts with
    none beside it."""
    global _settings
    if _settings is not None:
        return _settings
    try:
        raw = json.loads(SETTINGS_PATH.read_text())
        values = raw.get("values", {})
        spotify = raw.get("spotify", {})
        if not isinstance(values, dict) or not isinstance(spotify, dict):
            raise ValueError("not a settings file")
        speech = _speech_kept(raw.get("speech"))
        _settings = {"rev": int(raw.get("rev", 0)),
                     "values": {k: v for k, v in values.items() if isinstance(k, str) and isinstance(v, str)},
                     "spotify": {k: v for k, v in spotify.items() if k in SPOTIFY_FIELDS and isinstance(v, str)},
                     **({"speech": speech} if speech else {})}
    except FileNotFoundError:
        _settings = {"rev": 0, "values": {}, "spotify": {}}
    except (OSError, ValueError, TypeError, AttributeError) as e:
        kept = SETTINGS_PATH.with_name(f"settings.json.bad-{time.strftime('%Y%m%dT%H%M%S')}")
        try:
            SETTINGS_PATH.replace(kept)
            _error("settingsbad", kept=kept.name, error=type(e).__name__)
        except OSError as moved:
            _error("settingsbad", error=type(e).__name__, reason=moved.strerror or type(moved).__name__)
        _settings = {"rev": 0, "values": {}, "spotify": {}}
    return _settings


def _settings_rev() -> int:
    with _settings_lock:
        return _settings_file()["rev"]


def _save_settings(store: dict) -> None:
    """settings.json the way state.json is written: a temp file beside it,
    flushed to the disk, then one rename. Readable only by this account, since it holds the
    Spotify sign-in and the speech to text keys. The caller installs the new
    store in memory only after this returns, so a save that fails leaves
    memory as the file still is."""
    global _settings
    payload = json.dumps(store, indent=1)
    tmp = SETTINGS_PATH.with_name("settings.json.tmp")
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(payload)
            f.flush()
            _durable_fsync(f.fileno())
        os.replace(tmp, SETTINGS_PATH)
    except OSError as e:
        tmp.unlink(missing_ok=True)
        _error("savefail", step="settings", reason=e.strerror or type(e).__name__)
        raise SaveFailed("settings") from e
    _settings = store


def _settings_answer(store: dict) -> dict:
    """What a page is told of the settings: never the Spotify sign-in, and
    never the speech to text keys."""
    return {"rev": store["rev"], "values": dict(store["values"])}


def _get_settings(q: Query, _):
    with _settings_lock:
        return 200, _settings_answer(_settings_file())


def _get_board_settings_js(q: Query, _):
    # the store's file with the board's settings written in front of it on the
    # same line, the way /compose-format.js carries its default: every value is
    # there before a page's first line runs, so nothing is drawn twice, and the
    # file's line numbers stay the file's own
    p = HERE / "board-settings.js"
    if not p.is_file():
        return 404, {"error": "not found"}
    with _settings_lock:
        lead = "globalThis.BOARD_SETTINGS=" + json.dumps(_settings_answer(_settings_file())) + ";"
    if BACKGROUND_DEFAULT:
        lead += "globalThis.BOARD_BGCOLOR_DEFAULT=" + json.dumps(BACKGROUND_DEFAULT) + ";"
    # whether the board still has to put the onboarding up, and nothing of the
    # profile itself: a board somebody has been through it on gets no word here.
    # its first run's startup sound is still to come while no note says it came
    if _profile_needed():
        if _startup_sound_due():
            lead += "globalThis.BOARD_STARTUP_SOUND=true;"
        lead += "globalThis.BOARD_ONBOARDING=true;"
    return _packed(q, lead.encode() + p.read_bytes(), "application/javascript; charset=utf-8")


def _post_settings(q: Query, text: str):
    # set or remove the named keys and keep every other one: two windows
    # arranging different boxes both keep theirs, and of two writes to the
    # same key the one that lands last stands, as it did in a browser
    try:
        changes = json.loads(text) if text else None
    except ValueError:
        changes = None
    if not isinstance(changes, dict) or not changes:
        return 400, {"error": "bad settings"}
    # the agent model and the auto-handoff threshold are chosen on the board's
    # own pages and the signed-in phone, never by an agent's call
    if q.agent and AGENT_MODEL_SETTING in changes:
        return 403, {"error": "the board's pages choose the agent model, not an agent"}
    if q.agent and HANDOFF_SETTING in changes:
        return 403, {"error": "the board's pages choose the auto-handoff threshold, not an agent"}
    # every key and value is checked before anything is kept
    for key, value in changes.items():
        if not SETTINGS_KEY.fullmatch(key):
            return 400, {"error": "unknown setting"}
        if value is not None and (not isinstance(value, str) or len(value) > SETTINGS_VALUE_MAX):
            return 400, {"error": "bad setting value"}
    seed = q.one("seed") == "1"
    with _settings_lock:
        store = _settings_file()
        if seed and store["values"]:
            # a browser's one-time copy lands only on an empty store: the
            # first browser to load this code keeps its arrangement, and any
            # later one takes the board's
            return 200, {"ok": True, "seeded": False, **_settings_answer(store)}
        values = dict(store["values"])
        for key, value in changes.items():
            if value is None:
                values.pop(key, None)
            else:
                values[key] = value
        if len(values) > SETTINGS_KEYS_MAX:
            return 400, {"error": "too many settings"}
        new = {**store, "rev": store["rev"] + 1, "values": values}
        _save_settings(new)
        # the usage counts switch turned on: the days that ended while it was
        # off are marked dealt with now, before a look can read it as on
        if (store["values"].get(USAGE_SETTING) == "0" and values.get(USAGE_SETTING) != "0"
                and _usage_sender is not None):
            _usage_sender.switched_on()
        # the two settings the operators follow: a change goes to them at once
        operators_follow = any(store["values"].get(key) != values.get(key)
                               for key in (AGENT_MODEL_SETTING, HANDOFF_SETTING))
        answer = {"ok": True, **({"seeded": True} if seed else {}), **_settings_answer(new)}
    if operators_follow:
        _agent_model_changed()
    return 200, answer


def _get_spotify_session(q: Query, _):
    if not q.local:
        return 404, {"error": "not found"}
    with _settings_lock:
        return 200, dict(_settings_file()["spotify"])


def _post_spotify_session(q: Query, text: str):
    if not q.local:
        return 404, {"error": "not found"}
    if not q.same_origin:
        return 403, {"error": "origin refused"}
    try:
        rec = json.loads(text) if text else None
    except ValueError:
        rec = None
    if not isinstance(rec, dict) or any(
            key not in SPOTIFY_FIELDS or not isinstance(value, str) or len(value) > SPOTIFY_VALUE_MAX
            for key, value in rec.items()):
        return 400, {"error": "bad sign-in"}
    with _settings_lock:
        store = _settings_file()
        if q.one("seed") == "1" and store["spotify"]:
            return 200, {"ok": True, "seeded": False, **store["spotify"]}
        _save_settings({**store, "spotify": rec})
        return 200, {"ok": True, **rec}


# ---- speech to text --------------------------------------------------------------
# A reply box listens while a page holds the space bar or the paperclip: the
# page sends the board its microphone's audio in short pieces, the board
# streams them to the provider with the key it keeps, and the words come back
# in the answers (speech_to_text.py, which also says what is kept: no audio
# and no words). The key is kept in settings.json beside the Spotify sign-in,
# under "speech": {provider, keys: {provider: key}, refused: {provider: when
# the provider refused that key mid-session}}, readable only by this account, and leaves this Mac
# only for the provider it is for: no answer, log line, error or reading
# carries it, and nothing is started with it on a command line. The pages
# learn that speech to text is on from the speech field of /state and
# /m/state, there only while a key is kept and wsproto is installed
# (ws_client.py); without it the space bar and the paperclip do what they
# always did, and a board started without wsproto writes one warning line.
#
# The routes are the pages' alone: an agent's request is refused, the agent
# door lets none of them through, a page on this Mac names its own origin to
# write, and the phone comes signed in through its gate. They are async, so a
# session's connection to the provider lives on the board's own loop.
SPEECH_KEY = re.compile(r"[\x21-\x7e]{1,512}")    # visible ASCII, no spaces: what a header can carry
SPEECH_KEY_BODY_MAX = 4096
SPEECH_PIECE_MAX = 64 * 1024        # bytes of audio in one piece: about 2 s at 16 kHz
SPEECH_SEQ_MAX = 10 ** 6
SPEECH_SESSION = re.compile(r"[0-9a-f]{32}")
SPEECH_STAMP_MAX = 64


def _speech_kept(raw) -> dict | None:
    """The speech section of settings.json as it may be kept, or None: a
    provider named in PROVIDERS, keys mapping provider names to keys, and
    refused mapping provider names to when each refused its key. A section of
    any other shape reads as none, and the rest of the file as it is."""
    names = speech_to_text.PROVIDERS if speech_to_text is not None else {}
    if not isinstance(raw, dict) or raw.get("provider") not in names:
        return None
    keys, refused = raw.get("keys"), raw.get("refused", {})
    if not isinstance(keys, dict) or not isinstance(refused, dict):
        return None
    if any(name not in names or not isinstance(key, str) or not SPEECH_KEY.fullmatch(key)
           for name, key in keys.items()):
        return None
    if any(name not in names or not isinstance(when, str) or len(when) > SPEECH_STAMP_MAX
           for name, when in refused.items()):
        return None
    return {"provider": raw["provider"], "keys": dict(keys), "refused": dict(refused)}


def _speech_store() -> dict | None:
    """A copy of the kept speech section, or None."""
    with _settings_lock:
        kept = _settings_file().get("speech")
        return {**kept, "keys": dict(kept["keys"]), "refused": dict(kept["refused"])} if kept else None


def _speech_reading() -> dict | None:
    """What /state and /m/state say of speech to text: {provider} while a key
    for the provider in use is kept and wsproto is installed, None otherwise.
    A key the provider refused mid-session still counts, so the next hold
    says why (GET /speech has it as refused)."""
    if speech_to_text is None or not speech_to_text.ws_client.available():
        return None
    with _settings_lock:
        kept = _settings_file().get("speech")
        return {"provider": kept["provider"]} if kept and kept["provider"] in kept["keys"] else None


def _speech_change(change) -> bool:
    """change(section) on a copy of the kept section ({provider: "", keys: {},
    refused: {}} when none is kept), saved when it returns the section and
    left alone when it returns None. A section left with no key goes from the
    file whole, so the file is as an old board wrote it. Whether it saved."""
    with _settings_lock:
        store = _settings_file()
        kept = store.get("speech") or {"provider": "", "keys": {}, "refused": {}}
        section = change({"provider": kept["provider"], "keys": dict(kept["keys"]),
                          "refused": dict(kept["refused"])})
        if section is None:
            return False
        new = {k: v for k, v in store.items() if k != "speech"}
        if section["keys"]:
            new["speech"] = section
        _save_settings(new)
        return True


def _speech_keep(name: str, key: str) -> None:
    def keep(section):
        section["keys"][name] = key
        section["refused"].pop(name, None)
        section["provider"] = name
        return section
    _speech_change(keep)


def _speech_use(name: str) -> bool:
    """The provider in use set to name, a provider a key is kept for. Whether
    the file changed."""
    def use(section):
        if name not in section["keys"] or section["provider"] == name:
            return None
        section["provider"] = name
        return section
    return _speech_change(use)


def _speech_forget(name: str) -> bool:
    def forget(section):
        if name not in section["keys"] and name not in section["refused"]:
            return None
        section["keys"].pop(name, None)
        section["refused"].pop(name, None)
        if section["provider"] == name:
            section["provider"] = next(iter(section["keys"]), "")
        return section
    return _speech_change(forget)


def _speech_mark_refused(name: str, mark: str) -> None:
    """A kept key its provider refused mid-session, marked so Settings can say
    so; only while that same key is still the one kept."""
    def refused(section):
        key = section["keys"].get(name)
        if key is None or speech_to_text.key_mark(key) != mark:
            return None
        section["refused"][name] = time.strftime("%Y%m%dT%H%M%S")
        return section
    try:
        if _speech_change(refused):
            _info("speechkey", provider=name, change="refused")
    except SaveFailed:
        pass        # written down by _save_settings; the next refusal marks it again


def _speech_note(level: str, kind: str, box: str = "", /, **fields) -> None:
    (_error if level == "error" else _info)(kind, box, **fields)


def _speech_refused_later(name: str, mark: str) -> None:
    asyncio.get_running_loop().run_in_executor(None, _speech_mark_refused, name, mark)


def _speech_ring() -> None:
    """The pages hear at once that speech to text went on or off, rather
    than at the board clock's next pass."""
    with _lock:
        _ring_quiet()


def _speech_idle_end() -> dict:
    """FACILITATOR_SPEECH_IDLE_END, seconds, in place of the 30 a session waits
    for audio before it is ended; only tests set it, so none sleeps 30 s."""
    try:
        seconds = float(os.environ.get("FACILITATOR_SPEECH_IDLE_END", ""))
    except ValueError:
        return {}
    return {"idle": seconds} if seconds > 0 else {}


_speech = (speech_to_text.Sessions(_speech_note, _speech_refused_later, **_speech_idle_end())
           if speech_to_text is not None else None)


def _speech_route(work, cap: int = 0, write: bool = True):
    """One speech route: the refusals they all make, the body read up to cap
    bytes, then work(q, body) on the board's loop, answered as _endpoint
    answers."""
    async def endpoint(request: Request) -> Response:
        q = _query(request.scope)
        route, box = q.path, q.one("box")
        if q.agent:
            return _answer(403, {"error": "speech to text is for the board's pages, not agents"},
                           route=route, box=box)
        if _speech is None:
            return _answer(404, {"error": "not found"}, route=route, box=box)
        if not (q.gated or (q.local and (q.same_origin or not write))):
            return _answer(403, {"error": "origin refused"}, route=route, box=box)
        body = b""
        if cap:
            try:
                body = await _read_body(request, cap)
            except _TooLarge:
                return _answer(413, {"error": "body too large"}, route=route, box=box, close=True)
            except TimeoutError:
                return _answer(408, {"error": "the request body did not arrive in time"},
                               route=route, box=box, close=True)
            except ClientDisconnect:
                _debug("hungup", box, route=_route_name(route))
                return Response(status_code=400)
        try:
            outcome = await work(q, body)
        except SaveFailed:
            return _answer(500, {"error": "the board could not save its settings"}, route=route, box=box)
        return _answer(*outcome, route=route, box=box)
    return endpoint


def _speech_piece(q: Query) -> tuple[str, int, int | None] | None:
    """The session and seq a piece of audio names, and the got it carries when
    it says one (the highest word number the page has applied in unbroken order,
    else None), or None when any is not one."""
    sid, seq, got = q.one("session"), q.one("seq"), q.one("got")
    if not SPEECH_SESSION.fullmatch(sid) or not seq.isascii() or not seq.isdigit() \
            or int(seq) > SPEECH_SEQ_MAX:
        return None
    if got and (not got.isascii() or not got.isdigit() or int(got) > SPEECH_SEQ_MAX):
        return None
    return sid, int(seq), int(got) if got else None


async def _get_speech(q: Query, _):
    """The providers Settings lists, and whether each has a key kept and
    whether it refused it. Never a key."""
    kept = await run_in_threadpool(_speech_store) or {"provider": "", "keys": {}, "refused": {}}
    names = speech_to_text.PROVIDERS
    return 200, {"provider": kept["provider"] or next(iter(names)),
                 "providers": [{"value": name, "title": provider.title, "key": name in kept["keys"],
                                "refused": name in kept["refused"]}
                               for name, provider in names.items()]}


async def _post_speech_key(q: Query, body: bytes):
    """{"provider", "key"}: the key checked with the provider and kept when
    it takes it, or with "key": null, the provider's key removed. Answers
    {ok}, or 422 {kind: refused} and 502 {kind: unreachable or failed} with
    nothing kept. A key the provider takes but whose account has no credit
    left is kept, and the answer says {ok, kind: no-credit}."""
    try:
        rec = json.loads(body) if body else None
    except ValueError:
        rec = None
    if not isinstance(rec, dict) or set(rec) != {"provider", "key"}:
        return 400, {"error": "bad request"}
    name, key = rec["provider"], rec["key"]
    provider = speech_to_text.PROVIDERS.get(name) if isinstance(name, str) else None
    if provider is None:
        return 400, {"error": "unknown provider"}
    if key is None:
        removed = await run_in_threadpool(_speech_forget, name)
        await _speech.close_provider(name, "key-removed")
        if removed:
            _info("speechkey", provider=name, change="removed")
            await run_in_threadpool(_speech_ring)
        return 200, {"ok": True}
    if not isinstance(key, str) or not SPEECH_KEY.fullmatch(key):
        return 400, {"error": "bad key"}
    kind = await provider.check_key(key)
    if kind not in ("ok", "no-credit"):
        _info("speechkey", provider=name, change="not-added", result=kind)
        return (422 if kind == "refused" else 502), {"kind": kind}
    await run_in_threadpool(_speech_keep, name, key)
    _info("speechkey", provider=name, change="added", result=None if kind == "ok" else kind)
    await run_in_threadpool(_speech_ring)
    return 200, {"ok": True, **({"kind": kind} if kind != "ok" else {})}


async def _post_speech_provider(q: Query, body: bytes):
    """{"provider"}: the provider in use, one a key is kept for. Answers {ok},
    409 {kind: no-key} with no key kept for it. Sessions already open go on
    with the provider they began with."""
    try:
        rec = json.loads(body) if body else None
    except ValueError:
        rec = None
    if not isinstance(rec, dict) or set(rec) != {"provider"}:
        return 400, {"error": "bad request"}
    name = rec["provider"]
    if not isinstance(name, str) or name not in speech_to_text.PROVIDERS:
        return 400, {"error": "unknown provider"}
    kept = await run_in_threadpool(_speech_store)
    if not kept or name not in kept["keys"]:
        return 409, {"kind": "no-key"}
    if await run_in_threadpool(_speech_use, name):
        _info("speechkey", provider=name, change="selected")
        await run_in_threadpool(_speech_ring)
    return 200, {"ok": True}


async def _post_speech_start(q: Query, _):
    """A session opened on the provider in use, for the card named box:
    {session, resend: true}; its connection is made in the background, and a
    failure comes back on the next piece's answer. 409 {kind: no-key} with none
    kept, 429 {kind: busy} with MOST_SESSIONS open."""
    if not speech_to_text.ws_client.available():
        return 503, {"error": "speech to text is off: wsproto is not installed"}
    kept = await run_in_threadpool(_speech_store)
    if not kept or kept["provider"] not in kept["keys"]:
        return 409, {"kind": "no-key"}
    box = q.one("box")
    sid, kind = _speech.start(speech_to_text.PROVIDERS[kept["provider"]], kept["keys"][kept["provider"]],
                              box if _incident_box(box) else "")
    if sid is None:
        return 429, {"kind": kind}
    # resend: this board holds late pieces, waits for the pieces before an end and
    # answers an end sent again, so a page may send an end at once and send a
    # piece again until it is answered (an older board does none of it)
    return 200, {"session": sid, "resend": True}


async def _post_speech_audio(q: Query, body: bytes):
    """One piece of audio, 16 kHz 16-bit mono PCM: {events: [{kind: update
    or final, text, n}], error: kind when the provider failed}, with every
    event above got when the page says it; 410 {kind: ended} for a session
    that is gone (with the words kept for the page)."""
    piece = _speech_piece(q)
    if piece is None:
        return 400, {"error": "bad session or piece"}
    if len(body) % 2:
        return 400, {"error": "audio comes in whole 16-bit samples"}
    sid, seq, got = piece
    return await _speech.audio(sid, seq, body, got)


async def _post_speech_end(q: Query, body: bytes):
    """The last piece (or none), then the last words: {events, done: true}; an end
    sent again is answered from what is kept, 410 {kind: ended, events, done: true}."""
    piece = _speech_piece(q)
    if piece is None:
        return 400, {"error": "bad session or piece"}
    if len(body) % 2:
        return 400, {"error": "audio comes in whole 16-bit samples"}
    sid, seq, got = piece
    return await _speech.end(sid, seq, body, got)


# ---- the daily usage counts -------------------------------------------------------
# Once a day the board sends one small message of counts about the day before
# to the Facilitator project in PostHog: usage_counts.py says what and lists
# every field. It runs on a thread of its own,
# never on a request. The switch is one of the board's settings, usagecounts,
# on unless it says "0", so the Mac's settings page and the phone's drawer both
# turn it off. usage-counts.json holds only the last day already dealt with;
# usage-install.json holds the install's random id and, after a yes to feedback
# mail, the email and the profile's answers that go with it (POST /profile, and
# the email alone through POST /usage/email below); usage-active.json holds
# the minutes the person was active, by device, noted when POST /active takes a
# page's report or the person sends a message, at every log level and with the
# switch off: the current day's minutes, each day before it as two totals, and
# the time the file was first made; usage-phone.json, which an earlier version
# kept of when the phone app opened, is taken away when the board starts;
# usage-baseline.json says the one token_baseline message has gone. All are
# readable only by this account and ignored by git. The token numbers come from the token counter
# (_ledger, tokens.py), read on the thread only when a day is due or the
# baseline has not gone, and only while sharing is on; the board's first day
# is _installed_day's.
# usage_counts.py is imported only here, so a copy of the board without it, as
# the tests' fixtures make, sends nothing at all, and one without tokens.py
# sends no token numbers.
USAGE_MARKER = DATA / "usage-counts.json"
USAGE_INSTALL = DATA / "usage-install.json"
USAGE_ACTIVE = DATA / "usage-active.json"
USAGE_BASELINE = DATA / "usage-baseline.json"
USAGE_SETTING = "usagecounts"
USAGE_EMAIL_BODY_MAX = 2048
_usage_sender = None   # the one Sender, made at boot; the thread and the route share it


def _usage_sharing() -> bool:
    with _settings_lock:
        return _settings_file()["values"].get(USAGE_SETTING) != "0"


def _start_usage_counts() -> None:
    global _usage_sender
    try:
        import usage_counts
    except ImportError:
        return

    def token_tally():
        return _ledger().tally()

    def usage_log(kind, **fields):
        # sent and forgotten are the usual run of things; any other outcome
        # went wrong, and a board logging errors only must write it down too
        (_info if fields.get("outcome") in ("sent", "forgotten", "removed") else _error)(kind, **fields)

    sender = usage_counts.Sender(transcript=TRANSCRIPT_PATH, marker=USAGE_MARKER,
                                 index_html=HERE / "index.html", sharing=_usage_sharing, log=usage_log,
                                 install_file=USAGE_INSTALL, active_file=USAGE_ACTIVE,
                                 tokens=token_tally if (HERE / "tokens.py").is_file() else None,
                                 installed=_installed_day, baseline_file=USAGE_BASELINE)
    _usage_sender = sender
    sender.begin()   # the active file's since time, and the old phone file taken away
    threading.Thread(target=sender.run, args=(_STOPPING,), name="usage-counts", daemon=True).start()


ACTIVE_AGE = re.compile(r"[0-9]{1,3}")
ACTIVE_REFUSED = "Only the board's own pages and the signed-in phone report activity."


def _post_active(q: Query, _):
    """A page is in front and its last touch, key, scroll or spoken word was
    age seconds ago: the current minute is active for the device the request's
    door says (the phone through the phone's door, else the Mac). The route
    takes no body and one age, a whole number from 0 to 120, so a page cannot
    carry anything else in. Only the board's own pages on this Mac and the
    signed-in phone may ask; an agent, the agent door and the operator are
    refused. The minute is kept by usage_counts.Sender.active, at every log
    level and with the counts switch off; without it nothing is kept."""
    if q.agent or q.operator or not ((q.local and q.same_origin) or q.gated):
        return 403, {"error": ACTIVE_REFUSED}
    ages = q.get("age") or []
    if len(ages) != 1 or not ACTIVE_AGE.fullmatch(ages[0]) or int(ages[0]) > 120:
        return 400, {"error": "age is a whole number of seconds, 0 to 120"}
    if _usage_sender is not None:
        _usage_sender.active("phone" if q.gated else "mac", int(ages[0]))
    return 200, {"ok": True}


def _post_usage_email(q: Query, text: str):
    """The onboarding's yes to feedback mail: {"email": ..., "yes": true}. Only
    a page on this Mac may ask, as with the Spotify sign-in. The address is
    kept and sent by usage_counts.Sender.link_email and is neither logged nor
    answered back; a refusal below names the reason and nothing else."""
    if not q.local or _usage_sender is None:
        return 404, {"error": "not found"}
    if not q.same_origin:
        return 403, {"error": "origin refused"}
    try:
        rec = json.loads(text) if text else None
    except ValueError:
        rec = None
    if not isinstance(rec, dict) or set(rec) != {"email", "yes"}:
        return 400, {"error": "bad request"}
    outcome = _usage_sender.link_email(rec["email"], rec["yes"])
    if outcome == "no":
        return 400, {"error": "needs a yes"}
    if outcome == "bad":
        return 400, {"error": "not an email address"}
    if outcome == "unsaved":
        return 500, {"error": "could not be saved"}
    return 200, {"ok": True, "sent": outcome == "sent"}


# ---- the feedback box --------------------------------------------------------------
# Settings, Improvements holds a box the person writes feedback in (the Mac
# board and the phone). Pressing send, and letting the page's three seconds to
# cancel pass, calls POST /feedback, which sends one "feedback sent" message to
# PostHog through the usage sender (send_feedback in usage_counts.py) with the
# words, the install id, the version, and the profile's name and email as the
# person's properties. It is the one message with words in it, it goes whether
# or not the daily counts switch is on, and its words are never logged.
FEEDBACK_BODY_MAX = 40960   # bytes: 5000 characters, up to 4 bytes each, and the JSON round them


def _post_feedback(q: Query, text: str):
    """{"message": "<words>"}. Answered to a page on this Mac that names its
    own origin and to the signed-in phone (the bridge gate has checked it), to
    nothing else. The name and the email are read from the profile here, not
    taken from the page, and both must be there. A refusal says why, never the
    words; the log line says the outcome and how many characters, nothing more."""
    if _usage_sender is None:
        return 404, {"error": "not found"}
    if not ((q.local and q.same_origin) or q.gated):
        return 403, {"error": "origin refused"}
    try:
        rec = json.loads(text) if text else None
    except ValueError:
        rec = None
    if not isinstance(rec, dict) or set(rec) != {"message"} or not isinstance(rec["message"], str):
        return 400, {"error": "bad request"}
    profile = _profile_read()
    outcome = _usage_sender.send_feedback(rec["message"], {"name": profile["name"], "email": profile["email"]})
    _info("feedback", outcome=outcome, chars=len(rec["message"]))
    if outcome == "sent":
        return 200, {"ok": True}
    if outcome == "empty":
        return 400, {"error": "nothing to send"}
    if outcome == "long":
        return 400, {"error": "too long"}
    if outcome == "noperson":
        return 400, {"error": "fill in your name and email in Profile"}
    if outcome == "unsaved":
        return 500, {"error": "could not be saved"}
    return 502, {"error": "did not send"}


# ---- "Report to developer" -----------------------------------------------------------
# Where something fails on the board's pages (the Mac board and the phone), a
# "Report to developer" button sends one "something failed" event to PostHog,
# through the usage sender (send_report in usage_counts.py), in the one shape
# failure-report.json defines. The page sends the fields it saw: where it failed
# (step), the reason it showed, the raw error and the last lines of the step's
# output; the board adds the version and the macOS version. preview=1 answers the
# properties exactly as they would go, sending nothing, which the page shows
# with its seconds to cancel; without it the report goes. This is the one route
# a report takes while the board runs: a send that does not get through says
# why, and nothing is kept or tried another way. The app's own reports, before
# the board exists, go from the app (desktop/electron/ts/failure-report.ts) and
# never through here. The log line holds the outcome, never a word of it.
REPORT_BODY_MAX = 65536     # bytes: the four texts at their most, up to 4 bytes each, and the JSON round them
REPORT_FIELDS = ("step", "reason", "error", "lines")


def _post_report(q: Query, text: str):
    """{"step", "reason", "error", "lines"}, each text (lines may be a list of
    them), from a page on this Mac that names its own origin or the signed-in
    phone. preview=1 answers {report: the properties}; else the event goes
    and the answer is {ok, report}, or 502 {error, report} with the reason it
    did not get through."""
    if _usage_sender is None:
        return 404, {"error": "not found"}
    if not ((q.local and q.same_origin) or q.gated):
        return 403, {"error": "origin refused"}
    try:
        rec = json.loads(text) if text else None
    except ValueError:
        rec = None
    if not isinstance(rec, dict) or not set(rec) <= set(REPORT_FIELDS) or not isinstance(rec.get("step"), str) \
            or not rec["step"].strip() or any(not isinstance(rec.get(k, ""), (str, list)) for k in REPORT_FIELDS):
        return 400, {"error": "bad request"}
    report = _usage_sender.report_preview(rec)
    if report is None:
        _error("report", outcome="unshaped")
        return 500, {"error": "the report's shape could not be read"}
    if q.one("preview") == "1":
        return 200, {"report": report}
    outcome, why = _usage_sender.send_report(rec)
    _info("report", outcome=outcome)
    if outcome == "sent":
        return 200, {"ok": True, "report": report}
    if outcome == "unshaped":
        return 500, {"error": "the report's shape could not be read"}
    if outcome == "refused":
        return 502, {"error": f"the report service turned it down (status {why})", "report": report}
    return 502, {"error": f"the report service could not be reached ({why})", "report": report}


# ---- the profile -------------------------------------------------------------------
# Who uses this board, in their own words: the name, the email with its yes to
# feedback mail, what they will mostly use Facilitator for and the time zone
# the page reads off the Mac. Kept in profile.json beside state.json,
# readable only by this account and ignored by git, and written only by a page on this Mac.
# Without the yes none of it leaves the Mac. With it, the email and the
# answers go to PostHog as that person's properties, once and then only when
# one changes, through the usage sender (link_person in usage_counts.py), and
# never with a daily message; taking the yes back sends nothing more.
#
# A profile that is missing or has no name is a board nobody has been through
# the onboarding on: /board-settings.js says so, and the Mac board puts the
# onboarding up before it can be used (see the onboarding below).
PROFILE_PATH = DATA / "profile.json"
PROFILE_BODY_MAX = 8192
PROFILE_TEXT_MAX = {"name": 200, "work": 2000}
# the picture the Mac's Settings page shows in Profile: one of twelve, by the
# number the page draws it by (19 to 30), drawn by chance the first time a page
# on this Mac asks for the profile and kept in profile.json for good. A kept
# number outside the twelve (the earlier set, 3 to 5) reads as none, so the next
# such ask draws afresh from these. It is never set by a request and never part
# of what the usage sender tells PostHog
PROFILE_PICTURES = tuple(range(19, 31))
TIME_ZONE_MAX = 64
TIME_ZONE = re.compile(r"[A-Za-z0-9_+\-]+(?:/[A-Za-z0-9_+\-]+){0,3}")
PROFILE_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
# the same rule as usage_counts.clean_email, here too because a copy of the
# board without usage_counts.py still keeps a profile
EMAIL_PART = r"[^@\s\x00-\x1f\x7f]+"
EMAIL_ADDRESS = re.compile(f"{EMAIL_PART}@{EMAIL_PART}\\.{EMAIL_PART}")
EMAIL_MAX = 254
_profile_lock = threading.Lock()


def _clean_email(value) -> str | None:
    if not isinstance(value, str):
        return None
    address = value.strip()
    return address if len(address) <= EMAIL_MAX and EMAIL_ADDRESS.fullmatch(address) else None


def _clean_text(value, cap: int) -> str | None:
    """Text as the profile keeps it, trimmed, or None for what is not one:
    nothing, blank, past its cap or holding a control character other than a
    tab or a new line."""
    if not isinstance(value, str) or PROFILE_CONTROL.search(value):
        return None
    text = value.strip()
    return text if text and len(text) <= cap else None


def _clean_time_zone(value) -> str | None:
    return value if isinstance(value, str) and len(value) <= TIME_ZONE_MAX and TIME_ZONE.fullmatch(value) else None


def _profile_read() -> dict:
    """The profile as kept, every field present. A file that is missing,
    unreadable or not a profile reads as an empty one, which is a board the
    onboarding has not been through; a field that does not pass its own rule
    reads as not given."""
    rec = {"name": None, "email": None, "email_yes": False, "work": None, "time_zone": None, "picture": None}
    try:
        raw = json.loads(PROFILE_PATH.read_text())
    except (OSError, ValueError):
        return rec
    if not isinstance(raw, dict):
        return rec
    for key, cap in PROFILE_TEXT_MAX.items():
        rec[key] = _clean_text(raw.get(key), cap)
    rec["email"] = _clean_email(raw.get("email"))
    rec["email_yes"] = raw.get("email_yes") is True and rec["email"] is not None
    rec["time_zone"] = _clean_time_zone(raw.get("time_zone"))
    picture = raw.get("picture")
    rec["picture"] = picture if type(picture) is int and picture in PROFILE_PICTURES else None
    return rec


def _profile_complete(rec: dict) -> bool:
    return bool(rec["name"])


def _profile_first_name() -> str | None:
    """The first word of the profile's name as typed, or None for no name:
    what an agent on one of the person's servers is given when it joins
    (POST /remote/join), and nothing else of the profile. The skill's helper
    gives an agent on this Mac the same word, read from this file itself."""
    with _profile_lock:
        name = _profile_read()["name"]
    return name.split()[0] if name else None


_profile_seen: tuple = (None, False)   # (the file's stamp, complete) as last read


def _profile_needed() -> bool:
    """Whether the onboarding is still to be done on this board: no complete
    profile. Asked on every /state and by the board clock every second, so
    the file is read again only when its stamp has moved; a missing file is
    always a board that needs it."""
    global _profile_seen
    try:
        seen = PROFILE_PATH.stat()
    except OSError:
        return True
    stamp = (seen.st_mtime_ns, seen.st_size, seen.st_ino)
    if _profile_seen[0] != stamp:
        with _profile_lock:
            _profile_seen = (stamp, _profile_complete(_profile_read()))
    return not _profile_seen[1]


def _profile_write(rec: dict) -> None:
    """profile.json the way settings.json is written: a temp file beside it,
    readable only by this account, flushed to the disk, then one rename."""
    tmp = PROFILE_PATH.with_name("profile.json.tmp")
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(json.dumps(rec, indent=1) + "\n")
            f.flush()
            _durable_fsync(f.fileno())
        os.replace(tmp, PROFILE_PATH)
    except OSError as e:
        tmp.unlink(missing_ok=True)
        _error("savefail", step="profile", reason=e.strerror or type(e).__name__)
        raise SaveFailed("profile") from e


def _profile_answer(rec: dict) -> dict:
    return {"name": rec["name"], "email": rec["email"], "emailYes": rec["email_yes"], "work": rec["work"],
            "timeZone": rec["time_zone"], "picture": rec["picture"], "complete": _profile_complete(rec)}


def _profile_person(rec: dict) -> dict:
    """The person properties the usage sender keeps and tells PostHog under
    the yes: the profile's fields by PostHog's names, the ones given only."""
    named = {"email": rec["email"], "name": rec["name"], "work": rec["work"], "time_zone": rec["time_zone"]}
    return {key: value for key, value in named.items() if value is not None}


def _profile_link(rec: dict) -> None:
    """The usage sender's record follows the profile's yes. With the yes, the
    email and the answers go to link_person, which keeps them now and tells
    PostHog, on a thread of its own, only what it has not been told, so a save
    that changed nothing it holds sends nothing and no save waits on PostHog;
    without it, a yes kept there is forgotten and nothing is sent."""
    sender = _usage_sender
    if sender is None:
        return
    if rec["email_yes"]:
        sender.link_person(_profile_person(rec), True, wait=False)
    else:
        sender.unlink_email()


def _get_profile(q: Query, _):
    with _profile_lock:
        rec = _profile_read()
        if q.local and rec["picture"] is None and _profile_complete(rec):
            # the first page on this Mac to need the picture draws it, once
            rec["picture"] = random.choice(PROFILE_PICTURES)
            try:
                _profile_write(rec)
            except SaveFailed:
                rec["picture"] = None   # not kept, so not shown as if it were
        return 200, _profile_answer(rec)


def _post_profile(q: Query, text: str):
    """Sets the named fields and keeps the rest. Only a page on this Mac may
    write, as with the usage email: the phone shows the profile and leaves it
    to the Mac. A refusal names the field, never what it held."""
    if not q.local:
        return 404, {"error": "not found"}
    if not q.same_origin:
        return 403, {"error": "origin refused"}
    try:
        changes = json.loads(text) if text else None
    except ValueError:
        changes = None
    # agent is no longer part of the profile; a write that still has it is taken and the value dropped
    if not isinstance(changes, dict) or not changes or \
            not set(changes) <= {"name", "email", "emailYes", "work", "agent", "timeZone"}:
        return 400, {"error": "bad profile"}
    new = {}
    for key, cap in PROFILE_TEXT_MAX.items():
        if key not in changes:
            continue
        value = changes[key]
        if value is None or (isinstance(value, str) and not value.strip()):
            new[key] = None
            continue
        text = _clean_text(value, cap)
        if text is None:
            return 400, {"error": "bad " + key}
        new[key] = text
    if "email" in changes:
        value = changes["email"]
        if value is None or (isinstance(value, str) and not value.strip()):
            new["email"] = None
        else:
            new["email"] = _clean_email(value)
            if new["email"] is None:
                return 400, {"error": "not an email address"}
    if "emailYes" in changes:
        if not isinstance(changes["emailYes"], bool):
            return 400, {"error": "bad yes"}
        new["email_yes"] = changes["emailYes"]
    if "timeZone" in changes:
        value = changes["timeZone"]
        if value is not None and _clean_time_zone(value) is None:
            return 400, {"error": "bad time zone"}
        new["time_zone"] = value
    with _profile_lock:
        rec = {**_profile_read(), **new}
        if not rec["name"]:
            return 400, {"error": "a name is needed"}
        if rec["email"] is None:
            if new.get("email_yes") is True:
                return 400, {"error": "a yes needs an email"}
            rec["email_yes"] = False   # the yes goes with the address
        _profile_write(rec)
        _info("profile", fields=",".join(sorted(new)), yes=rec["email_yes"])
    # outside the lock: taking the yes back waits for an identify already on its way
    _profile_link(rec)
    return 200, {"ok": True, **_profile_answer(rec)}


# ---- the onboarding ---------------------------------------------------------------
# What a Mac board shows first while its profile is not complete: the mock's
# run of real cards (onboarding.html), laid over the whole board in a frame of
# its own until the closing card is marked done and the profile is saved. It
# makes the sample project below, which the board keeps unlisted, and the
# board lands on its home page when it ends.
ONBOARDING_PAGE = HERE / "onboarding.html"
ONBOARDING_VERSION_SLOT = b'<meta name="facilitator-version" content="">'
BOARD_VERSION = re.compile(rb'id="npversion">(v[0-9]+\.[0-9]+\.[0-9]+)<')


def _get_onboarding(q: Query, _):
    # the Welcome card's lockup carries the board's own version, read where the
    # board keeps it (#npversion in index.html) rather than written twice
    if not q.local:
        return 404, {"error": "not found"}
    if not ONBOARDING_PAGE.is_file():
        return 404, {"error": "not found"}
    page = ONBOARDING_PAGE.read_bytes()
    try:
        found = BOARD_VERSION.search((HERE / "index.html").read_bytes())
    except OSError:
        found = None
    if found:
        page = page.replace(ONBOARDING_VERSION_SLOT,
                            b'<meta name="facilitator-version" content="' + found.group(1) + b'">', 1)
    return 200, page, "text/html; charset=utf-8"


# The sample project: a folder in the home folder holding the two folders every
# project here keeps beside its work, its internal folder (notes and reports
# that never get pushed, <folder>-internal) and its wiki (<folder>-wiki), each
# with one short example. Made the first time the onboarding asks and it is
# missing, and never touched again: a folder, a file or a link already holding
# the name is left exactly as it is.
# Its lane is made with it, as POST /project makes any, and marked sample on
# its record: the board keeps it, with its Omni Ticket #1, but no list of
# projects shows it and nothing opens it (sampleLane in card-logic.js). A lane
# an older board made on the folder before the mark is marked once by _migrate
# (SAMPLE_FLAG_VERSION); one opened on the folder by hand after that is an
# ordinary project.
SAMPLE_NAME = "facilitator-sample"
SAMPLE_FLAG_VERSION = 1
SAMPLE_FILES = {
    f"{SAMPLE_NAME}-internal/example-note.md": (
        "# Example note\n\n"
        "This is the project's internal folder. It holds what you and your agents write while\n"
        "working: notes, plans, reports and screenshots. None of it is meant to be shared or\n"
        "pushed.\n\n"
        "A good habit is one folder per piece of work, named for the card and the date, with a\n"
        "short report inside saying what was done and what is left.\n"),
    f"{SAMPLE_NAME}-wiki/example-page.md": (
        "# Example page\n\n"
        "This is the project's wiki. It holds what stays true for a while: how the project is\n"
        "laid out, how to run it, and the decisions behind it.\n\n"
        "Keep each page short and about one thing, and change it when the project changes.\n"),
}


def _make_sample(home: Path) -> tuple[Path, bool]:
    """The sample project's folder and whether it was made now. Built in a
    hidden folder beside it and renamed into place, so it is either all there
    or not there at all; a name that turns up taken meanwhile wins. Raises
    FileExistsError when something that is not a folder holds the name."""
    root = home / SAMPLE_NAME
    if root.is_symlink() or root.exists():
        if root.is_dir():
            return root, False
        raise FileExistsError(SAMPLE_NAME)
    build = Path(tempfile.mkdtemp(prefix=f".{SAMPLE_NAME}-", dir=home))
    try:
        for rel, text in SAMPLE_FILES.items():
            (build / rel).parent.mkdir(parents=True, exist_ok=True)
            (build / rel).write_text(text)
        os.chmod(build, 0o755)   # mkdtemp makes it readable only by this account; it is an ordinary folder
        if root.is_symlink() or root.exists():
            return _make_sample(home)
        os.rename(build, root)
    finally:
        shutil.rmtree(build, ignore_errors=True)
    return root, True


def _sample_folder() -> str:
    """The sample's folder as POST /project keeps a lane's, resolved."""
    root = Path.home() / SAMPLE_NAME
    try:
        return str(root.resolve())
    except (OSError, RuntimeError):
        return str(root)


def _sample_lane(path: str, made: bool = False):
    """The sample's lane, marked sample: the one already marked, or a new one
    on its folder. Looked for and made in one hold of the lock, so two runs
    at once make one. A folder the board made just now, holding only its own
    files, is trusted (see "folder trust"). Answers as _post_project does."""
    with _lock:
        trusted = made and _trust("", path, "sample")
        for p in _state.get("projects", []):
            if isinstance(p, dict) and p.get("sample"):
                if trusted:
                    _save()
                return 200, {"ok": True, "id": p["id"]}
        return _post_project(Query({"name": [SAMPLE_NAME]}), path, sample=True)


def _post_onboarding_sample(q: Query, _):
    if not q.local:
        return 404, {"error": "not found"}
    if not q.same_origin:
        return 403, {"error": "origin refused"}
    try:
        root, made = _make_sample(Path.home())
    except FileExistsError:
        return 409, {"error": "the name is taken by something that is not a folder"}
    except OSError as e:
        _error("sample", reason=e.strerror or type(e).__name__)
        return 500, {"error": "the sample project could not be made"}
    _info("sample", made=made)
    # resolved, the way POST /project keeps a lane's folder
    path = str(root.resolve())
    status, lane = _run_state_request(_sample_lane, path, made)
    if status != 200:
        return status, lane
    return 200, {"ok": True, "path": path, "made": made, "id": lane["id"]}


# ---- the startup sound --------------------------------------------------------------
# The first run's sound, which the Mac board starts as its startup globe
# crosses to the onboarding (introSound in index.html), once on a board. A page
# may not sound before any click or key in Chrome as facilitator run opens it
# (Chrome's autoplay policy), so the page says which of the two plays it: the
# page itself, its own Web Audio context running ("page"), or the Mac ("mac"),
# which plays STARTUP_SOUND, the same sound rendered offline from the page's
# code, with afplay. Either way the note it leaves in data/ is the board's word
# that the sound came, and it never comes again: /board-settings.js says it is
# still to come only while the onboarding is still to do and there is no note.
STARTUP_SOUND = HERE / "assets" / "startup-sound.wav"
STARTUP_SOUND_NOTE = DATA / "startup-sound.json"
AFPLAY = "/usr/bin/afplay"
_startup_sound_lock = threading.Lock()


def _startup_sound_due() -> bool:
    return not os.path.lexists(STARTUP_SOUND_NOTE)


def _post_startup_sound(q: Query, text: str):
    if not q.local:
        return 404, {"error": "not found"}
    if not q.same_origin:
        return 403, {"error": "origin refused"}
    if text not in ("page", "mac"):
        return 400, {"error": "say page or mac"}
    with _startup_sound_lock:
        # only on the first run, and only once
        if not _profile_needed() or not _startup_sound_due():
            return 200, {"ok": True, "played": False}
        if text == "mac":
            if sys.platform != "darwin" or not STARTUP_SOUND.is_file():
                return 501, {"error": "the Mac cannot play the startup sound here"}
            try:
                proc = subprocess.Popen([AFPLAY, str(STARTUP_SOUND)], stdin=subprocess.DEVNULL,
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                        start_new_session=True)
            except OSError as e:
                _error("startupsound", reason=e.strerror or type(e).__name__)
                return 500, {"error": "the startup sound could not be played"}
            threading.Thread(target=proc.wait, name="startup-sound", daemon=True).start()
        try:
            fd = os.open(STARTUP_SOUND_NOTE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                f.write(json.dumps({"played": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": text}) + "\n")
        except OSError as e:
            _error("startupsound", step="note", reason=e.strerror or type(e).__name__)
    _info("startupsound", by=text)
    return 200, {"ok": True, "played": True, "by": text}


# ---- the update -------------------------------------------------------------------
# The board looks for a newer version of itself when it starts and then once a
# day, and when there is one the Mac board asks the person whether to update
# (updateView in card-logic.js). A look reads the version label (#npversion) in
# index.html on GitHub's main, with no token, and stops reading at the label.
# It is made only on a checkout that `facilitator update` would bring up to
# GitHub's main: on a branch that follows main, with no uncommitted changes and
# no commits of its own on top. Any other checkout, a developer's on another
# branch above all, never asks GitHub and never shows the pop-up. The
# updatecheck setting, "0" when off, turns the looks and the pop-up off. A look
# that fails waits an hour before the next, twice as long after each failure
# in a row, and never longer than a day.
#
# update-check.json beside state.json keeps what the looks found and the
# person's "Remind me later": {checked, latest, failures, retry, later}, later
# being the time the offer may come back, the next day's look.
#
# Yes starts `facilitator update` as a process of its own, on python3 from PATH
# and not .venv's, since the update may build .venv again under the board; only
# a Mac without Apple's developer tools, where /usr/bin/python3 cannot be run,
# falls back to .venv's (mac_tools.py). It runs in a session of its own, so a
# restart it makes does not take it down, with its output going to
# update-output.txt beside state.json and never to a pipe back here.
# Started this way, the update writes the stage it has reached on lines of
# their own (@stage downloading, setting-up, updating-app, restarting),
# restarts the board only when the board's own code changed, and opens one
# window only when no open tab could be reached and no window key is kept.
# GET /update
# reads those lines, and how the update ended when it ends under this server: a
# page-only update ends with this server still running, and the page reloads;
# one that restarts the board ends this server, and the page reloads once a
# server of another run (another epoch) answers.
#
# For tests, FACILITATOR_UPDATE_SOURCE names a stand-in for GitHub's main on
# this Mac (an http address on 127.0.0.1 or localhost; anything else is
# ignored), and FACILITATOR_UPDATE_EVERY, honoured only beside such a
# stand-in, the seconds between looks in place of a day.
#
# The downloaded app's board folder (program.json says "layout": "app", and it
# is no Facilitator Uno board, whose uno.json names a cloned folder) has no git:
# the app replaces itself (desktop/electron/ts/app-update.ts). There a look reads
# the update file for this Mac's chip on the one release tagged "updates"
# (app/release-feed.json names the file and where it is published), in
# Squirrel.Mac's form, and takes its currentRelease as the latest version; with
# the stand-in, the same file by its name at the stand-in's address. The setting,
# the back-off and Remind me later are the same, so one setting governs the
# board's looks and the app's download. No "Update Facilitator?" is put up: GET
# /update hands the app the newer version and the file's address, the app
# downloads the update by itself and says how that went (POST /update/app), and
# the readings carry the line that it is ready, or that it could not be
# downloaded, for the pop-up. POST /update/look, which `facilitator update`
# calls, looks at once and clears Remind me later.
#
# The ready line is offered at a quiet moment. The reading that carries it says
# whether nothing of any agent runs on this Mac (quiet, _agents_quiet): no card
# a lane holds, and the Mac operator's own word, written to quiet.json every few
# seconds, that none of its agents has a turn, subagent, command or request for
# the person's OK going (the test going off and a handoff's safe moment use, in
# app/agent_operator/lanes.py). The page shows the pop-up only while that is so
# and the person has pressed no key and is not talking to speech to text for a
# few seconds; while it is not, it waits and looks again with each reading. Later
# on it keeps it down for 24 hours, then it is due again at the next quiet moment.
# GET /update says the same word (quiet) to the app, which asks Quit's question
# before Restart now when something runs. Nothing here restarts anything.
UPDATE_MAIN = "https://raw.githubusercontent.com/AsteroidHunter/facilitator/main"
# where main keeps index.html: in app/ since the program moved there, and at
# the top before that, which is where main has it until the move is pushed
UPDATE_PATHS = ("app/index.html", "index.html")
UPDATE_SETTING = "updatecheck"
UPDATE_RECORD = DATA / "update-check.json"
UPDATE_OUTPUT = DATA / "update-output.txt"
UPDATE_DAY = 24 * 60 * 60
UPDATE_RETRY = 60 * 60           # the wait after a look that failed, doubled each time
UPDATE_TICK = 60                 # seconds between the thread's glances at the clock
UPDATE_TIMEOUT = 20
UPDATE_READ_MAX = 4 * 1024 * 1024   # bytes read looking for the label before giving up
UPDATE_STAGES = ("downloading", "setting-up", "updating-app", "restarting")
# a refusal's command to try again: a line of two spaces and a facilitator command,
# right under a first line that ends in a colon
UPDATE_COMMAND = re.compile(r"^  (facilitator(?: [a-z][a-z-]*)*)\s*$")
VERSION_LABEL = re.compile(r"v(\d+)\.(\d+)\.(\d+)")
_update_lock = threading.Lock()
_update_kept: dict | None = None   # update-check.json as last written
_update_due = 0.0                  # when the next look is due
_update_fit: str | None = "unknown"   # None while the checkout can update, else why not
_update_proc = None                # the update this server started
_update_from: str | None = None    # the version the board showed when it started
# the downloaded app's layout (above)
UPDATE_FEED = HERE / "release-feed.json"
UPDATE_CHIPS = {"arm64": "arm64", "x86_64": "x64"}   # os.uname().machine to the update file's {arch}
UPDATE_FEED_MAX = 64 * 1024        # bytes of the update file read before it is refused as too large
RELEASE_VERSION = re.compile(r"\d+\.\d+\.\d+")
OPERATOR_QUIET = DATA / "operator" / "quiet.json"   # the Mac operator's word that none of its agents runs
QUIET_FRESH = 30.0                 # seconds the operator's word counts, written every few seconds
# what the app says of its download: asked Squirrel.Mac, downloading, downloaded
# (applied the next time the app starts), failed, or told there was nothing newer
UPDATE_APP_STATES = ("checking", "downloading", "downloaded", "failed", "current")
_update_layout: tuple = (None, None)   # (what the answer was worked out from, the update file's address or None)
_update_app: dict | None = None    # {state, version} as the app last said it, for this run of the board
_update_asked: str | None = None   # the newer version a look asked for by hand found (facilitator update)
_update_looking = threading.Lock()   # one look at a time: the clock's and POST /update/look's


def _update_source() -> tuple[str, float]:
    """Where main is read and the seconds between looks: GitHub and a day,
    unless the test variables name a stand-in on this Mac."""
    stub = os.environ.get("FACILITATOR_UPDATE_SOURCE", "").strip().rstrip("/")
    try:
        where = urlparse(stub)
        ours = where.scheme == "http" and where.hostname in ("127.0.0.1", "localhost") and where.port is not None
    except ValueError:
        ours = False
    if not ours:
        return UPDATE_MAIN, UPDATE_DAY
    try:
        every = float(os.environ.get("FACILITATOR_UPDATE_EVERY", ""))
    except ValueError:
        every = 0.0
    return stub, every if every > 0 else UPDATE_DAY


UPDATE_SOURCE, UPDATE_EVERY = _update_source()


def _version_key(label) -> tuple[int, int, int] | None:
    """v0.2.513 as (0, 2, 513), to be compared number by number; None for
    anything that is not such a label."""
    found = VERSION_LABEL.fullmatch(label.strip()) if isinstance(label, str) else None
    return tuple(int(n) for n in found.groups()) if found else None


def _newer(latest, current) -> bool:
    """Whether latest is a higher version than current. Never when either
    cannot be read: an offer is only made when it is certain."""
    a, b = _version_key(latest), _version_key(current)
    return a is not None and b is not None and a > b


_version_seen: tuple = (None, None)   # (index.html's stamp, the label read from it)


def _board_version() -> str | None:
    """The version the board shows, read from index.html as it is on disk now,
    so a page-only update is seen without a restart; read again only when the
    file has changed."""
    global _version_seen
    page = HERE / "index.html"
    try:
        seen = page.stat()
        stamp = (seen.st_mtime_ns, seen.st_size, seen.st_ino)
        if _version_seen[0] != stamp:
            found = BOARD_VERSION.search(page.read_bytes())
            _version_seen = (stamp, found.group(1).decode() if found else None)
    except OSError:
        return None
    return _version_seen[1]


def _update_wanted() -> bool:
    with _settings_lock:
        return _settings_file()["values"].get(UPDATE_SETTING) != "0"


def _command_python() -> str:
    """The Python the command runs on (see mac_tools.command_python): python3
    on PATH when it can be run, else this folder's own."""
    import mac_tools
    return mac_tools.command_python()


def _update_git(*args: str) -> str | None:
    """One git command in this checkout, read only; its output, or None when
    it failed."""
    import mac_tools
    git = mac_tools.real_git()
    if git is None:
        return None
    try:
        done = subprocess.run([git, "-C", str(CLONE), "--no-optional-locks", *args],
                              capture_output=True, text=True, errors="replace", timeout=10,
                              stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return None
    return done.stdout.strip() if done.returncode == 0 else None


def _update_app_address() -> str | None:
    """The update file's address for the downloaded app's board folder, worked
    out afresh: from release-feed.json and this Mac's chip, or the file by its
    name at the test stand-in. None for any other folder, a chip with no update
    file, or a feed file that cannot be read."""
    try:
        program = json.loads((CLONE / "program.json").read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(program, dict) or program.get("layout") != "app":
        return None
    if uno is not None and uno.is_uno_board(CLONE):
        return None
    arch = UPDATE_CHIPS.get(os.uname().machine)
    try:
        feed = json.loads(UPDATE_FEED.read_text())
    except (OSError, ValueError):
        return None
    if arch is None or not isinstance(feed, dict):
        return None

    def fill(pattern, values):
        if not isinstance(pattern, str):
            raise KeyError(pattern)
        return re.sub(r"\{([a-z_]+)\}", lambda m: values[m.group(1)], pattern)

    try:
        name = fill(feed.get("update_file"), {"arch": arch})
        if UPDATE_SOURCE != UPDATE_MAIN:
            return f"{UPDATE_SOURCE}/{name}"
        return fill(feed.get("update_address"), {"repository": feed["repository"], "update_tag": feed["update_tag"],
                                                 "file": name})
    except (KeyError, TypeError):
        return None


def _update_app_feed() -> str | None:
    """The one place the downloaded app's layout is told apart for the update
    (the layout, above): the address of the update file for this Mac's chip in
    the app's board folder, else None. Worked out again only when program.json
    changes, since every reading asks."""
    global _update_layout
    try:
        seen = (CLONE / "program.json").stat()
    except OSError:
        return None
    stamp = (str(CLONE), UPDATE_SOURCE, seen.st_mtime_ns, seen.st_size, seen.st_ino)
    if _update_layout[0] != stamp:
        _update_layout = (stamp, _update_app_address())
    return _update_layout[1]


def _update_checkout() -> str | None:
    """None when `facilitator update` would bring this checkout up to GitHub's
    main, else the word for why not: a Facilitator Uno board, whose program
    comes from its cloned folder after each merge ("uno", asked first, before
    anything else that may tell a board can update), not a checkout of its
    own, on no branch, on a branch that does not follow main, with uncommitted
    changes, or with commits of its own on top of main, which the update's
    fast-forward pull would refuse. The downloaded app's board folder can
    always update: the app does it."""
    if uno is not None and uno.is_uno_board(CLONE):
        return "uno"
    if _update_app_feed():
        return None
    top = _update_git("rev-parse", "--show-toplevel")
    if not top or os.path.realpath(top) != os.path.realpath(CLONE):
        return "notcheckout"
    branch = _update_git("symbolic-ref", "--short", "-q", "HEAD")
    if not branch:
        return "nobranch"
    if (_update_git("config", "--get", f"branch.{branch}.merge") != "refs/heads/main"
            or not _update_git("config", "--get", f"branch.{branch}.remote")):
        return "notmain"
    status = _update_git("status", "--porcelain", "--untracked-files=no")
    if status is None:
        return "unreadable"
    if status:
        return "changed"
    if _update_git("rev-list", "--count", "@{upstream}..HEAD") != "0":
        return "ahead"
    return None


def _update_read() -> dict:
    """update-check.json as kept, read the first time; one that cannot be read
    starts again from nothing. Callers hold _update_lock."""
    global _update_kept
    if _update_kept is None:
        try:
            kept = json.loads(UPDATE_RECORD.read_text())
            _update_kept = kept if isinstance(kept, dict) else {}
        except (OSError, ValueError):
            _update_kept = {}
    return _update_kept


def _update_write(**changes) -> None:
    """Those fields into update-check.json, the rest kept: a temp file beside
    it, then one rename, readable only by this account. A file that cannot be written is said once
    and the board carries on with what it holds. Callers hold _update_lock."""
    global _update_kept
    kept = {**_update_read(), **changes}
    _update_kept = kept
    tmp = UPDATE_RECORD.with_name(UPDATE_RECORD.name + ".tmp")
    try:
        with open(tmp, "w", opener=_private_opener) as out:
            out.write(json.dumps(kept, indent=1))
        os.replace(tmp, UPDATE_RECORD)
    except OSError as e:
        tmp.unlink(missing_ok=True)
        _error("savefail", step="updatecheck", reason=e.strerror or type(e).__name__)


def _update_fetch(base: str, opener=None) -> str:
    """The version label in index.html on main, read until the label and no
    further: the new layout's place first and, when main has nothing there,
    the old one. Raises OSError (urllib's own errors among them) when main
    cannot be read, and ValueError when no file there holds a label."""
    for rel in UPDATE_PATHS:
        ask = urllib.request.Request(f"{base}/{rel}", headers={"User-Agent": "Facilitator"})
        try:
            answer = (opener or urllib.request.urlopen)(ask, timeout=UPDATE_TIMEOUT)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                e.close()
                continue
            raise
        with answer:
            tail, read = b"", 0
            while read < UPDATE_READ_MAX:
                piece = answer.read(65536)
                if not piece:
                    break
                read += len(piece)
                # the label may be cut in two between pieces, so the end of the
                # last piece goes in front of the next
                window = tail + piece
                found = BOARD_VERSION.search(window)
                if found:
                    return found.group(1).decode()
                tail = window[-64:]
        raise ValueError("main's index.html holds no version label")
    raise ValueError("main has no index.html")


def _update_fetch_app(address: str, opener=None) -> str:
    """The latest version the update file at that address names, as a label
    (its currentRelease 0.5.0 as v0.5.0). Raises OSError (urllib's own errors
    among them) when the file cannot be read, and ValueError when it is too
    large or names no version."""
    ask = urllib.request.Request(address, headers={"User-Agent": "Facilitator"})
    with (opener or urllib.request.urlopen)(ask, timeout=UPDATE_TIMEOUT) as answer:
        body = answer.read(UPDATE_FEED_MAX + 1)
    if len(body) > UPDATE_FEED_MAX:
        raise ValueError("the update file is too large")
    try:
        latest = json.loads(body).get("currentRelease")
    except (ValueError, AttributeError):
        raise ValueError("the update file is not an object in JSON") from None
    if not isinstance(latest, str) or not RELEASE_VERSION.fullmatch(latest):
        raise ValueError("the update file names no release version")
    return "v" + latest


def _update_look() -> str:
    """One look, and how it went: skipped, failed or ok. On a checkout that
    cannot update, nothing is asked and the next look is a day on; otherwise
    main's version, or in the downloaded app's board folder the update file's,
    is kept, or the failure is counted and the next look waits an hour, doubled
    with each failure in a row, and never longer than a day. One look runs at a
    time."""
    global _update_due, _update_fit
    with _update_looking:
        now = time.time()
        _update_fit = _update_checkout()
        if _update_fit:
            _debug("updatecheck", outcome="skipped", reason=_update_fit)
            _update_due = now + UPDATE_EVERY
            return "skipped"
        feed = _update_app_feed()
        try:
            latest = _update_fetch_app(feed) if feed else _update_fetch(UPDATE_SOURCE)
        except (OSError, ValueError, http.client.HTTPException) as e:
            why = f"http {e.code}" if isinstance(e, urllib.error.HTTPError) else type(e).__name__
            with _update_lock:
                failures = int(_update_read().get("failures") or 0) + 1
                retry = now + min(UPDATE_RETRY * 2 ** (failures - 1), UPDATE_EVERY)
                _update_write(failures=failures, retry=retry)
            _update_due = retry
            _info("updatecheck", outcome="failed", reason=why, failures=failures, **({"app": True} if feed else {}))
            return "failed"
        with _update_lock:
            _update_write(checked=now, latest=latest, failures=0, retry=None)
        _update_due = now + UPDATE_EVERY
        _info("updatecheck", outcome="ok", latest=latest, version=_board_version(), **({"app": True} if feed else {}))
        return "ok"


def _update_clock() -> None:
    """The looks, on a thread of their own: one as the board starts, unless a
    failure's wait is still running from before, then one a day, each only
    while the setting is on. While an offer stands the checkout is read again
    every tick, so a change made since the look takes the pop-up down. Never
    raises, and the thread is a daemon, so it never holds the board open."""
    global _update_due, _update_fit
    tick = min(UPDATE_TICK, UPDATE_EVERY / 4)
    with _update_lock:
        kept = _update_read()
        retry = kept.get("retry")
        waiting = bool(kept.get("failures")) and isinstance(retry, (int, float)) and retry > time.time()
    _update_due = retry if waiting else time.time()
    while not _STOPPING.is_set():
        try:
            wanted = _update_wanted()
            if wanted and time.time() >= _update_due:
                _update_look()
            elif wanted and _update_waiting():
                _update_fit = _update_checkout()
        except Exception as e:
            _error("updatecheck", outcome="crash", error=type(e).__name__)
            _update_due = time.time() + UPDATE_EVERY
        if _STOPPING.wait(max(0.5, min(tick, _update_due - time.time()))):
            return


def _update_waiting() -> bool:
    """Whether main's version, as last seen, is higher than the board's."""
    with _update_lock:
        latest = _update_read().get("latest")
    return _newer(latest, _board_version())


def _update_running() -> bool:
    return _update_proc is not None and _update_proc.poll() is None


def _reading_version() -> str | None:
    """The version the phone's readings name. While an update this server
    started runs, the one it started from: the pull puts the new pages on disk
    well before the update ends, and a phone that reloaded then would load them
    from the board that is about to stop. So the phone reloads once the update
    has ended under this board (a page-only update) or once the board started
    again on the new code answers."""
    if _update_running():
        return _update_from
    return _board_version()


# The shape of what the native phone app reads from this board, named on
# /app/hello so the app can say when the board is too old or too new for it.
# Bump it whenever anything the app reads changes shape (a field it reads
# renamed, removed or retyped, a route it calls changed), and change the app
# in phone/ in the same merge.
APP_API = 1


def _get_app_hello(q: Query, _):
    """What the native phone app asks first: the board's version, the shape of
    what it reads (APP_API) and the board's title, as /m/state names it."""
    with _lock:
        title = _state.get("title", "facilitator")
    return 200, {"version": _reading_version(), "api": APP_API, "title": title}


def _operator_quiet() -> bool:
    """The Mac operator's word that nothing of its agents runs (OPERATOR_QUIET),
    believed while it is fresh. An operator that is connected and has said
    nothing fresh, or that left no word, is not known to be quiet; one that is
    not connected has no agent running, since its agents end with it."""
    try:
        said = json.loads(OPERATOR_QUIET.read_text())
    except (OSError, ValueError):
        said = None
    when = said.get("t") if isinstance(said, dict) else None
    if isinstance(when, (int, float)) and not isinstance(when, bool) and 0 <= time.time() - when <= QUIET_FRESH:
        return said.get("quiet") is True
    return not _operator_connected()


def _agents_quiet() -> bool:
    """Whether nothing of any agent runs on this Mac: no card is held by a lane
    (an agent started by hand included), and the operator says none of its
    agents has a turn, subagent, command or request for the person's OK going."""
    with _lock:
        if any(_state.get("busy", {}).values()):
            return False
    return _operator_quiet()


def _update_reading() -> dict | None:
    """What /state says of the update: {running: true} while one runs, {offer,
    version} while a newer version waits for the person's yes, None otherwise:
    always while the setting is off, the checkout cannot update, or the person
    put the offer off until the next day's look. In the downloaded app's board
    folder nothing is offered: {app: true, ready, version} once the app has
    downloaded a newer version, {app: true, failed, version} once it could not,
    and None otherwise, put off the same way. The ready line also says whether
    nothing of any agent runs now (quiet), which the page waits for."""
    if _update_running():
        return {"running": True}
    if _update_fit is not None or not _update_wanted():
        return None
    with _update_lock:
        kept = dict(_update_read())
    version = _board_version()
    later = kept.get("later")
    if _update_app_feed():
        said = _update_app or {}
        word = {"downloaded": "ready", "failed": "failed"}.get(said.get("state"))
        if not word or not _newer(said.get("version"), version):
            return None
        if isinstance(later, (int, float)) and time.time() < later:
            return None
        if word == "ready":
            return {"app": True, "ready": said["version"], "quiet": _agents_quiet(), "version": version}
        return {"app": True, word: said["version"], "version": version}
    if not _newer(kept.get("latest"), version):
        return None
    if isinstance(later, (int, float)) and time.time() < later:
        return None
    return {"offer": kept["latest"], "version": version}


def _update_put_off() -> float:
    """Keep the offer down until the next day's look: the next look when that
    is at least half a day away, the one after it when it is sooner. Returns
    that time. Callers hold _update_lock."""
    now = time.time()
    due = _update_due if _update_due > now else now + UPDATE_EVERY
    until = due if due - now >= UPDATE_EVERY / 2 else due + UPDATE_EVERY
    _update_write(later=until)
    return until


def _update_ended(proc) -> None:
    """Wait for an update this server started and note how it ended. One that
    did not go through puts the offer off until the next day's look, as
    Remind me later does, and has the checkout read again, so a refusal is not
    asked about again at once."""
    global _update_fit
    code = proc.wait()
    _info("update", outcome="ended", code=code)
    if code != 0:
        _update_fit = _update_checkout()
        with _update_lock:
            _update_put_off()


def _update_app_reading() -> dict:
    """What GET /update tells the downloaded app ({} anywhere else): app true,
    the update file's address (feed), what the app last said of its download
    (download, or null), and, while a newer version than the board's is known
    and the setting is on or a look asked for by hand found it, that version
    (latest) and when the look that found it ran (checked), so the app can try
    again after a download that failed once a later look has run. It also says
    whether nothing of any agent runs now (quiet), which the app asks before
    Restart now."""
    feed = _update_app_feed()
    if not feed:
        return {}
    with _update_lock:
        kept = dict(_update_read())
    out = {"app": True, "feed": feed, "download": dict(_update_app) if _update_app else None, "quiet": _agents_quiet()}
    latest = kept.get("latest")
    if _newer(latest, _board_version()) and (_update_wanted() or latest == _update_asked):
        out.update(latest=latest, checked=kept.get("checked"))
    return out


def _update_progress() -> dict:
    """GET /update's answer: this run's epoch, the version shown now, and the
    update this server started, read from its output: the last stage it
    named, and the first line of a refusal (the ⚠ line every one of the
    command's refusals starts with) once it has ended otherwise than well.
    When that line ends in a colon and the line under it is a facilitator
    command, two spaces in, the command comes with it, for the page to show on
    a line of its own. In the downloaded app's board folder it also carries
    what the app reads (_update_app_reading)."""
    out = {"epoch": PHONE_EPOCH, "version": _board_version(), **_update_app_reading()}
    proc = _update_proc
    if proc is None:
        return {**out, "state": "idle"}
    code = proc.poll()
    stage, message, command = UPDATE_STAGES[0], None, None
    try:
        with open(UPDATE_OUTPUT, "rb") as f:
            text = f.read(UPDATE_READ_MAX).decode("utf-8", "replace")
    except OSError:
        text = ""
    lines = text.splitlines()
    for at, line in enumerate(lines):
        if line.startswith("@stage ") and line[7:].strip() in UPDATE_STAGES:
            stage = line[7:].strip()
        elif message is None and line.startswith("⚠ "):
            message = line[2:].strip()
            under = UPDATE_COMMAND.match(lines[at + 1]) if message.endswith(":") and at + 1 < len(lines) else None
            command = under.group(1) if under else None
    if code is None:
        return {**out, "state": "running", "stage": stage}
    if code == 0:
        return {**out, "state": "done", "stage": stage}
    failed = {**out, "state": "failed", "stage": stage, "message": message or "The update did not finish."}
    return {**failed, "command": command} if command else failed


def _get_update(q: Query, _):
    if not q.local:
        return 404, {"error": "not found"}
    return 200, _update_progress()


def _post_update(q: Query, _):
    global _update_proc, _update_from
    if not q.local:
        return 404, {"error": "not found"}
    if not q.same_origin:
        return 403, {"error": "origin refused"}
    with _update_lock:
        if _update_running():
            return 409, {"error": "an update is already running", "epoch": PHONE_EPOCH}
        _update_from = _board_version()
        try:
            with open(UPDATE_OUTPUT, "wb", opener=_private_opener) as out:
                proc = subprocess.Popen(
                    [_command_python(), str(CLONE / "facilitator"), "update"], cwd=str(CLONE),
                    stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, start_new_session=True,
                    env={**os.environ, "FACILITATOR_UPDATE_FROM_BOARD": "1", "PYTHONUNBUFFERED": "1"})
        except OSError as e:
            _error("update", outcome="notstarted", reason=e.strerror or type(e).__name__)
            return 500, {"error": "the update could not be started"}
        _update_proc = proc
    threading.Thread(target=_update_ended, args=(proc,), name="update-wait", daemon=True).start()
    _info("update", outcome="started", version=_board_version())
    return 200, {"ok": True, "epoch": PHONE_EPOCH}


def _post_update_later(q: Query, _):
    """Remind me later, and Later on the downloaded app's ready line, which keeps
    that line down for 24 hours exactly; every other one keeps its offer or
    error line down until the next day's look."""
    if not q.local:
        return 404, {"error": "not found"}
    if not q.same_origin:
        return 403, {"error": "origin refused"}
    with _update_lock:
        if _update_app_feed() and (_update_app or {}).get("state") == "downloaded":
            until = time.time() + UPDATE_DAY
            _update_write(later=until)
        else:
            until = _update_put_off()
    _info("update", outcome="later")
    return 200, {"ok": True, "until": until}


def _post_update_look(q: Query, _):
    """A look at once, for `facilitator update` (the agent key, as the other
    local routes): Remind me later cleared, then the look, whose answer says how
    it went, the version shown, the newer version when there is one and, in the
    downloaded app's board folder, what the app last said of its download. A
    newer version found this way goes to the app even with the setting off,
    since the person asked for it."""
    global _update_asked
    if not q.local:
        return 404, {"error": "not found"}
    with _update_lock:
        _update_write(later=None)
    outcome = _update_look()
    with _update_lock:
        latest = _update_read().get("latest")
    version = _board_version()
    newer = latest if outcome == "ok" and _newer(latest, version) else None
    if newer:
        _update_asked = newer
    _info("update", outcome="look", found=outcome)
    feed = _update_app_feed()
    return 200, {"ok": True, "outcome": outcome, "version": version, "latest": newer, "app": bool(feed),
                 "download": dict(_update_app) if feed and _update_app else None}


def _post_update_app(q: Query, _):
    """The downloaded app saying how its download goes (?state=...&version=...),
    kept for this run of the board: what the readings and GET /update say of
    it. Only in the app's board folder."""
    global _update_app
    if not q.local:
        return 404, {"error": "not found"}
    if not _update_app_feed():
        return 404, {"error": "this is not the downloaded app's board folder"}
    state, version = q.one("state"), q.one("version")
    if state not in UPDATE_APP_STATES or _version_key(version) is None:
        return 400, {"error": "state must be one of " + ", ".join(UPDATE_APP_STATES) + ", with a version label"}
    said = {"state": state, "version": version.strip()}
    if said != _update_app:
        _update_app = said
        _info("update", outcome="app", state=state, latest=said["version"])
    return 200, {"ok": True}


# ---- the downloads the agents wait on -----------------------------------------------
# When this Mac's operator starts and a copy of an agent the person uses is missing (a
# new pin after an update, a board moved into the app, a download cut short), it
# downloads it ahead (lanes.Lanes.finish_installs), and no agent of that kind starts
# until it is there. Each of its polls says how that stands (operator_link.setup_of),
# and every reading carries it as setup while the operator is connected: {by, the
# operator's own mark, which a run of an operator that replaced it differs by, run, state:
# running, ready or failed, now: the copy downloading now or null, items: [{agent,
# state}], done and total: bytes across all of them, total null when it cannot be
# told, and for a failed run failed, the first copy that failed, and why: network,
# server, checksum, disk or other}, with again: true while the person's ask to try
# again waits for the operator. The Mac board and the phone cover the board while a
# run is running or failed (setupView in card-logic.js). Try again on the cover asks
# for a failed run once more (POST /setup/again), which the next answer to the
# operator's poll carries (_wanted_answer). An operator of before SETUP_VERSION says
# nothing, and nothing covers the board.


def _setup_reading() -> dict | None:
    """What every reading says of the downloads the agents wait on, or None."""
    return _remote.mac_setup() if _remote is not None else None


def _post_setup_again(q: Query, _):
    """Try again, on the cover a failed download leaves up: the downloads of the
    operator's failed run are asked for once more. {ok}; 409 while no failed run
    is there to try again. From the Mac's own page or the signed-in phone, never
    an agent."""
    if q.agent:
        return 403, {"error": "the board's pages ask for this, not an agent"}
    if not ((q.local and q.same_origin) or q.gated):
        return 403, {"error": "origin refused"}
    if _remote is None or not _remote.setup_again():
        return 409, {"error": "no download failed"}
    _info("setup", outcome="again")
    return 200, {"ok": True}


# hidden in v0: False refuses the quick note routes, drops quicknotes from /state, leaves stored notes alone
QUICK_NOTES_ON = False

# ---- quick notes ------------------------------------------------------------------
# a few lines the person jots down without leaving what they are doing: plain
# text, standing alone unless it names a card, and then attached to that card.
# one record per note in state.json under quicknotes, oldest first:
#   id       qn1, qn2...: never reused, like the box and page counters
#   text     the whole note as typed, unstripped, since its own blank lines and
#            indents are part of it the way they are part of a file
#   created  when it was first saved
#   updated  when its text or its card last changed
#   card     the id of the card it is attached to, or None while it stands alone
# a note attached to a card is the record that card's scratchpad is meant to
# grow from: the scratchpad is the card's newest attached note, found through
# the card field and drawn beside the card, and whoever keeps it current, the
# person or later an agent, writes it through the same save route.
# the text is never written anywhere but state.json: no transcript row and no
# log line carries it, only the note's id, its card and its length. a note's
# save rings as every save does (_save), which wakes each agent's long poll for
# one short pass and tells the pages' live line the revision moved
def _quicknote(nid: str) -> dict | None:
    return next((n for n in _state.get("quicknotes", []) if n.get("id") == nid), None)


def _quicknote_meta(note: dict) -> dict:
    """what /state carries of one note: never its text"""
    return {"id": note["id"], "card": note.get("card"),
            "created": note.get("created", 0), "updated": note.get("updated", 0)}


def _quicknote_text(raw: bytes) -> str:
    # kept as typed, where every other text route strips its body
    return raw.decode("utf-8", "replace")


def _get_quicknotes(q: Query, _):
    with _lock:
        return 200, *_snapshot({"notes": _state.get("quicknotes", []), "rev": _state.get("rev", 0)})


def _post_quicknote_new(q: Query, raw: bytes):
    text = _quicknote_text(raw)
    card = q.one("card") or None
    with _lock:
        if card is not None and _box(card) is None:
            return 400, {"error": "unknown card"}
        nid = f"qn{_state['next_qnid']}"
        _state["next_qnid"] += 1
        now = time.time()
        note = {"id": nid, "text": text, "created": now, "updated": now, "card": card}
        _state["quicknotes"].append(note)
        _save()
        # written once the save has landed, so a note the board could not keep
        # is never said to exist
        _info("quicknote+", card or "", note=nid, length=len(text))
        return 200, {"ok": True, "note": note, "rev": _state["rev"]}


def _post_quicknote_save(q: Query, raw: bytes):
    text = _quicknote_text(raw)
    with _lock:
        note = _quicknote(q.one("id"))
        if note is None:
            return 400, {"error": "unknown note"}
        if note["text"] != text:
            note["text"] = text
            note["updated"] = time.time()
            _save()
            # an autosave lands every pause in the typing, which is noise at the
            # default level and worth seeing only while hunting
            _debug("quicknote", note.get("card") or "", note=note["id"], length=len(text))
        return 200, {"ok": True, "note": note, "rev": _state["rev"]}


def _post_quicknote_attach(q: Query, text: str):
    card = q.one("card") or None
    with _lock:
        note = _quicknote(q.one("id"))
        if note is None:
            return 400, {"error": "unknown note"}
        if card is not None and _box(card) is None:
            return 400, {"error": "unknown card"}
        was = note.get("card")
        if was != card:
            note["card"] = card
            note["updated"] = time.time()
            _save()
            _info("quicknote@", card or was or "", note=note["id"], attached=card is not None)
        return 200, {"ok": True, "note": note, "rev": _state["rev"]}


def _post_quicknote_del(q: Query, text: str):
    with _lock:
        note = _quicknote(q.one("id"))
        if note is None:
            return 400, {"error": "unknown note"}
        _state["quicknotes"].remove(note)
        _save()
        _info("quicknote-", note.get("card") or "", note=note["id"])
        return 200, {"ok": True, "id": note["id"], "rev": _state["rev"]}


# ---- the transport --------------------------------------------------------------
# One process, one worker, one holder of the board's state: uvicorn accepts the
# connections and speaks HTTP, a small Starlette application routes them, and
# every answer is made in a worker thread and sent from the event loop after
# the lock is let go. The pieces below are the whole of the transport: how a
# request is read and bounded, how an answer is written down and sent, how
# long a peer may sit on the line, and what the board does when too many ask
# at once. Nothing here decides what the board says; that is the routes above.

class _TooLarge(Exception):
    """A body past the route's cap, caught before the bytes are kept."""


def _query(scope: dict) -> Query:
    raw = scope.get("query_string", b"").decode("latin-1")
    q = Query(parse_qs(raw))
    q.raw = raw
    q.path = scope.get("path", "")
    q.accept_encoding = next((v.decode("latin-1") for k, v in scope.get("headers") or ()
                              if k == b"accept-encoding"), "")
    q.local, q.same_origin = _local_request(scope)
    q.gated = _via_gate(scope)
    q.agent = _agent_request(scope)
    door = scope.get("facilitator.remote")
    q.remote_lane = door.get("lane") if isinstance(door, dict) else None
    # this Mac's operator's mark (see the operator listens): its nonce, on an
    # agent's request on the board's own port. A copy of the board without
    # operator_link.py keeps no operator, so nothing carries it there. Through
    # the agent door the mark is the key: one the server's operator joined the
    # lane for, the only kind RemoteGate lets through, which it says so of
    # (operator)
    q.operator = bool(q.agent and (
        (door is None and operator_link is not None and operator_link.NONCE_SHAPE.fullmatch(
            operator_link.header_of(scope, operator_link.NONCE_HEADER)))
        or (isinstance(door, dict) and door.get("operator") is True)))
    return q


LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost"})


def _local_request(scope: dict) -> tuple[bool, bool]:
    """(local, same origin) for one request. Local means a page on this Mac
    asked the board's own port straight: not the phone's socket, not through
    Tailscale Serve (which adds X-Forwarded-For), with a loopback Host (a name
    some other site points at this machine is not one), and not a fetch
    another site set off. Same origin means it also names its own loopback
    address as its Origin, which a page writing anything has to. The phone's
    socket answers nobody here, however signed in: the bridge gate refuses
    these routes before they are reached, and this is the second wall."""
    server = scope.get("server") or (None, None)
    headers = {k.lower(): v for k, v in scope.get("headers") or ()}
    if server[1] != PORT or b"x-forwarded-for" in headers or b"tailscale-headers-info" in headers:
        return False, False
    if headers.get(b"sec-fetch-site", b"").strip().lower() == b"cross-site":
        return False, False
    host = headers.get(b"host", b"").decode("latin-1").strip().lower()
    try:
        name, port = urlparse("//" + host).hostname, urlparse("//" + host).port
    except ValueError:
        return False, False
    if name not in LOOPBACK_HOSTS or port not in (None, PORT):
        return False, False
    origin = headers.get(b"origin", b"").decode("latin-1").strip().lower()
    return True, origin == "http://" + host


def _via_gate(scope: dict) -> bool:
    """Whether the request came in through the phone's door: on another port
    than the board's own, or marked by Tailscale Serve. The bridge gate has
    already signed it in and checked its origin, which is how a signed-in
    phone may use the few routes that are not only the Mac's. A request that
    came through the agent door is neither, so it takes neither's routes."""
    server = scope.get("server") or (None, None)
    if operator_link is not None and tuple(server) == operator_link.SERVER_MARK:
        return False
    headers = {k.lower() for k, _ in scope.get("headers") or ()}
    return server[1] != PORT or b"x-forwarded-for" in headers or b"tailscale-headers-info" in headers


def _answer(status: int, payload, ctype: str | None = None, *,
            route: str = "", box: str = "", close: bool = False,
            retry_after: int | None = None) -> Response:
    """The one door every answer leaves through. A dict is JSON; bytes carry
    the type they were handed with. A refusal is written down here, once, so
    one added a year from now is written down without anybody remembering to
    write it down: it is the server working correctly and saying no, so it is
    INFO and not an error, and the reason is the sentence the caller already
    wrote for the page, by _safe_words' rule, since a few of those sentences
    carry an exception's words and those can name a file. A refusal answered
    as a kind (the speech routes') gives the kind as its reason."""
    if isinstance(payload, (dict, list)):
        body = json.dumps(payload).encode()
        ctype = "application/json"
    else:
        body = payload
    if status >= 400:
        _info("refusal", box, route=_route_name(route), code=status,
              reason=_safe_words(payload.get("error") or payload.get("kind")) if isinstance(payload, dict) else None)
    headers = {"Cache-Control": "no-store"}
    if close:
        headers["Connection"] = "close"
    if retry_after is not None:
        headers["Retry-After"] = str(retry_after)
    return Response(body, status_code=status, media_type=ctype, headers=headers)


async def _read_body(request: Request, cap: int) -> bytes:
    """The body, whole, or nothing: a body past the cap is refused before its
    bytes are kept, and one that stops arriving is given BODY_READ_TIMEOUT and
    no longer, so a peer that opens a request and goes quiet holds nothing."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > cap:
        raise _TooLarge()
    chunks: list[bytes] = []
    size = 0
    async with asyncio.timeout(BODY_READ_TIMEOUT):
        async for chunk in request.stream():
            size += len(chunk)
            if size > cap:
                raise _TooLarge()
            chunks.append(chunk)
    return b"".join(chunks)


def _run_state_request(fn, *args):
    """Run one state-touching request as one held-lock transaction.

    The route functions keep their own lock blocks, which are reentrant. This
    outer hold exists for the failure edge: if an unexpected exception escapes
    after a route changed memory or queued a transcript row but before its save,
    restore the latest installed snapshot before another worker can enter and
    commit the abandoned work. If a rename already succeeded, `_last_durable`
    already names that new snapshot, so cleanup never rolls an installed commit
    back. No response or unrelated file route passes through this hold."""
    with _lock:
        try:
            return fn(*args)
        except Exception:
            _restore_last_durable()
            raise


def _hearing(fn):
    """fn, run once the agent asking it has been heard on the lane its request
    is for (_heard). First, so a route that sweeps the flags, as /working does,
    already counts the request it is answering."""
    def heard(q: Query, payload):
        with _lock:
            ow = _lane_of_request(q)
            if ow is not None:
                _heard(ow)
        return fn(q, payload)
    return heard


def _message_words(text: str) -> str:
    """A message's words as the board keeps them: the blank lines before the
    first line and the whitespace after the last are cut, the first line's own
    indent stays (four spaces there are a block of code). A body of nothing
    but whitespace comes back empty, as strip() made it, and is refused as an
    empty message is."""
    return re.sub(r"\A(?:[^\S\n]*\n)+", "", text.rstrip())


def _endpoint(fn, body: str = "none", cap: int = MAX_TEXT_BODY,
              too_large: str = "body too large", stateful: bool = False):
    """One route: read the request on the loop, do its work in a thread,
    answer from the loop. body is none for a GET, text for the plain text
    bodies most POSTs carry (utf-8, replacement characters for anything else,
    stripped, as always), message for the reader's words (the same, but only
    the blank lines before them and the whitespace after them go, since the
    first line's own indent is part of what was typed: _message_words) and
    raw for the routes whose bytes are the content. An agent's request on one
    of LANE_ROUTES is its lane's agent heard."""
    async def endpoint(request: Request) -> Response:
        q = _query(request.scope)
        route, box = q.path, q.one("box")
        work = _hearing(fn) if q.agent and q.path in LANE_ROUTES else fn
        payload = None
        if body != "none":
            try:
                raw = await _read_body(request, cap)
            except _TooLarge:
                return _answer(413, {"error": too_large}, route=route, box=box, close=True)
            except TimeoutError:
                return _answer(408, {"error": "the request body did not arrive in time"},
                               route=route, box=box, close=True)
            except ClientDisconnect:
                # the peer left mid-body: routine, never a crash, and there is
                # nobody to answer; the empty answer below goes nowhere
                _debug("hungup", box, route=_route_name(route))
                return Response(status_code=400)
            if body == "raw":
                payload = raw
            elif body == "message":
                payload = _message_words(raw.decode("utf-8", "replace"))
            else:
                payload = raw.decode("utf-8", "replace").strip()
        try:
            if stateful:
                outcome = await run_in_threadpool(_run_state_request, work, q, payload)
            else:
                outcome = await run_in_threadpool(work, q, payload)
        except SaveFailed:
            # The failed save already restored the board to its installed
            # snapshot. This answer is the difference between a page that can
            # say something went wrong and one that hangs on a socket.
            return _answer(500, {"error": "the board could not save its state"}, route=route, box=box)
        if isinstance(outcome, Response):
            return outcome
        return _answer(*outcome, route=route, box=box)
    return endpoint


def _post_open_in_browser(q: Query, text: str):
    """Only an explicit action from the local page may open a Mac window."""
    if not q.local or not q.same_origin:
        return 403, {"error": "Open in browser needs the local Mac page."}
    try:
        url = urlparse(text)
        valid = (url.scheme in ("http", "https") and url.hostname and
                 not url.username and not url.password and
                 not re.search(r"[\x00-\x20\x7f\\]", text))
        url.port  # reject malformed ports too
    except ValueError:
        valid = False
    if not valid:
        return 400, {"error": "This link is not a web address."}
    if sys.platform != "darwin":
        return 501, {"error": "Open in browser needs macOS. Try Copy link."}
    try:
        # The address alone, which macOS opens in the person's default browser.
        # The address is checked above to be an http or https one, so it cannot
        # read as an option, and no application is named here.
        result = subprocess.run(["/usr/bin/open", text], capture_output=True, timeout=10)
        if result.returncode:
            return 502, {"error": "Could not open the browser. Try Copy link."}
    except (OSError, subprocess.TimeoutExpired):
        return 502, {"error": "Could not open the browser. Try Copy link."}
    return 200, {"ok": True}


def _state_endpoint(fn, body: str = "none", cap: int = MAX_TEXT_BODY,
                    too_large: str = "body too large"):
    """An endpoint whose route may change the board or its lazy clocks."""
    return _endpoint(fn, body, cap, too_large, stateful=True)


# -- the attachment upload ---------------------------------------------------------
# The one body that is not read whole into memory: up to MAX_UPLOAD_BODY of it
# goes straight to a hidden part file beside the uploads, created for this account
# alone, and is linked into place under its kept name only once all of it has
# come and its first bytes are the kind its name says. Every way out before
# that removes the part, so a cut, a refusal or a stop leaves nothing that could
# be served. The receipts below are what make a retry safe: the phone names
# each upload with an operation id, and the same id asked again is answered with
# the file already stored rather than a second copy.

UPLOAD_WRITE = 1024 * 1024      # bytes gathered before each write to the part file


class _UploadRefused(Exception):
    def __init__(self, status: int, words: str) -> None:
        super().__init__(words)
        self.status, self.words = status, words


async def _upload_to_part(request: Request, part: Path, got: dict) -> bytes:
    """The body into the part file, counted into got["bytes"] as it comes;
    answers the first UPLOAD_HEAD bytes. One clock is moved on with every
    chunk that arrives, to the silence limit or the whole upload's end,
    whichever is sooner."""
    loop = asyncio.get_running_loop()
    ends = loop.time() + UPLOAD_TIME_LIMIT
    head, gathered = bytearray(), bytearray()
    fd = os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as target:
        try:
            async with asyncio.timeout(min(UPLOAD_STALL_TIMEOUT, UPLOAD_TIME_LIMIT)) as clock:
                async for chunk in request.stream():
                    clock.reschedule(min(loop.time() + UPLOAD_STALL_TIMEOUT, ends))
                    got["bytes"] += len(chunk)
                    if got["bytes"] > MAX_UPLOAD_BODY:
                        raise _UploadRefused(413, UPLOAD_WORDS["large"])
                    if len(head) < UPLOAD_HEAD:
                        head += chunk[:UPLOAD_HEAD - len(head)]
                    gathered += chunk
                    if len(gathered) >= UPLOAD_WRITE:
                        await run_in_threadpool(target.write, bytes(gathered))
                        gathered.clear()
        except TimeoutError:
            raise _UploadRefused(408, UPLOAD_WORDS["late" if loop.time() >= ends - 1 else "stalled"])
        if gathered:
            await run_in_threadpool(target.write, bytes(gathered))
    return bytes(head)


async def _post_upload(request: Request) -> Response:
    q = _query(request.scope)
    route = q.path
    safe = _upload_name(q.one("name", "file"))
    ext = Path(safe).suffix.lower()
    # what can be refused before a byte of the body is asked for is refused
    # first, and the connection is closed with its unread bytes
    if ext not in UPLOAD_TYPES:
        return _answer(415, {"error": UPLOAD_WORDS["type"]}, route=route, close=True)
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_UPLOAD_BODY:
        return _answer(413, {"error": UPLOAD_WORDS["large"]}, route=route, close=True)
    op = q.one("op")
    if op and not INCIDENT_OP.fullmatch(op):
        return _answer(400, {"error": UPLOAD_WORDS["op"]}, route=route, close=True)
    if op and op in _uploads_arriving:
        return _answer(409, {"error": UPLOAD_WORDS["arriving"]}, route=route, close=True)
    kept = _upload_receipts.get(op) if op else None
    if kept is not None and kept["name"] != safe:
        return _answer(409, {"error": UPLOAD_WORDS["other"]}, route=route, close=True)
    UPLOADS.mkdir(parents=True, exist_ok=True)
    stamp = time.time_ns()
    part = UPLOADS / f".{stamp}-{secrets.token_hex(4)}.part"
    started = time.monotonic()
    got = {"bytes": 0}
    if op:
        _uploads_arriving.add(op)
    try:
        head = await _upload_to_part(request, part, got)
        size = got["bytes"]
        if kept is not None:
            # the retry of an upload already stored: its bytes are let go and
            # the answer is the one its first try was given
            return _answer(200, {"url": kept["url"], "replayed": True}, route=route)
        if not size:
            raise _UploadRefused(400, UPLOAD_WORDS["empty"])
        wrong = _upload_kind_error(ext, head)
        if wrong:
            raise _UploadRefused(415, wrong)
        if ext == ".svg" and await run_in_threadpool(_svg_carries_script, part):
            raise _UploadRefused(415, UPLOAD_WORDS["script"])
        # the kept name is taken with an exclusive create, so two uploads
        # stamped alike stay two files, and the part is then renamed over it
        # in one step, so no reader ever sees half a file under that name
        for bump in range(8):
            fname = f"{stamp + bump}-{safe}"
            try:
                os.close(os.open(UPLOADS / fname, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))
                break
            except FileExistsError:
                continue
        else:
            raise _UploadRefused(409, "Another upload took that name; try again.")
        try:
            os.replace(part, UPLOADS / fname)
        except OSError:
            (UPLOADS / fname).unlink(missing_ok=True)
            raise
        url = "/uploads/" + quote(fname)
        if op:
            _upload_receipts[op] = {"url": url, "name": safe, "size": size}
            while len(_upload_receipts) > UPLOAD_RECEIPTS:
                del _upload_receipts[next(iter(_upload_receipts))]
        _info("upload", route=route, bytes=size, ms=round((time.monotonic() - started) * 1000))
        return _answer(200, {"url": url}, route=route)
    except _UploadRefused as refused:
        return _answer(refused.status, {"error": refused.words}, route=route, close=True)
    except ClientDisconnect:
        # the phone went: out of signal, asleep, or its own clock ran out. Not
        # an error, but the one line a failed phone upload leaves behind, so it
        # says how far the upload got
        _info("uploadcut", route=route, bytes=got["bytes"], ms=round((time.monotonic() - started) * 1000))
        return Response(status_code=400)
    finally:
        if op:
            _uploads_arriving.discard(op)
        part.unlink(missing_ok=True)


async def _get_upload_receipt(request: Request) -> Response:
    """Whether an upload under this operation id is stored, still coming in,
    or unknown to this server run. On the loop, like the upload itself, so the
    two never read the receipts from different threads."""
    q = _query(request.scope)
    op = q.one("op")
    if not INCIDENT_OP.fullmatch(op):
        return _answer(400, {"error": UPLOAD_WORDS["op"]}, route=q.path)
    if op in _uploads_arriving:
        return _answer(200, {"arriving": True}, route=q.path)
    kept = _upload_receipts.get(op)
    if kept is None:
        return _plain(404, {"error": "no upload under that id"})
    return _answer(200, {"url": kept["url"], "size": kept["size"]}, route=q.path)


# -- the agent's long poll ----------------------------------------------------------
# The one route that waits. It waits on the loop, woken by every change to the
# board (_notify) and by the peer hanging up, and it sends its own answer so a
# hand-off can be undone when the listener is known to be gone. Two cases are
# covered for certain. A disconnect the loop has already seen sets the gone
# event, and the claim is rolled back before any bytes are sent (the claim
# suite proves this). A hand-off whose write itself fails is rolled back too,
# on the rare transport that reports the failure. What this cannot see is a
# disconnect that lands only after the bytes are handed over: with the pinned
# uvicorn a completed send never reports back, so that case is not caught here
# and instead rides the 90 second ack lease, which is exactly what the lease is
# for. Bytes handed to the network are not bytes read by the agent, and the ack
# is what finally confirms a delivery; the lease is the honest guarantee, and
# the mid-handoff rollback is a best effort on top of it, never a replacement.

async def _watch_disconnect(receive, gone: asyncio.Event) -> None:
    """Reads the request channel until the peer goes away. Started before the
    claim is attempted and stopped before the answer is sent, since once a
    response is complete the channel reports a disconnect that is not one."""
    try:
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                gone.set()
                return
    except asyncio.CancelledError:
        raise
    except Exception:
        gone.set()


async def _changed(seen: int, timeout: float, gone: asyncio.Event) -> None:
    """Sleeps until the board changes, the peer leaves, or the time runs out,
    whichever is first. A change that landed between the caller's reading of
    the version and this call counts, so no wakeup can be lost."""
    if _change_version != seen or gone.is_set():
        return
    ev = asyncio.Event()
    _wakers.add(ev)
    try:
        if _change_version != seen:
            return
        waits = [asyncio.ensure_future(ev.wait()), asyncio.ensure_future(gone.wait())]
        try:
            await asyncio.wait(waits, timeout=timeout, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for w in waits:
                w.cancel()
    finally:
        _wakers.discard(ev)


async def _send_response(response: Response, scope, receive, send) -> bool:
    """True when every byte was handed to the network without the peer having
    gone; False when the send could not complete."""
    try:
        await response(scope, receive, send)
    except Exception:
        return False
    return True


class WaitRoute:
    async def __call__(self, scope, receive, send) -> None:
        global _waits_open
        q = _query(scope)
        route = q.path
        if not q.agent:
            # a page: refused before a seat is taken or anything is claimed
            await _answer(403, {"error": AGENT_ONLY}, route=route)(scope, receive, send)
            return
        try:
            timeout = float(q.one("timeout", "570"))
        except ValueError:
            await _answer(400, {"error": "bad timeout"}, route=route)(scope, receive, send)
            return
        owner = q.one("owner", "facilitator")  # default: the tool's own lane
        if owner not in OWNERS:
            await _answer(400, {"error": "unknown owner"}, route=route)(scope, receive, send)
            return
        # every claim is confirmed delivery, so there is no flag to read; an
        # ack=1 riding along in the query is accepted and ignored, never
        # refused, so a loop that carries the flag keeps working
        agent = q.one("agent") or None
        # the receipt of the claim this listener keeps listening through, if any
        keep = q.one("keep")[:KEEP_MAX] or None
        operator = q.operator
        if not operator and _board_lock:
            # only the operator listens on a lane (see the operator listens): refused before a
            # seat is taken or anything is claimed
            await _answer(403, {"error": OPERATOR_ONLY}, route=route)(scope, receive, send)
            return
        if _waits_open >= WAIT_SLOTS:
            # the listeners' seats are all taken: a loop that has lost its way
            # and opened many is told to come back, and the seats the real
            # lanes need are never eaten by it. Commands do not sit here at all
            _overload("waits", route)
            await _plain(503, {"error": "too many listeners waiting"}, retry_after=5)(scope, receive, send)
            return
        _waits_open += 1
        gone = asyncio.Event()
        watcher = asyncio.ensure_future(_watch_disconnect(receive, gone))
        try:
            try:
                await run_in_threadpool(_run_state_request, _wait_enter, owner, agent, keep, operator)
            except SaveFailed:
                # the first-ever listen for this lane could not record itself.
                # _wait_enter raised before it counted the listener, so nothing
                # leaks; this answers the same 500 the other routes give rather
                # than letting SaveFailed become a crash line, and _wait_leave
                # is not reached because entering never succeeded
                await _answer(500, {"error": "the board could not save its state"},
                              route=route)(scope, receive, send)
                return
            try:
                deadline = time.monotonic() + min(timeout, 590)
                while True:
                    if gone.is_set():
                        return   # nobody is listening any more: claim nothing, say nothing
                    seen = _change_version
                    try:
                        outcome, held = await run_in_threadpool(_run_state_request, _wait_poll, owner)
                    except SaveFailed:
                        # a claim, a bounce or a steal-back could not be saved
                        # and has been put back; the listener is told the same
                        # 500 every command gets and asks again
                        await _send_response(_answer(500, {"error": "the board could not save its state"},
                                                     route=route), scope, receive, send)
                        return
                    if outcome is not None:
                        payload = outcome
                        bid, token = payload["box"], payload["ack"]
                        if gone.is_set():
                            # the listener left while the claim was being made
                            await run_in_threadpool(_run_state_request,
                                                    _rollback_claim, owner, bid, token)
                            return
                        watcher.cancel()
                        delivered = await _send_response(
                            _answer(200, payload, route=route, box=bid), scope, receive, send)
                        if not delivered:
                            # the write itself failed, on a transport that says
                            # so: roll the claim back so the message is not
                            # stranded. The rollback checks the token, so an ack
                            # that beat it here, or a claim made since, is left
                            # alone. A disconnect that lands after the bytes are
                            # handed over is not seen here and rides the ack lease
                            await run_in_threadpool(_run_state_request,
                                                    _rollback_claim, owner, bid, token)
                        return
                    remaining = deadline - time.monotonic()
                    if remaining <= 0 or _STOPPING.is_set():
                        await _send_response(_answer(200, {"idle": True}, route=route), scope, receive, send)
                        return
                    # a card passed over for typing is due the moment its hold
                    # runs out, which no change to the board announces
                    await _changed(seen, min(remaining, 5, held or remaining), gone)
            finally:
                await run_in_threadpool(_wait_leave, owner, keep)
        finally:
            watcher.cancel()
            _waits_open -= 1


# ---- the pages' live line ---------------------------------------------------------
# GET /events is one-way (Server-Sent Events): the board talks, the page
# listens, and sends everything else with its ordinary requests. The line
# carries one short line, data: {"rev": R, "quiet": "Q"}, the revision on disk
# and the board clock's mark of what moves with no save. It is sent when the
# line opens, the moment either moves (every save rings, and so does the board
# clock when the mark moves), and again every STREAM_BEAT whether or not
# anything moved, so a page that missed one finds out at the next and a line
# with no beat for a while is known to be dead. The page reads the board as it
# always has when what it holds differs; nothing about a reading changes.
#
# It is the pages' own: the Mac board's, the /page view's and the phone's. On
# the board's port it is behind the lock as every route is (a page's
# EventSource sends the window cookie); through the phone's door the gate
# signs it in as every request, and the line checks that sign-in again at
# every beat without counting as a use of it, so a sign-out elsewhere or the
# 30 day expiry ends it within a beat. A line ends on the stop, when the peer
# goes, and after STREAM_LIFE, when the browser opens another after the retry
# time it was told, which lets the lock and the gate decide again. Lines hold
# STREAM_SLOTS of their own and none of the readings' slots, and the line is
# never compressed, since compression would hold a ring back. Agents wait on
# /wait and never ask this; the agent door does not let it through.

STREAM_BEAT = 15.0      # seconds between the line's repeats of the revision and mark
STREAM_LIFE = 600.0     # seconds a line stays open before it ends and the browser opens another
STREAM_RETRY = 3000     # milliseconds a browser waits before it opens the line again
_streams_open = 0


def _stream_line(rev: int, quiet: str) -> bytes:
    return ("data: " + json.dumps({"rev": rev, "quiet": quiet}, separators=(",", ":")) + "\n\n").encode()


def _stream_session() -> str:
    """The digest of the sign-in a request through the phone's door came
    with, or "" for none. In a worker thread: it reads the sign-in file."""
    return _BRIDGE_AUTH.current_session_digest() if _BRIDGE_AUTH is not None else ""


def _stream_signed_in(digest: str) -> bool:
    """Whether that sign-in still stands. It is read and never stamped as a
    use, so a line left open does not keep a sign-in alive. In a worker
    thread, as above."""
    return _BRIDGE_AUTH is not None and _BRIDGE_AUTH.has_session_digest(digest)


class EventsRoute:
    async def __call__(self, scope, receive, send) -> None:
        global _streams_open
        route = scope.get("path", "")
        session = None
        if _via_gate(scope):
            # the gate signed it in; what it signed in with is kept, to be
            # asked about again at every beat
            session = await run_in_threadpool(_stream_session)
            if not session:
                await _answer(401, {"error": "sign in required"}, route=route)(scope, receive, send)
                return
        if _streams_open >= STREAM_SLOTS:
            _overload("streams", route)
            await _plain(503, {"error": "too many pages listening"}, retry_after=5)(scope, receive, send)
            return
        _streams_open += 1
        gone = asyncio.Event()
        watcher = asyncio.ensure_future(_watch_disconnect(receive, gone))
        try:
            await send({"type": "http.response.start", "status": 200, "headers": [
                (b"content-type", b"text/event-stream"), (b"cache-control", b"no-store"),
                (b"x-content-type-options", b"nosniff")]})
            if scope.get("method") == "HEAD":
                await send({"type": "http.response.body", "body": b"", "more_body": False})
                return
            ends = time.monotonic() + STREAM_LIFE
            head = b"retry: %d\n\n" % STREAM_RETRY
            sent, beat = None, 0.0
            while not gone.is_set() and not _STOPPING.is_set():
                seen = _change_version
                now = time.monotonic()
                if now >= ends:
                    break
                due = now >= beat
                if due and session is not None and sent is not None:
                    if not await run_in_threadpool(_stream_signed_in, session):
                        break
                line = (_committed_rev, _quiet)
                if due or line != sent:
                    await send({"type": "http.response.body", "body": head + _stream_line(*line),
                                "more_body": True})
                    head, sent, beat = b"", line, now + STREAM_BEAT
                await _changed(seen, max(0.0, min(beat, ends) - time.monotonic()), gone)
            if not gone.is_set():
                await send({"type": "http.response.body", "body": b"", "more_body": False})
        finally:
            watcher.cancel()
            _streams_open -= 1


# -- what the board does when too many ask at once ---------------------------------
# The fences, from the outside in, and what each one truly bounds.
#
# CONNECTION_LIMIT is uvicorn's own: past it every request, commands included,
# gets uvicorn's plain 503, which is what stops a runaway from taking the
# process down. It is a hard ceiling on open connections, not a reservation for
# any one kind of request.
#
# READ_SLOTS bounds how many board readings are being built at once, not how
# many peers are slowly reading. A reading holds its slot from admission until
# its answer has been handed to the transport, which is the serialization under
# the lock plus the handover; once the bytes are in the transport buffer the
# slot is released, so a peer that then stops reading holds no slot. That makes
# READ_SLOTS a bound on concurrent serialization work, the expensive part, and
# not a bound on stalled peers. Long polls have WAIT_SLOTS of their own above,
# and the pages' live lines STREAM_SLOTS.
# Commands, the ack, the unread count and the operation lookups are counted
# against neither, so a phone that cannot read the board can still send and an
# agent can still answer.
#
# The bound on a stalled peer is therefore two other things: WRITE_STALL_TIMEOUT
# in the protocol below, which cuts a connection whose write has been stuck that
# long and frees its buffered answer, and CONNECTION_LIMIT, which caps how many
# such connections can exist at all. What none of this promises is a reading
# during a genuine flood: past the slots or the ceiling even polling is refused,
# which the phone shows as reconnecting rather than as a board that is fine, and
# a refused command is retried under its operation id.

_reads_open = 0
_waits_open = 0
_last_overload: dict = {}
# read routes, the ones that share READ_SLOTS: every GET except the small
# answers that a command loop or a waking phone depends on, and the two that
# stay open, which hold seats of their own (WAIT_SLOTS, STREAM_SLOTS)
UNCOUNTED_GETS = frozenset({"/unread", "/op", "/fresh", "/wait", "/events", "/push/key", "/worktrees",
                            "/dirs", "/machines", "/trust", "/upload",
                            "/remote/servers"})


def _overload(which: str, route: str) -> None:
    """One line per kind per few seconds: a flood is worth knowing about and
    not worth a line per refused request."""
    now = time.monotonic()
    if now - _last_overload.get(which, 0) >= 5:
        _last_overload[which] = now
        _info("overload", slots=which, route=_route_name(route))


DIAGNOSTIC_ROUTES = frozenset(("/send", "/create", "/m/state"))
SLOW_REQUEST_MS = 1000
_slow_requests: dict = {}   # three route keys, never a key from request text


def _slow_request(route: str, q: Query, status: int, ms: int) -> None:
    """Only unusually slow requests reach INFO. Operation ids already used by
    phone sends/creates join these lines to their client history and receipt.
    No arbitrary operation strings or query values are copied to the log."""
    if route not in DIAGNOSTIC_ROUTES or ms < SLOW_REQUEST_MS:
        return
    now = time.monotonic()
    window = _slow_requests.get(route)
    dropped = 0
    if window is None or now - window[0] >= CLIENT_WINDOW:
        dropped = window[2] if window else 0
        window = _slow_requests[route] = [now, 0, 0]
    if window[1] >= CLIENT_PER_MINUTE:
        window[2] += 1
        return
    window[1] += 1
    op = q.one("op")
    box = q.one("box")
    _info("slowrequest", box if _incident_box(box) else "", route=route, status=status, ms=ms,
          op=op if INCIDENT_OP.fullmatch(op) else None, dropped=dropped or None)


class Transport:
    """The outermost layer: the request line for the debug log, the read
    slots, the no-store every answer has always carried and the close that
    ends each connection with its answer. A crash inside is answered and
    written down by the application; this only makes sure the request is
    counted out again whatever happened."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        global _reads_open
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = time.monotonic()
        route = scope.get("path", "")
        q = _query(scope)
        status = 0
        counted = scope.get("method") in ("GET", "HEAD") and route not in UNCOUNTED_GETS

        async def bounded_send(message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                headers = list(message.get("headers") or [])
                if route in DIAGNOSTIC_ROUTES:
                    # Time to response headers includes the server's queue and
                    # handler, not network transit or streaming the body.
                    ms = min(600000, max(0, round((time.monotonic() - started) * 1000)))
                    headers.append((b"x-facilitator-duration-ms", str(ms).encode("ascii")))
                if not any(name.lower() == b"cache-control" for name, _ in headers):
                    headers.append((b"cache-control", b"no-store"))
                # one request per connection, as the server this replaced
                # always answered. A connection kept open and then closed as
                # idle can be closed under a request the tunnel's proxy has
                # just reused it for, which the proxy answers with a 502 the
                # phone then has to retry; a connection closed with its
                # answer can never be reused at all
                if not any(name.lower() == b"connection" for name, _ in headers):
                    headers.append((b"connection", b"close"))
                message = {**message, "headers": headers}
            await send(message)

        if counted and _reads_open >= READ_SLOTS:
            _overload("reads", route)
            await _plain(503, {"error": "the board is busy answering other readers"},
                         retry_after=2)(scope, receive, bounded_send)
            return
        if counted:
            _reads_open += 1
        try:
            await self.app(scope, receive, bounded_send)
        except Exception:
            # answered and written down inside (_crashed); the exception is
            # re-raised by the application so a server may log it, and this
            # server already has
            pass
        finally:
            if counted:
                _reads_open -= 1
            if route in DIAGNOSTIC_ROUTES:
                try:
                    _slow_request(route, q, status, round((time.monotonic() - started) * 1000))
                except Exception:
                    pass   # diagnostics cannot turn a completed command into a failure
            if LOGGER.isEnabledFor(logging.DEBUG):
                # The request line is DEBUG and not INFO on purpose: the phone
                # reads the board every 1.2 s while it is on screen, up to
                # 72,000 times a day, and so does a Mac page whose live line is
                # down; a line for each of those readings is 11 MB a day a
                # page, of mostly nothing. Switched on, it is the line that
                # says what the board was asked for, what it answered and how
                # long it took
                _debug("request", q.one("box"), method=scope.get("method"), route=_route_name(route),
                       status=status, ms=round((time.monotonic() - started) * 1000))


def _plain(status: int, payload: dict, retry_after: int | None = None) -> Response:
    """An answer that is not a refusal of what was asked and so writes no
    refusal line: a crash, which has its own line, and a full house, which
    has its rate-limited one."""
    headers = {"Cache-Control": "no-store"}
    if retry_after is not None:
        headers["Retry-After"] = str(retry_after)
    return Response(json.dumps(payload).encode(), status_code=status,
                    media_type="application/json", headers=headers)


async def _crashed(request: Request, error: Exception) -> Response:
    """A request that threw. The type, the words when they are safe words, and
    where it happened go in the file; the page gets an answer instead of a
    dropped connection."""
    q = _query(request.scope)
    _error("crash", q.one("box"), route=_route_name(q.path), **_crash_fields(error))
    return _plain(500, {"error": "the board hit an error answering this request"})


async def _not_found(request: Request, error: Exception) -> Response:
    q = _query(request.scope)
    return _answer(404, {"error": "not found"}, route=q.path, box=q.one("box"))


@contextlib.asynccontextmanager
async def _lifespan(app):
    global _LOOP
    _LOOP = asyncio.get_running_loop()
    # the routes' locked work is short, but a folder listing waiting on the
    # system's permission window or a git listing can hold a thread for a
    # while: room for those and the rest at once
    anyio.to_thread.current_default_thread_limiter().total_tokens = THREAD_POOL_SIZE
    watch = asyncio.ensure_future(_wanted_watch())
    try:
        yield
    finally:
        watch.cancel()
        if _speech is not None:
            # every listening session ends with the board, its provider
            # connection closed
            with contextlib.suppress(Exception):
                async with asyncio.timeout(5):
                    await _speech.close_all("stop")
        _LOOP = None


def _static(name: str, ctype: str):
    return _endpoint(lambda q, _: _file(q, HERE / name, ctype))


ROUTES = [
    Route("/", _endpoint(_get_root), methods=["GET"]),
    Route("/page", _endpoint(_get_page), methods=["GET"]),
    Route("/state", _state_endpoint(_get_state), methods=["GET"]),
    # stateful all the same: the route takes its reading through
    # _run_state_request itself, so the compression runs outside the lock
    Route("/m/state", _endpoint(_get_phone_state), methods=["GET"]),
    Route("/app/hello", _endpoint(_get_app_hello), methods=["GET"]),
    Route("/op", _endpoint(_get_op), methods=["GET"]),
    Route("/worktrees", _endpoint(_get_worktrees), methods=["GET"]),
    Route("/unread", _endpoint(_get_unread), methods=["GET"]),
    Route("/wait", WaitRoute(), methods=["GET"]),
    Route("/events", EventsRoute(), methods=["GET"]),
    Route("/fresh", _state_endpoint(_get_fresh), methods=["GET"]),
    Route("/thread", _endpoint(_get_thread), methods=["GET"]),
    Route("/history", _endpoint(_get_history), methods=["GET"]),
    Route("/search", _endpoint(_get_search), methods=["GET"]),
    Route("/search/status", _endpoint(_get_search_status), methods=["GET"]),
    Route("/links", _endpoint(_get_links), methods=["GET"]),
    Route("/links/all", _endpoint(_get_links_all), methods=["GET"]),
    Route("/props", _endpoint(_get_props), methods=["GET"]),
    Route("/titles", _endpoint(_get_titles), methods=["GET"]),
    Route("/log", _endpoint(_get_log), methods=["GET"]),
    Route("/tokens/daily", _endpoint(_get_tokens_daily), methods=["GET"]),
    Route("/limits", _endpoint(_get_limits), methods=["GET"]),
    Route("/machines", _endpoint(_get_machines), methods=["GET"]),
    Route("/dirs", _endpoint(_get_dirs), methods=["GET"]),
    Route("/mkdir", _endpoint(_post_mkdir, "text"), methods=["POST"]),
    Route("/trust", _endpoint(_get_trust), methods=["GET"]),
    Route("/trust", _endpoint(_post_trust, "text"), methods=["POST"]),
    Route("/uploads/{rest:path}", _endpoint(_get_upload), methods=["GET"]),
    Route("/laneimg/{rest:path}", _endpoint(_get_laneimg), methods=["GET"]),
    # the vendored editor, one prebuilt file beside index.html. The page
    # asks for it the first time the file navigator is opened and never
    # on boot, so a board nobody opens the file navigator on pays nothing for it
    Route("/cm-markdown.js", _static("cm-markdown.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/card-markdown.js", _static("card-markdown.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/card-tokens.css", _static("card-tokens.css", "text/css; charset=utf-8"), methods=["GET"]),
    Route("/fonts/{name}", _endpoint(_get_font), methods=["GET"]),
    Route("/card-logic.js", _static("card-logic.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/board-line.js", _static("board-line.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/board-line-worker.js", _static("board-line-worker.js", "application/javascript; charset=utf-8"),
          methods=["GET"]),
    Route("/mac-phone-view.js", _static("mac-phone-view.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/magic-box.js", _static("magic-box.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/hover-labels.js", _static("hover-labels.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/folder-picker.js", _static("folder-picker.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/folder-picker.css", _static("folder-picker.css", "text/css; charset=utf-8"), methods=["GET"]),
    # the links between cards drawn (graph.js), its sheet's rules and the
    # vendored d3-force it lays the graph out with, each fetched by the board
    # the first time the links are opened and never on boot
    Route("/graph.js", _static("graph.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/graph.css", _static("graph.css", "text/css; charset=utf-8"), methods=["GET"]),
    Route("/graph-force.js", _static("graph-force.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/compose-format.js", _endpoint(_get_compose_format), methods=["GET"]),
    # speech to text in a card's reply box: the pages' side, and the audio
    # thread's half that side loads into the page's audio processing
    Route("/dictation.js", _static("dictation.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/dictation-worklet.js", _static("dictation-worklet.js", "application/javascript; charset=utf-8"),
          methods=["GET"]),
    Route("/card-report.js", _static("card-report.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/home-widgets.js", _static("home-widgets.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/home-widgets.css", _static("home-widgets.css", "text/css; charset=utf-8"), methods=["GET"]),
    # the board page's own pair, beside index.html: the manifest Chrome installs
    # it from, and the worker whose scope has to be the root, which is why it is
    # served from the root rather than from a folder
    Route("/manifest.json", _static("manifest.json", "application/manifest+json; charset=utf-8"), methods=["GET"]),
    Route("/sw.js", _static("sw.js", "application/javascript; charset=utf-8"), methods=["GET"]),
    Route("/m-manifest.json", _endpoint(_get_manifest), methods=["GET"]),
    Route("/m", _endpoint(_get_phone_page), methods=["GET"]),
    # the phone page's files that make it installable, each a plain file
    # beside this one (the icons under assets/). Served with the no-store
    # every answer carries, so a changed page or worker is picked up on the
    # next open rather than a cache later
    *[Route(path, _endpoint(lambda q, _, p=p, c=c: _file(q, p, c)), methods=["GET"])
      for path, (p, c) in PHONE_FILES.items() if path not in ("/m", "/m-manifest.json")],
    # the Omni ticket artwork is the one picture the browser may keep (see
    # _omni_art), so these three do not take the no-store above
    *[Route(path, _endpoint(lambda q, _, p=p, c=c: _omni_art(p, c)), methods=["GET"])
      for path, (p, c) in OMNI_FILES.items()],
    Route("/push/key", _endpoint(_get_push_key), methods=["GET"]),
    Route("/navfiles", _endpoint(_get_navfiles), methods=["GET"]),
    Route("/navfile", _endpoint(_get_navfile), methods=["GET"]),
    Route("/navimg", _endpoint(_get_navimg), methods=["GET"]),
    Route("/open-in-browser", _endpoint(_post_open_in_browser, "text", 8192), methods=["POST"]),
    # a card's magic box. Filling it is a plain endpoint, not a state one: it
    # takes the board's lock itself, only for the store, and nothing slow
    # happens while it is held
    Route("/magic", _endpoint(_get_magic), methods=["GET"]),
    Route("/magic", _endpoint(_post_magic, "raw", MAGIC_IMAGE_MAX,
                              "text and pages are limited to 1 MiB, pictures to 10 MiB"), methods=["POST"]),
    Route("/magic/close", _state_endpoint(_post_magic_close, "text"), methods=["POST"]),
    Route("/magic/reopen", _state_endpoint(_post_magic_reopen, "text"), methods=["POST"]),
    Route("/magic/body", _endpoint(_get_magic_body), methods=["GET"]),
    Route("/magic/img", _endpoint(_get_magic_img), methods=["GET"]),
    # a widget: its record, read by its page and its agent; the person's
    # messages and the page's memory, from the board's own page; the agent's
    # answers (the widget section above)
    Route("/magic/widget", _endpoint(_get_magic_widget), methods=["GET"]),
    Route("/magic/send", _state_endpoint(_post_magic_send, "text", 64 * 1024), methods=["POST"]),
    Route("/magic/state", _endpoint(_post_magic_state, "text", WIDGET_STATE_MAX + 4096,
                                    "a widget's state is at most 64 KiB"), methods=["POST"]),
    Route("/magic/answer", _state_endpoint(_post_magic_answer, "text"), methods=["POST"]),
    Route("/upload", _post_upload, methods=["POST"]),
    Route("/upload", _get_upload_receipt, methods=["GET"]),
    Route("/clientlog", _endpoint(_post_clientlog, "raw", CLIENT_MAX_BODY, "report batch too large"), methods=["POST"]),
    Route("/navsave", _endpoint(_post_navsave, "raw", MAX_TEXT_BODY), methods=["POST"]),
    Route("/send", _state_endpoint(_post_send, "message"), methods=["POST"]),
    # set and edit work a schedule out before they take the lock, then keep it
    # as one locked transaction of their own (_run_state_request)
    Route("/schedule", _endpoint(_post_schedule, "text"), methods=["POST"]),
    Route("/schedule/cancel", _state_endpoint(_post_schedule_cancel, "text"), methods=["POST"]),
    Route("/schedule/pause", _state_endpoint(_post_schedule_pause, "text"), methods=["POST"]),
    Route("/schedule/snooze", _state_endpoint(_post_schedule_snooze, "text"), methods=["POST"]),
    Route("/schedule/resume", _state_endpoint(_post_schedule_resume, "text"), methods=["POST"]),
    Route("/schedule/edit", _endpoint(_post_schedule_edit, "text"), methods=["POST"]),
    Route("/schedules", _endpoint(_get_schedules), methods=["GET"]),
    Route("/schedules/all", _endpoint(_get_schedules_all), methods=["GET"]),
    Route("/schedules/history", _endpoint(_get_schedules_history), methods=["GET"]),
    Route("/work-done", _state_endpoint(_post_work_done, "text"), methods=["POST"]),
    Route("/typing", _state_endpoint(_post_typing), methods=["POST"]),
    Route("/ack", _state_endpoint(_post_ack, "text"), methods=["POST"]),
    Route("/reply", _state_endpoint(_post_reply, "text"), methods=["POST"]),
    Route("/release", _state_endpoint(_post_release, "text"), methods=["POST"]),
    Route("/agent-typing", _state_endpoint(_post_agent_typing, "text"), methods=["POST"]),
    # a refusal and nothing else, so a plain endpoint: it never takes the lock
    Route("/note", _endpoint(_post_note_removed, "text"), methods=["POST"]),
    Route("/done", _state_endpoint(_post_done, "text"), methods=["POST"]),
    Route("/doing", _state_endpoint(_post_doing, "text"), methods=["POST"]),
    Route("/working", _state_endpoint(_post_working, "text"), methods=["POST"]),
    Route("/ping", _state_endpoint(_post_ping, "text"), methods=["POST"]),
    Route("/testing", _state_endpoint(_post_testing, "text"), methods=["POST"]),
    Route("/park", _state_endpoint(_post_park, "text"), methods=["POST"]),
    Route("/dock", _state_endpoint(_post_dock, "text"), methods=["POST"]),
    Route("/worktree", _state_endpoint(_post_worktree, "text"), methods=["POST"]),
    Route("/context", _state_endpoint(_post_context, "text"), methods=["POST"]),
    Route("/link", _state_endpoint(_post_link, "text"), methods=["POST"]),
    Route("/unlink", _state_endpoint(_post_unlink, "text"), methods=["POST"]),
    Route("/props", _state_endpoint(_post_props, "text"), methods=["POST"]),
    Route("/title", _state_endpoint(_post_title, "text"), methods=["POST"]),
    Route("/create", _state_endpoint(_post_create, "text"), methods=["POST"]),
    # a plain endpoint that takes the lock itself, once a server's folder has
    # been read: a folder on this Mac goes straight into the state request
    Route("/project", _endpoint(_post_project_route, "text"), methods=["POST"]),
    Route("/operator/poll", OperatorPollRoute(), methods=["POST"]),
    Route("/remote/servers", _endpoint(_get_remote_servers), methods=["GET"]),
    Route("/remote/pair/new", _endpoint(_post_remote_pair_new, "text"), methods=["POST"]),
    Route("/remote/forget", _endpoint(_post_remote_forget, "text"), methods=["POST"]),
    Route("/close", _state_endpoint(_post_close, "text"), methods=["POST"]),
    Route("/delete", _state_endpoint(_post_delete, "text"), methods=["POST"]),
    Route("/discard", _state_endpoint(_post_discard, "text"), methods=["POST"]),
    Route("/bin", _state_endpoint(_get_bin), methods=["GET"]),
    Route("/bin", _state_endpoint(_post_bin, "text"), methods=["POST"]),
    Route("/bin/restore", _state_endpoint(_post_bin_restore, "text"), methods=["POST"]),
    Route("/ws/goal", _state_endpoint(_post_ws_goal, "text"), methods=["POST"]),
    Route("/ws/task", _state_endpoint(_post_ws_task, "text"), methods=["POST"]),
    Route("/ws/current", _state_endpoint(_post_ws_current, "text"), methods=["POST"]),
    Route("/pages/new", _state_endpoint(_post_pages_new, "text"), methods=["POST"]),
    Route("/pages/del", _state_endpoint(_post_pages_del, "text"), methods=["POST"]),
    Route("/assign", _state_endpoint(_post_assign, "text"), methods=["POST"]),
    # a refusal and nothing else, like /note: it never takes the lock
    Route("/progress", _endpoint(_post_progress_removed, "text"), methods=["POST"]),
    Route("/dismiss", _state_endpoint(_post_dismiss, "text"), methods=["POST"]),
    Route("/push/subscribe", _state_endpoint(_post_push_subscribe, "text"), methods=["POST"]),
    Route("/push/unsubscribe", _state_endpoint(_post_push_unsubscribe, "text"), methods=["POST"]),
    Route("/tabs", _state_endpoint(_post_tabs, "text"), methods=["POST"]),
    Route("/seen", _state_endpoint(_post_seen, "text"), methods=["POST"]),
    # the desktop pages' settings, in settings.json and never in state.json
    Route("/board-settings.js", _endpoint(_get_board_settings_js), methods=["GET"]),
    Route("/settings", _endpoint(_get_settings), methods=["GET"]),
    Route("/settings", _endpoint(_post_settings, "text"), methods=["POST"]),
    Route("/agent-models", _endpoint(_get_agent_models), methods=["GET"]),
    Route("/agent-sign-ins", _endpoint(_get_agent_sign_ins), methods=["GET"]),
    # the curse word switch and list, for the pages' own swap at the press
    Route("/expletives", _endpoint(_get_expletives), methods=["GET"]),
    Route("/spotify/session", _endpoint(_get_spotify_session), methods=["GET"]),
    Route("/spotify/session", _endpoint(_post_spotify_session, "text"), methods=["POST"]),
    Route("/usage/email", _endpoint(_post_usage_email, "text", USAGE_EMAIL_BODY_MAX), methods=["POST"]),
    Route("/active", _endpoint(_post_active), methods=["POST"]),
    Route("/feedback", _endpoint(_post_feedback, "text", FEEDBACK_BODY_MAX), methods=["POST"]),
    Route("/report", _endpoint(_post_report, "text", REPORT_BODY_MAX), methods=["POST"]),
    Route("/crash", _endpoint(_post_crash, "text", CRASH_BODY_MAX), methods=["POST"]),
    Route("/crash/seen", _endpoint(_post_crash_seen), methods=["POST"]),
    # speech to text: the key, kept in settings.json and never answered, and
    # the listening sessions, on the board's loop where their provider
    # connections live
    Route("/speech", _speech_route(_get_speech, write=False), methods=["GET"]),
    Route("/speech/key", _speech_route(_post_speech_key, SPEECH_KEY_BODY_MAX), methods=["POST"]),
    Route("/speech/provider", _speech_route(_post_speech_provider, SPEECH_KEY_BODY_MAX), methods=["POST"]),
    Route("/speech/start", _speech_route(_post_speech_start), methods=["POST"]),
    Route("/speech/audio", _speech_route(_post_speech_audio, SPEECH_PIECE_MAX), methods=["POST"]),
    Route("/speech/end", _speech_route(_post_speech_end, SPEECH_PIECE_MAX), methods=["POST"]),
    # the update: what it has reached, the yes that starts it, Remind me later
    Route("/update", _endpoint(_get_update), methods=["GET"]),
    Route("/update", _endpoint(_post_update, "text"), methods=["POST"]),
    Route("/update/later", _endpoint(_post_update_later, "text"), methods=["POST"]),
    Route("/update/look", _endpoint(_post_update_look, "text"), methods=["POST"]),
    Route("/update/app", _endpoint(_post_update_app, "text"), methods=["POST"]),
    Route("/setup/again", _endpoint(_post_setup_again, "text"), methods=["POST"]),
    # the profile, in profile.json, and the onboarding that fills it
    Route("/profile", _endpoint(_get_profile), methods=["GET"]),
    Route("/profile", _endpoint(_post_profile, "text", PROFILE_BODY_MAX), methods=["POST"]),
    # the zone the Mac's page or the phone's is in, as each opens or comes back
    Route("/timezone", _endpoint(_post_timezone, "text", PROFILE_BODY_MAX), methods=["POST"]),
    Route("/onboarding", _endpoint(_get_onboarding), methods=["GET"]),
    Route("/onboarding/sample", _endpoint(_post_onboarding_sample, "text"), methods=["POST"]),
    Route("/startup-sound", _endpoint(_post_startup_sound, "text", 64), methods=["POST"]),
    # the onboarding's picture of the phone app, a plain file under assets/
    # with the no-store every answer carries, as the squid it opens with
    Route("/assets/phone_app_on_stand.webp", _static("assets/phone_app_on_stand.webp", "image/webp"), methods=["GET"]),
    *([
        Route("/quicknotes", _endpoint(_get_quicknotes), methods=["GET"]),
        Route("/quicknote/new", _state_endpoint(_post_quicknote_new, "raw", MAX_TEXT_BODY, "note too large"), methods=["POST"]),
        Route("/quicknote/save", _state_endpoint(_post_quicknote_save, "raw", MAX_TEXT_BODY, "note too large"), methods=["POST"]),
        Route("/quicknote/attach", _state_endpoint(_post_quicknote_attach, "text"), methods=["POST"]),
        Route("/quicknote/del", _state_endpoint(_post_quicknote_del, "text"), methods=["POST"]),
    ] if QUICK_NOTES_ON else []),
]


def build_app():
    """The application: the routes above, a JSON 404 for a route nobody
    serves or the wrong method on one that is served (the answer the old
    dispatch gave both), and a JSON 500 for a crash."""
    app = Starlette(routes=ROUTES, lifespan=_lifespan,
                    exception_handlers={404: _not_found, 405: _not_found, Exception: _crashed})
    app.router.redirect_slashes = False   # /state/ is not /state, as it never was
    return Transport(app)


# -- other websites ---------------------------------------------------------------------
# The board's own port answers a page on this Mac and a caller that is not a
# browser at all, which is every agent: curl and onboard.py send no Origin and
# no fetch metadata. It refuses what a page on another website sent, and what
# arrived under a name another website pointed at this machine. The phone's
# socket and what Tailscale Serve forwards are the bridge gate's, and pass
# through here untouched. Under it, BoardLock asks each caller that passes for
# the agent key or the window's cookie.

SITE_HOST = re.compile(r"(?:127\.0\.0\.1|localhost)(?::([0-9]{1,5}))?")
# the one thing another site may do to the board is open its page: that is how
# the Spotify sign-in comes back. The page is read and nothing is changed by it
NAVIGATION_PAGES = frozenset({"/", "/m"})
# a page opened straight from a link says document; the same opening, handed
# on by the board's own service worker, says empty. Mode stays navigate in both,
# which no script's fetch can produce
NAVIGATION_DESTS = frozenset({"document", "empty"})
SITE_REFUSAL_WINDOW = 5.0      # seconds: one refusal line per reason and route per window
SITE_REFUSALS_KEPT = 64


def _foreign_site(scope: dict) -> str | None:
    """Why this request is not the board's own page or a caller with no
    browser in it, or None when it is one of those. Only the board's own
    port is asked: a request on the phone's port, or one carrying a Serve
    forwarding header, is decided by the bridge gate and is not looked at here.

    A name some other site pointed at this Mac has the wrong Host. A page
    on another site, or on another port of this machine, names itself in
    Origin when it writes and in Sec-Fetch-Site whatever it does, and neither
    of those can be left out or changed by the page. A caller with no
    browser sends neither, which is what lets agents through."""
    headers: dict[bytes, bytes] = {}
    hosts = 0
    for name, value in scope.get("headers") or ():
        name = name.lower()
        hosts += name == b"host"
        headers[name] = value
    if (scope.get("server") or (None, None))[1] == BRIDGE_PORT \
            or b"x-forwarded-for" in headers or b"tailscale-headers-info" in headers:
        return None
    host = headers.get(b"host", b"").decode("latin-1").strip().lower()
    if hosts > 1:
        return "host is not this board's"
    if host:
        named = SITE_HOST.fullmatch(host)
        if named is None or (named.group(1) is not None and int(named.group(1)) != PORT):
            return "host is not this board's"
    fetch = {key: headers.get(b"sec-fetch-" + key.encode(), b"").decode("latin-1").strip().lower()
             for key in ("site", "mode", "dest")}
    if (scope.get("method") in ("GET", "HEAD") and scope.get("path") in NAVIGATION_PAGES
            and fetch["mode"] == "navigate" and fetch["dest"] in NAVIGATION_DESTS):
        return None
    origin = headers.get(b"origin")
    if origin is not None and origin.decode("latin-1").strip().lower() != "http://" + host:
        return "origin is not this board's"
    if fetch["site"] not in ("", "same-origin", "none"):
        return "asked for by another site"
    return None


class SiteGuard:
    """The outermost layer: answers a request from another website with a 403
    before anything under it, the bridge gate included, has seen it."""

    def __init__(self, app) -> None:
        self.app = app
        self._noted: dict[str, list] = {}   # reason and route -> [when its window opened, refusals folded into it]

    def _note(self, scope: dict, reason: str, code: int = 403) -> None:
        """One line per reason and route per window, with a count of the ones
        left out, so a page that asks every second writes a line every five.
        Nothing the request carried goes in it, and a failure here never
        changes the answer."""
        try:
            route = _route_name(scope.get("path", ""))
            now, name, table = time.monotonic(), f"{reason} {route}", self._noted
            if name not in table and len(table) >= SITE_REFUSALS_KEPT:
                for stale in [k for k, w in table.items() if now - w[0] >= SITE_REFUSAL_WINDOW]:
                    del table[stale]
            key = name if name in table or len(table) < SITE_REFUSALS_KEPT else ""
            window = table.get(key)
            if window is not None and now - window[0] < SITE_REFUSAL_WINDOW:
                window[1] += 1
                return
            table[key] = [now, 0]
            _info("refusal", route=route, code=code, reason=reason,
                  folded=(window[1] if window else 0) or None)
        except Exception:
            pass

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        send = _unframeable(send, scope)
        reason = _foreign_site(scope)
        if reason is None:
            await self.app(scope, receive, send)
            return
        self._note(scope, reason)
        await Response(json.dumps({"error": "request from another site refused"}).encode(),
                       status_code=403, media_type="application/json",
                       headers={"Cache-Control": "no-store", "Connection": "close"})(scope, receive, send)


class BoardLock(SiteGuard):
    """Under the site guard, on the board's own port: a request that carries
    neither the agent key nor a window cookie is answered here, and nothing
    under it sees it. A page open of / or /m gets the page that says to open
    the board with facilitator run, and anything else a 401 saying how an
    agent gets the key. /unread answers without either: it reads two
    counts and nothing else, which a Stop hook pasted into an agent's
    settings asks for. /operator/poll is let through to its route, which lets
    in only this Mac's operator, by its proof (OperatorPollRoute). The
    phone's door is the bridge gate's and passes through untouched. Refusals
    are written down as SiteGuard writes its own."""

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or _via_gate(scope):
            await self.app(scope, receive, send)
            return
        method, path = scope.get("method", ""), scope.get("path", "")
        keyed, windowed = _keyed(scope), _windowed(scope)
        if keyed or windowed or not _board_lock or (method in ("GET", "HEAD") and path == "/unread") \
                or (method == "POST" and path == "/operator/poll"):
            await self.app(scope, receive, send)
            return
        await self._refuse(scope, receive, send, "no key or window cookie")

    async def _refuse(self, scope, receive, send, reason: str) -> None:
        self._note(scope, reason, code=401)
        method, path = scope.get("method", ""), scope.get("path", "")
        if method in ("GET", "HEAD") and path in NAVIGATION_PAGES:
            again = (_fetch_header(scope, "site") == "cross-site"
                     and _fetch_header(scope, "mode") == "navigate")
            page = LOCKED_PAGE.replace("@AGAIN@", LOCKED_AGAIN if again else "")
            answer = Response(page.encode(), status_code=401, media_type="text/html; charset=utf-8",
                              headers={"Cache-Control": "no-store"})
        else:
            answer = Response(json.dumps({"error": LOCK_REFUSAL}).encode(), status_code=401,
                              media_type="application/json", headers={"Cache-Control": "no-store"})
        await answer(scope, receive, send)


def _fetch_header(scope: dict, key: str) -> str:
    """One Sec-Fetch- header's word, lowercased, or "" for none."""
    wanted = b"sec-fetch-" + key.encode()
    for name, value in scope.get("headers") or ():
        if name.lower() == wanted:
            return value.decode("latin-1").strip().lower()
    return ""


def _serve_marked(scope: dict) -> bool:
    """Whether a request carries any mark Tailscale Serve puts on what it proxies."""
    return any(k.lower() in SERVE_MARKS for k, _ in scope.get("headers") or ())


class ServeHold(SiteGuard):
    """While Tailscale Serve has not been checked (_serve_hold, see
    _refuse_legacy_serve), a request that came through it, on either port, is
    answered 503 with the sentence saying why, before anything under it has seen
    it; the board's own page on this Mac is untouched. Written down as SiteGuard
    writes its refusals, one line per route per window."""

    async def __call__(self, scope, receive, send) -> None:
        held = _serve_hold
        if held is None or scope["type"] != "http" or not _serve_marked(scope):
            await self.app(scope, receive, send)
            return
        self._note(scope, "phone off", code=503)
        await Response(held.encode(), status_code=503, media_type="text/plain; charset=utf-8",
                       headers={"Cache-Control": "no-store", "Connection": "close",
                                "Retry-After": str(int(SERVE_CHECK_FIRST))})(scope, receive, _unframeable(send, scope))


# the pages the board's own origin may frame: the phone page, for the Mac's
# narrow view, and the onboarding, which the board lays over itself
SAME_ORIGIN_FRAMES = frozenset({"/m", "/onboarding"})


def _unframeable(send, scope=None):
    """Only the local board's phone document and its onboarding may be framed
    by its own origin. Root stays unframeable, so another site cannot wrap the
    parent in a frame. The phone bridge and every preexisting policy retain
    their protections. The board page's policy carries frame-ancestors and
    nothing else on purpose: a magic box's sealed page is a srcdoc frame, which
    inherits the page's policy, and a script or fetch directive here would stop
    every one."""
    headers = {name.lower(): value for name, value in (scope or {}).get("headers", ())}
    local_phone = bool(scope and scope.get("path") in SAME_ORIGIN_FRAMES
                       and (scope.get("server") or (None, None))[1] != BRIDGE_PORT
                       and b"x-forwarded-for" not in headers
                       and b"tailscale-headers-info" not in headers
                       and _foreign_site(scope) is None)
    async def framed(message) -> None:
        if message["type"] == "http.response.start":
            held = list(message.get("headers") or ())
            named = {name.lower() for name, _ in held}
            if b"x-frame-options" not in named:
                held.append((b"x-frame-options", b"SAMEORIGIN" if local_phone and message.get("status") == 200 else b"DENY"))
            if b"content-security-policy" not in named:
                held.append((b"content-security-policy", b"frame-ancestors 'self'" if local_phone and message.get("status") == 200 else b"frame-ancestors 'none'"))
            message = {**message, "headers": held}
        await send(message)
    return framed


# -- the wire ---------------------------------------------------------------------------

DOOR_KEEPALIVE = (10, 5, 3)   # seconds idle, seconds between probes, probes missed


def _door_connection(transport) -> bool:
    """Whether a connection came in on the agent door: TCP, and its own end
    on the door's port."""
    sock = transport.get_extra_info("socket")
    if sock is None or sock.family not in (socket.AF_INET, socket.AF_INET6):
        return False
    local = transport.get_extra_info("sockname")
    return bool(local) and local[1] == DOOR_PORT


def _keep_alive(sock) -> None:
    """TCP keepalive on a door connection, so a server that went silent (the
    tailnet down, the machine asleep) is let go in about 25 seconds instead
    of being held until something is written to it. Each option where the
    system has it."""
    if sock is None:
        return
    idle, every, misses = DOOR_KEEPALIVE
    for level, name, value in ((socket.SOL_SOCKET, "SO_KEEPALIVE", 1),
                               (socket.IPPROTO_TCP, "TCP_KEEPALIVE", idle),   # macOS
                               (socket.IPPROTO_TCP, "TCP_KEEPIDLE", idle),    # Linux
                               (socket.IPPROTO_TCP, "TCP_KEEPINTVL", every),
                               (socket.IPPROTO_TCP, "TCP_KEEPCNT", misses)):
        option = getattr(socket, name, None)
        if option is not None:
            with contextlib.suppress(OSError):
                sock.setsockopt(level, option, value)


async def _keep_door(server) -> None:
    """The agent door's listening sockets, on the board's loop: every
    operator_link.DOOR_LOOK seconds, or at once when poked, the addresses the
    door should have are read off the loop (Tailscale's status, which can take
    a moment), a new one is opened and one that went away is closed. A socket
    that cannot be opened is written down without its address and tried again
    next look."""
    loop = asyncio.get_running_loop()
    held: dict = {}
    failed: set = set()
    poked = asyncio.Event()
    _door._wake = (loop, poked)
    try:
        while not server.should_exit:
            wanted = await loop.run_in_executor(None, _door.wanted)
            if wanted is not None:
                before = len(held)
                for address in sorted(set(held) - set(wanted)):
                    held.pop(address).close()
                for address in wanted:
                    if address in held:
                        continue
                    try:
                        sock = operator_link.listen_door(address, _door.port, loopback=_door.loopback)
                        opened = await loop.create_server(server.create_protocol, sock=sock,
                                                          backlog=LISTEN_BACKLOG)
                    except (OSError, ValueError) as error:
                        if address not in failed:
                            failed.add(address)
                            _error("remotedoor", port=_door.port, reason=type(error).__name__)
                        continue
                    failed.discard(address)
                    held[address] = opened
                    server.servers.append(opened)   # closed with the others at the stop
                if sorted(held) != _door.open or len(held) != before:
                    _info("remotedoor", port=_door.port, open=len(held))
                _door.open = sorted(held)
            ends = loop.time() + operator_link.DOOR_LOOK
            while not server.should_exit and loop.time() < ends and not poked.is_set():
                with contextlib.suppress(asyncio.TimeoutError):
                    await asyncio.wait_for(poked.wait(), timeout=0.5)
            poked.clear()
    finally:
        _door._wake = None
        for opened in held.values():
            opened.close()
        _door.open = []


class BoardProtocol(H11Protocol):
    """uvicorn's HTTP/1.1 protocol with two clocks it does not keep itself.
    A connection that has opened and not yet sent a request is cut after
    FIRST_REQUEST_TIMEOUT: uvicorn's own idle clock only starts after a first
    answer. And a connection whose peer has stopped reading is cut
    WRITE_STALL_TIMEOUT after the write paused: the answer was serialized under
    the lock and the lock let go long before the bytes went out, so the stall
    costs the board one connection and one buffered answer, and this bounds how
    long. The cut has to be forced. Every answer carries Connection: close, so
    uvicorn asks the transport to close the moment the body is handed over; with
    the peer silent that close never finishes, since it is waiting for the very
    bytes the peer will not take. So the deadline does not defer to the closing
    flag: while the write buffer still holds bytes it forces the connection
    down, with a zero linger so the kernel sends a reset rather than queue a
    goodbye behind the unread answer."""

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self._first_timer = None
        self._stall_timer = None
        self._served_one = False

    def connection_made(self, transport) -> None:
        super().connection_made(transport)
        # a connection on the agent door, told by its port, which is never
        # one of the board's own pair: its requests carry operator_link's mark
        # for an address, which none on the board's own ports can, and
        # RemoteGate decides every one of them. A peer that is not on the
        # tailnet is not read at all
        if DOOR_PORT is not None and _door_connection(transport):
            peer = transport.get_extra_info("peername")
            if not operator_link.door_peer_ok(peer[0] if peer else None, loopback=DOOR_LOOPBACK):
                transport.abort()
                return
            self.server = operator_link.SERVER_MARK
            _keep_alive(transport.get_extra_info("socket"))
        self._first_timer = self.loop.call_later(FIRST_REQUEST_TIMEOUT, self._first_request_late)

    def on_response_complete(self) -> None:
        self._served_one = True
        super().on_response_complete()

    def connection_lost(self, exc) -> None:
        for timer in (self._first_timer, self._stall_timer):
            if timer is not None:
                timer.cancel()
        self._first_timer = self._stall_timer = None
        super().connection_lost(exc)

    def pause_writing(self) -> None:
        super().pause_writing()
        if self._stall_timer is None:
            self._stall_timer = self.loop.call_later(WRITE_STALL_TIMEOUT, self._stalled)

    def resume_writing(self) -> None:
        super().resume_writing()
        if self._stall_timer is not None:
            self._stall_timer.cancel()
            self._stall_timer = None

    def _first_request_late(self) -> None:
        self._first_timer = None
        if not self._served_one and self.conn.their_state is h11.IDLE and not self.transport.is_closing():
            self.transport.close()

    def _stalled(self) -> None:
        self._stall_timer = None
        transport = self.transport
        # the timer only survives to here while the write is paused, since
        # resume_writing cancels it, so the buffer is what decides, not the
        # closing flag. Nothing left to send means the close (or the write)
        # will finish on its own; bytes still buffered mean a peer that stopped
        # reading, and the connection is forced down.
        try:
            buffered = transport.get_write_buffer_size()
        except Exception:
            buffered = 0
        if buffered == 0:
            return
        # a plain abort would leave a goodbye queued behind the unread bytes, so
        # the socket would linger until the peer finally read it. A zero linger
        # makes the kernel send a reset instead, freeing the connection at once
        # and telling the peer, or the tunnel's proxy, plainly that this answer
        # is gone. The option is standard; where a transport hides its socket or
        # refuses it, the abort below still runs.
        sock = transport.get_extra_info("socket")
        if sock is not None:
            try:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
            except OSError:
                pass
        # the client stopped reading its answer (a phone that went to sleep
        # mid-page, a proxy connection left behind): routine here and never a
        # traceback, but the caller has to be able to find out, so it is
        # reported instead of hidden
        cycle = getattr(self, "cycle", None)
        scope = cycle.scope if cycle is not None else {}
        q = _query(scope)
        _debug("hungup", q.one("box"), route=_route_name(scope.get("path", "")))
        transport.abort()


class BoardServer(uvicorn.Server):
    """uvicorn's server with its signal capture switched off: this file keeps
    its own handlers, so the stop line can say which signal it was, and so
    SIGHUP, which uvicorn does not watch, ends the run as cleanly as the other
    two rather than killing the process mid-write."""

    _door_task = None

    @contextlib.contextmanager
    def capture_signals(self):
        yield

    async def startup(self, sockets=None) -> None:
        """uvicorn's start, then the agent door's sockets, which come and go
        with this Mac's tailnet addresses and so are opened here rather than
        handed in: each one with the same protocol as the board's own."""
        await super().startup(sockets=sockets)
        config = self.config

        def create_protocol(_loop=None):
            return config.http_protocol_class(config=config, server_state=self.server_state,
                                              app_state=self.lifespan.state, _loop=_loop)

        self.create_protocol = create_protocol
        if _door is not None:
            self._door_task = asyncio.ensure_future(_keep_door(self))

    async def shutdown(self, sockets=None) -> None:
        if self._door_task is not None:
            self._door_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._door_task
        await super().shutdown(sockets=sockets)


class TransportLogHandler(logging.Handler):
    """What uvicorn has to say, in the board's own file and its own shape.
    Its chatter about starting and stopping is dropped, since the board's
    start and stop lines already say that. A warning or an error is kept as
    its type and its plain words, never its traceback, which would carry
    paths. One message is dropped on purpose: the one about an answer that
    was not completed, which is what a connection cut for stalling looks like
    from inside, and which _stalled has already written down properly."""

    def emit(self, record: logging.LogRecord) -> None:
        try:
            if record.levelno < logging.WARNING:
                return
            words = record.getMessage()
            if words.startswith("ASGI callable returned without completing response"):
                return
            error = record.exc_info[1] if record.exc_info and record.exc_info[1] else None
            fields = {"message": words[:CRASH_MESSAGE_CHARS] if set(words) <= CRASH_PLAIN else None,
                      "error": type(error).__name__ if error else None}
            _event(logging.ERROR if record.levelno >= logging.ERROR else logging.INFO,
                   "transport", **fields)
        except Exception:
            pass


def _quiet_uvicorn() -> None:
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access", "uvicorn.asgi"):
        log = logging.getLogger(name)
        log.handlers = [TransportLogHandler()]
        log.propagate = False
        log.setLevel(logging.INFO)


def _listen(port: int = PORT) -> socket.socket:
    """The listening socket, bound the way the old server bound it: loopback
    only, address reuse on, so a restart does not wait out a closed socket's
    linger and a second board on the same port is refused."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", port))
    sock.listen(LISTEN_BACKLOG)
    return sock


_held_lock: int | None = None   # the descriptor holding SERVER_LOCK, never closed


def _take_lock() -> bool:
    """One server per folder. Once the port could move, the bind stopped being
    enough: a second server from this folder on another pair would bind
    happily and then write the same state.json as the first. So the server
    takes an exclusive lock on SERVER_LOCK and holds it until it exits, when
    the kernel lets go of it whatever ended the process, a kill included.

    False when another process holds it. Once taken, the file says which pid
    and which pair holds it, for the CLI; it is never removed, and a reader
    checks what it names rather than trusting it, so a stale one is harmless."""
    global _held_lock
    fd = os.open(SERVER_LOCK, os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(fd)
        return False
    record = json.dumps({"pid": os.getpid(), "port": PORT, "bridge": BRIDGE_PORT}) + "\n"
    try:
        os.ftruncate(fd, 0)
        os.pwrite(fd, record.encode(), 0)
    except OSError:
        pass   # the lock is what matters; the CLI falls back to the configured port
    _held_lock = fd
    return True


def _legacy_target_in(config: object) -> bool:
    """Any Serve proxy to the old unguarded socket is unsafe after upgrade."""
    if isinstance(config, dict):
        proxy = config.get("Proxy")
        if isinstance(proxy, str):
            try:
                target = urlparse(proxy)
                if (target.scheme == "http" and target.hostname == "127.0.0.1" and
                        target.port == PORT):
                    return True
            except ValueError:
                pass
        return any(_legacy_target_in(value) for value in config.values())
    if isinstance(config, list):
        return any(_legacy_target_in(value) for value in config)
    return False


# -- Tailscale Serve, checked before anything that came through it is answered --
#
# A Serve rule from before the phone had its own port proxied the board's own
# port, which asks no password. A start that finds one stays down, as it always
# has. A start that cannot ask (Tailscale not running yet, slow, or answering
# nothing readable) no longer keeps the board from this Mac: the board starts,
# ServeHold answers nothing that came through Tailscale Serve, on either port,
# so the phone is off, and the check is asked again on a thread of its own,
# SERVE_CHECK_FIRST after the start and twice as long each time after, up to
# SERVE_CHECK_MAX. The board's reading (phoneOff) and the log say what is off
# and why, and the hold goes once a check finds no such rule.
SERVE_CHECK_FIRST = 30.0
SERVE_CHECK_MAX = 120.0
# what Tailscale Serve puts on every request it proxies (ipn/ipnlocal/serve.go:
# X-Forwarded-Host always, X-Forwarded-For with the peer's address, -Proto over
# HTTPS, the identity headers for a person's own device, the funnel's mark for
# the internet), each set by Serve itself after it drops what the caller sent,
# and Forwarded, the standard's own name for the same
SERVE_MARKS = frozenset({b"x-forwarded-for", b"x-forwarded-host", b"x-forwarded-proto", b"forwarded",
                         b"tailscale-user-login", b"tailscale-user-name", b"tailscale-user-profile-pic",
                         b"tailscale-headers-info", b"tailscale-funnel-request"})
SERVE_LEGACY_TEXT = ("Old Tailscale Serve rule targets the unguarded board port. Run `facilitator bridge off`, "
                     "then restart the board and run `facilitator bridge on`.")
SERVE_HELD_TEXT = {
    "unknown": "The phone is off for now: Tailscale did not answer when the board asked whether an old Serve "
               "rule points at it, so nothing that comes through Tailscale is answered. The board asks again "
               "by itself; everything on this Mac works as usual.",
    "legacy": "The phone is off: " + SERVE_LEGACY_TEXT[0].lower() + SERVE_LEGACY_TEXT[1:],
}

_serve_hold: str | None = None   # what is off and why, while Serve is held; None once checked


def _serve_check() -> str:
    """One read of Tailscale Serve: "clear" when no rule proxies the board's own
    port, or this Mac has no tailscale at all; "legacy" when one does; "unknown"
    when Tailscale could not be asked or answered nothing readable."""
    ts = _tailscale_command()
    if ts is None:
        return "clear"   # no Serve command is installed on this Mac
    config = _tailscale_json(ts, ["serve", "status", "--json"])
    if config is None:
        return "unknown"
    return "legacy" if _legacy_target_in(config) else "clear"


def _refuse_legacy_serve() -> None:
    """Keep an existing Serve rule from exposing the old unguarded port.

    The old bridge is persistent, so a freshly installed server must check it
    before it binds. The operator removes that exact rule with `bridge off`,
    then installs the password and turns the guarded bridge on. A check that
    cannot be made holds Serve instead (ServeHold) and the board starts.
    """
    global _serve_hold
    verdict = _serve_check()
    if verdict == "legacy":
        raise SystemExit(SERVE_LEGACY_TEXT)
    _serve_hold = SERVE_HELD_TEXT.get(verdict)
    if _serve_hold is not None:
        _error("servecheck", outcome=verdict, held=True, again_s=int(SERVE_CHECK_FIRST), reason=_serve_hold)


def _serve_watch() -> None:
    """While Serve is held: the check again, calmly, until it finds no rule on
    the board's own port, which lifts the hold. A change in what it finds is
    written down once; a try that finds the same is not."""
    global _serve_hold
    wait, tries, said = SERVE_CHECK_FIRST, 0, "unknown"
    while _serve_hold is not None and not _STOPPING.wait(wait):
        tries += 1
        verdict = _serve_check()
        if verdict == "clear":
            _serve_hold = None
            _info("servecheck", outcome="clear", held=False, tries=tries)
            return
        if verdict != said:
            said = verdict
            _serve_hold = SERVE_HELD_TEXT[verdict]
            _error("servecheck", outcome=verdict, held=True, tries=tries, reason=_serve_hold)
        wait = min(wait * 2, SERVE_CHECK_MAX)


_BRIDGE_AUTH = None


def _require_bridge_components():
    """Load the complete gate before either listening socket can be opened."""
    global _BRIDGE_AUTH
    for name in ("bridge_auth.py", "bridge_gate.py", "m-gate.html"):
        if not (HERE / name).is_file():
            raise SystemExit(f"Phone bridge component {name} is missing; the board stayed down. Restore the complete installation before restarting.")
    try:
        import bridge_auth
        from bridge_gate import BridgeGate
    except Exception as error:
        raise SystemExit("Phone bridge authentication could not load; the board stayed down. Restore the complete installation before restarting.") from error
    _BRIDGE_AUTH = bridge_auth
    return BridgeGate


def _make_server(bridge_gate=None) -> BoardServer:
    if bridge_gate is None:
        bridge_gate = _require_bridge_components()
    routes = build_app()
    app = ServeHold(SiteGuard(BoardLock(bridge_gate(routes, BRIDGE_PORT, _info))))
    if operator_link is not None:
        # this Mac's operator's calls on the board's own port get answers it can
        # tell came from this board, whatever layer under this gave them
        app = operator_link.MacSeal(app, lambda: _remote.mac_key() if _remote is not None else None, PORT)
        # outermost: a request through the agent door is the gate's alone,
        # answered there or handed straight to the routes, and never reaches
        # the Mac's own guard or the phone's gate, which pass it nothing
        app = operator_link.RemoteGate(app, _RemoteBoard(), routes=routes)
    config = uvicorn.Config(
        app, host="127.0.0.1", port=PORT,
        log_config=None, access_log=False, server_header=False,
        http=BoardProtocol, ws="none", lifespan="on", loop="asyncio",
        limit_concurrency=CONNECTION_LIMIT, backlog=LISTEN_BACKLOG,
        timeout_keep_alive=KEEP_ALIVE_TIMEOUT,
        timeout_graceful_shutdown=GRACEFUL_STOP_TIMEOUT,
    )
    return BoardServer(config)


# why this process is stopping, set by the signal handler in main and read by
# the stop line on the way out; None until something asks it to stop
_stop_reason: str | None = None


def _tailnet_status():
    """Tailscale's status for the agent door: {} when Tailscale is not on
    this Mac, so the door holds nothing, and None when it could not be read,
    so the door keeps what it has."""
    ts = _tailscale_command()
    return _tailscale_json(ts, ["status", "--json"]) if ts else {}


def main() -> None:
    global _remote, _door
    _quiet_uvicorn()
    _warn_legacy_config()

    # Own the listening sockets and the folder's lock before touching durable
    # board data. In particular, a replacement started while the old server
    # still owns the port must not migrate state or append the transcript
    # schema boundary: the old process can still append legacy rows until it
    # has actually stopped.
    bridge_gate = _require_bridge_components()
    _refuse_legacy_serve()
    try:
        sock = _listen()
    except OSError as error:
        _error("bindfail", port=PORT,
               reason=f"facilitator could not listen on 127.0.0.1:{PORT}, the first of "
                      f"its two ports {PORT} and {BRIDGE_PORT}: {error}")
        raise SystemExit(1) from None

    try:
        bridge_sock = _listen(BRIDGE_PORT)
    except OSError as error:
        sock.close()
        _error("bindfail", port=BRIDGE_PORT,
               reason=f"facilitator could not listen on 127.0.0.1:{BRIDGE_PORT}, the phone's "
                      f"port of its two ports {PORT} and {BRIDGE_PORT}: {error}")
        raise SystemExit(1) from None

    # Taken after the bind, so a second server on this same pair still fails
    # there as it always has, and before state.json is read, so a second server
    # from this folder on ANOTHER pair leaves having touched nothing
    if not _take_lock():
        sock.close()
        bridge_sock.close()
        _error("lockfail", port=PORT,
               reason="another server from this folder is already running; this one stayed down")
        raise SystemExit(1) from None
    server = _make_server(bridge_gate)

    # the person's servers, which connect out to the agent door. Its sockets
    # are opened once the board runs (BoardServer.startup), on this Mac's
    # tailnet addresses as Tailscale says them, and on nothing else
    if operator_link is not None:
        _remote = operator_link.Remote(DATA, CLONE, note=lambda kind, **fields: _info(kind, **fields))
        if DOOR_PORT is not None:
            _door = operator_link.Door(DOOR_PORT, read_status=_tailnet_status, loopback=DOOR_LOOPBACK,
                                     needed=_remote.needs_door)

    def stopping(signum, frame) -> None:
        """Ctrl-C, a kill, or the terminal closing: the reason is remembered and
        the ordinary shutdown runs, so the file gets a stop line to match its
        start line. A start with no matching stop was all the file remembered
        about a restart, which is why one could not be explained. Open
        requests get GRACEFUL_STOP_TIMEOUT to finish; a listener waiting for a
        card is sent home at once."""
        global _stop_reason
        if _stop_reason is None:
            _stop_reason = signal.Signals(signum).name
        _STOPPING.set()
        server.should_exit = True
        _notify()
        if _remote is not None:
            # the servers' polls go home at once. On a thread of its own,
            # since this handler may have stopped the loop inside the lock
            threading.Thread(target=_remote.stop, name="remote-stop", daemon=True).start()

    for stopper in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(stopper, stopping)

    try:
        UPLOADS.mkdir(parents=True, exist_ok=True)
        _sweep_upload_parts()
        _tighten_private_files()
        _lock_up()
        _load()
        with _lock:
            # the reminder history opened, and filled once with what came before it
            _history_start()
            _state["busy"] = {ow: None for ow in OWNERS}  # a restart never resumes mid-claim
            _state["claimed"] = {ow: [] for ow in OWNERS}
            _state["ack"] = {ow: None for ow in OWNERS}   # and no token outlives it
            # re-queue any box that still has unanswered messages, its
            # widget's included
            for b in _state["boxes"]:
                if _waiting(b) and b["id"] not in _state["inbox"]:
                    _state["inbox"].append(b["id"])
            _bin_expire()   # cards past their 30 days in the Bin go for good
            _save()
        pushed = _state.get("push_last_ok") or {}
        _info("start", port=PORT, boxes=len(_state["boxes"]), log_level=LOG_LEVEL,
              push_ok=pushed.get("ts"), push_host=pushed.get("host"))
        if speech_to_text is not None and not speech_to_text.ws_client.available():
            # a .venv not synced since wsproto was added (only install and
            # update sync it): the board runs as before, with speech to text off
            _warning("speechoff", reason="wsproto is not installed")
        _start_usage_counts()
        threading.Thread(target=_update_clock, name="update-check", daemon=True).start()
        _start_card_search()
        threading.Thread(target=_bin_clock, name="bin-clock", daemon=True).start()
        threading.Thread(target=_board_clock, name="board-clock", daemon=True).start()
        threading.Thread(target=_schedule_clock, name="schedule-clock", daemon=True).start()
        if _serve_hold is not None:
            threading.Thread(target=_serve_watch, name="serve-check", daemon=True).start()
        if _remote is not None:
            _remote.reload()   # the paired servers, each waiting for its link
        server.run(sockets=[sock, bridge_sock])
    except Exception as error:
        # the last word about a start that died of something rather than being
        # asked to stop: the stop line below says only which type ended it, and
        # the traceback that used to explain it now goes nowhere
        _error("crash", **_crash_fields(error))
        raise
    finally:
        # one stop line for every start line, and it says why: a named signal,
        # the exception that ended it, or the loop simply returning
        ended = sys.exc_info()[0]
        _info("stop", reason=_stop_reason or (ended.__name__ if ended else "end of stream"))
        sock.close()
        bridge_sock.close()
        if _remote is not None:
            _remote.stop()   # every question still waiting is answered


if __name__ == "__main__":
    main()
