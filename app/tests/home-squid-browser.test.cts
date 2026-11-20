// The home page's big squid turning into the Settings button, in the real pages: on the Mac
// (index.html) and the phone (m.html), each time the person switches to the home page the
// squid turns and the Settings button's glass comes round it where it stands, a press on it
// opens Settings as the bar's does, ten seconds after the switch the glass fades and the plain
// squid is left, and from home to a project and back to home starts the ten seconds over. Asked
// for reduced motion, nothing moves, and it is the button and goes back on the same clock.
// home-squid.test.cts covers the clock and the reset with a clock it turns by hand; this runs
// the pages' own code against the real one, so it takes about twenty seconds.
//
// Nothing here launches a browser: it connects to the test Chrome already running with a remote
// debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 unless set), opens background windows of
// its own with Target.createTarget, never brings one forward, silences every page before it
// loads, closes only its own, clears what the board copy's pages kept for its own origin and
// leaves the browser running. Port 8877 is never touched.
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
type Outcome = { ok: unknown } | { err: unknown };
const settled = (p: Promise<unknown>): Promise<Outcome> => p.then(ok => ({ ok }), err => ({ err }));
const runs: Record<string, Promise<Outcome>> = {};

before(async () => {
  try {
    browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  } catch (error) {
    throw new Error(`could not connect to the test Chrome at ${CDP_URL}; nothing here starts one. ${(error as Error).message}`);
  }
  session = await browser.target().createCDPSession();
  board = await startBoard({ extra: EXTRA, config: { compose_format_default: false } });
  await fetch(board.origin + "/settings", { method: "POST", body: JSON.stringify({ chimemuted: "1" }) });
  // the four runs are started together, so the whole file takes as long as the longest of them
  runs.mac = settled(mac(false));
  runs.phone = settled(phone(false));
  runs.macCalm = settled(mac(true));
  runs.phoneCalm = settled(phone(true));
});
after(async () => {
  for (const targetId of made) await session.send("Target.closeTarget", { targetId }).catch(() => {});
  if (session && board) await session.send("Storage.clearDataForOrigin", { origin: board.origin, storageTypes: "all" }).catch(() => {});
  if (session) await session.detach().catch(() => {});
  if (browser) await browser.disconnect();
  if (board) await board.stop();
});

async function open(viewport: typeof MAC | typeof PHONE, url: string, reduced: boolean) {
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", newWindow: false, background: true });
  made.push(targetId);
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId);
  const page = await target.page() as Page;
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(SILENCE);
  if (reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(board.origin + url, { waitUntil: "domcontentloaded" });
  // the board is shown: the startup curtain has gone, and squidSpin has been called as it went
  await page.waitForFunction(() => !document.getElementById("loading") && typeof setHome === "function" && document.getElementById("homemark")!.classList.contains("on"), { timeout: 20000 });
  await settle(400);
  await page.evaluate(() => setHome(false));   // a project is open
  await settle(300);
  return page;
}
// what the page draws of the home squid right now
const read = (page: Page) => page.evaluate(() => {
  const box = document.getElementById("homemarkbox")!, glass = document.getElementById("homesetbtn")!, squid = document.getElementById("homemark")!;
  const at = box.getBoundingClientRect(), word = document.getElementById("homebrandname")!.getBoundingClientRect();
  const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
  return {
    button: box.classList.contains("asbutton"), home: document.body.classList.contains("home"),
    glassShown: getComputedStyle(glass).visibility === "visible", glassOpacity: Number(getComputedStyle(glass).opacity),
    turning: squid.getAnimations().length, fading: glass.getAnimations().length,
    hit: hit ? hit.id : null, box: [at.left, at.top, at.width, at.height], word: word.left,
    ringed: glass.getBoundingClientRect().width > at.width,
  };
});
const notButton = (r: Awaited<ReturnType<typeof read>>) => !r.button;
async function waitFor(page: Page, want: boolean, timeout: number, polling: "raf" | number = "raf") {
  await page.waitForFunction((want: boolean) => document.getElementById("homemarkbox")!.classList.contains("asbutton") === want, { timeout, polling }, want);
}
// what moves in the first moments after a switch: the squid's turn and the glass's fade, or nothing
async function motion(page: Page, reduced: boolean) {
  const r = await read(page);
  if (reduced) assert.deepEqual([r.turning, r.fading], [0, 0], "something moved for a person who asked for no motion");
  else assert.deepEqual([r.turning, r.fading], [1, 1], "the squid did not turn and the glass fade in as home was switched to");
}

// the Mac: a project is open, home is switched to with the house, and left with a project
async function mac(reduced: boolean) {
  const page = await open(MAC, "/", reduced);
  assert.equal(notButton(await read(page)), true, "the squid was the button before home was switched to");
  await page.click("#homeico");
  await waitFor(page, true, 3000);
  const t0 = Date.now();
  await motion(page, reduced);
  await settle(1500);   // the turn and the glass are over
  const first = await read(page);
  assert.equal(first.home, true);
  assert.equal(first.glassShown, true, "the glass is not drawn");
  assert.equal(first.glassOpacity, 1, "the glass is not fully in");
  assert.equal(first.ringed, true, "the glass is not larger than the squid");
  assert.equal(first.hit, "homesetbtn", "a press at the squid's middle does not reach the Settings button");
  assert.equal(first.turning + first.fading, 0, "something is still moving 1.5 s on");
  // the press opens Settings, as the one in the bar does
  await page.click("#homesetbtn");
  await page.waitForFunction(() => document.body.classList.contains("setopen"), { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.getElementById("homesetbtn")!.getAttribute("aria-label")), "settings");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.body.classList.contains("setopen"), { timeout: 5000 });
  // home to a project at about 4 s, and back: the ten seconds start again
  await settle(Math.max(0, 4000 - (Date.now() - t0)));
  await page.evaluate(() => setHome(false));
  assert.equal(notButton(await read(page)), true, "the squid stayed the button after home was left");
  await settle(300);
  await page.click("#homeico");
  await waitFor(page, true, 3000);
  const t1 = Date.now();
  await motion(page, reduced);   // it turns again on the way back
  await settle(Math.max(0, 8000 - (Date.now() - t1)));   // more than ten seconds since the first switch
  assert.equal((await read(page)).button, true, "the first ten seconds went on running after a project and back");
  assert.equal((await read(page)).glassShown, true);
  // and goes ten seconds after the second
  await waitFor(page, false, 5000, 50);
  assert.ok(Date.now() - t1 >= 9800, "it went back before ten seconds were up: " + (Date.now() - t1));
  assert.ok(Date.now() - t1 < 11500, "it went back late: " + (Date.now() - t1));
  const plain = await read(page);
  assert.equal(plain.glassShown, false, "the glass is still drawn");
  assert.equal(plain.turning + plain.fading, 0);
  assert.notEqual(plain.hit, "homesetbtn", "the plain squid still takes a press as the button");
  // the squid never moved the word, or the box it stands in
  assert.deepEqual(plain.box, first.box, "the squid's box moved");
  assert.equal(plain.word, first.word, "the word moved");
  await page.close();
  return first;
}

// the phone: home is switched to from the project list, Settings is the drawer
async function phone(reduced: boolean) {
  const page = await open(PHONE, "/m", reduced);
  assert.equal(notButton(await read(page)), true, "the squid was the button before home was switched to");
  await page.tap("#projbtn");
  await settle(500);
  await page.tap("#homeico");
  await waitFor(page, true, 3000);
  const t0 = Date.now();
  await motion(page, reduced);
  await settle(1500);
  const first = await read(page);
  assert.equal(first.home, true);
  assert.equal(first.glassShown, true, "the glass is not drawn");
  assert.equal(first.glassOpacity, 1);
  assert.equal(first.ringed, true);
  assert.equal(first.hit, "homesetbtn", "a tap at the squid's middle does not reach the Settings button");
  assert.equal(first.turning + first.fading, 0);
  await page.tap("#homesetbtn");
  await page.waitForFunction(() => document.getElementById("settings")!.classList.contains("open"), { timeout: 5000 });
  await page.evaluate(() => hideMenu(settings));
  await page.waitForFunction(() => !document.getElementById("settings")!.classList.contains("open"), { timeout: 5000 });
  // ten seconds after the switch, the plain squid
  await waitFor(page, false, 12000 - (Date.now() - t0), 50);
  assert.ok(Date.now() - t0 >= 9800, "it went back before ten seconds were up: " + (Date.now() - t0));
  const plain = await read(page);
  assert.equal(plain.glassShown, false);
  assert.equal(plain.turning + plain.fading, 0);
  assert.deepEqual(plain.box, first.box, "the squid's box moved");
  assert.equal(plain.word, first.word, "the word moved");
  await page.close();
  return first;
}

const done = async (name: string) => { const r = await runs[name]; if ("err" in r) throw r.err; return r.ok as Awaited<ReturnType<typeof read>>; };

test("Mac: a switch to home turns the squid into the Settings button, a press opens Settings, ten seconds on it is the squid again, and a trip to a project and back starts the ten seconds over", async () => {
  await done("mac");
});
test("phone: a switch to home turns the squid into the Settings button, a tap opens Settings, and ten seconds on it is the squid again", async () => {
  await done("phone");
});
test("Mac, reduced motion: the button at once with nothing moving, and the squid again on the same clock", async () => {
  await done("macCalm");
});
test("phone, reduced motion: the button at once with nothing moving, and the squid again on the same clock", async () => {
  await done("phoneCalm");
});
