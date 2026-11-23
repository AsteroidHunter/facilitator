"""The downloads the agents wait on: this Mac's operator downloads ahead the copy
of each agent the person uses that is missing (lanes.Lanes.finish_installs), says
with each poll how far that is (agents.Downloads, agent_operator.py), and the board
hands it to the pages in the readings they already take (server.py, the downloads
the agents wait on), which cover the board until the copies are there
(setupView in card-logic.js, tested in setup-view-unit.test.cts). Nothing here
leaves this machine: a small HTTP server on it stands in for the npm registry, and
the agent started is the scripted one (fixtures/fake_acp_agent.py).

  bytes   install_pin says the bytes it has brought as they come, and pin_size,
          asked first, how many it is to bring, from the registry's answer to a
          request for the first byte of each tarball (the total in its
          Content-Range, as the npm registry tells it, which sends no
          Content-Length to a HEAD request) or else to a HEAD request, and nothing
          when one cannot be told
  why     a download that stopped says which kind of trouble it was: no answer,
          the server's error, a checksum that does not match, a full disk
  run     each copy missing is set out in order before the thread starts, one
          downloads at a time, the bytes are counted across all of them, and the
          run ends ready, or failed with the first copy and why; a copy a start
          installed since counts as ready; one run at a time; a pin a pull moved
          is looked for and downloaded, and a pin that failed is not tried again
          until the person asks
  update  a pin that moved while an older working copy of the agent is on disk is
          downloaded and never told: no run in the poll for the pages to cover the
          board for, no start waits for it, tidy keeps the older copy, and a first
          setup (no copy on disk) is told in full as before; with one agent of
          each kind, only the first setup's is told, in its own bytes
  poll    each poll says how the run stands, and is short while it runs; an
          answer saying again starts the run again
  board   the board keeps what a poll says, in the shape the pages read, only from
          an operator of SETUP_VERSION on and only while it is connected; Try
          again is asked once, and the readings say so until the operator answers
  covered against a scratch board on a free pair of ports with its lock on and
          the operator in a thread of this test: /state and the phone's live
          section carry the run while it downloads, its bytes moving every second;
          a card's message sent meanwhile is answered once the copy is there, with
          no reply saying the agent could not start; a run that fails says why,
          and Try again from the page runs it once more

    python3 -B -m unittest tests/test_operator_setup.py -v
"""

import asyncio
import base64
import hashlib
import io
import json
import os
import secrets
import shutil
import sys
import tarfile
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "agent_operator"))

import agent_operator  # noqa: E402
import agents  # noqa: E402
import fetch  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
THIS = fetch.this_machine()


def tarball(files):
    """A gzipped tarball of {path: text or (text, mode)} under package/."""
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w:gz") as tar:
        for path, body in sorted(files.items()):
            text, mode = body if isinstance(body, tuple) else (body, 0o644)
            data = text.encode()
            info = tarfile.TarInfo("package/" + path)
            info.size, info.mode = len(data), mode
            tar.addfile(info, io.BytesIO(data))
    return raw.getvalue()


def filler(kilobytes):
    """Text that gzip cannot shrink much, so a tarball of it is about this big."""
    return base64.b64encode(secrets.token_bytes(kilobytes * 768)).decode()


def integrity(data):
    return "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()


class Registry:
    """An HTTP server on this machine standing in for the npm registry: GET and
    HEAD for each tarball it holds, each piece of a GET sent pause seconds apart.
    A GET for the first byte alone (Range: bytes=0-0) is answered 206 with the
    total in Content-Range, as the npm registry does, unless ranges is off, and
    is then written down as ("RANGE", path), never as a GET."""

    def __init__(self):
        self.served = {}        # path -> bytes
        self.heads = {}         # path -> what a HEAD says instead: None for no Content-Length, an int for a status
        self.ranges = True      # whether a request for a byte range is answered as one, or with the whole file
        self.pause = 0
        self.asked = []
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def answer(self, body):
                first = self.command == "GET" and owner.ranges and self.headers.get("Range") == "bytes=0-0"
                owner.asked.append(("RANGE" if first else self.command, self.path))
                data = owner.served.get(self.path)
                said = owner.heads.get(self.path, "size") if self.command == "HEAD" else "size"
                if data is None or isinstance(said, int):
                    self.send_response(said if isinstance(said, int) else 404)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                if first:
                    self.send_response(206)
                    self.send_header("Content-Range", "bytes 0-0/%d" % len(data))
                    self.send_header("Content-Length", "1")
                    self.end_headers()
                    self.wfile.write(data[:1])
                    return
                self.send_response(200)
                if said == "size":
                    self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                if not body:
                    return
                try:
                    for at in range(0, len(data), fetch.CHUNK):
                        self.wfile.write(data[at:at + fetch.CHUNK])
                        self.wfile.flush()
                        time.sleep(owner.pause)
                except OSError:
                    pass

            def do_GET(self):
                self.answer(True)

            def do_HEAD(self):
                self.answer(False)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = "http://127.0.0.1:%d/" % self.server.server_address[1]

    def close(self):
        self.server.shutdown()
        self.server.server_close()

    def put(self, name, data):
        """data served at /name.tgz; the lockfile entry that names it."""
        self.served["/%s.tgz" % name] = data
        return {"version": "1.0.0", "resolved": "%s%s.tgz" % (self.base, name), "integrity": integrity(data)}


def write_lock(folder, packages, name="fake"):
    """package.json and package-lock.json in folder, pinning each {name: entry};
    another name makes another pin of the same packages."""
    folder.mkdir(parents=True, exist_ok=True)
    pins = {name: "1.0.0" for name in packages}
    (folder / "package.json").write_text(json.dumps({"name": name, "dependencies": pins}))
    (folder / "package-lock.json").write_text(json.dumps({
        "name": name, "lockfileVersion": 3,
        "packages": dict({"": {"name": "fake", "dependencies": pins}},
                         **{"node_modules/" + name: entry for name, entry in packages.items()})}))


class WithRegistry(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-setup-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.registry = Registry()
        self.addCleanup(self.registry.close)
        patch = mock.patch.object(fetch, "REGISTRY", self.registry.base)     # the address production never changes
        patch.start()
        self.addCleanup(patch.stop)


# ---- bytes and why ------------------------------------------------------------------------

class Bytes(WithRegistry):
    def setUp(self):
        super().setUp()
        self.source = self.dir / "source"
        self.target = self.dir / "agents" / "fake" / "0123456789abcdef"
        self.a = tarball({"index.js": filler(300)})
        self.b = tarball({"index.js": filler(600)})
        write_lock(self.source, {"a": self.registry.put("a", self.a), "b": self.registry.put("b", self.b)})

    def test_install_pin_says_the_bytes_it_has_brought_and_pin_size_says_them_first(self):
        size = fetch.pin_size(self.source, THIS)
        self.assertEqual(size, len(self.a) + len(self.b))
        self.assertEqual(sorted(self.registry.asked), [("RANGE", "/a.tgz"), ("RANGE", "/b.tgz")],
                         "one request for the first byte of each, and no HEAD")
        told = []
        fetch.install_pin(self.source, self.target, THIS, progress=told.append)
        self.assertGreaterEqual(len(told), 3)
        self.assertEqual(told, sorted(told))
        self.assertEqual(told[-1], size)
        self.assertIn(len(self.a), told)       # the first tarball's last piece, then the second's on top of it
        self.assertTrue((self.target / "node_modules/b/index.js").is_file())

    def test_the_size_comes_from_a_range_when_a_head_says_none_as_the_npm_registry_does(self):
        # the npm registry answers a HEAD with no Content-Length, which left every size unknown
        # and the bar of the cover with nothing to fill by
        for name in ("a", "b"):
            self.registry.heads["/%s.tgz" % name] = None
        self.assertEqual(fetch.pin_size(self.source, THIS), len(self.a) + len(self.b))
        self.assertEqual([a for a in self.registry.asked if a[0] == "GET"], [], "a tarball was downloaded to be measured")
        self.assertEqual(fetch._size(self.registry.base + "a.tgz", 5), len(self.a))
        self.assertEqual(fetch._size(self.registry.base + "missing.tgz", 5), None)

    def test_a_server_that_gives_no_range_is_asked_with_a_head_instead(self):
        self.registry.ranges = False
        self.assertEqual(fetch.pin_size(self.source, THIS), len(self.a) + len(self.b))
        self.assertEqual(sorted(a for a in self.registry.asked if a[0] == "HEAD"), [("HEAD", "/a.tgz"), ("HEAD", "/b.tgz")])
        for name in ("a", "b"):
            self.assertIn(("GET", "/%s.tgz" % name), self.registry.asked)     # its answer was a whole file, never read
        self.assertEqual(fetch._size(self.registry.base + "a.tgz", 5), len(self.a))

    def test_a_range_answer_that_names_no_size_is_none(self):
        class Odd(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(206)
                self.send_header("Content-Range", self.server.said)
                self.send_header("Content-Length", "1")
                self.end_headers()
                self.wfile.write(b"x")

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Odd)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        url = "http://127.0.0.1:%d/x.tgz" % server.server_address[1]
        for said, size in (("bytes 0-0/1234", 1234), ("bytes 0-0/*", None), ("bytes 0-0/", None), ("bytes 5-9/1234", None),
                           ("bytes 0-0/%d" % (fetch.MAX_TARBALL + 1), None), ("nonsense", None)):
            server.said = said
            self.assertEqual(fetch._size(url, 5), size, said)

    def test_no_size_is_guessed(self):
        self.registry.ranges = False
        self.registry.heads["/b.tgz"] = None        # no Content-Length
        self.assertIsNone(fetch.pin_size(self.source, THIS))
        self.registry.heads["/b.tgz"] = 404
        self.assertIsNone(fetch.pin_size(self.source, THIS))
        self.registry.ranges = True                 # the range is answered now, and says it
        self.assertEqual(fetch.pin_size(self.source, THIS), len(self.a) + len(self.b))
        self.registry.ranges = False
        self.registry.heads.clear()
        self.registry.asked.clear()
        (self.source / "package-lock.json").write_text('{"lockfileVersion": 3}')     # one install_pin refuses
        self.assertIsNone(fetch.pin_size(self.source, THIS))
        self.assertEqual(self.registry.asked, [], "the registry was asked about a lockfile that is refused")

    def test_why_a_download_stopped(self):
        good = self.registry.served["/b.tgz"]
        self.registry.served["/b.tgz"] = tarball({"index.js": "other"})
        with self.assertRaises(fetch.FetchError) as got:
            fetch.install_pin(self.source, self.target, THIS)
        self.assertEqual(got.exception.why, "checksum")
        del self.registry.served["/b.tgz"]
        with self.assertRaises(fetch.FetchError) as got:
            fetch.install_pin(self.source, self.target, THIS)
        self.assertEqual((got.exception.why, str(got.exception)),
                         ("server", "node_modules/b could not be downloaded (the server said 404)"))
        self.registry.served["/b.tgz"] = good
        with mock.patch.object(fetch.tempfile, "mkdtemp", side_effect=OSError(28, "No space left on device")):
            with self.assertRaises(fetch.FetchError) as got:
                fetch.install_pin(self.source, self.target, THIS)
        self.assertEqual(got.exception.why, "disk")
        self.registry.close()       # nothing answers now
        with self.assertRaises(fetch.FetchError) as got:
            fetch.install_pin(self.source, self.target, THIS, seconds=5)
        self.assertEqual(got.exception.why, "network")

    def test_the_why_reaches_the_refusal_of_an_install(self):
        entry = {"label": "The fake agent", "package": str(self.source), "program": "node_modules/a/index.js"}
        self.registry.served["/a.tgz"] = tarball({"index.js": "other"})
        with self.assertRaises(agents.AgentUnavailable) as got:
            agents.install("fake", entry, self.dir / "operator")
        self.assertEqual((got.exception.kind, got.exception.why), ("install", "checksum"))
        self.assertIsNone(agents.AgentUnavailable("x").why)


# ---- the run ----------------------------------------------------------------------------

class Run(unittest.TestCase):
    """Lanes.finish_installs with the download stood in for, held where the test says."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-setup-run-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.folder = self.root / "operator"
        self.folder.mkdir()
        self.table = {}
        for name in agents.CHOICE:
            package = self.root / ("package-" + name)
            package.mkdir()
            (package / "package.json").write_text("{}")
            (package / "package-lock.json").write_text('{"lockfileVersion": 3, "for": "%s"}' % name)
            self.table[name] = {"label": {"claude": "Claude Code", "codex": "Codex"}[name], "package": str(package),
                                "program": "node_modules/x/index.js"}
        self.sizes = {"claude": 300, "codex": 500}
        self.gates = {name: threading.Event() for name in agents.CHOICE}
        self.fail = {}
        self.fetched = []
        self.notes = []
        self.lanes = lanes.Lanes(self.folder, "http://127.0.0.1:9", self.root / "agent.key", table=self.table,
                                 home=str(self.root), note=self.notes.append)

        def fake(source, target, machine=None, registry=None, seconds=0, progress=None):
            name = Path(target).parent.name
            self.fetched.append(name)
            for part in (1, 2, 3):
                if progress is not None:
                    progress(self.sizes[name] * part // 3)
                if part == 1:
                    self.gates[name].wait(20)
            if name in self.fail:
                raise fetch.FetchError("it stopped", self.fail[name])
            (Path(target) / "node_modules/x").mkdir(parents=True)
            (Path(target) / "node_modules/x/index.js").write_text("//")

        for patch in (mock.patch.object(agents.fetch, "install_pin", side_effect=fake),
                      mock.patch.object(agents, "download_size", side_effect=lambda entry, base=None:
                                        self.sizes["claude" if entry is self.table["claude"] else "codex"])):
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(lambda: [g.set() for g in self.gates.values()])

    def answer(self, claude, codex):
        agents.write_chosen(self.folder, {"claude": claude, "codex": codex})

    def report(self):
        """The report without the operator's own mark, which is checked on its own."""
        told = self.lanes.downloads_report()
        if told is not None:
            self.assertRegex(told.pop("by"), r"^[0-9a-f]{16}$")
        return told

    def test_each_missing_copy_is_set_out_in_order_and_told_as_it_goes(self):
        self.answer(True, True)
        self.assertIsNone(self.report())        # before any run, nothing to tell
        thread = self.lanes.finish_installs()
        # set out before finish_installs returns, so the next poll tells of it
        first = self.report()
        self.assertEqual((first["run"], first["state"], [i["agent"] for i in first["items"]]),
                         (1, "running", ["claude", "codex"]))
        self.assertTrue(self.lanes.finishing())
        mid = until(lambda: (lambda r: r if r["done"] == 100 else None)(self.report()), 10)
        self.assertEqual(mid, {"run": 1, "state": "running", "now": "claude", "done": 100, "total": 800,
                               "items": [{"agent": "claude", "state": "downloading"},
                                         {"agent": "codex", "state": "waiting"}]})
        self.gates["claude"].set()
        second = until(lambda: (lambda r: r if r["now"] == "codex" and r["done"] > 300 else None)(self.report()), 10)
        self.assertEqual((second["done"], second["items"][0]["state"]), (300 + 500 // 3, "ready"))
        self.gates["codex"].set()
        thread.join(20)
        self.assertFalse(self.lanes.finishing())
        self.assertEqual(self.report(), {"run": 1, "state": "ready", "now": None, "done": 800, "total": 800,
                                         "items": [{"agent": "claude", "state": "ready"},
                                                   {"agent": "codex", "state": "ready"}]})
        self.assertEqual(self.fetched, ["claude", "codex"])
        self.assertEqual(self.notes, ["downloaded the current copy of claude", "downloaded the current copy of codex"])

    def test_a_run_that_fails_says_the_first_copy_that_failed_and_why(self):
        self.answer(True, True)
        self.fail = {"claude": "network"}
        for gate in self.gates.values():
            gate.set()
        self.lanes.finish_installs().join(20)
        told = self.report()
        self.assertEqual((told["state"], told["failed"], told["why"], told["now"]), ("failed", "claude", "network", None))
        self.assertEqual(told["items"], [{"agent": "claude", "state": "failed"}, {"agent": "codex", "state": "ready"}])
        # a copy a start installs since counts as ready, and the run with it
        self.fail = {}
        agents.install("claude", self.table["claude"], self.folder)
        self.assertEqual((self.report()["state"], self.report()["run"]), ("ready", 1))

    def test_one_run_at_a_time_and_none_when_nothing_is_missing(self):
        self.answer(True, False)
        thread = self.lanes.finish_installs()
        self.assertIs(self.lanes.finish_installs(), thread)
        self.gates["claude"].set()
        thread.join(20)
        self.assertEqual(self.fetched, ["claude"])
        self.lanes.finish_installs().join(20)       # already there: no run
        self.assertEqual((self.fetched, self.report()["run"]), (["claude"], 1))

    def test_a_pin_a_pull_moved_is_downloaded_and_one_that_failed_waits_for_the_person(self):
        self.answer(True, False)
        for gate in self.gates.values():
            gate.set()
        self.assertTrue(self.lanes.look_for_missing())      # never tried: downloaded
        until(lambda: not self.lanes.finishing(), 10)
        self.assertEqual((self.fetched, self.report()["state"]), (["claude"], "ready"))
        self.assertFalse(self.lanes.look_for_missing())     # nothing missing now
        shutil.rmtree(str(self.folder / "agents" / "claude"))      # no copy on disk to start on: a first setup
        # a pull moves the pin, and the download of it fails
        (Path(self.table["claude"]["package"]) / "package-lock.json").write_text('{"lockfileVersion": 3, "new": 1}')
        self.fail = {"claude": "disk"}
        self.assertTrue(self.lanes.look_for_missing())
        until(lambda: not self.lanes.finishing(), 10)
        self.assertEqual((self.report()["run"], self.report()["state"], self.report()["why"]), (2, "failed", "disk"))
        self.assertFalse(self.lanes.look_for_missing())     # not tried again by itself
        self.assertEqual(self.fetched, ["claude", "claude"])
        self.fail = {}
        self.lanes.finish_installs().join(20)           # the person's Try again
        self.assertEqual((self.report()["run"], self.report()["state"]), (3, "ready"))

    def moved_pin(self, name):
        """A pull moves the pin of one agent: its older copy folder, and the folder its new copy goes to."""
        package = Path(self.table[name]["package"])
        old = agents.installed(name, self.table[name], folder=self.folder)
        (package / "package-lock.json").write_text('{"lockfileVersion": 3, "moved": "%s"}' % secrets.token_hex(4))
        return old, agents.pin_folder(name, self.folder, agents.lock_sha256(package))

    def first_setup(self, claude=True, codex=True):
        """Both copies downloaded by a first setup, told in full, none held."""
        self.answer(claude, codex)
        for gate in self.gates.values():
            gate.set()
        self.lanes.finish_installs().join(20)
        self.assertEqual(self.report()["state"], "ready")
        self.fetched.clear()
        self.gates = {name: threading.Event() for name in agents.CHOICE}

    def waits_for(self, name):
        """Whether a start of this agent waits for the run: it is still blocked after a second."""
        thread = threading.Thread(target=self.lanes._await_copies, args=(name,), daemon=True)
        thread.start()
        thread.join(1)
        blocked = thread.is_alive()
        for gate in self.gates.values():
            gate.set()
        thread.join(20)
        return blocked

    def test_a_pin_move_with_an_older_copy_is_downloaded_and_told_as_an_update_and_no_start_waits(self):
        self.first_setup()
        self.assertEqual(self.report()["run"], 1)
        olds = {name: self.moved_pin(name) for name in agents.CHOICE}
        self.assertTrue(self.lanes.look_for_missing())
        self.assertTrue(until(lambda: self.fetched, 10), "the download did not start")
        self.assertTrue(self.lanes.finishing())
        told = self.report()
        self.assertEqual(told["state"], "running")
        self.assertEqual(told["items"], [{"agent": "claude", "state": told["items"][0]["state"], "update": True},
                                         {"agent": "codex", "state": "waiting", "update": True}],
                         "a run of copies that have older ones was not told to the board as updates")
        self.assertFalse(self.waits_for("claude"), "a start waited for a copy it has an older one of")
        self.lanes.finish_installs().join(20)
        self.assertEqual(sorted(self.fetched), ["claude", "codex"])     # still downloaded, both
        done = self.report()
        self.assertEqual((done["state"], [i["update"] for i in done["items"]]), ("ready", [True, True]))
        for name, (old, new) in olds.items():
            self.assertEqual(agents.installed(name, self.table[name], folder=self.folder), new)

    def test_a_first_setup_is_told_and_waited_for_beside_an_update_that_is_told_as_one_and_not_waited_for(self):
        self.first_setup(codex=False)
        old, new = self.moved_pin("claude")
        self.answer(True, True)         # codex has no copy at all: its setup is the first
        self.assertTrue(self.lanes.look_for_missing())
        told = until(lambda: (lambda r: r if r and r["items"][0]["state"] == "downloading" else None)(
            self.report()), 10)
        # claude, whose older copy stands in, is downloading (held) and is told as an update; codex's first setup is
        # told with no update mark, so the board says the first download's words
        self.assertEqual(told, {"run": 2, "state": "running", "now": "claude", "done": 0, "total": 800,
                                "items": [{"agent": "claude", "state": "downloading", "update": True},
                                          {"agent": "codex", "state": "waiting"}]})
        self.assertFalse(self.waits_for("claude"))
        self.assertEqual(self.lanes.downloads.standing(), {"claude"})
        self.gates["claude"].set()
        self.assertTrue(until(lambda: "codex" in self.fetched, 10))
        self.gates["codex"].set()
        until(lambda: not self.lanes.finishing(), 10)
        self.assertEqual(self.report(), {"run": 2, "state": "ready", "now": None, "done": 800, "total": 800,
                                         "items": [{"agent": "claude", "state": "ready", "update": True},
                                                   {"agent": "codex", "state": "ready"}]})

    def test_a_first_setups_run_is_still_waited_for(self):
        self.answer(True, False)
        thread = self.lanes.finish_installs()
        self.assertEqual([i["agent"] for i in self.report()["items"]], ["claude"])
        self.assertTrue(self.waits_for("claude"))       # no copy on disk to start on: nothing changed
        thread.join(20)

    def test_tidy_keeps_the_older_copy_until_the_new_one_is_in(self):
        self.first_setup(codex=False)
        old, new = self.moved_pin("claude")
        self.assertTrue(self.lanes.look_for_missing())
        self.assertTrue(until(lambda: self.fetched, 10))
        self.lanes.tidy()
        self.assertTrue(old.is_dir(), "tidy removed the copy starts run on while the new one downloads")
        self.gates["claude"].set()
        until(lambda: not self.lanes.finishing(), 10)
        self.lanes.tidy()
        self.assertTrue(new.is_dir())
        self.assertFalse(old.exists(), "the older copy was kept after the new one was in")

    def test_a_failed_download_of_an_update_is_not_told_and_keeps_the_older_copy(self):
        self.first_setup(codex=False)
        old, new = self.moved_pin("claude")
        self.fail = {"claude": "network"}
        self.gates["claude"].set()
        self.assertTrue(self.lanes.look_for_missing())
        until(lambda: not self.lanes.finishing(), 10)
        # nothing is told, so the pages' cover goes and no failure box covers the board
        self.assertIsNone(self.report(), "a failed update was told to the board")
        self.assertFalse(self.waits_for("claude"))
        self.assertEqual(self.lanes.downloads.standing(), {"claude"})
        self.lanes.tidy()
        self.assertTrue(old.is_dir())
        self.assertIsNone(agents.installed("claude", self.table["claude"], folder=self.folder))
        self.assertFalse(self.lanes.look_for_missing())     # tried again at the next operator start, not by itself

    def test_a_failed_update_is_left_out_and_a_first_downloads_failure_is_told_as_before(self):
        downloads = agents.Downloads()
        # updates only: one that failed is left out while the run goes on and after it, so the run is
        # ready with the one that came, and never failed
        downloads.start(["claude", "codex"], quiet=["claude", "codex"])
        downloads.failed("claude", "network")
        told = downloads.report()
        self.assertEqual((told["state"], told["items"]), ("running", [{"agent": "codex", "state": "waiting", "update": True}]))
        downloads.ready("codex")
        downloads.end()
        told = downloads.report()
        self.assertEqual((told["state"], told["items"]), ("ready", [{"agent": "codex", "state": "ready", "update": True}]))
        self.assertNotIn("failed", told)
        # every update failed: nothing is told, and the board hears no run
        downloads.start(["claude", "codex"], quiet=["claude", "codex"])
        downloads.failed("claude", "network")
        downloads.failed("codex", "server")
        downloads.end()
        self.assertIsNone(downloads.report())
        # beside a first download that came: a ready run of the first download alone
        downloads.start(["claude", "codex"], quiet=["claude"])
        downloads.failed("claude", "network")
        downloads.ready("codex")
        downloads.end()
        told = downloads.report()
        self.assertEqual((told["state"], told["items"]), ("ready", [{"agent": "codex", "state": "ready"}]))
        # a first download that failed is told as before, with its own why, whatever the update did
        downloads.start(["claude", "codex"], quiet=["claude"])
        downloads.failed("claude", "network")
        downloads.failed("codex", "disk")
        downloads.end()
        told = downloads.report()
        self.assertEqual((told["state"], told["failed"], told["why"], told["items"]),
                         ("failed", "codex", "disk", [{"agent": "codex", "state": "failed"}]))
        self.assertEqual(operator_link.setup_of(told), told)

    def test_a_replaced_operators_runs_are_told_apart_by_its_own_mark(self):
        first, second = agents.Downloads(), agents.Downloads()
        for downloads in (first, second):
            downloads.start(["claude"])
        a, b = first.report(), second.report()
        self.assertEqual((a["run"], b["run"]), (1, 1))        # both number their runs from 1
        self.assertNotEqual(a["by"], b["by"])
        self.assertEqual(operator_link.setup_of(a)["by"], a["by"])

    def test_the_bytes_never_pass_what_a_copy_is_to_bring_or_go_back(self):
        downloads = agents.Downloads()
        downloads.start(["claude"])
        downloads.sized("claude", 100)
        downloads.moved("claude", 60)
        downloads.moved("claude", 40)
        self.assertEqual(downloads.report()["done"], 60)
        downloads.moved("claude", 130)
        self.assertEqual((downloads.report()["done"], downloads.report()["total"]), (130, 130))
        downloads.sized("claude", None)
        self.assertIsNone(downloads.report()["total"])
        downloads.failed("claude", "made up")
        downloads.end()
        self.assertEqual(downloads.report()["why"], "other")


# ---- the poll ---------------------------------------------------------------------------

class Poll(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-setup-poll-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.rec = {"mac": True, "home": str(self.root), "board": "http://127.0.0.1:9", "key": str(self.root / "k")}

    def run_polls(self, mine, answers):
        """The poll loop against answers, one per poll; the targets and bodies it sent."""
        sent, stopping = [], threading.Event()

        def post(base, target, key, challenge, body, timeout):
            sent.append((target, json.loads(json.dumps(body))))
            if len(sent) >= len(answers):
                stopping.set()
            return 200, dict(answers[len(sent) - 1], asks=[]), True

        with mock.patch.object(agent_operator, "sealed_post", side_effect=post):
            agent_operator.poll_loop(self.rec, True, mine, stopping)
        return sent

    def lanes_like(self, told, finishing):
        mine = mock.Mock()
        mine.downloads_report.return_value = told
        mine.finishing.return_value = finishing
        mine.look_for_missing.return_value = False
        return mine

    def test_a_poll_says_how_the_run_stands_and_is_short_while_it_runs(self):
        told = {"run": 1, "state": "running", "now": "claude", "items": [{"agent": "claude", "state": "downloading"}],
                "done": 5, "total": 10}
        sent = self.run_polls(self.lanes_like(told, True), [{}])
        self.assertEqual(sent, [("/operator/poll?hold=1", {"answers": [], "version": agent_operator.VERSION,
                                                           "setup": told})])
        sent = self.run_polls(self.lanes_like(dict(told, state="ready"), False), [{}])
        self.assertEqual(sent[0][0], "/operator/poll")
        sent = self.run_polls(self.lanes_like(None, False), [{}])
        self.assertEqual(sent, [("/operator/poll", {"answers": [], "version": agent_operator.VERSION})])

    def test_an_answer_saying_again_runs_the_downloads_again(self):
        mine = self.lanes_like(None, False)
        self.run_polls(mine, [{"setup": "again"}, {}])
        self.assertEqual(mine.finish_installs.call_count, 1)
        self.assertEqual(mine.look_for_missing.call_count, 2)       # looked for before every poll

    def test_the_operator_version_is_one_the_board_reads_setup_from(self):
        self.assertTrue(operator_link.tells_setup(agent_operator.VERSION))
        self.assertFalse(operator_link.tells_setup(str(operator_link.SETUP_VERSION - 1)))
        self.assertFalse(operator_link.tells_setup(None))


# ---- the board's side ---------------------------------------------------------------------

RUNNING = {"by": "0a1b2c3d4e5f6071", "run": 2, "state": "running", "now": "codex", "done": 10, "total": 40,
           "items": [{"agent": "claude", "state": "ready"}, {"agent": "codex", "state": "downloading"}]}
FAILED = {"by": "0a1b2c3d4e5f6071", "run": 2, "state": "failed", "now": None, "done": 10, "total": 40, "failed": "codex", "why": "disk",
          "items": [{"agent": "claude", "state": "ready"}, {"agent": "codex", "state": "failed"}]}


class Board(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-setup-board-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.remote = operator_link.Remote(self.root / "data", self.root)
        self.version = str(operator_link.SETUP_VERSION)

    def poll(self, setup, version=None, hold=0.0):
        """One poll of this Mac's operator, its body heard first, as serve_poll does."""
        body = {"answers": [], "version": version or self.version}
        if setup is not None:
            body["setup"] = setup
        self.remote.mac_heard(body)
        return asyncio.run(self.remote.poll_mac([], asyncio.Event(), hold=hold, version=body["version"]))

    def test_only_the_shape_the_pages_read_is_kept(self):
        self.assertEqual(operator_link.setup_of(dict(RUNNING, extra="dropped")), RUNNING)
        self.assertEqual(operator_link.setup_of(FAILED), FAILED)
        # an item's update mark travels (operator 56 on); an earlier operator's items have none and are first downloads
        marked = dict(RUNNING, items=[{"agent": "claude", "state": "ready", "update": True},
                                      {"agent": "codex", "state": "downloading"}])
        self.assertEqual(operator_link.setup_of(marked), marked)
        self.assertNotIn("update", operator_link.setup_of(RUNNING)["items"][0])
        self.assertEqual(operator_link.setup_of(dict(marked, now=None, items=[{"agent": "claude", "state": "ready", "update": False}]))["items"],
                         [{"agent": "claude", "state": "ready"}])
        self.assertIsNone(operator_link.setup_of(dict(RUNNING, items=[{"agent": "claude", "state": "ready", "update": "yes"}])))
        bad = [None, "running", dict(RUNNING, run=True), dict(RUNNING, run=0), dict(RUNNING, state="paused"),
               {k: v for k, v in RUNNING.items() if k != "by"}, dict(RUNNING, by="not a mark"), dict(RUNNING, by=7),
               dict(RUNNING, items=[]), dict(RUNNING, items=[{"agent": "gemini", "state": "waiting"}]),
               dict(RUNNING, items=[{"agent": "codex", "state": "waiting"}] * 2),
               dict(RUNNING, items=[{"agent": "codex", "state": "half"}]), dict(RUNNING, done=50),
               dict(RUNNING, done=-1), dict(RUNNING, total="40"), dict(RUNNING, now="gemini"),
               dict(FAILED, why="bad luck"), dict(FAILED, failed="gemini"), {k: v for k, v in FAILED.items() if k != "why"}]
        for said in bad:
            with self.subTest(said=said):
                self.assertIsNone(operator_link.setup_of(said))
        self.assertEqual(operator_link.setup_of(dict(RUNNING, total=None))["total"], None)

    def test_an_earlier_operator_tells_nothing_and_a_later_one_is_heard_while_it_is_connected(self):
        self.poll(RUNNING, version=str(operator_link.SETUP_VERSION - 1))
        self.assertIsNone(self.remote.mac_setup())
        self.poll(RUNNING)
        self.assertEqual(self.remote.mac_setup(), RUNNING)
        self.assertIsNone(self.remote.mac_setup(time.time() + operator_link.GRACE + 1))     # gone away
        self.poll(dict(RUNNING, done=99))        # a shape it does not keep: none, never a part
        self.assertIsNone(self.remote.mac_setup())
        self.poll(None)
        self.assertIsNone(self.remote.mac_setup())

    def test_try_again_is_asked_once_and_said_until_the_operator_answers(self):
        self.poll(RUNNING)
        self.assertFalse(self.remote.setup_again())         # nothing failed
        self.poll(FAILED)
        self.assertTrue(self.remote.setup_again())
        self.assertEqual(self.remote.mac_setup(), dict(FAILED, again=True))
        self.assertTrue(self.remote.take_setup_again())
        self.assertFalse(self.remote.take_setup_again())    # once
        self.assertEqual(self.remote.mac_setup(), dict(FAILED, again=True))
        self.poll(dict(RUNNING, run=3))                     # the operator's next poll: a new run
        self.assertEqual(self.remote.mac_setup(), dict(RUNNING, run=3))

    def test_the_ask_sends_the_held_poll_home(self):
        self.poll(FAILED)

        async def held_then_asked():
            began = time.monotonic()
            poll = asyncio.ensure_future(self.remote.poll_mac([], asyncio.Event(), hold=10, version=self.version))
            await asyncio.sleep(0.2)
            self.assertTrue(self.remote.setup_again())
            await asyncio.wait_for(poll, 5)
            return time.monotonic() - began

        self.assertLess(asyncio.run(held_then_asked()), 3)


# ---- against a scratch board --------------------------------------------------------------

class Covered(unittest.TestCase):
    """The operator in a thread, a scratch board with its lock on, and the registry
    stand-in serving the copy of a "claude" agent: the scripted agent, behind a
    launcher, with filler that makes its tarball take a few seconds to come."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-setup-covered-", dir="/tmp")).resolve()
        cls.registry = Registry()
        cls.patch = mock.patch.object(fetch, "REGISTRY", cls.registry.base)
        cls.patch.start()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.allowed = cls.board.home / "allowed"
            cls.allowed.mkdir()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            launcher = "#!%s\nimport os, sys\nos.execv(sys.executable, [sys.executable, %r] + sys.argv[1:])\n" % (
                sys.executable, FAKE)
            cls.good = tarball({"agent.py": (launcher, 0o755), "filler.txt": filler(1400)})
            cls.package = cls.root / "package"
            write_lock(cls.package, {"acp": cls.registry.put("acp", cls.good)})
            cls.prompts = cls.root / "prompts.log"
            cls.table = {"claude": {"label": "Claude Code", "package": str(cls.package),
                                    "program": "node_modules/acp/agent.py",
                                    "env": {"FAKE_ACP_PROMPTS": str(cls.prompts)}}}
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table=cls.table,
                                    home=str(cls.allowed), note=cls.notes.append, agent="claude", model="haiku")
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                         cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.this_mac()["operator"].get("connected"), 30), "the operator did not connect"
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "stopping", None) is not None:
            cls.stopping.set()
            cls.thread.join(30)
        agent_operator.FOLDER = None
        cls.board.stop()
        cls.patch.stop()
        cls.registry.close()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)

    @classmethod
    def this_mac(cls):
        status, said = cls.board.call("GET", "/machines")
        return next(m for m in said["machines"] if m["id"] == "this") if status == 200 else {"operator": {}}

    def setUp(self):
        self.registry.pause = 0

    def new_pin(self, served=None, update=False):
        """A pin a pull moved while the operator runs: a lockfile of the same
        package no run has tried, with served at its address (the pinned tarball
        by default), and the person's answers on record. The number the run the
        operator starts for it is to have. Unless update, no copy of the agent is
        on disk, so the person's first setup is what it downloads."""
        if not update:
            shutil.rmtree(str(self.folder / "agents" / "claude"), ignore_errors=True)
        before = self.lanes.downloads._runs
        entry = self.registry.put("acp", self.good)
        if served is not None:
            self.registry.served["/acp.tgz"] = served
        write_lock(self.package, {"acp": entry}, name="fake-" + secrets.token_hex(4))
        agents.write_chosen(self.folder, {"claude": True, "codex": False})
        return before + 1

    def setup_now(self):
        return self.board.state().get("setup")

    def phone_setup(self):
        status, said = self.board.call("GET", "/m/state", page=True)
        self.assertEqual(status, 200)
        return said["live"]["setup"]

    def lane(self, name):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        return self.board.add_project(name, folder)

    def finished(self):
        return until(lambda: not self.lanes.finishing(), 60)

    def test_the_readings_carry_the_run_and_a_card_waits_for_its_copy(self):
        self.registry.pause = 0.8        # about four seconds for the copy to come
        lane = self.lane("waits")
        run = self.new_pin()
        # the message wakes the operator's held poll; the start it brings finds the copy missing for a
        # pin no run tried, starts the run and waits for it, and the polls are short from then on
        card = self.board.new_card(lane, "While it downloads")
        self.board.say(card, "words sent meanwhile")
        running = until(lambda: (lambda s: s if s and s["run"] == run and s["state"] == "running" and s["done"] > 0
                                 else None)(self.setup_now()), 20)
        self.assertTrue(running, "the readings did not carry the run")
        self.assertEqual((running["now"], running["total"], running["items"]),
                         ("claude", len(self.good), [{"agent": "claude", "state": "downloading"}]))
        phone = self.phone_setup()
        self.assertEqual((phone["run"], phone["state"], phone["now"]), (run, "running", "claude"))
        self.assertFalse(self.board.card(card).get("reply"))
        seen = set()
        while self.lanes.finishing():
            got = self.setup_now()
            if got and got["state"] == "running":
                seen.add(got["done"])
            time.sleep(0.3)
        self.assertGreaterEqual(len(seen), 2, "the bytes did not move between readings")
        ready = until(lambda: (lambda s: s if s and s["state"] == "ready" else None)(self.setup_now()), 10)
        self.assertEqual((ready["done"], ready["total"], ready["now"]), (len(self.good), len(self.good), None))
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: words sent meanwhile")
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(status, 200)
        said = [m["text"] for m in thread["messages"] if m["kind"] == "agent"]
        self.assertEqual(said, ["ECHO: words sent meanwhile"])
        self.assertFalse([n for n in self.notes if "did not start an agent" in n], self.notes)

    def an_older_copy(self):
        """A first setup finished, so the next pin is an update: the copy installed."""
        self.new_pin()
        self.assertTrue(until(lambda: agents.installed("claude", self.table["claude"], folder=self.folder)
                              and not self.lanes.finishing(), 60), "the first copy did not come")
        return agents.installed("claude", self.table["claude"], folder=self.folder)

    def runs_from(self, lane_name):
        """The folder the program of the agent running for this project's lane was started from."""
        return next((o.program_folder for o in list(self.lanes._running.values()) if o.folder.endswith(lane_name)), None)

    def test_an_update_is_told_as_one_and_a_card_is_answered_on_the_older_copy(self):
        older = self.an_older_copy()
        self.registry.pause = 1.5        # about nine seconds for the new copy to come
        lane = self.lane("older-while")
        noted = len(self.notes)
        self.new_pin(update=True)
        card = self.board.new_card(lane, "While it updates")
        self.board.say(card, "words sent during the update")
        # answered at once, on the older copy, while the new one is still downloading
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: words sent during the update")
        self.assertTrue(self.lanes.finishing(), "the card waited for the download")
        self.assertFalse([n for n in self.notes[noted:] if "waits for the copy being downloaded" in n], self.notes[noted:])
        self.assertEqual(self.runs_from("older-while"), str(older))
        seen = []
        while self.lanes.finishing():
            told = self.setup_now()
            if told is not None:
                seen.append(told)
                self.assertTrue(all(i.get("update") is True for i in told["items"]), "an update was told as a first download")
            time.sleep(0.3)
        self.assertTrue(seen, "the board never heard of the update")
        new = until(lambda: (lambda n: n if n and n != older else None)(
            agents.installed("claude", self.table["claude"], folder=self.folder)), 20)
        self.assertTrue(new, "the new copy did not come")
        # once the new copy is ready, the next start uses it
        lane = self.lane("newer-after")
        card = self.board.new_card(lane, "After it updated")
        self.board.say(card, "words sent after")
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: words sent after")
        self.assertEqual(self.runs_from("newer-after"), str(new))

    def test_a_failed_update_covers_nothing_and_a_start_after_it_runs_on_the_older_copy(self):
        older = self.an_older_copy()
        run = self.new_pin(update=True, served=tarball({"agent.py": "not the pinned one"}))
        self.assertTrue(until(lambda: self.lanes.downloads._runs == run and not self.lanes.finishing(), 30),
                        "the run did not end")
        # the readings name no run once it failed, on the Mac and the phone, so the cover goes and no failure
        # box comes up, and nothing is there to try again
        self.assertTrue(until(lambda: self.setup_now() is None, 20), "the board was covered for a failed update")
        status, said = self.board.call("GET", "/m/state", page=True)
        self.assertEqual(status, 200)
        self.assertIsNone(said["live"].get("setup"))
        self.assertEqual(self.board.call("POST", "/setup/again", page=True)[0], 409)
        self.assertIsNone(agents.installed("claude", self.table["claude"], folder=self.folder))
        lane = self.lane("older-after-failure")
        card = self.board.new_card(lane, "After it failed")
        self.board.say(card, "words sent after the failure")
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: words sent after the failure")
        self.assertEqual(self.runs_from("older-after-failure"), str(older))
        self.assertTrue(older.is_dir(), "tidy removed the copy the agent runs on")
        self.assertIsNone(self.setup_now())

    def test_a_failed_run_says_why_and_try_again_runs_it_once_more(self):
        run = self.new_pin(served=tarball({"agent.py": "not the pinned one"}))
        # the operator looks before its next poll, within its hold
        failed = until(lambda: (lambda s: s if s and s["run"] == run and s["state"] == "failed" else None)(
            self.setup_now()), 30)
        self.assertTrue(failed, "the readings did not say the run failed")
        self.assertEqual((failed["failed"], failed["why"]), ("claude", "checksum"))
        self.assertEqual(self.phone_setup()["why"], "checksum")
        self.assertEqual(self.board.call("POST", "/setup/again")[0], 403)      # an agent, not a page
        self.registry.served["/acp.tgz"] = self.good
        self.assertEqual(self.board.call("POST", "/setup/again", page=True), (200, {"ok": True}))
        again = until(lambda: (lambda s: s if s and s["run"] == run + 1 else None)(self.setup_now()), 20)
        self.assertTrue(again, "Try again did not run the downloads again")
        ready = until(lambda: (lambda s: s if s and s["state"] == "ready" else None)(self.setup_now()), 20)
        self.assertEqual(ready["run"], run + 1)
        self.assertEqual(self.board.call("POST", "/setup/again", page=True)[0], 409)     # nothing failed now


if __name__ == "__main__":
    unittest.main()
