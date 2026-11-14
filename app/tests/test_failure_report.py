"""The failure report's board side: POST /report and the one event it sends.

  shape     failure-report.json is the one definition: the event's name, its
            properties in order, each text's most characters, how many last
            lines are kept and the PostHog flags; usage_counts builds every
            report from it (the app's TypeScript side is held to the same file
            by failure-report-shape.test.cts)
  preview   preview=1 answers the properties exactly as they would go and
            sends nothing
  event     one "something failed" event under the install id when there is
            one, else under an id kept for that report alone; no person
            profile, no location, no name or email, whether or not the daily
            counts switch is on
  route     a Mac page that names its own origin and the signed-in phone may
            ask, nothing else; a send that did not get through answers 502
            with the reason, and nothing is kept or tried again
  logs      no line holds a word of the report

Nothing reaches PostHog or any other machine: the sender gets a fake opener and
every real connection fails the test. The server is loaded as a module by
test_profile.py, which this reuses.

    python3 -m unittest tests/test_failure_report.py
"""

import asyncio
import json
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))
import usage_counts as uc  # noqa: E402
import test_profile as tp  # noqa: E402

S = tp.S
SHAPE = json.loads((ROOT / "failure-report.json").read_text())
FIELDS = {"step": "setup: 2. Python", "reason": "uv could not install Python.",
          "error": "error: request failed\n  caused by: timed out", "lines": ["one", "", "two  ", "three"]}


class Report(tp.Case):
    def setUp(self):
        super().setUp()
        self.sender()

    def post(self, body=FIELDS, preview=False, headers=None, port=None):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        head = {"host": f"127.0.0.1:{S.PORT}", "origin": f"http://127.0.0.1:{S.PORT}"}
        head.update(headers or {})
        scope = {"type": "http", "method": "POST", "path": "/report",
                 "query_string": b"preview=1" if preview else b"",
                 "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
                 "server": ("127.0.0.1", port or S.PORT),
                 "headers": [(k.encode(), v.encode()) for k, v in head.items() if v is not None]}
        sent = []

        async def receive():
            if sent:
                return {"type": "http.disconnect"}
            sent.append(1)
            return {"type": "http.request", "body": raw, "more_body": False}

        [route] = [r for r in S.ROUTES if r.path == "/report" and "POST" in r.methods]
        response = asyncio.run(route.endpoint(S.Request(scope, receive)))
        return response.status_code, json.loads(response.body)


class Shape(unittest.TestCase):
    def test_the_file_is_the_shape_this_code_knows(self):
        self.assertEqual(uc.report_shape(), SHAPE)
        self.assertEqual(SHAPE["event"], "something failed")
        self.assertEqual(SHAPE["properties"],
                         ["step", "reason", "error", "lines", "facilitator_version", "macos_version"])

    def test_a_shape_that_cannot_be_read_is_none(self):
        for text in ("", "not json", "{}", json.dumps({**SHAPE, "properties": ["step"]}),
                     json.dumps({**SHAPE, "most": {"step": 1}})):
            with self.subTest(text=text), mock.patch.object(uc, "REPORT_FILE") as path:
                path.read_text.return_value = text
                self.assertIsNone(uc.report_shape())

    def test_properties_follow_the_shape_order_and_caps(self):
        props = uc.report_properties({"step": "s" * 500, "reason": "\x1b[31mred\x1b[0m\r\nnext\x00",
                                      "error": "\ttab", "lines": "\n".join(str(n) for n in range(100))},
                                     "v0.4.98", "26.5", SHAPE)
        self.assertEqual(list(props), SHAPE["properties"])
        self.assertEqual(len(props["step"]), SHAPE["most"]["step"])
        self.assertTrue(props["step"].endswith("…"))
        self.assertEqual(props["reason"], "red\nnext")
        self.assertEqual(props["error"], "tab")
        self.assertEqual(props["lines"].split("\n"), [str(n) for n in range(60, 100)])
        self.assertEqual(props["facilitator_version"], "v0.4.98")
        self.assertEqual(props["macos_version"], "26.5")

    def test_long_lines_keep_their_end(self):
        props = uc.report_properties({"lines": ["x" * 3000, "y" * 3000]}, "v", "m", SHAPE)
        self.assertEqual(len(props["lines"]), SHAPE["most"]["lines"])
        self.assertTrue(props["lines"].startswith("…x"))
        self.assertTrue(props["lines"].endswith("y" * 3000))

    def test_fields_that_are_not_text_are_empty_and_an_empty_error_or_lines_is_left_out(self):
        props = uc.report_properties({"step": 5, "reason": None, "error": ["a"], "lines": {"a": 1}}, "v", "m", SHAPE)
        self.assertEqual(props, {"step": "", "reason": "", "facilitator_version": "v", "macos_version": "m"})

    def test_an_error_that_is_the_reason_again_is_left_out_and_so_are_no_lines(self):
        def built(**fields):
            return uc.report_properties(fields, "v", "m", SHAPE)

        # the same text once cleaned, whatever the cuts do to each
        same = built(step="s", reason="Same words.\r\n", error="Same words.", lines="a")
        self.assertEqual(list(same), ["step", "reason", "lines", "facilitator_version", "macos_version"])
        long = built(step="s", reason="r" * 1500, error="r" * 1500)
        self.assertEqual(list(long), ["step", "reason", "facilitator_version", "macos_version"])
        # a different error stays, in its place; lines that clean to nothing are none
        other = built(step="s", reason="seen", error="raw", lines=["", "  \t"])
        self.assertEqual(list(other), ["step", "reason", "error", "facilitator_version", "macos_version"])


class Preview(Report):
    def test_preview_answers_the_properties_and_sends_nothing(self):
        status, answer = self.post(preview=True)
        self.assertEqual(status, 200)
        self.assertEqual(answer["report"], uc.report_properties(FIELDS, uc.app_version(ROOT / "index.html"),
                                                                uc.macos_version(), SHAPE))
        self.assertEqual(answer["report"]["lines"], "one\ntwo\nthree")
        self.assertEqual(self.net.bodies, [])

    def test_the_sent_report_is_the_preview(self):
        shown = self.post(preview=True)[1]["report"]
        self.assertEqual(self.post(), (200, {"ok": True, "report": shown}))
        [body] = self.net.bodies
        self.assertEqual(body["properties"], {**SHAPE["flags"], **shown})


class Event(Report):
    def test_one_something_failed_event_under_the_install_id(self):
        install = S._usage_sender.install.get()["install_id"]
        self.assertEqual(self.post()[0], 200)
        [body] = self.net.bodies
        self.assertEqual(set(body), {"api_key", "event", "distinct_id", "properties"})
        self.assertEqual(body["event"], "something failed")
        self.assertEqual(body["api_key"], uc.TOKEN)
        self.assertEqual(body["distinct_id"], install)
        self.assertIs(body["properties"]["$process_person_profile"], False)
        self.assertIs(body["properties"]["$geoip_disable"], True)
        self.assertNotIn("$set", body["properties"])

    def test_without_an_install_file_an_id_for_this_report_alone_is_used_and_nothing_is_written(self):
        self.assertEqual(self.post()[0], 200)
        self.assertEqual(self.post()[0], 200)
        first, second = self.net.bodies
        self.assertNotEqual(first["distinct_id"], second["distinct_id"])
        self.assertFalse((self.dir / "usage-install.json").exists())

    def test_it_goes_with_the_daily_counts_switch_off(self):
        self.sender(sharing=lambda: False)
        self.assertEqual(self.post()[0], 200)
        self.assertEqual(len(self.net.bodies), 1)

    def test_the_log_line_holds_the_outcome_alone(self):
        self.post()
        said = json.dumps(self.lines)
        for words in ("Python", "timed out", "three", "setup"):
            self.assertNotIn(words, said)
        self.assertIn(("report", {"outcome": "sent"}), self.lines)


class Refusals(Report):
    def test_a_body_that_is_not_the_fields_is_refused(self):
        for body in ({}, {"step": ""}, {"step": "   "}, {"step": 5}, {"step": "s", "reason": 5},
                     {"step": "s", "name": "Mallory"}, b"not json", b"[]"):
            with self.subTest(body=body):
                self.assertEqual(self.post(body), (400, {"error": "bad request"}))
        self.assertEqual(self.net.bodies, [])

    def test_only_the_macs_own_page_and_the_signed_in_phone_may_ask(self):
        self.assertEqual(self.post(headers={"origin": None})[0], 403)
        self.assertEqual(self.post(headers={"origin": "http://evil.example"})[0], 403)
        self.assertEqual(self.post(headers={"sec-fetch-site": "cross-site"})[0], 403)
        self.assertEqual(self.net.bodies, [])
        self.assertEqual(self.post(headers={"origin": None, "host": "mac.tail.ts.net"}, port=S.PORT + 1)[0], 200)

    def test_a_send_that_does_not_get_through_says_why_and_is_not_kept(self):
        def refused(req, timeout=None):
            raise urllib.error.HTTPError(req.full_url, 400, "bad", {}, None)

        def offline(req, timeout=None):
            raise urllib.error.URLError("offline")

        S._usage_sender.opener = refused
        status, answer = self.post()
        self.assertEqual(status, 502)
        self.assertEqual(answer["error"], "the report service turned it down (status 400)")
        S._usage_sender.opener = offline
        status, answer = self.post()
        self.assertEqual((status, answer["error"]), (502, "the report service could not be reached (URLError)"))
        self.assertEqual(answer["report"]["step"], "setup: 2. Python")
        self.assertIn(("report", {"outcome": "failed"}), self.lines)

    def test_a_shape_that_cannot_be_read_sends_nothing(self):
        with mock.patch.object(uc, "report_shape", lambda: None):
            self.assertEqual(self.post(), (500, {"error": "the report's shape could not be read"}))
        self.assertEqual(self.net.bodies, [])

    def test_a_board_without_the_usage_sender_answers_not_found(self):
        S._usage_sender = None
        self.assertEqual(self.post(), (404, {"error": "not found"}))


if __name__ == "__main__":
    unittest.main()
