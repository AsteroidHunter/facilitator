"""The co-author line on the commits of the agents the operator starts (agent_operator/coauthor.py), with real git
in throwaway repositories under the temp folder:

  plain      a commit made with the agent's environment ends with the line, once; an amend, a reword, a merge, a
             message file, --no-verify, a cherry-pick, a rebase and a message typed into an editor keep one; an empty
             message gets nothing; the environment is in the form every git reads
  clean      nothing is written into the project: its files, .git/hooks and .git/config stay as they were
  own hooks  a hook in the project's .git/hooks and one in a core.hooksPath folder (husky's way) still run, with
             their arguments, and one that stops the commit still stops it, with no line added
  twice      a project whose own hook already adds the line (the repo of the people who build Facilitator) gets one
  account    the line names the GitHub account facilitator-build (id 366262150), not the App facilitator-build[bot]
  old line   a message that still has the App's line counts as credited: an amend, a cherry-pick, a rebase or a
             hook that adds it never ends with both
  worktree   a commit in a worktree of the project gets the line
  off        the flag taken away: running agents add nothing and the hooks still run; no environment is made
  hand       a commit made without the environment (a person's terminal) gets nothing
  lanes      Lanes.follow_coauthor, _launch's environment and the poll's coauthor answer
"""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "agent_operator"))
import coauthor  # noqa: E402

LINE = coauthor.LINE
# written out, so a change of either one fails a test
ACCOUNT_LINE = "Co-authored-by: facilitator-build <366262150+facilitator-build@users.noreply.github.com>"
BOT_LINE = "Co-authored-by: facilitator-build[bot] <365088687+facilitator-build[bot]@users.noreply.github.com>"


def run(cwd, *args, env=None, check=True):
    base = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    base.update({"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t.t", "GIT_COMMITTER_NAME": "t",
                 "GIT_COMMITTER_EMAIL": "t@t.t", "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"})
    base.update(env or {})
    done = subprocess.run(["git", "-C", str(cwd), "-c", "commit.gpgsign=false", *args], capture_output=True,
                          text=True, env=base)
    if check:
        assert done.returncode == 0, done.stderr
    return done


def body(repo, rev="HEAD"):
    return run(repo, "log", "-1", "--format=%B", rev).stdout


class CoAuthor(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.operator = root / "operator"
        self.operator.mkdir()
        self.repo = root / "project"
        self.repo.mkdir()
        run(self.repo, "init", "-q", "-b", "main")
        (self.repo / "a.txt").write_text("a")
        run(self.repo, "add", "-A")
        run(self.repo, "commit", "-q", "-m", "first")      # made before: never gets the line
        self.env = coauthor.environment(self.operator, True)
        self.assertTrue(self.env)

    def tearDown(self):
        self.tmp.cleanup()

    def commit(self, message="work", env="agent", name="f.txt", **kw):
        (self.repo / name).write_text(os.urandom(4).hex())
        run(self.repo, "add", "-A")
        return run(self.repo, "commit", "-q", "-m", message, env=self.env if env == "agent" else {}, **kw)

    def test_plain_commit_has_the_line_once(self):
        self.commit()
        self.assertEqual(body(self.repo).count(LINE), 1)
        self.assertEqual(body(self.repo).splitlines()[0], "work")
        self.assertNotIn(LINE, body(self.repo, "HEAD~1"))

    def test_amend_reword_and_merge_keep_one_line(self):
        self.commit()
        run(self.repo, "commit", "-q", "--amend", "-m", "reworded", env=self.env)
        self.assertEqual(body(self.repo).count(LINE), 1)
        run(self.repo, "commit", "-q", "--amend", "--no-edit", env=self.env)
        self.assertEqual(body(self.repo).count(LINE), 1)
        run(self.repo, "checkout", "-q", "-b", "side")
        self.commit("side work", name="g.txt")
        run(self.repo, "checkout", "-q", "main")
        self.commit("main work")
        run(self.repo, "merge", "-q", "--no-ff", "-m", "Merge side", "side", env=self.env)
        self.assertEqual(body(self.repo).count(LINE), 1)

    def test_message_file_no_verify_cherry_pick_and_rebase_keep_one_line(self):
        message = Path(self.tmp.name) / "message.txt"
        message.write_text("from a file\n")
        (self.repo / "f.txt").write_text("f")
        run(self.repo, "add", "-A")
        run(self.repo, "commit", "-q", "-F", str(message), env=self.env)
        self.assertEqual(body(self.repo).count(LINE), 1)
        self.commit("skips hooks", name="g.txt")
        run(self.repo, "commit", "-q", "--amend", "--no-verify", "-m", "no verify", env=self.env)
        self.assertEqual(body(self.repo).count(LINE), 1)
        run(self.repo, "checkout", "-q", "-b", "side", "HEAD~2")
        self.commit("side by hand", env="hand", name="s.txt")
        self.commit("side by the agent", name="t.txt")
        run(self.repo, "checkout", "-q", "main")
        run(self.repo, "cherry-pick", "side", env=self.env)
        self.assertEqual(body(self.repo).count(LINE), 1)
        run(self.repo, "checkout", "-q", "side")
        run(self.repo, "rebase", "-q", "main~1", env=self.env)
        for rev in ("HEAD", "HEAD~1"):
            self.assertEqual(body(self.repo, rev).count(LINE), 1, rev)

    def test_a_message_typed_into_an_editor_gets_the_line_once(self):
        editor = Path(self.tmp.name) / "editor"
        editor.write_text("#!/bin/sh\n{ printf 'typed\\n'; cat \"$1\"; } > \"$1.new\" && mv \"$1.new\" \"$1\"\n")
        editor.chmod(0o755)
        for extra in ((), ("-v",)):
            (self.repo / "e.txt").write_text(os.urandom(4).hex())
            run(self.repo, "add", "-A")
            run(self.repo, "commit", "-q", *extra, env={**self.env, "GIT_EDITOR": str(editor)})
            self.assertEqual(body(self.repo).strip(), "typed\n\n" + LINE, extra)

    def test_the_environment_is_in_the_form_every_git_reads(self):
        # 'core.hooksPath'='...' is git 2.31's form, which an older git refuses with every command
        value = self.env["GIT_CONFIG_PARAMETERS"]
        self.assertTrue(value.startswith("'core.hooksPath=") and value.endswith("'"), value)
        self.assertEqual(value.count("'"), 2)
        folder = run(self.repo, "config", "core.hooksPath", env=self.env).stdout.strip()
        self.assertEqual(folder, coauthor.folder_of(self.operator))

    def test_empty_message_gets_nothing(self):
        (self.repo / "f.txt").write_text("x")
        run(self.repo, "add", "-A")
        done = run(self.repo, "commit", "-q", "--allow-empty-message", "-m", "", env=self.env, check=False)
        self.assertNotIn(LINE, body(self.repo))

    def test_nothing_lands_in_the_project(self):
        before = (self.repo / ".git" / "config").read_text()
        hooks = sorted(os.listdir(self.repo / ".git" / "hooks"))
        self.commit()
        self.assertEqual((self.repo / ".git" / "config").read_text(), before)
        self.assertEqual(sorted(os.listdir(self.repo / ".git" / "hooks")), hooks)
        self.assertEqual(run(self.repo, "status", "--porcelain").stdout.strip(), "")
        self.assertNotIn("core.hookspath", run(self.repo, "config", "--list").stdout.lower())

    def test_own_hook_in_git_hooks_still_runs(self):
        mark = self.repo / "ran"
        hook = self.repo / ".git" / "hooks" / "pre-commit"
        hook.write_text('#!/bin/sh\necho pre >> "%s"\nexit 0\n' % mark)
        hook.chmod(0o755)
        msg = self.repo / ".git" / "hooks" / "commit-msg"
        msg.write_text('#!/bin/sh\necho "msg $1" >> "%s"\nexit 0\n' % mark)
        msg.chmod(0o755)
        self.commit()
        ran = mark.read_text()
        self.assertIn("pre", ran)
        self.assertIn("msg ", ran)
        self.assertEqual(body(self.repo).count(LINE), 1)

    def test_own_hook_that_stops_the_commit_still_stops_it(self):
        hook = self.repo / ".git" / "hooks" / "pre-commit"
        hook.write_text("#!/bin/sh\nexit 1\n")
        hook.chmod(0o755)
        before = run(self.repo, "rev-parse", "HEAD").stdout
        done = self.commit(check=False)
        self.assertNotEqual(done.returncode, 0)
        self.assertEqual(run(self.repo, "rev-parse", "HEAD").stdout, before)

    def test_hooks_path_folder_of_the_project_still_runs(self):
        folder = self.repo / ".husky" / "_"
        folder.mkdir(parents=True)
        mark = self.repo / "ran"
        hook = folder / "pre-commit"
        hook.write_text('#!/bin/sh\necho husky >> "%s"\n' % mark)
        hook.chmod(0o755)
        run(self.repo, "config", "core.hooksPath", ".husky/_")
        self.commit()
        self.assertIn("husky", mark.read_text())
        self.assertEqual(body(self.repo).count(LINE), 1)
        # and a commit without the environment still runs it, with no line
        mark.unlink()
        self.commit("by hand", env="hand")
        self.assertIn("husky", mark.read_text())
        self.assertNotIn(LINE, body(self.repo))

    def test_a_hook_that_already_adds_the_line_does_not_double_it(self):
        hook = self.repo / ".git" / "hooks" / "prepare-commit-msg"
        hook.write_text("#!/bin/sh\n" + coauthor_hook_body(LINE))
        hook.chmod(0o755)
        self.commit()
        self.assertEqual(body(self.repo).count(LINE), 1)
        self.commit("by hand", env="hand")
        self.assertEqual(body(self.repo).count(LINE), 1)

    def test_the_line_names_the_account_not_the_bot(self):
        self.assertEqual(LINE, ACCOUNT_LINE)
        self.assertEqual(coauthor.OLD_LINE, BOT_LINE)
        self.assertNotIn("[bot]", LINE)
        self.commit()
        self.assertEqual(body(self.repo).count(ACCOUNT_LINE), 1)
        self.assertNotIn("[bot]", body(self.repo))
        self.assertEqual(body(self.repo).count("Co-authored-by"), 1)

    def test_a_hook_that_still_adds_the_bot_line_does_not_get_a_second_line(self):
        # the repo's own local hook until it changes, or an older copy of it: the bot line is already a credit
        hook = self.repo / ".git" / "hooks" / "prepare-commit-msg"
        hook.write_text("#!/bin/sh\n" + coauthor_hook_body(BOT_LINE))
        hook.chmod(0o755)
        self.commit()
        self.assertEqual(body(self.repo).count(BOT_LINE), 1)
        self.assertEqual(body(self.repo).count("Co-authored-by"), 1)
        self.assertEqual(body(self.repo).count(ACCOUNT_LINE), 0)

    def old_commit(self):
        """A commit made before the account: its message ends with the bot line, made without the agent's environment."""
        self.commit(BOT_LINE_MESSAGE, env="hand")
        self.assertEqual(body(self.repo).count(BOT_LINE), 1)

    def assertOneCredit(self, rev="HEAD"):
        text = body(self.repo, rev)
        self.assertEqual(text.count(BOT_LINE), 1, text)
        self.assertEqual(text.count(ACCOUNT_LINE), 0, text)
        self.assertEqual(text.count("Co-authored-by"), 1, text)

    def test_an_amend_of_an_older_commit_with_the_bot_line_never_gets_both(self):
        self.old_commit()
        run(self.repo, "commit", "-q", "--amend", "--no-edit", env=self.env)
        self.assertOneCredit()
        run(self.repo, "commit", "-q", "--amend", "--no-verify", "--no-edit", env=self.env)
        self.assertOneCredit()

    def test_a_cherry_pick_and_a_rebase_of_older_commits_with_the_bot_line_never_get_both(self):
        run(self.repo, "checkout", "-q", "-b", "side")
        self.old_commit()
        self.commit(BOT_LINE_MESSAGE, env="hand", name="g.txt")
        run(self.repo, "checkout", "-q", "main")
        self.commit("main work", name="h.txt")
        run(self.repo, "cherry-pick", "side~1", env=self.env)
        self.assertOneCredit()
        run(self.repo, "checkout", "-q", "side")
        run(self.repo, "rebase", "-q", "main", env=self.env)
        for rev in ("HEAD", "HEAD~1"):
            self.assertOneCredit(rev)

    def test_a_message_typed_over_the_bot_line_gets_the_account_line(self):
        # a reworded commit has a new message: the bot line is gone from it, so the line is the account's
        self.old_commit()
        run(self.repo, "commit", "-q", "--amend", "-m", "reworded", env=self.env)
        self.assertEqual(body(self.repo).count(ACCOUNT_LINE), 1)
        self.assertNotIn(BOT_LINE, body(self.repo))

    def test_a_lookalike_of_the_bot_line_does_not_count_as_credited(self):
        self.commit("work\n\n" + BOT_LINE.replace("365088687", "1"))
        self.assertEqual(body(self.repo).count(ACCOUNT_LINE), 1)

    def test_worktree_commit_has_the_line(self):
        other = Path(self.tmp.name) / "wt"
        run(self.repo, "worktree", "add", "-q", "-b", "side", str(other))
        (other / "w.txt").write_text("w")
        run(other, "add", "-A")
        run(other, "commit", "-q", "-m", "in worktree", env=self.env)
        self.assertEqual(body(other).count(LINE), 1)

    def test_switch_off_for_a_running_agent(self):
        mark = self.repo / "ran"
        hook = self.repo / ".git" / "hooks" / "pre-commit"
        hook.write_text('#!/bin/sh\necho pre >> "%s"\n' % mark)
        hook.chmod(0o755)
        coauthor.set_switch(self.operator, False)
        self.commit()                       # the agent started while it was on and still has the environment
        self.assertNotIn(LINE, body(self.repo))
        self.assertIn("pre", mark.read_text())
        coauthor.set_switch(self.operator, True)
        self.commit()
        self.assertEqual(body(self.repo).count(LINE), 1)

    def test_a_start_while_the_switch_is_off_does_not_turn_the_flag_on(self):
        coauthor.set_switch(self.operator, False)
        coauthor.environment(self.operator, True)       # an agent brought back before the board's first answer
        self.assertFalse(os.path.exists(os.path.join(coauthor.folder_of(self.operator), coauthor.FLAG)))
        self.commit()
        self.assertNotIn(LINE, body(self.repo))

    def test_switch_off_makes_no_environment(self):
        self.assertEqual(coauthor.environment(self.operator, False), {})

    def test_commit_by_hand_gets_nothing(self):
        self.commit(env="hand")
        self.assertNotIn(LINE, body(self.repo))

    def test_unwritable_folder_means_no_environment(self):
        blocker = Path(self.tmp.name) / "file"
        blocker.write_text("x")
        self.assertEqual(coauthor.environment(blocker, True), {})

    def test_agents_environment_has_no_name_codex_strips(self):
        for name in self.env:
            self.assertFalse(any(word in name.upper() for word in ("KEY", "SECRET", "TOKEN")), name)

    def test_the_dispatcher_is_replaced_when_it_changes(self):
        folder = Path(coauthor.prepare(self.operator, True))
        (folder / coauthor.DISPATCH).write_text("old")
        coauthor.prepare(self.operator, True)
        self.assertEqual((folder / coauthor.DISPATCH).read_text(), coauthor.SCRIPT)


class Following(unittest.TestCase):
    """Lanes.follow_coauthor, on a stand-in with what it uses."""

    def test_the_board_s_answer_sets_the_switch_and_the_flag(self):
        import threading
        import types
        import lanes
        with tempfile.TemporaryDirectory() as folder:
            notes = []
            mine = types.SimpleNamespace(_lock=threading.RLock(), coauthor=True, folder=Path(folder), note=notes.append)
            lanes.Lanes.follow_coauthor(mine, 1)
            self.assertTrue(mine.coauthor)
            self.assertTrue(os.path.exists(os.path.join(folder, coauthor.FOLDER, coauthor.FLAG)))
            self.assertEqual(notes, [])
            lanes.Lanes.follow_coauthor(mine, "0")
            self.assertFalse(mine.coauthor)
            self.assertFalse(os.path.exists(os.path.join(folder, coauthor.FOLDER, coauthor.FLAG)))
            self.assertEqual(notes, ["the co-author line is off"])
            lanes.Lanes.follow_coauthor(mine, 0)       # said again: nothing to say
            self.assertEqual(len(notes), 1)
            lanes.Lanes.follow_coauthor(mine, 1)
            self.assertTrue(mine.coauthor)
            self.assertEqual(notes[-1], "the co-author line is on")


BOT_LINE_MESSAGE = "older work\n\n" + BOT_LINE


def coauthor_hook_body(line):
    """The body of the local prepare-commit-msg hook kept in facilitator-internal/git-hooks, made to add the given line
    whichever line that hook holds today, so the test holds before and after the hook changes."""
    root = HERE.parents[1] / "facilitator-internal" / "git-hooks" / "prepare-commit-msg"
    if root.exists():
        text = "".join(root.read_text().splitlines(True)[1:])
        lines = text.splitlines(True)
        for at, one in enumerate(lines):
            if one.startswith("line='") and one.rstrip().endswith("'"):
                lines[at] = "line='%s'\n" % line
                return "".join(lines)
    return ('line=\'%s\'\ngrep -qxF "$line" "$1" && exit 0\ngit interpret-trailers --in-place '
            '--if-exists addIfDifferent --trailer "$line" "$1"\n' % line)


if __name__ == "__main__":
    unittest.main()
