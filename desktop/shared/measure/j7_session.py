"""Step 7.2's runner: the scripted session with frame-probe, the app's own captures
and the J1 proxy (root J1, J7):

    ... j7_session.py --engine electron|tauri --bundle <app> --fixture <judging fixture>
                      --out <file> --captures <folder> [--other-exit <file>] [--detach]

It launches the app cold on the judging fixture, installs probes/frame-probe.js,
runs probes/session.js through the hook while taking the app's own capture of its
window every 30 seconds, reads frame-probe.js again for the frame-gap counts, runs
probes/caret-probe.js, and quits. The session and the captures run side by side, so
the engine's channel must answer a capture while a probe is still running.
"""

import threading
import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402

CAPTURE_EVERY_S = 30
SESSION_TIMEOUT_S = 20 * 60


def main():
    p = common.parser("7.2: the scripted session")
    p.add_argument("--captures", required=True)
    args = p.parse_args()
    common.detach_if_asked(args)
    out = common.Out(args, "j7_session")
    info = common.fixture_info(args.fixture)
    port = info["port"]
    env, env_file, profile = common.launch_env(info, "j7")
    engine, bundle = args.engine, args.bundle
    captures = Path(args.captures)
    captures.mkdir(parents=True, exist_ok=True)
    if not common.wait_ports_free(port, 15):
        raise common.MeasureError("the fixture's ports are not free")

    got = common.hook(engine, "launch", "--bundle", bundle, "--env-file", env_file, profile=profile)
    try:
        if not common.wait_usable(env, engine, "launch", got["t0"]):
            raise common.MeasureError("the board never became usable")
        frames0 = common.hook(engine, "probe", common.probe_file("frame-probe.js"), profile=profile)
        out.sample(kind="frame-probe-installed", value=frames0)
        result = {}

        def session():
            try:
                result["value"] = common.hook(engine, "probe", common.probe_file("session.js"), profile=profile,
                                              timeout=SESSION_TIMEOUT_S)
            except Exception as error:   # reported with the summary
                result["error"] = f"{type(error).__name__}: {error}"

        runner = threading.Thread(target=session)
        runner.start()
        shots, n = [], 0
        while runner.is_alive():
            runner.join(timeout=CAPTURE_EVERY_S)
            if not runner.is_alive():
                break
            n += 1
            path = captures / f"capture-{n:03d}.png"
            try:
                answer = common.hook(engine, "capture", path, profile=profile)
                shots.append(str(path))
                out.sample(kind="capture", n=n, path=str(path), ok=bool(answer and answer.get("ok")))
            except common.MeasureError as error:
                out.sample(kind="capture", n=n, path=str(path), ok=False, error=str(error))
        out.sample(kind="session", value=result.get("value"), error=result.get("error"))
        frames = common.hook(engine, "probe", common.probe_file("frame-probe.js"), profile=profile)
        out.sample(kind="frame-probe", value=frames)
        caret = common.hook(engine, "probe", common.probe_file("caret-probe.js"), profile=profile, timeout=300)
        out.sample(kind="caret-probe", value=caret)
    finally:
        common.quit_app(engine, profile, got["pid"], port)

    session_value = result.get("value") or {}
    out.summary(engine=engine, session_ms=session_value.get("elapsedMs"),
                session_steps=[{"step": s.get("step"), "ok": s.get("ok"), "ms": s.get("ms")}
                               for s in session_value.get("steps", [])],
                frame_gaps={k: (frames or {}).get(k) for k in ("frames", "over50", "over100", "over250", "longestMs")},
                captures=len(shots), captures_folder=str(captures),
                caret={k: (caret or {}).get("all", {}).get(k) for k in ("measured", "medianGapPx", "maxGapPx")})
    return 0


if __name__ == "__main__":
    sys.exit(common.run_main(main, "j7_session"))
