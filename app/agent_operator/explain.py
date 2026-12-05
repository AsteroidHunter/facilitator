"""The explanation of a step that waits for the person's OK: one short sentence from
Claude Haiku 5.5, run through Facilitator's own pinned Claude Code on the person's Claude
plan sign-in (never an API key). The operator starts it the moment a request arrives and
waits for it up to EXPLAIN_WAIT seconds before the request is posted; a failure of any kind
is no text, and the box shows its buttons alone.

The call is `claude -p` with no tools, no MCP servers, no hooks, no CLAUDE.md, no memory and
no saved session, run in an empty folder of the operator's own with the clean environment
(acp.clean_environment: no keys, no variables of Claude Code's own). The step's record
(steps.py) is given already masked for secrets: this file sends exactly what it is given.
Nothing shortens the answer; `result` from the JSON is used whole.

The person's own Claude Code settings apply to the call, as they do to Facilitator's Claude
agents: `--setting-sources user,project` reads ~/.claude/settings.json under the HOME the operator
runs with (a paired server's own). So a privacy switch set in its env block (DISABLE_TELEMETRY,
DISABLE_ERROR_REPORTING, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, as code.claude.com/docs/en/data-usage
gives them) turns off what this call would otherwise send to Anthropic; Facilitator adds no privacy
setting of its own. The rest of the user settings stays out, by Claude Code's own flags: --safe-mode
(no hooks, plugins, CLAUDE.md, skills or memory, while the env block still applies, which
tests/test_operator_explain_settings.py checks against the pinned program), --strict-mcp-config (no
MCP server), --tools "" (nothing for a permission rule to decide) and --model, which wins over a
`model` setting and an ANTHROPIC_MODEL in the env block. An API
key in that env block is refused before any call: agents.read_sign_in's `claude auth status` reads the
same settings and names the method.

At most MAX_RUNNING calls run at once, a call is killed by its own pid after CALL_SECONDS,
and the same step asked again (or while its call is still running) costs no second call.
The system prompt goes to each call as its own argument (--system-prompt), so calls running
at once share no file. An answer counts only when Claude Haiku 5.5 wrote it (the answer's
modelUsage): a plan or organization that does not offer Haiku may get another model, and
that is no text, as a failure is. A failure's log line names what went wrong, never the command."""

import collections
import hashlib
import json
import os
import signal
import subprocess
import threading
from pathlib import Path

import acp
import agents

HERE = Path(__file__).resolve().parent
PROMPT_FILE = HERE / "explain-prompt.txt"
MODEL = "claude-haiku-5-5"
EXPLAIN_WAIT = 20       # seconds a request waits for its explanation before it is posted without one
CALL_SECONDS = 60       # a call still running after this is killed by its pid
MAX_RUNNING = 2         # calls at once; a third waits for one of them
REMEMBERED = 200        # explanations kept in memory, by step
FOLDER_NAME = "explain"  # inside the operator's folder; the call runs in its empty "empty" folder
FLAGS = ("-p", "--model", MODEL, "--tools", "", "--strict-mcp-config", "--setting-sources", "user,project",
         "--disable-slash-commands", "--safe-mode", "--no-session-persistence", "--output-format", "json")
CUT_LINE = "(The command was cut here; it goes on.)"


def prompt_text(board, path=PROMPT_FILE):
    """The system prompt, with the board's address (127.0.0.1:<port> on this Mac, the lane's
    own address on a server) in place of the file's 127.0.0.1:{port}."""
    return Path(path).read_text(encoding="utf-8").replace("127.0.0.1:{port}", board).strip() + "\n"


def message(step, folder, home):
    """The one message the call gets: the step's tool (left out when it is not known),
    masked command, note and reason, then the project and home folders."""
    lines = ["Tool: %s" % step["tool"]] if step.get("tool") else []
    lines += ["Command:", str(step.get("command") or "")]
    if step.get("cut"):
        lines.append(CUT_LINE)
    if step.get("name"):
        lines.append("Agent's note: %s" % step["name"])
    if step.get("reason"):
        lines.append("Auto mode's reason: %s" % step["reason"])
    lines += ["Project folder: %s" % folder, "Home folder: %s" % home]
    return "\n".join(lines)


def answer_of(out):
    """Claude Code's JSON answer as (text, models). text is None for an error, unreadable
    output or an empty text. models are the models that wrote output for it, from the
    answer's modelUsage (names in the order given; one with no readable count counts as a
    writer), empty when the answer has none."""
    try:
        said = json.loads(out.decode("utf-8", "replace") if isinstance(out, bytes) else out)
    except ValueError:
        return None, []
    if not isinstance(said, dict):
        return None, []
    used = said.get("modelUsage")
    models = [str(name) for name, count in used.items()
              if not (isinstance(count, dict) and count.get("outputTokens") == 0)] if isinstance(used, dict) else []
    if said.get("is_error") or not isinstance(said.get("result"), str):
        return None, models
    return said["result"].strip() or None, models


def from_haiku(models):
    """Whether the answer was written by Claude Haiku 5.5 alone."""
    return bool(models) and all(name == MODEL or name.startswith(MODEL + "[") or name.startswith(MODEL + "-")
                                for name in models)


class Job:
    """One call, started or waiting: wait(seconds) gives its text, or None when it failed or is late."""

    def __init__(self):
        self._done = threading.Event()
        self.text = None

    def finish(self, text):
        self.text = text
        self._done.set()

    def wait(self, seconds=EXPLAIN_WAIT):
        self._done.wait(seconds)
        return self.text if self._done.is_set() else None

    def finished(self):
        """Whether the call is over, with a text or without one (wait gives None for a failure and for a
        call still running alike)."""
        return self._done.is_set()


class Explainer:
    """program: Claude Code's own program (agents.claude_code), or None when it is not there.
    signed_in: asked before each call, gives why Claude Code may not run (None when it is signed
    in with a Claude plan); agents.read_sign_in keeps a yes for a minute.
    folder: the operator's own folder; the call runs in its explain/empty folder.
    board: the address agents reach the board at, in the prompt's facts.
    note: takes one line for the operator's log."""

    def __init__(self, program, folder, board="127.0.0.1:8877", home=None, note=None, signed_in=None,
                 environ=None, seconds=CALL_SECONDS, running=MAX_RUNNING, prompt=PROMPT_FILE):
        self.program = None if program is None else str(program)
        self.folder = Path(folder) / FOLDER_NAME
        self.board = board
        self.home = home or os.path.expanduser("~")
        self._note = note
        self._signed_in = signed_in or (lambda: agents.read_sign_in(self.program, environ))
        self._environ = environ
        self.seconds = seconds
        self.prompt = prompt
        self._slots = threading.BoundedSemaphore(running)
        self._lock = threading.Lock()
        self._kept = collections.OrderedDict()   # key -> text
        self._jobs = {}                          # key -> Job, while its call is not done
        self.killed = []                         # pids of calls killed for taking too long

    def note(self, words):
        if self._note is not None:
            try:
                self._note(words)
            except Exception:
                pass

    def key(self, step, folder):
        parts = [self.prompt_hash(), step.get("tool"), step.get("command"), step.get("cut"), step.get("name"),
                 step.get("reason"), folder]
        return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode("utf-8")).hexdigest()

    def prompt_hash(self):
        try:
            return hashlib.sha256(prompt_text(self.board, self.prompt).encode("utf-8")).hexdigest()[:16]
        except OSError:
            return "none"

    def start(self, step, folder):
        """Start the explanation of step (a record, masked) for a lane working in folder, and
        return its Job at once. A step asked before gives its text with no call."""
        key = self.key(step, folder)
        with self._lock:
            if key in self._kept:
                self._kept.move_to_end(key)
                job = Job()
                job.finish(self._kept[key])
                return job
            if key in self._jobs:
                return self._jobs[key]
            job = self._jobs[key] = Job()
        threading.Thread(target=self._run, args=(job, key, step, folder), name="explain", daemon=True).start()
        return job

    def explain(self, step, folder, seconds=EXPLAIN_WAIT):
        return self.start(step, folder).wait(seconds)

    def _run(self, job, key, step, folder):
        text = None
        try:
            with self._slots:
                text = self._call(step, folder)
        except Exception as problem:
            self.note("explanation failed: %s" % type(problem).__name__)
        finally:
            with self._lock:
                self._jobs.pop(key, None)
                if text is not None:
                    self._kept[key] = text
                    while len(self._kept) > REMEMBERED:
                        self._kept.popitem(last=False)
            job.finish(text)

    def _call(self, step, folder):
        return self._run_model(prompt_text(self.board, self.prompt), message(step, folder, self.home), "explanation")

    def _run_model(self, system, words, what):
        """One call of Claude Code with no tools and no saved session: the system prompt and the one
        message in, the text Claude Haiku 5.5 wrote out, or None. what names the call in the log."""
        if self.program is None:
            return None
        why = self._signed_in()
        if why is not None:
            self.note("%s skipped: Claude Code is not signed in with a Claude plan" % what)
            return None
        empty = self.folder / "empty"
        empty.mkdir(parents=True, exist_ok=True)
        try:
            proc = subprocess.Popen([self.program, *FLAGS, "--system-prompt", system],
                                    env=acp.clean_environment(None, self._environ), cwd=str(empty),
                                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                    start_new_session=True)
        except OSError as problem:
            self.note("%s failed: the program did not start (%s)" % (what, problem.strerror or type(problem).__name__))
            return None
        try:
            out, _ = proc.communicate(words.encode("utf-8"), timeout=self.seconds)
        except subprocess.TimeoutExpired:
            self._kill(proc)
            self.note("%s failed: no answer within %d seconds" % (what, self.seconds))
            return None
        text, models = answer_of(out)
        if text is None:
            self.note("%s failed: no usable answer (exit %s)" % (what, proc.returncode))
            return None
        if not from_haiku(models):
            self.note("%s dropped: the answer came from %s, not %s" % (
                what, ", ".join(name[:60] for name in models[:3]) or "an unnamed model", MODEL))
            return None
        return text

    def _kill(self, proc):
        """End the call by its own pid, and the group it started."""
        self.killed.append(proc.pid)
        for number in (signal.SIGTERM, signal.SIGKILL):
            try:
                os.killpg(proc.pid, number)
            except OSError:
                pass
            try:
                proc.wait(timeout=2)
                break
            except subprocess.TimeoutExpired:
                continue
        proc.communicate()


STREAM_PROMPT_FILE = HERE / "stream-prompt.txt"
STREAM_SECONDS = 90     # a stream update's call is killed after this
STREAM_FOLDER = "stream"


class StreamWriter(Explainer):
    """The stream's one sentence (streams.py on the board): the same call as the explanation of a step,
    on the same sign-in and with the same limits, with its own prompt, its own empty folder and a
    message that is the board's packet of fact lines. Nothing is remembered between calls: the packet
    carries the earlier updates. write(packet) gives the sentence, or None for any failure; the caller
    waits for it on a thread of its own."""

    def __init__(self, program, folder, note=None, signed_in=None, environ=None, seconds=STREAM_SECONDS,
                 prompt=STREAM_PROMPT_FILE):
        super().__init__(program, folder, board="127.0.0.1:8877", note=note, signed_in=signed_in,
                         environ=environ, seconds=seconds, running=1, prompt=prompt)
        self.folder = Path(folder) / STREAM_FOLDER

    def write(self, packet):
        try:
            with self._slots:
                system = Path(self.prompt).read_text(encoding="utf-8").strip() + "\n"
                return self._run_model(system, packet, "stream update")
        except Exception as problem:
            self.note("stream update failed: %s" % type(problem).__name__)
            return None
