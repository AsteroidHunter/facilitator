#!/usr/bin/env python3
"""The disk images a release publishes, for the release workflow: which kinds of Mac
they are for, gathering them under their two names each, and the check that every
listed kind has its images before anything is drafted.

    release_images.py chips                                          one kind per line
    release_images.py gather --version V --dist FOLDER --out FOLDER  build output to upload names
    release_images.py check  --version V --dir FOLDER                refuses a missing image
    release_images.py files  --version V --dir FOLDER                the paths to upload, after the check

The kinds of Mac are the one list disk_image_chips in app/release-feed.json (today
arm64, Apple silicon, and x64, Intel). Dropping a kind is removing it from that
list. The names come from app/app_download.py (image_name, fixed_image_name), the
code the board's own download looks for the image with, so what is checked here is
what a board will ask GitHub for. Each kind has two files: the versioned image
(Facilitator-0.5.0.dmg), which the board downloads, and the fixed one
(Facilitator.dmg), which the README's .../releases/latest/download/<name> links need.

Standard library and the app's own app_download.py, which is the same on any Python
the runner has. The folder layout of a build is desktop/electron/out/dist-<chip>/.
"""

import argparse
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "app"))
import app_download  # noqa: E402


class Stop(Exception):
    pass


def settings_of(feed_path):
    """The feed's own settings: app/release-feed.json, or the file a test names."""
    if feed_path is None:
        return app_download.feed()
    try:
        found = json.loads(Path(feed_path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        found = None
    if not isinstance(found, dict):
        raise Stop("%s could not be read" % feed_path)
    return found


def chips(settings):
    try:
        return app_download.release_chips(settings)
    except app_download.AppMoveError as problem:
        raise Stop(str(problem))


def names(version, settings):
    """[(chip, versioned name, fixed name)] for each listed kind of Mac."""
    found = []
    for chip in chips(settings):
        try:
            found.append((chip, app_download.image_name(version, chip, settings), app_download.fixed_image_name(chip, settings)))
        except (KeyError, AttributeError, TypeError, IndexError, ValueError):
            raise Stop("the release feed cannot name the disk images of %s" % chip)
    return found


def gather(version, dist, out, settings):
    """Each listed kind's image copied from the build's dist-<chip> folder into out under its
    versioned name and its fixed name. A build output that is not there is a stop."""
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    for chip, versioned, fixed in names(version, settings):
        built = Path(dist) / ("dist-" + chip) / versioned
        if not built.is_file():
            raise Stop("the build of %s made no %s (looked in %s)" % (chip, versioned, built.parent))
        shutil.copyfile(str(built), str(out / versioned))
        shutil.copyfile(str(built), str(out / fixed))


def check(version, folder, settings):
    """Every listed kind has its versioned image and its fixed one in folder, each with bytes in
    it. Returns the paths, versioned first for each kind. A stop names every file that is missing."""
    folder = Path(folder)
    wanted, missing = [], []
    for chip, versioned, fixed in names(version, settings):
        for kind, name in (("versioned", versioned), ("fixed", fixed)):
            path = folder / name
            wanted.append(path)
            if not path.is_file():
                missing.append("%s (%s image for %s)" % (name, kind, chip))
            elif path.stat().st_size == 0:
                missing.append("%s (%s image for %s, which is empty)" % (name, kind, chip))
    if missing:
        raise Stop("the release would be missing: " + "; ".join(missing))
    return wanted


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("command", choices=("chips", "gather", "check", "files"))
    parser.add_argument("--version")
    parser.add_argument("--dist")
    parser.add_argument("--out")
    parser.add_argument("--dir")
    parser.add_argument("--feed", help="a release feed file other than app/release-feed.json, for a test")
    given = parser.parse_args(argv)
    try:
        settings = settings_of(given.feed)
        if given.command == "chips":
            print("\n".join(chips(settings)))
            return 0
        if not given.version or not app_download.VERSION.fullmatch(given.version):
            raise Stop("--version must be MAJOR.MINOR.PATCH")
        if given.command == "gather":
            if not given.dist or not given.out:
                raise Stop("gather needs --dist and --out")
            gather(given.version, given.dist, given.out, settings)
            print("gathered:", ", ".join(path.name for path in check(given.version, given.out, settings)))
            return 0
        if not given.dir:
            raise Stop("%s needs --dir" % given.command)
        found = check(given.version, given.dir, settings)
        if given.command == "check":
            print("every listed kind of Mac has its disk images: " + ", ".join(chips(settings)))
        else:
            print("\n".join(str(path) for path in found))
        return 0
    except Stop as problem:
        print("::error::%s" % problem, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
