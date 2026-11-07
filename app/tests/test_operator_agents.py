"""Where an agent's program comes from (app/agent_operator/agents.py): Node, the
pinned package and the sign-in, with fake programs in a scratch tree, so no
real Node, npm, network or Claude Code is used.

  node      Node is looked for in its fixed order, before PATH; a Node too old,
            or one that does not say its version, is passed over;
            FACILITATOR_NODE wins; none found is refused in a plain sentence
            that names the command installing one
  install   the pinned package is installed with that Node's own npm, as `npm ci
            --ignore-scripts --no-audit --no-fund` in the operator folder's
            agents/<agent>/<pin>, with npm's cache and logs in the operator
            folder's agents/ and the clean environment, and stamped with the
            lockfile's SHA-256; a second start installs nothing, a new pin
            installs again into a folder of its own and leaves the first as it
            was, two starts at once install once, two agents install one after
            the other, a failed or overlong install is refused with the end of
            npm's output, and an install whose stamp cannot be written is refused
  tidy      the folders of other pins are removed when no agent uses them: kept
            while an agent of the operator runs from one, or the record says a
            running agent was started from one, or an agent is still starting,
            and removed when the operator starts again with none of those
  found     an app's copy (FACILITATOR_AGENTS_DIR), the operator's own install
            and a checkout's hand-made install are used in that order
  sign-in   Claude Code's `auth status --json`: a Claude plan's sign-in starts
            the agent; an API key, signed out, an answer that is not JSON and no
            answer are each refused; an answer is kept for a minute
  codex     Codex's `login status`, run with the Node found: only "Logged in using
            ChatGPT" with exit 0 starts the agent; an API key (which exits 0 too),
            another way of signing in, signed out, garbage and no answer are each
            refused; it runs with the clean environment, CODEX_HOME passed on only
            when set; a start installs Codex's package and reads its sign-in
  choice    with no agent named, Claude Code when it can start (alone or beside
            Codex), else Codex, else one refusal naming both reasons, one to a
            line, or one reason naming both when neither finds Node
  operator  a start the board wants and a reload both install into the
            operator's folder, and a refusal goes to the operator's log; nothing
            newer having come, the lane is not tried again

    python3 -B -m unittest tests/test_operator_agents.py -v
"""

import fcntl
import hashlib
import json
import os
import shutil
import stat
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agents  # noqa: E402
import lanes  # noqa: E402

PROGRAM = "node_modules/fake-acp/index.js"
CLAUDE = "node_modules/@anthropic-ai/claude-agent-sdk-{platform}/claude"
PLATFORM = agents.platform_names()[0]

# the fake npm: run by the fake node with this test's Python; records each call, says
# whether two ran at once, and makes the files a real install would, as control.json
# beside it says
FAKE_NPM = r'''
import json, os, sys, time
from pathlib import Path
here = Path(__file__).resolve().parent
control = json.loads((here / "control.json").read_text())
cwd = Path.cwd()
busy = here / "busy"
if busy.exists():
    (here / "overlap").write_text("yes")
busy.write_text("1")
try:
    with open(str(here / "calls.jsonl"), "a") as log:
        log.write(json.dumps({"argv": sys.argv[1:], "cwd": str(cwd), "env": sorted(os.environ),
                              "files": sorted(p.name for p in cwd.iterdir()),
                              "npmrc": (cwd / ".npmrc").read_text() if (cwd / ".npmrc").exists() else None}) + "\n")
    time.sleep(control.get("sleep", 0))
    if control.get("fail"):
        print("npm error code E404")
        print("npm error 404 Not Found - GET https://registry.npmjs.org/fake-acp - Not found")
        sys.exit(1)
    for made in control.get("makes", []):
        path = cwd / made
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text((control.get("texts") or {}).get(made)
                        or (control.get("claude", "") if made.endswith("/claude") else "// the program\n"))
        path.chmod(0o755)
finally:
    busy.unlink()
'''

# the fake Claude Code: answers auth status as its control file says
FAKE_CLAUDE = r'''#!%(python)s
import json, sys, time
control = json.loads(open(%(control)r).read())
with open(%(runs)r, "a") as log:
    log.write(" ".join(sys.argv[1:]) + "\n")
time.sleep(control.get("sleep", 0))
sys.stdout.write(control.get("out", ""))
sys.exit(control.get("code", 0))
'''

# the fake Codex command line: run by the fake node with this test's Python, it answers login
# status as its control file says, on standard error as Codex does
CODEX_CLI = "node_modules/@openai/codex/bin/codex.js"
FAKE_CODEX = r'''
import json, os, sys, time
control = json.loads(open(%(control)r).read())
with open(%(runs)r, "a") as log:
    log.write(" ".join(sys.argv[1:]) + "\n")
if control.get("env"):
    with open(control["env"], "w") as seen:
        json.dump(dict(os.environ), seen)
time.sleep(control.get("sleep", 0))
sys.stdout.write(control.get("out", ""))
sys.stderr.write(control.get("err", ""))
sys.exit(control.get("code", 0))
'''
CHATGPT = {"err": "Logged in using ChatGPT\n", "code": 0}
CODEX_API_KEY = {"err": "API key configured - Codex will use usage-based billing with your API key.\n", "code": 0}
CODEX_SIGNED_OUT = {"err": "Not logged in\n", "code": 1}

SIGNED_IN = {"out": json.dumps({"loggedIn": True, "authMethod": "claude.ai", "apiProvider": "firstParty"}),
             "code": 0}
API_KEY = {"out": json.dumps({"loggedIn": True, "authMethod": "api_key", "apiProvider": "firstParty"}), "code": 0}
SIGNED_OUT = {"out": json.dumps({"loggedIn": False, "authMethod": "none", "apiProvider": "firstParty"}), "code": 1}


def executable(path, text):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return str(path)


def fake_node(path, version, npm=True):
    """A node that says its version and runs any script it is given with this
    test's Python; with npm, the fake npm where a real node keeps its own."""
    node = executable(path, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo %s; exit 0; fi\nexec %s "$@"\n'
                      % (version, sys.executable))
    if npm:
        cli = Path(path).parent.parent / "lib" / "node_modules" / "npm" / "bin" / "npm-cli.js"
        executable(cli, FAKE_NPM)
    return node


class Scratch(unittest.TestCase):
    """A scratch tree: root stands for /, home for the home folder, an empty PATH
    folder, a checkout holding the fake agent's pinned package, and an operator
    folder."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-agents-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        self.root = self.dir / "root"
        self.home = self.dir / "home"
        self.path_dir = self.dir / "bin"
        for folder in (self.root, self.home, self.path_dir):
            folder.mkdir()
        self.env = {"HOME": str(self.home), "PATH": str(self.path_dir), "LANG": "C",
                    "ANTHROPIC_API_KEY": "sk-never-passed-on", "CLAUDE_CODE_ENTRYPOINT": "cli"}
        self.checkout = self.dir / "checkout"
        self.package = self.checkout / "agents" / "fake"
        self.package.mkdir(parents=True)
        (self.package / "package.json").write_text('{"name": "fake", "dependencies": {"fake-acp": "1.0.0"}}\n')
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 1}\n')
        (self.package / ".npmrc").write_text("ignore-scripts=true\n")
        self.operator = self.dir / "operator"
        self.operator.mkdir()
        self.table = {"fake": {"label": "The fake agent", "node": 22, "package": "agents/fake",
                               "program": PROGRAM, "claude_code": CLAUDE, "env": {"FAKE": "1"}}}
        agents._signed_in.clear()
        self.addCleanup(agents._signed_in.clear)

    # -- the fakes
    def node_at(self, place, version, npm=True):
        """A fake node at one of the fixed places (an absolute path, put under root)."""
        return fake_node(self.root / place.lstrip("/"), version, npm)

    def npm_control(self, node, **control):
        """What the fake npm beside this node does; by default it makes the program
        and a Claude Code that is signed in with a Claude plan."""
        control.setdefault("makes", [PROGRAM, CLAUDE.format(platform=PLATFORM)])
        control.setdefault("claude", self.claude_text(SIGNED_IN))
        (self.npm_dir(node) / "control.json").write_text(json.dumps(control))

    def npm_dir(self, node):
        return Path(node).parent.parent / "lib" / "node_modules" / "npm" / "bin"

    def npm_calls(self, node):
        log = self.npm_dir(node) / "calls.jsonl"
        return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []

    def claude_text(self, answer, sleep=0):
        control = self.dir / ("claude-%d.json" % len(list(self.dir.glob("claude-*.json"))))
        control.write_text(json.dumps(dict(answer, sleep=sleep)))
        return FAKE_CLAUDE % {"python": sys.executable, "control": str(control),
                              "runs": str(self.dir / "claude-runs.log")}

    def claude_runs(self):
        log = self.dir / "claude-runs.log"
        return log.read_text().splitlines() if log.exists() else []

    def codex_text(self, answer, sleep=0, env=None):
        control = self.dir / ("codex-%d.json" % len(list(self.dir.glob("codex-*.json"))))
        control.write_text(json.dumps(dict(answer, sleep=sleep, env=env)))
        return FAKE_CODEX % {"control": str(control), "runs": str(self.dir / "codex-runs.log")}

    def codex_runs(self):
        log = self.dir / "codex-runs.log"
        return log.read_text().splitlines() if log.exists() else []

    def launch(self, **given):
        args = {"table": self.table, "environ": self.env, "base": self.checkout, "folder": self.operator,
                "root": self.root}
        args.update(given)
        return agents.launch("fake", **args)


class Node(Scratch):
    def test_the_places_are_tried_in_order_before_path(self):
        self.env["FACILITATOR_NODE"] = "/somewhere/node"
        places = agents.node_places(self.env, self.root)
        self.assertEqual(places, ["/somewhere/node",
                                  str(self.root / "opt/homebrew/opt/node@22/bin/node"),
                                  str(self.root / "usr/local/opt/node@22/bin/node"),
                                  str(self.root / "opt/homebrew/bin/node"),
                                  str(self.root / "usr/local/bin/node"),
                                  str(self.path_dir / "node")])

    def test_each_place_is_used_when_the_ones_before_it_are_missing(self):
        made = [self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.3.0"),
                self.node_at("/usr/local/opt/node@22/bin/node", "v22.4.0"),
                fake_node(self.home / ".nvm/versions/node/v22.10.0/bin/node", "v22.10.0"),
                self.node_at("/opt/homebrew/bin/node", "v23.0.0"),
                self.node_at("/usr/local/bin/node", "v24.0.0"),
                fake_node(self.path_dir / "node", "v25.0.0")]
        fake_node(self.home / ".nvm/versions/node/v22.9.0/bin/node", "v22.9.0")
        fake_node(self.home / ".nvm/versions/node/v24.1.0/bin/node", "v24.1.0")   # only v22 is looked for in nvm
        for node in made:
            self.assertEqual(agents.find_node(22, self.env, self.root)[0], node)
            if node.startswith(str(self.home)):
                # the newest v22 first, then the older one
                os.remove(node)
                self.assertTrue(agents.find_node(22, self.env, self.root)[0].endswith("v22.9.0/bin/node"))
                shutil.rmtree(str(self.home / ".nvm/versions/node/v22.9.0"))
            else:
                os.remove(node)
        self.assertEqual(agents.find_node(22, self.env, self.root)[0], None)

    def test_a_node_too_old_or_silent_is_passed_over(self):
        self.node_at("/opt/homebrew/opt/node@22/bin/node", "v18.19.0")
        executable(self.root / "usr/local/opt/node@22/bin/node", "#!/bin/sh\nexit 3\n")
        later = self.node_at("/usr/local/bin/node", "v22.1.0")
        node, seen = agents.find_node(22, self.env, self.root)
        self.assertEqual(node, later)
        self.assertEqual([m for _, m in seen], [18, None])

    def test_facilitator_node_wins_and_is_passed_over_when_too_old(self):
        self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.3.0")
        named = fake_node(self.dir / "elsewhere" / "node", "v24.2.0")
        self.env["FACILITATOR_NODE"] = named
        self.assertEqual(agents.find_node(22, self.env, self.root)[0], named)
        fake_node(named, "v20.0.0")
        self.assertEqual(agents.find_node(22, self.env, self.root)[0],
                         str(self.root / "opt/homebrew/opt/node@22/bin/node"))

    def test_no_node_new_enough_is_refused_in_plain_words_with_the_command_that_installs_one(self):
        with self.assertRaises(agents.AgentUnavailable) as refused:
            self.launch()
        self.assertEqual(str(refused.exception), "The fake agent needs Node 22 or newer, and there is no node on this "
                                                 "machine. Install Node 22: run brew install node@22.")
        self.assertEqual(refused.exception.kind, "node")
        self.node_at("/usr/local/bin/node", "v20.11.1")
        fake_node(self.path_dir / "node", "v18.0.0")
        with self.assertRaisesRegex(agents.AgentUnavailable,
                                    r"^The fake agent needs Node 22 or newer, and this machine has Node 20\. "
                                    r"Install Node 22: run brew install node@22\.$"):
            self.launch()


class Install(Scratch):
    def setUp(self):
        super().setUp()
        self.node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.npm_control(self.node)

    @property
    def target(self):
        """The install folder of the lockfile the package holds now."""
        return self.operator / "agents" / "fake" / self.lock_sha()[:16]

    def stamp(self):
        return (self.target / agents.STAMP).read_text().strip()

    def lock_sha(self):
        return hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()

    def test_the_first_start_installs_with_npm_ci_and_ignore_scripts(self):
        argv, extra = self.launch()
        self.assertEqual(argv, [self.node, str(self.target / PROGRAM)])
        self.assertEqual(extra, {"FAKE": "1"})
        calls = self.npm_calls(self.node)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["argv"][:4], ["ci", "--ignore-scripts", "--no-audit", "--no-fund"])
        self.assertEqual(calls[0]["cwd"], str(self.target))
        self.assertEqual(self.target.parent.parent, self.operator / "agents")
        self.assertEqual(calls[0]["files"], [".npmrc", "package-lock.json", "package.json"])
        self.assertEqual(calls[0]["npmrc"], "ignore-scripts=true\n")
        # the clean environment: no key, no Claude Code session variable
        # (the shell and Python of the fake node add a few of their own)
        self.assertTrue(set(calls[0]["env"]) <= set(acp.KEEP) | {"__CF_USER_TEXT_ENCODING", "LC_CTYPE", "PWD",
                                                                  "SHLVL", "_"}, calls[0]["env"])
        self.assertNotIn("ANTHROPIC_API_KEY", calls[0]["env"])
        self.assertEqual(self.stamp(), self.lock_sha())
        self.assertEqual(stat.S_IMODE((self.operator / "agents").stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE((self.target / agents.STAMP).stat().st_mode), 0o600)

    def test_npm_keeps_its_cache_and_logs_in_the_operator_folder(self):
        self.launch()
        argv = self.npm_calls(self.node)[0]["argv"]
        room = self.operator / "agents"
        self.assertEqual(argv[4:], ["--cache=%s" % (room / "npm-cache"), "--logs-dir=%s" % (room / "npm-logs")])
        # given on npm's command line, which comes before any npmrc and any npm_config_ variable
        self.assertFalse(any(name.lower().startswith("npm_config_") for name in self.npm_calls(self.node)[0]["env"]))
        self.assertFalse(any(str(self.home) in word for word in argv))

    def test_a_second_start_installs_nothing_and_a_new_pin_installs_again(self):
        self.launch()
        self.launch()
        self.assertEqual(len(self.npm_calls(self.node)), 1)
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 2}\n')
        self.launch()
        self.assertEqual(len(self.npm_calls(self.node)), 2)
        self.assertEqual(self.stamp(), self.lock_sha())
        self.assertEqual((self.target / "package-lock.json").read_text(), '{"lockfileVersion": 3, "pin": 2}\n')

    def test_a_new_pin_installs_into_its_own_folder_and_leaves_the_first_alone(self):
        first_argv, _ = self.launch()
        first = self.target
        program = first / PROGRAM
        program.write_text("// the program an agent runs now\n")
        before = sorted(str(p.relative_to(first)) for p in first.rglob("*"))
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 2}\n')
        second_argv, _ = self.launch()
        self.assertNotEqual(self.target, first)
        self.assertEqual(second_argv[1], str(self.target / PROGRAM))
        self.assertEqual([c["cwd"] for c in self.npm_calls(self.node)], [str(first), str(self.target)])
        # the first pin's folder, which a running agent uses, is just as it was
        self.assertEqual(first_argv[1], str(program))
        self.assertEqual(program.read_text(), "// the program an agent runs now\n")
        self.assertEqual(sorted(str(p.relative_to(first)) for p in first.rglob("*")), before)
        self.assertEqual((first / "package-lock.json").read_text(), '{"lockfileVersion": 3, "pin": 1}\n')

    def test_an_install_whose_stamp_cannot_be_written_is_refused(self):
        with mock.patch.object(agents, "_private_write", side_effect=PermissionError(13, "Permission denied")):
            with self.assertRaisesRegex(agents.AgentUnavailable, r"^The fake agent was installed, but the stamp "
                                                                 r"saying so could not be written \(Permission denied\)\.$"):
                self.launch()
        self.assertFalse((self.target / agents.STAMP).exists())
        self.launch()
        self.assertEqual(len(self.npm_calls(self.node)), 2)

    def test_two_starts_at_once_install_once(self):
        self.npm_control(self.node, sleep=1)
        out, errors = [], []

        def start():
            try:
                out.append(self.launch()[0])
            except Exception as problem:
                errors.append(problem)

        threads = [threading.Thread(target=start) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(30)
        self.assertEqual(errors, [])
        self.assertEqual(out, [[self.node, str(self.target / PROGRAM)]] * 2)
        self.assertEqual(len(self.npm_calls(self.node)), 1)

    def test_two_agents_install_one_after_the_other(self):
        self.npm_control(self.node, sleep=1)
        other = self.checkout / "agents" / "other"
        shutil.copytree(str(self.package), str(other))
        self.table["other"] = dict(self.table["fake"], package="agents/other")
        threads = [threading.Thread(target=agents.launch, args=(name,),
                                    kwargs={"table": self.table, "environ": self.env, "base": self.checkout,
                                            "folder": self.operator, "root": self.root})
                   for name in ("fake", "other")]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(30)
        pin = self.lock_sha()[:16]
        self.assertEqual(sorted(c["cwd"] for c in self.npm_calls(self.node)),
                         [str(self.operator / "agents" / "fake" / pin), str(self.operator / "agents" / "other" / pin)])
        self.assertFalse((self.npm_dir(self.node) / "overlap").exists(), "two installs ran at once")

    def test_a_failed_install_is_refused_with_the_end_of_what_npm_said_and_tried_again(self):
        self.npm_control(self.node, fail=True)
        with self.assertRaisesRegex(agents.AgentUnavailable,
                                    r"^The fake agent could not be installed: npm ci ended with code 1\. It said: "
                                    r"npm error code E404 npm error 404 Not Found"):
            self.launch()
        self.assertFalse((self.target / agents.STAMP).exists())
        self.npm_control(self.node)
        self.launch()
        self.assertEqual(len(self.npm_calls(self.node)), 2)
        self.assertEqual(self.stamp(), self.lock_sha())

    def test_an_install_past_its_time_is_ended_and_refused(self):
        self.npm_control(self.node, sleep=30)
        with self.assertRaisesRegex(agents.AgentUnavailable,
                                    r"^The fake agent could not be installed: npm ci did not finish within 1 seconds"):
            agents.install("fake", self.table["fake"], self.node, self.operator, self.checkout, self.env, seconds=1)
        self.assertFalse((self.target / agents.STAMP).exists())

    def test_an_install_that_leaves_no_program_or_no_npm_is_refused(self):
        self.npm_control(self.node, makes=[])
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^The fake agent was installed, but .* is missing"):
            self.launch()
        bare = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2", npm=False)
        shutil.rmtree(str(self.npm_dir(bare).parent))
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^The fake agent cannot be installed: the Node at .* "
                                                             r"came without npm\.$"):
            self.launch()

    def test_no_operator_folder_means_not_installed(self):
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^The fake agent is not installed here\.$"):
            self.launch(folder=None)
        self.assertEqual(self.npm_calls(self.node), [])


class Found(Scratch):
    def setUp(self):
        super().setUp()
        self.node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.npm_control(self.node)

    def install_into(self, folder, stamp=None):
        for made in (PROGRAM, CLAUDE.format(platform=PLATFORM)):
            path = folder / made
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(self.claude_text(SIGNED_IN) if made.endswith("/claude") else "")
            path.chmod(0o755)
        if stamp is not None:
            (folder / agents.STAMP).write_text(stamp + "\n")

    def test_the_apps_copy_then_the_operators_then_the_checkouts(self):
        app = self.dir / "app-agents"
        sha = hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()
        mine = self.operator / "agents" / "fake" / sha[:16]
        for folder, stamp in ((app / "fake", None), (mine, sha), (self.package, None)):
            self.install_into(folder, stamp)
        self.env["FACILITATOR_AGENTS_DIR"] = str(app)
        self.assertEqual(self.launch()[0][1], str(app / "fake" / PROGRAM))
        del self.env["FACILITATOR_AGENTS_DIR"]
        self.assertEqual(self.launch()[0][1], str(mine / PROGRAM))
        (mine / agents.STAMP).write_text("0" * 64 + "\n")      # not stamped with this lockfile: passed over
        self.assertEqual(self.launch()[0][1], str(self.package / PROGRAM))
        self.assertEqual(self.npm_calls(self.node), [])

    def test_a_checkout_installed_by_hand_still_works(self):
        self.install_into(self.package)
        self.assertEqual(self.launch()[0], [self.node, str(self.package / PROGRAM)])
        self.assertEqual(self.npm_calls(self.node), [])

    def test_the_real_entry_names_the_pinned_claude_code_for_this_machine(self):
        entry = agents.KNOWN["claude"]
        self.assertNotIn("install", entry)
        lock = json.loads((agents.HERE / entry["package"] / "package-lock.json").read_text())
        self.assertEqual(lock["packages"]["node_modules/@agentclientprotocol/claude-agent-acp"]["version"], "0.100.0")
        claude = entry["claude_code"].format(platform=PLATFORM)
        self.assertIn(claude.rsplit("/", 1)[0], lock["packages"])
        self.assertTrue(lock["packages"][claude.rsplit("/", 1)[0]].get("optional"))
        self.assertEqual((agents.HERE / entry["package"] / ".npmrc").read_text().strip(), "ignore-scripts=true")


class SignIn(Scratch):
    def claude(self, answer, sleep=0):
        return executable(self.dir / ("claude-%s" % len(self.claude_runs())), self.claude_text(answer, sleep))

    def test_a_claude_plan_starts_the_agent(self):
        program = self.claude(SIGNED_IN)
        self.assertIsNone(agents.read_sign_in(program, self.env))
        self.assertEqual(self.claude_runs(), ["auth status --json"])

    def test_an_api_key_is_refused(self):
        self.assertEqual(agents.read_sign_in(self.claude(API_KEY), self.env),
                         'Claude Code is signed in with "api_key", not a Claude plan, and Facilitator never uses '
                         "API keys. Sign in with a Claude plan: run claude auth login.")

    def test_signed_out_is_refused(self):
        self.assertEqual(agents.read_sign_in(self.claude(SIGNED_OUT), self.env),
                         "Claude Code is not signed in on this machine. Sign in with a Claude plan: "
                         "run claude auth login.")
        # exit 1 is signed out, whatever it printed
        self.assertTrue(agents.read_sign_in(self.claude({"out": "", "code": 1}), self.env)
                        .startswith("Claude Code is not signed in on this machine."))

    def test_garbage_and_no_answer_are_refused(self):
        self.assertEqual(agents.read_sign_in(self.claude({"out": "Welcome!\n{", "code": 0}), self.env),
                         "Claude Code's sign-in could not be read: its answer was not one it gives.")
        self.assertEqual(agents.read_sign_in(self.claude({"out": "[]", "code": 0}), self.env),
                         "Claude Code's sign-in could not be read: its answer was not one it gives.")
        self.assertEqual(agents.read_sign_in(self.claude(SIGNED_IN, sleep=10), self.env, seconds=1),
                         "Claude Code's sign-in could not be read: it did not answer within 1 seconds.")

    def test_it_runs_with_the_clean_environment(self):
        program = executable(self.dir / "claude-env", "#!/bin/sh\n/usr/bin/env > %s\necho '%s'\n"
                             % (self.dir / "seen-env", SIGNED_IN["out"]))
        self.assertIsNone(agents.read_sign_in(program, self.env))
        seen = (self.dir / "seen-env").read_text()
        self.assertNotIn("ANTHROPIC_API_KEY", seen)
        self.assertNotIn("CLAUDE_CODE_ENTRYPOINT", seen)
        self.assertIn("HOME=%s" % self.home, seen)

    def test_an_answer_is_kept_for_a_minute(self):
        program = self.claude(SIGNED_OUT)
        first = agents.read_sign_in(program, self.env)
        self.assertEqual(agents.read_sign_in(program, self.env), first)
        self.assertEqual(len(self.claude_runs()), 1)
        with mock.patch.object(agents, "SIGN_IN_KEPT", 0):
            agents.read_sign_in(program, self.env)
        self.assertEqual(len(self.claude_runs()), 2)

    def test_a_start_reads_the_sign_in_after_the_install_and_refuses_an_api_key(self):
        node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.npm_control(node, claude=self.claude_text(API_KEY))
        with self.assertRaisesRegex(agents.AgentUnavailable, r'^Claude Code is signed in with "api_key"'):
            self.launch()
        self.assertEqual(len(self.npm_calls(node)), 1)
        self.assertEqual(self.claude_runs(), ["auth status --json"])

    def test_an_install_without_its_claude_code_is_refused(self):
        node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.npm_control(node, makes=[PROGRAM])
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^The fake agent is installed, but its own copy of "
                                                             r"Claude Code for %s.* is missing" % PLATFORM):
            self.launch()


class CodexSignIn(Scratch):
    def setUp(self):
        super().setUp()
        self.node = fake_node(self.dir / "node22" / "bin" / "node", "v22.22.2", npm=False)

    def codex(self, answer, sleep=0, env=None):
        return executable(self.dir / ("codex-cli-%d.js" % len(list(self.dir.glob("codex-cli-*.js")))),
                          self.codex_text(answer, sleep, env))

    def read(self, answer, **given):
        return agents.read_codex_sign_in(self.node, self.codex(answer), self.env, **given)

    def test_a_chatgpt_sign_in_starts_the_agent(self):
        self.assertIsNone(self.read(CHATGPT))
        self.assertEqual(self.codex_runs(), ["login status"])
        self.assertIsNone(self.read({"out": "Logged in using ChatGPT\n", "code": 0}))

    def test_an_api_key_is_refused_though_it_exits_0(self):
        self.assertEqual(self.read(CODEX_API_KEY), "Codex is signed in with an API key, not ChatGPT, and Facilitator "
                                                   "never uses API keys. Sign in with ChatGPT: run codex login.")

    def test_another_way_of_signing_in_is_refused(self):
        self.assertEqual(self.read({"err": "Logged in using access token\n", "code": 0}),
                         'Codex is signed in another way ("access token"), not with ChatGPT. Sign in with ChatGPT: '
                         "run codex login.")

    def test_signed_out_and_a_chatgpt_line_with_a_failing_exit_are_refused(self):
        signed_out = "Codex is not signed in on this machine. Sign in with ChatGPT: run codex login."
        self.assertEqual(self.read(CODEX_SIGNED_OUT), signed_out)
        self.assertEqual(self.read({"err": "Logged in using ChatGPT\n", "code": 1}), signed_out)
        self.assertEqual(self.read({"err": "", "code": 1}), signed_out)

    def test_garbage_errors_and_no_answer_are_refused(self):
        unread = "Codex's sign-in could not be read: its answer was not one it gives."
        self.assertEqual(self.read({"err": "Welcome!\n", "code": 0}), unread)
        self.assertEqual(self.read({"err": "Logged in using ChatGPT, maybe\n", "code": 0}), unread)
        self.assertEqual(self.read({"err": "Error checking login status: broken\n", "code": 1}), unread)
        self.assertEqual(agents.read_codex_sign_in(self.node, self.codex(CHATGPT, sleep=10), self.env, seconds=1),
                         "Codex's sign-in could not be read: it did not answer within 1 seconds.")

    def test_it_runs_with_the_clean_environment_and_codex_home_only_when_set(self):
        for home in (None, str(self.dir / "codex-home")):
            seen = self.dir / ("seen-%s.json" % bool(home))
            env = dict(self.env, OPENAI_API_KEY="sk-never", CODEX_API_KEY="sk-never", CODEX_PATH="/x",
                       CODEX_CONFIG="{}", MODEL_PROVIDER="x", DEFAULT_AUTH_REQUEST="{}", APP_SERVER_LOGS="/x")
            if home:
                env["CODEX_HOME"] = home
            self.assertIsNone(agents.read_codex_sign_in(self.node, self.codex(CHATGPT, env=str(seen)), env))
            got = json.loads(seen.read_text())
            for name in ("OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_PATH", "CODEX_CONFIG", "MODEL_PROVIDER",
                         "DEFAULT_AUTH_REQUEST", "APP_SERVER_LOGS", "ANTHROPIC_API_KEY"):
                self.assertNotIn(name, got)
            self.assertEqual(got.get("CODEX_HOME"), home)
            self.assertEqual(got["HOME"], str(self.home))

    def test_an_answer_is_kept_for_a_minute(self):
        program = self.codex(CODEX_SIGNED_OUT)
        first = agents.read_codex_sign_in(self.node, program, self.env)
        self.assertEqual(agents.read_codex_sign_in(self.node, program, self.env), first)
        self.assertEqual(len(self.codex_runs()), 1)
        with mock.patch.object(agents, "SIGN_IN_KEPT", 0):
            agents.read_codex_sign_in(self.node, program, self.env)
        self.assertEqual(len(self.codex_runs()), 2)

    def test_a_start_installs_codex_and_reads_its_sign_in(self):
        node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.table = {"fake": {"label": "Codex", "node": 22, "package": "agents/fake", "program": PROGRAM,
                               "codex_cli": CODEX_CLI, "env": {"FAKE": "1"}}}
        self.npm_control(node, makes=[PROGRAM, CODEX_CLI], texts={CODEX_CLI: self.codex_text(CODEX_API_KEY)})
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Codex is signed in with an API key"):
            self.launch()
        self.assertEqual(len(self.npm_calls(node)), 1)
        self.assertEqual(self.codex_runs(), ["login status"])
        agents._signed_in.clear()
        (self.operator / "agents" / "fake" / self.lock_sha()[:16] / CODEX_CLI).write_text(self.codex_text(CHATGPT))
        argv, env = self.launch()
        self.assertEqual(argv[0], node)
        self.assertTrue(argv[1].endswith(PROGRAM))
        self.npm_control(node, makes=[PROGRAM])
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 2}\n')
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Codex is installed, but its own Codex command line"):
            self.launch()

    def lock_sha(self):
        return hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()


class Choice(Scratch):
    """With no agent named, the first of Claude Code and Codex that can start."""

    def setUp(self):
        super().setUp()
        self.node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.table = {"claude": {"label": "Claude Code", "node": 22, "package": "agents/fake", "program": PROGRAM,
                                 "claude_code": CLAUDE},
                      "codex": {"label": "Codex", "node": 22, "package": "agents/fake", "program": PROGRAM,
                                "codex_cli": CODEX_CLI}}

    def signed(self, claude, codex):
        agents._signed_in.clear()
        self.npm_control(self.node, makes=[PROGRAM, CLAUDE.format(platform=PLATFORM), CODEX_CLI],
                         claude=self.claude_text(claude), texts={CODEX_CLI: self.codex_text(codex)})
        shutil.rmtree(str(self.operator / "agents"), ignore_errors=True)

    def choose(self):
        return agents.choose(self.table, self.env, self.checkout, self.operator, self.root)

    def test_claude_when_it_is_signed_in_alone_or_beside_codex(self):
        self.signed(SIGNED_IN, CHATGPT)
        self.assertEqual(self.choose(), "claude")
        self.assertEqual(self.codex_runs(), [])         # Codex was not asked
        self.signed(SIGNED_IN, CODEX_SIGNED_OUT)
        self.assertEqual(self.choose(), "claude")

    def test_codex_when_claude_cannot_start(self):
        self.signed(SIGNED_OUT, CHATGPT)
        self.assertEqual(self.choose(), "codex")
        self.signed(API_KEY, CHATGPT)
        self.assertEqual(self.choose(), "codex")

    def test_neither_is_one_refusal_naming_both(self):
        self.signed(SIGNED_OUT, CODEX_API_KEY)
        with self.assertRaises(agents.AgentUnavailable) as refused:
            self.choose()
        self.assertEqual(str(refused.exception),
                         "Neither Claude Code nor Codex can start on this machine. One of them is enough:\n"
                         "- Claude Code is not signed in on this machine. Sign in with a Claude plan: run claude auth "
                         "login.\n"
                         "- Codex is signed in with an API key, not ChatGPT, and Facilitator never uses API keys. Sign in "
                         "with ChatGPT: run codex login.")
        self.assertEqual(refused.exception.kind, "sign-in")

    def test_no_node_for_either_is_one_reason_naming_both(self):
        shutil.rmtree(str(self.root / "opt"))       # no node anywhere it is looked for
        agents._signed_in.clear()
        with self.assertRaises(agents.AgentUnavailable) as refused:
            self.choose()
        self.assertEqual(str(refused.exception), "Claude Code and Codex need Node 22 or newer, and there is no node on "
                                                 "this machine. Install Node 22: run brew install node@22.")
        self.assertEqual(refused.exception.kind, "node")

    def test_a_start_that_names_no_agent_chooses(self):
        self.signed(SIGNED_OUT, CODEX_SIGNED_OUT)
        project = self.home / "work"
        project.mkdir()
        for entry in self.table.values():
            entry["package"] = str(self.package)
        mine = lanes.Lanes(self.operator, "http://127.0.0.1:1", self.dir / "agent.key", table=self.table,
                           home=str(self.home), environ=self.env)
        with mock.patch.object(agents, "NODE_PLACES", tuple(
                str(self.root / p.lstrip("/")) if p.startswith("/") else p for p in agents.NODE_PLACES)):
            with self.assertRaisesRegex(lanes.Refusal, r"^Neither Claude Code nor Codex can start on this machine\. ") \
                    as refused:
                mine.start("work", "", "", "", str(project), "Work")
        self.assertEqual(refused.exception.kind, "sign-in")
        self.assertIsNone(mine.record.get("work"))


class Tidy(Scratch):
    """Two pins installed, the first by an agent that may still run from it."""

    def setUp(self):
        super().setUp()
        self.node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.npm_control(self.node)
        self.table["fake"]["package"] = str(self.package)
        self.first = Path(self.launch()[0][1][:-len(PROGRAM) - 1])
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 2}\n')
        self.second = Path(self.launch()[0][1][:-len(PROGRAM) - 1])
        self.assertEqual(self.first.parent, self.second.parent)
        self.assertNotEqual(self.first, self.second)
        self.notes = []
        self.project = self.home / "work"
        self.project.mkdir()
        self.lanes = lanes.Lanes(self.operator, "http://127.0.0.1:1", self.dir / "agent.key", table=self.table,
                                 home=str(self.home), environ=self.env, note=self.notes.append)

    def running_from(self, folder, launched=True):
        """An agent of this operator, as the lanes hold it, started from folder."""
        mine = lanes.Orchestrator(self.lanes, "work", "fake", "opus", "haiku", str(self.project), "Work")
        mine.program_folder, mine.launched = (str(folder) if folder else None), launched
        return mine

    def recorded(self, state):
        self.lanes.record.put({"name": "opus", "agent": "fake", "session": "s-1", "lane": "work",
                               "folder": str(self.project), "program_folder": str(self.first), "cards": [],
                               "working": [], "started": 1, "model": "haiku", "usage": None, "state": state,
                               "reason": None})

    def test_a_folder_in_use_is_kept_and_an_unused_one_removed(self):
        self.assertEqual(agents.tidy("fake", self.table["fake"], self.operator, keep=[str(self.first)]), [])
        self.assertTrue((self.first / PROGRAM).is_file())
        self.assertEqual(agents.tidy("fake", self.table["fake"], self.operator), [self.first])
        self.assertFalse(self.first.exists())
        self.assertTrue((self.second / PROGRAM).is_file(), "the pin of the lockfile now is never removed")

    def test_only_pin_folders_go_and_nothing_while_an_install_runs(self):
        other = self.second.parent / "notes"
        other.mkdir()
        lock = os.open(str(self.operator / "agents" / agents.INSTALL_LOCK), os.O_RDWR)
        try:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertEqual(agents.tidy("fake", self.table["fake"], self.operator), [])
            self.assertTrue(self.first.exists())
        finally:
            os.close(lock)
        self.assertEqual(agents.tidy("fake", self.table["fake"], self.operator), [self.first])
        self.assertTrue(other.is_dir())
        (self.package / "package-lock.json").unlink()        # no pin to go by: nothing is removed
        self.assertEqual(agents.tidy("fake", self.table["fake"], self.operator), [])
        self.assertTrue(self.second.exists())

    def test_the_operator_keeps_the_folder_its_agent_runs_from(self):
        self.lanes._running["work"] = self.running_from(self.first)
        self.lanes.tidy()
        self.assertTrue((self.first / PROGRAM).is_file())
        del self.lanes._running["work"]
        self.lanes.tidy()
        self.assertFalse(self.first.exists())
        self.assertIn("removed an unused install of fake (pin %s)" % self.first.name, self.notes)

    def test_nothing_is_removed_while_an_agent_is_starting_without_its_folder(self):
        self.lanes._loading["work"] = self.running_from(None, launched=False)
        self.lanes.tidy()
        self.assertTrue(self.first.exists())
        self.lanes._loading["work"] = self.running_from(None)       # a program that is not a package
        self.lanes.tidy()
        self.assertFalse(self.first.exists())

    def test_the_record_of_a_running_agent_keeps_its_folder(self):
        self.recorded("running")
        self.lanes.tidy()
        self.assertTrue((self.first / PROGRAM).is_file())
        self.lanes.record.update("work", state="stopped")
        self.lanes.tidy()
        self.assertFalse(self.first.exists())

    def test_an_older_folder_not_in_use_is_removed_when_the_operator_starts(self):
        self.recorded("stopped")
        self.assertEqual(self.lanes.reload(), [])
        self.assertFalse(self.first.exists())
        self.assertTrue((self.second / PROGRAM).is_file())

    def test_a_start_that_installs_a_new_pin_leaves_a_running_agents_folder_alone(self):
        patch = mock.patch.object(agents, "NODE_PLACES", tuple(
            str(self.root / p.lstrip("/")) if p.startswith("/") else p for p in agents.NODE_PLACES))
        patch.start()
        self.addCleanup(patch.stop)
        self.lanes._running["other"] = self.running_from(self.first)
        self.npm_control(self.node, claude=self.claude_text(API_KEY))      # installed, then refused
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 3}\n')
        with self.assertRaisesRegex(lanes.Refusal, r'^Claude Code is signed in with "api_key"'):
            self.lanes.start("work", "fake", "opus", "haiku", str(self.project), "Work")
        third = self.second.parent / hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()[:16]
        self.assertEqual(self.npm_calls(self.node)[-1]["cwd"], str(third))
        self.assertTrue((self.first / PROGRAM).is_file(), "the running agent's folder was removed")
        self.assertFalse(self.second.exists(), "an install no agent uses was kept")
        self.assertTrue((third / PROGRAM).is_file())
        del self.lanes._running["other"]
        self.lanes.tidy()
        self.assertFalse(self.first.exists())


class Operator(Scratch):
    """The operator's lanes start and bring back agents through the same steps,
    installing into their own folder."""

    def setUp(self):
        super().setUp()
        self.node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.npm_control(self.node, claude=self.claude_text(API_KEY))
        self.project = self.home / "work"
        self.project.mkdir()
        self.notes = []
        # the agents table resolves the package against the real checkout unless told; this
        # lanes object is given a table whose package path is absolute, inside the scratch checkout
        self.table["fake"]["package"] = str(self.package)
        self.lanes = lanes.Lanes(self.operator, "http://127.0.0.1:1", self.dir / "agent.key", table=self.table,
                                 home=str(self.home), environ=self.env, note=self.notes.append)
        patch = mock.patch.object(agents, "NODE_PLACES", tuple(
            str(self.root / p.lstrip("/")) if p.startswith("/") else p for p in agents.NODE_PLACES))
        patch.start()
        self.addCleanup(patch.stop)

    def pin_folder(self):
        sha = hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()
        return self.operator / "agents" / "fake" / sha[:16]

    def test_a_wanted_start_installs_into_the_operator_folder_and_its_refusal_is_logged(self):
        self.lanes.agent = "fake"
        threads = self.lanes.want([{"lane": "work", "folder": str(self.project), "project": "Work", "since": 1.0,
                                    "trusted": True}])
        self.assertEqual(len(threads), 1)
        for thread in threads:
            thread.join(30)
        self.assertEqual(self.npm_calls(self.node)[0]["cwd"], str(self.pin_folder()))
        notes = "\n".join(self.notes)
        self.assertIn('did not start an agent (lane work): Claude Code is signed in with "api_key", not a Claude plan, '
                      "and Facilitator never uses API keys. Sign in with a Claude plan: run claude auth login.", notes)
        # the card it would answer is on a board that is not there here
        self.assertIn("could not answer a card with why the agent did not start (lane work)", notes)
        self.assertIsNone(self.lanes.record.get("work"))
        # nothing newer came, so the lane is not tried again
        self.assertEqual(self.lanes.want([{"lane": "work", "folder": str(self.project), "project": "Work",
                                           "since": 1.0, "trusted": True}]), [])

    def test_a_reload_installs_into_the_operator_folder_and_records_the_refusal(self):
        self.lanes.record.put({"name": "opus", "agent": "fake", "session": "s-1", "lane": "work",
                               "folder": str(self.project), "cards": [], "working": ["m0"], "started": 1,
                               "model": "haiku", "usage": None, "state": "running", "reason": None})
        for thread in self.lanes.reload():
            thread.join(30)
        entry = self.lanes.record.get("work")
        self.assertEqual(entry["state"], "failed")
        self.assertTrue(entry["reason"].startswith('Claude Code is signed in with "api_key"'), entry["reason"])
        self.assertEqual(self.npm_calls(self.node)[0]["cwd"], str(self.pin_folder()))
        self.assertIn("could not reload an agent (lane work): Claude Code is signed in", "\n".join(self.notes))


if __name__ == "__main__":
    unittest.main()
