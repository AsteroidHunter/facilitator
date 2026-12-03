#!/usr/bin/env python3
"""The board guard: the one small program both Mac apps start. It finds, starts,
joins, watches and stops the board's server, and talks to the app over its
standard input and output (root plan, Architecture S3 to S6, S12 and S13).

    <folder>/data/.venv/bin/python3 board_guard.py --checkout <folder> --port <port> --engine electron|tauri
        [--own-board [--may-move] [--gate] [--bundle <app>]]

<folder> is the board's checkout, the folder that was cloned: the program in
app/ and everything the board writes in data/ beside it.

Output: one JSON object per line, {"event": <name>, ...fields}, flushed after each
line: hello, probing, starting, ready, lost, refused, stopping, stopped,
stop-refused, bye, pass, and with --own-board moved, quit-asked and replace-asked.
Nothing else ever reaches standard output: what the board's own module might print
goes nowhere.

Input: one command per line. `quit` stops a server this guard started and ends;
`retry` is the error page's Try again; `detach`, with --own-board, ends the guard
and leaves the board running for a new copy of the app (without the flag it is
quit); `log {...}` is one of the app's own log lines; `pass [<hash>]` asks for the
app window's way through the board's lock: the board's own command makes a window
cookie's value and adds its hash to data/window-keys.json, letting go the one whose
hash the app names (the cookie it held before), and the value goes to the app in a
pass event, on this pipe alone, never in the log; `gated` answers a stopping event
(below). The end of input means quit, and so do SIGINT, SIGTERM and SIGHUP, which is
how a crashed or force-quit app still stops the server it owned: its end of the
pipe closes.

Before every stop of a board it holds, a quit, a restart and a Try again alike, the
guard says stopping. With --gate (--own-board only; an app that does not pass it is
never waited for) a restart and a Try again then wait up to GATE_WAIT for the app's
line `gated`, which says the app's window has stopped sending anything to the
board's address, before the board is signalled; a quit needs no wait, since the app
is closing. The wait only keeps the window's requests off a program that takes the
port while the board is down: without the app's line the stop goes on after the wait.

The guard signals nothing but its own child, through its own process handle, and
only with SIGTERM. A server it did not start is never signalled. A server that
someone else stopped (facilitator stop, restart or update) is joined again when it
comes back and never started again unasked. It is the only writer of
desktop-<engine>-YYYYMMDD.log. Standard library only.

With --own-board the app owns the board, as an app that needs a background server
owns it: a board already running that reads back as this folder's server is
adopted as it is, and Quit stops it as it stops one the guard started (one SIGTERM
through the board's own server_process and stop_server, never SIGKILL). The end of
input with no quit before it means the app died: the guard leaves the board
running and ends, so a crash never cuts the phone and the agents off, and the next
launch adopts it. SIGUSR1 (facilitator restart) stops the board and starts it again
as the guard's own; SIGUSR2 (facilitator stop) asks the app to quit; SIGINFO
(facilitator restart with a new copy of the app) asks the app to close and leave
the board running, which it does by sending detach. With --own-board the guard also
keeps this Mac's operator (the board's command starts it, in data/operator) the same
way: started at launch and at each ready, left running by a detach, by the app's death
and by a board restart, and stopped by Quit, which starts the operator's stop and the
board's together, so the agents the operator keeps (it starts each one's program itself,
on the copy of Node the app puts in its folder) end within the app's wait; nothing but
the operator's own end ends them. The guard
writes data/desktop-app.json, which the CLI reads to find the app. With
--may-move, a pair something else holds moves the board to the next free pair, as
facilitator run does, and a board of this folder's on another pair is adopted where
it is; the config is written either way.
"""

import argparse
import importlib.machinery
import importlib.util
import json
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

# the board's own facilitator module is loaded below; it must leave no bytecode
# in the board folder
sys.dont_write_bytecode = True

# ---- the constants, the same in both builds (root S3) ------------------------
POLL = 0.1                  # the CLI's POLL_EVERY; read from the board's module
START_WAIT = 20.0           # the CLI's START_WAIT; read from the board's module
GATE_WAIT = 0.5             # with --gate, the most a restart or Try again waits for the app's `gated` before it stops the board
STOP_WAIT = 10.0            # the CLI's STOP_WAIT; read from the board's module
ATTACH_POLL = 2.0           # how often an attached board is asked for its state
LOST_AFTER = 3              # missed polls in a row before an attached board is lost
FREE_BEFORE_START = 10.0    # both ports free this long after a loss before starting again
AUTO_START_LIMIT = 3        # starts after a loss allowed within AUTO_START_WINDOW
AUTO_START_WINDOW = 600.0
RETRY_GAP = 3.0             # a Try again sooner than this after the last start waits until then
AGAIN_FIRST = 30.0          # a server that stopped while starting is tried again by the guard after
AGAIN_MAX = 600.0           # this, and after twice as long each time that fails, up to AGAIN_MAX
STDERR_TAIL = 4096          # bytes of the server's standard error kept for the error page
PROTOCOL = 1
FIXED_PATH = "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
LOG_MAX_BYTES = 5 * 1024 * 1024   # the server's own limits (app/server.py, LOG_MAX_BYTES)
LOG_KEEP = 30
LOG_WAITING = 500           # lines held in memory until the log folder is known
STOP_SIGNALS = ("SIGTERM", "SIGINT", "SIGHUP")   # a server's stop line naming one of these was asked to stop
MOVE_TRIES = 3              # moves to a free pair at one launch or Try again, as the CLI's MOVE_TRIES
# the verdicts that move a board with --may-move: the pair is held by something else
MOVE_REASONS = ("port-foreign", "bridge-port-held", "other-board", "port-ambiguous")
RECORD = "desktop-app.json" # in the board's data/: where the CLI finds the app
RECORD_KEPT = ("node", "npm", "sign_identity")   # what the install recorded, kept when the guard rewrites it
PASS_HASH = re.compile(r"[0-9a-f]{64}")   # the SHA-256 of the window cookie the app held before, in hex

# what the board's facilitator module must offer (root S3)
NEEDED = ("HERE", "CLONE", "DATA", "CONFIG", "LOG_DIR", "server_python", "listener_pids",
          "process_identity", "server_identity", "board_state", "port_binds", "STOP_WAIT",
          "START_WAIT", "POLL_EVERY", "new_window_pass", "process_started", "REFUSED", "board_elsewhere",
          "write_config_port", "pick_pair", "repoint_bridge", "server_process", "stop_server",
          "start_operator", "stop_operator", "bridge_set_up", "follow_bridge")

# the error page's words for each refusal; server-exited carries the server's own
TEXTS = {
    "incompatible-board": "This board's facilitator script is not one this app can work with{detail}. "
                          "Update the board folder, then try again.",
    "port-unreadable": "The app could not tell what is using port {port}.",
    "port-foreign": "Another program is using port {port}, so the board cannot run there.",
    "other-board": "A board from another folder is running on port {port}.",
    "port-ambiguous": "More than one program is listening on port {port}.",
    "bridge-port-held": "Another program is using port {bridge}, the phone bridge's port, "
                        "so the board cannot start.",
    "server-exited": "The board server stopped while starting (exit status {status}).",
    "start-timeout": "The board did not answer on port {port} within {wait:.0f} seconds.",
    "keeps-exiting": "The board server stopped {limit} times within {window:.0f} minutes, "
                     "so the app stopped starting it.",
    "board-stopped": "The board was stopped.",
    "board-elsewhere": "This board is already running on port {found}, not on port {port}, where this "
                       "app looks for it. Run facilitator stop, then try again.",
    "restart-unreadable": "The board could not be restarted: this app cannot tell that the program on port "
                          "{port} is this board.",
    "key-refused": "The board on port {port} is running but turned away this folder's key (data/agent.key), "
                   "which was removed or changed while it ran. Run facilitator restart to give it a new one.",
}
STOP_REFUSED_TEXT = "The board server did not stop within {wait:.0f} seconds, so it was left running."


def stamp(now=None):
    """The server's timestamp shape: UTC, with the date, to the millisecond."""
    now = time.time() if now is None else now
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now)) + f".{int(now % 1 * 1000):03d}Z"


def ere_escape(text):
    """A literal for pgrep's extended regular expression."""
    return "".join("\\" + c if c in "\\.^$|?*+()[]{}" else c for c in text)


def server_path():
    """The PATH a server the guard starts is given, and the guard's own: the tests'
    prefix (FACILITATOR_APP_PATH_PREFIX) and then the fixed PATH (root S4)."""
    prefix = os.environ.get("FACILITATOR_APP_PATH_PREFIX")
    return (prefix + ":" if prefix else "") + FIXED_PATH


def errors_only(config):
    """Whether only error lines are written: FACILITATOR_LOG_LEVEL, else
    run.config.json's log_level, is error (the server's own rule)."""
    named = os.environ.get("FACILITATOR_LOG_LEVEL")
    if not named:
        try:
            named = json.loads(Path(config).read_text()).get("log_level")
        except Exception:
            named = None
    return str(named or "").strip().lower() == "error"


def private_folder(folder):
    """The folder and each missing parent, made readable by this account alone, as
    the server makes data/."""
    missing = []
    here = Path(folder)
    while not here.exists():
        missing.append(here)
        if here.parent == here:
            break
        here = here.parent
    for one in reversed(missing):
        one.mkdir(mode=0o700, exist_ok=True)


class LogWriter:
    """desktop-<engine>-YYYYMMDD.log in the board's log folder: one JSON object per
    line, a file per day, rolled at 5 MB, thirty files kept, each readable by this
    account alone (app/server.py, DatedRotatingHandler). Until the folder is known
    the lines wait in memory. With errors_only, other lines are dropped. It never
    raises: a line that cannot be written is not worth failing over."""

    def __init__(self, engine):
        self.folder = None
        self.only_errors = False
        self.waiting = []
        self.stem = f"desktop-{engine}"
        self.lock = threading.RLock()
        self.day = None
        self.roll = 0

    def place(self, folder, only_errors=False):
        """Where the lines go from now on, the waiting ones first; None keeps them waiting."""
        with self.lock:
            self.folder = Path(folder) if folder else None
            self.only_errors = only_errors
            if self.folder is None:
                return
            waiting, self.waiting = self.waiting, []
            for line in waiting:
                self.write(line)

    def _file(self):
        return self.folder / (f"{self.stem}-{self.day}" + (f".{self.roll}" if self.roll else "") + ".log")

    def _age(self, path):
        day, _, roll = path.name[len(self.stem) + 1:-len(".log")].partition(".")
        return (day, int(roll) if roll.isdigit() else 0)

    def write(self, line):
        with self.lock:
            if self.folder is None:
                self.waiting.append(line)
                del self.waiting[:-LOG_WAITING]
                return
            if self.only_errors and line.get("level") != "error":
                return
            data = json.dumps(line, default=str) + "\n"
            try:
                private_folder(self.folder)
                day = time.strftime("%Y%m%d")
                rolled = False
                if day != self.day:
                    self.day, self.roll = day, 0
                while True:
                    path = self._file()
                    if not path.exists() or path.stat().st_size + len(data) <= LOG_MAX_BYTES:
                        break
                    self.roll += 1
                    rolled = True
                fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
                with os.fdopen(fd, "a", encoding="utf-8") as out:
                    try:
                        os.fchmod(fd, 0o600)
                    except OSError:
                        pass   # a volume that keeps no modes still takes the line
                    out.write(data)
                if rolled:
                    kept = sorted(self.folder.glob(f"{self.stem}-*.log"), key=self._age)
                    for old in kept[:-LOG_KEEP]:
                        old.unlink(missing_ok=True)
            except OSError:
                pass


def server_file_roll(path):
    """The roll number of a server-YYYYMMDD[.N].log, for the newest of a day."""
    _, _, rest = path.name[len("server-"):-len(".log")].partition(".")
    return int(rest) if rest.isdigit() else 0


def last_line(path, size=16384):
    """The last line of a file with something on it, or None."""
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            end = f.tell()
            f.seek(max(0, end - size))
            lines = [line for line in f.read().splitlines() if line.strip()]
    except OSError:
        return None
    return lines[-1].decode("utf-8", "replace") if lines else None


def server_error_file(port):
    """Where a server the guard starts writes its standard error: a private file
    in the guard's own temporary folder, never the log folder, since a traceback or
    a start refusal names file paths and the board's logs promise none. Read only
    for the error page's last 4 KB when a start fails."""
    return Path(tempfile.gettempdir()) / f"facilitator-server-{port}.err"


class Guard:
    def __init__(self, checkout, port, engine, own_board=False, may_move=False, bundle=None, gate=False):
        self.checkout = Path(os.path.realpath(checkout))
        self.port = port
        self.engine = engine
        self.own_board = own_board
        self.may_move = may_move
        self.gate = gate           # the app answers stopping with `gated`, and a restart waits for it
        self.gated = threading.Event()   # set by the app's `gated` line, cleared before each stopping that waits
        self.bundle = bundle
        self.url = f"http://127.0.0.1:{port}/"
        self.adopted = None        # (pid, identity) of the board adopted, while it is attached
        self.look_why = "launch"   # what began the look: launch, retry, lost, stopped, restart
        self.moves = 0             # moves to a free pair since launch or Try again
        self.moved_from = None     # the pair a move left, for the phone link at the next ready
        self.err_path = None       # the running server's standard error file
        self.logs = LogWriter(engine)
        self.out = sys.stdout
        self.out_lock = threading.Lock()
        self.inbox = queue.SimpleQueue()   # reentrant: the signal handlers put into it too
        self.cli = None
        self.state = "idle"        # looking, starting, owned, attached, refused
        self.child = None          # the server this guard started, while it is ours
        self.child_began = 0.0
        self.look_began = 0.0
        self.after_lost = False
        self.stopped = False       # the look follows a stop someone asked for
        self.asked_elsewhere = False
        self.free_since = None
        self.wait_since = None
        self.wait_reason = None
        self.auto_starts = []
        self.attached_pid = None
        self.misses = 0
        self.next_attach_poll = 0.0
        self.watching = False      # refused as stopped, and still looking for the board
        self.bridge_due = True     # the phone link is looked after at the next ready
        self.retry_at = None       # when a Try again that came too soon runs
        self.again_at = None       # when the guard tries a server that stopped while starting again
        self.again_wait = None     # the wait before that try
        self.operator_busy = threading.Lock()   # held while the operator is being started
        self.quitting = False      # Quit began: no operator is started any more

    # ---- speaking -----------------------------------------------------------
    def emit(self, event, **fields):
        line = json.dumps({"event": event, **{k: v for k, v in fields.items() if v is not None}})
        with self.out_lock:
            try:
                self.out.write(line + "\n")
                self.out.flush()
            except (OSError, ValueError):
                pass   # the app is gone; the log still gets the line

    def log(self, kind, level="info", src="guard", **fields):
        line = {"ts": stamp(), "level": level, "kind": kind, "src": src}
        line.update({k: v for k, v in fields.items() if v is not None})
        self.logs.write(line)

    def engine_log(self, obj):
        """One of the app's own lines: it sends kind and fields; the guard adds ts,
        level and src (root S3, S13)."""
        if not isinstance(obj, dict) or not isinstance(obj.get("kind"), str) or not obj["kind"]:
            return
        fields = {k: v for k, v in obj.items() if k not in ("ts", "level", "src", "kind")}
        self.log(obj["kind"], level="error" if obj.get("level") == "error" else "info",
                 src="shell", **fields)

    # ---- listening ----------------------------------------------------------
    def read_input(self):
        try:
            for raw in sys.stdin.buffer:
                line = raw.decode("utf-8", "replace").strip()
                if line == "quit":
                    self.inbox.put(("quit", "command"))
                elif line == "retry":
                    self.inbox.put(("retry", None))
                elif line == "detach":
                    self.inbox.put(("detach", None))
                elif line == "pass" or line.startswith("pass "):
                    self.inbox.put(("pass", line[5:].strip()))
                elif line == "gated":
                    self.gated.set()   # read here, since the main loop is the one waiting for it
                elif line.startswith("log "):
                    try:
                        self.engine_log(json.loads(line[4:]))
                    except ValueError:
                        pass
        except (OSError, ValueError):
            pass
        self.inbox.put(("quit", "end-of-input"))

    def do_pass(self, held):
        """The app window's way through the board's lock: a window cookie's value
        from the board's own command (new_window_pass), its hash added to
        data/window-keys.json, with the cookie whose hash the app named let go,
        given to the app in a pass event with the port whose cookie name it goes
        under. On this pipe alone: the value is never logged, and no route answers
        with it. No value when the command is not loaded or could not write the file. One is made only when the app asks: at its
        first load, after a move and after the board refused it."""
        make = self.cli.new_window_pass if self.cli is not None else None
        value = None
        if make is not None:
            try:
                value = make(held if PASS_HASH.fullmatch(held or "") else None)
            except (Exception, SystemExit):
                value = None
        outcome = "made" if value else "unwritten" if make is not None else "unsupported"
        self.log("pass", level="info" if value else "error", outcome=outcome)
        self.emit("pass", port=self.port, value=value)

    def on_signal(self, signum, frame):
        self.inbox.put(("quit", signal.Signals(signum).name))

    def on_ask(self, signum, frame):
        """With --own-board: SIGUSR1 is facilitator restart, SIGUSR2 facilitator stop,
        and SIGINFO facilitator restart bringing in a new copy of the app, which asks
        the app to close and leave the board running for the new copy to take over."""
        kind = {signal.SIGUSR1: "restart", signal.SIGUSR2: "quit-asked"}.get(signum, "replace-asked")
        self.inbox.put((kind, None))

    # ---- the record the CLI reads (data/desktop-app.json) -------------------
    def write_record(self, running=True):
        """{"engine", "bundle"} and, while the app runs, the app's and this guard's
        pids, each with the start time the kernel gives it (the CLI's
        process_started), and the board's port, and once the board is ready its pid:
        what facilitator run, restart, stop and status read to find the app, and read
        back by pid and start time before anything is signalled. Readable only by this account, replaced
        whole. Only with --own-board."""
        if not self.own_board or self.cli is None:
            return
        record = {"engine": self.engine, "bundle": self.bundle}
        # the tools the install recorded on a Uno board stay, so a restart with
        # no node on its PATH can build Uno again
        try:
            kept = json.loads((Path(self.cli.DATA) / RECORD).read_text())
        except (OSError, ValueError):
            kept = None
        if isinstance(kept, dict):
            record.update({k: kept[k] for k in RECORD_KEPT if isinstance(kept.get(k), str) and kept[k]})
        if running:
            def when(pid):
                got = self.cli.process_started(pid)
                return list(got) if got else None
            app, me = os.getppid(), os.getpid()
            record.update({"app_pid": app, "app_started": when(app), "guard_pid": me, "guard_started": when(me),
                           "port": self.port})
            board = self.child.pid if self.child is not None else self.attached_pid if self.state == "attached" else None
            if board is not None:
                record["board_pid"] = board
        path = Path(self.cli.DATA) / RECORD
        tmp = path.with_name(RECORD + ".tmp")
        try:
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as out:
                os.fchmod(fd, 0o600)
                out.write(json.dumps(record) + "\n")
            os.replace(tmp, path)
        except OSError:
            try:
                tmp.unlink()
            except OSError:
                pass
            self.log("record", level="error", running=running)
            return
        self.log("record", running=running)

    # ---- the board's own module ---------------------------------------------
    def load_cli(self):
        """The board's command, app/facilitator, loaded as a module. The file at the
        checkout's top only hands over to it, replacing the process it runs in, so
        it is never the one loaded."""
        path = self.checkout / "app" / "facilitator"
        try:
            loader = importlib.machinery.SourceFileLoader("facilitator_board_cli", str(path))
            spec = importlib.util.spec_from_loader(loader.name, loader)
            module = importlib.util.module_from_spec(spec)
            loader.exec_module(module)
        except BaseException:
            return " (it could not be loaded)"
        missing = [name for name in NEEDED if not hasattr(module, name)]
        if missing:
            return f" (it has no {missing[0]})"
        if (os.path.realpath(module.CLONE) != str(self.checkout)
                or os.path.realpath(module.HERE) != str(self.checkout / "app")):
            return " (it belongs to another folder)"
        global POLL, START_WAIT, STOP_WAIT
        POLL, START_WAIT, STOP_WAIT = float(module.POLL_EVERY), float(module.START_WAIT), float(module.STOP_WAIT)
        self.cli = module
        # the board's own log folder, data/logs or FACILITATOR_LOG_DIR, as the module works it out
        self.logs.place(module.LOG_DIR, errors_only(module.CONFIG))
        return None

    def place_logs_without_cli(self):
        """Where the log goes when the board's module would not load: the test
        folder, or the board's data/logs when the folder has a data/, else nowhere."""
        named = os.environ.get("FACILITATOR_LOG_DIR")
        data = self.checkout / "data"
        folder = named or (str(data / "logs") if data.is_dir() else None)
        self.logs.place(folder, errors_only(data / "run.config.json"))

    # ---- looking at the ports (root S4, S5) ---------------------------------
    def board_process_alive(self):
        """True when a live process reads back as this board's server, whether it is
        starting, serving or stopping; None when that could not be found out."""
        pgrep = shutil.which("pgrep") or "/usr/bin/pgrep"
        target = str(self.cli.HERE / "server.py")
        try:
            seen = subprocess.run([pgrep, "-f", ere_escape(target)], capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.SubprocessError):
            return None
        if seen.returncode not in (0, 1):
            return None
        for word in seen.stdout.split():
            if word.isdigit() and self.cli.server_identity(int(word)) is not None:
                return True
        return False

    def is_board(self):
        """Whether the port answers /state as a board. Anything else that answers,
        however it answers, is not a board: the cli's reader lets some malformed
        answers through as exceptions (http.client's BadStatusLine is neither an
        OSError nor a ValueError), and a listener speaking no http is still foreign."""
        try:
            return self.cli.board_state(self.port) is not None
        except Exception:
            return False

    def key_turned_away(self):
        """Whether the port answered /state with a 401 to this folder's agent key (the
        CLI's REFUSED): a board that is up, so waiting longer will not bring it
        up. False for any trouble reading."""
        try:
            return self.cli.state(self.port) is self.cli.REFUSED
        except Exception:
            return False

    def board_elsewhere(self):
        """The port this board answers on when it is not this guard's (the CLI's own
        board_elsewhere: the pair data/server.lock names, answering as this folder),
        or None."""
        try:
            return self.cli.board_elsewhere(self.port)
        except Exception:
            return None

    def server_said_stop(self):
        """Whether the board's server ended because it was asked to: the last line
        of today's newest server file is the stop line the server writes on its way
        out, naming a signal (app/server.py, main). A board logging errors only
        writes no stop line, so its stop reads as a loss."""
        try:
            files = sorted(Path(self.cli.LOG_DIR).glob(f"server-{time.strftime('%Y%m%d')}*.log"),
                           key=server_file_roll)
        except (OSError, TypeError):
            return False
        text = last_line(files[-1]) if files else None
        try:
            line = json.loads(text) if text else None
        except ValueError:
            return False
        return isinstance(line, dict) and line.get("kind") == "stop" and line.get("reason") in STOP_SIGNALS

    def classify(self):
        """One look: (verdict, detail). verdict is attach, refuse, free or wait."""
        cli, port = self.cli, self.port
        pids = cli.listener_pids(port)
        bridge = cli.listener_pids(port + 1)
        if pids is None or bridge is None:
            return "wait", "port-unreadable"
        if len(pids) > 1:
            return "refuse", "port-ambiguous"
        if len(pids) == 1:
            pid = next(iter(pids))
            ours = cli.server_identity(pid)
            readable = ours is not None or cli.process_identity(pid) is not None
            board = self.is_board()
            if ours is not None:
                if board:
                    return "attach", {"pid": pid, "verified": True, "bridge": bridge == {pid}, "owner": ours}
                if self.key_turned_away():
                    return "refuse", "key-refused"      # this board's server, up, and not letting us in
                return "wait", "start-timeout"          # this board's server, still loading
            if not readable:
                if board:
                    return "attach", {"pid": pid, "verified": False, "bridge": bridge == {pid}}
                return "wait", "port-foreign"
            return "refuse", "other-board" if board else "port-foreign"
        if bridge:
            if all(cli.server_identity(held) is not None for held in bridge):
                return "wait", "start-timeout"          # this board's server took both ports between the two looks
            return "refuse", "bridge-port-held"
        alive = self.board_process_alive()
        if alive is None:
            return "wait", "port-unreadable"
        if alive:
            return "wait", "start-timeout"              # starting or stopping
        if not (cli.port_binds(port) and cli.port_binds(port + 1)):
            return "wait", "port-foreign"               # held by something the listing cannot show
        return "free", None

    def begin_look(self, why, after_lost, stopped=False):
        self.state = "looking"
        if why != "moved":
            self.look_why = why
        self.look_began = time.monotonic()
        self.after_lost = after_lost
        self.stopped = stopped
        self.asked_elsewhere = False
        self.watching = False
        self.retry_at = None
        self.again_at = None
        self.free_since = None
        self.wait_since = None
        self.wait_reason = None
        self.emit("probing")
        self.log("probe", why=why, port=self.port)

    def look_tick(self):
        now = time.monotonic()
        if not self.asked_elsewhere:
            # a board of this folder's on another pair (the config changed under it)
            # would refuse a second server at its lock; that is said instead
            self.asked_elsewhere = True
            found = self.board_elsewhere()
            if found is not None:
                # with --may-move the board is adopted where it is and the config
                # brought to it, as facilitator run does (place_board)
                if self.may_move and self.write_port(found):
                    self.moved(found, "elsewhere")
                    return
                self.refuse("board-elsewhere", TEXTS["board-elsewhere"].format(found=found, port=self.port))
                return
        try:
            verdict, detail = self.classify()
        except Exception:
            verdict, detail = "wait", "port-unreadable"
        if verdict == "attach":
            self.attach(detail)
            return
        if verdict == "refuse":
            if not self.move_on(detail):
                self.refuse(detail)
            return
        if verdict == "free":
            self.wait_since = None
            if self.stopped:
                # someone stopped the board: whatever brings it back (restart, update,
                # run) is joined, and nothing is started here unasked
                if now - self.look_began >= START_WAIT:
                    self.refuse("board-stopped", watch=True)
                return
            if not self.after_lost:
                self.start(auto=False)
                return
            if self.free_since is None:
                self.free_since = now
            if now - self.free_since >= FREE_BEFORE_START:
                recent = [t for t in self.auto_starts if now - t < AUTO_START_WINDOW]
                self.auto_starts = recent
                if len(recent) >= AUTO_START_LIMIT:
                    self.refuse("keeps-exiting")
                    return
                self.auto_starts.append(now)
                self.start(auto=True)
            return
        self.free_since = None
        if self.wait_since is None:
            self.wait_since = now
        self.wait_reason = detail
        if now - self.wait_since >= START_WAIT:
            if not self.move_on(detail):
                self.refuse(detail)

    # ---- moving to a free pair (--may-move), as facilitator run does --------
    def write_port(self, port):
        """The board's port into its run.config.json through the CLI's own
        write_config_port, which exits when it cannot; False then."""
        try:
            self.cli.write_config_port(port)
        except (Exception, SystemExit):
            self.log("moved", level="error", outcome="config-unwritten")
            return False
        return True

    def move_on(self, reason):
        """A pair held by something else, at a launch or after Try again, with
        --may-move: the next free pair from port + 2 (the CLI's pick_pair), written
        into the config, and the board started there. False when this guard does
        not move it, and the refusal stands."""
        if (not self.may_move or reason not in MOVE_REASONS or self.look_why not in ("launch", "retry")
                or self.moves >= MOVE_TRIES):
            return False
        try:
            new = self.cli.pick_pair(self.port + 2)
        except Exception:
            new = None
        if new is None or not self.write_port(new):
            return False
        self.moves += 1
        self.moved(new, reason)
        return True

    def moved(self, new, why):
        """The board's pair is now new: said to the app, logged, the record
        rewritten, and looked for there. A fixture's server reads its port from
        FACILITATOR_TEST_PORT before the config, so the child's is set too."""
        old = self.port
        self.port = new
        self.url = f"http://127.0.0.1:{new}/"
        if "FACILITATOR_TEST_PORT" in os.environ:
            os.environ["FACILITATOR_TEST_PORT"] = str(new)
        if why != "elsewhere":
            self.moved_from = old
        self.log("moved", why=why, **{"from": old, "to": new})
        self.emit("moved", why=why if why == "elsewhere" else None, **{"from": old, "to": new})
        self.write_record()
        self.begin_look("moved", after_lost=False)

    def attach(self, detail):
        """A board answering on the pair: with --own-board one that reads back as
        this folder's server is adopted, which Quit then stops; one that cannot be
        read back is only attached, and never signalled."""
        cli = self.cli
        adopt = self.own_board and detail["verified"] and detail.get("owner") is not None
        mode = "adopted" if adopt else "attached"
        self.adopted = detail["owner"] if adopt else None
        self.state = "attached"
        self.watching = False
        self.attached_pid = detail["pid"]
        self.misses = 0
        self.next_attach_poll = time.monotonic() + ATTACH_POLL
        ms = int((time.monotonic() - self.look_began) * 1000)
        self.log("adopt" if adopt else "attach", pid=detail["pid"], verified=detail["verified"],
                 bridge=None if detail["bridge"] else "not-owned")
        self.log("ready", mode=mode, pid=detail["pid"], verified=detail["verified"], ms=ms)
        self.emit("ready", mode=mode, url=self.url, pid=detail["pid"], verified=detail["verified"], ms=ms,
                  why=self.look_why)
        self.after_ready()

    def refuse(self, reason, text=None, watch=False):
        """The error page's refusal. A server that stopped while starting is tried
        again by the guard itself, AGAIN_FIRST later, and twice as long after each of
        its own tries that fails, so a cause that clears (Tailscale still starting at
        login) brings the board up without a press, and one that does not is never
        hammered. The event says in how many seconds (again_in)."""
        now = time.monotonic()
        self.state = "refused"
        self.watching = watch
        self.next_attach_poll = now + ATTACH_POLL
        if text is None:
            text = TEXTS[reason].format(port=self.port, bridge=self.port + 1, wait=START_WAIT,
                                        limit=AUTO_START_LIMIT + 1, window=AUTO_START_WINDOW / 60,
                                        detail="", status="unknown")
        again_in = None
        if reason == "server-exited":
            calm = self.look_why == "again" and self.again_wait is not None
            self.again_wait = min(self.again_wait * 2, AGAIN_MAX) if calm else AGAIN_FIRST
            self.again_at = now + self.again_wait
            again_in = int(self.again_wait)
        self.log("refused", level="error", reason=reason, again_in=again_in)
        self.emit("refused", reason=reason, text=text, again_in=again_in)

    def watch_tick(self):
        """Refused as stopped: a board that comes back (facilitator run, restart or
        update) is joined, which takes the error page away by itself."""
        now = time.monotonic()
        if now < self.next_attach_poll:
            return
        self.next_attach_poll = now + ATTACH_POLL
        try:
            verdict, detail = self.classify()
        except Exception:
            return
        if verdict == "attach":
            self.look_began = now
            self.attach(detail)

    # ---- this Mac's operator (the board's command starts and stops it) --------
    def keep_operator(self):
        """With --own-board: the operator running for the board on this pair, on a
        thread of its own, since starting it can take seconds and quitting must not
        wait for it. One that runs already is left as it is and told where the board
        is. Never anything on the app's pipe."""
        if not self.own_board:
            return
        threading.Thread(target=self.start_operator, args=(self.cli, self.port), daemon=True).start()

    def start_operator(self, cli, port):
        if self.quitting or not self.operator_busy.acquire(blocking=False):
            return
        try:
            started = self.operator_started(cli, port) if not self.quitting else None
            if started is None:
                return
        except (Exception, SystemExit):
            started = False
        finally:
            self.operator_busy.release()
        self.log("operator", level="info" if started else "error", outcome="running" if started else "not-started")

    def operator_started(self, cli, port):
        """The board's command starts the operator. It tells the operator nothing
        of the agents: the operator starts each one's program itself, on the copy
        of Node the app put in its folder, whichever app or none started it."""
        return cli.start_operator(port)

    def stop_operator(self):
        """Quit: the operator stopped, which ends its agents (do_quit runs this
        beside the board's stop)."""
        cli = self.cli
        if not self.own_board or cli is None:
            return
        self.quitting = True
        # a start still under way finishes first, so it cannot outlive this stop
        with self.operator_busy:
            pass
        try:
            stopped = cli.stop_operator()
        except (Exception, SystemExit):
            self.log("operator", level="error", outcome="not-stopped")
            return
        self.log("operator", outcome="stopped" if stopped else "none")

    # ---- the phone link (root M6) -------------------------------------------
    def after_ready(self):
        """What facilitator run does once the board is up: on a checkout with a
        phone password, the phone link is left on, through the board's own command
        and its checks. Once a launch and once after each Try again, on a thread of
        its own, since Tailscale can be slow and quitting must not wait for it. The
        record is written again first, now naming the board's pid, and the guard's
        own tries start from AGAIN_FIRST again."""
        self.write_record()
        self.again_wait = None
        self.keep_operator()
        if not self.bridge_due:
            return
        self.bridge_due = False
        moved_from, self.moved_from = self.moved_from, None
        threading.Thread(target=self.follow_bridge, args=(self.cli, self.port, moved_from), daemon=True).start()

    def follow_bridge(self, cli, port, moved_from=None):
        """One bridge line with an outcome word; never the tailnet's name, which the
        board's own bridge file leaves out too. After a move, the phone's rule is
        first pointed at the new pair, as facilitator run does (repoint_bridge); a
        repoint that says why it could not leaves the link as it is."""
        try:
            if moved_from is not None:
                linked, problem = cli.repoint_bridge(moved_from, port)
                if problem:
                    self.log("bridge", level="error", outcome="not-moved")
                    return
                if linked:
                    self.log("bridge", outcome="moved")
            if not cli.bridge_set_up():
                self.log("bridge", outcome="not-set-up")
                return
            said = cli.follow_bridge("on", port)
        except (Exception, SystemExit):
            self.log("bridge", level="error", outcome="failed")
            return
        if said is None:
            self.log("bridge", outcome="on")
        else:
            self.log("bridge", level="error", outcome="off")

    # ---- starting a server (root S4) ----------------------------------------
    def server_env(self):
        env = dict(os.environ)
        env["PATH"] = server_path()
        return env

    def watch(self, child):
        """The waiter: tells the main loop when this child has ended."""
        try:
            child.wait()
        except Exception:
            pass
        self.inbox.put(("exit", child))

    def open_error_file(self):
        """The server's standard error: a fresh private file (server_error_file),
        not a pipe, so a server that outlives this guard can still write there.
        Never through a link. None when it cannot be made, and the error page then
        says the exit status alone."""
        path = server_error_file(self.port)
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_APPEND | os.O_NOFOLLOW, 0o600)
        except OSError:
            self.err_path = None
            return None
        try:
            os.fchmod(fd, 0o600)
        except OSError:
            pass
        self.err_path = path
        return fd

    def drop_error_file(self, port=None):
        """The file goes once the guard is done with that server."""
        path = server_error_file(port) if port is not None else self.err_path
        if port is None:
            self.err_path = None
        if path is None:
            return
        try:
            path.unlink()
        except OSError:
            pass

    def tail_text(self):
        """The last 4 KB of the server's standard error, from its file."""
        if self.err_path is None:
            return ""
        try:
            with open(self.err_path, "rb") as f:
                f.seek(0, os.SEEK_END)
                f.seek(max(0, f.tell() - STDERR_TAIL))
                raw = f.read()
        except OSError:
            return ""
        text = raw.decode("utf-8", "replace").strip()
        return text.encode("utf-8")[-STDERR_TAIL:].decode("utf-8", "ignore").strip()

    def start(self, auto):
        argv = [self.cli.server_python(), str(self.cli.HERE / "server.py")]
        err = self.open_error_file()
        try:
            child = subprocess.Popen(argv, cwd=str(self.cli.HERE), env=self.server_env(),
                                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                     stderr=err if err is not None else subprocess.DEVNULL, start_new_session=True)
        except OSError:
            self.drop_error_file()
            self.refuse("server-exited", "The board server could not be started.")
            return
        finally:
            if err is not None:
                os.close(err)
        self.child = child
        self.child_began = time.monotonic()
        threading.Thread(target=self.watch, args=(child,), daemon=True).start()
        self.state = "starting"
        self.log("auto-start" if auto else "start", pid=child.pid,
                 count=len(self.auto_starts) if auto else None)
        self.emit("starting", pid=child.pid)

    def child_ended(self):
        return self.child is not None and self.child.poll() is not None

    def start_tick(self):
        child = self.child
        if child.poll() is not None:
            text = self.tail_text() or TEXTS["server-exited"].format(status=child.returncode)
            self.child = None
            self.drop_error_file()
            self.refuse("server-exited", text)
            return
        cli = self.cli
        if self.is_board():
            pids = cli.listener_pids(self.port)
            bridge = cli.listener_pids(self.port + 1)
            if pids == {child.pid} and bridge == {child.pid}:
                self.state = "owned"
                ms = int((time.monotonic() - self.child_began) * 1000)
                self.log("ready", mode="owned", pid=child.pid, ms=ms)
                self.emit("ready", mode="owned", url=self.url, pid=child.pid, ms=ms, why=self.look_why)
                self.after_ready()
                return
            if pids and child.pid not in pids:
                # somebody else answers on the port: stop our own child and look again
                self.stop_child()
                self.begin_look("other-answered", after_lost=False)
                return
        if time.monotonic() - self.child_began >= START_WAIT:
            self.refuse("start-timeout")   # the child stays ours; retry or quit stops it

    # ---- watching (root S6) -------------------------------------------------
    def on_owned_exit(self):
        code = self.child.returncode
        self.child = None
        self.drop_error_file()
        # the server's ordinary end, 0, comes only from a signal the guard did not
        # send (facilitator stop, restart or update); anything else is a crash
        stopped = code == 0
        self.log("lost", mode="owned", code=code, stopped=True if stopped else None)
        self.emit("lost", mode="owned")
        self.begin_look("stopped" if stopped else "lost", after_lost=True, stopped=stopped)

    def attached_tick(self):
        now = time.monotonic()
        if now < self.next_attach_poll:
            return
        self.next_attach_poll = now + ATTACH_POLL
        if self.is_board():
            self.misses = 0
            return
        self.misses += 1
        if self.misses >= LOST_AFTER:
            stopped = self.server_said_stop()
            mode = "adopted" if self.adopted is not None else "attached"
            self.adopted = None
            self.log("lost", mode=mode, stopped=True if stopped else None)
            self.emit("lost", mode=mode)
            self.begin_look("stopped" if stopped else "lost", after_lost=True, stopped=stopped)

    # ---- stopping (root S12) ------------------------------------------------
    def stop_child(self):
        """One SIGTERM to our own child, then up to STOP_WAIT for it to end and both
        ports to be free. (stopped, ms). Never SIGKILL, never a process group."""
        child = self.child
        began = time.monotonic()
        if child.poll() is None:
            try:
                child.send_signal(signal.SIGTERM)
            except (ProcessLookupError, OSError):
                pass
        deadline = began + STOP_WAIT
        while True:
            ended = child.poll() is not None
            if ended:
                pids = self.cli.listener_pids(self.port)
                bridge = self.cli.listener_pids(self.port + 1)
                if pids == set() and bridge == set():
                    break
            if time.monotonic() >= deadline:
                if not ended:
                    return False, int((time.monotonic() - began) * 1000)
                break
            time.sleep(POLL)
        self.child = None
        self.drop_error_file()
        return True, int((time.monotonic() - began) * 1000)

    def stop_adopted(self):
        """An adopted board stopped as the CLI stops one (B1): the listener read
        back as this folder's server by its server_process, which must still be the
        process adopted, then its stop_server, which reads the identity again in the
        moment before one SIGTERM and waits for the port; then the phone's port must
        come free too. (stopped, ms). Never SIGKILL."""
        cli = self.cli
        began = time.monotonic()

        def ms():
            return int((time.monotonic() - began) * 1000)
        try:
            owner, refusal = cli.server_process(self.port)
        except Exception:
            owner, refusal = None, "unreadable"
        if owner is None and refusal is None:
            self.adopted = None   # nothing listens any more: it is already gone
            return True, ms()
        if owner is None or owner != self.adopted:
            return False, ms()
        try:
            said = cli.stop_server(owner, self.port, STOP_WAIT)
        except Exception:
            said = "failed"
        if said:
            return False, ms()
        deadline = time.monotonic() + 2.0
        while cli.listener_pids(self.port + 1) != set() and time.monotonic() < deadline:
            time.sleep(POLL)
        if cli.listener_pids(self.port + 1) != set():
            return False, ms()
        self.adopted = None
        self.drop_error_file(self.port)   # one an earlier guard of this app opened for it
        return True, ms()

    def holds_board(self):
        """Whether a stop would signal a board: an owned child, or an adopted one."""
        return self.child is not None or (self.state == "attached" and self.adopted is not None)

    def say_stopping(self):
        """The board is about to be stopped: say stopping, and with --gate wait up
        to GATE_WAIT for the app's `gated`, its word that its window has stopped
        sending to the board's address (the window's pass and requests would go to
        whatever takes the port while the board is down). The wait ends on the app's
        line or at the bound, whichever comes first; a restart goes on either way."""
        self.gated.clear()
        self.emit("stopping")
        if self.gate:
            heard = self.gated.wait(GATE_WAIT)
            self.log("gate", heard=heard)

    def mode_now(self):
        if self.child is not None:
            return "owned"
        if self.state == "attached":
            return "adopted" if self.adopted is not None else "attached"
        return "none"

    def stop_board(self):
        """The owned child, or the adopted board: (tried, stopped, ms)."""
        if self.child is not None:
            return (True,) + self.stop_child()
        if self.state == "attached" and self.adopted is not None:
            return (True,) + self.stop_adopted()
        return False, True, 0

    def do_quit(self, why):
        self.log("quit", why=why, mode=self.mode_now())
        # the operator's stop starts first, on a thread of its own, and runs beside the board's:
        # it ends every agent the operator keeps (the end of its agents is what Quit means for
        # them), which takes seconds, and both must finish inside the app's wait for the guard
        self.quitting = True
        stopper = threading.Thread(target=self.stop_operator, daemon=True)
        stopper.start()
        if self.holds_board():
            self.emit("stopping")   # the app is closing: nothing waits for it
            _, stopped, ms = self.stop_board()
            if stopped:
                self.log("stopped", ms=ms)
                self.emit("stopped", ms=ms)
            else:
                self.log("stop-refused", level="error", waited_ms=ms)
                self.emit("stop-refused", text=STOP_REFUSED_TEXT.format(wait=STOP_WAIT))
        stopper.join()
        self.write_record(running=False)
        self.emit("bye")

    def do_detach(self):
        """With --own-board, `detach`: the app is closing so a new copy of it can take
        the board over (facilitator restart, SIGINFO). The board is left running as
        an app's death leaves it, the record says the app is not running, and the
        guard ends with bye."""
        self.log("detached", mode=self.mode_now(),
                 pid=self.child.pid if self.child is not None else self.attached_pid)
        self.write_record(running=False)
        self.emit("bye")

    def do_orphan(self):
        """With --own-board, the end of input with no quit before it: the app died
        (a crash, Force Quit, SIGKILL). The board is left running for the phone and
        the agents, the record says the app is not running, and the guard ends
        without a word more; the next launch adopts the board."""
        self.log("orphaned", mode=self.mode_now(), pid=self.child.pid if self.child is not None else self.attached_pid)
        self.write_record(running=False)

    def do_restart(self):
        """SIGUSR1, facilitator restart while the app runs (B3): the board stopped,
        owned or adopted, the board's command loaded again so an update's rules
        apply, and a server started as this guard's own. In the refused or stopped
        states it starts one, as Try again does. A board that cannot be read back is
        never signalled."""
        self.log("restart", mode=self.mode_now())
        if self.state == "attached" and self.adopted is None:
            self.refuse("restart-unreadable", TEXTS["restart-unreadable"].format(port=self.port))
            return
        if self.holds_board():
            self.say_stopping()
        tried, stopped, ms = self.stop_board()
        if not stopped:
            self.log("stop-refused", level="error", waited_ms=ms)
            self.emit("stop-refused", text=STOP_REFUSED_TEXT.format(wait=STOP_WAIT))
            self.refuse("start-timeout")
            return
        if tried:
            self.log("stopped", ms=ms)
        detail = self.load_cli()
        if detail is not None:
            self.cli = None
            self.refuse("incompatible-board", TEXTS["incompatible-board"].format(detail=detail))
            return
        self.auto_starts = []
        self.begin_look("restart", after_lost=False)

    def do_retry(self):
        if self.child is not None:
            self.say_stopping()
            stopped, ms = self.stop_child()
            if not stopped:
                self.log("stop-refused", level="error", waited_ms=ms)
                self.emit("stop-refused", text=STOP_REFUSED_TEXT.format(wait=STOP_WAIT))
                self.refuse("start-timeout")
                return
            self.log("stopped", ms=ms)
        self.auto_starts = []
        self.moves = 0
        self.bridge_due = True
        if self.cli is None:
            detail = self.load_cli()
            if detail is not None:
                self.refuse("incompatible-board", TEXTS["incompatible-board"].format(detail=detail))
                return
            self.write_record()
        self.begin_look("retry", after_lost=False)

    def ask_retry(self):
        """Try again. One sooner than RETRY_GAP after the last start waits until then,
        and more while it waits join it, so a server that stops at once is not
        started over as fast as the button can be pressed."""
        due = self.child_began + RETRY_GAP
        if self.child_began and time.monotonic() < due:
            if self.retry_at is None:
                self.log("retry", held_ms=int((due - time.monotonic()) * 1000))
            self.retry_at = due
            return
        self.do_retry()

    # ---- the loop -----------------------------------------------------------
    def timeout(self):
        if self.state in ("looking", "starting"):
            return POLL
        due = [t for t in (self.retry_at, self.again_at) if t is not None]
        if self.state == "attached" or (self.state == "refused" and self.watching):
            due.append(self.next_attach_poll)
        if due:
            return max(0.0, min(due) - time.monotonic())
        return 1.0   # owned and refused wait on the waiter and the app

    def tick(self):
        now = time.monotonic()
        if self.retry_at is not None and now >= self.retry_at:
            self.do_retry()
            return
        if self.state == "refused" and self.again_at is not None and now >= self.again_at:
            self.begin_look("again", after_lost=False)
            return
        if self.state == "looking":
            self.look_tick()
        elif self.state == "starting":
            self.start_tick()
        elif self.state == "attached":
            self.attached_tick()
        elif self.state == "owned" and self.child_ended():
            self.on_owned_exit()
        elif self.state == "refused" and self.watching:
            self.watch_tick()

    def run(self):
        for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            signal.signal(signum, self.on_signal)
        if self.own_board:
            for signum in (signal.SIGUSR1, signal.SIGUSR2, signal.SIGINFO):
                signal.signal(signum, self.on_ask)
        # standard output is the app's event channel and nothing else's: the
        # board's module is told it is printing to nowhere
        self.out = sys.stdout
        sys.stdout = open(os.devnull, "w")
        # the guard looks things up on the server's own PATH, so the board's
        # command finds the same tailscale the server does
        os.environ["PATH"] = server_path()
        # Tailscale's Mac app is also its command, and acts as the command only when
        # it sees a terminal's variables (TERM, SHLVL, TERM_PROGRAM, PS1). an app
        # opened from Finder or at login has none, so without this every tailscale
        # call of the server's and the command's runs as the app instead and
        # answers nothing. Tailscale's own switch for this says it outright
        os.environ["TAILSCALE_BE_CLI"] = "1"
        self.emit("hello", protocol=PROTOCOL)
        threading.Thread(target=self.read_input, daemon=True).start()
        detail = self.load_cli()
        if detail is not None:
            self.place_logs_without_cli()
            self.refuse("incompatible-board", TEXTS["incompatible-board"].format(detail=detail))
        else:
            self.write_record()
            self.begin_look("launch", after_lost=False)
        while True:
            try:
                kind, value = self.inbox.get(timeout=self.timeout())
            except queue.Empty:
                kind, value = None, None
            if kind == "quit" and value == "end-of-input" and self.own_board:
                self.do_orphan()
                return 0
            if kind == "quit" or (kind == "detach" and not self.own_board):
                self.do_quit(value or "command")
                return 0
            if kind == "detach":
                self.do_detach()
                return 0
            if kind == "retry":
                self.ask_retry()
                continue
            if kind == "pass":
                self.do_pass(value)
                continue
            if kind == "restart":
                self.do_restart()
                continue
            if kind in ("quit-asked", "replace-asked"):
                self.log(kind)
                self.emit(kind)
                continue
            if kind == "exit":
                if value is self.child and self.state == "owned":
                    self.on_owned_exit()
                    continue
            self.tick()


def main(argv=None):
    parser = argparse.ArgumentParser(description="the board guard")
    parser.add_argument("--checkout", required=True)
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--engine", required=True, choices=("electron", "tauri"))
    parser.add_argument("--own-board", action="store_true")
    parser.add_argument("--may-move", action="store_true")
    parser.add_argument("--gate", action="store_true")
    parser.add_argument("--bundle")
    args = parser.parse_args(argv)
    if not 1024 <= args.port <= 65534:
        parser.error("the port must be from 1024 to 65534")
    if (args.may_move or args.bundle or args.gate) and not args.own_board:
        parser.error("--may-move, --gate and --bundle go with --own-board")
    return Guard(args.checkout, args.port, args.engine, own_board=args.own_board, may_move=args.may_move,
                 bundle=args.bundle, gate=args.gate).run()


if __name__ == "__main__":
    code = main()
    # every line is already written and flushed; leave without the interpreter's
    # shutdown, which aborts while the input thread is still blocked reading stdin
    try:
        sys.stdout.flush()
    except (OSError, ValueError):
        pass
    os._exit(code)
