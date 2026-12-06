#!/usr/bin/env python3
"""Records Google's Antigravity CLI (agy) speaking ACP, so tests can play its real messages back
(tests/fixtures/replay_agy.py) and the Gemini pieces can be built against them.

It runs the person's own, unmodified `agy acp --disable-telemetry` (telemetry is always off) in a scratch folder,
sends it the steps of a script or the lines a person types, and saves every message both ways to a JSON file,
each with the seconds since the program started. It sends nothing on its own: no prompt a step did not ask for,
and no answer but the one the steps chose for a permission request. Before anything is written or shown, every
message is scrubbed of the person (Scrubber: their folders, user name, email addresses, sign-in tokens, plan,
own skills, conversation ids and the words given with --scrub, such as their git user.name); the file counts
what was scrubbed, never what it was. The tests run it only against the groundwork's stand-in agy; a person
runs it against their own agy, signed in. When agy gives no new session (Authentication required, when it is
signed out) it says so and stops, sending no other step.

    cd app && python3 -B tests/live/agy_recorder.py --out FILE --name NAME --cwd FOLDER [--script STEPS.json]
        [--agy PATH] [--scrub WORD]... [--no-updates]
    python3 -B tests/live/agy_recorder.py --facts FILE NAME      (what a recorded session shows)

Without --script each typed line is a step: plain words are a prompt, waited for; "/steer WORDS" sends one
without waiting; "/new", "/mode ID", "/option ID VALUE", "/cancel", "/close", "/list", "/load [ID]",
"/resume [ID]", "/answer allow|deny", "/wait [KIND] [SECONDS]", "/quiet SECONDS", "/sleep SECONDS",
"/restart" and "/quit" are the steps below. A script is a JSON list of the same steps:

  {"do": "new"}                         session/new in --cwd
  {"do": "prompt", "text": T, "wait": true}   a prompt; wait false sends it during a running turn (steering)
  {"do": "mode", "id": M}               session/set_mode
  {"do": "option", "id": O, "value": V} session/set_config_option
  {"do": "cancel"} {"do": "close"} {"do": "list"}
  {"do": "load"} {"do": "resume"}       the last session opened, or "session": ID
  {"do": "answer", "with": "allow"}     how later permission requests are answered (deny at first)
  {"do": "wait", "for": KIND, "seconds": S}   until a session/update of that kind, or "answer" (every request)
  {"do": "quiet", "seconds": S, "most": M}    until nothing has come for S seconds, at most M
  {"do": "sleep", "seconds": S}
  {"do": "restart"}                     ends the program and starts it again; later rows go under NAME.2 ...

Each program's rows are a list under "sessions" (NAME, NAME.2 ...): [seconds, way, message], way being
"to_agy" or "from_agy", plus "stderr" and "stdout" (a line agy wrote that is no message) and "exit". "runs"
holds what agy said its version was before and after, and whether its file changed meanwhile (agy updates
itself in the background unless --no-updates sets AGY_CLI_DISABLE_AUTO_UPDATE=true).
"""

import argparse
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

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / "agent_operator"))

import acp  # noqa: E402

ARGS = ["acp", "--disable-telemetry"]
CLIENT = {"name": "facilitator-agy-recorder", "title": "Facilitator's agy recorder", "version": "1"}
CAPABILITIES = {"fs": {"readTextFile": False, "writeTextFile": False}, "terminal": False}  # as the operator's
NO_UPDATES = {"AGY_CLI_DISABLE_AUTO_UPDATE": "true"}
HIDDEN = "<scrubbed>"
SCRATCH = "/Users/person/agy-scratch"     # the scratch folder, as the recording names it
WAIT_SECONDS = 300          # the longest a step waits for an answer or an update
STOP_SECONDS = 10           # how long agy may take to end once its input is closed

EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")
TOKENS = re.compile(r"\bya29\.[\w.-]+|\b1//[\w.-]{20,}|\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*|\bAIza[\w-]{30,}")
SECRET_KEY = re.compile(r"(?i)email|token|secret|passw|credential|cookie|api_?key|refresh|account|picture|avatar")
USER_TEMP = re.compile(r"/(?:private/)?var/folders/\w{2}/\w+/")     # macOS's own temporary folder for one person
# agy's conversation ids (sessions, and the subagents' before a step of theirs), which name conversations in
# the person's own agy history: each is recorded as a stand-in id made from it, the same in every session and
# program, beginning with STAND_IN
CONVERSATION = re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b")
STAND_IN = "00000000-0000-4000-8000-"
PIECE = 8                   # the shortest piece of a known conversation id taken out where agy split it

# the slash commands Google's docs list for agy (antigravity.google/docs, Commands): any other command in an
# available_commands_update is one of the person's own skills or workflows, which agy offers too, and is left out
GOOGLE_COMMANDS = ("agy-customizations", "antigravity-guide", "boost", "browser", "btw", "compact", "goal",
                   "grill-me", "learn", "plan", "run-workflow", "schedule", "swarm", "teamwork", "automation",
                   "generative_ui", "mcp-app-development", "agents", "changelog", "codesearch", "context", "credits",
                   "diff", "effort", "permissions", "resume", "statusline", "title", "usage", "voice")
PLAN_KEY = re.compile(r"(?i)^(tier|plan|quota|subscription)$")  # an object under it names the person's plan


class Refused(RuntimeError):
    """agy gave no new session, signed out most often: the steps stop there."""


class Scrubber:
    """Takes the person out of a message: the scratch folder (named SCRATCH), their home folder, macOS's
    temporary folder for them, user name and the words given, email addresses, sign-in tokens, conversation
    ids (a piece of a known one too, at the end or start of a text, where agy split it across two messages),
    the string value of any key that names an account or a secret, and every string in an object that names
    their plan (agy's session/new tells which plan the sign-in is on, under _meta.antigravity.tier). It
    leaves the person's own skills and workflows out of agy's list of commands. It counts what it took by
    kind."""

    def __init__(self, home=None, user=None, words=(), folder=None):
        self.home = (home or str(Path.home())).rstrip("/")
        self.folder = (folder or "").rstrip("/")
        self.user = user if user is not None else os.environ.get("USER", "")
        self.words = sorted((w for w in words if w and len(w) > 2), key=len, reverse=True)
        self.counts = {}
        self.ids = {}           # each conversation id seen whole: its stand-in

    def _count(self, kind, n):
        if n:
            self.counts[kind] = self.counts.get(kind, 0) + n

    def _put(self, pattern, put, kind, value):
        """value with each match of pattern put as put, counting only what was not put already."""
        def swap(found):
            self._count(kind, found.group() != put)
            return put
        return pattern.sub(swap, value)

    def stand_in(self, found):
        real = found.group()
        if real.startswith(STAND_IN):
            return real
        self._count("conversation id", 1)
        return self.ids.setdefault(real, STAND_IN + hashlib.sha256(real.encode()).hexdigest()[:12])

    def pieces(self, value):
        for real, fake in self.ids.items():
            head = next((n for n in range(len(real) - 1, PIECE - 1, -1) if value.endswith(real[:n])), 0)
            if head:
                value = value[:-head] + fake[:head]
            tail = next((n for n in range(len(real) - 1, PIECE - 1, -1) if value.startswith(real[-n:])), 0)
            if tail:
                value = fake[-tail:] + value[tail:]
            self._count("conversation id", bool(head) + bool(tail))
        return value

    def text(self, value):
        value = self.pieces(CONVERSATION.sub(self.stand_in, value))
        value = self._put(EMAIL, "person@example.com", "email", value)
        value = self._put(TOKENS, "<token>", "token", value)
        value = self._put(USER_TEMP, "/var/folders/xx/person/", "temporary folder", value)
        for word in self.words:
            n = value.count(word)
            value = value.replace(word, HIDDEN)
            self._count("named", n)
        if len(self.folder) > 1:
            n = value.count(self.folder)
            value = value.replace(self.folder, SCRATCH)
            self._count("scratch folder", n)
        if self.home and self.home != "/":
            n = value.count(self.home)
            value = value.replace(self.home, "/Users/person")
            self._count("home folder", n)
        if len(self.user) > 2:
            value, n = re.subn(r"\b%s\b" % re.escape(self.user), "person", value)
            self._count("user name", n)
        return value

    def message(self, value, key="", plan=False):
        if isinstance(value, dict):
            plan = plan or bool(PLAN_KEY.match(key))
            return {self.text(k): self.message(v, k, plan) for k, v in value.items()}
        if isinstance(value, list) and key == "availableCommands":
            kept = [c for c in value if isinstance(c, dict) and c.get("name") in GOOGLE_COMMANDS]
            self._count("own command", len(value) - len(kept))
            value = kept
        if isinstance(value, list):
            return [self.message(v, key, plan) for v in value]
        if isinstance(value, str) and value and (plan or (key and SECRET_KEY.search(key))):
            self._count("plan" if plan else "account field", value != HIDDEN)
            return HIDDEN
        if isinstance(value, str):
            return self.text(value)
        return value


def step_of(line):
    """The step a typed line stands for, or None for an empty line. Raises ValueError for a command
    it does not know."""
    line = line.strip()
    if not line:
        return None
    if not line.startswith("/"):
        return {"do": "prompt", "text": line, "wait": True}
    word, _, rest = line[1:].partition(" ")
    rest = rest.strip()
    parts = rest.split()
    if word == "steer" and rest:
        return {"do": "prompt", "text": rest, "wait": False}
    if word in ("new", "cancel", "close", "list", "restart", "quit") and not rest:
        return {"do": word}
    if word in ("load", "resume") and len(parts) <= 1:
        return {"do": word, **({"session": parts[0]} if parts else {})}
    if word == "mode" and len(parts) == 1:
        return {"do": "mode", "id": parts[0]}
    if word == "option" and len(parts) == 2:
        return {"do": "option", "id": parts[0], "value": parts[1]}
    if word == "answer" and parts in (["allow"], ["deny"]):
        return {"do": "answer", "with": parts[0]}
    if word in ("quiet", "sleep") and len(parts) == 1:
        return {"do": word, "seconds": float(parts[0])}
    if word == "wait" and len(parts) <= 2:
        seconds = [p for p in parts if re.fullmatch(r"\d+(\.\d+)?", p)]
        kinds = [p for p in parts if p not in seconds]
        return {"do": "wait", "for": kinds[0] if kinds else "answer",
                "seconds": float(seconds[0]) if seconds else WAIT_SECONDS}
    raise ValueError("not a step: %s" % line)


def chosen_option(options, answer):
    """The optionId of the permission option an answer picks: the first whose kind begins with allow
    (allow_once before allow_always) or reject, or None when there is none."""
    want = "allow" if answer == "allow" else "reject"
    found = [o for o in options or [] if isinstance(o, dict) and str(o.get("kind", "")).startswith(want)]
    found.sort(key=lambda o: 0 if str(o.get("kind", "")).endswith("once") else 1)
    return found[0].get("optionId") if found else None


def facts(rows):
    """What one recorded program shows, for reading findings off a recording: agy's initialize answer,
    each session/new, load and resume answer's modes and options, the kinds of session/update seen
    (with every _meta key under them), each prompt's stop reason, the permission requests, the usage
    reports, error answers and any other method agy used."""
    sent = {}
    found = {"initialize": None, "sessions": [], "updates": {}, "meta": set(), "turns": [], "permissions": [],
             "usage": [], "errors": [], "other_methods": set(), "tool_calls": []}
    for at, way, message in rows:
        if not isinstance(message, dict):
            continue
        method, ident = message.get("method"), message.get("id")
        if way == "to_agy":
            if method and ident is not None:
                sent[ident] = (method, message.get("params") or {}, at)
            continue
        if way != "from_agy":
            continue
        if method == "session/update":
            update = (message.get("params") or {}).get("update") or {}
            kind = update.get("sessionUpdate")
            found["updates"][kind] = found["updates"].get(kind, 0) + 1
            _meta_keys(update, kind, found["meta"])
            if kind == "usage_update":
                found["usage"].append({k: v for k, v in update.items() if k != "sessionUpdate"})
            if kind == "tool_call":
                found["tool_calls"].append({"kind": update.get("kind"), "title": update.get("title"),
                                            "status": update.get("status")})
        elif method == "session/request_permission":
            params = message.get("params") or {}
            found["permissions"].append({"options": [(o.get("optionId"), o.get("kind"))
                                                     for o in params.get("options") or []],
                                         "title": (params.get("toolCall") or {}).get("title"),
                                         "meta": sorted(_meta_keys(params, "request_permission", set()))})
        elif method:
            found["other_methods"].add(method)
        elif ident in sent:
            asked, params, began = sent[ident]
            if "error" in message:
                found["errors"].append({"method": asked, "error": message["error"]})
                continue
            result = message.get("result") or {}
            if asked == "initialize":
                found["initialize"] = result
            elif asked in ("session/new", "session/load", "session/resume"):
                found["sessions"].append({
                    "how": asked.split("/")[1], "sessionId": result.get("sessionId", params.get("sessionId")),
                    "modes": result.get("modes"),
                    "options": [{"id": o.get("id"), "category": o.get("category"), "current": o.get("currentValue"),
                                 "values": [v for v, _ in acp._values(o)]}
                                for o in result.get("configOptions") or [] if isinstance(o, dict)]})
            elif asked == "session/prompt":
                text = " ".join(p.get("text", "") for p in params.get("prompt") or [] if isinstance(p, dict))
                found["turns"].append({"prompt": text, "stopReason": result.get("stopReason"),
                                       "seconds": round(at - began, 1), "result": sorted(result)})
    found["meta"] = sorted(found["meta"])
    found["other_methods"] = sorted(found["other_methods"])
    return found


def _meta_keys(value, where, into):
    """Every path to a _meta key under value, as where.key.key, added to into."""
    if isinstance(value, dict):
        for k, v in value.items():
            if k == "_meta" and isinstance(v, dict):
                into.update("%s._meta.%s" % (where, name) for name in _flat(v))
            else:
                _meta_keys(v, where, into)
    elif isinstance(value, list):
        for v in value:
            _meta_keys(v, where, into)
    return into


def _flat(value, prefix=""):
    if isinstance(value, dict) and value:
        names = []
        for k, v in value.items():
            names.extend(_flat(v, prefix + k + "."))
        return names
    return [prefix.rstrip(".")]


class Recorder:
    """One recording: agy started, the rows it adds to, and the file written after every step."""

    def __init__(self, program, out, name, cwd, scrubber, environ, shown=True):
        self.program, self.out, self.name, self.cwd = program, Path(out), name, cwd
        self.scrub, self.environ = scrubber, environ
        self.shown = shown          # each message is printed as it goes, scrubbed, for the person watching
        self.answer = "deny"
        self.part = 0
        self.last_session = None
        self.lock = threading.Condition()
        self.writing = threading.Lock()     # agy's input: the steps and the reader's answers both write to it

    # -- the program
    def start(self):
        self.part += 1
        self.scrub.counts = {}
        self.key = self.name if self.part == 1 else "%s.%d" % (self.name, self.part)
        self.rows, self.next_id, self.pending, self.results = [], 0, {}, {}
        self.run = {"args": ARGS, "client": CLIENT, "version_before": self.version(), "file_before": self.stamp()}
        self.began = time.monotonic()
        self.proc = subprocess.Popen([self.program] + ARGS, cwd=self.cwd, env=self.environ, stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1,
                                     start_new_session=True)
        self.readers = [threading.Thread(target=self.read, daemon=True),
                        threading.Thread(target=self.read_errors, daemon=True)]
        for reader in self.readers:
            reader.start()
        ident = self.request("initialize", {"protocolVersion": 1, "clientCapabilities": CAPABILITIES,
                                            "clientInfo": CLIENT})
        if not self.wait_until(lambda: ident in self.results, WAIT_SECONDS):
            raise RuntimeError("agy did not answer initialize")

    def stop(self):
        try:
            self.proc.stdin.close()
        except OSError:
            pass
        try:
            code = self.proc.wait(STOP_SECONDS)
        except subprocess.TimeoutExpired:
            code = None
        try:
            os.killpg(self.proc.pid, signal.SIGKILL)     # its own group: anything of agy's still running
        except (ProcessLookupError, PermissionError):
            pass
        if code is None:
            code = self.proc.wait()
        for reader in self.readers:
            reader.join(STOP_SECONDS)
        for stream in (self.proc.stdout, self.proc.stderr):
            stream.close()
        self.add("exit", {"code": code})
        self.run.update(version_after=self.version(), file_after=self.stamp())
        self.run["file_changed"] = self.run["file_before"] != self.run["file_after"]
        self.save()

    def version(self):
        try:
            done = subprocess.run([self.program, "--version"], env=self.environ, cwd=self.cwd, text=True,
                                  stdin=subprocess.DEVNULL, capture_output=True, timeout=30)
        except (OSError, subprocess.TimeoutExpired):
            return None
        return self.scrub.text(done.stdout)

    def stamp(self):
        """The size and change time of agy's file (read, never opened), to see whether it was replaced."""
        try:
            info = os.stat(os.path.realpath(self.program))
        except OSError:
            return None
        return [info.st_size, int(info.st_mtime)]

    # -- the rows
    def add(self, way, message):
        with self.lock:
            row = [round(time.monotonic() - self.began, 3), way, self.scrub.message(message)]
            self.rows.append(row)
            self.lock.notify_all()
        if self.shown:
            arrow = {"to_agy": "->", "from_agy": "<-"}.get(way, way)
            print("%7.2f %s %s" % (row[0], arrow, json.dumps(row[2])[:300]), flush=True)

    def send(self, message):
        with self.writing:
            self.add("to_agy", message)
            self.proc.stdin.write(json.dumps(message) + "\n")
            self.proc.stdin.flush()

    def request(self, method, params):
        with self.lock:
            self.next_id += 1
            ident = self.next_id
            self.pending[ident] = method
        self.send({"jsonrpc": "2.0", "id": ident, "method": method, "params": params})
        return ident

    def read(self):
        for line in self.proc.stdout:
            try:
                message = json.loads(line)
            except ValueError:
                self.add("stdout", {"line": line.rstrip("\n")})
                continue
            self.add("from_agy", message)
            if "method" in message and "id" in message:
                self.reply_to(message)
            elif "id" in message:
                with self.lock:
                    if self.pending.pop(message["id"], None) == "session/new":
                        self.last_session = (message.get("result") or {}).get("sessionId")
                    self.results[message["id"]] = message
                    self.lock.notify_all()
        with self.lock:
            self.lock.notify_all()

    def read_errors(self):
        for line in self.proc.stderr:
            self.add("stderr", {"line": line.rstrip("\n")})

    def reply_to(self, message):
        """agy's own requests: a permission request gets the answer the steps chose; any other is refused
        as a method this client does not offer (it declares no files, no terminal and no forms)."""
        if message["method"] == "session/request_permission":
            option = chosen_option((message.get("params") or {}).get("options"), self.answer)
            outcome = {"outcome": "selected", "optionId": option} if option else {"outcome": "cancelled"}
            self.send({"jsonrpc": "2.0", "id": message["id"], "result": {"outcome": outcome}})
        else:
            self.send({"jsonrpc": "2.0", "id": message["id"],
                       "error": {"code": acp.METHOD_NOT_FOUND, "message": "Method not found"}})

    def wait_until(self, done, seconds):
        end = time.monotonic() + seconds
        with self.lock:
            while not done():
                left = end - time.monotonic()
                if left <= 0 or self.proc.poll() is not None:
                    return done()
                self.lock.wait(min(left, 1))
            return True

    def save(self):
        try:
            whole = json.loads(self.out.read_text())
        except (OSError, ValueError):
            whole = {}
        whole.setdefault("about", "agy's own ACP messages, recorded by tests/live/agy_recorder.py")
        whole.setdefault("sessions", {})[self.key] = self.rows
        whole.setdefault("runs", {})[self.key] = self.run
        scrubbed = whole.setdefault("scrubbed", {})
        scrubbed[self.key] = dict(self.scrub.counts)
        part = self.out.with_name(self.out.name + ".part")
        part.write_text(json.dumps(whole, indent=1) + "\n")
        os.replace(part, self.out)

    # -- the steps
    def do(self, step):
        what = step.get("do")
        session = step.get("session") or self.last_session
        if what == "new":
            ident = self.request("session/new", {"cwd": self.cwd, "mcpServers": []})
            self.wait_until(lambda: ident in self.results, WAIT_SECONDS)
            if "result" not in self.results.get(ident, {}):
                said = (self.results.get(ident, {}).get("error") or {}).get("message") or "no answer"
                raise Refused("agy gave no new session (%s): is it signed in? No other step was sent." % said)
        elif what == "prompt":
            ident = self.request("session/prompt", {"sessionId": session,
                                                    "prompt": [{"type": "text", "text": step["text"]}]})
            if step.get("wait", True) and not self.wait_until(lambda: ident in self.results,
                                                              step.get("seconds", WAIT_SECONDS)):
                print("no answer in time: cancelling the turn", flush=True)
                self.send({"jsonrpc": "2.0", "method": "session/cancel", "params": {"sessionId": session}})
                self.wait_until(lambda: ident in self.results, 30)
        elif what in ("mode", "option", "close", "list", "load", "resume"):
            params = {"sessionId": session}
            method = "session/" + what
            if what == "mode":
                method, params["modeId"] = "session/set_mode", step["id"]
            elif what == "option":
                method, params["configId"], params["value"] = "session/set_config_option", step["id"], step["value"]
            elif what == "list":
                params = {}
            elif what in ("load", "resume"):
                params.update(cwd=self.cwd, mcpServers=[])
            ident = self.request(method, params)
            self.wait_until(lambda: ident in self.results, WAIT_SECONDS)
        elif what == "cancel":
            self.send({"jsonrpc": "2.0", "method": "session/cancel", "params": {"sessionId": session}})
        elif what == "answer":
            self.answer = step["with"]
        elif what == "wait":
            kind, mark = step.get("for", "answer"), len(self.rows)
            if kind == "answer":
                self.wait_until(lambda: not self.pending, step.get("seconds", WAIT_SECONDS))
            else:
                self.wait_until(lambda: any(r[1] == "from_agy" and _kind(r[2]) == kind for r in self.rows[mark:]),
                                step.get("seconds", WAIT_SECONDS))
        elif what == "quiet":
            end = time.monotonic() + step.get("most", WAIT_SECONDS)
            while time.monotonic() < end and self.proc.poll() is None:
                count = len(self.rows)
                time.sleep(step["seconds"])
                if len(self.rows) == count:
                    break
        elif what == "sleep":
            time.sleep(step["seconds"])
        elif what == "restart":
            self.stop()
            self.start()
        else:
            raise ValueError("not a step: %r" % step)
        self.save()


def _kind(message):
    """The kind of a message agy sent: the sessionUpdate of an update, else its method."""
    if message.get("method") == "session/update":
        return ((message.get("params") or {}).get("update") or {}).get("sessionUpdate")
    return message.get("method")


def typed(lines):
    """The steps a person types, a line each; a line that is no step is said so and skipped."""
    for line in lines:
        try:
            step = step_of(line)
        except ValueError as e:
            print(e, flush=True)
            continue
        if step is not None:
            yield step


def find_agy():
    found = shutil.which("agy")
    own = Path.home() / ".local" / "bin" / "agy"
    return found or (str(own) if own.exists() else None)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--out")
    parser.add_argument("--name")
    parser.add_argument("--cwd")
    parser.add_argument("--script")
    parser.add_argument("--agy")
    parser.add_argument("--scrub", action="append", default=[])
    parser.add_argument("--no-updates", action="store_true")
    parser.add_argument("--facts", nargs=2, metavar=("FILE", "NAME"))
    args = parser.parse_args(argv)
    if args.facts:
        rows = json.loads(Path(args.facts[0]).read_text())["sessions"][args.facts[1]]
        print(json.dumps(facts(rows), indent=1, default=sorted))
        return 0
    if not (args.out and args.name and args.cwd and os.path.isabs(args.cwd) and os.path.isdir(args.cwd)):
        parser.error("--out, --name and --cwd (an absolute folder that exists) are needed")
    program = args.agy or find_agy()
    if not program:
        parser.error("no agy found: name it with --agy")
    environ = acp.clean_environment(NO_UPDATES if args.no_updates else None)
    scrubber = Scrubber(words=args.scrub, folder=args.cwd)
    recorder = Recorder(program, args.out, args.name, args.cwd, scrubber, environ)
    steps = json.loads(Path(args.script).read_text()) if args.script else None
    recorder.start()
    stopped = None
    try:
        for step in steps if steps is not None else typed(sys.stdin):
            if step.get("do") == "quit":
                break
            recorder.do(step)
    except Refused as e:
        stopped = str(e)
    finally:
        recorder.stop()
    print("saved %s under %s; scrubbed %s" % (args.out, args.name, recorder.scrub.counts or "nothing"))
    if stopped:
        print(stopped, flush=True)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
