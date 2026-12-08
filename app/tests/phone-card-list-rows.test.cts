// The phone's card list against its own fixture server, driven headless at an
// iPhone size: the rows are drawn once while the list is shut and the page is
// still (and again after a return to the front), a reading while it is shut
// changes none of them, and every reading while it is open changes only the rows
// that differ. Each check compares the rows on screen with a list drawn from
// scratch out of the same reading. Screenshots land under FACILITATOR_TEST_SHOTS,
// and are not taken when it is not set.
//
// It launches no browser: it connects to the test Chrome already running with a
// remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 by default), makes
// a browser context of its own for each page, opens the page as a background
// target it never brings forward, silences it before its scripts run, closes its
// own pages and contexts and leaves the browser standing.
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
const SHOTS = process.env.FACILITATOR_TEST_SHOTS || "";
const PHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

let browser: import("puppeteer-core").Browser;
let session: import("puppeteer-core").CDPSession;
const contexts = new Set<import("puppeteer-core").BrowserContext>();
let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
let fixtureDir: string;
let origin: string;

async function api(route: string, body?: string) {
  const response = await fetch(origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}

async function create(title: string): Promise<string> {
  const result = await api("/create?project=facilitator", title);
  assert.equal(result.status, 200);
  return result.body.id;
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

// a return to the front as the page hears it: hidden, then shown, with the same
// visibilitychange the browser fires. window.__away(true) leaves, (false) comes back
function awayAndBack() {
  let hidden = false;
  Object.defineProperty(Document.prototype, "hidden", { configurable: true, get() { return hidden; } });
  Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get() { return hidden ? "hidden" : "visible"; } });
  (window as any).__away = (on: boolean) => { hidden = on; document.dispatchEvent(new Event("visibilitychange")); };
}

// a background page in a browser context of its own, in the running browser: what
// one test keeps in storage never reaches the next, nothing is brought forward, and
// closing the page closes its context
async function backgroundPage(): Promise<PhoneCardListRowsPage> {
  const context = await browser.createBrowserContext();
  contexts.add(context);
  const { targetId } = await session.send("Target.createTarget", { url: "about:blank", background: true, browserContextId: context.id });
  const target = await browser.waitForTarget(t => (t as unknown as { _targetId: string })._targetId === targetId, { timeout: 30000 });
  const page = (await target.page()) as PhoneCardListRowsPage;
  const emulation = await page.createCDPSession();
  await emulation.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.evaluateOnNewDocument(silence);
  const close = page.close.bind(page);
  page.close = async () => { await close(); await context.close().catch(() => {}); contexts.delete(context); };
  return page;
}

async function openPhone({ away = false }: { away?: boolean } = {}) {
  const page = await backgroundPage();
  const problems: string[] = [];
  page.on("console", message => {
    if (message.type() !== "error") return;
    if (/fonts\.g(oogleapis|static)\.com/.test(message.text())) return;   // the sandbox has no web fonts
    // the copy board serves no dictation.js or font sheets and keeps no token ledger, and the
    // browser logs each of those as a failed load with the file's address as its place
    if (/^Failed to load resource/.test(message.text()) && /\/(dictation\.js|fonts\/(inter|board)\.css|tokens\/daily)\b/.test(message.location().url || "")) return;
    problems.push(message.text());
  });
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  await page.setViewport(PHONE);
  if (away) await page.evaluateOnNewDocument(awayAndBack);
  await page.goto(origin + "/m", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null, { timeout: 5000 });
  await page.waitForSelector("article.box.sel", { timeout: 5000 });
  return { page, problems };
}

async function shot(page: import("puppeteer-core").Page, name: string) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name) });
}

// the list is shut and its rows are drawn: the page drew them itself, at rest
const waitForRestRows = (page: import("puppeteer-core").Page) => page.waitForFunction(() =>
  !ticketsShown() && document.querySelectorAll("#tiksheet .trow").length > 0, { timeout: 8000 });

// a finger pulled in from the left edge
async function pull(page: import("puppeteer-core").Page) {
  await page.touchscreen.touchStart(6, 500);
  for (let x = 30; x <= 300; x += 30) await page.touchscreen.touchMove(x, 500);
  await page.touchscreen.touchEnd();
  await page.waitForFunction(() => document.getElementById("tickets")!.classList.contains("open"), { timeout: 3000 });
  await settle(300);
}

// the ids on screen in one section, top to bottom
const idsOf = (page: import("puppeteer-core").Page, view: string) => page.evaluate(v =>
  [...document.querySelectorAll<HTMLElement>(`.tikpane[data-view="${v}"] .trow`)].map(r => r.dataset.id), view);

// what the page's own reading says each section should hold
const wantedIds = (page: import("puppeteer-core").Page, view: string) => page.evaluate(v => viewPoolFor(lastState, v).map(b => b.id), view);

// differences between the list on screen and one drawn from scratch out of the
// same reading, row by row: classes, title, age, art and element count
function compareWithFreshDraw() {
  const bad: string[] = [];
  const sheet = document.getElementById("tiksheet")!;
  const norm: (pane: PhoneCardListRowsPane) => string[] = pane => [...pane.children].map(r => {
    if (!r.classList.contains("trow")) return "EMPTY:" + r.textContent;
    const art = r.querySelector(".omni-art");
    const working = r.classList.contains("working");
    return [r.dataset.id, [...r.classList].filter(c => c !== "on" && c !== "far").sort().join(" "),
            r.querySelector(".ttl")!.textContent, working ? "*" : r.querySelector(".tage")!.textContent,
            art ? art.getAttribute("src") : "-",
            r.querySelector(".omni-sweep") ? "sweep" : "-", r.querySelectorAll("*").length].join("|");
  });
  const fresh: (name: string) => PhoneCardListRowsPane = name => {
    const pane = document.createElement("div") as PhoneCardListRowsPane;
    for (const b of viewPoolFor(lastState, name)) {
      const s = queueState(b);
      const busy = s === "working" || (s === "done" && cardState({ ...b, done: false, parked: false, state: null }) === "working");
      const read = seenReplies[b.id] || 0;
      const isYours = s === "yours" || (s === "new" && b.ball === "you");
      const r = h("div", "trow" + (b.id === selectedId ? " on" : "") + (busy ? " working" : "") +
                  (s === "yours" && read >= (b.replies || 0) ? " seen" : "") + (isYours ? " yours" : "") +
                  (s === "queued" || (s === "new" && b.ball !== "you") ? " queuedc" : "") +
                  (s === "done" ? " donec" : "") + (testReady(b) ? " testc" : ""));
      const inner = h("div", "trowin");
      appendOmniRowArt(r, inner, b);
      inner.appendChild(h("div", "ttl", b.title));
      const meta = h("div", "tmeta");
      // a working card's time slot holds its clock, the digits and a colon of their own (clockText); the digest below keeps only that it works
      const age = h("span", "tage");
      clockText(age, busy ? spinGlyph(b.id, b) : shortAge(ticketTs(b)));
      meta.appendChild(age);
      inner.appendChild(meta);
      r.appendChild(inner);
      r.appendChild(h("i", "pinmark"));
      r.dataset.id = b.id;
      pane.appendChild(r);
    }
    if (!pane.children.length) pane.appendChild(h("div", "tempty", name === "done" ? "no done chats yet" : name === "docked" ? "no docked chats yet" : name === "deferred" ? "no deferred chats yet" : "no open chats here"));
    return pane;
  };
  for (const name of TICKET_VIEWS) {
    const pane = sheet.querySelector<PhoneCardListRowsPane>('.tikpane[data-view="' + name + '"]')!;
    const got = norm(pane), want = norm(fresh(name));
    if (got.length !== want.length) bad.push(`${name}: ${got.length} rows drawn, ${want.length} expected`);
    for (let i = 0; i < Math.min(got.length, want.length); i++) {
      if (got[i] !== want[i]) bad.push(`${name} #${i}: ${got[i]}  <>  ${want[i]}`);
    }
  }
  return bad;
}

const sameAsFreshDraw: (page: import("puppeteer-core").Page) => Promise<void> = async page => assert.deepEqual(await page.evaluate(compareWithFreshDraw), []);

// the page's next reading has come and gone. The page reads when the board's live line rings and
// on a timer only while that line is down, so on a quiet board in a browser whose line is up no
// reading comes by itself: this asks for one with the page's own poll, the call every reading is
const nextReading: (page: import("puppeteer-core").Page) => Promise<void> = page => page.evaluate(async () => {
  const was = lastState.fetchedAt;
  while (lastState.fetchedAt === was) {
    await poll();
    await new Promise(resolve => setTimeout(resolve, 20));
  }
});

before(async () => {
  fixtureDir = appFolder("facilitator-phone-rows-");
  const port = await freePortPair();
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(patched, source, "test server port was not patched");
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  require("./fixture-auth.cts").copyBridgeFiles(fixtureDir);
  for (const name of ["m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "card-markdown.js", "card-tokens.css", "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js",
                      "index.html"]) {
    await copyFile(path.join(ROOT, name), path.join(fixtureDir, name));
  }
  await mkdir(path.join(fixtureDir, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets"))) {
    await copyFile(path.join(ROOT, "assets", name), path.join(fixtureDir, "assets", name));
  }
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "phone card list rows test",
    items: [{ id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator", context: "Drop meta thoughts here." }],
  }));

  origin = `http://127.0.0.1:${port}`;
  child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port) },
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
  browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null, protocolTimeout: 30000 });
  // the browser's own session, which is where Target.createTarget lives
  session = await browser.target().createCDPSession();
});

after(async () => {
  // only the contexts this file made are closed, and the browser is let go of, never closed
  for (const context of [...contexts]) await context.close().catch(() => {});
  if (session) await session.detach().catch(() => {});
  if (browser) await browser.disconnect();
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
  if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
});

test("a closed card list draws its rows once at rest, a reading while it is shut changes none of them, and a pull from the edge draws every current one", async () => {
  const waiting = await create("Waiting for an answer");
  await api(`/reply?box=${waiting}`, "A reply that waits");
  const parked = await create("Parked for later");
  await api(`/reply?box=${parked}`, "Parked reply");
  await api(`/park?box=${parked}&v=1`);
  const finished = await create("Finished long ago");
  await api(`/reply?box=${finished}`, "Finished reply");
  await api(`/close?box=${finished}`);

  const { page, problems } = await openPhone();
  try {
    // the page draws the list itself once it is still, with the list shut
    await waitForRestRows(page);
    assert.equal(await page.evaluate(() => ticketsShown()), false, "the list was out while it was being drawn at rest");
    await sameAsFreshDraw(page);
    // every row is marked, so a row that was rebuilt shows as another node
    const shut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#tiksheet .trow")].map(row => {
      (row as HTMLElement & { __seen?: number }).__seen = 1;
      return [row.dataset.id, row.textContent];
    }));
    assert.ok(shut.length >= 3, `the shut list has ${shut.length} rows`);
    await nextReading(page);
    await nextReading(page);

    // the board moves while the list is shut: a reading changes no row
    const late = await create("Arrived while the list was away");
    await nextReading(page);
    await nextReading(page);
    assert.equal(await page.evaluate(id => !!document.querySelector(`#tiksheet .trow[data-id="${id}"]`), late), false,
      "a new card drew a row into a closed list");
    const same = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#tiksheet .trow")].map(row =>
      [row.dataset.id, row.textContent, (row as HTMLElement & { __seen?: number }).__seen === 1 && row.isConnected]));
    assert.deepEqual(same.map(([id, text]) => [id, text]), shut, "a reading changed the rows of a closed list");
    assert.ok(same.every(([, , kept]) => kept), "a reading rebuilt a row of a closed list");

    await pull(page);
    const todo = await idsOf(page, "todo");
    assert.ok(todo.includes(late) && todo.includes(waiting), "the open list misses a card that arrived while it was closed");
    assert.deepEqual(todo, await wantedIds(page, "todo"));
    assert.deepEqual(await idsOf(page, "deferred"), [parked]);
    assert.deepEqual(await idsOf(page, "done"), [finished]);
    await sameAsFreshDraw(page);
    await shot(page, "1-pulled-open.png");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("a return to the front brings the shut list up to date once, at rest", async () => {
  const card = await create("Title before the return");
  await api(`/reply?box=${card}`, "A reply that waits");
  const { page, problems } = await openPhone({ away: true });
  try {
    await waitForRestRows(page);
    const title: () => Promise<string | null | undefined> = () => page.evaluate(id =>
      document.querySelector(`#tiksheet .trow[data-id="${id}"] .ttl`)?.textContent, card);
    assert.equal(await title(), "Title before the return");

    // the board moves on while the list is shut: it shows none of it
    await api(`/title?box=${card}`, "Title after the return");
    await nextReading(page);
    await nextReading(page);
    assert.equal(await title(), "Title before the return", "a shut list took a reading's new title");

    // away and back at the front: the list is brought up to date once, with nobody looking
    await page.evaluate(() => { (window as any).__away(true); (window as any).__away(false); });
    await page.waitForFunction(id => document.querySelector(`#tiksheet .trow[data-id="${id}"] .ttl`)?.textContent === "Title after the return",
      { timeout: 8000 }, card);
    assert.equal(await page.evaluate(() => ticketsShown()), false, "the list came out for its own catch-up");

    // and it is only that once: the next reading changes no row again
    await api(`/title?box=${card}`, "Title after another reading");
    await nextReading(page);
    await nextReading(page);
    assert.equal(await title(), "Title after the return", "a shut list took a reading after its catch-up");

    await pull(page);
    assert.equal(await title(), "Title after another reading", "the pull did not show the newest title");
    await sameAsFreshDraw(page);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("an open card list changes only the rows that changed, and shows every change", async () => {
  const first = await create("Row that stays put");
  await api(`/reply?box=${first}`, "First reply");
  const second = await create("Row that gets a reply");
  const third = await create("Row that gets a new title");
  const fourth = await create("Row that is parked");

  const { page, problems } = await openPhone();
  try {
    await page.evaluate(() => openDrawer());
    await settle(400);
    await sameAsFreshDraw(page);
    // every drawn row is tagged, so a row that was rebuilt shows as untagged
    await page.evaluate(() => { for (const row of document.querySelectorAll<HTMLElement>("#tiksheet .trow")) row.dataset.kept = "1"; });
    const kept: (id: string) => Promise<boolean> = id => page.evaluate(i => {
      const row = document.querySelector<HTMLElement>(`#tiksheet .trow[data-id="${i}"]`);
      return !!row && row.dataset.kept === "1" && row.isConnected;
    }, id);

    // a reading with nothing new changes nothing on the sheet
    const quiet = await page.evaluate(() => new Promise(resolve => {
      let records = 0;
      const watch = new MutationObserver(list => { records += list.length; });
      watch.observe(document.getElementById("tiksheet")!, { subtree: true, childList: true, attributes: true, characterData: true });
      const was = lastState.fetchedAt;
      const timer = setInterval(() => {
        if (lastState.fetchedAt === was) return;
        clearInterval(timer);
        setTimeout(() => { watch.disconnect(); resolve(records); }, 100);
      }, 50);
    }));
    assert.equal(quiet, 0, "a reading with no news wrote to the list");

    // a new card
    const fresh = await create("Brand new card");
    await page.waitForFunction(id => !!document.querySelector(`#tiksheet .trow[data-id="${id}"]`), { timeout: 6000 }, fresh);
    const afterNew = await page.evaluate(() => document.querySelector<HTMLElement>('.tikpane[data-view="todo"] .trow')!.dataset.id);
    assert.equal(afterNew, fresh, "a card nobody has answered goes first");
    for (const id of [first, second, third, fourth]) assert.ok(await kept(id), `row ${id} was rebuilt for a new card`);
    await sameAsFreshDraw(page);

    // a reply moves a card between the groups; its row is the same row
    await api(`/reply?box=${second}`, "A fresh reply");
    await page.waitForFunction(id => document.querySelector(`#tiksheet .trow[data-id="${id}"]`)?.classList.contains("yours"), { timeout: 6000 }, second);
    assert.ok(await kept(second), "the row that got a reply was rebuilt");
    assert.deepEqual(await idsOf(page, "todo"), await wantedIds(page, "todo"));
    await sameAsFreshDraw(page);

    // a new title is written into the same row
    await api(`/title?box=${third}`, "Retitled in place");
    await page.waitForFunction(id => document.querySelector(`#tiksheet .trow[data-id="${id}"] .ttl`)?.textContent === "Retitled in place", { timeout: 6000 }, third);
    assert.ok(await kept(third), "the retitled row was rebuilt");
    await sameAsFreshDraw(page);

    // parking a card takes its row out of doing and puts one in deferred
    await api(`/park?box=${fourth}&v=1`);
    await page.waitForFunction(id => !document.querySelector(`.tikpane[data-view="todo"] .trow[data-id="${id}"]`) &&
      !!document.querySelector(`.tikpane[data-view="deferred"] .trow[data-id="${id}"]`), { timeout: 6000 }, fourth);
    assert.ok(await kept(first) && await kept(second) && await kept(third), "a parked card rebuilt the rows around it");
    await sameAsFreshDraw(page);

    // closing a card moves it to done
    await api(`/close?box=${first}`);
    await page.waitForFunction(id => !!document.querySelector(`.tikpane[data-view="done"] .trow[data-id="${id}"]`), { timeout: 6000 }, first);
    assert.equal(await page.evaluate(id => !!document.querySelector(`.tikpane[data-view="todo"] .trow[data-id="${id}"]`), first), false);
    await sameAsFreshDraw(page);

    // minutes ago move in the same rows as time passes
    const before = await page.evaluate(id => document.querySelector(`#tiksheet .trow[data-id="${id}"] .tage`)!.textContent, second);
    assert.equal(before, "now");
    await page.evaluate(() => { window.__realNow = Date.now; Date.now = () => window.__realNow() + 3 * 60 * 1000; });
    // a reading with no news draws no list: the ages move with the page's own 30 s tick (LIST_TICK_MS)
    await page.waitForFunction(id => document.querySelector(`#tiksheet .trow[data-id="${id}"] .tage`)!.textContent === "3m", { timeout: 40000 }, second);
    assert.ok(await kept(second), "the age was written by rebuilding the row");
    await sameAsFreshDraw(page);
    await page.evaluate(() => { Date.now = window.__realNow; });

    await shot(page, "2-after-changes.png");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("a working card shows its clock in its row from 0:00, and a list that was away catches up when opened", async () => {
  const job = await create("A job running behind a card");
  const idle = await create("A card that waits");
  await api(`/reply?box=${idle}`, "Waiting reply");

  const { page, problems } = await openPhone();
  try {
    await page.evaluate(() => openDrawer());
    await settle(400);
    await api(`/working?box=${job}&v=1`);
    await page.waitForFunction(id => document.querySelector(`#tiksheet .trow[data-id="${id}"]`)?.classList.contains("working"), { timeout: 6000 }, job);
    // the clock reads 0:00 from the moment the card works, and its colon switches on and off once a second
    const clocks = new Set<string | null>(), colons = new Set<boolean>();
    for (let i = 0; i < 12; i++) {
      const look = await page.evaluate(id => {
        const age = document.querySelector(`#tiksheet .trow[data-id="${id}"] .tage`)!;
        return { text: age.textContent, off: age.querySelector(".colon")!.classList.contains("off") };
      }, job);
      clocks.add(look.text); colons.add(look.off);
      await settle(120);
    }
    assert.deepEqual([...clocks], ["0:00"], `the clock did not read 0:00 from the start (${[...clocks]})`);
    assert.equal(colons.size, 2, "the clock's colon did not switch on and off");
    await sameAsFreshDraw(page);
    await shot(page, "3-working.png");

    // the list goes away; the board changes; the list comes back with the changes in it
    await page.evaluate(() => closeDrawer());
    await settle(500);
    await api(`/working?box=${job}&v=0`);
    await api(`/title?box=${idle}`, "Retitled while the list was away");
    const added = await create("Added while the list was away");
    await nextReading(page);
    await nextReading(page);
    assert.equal(await page.evaluate(id => !!document.querySelector(`#tiksheet .trow[data-id="${id}"]`), added), false,
      "a closed list drew a new card");
    await page.evaluate(() => openDrawer());
    await settle(400);
    assert.equal(await page.evaluate(id => document.querySelector(`#tiksheet .trow[data-id="${id}"] .ttl`)!.textContent, idle),
      "Retitled while the list was away");
    assert.equal(await page.evaluate(id => document.querySelector(`#tiksheet .trow[data-id="${id}"]`)!.classList.contains("working"), job), false,
      "a card that stopped working still shows green");
    assert.deepEqual(await idsOf(page, "todo"), await wantedIds(page, "todo"));
    await sameAsFreshDraw(page);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("a long list keeps its place when rows arrive, and a tap on a row opens that card", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 36; i++) {
    const id = await create(`List card number ${i + 1}`);
    await api(`/reply?box=${id}`, `Reply ${i + 1}`);
    ids.push(id);
  }
  const { page, problems } = await openPhone();
  try {
    await pull(page);
    await sameAsFreshDraw(page);
    const scrolled = await page.evaluate(() => {
      const pane = document.querySelector('.tikpane[data-view="todo"]')!;
      pane.scrollTop = 500;
      return { top: pane.scrollTop, room: pane.scrollHeight - pane.clientHeight };
    });
    assert.ok(scrolled.room > 500, "the list is too short to scroll");
    await shot(page, "4-scrolled.png");

    const arrival = await create("Arrived while the list was scrolled");
    await api(`/reply?box=${ids[0]}`, "Another reply while scrolled");
    await page.waitForFunction(id => !!document.querySelector(`#tiksheet .trow[data-id="${id}"]`), { timeout: 6000 }, arrival);
    await settle(300);
    const after = await page.evaluate(() => document.querySelector('.tikpane[data-view="todo"]')!.scrollTop);
    assert.equal(after, scrolled.top, "the list moved while it was scrolled");
    await sameAsFreshDraw(page);

    const target = await page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>('.tikpane[data-view="todo"] .trow')];
      const row = rows[rows.length - 3];
      row.scrollIntoView({ block: "center" });
      return { id: row.dataset.id, title: row.querySelector(".ttl")!.textContent };
    });
    // a row far down the list is kept undrawn (.far, 6-phone.ts) until a scroll brings it near;
    // the page hears the scroll before the next frame is painted and draws the row in that
    // frame, so a finger only ever sees it drawn. the tap is aimed from that frame
    assert.equal(await page.evaluate(id => new Promise(done => requestAnimationFrame(() =>
      done(document.querySelector(`#tiksheet .trow[data-id="${id}"]`)!.classList.contains("far")))), target.id), false,
      "the row scrolled to was not drawn in the frame after the scroll");
    const point = await page.evaluate(id => {
      const box = document.querySelector(`#tiksheet .trow[data-id="${id}"] .ttl`)!.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }, target.id);
    await page.touchscreen.tap(point.x, point.y);
    await page.waitForFunction(id => selectedId === id, { timeout: 3000 }, target.id);
    await settle(800);
    assert.equal(await page.evaluate(() => document.getElementById("tickets")!.classList.contains("open")), true,
      "a tap on a row shut the list");
    assert.equal(await page.evaluate(() => document.querySelector("article.box.sel .title")!.textContent), target.title);
    await shot(page, "5-picked.png");

    // the row of the card now on show wears the mark at once, and again when the list is next opened
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#tiksheet .trow.on")].map(r => r.dataset.id)), [target.id]);
    await page.evaluate(() => closeDrawer());
    await settle(800);
    await page.evaluate(() => openDrawer());
    await settle(400);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#tiksheet .trow.on")].map(r => r.dataset.id)), [target.id]);
    await sameAsFreshDraw(page);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});
