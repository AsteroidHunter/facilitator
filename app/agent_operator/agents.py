"""The agent programs the operator may start, where each one comes from, and
what each one needs before it starts.

The table below is the whole list. Nothing the board sends can add to it: a
request names an agent, and the operator looks the name up here. The code that
starts an agent takes the table as a parameter (KNOWN is only the default),
so a test can pass its own.

An entry says:

  label        what to call the agent in a message
  node         the oldest Node major version its program runs on; leave it out
               for a program that is started directly
  package      for a program installed with npm: its folder, relative to this
               one, holding the pinned package.json, its package-lock.json and
               an .npmrc saying ignore-scripts=true. program and claude_code
               are then paths inside the folder the package is installed in
  program      the file to start; without a package, absolute or relative to
               this folder
  args         arguments after the program (optional)
  env          variables the program is started with, besides the few every
               program gets (see acp.clean_environment)
  claude_code  Claude Code inside the installed package, whose sign-in is read
               before every start; {platform} is this system and chip, such as
               darwin-arm64
  codex_cli    the Codex command line inside the installed package (a script
               run with the Node found), whose sign-in is read before every
               start
  model        the model an agent is started on when none is asked for, as its
               family and version ("Opus 5.5"): the agent's model whose id is
               model_alias, when its name or description names it, else the
               first whose id or name does (acp.model_named); when the agent
               offers none, it stays on its own default model (optional)
  model_alias  the agent's short id for that model ("opus"), tried first
  effort       the effort it is set to (its thought_level option), when the
               model offers it; otherwise the model's own default (optional)
  mode         the mode every session is put in (MODE when left out)
  manual_mode  the mode a session is put in when the agent will not take mode,
               one that asks before every step that needs an OK (MANUAL_MODE
               when left out); never one that accepts edits or skips the asking
  mode_by      how a mode is set: "set_mode" (session/set_mode, which the Claude
               agent answers with the mode it put the session in; the default),
               or "option", the session's option of category mode
               (session/set_config_option), for an agent that answers
               session/set_mode with nothing, so its mode can be read back only
               from the option
  words        how the agent takes words in answer to its request for the
               person's OK (WORDS when left out): "cancel", its turn is stopped
               (session/cancel, which also answers the request) and the words
               are sent as its next message; "option:<optionId>", the request is
               answered with that option, which ends the agent's turn itself
               (Codex's "No, and tell Codex what to do differently"), and the
               words are sent as its next message; a request that does not offer
               the option is dealt with as "cancel"
  cancel_ends_queued  whether session/cancel also ends the prompts sent after the
               turn it stops (True when left out: the Claude agent queues them
               and ends them with it, so the operator sends them again; Codex
               starts each only once the turn before it has ended, and a cancel
               leaves them be)
  late_work    what the operator does when a step the agent started in a turn
               ends after that turn closed (a background command, a subagent),
               which the agent reports as a tool call update with no prompt
               open: "wake", the agent never starts a turn by itself, so it is
               sent one message naming the card the turn was for and the work
               that ended (lanes.py); left out, nothing, as for the Claude
               agent, which starts a turn of its own for such work
  group_check  True when the agent reports no end of a background shell it
               started (the Claude agent), so the operator counts a process in
               the agent's group that was not there when it was ready as work
               still going, and does not take the agent off while one runs
               (lanes.py, quiet); left out, only the calls the agent reports
               are counted

Starting an agent (launch) goes in this order: the name is looked up, Node is
found, the installed package is found or installed, the sign-in is read, and
the command line is given back.

Which agent a project gets when none is named (choose): the first of CHOICE
that can start here, Claude Code when it is signed in with a Claude plan (alone
or beside Codex), else Codex when it is signed in with ChatGPT; when neither
can, a refusal naming both reasons, or one, when both need the Node that is
missing.

Node is the first of these whose major version is at least the entry's node:
FACILITATOR_NODE, /opt/homebrew/opt/node@22/bin/node,
/usr/local/opt/node@22/bin/node, the newest ~/.nvm/versions/node/v22.*/bin/node,
/opt/homebrew/bin/node, /usr/local/bin/node, then each node on PATH. The fixed
places come before PATH because the Mac app starts the operator with a short
fixed PATH, and Homebrew's node@22 is keg-only, so no PATH holds it unless it
was linked by hand.

The installed package is the first of these folders that holds the program:
FACILITATOR_AGENTS_DIR/<agent> (the app's own copy); the operator folder's
agents/<agent>/<pin>, pin being the first PIN_CHARS hex digits of the pinned
lockfile's SHA-256, when its stamp says it was installed from that lockfile;
the package's own folder in this checkout, where npm ci was run by hand (for
development, and for checkouts set up that way before the operator installed
the package itself). When none does, the operator installs the package into
its folder's agents/<agent>/<pin>: it copies package.json, package-lock.json
and .npmrc there and runs that Node's own npm, `npm ci --ignore-scripts
--no-audit --no-fund`, with npm's cache and logs in the operator folder's
agents/ (so nothing is written under ~/.npm), with the agents' clean
environment (no keys), one install at a time (a lock file), for at most
INSTALL_SECONDS. A stamp file then holds the lockfile's SHA-256; a folder with
no stamp is never started from.

Each pin has a folder of its own, so a new pin, which a pull or a merge brings
while agents run, installs beside the folder those agents run from and never
into it. tidy removes the folders of other pins once no agent uses them; the
operator says which ones its agents use (lanes.py).

The sign-in is read from Claude Code itself, `claude auth status --json`, in
the clean environment, for at most SIGN_IN_SECONDS, and the answer is kept for
SIGN_IN_KEPT seconds. Only a Claude plan's sign-in (loggedIn true, authMethod
claude.ai) lets the agent start: API keys are never used.

Codex's sign-in is read the same way from the Codex that came with its package,
`codex login status`, run with the Node found. Codex's docs say it prints the
active authentication mode and exits 0 when logged in, and it exits 0 for an
API key too, so its words are read: only the line "Logged in using ChatGPT" (on
standard error) lets the agent start. "API key configured", an access token and
every other way are refused, as is any exit but 0.

A refusal (AgentUnavailable) is a plain sentence that names what is missing
and, where one command fixes it, that command. It also reaches the person: the
operator answers the project's waiting card with it when the agent it starts by
itself cannot start (lanes.py). Its kind says which step refused: "node",
"install", "sign-in", or None.

Runs on python3 3.7 and newer, standard library only."""

import fcntl
import glob
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import acp

HERE = Path(__file__).resolve().parent

KNOWN = {
    "claude": {
        "label": "Claude Code",
        "node": 22,
        "package": "agents/claude",
        "program": "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js",
        "claude_code": "node_modules/@anthropic-ai/claude-agent-sdk-{platform}/claude",
        "env": {"CLAUDE_AGENT_ACP_PROTOCOL": "v1"},
        "model": "Opus 5.5",
        "model_alias": "opus",
        "effort": "xhigh",
        "mode": "auto",
        "manual_mode": "default",
        "words": "cancel",      # a plain No does not end a Claude turn, so the turn is stopped first
        "group_check": True,    # it reports no end of a background shell: its group is looked at
    },
    "codex": {
        "label": "Codex",
        "node": 22,
        "package": "agents/codex",
        # the adapter runs the Codex that came with it (@openai/codex, its per-platform binary an
        # optional package with no install script), unless CODEX_PATH names another, which is
        # never passed on
        "program": "node_modules/@agentclientprotocol/codex-acp/dist/index.js",
        "codex_cli": "node_modules/@openai/codex/bin/codex.js",
        # INITIAL_AGENT_MODE: every session opens in Auto review (the mode is set again all the
        # same); NO_BROWSER: the adapter offers no browser sign-in. CODEX_HOME reaches it only
        # when the operator's own environment holds it (acp.KEEP)
        "env": {"INITIAL_AGENT_MODE": "agent", "NO_BROWSER": "1"},
        "model": "gpt-6-astra",
        "effort": "xhigh",
        "mode": "agent",                # Auto review: there is no mode called auto
        "manual_mode": "workspace-write",   # the person approves; never agent-full-access
        "mode_by": "option",            # session/set_mode answers nothing and sends no update
        "words": "option:cancel",       # "No, and tell Codex what to do differently" ends the turn
        "cancel_ends_queued": False,
        "late_work": "wake",
    },
}

# which agent a project gets when none is named: the first that can start here
CHOICE = ("claude", "codex")

MODE = "auto"               # the mode a session is put in when the entry names none
MANUAL_MODE = "default"     # and the one when that mode is refused: the Claude agent's Manual
WORDS = "cancel"            # how an agent takes words in answer to a request, when its entry names none
WORDS_OPTION = "option:"    # words answered with the option named after it, which ends the turn
LATE_WAKE = "wake"          # late_work: the agent is sent a message when work ends after its turn
CODEX_SIGNED_IN = "Logged in using ChatGPT"     # the line `codex login status` gives for a ChatGPT sign-in

# where Node is looked for after FACILITATOR_NODE and before PATH, in order; NVM_NODE is
# inside the home folder and stands for the newest of its matches
NVM_NODE = ".nvm/versions/node/v22.*/bin/node"
NODE_PLACES = ("/opt/homebrew/opt/node@22/bin/node", "/usr/local/opt/node@22/bin/node", NVM_NODE,
               "/opt/homebrew/bin/node", "/usr/local/bin/node")
NODE_SECONDS = 15           # a node's answer to --version
PACKAGE_FILES = ("package.json", "package-lock.json", ".npmrc")
NPM_CLI = "lib/node_modules/npm/bin/npm-cli.js"     # inside the folder above a node's bin
NPM_ARGS = ("ci", "--ignore-scripts", "--no-audit", "--no-fund")
STAMP = "installed-lock.sha256"     # in an install folder: the SHA-256 of the lockfile it was installed from
PIN_CHARS = 16                      # hex digits of that SHA-256 naming an install folder
PIN_NAME = re.compile(r"[0-9a-f]{%d}" % PIN_CHARS)
INSTALL_LOCK = "install.lock"       # in the operator folder's agents/
NPM_CACHE = "npm-cache"             # in the operator folder's agents/: npm's cache (npm's own default is ~/.npm)
NPM_LOGS = "npm-logs"               # and npm's logs (npm's own default is the cache's _logs)
INSTALL_SECONDS = 600
OUTPUT_KEPT = 400           # characters of npm's output a refusal carries, the end of it
SIGN_IN_SECONDS = 20
SIGN_IN_KEPT = 60           # seconds a sign-in answer is used again
PLATFORMS = {"darwin": "darwin", "linux": "linux"}
CHIPS = {"arm64": "arm64", "aarch64": "arm64", "x86_64": "x64", "amd64": "x64"}

_signed_in = {}             # Claude Code's path -> (time.monotonic() it was read, the refusal or None)
_signed_in_lock = threading.Lock()


class AgentUnavailable(Exception):
    """The agent cannot be started here; the message says why, in plain words.
    kind: "node" (no Node new enough), "install" (the package could not be
    installed), "sign-in" (not signed in the one way allowed), or None."""

    def __init__(self, message, kind=None):
        super().__init__(message)
        self.kind = kind


# ---- Node ---------------------------------------------------------------------------

def _version_key(path):
    found = re.search(r"/v(\d+)\.(\d+)\.(\d+)/bin/node$", path)
    return tuple(int(n) for n in found.groups()) if found else (0, 0, 0)


def node_places(environ=None, root=None):
    """Every node to try, in order, each once. root stands for / in the fixed
    places (a test passes a scratch tree); the home folder is the environment's
    HOME."""
    env = os.environ if environ is None else environ
    top = Path(root) if root is not None else Path("/")
    home = env.get("HOME") or os.path.expanduser("~")
    places = []
    named = (env.get("FACILITATOR_NODE") or "").strip()
    if named:
        places.append(named)
    for place in NODE_PLACES:
        if place == NVM_NODE:
            places.extend(sorted(glob.glob(os.path.join(home, NVM_NODE)), key=_version_key, reverse=True))
        else:
            places.append(str(top / place.lstrip("/")))
    for folder in (env.get("PATH") or os.defpath).split(os.pathsep):
        if folder:
            places.append(os.path.join(folder, "node"))
    seen, out = set(), []
    for place in places:
        if place not in seen:
            seen.add(place)
            out.append(place)
    return out


def node_major(node):
    """The major version of this node, or None when it does not say."""
    try:
        done = subprocess.run([node, "--version"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=NODE_SECONDS)
    except (OSError, subprocess.SubprocessError):
        return None
    found = re.match(r"v(\d+)\.", done.stdout.decode("utf-8", "replace").strip())
    return int(found.group(1)) if found else None


def find_node(floor, environ=None, root=None):
    """(the path of the first node whose major version is at least floor, or
    None; what was seen of the others, a list of (path, major or None))."""
    seen = []
    for place in node_places(environ, root):
        if not (os.path.isfile(place) and os.access(place, os.X_OK)):
            continue
        major = node_major(place)
        if major is not None and major >= floor:
            return place, seen
        seen.append((place, major))
    return None, seen


NODE_FIX = "Install Node %s: run brew install node@%s."     # Homebrew's node@N is among the places looked in


def _no_node(label, floor, seen, several=False):
    """The refusal for no Node new enough: what was found, and the command that
    installs one where it is looked for. several: label names more than one agent."""
    majors = [m for _, m in seen if m is not None]
    if majors:
        found = "this machine has Node %s" % max(majors)
    elif seen:
        found = "the node at %s did not say its version" % seen[0][0]
    else:
        found = "there is no node on this machine"
    return "%s %s Node %s or newer, and %s. %s" % (label, "need" if several else "needs", floor, found,
                                                   NODE_FIX % (floor, floor))


def npm_cli(node):
    """The npm that came with this node (lib/node_modules/npm beside its bin
    folder, as the path is given and then with its links followed), or None."""
    for path in (Path(node), Path(os.path.realpath(node))):
        cli = path.parent.parent / NPM_CLI
        if cli.is_file():
            return cli
    return None


# ---- the installed package ------------------------------------------------------------

def platform_names():
    """This system and chip as npm's packages name them, such as darwin-arm64;
    on Linux the musl build too."""
    system = PLATFORMS.get(sys.platform) or sys.platform
    chip = os.uname().machine
    name = "%s-%s" % (system, CHIPS.get(chip, chip))
    return [name, name + "-musl"] if system == "linux" else [name]


def lock_sha256(source):
    """The SHA-256 of the package's pinned lockfile, or None when it cannot be read."""
    try:
        return hashlib.sha256((Path(source) / "package-lock.json").read_bytes()).hexdigest()
    except OSError:
        return None


def _stamp(folder):
    try:
        return (Path(folder) / STAMP).read_text().strip()
    except OSError:
        return None


def pin_folder(name, folder, sha):
    """The operator folder's install folder for the lockfile whose SHA-256 is sha."""
    return Path(folder) / "agents" / name / sha[:PIN_CHARS]


def installed(name, entry, environ=None, base=None, folder=None):
    """The folder the entry's package is installed in, or None (see the top of
    this file for the order)."""
    env = os.environ if environ is None else environ
    program = entry["program"]
    given = (env.get("FACILITATOR_AGENTS_DIR") or "").strip()
    if given and (Path(given) / name / program).is_file():
        return Path(given) / name
    source = Path(base or HERE) / entry["package"]
    wanted = lock_sha256(source)
    if folder is not None and wanted is not None:
        mine = pin_folder(name, folder, wanted)
        if (mine / program).is_file() and _stamp(mine) == wanted:
            return mine
    if (source / program).is_file():
        return source
    return None


def _tail(raw):
    words = " ".join(raw.decode("utf-8", "replace").split())
    return words[-OUTPUT_KEPT:]


def install(name, entry, node, folder, base=None, environ=None, seconds=INSTALL_SECONDS):
    """Install the entry's pinned package into the operator folder's
    agents/<name>/<pin>, with node's own npm, and return that folder. One
    install at a time: a second waits for the first, then finds its work done.
    Raises AgentUnavailable, with the reason, when it cannot."""
    label = entry.get("label") or name
    source = Path(base or HERE) / entry["package"]
    wanted = lock_sha256(source)
    if wanted is None:
        raise AgentUnavailable("%s cannot be installed: its pinned package files are missing from %s."
                               % (label, source), "install")
    room = Path(folder) / "agents"
    target = pin_folder(name, folder, wanted)
    try:
        room.mkdir(mode=0o700, parents=True, exist_ok=True)
        lock = os.open(str(room / INSTALL_LOCK), os.O_RDWR | os.O_CREAT, 0o600)
    except OSError as problem:
        raise AgentUnavailable("%s cannot be installed: %s cannot be written (%s)."
                               % (label, room, problem.strerror or type(problem).__name__), "install")
    try:
        ends = time.monotonic() + seconds + 60
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() > ends:
                    raise AgentUnavailable("%s cannot be installed now: another install is still running." % label,
                                           "install")
                time.sleep(0.2)
        if (target / entry["program"]).is_file() and _stamp(target) == wanted:
            return target       # installed by a start that held the lock first
        npm = npm_cli(node)
        if npm is None:
            raise AgentUnavailable("%s cannot be installed: the Node at %s came without npm." % (label, node),
                                   "install")
        try:
            # made under the lock, which tidy takes too, so the folder of a pin that stopped
            # being the current one while this waited is not removed from under the install
            target.parent.mkdir(mode=0o700, exist_ok=True)
            target.mkdir(mode=0o700, exist_ok=True)
            try:
                (target / STAMP).unlink()
            except FileNotFoundError:
                pass
            for part in PACKAGE_FILES:
                shutil.copyfile(str(source / part), str(target / part))
        except OSError as problem:
            raise AgentUnavailable("%s cannot be installed: its package files could not be copied (%s)."
                                   % (label, problem.strerror or type(problem).__name__), "install")
        _run_npm(label, node, npm, target, room, environ, seconds)
        if not (target / entry["program"]).is_file():
            raise AgentUnavailable("%s was installed, but %s is missing from it." % (label, entry["program"]),
                                   "install")
        try:
            _private_write(target / STAMP, wanted + "\n")
        except OSError as problem:
            # no agent starts from a folder with no stamp, so the next start may install into it again
            raise AgentUnavailable("%s was installed, but the stamp saying so could not be written (%s)."
                                   % (label, problem.strerror or type(problem).__name__), "install")
        return target
    finally:
        os.close(lock)


def npm_args(room):
    """What npm-cli.js is given: npm ci, with npm's cache and logs in room, the
    operator folder's agents/, instead of ~/.npm."""
    return list(NPM_ARGS) + ["--cache=%s" % (Path(room) / NPM_CACHE), "--logs-dir=%s" % (Path(room) / NPM_LOGS)]


def tidy(name, entry, folder, keep=(), base=None):
    """Remove the operator folder's installs of the entry's package
    (agents/<name>/<pin>) that are not of the pinned lockfile now and are not
    in keep, the folders the operator's agents use. Nothing is removed when the
    lockfile cannot be read, and nothing while an install runs (it holds the
    lock, which this takes too). Returns the folders removed."""
    wanted = lock_sha256(Path(base or HERE) / entry["package"])
    room = Path(folder) / "agents"
    mine = room / name
    if wanted is None or not mine.is_dir():
        return []
    used = {os.path.realpath(str(k)) for k in keep if k}
    try:
        lock = os.open(str(room / INSTALL_LOCK), os.O_RDWR | os.O_CREAT, 0o600)
    except OSError:
        return []
    removed = []
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return []
        for child in sorted(mine.iterdir()):
            if not PIN_NAME.fullmatch(child.name) or child.is_symlink() or not child.is_dir():
                continue
            if child.name == wanted[:PIN_CHARS] or os.path.realpath(str(child)) in used:
                continue
            shutil.rmtree(str(child), ignore_errors=True)
            if not child.exists():
                removed.append(child)
    finally:
        os.close(lock)
    return removed


def _run_npm(label, node, npm, target, room, environ, seconds):
    try:
        proc = subprocess.Popen([node, str(npm)] + npm_args(room), cwd=str(target),
                                env=acp.clean_environment(None, environ), stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
    except OSError as problem:
        raise AgentUnavailable("%s cannot be installed: npm did not start (%s)."
                               % (label, problem.strerror or type(problem).__name__), "install")
    try:
        out, _ = proc.communicate(timeout=seconds)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except OSError:
            pass
        out, _ = proc.communicate()
        raise AgentUnavailable("%s could not be installed: npm ci did not finish within %d seconds. It said: %s"
                               % (label, seconds, _tail(out) or "nothing"), "install")
    if proc.returncode != 0:
        raise AgentUnavailable("%s could not be installed: npm ci ended with code %s. It said: %s"
                               % (label, proc.returncode, _tail(out) or "nothing"), "install")


def _private_write(path, text):
    """Written whole, for this account alone."""
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), 0o600)
        f.write(text)
    os.replace(str(tmp), str(path))


# ---- the sign-in ----------------------------------------------------------------------

def claude_code(entry, folder):
    """Claude Code inside the installed package, or None when it is not there."""
    for platform in platform_names():
        path = Path(folder) / entry["claude_code"].format(platform=platform)
        if path.is_file() and os.access(str(path), os.X_OK):
            return path
    return None


def read_sign_in(program, environ=None, seconds=SIGN_IN_SECONDS):
    """Why Claude Code at program may not start an agent, in plain words, or None
    when it is signed in with a Claude plan. Its docs say of auth status: "Exits
    with code 0 if logged in, 1 if not." Each answer is kept for SIGN_IN_KEPT
    seconds."""
    key = str(program)
    now = time.monotonic()
    with _signed_in_lock:
        kept = _signed_in.get(key)
        if kept is not None and now - kept[0] < SIGN_IN_KEPT:
            return kept[1]
    why = _ask_sign_in(key, environ, seconds)
    with _signed_in_lock:
        _signed_in[key] = (time.monotonic(), why)
    return why


def _ask_sign_in(program, environ, seconds):
    try:
        done = subprocess.run([program, "auth", "status", "--json"], env=acp.clean_environment(None, environ),
                              cwd=os.path.dirname(program), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=seconds, start_new_session=True)
    except subprocess.TimeoutExpired:
        return "Claude Code's sign-in could not be read: it did not answer within %d seconds." % seconds
    except OSError as problem:
        return "Claude Code's sign-in could not be read: it did not start (%s)." % (
            problem.strerror or type(problem).__name__)
    try:
        said = json.loads(done.stdout.decode("utf-8", "replace"))
    except ValueError:
        said = None
    if done.returncode == 1 or (isinstance(said, dict) and said.get("loggedIn") is False):
        return "Claude Code is not signed in on this machine. Sign in with a Claude plan: run claude auth login."
    if done.returncode != 0 or not isinstance(said, dict) or said.get("loggedIn") is not True:
        return "Claude Code's sign-in could not be read: its answer was not one it gives."
    method = said.get("authMethod")
    if method != "claude.ai":
        return ("Claude Code is signed in with %s, not a Claude plan, and Facilitator never uses API keys. "
                "Sign in with a Claude plan: run claude auth login."
                % (json.dumps(str(method)[:40]) if method else "no named method"))
    return None


def codex_cli(entry, folder):
    """The Codex command line inside the installed package, or None when it is not there."""
    path = Path(folder) / entry["codex_cli"]
    return path if path.is_file() else None


def read_codex_sign_in(node, program, environ=None, seconds=SIGN_IN_SECONDS):
    """Why Codex, its command line program run with node, may not start an
    agent, in plain words, or None when it is signed in with ChatGPT. Each answer
    is kept for SIGN_IN_KEPT seconds."""
    key = "%s %s" % (node, program)
    now = time.monotonic()
    with _signed_in_lock:
        kept = _signed_in.get(key)
        if kept is not None and now - kept[0] < SIGN_IN_KEPT:
            return kept[1]
    why = _ask_codex_sign_in(str(node), str(program), environ, seconds)
    with _signed_in_lock:
        _signed_in[key] = (time.monotonic(), why)
    return why


def _ask_codex_sign_in(node, program, environ, seconds):
    try:
        done = subprocess.run([node, program, "login", "status"], env=acp.clean_environment(None, environ),
                              cwd=os.path.dirname(program), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, timeout=seconds, start_new_session=True)
    except subprocess.TimeoutExpired:
        return "Codex's sign-in could not be read: it did not answer within %d seconds." % seconds
    except OSError as problem:
        return "Codex's sign-in could not be read: it did not start (%s)." % (problem.strerror or type(problem).__name__)
    lines = [" ".join(line.split()) for raw in (done.stderr, done.stdout)
             for line in raw.decode("utf-8", "replace").splitlines()]
    lines = [line for line in lines if line]
    if done.returncode == 0 and CODEX_SIGNED_IN in lines:
        return None
    if any(line.startswith("API key configured") for line in lines):
        return ("Codex is signed in with an API key, not ChatGPT, and Facilitator never uses API keys. "
                "Sign in with ChatGPT: run codex login.")
    said = next((line for line in lines if line.startswith("Logged in using ")
                 and not line.startswith(CODEX_SIGNED_IN)), None)
    if done.returncode == 0 and said is not None:
        return ("Codex is signed in another way (%s), not with ChatGPT. Sign in with ChatGPT: run codex login."
                % json.dumps(said[len("Logged in using "):][:40]))
    if "Not logged in" in lines or (done.returncode != 0 and not any(
            line.startswith("Error checking login status") for line in lines)):
        return "Codex is not signed in on this machine. Sign in with ChatGPT: run codex login."
    return "Codex's sign-in could not be read: its answer was not one it gives."


# ---- starting -------------------------------------------------------------------------

def launch(name, table=None, environ=None, base=None, folder=None, root=None):
    """What it takes to start the agent called name: (argv, extra environment).
    folder is the operator's own folder, which an npm package is installed into
    when it is not installed yet; base is where the table's relative paths start
    (this folder by default); root stands for / where Node is looked for (a test
    passes a scratch tree). Raises AgentUnavailable, with the reason in plain
    words, when the name is not in the table, Node is missing or too old, the
    program is not installed and cannot be, Claude Code is not signed in with a
    Claude plan, or Codex is not signed in with ChatGPT."""
    argv, env, _ = launch_from(name, table, environ, base, folder, root)
    return argv, env


def launch_from(name, table=None, environ=None, base=None, folder=None, root=None):
    """launch's (argv, extra environment) and the folder the program is
    started from: the folder its package is installed in, or None for a
    program that is not an npm package. The operator keeps that folder while
    the agent runs, so tidy leaves it alone."""
    known = KNOWN if table is None else table
    entry = known.get(name) if isinstance(name, str) else None
    if not isinstance(entry, dict):
        raise AgentUnavailable("this operator does not know an agent called %r" % (name,))
    label = entry.get("label") or name
    argv = []
    node = where = None
    if entry.get("node"):
        node, seen = find_node(entry["node"], environ, root)
        if node is None:
            raise AgentUnavailable(_no_node(label, entry["node"], seen), "node")
        argv.append(node)
    if entry.get("package"):
        where = installed(name, entry, environ, base, folder)
        if where is None:
            if folder is None or node is None:
                raise AgentUnavailable("%s is not installed here." % label)
            where = install(name, entry, node, folder, base, environ)
        program = where / entry["program"]
        if entry.get("claude_code"):
            claude = claude_code(entry, where)
            if claude is None:
                raise AgentUnavailable("%s is installed, but its own copy of Claude Code for %s is missing from it."
                                       % (label, " or ".join(platform_names())))
            why = read_sign_in(claude, environ)
            if why is not None:
                raise AgentUnavailable(why, "sign-in")
        if entry.get("codex_cli"):
            codex = codex_cli(entry, where)
            if codex is None or node is None:
                raise AgentUnavailable("%s is installed, but its own Codex command line is missing from it." % label)
            why = read_codex_sign_in(node, codex, environ)
            if why is not None:
                raise AgentUnavailable(why, "sign-in")
    else:
        program = Path(entry["program"])
        if not program.is_absolute():
            program = Path(base or HERE) / program
        if not program.exists():
            raise AgentUnavailable("%s is not installed here: %s is missing." % (label, program))
    argv.append(str(program))
    argv.extend(entry.get("args") or [])
    return argv, dict(entry.get("env") or {}), where


NEITHER = "Neither %s nor %s can start on this machine. One of them is enough:"
NEITHER_REASON = "- %s"


def choose(table=None, environ=None, base=None, folder=None, root=None):
    """The agent a project gets when none is named: the first of CHOICE in the
    table that can start here (launch_from, which installs it when it is not
    installed yet and reads its sign-in). Raises AgentUnavailable naming each
    one's reason, one to a line, when none can; when no Node new enough for
    any of them is found, that one reason, naming them all. Its kind is the
    reasons' when they are all of one kind."""
    known = KNOWN if table is None else table
    reasons = []
    for name in CHOICE:
        if name not in known:
            continue
        try:
            launch_from(name, known, environ, base, folder, root)
            return name
        except AgentUnavailable as refused:
            reasons.append((name, known[name].get("label") or name, refused))
    if not reasons:
        raise AgentUnavailable("this operator knows no agent it can choose")
    if len(reasons) == 1:
        raise reasons[0][2]
    labels = [label for _, label, _ in reasons]
    kinds = {refused.kind for _, _, refused in reasons}
    if kinds == {"node"}:
        floor = max(known[name]["node"] for name, _, _ in reasons)
        _, seen = find_node(floor, environ, root)
        raise AgentUnavailable(_no_node(" and ".join([", ".join(labels[:-1]), labels[-1]]), floor, seen,
                                        several=True), "node")
    raise AgentUnavailable("\n".join([NEITHER % (", ".join(labels[:-1]), labels[-1])]
                                     + [NEITHER_REASON % refused for _, _, refused in reasons]),
                           kinds.pop() if len(kinds) == 1 else None)

