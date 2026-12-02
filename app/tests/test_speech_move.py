"""Taking the speech to text keys out of the files an earlier board kept them in, with no board running: the one copy
of the settings file (app_move.scrub_keys), the old folder a move into the app left, whose record's hash of each file
is kept true so the 7-day check still passes (app_move.scrub_old_folder), the copies in the board's own folder and the
proof scan (speech_move). Every key here is an obviously fake one made for the run.

    python3 -B -m unittest tests/test_speech_move.py -v
"""

import json
import os
import secrets
import shutil
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import app_move  # noqa: E402
import data_folder  # noqa: E402
import speech_move  # noqa: E402

KEY = "fake-cartesia-key-for-the-move-tests-" + secrets.token_hex(8)
OTHER = "fake-assemblyai-key-for-the-move-tests-" + secrets.token_hex(8)
STRANGE = 'fake"key\\with-json-escapes-' + secrets.token_hex(4)


def settings(keys, **more):
    return {"rev": 3, "values": {"bgcolor": "#202020"}, "spotify": {"access": "a"},
            "speech": {"provider": "cartesia", "refused": {}, "keys": keys, **more}}


class Folder(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="speech-move-test-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)

    def write(self, path, value, mode=0o600):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(value if isinstance(value, str) else json.dumps(value, indent=1))
        os.chmod(path, mode)
        return path


class ScrubKeys(Folder):
    def test_the_entries_of_the_moved_keys_leave_a_settings_copy_and_nothing_else_changes(self):
        path = self.write(self.root / "settings.json", settings({"cartesia": KEY, "assemblyai": OTHER}, models={"cartesia": "ink-2"}))
        self.assertTrue(app_move.scrub_keys(path, [KEY]))
        kept = json.loads(path.read_text())
        self.assertEqual(kept["speech"], {"provider": "cartesia", "refused": {}, "keys": {"assemblyai": OTHER},
                                          "models": {"cartesia": "ink-2"}})
        self.assertEqual((kept["rev"], kept["values"], kept["spotify"]), (3, {"bgcolor": "#202020"}, {"access": "a"}))
        self.assertTrue(app_move.scrub_keys(path, [OTHER]))
        self.assertEqual(json.loads(path.read_text())["speech"]["keys"], {})
        for text in (KEY, OTHER):
            self.assertNotIn(text, path.read_text())

    def test_a_copy_that_holds_no_moved_key_is_not_written(self):
        path = self.write(self.root / "settings.json", settings({"cartesia": "some-other-fake-key"}))
        os.utime(path, (1_000_000_000, 1_000_000_000))
        before = path.read_bytes()
        self.assertFalse(app_move.scrub_keys(path, [KEY]))
        self.assertFalse(app_move.scrub_keys(path, []))
        self.assertFalse(app_move.scrub_keys(path, ["", None, 5]))
        self.assertFalse(app_move.scrub_keys(self.root / "nothing-here.json", [KEY]))
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(path.stat().st_mtime, 1_000_000_000)

    def test_a_copy_that_is_not_whole_json_loses_the_text_of_the_key(self):
        whole = json.dumps(settings({"cartesia": KEY}), indent=1)
        path = self.write(self.root / "settings.json.bad-20261101T010101", whole[:whole.index(KEY) + len(KEY) + 5])
        self.assertTrue(app_move.scrub_keys(path, [KEY]))
        self.assertNotIn(KEY, path.read_text())
        self.assertIn("rev", path.read_text())

    def test_a_key_that_json_writes_with_escapes_is_found_and_taken_out_in_both_forms(self):
        path = self.write(self.root / "settings.json", settings({"cartesia": STRANGE}))
        self.assertIn(STRANGE.replace("\\", "\\\\").replace('"', '\\"'), path.read_text())
        self.assertTrue(app_move.scrub_keys(path, [STRANGE]))
        self.assertEqual(json.loads(path.read_text())["speech"]["keys"], {})
        self.assertNotIn("with-json-escapes", path.read_text())
        # the same key in a copy that is not JSON, in the escaped form
        text = '{"speech": {"keys": {"cartesia": "' + STRANGE.replace("\\", "\\\\").replace('"', '\\"') + '"'
        broken = self.write(self.root / "settings.json.bad-1", text)
        self.assertTrue(app_move.scrub_keys(broken, [STRANGE]))
        self.assertNotIn("with-json-escapes", broken.read_text())

    def test_the_file_keeps_its_mode_and_no_temporary_file_is_left(self):
        for mode in (0o600, 0o644, 0o400):
            path = self.write(self.root / f"settings-{mode:o}.json", settings({"cartesia": KEY}), mode)
            self.assertTrue(app_move.scrub_keys(path, [KEY]))
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), mode)
        self.assertEqual(sorted(p.suffix for p in self.root.iterdir()), [".json"] * 3)

    def test_which_paths_are_copies_of_the_settings_file(self):
        copy = app_move.settings_copy
        for rel in ("settings.json", "settings.json.tmp", "settings.json.bad-20261101T010101", "backups/a/settings.json",
                    "backups/a/checkout/settings.json"):
            self.assertTrue(copy(rel), rel)
        for rel in ("state.json", "settings.json.bak", "settings.jsonx", "notes/settings.json", "backups/a/state.json",
                    "backups/a/settings.json.tmp", "settings.json/other", "magic-boxes/settings.json"):
            self.assertFalse(copy(rel), rel)


class OldFolder(Folder):
    """An old folder as a move into the app left it, and the record in the board's data/ that names it."""

    def setUp(self):
        super().setUp()
        self.clone, self.old = self.root / "board", self.root / "old"
        (self.clone / "data").mkdir(parents=True)
        text = json.dumps(settings({"cartesia": KEY, "assemblyai": OTHER}), indent=1)
        self.text = text
        for rel in ("settings.json", "settings.json.bad-20261001T000000", "backups/x/settings.json", "state.json", "notes.txt"):
            self.write(self.old / "data" / rel, json.dumps({"boxes": [], "bin": []}) if rel == "state.json"
                       else "plain note" if rel == "notes.txt" else text)
        self.write(self.clone / "data" / "state.json", {"boxes": [], "bin": []})
        files, _ = app_move.data_files(self.old)
        self.moved_at = time.time() - 3 * 86400
        self.record = {"version": 1, "old": str(self.old), "board": str(self.clone), "moved_at": self.moved_at,
                       "moved": "2026-11-28T00:00:00", "files": files}
        self.write(self.clone / "data" / app_move.RECORD, self.record)
        self.write(self.old / "data" / app_move.MARKER, {"version": 1, "board": str(self.clone), "moved_at": self.moved_at,
                                                         "moved": "2026-11-28T00:00:00"})

    def check(self):
        return app_move.move_check(self.clone)

    def test_the_old_folders_copies_are_cleaned_and_the_record_stays_true_so_the_check_still_passes(self):
        self.assertEqual(self.check()["answer"], "ok")
        cleaned = app_move.scrub_old_folder(self.clone, [KEY, OTHER])
        self.assertEqual(cleaned, ["backups/x/settings.json", "settings.json", "settings.json.bad-20261001T000000"])
        for rel in cleaned:
            self.assertNotIn(KEY, (self.old / "data" / rel).read_text())
            self.assertEqual(json.loads((self.old / "data" / rel).read_text())["speech"]["keys"], {})
        record = json.loads((self.clone / "data" / app_move.RECORD).read_text())
        for rel in cleaned:
            self.assertEqual(record["files"][rel], data_folder.file_hash(self.old / "data" / rel))
            self.assertNotEqual(record["files"][rel], self.record["files"][rel])
        self.assertEqual(record["files"]["notes.txt"], self.record["files"]["notes.txt"])        # the others as they were
        self.assertEqual((record["old"], record["moved_at"]), (self.record["old"], self.record["moved_at"]))
        self.assertEqual(self.check()["answer"], "ok", self.check())
        # a day past the 7, the old folder is still due for the Trash
        after = app_move.move_check(self.clone, now=self.moved_at + 8 * 86400)
        self.assertEqual(after["answer"], "due")

    def test_without_the_cleaning_the_check_fails_which_is_why_the_record_is_updated(self):
        # a file changed and the record left alone is what the check refuses
        app_move.scrub_keys(self.old / "data" / "settings.json", [KEY])
        answer = self.check()
        self.assertEqual(answer["answer"], "fail")
        self.assertIn("settings.json", answer["reason"])

    def test_a_file_changed_since_the_move_is_cleaned_but_the_check_it_fails_is_not_made_to_pass(self):
        # the old folder's settings file was written after the move (with the keys still in it): the check fails
        changed = self.write(self.old / "data" / "settings.json", settings({"cartesia": KEY}))
        before = self.check()
        self.assertEqual(before["answer"], "fail")
        self.assertIn("settings.json in the old folder", before["reason"])
        cleaned = app_move.scrub_old_folder(self.clone, [KEY, OTHER])
        self.assertIn("settings.json", cleaned)
        self.assertNotIn(KEY, changed.read_text())                     # the key is out all the same
        record = json.loads((self.clone / "data" / app_move.RECORD).read_text())
        self.assertEqual(record["files"]["settings.json"], self.record["files"]["settings.json"])     # not blessed
        for rel in ("backups/x/settings.json", "settings.json.bad-20261001T000000"):        # the unchanged ones are
            self.assertEqual(record["files"][rel], data_folder.file_hash(self.old / "data" / rel))
        after = self.check()
        self.assertEqual((after["answer"], after["reason"]), (before["answer"], before["reason"]))

    def test_nothing_is_cleaned_when_no_copy_holds_a_key_or_there_is_no_record_or_no_old_folder(self):
        self.assertEqual(app_move.scrub_old_folder(self.clone, ["some-other-fake-key"]), [])
        self.assertEqual(self.check()["answer"], "ok")
        (self.clone / "data" / app_move.RECORD).unlink()
        self.assertEqual(app_move.scrub_old_folder(self.clone, [KEY]), [])
        self.assertIn(KEY, (self.old / "data" / "settings.json").read_text())
        self.write(self.clone / "data" / app_move.RECORD, self.record)
        shutil.rmtree(self.old)
        self.assertEqual(app_move.scrub_old_folder(self.clone, [KEY]), [])
        for bad in ("text", [], {"old": 5}, {"old": str(self.old), "files": []}):
            self.write(self.clone / "data" / app_move.RECORD, bad)
            self.assertEqual(app_move.scrub_old_folder(self.clone, [KEY]), [])

    def test_a_copy_the_record_does_not_know_and_a_link_are_left_alone(self):
        self.write(self.old / "data" / "settings.json.tmp", self.text)         # added after the move: not in the record
        outside = self.write(self.root / "outside.json", self.text)
        (self.old / "data" / "settings.json.bad-link").symlink_to(outside)
        record = json.loads((self.clone / "data" / app_move.RECORD).read_text())
        record["files"]["settings.json.bad-link"] = data_folder.file_hash(self.old / "data" / "settings.json.bad-link")
        self.write(self.clone / "data" / app_move.RECORD, record)
        cleaned = app_move.scrub_old_folder(self.clone, [KEY])
        self.assertNotIn("settings.json.tmp", cleaned)
        self.assertNotIn("settings.json.bad-link", cleaned)
        self.assertIn(KEY, (self.old / "data" / "settings.json.tmp").read_text())
        self.assertIn(KEY, outside.read_text())


class Board(Folder):
    def test_the_boards_own_copies_are_found_and_cleaned_and_its_settings_file_is_left_to_the_board(self):
        data = self.root / "data"
        text = json.dumps(settings({"cartesia": KEY}), indent=1)
        for rel in ("settings.json", "settings.json.tmp", "settings.json.bad-1", "backups/a/settings.json",
                    "backups/a/checkout/settings.json", "backups/a/deeper/more/settings.json", "other/settings.json"):
            self.write(data / rel, text)
        (data / "backups" / "a" / "settings.json.link").symlink_to(data / "settings.json")
        found = [str(p.relative_to(data)) for p in speech_move.board_copies(data)]
        self.assertEqual(found, ["backups/a/checkout/settings.json", "backups/a/settings.json", "settings.json.bad-1",
                                 "settings.json.tmp"])
        cleaned = speech_move.scrub_board(data, [KEY])
        self.assertEqual(sorted(cleaned), found)
        self.assertIn(KEY, (data / "settings.json").read_text())                 # the board rewrites this one itself
        self.assertIn(KEY, (data / "backups" / "a" / "deeper" / "more" / "settings.json").read_text())

    def test_the_scan_names_every_file_that_holds_a_key_and_counts_the_files_it_read(self):
        root = self.root / "board"
        self.write(root / "a" / "clean.txt", "nothing")
        self.write(root / "a" / "holds.txt", "before " + KEY + " after")
        self.write(root / "b" / "c" / "holds-other.log", OTHER)
        (root / "b" / "empty").write_text("")
        outside = self.write(self.root / "outside.txt", KEY)
        (root / "link-to-file").symlink_to(outside)
        (root / "link-to-folder").symlink_to(self.root, target_is_directory=True)
        files, holding = speech_move.scan(root, [KEY, OTHER])
        self.assertEqual(holding, ["a/holds.txt", "b/c/holds-other.log"])
        self.assertEqual(files, 4)
        self.assertEqual(speech_move.scan(root, ["some-other-fake-key"]), (4, []))
        self.assertEqual(speech_move.scan(root, []), (0, []))
        self.assertEqual(speech_move.scan(root, ["", None]), (0, []))

    def test_a_key_across_the_end_of_a_chunk_is_found_and_so_is_one_in_a_file_of_many_chunks(self):
        root = self.root / "board"
        self.write(root / "split.bin", "x" * 13 + KEY + "y" * 9)
        self.write(root / "late.bin", "z" * 1000 + KEY)
        self.write(root / "none.bin", "z" * 1000)
        with mock.patch.object(speech_move, "CHUNK", 16):
            files, holding = speech_move.scan(root, [KEY])
        self.assertEqual((files, holding), (3, ["late.bin", "split.bin"]))

    def test_the_scan_stops_when_the_board_does_and_skips_what_it_cannot_read(self):
        root = self.root / "board"
        self.write(root / "one.txt", KEY)
        locked = self.write(root / "two.txt", KEY, 0o000)
        self.addCleanup(os.chmod, locked, 0o600)
        files, holding = speech_move.scan(root, [KEY])
        self.assertIn("one.txt", holding)
        stops = iter([False, True])
        self.assertEqual(speech_move.scan(root, [KEY], lambda: next(stops, True))[0], 1)


if __name__ == "__main__":
    unittest.main()
