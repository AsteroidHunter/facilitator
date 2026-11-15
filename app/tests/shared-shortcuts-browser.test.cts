// The card pages' shared keyboard shortcuts, driven headless against their own
// fixture server at desktop and iPhone sizes. What only the phone itself can
// show is which command
// combinations the system answers before the page is shown them, so what these
// pin is what the page does with the events it is handed. The on-screen
// keyboard is played by a window that shrinks with it, the way the phone
// reports a keyboard that resizes the window.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { createServer }: typeof import("node:http") = require("node:http");
const { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const DESKTOP = { width: 1440, height: 900 };
const KEYBOARD = 336;   // an iPhone keyboard with its accessory bar, in css px
const SEL = "article.box.sel textarea";
const HISTORY_SHOTS = process.env.DESKTOP_HISTORY_SHOTS || "";

let browser: import("puppeteer-core").Browser;
let child: OwnBoardCopyChild;
let fixtureDir: string;
let origin: string;

async function freePort() {
  const server = createServer() as OwnBoardCopyPortProbe;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function api(route: string, body?: string) {
  const response = await fetch(origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}

async function create(title: string, project = "facilitator"): Promise<string> {
  const result = await api("/create?project=" + encodeURIComponent(project), title);
  assert.equal(result.status, 200);
  return result.body.id;
}

async function savedBox(id: string) {
  const state: BoardState = await (await fetch(origin + "/state")).json();
  return state.boxes.find(box => box.id === id)!;
}

// every card a test before left is put out of the doing view, so each test
// walks only the cards it made itself
async function clearLane() {
  const state: BoardState = await (await fetch(origin + "/state")).json();
  for (const box of state.boxes) {
    if (box.project === "facilitator" && !box.done && !box.parked) await api(`/park?box=${box.id}&v=1`);
  }
}

async function openPhone(route: string) {
  return openCardPage(route, PHONE);
}

async function openDesktop(route = "/") {
  return openCardPage(route, DESKTOP);
}

async function openCardPage(route: string, viewport: import("puppeteer-core").Viewport) {
  const page: BrowserFixturePage = await browser.newPage();
  const problems: string[] = [];
  page.on("console", message => {
    if (message.type() !== "error") return;
    if (/fonts\.g(oogleapis|static)\.com/.test(message.text())) return;   // the sandbox has no web fonts
    problems.push(message.text());
  });
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  await page.setViewport(viewport);
  // each page starts where a browser that has never been opened starts: the
  // remembered tab and card of the test before are no part of this one
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (err) {} });
  await page.goto(origin + route, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null, { timeout: 5000 });
  return { page, problems };
}

async function settle(ms = 250) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function historyShot(page: import("puppeteer-core").Page, name: string) {
  if (!HISTORY_SHOTS) return;
  await mkdir(HISTORY_SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(HISTORY_SHOTS, name + ".png") });
}

// one chord: the modifiers held, the key pressed, the modifiers let go
async function chord(page: import("puppeteer-core").Page, key: import("puppeteer-core").KeyInput, ...mods: import("puppeteer-core").KeyInput[]) {
  for (const mod of mods) await page.keyboard.down(mod);
  await page.keyboard.press(key);
  for (const mod of [...mods].reverse()) await page.keyboard.up(mod);
}

function shownId(page: import("puppeteer-core").Page) {
  return page.evaluate(() => {
    const box = document.querySelector("article.box.sel");
    return box ? box.id.replace(/^box-/, "") : null;
  });
}

// command+z and control+z belong to whatever is being typed in. This listener
// goes on last, so a page that still had a card command on the chord would show
// up here as a canceled event, or as no event at all where a handler stopped it.
// A field that keeps its own stop against the board is watched on the field, its
// barrier left exactly as it was, and what got past the stop watched separately.
function watchUndoKeys(page: import("puppeteer-core").Page, selector?: string) {
  return page.evaluate(sel => {
    const note: (list: SharedShortcutsUndoKey[]) => (event: KeyboardEvent) => void = list => event => {
      if (event.key === "z" || event.key === "Z")
        list.push({
          key: event.key, meta: event.metaKey, ctrl: event.ctrlKey,
          shift: event.shiftKey, prevented: event.defaultPrevented,
        });
    };
    window.__undoKeys = [];
    window.__undoKeysBeyond = [];
    const field = sel ? document.querySelector(sel) : null;
    if (sel && !field) throw new Error("nothing to watch at " + sel);
    (field || window).addEventListener("keydown", note(window.__undoKeys) as EventListener);
    if (field) addEventListener("keydown", note(window.__undoKeysBeyond));
  }, selector || null);
}

function undoKeysSeen(page: import("puppeteer-core").Page): Promise<SharedShortcutsUndoKey[]> {
  return page.evaluate(() => window.__undoKeys.splice(0));
}

function undoKeysBeyond(page: import("puppeteer-core").Page): Promise<SharedShortcutsUndoKey[]> {
  return page.evaluate(() => window.__undoKeysBeyond.splice(0));
}

// the keys named, as they reach the end of the page's own handling, and whether
// anything canceled them. Added last, so a canceled chord shows here as canceled
function watchKeys(page: import("puppeteer-core").Page, keys: string[]) {
  return page.evaluate(names => {
    window.__keysSeen = [];
    addEventListener("keydown", event => {
      if (names.includes(event.key)) window.__keysSeen.push({ key: event.key, prevented: event.defaultPrevented });
    });
  }, keys);
}

function keysSeen(page: import("puppeteer-core").Page): Promise<SharedShortcutsKeySeen[]> {
  return page.evaluate(() => window.__keysSeen.splice(0));
}

// every card on the page, with what it shows and which are selected: a key that
// moves, closes or hops a card would change one of these
function cardsLook(page: import("puppeteer-core").Page) {
  return page.evaluate(() => ({
    shown: (document.querySelector("article.box.sel") || {}).id || null,
    boxes: [...document.querySelectorAll("article.box")].map(box => box.id + ":" + box.className).sort(),
  }));
}

// both keyboards' undo, both cases a caps lock or a shifted key delivers, and
// the shifted redo beside each
async function pressUndoChords(page: import("puppeteer-core").Page) {
  for (const modifiers of [["Meta"], ["Control"], ["Meta", "Shift"], ["Control", "Shift"]] as const) {
    await chord(page, "z", ...modifiers);
    await chord(page, "Z", ...modifiers);
  }
  await settle(150);
  return undoKeysSeen(page);
}

// The same question asked of a row wearing its typed-formatting editor. That
// editor claims the chords it acts on, exactly as the file navigator's does in
// the last test in this file, so what is asked here is that every chord still
// reached the end of the page's own handling and that nothing took one the
// editor does not bind. The card assertion beside each call is what proves the
// board itself stayed where it was.
function assertLeftToTheField(seen: SharedShortcutsUndoKey[], where: string) {
  assert.equal(seen.length, 8, `${where}: an undo chord never reached the end of the page's own handling`);
  assert.deepEqual([...new Set(seen.map(entry => entry.key))].sort(), ["Z", "z"], `${where}: both cases were not pressed`);
  assert.equal(seen.filter(entry => entry.meta && !entry.ctrl).length, 4, `${where}: command z did not arrive four times`);
  assert.equal(seen.filter(entry => entry.ctrl && !entry.meta).length, 4, `${where}: control z did not arrive four times`);
  assert.deepEqual(seen.filter(entry => entry.ctrl && entry.prevented), [],
    `${where}: something canceled a chord no editor on this keyboard binds`);
}

function assertLeftToTheEditor(seen: SharedShortcutsUndoKey[], where: string) {
  assert.equal(seen.length, 8, `${where}: an undo chord never reached the end of the page's own handling`);
  assert.deepEqual(seen.filter(entry => entry.prevented), [], `${where}: the page canceled an undo chord`);
  assert.deepEqual([...new Set(seen.map(entry => entry.key))].sort(), ["Z", "z"], `${where}: both cases were not pressed`);
  assert.equal(seen.filter(entry => entry.meta && !entry.ctrl).length, 4, `${where}: command z did not arrive four times`);
  assert.equal(seen.filter(entry => entry.ctrl && !entry.meta).length, 4, `${where}: control z did not arrive four times`);
}

// the field's own undo, run the way a browser menu runs it, since a driven
// browser is handed the chord without the system edit command behind it. A page
// that broke editing undo cannot pass this by merely ignoring the keys.
async function editorUndoRedo(page: import("puppeteer-core").Page, selector: string) {
  const read = () => page.$eval(selector, el => (el.value === undefined ? el.textContent : el.value));
  await page.focus(selector);
  const before = await read();
  // a row wearing its editor answers the chord itself; a plain field is handed
  // the chord without the system edit command behind it, so its own undo is
  // run the way a browser menu runs it
  await chord(page, "z", "Meta");
  let undone = await read();
  if (undone === before) {
    await page.evaluate(() => document.execCommand("undo"));
    undone = await read();
  }
  await chord(page, "z", "Meta", "Shift");
  let redone = await read();
  if (redone === undone) {
    await page.evaluate(() => document.execCommand("redo"));
    redone = await read();
  }
  // the two chords above are this helper's own and are no part of the record
  // the chord assertions read
  await page.evaluate(() => {
    if (window.__undoKeys) window.__undoKeys.splice(0);
    if (window.__undoKeysBeyond) window.__undoKeysBeyond.splice(0);
  });
  return { before, undone, redone };
}

function assertUndoStackIntact(stack: { before: string; undone: string; redone: string }, where: string) {
  assert.ok(stack.before.length > 0, `${where}: nothing was typed to undo`);
  assert.ok(stack.undone.length < stack.before.length, `${where}: the field's own undo took nothing back`);
  assert.ok(stack.before.startsWith(stack.undone), `${where}: the field's undo changed words it had not typed`);
  assert.equal(stack.redone, stack.before, `${where}: the field's redo did not put the words back`);
}

// the cards the list is showing, in the order it shows them, which is the order
// the walking keys have to keep. the sheet draws all three sections at once, so
// the shown cards are the current section's pane. the phone draws its list only
// while the drawer is on show, so the drawer is opened for the reading and shut
function listOrder(page: import("puppeteer-core").Page) {
  return page.evaluate(() => {
    const opened = typeof openDrawer === "function" && typeof drawerOpen === "function" && !drawerOpen();
    if (opened) openDrawer();
    const sheet = document.getElementById("tiksheet");
    const view = typeof curView === "function" ? curView() : null;
    const scope = sheet && view ? sheet.querySelector('.tikpane[data-view="' + view + '"]') : document.getElementById("tiklist");
    const order = scope ? [...scope.querySelectorAll(".trow")].map(row => row.dataset.id) : [];
    if (opened) closeDrawer();
    return order;
  });
}

function activeElement(page: import("puppeteer-core").Page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    const box = el && el.closest ? el.closest("article.box") : null;
    return { tag: el ? el.tagName : null, box: box ? box.id.replace(/^box-/, "") : null };
  });
}

// The card's typing row answers to two shapes: the plain textarea, and the
// editor the typed-formatting setting puts in its place. Both are the row, so
// what the walking keys are asked is whether the caret is in a row and which
// card's row it is, not which element the row happens to be made of.
function activeRow(page: import("puppeteer-core").Page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    const box = el && el.closest ? el.closest("article.box") : null;
    const row = !!el && (el.tagName === "TEXTAREA"
      ? !el.classList.contains("cfmirror")
      : !!(el.closest && el.closest(".cffield")));
    return { row, box: box ? box.id.replace(/^box-/, "") : null };
  });
}

async function selectDesktop(page: import("puppeteer-core").Page, id: string) {
  await page.waitForFunction(cardId => !!els[cardId], { timeout: 5000 }, id);
  await page.evaluate(cardId => select(cardId), id);
  await page.waitForSelector(`#box-${id}.sel`, { timeout: 5000 });
}

function createRequests(page: import("puppeteer-core").Page) {
  const requests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/create") requests.push(request.url());
  });
  return requests;
}

before(async () => {
  fixtureDir = appFolder("facilitator-shortcuts-");
  const logs = path.join(fixtureDir, "logs");
  await mkdir(logs);
  const port = await freePort();
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(patched, source, "test server port was not patched");
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  require('./fixture-auth.cts').copyBridgeFiles(require('node:path').dirname(path.join(fixtureDir, "server.py")));
  for (const name of ["m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "card-markdown.js", "card-tokens.css", "card-logic.js", "compose-format.js", "index.html", "page.html", "cm-markdown.js"]) {
    await copyFile(path.join(ROOT, name), path.join(fixtureDir, name));
  }
  try {
    await copyFile(path.join(ROOT, "card-report.js"), path.join(fixtureDir, "card-report.js"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await mkdir(path.join(fixtureDir, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets"))) {
    await copyFile(path.join(ROOT, "assets", name), path.join(fixtureDir, "assets", name));
  }
  // the board's own default is off; the shortcut checks run through the editor, so it is on
  await writeFile(path.join(dataOf(fixtureDir), "run.config.json"), JSON.stringify({ compose_format_default: true }));
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "phone shortcuts test",
    items: [
      { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator", context: "Drop meta thoughts here." },
      { id: "1.1", bucket: "now", title: "A pastureland card", project: "pastureland", context: "Its own lane." },
    ],
  }));

  origin = `http://127.0.0.1:${port}`;
  child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: {
      ...process.env,
      FACILITATOR_TEST_PORT: String(port),
      FACILITATOR_LOG_DIR: logs,
    },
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

  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--disable-background-networking", "--no-first-run"],
  });
});

after(async () => {
  if (browser) await browser.close();
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
  if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
});

test("control shift left and right walk the cards the list shows, and the caret goes with them", async () => {
  await clearLane();
  const ids = [];
  for (const name of ["First on the walk", "Second on the walk", "Third on the walk"]) {
    const id = await create(name);
    await api(`/reply?box=${id}`, "A reply to answer.");
    ids.push(id);
  }
  const { page, problems } = await openPhone(`/m?box=${ids[0]}`);
  try {
    await page.waitForSelector(`#box-${ids[0]}.sel`, { timeout: 5000 });
    const order = await listOrder(page);
    assert.deepEqual([...order].sort(), [...ids].sort(), "the list is not the three cards of this test");
    let at = order.indexOf(ids[0]);
    for (let step = 1; step <= order.length; step++) {
      await chord(page, "ArrowRight", "Control", "Shift");
      at = (at + 1) % order.length;
      assert.equal(await shownId(page), order[at], `step ${step} did not land on the next card in the list`);
    }
    assert.equal(await shownId(page), ids[0], "the walk did not come back round to where it started");
    await chord(page, "ArrowLeft", "Control", "Shift");
    assert.equal(await shownId(page), order[(at + order.length - 1) % order.length], "the other way did not step back");
    await chord(page, "ArrowRight", "Control", "Shift");
    assert.equal(await shownId(page), ids[0]);

    // the caret in a row goes with the selection, so a message can be carried
    // on in the next card without reaching for the screen
    await page.focus(SEL);
    assert.equal((await activeRow(page)).row, true);
    await chord(page, "ArrowRight", "Control", "Shift");
    const landed = await shownId(page);
    assert.deepEqual(await activeRow(page), { row: true, box: landed },
      "the caret did not land in the row of the card walked to");

    // and from anywhere else the selection moves alone: a key that only walks
    // the cards must never raise the phone's own keyboard
    await page.evaluate(() => document.activeElement!.blur());
    await chord(page, "ArrowRight", "Control", "Shift");
    assert.equal((await activeElement(page)).tag, "BODY", "a walk with no caret in a row focused one anyway");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("command shift brackets step no card, in or out of a row, and are left to the browser", async () => {
  await clearLane();
  const ids = [];
  for (const name of ["First on the brackets", "Second on the brackets", "Third on the brackets"]) {
    const id = await create(name);
    await api(`/reply?box=${id}`, "A reply to answer.");
    ids.push(id);
  }
  const { page, problems } = await openPhone(`/m?box=${ids[0]}`);
  try {
    await page.waitForSelector(`#box-${ids[0]}.sel`, { timeout: 5000 });
    await watchKeys(page, ["[", "]", "{", "}"]);
    const before = await cardsLook(page);
    await chord(page, "]", "Meta", "Shift");
    await chord(page, "[", "Meta", "Shift");
    assert.equal(await shownId(page), ids[0], "a command shift bracket moved the card on show");
    await page.focus(SEL);
    await chord(page, "]", "Meta", "Shift");
    await chord(page, "[", "Meta", "Shift");
    assert.deepEqual(await activeRow(page), { row: true, box: ids[0] }, "a command shift bracket moved the caret");
    assert.deepEqual(await cardsLook(page), before, "a command shift bracket changed a card");
    const seen = await keysSeen(page);
    assert.equal(seen.length, 4, "a command shift bracket never reached the end of the page's own handling");
    assert.deepEqual(seen.filter(entry => entry.prevented), [], "the page canceled a command shift bracket");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("control shift up and down step the card's older replies and come back to live", async () => {
  await clearLane();
  const id = await create("Older replies on the phone");
  await api(`/reply?box=${id}`, "First reply.");
  await api(`/reply?box=${id}`, "Second reply, the live one.");
  const { page, problems } = await openPhone(`/m?box=${id}`);
  try {
    await page.waitForSelector(`#box-${id}.sel.hashist`, { timeout: 5000 });
    await chord(page, "ArrowUp", "Control", "Shift");
    await page.waitForFunction(() => document.querySelector("article.box.sel .histpos")!.textContent === "1 of 2", { timeout: 3000 });
    const older = await page.evaluate(() => ({
      text: document.querySelector("article.box.sel .reply")!.textContent,
      dim: document.querySelector("article.box.sel")!.classList.contains("histview"),
    }));
    assert.equal(older.text, "First reply.");
    assert.equal(older.dim, true, "the older reply is not shown as one");
    await chord(page, "ArrowDown", "Control", "Shift");
    await page.waitForFunction(() => document.querySelector("article.box.sel .reply")!.textContent === "Second reply, the live one.", { timeout: 3000 });
    assert.equal(await page.evaluate(() => document.querySelector("article.box.sel")!.classList.contains("histview")), false,
      "the step back toward live left the card in the past");

    // the pair works with the caret in the row, and leaves it there
    await page.focus(SEL);
    await chord(page, "ArrowUp", "Control", "Shift");
    await page.waitForFunction(() => document.querySelector("article.box.sel .histpos")!.textContent === "1 of 2", { timeout: 3000 });
    assert.equal((await activeRow(page)).row, true, "the step took the caret out of the row");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("command and a number jumps to that project, counted along the project list", async () => {
  const { page, problems } = await openPhone("/m");
  try {
    await page.waitForFunction(() => document.querySelectorAll("#projlist .projrow").length >= 2, { timeout: 5000 });
    const bar = await page.evaluate(() => [...document.querySelectorAll("#projlist .projrow")].map(row => row.dataset.project));
    assert.deepEqual(bar, ["facilitator", "pastureland"], "the list is not the two lanes this fixture seeds");
    await chord(page, "2", "Meta");
    await page.waitForFunction(() => activeProject === "pastureland", { timeout: 3000 });
    assert.equal(await page.evaluate(() => document.querySelector("#projlist .projrow.on")!.dataset.project), "pastureland",
      "the list did not check the project the number jumped to");
    await chord(page, "1", "Meta");
    await page.waitForFunction(() => activeProject === "facilitator", { timeout: 3000 });
    // a number past the end of the bar is nobody's tab, and moves nothing
    await chord(page, "9", "Meta");
    await settle(150);
    assert.equal(await page.evaluate(() => activeProject), "facilitator", "a number past the end of the bar moved the tab");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("command t makes a card in the lane on show, with its name ready to be typed", async () => {
  await clearLane();
  const { page, problems } = await openPhone("/m");
  try {
    const created = page.waitForResponse(response => new URL(response.url()).pathname === "/create");
    await chord(page, "t", "Meta");
    const madeId = (await (await created).json()).id;
    await page.waitForFunction(id => document.querySelector<HTMLElement>(`#box-${id}.sel .title`)?.isContentEditable, { timeout: 3000 }, madeId);
    assert.equal((await savedBox(madeId)).project, "facilitator", "the card did not land in the lane on show");
    await page.keyboard.type("Named from the keyboard");
    await page.keyboard.press("Enter");
    await page.waitForFunction(id => lastState?.boxes.find(box => box.id === id)?.title === "Named from the keyboard", { timeout: 3000 }, madeId);
    assert.equal((await savedBox(madeId)).title, "Named from the keyboard");
    // naming ends in the row, which is where the message goes
    assert.deepEqual(await activeRow(page), { row: true, box: madeId },
      "naming the new card did not end with the caret in its row");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

// a card made with command t is the card on show, its name ready, whichever way
// the board's readings and the answer to the create happen to fall in order
test("desktop command t shows the new card at once, with its name ready to be typed", async () => {
  await clearLane();
  const { page, problems } = await openDesktop();
  try {
    const created = page.waitForResponse(response => new URL(response.url()).pathname === "/create");
    await chord(page, "t", "Meta");
    const madeId = (await (await created).json()).id;
    await page.waitForFunction(id => selectedId === id && document.querySelector<HTMLElement>(`#box-${id}.sel .title`)?.isContentEditable,
      { timeout: 3000 }, madeId);
    assert.equal(await shownId(page), madeId, "the new card is not the one on show");
    await page.keyboard.type("Named from the desktop keyboard");
    await page.keyboard.press("Enter");
    await page.waitForFunction(id => lastState?.boxes.find(box => box.id === id)?.title === "Named from the desktop keyboard",
      { timeout: 3000 }, madeId);
    assert.equal((await savedBox(madeId)).title, "Named from the desktop keyboard");
    assert.deepEqual(await activeRow(page), { row: true, box: madeId },
      "naming the new card did not end with the caret in its row");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("desktop command t lands on the new card when a reading draws it before the create answer arrives", async () => {
  await clearLane();
  const { page, problems } = await openDesktop();
  try {
    // the answer to the create is held after the server has made the card, so the
    // board's own next reading finds the card and draws it first
    await page.evaluate(() => {
      const real = window.fetch;
      window.fetch = async (url, init) => {
        const answer = await real(url, init);
        if (String(url).startsWith("/create")) await new Promise(resolve => { window.__answerNow = resolve; });
        return answer;
      };
    });
    const known = await page.evaluate(() => Object.keys(els));
    await chord(page, "t", "Meta");
    await page.waitForFunction(ids => Object.keys(els).some(id => !ids.includes(id)), { timeout: 4000 }, known);
    const madeId = await page.evaluate(ids => Object.keys(els).find(id => !ids.includes(id)), known);
    assert.notEqual(await page.evaluate(() => selectedId), madeId,
      "the card was landed on before the create answer, so this run did not meet the order it is for");
    await page.evaluate(() => window.__answerNow());
    await page.waitForFunction(id => selectedId === id && document.querySelector<HTMLElement>(`#box-${id}.sel .title`)?.isContentEditable,
      { timeout: 3000 }, madeId);
    assert.equal(await shownId(page), madeId, "the new card is not the one on show");
    assert.equal(await page.evaluate(() => localStorage.getItem("focusbox")), null,
      "the wish to land on the new card was left behind");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("desktop command t keeps the new card when a reading asked before it arrives after it", async () => {
  await clearLane();
  const { page, problems } = await openDesktop();
  try {
    // one reading is asked for now and handed to the page only when let go, after
    // the card is made: it is older than the card and knows nothing of it
    await page.evaluate(() => {
      const real = window.fetch;
      let held = false;
      window.fetch = async (url, init) => {
        const answer = await real(url, init);
        if (String(url).startsWith("/state") && !held) {
          held = true;
          await new Promise(resolve => { window.__letGo = resolve; });
        }
        return answer;
      };
      poll();
    });
    const created = page.waitForResponse(response => new URL(response.url()).pathname === "/create");
    await chord(page, "t", "Meta");
    const madeId = (await (await created).json()).id;
    await page.waitForFunction(id => selectedId === id && document.querySelector<HTMLElement>(`#box-${id}.sel .title`)?.isContentEditable,
      { timeout: 3000 }, madeId);
    await page.evaluate(() => window.__letGo());
    await settle(600);
    assert.deepEqual(
      await page.evaluate(id => ({ drawn: !!els[id], selected: selectedId === id, naming: !!els[id]?.titleEl.isContentEditable }), madeId),
      { drawn: true, selected: true, naming: true },
      "an older reading took the new card away once it had landed");
    assert.equal(await shownId(page), madeId, "the new card is no longer the one on show");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("a card with no name shows a name to click, and its title can be typed into", async () => {
  await clearLane();
  const madeId = await create("");
  const { page, problems } = await openDesktop();
  try {
    await page.waitForFunction(id => !!els[id], { timeout: 5000 }, madeId);
    await page.click(`#tiklist .trow[data-id="${madeId}"]`);
    await page.waitForSelector(`#box-${madeId}.sel`, { timeout: 3000 });
    const title = await page.evaluate(id => {
      const el = els[id].titleEl;
      return { height: el.getBoundingClientRect().height, placeholder: getComputedStyle(el, "::before").content, naming: el.isContentEditable };
    }, madeId);
    assert.ok(title.height > 10, "a card with no name has no title line to click");
    assert.equal(title.placeholder, '"Card Name"', "a card with no name does not say where its name goes");
    assert.equal(title.naming, false, "a card picked by hand started out renaming");
    await page.click(`#box-${madeId}.sel .title`);
    await page.waitForFunction(id => els[id].titleEl.isContentEditable && document.activeElement === els[id].titleEl,
      { timeout: 3000 }, madeId);
    await page.keyboard.type("Named by a click");
    await page.keyboard.press("Enter");
    await page.waitForFunction(id => lastState?.boxes.find(box => box.id === id)?.title === "Named by a click",
      { timeout: 3000 }, madeId);
    assert.equal((await savedBox(madeId)).title, "Named by a click");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

const PASTED_LINE = "Tidy up: Clean up setup, upgrade and removal so your saved settings stay put.";
const PASTED_MARKUP = "<meta charset='utf-8'><span style=\"color: rgb(20, 20, 20); font-family: Georgia, serif; font-size: 13px; font-style: italic; background-color: rgb(255, 255, 200);\">"
  + PASTED_LINE + "</span>";

// a real paste; the clipboard may be the machine's, so what was on it is put back
async function pasteFromClipboard(page: import("puppeteer-core").Page, parts: Record<string, string>) {
  await browser.defaultBrowserContext().overridePermissions(origin,
    ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
  const held = await page.evaluate(async () => {
    const kept = [];
    try {
      for (const item of await navigator.clipboard.read()) {
        const texts: Record<string, string> = {};
        for (const type of item.types) if (type.startsWith("text/")) texts[type] = await (await item.getType(type)).text();
        if (Object.keys(texts).length) kept.push(texts);
      }
    } catch (error) {}
    return kept;
  });
  const put: (items: Record<string, string>[]) => Promise<void> = items => page.evaluate(async list => {
    await navigator.clipboard.write(list.map(texts => new ClipboardItem(
      Object.fromEntries(Object.entries(texts).map(([type, text]) => [type, new Blob([text], { type })])))));
  }, items);
  try {
    await put([parts]);
    await page.keyboard.down("Meta");
    await page.keyboard.down("KeyV", { commands: ["Paste"] });
    await page.keyboard.up("KeyV");
    await page.keyboard.up("Meta");
    await settle(300);
  } finally {
    if (held.length) await put(held);
  }
}

// the words before the title's caret, and whether the board's caret bar stands on the last letter
function titleCaret(page: import("puppeteer-core").Page, id: string) {
  return page.evaluate(cardId => {
    const title = els[cardId].titleEl;
    const selection = getSelection()!;
    const range = selection.rangeCount ? selection.getRangeAt(0) : null;
    if (!range || !range.collapsed || !title.contains(range.startContainer)) return { inTitle: false };
    const before = document.createRange();
    before.selectNodeContents(title);
    before.setEnd(range.startContainer, range.startOffset);
    let last = null;
    const walk = document.createTreeWalker(title, NodeFilter.SHOW_TEXT) as SharedShortcutsTextWalker;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) if (/\S/.test(node.data)) last = node;
    let letter = null;
    if (last) {
      let end = last.data.length;
      while (end > 0 && /\s/.test(last.data[end - 1])) end--;
      const glyph = document.createRange();
      glyph.setStart(last, end - 1);
      glyph.setEnd(last, end);
      letter = glyph.getBoundingClientRect();
    }
    const bar = document.getElementById("fatcaret")!;
    const drawn = bar.getBoundingClientRect();
    return {
      inTitle: true,
      wordsBefore: before.toString(),
      drawn: bar.classList.contains("on"),
      onLastLetter: !!letter && Math.abs(drawn.left - letter.right) < 3 &&
        drawn.top > letter.top - 4 && drawn.bottom < letter.bottom + 4,
    };
  }, id);
}

function titleLook(page: import("puppeteer-core").Page, id: string) {
  return page.evaluate(cardId => {
    const title = els[cardId].titleEl;
    const style = getComputedStyle(title);
    return {
      words: title.textContent,
      pieces: title.childNodes.length,
      markup: title.children.length,
      look: [style.fontFamily, style.fontSize, style.fontWeight, style.fontStyle, style.color, style.backgroundColor].join("|"),
    };
  }, id);
}

async function assertCaretAfter(page: import("puppeteer-core").Page, id: string, words: string, where: string) {
  const caret = await titleCaret(page, id);
  assert.equal(caret.inTitle, true, `${where}: the caret is not in the title`);
  assert.equal(caret.wordsBefore, words, `${where}: the caret is not after the last pasted letter`);
  assert.equal(caret.drawn, true, `${where}: the board draws no caret`);
  assert.equal(caret.onLastLetter, true, `${where}: the caret is drawn away from the last letter`);
}

// a copied line ends in a break, and a page copied from brings its own font
test("a line pasted into a new card's title is plain, and the caret and typing carry on after it", async () => {
  await clearLane();
  const cases: { name: string; click: boolean; typed: string; parts: Record<string, string> }[] = [
    { name: "a copied line with its markup", click: false, typed: "", parts: { "text/html": PASTED_MARKUP + "<br>", "text/plain": PASTED_LINE + "\n" } },
    { name: "a copied line after a click into the title", click: true, typed: "", parts: { "text/plain": PASTED_LINE + "\n" } },
    { name: "plain words with no break", click: true, typed: "", parts: { "text/plain": PASTED_LINE } },
    { name: "a copied line after some typing", click: true, typed: "A ", parts: { "text/html": PASTED_MARKUP, "text/plain": PASTED_LINE + "\n" } },
  ];
  for (const c of cases) {
    const { page, problems } = await openDesktop();
    try {
      const created = page.waitForResponse(response => new URL(response.url()).pathname === "/create");
      await chord(page, "t", "Meta");
      const madeId = (await (await created).json()).id;
      await page.waitForFunction(id => selectedId === id && document.querySelector<HTMLElement>(`#box-${id}.sel .title`)?.isContentEditable,
        { timeout: 3000 }, madeId);
      if (c.click) await page.click(`#box-${madeId}.sel .title`);
      if (c.typed) await page.keyboard.type(c.typed);
      const plain = await titleLook(page, madeId);
      await pasteFromClipboard(page, c.parts);
      const words = c.typed + PASTED_LINE;
      const pasted = await titleLook(page, madeId);
      assert.equal(pasted.words, words, `${c.name}: the title is not the pasted line alone`);
      assert.equal(pasted.markup, 0, `${c.name}: the paste brought markup into the title`);
      assert.equal(pasted.pieces, 1, `${c.name}: the paste split the title into pieces`);
      assert.equal(pasted.look, plain.look, `${c.name}: the pasted words are not in the title's own font`);
      await assertCaretAfter(page, madeId, words, `${c.name}, after the paste`);
      await settle(3200);   // the board's readings come in twice inside this
      await assertCaretAfter(page, madeId, words, `${c.name}, after the board's readings`);
      await page.keyboard.type("!");
      await settle(120);
      await assertCaretAfter(page, madeId, words + "!", `${c.name}, after typing`);
      await page.keyboard.press("Enter");
      await page.waitForFunction((id, title) => lastState?.boxes.find(box => box.id === id)?.title === title,
        { timeout: 3000 }, madeId, words + "!");
      assert.equal((await savedBox(madeId)).title, words + "!", `${c.name}: the saved title is not the pasted line`);
      const row = await page.evaluate(id => document.querySelector(`#tiklist .trow[data-id="${id}"]`)?.textContent || "", madeId);
      assert.ok(row.includes(words + "!"), `${c.name}: the list row does not show the pasted title`);
      assert.deepEqual(problems, []);
    } finally {
      await page.close();
    }
  }
});

test("a line pasted into a named title goes in at the caret, and clicking away saves it", async () => {
  await clearLane();
  const madeId = await create("A");
  const { page, problems } = await openDesktop();
  try {
    await selectDesktop(page, madeId);
    await page.click(`#box-${madeId}.sel .title`);
    await page.waitForFunction(id => els[id].titleEl.isContentEditable && document.activeElement === els[id].titleEl,
      { timeout: 3000 }, madeId);
    await page.keyboard.press("End");
    await page.keyboard.type(" ");
    await pasteFromClipboard(page, { "text/html": PASTED_MARKUP, "text/plain": PASTED_LINE + "\n" });
    const words = "A " + PASTED_LINE;
    const pasted = await titleLook(page, madeId);
    assert.equal(pasted.words, words, "the title is not the old name and the pasted line");
    assert.equal(pasted.markup, 0, "the paste brought markup into the title");
    await assertCaretAfter(page, madeId, words, "named title, after the paste");
    await page.mouse.click(DESKTOP.width - 10, DESKTOP.height / 2);
    await page.waitForFunction((id, title) => lastState?.boxes.find(box => box.id === id)?.title === title,
      { timeout: 3000 }, madeId, words);
    assert.equal((await savedBox(madeId)).title, words);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("escape puts the caret out of the row and leaves the words in it", async () => {
  await clearLane();
  const id = await create("Escape on the phone");
  await api(`/reply?box=${id}`, "A reply to answer.");
  const { page, problems } = await openPhone(`/m?box=${id}`);
  try {
    await page.waitForSelector(`#box-${id}.sel`, { timeout: 5000 });
    await page.focus(SEL);
    await page.keyboard.type("half a thought");
    await page.keyboard.press("Escape");
    await settle(120);
    const after = await page.evaluate(() => ({
      tag: document.activeElement!.tagName,
      text: document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.value,
      sent: document.querySelectorAll("article.box.sel .sentwrap .answmsg").length,
    }));
    assert.equal(after.tag, "BODY", "escape did not let go of the row");
    assert.equal(after.text, "half a thought", "escape lost the words in the row");
    assert.equal(after.sent, 0, "escape sent the words");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("backspace and delete close no card, in the row or out of it", async () => {
  await clearLane();
  const id = await create("Left standing by the keyboard");
  await api(`/reply?box=${id}`, "A reply to answer.");
  const keep = await create("Left standing beside it");
  await api(`/reply?box=${keep}`, "Another reply.");
  const { page, problems } = await openPhone(`/m?box=${id}`);
  const closes: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/close") closes.push(request.url());
  });
  try {
    await page.waitForSelector(`#box-${id}.sel`, { timeout: 5000 });
    await watchKeys(page, ["Backspace", "Delete"]);
    // with the caret in the row the key is the row's, as it always was
    await page.focus(SEL);
    await page.keyboard.type("ab");
    await page.keyboard.press("Backspace");
    await settle(200);
    assert.equal(await page.evaluate(() => document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.value), "a",
      "the key in the row did not rub out a letter");
    assert.equal((await savedBox(id)).done, false, "a backspace in the row closed the card");
    // the row edits its own text and may cancel the key for that, which is its
    // business; what is asked below is what the page does with the key out of it
    await keysSeen(page);

    await page.evaluate(() => {
      const row = document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!;
      row.value = "";
      row.blur();
    });
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Delete");
    await settle(400);
    assert.equal((await savedBox(id)).done, false, "a key out of the row closed the card");
    assert.equal(await shownId(page), id, "a key out of the row moved the screen off the card");

    await chord(page, "2", "Meta");
    await page.waitForFunction(() => activeProject === "pastureland", { timeout: 3000 });
    await page.evaluate(() => {
      openDrawer();
      [...document.querySelectorAll<HTMLElement>("#tiklist .trow")].find(row => row.dataset.id === "1.1")!.click();
    });
    await settle(150);
    assert.equal(await shownId(page), "1.1");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Delete");
    await settle(400);
    assert.equal((await savedBox("1.1")).done, false, "a key closed a card the cross is not on");
    assert.deepEqual(closes, [], "a backspace or delete asked the board to close a card");
    const seen = await keysSeen(page);
    assert.equal(seen.length, 4, "a key never reached the end of the page's own handling");
    assert.deepEqual(seen.filter(entry => entry.prevented), [], "the page canceled a backspace or delete");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

for (const surface of ["phone", "desktop"]) {
  test(`${surface} Control+L and Control+N move no card, and the letters stay in the fields`, async () => {
    await clearLane();
    const id = await create(`${surface} destination keys`);
    await api(`/reply?box=${id}`, "A reply to answer.");
    const neighbour = await create(`${surface} key repeat neighbour`);
    await api(`/reply?box=${neighbour}`, "A second reply.");
    const { page, problems } = surface === "phone"
      ? await openPhone(`/m?box=${id}`) : await openDesktop();
    const requests = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/park" || url.pathname === "/done") requests.push(url);
    });
    try {
      if (surface === "desktop") await selectDesktop(page, id);
      else await page.waitForSelector(`#box-${id}.sel`, { timeout: 5000 });
      await page.focus(SEL);
      await page.keyboard.type("snl");
      await chord(page, "n", "Control");
      await chord(page, "l", "Control");
      assert.equal(await page.$eval(SEL, field => field.value), "snl",
        "the composer did not receive the letters");
      assert.equal(requests.length, 0, "typing in the composer changed card state");
      await page.evaluate(cardId => editTitle(cardId), id);
      await page.keyboard.type("snl");
      await chord(page, "n", "Control");
      await chord(page, "l", "Control");
      assert.equal(await page.evaluate(cardId => els[cardId].titleEl.textContent, id), "snl",
        "the title did not receive the letters");
      assert.equal(requests.length, 0, "typing in the title changed card state");
      await page.evaluate(() => document.activeElement!.blur());
      // the old plain letters are no command now
      for (const key of ["s", "n", "l", "S", "N", "L"] as const) await page.keyboard.press(key);
      await settle(120);
      assert.equal(requests.length, 0, "a plain letter changed card state");
      await page.evaluate(() => {
        for (const options of [
          { key: "l", ctrlKey: true, metaKey: true }, { key: "n", ctrlKey: true, metaKey: true },
          { key: "l", ctrlKey: true, shiftKey: true }, { key: "n", ctrlKey: true, altKey: true },
          { key: "l", ctrlKey: true, isComposing: true }, { key: "n", ctrlKey: true, isComposing: true },
          { key: "l", ctrlKey: true, repeat: true }, { key: "n", ctrlKey: true, repeat: true },
          { key: "s", ctrlKey: true }, { key: "s", ctrlKey: true, shiftKey: true },
        // a key press lands on an element, never on the window itself
        ]) document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...options }));
      });
      assert.equal(requests.length, 0, "a modified, composing or scroll key changed card state");

      // with the card selected and no caret anywhere, in each section it can be
      // in, the chords ask the board for nothing, leave the card where it is, and
      // reach the end of the page's handling uncanceled for the browser to use
      await watchKeys(page, ["l", "n"]);
      for (const [section, put] of [
        ["Doing", async () => {}],
        ["Deferred", () => api(`/park?box=${id}&v=1`)],
        ["Done", () => api(`/done?box=${id}&v=1`)],
      ] as const) {
        await put();
        await page.evaluate(() => poll());
        await settle(250);
        await page.evaluate(cardId => select(cardId), id);
        await page.evaluate(() => document.activeElement!.blur());
        assert.equal(await page.evaluate(() => selectedId), id, `the ${section} card was not the selected one`);
        const before = await savedBox(id);
        await chord(page, "l", "Control");
        await chord(page, "n", "Control");
        await settle(200);
        const after = await savedBox(id);
        assert.deepEqual([after.parked, after.done], [before.parked, before.done],
          `a Control chord moved a ${section} card`);
        assert.equal(await page.evaluate(() => selectedId), id, `a Control chord hopped off the ${section} card`);
      }
      assert.equal(requests.length, 0, "Control+L or Control+N asked the board to move a card");
      assert.equal((await savedBox(neighbour)).parked, false, "a Control chord moved the neighbouring card");
      const seen = await keysSeen(page);
      assert.equal(seen.length, 6, "a Control chord never reached the end of the page's own handling");
      assert.deepEqual(seen.filter(entry => entry.prevented), [], "the page canceled Control+L or Control+N");
      assert.deepEqual(problems, []);
    } finally {
      await page.close();
    }
  });
}

for (const { surface, route } of [
  { surface: "phone", route: "/m" },
  { surface: "desktop", route: "/" },
  { surface: "document page", route: "/page" },
]) {
  test(`${surface} Snooze button shows another Doing card`, async () => {
    await clearLane();
    const deferred = await create(`${surface} button to defer`);
    const next = await create(`${surface} button to show`);
    const { page, problems } = route === "/m"
      ? await openPhone(`${route}?box=${deferred}`) : await openDesktop(route);
    try {
      if (route !== "/m") await selectDesktop(page, deferred);
      else await page.waitForSelector(`#box-${deferred}.sel`, { timeout: 5000 });
      const response = page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === "/park" && url.searchParams.get("box") === deferred &&
          url.searchParams.get("v") === "1";
      });
      await page.evaluate(id => document.getElementById("box-" + id)!.querySelector<HTMLElement>(".arcbtn")!.click(), deferred);
      assert.equal((await response).status(), 200);
      await page.waitForFunction(id => selectedId === id, { timeout: 5000 }, next);
      assert.equal(await shownId(page), next);
      assert.equal((await savedBox(deferred)).parked, true);
      assert.equal(await page.evaluate(() => activeProject), "facilitator");

      // Opening the Deferred list is a deliberate selection, and the sun may
      // reverse the park in place. the document page never shows its cards and
      // keeps its moon's old toggle
      await page.evaluate(id => {
        document.getElementById("tv-deferred")!.click();
        select(id);
      }, deferred);
      await settle(100);
      assert.equal(await shownId(page), deferred);
      await page.evaluate(({ id, wake }) => document.getElementById("box-" + id)!.querySelector<HTMLElement>(wake)!.click(),
        { id: deferred, wake: route === "/page" ? ".arcbtn" : ".sunbtn" });
      await page.waitForFunction(id => !els[id].box.classList.contains("parked"), { timeout: 5000 }, deferred);
      assert.equal(await shownId(page), deferred);
      assert.equal((await savedBox(deferred)).parked, false);
      assert.deepEqual(problems, []);
    } finally {
      await page.close();
    }
  });
}

test("Snooze uses Done's empty-Doing fallback and keeps project selection local", async () => {
  await clearLane();
  const last = await create("Last Doing card");
  const { page, problems } = await openDesktop();
  try {
    await selectDesktop(page, last);
    const atTap = await page.evaluate(id => {
      document.getElementById("box-" + id)!.querySelector<HTMLElement>(".arcbtn")!.click();
      return selectedId;
    }, last);
    assert.equal(atTap, null, "the last Doing card did not use Done's deselection fallback");
    await page.waitForFunction(id => els[id].box.classList.contains("parked"), { timeout: 5000 }, last);
    assert.equal((await savedBox(last)).parked, true);
    await settle(350);
    assert.notEqual(await shownId(page), last, "the only Doing card returned after Snooze settled");

    const pair = await create("A Doing card after the empty lane");
    await page.evaluate(() => poll());
    await selectDesktop(page, pair);
    await page.evaluate(() => setTab("pastureland"));
    assert.equal(await page.evaluate(() => activeProject), "pastureland");
    await page.evaluate(() => setTab("facilitator"));
    assert.equal(await shownId(page), pair, "the snoozed card replaced this lane's remembered Doing selection");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("phone Snooze clears the last Doing card from the screen", async () => {
  await clearLane();
  const last = await create("Phone last Doing card");
  const { page, problems } = await openPhone(`/m?box=${last}`);
  try {
    await page.waitForSelector(`#box-${last}.sel`, { timeout: 5000 });
    const atTap = await page.evaluate(id => {
      document.getElementById("box-" + id)!.querySelector<HTMLElement>(".arcbtn")!.click();
      return selectedId;
    }, last);
    assert.equal(atTap, null);
    assert.equal((await savedBox(last)).parked, true);
    await settle(350);
    assert.notEqual(await shownId(page), last);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("letters and destination keys stay in the desktop file navigator", async () => {
  await clearLane();
  const id = await create("file navigator destination keys");
  const { page, problems } = await openDesktop();
  const flags: string[] = [];
  page.on("request", request => {
    const route = new URL(request.url()).pathname;
    if (route === "/park" || route === "/done") flags.push(route);
  });
  try {
    await selectDesktop(page, id);
    await page.evaluate(async () => {
      fileNavMounts(["unused", "facilitator"]);
      fileNavBoxes();
      const host = fileNavBuild(FILENAV_MOUNTS.facilitator);
      if (!host || !await fileNavBundle()) throw new Error("file navigator editor could not mount");
      fileNavFor = "facilitator";
      fileNavOpen = { lane: fileNavFor, root: "fixture-internal", rel: "fixture.md", mtime: "1" };
      fileNavClean = "editor text";
      fileNavMount(host, fileNavClean, false);
      host.classList.add("editing");
    });
    await page.click("#magic4 .cm-content");
    await page.keyboard.type("snl");
    await chord(page, "n", "Control");
    await chord(page, "l", "Control");
    assert.equal(await page.evaluate(() => fileNavView.state.sliceDoc()), "editor textsnl");
    assert.deepEqual(flags, [], "typing in the file navigator changed card state");
    const state = await savedBox(id);
    assert.equal(state.done, false);
    assert.equal(state.parked, false);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

// where the phone's old return-to-the-last-card fired: the send has just moved
// the screen on, which is exactly when the chord used to walk back
test("after the phone send's move, command z and control z move no card and stay the row's", async () => {
  await clearLane();
  const from = await create("Sent from here");
  await api(`/reply?box=${from}`, "A reply to answer.");
  const waiting = await create("Waiting on the reader");
  await api(`/reply?box=${waiting}`, "Another reply, still waiting.");
  const { page, problems } = await openPhone(`/m?box=${from}`);
  try {
    await page.waitForSelector(`#box-${from}.sel`, { timeout: 5000 });
    await page.focus(SEL);
    await page.keyboard.type("A message typed on a keyboard");
    const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    assert.equal((await sent).status(), 200);
    await page.waitForFunction(id => document.querySelector("article.box.sel")?.id === "box-" + id, { timeout: 3000 }, waiting);

    await watchUndoKeys(page);
    await page.focus(SEL);
    await page.keyboard.type("half a thought, unsent");
    assertLeftToTheField(await pressUndoChords(page), "the phone row");
    assert.equal(await shownId(page), waiting, "an undo chord walked back to the card the send's move left");
    // the row's own undo and redo, on words typed after the chords above, since
    // a row that answers them has already taken those words back and forth
    await page.$eval(SEL, field => { field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.focus(SEL);
    await page.keyboard.type("half a thought, unsent");
    assertUndoStackIntact(await editorUndoRedo(page, SEL), "the phone row");
    assert.equal(await page.$eval(SEL, field => field.value), "half a thought, unsent",
      "the row's redo did not leave the words it started with");

    // with the caret out of the row it is still nobody's card command
    await page.evaluate(() => document.activeElement!.blur());
    assertLeftToTheEditor(await pressUndoChords(page), "the phone with no caret in a row");
    assert.equal(await shownId(page), waiting, "an undo chord walked the cards with no caret in a row");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("enter sends and shift enter makes a line, and the return key still makes a line under the on-screen keyboard", async () => {
  await clearLane();
  const id = await create("The composer on a keyboard");
  await api(`/reply?box=${id}`, "A reply to answer.");
  const waiting = await create("Waiting after one Enter");
  await api(`/reply?box=${waiting}`, "A second reply to leave waiting.");
  const { page, problems } = await openPhone(`/m?box=${id}`);
  const sends: number[] = [];
  page.on("response", response => { if (new URL(response.url()).pathname === "/send") sends.push(response.status()); });
  try {
    await page.waitForSelector(`#box-${id}.sel`, { timeout: 5000 });
    await page.focus(SEL);
    const composing = await page.$eval(SEL, field => {
      const event = new KeyboardEvent("keydown", {
        key: "Enter", isComposing: true, bubbles: true, cancelable: true,
      });
      field.dispatchEvent(event);
      return event.defaultPrevented;
    });
    assert.equal(composing, false, "an IME composition Enter was claimed by send");
    assert.deepEqual(sends, []);
    await page.keyboard.type("first line");
    await chord(page, "Enter", "Shift");
    await page.keyboard.type("second line");
    await settle(150);
    assert.equal(await page.evaluate(() => document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.value), "first line\nsecond line",
      "shift and return did not make a new line");
    assert.deepEqual(sends, [], "shift and return sent the message");

    const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
    await page.keyboard.press("Enter");
    assert.equal((await sent).status(), 200);
    await settle(800);
    assert.deepEqual((await savedBox(id)).pendingTexts, ["first line\nsecond line"], "the return key did not send both lines");
    assert.equal(await page.evaluate(() => document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.value), "",
      "the send did not empty the row");
    assert.equal(await shownId(page), id, "one Enter moved away from the sent card");

    // the on-screen keyboard up, played by the window shrinking with it: the
    // return key is a finger's return again, and sends nothing
    await page.focus(SEL);
    await page.setViewport({ ...PHONE, height: PHONE.height - KEYBOARD });
    await page.waitForFunction(() => document.body.classList.contains("kb"), { timeout: 3000 });
    await page.keyboard.type("by thumb");
    await page.keyboard.press("Enter");
    await page.keyboard.type("a second line");
    await settle(250);
    assert.equal(await page.evaluate(() => document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.value), "by thumb\na second line",
      "the return key did not make a line while the on-screen keyboard was up");
    assert.equal(sends.length, 1, "the return key sent while the on-screen keyboard was up");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("phone double Enter waits for delivery, rejects held repeats, and cancels on typing or refusal", async () => {
  await clearLane();
  const from = await create("Phone double Enter source");
  await api(`/reply?box=${from}`, "A reply to answer.");
  const waiting = await create("Phone double Enter destination");
  await api(`/reply?box=${waiting}`, "Another reply waiting.");
  const { page, problems } = await openPhone(`/m?box=${from}`);
  try {
    await page.waitForSelector(`#box-${from}.sel`, { timeout: 5000 });
    await page.evaluate(() => {
      clearTimeout(pollTimer); pollTimer = null;
      window.__nativeFetch = window.fetch;
      window.__sendReplies = [];
      window.__enterRepeats = [];
      document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.addEventListener("keydown", event => {
        if (event.key === "Enter") window.__enterRepeats.push(event.repeat);
      });
      window.fetch = (...args) => {
        if (!new URL(String(args[0]), location.href).pathname.endsWith("/send")) return window.__nativeFetch(...args);
        return new Promise(resolve => window.__sendReplies.push((status = 200) => resolve(new Response(
          JSON.stringify(status === 200 ? { ok: true, rev: lastRev } : { error: "fabricated refusal" }),
          { status, headers: { "Content-Type": "application/json" } }))));
      };
    });

    await page.focus(SEL);
    await page.keyboard.type("held Enter sends once");
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    assert.deepEqual(await page.evaluate(() => __enterRepeats.slice(-2)), [false, true],
      "the browser did not deliver the held key as a repeated keydown");
    assert.equal(await page.evaluate(() => localSends(selectedId)[0].advance), false,
      "a held Enter requested a card move");
    await page.evaluate(() => window.__sendReplies.shift()());
    await page.waitForFunction(() => ops.filter(op => op.kind === "send").length === 0);
    await settle(800);
    assert.equal(await shownId(page), from, "a held Enter moved after delivery");

    await page.focus(SEL);
    await page.keyboard.type("double Enter moves later");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sendReplies.length === 1 && localSends(selectedId)[0]?.advance);
    assert.equal(await shownId(page), from, "the second Enter moved before delivery confirmation");
    await page.evaluate(() => window.__sendReplies.shift()());
    await page.waitForFunction(id => selectedId === id, { timeout: 3000 }, waiting);

    await page.evaluate(id => select(id), from);
    await page.focus(SEL);
    await page.keyboard.type("typing cancels the move");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("draft after the request");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    assert.equal(await page.evaluate(() => localSends(selectedId)[0].advance), false,
      "typing did not cancel the pending move");
    await page.evaluate(() => window.__sendReplies.shift()());
    await page.waitForFunction(() => ops.filter(op => op.kind === "send").length === 0);
    await settle(80);
    assert.equal(await shownId(page), from);
    assert.equal(await page.$eval(SEL, field => field.value), "draft after the request");

    await page.$eval(SEL, field => { field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.keyboard.type("view change cancels the move");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sendReplies.length === 1 && localSends(selectedId)[0]?.advance);
    await page.evaluate(() => setView("deferred"));
    assert.equal(await page.evaluate(id => localSends(id)[0].advance, from), false,
      "changing the phone view did not cancel the pending move");
    await page.evaluate(() => window.__sendReplies.shift()());
    await page.waitForFunction(() => ops.filter(op => op.kind === "send").length === 0);
    await settle(80);
    assert.equal(await shownId(page), from);
    await page.evaluate(() => setView("todo"));

    await page.keyboard.type("refused double Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sendReplies.length === 1 && localSends(selectedId)[0]?.advance);
    await page.evaluate(() => window.__sendReplies.shift()(400));
    await page.waitForFunction(id => localSends(id).some(op => op.state === "failed"), { timeout: 3000 }, from);
    assert.equal(await shownId(page), from, "a refused send moved away from its failure");
    assert.deepEqual(await page.evaluate(id => {
      const row = els[id].sent.querySelector(".answmsg[data-op]");
      return [!!row.querySelector(".answmark .answretry"), row.innerText.trim()];
    }, from), [true, "refused double Enter"], "a refused send did not stay in the row with its mark and no words");
    assert.deepEqual(problems.filter(problem => !/status of 400 \(Bad Request\)/.test(problem)), []);
  } finally {
    await page.close();
  }
});

test("phone send arrow sends once, preserves focus, and moves only on a quick second tap", async () => {
  await clearLane();
  const from = await create("Phone arrow source");
  await api(`/reply?box=${from}`, "A reply to answer.");
  const waiting = await create("Phone arrow destination");
  await api(`/reply?box=${waiting}`, "Another reply waiting.");
  const { page, problems } = await openPhone(`/m?box=${from}`);
  try {
    await page.waitForSelector(`#box-${from}.sel`, { timeout: 5000 });
    await page.evaluate(() => {
      clearTimeout(pollTimer); pollTimer = null;
      window.__nativeFetch = window.fetch;
      window.__sendReplies = [];
      window.fetch = (...args) => {
        if (!new URL(String(args[0]), location.href).pathname.endsWith("/send")) return window.__nativeFetch(...args);
        return new Promise(resolve => window.__sendReplies.push((status = 200) => resolve(new Response(
          JSON.stringify(status === 200 ? { ok: true, rev: lastRev } : { error: "refused" }),
          { status, headers: { "Content-Type": "application/json" } }))));
      };
    });
    await page.focus(SEL);
    await page.setViewport({ ...PHONE, height: PHONE.height - KEYBOARD });
    await page.waitForFunction(() => document.body.classList.contains("kb"), { timeout: 3000 });
    await page.keyboard.type("arrow message");
    await settle(500);
    await page.tap("article.box.sel .sendbtn");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    assert.deepEqual(await page.evaluate(() => ({
      text: document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.value,
      shown: document.querySelector("article.box.sel .sendbtn")!.classList.contains("show"),
      focused: ComposeFormat.focused(document.querySelector("article.box.sel textarea")),
      keyboard: document.body.classList.contains("kb"),
      advance: localSends(selectedId)[0].advance,
    })), { text: "", shown: true, focused: true, keyboard: true, advance: false });
    await page.tap("article.box.sel .sendbtn");
    assert.equal(await page.evaluate(() => window.__sendReplies.length), 1);
    assert.equal(await shownId(page), from);
    assert.equal(await page.evaluate(() => localSends(selectedId)[0].advance), true);
    await page.evaluate(() => window.__sendReplies.shift()());
    await page.waitForFunction(id => selectedId === id, { timeout: 3000 }, waiting);
    await page.setViewport(PHONE);
    await settle(500);
    await page.focus(SEL);
    await page.keyboard.type("arrow with closed keyboard");
    await page.evaluate(() => document.activeElement!.blur());
    await page.tap("article.box.sel .sendbtn");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    assert.equal(await page.evaluate(() => ComposeFormat.focused(document.querySelector("article.box.sel textarea"))), false,
      "the arrow opened an unfocused row");
    assert.equal(await page.$eval(SEL, field => field.value), "");
    await page.evaluate(() => window.__sendReplies.shift()());
    await page.waitForFunction(() => ops.filter(op => op.kind === "send").length === 0);
    await settle(800);
    assert.equal(await shownId(page), waiting, "one tap with the keyboard closed moved cards");
    await page.evaluate(id => select(id), from);
    await page.focus(SEL);
    await page.keyboard.type("refused arrow send");
    await page.tap("article.box.sel .sendbtn");
    await page.tap("article.box.sel .sendbtn");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    await page.evaluate(() => window.__sendReplies.shift()(400));
    await page.waitForFunction(id => localSends(id).some(op => op.state === "failed"), { timeout: 3000 }, from);
    assert.equal(await shownId(page), from, "a refused arrow send moved away from its failure");
    const refusedArrow = await page.evaluate(() => ({
      shown: document.querySelector("article.box.sel .sendbtn")!.classList.contains("show"),
      text: document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.value,
      armed: !!phoneArrowAgainFor(selectedId),
    }));
    assert.equal(refusedArrow.armed, false, "a refused send left navigation armed");
    assert.equal(refusedArrow.shown, !!refusedArrow.text.trim(), "the arrow did not match the remaining draft");
    assert.deepEqual(problems.filter(problem => !/status of 400 \(Bad Request\)/.test(problem)), []);
  } finally {
    await page.close();
  }
});

test("desktop double Enter waits for delivery and failed sends restore their text", async () => {
  await clearLane();
  const from = await create("Desktop double Enter source");
  await api(`/reply?box=${from}`, "A reply to answer.");
  const waiting = await create("Desktop double Enter destination");
  await api(`/reply?box=${waiting}`, "Another reply waiting.");
  const { page, problems } = await openDesktop();
  try {
    await selectDesktop(page, from);
    await page.evaluate(() => {
      window.__nativeFetch = window.fetch;
      window.__sendReplies = [];
      window.fetch = (...args) => {
        if (!new URL(String(args[0]), location.href).pathname.endsWith("/send")) return window.__nativeFetch(...args);
        return new Promise(resolve => window.__sendReplies.push((status = 200) => resolve(new Response("", { status }))));
      };
    });
    await page.focus(SEL);
    const composing = await page.$eval(SEL, field => {
      const event = new KeyboardEvent("keydown", {
        key: "Enter", isComposing: true, bubbles: true, cancelable: true,
      });
      field.dispatchEvent(event);
      return event.defaultPrevented;
    });
    assert.equal(composing, false, "desktop claimed an IME composition Enter");
    assert.equal(await page.evaluate(() => window.__sendReplies.length), 0);
    await page.keyboard.type("single Enter stays");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    assert.equal(await page.$eval(SEL, field => field.value), "",
      "the pending desktop send did not leave an empty row for the second Enter");
    await page.evaluate(() => window.__sendReplies.shift()());
    await settle(800);
    assert.equal(await shownId(page), from, "one desktop Enter moved after delivery");

    await page.focus(SEL);
    await page.keyboard.type("double Enter moves later");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    assert.equal(await shownId(page), from, "desktop moved before the held response arrived");
    await page.evaluate(() => window.__sendReplies.shift()());
    await page.waitForFunction(id => selectedId === id, { timeout: 3000 }, waiting);

    await selectDesktop(page, from);
    await page.focus(SEL);
    await page.keyboard.type("manual selection cancels the move");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    await selectDesktop(page, waiting);
    await page.evaluate(() => window.__sendReplies.shift()());
    await settle(80);
    assert.equal(await shownId(page), waiting,
      "a delayed desktop confirmation stole a manual selection");

    await selectDesktop(page, from);
    await page.focus(SEL);
    await page.keyboard.type("desktop failure remains visible");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    await page.$eval(SEL, field => {
      field.value = "newer draft\n";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.evaluate(() => window.__sendReplies.shift()(500));
    await page.waitForFunction(id => (els[id].sentHeld || []).length === 1, { timeout: 3000 }, from);
    assert.equal(await shownId(page), from);
    assert.equal(await page.$eval(SEL, field => field.value), "newer draft\n",
      "a failed send changed or replaced text typed while it was pending");
    assert.equal(await page.evaluate(id => els[id].metaNote.textContent, from), "", "a failed send left a sentence");
    assert.equal(await page.evaluate(() => !!document.querySelector("article.box.sel .answmark .answretry")), true,
      "a failed send did not stay in the sent messages with its mark");
    // the cross asks the board, which has no record of it, and the words go back after the draft
    await page.evaluate(() => document.querySelector<HTMLElement>("article.box.sel .answmark .answcross")!.click());
    await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.value ===
      "newer draft\n\ndesktop failure remains visible", { timeout: 3000 });
    assert.equal(await page.evaluate(id => (els[id].sentHeld || []).length, from), 0);

    await page.$eval(SEL, field => {
      field.value = "the first send arrow stays";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.evaluate(() => document.querySelector<HTMLElement>("article.box.sel .sendbtn")!.click());
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    assert.equal(await page.$eval(SEL, field => field.value), "");
    assert.equal(await shownId(page), from);
    assert.equal(await page.evaluate(() => document.querySelector("article.box.sel .sendbtn")!.classList.contains("show")), true);
    await page.evaluate(() => document.querySelector<HTMLElement>("article.box.sel .sendbtn")!.click());
    assert.equal(await page.evaluate(() => window.__sendReplies.length), 1,
      "the second arrow sent the message again");
    assert.equal(await shownId(page), from, "the send button moved before delivery");
    await page.evaluate(() => window.__sendReplies.shift()());
    await page.waitForFunction(id => selectedId === id, { timeout: 3000 }, waiting);
    await selectDesktop(page, from);
    await page.focus(SEL);
    await page.keyboard.type("failed arrow message");
    await page.evaluate(() => document.querySelector<HTMLElement>("article.box.sel .sendbtn")!.click());
    await page.evaluate(() => document.querySelector<HTMLElement>("article.box.sel .sendbtn")!.click());
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    await page.evaluate(() => window.__sendReplies.shift()(500));
    await page.waitForFunction(id => (els[id].sentHeld || []).length === 1, { timeout: 3000 }, from);
    assert.equal(await shownId(page), from);
    assert.equal(await page.$eval(SEL, field => field.value), "", "a failed arrow send refilled the row instead of staying in the sent messages");
    assert.equal(await page.evaluate(() => !!arrowAgainFor(selectedId)), false);
    await page.$eval(SEL, field => {
      field.value = "arrow expires on this card";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.evaluate(() => document.querySelector<HTMLElement>("article.box.sel .sendbtn")!.click());
    await page.waitForFunction(() => window.__sendReplies.length === 1);
    await settle(800);
    assert.equal(await page.evaluate(() => document.querySelector("article.box.sel .sendbtn")!.classList.contains("show")), false);
    await page.evaluate(() => window.__sendReplies.shift()());
    await settle(80);
    assert.equal(await shownId(page), from, "an expired arrow intent moved after delivery");
    assert.deepEqual(problems.filter(problem => !/status of 500/.test(problem)), []);
  } finally {
    await page.close();
  }
});

test("phone plain arrows keep editor cursors and walk cards only without modifiers", async () => {
  await clearLane();
  const first = await create("Arrows on the phone");
  await api(`/reply?box=${first}`, "A reply to answer.");
  const other = await create("The card next door");
  await api(`/reply?box=${other}`, "Another reply.");
  const { page, problems } = await openPhone(`/m?box=${first}`);
  try {
    await page.waitForSelector(`#box-${first}.sel`, { timeout: 5000 });
    await page.focus(SEL);
    await page.keyboard.type("abcd");
    await page.keyboard.press("ArrowLeft");
    await settle(120);
    const typed = await page.evaluate(() => ({
      caret: document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.selectionStart,
      id: document.querySelector("article.box.sel")!.id,
    }));
    assert.equal(typed.caret, 3, "the arrow did not move the caret in the row");
    assert.equal(typed.id, `box-${first}`, "a plain arrow walked the cards while the reader was typing");

    const order = await page.evaluate(() => navigationPool(lastState).map(box => box.id));
    const start = order.indexOf(first);
    await page.evaluate(() => document.activeElement!.blur());
    await page.keyboard.press("ArrowRight");
    await settle(120);
    const next = order[(start + 1) % order.length];
    assert.equal(await shownId(page), next, "a bare arrow did not walk the cards");

    for (const modifier of ["Alt", "Control", "Meta", "Shift"] as const){
      await chord(page, "ArrowLeft", modifier);
      assert.equal(await shownId(page), next, `${modifier} and arrow was mistaken for a plain arrow`);
    }

    const descendant = await page.evaluate(() => {
      const title = document.querySelector("article.box.sel .title")!;
      title.setAttribute("contenteditable", "true");
      const child = document.createElement("span");
      child.textContent = "nested editor target";
      title.textContent = "";
      title.appendChild(child);
      const event = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
      child.dispatchEvent(event);
      title.removeAttribute("contenteditable");
      return { prevented: event.defaultPrevented, selectedId };
    });
    assert.deepEqual(descendant, { prevented: false, selectedId: next },
      "an editor descendant lost its native plain arrow");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("desktop aliases walk the visible cards and preserve their focus rules", async () => {
  await clearLane();
  const ids = [];
  for (const name of ["First desktop shortcut", "Second desktop shortcut", "Third desktop shortcut"]) {
    const id = await create(name);
    await api(`/reply?box=${id}`, "A reply to answer.");
    ids.push(id);
  }
  const { page, problems } = await openDesktop();
  try {
    await selectDesktop(page, ids[0]);
    const order = await listOrder(page);
    const start = order.indexOf(ids[0]);

    await page.evaluate(() => document.activeElement?.blur());
    await chord(page, "ArrowRight", "Control", "Shift");
    assert.equal(await shownId(page), order[(start + 1) % order.length]);
    assert.deepEqual(await activeRow(page), {
      row: true, box: order[(start + 1) % order.length],
    }, "desktop card stepping did not focus the destination composer");

    const stepped = order[(start + 1) % order.length];
    await chord(page, "[", "Meta", "Shift");
    assert.equal(await shownId(page), stepped, "command shift bracket walked the cards");
    assert.deepEqual(await activeRow(page), { row: true, box: stepped }, "command shift bracket moved the caret");
    await chord(page, "ArrowLeft", "Control", "Shift");
    assert.equal(await shownId(page), ids[0], "the arrow pair did not step back");
    await page.keyboard.type("abcd");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.$eval(SEL, field => field.selectionStart), 3,
      "a plain arrow did not remain native in the composer");
    assert.equal(await shownId(page), ids[0]);

    await page.evaluate(() => document.activeElement!.blur());
    await page.keyboard.press("ArrowRight");
    const plainDestination = order[(start + 1) % order.length];
    assert.equal(await shownId(page), plainDestination,
      "the desktop-only plain-arrow fallback stopped walking cards");
    assert.equal((await activeElement(page)).tag, "BODY",
      "the desktop fallback unexpectedly focused a composer");
    for (const modifier of ["Alt", "Control", "Meta", "Shift"] as const){
      await chord(page, "ArrowLeft", modifier);
      assert.equal(await shownId(page), plainDestination,
        `${modifier} and arrow was mistaken for a desktop plain arrow`);
    }
    const descendant = await page.evaluate(() => {
      const host = document.createElement("div");
      host.setAttribute("contenteditable", "true");
      const child = document.createElement("span");
      host.appendChild(child);
      document.body.appendChild(host);
      const event = new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true });
      child.dispatchEvent(event);
      host.remove();
      return { prevented: event.defaultPrevented, selectedId };
    });
    assert.deepEqual(descendant, { prevented: false, selectedId: plainDestination },
      "a desktop editor descendant lost its native plain arrow");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("desktop history controls appear for a prior reply and share keyboard history", async () => {
  await clearLane();
  const id = await create("Desktop reply history");
  const { page, problems } = await openDesktop();
  try {
    await selectDesktop(page, id);
    const hidden = await page.evaluate(cardId => {
      const el = els[cardId], bar = el.topbar.getBoundingClientRect();
      el.histUp.focus();
      const style = getComputedStyle(el.histctl);
      return {
        replies: lastState.boxes.find(box => box.id === cardId).replies,
        branchNodes: el.topbar.querySelectorAll(".branch, .wtpick, .wtmenu").length,
        hasHistory: el.box.classList.contains("hashist"),
        opacity: style.opacity, visibility: style.visibility, pointerEvents: style.pointerEvents,
        upDisabled: el.histUp.disabled, downDisabled: el.histDown.disabled,
        upTab: el.histUp.tabIndex, downTab: el.histDown.tabIndex,
        focused: document.activeElement === el.histUp,
        geometry: { top: bar.top, height: bar.height,
          arcLeft: el.arc.getBoundingClientRect().left, closeLeft: el.x.getBoundingClientRect().left,
          titleTop: el.titleEl.getBoundingClientRect().top },
      };
    }, id);
    assert.equal(hidden.replies, 0);
    assert.equal(hidden.branchNodes, 0, "the dormant branch selector still rendered");
    assert.deepEqual({ hasHistory: hidden.hasHistory, opacity: hidden.opacity,
      visibility: hidden.visibility, pointerEvents: hidden.pointerEvents,
      upDisabled: hidden.upDisabled, downDisabled: hidden.downDisabled,
      upTab: hidden.upTab, downTab: hidden.downTab, focused: hidden.focused }, {
      hasHistory: false, opacity: "0", visibility: "hidden", pointerEvents: "none",
      upDisabled: true, downDisabled: true, upTab: -1, downTab: -1, focused: false,
    });
    await historyShot(page, "after-new-card");

    // A user's message and one final reply have only one agent reply, and no
    // history to step through. Progress notes were removed, so the notes a
    // stale agent tries on the way are refused and add nothing. Notes a board
    // saved before then are walked in desktop-history-arrival.test.cjs.
    assert.equal((await api(`/send?box=${id}`, "Initial person message.")).status, 200);
    assert.equal((await api(`/note?box=${id}`, "First progress note.")).status, 400);
    assert.equal((await api(`/note?box=${id}`, "Second progress note.")).status, 400);
    assert.equal((await api(`/reply?box=${id}`, "First desktop reply.")).status, 200);
    await page.evaluate(() => poll());
    await page.waitForFunction(cardId =>
      lastState.boxes.find(box => box.id === cardId)?.replies === 1, { timeout: 5000 }, id);
    const firstThread: ThreadAnswer = await (await fetch(origin + `/thread?box=${id}&n=200`)).json();
    assert.deepEqual(firstThread.messages.map(message => message.kind), ["user", "agent"]);
    assert.deepEqual(await page.evaluate(cardId => histList(cardId), id), [],
      "the card unexpectedly had an older agent reply");
    assert.equal(await page.evaluate(cardId => els[cardId].box.classList.contains("hashist"), id), false,
      "refused notes plus the live reply exposed an empty history control");

    // The same card must stay correct when it already has that count at page
    // load, not only when the reply arrives during a poll.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => lastState !== null, { timeout: 5000 });
    await selectDesktop(page, id);
    assert.deepEqual(await page.evaluate(cardId => histList(cardId), id), []);
    assert.equal(await page.evaluate(cardId => els[cardId].box.classList.contains("hashist"), id), false,
      "an existing card with one reply exposed an empty history control after reload");

    // A user follow-up and its answer create the first actual prior reply. The
    // first attempt to read that history fails with a JSON service error. The
    // marks stand on the count the board sent with the card, so a request that
    // failed neither takes them away nor is kept as an answer about the card,
    // and the list itself recovers through an ordinary poll without another
    // reply, selection change, cache edit, or reload.
    let historyRequests = 0;
    const historyProblemStart = problems.length;
    const interceptHistory: (request: import("puppeteer-core").HTTPRequest) => void = request => {
      const url = new URL(request.url());
      if (url.pathname === "/history" && url.searchParams.get("box") === id){
        historyRequests += 1;
        if (historyRequests === 1){
          request.respond({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "temporary overload" }),
          }).catch(() => {});
          return;
        }
      }
      request.continue().catch(() => {});
    };
    page.on("request", interceptHistory);
    await page.setRequestInterception(true);
    assert.equal((await api(`/send?box=${id}`, "Person follow-up.")).status, 200);
    assert.equal((await api(`/reply?box=${id}`, "Second desktop reply.")).status, 200);
    await page.evaluate(() => poll());
    await page.waitForFunction(cardId =>
      lastState.boxes.find(box => box.id === cardId)?.replies === 2, { timeout: 5000 }, id);
    const firstRequestDeadline = Date.now() + 2000;
    while (historyRequests < 1 && Date.now() < firstRequestDeadline) await settle(25);
    assert.equal(historyRequests, 1, "the selected card did not request its changed history");
    await settle(80);
    assert.deepEqual(await page.evaluate(cardId => ({
      boardOlder: lastState.boxes.find(box => box.id === cardId).olderReplies,
      hasHistory: els[cardId].box.classList.contains("hashist"),
      olderDisabled: els[cardId].histUp.disabled,
      cached: Object.prototype.hasOwnProperty.call(histCache, cardId),
    }), id), { boardOlder: 1, hasHistory: true, olderDisabled: false, cached: false },
    "a failed history request either erased the board's own count or became a reusable empty result");

    const retryDeadline = Date.now() + 3500;
    while (historyRequests < 2 && Date.now() < retryDeadline) await settle(25);
    assert.equal(historyRequests, 2, "ordinary polling did not retry the failed history request");
    await page.waitForFunction(cardId =>
      els[cardId].box.classList.contains("hashist") && !els[cardId].histUp.disabled,
      { timeout: 3000 }, id);
    assert.deepEqual(await page.evaluate(cardId => histList(cardId), id), ["First desktop reply."],
      "the retried request did not restore the reply the stepper walks back to");
    const injectedProblems = problems.splice(historyProblemStart);
    assert.equal(injectedProblems.length, 1,
      "the injected history failure produced unexpected console output");
    assert.match(injectedProblems[0], /503 \(Service Unavailable\)/);
    page.off("request", interceptHistory);
    await page.setRequestInterception(false);
    await settle(80);
    const shown = await page.evaluate(cardId => {
      const el = els[cardId], style = getComputedStyle(el.histctl);
      const bar = el.topbar.getBoundingClientRect();
      const arrowMatrix: (button: HTMLElement) => number[] = button => {
        const transform = getComputedStyle(button.querySelector("svg")!).transform;
        const matrix = new DOMMatrix(transform === "none" ? undefined : transform);
        return [matrix.a, matrix.b, matrix.c, matrix.d].map(n => Math.round(n));
      };
      return {
        opacity: style.opacity, visibility: style.visibility, pointerEvents: style.pointerEvents,
        transitions: {
          properties: style.transitionProperty.split(", "),
          durations: style.transitionDuration.split(", "),
          sameTimingAsSend: style.transitionTimingFunction.startsWith(
            getComputedStyle(el.send).transitionTimingFunction),
        },
        upDisabled: el.histUp.disabled, downDisabled: el.histDown.disabled,
        upTab: el.histUp.tabIndex, downTab: el.histDown.tabIndex,
        labels: [el.histUp.getAttribute("aria-label"), el.histDown.getAttribute("aria-label")],
        arrowTransforms: [arrowMatrix(el.histUp), arrowMatrix(el.histDown)],
        geometry: { top: bar.top, height: bar.height,
          arcLeft: el.arc.getBoundingClientRect().left, closeLeft: el.x.getBoundingClientRect().left,
          titleTop: el.titleEl.getBoundingClientRect().top },
      };
    }, id);
    assert.equal(shown.visibility, "visible");
    assert.equal(shown.pointerEvents, "auto");
    assert.ok(Number(shown.opacity) > 0 && Number(shown.opacity) <= 1);
    assert.deepEqual(shown.transitions.properties, ["opacity", "transform", "visibility"]);
    assert.deepEqual(shown.transitions.durations.slice(0, 2), ["0.26s", "0.26s"]);
    assert.equal(shown.transitions.sameTimingAsSend, true,
      "the history controls did not use the composer arrow's fade curve");
    assert.deepEqual({ upDisabled: shown.upDisabled, downDisabled: shown.downDisabled,
      upTab: shown.upTab, downTab: shown.downTab },
    // Tab on a card walks its text box and its title only, so the arrows are no stop of it
    { upDisabled: false, downDisabled: true, upTab: -1, downTab: -1 });
    assert.deepEqual(shown.labels, ["older reply", "newer reply"]);
    assert.deepEqual(shown.arrowTransforms, [[1, 0, 0, 1], [-1, 0, 0, -1]],
      "the older and newer arrows did not point up and down");
    for (const key of ["top", "height", "arcLeft", "closeLeft"] as const)
      assert.ok(Math.abs(hidden.geometry[key] - shown.geometry[key]) < 0.5,
        `${key} moved when reply history appeared`);
    const layout = await page.evaluate(cardId => {
      const el = els[cardId];
      const read = () => {
        const bar = el.topbar.getBoundingClientRect();
        return { top: bar.top, height: bar.height,
          arcLeft: el.arc.getBoundingClientRect().left, closeLeft: el.x.getBoundingClientRect().left,
          titleTop: el.titleEl.getBoundingClientRect().top };
      };
      el.box.classList.remove("hashist");
      getComputedStyle(el.histctl).opacity;
      const withoutMarks = read();
      el.box.classList.add("hashist");
      getComputedStyle(el.histctl).opacity;
      return { withoutMarks, withMarks: read() };
    }, id);
    for (const key of Object.keys(layout.withoutMarks) as (keyof typeof layout.withoutMarks)[])
      assert.ok(Math.abs(layout.withoutMarks[key] - layout.withMarks[key]) < 0.5,
        `${key} moved when only the history marks changed`);
    await settle(300);
    await historyShot(page, "after-history-available");

    await page.click(`#box-${id} .histbtn.older`);
    await page.waitForFunction(cardId => hist?.id === cardId && hist.step === 1, { timeout: 5000 }, id);
    assert.equal(await page.$eval("article.box.sel .reply", el => el.textContent), "First desktop reply.");
    assert.deepEqual(await page.evaluate(cardId => ({
      position: els[cardId].histPos.textContent,
      upDisabled: els[cardId].histUp.disabled,
      downDisabled: els[cardId].histDown.disabled,
    }), id), { position: "1 of 2", upDisabled: true, downDisabled: false });
    await historyShot(page, "after-older-reply");

    await page.click(`#box-${id} .histbtn.newer`);
    await page.waitForFunction(() => !document.querySelector("article.box.sel")!.classList.contains("histview"));
    assert.equal(await page.$eval("article.box.sel .reply", el => el.textContent), "Second desktop reply.");

    // The established keyboard path remains the same and keeps the composer caret.
    await page.focus(SEL);
    await chord(page, "ArrowUp", "Control", "Shift");
    await settle(300);
    assert.equal(await page.$eval("article.box.sel .reply", el => el.textContent), "First desktop reply.",
      "the first history step did not show the older reply");
    assert.deepEqual(await page.evaluate(() => hist && ({ id: hist.id, step: hist.step })), { id, step: 1 });
    assert.equal((await activeRow(page)).row, true);
    await chord(page, "ArrowUp", "Control", "Shift");
    assert.equal(await page.evaluate(() => hist.step), 1,
      "history stepped beyond its oldest reply");
    await chord(page, "ArrowDown", "Control", "Shift");
    await page.waitForFunction(() => !document.querySelector("article.box.sel")!.classList.contains("histview"));
    assert.equal((await activeRow(page)).row, true);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("visible and locked desktop tabs define command-number ordinals", async () => {
  await api("/tabs", JSON.stringify({
    order: ["pastureland", "facilitator"], closed: ["pastureland"],
  }));
  const { page, problems } = await openDesktop("/");
  try {
    await page.waitForFunction(() => activeProject === "facilitator");
    await page.evaluate(() => {
      window.shortcutObserved = null;
      addEventListener("keydown", event => {
        window.shortcutObserved = { key: event.key, prevented: event.defaultPrevented };
      });
    });
    await chord(page, "2", "Meta");
    assert.equal(await page.evaluate(() => activeProject), "facilitator",
      "a closed tab still occupied a number ordinal");
    assert.deepEqual(await page.evaluate(() => window.shortcutObserved), { key: "2", prevented: false },
      "an unavailable tab target was claimed");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }

  const locked = await openDesktop("/?project=pastureland");
  try {
    await locked.page.waitForFunction(() => activeProject === "pastureland");
    await chord(locked.page, "1", "Meta");
    assert.equal(await locked.page.evaluate(() => activeProject), "pastureland");
    await chord(locked.page, "2", "Meta");
    assert.equal(await locked.page.evaluate(() => activeProject), "pastureland",
      "a locked window accepted a tab outside its singleton ordinal list");
    assert.deepEqual(locked.problems, []);
  } finally {
    await locked.page.close();
  }

  await api("/tabs", JSON.stringify({
    order: ["pastureland", "facilitator"], closed: ["pastureland", "facilitator"],
  }));
  // a board that closed every lane lists them all, the open project first, so
  // Command + 2 on the phone is the other one
  const phone = await openPhone("/m");
  try {
    await phone.page.waitForFunction(() => activeProject === "facilitator");
    await chord(phone.page, "2", "Meta");
    await phone.page.waitForFunction(() => activeProject === "pastureland");
    assert.deepEqual(phone.problems, []);
  } finally {
    await phone.page.close();
    await api("/tabs", JSON.stringify({ order: ["facilitator", "pastureland"], closed: [] }));
  }
});

// the desktop half of the same moment: the send has moved the board on, and the
// chord that used to walk back is the composer's undo and nothing else
test("after the desktop send's move, command z and control z move no card and stay the composer's", async () => {
  await clearLane();
  const from = await create("Desktop send return source");
  await api(`/reply?box=${from}`, "A reply to answer.");
  const waiting = await create("Desktop send return destination");
  await api(`/reply?box=${waiting}`, "Another reply to answer.");
  const { page, problems } = await openDesktop();
  try {
    await selectDesktop(page, from);
    await page.focus(SEL);
    await page.keyboard.type("sent from desktop");
    const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    assert.equal((await sent).status(), 200);
    await page.waitForFunction(id => selectedId === id, { timeout: 3000 }, waiting);

    await watchUndoKeys(page);
    await page.focus(SEL);
    await page.keyboard.type("unsent draft stays here");
    assertLeftToTheField(await pressUndoChords(page), "the desktop composer");
    assert.equal(await shownId(page), waiting, "an undo chord walked back to the card the send's move left");
    assert.equal(await page.$eval(`#box-${from} textarea`, field => field.value), "",
      "an undo chord put the sent words back into the card they left");
    await page.$eval(SEL, field => { field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.focus(SEL);
    await page.keyboard.type("unsent draft stays here");
    assertUndoStackIntact(await editorUndoRedo(page, SEL), "the desktop composer");
    assert.equal(await page.$eval(SEL, field => field.value), "unsent draft stays here",
      "the composer's redo did not leave the draft it started with");

    // out of the composer the board hears the chord and still does nothing
    await page.evaluate(() => document.activeElement!.blur());
    assertLeftToTheEditor(await pressUndoChords(page), "the desktop with no caret in a composer");
    assert.equal(await shownId(page), waiting, "an undo chord moved the board with no caret in a composer");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

// the typed page is the third client and carried its own copy of this key, so
// it is asked the same question: first with the caret in the line it writes in,
// then straight after the send's own move, which is what the old chord walked
// back from
test("the typed page leaves command z and control z to the line, before and after a send's move", async () => {
  await clearLane();
  const from = await create("Typed page send source");
  await api(`/reply?box=${from}`, "A reply to answer.");
  const waiting = await create("Typed page send destination");
  await api(`/reply?box=${waiting}`, "Another reply to answer.");
  const { page, problems } = await openCardPage("/page", DESKTOP);
  const line = `.docsec[data-id="${from}"] .docreply`;
  try {
    await selectDesktop(page, from);
    await watchUndoKeys(page);
    await page.waitForSelector(line, { timeout: 5000 });
    await page.focus(line);
    await page.keyboard.type("half a thought, unsent");
    assertLeftToTheField(await pressUndoChords(page), "the typed page line");
    assert.equal(await shownId(page), from, "an undo chord walked the cards from the line");
    await page.$eval(line, el => { el.textContent = ""; });
    await page.focus(line);
    await page.keyboard.type("half a thought, unsent");
    assertUndoStackIntact(await editorUndoRedo(page, line), "the typed page line");
    assert.equal(await page.$eval(line, el => el.textContent), "half a thought, unsent",
      "the line's redo did not leave the words it started with");
    await page.$eval(line, el => { el.textContent = ""; el.blur(); });

    // the card's own send is the one that moves this page on, and the move is
    // the state the old chord read
    await page.evaluate(id => { els[id].ta.value = "sent from the typed page"; doSend(id); }, from);
    await page.waitForFunction(id => selectedId !== id, { timeout: 5000 }, from);
    const landed = await shownId(page);
    assert.notEqual(landed, from, "the send did not move on, so there was no move to walk back from");
    assertLeftToTheEditor(await pressUndoChords(page), "the typed page after its send moved on");
    assert.equal(await shownId(page), landed, "an undo chord walked back to the card the send's move left");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("desktop mini capture keeps its subset ahead of typing and the board", async () => {
  await clearLane();
  const first = await create("First mini shortcut");
  await api(`/reply?box=${first}`, "First mini reply.");
  const second = await create("Second mini shortcut");
  await api(`/reply?box=${second}`, "Second mini reply.");
  const { page, problems } = await openDesktop();
  const creates = createRequests(page);
  try {
    await page.waitForFunction(() => miniOrder.length >= 2 && selectedId !== null, { timeout: 5000 });
    await selectDesktop(page, first);
    await page.evaluate(id => { miniGo(id); renderMiniCards(lastState); }, first);
    // the small card is hidden in the default layout, so it is shown for this lane
    await page.evaluate(() => {
      settingsStore.setItem("show.facilitator.magic2", "1");
      applySavedLayout();
    });
    await page.waitForFunction(() => !document.getElementById("magic2")!.classList.contains("region-off"));
    await page.click("#magic2 .mbox:not(.off) textarea");
    const mainBefore = await shownId(page);
    await chord(page, "ArrowRight", "Control", "Shift");
    const miniAfter = await page.evaluate(() => miniId);
    assert.equal(miniAfter, second, "the mini shortcut did not step exactly once");
    assert.equal(await shownId(page), mainBefore, "mini stepping moved the main selection");
    assert.equal(await page.evaluate(() => ComposeFormat.focused(miniEls[miniId].ta)), true,
      "mini stepping from typing did not carry its caret");

    const flags: string[] = [];
    page.on("request", request => {
      const route = new URL(request.url()).pathname;
      if (route === "/park" || route === "/done") flags.push(route);
    });
    await page.evaluate(() => {
      document.activeElement!.blur();
      dispatchEvent(new KeyboardEvent("keydown", { key: "l", ctrlKey: true, bubbles: true }));
      dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true }));
    });
    assert.deepEqual(flags, [], "mini focus let destination keys change the large card");

    const created = page.waitForResponse(response => new URL(response.url()).pathname === "/create");
    await chord(page, "t", "Meta");
    assert.equal((await created).status(), 200);
    await settle(250);
    assert.equal(creates.length, 1, "mini command-T created more than one card");
    assert.equal(await shownId(page), mainBefore, "mini creation moved the main selection");

    // the capture listener owns two command families and undo is in neither, so
    // the small card's own composer keeps the chord, uncanceled, and the small
    // card's standing stop against the board keeps it there
    const miniComposer = "#magic2 .mbox:not(.off) textarea";
    await watchUndoKeys(page, miniComposer);
    await page.focus(miniComposer);
    const miniBefore = await page.evaluate(() => miniId);
    assertLeftToTheField(await pressUndoChords(page), "the mini composer");
    assert.deepEqual(await undoKeysBeyond(page), [],
      "the mini composer let the undo chords past its own stop");
    assert.equal(await page.evaluate(() => miniId), miniBefore, "an undo chord stepped the small card");
    assert.equal(await shownId(page), mainBefore, "an undo chord in the small card moved the main selection");

    await page.evaluate(() => miniEls[miniId].ta.focus());
    const blockedAt = await shownId(page);
    await chord(page, "]", "Meta", "Shift");
    assert.equal(await shownId(page), blockedAt,
      "a mini textarea let a command shift bracket reach the board");
    await page.evaluate(() => document.activeElement!.blur());
    await chord(page, "]", "Meta", "Shift");
    assert.equal(await shownId(page), blockedAt,
      "a command shift bracket outside mini typing walked the board");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("desktop capture and component barriers retain keyboard priority", async () => {
  await clearLane();
  const neighbour = await create("Barrier neighbour card");
  await api(`/reply?box=${neighbour}`, "Neighbour reply.");
  const current = await create("Barrier current card");
  await api(`/reply?box=${current}`, "Current reply.");
  const { page, problems } = await openDesktop();
  const creates = createRequests(page);
  try {
    await selectDesktop(page, current);
    await page.evaluate(at => editTitle(at), current);
    await chord(page, "ArrowRight", "Control", "Shift");
    await chord(page, "]", "Meta", "Shift");
    assert.equal(await shownId(page), current, "the shared title let board navigation escape its barrier");
    // and the walking chord is live the moment the naming ends, so the barrier
    // is what held it, not a key that does nothing. the command shift bracket
    // walks nowhere either way
    await page.evaluate(at => els[at].titleEl.blur(), current);
    await settle(120);
    await chord(page, "]", "Meta", "Shift");
    assert.equal(await shownId(page), current, "a command shift bracket outside the naming walked the board");
    await chord(page, "ArrowRight", "Control", "Shift");
    assert.notEqual(await shownId(page), current, "the walking chord outside the naming did not reach the board");
    await selectDesktop(page, current);

    await page.evaluate(() => {
      const host = document.createElement("span");
      host.id = "shortcut-inline-fixture";
      document.body.appendChild(host);
      inlineEdit(host, "local value", () => {});
    });
    await chord(page, "t", "Meta");
    await settle(120);
    assert.equal(creates.length, 0, "the inline editor let command-T reach the board");

    await page.evaluate(() => showProjectRefusal("fixture refusal"));
    await chord(page, "t", "Meta");
    await settle(120);
    assert.equal(creates.length, 0, "the refusal did not stop the board shortcut listener");
    await page.evaluate(() => { projectRefused = false; document.getElementById("project-refused")?.remove(); });

    await page.focus(`#box-${current} textarea`);
    await page.keyboard.type("picture draft");
    await page.evaluate(async () => {
      const host: SharedShortcutsPictureSeat = document.getElementById("magic3")!;
      host.textContent = "";
      host.classList.add("filled");
      const img = document.createElement("img");
      img.className = "p3img";
      img.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
      host.appendChild(img);
      await img.decode();
      host._p3 = { img };
      p3ZoomOpen(img);
    });
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => !!p3Zoom?.closing), true,
      "picture Escape did not close through its capture handler");
    assert.equal(await page.evaluate(id => ComposeFormat.focused(els[id].ta), current), true,
      "picture Escape leaked to the board blur action");
    assert.equal(await page.$eval(`#box-${current} textarea`, field => field.value), "picture draft");
    await page.waitForFunction(() => p3Zoom === null, { timeout: 1500 });
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("CodeMirror keeps its own undo and redo, and the board stays where it is", async () => {
  const neighbour = await create("CodeMirror neighbour card", "pastureland");
  await api(`/reply?box=${neighbour}`, "Neighbour reply.");
  const current = await create("CodeMirror current card", "pastureland");
  await api(`/reply?box=${current}`, "Current editor reply.");
  const { page, problems } = await openDesktop("/?project=pastureland");
  try {
    await selectDesktop(page, current);
    await watchUndoKeys(page);
    await page.evaluate(async ({ currentId }) => {
      select(currentId);
      // the fixture names no navigator lane, so the panel is mounted for this one by hand
      fileNavMounts(["unused", "pastureland"]);
      fileNavBoxes();
      const host = fileNavBuild(FILENAV_MOUNTS.pastureland);
      host.style.left = "32px";
      host.style.top = "32px";
      host.style.width = "340px";
      host.style.height = "520px";
      if (!await fileNavBundle()) throw new Error("CodeMirror bundle did not load");
      fileNavFor = "pastureland";
      fileNavOpen = { lane: "pastureland", root: "fixture-internal", rel: "fixture.md", mtime: "1" };
      fileNavClean = "editor text";
      fileNavMount(host, "editor text", false);
      host.classList.add("editing");
    }, { currentId: current });
    await page.click("#magic4 .cm-content");
    await page.keyboard.type("X");
    assert.equal(await page.evaluate(() => fileNavView.state.sliceDoc()), "editor textX");
    await chord(page, "z", "Meta");
    assert.equal(await page.evaluate(() => fileNavView.state.sliceDoc()), "editor text",
      "CodeMirror did not perform its own undo");
    await chord(page, "z", "Meta", "Shift");
    assert.equal(await page.evaluate(() => fileNavView.state.sliceDoc()), "editor textX",
      "the shifted chord did not redo in CodeMirror");
    assert.equal(await shownId(page), current,
      "an undo chord moved the board while the editor was holding the keys");
    // the editor claims the chords it acts on; that claim is the editor's own,
    // and nothing of the board's is waiting behind it
    const seen = await undoKeysSeen(page);
    assert.equal(seen.length, 2, "an undo chord never got past the editor to the page");
    assert.deepEqual(seen.map(entry => entry.prevented), [true, true],
      "CodeMirror did not claim the chords it acted on");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("control shift comma is the phone's card list key and the board's nothing; no page has a settings key", async () => {
  await clearLane();
  const id = await create("Drawer key card");
  await api(`/reply?box=${id}`, "A reply to answer.");

  const desktop = await openDesktop();
  try {
    await selectDesktop(desktop.page, id);
    await desktop.page.focus(SEL);
    await desktop.page.keyboard.type("draft");
    await watchKeys(desktop.page, [",", "<", ".", ">"]);
    for (const [key, mods] of [[",", ["Control", "Shift"]], [",", ["Meta", "Shift"]],
                               [".", ["Control", "Shift"]], [".", ["Meta", "Shift"]]] as const) {
      await chord(desktop.page, key, ...mods);
    }
    await settle(150);
    const seen = await keysSeen(desktop.page);
    assert.equal(seen.length, 4, "a drawer chord never reached the end of the board's own handling");
    assert.deepEqual(seen.filter(entry => entry.prevented), [], "the board took a key it has no use for");
    assert.equal(await desktop.page.$eval(SEL, field => field.value), "draft", "a drawer chord typed into the composer");
    assert.equal(await shownId(desktop.page), id);
    assert.deepEqual(desktop.problems, []);
  } finally {
    await desktop.page.close();
  }

  const phone = await openPhone("/m?box=" + id);
  try {
    await phone.page.waitForSelector(`#box-${id}.sel`, { timeout: 5000 });
    await settle(300);
    const opened = () => phone.page.evaluate(() => ({
      drawer: document.getElementById("tickets")!.classList.contains("open"),
      settings: document.getElementById("settings")!.classList.contains("open"),
    }));
    for (const [key, mods] of [[",", ["Meta", "Shift"]], [".", ["Meta", "Shift"]], [".", ["Control", "Shift"]]] as const) {
      await chord(phone.page, key, ...mods);
      await settle(500);
      assert.deepEqual(await opened(), { drawer: false, settings: false }, mods.join("+") + "+" + key + " opened a drawer");
    }
    await chord(phone.page, ",", "Control", "Shift");
    await settle(700);
    assert.deepEqual(await opened(), { drawer: true, settings: false }, "control shift comma did not open the card list");
    await chord(phone.page, ".", "Control", "Shift");
    await chord(phone.page, ".", "Meta", "Shift");
    await settle(500);
    assert.deepEqual(await opened(), { drawer: true, settings: false }, "a period chord swapped the list for the settings");
    await chord(phone.page, ",", "Control", "Shift");
    await settle(700);
    assert.deepEqual(await opened(), { drawer: false, settings: false }, "control shift comma did not shut the card list");
    assert.deepEqual(phone.problems, []);
  } finally {
    await phone.page.close();
  }
});
