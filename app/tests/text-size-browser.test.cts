// The Text size slider in a real page, on the Mac board at 1440x900 and the phone
// page in phone emulation: moving it resizes the words (a card's title, its
// answer, the messages, the typing box, the card list) by the stop's share and
// nothing else (buttons, bars, rows and every other measure stand where they
// were), the choice is kept by the device and not the board, it survives a
// reload, and the Mac's narrow phone view, a page of the Mac's own origin,
// follows the Mac's choice and the Mac follows its.
//
// Nothing here launches a browser: it connects to the test Chrome already
// running with a remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222
// unless set), opens background tabs of its own with Target.createTarget, never
// brings one forward, closes only those, clears what the board copy's pages kept
// for its own origin and leaves the browser running. Port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, afterEach, before, test }: typeof import("node:test") = require("node:test");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const EXTRA = ["board-settings.js", "mac-phone-view.js", "board-line.js", "board-line-worker.js", "magic-box.js",
  "hover-labels.js", "home-widgets.js"];
const STOPS = [0.85, 0.9, 0.95, 1, 1.1, 1.2, 1.3];
const MAC = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const ANSWER = "Some **bold** and *italic* words in the answer, long enough to wrap over a line or two of the card.\n\n- a bullet\n\n```js\nconst x = 1;\n```\n";
const settle: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
const made: string[] = [];
let shortId = "";

before(async () => {
  try {
    browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  } catch (error) {
    throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${error.message}`);
  }
  session = await browser.target().createCDPSession();
  board = await startBoard({ extra: EXTRA, config: { compose_format_default: false } });
  const made1 = await board.call("POST", "/create?owner=facilitator", "Short title");
  shortId = JSON.parse(made1.text).id;
  await board.call("POST", "/reply?box=" + shortId, ANSWER);
  await board.call("POST", "/send?box=" + shortId + "&by=agent&agent=x", "A sent message of a few words");
  const made2 = await board.call("POST", "/create?owner=facilitator", "Another card in the list, with a title that wraps to a second line in the list");
  await board.call("POST", "/reply?box=" + JSON.parse(made2.text).id, "Another answer");
  await settle(1100);
});
// each test starts from a browser that kept nothing of the board's: a page of the
// board's own origin, which is only a reading of its settings, empties its storage,
// and the tabs the test made are put away
async function tidy() {
  if (board && session) {
    const blank = await tab(MAC);
    await blank.goto(board.origin + "/settings", { waitUntil: "domcontentloaded" });
    await blank.evaluate(() => localStorage.clear());
  }
  for (const targetId of made.splice(0)) await session.send("Target.closeTarget", { targetId }).catch(() => {});
}
afterEach(tidy);
after(async () => {
  await tidy();
  if (session) await session.detach().catch(() => {});
  if (browser) await browser.disconnect();
  if (board) await board.stop();
});

// a background tab of its own, at the viewport asked for
async function tab(viewport: import("puppeteer-core").Viewport) {
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", background: true, newWindow: false });
  made.push(targetId);
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId);
  const page = await target.page() as import("puppeteer-core").Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(viewport);
  return page;
}
async function openMac(viewport = MAC) {
  const page = await tab(viewport);
  await page.goto(board.origin + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.classList.contains("layout-ready") && lastState !== null);
  await page.evaluate(id => { setHome(false); select(id); }, shortId);
  await page.waitForFunction(() => !!document.querySelector("article.box.sel .reply p"));
  await settle(500);
  return page;
}
async function openPhone() {
  const page = await tab(PHONE);
  await page.evaluateOnNewDocument(id => { if (!localStorage.getItem("selbox")) localStorage.setItem("selbox", id); }, shortId);
  await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null && !!document.querySelector("article.box.sel .reply p"));
  await settle(700);
  return page;
}

// the sizes of the words, and the measures that must not move with them
interface Reading {
  ts: string; slider: string; kept: string | null;
  words: Record<string, number>; fixed: Record<string, number[] | null>; overflow: boolean;
}
async function reading(page: import("puppeteer-core").Page, phone: boolean): Promise<Reading> {
  return page.evaluate((phone: boolean) => {
    const size = (sel: string) => { const e = document.querySelector(sel); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; };
    const box = (sel: string) => {
      const e = document.querySelector(sel);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return [Math.round(r.left * 100) / 100, Math.round(r.top * 100) / 100, Math.round(r.width * 100) / 100, Math.round(r.height * 100) / 100];
    };
    const typing = document.querySelector("article.box.sel textarea, article.box.sel .cffield");
    const words: Record<string, number> = {
      title: size("article.box.sel .title"), reply: size("article.box.sel .reply p"), code: size("article.box.sel .reply pre code"),
      sent: size("article.box.sel .answmsg"), typing: typing ? parseFloat(getComputedStyle(typing).fontSize) : 0,
    };
    if (!phone) { words.listTitle = size(".tikpane .trow .ttl"); words.listAge = size(".tikpane .trow .tage"); }
    const fixed: Record<string, number[] | null> = phone
      ? { dock: box("#dock"), settings: box("#setbtn"), clip: box("article.box.sel .clipbtn"),
          bar: box("article.box.sel .topbar"), tabs: box("#tv-todo") }
      : { newCard: box("#tiknew"), tab: box("#tv-todo"), settings: box("#setbtn"), row: box(".tikpane .trow"), clip: box("article.box.sel .clipbtn"),
          bar: box("article.box.sel .topbar"), pill: box("#homeico") };
    return {
      ts: getComputedStyle(document.documentElement).getPropertyValue("--ts"),
      slider: (document.querySelector("#settextsize") as HTMLInputElement).value,
      kept: localStorage.getItem("textsize"),
      words,
      fixed,
      overflow: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth,
    };
  }, phone);
}
// Settings, Appearance, the slider focused: a reader's own keys move it
async function slider(page: import("puppeteer-core").Page) {
  await page.click("#setbtn");
  await page.waitForFunction(() => !!document.querySelector(".sp-veil.open, #settings.open"));
  await settle(500);
  await page.evaluate(() => document.querySelector<HTMLElement>('.sp-item[data-section="appearance"]')!.click());
  await page.waitForFunction(() => !!(document.querySelector("#settextsize") as HTMLElement).offsetParent);
  await page.focus("#settextsize");
  // the page's own draw back under the phone's drawer has run its course
  let last = "";
  for (let tries = 0, still = 0; tries < 60 && still < 3; tries++) {
    const now = await page.evaluate(() => JSON.stringify(document.querySelector("article.box.sel .topbar")!.getBoundingClientRect()));
    still = now === last ? still + 1 : 0;
    last = now;
    await settle(100);
  }
}
async function toStop(page: import("puppeteer-core").Page, stop: number) {
  await page.keyboard.press("Home");
  for (let i = 1; i < stop; i++) await page.keyboard.press("ArrowRight");
  await settle(350);
}
const same: (a: unknown, b: unknown, what: string) => void = (a, b, what) => assert.deepEqual(a, b, what);

for (const [name, phone] of [["the Mac board at 1440x900", false], ["the phone page in phone emulation", true]] as const) {
  test(`${name}: the words follow the stop, nothing else does, and the choice survives a reload`, async () => {
    const page = phone ? await openPhone() : await openMac();
    const shut = await reading(page, phone);
    // read with Settings out, since the phone draws its page back while they are
    await slider(page);
    const base = await reading(page, phone);
    assert.equal(base.ts, "1");
    assert.equal(base.slider, "4", "the slider does not start on today's size");
    assert.equal(base.kept, null, "today's size is kept as a value");
    assert.ok(base.words.reply > 0 && base.words.sent > 0 && base.words.typing > 0, "a word size was not read: " + JSON.stringify(base.words));
    for (const stop of [1, 7, 2, 6, 4]) {
      await toStop(page, stop);
      const now = await reading(page, phone);
      const scale = STOPS[stop - 1];
      assert.equal(now.slider, String(stop));
      assert.equal(now.ts, String(scale));
      assert.equal(now.kept, stop === 4 ? null : String(stop), "the stop kept is not the stop chosen");
      for (const [what, size] of Object.entries(now.words)) {
        // a title is fitted to its two lines, so it may stand under the stop's size and never over it
        if (what === "title") { assert.ok(size <= base.words.title * scale + 0.05, `title ${size} is over its stop`); continue; }
        assert.ok(Math.abs(size - base.words[what] * scale) < 0.06, `${what} at stop ${stop} is ${size}px, not ${base.words[what]} x ${scale}`);
      }
      same(now.fixed, base.fixed, `a button, bar or row moved at stop ${stop}`);
      assert.equal(now.overflow, false, `the page overflows sideways at stop ${stop}`);
    }
    // a short title does grow with the stop
    await toStop(page, 7);
    assert.ok((await reading(page, phone)).words.title > base.words.title * 1.25, "the title did not take the largest stop");
    // the choice is the device's: kept in its storage and not in the board's settings
    const settings: { values: Record<string, string> } = await (await fetch(board.origin + "/settings")).json();
    assert.equal("textsize" in settings.values, false, "the board kept the text size");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => lastState !== null && !!document.querySelector("article.box.sel .reply p"));
    await settle(700);
    const back = await reading(page, phone);
    assert.equal(back.ts, "1.3", "the choice did not survive a reload");
    assert.equal(back.slider, "7");
    assert.ok(Math.abs(back.words.reply - base.words.reply * 1.3) < 0.06);
    same(back.fixed, shut.fixed, "a measure moved after the reload");
  });
}

test("the typing box's fenced code takes the stop as the card's own code does", async () => {
  // the typed formatting is on, so the row is the editor that draws a fence as the card does
  await board.call("POST", "/settings", JSON.stringify({ composeformat: "1" }));
  try {
    const page = await openMac();
    await page.waitForSelector("article.box.sel .cm-content");
    await page.focus("article.box.sel .cm-content");
    const line = async () => { await page.keyboard.down("Shift"); await page.keyboard.press("Enter"); await page.keyboard.up("Shift"); };
    await page.keyboard.type("Words before the fence"); await line();
    await page.keyboard.type("```js"); await line();
    await page.keyboard.type("const typed = 2;"); await line();
    await page.keyboard.type("```");
    await page.waitForSelector("article.box.sel .cf-codeblock");
    const sizes = () => page.evaluate(() => ({
      typed: parseFloat(getComputedStyle(document.querySelector("article.box.sel .cf-codeblock")!).fontSize),
      card: parseFloat(getComputedStyle(document.querySelector("article.box.sel .reply pre code")!).fontSize),
      words: parseFloat(getComputedStyle(document.querySelector("article.box.sel .cm-content")!).fontSize),
    }));
    const base = await sizes();
    assert.equal(base.typed, base.card, "the typed code and the card's code part at today's size");
    await slider(page);
    for (const stop of [1, 7, 4]) {
      await toStop(page, stop);
      const now = await sizes();
      assert.ok(Math.abs(now.typed - base.typed * STOPS[stop - 1]) < 0.06, `typed code at stop ${stop} is ${now.typed}px`);
      assert.equal(now.typed, now.card, `the typed code and the card's code part at stop ${stop}`);
      assert.ok(Math.abs(now.words - base.words * STOPS[stop - 1]) < 0.06, `typed words at stop ${stop} are ${now.words}px`);
    }
  } finally {
    await board.call("POST", "/settings", JSON.stringify({ composeformat: null }));
  }
});

test("the Mac's narrow phone view follows the Mac's choice, and the Mac follows the view's", async () => {
  const page = await tab({ width: 480, height: 900 });
  await page.goto(board.origin + "/", { waitUntil: "domcontentloaded" });
  const frame = await (async () => {
    for (let tries = 0; tries < 80; tries++) {
      const found = page.frames().find(f => f.url().includes("/m?mac=1"));
      if (found) { try { await found.waitForFunction(() => lastState !== null, { timeout: 500 }); return found; } catch { /* not yet */ } }
      await settle(150);
    }
    throw new Error("the phone view did not load");
  })();
  const ts = (where: import("puppeteer-core").Page | import("puppeteer-core").Frame) =>
    where.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue("--ts"), (document.querySelector("#settextsize") as HTMLInputElement).value]);
  assert.deepEqual(await ts(page), ["1", "4"]);
  assert.deepEqual(await ts(frame), ["1", "4"]);
  const move = (where: import("puppeteer-core").Page | import("puppeteer-core").Frame, to: string) => where.evaluate((to: string) => {
    const input = document.querySelector("#settextsize") as HTMLInputElement;
    input.value = to;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, to);
  await move(page, "7");
  await settle(400);
  assert.deepEqual(await ts(frame), ["1.3", "7"], "the phone view did not follow the Mac");
  await move(frame, "2");
  await settle(400);
  assert.deepEqual(await ts(page), ["0.9", "2"], "the Mac did not follow the phone view");
});
