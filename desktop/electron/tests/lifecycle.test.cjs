// step 5.1, and 4.10's L3 and L6: the lifecycle cases that bring no window forward,
// L1 to L8, L11 and L12, as the Testing Strategy's Electron table sets them up. L9
// and L10 are in lifecycle-front.test.cjs (screen turn), L13 in lifecycle-l13.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("lifecycle"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const STOP_WAIT_MS = 10000;   // root S3: STOP_WAIT
const HELPER = path.join(__dirname, "helpers", "cli_board.py");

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

function serverLog(info) {
  const dir = info.env.FACILITATOR_LOG_DIR;
  const lines = [];
  for (const name of fs.readdirSync(dir).filter(n => n.startsWith("server-")).sort())
    for (const raw of fs.readFileSync(path.join(dir, name), "utf8").split("\n"))
      if (raw.trim()) { try { lines.push(JSON.parse(raw)); } catch (e) { /* half a line */ } }
  return lines;
}

// the fixture board's own cli, with the fixture's environment (tests/helpers/cli_board.py)
function cli(info, verb) {
  const child = spawn(path.join(info.board, "data", ".venv", "bin", "python3"), [HELPER, verb, info.env_file],
                      { cwd: info.board, env: { ...info.env }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", d => { out += d; });
  child.stderr.on("data", d => { err += d; });
  const done = new Promise(resolve => child.on("exit", status => {
    const last = out.trim().split("\n").pop();
    let value = null;
    try { value = JSON.parse(last); } catch (e) { value = null; }
    resolve({ status, value, err: err.slice(-2000) });
  }));
  return { child, done };
}

function exited(proc, timeoutMs) {
  if (proc.exitCode !== null || proc.signalCode !== null)
    return Promise.resolve({ code: proc.exitCode, signal: proc.signalCode });
  return h.orNull(new Promise(resolve => proc.once("exit", (code, signal) => resolve({ code, signal }))), timeoutMs);
}

async function launch(info) {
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
    const out = (found.L1_L3 = {});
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
  const out = (found.L6 = {});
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

test("L2 and L4: the app attaches to a board already running, and Quit leaves it running", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  let serverPid = null;
  const out = (found.L2_L4 = {});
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
               usableMs: run.usable.epoch_ms - run.began };
    assert.equal(ready.mode, "attached");
    assert.equal(ready.verified, true);
    assert.equal(ready.pid, before);
    assert.deepEqual(out.L2.after, [before], "the listener's pid changed");

    await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
    const exit = await exited(app.process(), 20000);
    app = null;
    const state = await fetch(info.origin + "/state", { signal: AbortSignal.timeout(5000) });
    out.L4 = { exit, stateStatus: state.status, listener: h.listenerPids(info.port), guard: guardLines(info) };
    assert.equal(state.status, 200);
    assert.deepEqual(out.L4.listener, [before]);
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

test("L5: SIGKILL to the app leaves no server behind", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out = (found.L5 = {});
  try {
    app = (await launch(info)).app;
    const appPid = app.process().pid;
    const t = Date.now();
    process.kill(appPid, "SIGKILL");
    await exited(app.process(), 10000);
    app = null;
    await h.waitFor(() => bothFree(info) && serverPids(info).length === 0, ok => ok, STOP_WAIT_MS + 5000, 50);
    Object.assign(out, { goneMs: Date.now() - t, lastServerLine: serverLog(info).pop(), guard: guardLines(info) });
    assert.ok(out.goneMs <= STOP_WAIT_MS + 5000);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "lifecycle-L5");
    removeFixture(info);
  }
});

test("L7: facilitator restart while the app owns the server; the app attaches to the replacement", { timeout: 180000 },
  async () => {
    const info = makeFixture();
    let app;
    const out = (found.L7 = {});
    try {
      app = (await launch(info)).app;
      const first = h.listenerPids(info.port)[0];
      const since = h.logLines(info).length;
      const restart = cli(info, "restart");
      let most = 0;
      let running = true;
      restart.done.then(() => { running = false; });
      while (running) {
        most = Math.max(most, serverPids(info).length);
        await h.sleep(100);
      }
      const done = await restart.done;
      for (let i = 0; i < 10; i++) {
        most = Math.max(most, serverPids(info).length);
        await h.sleep(100);
      }
      assert.equal(done.status, 0, done.err);
      const lost = await h.waitForLog(info, l => l.kind === "lost", 15000, since);
      const lostAt = since + h.logLines(info).slice(since).findIndex(l => l.kind === "lost");
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.mode === "attached", 40000, lostAt);
      const after = h.logLines(info).slice(lostAt);
      Object.assign(out, { first, cli: done.value, lost, ready, mostServers: most, listener: h.listenerPids(info.port),
                           startedAfterLost: after.filter(l => l.kind === "start" || l.kind === "auto-start"),
                           guard: guardLines(info, since) });
      assert.deepEqual(done.value.opened, [], "the cli would have opened chrome");
      assert.equal(ready.verified, true);
      assert.notEqual(ready.pid, first);
      assert.deepEqual(out.listener, [ready.pid]);
      assert.deepEqual(out.startedAfterLost, [], "the guard started a server after the cli's restart");
      assert.ok(most <= 1, `${most} board servers at one sample`);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-L7");
      removeFixture(info);
    }
  });

test("L8: a foreign listener on the port is refused, untouched, and nothing starts", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const foreign = http.createServer((req, res) => { res.writeHead(404); res.end("not a board"); });
  const out = (found.L8 = {});
  try {
    await new Promise((resolve, reject) => { foreign.once("error", reject); foreign.listen(info.port, "127.0.0.1", resolve); });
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
    await new Promise(resolve => { foreign.closeAllConnections(); foreign.close(() => resolve()); setTimeout(resolve, 2000); });
    h.copyEvidence(info, "lifecycle-L8");
    removeFixture(info);
  }
});

test("L11: a killed guard is started once more and attaches to the server still running", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out = (found.L11 = {});
  try {
    app = (await launch(info)).app;
    const guardPid = await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000);
    const server = h.listenerPids(info.port)[0];
    const since = h.logLines(info).length;
    process.kill(guardPid, "SIGKILL");
    const ready = await h.waitForLog(info, l => l.kind === "ready" && l.mode === "attached", 30000, since);
    const next = await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000);
    Object.assign(out, { guardPid, next, server, ready, guard: guardLines(info, since), guards: guardPids(info) });
    assert.ok(next && next !== guardPid, "no new guard");
    assert.equal(ready.pid, server);
    assert.equal(ready.verified, true);
    assert.ok(out.guard.some(l => l.kind === "guard-exit"), "the unexpected exit was not logged");
    assert.deepEqual(out.guards, [next]);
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
    const out = (found.L12 = {});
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

test("L14: facilitator stop while the app owns the board; the app starts nothing, says so, and Try again brings it back",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let app;
    const out = (found.L14 = {});
    try {
      const run = await launch(info);
      app = run.app;
      await h.within(run.board.evaluate(() => { window.__loadedOnce = 1; }), 5000);
      const first = h.listenerPids(info.port)[0];
      const since = h.logLines(info).length;
      const stop = await cli(info, "stop").done;
      assert.equal(stop.status, 0, stop.err);
      const lost = await h.waitForLog(info, l => l.kind === "lost" && l.stopped === true, 15000, since);
      const view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 40000);
      const refused = h.logLines(info).slice(since).find(l => l.kind === "refused");
      const startedAfterStop = h.logLines(info).slice(since).filter(l => l.kind === "start" || l.kind === "auto-start");
      Object.assign(out, { first, lost, view, refused, startedAfterStop, listener: h.listenerPids(info.port) });
      assert.equal(view.text, "The board was stopped.");
      assert.equal(refused.reason, "board-stopped");
      assert.deepEqual(startedAfterStop, [], "the guard started the board again after facilitator stop");
      assert.deepEqual(out.listener, [], "something answers on the board's port after the stop");
      await h.capture(app, path.join(h.evidenceDir("lifecycle"), "L14-stopped.png"), true);

      // Try again, the status page's own button, starts the board, and the page it
      // still shows comes back without a reload
      const again = h.logLines(info).length;
      await h.statusPage(app).locator("#retry").click();
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.mode === "owned", 30000, again);
      const gone = await h.waitFor(() => h.statusView(app), v => v.state === "none", 10000);
      out.tryAgain = { ready, status: gone, sameDocument: await h.within(run.board.evaluate(() => window.__loadedOnce), 5000),
                       listener: h.listenerPids(info.port) };
      assert.equal(out.tryAgain.sameDocument, 1, "the board was reloaded");
      assert.deepEqual(out.tryAgain.listener, [ready.pid]);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-L14");
      removeFixture(info);
    }
  });
