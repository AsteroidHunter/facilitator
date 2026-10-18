#!/usr/bin/env python3
"""The board guard: the one small program both Mac apps start. It finds, starts,
joins, watches and stops the board's server, and talks to the app over its
standard input and output (root plan, Architecture S3 to S6, S12 and S13).

    <folder>/data/.venv/bin/python3 board_guard.py --checkout <folder> --port <port> --engine electron|tauri

<folder> is the board's checkout, the folder that was cloned: the program in
app/ and everything the board writes in data/ beside it.

Output: one JSON object per line, {"event": <name>, ...fields}, flushed after each
line: hello, probing, starting, ready, lost, refused, stopping, stopped,
stop-refused, bye. Nothing else ever reaches standard output: what the board's
own module might print goes nowhere.

Input: one command per line. `quit` stops a server this guard started and ends;
`retry` is the error page's Try again; `log {...}` is one of the app's own log
lines. The end of input means quit, and so do SIGINT, SIGTERM and SIGHUP, which is
how a crashed or force-quit app still stops the server it owned: its end of the
pipe closes.

The guard signals nothing but its own child, through its own process handle, and
only with SIGTERM. A server it did not start is never signalled. A server that
someone else stopped (facilitator stop, restart or update) is joined again when it
comes back and never started again unasked. It is the only writer of
desktop-<engine>-YYYYMMDD.log. Standard library only.
"""

import argparse
import importlib.machinery
import importlib.util
import json
import os
import queue
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

# the board's own facilitator module is loaded below; it must leave no bytecode
# in the board folder
sys.dont_write_bytecode = True

# ---- the constants, the same in both builds (root S3) ------------------------
POLL = 0.1                  # the CLI's POLL_EVERY; read from the board's module
START_WAIT = 20.0           # the CLI's START_WAIT; read from the board's module
STOP_WAIT = 10.0            # the CLI's STOP_WAIT; read from the board's module
ATTACH_POLL = 2.0           # how often an attached board is asked for its state
LOST_AFTER = 3              # missed polls in a row before an attached board is lost
FREE_BEFORE_START = 10.0    # both ports free this long after a loss before starting again
AUTO_START_LIMIT = 3        # starts after a loss allowed within AUTO_START_WINDOW
AUTO_START_WINDOW = 600.0
STDERR_TAIL = 4096          # bytes of the server's standard error kept for the error page
PROTOCOL = 1
FIXED_PATH = "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
LOG_MAX_BYTES = 5 * 1024 * 1024   # the server's own limits (app/server.py, LOG_MAX_BYTES)
LOG_KEEP = 30
LOG_WAITING = 500           # lines held in memory until the log folder is known
STOP_SIGNALS = ("SIGTERM", "SIGINT", "SIGHUP")   # a server's stop line naming one of these was asked to stop

# what the board's facilitator module must offer (root S3)
NEEDED = ("HERE", "CLONE", "DATA", "CONFIG", "LOG_DIR", "server_python", "listener_pids",
          "process_identity", "server_identity", "board_state", "port_binds", "STOP_WAIT",
          "START_WAIT", "POLL_EVERY")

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


class Guard:
    def __init__(self, checkout, port, engine):
        self.checkout = Path(os.path.realpath(checkout))
        self.port = port
        self.engine = engine
        self.url = f"http://127.0.0.1:{port}/"
        self.logs = LogWriter(engine)
        self.out = sys.stdout
        self.out_lock = threading.Lock()
        self.inbox = queue.SimpleQueue()   # reentrant: the signal handlers put into it too
        self.cli = None
        self.state = "idle"        # looking, starting, owned, attached, refused
        self.child = None          # the server this guard started, while it is ours
        self.child_began = 0.0
        self.tail = b""
        self.tail_lock = threading.Lock()
        self.drainer = None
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
                elif line.startswith("log "):
                    try:
                        self.engine_log(json.loads(line[4:]))
                    except ValueError:
                        pass
        except (OSError, ValueError):
            pass
        self.inbox.put(("quit", "end-of-input"))

    def on_signal(self, signum, frame):
        self.inbox.put(("quit", signal.Signals(signum).name))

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

    def board_elsewhere(self):
        """The port this board answers on when it is not this guard's (the CLI's own
        board_elsewhere: the pair data/server.lock names, answering as this folder),
        or None, also for a module too old to ask."""
        ask = getattr(self.cli, "board_elsewhere", None)
        if ask is None:
            return None
        try:
            return ask(self.port)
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
                    return "attach", {"pid": pid, "verified": True, "bridge": bridge == {pid}}
                return "wait", "start-timeout"          # this board's server, still loading
            if not readable:
                if board:
                    return "attach", {"pid": pid, "verified": False, "bridge": bridge == {pid}}
                return "wait", "port-foreign"
            return "refuse", "other-board" if board else "port-foreign"
        if bridge:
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
        self.look_began = time.monotonic()
        self.after_lost = after_lost
        self.stopped = stopped
        self.asked_elsewhere = False
        self.watching = False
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
            self.refuse(detail)

    def attach(self, detail):
        self.state = "attached"
        self.watching = False
        self.attached_pid = detail["pid"]
        self.misses = 0
        self.next_attach_poll = time.monotonic() + ATTACH_POLL
        ms = int((time.monotonic() - self.look_began) * 1000)
        self.log("attach", pid=detail["pid"], verified=detail["verified"],
                 bridge=None if detail["bridge"] else "not-owned")
        self.log("ready", mode="attached", pid=detail["pid"], verified=detail["verified"], ms=ms)
        self.emit("ready", mode="attached", url=self.url, pid=detail["pid"], verified=detail["verified"], ms=ms)
        self.after_ready()

    def refuse(self, reason, text=None, watch=False):
        self.state = "refused"
        self.watching = watch
        self.next_attach_poll = time.monotonic() + ATTACH_POLL
        if text is None:
            text = TEXTS[reason].format(port=self.port, bridge=self.port + 1, wait=START_WAIT,
                                        limit=AUTO_START_LIMIT + 1, window=AUTO_START_WINDOW / 60,
                                        detail="", status="unknown")
        self.log("refused", level="error", reason=reason)
        self.emit("refused", reason=reason, text=text)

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

    # ---- the phone link (root M6) -------------------------------------------
    def after_ready(self):
        """What facilitator run does once the board is up: on a checkout with a
        phone password, the phone link is left on, through the board's own command
        and its checks. Once a launch and once after each Try again, on a thread of
        its own, since Tailscale can be slow and quitting must not wait for it."""
        if not self.bridge_due:
            return
        self.bridge_due = False
        cli = self.cli
        if not (hasattr(cli, "bridge_set_up") and hasattr(cli, "follow_bridge")):
            return
        threading.Thread(target=self.follow_bridge, args=(cli, self.port), daemon=True).start()

    def follow_bridge(self, cli, port):
        """One bridge line with an outcome word; never the tailnet's name, which the
        board's own bridge file leaves out too."""
        try:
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

    def drain(self, stream):
        """Read the server's standard error for its whole life, keeping the tail: a
        pipe nobody reads would block the server once its buffer filled (root S4)."""
        try:
            while True:
                chunk = stream.read1(65536)
                if not chunk:
                    break
                with self.tail_lock:
                    self.tail = (self.tail + chunk)[-STDERR_TAIL:]
        except (OSError, ValueError):
            pass
        finally:
            try:
                stream.close()
            except OSError:
                pass

    def watch(self, child):
        """The waiter: tells the main loop when this child has ended."""
        try:
            child.wait()
        except Exception:
            pass
        self.inbox.put(("exit", child))

    def tail_text(self):
        with self.tail_lock:
            raw = self.tail
        text = raw.decode("utf-8", "replace").strip()
        return text.encode("utf-8")[-STDERR_TAIL:].decode("utf-8", "ignore").strip()

    def start(self, auto):
        argv = [self.cli.server_python(), str(self.cli.HERE / "server.py")]
        with self.tail_lock:
            self.tail = b""
        try:
            child = subprocess.Popen(argv, cwd=str(self.cli.HERE), env=self.server_env(),
                                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                     stderr=subprocess.PIPE, start_new_session=True)
        except OSError:
            self.refuse("server-exited", "The board server could not be started.")
            return
        self.child = child
        self.child_began = time.monotonic()
        self.drainer = threading.Thread(target=self.drain, args=(child.stderr,), daemon=True)
        self.drainer.start()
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
            if self.drainer is not None:
                self.drainer.join(timeout=2.0)
            text = self.tail_text() or TEXTS["server-exited"].format(status=child.returncode)
            self.child = None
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
                self.emit("ready", mode="owned", url=self.url, pid=child.pid, ms=ms)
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
        if self.drainer is not None:
            self.drainer.join(timeout=2.0)
        self.child = None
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
            self.log("lost", mode="attached", stopped=True if stopped else None)
            self.emit("lost", mode="attached")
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
        if self.drainer is not None:
            self.drainer.join(timeout=2.0)
        self.child = None
        return True, int((time.monotonic() - began) * 1000)

    def do_quit(self, why):
        self.log("quit", why=why, mode=("owned" if self.child is not None else
                                        "attached" if self.state == "attached" else "none"))
        if self.child is not None:
            self.emit("stopping")
            stopped, ms = self.stop_child()
            if stopped:
                self.log("stopped", ms=ms)
                self.emit("stopped", ms=ms)
            else:
                self.log("stop-refused", level="error", waited_ms=ms)
                self.emit("stop-refused", text=STOP_REFUSED_TEXT.format(wait=STOP_WAIT))
        self.emit("bye")

    def do_retry(self):
        if self.child is not None:
            stopped, ms = self.stop_child()
            if not stopped:
                self.log("stop-refused", level="error", waited_ms=ms)
                self.emit("stop-refused", text=STOP_REFUSED_TEXT.format(wait=STOP_WAIT))
                self.refuse("start-timeout")
                return
            self.log("stopped", ms=ms)
        self.auto_starts = []
        self.bridge_due = True
        if self.cli is None:
            detail = self.load_cli()
            if detail is not None:
                self.refuse("incompatible-board", TEXTS["incompatible-board"].format(detail=detail))
                return
        self.begin_look("retry", after_lost=False)

    # ---- the loop -----------------------------------------------------------
    def timeout(self):
        if self.state in ("looking", "starting"):
            return POLL
        if self.state == "attached" or (self.state == "refused" and self.watching):
            return max(0.0, self.next_attach_poll - time.monotonic())
        return 1.0   # owned and refused wait on the waiter and the app

    def tick(self):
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
        # standard output is the app's event channel and nothing else's: the
        # board's module is told it is printing to nowhere
        self.out = sys.stdout
        sys.stdout = open(os.devnull, "w")
        # the guard looks things up on the server's own PATH, so the board's
        # command finds the same tailscale the server does
        os.environ["PATH"] = server_path()
        self.emit("hello", protocol=PROTOCOL)
        threading.Thread(target=self.read_input, daemon=True).start()
        detail = self.load_cli()
        if detail is not None:
            self.place_logs_without_cli()
            self.refuse("incompatible-board", TEXTS["incompatible-board"].format(detail=detail))
        else:
            self.begin_look("launch", after_lost=False)
        while True:
            try:
                kind, value = self.inbox.get(timeout=self.timeout())
            except queue.Empty:
                kind, value = None, None
            if kind == "quit":
                self.do_quit(value)
                return 0
            if kind == "retry":
                self.do_retry()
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
    args = parser.parse_args(argv)
    if not 1024 <= args.port <= 65534:
        parser.error("the port must be from 1024 to 65534")
    return Guard(args.checkout, args.port, args.engine).run()


if __name__ == "__main__":
    code = main()
    # every line is already written and flushed; leave without the interpreter's
    # shutdown, which aborts while the input thread is still blocked reading stdin
    try:
        sys.stdout.flush()
    except (OSError, ValueError):
        pass
    os._exit(code)
