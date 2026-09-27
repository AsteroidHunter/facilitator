"""J3, memory: the sum of `ps` resident memory over the processes the hook's `pids`
lists (the app and every helper of this instance), 60 seconds after `usable` and
again after the scripted session (probes/session.js). That sum is the common number
for both builds. `footprint` is reported too, only when it read every process; the
guard and the server are reported apart, found from the port (lsof, then ps's ppid).

Each run is a cold launch on the judging fixture; three runs, five when they differ
by more than 20%. The session takes about ten minutes, so run it with --detach.
"""

import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402

IDLE_S = 60
SESSION_TIMEOUT_S = 20 * 60


def memory(engine, bundle, since, profile, port, scratch):
    pids = common.app_pids(engine, bundle, since, profile)
    rows = common.ps_rows([p for p, _ in pids])
    names = {p: n for p, n in pids}
    rss_kb = sum(r["rss_kb"] for r in rows.values())
    fp = common.footprint_bytes([p for p in rows], scratch)
    server, guard = common.board_pids(port)
    board = common.ps_rows([p for p in (server, guard) if p])
    return {
        "rss_kb": rss_kb,
        "processes": [{"pid": p, "name": names.get(p, ""), "rss_kb": r["rss_kb"],
                       "footprint_bytes": fp.get(p) if fp else None} for p, r in rows.items()],
        "footprint_bytes": sum(fp.values()) if fp else None,
        "footprint_read_all": fp is not None,
        "guard_rss_kb": board.get(guard, {}).get("rss_kb") if guard else None,
        "server_rss_kb": board.get(server, {}).get("rss_kb") if server else None,
    }


def main():
    args = common.parser("J3: memory").parse_args()
    common.detach_if_asked(args)
    out = common.Out(args, "j3_memory")
    info = common.fixture_info(args.fixture)
    port = info["port"]
    env, env_file, profile = common.launch_env(info, "j3")
    engine, bundle = args.engine, args.bundle
    scratch = Path(info["fixture"]) / "measure"
    session = common.probe_file("session.js")
    idle, after = [], []
    n, run = args.runs, 0
    while run < n:
        run += 1
        if not common.wait_ports_free(port, 15):
            raise common.MeasureError("the fixture's ports stayed held before a launch")
        got = common.hook(engine, "launch", "--bundle", bundle, "--env-file", env_file, profile=profile)
        pid, t0 = got["pid"], got["t0"]
        try:
            line = common.wait_usable(env, engine, "launch", t0)
            if not line:
                raise common.MeasureError("the board never became usable")
            time.sleep(IDLE_S)
            m = memory(engine, bundle, t0, profile, port, scratch)
            idle.append(m["rss_kb"])
            out.sample(kind="idle-60s", run=run, **m)
            summary = common.hook(engine, "probe", session, profile=profile, timeout=SESSION_TIMEOUT_S)
            m = memory(engine, bundle, t0, profile, port, scratch)
            after.append(m["rss_kb"])
            out.sample(kind="after-session", run=run, session_ms=(summary or {}).get("elapsedMs"),
                       session_steps=[{"step": s.get("step"), "ok": s.get("ok")} for s in (summary or {}).get("steps", [])],
                       **m)
        finally:
            common.quit_app(engine, profile, pid, port)
        if run == n == args.runs and (common.spread_over(idle) or common.spread_over(after)):
            n = max(n, 5)
    out.summary(engine=engine, medians_rss_kb={"idle_60s": common.median(idle), "after_session": common.median(after)},
                samples_rss_kb={"idle_60s": idle, "after_session": after},
                note="rss is the common number; footprint appears per sample only where it read every process")
    return 0


if __name__ == "__main__":
    sys.exit(common.run_main(main, "j3_memory"))
