"""The disk images a release publishes (.github/scripts/release_images.py), and the
release workflow's steps that use it. Nothing here reaches GitHub or runs a build:
the workflow's own gather and draft steps are run in a scratch folder, with a stand-in
for the gh command, and the board's download is asked by a stand-in release server on
127.0.0.1.

  the list     disk_image_chips in app/release-feed.json is the one place that names the kinds of
               Mac a release publishes (today Apple silicon and Intel); a list that is empty,
               repeats a kind or names one the feed cannot name is refused
  names        the name the job checks for is the name the board's download asks GitHub for,
               for each kind
  check        a listed kind with no versioned image, no fixed image or an empty one stops the
               run, naming each; taking Intel out of the list is all it takes for Intel's
               images to stop being required, gathered or uploaded
  the steps    the workflow's gather step makes both names of each listed image from a build's
               folders; its check step comes before any draft is made; the draft steps (a real
               release, a practice run) hand gh the files the check names and are never reached
               when one is missing

    python3 -m unittest tests/test_release_images.py
"""

import contextlib
import importlib.util
import io
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
ROOT = APP.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
from app_fixtures import StandIn  # noqa: E402
import app_download as dl  # noqa: E402

SCRIPT = ROOT / ".github" / "scripts" / "release_images.py"
WORKFLOW = ROOT / ".github" / "workflows" / "release.yml"
spec = importlib.util.spec_from_file_location("release_images_under_test", SCRIPT)
ri = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ri)

VERSION = "0.5.20"
APPLE = ("Facilitator-%s.dmg" % VERSION, "Facilitator.dmg")
INTEL = ("Facilitator-%s-intel.dmg" % VERSION, "Facilitator-intel.dmg")


def run_cli(*argv):
    """(exit code, stdout, stderr) of the script's own main with those arguments."""
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = ri.main(list(argv))
    return code, out.getvalue(), err.getvalue()


class Case(unittest.TestCase):
    def setUp(self):
        self.dir = Path(os.path.realpath(tempfile.mkdtemp(prefix="release images ")))
        self.addCleanup(shutil.rmtree, self.dir, True)

    def feed_without(self, *chips):
        """A copy of the real feed with its disk_image_chips as given, for --feed."""
        settings = json.loads((APP / "release-feed.json").read_text())
        settings["disk_image_chips"] = list(chips)
        path = self.dir / "feed.json"
        path.write_text(json.dumps(settings))
        return str(path)

    def images(self, *names, folder=None):
        """A folder holding each named file with a few bytes in it."""
        folder = Path(folder or self.dir / "disk-images")
        folder.mkdir(parents=True, exist_ok=True)
        for name in names:
            (folder / name).write_bytes(b"disk image")
        return folder


class TheList(Case):
    def test_the_feed_names_both_kinds_today_and_the_script_prints_them(self):
        feed = json.loads((APP / "release-feed.json").read_text())
        self.assertEqual(feed["disk_image_chips"], ["arm64", "x64"])
        self.assertEqual(run_cli("chips"), (0, "arm64\nx64\n", ""))

    def test_a_list_that_is_empty_repeats_a_kind_or_names_one_the_feed_cannot_name_is_refused(self):
        real = json.loads((APP / "release-feed.json").read_text())
        for bad in ([], ["arm64", "arm64"], ["arm"], ["arm64", "ppc"], "arm64", None):
            with self.assertRaises(dl.AppMoveError, msg=repr(bad)):
                dl.release_chips({**real, "disk_image_chips": bad})
        with self.assertRaises(dl.AppMoveError):
            dl.release_chips({k: v for k, v in real.items() if k != "disk_image_chips"})
        with self.assertRaises(dl.AppMoveError):
            dl.release_chips({**real, "suffixes": {"arm64": ""}})   # x64 listed, but no name for its image
        for bad in ([], ["arm64", "arm64"], ["ppc"]):
            code, out, err = run_cli("chips", "--feed", self.feed_without(*bad))
            self.assertEqual((code, out), (1, ""), bad)
            self.assertIn("::error::", err)

    def test_taking_intel_out_of_the_list_is_the_one_line_that_drops_it(self):
        self.assertEqual(run_cli("chips", "--feed", self.feed_without("arm64"))[1], "arm64\n")


class Names(Case):
    def test_the_name_the_job_checks_for_is_the_name_the_boards_download_asks_for(self):
        site = StandIn()
        self.addCleanup(site.close)
        guard = mock.patch.dict(os.environ, {"FACILITATOR_APP_SOURCE": site.source})
        guard.start()
        self.addCleanup(guard.stop)
        code, listed, _ = run_cli("files", "--version", VERSION, "--dir", str(self.images(*APPLE, *INTEL)))
        self.assertEqual(code, 0)
        uploaded = [Path(line).name for line in listed.splitlines()]
        self.assertEqual(uploaded, [APPLE[0], APPLE[1], INTEL[0], INTEL[1]])
        # a release holding exactly what the job uploads is one the board finds its image in, for each kind
        site.release(VERSION, {name: b"the image of " + name.encode() for name in uploaded})
        self.assertEqual(dl.find_asset(VERSION, "arm64")["name"], APPLE[0])
        self.assertEqual(dl.find_asset(VERSION, "x64")["name"], INTEL[0])

    def test_the_fixed_names_are_the_ones_the_readmes_latest_links_use(self):
        self.assertEqual([dl.fixed_image_name(chip) for chip in ("arm64", "x64")], ["Facilitator.dmg", "Facilitator-intel.dmg"])
        self.assertEqual(dl.image_name("0.5.0", "x64"), "Facilitator-0.5.0-intel.dmg")


class Check(Case):
    def test_every_listed_kind_with_both_images_passes(self):
        folder = self.images(*APPLE, *INTEL)
        code, out, err = run_cli("check", "--version", VERSION, "--dir", str(folder))
        self.assertEqual((code, err), (0, ""))
        self.assertIn("arm64, x64", out)

    def test_a_listed_kind_missing_either_image_stops_the_run_and_the_stop_names_it(self):
        for gone, chip in ((INTEL[0], "x64"), (INTEL[1], "x64"), (APPLE[0], "arm64"), (APPLE[1], "arm64")):
            shutil.rmtree(self.dir / "disk-images", ignore_errors=True)
            folder = self.images(*[n for n in APPLE + INTEL if n != gone])
            code, out, err = run_cli("check", "--version", VERSION, "--dir", str(folder))
            self.assertEqual(code, 1, gone)
            self.assertIn(gone, err)
            self.assertIn(chip, err)
            self.assertEqual(out, "")
            # and `files` hands gh nothing
            code, out, _ = run_cli("files", "--version", VERSION, "--dir", str(folder))
            self.assertEqual((code, out), (1, ""), gone)

    def test_every_missing_file_is_named_and_an_empty_one_counts_as_missing(self):
        folder = self.images(APPLE[0])
        (folder / APPLE[1]).write_bytes(b"")
        code, _, err = run_cli("check", "--version", VERSION, "--dir", str(folder))
        self.assertEqual(code, 1)
        for name in (APPLE[1], INTEL[0], INTEL[1]):
            self.assertIn(name, err)
        self.assertNotIn(APPLE[0] + " (", err)

    def test_an_image_of_another_version_does_not_stand_in(self):
        folder = self.images(*APPLE, "Facilitator-0.5.19-intel.dmg", INTEL[1])
        code, _, err = run_cli("check", "--version", VERSION, "--dir", str(folder))
        self.assertEqual(code, 1)
        self.assertIn(INTEL[0], err)

    def test_with_intel_out_of_the_list_only_the_apple_images_are_required_and_uploaded(self):
        feed = self.feed_without("arm64")
        folder = self.images(*APPLE)
        self.assertEqual(run_cli("check", "--version", VERSION, "--dir", str(folder), "--feed", feed)[0], 0)
        code, out, _ = run_cli("files", "--version", VERSION, "--dir", str(folder), "--feed", feed)
        self.assertEqual([Path(line).name for line in out.splitlines()], list(APPLE))
        # and the Apple images are still required
        shutil.rmtree(folder)
        code, _, err = run_cli("check", "--version", VERSION, "--dir", str(self.images(*INTEL)), "--feed", feed)
        self.assertEqual(code, 1)
        self.assertIn(APPLE[0], err)

    def test_a_version_that_is_not_a_release_version_is_refused(self):
        folder = self.images(*APPLE, *INTEL)
        for bad in ("", "0.5", "v0.5.20", "0.5.20-beta"):
            self.assertEqual(run_cli("check", "--version", bad, "--dir", str(folder))[0], 1, bad)


class Gather(Case):
    def build(self, *chips, version=VERSION):
        """desktop/electron/out as a build leaves it: dist-<chip>/ with that kind's versioned image."""
        out = self.dir / "out"
        for chip in chips:
            folder = out / ("dist-" + chip)
            folder.mkdir(parents=True)
            (folder / dl.image_name(version, chip)).write_bytes(("the image of " + chip).encode())
        return out

    def test_each_listed_image_is_copied_under_its_versioned_and_its_fixed_name(self):
        out = self.build("arm64", "x64")
        code, said, err = run_cli("gather", "--version", VERSION, "--dist", str(out), "--out", str(self.dir / "files"))
        self.assertEqual((code, err), (0, ""))
        files = self.dir / "files"
        self.assertEqual(sorted(p.name for p in files.iterdir()), sorted(APPLE + INTEL))
        for name in APPLE:
            self.assertEqual((files / name).read_bytes(), b"the image of arm64")
        for name in INTEL:
            self.assertEqual((files / name).read_bytes(), b"the image of x64")

    def test_a_build_with_no_image_for_a_listed_kind_stops_the_run(self):
        out = self.build("arm64")
        code, _, err = run_cli("gather", "--version", VERSION, "--dist", str(out), "--out", str(self.dir / "files"))
        self.assertEqual(code, 1)
        self.assertIn(INTEL[0], err)
        self.assertIn("x64", err)

    def test_with_intel_out_of_the_list_a_build_without_intel_gathers(self):
        out = self.build("arm64")
        code, _, _ = run_cli("gather", "--version", VERSION, "--dist", str(out), "--out", str(self.dir / "files"),
                             "--feed", self.feed_without("arm64"))
        self.assertEqual(code, 0)
        self.assertEqual(sorted(p.name for p in (self.dir / "files").iterdir()), sorted(APPLE))


def steps():
    """{name: text} of the release workflow's steps (each starts at a line of six spaces, a dash and
    `name: `), and the order they come in."""
    blocks = re.split(r"^      - name: ", WORKFLOW.read_text(), flags=re.M)[1:]
    found = {}
    for block in blocks:
        name, _, rest = block.partition("\n")
        found.setdefault(name.strip(), rest)
    return found


def script_of(step):
    """The text of a step's `run: |` block, de-indented."""
    lines, taking = [], False
    for line in step.split("\n"):
        if not taking:
            one = re.match(r"^        run: (\S.*)$", line)
            if one and one.group(1) != "|":
                return one.group(1)
            if re.match(r"^        run: \|\s*$", line):
                taking = True
            continue
        if line.strip() and not line.startswith(" " * 10):
            break
        lines.append(line[10:])
    return "\n".join(lines)


class TheWorkflow(Case):
    GATHER = "Gather the files"
    CHECK = "Check every listed kind of Mac has its disk images"
    STAGING = "Staging draft for the update files"
    REAL = "Draft release for the tag, with the disk images"
    PRACTICE = "Practice run, a draft with the disk images"

    def test_the_check_comes_after_the_gather_and_before_any_draft_is_made(self):
        names = list(steps())
        for name in (self.GATHER, self.CHECK, self.STAGING, self.REAL, self.PRACTICE):
            self.assertIn(name, names)
        self.assertLess(names.index(self.GATHER), names.index(self.CHECK))
        for later in (self.STAGING, self.REAL, self.PRACTICE):
            self.assertLess(names.index(self.CHECK), names.index(later), later)
        self.assertIn('release_images.py check --version "$VERSION" --dir files/disk-images', steps()[self.CHECK])

    def test_the_workflow_names_no_disk_image_itself(self):
        code = "\n".join(line for line in WORKFLOW.read_text().split("\n") if not line.lstrip().startswith("#"))
        self.assertNotRegex(code, r"Facilitator(-\$VERSION)?(-intel)?\.dmg", "a disk image is named in the workflow")

    def scratch(self):
        """A folder to run a step in: .github linked to this checkout's, and a gh that writes down what it is
        asked and does nothing else."""
        work = self.dir / "work"
        work.mkdir()
        os.symlink(str(ROOT / ".github"), str(work / ".github"))
        bin_dir = self.dir / "bin"
        bin_dir.mkdir()
        record = self.dir / "gh-asked.txt"
        gh = bin_dir / "gh"
        gh.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "' + str(record) + '"\n')
        gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
        return work, bin_dir, record

    def run_step(self, name, work, bin_dir, **env):
        script = script_of(steps()[name])
        self.assertTrue(script, name)
        self.assertNotIn("${{", script, "the step reads a workflow expression, which a local run cannot fill")
        full = {**os.environ, "PATH": str(bin_dir) + os.pathsep + os.environ["PATH"], "VERSION": VERSION, **env}
        return subprocess.run(["/bin/bash", "-c", script], cwd=str(work), env=full, capture_output=True, text=True)

    def test_the_gather_step_makes_both_names_of_each_listed_image_and_the_update_files(self):
        work, bin_dir, _ = self.scratch()
        for chip in ("arm64", "x64"):
            folder = work / "desktop" / "electron" / "out" / ("dist-" + chip)
            folder.mkdir(parents=True)
            (folder / dl.image_name(VERSION, chip)).write_bytes(b"image " + chip.encode())
            (folder / ("Facilitator-darwin-%s.zip" % chip)).write_bytes(b"zip")
            (folder / ("Facilitator-darwin-%s.json" % chip)).write_bytes(b"{}")
        output = self.dir / "github-output.txt"
        done = self.run_step(self.GATHER, work, bin_dir, GITHUB_OUTPUT=str(output))
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
        self.assertEqual(sorted(p.name for p in (work / "files" / "disk-images").iterdir()), sorted(APPLE + INTEL))
        self.assertEqual((work / "files" / "disk-images" / "Facilitator-intel.dmg").read_bytes(), b"image x64")
        self.assertEqual(sorted(p.name for p in (work / "files" / "updates").iterdir()),
                         ["Facilitator-darwin-arm64.json", "Facilitator-darwin-arm64.zip", "Facilitator-darwin-x64.json",
                          "Facilitator-darwin-x64.zip", "SHA256SUMS"])

    def test_the_gather_step_stops_on_a_build_with_no_intel_image(self):
        work, bin_dir, _ = self.scratch()
        for chip in ("arm64", "x64"):
            folder = work / "desktop" / "electron" / "out" / ("dist-" + chip)
            folder.mkdir(parents=True)
            (folder / ("Facilitator-darwin-%s.zip" % chip)).write_bytes(b"zip")
            (folder / ("Facilitator-darwin-%s.json" % chip)).write_bytes(b"{}")
        (work / "desktop" / "electron" / "out" / "dist-arm64" / dl.image_name(VERSION, "arm64")).write_bytes(b"image")
        done = self.run_step(self.GATHER, work, bin_dir, GITHUB_OUTPUT=str(self.dir / "github-output.txt"))
        self.assertNotEqual(done.returncode, 0)
        self.assertIn(INTEL[0], done.stderr)

    def test_the_check_step_fails_on_a_missing_listed_image_and_passes_on_a_whole_set(self):
        work, bin_dir, _ = self.scratch()
        folder = work / "files" / "disk-images"
        self.images(*APPLE, *INTEL, folder=folder)
        self.assertEqual(self.run_step(self.CHECK, work, bin_dir).returncode, 0)
        (folder / INTEL[0]).unlink()
        done = self.run_step(self.CHECK, work, bin_dir)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn(INTEL[0], done.stderr)

    def test_the_draft_steps_hand_gh_the_files_the_check_names_and_nothing_when_one_is_missing(self):
        for name, first in ((self.REAL, "release create v%s --draft" % VERSION), (self.PRACTICE, "release create practice-%s-run7 --draft" % VERSION)):
            with self.subTest(name):
                shutil.rmtree(self.dir, ignore_errors=True)
                self.dir.mkdir()
                work, bin_dir, record = self.scratch()
                folder = work / "files" / "disk-images"
                self.images(*APPLE, *INTEL, folder=folder)
                env = {"GITHUB_REF_NAME": "v" + VERSION, "GITHUB_RUN_NUMBER": "7", "GITHUB_SHA": "abc",
                       "GITHUB_STEP_SUMMARY": str(self.dir / "summary.md"), "GITHUB_SERVER_URL": "https://github.com",
                       "GITHUB_REPOSITORY": "AsteroidHunter/facilitator"}
                done = self.run_step(name, work, bin_dir, **env)
                self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
                asked = record.read_text()
                self.assertTrue(asked.startswith(first), asked)
                for image in APPLE + INTEL:
                    self.assertIn("files/disk-images/" + image, asked)
                # Intel's versioned image gone: gh is never asked, and the step fails
                record.unlink()
                (folder / INTEL[0]).unlink()
                done = self.run_step(name, work, bin_dir, **env)
                self.assertNotEqual(done.returncode, 0)
                self.assertFalse(record.exists(), "gh was asked to make a release with an image missing")
                self.assertIn(INTEL[0], done.stderr)


if __name__ == "__main__":
    unittest.main()
