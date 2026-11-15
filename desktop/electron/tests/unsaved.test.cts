// the page's own "Leave site?" for unsaved file work (app/index.html, its
// beforeunload; src/leave-question.js), on the fixture's alpha lane, which carries
// the file navigator. words typed into its editor with the driver's keys give the
// page the user activation chromium wants before it honours beforeunload. the test
// channel answers the question, which a test run never shows: a reload kept and one
// let go; a quit kept with the app, the guard, the board and an idle shell all still
// running; a quit let go, which frees both ports; and a SIGTERM, which leaves the page
// without asking. each question is one leave line in the app log, with no word of
// the file
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const hooked: import("./helpers/hooked.cts").Api = require("./helpers/hooked.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("unsaved"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const APP_QUIT_WAIT_MS = 12000;   // root S3: APP_QUIT_WAIT
const WORDS = "Unsaved words for the leave test";
const pageValue = (board?, fn?, arg?) => h.within(board.evaluate(fn, arg), 5000, "a page read");
const leaveState = info => hooked.command(info, { do: "leave" });
const answer = (info?, a?) => hooked.command(info, { do: "leave", answer: a });

function processes() {
  const got = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return (got.stdout || "").split("\n").map(line => /^\s*(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), args: m[2] }));
}
const serverPids = info => processes().filter(p => p.args.endsWith(" " + path.join(info.board, "app", "server.py")))
  .map(p => p.pid);
const guardPids = info => processes()
  .filter(p => p.args.includes("board_guard.py") && p.args.includes("--checkout " + info.board + " ")).map(p => p.pid);
const bothFree = info => h.listenerPids(info.port).length === 0 && h.listenerPids(info.port + 1).length === 0;

function exited(proc?, timeoutMs?) {
  if (proc.exitCode !== null || proc.signalCode !== null)
    return Promise.resolve({ code: proc.exitCode, signal: proc.signalCode });
  return h.orNull(new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal }))), timeoutMs);
}

// the driver hears of the page's beforeunload too, and would answer it after the app
// already has; a listener of the test's own keeps it from answering, and notes that
// the page asked
async function launch(info?) {
  const began = Date.now();
  const app = await h.launchApp(info);
  const board = await h.boardPage(app, info.origin, 60000);
  const dialogs: any[] = [];
  board.on("dialog", dialog => dialogs.push(dialog.type()));
  await h.usable(info, "launch", began, 60000);
  return { app, board, dialogs };
}

// notes.md open in alpha's file navigator, and words typed at its end with the
// driver's keys: unsaved work, and the user activation the question needs
async function typeUnsaved(board?, words?) {
  await board.evaluate(() => setTab("alpha"));
  const box = await h.waitFor(() => pageValue(board, () => FILENAV_MOUNTS.alpha && FILENAV_MOUNTS.alpha.box), b => !!b, 15000);
  const editing = () => pageValue(board, where => !!document.querySelector("#" + where + ".editing .cm-content"), box);
  if (!(await editing())) {
    const row = board.locator("#" + box + " .fnavrow", { hasText: "notes.md" }).first();
    await row.waitFor({ timeout: 15000 });
    await row.dblclick();
    await h.waitFor(editing, ok => ok, 15000);
  }
  await board.locator("#" + box + " .cm-content").click();
  await board.keyboard.press("Meta+ArrowDown");
  await board.keyboard.type(words);
  const unsaved = await h.waitFor(() => pageValue(board, () => !!fileNavView && !!fileNavOpen &&
    fileNavView.state.sliceDoc() !== fileNavClean), ok => ok, 5000);
  return { box, unsaved };
}

const editorText = board => pageValue(board, () => (fileNavView && fileNavOpen ? fileNavView.state.sliceDoc() : null));
const leaveLines = (info, since = 0) => h.logLines(info).slice(since).filter(l => l.kind === "leave");

test("a reload with unsaved file work: Cancel keeps the page and its words, Leave reloads", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.reload = {});
  try {
    const run = await launch(info);
    app = run.app;
    const board = run.board;
    const problems = h.watchProblems(board);
    out.typed = await typeUnsaved(board, WORDS);
    const url = board.url();

    // stay
    let since = h.logLines(info).length;
    await answer(info, "stay");
    const before = (await leaveState(info)).count;
    await hooked.command(info, { do: "reload" });
    const asked = await h.waitFor(() => leaveState(info), s => s.count > before, 10000);
    await h.sleep(2000);
    const text = await editorText(board);
    out.stay = { asked, url: board.url(), kept: !!text && text.includes(WORDS),
                 loadFailed: h.logLines(info).slice(since).filter(l => l.event === "load-failed"),
                 status: await h.statusView(app), lines: leaveLines(info, since), driverSaw: [...run.dialogs] };
    assert.deepEqual(out.stay.driverSaw, ["beforeunload"], "the page did not ask");
    assert.equal(asked.last.answer, "stay");
    assert.equal(asked.last.why, "reload");
    assert.equal(out.stay.url, url, "the page moved");
    assert.equal(out.stay.kept, true, "the editor lost its words");
    assert.deepEqual(out.stay.loadFailed, [], "a refused reload reached the load-failure path");
    assert.equal(out.stay.status.state, "none", "the status view came up");
    assert.equal(out.stay.lines.length, 1);
    assert.deepEqual(Object.keys(out.stay.lines[0]).sort(), ["answer", "kind", "level", "src", "ts", "why"]);

    // View > Board, the app's own load of the board's address, kept the same way
    since = h.logLines(info).length;
    await answer(info, "stay");
    const count = (await leaveState(info)).count;
    await h.within(app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("board").click()), 5000);
    const navigated = await h.waitFor(() => leaveState(info), s => s.count > count, 10000);
    await h.sleep(1500);
    out.board = { asked: navigated.last, url: board.url(), text: await editorText(board),
                  loadFailed: h.logLines(info).slice(since).filter(l => l.event === "load-failed"),
                  status: await h.statusView(app) };
    assert.equal(navigated.last.why, "navigate");
    assert.equal(out.board.url, url);
    assert.ok(out.board.text && out.board.text.includes(WORDS));
    assert.deepEqual(out.board.loadFailed, []);
    assert.equal(out.board.status.state, "none");

    // leave
    since = h.logLines(info).length;
    const t = Date.now();
    await answer(info, "leave");
    await hooked.command(info, { do: "reload" });
    const reloaded = await h.usable(info, "reload", t, 30000);
    out.leave = { reloaded, lines: leaveLines(info, since), text: await editorText(board).catch(() => null) };
    assert.equal(out.leave.lines.length, 1);
    assert.equal(out.leave.lines[0].answer, "leave");
    assert.ok(!out.leave.text || !out.leave.text.includes(WORDS), "the reload kept the unsaved words");
    const file = fs.readFileSync(path.join(info.fixture, "lanes", "alpha", "alpha-internal", "notes.md"), "utf8");
    assert.ok(!file.includes(WORDS), "the words were saved");
    // no word of the file in the app's log
    const logText = h.logLines(info).map(l => JSON.stringify(l)).join("\n");
    assert.ok(!logText.includes("Unsaved words") && !logText.includes("Fixture notes"), "the log carries the file's words");
    out.problems = problems;
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "unsaved-reload");
    removeFixture(info);
  }
});

test("a quit with unsaved file work: Cancel keeps everything running, Leave quits and frees both ports",
  { timeout: 240000 }, async () => {
    const info = makeFixture();
    fs.writeFileSync(path.join(info.env.HOME, ".zshrc"), "");
    let app;
    const out: any = (found.quit = {});
    try {
      const run = await launch(info);
      app = run.app;
      const board = run.board;
      const appPid = app.process().pid;
      // one idle shell in the terminal panel, which the kept quit must leave alone
      await hooked.command(info, { do: "terminal", op: "open" });
      const st = await h.waitFor(() => hooked.command(info, { do: "terminal", op: "state" }),
                                 s => s.visible && s.sessions.length === 1, 20000);
      const shellPid = st.sessions[0].pid;
      await hooked.command(info, { do: "terminal", op: "hide" });
      await typeUnsaved(board, WORDS);
      const server = h.listenerPids(info.port)[0];
      const guard = await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000);

      // stay
      let since = h.logLines(info).length;
      await answer(info, "stay");
      await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
      const kept = await h.waitForLog(info, l => l.kind === "quit" && l.stage === "kept", 15000, since);
      await h.sleep(3000);
      out.stay = { kept, lines: leaveLines(info, since), appAlive: h.alive(appPid), guardAlive: h.alive(guard),
                   guardPid: await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000),
                   server, listener: h.listenerPids(info.port), bridge: h.listenerPids(info.port + 1),
                   shellAlive: h.alive(shellPid), text: await editorText(board),
                   sessions: (await hooked.command(info, { do: "terminal", op: "state" })).sessions.length };
      assert.equal(kept.why, "unsaved");
      assert.equal(out.stay.lines.length, 1);
      assert.equal(out.stay.lines[0].why, "quit");
      assert.equal(out.stay.lines[0].answer, "stay");
      assert.equal(out.stay.appAlive, true);
      assert.equal(out.stay.guardAlive, true);
      assert.equal(out.stay.guardPid, guard, "the guard was replaced");
      assert.deepEqual(out.stay.listener, [server], "the board was touched");
      assert.deepEqual(out.stay.bridge, [server]);
      assert.equal(out.stay.shellAlive, true, "the shell was ended");
      assert.equal(out.stay.sessions, 1);
      assert.ok(out.stay.text && out.stay.text.includes(WORDS), "the editor lost its words");

      // leave
      since = h.logLines(info).length;
      await answer(info, "leave");
      const t = Date.now();
      const freed = h.waitFor(() => bothFree(info), ok => ok, APP_QUIT_WAIT_MS + 5000, 50).then(() => Date.now() - t);
      await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
      const exit = await exited(app.process(), 20000);
      app = null;
      out.leave = { exit, freeMs: await freed, lines: leaveLines(info, since), servers: serverPids(info),
                    guards: guardPids(info), shellAlive: h.alive(shellPid), appAlive: h.alive(appPid) };
      assert.ok(exit, "the app did not exit");
      assert.equal(out.leave.lines.length, 1);
      assert.equal(out.leave.lines[0].answer, "leave");
      assert.ok(out.leave.freeMs <= APP_QUIT_WAIT_MS, `ports free after ${out.leave.freeMs} ms`);
      assert.deepEqual(out.leave.servers, []);
      assert.deepEqual(out.leave.guards, []);
      assert.equal(out.leave.shellAlive, false);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "unsaved-quit");
      removeFixture(info);
    }
  });

test("a SIGTERM with unsaved file work leaves the page without asking", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.signal = {});
  try {
    const run = await launch(info);
    app = run.app;
    await typeUnsaved(run.board, WORDS);
    const appPid = app.process().pid;
    const since = h.logLines(info).length;
    const t = Date.now();
    const freed = h.waitFor(() => bothFree(info), ok => ok, APP_QUIT_WAIT_MS + 5000, 50).then(() => Date.now() - t);
    process.kill(appPid, "SIGTERM");
    const exit = await exited(app.process(), 20000);
    app = null;
    out.exit = exit;
    out.freeMs = await freed;
    out.lines = leaveLines(info, since);
    out.quit = h.logLines(info).slice(since).filter(l => l.kind === "quit");
    assert.ok(exit, "the app did not exit");
    assert.ok(out.freeMs <= APP_QUIT_WAIT_MS);
    assert.equal(out.lines.length, 1);
    assert.deepEqual([out.lines[0].answer, out.lines[0].why, out.lines[0].asked], ["leave", "quit", false]);
    assert.ok(out.quit.some(l => l.stage === "signal"));
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "unsaved-signal");
    removeFixture(info);
  }
});
