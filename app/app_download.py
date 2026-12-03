"""Downloading the Facilitator Mac app, checking it, putting it in Applications and
opening it, for a Chrome-version board (a cloned folder) that moves into the app.

`facilitator _app-move` (the job; `run_job` below) is one run of this for one
cloned folder, started by the board or by `facilitator update` and
`facilitator app install`. Standard library only, and Python 3.9 compatible, like
app_move.py: the facilitator command runs this on whichever python3 macOS offers.

What is checked, and in what order, before anything of the download is run:

  1. which file: GitHub's answer for the release tagged v<version> names the
     disk image for this Mac's chip, with its size and its SHA-256 (its digest)
  2. the download, into a private folder, its size and SHA-256 counted as it
     comes and compared with that answer; redirects only to https on GitHub's
     own hosts; refused once it passes the size, or after STALL_SECONDS with no
     bytes
  3. the disk image's signature, before it is opened (codesign with the
     requirement for the publisher's Developer ID, then Gatekeeper's own assessment)
  4. the app copied out of the image (hdiutil attach, ditto, hdiutil detach;
     nothing in the image is run), then its signature, its bundle ID, its
     version and its chip
  5. staged under a hidden name in Applications, the same check again, then
     renamed into place, only where nothing of that name is

Why it says what it says is one word (AppMoveError.why): network, server,
checksum, disk, signature, install, other-app, holds-board, open, closed, move or
other. The words a person reads for each are the page's (card-logic.ts) and the
terminal's (facilitator, APP_WHY).

Test stand-in: FACILITATOR_APP_SOURCE names an http address on this Mac
(127.0.0.1 or localhost, with a port; anything else is ignored). Only beside it
are these read: FACILITATOR_APP_TEST_REQUIREMENT (the requirement text for both
the image and the app, in place of the real one), FACILITATOR_APP_FOLDER (the one
Applications folder), FACILITATOR_APP_PROFILE (the folder holding the app's
board folder and the note), FACILITATOR_APP_OPEN (a program that opens a bundle,
in place of /usr/bin/open). With the stand-in the two spctl assessments are not
asked, since an ad hoc fixture is not notarized.
"""
import ctypes
import errno
import fcntl
import json
import os
import plistlib
import re
import shutil
import socket
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

import app_move
import data_folder

try:
    import uno
except ImportError:
    uno = None

HERE = Path(__file__).resolve().parent
BUNDLE_ID = "com.theonetrueakash.facilitator"
APP_NAME = "Facilitator.app"
EXECUTABLE = "Facilitator"
STALL_SECONDS = 60        # no bytes for this long is a stall; there is no cap on the whole download
SPACE_FACTOR = 5          # times the image's size, and the board's data besides, must be free
OPEN_SECONDS = 60         # how long after `open` the app's process is waited for
API_SECONDS = 20
API_MAX = 1024 * 1024
IMAGE_MAX = 3 * 1024 * 1024 * 1024   # an image larger than this is not one of ours
CHUNK = 256 * 1024
API_HOST = "api.github.com"
HOSTS = ("github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com")
DOWNLOAD = ".app-download"          # in data/: the private folder the image is saved in and opened from
# the job's own files in data/ (app_move.JOB_FILES names them for the move, which never copies them)
STATE = "app-move.json"             # where the job stands
LOCK = ".app-move.lock"             # held while a job runs
OUTPUT = "app-move-output.txt"      # what a job the board started said
NOTE = app_move.NOTE                # in the app's profile: the folder to move in
OPEN = "/usr/bin/open"
CODESIGN = "/usr/bin/codesign"
SPCTL = "/usr/sbin/spctl"
HDIUTIL = "/usr/bin/hdiutil"
DITTO = "/usr/bin/ditto"
PS = "/bin/ps"
WHYS = ("network", "server", "checksum", "disk", "signature", "install", "other-app", "holds-board",
        "open", "closed", "move", "other")
# a failure the board tries again by itself, at its next start and at its daily look
AUTOMATIC = ("network", "server", "checksum", "disk", "signature", "install", "other")
TEAM_ID = re.compile(r"[A-Z0-9]{10}")
VERSION = re.compile(r"\d+\.\d+\.\d+")
DIGEST = re.compile(r"sha256:([0-9a-f]{64})")
MACHO_CPU = {"arm64": 0x0100000C, "x64": 0x01000007}


class AppMoveError(Exception):
    """The move into the app stops. message is one plain line for the log and
    the terminal's detail; why is one of WHYS, which the person's words follow."""

    def __init__(self, message, why="other"):
        super().__init__(message)
        self.why = why


def _json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


# ---- who may move -------------------------------------------------------------------

def may_move(folder):
    """Whether this cloned folder's board may be moved into the app: a Mac, not
    the app's own board folder (program.json says layout app), not a Facilitator
    Uno board, not a developer install (app_move.is_dev_install), and not a
    folder already marked moved. The update step, the job and the board ask it
    alike."""
    folder = Path(folder)
    if sys.platform != "darwin":
        return False
    program = _json(folder / "program.json")
    if isinstance(program, dict) and program.get("layout") in ("app", "uno"):
        return False
    if uno is not None and uno.is_uno_board(folder):
        return False
    if app_move.is_dev_install(folder):
        return False
    return not (folder / data_folder.DATA_NAME / data_folder.APP_MARKER).exists()


# ---- this Mac, and the release feed -------------------------------------------------

def _sysctl_int(name):
    """The whole number the system holds under name, read by sysctlbyname(3) inside this process:
    no program is started, so nothing about how busy the Mac is can stop the reading from
    happening. Raises OSError with the system's errno when it says no (ENOENT: this Mac has no
    such name), and with ENOSYS where there is no sysctlbyname at all."""
    try:
        read = ctypes.CDLL(None, use_errno=True).sysctlbyname
    except (OSError, AttributeError):
        raise OSError(errno.ENOSYS, os.strerror(errno.ENOSYS))
    read.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_size_t), ctypes.c_void_p, ctypes.c_size_t]
    read.restype = ctypes.c_int
    value = ctypes.c_int(0)
    size = ctypes.c_size_t(ctypes.sizeof(value))
    if read(name.encode("ascii"), ctypes.byref(value), ctypes.byref(size), None, 0) != 0:
        number = ctypes.get_errno()
        raise OSError(number, os.strerror(number))
    if size.value != ctypes.sizeof(value):
        raise OSError(errno.EINVAL, os.strerror(errno.EINVAL))
    return value.value


def chip():
    """arm64 on Apple silicon (also under Rosetta, where hw.optional.arm64 still says 1), x64 on
    an Intel Mac, which has no such name (ENOENT) or says 0. Any other answer is never a guess:
    the move stops, nothing is downloaded, and the board tries again by itself (why other)."""
    try:
        arm = _sysctl_int("hw.optional.arm64")
    except OSError as problem:
        if problem.errno == errno.ENOENT:
            return "x64"
        raise AppMoveError("this Mac's chip could not be read (%s)" % (problem.strerror or "error"), "other")
    if arm not in (0, 1):
        raise AppMoveError("this Mac's chip could not be read (hw.optional.arm64 is %d)" % arm, "other")
    return "arm64" if arm == 1 else "x64"


def feed():
    """app/release-feed.json, beside this file: where the release is and what its files are named."""
    found = _json(HERE / "release-feed.json")
    return found if isinstance(found, dict) else {}


def team_id():
    """The publisher's Team ID from the feed when it is ten capital letters or digits, else None."""
    found = feed().get("team_id")
    return found if isinstance(found, str) and TEAM_ID.fullmatch(found) else None


def image_name(version, chip, settings=None):
    """The versioned disk image's name for the chip, from the feed's pattern: Facilitator-0.5.0.dmg
    for Apple silicon, Facilitator-0.5.0-intel.dmg for Intel. The download below looks for this name
    and the release job checks for it, so both ask here. KeyError, AttributeError or TypeError when
    the feed cannot name it."""
    settings = feed() if settings is None else settings
    return settings["disk_image"].format(version=version, suffix=settings["suffixes"][chip])


def fixed_image_name(chip, settings=None):
    """The same image under the name with no version in it, which GitHub serves at
    releases/latest/download/<name> and the README's links use: Facilitator.dmg or
    Facilitator-intel.dmg."""
    settings = feed() if settings is None else settings
    return settings["fixed_disk_image"].format(suffix=settings["suffixes"][chip])


def release_chips(settings=None):
    """The kinds of Mac a release publishes disk images for, from the feed's disk_image_chips: the one
    list the release job reads (.github/scripts/release_images.py). Taking a kind out of it stops
    the job from requiring, and publishing, that kind's images. AppMoveError unless it is a
    non-empty list of kinds the feed can name."""
    settings = feed() if settings is None else settings
    listed = settings.get("disk_image_chips")
    suffixes = settings.get("suffixes")
    if (not isinstance(listed, list) or not listed or not isinstance(suffixes, dict)
            or any(chip not in MACHO_CPU or chip not in suffixes for chip in listed) or len(set(listed)) != len(listed)):
        raise AppMoveError("the release feed's disk_image_chips is not a list of kinds of Mac it can name", "other")
    return list(listed)


# the requirement is TN3127's Developer ID form: Apple's anchor, the Developer ID
# Application and Developer ID Certification Authority OIDs, and the publisher's Team ID in the
# leaf's OU. They only make sense in the scope `anchor apple generic` sets
_DEVELOPER_ID = ('anchor apple generic and {identifier}certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */ '
                 'and certificate leaf[field.1.2.840.113635.100.6.1.13] /* exists */ '
                 'and certificate leaf[subject.OU] = "{team}"')


def app_requirement(team, identifier=BUNDLE_ID):
    return _DEVELOPER_ID.format(identifier='identifier "%s" and ' % identifier, team=team)


def image_requirement(team):
    return _DEVELOPER_ID.format(identifier="", team=team)


def stand_in():
    """The test stand-in as {source, origin, requirement, applications, profile, open}, or None
    unless FACILITATOR_APP_SOURCE is an http address on this Mac with a port."""
    source = os.environ.get("FACILITATOR_APP_SOURCE", "").strip().rstrip("/")
    try:
        where = urlparse(source)
        ours = where.scheme == "http" and where.hostname in ("127.0.0.1", "localhost") and where.port is not None
    except ValueError:
        ours = False
    if not ours:
        return None

    def named(variable):
        value = os.environ.get(variable, "").strip()
        return value or None
    return {"source": source, "origin": ("http", where.hostname, where.port),
            "requirement": named("FACILITATOR_APP_TEST_REQUIREMENT"),
            "applications": named("FACILITATOR_APP_FOLDER"), "profile": named("FACILITATOR_APP_PROFILE"),
            "open": named("FACILITATOR_APP_OPEN")}


def requirements():
    """(the app's requirement, the image's, whether this is a test): the stand-in's own text for
    both when it names one, else the real ones for the publisher's Team ID."""
    fake = stand_in()
    if fake and fake["requirement"]:
        return fake["requirement"], fake["requirement"], True
    team = team_id()
    if team is None:
        if fake:
            raise AppMoveError("the stand-in names no test requirement", "other")
        raise AppMoveError("the release feed holds no Team ID yet", "other")
    return app_requirement(team), image_requirement(team), False


def app_folders():
    """Where the app goes, in order: /Applications, then ~/Applications; the stand-in's one folder."""
    fake = stand_in()
    if fake and fake["applications"]:
        return [Path(fake["applications"])]
    return [Path("/Applications"), Path.home() / "Applications"]


def profile_folder():
    """~/Library/Application Support/Facilitator, which holds the app's board folder and the note."""
    fake = stand_in()
    if fake and fake["profile"]:
        return Path(fake["profile"])
    return Path.home() / "Library" / "Application Support" / "Facilitator"


# ---- the network, limited to GitHub -------------------------------------------------

def allowed(url, origin, hosts=HOSTS):
    """Whether the address may be fetched: https on one of the hosts, with no user and no
    other port, or exactly the stand-in's own origin (scheme, host, port)."""
    try:
        where = urlparse(url)
        port = where.port
    except ValueError:
        return False
    if where.username or where.password or not where.hostname:
        return False
    if origin and (where.scheme, where.hostname, port) == tuple(origin):
        return True
    return where.scheme == "https" and where.hostname in hosts and port in (None, 443)


class _Guard(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to an address `allowed` lets through."""

    def __init__(self, origin, hosts):
        self.origin, self.hosts = origin, hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed(newurl, self.origin, self.hosts):
            raise AppMoveError("the download site sent the request to %s" % newurl.split("?")[0][:80], "server")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _open(url, origin, hosts, seconds):
    """The answer to one GET, redirects guarded; seconds bounds each wait for bytes, not the whole."""
    if not allowed(url, origin, hosts):
        raise AppMoveError("%s is not an address Facilitator downloads from" % url.split("?")[0][:80], "server")
    handlers = [_Guard(origin, hosts)]
    if origin:
        handlers.append(urllib.request.ProxyHandler({}))
    opener = urllib.request.build_opener(*handlers)
    return opener.open(urllib.request.Request(url, headers={"User-Agent": "facilitator",
                                                            "Accept": "application/vnd.github+json, */*"}), timeout=seconds)


def _lost(problem):
    """The why for an OSError or urllib error that is not an HTTP status."""
    reason = getattr(problem, "reason", problem)
    if getattr(reason, "errno", None) in (errno.ENOSPC, errno.EDQUOT):
        return "disk"
    return "network"


def find_asset(version, chip, source=None, opener=None):
    """The release's disk image for this chip as {name, size, digest, url, version, tag}, from GitHub's
    answer for the release tagged v<version>. A missing release, asset or digest is the download
    site's fault (server). Without the stand-in the feed must hold the publisher's Team ID: nothing is asked
    until it does. opener(request, timeout) takes the place of the guarded GET, for a test."""
    version = str(version).strip()
    if version.startswith("v"):
        version = version[1:]
    if not VERSION.fullmatch(version) or chip not in ("arm64", "x64"):
        raise AppMoveError("no release can be asked for from version %r on chip %r" % (version, chip), "other")
    settings = feed()
    fake = stand_in()
    origin = tuple(fake["origin"]) if fake else None
    if source is not None:
        where = urlparse(source)
        origin = (where.scheme, where.hostname, where.port)
    elif fake:
        source = fake["source"]
    elif team_id() is None:
        raise AppMoveError("the release feed holds no Team ID yet, so no app is downloaded", "other")
    try:
        tag = settings["tag"].format(version=version)
        name = image_name(version, chip, settings)
        address = ("%s/releases/tags/%s" % (source, tag) if source
                   else settings["release_api"].format(repository=settings["repository"], tag=tag))
    except (KeyError, AttributeError, TypeError):
        raise AppMoveError("the release feed cannot name the release", "other")
    try:
        if opener is not None:
            answer = opener(urllib.request.Request(address, headers={"User-Agent": "facilitator"}), timeout=API_SECONDS)
        else:
            answer = _open(address, origin, (API_HOST,), API_SECONDS)
        with answer:
            body = answer.read(API_MAX + 1)
    except AppMoveError:
        raise
    except urllib.error.HTTPError as problem:
        problem.close()
        raise AppMoveError("GitHub answered %s for %s" % (problem.code, tag), "server")
    except (urllib.error.URLError, OSError, ValueError) as problem:
        raise AppMoveError("GitHub could not be reached (%s)" % (getattr(problem, "reason", problem),), _lost(problem))
    try:
        assets = json.loads(body[:API_MAX]).get("assets")
        found = next((a for a in assets if isinstance(a, dict) and a.get("name") == name), None)
    except (ValueError, AttributeError, TypeError, StopIteration):
        found = None
    if found is None:
        raise AppMoveError("release %s has no %s" % (tag, name), "server")
    size, url = found.get("size"), found.get("browser_download_url")
    digest = DIGEST.fullmatch(found["digest"]) if isinstance(found.get("digest"), str) else None
    if (not isinstance(size, int) or isinstance(size, bool) or not 0 < size <= IMAGE_MAX or digest is None
            or not isinstance(url, str) or not allowed(url, origin, HOSTS)):
        raise AppMoveError("release %s gives no size, SHA-256 and address for %s that can be used" % (tag, name), "server")
    return {"name": name, "size": size, "digest": digest.group(1), "url": url, "version": version, "tag": tag}


def _data_size(data):
    """The bytes under data/ without its Python and this job's own folder: what the app's own copy
    of the board will need beside the download."""
    total = 0
    for here, folders, files in os.walk(str(data)):
        if Path(here) == Path(data):
            folders[:] = [f for f in folders if f not in (".venv", DOWNLOAD)]
        for name in files:
            try:
                total += os.lstat(os.path.join(here, name)).st_size
            except OSError:
                pass
    return total


def empty(folder):
    """The folder made again, empty, private to this account."""
    folder = Path(folder)
    shutil.rmtree(str(folder), ignore_errors=True)
    folder.mkdir(mode=0o700, parents=True)
    os.chmod(str(folder), 0o700)


def _open_out(path):
    return open(str(path), "wb")


def download(asset, folder, progress=None, opener=None):
    """The disk image saved in folder (emptied first and on any refusal) and checked against what
    the release says: its size and its SHA-256. progress(done, total) follows each piece.
    Returns the path."""
    import hashlib
    folder = Path(folder)
    empty(folder)
    fake = stand_in()
    origin = tuple(fake["origin"]) if fake else None
    path = folder / asset["name"]
    try:
        need = SPACE_FACTOR * asset["size"] + _data_size(folder.parent)
        if shutil.disk_usage(str(folder.parent)).free < need:
            raise AppMoveError("the Mac has less than the %d bytes the app needs" % need, "disk")
        sha, got = hashlib.sha256(), 0
        try:
            answer = (opener or (lambda url, seconds: _open(url, origin, HOSTS, seconds)))(asset["url"], STALL_SECONDS)
            with answer, _open_out(path) as out:
                while True:
                    try:
                        chunk = answer.read(CHUNK)
                    except (urllib.error.URLError, OSError, ValueError) as problem:
                        raise AppMoveError("the download broke off (%s)" % (getattr(problem, "reason", problem),), _lost(problem))
                    if not chunk:
                        break
                    got += len(chunk)
                    if got > asset["size"]:
                        raise AppMoveError("the download is larger than the %d bytes the release says" % asset["size"], "network")
                    sha.update(chunk)
                    try:
                        out.write(chunk)
                    except OSError as problem:
                        raise AppMoveError("the download could not be written (%s)" % (problem.strerror or "error"), _lost(problem))
                    if progress is not None:
                        progress(got, asset["size"])
        except AppMoveError:
            raise
        except urllib.error.HTTPError as problem:
            problem.close()
            raise AppMoveError("the download site answered %s" % problem.code, "server")
        except (urllib.error.URLError, OSError, ValueError) as problem:
            raise AppMoveError("the download could not be made (%s)" % (getattr(problem, "reason", problem),), _lost(problem))
        if got != asset["size"] or sha.hexdigest() != asset["digest"]:
            raise AppMoveError("the download is %d bytes with SHA-256 %s, not what the release says" % (got, sha.hexdigest()[:12]),
                               "checksum")
    except BaseException:
        empty(folder)
        raise
    return path


# ---- Apple's checks -----------------------------------------------------------------

def _run(argv, seconds=120):
    try:
        return subprocess.run(argv, capture_output=True, text=True, timeout=seconds, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise AppMoveError("%s did not finish in %d seconds" % (Path(argv[0]).name, seconds), "other")
    except OSError as problem:
        raise AppMoveError("%s could not be run (%s)" % (Path(argv[0]).name, problem.strerror or "error"), "other")


def _last(done):
    lines = [line.strip() for line in (done.stderr + done.stdout).splitlines() if line.strip()]
    return lines[-1] if lines else "no reason given"


def check_requirement(path, requirement, deep, strict):
    """codesign --verify with the requirement, Apple's own check that the code satisfies it. deep
    validates nested code and strict is as strict as Gatekeeper's (TN2206)."""
    argv = [CODESIGN, "--verify"] + (["--deep"] if deep else []) + (["--strict"] if strict else [])
    done = _run(argv + ["-R", "=" + requirement, str(path)])
    if done.returncode != 0:
        raise AppMoveError("%s is not signed as Facilitator's is: %s" % (Path(path).name, _last(done)), "signature")


def assess(path, kind):
    """spctl's assessment of the path, Gatekeeper's own policy, as its words: accepted, or the
    reason it was rejected. kind is open (a disk image) or exec (an app)."""
    argv = ([SPCTL, "-a", "-t", "open", "--context", "context:primary-signature", "-v"] if kind == "open"
            else [SPCTL, "-a", "-t", "exec", "-vv"])
    done = _run(argv + [str(path)])
    said = (done.stderr + done.stdout).strip()
    return said if done.returncode == 0 else "rejected: " + said


def _accepted(said):
    return bool(re.search(r"\baccepted\b", said)) and "rejected" not in said


def check_image(dmg, requirement, testing=False):
    """The disk image's signature, before it is opened: the publisher's Developer ID by the requirement, and,
    outside a test, Gatekeeper's assessment (accepted, notarized)."""
    check_requirement(dmg, requirement, deep=False, strict=True)
    if not testing:
        said = assess(dmg, "open")
        if not _accepted(said):
            raise AppMoveError("Gatekeeper does not accept the disk image: %s" % said[:160], "signature")


def _detach(mount):
    done = subprocess.run([HDIUTIL, "detach", str(mount)], capture_output=True, text=True)
    if done.returncode != 0:
        subprocess.run([HDIUTIL, "detach", "-force", str(mount)], capture_output=True, text=True)
    try:
        os.rmdir(str(mount))
    except OSError:
        pass    # still attached: left for hdiutil, never removed by hand


def copy_app_out(dmg, folder):
    """The one Facilitator.app in the disk image copied to folder/Facilitator.app, the image
    attached read only for no longer than that and always detached. Nothing in the image is
    run. The image must hold that one app and no other, and it must be a folder, not a link.
    ditto leaves out the Finder's own attributes (--norsrc), which `codesign --strict` calls
    detritus. Returns the copy's path."""
    folder = Path(folder)
    mount, out = folder / "mount", folder / APP_NAME
    shutil.rmtree(str(mount), ignore_errors=True)
    mount.mkdir(mode=0o700, parents=True)
    done = _run([HDIUTIL, "attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", str(mount), str(dmg)], 300)
    if done.returncode != 0:
        try:
            os.rmdir(str(mount))
        except OSError:
            pass
        raise AppMoveError("the disk image could not be opened: %s" % _last(done), "other")
    try:
        apps = [name for name in os.listdir(str(mount)) if name.lower().endswith(".app")]
        source = mount / APP_NAME
        if apps != [APP_NAME] or source.is_symlink() or not source.is_dir():
            raise AppMoveError("the disk image does not hold exactly one %s" % APP_NAME, "signature")
        shutil.rmtree(str(out), ignore_errors=True)
        copied = _run([DITTO, "--norsrc", str(source), str(out)], 300)
        if copied.returncode != 0:
            raise AppMoveError("the app could not be copied out of the disk image: %s" % _last(copied), "other")
    except BaseException:
        shutil.rmtree(str(out), ignore_errors=True)
        raise
    finally:
        _detach(mount)
    return out


def _cpu_types(executable):
    """The CPU types a Mach-O file is built for, read from its header: one for a plain file, each
    for a universal one. Empty when it is no Mach-O."""
    try:
        with open(str(executable), "rb") as handle:
            head = handle.read(8)
            if head[:4] in (b"\xca\xfe\xba\xbe", b"\xca\xfe\xba\xbf"):
                count = struct.unpack(">I", head[4:8])[0]
                width = 20 if head[:4] == b"\xca\xfe\xba\xbe" else 32
                if count > 16:
                    return []
                table = handle.read(width * count)
                return [struct.unpack(">i", table[at * width:at * width + 4])[0] & 0xFFFFFFFF for at in range(count)
                        if len(table) >= (at + 1) * width]
            if head[:4] in (b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe"):
                return [struct.unpack("<I", head[4:8])[0]]
    except OSError:
        pass
    return []


def check_app(app, requirement, version, chip, testing=False):
    """The app's signature (codesign deep and strict with the requirement, then, outside a test,
    spctl), its bundle ID, its version and its chip. Raises AppMoveError("signature")."""
    app = Path(app)
    check_requirement(app, requirement, deep=True, strict=True)
    if not testing:
        said = assess(app, "exec")
        if not _accepted(said):
            raise AppMoveError("Gatekeeper does not accept the app: %s" % said[:160], "signature")
    try:
        with open(str(app / "Contents" / "Info.plist"), "rb") as plist:
            info = plistlib.load(plist)
    except (OSError, ValueError, plistlib.InvalidFileException):
        raise AppMoveError("the app has no readable Info.plist", "signature")
    if info.get("CFBundleIdentifier") != BUNDLE_ID:
        raise AppMoveError("the app's bundle ID is %s, not %s" % (info.get("CFBundleIdentifier"), BUNDLE_ID), "signature")
    if info.get("CFBundleShortVersionString") != version:
        raise AppMoveError("the app is version %s, not %s" % (info.get("CFBundleShortVersionString"), version), "signature")
    named = info.get("CFBundleExecutable") if isinstance(info.get("CFBundleExecutable"), str) else EXECUTABLE
    if MACHO_CPU[chip] not in _cpu_types(app / "Contents" / "MacOS" / os.path.basename(named)):
        raise AppMoveError("the app is not built for this Mac's chip (%s)" % chip, "signature")


# ---- Applications -------------------------------------------------------------------

def existing_app(folders, requirement=None):
    """The Facilitator.app already in one of the folders, as ("ours", path) or ("other", path), or
    None. Ours has this bundle ID and satisfies the app requirement; anything else of that name,
    a link or an empty folder too, is another app and is never touched."""
    if requirement is None:
        requirement = requirements()[0]
    for folder in folders:
        path = Path(folder) / APP_NAME
        if not os.path.lexists(str(path)):
            continue
        if path.is_symlink() or not path.is_dir():
            return "other", path
        try:
            with open(str(path / "Contents" / "Info.plist"), "rb") as plist:
                ours = plistlib.load(plist).get("CFBundleIdentifier") == BUNDLE_ID
        except (OSError, ValueError, plistlib.InvalidFileException):
            ours = False
        if ours:
            try:
                check_requirement(path, requirement, deep=True, strict=False)
            except AppMoveError:
                ours = False
        return ("ours" if ours else "other"), path
    return None


def place(app, folders, check=None):
    """The checked app put into the first of the folders that can be written, only where nothing
    named Facilitator.app is: copied to a hidden name there, checked again (check(staged), which
    raises AppMoveError), then renamed in. A failure removes the staged copy and changes nothing
    else. Returns the bundle's path. A first folder that is not there or cannot be written is
    passed over; the last is made, mode 755, when it is missing."""
    last = len(folders) - 1
    for at, folder in enumerate(map(Path, folders)):
        target = folder / APP_NAME
        if os.path.lexists(str(target)):
            raise AppMoveError("something named %s is already in %s" % (APP_NAME, folder), "other-app")
        if not folder.is_dir():
            if at != last:
                continue
            try:
                folder.mkdir(mode=0o755, parents=True)
                os.chmod(str(folder), 0o755)
            except OSError as problem:
                raise AppMoveError("%s could not be made (%s)" % (folder, problem.strerror or "error"), "install")
        staged = folder / (".Facilitator.app.installing-%d" % os.getpid())
        shutil.rmtree(str(staged), ignore_errors=True)
        try:
            copied = _run([DITTO, "--norsrc", str(app), str(staged)], 300)
        except AppMoveError:
            shutil.rmtree(str(staged), ignore_errors=True)
            raise
        if copied.returncode != 0:
            shutil.rmtree(str(staged), ignore_errors=True)
            if at != last and os.path.exists(str(folder)) and not os.access(str(folder), os.W_OK):
                continue
            raise AppMoveError("the app could not be copied into %s: %s" % (folder, _last(copied)), "install")
        try:
            if check is not None:
                check(staged)
            # os.rename would replace an empty folder: look again first
            if os.path.lexists(str(target)):
                raise AppMoveError("something named %s appeared in %s" % (APP_NAME, folder), "other-app")
            try:
                os.rename(str(staged), str(target))
            except OSError as problem:
                raise AppMoveError("the app could not be put in %s (%s)" % (folder, problem.strerror or "error"), "install")
        except BaseException:
            shutil.rmtree(str(staged), ignore_errors=True)
            raise
        return target
    raise AppMoveError("no folder for the app could be used", "install")


# ---- the note for the app, and the job's state --------------------------------------

def _write_private(path, value):
    """The JSON replaced whole by one rename, readable only by this account."""
    path = Path(path)
    temporary = path.with_name(path.name + ".tmp")
    descriptor = os.open(str(temporary), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as out:
        out.write(json.dumps(value, indent=2) + "\n")
    os.chmod(str(temporary), 0o600)
    os.replace(str(temporary), str(path))


def now_iso():
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime())


def write_note(profile, old, board_up):
    """The note the app reads at its first open: the folder to move in, and whether its board
    answered just before. In the profile, made when missing."""
    profile = Path(profile)
    profile.mkdir(mode=0o700, parents=True, exist_ok=True)
    _write_private(profile / NOTE, {"version": 1, "old": os.path.realpath(str(old)), "at": now_iso(), "board_up": bool(board_up)})


read_note = app_move.read_note     # the app's side reads it (app_move.noted_old)


def open_app(bundle):
    """Open the app by its path, never by name. True when macOS took it."""
    fake = stand_in()
    program = fake["open"] if fake and fake["open"] else OPEN
    try:
        done = subprocess.run([program, str(bundle)], capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return False
    return done.returncode == 0


def read_state(folder):
    """data/app-move.json as the job leaves it, or None when there is none."""
    found = _json(Path(folder) / data_folder.DATA_NAME / STATE)
    return found if isinstance(found, dict) and found.get("version") == 1 else None


def write_state(folder, **changes):
    """Those fields into data/app-move.json, the rest kept, atomically, mode 600. Returns the state."""
    data = Path(folder) / data_folder.DATA_NAME
    state = read_state(folder) or {"version": 1, "run": 0, "state": "wanted", "stage": None, "done": 0, "total": None,
                                   "why": None, "detail": "", "bundle": None, "release": None, "at": None}
    state.update(changes)
    state["at"] = now_iso()
    _write_private(data / STATE, state)
    return state


def take_lock(folder):
    """The job's lock (data/.app-move.lock, flock, exclusive, not waiting) as an open file the caller
    keeps while it runs, or None when another job holds it."""
    path = Path(folder) / data_folder.DATA_NAME / LOCK
    handle = open(str(path), "a+")
    try:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    return handle


def job_running(folder):
    """Whether a job holds the lock now."""
    path = Path(folder) / data_folder.DATA_NAME / LOCK
    if not path.exists():
        return False
    held = take_lock(folder)
    if held is None:
        return True
    held.close()
    return False


# ---- the job ------------------------------------------------------------------------
# One run for one cloned folder: the release's disk image downloaded and checked, the app
# put in Applications, the note written, the app opened, and then watched until its first
# open has moved the board in (the marker appears in this folder's data/), has been refused
# (the note gains "failed"), or went away. The state file says where it is at each step, for
# the board's readings and the terminal's lines. The job never touches the old board: the
# app's own first open stops it.

BOARD_LABEL = re.compile(r'id="npversion">v?(\d+\.\d+\.\d+)<')


def board_version(folder):
    """This folder's board's own version label, the version of the release asked for."""
    try:
        found = BOARD_LABEL.search((Path(folder) / "app" / "index.html").read_text(encoding="utf-8", errors="replace"))
    except OSError:
        found = None
    if not found:
        raise AppMoveError("this board's version label could not be read", "other")
    return found.group(1)


def why_not_offered(folder, opener=None):
    """None when the move into the app is on offer for this folder now, else one plain line saying
    why not, for the log: it is never shown to a person. The move is on offer when the Facilitator
    app is already in Applications (the job then downloads nothing and uses it as it is), or when
    GitHub's answer for the release tagged v<this board's version> holds a disk image for this
    Mac's chip. That is find_asset, the request and the checks the download makes, and not a
    second way of reading a release. No release, no image for this chip, an answer that cannot be
    used, or GitHub not reachable is no offer: nothing starts, nothing is shown, and the next
    update, board start or daily look asks again. Never raises. opener is find_asset's, for a test."""
    try:
        version = board_version(folder)
        found = existing_app(app_folders(), requirements()[0])
        if found is not None and found[0] == "ours":
            return None
        find_asset(version, chip(), opener=opener)
        return None
    except AppMoveError as stop:
        return str(stop)
    except Exception as error:
        return "%s: %s" % (type(error).__name__, str(error)[:200])


def _processes():
    """The executable of every process, from `ps -axo pid=,comm=`."""
    try:
        done = subprocess.run([PS, "-axo", "pid=,comm="], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return []
    found = []
    for line in done.stdout.splitlines():
        parts = line.strip().split(None, 1)
        if len(parts) == 2:
            found.append(parts[1])
    return found


def run_job(folder, observe=None, board_up=lambda: False, sleep=time.sleep, clock=time.monotonic,
            processes=_processes, open_wait=OPEN_SECONDS, poll=1.0):
    """One run, here: returns the state it ended in (data/app-move.json), or None when this folder
    may not move. The caller holds the lock (run_or_follow). observe(state) is told each state
    as it is written; board_up() says whether this board answers, for the note."""
    folder = Path(folder)
    if not may_move(folder):
        return None
    observe = observe or (lambda state: None)
    data = folder / data_folder.DATA_NAME
    last_write = [0.0]

    def put(**changes):
        state = write_state(folder, **changes)
        observe(dict(state))
        return state

    previous = read_state(folder) or {}
    run = int(previous.get("run") or 0) + 1
    fresh = {"run": run, "done": 0, "total": None, "why": None, "detail": "", "bundle": None, "release": None}
    download_folder = data / DOWNLOAD
    version = None

    def fail(why, detail):
        # a refusal before the run wrote its first state starts the state afresh
        reset = {} if (read_state(folder) or {}).get("run") == run else {
            k: v for k, v in {**fresh, "release": version}.items() if k not in ("why", "detail")}
        return put(**reset, state="failed", stage=None, why=why, detail=detail[:300])
    try:
        version = board_version(folder)
        app_requirement_text, image_requirement_text, testing = requirements()
        folders = app_folders()
        found = existing_app(folders, app_requirement_text)
        if found is not None and found[0] == "other":
            raise AppMoveError("%s is another app named %s" % (found[1], APP_NAME), "other-app")
        if found is not None:
            # ours: used as it is, whatever its version (it updates itself), and nothing is downloaded
            if (profile_folder() / "board" / data_folder.DATA_NAME / "state.json").is_file():
                raise AppMoveError("the Facilitator app's board already holds cards", "holds-board")
            bundle = found[1]
            put(**{**fresh, "release": version, "bundle": str(bundle)}, state="running", stage="opening")
        else:
            kind = chip()
            put(**{**fresh, "release": version}, state="running", stage="downloading")
            asset = find_asset(version, kind)

            def progress(done, total):
                now = time.monotonic()
                if done == total or now - last_write[0] >= 0.25:
                    last_write[0] = now
                    put(done=done, total=total)
            image = download(asset, download_folder, progress)
            put(stage="checking", done=asset["size"], total=asset["size"])
            check_image(image, image_requirement_text, testing)
            app = copy_app_out(image, download_folder)
            check_app(app, app_requirement_text, version, kind, testing)
            put(stage="installing")
            bundle = place(app, folders, lambda staged: check_app(staged, app_requirement_text, version, kind, testing))
            empty(download_folder)
            put(stage="opening", bundle=str(bundle))
        try:
            write_note(profile_folder(), folder, board_up())
        except OSError as problem:
            raise AppMoveError("the note for the app could not be written (%s)" % (problem.strerror or "error"), "install")
        if not open_app(bundle):
            raise AppMoveError("macOS did not open %s" % bundle, "open")
        put(state="opened", stage=None)
        return _watch(folder, bundle, put, sleep, clock, processes, open_wait, poll)
    except AppMoveError as stop:
        return fail(stop.why, str(stop))
    except Exception as error:   # a job that cannot say why still ends in a state a page can show
        return fail("other", "%s: %s" % (type(error).__name__, str(error)[:200]))
    finally:
        shutil.rmtree(str(download_folder), ignore_errors=True)


def _watch(folder, bundle, put, sleep, clock, processes, open_wait, poll):
    """Until the move ends one way or another, once each poll seconds: the marker in this folder's
    data/ is the move done; the note gaining "failed" is the app's refusal; the app's process seen
    and gone with no marker is the app closed; never seen within open_wait seconds is not opened."""
    marker = Path(folder) / data_folder.DATA_NAME / data_folder.APP_MARKER
    executable = str(Path(bundle) / "Contents" / "MacOS" / EXECUTABLE)
    names = {executable, os.path.realpath(executable)}
    began, seen = clock(), False
    while True:
        if marker.exists():
            return put(state="moved", stage=None)
        note = read_note(profile_folder())
        if note and isinstance(note.get("failed"), str) and note["failed"]:
            return put(state="failed", stage=None, why="move", detail=note["failed"][:300])
        present = bool(names.intersection(processes()))
        if present:
            seen = True
        elif seen:
            return put(state="failed", stage=None, why="closed", detail="the app closed before it moved the board in")
        elif clock() - began >= open_wait:
            return put(state="failed", stage=None, why="open", detail="the app did not start within %d seconds" % open_wait)
        sleep(poll)


def follow(folder, observe=None, poll=0.25, sleep=time.sleep):
    """Another job's state file followed until it ends, each change told to observe. The end the
    file holds at the start is the run before's while the job still holds the lock (it has not
    written its first state yet), so it is passed over until then. A job that let go of the lock
    is looked at once more, since it may have written its end just after the last look; with no
    end state it is gone: failed, closed."""
    observe = observe or (lambda state: None)
    ends = ("moved", "failed")
    told = None

    def tell(state):
        nonlocal told
        if state != told:
            told = state
            observe(dict(state))
    first = read_state(folder)
    before = first if first is not None and first.get("state") in ends else None
    while True:
        state = read_state(folder)
        if state is not None and state != before:
            tell(state)
            if state.get("state") in ends:
                return state
        if not job_running(folder):
            state = read_state(folder)
            if state is not None and state.get("state") in ends:
                tell(state)
                return state
            state = write_state(folder, state="failed", stage=None, why="closed", detail="the job ended with no result")
            tell(state)
            return state
        sleep(poll)


def run_or_follow(folder, observe=None, board_up=lambda: False, **options):
    """The job when this process can take the lock, else the state of the job that holds it,
    followed. Returns the state it ended in, or None when this folder may not move."""
    if not may_move(folder):
        return None
    held = take_lock(folder)
    if held is None:
        return follow(folder, observe)
    try:
        return run_job(folder, observe=observe, board_up=board_up, **options)
    finally:
        held.close()
