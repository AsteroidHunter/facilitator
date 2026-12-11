"""The field that names a card's project is `project`, where older versions
wrote `owner` (server.py, data_folder.py, app/facilitator, operator_link.py),
driven through the board's own application with its files in a temporary folder.

  move      a board whose saved cards (the Bin's too), run.config.json lanes
            and seed.json items say owner starts with project in each and none
            left, keeps a copy of state.json first, writes one line per file,
            and a second start changes nothing, keeps no second copy and
            writes no line; the keys keep their places. A start that makes
            several one-time changes keeps one copy, not one for each
  seed     a first start from a seed.json that says owner makes its cards in
            the project it names
  refused   /fresh, /create, /unread and /wait that still say owner= are
            answered 400 in words naming project=, and change nothing: no card
            is made, no claim taken, no words handed over; the same calls with
            project= work
  command   facilitator's load_config renames a lane's owner in run.config.json
            and check_lanes passes; a dry run leaves the file as it was and
            reads the lanes as they would be after the move; a lane with no
            project and a retired one are refused in words that say project
  sweep     no product file still names the field, the query, the page's
            variable or the server's list of projects by the old word, but
            the code that moves or refuses the old name

    python3 -m unittest tests/test_project_field.py
"""

import ast
import asyncio
import importlib.machinery
import importlib.util
import io
import json
import os
import re
import shutil
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import data_folder  # noqa: E402

LOGS = Path(tempfile.mkdtemp(prefix="project-field-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_project_field", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}


def scope_of(method, path, query="", headers=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None, until=None):
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        if until is not None:
            await until.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


def card(bid, project, **more):
    return {"id": bid, "bucket": "meta", "title": "Card " + bid, "owner": project, "ts": 1.0, "pending": [],
            "done": False, "docked": False, "replies": 0, **more}


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="project-field-run-")).resolve()
        self.paths = mock.patch.multiple(
            S, DATA=self.dir, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.lines = []
        self.said = mock.patch.object(S, "_info", lambda kind, box="", /, **fields: self.lines.append((kind, fields)))
        self.said.start()
        self.app = None

    def tearDown(self):
        self.said.stop()
        self.paths.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    def write(self, name, value):
        (self.dir / name).write_text(json.dumps(value, indent=1))

    def read(self, name):
        return json.loads((self.dir / name).read_text())

    def moved(self):
        return [(kind, fields) for kind, fields in self.lines if kind == "projectfield"]

    def start(self):
        self.lines.clear()
        S._load()
        S._save()
        self.app = S.build_app()

    def agent(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body, CURL))

    def wait(self, query):
        async def listen():
            done = asyncio.Event()
            task = asyncio.ensure_future(ask(self.app, "GET", "/wait", query, b"", CURL, until=done))
            try:
                return await asyncio.wait_for(asyncio.shield(task), 5)
            finally:
                done.set()
        return asyncio.run(listen())


class Move(Base):
    def old_board(self):
        self.write("state.json", {
            "title": "old", "rev": 3, "next_mid": 1, "next_bid": 5, "inbox": [],
            "boxes": [card("m1", "facilitator", flag=True), card("m2", "garden"), card("m3", "garden")],
            "bin": [{"card": card("m4", "garden"), "section": "doing", "ts": 1.0, "until": 9e9}]})
        self.write("run.config.json", {"port": 8877, "lanes": [{"owner": "garden", "dir": "~/garden", "tmux": "x"},
                                                               {"owner": "orchard", "dir": "~/orchard"}]})
        self.write("seed.json", {"title": "seed", "items": [{"id": "1", "bucket": "must", "owner": "garden",
                                                             "title": "Seeded"}]})

    def test_a_board_that_says_owner_starts_saying_project_everywhere_once(self):
        self.old_board()
        before = (self.dir / "state.json").read_text()
        self.start()
        saved = self.read("state.json")
        every = saved["boxes"] + [e["card"] for e in saved["bin"]]
        self.assertEqual(sorted(b["id"] for b in every), ["m1", "m2", "m3", "m4"])
        self.assertTrue(all("owner" not in b and "project" in b for b in every), every)
        self.assertEqual([b["project"] for b in saved["boxes"][:3]], ["facilitator", "garden", "garden"])
        self.assertEqual(S._state["bin"][0]["card"]["project"], "garden", "the Bin's card as the board holds it")
        # the key stands where owner did
        self.assertEqual(list(saved["boxes"][0])[:5], ["id", "bucket", "title", "project", "ts"])
        config = self.read("run.config.json")
        self.assertEqual(config["lanes"], [{"project": "garden", "dir": "~/garden", "tmux": "x"},
                                           {"project": "orchard", "dir": "~/orchard"}])
        self.assertEqual(list(config), ["port", "lanes"])
        self.assertEqual(self.read("seed.json")["items"], [{"id": "1", "bucket": "must", "project": "garden",
                                                            "title": "Seeded"}])
        self.assertEqual(sorted((fields["file"], fields.get("cards") or fields.get("lanes") or fields.get("items"))
                                for kind, fields in self.moved()),
                         [("run.config.json", 2), ("seed.json", 1), ("state.json", 4)])
        # the lanes it names are read as lanes
        self.assertEqual(S._LANE_DIRS, {"garden": str(Path("~/garden").expanduser()),
                                        "orchard": str(Path("~/orchard").expanduser())})
        # a copy of what it was, before the move
        copies = sorted(self.dir.glob("state.json.bak-*"))
        self.assertEqual(len(copies), 1)
        self.assertEqual(copies[0].read_text(), before)
        # the second start moves nothing, writes nothing about it and keeps no second copy
        self.start()
        self.assertEqual(self.moved(), [])
        self.assertEqual(sorted(self.dir.glob("state.json.bak-*")), copies)
        self.assertEqual(self.read("state.json")["boxes"][1]["project"], "garden")

    def test_a_start_that_makes_several_one_time_changes_keeps_one_copy(self):
        # a board from before revisions whose cards say owner, hold each reply three times and ask
        # for a finish sound: the start makes four one-time changes, each of which keeps a copy of
        # state.json, and the clock moves on between them. Nothing is saved before the start's
        # last step, so they would all copy the same file: one copy is kept, and one line says so
        three = {"reply": "Words", "reply_full": "Words", "reply_short": "Words"}
        self.write("state.json", {
            "title": "old", "next_mid": 1, "next_bid": 3, "inbox": [], "reply_variants_version": 1,
            "boxes": [card("m1", "facilitator", **three),
                      card("m2", "facilitator", **three, sound={"level": "attention", "by": "opus", "made": 5000.0})]})
        before = (self.dir / "state.json").read_text()
        real, ticks = time.strftime, iter(range(10, 60))

        def ticking(form, *moment):
            return f"20261206T1200{next(ticks):02d}" if form == "%Y%m%dT%H%M%S" and not moment else real(form, *moment)
        with mock.patch.object(S.time, "strftime", ticking):
            self.start()
        copies = sorted(self.dir.glob("state.json.bak-*"))
        self.assertEqual(len(copies), 1, [p.name for p in copies])
        self.assertEqual(copies[0].read_text(), before)
        self.assertEqual([kind for kind, fields in self.lines if kind == "backup"], ["backup"])
        saved = self.read("state.json")
        self.assertTrue(all("owner" not in b and "reply" not in b and "reply_short" not in b and "sound" not in b
                            for b in saved["boxes"]), saved["boxes"])
        self.assertEqual([b["reply_full"] for b in saved["boxes"]], ["Words", "Words"])
        # and the next start, with nothing left to change, keeps none
        with mock.patch.object(S.time, "strftime", ticking):
            self.start()
        self.assertEqual(sorted(self.dir.glob("state.json.bak-*")), copies)

    def test_the_mode_of_a_file_is_kept_and_a_file_that_is_not_json_is_left(self):
        self.write("run.config.json", {"lanes": [{"owner": "garden"}]})
        os.chmod(self.dir / "run.config.json", 0o640)
        (self.dir / "seed.json").write_text("not json {")
        self.assertEqual(data_folder.move_project_field(self.dir), (1, 0))
        self.assertEqual(os.stat(self.dir / "run.config.json").st_mode & 0o777, 0o640)
        self.assertEqual((self.dir / "seed.json").read_text(), "not json {")
        self.assertEqual(data_folder.move_project_field(self.dir), (0, 0))

    def test_an_entry_that_has_project_already_is_left_as_it_is(self):
        self.write("run.config.json", {"lanes": [{"owner": "old", "project": "new"}, {"project": "fine"}, "odd"]})
        self.assertEqual(data_folder.move_project_field(self.dir), (0, 0))
        self.assertEqual(self.read("run.config.json")["lanes"], [{"owner": "old", "project": "new"},
                                                                 {"project": "fine"}, "odd"])

    def test_a_dry_run_counts_and_writes_nothing(self):
        self.write("run.config.json", {"lanes": [{"owner": "garden"}]})
        before = (self.dir / "run.config.json").read_text()
        self.assertEqual(data_folder.move_project_field(self.dir, write=False), (1, 0))
        self.assertEqual((self.dir / "run.config.json").read_text(), before)


class Seed(Base):
    def test_a_first_start_from_a_seed_that_says_owner_makes_cards_in_the_project(self):
        self.write("seed.json", {"title": "seed", "items": [
            {"id": "1", "bucket": "must", "owner": "garden", "title": "In the garden"},
            {"id": "2", "bucket": "must", "title": "Left out"}]})
        self.start()
        self.assertEqual([(b["id"], b["project"]) for b in S._state["boxes"]],
                         [("1", "garden"), ("2", "facilitator")])
        self.assertTrue(all("owner" not in b for b in S._state["boxes"]))
        self.assertEqual(self.read("seed.json")["items"][0]["project"], "garden")
        self.assertEqual([(f["file"], f.get("items")) for _, f in self.moved()], [("seed.json", 1)])


class Refused(Base):
    def setUp(self):
        super().setUp()
        self.write("state.json", {"title": "t", "rev": 1, "next_mid": 1, "next_bid": 3, "inbox": ["m1"],
                                  "boxes": [card("m1", "garden", pending=[{"mid": 1, "text": "hello", "by": "you"}],
                                                 ball="you"),
                                            card("m2", "facilitator")]})
        self.start()

    def board(self):
        return json.dumps(S._state, sort_keys=True, default=str)

    def test_a_call_that_still_says_owner_is_refused_in_words_naming_project(self):
        before = self.board()
        for method, path, query, want in (
                ("GET", "/fresh", "owner=garden&held=1", "project=garden"),
                ("POST", "/create", "owner=garden", "project=garden"),
                ("GET", "/unread", "owner=garden", "project=garden"),
                ("GET", "/wait", "owner=garden&timeout=1", "project=garden"),
                ("GET", "/wait", "owner=nowhere&timeout=1", "project= and your project"),
                ("POST", "/ack", "owner=garden&token=x", "project=garden"),
                ("GET", "/unread", "owner=", "project= and your project")):
            with self.subTest(path=path, query=query):
                status, said = self.wait(query) if path == "/wait" else self.agent(method, path, query, b"A card")
                self.assertEqual(status, 400, said)
                self.assertEqual(said, {"error": "owner= is now project=: ask again with " + want})
        # a call that names both is refused the same way
        self.assertEqual(self.agent("GET", "/unread", "owner=garden&project=garden")[0], 400)
        self.assertEqual(self.board(), before, "an old call changed nothing")
        self.assertEqual(S._state["inbox"], ["m1"], "no claim was taken")
        self.assertEqual(len(S._state["boxes"]), 2, "no card was made")

    def test_the_same_calls_with_project_work(self):
        status, said = self.agent("GET", "/unread", "project=garden")
        self.assertEqual((status, said), (200, {"queued": 1, "claimed": 0}))
        status, got = self.wait("project=garden&timeout=2&agent=claude")
        self.assertEqual((status, got.get("box")), (200, "m1"), got)
        self.assertEqual(self.agent("POST", "/ack", "project=garden&token=" + got["ack"])[0], 200)
        self.assertEqual(self.agent("GET", "/fresh", "project=garden&held=1")[0], 200)
        status, made = self.agent("POST", "/create", "project=garden", b"A card")
        self.assertEqual(status, 200, made)
        self.assertEqual(S._box(made["id"])["project"], "garden")
        self.assertEqual(made["card"]["project"], "garden")
        # no project given still means the facilitator's
        status, made = self.agent("POST", "/create", "", b"Another card")
        self.assertEqual((status, S._box(made["id"])["project"]), (200, "facilitator"))

    def test_the_cards_answers_say_project(self):
        status, said = self.agent("GET", "/titles", "q=Card")
        self.assertEqual(status, 200, said)
        self.assertEqual({c["project"] for c in said["cards"]}, {"garden", "facilitator"})
        self.assertTrue(all("owner" not in c for c in said["cards"]))
        with S._lock:
            reading = S._ui_state()
        self.assertTrue(all(b["project"] and "owner" not in b for b in reading["boxes"]))


class Command(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="project-field-cli-")).resolve()
        loader = importlib.machinery.SourceFileLoader("facilitator_cli_project_field", str(ROOT / "facilitator"))
        spec = importlib.util.spec_from_loader(loader.name, loader)
        self.cli = importlib.util.module_from_spec(spec)
        loader.exec_module(self.cli)
        self.cli.DATA = self.dir
        self.cli.CONFIG = self.dir / "run.config.json"

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def config(self, lanes):
        (self.dir / "run.config.json").write_text(json.dumps({"port": 8877, "lanes": lanes}))

    def loaded(self, dry=False):
        said = io.StringIO()
        with redirect_stdout(said):
            cfg = self.cli.load_config(dry)
        return cfg, said.getvalue()

    def test_a_lane_that_says_owner_is_renamed_in_the_file_and_passes_the_check(self):
        self.config([{"owner": "garden", "dir": "~/garden"}, {"owner": "orchard"}])
        cfg, said = self.loaded()
        self.cli.check_lanes(cfg)
        self.assertEqual([lane["project"] for lane in cfg["lanes"]], ["garden", "orchard"])
        self.assertEqual(json.loads((self.dir / "run.config.json").read_text())["lanes"],
                         [{"project": "garden", "dir": "~/garden"}, {"project": "orchard"}])
        self.assertEqual(said, 'run.config.json: 2 lanes now name their project "project" (was "owner").\n')
        # once moved it says nothing and writes nothing
        cfg, said = self.loaded()
        self.assertEqual(said, "")

    def test_a_dry_run_leaves_the_file_and_reads_the_lanes_as_they_would_be_after_the_move(self):
        self.config([{"owner": "garden"}])
        before = (self.dir / "run.config.json").read_text()
        cfg, said = self.loaded(dry=True)
        self.cli.check_lanes(cfg)
        self.assertEqual(cfg["lanes"], [{"project": "garden"}])
        self.assertEqual((self.dir / "run.config.json").read_text(), before)
        self.assertEqual(said, 'run.config.json: 1 lane would now name their project "project" (was "owner").\n')

    def test_a_lane_with_no_project_and_a_retired_one_are_refused_in_words_that_say_project(self):
        self.config([{"tmux": "x"}])
        cfg, _ = self.loaded()
        with self.assertRaises(SystemExit) as stopped:
            self.cli.check_lanes(cfg)
        self.assertEqual(stopped.exception.code, 'run.config.json: lane 1 has no "project"')
        self.config([{"owner": "triage"}])
        with self.assertRaises(SystemExit) as stopped, redirect_stdout(io.StringIO()):
            self.cli.load_config()
        self.assertEqual(stopped.exception.code,
                         "run.config.json requires project migration: retired project 'triage' is not allowed")


def _functions(path, text):
    """(first line, last line, name) of each function in a python file, a method
    named with its class (Transport.__call__), so the methods of one name that
    many classes have are never all let through for the one that moves the name."""
    found = []

    def visit(node, prefix):
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
                found.append((child.lineno, child.end_lineno, prefix + child.name))
                visit(child, prefix + child.name + ".")
            elif isinstance(child, ast.ClassDef):
                visit(child, prefix + child.name + ".")
            else:
                visit(child, prefix)
    visit(ast.parse(text), "")
    return found


def _enclosing(path, text, line):
    """The function a line stands in: python by its tree, a page's script by the
    last function written at the left edge above it."""
    if path.suffix == ".ts":
        for number in range(line - 1, -1, -1):
            found = re.match(r"(?:async )?function (\w+)", text.splitlines()[number])
            if found:
                return found.group(1)
        return ""
    if path.suffix in (".py", "") and path.name != "RUNBOOK.md":
        inside = [(last - first, name) for first, last, name in _functions(path, text) if first <= line <= last]
        return min(inside)[1] if inside else ""
    return ""


# the code that moves the old name or refuses it, which names it on purpose
MOVES = {("app/data_folder.py", "project_named"), ("app/data_folder.py", "move_project_field"),
         ("app/server.py", "_move_card_project_field"), ("app/server.py", "Transport.__call__"),
         ("app/server.py", "_renamed_field_words"), ("app/operator_link.py", "RemoteGate.__call__"),
         ("app/facilitator", "move_project_field"), ("app/ts/pages/phone/6-phone.ts", "loadOps")}
OLD = [re.compile(p) for p in (r"""["']owner["']""", r"""[?&"'`]owner=""", r"\bdata-owner\b", r"\bowner-refused\b",
                              r"\bactiveOwner\b", r"\bOWNERS\b", r"\bow\b")]
OLD_TS = re.compile(r"\.owner\b")
# the outbox's upload pump (card-logic.ts, 59fd4840) keeps the tray or card that owns
# each upload as .owner, a word of its own and not the card's project; a file that moves
# into another row of its card (trayMoveIn, from a copy taken down or a row built again)
# is given that row's tray as its owner
PUMP_OWNER = {"trayKeep", "upAsk", "upPost", "upAnswered", "upLanded", "trayLanded", "upAgain", "upRetry",
              "trayRetry", "upWake", "outboxNew", "outboxStart", "outboxLoad", "trayMoveIn"}


def _product_files():
    repo = ROOT.parent
    names = [p for p in (ROOT).rglob("*.py") if "tests" not in p.relative_to(ROOT).parts and p.name != "tokens.py"]
    names += [ROOT / "facilitator", ROOT / "RUNBOOK.md", repo / ".agents" / "skills" / "facilitator" / "SKILL.md",
              *(repo / ".agents" / "skills" / "facilitator" / "scripts").glob("*.py"),
              *(repo / "docs").glob("*.md"), *(ROOT / "ts").rglob("*.ts")]
    return [p for p in names if p.is_file() and "node_modules" not in p.parts
            and p.name not in ("compose-format.ts", "home-widgets.ts", "folder-picker.ts")]


def _sweep(repo, paths):
    """Each line of paths that names the field by the old word, outside the code
    that moves or refuses it, as "file:line: text"."""
    found = []
    for path in paths:
        rel = str(path.relative_to(repo))
        text = path.read_text()
        patterns = OLD + ([OLD_TS] if path.suffix == ".ts" else [])
        for number, line in enumerate(text.splitlines(), 1):
            if any(p.search(line) for p in patterns):
                where = _enclosing(path, text, number)
                if (rel, where) in MOVES:
                    continue
                if (rel == "app/ts/shared/card-logic.ts" and where in PUMP_OWNER
                        and not any(p.search(line) for p in OLD)):
                    continue
                found.append(f"{rel}:{number}: {line.strip()[:100]}")
    return found


class Sweep(unittest.TestCase):
    def test_no_product_file_names_the_field_by_the_old_word_but_the_code_that_moves_it(self):
        found = _sweep(ROOT.parent, _product_files())
        self.assertEqual(found, [], "the old name stands in code that does not move or refuse it")

    def test_the_sweep_lets_through_only_the_methods_that_move_the_name_and_reads_every_doc(self):
        # another class's __call__ in the same file is not the one that refuses
        # the old name, and the install guide's example is read like any doc
        repo = Path(tempfile.mkdtemp(prefix="project-field-sweep-")).resolve()
        self.addCleanup(shutil.rmtree, repo, ignore_errors=True)
        (repo / "app").mkdir()
        (repo / "docs").mkdir()
        server = repo / "app" / "server.py"
        server.write_text("class Transport:\n"
                          "    async def __call__(self, scope, receive, send):\n"
                          "        sent = scope.get(\"owner\")\n"
                          "\n"
                          "\n"
                          "class Gate:\n"
                          "    async def __call__(self, scope, receive, send):\n"
                          "        lane = scope.get(\"owner\")\n"
                          "\n"
                          "\n"
                          "def status(st):\n"
                          "    return [ow for ow in st]\n")
        guide = repo / "docs" / "install.md"
        guide.write_text('A lane is added as `{"owner": "myproject"}`.\n')
        found = _sweep(repo, [server, guide])
        self.assertEqual([f.split(": ")[0] for f in found],
                         ["app/server.py:8", "app/server.py:12", "docs/install.md:1"], found)


if __name__ == "__main__":
    unittest.main()
