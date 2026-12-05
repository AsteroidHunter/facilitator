#!/usr/bin/env python3
"""Write desktop/shared/MANIFEST.sha256: one "<sha256>  <path>" line per file under
desktop/shared/ except build/, __pycache__/ and the manifest itself, paths relative
to the worktree's root, sorted, in the form `shasum -a 256 -c` reads. The Tauri
build copies the folder and checks every line (root step 3.1).

    <worktree>/.venv/bin/python3 desktop/shared/write_manifest.py
"""

import hashlib
import json
import sys
from pathlib import Path

WORKTREE = Path(__file__).resolve().parents[2]
SHARED = WORKTREE / "desktop" / "shared"
MANIFEST = SHARED / "MANIFEST.sha256"
SKIP_DIRS = {"build", "__pycache__"}


def files():
    for path in sorted(SHARED.rglob("*")):
        rel = path.relative_to(SHARED)
        if path.is_dir() or path == MANIFEST or any(part in SKIP_DIRS for part in rel.parts):
            continue
        if path.name == ".DS_Store":
            continue
        yield path


def main():
    lines = []
    for path in files():
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        lines.append(f"{digest}  {path.relative_to(WORKTREE).as_posix()}")
    lines.sort(key=lambda line: line.split("  ", 1)[1])
    MANIFEST.write_text("\n".join(lines) + "\n")
    print(json.dumps({"manifest": MANIFEST.relative_to(WORKTREE).as_posix(), "files": len(lines)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
