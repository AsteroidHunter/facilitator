#!/usr/bin/env python3
"""The menu bar item's two images: the board's squid, app/assets/m-splash-squid.png,
scaled by macOS's own sips into desktop/shared/build/trayTemplate.png (18 pixels, the
menu bar's height in points) and trayTemplate@2x.png (36 pixels). The squid is RGBA
with real transparency, and macOS draws an image whose name ends in Template from its
alpha alone, in the menu bar's own colour, so scaling is all it takes. A Python
script because the builders' commands include no sh or bash.

    <worktree>/data/.venv/bin/python3 desktop/shared/icon/make_tray.py

Prints the files it wrote.
"""

import json
import subprocess
import sys
from pathlib import Path

WORKTREE = Path(__file__).resolve().parents[3]
SOURCE = WORKTREE / "app" / "assets" / "m-splash-squid.png"
BUILD = WORKTREE / "desktop" / "shared" / "build"
SIZES = (("trayTemplate.png", 18), ("trayTemplate@2x.png", 36))


def main():
    if not SOURCE.is_file():
        print(json.dumps({"error": "app/assets/m-splash-squid.png is missing"}))
        return 1
    BUILD.mkdir(parents=True, exist_ok=True)
    wrote = []
    for name, pixels in SIZES:
        done = subprocess.run(["/usr/bin/sips", "-z", str(pixels), str(pixels), str(SOURCE),
                               "--out", str(BUILD / name)], capture_output=True, text=True)
        if done.returncode != 0:
            print(json.dumps({"error": "sips failed", "file": name, "stderr": done.stderr.strip()[-300:]}))
            return 1
        wrote.append({"file": name, "pixels": pixels, "bytes": (BUILD / name).stat().st_size})
    print(json.dumps({"tray": wrote}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
