"""The real thing for the installer (app/agent_operator/fetch.py): both pinned
packages are downloaded from the real npm registry into a scratch operator
folder, with no npm and no Node, and no model turn, so no tokens.

  - it skips unless FACILITATOR_LIVE_AGENTS=1 is set
  - it skips whenever CI is set
  - it installs each pin through agents.install into a scratch folder in TMPDIR (/tmp by default),
    checks the stamp, runs the downloaded native Claude Code and Codex with
    --version (nothing else), and prints each pin folder's size
  - it writes nothing in ~/.claude, ~/.claude.json or ~/.codex, and deletes the
    scratch folder when it is done

    cd app && FACILITATOR_LIVE_AGENTS=1 python3 -B -m unittest tests/live/test_operator_fetch_live.py -v
"""

import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TESTS = HERE.parent
sys.path.insert(0, str(TESTS))
sys.path.insert(0, str(TESTS.parent / "agent_operator"))

import acp  # noqa: E402
import agents  # noqa: E402


def size_of(folder):
    return sum(p.stat().st_size for p in Path(folder).rglob("*") if p.is_file() and not p.is_symlink())


@unittest.skipUnless(os.environ.get("FACILITATOR_LIVE_AGENTS") == "1",
                     "live test: set FACILITATOR_LIVE_AGENTS=1 to run it (it downloads from the npm registry)")
@unittest.skipIf(os.environ.get("CI"), "live test: never run in CI")
class FetchLive(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="acp-proof-"))      # in TMPDIR, /tmp by default
        self.addCleanup(shutil.rmtree, str(self.root), True)

    def test_both_real_pins_install_and_their_programs_answer(self):
        for name in agents.CHOICE:
            entry = agents.KNOWN[name]
            pinned = hashlib.sha256((agents.HERE / entry["package"] / "package-lock.json").read_bytes()).hexdigest()
            pin = agents.install(name, entry, self.root)
            self.assertEqual(pin, self.root / "agents" / name / pinned[:agents.PIN_CHARS])
            self.assertEqual((pin / agents.STAMP).read_text().strip(), pinned)
            self.assertTrue((pin / entry["program"]).is_file())
            self.assertEqual(agents.installed(name, entry, folder=self.root), pin)
            program = agents.claude_code(entry, pin) if entry.get("claude_code") else agents.codex_native(entry, pin)
            self.assertIsNotNone(program, "the download holds no program for %s" % agents.platform_names())
            done = subprocess.run([str(program), "--version"], env=acp.clean_environment(), stdin=subprocess.DEVNULL,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
            self.assertEqual(done.returncode, 0, done.stderr.decode()[-400:])
            print("\n%s: %s, %.0f MB" % (name, done.stdout.decode().strip(), size_of(pin) / 1e6))
        self.assertEqual(sorted(p.name for p in (self.root / "agents").iterdir()),
                         ["claude", "codex", "install.lock"])


if __name__ == "__main__":
    unittest.main()
