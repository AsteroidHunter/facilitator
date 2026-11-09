"""Where an agent's program comes from (app/agent_operator/agents.py): Node, the
pinned package and the sign-in, with fake programs in a scratch tree, so no
real Node, network or Claude Code is used; the download (fetch.py, tested in
test_operator_fetch.py) is stood in for by a fake that makes the files a real one
would.

  node      Node is looked for in its fixed order, before PATH; a Node too old,
            or one that does not say its version, is passed over;
            FACILITATOR_NODE wins; none found is refused in a plain sentence
            that names the command installing one
  install   the pinned package is downloaded, with no npm, into the operator
            folder's agents/<agent>/<pin>, and stamped with the lockfile's
            SHA-256; a second start downloads nothing, a new pin downloads again
            into a folder of its own and leaves the first as it was, two starts
            at once download once, two agents download one after the other, a
            failed download is refused with its reason, and an install whose stamp
            cannot be written is refused
  tidy      the folders of other pins are removed when no agent uses them: kept
            while an agent of the operator runs from one, or the record says a
            running agent was started from one, or an agent is still starting,
            and removed when the operator starts again with none of those; the
            npm-cache and npm-logs folders old installs left are removed once
  found     only the operator's own stamped install is used: not an app's copy,
            not a checkout's hand-made install
  chosen    the record of setup's answers: written whole and private; choose
            tries only the agents answered yes; with none, both
  sign-in   Claude Code's `auth status --json`: a Claude plan's sign-in starts
            the agent; an API key, signed out, an answer that is not JSON and no
            answer are each refused; an answer is kept for a minute
  codex     Codex's own program's `login status`: only "Logged in using
            ChatGPT" with exit 0 starts the agent; an API key (which exits 0 too),
            another way of signing in, signed out, garbage and no answer are each
            refused; it runs with the clean environment, CODEX_HOME passed on only
            when set; a start downloads Codex's package, reads its sign-in and
            names that program in CODEX_PATH, never one from the environment
  choice    with no agent named, Claude Code when it can start (alone or beside
            Codex), else Codex, else one refusal naming both reasons, one to a
            line, or one reason naming both when neither finds Node
  operator  a start the board wants and a reload both download into the
            operator's folder, and a refusal goes to the operator's log; nothing
            newer having come, the lane is not tried again

    python3 -B -m unittest tests/test_operator_agents.py -v
"""

import contextlib
import fcntl
import hashlib
import io
import json
import os
import shutil
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import lanes  # noqa: E402

PROGRAM = "node_modules/fake-acp/index.js"
CLAUDE = "node_modules/@anthropic-ai/claude-agent-sdk-{platform}/claude"
PLATFORM = agents.platform_names()[0]

# the fake download: stands in for fetch.install_pin; records each call, says whether two ran
# at once, and makes the files a real download would, as the test's install_control says
FAKE_FETCH_BUSY = threading.Lock()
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
CODEX_NATIVE = "node_modules/@openai/codex-{platform}/vendor/{triple}/bin/codex"
CODEX_TRIPLE = agents.TRIPLES.get(agents.platform_names()[0], "none")
CODEX_PROGRAM = CODEX_NATIVE.format(platform=PLATFORM, triple=CODEX_TRIPLE)
FAKE_CODEX = r'''#!%(python)s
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


def fake_node(path, version):
    """A node that says its version and runs any script it is given with this
    test's Python."""
    return executable(path, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo %s; exit 0; fi\nexec %s "$@"\n'
                      % (version, sys.executable))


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
        self.operator = self.dir / "operator"
        self.operator.mkdir()
        self.table = {"fake": {"label": "The fake agent", "node": 22, "package": "agents/fake",
                               "program": PROGRAM, "claude_code": CLAUDE, "env": {"FAKE": "1"}}}
        agents._signed_in.clear()
        self.addCleanup(agents._signed_in.clear)
        self.calls, self.overlap, self.control = [], False, {}
        patch = mock.patch.object(agents.fetch, "install_pin", side_effect=self.fake_install)
        patch.start()
        self.addCleanup(patch.stop)

    # -- the fakes
    def node_at(self, place, version):
        """A fake node at one of the fixed places (an absolute path, put under root)."""
        return fake_node(self.root / place.lstrip("/"), version)

    def install_control(self, **control):
        """What the fake download does; by default it makes the program and a
        Claude Code that is signed in with a Claude plan."""
        control.setdefault("makes", [PROGRAM, CLAUDE.format(platform=PLATFORM)])
        control.setdefault("claude", self.claude_text(SIGNED_IN))
        self.control = control

    def install_calls(self):
        return self.calls

    def fake_install(self, source, target, machine=None, registry=None, seconds=600):
        """fetch.install_pin as the test's control says."""
        control = self.control
        target = Path(target)
        overlap = not FAKE_FETCH_BUSY.acquire(False)
        if overlap:
            self.overlap = True
        else:
            try:
                self.calls.append({"source": str(source), "cwd": str(target), "machine": machine,
                                   "registry": registry, "seconds": seconds,
                                   "files": sorted(p.name for p in target.iterdir())})
                time.sleep(control.get("sleep", 0))
            finally:
                FAKE_FETCH_BUSY.release()
        if control.get("fail"):
            raise agents.fetch.FetchError(control["fail"] if isinstance(control["fail"], str)
                                          else "@fake/acp could not be downloaded (the server said 404)")
        for made in control.get("makes", []):
            path = target / made
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text((control.get("texts") or {}).get(made)
                            or (control.get("claude", "") if made.endswith("/claude") else "// the program\n"))
            path.chmod(0o755)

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
        return FAKE_CODEX % {"python": sys.executable, "control": str(control), "runs": str(self.dir / "codex-runs.log")}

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
        self.install_control()

    @property
    def target(self):
        """The install folder of the lockfile the package holds now."""
        return self.operator / "agents" / "fake" / self.lock_sha()[:16]

    def stamp(self):
        return (self.target / agents.STAMP).read_text().strip()

    def lock_sha(self):
        return hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()

    def test_the_first_start_downloads_the_pin_into_its_own_folder_with_no_npm(self):
        argv, extra = self.launch()
        self.assertEqual(argv, [self.node, str(self.target / PROGRAM)])
        self.assertEqual(extra, {"FAKE": "1"})
        calls = self.install_calls()
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["cwd"], str(self.target))
        self.assertEqual(calls[0]["source"], str(self.package))
        self.assertEqual(calls[0]["machine"], agents.machine())
        self.assertIsNone(calls[0]["registry"])         # production never names another address
        self.assertEqual(self.target.parent.parent, self.operator / "agents")
        self.assertEqual(calls[0]["files"], ["package-lock.json", "package.json"])
        self.assertEqual(self.stamp(), self.lock_sha())
        self.assertEqual(stat.S_IMODE((self.operator / "agents").stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE((self.target / agents.STAMP).stat().st_mode), 0o600)

    def test_nothing_about_npm_is_left_in_the_module(self):
        for name in ("npm_cli", "NPM_CLI", "NPM_ARGS", "npm_args", "_run_npm", "NPM_CACHE", "NPM_LOGS"):
            self.assertFalse(hasattr(agents, name), name)

    def test_a_second_start_downloads_nothing_and_a_new_pin_downloads_again(self):
        self.launch()
        self.launch()
        self.assertEqual(len(self.install_calls()), 1)
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 2}\n')
        self.launch()
        self.assertEqual(len(self.install_calls()), 2)
        self.assertEqual(self.stamp(), self.lock_sha())
        self.assertEqual((self.target / "package-lock.json").read_text(), '{"lockfileVersion": 3, "pin": 2}\n')

    def test_a_new_pin_downloads_into_its_own_folder_and_leaves_the_first_alone(self):
        first_argv, _ = self.launch()
        first = self.target
        program = first / PROGRAM
        program.write_text("// the program an agent runs now\n")
        before = sorted(str(p.relative_to(first)) for p in first.rglob("*"))
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 2}\n')
        second_argv, _ = self.launch()
        self.assertNotEqual(self.target, first)
        self.assertEqual(second_argv[1], str(self.target / PROGRAM))
        self.assertEqual([c["cwd"] for c in self.install_calls()], [str(first), str(self.target)])
        # the first pin's folder, which a running agent uses, is just as it was
        self.assertEqual(first_argv[1], str(program))
        self.assertEqual(program.read_text(), "// the program an agent runs now\n")
        self.assertEqual(sorted(str(p.relative_to(first)) for p in first.rglob("*")), before)
        self.assertEqual((first / "package-lock.json").read_text(), '{"lockfileVersion": 3, "pin": 1}\n')

    def test_a_pin_folder_npm_made_with_its_stamp_counts_as_installed(self):
        made = self.target
        (made / PROGRAM).parent.mkdir(parents=True)
        (made / PROGRAM).write_text("// npm made this\n")
        claude = made / CLAUDE.format(platform=PLATFORM)
        claude.parent.mkdir(parents=True)
        claude.write_text(self.claude_text(SIGNED_IN))
        claude.chmod(0o755)
        (made / "node_modules" / ".package-lock.json").write_text("{}")
        (made / agents.STAMP).write_text(self.lock_sha() + "\n")
        self.assertEqual(self.launch()[0], [self.node, str(made / PROGRAM)])
        self.assertEqual(self.install_calls(), [])

    def test_an_install_whose_stamp_cannot_be_written_is_refused(self):
        with mock.patch.object(agents, "_private_write", side_effect=PermissionError(13, "Permission denied")):
            with self.assertRaisesRegex(agents.AgentUnavailable, r"^Facilitator's copy of The fake agent was "
                                                                 r"downloaded, but the stamp saying so could not be "
                                                                 r"written \(Permission denied\)\.$"):
                self.launch()
        self.assertFalse((self.target / agents.STAMP).exists())
        self.launch()
        self.assertEqual(len(self.install_calls()), 2)

    def test_two_starts_at_once_download_once(self):
        self.install_control(sleep=1)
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
        self.assertEqual(len(self.install_calls()), 1)

    def test_two_agents_download_one_after_the_other(self):
        self.install_control(sleep=1)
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
        self.assertEqual(sorted(c["cwd"] for c in self.install_calls()),
                         [str(self.operator / "agents" / "fake" / pin), str(self.operator / "agents" / "other" / pin)])
        self.assertFalse(self.overlap, "two downloads ran at once")

    def test_a_failed_download_is_refused_with_its_reason_and_tried_again(self):
        self.install_control(fail=True)
        with self.assertRaisesRegex(agents.AgentUnavailable,
                                    r"^Facilitator's copy of The fake agent could not be downloaded: "
                                    r"@fake/acp could not be downloaded \(the server said 404\)\.$") as raised:
            self.launch()
        self.assertEqual(raised.exception.kind, "install")
        self.assertFalse((self.target / agents.STAMP).exists())
        self.install_control()
        self.launch()
        self.assertEqual(len(self.install_calls()), 2)
        self.assertEqual(self.stamp(), self.lock_sha())

    def test_the_download_is_given_the_time_it_may_take(self):
        agents.install("fake", self.table["fake"], self.operator, self.checkout, seconds=7)
        self.assertEqual(self.install_calls()[0]["seconds"], 7)

    def test_an_install_that_leaves_no_program_is_refused(self):
        self.install_control(makes=[])
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Facilitator's copy of The fake agent was "
                                                             r"downloaded, but .* is missing"):
            self.launch()

    def test_the_download_needs_no_node(self):
        agents.install("fake", self.table["fake"], self.operator, self.checkout)
        self.assertEqual(self.stamp(), self.lock_sha())

    def test_no_operator_folder_means_not_installed(self):
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^The fake agent is not installed here\.$"):
            self.launch(folder=None)
        self.assertEqual(self.install_calls(), [])


class Found(Scratch):
    def setUp(self):
        super().setUp()
        self.node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.install_control()

    def install_into(self, folder, stamp=None):
        for made in (PROGRAM, CLAUDE.format(platform=PLATFORM)):
            path = folder / made
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(self.claude_text(SIGNED_IN) if made.endswith("/claude") else "")
            path.chmod(0o755)
        if stamp is not None:
            (folder / agents.STAMP).write_text(stamp + "\n")

    def test_only_the_operators_own_stamped_install_is_used(self):
        app = self.dir / "app-agents"
        sha = hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()
        mine = self.operator / "agents" / "fake" / sha[:16]
        for folder, stamp in ((app / "fake", None), (mine, sha), (self.package, None)):
            self.install_into(folder, stamp)
        self.env["FACILITATOR_AGENTS_DIR"] = str(app)       # no longer looked at
        self.assertEqual(self.launch()[0][1], str(mine / PROGRAM))
        self.assertEqual(self.install_calls(), [])
        (mine / agents.STAMP).write_text("0" * 64 + "\n")      # not stamped with this lockfile: not started from
        self.assertEqual(self.launch()[0][1], str(mine / PROGRAM))
        self.assertEqual(len(self.install_calls()), 1)      # it was downloaded again, into that folder
        self.assertEqual((mine / agents.STAMP).read_text().strip(), sha)

    def test_a_checkout_installed_by_hand_is_not_used(self):
        self.install_into(self.package)
        argv, _ = self.launch()
        self.assertNotEqual(argv[1], str(self.package / PROGRAM))
        self.assertEqual(len(self.install_calls()), 1)

    def test_the_apps_copy_is_not_looked_for(self):
        self.assertNotIn("FACILITATOR_AGENTS_DIR", Path(agents.__file__).read_text().split('"""', 2)[2])

    def test_the_real_entry_names_the_pinned_claude_code_for_this_machine(self):
        entry = agents.KNOWN["claude"]
        self.assertNotIn("install", entry)
        lock = json.loads((agents.HERE / entry["package"] / "package-lock.json").read_text())
        self.assertEqual(lock["packages"]["node_modules/@agentclientprotocol/claude-agent-acp"]["version"], "0.101.0")
        self.assertEqual(lock["packages"]["node_modules/@anthropic-ai/claude-agent-sdk"]["version"], "0.3.318")
        pinned = json.loads((agents.HERE / entry["package"] / "package.json").read_text())
        self.assertEqual(pinned["dependencies"], {"@agentclientprotocol/claude-agent-acp": "0.101.0"})
        for key, package in lock["packages"].items():
            if key:
                self.assertTrue(package["resolved"].startswith("https://registry.npmjs.org/"), key)
                self.assertTrue(package["integrity"].startswith("sha512-"), key)
                self.assertFalse(package.get("hasInstallScript"), key)
        claude = entry["claude_code"].format(platform=PLATFORM)
        self.assertIn(claude.rsplit("/", 1)[0], lock["packages"])
        self.assertTrue(lock["packages"][claude.rsplit("/", 1)[0]].get("optional"))
        self.assertFalse((agents.HERE / entry["package"] / ".npmrc").exists())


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
        self.install_control(claude=self.claude_text(API_KEY))
        with self.assertRaisesRegex(agents.AgentUnavailable, r'^Claude Code is signed in with "api_key"'):
            self.launch()
        self.assertEqual(len(self.install_calls()), 1)
        self.assertEqual(self.claude_runs(), ["auth status --json"])

    def test_an_install_without_its_claude_code_is_refused(self):
        node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.install_control(makes=[PROGRAM])
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^The fake agent is installed, but its own copy of "
                                                             r"Claude Code for %s.* is missing" % PLATFORM):
            self.launch()


class CodexSignIn(Scratch):
    def setUp(self):
        super().setUp()

    def codex(self, answer, sleep=0, env=None):
        return executable(self.dir / ("codex-%d" % len(list(self.dir.glob("codex-[0-9]*")))),
                          self.codex_text(answer, sleep, env))

    def read(self, answer, **given):
        return agents.read_codex_sign_in(self.codex(answer), self.env, **given)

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
        self.assertEqual(agents.read_codex_sign_in(self.codex(CHATGPT, sleep=10), self.env, seconds=1),
                         "Codex's sign-in could not be read: it did not answer within 1 seconds.")

    def test_it_runs_with_the_clean_environment_and_codex_home_only_when_set(self):
        for home in (None, str(self.dir / "codex-home")):
            seen = self.dir / ("seen-%s.json" % bool(home))
            env = dict(self.env, OPENAI_API_KEY="sk-never", CODEX_API_KEY="sk-never", CODEX_PATH="/x",
                       CODEX_CONFIG="{}", MODEL_PROVIDER="x", DEFAULT_AUTH_REQUEST="{}", APP_SERVER_LOGS="/x")
            if home:
                env["CODEX_HOME"] = home
            self.assertIsNone(agents.read_codex_sign_in(self.codex(CHATGPT, env=str(seen)), env))
            got = json.loads(seen.read_text())
            for name in ("OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_PATH", "CODEX_CONFIG", "MODEL_PROVIDER",
                         "DEFAULT_AUTH_REQUEST", "APP_SERVER_LOGS", "ANTHROPIC_API_KEY"):
                self.assertNotIn(name, got)
            self.assertEqual(got.get("CODEX_HOME"), home)
            self.assertEqual(got["HOME"], str(self.home))

    def test_an_answer_is_kept_for_a_minute(self):
        program = self.codex(CODEX_SIGNED_OUT)
        first = agents.read_codex_sign_in(program, self.env)
        self.assertEqual(agents.read_codex_sign_in(program, self.env), first)
        self.assertEqual(len(self.codex_runs()), 1)
        with mock.patch.object(agents, "SIGN_IN_KEPT", 0):
            agents.read_codex_sign_in(program, self.env)
        self.assertEqual(len(self.codex_runs()), 2)

    def test_a_start_downloads_codex_reads_its_sign_in_and_names_its_program(self):
        node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.table = {"fake": {"label": "Codex", "node": 22, "package": "agents/fake", "program": PROGRAM,
                               "codex_native": CODEX_NATIVE, "codex_package": "node_modules/fake-codex",
                               "env": {"FAKE": "1"}}}
        self.install_control(makes=[PROGRAM, CODEX_PROGRAM], texts={CODEX_PROGRAM: self.codex_text(CODEX_API_KEY)})
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Codex is signed in with an API key"):
            self.launch()
        self.assertEqual(len(self.install_calls()), 1)
        self.assertEqual(self.codex_runs(), ["login status"])
        agents._signed_in.clear()
        pin = self.operator / "agents" / "fake" / self.lock_sha()[:16]
        (pin / CODEX_PROGRAM).write_text(self.codex_text(CHATGPT))
        env = dict(self.env, CODEX_PATH="/the/persons/own/codex")
        argv, extra = self.launch(environ=env)
        self.assertEqual(argv[0], node)
        self.assertTrue(argv[1].endswith(PROGRAM))
        # CODEX_PATH is only ever our own pin folder's Codex, never the one in the environment
        self.assertEqual(extra, {"FAKE": "1", "CODEX_PATH": str(pin / CODEX_PROGRAM), "CODEX_MANAGED_BY_NPM": "1",
                                 "CODEX_MANAGED_PACKAGE_ROOT": str(pin / "node_modules" / "fake-codex")})
        self.install_control(makes=[PROGRAM])
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 2}\n')
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Codex is installed, but its own Codex program"):
            self.launch()

    def test_the_real_entry_names_codexs_own_program_for_every_platform_it_ships(self):
        entry = agents.KNOWN["codex"]
        lock = json.loads((agents.HERE / entry["package"] / "package-lock.json").read_text())["packages"]
        for platform, triple in agents.TRIPLES.items():
            key = "node_modules/@openai/codex-%s" % platform
            self.assertIn(key, lock)
            self.assertTrue(entry["codex_native"].format(platform=platform, triple=triple)
                            .startswith(key + "/vendor/%s/bin/" % triple))
        self.assertEqual(entry["codex_package"], "node_modules/@openai/codex")
        self.assertNotIn("codex_cli", entry)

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
                                "codex_native": CODEX_NATIVE}}

    def signed(self, claude, codex):
        agents._signed_in.clear()
        self.install_control(makes=[PROGRAM, CLAUDE.format(platform=PLATFORM), CODEX_PROGRAM],
                             claude=self.claude_text(claude), texts={CODEX_PROGRAM: self.codex_text(codex)})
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


class Chosen(Scratch):
    """Setup's answers decide which agents a start may choose."""

    def setUp(self):
        super().setUp()
        self.node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.table = {"claude": {"label": "Claude Code", "node": 22, "package": "agents/fake", "program": PROGRAM,
                                 "claude_code": CLAUDE},
                      "codex": {"label": "Codex", "node": 22, "package": "agents/fake", "program": PROGRAM,
                                "codex_native": CODEX_NATIVE}}
        self.install_control(makes=[PROGRAM, CLAUDE.format(platform=PLATFORM), CODEX_PROGRAM],
                             claude=self.claude_text(SIGNED_IN), texts={CODEX_PROGRAM: self.codex_text(CHATGPT)})

    def choose(self):
        return agents.choose(self.table, self.env, self.checkout, self.operator, self.root)

    def test_the_record_is_written_whole_and_private_and_read_back(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": False})
        path = self.operator / "agents" / "chosen.json"
        self.assertEqual(json.loads(path.read_text()), {"claude": True, "codex": False})
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": False})
        agents.write_chosen(self.operator, {"claude": False, "codex": True})
        self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True})
        self.assertEqual(sorted(p.name for p in (self.operator / "agents").iterdir()), ["chosen.json"])

    def test_no_record_or_an_odd_one_is_no_answers(self):
        self.assertIsNone(agents.chosen(self.operator))
        self.assertIsNone(agents.chosen(None))
        (self.operator / "agents").mkdir()
        for text in ("not json", "[]", '{"claude": true}', '{"claude": "y", "codex": false}'):
            (self.operator / "agents" / "chosen.json").write_text(text)
            self.assertIsNone(agents.chosen(self.operator), text)

    def test_only_an_agent_answered_yes_is_chosen_and_downloaded(self):
        agents.write_chosen(self.operator, {"claude": False, "codex": True})
        self.assertEqual(self.choose(), "codex")
        self.assertEqual(self.codex_runs(), ["login status"])
        self.assertEqual(self.claude_runs(), [])
        self.assertEqual(len(self.install_calls()), 1)
        agents.write_chosen(self.operator, {"claude": True, "codex": False})
        self.assertEqual(self.choose(), "claude")

    def test_an_agent_answered_no_is_never_installed_or_started_by_a_choice(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": False})
        agents._signed_in.clear()
        self.install_control(makes=[PROGRAM, CLAUDE.format(platform=PLATFORM)], claude=self.claude_text(SIGNED_OUT))
        with self.assertRaises(agents.AgentUnavailable) as refused:
            self.choose()
        self.assertEqual(str(refused.exception),
                         "Claude Code is not signed in on this machine. Sign in with a Claude plan: run claude auth login.")
        self.assertEqual(self.codex_runs(), [])
        self.assertEqual(len(self.install_calls()), 1)      # Claude Code's, none for Codex

    def test_with_no_record_both_are_tried_in_order(self):
        self.assertEqual(agents.unanswered(self.table), ["claude", "codex"])
        self.assertEqual(self.choose(), "claude")
        self.install_control(makes=[PROGRAM, CLAUDE.format(platform=PLATFORM), CODEX_PROGRAM],
                             claude=self.claude_text(SIGNED_OUT), texts={CODEX_PROGRAM: self.codex_text(CHATGPT)})
        shutil.rmtree(str(self.operator / "agents"))
        agents._signed_in.clear()
        self.assertEqual(self.choose(), "codex")

    def test_no_download_stays_in_the_way_of_a_record_with_no_agent_in_the_table(self):
        agents.write_chosen(self.operator, {"claude": False, "codex": True})
        del self.table["codex"]
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^this operator knows no agent it can choose$"):
            self.choose()


class Detect(Scratch):
    """A board set up before setup asked is told which agents its person uses, with no download."""

    def setUp(self):
        super().setUp()
        self.table = {"claude": {"label": "Claude Code", "node": 22, "package": "agents/fake", "program": PROGRAM,
                                 "claude_code": CLAUDE},
                      "codex": {"label": "Codex", "node": 22, "package": "agents/fake", "program": PROGRAM,
                                "codex_native": CODEX_NATIVE}}
        patch = mock.patch.object(agents, "PERSON_PLACES", ("~/.local/bin", str(self.dir / "brew")))
        patch.start()
        self.addCleanup(patch.stop)
        agents._signed_in.clear()

    def own(self, name, answer, place="~/.local/bin"):
        """The person's own program, at one of the places looked in."""
        folder = self.home / ".local/bin" if place.startswith("~") else Path(place)
        text = self.claude_text(answer) if name == "claude" else self.codex_text(answer)
        return executable(folder / name, text)

    def detect(self):
        return agents.detect(self.table, self.env, self.checkout, self.operator)

    def test_each_agent_is_told_by_the_persons_own_program_and_nothing_is_downloaded(self):
        self.own("claude", SIGNED_IN)
        self.own("codex", CODEX_SIGNED_OUT, str(self.dir / "brew"))
        self.assertEqual(self.detect(), {"claude": True, "codex": False})
        self.assertEqual(self.install_calls(), [])
        agents._signed_in.clear()
        self.own("claude", SIGNED_OUT)
        self.own("codex", CHATGPT, str(self.dir / "brew"))
        self.assertEqual(self.detect(), {"claude": False, "codex": True})
        self.assertEqual(self.install_calls(), [])

    def test_an_agent_with_no_program_anywhere_counts_as_not_used(self):
        self.own("claude", SIGNED_IN)
        self.assertEqual(self.detect(), {"claude": True, "codex": False})
        self.assertEqual(self.codex_runs(), [])

    def test_path_is_looked_in_first(self):
        self.env["PATH"] = str(self.path_dir)
        executable(self.path_dir / "claude", self.claude_text(SIGNED_IN))
        self.own("claude", SIGNED_OUT)
        self.assertEqual(self.detect(), {"claude": True, "codex": False})

    def test_our_own_copy_is_asked_when_it_is_installed(self):
        sha = hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()
        pin = self.operator / "agents" / "claude" / sha[:16]
        executable(pin / CLAUDE.format(platform=PLATFORM), self.claude_text(SIGNED_IN))
        (pin / PROGRAM).parent.mkdir(parents=True, exist_ok=True)
        (pin / PROGRAM).write_text("//")
        (pin / agents.STAMP).write_text(sha + "\n")
        self.own("claude", SIGNED_OUT)      # the person's own would say no: ours is the one asked
        self.assertEqual(self.detect(), {"claude": True, "codex": False})
        self.assertEqual(self.install_calls(), [])

    def test_neither_signed_in_or_neither_found_is_no_answers(self):
        self.assertIsNone(self.detect())
        self.own("claude", SIGNED_OUT)
        self.own("codex", CODEX_SIGNED_OUT)
        self.assertIsNone(self.detect())

    def test_a_sign_in_that_could_not_be_read_is_no_answers_yet(self):
        self.own("claude", SIGNED_IN)
        self.own("codex", {"err": "Error checking login status: broken\n", "code": 1})
        self.assertIsNone(self.detect())

    def test_a_board_has_used_agents_before_when_its_record_or_a_pin_folder_is_there(self):
        self.assertFalse(agents.used_before(self.operator))
        (self.operator / "agents" / "claude" / "0123456789abcdef").mkdir(parents=True)
        self.assertTrue(agents.used_before(self.operator))
        shutil.rmtree(str(self.operator / "agents"))
        (self.operator / "agents" / "claude" / "not-a-pin").mkdir(parents=True)
        self.assertFalse(agents.used_before(self.operator))
        (self.operator / "agents.json").write_text("{}")
        self.assertTrue(agents.used_before(self.operator))


class Command(Scratch):
    """agent_operator.py agents --claude y|n --codex y|n --folder DIR: what setup runs."""

    def setUp(self):
        super().setUp()
        self.install_control()
        entry = {"node": 22, "package": str(self.package), "program": PROGRAM}
        patch = mock.patch.object(agents, "KNOWN", {"claude": dict(entry, label="Claude Code"),
                                                    "codex": dict(entry, label="Codex")})
        patch.start()
        self.addCleanup(patch.stop)
        self.signed_in = {"claude": (True, None), "codex": (True, None)}
        self.asked = []
        stub = mock.patch.object(agents, "sign_in_of", self.sign_in_of)
        stub.start()
        self.addCleanup(stub.stop)

    def sign_in_of(self, name, entry, environ=None, base=None, folder=None):
        self.asked.append((name, folder))
        return self.signed_in[name]

    def run_command(self, *words):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = agent_operator.main(["agent_operator.py", "agents"] + list(words))
        return code, out.getvalue().splitlines()

    def test_both_yes_records_both_and_downloads_each_one_after_the_other(self):
        code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        self.assertEqual(code, 0)
        self.assertEqual(lines, ["Downloading Facilitator's copy of Claude Code.",
                                 "Facilitator's copy of Claude Code is ready.",
                                 "Downloading Facilitator's copy of Codex.",
                                 "Facilitator's copy of Codex is ready."])
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True})
        self.assertEqual([Path(c["cwd"]).parent.name for c in self.install_calls()], ["claude", "codex"])
        self.assertFalse(self.overlap)

    def test_a_no_is_recorded_and_never_downloaded(self):
        code, lines = self.run_command("--folder", str(self.operator), "--codex", "n", "--claude", "y")
        self.assertEqual((code, len(lines)), (0, 2))
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": False})
        self.assertEqual([Path(c["cwd"]).parent.name for c in self.install_calls()], ["claude"])

    def test_no_to_both_writes_nothing_and_exits_2(self):
        code, lines = self.run_command("--claude", "n", "--codex", "n", "--folder", str(self.operator))
        self.assertEqual((code, lines), (2, []))
        self.assertEqual(list(self.operator.iterdir()), [])
        self.assertEqual(self.install_calls(), [])

    def test_a_download_that_fails_exits_1_with_the_reason_and_keeps_the_answers(self):
        self.install_control(fail=True)
        code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        self.assertEqual(code, 1)
        self.assertEqual(lines, ["Downloading Facilitator's copy of Claude Code.",
                                 "\N{WARNING SIGN} Facilitator's copy of Claude Code could not be downloaded: @fake/acp could not be "
                                 "downloaded (the server said 404)."])
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True})     # the operator repairs it
        self.assertEqual(len(self.install_calls()), 1)      # it stopped at the first

    def test_an_agent_already_downloaded_is_not_downloaded_again(self):
        self.run_command("--claude", "y", "--codex", "n", "--folder", str(self.operator))
        code, lines = self.run_command("--claude", "y", "--codex", "n", "--folder", str(self.operator))
        self.assertEqual((code, lines), (0, ["Facilitator's copy of Claude Code is ready."]))
        self.assertEqual(len(self.install_calls()), 1)

    def test_a_yes_that_is_not_signed_in_stops_with_one_line_and_changes_nothing(self):
        self.signed_in["codex"] = (True, "Codex is not signed in on this machine. Sign in with ChatGPT: run codex login.")
        code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        self.assertEqual(code, 3)
        self.assertEqual(lines, ["\N{WARNING SIGN} Codex is not signed in on this machine. Sign in with ChatGPT: "
                                 "run codex login. Then run setup again."])
        self.assertEqual(list(self.operator.iterdir()), [])
        self.assertIsNone(agents.chosen(self.operator))
        self.assertEqual(self.install_calls(), [])

    def test_an_agent_with_no_program_to_ask_is_not_signed_in_and_each_such_yes_has_its_own_line(self):
        self.signed_in = {"claude": (False, None), "codex": (False, None)}
        code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        self.assertEqual((code, lines), (3, [
            "\N{WARNING SIGN} Claude Code is not signed in on this machine. Sign in to Claude Code, then run setup again.",
            "\N{WARNING SIGN} Codex is not signed in on this machine. Sign in to Codex, then run setup again."]))
        self.assertEqual(self.install_calls(), [])

    def test_only_the_agents_answered_yes_are_checked(self):
        self.signed_in["codex"] = (True, "Codex is not signed in on this machine. Sign in with ChatGPT: run codex login.")
        code, lines = self.run_command("--claude", "y", "--codex", "n", "--folder", str(self.operator))
        self.assertEqual(code, 0)
        self.assertEqual([name for name, _ in self.asked], ["claude"])
        self.assertEqual(self.asked[0][1], self.operator, "it asks our copy in this operator folder first")

    def test_words_that_are_not_these_are_usage_and_do_nothing(self):
        for words in ([], ["--claude", "y"], ["--claude", "yes", "--codex", "n", "--folder", "x"],
                      ["--claude", "y", "--claude", "n", "--codex", "n", "--folder", "x"],
                      ["--claude", "y", "--codex", "n", "--folder", "x", "extra"]):
            code, lines = self.run_command(*words)
            self.assertEqual((code, lines[:1]), (2, ["usage: agent_operator.py agents --claude y|n --codex y|n "
                                                    "--folder DIR"]), words)
        self.assertEqual(self.install_calls(), [])


class Leftovers(Scratch):
    def test_the_npm_cache_and_logs_old_installs_left_are_removed(self):
        node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.assertTrue(node)
        room = self.operator / "agents"
        for name in agents.OLD_NPM_FOLDERS:
            (room / name / "_cacache").mkdir(parents=True)
            (room / name / "_cacache" / "x").write_text("x")
        (room / "chosen.json").write_text("{}")
        agents.tidy("fake", self.table["fake"], self.operator, base=self.checkout)
        self.assertEqual(sorted(p.name for p in room.iterdir()), ["chosen.json"])
        agents.tidy("fake", self.table["fake"], self.operator, base=self.checkout)     # once: nothing more to remove


class Tidy(Scratch):
    """Two pins installed, the first by an agent that may still run from it."""

    def setUp(self):
        super().setUp()
        self.node = self.node_at("/opt/homebrew/opt/node@22/bin/node", "v22.22.2")
        self.install_control()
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
        self.install_control(claude=self.claude_text(API_KEY))      # installed, then refused
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 3}\n')
        with self.assertRaisesRegex(lanes.Refusal, r'^Claude Code is signed in with "api_key"'):
            self.lanes.start("work", "fake", "opus", "haiku", str(self.project), "Work")
        third = self.second.parent / hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()[:16]
        self.assertEqual(self.install_calls()[-1]["cwd"], str(third))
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
        self.install_control(claude=self.claude_text(API_KEY))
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
        self.assertEqual(self.install_calls()[0]["cwd"], str(self.pin_folder()))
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
        self.assertEqual(self.install_calls()[0]["cwd"], str(self.pin_folder()))
        self.assertIn("could not reload an agent (lane work): Claude Code is signed in", "\n".join(self.notes))


if __name__ == "__main__":
    unittest.main()
