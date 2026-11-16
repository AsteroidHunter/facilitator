#!/usr/bin/env python3
"""The app icon both builds share: the board's mark as a Mac icon, the rounded tile with
a transparent margin and a drop shadow on Apple's 1024 px grid,
app/assets/m-icon-mac-1024.png (drawn by app/tools/squid-logo/build_logo.py, which
cites Apple's numbers), turned into desktop/shared/build/facilitator.icns with macOS's
own sips and iconutil (root S1). A Python script because the builders' commands
include no sh or bash.

    <worktree>/.venv/bin/python3 desktop/shared/icon/make_icns.py

Prints the sizes it wrote. Every slot, the 1024 px one included, is scaled from the 1024
px picture, which keeps its alpha channel, so the margin stays transparent at every size.
"""

import json
import shutil
import subprocess
import sys
from pathlib import Path

WORKTREE = Path(__file__).resolve().parents[3]
SOURCE = WORKTREE / "app" / "assets" / "m-icon-mac-1024.png"
BUILD = WORKTREE / "desktop" / "shared" / "build"
ICONSET = BUILD / "facilitator.iconset"
ICNS = BUILD / "facilitator.icns"
POINTS = (16, 32, 128, 256, 512)


def main():
    if not SOURCE.is_file():
        print(json.dumps({"error": "app/assets/m-icon-mac-1024.png is missing"}))
        return 1
    if ICONSET.exists():
        shutil.rmtree(ICONSET)
    ICONSET.mkdir(parents=True)
    wrote = []
    for points in POINTS:
        for scale in (1, 2):
            pixels = points * scale
            name = f"icon_{points}x{points}" + ("@2x" if scale == 2 else "") + ".png"
            subprocess.run(["/usr/bin/sips", "-z", str(pixels), str(pixels), str(SOURCE),
                            "--out", str(ICONSET / name)], check=True, capture_output=True)
            wrote.append({"file": name, "pixels": pixels})
    done = subprocess.run(["/usr/bin/iconutil", "-c", "icns", str(ICONSET), "-o", str(ICNS)],
                          capture_output=True, text=True)
    if done.returncode != 0:
        print(json.dumps({"error": "iconutil failed", "iconutil_exit": done.returncode,
                          "stderr": done.stderr.strip()[-300:]}))
        return 1
    print(json.dumps({"icns": str(ICNS.relative_to(WORKTREE)), "bytes": ICNS.stat().st_size,
                      "iconutil_exit": done.returncode, "sizes": wrote}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
