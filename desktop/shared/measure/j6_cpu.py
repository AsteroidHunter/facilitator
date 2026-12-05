"""J6, idle CPU: the CPU time the processes of J3's list use over 60 seconds, after a
30-second settle following `usable`, as a percent of one core; the guard and the
server apart. Three runs, five when they differ by more than 20%. Guardrail from
the draft: under 5% of one core.
"""

import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402

SETTLE_S = 30
WINDOW_S = 60
LIMIT_PERCENT = 5.0


def cpu(pids):
    rows = common.ps_rows(pids)
    return {p: r["cpu_s"] for p, r in rows.items()}


def main():
    args = common.parser("J6: idle CPU").parse_args()
    common.detach_if_asked(args)
    out = common.Out(args, "j6_cpu")
    info = common.fixture_info(args.fixture)
    port = info["port"]
    env, env_file, profile = common.launch_env(info, "j6")
    engine, bundle = args.engine, args.bundle
    percents = []
    n, run = args.runs, 0
    while run < n:
        run += 1
        if not common.wait_ports_free(port, 15):
            raise common.MeasureError("the fixture's ports stayed held before a launch")
        got = common.hook(engine, "launch", "--bundle", bundle, "--env-file", env_file, profile=profile)
        pid, t0 = got["pid"], got["t0"]
        try:
            if not common.wait_usable(env, engine, "launch", t0):
                raise common.MeasureError("the board never became usable")
            time.sleep(SETTLE_S)
            pids = [p for p, _ in common.app_pids(engine, bundle, t0, profile)]
            server, guard = common.board_pids(port)
            board = [p for p in (server, guard) if p]
            before, board_before = cpu(pids), cpu(board)
            began = time.monotonic()
            time.sleep(WINDOW_S)
            after, board_after = cpu(pids), cpu(board)
            elapsed = time.monotonic() - began
            used = sum(after[p] - before[p] for p in before if p in after)
            percent = round(100.0 * used / elapsed, 3)
            percents.append(percent)
            out.sample(run=run, percent_of_one_core=percent, cpu_s=round(used, 3), window_s=round(elapsed, 2),
                       processes=len(pids), counted=len([p for p in before if p in after]),
                       guard_percent=round(100.0 * (board_after.get(guard, 0) - board_before.get(guard, 0)) / elapsed, 3)
                       if guard in board_before else None,
                       server_percent=round(100.0 * (board_after.get(server, 0) - board_before.get(server, 0)) / elapsed, 3)
                       if server in board_before else None)
        finally:
            common.quit_app(engine, profile, pid, port)
        if run == n == args.runs and common.spread_over(percents):
            n = max(n, 5)
    med = common.median(percents)
    out.summary(engine=engine, median_percent_of_one_core=med, samples=percents,
                guardrails_missed=[] if med is not None and med < LIMIT_PERCENT else ["idle CPU under 5% of one core"])
    return 0


if __name__ == "__main__":
    sys.exit(common.run_main(main, "j6_cpu"))
