"""The board's own database: one SQLite file beside state.json, board.sqlite.

For now it holds one table, the reminder history: every event of every
reminder and follow-up on the board, one row each, kept for good. Rows are
only ever added. The live reminders stay on their cards in state.json; this
is the record of what happened to them.

The file is the board's, not the history's, because the board's own state is
meant to move into it later. Its layout moves by numbered steps (STEPS), each
run once and in order and counted in SQLite's own user_version, so a later
step adds tables beside the ones here and never has to move them.

server.py writes in the step that follows a save, once the new state file is
installed (_commit_side_effects), on the thread that saved and under the
board's lock, so the history never records an event the board then took
back. The save's file also carries those rows (rows_due), so a hard stop
before they are written loses none: the next start inserts the missing ones
(holds() says whether one is there). A write is one short transaction: WAL, so a reader never holds it up,
and synchronous FULL, so a row that was written stays written, at the cost of
one flush of the log file, far less than the state file's own save. A read
opens a connection of its own that writes nothing, so a long read never holds
the board.

Standard library only. The file is private to this account, like the files
its words come from.
"""

from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path

NAME = "board.sqlite"
TIMEOUT = 1.0          # seconds a connection waits for another's lock before it fails
READ_MAX = 500         # events one read answers at most

# the steps that make the file what it is now, in order; step N is the one
# that takes user_version from N - 1 to N
STEPS = (
    """
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    -- one row for each thing that happened to a reminder or a follow-up:
    --   ts        when it happened, seconds since 1970
    --   event     set, fired, answered, changed or ended
    --   outcome   for fired: on time, late, skipped or missed; for changed:
    --             edited, paused, resumed or snoozed; for ended: ran out,
    --             cancelled, work done, awaited card deleted or card deleted;
    --             empty for set and answered
    --   reminder  its id (r7); kind once, every, after (a follow-up) or on (a rule)
    --   box, lane the card it is on, and that card's lane then
    --   actor     who acted: the agent's name, or board for the board's own clock
    --   text      its words then
    --   record    JSON: the whole reminder as it stood, as GET /schedules shows it
    --   details   JSON: what this event alone says (when it was due, how late,
    --             the line handed to the agent, what an edit changed, ...)
    --   source    live, or backfill for an event read back from what the board
    --             kept before this table
    CREATE TABLE reminder_events (
        seq INTEGER PRIMARY KEY, ts REAL NOT NULL, event TEXT NOT NULL,
        outcome TEXT NOT NULL DEFAULT '', reminder TEXT NOT NULL, kind TEXT NOT NULL,
        box TEXT NOT NULL, lane TEXT NOT NULL, actor TEXT NOT NULL, text TEXT NOT NULL,
        record TEXT NOT NULL, details TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'live');
    CREATE INDEX reminder_events_box ON reminder_events (box, seq);
    CREATE INDEX reminder_events_lane ON reminder_events (lane, seq);
    CREATE INDEX reminder_events_reminder ON reminder_events (reminder, seq);
    """,
)

COLUMNS = ("ts", "event", "outcome", "reminder", "kind", "box", "lane", "actor", "text", "record",
           "details", "source")


def connect(path) -> sqlite3.Connection:
    """The board's connection to the file, made when it is missing and brought
    up to the latest step. For the board's own thread, under its lock."""
    path = Path(path)
    # made for this account alone before SQLite opens it; the journal files
    # SQLite makes beside it take its mode
    os.close(os.open(path, os.O_RDWR | os.O_CREAT, 0o600))
    os.chmod(path, 0o600)
    db = sqlite3.connect(path, timeout=TIMEOUT, check_same_thread=False, isolation_level=None)
    try:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=FULL")
        at = db.execute("PRAGMA user_version").fetchone()[0]
        for step, script in enumerate(STEPS[at:], start=at + 1):
            # each step whole or not at all, its number moving with it
            db.execute("BEGIN IMMEDIATE")
            try:
                for statement in _statements(script):
                    db.execute(statement)
                db.execute(f"PRAGMA user_version={step}")
                db.execute("COMMIT")
            except BaseException:
                db.execute("ROLLBACK")
                raise
    except BaseException:
        db.close()
        raise
    return db


def _statements(script: str) -> list:
    """A step's statements one by one: executescript would commit the step's
    own transaction part way through."""
    out, part = [], ""
    for line in script.splitlines():
        line = line.split("--", 1)[0]
        part += line + "\n"
        if sqlite3.complete_statement(part):
            if part.strip():
                out.append(part.strip())
            part = ""
    return out


def get_meta(db: sqlite3.Connection, key: str) -> str | None:
    row = db.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return row[0] if row else None


def set_meta(db: sqlite3.Connection, key: str, value: str) -> None:
    db.execute("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", (key, value))


def record(db: sqlite3.Connection, events: list, meta: dict | None = None) -> None:
    """Add events, each a dict of COLUMNS (record and details as JSON text),
    in one transaction, with any meta keys beside them."""
    db.execute("BEGIN IMMEDIATE")
    try:
        db.executemany(f"INSERT INTO reminder_events ({', '.join(COLUMNS)}) VALUES "
                       f"({', '.join('?' for _ in COLUMNS)})",
                       [tuple(e[c] for c in COLUMNS) for e in events])
        for key, value in (meta or {}).items():
            set_meta(db, key, value)
        db.execute("COMMIT")
    except BaseException:
        db.execute("ROLLBACK")
        raise


def holds(db: sqlite3.Connection, event: dict) -> bool:
    """Whether this very event, every column of it, is kept already. A save's
    events go in as one transaction, so its first event says whether the rest
    went in with it (server.py, _rows_recover)."""
    where = " AND ".join(f"{c} = ?" for c in COLUMNS)
    return db.execute(f"SELECT 1 FROM reminder_events WHERE {where} LIMIT 1",
                      tuple(event[c] for c in COLUMNS)).fetchone() is not None


def known(db: sqlite3.Connection, reminder: str, box: str) -> bool:
    """Whether any event of this reminder on this card is kept."""
    return db.execute("SELECT 1 FROM reminder_events WHERE reminder = ? AND box = ? LIMIT 1",
                      (reminder, box)).fetchone() is not None


def read(path, *, box: str | None = None, lane: str | None = None, reminder: str | None = None,
         before: int | None = None, limit: int = 50) -> tuple[list, bool]:
    """Events newest first, each a dict with seq and COLUMNS (record and
    details read back from JSON), for a card, a lane or both, and one
    reminder when named; before= gives the ones older than that seq, which is
    how a next page is asked for. Answers (events, more). A file that is not
    there yet holds none. Its own connection, which writes nothing."""
    path = Path(path)
    if not path.exists():
        return [], False
    where, args = [], []
    for column, value in (("box", box), ("lane", lane), ("reminder", reminder)):
        if value is not None:
            where.append(f"{column} = ?")
            args.append(value)
    if before is not None:
        where.append("seq < ?")
        args.append(before)
    limit = max(1, min(int(limit), READ_MAX))
    db = sqlite3.connect(path.absolute().as_uri() + "?mode=rw", uri=True, timeout=TIMEOUT)
    try:
        db.execute("PRAGMA query_only=1")
        if db.execute("PRAGMA user_version").fetchone()[0] < 1:
            return [], False     # made a moment ago, its first step not yet in
        rows = db.execute(f"SELECT seq, {', '.join(COLUMNS)} FROM reminder_events"
                          f"{' WHERE ' + ' AND '.join(where) if where else ''} ORDER BY seq DESC LIMIT ?",
                          (*args, limit + 1)).fetchall()
    finally:
        db.close()
    out = []
    for row in rows[:limit]:
        event = dict(zip(("seq", *COLUMNS), row))
        for name in ("record", "details"):
            try:
                event[name] = json.loads(event[name])
            except ValueError:
                event[name] = None
        out.append(event)
    return out, len(rows) > limit
