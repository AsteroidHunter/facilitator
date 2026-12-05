// the electron-only checks: 4.15 (the security read-back), 4.16 (closing from full
// screen ten times, each close checked against the Mac's own list of the app's windows
// on the screen), 4.18 (the hook's process list against electron's own) and 5.12 (a) to
// (g). closing from full screen and quitting from it need native full screen, which a
// background run never enters, so those two are skipped there
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const http: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const owner = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("electron-only"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const STOP_WAIT_MS = 10000;
const hook = () => import(pathToFileURL(path.join(__dirname, "..", "measure", "hook.mjs")).href);
// E1's test column, in the fuse wire's order
const FUSES_TEST = { RunAsNode: "off", EnableCookieEncryption: "off", EnableNodeOptionsEnvironmentVariable: "off",
  EnableNodeCliInspectArguments: "on", EnableEmbeddedAsarIntegrityValidation: "off", OnlyLoadAppFromAsar: "off",
  LoadBrowserProcessSpecificV8Snapshot: "off", GrantFileProtocolExtraPrivileges: "off", WasmTrapHandlers: "on" };
// names electron could put in a page that the board and the popup must not have
const POWERS = ["require", "process", "module", "exports", "Buffer", "global", "__dirname", "__filename", "electron",
  "ipcRenderer", "contextBridge", "facilitatorStatus", "setImmediate", "clearImmediate"];

const blockSpotify = app => h.within(app.evaluate(({ session }) => {
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ["*://accounts.spotify.com/*", "*://api.spotify.com/*"] }, (details, callback) => callback({ cancel: true }));
}), 5000, "blocking spotify");
const powersIn = page => h.within(page.evaluate(names => ({
  types: Object.fromEntries(names.map(n => [n, typeof globalThis[n]])),
  added: Object.getOwnPropertyNames(globalThis).filter(n => names.includes(n)),
}), POWERS), 5000, "the page's globals");
const windowCount = app => h.within(app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 5000);
const bothFree = info => h.listenerPids(info.port).length === 0 && h.listenerPids(info.port + 1).length === 0;

async function typeDraft(board?, id?, text?) {
  await h.waitFor(() => board.evaluate(cardId => typeof els !== "undefined" && !!els[cardId], id), ok => ok, 15000);
  await board.evaluate(cardId => select(cardId), id);
  await h.waitFor(() => board.evaluate(cardId => !!document.querySelector("#box-" + cardId + ".sel") && !!els[cardId].ta, id),
                  ok => ok, 10000);
  await board.evaluate(([cardId, value]) => {
    els[cardId].ta.value = value;
    els[cardId].ta.dispatchEvent(new Event("input", { bubbles: true }));
  }, [id, text]);
}

test("4.15 and 5.12 (a) to (d), (g): no powers in the pages, prompts refused, the engine's identity, navigation denied",
  { timeout: 240000 }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.security = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      await blockSpotify(app);
      // (g) the status view's last moment, polled from the start
      let goneAt = null;
      const watching = (async () => {
        while (goneAt === null && Date.now() - began < 90000) {
          try {
            if (await app.evaluate(() => globalThis.facilitatorTest.statusState()) === "none") goneAt = Date.now();
          } catch (e) { /* not ready */ }
          if (goneAt === null) await h.sleep(40);
        }
      })();
      const board = await h.boardPage(app, info.origin, 60000);
      const line = await h.usable(info, "launch", began, 60000);
      await watching;
      out.statusGone = { usableAt: line.epoch_ms, goneAt, afterUsableMs: goneAt - line.epoch_ms };
      assert.ok(goneAt !== null && goneAt - line.epoch_ms <= 1000, "the status view outlived usable by more than 1 s");

      // 4.15 the board page has no powers, and its prompts are refused
      out.board = await powersIn(board);
      for (const n of POWERS) assert.equal(out.board.types[n], "undefined", "board: " + n);
      assert.deepEqual(out.board.added, []);
      out.notification = await board.evaluate(() => Notification.requestPermission());
      assert.equal(out.notification, "denied");
      out.microphone = await board.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true })
        .then(stream => { stream.getTracks().forEach(t => t.stop()); return "granted"; }, e => "rejected: " + e.name));
      assert.match(out.microphone, /^rejected/);

      // (a) native tabbing is off; (b) the vendored codemirror sees chrome
      out.tabbingIdentifier = await h.within(app.evaluate(() =>
        String(globalThis.facilitatorTest.boardWindow().tabbingIdentifier)), 5000);
      assert.equal(out.tabbingIdentifier, "undefined");
      out.userAgent = await board.evaluate(() => navigator.userAgent);
      assert.match(out.userAgent, /Chrome\/152\./);

      // (c) file: and data: from the board leave it where it was and open nothing
      const windows = await windowCount(app);
      const opened = h.openLog(info).length;
      let since = h.logLines(info).length;
      for (const target of ["file:///etc/hosts", "data:text/plain,x"]) {
        await board.evaluate(url => { try { location.href = url; } catch (e) { /* refused in the page */ } }, target);
        await h.sleep(800);
      }
      out.boardNavigation = { url: board.url(), windows: await windowCount(app), opened: h.openLog(info).length - opened,
                              denied: h.logLines(info).slice(since).filter(l => l.kind === "nav-denied"),
                              stillBoard: await board.evaluate(() => typeof lastState !== "undefined" && !!lastState) };
      assert.equal(out.boardNavigation.url, info.origin + "/");
      assert.equal(out.boardNavigation.windows, windows);
      assert.equal(out.boardNavigation.opened, 0);
      assert.equal(out.boardNavigation.stillBoard, true);

      // 4.15 and (d): the spotify popup has no powers; file: is cancelled in it, and a
      // plain web address goes outside
      since = h.logLines(info).length;
      const popupP = app.waitForEvent("window", { timeout: 15000 });
      await board.evaluate(() => { window.open("/?electron-only=1", "spotify-connect", "width=520,height=720"); });
      const popup = await popupP;
      await popup.waitForLoadState("domcontentloaded");
      out.popup = { url: popup.url(), powers: await powersIn(popup) };
      for (const n of POWERS) assert.equal(out.popup.powers.types[n], "undefined", "popup: " + n);
      await popup.evaluate(() => { try { location.href = "file:///etc/hosts"; } catch (e) { /* refused */ } });
      await h.sleep(800);
      out.popup.afterFile = popup.url();
      await popup.evaluate(() => { location.href = "http://example.com/"; });
      await h.waitFor(() => h.openLog(info), l => l.includes("http://example.com/"), 5000);
      await h.sleep(300);
      out.popup.afterWeb = popup.url();
      out.popup.lines = h.logLines(info).slice(since).filter(l => ["popup", "nav-denied", "open-outside"].includes(l.kind));
      assert.equal(out.popup.afterFile, out.popup.url);
      assert.equal(out.popup.afterWeb, out.popup.url);
      await popup.evaluate(() => window.close());
      await h.waitFor(() => windowCount(app), n => n === windows, 5000);
      out.popup.focus = await h.focusSeen(app);
      assert.deepEqual(out.popup.focus, { appActive: 0, windowFocus: 0 }, "the popup took the focus");

      // the fuses the test build carries (E1's test column)
      if (!h.DEV) {
        const { getCurrentFuseWire } = await import("@electron/fuses");
        const wire = await getCurrentFuseWire(h.bundle());
        const names = Object.keys(FUSES_TEST);
        out.fuses = Object.fromEntries(names.map((n, i) => [n, wire[i] === 49 ? "on" : wire[i] === 48 ? "off" : String(wire[i])]));
        assert.deepEqual(out.fuses, FUSES_TEST);
      }
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "electron-only-security");
      removeFixture(info);
    }
  });

test("4.15: a message named like the status view's but sent as the board is ignored", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const foreign = http.createServer((req, res) => { res.writeHead(404); res.end("not a board"); });
  const out: any = (found.ipc = {});
  try {
    await new Promise<void>((resolve, reject) => { foreign.once("error", reject); foreign.listen(info.port, "127.0.0.1", resolve); });
    app = await h.launchApp(info);
    await h.waitFor(() => h.statusView(app), v => v.state === "error", 30000);
    let since = h.logLines(info).length;
    out.fromBoard = await h.within(app.evaluate(({ ipcMain }) => {
      ipcMain.emit("facilitator-status-retry", { sender: globalThis.facilitatorTest.boardWindow().webContents });
      return globalThis.facilitatorTest.statusState();
    }), 5000);
    await h.sleep(1500);
    out.retriedByBoard = h.logLines(info).slice(since).filter(l => l.kind === "probe");
    assert.equal(out.fromBoard, "error");
    assert.deepEqual(out.retriedByBoard, []);
    // the same message from the status view itself is acted on
    since = h.logLines(info).length;
    out.fromView = await h.within(app.evaluate(({ ipcMain }) => {
      const w = globalThis.facilitatorTest.boardWindow();
      const views = w.contentView.children;
      ipcMain.emit("facilitator-status-retry", { sender: views[views.length - 1].webContents });
      return globalThis.facilitatorTest.statusState();
    }), 5000);
    out.retriedByView = await h.waitForLog(info, l => l.kind === "probe" && l.why === "retry", 10000, since);
    assert.equal(out.fromView, "starting");
  } finally {
    await h.closeApp(app, info);
    await new Promise<void>(resolve => { foreign.closeAllConnections(); foreign.close(() => resolve()); setTimeout(resolve, 2000); });
    h.copyEvidence(info, "electron-only-ipc");
    removeFixture(info);
  }
});

test("4.18: the hook's process list equals electron's own, without the guard or the server", { timeout: 120000 },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.pids = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      await h.sleep(1500);
      const { pids } = await hook();
      out.hook = pids({ bundle: h.bundle(), profile: info.env.FACILITATOR_APP_PROFILE });
      out.metrics = await h.within(app.evaluate(({ app: a }) => a.getAppMetrics().map(m =>
        ({ pid: m.pid, type: m.type, name: m.name || null, serviceName: m.serviceName || null }))), 5000);
      out.guard = await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000);
      out.server = h.listenerPids(info.port);
      const mine = new Set(out.hook.map(p => p.pid));
      const theirs = new Set(out.metrics.map(p => p.pid));
      out.onlyHook = out.hook.filter(p => !theirs.has(p.pid));
      out.onlyMetrics = out.metrics.filter(p => !mine.has(p.pid));
      assert.deepEqual(out.onlyHook, []);
      assert.deepEqual(out.onlyMetrics, []);
      assert.ok(!mine.has(out.guard), "the guard is in the hook's list");
      for (const s of out.server) assert.ok(!mine.has(s), "the server is in the hook's list");
      for (const p of out.hook.slice(1)) assert.match(p.name, /--type=/, "a helper without its type");
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "electron-only-pids");
      removeFixture(info);
    }
  });

test("5.12 (e): a crashed board page shows its sentence, and Try again brings the board back", { timeout: 120000 },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.crash = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      await h.within(app.evaluate(() => globalThis.facilitatorTest.boardWindow().webContents.forcefullyCrashRenderer()), 5000);
      const view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 15000);
      out.view = view;
      assert.equal(view.text, "The board page stopped.");
      await h.capture(app, path.join(h.evidenceDir("electron-only"), "5.12e-stopped.png"), true);
      const status = h.statusPage(app);
      const t = Date.now();
      await status.locator("#retry").click();
      const line = await h.usable(info, "reload", t, 60000);
      out.back = { usableMs: line.epoch_ms - t, status: await h.statusView(app),
                   gone: h.logLines(info).filter(l => l.kind === "window" && l.event === "page-gone") };
      assert.equal(out.back.status.state, "none");
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "electron-only-crash");
      removeFixture(info);
    }
  });

// each close from full screen is checked against the Mac's own list of windows on the screen
// for the app's process: a close that hides the window before macOS has finished its exit leaves
// macOS's picture of the window on the desktop, which no electron call reports and which
// ignores the red button, so the app's log and the window's own facts pass even then
const CLOSES = 10;
test("4.16: Close in full screen, ten times: the window leaves full screen and hides, the Mac lists no window of the app on the screen after each close, a second press changes nothing; reopen returns to full screen with the draft",
  { timeout: 420000, skip: h.FULL_SCREEN_SKIP },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.closeFromFullScreen = { closes: [] });
    const shots = h.evidenceDir("electron-only");
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      await h.muteBoard(app);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      const pid = app.process().pid;
      const draft = "Draft kept through a full-screen close";
      await typeDraft(board, "0", draft);
      out.session = await h.sessionState(app);
      await h.setFullScreen(app, info, true);
      await h.capture(app, path.join(shots, "4.16-before-close.png"));
      // the control: while the window is up in full screen the Mac's list shows it, so a list that
      // cannot be read, or reads empty for another reason, fails here and not as ten empty closes
      out.before = h.windowsOnScreen(pid);
      assert.ok(out.before.windows.length >= 1, "the Mac's list shows no window of the app while it is in full screen: " +
                JSON.stringify(out.before.all));
      const { command, reopen } = await hook();
      const first = h.logLines(info).length;

      for (let n = 1; n <= CLOSES; n++) {
        let since = h.logLines(info).length;
        await h.startTimeline(app);
        const closed = await command(info.env.FACILITATOR_APP_PROFILE, { do: "close-window" });
        // a second press while the window is still leaving full screen does nothing more
        await command(info.env.FACILITATOR_APP_PROFILE, { do: "close-window" });
        const hidden = await h.waitForLog(info, l => l.kind === "window" && l.event === "hidden", 5000, since);
        const facts = await h.windowFacts(app);
        // macOS removes its exit picture right after the exit's last step; a left-behind one stays until the app quits
        await h.sleep(700);
        const listed = h.windowsOnScreen(pid);
        const record: any = { n, hiddenMs: Date.parse(hidden.ts) - closed.t, facts, onScreen: listed,
                         lines: h.logLines(info).slice(since).filter(l => l.kind === "window" || l.kind === "fullscreen"),
                         timeline: await h.takeTimeline(app) };
        out.closes.push(record);
        assert.ok(record.hiddenMs <= 3000, `close ${n}: hidden after ${record.hiddenMs} ms`);
        assert.equal(facts.fullScreen, false, `close ${n}`);
        assert.equal(facts.visible, false, `close ${n}`);
        assert.equal(facts.opacity, 1, `close ${n}: hidden at full opacity, never left see-through`);
        assert.ok(record.lines.some(l => l.event === "closed-from-full-screen"), `close ${n}`);
        assert.deepEqual(listed.windows, [], `close ${n}: the Mac lists a window of the app on the screen after the close ` +
                         "(a dead picture of the window): " + JSON.stringify(listed.all));

        since = h.logLines(info).length;
        const again = h.DEV ? await h.secondLaunch(info) : await reopen({ profile: info.env.FACILITATOR_APP_PROFILE, bundle: h.bundle() });
        const line = await h.usable(info, "reopen", again.t, 60000);
        await h.waitForLog(info, l => l.kind === "fullscreen" && l.entered === true, 15000, since);
        const back = await h.windowFacts(app);
        record.reopened = { usableMs: line.epoch_ms - again.t, facts: back,
                            lines: h.logLines(info).slice(since).filter(l => l.kind === "window" || l.kind === "fullscreen") };
        assert.equal(back.fullScreen, true, `reopen ${n}`);
        assert.equal(back.visible, true, `reopen ${n}`);
        assert.equal(back.opacity, 1, `reopen ${n}`);
        assert.ok(record.reopened.lines.some(l => l.event === "reopened"), `reopen ${n}`);
      }

      // past the 2 second backstop: ten exits and ten hides, and no error line from the backstop
      await h.sleep(2500);
      const windowLines = h.logLines(info).slice(first).filter(l => l.kind === "window");
      assert.equal(windowLines.filter(l => l.event === "closed-from-full-screen").length, CLOSES);
      assert.equal(windowLines.filter(l => l.event === "hidden").length, CLOSES);
      assert.equal(windowLines.some(l => l.event === "hide-from-full-screen-failed"), false);
      // and with the window back up in full screen after the last reopen, the list still shows it (the control again)
      out.after = h.windowsOnScreen(pid);
      assert.ok(out.after.windows.length >= 1, "the Mac's list shows no window of the app after the last reopen: " +
                JSON.stringify(out.after.all));
      out.draft = await board.evaluate(() => els["0"].ta.value);
      assert.equal(out.draft, draft);
      await h.capture(app, path.join(shots, "4.16-after-reopen.png"));
      await h.setFullScreen(app, info, false);
      // the last read before the quit, with the window closed: a picture any close left stays
      // until the app quits, so this read catches one whose own read came too early
      const since = h.logLines(info).length;
      await command(info.env.FACILITATOR_APP_PROFILE, { do: "close-window" });
      await h.waitForLog(info, l => l.kind === "window" && l.event === "hidden", 5000, since);
      await h.sleep(700);
      out.lastRead = h.windowsOnScreen(pid);
      assert.deepEqual(out.lastRead.windows, [], "the Mac lists a window of the app on the screen before the quit: " +
                       JSON.stringify(out.lastRead.all));
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "electron-only-4.16");
      removeFixture(info);
    }
  });

test("5.12 (f): a quit started in full screen frees both ports within STOP_WAIT and leaves no window",
  { timeout: 120000, skip: h.FULL_SCREEN_SKIP }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.quitFromFullScreen = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      out.session = await h.sessionState(app);
      await h.setFullScreen(app, info, true);
      const proc = app.process();
      const t = Date.now();
      const freed = h.waitFor(() => bothFree(info), ok => ok, STOP_WAIT_MS + 5000, 50).then(() => Date.now() - t);
      const exited = new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal, ms: Date.now() - t })));
      await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
      out.freeMs = await freed;
      out.exit = await h.orNull(exited, 20000);
      app = null;
      assert.ok(out.freeMs <= STOP_WAIT_MS, `ports free after ${out.freeMs} ms`);
      assert.ok(out.exit, "the app did not exit, so its window is still there");
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "electron-only-5.12f");
      removeFixture(info);
    }
  });
