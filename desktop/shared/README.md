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
| `tests/test_board_guard.py` | the guard's cases G1 to G45, G2b and G8b |
| `probes/*.js` | the page probes and the scripted session |
| `measure/*.py` | the measurement scripts for J2, J3, J4, J6, J9 and J11, their shared helpers, and the runner of step 7.2 |
| `icon/make_icns.py` | builds the app icon from the board's mark into `build/facilitator.icns` |
| `icon/make_tray.py` | builds the menu bar item's template images from the board's squid into `build/` |
| `terminal/` | the terminal panel's page: tabs of real shells per project, drawn by xterm.js (`vendor/`), and its key table |
| `ts/` | the TypeScript the probes, the terminal page and its key table are written in, and the types of what the app's preloads give its pages (`ts/types/bridges.d.ts`) |
| `write_manifest.py` | writes `MANIFEST.sha256` |
| `MANIFEST.sha256` | the hash of every file here except `build/`, `__pycache__/` and itself |

Everything here is Python (standard library only) or plain page JavaScript. Nothing
here changes a product file. `build/` and `__pycache__/` are never committed. The page
JavaScript (`probes/*.js`, `terminal/keys.js`, `terminal/terminal.js`) is written in
TypeScript in `ts/`: each file is its source with the types deleted, committed beside
it as before, so an engine copies and runs it with no build. Edit the source, then
`node tools/typescript/build.mts` writes the JavaScript (`tools/typescript/README.md`).

## The board folder (root S2)

The board folder is the board's checkout, the folder that was cloned: the program
in `app/` (`app/server.py`, the real command `app/facilitator`) and everything the
board writes in `data/` beside it (`state.json`, `run.config.json`, uploads, logs,
the lock, and the board's `.venv`). The top-level `facilitator` only hands over to
`app/facilitator`, replacing its own process, so nothing here ever loads it. The app
learns the folder from, first match wins:

1. a release or Uno build, whose `Contents/Resources/facilitator-app.json` holds
   `{"layout": "app"}` or `{"layout": "uno"}` and no checkout: the app's own board
   folder in the person's Library (`Application Support/Facilitator/board`, or
   Facilitator Uno's `board`). Only a test run, which also names a profile of its own
   (`FACILITATOR_APP_PROFILE`), may name another folder with `FACILITATOR_APP_BOARD`;
   `FACILITATOR_APP_CHECKOUT` means nothing to these builds;
2. `FACILITATOR_APP_CHECKOUT` (an absolute folder), which every development and
   agent run sets; test builds carry `{"checkout": null}`, so their runs name theirs
   this way;
3. nothing: the app shows "No board folder is set for this app." and starts nothing.

The port: `FACILITATOR_APP_PORT` when it is set (agent runs), else the `port` of the
folder's `data/run.config.json`, read the way the server reads it (a whole number from
1 to 65534; anything else, or no file, is 8877), else 8877. `facilitator run` moves a
board to a free pair and writes the new port there, so the app follows it.

Before starting the guard the app checks `app/server.py`, `app/facilitator` and
`data/.venv/bin/python3` in that folder; a missing one shows "The board folder <folder>
has no <name>." The window always loads `http://127.0.0.1:<port>/`, never `localhost`.

## The board guard (root S3 to S6, S12, S13)

    <folder>/data/.venv/bin/python3 <bundle>/Contents/Resources/board_guard.py --checkout <folder> --port <port> --engine electron|tauri
        [--own-board [--may-move] [--gate] [--bundle <app>]]

In development the engine runs this folder's `board_guard.py` instead. The Electron
app always passes `--own-board`, with `--may-move` exactly when its port came from the
board's config (no `FACILITATOR_APP_PORT`), `--gate` (below) and `--bundle` when it is
packaged; without `--own-board` the guard behaves as it always has (the Tauri app's copy).

It sets `sys.dont_write_bytecode`, then loads the board's own command,
`app/facilitator`, as a module (as `app/tests/cli-launch.test.cts` does) and uses its
`HERE`, `CLONE`, `DATA`, `CONFIG`, `LOG_DIR`, `server_python`, `listener_pids`,
`process_identity`, `server_identity`, `board_state`, `port_binds`, `STOP_WAIT`,
`START_WAIT`, `POLL_EVERY`, `new_window_pass`, `process_started`, `REFUSED`,
`board_elsewhere`, `write_config_port`, `pick_pair`, `repoint_bridge`,
`server_process`, `stop_server`, `start_operator`, `stop_operator`, `bridge_set_up`
and `follow_bridge`, so the app and `facilitator restart` always agree about which
process is the board. A command missing one of them, or whose `CLONE` is
not the folder (and `HERE` not its `app/`), is refused as `incompatible-board`. Standard output carries the events and nothing
else: the module's own prints go to `/dev/null`. The guard looks things up on the
PATH it gives the server (below), so the board's command finds the same `tailscale`,
and sets `TAILSCALE_BE_CLI=1` for itself and the server: Tailscale's Mac app is also
its command, and acts as the command only when it sees a terminal's variables
(`TERM`, `SHLVL`, `TERM_PROGRAM`, `PS1`). An app opened from Finder or at login has
none, so without it `tailscale serve status --json` exits 0 with nothing on its
output, and the server stopped at its Serve check ("Cannot inspect Tailscale
Serve").

**Output**: one JSON object per line on standard output, flushed after each line,
`{"event": <name>, ...fields}`:

| event | fields | meaning |
| --- | --- | --- |
| `hello` | `protocol: 1` | the guard is running |
| `probing` | | looking at the two ports |
| `starting` | `pid` | an owned server was spawned |
| `ready` | `mode` (`owned`, `adopted` or `attached`), `url`, `pid`, `verified` (adopted and attached only), `ms`, `why` (what began the look: `launch`, `retry`, `lost`, `stopped`, `again`, `other-answered` or `restart`; the app loads the page again at a `restart`) | the board answers |
| `lost` | `mode` | the board stopped answering, or the owned server ended without being asked |
| `refused` | `reason`, `text`, `again_in` (`server-exited` only) | nothing usable; `text` is the error page's sentence; `again_in` is the seconds until the guard tries again by itself |
| `moved` | `from`, `to`, `why` (`elsewhere` only) | with `--may-move`: the board's pair is now `to`, written into the config |
| `quit-asked` | | with `--own-board`: `facilitator stop` asks the app to quit (SIGUSR2) |
| `replace-asked` | | with `--own-board`: `facilitator restart` asks the app to close and leave the board running for a new copy (SIGINFO) |
| `stopping` | | a stop of an owned or adopted server is about to start: a quit, a restart (SIGUSR1) or a Try again that stops the server it started. With `--gate` the app answers `gated` (below) |
| `stopped` | `ms` | that server is gone and both ports are free |
| `stop-refused` | `text` | the server still ran after STOP_WAIT and was left alone |
| `bye` | | the guard is exiting |
| `pass` | `port`, `value` (none when no pass could be made) | the answer to `pass`: a window cookie's value for the app's window, to be set as `facilitator_window_<port>`, its hash already in `data/window-keys.json` |

`ready` carries `pid` for an attached board too; `verified` says whether its
listener read back as this board's `server.py`.

**Input**: one command per line on standard input; the end of input means `quit`, and
so do SIGINT, SIGTERM and SIGHUP. With `--own-board` the end of input with no `quit`
before it means the app died (a crash, Force Quit, SIGKILL): the guard writes one
`orphaned` line, rewrites the record without its running part, says nothing more and
exits 0, leaving the board running, so the phone and the agents keep it; the app's
next launch adopts it. With `--own-board`, SIGUSR1 is `facilitator restart`, SIGUSR2
is `facilitator stop`, and SIGINFO is `facilitator restart` bringing in a new copy of
the app (below).

- `quit`: stop an owned server (one SIGTERM through the guard's own process handle,
  up to STOP_WAIT for it to end and both ports to be free, never SIGKILL, never a
  process group), or an adopted one (below), emit `bye`, exit 0. An attached board is
  never signalled.
- This Mac's operator (`--own-board` only): the guard has the board's command start it (`start_operator`, which does nothing when one runs) at each ready, and stop it (`stop_operator`) at Quit after the board. A `detach`, the end of input with no `quit`, and SIGUSR1 leave it running. Its folder is the board's `data/operator`.
- `detach`: with `--own-board`, the app is closing so a new copy of it can take the
  board over. One `detached` line, the record rewritten without its running part,
  `bye`, exit 0, and the board left running as an app's death leaves it. Without the
  flag it is `quit`.
- `retry`: the error page's Try again. Stop the owned child if there is one, reset
  the automatic-start count, look at once, and start without waiting
  FREE_BEFORE_START when both ports are free and no board-server process is alive.
  A `retry` sooner than RETRY_GAP after the last start waits until then (one `retry`
  line with `held_ms`), and more while it waits join it, so a server that stops at
  once is not started over as fast as the button can be pressed.
- `gated`: with `--gate`, the app's answer to `stopping`: its window has stopped sending
  anything to the board's address, so nothing of the window's reaches a program that
  takes the port while the board is down. A restart and a Try again wait up to
  `GATE_WAIT` (0.5 s) for it after they say `stopping`, then stop the board whether it
  came or not (one `gate` log line with `heard`); a quit waits for nothing, since the
  app is closing. Without `--gate` the guard says `stopping` and goes on at once, so an
  app that does not pass it (the Tauri copy, an older Electron build) loses no time.
- `log {...}`: one of the app's own log lines. The app sends `kind` and that kind's
  fields; the guard adds `ts`, `level` (`error` when the object carries
  `"level": "error"`, otherwise `info`) and `src: "shell"`, and writes the line.
- `pass` or `pass <hash>`: the app window's way through the board's lock. The board's
  own command (`new_window_pass`) makes a window cookie's value, adds its hash to
  `data/window-keys.json` as the board adds a window's (under a lock on `data/` that
  the server holds too, the newest 16 kept), and lets go the entry whose hash is
  `<hash>`, 64 lowercase hex characters, the SHA-256 of the cookie the app held
  before; anything else after `pass` lets nothing go. The value goes to the app in
  one `pass` event, on this pipe alone, never in the log, and no route answers with
  it. The board lets go of every window cookie when it starts (it empties the file),
  so the app asks for a new one at every `ready`. The board reads the file again when
  a window cookie it does not hold arrives, at most once a second, so the cookie opens
  a board that started before it was made. A `pass` event with no `value` when the command is not loaded or could not
  write the file. The guard makes a pass only
  when asked.

**Refusal reasons**: `incompatible-board`, `port-unreadable`, `port-foreign`,
`other-board`, `port-ambiguous`, `bridge-port-held`, `server-exited` (the text is the
last 4 KB of the server's own standard error, or a sentence with its exit status;
a board whose files have not moved into `data/` yet says "Run facilitator update"
there), `start-timeout`, `keeps-exiting`, `board-stopped` ("The board was stopped."),
`board-elsewhere` ("This board is already running on port N, not on port P, where
this app looks for it. Run facilitator stop, then try again.") and
`restart-unreadable` ("The board could not be restarted: this app cannot tell that
the program on port N is this board.") and `key-refused` (this folder's own server is
up and turns the agent key away: "The board on port N is running but turned away this
folder's key (data/agent.key), which was removed or changed while it ran. Run facilitator
restart to give it a new one.", at once, not after the start wait). Each `text` is a plain sentence for the error
page; none is ever logged. After `server-exited` the guard tries again by itself
(a look with `why: again`, which never moves the board) AGAIN_FIRST later, and twice
as long after each of its own tries that fails, up to AGAIN_MAX; Try again and a
ready start that wait from AGAIN_FIRST again. The `refused` line in the log carries
`again_in` too. A cause that clears (Tailscale still starting at login, a board
started from Terminal meanwhile) brings the board up without a press, and one that
does not is tried a few times an hour at most.

**The constants**, the same in both builds: POLL 0.1 s, START_WAIT 20 s and STOP_WAIT
10 s (read from the board's own `facilitator`), ATTACH_POLL 2 s, LOST_AFTER 3 missed
polls, FREE_BEFORE_START 10 s, AUTO_START_LIMIT 3 starts in 600 s, RETRY_GAP 3 s,
AGAIN_FIRST 30 s and AGAIN_MAX 600 s, and a 4 KB tail of the server's standard error. The engine side holds APP_QUIT_WAIT 12 s, UNLOAD_WAIT
1.5 s and USABLE_POLL 50 ms for up to 60 s.

**Starting** (S4): only when neither port has a listener, both bind, and no live
process reads back as this board's server (`pgrep -f` on this board's
`app/server.py`, each candidate confirmed with `server_identity`). Before the first
look the guard asks the command's `board_elsewhere`: a board of this folder's that
answers on the pair `data/server.lock` names, when that is not the guard's pair, is
refused as `board-elsewhere`, since a second server would stop at the folder's lock.
The argv is exactly `[server_python(), <folder>/app/server.py]` (`server_python()` is
`data/.venv/bin/python3`), the working folder is `app/`, a new session, standard
input and output to `/dev/null`, standard error to a private file in the guard's own
temporary folder, `facilitator-server-<port>.err` (0600, made fresh at each start,
never through a link, gone once the guard is done with that server), so a server
that outlives the guard can still write there; the error page's `server-exited` text
is its last 4 KB. It is never in the log folder: a traceback or a start refusal names
file paths, and the logs promise none. The environment is the guard's own with PATH set to
`FACILITATOR_APP_PATH_PREFIX` (tests only) followed by
`/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
and `TAILSCALE_BE_CLI=1` (above).
The server is ready when `board_state` answers and one listener, the child, holds
both ports.

**Joining and watching** (S5, S6): a listener that reads back as this board's server
and answers `/state` is attached, verified (with `--own-board`, adopted: below); one
that cannot be read but answers as a board is attached, unverified, and never
signalled; anything else is refused. An attached board is asked
for its state every ATTACH_POLL and is `lost` after LOST_AFTER misses; an owned
server that ends unasked is `lost` at once. After a loss the guard joins whatever
board answers. A board someone stopped (`facilitator stop`, or `restart` and `update`
on their way) is never started again unasked: an owned server that ends with status
0, which the server gives only when a signal the guard did not send stopped it, and
an attached board whose server file's last line today is its `stop` line naming a
signal, are joined again when they come back; after START_WAIT with nothing, the
guard refuses as `board-stopped` and keeps looking every ATTACH_POLL, so a board that
comes back later is joined and the error page goes by itself. Try again starts it. A
board that logs errors only writes no `stop` line, so a stop of a board the guard
joined reads as a crash there. After a crash the guard starts a server again only
after both ports stay free for FREE_BEFORE_START, at most AUTO_START_LIMIT times in
600 s (then `keeps-exiting`). The app never reloads the page on `lost` or a later
`ready` on the same address.

**Owning the board** (`--own-board`): the app owns the board, as an app that needs a
background server owns it.

- A board already running that reads back as this folder's server (started by
  `facilitator run`, from Terminal, or by an earlier launch that crashed) is adopted
  as it is: `ready` with `mode: "adopted"`, polled like an attached board, one
  `adopt` line. Quit stops it as `facilitator stop` would: the command's
  `server_process` must still name the very process adopted, then its `stop_server`
  reads the identity again in the moment before one SIGTERM and waits for the port,
  and the phone's port must come free too. `server_process` and `stop_server` are
  optional names; a command without them is only attached.
- The app dying leaves the board running (Input, above). The board a crash left is
  adopted at the next launch.
- SIGUSR1, `facilitator restart` while the app runs: the owned or adopted board is
  stopped, the board's command loaded again (an update's rules apply), and a server
  started as the guard's own (`ready` `owned`); in the refused or stopped states it
  starts one, as Try again does. An attached board that cannot be read back is
  refused as `restart-unreadable` and never signalled. One `restart` line.
- SIGUSR2, `facilitator stop` while the app runs: `quit-asked`, and nothing is
  stopped until the app's `quit`. One `quit-asked` line.
- SIGINFO, `facilitator restart` when the app's own code changed: `replace-asked`, and
  nothing is stopped. The app asks what a quit asks it (a job in its terminal,
  unsaved file work, never the agents question), then sends `detach`, and the new
  copy's guard adopts the board. One `replace-asked` line.
- With `--may-move`, at a launch or after Try again, a pair held by something else
  (`port-foreign`, `bridge-port-held`, `other-board`, `port-ambiguous`) moves the
  board as `facilitator run` does: the command's `pick_pair` from port + 2, its
  `write_config_port`, `moved` with `from` and `to`, and a server started there (a
  fixture's `FACILITATOR_TEST_PORT` set to the new port for the child), at most three
  moves; after its `ready` the phone's rule is pointed at the new pair
  (`repoint_bridge`) before the phone link is looked after. A board of this folder's
  on the pair `server.lock` names is adopted there, with the config brought to it
  (`moved` with `why: "elsewhere"`). `pick_pair`, `write_config_port` and
  `repoint_bridge` are optional names; without them the refusal stands.
- The record `data/desktop-app.json` (0600, replaced whole), which the CLI and the
  skill helper read to find the app: `{"engine", "bundle", "app_pid", "app_started",
  "guard_pid", "guard_started", "port"}` while the app runs (the start times are the
  command's `process_started`, `[seconds, microseconds]`, the app being the guard's
  parent), and `"board_pid"` once the board is ready; written once the command has
  loaded, after a move and at each `ready`; only `{"engine", "bundle"}` after `bye`,
  when detached and when orphaned. The tools `facilitator app install` recorded in
  it on a Facilitator Uno board (`"node"`, `"npm"` and, when set, `"sign_identity"`)
  are kept by every rewrite, so a restart with no node on its PATH can build Uno
  again. A guard killed outright leaves
  the dead pids in it, so a reader checks each pid's command line and start time
  before believing it. One `record` line each time.

**The phone link** (root M6): `facilitator run` leaves the phone link on, on a
checkout with a phone password, and `facilitator stop` takes it off. The guard does
the first: after the first `ready` of a launch, and after the first `ready` that
follows each Try again, whether it started the board or joined it, it asks the
command's `bridge_set_up()` and then `follow_bridge("on", port)`, on a thread of its
own, the same code and checks as `facilitator bridge on`. It writes one `bridge` line
with an `outcome` of `on`, `off` (an error line: the link could not be put on),
`failed` or `not-set-up`, never the tailnet's name; after a move, `moved` when the
phone's rule was pointed at the new pair, or `not-moved` (an error line) when it
could not be. Quitting never touches the link
(root Q1: quitting is about the server only).

**The app log** (S13): the guard is the only writer of `desktop-<engine>-YYYYMMDD.log`
in the command's `LOG_DIR`: `FACILITATOR_LOG_DIR` when that is set, else the board's
own `data/logs`. Lines written before the command is loaded wait in memory; when it
cannot be loaded they go to `FACILITATOR_LOG_DIR`, or to `data/logs` when the folder
has a `data/`, or nowhere. Each file is readable by this account alone (0600) and
each folder the guard makes is 0700, as the server's own are. When
`FACILITATOR_LOG_LEVEL`, or else `data/run.config.json`'s `log_level`, is `error`,
only error lines are written, the server's own rule. One JSON object per line, the
server's shape: `ts` (UTC, to the millisecond), `level`, `kind`, `src` (`guard` for
the guard's own lines, `shell` for the app's), then that kind's fields. 5 MB per file
and 30 files kept, as the server's own logs. The guard's own kinds are `probe`,
`start`, `auto-start`, `attach`, `adopt`, `ready`, `lost` (with `stopped` for a stop
someone asked for), `refused`, `bridge`, `moved`, `restart`, `quit-asked`,
`replace-asked`, `detached`, `orphaned`, `record`, `quit`, `stopped`,
`stop-refused`, `gate` (with `heard`: whether the app's `gated` came in time) and `pass` (with `outcome`: `made`, `unwritten` or `unsupported`);
the app sends `launch`,
`config`, `usable`, `window`, `floor`, `fullscreen`, `nav-denied`, `popup`,
`open-outside`, `download`, `terminal`, `leave`, `board`, `login-item`, `tray`,
`quit` and `guard-exit`. Never logged: message or title
text, keys and tokens, whole push endpoints, file paths, email addresses, and which
site someone opened: a URL appears as its scheme and a fixed word, never its host.

**The usable clock** (S13): the app evaluates `probes/usable.js` every 50 ms from the
main-frame commit of `/` (Electron's `did-navigate`, Tauri's `PageLoadEvent::Started`)
until it returns true or 60 s pass, then sends one `usable` line with `trigger`
(`launch`, `reload` or `reopen`), `ms` since the app process began (for a `reload`,
since the reload's commit; for a `reopen`, since the window was shown) and `epoch_ms`.
After a reload the clock starts at the reload's commit; after a reopen (the window
shown again with no reload) it starts when the window is shown.

## Environment variables (S16)

| Variable | Set by | What it does |
| --- | --- | --- |
| `FACILITATOR_APP_CHECKOUT`, `FACILITATOR_APP_PORT` | development and every agent run | the board folder and port |
| `FACILITATOR_APP_PROFILE` | every agent run | a browser profile and single-instance scope of the run's own; the only time the test channel exists |
| `FACILITATOR_APP_OPEN_LOG` | every agent run | "open outside" appends the URL to this file and opens nothing |
| `FACILITATOR_APP_DOWNLOAD_DIR` | every agent run | where the app saves a download the page makes itself (the token chart's picture) instead of the Downloads folder |
| `FACILITATOR_APP_PATH_PREFIX` | tests | put first on the server's PATH, and the guard's (the fixture's fake `tailscale`) |
| `FACILITATOR_LOG_DIR` | every agent run | where the server's logs and the app log go |
| `FACILITATOR_LOG_LEVEL` | a run that wants it | `error` writes error lines only, in the server's logs and the app log |
| `FACILITATOR_TEST_PORT` | fixtures | the server's own test port, which wins over `run.config.json` |
| `FACILITATOR_FAKE_TAILSCALE_APP` | fixtures | a Tailscale app path that does not exist, for the patched fallbacks |
| `FACILITATOR_POSTHOG_ENDPOINT` | fixtures | usage counts and feedback go to a closed port on this Mac, never to PostHog |
| `FACILITATOR_UPDATE_SOURCE` | fixtures | the board's look for a newer version reads a closed port on this Mac, never GitHub (a fixture's board is no checkout of its own, so it never looks) |
| `FACILITATOR_FIXTURE_PORTS` | a test run that wants it | `first-last`: the range a fixture's port pair is picked from |

No remote-debugging port or WebDriver endpoint is in a release or Uno build, and a release build
removes a `--remote-debugging-port` or `--remote-debugging-pipe` given at launch (`debugSwitchesRemoved`
in `pure/profile.ts`); the test build and Uno keep them. One app instance
runs per profile: a second launch hands over to the first and exits within 2 seconds
without starting a guard.

## Fixtures

    <worktree>/data/.venv/bin/python3 desktop/shared/fixtures/make_fixture.py [--port N] [--app-source] [--no-lock]
    <worktree>/data/.venv/bin/python3 desktop/shared/fixtures/make_fixture.py --judging
    <worktree>/data/.venv/bin/python3 desktop/shared/fixtures/make_fixture.py --remove <fixture folder>

The worktree needs its own `data/.venv` first (`data/` is never committed): uv's
Python 3.14 with `app/requirements.txt` synced into it, as `./install.sh` builds it:

    uv venv --managed-python --python 3.14 data/.venv
    uv pip sync --require-hashes --require-build-hashes --build-constraints app/build-constraints.txt --python data/.venv/bin/python app/requirements.txt

A fixture is `<system temp>/facilitator-app-fixture-XXXXXXXX/`. It prints one line:
`{"fixture", "board", "profile", "env_file", "port"}` (plus `judging` for a judging
board). Inside it:

- `board/`: a checkout laid out as the board's own: the worktree's product files
  (what `git ls-files` lists, less `app/tests/`, `app/tools/`, `desktop/`, `.github/`
  and `.agents/`), with the `TAILSCALE_APP` line of `app/server.py` and of
  `app/facilitator` pointed at a path that does not exist, the board's Open in
  browser (`/open-in-browser`, from the link menu and the magic box's open-the-site
  square) writing its address to `FACILITATOR_APP_OPEN_LOG` instead of opening
  the default browser, and failing when that is not set, and the command's opening
  of the Facilitator app (`open_desktop_app`, a line `desktop-app=<bundle>`, or
  `desktop-app-background=<bundle>` for one in the background) written there too
  (the build fails if an anchor moved, when `app/server.py` or `app/facilitator`
  names `osascript`, when `app/facilitator` names Chrome, or when `app/server.py`
  still names `/usr/bin/open` after the patch), and `data/` beside `app/`
  holding a synthetic `run.config.json` (two
  lanes, `alpha` and `beta`, whose folders are inside the fixture; `alpha` carries the
  file navigator and `beta` the image panel; `token_logs` inside the fixture;
  `log_level` info), `seed.json` (title "Fixture board", one standing card per lane),
  `profile.json` (`{"name": "Fixture"}`, so the board is past its onboarding), and
  `.venv` linked to the worktree's `data/.venv`. Uploads land in `data/uploads`. The
  server takes its port from `FACILITATOR_TEST_PORT`, which it reads itself, so no
  line of it is patched for the port. With `--app-source` the checkout also carries
  the app's own source under `desktop/` (the files `desktop/electron/scripts/source.mjs`
  fingerprints, as they are on disk, the shared `build/` folder, and links to the
  worktree's `node_modules` and Electron download), so a run can build the app from
  the fixture's checkout as `facilitator restart` does. `env.json` holds `FACILITATOR_TEST_LOCK=1`
  (`--no-lock` leaves it out), so the fixture's board asks for the agent key
  (`data/agent.key`) as a bearer key, or the window's cookie, as a person's board does;
  the fixture's helpers carry the key;
- `fakebin/tailscale` (the fake of `app/tests/resp-harness.cts`, which also writes one
  line per call to `tailscale-calls.txt`), `home/` (a fake home;
  `home/projects/picked` is the folder the tour picks in the board's own folder
  picker), `logs/`, `lanes/`, `tokens/`
  (a month of made-up Claude Code usage, so the home page's token chart has bars, and
  an empty Codex folder), `downloads/`, `profile/`, `open-log.txt`;
- `env.json`: exactly one app launch's environment, built here from nothing: `HOME`
  and `CFFIXED_USER_HOME` (the fake home; the second is what macOS itself reads for
  the home's Library, so even an app that fails before it picks its profile writes
  nothing into the account's), `USER`, `LOGNAME`, `TMPDIR`, `PATH=/usr/bin:/bin:/usr/sbin:/sbin`
  (what a Finder launch gets), the variables of isolation rule 3,
  `FACILITATOR_APP_DOWNLOAD_DIR`, `FACILITATOR_TEST_PORT`,
  `FACILITATOR_FAKE_TAILSCALE_APP`, `FACILITATOR_POSTHOG_ENDPOINT` and
  `FACILITATOR_UPDATE_SOURCE`.

After a guard moves the board (`--may-move`), the fixture's `run.config.json` names
the new port, and the launch's isolation check refuses a `FACILITATOR_TEST_PORT` that
differs from it: a test that launches again after a move puts the new port in its
environment first.

The port pair is free and adjacent, never 8876, 8877 or 8878, and picked from 20000
to 39999, below macOS's ephemeral range (49152 and up), so no listener that asks for
port 0 (the app's inspector under a test driver, for one) can take the bridge port a
moment later; with `FACILITATOR_FIXTURE_PORTS=first-last` it is picked from that range
instead, so two builds testing at once keep apart. `--judging` builds
the judging board of the Testing Strategy through the server's own routes from a
fixed seed: three lanes (the built-in `facilitator` lane, `alpha` and `beta`), sixty
cards, and one hundred and twenty replies of 200 to 2,000 words (headings, lists,
fenced code, links to `https://example.com/`, inline code; ten carry one of ten
uploaded PNG images). The first judging board's two quick notes are gone: the board
keeps that feature switched off. It starts the fixture's server itself the way the CLI
does, fills it, stops it with SIGTERM and waits until both ports are free, so a cold
start finds no board running. `--remove` deletes only a folder named
`facilitator-app-fixture-*` directly inside the system temporary folder, and refuses
while something still holds its ports. The module's `build`, `load`, `server_env`,
`start_server`, `stop_server`, `free_port_pair` and `port_binds` are used by the tests
and the measurement scripts.

## The guard's tests

    <worktree>/data/.venv/bin/python3 -m unittest discover -s desktop/shared/tests

Forty-three cases, each on its own fixture, never on 8877, in about three minutes:
G1 to G20 and G8b of the root's Testing Strategy (G15 also checks `TAILSCALE_BE_CLI=1`
reaches the server; a crash, in G12 and G13, is now a SIGKILL,
since a SIGTERM is a stop someone asked for; G2 also checks the server listens on the
fixture's pair and nothing else, so no agent door; G20 the server's standard error
written to its private file, 1 MB while the guard runs and 1 MB after it has gone,
the error page's words from the file's tail, and the file gone once the guard is done
with that server), G2b card search's warm-up child, the board's own Python with no
`server.py` in its arguments, never counted as a board server, and G21 `facilitator
stop` on a board the guard started, G22 a board the guard joined stopped and then Try
again, G23 the board running on another pair, G24 the log in `data/logs` when no
folder is named, owner-only, G25 the `error` log level, G26 a board whose files have
not moved (C1), G27 the phone link put on through a stand-in Tailscale, G28 the phone
link that cannot go on, and G29 the fixture's own promise that nothing in it opens a
browser or asks Chrome. With `--own-board`: G30 a board `facilitator run` started is
adopted, the same process, and Quit stops it with one SIGTERM; G31 a listener that cannot be read
back is only attached and outlives Quit; G32 the end of input with no quit leaves the
board running and the record without its running part, and the next guard adopts it;
G33 SIGUSR1 while owned (a new server, never two listeners); G34 SIGUSR1 while
adopted (stopped, and an owned one in its place); G35 SIGUSR2 (`quit-asked`, nothing
stopped until quit); G36 the record (0600, the fields and start times, the board's
pid once ready, none after `bye`, the dead pids after a guard is killed); with
`--may-move`, G37 a foreign listener moves the board to the next free pair and the
config says so, and G38 the board running on the pair `server.lock` names is
adopted there and the config brought to it; G39 SIGINFO (`replace-asked`, nothing
stopped); G40 `detach` (bye with no stop, the board running on both ports, the record
without its running part, the next guard adopting the same board, and `detach`
without `--own-board` stopping it as `quit` does); G41 a server that stops while
starting (five presses of Try again at once start it once, no sooner than RETRY_GAP
after the last start; the guard's own try AGAIN_FIRST later, and `again_in` doubled
after that try fails).
Every case also checks that nothing but event lines reached the guard's output.
Stand-in servers are small Python files written over the fixture's `app/server.py`.
A case stops only what it started.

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
  set (`app/tests/resp-harness.cts` waits for both), and the stage visible, or the home
  page or a blank page open, which hide the stage. A page name that does not exist
  yet reads as false, because the apps run it from the commit.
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
  composer through the DOM and clear it; open and close the home page and the file
  navigator; switch tabs thirty times; sit still for a minute.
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

    <worktree>/data/.venv/bin/python3 desktop/shared/measure/<name>.py --engine electron|tauri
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
  fixture's copy of `app/index.html` to `usable` after `reload`. The first build including
  downloads is timed once, when it happens, and is not rerun.
- `j7_session.py`: step 7.2: `frame-probe.js` first, `session.js` with the app's own
  capture every 30 seconds, then `frame-probe.js` again for the counts and
  `caret-probe.js`.

## The icon

    <worktree>/data/.venv/bin/python3 desktop/shared/icon/make_icns.py

`sips` makes 16, 32, 128, 256 and 512 points at 1x and 2x (16 to 1024 pixels) from
`app/assets/m-icon-mac-1024.png`, the rounded tile with its shadow that
`app/tools/squid-logo/build_logo.py` draws from the squid grid, into
`build/facilitator.iconset`, and `iconutil` makes `build/facilitator.icns`. `build/` is never committed, so a changed mark needs `build/` removed and
the icon made again before a build.

    <worktree>/data/.venv/bin/python3 desktop/shared/icon/make_tray.py

`sips` scales the board's squid, `app/assets/m-splash-squid.png`, to
`build/trayTemplate.png` (18 pixels, the menu bar's height in points) and
`build/trayTemplate@2x.png` (36 pixels) for an app's menu bar item. The squid is RGBA
with real transparency, and macOS draws an image whose name ends in `Template` from
its alpha alone, in the menu bar's own colour.

## The terminal

A real shell per project inside the app, never in Chrome or on the phone: the board's
pages and its server are not changed, and nothing listens on a port. The page here
draws the tabs and the shells' screens; each engine starts the shells (the account's
login shell, `-l`, in the project's folder) in pseudo terminals, lays the page over
its window and carries every message between them over its own internal channel.

| File | What it is |
| --- | --- |
| `terminal/terminal.html`, `terminal.css`, `terminal.js` | the page, in the board's glass at the card's corner with no bar: the magic box's green button (expand) at the top left, the project's tabs as glass pills, a glass `+`, the magic box's red cross (hide) at the top right, one xterm per tab, the drag edge on top |
| `terminal/keys.js` | the terminal's keys, one table for the page (`facilitatorTerminalKeys`) and for an engine that takes keys first (`require`) |
| `terminal/vendor/` | xterm.js 6.0.0 (`xterm.js`, `xterm.css`) and its fit addon 0.11.0 (`addon-fit.js`), as published on npm, MIT (`LICENSE-xterm.txt`) |

The engine loads `terminal.html` from files beside its app and defines
`window.facilitatorTerminal` before the page's scripts run:

| Call | What the engine does |
| --- | --- |
| `start({lane, cols, rows})` | starts a shell in that lane's folder (the engine resolves the folder from the board's own `GET /state` `pwds`, never from the page; a project whose folder is on a server starts in this Mac's home folder) and answers `{id, lane, folder, shell}` |
| `write(id, text)` | types into that shell |
| `resize(id, cols, rows)` | resizes its pseudo terminal |
| `close(id)` | ends it (SIGHUP), asking first when a job runs in it; answers `true`, or `false` when the person keeps it |
| `hide()` | takes the panel away; the shells keep running |
| `expand()` | optional: expands the panel, or puts it back; without it the page hides its green button |
| `resizePanel(dy)` | optional: the top edge was dragged `dy` points down |
| `bell()` | optional: the shell rang the bell |
| `on(listener)` | one listener for every message below |

Messages to the page: `{type: "data", id, data}`, `{type: "exit", id, code, signal}`,
`{type: "project", lane, name, folder, server, visible}` (the board's shown lane, sent
when it changes and whenever the panel shows; `visible` starts the lane's first shell;
`server`, only for a project made on one of the person's servers, is that server's
name from `/state`'s `remote`: the project's `dir` is a path on that server, which the
board never follows on this Mac, so `folder` is this Mac's home folder, the page shows
"<project>'s folder is on <server>. This shell runs on this Mac." above the tabs'
screens, and nothing logs in to the server),
`{type: "title", id, process}` (the shell's foreground process) and
`{type: "command", name}` with a name from `keys.js`, `shown` (the panel was just
shown: the shown lane gets a shell if it has none, and the active tab is fitted and
focused), `fit` with the panel's new `width` and `height` in points (the engine
moved or sized the panel: the active tab is fitted at once, since a page nobody sees
is not told its new size and its resize observer waits; without the two numbers the
page measures itself), `big` with `on` (the panel is expanded, or back: the green
button's mark and words follow, as the magic box's do), `moving` with `on` (the
engine is sizing the panel: the tabs keep their size until it lands, so a shell is
resized once), `below` with `points` (how far the panel's foot runs on below the
window's, out of view: the screens stop that far up) or `fade` with `to` and `ms`
(the panel's strength, at once or over `ms` on ease: an engine fades the panel in and
out with Reduce motion instead of sliding it).

The page draws the glass's face, grain, lighting and rims on a clear background
(xterm's own background is the paper made clear), at the conversation card's 7px
corner; an engine that can blurs what lies under the panel itself, as the page
cannot. The shells' face is Berkeley Mono where the Mac has it installed, by either
of its family names (`Berkeley Mono`, `TX-02`), else IBM Plex Mono, the board's mono.
No Berkeley Mono file is here: its licences let a person use their installed copy in a
terminal and let no app carry it. IBM Plex Mono and IBM Plex Sans ship in
`terminal/fonts/`, with their licence.

What the page does: a tab per shell; a shell that exits with status 0 closes its tab,
any other exit leaves "[Process completed]"; the last tab of the shown project closing
hides the panel. Command+T new tab, Command+W close tab, Command+K clear to start,
Command+A select all, Shift+Command+] and [ or Control+Tab and Control+Shift+Tab step
tabs, Command+1 to 8 pick a tab and Command+9 the last, Command+= and - and 0 the text
size, Command+J hide. The red cross hides the panel, the green button asks for it
expanded or back (`expand()`), and a press on either, the plus or a tab leaves the
keys in the shell. Copy and paste are the browser's own copy and paste events on
xterm's field (the app's Edit menu). The page answers tests through
`window.facilitatorTerminalPage` (`state()`, `lines({id, count})`, `type(text)`,
`selection()`, `run(name)`), which can do nothing a person at the panel cannot.

## The manifest

    <worktree>/data/.venv/bin/python3 desktop/shared/write_manifest.py
    shasum -a 256 -c desktop/shared/MANIFEST.sha256

One `<sha256>  <path>` line (two spaces) per file here except `build/`,
`__pycache__/` and the manifest itself, paths relative to the worktree's root,
sorted. After a change to any file here, rerun the guard's tests and the manifest,
and commit the file and the manifest together.

## Isolation, in plain words

Agent runs never use ports 8877 or 8878, never point an app at the main checkout or a
worktree folder (only at a fixture in the system temporary folder), never launch a
release or Uno build, and always carry the fixture's variables. Nothing under `/Applications`
is read, listed, run or copied: a fake `tailscale` comes first on PATH in every run
and the fixtures patch the Tailscale app fallbacks away. The machine's own Chrome and
browser profiles are never touched: "open outside" writes to a log in agent runs, and
downloads land in the fixture's own folder. No step records the screen or asks which
app is in front; a picture is of the app's own window only (its own capture, or
`screencapture -l` with that window's id). No agent run reads or writes the Mac's
clipboard. An app under test is never made the active app and its window is never
brought forward: each branch says how its test build shows a window without that. The
live board's data, the main checkout's `.venv` and other worktrees are never written.
Logs from agent runs go to a temporary or fixture folder, never the live board's. A
prompt nobody can answer is left alone and recorded. Only one build at a time takes
measurements.
