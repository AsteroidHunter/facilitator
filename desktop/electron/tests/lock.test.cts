// the app under the board's lock (the plan's step 4.7). every fixture holds the lock, as
// a person's board does: the board answers an agent that carries its key and a window
// that carries its cookie, and no one else. the app's window gets its cookie from the
// board guard before it first loads the board (ts/window-pass.ts). here: the board
// loads and becomes usable with no refusal, the live line is up, a picture in a card's
// box and the narrow view draw, the terminal opens in the project's folder, "Quit
// Facilitator?" asks while an agent listens (its read of /state carries the key), a
// board the guard moved to the next pair is let in there, and a restart, which has the
// board let go of every pass, gives the window a new one at its ready, without the lock's
// page being drawn: one the command makes itself leaves the page as it is, one the guard
// makes shuts the window's gate before the board stops, then loads the page again
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const http: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const hooked: import("./helpers/hooked.cts").Api = require("./helpers/hooked.cts");
const boardCards: import("./helpers/cards.cts").Api = require("./helpers/cards.cts");
const { cli }: import("./helpers/board_cli.cts").Api = require("./helpers/board_cli.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const owner = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("lock"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const STOP_WAIT_MS = 10000;
const pairFree = (port: number) => h.listenerPids(port).length === 0 && h.listenerPids(port + 1).length === 0;
const lanesOf = (info?) => path.join(info.fixture, "lanes");
const windowLines = (info?, since = 0) => h.logLines(info).slice(since).filter(l => l.kind === "window");

// the board's own read with and without what its lock asks for
async function lockFacts(info?) {
  const without = await fetch(info.origin + "/state", { signal: AbortSignal.timeout(5000) });
  const withKey = await fetch(info.origin + "/state", { headers: h.keyHeaders(info), signal: AbortSignal.timeout(5000) });
  return { without: without.status, withKey: withKey.status };
}

async function quitApp(app?) {
  const proc = app.process();
  await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
  if (proc.exitCode !== null || proc.signalCode !== null) return { code: proc.exitCode, signal: proc.signalCode };
  return h.orNull(new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal }))), 20000);
}

test("under the lock the board loads and becomes usable, its live line is up, a box picture and the narrow view draw",
  { timeout: 240000 }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.loads = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      out.lock = await lockFacts(info);
      assert.deepEqual(out.lock, { without: 401, withKey: 200 }, "the fixture's board is not locked");

      // the window got its pass and was let in at the first load: nothing was refused
      const lines = windowLines(info);
      out.window = lines.filter(l => l.event === "pass" || l.event === "locked");
      assert.deepEqual(out.window.map(l => [l.event, l.made]), [["pass", true]]);
      assert.equal(await board.evaluate(() => document.body.classList.contains("layout-ready")), true);
      assert.ok(!(await board.evaluate(() => document.body.innerText)).includes("facilitator run"), "the lock's page");
      assert.equal((await h.statusView(app)).state, "none");

      // the live line: the page's fallback poll is not running
      out.deskTicker = await h.waitFor(() => board.evaluate(() => deskTicker), t => t === 0, 20000);

      // a picture in a card's box
      const made = await h.api(info, "POST", "/create?project=facilitator", "Lock picture card");
      const put = await fetch(info.origin + `/magic?box=${encodeURIComponent(made.id)}&kind=image&title=picture`,
                              { method: "POST", body: boardCards.picture(320, 200), headers: h.keyHeaders(info),
                                signal: AbortSignal.timeout(30000) });
      assert.equal(put.status, 200);
      await h.waitFor(() => board.evaluate(id => typeof els !== "undefined" && !!els[id], made.id), ok => ok, 15000);
      await board.evaluate(id => select(id), made.id);
      out.picture = await h.waitFor(() => board.evaluate(() => {
        const img = MB.el.classList.contains("on") ? MB.view.body.querySelector(".mbimg") : null;
        return img ? { drawn: (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0 } : null;
      }), v => !!v && v.drawn, 20000);
      await h.capture(app, path.join(h.evidenceDir("lock"), "box-picture.png"));

      // the narrow view: the phone's document in a frame, where the display is tall enough
      const displays = await h.within(app.evaluate(({ screen }) => screen.getAllDisplays().map(d => d.workArea)), 5000);
      const facts = await h.windowFacts(app);
      const frame = [facts.size[0] - facts.content[0], facts.size[1] - facts.content[1]];
      const tallest = Math.max(...displays.map(a => a.height - frame[1]));
      const needs = facts.min[0] * 1.32;
      out.narrow = { tallest, needs };
      if (tallest > needs) {
        const area = displays.find(a => a.height - frame[1] === tallest);
        await h.within(app.evaluate((electron, a) => {
          globalThis.facilitatorTest.boardWindow().setBounds({ x: a.x, y: a.y, width: 1000, height: a.height });
        }, area), 5000);
        const phone = await h.waitFor(() => board.frames().find(f => /\/m\?mac=1/.test(f.url())) || null, f => !!f, 15000);
        await h.waitFor(() => phone.evaluate(() => document.readyState), s => s === "complete", 15000);
        out.narrow.status = await phone.evaluate(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).responseStatus);
        out.narrow.text = (await phone.evaluate(() => document.body.innerText)).slice(0, 80);
        assert.equal(out.narrow.status, 200, "the narrow view's frame was refused");
        assert.ok(!out.narrow.text.includes("facilitator run"), "the lock's page in the narrow view");
        await h.capture(app, path.join(h.evidenceDir("lock"), "narrow-view.png"));
      } else {
        // this display is too short for the window to open the narrow view by itself: the
        // same document, the phone's in a frame at a phone's width, is opened by hand
        out.narrow.result = "the display is too short for the narrow view: the phone document was opened in a frame by hand";
        await board.evaluate(() => {
          const f = document.createElement("iframe");
          f.id = "lock-test-phone";
          f.src = "/m?mac=1";
          f.style.cssText = "position:fixed;top:40px;right:20px;width:390px;height:760px;border:1px solid #888;z-index:99999;background:#fff";
          document.body.appendChild(f);
        });
        const phone = await h.waitFor(() => board.frames().find(f => /\/m\?mac=1/.test(f.url())) || null, f => !!f, 15000);
        await h.waitFor(() => phone.evaluate(() => document.readyState), s => s === "complete", 15000);
        await h.sleep(1500);
        out.narrow.status = await phone.evaluate(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).responseStatus);
        out.narrow.text = (await phone.evaluate(() => document.body.innerText)).slice(0, 80);
        out.narrow.drawn = await phone.evaluate(() => document.body.getBoundingClientRect().height > 100);
        assert.equal(out.narrow.status, 200, "the phone document was refused");
        assert.ok(!out.narrow.text.includes("facilitator run"), "the lock's page in the frame");
        assert.equal(out.narrow.drawn, true);
        await h.capture(app, path.join(h.evidenceDir("lock"), "narrow-view.png"));
      }
      assert.deepEqual(windowLines(info).filter(l => l.event === "locked"), [], "a refusal was met");
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lock-loads");
      removeFixture(info);
    }
  });

test("under the lock the terminal opens in the project's folder", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.terminal = {});
  try {
    fs.writeFileSync(path.join(info.env.HOME, ".zshrc"), "");
    const began = Date.now();
    app = await h.launchApp(info);
    await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    assert.equal((await lockFacts(info)).without, 401);
    await hooked.evaluate(info, `setTab("alpha"), true`);
    await h.waitFor(() => hooked.evaluate(info, "activeProject"), v => v === "alpha", 10000);
    await hooked.command(info, { do: "terminal", op: "command", name: "toggle" });
    const st = await h.waitFor(() => hooked.command(info, { do: "terminal", op: "state" }),
                               s => s.visible && !s.moving && s.sessions.length === 1, 20000);
    out.sessions = st.sessions;
    assert.equal(st.sessions[0].folder, path.join(lanesOf(info), "alpha"),
                 "the folder came from the board's /state, which the lock answers with the key");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "lock-terminal");
    removeFixture(info);
  }
});

test("under the lock Quit asks \"Quit Facilitator?\" while an agent listens", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  const stop = new AbortController();
  const out: any = (found.quit = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const server = h.listenerPids(info.port)[0];
    fetch(`${info.origin}/wait?project=facilitator&timeout=120&agent=lock`, { headers: h.keyHeaders(info), signal: stop.signal })
      .catch(() => null);
    await h.waitFor(() => h.api(info, "GET", "/state"), s => !!(s.listening && s.listening.facilitator), 15000);

    const since = h.logLines(info).length;
    await hooked.command(info, { do: "quit-question", answer: "cancel" });
    await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
    const kept = await h.waitForLog(info, l => l.kind === "quit" && l.stage === "kept", 15000, since);
    const asked = h.logLines(info).slice(since).find(l => l.kind === "quit" && l.stage === "agents");
    out.cancel = { kept, asked, listener: h.listenerPids(info.port) };
    assert.equal(kept.why, "agents");
    assert.deepEqual([asked.lanes, asked.answer], [1, "cancel"], "the question did not see the agent");
    assert.deepEqual(out.cancel.listener, [server], "the board was touched");

    await hooked.command(info, { do: "quit-question", answer: "quit" });
    const exit = await quitApp(app);
    app = null;
    await h.waitFor(() => pairFree(info.port), ok => ok, STOP_WAIT_MS + 5000, 50);
    assert.ok(exit, "the app did not exit");
  } finally {
    stop.abort();
    await h.closeApp(app, info);
    h.copyEvidence(info, "lock-quit");
    removeFixture(info);
  }
});

test("a board the guard moved to the next pair is let in there", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const foreign = http.createServer((req, res) => { res.writeHead(404); res.end("not a board"); });
  const out: any = (found.moved = {});
  try {
    await new Promise<void>((resolve, reject) => { foreign.once("error", reject); foreign.listen(info.port, "127.0.0.1", resolve); });
    const began = Date.now();
    app = await h.launchApp(info, { omit: ["FACILITATOR_APP_PORT"] });
    const line = await h.waitForLog(info, l => l.kind === "moved" && l.src === "guard", 30000);
    const origin = `http://127.0.0.1:${line.to}`;
    const board = await h.boardPage(app, origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const facts = await fetch(origin + "/state", { signal: AbortSignal.timeout(5000) });
    out.moved = { from: line.from, to: line.to, url: board.url(), withoutKey: facts.status,
                  window: windowLines(info).filter(l => l.event === "pass" || l.event === "locked") };
    assert.notEqual(line.to, info.port);
    assert.equal(facts.status, 401, "the moved board is not locked");
    assert.deepEqual(out.moved.window.map(l => [l.event, l.made]), [["pass", true]]);
    assert.equal(await board.evaluate(() => document.body.classList.contains("layout-ready")), true);
    assert.ok(!(await board.evaluate(() => document.body.innerText)).includes("facilitator run"), "the lock's page");
    const exit = await quitApp(app);
    app = null;
    await h.waitFor(() => pairFree(line.to), ok => ok, STOP_WAIT_MS + 5000, 50);
    assert.ok(exit, "the app did not exit");
  } finally {
    await h.closeApp(app, info);
    await new Promise<void>(resolve => foreign.close(() => resolve()));
    h.copyEvidence(info, "lock-moved");
    removeFixture(info);
  }
});

test("a restart the command makes itself gives the window a new pass at its ready, keeps the page, and the lock's page is never drawn", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.lost = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    await board.evaluate(() => { (window as any).__before = 1; });
    const keys = path.join(info.board, "data", "window-keys.json");
    const held = (JSON.parse(fs.readFileSync(keys, "utf8")).keys as { hash: string }[]).map(k => k.hash);
    out.keysBefore = held.length;
    assert.ok(held.length >= 1, "the app's pass is in the list");

    // the board lets go of every pass at its start, so the app's cookie is no longer one it
    // knows: the app asks its helper for a new one at the ready that ends the restart,
    // before the page loads again, so the board's lock never turns the window away
    const since = h.logLines(info).length;
    const first = h.listenerPids(info.port)[0];
    const restarted = await cli(info, "restart").done;
    assert.equal(restarted.status, 0, restarted.err);
    await h.waitFor(() => h.listenerPids(info.port), p => p.length === 1 && p[0] !== first, 40000);
    const again = await h.waitForLog(info, l => l.kind === "window" && l.event === "pass" && l.made === true, 60000, since);
    // the command stops and starts the board itself, so the guard sees it lost and then found again, and the page
    // stays as it is (a restart the guard makes itself loads the page again, tested in test_board_guard.py and
    // the unit tests); its next reads carry the new pass and open the board
    const page = await h.waitFor(() => app.windows().find(p => p.url().startsWith(info.origin + "/")) || null, p => !!p, 30000);
    const read = await h.waitFor(() => page.evaluate(async () => (await fetch("/state")).status), status => status === 200, 30000);
    const text = await page.evaluate(() => document.body.innerText);
    const now = (JSON.parse(fs.readFileSync(keys, "utf8")).keys as { hash: string }[]).map(k => k.hash);
    out.recovered = { again, read, kept: await page.evaluate(() => (window as any).__before === 1), keysAfter: now.length,
                      locked: windowLines(info, since).filter(l => l.event === "locked"),
                      failed: windowLines(info, since).filter(l => l.event === "load-failed") };
    assert.ok(!text.includes("facilitator run"), "the lock's page was drawn");
    const view = await h.waitFor(() => h.statusView(app), v => v.state === "none", 15000).catch(async () => h.statusView(app));
    out.view = view;
    assert.equal(view.state, "none", "the status view shows: " + JSON.stringify(view));
    assert.deepEqual(out.recovered.locked, [], "the board's lock turned the window away");
    assert.deepEqual(out.recovered.failed, [], "a load of the board failed");
    assert.equal(now.length, 1, "the new pass is the app's only one");
    assert.ok(!held.includes(now[0]), "the board kept the pass it had before the restart");
    assert.equal((await lockFacts(info)).without, 401);
    await h.capture(app, path.join(h.evidenceDir("lock"), "recovered.png"));
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "lock-lost");
    removeFixture(info);
  }
});

// a restart the board guard makes (SIGUSR1 to it, as `facilitator restart` does when it finds the
// app running): the guard says `stopping` and waits for the app's `gated`, so from there the window
// sends nothing to the board's address, whatever answers it; at the ready the window gets a new
// pass, has no service worker of an earlier run left for the board's address, and loads the page again
test("a restart the guard makes shuts the window's gate before the board stops, then gives the window a new pass and loads the page again", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.gated = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const loadedAt = await board.evaluate(() => performance.timeOrigin);
    const keys = path.join(info.board, "data", "window-keys.json");
    const held = (JSON.parse(fs.readFileSync(keys, "utf8")).keys as { hash: string }[]).map(k => k.hash);
    assert.ok(held.length >= 1, "the app's pass is in the list");
    const first = h.listenerPids(info.port)[0];
    const guardPid = await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000);
    assert.ok(guardPid, "the app has no guard");
    // a service worker the window holds for the board's address besides the board's own, as a program
    // that held the port during a stop would leave there: the ready clears every one of them
    const scopes = () => board.evaluate(async () => (await navigator.serviceWorker.getRegistrations())
      .map(r => new URL(r.scope).pathname).sort());
    out.workersBefore = await board.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js", { scope: "/__held/" });
      return (await navigator.serviceWorker.getRegistrations()).map(r => new URL(r.scope).pathname).sort();
    });
    assert.ok(out.workersBefore.includes("/__held/"), "the extra worker was not registered: " + JSON.stringify(out.workersBefore));

    // from the page: a read of the board, over and over, and from here: whether the old board still
    // answers its own key. a read of the page that fails while the old board still answers is the
    // gate's cancel, since a board that answers would have answered the page too
    const answers = async () => fetch(info.origin + "/state", { headers: h.keyHeaders(info), signal: AbortSignal.timeout(1000) })
      .then(r => r.ok, () => false);
    const read = () => h.within(board.evaluate(async () => {
      try { return (await fetch("/state", { cache: "no-store" })).status; } catch (e) { return "failed"; }
    }), 3000).catch(() => "no answer");
    const since = h.logLines(info).length;
    process.kill(guardPid, "SIGUSR1");
    const samples: { page: any; before: boolean; after: boolean }[] = [];
    let ready: any = null;
    const ends = Date.now() + 60000;
    while (!ready && Date.now() < ends) {
      const before = await answers();
      const page = await read();
      const after = await answers();
      samples.push({ page, before, after });
      ready = h.logLines(info).slice(since).find(l => l.kind === "ready" && l.src === "guard") || null;
    }
    const lines = h.logLines(info).slice(since);
    const gate = lines.find(l => l.kind === "gate");
    out.guard = { first, ready, gate, restart: lines.filter(l => l.kind === "restart").length };
    out.samples = { all: samples.length,
                    cancelledWhileTheBoardAnswered: samples.filter(s => s.page === "failed" && s.before && s.after).length,
                    answeredWhileTheBoardAnswered: samples.filter(s => s.page === 200 && s.before && s.after).length };
    assert.ok(ready, "the guard did not bring the board back");
    assert.equal(ready.mode, "owned");
    assert.ok(out.guard.restart >= 1, "the guard was not asked to restart");
    assert.ok(gate && gate.heard === true, "the guard did not hear the app's gated: " + JSON.stringify(gate));
    assert.ok(out.samples.cancelledWhileTheBoardAnswered >= 1,
              "the window kept reading a board that was about to stop: " + JSON.stringify(out.samples));

    // the page loads again from the ready, with a new pass, and the board's lock never turns it away
    const reloadedAt = await h.waitFor(() => board.evaluate(() => performance.timeOrigin).catch(() => 0), t => t > loadedAt, 30000);
    const reload = h.logLines(info).slice(since).find(l => l.kind === "window" && l.event === "reload");
    const page = await h.waitFor(() => app.windows().find(p => p.url().startsWith(info.origin + "/")) || null, p => !!p, 30000);
    const status = await h.waitFor(() => page.evaluate(async () => (await fetch("/state")).status).catch(() => 0), v => v === 200, 30000);
    const text = await page.evaluate(() => document.body.innerText);
    const now = (JSON.parse(fs.readFileSync(keys, "utf8")).keys as { hash: string }[]).map(k => k.hash);
    out.after = { reload, reloadedAt, loadedAt, status, keys: now.length,
                  locked: windowLines(info, since).filter(l => l.event === "locked"),
                  passes: windowLines(info, since).filter(l => l.event === "pass").map(l => l.made) };
    out.workersAfter = await h.waitFor(() => scopes().catch(() => null), v => !!v, 15000);
    assert.equal(reload && reload.why, "restart");
    assert.ok(!out.workersAfter.includes("/__held/"), "the worker of an earlier run was kept: " + JSON.stringify(out.workersAfter));
    assert.ok(!text.includes("facilitator run"), "the lock's page was drawn");
    assert.deepEqual(out.after.locked, [], "the board's lock turned the window away");
    assert.ok(out.after.passes.includes(true), "no new pass was made at the ready");
    assert.equal(now.length, 1, "the new pass is the app's only one");
    assert.ok(!held.includes(now[0]), "the board kept the pass it had before the restart");
    assert.equal((await h.statusView(app)).state, "none");
    assert.equal((await lockFacts(info)).without, 401);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "lock-gated");
    removeFixture(info);
  }
});
