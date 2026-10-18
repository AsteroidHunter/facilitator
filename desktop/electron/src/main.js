// the main process of Facilitator Electron. first the browser profile, before
// anything reads a path (root S15, S16); then the one-instance lock, which follows
// that profile; then the menu, the board window, the board guard, the routing, the
// permissions, the usable clock and the quit sequence
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { app } = require("electron");
const { chooseProfile, bakedCheckoutOf } = require("./pure/profile");

function readOr(file) {
  try { return fs.readFileSync(file, "utf8"); } catch (e) { return null; }
}

const bakedText = app.isPackaged ? readOr(path.join(process.resourcesPath, "facilitator-app.json")) : null;
const profile = chooseProfile({ envProfile: process.env.FACILITATOR_APP_PROFILE || "", isPackaged: app.isPackaged,
                                bakedCheckout: bakedCheckoutOf(bakedText) });

if (profile.kind === "refuse") {
  process.stderr.write("development launches need FACILITATOR_APP_PROFILE\n");
  app.exit(2);
} else {
  if (profile.kind === "test" || profile.kind === "scratch") {
    const dir = profile.kind === "test"
      ? profile.dir
      : fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-electron-scratch-"));
    fs.mkdirSync(dir, { recursive: true });
    app.setPath("userData", dir);
    app.setPath("sessionData", dir);
    profile.dir = dir;
  }
  if (!app.requestSingleInstanceLock()) app.exit(0);
  else run();
}

function run() {
  const { Menu, session } = require("electron");
  const { resolveConfig, readRunConfig, firstFullScreen, checkFiles, originOf } = require("./pure/config");
  const { buildMenuTemplate } = require("./pure/menu-template");
  const { triggerFor } = require("./pure/clock");
  const { createLog } = require("./log");
  const { GuardClient } = require("./guard");
  const { BoardWindow } = require("./board-window");
  const { StatusView } = require("./status-view");
  const { FindBar } = require("./find-bar");
  const { createOpenOutside, wireBoard, wireDownloads } = require("./routing-wiring");
  const { installPermissions } = require("./permissions");
  const { createClock } = require("./usable");

  const APP_QUIT_WAIT_MS = 12000;   // root S3: APP_QUIT_WAIT
  const UNLOAD_WAIT_MS = 1500;      // root S3: UNLOAD_WAIT
  const SHOW_AFTER_MS = 1000;
  const testRun = !!process.env.FACILITATOR_APP_PROFILE;
  // a test run never makes the app the active one or takes the keyboard focus,
  // unless it asks to (FACILITATOR_APP_FOREGROUND=1): someone else is using the Mac
  const background = testRun && process.env.FACILITATOR_APP_FOREGROUND !== "1";
  const shared = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, "..", "..", "shared");
  const guardScript = path.join(shared, "board_guard.py");
  const usableFile = app.isPackaged ? path.join(process.resourcesPath, "usable.js")
                                    : path.join(shared, "probes", "usable.js");
  const usableText = readOr(usableFile) || "false";
  const delay = ms => new Promise(done => setTimeout(done, ms));

  const log = createLog();
  let baked = null;
  try { baked = bakedText ? JSON.parse(bakedText) : null; } catch (e) { baked = null; }
  const config = resolveConfig(process.env, baked);
  const origin = config.error ? null : originOf(config.port);
  const runConfig = config.error ? null : readRunConfig(config.folder);

  log({ kind: "launch", pid: process.pid, engine: "electron", version: app.getVersion(),
        electron: process.versions.electron, chrome: process.versions.chrome, packaged: app.isPackaged,
        background: background || undefined });

  let boardWindow = null;
  let status = null;
  let findBar = null;
  let guard = null;
  let clock = null;
  let hooks = null;                 // the test-only hooks, while FACILITATOR_APP_PROFILE is set
  let quitState = "running";        // running, quitting, done
  let boardRequested = false;       // the board has been asked for once
  let boardCommitted = false;       // the board's / has committed once
  let loadRetried = false;
  const focusSeen = { appActive: 0, windowFocus: 0 };   // what a test run reads back

  const win = () => boardWindow && boardWindow.win;

  function setMenu(fullScreen) {
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate({
      appName: app.name,
      fullScreen,
      on: {
        zoom: direction => boardWindow && boardWindow.zoom(direction),
        board: () => { if (origin && boardWindow.alive()) win().loadURL(origin + "/").catch(() => {}); },
        pageView: () => { if (origin && boardWindow.alive()) win().loadURL(origin + "/page").catch(() => {}); },
        find: () => { if (findBar && boardWindow.boardLoaded()) findBar.open().catch(() => {}); },
        devTools: () => { if (boardWindow.alive()) win().webContents.toggleDevTools(); },
      },
    })));
  }

  function loadBoard() {
    boardRequested = true;
    win().loadURL(origin + "/").catch(() => {});
  }

  // the guard's events (root S3 to S6); the page's own banner covers a lost board.
  // over a board that has loaded, a ready takes the status view away, whether it
  // shows a refusal or the "Starting the board" that Try again put up
  function onGuardEvent(event) {
    if (hooks) hooks.note({ event: event.event, mode: event.mode, reason: event.reason });
    if (event.event === "ready") {
      if (!boardRequested) {
        if (status.state === "error") status.show("starting", "Starting the board");
        loadBoard();
      } else if (!boardCommitted) {
        loadBoard();
      } else if (status.state !== "none") {
        status.hide();
      }
    } else if (event.event === "refused") {
      status.show("error", event.text || "The board could not start.", () => guard.retry());
    }
  }

  function startBoard() {
    if (config.error) {
      log({ kind: "config", source: config.source, port: null, env_names: [], missing: null });
      status.show("error", config.error, () => status.show("error", config.error, null));
      return;
    }
    const missing = checkFiles(config.folder);
    log({ kind: "config", source: config.source, port: config.port, env_names: Object.keys(config.env),
          missing: missing ? missing.missing : null });
    if (missing) {
      status.show("error", missing.text, startBoard);
      return;
    }
    if (guard && guard.alive()) return;
    guard = new GuardClient({
      argv: [path.join(config.folder, "data", ".venv", "bin", "python3"), guardScript,
             "--checkout", config.folder, "--port", String(config.port), "--engine", "electron"],
      cwd: config.folder,
      env: { ...process.env, ...config.env },
      log,
      onEvent: onGuardEvent,
      onFatal: text => status.show("error", text, () => guard.retry()),
    });
    guard.start();
  }

  function wireBoardPage(w) {
    const wc = w.webContents;
    wc.on("did-navigate", (event, url) => {
      const trigger = triggerFor({ type: "commit", url }, { boardCommitted }, origin);
      if (trigger) {
        boardCommitted = true;
        loadRetried = false;
        clock.start(trigger);
      }
    });
    wc.on("did-fail-load", (event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === -3 || !origin || !String(url).startsWith(origin + "/")) return;
      log({ kind: "window", event: "load-failed", code, level: "error" });
      if (!loadRetried) {
        loadRetried = true;
        setTimeout(() => { if (boardWindow.alive()) w.loadURL(origin + "/").catch(() => {}); }, 1000);
      } else {
        status.show("error", "The board page did not load.", () => {
          loadRetried = false;
          w.loadURL(origin + "/").catch(() => {});
        });
      }
    });
    wc.on("render-process-gone", (event, details) => {
      if (quitState !== "running") return;
      log({ kind: "window", event: "page-gone", reason: details && details.reason, level: "error" });
      status.show("error", "The board page stopped.", () => wc.reload());
    });
  }

  app.on("window-all-closed", () => { /* closing hides; the app stays until quit */ });

  app.on("activate", () => {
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

  // quit (root S12): a blank page for at most UNLOAD_WAIT, then quit to the guard,
  // then its bye, all within APP_QUIT_WAIT; nothing else waits. the blank page is
  // also what lets the board's own pagehide flush its layout settings first
  app.on("before-quit", event => {
    if (quitState === "done") return;
    if (!guard || !guard.alive()) {
      quitState = "done";
      if (boardWindow) {
        boardWindow.allowClose = true;
        boardWindow.saveNow();
      }
      return;
    }
    event.preventDefault();
    if (quitState === "quitting") return;
    quitState = "quitting";
    quitSequence().finally(() => {
      quitState = "done";
      if (boardWindow) boardWindow.allowClose = true;
      app.quit();
    });
  });

  async function quitSequence() {
    const deadline = Date.now() + APP_QUIT_WAIT_MS;
    log({ kind: "quit", stage: "unload" });
    if (clock) clock.cancel();
    if (findBar) findBar.close();
    if (boardWindow && boardWindow.alive())
      await Promise.race([win().webContents.loadURL("about:blank").catch(() => {}), delay(UNLOAD_WAIT_MS)]);
    const waiting = guard.quit(Math.max(0, deadline - Date.now()));
    if (boardWindow) boardWindow.saveNow();
    session.defaultSession.flushStorageData();
    const ended = await waiting;
    if (hooks) hooks.note({ quit: ended.bye ? "bye" : ended.exited ? "guard-exit" : ended.timedOut ? "timed-out" : "none" });
  }

  app.whenReady().then(() => {
    if (origin) installPermissions(session.defaultSession, origin);
    setMenu(false);
    boardWindow = new BoardWindow({
      stateFile: path.join(app.getPath("userData"), "window-state.json"),
      title: app.name,
      origin: origin || "http://127.0.0.1:0",
      log,
      onFullScreenChange: fullScreen => setMenu(fullScreen),
      onReopen: () => clock.start("reopen"),
      firstFullScreen: firstFullScreen(runConfig),
      background,
    });
    const w = boardWindow.create();
    if (testRun) w.on("focus", () => { focusSeen.windowFocus += 1; });
    status = new StatusView(w);
    findBar = new FindBar(w, { log, focus: !background });
    clock = createClock({
      frame: () => (boardWindow.alive() && !w.webContents.isDestroyed() ? w.webContents.mainFrame : null),
      probe: () => usableText,
      log,
      onUsable: () => {
        if (status.state === "starting") status.hide();
        // focusing the page focuses its window, which can make the app the active one
        if (w.isVisible() && !background) w.webContents.focus();
      },
      onGiveUp: () => { if (status.state === "starting") status.hide(); },
    });
    if (origin) {
      const openOutside = createOpenOutside({ openLog: process.env.FACILITATOR_APP_OPEN_LOG || "", log });
      wireBoard(w, { origin, openOutside, log, background });
      wireDownloads(session.defaultSession, { origin, openOutside, log,
                                              folder: process.env.FACILITATOR_APP_DOWNLOAD_DIR || "",
                                              isBoard: wc => !!wc && wc === w.webContents });
      wireBoardPage(w);
    }
    status.show("starting", "Starting the board").then(() => boardWindow.showFirst());
    setTimeout(() => boardWindow.showFirst(), SHOW_AFTER_MS);

    if (testRun) {
      const { installTestHooks } = require("./test-hooks");
      hooks = installTestHooks({
        profile: profile.dir,
        log,
        test: {
          boardWindow: () => w,
          statusState: () => status.state,
          guardPid: () => (guard && guard.alive() ? guard.pid : null),
          origin: () => origin,
          background: () => background,
          focusSeen: () => ({ ...focusSeen }),
          findBar: () => findBar,
        },
        actions: {
          probe: ({ file }) => w.webContents.mainFrame.executeJavaScript(fs.readFileSync(file, "utf8")),
          "close-window": () => { const t = Date.now(); w.close(); return { ok: true, t }; },
          reopen: () => { const t = Date.now(); boardWindow.reopen("test"); return { ok: true, t }; },
          reload: () => { const t = Date.now(); w.webContents.reload(); return { ok: true, t }; },
          "full-screen": ({ on }) => {
            const t = Date.now();
            if (!boardWindow.fullScreen(on, "test")) throw new Error("full screen is not entered in a background run");
            return { ok: true, t, on };
          },
          find: ({ text }) => findBar.measure(text),
          window: ({ op }) => {
            const t = Date.now();
            // show is showInactive: a test never makes the app the active one
            if (op) ({ minimize: () => w.minimize(), restore: () => w.restore(), hide: () => w.hide(),
                       show: () => w.showInactive() })[op]();
            return { t, op: op || null, id: Number((/^window:(\d+):/.exec(w.getMediaSourceId()) || [])[1]) || null,
                     bounds: w.getBounds(), content: w.getContentSize(), min: w.getMinimumSize(),
                     visible: w.isVisible(), minimized: w.isMinimized(), background, focusSeen: { ...focusSeen },
                     url: w.webContents.getURL(),
                     frames: w.webContents.mainFrame.framesInSubtree.slice(1).map(f => f.url) };
          },
          quitMenu: () => Menu.sendActionToFirstResponder("terminate:"),
          capture: async ({ path: png, view }) => {
            const found = view === "find" ? findBar.webContents() : null;
            if (view === "find" && !found) throw new Error("the find field is not open");
            const wc = found || status.webContents() || w.webContents;
            const image = await wc.capturePage();
            fs.writeFileSync(png, image.toPNG());
            return { ok: true, path: png };
          },
        },
      });
    }
    startBoard();
  });
}
