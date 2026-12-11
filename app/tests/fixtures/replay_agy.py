"""A stand-in for Google's Antigravity CLI (agy) that plays back agy's own messages recorded in a real session
(recorded-agy-sessions.json, made by tests/live/agy_recorder.py): `replay_agy.py FILE SESSION SCALE`.

It goes through the session's rows in order. At a row the client sent, it waits for the client to send the same:
a request or notification with the same method, or its answer to the request of agy's that the row answers. At a
row agy sent, it sends it after the recorded time since the row before, times SCALE; an answer goes out under the
id the client gave its own request, so a client that numbers its requests its own way is answered right. Anything
else the client sends while it waits (a request the recording does not hold at that point) is answered with an
empty result and named on standard error; a notification or answer it does not wait for is left. Once the rows
are played it answers every request with an empty result, and it stays up until its input closes."""
import json
import sys
import time

FILE, SESSION, SCALE = sys.argv[1], sys.argv[2], float(sys.argv[3])
ROWS = [row for row in json.load(open(FILE))["sessions"][SESSION] if row[1] in ("to_agy", "from_agy")]
IDS = {}            # the id a recorded request of the client's had: the id the client gave it now


def send(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def read():
    line = sys.stdin.readline()
    if not line:
        sys.exit(0)
    return json.loads(line)


def matches(recorded, got):
    if "method" in recorded:
        return got.get("method") == recorded["method"] and ("id" in got) == ("id" in recorded)
    return "method" not in got and got.get("id") == recorded.get("id")


def wait_for(recorded):
    while True:
        got = read()
        if matches(recorded, got):
            if "method" in recorded and "id" in recorded:
                IDS[json.dumps(recorded["id"])] = got["id"]
            return
        if "method" in got and "id" in got:
            sys.stderr.write("replay_agy: %s is not in the recording here\n" % got["method"])
            send({"jsonrpc": "2.0", "id": got["id"], "result": {}})


def played(message):
    """The recorded message as it goes out now: an answer under the client's own id."""
    if "method" not in message and json.dumps(message.get("id")) in IDS:
        return dict(message, id=IDS[json.dumps(message["id"])])
    return message


def main():
    last = 0.0
    for at, way, message in ROWS:
        if way == "to_agy":
            wait_for(message)
        else:
            time.sleep(max(0.0, (at - last) * SCALE))
            send(played(message))
        last = at
    while True:
        got = read()
        if "method" in got and "id" in got:
            send({"jsonrpc": "2.0", "id": got["id"], "result": {}})


if __name__ == "__main__":
    main()
