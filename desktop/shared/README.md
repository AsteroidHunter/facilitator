# desktop/shared: what both Mac apps share

This folder holds the parts of the Facilitator Mac app that do not depend on the
engine that draws the window. The Electron build wrote it; the Tauri build copies it
byte for byte and checks every file against `MANIFEST.sha256`. Both apps therefore
start, join, watch and stop the board the same way, and are measured the same way.
The plan behind it is the root plan `plans/mac-app/` in the wiki (Architecture S1 to
S17, the isolation rules, and the Testing Strategy).

| Path | What it is |
| --- | --- |
| `board_guard.py` | the board guard: the small program each app starts, which finds, starts, joins, watches and stops the board's server |
| `fixtures/make_fixture.py` | builds a throwaway fixture board for a test run, or the judging board, and removes it |
| `tests/test_board_guard.py` | the guard's cases G1 to G20 |
| `probes/*.js` | the page probes and the scripted session |
| `measure/*.py` | the measurement scripts for J2, J3, J4, J6, J9 and J11, their shared helpers, and the runner of step 7.2 |
| `icon/make_icns.py` | builds the app icon from the board's mark into `build/facilitator.icns` |
| `write_manifest.py` | writes `MANIFEST.sha256` |
| `MANIFEST.sha256` | the hash of every file here except `build/`, `__pycache__/` and itself |

Everything here is Python (standard library only) or plain page JavaScript. Nothing
here changes a product file. `build/` and `__pycache__/` are never committed.

## The board folder (root S2)

The app runs the board in place: every data path follows `server.py`'s own folder.
It learns the folder from, first match wins:

1. `FACILITATOR_APP_CHECKOUT` (an absolute folder) and `FACILITATOR_APP_PORT`
   (default 8877), which every development and agent run sets;
2. `Contents/Resources/facilitator-app.json` in the bundle, `{"checkout": <real path
   or null>, "port": 8877}`, plus an `env` object only if the owner gave values for
   `CLAUDE_CONFIG_DIR` or `CODEX_HOME`; test builds carry `{"checkout": null, "port": 8877}`;
3. nothing: the app shows "No board folder is set for this app." and starts nothing.

Before starting the guard the app checks `server.py`, `facilitator` and
`.venv/bin/python3` in that folder; a missing one shows "The board folder <folder>
has no <name>." The window always loads `http://127.0.0.1:<port>/`, never
`localhost`. The app never reads `run.config.json`; the server does.

## The board guard (root S3 to S6, S12, S13)

    <folder>/.venv/bin/python3 <bundle>/Contents/Resources/board_guard.py --checkout <folder> --port <port> --engine electron|tauri

In development the engine runs this folder's `board_guard.py` instead.

It sets `sys.dont_write_bytecode`, then loads the board's own `facilitator` script as
a module (as `tests/cli-launch.test.cjs:35-43` does) and uses its `HERE`,
`server_python`, `listener_pids`, `process_identity`, `server_identity`,
`board_state`, `port_binds`, `STOP_WAIT`, `START_WAIT` and `POLL_EVERY`, so the app
and `facilitator restart` always agree about which process is the board. A script
missing one of them, or belonging to another folder, is refused as
`incompatible-board`.

**Output**: one JSON object per line on standard output, flushed after each line,
`{"event": <name>, ...fields}`:

| event | fields | meaning |
| --- | --- | --- |
| `hello` | `protocol: 1` | the guard is running |
| `probing` | | looking at the two ports |
| `starting` | `pid` | an owned server was spawned |
| `ready` | `mode` (`owned` or `attached`), `url`, `pid`, `verified` (attached only), `ms` | the board answers |
| `lost` | `mode` | the board stopped answering, or the owned server ended without being asked |
| `refused` | `reason`, `text` | nothing usable; `text` is the error page's sentence |
| `stopping` | | a quit started on an owned server |
| `stopped` | `ms` | the owned server is gone and both ports are free |
| `stop-refused` | `text` | the owned server still ran after STOP_WAIT and was left alone |
| `bye` | | the guard is exiting |

`ready` carries `pid` for an attached board too; `verified` says whether its
listener read back as this board's `server.py`.

**Input**: one command per line on standard input; the end of input means `quit`, and
so do SIGINT, SIGTERM and SIGHUP.

- `quit`: stop an owned server (one SIGTERM through the guard's own process handle,
  up to STOP_WAIT for it to end and both ports to be free, never SIGKILL, never a
  process group), emit `bye`, exit 0. An attached board is never signalled.
- `retry`: the error page's Try again. Stop the owned child if there is one, reset
  the automatic-start count, look at once, and start without waiting
  FREE_BEFORE_START when both ports are free and no board-server process is alive.
- `log {...}`: one of the app's own log lines. The app sends `kind` and that kind's
  fields; the guard adds `ts`, `level` (`error` when the object carries
  `"level": "error"`, otherwise `info`) and `src: "shell"`, and writes the line.

**Refusal reasons**: `incompatible-board`, `port-unreadable`, `port-foreign`,
`other-board`, `port-ambiguous`, `bridge-port-held`, `server-exited` (the text is the
last 4 KB of the server's own standard error, or a sentence with its exit status),
`start-timeout`, `keeps-exiting`. Each `text` is a plain sentence for the error page;
none is ever logged.

**The constants**, the same in both builds: POLL 0.1 s, START_WAIT 20 s and STOP_WAIT
10 s (read from the board's own `facilitator`), ATTACH_POLL 2 s, LOST_AFTER 3 missed
polls, FREE_BEFORE_START 10 s, AUTO_START_LIMIT 3 starts in 600 s, and a 4 KB tail of
the server's standard error. The engine side holds APP_QUIT_WAIT 12 s, UNLOAD_WAIT
1.5 s and USABLE_POLL 50 ms for up to 60 s.

**Starting** (S4): only when neither port has a listener, both bind, and no live
process reads back as this board's server (`pgrep -f` on this board's `server.py`,
each candidate confirmed with `server_identity`). The argv is exactly
`[server_python(), <folder>/server.py]`, the working folder is the board folder, a
new session, standard input and output to `/dev/null`, standard error to a pipe that
a thread of the guard reads for the child's whole life. The environment is the
guard's own with PATH set to `FACILITATOR_APP_PATH_PREFIX` (tests only) followed by
`/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`.
The server is ready when `board_state` answers and one listener, the child, holds
both ports.

**Joining and watching** (S5, S6): a listener that reads back as this board's server
and answers `/state` is attached, verified; one that cannot be read but answers as a
board is attached, unverified; anything else is refused. An attached board is asked
for its state every ATTACH_POLL and is `lost` after LOST_AFTER misses; an owned
server that ends unasked is `lost` at once. After a loss the guard joins whatever
board answers, and starts a server again only after both ports stay free for
FREE_BEFORE_START, at most AUTO_START_LIMIT times in 600 s (then `keeps-exiting`).
The app never reloads the page on `lost` or a later `ready`.

**The app log** (S13): the guard is the only writer of `desktop-<engine>-YYYYMMDD.log`
in `FACILITATOR_LOG_DIR`, or in the board's own log folder
(`<folder>/../facilitator-internal/logs`) when that is not set. One JSON object per
line, the server's shape: `ts` (UTC, to the millisecond), `level`, `kind`, `src`
(`guard` for the guard's own lines, `shell` for the app's), then that kind's fields.
5 MB per file and 30 files kept, as the server's own logs. The guard's own kinds are
`probe`, `start`, `auto-start`, `attach`, `ready`, `lost`, `refused`, `quit`,
`stopped` and `stop-refused`; the app sends `launch`, `config`, `usable`, `window`,
`floor`, `fullscreen`, `nav-denied`, `popup`, `open-outside`, `download`, `import`,
`quit` and `guard-exit`. Never logged: message or title text, keys and tokens, whole
push endpoints, file paths, email addresses; URLs appear as scheme and host only.

**The usable clock** (S13): the app evaluates `probes/usable.js` every 50 ms from the
main-frame commit of `/` (Electron's `did-navigate`, Tauri's `PageLoadEvent::Started`)
until it returns true or 60 s pass, then sends one `usable` line with `trigger`
(`launch`, `reload` or `reopen`), `ms` since the app process began and `epoch_ms`.
After a reload the clock starts at the reload's commit; after a reopen (the window
shown again with no reload) it starts when the window is shown.

## Environment variables (S16)

| Variable | Set by | What it does |
| --- | --- | --- |
| `FACILITATOR_APP_CHECKOUT`, `FACILITATOR_APP_PORT` | development and every agent run | the board folder and port |
| `FACILITATOR_APP_PROFILE` | every agent run | a browser profile and single-instance scope of the run's own; the only time the test channel exists |
| `FACILITATOR_APP_OPEN_LOG` | every agent run | "open outside" appends the URL to this file and opens nothing |
| `FACILITATOR_APP_PATH_PREFIX` | tests | put first on the server's PATH (the fixture's fake `tailscale`) |
| `FACILITATOR_LOG_DIR` | every agent run | where the server's logs and the app log go |
| `FACILITATOR_PICKDIR_STUB` | every agent run | the folder picker answers with this and never opens |
| `FACILITATOR_TEST_PORT`, `FACILITATOR_FAKE_TAILSCALE_APP` | fixtures | the patched fixture server's port, and a Tailscale app path that does not exist |

No remote-debugging port or WebDriver endpoint is in an owner build. One app instance
runs per profile: a second launch hands over to the first and exits within 2 seconds
without starting a guard.

## Fixtures

    <worktree>/.venv/bin/python3 desktop/shared/fixtures/make_fixture.py [--port N]
    <worktree>/.venv/bin/python3 desktop/shared/fixtures/make_fixture.py --judging
    <worktree>/.venv/bin/python3 desktop/shared/fixtures/make_fixture.py --remove <fixture folder>

A fixture is `<system temp>/facilitator-app-fixture-XXXXXXXX/`. It prints one line:
`{"fixture", "board", "profile", "env_file", "port"}` (plus `judging` for a judging
board). Inside it:

- `board/`: the worktree's product files (what `git ls-files` lists, less `tests/`,
  `desktop/`, `tools/`, `.github/` and `.agents/`), with `server.py`'s `PORT = 8877`
  and the `TAILSCALE_APP` line patched as `tests/resp-harness.cjs:47-55` does (the
  build fails if an anchor moved), the same `TAILSCALE_APP` line in the fixture's
  `facilitator` pointed at the same missing path, a synthetic `run.config.json` (two
  lanes, `alpha` and `beta`, whose folders are inside the fixture; `alpha` carries the
  file navigator and `beta` the image panel; `token_logs` inside the fixture) and
  `seed.json` (title "Fixture board", one standing card per lane), and `.venv` linked
  to the worktree's `.venv`;
- `facilitator-internal/` (the board's uploads), `fakebin/tailscale` (the fake of
  `tests/resp-harness.cjs:26-33`, which also writes one line per call to
  `tailscale-calls.txt`), `home/` (a fake home; `home/projects/picked` is the folder
  picker's answer), `logs/`, `lanes/`, `tokens/`, `profile/`, `open-log.txt`;
- `env.json`: exactly one app launch's environment, built here from nothing: `HOME`
  (the fake home), `USER`, `LOGNAME`, `TMPDIR`, `PATH=/usr/bin:/bin:/usr/sbin:/sbin`
  (what a Finder launch gets), the seven variables of isolation rule 3,
  `FACILITATOR_TEST_PORT` and `FACILITATOR_FAKE_TAILSCALE_APP`.

The port pair is free and adjacent, never 8876, 8877 or 8878, and picked from 20000
to 39999, below macOS's ephemeral range (49152 and up), so no listener that asks for
port 0 (the app's inspector under a test driver, for one) can take the bridge port a
moment later. `--judging` builds
the judging board of the Testing Strategy through the server's own routes from a
fixed seed: three lanes (the built-in `facilitator` lane, `alpha` and `beta`), sixty
cards, one hundred and twenty replies of 200 to 2,000 words (headings, lists, fenced
code, links to `https://example.com/`, inline code; ten carry one of ten uploaded PNG
images), and two quick notes. It starts the fixture's server itself the way the CLI
does, fills it, stops it with SIGTERM and waits until both ports are free, so a cold
start finds no board running. `--remove` deletes only a folder named
`facilitator-app-fixture-*` directly inside the system temporary folder, and refuses
while something still holds its ports. The module's `build`, `load`, `server_env`,
`start_server`, `stop_server` and `port_binds` are used by the tests and the
measurement scripts.

## The guard's tests

    <worktree>/.venv/bin/python3 -m unittest discover desktop/shared/tests

Twenty cases, G1 to G20 of the root's Testing Strategy, each on its own fixture,
never on 8877, in about two minutes. Stand-in servers are small Python files written
over the fixture's `server.py`. A case stops only what it started.

## The shared test interfaces (S17)

### Probes

Each file in `probes/` is one JavaScript expression, for example `(() => { ... })()` or
`(async () => { ... })()`, whose value is JSON or a Promise of JSON. The engine
evaluates it in the board window's main frame and hands back that JSON; a driver can
evaluate the same text as an expression. A probe never throws: an exception inside
becomes `{"error": "<message>"}`. Probes that install something keep it in one page
global, `window.__facilitatorProbes`, install once, and return their readings on
every call.

- `usable.js`: exactly `true` or `false`: `layout-ready` on the body, `lastState`
  set, the stage visible (`tests/resp-harness.cjs:192-193`). A page name that does not
  exist yet reads as false, because the apps run it from the commit.
- `fit-probe.js`: `innerWidth`, `innerHeight`, `devicePixelRatio`, `stageScale`,
  `stageTx`, `stageTy`, `respMode`, `stageBar`, `frameLimits`, `contentBounds` of the
  fit regions (`all`) and of the left and middle group (`leftMid`), whether
  `(display-mode: fullscreen)` matches, and `expectedWideScale`, fitStage's
  wide-mode formula from those same readings. It lifts the card's max-height around
  its `contentBounds` calls and puts it back, exactly as `fitStage` does.
- `visibility-probe.js`: `visibilityState` and `hidden`.
- `keys-probe.js`: installs a capture-phase keydown recorder on the window and returns
  every key since: `key`, `code`, modifiers, `repeat`, `trusted`, the target's tag and
  classes, and `defaultPrevented` read after the dispatch.
- `caret-probe.js`: the J1 proxy. Puts the caret, through the DOM, at 20 positions in
  the selected card's composer and 20 in the file navigator's editor, and at each
  compares the board's block caret (`#fatcaret`) with the engine's own caret
  rectangle: the median and largest horizontal gap in pixels, row mismatches, and
  positions without a block or an engine rectangle. It puts the composer's words back
  and closes the navigator's file unchanged.
- `frame-probe.js`: installs a `requestAnimationFrame` recorder and returns the counts
  of frame gaps over 50, 100 and 250 ms while the page is visible.
- `session.js`: the scripted ten-minute session: open each lane; select twenty cards
  in turn, scrolling each reply to its end and back; put 500 characters into a
  composer through the DOM and clear it; open and close the home page, the file
  navigator and the quick note; switch tabs thirty times; sit still for a minute.
  Resolves with `{elapsedMs, steps: [{step, startMs, ms, ok, detail|error}]}`.

### The engine hook

`desktop/<engine>/hook.json` holds `{"argv": [...]}`, whose program is `node` or the
worktree's `python3`. A script runs that argv with the worktree's root as its working
folder, appends the verb, its options and `--profile <dir>`, and reads one JSON line
from standard output. Exit status 0 means the line is the answer; anything else means
the line is `{"error": "..."}`. `t0` and `t` are epoch milliseconds.

| verb | does | prints |
| --- | --- | --- |
| `launch --bundle <app> --env-file <json>` | starts the bundle's main executable with exactly the environment in the file, detached from the hook | `{"pid", "t0"}` (`t0` just before the start) |
| `pids --bundle <app> --since <epoch ms>` | every process of this app instance, never the guard or the server | `[{"pid", "name"}]` |
| `probe <file>` | evaluates a probe file in the board window | the probe's JSON |
| `close-window` | the app's own Close (hides the window) | `{"ok": true, "t"}` |
| `reopen` | the event a Dock click sends | `{"ok": true, "t"}` |
| `reload` | View > Reload | `{"ok": true, "t"}` |
| `quit-menu` | the app's own Quit menu item | `{"ok": true, "t"}` |
| `kill` | SIGKILL to the pid `launch` printed, and only that pid | `{"ok": true, "t"}` |
| `capture <png>` | the app's own snapshot of its window's content, never a screen recording | `{"ok": true, "path"}` |

The hook reaches the app through a test-only channel that exists only while
`FACILITATOR_APP_PROFILE` is set; each branch plan says what the channel is. For the
verbs the app performs, `t` is taken by the app itself just before it acts, so the
channel's own delay is never counted. The channel must answer a `capture` while a
`probe` is still running (step 7.2 takes a capture every 30 seconds of the session).

The guard's and the server's pids come from the ports, not the hook: `lsof -t
-iTCP:<port> -sTCP:LISTEN` gives the server, and its parent (`ps -o ppid= -p <pid>`)
is the guard.

### The measurement scripts

    <worktree>/.venv/bin/python3 desktop/shared/measure/<name>.py --engine electron|tauri
        --bundle <app> --fixture <judging fixture> --out <file> [--runs 3]
        [--other-exit <the other build's exit-code.txt>] [--detach]

plus `--config <file>` for `j11_build.py` and `--captures <folder>` for
`j7_session.py`. Each sample is appended to `--out` as one JSON line the moment it is
taken, with the time, `os.getloadavg()` and whether the `--other-exit` file exists;
the last line is the summary (medians and every sample) or `{"error": ...}`.
`--detach` starts the same script again in its own session with the same options and
returns at once with its pid, for runs longer than one Bash call; the caller waits
with `sleep` and reads `--out`. Three runs each, five when the three differ by more
than 20%. The scripts call only the hook, `ps`, `lsof`, `footprint`, `vmmap`, `du`,
`ditto` and, for J11, the configured build command.

Each script gives the app a browser profile of its own inside the fixture
(`<fixture>/profiles/<name>/`, written into `<fixture>/measure/<name>-env.json`), so
one script's cache never speeds up another's.

- `j2_open.py`: speed to open, from the hook's `t0` (cold, warm) or `t` (reopen,
  reload) to the `usable` line's `epoch_ms`. One untimed launch first warms the
  script's profile. Cold: no board running. Warm: the script starts the fixture's
  server itself, the way `make_fixture.py --judging` does, and stops it with SIGTERM
  afterwards. Reopen: `close-window`, two seconds, then `reopen`. Reload: `reload`.
  Guardrails: cold usable within 10 s, reload within 5 s.
- `j3_memory.py`: the sum of `ps` resident memory over the hook's `pids`, 60 seconds
  after `usable` and again after `session.js`; `footprint` only when it read every
  process; the guard and the server apart.
- `j4_size.py`: `du -sk` of the `.app`, the size of a `ditto -c -k --keepParent` zip,
  and the file count.
- `j6_cpu.py`: the CPU time of J3's process list over 60 seconds, after a 30-second
  settle following `usable`, as a percent of one core; the guard and the server
  apart. Guardrail: under 5% of one core.
- `j9_quit.py`: from `quit-menu` to both ports free, and from `kill` to the server
  gone.
- `j11_build.py`: with `--config` (`{"clean_remove", "build", "change_file",
  "change_line", "toolchain"}`, paths relative to the worktree): the clean rebuild with
  download caches kept, the rebuild after a one-line change (the file put back byte
  for byte after), the toolchain's size, and the time from an HTML change in the
  fixture's copy of `index.html` to `usable` after `reload`. The first build including
  downloads is timed once, when it happens, and is not rerun.
- `j7_session.py`: step 7.2: `frame-probe.js` first, `session.js` with the app's own
  capture every 30 seconds, then `frame-probe.js` again for the counts and
  `caret-probe.js`.

## The icon

    <worktree>/.venv/bin/python3 desktop/shared/icon/make_icns.py

`sips` makes 16, 32, 128, 256 and 512 points at 1x and 2x (16 to 1024 pixels) from
`assets/m-icon-512.png` into `build/facilitator.iconset`, and `iconutil` makes
`build/facilitator.icns`. The 1024 px slot is scaled up from the 512 px mark.

## The manifest

    <worktree>/.venv/bin/python3 desktop/shared/write_manifest.py
    shasum -a 256 -c desktop/shared/MANIFEST.sha256

One `<sha256>  <path>` line (two spaces) per file here except `build/`,
`__pycache__/` and the manifest itself, paths relative to the worktree's root,
sorted. After a change to any file here, rerun the guard's tests and the manifest,
and commit the file and the manifest together.

## Isolation, in plain words

Agent runs never use ports 8877 or 8878, never point an app at the main checkout or a
worktree folder (only at a fixture in the system temporary folder), never launch an
owner build, and always carry the fixture's variables. Nothing under `/Applications`
is read, listed, run or copied: a fake `tailscale` comes first on PATH in every run
and the fixtures patch the Tailscale app fallbacks away. The machine's own Chrome and
browser profiles are never touched: "open outside" writes to a log in agent runs, and
no step takes a screen capture or asks which app is in front. The live board's data,
the main checkout's `.venv` and other worktrees are never written. Logs from agent
runs go to a temporary or fixture folder, never the live board's. A prompt nobody can
answer is left alone and recorded. Only one build at a time uses the screen, the
clipboard or takes measurements (the screen turn).
