"""The three folder questions the operator answers for the board's folder picker.

A folder's subfolders, a new folder, and a folder's real path with its
repository, all inside this account's home, with no link followed out of it, no
hidden folder and the same limits and words as the board's own folder picker.
Nothing here runs a command or reads a file but the few git keeps to say where
a repository is. Runs on python3 3.7 and newer, standard library only."""

import os
import re
import stat
import time
import unicodedata

# the folder picker's own limits and words, as the board keeps them for its
# own folders (server.py's FOLDER_ constants and _folder_name_problem)
ROWS_MAX = 2000
SCAN_MAX = 50000
SCAN_TIME = 2.0
COUNT_MAX = 9999
COUNT_TIME = 0.4
PATH_MAX = 4096
NAME_MAX = 255
NAME_BAD = set('<>:"|?*')
JOINERS = set((chr(0x200C), chr(0x200D)))


# ---- the three questions ------------------------------------------------------------

def top():
    return os.path.realpath(os.path.expanduser("~"))


def inside(p, t):
    return p == t or p.startswith(t.rstrip("/") + "/")


def hidden_mark(st):
    return bool(getattr(st, "st_flags", 0) & getattr(stat, "UF_HIDDEN", 0))


def hidden_below(p, t):
    at = p
    while at != t and inside(at, t):
        if os.path.basename(at).startswith("."):
            return True
        try:
            if hidden_mark(os.stat(at)):
                return True
        except OSError:
            pass
        at = os.path.dirname(at)
    return False


def typed(text, t):
    """~ alone or before a slash is home; another account's ~name is never
    looked up, so no answer can tell which accounts there are."""
    if not text.startswith("~"):
        return text
    if text == "~" or text[1] == "/":
        return t + text[1:]
    return None


def named(path, base, t):
    if max(len(path.encode("utf-8", "surrogatepass")), len(base.encode("utf-8", "surrogatepass"))) > PATH_MAX:
        return None, "that path is too long"
    try:
        p = typed(path, t) if path else t
        if p is not None and not os.path.isabs(p):
            start = typed(base, t) if base else t
            p = None if start is None else os.path.join(start if os.path.isabs(start) else t, p)
        if p is None:
            return None, "outside the home folder"
        p = os.path.realpath(p)
    except (OSError, ValueError):
        return None, "that path cannot be read"
    if not inside(p, t):
        return None, "outside the home folder"
    if hidden_below(p, t):
        return None, "that folder is hidden"
    try:
        if not os.path.exists(p):
            return None, "no folder there"
        if not os.path.isdir(p):
            return None, "that is a file, not a folder"
    except (OSError, ValueError):
        return None, "that path cannot be read"
    return p, None


def natural(name):
    return [int(part) if i % 2 else part for i, part in enumerate(re.split(r"(\d+)", name.casefold()))]


def rows(p, t):
    """p's subfolders, sorted, and whether the reading stopped short: a folder
    of more than SCAN_MAX names, or a disk slower than SCAN_TIME, is read that
    far and no further. A link is listed only where it may be opened."""
    out, seen, cut = [], 0, False
    ends = time.monotonic() + SCAN_TIME
    with os.scandir(p) as entries:
        for e in entries:
            seen += 1
            if seen > SCAN_MAX or time.monotonic() > ends:
                cut = True
                break
            if e.name.startswith("."):
                continue
            try:
                if not e.is_dir():
                    continue
                st = e.stat()
                if e.is_symlink():
                    target = os.path.realpath(e.path)
                    if not inside(target, t) or hidden_below(target, t):
                        continue
            except (OSError, RuntimeError):
                continue
            if not hidden_mark(st):
                out.append((e.name, e.path, st.st_mtime))
    out.sort(key=lambda row: natural(row[0]))
    return out, cut


def count(p):
    n = 0
    try:
        with os.scandir(p) as entries:
            for e in entries:
                if not e.name.startswith("."):
                    n += 1
                    if n > COUNT_MAX:
                        break
    except OSError:
        return None
    return n


def op_dirs(path, base):
    t = top()
    p, why = named(path, base, t)
    if p is None:
        return {"error": why}
    trail, at = [], p
    while True:
        trail.append({"name": os.path.basename(at) or at, "path": at})
        if at == t:
            break
        at = os.path.dirname(at)
    trail.reverse()
    answer = {"path": p, "name": os.path.basename(p) or p,
              "short": "~" if p == t else "~/" + os.path.relpath(p, t),
              "top": t, "parent": os.path.dirname(p) if p != t else None,
              "trail": trail, "dirs": [], "more": 0, "cut": False, "unreadable": False}
    try:
        found, answer["cut"] = rows(p, t)
    except OSError:
        answer["unreadable"] = True
        return {"answer": answer}
    answer["more"] = max(0, len(found) - ROWS_MAX)
    ends = time.monotonic() + COUNT_TIME
    for name, full, modified in found[:ROWS_MAX]:
        items = count(full) if time.monotonic() < ends else None
        row = {"name": name, "path": full, "modified": modified, "items": items}
        if items is not None and items > COUNT_MAX:
            row.update(items=COUNT_MAX, itemsCut=True)
        answer["dirs"].append(row)
    return {"answer": answer}


def name_problem(name):
    if not name:
        return "a folder needs a name"
    if "/" in name or "\\" in name:
        return "a folder name cannot hold a slash"
    if name.startswith("."):
        return "a folder name cannot start with a dot"
    if any(unicodedata.category(c) == "Cc" for c in name):
        return "a folder name cannot hold a control character"
    if any(unicodedata.category(c) in ("Cf", "Cs", "Zl", "Zp") and c not in JOINERS for c in name):
        return "a folder name cannot hold an invisible character"
    if any(c in NAME_BAD for c in name):
        return 'a folder name cannot hold any of < > : " | ? *'
    if len(name.encode("utf-8", "surrogatepass")) > NAME_MAX:
        return "that name is too long"
    return None


def op_mkdir(path, name):
    why = name_problem(name)
    if why:
        return {"error": why}
    parent, why = named(path, "", top())
    if parent is None:
        return {"error": why}
    made = os.path.join(parent, name)
    try:
        os.mkdir(made)
    except FileExistsError:
        return {"error": "a folder by that name is already here"}
    except PermissionError:
        return {"error": "the board may not make a folder here"}
    except OSError:
        return {"error": "that folder could not be made"}
    return {"answer": {"ok": True, "name": name, "path": made}}


def op_describe(path):
    p, why = named(path, "", top())
    if p is None:
        return {"error": why}
    return {"answer": {"path": p, "name": os.path.basename(p) or p, "git": git_common(p)}}


def _first_line(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read(4096).strip()


def git_common(p):
    """The repository holding p, as its git common dir, found the way git
    finds it without running git: the nearest folder at or above p with a
    .git, either the repository itself or, in a worktree, a file naming it,
    and then that one's commondir when it has one. None without a
    repository."""
    at = p
    while True:
        dot = os.path.join(at, ".git")
        gitdir = None
        try:
            if os.path.isdir(dot):
                gitdir = dot
            elif os.path.isfile(dot):
                line = _first_line(dot)
                if not line.startswith("gitdir:"):
                    return None
                named_dir = line[len("gitdir:"):].strip()
                gitdir = named_dir if os.path.isabs(named_dir) else os.path.join(at, named_dir)
        except OSError:
            return None
        if gitdir is not None:
            common = gitdir
            try:
                rel = _first_line(os.path.join(gitdir, "commondir"))
                if rel:
                    common = rel if os.path.isabs(rel) else os.path.join(gitdir, rel)
            except OSError:
                pass
            return os.path.realpath(common)
        parent = os.path.dirname(at)
        if parent == at:
            return None
        at = parent


OPS = {"dirs": (op_dirs, 2), "mkdir": (op_mkdir, 2), "describe": (op_describe, 1)}


def answer(ask):
    """One question from the board, answered: {id, answer} or {id, error}.
    A question that is not one of OPS, or not in its shape, is refused."""
    qid = ask.get("id") if isinstance(ask, dict) else None
    if not isinstance(qid, str):
        return None
    op, args = ask.get("op"), ask.get("args")
    if op not in OPS or not isinstance(args, list) or len(args) != OPS[op][1] \
            or not all(isinstance(a, str) for a in args):
        return {"id": qid, "error": "the server does not answer that"}
    try:
        out = OPS[op][0](*args)
    except Exception:
        out = {"error": "the server could not answer that"}
    return {"id": qid, **out}
