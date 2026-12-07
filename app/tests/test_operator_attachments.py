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
  seal        the seal made from a body's digest is the seal made from the body, and the two checks agree on
              good, wrong and badly shaped seals
  download    cards.Board.download against a stand-in board that seals its answers: a sealed file is written whole
              (0600, equal bytes), an unsealed or wrongly sealed one is thrown away, a file too large (said or not),
              too slow, silent, cut short or cut on purpose is a failure of its own kind that leaves no file, a
              refusal gives its status and writes nothing, a 401 is met with the newer key, a link or a file at the
              place is never written through
  wiring      Orchestrator._prompt sends the text with each file's line in place of its address (the first message,
              more words, a resend, a network resend and a crash message all pass _prompt), hand.text keeps the
              board's words, a hand with no card and a text with no address go unchanged, a folder that cannot be
              made gives each file its reason, a shelf made again when its folder is gone, a message that runs out of
              time names the slow file and fetches no next one, and the Lanes' source is the door's on a server and
              the clone on the Mac
  door        DoorBoard.download joins for a key and again once; DoorSource turns each status and failure into the
              reason the agent reads, tries a dropped connection once more, and keeps to the message's time

    python3 -B -m unittest tests/test_operator_attachments.py -v
"""
import ast
import errno
import hashlib
import hmac
import json
import os
import shutil
import stat
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import attachments  # noqa: E402
import board as wire  # noqa: E402
import cards  # noqa: E402
import door  # noqa: E402
import lanes  # noqa: E402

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


# ---- the sealed download (Phase 2) -----------------------------------------------------------

SECRET = "5" * 64       # the key a stand-in board and the operator share
OTHER_SECRET = "6" * 64
KEY = "k" * 43          # a lane's key
NEW_KEY = "n" * 43


def old_seal(secret, nonce, method, target, status, body):
    """The seal as board.answer_seal made it before the digest form: written out here, apart from board.py."""
    parts = ["facilitator-board-answer", nonce, method, target, str(int(status)), hashlib.sha256(body or b"").hexdigest()]
    return hmac.new(secret.encode(), "\n".join(parts).encode("utf-8"), hashlib.sha256).hexdigest()


class Seals(unittest.TestCase):
    BODIES = (b"", None, b"a", b"the board's answer", os.urandom(70000))

    def test_the_seal_from_a_digest_is_the_seal_from_the_body(self):
        for body in self.BODIES:
            with self.subTest(size=len(body or b"")):
                digest = hashlib.sha256(body or b"").hexdigest()
                got = wire.answer_seal_digest(SECRET, "n1", "GET", "/uploads/x.png?box=m1", 200, digest)
                self.assertEqual(got, wire.answer_seal(SECRET, "n1", "GET", "/uploads/x.png?box=m1", 200, body))
                self.assertEqual(got, old_seal(SECRET, "n1", "GET", "/uploads/x.png?box=m1", 200, body))

    def test_the_two_checks_agree_on_good_wrong_and_badly_shaped_seals(self):
        body = b"the board's answer"
        digest = hashlib.sha256(body).hexdigest()
        good = old_seal(SECRET, "n1", "GET", "/p?box=m1", 200, body)
        seals = [good, " " + good + "\n", old_seal(OTHER_SECRET, "n1", "GET", "/p?box=m1", 200, body),
                 old_seal(SECRET, "n2", "GET", "/p?box=m1", 200, body), old_seal(SECRET, "n1", "POST", "/p?box=m1", 200, body),
                 old_seal(SECRET, "n1", "GET", "/p?box=m2", 200, body), old_seal(SECRET, "n1", "GET", "/p?box=m1", 404, body),
                 old_seal(SECRET, "n1", "GET", "/p?box=m1", 200, b"another body"),
                 good.upper(), good[:-1], good + "0", "", None, 7, b"x" * 64, "é" * 64]
        for seal in seals:
            with self.subTest(seal=seal):
                one = wire.sealed(SECRET, "n1", "GET", "/p?box=m1", 200, body, seal)
                two = wire.sealed_digest(SECRET, "n1", "GET", "/p?box=m1", 200, digest, seal)
                self.assertEqual(one, two)
                self.assertEqual(one, isinstance(seal, str) and seal.strip() == good)
        self.assertFalse(wire.sealed_digest("", "n1", "GET", "/p?box=m1", 200, digest, good))
        self.assertFalse(wire.sealed_digest(SECRET, "n1", "GET", "/p?box=m1", 200, digest, None))
        self.assertTrue(wire.sealed(SECRET, "n1", "GET", "/p?box=m1", 200, None if body is None else body, good))

    def test_an_empty_body_is_sealed_by_the_digest_of_nothing(self):
        seal = old_seal(SECRET, "n1", "GET", "/p", 404, b"")
        self.assertTrue(wire.sealed(SECRET, "n1", "GET", "/p", 404, b"", seal))
        self.assertTrue(wire.sealed(SECRET, "n1", "GET", "/p", 404, None, seal))
        self.assertTrue(wire.sealed_digest(SECRET, "n1", "GET", "/p", 404, hashlib.sha256(b"").hexdigest(), seal))


class Answer(object):
    """What a stand-in board sends for one request.

    seal    "good" (over the body), "none", "other-key", "other-body", "shape" (not a seal at all)
    length  "body" (the body's size), None (no length: the body ends when the connection does) or a number (said)
    piece / pause   the body goes out in slices of piece bytes, pause seconds apart
    cut_after       the connection ends after this many body bytes (the body said it was longer)
    hang_after      the board goes silent after this many body bytes, for hang seconds
    """

    def __init__(self, status=200, body=b"", seal="good", length="body", piece=None, pause=0, cut_after=None,
                 hang_after=None, hang=10):
        self.status, self.body, self.seal, self.length = status, body, seal, length
        self.piece, self.pause, self.cut_after, self.hang_after, self.hang = piece, pause, cut_after, hang_after, hang


class Stand(object):
    """A board on a free port that answers GET like the agent door does: a lane's key as a bearer, every answer
    carrying the seal (board.answer_seal) made with the key it shares with the operator. It records every request as
    (path, Authorization). answers maps a route (the path before ?) to an Answer; takes is the lane's key it accepts,
    and any other key gets a sealed 401. proves is the agent key it answers the proof of a Mac board's question with."""

    def __init__(self, answers, takes=KEY, secret=SECRET, seal_401=True, proves=None, on_401=None):
        self.answers, self.takes, self.secret, self.seal_401, self.proves = answers, takes, secret, seal_401, proves
        self.on_401 = on_401
        self.seen = []
        self.stopping = threading.Event()
        stand = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args):
                pass

            def do_GET(self):
                stand.answer(self)

        class Server(ThreadingHTTPServer):
            def handle_error(self, request, client_address):
                pass        # a client that went away mid-answer is what some tests are for

        self.server = Server(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        self.base = "http://127.0.0.1:%d" % self.port
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.stopping.set()
        self.server.shutdown()
        self.server.server_close()

    def downloads(self):
        return [seen for seen in self.seen if not seen[0].startswith("/state")]

    def answer(self, handler):
        given = handler.headers.get("Authorization")
        board_nonce = handler.headers.get(wire.BOARD_NONCE_HEADER)
        nonce = handler.headers.get(wire.NONCE_HEADER) or ""
        self.seen.append((handler.path, given))
        route = handler.path.split("?")[0]
        if board_nonce is not None and self.proves is not None:
            data = b"{}"
            handler.send_response(200)
            handler.send_header("Content-Length", str(len(data)))
            handler.send_header(wire.BOARD_PROOF_HEADER, wire.board_proof(self.proves, self.port, board_nonce))
            handler.end_headers()
            handler.wfile.write(data)
            return
        if given != "Bearer " + self.takes:
            if self.on_401 is not None:
                self.on_401()
            answer = Answer(401, b'{"error": "this key is not known: join again"}', seal="good" if self.seal_401 else "none")
        else:
            answer = self.answers.get(route) or Answer(404, b'{"error": "not found"}')
        body = answer.body
        handler.send_response(answer.status)
        seal = {"good": lambda: old_seal(self.secret, nonce, "GET", handler.path, answer.status, body),
                "other-key": lambda: old_seal(OTHER_SECRET, nonce, "GET", handler.path, answer.status, body),
                "other-body": lambda: old_seal(self.secret, nonce, "GET", handler.path, answer.status, body + b"."),
                "shape": lambda: "not a seal", "none": lambda: None}[answer.seal]()
        if seal is not None:
            handler.send_header(wire.SEAL_HEADER, seal)
        if answer.length == "body":
            handler.send_header("Content-Length", str(len(body)))
        elif answer.length is not None:
            handler.send_header("Content-Length", str(answer.length))
        else:
            handler.send_header("Connection", "close")
            handler.close_connection = True
        handler.end_headers()
        if answer.hang_after == 0:
            self.stopping.wait(answer.hang)     # the headers, then nothing
            handler.close_connection = True
            return
        step = answer.piece or max(len(body), 1)
        sent = 0
        while sent < len(body):
            stop = min(sent + step, len(body))
            for limit in (answer.cut_after, answer.hang_after):
                if limit is not None and sent < limit < stop:
                    stop = limit
            handler.wfile.write(body[sent:stop])
            handler.wfile.flush()
            sent = stop
            if answer.cut_after is not None and sent >= answer.cut_after:
                handler.close_connection = True
                return
            if answer.hang_after is not None and sent >= answer.hang_after:
                self.stopping.wait(answer.hang)
                handler.close_connection = True
                return
            if answer.pause:
                time.sleep(answer.pause)


class Plain(cards.Board):
    """The Mac's board without the proof of its key, which the stand-in does not give (Proving has it)."""
    _proves = False


class DownloadCase(Scratch):
    def setUp(self):
        super().setUp()
        self.key_file = self.root / "agent.key"
        self.key_file.write_text(KEY + "\n")
        self.seal_file = self.root / "operator.key"
        self.seal_file.write_text(SECRET + "\n")
        self.dest = self.folder / "part"
        self.body = os.urandom(200 * 1024)

    def board(self, stand, cls=Plain):
        return cls(stand.base, self.key_file, self.seal_file)

    def get(self, board, route="/uploads/1700-a.png", most=1 << 30, **more):
        return board.download(route, {"box": "m1"}, str(self.dest), most, **more)

    def nothing_left(self, board):
        self.assertEqual(board._calls, {}, "a download was left open")
        self.assertFalse(self.dest.exists() or self.dest.is_symlink() and False, "a file was left")


class Download(DownloadCase):
    def test_a_sealed_file_is_written_whole_for_this_account_alone(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            board = self.board(stand)
            self.assertEqual(self.get(board), 200)
            self.assertEqual(self.dest.read_bytes(), self.body)
            self.assertEqual(stat.S_IMODE(self.dest.stat().st_mode), 0o600)
            self.assertEqual(stand.downloads(), [("/uploads/1700-a.png?box=m1", "Bearer " + KEY)])
            self.assertEqual(board._calls, {})

    def test_a_body_with_no_length_ends_when_the_connection_does_and_is_checked_whole(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, length=None)}) as stand:
            self.assertEqual(self.get(self.board(stand)), 200)
            self.assertEqual(self.dest.read_bytes(), self.body)

    def test_an_empty_file_is_a_file(self):
        with Stand({"/uploads/1700-a.png": Answer(200, b"")}) as stand:
            self.assertEqual(self.get(self.board(stand)), 200)
            self.assertEqual(self.dest.read_bytes(), b"")

    def test_it_is_read_a_piece_at_a_time(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            with mock.patch.object(cards, "DOWNLOAD_PIECE", 1000):
                reads = []
                real = cards.http.client.HTTPResponse.read1

                def counted(response, n=-1):
                    got = real(response, n)
                    reads.append(len(got))
                    return got
                with mock.patch.object(cards.http.client.HTTPResponse, "read1", counted):
                    self.assertEqual(self.get(self.board(stand)), 200)
            self.assertLessEqual(max(reads), 1000)
            self.assertGreater(len(reads), 100)
            self.assertEqual(self.dest.read_bytes(), self.body)

    def test_the_seal_covers_the_path_as_sent_with_its_escapes(self):
        route = "/uploads/1700-my%20shot%20%281%29.png"
        with Stand({route: Answer(200, b"data")}) as stand:
            self.assertEqual(self.get(self.board(stand), route), 200)
            self.assertEqual(stand.downloads(), [(route + "?box=m1", "Bearer " + KEY)])

    def test_an_answer_with_no_seal_or_a_wrong_one_is_thrown_away(self):
        for seal in ("none", "other-key", "other-body", "shape"):
            with self.subTest(seal=seal), Stand({"/uploads/1700-a.png": Answer(200, self.body, seal=seal)}) as stand:
                board = self.board(stand)
                with self.assertRaises(cards.Unsealed) as raised:
                    self.get(board)
                self.assertEqual(raised.exception.status, 200)
                self.assertFalse(self.dest.exists())
                self.assertEqual(os.listdir(str(self.folder)), [])
                self.assertEqual(board._calls, {})

    def test_a_file_that_is_cut_but_sealed_for_the_whole_is_thrown_away_too(self):
        # no length said, so the cut looks like the end: the seal is what finds it
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, length=None, cut_after=1000)}) as stand:
            with self.assertRaises(cards.BoardError):
                self.get(self.board(stand))
        self.assertFalse(self.dest.exists())

    def test_a_length_over_the_most_is_refused_before_anything_is_written(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            board = self.board(stand)
            with mock.patch.object(cards.os, "open", side_effect=AssertionError("a file was made")):
                with self.assertRaises(cards.TooBig):
                    self.get(board, most=len(self.body) - 1)
            self.assertEqual(board._calls, {})
        self.assertFalse(self.dest.exists())

    def test_a_body_past_the_most_with_no_length_stops_and_leaves_no_file(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, length=None)}) as stand:
            with self.assertRaises(cards.TooBig):
                self.get(self.board(stand), most=len(self.body) - 1)
        self.assertFalse(self.dest.exists())
        self.assertEqual(os.listdir(str(self.folder)), [])

    def test_a_file_of_exactly_the_most_is_kept(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, length=None)}) as stand:
            self.assertEqual(self.get(self.board(stand), most=len(self.body)), 200)
        self.assertEqual(self.dest.read_bytes(), self.body)

    def test_a_board_that_goes_silent_is_a_dropped_connection_within_the_stall(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, hang_after=5000)}) as stand:
            board = self.board(stand)
            began = time.monotonic()
            with self.assertRaises(cards.BoardError) as raised:
                self.get(board, stall=0.5)
            self.assertLess(time.monotonic() - began, 5)
            self.assertNotIsInstance(raised.exception, (cards.Unsealed, cards.TooBig, cards.TooSlow))
            self.assertEqual(board._calls, {})
        self.assertFalse(self.dest.exists())

    def test_a_board_that_never_answers_is_a_dropped_connection_too(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, hang_after=0, hang=10)}) as stand:
            began = time.monotonic()
            with self.assertRaises(cards.BoardError):
                self.get(self.board(stand), stall=0.5)
            self.assertLess(time.monotonic() - began, 5)
        self.assertFalse(self.dest.exists())

    def test_a_connection_that_ends_before_the_length_it_said_is_a_dropped_connection(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, cut_after=70000)}) as stand:
            board = self.board(stand)
            with self.assertRaises(cards.BoardError) as raised:
                self.get(board)
            self.assertNotIsInstance(raised.exception, cards.Unsealed)
            self.assertEqual(board._calls, {})
        self.assertFalse(self.dest.exists())

    def test_a_slow_sender_past_the_total_is_too_slow_and_leaves_no_file(self):
        body = os.urandom(20000)
        with Stand({"/uploads/1700-a.png": Answer(200, body, piece=1000, pause=0.1)}) as stand:
            board = self.board(stand)
            began = time.monotonic()
            with self.assertRaises(cards.TooSlow):
                self.get(board, stall=5, total=0.5)
            self.assertLess(time.monotonic() - began, 1.9)
            self.assertEqual(board._calls, {})
        self.assertFalse(self.dest.exists())

    def test_no_time_at_all_is_too_slow_before_the_board_is_asked(self):
        with Stand({"/uploads/1700-a.png": Answer(200, b"x")}) as stand:
            with self.assertRaises(cards.TooSlow):
                self.get(self.board(stand), total=0)
            self.assertEqual(stand.seen, [])

    def test_a_refusal_gives_its_status_and_writes_nothing(self):
        for status in (404, 403, 500):
            with self.subTest(status=status), Stand({"/uploads/1700-a.png": Answer(status, b'{"error": "no"}')}) as stand:
                board = self.board(stand)
                self.assertEqual(self.get(board), status)
                self.assertFalse(self.dest.exists())
                self.assertEqual(os.listdir(str(self.folder)), [])
                self.assertEqual(board._calls, {})

    def test_a_refusal_with_no_seal_is_not_taken_as_the_boards(self):
        for seal in ("none", "other-key", "shape"):
            with self.subTest(seal=seal), Stand({"/uploads/1700-a.png": Answer(404, b"{}", seal=seal)}) as stand:
                with self.assertRaises(cards.Unsealed) as raised:
                    self.get(self.board(stand))
                self.assertEqual(raised.exception.status, 404)

    def test_an_answer_that_is_not_a_file_and_too_long_is_not_read_on(self):
        with Stand({"/uploads/1700-a.png": Answer(403, b"x" * (cards.DOWNLOAD_ANSWER + 1))}) as stand:
            with self.assertRaises(cards.BoardError) as raised:
                self.get(self.board(stand))
            self.assertNotIsInstance(raised.exception, cards.Unsealed)
        with Stand({"/uploads/1700-a.png": Answer(403, b"x" * cards.DOWNLOAD_ANSWER)}) as stand:
            self.assertEqual(self.get(self.board(stand)), 403)

    def test_a_board_that_turns_the_key_away_is_met_with_the_newer_key_in_the_file(self):
        def newer():
            self.key_file.write_text(NEW_KEY + "\n")
        for sealed_401 in (True, False):
            with self.subTest(sealed_401=sealed_401):
                self.key_file.write_text(KEY + "\n")
                with Stand({"/uploads/1700-a.png": Answer(200, self.body)}, takes=NEW_KEY, seal_401=sealed_401,
                           on_401=newer) as stand:
                    self.assertEqual(self.get(self.board(stand)), 200)
                    self.assertEqual([given for _, given in stand.downloads()], ["Bearer " + KEY, "Bearer " + NEW_KEY])
                    self.assertEqual(self.dest.read_bytes(), self.body)
                self.dest.unlink()

    def test_a_key_that_stays_wrong_gives_the_401_after_one_more_try(self):
        with Stand({"/uploads/1700-a.png": Answer(200, b"x")}, takes=NEW_KEY) as stand:
            self.assertEqual(self.get(self.board(stand)), 401)
            self.assertEqual(len(stand.downloads()), 1)       # the file holds no other key to try
        self.assertFalse(self.dest.exists())

    def test_a_board_with_no_seal_file_keeps_a_file_as_it_comes(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, seal="none")}) as stand:
            board = cards.Board(stand.base, self.key_file)
            board._proves = False
            self.assertEqual(self.get(board), 200)
        self.assertEqual(self.dest.read_bytes(), self.body)

    def test_a_file_already_at_the_place_is_never_written_through(self):
        self.dest.write_bytes(b"mine")
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            with self.assertRaises(FileExistsError):
                self.get(self.board(stand))
        self.assertEqual(self.dest.read_bytes(), b"mine")

    def test_a_link_at_the_place_is_never_written_through(self):
        target = self.put(self.root / "target.bin", b"not an upload")
        os.symlink(str(target), str(self.dest))
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            with self.assertRaises(OSError):
                self.get(self.board(stand))
        self.assertEqual(target.read_bytes(), b"not an upload")
        self.assertTrue(self.dest.is_symlink())

    def test_a_folder_that_cannot_be_written_is_an_oserror_not_a_board_error(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            board = self.board(stand)
            with self.assertRaises(OSError) as raised:
                board.download("/uploads/1700-a.png", {"box": "m1"}, str(self.root / "no" / "such" / "part"), 1 << 30)
            self.assertNotIsInstance(raised.exception, cards.BoardError)
            self.assertEqual(board._calls, {})

    def test_a_disk_that_fills_deletes_the_file_and_is_an_oserror(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            board = self.board(stand)
            real = os.fdopen

            def full(fd, mode):
                out = real(fd, mode)
                out.write = mock.Mock(side_effect=OSError(errno.ENOSPC, "No space left on device"))
                return out
            with mock.patch.object(cards.os, "fdopen", full):
                with self.assertRaises(OSError) as raised:
                    self.get(board)
            self.assertEqual(raised.exception.errno, errno.ENOSPC)
            self.assertEqual(board._calls, {})
        self.assertEqual(os.listdir(str(self.folder)), [])

    def test_a_download_is_cut_like_any_call(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, hang_after=5000)}) as stand:
            board = self.board(stand)
            threading.Timer(0.4, board.abort).start()
            began = time.monotonic()
            with self.assertRaises(cards.BoardError):
                self.get(board, stall=30)
            self.assertLess(time.monotonic() - began, 5)
            self.assertEqual(board._calls, {})
            with self.assertRaises(cards.BoardError):
                self.get(board)         # an aborted board is not called again
        self.assertFalse(self.dest.exists())

    def test_a_call_cut_on_purpose_is_a_cut_even_in_a_download(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body, hang_after=0, hang=10)}) as stand:
            board = self.board(stand)
            threading.Timer(0.4, board.cut, args=("/uploads/1700-a.png",)).start()
            with self.assertRaises(cards.Cut):
                self.get(board, stall=30)
            self.assertEqual(board._calls, {})
            self.assertEqual(board._cut, set())

    def test_the_errors_are_kinds_of_board_error(self):
        for kind in (cards.TooBig, cards.TooSlow, cards.Unsealed):
            self.assertTrue(issubclass(kind, cards.BoardError))


class Proving(DownloadCase):
    """The Mac's board, which asks the board for its proof on the connection before it sends the key."""

    def test_the_download_goes_on_the_connection_the_proof_came_on(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}, takes=KEY, proves=KEY) as stand:
            board = self.board(stand, cards.Board)
            self.assertEqual(self.get(board), 200)
            self.assertEqual(self.dest.read_bytes(), self.body)
            self.assertEqual([seen[0] for seen in stand.seen], ["/state", "/uploads/1700-a.png?box=m1"])
            self.assertEqual(board._calls, {})

    def test_a_board_that_cannot_prove_it_holds_the_key_is_sent_nothing(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}, takes=KEY, proves="p" * 43) as stand:
            with self.assertRaises(cards.BoardError) as raised:
                self.get(self.board(stand, cards.Board))
            self.assertEqual(str(raised.exception), cards.NOT_PROVED)
            self.assertEqual(stand.downloads(), [])
        self.assertFalse(self.dest.exists())


class FakeDoor(object):
    """What a DoorBoard needs of its door: the lane's key and a join that gives another."""

    def __init__(self, root, stand_base, key=None, next_key=NEW_KEY):
        self.base, self.server, self.secret_file = stand_base, "srv1", root / "operator.key"
        self.files = root / "lanes"
        self.files.mkdir(exist_ok=True)
        self.next_key = next_key
        self.joins = []
        if key:
            self.key_file("demo").write_text(key + "\n")

    def key_file(self, lane):
        return self.files / (lane + ".key")

    def key(self, lane):
        try:
            return self.key_file(lane).read_text().strip() or None
        except OSError:
            return None

    def join(self, lane, stale=None):
        self.joins.append(stale)
        self.key_file(lane).write_text(self.next_key + "\n")
        return self.next_key


class DoorDownload(DownloadCase):
    def setUp(self):
        super().setUp()
        self.board_dir = self.root / "door"
        self.board_dir.mkdir()

    def make(self, stand, key=None, next_key=NEW_KEY):
        self.seal_file = self.root / "operator.key"
        fake = FakeDoor(self.root, stand.base, key=key, next_key=next_key)
        return fake, door.DoorBoard(fake, "demo")

    def test_a_lane_with_no_key_joins_for_one_and_downloads(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}, takes=NEW_KEY) as stand:
            fake, board = self.make(stand)
            self.assertEqual(self.get(board), 200)
            self.assertEqual(fake.joins, [None])
            self.assertEqual(self.dest.read_bytes(), self.body)
            self.assertEqual(stand.downloads(), [("/uploads/1700-a.png?box=m1", "Bearer " + NEW_KEY)])

    def test_a_key_the_door_turns_down_is_joined_for_again_once(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}, takes=NEW_KEY) as stand:
            fake, board = self.make(stand, key=KEY)
            self.assertEqual(self.get(board), 200)
            self.assertEqual(fake.joins, [KEY])
            self.assertEqual([given for _, given in stand.downloads()], ["Bearer " + KEY, "Bearer " + NEW_KEY])
            self.assertEqual(self.dest.read_bytes(), self.body)

    def test_a_key_that_is_turned_down_twice_gives_the_401_and_joins_only_once(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}, takes="z" * 43) as stand:
            fake, board = self.make(stand, key=KEY)
            self.assertEqual(self.get(board), 401)
            self.assertEqual(fake.joins, [KEY])
            self.assertEqual(len(stand.downloads()), 2)
        self.assertFalse(self.dest.exists())

    def test_the_time_is_for_both_tries_together(self):
        totals = []
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}, takes=NEW_KEY) as stand:
            fake, board = self.make(stand, key=KEY)
            real = cards.Board.download

            def counted(self_, route, query, dest, most, stall=60, total=600):
                totals.append(total)
                return real(self_, route, query, dest, most, stall, total)
            with mock.patch.object(cards.Board, "download", counted):
                self.assertEqual(self.get(board, total=100), 200)
        self.assertEqual(len(totals), 2)
        self.assertEqual(totals[0], 100)
        self.assertLessEqual(totals[1], 100)
        self.assertGreater(totals[1], 90)

    def test_an_aborted_door_board_is_not_called(self):
        with Stand({"/uploads/1700-a.png": Answer(200, b"x")}, takes=NEW_KEY) as stand:
            fake, board = self.make(stand, key=KEY)
            board.abort()
            with self.assertRaises(cards.BoardError):
                self.get(board)
            self.assertEqual(fake.joins, [])
            self.assertEqual(stand.seen, [])


class FakeBoard(object):
    """A stand-in for the board DoorSource downloads with: each call to download takes the next thing in
    outcomes, which is a status (200 writes the file), or an exception to raise."""

    def __init__(self, outcomes, body=b"the file"):
        self.outcomes = list(outcomes)
        self.body = body
        self.calls = []
        self.aborted = False

    def download(self, route, query, dest, most, stall=60, total=600):
        self.calls.append({"route": route, "query": query, "dest": dest, "most": most, "stall": stall, "total": total})
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, BaseException):
            raise outcome
        if outcome == 200:
            Path(dest).write_bytes(self.body)
        return outcome


class DoorSourceTests(Scratch):
    def fetch(self, board, name="1700-a.png", left=60):
        source = attachments.DoorSource(board)
        return source.fetch("m1", name, str(self.folder / ".x.part"), time.monotonic() + left)

    def test_a_sealed_file_is_placed_and_the_board_is_asked_as_the_door_wants(self):
        board = FakeBoard([200])
        self.assertIsNone(self.fetch(board, "1700-my shot (1).png"))
        call = board.calls[0]
        self.assertEqual(call["route"], "/uploads/1700-my%20shot%20%281%29.png")
        self.assertEqual(call["query"], {"box": "m1"})
        self.assertEqual(call["dest"], str(self.folder / ".x.part"))
        self.assertEqual(call["most"], 100 * 1024 * 1024)
        self.assertEqual(call["stall"], attachments.STALL)
        self.assertLessEqual(call["total"], 60)
        self.assertGreater(call["total"], 55)

    def test_each_status_and_failure_is_the_reason_the_agent_reads(self):
        words = {404: "the board has no file by that name in this card's messages",
                 403: "the board turned the download down",
                 500: "the board answered 500 to its download",
                 401: "the board answered 401 to its download"}
        for status, why in words.items():
            with self.subTest(status=status):
                self.assertEqual(self.fetch(FakeBoard([status])), why)
        failures = ((cards.Unsealed("an answer could not be checked", 200),
                     "its download could not be checked as your board's, so it was thrown away"),
                    (cards.TooBig("big"), "it is larger than 100 MiB"),
                    (cards.TooSlow("slow"),
                     "its download did not finish within the 10 minutes a message's files may take"))
        for problem, why in failures:
            with self.subTest(problem=type(problem).__name__):
                board = FakeBoard([problem])
                self.assertEqual(self.fetch(board), why)
                self.assertEqual(len(board.calls), 1, "a download that can only fail again was tried again")

    def test_no_reason_holds_the_files_name_or_the_boards_words(self):
        board = FakeBoard([cards.BoardError("the board did not answer /uploads/1700-secret-name.png")] * 2)
        with mock.patch.object(attachments, "RETRY_AFTER", 0.01):
            why = self.fetch(board, "1700-secret-name.png")
        self.assertEqual(why, "the board could not be reached to download it")
        self.assertNotIn("secret-name", why)

    def test_one_dropped_connection_is_tried_once_more_after_a_wait(self):
        board = FakeBoard([cards.BoardError("the board did not answer"), 200])
        with mock.patch.object(attachments, "RETRY_AFTER", 0.2):
            began = time.monotonic()
            self.assertIsNone(self.fetch(board))
        self.assertGreaterEqual(time.monotonic() - began, 0.2)
        self.assertEqual(len(board.calls), 2)
        self.assertEqual(board.calls[0]["route"], board.calls[1]["route"])

    def test_two_dropped_connections_give_unreachable_and_no_third_try(self):
        board = FakeBoard([cards.BoardError("a"), cards.Cut("b"), 200])
        with mock.patch.object(attachments, "RETRY_AFTER", 0.01):
            self.assertEqual(self.fetch(board), attachments.WHY_UNREACHABLE)
        self.assertEqual(len(board.calls), 2)

    def test_a_dropped_connection_is_not_tried_again_when_the_wait_leaves_no_time(self):
        board = FakeBoard([cards.BoardError("a"), 200])
        slept = []
        with mock.patch.object(attachments.time, "sleep", slept.append):
            self.assertEqual(self.fetch(board, left=attachments.RETRY_AFTER - 1), attachments.WHY_UNREACHABLE)
        self.assertEqual((len(board.calls), slept), (1, []))

    def test_no_time_left_is_too_slow_and_no_download_starts(self):
        board = FakeBoard([200])
        self.assertEqual(self.fetch(board, left=0), attachments.WHY_TOO_SLOW)
        self.assertEqual(self.fetch(board, left=-5), attachments.WHY_TOO_SLOW)
        self.assertEqual(board.calls, [])

    def test_the_time_a_download_gets_is_what_is_left_of_the_messages(self):
        board = FakeBoard([200])
        self.fetch(board, left=7)
        self.assertLessEqual(board.calls[0]["total"], 7)
        self.assertGreater(board.calls[0]["total"], 5)

    def test_a_board_that_is_being_stopped_is_not_waited_on(self):
        board = FakeBoard([cards.BoardError("a"), 200])
        board.aborted = True
        with mock.patch.object(attachments.time, "sleep", side_effect=AssertionError("it waited")):
            self.assertEqual(self.fetch(board), attachments.WHY_UNREACHABLE)
        self.assertEqual(len(board.calls), 1)

    def test_a_name_the_board_could_not_have_given_is_never_asked_for(self):
        board = FakeBoard([200])
        for name in ("", ".", "..", ".hidden", "a/b", "a\\b", "a\x00b", "a`b", "x" * 300):
            with self.subTest(name=name):
                self.assertEqual(self.fetch(board, name), attachments.WHY_NAME)
        self.assertEqual(board.calls, [])

    def test_an_error_that_is_not_the_boards_goes_up_to_the_shelf(self):
        with self.assertRaises(OSError):
            self.fetch(FakeBoard([OSError(errno.ENOSPC, "No space left on device")]))


class Placed(DownloadCase):
    """The shelf with the source of a server: a file downloaded through a stand-in door is in the folder, whole,
    for this account alone, and a download that fails leaves nothing in the folder at all."""

    def setUp(self):
        super().setUp()
        self.until = time.monotonic() + 60

    def shelf_for(self, stand, notes=None):
        fake = FakeDoor(self.root, stand.base, key=KEY)
        return self.shelf(attachments.DoorSource(door.DoorBoard(fake, "demo")), notes)

    def test_a_file_comes_through_the_door_into_the_folder_and_is_named_in_the_message(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            shelf = self.shelf_for(stand)
            got = shelf.render("m1", "Look\n/uploads/1700-a.png\nplease", self.until)
            path = self.folder / "1700-a.png"
            self.assertEqual(got, "Look\nAttached file: `%s` (picture, 205 KB)\nplease" % path)
            self.assertEqual(path.read_bytes(), self.body)
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual(self.left_over(), [])
            shelf.render("m2", "/uploads/1700-a.png", self.until)       # the copy is reused, nothing is asked again
            self.assertEqual(len(stand.downloads()), 1)

    def test_a_file_the_board_does_not_hand_over_is_named_with_why_and_leaves_nothing(self):
        cases = ((Answer(404, b"{}"), "the board has no file by that name in this card's messages"),
                 (Answer(403, b"{}"), "the board turned the download down"),
                 (Answer(200, self.body, seal="other-key"),
                  "its download could not be checked as your board's, so it was thrown away"),
                 (Answer(200, self.body, cut_after=9000), "the board could not be reached to download it"))
        for answer, why in cases:
            with self.subTest(why=why), Stand({"/uploads/1700-a.png": answer}) as stand:
                notes = []
                shelf = self.shelf_for(stand, notes)
                with mock.patch.object(attachments, "RETRY_AFTER", 0.01):
                    got = shelf.render("m1", "/uploads/1700-a.png", self.until)
                self.assertEqual(got, "Attached file `1700-a.png` could not be put on this computer: %s." % why)
                self.assertEqual(os.listdir(str(self.folder)), [])
                self.assertEqual(notes, ["an attachment for card m1 could not be put in lane demo's attachments folder: %s" % why])

    def test_a_file_larger_than_the_most_is_named_and_not_kept(self):
        with Stand({"/uploads/1700-a.png": Answer(200, self.body)}) as stand:
            shelf = self.shelf_for(stand)
            with mock.patch.object(attachments, "MOST", len(self.body) - 1):
                got = shelf.render("m1", "/uploads/1700-a.png", self.until)
        self.assertEqual(got, "Attached file `1700-a.png` could not be put on this computer: it is larger than 100 MiB.")
        self.assertEqual(os.listdir(str(self.folder)), [])

    def test_a_dropped_connection_then_a_good_one_places_the_file(self):
        calls = []
        answers = {"/uploads/1700-a.png": Answer(200, self.body, cut_after=9000)}
        with Stand(answers) as stand:
            shelf = self.shelf_for(stand)
            original = stand.answer

            def second_time_whole(handler):
                calls.append(handler.path)
                if len(calls) == 2:
                    answers["/uploads/1700-a.png"] = Answer(200, self.body)
                original(handler)
            stand.answer = second_time_whole
            with mock.patch.object(attachments, "RETRY_AFTER", 0.01):
                path, why = shelf.place("m1", "1700-a.png", self.until)
        self.assertEqual((path, why), (str(self.folder / "1700-a.png"), None))
        self.assertEqual((self.folder / "1700-a.png").read_bytes(), self.body)
        self.assertEqual(len(calls), 2)
        self.assertEqual(self.left_over(), [])

    def test_a_slow_file_is_named_and_the_next_one_is_not_asked_for(self):
        body = os.urandom(20000)
        answers = {"/uploads/1700-a.png": Answer(200, body, piece=1000, pause=0.1),
                   "/uploads/1701-b.png": Answer(200, b"b")}
        with Stand(answers) as stand:
            shelf = self.shelf_for(stand)
            until = time.monotonic() + 0.5
            got = shelf.render("m1", "/uploads/1700-a.png\n/uploads/1701-b.png", until)
            asked = [path for path, _ in stand.downloads()]
        self.assertEqual(got, "\n".join([
            "Attached file `1700-a.png` could not be put on this computer: its download did not finish within the "
            "10 minutes a message's files may take.",
            "Attached file `1701-b.png` could not be put on this computer: its download did not finish within the "
            "10 minutes a message's files may take."]))
        self.assertEqual(asked, ["/uploads/1700-a.png?box=m1"])
        self.assertEqual(os.listdir(str(self.folder)), [])


class Client(object):
    """A stand-in for the agent's connection: keeps each text start_prompt was sent."""
    background_subagents = False

    def __init__(self):
        self.sent = []

    def start_prompt(self, text, tag=None):
        self.sent.append(text)
        return object()


class Owner(object):
    """A stand-in for the Lanes that holds an Orchestrator: its folder, its notes and its source."""

    def __init__(self, folder, source):
        self.folder = folder
        self.source = source
        self.base, self.key_file, self.seal_file, self.door = "http://127.0.0.1:1", None, None, None
        self.notes = []
        self.sources = []

    def note(self, words):
        self.notes.append(words)

    def attachment_source(self, lane):
        self.sources.append(lane)
        return self.source


class Wiring(Scratch):
    """lanes.Orchestrator._prompt with a stand-in connection: the text sent has each file's line in place of its
    address, whatever the message is for."""

    def setUp(self):
        super().setUp()
        self.owner_folder = self.root / "operator"
        self.owner_folder.mkdir(mode=0o700)
        self.source = Source({"1700-a.png": b"a" * 2000, "1700-b.mp4": b"b" * 3000})
        self.owner = Owner(self.owner_folder, self.source)
        self.client = Client()
        self.orchestrator = self.made(self.owner)

    def made(self, owner):
        one = lanes.Orchestrator(owner, "demo", "fake", "name", "model", str(self.root), "demo")
        one.client = self.client
        return one

    def hand(self, text, card="m1"):
        return lanes._Hand({"box": card} if card else {"box": None}, None, text)

    def sent_for(self, hand, text=None):
        self.orchestrator._prompt(hand, hand.text if text is None else text)
        return self.client.sent[-1]

    def place(self, name):
        return os.path.join(os.path.realpath(str(self.owner_folder)), "attachments", "demo", name)

    def test_the_first_message_and_each_later_one_for_a_card_has_its_files_in_place_of_its_addresses(self):
        text = "look\n/uploads/1700-a.png\n/uploads/1700-b.mp4\nthen say"
        want = ("look\nAttached file: `%s` (picture, 2 KB)\nAttached file: `%s` (video, 3 KB)\nthen say"
                % (self.place("1700-a.png"), self.place("1700-b.mp4")))
        hand = self.hand(text)
        # the first message, more words, a resend and the message after a network failure or a crash all go through
        # _prompt, with the text they hold (a network resend wraps it first)
        for sent in (text, text, cards.network_text(text), text):
            self.assertIn(want, self.sent_for(hand, sent))
        self.assertEqual(hand.text, text)           # the board's words are what the hand keeps
        self.assertEqual(len(self.source.calls), 2)     # each file fetched once, then reused
        self.assertEqual(self.owner.sources, ["demo"])  # one shelf, made once
        self.assertEqual(self.owner.notes, [])
        self.assertNotIn("/uploads/", "".join(self.client.sent))

    def test_a_hand_with_no_card_and_a_text_with_no_address_are_sent_unchanged(self):
        text = "see /uploads/1700-a.png in a sentence"
        self.assertEqual(self.sent_for(self.hand(text)), text)
        self.assertEqual(self.sent_for(self.hand("plain words")), "plain words")
        self.assertEqual(self.sent_for(self.hand("x\n/uploads/1700-a.png", card=None)), "x\n/uploads/1700-a.png")
        self.assertEqual(self.source.calls, [])

    def test_a_folder_that_cannot_be_made_gives_each_file_the_folders_reason_and_is_tried_again(self):
        (self.owner_folder / "attachments").write_text("in the way")
        text = "a\n/uploads/1700-a.png\n/uploads/1700-b.mp4"
        sent = self.sent_for(self.hand(text))
        why = "something other than a folder is in the place of %s" % os.path.join(str(self.owner_folder), "attachments")
        self.assertEqual(sent, "a\nAttached file `1700-a.png` could not be put on this computer: %s.\n"
                               "Attached file `1700-b.mp4` could not be put on this computer: %s." % (why, why))
        self.assertEqual(len(self.owner.notes), 1)
        self.assertIn(why, self.owner.notes[0])
        self.assertEqual(self.source.calls, [])
        # the next message tries again, and now it can
        (self.owner_folder / "attachments").unlink()
        self.assertIn("Attached file: `%s`" % self.place("1700-a.png"), self.sent_for(self.hand(text)))

    def test_a_shelf_whose_folder_was_removed_is_made_again(self):
        hand = self.hand("/uploads/1700-a.png")
        self.assertEqual(self.sent_for(hand), "Attached file: `%s` (picture, 2 KB)" % self.place("1700-a.png"))
        shutil.rmtree(os.path.dirname(self.place("1700-a.png")))
        self.assertEqual(self.sent_for(hand), "Attached file: `%s` (picture, 2 KB)" % self.place("1700-a.png"))
        self.assertTrue(os.path.isfile(self.place("1700-a.png")))
        self.assertEqual(self.owner.notes, [])

    def test_a_message_that_runs_out_of_time_names_the_slow_file_and_fetches_no_next_one(self):
        class Slow(object):
            aborted = False

            def __init__(self):
                self.calls = []

            def download(self, route, query, dest, most, stall=60, total=600):
                self.calls.append(route)
                time.sleep(0.3)
                raise cards.TooSlow("slow")

        slow = Slow()
        self.owner.source = attachments.DoorSource(slow)
        with mock.patch.object(attachments, "MESSAGE_TOTAL", 0.2):
            sent = self.sent_for(self.hand("/uploads/1700-a.png\n/uploads/1700-b.mp4"))
        why = attachments.WHY_TOO_SLOW
        self.assertEqual(sent, "Attached file `1700-a.png` could not be put on this computer: %s.\n"
                               "Attached file `1700-b.mp4` could not be put on this computer: %s." % (why, why))
        self.assertEqual(slow.calls, ["/uploads/1700-a.png"])

    def test_a_server_gets_the_door_for_its_files_and_the_mac_the_clone(self):
        mine = lanes.Lanes(self.owner_folder, "http://127.0.0.1:1", None, uploads=[self.root / "up", self.root / "old"])
        source = mine.attachment_source("demo")
        self.assertIsInstance(source, attachments.MacSource)
        self.assertEqual(source.folders, [str(self.root / "up"), str(self.root / "old")])
        stand_in = mock.Mock()
        mine.door = stand_in
        stand_in.board.return_value = "its board"
        source = mine.attachment_source("demo")
        self.assertIsInstance(source, attachments.DoorSource)
        stand_in.board.assert_called_once_with("demo")
        self.assertEqual(source.board, "its board")


if __name__ == "__main__":
    unittest.main()
