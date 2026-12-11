#!/usr/bin/env python3
"""`facilitator magic` for an agent on one of the person's servers.

The facilitator command is the Mac's, and the board is there; on a server,
where the setup program (app/agent_operator/pair.py) put this skill in
~/.facilitator/skill with remote.json beside it, this takes the same words
and sends them to the board's agent door, as the runbook's curl lines go,
with the key of the lane whose card it names, which the server's operator
keeps in ~/.facilitator/operator/lanes/<lane>.key for the agent it started
there. The door
lets a lane's key reach that lane's cards alone. The content is read here,
so the board is handed bytes and never a path. Prints the board's answer as
one JSON line, or exits 1 with the board's words; never a key or the
board's address. Runs on python3 3.7 and newer, standard library only."""

import errno
import http.client
import io
import json
import re
import select
import sys
import urllib.parse
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
REMOTE_FILE = REPO / "remote.json"
LANE_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,99}")
TIMEOUT = 60          # seconds: the board asks a website within its own 15 before it answers
CONTINUE_WAIT = 5     # seconds a body waits for the board's 100 Continue before it goes anyway
PIECE = 64 * 1024     # bytes sent at a time, looking for an early answer between them
HEAD_MAX = 16 * 1024  # bytes of an answer's head read before the body is sent

MAGIC_KINDS = ("text", "markdown", "html", "image", "url")
MAGIC_ACTIONS = ("close", "reopen", "show", "widget")
MAGIC_HELP = """usage: magic.py CARD KIND (CONTENT | --file PATH | -) [--title TITLE] [--widget NAME] [--anyway REASON] [--agent NAME]
       magic.py CARD check (--file PATH | -)
       magic.py CARD close|reopen|show
       magic.py CARD answer ABOUT (TEXT | --file PATH | -) [--agent NAME]
       magic.py CARD widget

On one of the person's servers, what `facilitator magic` is on the Mac, with
the same words. Fill a card's magic box on the Mac board and open it, in
place of what it held. KIND is text, markdown, html, image or url. CONTENT
is the words, or one https address for url and image; --file sends a file's
contents (a picture's bytes for image) and - reads standard input. close
hides the box and keeps it, reopen shows it again, show prints what it
holds (and, for a page, what the check found). A picture in a markdown box
may be an https address on the public internet; the board downloads it once
when the box is posted.

An html page is drawn by the open board before it is posted, at the phone's and
the Mac's widths, and refused only for a fault that breaks it: the whole page
runs past the box at the phone's or the Mac's usual width, it shows nothing, or
a script, style or picture is loaded by an address the sealed box cannot reach.
The refusal says what is wrong and how to fix it. Anything else the check finds
(small buttons, a part squeezed on the phone, a spill only in the narrowest Mac
box, an outside font such as a Google Fonts link) is printed as a warning in
the answer, and the page is posted. A page that is wide on purpose, such as a
copy of the board, says so with
<meta name="box" content="width=1440"> (360 to 2000) and is shown shrunk to
fit; a table or timeline that is wide on purpose takes data-box="scroll" and
scrolls inside its own frame. --anyway REASON posts a refused page as it is
and keeps the reason with the box. check draws a page and prints what the
check found without posting it. With no board page open the page is posted
unchecked, and the answer says ran false.

A card's title written as [[Exact title]] (or [[Exact title|short words]]) in a
markdown box or an html page links the box's card to that card, and opens it
when the person clicks it. Fill the box with --agent and your code name: the
board finds each card, refuses a title that names no card but is close to one
(the refusal names the close titles; mark a card still to be made with
new:: before its title), and keeps the links under your name. In a page write
each title plainly in its words or its script, never in an attribute, and put
data-box-links="off" on a part, a script included, whose [[ ]] are no titles;
inside code and pre they stay as typed.

Every page also gets working localStorage and sessionStorage, its fields kept
as they change, and a copy the board does (navigator.clipboard.writeText).

--widget NAME (lowercase letters, digits and -) makes an html page a widget:
the person's messages typed in it reach you in /wait and /fresh as
widget_messages, and never on the card. answer puts your answer about ABOUT,
one of the page's own ids ("" for none), into the open widget, never on the
card; --agent names you, with answer and with every post. widget prints the
widget's messages, answers and memory. Prints the board's answer as one JSON
line; exits 1 with the board's words when it refuses."""


class LinkDown(Exception):
    """The board's door does not answer: the tailnet, the Mac or the board is
    away."""


class Blocked(LinkDown):
    """The operating system or a sandbox did not let this process connect to
    the board's door, which says nothing about whether the board is up."""


def remote_record():
    """remote.json, which the setup program wrote beside this skill on a
    server: {server, name, board, home}. None on the Mac."""
    try:
        rec = json.loads(REMOTE_FILE.read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(rec, dict) or not isinstance(rec.get("home"), str) or not rec["home"].startswith("/"):
        return None
    if not isinstance(rec.get("board"), str) or not re.fullmatch(r"https?://[^/?#\s]+", rec["board"]):
        return None
    return rec


def lane_keys(rec):
    """The lane keys this server's operator keeps, in their lanes' order."""
    out = []
    top = Path(rec["home"])
    for held in sorted((top / "operator" / "lanes").glob("*.key")):
        if not LANE_ID.fullmatch(held.stem):
            continue
        try:
            key = held.read_text().strip()
        except OSError:
            continue
        if key:
            out.append(key)
    return out


def first_answer(conn):
    """What the board says to a request whose body waits on its word: None
    for 100 Continue, or (status, body) when it answered at once, as it does
    to a body it will not take. The head is read a byte at a time, so
    nothing of a later answer is taken from http.client."""
    head = b""
    while not head.endswith(b"\r\n\r\n"):
        got = conn.sock.recv(1)
        if not got or len(head) > HEAD_MAX:
            raise ValueError("no answer")
        head += got
    line, _, rest = head.partition(b"\r\n")
    status = int(line.split()[1])
    if status == 100:
        return None
    length = int(http.client.parse_headers(io.BytesIO(rest)).get("Content-Length") or -1)
    raw = b""
    while length < 0 or len(raw) < length:
        got = conn.sock.recv(PIECE)
        if not got:
            break
        raw += got
    return status, raw


def send_body(conn, body):
    """The body in pieces, stopping once the board has answered, should it
    answer without asking for the body first."""
    view = memoryview(body)
    try:
        for at in range(0, len(body), PIECE):
            if select.select([conn.sock], [], [], 0)[0]:
                return
            conn.sock.sendall(view[at:at + PIECE])
    except OSError:
        pass   # the board closed early; its answer, if any, is read next


def ask(rec, method, route, key, body=None):
    """(status, answer) from the board's door; LinkDown when nothing answers.
    http.client asks no proxy, so the key goes nowhere but the door. A body
    waits for the board's 100 Continue: one it will not take is refused
    before any of it is sent, and that answer is never cut off by a body
    still on its way."""
    door = urllib.parse.urlsplit(rec["board"])
    kind = http.client.HTTPSConnection if door.scheme == "https" else http.client.HTTPConnection
    try:
        conn = kind(door.hostname, door.port, timeout=TIMEOUT)
    except ValueError:
        raise LinkDown()
    try:
        conn.putrequest(method, route, skip_accept_encoding=True)
        conn.putheader("Authorization", "Bearer " + key)
        if body is not None:
            conn.putheader("Content-Length", str(len(body)))
        if body:
            conn.putheader("Expect", "100-continue")
        conn.endheaders()
        early = None
        if body:
            if select.select([conn.sock], [], [], CONTINUE_WAIT)[0]:
                early = first_answer(conn)
            if early is None:
                send_body(conn, body)
        if early is None:
            response = conn.getresponse()
            raw, status = response.read(), response.status
        else:
            status, raw = early
    except (OSError, ValueError, IndexError, http.client.HTTPException) as problem:
        if isinstance(problem, PermissionError) or getattr(problem, "errno", None) in (errno.EPERM, errno.EACCES):
            raise Blocked()
        raise LinkDown()
    finally:
        conn.close()
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, None


def refusal(status, answer):
    """The board's own words for a refusal, as the Mac's command prints them."""
    said = answer.get("error") if isinstance(answer, dict) else None
    return "magic: " + (said if isinstance(said, str) and said else "the board answered " + str(status))


def main(argv):
    words = argv[1:]
    if words in ([], ["-h"], ["--help"]):
        if words:
            print(MAGIC_HELP)
            return
        sys.exit(MAGIC_HELP)
    named, rest = {"--title": None, "--file": None, "--widget": None, "--agent": None, "--anyway": None}, []
    at = 0
    while at < len(words):
        word = words[at]
        if word in named:
            if at + 1 == len(words):
                sys.exit("magic: " + word + " needs a value")
            named[word] = words[at + 1]
            at += 2
            continue
        rest.append(word)
        at += 1
    title, path, widget, agent = named["--title"], named["--file"], named["--widget"], named["--agent"]
    anyway = named["--anyway"]
    if len(rest) < 2:
        sys.exit(MAGIC_HELP)
    card, what, content = rest[0], rest[1], rest[2:]

    def given(content):
        """The content, given once: one argument, --file PATH or - for
        standard input."""
        if len(content) + (path is not None) != 1:
            sys.exit("magic: give the content once: as one argument, as --file PATH, or as - to read standard input")
        if path is not None:
            try:
                return Path(path).expanduser().read_bytes()
            except OSError as error:
                sys.exit("magic: " + path + " cannot be read: " + (error.strerror or str(error)))
        if content[0] == "-":
            return sys.stdin.buffer.read()
        return content[0].encode("utf-8")

    if what == "answer":
        if title is not None or widget is not None or anyway is not None:
            sys.exit("magic: answer takes the card, the id it is about, the answer and --agent")
        if not content:
            sys.exit("magic: answer needs the id it is about (\"\" for none), then the answer")
        body = given(content[1:])
        method, route, query = "POST", "/magic/answer", {"box": card, "about": content[0]}
        if agent is not None:
            query["agent"] = agent
    elif what == "check":
        if title is not None or widget is not None or agent is not None or anyway is not None:
            sys.exit("magic: check takes the card and the page, as --file PATH or - to read standard input")
        body = given(content)
        method, route, query = "POST", "/magic/check-page", {"box": card}
    elif what in MAGIC_ACTIONS:
        if content or path is not None or title is not None or widget is not None or agent is not None or anyway is not None:
            sys.exit("magic: " + what + " takes only the card")
        method, route, body, query = ("GET" if what in ("show", "widget") else "POST",
                                      {"show": "/magic", "widget": "/magic/widget"}.get(what, "/magic/" + what),
                                      None if what in ("show", "widget") else b"", {"box": card})
    elif what in MAGIC_KINDS:
        if anyway is not None and what != "html":
            sys.exit("magic: --anyway goes with an html page, which is the one thing that is checked")
        if anyway is not None and not anyway.strip():
            sys.exit("magic: --anyway needs the reason the page is posted as it is, in a few words")
        body = given(content)
        method, route, query = "POST", "/magic", {"box": card, "kind": what}
        if title is not None:
            query["title"] = title
        if widget is not None:
            query["widget"] = widget
        if anyway is not None:
            query["anyway"] = anyway
        if agent is not None:
            query["agent"] = agent
    else:
        sys.exit("magic: " + what + " is not one of " + ", ".join(MAGIC_KINDS) + ", " + ", ".join(MAGIC_ACTIONS) + ", answer, check")
    rec = remote_record()
    if rec is None:
        sys.exit("magic: this is not one of the person's servers; on the Mac run facilitator magic")
    keys = lane_keys(rec)
    if not keys:
        sys.exit("magic: this server's operator holds no lane's key yet")
    look = "/magic?" + urllib.parse.urlencode({"box": card})
    try:
        # the door lets only the card's own lane's key read its box, so each
        # key held here is tried with that reading, which changes nothing,
        # until one is let through; nothing is sent with a key it refuses
        chosen, refused = None, None
        for key in keys:
            status, answer = ask(rec, "GET", look, key)
            if status not in (401, 403):
                chosen = key
                break
            if refused is None or status == 403:
                refused = (status, answer)
        if chosen is None:
            sys.exit(refusal(*refused))
        if what != "show":
            status, answer = ask(rec, method, route + "?" + urllib.parse.urlencode(query), chosen, body)
    except Blocked:
        sys.exit("magic: the operating system or a sandbox blocked this call to the board; that does not "
                 "mean the board is down. Run the command again through the host's permission retry, "
                 "as the facilitator skill says")
    except LinkDown:
        sys.exit("magic: the board cannot be reached now (the Mac asleep, Tailscale or the board down); "
                 "try again in a minute")
    if status != 200 or not isinstance(answer, dict):
        sys.exit(refusal(status, answer))
    print(json.dumps(answer, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv)
