"""The operator's side of the stream's sentence (app/agent_operator/explain.py StreamWriter, and
agent_operator.py answer_stream): the explanation's call with its own prompt, run on a stand-in
program so no real Claude Code or network is used.

  writer     the packet is the call's one input, the system prompt is stream-prompt.txt, the flags and the
             clean environment are the explanation's, the call runs in an empty folder of its own, and the
             answer comes back whole
  failures   no program, no sign-in, an error answer, an answer another model wrote, or a call that hangs
             is no sentence, and the log line holds no packet
  question   the board's question is answered on a thread of its own, its answer waits for a later poll
             (take_late) and is sent once; a question out of shape is refused at once
  prompt     the prompt asks for plain words, the card titles in [[ ]] and no ids

    python3 -B -m unittest tests/test_operator_streams.py -v
"""

import sys
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agent_operator  # noqa: E402
import explain  # noqa: E402
from test_operator_explain import Setup, SECRET_ENV, answer  # noqa: E402

PACKET = "Work is running on 1 card: [[A]].\nSince the last update:\n- A worker started on [[A]]. (3 min ago)"


class Writer(Setup):
    def writer(self, **kw):
        kw.setdefault("signed_in", lambda: None)
        kw.setdefault("environ", SECRET_ENV)
        return explain.StreamWriter(kw.pop("program", self.program), self.root / "operator", note=self.notes.append, **kw)

    def test_the_packet_is_the_input_and_the_streams_prompt_the_system_prompt(self):
        self.set(answer("[[A]] started."))
        self.assertEqual(self.writer().write(PACKET), "[[A]] started.")
        (run,) = self.ran()
        self.assertEqual(run["input"], PACKET)
        self.assertEqual(run["prompt"], explain.STREAM_PROMPT_FILE.read_text(encoding="utf-8").strip() + "\n")
        self.assertEqual(run["argv"][:6], ["-p", "--model", "claude-haiku-5-5", "--tools", "", "--strict-mcp-config"])
        self.assertNotIn("ANTHROPIC_API_KEY", run["env"])
        self.assertNotIn("CLAUDE_CODE_OAUTH_TOKEN", run["env"])
        self.assertEqual(run["listing"], [])
        self.assertTrue(run["cwd"].endswith("/operator/stream/empty") or run["cwd"].endswith("/operator/stream/empty/"),
                        run["cwd"])

    def test_no_program_no_sign_in_or_a_bad_answer_is_no_sentence_and_the_log_holds_no_packet(self):
        self.assertIsNone(self.writer(program=None).write(PACKET))
        self.assertIsNone(self.writer(signed_in=lambda: "not signed in").write(PACKET))
        self.set(answer("x", error=True))
        self.assertIsNone(self.writer().write(PACKET))
        self.set(answer("[[A]] started.", models=["claude-opus-5-5"]))
        self.assertIsNone(self.writer().write(PACKET))
        self.assertTrue(self.notes)
        self.assertNotIn("worker started", " ".join(self.notes))

    def test_a_call_that_hangs_is_killed(self):
        self.set({"sleep": 30, "out": ""})
        got = self.writer(seconds=1).write(PACKET)
        self.assertIsNone(got)
        self.assertTrue(any("no answer within 1 seconds" in n for n in self.notes))

    def test_the_explanation_still_runs_as_it_did(self):
        self.set(answer("Deletes a folder for good."))
        text = explain.Explainer(self.program, self.root / "operator", signed_in=lambda: None, environ=SECRET_ENV,
                                 note=self.notes.append).explain({"tool": "Bash", "command": "rm -rf x"}, "/p")
        self.assertEqual(text, "Deletes a folder for good.")
        self.assertIn("/operator/explain/empty", self.ran()[0]["cwd"])


class Question(unittest.TestCase):
    class Lanes:
        def __init__(self, text):
            self.text, self.asked, self.release = text, [], threading.Event()

        def stream_line(self, packet):
            self.asked.append(packet)
            self.release.wait(5)
            if isinstance(self.text, Exception):
                raise self.text
            return self.text

    def setUp(self):
        agent_operator.take_late()

    def tearDown(self):
        agent_operator.take_late()

    def wait_late(self):
        for _ in range(100):
            got = agent_operator.take_late()
            if got:
                return got
            time.sleep(0.05)
        return []

    def test_the_answer_waits_for_a_later_poll_and_is_sent_once(self):
        lanes = self.Lanes("[[A]] started.")
        now = agent_operator.answer_ask({"id": "q1", "op": "stream-line", "args": [PACKET]}, lanes)
        self.assertIsNone(now)
        self.assertEqual(agent_operator.take_late(), [], "answered before the call was done")
        lanes.release.set()
        self.assertEqual(self.wait_late(), [{"id": "q1", "answer": {"text": "[[A]] started."}}])
        self.assertEqual((agent_operator.take_late(), lanes.asked), ([], [PACKET]))

    def test_a_call_that_gave_nothing_or_failed_is_an_error_answer(self):
        for text in (None, RuntimeError("boom")):
            lanes = self.Lanes(text)
            lanes.release.set()
            agent_operator.answer_ask({"id": "q2", "op": "stream-line", "args": [PACKET]}, lanes)
            self.assertEqual(self.wait_late(), [{"id": "q2", "error": "the stream's sentence could not be written"}])

    def test_a_question_out_of_shape_is_refused_at_once(self):
        refused = {"id": "q3", "error": "the operator does not answer that"}
        self.assertEqual(agent_operator.answer_ask({"id": "q3", "op": "stream-line", "args": []}, self.Lanes("x")), refused)
        self.assertEqual(agent_operator.answer_ask({"id": "q3", "op": "stream-line", "args": [PACKET]}, None), refused)
        self.assertIsNone(agent_operator.answer_ask({"op": "stream-line", "args": [PACKET]}, self.Lanes("x")))


class Prompt(unittest.TestCase):
    def test_the_prompt_asks_for_plain_words_titles_in_marks_and_no_ids(self):
        text = explain.STREAM_PROMPT_FILE.read_text(encoding="utf-8")
        for need in ("[[", "Never write a card id", "fifteen-year-old", "No em dashes", "nothing"):
            self.assertIn(need, text)
        self.assertNotIn("—", text)


if __name__ == "__main__":
    unittest.main()
