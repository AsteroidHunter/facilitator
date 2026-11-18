"""Folder trust for agents the board starts (server.py, "folder trust"; the
folder picker asks Claude Code's own question, folder-picker.js; this Mac's
operator starts no agent in a folder that is not trusted, lanes.py), driven
through the board's own application with its files and its home in a
temporary folder.

  existing  a board that never kept the record trusts every lane's folder it
            already had, this Mac's and each server's, and keeps the record
            as it is across a restart: a project added later is not trusted
            by it
  ask       a new folder is not trusted, a yes from the board's page records
            it once, by its real path, and the board then answers trusted
  agent     an agent may ask but never record a folder as trusted
  refused   a folder outside home, missing or a file is refused, and nothing
            is recorded
  claude    Claude Code's own record counts, read only: the folder's entry or
            one above it, up to the top of the git repository it is in; an
            entry that says false does not; the older .config.json is read
            when it has something in it
  server    a server's folder is trusted per server: its yes names the server,
            and the same path on this Mac is not trusted by it
  wanted    each wanted lane says whether its folder is trusted, the board's
            record under the lock and Claude Code's outside it
  sample    the sample folder the board makes itself is trusted; one it found
            already there is not
  operator  the operator starts nothing for a lane whose folder is not
            trusted, and says so once for what waits

    python3 -m unittest tests/test_folder_trust.py -v
"""

import asyncio
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "agent_operator"))

import lanes  # noqa: E402

LOGS = Path(tempfile.mkdtemp(prefix="folder-trust-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_folder_trust", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()

PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}


def scope_of(method, path, query="", headers=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None):
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return status, json.loads(data) if data else None


class Server:
    """One of the person's servers, as _remote answers for it: a folder's real path there."""

    def __init__(self, sid):
        self.sid = sid

    def describe(self, sid, path):
        if sid != self.sid:
            return 400, {"error": "no such machine"}
        return 200, {"path": path.rstrip("/") or "/", "git": None}


class FolderTrust(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="folder-trust-run-")).resolve()
        self.home = self.dir / "home"
        self.config = self.dir / "claude-config"
        for name in ("kept", "fresh", "cc/sub", "no", "outer/repo/deep", "outer/plain/inner", "linked-to"):
            (self.home / name).mkdir(parents=True)
        (self.home / "outer" / "repo" / ".git").mkdir()
        (self.home / "linked").symlink_to(self.home / "linked-to")
        (self.home / "a-file").write_text("not a folder")
        self.config.mkdir()
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.env = mock.patch.dict(os.environ, {"HOME": str(self.home), "CLAUDE_CONFIG_DIR": str(self.config)})
        self.env.start()
        S._claude_read.update(key=None, trusted=frozenset())
        S._load()
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.env.stop()
        self.paths.stop()
        S._claude_read.update(key=None, trusted=frozenset())
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def call(self, method, path, query="", body=b"", headers=None):
        if headers is None:
            headers = PAGE_READ if method == "GET" else PAGE_WRITE
        return asyncio.run(ask(self.app, method, path, query, body, headers))

    def trusted(self, folder, machine=None):
        query = "path=" + str(folder) + ("&machine=" + machine if machine else "")
        status, said = self.call("GET", "/trust", query)
        self.assertEqual(status, 200, said)
        return said["trusted"]

    def accept(self, folder, machine=None):
        return self.call("POST", "/trust", "machine=" + machine if machine else "", str(folder).encode())

    def saved(self):
        return json.loads(S.STATE_PATH.read_text())["trusted_folders"]

    def claude(self, projects, name=".claude.json"):
        (self.config / name).write_text(json.dumps({"numStartups": 3, "projects": projects}))

    def restart(self):
        S._load()
        self.app = S.build_app()

    # -- existing
    def test_a_board_from_before_trusts_every_folder_it_already_had_and_keeps_the_record(self):
        with S._lock:
            S._state["projects"] = [{"id": "kept", "name": "Kept", "dir": str(self.home / "kept")},
                                    {"id": "lab", "name": "Lab", "dir": "/home/robin/lab", "server": "lab"}]
            del S._state["trusted_folders"]
            S._migrate()
            S._save()
        found = {(e.get("server", ""), e["dir"]): e["source"] for e in self.saved()}
        self.assertEqual(found[("", str(self.home / "kept"))], "existing")
        self.assertEqual(found[("lab", "/home/robin/lab")], "existing")
        self.assertEqual(found[("", os.path.realpath(S.CLONE))], "existing", "a built-in lane's folder")
        self.assertTrue(self.trusted(self.home / "kept"))
        # a restart keeps the record as it is: a project added since is not trusted by it
        with S._lock:
            S._state["projects"].append({"id": "fresh", "name": "Fresh", "dir": str(self.home / "fresh")})
            S._save()
        self.restart()
        self.assertTrue(self.trusted(self.home / "kept"))
        self.assertFalse(self.trusted(self.home / "fresh"))
        # an entry that is not one is dropped
        with S._lock:
            S._state["trusted_folders"] += [{"dir": str(self.home / "fresh"), "source": "made up"}, "nonsense", {"dir": ""}]
            S._migrate()
        self.assertFalse(self.trusted(self.home / "fresh"))
        self.assertTrue(self.trusted(self.home / "kept"))

    # -- ask
    def test_a_new_folder_is_not_trusted_and_a_yes_from_the_page_records_it_once(self):
        self.assertEqual(self.call("GET", "/trust", "path=" + str(self.home / "fresh")),
                         (200, {"path": str(self.home / "fresh"), "trusted": False}))
        status, said = self.accept(self.home / "fresh")
        self.assertEqual((status, said), (200, {"ok": True, "path": str(self.home / "fresh")}))
        self.assertTrue(self.trusted(self.home / "fresh"))
        self.accept(self.home / "fresh")
        entries = [e for e in self.saved() if e["dir"] == str(self.home / "fresh")]
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["source"], "accepted")
        self.assertNotIn("server", entries[0])
        self.assertTrue(self.trusted(self.home / "fresh"), "kept across a restart")
        # a folder is kept by its real path, however it was named
        self.assertFalse(self.trusted(self.home / "linked-to"))
        status, said = self.accept(self.home / "linked")
        self.assertEqual((status, said["path"]), (200, str(self.home / "linked-to")))
        self.assertTrue(self.trusted(self.home / "linked-to"))
        self.assertTrue(self.trusted(self.home / "linked"))

    # -- agent
    def test_an_agent_may_ask_but_never_records_a_folder_as_trusted(self):
        before = self.saved()
        status, said = self.call("GET", "/trust", "path=" + str(self.home / "fresh"), headers=CURL)
        self.assertEqual((status, said["trusted"]), (200, False))
        status, said = self.call("POST", "/trust", "", str(self.home / "fresh").encode(), headers=CURL)
        self.assertEqual(status, 403, said)
        self.assertEqual(self.saved(), before)
        self.assertFalse(self.trusted(self.home / "fresh"))

    # -- refused
    def test_a_folder_outside_home_missing_or_a_file_is_refused_and_nothing_is_recorded(self):
        before = self.saved()
        for folder in ("/etc", str(self.home / "missing"), str(self.home / "a-file"), "", "x" * 5000):
            with self.subTest(folder=folder[:40]):
                self.assertEqual(self.call("GET", "/trust", "path=" + folder),
                                 (400, {"error": "body must be a folder under home"}))
                self.assertEqual(self.accept(folder), (400, {"error": "body must be a folder under home"}))
        self.assertEqual(self.saved(), before)

    # -- claude
    def test_claude_codes_own_record_counts_and_is_only_read(self):
        self.claude({str(self.home / "cc"): {"hasTrustDialogAccepted": True},
                     str(self.home / "no"): {"hasTrustDialogAccepted": False, "allowedTools": []},
                     str(self.home / "outer"): {"hasTrustDialogAccepted": True},
                     str(self.home / "kept"): {"lastCost": 1}})
        config = self.config / ".claude.json"
        before = (config.read_bytes(), config.stat().st_mtime_ns)
        record = self.saved()
        self.assertTrue(self.trusted(self.home / "cc"))
        self.assertTrue(self.trusted(self.home / "cc" / "sub"), "a folder above it says so, and no repository bounds it")
        self.assertFalse(self.trusted(self.home / "no"))
        self.assertFalse(self.trusted(self.home / "kept"), "an entry without the flag")
        self.assertTrue(self.trusted(self.home / "outer" / "plain" / "inner"))
        self.assertFalse(self.trusted(self.home / "outer" / "repo" / "deep"),
                         "a folder above the top of its repository was taken")
        self.assertFalse(self.trusted(self.home / "outer" / "repo"))
        self.assertEqual((config.read_bytes(), config.stat().st_mtime_ns), before, "Claude Code's record was written")
        self.assertEqual(self.saved(), record, "asking recorded something")
        # the repository's own top counts for a folder inside it
        self.claude({str(self.home / "outer" / "repo"): {"hasTrustDialogAccepted": True}})
        self.assertTrue(self.trusted(self.home / "outer" / "repo" / "deep"))
        # no file, or one that is not JSON, trusts nothing
        config.write_text("{not json")
        self.assertFalse(self.trusted(self.home / "outer" / "repo" / "deep"))
        config.unlink()
        self.assertFalse(self.trusted(self.home / "cc"))

    def test_the_older_config_file_is_read_when_it_has_something_in_it(self):
        self.claude({str(self.home / "cc"): {"hasTrustDialogAccepted": True}})
        (self.config / ".config.json").write_text("")
        self.assertTrue(self.trusted(self.home / "cc"), "an empty older file is passed over")
        self.claude({str(self.home / "no"): {"hasTrustDialogAccepted": True}}, name=".config.json")
        self.assertFalse(self.trusted(self.home / "cc"))
        self.assertTrue(self.trusted(self.home / "no"))

    def test_without_claude_config_dir_the_file_in_home_is_read(self):
        with mock.patch.dict(os.environ):
            del os.environ["CLAUDE_CONFIG_DIR"]
            self.assertEqual(S._claude_config_file(), self.home / ".claude.json")
            (self.home / ".claude.json").write_text(json.dumps({"projects": {str(self.home / "cc"): {
                "hasTrustDialogAccepted": True}}}))
            self.assertTrue(self.trusted(self.home / "cc"))

    # -- server
    def test_a_servers_folder_is_trusted_per_server(self):
        folder = str(self.home / "fresh")     # the same path as one of this Mac's
        with mock.patch.object(S, "_remote", Server("lab")):
            self.assertFalse(self.trusted("/home/robin/jobs", "lab"))
            status, said = self.accept("/home/robin/jobs", "lab")
            self.assertEqual((status, said), (200, {"ok": True, "path": "/home/robin/jobs"}))
            self.assertTrue(self.trusted("/home/robin/jobs", "lab"))
            self.accept(folder, "lab")
            self.assertTrue(self.trusted(folder, "lab"))
            self.assertEqual(self.call("GET", "/trust", "path=/x&machine=farm"), (400, {"error": "no such machine"}))
        self.assertFalse(self.trusted(folder), "a server's yes trusted this Mac's folder")
        entry = next(e for e in self.saved() if e["dir"] == "/home/robin/jobs")
        self.assertEqual((entry["server"], entry["source"]), ("lab", "accepted"))
        self.assertEqual(self.call("GET", "/trust", "path=/x&machine=lab"), (400, {"error": "no such machine"}))

    # -- wanted
    def test_each_wanted_lane_says_whether_its_folder_is_trusted(self):
        with S._lock:
            S._state["projects"] = [{"id": n, "name": n.title(), "dir": str(self.home / n)} for n in ("kept", "fresh", "cc")]
            for n in ("kept", "fresh", "cc"):
                S._register_lane(n)
                for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                    S._state[field].setdefault(n, empty)
            S._trust("", str(self.home / "kept"), "accepted")
            S._state["agents_since"] = time.time() - 60
            S._state["listeners"], S._state["ever_listened"] = {}, {}
            S._save()
        self.claude({str(self.home / "cc"): {"hasTrustDialogAccepted": True}})
        for lane in ("kept", "fresh", "cc"):
            status, made = self.call("POST", "/create", "project=" + lane, b"A question")
            self.assertEqual(status, 200, made)
            self.assertEqual(self.call("POST", "/send", "box=" + made["id"], b"what do you think")[0], 200)
        S._typed_at.clear()
        with S._lock:
            under = {w["lane"]: w["trusted"] for w in S._wanted_lanes()}
        self.assertEqual(under, {"kept": True, "fresh": False, "cc": False}, "the board's record alone, under the lock")
        self.assertEqual({w["lane"]: w["trusted"] for w in S._wanted_now()}, {"kept": True, "fresh": False, "cc": True})

    # -- readings
    def test_the_readings_name_the_lanes_whose_folder_the_boards_record_trusts(self):
        with S._lock:
            S._state["projects"] = [{"id": n, "name": n.title(), "dir": str(self.home / n)} for n in ("kept", "fresh", "cc")]
            S._state["projects"].append({"id": "lab", "name": "Lab", "dir": "/home/robin/lab", "server": "lab"})
            S._trust("", str(self.home / "kept"), "accepted")
            S._trust("lab", "/home/robin/lab", "accepted")
            S._save()
        self.claude({str(self.home / "cc"): {"hasTrustDialogAccepted": True}})

        def named():
            status, desk = self.call("GET", "/state")
            self.assertEqual(status, 200, desk)
            status, phone = self.call("GET", "/m/state")
            self.assertEqual(status, 200, phone)
            self.assertEqual(desk["trustedLanes"], phone["trustedLanes"], "the Mac and the phone are told the same")
            return set(desk["trustedLanes"]), phone["rev"]

        lanes_named, rev = named()
        self.assertIn("kept", lanes_named)
        self.assertIn("facilitator", lanes_named, "a built-in lane's folder, trusted since the record began")
        self.assertNotIn("fresh", lanes_named)
        self.assertNotIn("cc", lanes_named, "only Claude Code's record trusts it, which /trust reads and the reading does not")
        self.assertNotIn("lab", lanes_named, "a server's folder is asked about through /trust, which asks the server")
        self.assertTrue(self.trusted(self.home / "cc"))
        # a yes on the page is a new revision, and a phone holding the reading before it hears of it
        self.assertEqual(self.accept(self.home / "fresh")[0], 200)
        self.assertIn("fresh", named()[0])
        status, said = self.call("GET", "/m/state", "since=" + str(rev))
        self.assertEqual(status, 200, said)
        self.assertTrue(said["changed"])
        self.assertIn("fresh", said["trustedLanes"])

    # -- sample
    def test_the_sample_folder_the_board_makes_is_trusted_and_one_it_found_is_not(self):
        found = self.home / "fresh"
        status, _ = S._run_state_request(S._sample_lane, str(found), False)
        self.assertEqual(status, 200)
        self.assertFalse(self.trusted(found))
        made = self.home / "no"
        with S._lock:
            S._state["projects"] = [p for p in S._state["projects"] if not p.get("sample")]
        status, _ = S._run_state_request(S._sample_lane, str(made), True)
        self.assertEqual(status, 200)
        self.assertTrue(self.trusted(made))
        self.assertEqual(next(e for e in self.saved() if e["dir"] == str(made))["source"], "sample")


class OperatorTrust(unittest.TestCase):
    """The operator's side: Lanes.want starts nothing for a lane whose folder the
    board does not trust (the start itself is the test's, so nothing runs)."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="folder-trust-op-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.notes = []
        self.lanes = lanes.Lanes(self.root, "http://127.0.0.1:9", self.root / "agent.key", note=self.notes.append)
        self.started = []
        patch = mock.patch.object(lanes.Lanes, "_autostart",
                                  lambda me, lane, folder, project, since: self.started.append((lane, since)))
        patch.start()
        self.addCleanup(patch.stop)

    def want(self, since, **more):
        threads = self.lanes.want([{"lane": "demo", "folder": str(self.root), "project": "Demo", "since": since, **more}])
        for thread in threads:
            thread.join(5)
        with self.lanes._lock:
            self.lanes._starting.discard("demo")
        return threads

    def test_no_agent_starts_in_a_folder_the_board_does_not_trust_and_the_log_says_so_once(self):
        said = "did not start an agent (lane demo): the board does not trust the project's folder"
        for more in ({}, {"trusted": False}, {"trusted": "yes"}, {"trusted": 1}):
            with self.subTest(trusted=more):
                self.assertEqual(self.want(5.0, **more), [])
        self.assertEqual(self.started, [])
        self.assertEqual(self.notes.count(said), 1, self.notes)
        self.want(6.0, trusted=False)
        self.assertEqual(self.notes.count(said), 2, "something newer waits, and it is said again")
        self.want(6.0, trusted=True)
        self.assertEqual(self.started, [("demo", 6.0)])


if __name__ == "__main__":
    unittest.main()
