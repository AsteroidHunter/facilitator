"""The Facilitator app's own speech code (desktop/electron/src/speech-keys.js and speech-line.js, as built) against a real
scratch board and the stand-in providers: the board's end of the line and the app's end, both the real programs, over
real HTTP. The stand-in app of test_speech_to_text.py stands in for the app's behaviour; this proves the app's code does
what that stand-in does, and what Node's fetch sends is what the board takes: the board's own origin check, the window
cookie through the lock, the Server-Sent Events reading, the answers posted back.

The app's code runs under Node (fixtures/speech_app_driver.cts) with a fake safeStorage in a folder of its own, so the
Mac's own store of keys is never touched. Node is the one in FACILITATOR_TEST_NODE, or on PATH; the test is skipped with
neither. Each key is an obviously fake one made for the run.

    FACILITATOR_TEST_NODE=<node> python3 -B -m unittest tests/test_speech_app_line.py -v
"""

import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "fixtures"))
sys.path.insert(0, str(HERE.parent))

import test_speech_to_text as T  # noqa: E402
from scratch_board import until  # noqa: E402

NODE = os.environ.get("FACILITATOR_TEST_NODE") or shutil.which("node")
ELECTRON = HERE.parent.parent / "desktop" / "electron"
DRIVER = HERE / "fixtures" / "speech_app_driver.cts"
PLANTED = {"rev": 2, "values": {}, "spotify": {}, "speech": {"provider": "cartesia", "refused": {},
                                                             "keys": {"cartesia": T.KEY, "assemblyai": T.ASSEMBLY_KEY}}}


@unittest.skipUnless(NODE, "no Node: set FACILITATOR_TEST_NODE")
class TheAppsCode(unittest.TestCase):
    def start(self, lock):
        b = T.Board({"FACILITATOR_SPEECH_IDLE_END": T.IDLE, "FACILITATOR_SPEECH_NO_APP_WAIT": "10",
                     **({"FACILITATOR_TEST_LOCK": "1"} if lock else {})}, app=False, lock=lock)
        self.b = b
        self.addCleanup(self.finish)
        text = json.dumps(PLANTED, indent=1)
        (b.board.data / "settings.json").write_text(text)
        os.chmod(b.board.data / "settings.json", 0o600)
        (b.board.data / "settings.json.bad-20261101T010101").write_text(text)
        (b.board.data / "backups" / "x").mkdir(parents=True)
        (b.board.data / "backups" / "x" / "settings.json").write_text(text)
        b.start()
        self.store = Path(tempfile.mkdtemp(prefix="speech-app-store-")) / "speech-keys.json"
        self.addCleanup(shutil.rmtree, self.store.parent, True)
        cookie = b.app_headers()["Cookie"] if lock else ""
        self.driver = subprocess.Popen(
            [NODE, str(DRIVER), str(ELECTRON), b.board.base, b.fake.url, b.assembly.url, str(self.store)] + ([cookie] if cookie else []),
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        return b

    def finish(self):
        driver = self.driver
        out = err = ""
        if driver.poll() is None:
            driver.stdin.close()
            try:
                out, err = driver.communicate(timeout=15)
            except subprocess.TimeoutExpired:
                driver.kill()
                out, err = driver.communicate()
        self.said = out + err
        said = self.b.stop()
        log = self.b.log()
        self.b.remove()
        for key in (T.KEY, T.ASSEMBLY_KEY):
            assert key not in self.said, "the app's code wrote a key"
            assert key.encode() not in said and key not in log, "the board wrote a key"

    def run_all(self, lock):
        b = self.start(lock)
        scanned = lambda: [line for line in b.lines("speechmove") if line.get("step") == "scanned"]
        self.assertTrue(until(scanned, 30), b.log()[-1500:])
        # the move: the app holds the keys (as ciphertext, in its own folder), and no file under the board's folder does
        self.assertEqual(scanned()[0]["holding"], [])
        self.assertEqual(b.holders(), [])
        self.assertEqual(b.settings()["speech"], {"provider": "cartesia", "keys": {}, "refused": {}, "held": ["cartesia", "assemblyai"]})
        text = self.store.read_text()
        self.assertEqual(sorted(json.loads(text)["keys"]), ["assemblyai", "cartesia"])
        self.assertNotIn(T.KEY, text)
        self.assertNotIn(T.ASSEMBLY_KEY, text)
        # a dictation: the board asks the app for a token, the app makes it, the stand-in provider takes the socket with it
        sid = b.call("POST", "/speech/start?box=m1")[1]["session"]
        self.assertEqual(b.call("POST", f"/speech/audio?session={sid}&seq=0", T.tone(0))[0], 200)
        self.assertTrue(until(lambda: b.fake.sessions and len(b.fake.sessions[-1]["audio"]) >= T.PIECE, 10))
        self.assertTrue(b.fake.sessions[-1]["token_ok"])
        self.assertFalse(b.fake.sessions[-1]["key_header"])
        self.assertEqual(sorted(m["life"] for m in b.fake.minted.values()), [10, 60])        # the move's proof, and the listening's
        self.assertEqual(b.call("POST", f"/speech/end?session={sid}&seq=1")[0], 200)
        # a key added in Settings goes to the app, which checks and holds it; one the provider refuses is not held
        self.assertEqual(b.call("POST", "/speech/key", json.dumps({"provider": "assemblyai", "key": "wrong-fake-key"})), (422, {"kind": "refused"}))
        self.assertEqual(b.add_key(T.ASSEMBLY_KEY, "assemblyai"), (200, {"ok": True}))
        self.assertEqual(b.call("GET", "/speech")[1]["provider"], "assemblyai")
        sid = b.call("POST", "/speech/start?box=m1")[1]["session"]
        self.assertEqual(b.call("POST", f"/speech/audio?session={sid}&seq=0", T.tone(0))[0], 200)
        self.assertTrue(until(lambda: b.assembly.sessions and len(b.assembly.sessions[-1]["audio"]) >= T.PIECE, 10))
        self.assertTrue(b.assembly.sessions[-1]["token_ok"])
        b.call("POST", f"/speech/end?session={sid}&seq=1")
        # the provider refusing the key at a token call: marked refused through the app's report
        b.fake.key = "another-fake-key-0000"
        sid = b.call("POST", "/speech/provider", json.dumps({"provider": "cartesia"})) and b.call("POST", "/speech/start?box=m1")[1]["session"]
        error = None
        for seq in range(50):
            error = b.call("POST", f"/speech/audio?session={sid}&seq={seq}", b"")[1].get("error")
            if error:
                break
            time.sleep(0.1)
        self.assertEqual(error, "refused")
        self.assertTrue(until(lambda: b.call("GET", "/speech")[1]["providers"][0]["refused"], 10))
        # removal: the app deletes the key from its store
        self.assertEqual(b.remove_key("cartesia"), (200, {"ok": True}))
        self.assertEqual(sorted(json.loads(self.store.read_text())["keys"]), ["assemblyai"])
        self.assertEqual(b.holders(), [])

    def test_on_a_board_with_no_lock(self):
        self.run_all(lock=False)

    def test_through_the_lock_with_the_window_cookie_and_the_origin_node_sends(self):
        self.run_all(lock=True)


if __name__ == "__main__":
    unittest.main()
