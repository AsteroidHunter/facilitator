"""One card for one lane: the board's hand-off to an agent and the agent's
reply back, the way an agent in a terminal does it today, but spending no
model turn on waiting.

    cards.serve_card(board, lane, agent_name, ask)

listens for the lane's next card (GET /wait), confirms it (POST /ack), hands
the agent the card's words as one prompt, asks the board whether anything new
came meanwhile (GET /fresh), and, when nothing did, posts the turn's last
message as the reply (POST /reply). When something did, the agent is handed
what came, in one more prompt, and the same check is made again.

`ask(text)` is any function that gives the text to the agent and returns what
the turn gave back: an object with `stop_reason` and `last_message()` (acp.Turn
is one). The board's address and the file holding its key are parameters.
The board is called on its own port with its key as a bearer header, never
through a proxy, which would be handed the key.

Runs on python3 3.7 and newer, standard library only."""

import json
import urllib.error
import urllib.parse
import urllib.request

# no proxy, ever: one named in this account's settings would be handed the key
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

MORE_ROUNDS = 5         # most times new words are handed over after a turn, per card

VIA_WORDS = {"mini": "typed in the small card", "voice": "spoken"}


class BoardError(Exception):
    """The board did not answer, or answered something the operator cannot go on from."""


class Board:
    def __init__(self, base, key_file):
        self.base = base.rstrip("/")
        self.key_file = key_file

    def _key(self):
        try:
            with open(str(self.key_file)) as held:
                key = held.read().strip()
        except OSError:
            raise BoardError("the board's key file cannot be read")
        if not key:
            raise BoardError("the board's key file is empty")
        return key

    def call(self, method, route, query=None, body=None, timeout=30):
        """(status, answer) for one call: answer is the JSON the board sent, or None."""
        url = self.base + route + ("?" + urllib.parse.urlencode(query) if query else "")
        request = urllib.request.Request(url, data=body, method=method,
                                         headers={"Authorization": "Bearer " + self._key()})
        try:
            with OPENER.open(request, timeout=timeout) as response:
                raw, status = response.read(), response.status
        except urllib.error.HTTPError as refused:
            with refused:
                raw, status = refused.read(), refused.code
        except (OSError, ValueError):
            raise BoardError("the board did not answer %s" % route)
        try:
            return status, json.loads(raw)
        except ValueError:
            return status, None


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


def prompt_text(claim):
    """The prompt for a claim the board handed over: the card's id and title,
    then each message with how it was typed and who sent it. The last message
    comes last."""
    return "Card %s: %s\n\n%s" % (claim.get("box"), claim.get("title") or "(no title)", _messages(
        claim.get("messages") or [], claim.get("message_via") or [], claim.get("message_by") or [],
        claim.get("message_agent") or []))


def more_text(card, fresh):
    """The prompt for what came on the card after it was handed over."""
    parts = [_messages(fresh.get("messages") or [], fresh.get("message_via") or [],
                       fresh.get("message_by") or [], fresh.get("message_agent") or [])]
    for entry in fresh.get("widget_messages") or []:
        if isinstance(entry, dict) and entry.get("text"):
            parts.append("Message typed in the card's widget:\n%s" % entry["text"])
    return "More came on card %s:\n\n%s" % (card, "\n\n".join(p for p in parts if p))


def serve_card(board, lane, agent_name, ask, wait_seconds=30):
    """Take the lane's next card, have the agent answer it, post the answer.
    None when no card came within wait_seconds. Otherwise a dict: card, title,
    turns (every turn asked), reply (the text posted, or None), and why, a
    plain sentence, when nothing was posted. Raises BoardError when the board
    cannot be reached or refuses a call."""
    status, claim = board.call("GET", "/wait", {"owner": lane, "timeout": wait_seconds, "agent": agent_name},
                               timeout=wait_seconds + 15)
    if status != 200 or not isinstance(claim, dict):
        raise BoardError("the board answered %s to the listen call" % status)
    if claim.get("idle") or not claim.get("box"):
        return None
    card = claim["box"]
    status, confirmed = board.call("POST", "/ack", {"owner": lane, "token": claim.get("ack") or ""})
    if status != 200 or not isinstance(confirmed, dict) or confirmed.get("ok") is not True:
        raise BoardError("the board did not take the confirmation of the card")
    done = {"card": card, "title": claim.get("title"), "turns": [], "reply": None, "why": None}
    text = prompt_text(claim)
    for _ in range(MORE_ROUNDS + 1):
        turn = ask(text)
        done["turns"].append(turn)
        if turn.stop_reason != "end_turn":
            done["why"] = "the turn stopped with %r, not at its end" % (turn.stop_reason,)
            return done
        status, fresh = board.call("GET", "/fresh", {"owner": lane})
        if status != 200 or not isinstance(fresh, dict):
            raise BoardError("the board answered %s to the check for new words" % status)
        held = fresh.get("box")
        if held is not None and held != card:
            done["why"] = "the lane's claim moved to another card, so nothing was posted"
            return done
        if not (fresh.get("messages") or fresh.get("widget_messages")):
            break
        text = more_text(card, fresh)
    else:
        done["why"] = "new words kept coming, so nothing was posted"
        return done
    reply = turn.last_message()
    if not reply.strip():
        done["why"] = "the agent wrote no message to post"
        return done
    status, posted = board.call("POST", "/reply", {"box": card}, body=reply.encode("utf-8"))
    if status != 200 or not isinstance(posted, dict) or posted.get("ok") is not True:
        done["why"] = "the board refused the reply: %s" % ((posted or {}).get("error") or status)
        return done
    done["reply"] = reply
    return done
