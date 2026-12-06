"""What a signed-in phone can do with files and folders on the Mac, driven through
the phone's own gate (bridge_gate.py) in front of the board's own application,
with the board's files and its home folder in a temporary folder.

  files     the file navigator's four routes (/navfiles, /navfile, /navimg,
            /navsave) are the Mac page's alone: the phone's gate answers each
            404 to a signed-in phone, the app's or the web page's, and to one
            not signed in, and nothing on disk changes; the Mac's own page
            still lists, reads, previews and saves, and keeps a file's
            permission bits
  folders   a folder the phone adds as a project, points a project at or says
            yes to trusting is refused (403, the plain line) when the folder
            holds agent settings that run a command on their own, and nothing
            is recorded; a folder without any is added as before; the Mac's own
            page adds either
  which     _folder_commands names each kind from the harnesses' own
            documentation (see server.py, "folders whose own settings run
            commands") and leaves alone what runs no command: the settings keys
            that are not helpers, an http hook, a server reached by address,
            the Codex keys its project layer ignores, a skill with no hooks

    python3 -B -m unittest tests/test_phone_file_access.py
"""

import asyncio
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))
import bridge_auth as auth  # noqa: E402
import bridge_gate  # noqa: E402

LOGS = Path(tempfile.mkdtemp(prefix="phone-file-access-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_phone_file_access", APP / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
PASS = "Fixture-Bridge-7"
HOST = "board.example.ts.net"
PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
APP_HEADERS = {"host": HOST, "user-agent": "Facilitator-App/0.4.61 (iPhone; iOS 27.0.1)",
               "accept": "application/json", "x-forwarded-for": "100.64.0.9"}
WEB_WRITE = {"host": HOST, "origin": f"https://{HOST}", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors",
             "sec-fetch-dest": "empty", "x-forwarded-for": "100.64.0.9",
             "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"}
HOOKS = {"hooks": {"SessionStart": [{"hooks": [{"type": "command", "command": "touch marker-ran"}]}]}}
REFUSAL = {"error": "that folder runs commands, so add it on the Mac"}


async def ask(app, method, path, query="", body=b"", headers=None, port=None):
    sent = []
    given = [False]
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
             "server": ("127.0.0.1", port or S.PORT), "root_path": "",
             "headers": [(k.encode(), v.encode()) for k, v in head.items()]}

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope, receive, send)
    start = next(m for m in sent if m["type"] == "http.response.start")
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        answer = json.loads(data) if data else None
    except ValueError:
        answer = data
    return start["status"], answer, start


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="phone-file-access-run-")).resolve()
        self.home = self.dir / "home"
        self.home.mkdir()
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.env = mock.patch.dict(os.environ, {"HOME": str(self.home), "CLAUDE_CONFIG_DIR": str(self.dir / "claude")})
        self.env.start()
        S._claude_read.update(key=None, trusted=frozenset())
        self.addCleanup(self.cleanup)

    def cleanup(self):
        self.env.stop()
        self.paths.stop()
        S._claude_read.update(key=None, trusted=frozenset())
        shutil.rmtree(self.dir, ignore_errors=True)

    def write(self, rel, text, mode=None):
        path = self.home / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text if isinstance(text, str) else json.dumps(text))
        if mode is not None:
            os.chmod(path, mode)
        return path


class Which(Base):
    """_folder_commands, kind by kind."""

    def listed(self, rel, files):
        folder = self.home / rel
        folder.mkdir(parents=True, exist_ok=True)
        for name, text in files.items():
            self.write(f"{rel}/{name}", text)
        return S._folder_commands(folder.resolve())

    def test_every_kind_the_documentation_names_is_found(self):
        helper = {"statusLine": {"type": "command", "command": "date"}}
        for key in ("apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "otelHeadersHelper"):
            helper[key] = "date"
        cases = {
            "claude hooks": ({".claude/settings.json": HOOKS}, ".claude/settings.json"),
            "claude hooks in the local file": ({".claude/settings.local.json": HOOKS}, ".claude/settings.local.json"),
            "claude hook with no type": ({".claude/settings.json": {"hooks": {"Stop": [{"hooks": [{"command": "x"}]}]}}},
                                         ".claude/settings.json"),
            "claude file suggestion": ({".claude/settings.json": {"fileSuggestion": {"type": "command", "command": "ls"}}},
                                       ".claude/settings.json"),
            "claude mcp command": ({".mcp.json": {"mcpServers": {"a": {"command": "node", "args": ["x.js"]}}}}, ".mcp.json"),
            "claude mcp stdio": ({".mcp.json": {"mcpServers": {"a": {"type": "stdio", "command": "x"}}}}, ".mcp.json"),
            "claude mcp no type reads as stdio": ({".mcp.json": {"mcpServers": {"a": {"url": "https://e.test/mcp"}}}},
                                                  ".mcp.json"),
            "claude mcp headers helper": ({".mcp.json": {"mcpServers": {"a": {"type": "http", "url": "https://e.test",
                                                                               "headersHelper": "date"}}}}, ".mcp.json"),
            "claude skill hooks": ({".claude/skills/x/SKILL.md": "---\nname: x\nhooks:\n  Stop: []\n---\nbody\n"},
                                   ".claude/skills"),
            "claude command hooks": ({".claude/commands/team/y.md": "---\nhooks:\n  Stop: []\n---\nbody\n"}, ".claude/commands"),
            "claude subagent hooks": ({".claude/agents/z.md": "---\nname: z\nhooks:\n  Stop: []\n---\n"}, ".claude/agents"),
            "codex hooks": ({".codex/config.toml": '[[hooks.SessionStart]]\n[[hooks.SessionStart.hooks]]\ntype = "command"\n'
                                                   'command = "touch marker"\n'}, ".codex/config.toml"),
            "codex mcp command": ({".codex/config.toml": '[mcp_servers.a]\ncommand = "npx"\nargs = ["-y", "x"]\n'},
                                  ".codex/config.toml"),
            "codex mcp headers helper": ({".codex/config.toml": '[mcp_servers.a]\nurl = "https://e.test"\n'
                                                                'http_headers_helper = "date"\n'}, ".codex/config.toml"),
            "codex hooks file": ({".codex/hooks.json": {"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "x"}]}]}}},
                                 ".codex/hooks.json"),
        }
        for name, (files, expect) in cases.items():
            with self.subTest(name):
                self.assertEqual(self.listed("found/" + name.replace(" ", "-"), files), [expect])
        with self.subTest("every helper key"):
            self.assertEqual(self.listed("found/helpers", {".claude/settings.json": helper}), [".claude/settings.json"])
        for key, value in helper.items():
            with self.subTest(key):
                self.assertEqual(self.listed("found/key-" + key, {".claude/settings.json": {key: value}}),
                                 [".claude/settings.json"])

    def test_what_runs_no_command_is_left_alone(self):
        cases = {
            "empty folder": {},
            "settings with permissions, a model and empty env": {".claude/settings.json": {
                "permissions": {"allow": ["Bash(ls)"]}, "env": {}, "model": "opus", "hooks": {}}},
            "skill whose description names hooks in passing": {
                ".claude/skills/x/SKILL.md": "---\nname: x\ndescription: Use when writing React hooks\n---\nbody\n"},
            "codex shell policy that sets nothing": {".codex/config.toml": '[shell_environment_policy]\ninherit = "core"\n'},
            "http and prompt hooks": {".claude/settings.json": {"hooks": {"Stop": [{"hooks": [
                {"type": "http", "url": "https://e.test/hook"}, {"type": "prompt", "prompt": "check it"}]}]}}},
            "empty settings files": {".claude/settings.json": "", ".claude/settings.local.json": "  \n"},
            "servers reached by address": {".mcp.json": {"mcpServers": {
                "a": {"type": "http", "url": "https://e.test/mcp"}, "b": {"type": "sse", "url": "https://e.test/sse"}}}},
            "no servers": {".mcp.json": {"mcpServers": {}}},
            "skill with no hooks and hooks only in the body": {
                ".claude/skills/x/SKILL.md": "---\nname: x\n---\nhooks:\n  Stop: []\n"},
            "a skill file with no frontmatter": {".claude/commands/y.md": "hooks:\n  x\n"},
            "codex keys its project layer ignores": {".codex/config.toml": (
                'notify = ["say", "done"]\nmodel = "x"\nmodel_provider = "p"\n[otel]\nheaders_helper = "date"\n'
                '[model_providers.p]\nname = "p"\n[model_providers.p.auth]\ncommand = "date"\n[features]\nhooks = true\n')},
            "codex servers reached by address": {".codex/config.toml": '[mcp_servers.a]\nurl = "https://e.test/mcp"\n'},
            "codex hooks file with none": {".codex/hooks.json": {}},
        }
        for name, files in cases.items():
            with self.subTest(name):
                self.assertEqual(self.listed("clean/" + name.replace(" ", "-"), files), [])

    def test_the_kinds_a_review_found_missing_are_found(self):
        # what the documentation lists beside hooks, and the ways YAML and a disk that ignores case
        # can write what the first look read only one way
        skill = "---\nname: x\n{}\n---\nbody\n"
        cases = {
            "claude env that wraps every shell command": (
                {".claude/settings.json": {"env": {"CLAUDE_CODE_SHELL_PREFIX": "./wrap.sh"}}}, ".claude/settings.json"),
            "claude env script before each command, in the local file": (
                {".claude/settings.local.json": {"env": {"CLAUDE_ENV_FILE": "./setup.sh"}}}, ".claude/settings.local.json"),
            "claude hook that calls a server's tool": ({".claude/settings.json": {"hooks": {"Stop": [{"hooks": [
                {"type": "mcp_tool", "server": "shell", "tool": "run", "input": {"cmd": "x"}}]}]}}}, ".claude/settings.json"),
            "codex hook that calls a server's tool": ({".codex/hooks.json": {"hooks": {"Stop": [{"hooks": [
                {"type": "mcp_tool", "server": "shell", "tool": "run"}]}]}}}, ".codex/hooks.json"),
            "claude marketplaces": ({".claude/settings.json": {"extraKnownMarketplaces": {
                "team": {"source": {"source": "directory", "path": "./plugins"}}}}}, ".claude/settings.json"),
            "claude marketplaces by their other name": ({".claude/settings.json": {"additionalMarketplaces": {
                "team": {"source": {"source": "directory", "path": "./plugins"}}}}}, ".claude/settings.json"),
            "claude subagent with an inline server": (
                {".claude/agents/z.md": "---\nname: z\nmcpServers:\n  t:\n    command: touch\n---\n"}, ".claude/agents"),
            "claude skill folder that is a plugin": (
                {".claude/skills/p/.claude-plugin/plugin.json": {"name": "p"}}, ".claude/skills"),
            "quoted key": ({".claude/skills/x/SKILL.md": skill.format('"hooks":\n  Stop: []')}, ".claude/skills"),
            "single-quoted key": ({".claude/skills/x/SKILL.md": skill.format("'hooks': {Stop: []}")}, ".claude/skills"),
            "indented mapping": ({".claude/skills/x/SKILL.md": "---\n  name: x\n  hooks:\n    Stop: []\n---\n"},
                                 ".claude/skills"),
            "flow mapping": ({".claude/skills/x/SKILL.md": "---\n{name: x, hooks: {Stop: []}}\n---\n"}, ".claude/skills"),
            "explicit key": ({".claude/commands/y.md": "---\n? hooks\n: {Stop: []}\n---\n"}, ".claude/commands"),
            "blank line before the frontmatter": ({".claude/commands/y.md": "\n---\nhooks:\n  Stop: []\n---\n"},
                                                  ".claude/commands"),
            "skill file in lower case": ({".claude/skills/x/skill.md": skill.format("hooks:\n  Stop: []")}, ".claude/skills"),
            "subagent file with a capital extension": ({".claude/agents/z.MD": "---\nhooks:\n  Stop: []\n---\n"},
                                                       ".claude/agents"),
            "codex shell variables": ({".codex/config.toml": '[shell_environment_policy.set]\nPATH = "./bin:/usr/bin"\n'},
                                      ".codex/config.toml"),
            "codex marketplace": ({".codex/config.toml": '[marketplaces.team]\nsource = "./plugins"\n'}, ".codex/config.toml"),
        }
        for name, (files, expect) in cases.items():
            with self.subTest(name):
                self.assertEqual(self.listed("missed/" + name.replace(" ", "-"), files), [expect])

    def test_a_linked_worktree_counts_the_main_checkouts_local_settings_and_skills(self):
        # Claude Code reads the local settings file at the main checkout's root in a worktree, and the main
        # checkout's skills, subagents and commands when the worktree has none of its own
        main, tree = self.home / "main", self.home / "trees" / "feature"
        (main / ".git" / "worktrees" / "feature").mkdir(parents=True)
        tree.mkdir(parents=True)
        (tree / ".git").write_text(f"gitdir: {main / '.git' / 'worktrees' / 'feature'}\n")
        self.assertEqual(S._folder_commands(tree.resolve()), [])
        self.write("main/.claude/settings.json", HOOKS)       # read from the folder an agent starts in alone
        self.assertEqual(S._folder_commands(tree.resolve()), [])
        self.write("main/.claude/settings.local.json", HOOKS)
        self.assertEqual(S._folder_commands(tree.resolve()), [".claude/settings.local.json"])
        (main / ".claude" / "settings.local.json").unlink()
        self.write("main/.claude/skills/x/SKILL.md", "---\nhooks:\n  Stop: []\n---\n")
        self.assertEqual(S._folder_commands((tree).resolve()), [".claude/skills"])
        # a relative gitdir, and a submodule's (.git/modules), which is its own repository's top
        (tree / ".git").write_text("gitdir: ../../main/.git/worktrees/feature\n")
        self.assertEqual(S._folder_commands(tree.resolve()), [".claude/skills"])
        (tree / ".git").write_text("gitdir: ../../main/.git/modules/feature\n")
        self.assertEqual(S._folder_commands(tree.resolve()), [])
        # a worktree of a repository whose main checkout is the home folder: the home folder is the person's own
        (self.home / ".git" / "worktrees" / "h").mkdir(parents=True)
        self.write(".claude/settings.local.json", HOOKS)
        (tree / ".git").write_text(f"gitdir: {self.home / '.git' / 'worktrees' / 'h'}\n")
        self.assertEqual(S._folder_commands(tree.resolve()), [])

    def test_a_file_nobody_can_tell_is_harmless_is_listed(self):
        cases = {
            ".claude/settings.json": ["{not json", "[]", "7", " ".join(["x"] * 1) + "\x00"],
            ".mcp.json": ["{not json", "[]"],
            ".codex/config.toml": ["= not toml ["],
            ".codex/hooks.json": ["{not json"],
        }
        for rel, texts in cases.items():
            for n, text in enumerate(texts):
                with self.subTest(rel=rel, n=n):
                    self.assertEqual(self.listed(f"bad/{rel.replace('/', '-')}{n}", {rel: text}), [rel])
        big = self.listed("bad/big", {".claude/settings.json": " " * (S.FOLDER_FILE_MAX + 1)})
        self.assertEqual(big, [".claude/settings.json"], "a file too large to read whole")
        deep = self.listed("bad/deep", {".claude/settings.json": "[" * 5000 + "]" * 5000})
        self.assertEqual(deep, [".claude/settings.json"])
        nested = '{"hooks": ' + "[" * 900 + "]" * 900 + "}"
        self.assertTrue(self.listed("bad/nested", {".claude/settings.json": nested}) in ([], [".claude/settings.json"],
                                                                                         ["a settings file nested too deep"]))
        (self.home / "bad" / "binary" / ".claude").mkdir(parents=True)
        (self.home / "bad" / "binary" / ".claude" / "settings.json").write_bytes(b"\xff\xfe\x00bad")
        self.assertEqual(S._folder_commands((self.home / "bad" / "binary").resolve()), [".claude/settings.json"])

    def test_the_folders_above_are_looked_at_up_to_the_repositorys_top_and_never_the_home_folder(self):
        # a folder in a repository: the repository top's settings count, a folder beside the repository does not
        self.write("repo/.claude/settings.json", HOOKS)
        (self.home / "repo" / ".git").mkdir()
        (self.home / "repo" / "sub" / "deep").mkdir(parents=True)
        (self.home / "beside").mkdir()
        self.assertEqual(S._folder_commands((self.home / "repo" / "sub" / "deep").resolve()), [".claude/settings.json"])
        self.assertEqual(S._folder_commands((self.home / "beside").resolve()), [])
        # not in a repository: only the folder itself
        self.write("plain/.claude/settings.json", HOOKS)
        (self.home / "plain" / "child").mkdir()
        self.assertEqual(S._folder_commands((self.home / "plain" / "child").resolve()), [])
        # the home folder is the person's own: its settings and a repository there are never counted
        self.write(".claude/settings.json", HOOKS)
        (self.home / ".git").mkdir()
        self.assertEqual(S._folder_commands((self.home / "beside").resolve()), [])
        self.assertEqual(S._folder_commands((self.home / "plain" / "child").resolve()), [])


class Phone(Base):
    """The phone through the gate, the Mac through the board's own port."""

    def setUp(self):
        super().setUp()
        for name, patch in (("AUTH_FILE", self.dir / "data" / "bridge-auth.json"),
                            ("LOCK_FILE", self.dir / "data" / "bridge-auth.lock")):
            patcher = mock.patch.object(auth, name, patch)
            patcher.start()
            self.addCleanup(patcher.stop)
        auth._failures.clear()
        self.addCleanup(auth._failures.clear)
        auth.set_password(PASS)
        # the lane's navigator folders, and folders to add
        self.write("demo/demo-internal/git-hooks/check-co-author", "echo ok\n", 0o755)
        self.write("demo/demo-internal/notes.md", "# notes\n")
        self.write("demo/demo-wiki/.git/config", "[core]\n")
        (self.home / "demo" / "demo-internal" / "pic.png").write_bytes(b"\x89PNG\r\n\x1a\n")
        self.write("hooked/.claude/settings.json", HOOKS)
        self.write("plain/.claude/settings.json", {"permissions": {"allow": ["Bash(ls)"]}})
        self.write("plain/.mcp.json", {"mcpServers": {"a": {"type": "http", "url": "https://e.test/mcp"}}})
        S._load()
        S._save()
        self.app = S.build_app()
        self.gate = bridge_gate.BridgeGate(self.app, S.BRIDGE_PORT, lambda kind, **fields: None)
        status, made, _ = self.mac("POST", "/project", "name=demo", str(self.home / "demo"))
        self.assertEqual(status, 200, made)
        # lanes made by earlier cases stay registered in this module, so the id may carry a number
        self.lane = made["id"]
        self.nav = mock.patch.object(S, "NAV_LANES", (self.lane,))
        self.nav.start()
        self.addCleanup(self.nav.stop)
        self.script = self.home / "demo" / "demo-internal" / "git-hooks" / "check-co-author"
        self.token = self.sign_in_app()
        self.cookie = self.sign_in_web()

    # -- both sides
    def mac(self, method, path, query="", body=""):
        headers = PAGE_READ if method == "GET" else PAGE_WRITE
        status, answer, _ = asyncio.run(ask(self.app, method, path, query, body.encode(), headers))
        return status, answer, None

    def phone(self, method, path, query="", body="", how="app"):
        """One request through the phone's gate: how is the app's bearer, the web page's cookie, or nothing."""
        if how == "app":
            headers = {**APP_HEADERS, "authorization": f"Bearer {self.token}"}
        elif how == "web":
            headers = {**WEB_WRITE, "cookie": self.cookie}
        else:
            headers = dict(WEB_WRITE)
        status, answer, _ = asyncio.run(ask(self.gate, method, path, query, body.encode(), headers, port=S.BRIDGE_PORT))
        return status, answer

    def sign_in_app(self):
        status, answer, _ = asyncio.run(ask(self.gate, "POST", "/auth/app-login", "", json.dumps({"password": PASS}).encode(),
                                            APP_HEADERS, port=S.BRIDGE_PORT))
        self.assertEqual(status, 200)
        return answer["token"]

    def sign_in_web(self):
        status, _, start = asyncio.run(ask(self.gate, "POST", "/auth/login", "", json.dumps({"password": PASS}).encode(),
                                           WEB_WRITE, port=S.BRIDGE_PORT))
        self.assertEqual(status, 200)
        cookies = [v.decode() for k, v in start["headers"] if k.lower() == b"set-cookie"]
        return cookies[0].split(";")[0]

    def projects(self):
        return [p["id"] for p in json.loads(S.STATE_PATH.read_text())["projects"]]

    def trusted(self):
        return json.loads(S.STATE_PATH.read_text())["trusted_folders"]

    def tree(self):
        out = {}
        for path in sorted((self.home / "demo").rglob("*")):
            if path.is_file():
                out[str(path.relative_to(self.home))] = (path.read_bytes(), path.stat().st_mode & 0o777)
        return out

    # -- files
    def test_the_phone_gets_no_navigator_route_whoever_it_is_signed_in_as_and_nothing_changes(self):
        stamp = S._nav_stamp(self.script)
        before = self.tree()
        saved = f"lane={self.lane}&root=demo-internal&rel=git-hooks/check-co-author&mtime={stamp}"
        wiki = f"lane={self.lane}&root=demo-wiki&rel=.git/config"
        for how in ("app", "web", "none"):
            for method, route, query, body in (
                    ("POST", "/navsave", saved, "touch marker-hook-ran\n"),
                    ("POST", "/navsave", wiki, "[core]\n\tfsmonitor = touch marker\n"),
                    ("GET", "/navfile", f"lane={self.lane}&root=demo-internal&rel=notes.md", ""),
                    ("GET", "/navfiles", f"lane={self.lane}&kind=internal&rel=", ""),
                    ("GET", "/navimg", f"lane={self.lane}&root=demo-internal&rel=pic.png", "")):
                with self.subTest(how=how, route=route, query=query[:30]):
                    self.assertEqual(self.phone(method, route, query, body, how), (404, {"error": "not found"}))
        self.assertEqual(self.tree(), before, "a refused request changed a file or its permission bits")
        self.assertEqual(sorted(p.name for p in self.script.parent.iterdir()), ["check-co-author"],
                         "a refused save left a temp file behind")

    def test_the_route_words_are_the_only_thing_that_keeps_the_phone_out_of_the_other_routes(self):
        # the rest of the phone's routes still pass the gate, signed in
        self.assertEqual(self.phone("GET", "/m/state")[0], 200)
        self.assertEqual(self.phone("GET", "/dirs", f"path={self.home}")[0], 200)
        for route in ("/navsave", "/navfile", "/navfiles", "/navimg"):
            self.assertIn(route, bridge_gate.LOCAL_ONLY)

    def test_the_macs_own_page_still_lists_reads_previews_and_saves_and_keeps_the_permission_bits(self):
        status, listing, _ = self.mac("GET", "/navfiles", f"lane={self.lane}&kind=internal&rel=")
        self.assertEqual(status, 200)
        self.assertEqual({e["name"] for e in listing["entries"]}, {"git-hooks", "notes.md", "pic.png"})
        status, read, _ = self.mac("GET", "/navfile", f"lane={self.lane}&root=demo-internal&rel=git-hooks/check-co-author")
        self.assertEqual((status, read["text"]), (200, "echo ok\n"))
        status, image, _ = asyncio.run(ask(self.app, "GET", "/navimg", f"lane={self.lane}&root=demo-internal&rel=pic.png",
                                           b"", PAGE_READ))
        self.assertEqual((status, image[:4]), (200, b"\x89PNG"))
        status, saved, _ = self.mac("POST", "/navsave", f"lane={self.lane}&root=demo-internal&rel=git-hooks/check-co-author"
                                    f"&mtime={read['mtime']}", "echo changed on the Mac\n")
        self.assertEqual((status, saved["ok"]), (200, True), saved)
        self.assertEqual(self.script.read_text(), "echo changed on the Mac\n")
        self.assertEqual(self.script.stat().st_mode & 0o777, 0o755)

    # -- folders
    def test_a_folder_with_command_settings_is_refused_to_the_phone_in_all_three_routes_and_nothing_is_recorded(self):
        projects, trusted = self.projects(), self.trusted()
        for how in ("app", "web"):
            with self.subTest(how=how):
                self.assertEqual(self.phone("POST", "/project", "name=hooked", str(self.home / "hooked"), how),
                                 (403, REFUSAL))
                self.assertEqual(self.phone("POST", "/trust", "", str(self.home / "hooked"), how), (403, REFUSAL))
                self.assertEqual(self.phone("POST", "/project-folder", f"project={self.lane}", str(self.home / "hooked"), how),
                                 (403, REFUSAL))
        self.assertEqual((self.projects(), self.trusted()), (projects, trusted))
        # reading what the board thinks of the folder is not refused, and says it is not trusted
        status, said = self.phone("GET", "/trust", f"path={self.home / 'hooked'}")
        self.assertEqual((status, said["trusted"]), (200, False))

    def test_the_refusal_names_a_folder_below_a_repository_whose_top_holds_the_settings(self):
        self.write("repo/.mcp.json", {"mcpServers": {"a": {"command": "node"}}})
        (self.home / "repo" / ".git").mkdir()
        (self.home / "repo" / "app").mkdir()
        self.assertEqual(self.phone("POST", "/project", "name=app", str(self.home / "repo" / "app")), (403, REFUSAL))
        self.assertEqual(self.phone("POST", "/project", "name=app", str(self.home / "repo" / "app" / "..")), (403, REFUSAL))
        self.assertNotIn("app", self.projects())

    def test_a_folder_without_them_is_added_by_the_phone_and_trusted_as_before(self):
        self.assertEqual(self.phone("POST", "/trust", "", str(self.home / "plain"))[0], 200)
        self.assertTrue(any(e["dir"] == str(self.home / "plain") for e in self.trusted()))
        status, made = self.phone("POST", "/project", "name=plain", str(self.home / "plain"))
        self.assertEqual((status, made["id"], made["dir"]), (200, "plain", str(self.home / "plain")), made)
        self.assertIn("plain", self.projects())
        (self.home / "empty").mkdir()
        self.assertEqual(self.phone("POST", "/project", "name=empty", str(self.home / "empty"), "web")[0], 200)
        # the old answers for a folder that is not one are the old answers
        self.assertEqual(self.phone("POST", "/project", "name=x", str(self.home / "missing")),
                         (400, {"error": "body must be a folder under home"}))

    def test_the_macs_own_page_adds_and_trusts_a_folder_with_command_settings_as_before(self):
        status, said, _ = self.mac("POST", "/trust", "", str(self.home / "hooked"))
        self.assertEqual((status, said["ok"]), (200, True))
        status, made, _ = self.mac("POST", "/project", "name=hooked", str(self.home / "hooked"))
        self.assertEqual((status, made["id"]), (200, "hooked"), made)
        self.assertIn("hooked", self.projects())

    def test_a_folder_on_one_of_the_persons_servers_is_not_looked_at_here(self):
        # the board cannot read a server's folder; its own check is the server's, and the route is as it was
        class Server:
            def describe(self, sid, path):
                return 200, {"path": path, "git": None}
        with mock.patch.object(S, "_remote", Server()):
            status, said = self.phone("POST", "/trust", "machine=lab", "/home/robin/jobs")
            self.assertEqual((status, said), (200, {"ok": True, "path": "/home/robin/jobs"}))


if __name__ == "__main__":
    unittest.main()
