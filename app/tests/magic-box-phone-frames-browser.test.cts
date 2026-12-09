// The phone page's magic box showing a picture, read off the frames a Chromium draws as it
// expands and as it goes back into the drawer, at the Mac app's narrow view (440 by 949, Retina,
// a mouse) (20261208). The box and its green button are drawn on every frame of the way, the
// button inside the box near its bottom right corner, and it lands on the whole window and back
// where it stood in the drawer.
// The phone's box was cut to the rectangle on its way by a clip eased on the compositor, which
// Chromium draws from a mask that waits on the page's thread, a frame or more behind the box's
// moves: as it opened, the box was drawn cut short of its own bar for one to six frames, and its
// bar and both its buttons went missing (5 of 5 tries, 13 frames). It is cut now by four boxes
// round it, only ever slid, as the board's is (boxGlide, card-logic.js), so the cut moves on the
// same frame as the box and its buttons. The box's face and bar are painted magenta here, so its
// drawn extent can be read by colour.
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
const NARROW = { width: 440, height: 949, deviceScaleFactor: 2 };
const SEED = { title: "box expand", items: [
  { id: "b1", bucket: "now", title: "Plan for the shed", project: "facilitator" },
  { id: "b2", bucket: "now", title: "Another card", project: "facilitator" },
] };
// a screenshot-shaped drawing, as the box held in the recording: a grey window with a white sheet in it
const SHOT = `<svg xmlns="http://www.w3.org/2000/svg" width="3024" height="1964"><rect width="3024" height="1964" fill="#d9d6d2"/>` +
  `<rect x="700" y="500" width="1300" height="900" rx="24" fill="#ffffff"/><rect x="760" y="580" width="300" height="60" rx="12" fill="#cfe0ff"/></svg>`;
const ANSWER = "The shed roof is on and passed its check.";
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
  await board.call("POST", "/settings", JSON.stringify({ chimemuted: "1" }));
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

// the phone page in a background tab of its own at the narrow view, on the card, its box out in
// the drawer showing the picture, its face and bar magenta and the picture half faded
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
  await page.setViewport(NARROW);
  await page.goto(board.origin + "/m?box=b1", { waitUntil: "domcontentloaded" });
  // the page's own names, reached by their text (the phone page's script, not this file's)
  await page.waitForFunction("typeof PB !== 'undefined' && PB.drawn && PB.id === 'b1'", { timeout: 20000, polling: 100 });
  await page.addStyleTag({ content: "#mbface, #mbface .mbbar { background: #ff00ff !important } #mbface .mbimg { opacity: .5 !important }" });
  await page.evaluate("if (!(tickets.classList.contains('boxface') && drawerOpen())) drawerKey(null, true)");
  await page.waitForFunction("boxGlides(phoneMagicParts()) && !PB.move", { timeout: 15000, polling: 100 });
  await settle(1800);
  return { page, cdp };
}

// the frames the browser draws from just before the press of the green button to after the box lands
async function press(page: import("puppeteer-core").Page, cdp: import("puppeteer-core").CDPSession) {
  const frames: Buffer[] = [];
  cdp.on("Page.screencastFrame", (f: { data: string; sessionId: number }) => {
    frames.push(Buffer.from(f.data, "base64"));
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: NARROW.width, maxHeight: NARROW.height });
  await settle(400);
  await page.evaluate("PB.el.querySelector('.mbgrow').click()");
  await settle(1100);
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

// a frame read in the page's CSS px: the box as drawn (the magenta's extent) and the centre of
// the green button, or null where none is drawn
interface Drawn { left: number; right: number; top: number; bottom: number; button: { x: number; y: number } | null }
function read(frame: Buffer): Drawn | null {
  const { w, h, bpp, data } = decodePng(frame), k = w / NARROW.width;
  let left = Infinity, right = -1, top = Infinity, bottom = -1, gx = 0, gy = 0, gn = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * bpp, r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > 150 && b > 120 && r - g > 60 && b - g > 40) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      } else if (g > 140 && g - r > 35 && g - b > 20) { gx += x; gy += y; gn++; }
    }
  }
  if (right < 0) return null;
  return { left: left / k, right: (right + 1) / k, top: top / k, bottom: (bottom + 1) / k,
    button: gn >= 10 * k * k ? { x: gx / gn / k, y: gy / gn / k } : null };
}
const near = (a: Drawn, b: Drawn) => Math.abs(a.left - b.left) <= 1.5 && Math.abs(a.right - b.right) <= 1.5 &&
  Math.abs(a.top - b.top) <= 1.5 && Math.abs(a.bottom - b.bottom) <= 1.5;
const show = (d: Drawn | null) => d ? `x ${d.left.toFixed(0)}..${d.right.toFixed(0)} y ${d.top.toFixed(0)}..${d.bottom.toFixed(0)} button ` +
  (d.button ? `${d.button.x.toFixed(1)},${d.button.y.toFixed(1)}` : "missing") : "no box";

// every frame from the press to the landing: the box drawn, and its green button with it, inside
// the drawn box near its bottom right corner. returns the frames on the way, the first and the last
function checkWay(frames: Buffer[], what: string) {
  const drawn = frames.map(read);
  const rest = drawn[0], last = drawn[drawn.length - 1];
  assert.ok(rest && rest.button && last, `${what}: the box at rest and where it ends (${show(rest)}; ${show(last)})`);
  const way = drawn.filter(d => d && !near(d, rest) && !near(d, last)) as Drawn[];
  const faults: string[] = [];
  drawn.forEach((d, i) => {
    if (!d) { faults.push(`frame ${i}: no box drawn`); return; }
    if (!d.button) { faults.push(`frame ${i}: the button missing (${show(d)})`); return; }
    const inRight = d.right - d.button.x, inBottom = d.bottom - d.button.y;
    if (inRight < 2 || inBottom < 2 || inRight > 45 || inBottom > 45)
      faults.push(`frame ${i}: the button ${inRight.toFixed(1)}px in from the right edge and ${inBottom.toFixed(1)}px up from the foot (${show(d)})`);
  });
  assert.deepEqual(faults, [], `${what}: the box drawn without its green button, or the button off its corner`);
  return { way, rest, last };
}

test("expanding in a Chromium, the phone's box is drawn with its green button on every frame, lands on the whole window, and goes back where it stood", async () => {
  const { page, cdp } = await openBox();
  const { way, rest, last } = checkWay(await press(page, cdp), "expanding");
  assert.ok(way.length >= 6, `the expand drawn over several frames (${way.length})`);
  assert.ok(near(last, { left: 0, right: NARROW.width, top: 0, bottom: NARROW.height, button: null }), `it lands on the whole window (${show(last)})`);
  const back = checkWay(await press(page, cdp), "going back");
  assert.ok(back.way.length >= 6, `going back drawn over several frames (${back.way.length})`);
  assert.ok(near(back.last, rest), `it lands where it stood in the drawer (${show(back.last)}; ${show(rest)})`);
});
