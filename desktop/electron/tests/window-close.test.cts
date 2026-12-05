// closing, hiding and quitting the board window on a real window, every risky way a person
// does it (the close map, W1 to W13): after each step the Mac's own list of the app's
// windows on the screen is read (helpers/onscreen-windows.swift), since a picture macOS
// leaves behind after a full-screen exit is a window of the app's process that no electron
// call reports. a close must leave nothing on the screen; a reopen must leave exactly the
// real window, at full alpha. the presses are the native actions sent to the key window
// (Menu.sendActionToFirstResponder): performClose: is what the red button, Command + W and
// Window > Close send, toggleFullScreen: is the green button, hide: is Command + H and
// terminate: is Command + Q and the Dock's Quit. a minimise in the middle of an exit is
// electron's minimize() (miniaturize:), since performMiniaturize: on a window that cannot
// be minimised plays the Mac's alert. each close is also timed in the main process: the
// window's visible, full screen, minimised and opacity every 4 ms, its full screen, show
// and hide events, and the moment hide() is called. every case but the small-window ones
// needs native full screen, which a background run never enters, so they are skipped there
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const http: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const fixtures: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");
const { removeFixture } = fixtures;

const owner = h.ownerProfileWatch();
const found: Record<string, any> = {};
const save = () => fs.writeFileSync(path.join(h.evidenceDir("window-close"), "results.json"), JSON.stringify(found, null, 2) + "\n");
after(() => {
  save();
  owner.check();
});

const hook = () => import(pathToFileURL(path.join(__dirname, "..", "measure", "hook.mjs")).href);
const READ_AFTER_MS = 700;      // macOS removes its exit picture right after the exit's last step
const SETTLE_MS = 3000;         // past the fix's 2 second backstop
const QUIT_MS = 12000;
const isWindow = l => l.kind === "window";
const bothFree = info => h.listenerPids(info.port).length === 0 && h.listenerPids(info.port + 1).length === 0;

// a fixture whose two ports are free: a run kept to a small range of ports (FACILITATOR_FIXTURE_PORTS)
// finds the last launches' ports still in TIME_WAIT, which a plain bind refuses for about 30 s
async function makeFixture() {
  const until = Date.now() + 120000;
  for (;;) {
    try {
      return fixtures.makeFixture();
    } catch (e) {
      if (!/no adjacent free loopback ports/.test(String(e.message)) || Date.now() > until) throw e;
      await h.sleep(5000);
    }
  }
}

// one case's steps, each a run that passes or fails with its reason
function caseOf(name) {
  const c = { name, runs: 0, passes: 0, failures: [] as string[], steps: [] as any[] };
  found[name] = c;
  return c;
}
function note(c, step) {
  c.steps.push(step);
  if (step.counted === false) return step;
  c.runs++;
  if (step.ok) c.passes++;
  else c.failures.push(`${step.label}: ${step.why}`);
  return step;
}
function done(c) {
  save();
  assert.deepEqual(c.failures, [], `${c.name}: ${c.passes} of ${c.runs} passed`);
}

// the real window's number in the Mac's list, as the test channel's window verb reads it
function realWindowNumber(app) {
  return h.within(app.evaluate(() =>
    Number((/^window:(\d+):/.exec(globalThis.facilitatorTest.boardWindow().getMediaSourceId()) || [])[1]) || null),
    5000, "the window's number");
}

const mute = app => h.muteBoard(app);
const startTimeline = (app, ms = SETTLE_MS) => h.startTimeline(app, ms);
const takeTimeline = app => h.takeTimeline(app);

// the Mac's list read against what should be there: nothing, or only the real window
function listedNothing(listed) {
  return listed.windows.length === 0 ? null : "the Mac lists a window of the app on the screen: " + JSON.stringify(listed.windows);
}
// in full screen macOS adds two see-through strips of its own at the top of the screen, the
// title bar it slides down under the pointer (alpha 0, about 33 points high, one on layer 26):
// they are told apart by their alpha and height, which a picture of the window never has
const titleBarStrip = w => w.alpha === 0 && w.h <= 40 && w.y <= 40;
function listedOnly(listed, number) {
  const w = listed.windows.filter(x => !titleBarStrip(x));
  if (w.length === 1 && w[0].number === number && w[0].alpha === 1) return null;
  return `the Mac should list only window ${number} at alpha 1, and lists ` + JSON.stringify(listed.windows);
}

// steps run in the main process, each at its `at` ms after the first step that ran:
// press (a native action, sent only while the window is the key window: the first press
// waits up to keyMs for it), minimize, hide-app (Command + H), terminate (Command + Q) and
// wait-visible (until the window reads as shown; it starts the clock). each step's time,
// whether it was sent and the window's facts then are returned
function inApp(app, steps, keyMs = 500) {
  return h.within(app.evaluate(async ({ Menu, app: a }, [list, keyWait]) => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const win = () => globalThis.facilitatorTest && globalThis.facilitatorTest.boardWindow();
    const facts = w => ({ visible: w.isVisible(), full: w.isFullScreen(), min: w.isMinimized(), opacity: w.getOpacity(),
                          key: w.isFocused() });
    const out = [];
    let t0 = null;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (t0 !== null && s.at) { const wait = t0 + s.at - Date.now(); if (wait > 0) await sleep(wait); }
      if (s.kind === "wait-visible") {
        const until = Date.now() + (s.timeoutMs || 30000);
        while (!(win() && win().isVisible()) && Date.now() < until) await sleep(2);
        const w = win();
        const seen = !!w && w.isVisible();
        t0 = Date.now();
        out.push({ kind: s.kind, t: t0, seen, ...(w ? facts(w) : {}) });
        if (!seen) break;
        continue;
      }
      const w = win();
      if (s.kind === "press") {
        if (t0 === null) {
          const until = Date.now() + keyWait;
          while (!w.isFocused() && Date.now() < until) await sleep(5);
        }
        const before = facts(w);
        const t = Date.now();
        if (!before.key) {
          out.push({ kind: s.kind, action: s.action, at: s.at || 0, t, sent: false, ...before });
          if (t0 === null) break;   // the first press never landed: the step is not delivered
          continue;
        }
        Menu.sendActionToFirstResponder(s.action);
        if (t0 === null) t0 = t;
        out.push({ kind: s.kind, action: s.action, at: s.at || 0, t, sent: true, ...before });
      } else if (s.kind === "minimize") {
        const before = facts(w);
        const t = Date.now();
        w.minimize();
        if (t0 === null) t0 = t;
        out.push({ kind: s.kind, at: s.at || 0, t, sent: true, ...before });
      } else if (s.kind === "hide-app") {
        const before = facts(w);
        const t = Date.now();
        Menu.sendActionToFirstResponder("hide:");
        if (t0 === null) t0 = t;
        out.push({ kind: s.kind, at: s.at || 0, t, sent: true, ...before });
      } else if (s.kind === "terminate") {
        const before = facts(w);
        const t = Date.now();
        // the answer goes before the quit, which ends the process that would give it
        setTimeout(() => Menu.sendActionToFirstResponder("terminate:"), 0);
        if (t0 === null) t0 = t;
        out.push({ kind: s.kind, at: s.at || 0, t, sent: true, ...before });
      }
    }
    return out;
  }, [steps, keyMs]), 60000, "steps in the app");
}

// launched with a fresh fixture, muted, the board usable, the real window's number read and
// the reader shown to see it while it is up (the control: a list that cannot be read, or
// reads empty for another reason, fails here and not as an empty list after a close)
async function launch(info, c, opts = {}) {
  const began = Date.now();
  const app = await h.launchApp(info, opts);
  await mute(app);
  const board = await h.boardPage(app, info.origin, 60000);
  await h.usable(info, "launch", began, 60000);
  const pid = app.process().pid;
  const number = await realWindowNumber(app);
  const ctx = { app, info, pid, number, board, c };
  await controlRead(ctx, "control after launch");
  return ctx;
}
async function controlRead(ctx, label) {
  const listed = h.windowsOnScreen(ctx.pid);
  const seen = listed.windows.some(w => w.number === ctx.number && w.alpha === 1);
  note(ctx.c, { label, counted: false, ok: seen, listed: listed.all, number: ctx.number });
  assert.ok(seen, `${label}: the Mac's list does not show the real window ${ctx.number} while it is up: ` +
            JSON.stringify(listed.all));
}

// the hook's reopen (open -g -a, the request a Dock click sends), with its two second
// check for a second instance left running in the background until `finish`
async function reopenStart(info) {
  const { reopen } = await hook();
  const since = h.logLines(info).length;
  const pending = reopen({ profile: info.env.FACILITATOR_APP_PROFILE, bundle: h.bundle() });
  pending.catch(() => {});
  return { since, pending };
}
async function reopenWait(ctx, wantFull) {
  const r = await reopenStart(ctx.info);
  const line = await h.waitForLog(ctx.info, l => isWindow(l) && l.event === "reopened", 8000, r.since);
  await r.pending;
  await settleFull(ctx, wantFull, r.since);
  return line;
}

// the window put in full screen or out of it, after any entry a reopen queued
async function settleFull(ctx, on, since) {
  const entered = await h.waitForLog(ctx.info, l => l.kind === "fullscreen" && l.entered === true, 2500, since)
    .catch(() => null);
  let f = await h.windowFacts(ctx.app);
  if (on && !f.fullScreen) await h.setFullScreen(ctx.app, ctx.info, true);
  if (!on && (f.fullScreen || entered)) await h.setFullScreen(ctx.app, ctx.info, false);
  f = await h.windowFacts(ctx.app);
  return f;
}

// a reopen judged: the window up, in the state wanted, and the list exactly the real window
async function reopenStep(ctx, label, wantFull) {
  await reopenWait(ctx, wantFull);
  await h.sleep(200);
  const facts = await h.windowFacts(ctx.app);
  const listed = h.windowsOnScreen(ctx.pid);
  const why = !facts.visible ? "the window is not up after the reopen"
    : facts.fullScreen !== wantFull ? `full screen is ${facts.fullScreen} after the reopen`
    : facts.opacity !== 1 ? `opacity ${facts.opacity} after the reopen`
    : listedOnly(listed, ctx.number);
  return note(ctx.c, { label, ok: !why, why, facts, listed: listed.all });
}

// a close: the steps sent in the app, the hidden line waited for, the list read 700 ms after
// it, the window's facts, the timeline and the window lines since the press
async function closeStep(ctx, label, steps, { counted = true } = {}) {
  const { app, info, pid } = ctx;
  const since = h.logLines(info).length;
  await startTimeline(app);
  const sent = await inApp(app, steps);
  const first = sent[0];
  let hidden = null;
  if (first && first.sent) {
    hidden = await h.waitForLog(info, l => isWindow(l) && l.event === "hidden", SETTLE_MS, since).catch(() => null);
  }
  await h.sleep(READ_AFTER_MS);
  const listed = h.windowsOnScreen(pid);
  const facts = await h.windowFacts(app);
  const timeline = await takeTimeline(app);
  const lines = h.logLines(info).slice(since).filter(l => isWindow(l) || l.kind === "fullscreen");
  const step: any = { label, counted, sent, hiddenAt: hidden ? hidden.ts : null, facts, listed: listed.all, timeline,
                      lines: lines.filter(l => l.event !== "test-command") };
  step.why = !first || !first.sent ? "not delivered: the window was not the key window"
    : !hidden ? "no hidden line within 3 s"
    : facts.visible ? "the window is still up"
    : facts.opacity !== 1 ? `hidden at opacity ${facts.opacity}`
    : lines.filter(l => l.event === "hidden").length !== 1 ? `${lines.filter(l => l.event === "hidden").length} hidden lines`
    : lines.some(l => l.event === "hide-from-full-screen-failed") ? "the backstop's error line"
    : listedNothing(listed);
  step.ok = !step.why;
  return note(ctx.c, step);
}

// a press during a slide, judged 3 s later: closed, with nothing on the screen. a window up
// again fails (a close the person sees undone), and is closed with a second press, kept in the
// record, so the next try starts from a known state
async function slideStep(ctx, label, steps) {
  const { app, info, pid } = ctx;
  const since = h.logLines(info).length;
  await startTimeline(app, SETTLE_MS + 500);
  const sent = await inApp(app, steps);
  const press = sent.find(s => s.kind === "press" && s.action === "performClose:");
  await h.sleep(SETTLE_MS);
  const listed = h.windowsOnScreen(pid);
  const facts = await h.windowFacts(app);
  const timeline = await takeTimeline(app);
  const lines = h.logLines(info).slice(since).filter(l => (isWindow(l) && l.event !== "test-command") || l.kind === "fullscreen");
  const step: any = { label, sent, facts, listed: listed.all, timeline, lines };
  if (!press || !press.sent) {
    step.why = "not delivered: the window was not the key window";
  } else if (!facts.visible) {
    step.outcome = "closed";
    step.why = facts.opacity !== 1 ? `hidden at opacity ${facts.opacity}` : listedNothing(listed);
  } else {
    step.outcome = "still up";
    step.why = "the window is up again after the close: " +
      (facts.opacity !== 1 ? `at opacity ${facts.opacity}` : (listedOnly(listed, ctx.number) || "exactly the real window"));
    const again = await closeStep(ctx, label + ", second press", [{ kind: "press", action: "performClose:" }],
                                  { counted: false });
    step.second = { ok: again.ok, why: again.why };
  }
  step.ok = !step.why;
  return note(ctx.c, step);
}

// back to the starting state after a step: the window up, in full screen or not
async function restore(ctx, wantFull) {
  const f = await h.windowFacts(ctx.app);
  if (!f.visible || f.minimized) {
    await reopenWait(ctx, wantFull);
  } else if (f.fullScreen !== wantFull) {
    await h.setFullScreen(ctx.app, ctx.info, wantFull);
  }
  await h.sleep(200);
}

// the last read before a quit, with the window closed: a picture left by any step stays
// until the app quits, so one read here catches a step whose own read came too early
async function lastRead(ctx) {
  const f = await h.windowFacts(ctx.app);
  if (f.visible) await closeStep(ctx, "the close before the last read", [{ kind: "press", action: "performClose:" }],
                                 { counted: false });
  await h.sleep(READ_AFTER_MS);
  const listed = h.windowsOnScreen(ctx.pid);
  const why = listedNothing(listed);
  return note(ctx.c, { label: "the last read before the quit", ok: !why, why, listed: listed.all });
}

async function withApp(name, run, opts: any = {}) {
  const c = caseOf(name);
  const info = await makeFixture();
  let ctx = null;
  try {
    if (opts.before) await opts.before(info);
    ctx = await launch(info, c, opts.launch || {});
    await run(ctx);
    await lastRead(ctx);
  } finally {
    await h.closeApp(ctx && ctx.app, info);
    h.copyEvidence(info, "window-close-" + name.split(":")[0]);
    removeFixture(info);
    save();
  }
  done(c);
}

const CLOSE = { kind: "press", action: "performClose:" };
const GREEN = { kind: "press", action: "toggleFullScreen:" };
const TEN = n => Array.from({ length: n }, (_, i) => i);
const twice = list => [...list, ...list];

test("W1: the red button from full screen, ten times: nothing left on the screen after each close, and each reopen is exactly the real window",
  { timeout: 300000, skip: h.FULL_SCREEN_SKIP }, () => withApp("W1", async ctx => {
    await h.setFullScreen(ctx.app, ctx.info, true);
    await controlRead(ctx, "control in full screen");
    const first = h.logLines(ctx.info).length;
    for (const n of TEN(10)) {
      await closeStep(ctx, `close ${n + 1}`, [CLOSE]);
      if (n < 9) await reopenStep(ctx, `reopen ${n + 1}`, true);
    }
    await h.sleep(SETTLE_MS);
    const lines = h.logLines(ctx.info).slice(first).filter(isWindow);
    const counts = { closed: lines.filter(l => l.event === "closed-from-full-screen").length,
                     hidden: lines.filter(l => l.event === "hidden").length,
                     failed: lines.filter(l => l.event === "hide-from-full-screen-failed").length };
    const why = counts.closed === 10 && counts.hidden === 10 && counts.failed === 0 ? null : JSON.stringify(counts);
    note(ctx.c, { label: "ten closes, ten hides, no backstop error", counted: false, ok: !why, why, counts });
  }));

test("W2: a second press during the app's own exit from full screen changes nothing",
  { timeout: 300000, skip: h.FULL_SCREEN_SKIP }, () => withApp("W2", async ctx => {
    await h.setFullScreen(ctx.app, ctx.info, true);
    for (const [i, d] of twice([50, 150, 300, 500, 800]).entries()) {
      const step = await closeStep(ctx, `close ${i + 1}, second press at ${d} ms`, [CLOSE, { ...CLOSE, at: d }]);
      step.closedLines = step.lines.filter(l => l.event === "closed-from-full-screen").length;
      if (step.ok && step.closedLines !== 1) {
        step.ok = false;
        step.why = `${step.closedLines} closed-from-full-screen lines`;
        ctx.c.passes--;
        ctx.c.failures.push(`${step.label}: ${step.why}`);
      }
      await restore(ctx, true);
    }
  }));

test("W3: a close during the person's own exit from full screen",
  { timeout: 300000, skip: h.FULL_SCREEN_SKIP }, () => withApp("W3", async ctx => {
    await h.setFullScreen(ctx.app, ctx.info, true);
    for (const [i, d] of twice([0, 50, 150, 300, 600]).entries()) {
      await slideStep(ctx, `try ${i + 1}, green then the red button at ${d} ms`, [GREEN, { ...CLOSE, at: d }]);
      await restore(ctx, true);
    }
  }));

test("W4: a close during the slide into full screen",
  { timeout: 300000, skip: h.FULL_SCREEN_SKIP }, () => withApp("W4", async ctx => {
    for (const [i, d] of twice([0, 50, 150, 300, 600]).entries()) {
      await slideStep(ctx, `try ${i + 1}, green then the red button at ${d} ms`, [GREEN, { ...CLOSE, at: d }]);
      await restore(ctx, false);
    }
  }));

test("W5: a close right after a Dock reopen into full screen",
  { timeout: 360000, skip: h.FULL_SCREEN_SKIP }, () => withApp("W5", async ctx => {
    await h.setFullScreen(ctx.app, ctx.info, true);
    for (const [i, d] of twice([0, 100, 250, 500, 900]).entries()) {
      const f = await h.windowFacts(ctx.app);
      if (f.visible) await closeStep(ctx, `try ${i + 1}, the close before the reopen`, [CLOSE]);
      // the press is timed from the moment the reopen puts the window up, in the app
      const since = h.logLines(ctx.info).length;
      await startTimeline(ctx.app, SETTLE_MS + 1500);
      const waiting = inApp(ctx.app, [{ kind: "wait-visible", timeoutMs: 8000 }, { ...CLOSE, at: d }]);
      const r = await reopenStart(ctx.info);
      const sent = await waiting;
      await r.pending;
      await h.sleep(SETTLE_MS);
      const listed = h.windowsOnScreen(ctx.pid);
      const facts = await h.windowFacts(ctx.app);
      const timeline = await takeTimeline(ctx.app);
      const lines = h.logLines(ctx.info).slice(since).filter(l => (isWindow(l) && l.event !== "test-command") || l.kind === "fullscreen");
      const press = sent.find(s => s.kind === "press");
      const step: any = { label: `try ${i + 1}, the red button ${d} ms after the reopen`, sent, facts, listed: listed.all,
                          timeline, lines };
      if (!sent[0] || !sent[0].seen) step.why = "the reopen never put the window up";
      else if (!press || !press.sent) step.why = "not delivered: the window was not the key window";
      else if (!facts.visible) { step.outcome = "closed"; step.why = facts.opacity !== 1 ? `opacity ${facts.opacity}` : listedNothing(listed); }
      else {
        step.outcome = "still up";
        step.why = "the window is up again after the close: " + (listedOnly(listed, ctx.number) || "exactly the real window");
        const again = await closeStep(ctx, step.label + ", second press", [CLOSE], { counted: false });
        step.second = { ok: again.ok, why: again.why };
      }
      step.ok = !step.why;
      note(ctx.c, step);
      await restore(ctx, true);
    }
  }));

test("W6: a Dock click during the app's own exit from full screen, and during the wait after it",
  { timeout: 360000, skip: h.FULL_SCREEN_SKIP }, () => withApp("W6", async ctx => {
    await h.setFullScreen(ctx.app, ctx.info, true);
    for (const [i, d] of twice([30, 100, 200, 400, 700]).entries()) {
      const since = h.logLines(ctx.info).length;
      await startTimeline(ctx.app, 6000);
      const sent = await inApp(ctx.app, [CLOSE]);
      const wait = sent[0].t + d - Date.now();
      if (wait > 0) await h.sleep(wait);
      const r = await reopenStart(ctx.info);
      await h.waitForLog(ctx.info, l => isWindow(l) && l.event === "reopened", 8000, r.since).catch(() => null);
      await r.pending;
      // back in full screen: electron queues the entry until macOS has ended the exit
      const back = await h.waitFor(() => h.windowFacts(ctx.app), f => f.visible && f.fullScreen && f.opacity === 1, 8000, 100)
        .catch(() => null);
      await h.sleep(300);
      const listed = h.windowsOnScreen(ctx.pid);
      const facts = await h.windowFacts(ctx.app);
      const timeline = await takeTimeline(ctx.app);
      const lines = h.logLines(ctx.info).slice(since).filter(l => (isWindow(l) && l.event !== "test-command") || l.kind === "fullscreen");
      const reopenedAt = lines.findIndex(l => l.event === "reopened");
      const hiddenAfter = reopenedAt >= 0 && lines.slice(reopenedAt).some(l => l.event === "hidden");
      const step: any = { label: `try ${i + 1}, the Dock click ${d} ms after the red button`, sent, facts, listed: listed.all,
                          timeline, lines, hiddenBeforeReopen: reopenedAt > 0 && lines.slice(0, reopenedAt).some(l => l.event === "hidden") };
      step.why = !sent[0].sent ? "not delivered: the window was not the key window"
        : reopenedAt < 0 ? "no reopened line"
        : !back ? `not back in full screen at opacity 1: ${JSON.stringify({ visible: facts.visible, full: facts.fullScreen, opacity: facts.opacity })}`
        : hiddenAfter ? "a hidden line after the reopen"
        : listedOnly(listed, ctx.number);
      step.ok = !step.why;
      note(ctx.c, step);
      // and then a clean close, as W1
      await closeStep(ctx, `try ${i + 1}, the clean close after`, [CLOSE]);
      await restore(ctx, true);
    }
  }));

// Command + H: the app hidden and shown again, in a small window, in full screen and in the
// middle of the app's own exit; once the Dock's reopen in place of the app's show
// the app back after Command + H: "click" is a click on its Dock icon, which unhides the app
// and makes it the active one (open -a on the test build, as the Dock asks; the hook's reopen is
// open -g, which leaves a hidden app hidden); "reopen" is the hook's reopen, the Dock's reopen
// request; "show" is app.show(), which unhides without making the app the active one
async function unhide(ctx, how) {
  if (how === "click") {
    const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
    const done = spawnSync("/usr/bin/open", ["-a", h.bundle()], { encoding: "utf8", timeout: 10000 });
    if (done.status !== 0) throw new Error("open -a failed: " + (done.stderr || "").trim());
    await h.sleep(1500);
  } else if (how === "reopen") {
    const r = await reopenStart(ctx.info);
    await h.sleep(1500);
    await r.pending;
  } else {
    await h.within(ctx.app.evaluate(({ app }) => app.show()), 5000, "app.show");
    await h.sleep(1500);
  }
}
test("W7: Command + H in a small window, in full screen and during the app's own exit",
  { timeout: 600000, skip: h.FULL_SCREEN_SKIP }, () => withApp("W7", async ctx => {
    // the way back is a click on the Dock icon, which makes the app the active one again;
    // app.show() alone leaves no key window, so no press would land. in full screen macOS
    // kept the app's full-screen window up on Command + H: the read then must list only the
    // real window, never a picture
    for (const [phase, full, count] of [["small window", false, 3], ["full screen", true, 10]] as const) {
      if (full) await h.setFullScreen(ctx.app, ctx.info, true);
      for (const n of TEN(count)) {
        await inApp(ctx.app, [{ kind: "hide-app" }]);
        await h.sleep(1200);
        let listed = h.windowsOnScreen(ctx.pid);
        const hiddenFacts = await h.windowFacts(ctx.app);
        let why = full && listed.windows.length ? listedOnly(listed, ctx.number) : listedNothing(listed);
        note(ctx.c, { label: `${phase} ${n + 1}, hidden`, ok: !why, why, facts: hiddenFacts, listed: listed.all,
                      keptUp: listed.windows.length > 0 });
        await unhide(ctx, "click");
        const facts = await h.windowFacts(ctx.app);
        listed = h.windowsOnScreen(ctx.pid);
        why = !facts.visible ? "not up after the app is shown" : facts.fullScreen !== full ? `full screen is ${facts.fullScreen}`
          : listedOnly(listed, ctx.number);
        note(ctx.c, { label: `${phase} ${n + 1}, shown again`, ok: !why, why, facts, listed: listed.all });
        const closed = await closeStep(ctx, `${phase} ${n + 1}, the close after`, [CLOSE]);
        if (closed.ok) await reopenStep(ctx, `${phase} ${n + 1}, the reopen after`, full);
        else await restore(ctx, full);
      }
    }
    for (const [i, d] of twice([50, 200, 400, 700, 1000]).entries()) {
      const byDock = i === 0;
      const since = h.logLines(ctx.info).length;
      await startTimeline(ctx.app, SETTLE_MS + 500);
      const sent = await inApp(ctx.app, [CLOSE, { kind: "hide-app", at: d }]);
      await h.sleep(SETTLE_MS);
      let listed = h.windowsOnScreen(ctx.pid);
      const timeline = await takeTimeline(ctx.app);
      let why = !sent[0].sent ? "not delivered: the window was not the key window" : listedNothing(listed);
      note(ctx.c, { label: `exit ${i + 1}, Command + H at ${d} ms, hidden`, ok: !why, why, sent, listed: listed.all, timeline,
                    lines: h.logLines(ctx.info).slice(since).filter(l => (isWindow(l) && l.event !== "test-command") || l.kind === "fullscreen") });
      await unhide(ctx, byDock ? "reopen" : "show");
      const facts = await h.windowFacts(ctx.app);
      listed = h.windowsOnScreen(ctx.pid);
      why = facts.visible ? (facts.opacity !== 1 ? `up at opacity ${facts.opacity}` : listedOnly(listed, ctx.number))
        : listedNothing(listed);
      note(ctx.c, { label: `exit ${i + 1}, ${byDock ? "the Dock's reopen" : "the app shown"} after, ${facts.visible ? "up" : "closed"}`,
                    ok: !why, why, facts, listed: listed.all });
      if (facts.visible) await closeStep(ctx, `exit ${i + 1}, the clean close after`, [CLOSE]);
      await restore(ctx, true);
    }
  }));

test("W8: minimise in a small window, and during the app's own exit from full screen",
  { timeout: 480000, skip: h.FULL_SCREEN_SKIP }, () => withApp("W8", async ctx => {
    for (const n of TEN(3)) {
      // a small window can be minimised, so the native action plays no alert
      const sent = await inApp(ctx.app, [{ kind: "press", action: "performMiniaturize:" }]);
      await h.waitFor(() => h.windowFacts(ctx.app), f => f.minimized, 5000, 100).catch(() => null);
      await h.sleep(300);
      const listed = h.windowsOnScreen(ctx.pid);
      const why = !sent[0].sent ? "not delivered: the window was not the key window" : listedNothing(listed);
      note(ctx.c, { label: `small window ${n + 1}, minimised`, ok: !why, why, sent, listed: listed.all });
      await reopenStep(ctx, `small window ${n + 1}, the Dock's reopen`, false);
    }
    await h.setFullScreen(ctx.app, ctx.info, true);
    for (const [i, d] of twice([50, 200, 400, 700, 1000]).entries()) {
      const since = h.logLines(ctx.info).length;
      await startTimeline(ctx.app, SETTLE_MS + 500);
      const sent = await inApp(ctx.app, [CLOSE, { kind: "minimize", at: d }]);
      await h.sleep(SETTLE_MS);
      const listed = h.windowsOnScreen(ctx.pid);
      const timeline = await takeTimeline(ctx.app);
      const why = !sent[0].sent ? "not delivered: the window was not the key window" : listedNothing(listed);
      note(ctx.c, { label: `exit ${i + 1}, minimise at ${d} ms`, ok: !why, why, sent, listed: listed.all, timeline,
                    lines: h.logLines(ctx.info).slice(since).filter(l => (isWindow(l) && l.event !== "test-command") || l.kind === "fullscreen") });
      await reopenWait(ctx, true);
      await h.sleep(300);
      const facts = await h.windowFacts(ctx.app);
      const shown = h.windowsOnScreen(ctx.pid);
      const back = !facts.visible || facts.minimized ? "not back after the Dock's reopen" : listedOnly(shown, ctx.number);
      note(ctx.c, { label: `exit ${i + 1}, the Dock's reopen after`, ok: !back, why: back, facts, listed: shown.all });
      if (facts.visible) await closeStep(ctx, `exit ${i + 1}, the clean close after`, [CLOSE]);
      await restore(ctx, true);
    }
  }));

// one quit, from full screen: the process must end within 12 s with both of the fixture's
// ports free; the list is read every 100 ms until it ends
async function quitRun(c, label, how, opts: any = {}) {
  const info = await makeFixture();
  let ctx = null;
  try {
    ctx = await launch(info, c, opts);
    await h.setFullScreen(ctx.app, info, true);
    const proc = ctx.app.process();
    const exited = new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal, at: Date.now() })));
    const t = Date.now();
    let sent = null;
    await how(ctx).then(v => { sent = v; }, e => { sent = { error: String(e.message || e) }; });
    const reads = [];
    let end = null;
    while (!end && Date.now() - t < QUIT_MS + 3000) {
      end = await h.orNull(exited, 100);
      if (!end) reads.push({ t: Date.now() - t, windows: h.windowsOnScreen(ctx.pid).windows });
    }
    const freed = end ? await h.waitFor(() => bothFree(info), ok => ok, 5000, 50).then(() => true, () => false) : false;
    const after = end ? h.windowsOnScreen(ctx.pid).all : null;
    const lastBefore = reads.length ? reads[reads.length - 1] : null;
    const step: any = { label, sent, exitMs: end ? end.at - t : null, exit: end, freed, lastBefore, after,
                        reads: reads.filter((r, i) => i === 0 || JSON.stringify(r.windows) !== JSON.stringify(reads[i - 1].windows)) };
    step.why = !end ? `the process did not end within ${QUIT_MS + 3000} ms`
      : step.exitMs > QUIT_MS ? `ended after ${step.exitMs} ms`
      : !freed ? "the fixture's ports are still held"
      : after.length ? "the Mac still lists a window of the ended process: " + JSON.stringify(after)
      : null;
    step.ok = !step.why;
    note(c, step);
    if (end) ctx.app = null;
  } finally {
    await h.closeApp(ctx && ctx.app, info);
    h.copyEvidence(info, "window-close-W9");
    removeFixture(info);
    save();
  }
}
test("W9: Command + Q, the Dock's Quit and the menu bar item's Quit, from full screen and during the app's own exit",
  { timeout: 900000, skip: h.FULL_SCREEN_SKIP }, async () => {
    const c = caseOf("W9");
    const { command } = await hook();
    for (const n of TEN(3)) {
      await quitRun(c, `Command + Q from full screen ${n + 1}`,
                    ctx => command(ctx.info.env.FACILITATOR_APP_PROFILE, { do: "quit-menu" }));
    }
    for (const [i, d] of [100, 300, 600, 100].entries()) {
      await quitRun(c, `Command + Q ${d} ms into the app's own exit (${i + 1})`,
                    ctx => inApp(ctx.app, [CLOSE, { kind: "terminate", at: d }]));
    }
    for (const n of TEN(3)) {
      await quitRun(c, `the menu bar item's Quit from full screen ${n + 1}`,
                    ctx => command(ctx.info.env.FACILITATOR_APP_PROFILE, { do: "tray", click: "tray-quit" }, 3000),
                    { env: { FACILITATOR_APP_TRAY: "menu" } });
    }
    done(c);
  });

test("W10: the red button in a small window, three times", { timeout: 180000 }, () => withApp("W10", async ctx => {
  for (const n of TEN(3)) {
    await closeStep(ctx, `close ${n + 1}`, [CLOSE]);
    await reopenStep(ctx, `reopen ${n + 1}`, false);
  }
}));

// a launch whose close comes as the window is first shown: the press runs in the app from the
// launch on, timed from the window's first showing
async function startClose(c, label, d, opts: any = {}) {
  const info = await makeFixture();
  let app = null;
  let ctx = null;
  try {
    if (opts.state) {
      fs.mkdirSync(info.env.FACILITATOR_APP_PROFILE, { recursive: true });
      fs.writeFileSync(path.join(info.env.FACILITATOR_APP_PROFILE, "window-state.json"), JSON.stringify(opts.state) + "\n");
    }
    if (opts.before) await opts.before(info);
    const began = Date.now();
    app = await h.launchApp(info, opts.launch || {});
    const pressing = inApp(app, [{ kind: "wait-visible", timeoutMs: 30000 }, { ...CLOSE, at: d }], 1000);
    mute(app).catch(() => {});
    const sent = await pressing;
    await h.sleep(SETTLE_MS);
    const pid = app.process().pid;
    const origin = opts.origin ? await opts.origin(info) : info.origin;
    await h.boardPage(app, origin, 60000);
    const usable = await h.usable(info, "launch", began, 60000).catch(() => null);
    const number = await realWindowNumber(app);
    ctx = { app, info, pid, number, c };
    const listed = h.windowsOnScreen(pid);
    const facts = await h.windowFacts(app);
    const lines = h.logLines(info).filter(l => (isWindow(l) && l.event !== "test-command") || l.kind === "fullscreen" ||
                                               l.kind === "usable");
    const shown = lines.find(l => l.event === "shown");
    const press = sent.find(s => s.kind === "press");
    const step: any = { label, sent, facts, listed: listed.all, lines, usable: !!usable };
    if (!sent[0] || !sent[0].seen) step.why = "the window was never shown";
    else if (!press || !press.sent) step.why = "not delivered: the window was not the key window";
    else if (!facts.visible) { step.outcome = "closed"; step.why = listedNothing(listed); }
    else {
      step.outcome = "still up";
      step.why = "the window is up again after the close: " + (listedOnly(listed, number) || "exactly the real window");
      const again = await closeStep(ctx, label + ", second press", [CLOSE], { counted: false });
      step.second = { ok: again.ok, why: again.why };
    }
    if (!step.why && !usable) step.why = "the board never became usable";
    step.ok = !step.why;
    step.shownFullScreen = shown ? shown.full_screen : null;
    note(c, step);
    await reopenStep(ctx, label + ", the reopen after", !!(opts.state && opts.state.fullScreen) && facts.visible === false &&
                     lines.some(l => l.event === "closed-from-full-screen"));
    await lastRead(ctx);
  } finally {
    await h.closeApp(app, info);
    if (opts.after) await opts.after();
    h.copyEvidence(info, "window-close-" + label.split(" ")[0]);
    removeFixture(info);
    save();
  }
}
test("W11: a close while the board starts, and while a launch restores full screen",
  { timeout: 600000, skip: h.FULL_SCREEN_SKIP }, async () => {
    const c = caseOf("W11");
    for (const n of TEN(2)) await startClose(c, `W11 starting ${n + 1}, the red button as the window shows`, 0);
    const state = { bounds: { x: 120, y: 80, width: 1180, height: 760 }, fullScreen: true };
    for (const d of [0, 200, 500]) {
      await startClose(c, `W11 restoring full screen, the red button ${d} ms after the window shows`, d,
                       { state });
    }
    done(c);
  });

test("W12: a close while the board moves to another port", { timeout: 240000 }, async () => {
  const c = caseOf("W12");
  const foreign = http.createServer((req, res) => { res.writeHead(404); res.end("not a board"); });
  const closeForeign = () => new Promise<void>(resolve => {
    foreign.closeAllConnections();
    foreign.close(() => resolve());
    setTimeout(resolve, 2000);
  });
  await startClose(c, "W12 moving, the red button as the window shows", 0, {
    launch: { omit: ["FACILITATOR_APP_PORT"] },
    before: info => new Promise<void>((resolve, reject) => { foreign.once("error", reject); foreign.listen(info.port, "127.0.0.1", resolve); }),
    origin: async info => {
      const moved = await h.waitForLog(info, l => l.kind === "moved" && l.src === "guard", 30000);
      await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 40000);
      return `http://127.0.0.1:${moved.to}`;
    },
    // the foreign listener holds the fixture's port: it goes before the fixture is removed
    after: closeForeign,
  });
  done(c);
});

// the detector check: what v0.5.319 did, done to the window directly (a hide inside the
// leave-full-screen event), ten times. it shows whether these runs bring macOS's race out at
// all; a picture it leaves stays until the app quits, so each read counts only new numbers
test("W13: the detector check, a hide inside leave-full-screen as v0.5.319 did, ten times",
  { timeout: 300000, skip: h.FULL_SCREEN_SKIP }, async () => {
    const c = caseOf("W13");
    const info = await makeFixture();
    let ctx = null;
    try {
      ctx = await launch(info, c);
      const pictures = new Set<number>();
      for (const n of TEN(10)) {
        await h.setFullScreen(ctx.app, info, true);
        await startTimeline(ctx.app);
        await h.within(ctx.app.evaluate(() => {
          const w = globalThis.facilitatorTest.boardWindow();
          w.once("leave-full-screen", () => w.hide());
          w.setFullScreen(false);
        }), 5000, "the old close");
        await h.waitFor(() => h.windowFacts(ctx.app), f => !f.visible, 5000, 20).catch(() => null);
        await h.sleep(READ_AFTER_MS);
        const listed = h.windowsOnScreen(ctx.pid);
        const timeline = await takeTimeline(ctx.app);
        const fresh = listed.windows.filter(w => w.number !== ctx.number && !pictures.has(w.number) && !titleBarStrip(w));
        for (const w of fresh) pictures.add(w.number);
        // counted as a detection, not as a failure of the app
        note(c, { label: `old close ${n + 1}`, counted: false, ok: true, stranded: fresh, listed: listed.all, timeline });
        await h.within(ctx.app.evaluate(() => globalThis.facilitatorTest.boardWindow().show()), 5000, "show");
        await h.waitFor(() => h.windowFacts(ctx.app), f => f.visible, 5000, 50);
        await h.sleep(300);
      }
      const final = h.windowsOnScreen(ctx.pid);
      c["detected"] = { closes: 10, stranded: [...pictures], closesThatStranded: c.steps.filter(s => s.stranded && s.stranded.length).length,
                        final: final.all };
      save();
    } finally {
      if (ctx) await h.within(ctx.app.evaluate(() => globalThis.facilitatorTest.boardWindow().setFullScreen(false)), 5000)
        .catch(() => {});
      await h.closeApp(ctx && ctx.app, info);
      h.copyEvidence(info, "window-close-W13");
      removeFixture(info);
      save();
    }
  });
