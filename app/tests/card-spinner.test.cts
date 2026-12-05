// The card's own work clock: the green clock of the ticket's time slot, in the top bar.
// On both pages it stands in the sun's seat, takes the sun's mark's place, and
// cross-fades with that mark.
//
// It shows exactly when the card's ticket is green (never on a done or deferred
// card), fades in and out with the board's own fade, reads the ticket's own clock
// from 0:00 the moment the card turns green (no | / - \ frame ever shows on a working
// card), and showing or hiding it moves nothing else on the card. The colon of every
// clock switches on and off with the wall clock's half second, a hard step, and one
// timer woken on each half second serves every clock and runs only while one is on
// show. The restart cover's spinner and the update panel's keep their frames. The
// spinner's named size is 11px, and the sun, the moon and the cross are sized by the
// top row's mark size, 10px; both names are written once, in the shared sheet.
//
// It launches no browser: it connects to the test Chrome already running with a
// remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 by default), opens
// each page as a background tab it never brings forward, silences it before its
// scripts run, closes its own tabs and leaves the browser standing.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, afterEach, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { copyBridgeFiles, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
const { REST }: import("./phone-rest-geometry.cts").Api = require("./phone-rest-geometry.cts");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const FRAMES = ["|", "/", "-", "\\"];

let browser: import("puppeteer-core").Browser;
let session: import("puppeteer-core").CDPSession;
const opened = new Set<import("puppeteer-core").Page>();
let made = 0;
let child: CardComposeChild;
let fixtureDir: string;
let origin: string;

async function api(route: string, body = "") {
  const response = await fetch(origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}

async function create(title: string, project = "facilitator") {
  const result = await api("/create?project=" + encodeURIComponent(project), title);
  assert.equal(result.status, 200);
  return result.body.id;
}

// the card a test before left held by the agent is answered, so the lane is free
// to claim again, and every card it left is put out of the doing view
async function clearLane(project = "facilitator") {
  const held = ((await (await fetch(origin + "/state")).json()).busy || {})[project];
  if (held) await api(`/reply?box=${held}`, "Released.");
  const state = await (await fetch(origin + "/state")).json();
  for (const box of state.boxes) {
    if (box.project === project && box.bg) await api(`/working?box=${box.id}&v=0`);
    if (box.project === project && !box.done && !box.parked) await api(`/park?box=${box.id}&v=1`);
  }
}

async function settle(ms = 250) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

// a card with two answered rounds, so it has history and its arrows are drawn
async function answeredCard(title: string) {
  const id = await create(title);
  for (let round = 1; round <= 2; round++) {
    assert.equal((await api(`/send?box=${id}`, `Person message ${round}.`)).status, 200);
    assert.equal((await api(`/reply?box=${id}`, `Reply ${round}.\n\n- one point\n- another point`)).status, 200);
  }
  return id;
}

// the agent picks the waiting message up and confirms it: the card turns green
async function claimWaiting(id: string) {
  const claim = await (await fetch(origin + "/wait?project=facilitator&timeout=5")).json();
  assert.equal(claim.box, id, "the claim was for another card");
  const ack = await api(`/ack?project=facilitator&token=${encodeURIComponent(claim.ack)}`);
  assert.equal(ack.status, 200);
}

async function turnGreen(id: string) {
  assert.equal((await api(`/send?box=${id}`, "Please do more.")).status, 200);
  await claimWaiting(id);
}

async function reply(id: string) {
  assert.equal((await api(`/reply?box=${id}`, "Here is the answer.")).status, 200);
}

function installSampler() {
  window.__seatSamples = [];
  const tick = () => {
    const seat = document.querySelector("article.box.sel .cardspin");
    const sun = document.querySelector("article.box.sel .sunbtn");
    if (seat && sun) {
      window.__seatSamples.push({
        t: performance.now(),
        opacity: Number(getComputedStyle(seat).opacity),
        on: seat.classList.contains("on"),
        sunMark: Number(getComputedStyle(sun.querySelector("svg")!).opacity),
        sunButton: Number(getComputedStyle(sun).opacity),
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// the bar on either page, in the page's design px: the spinner stands in the
// sun's square, so its box is read against the sun's mark, the other marks and
// the squares' own size, each named size read through a probe
function readBar() {
  const box = document.querySelector("article.box.sel")!;
  const stage = document.getElementById("stage");
  const scale = stage ? stage.getBoundingClientRect().width / stage.offsetWidth : 1;
  const bar = box.querySelector(".topbar")!;
  const seat = box.querySelector(".cardspin")!;
  const sun = box.querySelector(".sunbtn")!;
  const dock = box.querySelector(".dockbtn")!;
  const moon = box.querySelector(".arcbtn")!;
  const cross = box.querySelector(".xbtn")!;
  const mark = sun.querySelector("svg")!;
  const named: Record<string, number> = {};
  for (const [key, name] of [["square", "--bar-sq"], ["mark", "--bar-mark"], ["spinner", "--cardspin-s"]]) {
    const probe = document.createElement("div");
    probe.style.cssText = `position:absolute; visibility:hidden; width:var(${name})`;
    bar.appendChild(probe);
    named[key] = parseFloat(getComputedStyle(probe).width);
    probe.remove();
  }
  const seatRect = seat.getBoundingClientRect(), markRect = mark.getBoundingClientRect(), sunRect = sun.getBoundingClientRect();
  const moonRect = moon.querySelector("svg")!.getBoundingClientRect();
  const before = getComputedStyle(seat, "::before");
  const line = getComputedStyle(cross, "::before");
  const green = document.createElement("div");
  green.style.cssText = "position:absolute; visibility:hidden; color:var(--green)";
  bar.appendChild(green);
  const greenInk = getComputedStyle(green).color;
  green.remove();
  const squares = [...box.querySelectorAll(".histbtn"), sun, dock, moon, cross]
    .map(el => { const r = el.getBoundingClientRect(); return [r.width / scale, r.height / scale]; });
  return {
    named,
    squares,
    order: [...bar.children].map(c => String(c.className).split(" ")[0]),
    hasRun: !!box.querySelector(".histrun"),
    frame: before.display,
    clock: seat.textContent,
    timed: seat.classList.contains("timed"),
    markWidth: markRect.width / scale,
    markHeight: markRect.height / scale,
    dockWidth: dock.querySelector("svg")!.getBoundingClientRect().width / scale,
    dockHeight: dock.querySelector("svg")!.getBoundingClientRect().height / scale,
    moonWidth: moonRect.width / scale,
    moonHeight: moonRect.height / scale,
    crossLength: parseFloat(line.width),
    crossThickness: parseFloat(line.height),
    seatLeft: (seatRect.left - sunRect.left) / scale,
    seatMiddle: ((seatRect.top + seatRect.bottom) / 2 - (sunRect.top + sunRect.bottom) / 2) / scale,
    color: getComputedStyle(seat).color,
    greenInk,
  };
}

// every rect in the bar and the title, in screen px
function readPositions() {
  const box = document.querySelector("article.box.sel")!;
  const rect: (el: Element) => number[] = el => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  return {
    topbar: rect(box.querySelector(".topbar")!),
    histctl: rect(box.querySelector(".histctl")!),
    olderBtn: rect(box.querySelector(".histbtn.older")!),
    newerBtn: rect(box.querySelector(".histbtn.newer")!),
    sun: rect(box.querySelector(".sunbtn")!),
    sunMark: rect(box.querySelector(".sunbtn svg")!),
    arc: rect(box.querySelector(".arcbtn")!),
    x: rect(box.querySelector(".xbtn")!),
    title: rect(box.querySelector(".title")!),
  };
}

// every element of the card and of the ticket list except the spinner itself
function readEverything() {
  const roots = ["article.box.sel", "#tiklist"].map(sel => document.querySelector(sel)).filter(Boolean) as Element[];
  const out: (string | number)[][] = [];
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (el.closest(".cardspin")) continue;
      const r = el.getBoundingClientRect();
      out.push([el.tagName + "." + String(el.className), r.left, r.top, r.right, r.bottom]);
    }
  }
  return out;
}

function moved(before: Record<string, number[]>, after: Record<string, number[]>, keys = Object.keys(before)) {
  const out: string[] = [];
  for (const key of keys) {
    before[key].forEach((value, i) => { if (Math.abs(value - after[key][i]) > 0.01) out.push(`${key}[${i}] ${value} -> ${after[key][i]}`); });
  }
  return out;
}

function movedEverything(before: any[][], after: any[][]) {
  if (before.length !== after.length) return [`element count ${before.length} -> ${after.length}`];
  const out: string[] = [];
  before.forEach((row, i) => {
    for (let k = 1; k <= 4; k++) if (Math.abs(row[k] - after[i][k]) > 0.01) { out.push(`${row[0]} edge ${k}: ${row[k]} -> ${after[i][k]}`); break; }
  });
  return out;
}

// what the card's spinner and its ticket say, and what the shared rule says
function readSeat(id: string) {
  const el = els[id];
  const box = lastState.boxes.find(b => b.id === id);
  const row = [...document.querySelectorAll("#tiklist .trow")].find(r => r.dataset && r.dataset.id === id);
  return {
    on: !!el && el.cardSpin.classList.contains("on"),
    opacity: el ? Number(getComputedStyle(el.cardSpin).opacity) : null,
    ariaHidden: el ? el.cardSpin.getAttribute("aria-hidden") : null,
    rule: cardSpinning(box),
    green: ticketGreen(box),
    rowFound: !!row,
    rowWorking: !!row && row.classList.contains("working"),
    state: cardState(box),
  };
}

// the work clock stood still: its timer let go, so nothing is written while a layout is read
function freeze() {
  clearTimeout(spinTimer);
  spinTimer = -1;
}

function unfreeze() {
  spinTimer = null;
  syncSpinner();
}

// what the page asks of its timers, hung on it before its own scripts run: every timeout the work clock sets
// (spinTick) with the wait it was given and the wall clock it will land on, and every interval of 180 ms (the
// old spinner's step), which no working card keeps now
function trackClock() {
  const live = new Map<number, { wait: number; lands: number }>();
  window.__tickers = live;
  window.__spinIntervals = 0;
  const set = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window);
  (window as any).setTimeout = (fn: TimerHandler, ms?: number, ...rest: any[]) => {
    if (typeof fn !== "function" || fn.name !== "spinTick") return set(fn, ms, ...rest);
    const wrapped = Object.defineProperty(() => { live.delete(timer); fn(); }, "name", { value: "spinTick" });
    const timer = set(wrapped, ms, ...rest);
    live.set(timer, { wait: ms || 0, lands: Date.now() + (ms || 0) });
    return timer;
  };
  window.clearTimeout = timer => { live.delete(timer as number); return clear(timer); };
  const interval = window.setInterval.bind(window);
  (window as any).setInterval = (fn: TimerHandler, ms?: number, ...rest: any[]) => {
    if (ms === 180) window.__spinIntervals++;
    return interval(fn, ms, ...rest);
  };
}

// a page that makes no sound: its media play nothing and nothing it builds in the
// audio graph reaches the speakers, hung on the page before its own scripts run
function silence() {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  const connect: (this: AudioNode, ...args: unknown[]) => unknown = AudioNode.prototype.connect as never;
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    return args[0] instanceof AudioDestinationNode ? args[0] : connect.apply(this, args);
  } as never;
}

// a background tab of the running browser, made on a blank page carrying a nonce so
// the target that comes back is certainly this one. a background tab is hidden and
// paints no frame, so it is told it has the focus, which makes it draw and run its
// animation frames without bringing anything forward
async function backgroundPage() {
  const nonce = "cardspin" + Date.now().toString(36) + (made++).toString(36);
  const found = browser.waitForTarget(t => t.type() === "page" && t.url().includes(nonce), { timeout: 30000 });
  await session.send("Target.createTarget", { url: "about:blank#" + nonce, background: true });
  const page = (await (await found).page())!;
  opened.add(page);
  page.once("close", () => opened.delete(page));
  const emulation = await page.createCDPSession();
  await emulation.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.evaluateOnNewDocument(silence);
  return page;
}

async function openCard(kind: string, id: string, init?: () => void) {
  const page: BrowserFixturePage = await backgroundPage();
  const problems: string[] = [];
  page.on("console", message => {
    if (message.type() !== "error") return;
    if (/fonts\.g(oogleapis|static)\.com/.test(message.text())) return;   // the sandbox has no web fonts
    // the copy board serves no dictation.js, hover-labels.js or font sheets and keeps no token ledger, and the
    // browser logs each of those as a failed load with the file's address as its place
    if (/^Failed to load resource/.test(message.text()) && /\/(dictation\.js|hover-labels\.js|fonts\/(inter|board)\.css|tokens\/daily)\b/.test(message.location().url || "")) return;
    problems.push(message.text());
  });
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  await page.setViewport(kind === "phone" ? PHONE : DESKTOP);
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (err) {} });
  await page.evaluateOnNewDocument(installSampler);
  if (init) await page.evaluateOnNewDocument(init);
  await page.goto(origin + (kind === "phone" ? `/m?box=${id}` : "/"), { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null, { timeout: 5000 });
  if (kind === "desktop") await page.evaluate(cardId => select(cardId), id);
  await page.waitForFunction(cardId => {
    const box = document.querySelector("article.box.sel");
    return !!box && box.id === "box-" + cardId;
  }, { timeout: 5000 }, id);
  await settle(700);
  return { page, problems };
}

function seatIs(page: import("puppeteer-core").Page, id: string, on: boolean) {
  return page.waitForFunction((cardId, want) => {
    const el = els[cardId];
    return el ? el.cardSpin.classList.contains("on") === want : !want;
  }, { timeout: 5000 }, id, on);
}

before(async () => {
  fixtureDir = appFolder("facilitator-card-spinner-");
  const logs = path.join(fixtureDir, "logs");
  await mkdir(logs);
  const port = await freePortPair();
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(patched, source, "test server port was not patched");
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  copyBridgeFiles(fixtureDir);
  for (const name of ["m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "card-markdown.js", "card-tokens.css",
                      "card-logic.js", "card-report.js", "compose-format.js",
                      "index.html", "page.html", "cm-markdown.js"]) {
    await copyFile(path.join(ROOT, name), path.join(fixtureDir, name));
  }
  await mkdir(path.join(fixtureDir, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets"))) {
    await copyFile(path.join(ROOT, "assets", name), path.join(fixtureDir, "assets", name));
  }
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "card spinner test",
    items: [{ id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator", context: "Meta notes." }],
  }));

  origin = `http://127.0.0.1:${port}`;
  child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: logs },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  const deadline = Date.now() + 5000;
  let ready = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`fixture server exited:\n${output}`);
    try {
      const response = await fetch(origin + "/state");
      if (response.ok) { ready = true; break; }
    } catch {}
    await settle(25);
  }
  if (!ready) throw new Error(`fixture server did not start:\n${output}`);

  // the copy board's chime is muted, so no page it serves rings
  assert.equal((await api("/settings", JSON.stringify({ chimemuted: "1" }))).status, 200);
  browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  // the browser's own session, which is where Target.createTarget lives
  session = await browser.target().createCDPSession();
});

// a test that failed half way leaves its tab open, and the next page's load is then aborted: every tab is closed
// when its test is over
afterEach(async () => {
  for (const page of [...opened]) { try { await page.close(); } catch {} }
});

after(async () => {
  // only the tabs this file made are closed, and the browser is let go of, never closed
  for (const page of [...opened]) { try { await page.close(); } catch {} }
  if (session) { try { await session.detach(); } catch {} }
  if (browser) await browser.disconnect();
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await new Promise(resolve => child.once("exit", resolve));
  }
  if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
});

for (const kind of ["desktop", "phone"]) {
  test(`${kind}: the clock stands in the sun's seat from 0:00, over the frame's 11px square, against the marks' 10px`, async () => {
    await clearLane();
    const id = await answeredCard(`Spinner position on the ${kind}`);
    await turnGreen(id);
    const { page, problems } = await openCard(kind, id);
    await seatIs(page, id, true);
    await settle(400);
    // the phone lays out at rest scale, so its marks stand REST of the design size
    const rest = kind === "phone" ? REST : 1, MARK = 10 * rest, SPIN = 11 * rest;
    const near = (a: number, b: number) => Math.abs(a - b) <= 0.02;
    const measure: (what: string) => Promise<void> = async what => {
      const bar = await page.evaluate(readBar);
      assert.equal(bar.hasRun, false, `${what}: the spinner stands in a run after the arrows`);
      assert.deepEqual(bar.order, ["xbtn", "arcbtn", "dockbtn", "sunbtn", "cardspin", "histctl"], `${what}: the bar's order`);
      assert.equal(bar.squares.length, 6, `${what}: the top row has ${bar.squares.length} squares`);
      for (const [width, height] of bar.squares) {
        assert.ok(near(width, bar.named.square) && near(height, bar.named.square),
          `${what}: a square is ${width} by ${height}, not the named ${bar.named.square}`);
      }
      assert.ok(near(bar.named.mark, MARK), `${what}: the named mark size is ${bar.named.mark}`);
      assert.ok(near(bar.named.spinner, SPIN), `${what}: the named spinner size is ${bar.named.spinner}`);
      assert.ok(near(bar.markWidth, MARK) && near(bar.markHeight, MARK), `${what}: the sun's mark is ${bar.markWidth} by ${bar.markHeight}`);
      assert.ok(near(bar.dockWidth, MARK) && near(bar.dockHeight, MARK), `${what}: the dock mark is ${bar.dockWidth} by ${bar.dockHeight}`);
      assert.ok(near(bar.moonWidth, MARK) && near(bar.moonHeight, MARK), `${what}: the moon is ${bar.moonWidth} by ${bar.moonHeight}`);
      assert.ok(near(bar.crossLength, MARK), `${what}: the cross is ${bar.crossLength} long`);
      assert.ok(Math.abs(bar.crossThickness / bar.crossLength - 1.2 / 9) <= 0.001,
        `${what}: the cross is ${bar.crossThickness} thick over ${bar.crossLength}, not the proportion it had`);
      // a working card shows its clock from the moment it turns green, in the sun's seat: the frame's own square is under it
      // and hidden, and the clock is the app's working green (its geometry is card-clock-fit-browser's)
      assert.ok(bar.timed && /^\d+:\d\d$/.test(bar.clock!), `${what}: the seat holds "${bar.clock}", not a clock`);
      assert.equal(bar.frame, "none", `${what}: a frame shows under the clock`);
      assert.ok(bar.seatLeft >= -0.01 && bar.seatLeft <= bar.named.square, `${what}: the clock starts ${bar.seatLeft} from the sun's square`);
      assert.ok(Math.abs(bar.seatMiddle) <= 0.5 * bar.named.square, `${what}: the clock's middle is ${bar.seatMiddle} off the sun's`);
      assert.equal(bar.color, bar.greenInk, `${what}: the clock is not in the app's working green`);
    };
    await measure("opened");
    // the window is resized with the card open: nothing is fixed to a pixel
    const sizes = kind === "phone" ? [[320, 640], [430, 932], [390, 844]] : [[1100, 720], [1920, 1080], [1440, 900]];
    for (const [width, height] of sizes) {
      await page.setViewport({ ...(kind === "phone" ? PHONE : DESKTOP), width, height });
      await settle(500);
      await measure(`resized to ${width}x${height}`);
    }
    assert.deepEqual(problems, []);
    await page.close();
  });

  test(`${kind}: the spinner shows when the ticket is green and never on a deferred or done card`, async () => {
    await clearLane();
    const id = await answeredCard(`Spinner showing on the ${kind}`);
    const { page, problems } = await openCard(kind, id);
    const seat = () => page.evaluate(readSeat, id);
    const agrees = (s: ReturnType<typeof readSeat>, what: string) => {
      assert.equal(s.on, s.green, `${what}: the card ${s.on ? "shows" : "hides"} it while its ticket is ${s.green ? "green" : "not green"}`);
      assert.equal(s.rule, s.green, `${what}: the rule disagrees with the ticket's`);
      if (s.rowFound) assert.equal(s.on, s.rowWorking, `${what}: the card and its row differ`);
      assert.equal(s.ariaHidden, s.on ? "false" : "true", `${what}: aria-hidden is wrong`);
    };

    let s = await seat();
    agrees(s, "answered");
    assert.equal(s.on, false);
    assert.equal(s.opacity, 0);

    assert.equal((await api(`/send?box=${id}`, "Please do more.")).status, 200);
    await page.waitForFunction(cardId => ticketQueued(lastState.boxes.find(b => b.id === cardId)), { timeout: 5000 }, id);
    await settle(300);
    s = await seat();
    agrees(s, "queued, not yet claimed");
    assert.equal(s.on, false);
    assert.equal(s.opacity, 0);

    await claimWaiting(id);
    await seatIs(page, id, true);
    await settle(500);
    s = await seat();
    agrees(s, "green");
    assert.equal(s.on, true);
    assert.equal(s.opacity, 1);
    if (s.rowFound) assert.equal(s.rowWorking, true);

    await reply(id);
    await seatIs(page, id, false);
    await settle(500);
    s = await seat();
    agrees(s, "answered again");
    assert.equal(s.opacity, 0);

    // deferred while the agent still holds the card
    await turnGreen(id);
    await seatIs(page, id, true);
    assert.equal((await api(`/park?box=${id}&v=1`)).status, 200);
    await page.waitForFunction(cardId => lastState.boxes.find(b => b.id === cardId).parked, { timeout: 5000 }, id);
    await seatIs(page, id, false);
    await settle(500);
    s = await seat();
    assert.equal(s.state, "parked");
    assert.equal(s.rule, false, "a deferred card must never take the spinner");
    assert.equal(s.on, false);
    assert.equal(s.opacity, 0);
    assert.equal((await api(`/park?box=${id}&v=0`)).status, 200);

    // done while the agent still holds the card: its ticket may pulse, the card does not
    await page.waitForFunction(cardId => !lastState.boxes.find(b => b.id === cardId).parked, { timeout: 5000 }, id);
    await reply(id);
    await turnGreen(id);
    await seatIs(page, id, true);
    assert.equal((await api(`/close?box=${id}`)).status, 200);
    await page.waitForFunction(cardId => lastState.boxes.find(b => b.id === cardId).done, { timeout: 5000 }, id);
    await seatIs(page, id, false);
    await settle(500);
    s = await seat();
    assert.equal(s.state, "done");
    assert.equal(s.rule, false, "a done card must never take the spinner");
    assert.equal(s.on, false);
    assert.equal(s.opacity, 0);
    assert.deepEqual(problems, []);
    await page.close();
  });

  test(`${kind}: showing or hiding the spinner moves nothing else`, async () => {
    await clearLane();
    const id = await answeredCard(`Spinner stillness on the ${kind}`);
    const { page, problems } = await openCard(kind, id);
    const idle = await page.evaluate(readPositions);

    await turnGreen(id);
    await seatIs(page, id, true);
    await settle(500);
    const green = await page.evaluate(readPositions);
    assert.deepEqual(moved(idle, green), [], "the bar moved when the spinner showed");

    // the same state with the spinner taken out of the layout altogether
    await page.evaluate(freeze, "|");
    const withSpinner = await page.evaluate(readEverything);
    await page.addStyleTag({ content: ".cardspin{display:none !important}" });
    await settle(150);
    const without = await page.evaluate(readEverything);
    assert.ok(withSpinner.length > 40, "too few elements were compared");
    assert.deepEqual(movedEverything(withSpinner, without), [], "something moved when the spinner was left out");
    await page.evaluate(() => { for (const el of document.querySelectorAll("style")) if (/cardspin\{display:none/.test(el.textContent)) el.remove(); });
    await page.evaluate(unfreeze);

    await reply(id);
    await seatIs(page, id, false);
    await settle(500);
    const back = await page.evaluate(readPositions);
    assert.deepEqual(moved(idle, back, Object.keys(idle).filter(key => key !== "title")), [],
      "the bar moved when the spinner left");
    assert.deepEqual(problems, []);
    await page.close();
  });

  test(`${kind}: the spinner fades in when the card turns green and out when the reply comes back`, async () => {
    await clearLane();
    const id = await answeredCard(`Spinner fade on the ${kind}`);
    const { page, problems } = await openCard(kind, id);

    const duration = await page.evaluate(() => {
      const box = document.querySelector("article.box.sel")!;
      const first: (el: Element) => string = el => getComputedStyle(el).transitionDuration.split(",")[0].trim();
      return { seat: first(box.querySelector(".cardspin")!), arrows: first(box.querySelector(".histctl")!),
        property: getComputedStyle(box.querySelector(".cardspin")!).transitionProperty,
        easing: getComputedStyle(box.querySelector(".cardspin")!).transitionTimingFunction,
        arrowsEasing: getComputedStyle(box.querySelector(".histctl")!).transitionTimingFunction.split("), ")[0] + ")" };
    });
    assert.equal(duration.seat, "0.26s");
    assert.equal(duration.property, "opacity");
    if (kind === "desktop") {
      assert.equal(duration.seat, duration.arrows, "the fade is not the history arrows' own");
      assert.equal(duration.easing, duration.arrowsEasing, "the easing is not the history arrows' own");
    }

    const from = await page.evaluate(() => window.__seatSamples.length);
    await turnGreen(id);
    await seatIs(page, id, true);
    await settle(900);
    const mid = await page.evaluate(() => window.__seatSamples.length);
    const sunGreen = await page.evaluate(() => {
      const sun = document.querySelector<HTMLElement>("article.box.sel .sunbtn")!;
      const probe = document.createElement("div");
      probe.style.opacity = "var(--chipoff)";
      document.body.appendChild(probe);
      const off = Number(getComputedStyle(probe).opacity);
      probe.remove();
      return { aria: sun.getAttribute("aria-disabled"), tab: sun.tabIndex, off };
    });
    await reply(id);
    await seatIs(page, id, false);
    await settle(900);
    const samples: CardSpinnerSample[] = await page.evaluate(start => window.__seatSamples.slice(start), from);
    const split = mid - from;

    const rise = samples.slice(0, split), fall = samples.slice(split);
    const riseFrom = rise.findIndex(s => s.on);
    assert.ok(riseFrom > 0, "the spinner was already on, or never came on");
    assert.ok(rise.slice(0, riseFrom).every(s => s.opacity === 0), "the spinner showed before the card turned green");
    const full = rise.findIndex((s, i) => i >= riseFrom && s.opacity >= 0.999);
    assert.ok(full > riseFrom + 3, "the spinner popped in rather than fading");
    const riseMs = rise[full].t - rise[riseFrom].t;
    assert.ok(riseMs >= 150 && riseMs <= 500, `fade in took ${riseMs} ms`);
    for (let i = riseFrom + 1; i <= full; i++) {
      assert.ok(rise[i].opacity >= rise[i - 1].opacity - 1e-6, "the fade in stepped back");
      assert.ok(rise[i].opacity - rise[i - 1].opacity < 0.3, "the fade in jumped");
    }

    const fallFrom = fall.findIndex(s => !s.on);
    assert.ok(fallFrom >= 0, "the spinner never went off");
    const gone = fall.findIndex((s, i) => i >= fallFrom && s.opacity <= 0.001);
    assert.ok(gone > fallFrom + 3, "the spinner popped out rather than fading");
    const fallMs = fall[gone].t - fall[fallFrom].t;
    assert.ok(fallMs >= 150 && fallMs <= 500, `fade out took ${fallMs} ms`);
    for (let i = fallFrom + 1; i <= gone; i++) {
      assert.ok(fall[i].opacity <= fall[i - 1].opacity + 1e-6, "the fade out stepped back");
      assert.ok(fall[i - 1].opacity - fall[i].opacity < 0.3, "the fade out jumped");
    }
    assert.ok(fall.slice(gone).every(s => s.opacity === 0), "the spinner came back after the reply");

    // the sun's mark and the spinner cross-fade: on every frame their strengths add to one
    for (const s of samples) {
      assert.ok(Math.abs(s.sunMark + s.opacity - 1) <= 0.02, `the sun's mark ${s.sunMark} and the spinner ${s.opacity} do not cross-fade`);
      assert.ok(Math.abs(s.sunButton - sunGreen.off) <= 0.001, `the sun's button left its off fade: ${s.sunButton}`);
    }
    assert.equal(samples[0].sunMark, 1, "the sun's mark was not shown before the card turned green");
    assert.equal(samples[split - 1].sunMark, 0, "the sun's mark is still shown on the green card");
    assert.equal(samples[samples.length - 1].sunMark, 1, "the sun's mark did not come back after the reply");
    assert.equal(sunGreen.aria, "true", "the sun is not inert on the green card");
    assert.equal(sunGreen.tab, -1, "the sun is a Tab stop; Tab on a card walks its text box and its title only");
    const sunSteps = samples.slice(1).map((s, i) => Math.abs(s.sunMark - samples[i].sunMark));
    assert.ok(Math.max(...sunSteps) < 0.3, "the sun's mark jumped rather than fading");
    assert.deepEqual(problems, []);
    await page.close();
  });

  test(`${kind}: a card that turns green shows its clock from 0:00 on its ticket and its top alike, the colon switching on and off`, async () => {
    await clearLane();
    const id = await answeredCard(`Spinner clock on the ${kind}`);
    await turnGreen(id);
    const { page, problems } = await openCard(kind, id);
    await seatIs(page, id, true);
    // the phone's list is shut until it is opened: a shut list's tickets are not written, so its ticket is read open
    if (kind === "phone") {
      await page.evaluate(() => openDrawer());
      await page.waitForFunction(() => ticketsShown(), { timeout: 3000 });
      await settle(400);
    }
    const reads = await page.evaluate(sampleClock, id, 44, 50);
    assert.equal(reads[0].error, undefined, `reading the clock failed: ${reads[0].error}`);
    for (const r of reads) {
      assert.equal(r.card, "0:00", "the card's top reads 0:00 from the moment it turns green");
      assert.ok(!FRAMES.includes(r.card!) && !FRAMES.includes(r.data!), "a frame shows on a working card");
      assert.ok(r.timed, "the clock is in its own class");
      assert.equal(r.data, r.card, "the clock is kept in data-f too");
      assert.equal(r.frame, "none", "the clock covers the frame");
      if (r.row !== null) assert.equal(r.row, r.card, "the card and its ticket read different clocks");
      if (r.row !== null) assert.equal(r.rowOff, r.cardOff, "the card's colon and the ticket's are not switched together");
    }
    assert.ok(reads.some(r => r.row !== null), "the green ticket's row was never read");
    // the colon is on for the first half of each second and off for the second, by the wall clock; a read in the 80 ms after a
    // half second is not held to it, which is the timer's own wake
    for (const r of reads) {
      if (r.ms % 500 < 80) continue;
      assert.equal(r.cardOff, r.ms >= 500, `the colon is ${r.cardOff ? "off" : "on"} at ${r.ms} ms of the second`);
    }
    assert.deepEqual([...new Set(reads.map(r => r.cardOff))].sort(), [false, true], "the colon never switched, or never came back");
    // a hard step: no transition or animation is on it
    const motion = await page.evaluate(() => {
      const colon = document.querySelector("article.box.sel .cardspin .colon")!;
      const style = getComputedStyle(colon);
      return { animations: colon.getAnimations().length, transition: style.transitionDuration, animation: style.animationName };
    });
    assert.equal(motion.animations, 0, "an animation runs on the colon");
    assert.equal(motion.animation, "none");
    assert.match(motion.transition, /^0s(, 0s)*$/);
    assert.deepEqual(problems, []);
    await page.close();
  });
}

// the light crosses a working ticket once, as its card turns green on the Mac (the phone has none). a browser plays a
// row's light again when the row is moved in the list or shown again after it was hidden, so the row's class goes once
// the light has crossed, and neither plays it a second time
test("desktop: the light crosses a ticket once as its card turns green, and a row moved or shown again plays none", async () => {
  await clearLane();
  const id = await answeredCard("A light that crosses once");
  const { page, problems } = await openCard("desktop", id);
  await page.evaluate(() => {
    window.__lights = [];
    document.addEventListener("animationstart", e => {
      if (e.animationName === "ticket-working-shimmer") window.__lights.push((e.target as Element).closest<HTMLElement>(".trow")?.dataset.id);
    });
  });
  const read = () => page.evaluate(cardId => {
    const row = document.querySelector<HTMLElement>(`#tiklist .trow[data-id="${cardId}"]`);
    const running = document.getAnimations().filter(a => (a as CSSAnimation).animationName === "ticket-working-shimmer" && a.playState === "running");
    return { found: !!row, working: !!row?.classList.contains("working"), sweep: !!row?.classList.contains("sweep"),
             running: running.length, starts: (window.__lights as string[]).filter(x => x === cardId).length };
  }, id);
  let r = await read();
  assert.ok(r.found && !r.working && !r.sweep && r.running === 0 && r.starts === 0, `before the turn: ${JSON.stringify(r)}`);
  await turnGreen(id);
  await page.waitForFunction(cardId => !!document.querySelector(`#tiklist .trow.working[data-id="${cardId}"]`), { timeout: 5000 }, id);
  // the light has crossed: its class is gone and nothing runs
  await page.waitForFunction(cardId => !document.querySelector(`#tiklist .trow.sweep[data-id="${cardId}"]`), { timeout: 4000 }, id);
  await settle(300);
  r = await read();
  assert.equal(r.starts, 1, `the light did not cross once as the card turned green: ${JSON.stringify(r)}`);
  assert.ok(r.working && !r.sweep && r.running === 0, `the light is still on the row once it crossed: ${JSON.stringify(r)}`);
  // the row moved to the foot of its list, then the list hidden and shown again
  await page.evaluate(cardId => {
    const row = document.querySelector<HTMLElement>(`#tiklist .trow[data-id="${cardId}"]`)!;
    const node = row.parentElement!.classList.contains("qkid") ? row.parentElement! : row;
    node.parentElement!.appendChild(node);
    const list = document.getElementById("tiklist")!;
    list.style.display = "none";
    void list.offsetHeight;
    list.style.display = "";
    void list.offsetHeight;
  }, id);
  await settle(300);
  r = await read();
  assert.equal(r.starts, 1, `a row moved or shown again played the light again: ${JSON.stringify(r)}`);
  assert.equal(r.running, 0);
  assert.deepEqual(problems, []);
  await page.close();
});

// what the card's clock and its ticket show, read together in one instant, with where the second stood: the clock's
// own text and data-f, its class and the frame under it, the ticket's text, and whether each colon is off
interface SpinnerClockRead {
  error?: string; card?: string; data?: string; timed?: boolean; frame?: string;
  row: string | null; cardOff: boolean | null; rowOff: boolean | null; ms: number;
}
function sampleClock(id: string, count: number, gap: number) {
  return new Promise<SpinnerClockRead[]>(resolve => {
    const out: SpinnerClockRead[] = [];
    const off: (el: Element | null) => boolean | null = el => el ? el.classList.contains("off") : null;
    const timer = setInterval(() => {
      try {
        const seat = els[id].cardSpin;
        const age = document.querySelector(`#tiklist .trow.working[data-id="${id}"] .tage`);
        out.push({
          card: seat.textContent, data: seat.dataset.f, timed: seat.classList.contains("timed"),
          frame: getComputedStyle(seat, "::before").display,
          row: age ? age.textContent : null, cardOff: off(seat.querySelector(".colon")), rowOff: off(age ? age.querySelector(".colon") : null),
          ms: Date.now() % 1000,
        });
      } catch (err) { clearInterval(timer); resolve([{ error: String(err), row: null, cardOff: null, rowOff: null, ms: 0 }]); return; }
      if (out.length >= count) { clearInterval(timer); resolve(out); }
    }, gap);
  });
}

// the work clock's live timeouts at each look: how long each was told to wait and where on the wall clock it lands
function sampleTimers(count: number, gap: number) {
  return new Promise<{ wait: number; lands: number }[][]>(resolve => {
    const out: { wait: number; lands: number }[][] = [];
    const timer = setInterval(() => {
      out.push([...window.__tickers.values()]);
      if (out.length >= count) { clearInterval(timer); resolve(out); }
    }, gap);
  });
}

// the page's own clock 90 seconds on, hung on it before its scripts run: a clock counted from the board's date reads
// 0:01 on it, and one counted from when the page first drew the card would read 0:00
function ninetySecondsOn() {
  const real = Date.now.bind(Date);
  Date.now = () => real() + 90_000;
}

const working = (id: string, on: boolean) => api(`/working?box=${id}&v=${on ? 1 : 0}`);

async function workingCard(title: string) {
  const id = await create(title);
  assert.equal((await api(`/reply?box=${id}`, "Earlier answer.")).status, 200);
  return id;
}

for (const kind of ["desktop", "phone"]) {
  test(`${kind}: working cards count their clocks from the board's date, a reload and a new message keep them, and a card lets go when it stops`, async () => {
    await clearLane();
    const a = await workingCard(`Clock kept on the ${kind}`);
    const b = await workingCard(`Clock kept beside it on the ${kind}`);
    assert.equal((await working(a, true)).status, 200);
    assert.equal((await working(b, true)).status, 200);
    const { page, problems } = await openCard(kind, a, ninetySecondsOn);
    if (kind === "phone") await page.evaluate(() => openDrawer());
    await seatIs(page, a, true);
    await seatIs(page, b, true);
    const clocks: () => Promise<string[]> = () => page.evaluate(ids => ids.map(id => els[id].cardSpin.textContent!), [a, b]);
    const rows: () => Promise<(string | null)[]> = () => page.evaluate(ids => ids.map(id => document.querySelector(`#tiklist .trow.working[data-id="${id}"] .tage`)?.textContent ?? null), [a, b]);
    const agree: (what: string) => Promise<void> = async what => {
      for (let look = 0; look < 6; look++) {
        assert.deepEqual(await clocks(), ["0:01", "0:01"], `${what}: a card's clock is not the time since the board dated it`);
        for (const row of await rows()) if (row !== null) assert.equal(row, "0:01", `${what}: a ticket and its card read different clocks`);
        await settle(100);
      }
    };
    await agree("at first");
    if (kind === "desktop") assert.ok((await rows()).every(row => row !== null), "a working ticket was not in the list");

    for (let again = 1; again <= 2; again++) {
      await settle(500 + again * 130);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => lastState !== null, { timeout: 5000 });
      if (kind === "phone") await page.evaluate(() => openDrawer());
      await seatIs(page, a, true);
      await seatIs(page, b, true);
      await agree(`reload ${again}`);
    }

    // a new card on the board and several polls redraw the cards and the list
    const other = await create(`Clock bystander on the ${kind}`);
    assert.equal((await api(`/reply?box=${other}`, "Answer.")).status, 200);
    await page.waitForFunction(id => lastState.boxes.some(x => x.id === id), { timeout: 5000 }, other);
    await settle(1500);
    await agree("after polls and a redraw");

    // a message on a working card does not start its clock again
    assert.equal((await api(`/send?box=${a}`, "One more thing.")).status, 200);
    await page.waitForFunction(id => lastState.boxes.find(x => x.id === id).pending > 0, { timeout: 5000 }, a);
    await settle(400);
    await agree("after a new message");

    assert.equal((await working(a, false)).status, 200);
    await seatIs(page, a, false);
    await page.waitForFunction(id => !spinGreen.has(id), { timeout: 5000 }, a);
    assert.equal(await page.evaluate(id => spinGreen.has(id), b), true, "the other card lost its date");
    assert.deepEqual(problems, []);
    await page.close();
  });

  test(`${kind}: one timer, woken on each half second, turns every clock, and none runs when nothing works`, async () => {
    await clearLane();
    const a = await workingCard(`Timer first on the ${kind}`);
    const b = await workingCard(`Timer second on the ${kind}`);
    const { page, problems } = await openCard(kind, a, trackClock);
    assert.equal(await page.evaluate(() => window.__tickers.size), 0, "a timer ran with nothing working");
    assert.equal((await working(a, true)).status, 200);
    await seatIs(page, a, true);
    assert.equal((await working(b, true)).status, 200);
    await seatIs(page, b, true);
    const looks = await page.evaluate(sampleTimers, 30, 100);
    assert.deepEqual([...new Set(looks.map(look => look.length))], [1], `timers alive while two cards worked: ${looks.map(look => look.length)}`);
    for (const [timer] of looks) {
      assert.ok(timer.wait > 0 && timer.wait <= 500, `a wake waits ${timer.wait} ms`);
      const off = timer.lands % 500;
      assert.ok(Math.min(off, 500 - off) <= 8, `a wake lands ${off} ms into the half second`);
    }
    assert.equal(await page.evaluate(() => window.__spinIntervals), 0, "a 180 ms interval still turns a spinner");
    assert.equal((await working(a, false)).status, 200);
    assert.equal((await working(b, false)).status, 200);
    await page.waitForFunction(() => window.__tickers.size === 0, { timeout: 5000 });
    assert.deepEqual(problems, []);
    await page.close();
  });
}

test("phone: a working ticket in the shut list keeps its clock unwritten, and shows the right clock when the list opens", async () => {
  await clearLane();
  const shown = await workingCard("Spinner list: the card on show, idle");
  const job = await workingCard("Spinner list: the job behind it");
  assert.equal((await working(job, true)).status, 200);
  const { page, problems } = await openCard("phone", shown, trackClock);
  // the page draws the shut list once it is still, and the working ticket is among its rows
  await page.waitForFunction(id => !ticketsShown() && !!document.querySelector(`#tiksheet .trow.working[data-id="${id}"] .tage`),
    { timeout: 8000 }, job);
  const tage: () => Promise<string | null | undefined> = () => page.evaluate(id =>
    document.querySelector(`#tiksheet .trow[data-id="${id}"] .tage`)?.textContent, job);
  const goOn: (ms: number) => Promise<void> = ms => page.evaluate(by => { const real = Date.now.bind(Date); Date.now = () => real() + by; }, ms);
  const drawn = await tage();
  assert.equal(drawn, "0:00", `the shut list's working ticket shows ${drawn}`);
  // the colon of a ticket in a shut list is kept in step with the rest, so it is right when the list opens
  for (let i = 0; i < 12; i++) {
    await settle(90);
    const look = await page.evaluate(id => {
      const colon = document.querySelector(`#tiksheet .trow[data-id="${id}"] .tage .colon`);
      return { off: colon ? colon.classList.contains("off") : null, ms: Date.now() % 1000 };
    }, job);
    if (look.ms % 500 >= 80) assert.equal(look.off, look.ms >= 500, `the shut ticket's colon is ${look.off ? "off" : "on"} at ${look.ms} ms of the second`);
  }
  // the job's own card, which is not the one on show, counts on its own clock whether or not its ticket is on show, so
  // the one timer runs: five minutes go by, and the card reads them while the shut list's ticket is not written
  await goOn(5 * 60_000);
  await page.waitForFunction(id => els[id].cardSpin.textContent === "0:05", { timeout: 3000 }, job);
  for (let i = 0; i < 6; i++) {
    await settle(125);
    assert.equal(await tage(), "0:00", "a shut list's working ticket was written");
  }

  // the list opens: the ticket shows the clock it should now, and counts on
  await page.evaluate(() => openDrawer());
  await page.waitForFunction(() => ticketsShown(), { timeout: 3000 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(0))));
  assert.equal(await tage(), "0:05", "the opened list shows another clock than the card's own");
  assert.equal(await tage(), await page.evaluate(id => spinGlyph(id), job));
  await goOn(60_000);
  await page.waitForFunction(id => document.querySelector(`#tiksheet .trow[data-id="${id}"] .tage`)?.textContent === "0:06", { timeout: 3000 }, job);

  // and it shuts again: once the list has gone, its ticket stands still again
  await page.evaluate(() => closeDrawer());
  await page.waitForFunction(() => !ticketsShown() && !listMoving(), { timeout: 5000 });
  await settle(400);
  const stood = await tage();
  assert.equal(stood, "0:06");
  await goOn(60_000);
  await page.waitForFunction(id => els[id].cardSpin.textContent === "0:07", { timeout: 3000 }, job);
  for (let i = 0; i < 6; i++) {
    await settle(125);
    assert.equal(await tage(), stood, "a ticket in the list was written after the list was shut");
  }
  assert.deepEqual(problems, []);
  await page.close();
});
