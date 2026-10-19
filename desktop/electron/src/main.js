// the main process of Facilitator Electron. first the browser profile, before
// anything reads a path (root S15, S16); then the one-instance lock, which follows
// that profile; then the menu, the board window, the terminal panel, the board
// guard, the routing, the permissions, the usable clock and the quit sequence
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
  const { TerminalPanel } = require("./terminal-panel");
  const { createOpenOutside, wireBoard, wireDownloads, attachContextMenu } = require("./routing-wiring");
  const { installPermissions } = require("./permissions");
  const { createClock } = require("./usable");
  const { LeaveQuestion } = require("./leave-question");
  const { quitQuestions } = require("./pure/quit-order");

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
  let terminal = null;
  let terminalShown = false;
  let lastFullScreen = false;
  let quitConfirmed = false;        // the terminal's question before quit was answered Terminate
  let quitAsking = false;
  let quitStart = "menu";           // how the quit started: menu (any of the app's own) or signal
  let leave = null;                 // the page's "Leave site?" (leave-question.js)
  let leaving = false;              // the app's own load of another address, for the question's why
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
    lastFullScreen = fullScreen;
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate({
      appName: app.name,
      fullScreen,
      terminalShown,
      on: {
        terminal: name => { if (terminal) terminal.command(name); },
        zoom: direction => boardWindow && boardWindow.zoom(direction),
        board: () => { if (origin && boardWindow.alive()) load(origin + "/"); },
        pageView: () => { if (origin && boardWindow.alive()) load(origin + "/page"); },
        find: () => { if (findBar && boardWindow.boardLoaded()) findBar.open().catch(() => {}); },
        devTools: () => { if (boardWindow.alive()) win().webContents.toggleDevTools(); },
      },
    })));
  }

  // the app's own load of an address, which the page's question names as navigate
  function load(url) {
    leaving = true;
    win().loadURL(url).catch(() => {});
  }

  function loadBoard() {
    boardRequested = true;
    load(origin + "/");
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
    leave.wire(wc);
    wc.on("did-navigate", (event, url) => {
      leaving = false;
      const trigger = triggerFor({ type: "commit", url }, { boardCommitted }, origin);
      if (trigger) {
        boardCommitted = true;
        loadRetried = false;
        clock.start(trigger);
      }
    });
    wc.on("did-fail-load", (event, code, description, url, isMainFrame) => {
      if (isMainFrame) leaving = false;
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

  // a quit someone took back: nothing was ended, and the next quit asks again
  function keepRunning(why) {
    quitState = "running";
    quitConfirmed = false;
    quitStart = "menu";
    log({ kind: "quit", stage: "kept", why });
  }

  // quit (root S12, src/pure/quit-order.js): while a terminal shell has a job running
  // the app asks first, as Terminal.app does; then a blank page for at most
  // UNLOAD_WAIT, which is where the page's own "Leave site?" is asked; then, with the
  // page gone, the shells are ended and the guard told to quit, and its bye awaited,
  // all within APP_QUIT_WAIT; nothing else waits. the blank page is also what lets the
  // board's own pagehide flush its layout settings first. any Cancel keeps the app,
  // its shells, the guard and the board as they were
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
    if (quitState === "quitting") return;
    quitState = "quitting";
    quitSequence().then(result => {
      if (result.kept) {
        keepRunning("unsaved");
        return;
      }
      quitState = "done";
      if (boardWindow) boardWindow.allowClose = true;
      app.quit();
    }, () => {
      quitState = "done";
      if (boardWindow) boardWindow.allowClose = true;
      app.quit();
    });
  });

  async function quitSequence() {
    log({ kind: "quit", stage: "unload" });
    if (clock) clock.cancel();
    if (findBar) findBar.close();
    // the page first. its question holds the main process while it is up, so the
    // timer can fire late and win a race it would have lost: the answer is read from
    // the question itself, never from which side won
    const asked = leave ? leave.count : 0;
    if (boardWindow && boardWindow.alive())
      await Promise.race([win().webContents.loadURL("about:blank").catch(() => {}), delay(UNLOAD_WAIT_MS)]);
    if (leave && leave.count > asked && leave.last.answer === "stay") return { kept: true };
    const deadline = Date.now() + APP_QUIT_WAIT_MS;
    // noted as soon as known: the log is written by the guard, which is quitting too
    const shellsEnded = (terminal ? terminal.endAll(deadline) : Promise.resolve(null)).then(shells => {
      if (shells && shells.ended) log({ kind: "quit", stage: "shells", ended: shells.ended, left: shells.left });
      return shells;
    });
    const waiting = guard && guard.alive() ? guard.quit(Math.max(0, deadline - Date.now())) : Promise.resolve({ none: true });
    if (boardWindow) boardWindow.saveNow();
    if (terminal) terminal.save();
    session.defaultSession.flushStorageData();
    const [ended] = await Promise.all([waiting, shellsEnded]);
    if (hooks) hooks.note({ quit: ended.bye ? "bye" : ended.exited ? "guard-exit" : ended.timedOut ? "timed-out" : "none" });
    return { kept: false };
  }

  // whatever ended the app, its shells are told to hang up
  app.on("will-quit", () => { if (terminal) terminal.endAllNow(); });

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
  async function captureOf(wc, tries) {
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

  // pictures of views laid over a picture of the board's page, at their bounds
  function layOver(base, over, contentWidth) {
    const { nativeImage } = require("electron");
    const size = base.getSize();
    const scale = size.width / contentWidth;
    const pixels = Buffer.from(base.toBitmap());
    for (const { image, bounds } of over) {
      const part = image.toBitmap();
      const at = image.getSize();
      const x0 = Math.round(bounds.x * scale);
      const y0 = Math.round(bounds.y * scale);
      const width = Math.min(at.width, size.width - x0);
      for (let row = 0; row < at.height && y0 + row < size.height; row++)
        part.copy(pixels, ((y0 + row) * size.width + x0) * 4, row * at.width * 4, (row * at.width + width) * 4);
    }
    return nativeImage.createFromBitmap(pixels, { width: size.width, height: size.height, scaleFactor: scale });
  }

  app.whenReady().then(() => {
    takeSignals();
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
    leave = new LeaveQuestion(w, {
      log,
      // a test run is answered through its test channel, never by a sheet
      answers: testRun ? [] : null,
      present: () => boardWindow.reopen("leave"),
      why: leaveWhy,
      ask: () => quitQuestions(quitStart).leave,
    });
    status = new StatusView(w);
    findBar = new FindBar(w, { log, focus: !background });
    terminal = new TerminalPanel(w, {
      origin: origin || "http://127.0.0.1:0",
      log,
      stateFile: path.join(app.getPath("userData"), "terminal-state.json"),
      version: app.getVersion(),
      focus: !background,
      // a test run is answered through its test channel, never by a sheet
      answers: testRun ? [] : null,
      present: () => boardWindow.reopen("terminal"),
      contextMenu: wc => attachContextMenu(w, wc),
      onChange: shown => {
        terminalShown = shown;
        setMenu(lastFullScreen);
      },
    });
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
          terminal: () => terminal,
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
          // the terminal panel as a person drives it: shown or hidden, a key's or a Shell
          // item's command, words typed into the shown tab, its screen read back, the
          // panel's height, the jobs under the shells, and an answer for the next
          // question before a job is ended
          terminal: async ({ op, text, name, answer, height, id, count }) => {
            const t = Date.now();
            if (op === "open") await terminal.show();
            else if (op === "hide") terminal.hide();
            else if (op === "command") await terminal.command(name);
            else if (op === "type") return { t, typed: await terminal.pageCall("type", text) };
            else if (op === "lines") return { t, lines: await terminal.pageCall("lines", { id: id === undefined ? null : id,
                                                                                            count: count || 40 }) };
            else if (op === "answer") terminal.answers.push(answer);
            else if (op === "height") terminal.setHeight(height);
            else if (op === "jobs") return { t, jobs: terminal.shells.runningJobs() };
            return { t, ...(await terminal.facts()) };
          },
          // an answer for the page's next "Leave site?", which a test run never shows,
          // and the questions asked so far
          leave: ({ answer }) => {
            if (answer) leave.answers.push(answer);
            return { t: Date.now(), queued: leave.answers.length, count: leave.count, last: leave.last };
          },
          window: ({ op, width, height }) => {
            const t = Date.now();
            // show is showInactive: a test never makes the app the active one
            if (op) ({ minimize: () => w.minimize(), restore: () => w.restore(), hide: () => w.hide(),
                       show: () => w.showInactive(), size: () => w.setContentSize(width, height) })[op]();
            return { t, op: op || null, id: Number((/^window:(\d+):/.exec(w.getMediaSourceId()) || [])[1]) || null,
                     bounds: w.getBounds(), content: w.getContentSize(), min: w.getMinimumSize(),
                     visible: w.isVisible(), minimized: w.isMinimized(), background, focusSeen: { ...focusSeen },
                     url: w.webContents.getURL(),
                     frames: w.webContents.mainFrame.framesInSubtree.slice(1).map(f => f.url) };
          },
          quitMenu: () => Menu.sendActionToFirstResponder("terminate:"),
          // view: find or terminal for that page alone; window for the board's page with
          // the terminal laid over it where it lies, as the window shows them
          capture: async ({ path: png, view }) => {
            const tries = { attempts: 0 };
            if (view === "window") {
              const image = await captureOf(w.webContents, tries);
              const shown = terminal.visible ? terminal.webContents() : null;
              const over = shown ? [{ image: await captureOf(shown, tries), bounds: terminal.view.getBounds() }] : [];
              fs.writeFileSync(png, layOver(image, over, w.getContentSize()[0]).toPNG());
              return { ok: true, path: png, attempts: tries.attempts, terminal: !!shown };
            }
            const found = view === "find" ? findBar.webContents() : view === "terminal" ? terminal.webContents() : null;
            if (view && !found) throw new Error(`the ${view === "find" ? "find field" : "terminal"} is not open`);
            const image = await captureOf(found || status.webContents() || w.webContents, tries);
            fs.writeFileSync(png, image.toPNG());
            return { ok: true, path: png, attempts: tries.attempts };
          },
        },
      });
    }
    startBoard();
  });
}
