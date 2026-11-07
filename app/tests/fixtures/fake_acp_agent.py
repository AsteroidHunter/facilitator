#!/usr/bin/env python3
"""A scripted ACP agent for the operator's tests: no model, no network, standard
library only. It speaks ACP over standard input and output, one JSON message
per line.

  initialize               protocol version 1
  session/new              a model option (category model) offering haiku and opus, a
                           mode option (category mode) offering default, acceptEdits, plan
                           and auto, and an effort option (category thought_level) offering
                           default, low, medium and high, and on opus xhigh and max too;
                           the session starts on opus, in mode default, at effort default
  session/set_config_option  the model or the effort changes to the value asked for; a
                           model switch rebuilds the efforts, and keeps the effort when
                           the new model offers it, else goes back to default
  session/set_mode         the mode changes to the one asked for, which the answer's
                           config_option_update shows (the Claude agent's way)
  session/prompt           streams "Let me look.", a tool call, then a final message,
                           "ECHO: " plus the prompt's last line, and a usage report

What it does besides is asked for with environment variables, which the test
gives in the program's table entry:

  FAKE_ACP_ENV_FILE        write the environment it was started with to this file, as JSON
  FAKE_ACP_LOG             append what it learned of the client, one JSON object per line:
                           {"permission": <outcome>}, {"unknown_method": <error>},
                           {"picked_up": {"how": "resume" or "load", "sessionId": ..., "cwd": ...,
                           "meta": ...}} for a conversation the client asked it to pick up again

  FAKE_ACP_PERMISSION      ask permission once before the final message: "both" offers an
                           allow and a reject option, "allow-only" offers no reject option
  FAKE_ACP_UNKNOWN_METHOD  send the client a request for a method it does not offer
  FAKE_ACP_CHILD           start a long sleep in the same process group, and put its pid in
                           the log as {"child": pid}
  FAKE_ACP_PROMPTS         append each prompt's text to this file, as {"prompt": text, "model": the
                           model it was set to when the prompt came, "mode": its mode, "effort": its
                           effort}
  FAKE_ACP_SETTINGS        append each change asked for to this file, in order, as {"set": [what,
                           value]}, what being model, mode or effort
  FAKE_ACP_MODES           how it takes modes: "no-auto" offers no auto mode (session/set_mode
                           with auto is an error); "accept-edits" offers auto but puts the session
                           in acceptEdits when asked for it, says so with current_mode_update,
                           and writes the Claude agent's "**Auto mode unavailable:** ..." line
                           as the first words of the next prompt's turn; "refuse" refuses every
                           mode; "none" offers no modes at all (session/set_mode is not found)
  FAKE_ACP_MODELS          "named": the models are named as the Claude agent names them: default
                           ("Default (recommended)", described as Opus 5.5), haiku ("Haiku 5.5"),
                           opus ("Opus 5.5") and claude-opus-5-5[1m] ("Opus 5.5 (1M context)"),
                           and the session starts on default; "no-opus": haiku and sonnet only
                           ("Haiku 5.5", "Sonnet 5.5"), starting on sonnet
  FAKE_ACP_STOP            a prompt that holds the words "stop early" ends its turn with this stop
                           reason, after its messages

  FAKE_ACP_REPLY           the final message of every turn, in place of "ECHO: " and the prompt's
                           last line

A prompt that holds the words "say nothing" ends its turn at once, with no message.
  FAKE_ACP_POST_REPLY      "1": before its final message, post a reply of its own to the card
                           the prompt names ("Card ID: title" on its first line), with the
                           board at FAKE_ACP_BOARD and its key in the file FAKE_ACP_KEY_FILE,
                           as an agent that answers a card itself
  FAKE_ACP_WAY             how it offers to pick up a conversation again: "resume" offers
                           session/resume (and session/load), "load" offers session/load only,
                           and without it (or "none") it offers neither. Either one answers
                           only the session id it was given at session/new, with a model
                           option that starts on opus as a new program does; session/load
                           sends back a short history first (a user message, an agent message
                           and a usage report of 99999) and then answers
  FAKE_ACP_STALL           a prompt that holds the words "stall here" is read and never
                           answered, as a turn the operator's end cuts off
  FAKE_ACP_HOLD            a prompt that holds the words "start a worker" streams "Dispatched.",
                           posts a reply of its own as above, and does not end its turn, as the
                           Claude agent holds a turn open for a worker. The next prompt ends
                           that turn first (end_turn) and is worked as any other; once its turn
                           is over, "Worker result: done." arrives with no prompt open, as a
                           worker's result does
"""

import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request

MODELS = [{"value": "haiku", "name": "Haiku"}, {"value": "opus", "name": "Opus"}]
NAMED = [{"value": "default", "name": "Default (recommended)", "description": "Opus 5.5"},
         {"value": "haiku", "name": "Haiku 5.5", "description": "Fastest"},
         {"value": "opus", "name": "Opus 5.5", "description": "Most capable"},
         {"value": "claude-opus-5-5[1m]", "name": "Opus 5.5 (1M context)", "description": "Long sessions"}]
NO_OPUS = [{"value": "haiku", "name": "Haiku 5.5"}, {"value": "sonnet", "name": "Sonnet 5.5"}]
MODES = ["default", "acceptEdits", "plan", "auto"]
EFFORTS = ["default", "low", "medium", "high"]
SESSION = "fake-session-1"
AUTO_UNAVAILABLE = ("**Auto mode unavailable:** the selected model does not support Auto mode; "
                    "using Accept edits instead.")


def models():
    return {"named": NAMED, "no-opus": NO_OPUS}.get(os.environ.get("FAKE_ACP_MODELS"), MODELS)


def first_model():
    return {"named": "default", "no-opus": "sonnet"}.get(os.environ.get("FAKE_ACP_MODELS"), "opus")


def efforts(model):
    """The efforts a model offers: opus (and its 1M version) has xhigh and max too."""
    return EFFORTS + (["xhigh", "max"] if "opus" in model else [])


def modes():
    if os.environ.get("FAKE_ACP_MODES") == "none":
        return []
    return [m for m in MODES if not (m == "auto" and os.environ.get("FAKE_ACP_MODES") == "no-auto")]


def send(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def log(entry):
    path = os.environ.get("FAKE_ACP_LOG")
    if path:
        with open(path, "a") as f:
            f.write(json.dumps(entry) + "\n")


def reply(ident, result):
    send({"jsonrpc": "2.0", "id": ident, "result": result})


def way_back():
    way = os.environ.get("FAKE_ACP_WAY")
    caps = {"loadSession": way in ("resume", "load")}
    if way == "resume":
        caps["sessionCapabilities"] = {"resume": {}}
    return caps


def update(body):
    send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": SESSION, "update": body}})


def model_option(current):
    return {"id": "model", "name": "Model", "category": "model", "type": "select",
            "currentValue": current, "options": models()}


def config_options(session):
    """The session's config options: model, mode (when it takes modes) and effort."""
    found = [model_option(session["model"])]
    if modes():
        found.append({"id": "mode", "name": "Mode", "category": "mode", "type": "select",
                      "currentValue": session["mode"], "options": [{"value": m, "name": m} for m in modes()]})
    found.append({"id": "effort", "name": "Effort", "category": "thought_level", "type": "select",
                  "currentValue": session["effort"],
                  "options": [{"value": e, "name": e} for e in efforts(session["model"])]})
    return found


def session_answer(session, **more):
    answer = {"configOptions": config_options(session), **more}
    if modes():
        answer["modes"] = {"currentModeId": session["mode"],
                           "availableModes": [{"id": m, "name": m} for m in modes()]}
    return answer


def settled(what, value):
    path = os.environ.get("FAKE_ACP_SETTINGS")
    if path:
        with open(path, "a") as f:
            f.write(json.dumps({"set": [what, value]}) + "\n")


def ask_client(ident, method, params):
    """Send a request to the client and read until its answer comes."""
    send({"jsonrpc": "2.0", "id": ident, "method": method, "params": params})
    for line in sys.stdin:
        message = json.loads(line)
        if message.get("id") == ident and "method" not in message:
            return message
    sys.exit(0)


def post_own_reply(text, words):
    """Post a reply to the card the prompt names, the way an agent answers a card itself."""
    card = text.splitlines()[0].split(":")[0].split()[1] if text.startswith("Card ") else None
    if not card:
        return
    key = open(os.environ["FAKE_ACP_KEY_FILE"]).read().strip()
    request = urllib.request.Request(
        os.environ["FAKE_ACP_BOARD"] + "/reply?" + urllib.parse.urlencode({"box": card}),
        data=words.encode(), method="POST", headers={"Authorization": "Bearer " + key})
    urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20).read()


def main():
    env_file = os.environ.get("FAKE_ACP_ENV_FILE")
    if env_file:
        with open(env_file, "w") as f:
            json.dump(dict(os.environ), f)
    if os.environ.get("FAKE_ACP_CHILD"):
        child = subprocess.Popen(["sleep", "300"], stdin=subprocess.DEVNULL)
        log({"child": child.pid})
    session = {"model": first_model(), "mode": "default", "effort": "default"}
    warn = False        # the line saying auto mode is unavailable, owed to the next turn
    held = None         # the id of a prompt whose turn is held open
    for line in sys.stdin:
        message = json.loads(line)
        method, ident, params = message.get("method"), message.get("id"), message.get("params") or {}
        if method == "initialize":
            reply(ident, {"protocolVersion": 1, "agentCapabilities": way_back(),
                          "agentInfo": {"name": "fake-acp-agent", "version": "0"}})
        elif method in ("session/resume", "session/load") and os.environ.get("FAKE_ACP_WAY") in (
                ("resume", "load") if method == "session/load" else ("resume",)):
            if params.get("sessionId") != SESSION:
                send({"jsonrpc": "2.0", "id": ident, "error": {"code": -32002, "message": "Session not found"}})
                continue
            log({"picked_up": {"how": method.split("/")[1], "sessionId": params.get("sessionId"),
                               "cwd": params.get("cwd"), "meta": params.get("_meta")}})
            if method == "session/load":
                update({"sessionUpdate": "user_message_chunk", "content": {"type": "text", "text": "HISTORY user words"}})
                update({"sessionUpdate": "agent_message_chunk", "messageId": "old1",
                        "content": {"type": "text", "text": "HISTORY agent words"}})
                update({"sessionUpdate": "usage_update", "used": 99999, "size": 200000})
            reply(ident, session_answer(session))
        elif method == "session/new":
            reply(ident, session_answer(session, sessionId=SESSION))
        elif method == "session/set_config_option":
            what = {"model": "model", "effort": "effort"}.get(params.get("configId"))
            if what is None:
                send({"jsonrpc": "2.0", "id": ident, "error": {"code": -32602, "message": "Unknown option"}})
                continue
            settled(what, params.get("value"))
            session[what] = params.get("value", session[what])
            if what == "model" and session["effort"] not in efforts(session["model"]):
                session["effort"] = "default"
            reply(ident, {"configOptions": config_options(session)})
        elif method == "session/set_mode":
            how = os.environ.get("FAKE_ACP_MODES")
            wanted = params.get("modeId")
            if how == "none":
                send({"jsonrpc": "2.0", "id": ident, "error": {"code": -32601, "message": "Method not found"}})
                continue
            settled("mode", wanted)
            if how == "refuse" or wanted not in modes():
                send({"jsonrpc": "2.0", "id": ident,
                      "error": {"code": -32602, "message": "Mode %s is not available in this session" % wanted}})
                continue
            if how == "accept-edits" and wanted == "auto":
                wanted, warn = "acceptEdits", True
                update({"sessionUpdate": "current_mode_update", "currentModeId": wanted})
            session["mode"] = wanted
            update({"sessionUpdate": "config_option_update", "configOptions": config_options(session)})
            reply(ident, {})
        elif method == "session/prompt":
            text = params["prompt"][0]["text"]
            if os.environ.get("FAKE_ACP_PROMPTS"):
                with open(os.environ["FAKE_ACP_PROMPTS"], "a") as f:
                    f.write(json.dumps({"prompt": text, "model": session["model"], "mode": session["mode"],
                                        "effort": session["effort"]}) + "\n")
            if warn:
                # as the Claude agent writes it: an agent message with no message id
                update({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": AUTO_UNAVAILABLE}})
                warn = False
            if os.environ.get("FAKE_ACP_STALL") and "stall here" in text:
                continue
            if "say nothing" in text.splitlines()[-1]:
                reply(ident, {"stopReason": "end_turn"})
                continue
            if held is not None:
                reply(held, {"stopReason": "end_turn"})
                held = None
                worker_result = True
            else:
                worker_result = False
            if os.environ.get("FAKE_ACP_HOLD") and "start a worker" in text:
                update({"sessionUpdate": "agent_message_chunk", "messageId": "h1",
                        "content": {"type": "text", "text": "Dispatched."}})
                post_own_reply(text, "Dispatched. The worker is running.")
                held = ident
                continue
            update({"sessionUpdate": "agent_message_chunk", "messageId": "m1",
                    "content": {"type": "text", "text": "Let me look."}})
            update({"sessionUpdate": "tool_call", "toolCallId": "t1", "title": "Read a file",
                    "kind": "read", "status": "completed"})
            if os.environ.get("FAKE_ACP_PERMISSION"):
                options = [{"optionId": "allow", "name": "Allow", "kind": "allow_once"}]
                if os.environ["FAKE_ACP_PERMISSION"] == "both":
                    options.append({"optionId": "reject", "name": "Reject", "kind": "reject_once"})
                answer = ask_client(9001, "session/request_permission", {
                    "sessionId": SESSION, "options": options,
                    "toolCall": {"toolCallId": "t2", "title": "Run a command"}})
                log({"permission": (answer.get("result") or {}).get("outcome")})
            if os.environ.get("FAKE_ACP_UNKNOWN_METHOD"):
                answer = ask_client(9002, "terminal/create", {"sessionId": SESSION, "command": "ls"})
                log({"unknown_method": answer.get("error")})
            if os.environ.get("FAKE_ACP_POST_REPLY") == "1":
                post_own_reply(text, "Posted by the agent itself.")
            last = text.splitlines()[-1] if text.splitlines() else ""
            if os.environ.get("FAKE_ACP_REPLY"):
                update({"sessionUpdate": "agent_message_chunk", "messageId": "m2",
                        "content": {"type": "text", "text": os.environ["FAKE_ACP_REPLY"]}})
            else:
                update({"sessionUpdate": "agent_message_chunk", "messageId": "m2",
                        "content": {"type": "text", "text": "ECHO: "}})
                update({"sessionUpdate": "agent_message_chunk", "messageId": "m2",
                        "content": {"type": "text", "text": last}})
            update({"sessionUpdate": "usage_update", "used": 1234, "size": 200000})
            stop = os.environ.get("FAKE_ACP_STOP") if "stop early" in text else None
            reply(ident, {"stopReason": stop or "end_turn"})
            if worker_result:
                update({"sessionUpdate": "agent_message_chunk", "messageId": "w1",
                        "content": {"type": "text", "text": "Worker result: done."}})
                update({"sessionUpdate": "usage_update", "used": 2345, "size": 200000})
        elif ident is not None:
            send({"jsonrpc": "2.0", "id": ident, "error": {"code": -32601, "message": "Method not found"}})


if __name__ == "__main__":
    main()
