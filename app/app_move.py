"""Moving an old cloned Facilitator's board into the Facilitator app's board folder.

`facilitator _move-from <old folder>` (run by the app, by its update and by its
first-open setup) is one step for both ways in. It stops the old board with the
old folder's own stop command, kept from controlling Chrome so that macOS never
asks about it, copies the old folder's data/ into this folder's data/ with each
file checked by SHA-256, re-points the command link and the two skill links at this folder,
takes out the Claude Code status line entry the old folder's install added,
and leaves the old folder as it was except for one marker file in
its data/. For 7 days after, every start of the app asks `facilitator
_move-check` whether the old folder is still as it was left and its cards are
all still here; after 7 good days the app moves the old folder to the Trash.

Records:
  <board folder>/data/.moved-from.json   the old folder's path, the time of the
                                         move and the SHA-256 of every file copied
  <old folder>/data/.moved-to-app.json   the marker: this folder and the time
  <board folder's parent>/move-from.json the note a Chrome-version board's update
                                         leaves before it opens the app (app_download.py):
                                         the folder to move in, found before the
                                         links; deleted when that folder is moved, kept
                                         with "failed" and the reason when it is not

Standard library only, and Python 3.9 compatible: the facilitator command runs
this on whichever python3 macOS offers.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import data_folder

# Facilitator Uno's shared names (uno.py). A copy of the program without the file,
# as some tests' fixtures make, holds no Uno board and refuses none
try:
    import uno
except ImportError:
    uno = None

RECORD = ".moved-from.json"
MARKER = data_folder.APP_MARKER
SETUP = ".facilitator-app-setup.json"
STAGING = ".moving-from-staging"
# in this board's data/ only while the old board's stop runs (_stop_old_board): the
# osascript that only fails, first on the stop's PATH
STOP_TOOLS = ".moving-from-stop"
WAIT_DAYS = 7
WAIT_SECONDS = WAIT_DAYS * 24 * 3600
STOP_SECONDS = 60
NOTE = "move-from.json"
# the files the update's job keeps in the old folder's data/ while it moves into the app
# (app_download.py: its state, its lock, its output and its private download folder); the
# job goes on writing them after the move, so they are neither copied nor watched
JOB_FILES = ("app-move.json", "app-move.json.tmp", ".app-move.lock", "app-move-output.txt", ".app-download")
# never copied and never watched: the old board's Python, the Node the facilitator
# command downloaded for builds and tests (build-node), the pass hashes of the
# Chrome window (the app has its own), the server's lock, the marker, the job's own
# files, anything of an unfinished move, and the board's private connection, data/run/board.sock
# (unix_socket.FOLDER), a socket a killed board may have left, which cannot be copied
NOT_COPIED = (".venv", "build-node", "window-keys.json", "run", MARKER, *data_folder.LOCKS, *JOB_FILES)
# why a card may be missing from the app's board: deleted for good by the person
GONE_KINDS = ("expire", "delete")


class Refused(Exception):
    """The move will not go on. headline is the one line; code is the exit code:
    1 for a refusal, 3 when the old folder is a developer install, which stays;
    raw, for a step whose command failed without saying why, is that command's
    raw line, which is shown under the headline in a code block."""

    def __init__(self, headline, code=1, raw=""):
        super().__init__(headline)
        self.headline = headline
        self.code = code
        self.raw = raw


# the plain reason when the old board's stop fails without saying why; a draft for
# the person to approve
STOP_FAILED = "Could not stop your old board."
# a Facilitator Uno board (uno.py) is never moved anywhere, and takes cards only from
# the cloned folder its uno.json names
UNO_NOT_MOVED = "{folder} is a Facilitator Uno board, so it was not moved."
UNO_ONLY_FROM = "Facilitator Uno is set up for {checkout}, so {folder} was not moved."


def _skipped(name):
    return name in NOT_COPIED or name.startswith(".moving") or name == "__pycache__"


def _json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def read_note(profile):
    """<profile>/move-from.json as a dict, or None."""
    note = _json(Path(profile) / NOTE)
    return note if isinstance(note, dict) else None


def noted_old(clone):
    """The folder the note beside this board folder names, when it can be moved in: it holds
    data/state.json, is not the board folder, is not a developer install or a Facilitator Uno
    board, and carries no marker naming another board. None otherwise, and the look goes on
    through the links."""
    note = read_note(Path(clone).parent)
    if not note or not isinstance(note.get("old"), str) or not os.path.isabs(note["old"]):
        return None
    old = Path(note["old"])
    if (not (old / data_folder.DATA_NAME / "state.json").is_file()
            or os.path.realpath(old) == os.path.realpath(clone)
            or is_dev_install(old)
            or (uno is not None and os.path.lexists(old / uno.RECORD))):
        return None
    marker = _json(old / data_folder.DATA_NAME / MARKER)
    if isinstance(marker, dict) and marker.get("board") != str(clone):
        return None
    return old


def note_naming(clone, old):
    """The note beside this board folder when it names old, else None."""
    note = read_note(Path(clone).parent)
    if note and isinstance(note.get("old"), str) and os.path.realpath(note["old"]) == os.path.realpath(old):
        return note
    return None


def note_done(clone, old):
    """The move of old is done: the note that names it goes."""
    if note_naming(clone, old) is not None:
        try:
            os.unlink(Path(clone).parent / NOTE)
        except OSError:
            pass


def note_failed(clone, old, headline):
    """The move of old was refused: the note that names it keeps the reason, so the job that
    watches it can say so, and the app's Try again moves the same folder."""
    note = note_naming(clone, old)
    if note is not None:
        try:
            _write_json(Path(clone).parent / NOTE, {**note, "failed": headline})
        except OSError:
            pass


def data_files(old):
    """Every file and link under <old>/data except what is never copied, as
    {relative path: SHA-256}, and the folders, relative, shortest first."""
    base = Path(old) / data_folder.DATA_NAME
    files, folders = {}, []
    for top in sorted(os.listdir(base)):
        if _skipped(top):
            continue
        stack = [top]
        while stack:
            rel = stack.pop()
            path = base / rel
            if os.path.isdir(path) and not os.path.islink(path):
                folders.append(rel)
                for name in sorted(os.listdir(path)):
                    if name != "__pycache__":
                        stack.append(rel + "/" + name)
            else:
                files[rel] = data_folder.file_hash(path)
    folders.sort(key=lambda rel: (rel.count("/"), rel))
    return files, folders


# ---- finding the old folder ---------------------------------------------------

def is_dev_install(old):
    """Whether the folder is a developer's: its install record lists
    tests/node_modules, or its desktop-app.json records a node or npm. Such a
    clone keeps running from its folder."""
    data = Path(old) / data_folder.DATA_NAME
    record = _json(data / ".facilitator-install.json")
    if isinstance(record, dict) and "tests/node_modules" in record:
        return True
    app = _json(data / "desktop-app.json")
    return isinstance(app, dict) and any(app.get(name) for name in ("node", "npm"))


def _clone_of(target):
    """The cloned folder a command or skill link leads to: the folder holding
    facilitator-command or facilitator, or the one three levels above a skill
    folder (.agents/skills/facilitator)."""
    try:
        real = Path(os.path.realpath(target))
    except OSError:
        return None
    if real.name == "facilitator" and real.parent.name == "skills" and real.parent.parent.name == ".agents":
        return real.parent.parent.parent
    if real.name in ("facilitator-command", "facilitator") and real.is_file():
        return real.parent
    return None


def find_old_clone(clone, home=None):
    """The old cloned folder this Mac's links lead to, or None: a folder that is
    not clone and holds data/state.json. Looked for through the command link,
    ~/.agents/skills/facilitator and the Claude Code skill link, in that order.
    A developer install is skipped."""
    home = Path(home) if home else Path.home()
    clone_real = os.path.realpath(clone)
    root = os.environ.get("CLAUDE_CONFIG_DIR")
    claude = Path(root).expanduser() if root else home / ".claude"
    for link in (home / ".local" / "share" / "facilitator" / "bin" / "facilitator",
                 home / ".agents" / "skills" / "facilitator",
                 claude / "skills" / "facilitator"):
        if not link.is_symlink():
            continue
        found = _clone_of(link)
        if (found is None or os.path.realpath(found) == clone_real
                or not (found / data_folder.DATA_NAME / "state.json").is_file()):
            continue
        if is_dev_install(found):
            continue
        return found
    return None


# ---- the move -----------------------------------------------------------------

def _stop_old_board(old, clone):
    """The old folder's own `facilitator stop`, on its own Python, run so that it cannot control
    Chrome. Its output is held back and said only if it fails.

    Every old command from Oct 2 to Nov 2 ends its stop by closing the board's Chrome window through
    osascript, and macOS would ask the person, in this app's name, to let it control Chrome. Each
    of them finds osascript by its name on PATH (shutil.which("osascript"), in the same two
    functions in every version) and goes on as it does when Chrome cannot be asked: the server and
    everything else it stops are stopped first, one line says the window was left, and the stop
    ends with 0. So the stop runs with a folder in front on its PATH that holds an osascript that
    only fails: no Apple Event is sent, and the board is stopped all the same. The folder is
    STOP_TOOLS in this board's (clone's) data/, made afresh for each stop and taken away when it
    ends; a folder that cannot be made refuses the step before the old stop runs. Its osascript
    is a text file for sh, so it is the same on an Intel and an Apple silicon Mac."""
    python = Path(old) / "data" / ".venv" / "bin" / "python3"
    command = [str(python) if python.is_file() else sys.executable, str(Path(old) / "facilitator"), "stop"]
    data = Path(clone) / data_folder.DATA_NAME
    tools = data / STOP_TOOLS
    made = False
    try:
        data.mkdir(mode=0o700, exist_ok=True)
        # one left by a stop that was cut off goes first
        if os.path.islink(tools) or os.path.isfile(tools):
            os.unlink(tools)
        elif os.path.isdir(tools):
            shutil.rmtree(tools)
        tools.mkdir(mode=0o700)
        made = True
        program = tools / "osascript"
        program.write_text("#!/bin/sh\nexit 1\n")
        program.chmod(0o755)
        env = dict(os.environ, PATH=str(tools) + os.pathsep + (os.environ.get("PATH") or os.defpath))
        done = subprocess.run(command, cwd=str(old), env=env, capture_output=True, text=True, timeout=STOP_SECONDS)
    except subprocess.TimeoutExpired:
        raise Refused(STOP_FAILED, raw=f"facilitator stop did not end in {STOP_SECONDS} seconds.")
    except OSError as error:
        # the system's own line, such as [Errno 13] Permission denied: '...'
        raise Refused(STOP_FAILED, raw=str(error))
    finally:
        if made:
            shutil.rmtree(tools, ignore_errors=True)
    if done.returncode != 0:
        lines = [line.strip() for line in (done.stderr + done.stdout).splitlines() if line.strip()]
        if lines:
            raise Refused(f"The old board in {old} could not be stopped: {lines[-1]}")
        raise Refused(STOP_FAILED, raw=f"facilitator stop ended with {done.returncode}.")


def _start_old_board(old):
    """The old folder's board started again, by its own command on its own Python, after a move
    that stopped it was refused. Its output is held back and said, on standard error, only if it
    fails; a board that does not start leaves the refusal that is being raised as it was."""
    python = Path(old) / "data" / ".venv" / "bin" / "python3"
    command = [str(python) if python.is_file() else sys.executable, str(Path(old) / "facilitator"), "run"]
    with tempfile.TemporaryFile() as held:
        try:
            done = subprocess.run(command, cwd=str(old), stdout=held, stderr=subprocess.STDOUT,
                                  stdin=subprocess.DEVNULL, timeout=STOP_SECONDS)
        except (OSError, subprocess.TimeoutExpired) as error:
            print(f"Your old board could not be started again: {error}", file=sys.stderr)
            return
        if done.returncode != 0:
            held.seek(0)
            lines = [line.strip() for line in held.read().decode("utf-8", "replace").splitlines() if line.strip()]
            print("Your old board could not be started again" + (f": {lines[-1]}" if lines else "."), file=sys.stderr)


def _write_json(path, value):
    temporary = Path(str(path) + ".tmp")
    temporary.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def _refuse_checks(old, clone):
    """Raises Refused when the move must not start. Every board refuses a
    folder that is itself a Facilitator Uno board. A Uno board (clone holds
    uno.json naming a cloned folder) takes only that cloned folder, real paths
    compared, and takes it although it is a developer install; every other
    developer install is refused as on every board."""
    old, clone = Path(old), Path(clone)
    if os.path.realpath(old) == os.path.realpath(clone):
        raise Refused("That is this board's own folder, so there is nothing to move.")
    if uno is not None and os.path.lexists(old / uno.RECORD):
        raise Refused(UNO_NOT_MOVED.format(folder=old))
    own = uno.checkout_of(clone) if uno is not None and uno.is_uno_board(clone) else None
    its_own = own is not None and uno.names(clone, old)
    if not (old / data_folder.DATA_NAME / "state.json").is_file():
        raise Refused(f"{old} is not a finished Facilitator install: it has no data/state.json.")
    if is_dev_install(old) and not its_own:
        raise Refused(f"{old} is a developer install, which keeps running from its folder, so it was not moved.", code=3)
    if own is not None and not its_own:
        raise Refused(UNO_ONLY_FROM.format(checkout=own, folder=old))
    held = data_folder.unfinished(old)
    if held:
        raise Refused(f"{held[0]} {held[1]}")
    if (clone / data_folder.DATA_NAME / "state.json").exists():
        raise Refused(f"This board already holds cards ({clone / 'data' / 'state.json'}), so {old} was not moved.")
    if not (clone / ".agents" / "skills" / "facilitator" / "SKILL.md").is_file() or not (clone / "facilitator-command").is_file():
        raise Refused("This copy of Facilitator is missing its command or its skill, so nothing was moved.")
    marker = _json(old / data_folder.DATA_NAME / MARKER)
    if marker is not None and marker.get("board") != str(clone):
        raise Refused(f"{old} was already moved into {marker.get('board')}.")


def _copy_checked(old, staging, files, folders):
    """Copies and checks every file; returns their size in bytes, together."""
    base = Path(old) / data_folder.DATA_NAME
    size = 0
    for rel in folders:
        os.makedirs(staging / rel, mode=0o700, exist_ok=True)
    for rel, digest in files.items():
        target = staging / rel
        os.makedirs(target.parent, mode=0o700, exist_ok=True)
        data_folder.copy_entry(base / rel, target)
        if data_folder.file_hash(target) != digest or data_folder.file_hash(base / rel) != digest:
            raise Refused(f"{rel} did not copy whole, so nothing was moved. The old folder is as it was.")
        size += os.lstat(target).st_size
    return size


def _merge(source, target, aside):
    """source into target. Two folders are merged entry by entry, so a folder both
    sides have (backups, logs) keeps what only the board folder held. Anything
    else the move replaces goes to aside, never deleted. aside is never inside
    source or target."""
    if os.path.isdir(source) and not os.path.islink(source) and os.path.isdir(target) and not os.path.islink(target):
        for name in sorted(os.listdir(source)):
            _merge(source / name, target / name, aside / name)
        os.rmdir(source)
        return
    if os.path.lexists(target):
        os.makedirs(aside.parent, mode=0o700, exist_ok=True)
        os.replace(target, aside)
    os.replace(source, target)


def _put_in_place(staging, data, aside, only_state):
    """Each top-level entry of staging into data/: all but state.json first
    (only_state False), then state.json alone (True), so a move cut off part way
    has no state.json and can be run again."""
    for name in sorted(os.listdir(staging)):
        if (name == "state.json") == only_state:
            _merge(staging / name, data / name, aside / name)


def _verify_landed(files, data, state_only):
    for rel, digest in files.items():
        if (rel == "state.json") == state_only and data_folder.file_hash(data / rel) != digest:
            raise Refused(f"{rel} did not land whole in this board's folder.")


def _rewrite_strings(value, old, clone):
    """value with every string that is, or starts inside, the old folder's path
    changed to the same path in the board folder."""
    if isinstance(value, str):
        if value == str(old):
            return str(clone)
        if value.startswith(str(old) + os.sep):
            return str(clone) + value[len(str(old)):]
        return value
    if isinstance(value, list):
        return [_rewrite_strings(item, old, clone) for item in value]
    if isinstance(value, dict):
        return {key: _rewrite_strings(item, old, clone) for key, item in value.items()}
    return value


def repoint_records(old, clone):
    """desktop-app.json: its paths into the old folder, now the board folder's."""
    path = Path(clone) / "data" / "desktop-app.json"
    record = _json(path)
    if isinstance(record, dict):
        swapped = _rewrite_strings(record, old, clone)
        if swapped != record:
            _write_json(path, swapped)


def move_from(old, clone, say=lambda kind, *words: None, statusline=None, restart_old=False):
    """Move the old folder's board into clone (the app's board folder). Raises
    Refused with one line when it will not, with nothing changed except that the
    old board may have been stopped. statusline(old, clone) takes out the status
    line entry the old folder's install added, saying nothing (the command owns
    that step); shell_integration re-points the links.
    say(kind, *words) is told each stage, in order, for a run that shows them:
    "stopping" and "stopped" around the old board's stop; "copying", then
    ("copied", files, bytes) once every file is copied and checked; "placed"
    once they are in data/ and checked again; "linking", then ("linked", lines)
    with shell_integration's line for each link it changed or kept; "moved".
    restart_old: a move that fails after the old board was stopped and before the
    marker is written starts the old board again (_start_old_board) and then
    raises as before, so a board that was running keeps working; the update route
    asks for it, the download route does not.
    Returns the move's record."""
    old, clone = Path(old), Path(clone)
    old = Path(os.path.realpath(old)) if old.exists() else old
    _refuse_checks(old, clone)
    say("stopping")
    _stop_old_board(old, clone)
    say("stopped")
    marked = False
    try:
        say("copying")
        data = clone / data_folder.DATA_NAME
        data.mkdir(mode=0o700, exist_ok=True)
        staging = data / STAGING
        if os.path.lexists(staging):
            shutil.rmtree(staging)
        staging.mkdir(mode=0o700)
        files, folders = data_files(old)
        size = _copy_checked(old, staging, files, folders)
        say("copied", len(files), size)
        when = time.time()
        record = {"version": 1, "old": str(old), "board": str(clone), "moved_at": when,
                  "moved": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(when)), "files": files}
        marker = {"version": 1, "board": str(clone), "moved_at": when, "moved": record["moved"]}
        # everything but state.json lands first and is checked; only then do the record
        # and the marker go down, so the old board is never kept from starting by a move
        # that did not get its copy whole. state.json goes in last: with the marker in
        # place the old board cannot start on the same cards, and a move cut off before
        # state.json lands can be run again
        aside = data / ".moving-from-aside" / time.strftime("%Y%m%d-%H%M%S", time.localtime(when))
        _put_in_place(staging, data, aside, False)
        _verify_landed(files, data, False)
        _write_json(data / RECORD, record)
        _write_json(old / data_folder.DATA_NAME / MARKER, marker)
        marked = True
    except Exception:
        if restart_old and not marked:
            _start_old_board(old)
        raise
    _put_in_place(staging, data, aside, True)
    os.rmdir(staging)
    _verify_landed(files, data, True)
    say("placed")
    say("linking")
    import shell_integration
    shell_integration.QUIET = True
    say("linked", shell_integration.repoint_from(old))
    if statusline:
        statusline(old, clone)
    repoint_records(old, clone)
    _write_json(data / SETUP, {"version": 1, "moved_from": str(old), "at": record["moved"]})
    say("moved")
    return record


# ---- speech keys left in the old folder ----------------------------------------
# The speech to text keys moved into the app (speech_line.py), so the board takes them out of every copy of its
# settings file it can find, and the old folder that was moved in is one of those places: its data/settings.json
# held the keys as the old board kept them. The record above holds the SHA-256 of every file copied, and the
# 7-day check (find_problems) fails an old folder whose file no longer matches, so a file cleaned here has its
# new hash written into the record in the same step, and the old folder still goes to the Trash.

def settings_copy(rel):
    """Whether a path under a board's data/ (relative, with /) is a copy of the settings file: settings.json
    itself, its temporary file, a copy moved aside as unreadable, or the one in a backup of the whole folder."""
    parts = rel.split("/")
    name = parts[-1]
    if len(parts) == 1:
        return name == "settings.json" or name == "settings.json.tmp" or name.startswith("settings.json.bad-")
    return parts[0] == "backups" and name == "settings.json"


def scrub_keys(path, keys):
    """The keys (a list of key texts) taken out of the settings copy at path, written whole beside itself and
    moved into place with the file's own mode. A copy that reads as settings loses the entries of its speech keys
    that are one of these keys; whatever else still holds a key as text, such as a copy that is not whole JSON, has
    the key's text taken out of it. Returns True when the file changed. Never reads a key out: only whether it is
    there."""
    keys = [key for key in keys if isinstance(key, str) and key]
    try:
        raw = Path(path).read_bytes()
    except OSError:
        return False
    needles = []
    for key in keys:
        needles += [key.encode(), json.dumps(key)[1:-1].encode()]
    if not any(needle in raw for needle in needles):
        return False
    new = raw
    try:
        doc = json.loads(raw)
    except ValueError:
        doc = None
    speech = doc.get("speech") if isinstance(doc, dict) else None
    if isinstance(speech, dict) and isinstance(speech.get("keys"), dict):
        speech["keys"] = {name: held for name, held in speech["keys"].items() if held not in keys}
        new = json.dumps(doc, indent=1).encode()
    for needle in needles:
        new = new.replace(needle, b"")
    mode = os.stat(path).st_mode & 0o777
    temporary = Path(str(path) + ".scrub")
    try:
        descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode | 0o600)
        with os.fdopen(descriptor, "wb") as f:
            f.write(new)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(temporary, mode)
        os.replace(temporary, path)
    except OSError:
        try:
            temporary.unlink()
        except OSError:
            pass
        raise
    return True


def scrub_old_folder(clone, keys):
    """The keys taken out of the copies of the settings file in the old folder the record in clone's data/ names,
    and each cleaned file's new hash written into that record when the file was still the one the record names.
    A file that had changed since the move, which the check already fails, is cleaned all the same, but its hash
    in the record is left as it was, so the cleaning never turns a check that fails into one that passes. Returns
    the relative paths cleaned (empty when there is no record, no old folder any longer, or no key in any copy).
    A file that cannot be written is left as it was and its hash in the record is not touched."""
    record_path = Path(clone) / data_folder.DATA_NAME / RECORD
    record = _json(record_path)
    if not isinstance(record, dict) or not isinstance(record.get("old"), str) or not isinstance(record.get("files"), dict):
        return []
    base = Path(record["old"]) / data_folder.DATA_NAME
    if not base.is_dir():
        return []
    cleaned, rehashed = [], False
    for rel in sorted(record["files"]):
        if not settings_copy(rel):
            continue
        path = base / rel
        if os.path.islink(path) or not os.path.isfile(path):
            continue
        try:
            unchanged = data_folder.file_hash(path) == record["files"][rel]
            changed = scrub_keys(path, keys)
        except OSError:
            continue
        if changed:
            cleaned.append(rel)
            if unchanged:
                record["files"][rel] = data_folder.file_hash(path)
                rehashed = True
    if rehashed:
        _write_json(record_path, record)
    return cleaned


# ---- the check ----------------------------------------------------------------

def decide(record, problems, now):
    """The check's answer from the record, the problems found with the old
    folder and the time: ("none", ""), ("fail", reason), ("due", "") or
    ("ok", ""). Pure."""
    if not isinstance(record, dict) or "old" not in record:
        return "none", ""
    failed = record.get("failed")
    if isinstance(failed, dict) and failed.get("reason"):
        return "fail", str(failed["reason"])
    if problems:
        return "fail", problems[0]
    moved = record.get("moved_at")
    if isinstance(moved, (int, float)) and now - moved >= WAIT_SECONDS:
        return "due", ""
    return "ok", ""


def _app_card_ids(state):
    ids = set()
    for box in state.get("boxes") or []:
        if isinstance(box, dict) and "id" in box:
            ids.add(str(box["id"]))
    for entry in state.get("bin") or []:
        card = entry.get("card") if isinstance(entry, dict) else None
        if isinstance(card, dict) and "id" in card:
            ids.add(str(card["id"]))
    return ids


def _deleted_for_good(clone, since):
    """The ids of cards the transcript says were deleted for good after since:
    an expired Bin card or a deleted empty one."""
    gone = set()
    try:
        with open(Path(clone) / "data" / "transcript.jsonl", encoding="utf-8") as lines:
            for line in lines:
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                if (isinstance(row, dict) and row.get("kind") in GONE_KINDS
                        and isinstance(row.get("ts"), (int, float)) and row["ts"] >= since):
                    gone.add(str(row.get("box")))
    except OSError:
        pass
    return gone


def find_problems(record, clone):
    """What is wrong with the old folder or the app's copy, as plain lines;
    empty when the old folder is still there, marked and unchanged, and every
    old card is still in the app's board or was deleted for good since."""
    old = Path(record["old"])
    base = old / data_folder.DATA_NAME
    if not base.is_dir():
        return [f"The old folder {old} is no longer there."]
    marker = _json(base / MARKER)
    if not isinstance(marker, dict) or marker.get("board") != str(clone) or marker.get("moved_at") != record.get("moved_at"):
        return [f"The marker that keeps the old folder {old} from starting is gone or changed."]
    try:
        now_files, _ = data_files(old)
    except OSError as error:
        return [f"The old folder {old} could not be read ({error.strerror or 'error'})."]
    before = record.get("files") or {}
    for rel in sorted(before):
        if rel not in now_files:
            return [f"{rel} is gone from the old folder {old}."]
        if now_files[rel] != before[rel]:
            return [f"{rel} in the old folder {old} changed after the move."]
    extra = sorted(set(now_files) - set(before))
    if extra:
        return [f"{extra[0]} was added to the old folder {old} after the move."]
    old_state, new_state = _json(base / "state.json"), _json(Path(clone) / "data" / "state.json")
    if not isinstance(old_state, dict) or not isinstance(new_state, dict):
        return ["state.json could not be read in the old folder or in this board's folder."]
    missing = sorted(_app_card_ids(old_state) - _app_card_ids(new_state))
    if missing:
        missing = sorted(set(missing) - _deleted_for_good(clone, float(record.get("moved_at") or 0)))
    if missing:
        return [f"Card {missing[0]} from the old folder is not in this board" + (f", nor are {len(missing) - 1} more." if len(missing) > 1 else ".")]
    return []


def move_check(clone, now=None):
    """The answer {"answer": ..., "reason": ...} for the record in clone's
    data/, hashing the old folder and reading both state files."""
    record = _json(Path(clone) / "data" / RECORD)
    now = time.time() if now is None else now
    if not isinstance(record, dict) or "old" not in record:
        return {"answer": "none", "reason": ""}
    already = isinstance(record.get("failed"), dict)
    problems = [] if already else find_problems(record, clone)
    answer, reason = decide(record, problems, now)
    out = {"answer": answer, "reason": reason, "old": record["old"]}
    if answer in ("ok", "due"):
        out["days_left"] = max(0, round((record["moved_at"] + WAIT_SECONDS - now) / 86400, 2))
    return out


def run_move_check(clone):
    """One JSON line, as `facilitator _move-check` prints."""
    try:
        answer = move_check(clone)
    except Exception as error:   # a check that cannot run is no reason to touch the old folder
        answer = {"answer": "fail", "reason": f"The check could not run ({type(error).__name__}: {error})."}
    return json.dumps(answer)
