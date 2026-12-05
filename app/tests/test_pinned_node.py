"""Every build, check and test the facilitator command runs uses the Node release pinned
in app/agent_operator/node.json, and no other (app/facilitator: pinned_tools, app_node,
app_npm, app_tool_env, find_node_tools, cmd_node), against a small HTTP server on this
machine that stands in for nodejs.org. No node of the person's is run, and nothing leaves
this machine: the stand-ins first on PATH and the ones an old record names fail and write
down that they ran, and each test checks none did.

  other node     with a node and npm first on PATH and an old record naming others, the
                 pinned folder's programs are the ones named, and its folder is first on
                 PATH for a build
  first install  no node anywhere and nothing downloaded yet: facilitator node downloads
                 the release from the server, unpacks it, and runs it
  checksum       a download that does not match node.json's SHA-256 stops the command,
                 unpacks nothing, and runs no other node
  old records    a record that names another node and npm is rewritten to name the pinned
                 ones, its other keys kept
  private data   a first download in a folder with no data/ yet makes data/ and the
                 folders under it readable only by this account
  no app code    a folder with no desktop/electron downloads nothing to compare it
  uninstall      uninstall and cleanup remove data/build-node whatever is asked about the
                 data, it alone is no reason to ask, and a move into the app leaves it
  GitHub        tests.yml and release.yml read the Node version from node.json

    python3 -B -m unittest tests/test_pinned_node.py
"""

import hashlib
import inspect
import io
import json
import os
import re
import shutil
import sys
import tarfile
import threading
import unittest
from contextlib import redirect_stderr, redirect_stdout
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
TOP = APP.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
sys.path.insert(0, str(APP / "agent_operator"))
import fetch  # noqa: E402
import test_uno_command as base  # noqa: E402

NPM_CLI = "lib/node_modules/npm/bin/npm-cli.js"


def tarball(version):
    """A gzipped tarball like Node's, whose node prints that it is the downloaded one."""
    top = "node-v%s-%s-%s" % ((version,) + fetch.this_machine())
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w:gz") as tar:
        for path, text, mode in (("bin/node", '#!/bin/sh\necho "downloaded node $*"\n', 0o755),
                                 (NPM_CLI, "// npm\n", 0o755), ("LICENSE", "license\n", 0o644)):
            data = text.encode()
            info = tarfile.TarInfo("%s/%s" % (top, path))
            info.size, info.mode = len(data), mode
            tar.addfile(info, io.BytesIO(data))
        for name, target in (("bin/npm", "../" + NPM_CLI), ("bin/npx", "../lib/node_modules/npm/bin/npx-cli.js")):
            info = tarfile.TarInfo("%s/%s" % (top, name))
            info.type, info.linkname = tarfile.SYMTYPE, target
            tar.addfile(info)
    return raw.getvalue()


class PinnedNode(unittest.TestCase):
    def setUp(self):
        self.f = base.Fixture()
        self.addCleanup(self.f.clean)
        self.version = "22.1.1"
        self.data = tarball(self.version)
        self.asked = []
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                owner.asked.append(self.path)
                self.send_response(200)
                self.send_header("Content-Length", str(len(owner.data)))
                self.end_headers()
                self.wfile.write(owner.data)

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.base = "http://127.0.0.1:%d/dist/" % server.server_address[1]
        self.addCleanup(self.no_other_node_ran)

    def no_other_node_ran(self):
        self.assertFalse(self.f.caught.exists(), self.f.caught.read_text() if self.f.caught.exists() else "")

    def pin(self, sha):
        machine = "%s-%s" % fetch.this_machine()
        self.f.pin.write_text(json.dumps({"version": self.version, "sha256": {machine: sha}}))

    def no_node_yet(self):
        shutil.rmtree(self.f.board / "data" / "build-node")

    def record(self):
        return json.loads((self.f.board / "data" / "desktop-app.json").read_text())

    def test_the_pinned_programs_are_used_whatever_is_on_path_or_recorded(self):
        f = self.f
        cli = base.load_command(f.board, f.home)
        env = {"PATH": f.env["PATH"], "FACILITATOR_NODE_PIN": str(f.pin)}
        with mock.patch.dict(os.environ, env):
            self.assertEqual(cli.app_node(), str(f.node))
            self.assertEqual(cli.find_node_tools(), str(f.npm))
            self.assertEqual(cli.app_npm(), str(f.npm))
            self.assertEqual(cli.app_tool_env()["PATH"].split(os.pathsep)[0], str(f.node.parent))
        self.assertEqual(self.record()["node"], str(f.node))
        self.assertEqual(self.record()["npm"], str(f.npm))

    def test_a_first_install_with_no_node_downloads_checks_and_runs_the_pinned_one(self):
        f = self.f
        self.no_node_yet()
        self.pin(hashlib.sha256(self.data).hexdigest())
        done = f.run("node", "--version", env={"FACILITATOR_NODE_BASE": self.base})
        self.assertEqual((done.returncode, done.stdout), (0, "downloaded node --version\n"), done.stderr)
        self.assertEqual(self.asked, ["/dist/v%s/node-v%s-%s-%s.tar.gz" % ((self.version, self.version) + fetch.this_machine())])
        self.assertIn("Downloading Node %s" % self.version, done.stderr)
        folder = f.board / "data" / "build-node" / self.version / "node" / ("v" + self.version)
        self.assertTrue((folder / "bin" / "node").is_file())
        self.assertTrue(os.path.realpath(folder / "bin" / "npm").startswith(str(folder)))
        # the second run downloads nothing
        again = f.run("node", "-v", env={"FACILITATOR_NODE_BASE": self.base})
        self.assertEqual(again.stdout, "downloaded node -v\n")
        self.assertEqual(len(self.asked), 1)

    def test_a_download_that_does_not_match_its_checksum_stops_with_nothing_unpacked(self):
        f = self.f
        self.no_node_yet()
        self.pin("0" * 64)
        done = f.run("node", "--version", env={"FACILITATOR_NODE_BASE": self.base})
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("SHA-256", done.stdout + done.stderr)
        self.assertNotIn("downloaded node", done.stdout)
        room = f.board / "data" / "build-node" / self.version / "node"
        self.assertEqual([p.name for p in room.iterdir() if p.name.startswith("v") or p.name.startswith(".fetch-")], [])
        # a build refuses too, rather than falling back to the node on PATH
        build = f.run("app", "restart", env={"FACILITATOR_NODE_BASE": self.base})
        self.assertNotEqual(build.returncode, 0)

    def test_an_old_record_naming_another_node_is_rewritten_and_keeps_its_other_keys(self):
        f = self.f
        path = f.board / "data" / "desktop-app.json"
        record = json.loads(path.read_text())
        record["sign_identity"] = "Developer ID"
        path.write_text(json.dumps(record))
        self.assertEqual(record["node"], str(f.old_node))
        done = f.run("app", "restart")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        after = self.record()
        self.assertEqual((after["node"], after["npm"]), (str(f.node), str(f.npm)))
        self.assertEqual((after["sign_identity"], after["engine"], after["bundle"]),
                         ("Developer ID", "electron", str(f.bundle)))
        self.assertEqual(oct(path.stat().st_mode & 0o777), "0o600")
        self.assertTrue(all(call[0] in ("node", "npm", "open", "driver") for call in f.calls()))

    def test_a_first_download_in_a_folder_with_no_data_yet_leaves_data_private(self):
        f = self.f
        self.pin(hashlib.sha256(self.data).hexdigest())
        fresh = f.root / "fresh clone"
        fresh.mkdir()
        cli = base.load_command(f.board, f.home)
        cli.CLONE, cli.DATA = fresh, fresh / "data"
        with mock.patch.dict(os.environ, {"FACILITATOR_NODE_PIN": str(f.pin), "FACILITATOR_NODE_BASE": self.base}), \
                redirect_stderr(io.StringIO()):
            node, npm, why = cli.pinned_tools()
        self.assertIsNone(why)
        self.assertTrue(node.startswith(str(fresh / "data" / "build-node" / self.version) + os.sep), node)
        for folder in (fresh / "data", fresh / "data" / "build-node", fresh / "data" / "build-node" / self.version):
            self.assertEqual(oct(folder.stat().st_mode & 0o777), "0o700", folder)

    def test_a_folder_with_no_app_code_downloads_nothing_to_compare_it(self):
        f = self.f
        self.no_node_yet()
        self.pin(hashlib.sha256(self.data).hexdigest())
        cli = base.load_command(f.board, f.home)
        cli.APP_PROJECT = f.root / "no app code" / "desktop" / "electron"
        with mock.patch.dict(os.environ, {"FACILITATOR_NODE_PIN": str(f.pin), "FACILITATOR_NODE_BASE": self.base}):
            self.assertEqual(cli.app_fingerprints_now(), (None, "this checkout has no desktop/electron"))
        self.assertEqual(self.asked, [])
        self.assertFalse((f.board / "data" / "build-node").exists())

    def test_uninstall_and_cleanup_remove_the_downloaded_node_and_it_is_no_reason_to_ask(self):
        f = self.f
        cli = base.load_command(f.board, f.home)
        data = f.root / "a clone" / "data"
        (data / "build-node" / self.version / "node").mkdir(parents=True)
        (data / ".venv").mkdir()
        cli.DATA = data
        self.assertFalse(cli.board_data_found())
        out = io.StringIO()
        with redirect_stdout(out):
            cli.remove_build_node()
        self.assertFalse((data / "build-node").exists())
        self.assertIn("Removed the copy of Node downloaded for building and testing.", out.getvalue())
        for command in (cli.cmd_uninstall, cli.cmd_cleanup):
            source = inspect.getsource(command)
            at = source.index("remove_build_node()")
            self.assertNotIn("if not keep", source[at - 40:at], command.__name__)

    def test_a_move_into_the_app_leaves_the_downloaded_node_behind(self):
        import app_move
        old = self.f.root / "old clone"
        (old / "data" / "build-node" / self.version).mkdir(parents=True)
        (old / "data" / "build-node" / self.version / "node.tar.gz").write_text("x")
        (old / "data" / "state.json").write_text("{}")
        files, folders = app_move.data_files(old)
        self.assertEqual((list(files), folders), (["state.json"], []))

    def test_github_runs_read_the_node_release_from_node_json(self):
        for name in ("tests", "release"):
            text = (TOP / ".github" / "workflows" / (name + ".yml")).read_text()
            self.assertIn("app/agent_operator/node.json", text, name)
            self.assertIn("node-version: ${{ steps.pin.outputs.version }}", text, name)
            self.assertIsNone(re.search(r'node-version:\s*"?\d', text), name)


if __name__ == "__main__":
    unittest.main()
