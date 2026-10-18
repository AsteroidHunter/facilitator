"""J11, build and change cost, the numbers taken after the first build (whose one
timing stands from the build itself, root J11):

    clean rebuild    the configured build output removed (download caches kept), then
                     the configured build command
    one-line change  one line appended to the configured file, the build command again,
                     and the file put back byte for byte
    toolchain size   du -sk of the configured toolchain folders
    html change      a comment appended to the fixture's copy of app/index.html, then the
                     hook's reload, to the `usable` line; the file put back after

    ... j11_build.py <the common options> --config desktop/<engine>/measure/j11.json

The config: {"clean_remove": [paths], "build": [argv], "change_file": path,
"change_line": text, "toolchain": [paths]}, every path relative to the worktree's
root and inside it. The build's own output goes to a file beside --out.
"""

import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402

BUILD_TIMEOUT_S = 1800


def inside(rel):
    path = (common.WORKTREE / rel).resolve()
    if common.WORKTREE.resolve() not in path.parents and path != common.WORKTREE.resolve():
        raise common.MeasureError(f"{rel} is not inside the worktree")
    return path


def build(argv, log):
    began = time.monotonic()
    with open(log, "a") as out:
        out.write(f"\n==== {time.strftime('%Y-%m-%dT%H:%M:%S')} {' '.join(argv)}\n")
        out.flush()
        done = subprocess.run(argv, cwd=str(common.WORKTREE), stdout=out, stderr=subprocess.STDOUT,
                              timeout=BUILD_TIMEOUT_S)
    return round(time.monotonic() - began, 2), done.returncode


def main():
    p = common.parser("J11: build and change cost")
    p.add_argument("--config", required=True)
    args = p.parse_args()
    common.detach_if_asked(args)
    out = common.Out(args, "j11_build")
    config = json.loads(Path(args.config).read_text())
    log = str(args.out) + ".build.log"
    engine, bundle = args.engine, args.bundle
    clean, change, html = [], [], []

    for run in range(1, args.runs + 1):
        for rel in config["clean_remove"]:
            path = inside(rel)
            if path.is_dir():
                shutil.rmtree(path)
            elif path.exists():
                path.unlink()
        seconds, code = build(config["build"], log)
        clean.append(seconds if code == 0 else None)
        out.sample(kind="clean-rebuild", run=run, seconds=seconds, exit=code)
        if code != 0:
            raise common.MeasureError("the clean rebuild failed; see the build log beside --out")

    target = inside(config["change_file"])
    original = target.read_bytes()
    for run in range(1, args.runs + 1):
        try:
            target.write_bytes(original + config["change_line"].encode())
            seconds, code = build(config["build"], log)
        finally:
            target.write_bytes(original)
        change.append(seconds if code == 0 else None)
        out.sample(kind="one-line-change", run=run, seconds=seconds, exit=code)
    # the build left in place is the build of the unchanged file
    seconds, code = build(config["build"], log)
    out.sample(kind="rebuild-unchanged", seconds=seconds, exit=code)

    sizes = {}
    for rel in config["toolchain"]:
        path = inside(rel)
        du = subprocess.run(["/usr/bin/du", "-sk", str(path)], capture_output=True, text=True)
        sizes[rel] = int(du.stdout.split()[0]) if du.returncode == 0 and du.stdout.strip() else None
    out.sample(kind="toolchain", du_kb=sizes, total_kb=sum(v for v in sizes.values() if v))

    info = common.fixture_info(args.fixture)
    port = info["port"]
    env, env_file, profile = common.launch_env(info, "j11")
    page = Path(info["board"]) / "app" / "index.html"
    page_original = page.read_bytes()
    got = common.hook(engine, "launch", "--bundle", bundle, "--env-file", env_file, profile=profile)
    try:
        if not common.wait_usable(env, engine, "launch", got["t0"]):
            raise common.MeasureError("the board never became usable")
        for run in range(1, args.runs + 1):
            try:
                changed_at = int(time.time() * 1000)
                page.write_bytes(page_original + f"\n<!-- j11 html change {run} -->\n".encode())
                answer = common.hook(engine, "reload", profile=profile)
                line = common.wait_usable(env, engine, "reload", answer["t"])
            finally:
                page.write_bytes(page_original)
            ms = line["epoch_ms"] - changed_at if line else None
            html.append(ms)
            out.sample(kind="html-change", run=run, changed_epoch_ms=changed_at, reload_t=answer["t"],
                       usable_epoch_ms=line and line["epoch_ms"], ms=ms)
            time.sleep(2.0)
    finally:
        common.quit_app(engine, profile, got["pid"], port)

    out.summary(engine=engine,
                medians={"clean_rebuild_s": common.median(clean), "one_line_change_s": common.median(change),
                         "html_change_to_usable_ms": common.median(html)},
                samples={"clean_rebuild_s": clean, "one_line_change_s": change, "html_change_to_usable_ms": html},
                toolchain_kb=sizes)
    return 0


if __name__ == "__main__":
    sys.exit(common.run_main(main, "j11_build"))
