// The white at the foot of a card, read the way it is seen: by ink, down the whole column from
// the answer's last ink to the line over the typing row, from that line to the typed words, and
// from the words to the card's edge, with the card's own size and the answer's lines by layout
// (20261207).
// The typing row stands on the card's foot with only its own air over and under its words, as on
// the phone. The sheet's padding once stood under it, about twice the white under the typed words
// as over them; then it was split over and under the row, which doubled the white on both sides.
// The card's foot does not move for it: the card is the size its frame gives it, and the room the
// padding held goes to the answer. That room is not handed over as white over the line: the answer
// ends on a whole line of its own, read off its real lines, the last whose letters keep the clear
// air over the bar's line, so a card a few pixels short of its next line shows that line, no letter
// reaches into that clear air, and no line that would keep it is left out.
// Checked on cards whose titles take one line and two, on an Omni card and on a card whose answer
// is a list, at a full screen 1512x949 window, at 1440x900 and at 1280x800, and on the phone page
// at 390 wide, whose card already ended at its row and must go on doing so; on both, the white
// over and under the typed words is less than a line of the row's own type.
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
// a list whose items take one line and two, so its lines stand off a grid counted from the first
const LIST = "Decisions to make, each on its own card:\n\n" + Array.from({ length: 16 }, (_, i) => i % 3 === 1
  ? `- Item ${i + 1}: which of the two fixes to take, and whether the second one waits for the next release or goes now.`
  : `- Item ${i + 1}: go for the change.`).join("\n");
const CARDS: [string, string, string][] = [["a card", "Plan for the garden shed", ANSWER],
  ["a card with a two line title", "Why the white space under the typing row on the Mac card is larger than the space over it", ANSWER],
  ["an Omni card", "Omni Ticket #1", ANSWER],
  ["a card whose answer is a list", "Decisions waiting", LIST]];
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
  for (const [name, title, answer] of CARDS) {
    const id = JSON.parse((await board.call("POST", "/create?project=facilitator", title)).text).id;
    await board.call("POST", "/reply?box=" + id, answer);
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
  await page.waitForFunction(() => !!document.querySelector("article.box.sel .reply p, article.box.sel .reply li"));
  await settle(2500);
  return page;
}
async function openPhone(id: string) {
  const page = await tab({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(id => { localStorage.setItem("selbox", id); }, id);
  await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null && !!document.querySelector("article.box.sel .reply p"));
  await settle(1500);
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

// the card and its answer by layout, on screen: the card's height and the one its frame gives
// it, the bar's foot and the card's inner foot, the size of the row's type, the stage's scale,
// the clear air over the bar, the line the answer's ramp ends on (the scroller's foot less the
// band it is cut to) and the bar's line, and the answer's lines near it: for each, its letters'
// box (top, ink) and its line box's foot, each run of words read off its own text with half of
// what its own line height adds to its letters, as a line box stands
interface Layout { height: number; framed: number; barFoot: number; cardFoot: number; type: number; S: number; clear: number;
  cut: number; bar: number; lines: { top: number; ink: number; foot: number }[] }
async function layout(page: import("puppeteer-core").Page, sheet: string): Promise<Layout> {
  return page.evaluate((sheet: string) => {
    const main = document.querySelector(sheet) as HTMLElement, ms = getComputedStyle(main);
    const card = main.getBoundingClientRect();
    const sel = document.querySelector("article.box.sel") as HTMLElement;
    const bar = (sel.querySelector(".bottombar") as HTMLElement).getBoundingClientRect();
    const view = sel.querySelector(".replyview") as HTMLElement, vs = getComputedStyle(view);
    const field = sel.querySelector(".compose textarea, .compose .cm-content") as HTMLElement;
    const S = typeof stageScale === "number" && sheet === "main" ? stageScale : 1;
    const v = view.getBoundingClientRect();
    const cut = v.bottom - (parseFloat(vs.getPropertyValue("--boxband")) || 0) * S;
    const lines: { top: number; ink: number; foot: number }[] = [];
    const range = document.createRange();
    const walk = document.createTreeWalker(sel.querySelector(".reply") as HTMLElement, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!(n.textContent || "").trim()) continue;
      const lh = parseFloat(getComputedStyle(n.parentElement as HTMLElement).lineHeight) || 0;
      range.selectNodeContents(n);
      for (const q of range.getClientRects()) {
        if (q.height < 1 || q.bottom < cut - 120 || q.top > bar.top + 120) continue;
        const foot = q.bottom + Math.max(0, (lh * S - q.height) / 2);
        const at = lines.find(w => q.top < w.ink && q.bottom > w.top);
        if (at) { at.top = Math.min(at.top, q.top); at.ink = Math.max(at.ink, q.bottom); at.foot = Math.max(at.foot, foot); }
        else lines.push({ top: q.top, ink: q.bottom, foot });
      }
    }
    lines.sort((a, b) => a.top - b.top);
    const root = getComputedStyle(main);
    return { height: card.height, framed: parseFloat(root.getPropertyValue("--ch")) * parseFloat(root.getPropertyValue("--frame-h")) * S,
      barFoot: bar.bottom, cardFoot: card.bottom - (parseFloat(ms.borderBottomWidth) || 0) * S, type: parseFloat(getComputedStyle(field).fontSize) * S, S,
      clear: (parseFloat(vs.getPropertyValue("--replyair")) || 0) * S, cut, bar: bar.top, lines };
  }, sheet);
}

const say = (c: Column) => `${+c.answer.toFixed(2)}px over the line, ${+c.over.toFixed(2)}px over the words, ${+c.under.toFixed(2)}px under them`;
// half a pixel of ink either side, and the pixel and a half the row's floor adds under its line
const EVEN = 2;
for (const viewport of [{ width: 1512, height: 949, deviceScaleFactor: 2 }, { width: 1440, height: 900, deviceScaleFactor: 2 },
  { width: 1280, height: 800, deviceScaleFactor: 2 }]) {
  test(`the Mac board at ${viewport.width}x${viewport.height}: the row keeps only its own white, the card its size, and the answer ends on its last whole line clear of the bar's line`, async t => {
    for (const [name] of CARDS) {
      const page = await openMac(viewport, ids[name]);
      const at = await column(page, "main", 140);
      const box = await layout(page, "main");
      t.diagnostic(`${name}: ${say(at)}, the row's type ${+box.type.toFixed(2)}px`);
      // the card is the size its frame gives it, and the row stands on its foot
      assert.ok(Math.abs(box.height - box.framed) <= 0.5, `${name} is ${box.height}px tall where its frame is ${box.framed}px`);
      assert.ok(Math.abs(box.barFoot - box.cardFoot) <= 0.5,
        `on ${name} the typing row stands ${+(box.cardFoot - box.barFoot).toFixed(2)}px over the card's foot, the sheet's padding under it`);
      // the white over and under the typed words is the row's own, less than a line of its own
      // type each, as on the phone, and the one is the other
      assert.ok(at.over < box.type && at.under < box.type,
        `on ${name} the row's white is more than a line of its ${+box.type.toFixed(2)}px type, the sheet's padding: ${say(at)}`);
      assert.ok(at.over > 5, `on ${name} the words stand ${at.over}px under the line over the row`);
      assert.ok(Math.abs(at.under - at.over) <= EVEN, `on ${name} the white under the typed words is not the white over them: ${say(at)}`);
      // the answer ends on a whole line: the ramp ends on the foot of a line of its own, give or
      // take the half pixel the band is rounded to
      const end = box.lines.filter(w => w.foot <= box.cut + 0.6 * box.S).pop();
      assert.ok(end && Math.abs(end.foot - box.cut) <= 0.6 * box.S, `on ${name} the answer's ramp ends between two lines, at ${box.cut}`);
      // the last of its letters keeps the clear air over the bar's line, give or take that half pixel
      assert.ok(end.ink <= box.bar - box.clear + 0.5 * box.S + 0.01,
        `on ${name} the answer's last letters end ${+(box.bar - end.ink).toFixed(2)}px over the bar's line, inside its clear air`);
      assert.ok(at.answer >= box.clear - 0.5, `on ${name} the answer's ink stands ${at.answer}px over the line: ${say(at)}`);
      // and the line under it could not keep it: no whole line is handed over as white
      const next = box.lines.find(w => w.top > end.ink);
      assert.ok(!next || next.ink > box.bar - box.clear - 0.5 * box.S,
        `on ${name} a whole line clear of the bar's line was left out, ${+(box.bar - (next ? next.ink : 0)).toFixed(2)}px over it: ${say(at)}`);
      await session.send("Target.closeTarget", { targetId: made.pop() as string }).catch(() => {});
    }
  });
}

test("the phone page at 390 wide: the card still ends at its typing row", async t => {
  const page = await openPhone(ids["a card"]);
  const at = await column(page, "#pane", 60);
  const type = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("article.box.sel .compose textarea, article.box.sel .compose .cm-content") as HTMLElement).fontSize));
  t.diagnostic(`${say(at)}, the row's type ${type}px`);
  assert.ok(at.over > 5, `the words stand ${at.over}px under the line over the row`);
  assert.ok(at.over < type && at.under < type, `the row's white is more than a line of its ${type}px type: ${say(at)}`);
  assert.ok(Math.abs(at.under - at.over) <= EVEN, `the white under the typed words is not the white over them: ${say(at)}`);
});
