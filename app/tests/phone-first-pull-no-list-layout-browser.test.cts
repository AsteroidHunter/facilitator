// The first touch on the right edge of the phone page does not lay the hidden card list out to find
// where the box hangs (v0/first-pull). The box face has the list display:none, so a fit made with it on
// read the list's foot by putting the whole list back and laying it out from nothing: 14 to 16 ms as the
// face went on and 9 to 12 ms for the open's first fit, in the pull's first frames, with 534 cards on an
// iPhone. The foot is read a moment earlier, as the face goes on, while the list is still laid out, and
// those two fits take it from there. Here the box is pulled out with a finger from the right edge on a
// board of 60 cards and every read of the list's rectangle is counted: none is made once the box face
// is on and before the drawer is live, and the fit made once it is out (and any fit read afresh) does
// read it, so the count is not blind. The box and the card land where they did.
//
// BROWSER TEST. Nothing here launches a browser: it connects to the test Chrome already running with a
// remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 unless set), opens a background tab of
// its own, never brings one forward, closes only that, and leaves the browser running. The page makes
// no sound; the board is the harness's own copy on a free port, its startup sound marked played.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const EXTRA = ["board-settings.js", "mac-phone-view.js", "board-line.js", "board-line-worker.js", "magic-box.js",
  "hover-labels.js", "home-widgets.js", "home-widgets.css"].filter(n => fs.existsSync(path.join(__dirname, "..", n)));
const PHONE = { width: 375, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const items = [{ id: "b1", bucket: "now", title: "Plan for the shed", project: "facilitator" }];
for (let n = 2; n <= 60; n++) items.push({ id: "b" + n, bucket: n % 3 ? "now" : "later", title: "Card number " + n, project: "facilitator" });
const settle: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
let targetId = "";

before(async () => {
  try {
    browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  } catch (error) {
    throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${(error as Error).message}`);
  }
  session = await browser.target().createCDPSession();
  board = await startBoard({ seed: { title: "first pull", items }, extra: EXTRA,
    prepare: async ({ data }) => { fs.writeFileSync(path.join(data, "startup-sound.json"), '{"played":"2026-01-01T00:00:00","by":"page"}\n'); } });
  await board.call("POST", "/settings", JSON.stringify({ chimemuted: "1", posthog: "0" }));
  await board.call("POST", "/reply?box=b1", "The shed roof is on.\n\nWhat's left is the paint on the front door.");
  assert.equal((await board.call("POST", "/magic?box=b1&kind=image&title=Shed", '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#d9d6d2"/></svg>')).status, 200);
});
after(async () => {
  if (board && session) await session.send("Storage.clearDataForOrigin", { origin: board.origin, storageTypes: "all" }).catch(() => {});
  if (targetId) await session.send("Target.closeTarget", { targetId }).catch(() => {});
  if (session) await session.detach().catch(() => {});
  if (browser) await browser.disconnect();
  if (board) await board.stop();
});

test("the first touch from the right edge reads no hidden list layout; the fit made once the box is out does", async () => {
  const created = await session.send("Target.createTarget", { url: "about:blank", background: true, newWindow: false });
  targetId = created.targetId;
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId);
  const page = await target.page() as import("puppeteer-core").Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.evaluateOnNewDocument(() => {
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    (window as unknown as Record<string, unknown>).AudioContext = undefined;
    (window as unknown as Record<string, unknown>).webkitAudioContext = undefined;
  });
  await page.setViewport(PHONE);
  await page.goto(board.origin + "/m?box=b1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction("typeof PB !== 'undefined' && PB.drawn && PB.id === 'b1' && phoneMagicReady()", { timeout: 20000, polling: 100 });
  // the face is the list at rest, and the box drawer is shut
  await settle(2500);
  assert.equal(await page.evaluate("tickets.classList.contains('boxface') || drawerOpen()"), false);
  // count every read of the hidden list's rectangle made with the box face on before the drawer is live
  await page.evaluate(`(() => {
    const spy = window.__listReads = { early: 0, later: 0, on: true };
    const real = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      if (spy.on && this.id === "tiklist" && tickets.classList.contains("boxface")) {
        if (tickets.classList.contains("live") || tickets.classList.contains("open")) spy.later++; else spy.early++;
      }
      return real.call(this);
    };
  })()`);
  const y = 430, sent: Promise<unknown>[] = [];
  sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 372, y, id: 1 }] }));
  for (let i = 1; i <= 15; i++) {
    await settle(16);
    sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 372 - i * 19.6, y, id: 1 }] }));
  }
  await settle(16);
  sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }));
  await Promise.all(sent);
  await page.waitForFunction("drawerOpen() && tickets.classList.contains('drawer-settled')", { timeout: 10000, polling: 100 });
  await settle(500);
  const seen = await page.evaluate(`({ early: window.__listReads.early, later: window.__listReads.later, face: tickets.classList.contains("boxface"),
    drop: tickets.style.getPropertyValue("--list-drop"), lift: tickets.style.getPropertyValue("--tik-lift") })`) as { early: number; later: number; face: boolean; drop: string; lift: string };
  assert.equal(seen.face, true, "the box face is out");
  assert.equal(seen.early, 0, "no list layout read in the pull's first frames, the face on and the drawer not live");
  // the spy sees a fresh fit: the face's fit at rest, after the pull, lays the list out and reads it
  await page.evaluate("window.__listReads.early = window.__listReads.later = 0; fitList(true, true)");
  const fresh = await page.evaluate("window.__listReads.early + window.__listReads.later") as number;
  assert.ok(fresh > 0, "a fit read afresh reads the list's rectangle (the count is not blind)");
  assert.ok(seen.drop !== "" && seen.lift !== "", "the pull's fit was made (a drop and a lift are set)");
});
