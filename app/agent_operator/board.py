"""The operator's connection out to the board's agent door.

One POST to the board that says what happened plainly when nothing answers,
and the waits between tries: sooner at first, then every 15 seconds. No proxy
is ever used, since a proxy named in this account's settings would be handed
whatever a call carries.

On the Mac the operator polls the board's own port on 127.0.0.1, which a program
of another account can take while the board is down, so there it sends no key.
It shares one with the board, operator.key in its folder, for this account
alone, which it makes at its first start and the board reads. Each poll proves
it holds it (poll_proof, over the challenge the board's last answer handed it
and the poll's body), and each answer to its calls, and to the calls it makes
for the agents it started, must carry the board's seal made with it
(answer_seal, over a nonce new for each call, the call and the answer). An
answer whose seal does not check is not acted on. The board makes the same
HMACs (app/operator_link.py).

On a paired server the operator does the same at the agent door (door_post),
since a server whose Tailscale is down or logged out sends its calls for the
Mac's tailnet address out by its own route, to whoever holds that address
there. It sends no key: the key it shares with the board is operator.key in
~/.facilitator, which pairing writes there, never the server's own key
(server.key, the pairing's). Each call names
the server (SERVER_HEADER) and carries a nonce new for it; its poll and its
join prove it holds the key over a challenge the board handed it, the call
and its body (door_proof), and each answer must carry the board's seal made
with the key, the same answer_seal.

Runs on python3 3.7 and newer, standard library only."""

import hashlib
import hmac
import http.client
import json
import re
import secrets
import urllib.error
import urllib.request

HOLD = 10                      # seconds the board holds a poll
SLACK = 15                     # seconds more a poll may take on the wire
BACKOFF = (1, 2, 5, 10, 15)    # seconds before each new try; the last one repeats
KEY_FILE = "operator.key"      # the key the operator and the board share: in its folder on the Mac,
                               # in ~/.facilitator on a server
NONCE_HEADER = "X-Facilitator-Nonce"
PROOF_HEADER = "X-Facilitator-Operator"
SEAL_HEADER = "X-Facilitator-Seal"
SERVER_HEADER = "X-Facilitator-Server"   # on a paired server's operator's calls: the server's id
# the board proves it holds its agent key before the operator sends it (see board_proof)
BOARD_NONCE_HEADER = "X-Facilitator-Board-Nonce"
BOARD_PROOF_HEADER = "X-Facilitator-Board-Proof"
KEY_SHAPE = re.compile(r"[0-9a-f]{64}")
CHALLENGE_SHAPE = re.compile(r"[0-9]{1,15}\.[0-9a-f]{32}\.[0-9a-f]{32}")


class Unreachable(Exception):
    """The board's door did not answer: the tailnet, the Mac or the board is
    away. Its words never hold an address."""


# no proxy, ever: a proxy named in this account's settings would be handed
# whatever a call carries
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def exchange(url, headers, data, timeout):
    """(status, raw answer, the answer's headers) for one POST. Unreachable when
    nothing answers, or its answer is cut off on its way."""
    request = urllib.request.Request(url, data=data, method="POST", headers=headers)
    try:
        try:
            with OPENER.open(request, timeout=timeout) as response:
                return response.status, response.read(), response.headers
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, refused.read(), refused.headers
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException) as problem:
        reason = getattr(problem, "reason", problem)
        raise Unreachable(getattr(reason, "strerror", None) or type(reason).__name__)


def _json(raw):
    try:
        return json.loads(raw)
    except ValueError:
        return None


# ---- on the Mac: the key the operator and the board share ------------------------------

def read_secret(path):
    """The shared key in this file, or "" when there is none to read."""
    try:
        with open(str(path)) as held:
            key = held.read().strip()
    except OSError:
        return ""
    return key if KEY_SHAPE.fullmatch(key) else ""


def new_nonce():
    return secrets.token_hex(16)


def _mac(secret, *parts):
    return hmac.new(secret.encode(), "\n".join(parts).encode("utf-8"), hashlib.sha256).hexdigest()


def poll_proof(secret, challenge, nonce, body):
    return _mac(secret, "facilitator-operator-poll", challenge, nonce, hashlib.sha256(body or b"").hexdigest())


def board_proof(key, port, nonce):
    """The board's proof that it holds the agent key, as operator_link.board_proof
    makes it: the key's HMAC over the board's own port and the caller's nonce."""
    return _mac(key, "facilitator-board-proof", str(int(port)), nonce)


def answer_seal_digest(secret, nonce, method, target, status, digest_hex):
    """The seal on an answer whose body has this SHA-256 (as lowercase hex): the seal covers the
    body only through its digest, so an answer too large to hold whole can be checked as it is
    read (cards.Board.download)."""
    return _mac(secret, "facilitator-board-answer", nonce, method, target, str(int(status)), digest_hex)


def answer_seal(secret, nonce, method, target, status, body):
    return answer_seal_digest(secret, nonce, method, target, status, hashlib.sha256(body or b"").hexdigest())


def sealed_digest(secret, nonce, method, target, status, digest_hex, seal):
    """Whether the seal on an answer is the board's for this call, the body given by its SHA-256
    (lowercase hex): target is the path and query as sent. A seal of any other shape is not,
    whatever it holds."""
    if not secret or not isinstance(seal, str) or not KEY_SHAPE.fullmatch(seal.strip()):
        return False
    return hmac.compare_digest(answer_seal_digest(secret, nonce, method, target, status, digest_hex), seal.strip())


def sealed(secret, nonce, method, target, status, body, seal):
    """sealed_digest, the body given whole."""
    return sealed_digest(secret, nonce, method, target, status, hashlib.sha256(body or b"").hexdigest(), seal)


def sealed_post(base, target, secret, challenge, body, timeout):
    """One poll of the board's own port by this Mac's operator: no key is sent,
    and the poll proves it holds the shared one over challenge (None for the
    first poll, which the board refuses with a challenge). (status, answer,
    sealed): answer is None unless sealed, which says the board's seal on it
    checked. Unreachable when nothing answers."""
    data = json.dumps(body).encode()
    nonce = new_nonce()
    headers = {"Content-Type": "application/json", NONCE_HEADER: nonce}
    if challenge:
        headers[PROOF_HEADER] = challenge + " " + poll_proof(secret, challenge, nonce, data)
    status, raw, head = exchange(base.rstrip("/") + target, headers, data, timeout)
    if not sealed(secret, nonce, "POST", target, status, raw, head.get(SEAL_HEADER) if head is not None else None):
        return status, None, False
    return status, _json(raw), True


# ---- on a paired server: the key the operator and the board share ------------------------

def door_proof(secret, challenge, nonce, method, target, body):
    return _mac(secret, "facilitator-server-operator", challenge, nonce, method, target,
                hashlib.sha256(body or b"").hexdigest())


def door_post(base, target, server, secret, challenge, body, timeout):
    """One call of a paired server's operator at the agent door: no key is sent;
    the call names its server, and given a challenge (None for one that has none
    yet, which the board refuses with a challenge) it proves it holds the shared
    one over it. (status, answer, sealed) as sealed_post: answer is None unless
    the board's seal on it checked. Unreachable when nothing answers."""
    data = json.dumps(body).encode()
    nonce = new_nonce()
    headers = {"Content-Type": "application/json", NONCE_HEADER: nonce, SERVER_HEADER: server}
    if challenge:
        headers[PROOF_HEADER] = challenge + " " + door_proof(secret, challenge, nonce, "POST", target, data)
    status, raw, head = exchange(base.rstrip("/") + target, headers, data, timeout)
    if not sealed(secret, nonce, "POST", target, status, raw, head.get(SEAL_HEADER) if head is not None else None):
        return status, None, False
    return status, _json(raw), True


def proven_post(base, target, server, secret, body, timeout):
    """door_post for a call that has no challenge of its own (a join): it is
    asked for first, by the call with no proof, which the board turns away with
    a challenge in a sealed answer, and the call is then made again, proven over
    it. (status, answer, sealed) of the last of the two."""
    status, said, ok = door_post(base, target, server, secret, None, body, timeout)
    given = said.get("challenge") if ok and status == 401 and isinstance(said, dict) else None
    if not (isinstance(given, str) and CHALLENGE_SHAPE.fullmatch(given)):
        return status, said, ok
    return door_post(base, target, server, secret, given, body, timeout)
