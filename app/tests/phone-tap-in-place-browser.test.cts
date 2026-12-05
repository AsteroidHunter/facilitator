// A tap on a notification the phone shows itself loads /m?box=<card> in the window
// the app is already in. With the page open, the worker takes that navigation:
// the page switches to the card where it stands, the navigation loads nothing and
// the window gains no page behind the board. With no page open the address loads
// the card as it always did. A tab here stands in for the app's window; the
// navigation is the browser's own, which reaches the worker as a tap's does.
// Chrome is not iOS, so the phone itself is checked by hand.
//
// Attach to an existing test Chrome, creating only background targets in its
// existing window/context. Never launch, activate or close the browser. The
// board is invented in a temp directory; nothing touches a real board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { copyFile, mkdir, readdir, readFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { appFolder, dataOf, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const COPIED = ["m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "card-markdown.js", "card-tokens.css",
                "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js",
                "index.html", "page.html"];

let browser: import("puppeteer-core").Browser | null = null;
let browserSession: import("puppeteer-core").CDPSession | null = null;
const ownedTargets = new Set<string>();
let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable> | null = null;
let fixtureDir = "";
let logs = "";
let origin = "";

const settle = (ms = 150) => new Promise(resolve => setTimeout(resolve, ms));

async function create(title: string) {
  const response = await fetch(origin + "/create?project=facilitator", { method: "POST", body: title });
  assert.equal(response.status, 200);
  return (await response.json()).id as string;
}

async function reports() {
  const out: Record<string, unknown>[] = [];
  for (const name of (await readdir(logs).catch(() => [])).sort()) {
    if (!name.startsWith("client-")) continue;
    for (const line of (await readFile(path.join(logs, name), "utf8")).split("\n")) {
      if (line !== "") out.push(JSON.parse(line));
    }
  }
  return out;
}

async function linesOf(kind: string, match: (line: Record<string, unknown>) => boolean, within = 8000) {
  const deadline = Date.now() + within;
  for (;;) {
    const found = (await reports()).filter(line => line.kind === kind && match(line));
    if (found.length) return found;
    if (Date.now() > deadline) assert.fail(`no ${kind} line`);
    await settle(50);
  }
}

async function backgroundPage() {
  const info = await browserSession!.send("Target.getTargets");
  assert.ok(info.targetInfos.some(t => t.type === "page"), "no existing browser window; target creation stopped");
  let wanted: string | null = null, timer: NodeJS.Timeout | null = null;
  const seen: PhoneBrowserTestTarget[] = [];
  let receive!: (target: PhoneBrowserTestTarget) => void;
  const found: Promise<PhoneBrowserTestTarget> = new Promise((resolve, reject) => {
    receive = resolve;
    timer = setTimeout(() => reject(new Error("the background target did not attach")), 10000);
  });
  const created: (target: PhoneBrowserTestTarget) => void = target => {
    if (target._targetId === wanted) receive(target);
    else seen.push(target);
  };
  browser!.on("targetcreated", created);
  try {
    const { targetId } = await browserSession!.send("Target.createTarget",
      { url: "about:blank", background: true, newWindow: false });
    wanted = targetId;
    ownedTargets.add(targetId);
    const early = seen.find(t => t._targetId === targetId);
    if (early) receive(early);
    return await (await found).page() as BrowserFixturePage;
  } finally {
    clearTimeout(timer!);
    browser!.off("targetcreated", created);
    found.catch(() => {});
  }
}

// the app's window: opened on a card as a cold tap opens it, with the worker in charge
async function openApp(route: string) {
  const page = await backgroundPage();
  const problems: string[] = [];
  await page.setViewport(PHONE);
  page.on("console", message => {
    if (message.type() !== "error") return;
    // the copied board has no fonts, dictation script or token log, so those asks fail
    if (/fonts\.g(oogleapis|static)\.com|Failed to load resource/.test(message.text())) return;
    problems.push("console: " + message.text());
  });
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  await page.goto(origin + route, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null, { timeout: 8000, polling: 100 });
  try {
    await page.waitForFunction(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/m");
      return !!(registration && registration.active && navigator.serviceWorker.controller);
    }, { timeout: 20000, polling: 100 });
  } catch (error) {
    const state = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration("/m");
      return JSON.stringify({ reg: !!r, active: r?.active?.state, installing: r?.installing?.state, waiting: r?.waiting?.state,
        controller: !!navigator.serviceWorker.controller, secure: isSecureContext, hidden: document.hidden });
    });
    await closeTab(page);
    throw new Error("the worker never took charge: " + state + " " + problems.join(" | "));
  }
  return { page, problems };
}

async function closeTab(page: import("puppeteer-core").Page) {
  const id = (page.target() as PhoneBrowserTestTarget)._targetId;
  if (id && ownedTargets.has(id)) {
    await browserSession!.send("Target.closeTarget", { targetId: id });
    ownedTargets.delete(id);
  }
}

// what says whether the page was reloaded, and how many entries the window has
const stand = (page: import("puppeteer-core").Page) => page.evaluate(() => ({
  marker: (window as unknown as { tapMarker?: string }).tapMarker || null,
  history: history.length,
  address: location.pathname + location.search,
  selected: selectedId,
  boxes: [...document.querySelectorAll("article.box")].length,
}));

// the navigation a tap makes in the app's window: the browser itself takes the
// window to the notification's address, as the phone does, with no script of the
// page's own in it. A 204 answer is how the worker says the page keeps the window
async function tap(page: import("puppeteer-core").Page, box: string) {
  const session = await page.createCDPSession();
  try { return await session.send("Page.navigate", { url: origin + "/m?box=" + box }); }
  finally { await session.detach(); }
}

before(async () => {
  browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  browserSession = await browser.target().createCDPSession();
  const info = await browserSession.send("Target.getTargets");
  assert.ok(info.targetInfos.some(t => t.type === "page"), "no existing browser window; nothing will be opened");
  fixtureDir = appFolder("facilitator-tap-in-place-");
  logs = path.join(fixtureDir, "logs");
  await mkdir(logs);
  const port = await freePortPair();
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(patched, source, "fixture server port was not patched");
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  require("./fixture-auth.cts").copyBridgeFiles(fixtureDir);
  for (const name of COPIED) await copyFile(path.join(ROOT, name), path.join(fixtureDir, name));
  // the worker to try, when it is not the one in the tree
  if (process.env.PHONE_WORKER_SOURCE) await copyFile(process.env.PHONE_WORKER_SOURCE, path.join(fixtureDir, "m-sw.js"));
  await mkdir(path.join(fixtureDir, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets"))) {
    await copyFile(path.join(ROOT, "assets", name), path.join(fixtureDir, "assets", name));
  }
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "tap in place fixture",
    items: [{ id: "0", bucket: "meta", title: "A standing card", project: "facilitator", context: "Invented content." }],
  }));
  origin = "http://127.0.0.1:" + port;
  child = spawn(PYTHON, [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: logs },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", chunk => { output += chunk; });
  }
  const deadline = Date.now() + 15000;
  let ready = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("fixture server exited:\n" + output);
    try { if ((await fetch(origin + "/state")).ok) { ready = true; break; } } catch (error) {}
    await settle(25);
  }
  if (!ready) throw new Error("fixture server did not start:\n" + output);
});

after(async () => {
  for (const targetId of [...ownedTargets]) {
    try { await browserSession!.send("Target.closeTarget", { targetId }); } catch (error) {}
  }
  if (browser) await browser.disconnect();
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
  if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
});

test("a tap with the app open switches the card in place and adds nothing behind it", async t => {
  const first = await create("Tap card one");
  const second = await create("Tap card two");
  const third = await create("Tap card three");
  // the app was last opened by a tap on the first card, so its address names it
  const { page, problems } = await openApp("/m?box=" + first);
  try {
    await page.waitForFunction(id => selectedId === id, { timeout: 8000, polling: 100 }, first);
    await page.evaluate(() => { (window as unknown as { tapMarker?: string }).tapMarker = "this page"; });
    const before = await stand(page);
    const origin0 = await page.evaluate(() => performance.timeOrigin);

    // a tap on another card
    await tap(page, second);
    await page.waitForFunction(id => selectedId === id, { timeout: 8000, polling: 100 }, second);
    const afterOther = await stand(page);
    assert.equal(afterOther.marker, "this page", "the page was reloaded");
    assert.equal(await page.evaluate(() => performance.timeOrigin), origin0, "a new page was made");
    assert.equal(afterOther.history, before.history, "the window gained a page behind the board");
    assert.equal(afterOther.address, before.address, "the window went to the notification's address");
    assert.equal(afterOther.selected, second);

    // and more, each answered in turn
    await tap(page, third);
    await page.waitForFunction(id => selectedId === id, { timeout: 8000, polling: 100 }, third);
    await tap(page, second);
    await page.waitForFunction(id => selectedId === id, { timeout: 8000, polling: 100 }, second);
    await tap(page, third);
    await page.waitForFunction(id => selectedId === id, { timeout: 8000, polling: 100 }, third);
    const afterAll = await stand(page);
    assert.equal(afterAll.marker, "this page", "the page was reloaded");
    assert.equal(afterAll.history, before.history, "the window gained a page behind the board");
    assert.equal(afterAll.address, before.address);
    assert.deepEqual(problems, []);
    t.diagnostic(`history.length before ${before.history}, after four taps ${afterAll.history}; same document: ${afterAll.marker === "this page"}`);

    // what the log is told: the worker's line and the page's two
    const taps = await linesOf("notifytap", line => line.box === third);
    assert.deepEqual([taps[0].route, taps[0].focus, taps[0].windows], ["message", "none", 1]);
    const tapId = taps[0].tap as string;
    assert.match(tapId, /^[a-f0-9]{8}$/);
    const arrived = (await linesOf("notifyarrive", line => line.tap === tapId))[0];
    assert.deepEqual([arrived.via, arrived.box, arrived.found], ["message", third, "yes"]);
    const result = (await linesOf("notifyresult", line => line.tap === tapId))[0];
    assert.deepEqual([result.box, result.shown], [third, "yes"]);
  } finally {
    await closeTab(page);
  }
});

test("a page asked for its own address loads again in its place, as a reload does, and adds nothing behind it", async () => {
  const card = await create("Reload card");
  const { page } = await openApp("/m?box=" + card);
  try {
    await page.evaluate(() => { (window as unknown as { tapMarker?: string }).tapMarker = "before"; });
    const before = await stand(page);
    // the page's own reload, and a tap on the card its address names, both ask for this address
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded" }),
      page.evaluate(() => { location.reload(); }),
    ]);
    await page.waitForFunction(() => lastState !== null, { timeout: 8000, polling: 100 });
    const reloaded = await stand(page);
    assert.equal(reloaded.marker, null, "the reload did not happen");
    assert.equal(reloaded.history, before.history);
    await page.waitForFunction(async () => !!navigator.serviceWorker.controller, { timeout: 20000, polling: 100 });
    await page.evaluate(() => { (window as unknown as { tapMarker?: string }).tapMarker = "before"; });
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded" }),
      tap(page, card),
    ]);
    await page.waitForFunction(() => lastState !== null, { timeout: 8000, polling: 100 });
    const loaded = await stand(page);
    assert.equal(loaded.marker, null, "the tap did not load");
    assert.equal(loaded.address, "/m?box=" + card);
    assert.equal(loaded.history, before.history, "the window gained a page behind the board");
    await page.waitForFunction(id => selectedId === id, { timeout: 8000, polling: 100 }, card);
  } finally {
    await closeTab(page);
  }
});

test("with no page open a tap's address loads the card as it always did", async () => {
  const card = await create("Cold card");
  // the worker is in charge from the last test's page, but no page of the phone is open
  const page = await backgroundPage();
  try {
    await page.setViewport(PHONE);
    await page.goto(origin + "/m?box=" + card, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => lastState !== null, { timeout: 8000, polling: 100 });
    await page.waitForFunction(id => selectedId === id, { timeout: 8000, polling: 100 }, card);
    const loaded = await stand(page);
    assert.equal(loaded.address, "/m?box=" + card);
    assert.equal(loaded.selected, card);
  } finally {
    await closeTab(page);
  }
});
