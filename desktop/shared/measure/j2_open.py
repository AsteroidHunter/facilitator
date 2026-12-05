"""J2, speed to open: from the hook's t0 (cold, warm) or t (reopen, reload) to the
epoch_ms of the app's `usable` line (root S13's clock), four ways:

    cold    no board running; the app starts one
    warm    the fixture's server started first, the way make_fixture.py --judging
            starts it; the app attaches; the server is stopped with SIGTERM after
    reopen  the app running with its window closed (close-window), then reopen
    reload  reload in a running window

One untimed launch first warms this script's own browser profile. Three runs of
each, five when the three differ by more than 20%. Guardrails from the draft: cold
usable within 10 s, reload within 5 s.
"""

import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402

COLD_LIMIT_MS = 10000
RELOAD_LIMIT_MS = 5000


def main():
    args = common.parser("J2: speed to open").parse_args()
    common.detach_if_asked(args)
    out = common.Out(args, "j2_open")
    info = common.fixture_info(args.fixture)
    port = info["port"]
    env, env_file, profile = common.launch_env(info, "j2")
    engine, bundle = args.engine, args.bundle
    if not common.ports_free(port):
        raise common.MeasureError("the judging fixture's ports are not free")

    def launch():
        got = common.hook(engine, "launch", "--bundle", bundle, "--env-file", env_file, profile=profile)
        line = common.wait_usable(env, engine, "launch", got["t0"])
        return got, line

    def runs(kind, one):
        values, n, i = [], args.runs, 0
        while i < n:
            values.append(one(i + 1))
            i += 1
            if i == n == args.runs and common.spread_over(values):
                n = max(n, 5)
        return values

    # the untimed warm-up
    got, line = launch()
    out.sample(kind="warm-up", pid=got["pid"], usable=bool(line))
    common.quit_app(engine, profile, got["pid"], port)

    def cold(run):
        if not common.wait_ports_free(port, 15):
            raise common.MeasureError("the fixture's ports stayed held before a cold launch")
        got, line = launch()
        ms = line["epoch_ms"] - got["t0"] if line else None
        out.sample(kind="cold", run=run, t0=got["t0"], usable_epoch_ms=line and line["epoch_ms"], ms=ms)
        _, gone, free = common.quit_app(engine, profile, got["pid"], port)
        if not (gone and free):
            raise common.MeasureError("the app or its server did not stop after a cold run")
        return ms

    def warm(run):
        server = common.start_board(info)
        try:
            got, line = launch()
            ms = line["epoch_ms"] - got["t0"] if line else None
            out.sample(kind="warm", run=run, t0=got["t0"], usable_epoch_ms=line and line["epoch_ms"], ms=ms)
            common.quit_app(engine, profile, got["pid"], port, owned=False)
        finally:
            common.stop_board(server, port)
        return ms

    cold_ms = runs("cold", cold)
    warm_ms = runs("warm", warm)

    got, line = launch()
    pid = got["pid"]
    try:
        def reopen(run):
            common.hook(engine, "close-window", profile=profile)
            time.sleep(2.0)
            answer = common.hook(engine, "reopen", profile=profile)
            line = common.wait_usable(env, engine, "reopen", answer["t"])
            ms = line["epoch_ms"] - answer["t"] if line else None
            out.sample(kind="reopen", run=run, t=answer["t"], usable_epoch_ms=line and line["epoch_ms"], ms=ms)
            time.sleep(1.0)
            return ms

        def reload(run):
            answer = common.hook(engine, "reload", profile=profile)
            line = common.wait_usable(env, engine, "reload", answer["t"])
            ms = line["epoch_ms"] - answer["t"] if line else None
            out.sample(kind="reload", run=run, t=answer["t"], usable_epoch_ms=line and line["epoch_ms"], ms=ms)
            time.sleep(1.0)
            return ms

        reopen_ms = runs("reopen", reopen)
        reload_ms = runs("reload", reload)
    finally:
        common.quit_app(engine, profile, pid, port)

    medians = {k: common.median(v) for k, v in
               (("cold", cold_ms), ("warm", warm_ms), ("reopen", reopen_ms), ("reload", reload_ms))}
    missed = []
    if medians["cold"] is None or medians["cold"] > COLD_LIMIT_MS:
        missed.append("cold start usable within 10 s")
    if medians["reload"] is None or medians["reload"] > RELOAD_LIMIT_MS:
        missed.append("reload usable within 5 s")
    out.summary(engine=engine, medians_ms=medians,
                samples_ms={"cold": cold_ms, "warm": warm_ms, "reopen": reopen_ms, "reload": reload_ms},
                guardrails_missed=missed)
    return 0


if __name__ == "__main__":
    sys.exit(common.run_main(main, "j2_open"))
