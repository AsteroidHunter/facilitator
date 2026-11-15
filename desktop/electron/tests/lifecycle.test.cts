// step 5.1, and 4.10's L3 and L6: the lifecycle cases that bring no window forward,
// L1 to L8, L11, L12 and L14, as the Testing Strategy's Electron table sets them up,
// with the app owning the board: a board already running is adopted, Quit stops it
// whoever started it, and a crash of the app leaves it running. L9 and L10 are in
// lifecycle-front.test.cjs (screen turn), L13 in lifecycle-l13.test.cjs
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const http: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { cli, record }: import("./helpers/board_cli.cts").Api = require("./helpers/board_cli.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("lifecycle"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const STOP_WAIT_MS = 10000;   // root S3: STOP_WAIT

function processes() {
  const got = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return (got.stdout || "").split("\n").map(line => /^\s*(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), args: m[2] }));
}
// this fixture's board servers, read back by their command line (root S4's argv)
const serverPids = info => processes().filter(p => p.args.endsWith(" " + path.join(info.board, "app", "server.py")))
  .map(p => p.pid);
// this fixture's guards
const guardPids = info => processes()
  .filter(p => p.args.includes("board_guard.py") && p.args.includes("--checkout " + info.board + " ")).map(p => p.pid);
const bothFree = info => h.listenerPids(info.port).length === 0 && h.listenerPids(info.port + 1).length === 0;

function serverLog(info?) {
  const dir = info.env.FACILITATOR_LOG_DIR;
  const lines: any[] = [];
  for (const name of fs.readdirSync(dir).filter(n => n.startsWith("server-")).sort())
    for (const raw of fs.readFileSync(path.join(dir, name), "utf8").split("\n"))
      if (raw.trim()) { try { lines.push(JSON.parse(raw)); } catch (e) { /* half a line */ } }
  return lines;
}

async function quitApp(app?) {
  const proc = app.process();
  await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
  return exited(proc, 20000);
}

function exited(proc?, timeoutMs?) {
  if (proc.exitCode !== null || proc.signalCode !== null)
    return Promise.resolve({ code: proc.exitCode, signal: proc.signalCode });
  return h.orNull(new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal }))), timeoutMs);
}

async function launch(info?) {
  const began = Date.now();
  const app = await h.launchApp(info);
  const board = await h.boardPage(app, info.origin, 60000);
  const line = await h.usable(info, "launch", began, 60000);
  return { app, board, began, usable: line };
}

// the guard's lines of the app log since a line index, for the record
const guardLines = (info, since = 0) => h.logLines(info).slice(since)
  .filter(l => l.src === "guard" || l.kind === "guard-exit" || l.kind === "quit")
  .map(({ ts, kind, mode, why, reason, verified, ms, stage, code, signal }) =>
    ({ ts, kind, mode, why, reason, verified, ms, stage, code, signal }));

test("L1 and L3: the app owns a new server; Quit frees both ports and the server stops on SIGTERM", { timeout: 120000 },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.L1_L3 = {});
    try {
      const run = await launch(info);
      app = run.app;
      const ready = h.logLines(info).find(l => l.kind === "ready" && l.src === "guard");
      const pids = h.listenerPids(info.port);
      out.L1 = { ready, pids, bridge: h.listenerPids(info.port + 1), usableMs: run.usable.epoch_ms - run.began };
      assert.equal(ready.mode, "owned");
      assert.equal(pids.length, 1);
      assert.deepEqual(out.L1.bridge, pids, "one pid on both sockets");

      const appPid = app.process().pid;
      const t = Date.now();
      const freed = h.waitFor(() => bothFree(info), ok => ok, STOP_WAIT_MS + 5000, 50).then(() => Date.now() - t);
      await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
      const exit = await exited(app.process(), 20000);
      app = null;
      out.L3 = { freeMs: await freed, exit, exitMs: Date.now() - t, lastServerLine: serverLog(info).pop(),
                 appAlive: h.alive(appPid), guard: guardLines(info) };
      assert.ok(out.L3.freeMs <= STOP_WAIT_MS, `ports free after ${out.L3.freeMs} ms`);
      assert.equal(out.L3.lastServerLine.kind, "stop");
      assert.equal(out.L3.lastServerLine.reason, "SIGTERM");
      assert.ok(exit, "the app did not exit");
      assert.equal(out.L3.appAlive, false);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-L1-L3");
      removeFixture(info);
    }
  });

test("L6: SIGTERM to the app quits it the same way", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.L6 = {});
  try {
    app = (await launch(info)).app;
    const appPid = app.process().pid;
    const t = Date.now();
    const freed = h.waitFor(() => bothFree(info), ok => ok, STOP_WAIT_MS + 5000, 50).then(() => Date.now() - t);
    process.kill(appPid, "SIGTERM");
    const exit = await exited(app.process(), 20000);
    app = null;
    Object.assign(out, { freeMs: await freed, exit, exitMs: Date.now() - t, lastServerLine: serverLog(info).pop(),
                         appAlive: h.alive(appPid), guard: guardLines(info) });
    assert.ok(out.freeMs <= STOP_WAIT_MS, `ports free after ${out.freeMs} ms`);
    assert.equal(out.lastServerLine.kind, "stop");
    assert.equal(out.lastServerLine.reason, "SIGTERM");
    assert.ok(exit, "the app did not exit");
    assert.equal(out.appAlive, false);
    assert.ok(out.guard.some(l => l.kind === "quit" && l.stage === "unload"), "SIGTERM did not take the quit path");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "lifecycle-L6");
    removeFixture(info);
  }
});

test("L2 and L4: the app adopts a board already running, and Quit stops it", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  let serverPid = null;
  const out: any = (found.L2_L4 = {});
  try {
    const started = await cli(info, "ensure").done;
    assert.equal(started.status, 0, started.err);
    serverPid = started.value.pid;
    await h.waitFor(() => h.listenerPids(info.port), p => p.length === 1, 20000);
    const before = h.listenerPids(info.port)[0];
    const run = await launch(info);
    app = run.app;
    const ready = h.logLines(info).find(l => l.kind === "ready" && l.src === "guard");
    out.L2 = { cliPid: serverPid, listener: before, ready, after: h.listenerPids(info.port),
               started: h.logLines(info).filter(l => l.kind === "start" || l.kind === "auto-start"),
               usableMs: run.usable.epoch_ms - run.began };
    assert.equal(ready.mode, "adopted");
    assert.equal(ready.verified, true);
    assert.equal(ready.pid, before);
    assert.deepEqual(out.L2.after, [before], "the listener's pid changed");
    assert.deepEqual(out.L2.started, [], "the guard started a server of its own");

    const t = Date.now();
    const freed = h.waitFor(() => bothFree(info), ok => ok, STOP_WAIT_MS + 5000, 50).then(() => Date.now() - t);
    const exit = await quitApp(app);
    app = null;
    out.L4 = { exit, freeMs: await freed, servers: serverPids(info), lastServerLine: serverLog(info).pop(),
               guard: guardLines(info) };
    assert.ok(exit, "the app did not exit");
    assert.ok(out.L4.freeMs <= STOP_WAIT_MS, `ports free after ${out.L4.freeMs} ms`);
    assert.deepEqual(out.L4.servers, [], "the adopted board kept running");
    assert.equal(out.L4.lastServerLine.kind, "stop");
    assert.equal(out.L4.lastServerLine.reason, "SIGTERM");
  } finally {
    await h.closeApp(app, info);
    if (serverPid && serverPids(info).includes(serverPid)) {
      process.kill(serverPid, "SIGTERM");
      await h.waitFor(() => bothFree(info), ok => ok, STOP_WAIT_MS + 5000).catch(() => {});
    }
    h.copyEvidence(info, "lifecycle-L2-L4");
    removeFixture(info);
  }
});

test("L5: SIGKILL to the app leaves the board running; the next launch adopts it and Quit stops it", { timeout: 180000 },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.L5 = {});
    try {
      app = (await launch(info)).app;
      const appPid = app.process().pid;
      const server = h.listenerPids(info.port)[0];
      process.kill(appPid, "SIGKILL");
      await exited(app.process(), 10000);
      app = null;
      // the guard reads the end of its input as the app gone, and goes alone
      await h.waitFor(() => guardPids(info), pids => pids.length === 0, 15000);
      await h.sleep(2000);
      const state = await fetch(info.origin + "/state", { headers: h.keyHeaders(info), signal: AbortSignal.timeout(5000) });
      const phone = await fetch(`http://127.0.0.1:${info.port + 1}/auth/check`, { signal: AbortSignal.timeout(5000) });
      out.killed = { server, listener: h.listenerPids(info.port), bridge: h.listenerPids(info.port + 1),
                     state: state.status, phone: phone.status, record: record(info),
                     orphaned: h.logLines(info).find(l => l.kind === "orphaned") || null };
      assert.deepEqual(out.killed.listener, [server], "the board went with the app");
      assert.deepEqual(out.killed.bridge, [server]);
      assert.equal(out.killed.state, 200);
      assert.equal(out.killed.phone, 200);
      assert.equal(out.killed.orphaned && out.killed.orphaned.mode, "owned");
      assert.equal(out.killed.record.app_pid, undefined, "the record still names the dead app");

      const since = h.logLines(info).length;
      app = (await launch(info)).app;
      const ready = h.logLines(info).slice(since).find(l => l.kind === "ready" && l.src === "guard");
      out.next = { ready, listener: h.listenerPids(info.port),
                   started: h.logLines(info).slice(since).filter(l => l.kind === "start" || l.kind === "auto-start") };
      assert.equal(ready.mode, "adopted");
      assert.equal(ready.pid, server);
      assert.deepEqual(out.next.started, []);

      const t = Date.now();
      const freed = h.waitFor(() => bothFree(info), ok => ok, STOP_WAIT_MS + 5000, 50).then(() => Date.now() - t);
      const exit = await quitApp(app);
      app = null;
      out.quit = { exit, freeMs: await freed, servers: serverPids(info), guard: guardLines(info, since) };
      assert.ok(exit, "the app did not exit");
      assert.ok(out.quit.freeMs <= STOP_WAIT_MS, `ports free after ${out.quit.freeMs} ms`);
      assert.deepEqual(out.quit.servers, []);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-L5");
      removeFixture(info);
    }
  });

// a cli verb run while the board's servers are counted every 100 ms, and a second
// after: the most seen at one sample
async function counted(info?, verb?) {
  const run = cli(info, verb);
  let most = 0;
  let running = true;
  run.done.then(() => { running = false; });
  while (running) {
    most = Math.max(most, serverPids(info).length);
    await h.sleep(100);
  }
  for (let i = 0; i < 10; i++) {
    most = Math.max(most, serverPids(info).length);
    await h.sleep(100);
  }
  return { done: await run.done, most };
}

test("L7: facilitator restart through the app brings the board back as its own; an older cli's restart is adopted",
  { timeout: 240000 }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.L7 = {});
    try {
      const launched = await launch(info);
      app = launched.app;
      const board = launched.board;
      const loadedAt = await board.evaluate(() => performance.timeOrigin);

      // through the app: SIGUSR1 to its guard, which stops the board and starts it again
      const first = h.listenerPids(info.port)[0];
      let since = h.logLines(info).length;
      const viaApp = await counted(info, "restart");
      assert.equal(viaApp.done.status, 0, viaApp.done.err);
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 40000, since);
      out.app = { first, cli: viaApp.done.value, said: viaApp.done.said, ready, mostServers: viaApp.most,
                  listener: h.listenerPids(info.port), guard: guardLines(info, since) };
      assert.deepEqual(viaApp.done.value.opened, [], "the cli would have opened a window");
      assert.ok(out.app.said.includes("Board restarted."), JSON.stringify(out.app.said));
      assert.ok(out.app.guard.some(l => l.kind === "restart"), "the guard was not asked to restart");
      assert.equal(ready.mode, "owned");
      assert.notEqual(ready.pid, first);
      assert.deepEqual(out.app.listener, [ready.pid]);
      assert.ok(viaApp.most <= 1, `${viaApp.most} board servers at one sample`);

      // the page loads again after that ready (6.1): the window's reload for the
      // restart, the page usable again from it, and a new document at the board's address
      const readyAt = since + h.logLines(info).slice(since).findIndex(l => l.kind === "ready" && l.src === "guard");
      const isReload = l => l.kind === "window" && l.event === "reload";
      const reload = await h.waitForLog(info, isReload, 15000, readyAt);
      const reloadAt = readyAt + h.logLines(info).slice(readyAt).findIndex(isReload);
      const usableAgain = await h.waitForLog(info, l => l.kind === "usable" && l.trigger === "reload", 60000, reloadAt);
      const reloadedAt = await h.waitFor(() => board.evaluate(() => performance.timeOrigin), t => t > loadedAt, 15000);
      out.reload = { reload, usable: usableAgain, timeOrigin: { before: loadedAt, after: reloadedAt }, url: board.url() };
      assert.equal(reload.why, "restart");
      assert.ok(reloadedAt > loadedAt, "the page was not loaded again");
      assert.equal(board.url(), info.origin + "/");

      // as an older cli does it, knowing no app: the cli stops the board and starts its
      // own, which the guard adopts and starts nothing
      const second = ready.pid;
      since = h.logLines(info).length;
      const old = await counted(info, "restart-old");
      assert.equal(old.done.status, 0, old.done.err);
      const lost = await h.waitForLog(info, l => l.kind === "lost", 15000, since);
      const lostAt = since + h.logLines(info).slice(since).findIndex(l => l.kind === "lost");
      const adopted = await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 40000, lostAt);
      const after = h.logLines(info).slice(lostAt);
      out.old = { cli: old.done.value, lost, ready: adopted, mostServers: old.most, listener: h.listenerPids(info.port),
                  startedAfterLost: after.filter(l => l.kind === "start" || l.kind === "auto-start"),
                  guard: guardLines(info, since) };
      assert.deepEqual(old.done.value.opened, [], "the cli would have opened a window");
      assert.equal(adopted.mode, "adopted");
      assert.equal(adopted.verified, true);
      assert.notEqual(adopted.pid, second);
      assert.deepEqual(out.old.listener, [adopted.pid]);
      assert.deepEqual(out.old.startedAfterLost, [], "the guard started a server after the cli's restart");
      assert.ok(old.most <= 1, `${old.most} board servers at one sample`);

      // Quit stops the board the older cli started
      const exit = await quitApp(app);
      app = null;
      await h.waitFor(() => bothFree(info), ok => ok, STOP_WAIT_MS + 5000, 50);
      out.quit = { exit, servers: serverPids(info) };
      assert.deepEqual(out.quit.servers, []);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-L7");
      removeFixture(info);
    }
  });

test("L8: launched on the board's config, a foreign listener on the port moves the board, and the page follows",
  { timeout: 120000 }, async () => {
    const info = makeFixture();
    let app;
    const foreign = http.createServer((req, res) => { res.writeHead(404); res.end("not a board"); });
    const out: any = (found.L8_moved = {});
    let moved = null;
    try {
      await new Promise<void>((resolve, reject) => { foreign.once("error", reject); foreign.listen(info.port, "127.0.0.1", resolve); });
      const began = Date.now();
      app = await h.launchApp(info, { omit: ["FACILITATOR_APP_PORT"] });
      const line = await h.waitForLog(info, l => l.kind === "moved" && l.src === "guard", 30000);
      moved = line.to;
      const origin = `http://127.0.0.1:${moved}`;
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 40000);
      const board = await h.boardPage(app, origin, 60000);
      await h.usable(info, "launch", began, 60000);
      const config = JSON.parse(fs.readFileSync(path.join(info.board, "data", "run.config.json"), "utf8"));
      Object.assign(out, { line, ready, url: board.url(), config: { port: config.port, moved_from: config.moved_from },
                           appOrigin: await h.within(app.evaluate(() => globalThis.facilitatorTest.origin()), 5000),
                           foreign: h.listenerPids(info.port), me: process.pid, listener: h.listenerPids(moved),
                           bridge: h.listenerPids(moved + 1), record: record(info) });
      assert.equal(line.from, info.port);
      assert.notEqual(moved, info.port);
      assert.equal(ready.mode, "owned");
      assert.equal(out.appOrigin, origin);
      assert.ok(out.url.startsWith(origin + "/"), out.url);
      assert.equal(config.port, moved, "the config still names the old port");
      assert.deepEqual(out.foreign, [process.pid], "the foreign listener was disturbed");
      assert.deepEqual(out.listener, [ready.pid]);
      assert.deepEqual(out.bridge, [ready.pid]);
      assert.equal(out.record.port, moved);
      await h.capture(app, path.join(h.evidenceDir("lifecycle"), "L8-moved.png"));

      const exit = await quitApp(app);
      app = null;
      await h.waitFor(() => h.listenerPids(moved).length === 0 && h.listenerPids(moved + 1).length === 0,
                      ok => ok, STOP_WAIT_MS + 5000, 50);
      out.quit = { exit, servers: serverPids(info) };
      assert.deepEqual(out.quit.servers, []);
    } finally {
      await h.closeApp(app, info);
      await new Promise<void>(resolve => { foreign.closeAllConnections(); foreign.close(() => resolve()); setTimeout(resolve, 2000); });
      h.copyEvidence(info, "lifecycle-L8-moved");
      removeFixture(info);
    }
  });

test("L8: a foreign listener on the port a run names is refused, untouched, and nothing starts", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const foreign = http.createServer((req, res) => { res.writeHead(404); res.end("not a board"); });
  const out: any = (found.L8 = {});
  try {
    await new Promise<void>((resolve, reject) => { foreign.once("error", reject); foreign.listen(info.port, "127.0.0.1", resolve); });
    app = await h.launchApp(info);
    const view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 30000);
    Object.assign(out, { view, listener: h.listenerPids(info.port), me: process.pid,
                         started: h.logLines(info).filter(l => l.kind === "start" || l.kind === "auto-start"),
                         guard: guardLines(info) });
    assert.equal(view.text, `Another program is using port ${info.port}, so the board cannot run there.`);
    assert.deepEqual(out.listener, [process.pid], "the foreign listener was disturbed");
    assert.deepEqual(out.started, []);
    await h.capture(app, path.join(h.evidenceDir("lifecycle"), "L8-refused.png"), true);
  } finally {
    await h.closeApp(app, info);
    await new Promise<void>(resolve => { foreign.closeAllConnections(); foreign.close(() => resolve()); setTimeout(resolve, 2000); });
    h.copyEvidence(info, "lifecycle-L8");
    removeFixture(info);
  }
});

test("L11: a killed guard is started once more and adopts the server still running", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.L11 = {});
  try {
    app = (await launch(info)).app;
    const guardPid = await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000);
    const server = h.listenerPids(info.port)[0];
    const since = h.logLines(info).length;
    process.kill(guardPid, "SIGKILL");
    const ready = await h.waitForLog(info, l => l.kind === "ready" && l.mode === "adopted", 30000, since);
    const next = await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000);
    Object.assign(out, { guardPid, next, server, ready, guard: guardLines(info, since), guards: guardPids(info) });
    assert.ok(next && next !== guardPid, "no new guard");
    assert.equal(ready.pid, server);
    assert.equal(ready.verified, true);
    assert.ok(out.guard.some(l => l.kind === "guard-exit"), "the unexpected exit was not logged");
    assert.deepEqual(out.guards, [next]);

    // the adopted board is the app's to stop
    const exit = await quitApp(app);
    app = null;
    await h.waitFor(() => bothFree(info), ok => ok, STOP_WAIT_MS + 5000, 50);
    out.quit = { exit, servers: serverPids(info) };
    assert.deepEqual(out.quit.servers, []);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "lifecycle-L11");
    removeFixture(info);
  }
});

test("L12: a board folder without data/.venv/bin/python3 shows S2's sentence and starts no guard", { timeout: 120000 },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.L12 = {});
    try {
      fs.unlinkSync(path.join(info.board, "data", ".venv"));
      app = await h.launchApp(info);
      const view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 20000);
      await h.sleep(1000);
      Object.assign(out, { view, guards: guardPids(info),
                           guardPid: await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000) });
      assert.equal(view.text, `The board folder ${info.board} has no data/.venv/bin/python3.`);
      assert.deepEqual(out.guards, []);
      assert.equal(out.guardPid, null);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-L12");
      removeFixture(info);
    }
  });

test("L14: an older cli's stop leaves the app saying so, with Start the board; facilitator stop quits the app",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.L14 = {});
    try {
      const run = await launch(info);
      app = run.app;
      await h.within(run.board.evaluate(() => { window.__loadedOnce = 1; }), 5000);

      // an older cli, knowing no app, stops the board itself: the app starts nothing
      const first = h.listenerPids(info.port)[0];
      let since = h.logLines(info).length;
      const old = await cli(info, "stop-old").done;
      assert.equal(old.status, 0, old.err);
      const lost = await h.waitForLog(info, l => l.kind === "lost" && l.stopped === true, 15000, since);
      const view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 40000);
      const refused = h.logLines(info).slice(since).find(l => l.kind === "refused");
      const startedAfterStop = h.logLines(info).slice(since).filter(l => l.kind === "start" || l.kind === "auto-start");
      const button = await h.within(h.statusPage(app).locator("#retry").textContent(), 5000, "the button");
      Object.assign(out, { first, lost, view, refused, button, startedAfterStop, listener: h.listenerPids(info.port) });
      assert.equal(view.text, "The board was stopped.");
      assert.equal(button, "Start the board");
      assert.equal(refused.reason, "board-stopped");
      assert.deepEqual(startedAfterStop, [], "the guard started the board again after facilitator stop");
      assert.deepEqual(out.listener, [], "something answers on the board's port after the stop");
      await h.capture(app, path.join(h.evidenceDir("lifecycle"), "L14-stopped.png"), true);

      // Start the board, the status page's own button, starts it, and the page it
      // still shows comes back without a reload
      const again = h.logLines(info).length;
      await h.statusPage(app).locator("#retry").click();
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.mode === "owned", 30000, again);
      const gone = await h.waitFor(() => h.statusView(app), v => v.state === "none", 10000);
      out.tryAgain = { ready, status: gone, sameDocument: await h.within(run.board.evaluate(() => window.__loadedOnce), 5000),
                       listener: h.listenerPids(info.port) };
      assert.equal(out.tryAgain.sameDocument, 1, "the board was reloaded");
      assert.deepEqual(out.tryAgain.listener, [ready.pid]);

      // facilitator stop asks the app to quit, which stops the board and frees both ports
      since = h.logLines(info).length;
      const t = Date.now();
      const proc = app.process();
      const stop = await cli(info, "stop").done;
      const exit = await exited(proc, 20000);
      app = null;
      out.stop = { status: stop.status, said: stop.said, exit, ms: Date.now() - t, free: bothFree(info),
                   servers: serverPids(info), guards: guardPids(info), record: record(info),
                   guard: guardLines(info, since), asked: h.logLines(info).slice(since).filter(l => l.kind === "quit") };
      assert.equal(stop.status, 0, stop.err);
      assert.ok(stop.said.includes("Board stopped. Facilitator quit."), JSON.stringify(stop.said));
      assert.ok(exit, "the app did not exit");
      assert.equal(out.stop.free, true, "a port is still held");
      assert.deepEqual(out.stop.servers, []);
      assert.deepEqual(out.stop.guards, []);
      assert.equal(out.stop.record.app_pid, undefined, "the record still names the app");
      assert.ok(out.stop.asked.some(l => l.stage === "asked"), "the app was not asked to quit");
      assert.ok(!out.stop.asked.some(l => l.stage === "agents"), "facilitator stop asked the agents question");
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-L14");
      removeFixture(info);
    }
  });
