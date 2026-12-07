// The white at the foot of a card, read the way it is seen: by ink, down the whole column from
// the answer's last ink to the line over the typing row, from that line to the typed words, and
// from the words to the card's edge (20261207).
// The white under the typed words is the white over them: the row sits in the middle of the
// white between the line and the card's foot. On the Mac board the sheet's whole padding stood
// under the row, and the space below the typed words was more than twice the space over them.
// And that white is not spent over the line instead: the answer ends on a whole line of its own
// (snapCard), so room handed to it short of a line becomes white between its last words and the
// line, which is what dropping the padding under the row did. The answer's foot white stays
// within the row's own white, over and under its words.
// Checked on cards whose titles take one line and two, and on an Omni card, at a full screen
// 1512x949 window, at 1440x900 and at 1280x800, and on the phone page at 390 wide, whose card
// already ended at its row and must go on doing so.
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
const ANSWER = Array.from({ length: 9 }, (_, i) => `Paragraph ${i + 1}. The new roof goes on over the old tar felt, ` +
  "which keeps the rain off the far beds. 5 to 6 h to strip it, then 5.5 to 7 h to lay the boards.").join("\n\n");
const CARDS: [string, string][] = [["a card", "Plan for the garden shed"],
  ["a card with a two line title", "Why the white space under the typing row on the Mac card is larger than the space over it"],
  ["an Omni card", "Omni Ticket #1"]];
const settle: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
const made: string[] = [];
const ids: Record<string, string> = {};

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
  for (const [name, title] of CARDS) {
    const id = JSON.parse((await board.call("POST", "/create?project=facilitator", title)).text).id;
    await board.call("POST", "/reply?box=" + id, ANSWER);
    ids[name] = id;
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
async function openMac(viewport: import("puppeteer-core").Viewport, id: string) {
  const page = await tab(viewport);
  await page.goto(board.origin + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.classList.contains("layout-ready") && lastState !== null);
  await page.evaluate(id => { setHome(false); select(id); }, id);
  await page.waitForFunction(() => !!document.querySelector("article.box.sel .reply p"));
  await settle(2500);
  return page;
}

// the column at the card's foot, by ink, in CSS pixels: the white from the answer's last ink
// down to the line over the typing row (answer), from that line down to the first ink of the
// typed row (over), and from the row's last ink down to the card's inner edge (under). each
// row of the picture is read for its darkest pixel; the line is the row that is grey across
// nearly the whole width. the picture runs a little past the card's foot, so a picture taken
// a few pixels off still holds it
interface Column { answer: number; over: number; under: number }
async function column(page: import("puppeteer-core").Page, sheet: string, lift: number): Promise<Column> {
  const at = await page.evaluate((sheet: string) => {
    const card = (document.querySelector(sheet) as HTMLElement).getBoundingClientRect();
    const edge = parseFloat(getComputedStyle(document.querySelector(sheet) as HTMLElement).borderBottomWidth) || 0;
    const bar = (document.querySelector("article.box.sel .bottombar") as HTMLElement).getBoundingClientRect();
    return { foot: card.bottom - edge, line: bar.top, barLeft: bar.left, barRight: bar.right, sx: scrollX, sy: scrollY };
  }, sheet);
  // the picture is cut in the page's own pixels, the window's place on the page added
  const clip = { x: at.sx + at.barLeft + 2, y: at.sy + at.line - lift, width: at.barRight - at.barLeft - 4, height: at.foot - at.line + lift };
  // within the window as it stands: a picture taken past the window's edge stretches the window
  // for the shot, and the board refits its stage to the new size before it is taken
  const shot = Buffer.from(await page.screenshot({ clip: { ...clip, height: clip.height + 20 }, encoding: "binary",
    captureBeyondViewport: false })).toString("base64");
  const rows = await page.evaluate(async (b64: string) => {
    const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d") as CanvasRenderingContext2D; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const dark: number[] = [], grey: number[] = [];
    for (let y = 0; y < c.height; y++) {
      let least = 255, n = 0;
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4, l = (d[i] + d[i + 1] + d[i + 2]) / 3;
        if (l < least) least = l;
        if (l < 250 && l > 150) n++;
      }
      dark.push(least); grey.push(n / c.width);
    }
    return { dark, grey, height: c.height, width: c.width };
  }, shot);
  const k = rows.width / clip.width;
  const ink = (y: number) => rows.dark[y] < 250, isLine = (y: number) => rows.grey[y] > 0.8;
  let top = Math.round((lift - 12) * k);
  while (top < rows.height && !isLine(top)) top++;
  assert.ok(top < rows.height, "the line over the typing row was not found");
  let bottom = top;
  while (bottom + 1 < rows.height && isLine(bottom + 1)) bottom++;
  let above = top - 1;
  while (above >= 0 && !ink(above)) above--;
  assert.ok(above >= 0, `no ink of the answer within ${lift}px over the line`);
  let first = bottom + 1;
  while (first < rows.height && !ink(first)) first++;
  // the card's edge is found from the line, by layout, and not from the picture's own edge:
  // a picture may stand a few pixels off the place it was asked for
  const foot = top + Math.round((at.foot - at.line) * k);
  let last = foot - 1;
  while (last > bottom && !ink(last)) last--;
  assert.ok(first <= last, "no ink in the typing row");
  return { answer: (top - above - 1) / k, over: (first - bottom - 1) / k, under: (foot - 1 - last) / k };
}

const say = (c: Column) => `${+c.answer.toFixed(2)}px over the line, ${+c.over.toFixed(2)}px over the words, ${+c.under.toFixed(2)}px under them`;
// half a pixel of ink either side, and the pixel and a half the row's floor adds under its line
const EVEN = 2;

for (const viewport of [{ width: 1512, height: 949, deviceScaleFactor: 2 }, { width: 1440, height: 900, deviceScaleFactor: 2 },
  { width: 1280, height: 800, deviceScaleFactor: 2 }]) {
  test(`the Mac board at ${viewport.width}x${viewport.height}: the typing row sits in the middle of its white, and that white is not spent over the line`, async t => {
    for (const [name] of CARDS) {
      const page = await openMac(viewport, ids[name]);
      const at = await column(page, "main", 140);
      t.diagnostic(`${name}: ${say(at)}`);
      assert.ok(at.over > 5, `on ${name} the words stand ${at.over}px under the line over the row`);
      assert.ok(Math.abs(at.under - at.over) <= EVEN,
        `on ${name} the white under the typed words is not the white over them: ${say(at)}`);
      assert.ok(at.answer <= at.over + at.under,
        `on ${name} the answer ends further over the line than the row's own white: ${say(at)}`);
      await session.send("Target.closeTarget", { targetId: made.pop() as string }).catch(() => {});
    }
  });
}

test("the phone page at 390 wide: the card still ends at its typing row", async t => {
  const page = await tab({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(id => { localStorage.setItem("selbox", id); }, ids["a card"]);
  await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null && !!document.querySelector("article.box.sel .reply p"));
  await settle(1500);
  const at = await column(page, "#pane", 60);
  t.diagnostic(say(at));
  assert.ok(at.over > 5, `the words stand ${at.over}px under the line over the row`);
  assert.ok(Math.abs(at.under - at.over) <= EVEN, `the white under the typed words is not the white over them: ${say(at)}`);
});
