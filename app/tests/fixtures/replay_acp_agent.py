"""A stand-in for the Claude agent that plays back Claude Code's own messages recorded in a real session
(recorded-claude-code-tasks.json): `replay_acp_agent.py FILE SESSION SCALE [DROP_FROM]`.

It answers initialize and session/new, then sends each recorded message as the Claude agent's
_claude/sdkMessage notification, each at its recorded time (seconds after the session began) times SCALE,
the later messages from index DROP_FROM on left out when that is given. It then stays up until its input
closes. It answers any other request with an empty result."""
import json
import sys
import threading
import time

FILE, SESSION, SCALE = sys.argv[1], sys.argv[2], float(sys.argv[3])
DROP = int(sys.argv[4]) if len(sys.argv) > 4 else None
ROWS = json.load(open(FILE))["sessions"][SESSION][:DROP]
LOCK = threading.Lock()


def send(message):
    with LOCK:
        sys.stdout.write(json.dumps(message) + "\n")
        sys.stdout.flush()


def play():
    began = time.time()
    for at, message in ROWS:
        wait = began + at * SCALE - time.time()
        if wait > 0:
            time.sleep(wait)
        send({"jsonrpc": "2.0", "method": "_claude/sdkMessage", "params": {"sessionId": "s1", "message": message}})


for line in sys.stdin:
    request = json.loads(line)
    if "id" not in request:
        continue
    if request.get("method") == "initialize":
        send({"jsonrpc": "2.0", "id": request["id"], "result": {"protocolVersion": 1, "agentCapabilities": {}}})
    elif request.get("method") == "session/new":
        send({"jsonrpc": "2.0", "id": request["id"], "result": {"sessionId": "s1"}})
        threading.Thread(target=play, daemon=True).start()
    else:
        send({"jsonrpc": "2.0", "id": request["id"], "result": {}})
