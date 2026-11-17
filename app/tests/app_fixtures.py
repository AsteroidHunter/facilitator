"""A tiny Facilitator.app, ad hoc signed, and a small disk image holding it, for the
tests of the app's download (test_app_download.py, test_app_move_job.py). Not a
test, and nothing here is ever opened: the app's executable is a thin copy of
/usr/bin/true for the chip asked for, so its Mach-O header says that chip.

    app = make_app(folder)                  # folder/Facilitator.app, signed
    image = make_image(folder / "image", folder / "Facilitator-0.5.0.dmg")
    requirement = pinned(app, image)        # the stand-in's test requirement

An ad hoc signature has no certificate, so a test pins the fixture by its
cdhash, which is what FACILITATOR_APP_TEST_REQUIREMENT is for.
"""

import hashlib
import http.server
import json
import os
import plistlib
import re
import struct
import subprocess
import threading
from pathlib import Path

BUNDLE_ID = "com.theonetrueakash.facilitator"
CODESIGN = "/usr/bin/codesign"
HDIUTIL = "/usr/bin/hdiutil"
CPU = {"arm64": 0x0100000C, "x64": 0x01000007}


def thin(chip):
    """The slice of /usr/bin/true for the chip, as a single-architecture Mach-O."""
    data = Path("/usr/bin/true").read_bytes()
    magic, count = struct.unpack(">II", data[:8])
    assert magic == 0xCAFEBABE, "expected a universal /usr/bin/true"
    for at in range(count):
        cpu, _, offset, size, _ = struct.unpack(">iIIII", data[8 + 20 * at:28 + 20 * at])
        if cpu == CPU[chip]:
            return data[offset:offset + size]
    raise AssertionError("no %s slice in /usr/bin/true" % chip)


def run(*argv):
    done = subprocess.run(argv, capture_output=True, text=True)
    assert done.returncode == 0, "%s: %s" % (" ".join(argv), done.stderr + done.stdout)
    return done


def make_app(folder, name="Facilitator.app", identifier=BUNDLE_ID, version="0.5.0", chip="arm64",
             sign=True, finder_info=False):
    """folder/name: a bundle with Info.plist and one executable, ad hoc signed. finder_info
    adds the Finder's own attribute to the bundle after signing, as a drag in the Finder
    does, which `codesign --strict` calls detritus."""
    app = Path(folder) / name
    (app / "Contents" / "MacOS").mkdir(parents=True)
    with open(app / "Contents" / "Info.plist", "wb") as out:
        plistlib.dump({"CFBundleIdentifier": identifier, "CFBundleShortVersionString": version,
                       "CFBundleVersion": version, "CFBundleExecutable": "Facilitator",
                       "CFBundleName": "Facilitator", "CFBundlePackageType": "APPL"}, out)
    executable = app / "Contents" / "MacOS" / "Facilitator"
    executable.write_bytes(thin(chip))
    executable.chmod(0o755)
    if sign:
        run(CODESIGN, "-s", "-", "--force", str(app))
    if finder_info:
        run("/usr/bin/xattr", "-wx", "com.apple.FinderInfo", "00 00 00 00 00 00 00 00 00 08 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00", str(app))
    return app


def cdhash(path):
    """The cdhash an ad hoc signature carries, as the text `cdhash H"..."` takes."""
    done = subprocess.run([CODESIGN, "-d", "-vvv", str(path)], capture_output=True, text=True)
    found = re.search(r"^CDHash=([0-9a-f]+)$", done.stderr, re.M)
    assert found, done.stderr
    return found.group(1)


def make_image(source, dmg, sign=True):
    """A small disk image of the folder, ad hoc signed when sign."""
    dmg = Path(dmg)
    run(HDIUTIL, "create", "-quiet", "-srcfolder", str(source), "-volname", "Facilitator", "-fs", "HFS+",
        "-format", "UDZO", "-ov", str(dmg))
    if sign:
        run(CODESIGN, "-s", "-", "--force", str(dmg))
    return dmg


def pinned(*paths):
    """A requirement the fixture passes and nothing else does: cdhash H"x" or cdhash H"y"."""
    return " or ".join('cdhash H"%s"' % cdhash(path) for path in paths)


def attached_under(root):
    """The mount points `hdiutil info` lists that are inside root, so a test can say that
    nothing of its own is left attached."""
    root = os.path.realpath(str(root))
    found = []
    for line in run(HDIUTIL, "info").stdout.splitlines():
        # a volume's line: /dev/diskNsM, its kind and its mount point, tab apart
        if line.startswith("/dev/") and "\t" in line:
            point = line.split("\t")[-1].strip()
            if point and os.path.realpath(point).startswith(root + os.sep):
                found.append(point)
    return found


class StandIn:
    """A server on 127.0.0.1 for the release answer and the file. routes maps a path to
    (status, headers, body) or to a function that answers the request itself."""

    def __init__(self):
        self.routes = {}
        self.asked = []
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                outer.asked.append(self.path)
                found = outer.routes.get(self.path)
                if found is None:
                    self.send_error(404)
                elif callable(found):
                    found(self)
                else:
                    status, headers, body = found
                    self.send_response(status)
                    for key, value in headers.items():
                        self.send_header(key, value)
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)

        class Server(http.server.ThreadingHTTPServer):
            daemon_threads = True

        self.server = Server(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        self.source = "http://127.0.0.1:%d" % self.port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()

    def release(self, version, files, digests=True, tag=None, asset_url=None):
        """The answer for v<version> naming each file in files ({name: bytes}) and serving it."""
        assets = []
        for name, body in files.items():
            asset = {"name": name, "size": len(body), "browser_download_url": asset_url or "%s/files/%s" % (self.source, name)}
            if digests:
                asset["digest"] = "sha256:" + hashlib.sha256(body).hexdigest()
            assets.append(asset)
            self.routes["/files/" + name] = (200, {"Content-Type": "application/octet-stream"}, body)
        self.routes["/releases/tags/" + (tag or "v" + version)] = (
            200, {"Content-Type": "application/json"}, json.dumps({"tag_name": "v" + version, "assets": assets}).encode())
