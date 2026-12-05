// the main process of Facilitator. first, a downloaded copy on an account that has
// Facilitator Uno steps aside (W1); then the browser profile, before anything reads a
// path (root S15, S16); then the one-instance lock, which follows that profile; then the
// menu, the board window, the terminal panel, the Node the board's operator runs the agents on, the board guard, the
// routing, the share menu, the permissions, the usable clock and the quit sequence. what
// each kind of build does as it starts is one table (pure/uno.js, startSteps), which
// every start step here asks
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { app }: typeof import("electron") = require("electron");
const { chooseProfile, layoutOf, debugSwitchesRemoved }: import("./pure/profile").Api = require("./pure/profile");
const { startSteps, releaseBlocked, unoFolder, appDataFor, STEP_ASIDE, NOT_SET_UP }: import("./pure/uno").Api = require("./pure/uno");

// a test run never puts electron's error box up for an uncaught error: it says it
// on standard error and ends, so nothing appears on the Mac's screen
if (process.env.FACILITATOR_APP_PROFILE) {
  process.on("uncaughtException", error => {
    process.stderr.write(`uncaught: ${(error && error.stack) || error}\n`);
    app.exit(70);
  });
}

function readOr(file: string): string | null {
  try { return fs.readFileSync(file, "utf8"); } catch (e) { return null; }
}

const bakedText = app.isPackaged ? readOr(path.join(process.resourcesPath, "facilitator-app.json")) : null;
const layout = layoutOf(bakedText);
// the downloaded build takes a debugging port or pipe off its command line before ready: electron
// honours them in every build, and a page on that port is readable and changeable, the terminal's too
for (const name of debugSwitchesRemoved(layout)) app.commandLine.removeSwitch(name);
const steps = startSteps(layout);
const profile = chooseProfile({ envProfile: process.env.FACILITATOR_APP_PROFILE || "", isPackaged: app.isPackaged, layout });

if (stepAsideForUno()) {
  // this copy is quitting: nothing else runs
} else if (profile.kind === "refuse") {
  process.stderr.write("development launches need FACILITATOR_APP_PROFILE\n");
  app.exit(2);
} else {
  if (profile.kind === "test" || profile.kind === "scratch") {
    // a test run, and a test build started without its variables, never touch the Mac's own store of keys or
    // ask the person's password for it: electron's safeStorage, which holds the speech keys (speech-keys.js),
    // is given chromium's mock keychain in its place, before anything uses it
    app.commandLine.appendSwitch("use-mock-keychain");
    const dir = profile.kind === "test"
      ? profile.dir!
      : fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-electron-scratch-"));
    fs.mkdirSync(dir, { recursive: true });
    app.setPath("userData", dir);
    app.setPath("sessionData", dir);
    profile.dir = dir;
  } else if (steps.settingsFolder) {
    // Facilitator Uno's own folder, set before the lock: electron would otherwise name its
    // folder from package.json's productName, Facilitator, the downloaded copy's
    const dir = path.join(app.getPath("appData"), steps.settingsFolder);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    app.setPath("userData", dir);
    app.setPath("sessionData", dir);
  }
  if (!app.requestSingleInstanceLock()) app.exit(0);
  else run();
}

// W1, the one place a downloaded copy steps aside for Facilitator Uno: on an account that
// has Uno's folder it says so and quits (true), before it sets a path, takes the lock,
// lays out its board folder, moves an old board in, moves itself into Applications or
// shows the setup screen. a test run looks in the folder holding its test profile, never
// the account's, and writes the words to standard error in place of a box
function stepAsideForUno(): boolean {
  const testProfile = process.env.FACILITATOR_APP_PROFILE || "";
  if (!releaseBlocked(layout, fs.existsSync(unoFolder(appDataFor(testProfile, app.getPath("appData")))))) return false;
  if (testProfile) process.stderr.write(STEP_ASIDE + "\n");
  else require("electron").dialog.showErrorBox(STEP_ASIDE, "");
  app.exit(0);
  return true;
}

function run() {
  const { Menu, session }: typeof import("electron") = require("electron");
  const { resolveConfig, readRunConfig, firstFullScreen, checkFiles, originOf, originFromReady, reloadsAtReady, guardFlags }: import("./pure/config").Api =
    require("./pure/config");
  const { buildMenuTemplate }: import("./pure/menu-template").Api = require("./pure/menu-template");
  const { triggerFor }: import("./pure/clock").Api = require("./pure/clock");
  const { createLog }: import("./log").Api = require("./log");
  const { GuardClient }: import("./guard").Api = require("./guard");
  const { BoardWindow }: import("./board-window").Api = require("./board-window");
  const { StatusView }: import("./status-view").Api = require("./status-view");
  const { SetupView }: import("./setup-view").Api = require("./setup-view");
  const { AppReports, macosVersion }: import("./failure-report").Api = require("./failure-report");
  const { movesToApplications, phoneIsSetUp }: import("./pure/setup").Api = require("./pure/setup");
  const { TerminalPanel }: import("./terminal-panel").Api = require("./terminal-panel");
  const { createOpenOutside, wireBoard, wireDownloads, attachContextMenu }: import("./routing-wiring").Api = require("./routing-wiring");
  const { Share }: import("./share").Api = require("./share");
  const { installPermissions }: import("./permissions").Api = require("./permissions");
  const { createClock }: import("./usable").Api = require("./usable");
  const { LeaveQuestion }: import("./leave-question").Api = require("./leave-question");
  const { quitQuestions, lanesAtStake, agentsQuestion, keepsBoard, replacedLaunch }: import("./pure/quit-order").Api = require("./pure/quit-order");
  const { readSettings, writeSettings }: import("./app-settings").Api = require("./app-settings");
  const { mayRegister, turnOnAtFirstLaunch, openedAtLogin, loginItem, SETTINGS_PANE }: import("./pure/login").Api = require("./pure/login");
  const { trayTemplate, boardStateAfter }: import("./pure/tray-menu").Api = require("./pure/tray-menu");
  const { refusalWords }: import("./pure/refusal").Api = require("./pure/refusal");
  const { ProvenBoard, readState }: import("./pure/agent-key").Api = require("./pure/agent-key");
  const { BoardGate, cleanReady }: import("./pure/board-gate").Api = require("./pure/board-gate");
  const { WindowPass, lockRefusal, MISS_WINDOW_MS }: import("./window-pass").Api = require("./window-pass");
  const { UpdateRestart }: import("./update-restart").Api = require("./update-restart");
  const { CHECK_LINES }: import("./pure/app-update").Api = require("./pure/app-update");
  const { SettingsSignIn }: import("./settings-sign-in").Api = require("./settings-sign-in");
  const { Shells }: import("./shells").Api = require("./shells");

  const APP_QUIT_WAIT_MS = 12000;   // root S3: APP_QUIT_WAIT
  const UNLOAD_WAIT_MS = 1500;      // root S3: UNLOAD_WAIT
  const SHOW_AFTER_MS = 1000;
  const STATE_ASK_MS = 1500;        // the agents question's read of /state; a board that is slower asks nothing
  const KEY_TOLD_MS = 1000;         // a key pressed in the terminal is told to the board's page at most this often
  const RESTART_WAIT_MS = 10000;    // how long the updater has to restart the app after Restart now's quit is done
  // the activate macOS may send as it opens the app at login is not a person's
  // click, so the window it would show stays closed this long after launch
  const LOGIN_ACTIVATE_MS = 3000;
  const testRun = !!process.env.FACILITATOR_APP_PROFILE;
  // a test run never makes the app the active one or takes the keyboard focus,
  // unless it asks to (FACILITATOR_APP_FOREGROUND=1): someone else is using the Mac
  const background = testRun && process.env.FACILITATOR_APP_FOREGROUND !== "1";
  const shared = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, "..", "..", "shared");
  const guardScript = path.join(shared, "board_guard.py");
  const usableFile = app.isPackaged ? path.join(process.resourcesPath, "usable.js")
                                    : path.join(shared, "probes", "usable.js");
  const usableText = readOr(usableFile) || "false";
  const delay: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));

  const log = createLog();
  let baked = null;
  try { baked = bakedText ? JSON.parse(bakedText) : null; } catch (e) { baked = null; }
  const config = resolveConfig(process.env, baked);
  // the board's address: one live value, set again from each ready, since the guard
  // may move the board to a free pair (as facilitator run does), and read at use
  // everywhere through boardOrigin
  let origin = config.error ? null : originOf(config.port!);
  const boardOrigin = () => origin;
  // the board the guard last said is ready, which the agent key may go to (pure/agent-key.js)
  const provenBoard = new ProvenBoard();
  const keyFor = () => provenBoard.headers(origin, config.folder!);
  // the window's gate on the board's address (pure/board-gate.js): shut from the guard's first word that
  // the board is going or gone, and opened by the work a ready does (atReady)
  const gate = new BoardGate();
  const runConfig = config.error ? null : readRunConfig(config.folder!);
  // the bundle a packaged app runs from, which the guard writes into the record the
  // CLI reads (data/desktop-app.json)
  const bundle = app.isPackaged ? path.resolve(process.execPath, "..", "..", "..") : null;

  log({ kind: "launch", pid: process.pid, engine: "electron", version: app.getVersion(),
        electron: process.versions.electron, chrome: process.versions.chrome, packaged: app.isPackaged,
        background: background || undefined });

  // "Report to developer" on the setup box and the start screens: the app's own route to
  // PostHog, the only one these places use (failure-report.js).
  const reports = new AppReports({ folder: config.folder || "", version: app.getVersion(),
                                   macos: macosVersion(process.getSystemVersion()), log });

  let boardWindow: InstanceType<typeof BoardWindow> | null = null;
  let status: InstanceType<typeof StatusView> | null = null;
  let setup: InstanceType<typeof SetupView> | null = null;
  let share: InstanceType<typeof Share> | null = null;
  let terminal: InstanceType<typeof TerminalPanel> | null = null;
  let terminalShown = false;
  let keyToldAt = 0;                // when the board's page was last told of a key pressed in the terminal
  let lastFullScreen = false;
  let quitConfirmed = false;        // the terminal's question before quit was answered Terminate
  let agentsConfirmed = false;      // the agents question was answered Quit, or had nothing to ask
  let quitAsking = false;
  let quitStart = "menu";           // how the quit started (src/pure/quit-order.js)
  let lastQuitQuestion: { lanes: number; answer: string; dontAsk: boolean; t: number } | null = null;      // the agents question last asked, for a test run to read
  const settingsFile = path.join(app.getPath("userData"), "app-settings.json");
  const settings = readSettings(settingsFile);
  // a test run is answered through its test channel, never by a sheet
  const quitAnswers: { answer: string; dontAsk: boolean }[] | null = testRun ? [] : null;
  let boardState: TrayBoard = { state: "starting", port: config.error ? null : config.port };   // for the menu bar item
  let tray: InstanceType<import("./tray").Api["BoardTray"]> | null = null;
  let startedHidden = false;        // macOS opened the app at login: no window until asked
  let quietStart = false;           // a copy opened in place of one that closed for it
  let readyAt = 0;
  let leave: InstanceType<typeof LeaveQuestion> | null = null;                 // the page's "Leave site?" (leave-question.js)
  let leaving = false;              // the app's own load of another address, for the question's why
  let guard: InstanceType<typeof GuardClient> | null = null;
  let appUpdate: InstanceType<import("./app-update").Api["AppUpdate"]> | null = null;   // a release build's own update (app-update.js)
  let updateRestart: InstanceType<typeof UpdateRestart> | null = null;   // the person's Restart now on the "Update ready" pop-up (update-restart.js)
  let updateCheck: Promise<CheckResult> | null = null;   // the person's Check for Updates, while one runs (checkForUpdates)
  let settingsSignIn: InstanceType<typeof SettingsSignIn> | null = null; // the person's Sign in on an agent's row in Settings (settings-sign-in.js)
  let windowPass: InstanceType<typeof WindowPass> | null = null;   // the app's way through the board's lock (window-pass.js)
  let speechKeys: InstanceType<import("./speech-keys").Api["SpeechKeys"]> | null = null;   // the speech to text keys, kept in the app (speech-keys.js)
  let speechLine: InstanceType<import("./speech-line").Api["SpeechLine"]> | null = null;   // its line to the board, which asks for each dictation's token (speech-line.js)
  let loadSeq = 0;                  // each loadBoard, so that a later one leaves an earlier one's load undone
  let lockRetries = 0;              // new passes tried since the board last loaded
  let lockEntering = false;         // a new pass is being got after the board refused the window
  let lockCancelled = false;        // the board's refusal was cancelled before it drew, so its failed load is no news
  let clock: ReturnType<typeof createClock> | null = null;
  let hooks: ReturnType<import("./test-hooks").Api["installTestHooks"]> | null = null;                 // the test-only hooks, while FACILITATOR_APP_PROFILE is set
  let quitState = "running";        // running, quitting, done
  let boardRequested = false;       // the board has been asked for once
  let boardCommitted = false;       // the board's / has committed once
  let homeOnce = false;             // the board's next page opens on home: a board set up earlier was just moved in
  let loadRetried = false;
  let lastRefusal: string | null = null;           // the text of the refusal the error page shows, until a ready
  const focusSeen = { appActive: 0, windowFocus: 0 };   // what a test run reads back

  const win = () => boardWindow && boardWindow.win;

  function loginSettingsNow() {
    try { return app.getLoginItemSettings(); } catch (e) { return {}; }
  }

  // Open at Login, from the app menu or the menu bar item: only the person's own
  // copy registers with macOS (pure/login.js); while macOS waits for approval the
  // item opens the Login Items pane instead
  function toggleLogin() {
    const item = loginItem(loginSettingsNow(), profile.kind);
    if (item.action === "settings") {
      require("electron").shell.openExternal(SETTINGS_PANE).catch(() => {});
      log({ kind: "login-item", event: "settings" });
    } else if (item.action === "skip") {
      log({ kind: "login-item", event: "skipped" });
    } else {
      app.setLoginItemSettings({ openAtLogin: !item.checked });
      settings.loginTurnedOn = true;
      writeSettings(settingsFile, settings);
      log({ kind: "login-item", event: item.checked ? "off" : "on" });
    }
    setMenu(lastFullScreen);
    updateTray();
    tellBoardLogin();
  }

  // the board's page is told the setting changed (the preload turns it into an event), for Settings' Open at
  // Login to read it again: a press on either menu's item reaches the page's switch this way
  function tellBoardLogin() {
    const w = win();
    if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send("facilitator-login");
  }

  // Settings' Open at Login (the page's facilitatorApp.login): the item as the menus show it, and the switch's
  // press. a press wanting it on or off does what the menus' item does, when that is a change, so both
  // places always show one setting; while macOS waits for approval, wanting it on opens the Login Items pane
  // as the menus' item does. the answer is the item as it stands afterwards
  function loginForBoard(want: unknown): LoginItem {
    const item = loginItem(loginSettingsNow(), profile.kind);
    if (typeof want === "boolean" &&
        ((item.action === "toggle" && item.checked !== want) || (item.action === "settings" && want))) toggleLogin();
    return loginItem(loginSettingsNow(), profile.kind);
  }

  // the menu bar item's menu, built again from the board's state and the login setting
  function updateTray() {
    if (!tray) return;
    tray.update(trayTemplate({
      board: boardState,
      login: loginItem(loginSettingsNow(), profile.kind),
      on: {
        open: () => {
          if (!boardWindow || !boardWindow.alive()) return;
          boardWindow.reopen("tray");
          if (!background) app.focus({ steal: true });
        },
        login: toggleLogin,
        quit: () => app.quit(),
      },
    }));
  }

  // Check for Updates…, from the app menu and from Settings (the page's facilitatorApp.checkForUpdates): the
  // downloaded app's update looks at once and answers in one line (app-update.js, checkNow). a build that is not
  // the downloaded app has no update to look with, and says so. one check at a time: a press while one runs
  // gets that check's answer, and the menu item reads "Checking for Updates…" meanwhile
  function checkForUpdates(): Promise<CheckResult> {
    if (!updateCheck) {
      const failed: CheckResult = { kind: "failed", line: CHECK_LINES.failed };
      const none: CheckResult = { kind: "none", line: CHECK_LINES.notTheApp };
      const run = appUpdate ? appUpdate.checkNow().catch(() => failed) : Promise.resolve(none);
      updateCheck = run.finally(() => { updateCheck = null; setMenu(lastFullScreen); });
      setMenu(lastFullScreen);
    }
    return updateCheck;
  }

  // what the menu's check came to, as a sheet on the board's window while it is shown, or a box of its own. a
  // test run puts none up: it only logs that it would have
  async function showUpdateCheck(result: CheckResult) {
    if (testRun) {
      log({ kind: "update", event: "shown", found: result.kind });
      return;
    }
    const { dialog }: typeof import("electron") = require("electron");
    const options: Electron.MessageBoxOptions = { type: "info", message: result.line, buttons: ["OK"], defaultId: 0, noLink: true };
    if (boardWindow && boardWindow.alive() && win()!.isVisible()) await dialog.showMessageBox(win()!, options);
    else await dialog.showMessageBox(options);
  }

  function setMenu(fullScreen: boolean) {
    lastFullScreen = fullScreen;
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate({
      appName: app.name,
      fullScreen,
      terminalShown,
      updateChecking: updateCheck !== null,
      login: loginItem(loginSettingsNow(), profile.kind),
      on: {
        checkForUpdates: () => { checkForUpdates().then(showUpdateCheck).catch(() => {}); },
        login: toggleLogin,
        terminal: name => { if (terminal) terminal.command(name); },
        zoom: direction => boardWindow && boardWindow.zoom(direction),
        board: () => { if (origin && boardWindow!.alive()) load(origin + "/"); },
        pageView: () => { if (origin && boardWindow!.alive()) load(origin + "/page"); },
      },
    })));
  }

  // the app's own load of an address, which the page's question names as navigate
  function load(url: string) {
    leaving = true;
    lockCancelled = false;
    win()!.loadURL(url).catch(() => {});
  }

  // the board's first load, and the load after a move: a new pass first, so that the
  // board's lock lets the window in, and then the page. `from` is the address the board
  // was at, for a board that moved. a load that was asked for again while the pass was
  // being got is the later one's to make; the board is loaded even when no pass was
  // made, since a board without the lock opens and a locked one is dealt with by
  // onLockRefused. a ready has made its pass already (atReady), and asks no second
  async function loadBoard(from?: string | null, passMade = false) {
    boardRequested = true;
    const seq = ++loadSeq;
    if (!passMade && windowPass && origin) await windowPass.enter(origin, from).catch(() => false);
    if (seq !== loadSeq || quitState !== "running" || !origin || !boardWindow || !boardWindow.alive()) return;
    load(boardPage());
  }

  // the board's page. until it has committed once after the setup box moved a board set
  // up earlier in, it is asked to open on home (?home, which the page reads once and
  // takes off its address): what that board's browser had open stays in that browser
  function boardPage() {
    return origin + (homeOnce ? "/?home" : "/");
  }

  // the board's lock turned the window away: a 401 for the board's page (main: caught
  // before it draws, so the lock's own page is never seen), or for something the page
  // asks for after it has loaded, as when the board no longer keeps the window's
  // cookie, which the page's service worker lets a reload get past without a request
  // for the page. the first time since the board last loaded, a new pass is got, the
  // board's reading of its list of windows is waited out and the page is opened
  // again; a refused page open the second time is the status view's error, with Try
  // again
  function onLockRefused(main: boolean) {
    if (main) lockCancelled = true;
    if (lockEntering) return;
    if (main || lockRetries === 0) log({ kind: "window", event: "locked", main, retries: lockRetries });
    if (lockRetries >= 1) {
      if (main) status!.show("error", "The board page did not load.", () => {
        lockRetries = 0;
        loadBoard().catch(() => {});
      }, undefined, "", { step: "app start: board page did not load (the board's lock turned the window away)",
                          reason: "The board page did not load.", error: "401 from the board, twice" });
      return;
    }
    lockRetries += 1;
    lockEntering = true;
    (async () => {
      if (windowPass && origin) await windowPass.enter(origin).catch(() => false);
      await delay(MISS_WINDOW_MS);
    })().then(() => {
      lockEntering = false;
      if (quitState === "running" && origin && boardWindow && boardWindow.alive()) load(boardPage());
    }, () => { lockEntering = false; });
  }

  // why the page is being left, asked once per question: the quit's blank page, the
  // app's own load of another address that has not committed yet, or else a reload
  function leaveWhy() {
    if (quitState === "quitting") return "quit";
    const why = leaving ? "navigate" : "reload";
    leaving = false;
    return why;
  }

  // the guard's events (root S3 to S6); the page's own banner covers a lost board.
  // over a board that has loaded, a ready takes the status view away, whether it
  // shows a refusal or the "Starting the board" that Try again put up. a ready on
  // another address than the page's (the board moved) loads the board there, where
  // the page's own question about unsaved file work is asked as for any load.
  // quit-asked is facilitator stop asking the app to quit. a refusal says its text
  // once, and when it comes back the same, when it was tried (pure/refusal.js).
  // the window's gate (pure/board-gate.js) shuts at every word about the board but
  // the pass and the asks to quit, and the guard's `stopping` is answered once it is
  // shut, so the guard stops the board only when nothing of the window is going to it
  function onGuardEvent(event: GuardEvent) {
    if (hooks) hooks.note({ event: event.event, mode: event.mode, reason: event.reason });
    provenBoard.onGuardEvent(event);
    gate.onGuardEvent(event);
    if (speechLine) speechLine.onGuardEvent(event);
    if (event.event === "pass") {
      if (windowPass) windowPass.onGuardEvent(event);
      return;
    }
    if (event.event === "stopping" && gate.isClosed() && guard) guard.say("gated");
    const before = boardState;
    boardState = boardStateAfter(boardState, event);
    if (boardState !== before) updateTray();
    if (event.event === "ready") {
      lastRefusal = null;
      startAppUpdate(false);
      const now = originFromReady(event.url);
      const moved = !!now && now !== origin;
      const wasAt = origin;
      if (moved) {
        origin = now;
        log({ kind: "window", event: "address", port: Number(now.split(":").pop()) });
      }
      // the status view answers at once; the page's load waits for the work atReady does
      if (!boardRequested || !boardCommitted || moved) {
        if (status!.state === "error") status!.show("starting", "Starting the board");
      } else if (status!.state !== "none") {
        status!.hide();
      }
      atReady(event, moved, wasAt).catch(() => {});
    } else if (event.event === "moved") {
      log({ kind: "board", event: "moved", from: event.from, to: event.to, why: event.why });
    } else if (event.event === "quit-asked") {
      log({ kind: "quit", stage: "asked" });
      if (quitState === "running") quitStart = "quit-asked";
      app.quit();
    } else if (event.event === "replace-asked") {
      log({ kind: "quit", stage: "replace-asked" });
      if (quitState === "running") quitStart = "replace";
      app.quit();
    } else if (event.event === "refused") {
      const words = refusalWords(event, lastRefusal, new Date(),
                                 d => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" }));
      lastRefusal = event.text || "The board could not start.";
      // a board someone stopped is no failure: nothing to report
      const report = event.reason === "board-stopped" ? null
        : { step: `app start: the board could not start (${event.reason || "unknown"})`, reason: words, error: event.text || "" };
      status!.show("error", words, () => guard!.retry(), event.reason === "board-stopped" ? "Start the board" : "Try again", "", report);
      if (event.reason !== "board-stopped") startAppUpdate(true);
    }
  }

  // what a ready does: the window's connections to the board's address closed, its service
  // workers there cleared, a new pass made, and then the gate opened (cleanReady), before the
  // page loads or goes on. a board that came back is thus loaded by a window that holds
  // nothing from the stop: no connection, no worker and no pass of a program that held the
  // port, and the board has let go of every pass it held (it empties its list at each start).
  // a word about the board that comes while this runs leaves the gate shut and the work to
  // that word's own ready. the first load, a load after a move and a load of a page that
  // never committed make the page; the ready that ends a restart loads it again, through
  // its own "Leave site?" question; any other ready leaves the page alone, and its next
  // requests carry the new pass
  async function atReady(event: GuardEvent, moved: boolean, wasAt: string | null) {
    const here = origin;
    if (!here) return;
    const ses = session.defaultSession;
    const opened = await cleanReady(gate, here, moved ? wasAt : null, {
      closeConnections: () => ses.closeAllConnections(),
      clearWorkers: address => ses.clearStorageData({ origin: address, storages: ["serviceworkers"] }),
      enterPass: (address, from) => (windowPass ? windowPass.enter(address, from) : Promise.resolve(false)),
    });
    if (!opened || quitState !== "running" || origin !== here) return;
    if (!boardRequested) {
      loadBoard(null, true).catch(() => {});
    } else if (!boardCommitted || moved) {
      loadBoard(moved ? wasAt : null, true).catch(() => {});
    } else if (reloadsAtReady(event, { committed: boardCommitted, moved }) && boardWindow!.alive()) {
      // a restart through the app: the page was loaded from the board that stopped,
      // so it loads again, through its own "Leave site?" question for unsaved work
      log({ kind: "window", event: "reload", why: "restart" });
      load(here + "/");
    }
  }

  // a release build lays its board folder out first (board-folder.js): the program
  // copied out of the bundle, the bundled Python copied beside the board folder, and
  // data/.venv made from that copy. Facilitator Uno's the same, but its program is
  // already there. then the board starts, unless the person's setup has not run yet.
  // the other builds start at once
  function begin() {
    if (steps.program && !config.error) prepareThenStart().catch(error => failPrepare(error));
    else startBoard();
  }

  // the Node the board's operator runs each agent's adapter on, put in the board folder (node-copy.js) before anything
  // that starts the board, the program copy or the operator: a complete copy is left as it is, so this costs a
  // file read once it is there. a failure shows on the status view with Try again and starts nothing. a development
  // launch (electron from node_modules) carries no Node and so puts none, and starts no agents. true to go on
  let nodePlacing: Promise<boolean> | null = null;   // the one that runs now, so two starts never stage the same folder
  function nodeInPlace(): Promise<boolean> {
    if (!app.isPackaged || !config.folder) return Promise.resolve(true);
    if (nodePlacing) return nodePlacing;
    const { placeNode }: import("./node-copy").Api = require("./node-copy");
    const placing = placeNode({ folder: config.folder, resources: process.resourcesPath, log }).then(got => {
      if (quitState !== "running") return false;
      if (got.ok) return true;
      status!.show("error", got.text, begin, undefined, got.code, { step: `app start: node (${got.step})`, reason: got.text,
                                                                    error: got.code || got.text });
      startAppUpdate(true);
      return false;
    }).finally(() => { if (nodePlacing === placing) nodePlacing = null; });
    nodePlacing = placing;
    return placing;
  }

  function failPrepare(error: unknown) {
    const text = `Facilitator could not get its board folder ready. ${error instanceof Error ? error.message : String(error)}`;
    log({ kind: "board-folder", event: "failed", step: "unexpected", detail: text, level: "error" });
    status!.show("error", text, begin, undefined, "", { step: "app start: board folder (unexpected)", reason: text,
                                                     error: error instanceof Error ? error.stack || error.message : String(error) });
    startAppUpdate(true);
  }

  async function prepareThenStart() {
    const { prepareBoardFolder }: import("./board-folder").Api = require("./board-folder");
    const { pythonCopyOf }: import("./pure/board-folder").Api = require("./pure/board-folder");
    // a release's folder is the app's own to lay out, so its Node goes in first; Facilitator Uno's board is not set up
    // until its move has run, and nothing is made in it before that, so its Node goes in when its board starts
    if (steps.program === "bundle" && !await nodeInPlace()) return;
    const got = await prepareBoardFolder({ folder: config.folder!, resources: process.resourcesPath, python: pythonCopyOf(config.folder!),
                                           port: config.port!, log, program: steps.program! });
    if (quitState !== "running") return;
    if (!got.ok) {
      status!.show("error", got.text, begin, undefined, got.code, { step: `app start: board folder (${got.step})`, reason: got.text,
                                                                   error: got.code || got.text });
      startAppUpdate(true);
      return;
    }
    // the folder exists now: its real path is the one the guard and the board agree on
    try { config.folder = fs.realpathSync(config.folder!); } catch (e) { /* the guard says so */ }
    // the 7 days after an old folder's board was moved in: the check runs at each start,
    // beside the board's own start (it hashes the old folder, which can take a while), and
    // a test run records the Trash call instead of making it. never on Facilitator Uno,
    // whose old folder is the cloned one its program comes from
    if (steps.moveCheck) {
      const { checkMoveFrom }: import("./board-folder").Api = require("./board-folder");
      checkMoveFrom({ folder: config.folder!, log, trash: trashOld })
        .catch(error => log({ kind: "move-check", event: "unexpected", detail: error instanceof Error ? error.message : String(error), level: "error" }));
    }
    if (!got.setupNeeded) startBoard();
    else if (steps.setupMissing === "setup") onSetupNeeded();
    else notSetUp();
  }

  // Facilitator Uno before its board is set up (its program, uno.json or the setup marker
  // missing): W2, and no board; Try again looks again
  function notSetUp() {
    log({ kind: "setup", event: "not-set-up", folder: config.folder });
    status!.show("error", NOT_SET_UP, begin);
  }

  // the old folder to the Trash, never deleted outright; test runs write the call down
  // (trash-calls.jsonl in the profile) and move nothing
  async function trashOld(old: string): Promise<void> {
    if (testRun) {
      fs.appendFileSync(path.join(profile.dir!, "trash-calls.jsonl"), JSON.stringify({ path: old }) + "\n");
      return;
    }
    await require("electron").shell.trashItem(old);
  }

  // the person's setup has not run (data/.facilitator-app-setup.json is missing): the board
  // is not started. the setup view lays the installer's box over the status view's
  // startup globe; the installer runs the setup's steps, or, for a board set up
  // earlier in an older cloned Facilitator, the steps that move it in. when it ends well
  // the setup is written down and the board starts, and the globe is raised over the
  // box, so that the window is turning while the board starts and its page loads
  function onSetupNeeded() {
    log({ kind: "setup", event: "needed", folder: config.folder });
    setupView().show().catch(() => {});
  }

  // the setup box, made once: the first-open setup's and the phone's steps' alike
  function setupView() {
    if (!setup) setup = new SetupView(win()!, { folder: config.folder!, version: app.getVersion(), log, onDone: setupDone, reports, agentEnv,
                                                openOutside: createOpenOutside({ openLog: process.env.FACILITATOR_APP_OPEN_LOG || "", log }),
                                                focusBoard: () => { const w = win(); if (!background && w && !w.isDestroyed()) w.webContents.focus(); } });
    return setup;
  }

  // Set up your phone (the bar's round button, Settings' Phone app row): the setup screen, the window's whole size as
  // the first-open setup's is, with the phone's steps in it (setup-view.js). "opened"; "ask" for a phone that has no
  // password yet and a press that is not yet the person's yes, which the board's page asks about first and then calls
  // again with confirmed (a phone already set up goes straight to its code); "busy" while a setup box is up already
  // (the first-open setup's, or this one's); "unavailable" where the app has no board folder, the window is gone or the app is quitting
  function phoneIsSetUpHere(): boolean {
    try {
      return phoneIsSetUp(fs.readFileSync(path.join(config.folder!, "data", "bridge-auth.json"), "utf8"));
    } catch (e) {
      return false;
    }
  }
  function openPhoneSetup(confirmed: boolean): "opened" | "ask" | "busy" | "unavailable" {
    if (config.error || !config.folder || !win() || win()!.isDestroyed() || quitState !== "running") return "unavailable";
    const box = setupView();
    if (box.active()) return "busy";
    if (!confirmed && !phoneIsSetUpHere()) return "ask";
    box.show(true).catch(() => {});
    return "opened";
  }

  // a move of a board set up earlier wrote the marker itself, naming the folder the board
  // came from, and it is kept; the moved board then opens on home (boardPage)
  function setupDone() {
    const marker = path.join(config.folder!, "data", ".facilitator-app-setup.json");
    const moved = fs.existsSync(marker);
    if (!moved) {
      try {
        fs.writeFileSync(marker, JSON.stringify({ version: 1, at: new Date().toISOString() }, null, 2) + "\n");
      } catch (error) {
        log({ kind: "setup", event: "marker-failed", detail: error instanceof Error ? error.message : String(error), level: "error" });
      }
    }
    log({ kind: "setup", event: "done", moved });
    if (moved) homeOnce = true;
    // the box's last lines would sit still for as long as the board takes: the globe is raised over the box, which stays
    // below it, to go when the board's page has drawn or an error has to be seen (setup-view.js release)
    status!.raise();
    startBoard();
  }

  // the environment the board's operator is started with, through the guard, and the one the setup's
  // sign-in runs in: the operator reads the sign-in it makes through this same environment
  function agentEnv(): EnvVars {
    return { ...process.env, ...config.env };
  }

  function startBoard() {
    if (config.error) {
      log({ kind: "config", source: config.source, port: null, env_names: [], missing: null });
      status!.show("error", config.error, () => status!.show("error", config.error!, null));
      return;
    }
    const missing = checkFiles(config.folder!);
    log({ kind: "config", source: config.source, port: config.port, env_names: Object.keys(config.env!),
          missing: missing ? missing.missing : null });
    if (missing) {
      status!.show("error", missing.text, begin);
      startAppUpdate(true);
      return;
    }
    if (guard && guard.alive()) return;
    // the Node is put in place before the guard, which starts the operator that runs on it; a complete copy is a
    // file read, so this is cheap after the first call (prepareThenStart's) and gives every kind of build its Node
    nodeInPlace().then(ok => { if (ok && !(guard && guard.alive())) launchGuard(); }, error => failPrepare(error));
  }

  function launchGuard() {
    guard = new GuardClient({
      argv: [path.join(config.folder!, "data", ".venv", "bin", "python3"), guardScript,
             "--checkout", config.folder!, "--port", String(config.port), "--engine", "electron",
             ...guardFlags(process.env, bundle)],
      cwd: config.folder!,
      env: agentEnv(),
      log,
      onEvent: onGuardEvent,
      onFatal: (text, tail) => {
        status!.show("error", text, () => guard!.retry(), undefined, "",
                     { step: "app start: the board could not start (board helper stopped twice)",
                       reason: text, error: text, lines: tail });
        startAppUpdate(true);
      },
    });
    guard.start();
  }

  // a release build's own update (app-update.js; the start steps' updates), once its board
  // is first ready: it asks the board what its look found and has electron's updater
  // download a newer version, applied the next time the app opens; it never quits the app
  // by itself (only the person's Restart now does, update-restart.js). a board that fails to start
  // starts it too (down): a refusal, the helper stopping twice, and a start that fails before the helper
  // (Node, the board folder, a missing file, a throw in the ready handler), pointed at the release feed's own address with no board to ask, so a
  // fixed release comes in at the next quit and open; there is one updater, which a ready after
  // that turns back to asking the board.
  // a test run starts it only when FACILITATOR_APP_UPDATE_FEED names a loopback address
  // for the updater
  function startAppUpdate(down: boolean) {
    if (!steps.updates || !config.folder) return;
    if (appUpdate) {
      appUpdate.setBoardDown(down);
      return;
    }
    const { AppUpdate }: import("./app-update").Api = require("./app-update");
    const { feedAddress, loopback, updatesOff }: import("./pure/app-update").Api = require("./pure/app-update");
    const named = testRun ? process.env.FACILITATOR_APP_UPDATE_FEED || "" : "";
    if (testRun && !loopback(named)) return;
    let feed = null;
    try {
      feed = JSON.parse(fs.readFileSync(path.join(process.resourcesPath, "board", "app", "release-feed.json"), "utf8"));
    } catch (e) { /* no address: the updater is never pointed anywhere, which the log says */ }
    appUpdate = new AppUpdate({
      updater: require("electron").autoUpdater,
      appVersion: app.getVersion(),
      expected: feedAddress(feed, process.arch),
      testRun,
      named,
      origin: boardOrigin,
      headers: keyFor,
      log,
      updatesOff: () => {
        try { return updatesOff(fs.readFileSync(path.join(config.folder!, "data", "settings.json"), "utf8")); } catch (e) { return false; }
      },
    });
    appUpdate.setBoardDown(down);
    appUpdate.start();
    log({ kind: "update", event: "started", test: testRun || undefined, down: down || undefined });
  }

  function wireBoardPage(w: Electron.BrowserWindow) {
    const wc = w.webContents;
    leave!.wire(wc);
    wc.on("did-navigate", (event, url) => {
      leaving = false;
      if (origin && url.startsWith(origin + "/")) {
        lockRetries = 0;
        homeOnce = false;
      }
      const trigger = triggerFor({ type: "commit", url }, { boardCommitted }, origin);
      if (trigger) {
        boardCommitted = true;
        loadRetried = false;
        clock!.start(trigger);
      }
    });
    wc.on("did-fail-load", (event, code, description, url, isMainFrame) => {
      if (isMainFrame) leaving = false;
      if (isMainFrame && lockCancelled) {   // the lock's refusal, cancelled on purpose (onLockRefused)
        lockCancelled = false;
        return;
      }
      if (!isMainFrame || code === -3 || !origin || !String(url).startsWith(origin + "/")) return;
      log({ kind: "window", event: "load-failed", code, level: "error" });
      if (!loadRetried) {
        loadRetried = true;
        setTimeout(() => { if (boardWindow!.alive()) w.loadURL(boardPage()).catch(() => {}); }, 1000);
      } else {
        status!.show("error", "The board page did not load.", () => {
          loadRetried = false;
          w.loadURL(boardPage()).catch(() => {});
        }, undefined, "", { step: "app start: board page did not load", reason: "The board page did not load.",
                            error: `load failed: ${code} ${description}` });
      }
    });
    wc.on("render-process-gone", (event, details) => {
      if (quitState !== "running") return;
      log({ kind: "window", event: "page-gone", reason: details && details.reason, level: "error" });
      status!.show("error", "The board page stopped.", () => wc.reload(), undefined, "",
                   { step: "app start: board page stopped", reason: "The board page stopped.",
                     error: `page process gone: ${details && details.reason} (exit code ${details && details.exitCode})` });
    });
  }

  app.on("window-all-closed", () => { /* closing hides; the app stays until quit */ });

  app.on("activate", () => {
    if (startedHidden && Date.now() - readyAt < LOGIN_ACTIVATE_MS) {
      log({ kind: "window", event: "activate-at-login" });
      return;
    }
    if (boardWindow && boardWindow.needsReopen()) boardWindow.reopen("activate");
  });

  app.on("second-instance", () => {
    log({ kind: "window", event: "second-instance" });
    if (boardWindow && boardWindow.alive()) {
      boardWindow.reopen("second-instance");
      if (!background) app.focus({ steal: true });
    }
  });

  // a test run notes it if the app was ever made the active one, or its window took
  // the focus, so a run can show it left the Mac's front app alone
  if (testRun) {
    app.on("did-become-active", () => {
      focusSeen.appActive += 1;
      log({ kind: "window", event: "app-active" });
    });
  }

  // a quit someone took back: nothing was ended, and the next quit asks again
  function keepRunning(why: string) {
    quitState = "running";
    quitConfirmed = false;
    agentsConfirmed = false;
    quitStart = "menu";
    log({ kind: "quit", stage: "kept", why });
    if (updateRestart) updateRestart.kept();   // a Restart now that was taken back: the pop-up stays, answered "kept"
  }

  // the quit is done: when the person pressed Restart now it is the updater that restarts the app onto
  // the version it downloaded (it closes the windows and quits by itself), else the app quits as any quit
  // the updater says nothing when it has no update to restart onto, so the app quits by itself if it
  // is still here RESTART_WAIT_MS after it was asked; the downloaded update is then applied as the app exits
  function finishQuit() {
    if (updateRestart && updateRestart.finish()) {
      setTimeout(() => { log({ kind: "update", event: "restart-stalled", level: "error" }); app.quit(); }, RESTART_WAIT_MS);
      return;
    }
    app.quit();
  }

  // "Quit Facilitator?" while an agent listens on a project or holds a card of it:
  // Quit stops the board for them all, and they do not come back by themselves.
  // true to go on quitting. the board's /state is read with a short wait; a board
  // that does not answer in time, or names none, asks nothing. "Don't ask again"
  // is kept in the profile
  async function askAgents() {
    const state = origin ? await readState(origin, config.folder!, STATE_ASK_MS, provenBoard) : null;
    const lanes = lanesAtStake(state);
    if (!lanes) return true;
    const words = agentsQuestion(lanes);
    let answer;
    let dontAsk = false;
    if (quitAnswers) {
      const next = quitAnswers.shift();
      answer = next ? next.answer : "cancel";
      dontAsk = !!(next && next.dontAsk);
    } else {
      const { dialog }: typeof import("electron") = require("electron");
      // a window see-through while it leaves full screen to close (board-window.js) is put up as a hidden one is
      if (boardWindow && boardWindow.alive() && (!win()!.isVisible() || win()!.getOpacity() < 1)) boardWindow.reopen("quit");
      const options: Electron.MessageBoxOptions = { type: "question", message: words.message, detail: words.detail, buttons: words.buttons,
                        defaultId: 1, cancelId: 1, noLink: true, checkboxLabel: words.checkboxLabel,
                        checkboxChecked: false };
      const got = boardWindow && boardWindow.alive() ? await dialog.showMessageBox(win()!, options)
                                                     : await dialog.showMessageBox(options);
      answer = got.response === 0 ? "quit" : "cancel";
      dontAsk = !!got.checkboxChecked;
    }
    if (dontAsk) {
      settings.askBeforeQuit = false;
      writeSettings(settingsFile, settings);
    }
    lastQuitQuestion = { lanes, answer, dontAsk, t: Date.now() };
    log({ kind: "quit", stage: "agents", lanes, answer, dont_ask: dontAsk || undefined });
    return answer === "quit";
  }

  // quit (root S12, src/pure/quit-order.js): while a terminal shell has a job running
  // the app asks first, as Terminal.app does; then, from the app's own Quit while an
  // agent listens, whether to stop the board for them (askAgents); then a blank page for at most
  // UNLOAD_WAIT, which is where the page's own "Leave site?" is asked; then, with the
  // page gone, the shells are ended and the guard told to quit, and its bye awaited,
  // all within APP_QUIT_WAIT; nothing else waits. the blank page is also what lets the
  // board's own pagehide flush its layout settings first. any Cancel keeps the app,
  // its shells, the guard and the board as they were. a quit facilitator restart asked
  // for, to bring in a new copy of the app, tells the guard to detach instead, which
  // leaves the board running for the new copy, and notes for it whether the window
  // was shown
  app.on("before-quit", event => {
    if (quitState === "done") return;
    event.preventDefault();
    const asks = quitQuestions(quitStart);
    if (quitState === "running" && asks.terminal && !quitConfirmed && terminal && terminal.shells.sessions.size) {
      if (quitAsking) return;
      quitAsking = true;
      terminal.confirmQuit().then(ok => {
        quitAsking = false;
        if (!ok) {
          keepRunning("terminal");
          return;
        }
        quitConfirmed = true;
        app.quit();
      }, () => { quitAsking = false; });
      return;
    }
    if (quitState === "running" && asks.agents && !agentsConfirmed && settings.askBeforeQuit !== false) {
      if (quitAsking) return;
      quitAsking = true;
      askAgents().then(ok => {
        quitAsking = false;
        if (!ok) {
          keepRunning("agents");
          return;
        }
        agentsConfirmed = true;
        app.quit();
      }, () => {
        quitAsking = false;
        agentsConfirmed = true;
        app.quit();
      });
      return;
    }
    if (quitState === "quitting") return;
    quitState = "quitting";
    quitSequence().then(result => {
      if (result.kept) {
        keepRunning("unsaved");
        return;
      }
      quitState = "done";
      if (boardWindow) boardWindow.allowClose = true;
      finishQuit();
    }, () => {
      quitState = "done";
      if (boardWindow) boardWindow.allowClose = true;
      finishQuit();
    });
  });

  async function quitSequence() {
    log({ kind: "quit", stage: "unload" });
    if (clock) clock.cancel();
    // the page first. its question holds the main process while it is up, so the
    // timer can fire late and win a race it would have lost: the answer is read from
    // the question itself, never from which side won
    const asked = leave ? leave.count : 0;
    if (boardWindow && boardWindow.alive())
      await Promise.race([win()!.webContents.loadURL("about:blank").catch(() => {}), delay(UNLOAD_WAIT_MS)]);
    if (leave && leave.count > asked && leave.last!.answer === "stay") return { kept: true };
    const deadline = Date.now() + APP_QUIT_WAIT_MS;
    // noted as soon as known: the log is written by the guard, which is quitting too
    if (setup) setup.endAll(deadline).catch(() => {});
    if (settingsSignIn) settingsSignIn.endAll(deadline).catch(() => {});
    const shellsEnded = (terminal ? terminal.endAll(deadline) : Promise.resolve(null)).then(shells => {
      if (shells && shells.ended) log({ kind: "quit", stage: "shells", ended: shells.ended, left: shells.left });
      return shells;
    });
    const replacing = keepsBoard(quitStart);
    if (replacing) {
      const hidden = !(boardWindow && boardWindow.alive() && win()!.isVisible());
      try {
        fs.writeFileSync(path.join(app.getPath("userData"), "replaced.json"), JSON.stringify({ t: Date.now(), hidden }) + "\n");
      } catch (e) { /* the new copy then shows its window as any launch does */ }
      log({ kind: "quit", stage: "detach", hidden });
    }
    const left = Math.max(0, deadline - Date.now());
    // the agents are the operator's: the guard stops it with the board at Quit, and a detach for a new copy or
    // an update leaves it, and them, running
    const waiting = guard && guard.alive() ? (replacing ? guard.detach(left) : guard.quit(left)) : Promise.resolve<GuardQuit>({ none: true });
    if (boardWindow) boardWindow.saveNow();
    if (terminal) terminal.save();
    session.defaultSession.flushStorageData();
    // the window's pass is a cookie, which flushStorageData does not write
    const cookiesFlushed = Promise.race([session.defaultSession.cookies.flushStore().catch(() => {}), delay(left)]);
    const [ended] = await Promise.all([waiting, shellsEnded, cookiesFlushed]);
    if (hooks) hooks.note({ quit: ended.bye ? "bye" : ended.exited ? "guard-exit" : ended.timedOut ? "timed-out" : "none" });
    return { kept: false };
  }

  // whatever ended the app, its update stops asking the board, its shells are told to
  // hang up and its menu bar item goes
  app.on("will-quit", () => {
    if (appUpdate) appUpdate.stop();
    if (speechLine) speechLine.stop();
    if (terminal) terminal.endAllNow();
    if (setup) setup.endAllNow();
    if (settingsSignIn) settingsSignIn.endAllNow();
    if (tray) tray.destroy();
  });

  // the speech to text keys are kept in the app and in no file of the board's: the store is opened once, now (the
  // Mac may ask the person's password for it on a build signed afresh each time, as Facilitator Uno is), and the
  // line to the board is opened whenever the guard has shown the board to be this folder's own and answers each
  // dictation's request for a token (speech-keys.js, speech-line.js, pure/speech-mint.js)
  function startSpeechKeys() {
    const { SpeechKeys }: import("./speech-keys").Api = require("./speech-keys");
    const { SpeechLine }: import("./speech-line").Api = require("./speech-line");
    const { hostsFor }: import("./pure/speech-mint").Api = require("./pure/speech-mint");
    const { cookieName }: import("./window-pass").Api = require("./window-pass");
    speechKeys = new SpeechKeys({ file: path.join(app.getPath("userData"), "speech-keys.json"), crypto: require("electron").safeStorage, log });
    speechLine = new SpeechLine({
      origin: boardOrigin,
      proves: boardOrigin => provenBoard.proves(boardOrigin),
      cookie: async at => {
        const held = windowPass ? await windowPass.held(at) : null;
        return held ? cookieName(at) + "=" + held : "";
      },
      keys: speechKeys,
      hosts: hostsFor(process.env, testRun),
      log,
    });
    speechKeys.unlock().then(() => speechLine!.start(), () => {});
  }

  // a signal is someone's own word to end the app, so neither the terminal nor the
  // page asks, as a Mac app sent one does not; the quit sequence is the same.
  // installed once the app is ready, after electron's own handlers, which it then
  // stands in for
  function takeSignals() {
    for (const signal of ["SIGTERM", "SIGINT"]) {
      process.on(signal, () => {
        log({ kind: "quit", stage: "signal", signal });
        quitStart = "signal";
        app.quit();
      });
    }
  }

  // the test channel's pictures: a page's own capture, tried again a few times when
  // a covered window's page has no frame to give for a moment
  async function captureOf(wc: Electron.WebContents, tries: { attempts: number }) {
    for (;;) {
      tries.attempts += 1;
      try {
        return await wc.capturePage();
      } catch (error) {
        if (tries.attempts >= 4 || !/surface|viz/i.test(String(error && error.message))) throw error;
        wc.invalidate();
        await delay(250);
      }
    }
  }

  // pictures of views laid over a picture of the board's page, at their bounds, each
  // over what lies under it by its own alpha, as the window shows a clear view such as
  // the terminal's. a capture's pixels are taken as premultiplied by their alpha, as
  // chromium gives them, unless many are brighter than their alpha: a few are, by a
  // step of rounding, in a premultiplied one
  function layOver(base: Electron.NativeImage, over: { image: Electron.NativeImage; bounds: Rect }[], contentWidth: number) {
    const { nativeImage }: typeof import("electron") = require("electron");
    const size = base.getSize();
    const scale = size.width / contentWidth;
    const pixels = Buffer.from(base.toBitmap());
    for (const { image, bounds } of over) {
      const part = image.toBitmap();
      const at = image.getSize();
      const x0 = Math.round(bounds.x * scale);
      const y0 = Math.round(bounds.y * scale);
      const width = Math.min(at.width, size.width - x0);
      let clear = 0, brighter = 0;
      for (let i = 0; i < part.length; i += 4) {
        if (part[i + 3] === 255) continue;
        clear += 1;
        if (Math.max(part[i], part[i + 1], part[i + 2]) > part[i + 3] + 2) brighter += 1;
      }
      const straight = brighter > clear / 100;
      for (let row = 0; row < at.height && y0 + row < size.height; row++) {
        for (let col = 0; col < width; col++) {
          const from = (row * at.width + col) * 4;
          const to = ((y0 + row) * size.width + x0 + col) * 4;
          const alpha = part[from + 3] / 255;
          for (let c = 0; c < 3; c++)
            pixels[to + c] = Math.min(255, Math.round((straight ? part[from + c] * alpha : part[from + c]) +
                                                      pixels[to + c] * (1 - alpha)));
        }
      }
    }
    return nativeImage.createFromBitmap(pixels, { width: size.width, height: size.height, scaleFactor: scale });
  }

  // the one place a release build that is not in an Applications folder moves itself into
  // one, before anything shows or registers: the move quits it and opens the copy there
  // (true: this copy is about to quit). a refusal (Cancel at the administrator's prompt,
  // which Electron may throw for) leaves it where it is. a test run never calls it. a check
  // that must come before the move goes here, first
  function moveIntoApplications(): boolean {
    if (!steps.selfMove || !movesToApplications({ layout, testRun, inApplications: app.isInApplicationsFolder() })) return false;
    try {
      const moved = app.moveToApplicationsFolder();
      log({ kind: "launch", event: "move-to-applications", moved });
      return moved;
    } catch (error) {
      log({ kind: "launch", event: "move-to-applications", moved: false, detail: error instanceof Error ? error.message : String(error), level: "error" });
      return false;
    }
  }

  app.whenReady().then(() => {
    takeSignals();
    // the Mac logging out, restarting or shutting down: its quit comes next, and asks
    // no agents question, so it never holds that up
    require("electron").powerMonitor.on("shutdown", () => {
      log({ kind: "quit", stage: "shutdown" });
      if (quitState === "running") quitStart = "shutdown";
    });
    readyAt = Date.now();
    if (moveIntoApplications()) return;
    // Open at Login (C1): the person's own copy turns it on once, at its first launch;
    // nothing else registers. a launch macOS made at login starts with no window
    if (turnOnAtFirstLaunch(profile.kind, settings)) {
      app.setLoginItemSettings({ openAtLogin: true });
      settings.loginTurnedOn = true;
      writeSettings(settingsFile, settings);
      log({ kind: "login-item", event: "on", why: "first-launch" });
    } else if (!mayRegister(profile.kind)) {
      log({ kind: "login-item", event: "skipped" });
    }
    // a copy facilitator restart opened in place of one that closed for it starts as
    // the old window was, shown or closed, without making itself the active app
    const replacedFile = path.join(app.getPath("userData"), "replaced.json");
    const replaced = replacedLaunch(readOr(replacedFile), Date.now());
    fs.rmSync(replacedFile, { force: true });
    if (replaced) log({ kind: "window", event: "replaced", hidden: replaced.hidden });
    quietStart = !!replaced;
    startedHidden = openedAtLogin(loginSettingsNow(), process.env, testRun);
    if (startedHidden) log({ kind: "window", event: "opened-at-login" });
    startedHidden = startedHidden || !!(replaced && replaced.hidden);
    if (origin) installPermissions(session.defaultSession, boardOrigin);
    windowPass = new WindowPass({ cookies: session.defaultSession.cookies, ask: line => !!guard && guard.say(line), log });
    startSpeechKeys();
    if (origin) {
      // nothing of the window goes to the board's address while the gate is shut (pure/board-gate.js)
      session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
        callback(gate.allows(details.url, origin) ? {} : { cancel: true });
      });
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        const refusal = lockRefusal(details, origin);
        if (refusal === "main") {
          callback({ cancel: true });
          onLockRefused(true);
        } else {
          callback({});
          if (refusal) onLockRefused(false);
        }
      });
    }
    setMenu(false);
    boardWindow = new BoardWindow({
      stateFile: path.join(app.getPath("userData"), "window-state.json"),
      title: app.name,
      origin: boardOrigin,
      log,
      onFullScreenChange: fullScreen => setMenu(fullScreen),
      onReopen: () => clock!.start("reopen"),
      firstFullScreen: firstFullScreen(runConfig),
      background,
      startHidden: startedHidden,
      quietFirst: quietStart,
    });
    const w = boardWindow.create();
    if (testRun) w.on("focus", () => { focusSeen.windowFocus += 1; });
    leave = new LeaveQuestion(w, {
      log,
      // a test run is answered through its test channel, never by a sheet
      answers: testRun ? [] : null,
      present: () => boardWindow!.reopen("leave"),
      why: leaveWhy,
      ask: () => quitQuestions(quitStart).leave,
    });
    // an error the status view shows is seen at once: the first-open setup screen, which stays below it while the board starts, goes
    status = new StatusView(w, reports, () => { if (setup) setup.release("error"); });
    // the page's Share (the token chart's pop-up) opens the Mac's share menu; a test
    // run never pops it up
    share = new Share(w, { folder: path.join(app.getPath("userData"), "shared"), origin: boardOrigin, log,
                           show: !testRun });
    // the downloaded update's "Update ready" pop-up asks the app to restart (board/board-preload.js): the
    // quit it starts is of its own kind (update-restart.js, pure/quit-order.js), which asks no agents question
    // and leaves the board, the operator and the agents running, and the updater restarts the app onto the new
    // version once the quit is done (finishQuit)
    updateRestart = new UpdateRestart({
      update: () => appUpdate,
      running: () => quitState === "running" && !quitAsking,
      startQuit: () => { quitStart = "update"; app.quit(); },
      log,
    });
    const { ipcMain }: typeof import("electron") = require("electron");
    ipcMain.handle("facilitator-update-restart", event =>
      (share!.fromBoard(event) && updateRestart ? updateRestart.request() : "none"));
    // Settings' Check for Updates: the same check as the app menu's, answered with its line, for the board's own page alone
    ipcMain.handle("facilitator-update-check", event => (share!.fromBoard(event) ? checkForUpdates() : null));
    // Set up your phone, from the bar's phone button and Settings' Phone app row: the setup screen with the phone's
    // steps in it, or "ask" for a phone not set up yet (the page asks, and calls again with true), for the board's own page alone
    ipcMain.handle("facilitator-phone-setup", (event, confirmed) => (share!.fromBoard(event) ? openPhoneSetup(confirmed === true) : "refused"));
    // Settings' Open at Login: the item the menus show, read and set for the board's own page alone
    ipcMain.handle("facilitator-login-get", event => (share!.fromBoard(event) ? loginForBoard(null) : null));
    ipcMain.handle("facilitator-login-set", (event, want) => (share!.fromBoard(event) ? loginForBoard(want) : null));
    // signing in again from Settings, in the agent's row (board/board-preload.js, settings-sign-in.js): the
    // program runs here, in shells of its own, and only the board's own page is answered. it ends when the
    // page leaves (a load of another address or a reload, the page's process ending) and when the app quits
    let signInPty: typeof import("node-pty") | null = null;
    const signInPtyPath = app.isPackaged ? path.join(process.resourcesPath, "node-pty") : "node-pty";
    settingsSignIn = new SettingsSignIn({
      folder: config.folder || "",
      env: agentEnv,
      makeShells: hooks => new Shells({
        pty: { spawn: (...args) => (signInPty || (signInPty = require(signInPtyPath))).spawn(...args) },
        env: process.env, locale: app.getSystemLocale(), version: app.getVersion(), log, ...hooks,
      }),
      send: message => { if (!w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send("facilitator-settings-signin", message); },
      log,
      openOutside: createOpenOutside({ openLog: process.env.FACILITATOR_APP_OPEN_LOG || "", log }),
      fromBoard: event => share!.fromBoard(event),
      files: { box: app.isPackaged ? path.join(process.resourcesPath, "setup") : path.join(__dirname, "setup"),
               vendor: path.join(shared, "terminal", "vendor") },
    });
    w.webContents.on("did-start-navigation", (event, url, inPlace, isMainFrame) => {
      if (isMainFrame && !inPlace && settingsSignIn) settingsSignIn.end();
    });
    w.webContents.on("render-process-gone", () => { if (settingsSignIn) settingsSignIn.end(); });
    terminal = new TerminalPanel(w, {
      origin: () => origin || "http://127.0.0.1:0",
      keyHeaders: keyFor,
      log,
      stateFile: path.join(app.getPath("userData"), "terminal-state.json"),
      version: app.getVersion(),
      focus: !background,
      // a test run is answered through its test channel, never by a sheet
      answers: testRun ? [] : null,
      present: () => boardWindow!.reopen("terminal"),
      contextMenu: wc => attachContextMenu(w, wc),
      onChange: shown => {
        terminalShown = shown;
        setMenu(lastFullScreen);
      },
      // the board's page sees only the keys pressed in itself, and the "Update ready" pop-up comes up
      // only when the person has pressed none for a few seconds, so a key pressed in the terminal is told to it
      onKey: () => {
        const now = Date.now();
        if (now - keyToldAt < KEY_TOLD_MS || !boardWindow || !boardWindow.alive() || w.webContents.isDestroyed()) return;
        keyToldAt = now;
        w.webContents.send("facilitator-terminal-key");
      },
      // a test run may stand in for the Mac's Reduce motion, which it cannot set
      still: testRun && process.env.FACILITATOR_APP_REDUCE_MOTION === "1",
    });
    clock = createClock({
      frame: () => (boardWindow!.alive() && !w.webContents.isDestroyed() ? w.webContents.mainFrame : null),
      probe: () => usableText,
      log,
      onUsable: () => {
        // the first-open setup screen stays below the status view's globe until the board's page has drawn, which is now:
        // it goes first, and the globe next, which leaves the window the board's page and its own curtain's fade
        if (setup) setup.release("drawn");
        if (status!.state === "starting") status!.hide();
        // focusing the page focuses its window, which can make the app the active one
        if (w.isVisible() && !background && !quietStart) w.webContents.focus();
        quietStart = false;
      },
      onGiveUp: () => {
        if (setup) setup.release("not-usable");
        if (status!.state === "starting") status!.hide();
      },
    });
    if (origin) {
      const openOutside = createOpenOutside({ openLog: process.env.FACILITATOR_APP_OPEN_LOG || "", log });
      wireBoard(w, { origin: boardOrigin, openOutside, log, background });
      wireDownloads(session.defaultSession, { origin: boardOrigin, openOutside, log,
                                              folder: process.env.FACILITATOR_APP_DOWNLOAD_DIR || "",
                                              isBoard: wc => !!wc && wc === w.webContents });
      wireBoardPage(w);
    }
    status.show("starting", "Starting the board").then(() => boardWindow!.showFirst());
    setTimeout(() => boardWindow!.showFirst(), SHOW_AFTER_MS);
    // the menu bar item (C2): the board's mark beside the archive, or the shared build
    // folder's in a development launch. a test run makes one only when asked, so
    // agent runs never leave an icon on the menu bar; asked for its menu alone, it
    // gets that menu with no item, which the test channel reads and clicks
    if (testRun && process.env.FACILITATOR_APP_TRAY === "menu") {
      const { BoardTray }: import("./tray").Api = require("./tray");
      tray = new BoardTray(null);
      updateTray();
      log({ kind: "tray", event: "menu-only" });
    } else if (!testRun || process.env.FACILITATOR_APP_TRAY === "1") {
      const image = app.isPackaged ? path.join(process.resourcesPath, "trayTemplate.png")
                                   : path.join(shared, "build", "trayTemplate.png");
      if (fs.existsSync(image)) {
        const { BoardTray }: import("./tray").Api = require("./tray");
        tray = new BoardTray(image);
        updateTray();
        log({ kind: "tray", event: "shown" });
      } else {
        log({ kind: "tray", event: "no-image", level: "error" });
      }
    }

    if (testRun) {
      const { installTestHooks }: import("./test-hooks").Api = require("./test-hooks");
      hooks = installTestHooks({
        profile: profile.dir!,
        log,
        test: {
          boardWindow: () => w,
          statusState: () => status!.state,
          guardPid: () => (guard && guard.alive() ? guard.pid : null),
          origin: () => origin,
          background: () => background,
          focusSeen: () => ({ ...focusSeen }),
          terminal: () => terminal,
          setup: () => setup,
          // the share the page asked for last, which a test run notes instead of
          // popping the menu up
          share: () => (share ? share.last : null),
          // a test build's own start of the quit Restart now starts (startQuit above), with no
          // downloaded update to restart onto, so what that quit leaves running can be checked. a
          // release or Uno build has no such entry, even in a test run
          ...(layout === null ? { updateQuit: () => { updateRestart!.startQuit(); return { t: Date.now() }; } } : {}),
        },
        actions: {
          probe: ({ file }) => w.webContents.mainFrame.executeJavaScript(fs.readFileSync(file!, "utf8")),
          "close-window": () => { const t = Date.now(); w.close(); return { ok: true, t }; },
          reopen: () => { const t = Date.now(); boardWindow!.reopen("test"); return { ok: true, t }; },
          reload: () => { const t = Date.now(); w.webContents.reload(); return { ok: true, t }; },
          "full-screen": ({ on }) => {
            const t = Date.now();
            if (!boardWindow!.fullScreen(on!, "test")) throw new Error("full screen is not entered in a background run");
            return { ok: true, t, on };
          },
          // the terminal panel as a person drives it: shown or hidden, a key's or a Shell
          // item's command, words typed into the shown tab, its screen read back, the
          // panel's height, its green button expanding it or putting it back, a frame of
          // its opening slide held for a picture, the jobs under the shells, and an
          // answer for the next question before a job is ended
          terminal: async ({ op, text, name, answer, height, id, count, on, ms }) => {
            const t = Date.now();
            if (op === "open") await terminal!.show();
            else if (op === "hide") terminal!.hide();
            else if (op === "expand") terminal!.expand(on!);
            else if (op === "hold") terminal!.hold(ms!);
            else if (op === "command") await terminal!.command(name!);
            else if (op === "type") return { t, typed: await terminal!.pageCall("type", text) };
            else if (op === "lines") return { t, lines: await terminal!.pageCall("lines", { id: id === undefined ? null : id,
                                                                                            count: count || 40 }) };
            else if (op === "answer") terminal!.answers!.push(answer!);
            else if (op === "height") terminal!.setHeight(height!);
            else if (op === "jobs") return { t, jobs: terminal!.shells.runningJobs() };
            return { t, ...(await terminal!.facts()) };
          },
          // the first-open box as a person drives it: its facts, keys typed into the installer, its
          // lines read back, and its button pressed; and the sign-in box beside it: its facts, keys
          // typed into the sign-in program, its lines read back, its button pressed, Yes or No
          // pressed for the question asked after a failure, and where both boxes stand (their
          // rectangles, the window's size and which layout it is in)
          setup: async ({ op, text }) => {
            const t = Date.now();
            if (!setup) throw new Error("this run has no setup box");
            const wc = setup.webContents();
            const page = (script: string) => {
              if (!wc) throw new Error("the setup box is not shown");
              return wc.executeJavaScript(script);
            };
            if (op === "type") {
              if (setup.running === null || !setup.shells.write(setup.running, text!)) throw new Error("the installer is not running");
            } else if (op === "lines") {
              return { t, lines: await page("window.setupLines ? window.setupLines() : []"), ...setup.facts() };
            } else if (op === "again") {
              await page('document.getElementById("again").click()');
            } else if (op === "signin-type") {
              if (!setup.signIn || !setup.signIn.write(text!)) throw new Error("no sign-in program is running");
            } else if (op === "signin-lines") {
              return { t, lines: await page("window.signInLines ? window.signInLines() : []"),
                       title: await page('window.signInTitle ? window.signInTitle() : ""'), ...setup.facts() };
            } else if (op === "signin-press") {
              await page('document.querySelector("#signhost .sib-btn").click()');
            } else if (op === "signin-yes") {
              await page('document.getElementById("signyes").click()');
            } else if (op === "signin-no") {
              await page('document.getElementById("signno").click()');
            } else if (op === "places") {
              return { t, places: await page("window.setupPlaces ? window.setupPlaces() : null"), ...setup.facts() };
            }
            return { t, ...setup.facts() };
          },
          // the sign-in in an agent's row in Settings as a person drives it: where it stands, keys typed
          // into the sign-in program, the box in the row read back, its button pressed, and the x
          "settings-signin": async ({ op, text }) => {
            const t = Date.now();
            if (!settingsSignIn) throw new Error("this run has no settings sign-in");
            const page = (script: string) => w.webContents.mainFrame.executeJavaScript(script);
            if (op === "type") {
              if (!settingsSignIn.write(text!)) throw new Error("no sign-in program is running");
            } else if (op === "lines") {
              return { t, lines: await page("window.settingsSignInLines ? window.settingsSignInLines() : []"), ...settingsSignIn.facts() };
            } else if (op === "begin") {
              // text is "claude" or "codex": the channel's parser checks it
              await page(`window.settingsSignInBegin ? window.settingsSignInBegin(${JSON.stringify(text)}) : null`);
            } else if (op === "press") {
              await page("window.settingsSignInPress ? window.settingsSignInPress() : null");
            } else if (op === "stop") {
              await page("window.settingsSignInStop ? window.settingsSignInStop() : null");
            }
            return { t, ...settingsSignIn.facts() };
          },
          // an answer for the page's next "Leave site?", which a test run never shows,
          // and the questions asked so far
          leave: ({ answer }) => {
            if (answer) leave!.answers!.push(answer);
            return { t: Date.now(), queued: leave!.answers!.length, count: leave!.count, last: leave!.last };
          },
          // the menu bar item's menu read back, and one of its items clicked through the
          // menu object; the menu is never popped up
          tray: ({ click }) => {
            if (!tray) throw new Error("this run has no menu bar item");
            if (click) tray.click(click);
            return { t: Date.now(), items: tray.items() };
          },
          // the Open at Login item as the app menu shows it, and what macOS says
          login: () => ({ t: Date.now(), item: loginItem(loginSettingsNow(), profile.kind), startedHidden,
                          settings: loginSettingsNow() }),
          // an answer for the next "Quit Facilitator?" asked while agents listen, and
          // the one asked last, with whether Don't ask again is kept
          "quit-question": ({ answer, dontAsk }) => {
            if (answer) quitAnswers!.push({ answer, dontAsk: !!dontAsk });
            return { t: Date.now(), queued: quitAnswers!.length, last: lastQuitQuestion,
                     askBeforeQuit: settings.askBeforeQuit !== false };
          },
          window: ({ op, width, height }) => {
            const t = Date.now();
            // show is showInactive: a test never makes the app the active one
            if (op) ({ minimize: () => w.minimize(), restore: () => w.restore(), hide: () => w.hide(),
                       show: () => w.showInactive(), size: () => w.setContentSize(width!, height!) } as Record<string, () => void>)[op]();
            return { t, op: op || null, id: Number((/^window:(\d+):/.exec(w.getMediaSourceId()) || [])[1]) || null,
                     bounds: w.getBounds(), content: w.getContentSize(), min: w.getMinimumSize(),
                     visible: w.isVisible(), minimized: w.isMinimized(), background, focusSeen: { ...focusSeen },
                     url: w.webContents.getURL(), status: { state: status!.state, text: status!.text },
                     frames: w.webContents.mainFrame.framesInSubtree.slice(1).map(f => f.url) };
          },
          quitMenu: () => Menu.sendActionToFirstResponder("terminate:"),
          // view: terminal or setup for that page alone; window for the board's page with
          // the terminal's shade and the terminal laid over it where they lie, as the
          // window shows them
          capture: async ({ path: png, view }) => {
            const tries = { attempts: 0 };
            if (view === "window") {
              const image = await captureOf(w.webContents, tries);
              const shown = terminal!.drawn ? terminal!.webContents() : null;
              const shade = terminal!.drawn && terminal!.shade ? terminal!.shade.webContents : null;
              const over = [];
              if (shade) over.push({ image: await captureOf(shade, tries), bounds: terminal!.shade!.getBounds() });
              if (shown) over.push({ image: await captureOf(shown, tries), bounds: terminal!.view!.getBounds() });
              fs.writeFileSync(png!, layOver(image, over, w.getContentSize()[0]).toPNG());
              return { ok: true, path: png, attempts: tries.attempts, terminal: !!shown, shade: !!shade };
            }
            const found = view === "terminal" ? terminal!.webContents()
                          : view === "setup" ? (setup ? setup.webContents() : null) : null;
            if (view && !found) throw new Error(`the ${view === "setup" ? "setup box" : "terminal"} is not open`);
            const image = await captureOf(found || (setup && setup.webContents()) || status!.webContents() || w.webContents, tries);
            fs.writeFileSync(png!, image.toPNG());
            return { ok: true, path: png, attempts: tries.attempts };
          },
        },
      });
    }
    begin();
  }).catch(error => {
    // a throw before begin() leaves no board to start: the updater still gets its chance, and the error goes on as it did
    try { startAppUpdate(true); } catch (e) { /* the error below is the one to see */ }
    throw error;
  });
}
