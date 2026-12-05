// Pinned tickets in the real pages, on the Mac (index.html) and the phone (m.html), against a copy of the
// board: the strip under the names and over the list in every section; pinning and unpinning each way
// (on the Mac the pin that shows under the pointer and a right click; on the phone a long press); the
// open card's top bar with no pin of its own on either page; a pinned card from any section, in the order it was pinned;
// the Mac and the phone agreeing, since the board keeps the pin; a card put in Done or in the Bin, or
// deleted, leaving the strip; the list as it is with no pin; and the gap from the names to the strip and
// from the strip to the list being the one size, as the approved mock has them.
//
// Nothing here launches a browser: it connects to the test Chrome already running with a remote debugging
// port (CHROME_CDP_URL, http://127.0.0.1:9222 unless set), opens background windows of its own with
// Target.createTarget, never brings one forward, silences every page before it loads, closes only its own,
// clears what the board copy's pages kept for its own origin and leaves the browser running. Port 8877 is
// never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

type Page = import("puppeteer-core").Page;
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const EXTRA = ["board-settings.js", "mac-phone-view.js", "board-line.js", "board-line-worker.js", "magic-box.js",
  "hover-labels.js", "home-widgets.js", "home-widgets.css", "dictation.js", "dictation-worklet.js", "folder-picker.js",
  "folder-picker.css", "m-splash.js"];
// no sound from the page, whatever it asks for: pages played on a speaker once
const SILENCE = `
  HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };
  for (const n of ["AudioContext", "webkitAudioContext"]) { if (window[n]) { window[n] = class { constructor(){ this.state = "closed"; this.destination = {}; this.currentTime = 0; }
    createGain(){ return { gain: { value: 0, setValueAtTime(){}, linearRampToValueAtTime(){}, exponentialRampToValueAtTime(){} }, connect(){} }; }
    createOscillator(){ return { frequency: { setValueAtTime(){}, exponentialRampToValueAtTime(){} }, connect(){}, start(){}, stop(){}, type: "sine" }; }
    resume(){ return Promise.resolve(); } close(){ return Promise.resolve(); } suspend(){ return Promise.resolve(); } }; } }
`;
const MAC = { width: 1512, height: 982, deviceScaleFactor: 1 };
const PHONE = { width: 375, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const settle: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
const made: string[] = [];
const cards: Record<string, string> = {};   // a card's name here -> its id on the board

async function api(route: string, body = "") {
  const r = await board.call("POST", route, body);
  return { status: r.status, body: r.text ? JSON.parse(r.text) : null };
}
const pins = async () => ((await (await fetch(board.origin + "/state")).json()) as { boxes: { id: string; pinnedTs: number; done: boolean }[] }).boxes
  .filter(b => b.pinnedTs > 0 && !b.done).sort((a, b) => a.pinnedTs - b.pinnedTs).map(b => b.id);
const pinnedNames = async () => (await pins()).map(id => Object.keys(cards).find(k => cards[k] === id) || id);
async function card(name: string, how: "doing" | "docked" | "deferred" | "done" = "doing") {
  const id = (await api("/create?project=facilitator", name)).body.id as string;
  await api(`/reply?box=${id}`, "An answer to " + name);
  if (how === "docked") await api(`/dock?box=${id}&v=1`);
  if (how === "deferred") await api(`/park?box=${id}&v=1`);
  if (how === "done") await api(`/done?box=${id}&v=1`);
  cards[name] = id;
  return id;
}
async function unpinAll() { for (const id of await pins()) await api(`/pin?box=${id}&v=0`); }

before(async () => {
  try {
    browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  } catch (error) {
    throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${(error as Error).message}`);
  }
  session = await browser.target().createCDPSession();
  board = await startBoard({ extra: EXTRA, config: { compose_format_default: false } });
  await fetch(board.origin + "/settings", { method: "POST", body: JSON.stringify({ chimemuted: "1" }) });
  for (const name of ["Alpha card", "Bravo card", "Charlie card", "Delta card", "Echo card", "Foxtrot card"]) await card(name);
  await card("Golf docked", "docked");
  await card("Hotel deferred", "deferred");
  await card("India done", "done");
});
after(async () => {
  for (const targetId of made) await session.send("Target.closeTarget", { targetId }).catch(() => {});
  if (session && board) await session.send("Storage.clearDataForOrigin", { origin: board.origin, storageTypes: "all" }).catch(() => {});
  if (session) await session.detach().catch(() => {});
  if (browser) await browser.disconnect();
  if (board) await board.stop();
});

async function open(viewport: typeof MAC | typeof PHONE, url: string, drawn = "#tiksheet .trow") {
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", newWindow: false, background: true });
  made.push(targetId);
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId);
  const page = await target.page() as Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(SILENCE);
  // a page starts as a first visit does: what an earlier page left in this origin (the section it was on) is not its own
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch { /* none kept */ } });
  await page.goto(board.origin + url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction((drawn: string) => !document.getElementById("loading") && document.querySelector(drawn), { timeout: 20000 }, drawn);
  await settle(900);
  return { page, cdp };
}
const MAC2 = { ...MAC, deviceScaleFactor: 2 };   // the gaps are read off the picture, to the half pixel
const mac = (viewport: typeof MAC = MAC) => open(viewport, "/");
async function phone() {
  // the phone draws the list only while it is out: the page is up when its first card is
  const p = await open(PHONE, "/m", "#cards .box");
  await p.page.evaluate(() => document.getElementById("tikbtn")!.click());   // the card list, which is where the strip stands
  await p.page.waitForFunction(() => document.getElementById("tickets")!.classList.contains("drawer-settled"), { timeout: 8000 });
  await settle(300);
  return p;
}
async function close(p: { page: Page }) {
  const id = (p.page.target() as unknown as { _targetId: string })._targetId;
  await session.send("Target.closeTarget", { targetId: id }).catch(() => {});
}
// the cards in the strip, by title, as the page draws them
const stripTitles = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#tikpins > .trow .ttl")].map(t => t.textContent!));
const stripShown = (page: Page, want: string[]) => page.waitForFunction((want: string[]) =>
  JSON.stringify([...document.querySelectorAll("#tikpins > .trow .ttl")].map(t => t.textContent)) === JSON.stringify(want), { timeout: 8000, polling: 100 }, want)
  .catch(async () => { throw new Error("the strip was not " + JSON.stringify(want) + " but " + JSON.stringify(await stripTitles(page))); });
const listTitles = (page: Page, view = "todo") => page.evaluate((view: string) =>
  [...document.querySelectorAll(`#tiksheet .tikpane[data-view="${view}"] .trow .ttl`)].map(t => t.textContent!), view);
// where a row's pin stands, in the page: in the paper left of the ticket, centred on it
const pinSpot = async (page: Page, title: string) => {
  await page.evaluate((title: string) => [...document.querySelectorAll<HTMLElement>("#tiklist .trow")].find(r => r.querySelector(".ttl")!.textContent === title)!
    .scrollIntoView({ block: "center", behavior: "instant" }), title);
  await settle(250);   // the scroll's own event has come, which would put a menu away
  return pinSpotAt(page, title);
};
// the card of a ticket opened by a click on it, which is tried again where the page was still settling its first draw
async function openByClick(page: Page, title: string) {
  for (let tries = 0; tries < 4; tries++) {
    const at = await pinSpot(page, title);
    await page.mouse.click(at.title.x, at.title.y);
    const opened = await page.waitForFunction((title: string) => document.querySelector(".box.sel .title")?.textContent === title, { timeout: 2000 }, title).then(() => true, () => false);
    if (opened) return;
  }
  throw new Error("the ticket " + title + " did not open its card");
}
const pinSpotAt = (page: Page, title: string) => page.evaluate((title: string) => {
  const row = [...document.querySelectorAll<HTMLElement>("#tiklist .trow")].find(r => r.querySelector(".ttl")!.textContent === title)!;
  const r = row.getBoundingClientRect(), a = row.querySelector(".pinmark")!.getBoundingClientRect();
  const size = parseFloat(getComputedStyle(row.querySelector(".pinmark")!, "::before").width);
  return { pin: { x: a.left + size / 2, y: (a.top + a.bottom) / 2 }, gap: r.left - (a.left + size), row: { x: r.left + 40, y: (r.top + r.bottom) / 2 }, title: { x: r.left + 60, y: r.top + r.height / 3 } };
}, title);
const pseudo = (page: Page, title: string) => page.evaluate((title: string) => {
  const row = [...document.querySelectorAll<HTMLElement>("#tiklist .trow")].find(r => r.querySelector(".ttl")!.textContent === title)!;
  const mark = row.querySelector(".pinmark")!, cs = getComputedStyle(mark, "::before"), r = row.getBoundingClientRect(), m = mark.getBoundingClientRect();
  const t = row.querySelector(".ttl")!.getBoundingClientRect();
  return { content: cs.content, width: parseFloat(cs.width) || 0, opacity: Number(cs.opacity), pinned: row.classList.contains("pinned"),
    gap: r.left - (m.left + parseFloat(cs.width)), rowMid: (r.top + r.bottom) / 2, pinMid: (m.top + m.bottom) / 2, titleMid: (t.top + t.bottom) / 2 };
}, title);
// the same two gaps from the page's own boxes (the baseline is where a probe of no size, put in the name, stands)
const boxGaps = async (page: Page) => {
  await page.evaluate(() => document.querySelector('#tiksheet .tikpane[data-view="todo"]')!.scrollTo({ top: 0, behavior: "instant" }));
  await settle(300);
  return boxGapsNow(page);
};
const boxGapsNow = (page: Page) => page.evaluate(() => {
  const name = document.getElementById("tv-docked")!, probe = document.createElement("span");
  probe.style.cssText = "display:inline-block;width:0;height:0";
  name.appendChild(probe);
  const baseline = probe.getBoundingClientRect().bottom;
  probe.remove();
  const strip = [...document.querySelectorAll("#tikpins > .trow")].map(r => r.getBoundingClientRect());
  const first = document.querySelector('#tiksheet .tikpane[data-view="todo"]')!.querySelector(".trow, .qkid")!.getBoundingClientRect();
  return { above: strip[0].top - baseline, below: first.top - strip[strip.length - 1].bottom };
});
// the gap from the names to the strip and the gap from the strip to the list as the picture shows them, the way the
// approved mock was measured: from the foot of the ink of a name (Docked has no letter that hangs) to the first
// pixel of the strip's first row's edge, and from the last pixel of the strip's last row (its edge and its faint
// shade) to the first pixel of the list's first ticket, a pixel counting where it is darker than the paper under
// it. sep is the one size both are meant to be, 2.5 of a ticket gap
async function gaps(page: Page) {
  // the list at its top, where its first ticket stands under the strip, and nothing moving: the list may still be
  // settling from the tap that opened a card
  await page.evaluate(() => document.querySelector('#tiksheet .tikpane[data-view="todo"]')!.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === "running"), { timeout: 8000, polling: 100 });
  await settle(300);
  const dsf = await page.evaluate(() => devicePixelRatio);
  const geo = await page.evaluate(() => {
    const r = (el: Element) => el.getBoundingClientRect().toJSON();
    const pane = document.querySelector('#tiksheet .tikpane[data-view="todo"]')!;
    return { docked: r(document.getElementById("tv-docked")!), strip: [...document.querySelectorAll("#tikpins > .trow")].map(r),
      list: r(pane.querySelector(".trow, .qkid")!), sep: 2.5 * parseFloat(getComputedStyle(pane).rowGap) };
  });
  const png = Buffer.from(await page.screenshot({ type: "png" })).toString("base64");
  const read = await page.evaluate(async (png: string, g: typeof geo, s: number) => {
    const img = new Image(); img.src = "data:image/png;base64," + png; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const x = c.getContext("2d")!; x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data;
    const L = (px: number, py: number) => { const i = (py * img.width + px) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
    let base = -1;
    for (let y = Math.round(g.docked.top * s); y < Math.round(g.docked.bottom * s) + 4; y++)
      for (let xx = Math.round(g.docked.left * s); xx < Math.round(g.docked.right * s); xx++) if (L(xx, y) < 170) { base = y; break; }
    const first = g.strip[0], last = g.strip[g.strip.length - 1];
    const cx = Math.round((first.left + 5) * s), edge = (y: number) => L(cx, y) < 232;
    let top = -1; for (let y = base + 1; y < Math.round(first.bottom * s); y++) if (edge(y)) { top = y; break; }
    let foot = -1; for (let y = Math.round((last.bottom + 3) * s); y > Math.round((last.top + 3) * s); y--) if (edge(y)) { foot = y; break; }
    let next = -1; for (let y = foot + 1; y < Math.round((g.list.top + 6) * s); y++) if (edge(y)) { next = y; break; }
    return { above: (top - base - 1) / s, below: (next - foot - 1) / s, found: base > 0 && top > 0 && foot > 0 && next > 0 };
  }, png, geo, dsf);
  assert.equal(read.found, true, "the picture shows the names, the strip and the list: " + JSON.stringify({ read, docked: geo.docked, first: geo.strip[0], list: geo.list, dsf }));
  return { above: read.above, below: read.below, sep: geo.sep, rows: geo.strip.length };
}

test("with no pin the list is as it was: no strip, no room taken, the thin line under the names still drawn", async () => {
  await unpinAll();
  for (const [name, p] of [["Mac", await mac()], ["phone", await phone()]] as const) {
    const r = await p.page.evaluate(() => {
      const strip = document.getElementById("tikpins")!, list = document.getElementById("tiklist")!;
      const line = getComputedStyle(document.getElementById("tikhead")!, "::after");
      return { stripDisplay: getComputedStyle(strip).display, onList: list.classList.contains("pins"), stripHeight: strip.getBoundingClientRect().height,
        line: line.display !== "none" && parseFloat(line.borderTopWidth) > 0, rows: document.querySelectorAll("#tikpins > .trow").length };
    });
    assert.deepEqual(r, { stripDisplay: "none", onList: false, stripHeight: 0, line: true, rows: 0 }, name);
    await close(p);
  }
});

test("Mac: a pin shows under the pointer on a ticket, and pressing it pins the card, and the pinned row's pin unpins it", async () => {
  await unpinAll();
  const { page } = await mac();
  const at = await pinSpot(page, "Charlie card");
  assert.equal((await pseudo(page, "Charlie card")).opacity, 0, "no pin on a ticket the pointer is not over");
  await page.mouse.move(at.row.x, at.row.y);
  await settle(300);
  const hint = await pseudo(page, "Charlie card");
  assert.ok(Math.abs(hint.opacity - .4) < .02, "a pin shows, at 40%, as the pointer comes over the ticket: " + hint.opacity);
  assert.ok(Math.abs(hint.width - 12.5) < .1, "the pin is 12.5 px: " + hint.width);
  assert.ok(Math.abs(hint.gap - 8) < 1.1, "8 px of paper between the pin and the ticket: " + hint.gap);
  assert.ok(Math.abs(hint.pinMid - hint.rowMid) < .6 && Math.abs(hint.pinMid - hint.titleMid) < .6, "centred on the ticket and its title");
  await page.mouse.move(at.pin.x, at.pin.y);
  await settle(200);
  assert.equal(await page.evaluate(() => !!document.querySelector(".trow.pinhot")), true, "and darker while the pointer is on it");
  await page.mouse.click(at.pin.x, at.pin.y);
  await stripShown(page, ["Charlie card"]);
  assert.deepEqual(await pinnedNames(), ["Charlie card"], "the board holds it");
  assert.ok(!(await listTitles(page)).includes("Charlie card"), "the section no longer lists it");
  // the pinned row's own pin
  const again = await pinSpot(page, "Charlie card");
  const lit = await pseudo(page, "Charlie card");
  assert.equal(lit.pinned, true);
  assert.ok(Math.abs(lit.opacity - .75) < .02, "a pinned row always wears its pin, at 75%: " + lit.opacity);
  assert.ok(Math.abs(lit.pinMid - lit.rowMid) < .6 && Math.abs(lit.pinMid - lit.titleMid) < .6, "centred on the short row and its title");
  await page.mouse.click(again.pin.x, again.pin.y);
  await stripShown(page, []);
  assert.deepEqual(await pins(), []);
  assert.ok((await listTitles(page)).includes("Charlie card"), "it is back in its section");
  await close({ page });
});

test("Mac: a right click on a ticket offers Pin, on a pinned one Unpin, and on one in Done nothing", async () => {
  await unpinAll();
  const { page } = await mac();
  const at = await pinSpot(page, "Delta card");
  await page.mouse.click(at.title.x, at.title.y, { button: "right" });
  await settle(300);
  const menu = await page.evaluate(() => { const m = document.getElementById("pinmenu")!; return { on: m.classList.contains("on"), text: m.textContent, items: m.querySelectorAll("[role=menuitem]").length }; });
  assert.deepEqual(menu, { on: true, text: "Pin", items: 1 });
  await page.click("#pinmenu .pinrow");
  await stripShown(page, ["Delta card"]);
  assert.equal(await page.evaluate(() => document.getElementById("pinmenu")!.classList.contains("on")), false, "the menu is put away");
  const strip = await pinSpot(page, "Delta card");
  await page.mouse.click(strip.title.x, strip.title.y, { button: "right" });
  await settle(300);
  assert.equal(await page.evaluate(() => document.getElementById("pinmenu")!.textContent), "Unpin");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.getElementById("pinmenu")!.classList.contains("on")), false, "Escape puts it away");
  await page.mouse.click(strip.title.x, strip.title.y, { button: "right" });
  await settle(300);
  await page.click("#pinmenu .pinrow");
  await stripShown(page, []);
  // a card in Done cannot be pinned, so its ticket offers nothing
  await page.evaluate(() => { document.getElementById("tik-page")!.click(); });
  await settle(400);
  await page.evaluate(() => document.getElementById("tv-done")!.click());
  await settle(700);
  const done = await pinSpot(page, "India done");
  await page.mouse.click(done.title.x, done.title.y, { button: "right" });
  await settle(300);
  assert.equal(await page.evaluate(() => document.getElementById("pinmenu")!.classList.contains("on")), false);
  await close({ page });
});

test("Mac: the open card's top bar has no pin, only the history control and the four chips", async () => {
  await unpinAll();
  const { page } = await mac();
  await openByClick(page, "Echo card");
  const bar = await page.evaluate(() => {
    const top = document.querySelector<HTMLElement>(".box.sel .topbar")!;
    return { kids: [...top.children].map(c => c.className.split(" ")[0]), pins: top.querySelectorAll(".pinbtn, [aria-label*='pin this card'], [aria-label*='unpin this card']").length,
      areas: getComputedStyle(top).gridTemplateAreas, columns: getComputedStyle(top).gridTemplateColumns.split(" ").length };
  });
  assert.equal(bar.pins, 0, "no pin in the bar");
  assert.ok(!bar.kids.includes("pinbtn"), "no pin among the bar's items: " + bar.kids);
  assert.equal(bar.areas, '"hist sun dock moon cross"');
  assert.equal(bar.columns, 5, "the history control's column and the four chips'");
  await close({ page });
});

test("Mac: the strip holds the pinned cards from every section, in the order they were pinned, short and with their pins; a row opens its card", async () => {
  await unpinAll();
  const { page } = await mac();
  for (const name of ["Golf docked", "Alpha card", "Hotel deferred"]) { await api(`/pin?box=${cards[name]}&v=1`); await settle(30); }
  await stripShown(page, ["Golf docked", "Alpha card", "Hotel deferred"]);
  // in every section of the list
  for (const view of ["tv-todo", "tv-docked"]) {
    await page.evaluate((view: string) => document.getElementById(view)!.click(), view);
    await settle(500);
    assert.deepEqual(await stripTitles(page), ["Golf docked", "Alpha card", "Hotel deferred"], view + ": the same strip in every section");
  }
  assert.ok(!(await listTitles(page, "docked")).includes("Golf docked"), "the docked card is in the strip and not in Docked's list");
  await page.evaluate(() => document.getElementById("tv-todo")!.click());
  await settle(500);
  const geo = await page.evaluate(() => {
    const strip = [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")], plain = document.querySelector<HTMLElement>("#tiksheet .tikpane .trow")!;
    return { heights: strip.map(r => Math.round(r.getBoundingClientRect().height * 10) / 10), plain: Math.round(plain.getBoundingClientRect().height * 10) / 10,
      agent: strip.some(r => r.querySelector(".teng")), pinned: strip.every(r => r.classList.contains("pinned")),
      oneLine: strip.every(r => r.querySelector(".ttl")!.getBoundingClientRect().height < 30), left: strip.map(r => Math.round(r.getBoundingClientRect().left)) };
  });
  assert.equal(geo.agent, false, "no agent's name on a short row");
  assert.equal(geo.pinned, true);
  assert.equal(geo.oneLine, true);
  // a short row is .62 of the full ticket it was drawn against, 0.072 of the stage; a full ticket is now 0.0567 of it (20261130)
  assert.ok(geo.heights.every(h => Math.abs(h - geo.plain * .62 * .072 / .0567) < .6), `short rows are .62 of the old full ticket: ${geo.heights} of ${geo.plain}`);
  assert.equal(new Set(geo.left).size, 1, "the rows stand across the list as the tickets do");
  for (const title of ["Golf docked", "Alpha card", "Hotel deferred"]) assert.ok(Math.abs((await pseudo(page, title)).opacity - .75) < .02, title + " wears the pin");
  // a row opens its card
  await openByClick(page, "Hotel deferred");
  assert.equal(await page.evaluate(() => document.querySelector("#tikpins > .trow.on .ttl")!.textContent), "Hotel deferred", "and stands raised");
  await close({ page });
});

test("Mac: the arrows walk the list as it shows, the strip's rows first, from any section, then the section's", async () => {
  await unpinAll();
  const { page } = await mac();
  for (const name of ["Golf docked", "Charlie card"]) { await api(`/pin?box=${cards[name]}&v=1`); await settle(30); }
  await stripShown(page, ["Golf docked", "Charlie card"]);
  const shown = () => page.evaluate(() => document.querySelector(".box.sel .title")!.textContent);
  const firstListed = (await listTitles(page))[0];
  await openByClick(page, "Charlie card");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((t: string) => document.querySelector(".box.sel .title")?.textContent === t, { timeout: 4000 }, firstListed)
    .catch(async () => { throw new Error("right from the strip's last row went to " + await shown() + ", not the list's first, " + firstListed); });
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector(".box.sel .title")?.textContent === "Charlie card", { timeout: 4000 });
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector(".box.sel .title")?.textContent === "Golf docked", { timeout: 4000 })
    .catch(async () => { throw new Error("left from the strip's second row went to " + await shown()); });
  await close({ page });
});

test("Mac: the gap from the names to the strip and the gap from the strip to the list are the one size, whichever row is open", async () => {
  await unpinAll();
  const { page } = await mac(MAC2);
  for (const name of ["Alpha card", "Bravo card", "Golf docked"]) { await api(`/pin?box=${cards[name]}&v=1`); await settle(30); }
  await stripShown(page, ["Alpha card", "Bravo card", "Golf docked"]);
  await settle(400);
  // the card open is a ticket in the list, then the strip's first, then its last. a row that is open rises a pixel
  // and casts a deeper shade, which makes the picture's edges unfit to read the gap by where it touches the strip's
  // foot: with the last row open its boxes are compared with the list's open instead, the two gaps taking the
  // rise back so they stay what they were
  let ref: { above: number; below: number } | null = null;
  for (const open of ["Charlie card", "Alpha card", "Golf docked"]) {
    await openByClick(page, open);
    await settle(300);
    const box = await boxGaps(page);
    if (!ref) ref = box;
    assert.ok(Math.abs(box.above - ref.above) <= .6 && Math.abs(box.below - ref.below) <= .6, `${open} open: the boxes' gaps ${JSON.stringify(box)} are not what they were with a ticket in the list open ${JSON.stringify(ref)}`);
    if (open === "Golf docked") continue;
    const g = await gaps(page);
    assert.equal(g.rows, 3);
    assert.ok(Math.abs(g.above - g.sep) <= 1.1, `${open} open: names to strip ${g.above}, wanted ${g.sep}`);
    assert.ok(Math.abs(g.below - g.sep) <= 1.1, `${open} open: strip to list ${g.below}, wanted ${g.sep}`);
    assert.ok(Math.abs(g.above - g.below) <= 1.1, `${open} open: the two gaps differ: ${g.above} and ${g.below}`);
  }
  await close({ page });
});

test("Mac: a card put in Done or in the Bin, or deleted, leaves the strip", async () => {
  await unpinAll();
  const { page } = await mac();
  const [done, binned, gone, kept] = [await card("Mike to finish"), await card("November to bin"), await card("Oscar empty"), cards["Alpha card"]];
  const empty = (await api("/create?project=facilitator", "")).body.id as string;
  cards["Oscar empty"] = empty;
  for (const id of [done, binned, empty, kept]) { await api(`/pin?box=${id}&v=1`); await settle(30); }
  await stripShown(page, ["Mike to finish", "November to bin", "", "Alpha card"]);
  await api(`/done?box=${done}&v=1`);
  await stripShown(page, ["November to bin", "", "Alpha card"]);
  await api(`/bin?box=${binned}`);
  await stripShown(page, ["", "Alpha card"]);
  assert.equal((await api(`/close?box=${empty}`)).status, 200);   // an empty card is removed, not put in Done
  await stripShown(page, ["Alpha card"]);
  assert.deepEqual(await pins(), [kept]);
  // out of Done, a card is not pinned of itself, and the Done list holds it
  await api(`/done?box=${done}&v=0`);
  await settle(800);
  assert.deepEqual(await stripTitles(page), ["Alpha card"]);
  await close({ page });
});

test("phone: a long press on a ticket offers Pin, on a pinned one Unpin, and a tap, a scroll or a card in Done offers nothing", async () => {
  await unpinAll();
  const { page, cdp } = await phone();
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const spot = async (title: string) => (await pinSpot(page, title)).title;
  const layer = () => page.evaluate(() => { const l = document.querySelector(".pinlayer.on"); return l ? { text: l.querySelector(".pinmenu")!.textContent, lifted: l.querySelector(".pinlift .ttl")!.textContent } : null; });
  await settle(400);
  // a tap opens the card and no menu
  let at = await spot("Bravo card");
  await touch("touchStart", at.x, at.y); await settle(60); await touch("touchEnd"); await settle(500);
  assert.equal(await layer(), null);
  assert.equal(await page.evaluate(() => document.querySelector(".box.sel .title")!.textContent), "Bravo card", "the tap opened the card");
  // a finger held and then moved a long way is a scroll
  at = await spot("Delta card");
  await touch("touchStart", at.x, at.y); await settle(100);
  await touch("touchMove", at.x, at.y + 60); await settle(650);
  await touch("touchEnd"); await settle(200);
  assert.equal(await layer(), null, "a moving finger is no long press");
  // held still: the menu, over a dim, with the ticket lifted
  at = await spot("Delta card");
  await touch("touchStart", at.x, at.y); await settle(750);
  assert.deepEqual(await layer(), { text: "Pin", lifted: "Delta card" });
  await touch("touchEnd"); await settle(300);
  assert.deepEqual(await layer(), { text: "Pin", lifted: "Delta card" }, "lifting the finger leaves the menu, and the click it makes opens nothing");
  assert.equal(await page.evaluate(() => document.querySelector(".box.sel .title")!.textContent), "Bravo card");
  const item = await page.evaluate(() => { const r = document.querySelector(".pinrow")!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; });
  assert.ok(item.h >= 40, "a row a finger can press: " + item.h);
  await touch("touchStart", item.x, item.y); await settle(60); await touch("touchEnd");
  await stripShown(page, ["Delta card"]);
  assert.deepEqual(await pinnedNames(), ["Delta card"]);
  assert.equal(await layer(), null, "the menu is put away");
  // the dim shuts it too
  at = await spot("Foxtrot card");
  await touch("touchStart", at.x, at.y); await settle(750); await touch("touchEnd"); await settle(250);
  assert.ok(await layer());
  await page.evaluate(() => document.querySelector<HTMLElement>(".pinshade")!.click());
  await settle(300);
  assert.equal(await layer(), null);
  assert.deepEqual(await pins().then(ids => ids.length), 1, "nothing was pinned");
  // the strip's own row: Unpin
  at = await spot("Delta card");
  await touch("touchStart", at.x, at.y); await settle(750);
  assert.deepEqual(await layer(), { text: "Unpin", lifted: "Delta card" });
  await touch("touchEnd"); await settle(250);
  const un = await page.evaluate(() => { const r = document.querySelector(".pinrow")!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await touch("touchStart", un.x, un.y); await settle(60); await touch("touchEnd");
  await stripShown(page, []);
  assert.deepEqual(await pins(), []);
  await close({ page });
});

test("phone: a tap on Pin straight after the finger that held the ticket lifts is taken, and the list does not follow a held finger that moves", async () => {
  await unpinAll();
  const { page, cdp } = await phone();
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const layer = () => page.evaluate(() => !!document.querySelector(".pinlayer"));
  await settle(400);
  // held, the menu comes, and Pin pressed the moment the finger lifts pins the card, whether or not the phone
  // sent a click for the lift
  let at = (await pinSpot(page, "Charlie card")).title;
  await touch("touchStart", at.x, at.y); await settle(560);
  assert.ok(await layer(), "the menu came");
  await touch("touchEnd");
  await page.evaluate(() => document.querySelector<HTMLElement>(".pinlayer .pinrow")!.click());
  await stripShown(page, ["Charlie card"]);
  assert.equal(await layer(), false, "the menu is put away");
  // held again, then slid sideways as a finger pulling the list shut would: the list stays where it is
  at = (await pinSpot(page, "Delta card")).title;
  await touch("touchStart", at.x, at.y); await settle(560);
  assert.ok(await layer(), "the menu came again");
  let dragged = false;
  for (let dx = 10; dx <= 120; dx += 10) {
    await touch("touchMove", at.x - dx, at.y); await settle(16);
    dragged ||= await page.evaluate(() => document.body.classList.contains("menudrag"));
  }
  await touch("touchEnd"); await settle(400);
  assert.equal(dragged, false, "the list did not follow the finger");
  assert.equal(await page.evaluate(() => document.getElementById("tickets")!.classList.contains("open")), true, "the list is still out");
  assert.ok(await layer(), "and the menu still offers Pin");
  await page.evaluate(() => document.querySelector<HTMLElement>(".pinshade")!.click());
  await close({ page });
});

test("phone: a tap on the pin of a pinned ticket unpins it, as a click does on the Mac, and a tap elsewhere on the ticket or by an unpinned ticket does what it did", async () => {
  await unpinAll();
  for (const name of ["Charlie card", "Delta card"]) { await api(`/pin?box=${cards[name]}&v=1`); await settle(30); }
  const { page, cdp } = await phone();
  await stripShown(page, ["Charlie card", "Delta card"]);
  const touch = (type: "touchStart" | "touchEnd", x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const tap = async (x: number, y: number) => { await touch("touchStart", x, y); await settle(60); await touch("touchEnd"); await settle(500); };
  // the box the ticket's pin stands in, in the paper left of it, and the ticket's title
  const box = (title: string) => page.evaluate((title: string) => {
    const row = [...document.querySelectorAll<HTMLElement>("#tiklist .trow")].find(r => r.querySelector(".ttl")!.textContent === title)!;
    const m = row.querySelector(".pinmark")!.getBoundingClientRect(), t = row.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(row.querySelector(".pinmark")!, "::before").width);
    return { left: m.left, right: m.right, mid: (m.top + m.bottom) / 2, width: m.width, pinMid: m.left + m.width / 2, size, title: { x: t.left + 60, y: t.top + t.height / 3 } };
  }, title);
  const shown = () => page.evaluate(() => document.querySelector(".box.sel .title")!.textContent);
  await settle(400);
  const first = await shown();
  // the pin is 12.5 px, and the tap is taken in the whole of the box it stands in: a thumb's
  let at = await box("Charlie card");
  assert.ok(at.width >= 24, "a place a thumb can hit, not the pin's own 12.5 px: " + at.width);
  assert.ok(Math.abs(at.pinMid - (at.left + at.width / 2)) < 1, "the drawn pin is centred in it");
  // the paper by an unpinned ticket shows no pin, and a tap there does nothing
  const bravo = await pinSpot(page, "Bravo card");
  const paper = await box("Bravo card");
  await tap(paper.pinMid, paper.mid);
  assert.deepEqual(await pins().then(ids => ids.length), 2, "nothing was pinned");
  assert.equal(await shown(), first, "and no card opened");
  await stripShown(page, ["Charlie card", "Delta card"]);
  // a tap on a ticket opens its card and leaves the pin, a pinned ticket's too
  await tap(bravo.title.x, bravo.title.y);
  assert.equal(await shown(), "Bravo card", "a tap on a ticket opens the card");
  at = await box("Charlie card");
  await tap(at.title.x, at.title.y);
  assert.equal(await shown(), "Charlie card", "a tap on a pinned ticket opens its card");
  assert.deepEqual(await pinnedNames(), ["Charlie card", "Delta card"], "and leaves its pin");
  // a tap on the pinned ticket's pin: unpinned, back in its section, and the open card is the one that was open
  at = await box("Delta card");
  await tap(at.pinMid, at.mid);
  await stripShown(page, ["Charlie card"]);
  assert.deepEqual(await pinnedNames(), ["Charlie card"], "the board holds it");
  assert.ok((await listTitles(page)).includes("Delta card"), "it is back in its section");
  assert.equal(await shown(), "Charlie card", "the tap opened no card");
  // the edges of the box take it too, the way a thumb that is not quite on the pin lands
  at = await box("Charlie card");
  await tap(at.left + 3, at.mid);
  await stripShown(page, []);
  assert.deepEqual(await pins(), []);
  assert.equal(await shown(), "Charlie card", "and opened no card");
  // a pinned ticket in a section other than Doing is unpinned the same way
  await api(`/pin?box=${cards["Golf docked"]}&v=1`);
  await stripShown(page, ["Golf docked"]);
  at = await box("Golf docked");
  await tap(at.pinMid, at.mid);
  await stripShown(page, []);
  assert.deepEqual(await pins(), []);
  await close({ page });
});

test("phone: the open card's top bar has no pin, only the history control and the four chips", async () => {
  await unpinAll();
  const { page } = await phone();
  const at = await pinSpot(page, "Bravo card");
  await page.touchscreen.tap(at.title.x, at.title.y);
  await settle(600);
  await page.evaluate(() => document.getElementById("tikbtn")!.click());   // the list is put away: the card alone
  await settle(1200);
  const bar = await page.evaluate(() => {
    const top = document.querySelector<HTMLElement>(".box.sel .topbar")!;
    return { kids: [...top.children].map(c => c.className.split(" ")[0]), pins: top.querySelectorAll(".pinbtn, [aria-label*='pin this card'], [aria-label*='unpin this card']").length,
      areas: getComputedStyle(top).gridTemplateAreas, columns: getComputedStyle(top).gridTemplateColumns.split(" ").length };
  });
  assert.equal(bar.pins, 0, "no pin in the bar");
  assert.ok(!bar.kids.includes("pinbtn"), "no pin among the bar's items: " + bar.kids);
  assert.equal(bar.areas, '"hist sun dock moon cross"');
  assert.equal(bar.columns, 5, "the history control's column and the four chips'");
  assert.deepEqual(await pins(), []);
  await close({ page });
});

test("phone: the strip holds the pinned cards from every section, in the order they were pinned, short and with their pins", async () => {
  await unpinAll();
  const { page } = await phone();
  for (const name of ["Hotel deferred", "Charlie card", "Golf docked"]) { await api(`/pin?box=${cards[name]}&v=1`); await settle(30); }
  await stripShown(page, ["Hotel deferred", "Charlie card", "Golf docked"]);
  for (const view of ["tv-docked", "tv-todo"]) {
    await page.evaluate((view: string) => document.getElementById(view)!.click(), view);
    await settle(600);
    assert.deepEqual(await stripTitles(page), ["Hotel deferred", "Charlie card", "Golf docked"], view);
  }
  assert.ok(!(await listTitles(page)).includes("Charlie card"));
  const geo = await page.evaluate(() => {
    const strip = [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")], plain = document.querySelector<HTMLElement>("#tiksheet .tikpane .trow")!;
    return { heights: strip.map(r => r.getBoundingClientRect().height), plain: plain.getBoundingClientRect().height, agent: strip.some(r => r.querySelector(".teng")) };
  });
  assert.equal(geo.agent, false);
  assert.ok(geo.heights.every(h => Math.abs(h - geo.plain * .62) < .6), `${geo.heights} of ${geo.plain}`);
  for (const title of ["Hotel deferred", "Charlie card", "Golf docked"]) assert.ok(Math.abs((await pseudo(page, title)).opacity - .75) < .02, title + " wears the pin");
  // each pin stands midway between the screen's edge and its ticket, level with the title; in a window
  // too wide for that (the Mac's narrow view) it stays where the strip still draws all of its drawing
  const spots = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")].map(row => {
    const r = row.getBoundingClientRect(), m = row.querySelector(".pinmark")!, cs = getComputedStyle(m, "::before"), box = m.getBoundingClientRect();
    const left = box.left + parseFloat(cs.left), size = parseFloat(cs.width), t = row.querySelector(".ttl")!.getBoundingClientRect();
    return { edge: left, ticket: r.left - left - size, ink: left + size / 6 - document.getElementById("tikpins")!.getBoundingClientRect().left,
      pin: (box.top + box.bottom) / 2, title: (t.top + t.bottom) / 2 };
  }));
  for (const at of await spots()) assert.ok(Math.abs(at.edge - at.ticket) < .1 && Math.abs(at.pin - at.title) < .6, "midway and level: " + JSON.stringify(at));
  await page.setViewport({ ...PHONE, width: 640 });
  await settle(400);
  for (const at of await spots()) assert.ok(at.ink > -.05 && at.ticket > 8, "drawn whole in a wide window: " + JSON.stringify(at));
  await page.setViewport(PHONE);
  await settle(400);
  // a tap on a row opens its card
  const at = await pinSpot(page, "Golf docked");
  await page.touchscreen.tap(at.title.x, at.title.y);
  await page.waitForFunction(() => document.querySelector(".box.sel .title")?.textContent === "Golf docked", { timeout: 5000 });
  await close({ page });
});

test("phone: the gap from the names to the strip and the gap from the strip to the list are the one size, whichever row is open", async () => {
  await unpinAll();
  const { page } = await phone();
  for (const name of ["Alpha card", "Bravo card", "Golf docked"]) { await api(`/pin?box=${cards[name]}&v=1`); await settle(30); }
  await stripShown(page, ["Alpha card", "Bravo card", "Golf docked"]);
  await settle(400);
  let ref: { above: number; below: number } | null = null;
  for (const open of ["Delta card", "Alpha card", "Golf docked"]) {
    const at = await pinSpot(page, open);
    await page.touchscreen.tap(at.title.x, at.title.y);
    await settle(600);
    const box = await boxGaps(page);
    if (!ref) ref = box;
    assert.ok(Math.abs(box.above - ref.above) <= .6 && Math.abs(box.below - ref.below) <= .6, `${open} open: the boxes' gaps ${JSON.stringify(box)} are not what they were with a ticket in the list open ${JSON.stringify(ref)}`);
    if (open === "Golf docked") continue;
    const g = await gaps(page);
    assert.equal(g.rows, 3);
    assert.ok(Math.abs(g.above - g.sep) <= 1.1, `${open} open: names to strip ${g.above}, wanted ${g.sep}`);
    assert.ok(Math.abs(g.below - g.sep) <= 1.1, `${open} open: strip to list ${g.below}, wanted ${g.sep}`);
    assert.ok(Math.abs(g.above - g.below) <= 1.1, `${open} open: the two gaps differ: ${g.above} and ${g.below}`);
  }
  await close({ page });
});

test("the Mac and the phone agree: a pin made on one is on the other, in the order it was made, and an unpin too", async () => {
  await unpinAll();
  const m = await mac(), p = await phone();
  // the Mac pins by its right click menu, the phone by its long press menu, each seen on the other
  const at = await pinSpot(m.page, "Alpha card");
  await m.page.mouse.click(at.title.x, at.title.y, { button: "right" });
  await settle(300);
  await m.page.click("#pinmenu .pinrow");
  await stripShown(m.page, ["Alpha card"]);
  await stripShown(p.page, ["Alpha card"]);
  const bt = await pinSpot(p.page, "Echo card");
  await p.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: bt.title.x, y: bt.title.y }] });
  await settle(750);
  await p.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await settle(250);
  const item = await p.page.evaluate(() => { const r = document.querySelector(".pinrow")!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: item.x, y: item.y }] });
  await settle(60);
  await p.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await stripShown(p.page, ["Alpha card", "Echo card"]);
  await stripShown(m.page, ["Alpha card", "Echo card"]);
  assert.deepEqual(await pinnedNames(), ["Alpha card", "Echo card"], "and the board holds one record of it");
  // an unpin on the Mac is an unpin on the phone
  const strip = await pinSpot(m.page, "Alpha card");
  await m.page.mouse.click(strip.title.x, strip.title.y, { button: "right" });
  await settle(300);
  await m.page.click("#pinmenu .pinrow");
  await stripShown(m.page, ["Echo card"]);
  await stripShown(p.page, ["Echo card"]);
  await close(m); await close(p);
});

test("a pinned card that is deleted, or put in Done or the Bin on one device, leaves the strip on the other", async () => {
  await unpinAll();
  const m = await mac(), p = await phone();
  const [a, b] = [cards["Alpha card"], cards["Bravo card"]];
  await api(`/pin?box=${a}&v=1`); await settle(30); await api(`/pin?box=${b}&v=1`);
  await stripShown(m.page, ["Alpha card", "Bravo card"]);
  await stripShown(p.page, ["Alpha card", "Bravo card"]);
  await api(`/done?box=${a}&v=1`);
  await stripShown(m.page, ["Bravo card"]);
  await stripShown(p.page, ["Bravo card"]);
  await api(`/bin?box=${b}`);
  await stripShown(m.page, []);
  await stripShown(p.page, []);
  await api(`/bin/restore?box=${b}`);
  await api(`/done?box=${a}&v=0`);
  await settle(800);
  assert.deepEqual(await stripTitles(m.page), [], "restored and brought back, neither is pinned of itself");
  await close(m); await close(p);
});
