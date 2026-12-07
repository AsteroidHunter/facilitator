// The white under a card's typing row is the white over it. The row is the last thing on
// the card and carries its own air, the same step under its line as over it, so the card
// adds none of its own under the row: on the Mac board the sheet's padding stood under the
// row as well, and the space below the typed line was about twice the space between the
// line over the row and the words (20261207). Checked on a card with a long answer and on
// an Omni card, at a full screen 1512x949 window, at 1440x900 and at 1280x800, and on the
// phone page at 390 wide, whose card already ended at its row and must go on doing so.
//
// Nothing here launches a browser: it connects to the test Chrome already running with a
// remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 unless set), opens
// background tabs of its own, never brings one forward, closes only those, clears what the
// board copy's pages kept for its own origin and leaves the browser running. Port 8877 is
// never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, afterEach, before, test }: typeof import("node:test") = require("node:test");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const EXTRA = ["board-settings.js", "mac-phone-view.js", "board-line.js", "board-line-worker.js", "magic-box.js",
  "hover-labels.js", "home-widgets.js"];
const ANSWER = Array.from({ length: 6 }, (_, i) => `Paragraph ${i + 1}. A long answer, long enough to run on under the ` +
  "typing row at the card's foot, so the row stands over words as it does on a real card.").join("\n\n");
const settle: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
const made: string[] = [];
let plainId = "", omniId = "";

before(async () => {
  try {
    browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  } catch (error) {
    throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${error.message}`);
  }
  session = await browser.target().createCDPSession();
  // the startup sound is marked as already played, so the copy board's Mac never plays it
  board = await startBoard({ extra: EXTRA, config: { compose_format_default: false },
    prepare: async ({ data }) => { await require("node:fs/promises").writeFile(require("node:path").join(data, "startup-sound.json"), '{"played":"2026-01-01T00:00:00","by":"page"}\n'); } });
  for (const [title, set] of [["Plan for the garden shed", (id: string) => { plainId = id; }], ["Omni Ticket #1", (id: string) => { omniId = id; }]] as const) {
    const id = JSON.parse((await board.call("POST", "/create?project=facilitator", title)).text).id;
    await board.call("POST", "/reply?box=" + id, ANSWER);
    set(id);
  }
  await settle(1100);
});
async function tidy() {
  if (board && session) await session.send("Storage.clearDataForOrigin", { origin: board.origin, storageTypes: "all" }).catch(() => {});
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
  // a page of the copy board must make no sound out of the Mac's speakers
  await page.evaluateOnNewDocument(() => {
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    (window as unknown as Record<string, unknown>).AudioContext = undefined;
    (window as unknown as Record<string, unknown>).webkitAudioContext = undefined;
  });
  await page.setViewport(viewport);
  return page;
}

// the white over the typed line (from the top of the line over the row to the top of the
// row's line of words) and under it (from the foot of that line to the card's own edge),
// read off the row's box and its padding, at the size the page draws them
interface Foot { over: number; under: number; scale: number }
async function foot(page: import("puppeteer-core").Page, sheet: string): Promise<Foot> {
  return page.evaluate((sheet: string) => {
    const row = document.querySelector("article.box.sel .compose textarea") as HTMLTextAreaElement;
    const bar = document.querySelector("article.box.sel .bottombar") as HTMLElement;
    const edge = document.querySelector(sheet) as HTMLElement;
    const r = row.getBoundingClientRect(), cs = getComputedStyle(row);
    const scale = r.height / row.offsetHeight;
    const top = r.top + parseFloat(cs.paddingTop) * scale;
    const line = parseFloat(cs.lineHeight) * scale;
    return { over: top - bar.getBoundingClientRect().top, under: edge.getBoundingClientRect().bottom - (top + line), scale };
  }, sheet);
}
async function openMac(viewport: import("puppeteer-core").Viewport, id: string) {
  const page = await tab(viewport);
  await page.goto(board.origin + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.classList.contains("layout-ready") && lastState !== null);
  await page.evaluate(id => { setHome(false); select(id); }, id);
  await page.waitForFunction(() => !!document.querySelector("article.box.sel .reply p"));
  await settle(1500);
  return page;
}

// the row's own floor is a pixel and a half over its one line and its padding, and it stands
// under the line, so under may be that much more than over and no more
const FLOOR_SLACK = 2;

for (const viewport of [{ width: 1512, height: 949, deviceScaleFactor: 2 }, { width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
  test(`the Mac board at ${viewport.width}x${viewport.height}: the white under the typing row is the white over it, on a card and on an Omni card`, async () => {
    for (const id of [plainId, omniId]) {
      const page = await openMac(viewport, id);
      const at = await foot(page, "main");
      assert.ok(at.over > 5, `the row's line stands ${at.over}px under the line over the row`);
      assert.ok(at.under >= at.over - 0.5,
        `the white under the row (${at.under.toFixed(2)}px) is less than the white over it (${at.over.toFixed(2)}px)`);
      assert.ok(at.under - at.over <= FLOOR_SLACK * at.scale,
        `the white under the row (${at.under.toFixed(2)}px) is more than the white over it (${at.over.toFixed(2)}px) on ${id === omniId ? "the Omni card" : "a card"}`);
    }
  });
}

test("the phone page at 390 wide: the card still ends at its typing row", async () => {
  const page = await tab({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(id => { localStorage.setItem("selbox", id); }, plainId);
  await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null && !!document.querySelector("article.box.sel .reply p"));
  await settle(1000);
  const at = await foot(page, "#pane");
  assert.ok(at.over > 5, `the row's line stands ${at.over}px under the line over the row`);
  assert.ok(Math.abs(at.under - at.over) <= FLOOR_SLACK,
    `the white under the row (${at.under.toFixed(2)}px) is not the white over it (${at.over.toFixed(2)}px)`);
});
