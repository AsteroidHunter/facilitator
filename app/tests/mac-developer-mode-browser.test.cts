// Developer mode on the Mac board, on a copy of the board. Seven clicks on the
// home page's version, each within a second of the last, turn it on and seven
// more turn it off, the way seven taps do on the phone; fewer clicks, or a
// pause between them, change nothing. It is kept in this browser
// (macDeveloperMode in its localStorage), never in the board's settings, and
// another window of the same browser follows it. A board that still holds the
// retired newlayout setting draws the normal layout, in developer mode or not,
// with nothing of it left on the page.
//
// Nothing here launches a browser: it connects to the test Chrome already
// running with a remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222
// unless set), opens background windows of its own in browser contexts of its
// own with Target.createTarget, never brings one forward, plays no sound, and
// closes only what it opened. Port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { writeFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
let board: BoardFixture, browser: SettingsOtherWindowBrowser, session: import("puppeteer-core").CDPSession;
let cardId: string;
const contexts: import("puppeteer-core").BrowserContext[] = [];

before(async () => {
  try {
    browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  } catch (error) {
    throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${error.message}`);
  }
  session = await browser.target().createCDPSession();
  // the board's settings.json as an old board kept it with the switch on, laid
  // down before the server starts (the server no longer takes the key through /settings)
  board = await startBoard({ config: { compose_format_default: false }, extra: ["hover-labels.js"],
    prepare: ({ data }) => writeFileSync(path.join(data, "settings.json"),
      JSON.stringify({ rev: 1, values: { newlayout: "1", chimemuted: "1" } })) });
  const made = await board.call("POST", "/create?project=facilitator", "Issue creation task");
  assert.equal(made.status, 200);
  cardId = JSON.parse(made.text).id;
  await board.call("POST", "/reply?box=" + cardId, "A reply to the card.");
});
after(async () => {
  for (const context of contexts) await context.close().catch(() => {});
  if (session) await session.detach().catch(() => {});
  if (browser) await browser.disconnect();
  if (board) await board.stop();
});

const wait: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
// a browser of its own: nothing kept in it yet
async function browserOf() {
  const context = await browser.createBrowserContext();
  contexts.push(context);
  return context;
}
// a background window in that browser, with no sound and the page's own errors collected
async function open(context: import("puppeteer-core").BrowserContext, errors: string[] = []) {
  const { targetId } = await session.send("Target.createTarget",
    { url: "about:blank", newWindow: true, background: true, browserContextId: context.id });
  const target = await browser.waitForTarget(t => t._targetId === targetId);
  const page = await target.page() as import("puppeteer-core").Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport({ width: 1512, height: 949 });
  await page.evaluateOnNewDocument(() => {
    try { HTMLMediaElement.prototype.play = function () { return Promise.resolve(); }; } catch (_) {}
    try {
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (this: AudioNode, dest: AudioNode, ...rest: never[]) {
        if (dest instanceof AudioDestinationNode) return dest;
        return (connect as (...a: unknown[]) => AudioNode).call(this, dest, ...rest);
      } as typeof AudioNode.prototype.connect;
    } catch (_) {}
  });
  page.on("pageerror", e => errors.push((e as Error).message));
  await page.goto(board.origin + "/", { waitUntil: "domcontentloaded" });
  // the first reading drawn and the startup curtain gone
  await page.waitForFunction(() => document.body.classList.contains("layout-ready") && typeof lastState !== "undefined" && lastState &&
    !document.getElementById("loading"));
  return page;
}
// the card's board, faded in
async function toBoard(page: import("puppeteer-core").Page) {
  await page.evaluate(id => { if (homeOpen) setHome(false); select(id); }, cardId);
  await page.waitForFunction(() => document.querySelector(".box.sel .title") &&
    getComputedStyle(document.getElementById("stage")!).visibility === "visible" &&
    getComputedStyle(document.getElementById("stage")!).opacity === "1");
  await wait(300);
}
// the home page, with the version under the name standing where a click lands on it
async function toHome(page: import("puppeteer-core").Page) {
  await page.evaluate(() => { if (!homeOpen) setHome(true); });
  await page.waitForFunction(() => {
    const v = document.getElementById("homeversion"), r = v!.getBoundingClientRect();
    return r.width > 0 && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === v;
  });
}
// clicks on the version as a reader makes them, gap ms apart
async function clickVersion(page: import("puppeteer-core").Page, times: number, gap = 60) {
  for (let i = 0; i < times; i++) {
    if (i) await wait(gap);
    await page.click("#homeversion");
  }
}
function mode(page: import("puppeteer-core").Page) {
  return page.evaluate(() => ({ on: document.body.classList.contains("mac-developer-mode"),
    kept: localStorage.getItem("macDeveloperMode") }));
}
async function boardSettings() {
  return (await (await fetch(board.origin + "/settings")).json()).values;
}

test("seven quick clicks on the version turn it on and seven more off; fewer, or a pause, change nothing", async () => {
  const context = await browserOf();
  const page = await open(context);
  await toHome(page);
  assert.deepEqual(await mode(page), { on: false, kept: null }, "a fresh browser is not in developer mode");

  await clickVersion(page, 6);
  assert.equal((await mode(page)).on, false, "six clicks turned it on");
  // a click more than a second after the last starts the count again
  await wait(1100);
  await clickVersion(page, 1);
  assert.equal((await mode(page)).on, false, "a slow seventh click turned it on");
  await wait(1100);

  await clickVersion(page, 7);
  assert.deepEqual(await mode(page), { on: true, kept: "on" });
  // the clicks select nothing, and the mode is the browser's, not the board's
  assert.equal(await page.evaluate(() => String(getSelection())), "");
  assert.equal(Object.keys(await boardSettings()).some(k => /developer/i.test(k)), false, "the board kept the mode");

  // another window of this browser follows it
  const other = await open(context);
  assert.equal((await mode(other)).on, true, "a window opened later is not in it");
  await wait(1100);
  await clickVersion(page, 7);
  assert.deepEqual(await mode(page), { on: false, kept: "off" });
  await other.waitForFunction(() => !document.body.classList.contains("mac-developer-mode"), { polling: 50, timeout: 5000 });

  // a browser of its own has its own mode
  const elsewhere = await browserOf();
  await wait(1100);
  await clickVersion(page, 7);
  assert.equal((await mode(page)).on, true);
  assert.equal((await mode(await open(elsewhere))).on, false, "another browser took the mode");
});

test("a board that still holds the retired newlayout setting draws the normal layout, in developer mode or not", async () => {
  assert.equal((await boardSettings()).newlayout, "1", "the board does not hold the old setting this test needs");
  for (const developer of [false, true]) {
    const errors: string[] = [];
    const context = await browserOf();
    const page = await open(context, errors);
    if (developer) {
      await toHome(page);
      await clickVersion(page, 7);
      assert.equal((await mode(page)).on, true);
    }
    await toBoard(page);
    const seen = await page.evaluate(() => ({
      layout: document.body.classList.contains("newlayout"),
      holder: !!document.querySelector(".composebox"),
      row: !!document.getElementById("setlayoutrow") || !!document.getElementById("setlayout"),
      placed: ["--nl-x", "--nl-y", "--nl-w", "--nl-h"].filter(v => document.getElementById("stage")!.style.getPropertyValue(v)),
      clockAway: document.getElementById("clockbox")!.classList.contains("region-off"),
      footOfCard: [...document.querySelector(".box.sel .pendwrap")!.children].map(c => c.className.split(" ")[0]),
    }));
    assert.deepEqual(seen, { layout: false, holder: false, row: false, placed: [], clockAway: false,
      footOfCard: seen.footOfCard }, "developer mode " + developer);
    assert.ok(seen.footOfCard.includes("tray") && seen.footOfCard.includes("bottombar"), "the tray and the row are not in the card's foot");
    // the old value is read and ignored: it is not a setting any more, so the page's store
    // hands the browser's own storage for that name, which holds nothing
    assert.equal(await page.evaluate(() => settingsStore.getItem("newlayout")), null);
    assert.deepEqual(errors, [], "the page reported errors");
  }
  assert.equal((await boardSettings()).newlayout, "1", "the stored value was changed");
});
