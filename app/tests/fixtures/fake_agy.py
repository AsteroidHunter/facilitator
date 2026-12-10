#!/usr/bin/env python3
"""A scripted stand-in for Google's Antigravity CLI (agy) for the operator's tests: no model, no
network, no Google account, standard library only. First written only from Google's pages (the ACP
page and the CLI reference of antigravity.google/docs, and the changelog, read Nov 29), with every
undocumented behavior a guess; the guesses a recording of the real agy 1.5.25 settled now give what
agy gave (fixtures/recorded-agy-sessions.json, test_agy_recording.py checks them against it).

Documented (the ACP page, the CLI reference, the changelog):

  agy acp                  an ACP server over standard input and output, one JSON message per line,
                           protocol version 1, naming itself "Antigravity ACP Server"
  agy acp --login          signs in with Google in the terminal by pasting a code, then exits
  agy acp --help           the flags of acp
  initialize               loading, resuming, listing and closing sessions
  authenticate             answers for a method it offers
  session/new              error -32000 "Authentication required" when there are no cached credentials
                           (FAKE_AGY_SIGNED_OUT); auto is hidden when it is not available (the CLI
                           reference), which FAKE_AGY_NO_AUTO stands in for
  session/request_permission  the permission request, with Allow and Deny options
  session/load, session/resume, session/list, session/close
  an unknown session id   JSON-RPC error -32002 (changelog 1.5.15)

Recorded (agy 1.5.25):

  `agy --version` prints the bare version and exits 0 ("1.5.20" here)
  initialize offers four ways to sign in, by id: oauth-personal, oauth-business, gemini-api-key and
    agent-platform (Google's ACP page lists a fifth, terminal-login, which agy did not offer)
  session/new gives the modes default, accept-edits, auto and plan, in that order, at default, and
    three options: model (one model), thought_level (low, medium, high and xhigh, named Low, Medium,
    High and Extra; no Max), at high, and mode
  session/set_config_option sets any of the three, answers with all three, then sends
    current_mode_update (for the mode) and config_option_update
  session/set_mode answers {} first, then sends current_mode_update and config_option_update (the
    Gemini entry sets the mode by the mode option, which answers with the mode it holds)
  session/load and session/resume come back at the defaults (thinking high, mode default), whatever the
    session was set to
  the permission options: "allow" (allow_once) and "deny" (reject_once)
  an agent message chunk carries no messageId; a usage report is {used, size}, size 1048576

Still not as agy does:

  the turn: "ECHO: " and the prompt's last line in one chunk, ending end_turn, with no thinking,
    tool calls or token counts in the answer
  the lines `agy acp --help` and `agy acp --login` print (guesses)

What it does is chosen with environment variables:

  FAKE_AGY_VERSION         what --version says it is, 1.5.20 when left out; "none" prints nothing
                           (and still exits 0)
  FAKE_AGY_HANG            "1": --version sleeps for 60 seconds, past the operator's limit
  FAKE_AGY_SIGNED_OUT      "1": session/new answers -32000 "Authentication required" until an
                           authenticate request for a method it offers has been answered
  FAKE_AGY_NO_AUTO         "1": the mode auto is not offered, and asking for it is refused
  FAKE_AGY_DIRECTORIES     "1": it offers folders beside a session's own (sessionCapabilities.additionalDirectories),
                           as the Claude and Codex adapters do (agy is not known to)
  FAKE_AGY_SLOW            seconds a turn takes; a prompt sent meanwhile steers it, as agy does (the running
                           prompt ends at once, the work goes on under the new one), and {"steered": text,
                           "running": text} is logged
  FAKE_AGY_WORKER          seconds: a prompt whose last line holds "subagent" starts one as agy did when recorded (an
                           invoke_subagent call that is in progress and completed at once, with no id, Prompt being the
                           brief "Your code name is NAME. ...", NAME being the first word after "subagent " in the
                           last line, else worker), says so, and keeps its turn open that long, steered by a prompt
                           sent meanwhile as FAKE_AGY_SLOW does, then writes "ECHO: " and the last line and ends it.
                           A last line that also holds "for card ID" first ties the subagent to that card with the
                           runbook's call (POST /worker-card?project=LANE&box=ID&agent=NAME&worker=NAME, the key in
                           FAKE_ACP_KEY_FILE, the board at FAKE_ACP_BOARD) and logs {"worker_card": {status, answer}};
                           one that holds "ask" has the subagent ask for an OK (a request with the id
                           "<a uuid>:call_step") before it reports
  FAKE_AGY_USED            the tokens a usage report says are used (2345 when left out)
  FAKE_AGY_ASK             "1": a prompt first sends session/request_permission with Allow and Deny
  FAKE_AGY_SESSIONS        a file holding the ids of the sessions it opened (a JSON list), kept across
                           its programs: each session/new adds one; load, resume and close of an id
                           not there answer -32002. Without it the sessions of one program are kept
                           in its memory
  FAKE_ACP_ENV_FILE        write the environment it was started with to this file, as JSON (for
                           `agy --version` too)
  FAKE_ACP_LOG             append what it learned of the client, one JSON object per line:
                           {"directories": {"how": "new" or "load", "folders": the session's additionalDirectories}}
                           for a session/new or session/load given any,
                           {"permission": <outcome>}, {"cancel": true}, {"closed": id},
                           {"authenticated": method}, {"picked_up": {"how", "sessionId", "cwd"}},
                           {"client": clientInfo} for each initialize
  FAKE_ACP_CWD_LOG         append {"cwd": folder} for each session/new
  FAKE_ACP_PROMPTS         append each prompt's text to this file, as {"prompt": text, "mode",
                           "model", "thinking"}
  FAKE_ACP_SETTINGS        append each change asked for, in order, as {"set": [what, value], "by":
                           "set_mode" or "option"}
"""

import json
import os
import queue
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

MODES = [("default", "Default"), ("accept-edits", "Accept edits"), ("auto", "Auto"), ("plan", "Plan")]
LEVELS = [("low", "Low"), ("medium", "Medium"), ("high", "High"), ("xhigh", "Extra")]
MODELS = [("gemini-4-hydrogen", "Gemini 4 Hydrogen")]
METHODS = ["oauth-personal", "oauth-business", "gemini-api-key", "agent-platform"]
PERMISSION = [{"optionId": "allow", "name": "Allow", "kind": "allow_once"},
              {"optionId": "deny", "name": "Deny", "kind": "reject_once"}]
SESSIONS = []               # the ids opened by this program, when FAKE_AGY_SESSIONS is not set
SIGNED = [False]
COUNT = [0]
CURRENT = [""]


def send(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def log(entry, name="FAKE_ACP_LOG"):
    path = os.environ.get(name)
    if path:
        with open(path, "a") as f:
            f.write(json.dumps(entry) + "\n")


def reply(ident, result):
    send({"jsonrpc": "2.0", "id": ident, "result": result})


def error(ident, code, message):
    send({"jsonrpc": "2.0", "id": ident, "error": {"code": code, "message": message}})


def update(body):
    send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": CURRENT[0], "update": body}})


def write_environment():
    path = os.environ.get("FAKE_ACP_ENV_FILE")
    if path:
        with open(path, "w") as f:
            json.dump(dict(os.environ), f)


def known():
    path = os.environ.get("FAKE_AGY_SESSIONS")
    if not path:
        return SESSIONS
    try:
        said = json.loads(open(path).read())
    except (OSError, ValueError):
        return []
    return [i for i in said if isinstance(i, str)] if isinstance(said, list) else []


def remember(ids):
    path = os.environ.get("FAKE_AGY_SESSIONS")
    if path:
        with open(path, "w") as f:
            f.write(json.dumps(ids))
    else:
        SESSIONS[:] = ids


def modes():
    return [m for m in MODES if not (m[0] == "auto" and os.environ.get("FAKE_AGY_NO_AUTO") == "1")]


def options(session):
    return [
        {"id": "model", "name": "Model", "category": "model", "type": "select",
         "currentValue": session["model"], "options": [{"value": v, "name": n} for v, n in MODELS]},
        {"id": "thought_level", "name": "Thinking Level", "category": "thought_level", "type": "select",
         "currentValue": session["thinking"], "options": [{"value": v, "name": n} for v, n in LEVELS]},
        {"id": "mode", "name": "Mode", "category": "mode", "type": "select",
         "currentValue": session["mode"], "options": [{"value": v, "name": n} for v, n in modes()]},
    ]


def session_answer(session, **more):
    return {"modes": {"currentModeId": session["mode"], "availableModes": [{"id": v, "name": n} for v, n in modes()]},
            "configOptions": options(session), **more}


def settled(what, value, by):
    log({"set": [what, value], "by": by}, "FAKE_ACP_SETTINGS")


INBOX = queue.Queue()       # what the client sent, read by a thread of its own so a turn can look for a steer


def _inbox():
    for line in sys.stdin:
        try:
            INBOX.put(json.loads(line))
        except ValueError:
            pass
    INBOX.put(None)


def read(wait=None):
    """The next message the client sent; None once its input has closed; False when none came in `wait`
    seconds (never, when wait is None)."""
    try:
        return INBOX.get(timeout=wait)
    except queue.Empty:
        return False


def ask(ident, params):
    """Send a permission request and read until it is answered: its answer, or None when a
    session/cancel came first."""
    send({"jsonrpc": "2.0", "id": ident, "method": "session/request_permission", "params": params})
    while True:
        message = read()
        if message is None:
            sys.exit(0)
        if "method" not in message and message.get("id") == ident:
            return message
        if message.get("method") == "session/cancel":
            log({"cancel": True})
            return None


IDENTITY = {}           # "lane" and "name": what the operator's intro told this agent it is
WORKER_UUID = "22222222-2222-4222-8222-222222222222"


def learn_identity(text):
    """Keep the lane and the code name a prompt tells, as a real agent keeps what it is told."""
    lane = re.search(r'board lane "([^"]+)"', text)
    if lane and "lane" not in IDENTITY:
        IDENTITY["lane"] = lane.group(1)
    for found in re.findall(r"Your code name is (?!now )([^\s:]+):", text):
        IDENTITY["name"] = found
    for found in re.findall(r"Your code name is now ([^\s,]+),", text):
        IDENTITY["name"] = found


def name_card(card, worker):
    """The runbook's call that ties the subagent called worker to a card, made as an agent makes it with curl, and
    its answer written to the log."""
    if "lane" not in IDENTITY or "name" not in IDENTITY:
        return
    key = open(os.environ["FAKE_ACP_KEY_FILE"]).read().strip()
    query = urllib.parse.urlencode({"project": IDENTITY["lane"], "box": card, "agent": IDENTITY["name"],
                                    "worker": worker})
    request = urllib.request.Request(os.environ["FAKE_ACP_BOARD"] + "/worker-card?" + query, data=b"",
                                     method="POST", headers={"Authorization": "Bearer " + key})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20) as answered:
            status, raw = answered.status, answered.read()
    except urllib.error.HTTPError as refused:
        with refused:
            status, raw = refused.code, refused.read()
    try:
        said = json.loads(raw)
    except ValueError:
        said = None
    log({"worker_card": {"status": status, "answer": said}})


def start_subagent(n, worker, last):
    """agy's start of a subagent, as recorded: its call, in progress and completed at once, naming no id."""
    brief = {"Prompt": "Your code name is %s. Count the files." % worker, "Role": "Counter", "TypeName": "self"}
    body = {"toolCallId": "call_sub%d" % n, "name": "invoke_subagent", "args": brief, "kind": "other",
            "title": "Run invoke_subagent", "rawInput": brief}
    update(dict(body, sessionUpdate="tool_call", status="in_progress"))
    update(dict(body, sessionUpdate="tool_call_update", status="completed"))


def prompt(ident, text, session):
    COUNT[0] += 1
    n = COUNT[0]
    log({"prompt": text, "mode": session["mode"], "model": session["model"], "thinking": session["thinking"]},
        "FAKE_ACP_PROMPTS")
    if os.environ.get("FAKE_AGY_ASK") == "1":
        update({"sessionUpdate": "tool_call", "toolCallId": "call_ask%d" % n, "kind": "execute",
                "title": "npm install", "status": "pending"})
        answer = ask(9000 + n, {"sessionId": CURRENT[0], "options": PERMISSION,
                                "toolCall": {"toolCallId": "call_ask%d" % n, "title": "npm install",
                                             "kind": "execute", "status": "pending"}})
        outcome = ((answer or {}).get("result") or {}).get("outcome") if answer else {"outcome": "cancelled"}
        outcome = outcome or {"outcome": "cancelled"}
        log({"permission": outcome})
        if outcome.get("outcome") != "selected":
            reply(ident, {"stopReason": "cancelled"})
            return
        picked = "Allowed. " if outcome.get("optionId") == "allow" else "Denied. "
    else:
        picked = ""
    learn_identity(text)
    slow = float(os.environ.get("FAKE_AGY_SLOW") or 0)
    waiting = None
    last_line = text.splitlines()[-1] if text.splitlines() else ""
    if os.environ.get("FAKE_AGY_WORKER") and "subagent" in last_line:
        slow = float(os.environ["FAKE_AGY_WORKER"])
        called = re.search(r"subagent ([\w-]+)", last_line)
        worker = called.group(1) if called else "worker"
        tied = re.search(r"for card (\S+)", last_line)
        if tied:
            name_card(tied.group(1).strip(".,"), worker)
        start_subagent(n, worker, last_line)
        update({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "A subagent runs. "}})
        if " ask" in last_line:
            waiting = {"toolCallId": WORKER_UUID + ":call_step", "title": "echo hi", "kind": "execute",
                       "status": "pending"}
    if slow:
        # a turn that takes its time. A prompt that comes meanwhile steers it, as agy does (recorded): the
        # running prompt ends at once, end_turn with no word, and the work goes on under the new prompt
        end = time.monotonic() + slow
        if waiting is not None:
            answer = ask(9500 + n, {"sessionId": CURRENT[0], "options": PERMISSION, "toolCall": waiting})
            log({"worker_permission": ((answer or {}).get("result") or {}).get("outcome")})
        while time.monotonic() < end:
            sent = read(0.05)
            if sent is None:
                sys.exit(0)
            if sent is False:
                continue
            if sent.get("method") == "session/cancel":
                log({"cancel": True})
                reply(ident, {"stopReason": "cancelled"})
                return
            if sent.get("method") == "session/prompt":
                log({"steered": sent["params"]["prompt"][0]["text"], "running": text})
                reply(ident, {"stopReason": "end_turn"})
                log({"prompt": sent["params"]["prompt"][0]["text"], "mode": session["mode"],
                     "model": session["model"], "thinking": session["thinking"]}, "FAKE_ACP_PROMPTS")
                ident, text, end = sent["id"], sent["params"]["prompt"][0]["text"], 0
    last = text.splitlines()[-1] if text.splitlines() else ""
    update({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": picked + "ECHO: " + last}})
    update({"sessionUpdate": "usage_update", "used": int(os.environ.get("FAKE_AGY_USED") or 2345), "size": 1048576})
    reply(ident, {"stopReason": "end_turn"})


def capabilities():
    """The session capabilities it offers: those of agy, and the added folders when FAKE_AGY_DIRECTORIES is 1."""
    offered = {"resume": {}, "list": {}, "close": {}}
    if os.environ.get("FAKE_AGY_DIRECTORIES") == "1":
        offered["additionalDirectories"] = {}
    return offered


def serve():
    write_environment()
    threading.Thread(target=_inbox, daemon=True).start()
    session = {"mode": "default", "model": MODELS[0][0], "thinking": "high"}
    while True:
        message = read()
        if message is None:
            break
        if message is False:
            continue
        method, ident, params = message.get("method"), message.get("id"), message.get("params") or {}
        if method is None:
            continue
        if method == "initialize":
            log({"client": params.get("clientInfo")})
            reply(ident, {"protocolVersion": 1,
                          "agentInfo": {"name": "Antigravity ACP Server", "version": "1.5.20"},
                          "agentCapabilities": {"loadSession": True, "sessionCapabilities": capabilities()},
                          "authMethods": [{"id": m, "name": m} for m in METHODS]})
        elif method == "authenticate":
            if params.get("methodId") not in METHODS:
                error(ident, -32602, "Invalid params")
                continue
            log({"authenticated": params["methodId"]})
            SIGNED[0] = True
            reply(ident, {})
        elif method == "session/new":
            if os.environ.get("FAKE_AGY_SIGNED_OUT") == "1" and not SIGNED[0]:
                error(ident, -32000, "Authentication required")
                continue
            log({"cwd": params.get("cwd")}, "FAKE_ACP_CWD_LOG")
            if "additionalDirectories" in params:
                log({"directories": {"how": "new", "folders": params["additionalDirectories"]}})
            ids = known()
            CURRENT[0] = "fake-agy-%d" % (len(ids) + 1)
            remember(ids + [CURRENT[0]])
            session.update(mode="default", model=MODELS[0][0], thinking="high")
            reply(ident, session_answer(session, sessionId=CURRENT[0]))
        elif method in ("session/load", "session/resume"):
            if params.get("sessionId") not in known():
                error(ident, -32002, "Session not found")
                continue
            CURRENT[0] = params["sessionId"]
            if "additionalDirectories" in params:
                log({"directories": {"how": method.split("/")[1], "folders": params["additionalDirectories"]}})
            # a pick-up comes back at agy's defaults (recorded): the settings are made again
            session.update(mode="default", model=MODELS[0][0], thinking="high")
            log({"picked_up": {"how": method.split("/")[1], "sessionId": CURRENT[0], "cwd": params.get("cwd")}})
            reply(ident, session_answer(session))
        elif method == "session/list":
            reply(ident, {"sessions": [{"sessionId": i, "cwd": os.getcwd()} for i in known()]})
        elif method == "session/close":
            if params.get("sessionId") not in known():
                error(ident, -32002, "Session not found")
                continue
            log({"closed": params.get("sessionId")})
            remember([i for i in known() if i != params.get("sessionId")])
            reply(ident, {})
        elif method == "session/set_mode":
            settled("mode", params.get("modeId"), "set_mode")
            if params.get("modeId") not in [v for v, _ in modes()]:
                error(ident, -32602, "Invalid params")
                continue
            session["mode"] = params["modeId"]
            # the answer first, then the updates, as agy does
            reply(ident, {})
            update({"sessionUpdate": "current_mode_update", "currentModeId": session["mode"]})
            update({"sessionUpdate": "config_option_update", "configOptions": options(session)})
        elif method == "session/set_config_option":
            what, value = params.get("configId"), params.get("value")
            settled(what, value, "option")
            if what == "model" and value in [v for v, _ in MODELS]:
                session["model"] = value
            elif what == "thought_level" and value in [v for v, _ in LEVELS]:
                session["thinking"] = value
            elif what == "mode" and value in [v for v, _ in modes()]:
                session["mode"] = value
            else:
                error(ident, -32602, "Invalid params")
                continue
            reply(ident, {"configOptions": options(session)})
            if what == "mode":
                update({"sessionUpdate": "current_mode_update", "currentModeId": session["mode"]})
            update({"sessionUpdate": "config_option_update", "configOptions": options(session)})
        elif method == "session/prompt":
            if params.get("sessionId") not in known():
                error(ident, -32002, "Session not found")
                continue
            prompt(ident, params["prompt"][0]["text"], session)
        elif method == "session/cancel":
            log({"cancel": True})
        elif ident is not None:
            error(ident, -32601, "Method not found")


def main(argv):
    if argv[:1] == ["--version"]:
        write_environment()
        if os.environ.get("FAKE_AGY_HANG") == "1":
            time.sleep(60)
        said = os.environ.get("FAKE_AGY_VERSION", "1.5.20")
        if said != "none":
            print(said)
        return 0
    if argv[:2] == ["acp", "--help"]:
        print("Usage: agy acp [flags]\n\nStart an Agent Client Protocol server on standard input and output.")
        return 0
    if argv[:2] == ["acp", "--login"]:
        print("Open the page, then paste the code here: (stand-in, no sign-in is made)")
        return 0
    if argv[:1] == ["acp"]:
        serve()
        return 0
    print("agy stand-in: unknown words", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
