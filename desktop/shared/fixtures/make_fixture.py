#!/usr/bin/env python3
"""Build a throwaway fixture board for one app run, the judging board, or remove one.

    make_fixture.py [--port N] [--judging] [--app-source] [--no-lock]
                                                 build one and print one JSON line:
                                                 {"fixture", "board", "profile", "env_file", "port"}
    make_fixture.py --remove <fixture folder>    delete one

A fixture is <system temp>/facilitator-app-fixture-XXXXXXXX/ and holds:

    board/                  a checkout laid out as the board's own is: the worktree's
                            product files (what git ls-files lists, less app/tests/,
                            app/tools/, desktop/, .github/ and .agents/) with the
                            Tailscale app fallback of app/server.py and of
                            app/facilitator pointed at a path that does not exist,
                            the board's Open in browser writing to the open log
                            instead of opening Chrome, the command never opening
                            or asking Chrome nor opening the Facilitator app (its
                            opening written to the open log too), and data/ beside app/ holding a
                            synthetic run.config.json,
                            seed.json and profile.json, and .venv linked to the
                            worktree's own data/.venv; with --app-source also the
                            app's own source under desktop/ (add_app_source)
    window/                 the stand-in open and osascript the board's own window rule runs
                            (app/server.py's OPEN_PROGRAM and OSASCRIPT_PROGRAM) and their logs
    fakebin/tailscale       the fake of app/tests/resp-harness.cjs, which also notes each call
    home/                   a fake home; home/projects/picked is the folder the tour picks
                            in the board's own folder picker
    logs/                   the log folder every launch uses (FACILITATOR_LOG_DIR)
    lanes/alpha, lanes/beta the two synthetic lanes' folders
    tokens/                 the folders the home page's token counts read: a month of
                            made-up Claude Code usage, and an empty Codex folder
    downloads/              where the app saves downloads (FACILITATOR_APP_DOWNLOAD_DIR)
    profile/                the app's own profile folder (FACILITATOR_APP_PROFILE)
    open-log.txt            where "open outside" writes instead of opening anything
    env.json                exactly one app launch's environment, built here from nothing

The server takes its port from FACILITATOR_TEST_PORT, which the server reads itself
and which wins over run.config.json, so no copy of the server is patched for it. The
port pair is free and adjacent, never 8877 or 8878, below the system's ephemeral
range, and inside FACILITATOR_FIXTURE_PORTS ("first-last") when that is set. Nothing
here reads or writes the live board, the main checkout or /Applications. Standard
library only.
"""

import argparse
import datetime
import functools
import json
import os
import pwd
import random
import re
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

WORKTREE = Path(__file__).resolve().parents[3]
PREFIX = "facilitator-app-fixture-"
EXCLUDED_TOPS = ("app/tests/", "app/tools/", "desktop/", ".github/", ".agents/")
LIVE_PORTS = (8876, 8877, 8878)          # 8876 would put its bridge port on 8877
PORT_RANGE = (20000, 40000)              # fixture ports: below the system's ephemeral range
FIXED_PATH = "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
FINDER_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"
FAKE_TAILSCALE_APP = "/nonexistent/tailscale"
# usage counts and feedback go to a closed port on this Mac, never to PostHog
DEAD_POSTHOG = "http://127.0.0.1:9/"
# and the board's look for a newer version, which a fixture's board, no checkout of
# its own, never makes, would read a closed port on this Mac, never GitHub
DEAD_UPDATE = "http://127.0.0.1:9"
START_WAIT = 20.0
STOP_WAIT = 10.0
TOKEN_DAYS = 30

TS_ANCHOR = 'TAILSCALE_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"'
TS_PATCH = 'TAILSCALE_APP = os.environ.get("FACILITATOR_FAKE_TAILSCALE_APP", "/nonexistent/tailscale")'
# no fixture ever opens or asks Chrome. the board's Open in browser (the link menu,
# the magic box's open-the-site square) writes its address to the run's open log
# instead, as the apps' own open outside does, and fails when there is no such log;
# the fixture's command never starts a Chrome window nor asks Chrome which it shows
OPEN_ANCHOR = '["/usr/bin/open", "-na", "Google Chrome", "--args",'
OPEN_PATCH = ('["/bin/sh", "-c", \'printf "%s\\\\n" "$3" >> "$FACILITATOR_APP_OPEN_LOG"\', '
              '"open-in-browser", "--args",')
APP_ANCHOR = 'command = ["open", "-na", "Google Chrome", "--args", f"--app={url}"]'
APP_PATCH = ('command = ["/bin/sh", "-c", \'printf "%s\\\\n" "$2" >> "$FACILITATOR_APP_OPEN_LOG"\', '
             '"open-app", "--args", f"--app={url}"]')
ASK_ANCHOR = 'osascript = shutil.which("osascript")'
ASK_PATCH = 'osascript = None   # a fixture never asks Chrome'
# nor opens the Facilitator app: the command's opening of it is written to the run's
# open log as well
DESKTOP_ANCHOR = 'command = ["open", "-g", "-a", str(bundle)] if background else ["open", "-a", str(bundle)]'
DESKTOP_PATCH = ('command = ["/bin/sh", "-c", \'printf "%s\\\\n" "$2" >> "$FACILITATOR_APP_OPEN_LOG"\', '
                 '"open-desktop-app", "-a", ("desktop-app-background=" if background else "desktop-app=") + str(bundle)]')
# the board opens its own window and sends its tabs on through two programs named in
# app/server.py by their full paths. Every fixture gets stand-ins for both in
# <fixture>/window/ (kept off PATH), and the two lines naming the real ones are
# replaced; a fixture is not made when either line is missing. The stand-in open
# logs its arguments to opened.jsonl and fails, saying what open-fails holds, when
# that file is there; the stand-in osascript logs its arguments to send-argv.jsonl,
# reads the script on its standard input, logs the tab, its place, the page it must
# still show and the address it is sent to to sent.jsonl, and answers what
# send-answer holds, or SENT. (The same stand-ins as app/tests/fixture-auth.cts.)
WINDOW_PROGRAMS = ("OPEN_PROGRAM", "OSASCRIPT_PROGRAM")
STAND_IN = """#!/usr/bin/env python3
import json, os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, {log!r}), "a") as f:
    f.write(json.dumps(sys.argv[1:]) + "\\n")
{after}
"""
OPEN_AFTER = """fails = os.path.join(here, "open-fails")
if os.path.exists(fails):
    sys.stderr.write(open(fails).read())
    sys.exit(1)"""
SEND_AFTER = """script = sys.stdin.read()
def value(name):
    found = re.search(r'^\\s*set ' + name + r' to (\\d+|"(?:[^"\\\\]|\\\\.)*")$', script, re.M)
    if not found:
        return None
    text = found.group(1)
    return text if text[0] != '"' else re.sub(r'\\\\(.)', r'\\1', text[1:-1])
with open(os.path.join(here, "sent.jsonl"), "a") as f:
    f.write(json.dumps([value(n) for n in ("wanted", "place", "expected", "goal")]) + "\\n")
answer = os.path.join(here, "send-answer")
print(open(answer).read().strip() if os.path.exists(answer) else "SENT")"""

# with --app-source, the app's own source beside the board's, as a checkout carries
# it, for a run that builds the app from the fixture's checkout (facilitator restart)
APP_SOURCE = ("desktop/electron/package.json", "desktop/electron/package-lock.json", "desktop/electron/src/",
              "desktop/electron/scripts/", "desktop/shared/board_guard.py", "desktop/shared/probes/usable.js",
              "desktop/shared/terminal/", "desktop/shared/icon/")

# the stub of app/tests/resp-harness.cjs, plus one line per call into the fixture's
# own marker, so a run can show the fake was what the server reached
FAKE_TAILSCALE = """#!/bin/sh
printf '%s\\n' "$*" >> '{marker}'
case "$*" in
  *"serve status"*) echo '{{}}' ;;
  *"status"*) echo '{{"BackendState":"Stopped"}}' ;;
  *) : ;;
esac
exit 0
"""

LANES = ("alpha", "beta")


class FixtureError(Exception):
    pass


def temp_root():
    return Path(os.path.realpath(tempfile.gettempdir()))


def product_files():
    git = shutil.which("git") or "/usr/bin/git"
    out = subprocess.run([git, "-C", str(WORKTREE), "ls-files", "-z"],
                         capture_output=True, check=True).stdout.decode()
    return [name for name in out.split("\0")
            if name and not name.startswith(EXCLUDED_TOPS)]


def add_app_source(board):
    """The app's source in the fixture's checkout (--app-source): the worktree's
    files the app is built from, as they are on disk, the shared build folder (the
    icon and the menu bar item's images, already made, their times kept so they are
    not made again), and links to the worktree's node_modules and Electron download,
    which the build only reads."""
    for name in APP_SOURCE:
        src = WORKTREE / name
        if src.is_dir():
            shutil.copytree(src, board / name, ignore=shutil.ignore_patterns(".*", "__pycache__"))
        elif src.is_file():
            (board / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, board / name)
    built = WORKTREE / "desktop" / "shared" / "build"
    if built.is_dir():
        shutil.copytree(built, board / "desktop" / "shared" / "build")
    electron = WORKTREE / "desktop" / "electron"
    for name in ("node_modules", ".cache"):
        if not (electron / name).is_dir():
            raise FixtureError(f"the worktree's desktop/electron has no {name} to link into the fixture")
        os.symlink(str(electron / name), str(board / "desktop" / "electron" / name))


def port_free(port):
    """Whether a plain bind of 127.0.0.1:port succeeds right now."""
    probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        probe.bind(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        probe.close()


def port_binds(port):
    """The server's own question (app/facilitator, port_binds): a bind with address reuse."""
    probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        probe.bind(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        probe.close()


def port_range():
    """(first, last) for a fixture's first port: FACILITATOR_FIXTURE_PORTS as
    "first-last" (both ports of every pair inside it), so two runs on one Mac can
    keep to ranges of their own, else PORT_RANGE."""
    named = os.environ.get("FACILITATOR_FIXTURE_PORTS", "").strip()
    if not named:
        return PORT_RANGE[0], PORT_RANGE[1] - 1
    first, _, last = named.partition("-")
    if not (first.isdigit() and last.isdigit() and 1024 <= int(first) < int(last) <= 65535):
        raise FixtureError("FACILITATOR_FIXTURE_PORTS must be first-last, two ports from 1024 to 65535")
    return int(first), int(last) - 1


def free_port_pair():
    """A free port whose next port is free too, never the live board's pair. It is
    picked below macOS's ephemeral range (49152 and up): a pair taken from that range
    can be handed out again a moment later to any listener asking for port 0, such as
    the app's own inspector under the test driver, and the guard then finds the bridge
    port held."""
    rng = random.SystemRandom()
    first, last = port_range()
    for _ in range(200):
        port = rng.randint(first, last)
        if port in LIVE_PORTS:
            continue
        if port_free(port) and port_free(port + 1):
            return port
    raise FixtureError("no adjacent free loopback ports for the fixture")


def png_bytes(width, height, seed):
    """A small deterministic PNG: a two-colour gradient from the seed."""
    rng = random.Random(seed)
    a = [rng.randrange(40, 220) for _ in range(3)]
    b = [rng.randrange(40, 220) for _ in range(3)]
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            t = (x + y) / float(width + height)
            rows.extend(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b""))


def token_lines(now, days=TOKEN_DAYS, seed=7):
    """A month of made-up Claude Code usage, one session file's lines: an assistant
    message's usage and timestamp each (app/tokens.py reads those two), a few a day,
    so the home page's token chart has bars to draw. No real log is read."""
    rng = random.Random(seed)
    lines = []
    for back in range(days):
        day = now - datetime.timedelta(days=back)
        for n in range(rng.randint(1, 4)):
            stamp = day.replace(hour=9 + 2 * n, minute=rng.randint(0, 59), second=0, microsecond=0)
            lines.append(json.dumps({
                "type": "assistant",
                "timestamp": stamp.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
                "message": {"id": f"msg_fixture_{back}_{n}", "usage": {
                    "input_tokens": rng.randint(200, 4000),
                    "cache_creation_input_tokens": rng.randint(0, 20000),
                    "cache_read_input_tokens": rng.randint(10000, 400000),
                    "output_tokens": rng.randint(100, 6000)}},
            }))
    return "\n".join(lines) + "\n"


def patch_once(text, anchor, patch, what):
    if anchor not in text:
        raise FixtureError(f"{what}: the anchor {anchor!r} moved; the fixture cannot be made safely")
    patched = text.replace(anchor, patch, 1)
    if patch not in patched:
        raise FixtureError(f"{what}: the patch did not take")
    return patched


def patch_all(text, anchor, patch, what):
    """Every occurrence of the anchor, which must be there at least once."""
    if anchor not in text:
        raise FixtureError(f"{what}: the anchor {anchor!r} moved; the fixture cannot be made safely")
    patched = text.replace(anchor, patch)
    if anchor in patched:
        raise FixtureError(f"{what}: the patch did not take")
    return patched


def stand_in_window(board, window):
    """The window stand-ins in window/ and app/server.py with its two lines naming
    the real open and osascript replaced by them. Not made when either line is
    missing."""
    server = board / "app" / "server.py"
    text = server.read_text()
    window.mkdir()
    stands = {"OPEN_PROGRAM": ("opened.jsonl", OPEN_AFTER, "open"),
              "OSASCRIPT_PROGRAM": ("send-argv.jsonl", SEND_AFTER, "osascript")}
    for name in WINDOW_PROGRAMS:
        log, after, program = stands[name]
        line = re.compile(rf'^{name} = "/usr/bin/[a-z]+"$', re.M)
        if not line.search(text):
            raise FixtureError(f"app/server.py names no {name} to stand in for; the fixture cannot be made safely")
        stand = window / program
        stand.write_text(STAND_IN.format(log=log, after=after))
        stand.chmod(0o755)
        text = line.sub(lambda _: f"{name} = {json.dumps(str(stand))}", text, count=1)
    server.write_text(text)


def build(port=None, app_source=False, lock=True):
    """Make one fixture and return its description (the printed JSON). Its env.json
    has the board ask for the agent key or a window cookie (FACILITATOR_TEST_LOCK=1),
    as a person's board does; with lock=False a fixture's board lets any caller in."""
    venv = WORKTREE / "data" / ".venv"
    if not os.access(venv / "bin" / "python3", os.X_OK):
        raise FixtureError("the worktree has no data/.venv/bin/python3 to link into the fixture")
    if port is None:
        port = free_port_pair()
    elif port in LIVE_PORTS or not 1024 <= port <= 65534:
        raise FixtureError(f"port {port} is not allowed for a fixture")
    root = Path(os.path.realpath(tempfile.mkdtemp(prefix=PREFIX, dir=str(temp_root()))))
    try:
        info = _fill(root, port, venv, lock)
        if app_source:
            add_app_source(Path(info["board"]))
        return info
    except BaseException:
        shutil.rmtree(root, ignore_errors=True)
        raise


def _fill(root, port, venv, lock=True):
    board = root / "board"
    board.mkdir()
    for name in product_files():
        src = WORKTREE / name
        if not src.is_file():
            continue
        dst = board / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    server = board / "app" / "server.py"
    text = patch_once(server.read_text(), TS_ANCHOR, TS_PATCH, "app/server.py")
    server.write_text(patch_once(text, OPEN_ANCHOR, OPEN_PATCH, "app/server.py"))
    stand_in_window(board, root / "window")
    cli = board / "app" / "facilitator"
    text = patch_once(cli.read_text(), TS_ANCHOR, TS_PATCH, "app/facilitator")
    text = patch_once(text, APP_ANCHOR, APP_PATCH, "app/facilitator")
    text = patch_once(text, DESKTOP_ANCHOR, DESKTOP_PATCH, "app/facilitator")
    cli.write_text(patch_all(text, ASK_ANCHOR, ASK_PATCH, "app/facilitator"))
    # data/ is private to this account, as the server makes it (app/server.py)
    data = board / "data"
    data.mkdir(mode=0o700)
    os.symlink(str(venv), str(data / ".venv"))

    fakebin = root / "fakebin"
    fakebin.mkdir()
    marker = root / "tailscale-calls.txt"
    marker.write_text("")
    fake = fakebin / "tailscale"
    fake.write_text(FAKE_TAILSCALE.format(marker=str(marker)))
    fake.chmod(0o755)

    home = root / "home"
    picked = home / "projects" / "picked"
    picked.mkdir(parents=True)
    logs = root / "logs"
    logs.mkdir()
    profile = root / "profile"
    profile.mkdir()
    downloads = root / "downloads"
    downloads.mkdir()
    open_log = root / "open-log.txt"
    for tool in ("claude", "codex"):
        (root / "tokens" / tool).mkdir(parents=True)
    session = root / "tokens" / "claude" / "fixture-project" / "fixture-session.jsonl"
    session.parent.mkdir()
    session.write_text(token_lines(datetime.datetime.now(datetime.timezone.utc)))

    lanes = []
    for lane in LANES:
        folder = root / "lanes" / lane
        (folder / f"{lane}-internal").mkdir(parents=True)
        (folder / f"{lane}-wiki").mkdir()
        lanes.append({
            "owner": lane,
            "tmux": f"fixture-{lane}",
            "dir": str(folder),
            "instruction": f"Fixture lane {lane}: nothing listens here.",
            "prompt": f"Fixture lane {lane}: nothing listens here.",
        })
    # the file navigator's lane gets a text file in each of its two folders; the
    # image panel's lane gets its picture (app/RUNBOOK.md, "Showing a picture on your lane")
    # its lines give caret-probe.js line starts, an emoji and a line long enough to wrap
    (root / "lanes" / "alpha" / "alpha-internal" / "notes.md").write_text(
        "# Fixture notes\n\n"
        "A text file the file navigator can open and save.\n"
        "A second line with an emoji \U0001F600 in the middle of it.\n"
        "A long line that has to wrap: " + "words that fill the editor across its whole width " * 6 + "end.\n"
        "Last line.\n")
    (root / "lanes" / "alpha" / "alpha-wiki" / "index.md").write_text(
        "# Fixture wiki\n\n- one\n- two\n")
    (root / "lanes" / "beta" / "beta-internal" / "panel.png").write_bytes(png_bytes(64, 40, 7))

    config = {
        "port": port,
        "log_level": "info",
        "image_panel_lane": "beta",
        "spotify_client_id": "",
        "navigator_lanes": ["alpha"],
        "lanes": lanes,
        "push_contact": "mailto:fixture@example.com",
        "token_logs": {"claude": [str(root / "tokens" / "claude")],
                       "codex": [str(root / "tokens" / "codex")]},
    }
    (data / "run.config.json").write_text(json.dumps(config, indent=2) + "\n")
    seed = {
        "title": "Fixture board",
        "items": [
            {"id": "0", "bucket": "meta", "owner": "facilitator", "title": "Standing meta card"},
            {"id": "1", "bucket": "meta", "owner": "alpha", "title": "Alpha standing card"},
            {"id": "2", "bucket": "meta", "owner": "beta", "title": "Beta standing card"},
        ],
    }
    (data / "seed.json").write_text(json.dumps(seed, indent=2) + "\n")
    # a profile with a name, so the board is past its onboarding (app/server.py,
    # _profile_needed) and the cards are not laid under it
    (data / "profile.json").write_text(json.dumps({"name": "Fixture"}) + "\n")

    user = pwd.getpwuid(os.getuid()).pw_name
    env = {
        "HOME": str(home),
        # macOS's own idea of the home folder (Library, caches, saved window state),
        # which HOME does not change, points into the fake home too, so an app that
        # fails before it picks its profile still writes nothing into the account's
        "CFFIXED_USER_HOME": str(home),
        "USER": user,
        "LOGNAME": user,
        "TMPDIR": os.environ.get("TMPDIR") or (str(temp_root()) + "/"),
        "PATH": FINDER_PATH,
        "FACILITATOR_APP_CHECKOUT": str(board),
        "FACILITATOR_APP_PORT": str(port),
        "FACILITATOR_APP_PROFILE": str(profile),
        "FACILITATOR_APP_OPEN_LOG": str(open_log),
        "FACILITATOR_APP_DOWNLOAD_DIR": str(downloads),
        "FACILITATOR_LOG_DIR": str(logs),
        "FACILITATOR_APP_PATH_PREFIX": str(fakebin),
        "FACILITATOR_TEST_PORT": str(port),
        "FACILITATOR_FAKE_TAILSCALE_APP": FAKE_TAILSCALE_APP,
        "FACILITATOR_POSTHOG_ENDPOINT": DEAD_POSTHOG,
        "FACILITATOR_UPDATE_SOURCE": DEAD_UPDATE,
    }
    if lock:
        env["FACILITATOR_TEST_LOCK"] = "1"
    env_file = root / "env.json"
    env_file.write_text(json.dumps(env, indent=2) + "\n")
    return {"fixture": str(root), "board": str(board), "profile": str(profile),
            "env_file": str(env_file), "port": port}


def load(fixture):
    """The description of an existing fixture, read back from its env.json."""
    root = Path(os.path.realpath(fixture))
    env = json.loads((root / "env.json").read_text())
    return {"fixture": str(root), "board": env["FACILITATOR_APP_CHECKOUT"],
            "profile": env["FACILITATOR_APP_PROFILE"], "env_file": str(root / "env.json"),
            "port": int(env["FACILITATOR_APP_PORT"])}


def server_env(info):
    """The environment the board guard gives a server it starts (root S4): the launch's
    own, with PATH made of the fake's folder and the fixed PATH."""
    env = json.loads(Path(info["env_file"]).read_text())
    env["PATH"] = env["FACILITATOR_APP_PATH_PREFIX"] + ":" + FIXED_PATH
    return env


def key_headers(board):
    """The fixture's agent key, from data/agent.key (made by a board that has been
    started), as the Authorization header the board's lock asks for; nothing when
    there is no key yet."""
    try:
        key = (Path(board) / "data" / "agent.key").read_text().strip()
    except OSError:
        return {}
    return {"Authorization": f"Bearer {key}"} if key else {}


def board_answers(port, timeout=2.0, board=None):
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/state",
                                     headers=key_headers(board) if board else {})
        with urllib.request.urlopen(req, timeout=timeout) as got:
            state = json.load(got)
        return isinstance(state, dict) and isinstance(state.get("boxes"), list)
    except (OSError, ValueError):
        return False


def start_server(info, env=None):
    """Start the fixture's own server the way the CLI does (app/facilitator,
    start_server), and wait for it to answer. Returns the Popen; stop it with
    stop_server. env replaces the server's environment, for a case that moves it."""
    board = Path(info["board"])
    env = server_env(info) if env is None else env
    port = int(env["FACILITATOR_TEST_PORT"])
    child = subprocess.Popen([str(board / "data" / ".venv" / "bin" / "python3"), str(board / "app" / "server.py")],
                             cwd=str(board / "app"), env=env, stdin=subprocess.DEVNULL,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             start_new_session=True)
    deadline = time.monotonic() + START_WAIT
    while time.monotonic() < deadline:
        if child.poll() is not None:
            raise FixtureError(f"the fixture server exited with status {child.returncode}")
        if board_answers(port, timeout=1.0, board=board):
            return child
        time.sleep(0.1)
    stop_server(child, port)
    raise FixtureError("the fixture server did not answer within 20 seconds")


def stop_server(child, port):
    """One SIGTERM to the child this module started, then wait for it to end and for
    both ports to be free. True when both happened within STOP_WAIT."""
    if child.poll() is None:
        child.send_signal(signal.SIGTERM)
    deadline = time.monotonic() + STOP_WAIT
    while time.monotonic() < deadline:
        if child.poll() is not None and port_binds(port) and port_binds(port + 1):
            return True
        time.sleep(0.1)
    return False


# ---- the judging board -------------------------------------------------------------

WORDS = """board card lane reply message agent server window caret composer section note
    project tab queue claim answer draft layout region stage frame floor width height scale
    pane portrait wide screen phone bridge upload image sound video link folder file editor
    navigator wiki internal token chart heatmap week month year morning evening plan check
    build test measure memory speed open close quit launch start stop restart guard port
    socket state transcript history marker title owner doing deferred done later must could
    small large quick slow steady clear plain simple careful exact rough early late first
    last next previous older newer every each some many few one two three four five six
    seven eight nine ten hundred thousand the a an of to in on at by for with from into over
    under after before while when where which what who why how is are was were be been has
    have had do does did can could will would should may might must keeps holds shows moves
    reads writes sends takes gives makes finds looks waits answers counts brings leaves goes
    comes runs sits stands turns falls rises grows shrinks fits clips wraps scrolls types
    presses holds drags drops pastes copies saves loads fetches polls watches notes logs""".split()


def sentence(rng, low=6, high=18):
    words = [rng.choice(WORDS) for _ in range(rng.randint(low, high))]
    words[0] = words[0].capitalize()
    return " ".join(words) + "."


def paragraph(rng, count):
    out, n = [], 0
    while n < count:
        s = sentence(rng)
        out.append(s)
        n += len(s.split())
    return " ".join(out)


def reply_text(rng, words, image_url=None):
    """A reply of about `words` words with headings, lists, fenced code, links to
    https://example.com/ and inline code, the way real replies look."""
    parts = [f"## {sentence(rng, 3, 6)[:-1]}", ""]
    total = 0
    k = 0
    while total < words:
        kind = k % 5
        if kind == 0:
            p = paragraph(rng, min(120, max(30, words - total)))
            p += f" See [the note](https://example.com/{rng.randint(1, 999)}) and `{rng.choice(WORDS)}()`."
            parts += [p, ""]
            total += len(p.split())
        elif kind == 1:
            items = [f"- {sentence(rng, 4, 10)}" for _ in range(rng.randint(3, 6))]
            parts += items + [""]
            total += sum(len(i.split()) for i in items)
        elif kind == 2:
            lines = [f"{rng.choice(WORDS)}_{i} = {rng.randint(0, 9999)}  # {rng.choice(WORDS)}"
                     for i in range(rng.randint(3, 8))]
            parts += ["```python"] + lines + ["```", ""]
            total += sum(len(line.split()) for line in lines)
        elif kind == 3:
            parts += [f"### {sentence(rng, 2, 5)[:-1]}", ""]
            total += 4
        else:
            items = [f"{i + 1}. {sentence(rng, 4, 12)}" for i in range(rng.randint(2, 5))]
            parts += items + [""]
            total += sum(len(i.split()) for i in items)
        k += 1
    if image_url:
        parts += [f"![figure]({image_url})", ""]
    return "\n".join(parts).strip() + "\n"


def _request(port, method, route, body=None, timeout=30.0, board=None):
    data = None if body is None else (body if isinstance(body, bytes) else body.encode())
    req = urllib.request.Request(f"http://127.0.0.1:{port}{route}", data=data, method=method,
                                 headers=key_headers(board) if board else {})
    with urllib.request.urlopen(req, timeout=timeout) as got:
        raw = got.read()
    return json.loads(raw) if raw else None


def fill_judging(port, seed=20260927, board=None):
    """Three lanes, sixty cards, one hundred and twenty replies of 200 to 2,000 words
    and ten uploaded PNG images, all through the server's own routes. The quick notes
    of the first judging board are gone: the board keeps that feature switched off."""
    rng = random.Random(seed)
    request = functools.partial(_request, board=board)
    urls = []
    for i in range(10):
        got = request(port, "POST", f"/upload?name=judging-{i + 1}.png",
                       png_bytes(320, 200, seed + i))
        urls.append(got["url"])
    cards = []
    for lane in ("facilitator",) + LANES:
        for n in range(20):
            title = sentence(rng, 3, 6)[:-1]
            made = request(port, "POST", f"/create?owner={lane}", title)
            cards.append((lane, made["id"]))
    image_rounds = set(rng.sample(range(120), 10))
    count = 0
    for round_ in range(2):
        for lane, box in cards:
            request(port, "POST", f"/send?box={urllib.parse.quote(box)}", sentence(rng))
            claim = request(port, "GET", f"/wait?owner={lane}&timeout=5&agent=judging", timeout=20.0)
            if not claim or claim.get("box") != box:
                raise FixtureError(f"the judging fill expected a claim on {box}, got {claim}")
            request(port, "POST", f"/ack?owner={lane}&token={urllib.parse.quote(claim['ack'])}")
            request(port, "GET", f"/fresh?owner={lane}")
            image = urls[len([r for r in image_rounds if r < count])] if count in image_rounds else None
            request(port, "POST", f"/reply?box={urllib.parse.quote(box)}",
                     reply_text(rng, rng.randint(200, 2000), image))
            count += 1
    return {"cards": len(cards), "replies": count, "images": len(urls)}


def build_judging():
    info = build()
    child = start_server(info)
    try:
        filled = fill_judging(info["port"], board=info["board"])
    finally:
        stopped = stop_server(child, info["port"])
    if not stopped:
        raise FixtureError("the judging board's server did not stop within 10 seconds")
    info["judging"] = filled
    return info


# ---- removal -----------------------------------------------------------------------

def remove(folder):
    target = Path(os.path.realpath(folder))
    if target.parent != temp_root() or not target.name.startswith(PREFIX):
        raise FixtureError("refusing to remove a folder that is not a fixture in the system temporary folder")
    if not target.is_dir():
        raise FixtureError("no such fixture")
    env_file = target / "env.json"
    if env_file.is_file():
        port = int(json.loads(env_file.read_text())["FACILITATOR_APP_PORT"])
        if not (port_binds(port) and port_binds(port + 1)):
            raise FixtureError("something still holds this fixture's ports; stop it before removing the fixture")
    shutil.rmtree(target)
    return {"removed": str(target)}


def main(argv=None):
    parser = argparse.ArgumentParser(description="build or remove a fixture board")
    parser.add_argument("--port", type=int)
    parser.add_argument("--judging", action="store_true")
    parser.add_argument("--app-source", action="store_true")
    parser.add_argument("--no-lock", action="store_true")
    parser.add_argument("--remove", metavar="FOLDER")
    args = parser.parse_args(argv)
    try:
        if args.remove:
            out = remove(args.remove)
        elif args.judging:
            if args.port or args.app_source or args.no_lock:
                raise FixtureError("--judging takes none of --port, --app-source and --no-lock")
            out = build_judging()
        else:
            out = build(args.port, args.app_source, not args.no_lock)
    except (FixtureError, OSError, subprocess.CalledProcessError, urllib.error.URLError) as error:
        print(json.dumps({"error": str(error)}))
        return 1
    print(json.dumps(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
