// The phone's search in a real page: Command + F from a paired keyboard, or a tap on the row's search glass, opens the Mac's
// panel on the phone page at 375 by 812 and 390 by 844 with touch, the words typed bring
// the board's cards, Enter opens one, Escape shuts it, a tap on the shade over a dock
// button shuts it and leaves the button alone, and with the room cut to a keyboard's the
// panel ends 48 px above it. At 1512 by 982 the Mac's own bar keeps its sizes, shade and
// glass. Attaches to the existing test Chrome on 127.0.0.1:9223 and makes background
// targets only: it never starts, activates or closes the browser, and closes only its own
// targets. The board is a copy in a throwaway folder.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { before, after, test }: typeof import("node:test") = require("node:test");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const CDP_URL = "http://127.0.0.1:9223";
let browser: import("puppeteer-core").Browser, session: import("puppeteer-core").CDPSession, board: BoardFixture;
const targets = new Set<string>();
const pause: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));
const TITLES = ["Gutter repair at the back", "Gutters and guttering", "Fence post gutter guard", "Shed roof felt", "Bird feeder"];

before(async () => {
  browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  session = await browser.target().createCDPSession();
  const { targetInfos } = await session.send("Target.getTargets");
  assert.ok(targetInfos.some(t => t.type === "page"), "no existing test-browser window; creation stopped");
  board = await startBoard({ extra: ["card_search.py"] });
  await fetch(board.origin + "/settings", { method: "POST", body: JSON.stringify({ chimemuted: "1" }) });
  for (const title of TITLES) assert.equal((await board.call("POST", "/create?project=facilitator", title)).status, 200);
});
after(async () => {
  for (const targetId of targets) { try { await session.send("Target.closeTarget", { targetId }); } catch {} }
  if (session) await session.detach();
  if (browser) await browser.disconnect();
  if (board) await board.stop();
});

// a page that makes no sound, hung before its own scripts run
function silence() {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  const connect: (this: AudioNode, ...args: unknown[]) => unknown = AudioNode.prototype.connect as never;
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    return args[0] instanceof AudioDestinationNode ? args[0] : connect.apply(this, args);
  } as never;
}
async function page(route: string, viewport: import("puppeteer-core").Viewport) {
  let wanted: string, receive!: (target: RespHarnessTarget) => void, timer: NodeJS.Timeout | undefined;
  const seen: RespHarnessTarget[] = [];
  const found = new Promise<RespHarnessTarget>((resolve, reject) => {
    receive = resolve; timer = setTimeout(() => reject(new Error("background target did not attach")), 10000);
  });
  const created: (target: RespHarnessTarget) => unknown = target => target._targetId === wanted ? receive(target) : seen.push(target);
  browser.on("targetcreated", created);
  let tab: import("puppeteer-core").Page;
  try {
    const { targetId } = await session.send("Target.createTarget", { url: "about:blank", background: true, newWindow: false });
    wanted = targetId; targets.add(targetId);
    const early = seen.find(t => t._targetId === targetId); if (early) receive(early);
    tab = await (await found).page() as import("puppeteer-core").Page;
  } finally { clearTimeout(timer); browser.off("targetcreated", created); found.catch(() => {}); }
  await tab.setViewport(viewport);
  const emulation = await tab.target().createCDPSession();
  await emulation.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await tab.evaluateOnNewDocument(silence);
  await tab.evaluateOnNewDocument(() => { try { localStorage.clear(); localStorage.setItem("chimemuted", "1"); } catch {} });
  await tab.goto(board.origin + route, { waitUntil: "domcontentloaded" });
  await tab.waitForFunction(() => typeof lastState !== "undefined" && lastState, { timeout: 15000, polling: 100 });
  return tab;
}
async function phone(viewport: { width: number; height: number }) {
  const tab = await page("/m", { ...viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await tab.waitForFunction(() => !document.getElementById("loading"), { timeout: 15000 });
  await pause(400);
  return tab;
}
const commandF: (tab: import("puppeteer-core").Page) => Promise<void> = async tab => {
  await tab.keyboard.down("Meta");
  await tab.keyboard.press("KeyF");
  await tab.keyboard.up("Meta");
};
const look = (tab: import("puppeteer-core").Page) => tab.evaluate(() => {
  const q = (s: string) => document.querySelector<HTMLElement>(s)!;
  const panel = q("#searchpanel"), shade = q("#searchshade"), field = q("#searchq");
  const r = panel.getBoundingClientRect(), cp = getComputedStyle(panel);
  return { open: document.body.classList.contains("searchopen"), focused: document.activeElement === field,
    left: r.left, top: r.top, width: r.width, bottom: r.bottom, maxHeight: cp.maxHeight, tint: cp.getPropertyValue("--qn-tint").trim(),
    face: cp.backgroundColor, shade: getComputedStyle(shade).backgroundColor, fieldSize: getComputedStyle(field).fontSize,
    rows: document.querySelectorAll("#searchlist .srow").length };
});
// the alpha of a computed colour, whether it reads rgba(...) or color(srgb ... / a)
const alphaOf: (color: string) => number = color => Number((/[/,]\s*([\d.]+)\s*\)$/.exec(color) || [])[1]);
const settled = (ms = 700) => pause(ms);

for (const size of [{ width: 375, height: 812 }, { width: 390, height: 844 }]) {
  test(`${size.width} by ${size.height}: Command + F opens the Mac's panel in the Mac's sizes, with the phone's shade and glass, and the field holding the keys`, async () => {
    const tab = await phone(size);
    try {
      assert.equal((await look(tab)).open, false);
      await commandF(tab);
      await settled();
      const open = await look(tab);
      assert.equal(open.open, true);
      assert.equal(open.focused, true, "the field has the keys");
      // the Mac's rules measured here: 87% of the width less nothing more than 48 px, a share of the height down
      assert.ok(Math.abs(open.width - (size.width - 48)) < 1, "width " + open.width);
      assert.ok(Math.abs(open.top - Math.max(64, size.height * 0.16)) < 1, "top " + open.top);
      assert.ok(Math.abs(open.left * 2 + open.width - size.width) < 1, "centred");
      assert.equal(open.fieldSize, "21px");
      assert.equal(open.tint, "1");
      assert.equal(open.face, "rgb(255, 255, 255)", "the glass is white all through");
      assert.equal(alphaOf(open.shade), 0.42, open.shade);
      assert.equal(await tab.evaluate(() => document.getElementById<HTMLInputElement>("searchq")!.placeholder), "Search your board");
      await tab.keyboard.press("Escape");
      await settled(400);
      assert.equal((await look(tab)).open, false);
    } finally { await tab.close(); }
  });

  test(`${size.width} by ${size.height}: typed words bring the cards, Enter opens one, Escape shuts it, and the room cut to a keyboard's holds the panel 48 px above it`, async () => {
    const tab = await phone(size);
    try {
      await commandF(tab);
      await tab.keyboard.type("gutter");
      await tab.waitForFunction(() => document.querySelectorAll("#searchlist .srow").length >= 3, { timeout: 15000, polling: 100 });
      const results = await tab.evaluate(() => [...document.querySelectorAll("#searchlist .stitle")].map(t => t.textContent));
      assert.ok(results.length >= 3 && results.some(t => /Gutters/.test(t || "")), JSON.stringify(results));
      assert.equal(await tab.evaluate(() => document.querySelectorAll("#searchlist .srow.hot").length), 1, "the first card is picked");
      // the room the on-screen keyboard leaves: the panel's room is --vvh less its top less 48. the page
      // writes the visual viewport's height on the panel itself, not on the root (the root holds the card list)
      await tab.evaluate(() => document.getElementById("searchpanel")!.style.setProperty("--vvh", "476px"));
      await settled(200);
      const cut = await look(tab);
      assert.ok(Math.abs(parseFloat(cut.maxHeight) - (476 - cut.top - 48)) < 0.6, cut.maxHeight);
      assert.ok(cut.bottom <= 476 - 48 + 0.6, "the panel ends " + (476 - cut.bottom) + " above the keyboard");
      await tab.evaluate(() => document.getElementById("searchpanel")!.style.removeProperty("--vvh"));
      // Enter opens the picked card as a link to it opens it
      const picked = await tab.evaluate(() => {
        const row = document.querySelector<HTMLElement>("#searchlist .srow.hot")!;
        return row.querySelector(".stitle")!.textContent;
      });
      await tab.keyboard.press("Enter");
      await settled(500);
      assert.equal((await look(tab)).open, false);
      const shown = await tab.evaluate(() => (lastState!.boxes.find(b => b.id === selectedId) || {}).title);
      assert.equal(shown, picked);
    } finally { await tab.close(); }
  });

  test(`${size.width} by ${size.height}: the keyboard's Done button blurs the field and the search shuts, and a tap on a card still opens it`, async () => {
    const tab = await phone(size);
    try {
      const glass = await tab.evaluate(() => { const r = document.getElementById("srchbtn")!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await tab.touchscreen.tap(glass.x, glass.y);
      await settled();
      assert.equal((await look(tab)).open, true);
      await tab.keyboard.type("gutter");
      await tab.waitForFunction(() => document.querySelectorAll("#searchlist .srow").length >= 3, { timeout: 15000, polling: 100 });
      // the field loses the focus the way the checkmark makes it
      await tab.evaluate(() => document.getElementById("searchq")!.blur());
      await settled(600);
      const shut = await look(tab);
      assert.equal(shut.open, false);
      assert.equal(shut.focused, false);
      assert.equal(await tab.evaluate(() => getComputedStyle(document.getElementById("searchpanel")!).visibility), "hidden");
      assert.equal(await tab.evaluate(() => getComputedStyle(document.getElementById("searchshade")!).visibility), "hidden");
      assert.equal(await tab.evaluate(() => document.getElementById("srchbtn")!.getAttribute("aria-expanded")), "false");
      // a tap on a card in the list opens that card
      await tab.touchscreen.tap(glass.x, glass.y);
      await settled();
      await tab.keyboard.type("Gutters and");
      await tab.waitForFunction(() => document.querySelectorAll("#searchlist .srow").length >= 1, { timeout: 15000, polling: 100 });
      await settled(300);
      const row = await tab.evaluate(() => {
        const r = document.querySelector("#searchlist .srow")!.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, title: document.querySelector("#searchlist .stitle")!.textContent };
      });
      await tab.touchscreen.tap(row.x, row.y);
      await settled(600);
      assert.equal((await look(tab)).open, false);
      assert.equal(await tab.evaluate(() => (lastState!.boxes.find(b => b.id === selectedId) || {}).title), row.title);
    } finally { await tab.close(); }
  });

  test(`${size.width} by ${size.height}: a tap on the shade over a dock button shuts the search and leaves the button unpressed`, async () => {
    const tab = await phone(size);
    try {
      await tab.evaluate(() => {
        const w = window as typeof window & { pressed?: number };
        w.pressed = 0;
        for (const b of document.querySelectorAll("#dock button, #dock a")) b.addEventListener("click", () => { w.pressed!++; }, true);
      });
      const at = await tab.evaluate(() => {
        const b = document.querySelector("#dock button, #dock a");
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      assert.ok(at, "the dock has a button to tap");
      await commandF(tab);
      await settled();
      assert.equal((await look(tab)).open, true);
      await tab.touchscreen.tap(at!.x, at!.y);
      await settled(500);
      assert.equal((await look(tab)).open, false);
      assert.equal(await tab.evaluate(() => (window as typeof window & { pressed?: number }).pressed), 0, "the button under the shade was pressed");
      // a touch at the left edge pulls no drawer while it is open
      await commandF(tab);
      await settled();
      await tab.touchscreen.touchStart(8, 400);
      await tab.touchscreen.touchMove(220, 400);
      await tab.touchscreen.touchEnd();
      await settled(400);
      assert.equal(await tab.evaluate(() => document.body.classList.contains("menuout") || document.body.classList.contains("menudrag")), false);
      assert.equal((await look(tab)).open, true);
    } finally { await tab.close(); }
  });
}

test("the Mac board at 1512 by 982: its bar keeps its sizes, its shade at 24% and its glass at .77", async () => {
  const tab = await page("/", { width: 1512, height: 982 });
  try {
    await tab.evaluate(() => { setHome(false); });
    await pause(600);
    await commandF(tab);
    await settled();
    const mac = await look(tab);
    assert.equal(mac.open, true);
    assert.equal(mac.width, 640);
    assert.ok(Math.abs(mac.top - 982 * 0.16) < 0.6, "top " + mac.top);
    assert.ok(Math.abs(parseFloat(mac.maxHeight) - (982 - mac.top - 48)) < 0.6, mac.maxHeight);
    assert.equal(Number(mac.tint), 0.77);
    assert.equal(mac.fieldSize, "21px");
    assert.equal(alphaOf(mac.shade), 0.24, mac.shade);
    assert.equal(alphaOf(mac.face), 0.77, mac.face);
    await tab.keyboard.press("Escape");
  } finally { await tab.close(); }
});

test("a tap on the row's search glass opens the same bar, Escape and a tap on the shade shut it, Enter opens a card, and the glass is labelled Search", async () => {
  for (const size of [{ width: 375, height: 812 }, { width: 430, height: 932 }]) {
    const tab = await phone(size);
    try {
      const glass = await tab.$eval("#srchbtn", b => ({ label: b.getAttribute("aria-label"), expanded: b.getAttribute("aria-expanded"), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height, radius: parseFloat(getComputedStyle(b).borderTopLeftRadius) }));
      assert.equal(glass.label, "Search");
      assert.ok(Math.abs(glass.w - glass.h) < 0.1 && Math.abs(glass.radius - glass.h / 2) < 0.1, "the glass is a circle");
      const order = await tab.evaluate(() => [...document.querySelectorAll("#dock .dockbtn")].map(b => b.id));
      assert.deepEqual(order, ["tikbtn", "projbtn", "srchbtn", "tikadd", "setbtn"]);
      await tab.tap("#srchbtn");
      await settled();
      const open = await look(tab);
      assert.equal(open.open, true);
      assert.equal(open.focused, true);
      assert.equal(await tab.$eval("#srchbtn", b => b.getAttribute("aria-expanded")), "true");
      await tab.keyboard.press("Escape");
      await settled();
      assert.equal((await look(tab)).open, false);
      assert.equal(await tab.$eval("#srchbtn", b => b.getAttribute("aria-expanded")), "false");
      await tab.tap("#srchbtn");
      await settled();
      await tab.mouse.click(size.width / 2, size.height - 3);
      await settled();
      assert.equal((await look(tab)).open, false, "the shade did not shut it");
      await tab.tap("#srchbtn");
      await settled();
      await tab.keyboard.type("gutter");
      await settled(1200);
      await tab.keyboard.press("Enter");
      await settled();
      assert.equal((await look(tab)).open, false, "Enter did not open a card and shut the bar");
    } finally { await tab.close(); }
  }
});
