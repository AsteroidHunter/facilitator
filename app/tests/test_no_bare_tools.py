"""On a Mac without Apple's developer tools, the board starts neither git nor
python3 from /usr/bin, where macOS keeps stand-ins that open a window asking to
install the tools.

  mac_tools   git is missing and the Python is the folder's own while
              xcode-select -p fails; both are found as before while it passes;
              a git or python3 outside the stand-ins' folder is always used
  server      the daily update look, the worktree listing and the commands the
              board starts (the Update button, the three-day stop) run nothing
              of the stand-ins' and start the folder's own Python

The stand-ins here are files in a temporary folder that the variable
FACILITATOR_MAC_STUB_DIR names: each git or python3 there only writes a marker
file and exits 1, and its xcode-select fails or passes as the test says.

    python3 -m unittest tests/test_no_bare_tools.py
"""

import atexit
import importlib.util
import os
import shutil
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import mac_tools  # noqa: E402


def _load_server():
    logs = tempfile.mkdtemp(prefix="bare-tools-logs-")
    atexit.register(shutil.rmtree, logs, True)
    os.environ["FACILITATOR_LOG_DIR"] = logs
    spec = importlib.util.spec_from_file_location("facilitator_server_bare_tools", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()


def script(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("#!/bin/sh\n" + text)
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


class Stand(unittest.TestCase):
    """A folder of stand-ins on PATH, and a folder for the board's own files."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="bare-tools-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.bin = self.root / "bin"
        self.marker = self.root / "marker"
        self.asked = self.root / "asked"
        self.tools = self.root / "tools-installed"
        script(self.bin / "xcode-select", f'echo asked >> "{self.asked}"\n[ -e "{self.tools}" ]\n')
        for name in ("git", "python3"):
            script(self.bin / name, f'echo "{name} $*" >> "{self.marker}"\nexit 1\n')
        env = {"PATH": f"{self.bin}{os.pathsep}/bin", mac_tools.STUB_DIR_VARIABLE: str(self.bin)}
        patcher = mock.patch.dict(os.environ, env)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.venv = script(self.root / "folder" / "data" / ".venv" / "bin" / "python3", "exit 0\n")
        venv = mock.patch.object(mac_tools, "VENV_PYTHON", self.venv)
        venv.start()
        self.addCleanup(venv.stop)
        mac_tools.forget()
        self.addCleanup(mac_tools.forget)

    def tools_installed(self):
        self.tools.write_text("")
        mac_tools.forget()

    def ran(self):
        return self.marker.read_text().splitlines() if self.marker.exists() else []


class MacTools(Stand):
    def test_without_the_tools_git_is_missing_and_the_python_is_the_folders_own(self):
        self.assertFalse(mac_tools.dev_tools_present())
        self.assertIsNone(mac_tools.real_git())
        self.assertEqual(mac_tools.command_python(), str(self.venv))
        self.assertEqual(self.ran(), [], "nothing of the stand-ins' was started")

    def test_with_no_folder_python_the_last_choice_is_the_python_running_this(self):
        self.venv.unlink()
        self.assertEqual(mac_tools.command_python(), sys.executable)

    def test_with_the_tools_both_are_found_as_before(self):
        self.tools_installed()
        self.assertTrue(mac_tools.dev_tools_present())
        self.assertEqual(mac_tools.real_git(), str(self.bin / "git"))
        self.assertEqual(mac_tools.command_python(), str(self.bin / "python3"))

    def test_a_git_or_python3_outside_the_standins_folder_is_used_without_the_tools(self):
        other = self.root / "other"
        for name in ("git", "python3"):
            script(other / name, "exit 0\n")
        with mock.patch.dict(os.environ, {"PATH": f"{other}{os.pathsep}{os.environ['PATH']}"}):
            self.assertEqual(mac_tools.real_git(), str(other / "git"))
            self.assertEqual(mac_tools.command_python(), str(other / "python3"))

    def test_a_virtual_environments_python_is_passed_over(self):
        env = self.root / "somevenv"
        script(env / "bin" / "python3", "exit 0\n")
        (env / "pyvenv.cfg").write_text("home = /x\n")
        plain = script(self.root / "plain" / "python3", "exit 0\n")
        path = os.pathsep.join([str(env / "bin"), str(plain.parent), os.environ["PATH"]])
        with mock.patch.dict(os.environ, {"PATH": path}):
            self.assertEqual(mac_tools.command_python(), str(plain))

    def test_xcode_select_is_asked_once_when_yes_and_again_after_a_while_when_no(self):
        for _ in range(3):
            mac_tools.dev_tools_present()
        self.assertEqual(len(self.asked.read_text().split()), 1, "a no is kept for a while")
        later = mac_tools.time.monotonic() + mac_tools.ASK_AGAIN + 1
        with mock.patch.object(mac_tools.time, "monotonic", return_value=later):
            self.assertFalse(mac_tools.dev_tools_present())
        self.assertEqual(len(self.asked.read_text().split()), 2)
        self.tools_installed()
        self.assertTrue(mac_tools.dev_tools_present())
        self.assertTrue(mac_tools.dev_tools_present())
        self.assertEqual(len(self.asked.read_text().split()), 3, "a yes is kept")


class Server(Stand):
    def test_the_update_look_starts_no_git(self):
        self.assertEqual(S._update_checkout(), "notcheckout")
        self.assertIsNone(S._update_git("rev-parse", "--show-toplevel"))
        self.assertEqual(self.ran(), [])

    def test_the_update_look_still_asks_git_when_the_tools_are_there(self):
        self.tools_installed()
        self.assertEqual(S._update_checkout(), "notcheckout")
        self.assertEqual(len(self.ran()), 1, "the first git command ran: " + repr(self.ran()))

    def test_the_worktree_listing_starts_no_git(self):
        folder = self.root / "lane"
        folder.mkdir()
        self.assertIsNone(S._wt_list(folder))
        with mock.patch.object(S, "_lane_pwds", lambda: {"lane": str(folder)}), \
                mock.patch.object(S, "_lane_server", lambda lane: None), mock.patch.dict(S._WT_CACHE, clear=True):
            self.assertEqual(S._lane_worktrees("lane"), {"current": "", "names": []})
        self.assertEqual(self.ran(), [])

    def test_the_worktree_listing_still_asks_git_when_the_tools_are_there(self):
        self.tools_installed()
        folder = self.root / "lane"
        folder.mkdir()
        self.assertIsNone(S._wt_list(folder), "the stand-in's exit 1 is a folder with no repository")
        self.assertEqual(len(self.ran()), 1)

    def test_the_commands_the_board_starts_run_on_the_folders_own_python(self):
        self.assertEqual(S._command_python(), str(self.venv))
        started = []

        class Child:
            def __init__(self, argv, **kw):
                started.append(argv)

            def poll(self):
                return None

            def wait(self):
                return 0

        with mock.patch.object(S.subprocess, "Popen", Child), mock.patch.object(S, "_idle_stop_ended", lambda proc: None), \
                mock.patch.object(S, "_info", lambda *a, **k: None), mock.patch.object(S, "IDLE_STOP_MARK", self.root / "idle"):
            S._idle_stop()
        self.assertEqual(started[0][:3], [str(self.venv), str(S.HERE / "facilitator"), "stop"])
        self.assertEqual(self.ran(), [])


if __name__ == "__main__":
    unittest.main()
