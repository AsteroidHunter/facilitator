"""The operator's connection out to the board's agent door.

One POST to the board, with this server's key, that says what happened plainly
when nothing answers, and the waits between tries: sooner at first, then every
15 seconds. No proxy is ever used, since a proxy named in this account's
settings would be handed the server's key with every poll. Runs on python3 3.7
and newer, standard library only."""

import json
import urllib.error
import urllib.request

HOLD = 10                      # seconds the board holds a poll
SLACK = 15                     # seconds more a poll may take on the wire
BACKOFF = (1, 2, 5, 10, 15)    # seconds before each new try; the last one repeats


class Unreachable(Exception):
    """The board's door did not answer: the tailnet, the Mac or the board is
    away. Its words never hold an address."""


# no proxy, ever: a proxy named in this account's settings would be handed
# the server's key with every poll
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def post(url, key, body, timeout):
    """(status, answer) from the board. Unreachable when nothing answers."""
    request = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                     headers={"Authorization": "Bearer " + key,
                                              "Content-Type": "application/json"})
    try:
        with OPENER.open(request, timeout=timeout) as response:
            raw, status = response.read(), response.status
    except urllib.error.HTTPError as refused:
        with refused:
            raw, status = refused.read(), refused.code
    except (urllib.error.URLError, OSError, ValueError) as problem:
        reason = getattr(problem, "reason", problem)
        raise Unreachable(getattr(reason, "strerror", None) or type(reason).__name__)
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, None
