# desktop/electron: Facilitator Electron

The board in a Mac app of its own, drawn by Electron (Chromium). The app starts the
board guard (`../shared/board_guard.py`) with the board folder's own
`data/.venv/bin/python3`, shows "Starting the board" until the board is usable, then
the board's own pages from the board's own server at `http://127.0.0.1:<port>/`.
What both apps share, the board folder, the port, the guard, the fixtures and the
probes, is in `../shared/README.md`.

## Building

    npm --prefix desktop/electron ci --ignore-scripts
    npm --prefix desktop/electron run fetch-electron     # the pinned Electron, into .cache/electron
    npm --prefix desktop/electron run build:test         # out/test/Facilitator Electron.app
    npm --prefix desktop/electron run build:owner        # out/owner/Facilitator Electron.app

The worktree needs its own `data/.venv` first (`../shared/README.md`, Fixtures). The
app's version is the board's: the label on its home page (`app/index.html`,
`npversion`). The test build bakes `{"checkout": null}` into
`Contents/Resources/facilitator-app.json`; the owner build, a copy of the checked
test build, bakes `{"checkout": "<the folder beside this worktree>/facilitator"}` and
turns the node inspect fuse off. No build bakes a port: the app reads the board's
`data/run.config.json` at every launch, as `facilitator run` leaves it. Each build is
checked: the ad hoc signature, no hardened runtime, no quarantine, the fuses, the
plist (with the texts macOS shows for Apple Events from the terminal's programs and
for the Desktop, Documents and Downloads folders), the version Electron reports
(the archive's `package.json`) against the board's, the icon (made again from `app/assets/m-icon-512.png` when that is newer), the
archive holding only `package.json` and `src/`, the status and find pages beside it,
the terminal's page (`Resources/terminal/`, byte for byte `../shared/terminal`) and
node-pty's runtime files (`Resources/node-pty/`: `lib/`, the darwin-arm64 prebuild,
its license) beside it with `spawn-helper` executable, and no file the board writes
anywhere in the bundle. node-pty 1.1.0 is published with `spawn-helper` lacking its
execute bit; `node scripts/pty.mjs` sets it in `node_modules` (the unit tests run it
first), and the build sets it in the bundle.

## What the app does beyond showing the board

- View > Show Terminal (Command+J, which the board leaves alone): a terminal panel
  across the bottom of the window, over the board, with a real shell per project:
  the account's login shell (`-l`) in a pseudo terminal (node-pty), opened in the
  folder of the project the board shows, drawn by xterm.js
  (`../shared/terminal`). Showing a project for the first time with the panel up
  starts its shell; switching projects on the board switches the panel to that
  project's tabs. In the terminal: Command+T new tab, Command+W close tab, Command+K
  clear to start, Shift+Command+] and [ or Control+Tab step tabs, Command+1 to 9 pick
  one, Command+= - 0 text size, Command+J hide; copy, paste and select as in any
  page; drag the panel's top edge to resize it (kept in the profile). The Shell menu
  shows the same items. A shell that exits cleanly closes its tab, and the last tab
  closing hides the panel. Closing a tab whose shell runs a job, or quitting while
  any does, asks first as Terminal.app does ("Do you want to terminate running
  processes...", Terminate or Cancel); quitting ends every shell (SIGHUP, then
  SIGKILL after 2 s), and a SIGTERM or SIGINT sent to the app quits it without
  asking, as a Mac app sent one does. The shells live in the main process and speak to the page
  only over Electron's IPC from that one view: no port, no route, nothing on the
  board's server; the folders come from the board's own `GET /state` `pwds`. A
  project made on one of your servers keeps a folder on that server, so its shells
  run in this Mac's home folder, under a line saying where the project's folder is;
  the app never logs in to the server.
- The page's own question before it is left with unsaved work in the file
  navigator's editor: a reload, View > Board or Page view, and Quit ask "Leave
  site? Changes you made may not be saved." with Leave and Cancel, as Chrome asks.
  Cancel keeps the page and its words, and at Quit keeps everything running (the
  shells, the board). The question is a sheet that holds the app until it is
  answered. Closing the window (Command+W) only hides it and keeps the page, so it
  asks nothing; a SIGTERM or SIGINT leaves without asking.
- Edit > Find (Command+F, which the board leaves to the browser): a small field over
  the window's top right corner; Return and Shift+Return step through the matches,
  since the board keeps Command+G; Escape closes it. The board's own card search has
  no key (its magnifier opens it), so Command+F stays Find in page, as in Chrome, and
  the search panel, the links sheet and the folder picker leave Command+F and J to
  the app.
- A download the board makes itself (the token chart's picture, a `blob:` address)
  is saved into the Downloads folder under Chrome's " (1)" numbering; a web download
  goes to the default browser. macOS may ask once before an app writes there.
- The board's folder picker ("Open a new folder") is the board's own, drawn in the
  page and fed by the board's server, which the app starts: the first time it opens
  Desktop, Documents or Downloads, macOS may ask once, in Facilitator's name, whether
  it may read that folder. With the ad hoc signature macOS forgets the answer at
  every rebuild; a board started from Terminal asks in Terminal's name instead.
- View > Actual Size, Zoom In and Zoom Out are the menu's own items with no keys: the
  board cancels Command+0, = and -, and Command+0 opens its home page.
- A first launch, with no saved place, opens in full screen when the board's
  `run.config.json` says `app_fullscreen: true`, as `facilitator run` does.
- Log lines name a URL's scheme and why, never its host.

## Tests

    npm --prefix desktop/electron run test:unit
    node desktop/electron/scripts/run-tests.mjs tests/<name>.test.cjs [--out <tap file>]

The unit tests need nothing running. The driver tests run the packaged test build
(or `--dev`, Electron from `node_modules`) on fixtures, one file at a time:
`smoke`, `startup`, `lifecycle` (L1 to L8, L11, L12, and L14: `facilitator stop`
leaves the board down, says so, and Try again brings it back), `lifecycle-front` (L9
and L10), `lifecycle-l13` (about twelve minutes), `roundtrip`, `floor-fit`, `zoom`,
`keys` (with the board's newer keys: Control+Shift+W and S, the typing row's Tab,
Option+Up and Down and Command+Delete, Command+F and J left to the app while the
search panel, the links sheet and the folder picker are open, and Command+A keeping
to the answer's words, read by a recorder put in before the page's own scripts),
`routing`, `uploads`, `clipboard`, `tour` (with card search, the links sheet, the
bubble keys, the response piped out beside a long reply and the board's own folder
picker), `today` (what the board learned
since the first build: the chart's picture, Find, the magic box's frames, the port
from the board's config, unmoved and half-moved boards, the first full screen, the
onboarding, the chime, the settings kept at Quit), `phone`, `electron-only`,
`onscreen`, `visibility`, `terminal` (the shells per project, tabs, resizes, a
shell's exit, the questions before a job is ended, quit, no port and no route, the
channel taking only the terminal's page, its keys, copy and paste), `unsaved` (the
page's "Leave site?" for unsaved file work at a reload, View > Board and Quit, each
kept and let go, and a SIGTERM leaving without asking) and, last, `errors-log`. The terminal's shells in tests run in the fixture's fake home with
harmless commands only.

Every test run is a background run: the window shows without making the app the
active one (`showInactive`), the page and the window never take the keyboard focus,
the hook reopens with `open -g -a`, and native full screen, which moves the Mac to a
space of its own, is never entered, so its cases are skipped.
`FACILITATOR_APP_FOREGROUND=1` asks for the front instead, for a run at a Mac nobody
else is using. The app counts whether it ever became active, and `closeApp` writes
the counts to `runs/focus-ledger.jsonl` in the evidence folder. No test reads or
writes the Mac's clipboard: the copy button is checked with a stand-in for the page's
own clipboard call.

The driver, once attached, emulates a focused page, which Chromium keeps counted as
shown whatever the window does, so a test that reads the page's visibility starts the
app through the hook and reads it through the test channel (`tests/helpers/hooked.cjs`).
Electron tells a Mac page it is seen from the window's occlusion, so a shown window
that another app's window covers reads hidden.

| Variable | What it does |
| --- | --- |
| `FACILITATOR_APP_DEBUG_PORTS` | `inspect,devtools`: the driver's two debugging ports, instead of any free one |
| `FACILITATOR_APP_FOREGROUND` | `1`: show the window as a person's launch does, activating the app |
| `FACILITATOR_EVIDENCE_DIR` | where runs, captures and the ledgers go (default `../facilitator-internal/desktop-electron-evidence`) |
| `FACILITATOR_FIXTURE_PORTS` | `first-last`: the range fixtures pick their pair from (`../shared/README.md`) |

## The test channel

Alive only while `FACILITATOR_APP_PROFILE` is set: command files in
`<profile>/commands/`, answered in `<profile>/commands/results/`, driven by
`measure/hook.mjs` (`hook.json`). Besides the shared verbs (`../shared/README.md`,
The engine hook) it answers `full-screen` (refused in a background run), `find`
(Edit > Find opened with words in it; the count back), `window` (the window's id,
bounds, least size, frames' addresses and focus counts, after an optional `op` of
`minimize`, `restore`, `hide`, `show` or `size` with a content `width` and `height`),
`terminal` (an `op` of `open`, `hide`, `command` with a key's `name`, `type` with
`text` for the shown tab, `lines` of a tab's screen, `height` for the panel, `jobs`,
`answer` with `terminate` or `cancel` for the next question before a job is ended,
which a test run never shows, or `state`; each answers the panel, its shells and the
page's tabs), `leave` (an `answer` of `leave` or `stay` queued for the page's next
"Leave site?", which a test run never shows and answers `stay` when nothing is
queued; it answers the questions asked so far) and `capture` with `view: "find"` or
`"terminal"` for that page alone, or
`"window"` for the board's page with the terminal laid over it. A covered window's
views can have no frame to give, so a run with no driver may not get the terminal's
picture; the board's own page always gives one.
