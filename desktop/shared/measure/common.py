"""What the measurement scripts share (root plan, Architecture S17 and Testing Strategy).

Every script is run with the worktree's python3 from the worktree's root:

    data/.venv/bin/python3 desktop/shared/measure/<name>.py --engine electron|tauri --bundle <app>
        --fixture <judging fixture> --out <file> [--runs 3] [--other-exit <file>] [--detach]

Each sample is appended to --out as one JSON line the moment it is taken, with the
time, os.getloadavg() and whether the other build's exit-code.txt exists; the last
line is the summary (medians and every sample) or {"error": ...}. --detach starts
the same script again in a session of its own and returns at once with its pid.

The scripts reach the app only through its engine hook (desktop/<engine>/hook.json)
and read the machine only with ps, lsof, footprint, vmmap, du and ditto.
"""

import argparse
import calendar
import importlib.machinery
import importlib.util
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path

WORKTREE = Path(__file__).resolve().parents[3]
SHARED = WORKTREE / "desktop" / "shared"
PROBES = SHARED / "probes"


def _load(name, path):
    loader = importlib.machinery.SourceFileLoader(name, str(path))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


sys.dont_write_bytecode = True
fixtures = _load("make_fixture", SHARED / "fixtures" / "make_fixture.py")


class MeasureError(Exception):
    pass


def parser(description):
    p = argparse.ArgumentParser(description=description)
    p.add_argument("--engine", required=True, choices=("electron", "tauri"))
    p.add_argument("--bundle", required=True)
    p.add_argument("--fixture", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--runs", type=int, default=3)
    p.add_argument("--other-exit")
    p.add_argument("--detach", action="store_true")
    return p


def detach_if_asked(args, argv=None):
    """With --detach, start this same script again in its own session, with the same
    options less --detach, and leave; the caller then waits and reads --out."""
    if not args.detach:
        return
    argv = list(sys.argv[1:] if argv is None else argv)
    argv = [a for a in argv if a != "--detach"]
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    log = open(str(out) + ".stderr", "a")
    child = subprocess.Popen([sys.executable, str(Path(sys.argv[0]).resolve())] + argv,
                             cwd=str(WORKTREE), stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                             start_new_session=True)
    print(json.dumps({"detached": True, "pid": child.pid, "out": str(out)}))
    sys.exit(0)


class Out:
    """The --out file: one JSON line per sample, then the summary."""

    def __init__(self, args, name):
        self.path = Path(args.out)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.other = Path(args.other_exit) if args.other_exit else None
        self.name = name
        self.samples = []

    def stamp(self):
        return {"time": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "epoch_ms": int(time.time() * 1000),
                "loadavg": [round(x, 2) for x in os.getloadavg()],
                "other_ended": bool(self.other and self.other.exists())}

    def sample(self, **fields):
        line = {"script": self.name, "sample": True, **self.stamp(), **fields}
        self.samples.append(line)
        with self.path.open("a") as out:
            out.write(json.dumps(line) + "\n")
        return line

    def summary(self, **fields):
        line = {"script": self.name, "summary": True, **self.stamp(), **fields}
        with self.path.open("a") as out:
            out.write(json.dumps(line) + "\n")
        print(json.dumps(line))
        return line

    def error(self, text):
        line = {"script": self.name, "error": text, **self.stamp()}
        with self.path.open("a") as out:
            out.write(json.dumps(line) + "\n")
        print(json.dumps(line))


def median(values):
    values = [v for v in values if isinstance(v, (int, float))]
    return statistics.median(values) if values else None


def spread_over(values, limit=0.2):
    """True when the runs differ by more than `limit` of the smallest (root 7.1: five
    runs instead of three)."""
    values = [v for v in values if isinstance(v, (int, float)) and v > 0]
    return len(values) > 1 and (max(values) - min(values)) / min(values) > limit


# ---- the engine hook (root S17) --------------------------------------------------

def hook_argv(engine):
    spec = json.loads((WORKTREE / "desktop" / engine / "hook.json").read_text())
    return list(spec["argv"])


def hook(engine, verb, *rest, profile, timeout=60):
    """Run one hook verb and return its JSON; a non-zero exit is an error."""
    argv = hook_argv(engine) + [verb] + [str(x) for x in rest] + ["--profile", str(profile)]
    done = subprocess.run(argv, cwd=str(WORKTREE), capture_output=True, text=True, timeout=timeout)
    lines = [line for line in done.stdout.splitlines() if line.strip()]
    try:
        answer = json.loads(lines[-1]) if lines else None
    except ValueError:
        answer = None
    if done.returncode != 0:
        raise MeasureError(f"hook {verb}: " + (answer.get("error") if isinstance(answer, dict) and answer.get("error")
                                                else (done.stderr.strip()[-300:] or "no answer")))
    return answer


# ---- the fixture and its launch ----------------------------------------------------

def fixture_info(fixture):
    return fixtures.load(fixture)


def launch_env(info, name):
    """A launch environment for this script: the fixture's own, with a browser profile
    of this script's own inside the fixture, so the scripts do not share one."""
    env = json.loads(Path(info["env_file"]).read_text())
    profile = Path(info["fixture"]) / "profiles" / name
    profile.mkdir(parents=True, exist_ok=True)
    env["FACILITATOR_APP_PROFILE"] = str(profile)
    folder = Path(info["fixture"]) / "measure"
    folder.mkdir(exist_ok=True)
    env_file = folder / f"{name}-env.json"
    env_file.write_text(json.dumps(env, indent=2) + "\n")
    return env, env_file, profile


def log_lines(env, engine):
    folder = Path(env["FACILITATOR_LOG_DIR"])
    lines = []
    for path in sorted(folder.glob(f"desktop-{engine}-*.log")):
        for raw in path.read_text(errors="replace").splitlines():
            try:
                lines.append(json.loads(raw))
            except ValueError:
                pass
    return lines


def wait_usable(env, engine, trigger, since_ms, timeout=90.0):
    """The first `usable` line with this trigger whose epoch_ms is at or after since_ms,
    or None. A `window` line with event not-usable for the trigger ends the wait."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for line in log_lines(env, engine):
            if line.get("kind") == "usable" and line.get("trigger") == trigger and line.get("epoch_ms", 0) >= since_ms:
                return line
            if (line.get("kind") == "window" and line.get("event") == "not-usable"
                    and line.get("trigger") == trigger and _line_ms(line) >= since_ms):
                return None
        time.sleep(0.1)
    return None


def _line_ms(line):
    """A log line's ts (UTC, to the millisecond) as epoch milliseconds."""
    try:
        t = time.strptime(line["ts"][:19], "%Y-%m-%dT%H:%M:%S")
        return calendar.timegm(t) * 1000 + int(line["ts"][20:23])
    except (KeyError, ValueError, TypeError):
        return 0


def ports_free(port):
    return fixtures.port_binds(port) and fixtures.port_binds(port + 1)


def wait_ports_free(port, timeout):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if ports_free(port):
            return True
        time.sleep(0.05)
    return ports_free(port)


def pid_alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def wait_gone(pid, timeout):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not pid_alive(pid):
            return True
        time.sleep(0.05)
    return not pid_alive(pid)


def quit_app(engine, profile, pid, port, owned=True, timeout=20.0):
    """The app's own Quit through the hook, then wait for the app to end (and, for an
    owned board, both ports to be free)."""
    answer = hook(engine, "quit-menu", profile=profile)
    gone = wait_gone(pid, timeout)
    free = wait_ports_free(port, timeout) if owned else None
    return answer, gone, free


# ---- reading processes -------------------------------------------------------------

def listener_pid(port):
    done = subprocess.run(["/usr/sbin/lsof", "-nP", "-t", f"-iTCP:{port}", "-sTCP:LISTEN"],
                          capture_output=True, text=True)
    pids = [int(w) for w in done.stdout.split() if w.isdigit()]
    return pids[0] if len(pids) == 1 else None


def parent_pid(pid):
    done = subprocess.run(["/bin/ps", "-o", "ppid=", "-p", str(pid)], capture_output=True, text=True)
    word = done.stdout.strip()
    return int(word) if word.isdigit() else None


def ps_rows(pids):
    """{pid: {"rss_kb", "cpu_s", "comm"}} for the pids ps can still see."""
    if not pids:
        return {}
    done = subprocess.run(["/bin/ps", "-o", "pid=,rss=,time=,comm=", "-p", ",".join(str(p) for p in pids)],
                          capture_output=True, text=True)
    rows = {}
    for line in done.stdout.splitlines():
        parts = line.split(None, 3)
        if len(parts) < 3 or not parts[0].isdigit():
            continue
        rows[int(parts[0])] = {"rss_kb": int(parts[1]), "cpu_s": cpu_seconds(parts[2]),
                               "comm": parts[3] if len(parts) > 3 else ""}
    return rows


def cpu_seconds(text):
    """ps's time column, [[dd-]hh:]mm:ss.ss, in seconds."""
    days = 0
    if "-" in text:
        d, text = text.split("-", 1)
        days = int(d)
    parts = [float(p) for p in text.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0.0)
    h, m, s = parts
    return days * 86400 + h * 3600 + m * 60 + s


def footprint_bytes(pids, scratch):
    """{pid: bytes} from footprint for every pid, or None unless it read all of them."""
    if not pids:
        return None
    out = Path(scratch) / f"footprint-{os.getpid()}-{int(time.time() * 1000)}.json"
    argv = ["/usr/bin/footprint", "--noCategories", "-f", "bytes", "-j", str(out)]
    for pid in pids:
        argv += ["--pid", str(pid)]
    try:
        subprocess.run(argv, capture_output=True, text=True, timeout=120)
        data = json.loads(out.read_text())
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
    finally:
        try:
            out.unlink()
        except OSError:
            pass
    got = {p.get("pid"): p.get("footprint") for p in data.get("processes", []) if isinstance(p, dict)}
    if data.get("errors") or any(not isinstance(got.get(pid), int) for pid in pids):
        return None
    return {pid: got[pid] for pid in pids}


def app_pids(engine, bundle, since, profile):
    answer = hook(engine, "pids", "--bundle", bundle, "--since", since, profile=profile)
    return [(int(p["pid"]), p.get("name", "")) for p in answer or []]


def board_pids(port):
    """(server pid, guard pid) from the port, not the hook (root S17)."""
    server = listener_pid(port)
    guard = parent_pid(server) if server else None
    return server, guard


def start_board(info):
    return fixtures.start_server(info)


def stop_board(child, port):
    return fixtures.stop_server(child, port)


def probe_file(name):
    return str(PROBES / name)


def run_main(main, name):
    """Run a script's main, turning any failure into the {"error"} last line."""
    try:
        return main()
    except SystemExit:
        raise
    except Exception as error:   # the last line must say what went wrong
        text = f"{type(error).__name__}: {error}"
        try:
            out_path = next((sys.argv[i + 1] for i, a in enumerate(sys.argv) if a == "--out"), None)
            if out_path:
                with open(out_path, "a") as out:
                    out.write(json.dumps({"script": name, "error": text, "epoch_ms": int(time.time() * 1000)}) + "\n")
        except OSError:
            pass
        print(json.dumps({"error": text}))
        return 1
