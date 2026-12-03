// The green clock in the card's top bar is as tall as the marks beside it, level with them and
// as far from them as they are from each other.
//
// The report pinned here: the clock's digits were
// shorter than the icons, the middle of the digits stood above the middle of the icons, and the
// clock's edge stood closer to the cloud than the cloud stands to the moon, "I SPECIFICALLY SAID
// THEY SHOULD ALWAYS BE EQUIDISTANT". What is read is the drawn ink, from rendered pixels of one
// element at a time at eight times the page's size, never a box: the digits' height against the
// mean height of the cloud, the moon and the cross, the middle of the digits against the middle of
// the three, and every gap edge to edge. The row reads, from the card's left edge, the cross, the moon, the
// cloud and the sun, the history arrows (down, then up) standing at the right end. In Doing the clock
// stands in the sun's seat, at the right end of the marks, and its gap to the cloud is read against the
// gaps between the marks themselves, at "0:47", "2:42" and "12:30" and at every last digit. In
// Docked, Deferred and Done the clock takes its own chip's seat and the marks move around it, in
// their order, so that every gap in the row, the sun's too, is the marks' own gap. With no clock
// the four marks stand one gap apart, the sun's too.
//
// The harness is tests/compose-cdp-fixture.cts, which connects to a browser that is already running
// and makes every tab in the background, silenced. Nothing here launches, activates or closes a
// browser. Without one on the debugging port the checks are skipped.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const zlib: typeof import("node:zlib") = require("node:zlib");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, open, pickDesktopCard, pickPhoneCard } = fixture;

// the drawn edges of one element's ink, in CSS px of the page
interface ClockInk { left: number; right: number; top: number; bottom: number }
interface ClockPng { w: number; h: number; bpp: number; data: Buffer }

// a small PNG decoder: 8 bit, RGB or RGBA, not interlaced, which is what the browser writes
function decodePng(buf: Buffer): ClockPng {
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

// the ink's edges where half of it is covered: the pixels at least half as far from the paper as the
// farthest one is. the paper is the picture's top middle, which is the bar's own white
function inkOf(png: ClockPng, scale: number, originX: number, originY: number): ClockInk | null {
  const { w, h, bpp, data } = png;
  const at = (x: number, y: number) => (y * w + x) * bpp;
  const paper = at(Math.floor(w / 2), 0);
  const far = (x: number, y: number) => {
    const i = at(x, y);
    return Math.max(Math.abs(data[i] - data[paper]), Math.abs(data[i + 1] - data[paper + 1]), Math.abs(data[i + 2] - data[paper + 2]));
  };
  let max = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) max = Math.max(max, far(x, y));
  if (max < 24) return null;
  let l = w, r = -1, t = h, b = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (far(x, y) < max / 2) continue;
    if (x < l) l = x;
    if (x > r) r = x;
    if (y < t) t = y;
    if (y > b) b = y;
  }
  return { left: originX + l / scale, right: originX + (r + 1) / scale, top: originY + t / scale, bottom: originY + (b + 1) / scale };
}

// one element's ink at a time: every mark in the bar is hidden but the one asked for (and, for the
// digits, the colon too, which is narrower and shorter than they are)
const INK_SHEET = `
body[data-inkmode] .topbar *, body[data-inkmode] .topbar *::before, body[data-inkmode] .topbar *::after{visibility:hidden !important}
body[data-inkmode] [data-ink], body[data-inkmode] [data-ink] *, body[data-inkmode] [data-ink]::before, body[data-inkmode] [data-ink]::after,
body[data-inkmode] [data-ink] *::before, body[data-inkmode] [data-ink] *::after{visibility:visible !important}
body[data-inkmode] [data-ink].cardspin{opacity:1 !important}
body[data-inkmode] [data-nocolon] .colon{visibility:hidden !important}
body[data-inkmode] [data-nomark]::after{visibility:hidden !important}
body[data-inkmode] [data-nodigits], body[data-inkmode] [data-nodigits] .colon{-webkit-text-fill-color:transparent !important}
`;

const MARKS = { dock: ".dockbtn", moon: ".arcbtn", cross: ".xbtn", sun: ".sunbtn" } as const;
type Mark = keyof typeof MARKS;

interface ClockRead {
  digits: ClockInk | null;
  clock: ClockInk | null;
  marks: Partial<Record<Mark, ClockInk>>;
  up: ClockInk | null;
  bar: { left: number; right: number };
}

async function readBar(page: ComposeCdpPage): Promise<ClockRead> {
  const geo = await page.evaluate(() => {
    const bar = document.querySelector("article.box.sel .topbar")!.getBoundingClientRect();
    return { x: bar.left, y: bar.top, w: bar.width, h: bar.height };
  });
  // a whole CSS px origin: the browser rounds a clip's own, and the bar's hairline stays out of the picture
  const clip = { x: Math.floor(geo.x), y: Math.floor(geo.y), width: Math.ceil(geo.w), height: Math.floor(geo.h - 3) };
  const one = async (selector: string, noColon: boolean) => {
    await page.evaluate((sel, none) => {
      document.querySelectorAll("[data-ink]").forEach(el => { el.removeAttribute("data-ink"); el.removeAttribute("data-nocolon"); });
      const el = document.querySelector("article.box.sel " + sel)!;
      el.setAttribute("data-ink", "1");
      if (none) el.setAttribute("data-nocolon", "1");
    }, selector, noColon);
    const png = decodePng(Buffer.from(await page.screenshot({ clip, encoding: "binary" })));
    return inkOf(png, png.w / clip.width, clip.x, clip.y);
  };
  await page.evaluate(() => {
    document.body.dataset.inkmode = "1";
    document.getAnimations().forEach(a => { a.pause(); a.currentTime = 0; });
  });
  const read: ClockRead = { digits: await one(".cardspin", true), clock: await one(".cardspin", false), marks: {}, up: null, bar: { left: geo.x, right: geo.x + geo.w } };
  for (const [name, selector] of Object.entries(MARKS) as [Mark, string][]) {
    const ink = await one(selector, false);
    if (ink && ink.right - ink.left < 40) read.marks[name] = ink;   // a mark faded out, or a seat only, is not a mark
  }
  read.up = await one(".histbtn.older", false);
  await page.evaluate(() => {
    delete document.body.dataset.inkmode;
    document.querySelectorAll("[data-ink]").forEach(el => { el.removeAttribute("data-ink"); el.removeAttribute("data-nocolon"); });
  });
  return read;
}

async function api(route: string, body = "") {
  const response = await fetch(fixture.origin() + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}

// the card a check before left held by the agent is answered, so the lane is free to claim again,
// and every card it left is put out of the doing view
async function clearLane() {
  const held = ((await (await fetch(fixture.origin() + "/state")).json()).busy || {}).facilitator;
  if (held) await api(`/reply?box=${held}`, "Released.");
  const state: BrowserFixtureBoardState = await (await fetch(fixture.origin() + "/state")).json();
  for (const box of state.boxes) {
    if (box.project === "facilitator" && box.bg) await api(`/working?box=${box.id}&v=0`);
    if (box.project === "facilitator" && !box.done && !box.parked) await api(`/park?box=${box.id}&v=1`);
  }
}

// a card that has had two answered rounds and waits, not green
async function answeredCard(title: string) {
  await clearLane();
  const made = await api("/create?project=facilitator", title);
  assert.equal(made.status, 200);
  const id: string = made.body.id;
  for (let round = 1; round <= 2; round++) {
    await api(`/send?box=${id}`, `Person message ${round}.`);
    await api(`/reply?box=${id}`, `Reply ${round}.\n\n- one point\n- another point`);
  }
  return id;
}

// the agent takes the card's message: it turns green, and is counted green from now
async function turnGreen(id: string) {
  await api(`/send?box=${id}`, "Please do more.");
  const claim = await (await fetch(fixture.origin() + "/wait?project=facilitator&timeout=5")).json();
  assert.equal(claim.box, id, "the claim was for another card");
  assert.equal((await api(`/ack?project=facilitator&token=${encodeURIComponent(claim.ack)}`)).status, 200);
}

// a card whose agent has taken its message: green, and counted green from now
async function greenCard(title: string) {
  const id = await answeredCard(title);
  await turnGreen(id);
  return id;
}

// the marks beside a clock slide to their places over this long, on the sheet's own curve, when it comes or gains a digit
const slideMs = 440, gentle = "cubic-bezier(.42,.06,.38,1)";

// the page's clock is run ahead of the board's, so the card has been green for as long as is asked. the marks beside it
// have slid to their places by the time it returns, which is what is read
async function showClock(page: ComposeCdpPage, text: string) {
  const [hours, minutes] = text.split(":").map(Number);
  await page.evaluate(total => {
    const w = window as unknown as { __realNow?: () => number };
    if (!w.__realNow) w.__realNow = Date.now.bind(Date);
    const real = w.__realNow;
    Date.now = () => real() + (total * 60 + 5) * 1000;
  }, hours * 60 + minutes);
  await page.waitForFunction(want => {
    const spin = document.querySelector("article.box.sel .cardspin");
    return !!spin && spin.classList.contains("on") && spin.classList.contains("timed") && spin.textContent === want;
  }, { timeout: 15000 }, text);
  await settle(300 + slideMs);
}

// a green card in another section than doing: the board holds a section move until the card is
// answered, so the chips are set as the page sets them for a card standing in that section
async function inSection(page: ComposeCdpPage, section: "docked" | "deferred" | "done") {
  await page.evaluate(name => {
    const box = document.querySelector("article.box.sel")!;
    const chip = { docked: ".dockbtn", deferred: ".arcbtn", done: ".xbtn" }[name];
    const set = () => {
      for (const sel of [".sunbtn", ".dockbtn", ".arcbtn", ".xbtn"]) box.querySelector(sel)!.removeAttribute("aria-disabled");
      box.querySelector(chip)!.setAttribute("aria-disabled", "true");
    };
    set();
    setInterval(set, 50);
    // the board paints the chips from the card's real section each time it draws the card, which is Doing here: the section
    // set above is put back at once, before the rest of that draw reads the bar
    const paint = (window as unknown as Record<string, unknown>).paintSectionChips as (...args: unknown[]) => unknown;
    (window as unknown as Record<string, unknown>).paintSectionChips = function (this: unknown, ...args: unknown[]) {
      const done = paint.apply(this, args);
      set();
      return done;
    };
  }, section);
  await settle(400);
}

// every slide the page gives the bar's marks (an animation on a mark's own translate) is noted, with what it was given
interface SlideNote { mark: string; from: string; to: string; duration: number; easing: string }
async function hookSlides(page: ComposeCdpPage) {
  await page.evaluate(() => {
    const w = window as unknown as { __slides?: SlideNote[]; __animate?: typeof Element.prototype.animate };
    w.__slides = [];
    if (w.__animate) return;
    w.__animate = Element.prototype.animate;
    const original = w.__animate;
    Element.prototype.animate = function (this: Element, frames: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
      const list = Array.isArray(frames) ? frames : [];
      const first = list[0] as Record<string, unknown> | undefined, last = list[list.length - 1] as Record<string, unknown> | undefined;
      if (first && "translate" in first && this.matches(".xbtn, .arcbtn, .dockbtn, .sunbtn")) {
        const opts = (options || {}) as KeyframeAnimationOptions;
        w.__slides!.push({ mark: String(this.className).split(" ")[0], from: String(first.translate), to: String(last!.translate), duration: Number(opts.duration), easing: String(opts.easing) });
      }
      return original.call(this, frames, options);
    } as typeof Element.prototype.animate;
  });
}
async function slidesNoted(page: ComposeCdpPage): Promise<SlideNote[]> {
  return page.evaluate(() => (window as unknown as { __slides: SlideNote[] }).__slides.slice());
}
// the marks of the bar, where each is laid out (no slide in them), from the bar's left edge
const placesOf = (page: ComposeCdpPage) => page.evaluate(() => {
  const bar = document.querySelector("article.box.sel .topbar")!, b = bar.getBoundingClientRect();
  const at = (sel: string) => { const q = bar.querySelector(sel)!.getBoundingClientRect(); return { left: q.left - b.left, right: q.right - b.left }; };
  return { cross: at(".xbtn"), moon: at(".arcbtn"), dock: at(".dockbtn"), sun: at(".sunbtn"), clock: at(".cardspin") };
});

// ---- a paused card -------------------------------------------------------------------------------------------
// the operator lists a card whose workers a handoff stopped as paused: the board keeps it green with its clock held
// (/live-work, "paused"), and the card's clock ends in a pause mark, after the minutes
let liveSeq = 0;
const LIVE_RUN = "c0ffee00c0ffee00c0ffee00c0ffee00";
const live = (body: object) => api("/live-work?project=facilitator", JSON.stringify({ run: LIVE_RUN, seq: ++liveSeq, ...body }));

async function pausedCard(title: string) {
  const id = await answeredCard(title);
  // the agent takes the messages the card holds and answers them, so none is left for another check's /wait to claim
  await turnGreen(id);
  assert.equal((await api(`/reply?box=${id}`, "Done.")).status, 200);
  assert.equal((await live({ cards: [id] })).status, 200);
  assert.equal((await live({ cards: [], paused: [id] })).status, 200);
  return id;
}

// the clock the page shows is written by the test, and the page's own timer is let go, so every last digit can be read
async function paintClock(page: ComposeCdpPage, text: string) {
  await page.waitForFunction(() => {
    const spin = document.querySelector("article.box.sel .cardspin");
    return !!spin && spin.classList.contains("on") && spin.classList.contains("timed") && spin.classList.contains("paused");
  }, { timeout: 15000 });
  await page.evaluate(want => {
    const w = window as unknown as Record<string, unknown>;
    w.spinStamp = () => {};
    const spin = document.querySelector("article.box.sel .cardspin")!;
    (w.clockText as (el: Element, text: string) => void)(spin, want);
    (spin as HTMLElement).dataset.f = want;
    spin.querySelectorAll(".colon.off").forEach(c => c.classList.remove("off"));
    document.getAnimations().forEach(a => { a.finish(); });
  }, text);
  await settle(450 + slideMs);
}

interface PausedRead { digits: ClockInk; mark: ClockInk; clock: ClockInk; marks: Partial<Record<Mark, ClockInk>>; bar: { left: number; right: number } }
async function readPaused(page: ComposeCdpPage): Promise<PausedRead> {
  const geo = await page.evaluate(() => {
    const bar = document.querySelector("article.box.sel .topbar")!.getBoundingClientRect();
    return { x: bar.left, y: bar.top, w: bar.width, h: bar.height };
  });
  const clip = { x: Math.floor(geo.x), y: Math.floor(geo.y), width: Math.ceil(geo.w), height: Math.floor(geo.h - 3) };
  const one = async (selector: string, flags: string[]) => {
    await page.evaluate((sel, set) => {
      document.querySelectorAll("[data-ink]").forEach(el => { for (const a of ["data-ink", "data-nocolon", "data-nomark", "data-nodigits"]) el.removeAttribute(a); });
      const el = document.querySelector("article.box.sel " + sel)!;
      el.setAttribute("data-ink", "1");
      for (const f of set) el.setAttribute(f, "1");
    }, selector, flags);
    const png = decodePng(Buffer.from(await page.screenshot({ clip, encoding: "binary" })));
    return inkOf(png, png.w / clip.width, clip.x, clip.y);
  };
  await page.evaluate(() => { document.body.dataset.inkmode = "1"; });
  const digits = await one(".cardspin", ["data-nomark", "data-nocolon"]);
  const mark = await one(".cardspin", ["data-nodigits"]);
  const clock = await one(".cardspin", []);
  const marks: Partial<Record<Mark, ClockInk>> = {};
  for (const [name, selector] of Object.entries(MARKS) as [Mark, string][]) {
    const ink = await one(selector, []);
    if (ink && ink.right - ink.left < 40) marks[name] = ink;
  }
  await page.evaluate(() => {
    delete document.body.dataset.inkmode;
    document.querySelectorAll("[data-ink]").forEach(el => { for (const a of ["data-ink", "data-nocolon", "data-nomark", "data-nodigits"]) el.removeAttribute(a); });
  });
  assert.ok(digits && mark && clock, "the paused clock's digits, its mark and the two together are drawn");
  return { digits: digits!, mark: mark!, clock: clock!, marks, bar: { left: geo.x, right: geo.x + geo.w } };
}

const round = (n: number) => Math.round(n * 100) / 100;
const gap = (a: ClockInk, b: ClockInk) => round(b.left - a.right);
const midY = (ink: ClockInk) => (ink.top + ink.bottom) / 2;
const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;

let ready = false;
const opened = new Set<ComposeCdpPage>();
// a tab is closed when its check is over: a second phone page opened beside the first has its
// navigation aborted by the first's service worker
async function closeTab(page: ComposeCdpPage) {
  opened.delete(page);
  try { await page.close(); } catch (error) {}
}

before(async () => {
  try { await fixture.start(); ready = true; } catch (error) { ready = false; }
});
after(async () => {
  for (const page of [...opened]) await closeTab(page);
  await fixture.stop();
});

const SURFACES = [
  { name: "mac", viewport: { ...DESKTOP, deviceScaleFactor: 8 }, route: () => "/", pick: pickDesktopCard },
  { name: "phone", viewport: { ...PHONE, deviceScaleFactor: 8 }, route: (id: string) => `/m?box=${id}`, pick: pickPhoneCard },
];

for (const surface of SURFACES) {
  // the card's tab, open on the card; the card is green, or, said not to be, only answered, for the check to turn it green
  const cardOpenAs = async (id: string) => {
    const tab = await open(surface.route(id), surface.viewport, { quiet: true });
    opened.add(tab.page);
    await surface.pick(tab.page, id);
    await tab.page.addStyleTag({ content: INK_SHEET });
    await tab.page.evaluate(() => document.fonts.ready);
    await settle(600);
    return tab.page;
  };
  const cardOpen = async (title: string) => cardOpenAs(await greenCard(title));

  test(`${surface.name}: in doing the clock's digits are as tall as the marks, level with them, and as far from the cloud as the marks are from each other`, async t => {
    if (!ready) return t.skip("no browser on the debugging port");
    const page = await cardOpen(`Clock fit on the ${surface.name}`);
    try {
    // the three named, and a clock of every last digit
    for (const text of ["0:47", "2:42", "12:30", "0:10", "0:11", "0:03", "0:04", "0:05", "0:06", "0:08", "0:09"]) {
      await showClock(page, text);
      const read = await readBar(page);
      const say = `${surface.name} ${text}`;
      const { digits, clock, marks } = read;
      assert.ok(digits && clock && marks.dock && marks.moon && marks.cross, `${say}: a clock and the cloud, the moon and the cross are drawn`);
      const heights = [marks.dock!, marks.moon!, marks.cross!].map(ink => ink.bottom - ink.top);
      const wanted = mean(heights);
      t.diagnostic(JSON.stringify({ say, digitH: round(digits!.bottom - digits!.top), markH: heights.map(round),
        digitMid: round(midY(digits!)), markMid: [marks.dock!, marks.moon!, marks.cross!].map(ink => round(midY(ink))),
        gaps: [gap(marks.cross!, marks.moon!), gap(marks.moon!, marks.dock!), gap(marks.dock!, clock!)] }));
      // as tall as the marks are drawn (their mean height; the cross is drawn shorter than the cloud)
      assert.ok(Math.abs((digits!.bottom - digits!.top) - wanted) <= 0.5,
        `${say}: the digits are ${round(digits!.bottom - digits!.top)} tall and the marks ${round(wanted)} on the mean`);
      // the middle of the digits is the middle of the marks
      const level = mean([marks.dock!, marks.moon!, marks.cross!].map(midY));
      assert.ok(Math.abs(midY(digits!) - level) <= 0.45, `${say}: the digits' middle stands ${round(midY(digits!) - level)} from the marks'`);
      // the marks keep the places they had: their own two gaps are one gap, within the pixel the page is drawn on
      const between = [gap(marks.cross!, marks.moon!), gap(marks.moon!, marks.dock!)];
      assert.ok(Math.abs(between[0] - between[1]) <= 0.75, `${say}: the marks' own gaps are ${between}`);
      // and the clock's gap to the cloud is theirs, edge to edge
      const clockGap = gap(marks.dock!, clock!);
      assert.ok(Math.abs(clockGap - mean(between)) <= 0.6, `${say}: the clock is ${clockGap} from the cloud and the marks ${between} from each other`);
      assert.ok(clock!.right < read.bar.right, `${say}: the clock runs out of the bar's right end`);
    }
    } finally { await closeTab(page); }
  });

  test(`${surface.name}: with no clock the four marks stand one gap apart, the sun's too, cross first, and the arrows stand at the right, down then up`, async t => {
    if (!ready) return t.skip("no browser on the debugging port");
    await clearLane();
    const made = await api("/create?project=facilitator", `Plain card on the ${surface.name}`);
    const id: string = made.body.id;
    for (let r = 1; r <= 2; r++) {
      await api(`/send?box=${id}`, `Person message ${r}.`);
      const claim = await (await fetch(fixture.origin() + "/wait?project=facilitator&timeout=5")).json();
      await api(`/ack?project=facilitator&token=${encodeURIComponent(claim.ack)}`);
      await api(`/reply?box=${id}`, `Reply ${r}.\n\n- one point\n- another point`);
    }
    const tab = await open(surface.route(id), surface.viewport, { quiet: true });
    opened.add(tab.page);
    const page = tab.page;
    try {
      await surface.pick(page, id);
      await page.addStyleTag({ content: INK_SHEET + `body[data-inkmode] .topbar [aria-disabled="true"]{opacity:1 !important}` });
      await page.evaluate(() => document.fonts.ready);
      await settle(600);
      const read = await readBar(page);
      const names = (["cross", "moon", "dock", "sun"] as Mark[]);
      for (const name of names) assert.ok(read.marks[name], `${surface.name}: the ${name} is drawn`);
      const marks = names.map(name => read.marks[name]!);
      const gaps = marks.slice(1).map((ink, i) => gap(marks[i], ink));
      t.diagnostic(JSON.stringify({ surface: surface.name, gaps }));
      for (const g of gaps) assert.ok(Math.abs(g - mean(gaps)) <= 0.9, `${surface.name}: a gap in the row is ${g} (${gaps})`);
      // the arrows: the cross is the first thing in the bar, the up arrow the last, the down arrow between
      const places = await page.evaluate(() => {
        const box = document.querySelector("article.box.sel")!;
        const left = (sel: string) => box.querySelector(sel)!.getBoundingClientRect().left;
        return { cross: left(".xbtn"), sun: left(".sunbtn"), down: left(".histbtn.newer"), up: left(".histbtn.older") };
      });
      assert.ok(places.cross < places.sun && places.sun < places.down && places.down < places.up, `${surface.name}: the places left to right are ${JSON.stringify(places)}`);
      // the arrows hug the right edge as the four marks hug the left: the up arrow's drawn edge is as far from the bar's right edge
      // as the cross's drawn edge is from its left edge, within the pixel the page is drawn on and the half a pixel the two shapes' edges differ by
      assert.ok(read.up && marks[0], `${surface.name}: the up arrow is drawn`);
      const fromLeft = round(marks[0].left - read.bar.left), fromRight = round(read.bar.right - read.up!.right);
      t.diagnostic(JSON.stringify({ surface: surface.name, crossFromLeft: fromLeft, upFromRight: fromRight }));
      assert.ok(Math.abs(fromLeft - fromRight) <= 0.9, `${surface.name}: the cross is drawn ${fromLeft} from the left edge and the up arrow ${fromRight} from the right edge`);
      // and both stand 3.5% of the card's width in from their edges, a share and not a px value
      const share = round((read.bar.right - read.bar.left) * 0.035);
      assert.ok(Math.abs(fromLeft - share) <= 0.9 && Math.abs(fromRight - share) <= 0.9, `${surface.name}: 3.5% of the bar is ${share}, the cross is drawn ${fromLeft} from the left edge and the up arrow ${fromRight} from the right edge`);
    } finally { await closeTab(page); }
  });

  for (const section of ["docked", "deferred", "done"] as const) {
    test(`${surface.name}: in ${section} every gap in the row is the marks' own gap, and the clock is as tall as the marks and level with them`, async t => {
      if (!ready) return t.skip("no browser on the debugging port");
      const page = await cardOpen(`Clock fit in ${section} on the ${surface.name}`);
      try {
        // the marks' own gap, read in Doing on this page
        await showClock(page, "2:42");
        const doing = await readBar(page);
        assert.ok(doing.marks.dock && doing.marks.moon && doing.marks.cross, `${surface.name}: the marks are drawn in doing`);
        const own = mean([gap(doing.marks.cross!, doing.marks.moon!), gap(doing.marks.moon!, doing.marks.dock!)]);
        await inSection(page, section);
        const seat = { docked: "dock", deferred: "moon", done: "cross" }[section] as Mark;
        const order: (Mark | "clock")[] = (["cross", "moon", "dock", "sun"] as Mark[]).map(name => name === seat ? "clock" : name);
        for (const text of ["0:47", "2:42", "12:30"]) {
          await showClock(page, text);
          const read = await readBar(page);
          const say = `${surface.name} ${section} ${text}`;
          const { digits, clock, marks } = read;
          assert.ok(digits && clock, `${say}: a clock is drawn`);
          const items: [Mark | "clock", ClockInk][] = [["clock", clock!]];
          for (const [name, ink] of Object.entries(marks) as [Mark, ClockInk][]) if (name !== seat) items.push([name, ink]);
          items.sort((a, b) => a[1].left - b[1].left);
          // the marks keep their order, the clock in its chip's place
          assert.deepEqual(items.map(([name]) => name), order, `${say}: the row's order`);
          const gaps = items.slice(1).map(([, ink], i) => gap(items[i][1], ink));
          t.diagnostic(JSON.stringify({ say, own: round(own), gaps, clock: [round(clock!.left), round(clock!.right)] }));
          for (const g of gaps) assert.ok(Math.abs(g - own) <= 0.9, `${say}: a gap in the row is ${g} and the marks' own is ${round(own)} (${gaps})`);
          const wanted = mean(items.filter(([name]) => name !== "clock").map(([, ink]) => ink.bottom - ink.top));
          assert.ok(Math.abs((digits!.bottom - digits!.top) - wanted) <= 1.5, `${say}: the digits are ${round(digits!.bottom - digits!.top)} tall and the marks ${round(wanted)}`);
          assert.ok(Math.abs(midY(digits!) - mean(items.filter(([name]) => name !== "clock").map(([, ink]) => midY(ink)))) <= 0.5, `${say}: the digits are not level with the marks`);
          assert.ok(clock!.left > read.bar.left && clock!.right < read.bar.right, `${say}: the clock leaves the bar`);
        }
      } finally { await closeTab(page); }
    });
  }

  // a clock takes more room than the mark it stands in, so the marks on its right slide to their places, and do not jump, when
  // the clock comes, goes or gains a digit (9:59 to 10:00); the marks on its left stay. the slide is the 440ms on the sheet's
  // own curve the card top was approved with
  const MOVERS = { docked: ["sunbtn"], deferred: ["dockbtn", "sunbtn"], done: ["arcbtn", "dockbtn", "sunbtn"] } as const;
  for (const section of ["docked", "deferred", "done"] as const) {
    test(`${surface.name}: in ${section} the marks on the clock's right slide when it comes, gains a digit and goes, and the marks on its left stay`, async t => {
      if (!ready) return t.skip("no browser on the debugging port");
      // the card is answered and open; it turns green once it stands in its section, and its clock comes in at 0:00
      const id = await answeredCard(`Clock slide in ${section} on the ${surface.name}`);
      const page = await cardOpenAs(id);
      try {
        await inSection(page, section);
        await hookSlides(page);
        const before = await placesOf(page);
        // the clock comes, as the card turns green: the marks on its right slide to the room it takes
        await turnGreen(id);
        await showClock(page, "0:00");
        let slides = await slidesNoted(page);
        const say = `${surface.name} ${section}`;
        assert.deepEqual(slides.map(s => s.mark).sort(), [...MOVERS[section]].sort(), `${say}: the marks that slide when the clock comes are ${JSON.stringify(slides)}`);
        for (const slide of slides) {
          assert.equal(slide.duration, slideMs, `${say}: the slide lasts ${slide.duration}`);
          assert.equal(slide.easing, gentle, `${say}: the slide's curve is ${slide.easing}`);
          assert.equal(slide.to, "0 0", `${say}: a slide ends in the mark's own place`);
          assert.ok(parseFloat(slide.from) < -10, `${say}: a mark starts ${slide.from} from its place, which is where it stood before the clock came`);
        }
        await settle(slideMs + 200);
        const nine = await placesOf(page);
        assert.ok(nine.sun.left > before.sun.left + 10, `${say}: the clock made room: the sun stood at ${round(before.sun.left)} and now stands at ${round(nine.sun.left)}`);
        assert.equal(await page.evaluate(() => [...document.querySelectorAll("article.box.sel .topbar > :is(.xbtn, .arcbtn, .dockbtn, .sunbtn)")].map(el => getComputedStyle(el).translate).join()), "none,none,none,none", `${say}: a slide leaves a mark displaced`);
        // the clock counts on to 9:59 in the room it took, and gains a digit at ten hours: the marks on its right slide by about one
        // digit, forward
        await hookSlides(page);
        await showClock(page, "9:59");
        assert.deepEqual(await slidesNoted(page), [], `${say}: a mark slides as the clock counts on within its room`);
        await showClock(page, "10:00");
        slides = await slidesNoted(page);
        assert.deepEqual(slides.map(s => s.mark).sort(), [...MOVERS[section]].sort(), `${say}: the marks that slide when the clock gains a digit are ${JSON.stringify(slides)}`);
        for (const slide of slides) assert.ok(parseFloat(slide.from) < -5 && parseFloat(slide.from) > -10, `${say}: a mark slides ${slide.from} for one more digit`);
        await settle(slideMs + 200);
        const ten = await placesOf(page);
        assert.ok(Math.abs(ten.sun.left - nine.sun.left - (ten.clock.right - nine.clock.right)) <= 0.05, `${say}: the sun's gap to the clock is the same at ten hours`);
        // the clock goes (the card is answered): they slide back
        await hookSlides(page);
        const held = ((await (await fetch(fixture.origin() + "/state")).json()).busy || {}).facilitator;
        assert.ok(held, `${say}: the agent holds the card`);
        await api(`/reply?box=${held}`, "Done.");
        await page.waitForFunction(() => !document.querySelector("article.box.sel .cardspin.on"), { timeout: 15000 });
        await settle(150);
        slides = await slidesNoted(page);
        assert.deepEqual(slides.map(s => s.mark).sort(), [...MOVERS[section]].sort(), `${say}: the marks that slide when the clock goes are ${JSON.stringify(slides)}`);
        for (const slide of slides) assert.ok(parseFloat(slide.from) > 10, `${say}: a mark slides back from ${slide.from}`);
      } finally { await closeTab(page); }
    });
  }

  test(`${surface.name}: in doing, where the clock stands in the sun's seat, no mark slides and the gap on its left stays as it gains a digit`, async t => {
    if (!ready) return t.skip("no browser on the debugging port");
    const page = await cardOpen(`Clock growing in doing on the ${surface.name}`);
    try {
      await hookSlides(page);
      await showClock(page, "9:59");
      const nine = await placesOf(page);
      await showClock(page, "10:00");
      await settle(slideMs + 200);
      const ten = await placesOf(page);
      const say = surface.name;
      assert.deepEqual(await slidesNoted(page), [], `${say}: a mark slides in doing`);
      assert.ok(ten.clock.right - ten.clock.left > nine.clock.right - nine.clock.left + 5, `${say}: the clock grew a digit`);
      assert.ok(Math.abs((ten.clock.left - ten.dock.right) - (nine.clock.left - nine.dock.right)) <= 0.05, `${say}: the gap between the cloud and the clock changed`);
      assert.ok(Math.abs(ten.clock.left - nine.clock.left) <= 0.05, `${say}: the clock's left edge moved`);
    } finally { await closeTab(page); }
  });

  // the mark after the minutes of a paused clock is as tall as the digits, level with the buttons beside it, and one pause gap
  // from the last digit, whatever the digit and the length of the clock; the marks on its right stay one gap away
  test(`${surface.name}: a paused clock ends in the pause mark, as tall as the digits and level with the buttons, one gap after the minutes`, async t => {
    if (!ready) return t.skip("no browser on the debugging port");
    const id = await pausedCard(`Paused clock fit on the ${surface.name}`);
    const page = await cardOpenAs(id);
    try {
      const em = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("article.box.sel .cardspin")!).fontSize));
      for (const text of ["0:47", "2:42", "12:30", "0:10", "0:11", "0:03", "0:05", "0:06", "0:08", "0:09"]) {
        await paintClock(page, text);
        const { digits, mark, clock, marks, bar } = await readPaused(page);
        const say = `${surface.name} ${text}`;
        const levels = [marks.dock, marks.moon, marks.cross].filter(Boolean).map(ink => midY(ink!));
        t.diagnostic(JSON.stringify({ say, digitH: round(digits.bottom - digits.top), markH: round(mark.bottom - mark.top), markW: round(mark.right - mark.left),
          gap: gap(digits, mark), em: round(em), digitMid: round(midY(digits)), markMid: round(midY(mark)), buttons: round(mean(levels)) }));
        // as tall as the digits are drawn (the mark's box stands on the screen's own pixels, a half pixel at a time)
        assert.ok(Math.abs((mark.bottom - mark.top) - (digits.bottom - digits.top)) <= 0.5,
          `${say}: the mark is ${round(mark.bottom - mark.top)} tall and the digits ${round(digits.bottom - digits.top)}`);
        // two bars, taller than wide, as the mock draws them (a 10 by 12 box)
        assert.ok(Math.abs((mark.right - mark.left) / (mark.bottom - mark.top) - 10 / 12) <= 0.12, `${say}: the mark is ${round(mark.right - mark.left)} wide`);
        // on the buttons' middle, within half a pixel, with the digits
        assert.ok(Math.abs(midY(mark) - mean(levels)) <= 0.5, `${say}: the mark's middle stands ${round(midY(mark) - mean(levels))} from the buttons'`);
        assert.ok(Math.abs(midY(digits) - mean(levels)) <= 0.5, `${say}: the digits' middle stands ${round(midY(digits) - mean(levels))} from the buttons'`);
        assert.ok(Math.abs(midY(mark) - midY(digits)) <= 0.5, `${say}: the mark and the digits are not level`);
        // one pause gap, .32 of the size, between the last digit's ink and the mark's, more by the half a pixel the page is drawn on, and
        // by the room a 1 leaves in a column of figures as wide as the others (a tabular 1 stands alone in its seat)
        const between = gap(digits, mark), wanted = em * 0.32;
        const room = text.endsWith("1") ? 2.5 : 1;
        assert.ok(between >= wanted - 0.9 && between <= wanted + room, `${say}: the mark stands ${between} from the digits and one gap is ${round(wanted)}`);
        assert.ok(mark.left > digits.right && clock.right >= mark.right - 0.05 && clock.right <= mark.right + 0.5, `${say}: the clock ends at its mark`);
        assert.ok(clock.right < bar.right, `${say}: the clock runs out of the bar's right end`);
      }
      await live({ cards: [] });
    } finally { await closeTab(page); }
  });

  for (const section of ["docked", "deferred", "done"] as const) {
    test(`${surface.name}: in ${section} the paused clock's mark stands one gap from the next mark, as the marks stand from each other`, async t => {
      if (!ready) return t.skip("no browser on the debugging port");
      const id = await pausedCard(`Paused clock in ${section} on the ${surface.name}`);
      const page = await cardOpenAs(id);
      try {
        await paintClock(page, "2:42");
        const doing = await readPaused(page);
        assert.ok(doing.marks.dock && doing.marks.moon && doing.marks.cross, `${surface.name}: the marks are drawn in doing`);
        const own = mean([gap(doing.marks.cross!, doing.marks.moon!), gap(doing.marks.moon!, doing.marks.dock!)]);
        await inSection(page, section);
        const seat = { docked: "dock", deferred: "moon", done: "cross" }[section] as Mark;
        for (const text of ["0:47", "2:42", "12:30"]) {
          await paintClock(page, text);
          const read = await readPaused(page);
          const say = `${surface.name} ${section} ${text}`;
          // the clock stands in its chip's seat, and the first mark after it is the next in the row (the last mark, or the arrows at the end)
          const after = (Object.entries(read.marks) as [Mark, ClockInk][]).filter(([name, ink]) => name !== seat && ink.left > read.mark.right).sort((a, b) => a[1].left - b[1].left);
          t.diagnostic(JSON.stringify({ say, own: round(own), next: after.map(([name, ink]) => [name, gap(read.mark, ink)]) }));
          assert.ok(after.length >= 1, `${say}: a mark stands after the clock`);
          assert.ok(Math.abs(gap(read.mark, after[0][1]) - own) <= 0.9, `${say}: the next mark is ${gap(read.mark, after[0][1])} from the pause mark and the marks' own gap is ${round(own)}`);
          const levels = [read.marks.dock, read.marks.moon, read.marks.cross].filter(Boolean).map(ink => midY(ink!));
          assert.ok(Math.abs(midY(read.mark) - mean(levels)) <= 0.5, `${say}: the pause mark is level with the buttons`);
          assert.ok(read.clock.left > read.bar.left && read.clock.right < read.bar.right, `${say}: the clock leaves the bar`);
        }
        await live({ cards: [] });
      } finally { await closeTab(page); }
    });
  }
}
