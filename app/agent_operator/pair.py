#!/usr/bin/env python3
"""Pair this server with the person's Facilitator board, from the server.

The person runs it here, logged in to this server by hand, with the line
`facilitator remote pair` prints on the Mac:

    curl -fsS --noproxy '*' http://ADDRESS:8870/remote/setup | python3 -c "CHECK" http://ADDRESS:8870 SHA256

where CHECK runs this program only when its SHA-256 is the SHA256 after it,
the one the Mac printed. It asks for the pairing code printed with that line,
proves at the board's agent door that it holds the code, without sending it,
and opens the board's answer, sealed with the code: this server's own key and
the key its operator shares with the board (operator.key). It writes nothing
unless that seal checks (see pair_with). It checks the
files that come with the key against FILES_SHA256, puts the skill, the runbook
and the docs in ~/.facilitator/skill and the operator in
~/.facilitator/operator (keeping the Node and the agent copies an earlier pairing
downloaded there, the operator's record of the agents it started and the
projects' handoff docs (handoffs/), but not the
lanes' keys it held, which pairing again ends; and noting which agents the Mac's
setup chose, in agents/chosen.json), links the skill where Claude Code and Codex look for
skills (never over anything else), stops the link program of an earlier
pairing (scripts/link.py) and removes it, and starts this server's operator
(agent_operator.py), which connects out to the board and keeps trying while
the Mac is away. Everything it writes is for this account alone. The
code is read from the terminal, never from the command line, where other
accounts here could see it, and nothing logs in anywhere. Run it again with
a new code to bring a newer skill here or to pair afresh.

Runs on python3 3.7 and newer, standard library only."""

import base64
import fcntl
import hashlib
import hmac
import http.client
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

TOP_NAME = ".facilitator"
SKILL_LINK = Path(".agents") / "skills" / "facilitator"
OPERATOR_DIR = "app/agent_operator/"   # where the board's checkout keeps the operator's files
OPERATOR_NAME = "operator"             # its folder in ~/.facilitator
AGENT_NAMES = "app/agent_names.py"     # the board's rule for a model's class, which lanes.py reads: put flat beside it
PAIR_LIMIT = 120       # seconds the whole pairing is given at the board's door, however slowly it answers
SAID_LIMIT = 200       # characters of a refusal's text that are printed
CONNECT_WAIT = 15      # seconds the operator is given to reach the board before this says so
# the shape of the keys the board makes: a server key of any other shape is
# refused before anything is written
KEY_SHAPE = re.compile(r"[A-Za-z0-9_-]{20,100}")
# the shape of the key this server's operator shares with the board (operator.key)
OPERATOR_KEY_SHAPE = re.compile(r"[0-9a-f]{64}")

# the pairing, as the board's door takes it (operator_link.py, "pairing: the code
# proven, the answer sealed", makes the same): the code is never sent
PAIR_TARGET = "/remote/pair"
PAIRING_HEADER = "X-Facilitator-Pairing"   # "CHALLENGE PROOF"
NONCE_HEADER = "X-Facilitator-Nonce"
CHALLENGE_SHAPE = re.compile(r"[0-9]{1,15}\.[0-9a-f]{32}\.[0-9a-f]{32}")
NONCE_SHAPE = re.compile(r"[0-9a-f]{32}")
SEAL_SHAPE = re.compile(r"[0-9a-f]{64}")
SHARE_SHAPE = re.compile(r"[0-9a-f]{512}")
# RFC 3526, the 2048-bit MODP group (group 14), generator 2: a safe prime
DH_P = int(
    "FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DD"
    "EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED"
    "EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F"
    "83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B"
    "E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA0510"
    "15728E5A8AACAA68FFFFFFFFFFFFFFFF", 16)
DH_G = 2

# no proxy, ever: a proxy named in this account's settings would be handed
# the pairing's proof and its sealed answer
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
# the SHA-256 of the files the board sends with this server's key, which the
# board writes in here as its door hands this program out. The pairing line
# ran this program only when its own SHA-256 was the one the Mac printed, so
# files that do not match this are refused before anything is written
FILES_SHA256 = ""


def say(line=""):
    print(line, flush=True)


def stop(*lines):
    for line in lines:
        say(line)
    sys.exit(1)


def board_url(text):
    """The board's door as `facilitator remote pair` printed it: http or
    https, a host and a port, nothing after them."""
    text = (text or "").strip().rstrip("/")
    if not re.fullmatch(r"https?://(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+)(:[0-9]{1,5})?", text):
        stop("That is not the board's address. Copy the whole line `facilitator remote pair` printed on the Mac.")
    return text


def read_code():
    """The pairing code, typed or pasted at the terminal, which is where it
    has to come from: standard input is the program itself when it is piped
    in. Opened as getpass opens it, unbuffered, since a terminal cannot be
    opened for buffered reading and writing at once. With no terminal (a
    test, or a pipe of its own) the first line of standard input."""
    try:
        fd = os.open("/dev/tty", os.O_RDWR | os.O_NOCTTY)
    except OSError:
        return sys.stdin.readline().strip()
    try:
        os.write(fd, b"Pairing code from the Mac: ")
        line = b""
        while not line.endswith(b"\n") and len(line) < 256:
            chunk = os.read(fd, 256)
            if not chunk:
                break
            line += chunk
        return line.decode("utf-8", "replace").strip()
    finally:
        os.close(fd)


def private_dir(path):
    """A folder for this account alone, refused when it is a link or a file."""
    if path.is_symlink() or (path.exists() and not path.is_dir()):
        stop(str(path) + " is not a folder; move it aside and run this again.")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.stat().st_uid != os.getuid():
        stop(str(path) + " belongs to another account.")
    os.chmod(str(path), 0o700)


def private_write(path, text, mode=0o600):
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.chmod(str(tmp), mode)
    os.replace(str(tmp), str(path))


def code_key(code):
    """The key the code makes, however it was typed: the SHA-256 of its letters
    and digits in capitals, which is how the board keeps it while it lasts."""
    return hashlib.sha256("".join(c for c in code.upper() if c.isalnum()).encode("utf-8", "replace")).digest()


def _mac(key, *parts):
    return hmac.new(key, "\n".join(parts).encode("utf-8"), hashlib.sha256).hexdigest()


def pairing_proof(key, challenge, nonce, method, target, body):
    """This program's proof that it holds the code, on one call: an HMAC with
    the code's key over the board's challenge, the call's nonce, the call and
    its body. The code itself is never sent."""
    return _mac(key, "facilitator-pairing-proof", challenge, nonce, method, target, hashlib.sha256(body).hexdigest())


def hkdf(ikm, salt, info, length):
    """HKDF-SHA256 (RFC 5869)."""
    prk = hmac.new(salt, ikm, hashlib.sha256).digest()
    out, block, n = b"", b"", 1
    while len(out) < length:
        block = hmac.new(prk, block + info + bytes([n]), hashlib.sha256).digest()
        out, n = out + block, n + 1
    return out[:length]


def pairing_keys(key, secret, challenge, nonce, answer_nonce, server_half, board_half):
    """(the stream's key, the seal's key) of this pairing: HKDF over the code's
    key and the key exchange's secret, salted with the challenge, both nonces
    and both halves of the exchange."""
    salt = "\n".join(("facilitator-pairing", challenge, nonce, answer_nonce, server_half, board_half)).encode()
    made = hkdf(key + secret.to_bytes(256, "big"), salt, b"facilitator-pairing-seal", 64)
    return made[:32], made[32:]


def pairing_stream(key, data):
    """data, XORed with a stream of HMAC-SHA256 blocks over a counter."""
    base = hmac.new(key, b"facilitator-pairing-stream", hashlib.sha256)
    blocks = []
    for n in range((len(data) + 31) // 32):
        block = base.copy()
        block.update(n.to_bytes(8, "big"))
        blocks.append(block.digest())
    pad = b"".join(blocks)[:len(data)]
    return (int.from_bytes(data, "big") ^ int.from_bytes(pad, "big")).to_bytes(len(data), "big")


def pairing_seal(key, method, target, status, sealed):
    return _mac(key, "facilitator-pairing-answer", method, target, str(int(status)),
                hashlib.sha256(sealed).hexdigest())


def opened(key, mine, challenge, nonce, server_half, said):
    """The board's answer, {share, nonce, sealed, seal}, opened: the bytes it
    seals, or None when its seal is not one made with the code's key and this
    pairing's key exchange (pairing_keys). Checked before it is decrypted."""
    if not isinstance(said, dict):
        return None
    board_half, answer_nonce, sealed, seal = (said.get(k) for k in ("share", "nonce", "sealed", "seal"))
    if not (isinstance(board_half, str) and SHARE_SHAPE.fullmatch(board_half)
            and isinstance(answer_nonce, str) and NONCE_SHAPE.fullmatch(answer_nonce)
            and isinstance(sealed, str) and isinstance(seal, str) and SEAL_SHAPE.fullmatch(seal)):
        return None
    theirs = int(board_half, 16)
    if not 2 <= theirs <= DH_P - 2:
        return None
    try:
        box = base64.b64decode(sealed.encode("ascii"), validate=True)
    except (ValueError, UnicodeError):
        return None
    stream_key, seal_key = pairing_keys(key, pow(theirs, mine, DH_P), challenge, nonce, answer_nonce,
                                        server_half, board_half)
    if not hmac.compare_digest(pairing_seal(seal_key, "POST", PAIR_TARGET, 200, box), seal):
        return None
    return pairing_stream(stream_key, box)


def post(board, body, headers):
    """One call to the board's pairing: (status, its answer as JSON, or None)."""
    request = urllib.request.Request(board + PAIR_TARGET, data=body, method="POST",
                                     headers=dict(headers, **{"Content-Type": "application/json"}))
    try:
        try:
            with OPENER.open(request, timeout=60) as response:
                raw, status = response.read(), response.status
        except urllib.error.HTTPError as refused:
            with refused:
                raw, status = refused.read(), refused.code
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        stop("The board did not answer. Check that the Mac is awake, the board is running and",
             "Tailscale is on, here and there, then run the line again.")
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, None


def refused(status, said):
    """A pairing the board did not answer with its seal: a 200 is someone else's."""
    if status == 200:
        not_sealed()
    error = said.get("error") if isinstance(said, dict) else None
    error = printable(error) if isinstance(error, str) else ""
    stop("The board refused: " + (error or "status " + str(status)) + ".")


ESCAPES = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b.?")


def printable(text):
    """Text from an answer nobody has checked, safe to print: its terminal
    escape sequences removed, then only printable characters kept (no control
    characters, no line breaks), and no more than SAID_LIMIT of them."""
    text = ESCAPES.sub("", text)
    return "".join(c for c in text if c.isprintable())[:SAID_LIMIT].strip()


def not_sealed():
    stop("The answer was not sealed with your pairing code, so it did not come from your board,",
         "and nothing was changed here. Check that Tailscale is on here, then run",
         "facilitator remote pair --name NAME on the Mac for a new code and run its line again.")


def trade(board, code):
    """The code for this server's key and the skill's files (pair_with)."""
    home = os.path.expanduser("~")
    asked = {"host": socket.gethostname(), "home": home, "top": os.path.realpath(home)}

    def late(signum, frame):
        stop("The board did not answer. Check that the Mac is awake, the board is running and",
             "Tailscale is on, here and there, then run the line again.")
    # a hard limit on the whole pairing: a read's timeout restarts with every byte
    # that arrives, so an answerer sending one byte a minute would hold it for ever
    before = signal.signal(signal.SIGALRM, late)
    signal.alarm(PAIR_LIMIT)
    try:
        return pair_with(board, code, asked)
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, before)


def pair_with(board, code, asked):
    """The pairing at the board's door, the code never sent: a first call with
    no proof is turned away with a challenge; the second proves the code over
    it (pairing_proof) and carries this server's half of a key exchange
    (Diffie-Hellman in RFC 3526's 2048-bit group); the answer is taken only when
    its seal, made with the code and the exchange, checks (opened). The
    exchange keeps the keys in the answer from anyone who only listened, even
    one who later guesses the code. Anything else stops, with nothing written."""
    key = code_key(code)
    mine = 2 + secrets.randbelow((DH_P - 1) // 2 - 2)
    server_half = "%0512x" % pow(DH_G, mine, DH_P)
    status, said = post(board, b"", {})
    challenge = said.get("challenge") if status == 401 and isinstance(said, dict) else None
    if not (isinstance(challenge, str) and CHALLENGE_SHAPE.fullmatch(challenge)):
        refused(status, said)
    nonce = secrets.token_hex(16)
    data = json.dumps(dict(asked, share=server_half)).encode()
    proof = pairing_proof(key, challenge, nonce, "POST", PAIR_TARGET, data)
    status, said = post(board, data, {NONCE_HEADER: nonce, PAIRING_HEADER: challenge + " " + proof})
    if status != 200:
        refused(status, said)
    plain = opened(key, mine, challenge, nonce, server_half, said)
    if plain is None:
        not_sealed()
    try:
        said = json.loads(plain.decode("utf-8"))
    except ValueError:
        said = None
    if (not isinstance(said, dict) or not isinstance(said.get("key"), str) or not isinstance(said.get("server"), str)
            or not isinstance(said.get("name"), str) or not isinstance(said.get("files"), dict)
            or not KEY_SHAPE.fullmatch(said["key"]) or not isinstance(said.get("operator_key"), str)
            or not OPERATOR_KEY_SHAPE.fullmatch(said["operator_key"]) or not chosen_shape(said.get("agents"))):
        stop("The board's answer could not be read; nothing was changed here.")
    if hashlib.sha256(json.dumps(said["files"], sort_keys=True).encode()).hexdigest() != FILES_SHA256:
        stop("The files that came back did not match the ones on your Mac, so nothing was changed here.")
    return said


def chosen_shape(agents):
    """The agents the Mac's setup chose, {"claude": bool, "codex": bool}, or None when
    it never asked: the only two shapes this takes."""
    return agents is None or (isinstance(agents, dict) and set(agents) == {"claude", "codex"}
                              and all(isinstance(v, bool) for v in agents.values()))


def keep_installed(held, fresh):
    """What an earlier pairing downloaded and the new operator folder can use as it
    is: the Node folder, and each agent's installed copy of the pin the new lockfile
    names (a folder named for the first 16 hex digits of its lockfile's SHA-256),
    moved into the new folder, so pairing again does not download them again. A copy
    of a pin the new lockfile has replaced is not kept. Each is read by its own stamp
    before it is used, so a copy that does not match is never started. The
    operator's record of the agents it started (agents.json, which holds no key)
    goes along, so their conversations carry on, and so do the projects' handoff
    docs (handoffs/), which are the person's; the lanes' keys (lanes/) do not,
    since the board takes them only from the pairing that made them."""
    def plain(path):
        return path.is_dir() and not path.is_symlink()
    if plain(held / "node"):
        os.rename(str(held / "node"), str(fresh / "node"))
    if plain(held / "handoffs"):
        os.rename(str(held / "handoffs"), str(fresh / "handoffs"))
    record = held / "agents.json"
    if record.is_file() and not record.is_symlink():
        os.rename(str(record), str(fresh / "agents.json"))
    kinds = held / "agents"
    if not plain(kinds):
        return
    for kind in sorted(kinds.iterdir()):
        if not plain(kind):
            continue
        try:
            current = hashlib.sha256((fresh / "agents" / kind.name / "package-lock.json").read_bytes()).hexdigest()[:16]
        except OSError:
            continue    # the new files name no pin for it
        pin = kind / current
        if plain(pin):
            (fresh / "agents" / kind.name).mkdir(mode=0o700, parents=True, exist_ok=True)
            os.rename(str(pin), str(fresh / "agents" / kind.name / current))


def safe_rel(rel):
    """A file of the skill's, by a path that stays inside the skill folder."""
    parts = Path(rel).parts
    return (isinstance(rel, str) and parts and not Path(rel).is_absolute()
            and all(p not in ("", ".", "..") for p in parts))


def put_skill(top, said, board):
    """The skill in ~/.facilitator/skill and the operator in
    ~/.facilitator/operator, each swapped in whole. The files the board sent
    under app/agent_operator/ are the operator's, put flat in its folder."""
    skill, new, old = top / "skill", top / "skill.new", top / "skill.old"
    operator, op_new, op_old = top / OPERATOR_NAME, top / "operator.new", top / "operator.old"
    for tmp in (new, op_new):
        shutil.rmtree(str(tmp), ignore_errors=True)
    for rel, entry in sorted(said["files"].items()):
        if not safe_rel(rel) or not isinstance(entry, list) or len(entry) != 2 or not isinstance(entry[0], str):
            for tmp in (new, op_new):
                shutil.rmtree(str(tmp), ignore_errors=True)
            stop("The board sent a file this setup does not take; nothing was changed here.")
        if rel.startswith(OPERATOR_DIR):
            path = op_new / rel[len(OPERATOR_DIR):]
        elif rel == AGENT_NAMES:
            path = op_new / "agent_names.py"
        else:
            path = new / rel
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        private_write(path, entry[0], 0o700 if rel.endswith((".py", "/scripts/onboard")) else 0o600)
    remote = {"server": said["server"], "name": said["name"], "board": board, "home": str(top)}
    for tmp in (new, op_new):
        tmp.mkdir(mode=0o700, parents=True, exist_ok=True)
        private_write(tmp / "remote.json", json.dumps(remote, indent=1) + "\n")
    if said.get("agents") is not None:
        (op_new / "agents").mkdir(mode=0o700, parents=True, exist_ok=True)
        private_write(op_new / "agents" / "chosen.json", json.dumps(said["agents"], sort_keys=True) + "\n")
    if operator.is_dir() and not operator.is_symlink():
        keep_installed(operator, op_new)
    for held, fresh, aside in ((skill, new, old), (operator, op_new, op_old)):
        shutil.rmtree(str(aside), ignore_errors=True)
        if held.exists() or held.is_symlink():
            os.rename(str(held), str(aside))
        os.rename(str(fresh), str(held))
        shutil.rmtree(str(aside), ignore_errors=True)
    return skill


def retire_old_link(top):
    """The link program an earlier pairing left (scripts/link.py in the skill,
    with its link.* files in ~/.facilitator): stopped, by its own stop when
    the program is still there and by its lock otherwise, before the skill is
    swapped. Its files are removed by drop_old_link once the skill is."""
    script = top / "skill" / SKILL_LINK / "scripts" / "link.py"
    if script.is_file():
        try:
            subprocess.run([sys.executable, "-B", str(script), "stop"], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=30)
        except (OSError, subprocess.SubprocessError):
            pass
    try:
        fd = os.open(str(top / "link.lock"), os.O_RDWR)
    except OSError:
        return
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            try:
                pid = int(os.pread(fd, 32, 0).decode().strip() or 0)
            except (OSError, ValueError):
                pid = 0
            if pid > 1:
                try:
                    os.kill(pid, signal.SIGTERM)
                except OSError:
                    pass
                ends = time.monotonic() + 5
                while time.monotonic() < ends:
                    try:
                        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        break
                    except OSError:
                        time.sleep(0.1)
    finally:
        os.close(fd)


def drop_old_link(top):
    """What the link program left in ~/.facilitator, removed."""
    for name in ("link.lock", "link.state", "link.log", "link.log.1", "link.state.tmp"):
        try:
            (top / name).unlink()
        except OSError:
            pass


def link_skill(home, skill):
    """The skill where Claude Code and Codex look for skills, unless
    something else already holds that name. Answers {link: made, kept or
    taken}."""
    target = skill / SKILL_LINK
    out = {}
    for parent in (home / ".agents" / "skills", home / ".claude" / "skills"):
        link = parent / "facilitator"
        if link.is_symlink() and os.readlink(str(link)) == str(target):
            out[str(link)] = "kept"
        elif link.is_symlink() or link.exists():
            out[str(link)] = "taken"
        else:
            parent.mkdir(parents=True, exist_ok=True)
            os.symlink(str(target), str(link))
            out[str(link)] = "made"
    return out


def start_operator(top):
    """The operator from the folder just put here: an older one stopped first,
    then this one started and given a moment to reach the board."""
    script = top / OPERATOR_NAME / "agent_operator.py"
    subprocess.run([sys.executable, "-B", str(script), "stop"], stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, timeout=30)
    subprocess.run([sys.executable, "-B", str(script), "start", "--quiet"], timeout=30)
    ends = time.monotonic() + CONNECT_WAIT
    while time.monotonic() < ends:
        try:
            st = json.loads((top / "operator.state").read_text())
        except (OSError, ValueError):
            st = {}
        if st.get("connected"):
            return True, script
        time.sleep(0.3)
    return False, script


def main(argv):
    if len(argv) != 2:
        stop("usage: curl -fsS --noproxy '*' BOARD/remote/setup | python3 -c \"CHECK\" BOARD SHA256",
             "Run the line `facilitator remote pair` prints on the Mac.")
    board = board_url(argv[1])
    code = read_code()
    if not code:
        stop("No code was given; nothing was changed here.")
    said = trade(board, code)
    home = Path(os.path.expanduser("~"))
    top = home / TOP_NAME
    os.umask(0o077)
    private_dir(top)
    retire_old_link(top)
    # the new keys first: an operator of an earlier pairing that is still polling reads them at its
    # next poll, rather than being refused for its old one and clearing out what is put here next.
    # server.key is the pairing's own, which such an operator sends with its poll; operator.key, which
    # the operator proves it holds and never sends, is the operator's
    private_write(top / "server.key", said["key"] + "\n")
    private_write(top / "operator.key", said["operator_key"] + "\n")
    skill = put_skill(top, said, board)
    drop_old_link(top)
    # what an earlier version, which reached servers over ssh, left here
    for stale in ("join.key", "board.sock"):
        try:
            (top / stale).unlink()
        except OSError:
            pass
    links = link_skill(home, skill)
    say("✓ Paired with the board as " + said["name"] + ".")
    say("✓ The facilitator skill is in ~/" + TOP_NAME + "/skill.")
    for link, how in sorted(links.items()):
        if how == "taken":
            say("⚠ " + link + " already holds something else and was left as it is.")
            say("  An agent here finds the skill once that name links to " + str(skill / SKILL_LINK) + ".")
    connected, script = start_operator(top)
    if connected:
        say("✓ Connected to your board. It stays connected in the background and reconnects by itself when your Mac is back.")
    else:
        say("⚠ Not connected to your board yet; it keeps trying.")
        say("  To see how it is doing: python3 " + str(script) + " status")
    say("Node 22 and the agent copies you chose on your Mac are downloading in the background.")
    say("To see how far they are: python3 " + str(script) + " status")
    say()
    say("Next: on the board, choose Open a new folder and pick " + said["name"] + " under Machines.")
    say("Then write on a card of that project: its agent starts here by itself.")
    say("The connection stays up after you log out. If this server ends every program at logout,")
    say("start it again with: python3 " + str(script) + " start")


if __name__ == "__main__":
    main(sys.argv)
