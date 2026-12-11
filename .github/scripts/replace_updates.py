#!/usr/bin/env python3
"""Replace the four files the Facilitator app reads to update itself, on the
GitHub release tagged `updates`, without a moment in which an installed app
reads an update file that points at a zip that is missing or is the wrong one.

    replace_updates.py --repo ACCOUNT/NAME --dir FOLDER --sums FILE \
        --zip NAME [--zip NAME] --feed NAME [--feed NAME]

FOLDER holds the files; FILE is the build's own SHA-256 list ("<hash>  <name>"
per line, what `shasum -a 256` writes). GitHub deletes a same-named file before
an upload and gives its address a 404 until the new one lands, so each file is
uploaded under a temporary name, checked, and only then put in its old one's
place:

  1. every file is checked against the list, and each feed against its zip:
     the feed's address must be this release's address for the zip it pairs
     with (Facilitator-darwin-arm64.json with Facilitator-darwin-arm64.zip);
  2. the zips, together: each uploaded as NAME.new.zip, downloaded from its public
     address and compared with the list, then the old zip is deleted and the new
     one renamed into its name at once, then downloaded under that name and
     compared again;
  3. only after every zip is in place and checked, the feeds, together, the same way.

Nothing asks a public address before the swap, except to see that a file whose
GitHub digest already is the build's is served there too: GitHub's API tells what
the release holds (its digest of each file), and the old copy kept to put back
is downloaded by its asset id. An address asked before its file exists goes on
answering 404 afterwards, so asking it first only made the later check wait.

GitHub keeps the answer a download address gave and gives it again for a while,
whatever happens to the file: a 404 for about a minute, a file's link for about
two. An address asked for before its file exists goes on answering 404 for up to a
minute after the file is renamed into it (so none is asked early: the only look
before the swap is at the start of a run, for a file a stopped run already put in
place, and only when GitHub's digest says it holds the build's file), and a
replaced file's address can go on
sending the old file's link for up to two. So each comparison asks the public
address again for up to five minutes, and passes only when the address
installed apps read serves the build's bytes.

Any failure stops there and leaves the feeds as they were. Running it again
with the same files from any halfway state finishes the swap: a file that GitHub
holds with the build's digest and whose public address serves the build's bytes is
skipped, a temporary file left by a stopped run is cleared. It does nothing
when it is not run by a push to a tag (GITHUB_EVENT_NAME), so a practice run
cannot reach the release the installed apps read. The gh command does the
talking (GH names another one); nothing is printed but file names.
"""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

UPDATE_TAG = "updates"
# GitHub gives a download address's last answer again for up to two minutes (above):
# asked 21 times, 15 seconds apart, an address has five minutes to serve the file
FETCH_TRIES = 21
FETCH_WAIT = 15
RENAME_TRIES = 3
RENAME_WAIT = 3


class Stop(Exception):
    """A reason to stop, said in one line."""


def temporary(name):
    """Facilitator-darwin-arm64.zip becomes Facilitator-darwin-arm64.new.zip (the
    extension is kept, so the file is served with the type its name says)."""
    stem, dot, ext = name.rpartition(".")
    return f"{stem}.new.{ext}" if dot else f"{name}.new"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def read_sums(file):
    sums = {}
    for line in Path(file).read_text().splitlines():
        if line.strip():
            digest, _, name = line.strip().partition(" ")
            sums[name.strip().lstrip("*")] = digest
    return sums


class Hub:
    """What the job does on GitHub, through the gh command."""

    def __init__(self, repo, gh=None):
        self.repo = repo
        self.gh = gh or os.environ.get("GH") or shutil.which("gh") or "gh"

    def _run(self, *args, check=True):
        done = subprocess.run([self.gh, *args], capture_output=True, text=True)
        if check and done.returncode != 0:
            raise Stop(f"gh {args[0]} {args[1] if len(args) > 1 else ''} failed: {done.stderr.strip()[-300:]}")
        return done

    def release(self):
        done = self._run("api", f"repos/{self.repo}/releases/tags/{UPDATE_TAG}", check=False)
        if done.returncode == 0:
            return json.loads(done.stdout)
        if "Not Found" in done.stderr or "404" in done.stderr:
            return None
        raise Stop(f"the release tagged {UPDATE_TAG} could not be read: {done.stderr.strip()[-300:]}")

    def create(self):
        # No target_commitish on purpose: GitHub refuses the job's own token a release whose named
        # commit changes workflow files against the default branch. With none named it checks the
        # default branch's head. The app reads this release's files by address, so its commit
        # does not matter.
        self._run("api", "-X", "POST", f"repos/{self.repo}/releases", "-f", f"tag_name={UPDATE_TAG}",
                  "-f", f"name={UPDATE_TAG}", "-f", "body=",
                  "-F", "draft=false", "-F", "prerelease=true", "-f", "make_latest=false")

    def upload(self, path):
        self._run("release", "upload", UPDATE_TAG, str(path), "--repo", self.repo, "--clobber")

    def delete(self, asset_id):
        self._run("api", "-X", "DELETE", f"repos/{self.repo}/releases/assets/{asset_id}")

    def rename(self, asset_id, name):
        self._run("api", "-X", "PATCH", f"repos/{self.repo}/releases/assets/{asset_id}", "-f", f"name={name}")

    def fetch(self, url):
        with urllib.request.urlopen(url, timeout=120) as got:
            return got.read()

    def download(self, asset_id):
        """The bytes of a file the release holds, by its asset id (the API, not the public address)."""
        done = subprocess.run([self.gh, "api", "-H", "Accept: application/octet-stream",
                               f"repos/{self.repo}/releases/assets/{asset_id}"], capture_output=True)
        if done.returncode != 0:
            raise Stop(f"gh api failed: {done.stderr.decode(errors='replace').strip()[-300:]}")
        return done.stdout


def address(repo, name):
    return f"https://github.com/{repo}/releases/download/{UPDATE_TAG}/{name}"


def prepare(repo, folder, sums, zips, feeds):
    """Everything checked before anything is uploaded."""
    for name in zips + feeds:
        file = Path(folder) / name
        if not file.is_file():
            raise Stop(f"{name} is not in {folder}")
        if name not in sums:
            raise Stop(f"{name} is not in the build's list of hashes")
        if sha256(file.read_bytes()) != sums[name]:
            raise Stop(f"{name} is not the file the build made (its SHA-256 differs from the list)")
    for feed in feeds:
        zipname = feed.rsplit(".", 1)[0] + ".zip"
        if zipname not in zips:
            raise Stop(f"{feed} has no zip to go with it among the zips given")
        try:
            body = json.loads((Path(folder) / feed).read_text())
            urls = [entry["updateTo"]["url"] for entry in body["releases"]]
        except (ValueError, KeyError, TypeError):
            raise Stop(f"{feed} is not an update file in the form the app reads")
        if urls != [address(repo, zipname)]:
            raise Stop(f"{feed} does not point at {address(repo, zipname)}")


def put_in_place(hub, repo, folder, name, sums, sleep):
    """One file: uploaded under a temporary name and checked there, then the old
    one deleted and the new one renamed into its place at once, then checked."""
    temp = temporary(name)
    release = hub.release()
    held = next((asset for asset in release["assets"] if asset["name"] == name), None)
    if held is not None and str(held.get("digest") or "").lower() == f"sha256:{sums[name]}":
        # GitHub holds the build's file under this name already (a run that stopped halfway
        # did this one); the address is asked only now, when it has its file, and a file
        # it does not serve yet is swapped again
        try:
            if sha256(hub.fetch(address(repo, name))) == sums[name]:
                print(f"already in place: {name}")
                return
        except Exception:
            pass
    for asset in release["assets"]:
        if asset["name"] == temp:       # left by a run that stopped
            hub.delete(asset["id"])
    with tempfile.TemporaryDirectory() as scratch:
        staged = Path(scratch) / temp
        shutil.copyfile(Path(folder) / name, staged)
        hub.upload(staged)
    listing = hub.release()["assets"]
    assets = {asset["name"]: asset["id"] for asset in listing}
    digests = {asset["name"]: str(asset.get("digest") or "").lower() for asset in listing}
    if temp not in assets:
        raise Stop(f"{temp} did not arrive on the release")
    try:
        check(hub, repo, temp, sums[name], sleep)
    except Stop:
        hub.delete(assets[temp])
        raise
    before = None
    if name in assets:
        try:
            before = hub.download(assets[name])     # kept, to put back if the swap cannot finish
        except Exception:
            before = None
        # kept only when it is the very file GitHub's listing gave a digest for: a copy
        # that differs, or whose digest the listing did not give, is never put back
        if before is not None and digests.get(name) != f"sha256:{sha256(before)}":
            before = None
        hub.delete(assets[name])
    renamed = False
    for attempt in range(RENAME_TRIES):
        try:
            hub.rename(assets[temp], name)
            renamed = True
            break
        except Exception:
            if attempt + 1 < RENAME_TRIES:
                sleep(RENAME_WAIT)
    if not renamed:
        # the address has no file now: put one there at once, so every address
        # still answers. the new file first; the old one if that fails too
        put = put_back(hub, folder, name, before)
        try:
            hub.delete(next(a["id"] for a in hub.release()["assets"] if a["name"] == temp))
        except Exception:
            pass
        if put != "new":
            raise Stop(f"{name} could not be renamed into place; "
                       + ("the previous file was put back" if put else "nothing could be put back"))
    check(hub, repo, name, sums[name], sleep)


def put_back(hub, folder, name, before):
    """Upload a file under its final name when the rename failed: the new one,
    else the one that was there. Returns "new", "previous" or None."""
    for data, which in ((Path(folder) / name).read_bytes(), "new"), (before, "previous"):
        if data is None:
            continue
        try:
            with tempfile.TemporaryDirectory() as scratch:
                (Path(scratch) / name).write_bytes(data)
                hub.upload(Path(scratch) / name)
            return which
        except Exception:
            continue
    return None


def check(hub, repo, name, want, sleep):
    for attempt in range(FETCH_TRIES):
        try:
            if sha256(hub.fetch(address(repo, name))) == want:
                return
            problem = "its bytes differ from the build's"
        except Exception as error:      # a 404 while the address settles, or a dropped connection
            code = getattr(error, "code", None)
            problem = f"it could not be downloaded ({type(error).__name__}{f' {code}' if code else ''})"
        if attempt + 1 < FETCH_TRIES:
            sleep(FETCH_WAIT)
    raise Stop(f"{name} on the release is not what the build made: {problem}")


def run(repo, folder, sums_file, zips, feeds, hub=None, event=None, sleep=time.sleep):
    event = os.environ.get("GITHUB_EVENT_NAME", "") if event is None else event
    if event != "push":
        raise Stop(f"refusing to touch the release tagged {UPDATE_TAG}: this is not a push to a tag ({event or 'no event'})")
    hub = hub or Hub(repo)
    sums = read_sums(sums_file)
    prepare(repo, folder, sums, zips, feeds)
    release = hub.release()
    if release is None:
        hub.create()
        release = hub.release()
    if release is None or release.get("draft") or not release.get("prerelease"):
        raise Stop(f"the release tagged {UPDATE_TAG} must exist as a published pre-release")
    # the zips together, and only when every one is in place and checked, the feeds together
    put_all(hub, repo, folder, zips, sums, sleep)
    put_all(hub, repo, folder, feeds, sums, sleep)


def put_all(hub, repo, folder, names, sums, sleep):
    """Each file of a group put in place at the same time, one thread for each. The
    group is waited for whole, so a file that fails never leaves another one halfway;
    then the first failure, in the order of the names, is raised."""
    lock = threading.Lock()

    def one(name):
        put_in_place(hub, repo, folder, name, sums, sleep)
        with lock:
            print(f"in place: {name}")

    if not names:
        return
    with ThreadPoolExecutor(max_workers=len(names)) as pool:
        jobs = [pool.submit(one, name) for name in names]
    for job in jobs:
        job.result()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--repo", required=True)
    parser.add_argument("--dir", required=True)
    parser.add_argument("--sums", required=True)
    parser.add_argument("--zip", action="append", default=[])
    parser.add_argument("--feed", action="append", default=[])
    args = parser.parse_args(argv)
    try:
        run(args.repo, args.dir, args.sums, args.zip, args.feed)
    except Stop as stop:
        print(f"::error::{stop}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
