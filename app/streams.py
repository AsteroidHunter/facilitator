"""Streams v0: a timed one-sentence update of what happens across the person's work, posted
quietly on one card, the stream card (a card titled "streams-v0" of a lane in LANES).

Two halves, and only the second one uses a model:

  fact lines   The board writes a plain line, by itself and with no model, for each thing that
               matters: a worker starting or ending, a card that waits on the person, a merge,
               a card done. They are kept (STATE key "streams", `lines`) until the next update.
  the update   At the time its tier allows, the board hands the lines since the last update to
               one short model call (the operator's, agent_operator/explain.py StreamWriter, on
               the person's own Claude Code sign-in) and posts the sentence it writes as a reply
               on the stream card with no push, no chime and no turn handed to the person
               (server.py _stream_v0_post).

The tiers go by how many cards have work running (green) when the clock looks:

  lots     LOTS cards or more: an update every 30 minutes
  sparse   one or two: an update every 60 minutes
  none     none: no update, and no call; the lines wait for the next time work runs

An update is due only when lines wait, and its time counts from the later of the last update
and the moment work began again, so work that starts after a quiet stretch says nothing for one
gap. Nothing here reads the clock, the board or the lock: the caller passes everything in, which
is what tests/test_streams.py does."""

import re

TITLE = "streams-v0"            # the title of the stream card
LANES = ("facilitator",)        # v0: the stream card of these lanes' projects alone is on
LOTS = 3                        # cards with work running from which the gap is the short one
GAP_LOTS = 30 * 60              # seconds between updates while a lot runs
GAP_SPARSE = 60 * 60            # seconds between updates while a little runs
LINES_MAX = 120                 # fact lines kept; the oldest go first
LINES_KEEP = 3 * 86400          # seconds a fact line is kept at most
PACKET_LINES = 40               # lines the model is given, the newest
SAID_KEPT = 3                   # earlier updates kept, so the next does not repeat them
SENTENCE_MAX = 400              # characters an update may be before it is cut at a full stop or not posted
TITLE_MAX = 80

_MARKS = re.compile(r"\[\[|\]\]")
_SPACE = re.compile(r"\s+")
_DASH = re.compile(r"(\[\[[^\[\]]*\]\])|\s*\u2014\s*")     # an em dash outside a title


def tier(running: int) -> str:
    """lots, sparse or none, for this many cards with work running."""
    if running <= 0:
        return "none"
    return "lots" if running >= LOTS else "sparse"


def gap(running: int):
    """Seconds between updates for this many cards with work running, or None for none."""
    return {"lots": GAP_LOTS, "sparse": GAP_SPARSE, "none": None}[tier(running)]


def fresh() -> dict:
    """The record kept in the board's state: lines, last (time of the last update, 0 for none),
    since (when work began again, or None while none runs), said (the last updates' words)."""
    return {"lines": [], "last": 0.0, "since": None, "said": []}


def clean(state) -> dict:
    """state as a record that can be trusted: a missing or damaged one is made fresh."""
    if not isinstance(state, dict):
        return fresh()
    out = fresh()
    lines = [x for x in state.get("lines") or [] if isinstance(x, dict) and isinstance(x.get("w"), str)
             and isinstance(x.get("t"), (int, float))]
    out["lines"] = [{"t": float(x["t"]), "w": x["w"]} for x in lines][-LINES_MAX:]
    out["last"] = float(state["last"]) if isinstance(state.get("last"), (int, float)) else 0.0
    out["since"] = float(state["since"]) if isinstance(state.get("since"), (int, float)) else None
    out["said"] = [w for w in state.get("said") or [] if isinstance(w, str)][-SAID_KEPT:]
    return out


def mark(title: str) -> str:
    """A card's title as the words name it: inside [[ ]], on one line, with no mark of its own."""
    one = _SPACE.sub(" ", _MARKS.sub("", title or "")).strip()
    return "[[%s]]" % (one[:TITLE_MAX].rstrip() if one else "an untitled card")


def fact(kind: str, data: dict):
    """The plain line for one thing that happened, or None for a thing that makes no line.
    kind is the board event's type, or "waits" for a card that turned to the person; data
    is the event's data (title, how, branch, into)."""
    card = mark(data.get("title", ""))
    how = data.get("how", "")
    if kind == "worker.started":
        return "A worker started on %s." % card
    if kind == "worker.ended":
        return {"stopped": "A worker on %s was stopped.", "cut off": "A worker on %s was cut off."}.get(
            how, "A worker on %s finished.") % card
    if kind == "waits":
        return "%s waits on the person." % card
    if kind == "branch.merged":
        into = data.get("into", "")
        return "The work on %s was merged%s." % (card, " into %s" % into if into else "")
    if kind == "card.done" and how == "moved":
        return "%s was marked done." % card
    return None


def add_line(state: dict, now: float, words: str) -> None:
    """Keep one line, unless it repeats the line before it. Old and surplus lines go."""
    lines = state["lines"]
    if lines and lines[-1]["w"] == words:
        return
    lines.append({"t": now, "w": words})
    lines[:] = [x for x in lines if now - x["t"] <= LINES_KEEP][-LINES_MAX:]


def look(state: dict, now: float, running: int) -> None:
    """What a look at the clock notes: while none runs, work has not begun again (since is None);
    the first look that sees work after that marks the moment."""
    if running <= 0:
        state["since"] = None
    elif state["since"] is None:
        state["since"] = now


def due(state: dict, now: float, running: int, speed: float = 1.0) -> bool:
    """Whether an update is due: lines wait, work runs, and one gap of the tier has passed since the
    later of the last update and the moment work began again. The gap is the tier's now, so an
    update that waited out 60 minutes of a quiet stretch is due as soon as a lot runs and 30 have
    passed."""
    wait = gap(running)
    if wait is None or not state["lines"]:
        return False
    wait = wait / speed        # a copy board's test runs the gaps faster; 1 everywhere else
    began = state["last"] if state["since"] is None else max(state["last"], state["since"])
    return now - began >= wait


def packet(state: dict, now: float, running: list) -> str:
    """The one message the model is given: who has work running, the lines since the last update
    with how long ago each was, and the earlier updates (so it does not repeat them). running
    is the titles of the cards with work running."""
    out = []
    if running:
        out.append("Work is running on %d card%s: %s." % (len(running), "" if len(running) == 1 else "s",
                                                          ", ".join(mark(t) for t in running[:12])))
    else:
        out.append("No work is running.")
    out.append("Since the last update:")
    for one in state["lines"][-PACKET_LINES:]:
        minutes = max(0, int((now - one["t"]) // 60))
        out.append("- %s (%s)" % (one["w"], "just now" if minutes < 1 else "%d min ago" % minutes))
    if state["said"]:
        out.append("Earlier updates, which you must not repeat:")
        out += ["- %s" % w for w in state["said"]]
    return "\n".join(out)


def sentence(text, known: set):
    """The model's words as the update to post, or None when they cannot be one: one line of
    text, any [[title]] that names no card on the board (known: the titles that do) with its marks
    taken off, an em dash outside a title made a comma, and at most SENTENCE_MAX characters."""
    if not isinstance(text, str):
        return None
    one = _SPACE.sub(" ", text).strip().strip('"').strip()
    if not one or one.lower().rstrip(".") in ("nothing", "none", "no update"):
        return None
    one = re.sub(r"\[\[([^\[\]]*)\]\]", lambda m: m.group(0) if m.group(1) in known else m.group(1), one)
    one = _DASH.sub(lambda m: m.group(1) or ", ", one)
    if len(one) > SENTENCE_MAX:
        cut = one[:SENTENCE_MAX]
        stop = max(cut.rfind(". "), cut.rfind("."))
        if stop < SENTENCE_MAX // 3:
            return None
        one = cut[:stop + 1]
    return one


def posted(state: dict, now: float, words: str, upto: float) -> None:
    """An update was posted: the lines up to upto (the time its packet was made) are done, those that
    came while the model wrote stay for the next, and the clock counts from now."""
    state["lines"] = [x for x in state["lines"] if x["t"] > upto]
    state["last"] = now
    state["said"] = (state["said"] + [words])[-SAID_KEPT:]


def passed(state: dict, now: float, upto: float) -> None:
    """The model had nothing to say about the lines up to upto: they are done and the clock counts from now,
    with no update kept."""
    state["lines"] = [x for x in state["lines"] if x["t"] > upto]
    state["last"] = now
