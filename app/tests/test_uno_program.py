"""Facilitator Uno's program copy: `facilitator _uno-program [--first]`
(app/facilitator), its shared names (app/uno.py) and the copy itself
(desktop/electron/scripts/uno-program.mjs).

Everything happens in a temporary folder whose path has a space in it: a
scratch HOME holding Library/Application Support, where Uno's folder goes; a
fixture cloned folder, a git repository holding the board's program copied
from this checkout, a tracked test file, a tracked TypeScript source, an
untracked file and a data/ of its own; and stand-ins for claude, codex, node,
npm and npx first on PATH, which only write down that they ran and fail. The
copy runs on the pinned Node, put in the fixture's data/build-node as
install_node leaves it, with a node that hands over to the one named by its
absolute path (FACILITATOR_TEST_NODE, else the node on the test's own PATH);
nothing is downloaded, and a node on PATH never runs. Bytecode goes to a scratch
folder of its own. Nothing outside the temporary folders is read or written.

  nothing    no Uno board, a board set up for another folder, a worktree of
             the clone and a second clone of it: exit 0, nothing said,
             nothing written anywhere
  first      --first lays the board out: Uno's folder and the board private,
             uno.json, the program with its modes and program.json with the
             label, no data/; the two W4 refusals change nothing
  copy       a second run copies nothing; a changed file is copied, a removed
             one goes, program.json is written last; untracked files,
             app/tests and app/ts never go; the board's data/ and the clone
             (its tree, its data/, its .git) stay byte for byte; nothing is
             written outside Uno's folder
  lock       a run waits for a lock another holds; two runs at once leave one
             whole program; a lock held past the wait gives W3
  failures   node failing or missing gives W3 and changes nothing; the script
             refuses a board and a clone that overlap, and a hook's git
             variables do not change what it reads
  marker     the moved-to-app marker in the clone does not stop it
  running    a copy under a board running from the board folder leaves that
             board answering
  names      app/uno.py's paths and records, Python 3.9's grammar, the words,
             and the command in no help text and among no guarded commands

    python3 -B -m unittest tests/test_uno_program.py
"""

import ast
import contextlib
import fcntl
import hashlib
import importlib.machinery
import importlib.util
import io
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
CHECKOUT = APP.parent
sys.path.insert(0, str(APP))
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP / "agent_operator"))
import scratch_board  # noqa: E402
import uno  # noqa: E402

# the specified words (W3, W4), exactly
W3 = "Facilitator Uno: the program was not copied ({}). facilitator restart tries again."
W4_BOARD = "Facilitator Uno already holds a board, so nothing was set up."
W4_FOLDER = "Facilitator Uno is set up for {}, so nothing was changed."

TOP_FILES = ("facilitator", "facilitator-command", "install.sh", "uninstall.sh", "LICENSE.md", "THIRD-PARTY-NOTICES.md")
STAND_INS = ("claude", "codex", "node", "npm", "npx")
LABEL = re.search(r'id="npversion">v([0-9]+\.[0-9]+\.[0-9]+)<', (APP / "index.html").read_text()).group(1)


def pin_node(folder):
    """The pinned Node in a cloned folder's data/build-node, as install_node leaves it, with a
    node that hands over to NODE and an npm that fails: nothing is downloaded, and a node on
    PATH is never the one that runs."""
    import fetch
    version, sums = fetch.node_pin()
    release = Path(folder) / "data" / "build-node" / version / "node" / ("v" + version)
    (release / "bin").mkdir(parents=True, exist_ok=True)
    (release / fetch.NODE_STAMP).write_text(sums["%s-%s" % fetch.this_machine()] + "\n")
    (release / "bin" / "node").write_text('#!/bin/sh\nexec "%s" "$@"\n' % NODE)
    (release / "bin" / "npm").write_text("#!/bin/sh\nexit 97\n")
    for name in ("node", "npm"):
        (release / "bin" / name).chmod(0o755)


def test_node():
    named = os.environ.get("FACILITATOR_TEST_NODE") or ""
    if os.path.isabs(named) and os.access(named, os.X_OK):
        return named
    found = shutil.which("node")
    return os.path.realpath(found) if found else None


NODE = test_node()
NO_NODE = "needs a node: set FACILITATOR_TEST_NODE to one's absolute path"

BASE = None
PYCACHE = None
SCRATCH = []


def setUpModule():
    global BASE, PYCACHE
    if not NODE:
        return
    top = Path(os.path.realpath(tempfile.mkdtemp(prefix="facilitator uno base ")))
    SCRATCH.append(top)
    PYCACHE = top / "bytecode"
    PYCACHE.mkdir()
    BASE = top / "clone"
    make_base(BASE, top / "Home")


def tearDownModule():
    for folder in SCRATCH:
        shutil.rmtree(folder, ignore_errors=True)


def git_env(home):
    return {"PATH": "/usr/bin:/bin", "HOME": str(home), "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "test@example.invalid",
            "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "test@example.invalid"}


def git(folder, *words, env):
    return subprocess.run(["git", "-C", str(folder), *words], env=env, check=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True).stdout


def make_base(base, home):
    """The fixture cloned folder, once: the board's program as this checkout
    has it now (so the copy, the command and a server run from it are this
    branch's), the copy's own scripts, and files that are never program."""
    home.mkdir()
    base.mkdir()
    for name in TOP_FILES:
        shutil.copy2(CHECKOUT / name, base / name)
    shutil.copy2(CHECKOUT / ".gitignore", base / ".gitignore")
    top_app = str(APP)

    def leave_out(folder, names):
        return [name for name in names if name in ("__pycache__", "node_modules")
                or (folder == top_app and name in ("tests", "ts"))]
    shutil.copytree(APP, base / "app", ignore=leave_out)
    shutil.copytree(CHECKOUT / ".agents", base / ".agents", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(CHECKOUT / "docs", base / "docs", ignore=shutil.ignore_patterns("images"))
    (base / "docs" / "images").mkdir()
    (base / "docs" / "images" / "fixture.svg").write_text("never program\n")
    for part in ("scripts", "src"):
        shutil.copytree(CHECKOUT / "desktop" / "electron" / part, base / "desktop" / "electron" / part)
    (base / "README.md").write_text("never program\n")
    (base / "app" / "tests").mkdir()
    (base / "app" / "tests" / "test_fixture.py").write_text("never program\n")
    (base / "app" / "ts").mkdir()
    (base / "app" / "ts" / "fixture.ts").write_text("never program\n")
    (base / "app" / "uno_fixture_extra.py").write_text("# a program file a later commit removes\n")
    env = git_env(home)
    subprocess.run(["git", "-c", "init.defaultBranch=premain", "init", "-q", str(base)], env=env, check=True)
    git(base, "add", "-A", env=env)
    git(base, "commit", "-q", "-m", "fixture", env=env)


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def tree(root, skip=()):
    """{relative path: (kind, sha256 or link text, mode)} of everything under
    root, but the folders in skip (absolute paths) and what they hold."""
    skip = {str(folder) for folder in skip}
    found = {}
    for here, folders, files in os.walk(root):
        folders[:] = [name for name in folders if str(Path(here) / name) not in skip]
        for name in folders + files:
            path = Path(here) / name
            rel = str(path.relative_to(root))
            if path.is_symlink():
                found[rel] = ("link", os.readlink(path), None)
            elif path.is_dir():
                found[rel] = ("dir", None, stat.S_IMODE(path.lstat().st_mode))
            else:
                found[rel] = ("file", sha256(path), stat.S_IMODE(path.lstat().st_mode))
    return found


def stamps(root):
    """{relative path: (inode, mtime)} of everything under root: a file
    written again or put in place by a rename shows here."""
    found = {".": (Path(root).lstat().st_ino, Path(root).lstat().st_mtime_ns)}
    for here, folders, files in os.walk(root):
        for name in folders + files:
            path = Path(here) / name
            info = path.lstat()
            found[str(path.relative_to(root))] = (info.st_ino, info.st_mtime_ns)
    return found


def program_files(clone, env):
    """The tracked files that are the program, worked out here on their own:
    the launchers at the top, app/ but its tests and TypeScript, .agents/, and
    the help pages in docs/ but not its images."""
    listed = git(clone, "ls-files", "-z", env=env).split("\0")
    return sorted(rel for rel in listed if rel and (rel in TOP_FILES or (
        rel.startswith(("app/", ".agents/", "docs/"))
        and not rel.startswith(("app/tests/", "app/ts/", "docs/images/")))))


class BoardInUno(scratch_board.ScratchBoard):
    """The scratch board's server run from the Uno board's own program copy,
    with data/ in the board as the move leaves it, on a free pair of ports and
    a home of its own."""

    def __init__(self, outer, root):
        self.root = Path(root)
        self.port = scratch_board.free_pair()
        self.base = "http://127.0.0.1:%d" % self.port
        self.outer = Path(outer)
        self.data = self.outer / "data"
        self.data.mkdir(mode=0o700)
        (self.data / "run.config.json").write_text(json.dumps({"port": self.port, "lanes": []}))
        (self.data / "seed.json").write_text(json.dumps({"title": "uno fixture", "items": []}))
        self.home = self.root / "Board Home"
        self.home.mkdir()
        self.logs = self.root / "board logs"
        self.key_file = self.data / "agent.key"
        self.proc = None
        self.extra_env = {}   # as ScratchBoard keeps it; start() reads it


@unittest.skipUnless(NODE, NO_NODE)
class UnoProgram(unittest.TestCase):
    def setUp(self):
        self.root = Path(os.path.realpath(tempfile.mkdtemp(prefix="facilitator uno ")))
        self.addCleanup(shutil.rmtree, self.root, True)
        self.home = self.root / "Home"
        (self.home / "Library" / "Application Support").mkdir(parents=True)
        self.git = git_env(self.home)
        self.clone = self.root / "Projects" / "facilitator clone"
        shutil.copytree(BASE, self.clone, symlinks=True)
        self.data = self.clone / "data"
        self.data.mkdir(mode=0o700)
        self.record_node(NODE)
        pin_node(self.clone)
        (self.data / "state.json").write_text('{"boxes": [{"id": "m1", "title": "the clone\'s own card"}]}')
        (self.clone / "app" / "untracked.py").write_text("never program\n")
        self.tmp = self.root / "tmp"
        self.tmp.mkdir()
        self.calls = self.root / "stand-in calls.log"
        self.stand_ins = self.make_stand_ins(self.root / "stand-ins", STAND_INS)
        self.env = {"PATH": "%s:/usr/bin:/bin" % self.stand_ins, "HOME": str(self.home), "TMPDIR": str(self.tmp),
                    "LANG": "en_US.UTF-8", "PYTHONPYCACHEPREFIX": str(PYCACHE)}
        # the stand-ins catch a call
        caught = subprocess.run(["node", "--version"], env=self.env, capture_output=True, text=True)
        self.assertEqual(caught.returncode, 97)
        self.assertTrue(self.calls.read_text().startswith(str(self.stand_ins / "node") + " "), self.calls.read_text())
        self.calls.unlink()
        self.board = uno.board(self.home)
        self.library = uno.library(self.home)
        self.addCleanup(self.no_stand_in_ran)

    def no_stand_in_ran(self):
        self.assertFalse(self.calls.exists(), self.calls.read_text() if self.calls.exists() else "")

    def make_stand_ins(self, folder, names):
        folder.mkdir()
        for name in names:
            (folder / name).write_text('#!/bin/sh\necho "$0 $*" >> "%s"\nexit 97\n' % self.calls)
            (folder / name).chmod(0o755)
        return folder

    def record_node(self, node):
        (self.data / "desktop-app.json").write_text(json.dumps({"node": node}))

    def uno(self, *words, folder=None, env=None):
        folder = folder or self.clone
        return subprocess.run([sys.executable, str(folder / "facilitator"), "_uno-program", *words], cwd=str(folder),
                              env=env or self.env, capture_output=True, text=True, timeout=120)

    def said(self, done):
        return (done.returncode, done.stdout, done.stderr)

    def outside(self):
        """Everything in the temporary folder but Uno's own folder."""
        return tree(self.root, skip=[self.library])

    def everything(self):
        return tree(self.root)

    def first(self):
        self.assertEqual(self.said(self.uno("--first")), (0, "", ""))

    def manifest(self):
        return json.loads((self.board / "program.json").read_text())

    def commit(self, folder=None, message="change"):
        git(folder or self.clone, "commit", "-q", "-am", message, env=self.git)

    def no_bytecode_from(self, folder):
        written = [str(path) for path in PYCACHE.rglob("*") if str(folder) in str(path)]
        self.assertEqual(written, [])

    # ---- nothing ----------------------------------------------------------

    def test_no_board_does_nothing(self):
        before = self.everything()
        self.assertEqual(self.said(self.uno()), (0, "", ""))
        self.assertEqual(self.everything(), before)
        self.assertFalse(self.library.exists())
        self.no_bytecode_from(self.clone)

    def test_a_board_set_up_for_another_folder_is_left_alone(self):
        self.board.mkdir(parents=True)
        other = self.root / "Projects" / "another clone"
        uno.write_record(self.board, other)
        before = self.everything()
        self.assertEqual(self.said(self.uno()), (0, "", ""))
        self.assertEqual(self.said(self.uno("--first")), (1, "", W4_FOLDER.format(other) + "\n"))
        self.assertEqual(self.everything(), before)

    def test_a_worktree_and_a_second_clone_change_nothing(self):
        self.first()
        worktree = self.root / "Projects" / "facilitator worktree"
        git(self.clone, "worktree", "add", "-q", "-b", "other", str(worktree), env=self.git)
        second = self.root / "Projects" / "facilitator second clone"
        subprocess.run(["git", "clone", "-q", str(self.clone), str(second)], env=self.git, check=True)
        for folder in (worktree, second):
            (folder / "data").mkdir(mode=0o700)
            (folder / "data" / "desktop-app.json").write_text(json.dumps({"node": NODE}))
            pin_node(folder)
            with open(folder / "app" / "server.py", "a") as out:
                out.write("\n# changed in %s\n" % folder.name)
            self.commit(folder)
        board, marks, outside = tree(self.board), stamps(self.board), self.outside()
        for folder in (worktree, second):
            self.assertEqual(self.said(self.uno(folder=folder)), (0, "", ""), folder)
            self.assertEqual(self.said(self.uno("--first", folder=folder)), (1, "", W4_FOLDER.format(self.clone) + "\n"))
        self.assertEqual(tree(self.board), board)
        self.assertEqual(stamps(self.board), marks)
        self.assertEqual(self.outside(), outside)

    # ---- first ------------------------------------------------------------

    def test_first_lays_the_board_out(self):
        outside, clone = self.outside(), tree(self.clone)
        self.assertEqual(self.said(self.uno("--first")), (0, "", ""))
        for folder in (self.library, self.board):
            self.assertEqual(stat.S_IMODE(folder.stat().st_mode), 0o700, folder)
        self.assertEqual(sorted(os.listdir(self.library)), ["board"])
        self.assertEqual(json.loads((self.board / "uno.json").read_text()), {"version": 1, "checkout": str(self.clone)})
        self.assertEqual(stat.S_IMODE((self.board / "uno.json").stat().st_mode), 0o600)
        manifest = self.manifest()
        self.assertEqual((manifest["layout"], manifest["version"]), ("app", LABEL))
        files = program_files(self.clone, self.git)
        self.assertEqual(sorted(manifest["files"]), files)
        self.assertIn("app/uno.py", files)
        for rel in files:
            copy, source = self.board / rel, self.clone / rel
            self.assertEqual(sha256(copy), sha256(source), rel)
            self.assertEqual(manifest["files"][rel], sha256(source), rel)
            self.assertEqual(stat.S_IMODE(copy.stat().st_mode), stat.S_IMODE(source.stat().st_mode) | 0o200, rel)
        self.assertEqual(stat.S_IMODE((self.board / "facilitator-command").stat().st_mode) & 0o111, 0o111)
        tops = {rel.split("/")[0] for rel in files}
        self.assertEqual(set(os.listdir(self.board)), tops | {"program.json", "uno.json", uno.LOCK})
        self.assertFalse((self.board / "data").exists())
        self.assertEqual(self.outside(), outside)
        self.assertEqual(tree(self.clone), clone)
        self.no_bytecode_from(self.clone)

    def test_first_changes_nothing_on_a_board_that_holds_cards(self):
        (self.board / "data").mkdir(parents=True)
        (self.board / "data" / "state.json").write_text('{"boxes": [{"id": "m9", "title": "a card"}]}')
        before = self.everything()
        self.assertEqual(self.said(self.uno("--first")), (1, "", W4_BOARD + "\n"))
        self.assertEqual(self.everything(), before)
        # a board laid out for this folder that has since taken cards in
        shutil.rmtree(self.library)
        self.first()
        (self.board / "data").mkdir()
        (self.board / "data" / "state.json").write_text('{"boxes": []}')
        before = self.everything()
        self.assertEqual(self.said(self.uno("--first")), (1, "", W4_BOARD + "\n"))
        self.assertEqual(self.everything(), before)

    def test_first_without_application_support_makes_nothing(self):
        shutil.rmtree(self.home / "Library")
        before = self.everything()
        done = self.uno("--first")
        self.assertEqual((done.returncode, done.stdout), (1, ""))
        self.assertTrue(done.stderr.startswith("Facilitator Uno: the program was not copied (No such file or directory: "),
                        done.stderr)
        self.assertEqual(self.everything(), before)

    # ---- copy -------------------------------------------------------------

    def test_a_second_run_copies_nothing(self):
        self.first()
        board, marks = tree(self.board), stamps(self.board)
        self.assertEqual(self.said(self.uno()), (0, "", ""))
        self.assertEqual(tree(self.board), board)
        self.assertEqual(stamps(self.board), marks)

    def test_a_change_is_copied_with_program_json_last(self):
        self.first()
        data = self.board / "data"
        (data / "uploads" / "m1").mkdir(parents=True)
        (data / "uploads" / "m1" / "photo one.png").write_bytes(bytes(range(256)) * 40)
        (data / "state.json").write_text('{"boxes": [{"id": "m1", "title": "on Uno"}]}')
        (data / ".venv" / "bin").mkdir(parents=True)
        (data / ".venv" / "bin" / "python3").symlink_to(sys.executable)
        (data / "logs").mkdir()
        (data / "logs" / "board.log").write_text("line\n")
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed\n")
        git(self.clone, "rm", "-q", "uninstall.sh", "app/uno_fixture_extra.py", env=self.git)
        self.commit()
        data_tree, data_marks = tree(data), stamps(data)
        outside, clone = self.outside(), tree(self.clone)
        started = time.time_ns()
        self.assertEqual(self.said(self.uno()), (0, "", ""))
        manifest = self.manifest()
        files = program_files(self.clone, self.git)
        self.assertEqual(sorted(manifest["files"]), files)
        self.assertEqual(sha256(self.board / "app" / "server.py"), sha256(self.clone / "app" / "server.py"))
        self.assertEqual(manifest["files"]["app/server.py"], sha256(self.clone / "app" / "server.py"))
        for gone in ("uninstall.sh", "app/uno_fixture_extra.py"):
            self.assertNotIn(gone, manifest["files"])
            self.assertFalse((self.board / gone).exists(), gone)
        # program.json last: written after every file of the new program
        written = (self.board / "program.json").stat().st_mtime_ns
        self.assertGreaterEqual(written, started)
        for rel in files:
            self.assertLessEqual((self.board / rel).stat().st_mtime_ns, written, rel)
        for leftover in (".program-new", ".program-old", "program.json.tmp", "uno.json.tmp"):
            self.assertFalse((self.board / leftover).exists(), leftover)
        self.assertEqual(tree(data), data_tree)
        self.assertEqual(stamps(data), data_marks)
        self.assertEqual(self.outside(), outside)
        self.assertEqual(tree(self.clone), clone)
        self.no_bytecode_from(self.clone)

    def test_untracked_files_tests_and_sources_never_go(self):
        (self.clone / "app" / "tests" / "untracked_test.py").write_text("never\n")
        (self.clone / "desktop" / "electron" / "scripts" / "untracked.mjs").write_text("never\n")
        self.first()
        manifest = self.manifest()
        for never in ("app/untracked.py", "app/tests/test_fixture.py", "app/tests/untracked_test.py", "app/ts/fixture.ts",
                      "docs/images/fixture.svg", "README.md", ".gitignore", "data/state.json", "data/desktop-app.json"):
            self.assertNotIn(never, manifest["files"])
            self.assertFalse((self.board / never).exists(), never)
        for never in ("desktop", "data", "README.md", ".git", ".gitignore"):
            self.assertFalse((self.board / never).exists(), never)
        self.assertTrue((self.board / "docs" / "README.md").is_file())
        self.assertFalse((self.board / "docs" / "images").exists())
        self.assertFalse((self.board / "app" / "tests").exists())
        self.assertFalse((self.board / "app" / "ts").exists())

    # ---- lock -------------------------------------------------------------

    def test_a_run_waits_for_the_lock_another_holds(self):
        self.first()
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed while locked\n")
        self.commit()
        old = self.manifest()
        with open(self.board / uno.LOCK, "a") as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            run = subprocess.Popen([sys.executable, str(self.clone / "facilitator"), "_uno-program"], cwd=str(self.clone),
                                   env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            time.sleep(1.5)
            self.assertIsNone(run.poll())
            self.assertEqual(self.manifest(), old)
            fcntl.flock(held, fcntl.LOCK_UN)
        out, err = run.communicate(timeout=60)
        self.assertEqual((run.returncode, out, err), (0, "", ""))
        self.assertEqual(self.manifest()["files"]["app/server.py"], sha256(self.clone / "app" / "server.py"))

    def test_two_runs_at_once_leave_one_whole_program(self):
        self.first()
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed for two runs\n")
        self.commit()
        runs = [subprocess.Popen([sys.executable, str(self.clone / "facilitator"), "_uno-program"], cwd=str(self.clone),
                                 env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for _ in range(2)]
        for run in runs:
            out, err = run.communicate(timeout=120)
            self.assertEqual((run.returncode, out, err), (0, "", ""))
        manifest = self.manifest()
        self.assertEqual(sorted(manifest["files"]), program_files(self.clone, self.git))
        for rel, hash_ in manifest["files"].items():
            self.assertEqual(sha256(self.board / rel), hash_, rel)
        for leftover in (".program-new", ".program-old", "program.json.tmp"):
            self.assertFalse((self.board / leftover).exists(), leftover)

    def test_a_lock_held_past_the_wait_gives_w3(self):
        self.first()
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed while locked\n")
        self.commit()
        board = tree(self.board)
        loader = importlib.machinery.SourceFileLoader("uno_program_cli", str(self.clone / "app" / "facilitator"))
        cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        path, bytecode = list(sys.path), sys.dont_write_bytecode
        self.addCleanup(setattr, sys, "dont_write_bytecode", bytecode)
        self.addCleanup(sys.path.__setitem__, slice(None), path)
        loader.exec_module(cli)
        said = io.StringIO()
        with open(self.board / uno.LOCK, "a") as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            with mock.patch.dict(os.environ, {"HOME": str(self.home)}), mock.patch.object(cli, "UNO_LOCK_WAIT", 0.5), \
                    contextlib.redirect_stderr(said), self.assertRaises(SystemExit) as stopped:
                cli.cmd_uno_program(["_uno-program"])
        self.assertEqual(stopped.exception.code, 1)
        self.assertEqual(said.getvalue(), W3.format("another copy was still running after 0.5 seconds") + "\n")
        self.assertEqual(tree(self.board), board)

    # ---- failures ---------------------------------------------------------

    def test_node_failing_or_missing_gives_w3_and_changes_nothing(self):
        self.first()
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed\n")
        self.commit()
        board = tree(self.board)
        # the pinned node fails: a node on PATH is not tried in its place
        release = next((self.data / "build-node").glob("*/node/v*")) / "bin" / "node"
        release.write_text('#!/bin/sh\nexit 97\n')
        self.assertEqual(self.said(self.uno()), (1, "", W3.format("node ended with status 97") + "\n"))
        self.assertEqual(tree(self.board), board)
        # no pinned node here and none to download: not PATH's either
        shutil.rmtree(self.data / "build-node")
        env = {**self.env, "FACILITATOR_NODE_BASE": "http://127.0.0.1:9/dist/"}
        done = self.uno(env=env)
        self.assertEqual((done.returncode, done.stdout), (1, ""))
        self.assertRegex(done.stderr, r"^Downloading Node [0-9.]+, the release this app is built on\nFacilitator Uno: the program was not copied \(the pinned Node could not be had \(.+\)\)\. facilitator restart tries again\.\n$")
        self.assertEqual(tree(self.board), board)

    def test_the_script_reports_and_refuses_overlapping_folders(self):
        self.first()
        script = self.clone / "desktop" / "electron" / "scripts" / "uno-program.mjs"
        env = {**self.env, "PATH": "/usr/bin:/bin"}

        def copy(clone, board):
            done = subprocess.run([NODE, str(script), str(clone), str(board)], env=env, capture_output=True, text=True,
                                  timeout=120)
            return done.returncode, [json.loads(line) for line in done.stdout.splitlines()], done.stderr

        self.assertEqual(copy(self.clone, self.board), (0, [{"step": "same"}], ""))
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed\n")
        files = len(program_files(self.clone, self.git))
        self.assertEqual(copy(self.clone, self.board), (0, [{"step": "copied", "version": LABEL, "files": files}], ""))
        inside = self.clone / "app" / "board inside"
        inside.mkdir()
        refused = (1, [{"step": "error", "error": "the board folder and the cloned folder overlap"}], "")
        self.assertEqual(copy(self.clone, inside), refused)
        self.assertEqual(os.listdir(inside), [])
        self.assertEqual(copy(self.clone, self.clone), refused)
        clone_in_board = self.board / "clone inside"
        shutil.copytree(self.clone, clone_in_board, symlinks=True, ignore=shutil.ignore_patterns("board inside"))
        board = tree(self.board)
        self.assertEqual(copy(clone_in_board, self.board), refused)
        self.assertEqual(tree(self.board), board)

    def test_a_hooks_git_variables_do_not_change_what_is_read(self):
        self.first()
        other = self.root / "another repository"
        other.mkdir()
        subprocess.run(["git", "init", "-q", str(other)], env=self.git, check=True)
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed under a hook\n")
        self.commit()
        env = {**self.env, "GIT_DIR": str(other / ".git"), "GIT_WORK_TREE": str(other),
               "GIT_INDEX_FILE": str(other / ".git" / "index")}
        self.assertEqual(self.said(self.uno(env=env)), (0, "", ""))
        self.assertEqual(sorted(self.manifest()["files"]), program_files(self.clone, self.git))
        self.assertEqual(self.manifest()["files"]["app/server.py"], sha256(self.clone / "app" / "server.py"))

    # ---- marker -----------------------------------------------------------

    def test_the_moved_to_app_marker_does_not_stop_it(self):
        (self.data / ".moved-to-app.json").write_text(json.dumps({"to": str(self.board)}))
        self.first()
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed after the move\n")
        self.commit()
        self.assertEqual(self.said(self.uno()), (0, "", ""))
        self.assertEqual(self.manifest()["files"]["app/server.py"], sha256(self.clone / "app" / "server.py"))

    # ---- running ----------------------------------------------------------

    def test_a_copy_under_a_running_board_leaves_it_answering(self):
        self.first()
        board = BoardInUno(self.board, self.root)
        with mock.patch.dict(os.environ, {"PATH": "%s:%s" % (self.stand_ins, os.environ.get("PATH", ""))}):
            board.start()
        self.addCleanup(board.stop)
        self.assertEqual(board.call("GET", "/state")[0], 200)
        with open(self.clone / "app" / "server.py", "a") as out:
            out.write("\n# changed while the board runs\n")
        self.commit()
        self.assertEqual(self.said(self.uno()), (0, "", ""))
        self.assertEqual(self.manifest()["files"]["app/server.py"], sha256(self.clone / "app" / "server.py"))
        self.assertIsNone(board.proc.poll())
        status, state = board.call("GET", "/state")
        self.assertEqual(status, 200)
        self.assertIn("boxes", state)
        board.stop()


class Names(unittest.TestCase):
    def setUp(self):
        self.root = Path(os.path.realpath(tempfile.mkdtemp(prefix="facilitator uno names ")))
        self.addCleanup(shutil.rmtree, self.root, True)

    def test_uno_folders_are_under_the_home_given_or_the_accounts(self):
        home = Path("/scratch home")
        self.assertEqual(uno.library(home), home / "Library" / "Application Support" / "Facilitator Uno")
        self.assertEqual(uno.board(home), home / "Library" / "Application Support" / "Facilitator Uno" / "board")
        with mock.patch.dict(os.environ, {"HOME": str(self.root)}):
            self.assertEqual(uno.board(), self.root / "Library" / "Application Support" / "Facilitator Uno" / "board")
        self.assertEqual(uno.NAME, "Facilitator Uno")
        self.assertEqual((uno.RECORD, uno.LOCK), ("uno.json", ".uno-program.lock"))

    def test_the_record_names_a_checkout_only_in_its_own_shape(self):
        board = self.root / "board"
        board.mkdir()
        clone = self.root / "clone"
        clone.mkdir()
        self.assertIsNone(uno.checkout_of(board))
        for text in ("", "not json", "[]", '{"checkout": "/a"}', '{"version": 2, "checkout": "/a"}',
                     '{"version": 1, "checkout": "relative/a"}', '{"version": 1, "checkout": 7}', '{"version": 1}'):
            (board / "uno.json").write_text(text)
            self.assertIsNone(uno.checkout_of(board), text)
            self.assertFalse(uno.names(board, clone), text)
        uno.write_record(board, clone)
        self.assertEqual(json.loads((board / "uno.json").read_text()), {"version": 1, "checkout": str(clone)})
        self.assertEqual(uno.checkout_of(board), clone)
        self.assertTrue(uno.names(board, clone))
        # real paths, both sides: through a link it is the same folder; a sibling is not
        link = self.root / "link to clone"
        link.symlink_to(clone)
        self.assertTrue(uno.names(board, link))
        uno.write_record(board, link)
        self.assertEqual(uno.checkout_of(board), clone)
        sibling = self.root / "clone worktree"
        sibling.mkdir()
        self.assertFalse(uno.names(board, sibling))
        self.assertFalse(uno.names(self.root / "no board", clone))

    def test_a_uno_board_has_an_app_program_and_a_record(self):
        board = self.root / "board"
        board.mkdir()
        self.assertFalse(uno.is_uno_board(board))
        (board / "program.json").write_text(json.dumps({"layout": "app", "version": "1.0.0", "files": {}}))
        self.assertFalse(uno.is_uno_board(board))
        uno.write_record(board, self.root)
        self.assertTrue(uno.is_uno_board(board))
        (board / "program.json").write_text(json.dumps({"layout": "checkout"}))
        self.assertFalse(uno.is_uno_board(board))
        (board / "program.json").unlink()
        self.assertFalse(uno.is_uno_board(board))

    def test_the_lock_waits_then_gives_up(self):
        with open(self.root / uno.LOCK, "a") as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            started = time.monotonic()
            with self.assertRaises(TimeoutError):
                with uno.locked(self.root, 0.3):
                    self.fail("the lock was taken while another held it")
            self.assertGreaterEqual(time.monotonic() - started, 0.3)
        with uno.locked(self.root, 0.3):
            pass

    def test_python_39_and_the_owners_words(self):
        for path in (APP / "uno.py", APP / "facilitator"):
            ast.parse(path.read_text(), filename=str(path), feature_version=(3, 9))
        loader = importlib.machinery.SourceFileLoader("uno_names_cli", str(APP / "facilitator"))
        cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        path = list(sys.path)
        self.addCleanup(sys.path.__setitem__, slice(None), path)
        loader.exec_module(cli)
        self.assertEqual(cli.UNO_NOT_COPIED.format(reason="why"), W3.format("why"))
        self.assertEqual(cli.UNO_HOLDS_BOARD, W4_BOARD)
        self.assertEqual(cli.UNO_SET_UP_FOR.format(folder="/f"), W4_FOLDER.format("/f"))
        self.assertEqual(cli.UNO_LOCK_WAIT, 60)
        # internal: in no help text, and run whatever state the folder's board is in
        self.assertNotIn("_uno-program", cli.__doc__)
        self.assertNotIn("uno-program", cli.__doc__.lower())
        self.assertNotIn("_uno-program", cli.GUARDED)
        self.assertNotIn("_uno-program", cli.STARTS)


if __name__ == "__main__":
    unittest.main()
