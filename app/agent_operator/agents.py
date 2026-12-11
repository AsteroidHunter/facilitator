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
  package      for a program installed from an npm package: its folder, relative
               to this one, holding the pinned package.json and its
               package-lock.json. program and claude_code are then paths inside
               the folder the package is installed in
  program      the file to start; without a package, absolute or relative to
               this folder
  args         arguments after the program (optional)
  own          the person's own program, found by persons_own (agy for Gemini),
               never downloaded, bundled or changed: launch_from starts what it
               finds, after own_check (optional)
  own_floor    for an own program: the oldest version Facilitator starts, as
               dotted numbers ("1.5.16"); an older one, or one that does not say
               its version, is refused (optional)
  env          variables the program is started with, besides the few every
               program gets (see acp.clean_environment)
  claude_code  Claude Code inside the installed package, whose sign-in is read
               before every start; {platform} is this system and chip, such as
               darwin-arm64
  codex_native Codex's own program inside the installed package, whose sign-in
               is read before every start and which the adapter is told to run
               (CODEX_PATH); {platform} is this system and chip as above, {triple}
               the target triple Codex names its build by, such as
               aarch64-apple-darwin
  model        the model an agent is started on when none is asked for, as its
               family and version ("Opus 5.5"), which is also what the agent
               model setting's Default means (lanes.py): the agent's model whose id is
               model_alias, when its name or description names it, else the
               first whose id or name does (acp.model_named); when the agent
               offers none, it stays on its own default model (optional)
  model_alias  the agent's short id for that model ("opus"), tried first
  pick_env     the variable that names a model by its id for the agent, so it
               offers that model though its own list lacks it; a session the
               agent model setting picks a model for is opened with it set to
               the model's id, in the session's _meta.claudeCode.options.env
               (the Claude agent's options for Claude Code) (optional). Claude
               Code's own is
               ANTHROPIC_CUSTOM_MODEL_OPTION, its custom model option, which
               adds the model to its list (code.claude.com/docs/en/model-config)
  start_env    the variable the program is started with set to the model its session
               is to be set up on (lanes.py, Orchestrator._launch): the picked model's
               id, else the recorded model, else model_alias. The agent's program and
               the agent it runs read it before any setting of the person's own, so
               the session never begins on, or is switched through, the model saved
               in the person's own settings (optional). Claude Code's own is
               ANTHROPIC_MODEL, which comes above the model setting of every
               settings file (code.claude.com/docs/en/model-config)
  effort       the effort it is set to (its thought_level option), when the
               model offers it; otherwise the model's own default (optional)
  cheaper_model  an agent_names.MODELS id: the agent's cheaper model, which the
               workers that merge finished work, and the helpers a worker starts
               for checks and file scans, run on; the agent's first message names
               it (lanes.py, cheaper_for) (optional)
  cheaper_than the model classes, as agent_names.CLASSES names them, that
               cheaper_model is cheaper than: only a conversation on one of them
               is told of it (optional)
  subagent_env the variable the agent's program reads as the model of a subagent
               that names none; the program is started with it set to the cheaper
               model's short id when it is started on a model of cheaper_than
               (lanes.py, Orchestrator._launch) (optional)
  limit_error  which agent's usage-limit error says its plan has run out, "claude"
               or "codex" (acp.plan_used_up); an agent with none never says so
  server       (host, port) of the agent's own server: when a turn fails because the network dropped, the operator
               waits until it answers again (lanes.reachable) and sends the turn again (Orchestrator._wait_turn); an
               agent with none treats such a failure as any other
  server_settings  "claude" for Claude Code, whose own settings files can send its requests to another server,
               through a proxy or to another provider (own_servers); "codex" for Codex, whose own config.toml
               can do the same (codex_servers); the server is then taken from them, or is not known and the
               failure is an ordinary one (optional)
  plan         the plan's name in words ("Claude", "ChatGPT"), as in "your Claude plan"
  mode         the mode every session is put in (MODE when left out)
  manual_mode  the mode a session is put in when the agent will not take mode,
               one that asks before every step that needs an OK (MANUAL_MODE
               when left out); never one that accepts edits or skips the asking
  effort_as    levels the person may pick that the agent does not offer, each to the
               level it is set to instead ({"max": "xhigh"}: the agent's highest);
               a level the agent does not offer and this does not name leaves the
               agent's own (optional)
  one_turn     True for an agent that ends the turn it is running when it is sent
               another prompt (Gemini's agy): the client holds each prompt sent
               while a turn is open and sends it when that turn has ended
               (acp.py, Client.start_prompt) (optional)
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
  subagent_call  the name of the tool call that starts a subagent, for an agent that reports no start or end
               of one (Gemini's invoke_subagent): the client keeps a subagent from that call, and ends it when
               the turn that waited for it ends (acp.py, Client._agy_subagent), optional
  late_work    what the operator does when a step the agent started in a turn
               ends after that turn closed (a background command, a subagent),
               which the agent reports as a tool call update with no prompt
               open: "wake", the agent never starts a turn by itself, so it is
               sent one message naming the card the turn was for and the work
               that ended, and its answer is posted on that card (lanes.py);
               left out, nothing, as for the Claude agent, which starts a turn
               of its own for such work
  background_subagents  True for an agent that takes background subagents
               (the Claude agent): the client declares so at initialize
               (acp.py), so a turn ends when the model is done writing while a
               subagent it started in the background goes on, and each session
               asks for Claude Code's own messages naming each subagent's task
               and the model cycles their ends start (acp.SDK_MESSAGES); what
               the agent writes when one ends is posted on the card it was
               started for (lanes.py)
  end_program_first  True for an agent whose own program, the one its adapter
               starts (Claude Code), is ended before the adapter is: a close
               sends TERM to that program and what it started while the
               adapter's input is open and the adapter has had no signal, and
               only then ends the adapter (acp.py, Client.close, end_program).
               The adapter's own shutdown interrupts Claude Code, which takes
               that for a person's stop and marks its background workers
               stopped by the person, so it later refuses to carry them on;
               with Claude Code already gone nothing receives the interrupt
               (lanes.py, Workers). Left out, a close ends the adapter and its
               program together, which Codex's workers carried on after
  group_check  True when no list of the agent program's own holds every
               background shell it started: Codex reports no end of a
               background terminal, and Claude Code's list of live tasks
               holds a command only while its task runs, not a program it left
               behind. The operator then counts a process below the agent that
               one of its commands started (acp.py, new_processes) as work
               still going, and does not take the agent off while one runs
               (lanes.py, quiet); left out, only the calls the agent reports
               are counted

Starting an agent (launch) goes in this order: the name is looked up, Node is
found (to run the adapter), the installed package is found or installed, the
sign-in is read, and the command line is given back.

Which agent a project gets when none is named and the agent model setting
picks none (lanes.py), its Default (choose): the first of CHOICE
that the person said yes to at setup (agents/chosen.json in the operator folder,
see chosen) and that can start here, Claude Code when it is signed in with a
Claude plan, else Codex when it is signed in with ChatGPT; an agent answered no
is never tried, installed or started. A board set up before setup asked has no
record, and is never asked: when it has run agents before, the operator tells
which the person uses by which is signed in (detect) and records those; until
then, or when the person is signed in to neither, both are tried (unanswered).
When none can start, a refusal naming the reasons, or one, when they all need
the Node that is missing.

The only Node an agent runs on, on a paired server and on the Mac, is the one in
the operator folder's node/ (node_from), only when its stamp says it came from
the pinned tarball, and none at all until it is there. On a server the operator
downloads it (fetch.install_node); on the Mac the Facilitator app puts a copy of
the Node it carries there at each start (desktop/electron/ts/node-copy.ts), and
the operator starts every agent's adapter as its own child process on it. No
Node of the Mac's own is looked for: a program is started on another Node only
by the tests and the live runs, which name it in FACILITATOR_NODE.

The installed package is the operator folder's agents/<agent>/<pin>, pin being
the first PIN_CHARS hex digits of the pinned lockfile's SHA-256, when its stamp
says it was installed from that lockfile and it holds the program; nowhere else.
When there is none, the operator installs the package into it (install): it
copies package.json and package-lock.json there and has fetch.py download each
package of the lockfile from the npm registry, checked against the lockfile's
integrity, with no npm and no Node, one install at a time (a lock file). A
stamp file then holds the lockfile's SHA-256; a folder with no stamp is never
started from. Setup does this first (the agents command in agent_operator.py);
the operator only finishes or repairs what setup chose (lanes.py).

Each pin has a folder of its own, so a new pin, which a pull or a merge brings
while agents run, installs beside the folder those agents run from and never
into it. tidy removes the folders of other pins once no agent uses them; the
operator says which ones its agents use (lanes.py).

The sign-in is read from Claude Code itself, `claude auth status --json`, in
the clean environment, for at most SIGN_IN_SECONDS, and an answer of yes is kept
for SIGN_IN_KEPT seconds: a refusal (not signed in, signed in another way, an API
key, or not read) is never kept, so the next start asks again and finds a sign-in
made since. Only a Claude plan's sign-in (loggedIn true, authMethod claude.ai)
lets the agent start: API keys are never used.

Codex's sign-in is read the same way from the Codex that came with its package,
`codex login status`, run as Codex's own program (no Node). Codex's docs say it prints the
active authentication mode and exits 0 when logged in, and it exits 0 for an
API key too, so its words are read: only the line "Logged in using ChatGPT" (on
standard error) lets the agent start. "API key configured", an access token and
every other way are refused, as is any exit but 0.

Codex's adapter starts the Codex that came with it with Node, unless CODEX_PATH
names the program to run; the operator always names the one in the pin folder
(never one from its own environment), with the two variables Codex's own
bin/codex.js sets for an npm install (CODEX_MANAGED_BY_NPM, which tells Codex
npm manages it so its update hints say so, and CODEX_MANAGED_PACKAGE_ROOT, the
package folder it reports as its own).

A refusal (AgentUnavailable) is a plain sentence that names what is missing
and, where one command fixes it, that command. It also reaches the person: the
operator answers the project's waiting card with it when the agent it starts by
itself cannot start (lanes.py). Its kind says which step refused: "node",
"install", "sign-in", "own" (the person's own program is missing or too old), or None.

Runs on python3 3.7 and newer, standard library only."""

import fcntl
import hashlib
import json
import os
import plistlib
import re
import secrets
import shlex
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
from pathlib import Path

import acp
import fetch

HERE = Path(__file__).resolve().parent

# the name Facilitator uses for Gemini's program in every sentence a person sees. A DRAFT, waiting for a
# pick: Google calls the program "Antigravity CLI" (command agy) and the models "Gemini ..."
GEMINI_NAME = "Antigravity CLI"
GEMINI_FLOOR = "1.5.16"     # the oldest agy Facilitator starts, as own_floor says below

KNOWN = {
    "claude": {
        "label": "Claude Code",
        "limit_error": "claude",
        "server": ("api.anthropic.com", 443),
        "server_settings": "claude",
        "plan": "Claude",
        "node": 22,
        "package": "agents/claude",
        "program": "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js",
        "claude_code": "node_modules/@anthropic-ai/claude-agent-sdk-{platform}/claude",
        "env": {"CLAUDE_AGENT_ACP_PROTOCOL": "v1"},
        "model": "Opus 5.5",
        "model_alias": "opus",
        # Claude Code lists only its own lineup and the account's extra models when the person's
        # settings turn its model catalog off (CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC), which can
        # leave out a model the account has, such as Fable 5.2: named here, it is listed too
        "pick_env": "ANTHROPIC_CUSTOM_MODEL_OPTION",
        # the model every session starts on, so neither Claude Code nor the adapter takes the one the
        # person saved in their own ~/.claude/settings.json (which the agent shares) and switches
        # through it, nor re-asserts it on a pick-up (lanes.py, Orchestrator._launch)
        "start_env": "ANTHROPIC_MODEL",
        "effort": "xhigh",
        # the model its merge workers and its workers' helpers run on, for a conversation on Opus or Fable;
        # a subagent that names no model starts on it when the program is started with subagent_env set
        # (code.claude.com/docs/en/env-vars)
        "cheaper_model": "claude-sonnet-5-5",
        "cheaper_than": ("fable", "opus"),
        "subagent_env": "CLAUDE_CODE_SUBAGENT_MODEL",
        "mode": "auto",
        "manual_mode": "default",
        "words": "cancel",      # a plain No does not end a Claude turn, so the turn is stopped first
        "group_check": True,    # its list holds tasks, not a program one left behind: its group is looked at too
        "background_subagents": True,   # its turns end while a background subagent goes on
        # the adapter's own shutdown interrupts Claude Code, which takes that for a person's stop and marks every
        # background worker stopped by the person, so a worker the quit cut off is refused when the agent
        # later sends it a message; Claude Code is ended first, and the workers can carry on (acp.py)
        "end_program_first": True,
    },
    "codex": {
        "label": "Codex",
        "limit_error": "codex",
        "server": ("chatgpt.com", 443),
        "server_settings": "codex",
        "plan": "ChatGPT",
        "node": 22,
        "package": "agents/codex",
        # the adapter runs the Codex that came with it (@openai/codex, its per-platform program an
        # optional package with no install script): launch_from names that program in CODEX_PATH,
        # and a CODEX_PATH from the operator's own environment is never passed on
        "program": "node_modules/@agentclientprotocol/codex-acp/dist/index.js",
        "codex_native": "node_modules/@openai/codex-{platform}/vendor/{triple}/bin/codex",
        "codex_package": "node_modules/@openai/codex",
        # INITIAL_AGENT_MODE: every session opens in Auto review (the mode is set again all the
        # same); NO_BROWSER: the adapter offers no browser sign-in. CODEX_HOME reaches it only
        # when the operator's own environment holds it (acp.KEEP)
        "env": {"INITIAL_AGENT_MODE": "agent", "NO_BROWSER": "1"},
        "model": "gpt-6-astra",
        "effort": "xhigh",
        # the model its merge workers and its workers' helpers run on, for a conversation on Astra. No
        # subagent_env: Codex names a model only when the agent is asked to, so its builds and reviews keep
        # inheriting the conversation's model and effort
        "cheaper_model": "gpt-6.1-sol",
        "cheaper_than": ("astra",),
        "mode": "agent",                # Auto review: there is no mode called auto
        "manual_mode": "workspace-write",   # the person approves; never agent-full-access
        "mode_by": "option",            # session/set_mode answers nothing and sends no update
        "words": "option:cancel",       # "No, and tell Codex what to do differently" ends the turn
        "cancel_ends_queued": False,
        "late_work": "wake",
        "group_check": True,    # it reports no end of a background terminal: its group is looked at
    },
    # Gemini runs through the person's own agy (Google's Antigravity CLI), which Facilitator never downloads,
    # bundles or changes. Left out on purpose: node, package, claude_code, codex_native, limit_error, server,
    # server_settings, plan, late_work, background_subagents and group_check, which wait for the later pieces
    # (limits and errors, workers). Nothing lists it until "gemini" is in CHOICE.
    #
    # Sign-in: agy's own. Facilitator never sends ACP authenticate, so agy uses whatever sign-in it already has,
    # and a session it will not open for want of one is read as a sign-in problem (acp.sign_in_refused). Which
    # sign-in Facilitator offers (agy acp --login, a Gemini API key, a Cloud project) is not chosen yet, nor
    # made here: when it is, authenticate goes in Lanes.start and Lanes._come_back, before session/new, and the
    # method ids agy offers are in its initialize answer (oauth-personal, oauth-business, gemini-api-key,
    # agent-platform).
    "gemini": {
        "label": GEMINI_NAME,
        "own": "agy",
        # telemetry off: agy acp collects usage data for Google unless it is told not to (Google's ACP page,
        # --disable-telemetry "Disable telemetry for this server"), and Facilitator needs none of it
        "args": ["acp", "--disable-telemetry"],
        # cheaper_model and subagent_env are left out on purpose too: agy offers one model over ACP
        # (gemini-4-hydrogen) and its invoke_subagent takes no model (recording of Dec 6), so there is nothing
        # cheaper to name and no way to name it
        # the oldest agy Facilitator starts, from Google's changelog: 1.5.13 runs commands in the session's
        # folder, not the folder agy was started from; 1.5.15 keeps a turn open while background work runs and
        # answers an unknown session with -32002; 1.5.16 passes workers' permission requests to the client
        # instead of stalling 60 seconds
        "own_floor": GEMINI_FLOOR,
        # the mode: agy's Auto, as Claude Code starts in its Auto and Codex in its Auto review, so a card is not
        # held at a press for almost every step (the start-mode study, Dec 6). Its sandbox hides the folders
        # outside the project's, so a command on one of them can do nothing and still succeed, and the card
        # shows no mark: accepted. Auto is not offered on business or enterprise Google accounts: there the
        # session is put in Manual (agy's Default) and the first reply says so (Lanes._mode). The mode ids are
        # agy's own.
        "mode": "auto",
        "manual_mode": "default",
        # agy answers session/set_mode with nothing and sends its mode update after, so the mode is read back from
        # its mode option, which answers with the mode it holds (the recording)
        "mode_by": "option",
        # Facilitator's xhigh is agy's xhigh, which agy's picker names "Extra". agy 1.5.25 offered no Max (Google's
        # ACP page lists one, so a later agy or model may): a session asked for max while agy offers none is set to
        # agy's highest, xhigh, and to max once agy offers it (Lanes._set_up reads effort_as)
        "effort": "xhigh",
        "effort_as": {"max": "xhigh"},
        # a prompt sent while a turn runs ends that turn at once, and the work goes on under the new prompt
        # (the recording), so a second message is held until the turn ends (acp.Client, one_turn); a cancel
        # then leaves the held messages be
        "one_turn": True,
        "cancel_ends_queued": False,
        # agy tells no start or end of its own subagents: the call that starts one is a tool call named
        # invoke_subagent, and a subagent is over when the turn that waited for it ends (acp.Client._agy_subagent)
        "subagent_call": "invoke_subagent",
    },
}

# which agent a project gets when none is named: the first that can start here. This is also the switch that
# keeps Gemini out of everything a person sees: "gemini" is added here, together with OFFER_GEMINI=1 in
# install.sh, when it is turned on (tests/test_gemini_hidden.py fails if the two disagree)
CHOICE = ("claude", "codex")
# the two answers every record holds; a record without both is no record. Any other name in CHOICE is
# optional, and is read as no when the record has none
REQUIRED = ("claude", "codex")

MODE = "auto"               # the mode a session is put in when the entry names none
MANUAL_MODE = "default"     # and the one when that mode is refused: the Claude agent's Manual
WORDS = "cancel"            # how an agent takes words in answer to a request, when its entry names none
WORDS_OPTION = "option:"    # words answered with the option named after it, which ends the turn
LATE_WAKE = "wake"          # late_work: the agent is sent a message when work ends after its turn
UNREAD = "could not be read"        # in a sign-in reader's answer when it could not tell, rather than said no
CODEX_SIGNED_IN = "Logged in using ChatGPT"     # the line `codex login status` gives for a ChatGPT sign-in

NODE_SECONDS = 15           # a node's answer to --version
PACKAGE_FILES = ("package.json", "package-lock.json")
STAMP = "installed-lock.sha256"     # in an install folder: the SHA-256 of the lockfile it was installed from
PIN_CHARS = 16                      # hex digits of that SHA-256 naming an install folder
PIN_NAME = re.compile(r"[0-9a-f]{%d}" % PIN_CHARS)
INSTALL_LOCK = "install.lock"       # in the operator folder's agents/
OLD_NPM_FOLDERS = ("npm-cache", "npm-logs")     # in the operator folder's agents/: what installs made before fetch.py left
CHOSEN_FILE = "chosen.json"         # in the operator folder's agents/: {"claude": bool, "codex": bool}, and one
                                    # more bool for each optional name in CHOICE (Gemini, once it is on)
# A download has no time limit of its own (fetch.py gives one up only when no bytes arrive). INSTALL_SECONDS is how
# long a second install waits, and a minute more, for the first one to finish. After that it stops waiting and says
# another download is still running; the first goes on, and the next try finds its work done once it has.
INSTALL_SECONDS = 600
SIGN_IN_SECONDS = 20
SIGN_IN_KEPT = 60           # seconds a sign-in answer is used again
PLATFORMS = {"darwin": "darwin", "linux": "linux"}
CHIPS = {"arm64": "arm64", "aarch64": "arm64", "x86_64": "x64", "amd64": "x64"}
# the target triple Codex names its builds by, for each system and chip (bin/codex.js)
TRIPLES = {"darwin-arm64": "aarch64-apple-darwin", "darwin-x64": "x86_64-apple-darwin",
           "linux-arm64": "aarch64-unknown-linux-musl", "linux-x64": "x86_64-unknown-linux-musl"}

_signed_in = {}             # a program's path -> (time.monotonic() a yes was read, None); only yes is kept
_signed_in_lock = threading.Lock()


class AgentUnavailable(Exception):
    """The agent cannot be started here; the message says why, in plain words.
    kind: "node" (no Node new enough), "install" (the package could not be
    installed), "sign-in" (not signed in the one way allowed), "own" (the person's
    own program is missing, too old or does not say its version), or None.
    programs: for a sign-in, the program whose sign-in was read, {"claude" or
    "codex": its path}, which a paired server's card names its fix by
    (server_words). why: for an install, which kind of trouble stopped it, as
    fetch.FetchError says it ("network", "server", "checksum", "disk"), or None."""

    def __init__(self, message, kind=None, programs=None, why=None):
        super().__init__(message)
        self.kind = kind
        self.programs = dict(programs or {})
        self.why = why


# ---- Node ---------------------------------------------------------------------------

def node_places(environ=None, node_from=None):
    """The node to try, as a list of none or one. node_from is an operator
    folder, a paired server's or the Mac's: its own Node (fetch.node_program),
    and none until it is there. Anywhere else, the node a test or a live run
    names in FACILITATOR_NODE; no other is looked for."""
    if node_from is not None:
        own = fetch.node_program(node_from)
        return [str(own)] if own is not None else []
    env = os.environ if environ is None else environ
    named = (env.get("FACILITATOR_NODE") or "").strip()
    return [named] if named else []


def node_major(node):
    """The major version of this node, or None when it does not say."""
    try:
        done = subprocess.run([node, "--version"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=NODE_SECONDS)
    except (OSError, subprocess.SubprocessError):
        return None
    found = re.match(r"v(\d+)\.", done.stdout.decode("utf-8", "replace").strip())
    return int(found.group(1)) if found else None


def find_node(floor, environ=None, node_from=None):
    """(the path of the first node whose major version is at least floor, or
    None; what was seen of the others, a list of (path, major or None))."""
    seen = []
    for place in node_places(environ, node_from):
        if not (os.path.isfile(place) and os.access(place, os.X_OK)):
            continue
        major = node_major(place)
        if major is not None and major >= floor:
            return place, seen
        seen.append((place, major))
    return None, seen


# on a paired server, whose agents run only on the Node it downloaded (node_from, with server): that Node not
# there yet, its download failed (the server's operator fills in the reason, lanes.py), and the
# Node there that does not run. NODE_SERVER in the last two is the server's name, filled in the same
# way (server_words). Which words a refusal gets is chosen by the server flag alone, never by node_from,
# which the Mac's operator passes too, so no Mac card gets a server's words
NODE_NOT_DOWNLOADED = "Node 22 is not downloaded yet."
NODE_FAILED = "Node 22 could not be downloaded on %s: %s."
NODE_DOES_NOT_RUN = "The Node 22 Facilitator downloaded on %s does not run there (%s), so no agent can start on %s."
NODE_SERVER = "this server"
# on the Mac, whose agents run on the copy of Node the app put in the operator folder (node_from): the
# copy not there (the operator waits for it and starts nothing, lanes.py, so this is only said to a
# caller that asks anyway), and the copy there that does not run
NODE_NOT_PLACED = "Facilitator's copy of Node 22 is not in place yet."
NODE_COPY_DOES_NOT_RUN = "Facilitator's copy of Node 22 does not run (%s), so no agent can start."


def _server_node(seen):
    """The refusal for no Node on a paired server: not downloaded yet, or, when
    the downloaded one is there, why it does not run (it gave no version, or an
    older one than it should)."""
    if not seen:
        return NODE_NOT_DOWNLOADED
    major = seen[0][1]
    why = "it did not say its version" if major is None else "it says it is Node %d" % major
    return NODE_DOES_NOT_RUN % (NODE_SERVER, why, NODE_SERVER)


def _mac_node(seen):
    """The refusal for no Node on the Mac's own copy (node_from): not in place,
    or in place and not running (it gave no version, or an older one than it
    should)."""
    if not seen:
        return NODE_NOT_PLACED
    major = seen[0][1]
    return NODE_COPY_DOES_NOT_RUN % ("it did not say its version" if major is None else "it says it is Node %d" % major)


def _no_node(label, floor, seen, several=False):
    """The refusal for no Node new enough where only the node named in
    FACILITATOR_NODE is used (tests and live runs). several: label names more
    than one agent."""
    majors = [m for _, m in seen if m is not None]
    if majors:
        found = "the node named in FACILITATOR_NODE is Node %s" % max(majors)
    elif seen:
        found = "the node at %s did not say its version" % seen[0][0]
    else:
        found = "no node is found where FACILITATOR_NODE points"
    return "%s %s Node %s or newer, and %s." % (label, "need" if several else "needs", floor, found)


# ---- the installed package ------------------------------------------------------------

def copy_of(label):
    """How a message names Facilitator's own copy of an agent."""
    return "Facilitator's copy of %s" % label


def platform_names():
    """This system and chip as npm's packages name them, such as darwin-arm64;
    on Linux the musl build too."""
    system, chip = machine()
    name = "%s-%s" % (system, chip)
    return [name, name + "-musl"] if system == "linux" else [name]


def machine():
    """(system, chip) as npm names them: darwin or linux, arm64 or x64."""
    system = PLATFORMS.get(sys.platform) or sys.platform
    chip = os.uname().machine
    return system, CHIPS.get(chip, chip)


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


def installed(name, entry, environ=None, base=None, folder=None, older=False):
    """The folder the entry's package is installed in, or None: the operator
    folder's agents/<name>/<pin> for the pinned lockfile, when its stamp says so
    and it holds the program. Nowhere else (see the top of this file). With older,
    when that copy is not there, the newest older copy that is fully installed (a
    pin the lockfile has moved past, its stamp saying so), which an agent may
    start on while the new copy downloads or after its download failed. None for an
    entry with no package (the person's own program is never installed)."""
    if not entry.get("package"):
        return None
    program = entry["program"]
    wanted = lock_sha256(Path(base or HERE) / entry["package"])
    if folder is not None and wanted is not None:
        mine = pin_folder(name, folder, wanted)
        if (mine / program).is_file() and _stamp(mine) == wanted:
            return mine
        if older:
            return _older(name, folder, mine, program)
    return None


def _older(name, folder, skip, program):
    """The newest install of the agent in the operator folder other than skip's whose stamp says
    it is whole (the full SHA-256 of the lockfile it came from, which its folder is named by) and
    that holds the program, by when its stamp was written; None when there is none."""
    made, found = 0, None
    for child in sorted((Path(folder) / "agents" / name).glob("*")):
        try:
            stamp = _stamp(child)
            if PIN_NAME.fullmatch(child.name) and child != skip and not child.is_symlink() and stamp \
                    and len(stamp) == 64 and stamp.startswith(child.name) and (child / program).is_file():
                when = (child / STAMP).stat().st_mtime
                if found is None or when > made:
                    made, found = when, child
        except OSError:
            continue
    return found


def install(name, entry, folder, base=None, stall=fetch.STALL_SECONDS, progress=None):
    """Install the entry's pinned package into the operator folder's
    agents/<name>/<pin> (fetch.py: no npm, no Node), and return that folder. One
    install at a time: a second waits for the first, then finds its work done.
    progress, when given, is called with the bytes downloaded so far
    (fetch.install_pin). stall is how long a download may go with no bytes
    arriving before it is given up; the whole download has no time limit.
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
        raise AgentUnavailable("%s cannot be downloaded: %s cannot be written (%s)."
                               % (copy_of(label), room, problem.strerror or type(problem).__name__), "install",
                               why=fetch.disk_full(problem))
    try:
        ends = time.monotonic() + INSTALL_SECONDS + 60
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() > ends:
                    raise AgentUnavailable("%s cannot be downloaded now: another download is still running." % copy_of(label),
                                           "install")
                time.sleep(0.2)
        if (target / entry["program"]).is_file() and _stamp(target) == wanted:
            return target       # installed by a start that held the lock first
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
            raise AgentUnavailable("%s cannot be downloaded: its package files could not be copied (%s)."
                                   % (copy_of(label), problem.strerror or type(problem).__name__), "install",
                                   why=fetch.disk_full(problem))
        try:
            if progress is None:
                fetch.install_pin(source, target, machine(), stall=stall)
            else:
                fetch.install_pin(source, target, machine(), stall=stall, progress=progress)
        except fetch.FetchError as problem:
            raise AgentUnavailable("%s could not be downloaded: %s." % (copy_of(label), problem), "install",
                                   why=getattr(problem, "why", None))
        if not (target / entry["program"]).is_file():
            raise AgentUnavailable("%s was downloaded, but %s is missing from it." % (copy_of(label), entry["program"]),
                                   "install")
        try:
            _private_write(target / STAMP, wanted + "\n")
        except OSError as problem:
            # no agent starts from a folder with no stamp, so the next start may install into it again
            raise AgentUnavailable("%s was downloaded, but the stamp saying so could not be written (%s)."
                                   % (copy_of(label), problem.strerror or type(problem).__name__), "install",
                                   why=fetch.disk_full(problem))
        return target
    finally:
        os.close(lock)


def tidy(name, entry, folder, keep=(), base=None):
    """Remove the operator folder's installs of the entry's package
    (agents/<name>/<pin>) that are not of the pinned lockfile now and are not
    in keep, the folders the operator's agents use. Nothing is removed when the
    lockfile cannot be read, and nothing while an install runs (it holds the
    lock, which this takes too). It also removes, whatever the entry, the npm-cache
    and npm-logs folders that installs made with npm left in agents/. Returns the
    pin folders removed."""
    wanted = lock_sha256(Path(base or HERE) / entry["package"])
    room = Path(folder) / "agents"
    for old in OLD_NPM_FOLDERS:
        if (room / old).is_dir() and not (room / old).is_symlink():
            shutil.rmtree(str(room / old), ignore_errors=True)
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


def download_size(entry, base=None):
    """The bytes an install of the entry's pinned package is to download here
    (fetch.pin_size), or None when that cannot be told."""
    return fetch.pin_size(Path(base or HERE) / entry["package"], machine())


# ---- what the operator downloads ahead, as the board is told it ---------------------------

WHYS = ("network", "server", "checksum", "disk", "other")


class Downloads:
    """The copies the operator downloads ahead for the agents it starts
    (lanes.Lanes.finish_installs), as each of its polls tells the board
    (agent_operator.py), whose pages cover the board while they run: one run at
    a time, numbered from 1; the copies the run found missing, in the order they
    are downloaded, each waiting, downloading, ready or failed, with the bytes
    it is to bring (None when that cannot be told, fetch.pin_size) and has
    brought; the copy downloading now; and how the run ended, ready or failed,
    with the first copy that failed and why (WHYS: fetch.FetchError's kinds, and
    "other"). A copy's bytes never go past what it is to bring: one that brings
    more than it said is to bring as much as it brought. A copy of an agent that
    has an older working copy on disk is quiet (start): it is downloaded like the
    rest, but a run's report leaves it out, so the pages never cover the board for
    an update and never hear of its failure, and no start waits for it (brings): a
    start runs on the older copy (standing). A quiet copy whose download failed is
    downloaded again later (retry). Each run is told with by,
    this operator's own mark, new at each start, so a page can tell a run of an
    operator that replaced this one from a run of this one with the same number.
    Thread-safe."""

    def __init__(self):
        self._lock = threading.Lock()
        self._by = secrets.token_hex(8)     # this operator's own: its runs are numbered from 1 again
        self._runs = 0
        self._items = []        # [{agent, state, done, total, why}]
        self._state = None      # None before the first run; running, ready or failed

    def start(self, names, quiet=()):
        """A new run of these copies, all waiting; its number. quiet: those of them
        that have an older working copy on disk."""
        with self._lock:
            self._runs += 1
            self._items = [{"agent": n, "state": "waiting", "done": 0, "total": None, "why": None,
                            "quiet": n in quiet} for n in names]
            self._state = "running"
            return self._runs

    def retry(self, names):
        """These quiet copies, whose download failed, wait to be downloaded again. The run, its
        number and how it stands are left as they are, and so are the other copies, a first
        download that failed included: nothing is told to the board."""
        with self._lock:
            for item in self._items:
                if item["quiet"] and item["agent"] in names:
                    item.update(state="waiting", done=0, total=None, why=None)

    def _of(self, name):
        return next((i for i in self._items if i["agent"] == name), None)

    def sized(self, name, total):
        """The bytes the copy is to bring, or None when that cannot be told."""
        with self._lock:
            item = self._of(name)
            if item is not None:
                item["total"] = total if isinstance(total, int) and total >= 0 else None
                if item["total"] is not None and item["done"] > item["total"]:
                    item["total"] = item["done"]

    def begin(self, name):
        with self._lock:
            item = self._of(name)
            if item is not None:
                item["state"] = "downloading"

    def moved(self, name, done):
        """The bytes the copy has brought so far."""
        with self._lock:
            item = self._of(name)
            if item is not None and isinstance(done, int) and done >= item["done"]:
                item["done"] = done
                if item["total"] is not None and done > item["total"]:
                    item["total"] = done

    def ready(self, name):
        with self._lock:
            item = self._of(name)
            if item is not None:
                item["state"], item["why"] = "ready", None
                if item["total"] is not None:
                    item["done"] = item["total"]

    def failed(self, name, why=None):
        with self._lock:
            item = self._of(name)
            if item is not None:
                item["state"], item["why"] = "failed", why if why in WHYS else "other"

    def end(self):
        """The run is over: failed when a copy failed, else ready."""
        with self._lock:
            self._end()

    def _end(self):
        if self._state is not None:
            self._state = "failed" if any(i["state"] == "failed" for i in self._items) else "ready"

    def settle(self, run, names):
        """Run number run, which failed, finds these failed copies there after all
        (a start installed them): each is ready, and the run ends ready once none
        is left failed. Nothing changes once another run has started."""
        with self._lock:
            if run != self._runs or self._state != "failed":
                return
            for item in self._items:
                if item["agent"] in names and item["state"] == "failed":
                    item["state"], item["why"] = "ready", None
                    if item["total"] is not None:
                        item["done"] = item["total"]
            self._end()

    def running(self):
        with self._lock:
            return self._state == "running"

    def brings(self, name=None):
        """Whether the run that runs now is still to bring this copy (any copy,
        for None) that a start has to wait for: it is waiting or downloading, and
        is not quiet."""
        with self._lock:
            return self._state == "running" and any(
                i["state"] in ("waiting", "downloading") and not i["quiet"] and name in (None, i["agent"])
                for i in self._items)

    def standing(self):
        """The agents whose copy for the current pin is quiet in the last run, so a
        start runs on the older copy while it is not installed (launch_from), and
        tidy keeps that one."""
        with self._lock:
            return {i["agent"] for i in self._items if i["quiet"]}

    def report(self):
        """The last run as a poll tells the board: {by, run, state, now, items:
        [{agent, state}], done, total} and, for a run that failed, failed and why; None
        before the first run. A quiet copy (an update) is never told: not while it
        downloads, and not when it fails, so an update is never a run the pages cover the
        board for, nor a failed run; the agents stay on the older copy, and the copy is
        downloaded again later (Lanes.retry_updates). A run with nothing else is None. done and
        total are bytes across the copies told, total None while any one's cannot be told."""
        with self._lock:
            shown = [i for i in self._items if not i["quiet"]]
            if self._state is None or not shown:
                return None
            totals = [i["total"] for i in shown]
            first = next((i for i in shown if i["state"] == "failed"), None)
            state = "running" if self._state == "running" and any(
                i["state"] in ("waiting", "downloading") for i in shown) else "failed" if first else "ready"
            out = {"by": self._by, "run": self._runs, "state": state,
                   "now": next((i["agent"] for i in shown if i["state"] == "downloading"), None),
                   "items": [{"agent": i["agent"], "state": i["state"]} for i in shown],
                   "done": sum(i["done"] for i in shown),
                   "total": None if any(t is None for t in totals) else sum(totals)}
            if state == "failed":
                out["failed"], out["why"] = first["agent"], first["why"]
            return out


def _private_write(path, text):
    """Written whole, for this account alone."""
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), 0o600)
        f.write(text)
    os.replace(str(tmp), str(path))


# ---- the sign-in ----------------------------------------------------------------------

# how each sign-in reader's answer begins, which sign_in_state reads to say what state the
# sign-in is in; the readers build their sentences from these, so the two cannot drift
CLAUDE_SIGNED_OUT = "Claude Code is not signed in on this machine."
CLAUDE_OTHER_WAY = "Claude Code is signed in with "
CLAUDE_UNREAD = "Claude Code's sign-in could not be read"
CODEX_SIGNED_OUT = "Codex is not signed in on this machine."
CODEX_API_KEY = "Codex is signed in with an API key"
CODEX_OTHER_WAY = "Codex is signed in another way"
CODEX_UNREAD = "Codex's sign-in could not be read"
# the states: signed in the one way allowed, signed out, signed in with an API key (Codex says
# so by name), signed in some other way, and not read
SIGN_IN_STATES = (("ok", None), ("signed-out", (CLAUDE_SIGNED_OUT, CODEX_SIGNED_OUT)),
                  ("api-key", (CODEX_API_KEY,)), ("other-way", (CLAUDE_OTHER_WAY, CODEX_OTHER_WAY)),
                  ("unread", (CLAUDE_UNREAD, CODEX_UNREAD)))
# the words each agent is signed in with, run as Facilitator's own copy of it
LOGIN_WORDS = {"claude": ("auth", "login"), "codex": ("login",)}


def claude_code(entry, folder):
    """Claude Code inside the installed package, or None when it is not there."""
    for platform in platform_names():
        path = Path(folder) / entry["claude_code"].format(platform=platform)
        if path.is_file() and os.access(str(path), os.X_OK):
            return path
    return None


def signed_in_claude(entry, folder, environ=None, base=None):
    """Facilitator's own pinned Claude Code and why it may not run, as (program, why): the
    program is None when that copy is not installed (why says so), and why is None when it
    is signed in with a Claude plan (read_sign_in). Used by the explanation of a blocked step."""
    where = installed("claude", entry, environ=environ, base=base, folder=folder)
    program = claude_code(entry, where) if where is not None else None
    if program is None:
        return None, "Facilitator's Claude Code is not installed."
    return program, read_sign_in(program, environ)


def _kept_yes(key):
    """Whether a yes was read from the program at key less than SIGN_IN_KEPT seconds ago."""
    with _signed_in_lock:
        kept = _signed_in.get(key)
        return kept is not None and time.monotonic() - kept[0] < SIGN_IN_KEPT


def _keep_yes(key, why):
    """Keep an answer of yes (why None) for SIGN_IN_KEPT seconds. Any other answer is
    dropped: a person who signs in right after a refusal is believed at the next start."""
    with _signed_in_lock:
        if why is None:
            _signed_in[key] = (time.monotonic(), None)
        else:
            _signed_in.pop(key, None)


# What sends Claude Code's requests somewhere other than its entry's server, from its docs (code.claude.com/docs/en/
# env-vars, settings and managed-settings, read 2026-11-24). The operator passes the agent's program none of these
# (acp.KEEP), so only an env block in Claude Code's own settings files sets them (claude_settings_envs):
# ANTHROPIC_BASE_URL names another server; a proxy, or another provider (CLAUDE_CODE_USE_BEDROCK, _VERTEX, _FOUNDRY,
# _MANTLE, _ANTHROPIC_AWS, _ANTHROPIC_GOOGLE_CLOUD and any later one), leaves the server unknown
CLAUDE_BASE_URL = "ANTHROPIC_BASE_URL"
CLAUDE_PROXIES = ("HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY")     # in capitals or not
CLAUDE_PROVIDER = "CLAUDE_CODE_USE_"
CLAUDE_NO_PROVIDER = ("CLAUDE_CODE_USE_POWERSHELL_TOOL",)       # the one such name that picks no provider
# the system folders of the managed settings file and its managed-settings.d drop-ins (a Mac's, then Linux's), and
# the Mac's folder of managed preferences, where a configuration profile for the domain com.anthropic.claudecode is
CLAUDE_MANAGED = ("/Library/Application Support/ClaudeCode", "/etc/claude-code")
CLAUDE_PROFILES = "/Library/Managed Preferences"
CLAUDE_PROFILE = "com.anthropic.claudecode.plist"


def own_servers(entry, environ=None, folder=None):
    """The servers, each (host, port), an agent's requests may go to, for the check that the network is back after
    a turn failed on a dropped one (lanes.py, Orchestrator._network_back): the entry's server, and for Claude Code
    (server_settings "claude") each one an ANTHROPIC_BASE_URL in its settings files names, since which file it
    takes the address from is not told; the network is back once any of them answers. () when they cannot be
    known: an entry with no server, or settings that send the requests through a proxy, to another provider, or
    to an address that names no server. The failure is then an ordinary one, never a wait on a server the agent
    does not use. environ is the operator's environment (its HOME is the agent's), folder the project's."""
    server = entry.get("server")
    if not server:
        return ()
    found = [tuple(server)]
    if entry.get("server_settings") == "codex":
        return codex_servers(found, environ)
    if entry.get("server_settings") != "claude":
        return tuple(found)
    for env in claude_settings_envs(environ, folder):
        for name, value in env.items():
            name, value = str(name).upper(), "" if value is None else str(value).strip()
            if not value:
                continue
            if name in CLAUDE_PROXIES or (name.startswith(CLAUDE_PROVIDER) and name not in CLAUDE_NO_PROVIDER):
                return ()
            if name == CLAUDE_BASE_URL:
                named = _server_of(value)
                if named is None:
                    return ()
                if named not in found:
                    found.append(named)
    return tuple(found)


def codex_servers(found, environ=None):
    """The servers for Codex signed in with ChatGPT: found (the entry's, chatgpt.com), unless Codex's own user
    config, $CODEX_HOME/config.toml (default ~/.codex, under the operator's environment), changes the address
    (Codex ignores these keys in a project's .codex/config.toml): openai_base_url names that server only (an
    empty one is unset, as Codex reads it), a model_provider other than "openai" or any profile means a gateway
    or another provider whose address is not known here, so (); a [model_providers.<id>] table's base_url is
    not read, since Codex's built-in providers each take it differently. Only the top-level keys before the
    first [table] are read, one line each; a file that is not there or cannot be read gives found. Nothing
    else of Codex's is read: never its sign-in file."""
    source = os.environ if environ is None else environ
    home = source.get("CODEX_HOME") or str(Path(source.get("HOME") or os.path.expanduser("~")) / ".codex")
    try:
        with open(str(Path(home) / "config.toml"), encoding="utf-8") as f:
            lines = f.read().splitlines()
    except (OSError, ValueError):
        return tuple(found)
    keys = {}
    for line in lines:
        line = line.strip()
        if line.startswith("["):
            break
        name, equals, value = line.partition("=")
        name = name.strip().strip("\"'")
        if not equals or name not in ("openai_base_url", "model_provider", "profile"):
            continue
        value = value.strip()
        if value[:1] in ("\"", "'"):
            end = value.find(value[0], 1)
            value = value[1:end] if end > 0 else ""
        else:
            value = value.split("#")[0].strip()
        keys[name] = value
    if "profile" in keys or keys.get("model_provider", "openai") != "openai":
        return ()
    if keys.get("openai_base_url"):
        named = _server_of(keys["openai_base_url"])
        return (named,) if named is not None else ()
    return tuple(found)


def _server_of(address):
    """(host, port) of a URL, the scheme's port when it names none; None when it names no host, or a scheme
    other than http and https."""
    try:
        parts = urllib.parse.urlsplit(address)
        port = parts.port or {"https": 443, "http": 80}.get(parts.scheme.lower())
    except ValueError:
        return None
    return (parts.hostname, port) if parts.hostname and port else None


def claude_settings_envs(environ=None, folder=None):
    """The env blocks of Claude Code's own settings files that are there and can be read, as its docs give them
    (code.claude.com/docs/en/settings and managed-settings): the user's ~/.claude/settings.json, under the HOME
    the agent is started with; the project folder's .claude/settings.json and .claude/settings.local.json, and
    the local one at the root of the git repository the folder is in (of the main checkout, for a worktree);
    the managed settings file and its managed-settings.d drop-ins; and, on a Mac, a configuration profile's.
    A file that is not there, cannot be read, or holds no env object is left out."""
    source = os.environ if environ is None else environ
    home = source.get("HOME") or os.path.expanduser("~")
    files = [Path(home) / ".claude" / "settings.json"]
    if folder is not None:
        project = Path(folder)
        files += [project / ".claude" / "settings.json", project / ".claude" / "settings.local.json"]
        root = _repository_root(project)
        if root is not None and root != project:
            files.append(root / ".claude" / "settings.local.json")
    for managed in CLAUDE_MANAGED:
        files.append(Path(managed) / "managed-settings.json")
        try:
            files += sorted(one for one in Path(managed, "managed-settings.d").glob("*.json")
                            if not one.name.startswith("."))
        except OSError:
            pass
    envs = []
    for path in files:
        try:
            with open(str(path), encoding="utf-8") as f:
                said = json.load(f)
        except (OSError, ValueError):
            continue
        if isinstance(said, dict) and isinstance(said.get("env"), dict):
            envs.append(said["env"])
    user = source.get("USER")
    for path in [Path(CLAUDE_PROFILES) / CLAUDE_PROFILE] + ([Path(CLAUDE_PROFILES) / user / CLAUDE_PROFILE] if user
                                                             else []):
        try:
            with open(str(path), "rb") as f:
                said = plistlib.load(f)
        except Exception:       # not there, or not a plist: plistlib's errors are of several kinds
            continue
        if isinstance(said, dict) and isinstance(said.get("env"), dict):
            envs.append(said["env"])
    return envs


def _repository_root(folder):
    """The root of the git repository folder is in, the main checkout's for a worktree (whose .git file names
    <main>/.git/worktrees/<name>); None outside one."""
    for place in [folder] + list(folder.parents):
        mark = place / ".git"
        if mark.is_dir():
            return place
        if mark.is_file():
            try:
                with open(str(mark), encoding="utf-8") as f:
                    line = f.readline().strip()
            except (OSError, ValueError):
                return place
            if line.startswith("gitdir:"):
                gitdir = Path(line[len("gitdir:"):].strip())
                gitdir = gitdir if gitdir.is_absolute() else place / gitdir
                if gitdir.parent.name == "worktrees" and gitdir.parent.parent.name == ".git":
                    return gitdir.parent.parent.parent
            return place
    return None


def read_sign_in(program, environ=None, seconds=SIGN_IN_SECONDS):
    """Why Claude Code at program may not start an agent, in plain words, or None
    when it is signed in with a Claude plan. Its docs say of auth status: "Exits
    with code 0 if logged in, 1 if not." An answer of yes is kept for SIGN_IN_KEPT
    seconds; any other answer is asked again at the next call (_kept_yes)."""
    key = str(program)
    if _kept_yes(key):
        return None
    why = _ask_sign_in(key, environ, seconds)
    _keep_yes(key, why)
    return why


def _ask_sign_in(program, environ, seconds):
    try:
        done = subprocess.run([program, "auth", "status", "--json"], env=acp.clean_environment(None, environ),
                              cwd=os.path.dirname(program), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=seconds, start_new_session=True)
    except subprocess.TimeoutExpired:
        return CLAUDE_UNREAD + ": it did not answer within %d seconds." % seconds
    except OSError as problem:
        return CLAUDE_UNREAD + ": it did not start (%s)." % (problem.strerror or type(problem).__name__)
    try:
        said = json.loads(done.stdout.decode("utf-8", "replace"))
    except ValueError:
        said = None
    if done.returncode == 1 or (isinstance(said, dict) and said.get("loggedIn") is False):
        return CLAUDE_SIGNED_OUT + " " + CLAUDE_FIX
    if done.returncode != 0 or not isinstance(said, dict) or said.get("loggedIn") is not True:
        return CLAUDE_UNREAD + ": its answer was not one it gives."
    method = said.get("authMethod")
    if method != "claude.ai":
        return ((CLAUDE_OTHER_WAY + "%s, not a Claude plan, and Facilitator never uses API keys. ")
                % (json.dumps(str(method)[:40]) if method else "no named method")) + CLAUDE_FIX
    return None


def codex_native(entry, folder):
    """Codex's own program inside the installed package, or None when it is not
    there and runnable."""
    for platform in platform_names():
        triple = TRIPLES.get(platform)
        if triple is None:
            continue
        path = Path(folder) / entry["codex_native"].format(platform=platform, triple=triple)
        if path.is_file() and os.access(str(path), os.X_OK):
            return path
    return None


def read_codex_sign_in(program, environ=None, seconds=SIGN_IN_SECONDS):
    """Why Codex, its own program at program, may not start an agent, in plain
    words, or None when it is signed in with ChatGPT. An answer of yes is kept for
    SIGN_IN_KEPT seconds; any other answer is asked again at the next call."""
    key = str(program)
    if _kept_yes(key):
        return None
    why = _ask_codex_sign_in(key, environ, seconds)
    _keep_yes(key, why)
    return why


def _ask_codex_sign_in(program, environ, seconds):
    try:
        done = subprocess.run([program, "login", "status"], env=acp.clean_environment(None, environ),
                              cwd=os.path.dirname(program), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, timeout=seconds, start_new_session=True)
    except subprocess.TimeoutExpired:
        return CODEX_UNREAD + ": it did not answer within %d seconds." % seconds
    except OSError as problem:
        return CODEX_UNREAD + ": it did not start (%s)." % (problem.strerror or type(problem).__name__)
    lines = [" ".join(line.split()) for raw in (done.stderr, done.stdout)
             for line in raw.decode("utf-8", "replace").splitlines()]
    lines = [line for line in lines if line]
    if done.returncode == 0 and CODEX_SIGNED_IN in lines:
        return None
    if any(line.startswith("API key configured") for line in lines):
        return CODEX_API_KEY + ", not ChatGPT, and Facilitator never uses API keys. " + CODEX_FIX
    said = next((line for line in lines if line.startswith("Logged in using ")
                 and not line.startswith(CODEX_SIGNED_IN)), None)
    if done.returncode == 0 and said is not None:
        return (CODEX_OTHER_WAY + " (%s), not with ChatGPT. " % json.dumps(said[len("Logged in using "):][:40])
                + CODEX_FIX)
    if "Not logged in" in lines or (done.returncode != 0 and not any(
            line.startswith("Error checking login status") for line in lines)):
        return CODEX_SIGNED_OUT + " " + CODEX_FIX
    return CODEX_UNREAD + ": its answer was not one it gives."


def sign_in_state(why):
    """The state of a sign-in from a reader's answer (read_sign_in or read_codex_sign_in): "ok"
    when it is None, else "signed-out", "api-key", "other-way" or "unread", by how the answer
    begins; a sentence none of them begins is "unread", never "ok"."""
    if why is None:
        return "ok"
    for state, openings in SIGN_IN_STATES[1:]:
        if why.startswith(openings):
            return state
    return "unread"


# the sign-in refusals' fixes. On the Mac the person signs in from the app: Settings, under
# Agents, has a Sign in button on each agent's row. The _TERMINAL words are the
# same fix for setup run in Terminal (agent_operator.unsigned), where there is no Settings.
# A paired server's operator words them again for a card (server_words): the person signs in
# on that server, not on the Mac the card is read on, with no Settings there, and with
# Facilitator's own copy, named by its path, since that copy is on no PATH there and the person
# may have no claude or codex of their own on it
CLAUDE_FIX = "Sign in with a Claude plan in Settings, under Agents."
CODEX_FIX = "Sign in with ChatGPT in Settings, under Agents."
CLAUDE_FIX_TERMINAL = "Sign in with a Claude plan: run claude auth login."
CODEX_FIX_TERMINAL = "Sign in with ChatGPT: run codex login."
CLAUDE_FIX_ON = "Log in to %s and sign in there with a Claude plan: run %s auth login."
CODEX_FIX_ON = "Log in to %s and sign in there with ChatGPT: run %s login."
HERE_WORDS = "on this machine"


def typed_path(path):
    """A program's path as the person types it in a shell on that machine: ~
    for this account's home, and quoted where the shell would read it otherwise."""
    text = str(path)
    home = os.path.expanduser("~").rstrip("/")
    if home and text.startswith(home + "/"):
        return "~/" + shlex.quote(text[len(home) + 1:])
    return shlex.quote(text)


def server_words(text, name, programs=None):
    """A refusal's words as a paired server's card says them, name being the
    server's name on the board and programs the refusal's (AgentUnavailable):
    "on this machine" names the server, each sign-in's fix says to log in there
    and run Facilitator's copy that refused, by its path, and the server's own
    Node lines name it. Every other word is the Mac's."""
    name = str(name or "").strip() or NODE_SERVER
    programs = programs or {}
    if programs.get("claude"):
        text = text.replace(CLAUDE_FIX, CLAUDE_FIX_ON % (name, typed_path(programs["claude"])))
    if programs.get("codex"):
        text = text.replace(CODEX_FIX, CODEX_FIX_ON % (name, typed_path(programs["codex"])))
    return text.replace(HERE_WORDS, "on " + name).replace(NODE_SERVER, name)


# ---- starting -------------------------------------------------------------------------

def launch(name, table=None, environ=None, base=None, folder=None, node_from=None, server=False):
    """What it takes to start the agent called name: (argv, extra environment).
    folder is the operator's own folder, which an npm package is installed into
    when it is not installed yet; base is where the table's relative paths start
    (this folder by default). Raises AgentUnavailable, with the reason in plain
    words, when the name is not in the table, Node is missing or too old, the
    program is not installed and cannot be, Claude Code is not signed in with a
    Claude plan, or Codex is not signed in with ChatGPT, or the person's own program
    (Gemini's agy) is missing or too old (kind "own")."""
    argv, env, _ = launch_from(name, table, environ, base, folder, node_from=node_from, server=server)
    return argv, env


def launch_from(name, table=None, environ=None, base=None, folder=None, node_from=None, server=False, older=False):
    """launch's (argv, extra environment) and the folder the program is
    started from: the folder its package is installed in, or None for a
    program that is not an npm package. The operator keeps that folder while
    the agent runs, so tidy leaves it alone. node_from: an operator folder, a
    paired server's or the Mac's, whose own Node is the only one used. server:
    node_from is a paired server's, so a refusal for want of Node says so in a
    server's words and not the Mac's. older: when the pinned copy is not
    installed, start on the newest older copy that is (installed) instead of
    installing the new one now. An entry with an own program starts what
    persons_own finds, after own_check, with nothing installed."""
    known = KNOWN if table is None else table
    entry = known.get(name) if isinstance(name, str) else None
    if not isinstance(entry, dict):
        raise AgentUnavailable("this operator does not know an agent called %r" % (name,))
    label = entry.get("label") or name
    argv, extra = [], {}
    node = where = None
    if entry.get("node"):
        node, seen = find_node(entry["node"], environ, node_from)
        if node is None and server:
            # never the Mac's words, which name a Node a server never uses
            raise AgentUnavailable(_server_node(seen), "node")
        if node is None and node_from is not None:
            raise AgentUnavailable(_mac_node(seen), "node")
        if node is None:
            raise AgentUnavailable(_no_node(label, entry["node"], seen), "node")
        argv.append(node)
    if entry.get("package"):
        where = installed(name, entry, environ, base, folder, older)
        if where is None:
            if folder is None:
                raise AgentUnavailable("%s is not installed here." % label)
            where = install(name, entry, folder, base)
        program = where / entry["program"]
        if entry.get("claude_code"):
            claude = claude_code(entry, where)
            if claude is None:
                raise AgentUnavailable("%s is installed, but its own copy of Claude Code for %s is missing from it."
                                       % (label, " or ".join(platform_names())))
            why = read_sign_in(claude, environ)
            if why is not None:
                raise AgentUnavailable(why, "sign-in", {"claude": str(claude)})
        if entry.get("codex_native"):
            codex = codex_native(entry, where)
            if codex is None:
                raise AgentUnavailable("%s is installed, but its own Codex program for %s is missing from it."
                                       % (label, " or ".join(platform_names())))
            why = read_codex_sign_in(codex, environ)
            if why is not None:
                raise AgentUnavailable(why, "sign-in", {"codex": str(codex)})
            # codex-acp starts process.execPath with codex.js unless CODEX_PATH names the program;
            # the two MANAGED variables are the ones bin/codex.js itself sets for an npm install.
            # Never from the environment.
            extra.update({"CODEX_PATH": str(codex), "CODEX_MANAGED_BY_NPM": "1",
                          "CODEX_MANAGED_PACKAGE_ROOT": str(where / entry.get("codex_package", "node_modules/@openai/codex"))})
    elif entry.get("own"):
        # the person's own program, started as it is: no Node, no install, no sign-in read (the program
        # says a missing sign-in itself, when a session opens)
        state, found, version = own_check(entry, environ)
        if state != "found":
            raise AgentUnavailable(own_refusal(entry, state, version), "own")
        program = found
    else:
        program = Path(entry["program"])
        if not program.is_absolute():
            program = Path(base or HERE) / program
        if not program.exists():
            raise AgentUnavailable("%s is not installed here: %s is missing." % (label, program))
    argv.append(str(program))
    argv.extend(entry.get("args") or [])
    return argv, dict(entry.get("env") or {}, **extra), where


NEITHER = "Neither %s nor %s can start on this machine. One of them is enough:"
NEITHER_REASON = "- %s"


def chosen(folder):
    """The person's answers from setup, one bool for every name in CHOICE, or None
    when this operator folder has none (a board set up before setup asked, or an
    unreadable or odd record). The record must hold a bool for every name in
    REQUIRED; a name in CHOICE outside it (Gemini) is its bool when the record
    holds one, else False, so an old two-key record is read as it always was."""
    if folder is None:
        return None
    try:
        said = json.loads((Path(folder) / "agents" / CHOSEN_FILE).read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(said, dict) or not all(isinstance(said.get(n), bool) for n in REQUIRED):
        return None
    return {n: said[n] if isinstance(said.get(n), bool) else False for n in CHOICE}


def write_chosen(folder, answers):
    """Record the answers whole, for this account alone (mode 600): every name in
    CHOICE, a name outside REQUIRED as no when answers lack it. While Gemini is
    out of CHOICE the file is exactly the two keys it always was."""
    room = Path(folder) / "agents"
    room.mkdir(mode=0o700, parents=True, exist_ok=True)
    said = {n: bool(answers[n]) if n in REQUIRED else bool(answers.get(n)) for n in CHOICE}
    _private_write(room / CHOSEN_FILE, json.dumps(said, sort_keys=True) + "\n")


def unanswered(known):
    """The agents a board with no recorded answers may start, in order: every
    required one in the table, Claude Code first, which installs when a start
    needs it, as the operator did before setup asked. An optional agent (Gemini)
    is never tried by a board that was not asked. Only a board where detect found
    no agent the person is signed in to, or could not tell yet, is left to this."""
    return [name for name in CHOICE if name in known and name in REQUIRED]


def used_before(folder):
    """Whether this operator folder has run agents before: the record of them
    (agents.json) or a pin folder from an earlier install is there. Only such a
    board, set up before setup asked, is told by detect which agents its person
    uses; one that never ran an agent has nothing to go by."""
    room = Path(folder) / "agents"
    if (Path(folder) / "agents.json").is_file():
        return True
    try:
        return any(PIN_NAME.fullmatch(pin.name) and pin.is_dir() for kind in room.iterdir() if kind.is_dir()
                   for pin in kind.iterdir())
    except OSError:
        return False


PERSON_PLACES = ("~/.local/bin", "/opt/homebrew/bin", "/usr/local/bin")     # besides PATH, which the app fixes short
OWN_SECONDS = 15            # the longest `agy --version` may take
# used only for the version read: Google's troubleshooting page names this variable as the way to keep agy's
# self-updater from starting, and a version read should change nothing
OWN_ENV = {"AGY_CLI_DISABLE_AUTO_UPDATE": "true"}
# every word below is a DRAFT, not yet approved; {name} is the agent's name (GEMINI_NAME) and {floor} the
# oldest version (GEMINI_FLOOR)
OWN_MISSING = ("{name} is not installed on this Mac. Install it from antigravity.google/docs/install, "
               "then send a new message on the card.")
OWN_OLD = ("{name} on this Mac is version {found}, and Facilitator needs {floor} or newer. "
           "Run agy update in Terminal, then send a new message on the card.")
OWN_SILENT = ("{name} on this Mac did not say its version. "
              "Run agy update in Terminal, then send a new message on the card.")


def persons_own(name, environ=None):
    """The person's own installed program for the agent: the first runnable one on
    PATH, then in PERSON_PLACES, or None. For claude and codex it is only ever
    asked for a status, never started as an agent; for an entry with an own
    program (agy for Gemini) it is the program launch_from starts."""
    env = os.environ if environ is None else environ
    home = env.get("HOME") or os.path.expanduser("~")
    folders = [f for f in (env.get("PATH") or "").split(os.pathsep) if f]
    folders += [home + f[1:] if f.startswith("~") else f for f in PERSON_PLACES]
    for folder in folders:
        path = os.path.join(folder, name)
        if os.path.isfile(path) and os.access(path, os.X_OK):
            return Path(path)
    return None


def own_version(program, environ=None):
    """The version the person's own program says it is, as a tuple of ints (the
    first dotted number in what `program --version` prints), or None for no
    answer, a non-zero exit, a time-out or no number. Google's docs do not show
    what agy prints, so any version number is read. The program is asked in the
    clean environment with OWN_ENV added, for at most OWN_SECONDS."""
    try:
        done = subprocess.run([str(program), "--version"], env=acp.clean_environment(OWN_ENV, environ),
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              timeout=OWN_SECONDS, start_new_session=True)
    except (subprocess.TimeoutExpired, OSError):
        return None
    if done.returncode != 0:
        return None
    found = re.search(r"\d+(?:\.\d+)+", done.stdout.decode("utf-8", "replace"))
    return tuple(int(part) for part in found.group(0).split(".")) if found else None


def _dotted(text):
    return tuple(int(part) for part in str(text).split("."))


def own_check(entry, environ=None):
    """(state, program, version) for an entry with an own program: "missing"
    when the person has none (persons_own), "silent" when it does not say its
    version, "old" when that is below the entry's own_floor, else "found". The
    program is a path, and the version a tuple of ints, where there is one."""
    program = persons_own(entry["own"], environ)
    if program is None:
        return "missing", None, None
    version = own_version(program, environ)
    if version is None:
        return "silent", program, None
    if entry.get("own_floor") and version < _dotted(entry["own_floor"]):
        return "old", program, version
    return "found", program, version


def own_refusal(entry, state, version=None):
    """The plain sentence for an own program that is missing, silent or old."""
    label = entry.get("label") or entry.get("own")
    if state == "missing":
        return OWN_MISSING.format(name=label)
    if state == "silent":
        return OWN_SILENT.format(name=label)
    return OWN_OLD.format(name=label, found=".".join(str(n) for n in version or ()), floor=entry.get("own_floor"))


OWN_SETUP_MISSING = ("{name} is not installed on this Mac. Install it from antigravity.google/docs/install, "
                     "then run setup again.")
OWN_SETUP_OLD = "{name} on this Mac is too old. Run agy update in Terminal, then run setup again."


def own_setup_line(entry, state):
    """What setup says, in place of the card's words, when the person's own program is
    missing (state "missing") or too old to start (any other state but "found")."""
    label = entry.get("label") or entry.get("own")
    return (OWN_SETUP_MISSING if state == "missing" else OWN_SETUP_OLD).format(name=label)


def sign_in_of(name, entry, environ=None, base=None, folder=None):
    """(found, why) for one agent: whether a program to ask exists, and the
    sign-in reader's answer from it (None when signed in). The question is put to
    Facilitator's own copy when one is installed, else to the person's own program
    (persons_own), which gives the same answer since our copies share their
    sign-in. Nothing is downloaded, only a status is asked, and no sign-in file is
    read. (False, None) when there is no program, or the entry has no way to ask:
    an entry with no package (Gemini's own agy) always answers (False, None), so
    detect and setup never read a Gemini sign-in."""
    if not isinstance(entry, dict) or not entry.get("package") \
            or not (entry.get("claude_code") or entry.get("codex_native")):
        return False, None
    where = installed(name, entry, environ, base, folder)
    reader = read_sign_in if entry.get("claude_code") else read_codex_sign_in
    program = None
    if where is not None:
        program = claude_code(entry, where) if entry.get("claude_code") else codex_native(entry, where)
    program = program or persons_own(name, environ)
    if program is None:
        return False, None
    return True, reader(program, environ)


def detect(table=None, environ=None, base=None, folder=None):
    """For a board set up before setup asked its two questions, which agents the
    person already uses, told by which of them is signed in the one way allowed
    (sign_in_of): an agent with no program to ask counts as not used.
    {"claude": bool, "codex": bool} (and False for each optional name in CHOICE,
    which no program is asked about), or None when nothing can be recorded yet: a
    sign-in could not be read (an answer of "could not be read", not of "not
    signed in"), or the person is signed in to neither, so they are asked about
    nothing and the board keeps trying both (unanswered)."""
    known = KNOWN if table is None else table
    found = {}
    for name in CHOICE:
        if name not in REQUIRED:
            found[name] = False     # an optional agent is never asked about: no program is run for it
            continue
        there, why = sign_in_of(name, known.get(name), environ, base, folder)
        if there and why is not None and UNREAD in why:
            return None
        found[name] = there and why is None
    return found if any(found[n] for n in REQUIRED) else None


def wanted_names(known, folder):
    """The agents to try, in order: those answered yes; every one when there are
    no answers (unanswered)."""
    said = chosen(folder)
    if said is None:
        return unanswered(known)
    return [name for name in CHOICE if name in known and said[name]]


def gemini_trial(folder):
    """The project ids that start on Gemini whatever the board's Agent pick says: the JSON list in
    agents/gemini-trial.json of this operator folder, or an empty list when the file is missing,
    unreadable or not a list of names. Nothing writes the file; a board that has it was given it by hand."""
    if folder is None:
        return []
    try:
        listed = json.loads((Path(folder) / "agents" / "gemini-trial.json").read_text())
    except (OSError, ValueError):
        return []
    if not isinstance(listed, list):
        return []
    return [name for name in listed if isinstance(name, str) and name]


def choose(table=None, environ=None, base=None, folder=None, node_from=None, server=False, older=()):
    """The agent a project gets when none is named: the first of CHOICE in the
    table that can start here (launch_from, which installs it when it is not
    installed yet and reads its sign-in; node_from and server as there). Raises
    AgentUnavailable naming each one's reason, one to a line, when none can;
    when no Node new enough for any of them is found, that one reason, naming
    them all (on a paired server, the one reason its own Node gives). Its kind
    is the reasons' when they are all of one kind. older: the agents that may
    start on an older copy while the pinned one is not installed (launch_from)."""
    known = KNOWN if table is None else table
    reasons = []
    for name in wanted_names(known, folder):
        try:
            launch_from(name, known, environ, base, folder, node_from=node_from, server=server,
                        older=name in older)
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
        _, seen = find_node(floor, environ, node_from)
        if server:
            raise AgentUnavailable(_server_node(seen), "node")
        if node_from is not None:
            raise AgentUnavailable(_mac_node(seen), "node")
        raise AgentUnavailable(_no_node(" and ".join([", ".join(labels[:-1]), labels[-1]]), floor, seen,
                                        several=True), "node")
    programs = {}
    for _, _, refused in reasons:
        programs.update(refused.programs)
    raise AgentUnavailable("\n".join([NEITHER % (", ".join(labels[:-1]), labels[-1])]
                                     + [NEITHER_REASON % refused for _, _, refused in reasons]),
                           kinds.pop() if len(kinds) == 1 else None, programs)

