"""The installer that puts a pinned package's lockfile on disk with no npm and no
Node (app/agent_operator/fetch.py), against a small HTTP server on this machine
that stands in for the npm registry. Nothing leaves this machine.

  install    a small lockfile installs: each package lands at its lockfile key,
             the first folder of a tarball's paths is dropped whatever it is
             called, executable bits are kept, an aliased package lands where its
             key says (not its name), and a package marked peer is installed
  skipped    another system's or chip's package is never downloaded
  checked    a wrong sha512 is refused before anything is unpacked and leaves
             nothing; a missing or sha1 integrity is refused; another host is
             refused; an install script is refused; a lockfile that is not
             version 3, or does not match the exact pin, is refused
  unpacking  a path with .., an absolute path, a link out of the folder, a hard
             link out of it, a device file and a folder-escaping symbolic link
             through an earlier link are refused and leave nothing
  limits     a tarball past its size is refused; one that keeps arriving is never
             cut off for being slow, however long the whole takes, and one that
             stops arriving is given up after the gap, once it has had its tries
  retries    a tarball whose connection is reset, or closed short of the
             length it said, is downloaded again, up to
             three more times, after waits that grow with a little randomness,
             and the packages before it are not fetched again; a fourth drop
             is refused; a checksum that does not match is never tried again
  stalls     a tarball whose wait for bytes stalls (a server that never answers,
             a TLS handshake or a connect that never finishes, a download that
             goes quiet) is downloaded again, up to two more times, then finishes
             when a later try gets through; a server that never answers is given
             up after the three tries, with the stall's own words, and a drop and
             a stall each keep their own count
  agents     through agents.install: the stamp is written last and is absent
             after a failure, two installs at once make one, a pin folder npm
             made with its stamp still counts, an agent answered no is never
             downloaded

    python3 -B -m unittest tests/test_operator_fetch.py -v
"""

import base64
import contextlib
import hashlib
import io
import json
import os
import shutil
import socket
import stat
import struct
import sys
import tarfile
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agents  # noqa: E402
import fetch  # noqa: E402

THIS = fetch.this_machine()
OTHER = ("linux" if THIS[0] != "linux" else "darwin", "x64" if THIS[1] != "x64" else "arm64")


def tarball(files, top="package", extra=None):
    """A gzipped tarball of {path: text or (text, mode)} under the top folder; extra
    adds members made by hand, a list of TarInfo (with data) pairs."""
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w:gz") as tar:
        for path, body in sorted(files.items()):
            text, mode = body if isinstance(body, tuple) else (body, 0o644)
            data = text.encode()
            info = tarfile.TarInfo("%s/%s" % (top, path) if top else path)
            info.size, info.mode = len(data), mode
            tar.addfile(info, io.BytesIO(data))
        for info, data in extra or []:
            tar.addfile(info, io.BytesIO(data) if data is not None else None)
    return raw.getvalue()


def integrity(data):
    return "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()


class Registry(unittest.TestCase):
    """A scratch tree, with a server holding the tarballs, and a source folder
    holding the pinned package.json and package-lock.json."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-fetch-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        self.source = self.dir / "source"
        self.source.mkdir()
        self.target = self.dir / "agents" / "fake" / "0123456789abcdef"
        self.served = {}        # path -> bytes
        self.sleep = 0
        self.pace = None        # (bytes, seconds): the body is sent in pieces of this many bytes, this long apart
        self.quiet = None       # (bytes, seconds): this many bytes are sent, then nothing for this long
        self.silent = {}        # path -> how many requests for it get no answer for self.silence seconds before one is answered
        self.hushes = {}        # path -> how many requests for it go quiet half-way for self.silence seconds before one is answered
        self.silence = 5
        self.hold = threading.Event()   # the stand-in's own pauses wait on this, not on time.sleep (a test may not wait for time.sleep)
        self.drops = {}         # path -> how many requests for it are reset half-way before one is answered
        self.cuts = {}          # path -> how many requests for it are closed cleanly half-way before one is answered
        self.asked = []
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                owner.asked.append(self.path)
                owner.hold.wait(owner.sleep)
                data = owner.served.get(self.path)
                if data is None:
                    self.send_error(404)
                    return
                if owner.silent.get(self.path):
                    owner.silent[self.path] -= 1
                    owner.hold.wait(owner.silence)      # the connection is taken and nothing is answered, as a stalled handshake
                    return
                self.send_response(200)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                if owner.hushes.get(self.path):
                    owner.hushes[self.path] -= 1
                    self.wfile.write(data[:len(data) // 2])
                    self.wfile.flush()
                    owner.hold.wait(owner.silence)      # half of it, then not a byte
                    self.close_connection = True
                    return
                if owner.drops.get(self.path):
                    owner.drops[self.path] -= 1
                    self.wfile.write(data[:len(data) // 2])
                    self.wfile.flush()
                    # a close with a zero linger sends a reset, as a connection that drops does
                    self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
                    self.connection.close()
                    return
                if owner.cuts.get(self.path):
                    owner.cuts[self.path] -= 1
                    self.wfile.write(data[:len(data) // 2])
                    self.wfile.flush()
                    self.close_connection = True        # an ordinary close, short of the length it said
                    return
                try:
                    if owner.quiet:
                        first, wait = owner.quiet
                        self.wfile.write(data[:first])
                        self.wfile.flush()
                        owner.hold.wait(wait)
                    elif owner.pace:
                        piece, wait = owner.pace
                        for at in range(0, len(data), piece):
                            self.wfile.write(data[at:at + piece])
                            self.wfile.flush()
                            time.sleep(wait)
                    else:
                        self.wfile.write(data)
                except OSError:
                    pass

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.addCleanup(self.hold.set)      # runs first: a pause still going ends, so nothing waits on it
        self.base = "http://127.0.0.1:%d/" % self.server.server_address[1]

    def put(self, name, data):
        """Serve data at /name.tgz; the entry that names it."""
        self.served["/%s.tgz" % name] = data
        return {"resolved": "%s%s.tgz" % (self.base, name), "integrity": integrity(data)}

    def lock(self, packages, version=3, pin=None, **root):
        pin = pin or {"acp": "1.0.0"}
        (self.source / "package.json").write_text(json.dumps({"name": "fake", "dependencies": pin}))
        (self.source / "package-lock.json").write_text(json.dumps({
            "name": "fake", "lockfileVersion": version,
            "packages": dict({"": {"name": "fake", "dependencies": root.get("root", pin)}}, **packages)}))

    def install(self, **given):
        args = {"machine": THIS, "registry": self.base}
        args.update(given)
        fetch.install_pin(self.source, self.target, **args)

    def refused(self, pattern, **given):
        with self.assertRaisesRegex(fetch.FetchError, pattern):
            self.install(**given)

    @contextlib.contextmanager
    def not_waited_for(self):
        """The waits the installer makes, recorded and not waited for (the stand-in registry's own
        pauses wait on self.hold, which this does not touch)."""
        waits = []
        with mock.patch.object(fetch.time, "sleep", side_effect=lambda seconds: seconds and waits.append(seconds)):
            yield waits

    def tree(self):
        return sorted(str(p.relative_to(self.target)) for p in self.target.rglob("*")) if self.target.exists() else []

    def nothing_left(self):
        self.assertEqual([p for p in self.tree() if p.startswith("node_modules")], [])
        self.assertEqual([p.name for p in self.target.parent.iterdir() if p.name.startswith(".fetch-")], [])


class Install(Registry):
    def test_a_small_lockfile_installs_each_package_at_its_key(self):
        acp = self.put("acp", tarball({"dist/index.js": "// acp\n", "package.json": "{}"}))
        zod = self.put("zod", tarball({"index.js": "// zod\n"}))
        self.lock({"node_modules/acp": dict(acp, version="1.0.0"),
                   "node_modules/zod": dict(zod, version="3.0.0", peer=True),
                   "node_modules/acp/node_modules/nested": dict(zod, version="3.0.0")})
        self.install()
        self.assertEqual((self.target / "node_modules/acp/dist/index.js").read_text(), "// acp\n")
        self.assertEqual((self.target / "node_modules/zod/index.js").read_text(), "// zod\n")
        self.assertEqual((self.target / "node_modules/acp/node_modules/nested/index.js").read_text(), "// zod\n")
        self.assertEqual(sorted(self.asked), ["/acp.tgz", "/zod.tgz", "/zod.tgz"])
        self.assertEqual([p for p in self.target.parent.iterdir() if p.name.startswith(".fetch-")], [])

    def test_the_first_folder_of_a_tarball_is_dropped_whatever_it_is_called(self):
        data = self.put("odd", tarball({"index.js": "// odd\n"}, top="not-package"))
        self.lock({"node_modules/odd": dict(data, version="1.0.0")}, pin={"odd": "1.0.0"})
        self.install()
        self.assertEqual((self.target / "node_modules/odd/index.js").read_text(), "// odd\n")

    def test_an_aliased_package_lands_at_its_key_not_its_name(self):
        data = self.put("codex-1.0.0-darwin-arm64", tarball({"vendor/triple/bin/codex": ("#!x\n", 0o755)}))
        entry = dict(data, name="@openai/codex", version="1.0.0-%s-%s" % THIS)
        self.lock({"node_modules/@openai/codex-%s-%s" % THIS: entry}, pin={"@openai/codex": "1.0.0"})
        self.install()
        self.assertTrue((self.target / ("node_modules/@openai/codex-%s-%s/vendor/triple/bin/codex" % THIS)).is_file())
        self.assertFalse((self.target / "node_modules/@openai/codex").exists())

    def test_executable_bits_are_kept_and_no_other_is_added(self):
        data = self.put("acp", tarball({"bin/run": ("#!/bin/sh\n", 0o755), "lib.js": ("x", 0o644),
                                        "secret": ("x", 0o600)}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.install()
        mode = lambda name: stat.S_IMODE((self.target / "node_modules/acp" / name).stat().st_mode)  # noqa: E731
        self.assertEqual(mode("bin/run"), 0o755)
        self.assertEqual(mode("lib.js"), 0o644)
        self.assertEqual(mode("secret"), 0o644)
        self.assertEqual(sorted(p.name for p in (self.target / "node_modules/acp").iterdir()), ["bin", "lib.js", "secret"])

    def test_no_bin_link_is_made_and_no_script_is_run(self):
        data = self.put("acp", tarball({"package.json": json.dumps({"bin": {"acp": "cli.js"},
                                                                    "scripts": {"postinstall": "touch ran"}}),
                                        "cli.js": "x"}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.install()
        self.assertFalse((self.target / "node_modules/.bin").exists())
        self.assertFalse((self.target / "node_modules/acp/ran").exists())

    def test_another_systems_package_is_skipped_and_never_downloaded(self):
        mine = self.put("mine", tarball({"index.js": "mine"}))
        theirs = self.put("theirs", tarball({"index.js": "theirs"}))
        self.lock({"node_modules/mine": dict(mine, version="1.0.0", os=[THIS[0]], cpu=[THIS[1]]),
                   "node_modules/other-os": dict(theirs, version="1.0.0", os=[OTHER[0]]),
                   "node_modules/other-cpu": dict(theirs, version="1.0.0", cpu=[OTHER[1]]),
                   "node_modules/both": dict(mine, version="1.0.0", os=["win32", THIS[0]], cpu=["ia32", THIS[1]])})
        self.install()
        self.assertEqual(sorted(p.name for p in (self.target / "node_modules").iterdir()), ["both", "mine"])
        self.assertNotIn("/theirs.tgz", self.asked)

    def test_both_linux_builds_install_when_no_libc_is_named(self):
        one = self.put("musl", tarball({"index.js": "musl"}))
        two = self.put("glibc", tarball({"index.js": "glibc"}))
        self.lock({"node_modules/pkg-linux-x64": dict(two, version="1.0.0", os=["linux"], cpu=["x64"]),
                   "node_modules/pkg-linux-x64-musl": dict(one, version="1.0.0", os=["linux"], cpu=["x64"])})
        self.install(machine=("linux", "x64"))
        self.assertEqual(sorted(p.name for p in (self.target / "node_modules").iterdir()),
                         ["pkg-linux-x64", "pkg-linux-x64-musl"])

    def test_an_install_runs_again_over_a_cut_off_one(self):
        data = self.put("acp", tarball({"index.js": "new"}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        (self.target / "node_modules/acp").mkdir(parents=True)
        (self.target / "node_modules/acp/stale.js").write_text("stale")
        self.install()
        self.assertEqual(self.tree(), ["node_modules", "node_modules/acp", "node_modules/acp/index.js"])


class Refused(Registry):
    def test_a_wrong_sha512_is_refused_before_unpacking_and_leaves_nothing(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        data["integrity"] = integrity(b"something else")
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        with mock.patch.object(fetch, "_unpack", side_effect=AssertionError("unpacked")):
            self.refused(r"^node_modules/acp did not match its checksum, so nothing from it was unpacked$")
        self.nothing_left()

    def test_a_later_package_that_fails_removes_what_the_earlier_ones_made(self):
        good = self.put("good", tarball({"index.js": "x"}))
        bad = self.put("bad", tarball({"index.js": "x"}))
        bad["integrity"] = integrity(b"no")
        self.lock({"node_modules/a-good": dict(good, version="1.0.0"), "node_modules/b-bad": dict(bad, version="1.0.0")})
        self.refused("b-bad did not match")
        self.nothing_left()

    def test_a_missing_or_old_integrity_is_refused(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        for bad in (None, "sha1-" + base64.b64encode(hashlib.sha1(b"x").digest()).decode(), "sha512-short", 5):
            entry = dict(data, version="1.0.0")
            if bad is None:
                del entry["integrity"]
            else:
                entry["integrity"] = bad
            self.lock({"node_modules/acp": entry})
            self.refused("has no sha512 integrity to check")
        self.assertEqual(self.asked, [])

    def test_another_host_is_refused_without_a_request(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        data["resolved"] = "https://evil.example/acp.tgz"
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.refused("^node_modules/acp does not come from the npm registry$")
        data["resolved"] = self.base.replace("127.0.0.1", "localhost") + "acp.tgz"
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.refused("does not come from the npm registry")
        self.assertEqual(self.asked, [])

    def test_production_takes_only_the_npm_registry(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.assertEqual(fetch.REGISTRY, "https://registry.npmjs.org/")
        with self.assertRaisesRegex(fetch.FetchError, "does not come from the npm registry"):
            fetch.install_pin(self.source, self.target, THIS)       # no registry given: the real one only
        self.assertEqual(self.asked, [])

    def test_a_package_with_an_install_script_is_refused(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0", hasInstallScript=True)})
        self.refused("has an install script, which is never run")
        self.assertEqual(self.asked, [])

    def test_a_lockfile_that_is_not_version_3_or_does_not_match_the_pin_is_refused(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        entry = {"node_modules/acp": dict(data, version="1.0.0")}
        self.lock(entry, version=2)
        self.refused("not a version 3 lockfile")
        self.lock(entry, root={"acp": "1.0.1"})
        self.refused("does not match the exact version pinned")
        self.lock(entry, pin={"acp": "^1.0.0"}, root={"acp": "^1.0.0"})
        self.refused("does not match the exact version pinned")
        self.lock(entry, pin={"acp": "1.0.0"}, root={"other": "2.0.0"})
        self.refused("does not match the exact version pinned")
        (self.source / "package-lock.json").write_text("not json")
        self.refused("could not be read")
        self.assertEqual(self.asked, [])

    def test_a_lockfile_key_outside_node_modules_is_refused(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        for key in ("../escape", "node_modules/../../escape", "/abs"):
            self.lock({key: dict(data, version="1.0.0")})
            self.refused("not allowed")
        self.assertEqual(self.asked, [])

    def test_a_missing_package_is_a_plain_refusal(self):
        self.lock({"node_modules/gone": {"resolved": self.base + "gone.tgz", "integrity": integrity(b"x"),
                                         "version": "1.0.0"}})
        self.refused(r"^node_modules/gone could not be downloaded \(the server said 404\)$")
        self.nothing_left()

    def test_a_redirect_is_not_followed(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        with mock.patch.object(fetch, "_NoRedirect", fetch._NoRedirect):
            self.served["/acp.tgz"] = b""
        self.assertTrue(issubclass(fetch._NoRedirect, fetch.urllib.request.HTTPRedirectHandler))
        self.assertIsNone(fetch._NoRedirect().redirect_request(None, None, 302, "x", {}, "http://elsewhere/"))


class Unpacking(Registry):
    def one(self, **made):
        data = self.put("acp", tarball(made.get("files", {"index.js": "x"}), extra=made.get("extra")))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})

    def member(self, name, kind, linkname="", data=None):
        info = tarfile.TarInfo(name)
        info.type = kind
        info.linkname = linkname
        info.mode = 0o644
        if data is not None:
            info.size = len(data)
        return info, data

    def test_a_path_with_dot_dot_is_refused(self):
        self.one(files={"index.js": "x", "../../escape.js": "x"})
        self.refused("holds a path that leaves its folder")
        self.nothing_left()
        self.assertFalse((self.dir / "escape.js").exists())
        self.assertFalse((self.target.parent / "escape.js").exists())

    def test_an_absolute_path_is_refused(self):
        self.one(extra=[self.member("/etc/escape.js", tarfile.REGTYPE, data=b"x")])
        self.refused("holds a path that leaves its folder")
        self.nothing_left()

    def test_a_link_out_of_the_folder_is_refused(self):
        for linkname in ("../../../outside", "/etc/passwd"):
            self.one(extra=[self.member("package/link", tarfile.SYMTYPE, linkname)])
            self.refused("holds a link that points outside its folder")
            self.nothing_left()

    def test_a_hard_link_out_of_the_folder_is_refused(self):
        for linkname in ("package/../../outside", "/etc/passwd", "outside"):
            self.one(extra=[self.member("package/link", tarfile.LNKTYPE, linkname)])
            self.refused("holds a link that points outside its folder")
            self.nothing_left()

    def test_a_write_through_an_earlier_link_is_refused(self):
        # a link inside the folder is allowed; one that points out is not, so a later file cannot pass through it
        self.one(extra=[self.member("package/inner", tarfile.SYMTYPE, "../../.."),
                        self.member("package/inner/escape.js", tarfile.REGTYPE, data=b"x")])
        self.refused("holds a link that points outside its folder")
        self.assertFalse((self.target.parent / "escape.js").exists())
        self.nothing_left()

    def test_a_device_file_and_a_fifo_are_refused(self):
        for kind in (tarfile.CHRTYPE, tarfile.BLKTYPE, tarfile.FIFOTYPE):
            self.one(extra=[self.member("package/dev", kind)])
            self.refused("holds something that is not a file or a link")
            self.nothing_left()

    def test_a_link_inside_the_folder_is_made(self):
        self.one(extra=[self.member("package/alias.js", tarfile.SYMTYPE, "index.js"),
                        self.member("package/same.js", tarfile.LNKTYPE, "package/index.js")])
        self.install()
        self.assertEqual((self.target / "node_modules/acp/alias.js").read_text(), "x")
        self.assertEqual((self.target / "node_modules/acp/same.js").read_text(), "x")

    def test_a_tarball_that_is_not_a_tarball_is_refused(self):
        data = self.put("acp", b"not a tarball")
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.refused("could not be unpacked")
        self.nothing_left()


class Limits(Registry):
    def test_a_tarball_past_its_size_is_refused(self):
        data = self.put("acp", tarball({"index.js": "x" * 5000}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        with mock.patch.object(fetch, "MAX_TARBALL", 100):
            self.refused("is larger than the 0 MB allowed|is larger than")
        self.nothing_left()

    def test_what_a_tarball_unpacks_to_is_capped(self):
        data = self.put("acp", tarball({"index.js": "x" * 5000}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        with mock.patch.object(fetch, "MAX_UNPACKED", 100):
            self.refused("unpacks to more than")
        self.nothing_left()

    def test_a_tarball_that_sends_nothing_for_the_gap_is_given_up_after_its_tries(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.sleep = 30
        began = time.monotonic()
        with self.not_waited_for() as waits:
            self.refused("did not finish downloading: nothing arrived for 1 seconds", stall=1)
        took = time.monotonic() - began
        self.assertEqual(self.asked, ["/acp.tgz"] * 3)      # the first try and two more, each given up at the gap
        self.assertEqual(len(waits), 2)
        self.assertGreater(took, 2.9)
        self.assertLess(took, 10)
        self.nothing_left()

    def test_a_slow_download_that_keeps_arriving_is_never_cut_off_for_taking_long(self):
        # a whole of about 3 seconds, three times the gap of 1: every piece comes well inside the gap
        text = base64.b64encode(os.urandom(30000)).decode()
        data = self.put("acp", tarball({"index.js": text}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.pace = (len(self.served["/acp.tgz"]) // 15 + 1, 0.2)
        seen = []
        began = time.monotonic()
        self.install(stall=1, progress=seen.append)
        self.assertGreater(time.monotonic() - began, 2.5)
        self.assertEqual(self.asked, ["/acp.tgz"])
        self.assertEqual(seen[-1], len(self.served["/acp.tgz"]))
        self.assertEqual((self.target / "node_modules/acp/index.js").read_text(), text)
        self.assertEqual([p.name for p in self.target.parent.iterdir() if p.name.startswith(".fetch-")], [])

    def test_a_download_that_stops_arriving_is_given_up_after_the_gap_and_leaves_nothing(self):
        data = self.put("acp", tarball({"index.js": base64.b64encode(os.urandom(30000)).decode()}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        self.quiet = (len(self.served["/acp.tgz"]) // 2, 5)     # half of it, then not a byte for 5 seconds
        began = time.monotonic()
        with self.assertRaises(fetch.FetchError) as got, self.not_waited_for():
            self.install(stall=1)
        took = time.monotonic() - began
        self.assertEqual(str(got.exception), "node_modules/acp did not finish downloading: nothing arrived for 1 seconds")
        self.assertEqual((got.exception.why, got.exception.dropped, got.exception.stalled), ("network", False, True))
        self.assertGreater(took, 2.9)
        self.assertLess(took, 10)
        self.assertEqual(self.asked, ["/acp.tgz"] * 3)      # the first try and two more, each given up at the gap
        self.nothing_left()

    def test_a_wrong_checksum_after_a_slow_download_is_still_refused_and_deleted(self):
        data = self.put("acp", tarball({"index.js": "x" * 3000}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0", integrity=integrity(b"other"))})
        self.pace = (len(self.served["/acp.tgz"]) // 5 + 1, 0.2)
        self.refused("did not match its checksum", stall=1)
        self.nothing_left()


class Retries(Registry):
    def two(self):
        """Two packages, the first of which is fetched whole before the second's connection drops."""
        a = self.put("a", tarball({"index.js": "// a\n" * 3000}))
        b = self.put("b", tarball({"index.js": "// b\n" * 3000}))
        self.lock({"node_modules/a": dict(a, version="1.0.0"), "node_modules/b": dict(b, version="1.0.0")})

    def installs_with(self, drops, **given):
        """install, with the waits it made."""
        self.drops = {"/b.tgz": drops}
        with self.not_waited_for() as waits:
            self.install(**given)
        return waits

    def test_a_connection_that_drops_is_tried_again_and_the_install_finishes(self):
        self.two()
        waits = self.installs_with(3)       # reset three times: the three tries more are all it needs
        self.assertEqual((self.target / "node_modules/b/index.js").read_text(), "// b\n" * 3000)
        self.assertEqual(self.asked.count("/b.tgz"), 4)
        self.assertEqual(self.asked.count("/a.tgz"), 1, "a package already fetched was fetched again")
        self.assertEqual(len(waits), 3)
        for before, after in zip(waits, waits[1:]):
            self.assertGreater(after, before, "the waits did not grow")
        for wait, base in zip(waits, (2, 4, 8)):
            self.assertTrue(0.75 * base <= wait <= 1.25 * base, (wait, base))
        self.assertEqual([p for p in self.target.parent.iterdir() if p.name.startswith(".fetch-")], [])

    def test_the_waits_are_not_the_same_every_time(self):
        self.two()
        firsts = set()
        for _ in range(5):
            firsts.add(self.installs_with(1)[0])
            self.drops = {}
        self.assertGreater(len(firsts), 1)

    def test_a_connection_closed_short_of_its_length_is_a_drop_and_not_a_checksum(self):
        self.two()
        self.cuts = {"/b.tgz": 2}
        with self.not_waited_for() as waits:
            self.install()
        self.assertEqual((self.target / "node_modules/b/index.js").read_text(), "// b\n" * 3000)
        self.assertEqual((self.asked.count("/a.tgz"), self.asked.count("/b.tgz"), len(waits)), (1, 3, 2))
        self.cuts = {"/b.tgz": 4}
        with self.assertRaises(fetch.FetchError) as got, self.not_waited_for():
            self.install()
        self.assertEqual((got.exception.why, got.exception.dropped), ("network", True))

    def test_a_fourth_drop_is_refused_as_a_network_failure_and_leaves_nothing(self):
        self.two()
        with self.assertRaises(fetch.FetchError) as got:
            self.installs_with(4)       # the waits are not waited for
        self.assertEqual(got.exception.why, "network")
        self.assertEqual(self.asked.count("/b.tgz"), 4)
        self.nothing_left()

    def test_a_checksum_that_does_not_match_is_never_tried_again(self):
        data = self.put("acp", tarball({"index.js": "x"}))
        data["integrity"] = integrity(b"something else")
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})
        with self.not_waited_for() as waits:
            self.refused(r"did not match its checksum")
        self.assertEqual(waits, [])
        self.assertEqual(self.asked, ["/acp.tgz"])

    def test_an_error_the_server_answers_with_is_not_a_drop(self):
        self.lock({"node_modules/acp": dict(self.put("acp", tarball({"index.js": "x"})), version="1.0.0")})
        del self.served["/acp.tgz"]
        with self.not_waited_for() as waits:
            self.refused("the server said 404")
        self.assertEqual(waits, [])
        self.assertEqual(self.asked, ["/acp.tgz"])


class Stalls(Registry):
    """A wait that stalls (nothing arrives for the gap) is tried again, up to STALL_RETRIES times, as a
    dropped connection is, and the stall's own words come when the tries run out. The gap is 1 second
    here; the waits between tries are recorded and not waited for."""

    def two(self):
        """Two packages, the first of which is fetched whole before the second's wait stalls."""
        a = self.put("a", tarball({"index.js": "// a\n" * 3000}))
        b = self.put("b", tarball({"index.js": "// b\n" * 3000}))
        self.lock({"node_modules/a": dict(a, version="1.0.0"), "node_modules/b": dict(b, version="1.0.0")})

    def finished(self):
        self.assertEqual((self.target / "node_modules/a/index.js").read_text(), "// a\n" * 3000)
        self.assertEqual((self.target / "node_modules/b/index.js").read_text(), "// b\n" * 3000)
        self.assertEqual([p for p in self.target.parent.iterdir() if p.name.startswith(".fetch-")], [])

    def test_a_server_that_does_not_answer_twice_is_tried_again_and_the_install_finishes(self):
        self.two()
        self.silent = {"/b.tgz": 2}
        began = time.monotonic()
        with self.not_waited_for() as waits:
            self.install(stall=1)
        self.assertGreater(time.monotonic() - began, 1.9)       # two whole gaps were waited out
        self.assertEqual(self.asked.count("/b.tgz"), 3)
        self.assertEqual(self.asked.count("/a.tgz"), 1, "a package already fetched was fetched again")
        self.assertEqual(len(waits), 2)
        for wait, base in zip(waits, (2, 4)):
            self.assertTrue(0.75 * base <= wait <= 1.25 * base, (wait, base))
        self.finished()

    def test_a_download_that_goes_quiet_half_way_is_tried_again_from_the_start_and_finishes(self):
        self.two()
        self.hushes = {"/b.tgz": 1}
        seen = []
        with self.not_waited_for() as waits:
            self.install(stall=1, progress=seen.append)
        self.assertEqual(self.asked.count("/b.tgz"), 2)
        self.assertEqual(len(waits), 1)
        self.finished()
        self.assertEqual(seen[-1], len(self.served["/a.tgz"]) + len(self.served["/b.tgz"]))

    def test_a_connect_or_handshake_that_times_out_is_tried_again(self):
        # what the Windows test PC met: a small package's TLS handshake stalled, once, and the install stopped
        self.two()
        real = urllib.request.OpenerDirector.open
        left = [2]

        def open_(opener, request, *args, **given):
            if request.full_url.endswith("/b.tgz") and left[0]:
                left[0] -= 1
                raise urllib.error.URLError(socket.timeout("_ssl.c:1015: The handshake operation timed out"))
            return real(opener, request, *args, **given)

        with mock.patch.object(urllib.request.OpenerDirector, "open", open_), self.not_waited_for() as waits:
            self.install()
        self.assertEqual((left, len(waits)), ([0], 2))
        self.assertEqual(self.asked.count("/b.tgz"), 1)     # the two tries before it never reached the server
        self.finished()

    def test_a_server_that_never_answers_is_given_up_after_the_tries_with_the_stalls_words(self):
        self.two()
        self.silent = {"/b.tgz": 99}
        with self.assertRaises(fetch.FetchError) as got, self.not_waited_for() as waits:
            self.install(stall=1)
        self.assertEqual(str(got.exception), "node_modules/b did not finish downloading: nothing arrived for 1 seconds")
        self.assertEqual((got.exception.why, got.exception.dropped, got.exception.stalled), ("network", False, True))
        self.assertEqual(self.asked.count("/b.tgz"), 1 + fetch.STALL_RETRIES)
        self.assertEqual(fetch.STALL_RETRIES, 2)
        self.assertEqual(len(waits), fetch.STALL_RETRIES)
        self.assertEqual(self.asked.count("/a.tgz"), 1)
        self.nothing_left()

    def test_a_tls_handshake_that_never_answers_is_given_up_after_the_tries(self):
        stop = threading.Event()
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(8)
        listener.settimeout(0.2)
        kept = []

        def take():
            while not stop.is_set():
                try:
                    kept.append(listener.accept()[0])       # taken, and the hello never answered
                except OSError:
                    pass

        thread = threading.Thread(target=take, daemon=True)
        thread.start()

        def close():
            stop.set()
            thread.join(5)
            for connection in kept:
                connection.close()
            listener.close()

        self.addCleanup(close)
        base = "https://127.0.0.1:%d/" % listener.getsockname()[1]
        self.lock({"node_modules/a": {"resolved": base + "a.tgz", "integrity": integrity(b"a"), "version": "1.0.0"}})
        began = time.monotonic()
        with self.assertRaises(fetch.FetchError) as got, self.not_waited_for():
            self.install(stall=1, registry=base)
        self.assertEqual(str(got.exception), "node_modules/a did not finish downloading: nothing arrived for 1 seconds")
        self.assertEqual(len(kept), 3)
        self.assertGreater(time.monotonic() - began, 2.9)
        self.assertLess(time.monotonic() - began, 10)
        self.nothing_left()

    def test_a_drop_and_a_stall_each_keep_their_own_count(self):
        self.two()
        self.drops = {"/b.tgz": 3}
        self.silent = {"/b.tgz": 2}
        with self.not_waited_for() as waits:
            self.install(stall=1)
        self.assertEqual(self.asked.count("/b.tgz"), 6)
        self.assertEqual(len(waits), 5)
        self.finished()

    def test_drops_are_still_tried_again_three_times_and_no_more(self):
        self.two()
        self.drops = {"/b.tgz": 99}
        with self.assertRaises(fetch.FetchError) as got, self.not_waited_for() as waits:
            self.install(stall=1)
        self.assertEqual((got.exception.why, got.exception.dropped, got.exception.stalled), ("network", True, False))
        self.assertEqual((self.asked.count("/b.tgz"), len(waits)), (1 + fetch.RETRIES, fetch.RETRIES))
        self.nothing_left()


class ThroughAgents(Registry):
    """agents.install with the real fetch, the registry address the test's own."""

    def setUp(self):
        super().setUp()
        self.checkout = self.dir / "checkout"
        self.package = self.checkout / "agents" / "fake"
        self.package.mkdir(parents=True)
        self.source = self.package
        self.operator = self.dir / "operator"
        self.operator.mkdir()
        self.entry = {"label": "The fake agent", "package": "agents/fake", "program": "node_modules/acp/index.js"}
        patch = mock.patch.object(fetch, "REGISTRY", self.base)     # the address production never changes
        patch.start()
        self.addCleanup(patch.stop)
        data = self.put("acp", tarball({"index.js": "// acp\n"}))
        self.lock({"node_modules/acp": dict(data, version="1.0.0")})

    def pin(self):
        sha = hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()
        return self.operator / "agents" / "fake" / sha[:16], sha

    def install_agent(self):
        return agents.install("fake", self.entry, self.operator, self.checkout)

    def test_the_pin_folder_holds_the_package_and_the_stamp_last(self):
        pin, sha = self.pin()
        order = []
        real = agents._private_write

        def stamp(path, text):
            order.append((sorted(p.name for p in path.parent.iterdir()), text.strip()))
            real(path, text)

        with mock.patch.object(agents, "_private_write", side_effect=stamp):
            self.assertEqual(self.install_agent(), pin)
        self.assertEqual(order, [(["node_modules", "package-lock.json", "package.json"], sha)])
        self.assertEqual((pin / agents.STAMP).read_text().strip(), sha)
        self.assertEqual((pin / "node_modules/acp/index.js").read_text(), "// acp\n")
        self.assertEqual(agents.installed("fake", self.entry, folder=self.operator, base=self.checkout), pin)

    def test_no_stamp_after_a_failure_and_the_next_try_finishes_it(self):
        pin, _ = self.pin()
        good = self.served["/acp.tgz"]
        self.served["/acp.tgz"] = tarball({"index.js": "// other\n"})       # no longer what the lockfile says
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Facilitator's copy of The fake agent could not be "
                                                             r"downloaded: node_modules/acp did not match its "
                                                             r"checksum, so nothing from it was unpacked\.$") as raised:
            self.install_agent()
        self.assertEqual(raised.exception.kind, "install")
        self.assertFalse((pin / agents.STAMP).exists())
        self.assertFalse((pin / "node_modules").exists())
        self.assertIsNone(agents.installed("fake", self.entry, folder=self.operator, base=self.checkout))
        self.served["/acp.tgz"] = good
        self.assertEqual(self.install_agent(), pin)
        self.assertTrue((pin / agents.STAMP).exists())

    def test_a_server_that_never_answers_gives_the_stalls_words_after_the_tries(self):
        self.sleep = 30
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Facilitator's copy of The fake agent could not be "
                                                             r"downloaded: node_modules/acp did not finish "
                                                             r"downloading: nothing arrived for 1 seconds\.$") as raised, \
                mock.patch.object(fetch.time, "sleep"):
            agents.install("fake", self.entry, self.operator, self.checkout, stall=1)
        self.assertEqual((raised.exception.kind, raised.exception.why), ("install", "network"))
        self.assertEqual(self.asked, ["/acp.tgz"] * 3)

    def test_two_installs_at_once_make_one(self):
        self.sleep = 1
        out, errors = [], []

        def go():
            try:
                out.append(self.install_agent())
            except Exception as problem:
                errors.append(problem)

        threads = [threading.Thread(target=go) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(60)
        self.assertEqual(errors, [])
        self.assertEqual(out, [self.pin()[0]] * 2)
        self.assertEqual(self.asked, ["/acp.tgz"])      # the second found the first's work

    def test_a_pin_folder_npm_made_with_its_stamp_counts_as_installed(self):
        pin, sha = self.pin()
        (pin / "node_modules/acp").mkdir(parents=True)
        (pin / "node_modules/acp/index.js").write_text("// made by npm\n")
        (pin / agents.STAMP).write_text(sha + "\n")
        self.assertEqual(self.install_agent(), pin)
        self.assertEqual(self.asked, [])
        self.assertEqual((pin / "node_modules/acp/index.js").read_text(), "// made by npm\n")

    def test_an_agent_answered_no_is_never_downloaded(self):
        table = {"claude": dict(self.entry, node=22, claude_code="x"), "codex": dict(self.entry, node=22)}
        agents.write_chosen(self.operator, {"claude": False, "codex": False})
        with self.assertRaisesRegex(agents.AgentUnavailable, "knows no agent it can choose"):
            agents.choose(table, {}, self.checkout, self.operator)
        self.assertEqual(self.asked, [])


if __name__ == "__main__":
    unittest.main()
