#!/usr/bin/env python3
"""A scripted stand-in for Google's Antigravity CLI (agy) for the operator's tests: no model, no
network, no Google account, standard library only. Written only from Google's pages (the ACP page
and the CLI reference of antigravity.google/docs, and the changelog, read Nov 29); everything those
pages do not document is a GUESS, marked so below, to be replaced by a recording of the real agy.

Documented (the ACP page, the CLI reference, the changelog):

  agy acp                  an ACP server over standard input and output, one JSON message per line,
                           protocol version 1, naming itself "Antigravity ACP Server"
  agy acp --login          signs in with Google in the terminal by pasting a code, then exits
  agy acp --help           the flags of acp
  initialize               the five ways to sign in, by id: oauth-personal, oauth-business,
                           gemini-api-key, agent-platform, terminal-login; loading, resuming, listing
                           and closing sessions
  authenticate             answers for a method it offers
  session/new              error -32000 "Authentication required" when there are no cached credentials
                           (FAKE_AGY_SIGNED_OUT); two session options, Model and Thinking level
                           (Low, Medium, High, Extra, Max); the modes default, accept-edits, plan and
                           auto (the CLI reference: auto is hidden when it is not available, which
                           FAKE_AGY_NO_AUTO stands in for)
  session/request_permission  the permission request, with Allow and Deny options
  session/load, session/resume, session/list, session/close
  an unknown session id   JSON-RPC error -32002 (changelog 1.5.15)

GUESSES (nothing Google publishes says these; the recording replaces each):

  what `agy --version` prints, and that it exits 0 ("agy 1.5.20" here)
  the ids of the mode ("default", "accept-edits", "plan", "auto") taken from the CLI reference's
    --mode words, and how a mode is set (session/set_mode, answered {}, after a current_mode_update)
  the ids of the two options ("model", "thinking_level"), their categories ("model",
    "thought_level"), the model ids and names, and how a pick is answered
  the ids of the permission options ("allow", "deny") and their kinds
  what an agent message, a usage report and a tool call look like inside session/update, which are
    written as the ACP specification writes them for any agent
  the lines `agy acp --help` and `agy acp --login` print
  that session/prompt ends with stopReason end_turn and the text "ECHO: " and the prompt's last line

What it does is chosen with environment variables:

  FAKE_AGY_VERSION         what --version says it is, 1.5.20 when left out; "none" prints nothing
                           (and still exits 0)
  FAKE_AGY_HANG            "1": --version sleeps for 60 seconds, past the operator's limit
  FAKE_AGY_SIGNED_OUT      "1": session/new answers -32000 "Authentication required" until an
                           authenticate request for a method it offers has been answered
  FAKE_AGY_NO_AUTO         "1": the mode auto is not offered, and asking for it is refused
  FAKE_AGY_ASK             "1": a prompt first sends session/request_permission with Allow and Deny
  FAKE_AGY_SESSIONS        a file holding the ids of the sessions it opened (a JSON list), kept across
                           its programs: each session/new adds one; load, resume and close of an id
                           not there answer -32002. Without it the sessions of one program are kept
                           in its memory
  FAKE_ACP_ENV_FILE        write the environment it was started with to this file, as JSON (for
                           `agy --version` too)
  FAKE_ACP_LOG             append what it learned of the client, one JSON object per line:
                           {"permission": <outcome>}, {"cancel": true}, {"closed": id},
                           {"authenticated": method}, {"picked_up": {"how", "sessionId", "cwd"}}
  FAKE_ACP_CWD_LOG         append {"cwd": folder} for each session/new
  FAKE_ACP_PROMPTS         append each prompt's text to this file, as {"prompt": text, "mode",
                           "model", "thinking"}
  FAKE_ACP_SETTINGS        append each change asked for, in order, as {"set": [what, value], "by":
                           "set_mode" or "option"}
"""

import json
import os
import sys
import time

MODES = [("default", "Default"), ("accept-edits", "Accept edits"), ("plan", "Plan"), ("auto", "Auto")]
LEVELS = ["low", "medium", "high", "extra", "max"]
MODELS = [("gemini-fake-pro", "Gemini Fake Pro"), ("gemini-fake-flash", "Gemini Fake Flash")]
METHODS = ["oauth-personal", "oauth-business", "gemini-api-key", "agent-platform", "terminal-login"]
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
        {"id": "thinking_level", "name": "Thinking level", "category": "thought_level", "type": "select",
         "currentValue": session["thinking"], "options": [{"value": v, "name": v.capitalize()} for v in LEVELS]},
    ]


def session_answer(session, **more):
    return {"modes": {"currentModeId": session["mode"], "availableModes": [{"id": v, "name": n} for v, n in modes()]},
            "configOptions": options(session), **more}


def settled(what, value, by):
    log({"set": [what, value], "by": by}, "FAKE_ACP_SETTINGS")


def read():
    line = sys.stdin.readline()
    return json.loads(line) if line else None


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
    last = text.splitlines()[-1] if text.splitlines() else ""
    update({"sessionUpdate": "agent_message_chunk", "messageId": "m%d" % n,
            "content": {"type": "text", "text": picked + "ECHO: " + last}})
    update({"sessionUpdate": "usage_update", "used": 2345, "size": 1000000})
    reply(ident, {"stopReason": "end_turn"})


def serve():
    write_environment()
    session = {"mode": "default", "model": MODELS[0][0], "thinking": "high"}
    while True:
        message = read()
        if message is None:
            break
        method, ident, params = message.get("method"), message.get("id"), message.get("params") or {}
        if method is None:
            continue
        if method == "initialize":
            reply(ident, {"protocolVersion": 1,
                          "agentInfo": {"name": "Antigravity ACP Server", "title": "Antigravity", "version": "1.5.20"},
                          "agentCapabilities": {"loadSession": True,
                                                 "sessionCapabilities": {"resume": {}, "list": {}, "close": {}}},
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
            # a guess: the ACP specification's way for an agent to say what mode the session is in
            update({"sessionUpdate": "current_mode_update", "currentModeId": session["mode"]})
            reply(ident, {})
        elif method == "session/set_config_option":
            what, value = params.get("configId"), params.get("value")
            settled(what, value, "option")
            if what == "model" and value in [v for v, _ in MODELS]:
                session["model"] = value
            elif what == "thinking_level" and value in LEVELS:
                session["thinking"] = value
            else:
                error(ident, -32602, "Invalid params")
                continue
            reply(ident, {"configOptions": options(session)})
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
            print("agy " + said)       # a guess at the form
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
