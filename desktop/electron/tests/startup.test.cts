// steps 4.2 and 4.3: the board folder and the guard (root S2, S3, S6), and the
// window's title and its restored size (root S7)
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
after(() => project.check());

test("launched against a fixture, the app starts the fixture's server and shows the board", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    const line = await h.usable(info, "launch", began, 60000);
    assert.ok(line.ms > 0 && line.epoch_ms >= began);
    const ready = h.logLines(info).find(l => l.kind === "ready" && l.src === "guard");
    assert.equal(ready.mode, "owned");
    const pids = h.listenerPids(info.port);
    assert.equal(pids.length, 1);
    assert.deepEqual(h.listenerPids(info.port + 1), pids, "one pid on both sockets");
    assert.equal(await board.evaluate(() => document.body.classList.contains("layout-ready")), true);
    assert.equal((await h.statusView(app)).state, "none", "the status view is gone once the board is usable");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "4.2-start");
    removeFixture(info);
  }
});

test("a fixture missing data/.venv shows S2's sentence and starts nothing", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    fs.unlinkSync(path.join(info.board, "data", ".venv"));
    app = await h.launchApp(info);
    const view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 20000);
    assert.equal(view.text, `The board folder ${info.board} has no data/.venv/bin/python3.`);
    assert.deepEqual(h.listenerPids(info.port), []);
    assert.equal(await app.evaluate(() => globalThis.facilitatorTest.guardPid()), null);
    await h.capture(app, path.join(h.evidenceDir("4.2-missing-venv"), "status-error.png"), true);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "4.2-missing-venv");
    removeFixture(info);
  }
});

test("a refusal after the board has loaded shows over it, without a reload", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  let holder;
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    await h.within(board.evaluate(() => { window.__loadedOnce = 1; }), 5000);
    const [server] = h.listenerPids(info.port);
    assert.ok(server);
    process.kill(server, "SIGTERM");
    await h.waitFor(() => h.listenerPids(info.port).length === 0 && h.listenerPids(info.port + 1).length === 0,
                    ok => ok, 15000);
    holder = await h.holdPort(info.port);
    const refused = await h.waitForLog(info, l => l.kind === "refused" && l.reason === "port-foreign", 60000);
    assert.ok(refused);
    const view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 20000);
    assert.equal(view.text, `Another program is using port ${info.port}, so the board cannot run there.`);
    assert.equal(await h.within(board.evaluate(() => window.__loadedOnce), 5000), 1, "the board was reloaded");
    await h.capture(app, path.join(h.evidenceDir("4.2-refused-over-board"), "status-over-board.png"), true);
  } finally {
    await h.closeApp(app, info);
    if (holder) await holder.close();
    h.copyEvidence(info, "4.2-refused-over-board");
    removeFixture(info);
  }
});

test("the window takes the board's title, and a relaunch restores a changed size", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    let began = Date.now();
    app = await h.launchApp(info);
    await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const title = await h.waitFor(() => app.evaluate(() => globalThis.facilitatorTest.boardWindow().getTitle()),
                                  t => t === "Fixture board", 10000);
    assert.equal(title, "Fixture board");
    const set = await app.evaluate(() => {
      const w = globalThis.facilitatorTest.boardWindow();
      const b = w.getBounds();
      // only across: on a laptop the floor's height is the whole work area
      w.setBounds({ x: b.x + 10, y: b.y, width: 1180, height: b.height });
      return w.getBounds();
    });
    await h.closeApp(app, null);
    app = null;
    began = Date.now();
    app = await h.launchApp(info);
    await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const restored = await app.evaluate(() => globalThis.facilitatorTest.boardWindow().getBounds());
    assert.deepEqual(restored, set);
    const shown = h.logLines(info).filter(l => l.kind === "window" && l.event === "shown");
    assert.equal(shown[shown.length - 1].restored, true);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "4.3-window");
    removeFixture(info);
  }
});
