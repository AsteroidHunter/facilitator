"""The facilitator skill's inspect on the Mac, for an agent the operator
started: its failures describe access, it names the key file with the
operator's mark, it answers no other caller, and the helper has no listen or
reply command.

These tests inject transport failures without calling the live board or
depending on either host's sandbox implementation.
"""

import argparse
import contextlib
import errno
import importlib.util
import io
import json
import shlex
import socket
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch


HELPER = Path(__file__).resolve().parents[2] / ".agents/skills/facilitator/scripts/onboard.py"
spec = importlib.util.spec_from_file_location("onboard_network", HELPER)
onboard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(onboard)


class LocalNetworkErrors(unittest.TestCase):
    def setUp(self):
        self.state = {"pwd": str(onboard.REPO), "pwds": {}, "busy": {"demo": None}}
        self.args = argparse.Namespace(board="demo", path=None)
        started = patch.dict(onboard.os.environ, {"FACILITATOR_OPERATOR_AGENT": "1"})
        started.start()
        self.addCleanup(started.stop)

    def invoke(self, command, request):
        with patch.object(onboard, "remote_record", return_value=None), \
                patch.object(onboard, "port", return_value=8877), \
                patch.object(onboard, "request", side_effect=request) as called, \
                contextlib.redirect_stdout(io.StringIO()) as printed:
            command(self.args)
        lines = printed.getvalue().splitlines()
        self.assertEqual(len(lines), 1, lines)
        return json.loads(lines[0]), called

    def failures(self):
        for wrap in (lambda exc: exc, urllib.error.URLError,
                     lambda exc: urllib.error.URLError(urllib.error.URLError(exc))):
            for number in (errno.EPERM, errno.EACCES):
                yield wrap(OSError(number, "denied")), "permission_denied"
            yield wrap(PermissionError("denied without errno")), "permission_denied"
            yield wrap(ConnectionRefusedError(errno.ECONNREFUSED, "refused")), "down"
            yield wrap(socket.timeout("timed out")), "connection_error"
            yield wrap(OSError(errno.ETIMEDOUT, "timed out")), "connection_error"
            yield wrap(OSError(errno.ENETUNREACH, "unreachable")), "connection_error"
            yield wrap(socket.gaierror(socket.EAI_NONAME, "unknown host")), "connection_error"
        # A string that resembles a permission error is not reliable evidence.
        yield urllib.error.URLError("Operation not permitted"), "connection_error"

    def test_inspect_classifies_the_underlying_error(self):
        for failure, expected in self.failures():
            with self.subTest(failure=repr(failure), expected=expected):
                said, called = self.invoke(onboard.inspect, failure)
                self.assertEqual(said["status"], expected)
                self.assertEqual(said["port"], 8877)
                if expected in ("permission_denied", "connection_error"):
                    self.assertTrue(said["detail"])
                called.assert_called_once_with("GET", "/state")

    def test_http_invalid_json_and_other_board_responses_keep_their_statuses(self):
        for response, expected in (
                (urllib.error.HTTPError("http://127.0.0.1/state", 403, "Forbidden", {}, None), "different_server"),
                (ValueError("invalid JSON"), "different_server"),
                ([], "different_server"),
                ({**self.state, "pwd": str(onboard.REPO.parent)}, "different_board")):
            with self.subTest(response=response):
                said, called = self.invoke(onboard.inspect, [response])
                self.assertEqual(said, {"status": expected, "port": 8877})
                self.assertEqual(called.call_count, 1)

    def test_a_refused_key_is_said(self):
        refused = urllib.error.HTTPError("http://127.0.0.1/state", 401, "Unauthorized", {}, None)
        said, called = self.invoke(onboard.inspect, [refused])
        self.assertEqual(said["status"], "key_refused")
        self.assertEqual(said["port"], 8877)
        self.assertIn("did not take this folder's agent key", said["detail"])
        self.assertEqual(called.call_count, 1)

    def test_inspect_names_the_key_file_only_once_the_board_made_it(self):
        # a board older than the key, still running after an update, made no
        # key file, and the runbook's curl lines go without -K
        with tempfile.TemporaryDirectory() as folder:
            curl = Path(folder) / "agent.curl"
            with patch.object(onboard, "AGENT_CURL", curl), patch.object(onboard, "profile_name", return_value=None):
                said, _ = self.invoke(onboard.inspect, [self.state])
                self.assertEqual(said, {"status": "ready", "project": "demo", "port": 8877,
                                        "runbook": str(onboard.RUNBOOK)})
                curl.write_text('header = "Authorization: Bearer ' + "k" * 43 + '"\n')
                said, _ = self.invoke(onboard.inspect, [self.state])
        self.assertEqual(said["curl"], f"-K {shlex.quote(str(curl))}")
        self.assertTrue(Path(shlex.split(said["curl"])[1]).is_absolute())
        self.assertEqual(said["base"], "http://127.0.0.1:8877")
        self.assertEqual(list(said), ["status", "project", "port", "runbook", "curl", "base"])

    def test_a_key_file_under_a_path_with_a_space_is_answered_as_one_shell_word(self):
        with tempfile.TemporaryDirectory() as folder:
            spaced = Path(folder) / "Application Support" / "board"
            spaced.mkdir(parents=True)
            curl = spaced / "agent.curl"
            curl.write_text('header = "Authorization: Bearer ' + "k" * 43 + '"\n')
            with patch.object(onboard, "AGENT_CURL", curl), patch.object(onboard, "profile_name", return_value=None):
                said, _ = self.invoke(onboard.inspect, [self.state])
        self.assertEqual(shlex.split(said["curl"]), ["-K", str(curl)])

    def test_a_caller_the_operator_did_not_start_is_told_so_and_calls_nothing(self):
        for value in (None, "0", ""):
            with self.subTest(value=value):
                with patch.dict(onboard.os.environ, {}, clear=False):
                    onboard.os.environ.pop("FACILITATOR_OPERATOR_AGENT", None)
                    if value is not None:
                        onboard.os.environ["FACILITATOR_OPERATOR_AGENT"] = value
                    with patch.object(onboard, "remote_record") as looked:
                        said, called = self.invoke(onboard.inspect, [self.state])
                self.assertEqual(said["status"], "operator_only")
                self.assertIn("starts each project's agent by itself", said["detail"])
                self.assertEqual(called.call_count, 0)
                looked.assert_not_called()

    def test_no_call_of_the_helper_carries_the_operators_mark(self):
        # the mark is the operator's own listen's, and nothing an agent sends carries it
        sent = []

        class Answer(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *rest):
                return False

        def opened(request, timeout):
            sent.append(request)
            return Answer(b"{}")

        with patch.object(onboard, "port", return_value=8877), patch.object(onboard.OPENER, "open", side_effect=opened):
            onboard.request("GET", "/state")
        self.assertEqual(len(sent), 1)
        self.assertIsNone(sent[0].get_header("X-facilitator-nonce"))

    def test_every_local_call_carries_the_key_and_no_proxy(self):
        sent = []

        class Answer(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *rest):
                return False

        def opened(request, timeout):
            sent.append(request)
            return Answer(b"{}")

        key = "k" * 43
        with tempfile.TemporaryDirectory() as folder:
            held = Path(folder) / "agent.key"
            held.write_text(key + "\n")
            with patch.object(onboard, "AGENT_KEY", held), patch.object(onboard, "port", return_value=8877), \
                    patch.object(onboard.OPENER, "open", side_effect=opened):
                onboard.request("GET", "/state")
                held.write_text("not a key\n")
                onboard.request("GET", "/state")
        self.assertEqual(sent[0].full_url, "http://127.0.0.1:8877/state")
        self.assertEqual(sent[0].get_header("Authorization"), "Bearer " + key)
        self.assertIsNone(sent[1].get_header("Authorization"))
        self.assertFalse(any(isinstance(h, urllib.request.ProxyHandler) and h.proxies
                             for h in onboard.OPENER.handlers))


class NoListen(unittest.TestCase):
    def test_the_helper_has_inspect_and_no_listen_or_reply_command(self):
        self.assertFalse(hasattr(onboard, "wait"))
        for words in (["wait", "--project", "demo"], ["wait", "--reply", "m1", "--project", "demo"]):
            with self.subTest(words=words):
                with patch.object(onboard.sys, "argv", ["onboard.py", *words]), \
                        contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as stopped:
                    onboard.main()
                self.assertEqual(stopped.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
