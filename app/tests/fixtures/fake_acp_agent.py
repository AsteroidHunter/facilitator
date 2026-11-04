#!/usr/bin/env python3
"""A scripted ACP agent for the operator's tests: no model, no network, standard
library only. It speaks ACP over standard input and output, one JSON message
per line.

  initialize               protocol version 1
  session/new              a model option (category model) offering haiku and opus
  session/set_config_option  the model changes to the value asked for
  session/prompt           streams "Let me look.", a tool call, then a final message,
                           "ECHO: " plus the prompt's last line, and a usage report

What it does besides is asked for with environment variables, which the test
gives in the program's table entry:

  FAKE_ACP_ENV_FILE        write the environment it was started with to this file, as JSON
  FAKE_ACP_LOG             append what it learned of the client, one JSON object per line:
                           {"permission": <outcome>} and {"unknown_method": <error>}
  FAKE_ACP_PERMISSION      ask permission once before the final message: "both" offers an
                           allow and a reject option, "allow-only" offers no reject option
  FAKE_ACP_UNKNOWN_METHOD  send the client a request for a method it does not offer
  FAKE_ACP_CHILD           start a long sleep in the same process group, and put its pid in
                           the log as {"child": pid}
"""

import json
import os
import subprocess
import sys

MODELS = [{"value": "haiku", "name": "Haiku"}, {"value": "opus", "name": "Opus"}]
SESSION = "fake-session-1"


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


def update(body):
    send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": SESSION, "update": body}})


def model_option(current):
    return {"id": "model", "name": "Model", "category": "model", "type": "select",
            "currentValue": current, "options": MODELS}


def ask_client(ident, method, params):
    """Send a request to the client and read until its answer comes."""
    send({"jsonrpc": "2.0", "id": ident, "method": method, "params": params})
    for line in sys.stdin:
        message = json.loads(line)
        if message.get("id") == ident and "method" not in message:
            return message
    sys.exit(0)


def main():
    env_file = os.environ.get("FAKE_ACP_ENV_FILE")
    if env_file:
        with open(env_file, "w") as f:
            json.dump(dict(os.environ), f)
    if os.environ.get("FAKE_ACP_CHILD"):
        child = subprocess.Popen(["sleep", "300"], stdin=subprocess.DEVNULL)
        log({"child": child.pid})
    current = "opus"
    for line in sys.stdin:
        message = json.loads(line)
        method, ident, params = message.get("method"), message.get("id"), message.get("params") or {}
        if method == "initialize":
            reply(ident, {"protocolVersion": 1, "agentCapabilities": {"loadSession": False},
                          "agentInfo": {"name": "fake-acp-agent", "version": "0"}})
        elif method == "session/new":
            reply(ident, {"sessionId": SESSION, "configOptions": [model_option(current)]})
        elif method == "session/set_config_option":
            current = params.get("value", current)
            reply(ident, {"configOptions": [model_option(current)]})
        elif method == "session/prompt":
            text = params["prompt"][0]["text"]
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
            last = text.splitlines()[-1] if text.splitlines() else ""
            update({"sessionUpdate": "agent_message_chunk", "messageId": "m2",
                    "content": {"type": "text", "text": "ECHO: "}})
            update({"sessionUpdate": "agent_message_chunk", "messageId": "m2",
                    "content": {"type": "text", "text": last}})
            update({"sessionUpdate": "usage_update", "used": 1234, "size": 200000})
            reply(ident, {"stopReason": "end_turn"})
        elif ident is not None:
            send({"jsonrpc": "2.0", "id": ident, "error": {"code": -32601, "message": "Method not found"}})


if __name__ == "__main__":
    main()
