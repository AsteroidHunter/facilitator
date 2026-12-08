// Dragging a pinned ticket into another place, in the real Mac page (index.html), against a copy of the
// board: a press on a pinned ticket that moves takes it up, the tickets it passes step aside, and letting
// go puts it in the place it is over, kept by the board (POST /pin/move), so a reload, the phone's strip
// and a second window show the same order. Without the move a press is a click as ever: it opens the card,
// the pin's own press still unpins, a ticket of the list is not taken, and the click that ends a drag opens
// nothing. Escape puts the ticket back.
//
// Nothing here launches a browser: it connects to the test Chrome already running with a remote debugging
// port (CHROME_CDP_URL, http://127.0.0.1:9222 unless set), opens background windows of its own with
// Target.createTarget, never brings one forward, silences every page before it loads, closes only its own,
// clears what the board copy's pages kept for its own origin and leaves the browser running.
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

async function open(viewport: { width: number; height: number; deviceScaleFactor: number }, url: string) {
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", newWindow: false, background: true });
  made.push(targetId);
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId);
  const page = await target.page() as Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(SILENCE);
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch { /* none kept */ } });
  await page.goto(board.origin + url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.getElementById("loading") && document.querySelector("#tiksheet .trow"), { timeout: 20000 });
  await settle(900);
  return page;
}
async function close(page: Page) {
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
// where a pinned ticket's title stands, which a press on is a press on the ticket (and not on its pin)
const rowAt = (page: Page, title: string) => page.evaluate((title: string) => {
  const row = [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")].find(r => r.querySelector(".ttl")!.textContent === title)!;
  const r = row.getBoundingClientRect();
  return { x: r.left + r.width * 0.5, y: (r.top + r.bottom) / 2, top: r.top, bottom: r.bottom, h: r.height };
}, title);
// a drag of the ticket by its title to where the middle of another ticket stands (offset: in tickets' heights,
// up negative), in steps as a hand makes it; held: the pointer is not let go
async function drag(page: Page, title: string, to: string, offset = 0, held = false) {
  const from = await rowAt(page, title), end = await rowAt(page, to);
  const y1 = end.y + offset * from.h;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const steps = 14;
  for (let i = 1; i <= steps; i++) { await page.mouse.move(from.x + 3, from.y + (y1 - from.y) * i / steps); await settle(16); }
  if (!held) { await page.mouse.up(); await settle(500); }
}
const opened = (page: Page) => page.evaluate(() => document.querySelector(".box.sel .title")?.textContent || "");

test("a pinned ticket dragged down past two others takes that place on the page and on the board", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card", "Delta card"]);
  const page = await open(MAC, "/");
  await stripIs(page, ["Alpha card", "Bravo card", "Charlie card", "Delta card"]);
  await drag(page, "Alpha card", "Charlie card", 0.3);
  await stripIs(page, ["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  await orderIs(["Bravo card", "Charlie card", "Alpha card", "Delta card"]);
  await close(page);
});

test("up, to the top and to the end", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card", "Delta card"]);
  const page = await open(MAC, "/");
  await drag(page, "Delta card", "Bravo card", -0.2);
  await stripIs(page, ["Alpha card", "Delta card", "Bravo card", "Charlie card"]);
  await drag(page, "Charlie card", "Alpha card", -0.6);
  await stripIs(page, ["Charlie card", "Alpha card", "Delta card", "Bravo card"]);
  await drag(page, "Charlie card", "Bravo card", 1.5);
  await stripIs(page, ["Alpha card", "Delta card", "Bravo card", "Charlie card"]);
  await orderIs(["Alpha card", "Delta card", "Bravo card", "Charlie card"]);
  await close(page);
});

test("while it is held the ticket follows the pointer, rises, and the ones it passes step aside; the strip is not yet changed", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const page = await open(MAC, "/");
  const was = await rowAt(page, "Alpha card"), second = await rowAt(page, "Bravo card");
  await drag(page, "Alpha card", "Charlie card", 0.2, true);
  const held = await page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")];
    return { strip: document.getElementById("tikpins")!.classList.contains("pinsort"), lifted: rows.map(r => r.classList.contains("pinlifted")),
      tops: rows.map(r => Math.round(r.getBoundingClientRect().top)), shadow: getComputedStyle(rows[0]).boxShadow };
  });
  assert.equal(held.strip, true);
  assert.deepEqual(held.lifted, [true, false, false]);
  assert.ok(held.tops[0] > was.top + 2 * was.h - 8, "it is down by the pointer: " + JSON.stringify(held.tops));
  assert.ok(Math.abs(held.tops[1] - was.top) < 3, "Bravo stepped up into Alpha's place: " + JSON.stringify(held.tops) + " " + was.top);
  assert.ok(held.shadow !== "none", "it rises as the open ticket does");
  assert.deepEqual(await names(), ["Alpha card", "Bravo card", "Charlie card"], "nothing is asked of the board before the drop");
  assert.ok(second.top > was.top);
  await page.mouse.up();
  await settle(500);
  await stripIs(page, ["Bravo card", "Charlie card", "Alpha card"]);
  const after = await page.evaluate(() => ({ cls: [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")].map(r => r.className.includes("pinlifted") || r.style.translate !== "" || r.style.zIndex !== ""),
    strip: document.getElementById("tikpins")!.className }));
  assert.deepEqual(after.cls, [false, false, false], "nothing of the drag is left on the rows");
  assert.ok(!after.strip.includes("pinsort"));
  await close(page);
});

test("a press that does not move is a click as ever: it opens the card, and nothing moves", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const page = await open(MAC, "/");
  const at = await rowAt(page, "Bravo card");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down(); await page.mouse.move(at.x + 2, at.y + 1); await page.mouse.up();
  await page.waitForFunction(() => document.querySelector(".box.sel .title")?.textContent === "Bravo card", { timeout: 4000 });
  assert.deepEqual(await stripTitles(page), ["Alpha card", "Bravo card", "Charlie card"]);
  assert.deepEqual(await names(), ["Alpha card", "Bravo card", "Charlie card"]);
  await close(page);
});

test("the click that ends a drag opens no card", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const page = await open(MAC, "/");
  const before = await opened(page);
  await drag(page, "Alpha card", "Charlie card", 0.2);
  await stripIs(page, ["Bravo card", "Charlie card", "Alpha card"]);
  assert.equal(await opened(page), before, "no card was opened by the drop");
  await close(page);
});

test("a drop where it began changes nothing, and asks nothing of the board", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const page = await open(MAC, "/");
  const rev = ((await (await fetch(board.origin + "/state")).json()) as { rev: number }).rev;
  await drag(page, "Bravo card", "Bravo card", 0.1);
  assert.deepEqual(await stripTitles(page), ["Alpha card", "Bravo card", "Charlie card"]);
  await settle(300);
  assert.equal(((await (await fetch(board.origin + "/state")).json()) as { rev: number }).rev, rev);
  await close(page);
});

test("Escape puts the ticket back", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const page = await open(MAC, "/");
  await drag(page, "Alpha card", "Charlie card", 0.2, true);
  await page.keyboard.press("Escape");
  await settle(400);
  await page.mouse.up();
  await settle(300);
  assert.deepEqual(await stripTitles(page), ["Alpha card", "Bravo card", "Charlie card"]);
  assert.deepEqual(await names(), ["Alpha card", "Bravo card", "Charlie card"]);
  assert.equal(await page.evaluate(() => document.getElementById("tikpins")!.classList.contains("pinsort")), false);
  await close(page);
});

test("the pin's own press still unpins, and a plain press on a ticket of the list is not a drag", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const page = await open(MAC, "/");
  const pin = await page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>("#tikpins > .trow")].find(r => r.querySelector(".ttl")!.textContent === "Bravo card")!;
    const a = row.querySelector(".pinmark")!.getBoundingClientRect(), size = parseFloat(getComputedStyle(row.querySelector(".pinmark")!, "::before").width);
    return { x: a.left + size / 2, y: (a.top + a.bottom) / 2 };
  });
  await page.mouse.move(pin.x, pin.y);
  await settle(200);
  await page.mouse.click(pin.x, pin.y);
  await stripIs(page, ["Alpha card", "Charlie card"]);
  await orderIs(["Alpha card", "Charlie card"]);
  // a list ticket dragged: nothing is taken
  const loose = await page.evaluate(() => { const r = [...document.querySelectorAll<HTMLElement>("#tiksheet .trow")].find(r => r.querySelector(".ttl")!.textContent === "Loose card")!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: (r.top + r.bottom) / 2 }; });
  await page.mouse.move(loose.x, loose.y); await page.mouse.down(); await page.mouse.move(loose.x, loose.y - 120, { steps: 6 });
  assert.equal(await page.evaluate(() => document.getElementById("tikpins")!.classList.contains("pinsort")), false);
  await page.mouse.up();
  assert.deepEqual(await names(), ["Alpha card", "Charlie card"]);
  await close(page);
});

test("the order survives a reload, shows in a second window, and a card pinned after goes last", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card", "Delta card"]);
  const page = await open(MAC, "/"), other = await open(MAC, "/");
  await drag(page, "Delta card", "Alpha card", -0.3);
  await stripIs(page, ["Delta card", "Alpha card", "Bravo card", "Charlie card"]);
  await stripIs(other, ["Delta card", "Alpha card", "Bravo card", "Charlie card"]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#tikpins > .trow"), { timeout: 15000 });
  await stripIs(page, ["Delta card", "Alpha card", "Bravo card", "Charlie card"]);
  await api(`/pin?box=${cards["Echo card"]}&v=1`);
  await stripIs(page, ["Delta card", "Alpha card", "Bravo card", "Charlie card", "Echo card"]);
  await api(`/pin?box=${cards["Alpha card"]}&v=0`);
  await stripIs(page, ["Delta card", "Bravo card", "Charlie card", "Echo card"]);
  await close(other);
  await close(page);
});

test("the phone's strip reads the order the Mac dragged it to", async () => {
  await setStrip(["Alpha card", "Bravo card", "Charlie card"]);
  const page = await open(MAC, "/");
  await drag(page, "Alpha card", "Charlie card", 0.2);
  await stripIs(page, ["Bravo card", "Charlie card", "Alpha card"]);
  await orderIs(["Bravo card", "Charlie card", "Alpha card"]);
  const state = (await (await fetch(board.origin + "/m/state")).json()) as { boxes: { id: string; pinnedTs: number }[] };
  const phone = state.boxes.filter(b => b.pinnedTs > 0).sort((a, b) => a.pinnedTs - b.pinnedTs).map(b => b.id);
  assert.deepEqual(phone, ["Bravo card", "Charlie card", "Alpha card"].map(n => cards[n]));
  await close(page);
});
