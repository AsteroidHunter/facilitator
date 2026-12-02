"""Downloading the Facilitator Mac app and checking it before anything of it runs
(app/app_download.py), for a Chrome-version board that moves into the app.

  who       a Mac, not the app's own board folder, not a Facilitator Uno board,
            not a developer install, and not a folder already marked moved
  texts     the two requirement texts, exactly, with the Team ID in them; none
            of them written in the repository while team_id is null; the real
            check of the text against a Developer ID app already on this Mac,
            read only, never opened
  lookup    the asset's name for each chip, and a release with no release, no
            asset or no digest refused (the download site's fault); the stand-in
            is honoured only for an http address on this Mac
  download  streamed into a private folder with its SHA-256 counted as it
            comes; redirects only to https on GitHub's own hosts (the stand-in's
            own address beside the stand-in); too large, stalled, cut short or
            changed refused with the folder emptied; free space checked first;
            a full disk is a disk; nothing quarantined
  image     the disk image's signature and the app's, in a fixture made here
            (a bundle ad hoc signed, packed into a disk image): a changed byte,
            a wrong bundle ID, a wrong version, a wrong chip, a second app and
            a link in place of the app refused, and the image always detached
  place     /Applications or, when it cannot be written, ~/Applications; an app
            already there is never replaced; a failure leaves nothing staged
  chip      this Mac's chip read inside the process (no program started): 1 is arm64,
            0 or no such name is x64, any other answer stops the move with why
            other and nothing is downloaded; the real reading matches sysctl
  offered   the move is on offer only when the release for the board's version has
            an image for this chip (or the app is already installed); no release,
            no image, an answer that cannot be used or GitHub not reachable is no
            offer and raises nothing

Nothing reaches GitHub or any other machine: the stand-in is a server on
127.0.0.1 in this test. Nothing is opened. Every folder is made here and
removed after, and every disk image is detached.

    python3 -m unittest tests/test_app_download.py
"""

import errno
import hashlib
import http.server
import io
import json
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from collections import namedtuple
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
import app_fixtures as fixtures  # noqa: E402
from app_fixtures import StandIn  # noqa: E402

try:
    import app_download as dl  # noqa: E402
except ImportError:      # seen failing first: the module does not exist yet
    dl = None

TEAM = "ABCDE12345"
APP_TEXT = ('anchor apple generic and identifier "com.theonetrueakash.facilitator" and certificate 1'
            '[field.1.2.840.113635.100.6.2.6] /* exists */ and certificate leaf'
            '[field.1.2.840.113635.100.6.1.13] /* exists */ and certificate leaf[subject.OU] = "ABCDE12345"')
IMAGE_TEXT = ('anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */ and '
              'certificate leaf[field.1.2.840.113635.100.6.1.13] /* exists */ and certificate leaf[subject.OU] = "ABCDE12345"')
Usage = namedtuple("Usage", "total used free")
# a real Developer ID app already on this Mac, looked at by its own path and never opened
REAL_APPS = ("/Applications/Google Chrome.app",)


class Case(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(dl, "app/app_download.py does not exist yet")
        self.dir = Path(os.path.realpath(tempfile.mkdtemp(prefix="app download ")))
        self.addCleanup(shutil.rmtree, self.dir, True)
        guard = mock.patch.dict(os.environ, {}, clear=False)
        guard.start()
        self.addCleanup(guard.stop)
        for name in list(os.environ):
            if name.startswith("FACILITATOR_APP_"):
                del os.environ[name]


# ---- who may move -------------------------------------------------------------------

class WhoMayMove(Case):
    def folder(self, **kinds):
        clone = self.dir / "Clone"
        (clone / "data").mkdir(parents=True)
        if kinds.get("app"):
            (clone / "program.json").write_text(json.dumps({"layout": "app"}))
        if kinds.get("marker"):
            (clone / "data" / ".moved-to-app.json").write_text("{}")
        if kinds.get("dev"):
            (clone / "data" / ".facilitator-install.json").write_text(json.dumps({"tests/node_modules": "directory"}))
        if kinds.get("desktop"):
            (clone / "data" / "desktop-app.json").write_text(json.dumps({"bundle": "/x", "node": "/n", "npm": "/p"}))
        return clone

    def test_an_ordinary_clone_on_a_mac_may_move(self):
        with mock.patch.object(dl.sys, "platform", "darwin"):
            self.assertTrue(dl.may_move(self.folder()))

    def test_not_off_a_mac_not_the_apps_own_folder_not_a_developers_not_one_already_moved(self):
        with mock.patch.object(dl.sys, "platform", "darwin"):
            for kind in ("app", "marker", "dev", "desktop"):
                clone = self.folder(**{kind: True})
                self.assertFalse(dl.may_move(clone), kind)
                shutil.rmtree(clone)
        with mock.patch.object(dl.sys, "platform", "linux"):
            self.assertFalse(dl.may_move(self.folder()))

    def test_not_a_facilitator_uno_board(self):
        clone = self.folder()
        (clone / "program.json").write_text(json.dumps({"layout": "app"}))
        (clone / "uno.json").write_text(json.dumps({"checkout": str(self.dir / "Elsewhere")}))
        with mock.patch.object(dl.sys, "platform", "darwin"):
            self.assertFalse(dl.may_move(clone))


# ---- the requirement texts ----------------------------------------------------------

class RequirementTexts(Case):
    def test_the_app_and_the_image_requirement_are_exactly_the_planned_text(self):
        self.assertEqual(dl.app_requirement(TEAM), APP_TEXT)
        self.assertEqual(dl.image_requirement(TEAM), IMAGE_TEXT)

    def test_release_feed_holds_the_team_id_and_names_the_release_address(self):
        feed = json.loads((APP / "release-feed.json").read_text())
        self.assertEqual(feed["team_id"], "G5L8PW7U7P")
        self.assertEqual(dl.team_id(), "G5L8PW7U7P")
        self.assertEqual(feed["release_api"], "https://api.github.com/repos/{repository}/releases/tags/{tag}")
        self.assertEqual(dl.feed()["release_api"], feed["release_api"])

    def test_with_the_team_id_null_nothing_is_looked_up_outside_the_stand_in(self):
        def never(*args, **kwargs):
            raise AssertionError("looked up with no Team ID")
        with mock.patch.object(dl, "feed", return_value={**dl.feed(), "team_id": None}):
            with self.assertRaises(dl.AppMoveError) as stopped:
                dl.find_asset("0.5.0", "arm64", opener=never)
        self.assertEqual(stopped.exception.why, "other")

    def test_a_team_id_must_be_ten_capital_letters_or_digits(self):
        for bad in (None, "", "abcde12345", "ABCDE1234", "ABCDE123456", "ABCDE-2345", 12345, "ABCDE 2345"):
            with mock.patch.object(dl, "feed", return_value={**dl.feed(), "team_id": bad}):
                self.assertIsNone(dl.team_id(), bad)
        with mock.patch.object(dl, "feed", return_value={**dl.feed(), "team_id": TEAM}):
            self.assertEqual(dl.team_id(), TEAM)

    def test_an_ad_hoc_fixture_fails_the_real_requirement(self):
        app = fixtures.make_app(self.dir)
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.check_requirement(app, dl.app_requirement(TEAM), deep=True, strict=True)
        self.assertEqual(stopped.exception.why, "signature")

    def test_a_real_developer_id_app_meets_the_text_with_its_own_identity_and_no_other(self):
        real = next((Path(p) for p in REAL_APPS if Path(p).is_dir()), None)
        if real is None:
            self.skipTest("no Developer ID app at a known place on this Mac")
        shown = subprocess.run(["/usr/bin/codesign", "-d", "-vv", str(real)], capture_output=True, text=True).stderr
        identifier = next(line.split("=", 1)[1] for line in shown.splitlines() if line.startswith("Identifier="))
        team = next(line.split("=", 1)[1] for line in shown.splitlines() if line.startswith("TeamIdentifier="))
        # read only: no --deep and no --strict, since a bundle the Finder touched fails --strict
        # for its Finder information, which a copy by ditto --norsrc does not carry
        dl.check_requirement(real, dl.app_requirement(team, identifier), deep=False, strict=False)
        for wrong in (dl.app_requirement("ZZZZZZZZZZ", identifier), dl.app_requirement(team, "com.example.other")):
            with self.assertRaises(dl.AppMoveError) as stopped:
                dl.check_requirement(real, wrong, deep=False, strict=False)
            self.assertEqual(stopped.exception.why, "signature")
        accepted = dl.assess(real, "exec")
        self.assertIn("accepted", accepted)
        self.assertIn("source=Notarized Developer ID", accepted)


class Lookup(Case):
    def setUp(self):
        super().setUp()
        self.site = StandIn()
        self.addCleanup(self.site.close)
        os.environ["FACILITATOR_APP_SOURCE"] = self.site.source

    def test_the_asset_is_named_for_the_chip_and_the_exact_version(self):
        body = b"the disk image"
        self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": body, "Facilitator-0.5.0-intel.dmg": b"the other one"})
        arm = dl.find_asset("0.5.0", "arm64")
        self.assertEqual(arm["name"], "Facilitator-0.5.0.dmg")
        self.assertEqual(arm["size"], len(body))
        self.assertEqual(arm["digest"], hashlib.sha256(body).hexdigest())
        self.assertEqual(arm["url"], self.site.source + "/files/Facilitator-0.5.0.dmg")
        self.assertEqual(dl.find_asset("0.5.0", "x64")["name"], "Facilitator-0.5.0-intel.dmg")

    def test_the_release_is_asked_for_by_its_own_tag(self):
        self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": b"x"})
        dl.find_asset("0.5.0", "arm64")
        self.assertEqual(self.site.asked, ["/releases/tags/v0.5.0"])

    def test_no_release_no_asset_and_no_digest_are_the_download_sites_fault(self):
        for what in ("release", "asset", "digest", "size", "address"):
            self.site.routes.clear()
            if what == "release":
                pass
            elif what == "asset":
                self.site.release("0.5.0", {"Facilitator-0.5.0-intel.dmg": b"x"})
            elif what == "digest":
                self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": b"x"}, digests=False)
            else:
                self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": b"x"})
                answer = json.loads(self.site.routes["/releases/tags/v0.5.0"][2])
                answer["assets"][0]["browser_download_url" if what == "address" else what] = None
                self.site.routes["/releases/tags/v0.5.0"] = (200, {}, json.dumps(answer).encode())
            with self.assertRaises(dl.AppMoveError) as stopped:
                dl.find_asset("0.5.0", "arm64")
            self.assertEqual(stopped.exception.why, "server", what)

    def test_an_answer_that_is_not_json_or_names_another_host_is_refused(self):
        self.site.routes["/releases/tags/v0.5.0"] = (200, {}, b"<html>")
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.find_asset("0.5.0", "arm64")
        self.assertEqual(stopped.exception.why, "server")
        self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": b"x"}, asset_url="https://evil.example.com/Facilitator-0.5.0.dmg")
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.find_asset("0.5.0", "arm64")
        self.assertEqual(stopped.exception.why, "server")

    def test_a_site_that_is_not_there_is_the_network(self):
        self.site.close()
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.find_asset("0.5.0", "arm64")
        self.assertEqual(stopped.exception.why, "network")

    def test_the_stand_in_is_honoured_only_for_an_http_address_on_this_mac(self):
        for bad in ("https://127.0.0.1:9", "http://example.com:9", "http://127.0.0.1", "ftp://127.0.0.1:9", "", "x"):
            os.environ["FACILITATOR_APP_SOURCE"] = bad
            self.assertIsNone(dl.stand_in(), bad)
        os.environ["FACILITATOR_APP_SOURCE"] = "http://localhost:9"
        self.assertEqual(dl.stand_in()["source"], "http://localhost:9")
        # and none of the other test variables is read without it
        os.environ.pop("FACILITATOR_APP_SOURCE")
        for name in ("FACILITATOR_APP_TEST_REQUIREMENT", "FACILITATOR_APP_FOLDER", "FACILITATOR_APP_PROFILE",
                     "FACILITATOR_APP_OPEN"):
            os.environ[name] = str(self.dir / "x")
        self.assertIsNone(dl.stand_in())
        self.assertEqual(dl.app_folders(), [Path("/Applications"), Path.home() / "Applications"])
        self.assertEqual(dl.profile_folder(), Path.home() / "Library" / "Application Support" / "Facilitator")
        with mock.patch.object(dl, "feed", return_value={**dl.feed(), "team_id": TEAM}):
            self.assertEqual(dl.requirements(), (APP_TEXT, IMAGE_TEXT, False))

    def test_the_stand_in_names_the_other_places_and_the_test_requirement(self):
        os.environ["FACILITATOR_APP_TEST_REQUIREMENT"] = 'cdhash H"00"'
        os.environ["FACILITATOR_APP_FOLDER"] = str(self.dir / "Apps")
        os.environ["FACILITATOR_APP_PROFILE"] = str(self.dir / "Profile")
        self.assertEqual(dl.app_folders(), [self.dir / "Apps"])
        self.assertEqual(dl.profile_folder(), self.dir / "Profile")
        self.assertEqual(dl.requirements(), ('cdhash H"00"', 'cdhash H"00"', True))

    def test_the_real_address_is_github_apis_and_nobody_elses(self):
        os.environ.pop("FACILITATOR_APP_SOURCE")
        asked = []

        def fake(request, timeout=None):
            asked.append(request.full_url)
            body = json.dumps({"assets": [{"name": "Facilitator-0.5.0-intel.dmg", "size": 3, "digest": "sha256:" + "a" * 64,
                                           "browser_download_url": "https://github.com/AsteroidHunter/facilitator/releases/download/v0.5.0/Facilitator-0.5.0-intel.dmg"}]})
            return io.BytesIO(body.encode())
        with mock.patch.object(dl, "feed", return_value={**dl.feed(), "team_id": TEAM}):
            found = dl.find_asset("0.5.0", "x64", opener=fake)
        self.assertEqual(asked, ["https://api.github.com/repos/AsteroidHunter/facilitator/releases/tags/v0.5.0"])
        self.assertEqual(found["name"], "Facilitator-0.5.0-intel.dmg")


class Download(Case):
    def setUp(self):
        super().setUp()
        self.site = StandIn()
        self.addCleanup(self.site.close)
        os.environ["FACILITATOR_APP_SOURCE"] = self.site.source
        self.data = self.dir / "data"
        self.data.mkdir()
        (self.data / "state.json").write_text("x" * 1000)
        self.folder = self.data / ".app-download"
        self.body = os.urandom(300000)
        self.name = "Facilitator-0.5.0.dmg"
        self.site.release("0.5.0", {self.name: self.body})
        self.asset = dl.find_asset("0.5.0", "arm64")

    def fetch(self, progress=None):
        return dl.download(self.asset, self.folder, progress)

    def refused(self, why):
        with self.assertRaises(dl.AppMoveError) as stopped:
            self.fetch()
        self.assertEqual(stopped.exception.why, why, str(stopped.exception))
        self.assertEqual(os.listdir(self.folder) if self.folder.exists() else [], [])

    def test_a_download_is_saved_whole_in_a_private_folder_and_reports_its_bytes(self):
        seen = []
        path = self.fetch(lambda done, total: seen.append((done, total)))
        self.assertEqual(path, self.folder / self.name)
        self.assertEqual(path.read_bytes(), self.body)
        self.assertEqual(self.folder.stat().st_mode & 0o777, 0o700)
        self.assertEqual(seen[-1], (len(self.body), len(self.body)))
        self.assertEqual([done for done, _ in seen], sorted(done for done, _ in seen))

    def test_the_folder_is_emptied_first_and_nothing_is_quarantined(self):
        self.folder.mkdir()
        (self.folder / "left over").write_text("an earlier try")
        path = self.fetch()
        self.assertEqual(os.listdir(self.folder), [self.name])
        shown = subprocess.run(["/usr/bin/xattr", "-l", str(path)], capture_output=True, text=True).stdout
        self.assertNotIn("com.apple.quarantine", shown)

    def test_a_wrong_sha256_is_a_checksum_and_the_folder_is_emptied(self):
        self.asset["digest"] = "0" * 64
        self.refused("checksum")

    def test_a_file_shorter_than_the_release_says_is_a_checksum(self):
        self.asset["size"] += 10
        self.refused("checksum")

    def test_a_file_longer_than_the_release_says_is_refused_at_once(self):
        self.asset["size"] -= 10
        self.refused("network")

    def test_a_redirect_to_a_host_not_listed_or_over_http_is_refused_and_never_followed(self):
        for where in ("https://evil.example.com/x.dmg", "http://github.com/x.dmg",
                      "http://127.0.0.1:1/x.dmg", "https://github.com.evil.example.com/x.dmg",
                      "https://user@github.com/x.dmg", "file:///etc/hosts"):
            self.site.routes["/files/" + self.name] = (302, {"Location": where}, b"")
            self.refused("server")

    def test_a_redirect_inside_the_stand_in_and_to_a_listed_host_is_followed_or_attempted(self):
        self.site.routes["/files/" + self.name] = (302, {"Location": self.site.source + "/real"}, b"")
        self.site.routes["/real"] = (200, {}, self.body)
        self.assertEqual(self.fetch().read_bytes(), self.body)
        # a listed https host is let through to the network, which fails here: a refused
        # connection and not a refused address
        with mock.patch.object(dl, "_open", side_effect=OSError("no route")) as called:
            self.assertEqual(dl.allowed("https://release-assets.githubusercontent.com/x", None), True)
            self.assertEqual(dl.allowed("https://objects.githubusercontent.com/x", None), True)
            self.assertEqual(dl.allowed("https://github.com/AsteroidHunter/x", None), True)
            self.assertEqual(dl.allowed("https://api.github.com/x", None), False)
            called.assert_not_called()

    def test_a_stall_is_refused_without_a_time_cap_on_the_whole(self):
        def stall(request):
            request.send_response(200)
            request.send_header("Content-Length", str(len(self.body)))
            request.end_headers()
            request.wfile.write(self.body[:1000])
            request.wfile.flush()
            threading.Event().wait(5)
        self.site.routes["/files/" + self.name] = stall
        with mock.patch.object(dl, "STALL_SECONDS", 1):
            self.refused("network")

    def test_a_slow_but_steady_download_is_not_a_stall(self):
        def slow(request):
            request.send_response(200)
            request.send_header("Content-Length", str(len(self.body)))
            request.end_headers()
            for at in range(0, len(self.body), 100000):
                request.wfile.write(self.body[at:at + 100000])
                request.wfile.flush()
                threading.Event().wait(0.6)
        self.site.routes["/files/" + self.name] = slow
        with mock.patch.object(dl, "STALL_SECONDS", 1):
            self.assertEqual(self.fetch().read_bytes(), self.body)

    def test_the_download_site_failing_is_the_server_and_no_site_is_the_network(self):
        self.site.routes["/files/" + self.name] = (500, {}, b"broken")
        self.refused("server")
        self.site.routes["/files/" + self.name] = (404, {}, b"gone")
        self.refused("server")
        self.site.close()
        self.refused("network")

    def test_too_little_free_space_is_refused_before_anything_is_asked_for(self):
        need = dl.SPACE_FACTOR * self.asset["size"] + 1000
        with mock.patch.object(dl.shutil, "disk_usage", return_value=Usage(10 ** 12, 0, need - 1)):
            self.refused("disk")
        self.assertEqual([p for p in self.site.asked if p.startswith("/files")], [])
        with mock.patch.object(dl.shutil, "disk_usage", return_value=Usage(10 ** 12, 0, need)):
            self.assertEqual(self.fetch().read_bytes(), self.body)

    def test_the_space_counts_data_without_its_python(self):
        (self.data / ".venv").mkdir()
        (self.data / ".venv" / "big").write_bytes(b"x" * 500000)
        need = dl.SPACE_FACTOR * self.asset["size"] + 1000
        with mock.patch.object(dl.shutil, "disk_usage", return_value=Usage(10 ** 12, 0, need)):
            self.assertEqual(self.fetch().read_bytes(), self.body)

    def test_a_disk_that_fills_while_writing_is_a_disk(self):
        class Full(io.BytesIO):
            def write(self, chunk):
                raise OSError(errno.ENOSPC, "No space left on device")
        with mock.patch.object(dl, "_open_out", side_effect=lambda path: Full()):
            self.refused("disk")


# ---- the disk image and the app -----------------------------------------------------

class Fixture(Case):
    """A fixture app and its image, made once for the class (an image takes seconds to make) in
    a folder of its own; a test that changes one copies it first. The test requirement is the
    pair's cdhashes, which only the two of them satisfy."""

    @classmethod
    def setUpClass(cls):
        cls.base = Path(os.path.realpath(tempfile.mkdtemp(prefix="app fixture ")))
        cls.src = cls.base / "image source"
        cls.src.mkdir()
        cls.app = fixtures.make_app(cls.src)
        cls.image = fixtures.make_image(cls.src, cls.base / "Facilitator-0.5.0.dmg")
        cls.requirement = fixtures.pinned(cls.app, cls.image)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.base, ignore_errors=True)

    def setUp(self):
        super().setUp()
        self.work = self.dir / "work"
        self.work.mkdir()
        self.addCleanup(self.assertDetached)

    def assertDetached(self):
        self.assertEqual(fixtures.attached_under(self.dir), [])
        self.assertEqual(fixtures.attached_under(self.base), [])

    def own_image(self, name="own.dmg"):
        """A copy of the class's image that this test may change."""
        copy = self.dir / name
        shutil.copy2(str(self.image), str(copy))
        return copy

    made = 0

    def image_of(self, build):
        """A new image of a folder build(src) fills, ad hoc signed."""
        self.made += 1
        name = "made %d.dmg" % self.made
        src = self.dir / ("source of " + name)
        src.mkdir()
        build(src)
        return fixtures.make_image(src, self.dir / name)


class ImageAndApp(Fixture):
    def test_the_fixture_passes_with_the_test_requirement(self):
        dl.check_image(self.image, self.requirement, True)
        out = dl.copy_app_out(self.image, self.work)
        self.assertEqual(out, self.work / "Facilitator.app")
        dl.check_app(out, self.requirement, "0.5.0", "arm64", True)

    def test_the_real_requirement_is_not_met_by_an_ad_hoc_fixture(self):
        for check in (lambda: dl.check_image(self.image, dl.image_requirement(TEAM), True),
                      lambda: dl.check_app(self.app, dl.app_requirement(TEAM), "0.5.0", "arm64", True)):
            with self.assertRaises(dl.AppMoveError) as stopped:
                check()
            self.assertEqual(stopped.exception.why, "signature")

    def test_a_changed_byte_after_signing_is_refused_in_the_app(self):
        copy = dl.copy_app_out(self.image, self.work)
        executable = copy / "Contents" / "MacOS" / "Facilitator"
        data = bytearray(executable.read_bytes())
        data[5000] ^= 0xFF      # inside the first pages, which the signature hashes
        executable.write_bytes(bytes(data))
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.check_app(copy, self.requirement, "0.5.0", "arm64", True)
        self.assertEqual(stopped.exception.why, "signature")

    def test_a_changed_byte_in_the_image_is_refused_before_anything_is_taken_from_it(self):
        # a disk image's signature covers its header, which holds the checksum of the rest, and
        # the checksum is checked when the image is attached: either check refuses it
        image = self.own_image()
        raw = bytearray(image.read_bytes())
        raw[len(raw) // 3] ^= 0xFF
        image.write_bytes(bytes(raw))
        with self.assertRaises(dl.AppMoveError):
            dl.check_image(image, self.requirement, True)
            dl.copy_app_out(image, self.work)
        self.assertEqual(os.listdir(self.work), [])
        # and an image signed by another identity than the requirement names is refused at once
        other = self.own_image("other.dmg")
        subprocess.run(["/usr/bin/codesign", "-s", "-", "--force", "-i", "com.example.other", str(other)], check=True,
                       capture_output=True)
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.check_image(other, self.requirement, True)
        self.assertEqual(stopped.exception.why, "signature")

    def test_a_wrong_bundle_id_version_or_chip_is_refused(self):
        for options, version, chip in (({"identifier": "com.example.other"}, "0.5.0", "arm64"),
                                       ({"version": "0.4.9"}, "0.5.0", "arm64"),
                                       ({"chip": "x64"}, "0.5.0", "arm64"),
                                       ({"chip": "arm64"}, "0.5.0", "x64")):
            with self.subTest(options=options, chip=chip):
                folder = self.dir / ("wrong %s %s" % (sorted(options.values()), chip))
                folder.mkdir()
                app = fixtures.make_app(folder, **options)
                with self.assertRaises(dl.AppMoveError) as stopped:
                    dl.check_app(app, fixtures.pinned(app), version, chip, True)
                self.assertEqual(stopped.exception.why, "signature")

    def test_the_right_chip_passes_for_each_chip(self):
        for chip in ("arm64", "x64"):
            folder = self.dir / chip
            folder.mkdir()
            app = fixtures.make_app(folder, chip=chip)
            dl.check_app(app, fixtures.pinned(app), "0.5.0", chip, True)

    def test_a_second_app_or_the_app_as_a_link_or_no_app_is_refused_and_the_image_is_detached(self):
        def two(src):
            fixtures.make_app(src)
            fixtures.make_app(src, name="Other.app", identifier="com.example.other", sign=False)

        def linked(src):
            elsewhere = fixtures.make_app(self.dir, name="Elsewhere.app", sign=False)
            (src / "Facilitator.app").symlink_to(elsewhere)

        for build in (two, linked, lambda src: (src / "readme").write_text("no app")):
            image = self.image_of(build)
            with self.assertRaises(dl.AppMoveError):
                dl.copy_app_out(image, self.work)
            self.assertEqual(os.listdir(self.work), [])
            self.assertDetached()
            image.unlink()

    def test_a_link_to_applications_in_the_image_is_the_usual_image_and_is_not_copied(self):
        def usual(src):
            fixtures.make_app(src)
            (src / "Applications").symlink_to("/Applications")
        image = self.image_of(usual)
        out = dl.copy_app_out(image, self.work)
        self.assertEqual(sorted(os.listdir(self.work)), ["Facilitator.app"])
        dl.check_app(out, fixtures.pinned(self.app), "0.5.0", "arm64", True)

    def test_the_image_is_detached_after_a_refusal_in_the_middle_of_the_copy(self):
        real = subprocess.run

        def run(argv, *args, **kwargs):
            if argv[0] == "/usr/bin/ditto":
                raise OSError("the copy broke")
            return real(argv, *args, **kwargs)
        with mock.patch.object(dl.subprocess, "run", side_effect=run):
            with self.assertRaises(dl.AppMoveError):
                dl.copy_app_out(self.image, self.work)
        self.assertDetached()
        self.assertEqual(os.listdir(self.work), [])

    def test_an_app_the_finder_touched_is_copied_clean_so_the_strict_check_passes(self):
        def touched(src):
            fixtures.make_app(src, finder_info=True)
        image = self.image_of(touched)
        out = dl.copy_app_out(image, self.work)
        # the same bundle as the class's, signed alike but made again, so it is pinned by its own hash
        dl.check_app(out, fixtures.pinned(out), "0.5.0", "arm64", True)
        shown = subprocess.run(["/usr/bin/xattr", "-l", str(out)], capture_output=True, text=True).stdout
        self.assertNotIn("com.apple.FinderInfo", shown)

    def test_the_real_assessments_are_asked_for_only_without_the_stand_in(self):
        calls = []
        with mock.patch.object(dl, "assess", side_effect=lambda path, kind: calls.append(kind) or "accepted"):
            dl.check_image(self.image, self.requirement, True)
            dl.check_app(self.app, self.requirement, "0.5.0", "arm64", True)
            self.assertEqual(calls, [])
            dl.check_image(self.image, self.requirement, False)
            dl.check_app(self.app, self.requirement, "0.5.0", "arm64", False)
            self.assertEqual(calls, ["open", "exec"])
        with mock.patch.object(dl, "assess", return_value="rejected: source=Unnotarized Developer ID"):
            with self.assertRaises(dl.AppMoveError) as stopped:
                dl.check_image(self.image, self.requirement, False)
            self.assertEqual(stopped.exception.why, "signature")
            with self.assertRaises(dl.AppMoveError) as stopped:
                dl.check_app(self.app, self.requirement, "0.5.0", "arm64", False)
            self.assertEqual(stopped.exception.why, "signature")


# ---- putting the app in place -------------------------------------------------------

class Placing(Case):
    @classmethod
    def setUpClass(cls):
        cls.base = Path(os.path.realpath(tempfile.mkdtemp(prefix="app placing ")))
        cls.app = fixtures.make_app(cls.base)
        cls.requirement = fixtures.pinned(cls.app)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.base, ignore_errors=True)

    def setUp(self):
        super().setUp()
        self.first = self.dir / "Applications"
        self.second = self.dir / "Home" / "Applications"
        self.first.mkdir()

    def check(self, staged):
        dl.check_app(staged, self.requirement, "0.5.0", "arm64", True)

    def test_it_goes_into_the_first_folder_when_that_can_be_written(self):
        bundle = dl.place(self.app, [self.first, self.second], self.check)
        self.assertEqual(bundle, self.first / "Facilitator.app")
        self.assertEqual(os.listdir(self.first), ["Facilitator.app"])
        self.check(bundle)
        self.assertFalse(self.second.exists())

    def test_it_goes_into_the_second_when_the_first_cannot_be_written_and_makes_it(self):
        self.first.chmod(0o555)
        self.addCleanup(self.first.chmod, 0o755)
        bundle = dl.place(self.app, [self.first, self.second], self.check)
        self.assertEqual(bundle, self.second / "Facilitator.app")
        self.assertEqual(self.second.stat().st_mode & 0o777, 0o755)
        self.assertEqual(os.listdir(self.first), [])

    def test_a_first_folder_that_is_not_there_is_passed_over(self):
        shutil.rmtree(self.first)
        bundle = dl.place(self.app, [self.first, self.second], self.check)
        self.assertEqual(bundle, self.second / "Facilitator.app")
        self.assertFalse(self.first.exists())

    def test_an_app_already_there_is_never_replaced(self):
        mine = fixtures.make_app(self.first)
        before = fixtures.cdhash(mine)
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.place(self.app, [self.first, self.second], self.check)
        self.assertEqual(stopped.exception.why, "other-app")
        self.assertEqual(fixtures.cdhash(mine), before)
        self.assertEqual(os.listdir(self.first), ["Facilitator.app"])

    def test_an_empty_folder_of_that_name_is_not_replaced_either(self):
        (self.first / "Facilitator.app").mkdir()
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.place(self.app, [self.first, self.second], self.check)
        self.assertEqual(stopped.exception.why, "other-app")
        self.assertEqual(os.listdir(self.first / "Facilitator.app"), [])

    def test_a_failure_between_staging_and_the_rename_leaves_nothing_staged_and_the_target_absent(self):
        def bad(staged):
            self.assertTrue(staged.name.startswith(".Facilitator.app.installing-"))
            raise dl.AppMoveError("changed in the copy", "signature")
        with self.assertRaises(dl.AppMoveError):
            dl.place(self.app, [self.first, self.second], bad)
        self.assertEqual(os.listdir(self.first), [])
        with mock.patch.object(dl.os, "rename", side_effect=OSError(errno.EIO, "I/O error")):
            with self.assertRaises(dl.AppMoveError) as stopped:
                dl.place(self.app, [self.first, self.second], self.check)
        self.assertEqual(stopped.exception.why, "install")
        self.assertEqual(os.listdir(self.first), [])

    def test_something_that_appears_after_staging_is_not_renamed_over(self):
        def appears(staged):
            self.check(staged)
            (self.first / "Facilitator.app").mkdir()
        with self.assertRaises(dl.AppMoveError) as stopped:
            dl.place(self.app, [self.first, self.second], appears)
        self.assertEqual(stopped.exception.why, "other-app")
        self.assertEqual(sorted(os.listdir(self.first)), ["Facilitator.app"])

    def test_the_existing_app_is_ours_or_another_or_none(self):
        self.assertIsNone(dl.existing_app([self.first, self.second], self.requirement))
        shutil.copytree(self.app, self.first / "Facilitator.app", symlinks=True)
        self.assertEqual(dl.existing_app([self.first, self.second], self.requirement),
                         ("ours", self.first / "Facilitator.app"))
        # one that is not signed as ours is another app, whatever it says it is
        found = dl.existing_app([self.first, self.second], 'cdhash H"' + "0" * 40 + '"')
        self.assertEqual(found, ("other", self.first / "Facilitator.app"))
        # and one of another bundle ID
        shutil.rmtree(self.first / "Facilitator.app")
        self.second.mkdir(parents=True)
        other = fixtures.make_app(self.second, identifier="com.example.other")
        found = dl.existing_app([self.first, self.second], fixtures.pinned(other))
        self.assertEqual(found, ("other", self.second / "Facilitator.app"))
        # a link named Facilitator.app is another app too
        shutil.rmtree(self.second / "Facilitator.app")
        (self.second / "Facilitator.app").symlink_to(self.app)
        self.assertEqual(dl.existing_app([self.second], self.requirement)[0], "other")


# ---- the move is offered only when there is a download for this version and chip -----

class Offered(Case):
    """why_not_offered: None when the move is on offer, else a line for the log. The same lookup
    the download makes (find_asset), against the stand-in; never the real GitHub."""

    @classmethod
    def setUpClass(cls):
        cls.base = Path(os.path.realpath(tempfile.mkdtemp(prefix="app offered ")))
        cls.app = fixtures.make_app(cls.base)
        cls.requirement = fixtures.pinned(cls.app)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.base, ignore_errors=True)

    def setUp(self):
        super().setUp()
        self.clone = self.dir / "Clone"
        (self.clone / "app").mkdir(parents=True)
        (self.clone / "app" / "index.html").write_text('<span id="npversion">v0.5.0</span>')
        self.site = StandIn()
        self.addCleanup(self.site.close)
        self.apps = self.dir / "Applications"
        self.apps.mkdir()
        env = {"FACILITATOR_APP_SOURCE": self.site.source, "FACILITATOR_APP_TEST_REQUIREMENT": self.requirement,
               "FACILITATOR_APP_FOLDER": str(self.apps), "FACILITATOR_APP_PROFILE": str(self.dir / "Profile")}
        guard = mock.patch.dict(os.environ, env)
        guard.start()
        self.addCleanup(guard.stop)

    def on(self, chip):
        patch = mock.patch.object(dl, "chip", return_value=chip)
        patch.start()
        self.addCleanup(patch.stop)

    def test_a_release_with_this_chips_image_is_on_offer(self):
        self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": b"x", "Facilitator-0.5.0-intel.dmg": b"y"})
        for chip in ("arm64", "x64"):
            with mock.patch.object(dl, "chip", return_value=chip):
                self.assertIsNone(dl.why_not_offered(self.clone), chip)
        self.assertEqual(self.site.asked, ["/releases/tags/v0.5.0"] * 2, "the download's own request, nothing else")

    def test_a_release_without_this_chips_image_is_not(self):
        self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": b"x"})
        with mock.patch.object(dl, "chip", return_value="x64"):
            said = dl.why_not_offered(self.clone)
        self.assertIn("Facilitator-0.5.0-intel.dmg", said)
        self.site.routes.clear()
        self.site.release("0.5.0", {"Facilitator-0.5.0-intel.dmg": b"x"})
        with mock.patch.object(dl, "chip", return_value="arm64"):
            self.assertIn("Facilitator-0.5.0.dmg", dl.why_not_offered(self.clone))

    def test_no_release_or_one_for_another_version_is_not(self):
        self.on("arm64")
        self.assertIn("404", dl.why_not_offered(self.clone))
        self.site.release("0.4.9", {"Facilitator-0.4.9.dmg": b"x"})
        self.assertIsNotNone(dl.why_not_offered(self.clone))

    def test_an_answer_that_cannot_be_used_is_not(self):
        self.on("arm64")
        self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": b"x"}, digests=False)
        self.assertIsNotNone(dl.why_not_offered(self.clone))
        self.site.routes["/releases/tags/v0.5.0"] = (200, {}, b"<html>")
        self.assertIsNotNone(dl.why_not_offered(self.clone))

    def test_github_not_reachable_is_not_on_offer_and_raises_nothing(self):
        self.on("arm64")
        self.site.close()
        self.assertIn("could not be reached", dl.why_not_offered(self.clone))

    def test_a_board_whose_version_cannot_be_read_is_not_on_offer(self):
        self.on("arm64")
        (self.clone / "app" / "index.html").unlink()
        self.assertIn("version label", dl.why_not_offered(self.clone))

    def test_the_app_already_in_applications_is_on_offer_with_no_release_at_all(self):
        self.on("arm64")
        shutil.copytree(self.app, self.apps / "Facilitator.app", symlinks=True)
        self.assertIsNone(dl.why_not_offered(self.clone))
        self.assertEqual(self.site.asked, [], "nothing is downloaded, so nothing is asked")

    def test_another_app_of_that_name_does_not_make_an_offer_by_itself(self):
        self.on("arm64")
        (self.apps / "Facilitator.app").mkdir()
        self.assertIsNotNone(dl.why_not_offered(self.clone))


# ---- this Mac's chip is read in this process, and an unclear reading stops the move ---

class ThisMacsChip(Case):
    """chip() asks _sysctl_int for hw.optional.arm64: 1 is Apple silicon (also under Rosetta), 0 or no
    such name (ENOENT: an Intel Mac) is Intel, and anything else raises, so nothing is guessed."""

    def reading(self, **how):
        with mock.patch.object(dl, "_sysctl_int", **how) as asked:
            try:
                return dl.chip()
            finally:
                asked.assert_called_once_with("hw.optional.arm64")

    def test_a_value_of_one_is_apple_silicon(self):
        self.assertEqual(self.reading(return_value=1), "arm64")

    def test_a_value_of_zero_is_intel(self):
        self.assertEqual(self.reading(return_value=0), "x64")

    def test_no_such_name_is_intel(self):
        self.assertEqual(self.reading(side_effect=OSError(errno.ENOENT, "No such file or directory")), "x64")

    def test_any_other_errno_stops_the_move_with_why_other(self):
        for number in (errno.EAGAIN, errno.EMFILE, errno.ENOMEM, errno.EPERM, errno.EINVAL, errno.ENOSYS, errno.EINTR):
            with self.subTest(errno=errno.errorcode[number]):
                with self.assertRaises(dl.AppMoveError) as caught:
                    self.reading(side_effect=OSError(number, os.strerror(number)))
                self.assertEqual(caught.exception.why, "other")
                self.assertIn("chip could not be read", str(caught.exception))

    def test_a_value_that_is_neither_zero_nor_one_is_not_guessed(self):
        for value in (2, -1, 256):
            with self.subTest(value=value):
                with self.assertRaises(dl.AppMoveError) as caught:
                    self.reading(return_value=value)
                self.assertEqual(caught.exception.why, "other")

    def test_no_program_is_started_to_read_it(self):
        with mock.patch.object(subprocess, "run", side_effect=AssertionError("a program was started")), \
                mock.patch.object(subprocess, "Popen", side_effect=AssertionError("a program was started")):
            self.assertIn(dl.chip(), ("arm64", "x64"))

    def test_the_real_reading_on_this_mac_matches_sysctl(self):
        said = subprocess.run(["/usr/sbin/sysctl", "-n", "hw.optional.arm64"], capture_output=True, text=True)
        wanted = "arm64" if said.returncode == 0 and said.stdout.strip() == "1" else "x64"
        self.assertEqual(dl.chip(), wanted)
        if wanted == "arm64":
            self.assertEqual(dl._sysctl_int("hw.optional.arm64"), 1)
        with self.assertRaises(OSError) as caught:
            dl._sysctl_int("hw.optional.no_such_name_here")
        self.assertEqual(caught.exception.errno, errno.ENOENT)


class ChipStopsTheMove(Case):
    """A reading that fails ends the job failed with why other, before it asks the release site for
    anything, and the move is not on offer (never raised)."""

    def setUp(self):
        super().setUp()
        self.clone = self.dir / "Clone"
        (self.clone / "app").mkdir(parents=True)
        (self.clone / "data").mkdir()
        (self.clone / "app" / "index.html").write_text('<span id="npversion">v0.5.0</span>')
        self.site = StandIn()
        self.addCleanup(self.site.close)
        self.site.release("0.5.0", {"Facilitator-0.5.0.dmg": b"x", "Facilitator-0.5.0-intel.dmg": b"y"})
        self.apps = self.dir / "Applications"
        self.apps.mkdir()
        env = {"FACILITATOR_APP_SOURCE": self.site.source, "FACILITATOR_APP_TEST_REQUIREMENT": "anchor apple",
               "FACILITATOR_APP_FOLDER": str(self.apps), "FACILITATOR_APP_PROFILE": str(self.dir / "Profile")}
        guard = mock.patch.dict(os.environ, env)
        guard.start()
        self.addCleanup(guard.stop)

    def test_a_job_whose_reading_fails_ends_failed_with_other_and_asks_for_no_file(self):
        seen = []
        with mock.patch.object(dl, "_sysctl_int", side_effect=OSError(errno.EAGAIN, os.strerror(errno.EAGAIN))), \
                mock.patch.object(dl, "open_app", return_value=True) as opened:
            done = dl.run_job(self.clone, observe=seen.append)
        self.assertEqual((done["state"], done["why"]), ("failed", "other"))
        self.assertIn("chip could not be read", done["detail"])
        self.assertEqual(self.site.asked, [], "no release, no file: nothing is downloaded on a guess")
        self.assertEqual([(s["state"], s["stage"]) for s in seen], [("failed", None)])
        self.assertEqual(os.listdir(self.apps), [])
        self.assertFalse(opened.called)
        self.assertEqual(json.loads((self.clone / "data" / "app-move.json").read_text())["why"], "other")
        self.assertIn("other", dl.AUTOMATIC, "the board tries again by itself")

    def test_a_reading_that_fails_is_no_offer_and_raises_nothing(self):
        with mock.patch.object(dl, "_sysctl_int", side_effect=OSError(errno.EMFILE, os.strerror(errno.EMFILE))):
            said = dl.why_not_offered(self.clone)
        self.assertIn("chip could not be read", said)
        self.assertEqual(self.site.asked, [])


if __name__ == "__main__":
    unittest.main()
