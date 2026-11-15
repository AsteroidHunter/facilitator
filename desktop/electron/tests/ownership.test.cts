// the app owning the board (B1 to B8), on fixtures, in background runs: a board started
// the old way is adopted and its record read by the cli; with the window closed the
// board, an agent's /wait and the phone port all answer; a start as macOS makes it at
// login shows no window until the app is opened; a board of this folder's on another
// pair is adopted there and the config brought to it; Quit asks "Quit Facilitator?"
// while an agent listens, Cancel keeps everything, Don't ask again is kept, and a
// SIGTERM or facilitator stop asks nothing; the menu bar item's menu follows the board
// and its items work. the hook's launch (measure/hook.mjs) starts the app as Finder
// would, with no driver attached; the cases that quit through the app's own api use
// the driver
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const hooked: import("./helpers/hooked.cts").Api = require("./helpers/hooked.cts");
const { cli, record, envWith }: import("./helpers/board_cli.cts").Api = require("./helpers/board_cli.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("ownership"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const STOP_WAIT_MS = 10000;          // root S3: STOP_WAIT
const LOGIN_ACTIVATE_MS = 3000;      // src/main.js: a Dock click this soon after a login start is macOS's own

function processes() {
  const got = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return (got.stdout || "").split("\n").map(line => /^\s*(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), args: m[2] }));
}
const serverPids = info => processes().filter(p => p.args.endsWith(" " + path.join(info.board, "app", "server.py")))
  .map(p => p.pid);
const pairFree = port => h.listenerPids(port).length === 0 && h.listenerPids(port + 1).length === 0;
const get = (url, ms = 5000, headers = {}) => fetch(url, { headers, signal: AbortSignal.timeout(ms) });

function exited(proc?, timeoutMs?) {
  if (proc.exitCode !== null || proc.signalCode !== null)
    return Promise.resolve({ code: proc.exitCode, signal: proc.signalCode });
  return h.orNull(new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal }))), timeoutMs);
}

// the app's own Quit, and its exit; the process is taken first, since the driver
// forgets it once the app has gone
async function quitApp(app?) {
  const proc = app.process();
  await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
  return exited(proc, 20000);
}

async function driverLaunch(info?, options?) {
  const began = Date.now();
  const app = await h.launchApp(info, options);
  await h.boardPage(app, info.origin, 60000);
  await h.usable(info, "launch", began, 60000);
  return app;
}

// after a hook-launched case: the app quit if it still runs, and whatever of this
// fixture outlived it stopped, both ports free before the fixture goes
async function settle(info?, launched?) {
  const quit = await hooked.quit(info, launched);
  if (h.stopStrays(info).length)
    await h.waitFor(() => pairFree(info.port), ok => ok, STOP_WAIT_MS + 5000, 100).catch(() => null);
  return quit;
}

// an agent listening on a lane: its /wait held open until it is let go
function listen(info?, lane = "facilitator") {
  const stop = new AbortController();
  const answered = fetch(`${info.origin}/wait?project=${lane}&timeout=120&agent=ownership`, { headers: h.keyHeaders(info), signal: stop.signal })
    .then(r => r.status, e => e.name);
  return { answered, release: () => stop.abort() };
}
const listening = (info, lane = "facilitator") =>
  h.waitFor(() => h.api(info, "GET", "/state"), s => !!(s.listening && s.listening[lane]), 15000);

// a free pair that is not this fixture's, inside its port range when it can be
function otherPair(info?) {
  for (let port = info.port + 10; port < info.port + 200; port += 2) {
    if (port === 8876 || port === 8877 || port === 8878) continue;
    if (pairFree(port)) return port;
  }
  throw new Error("no free pair near the fixture's");
}

test("a board started the old way is adopted, the cli reads the app's record, and Quit stops it", { timeout: 180000 },
  async () => {
    const info = makeFixture();
    let launched = null;
    const out: any = (found.adopted = {});
    try {
      const started = await cli(info, "ensure").done;
      assert.equal(started.status, 0, started.err);
      const server = started.value.pid;
      await h.waitFor(() => h.listenerPids(info.port), p => p.length === 1, 20000);
      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      const ready = h.logLines(info).find(l => l.kind === "ready" && l.src === "guard");
      const facts = await hooked.windowFacts(info);
      const rec = record(info);
      const status = await cli(info, "status").done;
      out.ready = ready;
      out.window = { visible: facts.visible, background: facts.background, focusSeen: facts.focusSeen, url: facts.url };
      out.record = rec;
      out.status = status.value;
      assert.equal(ready.mode, "adopted");
      assert.equal(ready.pid, server);
      assert.deepEqual(h.listenerPids(info.port), [server]);
      assert.equal(facts.visible, true);
      assert.equal(facts.background, true);
      assert.deepEqual(facts.focusSeen, { appActive: 0, windowFocus: 0 });
      assert.ok(facts.url.startsWith(info.origin + "/"), facts.url);
      assert.equal(rec.engine, "electron");
      assert.equal(rec.bundle, fs.realpathSync(h.TEST_APP));
      assert.equal(rec.app_pid, launched.pid);
      assert.equal(rec.port, info.port);
      assert.match(status.value.status, /run by the Facilitator app/);
      await hooked.command(info, { do: "capture", path: path.join(h.evidenceDir("ownership"), "adopted.png") });

      const quit = await hooked.quit(info, launched);
      launched = null;
      out.quit = { ...quit, servers: serverPids(info), record: record(info) };
      assert.equal(quit.gone, true, "the app did not quit");
      assert.equal(quit.free, true, "the adopted board kept its ports");
      assert.deepEqual(out.quit.servers, []);
      assert.equal(out.quit.record.app_pid, undefined);
    } finally {
      out.cleanup = await settle(info, launched);
      h.copyEvidence(info, "ownership-adopted");
      removeFixture(info);
    }
  });

test("with the window closed the board, an agent's /wait and the phone port answer; the app shows it again as it was",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let launched = null;
    const out: any = (found.closed = {});
    try {
      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      await hooked.evaluate(info, "window.__keptPage = 1");
      await hooked.command(info, { do: "close-window" });
      const closed = await h.waitFor(() => hooked.windowFacts(info), f => f.visible === false, 10000);
      await h.sleep(2000);
      const state = await get(info.origin + "/state", 5000, h.keyHeaders(info));
      const phone = await get(`http://127.0.0.1:${info.port + 1}/auth/check`);
      const phoneBody = await phone.json();
      // an agent's round trip: its /wait is answered by a message sent to its card
      const card = await h.api(info, "POST", "/create?project=facilitator", "Closed window card");
      const agent = fetch(`${info.origin}/wait?project=facilitator&timeout=20&agent=ownership`,
                          { headers: h.keyHeaders(info), signal: AbortSignal.timeout(30000) }).then(r => r.json());
      await listening(info);
      const t = Date.now();
      await h.api(info, "POST", "/send?box=" + encodeURIComponent(card.id), "Sent while the window is closed");
      const claim = await agent;
      const waitMs = Date.now() - t;
      await h.api(info, "POST", "/ack?project=facilitator&token=" + encodeURIComponent(claim.ack));
      await h.api(info, "GET", "/fresh?project=facilitator");
      await h.api(info, "POST", "/reply?box=" + encodeURIComponent(card.id), "Answered while the window is closed.");
      out.closed = { visible: closed.visible, state: state.status, phone: phone.status, phoneBody: Object.keys(phoneBody),
                     claim: claim.box === card.id, waitMs };
      assert.equal(state.status, 200);
      assert.equal(phone.status, 200);
      assert.ok("configured" in phoneBody, JSON.stringify(phoneBody));
      assert.equal(claim.box, card.id, "the wait answered with another card");
      assert.equal(h.listenerPids(info.port).length, 1);

      // the Dock's click (open -g -a) shows the same page again
      const t2 = Date.now();
      await hooked.reopen(info);
      const shown = await h.waitFor(() => hooked.windowFacts(info), f => f.visible === true, 10000);
      const usable = await h.usable(info, "reopen", t2, 30000);
      const kept = await hooked.evaluate(info, "window.__keptPage");
      out.reopened = { visible: shown.visible, focusSeen: shown.focusSeen, kept, usableMs: usable.epoch_ms - t2 };
      assert.equal(kept, 1, "the page was loaded again");
      assert.deepEqual(shown.focusSeen, { appActive: 0, windowFocus: 0 });
    } finally {
      out.quit = await settle(info, launched);
      h.copyEvidence(info, "ownership-closed");
      removeFixture(info);
    }
  });

test("a start as macOS makes it at login shows no window, brings the board up, and registers nothing",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let launched = null;
    const out: any = (found.login = {});
    try {
      const envFile = envWith(info, "env-login.json", { FACILITATOR_APP_AS_LOGIN: "1" });
      launched = await hooked.launch({ ...info, env_file: envFile });
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 60000);
      await h.sleep(LOGIN_ACTIVATE_MS + 1000);
      const facts = await hooked.windowFacts(info);
      const login = await hooked.command(info, { do: "login" });
      const state = await get(info.origin + "/state", 5000, h.keyHeaders(info));
      const loginLines = h.logLines(info).filter(l => l.kind === "login-item");
      out.hidden = { ready: ready.mode, visible: facts.visible, startedHidden: login.startedHidden, item: login.item,
                     state: state.status, loginLines };
      assert.equal(facts.visible, false, "the window showed at a login start");
      assert.equal(login.startedHidden, true);
      assert.equal(state.status, 200);
      assert.equal(login.item.action, "skip");
      assert.ok(loginLines.some(l => l.event === "skipped"), "no login-item skipped line");
      assert.ok(!loginLines.some(l => l.event === "on"), "a test run registered a login item");

      // opening the app shows it, and the usable clock runs from that showing
      const t = Date.now();
      await hooked.reopen(info);
      const shown = await h.waitFor(() => hooked.windowFacts(info), f => f.visible === true, 15000);
      const usable = await h.usable(info, "reopen", t, 30000);
      out.opened = { visible: shown.visible, focusSeen: shown.focusSeen, usableMs: usable.epoch_ms - t };
      assert.deepEqual(shown.focusSeen, { appActive: 0, windowFocus: 0 });
      await hooked.command(info, { do: "capture", path: path.join(h.evidenceDir("ownership"), "login-opened.png") });
    } finally {
      out.quit = await settle(info, launched);
      h.copyEvidence(info, "ownership-login");
      removeFixture(info);
    }
  });

test("a board of this folder's on another pair is adopted there and the config brought to it", { timeout: 240000 },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.elsewhere = {});
    try {
      const other = otherPair(info);
      const otherEnv = envWith(info, "env-other.json", { FACILITATOR_APP_PORT: String(other), FACILITATOR_TEST_PORT: String(other) });
      const started = await cli(info, "ensure", otherEnv).done;
      assert.equal(started.status, 0, started.err);
      await h.waitFor(() => h.listenerPids(other), p => p.length === 1, 20000);
      const server = started.value.pid;

      // launched on the board's config, as a person's app is
      const began = Date.now();
      app = await h.launchApp(info, { omit: ["FACILITATOR_APP_PORT"] });
      const moved = await h.waitForLog(info, l => l.kind === "moved" && l.src === "guard", 30000);
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 30000);
      const origin = `http://127.0.0.1:${other}`;
      const board = await h.boardPage(app, origin, 60000);
      await h.usable(info, "launch", began, 60000);
      const config = JSON.parse(fs.readFileSync(path.join(info.board, "data", "run.config.json"), "utf8"));
      out.first = { moved, ready, url: board.url(), config: config.port, record: record(info),
                    started: h.logLines(info).filter(l => l.kind === "start" || l.kind === "auto-start") };
      assert.deepEqual([moved.from, moved.to, moved.why], [info.port, other, "elsewhere"]);
      assert.equal(ready.mode, "adopted");
      assert.equal(ready.pid, server);
      assert.equal(config.port, other, "the config still names the old port");
      assert.equal(out.first.record.port, other);
      assert.deepEqual(out.first.started, [], "a second server was started");

      out.first.exit = await quitApp(app);
      app = null;
      await h.waitFor(() => pairFree(other), ok => ok, STOP_WAIT_MS + 5000, 50);
      assert.deepEqual(serverPids(info), []);

      // the next launch names the new port, as the fixture's own variables must
      const since = h.logLines(info).length;
      const moveEnv = { ...info, env: { ...info.env, FACILITATOR_TEST_PORT: String(other) } };
      delete moveEnv.env.FACILITATOR_APP_PORT;
      const again = Date.now();
      app = await h.launchApp(moveEnv);
      await h.boardPage(app, origin, 60000);
      await h.usable(info, "launch", again, 60000);
      const next = h.logLines(info).slice(since).find(l => l.kind === "ready" && l.src === "guard");
      out.next = { ready: next, moved: h.logLines(info).slice(since).filter(l => l.kind === "moved") };
      assert.equal(next.mode, "owned");
      assert.deepEqual(out.next.moved, []);
      assert.deepEqual(h.listenerPids(other), [next.pid]);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "ownership-elsewhere");
      removeFixture(info);
    }
  });

test("Quit while an agent listens asks first: Cancel keeps all, Quit stops the board, Don't ask again is kept",
  { timeout: 300000 }, async () => {
    const info = makeFixture();
    let app;
    let agent = null;
    const out: any = (found.quitQuestion = {});
    try {
      app = await driverLaunch(info);
      const server = h.listenerPids(info.port)[0];
      agent = listen(info);
      await listening(info);

      // Cancel: the app, the guard, the board and the agent's /wait all stay
      let since = h.logLines(info).length;
      await hooked.command(info, { do: "quit-question", answer: "cancel" });
      await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
      const kept = await h.waitForLog(info, l => l.kind === "quit" && l.stage === "kept", 15000, since);
      await h.sleep(1500);
      const asked = h.logLines(info).slice(since).find(l => l.kind === "quit" && l.stage === "agents");
      const st = await h.api(info, "GET", "/state");
      out.cancel = { kept, asked, alive: h.alive(app.process().pid), listener: h.listenerPids(info.port),
                     listening: !!st.listening.facilitator };
      assert.equal(kept.why, "agents");
      assert.deepEqual([asked.lanes, asked.answer], [1, "cancel"]);
      assert.equal(out.cancel.alive, true);
      assert.deepEqual(out.cancel.listener, [server], "the board was touched");
      assert.equal(out.cancel.listening, true, "the agent lost its /wait");

      // Quit, with Don't ask again: the board stops and the agent's /wait ends
      since = h.logLines(info).length;
      await hooked.command(info, { do: "quit-question", answer: "quit", dontAsk: true });
      const exit = await quitApp(app);
      app = null;
      await h.waitFor(() => pairFree(info.port), ok => ok, STOP_WAIT_MS + 5000, 50);
      const quitLine = h.logLines(info).slice(since).find(l => l.kind === "quit" && l.stage === "agents");
      out.quit = { exit, asked: quitLine, agent: await h.orNull(agent.answered, 5000), servers: serverPids(info) };
      assert.ok(exit, "the app did not exit");
      assert.deepEqual([quitLine.answer, quitLine.dont_ask], ["quit", true]);
      assert.deepEqual(out.quit.servers, []);

      // the next launch keeps Don't ask again: Quit with an agent listening asks nothing
      app = await driverLaunch(info);
      const setting = await hooked.command(info, { do: "quit-question" });
      agent = listen(info);
      await listening(info);
      since = h.logLines(info).length;
      const exit2 = await quitApp(app);
      app = null;
      out.kept = { askBeforeQuit: setting.askBeforeQuit, exit: exit2,
                   asked: h.logLines(info).slice(since).filter(l => l.kind === "quit" && l.stage === "agents") };
      assert.equal(setting.askBeforeQuit, false);
      assert.ok(exit2, "the app did not exit");
      assert.deepEqual(out.kept.asked, []);
      await h.waitFor(() => pairFree(info.port), ok => ok, STOP_WAIT_MS + 5000, 50);
    } finally {
      if (agent) agent.release();
      await h.closeApp(app, info);
      h.copyEvidence(info, "ownership-quit-question");
      removeFixture(info);
    }
  });

test("a SIGTERM, or facilitator stop, while an agent listens asks nothing and stops the board", { timeout: 240000 },
  async () => {
    const info = makeFixture();
    let app;
    let agent = null;
    const out: any = (found.noQuestion = {});
    try {
      for (const how of ["SIGTERM", "facilitator stop"]) {
        app = await driverLaunch(info);
        agent = listen(info);
        await listening(info);
        const since = h.logLines(info).length;
        const proc = app.process();
        let said = null;
        if (how === "SIGTERM") process.kill(proc.pid, "SIGTERM");
        else said = (await cli(info, "stop").done).said;
        const exit = await exited(proc, 20000);
        app = null;
        await h.waitFor(() => pairFree(info.port), ok => ok, STOP_WAIT_MS + 5000, 50);
        const quit = h.logLines(info).slice(since).filter(l => l.kind === "quit");
        out[how] = { exit, said, stages: quit.map(l => l.stage), servers: serverPids(info) };
        agent.release();
        agent = null;
        assert.ok(exit, `${how}: the app did not exit`);
        assert.ok(!out[how].stages.includes("agents"), `${how} asked the agents question`);
        assert.deepEqual(out[how].servers, []);
        if (said) assert.ok(said.includes("Board stopped. Facilitator quit."), JSON.stringify(said));
      }
    } finally {
      if (agent) agent.release();
      await h.closeApp(app, info);
      h.copyEvidence(info, "ownership-no-question");
      removeFixture(info);
    }
  });

test("the menu bar item's menu follows the board, Open Facilitator shows the window and Quit Facilitator quits",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.tray = {});
    try {
      // its menu alone: a test run never puts an item on the Mac's menu bar
      app = await driverLaunch(info, { env: { FACILITATOR_APP_TRAY: "menu" } });
      const items = (await hooked.command(info, { do: "tray" })).items;
      out.running = items;
      assert.deepEqual(items.map(i => i.id), ["tray-state", "tray-open", "tray-login", "tray-quit"]);
      assert.deepEqual([items[0].label, items[0].enabled], [`Board running on port ${info.port}`, false]);
      assert.deepEqual(items.slice(1).map(i => i.label), ["Open Facilitator", "Open at Login", "Quit Facilitator"]);

      // an older cli's stop: the first line says so
      await cli(info, "stop-old").done;
      const stopped = await h.waitFor(async () => (await hooked.command(info, { do: "tray" })).items[0].label,
                                      label => label === "The board was stopped", 40000);
      out.stopped = stopped;
      await h.statusPage(app).locator("#retry").click();
      await h.waitFor(async () => (await hooked.command(info, { do: "tray" })).items[0].label,
                      label => label === `Board running on port ${info.port}`, 30000);

      // Open Facilitator shows a closed window, without making the app the active one
      await hooked.command(info, { do: "close-window" });
      await h.waitFor(() => hooked.windowFacts(info), f => f.visible === false, 10000);
      await hooked.command(info, { do: "tray", click: "tray-open" });
      const shown = await h.waitFor(() => hooked.windowFacts(info), f => f.visible === true, 10000);
      out.open = { visible: shown.visible, focusSeen: shown.focusSeen };
      assert.deepEqual(shown.focusSeen, { appActive: 0, windowFocus: 0 });

      // Quit Facilitator quits, and the board stops
      const proc = app.process();
      await hooked.command(info, { do: "tray", click: "tray-quit" }, 3000).catch(() => null);
      const exit = await exited(proc, 20000);
      app = null;
      await h.waitFor(() => pairFree(info.port), ok => ok, STOP_WAIT_MS + 5000, 50);
      out.quit = { exit, servers: serverPids(info), shown: h.logLines(info).filter(l => l.kind === "tray") };
      assert.ok(exit, "the app did not exit");
      assert.deepEqual(out.quit.servers, []);
      assert.deepEqual(out.quit.shown.map(l => l.event), ["menu-only"]);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "ownership-tray");
      removeFixture(info);
    }
  });
