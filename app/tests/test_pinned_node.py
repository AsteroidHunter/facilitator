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
  GitHub         tests.yml and release.yml read the Node version from node.json

    python3 -B -m unittest tests/test_pinned_node.py
"""

import hashlib
import io
import json
import os
import re
import shutil
import sys
import tarfile
import threading
import unittest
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

    def test_github_runs_read_the_node_release_from_node_json(self):
        for name in ("tests", "release"):
            text = (TOP / ".github" / "workflows" / (name + ".yml")).read_text()
            self.assertIn("app/agent_operator/node.json", text, name)
            self.assertIn("node-version: ${{ steps.pin.outputs.version }}", text, name)
            self.assertIsNone(re.search(r'node-version:\s*"?\d', text), name)


if __name__ == "__main__":
    unittest.main()
