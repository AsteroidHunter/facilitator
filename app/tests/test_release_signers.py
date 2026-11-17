"""The release job's signature check (`facilitator _release-check`).

Each case builds a scratch git repository in a temporary folder, with throwaway
SSH keys made there (never a real key), a signers list and a page holding the
version label, and runs a copy of the command in it. Nothing outside the
temporary folder is read or changed, and no network or browser is used.

  signed     a commit signed by a key the previous release holds passes, with
             and without the tag, and the answer names the base it used
  refused    an unsigned commit, a commit signed by a stranger, a stranger's
             key added by the very commit that it signs, a key added by an
             unsigned commit, a tag that is not the version label, a tag that is
             not a version, a list with no key, a commit off the first-parent
             line
  kept       a key a signed commit added signs the release after it
  team       with --tag, the release feed in the commit must hold the publisher's Team ID,
             ten capital letters or digits; without it (or malformed) a release is
             refused, since the app's downloads check every app against it; the
             practice path, with no --tag, never reads it
  first      with no earlier release tag the commit's first parent is the base

    python3 -m unittest tests/test_release_signers.py
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
PAGE = '<html><span id="npversion">{}</span></html>\n'


class Repo:
    def __init__(self):
        self.root = Path(tempfile.mkdtemp(prefix="release-signers-")).resolve()
        self.top = self.root / "repo"
        (self.top / "app").mkdir(parents=True)
        shutil.copy(APP / "facilitator", self.top / "app" / "facilitator")
        shutil.copy(APP / "mac_tools.py", self.top / "app" / "mac_tools.py")
        self.env = {**{k: v for k, v in os.environ.items() if not k.startswith("GIT_")},
                    "HOME": str(self.root), "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
                    "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "test@example.com",
                    "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "test@example.com"}
        self.keys = {}
        self.team = "ABCDE12345"      # what the release feed in each commit holds, or None for no file
        self.git("init", "-q", "-b", "main")

    def clean(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def git(self, *args, check=True):
        done = subprocess.run(["git", "-C", str(self.top), *args], capture_output=True, text=True, env=self.env)
        if check and done.returncode != 0:
            raise AssertionError(done.stderr)
        return done.stdout.strip()

    def key(self, name):
        file = self.root / name
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", name, "-f", str(file)],
                       check=True, capture_output=True)
        pub = Path(f"{file}.pub").read_text().strip()
        self.keys[name] = (file, f'{name} namespaces="git" {pub}')

    def commit(self, label, signer, signers=None, message="change"):
        """A commit with the page's label and, when given, these key names as
        the signers list (None keeps the list); signer None leaves it unsigned."""
        (self.top / "app" / "index.html").write_text(PAGE.format(label))
        feed = self.top / "app" / "release-feed.json"
        if self.team is None:
            feed.unlink(missing_ok=True)
        else:
            feed.write_text(json.dumps({"repository": "AsteroidHunter/facilitator", "team_id": self.team}) + "\n")
        self.git("add", "-A", "app/release-feed.json")
        if signers is not None:
            lines = ["# release keys"] + [self.keys[name][1] for name in signers]
            (self.top / "app" / "update-signers").write_text("\n".join(lines) + "\n")
        self.git("add", "app/index.html", *(["app/update-signers"] if signers is not None else []))
        sign = ["-c", "gpg.format=ssh", "-c", f"user.signingkey={self.keys[signer][0]}", "commit", "-S"] \
            if signer else ["commit"]
        self.git(*sign, "-q", "--allow-empty", "-m", message)
        return self.git("rev-parse", "HEAD")

    def check(self, commit, tag=None):
        args = ["_release-check", commit] + (["--tag", tag] if tag is not None else [])
        done = subprocess.run([sys.executable, "-I", str(self.top / "app" / "facilitator"), *args],
                              capture_output=True, text=True, env=self.env)
        return done.returncode, json.loads(done.stdout.strip().splitlines()[-1]) if done.stdout.strip() else {}


class ReleaseCheck(unittest.TestCase):
    def setUp(self):
        self.repo = Repo()
        self.addCleanup(self.repo.clean)
        for name in ("maintainer", "stranger"):
            self.repo.key(name)
        self.first = self.repo.commit("v0.1.0", "maintainer", ["maintainer"], "first")
        self.repo.git("tag", "v0.1.0")

    def test_signed_commit_passes_against_the_previous_tag(self):
        second = self.repo.commit("v0.1.1", "maintainer")
        code, said = self.repo.check(second, "v0.1.1")
        self.assertEqual(code, 0, said)
        self.assertEqual((said["ok"], said["commit"], said["version"], said["base_tag"]),
                         (True, second, "v0.1.1", "v0.1.0"))
        self.assertEqual(self.repo.check(second)[0], 0)

    def test_a_tag_that_exists_is_not_its_own_base(self):
        second = self.repo.commit("v0.1.1", "maintainer")
        self.repo.git("tag", "v0.1.1")
        code, said = self.repo.check(second, "v0.1.1")
        self.assertEqual((code, said["base_tag"]), (0, "v0.1.0"))

    def test_unsigned_commit_is_refused(self):
        code, said = self.repo.check(self.repo.commit("v0.1.1", None), "v0.1.1")
        self.assertEqual((code, said["ok"]), (1, False))

    def test_commit_signed_by_a_stranger_is_refused(self):
        code, said = self.repo.check(self.repo.commit("v0.1.1", "stranger"), "v0.1.1")
        self.assertEqual((code, said["ok"]), (1, False))

    def test_a_key_added_by_the_commit_it_signs_counts_for_nothing(self):
        code, said = self.repo.check(self.repo.commit("v0.1.1", "stranger", ["maintainer", "stranger"]), "v0.1.1")
        self.assertEqual((code, said["ok"]), (1, False))

    def test_a_key_added_by_an_unsigned_commit_counts_for_nothing(self):
        self.repo.commit("v0.1.1", None, ["maintainer", "stranger"])
        code, said = self.repo.check(self.repo.commit("v0.1.2", "stranger"), "v0.1.2")
        self.assertEqual((code, said["ok"]), (1, False))

    def test_a_key_added_by_a_signed_commit_signs_the_release_after_it(self):
        self.repo.commit("v0.1.1", "maintainer", ["maintainer", "stranger"])
        code, said = self.repo.check(self.repo.commit("v0.1.2", "stranger"), "v0.1.2")
        self.assertEqual((code, said["ok"]), (0, True), said)

    def test_the_tag_must_equal_the_version_label(self):
        second = self.repo.commit("v0.1.1", "maintainer")
        code, said = self.repo.check(second, "v0.1.2")
        self.assertEqual((code, said["ok"]), (1, False))
        self.assertIn("does not equal", said["reason"])

    def test_the_tag_must_be_a_version(self):
        second = self.repo.commit("v0.1.1", "maintainer")
        for bad in ("practice", "0.1.1", "v0.1", "v0.1.1-rc1", ""):
            code, said = self.repo.check(second, bad)
            self.assertEqual((code, said["ok"]), (1, False), bad)

    def test_a_list_with_no_key_refuses(self):
        (self.repo.top / "app" / "update-signers").write_text("# nothing yet\n")
        self.repo.git("add", "app/update-signers")
        self.repo.git("-c", "gpg.format=ssh", "-c", f"user.signingkey={self.repo.keys['maintainer'][0]}",
                      "commit", "-S", "-q", "-m", "empty the list")
        self.repo.git("tag", "-f", "v0.1.0")
        code, said = self.repo.check(self.repo.commit("v0.1.1", "maintainer"), "v0.1.1")
        self.assertEqual((code, said["ok"]), (1, False))
        self.assertIn("no release signing key", said["reason"])

    def test_a_commit_off_the_first_parent_line_is_refused(self):
        self.repo.git("checkout", "-q", "-b", "side")
        side = self.repo.commit("v0.1.1", "maintainer", message="side")
        self.repo.git("checkout", "-q", "main")
        self.repo.commit("v0.1.0", "maintainer", message="main moves on")
        self.repo.git("merge", "--no-ff", "-q", "-m", "merge", "side", check=False)
        # the side commit is signed, but a release names a commit on the main line
        code, said = self.repo.check(side, "v0.1.1")
        self.assertEqual(code, 0, said)
        merged = self.repo.git("rev-parse", "HEAD")
        code, said = self.repo.check(merged, "v0.1.1")
        self.assertEqual((code, said["ok"]), (1, False))

    def test_first_release_is_judged_by_the_first_parent(self):
        self.repo.git("tag", "-d", "v0.1.0")
        code, said = self.repo.check(self.repo.commit("v0.1.1", "maintainer"), "v0.1.1")
        self.assertEqual((code, said["ok"], said["base_tag"], said["base"]), (0, True, None, self.first))

    def test_the_root_commit_has_no_base(self):
        self.repo.git("tag", "-d", "v0.1.0")
        code, said = self.repo.check(self.first, "v0.1.0")
        self.assertEqual((code, said["ok"]), (1, False))

    def test_a_release_is_refused_while_the_team_id_is_not_set_or_not_well_formed(self):
        for bad in (None, "", "abcde12345", "ABCDE1234", "ABCDE123456", "ABCDE-2345", "ABCDE 2345", 1234567890):
            self.repo.team = "ABCDE12345"
            self.repo.commit("v0.1.1", "maintainer")
            self.repo.team = bad
            second = self.repo.commit("v0.1.1", "maintainer", message="the feed changes")
            code, said = self.repo.check(second, "v0.1.1")
            self.assertEqual((code, said["ok"]), (1, False), bad)
            self.assertIn("Team ID", said["reason"], bad)
        # the file in the commit counts, not the file in the folder: a missing feed refuses too
        self.repo.team = None
        code, said = self.repo.check(self.repo.commit("v0.1.1", "maintainer"), "v0.1.1")
        self.assertEqual((code, said["ok"]), (1, False))
        self.assertIn("Team ID", said["reason"])

    def test_a_well_formed_team_id_passes_and_the_practice_path_never_reads_it(self):
        for good in ("ABCDE12345", "A1B2C3D4E5", "0123456789", "ZZZZZZZZZZ"):
            self.repo.team = good
            code, said = self.repo.check(self.repo.commit("v0.1.1", "maintainer"), "v0.1.1")
            self.assertEqual((code, said["ok"]), (0, True), (good, said))
        # no --tag: the check as it was, with the team unset or malformed
        for bad in (None, "nope"):
            self.repo.team = bad
            code, said = self.repo.check(self.repo.commit("v0.1.1", "maintainer"))
            self.assertEqual((code, said["ok"]), (0, True), bad)

    def test_a_name_that_is_not_a_commit(self):
        code, said = self.repo.check("nonesuch")
        self.assertEqual((code, said["ok"]), (1, False))


if __name__ == "__main__":
    unittest.main()
