"""How much of its plan each coding agent has used, for the home page's limits
box: the 5-hour window and the weekly window of Claude Code and of Codex, and
Claude's weekly Fable window, as a percent used. Only those numbers leave this
module, and nothing here opens a sign-in file or calls a web endpoint.

  Codex   `codex app-server` is the tool's own JSON-RPC server on stdio. The
          codex asked is Facilitator's own copy, the one the operator installs
          into its folder (data/operator/agents/codex/<pin>, find_codex), and
          only for a person who uses Codex: never one on PATH, and nothing is
          downloaded for it. It is started, sent `initialize`, `initialized`
          and `account/rateLimits/read`, answers, and is stopped. Codex does
          its own sign-in. It is started at most once every EVERY seconds,
          under a hard time limit, so a stuck codex cannot hold a request. When
          there is no copy, or it is signed out or too slow, the newest limits
          Codex wrote into its own session logs stand in (tokens.TokenLedger
          keeps them), but only until codex has answered once in this run:
          after that a failed ask keeps the last answer. A reading from the
          logs is dated by the log record's own time, so the page can say how
          old it is. The first ask of a run is waited for; after that a request
          is answered at once from the last reading, and a reading EVERY
          seconds old is renewed in the background, so no request waits on
          codex. A renewal that finds nothing keeps the last reading, and the
          time it was taken stays what it was. Each change of source is handed
          to `note`, with the reason codex gave nothing.
  Claude  The agents the operator starts report the limits Claude Code gives
          them, and the operator writes the windows to a small file
          (agent_operator/acp.py, write_limit). That file is read here on
          every request.

A window is named by its length, never by its place in the reply: Codex has
sent the weekly window as `primary` with no 5-hour window at all. A window
whose reset time has passed is shown as 0 percent, since the number stored
with it describes a window that is over. A Claude window other than the weekly
one is not shown at all once both are true: its reset time has passed, and an
update from Claude Code that came after that carried the weekly window and not
this one (the operator marks it so, LEFT_OUT). An Ultra plan has no 5-hour
window, so its 5-hour bar goes; an idle Pro or Max plan keeps its bar at 0
percent, and an update without the window that comes while its window runs
marks nothing.
"""
from __future__ import annotations

import hashlib
import json
import os
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path

EVERY = 5 * 60          # seconds between two starts of codex
TIMEOUT = 8.0           # seconds one whole conversation with codex may take
WINDOWS = {300: "five_hour", 10080: "weekly"}   # minutes in a window, and its name
BY_PLACE = {"primary": "five_hour", "secondary": "weekly"}   # only when no length is given
SHOWN = ("five_hour", "weekly", "fable")        # the windows the page can show
# the limits file's keys (agent_operator/acp.py, LIMIT_WINDOWS) and the names the page knows them by
CLAUDE_KEYS = (("five_hour", "five_hour"), ("seven_day", "weekly"), ("seven_day_overage_included", "fable"))
LEFT_OUT = "left_out"   # the operator's mark on a window a later update left out (acp.py, LEFT_OUT)

# Facilitator's own copy of Codex, as the operator installs it (agent_operator/agents.py,
# installed and codex_native, which a test holds these to): the operator folder's
# agents/codex/<pin>, pin being the first PIN_CHARS hex digits of the SHA-256 of the
# pinned lockfile beside the operator, holding a stamp of that whole SHA-256, the
# adapter the operator starts and Codex's own program for this system and chip.
# Whether the person uses Codex is their answer at setup, agents/chosen.json; with
# no answer recorded the operator tries both agents, so the copy is used too
CODEX_LOCK = Path(__file__).resolve().parent / "agent_operator" / "agents" / "codex" / "package-lock.json"
PIN_CHARS = 16
STAMP = "installed-lock.sha256"
CODEX_ADAPTER = "node_modules/@agentclientprotocol/codex-acp/dist/index.js"
CODEX_NATIVE = "node_modules/@openai/codex-{platform}/vendor/{triple}/bin/codex"
TRIPLES = {"darwin-arm64": "aarch64-apple-darwin", "darwin-x64": "x86_64-apple-darwin",
           "linux-arm64": "aarch64-unknown-linux-musl", "linux-x64": "x86_64-unknown-linux-musl"}
CHIPS = {"arm64": "arm64", "aarch64": "arm64", "x86_64": "x64", "amd64": "x64"}


def _number(value) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if value == value and abs(value) != float("inf") else None


def codex_windows(snapshot) -> dict:
    """{name: {"used", "resets"}} from one rate limit snapshot, whether it is
    the app server's (usedPercent, windowDurationMins, resetsAt) or a session
    log's (used_percent, window_minutes, resets_at). A window of any length but
    the two the box shows is left out."""
    out = {}
    if not isinstance(snapshot, dict):
        return out
    for place in ("primary", "secondary"):
        window = snapshot.get(place)
        if not isinstance(window, dict):
            continue
        used = _number(window.get("usedPercent", window.get("used_percent")))
        minutes = _number(window.get("windowDurationMins", window.get("window_minutes")))
        resets = _number(window.get("resetsAt", window.get("resets_at")))
        name = BY_PLACE[place] if minutes is None else WINDOWS.get(int(minutes))
        if used is not None and name and name not in out:
            out[name] = {"used": used, "resets": resets}
    return out


def read_claude(path) -> dict:
    """The windows the operator wrote, or {} when there is no file or nothing
    readable in it. A window other than the weekly one that the operator marked
    as left out by a later update carries "left_out": True. A file of an older
    operator, with no Fable window and no marks, reads as it always has."""
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return {}
    out = {}
    if not isinstance(data, dict):
        return out
    for key, name in CLAUDE_KEYS:
        window = data.get(key)
        used = _number(window.get("used_percentage")) if isinstance(window, dict) else None
        if used is not None:
            out[name] = {"used": used, "resets": _number(window.get("resets_at"))}
            if name != "weekly" and window.get(LEFT_OUT) is True:
                out[name][LEFT_OUT] = True
    return out


def settle(windows: dict, now: float) -> dict:
    """The windows as the page gets them: whole percents from 0 to 100, and 0
    for a window whose reset time has passed. A window other than the weekly
    one that is marked left out and whose reset time has passed is not there
    at all."""
    out = {}
    for name in SHOWN:
        window = windows.get(name)
        if not window:
            continue
        resets = window.get("resets")
        over = resets is not None and resets <= now
        if over and name != "weekly" and window.get(LEFT_OUT) is True:
            continue
        used = 0 if over else window["used"]
        out[name] = {"used": int(round(min(max(used, 0), 100))),
                     "resets": int(resets) if resets is not None else None}
    return out


def stamp(times: dict, fallback):
    """When the figures on the page were last refreshed. times is {tool: (when,
    running)}, running meaning a window of that tool is still open. A tool whose
    windows are all over shows 0 for good, so its age says nothing about what
    is on the page: the answer is the oldest time among the tools still running,
    or the newest of all when none is."""
    running = [at for at, live in times.values() if live and at is not None]
    if running:
        return min(running)
    every = [at for at, _ in times.values() if at is not None]
    return max(every) if every else fallback


def uses_codex(operator) -> bool:
    """Whether the person uses Codex: they said yes at setup
    (agents/chosen.json in the operator folder), or no answer is recorded."""
    try:
        said = json.loads((Path(operator) / "agents" / "chosen.json").read_text())
    except (OSError, ValueError):
        return True
    if not isinstance(said, dict) or not all(isinstance(said.get(n), bool) for n in ("claude", "codex")):
        return True
    return said["codex"]


def find_codex(operator) -> str | None:
    """Codex's own program in Facilitator's copy in the operator folder, when the
    person uses Codex and the copy of the pinned lockfile is installed there and
    can be run; None otherwise. It only looks: nothing is installed."""
    if operator is None or not uses_codex(operator):
        return None
    try:
        wanted = hashlib.sha256(CODEX_LOCK.read_bytes()).hexdigest()
    except OSError:
        return None
    pin = Path(operator) / "agents" / "codex" / wanted[:PIN_CHARS]
    try:
        if (pin / STAMP).read_text().strip() != wanted or not (pin / CODEX_ADAPTER).is_file():
            return None
    except OSError:
        return None
    system = {"darwin": "darwin", "linux": "linux"}.get(sys.platform, sys.platform)
    chip = os.uname().machine
    platform = "%s-%s" % (system, CHIPS.get(chip, chip))
    triple = TRIPLES.get(platform)
    if triple is None:
        return None
    program = pin / CODEX_NATIVE.format(platform=platform, triple=triple)
    return str(program) if program.is_file() and os.access(str(program), os.X_OK) else None


def _snapshot(result) -> dict | None:
    """The account's own bucket out of an account/rateLimits/read result: never
    one of the model buckets that ride beside it."""
    if not isinstance(result, dict):
        return None
    by_id = result.get("rateLimitsByLimitId")
    if isinstance(by_id, dict) and isinstance(by_id.get("codex"), dict):
        return by_id["codex"]
    single = result.get("rateLimits")
    if isinstance(single, dict) and single.get("limitId") in (None, "codex"):
        return single
    return None


def read_codex(command: str, timeout: float = TIMEOUT) -> tuple[dict, str | None]:
    """(windows, None) from `codex app-server`, or ({}, why) where why is "not
    started", "error", "no limits" or "timeout"."""
    try:
        proc = subprocess.Popen([command, "app-server"], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                text=True, bufsize=1)
    except OSError:
        return {}, "not started"
    lines: queue.Queue = queue.Queue()

    def pump() -> None:
        try:
            for line in proc.stdout:
                lines.put(line)
        except (OSError, ValueError):
            pass
        lines.put(None)

    threading.Thread(target=pump, daemon=True).start()
    deadline = time.monotonic() + timeout

    def send(message: dict) -> None:
        proc.stdin.write(json.dumps(message) + "\n")
        proc.stdin.flush()

    def reply(wanted: int):
        """The reply to request `wanted`, or the word that says why none came."""
        while True:
            left = deadline - time.monotonic()
            if left <= 0:
                return "timeout"
            try:
                line = lines.get(timeout=left)
            except queue.Empty:
                return "timeout"
            if line is None:
                return "error"      # codex ended without answering
            try:
                message = json.loads(line)
            except ValueError:
                continue
            if isinstance(message, dict) and message.get("id") == wanted:
                return message

    try:
        send({"method": "initialize", "id": 0,
              "params": {"clientInfo": {"name": "facilitator", "title": "Facilitator", "version": "1"}}})
        first = reply(0)
        if isinstance(first, str):
            return {}, first
        if "error" in first:
            return {}, "error"
        send({"method": "initialized", "params": {}})
        send({"method": "account/rateLimits/read", "id": 1})
        second = reply(1)
        if isinstance(second, str):
            return {}, second
        if "error" in second:
            return {}, "error"
        got = codex_windows(_snapshot(second.get("result")))
        return (got, None) if got else ({}, "no limits")
    except (OSError, ValueError):
        return {}, "error"
    finally:
        try:
            proc.stdin.close()
        except OSError:
            pass
        proc.kill()
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            pass


def ask_codex(command: str, timeout: float = TIMEOUT) -> dict:
    """The windows `codex app-server` reports, or {} when it will not start,
    answers with an error, has no limits or does not answer within timeout."""
    return read_codex(command, timeout)[0]


class Limits:
    """What the page's limits box shows. claude_file is where the operator
    writes Claude's windows, logged() answers with the newest limits found in Codex's
    session logs (or None), and operator is the operator's folder, where
    Facilitator's own copy of Codex is looked for (find_codex; none is asked
    when it is None). note(old, new, why), when given, is called
    each time the source changes, among "none", "log", "app-server" (codex
    answered) and "kept" (codex did not, so its last answer stands), with why
    codex gave nothing: "not started", "error", "no limits" or "timeout"."""

    def __init__(self, claude_file, logged=None, operator=None,
                 every: float = EVERY, timeout: float = TIMEOUT, clock=time.time,
                 note=None):
        self.claude_file = Path(claude_file)
        self.logged = logged
        self.operator = operator
        self.every = every
        self.timeout = timeout
        self.clock = clock
        self.note = note
        self.lock = threading.Lock()
        self.codex: dict = {}
        self.asked = None       # when codex was last asked, to space the asks
        self.fetched = None     # when the reading in self.codex was taken
        self.live = False       # codex itself has answered in this run
        self.busy = False       # a background renewal is running
        self.worker = None
        self.source = "none"

    def _ask(self):
        """(windows, source, taken, why): taken is the time of a reading from
        the logs, which can be days old, and None for one taken now."""
        command = find_codex(self.operator)
        why = "not started"
        if command:
            got, why = read_codex(command, self.timeout)
            if got:
                return got, "app-server", None, None
        if self.live:
            return {}, "kept", None, why
        try:
            record = self.logged() if self.logged else None
            got = codex_windows(record)
            taken = _number(record.get("at")) if got else None
        except Exception:
            got, taken = {}, None
        return got, "log" if got else "none", taken, why

    def _store(self, asked) -> None:
        got, source, taken, why = asked
        now = self.clock()
        if got:
            self.codex = got
            self.fetched = now if taken is None else min(taken, now)
            self.live = source == "app-server"
        elif source == "none" and self.codex:
            source = "log"      # nothing new in the logs: their last reading stays
        old, self.source = self.source, source
        # a first reading from codex is no switch; it is how a run is meant to go
        if source != old and self.note and (old, source) != ("none", "app-server"):
            try:
                self.note(old, source, None if source == "app-server" else why)
            except Exception:
                pass
        self.asked = now

    def _renew(self) -> None:
        try:
            asked = self._ask()
        except Exception:
            asked = {}, "kept" if self.live else "none", None, "error"
        with self.lock:
            self._store(asked)
            self.busy = False

    def idle(self, timeout: float = 30.0) -> None:
        """Wait for a background renewal to finish."""
        worker = self.worker
        if worker is not None:
            worker.join(timeout)

    def _view(self):
        now = self.clock()
        with self.lock:
            if self.asked is None:
                self._store(self._ask())
            elif now - self.asked >= self.every and not self.busy:
                self.busy = True
                self.worker = threading.Thread(target=self._renew, daemon=True)
                self.worker.start()
            codex, fetched, busy = self.codex, self.fetched, self.busy
        out = {}
        times = {}      # when each shown tool's figures were last refreshed
        claude = read_claude(self.claude_file)
        try:
            claude_at = self.claude_file.stat().st_mtime if claude else None
        except OSError:
            claude_at = None
        for tool, windows, at in (("claude", claude, claude_at), ("codex", codex, fetched)):
            shown = settle(windows, now)
            if shown:
                out[tool] = shown
                times[tool] = (at, any(w["resets"] is None or w["resets"] > now
                                       for w in shown.values()))
        return out, stamp(times, fetched), busy, now

    def read(self) -> dict:
        """{"claude": {"five_hour": {"used", "resets"}, "weekly": ..., "fable":
        ...}, "codex": {...}}, holding only the tools that have a window to show,
        and of each only the windows it has."""
        return self._view()[0]

    def answer(self) -> dict:
        """read() plus three keys: "fetched", when the figures shown were last
        refreshed (see stamp(); None before the first reading); "now", this clock's time, so a reader on
        another clock can tell how old the reading is; and "refreshing", true
        while a renewal is running."""
        out, fetched, busy, now = self._view()
        out["fetched"] = None if fetched is None else int(fetched)
        out["now"] = int(now)
        out["refreshing"] = busy
        return out
