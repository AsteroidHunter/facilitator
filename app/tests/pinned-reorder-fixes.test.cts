// What the review of the pinned drag found (v0/pinned-reorder), each as a check that fails on the first build and
// passes after: a card change that lands while a ticket is being dragged on the phone (the drag stays up, the drop
// and the next tap are kept) and on the Mac board (the drop is kept, no click is eaten); two devices dragging at
// once end on the board's order; the Mac app's narrow phone view drags with a mouse.
//
// Nothing here launches a browser: it connects to the test Chrome already running with a remote debugging port
// (CHROME_CDP_URL, http://127.0.0.1:9222 unless set), opens background windows of its own, never brings one forward,
// silences every page before it loads, closes only its own and leaves the browser running.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, afterEach, test }: typeof import("node:test") = require("node:test");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

type Page = import("puppeteer-core").Page;
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const EXTRA = ["board-settings.js", "mac-phone-view.js", "board-line.js", "board-line-worker.js", "magic-box.js",
  "hover-labels.js", "home-widgets.js", "home-widgets.css", "dictation.js", "dictation-worklet.js", "folder-picker.js",
  "folder-picker.css", "m-splash.js"];
const SILENCE = `
  HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };
  for (const n of ["AudioContext", "webkitAudioContext"]) { if (window[n]) { window[n] = class { constructor(){ this.state = "closed"; this.destination = {}; this.currentTime = 0; }
    createGain(){ return { gain: { value: 0, setValueAtTime(){}, linearRampToValueAtTime(){}, exponentialRampToValueAtTime(){} }, connect(){} }; }
    createOscillator(){ return { frequency: { setValueAtTime(){}, exponentialRampToValueAtTime(){} }, connect(){}, start(){}, stop(){}, type: "sine" }; }
    resume(){ return Promise.resolve(); } close(){ return Promise.resolve(); } suspend(){ return Promise.resolve(); } }; } }
`;
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const NARROW = { width: 390, height: 844, deviceScaleFactor: 2 };   // the phone page under a mouse
const MAC = { width: 1512, height: 982, deviceScaleFactor: 1 };
const settle: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
const made: string[] = [];
const cards: Record<string, string> = {};
const NAMES = ["Alpha card", "Bravo card", "Charlie card", "Delta card", "Echo card"];

async function api(route: string, body = "") {
  const r = await board.call("POST", route, body);
  return { status: r.status, body: r.text ? JSON.parse(r.text) : null };
}
const boxes = async () => ((await (await fetch(board.origin + "/state")).json()) as { boxes: { id: string; title: string; pinnedTs: number; done: boolean }[] }).boxes;
const pins = async () => (await boxes()).filter(b => b.pinnedTs > 0 && !b.done).sort((a, b) => a.pinnedTs - b.pinnedTs).map(b => b.id);
const names = async () => (await pins()).map(id => Object.keys(cards).find(k => cards[k] === id) || id);
async function setStrip(order: string[]) {
  for (const id of await pins()) await api(`/pin?box=${id}&v=0`);
  for (const name of order) await api(`/pin?box=${cards[name]}&v=1`);
}
// a card renamed on the board, which changes its row in every strip
async function rename(name: string, title: string) { assert.equal((await api(`/title?box=${cards[name]}`, title)).status, 200); }

before(async () => {
  try { browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null }); }
  catch (error) { throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${(error as Error).message}`); }
  session = await browser.target().createCDPSession();
  board = await startBoard({ extra: EXTRA, config: { compose_format_default: false } });
  await fetch(board.origin + "/settings", { method: "POST", body: JSON.stringify({ chimemuted: "1" }) });
  for (const name of NAMES.concat(["Loose card"])) {
    const id = (await api("/create?project=facilitator", name)).body.id as string;
    await api(`/reply?box=${id}`, "An answer to " + name);
    cards[name] = id;
  }
});
after(async () => {
  for (const targetId of made) await session.send("Target.closeTarget", { targetId }).catch(() => {});
  if (session && board) await session.send("Storage.clearDataForOrigin", { origin: board.origin, storageTypes: "all" }).catch(() => {});
  if (session) await session.detach().catch(() => {});
  if (browser) await browser.disconnect();
  if (board) await board.stop();
});

// a page left open keeps the board's connections (the live line), and a handful of them starve the next page
afterEach(async () => { for (const targetId of made.splice(0)) await session.send("Target.closeTarget", { targetId }).catch(() => {}); });
async function open(view: typeof PHONE | typeof MAC | typeof NARROW, url: string) {
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", newWindow: false, background: true });
  made.push(targetId);
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId);
  const page = await target.page() as Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(view);
  await page.evaluateOnNewDocument(SILENCE);
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch { /* none kept */ } });
  await page.goto(board.origin + url, { waitUntil: "domcontentloaded" });
  if (url === "/m") {
    await page.waitForFunction(() => !document.getElementById("loading") && document.querySelector("#cards .box"), { timeout: 20000 });
    await settle(900);
    await page.evaluate(() => document.getElementById("tikbtn")!.click());
    await page.waitForFunction(() => document.getElementById("tickets")!.classList.contains("drawer-settled"), { timeout: 8000 });
    await settle(300);
  } else {
    await page.waitForFunction(() => !document.getElementById("loading") && document.querySelector("#tiksheet .trow"), { timeout: 20000 });
    await settle(900);
  }
  const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", x = 0, y = 0) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x, y }] });
  return { page, touch };
}
type View = Awaited<ReturnType<typeof open>>;
const stripTitles = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#tikpins > .trow .ttl")].map(t => t.textContent!));
const stripIds = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")].map(r => r.dataset.id!));
const idsOf = (order: string[]) => order.map(n => cards[n]);
const stripIs = (page: Page, want: string[]) => page.waitForFunction((want: string[]) =>
  JSON.stringify([...document.querySelectorAll<HTMLElement>("#tikpins > .trow")].map(r => r.dataset.id)) === JSON.stringify(want), { timeout: 10000, polling: 100 }, idsOf(want))
  .catch(async () => { throw new Error("the strip was not " + JSON.stringify(want) + " but " + JSON.stringify(await stripTitles(page))); });
const orderIs = async (want: string[]) => {
  for (let i = 0; i < 50; i++) { if (JSON.stringify(await names()) === JSON.stringify(want)) return; await settle(100); }
  assert.deepEqual(await names(), want, "the board's order");
};
const rowOf = (page: Page, name: string) => page.evaluate((id: string) => {
  const row = document.querySelector<HTMLElement>('#tikpins > .trow[data-id="' + id + '"]')!;
  row.scrollIntoView({ block: "nearest", behavior: "instant" });
  const r = row.getBoundingClientRect();
  return { x: r.left + r.width * 0.5, y: (r.top + r.bottom) / 2, h: r.height };
}, cards[name]);
const opened = (page: Page) => page.evaluate(() => document.querySelector(".box.sel .title")?.textContent || "");
const dragging = (page: Page) => page.evaluate(() => !!document.querySelector("#tikpins.pinsort"));
// the first tap on a ticket of the list must open it
async function tapOpens(v: View, name: string, viaMouse: boolean) {
  const sel = await v.page.evaluate((id: string) => {
    const r = [...document.querySelectorAll<HTMLElement>("#tiksheet .trow, #tikpins > .trow")].find(r => r.dataset.id === id)!.getBoundingClientRect();
    return { x: r.left + r.width * 0.5, y: (r.top + r.bottom) / 2 };
  }, cards[name]);
  if (viaMouse) await v.page.mouse.click(sel.x, sel.y);
  else { await v.touch("touchStart", sel.x, sel.y); await settle(60); await v.touch("touchEnd"); }
  await settle(900);
  return opened(v.page);
}
const FIVE = ["Alpha card", "Bravo card", "Charlie card", "Delta card"];

test("phone: a card change while a ticket is dragged keeps the drag, its drop and the next tap", async () => {
  await setStrip(FIVE);
  const p = await open(PHONE, "/m");
  await stripIs(p.page, FIVE);
  const a = await rowOf(p.page, "Alpha card"), c = await rowOf(p.page, "Charlie card");
  await p.touch("touchStart", a.x, a.y); await settle(700);
  for (let i = 1; i <= 8; i++) { await p.touch("touchMove", a.x + 2, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await rename("Bravo card", "Bravo renamed");
  await settle(1800);
  assert.equal(await dragging(p.page), true, "the drag is still on after the change");
  for (let i = 9; i <= 14; i++) { await p.touch("touchMove", a.x + 2, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await p.touch("touchEnd"); await settle(1200);
  await orderIs(["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  await stripIs(p.page, ["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  assert.equal(await dragging(p.page), false, "the drag is over");
  assert.deepEqual(await stripTitles(p.page), ["Bravo renamed", "Charlie card", "Alpha card", "Delta card"], "the renamed row shows once the drag is over");
  assert.equal(await tapOpens(p, "Delta card", false), "Delta card", "the first tap after the drag opens the card");
});

test("phone: the dragged card itself changing while it is dragged is no loss either", async () => {
  await setStrip(FIVE);
  const p = await open(PHONE, "/m");
  await stripIs(p.page, FIVE);
  const a = await rowOf(p.page, "Alpha card"), c = await rowOf(p.page, "Charlie card");
  await p.touch("touchStart", a.x, a.y); await settle(700);
  for (let i = 1; i <= 8; i++) { await p.touch("touchMove", a.x + 2, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await rename("Alpha card", "Alpha renamed");
  await settle(1800);
  for (let i = 9; i <= 14; i++) { await p.touch("touchMove", a.x + 2, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await p.touch("touchEnd"); await settle(1200);
  await orderIs(["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  assert.equal(await tapOpens(p, "Delta card", false), "Delta card");
});

test("phone: a card change while the finger holds the menu, before it slides, keeps the row to slide", async () => {
  await setStrip(FIVE);
  const p = await open(PHONE, "/m");
  await stripIs(p.page, FIVE);
  const a = await rowOf(p.page, "Alpha card"), c = await rowOf(p.page, "Charlie card");
  await p.touch("touchStart", a.x, a.y); await settle(700);
  await rename("Bravo card", "Bravo again");
  await settle(1800);
  for (let i = 1; i <= 14; i++) { await p.touch("touchMove", a.x + 2, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await p.touch("touchEnd"); await settle(1200);
  await orderIs(["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  assert.equal(await tapOpens(p, "Delta card", false), "Delta card");
});

test("Mac: a card change while a ticket is dragged keeps the drop", async () => {
  await setStrip(FIVE);
  const page = (await open(MAC, "/")).page;
  await stripIs(page, FIVE);
  const a = await rowOf(page, "Alpha card"), c = await rowOf(page, "Charlie card");
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(a.x + 3, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await rename("Bravo card", "Bravo renamed");
  await settle(1800);
  assert.equal(await dragging(page), true, "the drag is still on after the change");
  for (let i = 9; i <= 14; i++) { await page.mouse.move(a.x + 3, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await page.mouse.up(); await settle(1200);
  await orderIs(["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  await stripIs(page, ["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
});

test("Mac: the dragged card itself changing leaves no click eaten", async () => {
  await setStrip(FIVE);
  const v = await open(MAC, "/");
  await stripIs(v.page, FIVE);
  const a = await rowOf(v.page, "Alpha card"), c = await rowOf(v.page, "Charlie card");
  await v.page.mouse.move(a.x, a.y); await v.page.mouse.down();
  for (let i = 1; i <= 8; i++) { await v.page.mouse.move(a.x + 3, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await rename("Alpha card", "Alpha renamed");
  await settle(1800);
  for (let i = 9; i <= 14; i++) { await v.page.mouse.move(a.x + 3, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  await v.page.mouse.up(); await settle(1200);
  await orderIs(["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  assert.equal(await tapOpens(v, "Loose card", true), "Loose card", "the first click after the drag opens the card");
});

test("two devices dragging at once end on the board's order", async () => {
  await setStrip(FIVE);
  const mac = (await open(MAC, "/")).page;
  const phone = await open(PHONE, "/m");
  await stripIs(mac, FIVE); await stripIs(phone.page, FIVE);
  const a = await rowOf(mac, "Alpha card"), d = await rowOf(mac, "Delta card");
  await mac.mouse.move(a.x, a.y); await mac.mouse.down();
  for (let i = 1; i <= 14; i++) { await mac.mouse.move(a.x + 3, a.y + (d.y + 10 - a.y) * i / 14); await settle(16); }
  const pd = await rowOf(phone.page, "Delta card"), pa = await rowOf(phone.page, "Alpha card");
  await phone.touch("touchStart", pd.x, pd.y); await settle(700);
  for (let i = 1; i <= 14; i++) { await phone.touch("touchMove", pd.x + 2, pd.y + (pa.y - 12 - pd.y) * i / 14); await settle(16); }
  await Promise.all([mac.mouse.up(), phone.touch("touchEnd")]);
  await settle(4000);
  const board_ = await names();
  assert.equal(board_.length, 4);
  await stripIs(mac, board_); await stripIs(phone.page, board_);
});

test("the Mac app's narrow phone view drags with a mouse, and a still click opens the card", async () => {
  await setStrip(FIVE);
  const v = await open(NARROW, "/m");
  await stripIs(v.page, FIVE);
  const a = await rowOf(v.page, "Alpha card"), c = await rowOf(v.page, "Charlie card");
  await v.page.mouse.move(a.x, a.y); await v.page.mouse.down();
  for (let i = 1; i <= 14; i++) { await v.page.mouse.move(a.x + 2, a.y + (c.y + 0.3 * a.h - a.y) * i / 14); await settle(16); }
  assert.equal(await dragging(v.page), true, "the row is lifted under the mouse");
  await v.page.mouse.up(); await settle(1000);
  await orderIs(["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  await stripIs(v.page, ["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  assert.notEqual(await opened(v.page), "Alpha card", "the drop opened no card");
  assert.equal(await tapOpens(v, "Delta card", true), "Delta card", "a still click opens the card");
});
