"""Facilitator Uno: the owner's own build of the Mac app, laid out the way a
downloaded copy is, whose board's program is copied in from a cloned folder
after each merge (`facilitator _uno-program`). The names the command, the move
and the board share, so the three cannot drift: where Uno's folder and its
board are, the record in the board that names the cloned folder, whether a
folder is a Uno board, and the lock a copy holds.

    <home>/Library/Application Support/Facilitator Uno/    Uno's own folder
      board/                  the board: the program copy, program.json, data/
        uno.json              {"version": 1, "checkout": "<the cloned folder>"}
        .uno-program.lock     held while a copy runs

Python standard library only, and runs on the python3 macOS ships (3.9 or
newer), as the command does."""

import contextlib
import errno
import fcntl
import json
import os
import time
from pathlib import Path

NAME = "Facilitator Uno"
# in the board: the cloned folder its program is copied from
RECORD = "uno.json"
RECORD_VERSION = 1
# at the board's top, beside the program: never in data/, which is the board's own
LOCK = ".uno-program.lock"
LOCK_POLL = 0.1


def library(home=None):
    """Uno's own folder, the one Electron keeps its settings in:
    <home>/Library/Application Support/Facilitator Uno. home is the account's
    (HOME) unless one is given."""
    return Path(home if home is not None else Path.home()) / "Library" / "Application Support" / NAME


def board(home=None):
    """Uno's board folder, inside its own folder."""
    return library(home) / "board"


def _read_json(path):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError, UnicodeDecodeError):
        return None


def checkout_of(folder):
    """The cloned folder a board's uno.json names, as a Path; None when the
    record is missing, unreadable, or not {"version": 1, "checkout": <an
    absolute path>}."""
    record = _read_json(Path(folder) / RECORD)
    if not isinstance(record, dict) or record.get("version") != RECORD_VERSION:
        return None
    checkout = record.get("checkout")
    if not isinstance(checkout, str) or not os.path.isabs(checkout):
        return None
    return Path(checkout)


def is_uno_board(folder):
    """Whether the folder is a Uno board: its program.json says
    "layout": "app" and its uno.json names a cloned folder."""
    manifest = _read_json(Path(folder) / "program.json")
    return isinstance(manifest, dict) and manifest.get("layout") == "app" and checkout_of(folder) is not None


def names(board_folder, folder):
    """Whether the board's uno.json names that folder, links resolved on both
    sides, so a worktree or another clone of it never matches."""
    checkout = checkout_of(board_folder)
    return checkout is not None and os.path.realpath(checkout) == os.path.realpath(folder)


def write_record(board_folder, folder):
    """uno.json naming the real path of folder, written whole (a temporary
    file beside it, then a rename), private to this account."""
    target = Path(board_folder) / RECORD
    tmp = target.with_name(RECORD + ".tmp")
    text = json.dumps({"version": RECORD_VERSION, "checkout": os.path.realpath(folder)}, indent=2) + "\n"
    descriptor = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w") as out:
        out.write(text)
    os.replace(str(tmp), str(target))


@contextlib.contextmanager
def locked(board_folder, wait):
    """Hold the copy's lock, the board's .uno-program.lock, for the body:
    fcntl's own, so it is let go when the process ends however it ends.
    Raises TimeoutError when another copy still holds it after wait seconds."""
    descriptor = os.open(str(Path(board_folder) / LOCK), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        ends = time.monotonic() + wait
        while True:
            try:
                fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError as error:
                if error.errno not in (errno.EWOULDBLOCK, errno.EAGAIN, errno.EACCES):
                    raise
            if time.monotonic() >= ends:
                raise TimeoutError(wait)
            time.sleep(LOCK_POLL)
        yield
    finally:
        os.close(descriptor)
