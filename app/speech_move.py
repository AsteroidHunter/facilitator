"""Taking the speech to text keys out of every file the board's folder holds, after the app has stored them.

An earlier board kept the keys in settings.json (speech.keys). When the app's line first opens, the board hands
each key to the app (op move, speech_line.py), and only when the app has stored it, read it back and made a token
with it does the key leave the file (server.py, _speech_moved). This module does the rest of the job:

  board_copies / scrub_board   the other copies of the settings file under the board's data/: the temporary file,
                               a copy moved aside as unreadable, and the ones in a backup of the folder, each
                               with the moved keys taken out (app_move.scrub_keys)
  scan                         the proof: every file under the board's folder read for the keys that moved,
                               once, in the background, naming by path any file that still holds one

The old folder a move into the app left behind is cleaned by app_move.scrub_old_folder, which also keeps the
record its 7-day check reads true. Nothing here returns, logs or writes a key: the scan answers paths and a count.
"""

import os
from pathlib import Path

import app_move

CHUNK = 8 * 1024 * 1024         # bytes read at a time by the scan
COPY_PATTERNS = ("settings.json.tmp", "settings.json.bad-*", "backups/*/settings.json", "backups/*/*/settings.json")


def board_copies(data):
    """The copies of the settings file under the board's data/ that are not the file the board keeps (which the board
    rewrites itself): the temporary file, the copies moved aside as unreadable, and the ones in a backup folder
    (backups/<name>/settings.json, and one level deeper, where a backup of a whole checkout holds it). Regular files
    only: never a link."""
    found = set()
    for pattern in COPY_PATTERNS:
        for path in Path(data).glob(pattern):
            if path.is_file() and not path.is_symlink():
                found.add(path)
    return sorted(found)


def scrub_board(data, keys):
    """The keys taken out of every copy board_copies finds, and the relative paths of the files that changed.
    A file that cannot be written is left as it was."""
    cleaned = []
    for path in board_copies(data):
        try:
            if app_move.scrub_keys(path, keys):
                cleaned.append(str(path.relative_to(data)))
        except OSError:
            continue
    return cleaned


def scan(root, keys, should_stop=lambda: False):
    """(files read, the paths relative to root of the files that still hold one of the keys): every regular file
    under root, links never followed, read in chunks that overlap by the longest key so a key cannot hide across
    a chunk's end. A file that cannot be read is counted and skipped. Stops early, with what it has, when
    should_stop() says so."""
    needles = [key.encode() for key in keys if isinstance(key, str) and key]
    if not needles:
        return 0, []
    longest = max(len(needle) for needle in needles)
    files, holding = 0, []
    for folder, names_below, names in os.walk(root, followlinks=False):
        names_below[:] = [name for name in names_below if not os.path.islink(os.path.join(folder, name))]
        for name in names:
            if should_stop():
                return files, holding
            path = os.path.join(folder, name)
            if os.path.islink(path) or not os.path.isfile(path):
                continue
            files += 1
            try:
                with open(path, "rb") as f:
                    tail = b""
                    while True:
                        chunk = f.read(CHUNK)
                        if not chunk:
                            break
                        window = tail + chunk
                        if any(needle in window for needle in needles):
                            holding.append(os.path.relpath(path, root))
                            break
                        tail = window[-(longest - 1):] if longest > 1 else b""
            except OSError:
                continue
    return files, sorted(holding)
