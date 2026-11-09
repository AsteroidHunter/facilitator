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
  - a tarball is larger than MAX_TARBALL, takes longer than SECONDS, does not
    match its integrity (checked before anything is unpacked), or holds a path
    that leaves its folder, a link that points outside the target, or anything
    but files, folders and links.

Packages whose os or cpu list leaves out this machine are skipped (npm's names:
darwin or linux; arm64 or x64). A package goes where its lockfile key says, not
where its name says: Codex's platform packages are npm aliases. The first folder
of every path in a tarball is dropped, as npm does. Executable bits are kept.
No bin link is made and no script is run.

registry is the address a package must resolve under. Production never sets it,
so only the npm registry is used; a test passes the address of its own server.

Runs on python3 3.7 and newer, standard library only."""

import base64
import hashlib
import json
import os
import re
import shutil
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

REGISTRY = "https://registry.npmjs.org/"
SECONDS = 600                       # for one tarball, from the request to the last byte
MAX_TARBALL = 400 * 1024 * 1024     # bytes of one tarball
MAX_UNPACKED = 1500 * 1024 * 1024   # bytes of files one tarball unpacks to
CHUNK = 1024 * 256
EXACT = re.compile(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?")


class FetchError(Exception):
    """A package could not be installed; the message says why, in plain words."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def install_pin(source, target, machine=None, registry=None, seconds=SECONDS):
    """Install the lockfile's packages into target/node_modules. machine is
    (system, chip) as npm names them, this machine's by default."""
    source, target = Path(source), Path(target)
    system, chip = machine or this_machine()
    prefix = registry or REGISTRY
    packages = _plan(source, system, chip, prefix)
    target.mkdir(mode=0o700, parents=True, exist_ok=True)
    room = target / "node_modules"
    shutil.rmtree(str(room), ignore_errors=True)    # a cut-off earlier try is started again whole
    tmp = Path(tempfile.mkdtemp(prefix=".fetch-", dir=str(target.parent)))
    try:
        for key, entry in packages:
            _one(key, entry, target, tmp, seconds)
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

def _one(key, entry, target, tmp, seconds):
    digest = _integrity(entry["integrity"])
    tarball = tmp / "package.tgz"
    got = _download(key, entry["resolved"], tarball, seconds)
    if got != digest:
        try:
            tarball.unlink()
        except OSError:
            pass
        raise FetchError("%s did not match its checksum, so nothing from it was unpacked" % key)
    _unpack(key, tarball, target / key, target)
    try:
        tarball.unlink()
    except OSError:
        pass


def _download(key, url, path, seconds):
    """The tarball saved at path; its sha512 digest."""
    ends = time.monotonic() + seconds
    opener = urllib.request.build_opener(_NoRedirect)
    sha = hashlib.sha512()
    size = 0
    try:
        with opener.open(urllib.request.Request(url, headers={"User-Agent": "facilitator-fetch"}),
                         timeout=min(seconds, 60)) as answer, open(str(path), "wb") as out:
            while True:
                chunk = answer.read(CHUNK)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_TARBALL:
                    raise FetchError("%s is larger than the %d MB allowed" % (key, MAX_TARBALL // (1024 * 1024)))
                if time.monotonic() > ends:
                    raise FetchError("%s did not finish downloading within %d seconds" % (key, seconds))
                sha.update(chunk)
                out.write(chunk)
    except urllib.error.HTTPError as problem:
        problem.close()
        raise FetchError("%s could not be downloaded (the server said %s)" % (key, problem.code))
    except (urllib.error.URLError, OSError, ValueError) as problem:
        reason = getattr(problem, "reason", problem)
        raise FetchError("%s could not be downloaded (%s)" % (key, getattr(reason, "strerror", None)
                                                              or type(reason).__name__))
    return sha.digest()


def _inside(path, root):
    path, root = os.path.realpath(str(path)), os.path.realpath(str(root))
    return path == root or path.startswith(root + os.sep)


def _unpack(key, tarball, where, target):
    """The tarball's files under where, with the first folder of each path dropped."""
    where.mkdir(mode=0o755, parents=True, exist_ok=True)
    if not _inside(where, target):
        raise FetchError("%s would be unpacked outside its folder" % key)
    total = 0
    try:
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
                                                            or type(problem).__name__))


def _clear(path):
    try:
        if os.path.islink(str(path)) or os.path.isfile(str(path)):
            os.unlink(str(path))
    except OSError:
        pass
