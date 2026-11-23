"""The history index (server.py: _HistoryIndex), which GET /history reads a card's
older replies through. It holds where each card's agent rows stand in the
transcript and follows the file the way the search index does, so a card's
history is read from its own rows and not from every row. These cases check that
it gives what the whole scan (_history_scan) gives, whatever happened to the file.

  same      every card's answer is the scan's: the legacy flag before the schema
            marker and not after it, a row written twice under one operation id
            once, the cap at HISTORY_MAX + 1, words that take more than a byte a
            character ahead of a row, a card with no rows, a missing file
  follows   rows appended after the first ask are read from where it stopped and
            the rows before them are not parsed again; a marker appended later
            turns the rows after it, and only those, into durable ones; a row
            with no newline yet is in the answer and is taken in when its
            newline comes
  rebuilds  a file cut short, replaced by another, or changed in place is read
            again from its start; a file that changed under the index is never
            answered from stale places, it is scanned whole
  route     GET /history's own answer: the pages, their meta, and the live
            reply left out

The server is loaded as a module, every file it writes moved into a temporary
folder.

    python3 -m unittest tests/test_history_index.py
"""

import importlib.util
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="history-index-logs-"))


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_history_index", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
MARKER = {"kind": "schema", "schema": "reply_variants", "version": 1}


def agent(box, text, **more):
    return {"box": box, "kind": "agent", "text": text, "ts": 1700000000, **more}


def line(row):
    return json.dumps(row) + "\n"


class Index(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="history-index-run-")).resolve()
        self.path = self.dir / "transcript.jsonl"
        self.patch = mock.patch.object(S, "TRANSCRIPT_PATH", self.path)
        self.patch.start()
        self.index = S._HistoryIndex()

    def tearDown(self):
        self.patch.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    def write(self, *rows, mode="w"):
        with open(self.path, mode) as f:
            for row in rows:
                f.write(row if isinstance(row, str) else line(row))

    def same(self, box):
        got, want = self.index.rows_of(box), S._history_scan(box)
        self.assertEqual(json.dumps(got, sort_keys=True), json.dumps(want, sort_keys=True), box)
        return got

    def test_every_card_is_what_the_whole_scan_gives(self):
        self.write(agent("a", "old --- full one"), agent("b", "b one"), {"box": "a", "kind": "user", "text": "hi"},
                   agent("a", "ünïcödé ✓ words that are more than a byte each"), MARKER,
                   agent("a", "durable one", op="op-1"), agent("a", "durable one again", op="op-1"),
                   agent("b", "b two"), "not json at all\n", "[1, 2]\n", agent("c", "x" * 50))
        for box in ("a", "b", "c", "nobody"):
            self.same(box)
        rows = self.index.rows_of("a")
        self.assertEqual([legacy for _, legacy in rows], [True, True, False], "the marker splits the rows; a repeated op is one")
        self.assertEqual(self.index.rows_of("nobody"), [])

    def test_the_cap_is_the_scans(self):
        self.write(*[agent("a", "reply %d" % i) for i in range(S.HISTORY_MAX + 40)])
        rows = self.same("a")
        self.assertEqual(len(rows), S.HISTORY_MAX + 1)
        self.assertEqual(rows[-1][0]["text"], "reply %d" % (S.HISTORY_MAX + 39))

    def test_a_missing_file_is_no_rows(self):
        self.assertEqual(self.index.rows_of("a"), [])
        self.write(agent("a", "now it is there"))
        self.assertEqual(len(self.same("a")), 1)

    def test_rows_appended_later_are_read_from_where_it_stopped(self):
        self.write(agent("a", "one"), agent("b", "other"))
        self.assertEqual(len(self.same("a")), 1)
        taken = []
        real = self.index._note
        with mock.patch.object(self.index, "_note", side_effect=lambda row, at: taken.append(at) or real(row, at)):
            self.write(agent("a", "two"), agent("b", "more"), mode="a")
            self.assertEqual(len(self.same("a")), 2)
            self.assertEqual(len(taken), 2 + 0, "only the two new rows were parsed: " + str(taken))
            taken.clear()
            self.same("b")
            self.assertEqual(taken, [], "an ask with nothing new reads nothing")

    def test_a_marker_appended_later_turns_only_the_rows_after_it(self):
        self.write(agent("a", "before"))
        self.assertEqual([l for _, l in self.same("a")], [True])
        self.write(MARKER, agent("a", "after"), mode="a")
        self.assertEqual([l for _, l in self.same("a")], [True, False])

    def test_a_row_with_no_newline_yet_is_answered_and_taken_in_with_its_newline(self):
        self.write(agent("a", "whole"), json.dumps(agent("a", "no newline yet")))
        self.assertEqual([r["text"] for r, _ in self.same("a")], ["whole", "no newline yet"])
        self.write("\n", agent("a", "next"), mode="a")
        self.assertEqual([r["text"] for r, _ in self.same("a")], ["whole", "no newline yet", "next"])
        self.write('{"box": "a", "kind": "ag', mode="a")
        self.assertEqual(len(self.same("a")), 3, "half a row is no row")

    def test_a_file_cut_short_is_read_again(self):
        self.write(*[agent("a", "reply %d" % i) for i in range(30)])
        self.assertEqual(len(self.same("a")), 30)
        self.write(agent("a", "only"), agent("b", "b"))
        self.assertEqual([r["text"] for r, _ in self.same("a")], ["only"])

    def test_a_file_replaced_by_another_is_read_again(self):
        self.write(*[agent("a", "old %d" % i) for i in range(5)])
        self.same("a")
        other = self.dir / "other.jsonl"
        other.write_text("".join(line(agent("a", "new %d" % i)) for i in range(9)))
        os.replace(other, self.path)
        self.assertEqual([r["text"] for r, _ in self.same("a")][:2], ["new 0", "new 1"])

    def test_a_file_changed_in_place_is_never_answered_from_stale_places(self):
        self.write(*[agent("a", "old %d" % i) for i in range(5)], agent("b", "b"))
        self.same("a")
        # the same length of file, other rows after its first bytes
        self.write(agent("a", "old 0"), *[agent("b", "old %d" % i) for i in range(1, 5)], agent("a", "bb"))
        self.same("a")
        self.same("b")

    def test_the_route_answers_pages_meta_and_leaves_the_live_reply_out(self):
        self.write(agent("m1", "first", reply_id="r1", reply_ts=5), agent("m1", "second", reply_id="r2", reply_ts=6),
                   agent("m1", "third live", reply_id="r3", reply_ts=7))
        boxes = [{"id": "m1", "project": "facilitator", "reply_kind": "agent"}]
        with mock.patch.dict(S._state, {"boxes": boxes}):
            status, said = S._get_history(S.Query({"box": ["m1"]}), None)
            self.assertEqual(status, 200)
            self.assertEqual(said["replies"], ["first", "second"])
            self.assertEqual([m["id"] for m in said["replyMeta"]], ["r1", "r2"])
            self.assertEqual(S._get_history(S.Query({"box": ["nobody"]}), None)[0], 400)
            boxes[0]["reply_kind"] = "note"
            self.assertEqual(S._get_history(S.Query({"box": ["m1"]}), None)[1]["replies"], ["first", "second", "third live"])


if __name__ == "__main__":
    unittest.main()
