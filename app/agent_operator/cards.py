"""The board's hand-off to an agent and the agent's reply back, the way an agent
in a terminal does it today, but spending no model turn on waiting.

    cards.serve_card(board, lane, agent_name, ask)        # one card, start to end

is made of two steps the lane loop (lanes.py) also uses on their own:

    claim = cards.take_card(board, lane, agent_name)      # listen (GET /wait), confirm (POST /ack)
    cards.finish_card(board, lane, claim, first, ask)     # the turn's end, the check, the reply

take_card listens for the lane's next card and confirms it. finish_card is
given the agent's first turn (a function that returns it once it has ended),
asks the board whether anything new came meanwhile (GET /fresh), and, when
nothing did and the agent has not answered the card itself, posts the turn's
last message as the reply (POST /reply). When something did come, the agent is
handed what came, in one more prompt, and the same check is made again. A
reply the board refuses is handed back to the agent, with the board's words,
to be written again.

The card's reply is never posted when the lane no longer holds this card
after the turn. A reply posted by the agent itself (the reply command, before
its turn ended) releases the claim, so a claim no longer held is how the
operator knows the card was already answered, and nothing is posted twice.
Nor is it posted when the card was handed over again while the turn was open
(the person wrote again after the agent's own reply): the lane holds the card
then, but under the newer claim, whose turn answers it.

A card whose turn was cut off by the operator's own end is dealt with when the
operator comes back (cut_off_cards, again_text, worker_ended_text). The lane may
still hold the card's claim, since nothing answered it, and then the card's title
and the words still waiting on it are read from the board (GET /state), with the
reminders the claim handed over (GET /fresh with held=1), and given to the agent
anew, with a line saying its earlier turn was lost. A card the lane
no longer holds was answered by the agent itself, which is what an agent does
before its turn is held open for a worker: its note is on the card, the worker
died with the agent's program, and nothing would hand the card back. The agent
is told so in a message with no card attached, and finishes the card itself.
When words wait on such a card the board hands it out on its own, and nothing is
done.

A request the agent made that needed the person's OK was refused (phase 7
brings approvals on cards); each refusal puts one plain line at the end of
the reply that is posted.

`ask(text)` is any function that gives the text to the agent and returns what
the turn gave back, once it has ended: an object with `stop_reason`,
`refused` (titles) and `last_message()` (acp.Turn is one). The board's address
and the file holding its key are parameters, either of them a function when it
can change. The board is called on its own port with its key as a bearer
header, never through a proxy, which would be handed the key. Given the file
of the key the operator shares with the board (seal_file), each call carries a
new nonce and its answer must carry the board's seal (board.py): one that does
not is a BoardError, so no card a program on the board's port made up while
the board was down is handed to an agent.

Runs on python3 3.7 and newer, standard library only."""

import http.client
import json
import socket
import threading
import urllib.parse

from board import NONCE_HEADER, SEAL_HEADER, new_nonce, read_secret, sealed

MORE_ROUNDS = 5         # most times new words or a refused reply go back to the agent, per card

VIA_WORDS = {"mini": "typed in the small card", "voice": "spoken"}
# a reminder's fields that are not among its details: the mark, its words and its
# line, which have places of their own, and when it went off, which due and late say
REMINDER_SHOWN = ("from", "text", "line", "ts")
REFUSALS_SHOWN = 5      # refused titles one reply lists; the rest are counted
AGAIN_NOTE = ("The operator restarted while you were working on this card, so your earlier turn on it was lost. "
              "Answer it again, in full.")
WORKER_ENDED = ("The operator restarted, so any worker you started for card %s was ended. Finish that card now. "
                "Nothing you write in answer to this message is posted for you, so post what the person needs "
                "on that card yourself, with the two calls the runbook gives for a reply.")


class BoardError(Exception):
    """The board did not answer, or answered something the operator cannot go on from."""


class Board:
    """The board on its own port. base and key_file may each be a function
    returning the current one, for a board that can move to another port or
    make a new key while the operator runs. seal_file, when given, is the file
    of the key the operator shares with the board: every answer must then carry
    the board's seal."""

    def __init__(self, base, key_file, seal_file=None):
        self._base = base
        self._key_file = key_file
        self._seal_file = seal_file
        self._calls = set()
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
        """(status, answer) for one call: answer is the JSON the board sent, or None."""
        if self.aborted:
            raise BoardError("the board is no longer called")
        base = self._base() if callable(self._base) else self._base
        where = urllib.parse.urlsplit(base)
        path = route + ("?" + urllib.parse.urlencode(query) if query else "")
        headers = {"Authorization": "Bearer " + self._key()}
        secret = nonce = None
        if self._seal_file is not None:
            secret = read_secret(self._seal_file)
            if not secret:
                raise BoardError("the operator's key file cannot be read")
            nonce = headers[NONCE_HEADER] = new_nonce()
        # http.client never reads a proxy from the environment: one named in this
        # account's settings would be handed the key
        conn = http.client.HTTPConnection(where.hostname, where.port or 80, timeout=timeout)
        with self._lock:
            self._calls.add(conn)
        try:
            conn.request(method, path, body=body, headers=headers)
            response = conn.getresponse()
            raw, status = response.read(), response.status
            seal = response.getheader(SEAL_HEADER)
        except (OSError, http.client.HTTPException, ValueError):
            raise BoardError("the board did not answer %s" % route)
        finally:
            with self._lock:
                self._calls.discard(conn)
            conn.close()
        if secret is not None and not sealed(secret, nonce, method, path, status, raw, seal):
            raise BoardError("an answer to %s could not be checked as your board's" % route)
        try:
            return status, json.loads(raw)
        except ValueError:
            return status, None

    def abort(self):
        """No more calls, and the ones open now are cut: a listen call that
        would otherwise sit for the rest of its wait ends at once."""
        self.aborted = True
        with self._lock:
            held = list(self._calls)
        for conn in held:
            sock = conn.sock
            if sock is not None:
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass


def _who(by, agent):
    if by == "agent":
        return "an agent (%s) sending for the person" % agent if agent else "an agent sending for the person"
    return "the person"


def _messages(texts, vias, bys, agents):
    lines = []
    for i, text in enumerate(texts):
        via = vias[i] if i < len(vias) else None
        by = bys[i] if i < len(bys) else None
        agent = agents[i] if i < len(agents) else None
        how = VIA_WORDS.get(via)
        lines.append("Message from %s%s:\n%s" % (_who(by, agent), ", " + how if how else "", text))
    return "\n\n".join(lines)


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


def prompt_text(claim):
    """The prompt for a claim the board handed over: the card's id and title,
    then each message with how it was typed and who sent it, the last message
    last, then each message typed in the card's widget, then each reminder or
    follow-up that went off on the card."""
    parts = [_messages(claim.get("messages") or [], claim.get("message_via") or [], claim.get("message_by") or [],
                       claim.get("message_agent") or []),
             _widget_messages(claim.get("widget_messages") or []),
             _reminders(claim.get("reminder_messages") or [])]
    return "Card %s: %s\n\n%s" % (claim.get("box"), claim.get("title") or "(no title)",
                                  "\n\n".join(p for p in parts if p))


def more_text(card, fresh):
    """The prompt for what came on the card after it was handed over."""
    parts = [_messages(fresh.get("messages") or [], fresh.get("message_via") or [],
                       fresh.get("message_by") or [], fresh.get("message_agent") or []),
             _widget_messages(fresh.get("widget_messages") or [])]
    return "More came on card %s:\n\n%s" % (card, "\n\n".join(p for p in parts if p))


def again_text(claim):
    """The prompt for a card whose earlier turn was lost when the operator
    ended: the card as prompt_text gives it, with any words typed in its widget,
    and a last line saying so."""
    return prompt_text(claim) + "\n\n" + AGAIN_NOTE


def worker_ended_text(card):
    """The message, with no card attached, for a card the agent answered itself
    and then held its turn open on for a worker: the restart ended the worker."""
    return WORKER_ENDED % card


def refusal_line(title):
    """The plain line one refused request puts on the card."""
    return ("Facilitator refused a request from the agent: %s. Asking you for an OK on a card is not built yet, "
            "so every request that needs one is turned down." % (title or "no title was given"))


def refusal_lines(turns):
    """The text for every request the turns' agent was refused, to put after
    the reply, or ''. One request gets its own sentence. Two or more get the
    reason said once and the titles in a list, the first REFUSALS_SHOWN of them
    and a last item counting the rest."""
    titles = [t for turn in turns for t in getattr(turn, "refused", [])]
    if len(titles) < 2:
        return refusal_line(titles[0]) if titles else ""
    items = ["- %s" % (t or "no title was given") for t in titles[:REFUSALS_SHOWN]]
    if len(titles) > REFUSALS_SHOWN:
        items.append("- and %d more" % (len(titles) - REFUSALS_SHOWN))
    return ("Facilitator refused %d requests from the agent, because asking you for an OK on a card is not built yet:"
            "\n\n%s" % (len(titles), "\n".join(items)))


def take_card(board, lane, agent_name, wait_seconds=30):
    """Listen for the lane's next card and confirm it. The claim the board
    handed over, or None when no card came within wait_seconds. Raises
    BoardError when the board cannot be reached or refuses a call."""
    status, claim = board.call("GET", "/wait", {"owner": lane, "timeout": wait_seconds, "agent": agent_name},
                               timeout=wait_seconds + 15)
    if status != 200 or not isinstance(claim, dict):
        raise BoardError("the board answered %s to the listen call" % status)
    if claim.get("idle") or not claim.get("box"):
        return None
    status, confirmed = board.call("POST", "/ack", {"owner": lane, "token": claim.get("ack") or ""})
    if status != 200 or not isinstance(confirmed, dict) or confirmed.get("ok") is not True:
        raise BoardError("the board did not take the confirmation of the card")
    return claim


def cut_off_cards(board, lane, cut_off):
    """What the cards a restart cut off (ids, in cut_off) need. A pair: the claim
    to hand to the agent again, and the ids of the cards to tell it about.

    The claim is the card the lane still holds, when it is one of cut_off; None
    when the lane holds no card or another one, or nothing waits on the card.
    The board's own claim is not handed out twice, so the card's title and the
    words waiting on it are read off the board's state; where each was typed
    (the small card, voice) is not there, and what the person typed in the card's
    widget since comes from the check for new words, which hands it over once.
    The reminders and follow-ups the claim handed over are never in the board's
    state: the same check, asked with held=1, gives them again.

    The ids are the cards of cut_off the lane does not hold that the board shows
    with no words waiting: the agent answered each itself and held its turn open
    for a worker, which the restart ended. A card with words waiting is handed
    out by the board on its own, and a card the board does not show is gone.
    Raises BoardError when the board cannot be reached or refuses a call."""
    status, fresh = board.call("GET", "/fresh", {"owner": lane, "held": "1"})
    if status != 200 or not isinstance(fresh, dict):
        raise BoardError("the board answered %s to the check for new words" % status)
    held = fresh.get("box")
    status, state = board.call("GET", "/state", timeout=60)
    if status != 200 or not isinstance(state, dict):
        raise BoardError("the board answered %s to the request for its state" % status)
    boxes = {b.get("id"): b for b in state.get("boxes") or [] if isinstance(b, dict)}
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
    told = []
    for card in cut_off:
        found = boxes.get(card)
        if card != held and card not in told and found is not None and not found.get("pendingTexts"):
            told.append(card)
    return claim, told


def finish_card(board, lane, claim, first, ask, newest=None):
    """Have the agent's turn for a claim end well and post its answer. `first`
    is a function that returns the first turn once it has ended (the prompt for
    the claim, prompt_text, was sent already); `ask(text)` sends more and returns
    that turn ended. `newest`, when given, says whether this claim is still the
    newest hand-over of its card; one that is not posts nothing. A dict: card,
    title, turns (every turn asked), reply (the text posted, or None), and why,
    a plain sentence, when nothing was posted. Raises BoardError when the board
    cannot be reached or refuses a call, and whatever `first` and `ask` raise."""
    card = claim["box"]
    done = {"card": card, "title": claim.get("title"), "turns": [], "reply": None, "why": None}
    rounds, turn = 0, first()
    while True:
        done["turns"].append(turn)
        if turn.stop_reason != "end_turn":
            done["why"] = "the turn stopped with %r, not at its end" % (turn.stop_reason,)
            return done
        if newest is not None and not newest():
            # checked before /fresh, which would hand the newer claim's words to this turn
            done["why"] = "the card was handed over again, so the newer turn answers it"
            return done
        status, fresh = board.call("GET", "/fresh", {"owner": lane})
        if status != 200 or not isinstance(fresh, dict):
            raise BoardError("the board answered %s to the check for new words" % status)
        held = fresh.get("box")
        if held != card:
            # the claim is gone or moved on: the agent answered the card itself
            # (a reply releases the claim), or the board took the card back
            done["why"] = ("the agent answered the card itself, so nothing was posted" if held is None
                           else "the lane's claim moved to another card, so nothing was posted")
            return done
        if fresh.get("messages") or fresh.get("widget_messages"):
            text = more_text(card, fresh)
        else:
            reply = turn.last_message()
            if not reply.strip():
                done["why"] = "the agent wrote no message to post"
                return done
            lines = refusal_lines(done["turns"])
            status, posted = _post(board, card, reply + ("\n\n" + lines if lines else ""))
            if (status != 200 or not _ok(posted)) and lines:
                status, posted = _post(board, card, reply)      # the lines were not worth losing the answer for
                lines = ""
            if status == 200 and _ok(posted):
                done["reply"] = reply + ("\n\n" + lines if lines else "")
                return done
            problem = (posted or {}).get("error") if isinstance(posted, dict) else None
            if not problem or rounds >= MORE_ROUNDS:
                done["why"] = "the board refused the reply: %s" % (problem or status)
                return done
            text = "The board refused your reply: %s\n\nWrite the whole reply again." % problem
        rounds += 1
        if rounds > MORE_ROUNDS:
            done["why"] = "new words kept coming, so nothing was posted"
            return done
        turn = ask(text)


def _post(board, card, reply):
    return board.call("POST", "/reply", {"box": card}, body=reply.encode("utf-8"))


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
