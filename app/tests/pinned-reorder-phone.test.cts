// Dragging a pinned ticket into another place on the phone's page (m.html, 390 px), against a copy of the board,
// with a finger (touch events): a long press on a pinned ticket brings the Pin or Unpin menu as ever; the same
// finger, still down, that then slides up or down puts the menu away, takes the ticket up (the shared drag the Mac
// uses) and the others step aside; letting go drops it in the place it is over, kept by the board (POST /pin/move).
// A long press that does not slide keeps the menu, a tap opens the card, a quick pull is a scroll and a long press
// on a ticket that is not pinned slides to nothing.
//
// Nothing here launches a browser: it connects to the test Chrome already running with a remote debugging port
// (CHROME_CDP_URL, http://127.0.0.1:9222 unless set), opens background windows of its own, never brings one forward,
// silences every page before it loads, closes only its own and leaves the browser running.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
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
const settle: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
const made: string[] = [];
const cards: Record<string, string> = {};
const NAMES = ["Alpha card", "Bravo card", "Charlie card", "Delta card", "Echo card"];

async function api(route: string, body = "") {
  const r = await board.call("POST", route, body);
  return { status: r.status, body: r.text ? JSON.parse(r.text) : null };
}
const pins = async () => ((await (await fetch(board.origin + "/state")).json()) as { boxes: { id: string; pinnedTs: number; done: boolean }[] }).boxes
  .filter(b => b.pinnedTs > 0 && !b.done).sort((a, b) => a.pinnedTs - b.pinnedTs).map(b => b.id);
const names = async () => (await pins()).map(id => Object.keys(cards).find(k => cards[k] === id) || id);
// the strip put in the order given, one pin at a time
async function setStrip(order: string[]) {
  for (const id of await pins()) await api(`/pin?box=${id}&v=0`);
  for (const name of order) await api(`/pin?box=${cards[name]}&v=1`);
}

before(async () => {
  try { browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null }); }
  catch (error) { throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${(error as Error).message}`); }
  session = await browser.target().createCDPSession();
  board = await startBoard({ extra: EXTRA, config: { compose_format_default: false } });
  await fetch(board.origin + "/settings", { method: "POST", body: JSON.stringify({ chimemuted: "1" }) });
  for (const name of NAMES) {
    const id = (await api("/create?project=facilitator", name)).body.id as string;
    await api(`/reply?box=${id}`, "An answer to " + name);
    cards[name] = id;
  }
  const id = (await api("/create?project=facilitator", "Loose card")).body.id as string;
  await api(`/reply?box=${id}`, "An answer to Loose card");
  cards["Loose card"] = id;
});
after(async () => {
  for (const targetId of made) await session.send("Target.closeTarget", { targetId }).catch(() => {});
  if (session && board) await session.send("Storage.clearDataForOrigin", { origin: board.origin, storageTypes: "all" }).catch(() => {});
  if (session) await session.detach().catch(() => {});
  if (browser) await browser.disconnect();
  if (board) await board.stop();
});

async function open() {
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", newWindow: false, background: true });
  made.push(targetId);
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId);
  const page = await target.page() as Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(PHONE);
  await page.evaluateOnNewDocument(SILENCE);
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch { /* none kept */ } });
  await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.getElementById("loading") && document.querySelector("#cards .box"), { timeout: 20000 });
  await settle(900);
  // the card list, which is where the strip stands
  await page.evaluate(() => document.getElementById("tikbtn")!.click());
  await page.waitForFunction(() => document.getElementById("tickets")!.classList.contains("drawer-settled"), { timeout: 8000 });
  await settle(300);
  return { page, cdp, touch: (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", x = 0, y = 0) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x, y }] }) };
}
async function close({ page }: { page: Page }) {
  const id = (page.target() as unknown as { _targetId: string })._targetId;
  await session.send("Target.closeTarget", { targetId: id }).catch(() => {});
}
const stripTitles = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#tikpins > .trow .ttl")].map(t => t.textContent!));
const stripIs = (page: Page, want: string[]) => page.waitForFunction((want: string[]) =>
  JSON.stringify([...document.querySelectorAll("#tikpins > .trow .ttl")].map(t => t.textContent)) === JSON.stringify(want), { timeout: 8000, polling: 100 }, want)
  .catch(async () => { throw new Error("the strip was not " + JSON.stringify(want) + " but " + JSON.stringify(await stripTitles(page))); });
const orderIs = async (want: string[]) => {
  for (let i = 0; i < 40; i++) { if (JSON.stringify(await names()) === JSON.stringify(want)) return; await settle(100); }
  assert.deepEqual(await names(), want, "the board's order");
};

type Phone = Awaited<ReturnType<typeof open>>;
const rowAt = (page: Page, title: string) => page.evaluate((title: string) => {
  const row = [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")].find(r => r.querySelector(".ttl")!.textContent === title)!;
  row.scrollIntoView({ block: "nearest", behavior: "instant" });
  const r = row.getBoundingClientRect();
  return { x: r.left + r.width * 0.5, y: (r.top + r.bottom) / 2, top: r.top, bottom: r.bottom, h: r.height };
}, title);
const layer = (page: Page) => page.evaluate(() => { const l = document.querySelector(".pinlayer"); return l ? l.querySelector(".pinmenu")!.textContent : null; });
const opened = (page: Page) => page.evaluate(() => document.querySelector(".box.sel .title")?.textContent || "");
// a long press on the ticket, and its finger slid to where the middle of another ticket stands (offset: in tickets'
// heights), in steps as a hand makes it; held: the finger is not lifted
async function press(p: Phone, title: string, to: string | null, offset = 0, held = false) {
  const from = await rowAt(p.page, title);
  await settle(250);
  await p.touch("touchStart", from.x, from.y);
  await settle(700);
  if (to) {
    const end = await rowAt(p.page, to), y1 = end.y + offset * from.h;
    const steps = 14;
    for (let i = 1; i <= steps; i++) { await p.touch("touchMove", from.x + 2, from.y + (y1 - from.y) * i / steps); await settle(16); }
  }
  if (!held) { await p.touch("touchEnd"); await settle(600); }
}

test("a long press and a slide down takes the pinned ticket up, and letting go puts it in the place it is over, on the page and on the board", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card", "Delta card"]);
  const p = await open();
  await stripIs(p.page, ["Alpha card", "Bravo card", "Charlie card", "Delta card"]);
  await press(p, "Alpha card", "Charlie card", 0.3);
  await stripIs(p.page, ["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  await orderIs(["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  assert.equal(await layer(p.page), null, "no menu is left");
  assert.equal(await opened(p.page) === "Alpha card", false, "the lift opened no card");
  // and up, to the top
  await press(p, "Delta card", "Bravo card", -0.4);
  await stripIs(p.page, ["Delta card", "Bravo card", "Charlie card", "Alpha card"]);
  await orderIs(["Delta card", "Bravo card", "Charlie card", "Alpha card"]);
  await close(p);
});

test("held, the menu is gone, the ticket follows the finger and the others step aside; nothing is asked of the board before the lift", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const p = await open();
  const was = await rowAt(p.page, "Alpha card");
  await settle(250);
  await p.touch("touchStart", was.x, was.y);
  await settle(700);
  assert.equal(await layer(p.page), "Unpin", "the menu came as it does");
  const end = await rowAt(p.page, "Charlie card");
  for (let i = 1; i <= 12; i++) { await p.touch("touchMove", was.x, was.y + (end.y + was.h * 0.2 - was.y) * i / 12); await settle(16); }
  const held = await p.page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")];
    return { strip: document.getElementById("tikpins")!.classList.contains("pinsort"), lifted: rows.map(r => r.classList.contains("pinlifted")),
      tops: rows.map(r => Math.round(r.getBoundingClientRect().top)), menu: !!document.querySelector(".pinlayer") };
  });
  assert.equal(held.menu, false, "the menu went when the finger slid");
  assert.equal(held.strip, true);
  assert.deepEqual(held.lifted, [true, false, false]);
  assert.ok(held.tops[0] > was.top + 2 * was.h - 8, "it is down by the finger: " + JSON.stringify(held.tops));
  assert.ok(Math.abs(held.tops[1] - was.top) < 3, "Bravo stepped up into Alpha's place: " + JSON.stringify(held.tops) + " " + was.top);
  assert.deepEqual(await names(), ["Alpha card", "Bravo card", "Charlie card"], "nothing is asked of the board before the lift");
  await p.touch("touchEnd");
  await settle(500);
  await stripIs(p.page, ["Bravo card", "Charlie card", "Alpha card"]);
  const after = await p.page.evaluate(() => ({ left: [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")].map(r => r.className.includes("pinlifted") || r.style.translate !== "" || r.style.zIndex !== ""),
    strip: document.getElementById("tikpins")!.className }));
  assert.deepEqual(after.left, [false, false, false], "nothing of the drag is left on the rows");
  assert.ok(!after.strip.includes("pinsort"));
  await close(p);
});

test("a long press with no slide keeps the menu as ever, Unpin works, and the order does not change", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const p = await open();
  await press(p, "Bravo card", null);
  assert.equal(await layer(p.page), "Unpin", "the menu stays after the lift");
  // a little wiggle of the finger is no slide
  await p.page.evaluate(() => document.querySelector<HTMLElement>(".pinshade")!.click());
  await settle(300);
  const at = await rowAt(p.page, "Bravo card");
  await p.touch("touchStart", at.x, at.y); await settle(700);
  for (const dy of [2, -3, 4, 1]) { await p.touch("touchMove", at.x, at.y + dy); await settle(16); }
  assert.equal(await p.page.evaluate(() => document.getElementById("tikpins")!.classList.contains("pinsort")), false, "a wiggle takes nothing up");
  await p.touch("touchEnd"); await settle(300);
  assert.equal(await layer(p.page), "Unpin");
  const item = await p.page.evaluate(() => { const r = document.querySelector(".pinrow")!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.touch("touchStart", item.x, item.y); await settle(60); await p.touch("touchEnd");
  await stripIs(p.page, ["Alpha card", "Charlie card"]);
  await orderIs(["Alpha card", "Charlie card"]);
  await close(p);
});

test("a tap opens the card, a quick pull scrolls and takes nothing, a slide that starts before the menu is a scroll", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const p = await open();
  const at = await rowAt(p.page, "Bravo card");
  await p.touch("touchStart", at.x, at.y); await settle(60); await p.touch("touchEnd"); await settle(500);
  assert.equal(await opened(p.page), "Bravo card", "the tap opened the card");
  assert.deepEqual(await stripTitles(p.page), ["Alpha card", "Bravo card", "Charlie card"]);
  await close(p);
  const q = await open();
  const a = await rowAt(q.page, "Alpha card"), c = await rowAt(q.page, "Charlie card");
  await q.touch("touchStart", a.x, a.y); await settle(100);
  for (let i = 1; i <= 8; i++) { await q.touch("touchMove", a.x, a.y + (c.y - a.y) * i / 8); await settle(16); }
  await settle(600);
  assert.equal(await layer(q.page), null, "no menu for a moving finger");
  assert.equal(await q.page.evaluate(() => document.getElementById("tikpins")!.classList.contains("pinsort")), false, "no drag either");
  await q.touch("touchEnd"); await settle(300);
  assert.deepEqual(await names(), ["Alpha card", "Bravo card", "Charlie card"]);
  await close(q);
});

test("a ticket of the list that is not pinned slides to nothing, and one lifted by the menu and let go of stays with its menu", async () => {
  await setStrip(["Alpha card", "Bravo card"]);
  const p = await open();
  const loose = await p.page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>("#tiksheet .trow")].find(r => r.querySelector(".ttl")!.textContent === "Loose card")!;
    row.scrollIntoView({ block: "center", behavior: "instant" });
    const r = row.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: (r.top + r.bottom) / 2 };
  });
  await settle(300);
  await p.touch("touchStart", loose.x, loose.y); await settle(700);
  assert.equal(await layer(p.page), "Pin");
  for (let i = 1; i <= 8; i++) { await p.touch("touchMove", loose.x, loose.y - 20 * i); await settle(16); }
  assert.equal(await p.page.evaluate(() => document.getElementById("tikpins")!.classList.contains("pinsort")), false);
  await p.touch("touchEnd"); await settle(300);
  assert.deepEqual(await names(), ["Alpha card", "Bravo card"]);
  await close(p);
});

test("a lifted finger on a cancelled touch puts the ticket back, and a strip of one cannot be taken up", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const p = await open();
  await press(p, "Alpha card", "Charlie card", 0.2, true);
  assert.equal(await p.page.evaluate(() => document.getElementById("tikpins")!.classList.contains("pinsort")), true);
  await p.touch("touchCancel");
  await settle(500);
  assert.deepEqual(await stripTitles(p.page), ["Alpha card", "Bravo card", "Charlie card"]);
  assert.deepEqual(await names(), ["Alpha card", "Bravo card", "Charlie card"]);
  assert.equal(await p.page.evaluate(() => document.getElementById("tikpins")!.classList.contains("pinsort")), false);
  await close(p);
  await setStrip(["Alpha card"]);
  const q = await open();
  await press(q, "Alpha card", null, 0, true);
  const at = await rowAt(q.page, "Alpha card");
  for (let i = 1; i <= 6; i++) { await q.touch("touchMove", at.x, at.y + 12 * i); await settle(16); }
  assert.equal(await layer(q.page), "Unpin", "the menu stays: there is nothing to put it before");
  await q.touch("touchEnd");
  await close(q);
});

test("the order the phone dragged survives a reload and shows in a second window, and a card pinned after goes last", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card", "Delta card"]);
  const p = await open(), other = await open();
  await press(p, "Delta card", "Alpha card", -0.3);
  await stripIs(p.page, ["Delta card", "Alpha card", "Bravo card", "Charlie card"]);
  await stripIs(other.page, ["Delta card", "Alpha card", "Bravo card", "Charlie card"]);
  await p.page.reload({ waitUntil: "domcontentloaded" });
  await p.page.waitForFunction(() => document.querySelector("#cards .box"), { timeout: 15000 });
  await p.page.evaluate(() => document.getElementById("tikbtn")!.click());
  await stripIs(p.page, ["Delta card", "Alpha card", "Bravo card", "Charlie card"]);
  await api(`/pin?box=${cards["Echo card"]}&v=1`);
  await stripIs(p.page, ["Delta card", "Alpha card", "Bravo card", "Charlie card", "Echo card"]);
  await close(other);
  await close(p);
});
