// The first pull of the phone's card list from the left edge is as smooth as the
// ones after it. On a board the size of the person's (2,430 cards, about 1,440 of
// them in the lane on show, a fifth of those in doing), in a phone-sized page with the processor four times
// slower and a finger's pace of 15 steps of 16 ms, the page has drawn the shut list
// once it was still, so a pull finds the rows, their far marks and the fit in
// place: no frame runs 50 ms or longer, from the finger's first touch to a second
// and a half after, on the first pull or on the ones after it, and the list that
// comes out holds exactly what the reading holds. A project picked just before a
// pull is the same: the shut list is drawn again for it soon after the pick, and
// the pull that follows runs as smoothly.
//
// It launches no browser: it connects to the test Chrome already running with a
// remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 by default), makes
// a browser context of its own, opens the page as a background target it never
// brings forward, silences it before its scripts run, closes its own page and
// context and leaves the browser standing. The board is invented in a temp folder.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync }: typeof import("node:fs") = require("node:fs");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { boardState, startBoard }: import("./phone-board-fixture.cts").Api = require("./phone-board-fixture.cts");

const ROOT = path.resolve(__dirname, "..");
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const PHONE = { width: 375, height: 812, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const CARDS = 2430;          // about 1,460 of them in the lane on show, as on the person's board
const CPU_SLOWDOWN = 4;      // the processor of a phone against this machine's
const LONG_FRAME_MS = 50;    // a frame or a gap this long is a stutter the finger sees
const WATCH_MS = 1500;       // from the first touch to this long after
const PAGE_FILES = ["m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "card-markdown.js", "card-tokens.css",
                    "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js", "index.html", "page.html"];

type Page = import("puppeteer-core").Page;
let browser: import("puppeteer-core").Browser;
let context: import("puppeteer-core").BrowserContext;
let board: PhoneBoardFixtureServer;
let outer = "";
const settle = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// a page that makes no sound: its media play nothing and nothing it builds in the
// audio graph reaches the speakers, hung on the page before its own scripts run
function silence() {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  const connect: (this: AudioNode, ...args: unknown[]) => unknown = AudioNode.prototype.connect as never;
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    return args[0] instanceof AudioDestinationNode ? args[0] : connect.apply(this, args);
  } as never;
}

// the page's own frames and long animation frames, kept while a pull is watched
function record() {
  const rec = { watching: false, frames: [] as number[], loaf: [] as { start: number; dur: number }[], mark: 0, supported: false };
  (window as any).__rec = rec;
  const tick = (t: number) => {
    if (rec.watching) rec.frames.push(t);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  rec.supported = PerformanceObserver.supportedEntryTypes.includes("long-animation-frame");
  if (rec.supported) {
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) rec.loaf.push({ start: entry.startTime, dur: entry.duration });
    }).observe({ type: "long-animation-frame", buffered: true });
  }
}

before(async () => {
  outer = mkdtempSync(path.join(tmpdir(), "facilitator-first-pull-"));
  const app = path.join(outer, "app");
  mkdirSync(path.join(app, "assets"), { recursive: true });
  for (const name of PAGE_FILES) copyFileSync(path.join(ROOT, name), path.join(app, name));
  for (const name of readdirSync(path.join(ROOT, "assets"))) copyFileSync(path.join(ROOT, "assets", name), path.join(app, "assets", name));
  // the font sheets the page asks for, where this checkout keeps them
  if (existsSync(path.join(ROOT, "fonts"))) cpSync(path.join(ROOT, "fonts"), path.join(app, "fonts"), { recursive: true });
  board = await startBoard(outer, { state: boardState({ cards: CARDS, dir: outer }) });
  browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null, protocolTimeout: 60000 });
  context = await browser.createBrowserContext();
});

after(async () => {
  // only the context this file made is closed, and the browser is let go of, never closed
  if (context) await context.close().catch(() => {});
  if (browser) await browser.disconnect();
  if (board) await board.stop();
  if (outer) rmSync(outer, { recursive: true, force: true });
});

// a background target of this file's own context, told it has the focus so it paints and runs its
// animation frames without anything coming forward, a phone's size, the processor slowed, silent,
// recording its frames; `before` runs in the page ahead of its own scripts
async function openPhone(problems: string[], before?: () => void) {
  const session = await browser.target().createCDPSession();
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", background: true, browserContextId: context.id });
  await session.detach().catch(() => {});
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId, { timeout: 30000 });
  const page = (await target.page()) as PhoneCardListRowsPage;
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(PHONE);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
  await page.evaluateOnNewDocument(silence);
  await page.evaluateOnNewDocument(record);
  if (before) await page.evaluateOnNewDocument(before);
  await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null, { timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById("loading")?.isConnected || getComputedStyle(document.getElementById("loading")!).opacity === "0", { timeout: 60000 });
  assert.equal(await page.evaluate(() => (window as any).__rec.supported), true, "this browser reports no long animation frames");
  return { page, cdp };
}

// a finger from the left edge across to x 300 (15 steps of 16 ms), watched from the touch to
// WATCH_MS after: no stutter, the list out, and holding what the reading holds
async function pullAndWatch(page: PhoneCardListRowsPage, cdp: import("puppeteer-core").CDPSession, label: string) {
  const mark = await page.evaluate(() => {
    const rec = (window as any).__rec;
    rec.frames.length = 0;
    rec.watching = true;
    rec.mark = performance.now();
    return rec.mark as number;
  });
  const y = 430, sent: Promise<unknown>[] = [];
  sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 6, y, id: 1 }] }));
  for (let i = 1; i <= 15; i++) {
    await settle(16);
    sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 6 + i * 19.6, y, id: 1 }] }));
  }
  await settle(16);
  sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }));
  await Promise.all(sent);
  await settle(WATCH_MS + 100);
  const seen = await page.evaluate(() => {
    const rec = (window as any).__rec;
    rec.watching = false;
    const todo = [...document.querySelectorAll<HTMLElement>('.tikpane[data-view="todo"] .trow')].map(r => r.dataset.id);
    return { frames: rec.frames as number[], loaf: rec.loaf as { start: number; dur: number }[], open: drawerOpen(),
             todo, wanted: viewPoolFor(lastState, "todo").map(b => b.id), rows: document.querySelectorAll("#tiksheet .trow").length };
  });
  const frames = seen.frames.filter(t => t >= mark && t <= mark + WATCH_MS);
  const gaps = frames.slice(1).map((t, i) => t - frames[i]);
  const longest = Math.max(0, ...gaps);
  const stutters = seen.loaf.filter(l => l.start >= mark && l.start <= mark + WATCH_MS && l.dur >= LONG_FRAME_MS);
  assert.ok(frames.length > 30, `${label} pull: only ${frames.length} frames were drawn in ${WATCH_MS} ms`);
  assert.deepEqual(stutters, [], `${label} pull: a frame ran ${LONG_FRAME_MS} ms or longer`);
  assert.ok(longest < LONG_FRAME_MS, `${label} pull: the longest gap between frames was ${Math.round(longest)} ms`);
  assert.equal(seen.open, true, `${label} pull: the list did not come out`);
  assert.ok(seen.rows > 1000 && seen.todo.length > 100, `${label} pull: the list holds ${seen.rows} cards, ${seen.todo.length} in doing`);
  assert.deepEqual(seen.todo, seen.wanted, `${label} pull: the list does not hold what the reading holds`);
}

test("the first pull of the card list from the edge, and the ones after it, run without a stutter on a board the size of the person's", { timeout: 300000 }, async () => {
  const problems: string[] = [];
  const { page, cdp } = await openPhone(problems);
  try {
    // the page draws the shut list once it is still: rows in all four sections, and the far ones marked
    await page.waitForFunction(() => !ticketsShown() && document.querySelectorAll("#tiksheet .trow").length > 0 &&
      document.querySelectorAll("#tiksheet .trow.far").length > 0, { timeout: 60000 });
    await settle(1500);   // and the fit's own reads, after the frames that lay the rows out
    assert.equal(await page.evaluate(() => ticketsShown()), false, "the list was out while it was being drawn at rest");

    for (const label of ["first", "second", "third"]) {
      await pullAndWatch(page, cdp, label);

      // shut again, and let the close finish, before the next pull
      await page.evaluate(() => closeDrawer());
      await page.waitForFunction(() => !ticketsShown() && !listMoving(), { timeout: 10000 });
      await settle(1500);
    }
    assert.deepEqual(problems, []);
  } finally {
    await page.close().catch(() => {});
  }
});

test("a pull soon after a project is picked runs without a stutter, onto the new project's list drawn at rest", { timeout: 300000 }, async () => {
  const problems: string[] = [];
  // the page opens on pastureland, as the last visit left it
  const { page, cdp } = await openPhone(problems, () => localStorage.setItem("activeproj", "pastureland"));
  try {
    assert.equal(await page.evaluate(() => activeProject), "pastureland");
    // that lane's rows are drawn at rest: all four sections, the far ones marked
    await page.waitForFunction(() => !ticketsShown() && document.querySelectorAll("#tiksheet .trow").length > 0 &&
      document.querySelectorAll("#tiksheet .trow.far").length > 0, { timeout: 60000 });
    await settle(1500);   // and the fit's own reads, after the frames that lay the rows out
    assert.equal(await page.evaluate(() => ticketsShown()), false, "the list was out while it was being drawn at rest");

    // another project is picked; 700 ms later the shut list holds that project's rows in every section, drawn at rest
    await page.evaluate(() => setTab("facilitator"));
    await settle(700);
    const shut = await page.evaluate(() => ({
      project: activeProject, out: ticketsShown(),
      sections: TICKET_VIEWS.map((view: string) => ({
        view,
        rows: [...document.querySelectorAll<HTMLElement>('.tikpane[data-view="' + view + '"] .trow')].map(r => r.dataset.id),
        wanted: viewPoolFor(lastState, view).map(b => b.id),
      })),
    }));
    assert.equal(shut.project, "facilitator");
    assert.equal(shut.out, false, "the list came out on its own after the pick");
    assert.ok(shut.sections.reduce((n: number, section: { wanted: unknown[] }) => n + section.wanted.length, 0) > 1000, "the picked project is not the big lane");
    for (const section of shut.sections) {
      assert.deepEqual(section.rows, section.wanted, `${section.view}: the shut list does not hold the picked project's rows 700 ms after the pick`);
    }

    // and a pull at once runs as the ones on a list drawn at rest do
    await pullAndWatch(page, cdp, "after a project pick");
    assert.deepEqual(problems, []);
  } finally {
    await page.close().catch(() => {});
  }
});
