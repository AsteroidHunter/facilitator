// The phone's keyboard going down, on a board with a long card list. What held the card's foot
// back on the iPhone was the shut list: the keyboard's values were written on the page and the
// root, which hold the list, so every keyboard edge restyled all of its rows, and each of its
// rows was a layer of its own, which every frame of the foot's run walked. Here, in a phone-sized
// page: the keyboard's values reach the card pane, the typing row and the search panel and never
// a row of the list, at the rise or at the close; the foot runs down on the keyboard's own drop
// curve and up on its rise; a row far from where its section is scrolled is a plain box of its
// own size, with nothing inside it in the page; and through a close the shut list keeps its
// place and opens drawn.
//
// It launches no browser: it connects to the test Chrome already running with a remote
// debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 by default), makes a browser context of
// its own, opens the page as a background target it never brings forward, silences it before
// its scripts run, closes its own context and leaves the browser standing. The board is
// invented in a temp folder.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync }: typeof import("node:fs") = require("node:fs");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { boardState, startBoard }: import("./phone-board-fixture.cts").Api = require("./phone-board-fixture.cts");

const ROOT = path.resolve(__dirname, "..");
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const PHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const KEYBOARD = 336;          // an iPhone keyboard with its accessory bar, in css px
const CARDS = 705;             // most of them done, so the Done section is long too
const PAGE_FILES = ["m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "card-markdown.js", "card-tokens.css",
                    "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js", "index.html"];
const SEL = "article.box.sel textarea";

type Page = import("puppeteer-core").Page;
let browser: import("puppeteer-core").Browser;
let context: import("puppeteer-core").BrowserContext;
let board: PhoneBoardFixtureServer;
let outer = "";
const settle = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const touch = new WeakMap<Page, import("puppeteer-core").CDPSession>();   // each page's own session, for its touches

// a page that makes no sound: its media play nothing and nothing it builds in the
// audio graph reaches the speakers, hung on the page before its own scripts run
function silence() {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  const connect: (this: AudioNode, ...args: unknown[]) => unknown = AudioNode.prototype.connect as never;
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    return args[0] instanceof AudioDestinationNode ? args[0] : connect.apply(this, args);
  } as never;
}

// the stand-in visual viewport the tests move, since headless chrome cannot raise
// a keyboard; set(height) is one keyboard report, a resize and a scroll (as phone-shell's)
function fakeViewport() {
  const vv = new EventTarget();
  const geom = { height: null as number | null, offsetTop: 0 };
  Object.defineProperty(vv, "height", { get: () => geom.height ?? window.innerHeight });
  Object.defineProperty(vv, "width", { get: () => window.innerWidth });
  Object.defineProperty(vv, "offsetTop", { get: () => geom.offsetTop });
  for (const key of ["offsetLeft", "pageTop", "pageLeft"]) Object.defineProperty(vv, key, { get: () => 0 });
  Object.defineProperty(vv, "scale", { get: () => 1 });
  Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
  (window as any).__keyboard = {
    set(height: number) {
      geom.height = height;
      vv.dispatchEvent(new Event("resize")); vv.dispatchEvent(new Event("scroll"));
    },
  };
}

before(async () => {
  outer = mkdtempSync(path.join(tmpdir(), "facilitator-keyboard-down-"));
  const app = path.join(outer, "app");
  mkdirSync(path.join(app, "assets"), { recursive: true });
  for (const name of PAGE_FILES) copyFileSync(path.join(ROOT, name), path.join(app, name));
  for (const name of readdirSync(path.join(ROOT, "assets"))) copyFileSync(path.join(ROOT, "assets", name), path.join(app, "assets", name));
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
// animation frames without anything coming forward, a phone's size, silent, with the stand-in
// viewport; open on a card of Doing (the nth, or the last when there are fewer), with the shut list
// drawn at rest and its far rows marked
async function openPhone(problems: string[], nth = 0) {
  const session = await browser.target().createCDPSession();
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", background: true, browserContextId: context.id });
  await session.detach().catch(() => {});
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId, { timeout: 30000 });
  const page = (await target.page())!;
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  const cdp = await page.createCDPSession();
  touch.set(page, cdp);
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(PHONE);
  await page.evaluateOnNewDocument(silence);
  await page.evaluateOnNewDocument(fakeViewport);
  await page.evaluateOnNewDocument(footRunReader);
  await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null, { timeout: 60000 });
  await page.waitForFunction(() => !ticketsShown() && document.querySelectorAll("#tiksheet .trow").length > 0 &&
    document.querySelectorAll("#tiksheet .trow.far").length > 0, { timeout: 60000 });
  const id = await page.evaluate(n => {
    const pool = viewPoolFor(lastState, "todo");
    const card = pool[Math.min(n, pool.length - 1)].id;
    select(card);
    return card;
  }, nth);
  await page.waitForSelector(`#box-${id}.sel`, { timeout: 15000 });
  await settle(800);
  return page;
}

// what the keyboard's values are where they are read, and on a row of each section of the list
// and the list's window, which must never take them
function keyboardValues() {
  const read = (el: Element | null, name: string) => el ? getComputedStyle(el).getPropertyValue(name).trim() : "missing";
  const pane = document.getElementById("pane")!;
  const row = document.querySelector("article.box.sel .bottombar")!;
  const lists = [document.getElementById("tikwin"),
    ...[...document.querySelectorAll("#tiksheet > .tikpane")].map(p => p.querySelector(".trow"))].filter(Boolean) as Element[];
  return {
    pane: { inset: read(pane, "--kb-inset"), lift: read(pane, "--kb-lift"), room: parseFloat(getComputedStyle(pane).marginBottom) || 0 },
    rowVvh: read(row, "--vvh"),
    panelVvh: read(document.getElementById("searchpanel"), "--vvh"),
    rootVvh: read(document.documentElement, "--vvh"),
    pageInset: read(document.getElementById("page"), "--kb-inset"),
    list: lists.map(el => ({ inset: read(el, "--kb-inset"), lift: read(el, "--kb-lift"), gap: read(el, "--kb-gap"),
      foot: read(el, "--kb-foot-anim"), vvh: read(el, "--vvh") })),
    kb: document.body.classList.contains("kb"),
  };
}

// the running transition of the card's foot (the pane's bottom margin), as the engine runs it,
// hung on the page before its scripts run so a test reads it in the same task as the edge
function footRunReader() {
  (window as any).__footRun = () => {
    const pane = document.getElementById("pane")!;
    const run = document.getAnimations().find(a => (a as CSSTransition).transitionProperty === "margin-bottom" &&
      (a.effect as KeyframeEffect | null)?.target === pane);
    if (!run) return null;
    const timing = run.effect!.getTiming();
    return { duration: timing.duration, easing: timing.easing };
  };
}

function untouched(list: { inset: string; lift: string; gap: string; foot: string; vvh: string }[], when: string) {
  assert.ok(list.length >= 3, `${when}: the list's window and sections were not found`);
  for (const el of list) {
    // a registered value that stays where it is written reads its initial value below it, an unregistered one nothing
    assert.ok(["", "0px"].includes(el.inset), `${when}: the card list took the keyboard's inset (${el.inset})`);
    assert.ok(["", "0px"].includes(el.lift), `${when}: the card list took the card's lift (${el.lift})`);
    assert.ok(["", "0px"].includes(el.gap), `${when}: the card list took the keyboard's gap (${el.gap})`);
    assert.equal(el.foot, "", `${when}: the card list took the foot's curve`);
    assert.equal(el.vvh, "", `${when}: the card list took the visual viewport's height`);
  }
}

test("the keyboard's values reach the card pane, the typing row and the search panel, and never the card list", { timeout: 120000 }, async () => {
  const problems: string[] = [];
  const page = await openPhone(problems);
  try {
    await page.focus(SEL);
    await page.evaluate(h => (window as any).__keyboard.set(h), PHONE.height - KEYBOARD);
    await settle(600);
    const up = await page.evaluate(keyboardValues);
    assert.equal(up.kb, true, "the keyboard was not read");
    untouched(up.list, "keyboard up");
    assert.ok(["", "0px"].includes(up.pageInset), "the keyboard's inset is still on the page");
    assert.equal(up.rootVvh, "", "the visual viewport's height is still written on the root");
    assert.equal(up.pane.inset, `${KEYBOARD}px`, "the card pane does not hold the keyboard's inset");
    assert.ok(up.pane.room > 100, `the card's foot did not take the keyboard's room (${up.pane.room})`);
    assert.equal(up.rowVvh, `${PHONE.height - KEYBOARD}px`, "the typing row's cap does not follow the visual viewport");
    assert.equal(up.panelVvh, `${PHONE.height - KEYBOARD}px`, "the search panel's room does not follow the visual viewport");

    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await settle(60);
    untouched((await page.evaluate(keyboardValues)).list, "at the close");
    await page.evaluate(h => (window as any).__keyboard.set(h), PHONE.height);
    await settle(800);
    const down = await page.evaluate(keyboardValues);
    assert.equal(down.kb, false);
    assert.equal(down.pane.inset, "0px", "the keyboard's inset was left on the card pane");
    assert.ok(down.pane.room < 0.5, `the card's foot was left lifted (${down.pane.room})`);
    assert.equal(down.rowVvh, `${PHONE.height}px`);
    untouched(down.list, "keyboard down");
    assert.deepEqual(problems, []);
  } finally {
    await page.close().catch(() => {});
  }
});

test("the card's foot runs down on the keyboard's drop curve, from the close, and up on its rise", { timeout: 120000 }, async () => {
  const problems: string[] = [];
  const page = await openPhone(problems);
  try {
    await page.focus(SEL);
    const rise = await page.evaluate(h => {
      (window as any).__keyboard.set(h);
      void getComputedStyle(document.getElementById("pane")!).marginBottom;
      return (window as any).__footRun();
    }, PHONE.height - KEYBOARD);
    assert.deepEqual(rise, { duration: 220, easing: "cubic-bezier(0.45, 0, 0.55, 1)" }, "the rise is not on its own curve");
    await settle(600);
    // the run the close starts, as the engine runs it, and the foot's place each frame to its landing
    const run = await page.evaluate(async () => {
      const pane = document.getElementById("pane")!;
      const margin = () => parseFloat(getComputedStyle(pane).marginBottom) || 0;
      const from = margin();
      // the page takes the close a frame after the focus goes (a focus may be hopping between fields), so
      // the run is read on the first frame the foot has left its place in
      (document.activeElement as HTMLElement).blur();
      const t0 = performance.now();
      const frames: [number, number][] = [];
      let drop: unknown = null;
      await new Promise<void>(done => {
        const step = () => {
          const at = margin();
          if (!drop) drop = (window as any).__footRun();
          frames.push([performance.now() - t0, at]);
          if (performance.now() - t0 < 600) requestAnimationFrame(step); else done();
        };
        requestAnimationFrame(step);
      });
      return { from, drop, frames };
    });
    assert.ok(run.from > 100, `the foot had not risen before the close (${run.from})`);
    assert.deepEqual(run.drop, { duration: 280, easing: "cubic-bezier(0.2, 0.04, 0.2, 1)" }, "the close does not run the foot on the keyboard's drop curve");
    // the drop curve leaves fast and lands slowly: from half its way to nine tenths takes it about 95 ms,
    // where the rise's curve, the same at both ends, takes about 60
    const when = (share: number) => {
      const goal = run.from * (1 - share);
      const i = run.frames.findIndex(([, m]) => m <= goal);
      assert.ok(i > 0, `the foot never made ${share * 100} percent of its way`);
      const [ta, ma] = run.frames[i - 1], [tb, mb] = run.frames[i];
      return ta + (tb - ta) * (ma - goal) / ((ma - mb) || 1);
    };
    const tail = when(0.9) - when(0.5);
    assert.ok(tail > 78, `the foot went from half its way to nine tenths in ${Math.round(tail)} ms, as the rise's curve does`);
    // it only ever goes down, and lands at rest
    for (let i = 1; i < run.frames.length; i++)
      assert.ok(run.frames[i][1] <= run.frames[i - 1][1] + 0.5, `the foot went back up at ${Math.round(run.frames[i][0])} ms`);
    assert.ok(run.frames[run.frames.length - 1][1] < 0.5, "the foot did not land");
    await page.evaluate(h => (window as any).__keyboard.set(h), PHONE.height);
    await settle(400);
    assert.deepEqual(problems, []);
  } finally {
    await page.close().catch(() => {});
  }
});

test("a far row is a plain box of its own size with nothing inside it in the page, and the shut list keeps its place through a close and opens drawn", { timeout: 120000 }, async () => {
  const problems: string[] = [];
  const page = await openPhone(problems, 60);
  try {
    // a far row: no layer of its own (not placed, contained, faded, set apart, transformed or skipped by
    // content-visibility), nothing inside it in the page, and the height of a drawn row of its kind
    const far = await page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>("#tiksheet .trow")];
      const drawn = (short: boolean) => rows.find(r => !r.classList.contains("far") && r.classList.contains("short") === short && r.offsetHeight > 0);
      const marked = rows.filter(r => r.classList.contains("far"));
      const kinds = new Set<string>();
      return {
        count: marked.length, of: rows.length,
        bad: marked.map(r => {
          const s = getComputedStyle(r);
          const box = drawn(r.classList.contains("short"));
          const wrong: string[] = [];
          if (s.position !== "static") wrong.push("position " + s.position);
          if (s.contain !== "none") wrong.push("contain " + s.contain);
          if (s.contentVisibility !== "visible") wrong.push("content-visibility " + s.contentVisibility);
          // the shown card's row keeps its one-pixel lift wherever it stands (phone-far-rows)
          if (s.transform !== "none" && !r.classList.contains("on")) wrong.push("transform " + s.transform);
          if (s.opacity !== "1") wrong.push("opacity " + s.opacity);
          if (s.isolation !== "auto") wrong.push("isolation " + s.isolation);
          if ([...r.children].some(c => getComputedStyle(c).display !== "none")) wrong.push("a child drawn");
          if (getComputedStyle(r, "::after").display !== "none" || getComputedStyle(r, "::before").display !== "none") wrong.push("a pseudo element drawn");
          // a far row in a section out of layout reads no height, so only the ones laid out are compared
          if (box && r.offsetHeight > 0 && r.offsetHeight !== box.offsetHeight) wrong.push(`height ${r.offsetHeight}, not ${box.offsetHeight}`);
          for (const c of ["donec", "testc", "working", "on"]) if (r.classList.contains(c)) kinds.add(c);
          return wrong.length ? r.dataset.id + ": " + wrong.join(", ") : null;
        }).filter(Boolean),
        kinds: [...kinds],
      };
    });
    assert.ok(far.count > 100, `only ${far.count} of ${far.of} rows were marked far`);
    assert.ok(far.kinds.includes("donec"), "no done row was marked far, so the done card's fade went unchecked");
    assert.deepEqual(far.bad, [], "a far row is still drawn or a layer of its own");

    // the list opened once on a card deep in Doing, which brings that card's row to the middle, and shut
    const doing = () => page.evaluate(() => document.querySelector<HTMLElement>('#tiksheet .tikpane[data-view="todo"]')!.scrollTop);
    await page.evaluate(() => openDrawer());
    await page.waitForFunction(() => ticketsShown() && !listMoving(), { timeout: 10000 });
    await settle(300);
    await page.evaluate(() => closeDrawer());
    await page.waitForFunction(() => !ticketsShown() && !listMoving(), { timeout: 10000 });
    await settle(300);
    const before = await doing();
    assert.ok(before > 300, `Doing did not scroll to the card (${before})`);
    // a keyboard up and down
    await page.focus(SEL);
    await page.evaluate(h => (window as any).__keyboard.set(h), PHONE.height - KEYBOARD);
    await settle(600);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await settle(60);
    await page.evaluate(h => (window as any).__keyboard.set(h), PHONE.height);
    await settle(800);
    assert.equal(await doing(), before, "the shut list lost its place through the keyboard");
    // the list opened again: at the place it was left, every row in sight drawn
    await page.evaluate(() => openDrawer());
    await page.waitForFunction(() => ticketsShown() && !listMoving(), { timeout: 10000 });
    await settle(300);
    const open = await page.evaluate(() => {
      const pane = document.querySelector<HTMLElement>('#tiksheet .tikpane[data-view="todo"]')!;
      const box = pane.getBoundingClientRect();
      const seen = [...pane.querySelectorAll<HTMLElement>(".trow")].filter(r => {
        const b = r.getBoundingClientRect();
        return b.bottom > box.top && b.top < box.bottom;
      });
      return { at: pane.scrollTop, seen: seen.length, far: seen.filter(r => r.classList.contains("far")).length,
               empty: seen.filter(r => !r.querySelector(".ttl") || r.querySelector<HTMLElement>(".ttl")!.offsetHeight === 0).length };
    });
    assert.equal(open.at, before, "the list did not open at the place it was left");
    assert.ok(open.seen > 3, `only ${open.seen} rows in sight`);
    assert.equal(open.far, 0, "a row in sight is marked far");
    assert.equal(open.empty, 0, "a row in sight opened empty");
    await page.evaluate(() => closeDrawer());
    await settle(500);
    assert.deepEqual(problems, []);
  } finally {
    await page.close().catch(() => {});
  }
});

test("with the keyboard up, a pull of the list let go early slides it back on show, as with the keyboard down", { timeout: 120000 }, async () => {
  const problems: string[] = [];
  const page = await openPhone(problems);
  const cdp = touch.get(page)!;
  // a finger from the left edge, four steps of 16 ms, let go: what the list shows each frame from the release
  const pullAndLetGo = async () => {
    await page.evaluate(() => {
      const rec: { t: number; vis: string; fade: number }[] = [];
      (window as any).__back = rec;
      const t0 = { at: 0 };
      (window as any).__backFrom = t0;
      const tickets = document.getElementById("tickets")!;
      const step = () => {
        if (t0.at) rec.push({ t: performance.now() - t0.at, vis: getComputedStyle(tickets).visibility, fade: parseFloat(getComputedStyle(tickets).opacity) });
        if (!t0.at || performance.now() - t0.at < 700) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    const y = 430;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 6, y, id: 1 }] });
    for (let i = 1; i <= 4; i++) {
      await settle(16);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 6 + i * 14, y, id: 1 }] });
    }
    await page.evaluate(() => { (window as any).__backFrom.at = performance.now(); });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await settle(900);
    return page.evaluate(() => ({ frames: (window as any).__back as { t: number; vis: string; fade: number }[], out: ticketsShown(), open: drawerOpen() }));
  };
  try {
    const down = await pullAndLetGo();
    await page.focus(SEL);
    await page.evaluate(h => (window as any).__keyboard.set(h), PHONE.height - KEYBOARD);
    await settle(600);
    const up = await pullAndLetGo();
    for (const [label, run] of [["keyboard down", down], ["keyboard up", up]] as const) {
      assert.equal(run.open, false, `${label}: a short pull let go opened the list`);
      assert.equal(run.out, false, `${label}: the list was left out`);
      // on show and fading through its run back, not cut at the release
      const back = run.frames.filter(f => f.t <= 400 && f.vis === "visible" && f.fade > 0.01);
      assert.ok(back.length >= 3, `${label}: the list was on show for ${back.length} frames of its run back`);
      assert.equal(run.frames[run.frames.length - 1].vis, "hidden", `${label}: the list is still on show after its run back`);
    }
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.evaluate(h => (window as any).__keyboard.set(h), PHONE.height);
    await settle(400);
    assert.deepEqual(problems, []);
  } finally {
    await page.close().catch(() => {});
  }
});
