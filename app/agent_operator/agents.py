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
  words        how the agent takes words in answer to its request for the
               person's OK (WORDS when left out): "cancel", its turn is stopped
               (session/cancel, which also answers the request) and the words
               are sent as its next message

Starting an agent (launch) goes in this order: the name is looked up, Node is
found, the installed package is found or installed, the sign-in is read, and
the command line is given back.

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

A refusal (AgentUnavailable) is a plain sentence that names what is missing.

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
    },
}

MODE = "auto"               # the mode a session is put in when the entry names none
MANUAL_MODE = "default"     # and the one when that mode is refused: the Claude agent's Manual
WORDS = "cancel"            # how an agent takes words in answer to a request, when its entry names none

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
    """The agent cannot be started here; the message says why, in plain words."""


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


def _no_node(label, floor, seen):
    majors = [m for _, m in seen if m is not None]
    if majors:
        return "%s needs Node %s or newer, and this machine has Node %s." % (label, floor, max(majors))
    if seen:
        return "%s needs Node %s or newer, and the node at %s did not say its version." % (label, floor, seen[0][0])
    return ("%s needs Node %s or newer, and there is no node on this machine "
            "(set FACILITATOR_NODE to its path if it is somewhere else)." % (label, floor))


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
                               % (label, source))
    room = Path(folder) / "agents"
    target = pin_folder(name, folder, wanted)
    try:
        room.mkdir(mode=0o700, parents=True, exist_ok=True)
        lock = os.open(str(room / INSTALL_LOCK), os.O_RDWR | os.O_CREAT, 0o600)
    except OSError as problem:
        raise AgentUnavailable("%s cannot be installed: %s cannot be written (%s)."
                               % (label, room, problem.strerror or type(problem).__name__))
    try:
        ends = time.monotonic() + seconds + 60
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() > ends:
                    raise AgentUnavailable("%s cannot be installed now: another install is still running." % label)
                time.sleep(0.2)
        if (target / entry["program"]).is_file() and _stamp(target) == wanted:
            return target       # installed by a start that held the lock first
        npm = npm_cli(node)
        if npm is None:
            raise AgentUnavailable("%s cannot be installed: the Node at %s came without npm." % (label, node))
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
                                   % (label, problem.strerror or type(problem).__name__))
        _run_npm(label, node, npm, target, room, environ, seconds)
        if not (target / entry["program"]).is_file():
            raise AgentUnavailable("%s was installed, but %s is missing from it." % (label, entry["program"]))
        try:
            _private_write(target / STAMP, wanted + "\n")
        except OSError as problem:
            # no agent starts from a folder with no stamp, so the next start may install into it again
            raise AgentUnavailable("%s was installed, but the stamp saying so could not be written (%s)."
                                   % (label, problem.strerror or type(problem).__name__))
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
                               % (label, problem.strerror or type(problem).__name__))
    try:
        out, _ = proc.communicate(timeout=seconds)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except OSError:
            pass
        out, _ = proc.communicate()
        raise AgentUnavailable("%s could not be installed: npm ci did not finish within %d seconds. It said: %s"
                               % (label, seconds, _tail(out) or "nothing"))
    if proc.returncode != 0:
        raise AgentUnavailable("%s could not be installed: npm ci ended with code %s. It said: %s"
                               % (label, proc.returncode, _tail(out) or "nothing"))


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


# ---- starting -------------------------------------------------------------------------

def launch(name, table=None, environ=None, base=None, folder=None, root=None):
    """What it takes to start the agent called name: (argv, extra environment).
    folder is the operator's own folder, which an npm package is installed into
    when it is not installed yet; base is where the table's relative paths start
    (this folder by default); root stands for / where Node is looked for (a test
    passes a scratch tree). Raises AgentUnavailable, with the reason in plain
    words, when the name is not in the table, Node is missing or too old, the
    program is not installed and cannot be, or Claude Code is not signed in with
    a Claude plan."""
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
            raise AgentUnavailable(_no_node(label, entry["node"], seen))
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
                raise AgentUnavailable(why)
    else:
        program = Path(entry["program"])
        if not program.is_absolute():
            program = Path(base or HERE) / program
        if not program.exists():
            raise AgentUnavailable("%s is not installed here: %s is missing." % (label, program))
    argv.append(str(program))
    argv.extend(entry.get("args") or [])
    return argv, dict(entry.get("env") or {}), where
