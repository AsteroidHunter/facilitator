"""Where an agent's program comes from (app/agent_operator/agents.py): Node, the
pinned package and the sign-in, with fake programs in a scratch tree, so no
real Node, network or Claude Code is used; the download (fetch.py, tested in
test_operator_fetch.py) is stood in for by a fake that makes the files a real one
would.

  node      off an operator folder's own Node (the Mac's, a paired server's),
            the only Node is the one FACILITATOR_NODE names (tests and live
            runs): no place on
            the Mac is looked in, Homebrew's, nvm's and PATH's included; a Node
            too old, or one that does not say its version, is refused in a plain
            sentence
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
  older     while a new pin's copy downloads, or after its download failed, a start
            (new, picked up or brought back) runs on the newest older copy that is
            whole, with no download of its own, and the tidying keeps that copy
            until the new one is in; with no run set out for it, or no older copy,
            a start installs as before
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
  command   setup's agents command records the answers, downloads each chosen copy and only
            then checks the sign-in (words in Terminal, none in the app, exit 3 either way);
            the sign-in command gives the app each chosen agent's own copy to run, the clean
            environment to run it in and where each one's sign-in stands; its three more forms
            serve the board and Settings and take every agent, used or not: --states says where
            each stands and whether the board uses it (never an environment or a path), --agent
            gives one agent's line with no program while its copy is not downloaded and turns an
            agent not used on when it is signed in (and records nothing otherwise), and --download
            downloads that copy; each refuses a name that is not an agent
  kept      only a yes is kept for a minute: a refusal of any kind is asked again at the next call
  limit     each agent's entry names how its own plan-limit error is read (limit_error,
            for acp.plan_used_up) and the plan's name in words (plan)
  servers   the servers a network check after a dropped turn connects to: Claude Code's
            from its own settings files (a base URL adds one; a proxy or another
            provider leaves them unknown), any other entry's server as it is
  operator  a start the board wants and a reload both download into the
            operator's folder, and a refusal goes to the operator's log; nothing
            newer having come, the lane is not tried again

    python3 -B -m unittest tests/test_operator_agents.py -v
"""

import contextlib
import fcntl
import hashlib
import importlib.machinery
import importlib.util
import io
import json
import os
import plistlib
import re
import shutil
import socket
import ssl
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
        self.asked_for_counts = []      # for each fake download, whether the caller asked to be told the bytes
        patch = mock.patch.object(agents.fetch, "install_pin", side_effect=self.fake_install)
        patch.start()
        self.addCleanup(patch.stop)

    # -- the fakes
    def node_at(self, place, version):
        """A fake node at place (an absolute path, put under root), named in FACILITATOR_NODE."""
        node = fake_node(self.root / place.lstrip("/"), version)
        self.env["FACILITATOR_NODE"] = node
        return node

    def install_control(self, **control):
        """What the fake download does; by default it makes the program and a
        Claude Code that is signed in with a Claude plan."""
        control.setdefault("makes", [PROGRAM, CLAUDE.format(platform=PLATFORM)])
        control.setdefault("claude", self.claude_text(SIGNED_IN))
        self.control = control

    def install_calls(self):
        return self.calls

    def fake_install(self, source, target, machine=None, registry=None, stall=60, progress=None):
        """fetch.install_pin as the test's control says; "bytes" are the counts it tells progress, when asked to."""
        control = self.control
        target = Path(target)
        self.asked_for_counts.append(progress is not None)
        overlap = not FAKE_FETCH_BUSY.acquire(False)
        if overlap:
            self.overlap = True
        else:
            try:
                self.calls.append({"source": str(source), "cwd": str(target), "machine": machine,
                                   "registry": registry, "stall": stall,
                                   "files": sorted(p.name for p in target.iterdir())})
                time.sleep(control.get("sleep", 0))
            finally:
                FAKE_FETCH_BUSY.release()
        for brought in control.get("bytes", []):
            if progress is not None:
                progress(brought)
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
        args = {"table": self.table, "environ": self.env, "base": self.checkout, "folder": self.operator}
        args.update(given)
        return agents.launch("fake", **args)


class Node(Scratch):
    def test_no_place_on_the_mac_is_looked_in_only_the_named_node(self):
        self.assertFalse(hasattr(agents, "NODE_PLACES") or hasattr(agents, "NVM_NODE"))
        for place in ("/opt/homebrew/opt/node@22/bin/node", "/usr/local/opt/node@22/bin/node",
                      "/opt/homebrew/bin/node", "/usr/local/bin/node"):
            fake_node(self.root / place.lstrip("/"), "v22.3.0")
        fake_node(self.home / ".nvm/versions/node/v22.10.0/bin/node", "v22.10.0")
        fake_node(self.path_dir / "node", "v22.11.0")
        self.assertEqual(agents.node_places(self.env), [])
        self.assertEqual(agents.find_node(22, self.env), (None, []))
        named = fake_node(self.dir / "elsewhere" / "node", "v24.2.0")
        self.env["FACILITATOR_NODE"] = named
        self.assertEqual(agents.node_places(self.env), [named])
        self.assertEqual(agents.find_node(22, self.env)[0], named)

    def test_a_named_node_too_old_or_silent_is_passed_over(self):
        named = fake_node(self.dir / "elsewhere" / "node", "v20.0.0")
        self.env["FACILITATOR_NODE"] = named
        self.assertEqual(agents.find_node(22, self.env), (None, [(named, 20)]))
        executable(Path(named), "#!/bin/sh\nexit 3\n")
        self.assertEqual(agents.find_node(22, self.env), (None, [(named, None)]))

    def test_no_node_new_enough_is_refused_in_plain_words(self):
        with self.assertRaises(agents.AgentUnavailable) as refused:
            self.launch()
        self.assertEqual(str(refused.exception), "The fake agent needs Node 22 or newer, and no node is found where "
                                                 "FACILITATOR_NODE points.")
        self.assertEqual(refused.exception.kind, "node")
        self.node_at("/named/bin/node", "v20.11.1")
        with self.assertRaisesRegex(agents.AgentUnavailable,
                                    r"^The fake agent needs Node 22 or newer, and the node named in FACILITATOR_NODE "
                                    r"is Node 20\.$"):
            self.launch()


class Install(Scratch):
    def setUp(self):
        super().setUp()
        self.node = self.node_at("/named/bin/node", "v22.22.2")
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
                                            "folder": self.operator})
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

    def test_the_download_is_given_how_long_it_may_go_with_no_bytes(self):
        agents.install("fake", self.table["fake"], self.operator, self.checkout, stall=7)
        self.assertEqual(self.install_calls()[0]["stall"], 7)

    def test_the_download_is_given_the_modules_own_gap_when_none_is_named(self):
        agents.install("fake", self.table["fake"], self.operator, self.checkout)
        self.assertEqual(self.install_calls()[0]["stall"], agents.fetch.STALL_SECONDS)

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
        self.node = self.node_at("/named/bin/node", "v22.22.2")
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
        self.assertEqual(lock["packages"]["node_modules/@agentclientprotocol/claude-agent-acp"]["version"], "0.116.0")
        self.assertEqual(lock["packages"]["node_modules/@anthropic-ai/claude-agent-sdk"]["version"], "0.3.337")
        pinned = json.loads((agents.HERE / entry["package"] / "package.json").read_text())
        self.assertEqual(pinned["dependencies"], {"@agentclientprotocol/claude-agent-acp": "0.116.0"})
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
                         "API keys. Sign in with a Claude plan in Settings, under Agents.")

    def test_signed_out_is_refused(self):
        self.assertEqual(agents.read_sign_in(self.claude(SIGNED_OUT), self.env),
                         "Claude Code is not signed in on this machine. Sign in with a Claude plan "
                         "in Settings, under Agents.")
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

    def test_a_yes_is_kept_for_a_minute(self):
        program = self.claude(SIGNED_IN)
        self.assertIsNone(agents.read_sign_in(program, self.env))
        self.assertIsNone(agents.read_sign_in(program, self.env))
        self.assertEqual(len(self.claude_runs()), 1)
        with mock.patch.object(agents, "SIGN_IN_KEPT", 0):
            agents.read_sign_in(program, self.env)
        self.assertEqual(len(self.claude_runs()), 2)

    def test_a_refusal_is_asked_again_at_the_next_call(self):
        # not signed in, signed in another way, an API key and an answer not read are never kept: a
        # person who signs in right after one is believed at the next start
        for answer in (SIGNED_OUT, API_KEY, {"out": "Welcome!\n{", "code": 0}):
            program = self.claude(answer)
            runs = len(self.claude_runs())
            first = agents.read_sign_in(program, self.env)
            self.assertIsNotNone(first)
            self.assertEqual(agents.read_sign_in(program, self.env), first)
            self.assertEqual(len(self.claude_runs()), runs + 2, answer)
        program = self.claude(SIGNED_OUT)
        self.assertIsNotNone(agents.read_sign_in(program, self.env))
        Path(program).write_text(self.claude_text(SIGNED_IN))           # the person signs in
        self.assertIsNone(agents.read_sign_in(program, self.env))       # the next call sees it at once
        Path(program).write_text(self.claude_text(SIGNED_OUT))
        self.assertIsNone(agents.read_sign_in(program, self.env))       # and a yes is kept after that

    def test_a_yes_that_turns_into_a_refusal_after_the_minute_is_a_refusal(self):
        program = self.claude(SIGNED_IN)
        self.assertIsNone(agents.read_sign_in(program, self.env))
        Path(program).write_text(self.claude_text(SIGNED_OUT))
        with mock.patch.object(agents, "SIGN_IN_KEPT", 0):
            self.assertIsNotNone(agents.read_sign_in(program, self.env))
        self.assertIsNotNone(agents.read_sign_in(program, self.env))    # and that refusal is not kept

    def test_a_start_reads_the_sign_in_after_the_install_and_refuses_an_api_key(self):
        node = self.node_at("/named/bin/node", "v22.22.2")
        self.install_control(claude=self.claude_text(API_KEY))
        with self.assertRaisesRegex(agents.AgentUnavailable, r'^Claude Code is signed in with "api_key"'):
            self.launch()
        self.assertEqual(len(self.install_calls()), 1)
        self.assertEqual(self.claude_runs(), ["auth status --json"])

    def test_an_install_without_its_claude_code_is_refused(self):
        node = self.node_at("/named/bin/node", "v22.22.2")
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
                                                   "never uses API keys. Sign in with ChatGPT in Settings, under "
                                                   "Agents.")

    def test_another_way_of_signing_in_is_refused(self):
        self.assertEqual(self.read({"err": "Logged in using access token\n", "code": 0}),
                         'Codex is signed in another way ("access token"), not with ChatGPT. Sign in with ChatGPT '
                         "in Settings, under Agents.")

    def test_signed_out_and_a_chatgpt_line_with_a_failing_exit_are_refused(self):
        signed_out = ("Codex is not signed in on this machine. Sign in with ChatGPT in Settings, under "
                      "Agents.")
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

    def test_a_yes_is_kept_for_a_minute(self):
        program = self.codex(CHATGPT)
        self.assertIsNone(agents.read_codex_sign_in(program, self.env))
        self.assertIsNone(agents.read_codex_sign_in(program, self.env))
        self.assertEqual(len(self.codex_runs()), 1)
        with mock.patch.object(agents, "SIGN_IN_KEPT", 0):
            agents.read_codex_sign_in(program, self.env)
        self.assertEqual(len(self.codex_runs()), 2)

    def test_a_refusal_is_asked_again_at_the_next_call(self):
        for answer in (CODEX_SIGNED_OUT, CODEX_API_KEY, {"err": "Logged in using access token\n", "code": 0},
                       {"err": "Welcome!\n", "code": 0}):
            program = self.codex(answer)
            runs = len(self.codex_runs())
            first = agents.read_codex_sign_in(program, self.env)
            self.assertIsNotNone(first)
            self.assertEqual(agents.read_codex_sign_in(program, self.env), first)
            self.assertEqual(len(self.codex_runs()), runs + 2, answer)
        program = self.codex(CODEX_SIGNED_OUT)
        self.assertIsNotNone(agents.read_codex_sign_in(program, self.env))
        Path(program).write_text(self.codex_text(CHATGPT))              # the person signs in
        self.assertIsNone(agents.read_codex_sign_in(program, self.env))
        Path(program).write_text(self.codex_text(CODEX_SIGNED_OUT))
        self.assertIsNone(agents.read_codex_sign_in(program, self.env))     # a yes is kept after that

    def test_a_start_downloads_codex_reads_its_sign_in_and_names_its_program(self):
        node = self.node_at("/named/bin/node", "v22.22.2")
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
        self.node = self.node_at("/named/bin/node", "v22.22.2")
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
        return agents.choose(self.table, self.env, self.checkout, self.operator)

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
                         "- Claude Code is not signed in on this machine. Sign in with a Claude plan in Settings, under "
                         "Agents.\n"
                         "- Codex is signed in with an API key, not ChatGPT, and Facilitator never uses API keys. Sign in "
                         "with ChatGPT in Settings, under Agents.")
        self.assertEqual(refused.exception.kind, "sign-in")

    def test_no_node_for_either_is_one_reason_naming_both(self):
        shutil.rmtree(str(self.root / "named"))     # the named node is gone
        agents._signed_in.clear()
        with self.assertRaises(agents.AgentUnavailable) as refused:
            self.choose()
        self.assertEqual(str(refused.exception), "Claude Code and Codex need Node 22 or newer, and no node is found "
                                                 "where FACILITATOR_NODE points.")
        self.assertEqual(refused.exception.kind, "node")

    def test_a_start_that_names_no_agent_chooses(self):
        self.signed(SIGNED_OUT, CODEX_SIGNED_OUT)
        project = self.home / "work"
        project.mkdir()
        for entry in self.table.values():
            entry["package"] = str(self.package)
        mine = lanes.Lanes(self.operator, "http://127.0.0.1:1", self.dir / "agent.key", table=self.table,
                           home=str(self.home), environ=self.env)
        with self.assertRaisesRegex(lanes.Refusal, r"^Neither Claude Code nor Codex can start on this machine\. ") \
                as refused:
            mine.start("work", "", "", "", str(project), "Work")
        self.assertEqual(refused.exception.kind, "sign-in")
        self.assertIsNone(mine.record.get("work"))


class Chosen(Scratch):
    """Setup's answers decide which agents a start may choose."""

    def setUp(self):
        super().setUp()
        self.node = self.node_at("/named/bin/node", "v22.22.2")
        self.table = {"claude": {"label": "Claude Code", "node": 22, "package": "agents/fake", "program": PROGRAM,
                                 "claude_code": CLAUDE},
                      "codex": {"label": "Codex", "node": 22, "package": "agents/fake", "program": PROGRAM,
                                "codex_native": CODEX_NATIVE}}
        self.install_control(makes=[PROGRAM, CLAUDE.format(platform=PLATFORM), CODEX_PROGRAM],
                             claude=self.claude_text(SIGNED_IN), texts={CODEX_PROGRAM: self.codex_text(CHATGPT)})

    def choose(self):
        return agents.choose(self.table, self.env, self.checkout, self.operator)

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
                         "Claude Code is not signed in on this machine. Sign in with a Claude plan in Settings, "
                         "under Agents.")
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
        self.assertEqual(lines, ["Downloading Facilitator's copy of Claude Code",
                                 "Facilitator's copy of Claude Code is ready.",
                                 "Downloading Facilitator's copy of Codex",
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
        self.assertEqual(lines, ["Downloading Facilitator's copy of Claude Code",
                                 "\N{WARNING SIGN} Facilitator's copy of Claude Code could not be downloaded: @fake/acp could not be "
                                 "downloaded (the server said 404)."])
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True})     # the operator repairs it
        self.assertEqual(len(self.install_calls()), 1)      # it stopped at the first

    def test_an_agent_already_downloaded_is_not_downloaded_again(self):
        self.run_command("--claude", "y", "--codex", "n", "--folder", str(self.operator))
        code, lines = self.run_command("--claude", "y", "--codex", "n", "--folder", str(self.operator))
        self.assertEqual((code, lines), (0, ["Facilitator's copy of Claude Code is ready."]))
        self.assertEqual(len(self.install_calls()), 1)

    def test_the_answers_are_written_and_the_copies_downloaded_before_the_sign_in_is_checked(self):
        seen = []

        def asked(name, entry, environ=None, base=None, folder=None):
            seen.append((name, agents.chosen(folder), len(self.install_calls()), agents.installed(name, entry, folder=folder)
                         is not None))
            return (True, None)
        with mock.patch.object(agents, "sign_in_of", asked):
            code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        self.assertEqual(code, 0)
        # each check finds the answers recorded, both downloads done and its own copy there
        both = {"claude": True, "codex": True}
        self.assertEqual(seen, [("claude", both, 2, True), ("codex", both, 2, True)])

    def test_a_yes_that_is_not_signed_in_is_told_after_its_copy_is_downloaded_and_exits_3(self):
        self.signed_in["codex"] = (True, "Codex is not signed in on this machine. " + agents.CODEX_FIX)
        code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        self.assertEqual(code, 3)
        self.assertEqual(lines[-1], "\N{WARNING SIGN} Codex is not signed in on this machine. Sign in with ChatGPT: "
                                    "run codex login. Then run setup again.")
        self.assertEqual(lines[:-1], ["Downloading Facilitator's copy of Claude Code",
                                      "Facilitator's copy of Claude Code is ready.",
                                      "Downloading Facilitator's copy of Codex",
                                      "Facilitator's copy of Codex is ready."])
        # the answers and the copies stay: the person signs in and runs setup again
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True})
        self.assertEqual(len(self.install_calls()), 2)

    def test_an_agent_with_no_program_to_ask_is_not_signed_in_and_each_such_yes_has_its_own_line(self):
        self.signed_in = {"claude": (False, None), "codex": (False, None)}
        code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        self.assertEqual((code, lines[-2:]), (3, [
            "\N{WARNING SIGN} Claude Code is not signed in on this machine. Sign in to Claude Code, then run setup again.",
            "\N{WARNING SIGN} Codex is not signed in on this machine. Sign in to Codex, then run setup again."]))

    def test_in_the_apps_setup_window_a_yes_that_is_not_signed_in_prints_nothing_and_exits_3(self):
        self.signed_in = {"claude": (False, None),
                          "codex": (True, "Codex is not signed in on this machine. " + agents.CODEX_FIX)}
        with mock.patch.dict(os.environ, {"FACILITATOR_INSTALL_FROM_APP": "1"}):
            code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        # only the downloads are said; the app signs the person in itself
        self.assertEqual((code, lines), (3, ["Downloading Facilitator's copy of Claude Code",
                                             "Facilitator's copy of Claude Code is ready.",
                                             "Downloading Facilitator's copy of Codex",
                                             "Facilitator's copy of Codex is ready."]))
        self.assertFalse(any("Check again" in line or "signed in" in line for line in lines))
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True})
        self.assertEqual(len(self.install_calls()), 2)

    def test_in_the_apps_setup_window_every_agent_signed_in_exits_0(self):
        with mock.patch.dict(os.environ, {"FACILITATOR_INSTALL_FROM_APP": "1"}):
            code, lines = self.run_command("--claude", "y", "--codex", "y", "--folder", str(self.operator))
        self.assertEqual(code, 0)

    def test_only_the_agents_answered_yes_are_checked(self):
        self.signed_in["codex"] = (True, "Codex is not signed in on this machine. " + agents.CODEX_FIX)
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


class Terminal(io.StringIO):
    """A standard output that says it is a terminal."""

    def isatty(self):
        return True


class Gone(io.StringIO):
    """A standard output whose reader has gone."""

    def write(self, text):
        raise BrokenPipeError(32, "Broken pipe")


class DownloadCount(Scratch):
    """The count under a copy's "Downloading X" line (agent_operator.download_copy): how many megabytes
    have come down, in the words "45 of 188 MB" and, with no size, "45 MB so far". A terminal has the
    line drawn again in place; setup's installer, which asks for it, is sent a line for each new count;
    anything else gets the two lines it always got and is never asked for a size or a count."""

    WORDS = "Downloading Facilitator's copy of Claude Code"

    def setUp(self):
        super().setUp()
        self.install_control()
        self.entry = {"node": 22, "package": str(self.package), "program": PROGRAM, "label": "Claude Code"}
        self.size = mock.patch.object(agents, "download_size", return_value=188300000)
        self.sized = self.size.start()
        self.addCleanup(self.size.stop)

    def download(self, out, lines=False):
        """download_copy with out as its standard output, and setup's installer asking for lines or not."""
        with mock.patch.dict(os.environ):
            os.environ.pop("FACILITATOR_DOWNLOAD_LINES", None)
            if lines:
                os.environ["FACILITATOR_DOWNLOAD_LINES"] = "1"
            with contextlib.redirect_stdout(out):
                return agent_operator.download_copy("claude", self.entry, self.operator)

    def test_a_terminal_has_the_line_drawn_again_in_place_for_each_new_megabyte_and_the_plain_line_after(self):
        self.install_control(bytes=[1000, 999999, 1000000, 45000000, 45500000, 188300000])
        out = Terminal()
        self.assertEqual(self.download(out), 0)
        redraw = "\r\x1b[2K" + self.WORDS
        self.assertEqual(out.getvalue(), self.WORDS + redraw + ": 0 of 188 MB" + redraw + ": 1 of 188 MB"
                         + redraw + ": 45 of 188 MB" + redraw + ": 188 of 188 MB" + redraw + "\n"
                         + "Facilitator's copy of Claude Code is ready.\n")
        self.assertEqual(self.asked_for_counts, [True])

    def test_with_no_size_it_says_so_far(self):
        self.sized.return_value = None
        self.install_control(bytes=[2500000, 45999999])
        out = Terminal()
        self.assertEqual(self.download(out), 0)
        redraw = "\r\x1b[2K" + self.WORDS
        self.assertEqual(out.getvalue(), self.WORDS + redraw + ": 0 MB so far" + redraw + ": 2 MB so far"
                         + redraw + ": 45 MB so far" + redraw + "\n" + "Facilitator's copy of Claude Code is ready.\n")

    def test_a_size_that_cannot_be_looked_up_is_no_size_and_never_stops_the_download(self):
        self.sized.side_effect = OSError("no network")
        self.install_control(bytes=[3000000])
        out = Terminal()
        self.assertEqual(self.download(out), 0)
        self.assertIn(self.WORDS + ": 3 MB so far", out.getvalue())
        self.assertTrue(self.programs_exist())

    def programs_exist(self):
        return any((self.operator / "agents" / "claude").glob("*/" + PROGRAM))

    def test_setups_installer_is_sent_a_line_for_each_new_count_and_no_escape_codes(self):
        self.install_control(bytes=[1000000, 1500000, 2000000])
        out = io.StringIO()
        self.assertEqual(self.download(out, lines=True), 0)
        self.assertEqual(out.getvalue().splitlines(), [self.WORDS, self.WORDS + ": 0 of 188 MB", self.WORDS + ": 1 of 188 MB",
                                                       self.WORDS + ": 2 of 188 MB", "Facilitator's copy of Claude Code is ready."])
        self.assertNotIn("\x1b", out.getvalue())
        self.assertNotIn("\r", out.getvalue())

    def test_anywhere_else_it_is_the_two_lines_it_always_was_with_no_size_asked_for_and_no_count(self):
        self.install_control(bytes=[1000000, 50000000])
        out = io.StringIO()
        self.assertEqual(self.download(out), 0)
        self.assertEqual(out.getvalue(), self.WORDS + "\nFacilitator's copy of Claude Code is ready.\n")
        self.sized.assert_not_called()
        self.assertEqual(self.asked_for_counts, [False])

    def test_a_download_that_fails_leaves_the_plain_line_and_then_the_reason(self):
        self.install_control(bytes=[5000000], fail=True)
        out = Terminal()
        self.assertEqual(self.download(out), 1)
        redraw = "\r\x1b[2K" + self.WORDS
        self.assertEqual(out.getvalue(), self.WORDS + redraw + ": 0 of 188 MB" + redraw + ": 5 of 188 MB" + redraw + "\n"
                         + "\N{WARNING SIGN} Facilitator's copy of Claude Code could not be downloaded: "
                         "@fake/acp could not be downloaded (the server said 404).\n")

    def test_an_interrupted_download_still_ends_the_line(self):
        out = Terminal()
        with mock.patch.object(agents, "install", side_effect=KeyboardInterrupt):
            with self.assertRaises(KeyboardInterrupt):
                self.download(out)
        self.assertTrue(out.getvalue().endswith("\r\x1b[2K" + self.WORDS + "\n"), repr(out.getvalue()))

    def test_a_copy_that_is_there_already_is_ready_with_no_count(self):
        self.install_control()
        self.download(io.StringIO())
        out = Terminal()
        self.assertEqual(self.download(out), 0)
        self.assertEqual(out.getvalue(), "Facilitator's copy of Claude Code is ready.\n")

    def test_the_words_are_whole_megabytes_with_a_size_never_below_one(self):
        count = agent_operator.Count(self.WORDS, 3000, "lines")
        self.assertEqual(count.text(0), self.WORDS + ": 0 of 1 MB")
        self.assertEqual(count.text(3000), self.WORDS + ": 1 of 1 MB")
        count = agent_operator.Count(self.WORDS, 187600000, "lines")
        self.assertEqual(count.text(187599999), self.WORDS + ": 187 of 188 MB")
        self.assertEqual(count.text(187600000), self.WORDS + ": 188 of 188 MB")
        count = agent_operator.Count(self.WORDS, 187400000, "lines")
        self.assertEqual(count.text(187400000), self.WORDS + ": 187 of 187 MB")

    def test_a_copy_bigger_than_its_size_said_has_the_size_grow_with_the_count(self):
        # as the board's own tracker does (agents.Downloads.moved): more than it said is as much as it brought
        count = agent_operator.Count(self.WORDS, 100000000, "lines")
        self.assertEqual(count.text(99999999), self.WORDS + ": 99 of 100 MB")
        self.assertEqual(count.text(100000000), self.WORDS + ": 100 of 100 MB")
        self.assertEqual(count.text(100999999), self.WORDS + ": 100 of 100 MB")
        self.assertEqual(count.text(101000000), self.WORDS + ": 101 of 101 MB")
        self.assertEqual(count.text(144500000), self.WORDS + ": 144 of 144 MB")
        self.assertEqual(count.text(188300000), self.WORDS + ": 188 of 188 MB")
        # the size does not shrink again when the copy starts over from fewer bytes
        self.assertEqual(count.text(40000000), self.WORDS + ": 40 of 188 MB")
        count = agent_operator.Count(self.WORDS, 187600000, "lines")
        self.assertEqual(count.text(250000000), self.WORDS + ": 250 of 250 MB")

    def test_a_reader_that_has_gone_never_stops_the_download(self):
        count = agent_operator.Count(self.WORDS, 188000000, "lines")
        with contextlib.redirect_stdout(Gone()):
            count.moved(1000000)
            count.moved(2000000)
        self.assertEqual(count.shown, self.WORDS + ": 2 of 188 MB")


class Screen:
    """A plain terminal screen of `columns` cells, as a console keeps one: a line that is full goes on to the
    next row when the next character comes, and the codes a line drawn again in place uses are read: carriage
    return, new line, cursor up (ESC [ n A), erase the line (ESC [ 2 K) and erase from the cursor down (ESC [ J).
    A NUL is nothing, as it is to a Windows console from Windows 10's version 2004 on and to the app's xterm."""

    def __init__(self, columns):
        self.columns = columns
        self.rows = [[" "] * columns]
        self.row = self.col = 0
        self.waiting = False

    def row_at(self, index):
        while len(self.rows) <= index:
            self.rows.append([" "] * self.columns)

    def write(self, text):
        i = 0
        while i < len(text):
            char = text[i]
            code = re.match(r"\x1b\[(\d*)([AJK])", text[i:]) if char == "\x1b" else None
            if code:
                number, letter = code.group(1), code.group(2)
                if letter == "A":
                    self.row, self.waiting = max(0, self.row - int(number or 1)), False
                elif letter == "J":
                    self.rows[self.row][self.col:] = [" "] * (self.columns - self.col)
                    del self.rows[self.row + 1:]
                elif number == "2":
                    self.rows[self.row] = [" "] * self.columns
                i += len(code.group(0))
                continue
            i += 1
            if char == "\0":
                continue
            if char == "\r":
                self.col, self.waiting = 0, False
            elif char == "\n":
                self.row += 1
                self.row_at(self.row)
                self.col, self.waiting = 0, False
            else:
                if self.waiting:
                    self.row += 1
                    self.row_at(self.row)
                    self.col, self.waiting = 0, False
                self.rows[self.row][self.col] = char
                if self.col == self.columns - 1:
                    self.waiting = True
                else:
                    self.col += 1

    def lines(self):
        """The rows that hold anything, as text."""
        return ["".join(row).rstrip() for row in self.rows if "".join(row).strip()]


class OnScreen(io.StringIO):
    """A standard output that says it is a terminal and writes to a Screen, keeping the most rows it held at once."""

    def __init__(self, columns):
        super().__init__()
        self.screen = Screen(columns)
        self.most = 0

    def isatty(self):
        return True

    def write(self, text):
        self.screen.write(text)
        self.most = max(self.most, len(self.screen.lines()))
        return super().write(text)


class WindowsSys:
    """The sys of a program's own module with the platform said to be Windows, whose console is as wide as columns:
    the libraries (ssl, subprocess) keep their own sys, and the Screen stands for the console. build is the
    Windows build getwindowsversion tells (26100 is Windows 11's 24H2, 18363 Windows 10's 1909)."""

    def __init__(self, build=26100):
        self.build = build

    def getwindowsversion(self):
        return mock.Mock(build=self.build)

    def __getattr__(self, name):
        return "win32" if name == "platform" else getattr(sys, name)


def on_windows(module, columns, build=26100):
    stack = contextlib.ExitStack()
    stack.enter_context(mock.patch.object(module, "sys", WindowsSys(build)))
    stack.enter_context(mock.patch.object(shutil, "get_terminal_size", return_value=os.terminal_size((columns, 24))))
    return stack


class RedrawOnWindows(Scratch):
    """A line drawn again in place (the count under a copy's "Downloading X" line, the setup spinner) on a
    console that puts a line wider than itself on more rows, as Windows' does: the redraw goes up those
    rows first and clears below, so none of them is left behind. On the Mac the redraw is the
    carriage return and the erased line it always was."""

    WORDS = "Downloading Facilitator's copy of Claude Code"

    def setUp(self):
        super().setUp()
        self.install_control(bytes=[1000, 999999, 1000000, 45000000, 45500000, 120000000, 188300000])
        self.entry = {"node": 22, "package": str(self.package), "program": PROGRAM, "label": "Claude Code"}
        patch = mock.patch.object(agents, "download_size", return_value=188300000)
        patch.start()
        self.addCleanup(patch.stop)
        self.environ = mock.patch.dict(os.environ)
        self.environ.start()
        self.addCleanup(self.environ.stop)
        os.environ.pop("FACILITATOR_DOWNLOAD_LINES", None)

    def test_the_redraw_goes_up_the_rows_the_last_drawing_took_on_windows_and_is_the_erased_line_on_the_mac(self):
        with on_windows(agent_operator, 51):
            self.assertEqual(agent_operator.redraw_start(0), "\r\x1b[2K")
            self.assertEqual(agent_operator.redraw_start(51), "\r\x1b[2K")        # the cursor waits at the last cell
            self.assertEqual(agent_operator.redraw_start(52), "\r\x1b[1A\x1b[J")
            self.assertEqual(agent_operator.redraw_start(59), "\r\x1b[1A\x1b[J")
            self.assertEqual(agent_operator.redraw_start(102), "\r\x1b[1A\x1b[J")
            self.assertEqual(agent_operator.redraw_start(103), "\r\x1b[2A\x1b[J")
        self.assertNotEqual(sys.platform, "win32")
        self.assertEqual(agent_operator.redraw_start(59), "\r\x1b[2K")
        self.assertEqual(agent_operator.redraw_start(500), "\r\x1b[2K")

    def test_a_count_wider_than_the_console_never_leaves_a_row_behind(self):
        for columns in (20, 40, 51, 58, 59, 60, 100):
            shutil.rmtree(self.operator)        # a copy that is there already is no download
            self.operator.mkdir()
            with self.subTest(columns=columns), on_windows(agent_operator, columns):
                out = OnScreen(columns)
                with contextlib.redirect_stdout(out):
                    self.assertEqual(agent_operator.download_copy("claude", self.entry, self.operator), 0)
                widest = len(self.WORDS + ": 188 of 188 MB")
                self.assertEqual(out.most, max(-(-widest // columns), -(-len("Facilitator's copy of Claude Code is ready.") // columns)
                                               + -(-len(self.WORDS) // columns)))
                self.assertEqual("".join(out.screen.lines()).replace(" ", ""),
                                 (self.WORDS + "Facilitator's copy of Claude Code is ready.").replace(" ", ""))

    def test_on_the_mac_the_same_count_is_drawn_as_it_was_with_the_erased_line(self):
        out = OnScreen(51)
        with contextlib.redirect_stdout(out):
            self.assertEqual(agent_operator.download_copy("claude", self.entry, self.operator), 0)
        self.assertIn("\r\x1b[2K" + self.WORDS + ": 45 of 188 MB", out.getvalue())
        self.assertNotIn("A\x1b[J", out.getvalue())

    def load_cli(self):
        os.environ["FACILITATOR_LOG_DIR"] = str(self.dir / "logs")
        loader = importlib.machinery.SourceFileLoader("cli_under_test", str(HERE.parent / "facilitator"))
        spec = importlib.util.spec_from_loader(loader.name, loader)
        module = importlib.util.module_from_spec(spec)
        loader.exec_module(module)
        return module

    def spin(self, cli, out, labels):
        """A spinner drawing each label once, as its thread would, then stopped."""
        with contextlib.redirect_stdout(out):
            spinner = cli.Spinner(labels[0])
            for n, label in enumerate(labels):
                spinner.relabel(label)
                spinner.draw(n)
            spinner.thread = threading.Thread(target=lambda: None)
            spinner.thread.start()
            spinner.stop()

    def test_the_spinner_line_never_leaves_a_row_behind_on_windows(self):
        cli = self.load_cli()
        labels = [self.WORDS + ": %d of 188 MB" % megabytes for megabytes in (0, 1, 9, 10, 45, 99, 100, 188)]
        for columns in (20, 40, 51, 61, 62, 100):
            for in_app in (False, True):
                with self.subTest(columns=columns, in_app=in_app), on_windows(cli, columns), mock.patch.dict(os.environ):
                    os.environ.pop("FACILITATOR_INSTALL_FROM_APP", None)
                    if in_app:
                        os.environ["FACILITATOR_INSTALL_FROM_APP"] = "1"
                    out = OnScreen(columns)
                    self.spin(cli, out, labels)
                    widest = len("⠋ " + labels[-1])       # the space after it shows nothing
                    self.assertEqual(out.most, -(-widest // columns))
                    self.assertEqual(out.screen.lines(), [])

    def test_on_the_mac_the_spinner_line_is_drawn_as_it_was_and_the_app_gets_a_space_after_it(self):
        cli = self.load_cli()
        label = self.WORDS + ": 45 of 188 MB"
        with mock.patch.dict(os.environ):
            os.environ.pop("FACILITATOR_INSTALL_FROM_APP", None)
            out = OnScreen(80)
            self.spin(cli, out, [label])
            self.assertEqual(out.getvalue(), "\r\x1b[2K\u280b " + label + "\r\x1b[2K")
            os.environ["FACILITATOR_INSTALL_FROM_APP"] = "1"
            out = OnScreen(80)
            self.spin(cli, out, [label])
            self.assertEqual(out.getvalue(), "\r\x1b[2K\u280b " + label + " \r\x1b[2K")

    def drawn_in_the_app(self, cli, label, columns, *, windows, in_app=True, build=26100):
        """The bytes of the spinner drawing label once and being stopped, in a console of columns cells."""
        with mock.patch.dict(os.environ):
            os.environ.pop("FACILITATOR_INSTALL_FROM_APP", None)
            if in_app:
                os.environ["FACILITATOR_INSTALL_FROM_APP"] = "1"
            out = OnScreen(columns if columns > 0 else 80)        # the screen only carries the bytes
            if windows:
                with on_windows(cli, columns, build):
                    self.spin(cli, out, [label])
            else:
                with mock.patch.object(shutil, "get_terminal_size", return_value=os.terminal_size((columns, 24))):
                    self.spin(cli, out, [label])
            return out.getvalue()

    def test_on_windows_the_app_box_gets_a_nul_in_place_of_the_space_after_a_line_that_fills_its_row_exactly(self):
        # the setup page's word wrapper leaves out a space that ends a full row, so on a console that hands it the
        # program's own text the space would put the line on one row fewer than the redraw counts and the redraw
        # would go up one row too many and erase the setup text above the line. A NUL ends the held word as the
        # space does and takes no cell, so the line's last word is never the end of what the box is written
        cli = self.load_cli()
        for count in ("9", "45", "188"):        # setup's line at one, two and three digits
            label = self.WORDS + ": %s of 188 MB" % count
            line = "\u280b " + label
            for columns in range(20, 100):
                with self.subTest(count=count, columns=columns):
                    drawn = self.drawn_in_the_app(cli, label, columns, windows=True)
                    fills = len(line) % columns == 0
                    # the stop goes up the rows the line took: the space takes a cell, the NUL none
                    up = (len(line) + (0 if fills else 1) - 1) // columns
                    self.assertEqual(drawn, "\r\x1b[2K" + line + ("\0" if fills else " ")
                                     + ("\r\x1b[%dA\x1b[J" % up if up else "\r\x1b[2K"))
        label = self.WORDS + ": 45 of 188 MB"
        line = "\u280b " + label
        self.assertEqual(self.drawn_in_the_app(cli, label, len(line), windows=True), "\r\x1b[2K" + line + "\0\r\x1b[2K")

    def test_a_windows_console_older_than_version_2004_gets_no_nul_after_a_line_that_fills_its_row_exactly(self):
        # such a console put a NUL in a cell of its own, which would put the line on a row more than the redraw goes up
        cli = self.load_cli()
        label = self.WORDS + ": 45 of 188 MB"
        line = "\u280b " + label
        for build in (17763, 18363):
            with self.subTest(build=build):
                self.assertEqual(self.drawn_in_the_app(cli, label, len(line), windows=True, build=build),
                                 "\r\x1b[2K" + line + "\r\x1b[2K")
                self.assertEqual(self.drawn_in_the_app(cli, label, len(line) + 1, windows=True, build=build),
                                 "\r\x1b[2K" + line + " \r\x1b[2K")
        self.assertEqual(self.drawn_in_the_app(cli, label, len(line), windows=True, build=19041), "\r\x1b[2K" + line + "\0\r\x1b[2K")

    def test_at_the_widths_the_line_fills_exactly_the_text_above_stays_and_the_line_keeps_its_rows_on_windows(self):
        cli = self.load_cli()
        above = ["Setup's text 1.", "Setup's text 2."]
        labels = [self.WORDS] + [self.WORDS + ": %d of 188 MB" % megabytes for megabytes in (0, 9, 10, 99, 100, 188)]
        for columns in (20, 30, 31, 47, 60, 61, 62):       # the plain line fills 47; the counts 60, 61 and 62, or two rows of 30 or 31
            for build in (26100, 18363):
                with self.subTest(columns=columns, build=build), on_windows(cli, columns, build), mock.patch.dict(os.environ):
                    os.environ["FACILITATOR_INSTALL_FROM_APP"] = "1"
                    out = OnScreen(columns)
                    out.write("\r\n".join(above) + "\r\n")
                    with contextlib.redirect_stdout(out):
                        spinner = cli.Spinner(labels[0])
                        for n, label in enumerate(labels):
                            spinner.relabel(label)
                            spinner.draw(n)
                            line = "\u280b " + label
                            rows = -(-len(line) // columns)        # a space after it shares its last row
                            self.assertEqual(out.screen.lines()[:2], above, label)
                            self.assertEqual(len(out.screen.lines()), 2 + rows, label)
                        spinner.thread = threading.Thread(target=lambda: None)
                        spinner.thread.start()
                        spinner.stop()
                    self.assertEqual(out.screen.lines(), above)

    def test_the_app_box_keeps_its_space_on_the_mac_and_a_terminal_keeps_none_at_the_width_of_the_line(self):
        cli = self.load_cli()
        label = self.WORDS + ": 45 of 188 MB"
        line = "\u280b " + label
        columns = len(line)
        self.assertEqual(self.drawn_in_the_app(cli, label, columns, windows=False), "\r\x1b[2K" + line + " \r\x1b[2K")
        self.assertEqual(self.drawn_in_the_app(cli, label, columns, windows=False, in_app=False), "\r\x1b[2K" + line + "\r\x1b[2K")
        self.assertEqual(self.drawn_in_the_app(cli, label, columns, windows=True, in_app=False), "\r\x1b[2K" + line + "\r\x1b[2K")

    def test_a_console_whose_width_cannot_be_told_still_draws_the_spinner_on_windows(self):
        cli = self.load_cli()
        label = self.WORDS + ": 45 of 188 MB"
        line = "\u280b " + label
        for columns in (0, -1):
            with self.subTest(columns=columns):
                self.assertEqual(self.drawn_in_the_app(cli, label, columns, windows=True), "\r\x1b[2K" + line + " \r\x1b[2K")
        with mock.patch.dict(os.environ), mock.patch.object(os, "get_terminal_size", side_effect=OSError("no console")):
            os.environ.pop("COLUMNS", None)
            os.environ["FACILITATOR_INSTALL_FROM_APP"] = "1"
            out = OnScreen(80)
            with mock.patch.object(cli, "sys", WindowsSys()):
                self.spin(cli, out, [label])
            self.assertEqual(out.getvalue(), "\r\x1b[2K" + line + " \r\x1b[2K")


class SignInCommand(Scratch):
    """agent_operator.py sign-in --folder DIR: what the app's setup window runs to sign the person in,
    with stand-ins that answer as the real Claude Code and Codex do."""

    def setUp(self):
        super().setUp()
        entry = {"node": 22, "package": str(self.package), "program": PROGRAM}
        self.known = {"claude": dict(entry, label="Claude Code", claude_code=CLAUDE),
                      "codex": dict(entry, label="Codex", codex_native=CODEX_NATIVE)}
        patch = mock.patch.object(agents, "KNOWN", self.known)
        patch.start()
        self.addCleanup(patch.stop)
        self.install_control(makes=[PROGRAM, CLAUDE.format(platform=PLATFORM), CODEX_PROGRAM],
                             claude=self.claude_text(SIGNED_OUT), texts={CODEX_PROGRAM: self.codex_text(CODEX_SIGNED_OUT)})
        self.environ = {"HOME": str(self.home), "PATH": str(self.path_dir), "LANG": "C"}
        # the person's own program is looked for on this scratch PATH and in the scratch home only,
        # never in the places on this machine
        patch = mock.patch.object(agents, "PERSON_PLACES", ("~/.local/bin",))
        patch.start()
        self.addCleanup(patch.stop)

    def setup_for(self, **answers):
        """The answers recorded and the copies of the agents answered yes downloaded."""
        agents.write_chosen(self.operator, {"claude": answers.get("claude", True), "codex": answers.get("codex", True)})
        for name in agents.CHOICE:
            if answers.get(name, True):
                agents.install(name, self.known[name], self.operator)
        self.pin = self.operator / "agents" / "claude" / self.lock_sha()[:16]

    def lock_sha(self):
        return hashlib.sha256((self.package / "package-lock.json").read_bytes()).hexdigest()

    def programs(self):
        """The two copies, each in its own pin folder."""
        found = {}
        for name, entry in self.known.items():
            pin = self.operator / "agents" / name / self.lock_sha()[:16]
            found[name] = pin / (entry.get("claude_code") or entry["codex_native"]).format(
                platform=PLATFORM, triple=CODEX_TRIPLE)
        return found

    def says(self, claude=None, codex=None):
        """The stand-in copies answer a status as the control says (None leaves one as it was)."""
        programs = self.programs()
        if claude is not None and programs["claude"].exists():
            programs["claude"].write_text(self.claude_text(claude))
        if codex is not None and programs["codex"].exists():
            programs["codex"].write_text(self.codex_text(codex))
        agents._signed_in.clear()

    def run_command(self, *words, environ=None):
        out = io.StringIO()
        with mock.patch.dict(os.environ, environ if environ is not None else self.environ, clear=True):
            with contextlib.redirect_stdout(out):
                code = agent_operator.main(["agent_operator.py", "sign-in"] + list(words))
        return code, out.getvalue()

    def asked(self, **given):
        code, text = self.run_command("--folder", str(self.operator), **given)
        self.assertEqual(code, 0, text)
        return json.loads(text)

    def test_the_programs_are_facilitators_own_copies_and_their_words_are_those_that_sign_in(self):
        self.setup_for()
        said = self.asked()
        programs = self.programs()
        self.assertEqual([a["name"] for a in said["agents"]], ["claude", "codex"])
        self.assertEqual([a["label"] for a in said["agents"]], ["Claude Code", "Codex"])
        self.assertEqual(said["agents"][0]["argv"], [str(programs["claude"]), "auth", "login"])
        self.assertEqual(said["agents"][1]["argv"], [str(programs["codex"]), "login"])
        for a in said["agents"]:
            # inside the operator folder, never a program of the person's own on PATH
            self.assertTrue(a["argv"][0].startswith(str(self.operator / "agents")), a["argv"][0])
        self.assertEqual(self.claude_runs(), ["auth status --json"])
        self.assertEqual(self.codex_runs(), ["login status"])
        # it only reads: nothing was downloaded again and no sign-in was run
        self.assertEqual(len(self.install_calls()), 2)

    def test_a_person_own_claude_on_path_is_never_the_program(self):
        executable(self.path_dir / "claude", self.claude_text(SIGNED_IN))
        executable(self.path_dir / "codex", self.codex_text(CHATGPT))
        self.setup_for()
        for a in self.asked()["agents"]:
            self.assertNotEqual(os.path.dirname(a["argv"][0]), str(self.path_dir))
            self.assertEqual(a["state"], "signed-out")

    def test_only_the_agents_answered_yes_are_listed_and_their_copies_asked(self):
        self.setup_for(claude=False)
        said = self.asked()
        self.assertEqual([a["name"] for a in said["agents"]], ["codex"])
        self.assertEqual(self.claude_runs(), [])
        agents._signed_in.clear()
        shutil.rmtree(str(self.operator / "agents"))
        self.setup_for(codex=False)
        self.assertEqual([a["name"] for a in self.asked()["agents"]], ["claude"])

    def test_claude_code_is_told_to_sign_in_before_codex_whatever_the_order_of_the_record(self):
        self.setup_for()
        agents.write_chosen(self.operator, {"codex": True, "claude": True})
        self.assertEqual([a["name"] for a in self.asked()["agents"]], ["claude", "codex"])

    def test_each_state_is_the_operators_own_read_of_the_copy(self):
        self.setup_for()
        cases = [
            # (what Claude Code says, what Codex says, the two states)
            (SIGNED_IN, CHATGPT, ("ok", "ok")),
            (SIGNED_OUT, CODEX_SIGNED_OUT, ("signed-out", "signed-out")),
            ({"out": "", "code": 1}, {"err": "", "code": 1}, ("signed-out", "signed-out")),
            (API_KEY, CODEX_API_KEY, ("other-way", "api-key")),
            ({"out": json.dumps({"loggedIn": True, "authMethod": "console"}), "code": 0},
             {"err": "Logged in using access token\n", "code": 0}, ("other-way", "other-way")),
            ({"out": json.dumps({"loggedIn": True, "apiProvider": "firstParty"}), "code": 0},
             {"err": "Welcome!\n", "code": 0}, ("other-way", "unread")),
            ({"out": "Welcome!\n{", "code": 0}, {"err": "Error checking login status: broken\n", "code": 1},
             ("unread", "unread")),
        ]
        for claude, codex, want in cases:
            self.says(claude, codex)
            got = tuple(a["state"] for a in self.asked()["agents"])
            self.assertEqual(got, want, (claude, codex))

    def test_every_sentence_the_readers_give_is_sorted_to_its_state(self):
        # each refusal the two readers can give, by the stand-in that makes it
        self.setup_for()
        programs = self.programs()
        seen = {}
        for claude, codex in [(SIGNED_OUT, CODEX_SIGNED_OUT), (API_KEY, CODEX_API_KEY),
                              ({"out": "x", "code": 0}, {"err": "Logged in using access token\n", "code": 0}),
                              (SIGNED_IN, CHATGPT)]:
            self.says(claude, codex)
            seen[agents.sign_in_state(agents.read_sign_in(programs["claude"], self.environ))] = True
            seen[agents.sign_in_state(agents.read_codex_sign_in(programs["codex"], self.environ))] = True
        self.assertEqual(set(seen), {"ok", "signed-out", "other-way", "unread", "api-key"})
        # the reader that cannot ask at all, and the one that gets no answer in time
        for reader in (agents.read_sign_in, agents.read_codex_sign_in):
            self.assertEqual(agents.sign_in_state(reader(str(self.dir / "not-there"), self.environ)), "unread")
        programs["claude"].write_text(self.claude_text(SIGNED_IN, sleep=10))
        programs["codex"].write_text(self.codex_text(CHATGPT, sleep=10))
        agents._signed_in.clear()
        self.assertEqual(agents.sign_in_state(agents.read_sign_in(programs["claude"], self.environ, seconds=1)), "unread")
        self.assertEqual(agents.sign_in_state(agents.read_codex_sign_in(programs["codex"], self.environ, seconds=1)), "unread")
        for fixed, state in [(agents.CLAUDE_SIGNED_OUT, "signed-out"), (agents.CODEX_SIGNED_OUT, "signed-out"),
                             (agents.CODEX_API_KEY, "api-key"), (agents.CLAUDE_OTHER_WAY, "other-way"),
                             (agents.CODEX_OTHER_WAY, "other-way"), (agents.CLAUDE_UNREAD, "unread"),
                             (agents.CODEX_UNREAD, "unread")]:
            self.assertEqual(agents.sign_in_state(fixed + " and the rest"), state, fixed)
        # a sentence nobody knows is never taken for a sign-in
        self.assertEqual(agents.sign_in_state("Something else."), "unread")
        self.assertEqual(agents.sign_in_state(None), "ok")

    def test_the_words_the_readers_give_are_those_the_states_are_read_from(self):
        self.assertEqual(agents.sign_in_state("Claude Code is not signed in on this machine. " + agents.CLAUDE_FIX), "signed-out")
        self.assertEqual(agents.sign_in_state("Codex is signed in with an API key, not ChatGPT, and Facilitator never "
                                              "uses API keys. " + agents.CODEX_FIX), "api-key")
        self.assertEqual(agents.sign_in_state('Codex is signed in another way ("access token"), not with ChatGPT. '
                                              + agents.CODEX_FIX), "other-way")
        self.assertEqual(agents.sign_in_state('Claude Code is signed in with "api_key", not a Claude plan, and '
                                              "Facilitator never uses API keys. " + agents.CLAUDE_FIX), "other-way")
        self.assertEqual(agents.sign_in_state("Claude Code's sign-in could not be read: it did not answer within 20 "
                                              "seconds."), "unread")
        self.assertEqual(agents.sign_in_state("Codex's sign-in could not be read: its answer was not one it gives."),
                         "unread")

    def test_the_environment_is_the_operators_clean_one_and_nothing_else(self):
        self.setup_for()
        loud = dict(self.environ, ANTHROPIC_API_KEY="sk-never", CLAUDE_CONFIG_DIR="/elsewhere", FACILITATOR_APP_PYTHON="/py",
                    FACILITATOR_INSTALL_FROM_APP="1", OPENAI_API_KEY="sk-never", CLAUDE_CODE_ENTRYPOINT="cli",
                    USER="somebody", LOGNAME="somebody", SHELL="/bin/zsh", TMPDIR="/var/t")
        for codex_home in (None, "/the/codex/home"):
            environ = dict(loud, CODEX_HOME=codex_home) if codex_home else loud
            code, text = self.run_command("--folder", str(self.operator), environ=environ)
            self.assertEqual(code, 0, text)
            env = json.loads(text)["env"]
            self.assertTrue(set(env) <= set(acp.KEEP), sorted(env))
            self.assertEqual(env, {name: environ[name] for name in acp.KEEP if name in environ})
            for name in ("ANTHROPIC_API_KEY", "CLAUDE_CONFIG_DIR", "FACILITATOR_APP_PYTHON", "FACILITATOR_INSTALL_FROM_APP",
                         "OPENAI_API_KEY", "CLAUDE_CODE_ENTRYPOINT"):
                self.assertNotIn(name, env)
            self.assertEqual(env.get("CODEX_HOME"), codex_home)
            self.assertEqual(env["HOME"], str(self.home))

    def test_the_reads_are_made_in_that_same_environment(self):
        self.setup_for()
        seen = self.dir / "seen-codex.json"
        self.programs()["codex"].write_text(self.codex_text(CHATGPT, env=str(seen)))
        agents._signed_in.clear()
        self.run_command("--folder", str(self.operator), environ=dict(self.environ, CODEX_HOME="/h", ANTHROPIC_API_KEY="k"))
        got = json.loads(seen.read_text())
        self.assertEqual(got.get("CODEX_HOME"), "/h")
        self.assertNotIn("ANTHROPIC_API_KEY", got)

    def test_no_answers_recorded_is_one_line_and_exit_1(self):
        code, text = self.run_command("--folder", str(self.operator))
        self.assertEqual((code, text.count("\n")), (1, 1))
        self.assertEqual(text, "Setup has not recorded which of Claude Code and Codex you use.\n")

    def test_a_chosen_copy_that_is_not_downloaded_is_one_line_and_exit_1(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": False})
        code, text = self.run_command("--folder", str(self.operator))
        self.assertEqual((code, text), (1, "Facilitator's copy of Claude Code is not downloaded.\n"))
        self.setup_for(codex=False)
        self.programs()["claude"].unlink()
        code, text = self.run_command("--folder", str(self.operator))
        self.assertEqual(code, 1)
        self.assertEqual(text.count("\n"), 1)

    def test_words_that_are_not_these_are_usage_and_nothing_is_run(self):
        for words in ([], ["--folder"], ["--folder", ""], ["--folder", "x", "y"], ["x", "y"],
                      ["--folder", "x", "--without"], ["--folder", "x", "--without", "gemini"],
                      ["--without", "claude", "--folder", "x"]):
            code, text = self.run_command(*words)
            self.assertEqual((code, text), (2, "usage: agent_operator.py sign-in --folder DIR [--without claude|codex]\n"), words)
        self.assertEqual((self.claude_runs(), self.codex_runs()), ([], []))

    def test_going_on_without_an_agent_records_a_no_for_it_and_lists_the_one_left(self):
        self.setup_for()
        code, text = self.run_command("--folder", str(self.operator), "--without", "claude")
        self.assertEqual(code, 0, text)
        self.assertEqual([a["name"] for a in json.loads(text)["agents"]], ["codex"])
        self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True})
        # a later plain ask lists only the one answered yes, and does not read the other
        agents._signed_in.clear()
        runs = len(self.claude_runs())
        self.assertEqual([a["name"] for a in self.asked()["agents"]], ["codex"])
        self.assertEqual(len(self.claude_runs()), runs)

    def test_the_only_agent_left_cannot_be_gone_without_and_nothing_is_written(self):
        self.setup_for(claude=False)
        code, text = self.run_command("--folder", str(self.operator), "--without", "codex")
        self.assertEqual((code, text), (1, "Facilitator needs one of Claude Code and Codex to go on.\n"))
        self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True})
        # nor one that was answered no already
        code, text = self.run_command("--folder", str(self.operator), "--without", "claude")
        self.assertEqual((code, text), (1, "Facilitator needs one of Claude Code and Codex to go on.\n"))
        self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True})

    def test_it_changes_nothing_in_the_operator_folder(self):
        self.setup_for()
        before = sorted(str(p.relative_to(self.operator)) for p in self.operator.rglob("*"))
        self.asked()
        self.assertEqual(sorted(str(p.relative_to(self.operator)) for p in self.operator.rglob("*")), before)

    # -- --states: where every agent stands and whether the board uses it, for the board's Settings

    def states(self, *tail, environ=None):
        code, text = self.run_command("--folder", str(self.operator), "--states", *tail, environ=environ)
        self.assertEqual(code, 0, text)
        self.assertEqual(text.count("\n"), 1, text)        # one line of JSON
        return json.loads(text), text

    def tree(self):
        return sorted(str(p.relative_to(self.operator)) for p in self.operator.rglob("*"))

    def test_states_with_no_record_lists_both_with_claude_code_first(self):
        said, _ = self.states()
        self.assertEqual(said, {"agents": [{"name": "claude", "label": "Claude Code", "state": "signed-out", "used": True},
                                           {"name": "codex", "label": "Codex", "state": "signed-out", "used": True}]})
        # a table in the other order is still told in the order of agents.CHOICE
        with mock.patch.object(agents, "KNOWN", {"codex": self.known["codex"], "claude": self.known["claude"]}):
            self.assertEqual([a["name"] for a in self.states()[0]["agents"]], ["claude", "codex"])
        # a record that lists them the other way round, too
        agents.write_chosen(self.operator, {"codex": True, "claude": True})
        self.assertEqual([a["name"] for a in self.states()[0]["agents"]], ["claude", "codex"])

    def test_states_list_every_agent_and_say_which_the_board_uses(self):
        agents.write_chosen(self.operator, {"claude": False, "codex": True})
        said, _ = self.states()
        self.assertEqual([(a["name"], a["used"]) for a in said["agents"]], [("claude", False), ("codex", True)])
        agents.write_chosen(self.operator, {"claude": True, "codex": False})
        self.assertEqual([(a["name"], a["used"]) for a in self.states()[0]["agents"]],
                         [("claude", True), ("codex", False)])
        agents.write_chosen(self.operator, {"claude": True, "codex": True})
        self.assertEqual([a["used"] for a in self.states()[0]["agents"]], [True, True])
        # with no record both are used, as the board takes it
        (self.operator / "agents" / agents.CHOSEN_FILE).unlink()
        self.assertEqual([a["used"] for a in self.states()[0]["agents"]], [True, True])

    def test_an_agent_the_board_does_not_use_is_read_like_any_other(self):
        # a copy of it, or the person's own program, gives its state; only "used" tells them apart
        self.setup_for(claude=False)
        self.says(codex=CODEX_SIGNED_OUT)
        executable(self.path_dir / "claude", self.claude_text(SIGNED_IN))
        said, _ = self.states()
        self.assertEqual([(a["name"], a["state"], a["used"]) for a in said["agents"]],
                         [("claude", "ok", False), ("codex", "signed-out", True)])
        self.assertEqual(self.claude_runs(), ["auth status --json"])

    def test_each_state_is_that_of_the_copy_as_the_real_programs_answer(self):
        self.setup_for()
        cases = [(SIGNED_IN, CHATGPT, ("ok", "ok")),
                 (SIGNED_OUT, CODEX_SIGNED_OUT, ("signed-out", "signed-out")),
                 (API_KEY, CODEX_API_KEY, ("other-way", "api-key")),
                 ({"out": json.dumps({"loggedIn": True, "authMethod": "console"}), "code": 0},
                  {"err": "Logged in using access token\n", "code": 0}, ("other-way", "other-way")),
                 ({"out": "Welcome!\n{", "code": 0}, {"err": "Error checking login status: broken\n", "code": 1},
                  ("unread", "unread"))]
        for claude, codex, want in cases:
            self.says(claude, codex)
            said, _ = self.states()
            self.assertEqual(tuple(a["state"] for a in said["agents"]), want, (claude, codex))
        self.assertEqual(set(said["agents"][0]), {"name", "label", "state", "used"})

    def test_states_without_a_copy_are_those_of_the_persons_own_program(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": True})
        executable(self.path_dir / "claude", self.claude_text(SIGNED_IN))
        executable(self.path_dir / "codex", self.codex_text(CODEX_API_KEY))
        self.assertEqual([a["state"] for a in self.states()[0]["agents"]], ["ok", "api-key"])
        self.assertEqual((self.claude_runs(), self.codex_runs()), (["auth status --json"], ["login status"]))
        # one in the scratch home's own place is found as well
        (self.path_dir / "claude").unlink()
        executable(self.home / ".local" / "bin" / "claude", self.claude_text(SIGNED_OUT))
        self.assertEqual([a["state"] for a in self.states()[0]["agents"]], ["signed-out", "api-key"])
        self.assertEqual(self.install_calls(), [])          # nothing is downloaded to tell the state

    def test_a_copy_is_asked_before_the_persons_own_program(self):
        self.setup_for()
        executable(self.path_dir / "claude", self.claude_text(SIGNED_IN))
        executable(self.path_dir / "codex", self.codex_text(CHATGPT))
        self.assertEqual([a["state"] for a in self.states()[0]["agents"]], ["signed-out", "signed-out"])

    def test_states_with_neither_a_copy_nor_a_program_are_signed_out(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": True})
        said, _ = self.states()
        self.assertEqual([a["state"] for a in said["agents"]], ["signed-out", "signed-out"])
        self.assertEqual((self.claude_runs(), self.codex_runs()), ([], []))

    def test_states_never_print_an_environment_or_a_program(self):
        self.setup_for()
        loud = dict(self.environ, ANTHROPIC_API_KEY="sk-never", CODEX_HOME="/the/codex/home", USER="somebody")
        said, text = self.states(environ=loud)
        self.assertEqual(set(said), {"agents"})
        for entry in said["agents"]:
            self.assertEqual(set(entry), {"name", "label", "state", "used"})
        for private in ("env", "argv", "program", str(self.operator), str(self.dir), str(self.home), "sk-never",
                        "/the/codex/home", "somebody", "agents/claude", "agents/codex"):
            self.assertNotIn(private, text)

    def test_states_change_nothing_in_the_operator_folder(self):
        self.setup_for()
        before = self.tree()
        self.states()
        self.assertEqual(self.tree(), before)
        # nor does it record a choice of its own when there is none
        shutil.rmtree(str(self.operator / "agents"))
        self.states()
        self.assertEqual(self.tree(), [])

    # -- --agent NAME: what Settings runs to sign in to one agent

    def one(self, name, environ=None):
        code, text = self.run_command("--folder", str(self.operator), "--agent", name, environ=environ)
        self.assertEqual(code, 0, text)
        self.assertEqual(text.count("\n"), 1, text)
        return json.loads(text)

    def test_agent_gives_setups_line_for_that_one_agent(self):
        self.setup_for()
        said = self.one("codex")
        programs = self.programs()
        self.assertEqual(set(said), {"env", "agents"})
        self.assertEqual(said["agents"], [{"name": "codex", "label": "Codex", "argv": [str(programs["codex"]), "login"],
                                           "state": "signed-out", "used": True}])
        self.assertEqual(self.claude_runs(), [])            # the other agent is not asked
        self.says(SIGNED_IN, CHATGPT)
        said = self.one("claude")
        self.assertEqual(said["agents"], [{"name": "claude", "label": "Claude Code",
                                           "argv": [str(programs["claude"]), "auth", "login"], "state": "ok",
                                           "used": True}])
        # the environment is the operator's clean one, as setup's line has it
        loud = dict(self.environ, ANTHROPIC_API_KEY="sk-never", CODEX_HOME="/h")
        env = self.one("claude", environ=loud)["env"]
        self.assertEqual(env, {name: loud[name] for name in acp.KEEP if name in loud})
        self.assertNotIn("ANTHROPIC_API_KEY", env)

    def test_agent_has_no_program_while_its_copy_is_not_downloaded(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": True})
        said = self.one("claude")
        self.assertEqual(said["agents"], [{"name": "claude", "label": "Claude Code", "argv": None, "state": "signed-out",
                                           "used": True}])
        self.assertIn("HOME", said["env"])
        # the state is that of the person's own program then, as --states says it
        executable(self.path_dir / "claude", self.claude_text(SIGNED_IN))
        self.assertEqual(self.one("claude")["agents"][0], {"name": "claude", "label": "Claude Code", "argv": None,
                                                             "state": "ok", "used": True})
        self.assertEqual(self.install_calls(), [])          # asking never downloads

    def test_agent_with_no_record_is_asked_of_both_and_records_nothing(self):
        self.assertEqual(self.one("codex")["agents"][0]["argv"], None)
        executable(self.path_dir / "codex", self.codex_text(CHATGPT))
        self.assertEqual(self.one("codex")["agents"][0]["state"], "ok")
        self.assertIsNone(agents.chosen(self.operator))     # both were used already: nothing to add
        self.assertFalse((self.operator / "agents" / agents.CHOSEN_FILE).exists())

    def test_agent_refuses_a_name_that_is_not_an_agent_and_asks_nothing(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": False})
        for name in ("gemini", "", "claude --states", "x" * 100):
            code, text = self.run_command("--folder", str(self.operator), "--agent", name)
            self.assertEqual(code, 1, name)
            self.assertEqual(text.count("\n"), 1, name)
            self.assertTrue(text.startswith("Facilitator does not know an agent named "), text)
            self.assertLess(len(text), 100)
        code, text = self.run_command("--folder", str(self.operator), "--agent", "gemini")
        self.assertEqual((code, text), (1, 'Facilitator does not know an agent named "gemini".\n'))
        self.assertEqual((self.claude_runs(), self.codex_runs()), ([], []))
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": False})

    def test_agent_on_an_unused_agent_that_is_signed_in_turns_it_on_before_it_prints(self):
        self.setup_for(claude=False)
        agents.install("claude", self.known["claude"], self.operator)      # a copy came before the sign-in
        self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True})
        self.says(SIGNED_IN, CODEX_SIGNED_OUT)
        said = self.one("claude")
        self.assertEqual(said["agents"], [{"name": "claude", "label": "Claude Code",
                                           "argv": [str(self.programs()["claude"]), "auth", "login"],
                                           "state": "ok", "used": True}])
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True})
        self.assertEqual(stat.S_IMODE((self.operator / "agents" / agents.CHOSEN_FILE).stat().st_mode), 0o600)
        # and the board's read then says it is used
        self.assertEqual([a["used"] for a in self.states()[0]["agents"]], [True, True])

    def test_agent_turns_an_unused_agent_on_by_the_persons_own_program_too(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": False})
        executable(self.path_dir / "codex", self.codex_text(CHATGPT))
        said = self.one("codex")
        self.assertEqual(said["agents"], [{"name": "codex", "label": "Codex", "argv": None, "state": "ok", "used": True}])
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True})

    def test_agent_records_nothing_for_an_unused_agent_that_is_not_signed_in(self):
        self.setup_for(claude=False)
        agents.install("claude", self.known["claude"], self.operator)
        before = self.tree()
        refused = [(SIGNED_OUT, "signed-out"), (API_KEY, "other-way"),
                   ({"out": json.dumps({"loggedIn": True, "authMethod": "console"}), "code": 0}, "other-way"),
                   ({"out": "Welcome!\n{", "code": 0}, "unread")]
        for answer, state in refused:
            self.says(answer, None)
            said = self.one("claude")
            self.assertEqual((said["agents"][0]["state"], said["agents"][0]["used"]), (state, False), answer)
            self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True}, answer)
        self.assertEqual(self.tree(), before)
        # no copy and no program of the person's own is signed-out, and nothing either
        shutil.rmtree(str(self.operator / "agents" / "claude"))
        said = self.one("claude")
        self.assertEqual((said["agents"][0]["argv"], said["agents"][0]["state"], said["agents"][0]["used"]),
                         (None, "signed-out", False))
        self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True})

    def test_agent_changes_nothing_for_an_agent_that_is_used_already(self):
        self.setup_for()
        self.says(SIGNED_IN, CHATGPT)
        before = (self.operator / "agents" / agents.CHOSEN_FILE).read_bytes()
        self.assertEqual([self.one(n)["agents"][0]["used"] for n in agents.CHOICE], [True, True])
        self.assertEqual((self.operator / "agents" / agents.CHOSEN_FILE).read_bytes(), before)

    def test_a_record_that_cannot_be_written_stops_the_turning_on_with_one_line(self):
        self.setup_for(claude=False)
        agents.install("claude", self.known["claude"], self.operator)
        self.says(SIGNED_IN, None)
        with mock.patch.object(agents, "write_chosen", side_effect=PermissionError(13, "Permission denied")):
            code, text = self.run_command("--folder", str(self.operator), "--agent", "claude")
        self.assertEqual((code, text), (1, "Could not record the answer: Permission denied.\n"))
        self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True})

    # -- --download NAME: Facilitator's copy of one agent, in the box

    def test_download_prints_setups_two_lines_and_the_copy_is_there_afterwards(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": True})
        code, text = self.run_command("--folder", str(self.operator), "--download", "codex")
        self.assertEqual((code, text), (0, "Downloading Facilitator's copy of Codex\nFacilitator's copy of Codex is ready.\n"))
        self.assertEqual([Path(c["cwd"]).parent.name for c in self.install_calls()], ["codex"])
        self.assertTrue(self.programs()["codex"].is_file())
        self.assertFalse(self.programs()["claude"].exists())
        # the next --agent finds a program to run
        self.assertEqual(self.one("codex")["agents"][0]["argv"], [str(self.programs()["codex"]), "login"])
        # a copy that is there is not downloaded again
        code, text = self.run_command("--folder", str(self.operator), "--download", "codex")
        self.assertEqual((code, text), (0, "Facilitator's copy of Codex is ready.\n"))
        self.assertEqual(len(self.install_calls()), 1)

    def test_a_download_that_fails_prints_its_warning_and_exits_1(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": True})
        self.install_control(fail=True)
        code, text = self.run_command("--folder", str(self.operator), "--download", "claude")
        self.assertEqual(code, 1)
        self.assertEqual(text.splitlines(), ["Downloading Facilitator's copy of Claude Code",
                                             "\N{WARNING SIGN} Facilitator's copy of Claude Code could not be downloaded: "
                                             "@fake/acp could not be downloaded (the server said 404)."])
        self.assertFalse(self.programs()["claude"].exists())
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True})

    def test_download_works_for_an_agent_the_board_does_not_use_and_records_nothing(self):
        agents.write_chosen(self.operator, {"claude": False, "codex": True})
        code, text = self.run_command("--folder", str(self.operator), "--download", "claude")
        self.assertEqual((code, text), (0, "Downloading Facilitator's copy of Claude Code\n"
                                           "Facilitator's copy of Claude Code is ready.\n"))
        self.assertTrue(self.programs()["claude"].is_file())
        self.assertEqual([Path(c["cwd"]).parent.name for c in self.install_calls()], ["claude"])
        self.assertEqual(agents.chosen(self.operator), {"claude": False, "codex": True})   # only a sign-in turns it on

    def test_download_refuses_a_name_that_is_not_an_agent_and_downloads_nothing(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": True})
        code, text = self.run_command("--folder", str(self.operator), "--download", "gemini")
        self.assertEqual((code, text), (1, 'Facilitator does not know an agent named "gemini".\n'))
        self.assertEqual(self.install_calls(), [])

    def test_the_new_forms_with_other_words_are_usage_and_nothing_is_run(self):
        for words in (["--folder", "x", "--states", "y"], ["--folder", "x", "--agent"], ["--folder", "x", "--download"],
                      ["--states", "--folder", "x"], ["--folder", "", "--states"], ["--folder", "x", "--agent", "claude", "y"],
                      ["--folder", "x", "--states", "--agent"]):
            code, text = self.run_command(*words)
            self.assertEqual((code, text), (2, "usage: agent_operator.py sign-in --folder DIR [--without claude|codex]\n"), words)
        self.assertEqual((self.claude_runs(), self.codex_runs(), self.install_calls()), ([], [], []))


class Leftovers(Scratch):
    def test_the_npm_cache_and_logs_old_installs_left_are_removed(self):
        node = self.node_at("/named/bin/node", "v22.22.2")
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
        self.node = self.node_at("/named/bin/node", "v22.22.2")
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

    def moved_on(self):
        """The pin moves again (a pull): the folder its copy is to be installed in, which no download made yet."""
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3, "pin": 3}\n')
        return agents.pin_folder("fake", self.operator, agents.lock_sha256(self.package))

    def test_the_older_copy_is_the_newest_one_that_is_whole_and_only_when_asked_for(self):
        third = self.moved_on()
        entry = self.table["fake"]
        look = dict(name="fake", entry=entry, base=self.checkout, folder=self.operator)
        self.assertIsNone(agents.installed(**look))
        self.assertEqual(agents.installed(older=True, **look), self.second)
        os.utime(str(self.second / agents.STAMP), (1000, 1000))      # the first was installed after the second
        os.utime(str(self.first / agents.STAMP), (2000, 2000))
        self.assertEqual(agents.installed(older=True, **look), self.first)
        # never one that is not whole: a stamp that is not its own pin's, none, or no program
        for broken in ("stamp-of-another-pin", "no-stamp", "no-program"):
            self.first.joinpath("x").mkdir(exist_ok=True)
            if broken == "stamp-of-another-pin":
                (self.first / agents.STAMP).write_text("f" * 64 + "\n")
            elif broken == "no-stamp":
                (self.first / agents.STAMP).unlink()
            else:
                (self.first / agents.STAMP).write_text(self.first.name + "0" * 48 + "\n")
                (self.first / PROGRAM).unlink()
            self.assertEqual(agents.installed(older=True, **look), self.second, broken)
        (self.second / agents.STAMP).unlink()
        self.assertIsNone(agents.installed(older=True, **look))
        # the new copy, once it is there, is the one found
        agents.install("fake", entry, self.operator, self.checkout)
        self.assertEqual(agents.installed(older=True, **look), third)

    def test_a_start_runs_on_the_older_copy_while_the_new_one_downloads_and_after_it_fails(self):
        third = self.moved_on()
        installs = len(self.install_calls())
        self.lanes.downloads.start(["fake"], quiet=["fake"])           # the run the operator set out: quiet
        mine = self.running_from(None, launched=False)
        began = time.monotonic()
        self.lanes._await_copies("fake")       # a start does not wait for it
        self.assertLess(time.monotonic() - began, 0.4)
        # while it downloads
        mine._launch(self.table)
        self.assertEqual(mine.program_folder, str(self.second))
        self.lanes.downloads.begin("fake")
        mine._launch(self.table)
        self.assertEqual(mine.program_folder, str(self.second))
        # after it failed
        self.lanes.downloads.failed("fake", "network")
        self.lanes.downloads.end()
        mine._launch(self.table)
        self.assertEqual(mine.program_folder, str(self.second))
        with mock.patch.object(agents, "launch_from", return_value=([], {}, None)) as launch:    # choose passes it on
            agents.choose({"claude": self.table["fake"], "codex": self.table["fake"]}, self.env, self.checkout,
                          self.operator, older=["claude"])
            self.assertEqual([(c.args[0], c.kwargs["older"]) for c in launch.call_args_list], [("claude", True)])
            launch.reset_mock()
            agents.choose({"claude": self.table["fake"], "codex": self.table["fake"]}, self.env, self.checkout,
                          self.operator)
            self.assertEqual([(c.args[0], c.kwargs["older"]) for c in launch.call_args_list], [("claude", False)])
        self.assertEqual(len(self.install_calls()), installs, "a start downloaded the new copy itself")
        self.assertFalse(third.exists())
        # and the tidying after it keeps that copy, though no agent is recorded as running from it
        self.lanes.tidy()
        self.assertTrue((self.second / PROGRAM).is_file())
        self.assertFalse(self.first.exists())       # the one before it is no use
        # once the new copy is ready, a start uses it
        agents.install("fake", self.table["fake"], self.operator, self.checkout)
        mine._launch(self.table)
        self.assertEqual(mine.program_folder, str(third))
        self.lanes.tidy()
        self.assertFalse(self.second.exists(), "the older copy was kept after the new one was in")

    def test_without_a_run_for_it_a_start_installs_the_new_copy_as_before(self):
        third = self.moved_on()
        installs = len(self.install_calls())
        mine = self.running_from(None, launched=False)
        mine._launch(self.table)        # no run of finish_installs set out the copy: nothing is stood in for
        self.assertEqual(mine.program_folder, str(third))
        self.assertEqual(len(self.install_calls()), installs + 1)

    def test_with_no_older_copy_a_start_installs_even_when_it_may_use_one(self):
        third = self.moved_on()
        shutil.rmtree(str(self.first))
        shutil.rmtree(str(self.second))
        installs = len(self.install_calls())
        _, _, where = agents.launch_from("fake", self.table, self.env, self.checkout, self.operator, older=True)
        self.assertEqual(where, third)
        self.assertEqual(len(self.install_calls()), installs + 1)

    def test_a_start_that_installs_a_new_pin_leaves_a_running_agents_folder_alone(self):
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
        self.node = self.node_at("/named/bin/node", "v22.22.2")
        self.install_control(claude=self.claude_text(API_KEY))
        self.project = self.home / "work"
        self.project.mkdir()
        self.notes = []
        # the agents table resolves the package against the real checkout unless told; this
        # lanes object is given a table whose package path is absolute, inside the scratch checkout
        self.table["fake"]["package"] = str(self.package)
        self.lanes = lanes.Lanes(self.operator, "http://127.0.0.1:1", self.dir / "agent.key", table=self.table,
                                 home=str(self.home), environ=self.env, note=self.notes.append)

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
                      "and Facilitator never uses API keys. Sign in with a Claude plan in Settings, under Agents.",
                      notes)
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


class PlanWords(unittest.TestCase):
    """Guard: the table names, for each agent, how its plan-limit error is read and what its plan is called."""

    def test_each_agent_names_the_reader_of_its_plan_limit_error_and_its_plan(self):
        self.assertEqual((agents.KNOWN["claude"]["limit_error"], agents.KNOWN["claude"]["plan"]), ("claude", "Claude"))
        self.assertEqual((agents.KNOWN["codex"]["limit_error"], agents.KNOWN["codex"]["plan"]), ("codex", "ChatGPT"))

    def test_the_reader_an_entry_names_is_one_plan_used_up_knows(self):
        for name, entry in agents.KNOWN.items():
            if "limit_error" not in entry:
                continue    # an agent with none never says its plan ran out (Gemini, until its recorded messages are in)
            with self.subTest(agent=name):
                kind = entry["limit_error"]
                self.assertIn(kind, ("claude", "codex"))
                # an error of that agent's own gives a used-up plan, read by the entry's own word
                said = "Internal error: You've hit your limit" if kind == "claude" else "Internal error"
                data = {"codexErrorInfo": "usageLimitExceeded"} if kind == "codex" else None
                self.assertTrue(acp.plan_used_up(kind, acp.AcpError("refused", code=-32603, data=data, said=said)))

    def test_the_plan_words_are_those_the_crash_replies_use(self):
        # server.py's CRASH_WHY says "your Claude plan's usage limit is reached" and "your ChatGPT plan's ..."
        source = (HERE.parent / "server.py").read_text()
        for name in agents.KNOWN:
            if "plan" in agents.KNOWN[name]:
                self.assertIn("your %s plan's usage limit is reached" % agents.KNOWN[name]["plan"], source)



class OwnServers(unittest.TestCase):
    """The servers the check that the network is back connects to (own_servers): Claude Code's is taken from its
    own settings files, and a proxy or another provider in any of them leaves it unknown, so a turn that failed on
    a dropped network never waits on a server the agent does not use."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-servers-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        self.home, self.project, self.managed = self.dir / "home", self.dir / "repo" / "project", self.dir / "managed"
        for folder in (self.home, self.project, self.managed):
            folder.mkdir(parents=True)
        (self.dir / "repo" / ".git").mkdir()
        for name, value in (("CLAUDE_MANAGED", (str(self.managed),)), ("CLAUDE_PROFILES", str(self.dir / "profiles"))):
            patch = mock.patch.object(agents, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.env = {"HOME": str(self.home), "USER": "someone"}

    def settings(self, path, env):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"model": "opus", "env": env}))

    def servers(self, entry=None):
        return agents.own_servers(agents.KNOWN["claude"] if entry is None else entry, self.env, self.project)

    def codex(self, text=None, home=None):
        folder = Path(home) if home else self.home / ".codex"
        if text is not None:
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "config.toml").write_text(text)
        return agents.own_servers(agents.KNOWN["codex"], self.env, self.project)

    def test_codex_with_no_config_uses_chatgpt(self):
        self.assertEqual(self.codex(), (("chatgpt.com", 443),))
        self.assertEqual(self.codex('model = "gpt-6"\n[tui]\nmodel_provider = "x"\n'), (("chatgpt.com", 443),))

    def test_codex_openai_base_url_gives_that_host_only(self):
        self.assertEqual(self.codex('openai_base_url = "https://gw.example:8443/v1"  # mine\n'),
                         (("gw.example", 8443),))
        self.assertEqual(self.codex('model_provider = "openai"\nopenai_base_url = \'http://localhost\'\n'),
                         (("localhost", 80),))
        self.assertEqual(self.codex('openai_base_url = "not an address"\n'), ())
        # Codex treats an empty openai_base_url as unset
        self.assertEqual(self.codex('openai_base_url = ""\n'), (("chatgpt.com", 443),))

    def test_codex_another_provider_or_a_profile_leaves_it_unknown(self):
        gateway = 'model_provider = "proxy"\n\n[model_providers.proxy]\nname = "Gateway"\nbase_url = "https://gw.example/v1"\n'
        for text in ('model_provider = "amazon-bedrock"\n', 'model_provider = "proxy"\n', 'profile = "work"\n', gateway):
            with self.subTest(text=text):
                self.assertEqual(self.codex(text), ())
        # a provider table's base_url is never taken for openai's own address
        self.assertEqual(self.codex('[model_providers.openai]\nbase_url = "https://gw.example/v1"\n'),
                         (("chatgpt.com", 443),))

    def test_codex_ignores_a_projects_config_and_honours_codex_home(self):
        (self.project / ".codex").mkdir()
        (self.project / ".codex" / "config.toml").write_text('model_provider = "proxy"\n')
        self.assertEqual(self.codex(), (("chatgpt.com", 443),))
        elsewhere = self.dir / "elsewhere"
        self.env["CODEX_HOME"] = str(elsewhere)
        self.assertEqual(self.codex('openai_base_url = "https://other.example/v1"\n', elsewhere),
                         (("other.example", 443),))

    def test_codex_config_that_cannot_be_read_gives_the_default(self):
        folder = self.home / ".codex"
        (folder / "config.toml").mkdir(parents=True)
        self.assertEqual(self.codex(), (("chatgpt.com", 443),))

    def test_claude_code_with_no_settings_of_its_own_uses_anthropics_server(self):
        self.assertEqual(self.servers(), (("api.anthropic.com", 443),))
        self.settings(self.home / ".claude" / "settings.json", {"ANTHROPIC_MODEL": "x", "NO_PROXY": "localhost",
                                                                "CLAUDE_CODE_USE_POWERSHELL_TOOL": "1"})
        (self.project / ".claude").mkdir()
        (self.project / ".claude" / "settings.local.json").write_text("{not json")
        self.assertEqual(self.servers(), (("api.anthropic.com", 443),))

    def test_a_base_url_in_any_settings_file_is_a_server_too(self):
        self.settings(self.project / ".claude" / "settings.json", {"ANTHROPIC_BASE_URL": "https://gw.example:8443/v1"})
        self.settings(self.dir / "repo" / ".claude" / "settings.local.json",
                      {"ANTHROPIC_BASE_URL": "http://localhost"})
        self.assertEqual(self.servers(), (("api.anthropic.com", 443), ("gw.example", 8443), ("localhost", 80)))

    def test_a_proxy_another_provider_or_an_address_with_no_server_leaves_it_unknown(self):
        for where, env in ((self.home / ".claude" / "settings.json", {"HTTPS_PROXY": "http://proxy:3128"}),
                           (self.project / ".claude" / "settings.local.json", {"https_proxy": "http://proxy:3128"}),
                           (self.managed / "managed-settings.json", {"CLAUDE_CODE_USE_BEDROCK": "1"}),
                           (self.managed / "managed-settings.d" / "10-route.json", {"CLAUDE_CODE_USE_VERTEX": True}),
                           (self.project / ".claude" / "settings.json", {"ANTHROPIC_BASE_URL": "not an address"})):
            with self.subTest(where=where.name, env=env):
                self.settings(where, env)
                self.assertEqual(self.servers(), ())
                where.unlink()
        self.assertEqual(self.servers(), (("api.anthropic.com", 443),))

    def test_a_macs_configuration_profile_counts_as_managed_settings(self):
        profile = self.dir / "profiles" / "someone" / agents.CLAUDE_PROFILE
        profile.parent.mkdir(parents=True)
        profile.write_bytes(plistlib.dumps({"env": {"HTTPS_PROXY": "http://proxy:3128"}}))
        self.assertEqual(self.servers(), ())

    def test_a_worktree_reads_the_local_settings_of_its_main_checkout(self):
        main, tree = self.dir / "main", self.dir / "tree"
        (main / ".git" / "worktrees" / "tree").mkdir(parents=True)
        tree.mkdir()
        (tree / ".git").write_text("gitdir: %s\n" % (main / ".git" / "worktrees" / "tree"))
        self.settings(main / ".claude" / "settings.local.json", {"HTTP_PROXY": "http://proxy:3128"})
        self.assertEqual(agents.own_servers(agents.KNOWN["claude"], self.env, tree), ())

    def test_an_entry_that_reads_no_settings_keeps_its_server_and_one_with_none_has_none(self):
        self.settings(self.home / ".claude" / "settings.json", {"HTTPS_PROXY": "http://proxy:3128"})
        self.assertEqual(self.servers({"server": ("chatgpt.com", 443)}), (("chatgpt.com", 443),))
        self.assertEqual(self.servers({"label": "no server"}), ())


class Reachable(unittest.TestCase):
    """The network check (lanes.reachable): a name that is found, a connection that opens, and an answer to the
    opening of a TLS handshake. Any answer counts, a close, a reset, a refusal to speak TLS, a handshake that is
    done; only no answer at all, or no connection, is a link that carries nothing."""

    def setUp(self):
        quick = mock.patch.object(lanes, "ANSWER_TRY", 1)
        quick.start()
        self.addCleanup(quick.stop)

    def listener(self, serve):
        """A listener on a port of this machine that hands each connection it accepts to serve(conn), on a thread of
        its own, until the test ends. serve None: it listens and never accepts. The port."""
        server = socket.socket()
        server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        server.bind(("127.0.0.1", 0))
        server.listen(5)
        server.settimeout(0.2)
        done = threading.Event()
        held = []

        def run():
            while not done.is_set():
                if serve is None:
                    done.wait(0.2)
                    continue
                try:
                    conn, _ = server.accept()
                except socket.timeout:
                    continue
                except OSError:
                    break
                held.append(conn)
                try:
                    serve(conn)
                except OSError:
                    pass

        thread = threading.Thread(target=run, daemon=True)
        thread.start()

        def stop():
            done.set()
            thread.join(2)
            for conn in held:
                conn.close()
            server.close()
        self.addCleanup(stop)
        return server.getsockname()[1]

    def test_a_port_nothing_listens_on_is_not_reachable(self):
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        self.assertFalse(lanes.reachable(("127.0.0.1", port)))

    def test_connections_that_open_but_get_no_answer_are_not_reachable(self):
        for name, serve in (("never accepts", None), ("accepts and never answers", lambda conn: None)):
            with self.subTest(name):
                port = self.listener(serve)
                began = time.monotonic()
                self.assertFalse(lanes.reachable(("127.0.0.1", port)))
                self.assertLess(time.monotonic() - began, lanes.ANSWER_TRY + 1.5)

    def test_a_server_that_closes_each_connection_at_once_is_reachable(self):
        port = self.listener(lambda conn: conn.close())
        self.assertTrue(lanes.reachable(("127.0.0.1", port)))

    def test_a_server_that_speaks_no_tls_is_reachable(self):
        def answer(conn):
            conn.settimeout(2)
            conn.recv(4096)
            conn.sendall(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            conn.close()
        port = self.listener(answer)
        self.assertTrue(lanes.reachable(("127.0.0.1", port)))

    def test_a_tls_server_is_reachable_with_a_certificate_this_python_does_not_know(self):
        try:
            from cryptography import x509
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import ec
            from cryptography.x509.oid import NameOID
            import datetime
        except ImportError:
            self.skipTest("cryptography is not installed")
        folder = Path(tempfile.mkdtemp(prefix="operator-reachable-")).resolve()
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        key = ec.generate_private_key(ec.SECP256R1())
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
        now = datetime.datetime.now(datetime.timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(days=1))
                .not_valid_after(now + datetime.timedelta(days=1)).sign(key, hashes.SHA256()))
        (folder / "cert.pem").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        (folder / "key.pem").write_bytes(key.private_bytes(serialization.Encoding.PEM,
                                                           serialization.PrivateFormat.PKCS8,
                                                           serialization.NoEncryption()))
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(str(folder / "cert.pem"), str(folder / "key.pem"))
        shaken = []

        def answer(conn):
            conn.settimeout(3)
            try:
                context.wrap_socket(conn, server_side=True).close()
                shaken.append(True)
            except OSError:
                shaken.append(False)
        port = self.listener(answer)
        self.assertTrue(lanes.reachable(("127.0.0.1", port)))
        end = time.monotonic() + 3
        while not shaken and time.monotonic() < end:
            time.sleep(0.05)
        self.assertEqual(shaken, [True], "the server did not finish the handshake")


if __name__ == "__main__":
    unittest.main()
