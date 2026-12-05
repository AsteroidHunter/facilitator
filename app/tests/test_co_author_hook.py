"""The facilitator.build co-author line (tools/git-hooks): the hook adds it once
to new commits (plain, amend, merge, in a worktree), the install step turns it
on per clone, a clone that never ran it gets nothing, and the merge check lists
Claude's and Codex's lines but not this one."""
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HOOKS = ROOT / "tools" / "git-hooks"
LINE = "Co-authored-by: facilitator-build[bot] <365088687+facilitator-build[bot]@users.noreply.github.com>"


def git(cwd, *args, check=True):
    done = subprocess.run(["git", "-C", str(cwd), "-c", "user.name=t", "-c", "user.email=t@t.t",
                           "-c", "commit.gpgsign=false", *args], capture_output=True, text=True)
    if check:
        assert done.returncode == 0, done.stderr
    return done.stdout.strip()


class CoAuthorHook(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self.tmp.name) / "repo"
        self.repo.mkdir()
        git(self.repo, "init", "-q", "-b", "premain")
        (self.repo / "tools").mkdir()
        shutil.copytree(HOOKS, self.repo / "tools" / "git-hooks")
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-q", "-m", "first")

    def tearDown(self):
        self.tmp.cleanup()

    def commit(self, cwd, name, *extra):
        (Path(cwd) / f"{name}.txt").write_text(name)
        git(cwd, "add", "-A")
        git(cwd, "commit", "-q", "-m", name, *extra)

    def body(self, cwd, rev="HEAD"):
        return git(cwd, "log", "-1", "--format=%B", rev)

    def install(self):
        done = subprocess.run(["sh", str(HOOKS / "install")], cwd=self.repo, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_clone_without_install_gets_nothing(self):
        self.commit(self.repo, "a")
        self.assertNotIn("Co-authored-by", self.body(self.repo))

    def test_install_adds_the_line_once_and_amend_does_not_double_it(self):
        self.install()
        self.commit(self.repo, "a")
        self.assertEqual(self.body(self.repo).count(LINE), 1)
        self.assertTrue(self.body(self.repo).startswith("a\n\nCo-authored-by"))
        git(self.repo, "commit", "-q", "--amend", "-m", "a2")
        self.assertEqual(self.body(self.repo).count(LINE), 1)
        git(self.repo, "commit", "-q", "--amend", "--no-edit")
        self.assertEqual(self.body(self.repo).count(LINE), 1)

    def test_old_commits_stay_as_they_are(self):
        self.install()
        self.assertNotIn("Co-authored-by", self.body(self.repo))

    def test_worktree_and_merge_commits_get_it(self):
        self.install()
        wt = Path(self.tmp.name) / "wt"
        git(self.repo, "worktree", "add", "-q", "-b", "feature", str(wt))
        self.commit(wt, "w")
        self.assertEqual(self.body(wt).count(LINE), 1)
        git(self.repo, "merge", "-q", "--no-ff", "feature", "-m", "Merge branch 'feature' into premain")
        self.assertEqual(self.body(self.repo).count(LINE), 1)

    def test_a_message_typed_into_a_blank_editor_gets_it_once(self):
        self.install()
        self.install()
        editor = Path(self.tmp.name) / "editor"
        editor.write_text("#!/bin/sh\n{ printf 'typed\\n\\nbody\\n'; cat \"$1\"; } > \"$1.new\" && mv \"$1.new\" \"$1\"\n")
        editor.chmod(0o755)
        for extra in ((), ("-v",)):
            (self.repo / f"e{len(extra)}.txt").write_text("e")
            git(self.repo, "add", "-A")
            done = self.edit_commit(str(editor), *extra)
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertEqual(self.body(self.repo), "typed\n\nbody\n\n" + LINE)

    def edit_commit(self, editor, *extra):
        return subprocess.run(["git", "-C", str(self.repo), "-c", "user.name=t", "-c", "user.email=t@t.t",
                               "commit", "-q", *extra], capture_output=True, text=True,
                              env={**os.environ, "GIT_EDITOR": editor})

    def test_an_editor_left_blank_still_aborts_the_commit(self):
        self.install()
        for extra in ((), ("-v",)):
            (self.repo / f"b{len(extra)}.txt").write_text("b")
            git(self.repo, "add", "-A")
            self.assertNotEqual(self.edit_commit("true", *extra).returncode, 0, extra)
            self.assertEqual(self.body(self.repo), "first")

    def test_no_verify_still_gets_it(self):
        self.install()
        self.commit(self.repo, "a", "--no-verify")
        self.assertEqual(self.body(self.repo).count(LINE), 1)

    def test_install_refuses_when_hooks_path_is_set(self):
        git(self.repo, "config", "core.hooksPath", "elsewhere")
        done = subprocess.run(["sh", str(HOOKS / "install")], cwd=self.repo, capture_output=True, text=True)
        self.assertNotEqual(done.returncode, 0)
        self.assertFalse((self.repo / ".git" / "hooks" / "prepare-commit-msg").exists())

    def test_branch_without_the_hook_files_still_commits(self):
        self.install()
        shutil.rmtree(self.repo / "tools" / "git-hooks")
        self.commit(self.repo, "a")
        self.assertNotIn("Co-authored-by", self.body(self.repo))

    def test_install_leaves_a_foreign_hook_alone(self):
        hook = self.repo / ".git" / "hooks" / "prepare-commit-msg"
        hook.write_text("#!/bin/sh\nexit 0\n")
        done = subprocess.run(["sh", str(HOOKS / "install")], cwd=self.repo, capture_output=True, text=True)
        self.assertNotEqual(done.returncode, 0)
        self.assertEqual(hook.read_text(), "#!/bin/sh\nexit 0\n")

    def check(self, *msgs):
        git(self.repo, "checkout", "-q", "-b", "side")
        for i, m in enumerate(msgs):
            self.commit(self.repo, f"c{i}", "-m", m)
        done = subprocess.run(["sh", str(HOOKS / "check-co-author"), "premain..side"], cwd=self.repo,
                              capture_output=True, text=True)
        return done.stdout

    def test_check_fails_on_a_range_git_cannot_read(self):
        done = subprocess.run(["sh", str(HOOKS / "check-co-author"), "premain..no-such-branch"], cwd=self.repo,
                              capture_output=True, text=True)
        self.assertNotEqual(done.returncode, 0)

    def test_check_allows_only_this_line(self):
        self.assertEqual(self.check(LINE), "")

    def test_check_refuses_a_lookalike_line(self):
        self.assertIn("c0", self.check(LINE.replace("365088687", "1")))

    def test_check_refuses_claude_codex_and_generated_lines(self):
        for bad in ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>",
                    "Co-authored-by: Codex <noreply@openai.com>",
                    "Generated with Claude Code"):
            out = self.check(bad)
            self.assertIn("c0", out, bad)
            git(self.repo, "checkout", "-q", "premain")
            git(self.repo, "branch", "-q", "-D", "side")

    def test_check_refuses_a_bad_line_next_to_the_good_one(self):
        self.assertIn("c1", self.check(LINE, "Co-Authored-By: Claude <noreply@anthropic.com>"))


if __name__ == "__main__":
    unittest.main()
