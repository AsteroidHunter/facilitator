"""J9, quitting: the time from the hook's `quit-menu` (the app's own Quit item) to
both ports free, and from the hook's `kill` (SIGKILL to the app) to the server gone
(no listener on either port and the server's process ended), each measured from the
hook's `t`. Three runs of each, five when they differ by more than 20%.
"""

import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402

LIMIT_S = 30


def main():
    args = common.parser("J9: quitting").parse_args()
    common.detach_if_asked(args)
    out = common.Out(args, "j9_quit")
    info = common.fixture_info(args.fixture)
    port = info["port"]
    env, env_file, profile = common.launch_env(info, "j9")
    engine, bundle = args.engine, args.bundle

    def launch():
        if not common.wait_ports_free(port, 15):
            raise common.MeasureError("the fixture's ports stayed held before a launch")
        got = common.hook(engine, "launch", "--bundle", bundle, "--env-file", env_file, profile=profile)
        if not common.wait_usable(env, engine, "launch", got["t0"]):
            raise common.MeasureError("the board never became usable")
        return got

    def by_menu(run):
        got = launch()
        answer = common.hook(engine, "quit-menu", profile=profile)
        free = common.wait_ports_free(port, LIMIT_S)
        freed_at = int(time.time() * 1000)
        gone = common.wait_gone(got["pid"], LIMIT_S)
        ms = freed_at - answer["t"] if free else None
        out.sample(kind="quit-menu", run=run, t=answer["t"], ports_free_epoch_ms=freed_at if free else None,
                   ms=ms, app_gone=gone)
        return ms

    def by_kill(run):
        got = launch()
        server = common.listener_pid(port)
        answer = common.hook(engine, "kill", profile=profile)
        deadline = time.monotonic() + LIMIT_S
        gone_at = None
        while time.monotonic() < deadline:
            if (server is None or not common.pid_alive(server)) and common.ports_free(port):
                gone_at = int(time.time() * 1000)
                break
            time.sleep(0.05)
        ms = gone_at - answer["t"] if gone_at else None
        out.sample(kind="kill", run=run, t=answer["t"], server_gone_epoch_ms=gone_at, ms=ms,
                   app_gone=common.wait_gone(got["pid"], 5))
        return ms

    results = {}
    for kind, one in (("quit_menu", by_menu), ("kill", by_kill)):
        values, n, i = [], args.runs, 0
        while i < n:
            i += 1
            values.append(one(i))
            if i == n == args.runs and common.spread_over(values):
                n = max(n, 5)
        results[kind] = values
    out.summary(engine=engine, medians_ms={k: common.median(v) for k, v in results.items()}, samples_ms=results)
    return 0


if __name__ == "__main__":
    sys.exit(common.run_main(main, "j9_quit"))
