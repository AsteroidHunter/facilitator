"""The files a message names, put on the agent's own computer (agent_operator/attachments.py). No board, no
network, no model: scratch folders under the temp folder, a stand-in source where a source is needed, and the
Mac's own clone (/bin/cp -c) over scratch folders.

  lines       the Mac page's shape (words, then one address a line) and the phone's (all the pictures on one line,
              then the other files a line each, then words) each give one line per file, in order; an address with a
              word, an empty /uploads/ and an address in a sentence are left; %-escapes are decoded, ?x and #y cut
  fences      backtick and tilde fences, up to three spaces of indent, a longer fence, an unclosed one: what is
              inside a fence and its own lines stay as typed
  unchanged   a text with no attachment line comes back as the same object
  words       the line words with the path in backticks, the kind of each extension (every one the board takes has
              a word), the sizes in Finder's units
  names       a name the board could not have given a file is refused and fetches nothing; two that it could are
              placed
  folder      lane_folder: both levels 0700, a wrong mode set back, a bad lane name, a file or a link in a level's
              place
  mac         MacSource over two scratch folders: a clone with equal bytes and mode 0600, writing to it leaves the
              board's file alone, the second folder is read second, a link, a folder and a missing name are not
              found, no part file is left, a file the board has kept for months is not old the moment it is placed
  shelf       a placed file is reused and its time renewed, a link or a folder at a name is refused, every kind of
              failure is a reason and a note without the file's name, never an exception, one thread places a name
  prune       with a moved clock: a file untouched 30 days and a part file older than a day go, a reused file, a
              fresh part file, a link and a folder stay, and the clean-up runs once a day

    python3 -B -m unittest tests/test_operator_attachments.py -v
"""
import ast
import errno
import os
import shutil
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import attachments  # noqa: E402

DAY = 24 * 3600


def board_upload_types():
    """The extensions the board takes (UPLOAD_TYPES in server.py), read from its source: the two statements
    that make it, run alone, so nothing else of the board is loaded."""
    tree = ast.parse((HERE.parent / "server.py").read_text(encoding="utf-8"))
    found = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name) \
                and node.targets[0].id in ("IMG_TYPES", "UPLOAD_TYPES"):
            found[node.targets[0].id] = node
    assert set(found) == {"IMG_TYPES", "UPLOAD_TYPES"}
    scope = {}
    for key in ("IMG_TYPES", "UPLOAD_TYPES"):
        exec(compile(ast.Module(body=[found[key]], type_ignores=[]), "server.py", "exec"), scope)
    return scope["UPLOAD_TYPES"]


class Scratch(unittest.TestCase):
    """A scratch folder per test, and the stand-ins the tests share."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="attachments-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), ignore_errors=True)
        self.folder = self.root / "lane"
        self.folder.mkdir(mode=0o700)

    def put(self, path, data=b"x", age=0):
        """A file at path (a Path) holding data, last touched age seconds ago."""
        path.write_bytes(data)
        if age:
            stamp = time.time() - age
            os.utime(str(path), (stamp, stamp))
        return path

    def left_over(self, folder=None):
        """The hidden files in a folder: part files that were not cleaned up."""
        return sorted(n for n in os.listdir(str(folder or self.folder)) if n.startswith("."))

    def shelf(self, source, notes=None, lane="demo"):
        return attachments.Shelf(self.folder, source, note=None if notes is None else notes.append, lane=lane)


class Source(object):
    """A stand-in source: writes the bytes it was given for a name, or answers with a reason, and counts."""

    def __init__(self, files=None, why=None, raises=None):
        self.files = files or {}
        self.why = why
        self.raises = raises
        self.calls = []

    def fetch(self, card, name, part, until):
        self.calls.append((card, name, part, until))
        if self.raises is not None:
            raise self.raises
        if self.why is not None:
            return self.why
        with open(part, "wb") as f:
            f.write(self.files.get(name, b"bytes of " + name.encode("utf-8")))
        return None


class Lines(Scratch):
    def place_all(self, sizes=None):
        """A place function that makes each name a file in the scratch folder, of the size sizes gives it, and
        lists the names it was asked for."""
        asked = []

        def place(name):
            asked.append(name)
            path = self.folder / name
            path.write_bytes(b"x" * (sizes or {}).get(name, 5))
            return str(path), None
        place.asked = asked
        return place

    def line(self, name, kind, size):
        return "Attached file: `%s` (%s, %s)" % (self.folder / name, kind, size)

    def test_the_mac_pages_shape_gives_one_line_a_file_in_order(self):
        place = self.place_all()
        text = "Look at these two.\n/uploads/1700000000000-a.png\n/uploads/1700000000001-b.mp4\nThanks"
        want = "\n".join(["Look at these two.", self.line("1700000000000-a.png", "picture", "under 1 KB"),
                           self.line("1700000000001-b.mp4", "video", "under 1 KB"), "Thanks"])
        self.assertEqual(attachments.render(text, place), want)
        self.assertEqual(place.asked, ["1700000000000-a.png", "1700000000001-b.mp4"])

    def test_the_phones_shape_gives_one_line_a_file_in_order(self):
        place = self.place_all({"3-c.pdf": 2500})
        text = "/uploads/1-a.png /uploads/2-b.jpg\n/uploads/3-c.pdf\nWhat is wrong here?"
        want = "\n".join([self.line("1-a.png", "picture", "under 1 KB"), self.line("2-b.jpg", "picture", "under 1 KB"),
                           self.line("3-c.pdf", "PDF", "3 KB"), "What is wrong here?"])
        self.assertEqual(attachments.render(text, place), want)
        self.assertEqual(place.asked, ["1-a.png", "2-b.jpg", "3-c.pdf"])

    def test_a_file_line_keeps_its_place_between_the_persons_words(self):
        place = self.place_all()
        text = "first\n\n/uploads/1-a.png\n\nsecond\n/uploads/2-b.png\n"
        got = attachments.render(text, place)
        self.assertEqual(got, "first\n\n%s\n\nsecond\n%s\n" % (self.line("1-a.png", "picture", "under 1 KB"),
                                                                self.line("2-b.png", "picture", "under 1 KB")))

    def test_an_address_with_a_word_an_empty_address_and_one_in_a_sentence_are_left(self):
        place = self.place_all()
        for text in ("/uploads/1-a.png please", "/uploads/", "/uploads/ /uploads/1-a.png", "see /uploads/1-a.png for it",
                     "x/uploads/1-a.png", "(/uploads/1-a.png)", "https://board/uploads/1-a.png", "/upload/1-a.png",
                     "/Uploads/1-a.png"):
            with self.subTest(text=text):
                self.assertIs(attachments.render(text, place), text)
        self.assertEqual(place.asked, [])

    def test_escapes_are_decoded_and_a_query_or_a_fragment_is_cut(self):
        place = self.place_all()
        text = "/uploads/my%20photo.png?x=1 /uploads/a.png#top /uploads/b%2Fc.png /uploads/d%25.png"
        got = attachments.render(text, place)
        self.assertEqual(place.asked, ["my photo.png", "a.png", "b/c.png", "d%.png"])
        self.assertEqual(len(got.split("\n")), 4)
        self.assertEqual(attachments.files_in("/uploads/my%20photo.png?x=1 /uploads/a.png#top"), ["my photo.png", "a.png"])
        self.assertEqual(attachments.files_in("  /uploads/a.png\t/uploads/b.png  "), ["a.png", "b.png"])
        self.assertIsNone(attachments.files_in(""))
        self.assertIsNone(attachments.files_in("   "))
        self.assertIsNone(attachments.files_in("/uploads/a.png words"))
        self.assertIsNone(attachments.files_in("/uploads/"))

    def test_an_address_that_is_only_a_query_gives_a_name_the_board_never_gave(self):
        names = attachments.files_in("/uploads/?x=1")
        self.assertEqual(names, [""])
        self.assertFalse(attachments.proper(names[0]))

    def test_a_file_that_is_missing_is_named_with_its_reason(self):
        got = attachments.render("hello\n/uploads/my%20photo.png", lambda name: (None, attachments.WHY_NOT_IN_UPLOADS))
        self.assertEqual(got, "hello\nAttached file `my photo.png` could not be put on this computer: "
                              "the board's uploads folder has no file by that name.")

    def test_a_place_that_raises_or_a_file_that_vanished_gives_a_line_never_an_exception(self):
        def boom(name):
            raise RuntimeError("secret-name.png")
        got = attachments.render("/uploads/a.png", boom)
        self.assertEqual(got, "Attached file `a.png` could not be put on this computer: it could not be saved here (RuntimeError).")
        got = attachments.render("/uploads/a.png", lambda name: (str(self.folder / "gone.png"), None))
        self.assertEqual(got, "Attached file `a.png` could not be put on this computer: it could not be saved here "
                              "(No such file or directory).")
        got = attachments.render("/uploads/a.png", lambda name: (None, None))
        self.assertTrue(got.startswith("Attached file `a.png` could not be put on this computer: "), got)

    def test_every_reason_reads_as_a_line(self):
        reasons = [attachments.WHY_NAME, attachments.WHY_NOT_IN_UPLOADS, attachments.WHY_NOT_ON_CARD,
                   attachments.WHY_REFUSED, attachments.WHY_STATUS % 500, attachments.WHY_UNSEALED,
                   attachments.WHY_TOO_BIG, attachments.WHY_UNREACHABLE, attachments.WHY_TOO_SLOW,
                   attachments.WHY_SAVE % "No space left on device", attachments.WHY_FOLDER % "Permission denied"]
        for why in reasons:
            with self.subTest(why=why):
                line = attachments.render("/uploads/a.png", lambda name: (None, why))
                self.assertEqual(line, "Attached file `a.png` could not be put on this computer: %s." % why)
                self.assertNotIn("a.png", why)
        self.assertEqual(attachments.WHY_NAME, "the name is not one the board gives a file")
        self.assertEqual(attachments.WHY_NOT_IN_UPLOADS, "the board's uploads folder has no file by that name")
        self.assertEqual(attachments.WHY_NOT_ON_CARD, "the board has no file by that name in this card's messages")
        self.assertEqual(attachments.WHY_REFUSED, "the board turned the download down")
        self.assertEqual(attachments.WHY_STATUS % 502, "the board answered 502 to its download")
        self.assertEqual(attachments.WHY_UNSEALED,
                         "its download could not be checked as your board's, so it was thrown away")
        self.assertEqual(attachments.WHY_TOO_BIG, "it is larger than 100 MiB")
        self.assertEqual(attachments.WHY_UNREACHABLE, "the board could not be reached to download it")
        self.assertEqual(attachments.WHY_TOO_SLOW,
                         "its download did not finish within the 10 minutes a message's files may take")
        self.assertEqual(attachments.WHY_SAVE % "x", "it could not be saved here (x)")
        self.assertEqual(attachments.WHY_FOLDER % "x", "the project's attachments folder could not be made (x)")

    def test_missing_all_names_every_file_with_one_reason(self):
        text = "words\n/uploads/1-a.png /uploads/2-b.mp4\nmore"
        got = attachments.missing_all(text, "the folder is not there")
        self.assertEqual(got, "words\n"
                              "Attached file `1-a.png` could not be put on this computer: the folder is not there.\n"
                              "Attached file `2-b.mp4` could not be put on this computer: the folder is not there.\nmore")
        plain = "nothing to see"
        self.assertIs(attachments.missing_all(plain, "x"), plain)


class Fences(Scratch):
    def run_text(self, text):
        asked = []

        def place(name):
            asked.append(name)
            return None, "gone"
        return attachments.render(text, place), asked

    def test_lines_inside_a_backtick_fence_stay_as_typed(self):
        text = "```\n/uploads/1-a.png\n```\n/uploads/2-b.png"
        got, asked = self.run_text(text)
        self.assertEqual(got, "```\n/uploads/1-a.png\n```\nAttached file `2-b.png` could not be put on this computer: gone.")
        self.assertEqual(asked, ["2-b.png"])

    def test_a_tilde_fence_and_up_to_three_spaces_of_indent(self):
        text = "~~~\n/uploads/1-a.png\n~~~\n   ```\n/uploads/2-b.png\n   ```\n/uploads/3-c.png"
        got, asked = self.run_text(text)
        self.assertEqual(asked, ["3-c.png"])
        self.assertTrue(got.startswith("~~~\n/uploads/1-a.png\n~~~\n   ```\n/uploads/2-b.png\n   ```\n"))

    def test_four_spaces_do_not_open_a_fence(self):
        got, asked = self.run_text("    ```\n/uploads/1-a.png")
        self.assertEqual(asked, ["1-a.png"])
        self.assertTrue(got.startswith("    ```\n"))

    def test_a_tilde_line_does_not_close_a_backtick_fence_nor_the_other_way(self):
        got, asked = self.run_text("```\n~~~\n/uploads/1-a.png\n~~~\n```\n/uploads/2-b.png")
        self.assertEqual(asked, ["2-b.png"])
        self.assertTrue(got.startswith("```\n~~~\n/uploads/1-a.png\n~~~\n```\n"))
        got, asked = self.run_text("~~~\n```\n/uploads/1-a.png\n```\n~~~\n/uploads/2-b.png")
        self.assertEqual(asked, ["2-b.png"])

    def test_a_longer_fence_is_not_closed_by_a_shorter_line(self):
        got, asked = self.run_text("````\n```\n/uploads/1-a.png\n```\n````\n/uploads/2-b.png")
        self.assertEqual(asked, ["2-b.png"])
        self.assertTrue(got.startswith("````\n```\n/uploads/1-a.png\n```\n````\n"))
        got, asked = self.run_text("```\n/uploads/1-a.png\n`````\n/uploads/2-b.png")
        self.assertEqual(asked, ["2-b.png"])

    def test_a_closing_line_with_words_after_it_does_not_close(self):
        got, asked = self.run_text("```\n``` words\n/uploads/1-a.png\n```\n/uploads/2-b.png")
        self.assertEqual(asked, ["2-b.png"])

    def test_an_opening_line_may_name_a_language(self):
        got, asked = self.run_text("```python\n/uploads/1-a.png\n```\n/uploads/2-b.png")
        self.assertEqual(asked, ["2-b.png"])

    def test_an_unclosed_fence_keeps_the_rest_as_typed(self):
        text = "/uploads/1-a.png\n```\n/uploads/2-b.png\n/uploads/3-c.png"
        got, asked = self.run_text(text)
        self.assertEqual(asked, ["1-a.png"])
        self.assertTrue(got.endswith("```\n/uploads/2-b.png\n/uploads/3-c.png"))

    def test_a_text_whose_only_addresses_are_in_a_fence_comes_back_as_the_same_object(self):
        text = "```\n/uploads/1-a.png\n```"
        got, asked = self.run_text(text)
        self.assertIs(got, text)
        self.assertEqual(asked, [])

    def test_lines_that_end_with_a_return_still_close_a_fence(self):
        got, asked = self.run_text("```\r\n/uploads/1-a.png\r\n```\r\n/uploads/2-b.png")
        self.assertEqual(asked, ["2-b.png"])


class Unchanged(Scratch):
    def test_a_text_with_no_attachment_line_is_the_same_object(self):
        for text in ("", "plain words", "two\nlines", "a /uploads/1-a.png inside a sentence", "/uploads/1-a.png and more"):
            with self.subTest(text=text):
                self.assertIs(attachments.render(text, lambda name: self.fail("placed " + name)), text)

    def test_something_that_is_not_a_text_comes_back_as_it_is(self):
        for odd in (None, 5, b"/uploads/a.png"):
            self.assertIs(attachments.render(odd, lambda name: (None, "x")), odd)


class Words(unittest.TestCase):
    def test_the_line_for_a_file_that_is_there_has_the_path_in_backticks(self):
        self.assertEqual(attachments.placed_line("/Users/me/Library/Application Support/Facilitator Uno/x.png", 12345678, "x.png"),
                         "Attached file: `/Users/me/Library/Application Support/Facilitator Uno/x.png` (picture, 12.3 MB)")

    def test_the_line_for_a_file_that_is_missing_has_the_name_in_backticks_and_a_full_stop(self):
        self.assertEqual(attachments.missing_line("my photo.png", "it is gone"),
                         "Attached file `my photo.png` could not be put on this computer: it is gone.")

    def test_kinds(self):
        want = {"a.png": "picture", "a.jpg": "picture", "a.jpeg": "picture", "a.gif": "picture", "a.webp": "picture",
                "a.svg": "SVG picture", "a.mp4": "video", "a.m4v": "video", "a.mov": "video", "a.webm": "video",
                "a.ogv": "video", "a.mp3": "sound recording", "a.m4a": "sound recording", "a.aac": "sound recording",
                "a.wav": "sound recording", "a.ogg": "sound recording", "a.oga": "sound recording",
                "a.opus": "sound recording", "a.weba": "sound recording", "a.pdf": "PDF", "a.doc": "Word document",
                "a.docx": "Word document", "a.log": "text file", "a.txt": "text file", "a.md": "text file",
                "a.csv": "text file", "a.json": "text file", "A.PNG": "picture", "1700-My Shot.JPG": "picture",
                "a.b.pdf": "PDF", "a.xyz": "file", "noextension": "file", "a.": "file", "tar.gz.bin": "file"}
        for name, word in want.items():
            with self.subTest(name=name):
                self.assertEqual(attachments.kind_of(name), word)

    def test_every_extension_the_board_takes_has_a_word_of_its_own(self):
        types = board_upload_types()
        self.assertIn(".png", types)
        self.assertIn(".docx", types)
        for extension in types:
            with self.subTest(extension=extension):
                self.assertNotEqual(attachments.kind_of("a" + extension), "file")
        self.assertEqual(set(attachments.KINDS), set(types))

    def test_sizes_are_in_the_units_finder_shows(self):
        want = [(0, "under 1 KB"), (1, "under 1 KB"), (999, "under 1 KB"), (1000, "1 KB"), (1499, "1 KB"),
                (1500, "2 KB"), (12345, "12 KB"), (999499, "999 KB"), (999500, "1.0 MB"), (999999, "1.0 MB"),
                (1000000, "1.0 MB"), (1049999, "1.0 MB"), (1050000, "1.1 MB"), (12345678, "12.3 MB"),
                (100 * 1024 * 1024, "104.9 MB")]
        for size, words in want:
            with self.subTest(size=size):
                self.assertEqual(attachments.size_words(size), words)


class Names(Scratch):
    def test_a_name_the_board_could_not_have_given_is_refused_and_fetches_nothing(self):
        source = Source()
        shelf = self.shelf(source)
        for name in ("", ".", "..", ".hidden", ".a.part", "a/b", "/a", "a/", "..\\b", "a\\b", "a\x00b", "a`b.png",
                     "x" * 256, "é" * 128, "ab\ud800.png", None, 5):
            with self.subTest(name=name):
                self.assertEqual(shelf.place("card1", name, time.monotonic() + 60), (None, attachments.WHY_NAME))
        self.assertEqual(source.calls, [])
        self.assertEqual(os.listdir(str(self.folder)), [])

    def test_names_the_board_could_give_are_placed(self):
        source = Source()
        shelf = self.shelf(source)
        for name in ("m1009-bin.png", "my photo.png", "1700000000000-a.png", "a" * 251 + ".png", "café menu.pdf",
                     "x.y.z.txt", "a..b.png"):
            with self.subTest(name=name):
                path, why = shelf.place("card1", name, time.monotonic() + 60)
                self.assertIsNone(why)
                self.assertEqual(path, str(self.folder / name))
                self.assertEqual(Path(path).read_bytes(), b"bytes of " + name.encode("utf-8"))

    def test_proper_names(self):
        self.assertTrue(attachments.proper("1700000000000-a.png"))
        self.assertTrue(attachments.proper("a" * 255))
        self.assertFalse(attachments.proper("a" * 256))


class Folder(Scratch):
    def modes(self, *paths):
        return [stat.S_IMODE(os.stat(str(p)).st_mode) for p in paths]

    def test_both_levels_are_made_for_this_account_alone(self):
        path, why = attachments.lane_folder(self.root, "demo")
        self.assertIsNone(why)
        self.assertEqual(path, str(self.root / "attachments" / "demo"))
        self.assertEqual(self.modes(self.root / "attachments", self.root / "attachments" / "demo"), [0o700, 0o700])
        again = attachments.lane_folder(str(self.root), "demo")
        self.assertEqual(again, (path, None))

    def test_two_lanes_have_two_folders(self):
        one, _ = attachments.lane_folder(self.root, "one")
        two, _ = attachments.lane_folder(self.root, "two")
        self.assertNotEqual(one, two)
        self.assertEqual(sorted(os.listdir(str(self.root / "attachments"))), ["one", "two"])

    def test_a_wrong_mode_is_set_back_to_0700(self):
        top = self.root / "attachments"
        place = top / "demo"
        place.mkdir(parents=True)
        os.chmod(str(top), 0o755)
        os.chmod(str(place), 0o750)
        path, why = attachments.lane_folder(self.root, "demo")
        self.assertIsNone(why)
        self.assertEqual(self.modes(top, place), [0o700, 0o700])

    def test_a_lane_name_that_cannot_name_a_folder_is_refused(self):
        for lane in ("", "Upper", "-x", "a/b", "..", ".", "x" * 101, "a b", None, 5, "a\n"):
            with self.subTest(lane=lane):
                self.assertEqual(attachments.lane_folder(self.root, lane),
                                 (None, "the lane's name cannot name its attachments folder"))
        self.assertFalse((self.root / "attachments").exists())
        self.assertEqual(attachments.lane_folder(self.root, "x" * 100)[1], None)

    def test_a_file_in_the_place_of_a_level_is_refused(self):
        (self.root / "attachments").write_text("a file")
        path, why = attachments.lane_folder(self.root, "demo")
        self.assertIsNone(path)
        self.assertEqual(why, "something other than a folder is in the place of %s" % (self.root / "attachments"))
        (self.root / "attachments").unlink()
        (self.root / "attachments").mkdir()
        (self.root / "attachments" / "demo").write_text("a file")
        path, why = attachments.lane_folder(self.root, "demo")
        self.assertIsNone(path)
        self.assertIn("something other than a folder is in the place of", why)

    def test_a_link_in_the_place_of_a_level_is_refused_and_the_target_untouched(self):
        elsewhere = self.root / "elsewhere"
        elsewhere.mkdir(mode=0o755)
        os.symlink(str(elsewhere), str(self.root / "attachments"))
        path, why = attachments.lane_folder(self.root, "demo")
        self.assertIsNone(path)
        self.assertIn("something other than a folder is in the place of", why)
        self.assertEqual(os.listdir(str(elsewhere)), [])
        self.assertEqual(self.modes(elsewhere), [0o755])
        (self.root / "attachments").unlink()
        (self.root / "attachments").mkdir(mode=0o700)
        os.symlink(str(elsewhere), str(self.root / "attachments" / "demo"))
        path, why = attachments.lane_folder(self.root, "demo")
        self.assertIsNone(path)
        self.assertIn("something other than a folder is in the place of", why)
        self.assertEqual(os.listdir(str(elsewhere)), [])

    def test_a_folder_that_cannot_be_made_gives_the_reason_in_words(self):
        path, why = attachments.lane_folder(self.root / "no" / "such" / "place", "demo")
        self.assertIsNone(path)
        self.assertEqual(why, "the project's attachments folder could not be made (No such file or directory)")


class Mac(Scratch):
    def setUp(self):
        super().setUp()
        self.uploads = self.root / "uploads"
        self.old = self.root / "uploads-old"
        self.uploads.mkdir()
        self.old.mkdir()
        self.source = attachments.MacSource([self.uploads, self.old])

    def place(self, name, notes=None):
        return self.shelf(self.source, notes).place("card1", name, time.monotonic() + 60)

    def test_a_file_in_the_uploads_folder_is_cloned_with_equal_bytes_and_mode_0600(self):
        original = self.put(self.uploads / "1700-a.png", os.urandom(5000))
        os.chmod(str(original), 0o644)
        path, why = self.place("1700-a.png")
        self.assertIsNone(why)
        self.assertEqual(path, str(self.folder / "1700-a.png"))
        self.assertEqual(Path(path).read_bytes(), original.read_bytes())
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(original.stat().st_mode), 0o644)
        self.assertNotEqual(os.stat(path).st_ino, original.stat().st_ino)
        self.assertEqual(self.left_over(), [])

    def test_changing_the_copy_leaves_the_boards_file_alone(self):
        data = os.urandom(5000)
        original = self.put(self.uploads / "1700-a.png", data)
        path, _ = self.place("1700-a.png")
        with open(path, "r+b") as copy:
            copy.write(b"CHANGED")
        self.assertEqual(original.read_bytes(), data)
        self.assertEqual(Path(path).read_bytes()[:7], b"CHANGED")

    def test_a_file_only_in_the_older_folder_is_found_there(self):
        self.put(self.old / "1600-b.pdf", b"old one")
        path, why = self.place("1600-b.pdf")
        self.assertIsNone(why)
        self.assertEqual(Path(path).read_bytes(), b"old one")

    def test_the_newer_folder_wins_when_both_hold_the_name(self):
        self.put(self.uploads / "1700-a.png", b"new")
        self.put(self.old / "1700-a.png", b"old")
        path, _ = self.place("1700-a.png")
        self.assertEqual(Path(path).read_bytes(), b"new")

    def test_a_link_a_folder_and_a_missing_name_are_not_found(self):
        elsewhere = self.put(self.root / "elsewhere.png", b"not an upload")
        os.symlink(str(elsewhere), str(self.uploads / "link.png"))
        (self.uploads / "folder.png").mkdir()
        for name in ("link.png", "folder.png", "missing.png"):
            with self.subTest(name=name):
                self.assertEqual(self.place(name), (None, attachments.WHY_NOT_IN_UPLOADS))
        self.assertEqual(self.left_over(), [])
        self.assertEqual(sorted(os.listdir(str(self.folder))), [])
        self.assertEqual(elsewhere.read_bytes(), b"not an upload")

    def test_a_name_that_could_reach_out_of_the_folder_is_refused_before_any_copy(self):
        self.put(self.root / "secret.png", b"outside")
        for name in ("../secret.png", "..", "a/../../secret.png", "/etc/hosts"):
            with self.subTest(name=name):
                self.assertEqual(self.place(name), (None, attachments.WHY_NAME))
                self.assertEqual(self.source.fetch("card1", name, str(self.folder / ".x.part"), 0), attachments.WHY_NAME)
        self.assertEqual(os.listdir(str(self.folder)), [])

    def test_a_copy_that_fails_says_so_and_leaves_no_part_file(self):
        original = self.put(self.uploads / "1700-a.png", b"data")
        os.chmod(str(original), 0)
        self.addCleanup(os.chmod, str(original), 0o600)
        notes = []
        path, why = self.place("1700-a.png", notes)
        self.assertIsNone(path)
        self.assertEqual(why, "it could not be saved here (the copy failed)")
        self.assertEqual(os.listdir(str(self.folder)), [])
        self.assertEqual(len(notes), 1)

    def test_a_file_the_board_has_kept_for_months_is_not_old_the_moment_it_is_placed(self):
        self.put(self.uploads / "1700-a.png", b"data", age=100 * DAY)
        path, _ = self.place("1700-a.png")
        self.assertLess(time.time() - os.stat(path).st_mtime, 60)
        shelf = self.shelf(self.source)
        self.assertEqual(shelf.prune(), 0)
        self.assertTrue(os.path.exists(path))

    def test_the_rendered_message_names_the_clone(self):
        self.put(self.uploads / "1700-a.png", b"x" * 2500)
        self.put(self.uploads / "1701-b.mov", b"y" * 1500000)
        shelf = self.shelf(self.source)
        got = shelf.render("card1", "Look\n/uploads/1700-a.png\n/uploads/1701-b.mov\n/uploads/1702-gone.png\nplease",
                           time.monotonic() + 60)
        self.assertEqual(got, "\n".join([
            "Look",
            "Attached file: `%s` (picture, 3 KB)" % (self.folder / "1700-a.png"),
            "Attached file: `%s` (video, 1.5 MB)" % (self.folder / "1701-b.mov"),
            "Attached file `1702-gone.png` could not be put on this computer: the board's uploads folder has no "
            "file by that name.",
            "please"]))


class ShelfTests(Scratch):
    def test_a_placed_file_is_reused_and_its_time_renewed(self):
        source = Source()
        shelf = self.shelf(source)
        path, _ = shelf.place("card1", "a.png", 0)
        old = time.time() - 20 * DAY
        os.utime(path, (old, old))
        again, why = shelf.place("card2", "a.png", 0)
        self.assertEqual((again, why), (path, None))
        self.assertEqual(len(source.calls), 1)
        self.assertLess(time.time() - os.stat(path).st_mtime, 60)

    def test_a_link_at_the_name_is_refused_and_its_target_untouched(self):
        target = self.put(self.root / "target.png", b"the person's own file")
        os.symlink(str(target), str(self.folder / "a.png"))
        source = Source()
        notes = []
        path, why = self.shelf(source, notes).place("card1", "a.png", 0)
        self.assertIsNone(path)
        self.assertEqual(why, "it could not be saved here (something other than a file is in its place)")
        self.assertEqual(target.read_bytes(), b"the person's own file")
        self.assertEqual(source.calls, [])
        (self.folder / "b.png").mkdir()
        path, why = self.shelf(source).place("card1", "b.png", 0)
        self.assertEqual(why, "it could not be saved here (something other than a file is in its place)")

    def test_a_placed_file_has_mode_0600_and_no_part_file_is_left(self):
        source = Source()
        path, _ = self.shelf(source).place("card1", "a.png", 0)
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
        self.assertEqual(os.listdir(str(self.folder)), ["a.png"])

    def test_the_source_gets_the_card_the_name_a_part_file_in_the_folder_and_the_time_limit(self):
        source = Source()
        self.shelf(source).place("card9", "a.png", 12345.5)
        card, name, part, until = source.calls[0]
        self.assertEqual((card, name, until), ("card9", "a.png", 12345.5))
        self.assertEqual(os.path.dirname(part), str(self.folder))
        self.assertRegex(os.path.basename(part), r"^\.[0-9a-f]{16}\.part$")

    def test_every_kind_of_failure_is_a_reason_and_a_note_without_the_name(self):
        name = "unique-name-77.png"
        cases = [
            (Source(why=attachments.WHY_NOT_ON_CARD), attachments.WHY_NOT_ON_CARD),
            (Source(why=attachments.WHY_TOO_BIG), attachments.WHY_TOO_BIG),
            (Source(why=attachments.WHY_UNREACHABLE), attachments.WHY_UNREACHABLE),
            (Source(raises=OSError(errno.ENOSPC, os.strerror(errno.ENOSPC), name)),
             attachments.WHY_SAVE % "No space left on device"),
            (Source(raises=PermissionError(errno.EACCES, os.strerror(errno.EACCES), name)),
             attachments.WHY_SAVE % "Permission denied"),
            (Source(raises=OSError(name)), attachments.WHY_SAVE % "OSError"),
            (Source(raises=RuntimeError(name)), attachments.WHY_SAVE % "RuntimeError"),
            (Source(raises=KeyError(name)), attachments.WHY_SAVE % "KeyError"),
        ]
        for source, why in cases:
            with self.subTest(why=why):
                notes = []
                shelf = self.shelf(source, notes, lane="the-lane")
                got = shelf.render("card42", "/uploads/%s" % name, 0)
                self.assertEqual(got, "Attached file `%s` could not be put on this computer: %s." % (name, why))
                self.assertEqual(notes, ["an attachment for card card42 could not be put in lane the-lane's "
                                         "attachments folder: %s" % why])
                self.assertNotIn(name, notes[0])
                self.assertEqual(os.listdir(str(self.folder)), [])

    def test_a_refused_name_is_noted_once_too(self):
        notes = []
        self.shelf(Source(), notes).place("card1", "a/b.png", 0)
        self.assertEqual(len(notes), 1)
        self.assertIn(attachments.WHY_NAME, notes[0])
        self.assertNotIn("a/b.png", notes[0])

    def test_a_success_notes_nothing(self):
        notes = []
        self.shelf(Source(), notes).place("card1", "a.png", 0)
        self.assertEqual(notes, [])

    def test_a_note_function_that_raises_does_not_stop_the_message(self):
        def note(words):
            raise RuntimeError("the log is gone")
        shelf = attachments.Shelf(self.folder, Source(why="gone"), note=note, lane="demo")
        self.assertEqual(shelf.place("card1", "a.png", 0), (None, "gone"))

    def test_a_source_that_leaves_nothing_behind_is_a_reason_not_an_exception(self):
        class Silent(object):
            def fetch(self, card, name, part, until):
                return None      # says it worked, wrote nothing
        path, why = self.shelf(Silent()).place("card1", "a.png", 0)
        self.assertIsNone(path)
        self.assertIn("it could not be saved here (", why)
        self.assertEqual(os.listdir(str(self.folder)), [])

    def test_a_folder_that_has_gone_is_a_reason_not_an_exception(self):
        shutil.rmtree(str(self.folder))
        path, why = self.shelf(Source()).place("card1", "a.png", 0)
        self.assertIsNone(path)
        self.assertIn("it could not be saved here (", why)

    def test_a_name_is_placed_by_one_thread_at_a_time(self):
        source = Source()
        original = source.fetch
        gate = threading.Event()

        def slow(card, name, part, until):
            gate.wait(5)
            return original(card, name, part, until)
        source.fetch = slow
        shelf = self.shelf(source)
        got = []
        threads = [threading.Thread(target=lambda: got.append(shelf.place("card1", "a.png", 0))) for _ in range(4)]
        for t in threads:
            t.start()
        time.sleep(0.2)
        gate.set()
        for t in threads:
            t.join(10)
        self.assertEqual(len(source.calls), 1)
        self.assertEqual(got, [(str(self.folder / "a.png"), None)] * 4)

    def test_the_render_of_a_shelf_places_each_name_for_the_card(self):
        source = Source()
        got = self.shelf(source).render("card7", "see\n/uploads/1-a.png /uploads/2-b.mp4", 99.0)
        self.assertEqual([c[:2] for c in source.calls], [("card7", "1-a.png"), ("card7", "2-b.mp4")])
        self.assertEqual(got.split("\n")[0], "see")
        self.assertEqual(len(got.split("\n")), 3)


class Prune(Scratch):
    def setUp(self):
        super().setUp()
        self.now = 1800000000.0
        patch = mock.patch.object(attachments, "_now", lambda: self.now)
        patch.start()
        self.addCleanup(patch.stop)

    def aged(self, name, days, data=b"x"):
        path = self.folder / name
        path.write_bytes(data)
        stamp = self.now - days * DAY
        os.utime(str(path), (stamp, stamp))
        return path

    def test_what_nobody_named_for_30_days_and_old_part_files_go(self):
        old = self.aged("old.png", 31)
        stale_part = self.aged(".0123456789abcdef.part", 2)
        fresh = self.aged("fresh.png", 29)
        fresh_part = self.aged(".fedcba9876543210.part", 0.05)
        target = self.root / "target.png"
        target.write_bytes(b"outside")
        os.symlink(str(target), str(self.folder / "link.png"))
        stamp = self.now - 100 * DAY
        os.utime(str(self.folder / "link.png"), (stamp, stamp), follow_symlinks=False)
        (self.folder / "folder.png").mkdir()
        os.utime(str(self.folder / "folder.png"), (stamp, stamp))
        removed = self.shelf(Source()).prune()
        self.assertEqual(sorted(os.listdir(str(self.folder))),
                         sorted(["fresh.png", ".fedcba9876543210.part", "link.png", "folder.png"]))
        self.assertFalse(old.exists())
        self.assertFalse(stale_part.exists())
        self.assertTrue(fresh.exists())
        self.assertTrue(fresh_part.exists())
        self.assertTrue(os.path.islink(str(self.folder / "link.png")))
        self.assertTrue((self.folder / "folder.png").is_dir())
        self.assertEqual(removed, 2)
        self.assertEqual(target.read_bytes(), b"outside")

    def test_a_file_named_again_within_30_days_stays(self):
        source = Source()
        shelf = self.shelf(source)
        start = self.now
        shelf.place("card1", "kept.png", 0)
        shelf.place("card1", "dropped.png", 0)
        self.now = start + 20 * DAY
        shelf.place("card2", "kept.png", 0)          # named again: its time is renewed
        self.now = start + 40 * DAY
        self.assertEqual(shelf.prune(), 1)
        self.assertEqual(os.listdir(str(self.folder)), ["kept.png"])
        self.assertEqual(len(source.calls), 2)

    def test_the_clean_up_runs_at_the_first_file_then_once_a_day(self):
        source = Source()
        shelf = self.shelf(source)
        self.aged("ancient1.png", 40)
        shelf.place("card1", "a.png", 0)              # the first place of a run cleans up
        self.assertFalse((self.folder / "ancient1.png").exists())
        self.aged("ancient2.png", 40)
        self.now += 3600
        shelf.place("card1", "b.png", 0)              # within the day: nothing is cleaned
        self.assertTrue((self.folder / "ancient2.png").exists())
        self.now += 24 * 3600
        shelf.place("card1", "c.png", 0)
        self.assertFalse((self.folder / "ancient2.png").exists())

    def test_a_file_that_is_being_placed_is_never_removed(self):
        shelf = self.shelf(Source())
        old = self.aged("busy.png", 40)
        lock = shelf._lock_of("busy.png")
        done = []
        with lock:
            thread = threading.Thread(target=lambda: done.append(shelf.prune()))
            thread.start()
            thread.join(0.3)
            self.assertTrue(thread.is_alive(), "prune did not wait for the name's lock")
            self.assertTrue(old.exists())
        thread.join(10)
        self.assertEqual(done, [1])
        self.assertFalse(old.exists())

    def test_a_folder_that_is_gone_prunes_nothing_and_raises_nothing(self):
        shutil.rmtree(str(self.folder))
        self.assertEqual(self.shelf(Source()).prune(), 0)

    def test_a_failing_prune_does_not_stop_a_file_being_placed(self):
        shelf = self.shelf(Source())
        with mock.patch.object(shelf, "prune", side_effect=RuntimeError("boom")):
            path, why = shelf.place("card1", "a.png", 0)
        self.assertEqual((path, why), (str(self.folder / "a.png"), None))


if __name__ == "__main__":
    unittest.main()
