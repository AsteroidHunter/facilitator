"""Nothing in the board, its command, its installers or the skill logs in to
a server, keeps a login, or runs a command on one: read straight off the
source, so a later change that brings one back fails here.

  programs  no ssh, scp, sftp, rsync, sshpass, autossh, mosh, telnet, rsh or
            plink is started, by name in a command line or through a shell
  libraries no ssh library (paramiko, asyncssh, fabric, pexpect's pxssh) is
            imported
  setup     no ssh option (BatchMode, ControlMaster, ProxyCommand and the
            rest), no ~/.ssh, no ssh agent and no ssh config is read or named
  pages     no page script can start a program at all
  questions the board asks a server's link three fixed questions and the link
            answers those three and nothing else; the server side runs no
            shell and evaluates nothing it is sent
  agents    a server's operator starts only the agents in its own table: what
            the board names for a lane is its id, folder, project, time and
            trust, never a program or a command

    python3 -B -m unittest tests/test_no_server_login.py
"""

import re
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
CLONE = APP.parent
SKILL = CLONE / ".agents" / "skills" / "facilitator"
OPERATOR = APP / "agent_operator"
sys.path.insert(0, str(APP))


def sources():
    """Every file here that can start a program: the board's Python, the
    command, the installers and the skill's scripts."""
    found = sorted(APP.glob("*.py")) + [APP / "facilitator"] + sorted(CLONE.glob("*.sh")) \
        + sorted(APP.glob("*.sh")) + sorted(SKILL.rglob("*.py")) + sorted(OPERATOR.glob("*.py"))
    return [p for p in found if p.is_file()]


def code_lines(path):
    """The lines of a file that are code: comments and docstrings are prose
    and may say what the code no longer does."""
    text = path.read_text(errors="replace")
    if path.suffix == ".py" or path.name == "facilitator":
        text = re.sub(r'"""[\s\S]*?"""', lambda m: "\n" * m.group(0).count("\n"), text)
    out = []
    for n, line in enumerate(text.splitlines(), 1):
        stripped = line.strip()
        if stripped.startswith("#"):
            continue
        out.append((n, line))
    return out


def load_operator_module(name):
    """A program of the server side, loaded from its file."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("operator_side_" + name, OPERATOR / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


LOGIN_PROGRAMS = ("ssh", "scp", "sftp", "rsync", "sshpass", "autossh", "mosh", "telnet", "rsh", "rlogin", "plink",
                  "ssh-agent", "ssh-add", "ssh-keygen", "ssh-copy-id", "ssh-keyscan")
PROGRAM = re.compile(r"""["'](?:/usr/bin/|/bin/|/usr/local/bin/|/opt/homebrew/bin/)?(%s)["']"""
                     % "|".join(re.escape(p) for p in LOGIN_PROGRAMS))
SHELL_PROGRAM = re.compile(r"(?:^|[\s;&|(`$])(%s)\s" % "|".join(re.escape(p) for p in LOGIN_PROGRAMS))
LIBRARIES = re.compile(r"\b(?:import|from)\s+(paramiko|asyncssh|fabric|pexpect|pxssh|ssh2|libssh|scrapli)\b")
SSH_SETUP = re.compile(r"BatchMode|ControlMaster|ControlPath|ControlPersist|ProxyCommand|ProxyJump"
                       r"|StrictHostKeyChecking|UserKnownHostsFile|ServerAliveInterval|IdentityFile"
                       r"|SSH_AUTH_SOCK|SSH_CONFIG|ssh_config|authorized_keys|known_hosts"
                       r"|[\"'/~]\.ssh\b|ssh://")


# The one login program named, and the one line it is named on: `facilitator
# update` (and the release job's `_release-check`) finds ssh-keygen and hands it to git as the checker of release
# signatures (gpg.ssh.program, for git verify-commit), which reads a signature
# and a list of keys and logs in to nothing. test_ssh_keygen_only_checks_signatures
# holds it to that.
SIGNATURE_CHECKER = ("app/facilitator", 'keygen = "/usr/bin/ssh-keygen" if os.access("/usr/bin/ssh-keygen", os.X_OK) '
                     'else shutil.which("ssh-keygen")')
# a word, not a program: the operator's list of the fronts a secret's name may have (ssh in sshkey), which it
# masks in a blocked step's command (44ce81de)
KEY_WORDS = ("app/agent_operator/steps.py", '_KEY_FRONTS = ("api", "access", "private", "secret", "auth", "license", '
             '"ssh", "signing", "encryption", "master",')


class NoLogin(unittest.TestCase):
    def assert_none(self, pattern, files, what, shell=False, allowed=()):
        hits = []
        for path in files:
            for n, line in code_lines(path):
                if pattern.search(line) and (str(path.relative_to(CLONE)), line.strip()) not in allowed:
                    hits.append(f"{path.relative_to(CLONE)}:{n}: {line.strip()[:120]}")
        self.assertEqual(hits, [], what)

    def test_the_sources_are_all_read(self):
        names = {p.name for p in sources()}
        for name in ("server.py", "operator_link.py", "facilitator", "install.sh", "onboard.py", "agent_operator.py", "folders.py", "board.py", "pair.py"):
            self.assertIn(name, names)

    def test_no_login_program_is_started(self):
        self.assert_none(PROGRAM, sources(), "a login program named in a command line", allowed={SIGNATURE_CHECKER, KEY_WORDS})
        shells = [p for p in sources() if p.suffix == ".sh"]
        self.assert_none(SHELL_PROGRAM, shells, "a login program run by a shell script")

    def test_ssh_keygen_only_checks_signatures(self):
        # the CLI's every use of the program it found: kept in one name, which is
        # only ever git's SSH signature program for verify-commit, never run itself
        cli = APP / "facilitator"
        used = [line.strip() for n, line in code_lines(cli) if re.search(r"(?<![\w-])keygen\b", line)]
        self.assertEqual(used, [
            "def newest_signed(before, tip, signers, keygen):",
            'fixed = ["gpg.format=ssh", f"gpg.ssh.allowedSignersFile={listed}", f"gpg.ssh.program={keygen}",',
            SIGNATURE_CHECKER[1],
            "return keygen",
            "keygen = find_keygen()",
            "if not keygen:",
            "taken, waiting = newest_signed(before, tip, signers, keygen)",
            "keygen = find_keygen()",
            "if not keygen:",
            "taken, _ = newest_signed(base, commit, signers, keygen)",
        ])
        self.assertIn('if run_git(*check, "verify-commit", commit).returncode == 0:', cli.read_text())

    def test_no_ssh_library(self):
        self.assert_none(LIBRARIES, sources(), "an ssh library imported")

    def test_no_ssh_setup_is_read_or_named(self):
        self.assert_none(SSH_SETUP, sources(), "ssh's options, keys or config")

    def test_no_page_script_starts_a_program(self):
        pages = sorted(APP.glob("*.js")) + sorted(APP.glob("*.html"))
        self.assertTrue(pages)
        self.assert_none(re.compile(r"child_process|require\(['\"](?:node:)?child_process|Deno\.run|spawnSync"),
                         pages, "a page script that could start a program")

    def test_the_three_questions_and_no_others(self):
        import importlib.util
        import operator_link
        self.assertEqual(operator_link.OPS, frozenset({"dirs", "mkdir", "describe"}))
        spec = importlib.util.spec_from_file_location("folders_for_the_grep", OPERATOR / "folders.py")
        folders = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(folders)
        self.assertEqual(set(folders.OPS), set(operator_link.OPS))

    def test_the_operator_waits_at_least_as_long_as_the_board_holds_a_poll(self):
        # the board holds a poll for HOLD seconds at most (operator_link.py) and the operator gives each
        # poll HOLD + SLACK seconds to come back (board.py): the two programs cannot import each other,
        # so each writes the hold, and a hold longer than the operator waits would time every poll out
        import operator_link
        board = load_operator_module("board")
        self.assertEqual(operator_link.HOLD, board.HOLD)
        self.assertLess(operator_link.HOLD, board.HOLD + board.SLACK)

    def test_both_sides_check_a_challenge_by_the_same_shape(self):
        # the board hands out a challenge, and the operator and the setup program refuse any that is not
        # shaped as the board makes it: three copies of one pattern, which must stay the same
        import operator_link
        board = load_operator_module("board")
        pair = load_operator_module("pair")
        for side in (board, pair):
            self.assertEqual((side.CHALLENGE_SHAPE.pattern, side.CHALLENGE_SHAPE.flags),
                             (operator_link.CHALLENGE_SHAPE.pattern, operator_link.CHALLENGE_SHAPE.flags))

    def test_the_server_side_runs_no_shell_and_evaluates_nothing(self):
        server_side = [OPERATOR / "agent_operator.py", OPERATOR / "board.py", OPERATOR / "folders.py", OPERATOR / "pair.py",
                       OPERATOR / "door.py"] \
            + [SKILL / "scripts" / name for name in ("onboard.py", "magic.py")]
        self.assert_none(re.compile(r"shell\s*=\s*True|os\.system|os\.popen|\beval\(|\bexec\(|pickle|marshal"
                                    r"|__import__|importlib"), server_side, "a shell or an evaluation")
        # the magic box's command only asks the door
        self.assert_none(re.compile(r"\bsubprocess\b|\bos\.exec|\bos\.spawn"), [SKILL / "scripts" / "magic.py"],
                         "a program started")
        # the operator starts no program but itself, and asks git nothing: a
        # repository is found by reading what git keeps
        operator = (OPERATOR / "agent_operator.py").read_text()
        starts = re.compile(r"subprocess\.(?:run|Popen|call|check_call|check_output|getoutput|getstatusoutput)\b")
        started = [line.strip() for n, line in code_lines(OPERATOR / "agent_operator.py") if starts.search(line)]
        self.assertEqual(len(started), 1, started)
        self.assertIn("subprocess.Popen([sys.executable, \"-B\", str(Path(__file__).resolve()), *folder, word]",
                      started[0])
        self.assertIsNone(re.search(r"\[\s*[\"']git[\"']", operator), "the operator runs git")
        # the lanes' keys at the door start no program at all
        self.assert_none(starts, [OPERATOR / "door.py"], "a program started for a lane's key")

    def test_a_server_starts_only_the_agents_of_its_own_table(self):
        # what the board names for a wanted lane, as Lanes.want reads it: nothing in it says what to run
        source = (OPERATOR / "lanes.py").read_text()
        want = source[source.index("    def want(self, wanted):"):source.index("    def _autostart(")]
        self.assertEqual(set(re.findall(r"item\.get\(\"(\w+)\"\)", want)),
                         {"lane", "folder", "project", "since", "trusted"})
        # and the program comes from the operator's own table (agents.KNOWN, or a test's), looked up by name
        self.assertIn("agents.launch_from(self.agent, table,", source)


if __name__ == "__main__":
    unittest.main()
