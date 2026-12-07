"""The files a message names, put on this computer for the agent that gets the message.

A person attaches a picture, a video, a recording, a PDF or another file to a card's message, and the
board writes each one into the message as its address on the board, /uploads/NAME. An agent that is
handed that line has to open the address itself. This module is what the operator uses instead: it puts
each file in a folder for the project on the agent's own computer, and writes the file's path, its kind
and its size in the message in the address's place, so the agent opens it with its own tools and a worker
the agent starts can be given the path in its brief.

  files_in(line)        the names on a line that holds nothing but attachment addresses, or None
  render(text, place)   the text with each such line (outside a code block) made one line per file
  lane_folder(...)      a project's attachments folder, made for this account alone
  Shelf                 places a message's files in that folder, reuses and prunes them, and renders a text
  MacSource             where a file comes from on the Mac: a clone of the board's own file
  DoorSource            where a file comes from on a server: a sealed download through the agent door
  missing_all(...)      the text with every file named as missing, for a folder that could not be made

Two sources fill the folder. On the Mac the file is a clone of the board's file (cp -c), which takes no
disk until the copy is changed. On a server it is a download through the agent door that the board's seal
is checked over before the file is kept (cards.Board.download).

Nothing here raises for a file that cannot be placed: the line names the file and says why, in words that
never hold the file's name. The text a message is stored as is never changed; only the text sent to the
agent is rewritten, each time it is sent.

It runs on a server's python3 3.7 and newer, and imports the standard library and cards (for the board's
errors) only.
"""
import os
import re
import secrets
import stat
import subprocess
import threading
import time
import urllib.parse

import cards

ADDRESS = "/uploads/"                   # where the board's own address of an attached file starts
ATTACHMENTS = "attachments"             # the folder of the project folders, in the operator's folder
MOST = 100 * 1024 * 1024                # bytes of the largest file kept: the most the board accepts
MESSAGE_TOTAL = 600                     # seconds one message's files may take in all (the board takes a card back at 15 minutes)
STALL = 60                              # seconds a download may get no data before it counts as a dropped connection
RETRY_AFTER = 5                         # seconds before a dropped download is tried once more
KEEP_DAYS = 30                          # days a file is kept after the last message that named it
PART_DAYS = 1                           # days a half-placed file (a hidden .part) is kept, after a crash
PRUNE_EVERY = 24 * 3600                 # seconds between two clean-ups of a folder

DAY = 24 * 3600
COPY_LIMIT = 120                        # seconds a clone or copy of a file may take on the Mac

# the project's name, as the operator names its lanes (lanes.LANE; lanes imports this module, so it is
# written again here)
LANE = re.compile(r"[a-z0-9][a-z0-9-]{0,99}")

# the words for a file's extension, in a message's line; the board decides which files it takes (it keeps
# its own list), so any other extension is a "file"
KINDS = {"." + extension: words
         for words, extensions in (
             ("picture", "png jpg jpeg gif webp"),
             ("SVG picture", "svg"),
             ("video", "mp4 m4v mov webm ogv"),
             ("sound recording", "mp3 m4a aac wav ogg oga opus weba"),
             ("PDF", "pdf"),
             ("Word document", "doc docx"),
             ("text file", "log txt md csv json"))
         for extension in extensions.split()}

# why a file is not there, as the agent reads it; none ever holds the file's name
WHY_NAME = "the name is not one the board gives a file"
WHY_NOT_IN_UPLOADS = "the board's uploads folder has no file by that name"
WHY_NOT_ON_CARD = "the board has no file by that name in this card's messages"
WHY_REFUSED = "the board turned the download down"
WHY_STATUS = "the board answered %d to its download"
WHY_UNSEALED = "its download could not be checked as your board's, so it was thrown away"
WHY_TOO_BIG = "it is larger than 100 MiB"
WHY_UNREACHABLE = "the board could not be reached to download it"
WHY_TOO_SLOW = "its download did not finish within the 10 minutes a message's files may take"
WHY_SAVE = "it could not be saved here (%s)"
WHY_FOLDER = "the project's attachments folder could not be made (%s)"

_OPENING = re.compile(r"^ {0,3}(`{3,}|~{3,})")
_CLOSING = re.compile(r"^ {0,3}(`{3,}|~{3,})[ \t\r]*$")


def _now():
    """The time a file's age is counted from (epoch seconds), one place for a test to move."""
    return time.time()


def _strerror(problem):
    """What an OSError says in words (never the file's name), else its type's name."""
    return problem.strerror or type(problem).__name__


def files_in(line):
    """The names on line when it holds nothing but attachment addresses, else None: every word on it
    starts with /uploads/ and goes on after it, and a name is what follows, cut at the first ? or #
    and with its %-escapes decoded. The rule is the page's own (card-logic.js, sentOrder), which reads
    the messages of both pages: the Mac page writes one file a line after the person's words, and the
    phone writes all the pictures on one line before them."""
    words = line.split()
    if not words:
        return None
    names = []
    for word in words:
        if not word.startswith(ADDRESS) or len(word) <= len(ADDRESS):
            return None
        names.append(urllib.parse.unquote(re.split(r"[?#]", word[len(ADDRESS):], maxsplit=1)[0]))
    return names


def proper(name):
    """Whether name is one the board could have given a file: not empty, not . or .., no leading dot, no
    slash, backslash or NUL (a name that could reach outside the folder), no backtick (the board keeps
    only letters, digits, dot, dash, underscore and space, and the line names a file between
    backticks), and at most 255 bytes. There is no rule for the stamp the board puts in front of a
    name: files without one exist."""
    if not isinstance(name, str) or name in ("", ".", "..") or name.startswith("."):
        return False
    if "/" in name or "\\" in name or "\x00" in name or "`" in name:
        return False
    try:
        return len(name.encode("utf-8")) <= 255
    except UnicodeEncodeError:
        return False


def kind_of(name):
    """The word for the kind of file name is, from its extension, else "file"."""
    return KINDS.get(os.path.splitext(name)[1].lower(), "file")


def size_words(size):
    """A size in the units Finder shows (1,000 bytes a KB, 1,000,000 a MB): "under 1 KB", "N KB" or
    "N.N MB". A size that rounds up to 1,000 KB is shown as 1.0 MB."""
    size = max(0, int(size))
    if size < 1000:
        return "under 1 KB"
    kilobytes = (size + 500) // 1000
    if size < 1000000 and kilobytes < 1000:
        return "%d KB" % kilobytes
    return "%.1f MB" % (size / 1000000.0)


def placed_line(path, size, name):
    """The line that stands in a message for a file that is on this computer."""
    return "Attached file: `%s` (%s, %s)" % (path, kind_of(name), size_words(size))


def missing_line(name, why):
    """The line that stands in a message for a file that could not be put on this computer."""
    return "Attached file `%s` could not be put on this computer: %s." % (name, why)


def _line_for(name, place):
    """The one line for one name: place(name) gives (path, None) or (None, why)."""
    try:
        path, why = place(name)
    except Exception as problem:
        path, why = None, WHY_SAVE % type(problem).__name__
    if path is None:
        return missing_line(name, why or WHY_SAVE % "it was not placed")
    try:
        size = os.stat(path).st_size
    except OSError as problem:
        return missing_line(name, WHY_SAVE % _strerror(problem))
    return placed_line(path, size, name)


def render(text, place):
    """text with each attachment line (files_in gives names) outside a fenced code block replaced by one
    line per file, in the person's order: place(name) gives (path, None) for a file that is on this
    computer and (None, why) for one that is not, and each name becomes placed_line or missing_line. The
    same object comes back when no line matched. It raises nothing.

    A fenced block is left as typed, by CommonMark's rule: a line of three or more backticks or tildes
    (after up to three spaces) opens one, and only a line of the same character at least as long closes
    it; one that is never closed keeps the rest of the text as typed. The page's own display rule
    (card-logic.js, sentOrder) leaves a whole message as it is when it holds any fence; this is finer on
    purpose, so a file sent beside a code block still reaches the agent."""
    if not isinstance(text, str) or ADDRESS not in text:
        return text
    out = []
    changed = False
    fence = None
    for line in text.split("\n"):
        if fence is not None:
            out.append(line)
            closing = _CLOSING.match(line)
            if closing and closing.group(1)[0] == fence[0] and len(closing.group(1)) >= fence[1]:
                fence = None
            continue
        opening = _OPENING.match(line)
        if opening:
            fence = (opening.group(1)[0], len(opening.group(1)))
            out.append(line)
            continue
        names = files_in(line)
        if names is None:
            out.append(line)
            continue
        changed = True
        for name in names:
            out.append(_line_for(name, place))
    return "\n".join(out) if changed else text


def missing_all(text, why):
    """text with every file it names shown as missing for why: for a folder that could not be made."""
    return render(text, lambda name: (None, why))


def lane_folder(operator_folder, lane):
    """(the real path of the lane's own attachments folder, None): <operator_folder>/attachments/<lane>,
    made when it is not there yet, each level for this account alone (0700), the way the handoffs folder
    is made. (None, why) when the lane's name cannot name a folder, a link or something other than a
    folder is in the place of either level, or it cannot be made."""
    if not isinstance(lane, str) or not LANE.fullmatch(lane):
        return None, "the lane's name cannot name its attachments folder"
    top = os.path.join(str(operator_folder), ATTACHMENTS)
    place = os.path.join(top, lane)
    try:
        for level in (top, place):
            try:
                os.mkdir(level, 0o700)
            except FileExistsError:
                pass
            seen = os.lstat(level)
            if not stat.S_ISDIR(seen.st_mode):
                return None, "something other than a folder is in the place of " + level
            if stat.S_IMODE(seen.st_mode) != 0o700:
                os.chmod(level, 0o700)
    except OSError as problem:
        return None, WHY_FOLDER % _strerror(problem)
    return os.path.realpath(place), None


class MacSource(object):
    """Where a file comes from on the Mac: the board's own folders of attachments, newest first (data/uploads,
    then data/uploads-old, the board's own order of lookup). The file is cloned, which shares the board file's
    disk until one of the two is changed."""

    def __init__(self, folders):
        self.folders = [os.path.abspath(str(f)) for f in folders or ()]

    def fetch(self, card, name, part, until):
        """Put the file called name at part (a path that does not exist yet) and give None, or give why
        not. card and until are not used here: the Mac's agent key opens every upload, and a clone is
        immediate."""
        if not proper(name):
            return WHY_NAME
        for folder in self.folders:
            source = os.path.join(folder, name)
            try:
                seen = os.lstat(source)
            except (FileNotFoundError, NotADirectoryError):
                continue
            except OSError as problem:
                return WHY_SAVE % _strerror(problem)
            if not stat.S_ISREG(seen.st_mode):
                continue
            # absolute paths, so no name is read as an option; -c clones, and copies by itself where
            # the disk cannot clone (man cp)
            try:
                done = subprocess.run(["/bin/cp", "-c", source, part], stdin=subprocess.DEVNULL,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=COPY_LIMIT)
            except subprocess.TimeoutExpired:
                return WHY_SAVE % "the copy failed"
            if done.returncode != 0:
                return WHY_SAVE % "the copy failed"
            return None
        return WHY_NOT_IN_UPLOADS


class DoorSource(object):
    """Where a file comes from on a server: a download through the agent door, with the lane's key, of
    /uploads/NAME for the card whose message names it (the door serves a file only for such a card and
    seals the whole answer). board is the lane's cards.Board through the door (door.DoorBoard), a board
    of its own, so the listen's cuts never touch a download. The file is kept only when the board's seal
    checked over all of it (cards.Board.download)."""

    def __init__(self, board):
        self.board = board

    def fetch(self, card, name, part, until):
        """Put the file called name at part (a path that does not exist yet) and give None, or give why
        not. The download must finish before until (a time.monotonic() value). A dropped connection, a
        silence of STALL seconds or no answer is tried once more after RETRY_AFTER seconds, when that
        leaves time. What the board's errors say holds the file's address, so none of it is passed on:
        each is a reason of its own."""
        if not proper(name):
            return WHY_NAME
        route = ADDRESS + urllib.parse.quote(name, safe="")
        retried = False
        while True:
            left = until - time.monotonic()
            if left <= 0:
                return WHY_TOO_SLOW
            try:
                status = self.board.download(route, {"box": card}, part, MOST, stall=STALL, total=left)
            except cards.Unsealed:
                return WHY_UNSEALED
            except cards.TooBig:
                return WHY_TOO_BIG
            except cards.TooSlow:
                return WHY_TOO_SLOW
            except cards.BoardError:
                if retried or getattr(self.board, "aborted", False) or until - time.monotonic() <= RETRY_AFTER:
                    return WHY_UNREACHABLE
                retried = True
                time.sleep(RETRY_AFTER)
                continue
            if status == 200:
                return None
            if status == 404:
                return WHY_NOT_ON_CARD
            if status == 403:
                return WHY_REFUSED
            return WHY_STATUS % status


class Shelf(object):
    """One project's attachments folder, and the files placed in it. place gives a file's path (reusing a
    copy that is already there), render rewrites a message's text, prune clears out what has not been
    named for a while.

    folder is the lane's folder (lane_folder), source has fetch(card, name, part, until), note is a
    function that is given a line for the operator's log, or None, and lane names the project in that line.
    A copy is made at a hidden part file and moved into its name only when whole, so a name never holds half
    a file, and a name is placed by one thread at a time."""

    def __init__(self, folder, source, note=None, lane=""):
        self.folder = str(folder)
        self.source = source
        self.note = note
        self.lane = lane
        self._locks = {}
        self._guard = threading.Lock()
        self._pruned = None

    def _lock_of(self, name):
        with self._guard:
            lock = self._locks.get(name)
            if lock is None:
                lock = self._locks[name] = threading.Lock()
            return lock

    def _prune_due(self):
        """Whether it is time to clear the folder: at the first file placed in a run, then once a day."""
        with self._guard:
            now = _now()
            if self._pruned is not None and now - self._pruned < PRUNE_EVERY:
                return False
            self._pruned = now
            return True

    def _noted(self, card, why):
        """One line for the log: the card, the project and the reason, never the file's name."""
        if self.note is None:
            return
        try:
            self.note("an attachment for card %s could not be put in lane %s's attachments folder: %s"
                      % (card, self.lane, why))
        except Exception:
            pass

    def place(self, card, name, until):
        """(the path of the file called name in this folder, None), or (None, why not). The file is there
        already (its time is renewed, so it stays another KEEP_DAYS), or it is fetched from the source
        for card, which must finish before until (a time.monotonic() value). It raises nothing: every
        failure is a reason, and is noted once."""
        if not proper(name):
            self._noted(card, WHY_NAME)
            return None, WHY_NAME
        if self._prune_due():
            try:
                self.prune()
            except Exception:
                pass
        try:
            with self._lock_of(name):
                path, why = self._put(card, name, until)
        except OSError as problem:
            path, why = None, WHY_SAVE % _strerror(problem)
        except Exception as problem:
            path, why = None, WHY_SAVE % type(problem).__name__
        if path is None:
            self._noted(card, why)
        return path, why

    def _put(self, card, name, until):
        path = os.path.join(self.folder, name)
        try:
            seen = os.lstat(path)
        except FileNotFoundError:
            seen = None
        if seen is not None:
            if not stat.S_ISREG(seen.st_mode):
                return None, WHY_SAVE % "something other than a file is in its place"
            try:
                stamp = _now()
                os.utime(path, (stamp, stamp))
            except OSError:
                pass
            return path, None
        part = os.path.join(self.folder, ".%s.part" % secrets.token_hex(8))
        try:
            why = self.source.fetch(card, name, part, until)
            if why is not None:
                return None, why
            # a clone keeps the board file's own time, which would make a file the board has kept for 30
            # days look old the moment it is placed
            stamp = _now()
            os.utime(part, (stamp, stamp))
            os.chmod(part, 0o600)
            os.replace(part, path)
            part = None
            return path, None
        finally:
            if part is not None:
                try:
                    os.remove(part)
                except OSError:
                    pass

    def render(self, card, text, until):
        """text with each attachment line replaced (render), the files placed for card."""
        return render(text, lambda name: self.place(card, name, until))

    def prune(self):
        """Remove what is old in the folder and give how many files went: a file nobody has named for
        KEEP_DAYS, and a hidden part file a crash left, older than PART_DAYS. Only regular files go; a link,
        a folder or anything else is left. A file that is being placed is never removed (its name's lock
        is taken), and an error on one entry leaves it and goes on."""
        removed = 0
        try:
            with os.scandir(self.folder) as found:
                entries = list(found)
        except OSError:
            return 0
        now = _now()
        for entry in entries:
            try:
                if not stat.S_ISREG(entry.stat(follow_symlinks=False).st_mode):
                    continue
                part = entry.name.startswith(".") and entry.name.endswith(".part")
                limit = (PART_DAYS if part else KEEP_DAYS) * DAY
                with self._lock_of(entry.name):
                    seen = os.lstat(entry.path)
                    if stat.S_ISREG(seen.st_mode) and now - seen.st_mtime > limit:
                        os.remove(entry.path)
                        removed += 1
            except OSError:
                continue
        return removed
