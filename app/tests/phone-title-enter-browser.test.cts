// Enter in a card's name takes the caret into the typing box. On the phone that
// focus is one the page makes itself, so it carries preventScroll, as the Tab out
// of the name does (phone-keyboard.test.cts): after a bare focus the phone keeps a
// reveal of the box and runs it at the keyboard's next change of height (its word
// bar dropping and coming back just after the Enter), and that reveal slides the
// whole card up under the keyboard and back; preventScroll is the one thing that
// cancels it. The name is kept, the box takes no line break, and the Mac board,
// which shares the same Enter, still lands in its box with the card where it stood.
//
// It launches no browser: it connects to the test Chrome already running with a
// remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 by default), opens
// each page as a background tab it never brings forward, silences it before its
// scripts run, closes its own tabs and leaves the browser standing. Every card is
// invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { copyFile, mkdir, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { appFolder, copyBridgeFiles, dataOf, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const MAC = { width: 1512, height: 982, deviceScaleFactor: 1 };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

let browser: import("puppeteer-core").Browser;
let session: import("puppeteer-core").CDPSession;
const opened = new Set<import("puppeteer-core").Page>();
let made = 0;
let child: import("node:child_process").ChildProcess;
let fixtureDir: string;
let origin: string;

async function api(route: string, body = "") {
  const response = await fetch(origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}

async function settle(ms = 250) {
  await new Promise(resolve => setTimeout(resolve, ms));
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

// a background tab of the running browser, told it has the focus so it draws
// and runs its animation frames without bringing anything forward
async function backgroundPage(viewport: typeof MAC | typeof PHONE) {
  const nonce = "titleenter" + Date.now().toString(36) + (made++).toString(36);
  const found = browser.waitForTarget(t => t.type() === "page" && t.url().includes(nonce), { timeout: 30000 });
  await session.send("Target.createTarget", { url: "about:blank#" + nonce, background: true });
  const page = (await (await found).page())!;
  opened.add(page);
  page.once("close", () => opened.delete(page));
  const emulation = await page.createCDPSession();
  await emulation.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(silence);
  return page;
}

// the card's name opened for typing as a new card's is, every focus call written
// down from then on, the name typed over and Enter pressed; answers the focus
// calls, where the focus landed, the name and the box after it, and how far the
// card's top moved
async function enterFromName(page: import("puppeteer-core").Page, id: string, typed: string) {
  await page.waitForFunction(cardId => typeof els !== "undefined" && els[cardId] && typeof editTitle === "function", { timeout: 15000 }, id);
  await page.evaluate(cardId => { if (selectedId !== cardId) select(cardId); }, id);
  await settle(400);
  await page.evaluate(cardId => {
    editTitle(cardId);
    const el = els[cardId];
    (window as unknown as { __enter: unknown }).__enter = { calls: [], top: el.box.getBoundingClientRect().top };
    const focus: Function = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
      (window as unknown as { __enter: { calls: unknown[] } }).__enter.calls.push({ box: this === el.ta, preventScroll: !!(options && options.preventScroll) });
      return focus.apply(this, arguments as never);
    };
  }, id);
  await page.keyboard.type(typed);
  const named = page.waitForResponse(response => new URL(response.url()).pathname === "/title", { timeout: 8000 });
  await page.keyboard.press("Enter");
  assert.equal((await named).status(), 200, "the name was not kept");
  await settle(300);
  return page.evaluate(cardId => {
    const el = els[cardId];
    const seen = (window as unknown as { __enter: { calls: unknown[]; top: number } }).__enter;
    return {
      calls: seen.calls,
      inBox: document.activeElement === el.ta,
      open: el.titleEl.isContentEditable,
      name: el.titleEl.textContent,
      box: el.ta.value,
      moved: Math.round(el.box.getBoundingClientRect().top - seen.top),
    };
  }, id);
}

before(async () => {
  fixtureDir = appFolder("facilitator-title-enter-");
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
                      "index.html", "cm-markdown.js"]) {
    await copyFile(path.join(ROOT, name), path.join(fixtureDir, name));
  }
  await mkdir(path.join(fixtureDir, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets"))) {
    await copyFile(path.join(ROOT, "assets", name), path.join(fixtureDir, "assets", name));
  }
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "title enter test",
    items: [{ id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator", context: "Meta notes." }],
  }));
  await writeFile(path.join(dataOf(fixtureDir), "startup-sound.json"), JSON.stringify({ played: "2026-12-07T00:00:00", by: "page" }));

  origin = `http://127.0.0.1:${port}`;
  child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: logs, FACILITATOR_POSTHOG_ENDPOINT: "http://127.0.0.1:9/" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout!.setEncoding("utf8");
  child.stderr!.setEncoding("utf8");
  child.stdout!.on("data", chunk => { output += chunk; });
  child.stderr!.on("data", chunk => { output += chunk; });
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

test("Enter in the phone card's name takes the caret into the box without scrolling, and the name is kept", async () => {
  const created = await api("/create?project=facilitator", "Front-garden planning");
  assert.equal(created.status, 200);
  const id = created.body.id;
  const page = await backgroundPage(PHONE);
  const problems: string[] = [];
  page.on("pageerror", error => problems.push(String(error)));
  await page.goto(`${origin}/m?box=${id}`, { waitUntil: "load" });
  await page.waitForSelector(`#box-${id}.sel`, { timeout: 15000 });
  const got = await enterFromName(page, id, "Front-garden planning and sowing");
  assert.deepEqual(got.calls, [{ box: true, preventScroll: true }], "the box was not focused once, without scrolling");
  assert.equal(got.inBox, true, "the caret did not land in the box");
  assert.equal(got.open, false, "the name was left open for typing");
  assert.equal(got.name, "Front-garden planning and sowing");
  assert.equal(got.box, "", "the Enter left a line break in the box");
  assert.equal(got.moved, 0, "the card moved");
  assert.deepEqual(problems, []);
});

test("the Mac board's Enter in a card's name still lands in its box, the card where it stood", async () => {
  const created = await api("/create?project=facilitator", "A Mac card to name");
  assert.equal(created.status, 200);
  const id = created.body.id;
  const page = await backgroundPage(MAC);
  const problems: string[] = [];
  page.on("pageerror", error => problems.push(String(error)));
  await page.goto(`${origin}/`, { waitUntil: "load" });
  const got = await enterFromName(page, id, "A Mac card, named");
  assert.deepEqual(got.calls, [{ box: true, preventScroll: true }], "the box was not focused once, without scrolling");
  assert.equal(got.inBox, true, "the caret did not land in the box");
  assert.equal(got.open, false, "the name was left open for typing");
  assert.equal(got.name, "A Mac card, named");
  assert.equal(got.box, "", "the Enter left a line break in the box");
  assert.equal(got.moved, 0, "the card moved");
  assert.deepEqual(problems, []);
});
