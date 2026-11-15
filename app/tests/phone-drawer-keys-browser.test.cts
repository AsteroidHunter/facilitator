// The phone page's card list answers the keyboard: control+shift+comma shuts and
// opens it, from the card or from inside the composer or a title, and the keys
// never type there. The settings have no key: command+shift+comma and +period
// open nothing, and neither does any other chord on the period. With the card
// list out, up and down walk its tickets one at a time (browsing each card),
// control+shift+left and right step to the previous or next card with the list's
// lift following, plain left and right do nothing, Enter picks the card the
// lifted ticket is on and shuts the drawer, and Escape shuts it and leaves the
// card browsed. Ctrl+S scrolls the list while it is open, and a double ticket
// tap selects and closes it. Other bindings do not reach the card behind it.
//
// Attach to an existing test Chrome, creating only background targets in its
// existing window/context. Never launch, activate or close the browser. The
// board is invented in a temp directory; nothing touches a real board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { createServer }: typeof import("node:http") = require("node:http");
const { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const SHOTS = process.env.DRAWER_KEYS_SHOTS || "";
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const COPIED = ["m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "card-markdown.js", "card-tokens.css",
                "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js",
                "index.html", "page.html"];

let browser: import("puppeteer-core").Browser | null = null;
let browserSession: import("puppeteer-core").CDPSession | null = null;
const ownedTargets = new Set<string>();
let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable> | null = null;
let fixtureDir = "";
let origin = "";
const ids: { doing: string[]; deferred: string[]; done: string[] } = { doing: [], deferred: [], done: [] };

async function freePort() {
  const probe = createServer() as PhoneBrowserTestBoundServer;
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return port;
}

const settle = (ms = 150) => new Promise(resolve => setTimeout(resolve, ms));

async function api(route: string, body?: string) {
  const response = await fetch(origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}

async function card(title: string, reply: string) {
  const made = await api("/create?project=facilitator", title);
  assert.equal(made.status, 200);
  if (reply) await api(`/reply?box=${made.body.id}`, reply);
  return made.body.id;
}

async function openPhone(id: string, { formatted = false }: { formatted?: boolean } = {}) {
  const page: BrowserFixturePage = await backgroundPage();
  const problems: string[] = [];
  await page.setViewport(PHONE);
  await page.evaluateOnNewDocument(on => {
    try { localStorage.clear(); localStorage.setItem("composeformat", on ? "1" : "0"); } catch (error) {}
  }, formatted);
  page.on("console", message => {
    if (message.type() !== "error") return;
    if (/fonts\.g(oogleapis|static)\.com/.test(message.text())) return;
    problems.push("console: " + message.text());
  });
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  await page.goto(origin + "/m?box=" + id, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => lastState !== null, { timeout: 8000 });
  await page.waitForSelector(`#box-${id}.sel`, { timeout: 8000 });
  if (formatted) await page.waitForSelector("article.box.sel .cffield", { timeout: 30000 });
  await settle(400);
  return { page, problems };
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

const read: (page: import("puppeteer-core").Page) => Promise<PhoneDrawerKeysRead> = page => page.evaluate(() => ({
  drawer: drawerOpen(),
  settings: document.getElementById("settings")!.classList.contains("open"),
  selected: selectedId,
  browsing,
  menuOut: document.body.classList.contains("menuout"),
  on: drawerRows().filter(r => r.classList.contains("on")).map(r => r.dataset.id),
  seen: [...document.querySelectorAll<HTMLElement>("#tiklist .trow.seen")].map(r => r.dataset.id),
  focus: document.activeElement ? document.activeElement.tagName : null,
  scale: document.getElementById("page")!.style.getPropertyValue("--page-scale"),
}));

const rows: (page: import("puppeteer-core").Page) => Promise<(string | undefined)[]> = page => page.evaluate(() => drawerRows().map(r => r.dataset.id));

async function press(page: import("puppeteer-core").Page, ...keys: import("puppeteer-core").KeyInput[]) {
  for (const key of keys) {
    await page.keyboard.press(key);
    await settle(120);
  }
}

async function chord(page: import("puppeteer-core").Page, code: import("puppeteer-core").KeyInput, modifiers: readonly import("puppeteer-core").KeyInput[] = ["Control", "Shift"], wait = 700) {
  for (const m of modifiers) await page.keyboard.down(m);
  await page.keyboard.press(code);
  for (const m of [...modifiers].reverse()) await page.keyboard.up(m);
  await settle(wait);
}

// the settings have no key; the gear at the end of the row brings them out
async function openSettings(page: import("puppeteer-core").Page) {
  await page.evaluate(() => document.getElementById("setbtn")!.click());
  await settle(700);
}

async function shot(page: import("puppeteer-core").Page, name: string) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + ".png") });
}

before(async () => {
  browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  browserSession = await browser.target().createCDPSession();
  const info = await browserSession.send("Target.getTargets");
  assert.ok(info.targetInfos.some(t => t.type === "page"), "no existing browser window; nothing will be opened");
  fixtureDir = appFolder("facilitator-drawer-keys-");
  await mkdir(path.join(fixtureDir, "logs"));
  const port = await freePort();
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(patched, source, "fixture server port was not patched");
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  require("./fixture-auth.cts").copyBridgeFiles(fixtureDir);
  for (const name of COPIED) await copyFile(path.join(ROOT, name), path.join(fixtureDir, name));
  await mkdir(path.join(fixtureDir, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets"))) {
    await copyFile(path.join(ROOT, "assets", name), path.join(fixtureDir, "assets", name));
  }
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "drawer keys fixture",
    items: [{ id: "0", bucket: "meta", title: "A standing card", project: "facilitator", context: "Invented content." }],
  }));

  origin = "http://127.0.0.1:" + port;
  child = spawn(PYTHON, [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(fixtureDir, "logs") },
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

  for (let n = 1; n <= 16; n++) ids.doing.push(await card("Doing ticket " + n, "A reply to read " + n + "."));
  for (let n = 1; n <= 3; n++) {
    const id = await card("Deferred ticket " + n, "A reply to read.");
    await api(`/park?box=${id}&v=1`);
    ids.deferred.push(id);
  }
  for (let n = 1; n <= 3; n++) {
    const id = await card("Done ticket " + n, "A reply to read.");
    await api(`/done?box=${id}&v=1`);
    ids.done.push(id);
  }

});

after(async () => {
  for (const targetId of ownedTargets) {
    try { await browserSession!.send("Target.closeTarget", { targetId }); } catch {}
  }
  if (browserSession) await browserSession.detach();
  if (browser) await browser.disconnect();
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
  if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
});

// ---- the two keys ------------------------------------------------------------------

test("control+shift+comma opens and shuts the card list, from the card and from the composer", async () => {
  const { page, problems } = await openPhone(ids.doing[5]);
  try {
    let s = await read(page);
    assert.equal(s.drawer, false);
    await chord(page, "Comma");
    s = await read(page);
    assert.equal(s.drawer, true, "the key did not open the card list");
    assert.equal(s.settings, false);
    assert.equal(s.menuOut, true);
    assert.ok(s.scale === "" || Number(s.scale) === 1, "the list drew the page back, which only the settings do");
    await shot(page, "cards-open-from-card");
    await chord(page, "Comma");
    s = await read(page);
    assert.equal(s.drawer, false, "the key did not shut the card list");
    assert.equal(s.menuOut, false);
    assert.ok(s.scale === "" || Number(s.scale) === 1, "the page was left drawn back");

    await page.evaluate(() => els[selectedId].ta.focus({ preventScroll: true }));
    await page.keyboard.type("half a thought");
    await settle(120);
    assert.equal((await read(page)).focus, "TEXTAREA");
    await chord(page, "Comma");
    s = await read(page);
    assert.equal(s.drawer, true, "the key did nothing from inside the composer");
    assert.notEqual(s.focus, "TEXTAREA", "the caret stayed in the composer under the open list");
    assert.equal(await page.evaluate(() => els[selectedId].ta.value), "half a thought", "the key typed into the composer");
    await shot(page, "cards-open-from-composer");
    await chord(page, "Comma");
    assert.equal((await read(page)).drawer, false);
    assert.equal(await page.evaluate(() => els[selectedId].ta.value), "half a thought");
    assert.deepEqual(problems, []);
  } finally { await page.close(); }
});

test("control+shift+comma opens the card list from the formatted editor and types nothing into it", async () => {
  const { page, problems } = await openPhone(ids.doing[15], { formatted: true });
  try {
    await page.evaluate(() => els[selectedId].ta.focus({ preventScroll: true }));
    await page.keyboard.type("a *word*");
    await settle(120);
    await chord(page, "Comma");
    const s = await read(page);
    assert.equal(s.drawer, true, "the key did nothing from inside the editor");
    assert.equal(await page.evaluate(() => els[selectedId].ta.value), "a *word*", "the key typed into the editor");
    assert.equal(await page.evaluate(() => document.querySelector<HTMLElement>("article.box.sel .cm-content")!.innerText), "a word");
    await chord(page, "Comma");
    assert.equal((await read(page)).drawer, false);
    assert.deepEqual(problems, []);
  } finally { await page.close(); }
});

test("the card list and step keys type nothing into a title being named, which keeps every key to itself", async () => {
  const { page, problems } = await openPhone(ids.doing[10]);
  try {
    await page.evaluate(id => editTitle(id), ids.doing[10]);
    await page.keyboard.type("A new name");
    await settle(120);
    assert.equal(await page.evaluate(() => document.activeElement === els[selectedId].titleEl), true,
      "the title never took the caret");
    for (const [code, modifiers] of [["Comma", ["Control", "Shift"]], ["Comma", ["Meta", "Shift"]],
                                     ["Period", ["Meta", "Shift"]], ["Period", ["Control", "Shift"]],
                                     ["ArrowRight", ["Control", "Shift"]], ["ArrowLeft", ["Control", "Shift"]]] as const) {
      await chord(page, code, modifiers, 200);
      const s = await read(page);
      assert.deepEqual([s.drawer, s.settings, s.menuOut], [false, false, false], code + " opened a drawer from the title");
      assert.equal(s.selected, ids.doing[10], code + " left the card being named");
      assert.equal(await page.evaluate(() => els[selectedId].titleEl.textContent), "A new name",
        modifiers.join("+") + "+" + code + " typed into the title");
    }
    assert.deepEqual(problems, []);
  } finally { await page.close(); }
});

test("command+shift+comma no longer opens the card list, and does not shut it either", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma", ["Meta", "Shift"]);
    let s = await read(page);
    assert.deepEqual([s.drawer, s.settings, s.menuOut], [false, false, false], "the old key opened a drawer");
    await page.evaluate(() => els[selectedId].ta.focus({ preventScroll: true }));
    await chord(page, "Comma", ["Meta", "Shift"]);
    s = await read(page);
    assert.deepEqual([s.drawer, s.settings, s.menuOut], [false, false, false], "the old key opened a drawer from the composer");
    await chord(page, "Comma");
    assert.equal((await read(page)).drawer, true);
    await chord(page, "Comma", ["Meta", "Shift"]);
    assert.equal((await read(page)).drawer, true, "the old key shut the list");
    await chord(page, "Comma");
    assert.equal((await read(page)).drawer, false);
  } finally { await page.close(); }
});

test("no key opens the settings: the period under any chord, and the old and new comma keys", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    const CHORDS = [
      ["Meta", "Shift"], ["Control", "Shift"], ["Meta"], ["Control"], ["Alt", "Shift"], ["Meta", "Control", "Shift"], ["Shift"], [],
    ] as const;
    const none = async (why: string) => {
      const s = await read(page);
      assert.deepEqual([s.settings, s.menuOut], [false, false], why);
    };
    for (const modifiers of CHORDS) {
      await chord(page, "Period", modifiers, 300);
      await none("Period under " + (modifiers.join("+") || "no modifier") + " opened the settings");
    }
    // control and shift on the period are the card's magic box: taken, so nothing is
    // typed, and on this card, which has no box, nothing comes out
    for (const x of [{ metaKey: true }, { ctrlKey: true }, { metaKey: true, ctrlKey: true }, {}]) {
      for (const key of [">", ".", "Dead"]) {
        const taken = await page.evaluate((k, extra) => {
          const e = new KeyboardEvent("keydown", { code: "Period", key: k, shiftKey: true, bubbles: true, cancelable: true, ...extra });
          window.dispatchEvent(e);
          return e.defaultPrevented;
        }, key, x);
        const box = Object.keys(x).length === 1 && x.ctrlKey;
        assert.equal(taken, box, `Period reading ${key} with ${JSON.stringify(x)} was ${box ? "left" : "taken"} by the page`);
        await none("Period reading " + key + " opened the settings");
      }
    }
    // from inside the composer, and with the card list out
    await page.evaluate(() => els[selectedId].ta.focus({ preventScroll: true }));
    await chord(page, "Period", ["Meta", "Shift"], 300);
    await chord(page, "Period", ["Control", "Shift"], 300);
    await none("Period opened the settings from the composer");
    await chord(page, "Comma");
    assert.equal((await read(page)).drawer, true);
    await chord(page, "Period", ["Meta", "Shift"], 300);
    await chord(page, "Period", ["Control", "Shift"], 300);
    const s = await read(page);
    assert.deepEqual([s.drawer, s.settings], [true, false], "Period swapped the list for the settings");
    await chord(page, "Comma");
    assert.deepEqual(await read(page).then(r => [r.drawer, r.settings, r.menuOut]), [false, false, false]);
  } finally { await page.close(); }
});

test("the settings, opened from the gear, are swapped for the list by the key, and never both are out", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await openSettings(page);
    let s = await read(page);
    assert.deepEqual([s.drawer, s.settings, s.menuOut], [false, true, true], "the gear did not open the settings");
    assert.equal(Number(s.scale), 0.985, "the page is not drawn back for the one menu that is out");
    await chord(page, "Comma");
    s = await read(page);
    assert.deepEqual([s.drawer, s.settings, s.menuOut], [true, false, true], "the list did not take the place of settings");
    await chord(page, "Comma");
    s = await read(page);
    assert.deepEqual([s.drawer, s.settings, s.menuOut], [false, false, false]);
  } finally { await page.close(); }
});

test("the key matches the physical comma, whatever the page is told the key is", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    const send = (code: string, key: string, extra = {}) => page.evaluate((c, k, x) => {
      const e = new KeyboardEvent("keydown", { code: c, key: k, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true, ...x });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    }, code, key, extra);
    for (const key of ["<", ",", "Dead"]) {
      assert.equal(await send("Comma", key), true, `Comma reading ${key} was not taken`);
      assert.equal((await read(page)).drawer, true);
      await send("Comma", key);
      assert.equal((await read(page)).drawer, false);
    }
    // a held key does not flutter the drawer, and other modifiers are not the chord
    await send("Comma", "<", { repeat: true });
    assert.equal((await read(page)).drawer, false, "a repeat opened the list");
    for (const x of [{ metaKey: true }, { altKey: true }, { ctrlKey: false }, { shiftKey: false },
                     { ctrlKey: false, metaKey: true }]) {
      assert.equal(await send("Comma", ",", x), false, JSON.stringify(x) + " counted as the chord");
    }
    const s = await read(page);
    assert.deepEqual([s.drawer, s.settings], [false, false]);
    // the keys typed alone are the caret's
    await page.evaluate(() => els[selectedId].ta.focus({ preventScroll: true }));
    await page.keyboard.type(",.<>");
    assert.equal(await page.evaluate(() => els[selectedId].ta.value), ",.<>");
    assert.deepEqual(await read(page).then(r => [r.drawer, r.settings]), [false, false]);
  } finally { await page.close(); }
});

// ---- walking the list ---------------------------------------------------------------

test("up and down walk the Doing tickets in the order the list shows, browsing each, stopping at the ends", async () => {
  const { page, problems } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    const list = await rows(page);
    assert.equal(list.length, 17, "the list does not hold the sixteen doing cards and the standing card");
    for (const id of ids.doing) assert.ok(list.includes(id), id + " is not in the list");
    assert.deepEqual(list, await page.evaluate(() => viewPool(lastState).map(b => b.id)),
      "the rows are not in the order the list is drawn from");
    let at = list.indexOf(ids.doing[5]);
    let s = await read(page);
    assert.deepEqual(s.on, [ids.doing[5]], "the shown card's ticket does not hold the lift");

    await press(page, "ArrowDown");
    at += 1;
    s = await read(page);
    assert.equal(s.selected, list[at], "down did not show the next card");
    assert.equal(s.browsing, true, "a step selected the card instead of browsing it");
    assert.deepEqual(s.on, [list[at]], "the lift did not move with the card");
    assert.equal(s.drawer, true, "a step shut the drawer");
    assert.equal(s.seen.includes(list[at]), false, "a step marked the card read");
    assert.equal(await page.evaluate(id => document.getElementById("box-" + id)!.classList.contains("sel"), list[at]), true);

    await press(page, "ArrowUp", "ArrowUp");
    at -= 2;
    s = await read(page);
    assert.equal(s.selected, list[at]);
    assert.deepEqual(s.on, [list[at]]);

    // all the way up, then once more: it stops
    for (let n = 0; n < 20; n++) await press(page, "ArrowUp");
    s = await read(page);
    assert.equal(s.selected, list[0], "up did not stop at the first ticket");
    assert.deepEqual(s.on, [list[0]]);
    const inView = () => page.evaluate(() => {
      const row = document.querySelector("#tiklist .trow.on")!;
      const pane = row.closest(".tikpane")!;
      const r = row.getBoundingClientRect(), p = pane.getBoundingClientRect();
      return { top: r.top - p.top, bottom: p.bottom - r.bottom, scrollTop: pane.scrollTop };
    });
    let v = await inView();
    assert.ok(v.top >= -1 && v.bottom >= -1, "the first ticket is out of view");
    assert.equal(v.scrollTop, 0);
    await shot(page, "walk-top");

    for (let n = 0; n < 20; n++) await press(page, "ArrowDown");
    s = await read(page);
    const last = list.length - 1;
    assert.equal(s.selected, list[last], "down did not stop at the last ticket");
    assert.deepEqual(s.on, [list[last]]);
    v = await inView();
    assert.ok(v.top >= -1 && v.bottom >= -1, "the last ticket is out of view: " + JSON.stringify(v));
    assert.ok(v.scrollTop > 0, "the list did not scroll to the last ticket");
    assert.ok(v.bottom >= 8, "the last ticket sits on the pane's edge, so its shadow is cut: " + JSON.stringify(v));
    await shot(page, "walk-bottom");

    // midway: one step at a time keeps the lifted ticket in view, clear of the edges
    for (let n = 0; n < 8; n++) {
      await press(page, "ArrowUp");
      v = await inView();
      assert.ok(v.top >= 8 && v.bottom >= 8, "a ticket stepped to from below sits on the pane's edge: " + JSON.stringify(v));
    }
    assert.equal((await read(page)).selected, list[last - 8]);
    assert.deepEqual(problems, []);
  } finally { await page.close(); }
});

test("the Deferred and Done lists walk the same way, in their own order", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    for (const [view, group] of [["deferred", ids.deferred], ["done", ids.done]]) {
      await page.evaluate(v => document.getElementById("tv-" + v)!.click(), view);
      await settle(500);
      const list = await rows(page);
      assert.deepEqual([...list].sort(), [...group].sort(), view + " list holds other cards");
      assert.deepEqual(list, await page.evaluate(() => viewPool(lastState).map(b => b.id)));
      // the card on screen is a doing card, so there is no lifted ticket in this list yet
      assert.deepEqual((await read(page)).on, []);
      await press(page, "ArrowDown");
      let s = await read(page);
      assert.equal(s.selected, list[0], view + ": down from outside the list did not start at the top");
      assert.deepEqual(s.on, [list[0]]);
      await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown");
      s = await read(page);
      assert.equal(s.selected, list[list.length - 1], view + ": down did not stop at the last ticket");
      await press(page, "ArrowUp");
      assert.equal((await read(page)).selected, list[list.length - 2]);
      await shot(page, "walk-" + view);
    }
  } finally { await page.close(); }
});

test("up from a card that is not in the open list starts at the last ticket", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    await page.evaluate(() => document.getElementById("tv-done")!.click());
    await settle(500);
    await press(page, "ArrowUp");
    const list = await rows(page);
    assert.equal((await read(page)).selected, list[list.length - 1]);
  } finally { await page.close(); }
});

test("with the drawer shut, plain up and down are not the list's", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    const before = await read(page);
    await press(page, "ArrowDown", "ArrowUp");
    const after = await read(page);
    assert.equal(after.selected, before.selected);
    assert.equal(after.drawer, false);
    const taken = await page.evaluate(() => {
      const e = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
    assert.equal(taken, false, "the page cancelled a plain arrow with no drawer out");
  } finally { await page.close(); }
});

// ---- Enter and Escape ---------------------------------------------------------------

test("Enter picks the card the lifted ticket is on, reads it, and shuts the drawer", async () => {
  const { page, problems } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    const list = await rows(page);
    const at = list.indexOf(ids.doing[5]);
    await press(page, "ArrowDown", "ArrowDown");
    let s = await read(page);
    assert.equal(s.selected, list[at + 2]);
    assert.equal(s.browsing, true);
    assert.equal(s.seen.includes(list[at + 2]), false);
    await press(page, "Enter");
    s = await read(page);
    assert.equal(s.drawer, false, "Enter did not shut the drawer");
    assert.equal(s.selected, list[at + 2], "Enter moved off the card the shadow was on");
    assert.equal(s.browsing, false, "Enter did not select the card");
    assert.equal(s.focus, "BODY", "Enter put the caret in a composer");
    assert.equal(await page.evaluate(id => {
      return document.querySelector(`#tiklist .trow[data-id="${id}"]`)!.classList.contains("seen");
    }, list[at + 2]), true, "the picked card did not count as read");
    await shot(page, "enter-landed");
    assert.deepEqual(problems, []);
  } finally { await page.close(); }
});

test("Enter in the list, on a card already selected, shuts the drawer and changes nothing else", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    await press(page, "Enter");
    const s = await read(page);
    assert.equal(s.drawer, false);
    assert.equal(s.selected, ids.doing[5]);
  } finally { await page.close(); }
});

test("Enter with no lifted ticket in the open list only shuts the drawer", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    await page.evaluate(() => document.getElementById("tv-done")!.click());
    await settle(500);
    await press(page, "Enter");
    const s = await read(page);
    assert.equal(s.drawer, false);
    assert.equal(s.selected, ids.doing[5]);
  } finally { await page.close(); }
});

test("Escape shuts the drawer and leaves the card as it was, browsed", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    const list = await rows(page);
    const at = list.indexOf(ids.doing[5]);
    await press(page, "ArrowUp");
    await press(page, "Escape");
    const s = await read(page);
    assert.equal(s.drawer, false, "Escape did not shut the drawer");
    assert.equal(s.selected, list[at - 1], "Escape moved the card");
    assert.equal(s.browsing, true, "Escape selected the card");
    assert.deepEqual(s.on, [list[at - 1]]);
    await shot(page, "escape-closed");
  } finally { await page.close(); }
});

test("Escape on the first press shuts a drawer and does not also unselect the card", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await page.evaluate(() => els[selectedId].ta.focus({ preventScroll: true }));
    await chord(page, "Comma");
    await press(page, "Escape");
    const s = await read(page);
    assert.equal(s.drawer, false);
    assert.equal(s.browsing, false, "the same Escape unselected the card behind the drawer");
    assert.equal(s.selected, ids.doing[5]);
  } finally { await page.close(); }
});

test("Escape shuts the settings too", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    const was = await read(page);
    await openSettings(page);
    assert.equal((await read(page)).settings, true);
    await press(page, "Escape");
    const s = await read(page);
    assert.deepEqual([s.settings, s.drawer, s.menuOut], [false, false, false]);
    assert.equal(s.browsing, was.browsing, "the Escape that shut the settings also acted on the card");
    assert.equal(s.selected, was.selected);
  } finally { await page.close(); }
});

// ---- what stays off while a drawer is out -----------------------------------------------

const SPIED: PhoneDrawerKeysSpied[] = ["stepCard", "histStep", "createCard", "phoneAdvance", "pickRandomCard", "responseScrollKey",
               "phoneSectionMove", "unfoldSelected", "unselectShown", "setTab"];

async function spy(page: import("puppeteer-core").Page) {
  await page.evaluate(names => {
    window.__calls = [];
    for (const name of names) {
      const real = window[name];
      window[name] = function () { window.__calls.push(name); return name === "pickRandomCard" ? null : undefined; };
      window[name].real = real;
    }
  }, SPIED);
}

const calls: (page: import("puppeteer-core").Page) => Promise<string[]> = page => page.evaluate(() => { const c = window.__calls; window.__calls = []; return c; });

const OLD_KEYS = [
  ["ArrowRight", []], ["ArrowLeft", []],
  ["ArrowRight", ["Control", "Shift"]], ["ArrowUp", ["Control", "Shift"]],
  ["KeyT", ["Meta"]], ["Digit1", ["Meta"]], ["Enter", ["Control", "Shift"]], ["KeyR", ["Control"]], ["KeyS", ["Control"]],
  ["KeyU", ["Control"]], ["BracketLeft", []],
] as const;

test("the old bindings reach the card with no drawer out, and only list actions do with it out", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); });
    await spy(page);
    for (const [code, modifiers] of OLD_KEYS) await chord(page, code, modifiers, 120);
    await press(page, "Escape");
    const reached = new Set(await calls(page));
    for (const name of SPIED)
      assert.ok(reached.has(name), name + " was never reached with no drawer out, so this test proves nothing");

    // The list takes the step and scroll keys as its own. Other keys stay off.
    const STEPS: import("puppeteer-core").KeyInput[] = ["ArrowLeft", "ArrowRight"];
    const isStep = ([code, modifiers]: readonly [import("puppeteer-core").KeyInput, readonly import("puppeteer-core").KeyInput[]]) => STEPS.includes(code) && modifiers.length === 2;
    await chord(page, "Comma");
    await calls(page);
    for (const key of OLD_KEYS.filter(k => !isStep(k) && k[0] !== "KeyS" && k[0] !== "Digit1")) await chord(page, key[0], key[1], 120);
    assert.deepEqual(await calls(page), [], "a key reached the card behind the open card list");
    await chord(page, "KeyS", ["Control"], 120);
    assert.deepEqual(await calls(page), ["responseScrollKey"], "the list did not take its scroll key");
    assert.equal((await read(page)).selected, ids.doing[5]);
    for (const code of STEPS) {
      await chord(page, code, ["Control", "Shift"], 120);
      assert.deepEqual(await calls(page), ["stepCard"], code + " with control and shift did not step once");
    }
    await chord(page, "Comma");

    // the settings have no key and no key reaches the card behind them
    await openSettings(page);
    await calls(page);
    for (const [code, modifiers] of [...OLD_KEYS, ["ArrowLeft", ["Control", "Shift"]] as const])
      await chord(page, code, modifiers, 120);
    assert.deepEqual(await calls(page), [], "a key reached the card behind the open settings");
    assert.equal((await read(page)).selected, ids.doing[5]);
    await press(page, "Escape");
    assert.equal((await read(page)).menuOut, false);
  } finally { await page.close(); }
});

test("a drawer left open takes no typing for the card behind it", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    const stays = (panel: string) => page.evaluate(sel => !!document.activeElement!.closest(sel), panel);
    for (const [key, panel] of [["Comma", "#tickets"], ["gear", "#settings"]] as const) {
      if (key === "gear") await openSettings(page);
      else await chord(page, key);
      await page.keyboard.type("abc");
      assert.equal(await page.evaluate(() => els[selectedId].ta.value), "", "words reached the composer under " + panel);
      for (let n = 0; n < 60; n++) {
        await page.keyboard.press("Tab");
        assert.equal(await stays(panel), true, "Tab " + (n + 1) + " left " + panel);
      }
      for (let n = 0; n < 60; n++) {
        await page.keyboard.down("Shift");
        await page.keyboard.press("Tab");
        await page.keyboard.up("Shift");
        assert.equal(await stays(panel), true, "Shift+Tab " + (n + 1) + " left " + panel);
      }
      await page.keyboard.type("def");
      assert.equal(await page.evaluate(() => els[selectedId].ta.value), "", "words reached the composer under " + panel);
      if (key === "gear") await press(page, "Escape");
      else await chord(page, key);
    }
  } finally { await page.close(); }
});

// ---- stepping cards with the list out ---------------------------------------------------

// what the page itself would step to from the card on screen, with nothing out
const stepTarget = (page: import("puppeteer-core").Page, dir: number) => page.evaluate(d => { const b = cardStepTarget(d); return b && b.id; }, dir);

test("control+shift+left and right step the cards with the list out, and the lift follows", async () => {
  const { page, problems } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    const list = await rows(page);
    const first = await read(page);
    assert.deepEqual(first.on, [ids.doing[5]]);

    const inView = () => page.evaluate(() => {
      const row = document.querySelector("#tiklist .trow.on")!;
      const pane = row.closest(".tikpane")!;
      const r = row.getBoundingClientRect(), p = pane.getBoundingClientRect();
      return { top: r.top - p.top, bottom: p.bottom - r.bottom };
    });
    const walked = [ids.doing[5]];
    for (let n = 0; n < 12; n++) {
      const want = await stepTarget(page, 1);
      assert.ok(want && want !== walked[walked.length - 1], "the fixture has no next card");
      await chord(page, "ArrowRight", ["Control", "Shift"], 150);
      const s = await read(page);
      assert.equal(s.selected, want, "control+shift+right did not show the next card");
      assert.deepEqual(s.on, list.includes(want) ? [want] : [], "the lift did not follow the card");
      assert.equal(s.drawer, true, "a step shut the list");
      assert.equal(s.browsing, true, "a step selected the card instead of browsing it");
      assert.deepEqual(s.seen, first.seen, "a step marked a card read");
      assert.notEqual(s.focus, "TEXTAREA", "a step put the caret in the card behind the list");
      assert.equal(await page.evaluate(id => document.getElementById("box-" + id)!.classList.contains("sel"), want), true);
      const v = await inView();
      assert.ok(v.top >= -1 && v.bottom >= -1, "the lifted ticket is out of view: " + JSON.stringify(v));
      walked.push(want);
    }
    for (let n = walked.length - 2; n >= 0; n--) {
      await chord(page, "ArrowLeft", ["Control", "Shift"], 150);
      const s = await read(page);
      assert.equal(s.selected, walked[n], "control+shift+left did not show the previous card");
      assert.deepEqual(s.on, [walked[n]]);
      assert.equal(s.drawer, true);
    }
    assert.equal((await read(page)).selected, ids.doing[5]);
    await shot(page, "control-shift-step");
    assert.deepEqual(problems, []);
  } finally { await page.close(); }
});

test("the same keys step the same cards with the list shut, and the caret goes with them", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    const next = await stepTarget(page, 1);
    await chord(page, "ArrowRight", ["Control", "Shift"], 300);
    let s = await read(page);
    assert.equal(s.selected, next, "control+shift+right did not step with the list shut");
    assert.equal(s.drawer, false);
    await chord(page, "ArrowLeft", ["Control", "Shift"], 300);
    assert.equal((await read(page)).selected, ids.doing[5], "control+shift+left did not step back");

    // from inside a composer the step brings the caret to the next card and leaves the words alone
    await page.evaluate(() => els[selectedId].ta.focus({ preventScroll: true }));
    await page.keyboard.type("kept words");
    await chord(page, "ArrowRight", ["Control", "Shift"], 300);
    s = await read(page);
    assert.equal(s.selected, next);
    assert.equal(s.focus, "TEXTAREA", "the caret did not go with the step");
    assert.equal(await page.evaluate(id => els[id].ta.value, ids.doing[5]), "kept words");
    assert.equal(await page.evaluate(() => els[selectedId].ta.value), "", "the step typed into the next card");
  } finally { await page.close(); }
});

test("with the list out up and down still walk it, and plain left and right do nothing", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    const list = await rows(page);
    const at = list.indexOf(ids.doing[5]);
    const before = await read(page);
    await press(page, "ArrowRight", "ArrowLeft", "ArrowRight");
    let s = await read(page);
    assert.equal(s.selected, before.selected, "plain right or left moved the card with the list out");
    assert.deepEqual(s.on, before.on);
    assert.equal(s.drawer, true);
    assert.equal(s.browsing, before.browsing);
    await press(page, "ArrowDown");
    s = await read(page);
    assert.equal(s.selected, list[at + 1], "down no longer walks the list");
    assert.deepEqual(s.on, [list[at + 1]]);
    await press(page, "ArrowUp", "ArrowUp");
    s = await read(page);
    assert.equal(s.selected, list[at - 1], "up no longer walks the list");
    assert.deepEqual(s.on, [list[at - 1]]);
    // a step and a walk share the one highlight
    await chord(page, "ArrowRight", ["Control", "Shift"], 150);
    s = await read(page);
    assert.equal(s.selected, list[at], "a step from the walked-to card did not go to the next one");
    assert.deepEqual(s.on, [list[at]]);
    assert.equal(s.drawer, true);
  } finally { await page.close(); }
});

test("with the settings out control+shift+left and right step nothing", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await openSettings(page);
    await chord(page, "ArrowRight", ["Control", "Shift"], 200);
    await chord(page, "ArrowLeft", ["Control", "Shift"], 200);
    const s = await read(page);
    assert.equal(s.selected, ids.doing[5]);
    assert.equal(s.settings, true);
  } finally { await page.close(); }
});

test("control+shift+left and right with the list out never type into the composer", async () => {
  const keys: import("puppeteer-core").KeyInput[] = ["ArrowRight", "ArrowLeft"];
  const { page } = await openPhone(ids.doing[5]);
  try {
    await page.evaluate(() => els[selectedId].ta.focus({ preventScroll: true }));
    await page.keyboard.type("words");
    await chord(page, "Comma");
    const typed = () => page.evaluate(() => Object.fromEntries(Object.keys(els).map(id => [id, els[id].ta.value])));
    const was = await typed();
    for (const code of keys) await chord(page, code, ["Control", "Shift"], 150);
    assert.equal(await page.evaluate(id => els[id].ta.value, ids.doing[5]), "words");
    // a step builds the card it lands beside, so a composer may be new; none may hold words it was not given
    const now = await typed();
    for (const id of Object.keys(now)) assert.equal(now[id], id in was ? was[id] : "", `a step typed into the composer of ${id}`);
    await chord(page, "Comma");
  } finally { await page.close(); }
});

// ---- scrolling the list and selecting it by touch ---------------------------------

const scrollTops: (page: import("puppeteer-core").Page) => Promise<{ list: number; response: number }> = page => page.evaluate(() => ({
  list: drawerPane().scrollTop,
  response: els[selectedId].replyview.scrollTop,
}));

async function holdS(page: import("puppeteer-core").Page, ms = 160) {
  await page.keyboard.down("KeyS");
  await settle(ms);
  await page.keyboard.up("KeyS");
}

test("Ctrl+S and double S scroll the PWA list while open, then the response when closed", async () => {
  const id = ids.doing[5];
  await api(`/reply?box=${id}`, Array.from({ length: 60 }, (_, n) => `Paragraph ${n}: a long response to scroll.`).join("\n\n"));
  const { page, problems } = await openPhone(id);
  try {
    await chord(page, "Comma");
    await page.evaluate(() => {
      drawerPane().scrollTop = 350;
      els[selectedId].replyview.scrollTop = 350;
      document.getElementById("tv-todo")!.focus({ preventScroll: true });
    });
    const start = await scrollTops(page);
    assert.ok(start.list > 100 && start.response > 100, "both fixture surfaces must scroll");
    await shot(page, "scroll-list-before");
    await page.keyboard.down("Control");
    await holdS(page, 100);
    const down = await scrollTops(page);
    assert.ok(down.list > start.list, "holding S did not scroll the open list down");
    assert.equal(down.response, start.response, "the covered response scrolled");
    // Control is still held and the second S starts inside the 300ms window.
    await holdS(page, 200);
    const up = await scrollTops(page);
    assert.ok(up.list < down.list, "the second S did not scroll the list up");
    assert.equal(up.response, start.response);
    await page.keyboard.up("Control");
    // letting go eases the motion off, going on the way it was going for about half a second, and then
    // nothing moves
    await settle(900);
    const eased = await scrollTops(page);
    assert.ok(eased.list <= up.list, "the ease after letting go went the wrong way");
    assert.equal(eased.response, up.response);
    await settle(300);
    assert.deepEqual(await scrollTops(page), eased, "a released key left a scroll running");
    await shot(page, "scroll-list-after-double-s");

    // A held-key repeat must not change direction or restart the motion.
    await page.keyboard.down("Control");
    await page.keyboard.down("KeyS"); await settle(100);
    const beforeRepeat = await scrollTops(page);
    await page.keyboard.down("KeyS"); await settle(100);
    assert.ok((await scrollTops(page)).list > beforeRepeat.list, "the repeat reversed the list");
    await page.keyboard.up("KeyS"); await page.keyboard.up("Control");
    await page.evaluate(() => document.activeElement!.blur());
    await press(page, "Escape");
    assert.equal((await read(page)).drawer, false);
    const closed = await scrollTops(page);
    await page.keyboard.down("Control");
    await holdS(page, 100);
    const cardDown = await scrollTops(page);
    assert.ok(cardDown.response > closed.response, "closing the list did not restore response scrolling");
    assert.equal(cardDown.list, closed.list);
    await holdS(page, 200);
    assert.ok((await scrollTops(page)).response < cardDown.response, "double S did not return to the response");
    await page.keyboard.up("Control");
    await shot(page, "scroll-response-after-drawer-closes");
    assert.deepEqual(problems, []);
  } finally {
    await page.keyboard.up("KeyS"); await page.keyboard.up("Control");
    await page.close();
  }
});

async function rowPoint(page: import("puppeteer-core").Page, id: string) {
  return page.evaluate(wanted => {
    const row = drawerRows().find(r => r.dataset.id === wanted)!;
    const rect = row.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, id);
}

async function tapRow(page: import("puppeteer-core").Page, id: string) {
  const { x, y } = await rowPoint(page, id);
  await page.touchscreen.tap(x, y);
}

test("one touch tap selects immediately and two taps on the same ticket close the PWA drawer", async () => {
  const { page, problems } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    const target = await page.evaluate(() => {
      const rows = drawerRows();
      const at = rows.findIndex(r => r.dataset.id === selectedId);
      const row = rows[at + 1];
      row.scrollIntoView({ block: "center" });
      window.__ticketClicks = [];
      document.getElementById("tiklist")!.addEventListener("click", e => {
        window.__ticketClicks.push({ trusted: e.isTrusted, type: e.pointerType });
      });
      return row.dataset.id!;
    });
    await settle(150);
    await tapRow(page, target);
    const single = await read(page);
    assert.equal(single.selected, target, "the first touch did not select immediately");
    assert.equal(single.browsing, false);
    assert.equal(single.drawer, true, "the first touch closed the drawer");
    assert.notEqual(single.focus, "TEXTAREA");
    await shot(page, "touch-single-selects-drawer-stays-open");
    await settle(350);
    await tapRow(page, target);
    assert.equal((await read(page)).drawer, true, "a late second tap closed the drawer");
    await tapRow(page, target);
    const twice = await read(page);
    assert.equal(twice.selected, target);
    assert.equal(twice.browsing, false);
    assert.equal(twice.drawer, false, "the second touch did not close the drawer");
    assert.notEqual(twice.focus, "TEXTAREA");
    const clicks: { trusted: boolean; type: string }[] = await page.evaluate(() => window.__ticketClicks);
    assert.equal(clicks.length, 3);
    assert.ok(clicks.every(e => e.trusted && e.type === "touch"), "the test did not drive native touch clicks");
    await settle(650);
    await shot(page, "touch-double-selects-and-closes");
    assert.deepEqual(problems, []);
  } finally { await page.close(); }
});

test("quick touch taps on different tickets keep the PWA drawer open", async () => {
  const { page } = await openPhone(ids.doing[5]);
  try {
    await chord(page, "Comma");
    const pair = await page.evaluate(() => {
      const rows = drawerRows();
      const at = rows.findIndex(r => r.dataset.id === selectedId);
      rows[at].scrollIntoView({ block: "center" });
      return [rows[at].dataset.id!, rows[at + 1].dataset.id!];
    });
    await settle(150);
    await tapRow(page, pair[0]); await tapRow(page, pair[1]);
    const result = await read(page);
    assert.equal(result.selected, pair[1]);
    assert.equal(result.drawer, true);
    assert.equal(result.browsing, false);
  } finally { await page.close(); }
});
