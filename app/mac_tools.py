"""Which of the Mac's own command line tools can be run.

macOS keeps stand-ins for python3 and git in /usr/bin. On a Mac without Apple's
developer tools, running either one opens a window asking to install them, so
the board, the command and the installer treat those two as missing when
`xcode-select -p` fails, and use the folder's own Python instead.

FACILITATOR_MAC_STUB_DIR names another folder as the one holding the stand-ins.
Tests set it so that fake git and python3 files count as the stand-ins; nothing
else sets it.

Python standard library only, and runs on the python3 macOS ships (3.9)."""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

STUB_DIR_VARIABLE = "FACILITATOR_MAC_STUB_DIR"
STUB_DIR = "/usr/bin"
# a "no" is asked again after this long, so tools installed while the board
# runs are found without restarting it; a "yes" stays
ASK_AGAIN = 30.0

HERE = Path(__file__).resolve().parent
VENV_PYTHON = HERE.parent / "data" / ".venv" / "bin" / "python3"

_asked = None    # (answer, when) of the last xcode-select -p


def _stub_dir() -> str:
    return os.path.normpath(os.environ.get(STUB_DIR_VARIABLE) or STUB_DIR)


def forget() -> None:
    """Ask xcode-select again at the next call (for tests)."""
    global _asked
    _asked = None


def dev_tools_present() -> bool:
    """Whether Apple's developer tools are installed: xcode-select -p succeeds.
    Always True off a Mac, where there are no stand-ins to avoid."""
    global _asked
    if sys.platform != "darwin" and not os.environ.get(STUB_DIR_VARIABLE):
        return True
    now = time.monotonic()
    if _asked is None or (not _asked[0] and now - _asked[1] >= ASK_AGAIN):
        command = shutil.which("xcode-select") or "/usr/bin/xcode-select"
        try:
            done = subprocess.run([command, "-p"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL, timeout=10)
            answer = done.returncode == 0
        except (OSError, subprocess.SubprocessError):
            answer = False
        _asked = (answer, now)
    return _asked[0]


def _is_stub(found: str) -> bool:
    return os.path.dirname(os.path.normpath(found)) == _stub_dir()


def _runnable(name: str) -> str | None:
    """The first name on PATH, unless it is one of the stand-ins and there are
    no developer tools."""
    found = shutil.which(name)
    if found is None:
        return None
    if _is_stub(found) and not dev_tools_present():
        return None
    return found


def _in_venv(found: str) -> bool:
    """Whether a python3 belongs to a virtual environment, by the pyvenv.cfg
    beside its bin folder."""
    return os.path.exists(os.path.join(os.path.dirname(os.path.dirname(found)), "pyvenv.cfg"))


def real_git() -> str | None:
    """The path of a git that can be run, or None."""
    return _runnable("git")


def command_python() -> str:
    """The Python the board starts the command on: the first python3 on PATH
    that can be run and is not a virtual environment's, since an update may
    build the folder's own .venv again while it runs (a cloned folder on a Mac
    with the tools starts what it did before); else the folder's own
    data/.venv/bin/python3, which is what a Mac without the tools has; else
    the Python running this."""
    for entry in os.environ.get("PATH", os.defpath).split(os.pathsep):
        found = os.path.join(entry or ".", "python3")
        if (os.path.isfile(found) and os.access(found, os.X_OK) and not _in_venv(found)
                and not (_is_stub(found) and not dev_tools_present())):
            return found
    if os.access(VENV_PYTHON, os.X_OK):
        return str(VENV_PYTHON)
    return sys.executable
