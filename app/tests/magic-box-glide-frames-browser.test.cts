// The magic box showing a picture, read off the frames the browser draws as it expands, as it is
// turned round on its way, and as it goes back beside its card, at the Mac window the fault was
// recorded at (1512 by 949, Retina) (20261207). Its far edges and the green button riding its top
// right corner keep step on every frame: the button stays the same way in from the box's right
// edge, the box never reaches past where either of its two places reach, and it lands where it is
// laid out.
// The box was cut to the rectangle on its way by a clip eased on the compositor. Such a clip is
// drawn from a mask that waits on the page's thread, a frame or more behind the box's moves, so the
// box was drawn short of its far edges and the green button went missing for most of the way; and
// Chromium 152 (the Mac app's) drew the clip's px at half their depth, so the box's white ran on
// past it to the right and down. The board's box is now cut by four boxes round it, only ever slid,
// so the cut moves on the same frame as the box and its button (boxGlide, card-logic.js). The half
// depth is only drawn by Chromium 152, which the test Chrome is not; the lag is drawn by every one.
// The box's face and bar are painted magenta here, so its drawn extent can be read by colour.
//
// BROWSER TEST. Nothing here launches a browser: it connects to the test Chrome already running with
// a remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 unless set), opens a background tab
// of its own, never brings one forward, closes only that, and leaves the browser running. The page
// makes no sound; the board is the harness's own copy on a free port, its startup sound marked played.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, afterEach, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const EXTRA = ["board-settings.js", "mac-phone-view.js", "board-line.js", "board-line-worker.js", "magic-box.js",
  "hover-labels.js", "home-widgets.js", "home-widgets.css"].filter(n => fs.existsSync(path.join(__dirname, "..", n)));
const MAC = { width: 1512, height: 949, deviceScaleFactor: 2 };
const SEED = { title: "box expand", items: [
  { id: "b1", bucket: "now", title: "Plan for the shed", project: "facilitator" },
  { id: "b2", bucket: "now", title: "Another card", project: "facilitator" },
] };
// a screenshot-shaped drawing, as the box held in the recording: a grey window with a white sheet in it
const SHOT = `<svg xmlns="http://www.w3.org/2000/svg" width="3024" height="1964"><rect width="3024" height="1964" fill="#d9d6d2"/>` +
  `<rect x="700" y="500" width="1300" height="900" rx="24" fill="#ffffff"/><rect x="760" y="580" width="300" height="60" rx="12" fill="#cfe0ff"/></svg>`;
const ANSWER = "The shed roof is on and passed its check.\n\nWhat's left is the paint on the front door.";
const settle: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
const made: string[] = [];

before(async () => {
  try {
    browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  } catch (error) {
    throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${(error as Error).message}`);
  }
  session = await browser.target().createCDPSession();
  board = await startBoard({ seed: SEED, extra: EXTRA,
    prepare: async ({ data }) => { fs.writeFileSync(path.join(data, "startup-sound.json"), '{"played":"2026-01-01T00:00:00","by":"page"}\n'); } });
  await board.call("POST", "/settings", JSON.stringify({ chimemuted: "1", posthog: "0" }));
  await board.call("POST", "/reply?box=b1", ANSWER);
  assert.equal((await board.call("POST", "/magic?box=b1&kind=image&title=Phones%20list", SHOT)).status, 200);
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

// the board in a background tab of its own at the Mac's window size, the card open, its box showing the
// picture beside it, its face and bar magenta
async function openBox() {
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", background: true, newWindow: false });
  made.push(targetId);
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId);
  const page = await target.page() as import("puppeteer-core").Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.evaluateOnNewDocument(() => {
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    (window as unknown as Record<string, unknown>).AudioContext = undefined;
    (window as unknown as Record<string, unknown>).webkitAudioContext = undefined;
  });
  await page.setViewport(MAC);
  await page.goto(board.origin + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.classList.contains("layout-ready") && lastState !== null);
  await page.evaluate(() => { setHome(false); select("b1"); });
  await page.waitForFunction(() => {
    const box = document.getElementById("magicbox") as HTMLElement, img = box.querySelector(".mbimg") as HTMLImageElement | null;
    return box.classList.contains("on") && box.style.visibility !== "hidden" && !!img && img.naturalWidth > 0;
  }, { timeout: 15000 });
  await page.addStyleTag({ content: "#magicbox, #magicbox .mbbar { background: #ff00ff !important }" });
  await settle(1500);
  return { page, cdp };
}

// the frames the browser draws from just before the press to after the box lands. hold: the
// page's thread kept busy that long at once after the press. turn: the green button pressed
// again that long after the first, which turns the box round on its way
async function press(page: import("puppeteer-core").Page, cdp: import("puppeteer-core").CDPSession, hold = 0, turn = 0) {
  const frames: Buffer[] = [];
  cdp.on("Page.screencastFrame", (f: { data: string; sessionId: number }) => {
    frames.push(Buffer.from(f.data, "base64"));
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: MAC.width, maxHeight: MAC.height });
  await settle(400);
  await page.evaluate((hold: number, turn: number) => {
    const grow = document.querySelector("#magicbox .mbgrow") as HTMLElement;
    grow.click();
    if (hold) setTimeout(() => { const end = performance.now() + hold; while (performance.now() < end) { /* busy */ } }, 0);
    if (turn) setTimeout(() => grow.click(), turn);
  }, hold, turn);
  await settle(1000 + hold + turn);
  await cdp.send("Page.stopScreencast");
  cdp.removeAllListeners("Page.screencastFrame");
  return frames;
}

// a small PNG decoder: 8 bit, RGB or RGBA, not interlaced, which is what the browser writes
interface Png { w: number; h: number; bpp: number; data: Buffer }
function decodePng(buf: Buffer): Png {
  let pos = 8, w = 0, h = 0, depth = 0, kind = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; kind = data[9]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  assert.ok(depth === 8 && (kind === 2 || kind === 6), `a picture of an unexpected kind: ${depth} bit, type ${kind}`);
  const bpp = kind === 6 ? 4 : 3, stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}

// a frame read in the window's CSS px: the box's face as drawn (the magenta's extent, under the
// board's top bar) and the centre of the green button, or null where none is drawn
interface Drawn { left: number; right: number; top: number; bottom: number; button: { x: number; y: number } | null }
function read(frame: Buffer): Drawn | null {
  const { w, h, bpp, data } = decodePng(frame), k = w / MAC.width;
  let left = Infinity, right = -1, top = Infinity, bottom = -1, gx = 0, gy = 0, gn = 0;
  for (let y = Math.round(40 * k); y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * bpp, r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > 150 && b > 120 && r - g > 60 && b - g > 40) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      } else if (g > 140 && g - r > 35 && g - b > 20 && x > 300 * k) { gx += x; gy += y; gn++; }
    }
  }
  if (right < 0) return null;
  return { left: left / k, right: (right + 1) / k, top: top / k, bottom: (bottom + 1) / k,
    button: gn >= 12 * k * k ? { x: gx / gn / k, y: gy / gn / k } : null };
}
const near = (a: Drawn, b: Drawn) => Math.abs(a.left - b.left) <= 1.5 && Math.abs(a.right - b.right) <= 1.5 &&
  Math.abs(a.top - b.top) <= 1.5 && Math.abs(a.bottom - b.bottom) <= 1.5;
const show = (d: Drawn | null) => d ? `x ${d.left.toFixed(0)}..${d.right.toFixed(0)} y ${d.top.toFixed(0)}..${d.bottom.toFixed(0)} button ` +
  (d.button ? `${d.button.x.toFixed(1)},${d.button.y.toFixed(1)}` : "missing") : "no box";

// every frame from the press to the landing: the button drawn and its gap to the box's right edge
// within a few px of the gap at rest, and no edge past where either place reaches. returns the
// frames on the way, the first and the last
function checkWay(frames: Buffer[], what: string) {
  const drawn = frames.map(read);
  const rest = drawn[0], last = drawn[drawn.length - 1];
  assert.ok(rest && rest.button && last, `${what}: the box at rest and where it ends (${show(rest)}; ${show(last)})`);
  const gap = rest.right - rest.button.x;
  assert.ok(gap > 10 && gap < 24, `${what}: the button rides the box's top right corner at rest (${gap.toFixed(1)}px in)`);
  const way = drawn.filter(d => d && !near(d, rest) && !near(d, last)) as Drawn[];
  const reach = { right: Math.max(...drawn.map(d => d ? d.right : 0)), bottom: Math.max(...drawn.map(d => d ? d.bottom : 0)) };
  const faults: string[] = [];
  drawn.forEach((d, i) => {
    if (!d) { faults.push(`frame ${i}: no box drawn`); return; }
    if (!d.button) { faults.push(`frame ${i}: ${show(d)}`); return; }
    const g = d.right - d.button.x;
    if (Math.abs(g - gap) > 2.5) faults.push(`frame ${i}: the button ${g.toFixed(1)}px in from the right edge, ${gap.toFixed(1)} at rest (${show(d)})`);
  });
  assert.deepEqual(faults, [], `${what}: the box's far edge and its green button out of step`);
  return { way, rest, last, reach };
}

test("expanding, the box's right edge and its green button keep step on every frame, and the box lands full window", async () => {
  const { page, cdp } = await openBox();
  const { way, rest, last, reach } = checkWay(await press(page, cdp), "expanding");
  assert.ok(way.length >= 6, `the expand drawn over several frames (${way.length})`);
  assert.ok(last.right - last.left > 1200 && last.bottom - last.top > 800, `it lands expanded (${show(last)})`);
  assert.ok(reach.right <= Math.max(rest.right, last.right) + 1 && reach.bottom <= Math.max(rest.bottom, last.bottom) + 1,
    `never past where either place reaches (${reach.right.toFixed(0)}, ${reach.bottom.toFixed(0)})`);
  // and back beside its card the same way
  const back = checkWay(await press(page, cdp), "going back");
  assert.ok(back.way.length >= 6, `going back drawn over several frames (${back.way.length})`);
  assert.ok(near(back.last, rest), `it lands where it stood (${show(back.last)}; ${show(rest)})`);
});

test("with the page's thread busy as it sets off, the box and its button still keep step", async () => {
  const { page, cdp } = await openBox();
  const { way, last } = checkWay(await press(page, cdp, 150), "expanding, the page busy");
  assert.ok(way.length >= 4, `the expand drawn over several frames while the page is busy (${way.length})`);
  assert.ok(last.right - last.left > 1200, `it lands expanded (${show(last)})`);
});

test("turned round on its way, the box keeps step and lands back beside its card", async () => {
  const { page, cdp } = await openBox();
  const frames = await press(page, cdp, 0, 130);
  const { rest, last } = checkWay(frames, "turned round");
  assert.ok(near(last, rest), `it lands where it stood (${show(last)}; ${show(rest)})`);
  // and it got some way out first
  const widest = Math.max(...frames.map(read).map(d => d ? d.right - d.left : 0));
  assert.ok(widest > rest.right - rest.left + 100, `it had set off before it turned (${widest.toFixed(0)}px wide at most)`);
});
