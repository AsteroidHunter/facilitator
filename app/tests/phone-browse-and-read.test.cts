// browsing cards on the phone without selecting them, in a real page: a card
// only arrived at (a swipe, the keys, a tab, opening the app) is on screen
// and unread; a card that is used (a tap on it or into its reply box, Enter,
// typing) is selected and read. the card wears the drop shadow either way, and
// only a double tap on the empty page lowers it (raised-by-default.test.cjs).
// the desktop board's own version of this is in browse-and-read.test.cjs.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { copyBridgeFiles, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || path.join(ROOT, "../data/.venv/bin/python3");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const SHOTS = process.env.PHONE_BROWSE_SHOTS || "";
const pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms));

// one card per test that reads, so what a test reads never reaches another
const CARDS = [
  ["0", "facilitator", "meta"], ["1.1", "facilitator", "now"], ["1.2", "facilitator", "now"],
  ["1.3", "facilitator", "now"], ["1.4", "facilitator", "now"], ["1.5", "facilitator", "now"],
  ["1.6", "facilitator", "now"], ["1.7", "facilitator", "meta"], ["1.8", "facilitator", "meta"], ["2.1", "pastureland", "now"], ["2.2", "pastureland", "now"],
];
const SELECTED_SHADOW = "rgba(60, 45, 20, 0.18) 0px 2px 18px 0px, rgba(60, 45, 20, 0.1) 0px 1px 3px 0px";

let browser: import("puppeteer-core").Browser, child: import("node:child_process").ChildProcess, fixture: string, origin: string;

async function post(route: string, body = ""){ return fetch(origin + route, { method: "POST", body }); }
async function answer(id: string, n: number){
  const project = CARDS.find(c => c[0] === id)![1];
  assert.equal((await post(`/send?box=${id}`, "a question")).status, 200);
  const claim = await (await fetch(`${origin}/wait?project=${project}&timeout=5`)).json();
  assert.equal(claim.box, id);
  assert.equal((await post(`/ack?project=${project}&token=${encodeURIComponent(claim.ack)}`)).status, 200);
  const reply = `**Answer ${n}.** The path is laid and the beds are marked out.\n\n` +
    "A narrow gravel path separates the beds. Keep its edges visible so visitors can see where each planting area begins and ends.\n\n" +
    "The tools belong on the low shelf beside the gate. Put the watering can near the tap and leave the hand fork within reach.";
  assert.equal((await post(`/reply?box=${id}&ctx=Invented+fixture`, reply)).status, 200);
}
async function seenOf(id: string){ return (await (await fetch(origin + "/state")).json() as PhoneBrowseAndReadState).boxes.find(b => b.id === id)!.seen || 0; }
async function until(check: () => Promise<unknown>, ms = 6000){
  const deadline = Date.now() + ms;
  let last;
  while (Date.now() < deadline){
    last = await check();
    if (last) return last;
    await pause(60);
  }
  throw new Error("the page never got there; last answer " + JSON.stringify(last));
}

before(async () => {
  fixture = appFolder("phone-browse-");
  const port = await freePortPair();
  const source = (await readFile(path.join(ROOT, "server.py"), "utf8")).replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  await writeFile(path.join(fixture, "server.py"), source);
  copyBridgeFiles(fixture);
  for (const name of ["m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "card-markdown.js", "card-tokens.css",
                      "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js", "index.html", "page.html"])
    await copyFile(path.join(ROOT, name), path.join(fixture, name));
  await mkdir(path.join(fixture, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets"))) await copyFile(path.join(ROOT, "assets", name), path.join(fixture, "assets", name));
  await writeFile(path.join(dataOf(fixture), "seed.json"), JSON.stringify({
    title: "phone browse fixture",
    items: CARDS.map(([id, project, bucket]) => ({ id, bucket, title: `Card ${id}`, project: project, context: "" })),
  }));
  origin = `http://127.0.0.1:${port}`;
  child = spawn(PYTHON, [path.join(fixture, "server.py")], {
    cwd: fixture, env: { ...process.env, FACILITATOR_TEST_PORT: String(port) }, stdio: "ignore",
  });
  for (let i = 0; ; i++){
    try { if ((await fetch(origin + "/state")).ok) break; } catch {}
    assert.ok(i < 400 && child.exitCode === null, "the fixture server did not start");
    await pause(25);
  }
  for (const [id] of CARDS) await answer(id, 1);
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--disable-background-networking", "--no-first-run"] });
});

after(async () => {
  if (browser) await browser.close();
  if (child && child.exitCode === null){ child.kill("SIGTERM"); await once(child, "exit"); }
  if (fixture) await rm(path.dirname(fixture), { recursive: true, force: true });
});

// the phone page in a browsing context of its own, so storage never carries over
async function openPhone(storage?: Record<string, string>){
  const context = await browser.createBrowserContext();
  const page: PhoneBrowseAndReadPage = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  if (storage) await page.evaluateOnNewDocument(items => {
    if (location.protocol !== "http:") return;
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
  }, storage);
  await page.setViewport(PHONE);
  await page.goto(origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof lastState !== "undefined" && lastState !== null, { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById("loading"), { timeout: 15000 });
  await pause(400);
  const cdp = await page.createCDPSession();
  return { page, cdp, problems, close: () => context.close() };
}

// what the page shows now: the card, whether it is selected, what its pane wears
const look: (p: PhoneBrowseAndReadPhone) => Promise<PhoneBrowseAndReadLook> = p => p.page.evaluate(() => {
  const box = document.querySelector("#cards .box.sel");
  const ta = box && box.querySelector("textarea");
  const shadow = getComputedStyle(document.getElementById("pane")!).boxShadow;
  return {
    shown: box ? box.id.replace(/^box-/, "") : null, selected: selectedId,
    browsing, bodyBrowsing: document.body.classList.contains("browsing"), lowered: document.body.classList.contains("lowered"),
    shadow: shadow === "none" ? "flat" : shadow, typing: !!ta && document.activeElement === ta,
    read: Object.keys(seenTotals).filter(id => seenTotals[id] > 0 && (seenReplies[id] || 0) >= seenTotals[id]).sort(),
  };
});
function assertBrowsed(state: PhoneBrowseAndReadLook, id: string, why: string){
  assert.equal(state.shown, id, why + ": card on screen");
  assert.equal(state.browsing, true, why + ": not browsing");
  assert.equal(state.bodyBrowsing, true, why + ": body not marked browsing");
  assert.equal(state.lowered, false, why + ": the card is lowered");
  assert.equal(state.shadow, SELECTED_SHADOW, why + ": the card has no drop shadow");
  assert.ok(!state.read.includes(id), why + ": the card was marked read");
}
function assertSelected(state: PhoneBrowseAndReadLook, id: string, why: string){
  assert.equal(state.shown, id, why + ": card on screen");
  assert.equal(state.browsing, false, why + ": still browsing");
  assert.equal(state.shadow, SELECTED_SHADOW, why + ": the card has no drop shadow");
  assert.ok(state.read.includes(id), why + ": the card is not read");
}

async function touch(p: PhoneBrowseAndReadPhone, type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", x: number, y: number){
  await p.cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x, y }] });
}
async function swipe(p: PhoneBrowseAndReadPhone, dir: number, { hold = false } = {}){
  const at = await p.page.$eval("article.box.sel .head", el => ({ x: innerWidth / 2, y: el.getBoundingClientRect().top + 12 }));
  await touch(p, "touchStart", at.x, at.y);
  await touch(p, "touchMove", at.x + dir * 130, at.y);
  if (hold) return at;
  await touch(p, "touchEnd", at.x + dir * 130, at.y);
  await pause(450);
  return at;
}
async function chord(p: PhoneBrowseAndReadPhone, mods: import("puppeteer-core").KeyInput[], key: import("puppeteer-core").KeyInput){
  for (const m of mods) await p.page.keyboard.down(m);
  await p.page.keyboard.press(key);
  for (const m of [...mods].reverse()) await p.page.keyboard.up(m);
  await pause(400);
}
async function tap(p: PhoneBrowseAndReadPhone, selector: string){
  const at = await p.page.$eval(selector, el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 40) }; });
  await p.page.touchscreen.tap(at.x, at.y);
  await pause(400);
}
// a project chosen in the list the capsule in the row of buttons opens, the
// way the tab row across the top used to be tapped
async function pick(p: PhoneBrowseAndReadPhone, project: string){
  await tap(p, "#projbtn");
  await tap(p, `#projlist .projrow[data-project="${project}"]`);
}
const READING = "article.box.sel .reply";
const REPLY_BOX = "article.box.sel textarea";

test("arriving at a card only browses it: nothing is read and the card stands raised", async () => {
  // opening the app on the lane's own pick, and on a card the last visit left
  let p = await openPhone();
  const first = (await look(p)).shown;
  assertBrowsed(await look(p), first!, "app open");
  assert.deepEqual(p.problems, []);
  await p.close();
  p = await openPhone({ selbox: "1.2" });
  assertBrowsed(await look(p), "1.2", "app open on a saved card");
  await p.close();
  // a swipe either way, each key that only moves between cards, a tab switch
  const walks: [string, (p: PhoneBrowseAndReadPhone) => Promise<unknown>][] = [
    ["swipe to the next card", p => swipe(p, -1)],
    ["swipe to the previous card", p => swipe(p, 1)],
    ["Control+Shift+Right", p => chord(p, ["Control", "Shift"], "ArrowRight")],
    ["Control+Shift+Left", p => chord(p, ["Control", "Shift"], "ArrowLeft")],
    ["Right arrow", p => chord(p, [], "ArrowRight")],
    ["Left arrow", p => chord(p, [], "ArrowLeft")],
  ];
  for (const [name, go] of walks){
    p = await openPhone();
    const from = (await look(p)).shown;
    await go(p);
    const now = await look(p);
    assert.notEqual(now.shown, from, name + ": the card did not change");
    assertBrowsed(now, now.shown!, name);
    assert.equal(now.typing, false, name + ": the reply box took the caret");
    await p.close();
  }
  p = await openPhone();
  await pick(p, "pastureland");
  const tab = await look(p);
  assert.ok(tab.shown && tab.shown.startsWith("2."), "the tab did not show its own card");
  assertBrowsed(tab, tab.shown, "tab switch");
  await p.close();
  for (const [id] of CARDS) assert.equal(await seenOf(id), 0, `card ${id} was read on the board by arriving`);
});

test("a tap on the card's reading area selects it and reads it", async () => {
  const p = await openPhone({ selbox: "1.1" });
  assertBrowsed(await look(p), "1.1", "before the tap");
  await tap(p, READING);
  assertSelected(await look(p), "1.1", "after the tap");
  await until(async () => (await seenOf("1.1")) === 1);
  assert.equal(await seenOf("1.2"), 0, "a neighbour was read too");
  if (SHOTS){ await mkdir(SHOTS, { recursive: true }); await p.page.screenshot({ path: path.join(SHOTS, "selected.png") }); }
  assert.deepEqual(p.problems, []);
  await p.close();
});

test("a tap into the reply box, and typing there, select the card and read it", async () => {
  const p = await openPhone({ selbox: "1.2" });
  assertBrowsed(await look(p), "1.2", "before the tap");
  if (SHOTS){ await mkdir(SHOTS, { recursive: true }); await p.page.screenshot({ path: path.join(SHOTS, "browsed.png") }); }
  // every time the page reads a card is counted, so the key typed is told apart from the tap
  await p.page.evaluate(() => {
    window.readCalls = 0;
    const real = markSeen;
    markSeen = id => { window.readCalls++; return real(id); };
  });
  await tap(p, REPLY_BOX);
  const tapped = await look(p);
  assertSelected(tapped, "1.2", "after the tap into the box");
  assert.equal(tapped.typing, true, "the caret is not in the box");
  await until(async () => (await seenOf("1.2")) === 1);
  const before = await p.page.evaluate(() => window.readCalls);
  await p.page.keyboard.type("hi");
  await pause(200);
  assert.ok(await p.page.evaluate(() => window.readCalls) > before, "a key typed in the box did not count as using the card");
  assertSelected(await look(p), "1.2", "after typing");
  assert.deepEqual(p.problems, []);
  await p.close();
});

test("Enter selects the card and lands the caret in the reply box; Escape leaves the box, then unselects", async () => {
  const p = await openPhone({ selbox: "1.3" });
  assertBrowsed(await look(p), "1.3", "before Enter");
  await chord(p, [], "Enter");
  const entered = await look(p);
  assertSelected(entered, "1.3", "after Enter");
  assert.equal(entered.typing, true, "Enter did not land the caret in the box");
  await chord(p, [], "Escape");
  const left = await look(p);
  assertSelected(left, "1.3", "after the first Escape");
  assert.equal(left.typing, false, "the first Escape kept the caret in the box");
  await chord(p, [], "Escape");
  const off = await look(p);
  assert.equal(off.shown, "1.3");
  assert.equal(off.browsing, true, "the second Escape did not unselect");
  assert.equal(off.shadow, SELECTED_SHADOW, "the unselected card lost its shadow");
  assert.equal(off.lowered, false, "Escape lowered the card");
  assert.ok(off.read.includes("1.3"), "unselecting took the read mark back");
  await chord(p, [], "Enter");
  assertSelected(await look(p), "1.3", "Enter again");
  assert.deepEqual(p.problems, []);
  await p.close();
});

test("a step that carries the caret along selects the card it lands on", async () => {
  const p = await openPhone({ activeproj: "pastureland", selbox: "2.1" });
  assertBrowsed(await look(p), "2.1", "before");
  await tap(p, REPLY_BOX);
  assertSelected(await look(p), "2.1", "after the tap into the box");
  await chord(p, ["Control", "Shift"], "ArrowRight");
  const stepped = await look(p);
  assert.equal(stepped.shown, "2.2");
  assertSelected(stepped, "2.2", "after the step with the caret");
  assert.equal(stepped.typing, true, "the caret did not come along");
  await p.close();
});

test("a row tapped in the drawer is chosen, not browsed", async () => {
  const p = await openPhone({ selbox: "1.4" });
  assertBrowsed(await look(p), "1.4", "before");
  await p.page.evaluate(() => openDrawer());
  await pause(500);
  await p.page.evaluate(() => document.querySelector<HTMLElement>('#tiklist .trow[data-id="1.5"]')!.click());
  await pause(500);
  assertSelected(await look(p), "1.5", "after the row tap");
  await until(async () => (await seenOf("1.5")) === 1);
  assert.equal(await seenOf("1.4"), 0, "the card left behind was read");
  await p.close();
});

test("the home page unselects the card, so a project brings it back browsed", async () => {
  const p = await openPhone({ selbox: "1.6" });
  await tap(p, READING);
  assertSelected(await look(p), "1.6", "after the tap");
  await p.page.evaluate(() => house.click());
  await pause(400);
  assert.equal((await look(p)).browsing, true, "the home page left the card selected");
  await pick(p, "facilitator");
  const back = await look(p);
  assert.ok(back.shown, "the project showed no card");
  assertBrowsed(back, back.shown, "coming back from home");
  await p.close();
});

test("a reply that lands is read at once on the selected card while the window is in front, never on a browsed one", async () => {
  // selected, the caret in the box: read as it lands
  let p = await openPhone({ selbox: "0" });
  await tap(p, REPLY_BOX);
  assertSelected(await look(p), "0", "in the box");
  await answer("0", 2);
  await p.page.waitForFunction(() => seenTotals["0"] >= 2, { timeout: 15000 });
  await until(async () => (await seenOf("0")) === 2);
  assert.ok((await look(p)).read.includes("0"), "the reply that landed under the caret is unread");
  await p.close();
  // selected with the caret out of the box (a tap on the card): read as it lands
  p = await openPhone({ selbox: "1.3" });
  await tap(p, READING);
  const left = await look(p);
  assertSelected(left, "1.3", "selected, the caret out of the box");
  assert.equal(left.typing, false);
  await until(async () => (await seenOf("1.3")) === 1);
  await answer("1.3", 2);
  await p.page.waitForFunction(() => seenTotals["1.3"] >= 2, { timeout: 15000 });
  await until(async () => (await seenOf("1.3")) === 2);
  assertSelected(await look(p), "1.3", "after the reply landed");
  await p.close();
  // selected, but the window is behind another app: it stays unread, and is read
  // once the person is back and uses the card
  p = await openPhone({ selbox: "1.5" });
  await tap(p, READING);
  assertSelected(await look(p), "1.5", "selected");
  await until(async () => (await seenOf("1.5")) === 1);
  await p.page.evaluate(() => { document.hasFocus = () => false; });
  await answer("1.5", 2);
  await p.page.waitForFunction(() => seenTotals["1.5"] >= 2, { timeout: 15000 });
  await pause(1500);
  assert.equal(await seenOf("1.5"), 1, "a reply landing while the window was behind was read");
  await p.page.evaluate(() => { delete (document as any).hasFocus; });
  await tap(p, READING);
  await until(async () => (await seenOf("1.5")) === 2);
  await p.close();
  // browsed: the answer waits, window in front or not
  p = await openPhone({ selbox: "1.4" });
  assertBrowsed(await look(p), "1.4", "browsed");
  await answer("1.4", 2);
  await p.page.waitForFunction(() => seenTotals["1.4"] >= 2, { timeout: 15000 });
  await pause(1500);
  assertBrowsed(await look(p), "1.4", "after the reply landed");
  assert.equal(await seenOf("1.4"), 0, "a reply landing on a browsed card was read");
  await p.close();
});

test("choosing the open project in the list unselects the card and leaves it on screen", async () => {
  const p = await openPhone({ selbox: "1.1" });
  await tap(p, READING);
  assertSelected(await look(p), "1.1", "after the tap");
  await pick(p, "facilitator");
  const off = await look(p);
  assert.equal(off.shown, "1.1", "the card left the screen");
  assert.equal(off.browsing, true, "choosing the open project did not unselect");
  assert.equal(off.shadow, SELECTED_SHADOW, "the unselected card lost its shadow");
  assert.ok(off.read.includes("1.1"), "unselecting took the read mark back");
  // on a browsed card the row is only a project: it shows the lane's own pick, browsed
  await pick(p, "facilitator");
  const again = await look(p);
  assert.equal(again.browsing, true, "the open project chosen again selected a card");
  assert.equal(again.shadow, SELECTED_SHADOW, "the open project chosen again took the shadow off the card");
  // the other project only browses
  await pick(p, "pastureland");
  const other = await look(p);
  assert.ok(other.shown && other.shown.startsWith("2."), "the other project showed no card of its own");
  assert.equal(other.browsing, true, "the other project selected a card");
  assert.equal(other.shadow, SELECTED_SHADOW, "the other project took the shadow off the card");
  await p.close();
});

test("the ticket of the card on screen is lifted in the drawer, browsed or selected, and the unread title stays darker", async () => {
  const p = await openPhone({ selbox: "1.4" });
  const rows = () => p.page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#tiklist .tikpane[data-view="todo"] .trow')].map(r => {
    const cs = getComputedStyle(r), ttl = getComputedStyle(r.querySelector(".ttl")!);
    return { id: r.dataset.id, on: r.classList.contains("on"), seen: r.classList.contains("seen"), shadow: cs.boxShadow, filter: cs.filter, transform: cs.transform,
      weight: ttl.fontWeight, colour: ttl.color, outline: cs.outlineStyle };
  }));
  const lifted: (r: { shadow: string; filter: string; transform: string }) => boolean = r => /0\.18/.test(r.shadow + r.filter) && /matrix\(1, 0, 0, 1, 0, -1\)/.test(r.transform);
  await p.page.evaluate(() => openDrawer());
  await pause(600);
  assertBrowsed(await look(p), "1.4", "the drawer pulled out");
  let all = await rows();
  assert.deepEqual(all.filter(lifted).map(r => r.id), ["1.4"], "the browsed card's ticket is not the only one lifted");
  // the lift leaves the title alone: an unread title on the lifted ticket is the
  // same as one on a flat ticket, and both stay darker than a read one
  const on = all.find(r => r.on)!, off = all.find(r => !r.on && !r.seen), read = all.find(r => !r.on && r.seen);
  assert.ok(!on.seen && off && read, "the fixture needs an unread lifted ticket, an unread flat one and a read one");
  assert.equal(on.weight, off.weight, "the lift changed the title's weight");
  assert.equal(on.colour, off.colour, "the lift changed the unread title's colour");
  assert.notEqual(on.colour, read.colour, "the unread title is no darker than a read one");
  for (const r of all) assert.equal(r.outline, "none", "a ticket has an outline");
  await p.page.evaluate(() => document.querySelector<HTMLElement>('#tiklist .trow[data-id="1.4"]')!.click());
  await pause(500);
  assertSelected(await look(p), "1.4", "the ticket tapped");
  await p.page.evaluate(() => openDrawer());
  await pause(600);
  all = await rows();
  assert.deepEqual(all.filter(lifted).map(r => r.id), ["1.4"], "the selected card's ticket is not the only one lifted");
  assert.equal(all.find(r => r.on)!.seen, true, "the selected card's ticket is still drawn unread");
  await p.close();
});

test("closing or deferring the card on screen lands on the card below it, browsed", async () => {
  // the last two fixture cards are touched by no other test and sit side by side, so the one below is unread
  const p = await openPhone({ selbox: "1.7" });
  await tap(p, READING);
  assertSelected(await look(p), "1.7", "before");
  const below = await p.page.evaluate(() => doingNeighbour("1.7", doingOrder(lastState)));
  assert.equal(below, "1.8", "the card below 1.7");
  await chord(p, ["Control", "Shift"], "Backslash");
  await until(async () => (await look(p)).shown === below);
  assertBrowsed(await look(p), below, "after Done");
  assert.equal(await seenOf(below), 0, "the card below was read by arriving");
  await p.close();
});

test("the card swiped away and the card swiped to both carry the drop shadow, browsed or selected", async () => {
  const p = await openPhone({ selbox: "1.1" });
  const faces = () => p.page.evaluate(() => [...document.querySelectorAll(".box.cardswipe")].map(el => ({
    incoming: el.classList.contains("cardswipe-in"), shadow: getComputedStyle(el).boxShadow,
  })));
  const pane = () => p.page.evaluate(() => getComputedStyle(document.getElementById("pane")!).boxShadow);
  // browsed: both faces stand raised
  await swipe(p, -1, { hold: true });
  let now = await faces();
  assert.equal(now.length, 2);
  assert.ok(now.every(f => f.shadow === SELECTED_SHADOW), "a face is flat while the card is browsed: " + JSON.stringify(now));
  await touch(p, "touchCancel", 0, 0);
  await pause(450);
  // selected: the same, and the pane's own shadow stays out from between the faces
  await tap(p, READING);
  assertSelected(await look(p), "1.1", "before the swipe");
  await swipe(p, -1, { hold: true });
  now = await faces();
  assert.equal(now.length, 2);
  assert.equal(now.find(f => !f.incoming)!.shadow, SELECTED_SHADOW, "the face leaving lost its shadow");
  assert.equal(now.find(f => f.incoming)!.shadow, SELECTED_SHADOW, "the face arriving is flat");
  assert.equal(await pane(), "none", "the pane's own shadow shows between the faces");
  if (SHOTS){ await mkdir(SHOTS, { recursive: true }); await p.page.screenshot({ path: path.join(SHOTS, "swipe-from-selected.png") }); }
  await touch(p, "touchEnd", 0, 0);
  await pause(500);
  const landed = await look(p);
  assert.equal(landed.browsing, true, "the swipe selected the card it landed on");
  assert.equal(landed.shadow, SELECTED_SHADOW, "the card swiped to landed flat");
  assert.equal(await pane(), SELECTED_SHADOW);
  await p.close();
});

test("the selected shadow is the board's own, and the page adds no ring", async () => {
  const board = await readFile(path.join(ROOT, "index.html"), "utf8");
  const phone = await readFile(path.join(ROOT, "m.html"), "utf8");
  const values = "box-shadow:0 2px 18px rgba(60,45,20,.18), 0 1px 3px rgba(60,45,20,.10)";
  assert.ok(board.includes(values), "the board's selected shadow moved");
  assert.ok(phone.includes(values), "the phone's selected shadow differs from the board's");
  assert.match(phone, /body\.lowered main\{box-shadow:none\}/);
  assert.doesNotMatch(phone, /body\.browsing[^{]*\{[^}]*box-shadow/, "a rule still takes the shadow off a browsed card");
  const rules = phone.match(/body\.lowered[^{]*\{[^}]*\}/g) || [];
  for (const rule of rules) assert.ok(!/outline|ring|--accent/.test(rule), "a lowered rule adds more than the shadow: " + rule);
  // the lifted ticket has no browsing variant on either page: lift and shadow, browsed or selected
  for (const [name, css] of [["board", board], ["phone", phone]])
    assert.doesNotMatch(css, /body\.browsing\s+\.trow/, name + " draws the ticket of a browsed card differently");
});
