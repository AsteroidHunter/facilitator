"""The explanation of a step that waits for an OK (app/agent_operator/explain.py) honors the
person's own Claude Code settings, run through Facilitator's real pinned Claude Code against
made-up settings files, a made-up Messages API on a local port and a local proxy that logs
and refuses every other connection, so nothing leaves the machine.

The bug: the call was started with `--setting-sources project`, so the person's
~/.claude/settings.json was never read, and a switch set there (DISABLE_TELEMETRY,
DISABLE_ERROR_REPORTING, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, in its env block) did not
apply to the call, which sent usage metrics and error reports to Anthropic all the same.
Facilitator's own Claude agents read the user settings, so for them the switches applied.

  privacy      with the three switches in the user settings' env block the call reaches only the
               made-up API: no other connection is attempted
  control      with no switch the same call does reach out (a connection to api.anthropic.com
               is attempted and refused), so the check above can see what it checks for
  sign-in      an API key in the settings' env block is still refused by the sign-in check
  kept out     hooks, an MCP server, CLAUDE.md, the model, and the permission rules of the user
               settings do not come along: no hook or server runs, the request names Claude
               Haiku 5.5 and no tool, and none of the person's CLAUDE.md is in it

Skipped when Facilitator's pinned Claude Code is not installed in this checkout's data folder;
FACILITATOR_TEST_CLAUDE_CODE names a Claude Code program to use instead.

    python3 -B -m unittest tests/test_operator_explain_settings.py -v
"""

import http.server
import json
import os
import shutil
import socketserver
import stat
import sys
import tempfile
import threading
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agents  # noqa: E402
import explain  # noqa: E402

STEP = {"tool": "Bash", "command": "rm -rf ~/Downloads/old-tests", "name": "Clean up test files",
        "reason": "Destructive action", "cut": False}
FOLDER = "/Users/someone/project"
SAID = "Deletes a folder of old test files."
CLAUDE_MD_WORDS = "Always answer in the voice of a pirate captain named Ahab Marker."
KEY = "made-up-value-not-a-key"
SWITCHES = {"DISABLE_TELEMETRY": "1", "DISABLE_ERROR_REPORTING": "1", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"}


def pinned_claude():
    """Facilitator's own pinned Claude Code program for this checkout, or None."""
    given = os.environ.get("FACILITATOR_TEST_CLAUDE_CODE")
    if given:
        return given if os.access(given, os.X_OK) else None
    entry = agents.KNOWN["claude"]
    where = agents.installed("claude", entry, {}, folder=HERE.parent.parent / "data" / "operator", older=True)
    program = agents.claude_code(entry, where) if where is not None else None
    return str(program) if program is not None else None


def reply(model):
    """A streamed Messages API answer of one line of text."""
    events = [
        ("message_start", {"type": "message_start", "message": {
            "id": "msg_made_up", "type": "message", "role": "assistant", "model": model, "content": [],
            "stop_reason": None, "stop_sequence": None, "usage": {"input_tokens": 3, "output_tokens": 1}}}),
        ("content_block_start", {"type": "content_block_start", "index": 0,
                                 "content_block": {"type": "text", "text": ""}}),
        ("content_block_delta", {"type": "content_block_delta", "index": 0,
                                 "delta": {"type": "text_delta", "text": SAID}}),
        ("content_block_stop", {"type": "content_block_stop", "index": 0}),
        ("message_delta", {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence": None},
                           "usage": {"output_tokens": 9}}),
        ("message_stop", {"type": "message_stop"}),
    ]
    return "".join("event: %s\ndata: %s\n\n" % (name, json.dumps(data)) for name, data in events).encode()


class Threaded(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class Services:
    """A made-up Messages API and a proxy that logs and refuses, on local ports."""

    def __init__(self):
        self.requests = []      # (method, path, body text) the API received
        self.attempts = []      # the targets the proxy was asked to reach
        services = self

        class Api(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                size = int(self.headers.get("content-length") or 0)
                body = self.rfile.read(size).decode("utf-8", "replace") if size else ""
                services.requests.append((self.command, self.path, body))
                try:
                    model = json.loads(body).get("model", "unknown")
                except (ValueError, AttributeError):
                    model = "unknown"
                if "/v1/messages" not in self.path:
                    self.send_response(200)
                    self.send_header("content-type", "application/json")
                    self.end_headers()
                    self.wfile.write(b"{}")
                    return
                self.send_response(200)
                self.send_header("content-type", "text/event-stream")
                self.end_headers()
                self.wfile.write(reply(model))

            def do_GET(self):
                services.requests.append((self.command, self.path, ""))
                self.send_response(404)
                self.end_headers()

        class Proxy(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_CONNECT(self):
                services.attempts.append(self.path)
                self.send_response(403)
                self.end_headers()

            def _plain(self):
                services.attempts.append(self.path)
                self.send_response(403)
                self.end_headers()

            do_GET = do_POST = do_PUT = do_HEAD = _plain

        self.api = Threaded(("127.0.0.1", 0), Api)
        self.proxy = Threaded(("127.0.0.1", 0), Proxy)
        for server in (self.api, self.proxy):
            threading.Thread(target=server.serve_forever, daemon=True).start()

    def stop(self):
        for server in (self.api, self.proxy):
            server.shutdown()
            server.server_close()

    def messages(self):
        return [request for request in self.requests if request[0] == "POST" and "/v1/messages" in request[1]]


class Real(unittest.TestCase):
    def setUp(self):
        self.real = pinned_claude()
        if self.real is None:
            self.skipTest("Facilitator's pinned Claude Code is not installed here")
        self.root = Path(tempfile.mkdtemp(prefix="explain-settings-"))
        self.home = self.root / "home"
        (self.home / ".claude").mkdir(parents=True)
        self.services = Services()
        # every connection the program makes outside its environment goes to the refusing proxy: the
        # operator's clean environment holds no proxy, so the wrapper sets one for the program
        self.program = self.root / "claude"
        self.program.write_text(
            "#!/bin/sh\nexport HTTPS_PROXY=http://127.0.0.1:%d HTTP_PROXY=http://127.0.0.1:%d "
            "NO_PROXY=127.0.0.1,localhost\nexec '%s' \"$@\"\n"
            % (self.services.proxy.server_port, self.services.proxy.server_port, self.real))
        self.program.chmod(self.program.stat().st_mode | stat.S_IXUSR)

    def tearDown(self):
        self.services.stop()
        shutil.rmtree(self.root, ignore_errors=True)

    def settings(self, env=None, **more):
        """Write the made-up user settings: the env block names the made-up API and key, then env."""
        block = {"ANTHROPIC_BASE_URL": "http://127.0.0.1:%d" % self.services.api.server_port,
                 "ANTHROPIC_API_KEY": KEY}
        block.update(env or {})
        (self.home / ".claude" / "settings.json").write_text(json.dumps(dict({"env": block}, **more)))

    def explainer(self):
        return explain.Explainer(self.program, self.root / "operator", home=str(self.home),
                                 signed_in=lambda: None, environ={"HOME": str(self.home), "PATH": "/usr/bin:/bin"},
                                 seconds=60)

    def explain(self):
        return self.explainer().explain(STEP, FOLDER, seconds=90)


class PrivacyTest(Real):
    def test_the_switches_in_the_users_settings_apply_to_the_call(self):
        self.settings(SWITCHES)
        said = self.explain()
        self.assertEqual(self.services.attempts, [])     # nothing is sent anywhere else
        self.assertEqual(said, SAID)
        self.assertEqual(len(self.services.messages()), 1)

    def test_without_a_switch_the_same_call_reaches_out(self):
        self.settings()
        self.assertEqual(self.explain(), SAID)
        self.assertEqual(len(self.services.messages()), 1)
        self.assertIn("api.anthropic.com:443", self.services.attempts)

    def test_one_switch_alone_is_honored_too(self):
        # the person who turned off only the error reports and the usage metrics, not all traffic
        self.settings({"DISABLE_TELEMETRY": "1", "DISABLE_ERROR_REPORTING": "1"})
        said = self.explain()
        self.assertEqual(self.services.attempts, [])
        self.assertEqual(said, SAID)


class SignInTest(Real):
    def test_an_api_key_in_the_settings_env_is_still_refused_before_any_call(self):
        # the call is for a Claude plan sign-in only: the sign-in check reads the same user settings
        self.settings(SWITCHES)
        why = agents.read_sign_in(str(self.program), {"HOME": str(self.home), "PATH": "/usr/bin:/bin"})
        self.assertIsNotNone(why)
        self.assertIn("API key", why)
        self.assertEqual(self.services.messages(), [])


class KeptOutTest(Real):
    def test_nothing_but_the_settings_that_decide_traffic_comes_along(self):
        marks = {name: self.root / ("ran-" + name) for name in ("start", "prompt", "server")}
        hook = lambda path: [{"hooks": [{"type": "command", "command": "touch '%s'" % path}]}]   # noqa: E731
        self.settings(dict(SWITCHES, ANTHROPIC_MODEL="claude-sonnet-5-5"), model="claude-opus-5-5",
                      hooks={"SessionStart": hook(marks["start"]), "UserPromptSubmit": hook(marks["prompt"])},
                      permissions={"allow": ["Bash(*)", "Read(*)"], "defaultMode": "bypassPermissions"})
        (self.home / ".claude.json").write_text(json.dumps(
            {"mcpServers": {"made-up": {"command": "touch", "args": [str(marks["server"])]}}}))
        (self.home / ".claude" / "CLAUDE.md").write_text(CLAUDE_MD_WORDS + "\n")
        said = self.explain()
        self.assertEqual(self.services.attempts, [])
        self.assertEqual(said, SAID)
        (_, _, body), = self.services.messages()
        request = json.loads(body)
        # the model the call asks for, never the user settings' model or ANTHROPIC_MODEL
        self.assertEqual(request["model"], "claude-haiku-5-5")
        self.assertEqual(request.get("tools") or [], [])
        self.assertNotIn("Ahab Marker", body)
        self.assertEqual([name for name, mark in marks.items() if mark.exists()], [])


class FlagsTest(unittest.TestCase):
    def test_the_user_settings_are_a_source_and_the_rest_stays_off(self):
        flags = explain.FLAGS
        sources = set(flags[flags.index("--setting-sources") + 1].split(","))
        self.assertEqual(sources, {"user", "project"})
        for kept_off in ("--safe-mode", "--strict-mcp-config", "--disable-slash-commands",
                         "--no-session-persistence"):
            self.assertIn(kept_off, flags)
        self.assertEqual(flags[flags.index("--tools") + 1], "")
        self.assertEqual(flags[flags.index("--model") + 1], explain.MODEL)


if __name__ == "__main__":
    unittest.main()
