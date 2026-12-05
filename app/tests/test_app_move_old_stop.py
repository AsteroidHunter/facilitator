"""The old board's own stop, as the move runs it (app_move._stop_old_board), cannot
control Chrome.

Every old folder's `facilitator stop` from Oct 2 to Nov 2 ends by closing the board's
Chrome window through osascript, and macOS asked, in this app's name, to let it
control Chrome. Each of those commands finds osascript by its name on PATH, and goes
on as it does when Chrome cannot be asked. The move runs the stop with a folder in
front on its PATH that holds an osascript that only fails.

  stand-in   an old command that ends a server and an operator, then reaches for
             Chrome by each of the three ways a program finds osascript by name
             (shutil.which, the bare name, a shell line), then does a later step
             that needs the rest of PATH. Run by the move's stop step, it never
             reaches the stand-in Chrome, and everything it stops is stopped; run
             on its own, as a control, it does reach it.
  the block  the folder is first on PATH, the caller's own PATH follows it
             unchanged, the caller's environment is left as it was, the folder is
             .moving-from-stop in the board folder's data/, never the system's
             temporary folder, its osascript is a text file for sh (the same on an
             Intel and an Apple silicon Mac), one left by a stop that was cut off
             is made afresh, and it is gone when the stop ends, fails or runs too
             long; a folder that cannot be made refuses the move's step without
             running the stop
  versions   the real command of six old versions, taken out of this checkout's
             history (git archive), from the first stop (Oct 2) to the last that
             controls Chrome (Nov 2): run with no board, as the control, each
             closes the stand-in Chrome's window; run by the move's stop step,
             none reaches it, and each ends with 0 as the old stop does when Chrome
             cannot be asked. v0.3.72, which ends a board that runs, is in
             test_app_move_first_open.py.

Nothing here reaches past its temporary folder: HOME is a fake one, the environment
holds only what is set below, PATH starts with stand-ins for osascript, open and
tailscale, the ports are never 8877 or 8878, and nothing listens on them.

    python3 -m unittest tests/test_app_move_old_stop.py
"""

import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
REPO = APP.parent
sys.path.insert(0, str(APP))
sys.path.insert(0, str(HERE))
import app_move  # noqa: E402
from scratch_board import free_pair  # noqa: E402

# the old command: it ends the server and the operator, as a stop does, then reaches
# for Chrome by the ways an old stop finds osascript, then looks for tailscale, as the
# stop's last step does. Every line it prints or writes down goes to STOP_LOG.
STAND_IN_STOP = r'''import os, shutil, signal, subprocess, sys, time
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data"


def note(line):
    with open(os.environ["STOP_LOG"], "a") as out:
        out.write(line + "\n")


def gone(pid, seconds=10):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return True
        time.sleep(0.05)
    return False


def end(name):
    pid = int((DATA / (name + ".pid")).read_text())
    os.kill(pid, signal.SIGTERM)
    note(name + (" stopped" if gone(pid) else " still running"))


def ask_chrome(how):
    if how == "which":
        program = shutil.which("osascript")
        if not program:
            return "no osascript"
        argv = [program, "-e", "windows"]
    elif how == "name":
        argv = ["osascript", "-e", "windows"]
    else:
        argv = ["/bin/sh", "-c", "osascript -e windows"]
    try:
        seen = subprocess.run(argv, capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError) as error:
        return "not run: " + type(error).__name__
    return "ended %d with %r" % (seen.returncode, seen.stdout)


if sys.argv[1:] != ["stop"]:
    sys.exit("usage: facilitator stop")
note("PATH " + os.environ.get("PATH", ""))
note("osascript " + str(shutil.which("osascript")))
end("server")
end("operator")
for how in ("which", "name", "shell"):
    note("chrome " + how + ": " + ask_chrome(how))
note("tailscale " + str(shutil.which("tailscale")))
note("done")
print("Board stopped.")
'''


REAL_RUN = subprocess.run


def script(path, text):
    path.write_text(text)
    path.chmod(0o755)


class Machine:
    """A temporary folder with a fake home and the tools a stop looks for first on PATH: an
    osascript that answers as a Chrome would and writes down that it was asked, and an open and
    a tailscale of the same kind."""

    def __init__(self):
        self.root = Path(os.path.realpath(tempfile.mkdtemp(prefix="facilitator old stop ")))
        self.home = self.root / "Fake Home"
        self.tools = self.root / "tools"
        self.old = self.root / "Old Clone"
        # the app's board folder, whose data/ holds the block while the stop runs
        self.board = self.root / "Application Support" / "Facilitator" / "board"
        self.fake_tailscale = self.root / "fake-tailscale"
        self.chrome_log = self.root / "chrome.log"
        self.stop_log = self.root / "stop.log"
        for folder in (self.home, self.tools, self.fake_tailscale, self.root / "tmp", self.board / "data"):
            folder.mkdir(parents=True)
        for log in (self.chrome_log, self.stop_log):
            log.write_text("")
        self.chrome_says("NOTRUNNING")
        script(self.tools / "open", f'#!/bin/sh\necho "open $*" >> "{self.chrome_log}"\nexit 1\n')
        script(self.tools / "tailscale",
               f'#!/bin/sh\nexec "{sys.executable}" "{HERE / "fixtures" / "fake-tailscale.py"}" "$@"\n')
        for name, value in (("status.json", {"BackendState": "Stopped"}), ("serve.json", {}), ("control.json", {})):
            (self.fake_tailscale / name).write_text(json.dumps(value))
        self.children = []
        # anything made in the system's temporary folder lands here, so a test can see there is none
        self.patch_tmp = mock.patch.object(tempfile, "tempdir", str(self.root / "tmp"))
        self.patch_tmp.start()
        self.env = {"HOME": str(self.home), "PATH": f"{self.tools}:/usr/bin:/bin:/usr/sbin:/sbin",
                    "TMPDIR": str(self.root / "tmp"), "PYTHONDONTWRITEBYTECODE": "1",
                    "TS_FAKE_DIR": str(self.fake_tailscale), "STOP_LOG": str(self.stop_log)}

    def chrome_says(self, answer):
        """The stand-in Chrome's osascript: it writes down each time it is run, answers a close
        (three arguments or more) CLOSED, and anything else with answer. What it writes down is
        its number of arguments: its own script may be many lines."""
        script(self.tools / "osascript", f'''#!/bin/sh
echo "osascript $#" >> "{self.chrome_log}"
if [ "$#" -ge 3 ]; then echo CLOSED; exit 0; fi
printf '%s\\n' '{answer}'
''')

    def clean(self):
        self.patch_tmp.stop()
        for proc in self.children:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=10)
        shutil.rmtree(self.root, ignore_errors=True)

    def chrome_calls(self):
        return [line for line in self.chrome_log.read_text().splitlines() if line]

    def stop_lines(self):
        return [line for line in self.stop_log.read_text().splitlines() if line]

    def spawn(self, name):
        """A process standing in for the old board's server or operator, written down in
        data/<name>.pid, reaped the moment it ends so a stop that waits sees it gone."""
        proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(300)"], stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        threading.Thread(target=proc.wait, daemon=True).start()
        self.children.append(proc)
        (self.old / "data" / (name + ".pid")).write_text(str(proc.pid))
        return proc

    def old_stop(self):
        """The move's stop step, in this machine's environment and nothing else of this run's."""
        with mock.patch.dict(os.environ, self.env, clear=True):
            return app_move._stop_old_board(self.old, self.board)

    def old_stop_alone(self, command):
        """The same command run on its own, as the old folder's own terminal would run it."""
        return subprocess.run(command, cwd=str(self.old), env=self.env, capture_output=True, text=True,
                              stdin=subprocess.DEVNULL, timeout=60)


class StandInStopTest(unittest.TestCase):
    def setUp(self):
        self.m = Machine()
        self.addCleanup(self.m.clean)
        self.old = self.m.old
        (self.old / "data" / ".venv" / "bin").mkdir(parents=True)
        (self.old / "data" / ".venv" / "bin" / "python3").symlink_to(sys.executable)
        (self.old / "facilitator").write_text(STAND_IN_STOP)
        self.server, self.operator = self.m.spawn("server"), self.m.spawn("operator")

    def test_the_old_stop_cannot_reach_chrome_and_everything_else_it_stops_is_stopped(self):
        m = self.m
        self.assertIsNone(m.old_stop())
        # no program of the stand-in Chrome (osascript) or its open was run, by any of the three ways
        self.assertEqual(m.chrome_calls(), [])
        said = m.stop_lines()
        self.assertEqual([line for line in said if not line.startswith(("PATH", "osascript"))], [
            "server stopped", "operator stopped",
            "chrome which: ended 1 with ''", "chrome name: ended 1 with ''", "chrome shell: ended 1 with ''",
            f"tailscale {m.tools}/tailscale", "done"])
        self.assertIsNotNone(self.server.wait(timeout=10))
        self.assertIsNotNone(self.operator.wait(timeout=10))

    def test_the_same_stop_on_its_own_does_reach_chrome(self):
        # the control: nothing in front of the stand-in Chrome, so each of the three ways reaches it
        m = self.m
        done = m.old_stop_alone([sys.executable, str(self.old / "facilitator"), "stop"])
        self.assertEqual((done.returncode, done.stdout), (0, "Board stopped.\n"), done.stderr)
        self.assertEqual(m.chrome_calls(), ["osascript 2"] * 3)
        said = m.stop_lines()
        self.assertEqual([line for line in said if line.startswith("chrome")],
                         ["chrome which: ended 0 with 'NOTRUNNING\\n'", "chrome name: ended 0 with 'NOTRUNNING\\n'",
                          "chrome shell: ended 0 with 'NOTRUNNING\\n'"])
        self.assertEqual(said[-2:], [f"tailscale {m.tools}/tailscale", "done"])

    def test_the_old_stop_finds_the_failing_osascript_first_and_its_own_path_after_it(self):
        m = self.m
        m.old_stop()
        said = m.stop_lines()
        path = next(line for line in said if line.startswith("PATH ")).split(" ", 1)[1]
        shim, _, rest = path.partition(os.pathsep)
        self.assertEqual(rest, m.env["PATH"], "the PATH the move was given follows, as it was")
        found = next(line for line in said if line.startswith("osascript ")).split(" ", 1)[1]
        self.assertEqual(found, f"{shim}/osascript")
        self.assertNotEqual(shim, str(m.tools))

    def test_the_move_runs_the_stop_with_its_own_environment_unchanged(self):
        m = self.m
        with mock.patch.dict(os.environ, m.env, clear=True):
            before = dict(os.environ)
            app_move._stop_old_board(self.old, m.board)
            self.assertEqual(dict(os.environ), before)


class TheBlockTest(unittest.TestCase):
    """The folder in front on PATH, looked at while the stop runs, with the stop itself replaced."""

    def setUp(self):
        self.m = Machine()
        self.addCleanup(self.m.clean)
        (self.m.old / "data").mkdir(parents=True)
        self.seen = []

    def run_stop(self, environ, code=0, error=None, said=""):
        """_stop_old_board with its subprocess replaced by one that records what the block looked
        like while it ran: the PATH it was given, the block's file, its bytes and its mode."""
        def stop(command, **options):
            first = options["env"]["PATH"].split(os.pathsep)[0]
            program = Path(first) / "osascript"
            self.seen.append({"command": command, "path": options["env"]["PATH"], "folder": first,
                              "bytes": program.read_bytes(), "executable": os.access(program, os.X_OK),
                              "files": sorted(os.listdir(first)),
                              "returned": REAL_RUN([str(program), "-e", "anything"], capture_output=True, text=True)})
            if error:
                raise error
            return subprocess.CompletedProcess(command, code, said, "")
        with mock.patch.dict(os.environ, environ, clear=True), mock.patch.object(app_move.subprocess, "run", stop):
            return app_move._stop_old_board(self.m.old, self.m.board)

    def test_the_folder_holds_one_text_file_for_sh_that_only_fails(self):
        self.run_stop({"PATH": "/usr/bin:/bin"})
        seen = self.seen[0]
        # in the board's own data/, never the system's temporary folder
        self.assertEqual(seen["folder"], str(self.m.board / "data" / app_move.STOP_TOOLS))
        self.assertEqual(seen["files"], ["osascript"])
        # a text file for sh, not a program built for one kind of Mac: the same on an Intel and an Apple silicon Mac
        self.assertEqual(seen["bytes"], b"#!/bin/sh\nexit 1\n")
        self.assertTrue(seen["executable"])
        self.assertEqual((seen["returned"].returncode, seen["returned"].stdout, seen["returned"].stderr), (1, "", ""))
        self.assertEqual(seen["command"][1:], [str(self.m.old / "facilitator"), "stop"])

    def test_the_folder_comes_before_the_whole_of_the_path_it_was_given(self):
        self.run_stop({"PATH": f"/usr/local/bin{os.pathsep}/usr/bin{os.pathsep}/bin"})
        seen = self.seen[0]
        self.assertEqual(seen["path"], f"{seen['folder']}{os.pathsep}/usr/local/bin{os.pathsep}/usr/bin{os.pathsep}/bin")

    def test_without_a_path_the_default_path_follows_the_folder(self):
        self.run_stop({"HOME": str(self.m.home)})
        seen = self.seen[0]
        self.assertEqual(seen["path"], f"{seen['folder']}{os.pathsep}{os.defpath}")

    def test_the_folder_is_gone_when_the_stop_ends_fails_or_runs_too_long(self):
        self.run_stop({"PATH": "/usr/bin:/bin"})
        self.assertFalse(Path(self.seen[-1]["folder"]).exists(), "after a stop that ended")
        with self.assertRaises(app_move.Refused) as failed:
            self.run_stop({"PATH": "/usr/bin:/bin"}, code=1, said="it did not stop\n")
        self.assertEqual(failed.exception.headline, f"The old board in {self.m.old} could not be stopped: it did not stop")
        self.assertFalse(Path(self.seen[-1]["folder"]).exists(), "after a stop that failed")
        with self.assertRaises(app_move.Refused) as slow:
            self.run_stop({"PATH": "/usr/bin:/bin"}, error=subprocess.TimeoutExpired(["facilitator", "stop"], 60))
        self.assertEqual(slow.exception.headline, app_move.STOP_FAILED)
        self.assertFalse(Path(self.seen[-1]["folder"]).exists(), "after a stop that ran too long")
        self.assertEqual(os.listdir(self.m.board / "data"), [], "nothing was left in the board's data/")
        self.assertEqual(os.listdir(self.m.root / "tmp"), [], "nothing was made in the temporary folder")

    def test_a_folder_left_by_a_stop_that_was_cut_off_is_made_afresh(self):
        left = self.m.board / "data" / app_move.STOP_TOOLS
        left.mkdir()
        script(left / "osascript", "#!/bin/sh\necho CLOSED\n")
        (left / "open").write_text("left over")
        self.run_stop({"PATH": "/usr/bin:/bin"})
        seen = self.seen[0]
        self.assertEqual((seen["files"], seen["bytes"]), (["osascript"], b"#!/bin/sh\nexit 1\n"))
        self.assertEqual(seen["returned"].returncode, 1)
        self.assertFalse(left.exists())

    def test_a_folder_that_cannot_be_made_refuses_the_step_and_the_old_stop_is_not_run(self):
        # the stop would otherwise run with Chrome open to it, and macOS would ask
        data = self.m.board / "data"
        data.chmod(0o500)
        self.addCleanup(data.chmod, 0o700)
        with mock.patch.object(app_move.subprocess, "run") as ran:
            with self.assertRaises(app_move.Refused) as refused:
                app_move._stop_old_board(self.m.old, self.m.board)
        ran.assert_not_called()
        self.assertEqual(refused.exception.headline, app_move.STOP_FAILED)
        self.assertTrue(refused.exception.raw.startswith("[Errno 13] Permission denied"), refused.exception.raw)
        self.assertEqual(os.listdir(data), [])


# the old versions whose own command is run: (the commit, where that version keeps run.config.json).
# Oct 2 is the first with a stop and keeps its files at the top; the others keep them in data/.
# Oct 19 is the first with the stop that asks a running Facilitator app to quit; Oct 23 is
# v0.3.18, which asks Chrome whether or not the board was running; Oct 27 is the first with the
# board's own stop that asks Chrome nothing; Oct 29 is the first where the board's server names
# /usr/bin/osascript itself, which no stop reaches; Nov 2 is the last that controls Chrome
VERSIONS = (("dac44e74a", "run.config.json"), ("e5332ebe8", "data/run.config.json"),
            ("f8b6400fe", "data/run.config.json"), ("994fac70b", "data/run.config.json"),
            ("454693e7c", "data/run.config.json"), ("d98d93530", "data/run.config.json"))


def commit_present(commit):
    done = subprocess.run(["git", "-C", str(REPO), "cat-file", "-e", f"{commit}^{{commit}}"], capture_output=True)
    return done.returncode == 0


@unittest.skipUnless(sys.platform == "darwin", "the old stop is macOS's")
class OldVersionsTest(unittest.TestCase):
    def setUp(self):
        self.m = Machine()
        self.addCleanup(self.m.clean)
        self.port = free_pair()
        # Chrome with one window open, showing only the old board's page
        self.m.chrome_says(f"42\thttp://127.0.0.1:{self.port}/")

    def make_old(self, commit, config):
        old = self.m.old
        old.mkdir()
        archive = subprocess.run(f'git -C "{REPO}" archive {commit} | tar -x -C "{old}"', shell=True,
                                 capture_output=True, text=True)
        self.assertEqual(archive.returncode, 0, archive.stderr)
        (old / "data").mkdir(exist_ok=True)
        (old / config).write_text(json.dumps({"port": self.port, "log_level": "error", "lanes": []}))

    def old_command(self):
        return [sys.executable, str(self.m.old / "facilitator"), "stop"]

    def check_version(self, commit, config):
        m = self.m
        self.make_old(commit, config)
        # the control, on its own: the old stop asks the stand-in Chrome, and closes its window
        alone = m.old_stop_alone(self.old_command())
        self.assertEqual(alone.returncode, 0, alone.stdout + alone.stderr)
        self.assertEqual(alone.stdout, "Board was not running.\nWindow closed.\n", alone.stderr)
        self.assertEqual(m.chrome_calls(), ["osascript 2", "osascript 4"], "asked for the windows, then closed one")
        m.chrome_log.write_text("")
        # the move's stop step: the stand-in Chrome is never reached, and the stop ends as it does
        # when Chrome cannot be asked
        outputs = []

        def spy(*args, **options):
            done = REAL_RUN(*args, **options)
            outputs.append(done)
            return done
        with mock.patch.object(app_move.subprocess, "run", spy):
            self.assertIsNone(m.old_stop())
        self.assertEqual(m.chrome_calls(), [])
        self.assertEqual(len(outputs), 1)
        self.assertEqual((outputs[0].returncode, outputs[0].stdout, outputs[0].stderr),
                         (0, "Board was not running.\nCould not ask Chrome; close the board window yourself.\n", ""))
        # tailscale, if read at all, was only read
        try:
            calls = [json.loads(line) for line in (m.fake_tailscale / "calls.jsonl").read_text().splitlines() if line]
        except OSError:
            calls = []
        for call in calls:
            self.assertIn(call, (["status", "--json"], ["serve", "status", "--json"]))


def add_version_tests():
    for commit, config in VERSIONS:
        def test(self, commit=commit, config=config):
            if not commit_present(commit):
                self.skipTest(f"needs {commit} in this checkout's history")
            self.check_version(commit, config)
        test.__name__ = f"test_the_stop_of_{commit}_cannot_reach_chrome"
        setattr(OldVersionsTest, test.__name__, test)


add_version_tests()


if __name__ == "__main__":
    unittest.main()
