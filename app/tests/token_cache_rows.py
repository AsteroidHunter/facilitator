"""Reads the token counts' cache file, data/tokens-cache.sqlite, for the tests,
and writes what the board before it kept in tokens-cache.json for the same
counts. Standard library only, so the Node tests can start it with the Python
they start the server with. Not a test.

    rows(db)       {"version": the layout's number, "files": {path: record},
                    "limits": the kept limits or None}; a record is as the
                    file holds it, without its ids
    old_cache(db, version=3, limits=True)
                   the JSON the board before this one wrote for the same
                   counts: each record with its ids back (a Claude file's as
                   {id: [day, input, cache_write, cache_read, output]}, a
                   Codex file's as a list), no "board" in a version 2 one, and
                   the kept limits unless limits is False

    python3 token_cache_rows.py rows <db>
    python3 token_cache_rows.py old <db> <version> <out.json> [--no-limits]
"""

import json
import sqlite3
import sys
from pathlib import Path


def _open(db) -> sqlite3.Connection:
    # read only, and a database that is not there is an error, not a new file
    return sqlite3.connect(Path(db).resolve().as_uri() + "?mode=ro", uri=True)


def _limits(con):
    row = con.execute("SELECT value FROM meta WHERE key = 'limits'").fetchone()
    return json.loads(row[0]) if row else None


def rows(db) -> dict:
    con = _open(db)
    try:
        return {"version": con.execute("PRAGMA user_version").fetchone()[0],
                "files": {path: json.loads(rec) for path, rec in con.execute("SELECT path, rec FROM files")},
                "limits": _limits(con)}
    finally:
        con.close()


def old_cache(db, version: int = 3, limits: bool = True) -> dict:
    con = _open(db)
    try:
        files = {}
        for n, path, rec in con.execute("SELECT n, path, rec FROM files").fetchall():
            rec = json.loads(rec)
            if rec["tool"] == "claude":
                rec["ids"] = {fp: [day, *counts] for fp, day, *counts in con.execute(
                    "SELECT fp, day, input, cache_write, cache_read, output FROM ids WHERE file = ?", (n,))}
            else:
                rec["ids"] = [fp for (fp,) in con.execute("SELECT fp FROM ids WHERE file = ?", (n,))]
            if version == 2:
                rec.pop("board", None)
            files[path] = rec
        body = {"version": version, "files": files}
        kept = _limits(con) if limits else None
        if kept:
            body["limits"] = kept
        return body
    finally:
        con.close()


def main(argv: list) -> int:
    if len(argv) == 3 and argv[1] == "rows":
        print(json.dumps(rows(argv[2])))
        return 0
    if len(argv) in (5, 6) and argv[1] == "old" and (len(argv) == 5 or argv[5] == "--no-limits"):
        body = old_cache(argv[2], int(argv[3]), limits=len(argv) == 5)
        Path(argv[4]).write_text(json.dumps(body, separators=(",", ":")))
        return 0
    print(__doc__.split("\n\n")[-1].strip(), file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
