// A new card made by hand and left with nothing typed is gone, on the Mac board
// and on the phone page; one with a title typed, or anything typed in its box,
// stays; one an agent made stays; one that lands after the reader has moved to
// another project (a request kept and sent again, a slow answer) is deleted as it
// lands; the phone put in the background leaves nothing; a name or words being
// typed on another device keep a card. Driven in a headless Chrome of its own, on a
// copy of the board on free ports in a throwaway folder, with real clicks, taps,
// touches and keys.
//
//   EMPTY_CARD_PROFILE  a folder for the browser's profile (a throwaway one when unset)
//   EMPTY_CARD_SHOTS    a folder to keep a few frames in (none kept when unset)
//   EMPTY_CARD_FORMATTED=1  the board's typed formatting on in every box, the other way a box is written in
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { mkdir, mkdtemp, readdir, readFile, realpath, rm }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SHOTS = process.env.EMPTY_CARD_SHOTS || "";
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SEED = { title: "empty card fixture", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator", context: "Invented." },
] };
const pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms));

let board: BoardFixture;
let browser: import("puppeteer-core").Browser;
let profile = "";
let ownProfile = false;

before(async () => {
  const home = await mkdtemp(path.join(tmpdir(), "facilitator-empty-card-home-"));
  board = await startBoard({ seed: SEED, env: { HOME: home }, config: { compose_format_default: process.env.EMPTY_CARD_FORMATTED === "1" },
    extra: ["hover-labels.js", "board-line.js", "board-settings.js", "home-widgets.js", "home-widgets.css", "mac-phone-view.js",
            "magic-box.js", "m-splash.js"] });
  // a second project, so there is another tab to go to
  const folder = path.join(await realpath(home), "second-project");
  await mkdir(folder);
  const made = await board.call("POST", "/project?name=Second", folder);
  assert.equal(made.status, 200, made.text);
  profile = process.env.EMPTY_CARD_PROFILE || await mkdtemp(path.join(tmpdir(), "facilitator-empty-card-profile-"));
  ownProfile = !process.env.EMPTY_CARD_PROFILE;
  browser = await puppeteer.launch({ headless: true, executablePath: CHROME, userDataDir: profile,
    args: ["--use-mock-keychain", "--password-store=basic", "--no-first-run"] });
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
});
after(async () => {
  if (browser) await browser.close();
  if (board) await board.stop();
  if (ownProfile && profile) await rm(profile, { recursive: true, force: true });
});

type Page = import("puppeteer-core").Page;
type Side = {
  name: string;
  open(where?: import("puppeteer-core").BrowserContext): Promise<Page>;
  make(page: Page): Promise<string>;          // the new card button, the plus
  typeTitle(page: Page, words: string): Promise<void>;
  typeBox(page: Page, words: string): Promise<void>;
  other(page: Page): Promise<void>;           // open another card
  home(page: Page): Promise<void>;
  tab(page: Page): Promise<void>;             // go to another project's tab
  away(page: Page): Promise<Page>;            // close the window or the app; answers a page to look from
};

async function boardIds() {
  const state: { boxes: { id: string; title: string; done: boolean }[] } = await (await fetch(board.origin + "/state")).json();
  return state.boxes;
}
async function binIds() { return ((await (await fetch(board.origin + "/bin")).json()).cards as { id: string }[]).map(c => c.id); }
async function gone(id: string) {
  for (let i = 0; i < 40; i++) { if (!(await boardIds()).some(b => b.id === id)) return true; await pause(100); }
  return false;
}
async function stays(id: string) {
  await pause(700);   // longer than the board takes to remove a card the page asked for
  return (await boardIds()).some(b => b.id === id);
}
async function agentMade(title = "") {
  const r = await fetch(board.origin + "/create?project=facilitator", { method: "POST", body: title });
  return (await r.json()).id as string;
}
// what the board wrote down of the cards made and deleted, in order
async function madeAndDeleted() {
  const rows: { kind: string; box: string }[] = (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
    .trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  return { made: rows.filter(r => r.kind === "create").map(r => r.box), deleted: rows.filter(r => r.kind === "delete").map(r => r.box) };
}
async function landedAndGone(since: string[]) {
  for (let i = 0; i < 80; i++) {
    const { made, deleted } = await madeAndDeleted();
    const late = made.find(id => !since.includes(id));
    if (late && deleted.includes(late)) return late;
    await pause(150);
  }
  return null;
}
// what the board's log says made the card (the create line's src)
async function sourceOf(id: string) {
  for (let i = 0; i < 60; i++) {
    const text = (await Promise.all((await readdir(board.logs)).filter(n => n.startsWith("server-"))
      .map(n => readFile(path.join(board.logs, n), "utf8")))).join("");
    const line = text.split("\n").filter(Boolean).map(l => JSON.parse(l)).find(l => l.kind === "create" && l.box === id);
    if (line) return line.src as string;
    await pause(100);
  }
  return null;
}
async function shot(page: Page, name: string) { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); }

// ---- the Mac board -------------------------------------------------------------
const mac: Side = {
  name: "the Mac board",
  async open(where) {
    const page = await (where || browser).newPage();
    await page.setViewport(DESKTOP);
    await page.evaluateOnNewDocument(() => { localStorage.clear(); });   // each page starts as a first visit: no home page, no project, no card remembered
    await page.goto(board.origin + "/", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => projectReady && lastState !== null, { timeout: 15000 });
    await pause(400);
    return page;
  },
  async make(page) {
    const was = await page.evaluate(() => selectedId);
    await page.click("#tiknew");
    await page.waitForFunction((prev: string | null) => !!selectedId && selectedId !== prev && !!els[selectedId] &&
      els[selectedId].titleEl.isContentEditable, { timeout: 10000 }, was);
    await pause(700);   // the list slides as the new row comes in
    return page.evaluate(() => selectedId!);
  },
  async typeTitle(page, words) { await page.keyboard.type(words); await page.keyboard.press("Enter"); await pause(200); },
  async typeBox(page, words) {
    await page.evaluate(() => { const ta = document.querySelector<HTMLElement>("article.box.sel textarea:not(.twin)")!; ta.focus({ preventScroll: true }); });
    await pause(200);
    await page.keyboard.type(words);
    await pause(200);
  },
  async other(page) { await page.click('#tiklist .trow[data-id="0"]'); await pause(300); },
  async home(page) { await page.click("#homeico"); await pause(300); },
  async tab(page) {
    await page.click("#projpill");
    await page.click('#projmenu .projrow[data-project="second"]');
    await pause(300);
  },
  async away(page) {
    await page.close();
    return mac.open();
  },
};

// ---- the phone page ---------------------------------------------------------------
async function swipeToDrawer(page: Page, id: string) {
  // the title is let go of by a tap on the card's body, which brings the dock back
  await page.tap("article.box.sel");
  await pause(500);
  await page.tap("#tikbtn");
  await page.waitForFunction(() => drawerOpen(), { timeout: 5000 });
  await pause(300);
  await page.tap(`#tiklist .trow[data-id="${id}"]`);
  await pause(400);
}
const phone: Side = {
  name: "the phone page",
  async open(where) {
    const page = await (where || browser).newPage();
    await page.setViewport(PHONE);
    await page.evaluateOnNewDocument(() => { localStorage.clear(); });
    await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => lastState !== null && !document.getElementById("loading"), { timeout: 15000 });
    await pause(800);
    return page;
  },
  async make(page) {
    const was = await page.evaluate(() => selectedId);
    await page.tap("#tikadd");
    await page.waitForFunction((prev: string | null) => !!selectedId && selectedId !== prev && !!els[selectedId] &&
      els[selectedId].titleEl.isContentEditable, { timeout: 10000 }, was);
    return page.evaluate(() => selectedId!);
  },
  async typeTitle(page, words) { await page.keyboard.type(words); await page.keyboard.press("Enter"); await pause(200); },
  async typeBox(page, words) {
    await page.evaluate(() => { const ta = document.querySelector<HTMLElement>("article.box.sel textarea:not(.twin)")!; ta.focus({ preventScroll: true }); });
    await pause(200);
    await page.keyboard.type(words);
    await pause(200);
  },
  async other(page) { await swipeToDrawer(page, "0"); },
  // the house and the other projects are rows of the capsule's list
  async home(page) {
    await page.tap("article.box.sel");
    await pause(500);
    await page.tap("#projbtn");
    await page.waitForFunction(() => projOpen(), { timeout: 5000 });
    await page.tap("#homeico");
    await pause(400);
  },
  async tab(page) {
    await page.tap("article.box.sel");
    await pause(500);
    await page.tap("#projbtn");
    await page.waitForFunction(() => projOpen(), { timeout: 5000 });
    await page.tap('#projmenu .projrow[data-project="second"]');
    await pause(300);
  },
  async away(page) {
    await page.close();
    return phone.open();
  },
};

for (const side of [mac, phone]) {
  test(`${side.name}: a card made by hand and left with nothing typed is deleted for good`, async () => {
    const page = await side.open();
    try {
      const id = await side.make(page);
      assert.ok((await boardIds()).some(b => b.id === id), "the card was not made");
      assert.equal(await sourceOf(id), side === mac ? "mac-plus" : "phone-plus", "the log does not say what made the card");
      await shot(page, `${side === mac ? "mac" : "phone"}-1-new-card-empty.png`);
      await side.other(page);
      assert.ok(await gone(id), "the empty card is still on the board");
      assert.equal((await binIds()).includes(id), false, "it went to the Bin and was not deleted");
      await page.waitForFunction((cardId: string) => !els[cardId] && !lastState!.boxes.some(b => b.id === cardId), { timeout: 8000 }, id);
      await pause(900);   // the list and the card have settled
      await shot(page, `${side === mac ? "mac" : "phone"}-2-after-leaving.png`);
    } finally { await page.close(); }
  });

  test(`${side.name}: a title typed and nothing else keeps the card`, async () => {
    const page = await side.open();
    try {
      const id = await side.make(page);
      await side.typeTitle(page, "Named by hand");
      await side.other(page);
      assert.ok(await stays(id), "the card with a typed title was deleted");
      assert.equal((await boardIds()).find(b => b.id === id)!.title, "Named by hand");
    } finally { await page.close(); }
  });

  test(`${side.name}: words in the box and no title keep the card, sent or not`, async () => {
    const page = await side.open();
    try {
      const id = await side.make(page);
      await side.typeBox(page, "half a thought");
      await side.other(page);
      assert.ok(await stays(id), "the card with words in its box was deleted");
      const box = (await boardIds()).find(b => b.id === id)!;
      assert.ok(box.title, "the card has no name, not even a made-up one");
      assert.equal(box.done, false);
      // and the words are still there when the card is opened again
      const kept = await page.evaluate((cardId: string) => JSON.parse(localStorage.getItem("composedrafts") || "{}")[cardId]?.text || "", id);
      assert.equal(kept, "half a thought");
    } finally { await page.close(); }
  });

  test(`${side.name}: a card an agent made and nobody touched is never deleted`, async () => {
    const page = await side.open();
    try {
      const nameless = await agentMade();
      const titled = await agentMade("An agent's card");
      await page.evaluate(() => poll());
      await page.waitForFunction((ids: string[]) => ids.every((i: string) => lastState!.boxes.some(b => b.id === i)), { timeout: 8000 }, [nameless, titled]);
      // the page looks at it and moves on, and goes everywhere a card is left from
      await page.evaluate((id: string) => select(id), nameless);
      await pause(300);
      await side.other(page);
      await side.home(page);
      assert.ok(await stays(nameless), "an agent's nameless card was deleted");
      assert.ok(await stays(titled), "an agent's titled card was deleted");
    } finally { await page.close(); }
  });

  test(`${side.name}: another card, the home page, another tab and another new card all leave an empty one`, async () => {
    const page = await side.open();
    try {
      // the home page
      let id = await side.make(page);
      await side.home(page);
      assert.ok(await gone(id), "left for the home page, the card stayed");
      await page.evaluate(() => setHome(false));
      await pause(300);
      // another tab
      id = await side.make(page);
      await side.tab(page);
      assert.ok(await gone(id), "left for another tab, the card stayed");
      await page.evaluate(() => setTab("facilitator"));
      await pause(300);
      // another new card: the first goes, the second is the one on screen and stays
      const first = await side.make(page);
      if (side === phone) { await page.tap("article.box.sel"); await pause(500); }
      const second = await side.make(page);
      assert.ok(await gone(first), "making another card left the first one in place");
      assert.ok(await stays(second), "the card on screen was deleted");
    } finally { await page.close(); }
  });

  test(`${side.name}: closing it leaves an empty card, and keeps one with words`, async () => {
    const page = await side.open();
    const empty = await side.make(page);
    await side.away(page).then(p => p.close());
    assert.ok(await gone(empty), "the window closed and the empty card stayed");
    const page2 = await side.open();
    const typed = await side.make(page2);
    await side.typeBox(page2, "words kept");
    await side.away(page2).then(p => p.close());
    assert.ok(await stays(typed), "the window closed and a card with words was deleted");
  });
}

// ---- a card that lands after the reader has moved away -----------------------------
test("the phone page: a request that did not get through and lands after the reader moved to another project is deleted as it lands", async () => {
  const page = await phone.open();
  try {
    const since = (await madeAndDeleted()).made;
    await page.setOfflineMode(true);               // the request cannot get through; the phone keeps it and tries again
    await page.tap("#tikadd");
    await pause(600);
    assert.equal(await page.evaluate(() => ops.filter(o => o.kind === "create" && o.state === "pending").length), 1, "the request was not kept");
    await phone.tab(page);                          // and the reader goes to another project
    assert.equal(await page.evaluate(() => activeProject), "second");
    await page.setOfflineMode(false);
    const late = await landedAndGone(since);
    assert.ok(late, "the card landed and was not deleted");
    assert.match((await sourceOf(late!))!, /^phone-plus,resent=(online|resume|retry),after=\d+s,pressed=facilitator,on=project,moved=1$/, "the log does not say it was sent again");
    assert.equal((await boardIds()).some(b => b.id === late), false);
    assert.equal((await binIds()).includes(late!), false, "it went to the Bin");
    await page.waitForFunction((id: string) => !els[id] && !lastState!.boxes.some(b => b.id === id), { timeout: 8000 }, late!);
    assert.equal(await page.evaluate(() => activeProject), "second", "the phone was moved off the project the reader chose");
  } finally { await page.setOfflineMode(false).catch(() => {}); await page.close(); }
});

test("the phone page: an empty card kept over a reload is dropped on the device, and the board discards it the moment it is made", async () => {
  const page = await browser.newPage();
  try {
    await page.setViewport(PHONE);
    // the first document starts clean; a reload of the same tab keeps what the phone kept
    await page.evaluateOnNewDocument(() => { if (!sessionStorage.getItem("kept")) { localStorage.clear(); sessionStorage.setItem("kept", "1"); } });
    await page.goto(board.origin + "/m", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => lastState !== null && !document.getElementById("loading"), { timeout: 15000 });
    await pause(800);
    const since = (await madeAndDeleted()).made;
    await page.setRequestInterception(true);
    page.on("request", (req: import("puppeteer-core").HTTPRequest) => { if (new URL(req.url()).pathname === "/create") req.abort("connectionrefused"); else req.continue(); });
    await page.tap("#tikadd");
    await pause(600);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => lastState !== null && !document.getElementById("loading"), { timeout: 15000 });
    assert.equal(await page.evaluate(() => ops.filter(o => o.kind === "create").length), 1, "the request did not survive the reload");
    await page.setRequestInterception(false);
    page.removeAllListeners("request");
    await page.evaluate(() => wakeOps());
    // the page the reload left holds the card only as an operation: the reader left it empty (the page going away
    // is a leave), so it is marked dropped, never drawn, and discarded as soon as the board has made it
    assert.equal(await page.evaluate(() => ops.filter(o => o.kind === "create" && o.drop).length), 1, "the empty card was not dropped on the device");
    await page.waitForFunction("ops.length === 0 && handMade.size === 0", { timeout: 15000 });   // handMade is a const of card-logic.js
    const late = (await madeAndDeleted()).made.find(id => !since.includes(id))!;
    assert.ok(late, "the kept request never landed");
    assert.match((await sourceOf(late))!, /^phone-plus,resent=reload,after=\d+s,pressed=facilitator,on=facilitator,moved=0$/);
    assert.ok(await gone(late), "the card the reader left empty stayed on the board");
  } finally { await page.close(); }
});

test("the Mac board: a card that lands after a project switch during a slow answer is deleted as it lands", async () => {
  const page = await mac.open();
  try {
    const since = (await madeAndDeleted()).made;
    await page.setRequestInterception(true);
    page.on("request", (req: import("puppeteer-core").HTTPRequest) => {
      if (new URL(req.url()).pathname === "/create") setTimeout(() => req.continue().catch(() => {}), 1500);
      else req.continue().catch(() => {});
    });
    await page.click("#tiknew");
    await mac.tab(page);                            // before the board has answered
    assert.equal(await page.evaluate(() => activeProject), "second");
    const late = await landedAndGone(since);
    assert.ok(late, "the card landed and was not deleted");
    assert.equal(await sourceOf(late!), "mac-plus");
    assert.equal((await binIds()).includes(late!), false, "it went to the Bin");
    await page.waitForFunction((id: string) => !els[id] && !lastState!.boxes.some(b => b.id === id), { timeout: 8000 }, late!);
    assert.equal(await page.evaluate(() => activeProject), "second");
  } finally { await page.close(); }
});

test("the Mac board: Command+T and the window losing the focus at once leaves the card named by the board until the reader moves off it", async () => {
  const page = await mac.open();
  try {
    const was = await page.evaluate(() => selectedId);
    await page.keyboard.down("Meta"); await page.keyboard.press("KeyT"); await page.keyboard.up("Meta");
    await page.waitForFunction((prev: string | null) => !!selectedId && selectedId !== prev && !!els[selectedId] &&
      els[selectedId].titleEl.isContentEditable, { timeout: 10000 }, was);
    const id = await page.evaluate(() => selectedId!);
    assert.match((await sourceOf(id))!, /^mac-key,shift=0,repeat=0,in=(page|box|name|field|other)$/);   // the key, then the keys behind it
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());   // the focus goes, and takes the name box with it
    await page.waitForFunction((cardId: string) => !!lastState!.boxes.find(b => b.id === cardId)!.title, { timeout: 8000 }, id);
    assert.equal(await page.evaluate(() => els[selectedId!].titleEl.isContentEditable), false, "the name box stayed open");
    assert.ok(await stays(id), "the card was deleted while it was the one on screen");
    await mac.other(page);
    assert.ok(await gone(id), "the reader moved off it and it stayed, with the board's name on it");
    // and with the window closed instead
    const again = await mac.make(page);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await pause(400);
    await page.close();
    assert.ok(await gone(again), "the window closed and the card stayed");
  } finally { await page.close().catch(() => {}); }
});

// ---- what the board's log says made each card --------------------------------------
test("the Mac board: every other way to make a card by hand says so in the log", async () => {
  const page = await mac.open();
  try {
    const since = (await madeAndDeleted()).made;
    await page.evaluate("miniCreate()");                          // Command+T in the small card
    await page.evaluate(() => document.querySelector<HTMLElement>(".tocadd")!.click());        // the plus in the outline
    await page.evaluate(() => document.querySelector<HTMLElement>(".addbtn")!.click());        // a section's new box
    const found: string[] = [];
    for (let i = 0; i < 60 && found.length < 3; i++) {
      found.length = 0;
      for (const id of (await madeAndDeleted()).made.filter(id => !since.includes(id))) found.push((await sourceOf(id))!);
      await pause(100);
    }
    assert.deepEqual(found.sort(), ["mac-outline-plus", "mac-section-plus", "mac-small-card-key"]);
  } finally { await page.close(); }
});

test("the phone page: the create key says so in the log", async () => {
  const page = await phone.open();
  try {
    const since = (await madeAndDeleted()).made;
    await page.evaluate(() => createCard());                       // the create key's action
    const [made] = await (async () => {
      for (let i = 0; i < 60; i++) { const now = (await madeAndDeleted()).made.filter(id => !since.includes(id)); if (now.length) return now; await pause(100); }
      return [];
    })();
    assert.ok(made, "the key made no card");
    assert.equal(await sourceOf(made), "phone-key");
  } finally { await page.close(); }
});

// ---- going to the background is not a leave; typing on another device is --------------
test("the phone page: put in the background is not a leave, and the card is judged when the reader next moves off it", async () => {
  const page = await phone.open();
  try {
    const id = await phone.make(page);
    const other = await browser.newPage();
    await other.bringToFront();                       // another app, a locked screen: the page is hidden
    await pause(600);
    assert.equal(await page.evaluate(() => document.hidden), true, "the page was not put in the background");
    assert.ok(await stays(id), "the empty card was deleted while the app was in the background");
    await other.close();
    await page.bringToFront();
    await pause(600);
    assert.ok(await stays(id), "the empty card was deleted on coming back");
    await phone.other(page);
    assert.ok(await gone(id), "the reader moved off it after coming back and it stayed");
  } finally { await page.close(); }
});

test("a name or words being typed on another device keep a card the first device leaves", async () => {
  // two devices: a browser context each, so they share no storage (no draft, no remembered card)
  const deviceA = await browser.createBrowserContext(), deviceB = await browser.createBrowserContext();
  const phonePage = await phone.open(deviceA);
  const macPage = await mac.open(deviceB);
  try {
    // the name typed on the Mac while the phone leaves its new card
    const named = await phone.make(phonePage);
    await macPage.waitForFunction((id: string) => !!els[id], { timeout: 10000 }, named);
    await macPage.evaluate((id: string) => { select(id); editTitle(id); }, named);
    await macPage.keyboard.type("Typed on the other device");
    await phone.other(phonePage);
    assert.equal(await phonePage.evaluate(() => selectedId), "0", "the phone did not leave the card");
    assert.ok(await stays(named), "a name being typed on another device was deleted");
    await macPage.keyboard.press("Enter");
    await pause(500);
    assert.equal((await boardIds()).find(b => b.id === named)!.title, "Typed on the other device");
    // and words in the box
    const worded = await phone.make(phonePage);
    await macPage.waitForFunction((id: string) => !!els[id], { timeout: 10000 }, worded);
    await macPage.evaluate((id: string) => select(id), worded);
    await pause(300);
    await mac.typeBox(macPage, "words from the other device");
    await phone.other(phonePage);
    assert.equal(await phonePage.evaluate(() => selectedId), "0", "the phone did not leave the card");
    assert.ok(await stays(worded), "words being typed on another device were deleted");
  } finally { await macPage.close(); await phonePage.close(); await deviceA.close(); await deviceB.close(); }
});

test("words typed on another device and then a pause past the typing hold keep the card and the words", async () => {
  const deviceA = await browser.createBrowserContext(), deviceB = await browser.createBrowserContext();
  const macPage = await mac.open(deviceB);
  const phonePage = await phone.open(deviceA);
  try {
    const id = await mac.make(macPage);                 // made on the Mac
    await phonePage.waitForFunction((cardId: string) => !!els[cardId], { timeout: 10000 }, id);
    await phonePage.evaluate((cardId: string) => select(cardId), id);
    await phone.typeBox(phonePage, "words from the phone");   // kept on the phone alone
    await pause(4200);                                  // the typing hold is 3.5 s: the person stops to think
    await mac.other(macPage);                           // and the Mac moves off the card
    assert.equal(await macPage.evaluate(() => selectedId), "0", "the Mac did not leave the card");
    assert.ok(await stays(id), "the card went while words were typed in it on the phone");
    await pause(1500);                                  // a reading or two on the phone
    assert.equal(await phonePage.evaluate((cardId: string) => els[cardId] ? els[cardId].ta.value : null, id), "words from the phone");
    assert.match(await phonePage.evaluate(() => localStorage.getItem("composedrafts") || ""), /words from the phone/, "the phone's saved words were cleared");
  } finally { await macPage.close(); await phonePage.close(); await deviceA.close(); await deviceB.close(); }
});
