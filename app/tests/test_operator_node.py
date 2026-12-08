"""The paired server's Node 22 and our copies (app/agent_operator/fetch.py install_node,
agent_operator.py download, pair.py, app/operator_link.py), against a small HTTP server
on this machine that stands in for nodejs.org. Nothing leaves this machine, and no
node, claude or codex of the person's is run.

  pin        node.json holds a Node 22 release and a SHA-256 for darwin-arm64, darwin-x64,
             linux-x64 and linux-arm64; only nodejs.org is the address when none is passed
  install    the right file is accepted and unpacked into node/v<version>, its inner
             bin/npm link kept and resolving inside the folder, the stamp last, the folder
             mode 700; a second install downloads nothing; an older release's folder goes
  refused    a wrong SHA-256 before anything is unpacked, the file deleted; a machine with no
             pinned SHA-256 before any request; links that leave the folder (up, absolute,
             through another link), hard links, device files, escaping and absolute paths
             and a foreign top folder, each leaving nothing behind; a partial download, one
             past its size, one past its time
  lookup     a server's own Node comes before every other, and only with its stamp
  operator   download() does Node and then the agents the Mac chose, one at a time, writes
             progress and failures in operator.state, and downloads no agent answered no;
             a forgotten server loses node/ and agents/, a re-paired one does not
  pairing    the files a pairing carries (bundle) hold every module lanes.py imports, the
             pinned Node's file and each agent's package files, and no .npmrc; the answer
             carries the Mac's choice; pair.py keeps what an earlier pairing downloaded,
             writes the choice, and puts agent_names.py where lanes.py reads it

    python3 -B -m unittest tests/test_operator_node.py -v
"""

import hashlib
import io
import json
import os
import re
import shutil
import stat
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
OUTER = HERE.parent.parent
OPERATOR = HERE.parent / "agent_operator"
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(OPERATOR))

import agent_operator  # noqa: E402
import agents  # noqa: E402
import fetch  # noqa: E402
import operator_link  # noqa: E402
import pair  # noqa: E402
from scratch_board import operator_log  # noqa: E402

VERSION = "22.1.1"
MACHINE = ("linux", "x64")
TOP = "node-v%s-linux-x64" % VERSION
NPM_CLI = "lib/node_modules/npm/bin/npm-cli.js"


def tarball(members=None, top=TOP, extra=None):
    """A gzipped tarball like Node's: bin/node, npm's files and the bin/npm link into lib/.
    members replaces {path under the top folder: text or (text, mode)}; extra adds TarInfo
    (with data or None) pairs made by hand."""
    files = members if members is not None else {"bin/node": ("#!/bin/sh\n", 0o755), NPM_CLI: ("// npm\n", 0o755),
                                                 "LICENSE": "license\n"}
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w:gz") as tar:
        for path, body in sorted(files.items()):
            text, mode = body if isinstance(body, tuple) else (body, 0o644)
            data = text.encode()
            info = tarfile.TarInfo("%s/%s" % (top, path) if top else path)
            info.size, info.mode = len(data), mode
            tar.addfile(info, io.BytesIO(data))
        if members is None:
            for name, target in (("bin/npm", "../" + NPM_CLI), ("bin/npx", "../lib/node_modules/npm/bin/npx-cli.js")):
                info = tarfile.TarInfo("%s/%s" % (top, name))
                info.type, info.linkname = tarfile.SYMTYPE, target
                tar.addfile(info)
        for info, data in extra or []:
            tar.addfile(info, io.BytesIO(data) if data is not None else None)
    return raw.getvalue()


def link(name, target, kind=tarfile.SYMTYPE, top=TOP):
    info = tarfile.TarInfo("%s/%s" % (top, name) if top else name)
    info.type, info.linkname = kind, target
    return info, None


def sha256(data):
    return hashlib.sha256(data).hexdigest()


class Nodes(unittest.TestCase):
    """A scratch operator folder and a server holding Node's tarball."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-node-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        self.operator = self.dir / "operator"
        self.operator.mkdir()
        self.served = {}
        self.sleep = 0
        self.pace = None        # (bytes, seconds): the body is sent in pieces of this many bytes, this long apart
        self.quiet = None       # (bytes, seconds): this many bytes are sent, then nothing for this long
        self.asked = []
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                owner.asked.append(self.path)
                time.sleep(owner.sleep)
                data = owner.served.get(self.path)
                if data is None:
                    self.send_error(404)
                    return
                self.send_response(200)
                self.send_header("Content-Length", str(len(data) + getattr(owner, "short", 0)))
                self.end_headers()
                try:
                    if owner.quiet:
                        first, wait = owner.quiet
                        self.wfile.write(data[:first])
                        self.wfile.flush()
                        time.sleep(wait)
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
        self.base = "http://127.0.0.1:%d/dist/" % self.server.server_address[1]
        self.path = "/dist/v%s/node-v%s-linux-x64.tar.gz" % (VERSION, VERSION)

    def serve(self, data):
        self.served[self.path] = data
        self.pin = (VERSION, {"linux-x64": sha256(data), "linux-arm64": "0" * 64})
        return data

    def install(self, **given):
        args = {"machine": MACHINE, "base": self.base, "pin": self.pin}
        args.update(given)
        return fetch.install_node(self.operator, **args)

    def refused(self, pattern, **given):
        with self.assertRaisesRegex(fetch.FetchError, pattern):
            self.install(**given)

    def nothing_left(self):
        room = self.operator / "node"
        self.assertEqual([p.name for p in room.iterdir() if p.name != fetch.NODE_LOCK] if room.exists() else [], [])


class Pin(unittest.TestCase):
    def test_node_json_pins_a_node_22_release_for_the_four_machines(self):
        version, sums = fetch.node_pin()
        self.assertRegex(version, r"22\.\d+\.\d+")
        self.assertEqual(set(sums), {"darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64"})
        for value in sums.values():
            self.assertRegex(value, r"[0-9a-f]{64}")
        self.assertEqual(len(set(sums.values())), 4)

    def test_only_nodejs_org_when_no_address_is_passed(self):
        asked = []

        def fake(url, path, stall):
            asked.append(url)
            raise fetch.FetchError("stop here")

        with tempfile.TemporaryDirectory() as folder, mock.patch.object(fetch, "_download_node", fake):
            version, _ = fetch.node_pin()
            for machine in (("darwin", "arm64"), ("darwin", "x64"), ("linux", "x64"), ("linux", "arm64")):
                with self.assertRaises(fetch.FetchError):
                    fetch.install_node(folder, machine=machine)
        self.assertEqual(asked, ["https://nodejs.org/dist/v%s/node-v%s-%s-%s.tar.gz" % (version, version, *m)
                                 for m in (("darwin", "arm64"), ("darwin", "x64"), ("linux", "x64"), ("linux", "arm64"))])

    def test_a_pin_that_is_not_node_22_or_has_no_hash_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "node.json"
            for bad in ({"version": "20.1.1", "sha256": {"linux-x64": "a" * 64}},
                        {"version": "22.1.1", "sha256": {"linux-x64": "abc"}},
                        {"version": "22.1.1", "sha256": {}}, {"version": "22.1", "sha256": {"linux-x64": "a" * 64}},
                        [], "x"):
                path.write_text(json.dumps(bad))
                with self.assertRaises(fetch.FetchError, msg=bad):
                    fetch.node_pin(path)
            path.write_text("not json")
            with self.assertRaises(fetch.FetchError):
                fetch.node_pin(path)


class Install(Nodes):
    def test_the_right_file_is_unpacked_with_its_npm_link_kept(self):
        self.serve(tarball())
        program = self.install()
        folder = self.operator / "node" / ("v" + VERSION)
        self.assertEqual(program, folder / "bin" / "node")
        self.assertEqual(self.asked, [self.path])
        self.assertTrue(os.access(str(program), os.X_OK))
        npm = folder / "bin" / "npm"
        self.assertTrue(npm.is_symlink())
        self.assertEqual(os.readlink(str(npm)), "../" + NPM_CLI)
        self.assertEqual(os.path.realpath(str(npm)), os.path.realpath(str(folder / NPM_CLI)))
        self.assertTrue((folder / "LICENSE").is_file())
        self.assertEqual(stat.S_IMODE((self.operator / "node").stat().st_mode), 0o700)
        self.assertEqual((folder / fetch.NODE_STAMP).read_text().strip(), self.pin[1]["linux-x64"])
        self.assertEqual(fetch.node_program(self.operator, MACHINE, self.pin), program)
        self.assertEqual([p.name for p in (self.operator / "node").iterdir() if p.name.startswith(".fetch-")], [])

    def test_a_second_install_downloads_nothing(self):
        self.serve(tarball())
        self.install()
        self.install()
        self.assertEqual(self.asked, [self.path])

    def test_without_its_stamp_it_is_not_there_and_is_downloaded_again(self):
        self.serve(tarball())
        self.install()
        (self.operator / "node" / ("v" + VERSION) / fetch.NODE_STAMP).unlink()
        self.assertIsNone(fetch.node_program(self.operator, MACHINE, self.pin))
        self.install()
        self.assertEqual(self.asked, [self.path, self.path])

    def test_a_stamp_of_another_file_does_not_count(self):
        self.serve(tarball())
        self.install()
        (self.operator / "node" / ("v" + VERSION) / fetch.NODE_STAMP).write_text("f" * 64 + "\n")
        self.assertIsNone(fetch.node_program(self.operator, MACHINE, self.pin))

    def test_an_older_release_goes_when_the_new_one_is_in(self):
        old = self.operator / "node" / "v22.0.1"
        (old / "bin").mkdir(parents=True)
        (old / "bin" / "node").write_text("old")
        self.serve(tarball())
        self.install()
        self.assertFalse(old.exists())
        self.assertTrue((self.operator / "node" / ("v" + VERSION) / "bin" / "node").is_file())

    def test_nothing_on_the_path_or_beside_it_is_touched(self):
        self.serve(tarball())
        before = os.environ.get("PATH")
        self.install()
        self.assertEqual(os.environ.get("PATH"), before)
        self.assertEqual(sorted(p.name for p in self.operator.iterdir()), ["node"])


    def test_a_cut_off_download_s_temp_folder_is_removed_at_the_next_install(self):
        self.serve(tarball())
        left = self.operator / "node" / ".fetch-old"
        (left / "unpacked").mkdir(parents=True)
        self.install()
        self.assertFalse(left.exists())

    def test_a_leftover_is_removed_even_when_node_is_already_there(self):
        self.serve(tarball())
        self.install()
        left = self.operator / "node" / ".fetch-old"
        (left / "unpacked").mkdir(parents=True)
        self.install()
        self.assertFalse(left.exists())
        self.assertEqual(self.asked, [self.path])

    def test_a_leftover_stays_while_another_install_holds_the_lock(self):
        self.serve(tarball())
        self.install()
        left = self.operator / "node" / ".fetch-old"
        left.mkdir()
        lock = os.open(str(self.operator / "node" / fetch.NODE_LOCK), os.O_RDWR)
        self.addCleanup(os.close, lock)
        fetch.fcntl.flock(lock, fetch.fcntl.LOCK_EX)
        self.install()
        self.assertTrue(left.exists())

    def test_a_disk_error_making_the_unpack_folder_is_a_fetch_error(self):
        tar = self.dir / "x.tar.gz"
        tar.write_bytes(tarball())
        with mock.patch.object(Path, "mkdir", side_effect=OSError(28, "No space left on device")):
            with self.assertRaisesRegex(fetch.FetchError, "could not be unpacked"):
                fetch._unpack("pkg", tar, self.dir / "where", self.dir)

    def test_node_reasons_do_not_repeat_the_word_node(self):
        self.serve(tarball())
        self.served.clear()
        with self.assertRaises(fetch.FetchError) as got:
            self.install()
        self.assertEqual(str(got.exception), "the server said 404")

    def test_a_disk_error_is_a_fetch_error(self):
        self.serve(tarball())
        with mock.patch.object(fetch.tempfile, "mkdtemp", side_effect=OSError(28, "No space left on device")):
            self.refused("cannot be written")
        with mock.patch.object(fetch.os, "rename", side_effect=OSError(28, "No space left on device")):
            self.refused("cannot be written")
        self.nothing_left()

    def test_install_pin_turns_a_disk_error_into_a_fetch_error_and_clears_its_leftovers(self):
        source = self.dir / "src"
        source.mkdir()
        target = self.dir / "agents" / "fake" / "0123456789abcdef"
        left = target.parent / ".fetch-old"
        left.mkdir(parents=True)
        with mock.patch.object(fetch, "_plan", return_value=[]), \
                mock.patch.object(fetch.tempfile, "mkdtemp", side_effect=OSError(28, "No space left on device")):
            with self.assertRaises(fetch.FetchError):
                fetch.install_pin(source, target, MACHINE)
        self.assertFalse(left.exists())


class Refused(Nodes):
    def test_a_wrong_hash_is_refused_before_unpacking_and_deleted(self):
        self.serve(tarball())
        self.pin = (VERSION, {"linux-x64": "1" * 64})
        with mock.patch.object(fetch, "_unpack_node") as unpack:
            self.refused("did not match its pinned SHA-256")
        unpack.assert_not_called()
        self.nothing_left()

    def test_a_file_that_changed_on_the_server_is_refused(self):
        self.serve(tarball())
        self.served[self.path] = tarball({"bin/node": ("#!/bin/sh\nevil\n", 0o755)})
        self.refused("did not match")
        self.nothing_left()

    def test_a_machine_with_no_pinned_hash_asks_for_nothing(self):
        self.serve(tarball())
        self.refused("no pinned download for darwin-arm64", machine=("darwin", "arm64"))
        self.assertEqual(self.asked, [])
        self.assertFalse((self.operator / "node").exists())

    def test_a_404_is_refused(self):
        self.serve(tarball())
        self.served.clear()
        self.refused("the server said 404")
        self.nothing_left()

    def test_a_partial_download_is_removed(self):
        whole = self.serve(tarball())
        self.served[self.path] = whole[:len(whole) // 2]    # the answer promises all of it, sends half, then ends
        self.short = len(whole) - len(whole[:len(whole) // 2])
        with mock.patch.object(fetch, "_unpack_node") as unpack:
            self.refused("did not match its pinned SHA-256|connection failed")
        unpack.assert_not_called()
        self.nothing_left()

    def test_a_download_past_its_size_is_refused(self):
        self.serve(tarball())
        with mock.patch.object(fetch, "MAX_NODE_TARBALL", 100):
            self.refused("larger than")
        self.nothing_left()

    def test_a_download_that_sends_nothing_for_the_gap_is_refused(self):
        self.serve(tarball())
        self.sleep = 3
        self.refused("the Node download did not finish: nothing arrived for 1 seconds", stall=1)
        self.nothing_left()

    def test_a_slow_download_that_keeps_arriving_is_never_cut_off_for_taking_long(self):
        # a whole of about 3 seconds, three times the gap of 1: every piece comes well inside the gap
        data = self.serve(tarball())
        self.pace = (len(data) // 15 + 1, 0.2)
        began = time.monotonic()
        program = self.install(stall=1)
        self.assertGreater(time.monotonic() - began, 2.5)
        self.assertTrue(program.is_file())
        self.assertEqual(self.asked, [self.path])

    def test_a_download_that_stops_arriving_is_refused_after_the_gap_and_leaves_nothing(self):
        data = self.serve(tarball())
        self.quiet = (len(data) // 2, 5)        # half of it, then not a byte for 5 seconds
        began = time.monotonic()
        self.refused("the Node download did not finish: nothing arrived for 1 seconds", stall=1)
        self.assertLess(time.monotonic() - began, 4)
        self.assertEqual(self.asked, [self.path])
        self.nothing_left()

    def test_unpacked_files_past_their_size_are_refused(self):
        self.serve(tarball())
        with mock.patch.object(fetch, "MAX_NODE_UNPACKED", 3):
            self.refused("unpacks to more than")
        self.nothing_left()


class Unpacking(Nodes):
    """Every one of these has the right SHA-256, so only the tarball's own contents are in question."""

    def bad(self, pattern, extra=None, members=None, top=TOP):
        self.serve(tarball(members, top=top, extra=extra))
        self.refused(pattern)
        self.nothing_left()

    def test_a_link_up_and_out_is_refused(self):
        self.bad("link that points outside", [link("bin/evil", "../../../../etc/passwd")])

    def test_a_link_up_one_level_too_far_is_refused(self):
        self.bad("link that points outside", [link("evil", "..")])

    def test_an_absolute_link_is_refused(self):
        self.bad("link that points outside", [link("bin/evil", "/etc/passwd")])

    def test_a_link_through_another_link_that_ends_outside_is_refused(self):
        # a/b/y points up to a; x then goes y/../.., which is written inside but is outside
        self.bad("link that points outside", [link("a/b/y", ".."), link("x", "a/b/y/../..")])

    def test_a_hard_link_is_refused(self):
        self.bad("not a file, a folder or a link", [link("bin/h", TOP + "/bin/node", tarfile.LNKTYPE)])

    def test_a_device_file_is_refused(self):
        info = tarfile.TarInfo(TOP + "/dev0")
        info.type = tarfile.CHRTYPE
        self.bad("not a file, a folder or a link", [(info, None)])

    def test_a_fifo_is_refused(self):
        info = tarfile.TarInfo(TOP + "/pipe")
        info.type = tarfile.FIFOTYPE
        self.bad("not a file, a folder or a link", [(info, None)])

    def test_a_path_with_dotdot_is_refused(self):
        info = tarfile.TarInfo(TOP + "/../escaped")
        info.size = 1
        self.bad("leaves its folder", [(info, b"x")])

    def test_an_absolute_path_is_refused(self):
        info = tarfile.TarInfo("/tmp/escaped")
        info.size = 1
        self.bad("leaves its folder", [(info, b"x")])

    def test_a_second_top_folder_is_refused(self):
        info = tarfile.TarInfo("other/bin/node")
        info.size = 1
        self.bad("outside " + TOP, [(info, b"x")])

    def test_a_file_written_through_a_link_that_leaves_is_refused(self):
        outside = self.dir / "outside"
        outside.mkdir()
        info = tarfile.TarInfo(TOP + "/bin/x/planted")
        info.size = 1
        self.bad("link that points outside|leaves its folder", [link("bin/x", str(outside)), (info, b"x")])
        self.assertEqual(list(outside.iterdir()), [])

    def test_a_tarball_without_bin_node_is_refused(self):
        self.bad("holds no bin/node", members={"LICENSE": "x"})


class Lookup(unittest.TestCase):
    def test_a_servers_own_node_is_the_only_one_and_only_with_its_stamp(self):
        with tempfile.TemporaryDirectory() as folder:
            operator = Path(folder)
            version, sums = fetch.node_pin()
            machine = fetch.this_machine()
            home = operator / "node" / ("v" + version)
            (home / "bin").mkdir(parents=True)
            (home / "bin" / "node").write_text("#!/bin/sh\n")
            env = {"HOME": folder, "PATH": "/usr/bin", "FACILITATOR_NODE": "/named/node"}
            self.assertEqual(agents.node_places(env, node_from=operator), [])
            (home / fetch.NODE_STAMP).write_text(sums["%s-%s" % machine] + "\n")
            places = agents.node_places(env, node_from=operator)
            self.assertEqual(places, [str(home / "bin" / "node")])     # no other Node follows it
            self.assertEqual(agents.node_places(env), ["/named/node"])     # off a server, the named node alone


    def test_a_server_with_no_downloaded_node_starts_no_agent_and_never_falls_back(self):
        with tempfile.TemporaryDirectory() as folder:
            node = Path(folder) / "bin" / "node"
            node.parent.mkdir()
            node.write_text("#!/bin/sh\necho v22.0.0\n")
            node.chmod(0o755)
            env = {"HOME": folder, "PATH": str(node.parent), "FACILITATOR_NODE": str(node)}
            self.assertEqual(agents.find_node(20, env, node_from=Path(folder) / "operator")[0], None)
            self.assertEqual(agents.find_node(20, env)[0], str(node))     # off a server, the named node
            with self.assertRaisesRegex(agents.AgentUnavailable, "Node 22 is not downloaded yet."):
                agents.launch_from("claude", environ=env, folder=Path(folder) / "operator", node_from=Path(folder) / "operator",
                                   server=True)
            # the Mac's own copy of Node (node_from without server) is never worded as a server's
            with self.assertRaises(agents.AgentUnavailable) as mac:
                agents.launch_from("claude", environ=env, folder=Path(folder) / "operator", node_from=Path(folder) / "operator")
            self.assertEqual((str(mac.exception), mac.exception.kind), (agents.NODE_NOT_PLACED, "node"))
            self.assertNotIn("server", str(mac.exception))


class Operator(unittest.TestCase):
    # the pin folder of the claude lockfile this checkout pins: the one a start's tidy keeps, since a
    # server's operator runs the agents' lanes and tidies other pins away when it starts
    CURRENT_PIN = hashlib.sha256((OPERATOR / "agents" / "claude" / "package-lock.json").read_bytes()).hexdigest()[:16]

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-node-run-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        self.folder = self.dir / ".facilitator" / "operator"
        self.folder.mkdir(parents=True)
        self.rec = {"server": "lab", "name": "lab", "board": "http://127.0.0.1:9", "home": str(self.dir / ".facilitator")}
        self.addCleanup(agent_operator.DOWNLOADS.clear)
        agent_operator.DOWNLOADS.clear()
        self.addCleanup(agent_operator.FORGOTTEN.clear)
        agent_operator.FORGOTTEN.clear()
        patch = mock.patch.object(agent_operator, "HERE", self.folder)
        patch.start()
        self.addCleanup(patch.stop)

    def chosen(self, claude, codex):
        agents.write_chosen(self.folder, {"claude": claude, "codex": codex})

    def state(self):
        return json.loads((Path(self.rec["home"]) / "operator.state").read_text())

    def test_node_then_only_the_agents_the_mac_chose(self):
        self.chosen(True, False)
        order = []
        with mock.patch.object(fetch, "install_node", lambda *a, **k: order.append(("node", a[0]))), \
                mock.patch.object(agents, "install", lambda name, entry, folder, *a, **k: order.append((name, folder))):
            agent_operator.download(self.rec)
        self.assertEqual(order, [("node", self.folder), ("claude", self.folder)])
        self.assertEqual(self.state()["downloads"], {"node": {"state": "ready"}, "claude": {"state": "ready"}})

    def test_both_chosen_one_after_another(self):
        self.chosen(True, True)
        order = []
        with mock.patch.object(fetch, "install_node", lambda *a, **k: order.append("node")), \
                mock.patch.object(agents, "install", lambda name, *a, **k: order.append(name)):
            agent_operator.download(self.rec)
        self.assertEqual(order, ["node", "claude", "codex"])

    def test_no_record_from_the_mac_means_no_agent_but_still_node(self):
        order = []
        with mock.patch.object(fetch, "install_node", lambda *a, **k: order.append("node")), \
                mock.patch.object(agents, "install", lambda name, *a, **k: order.append(name)):
            agent_operator.download(self.rec)
        self.assertEqual(order, ["node"])

    def test_a_failure_is_in_the_state_and_the_log_and_stops_nothing_else(self):
        self.chosen(True, True)

        def refuse(name, entry, folder, *a, **k):
            if name == "claude":
                raise agents.AgentUnavailable("Facilitator's copy of Claude Code could not be downloaded: x.", "install")

        def node(*a, **k):
            raise fetch.FetchError("the Node download did not match its pinned SHA-256")

        with mock.patch.object(fetch, "install_node", node), mock.patch.object(agents, "install", refuse):
            agent_operator.download(self.rec)
        down = self.state()["downloads"]
        self.assertEqual(down["node"]["state"], "failed")
        self.assertIn("pinned SHA-256", down["node"]["why"])
        self.assertEqual(down["claude"]["state"], "failed")
        self.assertEqual(down["codex"], {"state": "ready"})
        log = operator_log(self.rec["home"])
        self.assertIn("pinned SHA-256", log)

    def test_an_agent_already_installed_is_not_downloaded_again(self):
        self.chosen(True, False)
        with mock.patch.object(fetch, "install_node"), mock.patch.object(agents, "installed", lambda *a, **k: self.folder), \
                mock.patch.object(agents, "install") as install:
            agent_operator.download(self.rec)
        install.assert_not_called()
        self.assertEqual(self.state()["downloads"]["claude"], {"state": "ready"})

    def test_progress_beside_the_polls_own_state(self):
        agent_operator.write_state(self.rec, True)
        agent_operator.progress(self.rec, "node", "downloading")
        got = self.state()
        self.assertTrue(got["connected"])
        self.assertEqual(got["downloads"], {"node": {"state": "downloading"}})
        agent_operator.write_state(self.rec, True)
        self.assertEqual(self.state()["downloads"], {"node": {"state": "downloading"}})

    def test_status_says_how_far_each_one_is(self):
        agent_operator.write_state(self.rec, True)
        agent_operator.progress(self.rec, "node", "ready")
        agent_operator.progress(self.rec, "claude", "downloading")
        agent_operator.progress(self.rec, "codex", "failed", "Facilitator's copy of Codex could not be downloaded: x.")
        lock = agent_operator.take_lock(self.rec)
        self.addCleanup(os.close, lock)
        with mock.patch("sys.stdout", io.StringIO()) as out:
            agent_operator.status(self.rec)
        text = out.getvalue()
        self.assertIn("Node 22 is downloaded.", text)
        self.assertIn("Facilitator's copy of Claude Code is downloading.", text)
        self.assertIn("⚠ Facilitator's copy of Codex could not be downloaded: x.", text)
        self.assertNotIn("downloaded: Facilitator's copy", text)

    def populate(self):
        (self.folder / "node" / "v22.1.1").mkdir(parents=True)
        (self.folder / "agents" / "claude" / self.CURRENT_PIN).mkdir(parents=True)
        (self.folder / "agents" / "claude" / "package.json").write_text("{}")

    def run_refused(self, key_after=None):
        """run() on a server the board says, sealed, it forgot, without its download."""
        top = Path(self.rec["home"])
        (top / "operator.key").write_text("a1" * 32 + "\n")
        self.populate()

        def refuse(base, target, server, secret, challenge, body, seconds):
            if key_after:
                (top / "operator.key").write_text(key_after + "\n")
            return 401, {"error": "this server was forgotten: pair it again", "forgotten": True}, True

        with mock.patch.object(agent_operator, "door_post", refuse), mock.patch.object(agent_operator, "download"):
            self.assertEqual(agent_operator.run(self.rec), 1)

    def test_a_forgotten_server_waits_for_a_running_install_and_the_download_stops(self):
        self.chosen(True, True)
        self.populate()
        self.addCleanup(agent_operator.FORGOTTEN.clear)
        lock = os.open(str(self.folder / "node" / "install.lock"), os.O_RDWR | os.O_CREAT)
        agent_operator.fcntl.flock(lock, agent_operator.fcntl.LOCK_EX)
        done = threading.Event()
        threading.Thread(target=lambda: (agent_operator.remove_downloads(), done.set()), daemon=True).start()
        time.sleep(0.6)
        self.assertFalse(done.is_set())
        self.assertTrue((self.folder / "node" / "v22.1.1").is_dir())
        os.close(lock)
        self.assertTrue(done.wait(5))
        self.assertFalse((self.folder / "node").exists())
        self.assertFalse((self.folder / "agents").exists())
        with mock.patch.object(fetch, "install_node") as node, mock.patch.object(agents, "install") as install:
            agent_operator.download(self.rec)
        node.assert_not_called()
        install.assert_not_called()

    def test_a_download_stops_between_items_once_the_server_is_forgotten(self):
        self.chosen(True, True)
        self.addCleanup(agent_operator.FORGOTTEN.clear)
        agent_operator.FORGOTTEN.clear()
        order = []

        def node(*a, **k):
            order.append("node")
            agent_operator.FORGOTTEN.set()

        with mock.patch.object(fetch, "install_node", node), \
                mock.patch.object(agents, "install", lambda name, *a, **k: order.append(name)):
            agent_operator.download(self.rec)
        self.assertEqual(order, ["node"])

    def test_status_says_node_is_downloaded_when_it_is_on_disk_before_the_first_poll(self):
        version, sums = fetch.node_pin()
        home = self.folder / "node" / ("v" + version)
        (home / "bin").mkdir(parents=True)
        (home / "bin" / "node").write_text("#!/bin/sh\n")
        (home / fetch.NODE_STAMP).write_text(sums["%s-%s" % fetch.this_machine()] + "\n")
        agent_operator.write_state(self.rec, False)
        lock = agent_operator.take_lock(self.rec)
        self.addCleanup(os.close, lock)
        with mock.patch("sys.stdout", io.StringIO()) as out:
            agent_operator.status(self.rec)
        self.assertIn("✓ Node 22 is downloaded.", out.getvalue())
        self.assertNotIn("not downloaded yet", out.getvalue())

    def test_status_says_why_node_failed_in_one_sentence(self):
        agent_operator.write_state(self.rec, True)
        agent_operator.progress(self.rec, "node", "failed", "the server said 404")
        lock = agent_operator.take_lock(self.rec)
        self.addCleanup(os.close, lock)
        with mock.patch("sys.stdout", io.StringIO()) as out:
            agent_operator.status(self.rec)
        self.assertIn("⚠ Node 22 could not be downloaded: the server said 404.\n", out.getvalue())

    def test_a_forgotten_server_loses_node_and_agents(self):
        self.run_refused()
        self.assertFalse((self.folder / "node").exists())
        self.assertFalse((self.folder / "agents").exists())
        self.assertTrue(self.folder.is_dir())

    def test_a_server_paired_again_does_not(self):
        self.run_refused(key_after="b2" * 32)
        self.assertTrue((self.folder / "node" / "v22.1.1").is_dir())
        self.assertTrue((self.folder / "agents" / "claude" / self.CURRENT_PIN).is_dir())

    def test_the_poll_does_not_wait_for_the_download(self):
        top = Path(self.rec["home"])
        (top / "operator.key").write_text("a1" * 32 + "\n")
        release = threading.Event()
        started = threading.Event()

        def slow(rec, *a, **k):
            started.set()
            release.wait(10)

        polls = []

        def poll(base, target, server, secret, challenge, body, seconds):
            polls.append(time.monotonic())
            return (200, {}, True) if len(polls) == 1 else (401, {"error": "this server was forgotten: pair it again", "forgotten": True}, True)

        self.addCleanup(release.set)
        with mock.patch.object(agent_operator, "door_post", poll), mock.patch.object(agent_operator, "download", slow):
            began = time.monotonic()
            self.assertEqual(agent_operator.run(self.rec), 1)
        self.assertTrue(started.wait(5))
        self.assertLess(time.monotonic() - began, 5)
        self.assertEqual(len(polls), 2)     # the first sealed answer started the download

    def test_a_refused_key_never_starts_the_download(self):
        top = Path(self.rec["home"])
        (top / "operator.key").write_text("a1" * 32 + "\n")
        with mock.patch.object(agent_operator, "door_post", lambda *a, **k: (401, {"error": "this server was forgotten: pair it again", "forgotten": True}, True)), \
                mock.patch.object(agent_operator, "download") as download:
            self.assertEqual(agent_operator.run(self.rec), 1)
        time.sleep(0.2)
        download.assert_not_called()

    def test_a_disk_error_or_any_other_error_is_recorded_and_stops_nothing(self):
        self.chosen(True, True)

        def broken(name, entry, folder, *a, **k):
            if name == "claude":
                raise RuntimeError("odd")

        def node(*a, **k):
            raise OSError(28, "No space left on device")

        with mock.patch.object(fetch, "install_node", node), mock.patch.object(agents, "install", broken):
            agent_operator.download(self.rec)
        down = self.state()["downloads"]
        self.assertEqual(down["node"]["state"], "failed")
        self.assertEqual(down["claude"]["state"], "failed")
        self.assertEqual(down["codex"], {"state": "ready"})
        self.assertNotIn("downloading", json.dumps(down))

    def test_status_says_node_is_not_downloaded_yet_before_any_download(self):
        agent_operator.write_state(self.rec, True)
        lock = agent_operator.take_lock(self.rec)
        self.addCleanup(os.close, lock)
        with mock.patch("sys.stdout", io.StringIO()) as out:
            agent_operator.status(self.rec)
        self.assertIn("Node 22 is not downloaded yet.", out.getvalue())

    def test_the_test_switch_keeps_an_operator_off_the_network(self):
        top = Path(self.rec["home"])
        (top / "operator.key").write_text("a1" * 32 + "\n")
        with mock.patch.dict(os.environ, {"FACILITATOR_TEST_NO_DOWNLOADS": "1"}), \
                mock.patch.object(agent_operator, "door_post", lambda *a, **k: (401, {"error": "this server was forgotten: pair it again", "forgotten": True}, True)), \
                mock.patch.object(agent_operator, "download") as download:
            agent_operator.run(self.rec)
        download.assert_not_called()


class Pairing(unittest.TestCase):
    CURRENT = hashlib.sha256(b"lock\n").hexdigest()[:16]

    def test_the_bundle_holds_every_module_lanes_imports_the_pin_and_the_package_files(self):
        got = set(operator_link.OPERATOR_FILES)
        want = {"app/agent_operator/" + n for n in (
            "agent_operator.py", "board.py", "folders.py", "acp.py", "agents.py", "cards.py", "coauthor.py", "lanes.py",
            "fetch.py", "door.py", "attachments.py", "steps.py", "explain.py", "explain-prompt.txt",
            "handoff-instructions.md", "node.json",
            "agents/claude/package.json", "agents/claude/package-lock.json", "agents/codex/package.json",
            "agents/codex/package-lock.json", "pair.py", "update.py")} | {"app/agent_names.py"}
        self.assertEqual(got, want)
        self.assertTrue(got <= set(operator_link.BUNDLE))
        self.assertFalse([f for f in operator_link.BUNDLE if f.endswith(".npmrc")])
        for rel in operator_link.OPERATOR_FILES:
            self.assertTrue((OUTER / rel).is_file(), rel)
        # every module lanes.py, agents.py, cards.py, acp.py and agent_operator.py import is in it
        local = {p.stem for p in OPERATOR.glob("*.py")}
        for name in ("lanes", "agents", "cards", "acp", "agent_operator", "fetch", "board", "folders", "door", "steps",
                     "explain", "attachments"):
            text = (OPERATOR / (name + ".py")).read_text()
            for module in re.findall(r"^\s*(?:import|from)\s+(\w+)", text, re.M):
                if module in local:
                    self.assertIn("app/agent_operator/%s.py" % module, got, "%s imports %s" % (name, module))

    def test_the_bundle_carries_node_json_and_the_digest_covers_it(self):
        files = operator_link.bundle(OUTER)
        self.assertEqual(json.loads(files["app/agent_operator/node.json"][0]), json.loads((OPERATOR / "node.json").read_text()))
        before = operator_link.files_digest(files)
        files["app/agent_operator/node.json"][0] += " "
        self.assertNotEqual(operator_link.files_digest(files), before)

    def test_pairing_hands_the_server_the_agents_the_mac_chose(self):
        with tempfile.TemporaryDirectory() as data:
            self.assertIsNone(operator_link.chosen_agents(Path(data)))
            (Path(data) / "operator" / "agents").mkdir(parents=True)
            chosen = Path(data) / "operator" / "agents" / "chosen.json"
            chosen.write_text('{"claude": true, "codex": false}\n')
            self.assertEqual(operator_link.chosen_agents(Path(data)), {"claude": True, "codex": False})
            for odd in ('{"claude": true}', '{"claude": 1, "codex": 0}', "[]", "nope"):
                chosen.write_text(odd)
                self.assertIsNone(operator_link.chosen_agents(Path(data)), odd)

    def test_the_server_takes_only_the_two_shapes(self):
        self.assertTrue(pair.chosen_shape(None))
        self.assertTrue(pair.chosen_shape({"claude": True, "codex": False}))
        for odd in ({"claude": True}, {"claude": True, "codex": "y"}, {"claude": 1, "codex": 0}, [], "x",
                    {"claude": True, "codex": True, "extra": True}):
            self.assertFalse(pair.chosen_shape(odd), odd)

    def put(self, held=False, agents_chosen=None):
        home = Path(tempfile.mkdtemp(prefix="operator-node-pair-")).resolve()
        self.addCleanup(shutil.rmtree, home, ignore_errors=True)
        top = home / ".facilitator"
        top.mkdir()
        files = {"app/agent_operator/agent_operator.py": ["# op\n", 0o700], "app/agent_names.py": ["# names\n", 0o700],
                 "app/agent_operator/agents/claude/package.json": ["{}\n", 0o600],
                 "app/agent_operator/agents/claude/package-lock.json": ["lock\n", 0o600],
                 ".agents/skills/facilitator/SKILL.md": ["skill\n", 0o600]}
        if held:
            operator = top / "operator"
            (operator / "node" / "v22.1.1" / "bin").mkdir(parents=True)
            (operator / "node" / "v22.1.1" / "bin" / "node").write_text("downloaded")
            (operator / "agents" / "claude" / "fedcba9876543210").mkdir(parents=True)    # a replaced pin
            pin = operator / "agents" / "claude" / self.CURRENT
            (pin / "node_modules").mkdir(parents=True)
            (pin / "installed-lock.sha256").write_text("x")
            (operator / "agents" / "claude" / "package.json").write_text("old")
            (operator / "agents" / "chosen.json").write_text('{"claude": false, "codex": true}')
            (operator / "agents" / "claude" / "notapin").mkdir()
        said = {"server": "lab", "name": "lab", "files": files, "agents": agents_chosen}
        pair.put_skill(top, said, "http://127.0.0.1:1")
        return top

    def test_agent_names_lands_beside_the_operator_where_lanes_reads_it(self):
        top = self.put()
        self.assertEqual((top / "operator" / "agent_names.py").read_text(), "# names\n")
        self.assertFalse((top / "skill" / "app" / "agent_names.py").exists())
        self.assertEqual((top / "operator" / "agents" / "claude" / "package.json").read_text(), "{}\n")

    def test_pair_py_and_lanes_agree_on_where_agent_names_is(self):
        text = (OPERATOR / "lanes.py").read_text()
        self.assertIn('HERE / "agent_names.py"', text)
        self.assertEqual(pair.AGENT_NAMES, operator_link.AGENT_NAMES)

    def test_the_mac_s_choice_is_written_and_none_writes_nothing(self):
        top = self.put(agents_chosen={"claude": True, "codex": False})
        self.assertEqual(json.loads((top / "operator" / "agents" / "chosen.json").read_text()),
                         {"claude": True, "codex": False})
        self.assertEqual(stat.S_IMODE((top / "operator" / "agents" / "chosen.json").stat().st_mode), 0o600)
        top = self.put()
        self.assertFalse((top / "operator" / "agents" / "chosen.json").exists())

    def test_pairing_again_keeps_what_was_downloaded_and_replaces_the_choice(self):
        top = self.put(held=True, agents_chosen={"claude": True, "codex": True})
        operator = top / "operator"
        self.assertEqual((operator / "node" / "v22.1.1" / "bin" / "node").read_text(), "downloaded")
        self.assertTrue((operator / "agents" / "claude" / self.CURRENT / "installed-lock.sha256").is_file())
        self.assertFalse((operator / "agents" / "claude" / "fedcba9876543210").exists())     # the replaced pin is not carried
        self.assertEqual((operator / "agents" / "claude" / "package.json").read_text(), "{}\n")     # the new one
        self.assertFalse((operator / "agents" / "claude" / "notapin").exists())     # only pins are kept
        self.assertEqual(json.loads((operator / "agents" / "chosen.json").read_text()), {"claude": True, "codex": True})

    def test_pairing_again_with_no_choice_does_not_keep_the_old_one(self):
        top = self.put(held=True)
        self.assertFalse((top / "operator" / "agents" / "chosen.json").exists())


if __name__ == "__main__":
    unittest.main()
