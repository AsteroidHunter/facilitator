"""A project whose folder is renamed in Finder is followed by the board by itself
(server.py, "folder identity" and "the folder watch"), driven through the board's
own application with its files and its home in a temporary folder, and with a
scratch Claude Code config folder, never the real one.

  identity   a folder is known by its file id and creation time and by those of
             its .git entry; a link, a file, a missing path and a system with no
             creation times have none
  find       the one folder in the old parent with the stored identity is the
             renamed folder; every other finding changes nothing and says why:
             gone, replaced, or unsure (two candidates, a changed .git, a hidden
             name, another project's folder)
  record     a project records its folder's identity when it is added, at the
             first start with this build, and again on each good look
  rename     a renamed folder is repaired in one pass: dir, name, trust, the
             revision, the wanted lane and the poll's folders follow, and it
             survives a restart
  closed     a folder renamed while the board was down is repaired at its start
  reused     a new folder at the old name does not pull the project back
  trouble    every case that is not certain changes nothing, sets the status,
             skips the lane and shows in both readings
  find folder  the route repairs with the moved folder, asks before taking a
             different one, refuses another project's folder and an agent
  two        two projects renamed in one pass both follow
  server     a project on a paired server is never looked at

    python3 -B -m unittest tests/test_folder_rename.py -v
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
sys.path.insert(0, str(Path(__file__).resolve().parent))

from scratch_board import ScratchBoard  # noqa: E402

LOGS = Path(tempfile.mkdtemp(prefix="folder-rename-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_folder_rename", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()

PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}

HAS_BIRTH = hasattr(os.stat_result, "st_birthtime")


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


class Base(unittest.TestCase):
    """A board in a temporary folder with a home of its own and a Claude Code config folder of its own."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="folder-rename-run-")).resolve()
        self.home = self.dir / "home"
        self.config = self.dir / "claude-config"
        self.work = self.home / "work"
        self.work.mkdir(parents=True)
        self.config.mkdir()
        # the board's data folder and its checkout are the scratch folder's too: the real data folder holds
        # run.config.json, whose lanes (a folder under the home, said with ~) would otherwise land in this
        # home, and the real checkout's path would be named as the facilitator lane's folder
        self.checkout = self.dir / "checkout"
        self.checkout.mkdir()
        self.paths = mock.patch.multiple(
            S, DATA=self.dir, CLONE=self.checkout,
            STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.env = mock.patch.dict(os.environ, {"HOME": str(self.home), "CLAUDE_CONFIG_DIR": str(self.config)})
        self.env.start()
        S._claude_read.update(key=None, trusted=frozenset())
        S._folder_trouble.clear()
        S._load()
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.env.stop()
        self.paths.stop()
        S._claude_read.update(key=None, trusted=frozenset())
        S._folder_trouble.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def call(self, method, path, query="", body=b"", headers=None):
        if headers is None:
            headers = PAGE_READ if method == "GET" else PAGE_WRITE
        return asyncio.run(ask(self.app, method, path, query, body, headers))

    def make(self, name, git=None):
        """A folder in the work folder; git is "dir" or "file" for a .git entry."""
        folder = self.work / name
        folder.mkdir()
        if git == "dir":
            (folder / ".git").mkdir()
        elif git == "file":
            (folder / ".git").write_text("gitdir: ../elsewhere\n")
        return folder

    def add(self, name, git=None, trust="accepted"):
        """A project on a new folder, as the folder picker adds one: trusted first."""
        folder = self.make(name, git)
        return self.add_folder(folder, trust)

    def add_folder(self, folder, trust="accepted"):
        if trust:
            status, said = self.call("POST", "/trust", "", str(folder).encode())
            self.assertEqual(status, 200, said)
        status, made = self.call("POST", "/project", "name=" + folder.name, str(folder).encode())
        self.assertEqual(status, 200, made)
        return made["id"]

    def project(self, lane):
        with S._lock:
            return next(dict(p) for p in S._state["projects"] if p["id"] == lane)

    def saved(self, field="projects"):
        return json.loads(S.STATE_PATH.read_text())[field]

    def trusted_dirs(self):
        return [(e["dir"], e["source"]) for e in self.saved("trusted_folders")
                if e["dir"] != os.path.realpath(S.CLONE)]

    def restart(self):
        S._folder_trouble.clear()
        S._load()
        self.app = S.build_app()

    def look(self, only=None):
        return S._folder_look(only)

    def claude(self, projects, name=".claude.json"):
        (self.config / name).write_text(json.dumps({"numStartups": 3, "projects": projects}))

    def ident(self, folder):
        return S._folder_identity(str(folder))


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Identity(Base):
    def test_a_folder_is_known_by_its_id_and_creation_time_and_those_of_its_git_entry(self):
        plain = self.make("plain")
        found = S._folder_identity(str(plain))
        st = os.lstat(plain)
        self.assertEqual(found, {"ino": st.st_ino, "born": st.st_birthtime, "git": None})
        repo = self.make("repo", git="dir")
        found = S._folder_identity(str(repo))
        git = os.lstat(repo / ".git")
        self.assertEqual(found["git"], {"ino": git.st_ino, "born": git.st_birthtime})
        worktree = self.make("worktree", git="file")
        found = S._folder_identity(str(worktree))
        git = os.lstat(worktree / ".git")
        self.assertEqual(found["git"], {"ino": git.st_ino, "born": git.st_birthtime})
        # it reads back from JSON as it was written
        self.assertEqual(json.loads(json.dumps(found)), found)

    def test_a_rename_keeps_the_identity_and_a_new_folder_at_the_old_name_has_another(self):
        folder = self.make("before", git="dir")
        was = S._folder_identity(str(folder))
        folder.rename(self.work / "after")
        self.assertEqual(S._folder_identity(str(self.work / "after")), was)
        again = self.make("before", git="dir")
        self.assertNotEqual(S._folder_identity(str(again)), was)

    def test_a_link_a_file_and_a_missing_path_have_no_identity(self):
        folder = self.make("real")
        (self.work / "link").symlink_to(folder)
        (self.work / "a-file").write_text("x")
        for path in (self.work / "link", self.work / "a-file", self.work / "missing"):
            with self.subTest(path=path.name):
                self.assertIsNone(S._folder_identity(str(path)))

    def test_a_system_with_no_creation_times_gives_none_for_a_folder_and_for_its_git_entry(self):
        folder = self.make("repo", git="dir")
        with mock.patch.object(S, "_birth", lambda st: None):
            self.assertIsNone(S._folder_identity(str(folder)))
        real = S._birth
        calls = []

        def only_the_folder(st):
            calls.append(st.st_ino)
            return real(st) if len(calls) == 1 else None

        with mock.patch.object(S, "_birth", only_the_folder):
            self.assertIsNone(S._folder_identity(str(folder)), "a .git entry with no time is not a guess")


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Find(Base):
    """_find_renamed(lane, dir, identity, taken): what the old path's parent says."""

    def find(self, lane, folder, identity, taken=None):
        return S._find_renamed(lane, str(folder), identity, taken or {})

    def test_the_folder_still_at_its_path_is_fine(self):
        folder = self.make("here", git="dir")
        was = self.ident(folder)
        self.assertEqual(self.find("here", folder, was), ("ok", None))
        # the same, though its .git was made again: that is not a rename
        shutil.rmtree(folder / ".git")
        (folder / ".git").mkdir()
        self.assertEqual(self.find("here", folder, was), ("ok", None))

    def test_the_one_folder_in_the_parent_with_the_stored_identity_is_the_renamed_one(self):
        folder = self.make("before", git="dir")
        was = self.ident(folder)
        folder.rename(self.work / "after")
        self.assertEqual(self.find("before", folder, was), ("moved", str(self.work / "after")))
        # a folder and a copy of it: only the folder has the identity
        shutil.copytree(self.work / "after", self.work / "copy")
        self.assertEqual(self.find("before", folder, was), ("moved", str(self.work / "after")))

    def test_the_old_name_reused_does_not_hide_the_renamed_folder(self):
        folder = self.make("before")
        was = self.ident(folder)
        folder.rename(self.work / "after")
        self.make("before")
        self.assertEqual(self.find("before", folder, was), ("moved", str(self.work / "after")))

    def test_nothing_found_is_gone_and_another_folder_at_the_path_is_replaced(self):
        folder = self.make("before")
        was = self.ident(folder)
        shutil.rmtree(folder)
        self.assertEqual(self.find("before", folder, was), ("gone", None))
        self.make("before")
        self.assertEqual(self.find("before", folder, was), ("replaced", None))
        # a copy left in place of a deleted original is another folder
        shutil.rmtree(folder)
        self.make("copy")
        self.assertEqual(self.find("before", folder, was), ("gone", None))

    def test_a_link_at_the_old_path_is_not_the_folder(self):
        folder = self.make("before")
        was = self.ident(folder)
        folder.rename(self.work / "after")
        (self.work / "before").symlink_to(self.work / "after")
        self.assertEqual(self.find("before", folder, was), ("moved", str(self.work / "after")))
        (self.work / "before").unlink()
        (self.work / "before").write_text("a file now")
        self.assertEqual(self.find("before", folder, was), ("moved", str(self.work / "after")))

    def test_a_folder_moved_into_another_folder_or_made_a_link_reads_as_gone(self):
        folder = self.make("before")
        was = self.ident(folder)
        folder.rename(self.work / "after")
        (self.work / "after").rename(self.dir / "outside")
        self.assertEqual(self.find("before", folder, was), ("gone", None))
        (self.work / "after").symlink_to(self.dir / "outside")
        self.assertEqual(self.find("before", folder, was), ("gone", None), "a link to it is not it")

    def test_a_changed_git_entry_is_unsure_and_names_the_folder(self):
        folder = self.make("before", git="dir")
        was = self.ident(folder)
        folder.rename(self.work / "after")
        shutil.rmtree(self.work / "after" / ".git")
        (self.work / "after" / ".git").mkdir()
        self.assertEqual(self.find("before", folder, was), ("unsure", str(self.work / "after")))

    def test_a_folder_that_had_no_git_entry_and_has_one_now_is_unsure(self):
        folder = self.make("before")
        was = self.ident(folder)
        folder.rename(self.work / "after")
        (self.work / "after" / ".git").mkdir()
        self.assertEqual(self.find("before", folder, was), ("unsure", str(self.work / "after")))

    def test_a_hidden_new_name_and_one_outside_home_are_unsure(self):
        folder = self.make("before")
        was = self.ident(folder)
        folder.rename(self.work / ".after")
        self.assertEqual(self.find("before", folder, was), ("unsure", str(self.work / ".after")))
        (self.work / ".after").rename(self.work / "shown")
        with mock.patch.object(S, "_home", lambda: self.work / "deeper"):
            self.assertEqual(self.find("before", folder, was), ("unsure", str(self.work / "shown")))

    def test_the_folder_of_another_lane_is_unsure(self):
        folder = self.make("before")
        was = self.ident(folder)
        folder.rename(self.work / "after")
        found = self.find("before", folder, was, {"nutmeg": str(self.work / "after")})
        self.assertEqual(found, ("unsure", str(self.work / "after")))
        # a lane's own folder is not another's
        self.assertEqual(self.find("before", folder, was, {"before": str(self.work / "after")}),
                         ("moved", str(self.work / "after")))

    def test_two_folders_with_the_identity_are_unsure_with_no_name(self):
        folder = self.make("before")
        was = self.ident(folder)
        folder.rename(self.work / "one")
        (self.work / "two").mkdir()
        work = self.work

        class Entry:
            def __init__(self, name):
                self.name, self.path = name, str(work / name)

            def inode(self):
                return was["ino"]

            def is_dir(self, follow_symlinks=True):
                return True

        class Scan:
            def __init__(self, path):
                pass

            def __enter__(self):
                return iter([Entry("one"), Entry("two")])

            def __exit__(self, *args):
                return False

        same = lambda path: was if Path(path).name in ("one", "two") else None   # noqa: E731
        with mock.patch.object(S.os, "scandir", Scan), mock.patch.object(S, "_folder_identity", same):
            self.assertEqual(self.find("before", folder, was), ("unsure", None))

    def test_no_identity_recorded_finds_nothing(self):
        folder = self.make("before")
        folder.rename(self.work / "after")
        self.assertEqual(self.find("before", folder, None), ("gone", None))
        self.assertEqual(self.find("after", self.work / "after", None), ("ok", None))

    def test_a_system_with_no_creation_times_never_repairs_by_itself(self):
        folder = self.make("before")
        was = self.ident(folder)
        folder.rename(self.work / "after")
        with mock.patch.object(S, "_birth", lambda st: None):
            self.assertEqual(self.find("before", folder, was), ("gone", None))
            # a folder that is there is fine whatever the system can tell
            self.assertEqual(self.find("after", self.work / "after", was), ("ok", None))


class Server:
    """One of the person's servers, as _remote answers for it: a folder's real path there."""

    def __init__(self, sid):
        self.sid = sid

    def describe(self, sid, path):
        if sid != self.sid:
            return 400, {"error": "no such machine"}
        return 200, {"path": path.rstrip("/") or "/", "git": None}


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Record(Base):
    def test_a_project_records_its_folders_identity_when_it_is_added(self):
        lane = self.add("kept", git="dir")
        self.assertEqual(self.project(lane)["folder_id"], self.ident(self.work / "kept"))
        self.assertEqual(self.saved()[0]["folder_id"], self.ident(self.work / "kept"), "and keeps it")
        self.assertIsNotNone(self.project(lane)["folder_id"]["git"])
        plain = self.add("plain")
        self.assertIsNone(self.project(plain)["folder_id"]["git"])

    def test_a_server_project_records_no_identity(self):
        with mock.patch.object(S, "_remote", Server("lab")):
            status, made = self.call("POST", "/project", "name=jobs&machine=lab", b"/home/robin/jobs")
        self.assertEqual(status, 200, made)
        self.assertNotIn("folder_id", self.project(made["id"]))

    def test_a_project_from_before_gets_its_identity_at_the_first_start_when_its_folder_is_there(self):
        there, gone = self.add("there"), self.add("gone")
        with S._lock:
            for p in S._state["projects"]:
                del p["folder_id"]
            S._save()
        shutil.rmtree(self.work / "gone")
        self.restart()
        self.assertEqual(self.project(there)["folder_id"], self.ident(self.work / "there"))
        self.assertNotIn("folder_id", self.project(gone), "a folder already gone has nothing to record")
        # a server's project from before has none either
        with S._lock:
            S._state["projects"].append({"id": "lab", "name": "lab", "dir": "/home/robin/lab", "server": "lab"})
            S._save()
        self.restart()
        self.assertNotIn("folder_id", self.project("lab"))

    def test_an_identity_already_recorded_is_not_written_over_by_the_start(self):
        lane = self.add("kept")
        with S._lock:
            for p in S._state["projects"]:
                p["folder_id"] = {"ino": 1, "born": 2.0, "git": None}
            S._save()
        self.restart()
        self.assertEqual(self.project(lane)["folder_id"], {"ino": 1, "born": 2.0, "git": None})


class TrustMoves(Base):
    """The board's folder trust follows a renamed folder (server.py, _trust_follow)."""

    def entries(self):
        with S._lock:
            return {e["dir"]: e for e in S._state["trusted_folders"]}

    def test_the_old_paths_entry_gets_the_new_path_and_keeps_its_source_and_time(self):
        old, new = str(self.work / "old"), str(self.work / "new")
        with S._lock:
            S._trust("", old, "existing")
            before = dict(self.entries()[old])
            S._trust_follow(old, new, False)
        found = self.entries()
        self.assertNotIn(old, found)
        self.assertEqual(found[new], {**before, "dir": new})
        with S._lock:
            self.assertFalse(S._trusted_by_board("", old), "the old path is trusted no longer")
            self.assertTrue(S._trusted_by_board("", new))

    def test_a_folder_only_claude_code_trusted_gets_a_moved_entry(self):
        old, new = str(self.work / "old"), str(self.work / "new")
        with S._lock:
            S._trust_follow(old, new, True)
        entry = self.entries()[new]
        self.assertEqual((entry["source"], entry.get("server")), ("moved", None))
        self.assertNotIn(old, self.entries())

    def test_a_folder_nothing_trusted_gets_no_entry(self):
        old, new = str(self.work / "old"), str(self.work / "new")
        with S._lock:
            S._trust_follow(old, new, False)
        self.assertNotIn(new, self.entries())

    def test_a_new_path_already_trusted_is_not_entered_twice(self):
        old, new = str(self.work / "old"), str(self.work / "new")
        with S._lock:
            S._trust("", old, "existing")
            S._trust("", new, "accepted")
            S._trust_follow(old, new, False)
            kept = [e for e in S._state["trusted_folders"] if e["dir"] in (old, new)]
        self.assertEqual([(e["dir"], e["source"]) for e in kept], [(new, "accepted")])

    def test_a_servers_entry_for_the_same_path_is_left_alone(self):
        old, new = str(self.work / "old"), str(self.work / "new")
        with S._lock:
            S._trust("lab", old, "accepted")
            S._trust_follow(old, new, False)
            kept = [(e["dir"], e.get("server")) for e in S._state["trusted_folders"]]
        self.assertIn((old, "lab"), kept)
        self.assertNotIn((new, None), kept)

    def test_a_moved_entry_survives_a_restart(self):
        new = str(self.work / "new")
        with S._lock:
            S._trust_follow(str(self.work / "old"), new, True)
            S._save()
        self.restart()
        self.assertEqual(self.entries()[new]["source"], "moved")
        self.assertIn("moved", S.TRUST_SOURCES)


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Rename(Base):
    def test_a_renamed_folder_is_repaired_in_one_pass_and_the_change_survives_a_restart(self):
        lane = self.add("atlaslibrary", git="dir")
        old, new = self.work / "atlaslibrary", self.work / "atlasstacks"
        before = self.project(lane)
        rev = S._state["rev"]
        old.rename(new)
        self.assertTrue(self.look())
        found = self.project(lane)
        self.assertEqual((found["id"], found["dir"], found["name"]), (lane, str(new), "atlasstacks"))
        self.assertEqual(found["folder_id"], self.ident(new))
        self.assertEqual(found["folder_id"]["ino"], before["folder_id"]["ino"])
        self.assertGreater(S._state["rev"], rev, "the revision moved, so every page reads it")
        self.assertNotIn(lane, S._folder_trouble)
        self.assertEqual(self.trusted_dirs(), [(str(new), "accepted")], "the trust moved with it")
        self.assertEqual(self.saved()[0]["dir"], str(new), "saved")
        self.restart()
        self.assertEqual(self.project(lane)["dir"], str(new))
        self.assertEqual(self.trusted_dirs(), [(str(new), "accepted")])
        self.assertFalse(self.look(), "nothing more to do")

    def test_the_wanted_lane_and_the_polls_folders_name_the_new_folder(self):
        lane = self.add("atlaslibrary")
        self.ask_in(lane)
        old, new = self.work / "atlaslibrary", self.work / "atlasstacks"
        old.rename(new)
        self.assertTrue(self.look())
        with S._lock:
            wanted = S._wanted_lanes()
        self.assertEqual([(w["lane"], w["folder"], w["project"], w["trusted"]) for w in wanted],
                         [(lane, str(new), "atlasstacks", True)])

    def test_a_wanted_lane_is_looked_at_before_its_answer_is_built(self):
        lane = self.add("atlaslibrary")
        self.ask_in(lane)
        old, new = self.work / "atlaslibrary", self.work / "atlasstacks"
        old.rename(new)
        got = S._wanted_now()       # no pass of the watch has run: a card sent just after a rename starts right
        self.assertEqual([(w["lane"], w["folder"], w["trusted"]) for w in got], [(lane, str(new), True)])

    def test_a_folder_only_claude_code_trusted_is_trusted_by_a_moved_entry_after_the_rename(self):
        lane = self.add("claude-only", trust=None)
        old, new = self.work / "claude-only", self.work / "claude-new"
        self.claude({str(old): {"hasTrustDialogAccepted": True}})
        old.rename(new)
        self.assertTrue(self.look())
        self.assertEqual(self.project(lane)["dir"], str(new))
        self.assertEqual(self.trusted_dirs(), [(str(new), "moved")])

    def test_a_folder_nothing_trusted_is_repaired_and_trusted_by_nothing(self):
        lane = self.add("nobody", trust=None)
        (self.work / "nobody").rename(self.work / "somebody")
        self.assertTrue(self.look())
        self.assertEqual(self.project(lane)["dir"], str(self.work / "somebody"))
        self.assertEqual(self.trusted_dirs(), [])

    def test_a_new_folder_at_the_old_name_does_not_pull_the_project_back(self):
        lane = self.add("before")
        old, new = self.work / "before", self.work / "after"
        old.rename(new)
        (self.work / "before").mkdir()
        self.assertTrue(self.look())
        self.assertEqual(self.project(lane)["dir"], str(new))
        status, said = self.call("GET", "/trust", "path=" + str(self.work / "before"))
        self.assertEqual((status, said["trusted"]), (200, False), "the new folder is untrusted")
        self.assertEqual(self.trusted_dirs(), [(str(new), "accepted")])
        self.assertEqual(list((self.work / "before").iterdir()), [], "and untouched")
        # a worker that makes the old path again with mkdir -p changes nothing either
        shutil.rmtree(self.work / "before")
        (self.work / "before" / "deep").mkdir(parents=True)
        self.assertFalse(self.look())
        self.assertEqual(self.project(lane)["dir"], str(new))

    def test_two_projects_renamed_in_one_pass_both_follow(self):
        one, two = self.add("one", git="dir"), self.add("two")
        (self.work / "one").rename(self.work / "uno")
        (self.work / "two").rename(self.work / "dos")
        self.assertTrue(self.look())
        self.assertEqual(self.project(one)["dir"], str(self.work / "uno"))
        self.assertEqual(self.project(two)["dir"], str(self.work / "dos"))
        self.assertEqual(sorted(d for d, _ in self.trusted_dirs()), [str(self.work / "dos"), str(self.work / "uno")])

    def test_a_good_look_changes_nothing_and_saves_nothing(self):
        lane = self.add("steady", git="dir")
        rev, before = S._state["rev"], self.project(lane)
        self.assertFalse(self.look())
        self.assertEqual((S._state["rev"], self.project(lane)), (rev, before))

    def test_a_good_look_records_the_git_entry_made_again_and_an_identity_never_recorded(self):
        lane = self.add("steady", git="dir")
        shutil.rmtree(self.work / "steady" / ".git")
        (self.work / "steady" / ".git").mkdir()
        self.assertTrue(self.look())
        self.assertEqual(self.project(lane)["folder_id"], self.ident(self.work / "steady"))
        with S._lock:
            for p in S._state["projects"]:
                del p["folder_id"]
        self.assertTrue(self.look())
        self.assertEqual(self.project(lane)["folder_id"], self.ident(self.work / "steady"))

    def test_a_project_on_a_server_is_never_looked_at(self):
        with S._lock:
            S._state["projects"].append({"id": "lab", "name": "lab", "dir": "/home/robin/lab", "server": "lab"})
            S._save()
        with mock.patch.object(S, "_find_renamed") as find, mock.patch.object(S, "_folder_identity") as ident:
            self.assertFalse(self.look())
        find.assert_not_called()
        ident.assert_not_called()
        self.assertNotIn("lab", S._folder_trouble)

    def test_the_folder_watch_runs_on_a_thread_of_its_own_and_ends_with_the_board(self):
        lane = self.add("watched")
        (self.work / "watched").rename(self.work / "seen")
        with mock.patch.object(S, "FOLDER_LOOK", 0.05):
            thread = S.threading.Thread(target=S._folder_watch, daemon=True)
            thread.start()
            ends = time.monotonic() + 10
            while time.monotonic() < ends and self.project(lane)["dir"] != str(self.work / "seen"):
                time.sleep(0.05)
            self.assertEqual(self.project(lane)["dir"], str(self.work / "seen"))
            S._STOPPING.set()
            try:
                thread.join(5)
                self.assertFalse(thread.is_alive())
            finally:
                S._STOPPING.clear()

    def ask_in(self, lane):
        """A card with a message waiting on the lane, as the page sends one."""
        with S._lock:
            S._state["agents_since"] = time.time() - 60
            S._state["listeners"], S._state["ever_listened"] = {}, {}
            S._save()
        status, made = self.call("POST", "/create", "project=" + lane, b"A question")
        self.assertEqual(status, 200, made)
        self.assertEqual(self.call("POST", "/send", "box=" + made["id"], b"what do you think")[0], 200)
        S._typed_at.clear()
        return made["id"]


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Trouble(Base):
    """Every case that is not certain changes nothing, and says so."""

    def setUp(self):
        super().setUp()
        self.lane = self.add("atlaslibrary", git="dir")
        self.old = self.work / "atlaslibrary"
        self.before = self.project(self.lane)
        self.trust_before = self.trusted_dirs()
        self.rev = S._state["rev"]
        self.said = []
        patch = mock.patch.object(S, "_info", lambda kind, box="", /, **fields: self.said.append((kind, fields)))
        patch.start()
        self.addCleanup(patch.stop)

    def expect(self, kind, **more):
        self.look()
        self.assertEqual(self.project(self.lane), self.before, "the record changed")
        self.assertEqual(self.trusted_dirs(), self.trust_before, "the trust changed")
        found = S._folder_trouble[self.lane]
        self.assertEqual({k: found[k] for k in ("kind", "was")}, {"kind": kind, "was": str(self.old)})
        for name, value in more.items():
            self.assertEqual(found.get(name), value)
        return found

    def test_a_deleted_folder_is_gone(self):
        shutil.rmtree(self.old)
        self.expect("gone")

    def test_a_folder_moved_into_another_folder_or_to_the_trash_is_gone(self):
        (self.work / "inside").mkdir()
        self.old.rename(self.work / "inside" / "atlaslibrary")
        self.expect("gone")

    def test_a_copy_left_in_place_of_a_deleted_original_is_gone(self):
        shutil.copytree(self.old, self.work / "atlaslibrary copy", symlinks=True)
        shutil.rmtree(self.old)
        self.expect("gone")

    def test_another_folder_at_the_old_path_is_replaced(self):
        shutil.rmtree(self.old)
        self.make("atlaslibrary", git="dir")
        self.expect("replaced")

    def test_a_folder_renamed_with_its_git_entry_made_again_is_unsure_and_names_it(self):
        self.old.rename(self.work / "nutmeg")
        shutil.rmtree(self.work / "nutmeg" / ".git")
        (self.work / "nutmeg" / ".git").mkdir()
        self.expect("unsure", now=str(self.work / "nutmeg"))

    def test_a_hidden_new_name_is_unsure_and_names_it(self):
        self.old.rename(self.work / ".nutmeg")
        self.expect("unsure", now=str(self.work / ".nutmeg"))

    def test_a_new_name_outside_home_is_unsure(self):
        self.old.rename(self.work / "nutmeg")
        with mock.patch.object(S, "_home", lambda: self.work / "deeper"):
            self.expect("unsure", now=str(self.work / "nutmeg"))

    def test_a_new_name_that_is_another_projects_folder_is_unsure(self):
        other = self.add("nutmeg")
        shutil.rmtree(self.work / "nutmeg")
        self.before, self.trust_before = self.project(self.lane), self.trusted_dirs()
        self.old.rename(self.work / "nutmeg")
        self.look()
        self.assertEqual(self.project(self.lane), self.before)
        self.assertEqual(self.trusted_dirs(), self.trust_before)
        self.assertEqual(S._folder_trouble[self.lane]["kind"], "unsure")
        self.assertEqual(S._folder_trouble[self.lane]["now"], str(self.work / "nutmeg"))
        self.assertEqual(S._folder_trouble[other]["kind"], "replaced", "another folder is at its path now")

    def test_the_new_name_of_the_checkout_or_a_config_lane_is_not_a_project_folder(self):
        self.old.rename(self.work / "lane-folder")
        with mock.patch.object(S, "_LANE_DIRS", {"configured": str(self.work / "lane-folder")}):
            self.expect("unsure", now=str(self.work / "lane-folder"))

    def test_a_renamed_parent_folder_is_gone(self):
        self.work.rename(self.home / "work-renamed")
        self.old = self.work / "atlaslibrary"
        self.expect("gone")

    def test_a_project_with_no_identity_recorded_and_no_folder_is_gone(self):
        with S._lock:
            for p in S._state["projects"]:
                del p["folder_id"]
            S._save()
        self.before = self.project(self.lane)
        self.rev = S._state["rev"]
        self.old.rename(self.work / "nutmeg")
        self.expect("gone")

    def test_a_system_with_no_creation_times_never_follows_a_rename(self):
        self.old.rename(self.work / "nutmeg")
        with mock.patch.object(S, "_birth", lambda st: None):
            self.expect("gone")

    def test_the_status_is_set_the_revision_moves_and_the_log_says_it_once_for_each_change(self):
        shutil.rmtree(self.old)
        self.look()
        self.assertGreater(S._state["rev"], self.rev, "the pages read the revision, so they hear of it")
        self.look()
        self.look()
        self.assertEqual([f for k, f in self.said if k == "folder"], [{"change": "gone"}])
        rev = S._state["rev"]
        self.make("atlaslibrary")
        self.look()
        self.assertEqual([f for k, f in self.said if k == "folder"], [{"change": "gone"}, {"change": "replaced"}])
        self.assertGreater(S._state["rev"], rev)

    def test_the_folder_coming_back_clears_the_status_with_nothing_else_changed(self):
        # renamed to a name the board cannot use, then back
        self.old.rename(self.work / ".hidden")
        self.look()
        self.assertEqual(S._folder_trouble[self.lane]["kind"], "unsure")
        (self.work / ".hidden").rename(self.old)
        self.assertTrue(self.look())
        self.assertNotIn(self.lane, S._folder_trouble)
        self.assertEqual(self.project(self.lane), self.before)
        self.assertEqual(self.said[-1], ("folder", {"change": "found"}))

    def test_nothing_is_written_to_the_trust_record_or_the_project_by_a_status(self):
        shutil.rmtree(self.old)
        self.look()
        self.assertEqual(self.saved(), [self.before])
        self.assertEqual(self.trusted_dirs(), self.trust_before)


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Agents(Rename):
    """What the operator is told: no agent for a lane in question, and where each lane is."""

    test_names = None

    def answer(self):
        return asyncio.run(S._wanted_answer())

    def wanted_lanes(self):
        return [w["lane"] for w in S._wanted_now()]

    def test_a_lane_in_question_is_not_wanted_though_a_card_waits_on_it(self):
        lane = self.add("atlaslibrary")
        self.ask_in(lane)
        self.assertEqual(self.wanted_lanes(), [lane])
        shutil.rmtree(self.work / "atlaslibrary")
        self.look()
        self.assertEqual(self.wanted_lanes(), [], "the cards wait")
        with S._lock:
            self.assertEqual(S._wanted_lanes(), [])
        # the folder coming back makes it wanted again
        (self.work / "atlaslibrary").mkdir()
        S._folder_trouble.clear()
        with S._lock:
            S._state["projects"][0]["folder_id"] = self.ident(self.work / "atlaslibrary")
        self.assertEqual(self.wanted_lanes(), [lane])

    def test_the_answer_names_each_lanes_folder_of_this_mac_that_is_not_in_question(self):
        kept, gone = self.add("kept"), self.add("gone")
        shutil.rmtree(self.work / "gone")
        self.look()
        with S._lock:
            S._state["projects"].append({"id": "lab", "name": "lab", "dir": "/home/robin/lab", "server": "lab"})
        folders = self.answer()["folders"]
        self.assertEqual(folders[kept], str(self.work / "kept"))
        self.assertNotIn(gone, folders, "a lane in question is named no folder")
        self.assertNotIn("lab", folders, "a server's lane is not this Mac's")
        self.assertEqual(folders["facilitator"], str(S.CLONE), "the checkout's own lane is named too")
        with mock.patch.object(S, "_LANE_DIRS", {"configured": "/Users/x/config-lane"}):
            self.assertEqual(self.answer()["folders"].get("configured"), "/Users/x/config-lane")

    def test_the_answer_follows_a_rename_at_once(self):
        lane = self.add("atlaslibrary")
        (self.work / "atlaslibrary").rename(self.work / "atlasstacks")
        self.look()
        self.assertEqual(self.answer()["folders"][lane], str(self.work / "atlasstacks"))

    def test_a_paired_servers_wanted_lanes_are_not_looked_at_or_skipped(self):
        with S._lock:
            S._state["projects"].append({"id": "lab", "name": "lab", "dir": "/home/robin/lab", "server": "lab"})
            S._register_lane("lab")
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault("lab", empty)
        self.ask_in("lab")
        with mock.patch.object(S, "_folder_look") as look:
            found = S._wanted_now("lab")
        look.assert_not_called()
        self.assertEqual([w["lane"] for w in found], ["lab"])


for _name in [n for n in dir(Rename) if n.startswith("test_")]:
    setattr(Agents, _name, None)     # the inherited tests are Rename's own, run once there


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class FindFolder(Base):
    """POST /project-folder?project=ID[&confirm=1]: the person points a project at its folder."""

    def setUp(self):
        super().setUp()
        self.lane = self.add("atlaslibrary", git="dir")
        self.old = self.work / "atlaslibrary"
        self.stored = self.project(self.lane)

    def point(self, folder, confirm=False, lane=None, headers=None):
        query = "project=" + (lane or self.lane) + ("&confirm=1" if confirm else "")
        return self.call("POST", "/project-folder", query, str(folder).encode(), headers)

    def lose(self):
        """The folder moved into another folder, so the board cannot find it."""
        (self.work / "inside").mkdir()
        self.old.rename(self.work / "inside" / "atlaslibrary")
        self.look()
        self.assertEqual(S._folder_trouble[self.lane]["kind"], "gone")
        return self.work / "inside" / "atlaslibrary"

    def test_the_moved_folder_repairs_the_project_with_its_trust_carried(self):
        moved = self.lose()
        status, said = self.point(moved)
        self.assertEqual(status, 200, said)
        self.assertEqual((said["ok"], said["id"], said["dir"]), (True, self.lane, str(moved)))
        found = self.project(self.lane)
        self.assertEqual((found["dir"], found["name"]), (str(moved), "atlaslibrary"))
        self.assertEqual(found["folder_id"], self.ident(moved))
        self.assertEqual(self.trusted_dirs(), [(str(moved), "accepted")])
        self.assertNotIn(self.lane, S._folder_trouble)
        self.assertEqual(self.saved()[0]["dir"], str(moved))
        self.assertTrue(self.trusted_here(moved))

    def trusted_here(self, folder):
        status, said = self.call("GET", "/trust", "path=" + str(folder))
        self.assertEqual(status, 200)
        return said["trusted"]

    def test_a_folder_only_claude_code_trusted_is_carried_too(self):
        lane = self.add("claude-only", trust=None)
        old = self.work / "claude-only"
        self.claude({str(old): {"hasTrustDialogAccepted": True}})
        (self.work / "inside").mkdir()
        old.rename(self.work / "inside" / "claude-only")
        self.look()
        status, said = self.point(self.work / "inside" / "claude-only", lane=lane)
        self.assertEqual(status, 200, said)
        self.assertIn((str(self.work / "inside" / "claude-only"), "moved"), self.trusted_dirs())

    def test_a_different_folder_is_asked_about_and_then_taken_with_the_old_trust_dropped(self):
        self.lose()
        other = self.make("another", git="dir")
        before = self.project(self.lane)
        status, said = self.point(other)
        self.assertEqual((status, said), (409, {"error": "different folder"}))
        self.assertEqual(self.project(self.lane), before, "nothing changed")
        self.assertIn(self.lane, S._folder_trouble)
        status, said = self.point(other, confirm=True)
        self.assertEqual(status, 200, said)
        found = self.project(self.lane)
        self.assertEqual((found["dir"], found["name"], found["folder_id"]), (str(other), "another", self.ident(other)))
        self.assertNotIn(self.lane, S._folder_trouble)
        self.assertEqual(self.trusted_dirs(), [], "the old path's entry is dropped and the new folder is not trusted yet")
        self.assertFalse(self.trusted_here(other), "Claude Code's question runs when the project opens")
        self.claude({str(other): {"hasTrustDialogAccepted": True}})
        self.assertTrue(self.trusted_here(other), "unless Claude Code already trusts the folder")

    def test_another_folder_at_the_old_path_is_taken_by_use_it(self):
        shutil.rmtree(self.old)
        self.make("atlaslibrary")
        self.look()
        self.assertEqual(S._folder_trouble[self.lane]["kind"], "replaced")
        self.assertEqual(self.point(self.old)[0], 409)
        status, said = self.point(self.old, confirm=True)
        self.assertEqual(status, 200, said)
        self.assertEqual(self.project(self.lane)["folder_id"], self.ident(self.old))
        self.assertNotIn(self.lane, S._folder_trouble)
        self.assertFalse(self.look())

    def test_a_project_with_no_identity_recorded_asks_before_taking_a_folder(self):
        with S._lock:
            del S._state["projects"][0]["folder_id"]
            S._save()
        shutil.rmtree(self.old)
        self.look()
        other = self.make("another")
        self.assertEqual(self.point(other)[0], 409)
        self.assertEqual(self.point(other, confirm=True)[0], 200)
        self.assertEqual(self.project(self.lane)["dir"], str(other))

    def test_another_lanes_folder_is_refused_with_its_name(self):
        other = self.add("nutmeg")
        self.lose()
        before = self.project(self.lane)
        for confirm in (False, True):
            status, said = self.point(self.work / "nutmeg", confirm=confirm)
            self.assertEqual((status, said), (409, {"error": "that folder is already a project", "project": other}))
        self.assertEqual(self.project(self.lane), before)
        status, said = self.point(S.CLONE, confirm=True)
        self.assertEqual(status, 400, "outside home")

    def test_an_agent_is_refused(self):
        moved = self.lose()
        before = self.project(self.lane)
        status, said = self.point(moved, headers=CURL)
        self.assertEqual(status, 403, said)
        self.assertEqual(self.project(self.lane), before)

    def test_a_folder_that_is_not_one_under_home_is_refused(self):
        self.lose()
        (self.work / ".hid").mkdir()
        (self.work / "a-file").write_text("x")
        before = self.project(self.lane)
        for folder in ("/etc", str(self.work / "missing"), str(self.work / "a-file"), str(self.work / ".hid"), "", "x" * 5000):
            with self.subTest(folder=folder[:30]):
                self.assertEqual(self.point(folder, confirm=True), (400, {"error": "body must be a folder under home"}))
        self.assertEqual(self.project(self.lane), before)

    def test_an_unknown_project_and_a_servers_project_are_refused(self):
        moved = self.lose()
        self.assertEqual(self.point(moved, lane="nobody")[0], 404)
        with S._lock:
            S._state["projects"].append({"id": "lab", "name": "lab", "dir": "/home/robin/lab", "server": "lab"})
        self.assertEqual(self.point(moved, lane="lab")[0], 400)

    def test_a_project_not_in_question_is_not_pointed_elsewhere_and_its_own_folder_changes_nothing(self):
        other = self.make("another")
        before = self.project(self.lane)
        self.assertEqual(self.point(other, confirm=True), (409, {"error": "this project's folder is not in question"}))
        self.assertEqual(self.project(self.lane), before)
        rev = S._state["rev"]
        status, said = self.point(self.old)
        self.assertEqual(status, 200, said)
        self.assertEqual((self.project(self.lane), S._state["rev"]), (before, rev))

    def test_the_old_trust_entry_stays_when_another_project_has_that_folder(self):
        moved = self.lose()
        with S._lock:
            S._state["projects"].append({"id": "twin", "name": "twin", "dir": str(self.old)})
        other = self.make("another")
        self.assertEqual(self.point(other, confirm=True)[0], 200)
        self.assertIn((str(self.old), "accepted"), self.trusted_dirs())


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Readings(Base):
    """The status of a project in question shows in the Mac's reading and the phone's."""

    def phone(self):
        with S._lock:
            return json.loads(S._phone_state(None, []))

    def desk(self):
        status, said = self.call("GET", "/state")
        self.assertEqual(status, 200)
        return said

    def test_no_lane_in_question_means_no_field(self):
        self.add("fine")
        self.look()
        with S._lock:
            self.assertNotIn("folderTrouble", S._ui_state())
        self.assertNotIn("folderTrouble", self.phone())
        self.assertNotIn("folderTrouble", self.desk())

    def test_a_lane_in_question_shows_in_both_readings_with_its_paths_from_home(self):
        gone, replaced, unsure = self.add("gone"), self.add("replaced"), self.add("unsure")
        shutil.rmtree(self.work / "gone")
        shutil.rmtree(self.work / "replaced")
        self.make("replaced")
        (self.work / "unsure").rename(self.work / ".hidden")
        self.look()
        want = {gone: {"kind": "gone", "was": "~/work/gone"},
                replaced: {"kind": "replaced", "was": "~/work/replaced"},
                unsure: {"kind": "unsure", "was": "~/work/unsure", "now": "~/work/.hidden"}}
        with S._lock:
            self.assertEqual(S._ui_state()["folderTrouble"], want)
        self.assertEqual(self.phone()["folderTrouble"], want)
        self.assertEqual(self.desk()["folderTrouble"], want)

    def test_a_path_outside_home_is_shown_whole_and_the_status_goes_with_the_repair(self):
        lane = self.add("moving")
        (self.work / "moving").rename(self.work / "moved")
        with mock.patch.object(S, "_home", lambda: self.work / "deeper"):
            self.look()
            self.assertEqual(S._folder_trouble[lane]["kind"], "unsure")
        self.assertEqual(self.phone()["folderTrouble"][lane]["was"], str(self.work / "moving"))
        self.assertTrue(self.look())
        self.assertNotIn("folderTrouble", self.phone())
        self.assertNotIn("folderTrouble", self.desk())


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Navigator(Base):
    """The file navigator finds a project's internal and wiki folders after a rename."""

    def roots(self, lane):
        with mock.patch.object(S, "NAV_LANES", (lane,)):
            return {kind: path for kind, path in S._nav_roots(lane)}

    def test_the_folders_named_for_the_lane_are_offered_when_none_is_named_for_the_new_folder(self):
        lane = self.add("atlaslibrary")      # the lane's id may carry a number: ids are never reused
        old = self.work / "atlaslibrary"
        (old / (lane + "-internal")).mkdir()
        (old / (lane + "-wiki")).mkdir()
        new = self.work / "atlasstacks"
        self.assertEqual(self.roots(lane), {"internal": old / (lane + "-internal"),
                                            "wiki": old / (lane + "-wiki")})
        old.rename(new)
        self.assertTrue(self.look())
        self.assertEqual(self.roots(lane), {"internal": new / (lane + "-internal"), "wiki": new / (lane + "-wiki")})

    def test_a_folder_named_for_the_new_name_wins_and_each_kind_is_looked_for_on_its_own(self):
        lane = self.add("atlaslibrary")
        old = self.work / "atlaslibrary"
        (old / (lane + "-internal")).mkdir()
        (old / (lane + "-wiki")).mkdir()
        old.rename(self.work / "atlasstacks")
        self.look()
        new = self.work / "atlasstacks"
        (new / "atlasstacks-internal").mkdir()
        self.assertEqual(self.roots(lane), {"internal": new / "atlasstacks-internal", "wiki": new / (lane + "-wiki")})

    def test_a_project_with_neither_gets_the_folder_named_for_its_directory_and_a_lane_that_is_no_project_no_fallback(self):
        lane = self.add("plain")
        plain = self.work / "plain"
        self.assertEqual(self.roots(lane), {"internal": plain / "plain-internal", "wiki": plain / "plain-wiki"})
        with mock.patch.object(S, "_LANE_DIRS", {"configured": str(self.work / "plain")}):
            (plain / "configured-internal").mkdir()
            with mock.patch.object(S, "NAV_LANES", ("configured",)):
                found = {k: p for k, p in S._nav_roots("configured")}
        self.assertEqual(found["internal"], plain / "plain-internal", "a lane from run.config.json keeps the one rule")


@unittest.skipUnless(HAS_BIRTH, "this system reports no creation times")
class Closed(unittest.TestCase):
    """A scratch copy of the board, stopped and started again, never 8877."""

    def test_a_folder_renamed_while_the_board_was_down_is_followed_before_it_answers(self):
        root = Path(tempfile.mkdtemp(prefix="folder-rename-board-")).resolve()
        self.addCleanup(shutil.rmtree, root, True)
        board = ScratchBoard(root)
        self.addCleanup(board.stop)
        board.start()
        folder = board.home / "atlaslibrary"
        folder.mkdir()
        lane = board.add_project("atlaslibrary", folder)
        board.stop()
        folder.rename(board.home / "atlasstacks")
        board.start()           # returns when the board first answers a reading
        status, state = board.call("GET", "/state")
        self.assertEqual(status, 200)
        project = next(p for p in state["projects"] if p["id"] == lane)
        self.assertEqual((project["dir"], project["name"]), (str(board.home / "atlasstacks"), "atlasstacks"))
        self.assertEqual(state["pwds"][lane], str(board.home / "atlasstacks"))


if __name__ == "__main__":
    unittest.main()
