"""J4, app size: `du -sk` of the .app, the size of a zip of it made with
`ditto -c -k --keepParent`, and its file count, counted here. Python stays outside
both apps (the board's .venv and Homebrew's Python), so it is not counted.
"""

import os
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402


def main():
    args = common.parser("J4: app size").parse_args()
    common.detach_if_asked(args)
    out = common.Out(args, "j4_size")
    bundle = Path(args.bundle)
    if not bundle.is_dir():
        raise common.MeasureError("no such bundle")
    info = common.fixture_info(args.fixture)
    scratch = Path(info["fixture"]) / "measure"
    scratch.mkdir(exist_ok=True)
    kbs, zips, counts = [], [], []
    for run in range(1, args.runs + 1):
        du = subprocess.run(["/usr/bin/du", "-sk", str(bundle)], capture_output=True, text=True, check=True)
        kb = int(du.stdout.split()[0])
        archive = scratch / f"j4-{run}.zip"
        subprocess.run(["/usr/bin/ditto", "-c", "-k", "--keepParent", str(bundle), str(archive)], check=True)
        zipped = archive.stat().st_size
        archive.unlink()
        files = links = 0
        for folder, dirs, names in os.walk(bundle):
            for name in names + [d for d in dirs if os.path.islink(os.path.join(folder, d))]:
                if os.path.islink(os.path.join(folder, name)):
                    links += 1
                else:
                    files += 1
        kbs.append(kb)
        zips.append(zipped)
        counts.append(files)
        out.sample(run=run, du_kb=kb, zip_bytes=zipped, files=files, symlinks=links)
    out.summary(engine=args.engine, medians={"du_kb": common.median(kbs), "zip_bytes": common.median(zips),
                                             "files": common.median(counts)},
                samples={"du_kb": kbs, "zip_bytes": zips, "files": counts})
    return 0


if __name__ == "__main__":
    sys.exit(common.run_main(main, "j4_size"))
