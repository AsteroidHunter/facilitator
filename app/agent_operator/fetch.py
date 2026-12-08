"""Installs a pinned npm package from its committed package-lock.json without
npm and without Node: each package's tarball is read from the address the
lockfile names, checked against the lockfile's sha512 integrity, and unpacked
where npm would put it. Setup and the operator both use it.

install_pin(source, target) takes source, a folder holding package.json and
package-lock.json, and target, the folder to install into (node_modules/ is made
inside it). It refuses, with FetchError and a plain reason, and leaves nothing
of its own behind, when:

  - the lockfile's lockfileVersion is not 3, or its root entry names a
    dependency that package.json does not pin to the same exact version;
  - a package to install does not resolve on the npm registry
    (https://registry.npmjs.org/), has no sha512 integrity, or has an install
    script (hasInstallScript);
  - a tarball is larger than MAX_TARBALL, goes STALL_SECONDS with no bytes
    arriving, does not match its integrity (checked before anything is unpacked),
    or holds a path that leaves its folder, a link that points outside the target,
    or anything but files, folders and links. There is no limit on how long the
    whole download takes: a slow connection that keeps bringing bytes is waited
    for, however long that is, and only a download that stops moving is given up.

Packages whose os or cpu list leaves out this machine are skipped (npm's names:
darwin or linux; arm64 or x64). A package goes where its lockfile key says, not
where its name says: Codex's platform packages are npm aliases. The first folder
of every path in a tarball is dropped, as npm does. Executable bits are kept.
No bin link is made and no script is run.

A tarball whose connection drops (reset, or closed short of the length it said) is
downloaded again up to RETRIES times, and one whose wait for bytes stalls (nothing
arrived for STALL_SECONDS: a connect or a TLS handshake that never answers, or a
download that goes quiet) up to STALL_RETRIES times, after waits that grow
(RETRY_WAIT, doubled each time, give or take a quarter); the packages already
unpacked stay. A stall costs a whole gap each time, so it has fewer tries than a
drop, which is known at once. When the tries run out, the error is the stall's own
words. Nothing else is tried again: a tarball that does not match its integrity is
never fetched a second time.

registry is the address a package must resolve under. Production never sets it,
so only the npm registry is used; a test passes the address of its own server.

How far an install is: install_pin's progress, when given, is called with the
bytes of tarballs it has downloaded so far, as they arrive. pin_size says, before
anything is downloaded, how many bytes install_pin is to download: each tarball's
size as the registry answers a request for its first byte (the total in its
Content-Range, which is how the npm registry tells it, as it sends no
Content-Length to a HEAD request), and none at all when one cannot be told, so a
size is never guessed. A FetchError's why says
which kind of trouble stopped it, for the words a page shows: "network", "server",
"checksum", "disk", or None.

A server also downloads Node (install_node): the pinned release in node.json, only
from https://nodejs.org/dist/v<version>/node-v<version>-<system>-<chip>.tar.gz for
this machine, with a size cap and the same limit on a download that stops moving.
Its SHA-256, which node.json holds for each system and chip, is checked before
anything is unpacked, and a file that does not match is deleted. Node's tarball
holds symbolic links inside it (bin/npm, bin/npx and bin/corepack point into
lib/), so a link is kept only when it resolves inside the Node folder; a link
that leaves it, a hard link, a device file, an absolute path and a path with ..
are refused, and nothing is left behind. It is unpacked into <operator
folder>/node/v<version>, never onto PATH and apart from any Node already on the
machine. No fallback: no other address, no other version.

Runs on python3 3.7 and newer, standard library only."""

import base64
import concurrent.futures
import errno
import fcntl
import hashlib
import http.client
import json
import os
import random
import re
import shutil
import socket
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

REGISTRY = "https://registry.npmjs.org/"
STALL_SECONDS = 60                  # the longest a download goes with no bytes arriving; the whole of it has no limit
LOCK_WAIT = 660                     # seconds a second install waits for the one that holds the install lock, then gives up
                                    # while that one goes on: a download itself has no time limit, only a gap with no bytes
MAX_TARBALL = 400 * 1024 * 1024     # bytes of one tarball
MAX_UNPACKED = 1500 * 1024 * 1024   # bytes of files one tarball unpacks to
CHUNK = 1024 * 256
NODE_HOST = "https://nodejs.org/dist/"
NODE_FILE = "node.json"             # beside this file: the pinned release and its SHA-256 for each system and chip
NODE_STAMP = "installed-node.sha256"    # in a Node folder, written last: the SHA-256 of the tarball it came from
NODE_LOCK = "install.lock"          # in the node folder
MAX_NODE_TARBALL = 150 * 1024 * 1024     # bytes of Node's tarball
MAX_NODE_UNPACKED = 900 * 1024 * 1024    # bytes of files it unpacks to
NODE_VERSION = re.compile(r"22\.\d+\.\d+")
RELEASE_FOLDER = re.compile(r"v\d+\.\d+\.\d+")     # a Node release's folder in node/
SHA256 = re.compile(r"[0-9a-f]{64}")
EXACT = re.compile(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?")
RETRIES = 3                         # more tries of one tarball whose connection dropped
STALL_RETRIES = 2                   # more tries of one tarball whose wait for bytes stalled (3 tries in all, each one up to the gap)
RETRY_WAIT = 2.0                    # seconds before the first of them; each wait is twice the one before, give or take a quarter
SIZE_SECONDS = 20                   # for the registry's answers about the size of every tarball
SIZE_AT_ONCE = 8                    # size requests in flight at once
FULL = (errno.ENOSPC, errno.EDQUOT)  # a disk with no room left, or past its quota


class FetchError(Exception):
    """A package could not be installed; the message says why, in plain words. why
    says which kind of trouble it was: "network" (nothing answered, or the
    connection broke or was too slow), "server" (the registry answered with an
    error), "checksum" (a tarball did not match its integrity), "disk" (no room
    left to write), or None for anything else. dropped is True when a connection
    dropped mid-way, and stalled when nothing arrived for the gap; install_pin tries
    the same tarball again for either (RETRIES and STALL_RETRIES times)."""

    def __init__(self, message, why=None, dropped=False, stalled=False):
        super().__init__(message)
        self.why = why
        self.dropped = dropped
        self.stalled = stalled


def disk_full(problem):
    """"disk" for an OSError of a disk with no room left, else None."""
    return "disk" if getattr(problem, "errno", None) in FULL else None


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def install_pin(source, target, machine=None, registry=None, stall=STALL_SECONDS, progress=None):
    """Install the lockfile's packages into target/node_modules. machine is
    (system, chip) as npm names them, this machine's by default. progress, when
    given, is called with the bytes downloaded so far, as they arrive. stall is the
    longest a tarball's download may go with no bytes arriving, in seconds."""
    source, target = Path(source), Path(target)
    system, chip = machine or this_machine()
    prefix = registry or REGISTRY
    packages = _plan(source, system, chip, prefix)
    try:
        target.mkdir(mode=0o700, parents=True, exist_ok=True)
        for left in target.parent.glob(".fetch-*"):     # a stopped or killed earlier try's
            shutil.rmtree(str(left), ignore_errors=True)
        room = target / "node_modules"
        shutil.rmtree(str(room), ignore_errors=True)    # a cut-off earlier try is started again whole
        tmp = Path(tempfile.mkdtemp(prefix=".fetch-", dir=str(target.parent)))
    except OSError as problem:
        raise FetchError("%s cannot be written (%s)" % (target, problem.strerror or type(problem).__name__),
                         disk_full(problem))
    try:
        brought = 0     # bytes of the tarballs before this one
        for key, entry in packages:
            told = None if progress is None else (lambda got, past=brought: progress(past + got))
            drops = stalls = 0      # the tries more this tarball has had, for a dropped connection and for a stalled wait
            while True:     # a drop or a stall starts this tarball again; the ones before stay
                try:
                    brought += _one(key, entry, target, tmp, stall, told)
                    break
                except FetchError as problem:
                    if problem.stalled and stalls < STALL_RETRIES:
                        stalls += 1
                    elif problem.dropped and drops < RETRIES:
                        drops += 1
                    else:       # tries run out, or never a checksum that did not match
                        raise
                    time.sleep(RETRY_WAIT * 2 ** (drops + stalls - 1) * random.uniform(0.75, 1.25))
    except BaseException:
        shutil.rmtree(str(room), ignore_errors=True)
        raise
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)


def this_machine():
    """This system and chip as npm names them."""
    system = {"darwin": "darwin", "linux": "linux"}.get(sys.platform) or sys.platform
    chip = os.uname().machine
    return system, {"arm64": "arm64", "aarch64": "arm64", "x86_64": "x64", "amd64": "x64"}.get(chip, chip)


# ---- the plan -------------------------------------------------------------------------

def _plan(source, system, chip, prefix):
    """The (key, entry) of each package to install, after every refusal that needs no download."""
    try:
        lock = json.loads((source / "package-lock.json").read_text())
        pinned = json.loads((source / "package.json").read_text())
    except (OSError, ValueError):
        raise FetchError("its pinned package files could not be read")
    if not isinstance(lock, dict) or lock.get("lockfileVersion") != 3 or not isinstance(lock.get("packages"), dict):
        raise FetchError("its lockfile is not a version 3 lockfile")
    root = lock["packages"].get("")
    wanted = (pinned.get("dependencies") if isinstance(pinned, dict) else None) or {}
    named = (root.get("dependencies") if isinstance(root, dict) else None) or {}
    if not isinstance(named, dict) or not named or not isinstance(wanted, dict):
        raise FetchError("its lockfile names no dependency")
    for name, version in named.items():
        if wanted.get(name) != version or not isinstance(version, str) or not EXACT.fullmatch(version):
            raise FetchError("its lockfile does not match the exact version pinned in package.json for %s" % name)
    out = []
    for key, entry in sorted(lock["packages"].items()):
        if key == "":
            continue
        if not isinstance(entry, dict) or not key.startswith("node_modules/") or ".." in key.split("/") \
                or key.startswith("/"):
            raise FetchError("its lockfile has a package at a place that is not allowed: %s" % str(key)[:80])
        if entry.get("link"):
            raise FetchError("its lockfile has a linked package, %s" % key)
        oses, chips = entry.get("os"), entry.get("cpu")
        if (oses is not None and system not in oses) or (chips is not None and chip not in chips):
            continue
        if entry.get("hasInstallScript"):
            raise FetchError("%s has an install script, which is never run" % key)
        resolved = entry.get("resolved")
        if not isinstance(resolved, str) or not resolved.startswith(prefix):
            raise FetchError("%s does not come from the npm registry" % key)
        if not _integrity(entry.get("integrity")):
            raise FetchError("%s has no sha512 integrity to check" % key)
        out.append((key, entry))
    if not out:
        raise FetchError("its lockfile lists nothing to install on this machine")
    return out


def _integrity(text):
    """The sha512 digest an integrity string holds, as bytes, or None."""
    if not isinstance(text, str):
        return None
    for part in text.split():
        if part.startswith("sha512-"):
            try:
                digest = base64.b64decode(part[len("sha512-"):], validate=True)
            except ValueError:
                return None
            return digest if len(digest) == 64 else None
    return None


# ---- one package ----------------------------------------------------------------------

def _one(key, entry, target, tmp, stall, progress=None):
    """One package downloaded, checked and unpacked; the bytes its tarball held."""
    digest = _integrity(entry["integrity"])
    tarball = tmp / "package.tgz"
    got, size = _download(key, entry["resolved"], tarball, stall, progress)
    if got != digest:
        try:
            tarball.unlink()
        except OSError:
            pass
        raise FetchError("%s did not match its checksum, so nothing from it was unpacked" % key, "checksum")
    _unpack(key, tarball, target / key, target)
    try:
        tarball.unlink()
    except OSError:
        pass
    return size


def _download(key, url, path, stall, progress=None):
    """The tarball saved at path: (its sha512 digest, its bytes). It is given up when
    nothing arrives for stall seconds (each wait for bytes is bounded, not the whole
    download). progress, when given, is called with the bytes so far after each piece."""
    opener = urllib.request.build_opener(_NoRedirect)
    sha = hashlib.sha512()
    size = 0
    try:
        with opener.open(urllib.request.Request(url, headers={"User-Agent": "facilitator-fetch"}),
                         timeout=stall) as answer, open(str(path), "wb") as out:
            said = getattr(answer, "length", None)      # its Content-Length, None when it sent none
            while True:
                chunk = answer.read(CHUNK)
                if not chunk:
                    if isinstance(said, int) and size < said:
                        # http.client ends a read at a connection closed early without a word: a drop,
                        # not a checksum that did not match
                        raise FetchError("%s could not be downloaded (the connection closed early)" % key,
                                         "network", dropped=True)
                    break
                size += len(chunk)
                if size > MAX_TARBALL:
                    raise FetchError("%s is larger than the %d MB allowed" % (key, MAX_TARBALL // (1024 * 1024)))
                sha.update(chunk)
                out.write(chunk)
                if progress is not None:
                    progress(size)
    except urllib.error.HTTPError as problem:
        problem.close()
        raise FetchError("%s could not be downloaded (the server said %s)" % (key, problem.code), "server")
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException) as problem:
        reason = getattr(problem, "reason", problem)
        if isinstance(reason, socket.timeout):      # nothing arrived for stall seconds (a connect, a handshake or a read)
            raise FetchError("%s did not finish downloading: nothing arrived for %d seconds" % (key, stall), "network",
                             stalled=True)
        lost = isinstance(problem, (urllib.error.URLError, ConnectionError, http.client.HTTPException))
        raise FetchError("%s could not be downloaded (%s)" % (key, getattr(reason, "strerror", None)
                                                              or type(reason).__name__),
                         disk_full(reason) or ("network" if lost else None), dropped=lost)
    return sha.digest(), size


# ---- what an install is to download -----------------------------------------------------

def pin_size(source, machine=None, registry=None, seconds=SIZE_SECONDS):
    """The bytes install_pin is to download for the lockfile in source: the sum of
    each tarball's size as _size tells it, SIZE_AT_ONCE asked at a time, all within
    seconds. None when any one cannot be told in that time (no answer, an error, no
    size in the answer, or a lockfile install_pin refuses), so a size is never
    guessed. Nothing is written."""
    system, chip = machine or this_machine()
    try:
        packages = _plan(Path(source), system, chip, registry or REGISTRY)
    except FetchError:
        return None
    urls = [entry["resolved"] for _, entry in packages]
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=min(SIZE_AT_ONCE, len(urls)))
    try:
        asked = [pool.submit(_size, url, seconds) for url in urls]
        done, left = concurrent.futures.wait(asked, timeout=seconds)
    finally:
        pool.shutdown(wait=False)
    sizes = [f.result() for f in done]
    return None if left or any(size is None for size in sizes) else sum(sizes)


def _size(url, seconds):
    """A tarball's bytes, or None. The registry is asked for the first byte alone,
    and says the whole size in the Content-Range of its answer (206: "bytes 0-0/N");
    the npm registry sends no Content-Length to a HEAD request, so only this tells
    it. None when it says no size. No more than the one byte is read."""
    got = _ask(url, seconds, {"Range": "bytes=0-0"})
    if got is not None and got[0] == 206:
        said = re.fullmatch(r"bytes 0-0/(\d+)", (got[1].get("Content-Range") or "").strip())
        return _within(said.group(1)) if said else None
    return None


def _ask(url, seconds, headers):
    """(status, headers) of the registry's answer to one request, whose body is not read, or None."""
    opener = urllib.request.build_opener(_NoRedirect)
    headers = dict(headers, **{"User-Agent": "facilitator-fetch"})
    try:
        with opener.open(urllib.request.Request(url, headers=headers), timeout=seconds) as answer:
            return answer.status, answer.headers
    except urllib.error.HTTPError as problem:
        problem.close()
        return None
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return None


def _within(said):
    """The bytes a size header says, or None when it names none or more than a tarball may be."""
    said = (said or "").strip()
    return int(said) if said.isdigit() and int(said) <= MAX_TARBALL else None


def _inside(path, root):
    path, root = os.path.realpath(str(path)), os.path.realpath(str(root))
    return path == root or path.startswith(root + os.sep)


def _unpack(key, tarball, where, target):
    """The tarball's files under where, with the first folder of each path dropped."""
    total = 0
    try:
        where.mkdir(mode=0o755, parents=True, exist_ok=True)
        if not _inside(where, target):
            raise FetchError("%s would be unpacked outside its folder" % key)
        with tarfile.open(str(tarball), "r:gz") as tar:
            for member in tar:
                parts = [p for p in member.name.split("/") if p not in ("", ".")]
                if member.name.startswith("/") or ".." in parts:
                    raise FetchError("%s holds a path that leaves its folder: %s" % (key, member.name[:80]))
                parts = parts[1:]       # npm drops the first folder, whatever it is called
                if not parts:
                    continue
                dest = where.joinpath(*parts)
                if not _inside(dest.parent, where):
                    raise FetchError("%s holds a path that leaves its folder: %s" % (key, member.name[:80]))
                if member.isdir():
                    dest.mkdir(mode=0o755, parents=True, exist_ok=True)
                    continue
                dest.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
                if not _inside(dest.parent, where):
                    raise FetchError("%s holds a path that leaves its folder: %s" % (key, member.name[:80]))
                if member.issym():
                    link = os.path.normpath(os.path.join(str(dest.parent), member.linkname))
                    if os.path.isabs(member.linkname) or not _inside(link, where):
                        raise FetchError("%s holds a link that points outside its folder: %s" % (key, member.name[:80]))
                    _clear(dest)
                    os.symlink(member.linkname, str(dest))
                elif member.islnk():
                    inner = [p for p in member.linkname.split("/") if p not in ("", ".")][1:]
                    if member.linkname.startswith("/") or ".." in member.linkname.split("/") or not inner:
                        raise FetchError("%s holds a link that points outside its folder: %s" % (key, member.name[:80]))
                    origin = where.joinpath(*inner)
                    if not origin.is_file() or origin.is_symlink() or not _inside(origin, where):
                        raise FetchError("%s holds a link that points outside its folder: %s" % (key, member.name[:80]))
                    _clear(dest)
                    os.link(str(origin), str(dest))
                elif member.isreg():
                    total += member.size
                    if total > MAX_UNPACKED:
                        raise FetchError("%s unpacks to more than %d MB" % (key, MAX_UNPACKED // (1024 * 1024)))
                    _clear(dest)
                    mode = 0o755 if member.mode & 0o111 else 0o644
                    fd = os.open(str(dest), os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
                    with os.fdopen(fd, "wb") as out:
                        shutil.copyfileobj(tar.extractfile(member), out)
                    os.chmod(str(dest), mode)
                else:
                    raise FetchError("%s holds something that is not a file or a link: %s" % (key, member.name[:80]))
    except (tarfile.TarError, EOFError, OSError, UnicodeError) as problem:
        raise FetchError("%s could not be unpacked (%s)" % (key, getattr(problem, "strerror", None)
                                                            or type(problem).__name__), disk_full(problem))


def _clear(path):
    try:
        if os.path.islink(str(path)) or os.path.isfile(str(path)):
            os.unlink(str(path))
    except OSError:
        pass


# ---- Node ------------------------------------------------------------------------------

def node_pin(source=None):
    """(version, {system-chip: SHA-256}) from node.json, which sits beside this file
    unless source names another. FetchError when it cannot be read or is not a Node 22
    release with a SHA-256 for each machine."""
    path = Path(source) if source else Path(__file__).resolve().parent / NODE_FILE
    try:
        said = json.loads(path.read_text())
    except (OSError, ValueError):
        raise FetchError("the pinned Node release could not be read")
    version = said.get("version") if isinstance(said, dict) else None
    sums = said.get("sha256") if isinstance(said, dict) else None
    if not isinstance(version, str) or not NODE_VERSION.fullmatch(version) or not isinstance(sums, dict) \
            or not sums or not all(isinstance(v, str) and SHA256.fullmatch(v) for v in sums.values()):
        raise FetchError("the pinned Node release is not a Node 22 version with a SHA-256 for each machine")
    return version, sums


def node_folder(operator, version):
    """Where Node's release `version` is unpacked: <operator folder>/node/v<version>."""
    return Path(operator) / "node" / ("v" + version)


def node_program(operator, machine=None, pin=None):
    """The pinned Node's own program, <operator folder>/node/v<version>/bin/node, when
    the stamp says it was unpacked from the tarball whose SHA-256 is pinned for this
    machine, else None. Nothing else counts."""
    try:
        version, sums = pin or node_pin()
    except FetchError:
        return None
    system, chip = machine or this_machine()
    wanted = sums.get("%s-%s" % (system, chip))
    folder = node_folder(operator, version)
    try:
        said = (folder / NODE_STAMP).read_text().strip()
    except OSError:
        return None
    program = folder / "bin" / "node"
    return program if wanted and said == wanted and program.is_file() and not program.is_symlink() else None


def tidy_node(operator, keep=(), pin=None):
    """Remove the Node releases in <operator folder>/node/ other than the pinned
    one and those named in keep (folders some agent runs from now), and return
    their names. On the Mac the app puts each release there and leaves the old
    one in place, since an agent that started on it keeps running on it, so the
    operator removes it once none does. Only a real folder named like a release
    (v22.23.5) is touched, never a link or a staging folder."""
    try:
        version, _ = pin or node_pin()
    except FetchError:
        return []
    room = Path(operator) / "node"
    kept = {str(Path(k)) for k in keep if k}
    gone = []
    try:
        found = sorted(room.glob("v*"))
    except OSError:
        return []
    for old in found:
        if old.name == "v" + version or str(old) in kept or old.is_symlink() or not old.is_dir() \
                or not RELEASE_FOLDER.fullmatch(old.name):
            continue
        shutil.rmtree(str(old), ignore_errors=True)
        gone.append(old)
    return gone


def install_node(operator, machine=None, base=None, stall=STALL_SECONDS, pin=None):
    """Download the pinned Node into <operator folder>/node/v<version> and return its
    program. base is the address the file must be under; production never sets it, so
    only https://nodejs.org/dist/ is used, and a test passes the address of its own
    server. One install at a time. Raises FetchError, with a plain reason, and leaves
    no unpacked file behind, when the machine has no pinned SHA-256, the download fails,
    goes over its size or goes stall seconds with no bytes arriving (the whole download
    has no time limit), the SHA-256 does not match (the file is deleted), or the tarball
    holds anything refused above."""
    version, sums = pin or node_pin()
    system, chip = machine or this_machine()
    name = "%s-%s" % (system, chip)
    wanted = sums.get(name)
    if not wanted:
        raise FetchError("Node has no pinned download for %s" % name)
    already = node_program(operator, (system, chip), (version, sums))
    room = Path(operator) / "node"
    if already is not None:
        _clear_leftovers(room)
        return already
    try:
        room.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(str(room), 0o700)
        lock = os.open(str(room / NODE_LOCK), os.O_RDWR | os.O_CREAT, 0o600)
    except OSError as problem:
        raise FetchError("%s cannot be written (%s)" % (room, problem.strerror or type(problem).__name__))
    tmp = None
    try:
        ends = time.monotonic() + LOCK_WAIT
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() > ends:
                    raise FetchError("another Node download is still running")
                time.sleep(0.2)
        for left in room.glob(".fetch-*"):      # a stopped or killed earlier download's
            shutil.rmtree(str(left), ignore_errors=True)
        already = node_program(operator, (system, chip), (version, sums))
        if already is not None:
            return already      # finished by an install that held the lock first
        tarname = "node-v%s-%s.tar.gz" % (version, name)
        url = (base or NODE_HOST).rstrip("/") + "/v%s/%s" % (version, tarname)
        tmp = Path(tempfile.mkdtemp(prefix=".fetch-", dir=str(room)))
        tarball = tmp / "node.tar.gz"
        got = _download_node(url, tarball, stall)
        if got != wanted:
            try:
                tarball.unlink()
            except OSError:
                pass
            raise FetchError("the Node download did not match its pinned SHA-256, so it was deleted and nothing was unpacked")
        out = tmp / "unpacked"
        out.mkdir(mode=0o755)
        _unpack_node(tarball, out, "node-v%s-%s" % (version, name))
        if not (out / "bin" / "node").is_file():
            raise FetchError("the Node download holds no bin/node")
        final = node_folder(operator, version)
        shutil.rmtree(str(final), ignore_errors=True)
        os.rename(str(out), str(final))
        stamp = final / (NODE_STAMP + ".tmp")
        fd = os.open(str(stamp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(wanted + "\n")
        os.replace(str(stamp), str(final / NODE_STAMP))
        for old in room.glob("v*"):     # a release the pin has moved past
            if old.name != final.name and old.is_dir() and not old.is_symlink():
                shutil.rmtree(str(old), ignore_errors=True)
        return final / "bin" / "node"
    except OSError as problem:
        raise FetchError("%s cannot be written (%s)" % (room, problem.strerror or type(problem).__name__))
    finally:
        if tmp is not None:
            shutil.rmtree(str(tmp), ignore_errors=True)
        os.close(lock)


def _clear_leftovers(room):
    """A .fetch-* folder a killed download left in room, removed when no install holds
    the lock; the lock is tried, never waited for."""
    try:
        lock = os.open(str(room / NODE_LOCK), os.O_RDWR | os.O_CREAT, 0o600)
    except OSError:
        return
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for left in room.glob(".fetch-*"):
            shutil.rmtree(str(left), ignore_errors=True)
    except OSError:
        pass
    finally:
        os.close(lock)


def _download_node(url, path, stall):
    """Node's tarball saved at path; its SHA-256 digest (hex). It is given up when
    nothing arrives for stall seconds, however long the whole download takes."""
    opener = urllib.request.build_opener(_NoRedirect)
    sha = hashlib.sha256()
    size = 0
    try:
        with opener.open(urllib.request.Request(url, headers={"User-Agent": "facilitator-fetch"}),
                         timeout=stall) as answer, open(str(path), "wb") as out:
            while True:
                chunk = answer.read(CHUNK)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_NODE_TARBALL:
                    raise FetchError("the Node download is larger than the %d MB allowed" % (MAX_NODE_TARBALL // (1024 * 1024)))
                sha.update(chunk)
                out.write(chunk)
    except urllib.error.HTTPError as problem:
        problem.close()
        raise FetchError("the server said %s" % problem.code)
    except (urllib.error.URLError, OSError, ValueError) as problem:
        reason = getattr(problem, "reason", problem)
        if isinstance(reason, socket.timeout):
            raise FetchError("the Node download did not finish: nothing arrived for %d seconds" % stall)
        raise FetchError("the connection failed (%s)" % (getattr(reason, "strerror", None)
                                                        or type(reason).__name__))
    return sha.hexdigest()


def _unpack_node(tarball, where, top):
    """Node's tarball under where, its one top folder (top) dropped. Files, folders and
    symbolic links only; a link stays only when it resolves inside where."""
    total = 0
    links = []
    try:
        with tarfile.open(str(tarball), "r:gz") as tar:
            for member in tar:
                parts = [p for p in member.name.split("/") if p not in ("", ".")]
                if member.name.startswith("/") or ".." in parts or "\0" in member.name:
                    raise FetchError("the Node download holds a path that leaves its folder: %s" % member.name[:80])
                if not parts:
                    continue
                if parts[0] != top:
                    raise FetchError("the Node download holds a path outside %s: %s" % (top, member.name[:80]))
                parts = parts[1:]
                if not parts:
                    continue
                dest = where.joinpath(*parts)
                if not _inside(dest.parent, where):
                    raise FetchError("the Node download holds a path that leaves its folder: %s" % member.name[:80])
                if member.isdir():
                    dest.mkdir(mode=0o755, parents=True, exist_ok=True)
                    continue
                dest.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
                if not _inside(dest.parent, where):
                    raise FetchError("the Node download holds a path that leaves its folder: %s" % member.name[:80])
                if member.issym():
                    if member.linkname.startswith("/") or "\0" in member.linkname \
                            or not _inside(os.path.normpath(os.path.join(str(dest.parent), member.linkname)), where):
                        raise FetchError("the Node download holds a link that points outside its folder: %s" % member.name[:80])
                    _clear(dest)
                    os.symlink(member.linkname, str(dest))
                    links.append((dest, member.name))
                elif member.isreg():
                    total += member.size
                    if total > MAX_NODE_UNPACKED:
                        raise FetchError("the Node download unpacks to more than %d MB" % (MAX_NODE_UNPACKED // (1024 * 1024)))
                    _clear(dest)
                    mode = 0o755 if member.mode & 0o111 else 0o644
                    fd = os.open(str(dest), os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
                    with os.fdopen(fd, "wb") as out:
                        shutil.copyfileobj(tar.extractfile(member), out)
                    os.chmod(str(dest), mode)
                else:
                    raise FetchError("the Node download holds something that is not a file, a folder or a link: %s"
                                     % member.name[:80])
    except (tarfile.TarError, EOFError, OSError, UnicodeError) as problem:
        raise FetchError("the Node download could not be unpacked (%s)" % (getattr(problem, "strerror", None)
                                                                          or type(problem).__name__))
    for link, name in links:
        # a link read through other links ends where the files say, not where its words say
        if not _inside(os.path.realpath(str(link)), where):
            raise FetchError("the Node download holds a link that points outside its folder: %s" % name[:80])
