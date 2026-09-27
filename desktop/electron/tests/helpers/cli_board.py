"""The fixture board's own CLI, for lifecycle cases L2 and L7 (root step 5.1).

`ensure` starts the board as `facilitator run` does (tests/cli-launch.test.cjs:63-80)
and prints the new server's pid; `restart` runs `facilitator restart` with Chrome
stubbed out (tests/cli-restart.test.cjs:228-235). The environment is the fixture's
env.json with the server's PATH (root S4), never this process's own.

usage: <board>/.venv/bin/python3 cli_board.py ensure|restart <fixture env.json>
"""
import importlib.machinery
import importlib.util
import json
import os
import sys

sys.dont_write_bytecode = True
FIXED_PATH = "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"


def load_cli(board):
    loader = importlib.machinery.SourceFileLoader("facilitator_cli", os.path.join(board, "facilitator"))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    cli = importlib.util.module_from_spec(spec)
    loader.exec_module(cli)
    return cli


def main(verb, env_file):
    with open(env_file) as f:
        env = json.load(f)
    os.environ.clear()
    os.environ.update(env)
    os.environ["PATH"] = env["FACILITATOR_APP_PATH_PREFIX"] + ":" + FIXED_PATH
    board = env["FACILITATOR_APP_CHECKOUT"]
    os.chdir(board)
    cli = load_cli(board)
    if verb == "ensure":
        started = {}
        real_popen = cli.subprocess.Popen

        def popen(argv, **kw):
            child = real_popen(argv, **kw)
            started["pid"] = child.pid
            return child

        cli.subprocess.Popen = popen
        cli.ensure_server(int(env["FACILITATOR_APP_PORT"]), False)
        return started
    if verb == "restart":
        cli.chrome_page_urls = lambda: None
        opened = []
        cli.open_app = lambda cfg, dry: opened.append(dry)
        cli.cmd_restart(["restart"])
        return {"opened": opened}
    raise SystemExit("unknown verb: " + verb)


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1], sys.argv[2])), flush=True)
