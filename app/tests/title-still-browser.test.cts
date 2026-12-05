// A card's title stands on one line on every page of the card's history, on the
// Mac and on the phone: stepping older and back to the live page, with and
// without the panel of the messages a page answered, with that panel opened and
// cut back, and on switching to a card whose title takes two lines or is cut.
// On the Mac the answer under it keeps its line grid against the bar, its
// remainder taken at the foot (nothing is ever written at the head of the
// answer's scroller), and the white under the panel is the same on every page.
//
// It launches no browser: it connects to the test Chrome already running with a
// remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 by default), opens
// each page as a background tab it never brings forward, silences it before its
// scripts run, closes its own tabs and leaves the browser standing. Every card,
// message and answer is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { copyFile, mkdir, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { appFolder, copyBridgeFiles, dataOf, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const MAC = { width: 1512, height: 949, deviceScaleFactor: 2 };
const PHONE = { width: 375, height: 812, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

let browser: import("puppeteer-core").Browser;
let session: import("puppeteer-core").CDPSession;
const opened = new Set<import("puppeteer-core").Page>();
let made = 0;
let child: import("node:child_process").ChildProcess;
let fixtureDir: string;
let origin: string;
const cards: Record<string, string> = {};

async function api(route: string, body = "") {
  const response = await fetch(origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}

async function settle(ms = 250) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

const PROSE = "Here is a longer paragraph of the answer, so there are a few lines of prose " +
  "under the title and the panel. It runs on for a while, so it wraps.";
const LONG = Array.from({ length: 8 }, (_, i) => `Paragraph ${i + 1} of an answer that runs on past the bar. ` + PROSE).join("\n\n");
// the pages of a card's history, oldest first: the messages each answer was
// given (none, one or two, short and long, one long enough to be cut back) and the answer
const PAGES: [string[], string][] = [
  [[], "A first page with no messages over it. " + PROSE],
  [["A one-line message"], "A page under a one-line bubble. " + PROSE],
  [["A message long enough that it runs onto a second line of its bubble on either page"], "A page under a two-line bubble. " + PROSE],
  [["A long message, cut back to its preview.\n\nIt runs on over a second paragraph, so the bubble is cut at its foot " +
    "and can be opened, and on and on so that a third and a fourth line are hidden under the cut until it is opened."], LONG],
  [[], "A page with no bubble and one short line."],
  [["First of two messages", "And a second one, a little longer than the first, so it wraps in its bubble"], "- a list answer\n- with two points"],
  [["Wait what is happening here\n\nCatch me up"], "> a quoted first block\n\n" + PROSE],
  [["The live page's message"], "The live page under a one-line bubble. " + PROSE],
];

// the reader's messages, the agent taking them up, and the answer to them
async function fill(id: string, pages: [string[], string][]) {
  for (const [messages, answer] of pages) {
    for (const text of messages) assert.equal((await api(`/send?box=${id}`, text)).status, 200);
    if (messages.length) {
      const claim = await (await fetch(origin + "/wait?project=facilitator&timeout=5")).json();
      assert.equal(claim.box, id, "the claim was for another card");
      assert.equal((await api(`/ack?project=facilitator&token=${encodeURIComponent(claim.ack)}`)).status, 200);
    }
    assert.equal((await api(`/reply?box=${id}`, answer)).status, 200);
  }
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
async function backgroundPage() {
  const nonce = "titlestill" + Date.now().toString(36) + (made++).toString(36);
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

// what one page of the open card shows, in screen px: the title's top, its top
// under the bar, and on a page with the answered panel the white from the panel's
// grey to the answer. grid is how far the cut over the bar stands off the
// answer's whole lines, counted from the answer's first line box (the Mac's)
function readCard() {
  const el = els[selectedId];
  const title = el.titleEl.getBoundingClientRect();
  const bar = (el.topbar || el.box.querySelector(".topbar")).getBoundingClientRect();
  const reply = el.reply.getBoundingClientRect();
  const panel = el.answ && el.answ.isConnected ? el.answ : null;
  const line = parseFloat(getComputedStyle(el.reply).lineHeight);
  const seat = el.sentwrap ? el.sentwrap.getBoundingClientRect().height : 0;
  const cut = el.pendwrap ? el.pendwrap.getBoundingClientRect().top + seat - (parseFloat(getComputedStyle(el.replyview).marginBottom) || 0) : NaN;
  const phase = ((cut - reply.top) % line + line) % line;
  return {
    page: el.histPos.textContent || "live",
    panel: panel ? (panel.classList.contains("open") ? "open" : "shut") : "none",
    top: title.top, underBar: title.top - bar.bottom,
    white: panel ? reply.top - panel.getBoundingClientRect().bottom : null,
    line, grid: Math.min(phase, line - phase), scrolled: el.replyview.scrollTop,
    headMargin: el.replyview.style.marginTop,
  };
}

before(async () => {
  fixtureDir = appFolder("facilitator-title-still-");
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
    title: "title still test",
    items: [{ id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator", context: "Meta notes." }],
  }));

  origin = `http://127.0.0.1:${port}`;
  child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: logs },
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
  const titled: [string, string, [string[], string][]][] = [
    ["one", "Title stays put", PAGES],
    ["two", "A card title long enough that it wraps onto a second line on the Mac card and the phone", PAGES.slice(0, 4)],
    ["cut", "A card title so very long that even at the smallest size the fit allows it still runs past two lines, " +
            "so the fit cuts it at the foot of its second line and hides the rest of its words", PAGES.slice(2, 6)],
  ];
  for (const [key, title, pages] of titled) {
    const created = await api("/create?project=facilitator", title);
    assert.equal(created.status, 200);
    cards[key] = created.body.id;
    await fill(cards[key], pages);
  }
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

for (const kind of ["mac", "phone"]) {
  test(`${kind}: the title stands on one line through every page of the history, the panel and a switch of cards`, async () => {
    const page = await backgroundPage();
    const problems: string[] = [];
    // a file the copied board was not given answers 404, which is the copy's and
    // not the page's; anything the page's own scripts throw is kept
    page.on("console", message => {
      if (message.type() === "error" && !/^Failed to load resource/.test(message.text())) problems.push(message.text());
    });
    page.on("pageerror", error => problems.push("pageerror: " + String(error)));
    await page.setViewport(kind === "phone" ? PHONE : MAC);
    await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (err) {} });
    await page.goto(origin + (kind === "phone" ? `/m?box=${cards.one}` : "/"), { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => lastState !== null, { timeout: 5000 });
    const open = async (id: string) => {
      await page.evaluate(cardId => select(cardId), id);
      await page.waitForFunction(cardId => !!els[cardId] && els[cardId].box.classList.contains("sel"), { timeout: 5000 }, id);
      await settle(700);
    };
    const step = async (id: string, dir: number) => {
      await page.evaluate((cardId, d) => histStep(cardId, d), id, dir);
      await settle(600);
    };
    const rows: (ReturnType<typeof readCard> & { card: string })[] = [];
    const take = async (card: string) => { rows.push({ card, ...(await page.evaluate(readCard)) }); };

    await open(cards.one);
    await take("one");
    const pages = await page.evaluate(async cardId => (await histList(cardId)).length, cards.one);
    assert.equal(pages, PAGES.length - 1, "the card's history is not the pages it was given");
    for (let i = 0; i < pages; i++) { await step(cards.one, 1); await take("one"); }
    for (let i = 0; i < pages; i++) { await step(cards.one, -1); await take("one"); }
    // the page under the long message: its panel opened and cut back
    for (let i = 0; i < PAGES.length - 4; i++) await step(cards.one, 1);
    assert.equal(await page.evaluate(cardId => !!els[cardId].answ && els[cardId].answ.classList.contains("more"), cards.one), true,
      "the page under the long message has no panel to open");
    await take("one");
    await page.evaluate(cardId => openAnswered(els[cardId].answ, true), cards.one);
    await settle(900);
    await take("one");
    await page.evaluate(cardId => openAnswered(els[cardId].answ, false), cards.one);
    await settle(900);
    await take("one");
    // the cards whose titles take two lines or are cut, and back
    for (const key of ["two", "cut", "one"]) {
      await open(cards[key]);
      await take(key);
      await step(cards[key], 1);
      await take(key);
    }

    const panels = rows.filter(r => r.panel !== "none").map(r => r.panel);
    assert.ok(panels.includes("open") && panels.includes("shut") && rows.some(r => r.panel === "none"),
      "the walk did not cover pages with and without the panel, opened and cut back");
    const first = rows[0];
    for (const row of rows) {
      const where = `${row.card} ${row.page} (panel ${row.panel})`;
      assert.ok(Math.abs(row.top - first.top) <= 0.01, `${kind}: the title stands at ${row.top}px on ${where}, not at ${first.top}px`);
      assert.ok(Math.abs(row.underBar - first.underBar) <= 0.01, `${kind}: the title stands ${row.underBar}px under the bar on ${where}`);
    }
    if (kind === "mac") {
      // the answer keeps its lines whole against the bar on every page at rest
      // (the panel open moves it by the panel's growth alone), to the half pixel
      // the band is rounded by and the half pixel the snap leaves unspent; the
      // snap never writes a margin at the head of the scroller, so the air under
      // the title is the sheet's own; and the white under the panel is one measure
      for (const row of rows.filter(r => r.panel !== "open" && !r.scrolled)) {
        assert.ok(row.grid < 1.01, `the answer stands ${row.grid}px off its line grid on ${row.card} ${row.page}`);
      }
      for (const row of rows) assert.equal(row.headMargin, "", `the snap wrote ${row.headMargin} at the head of the scroller on ${row.card} ${row.page}`);
      const whites = rows.filter(r => r.white != null).map(r => r.white!);
      assert.ok(Math.max(...whites) - Math.min(...whites) <= 0.01, `the white under the panel is not one measure: ${whites.join(", ")}`);
    }
    assert.deepEqual(problems, []);
    await page.close();
  });
}
