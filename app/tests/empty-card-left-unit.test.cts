// The page's side of a new card left empty (handMadeNote, handMadeTyped,
// handMadeHolds and handMadeLeave in card-logic.js), loaded in a sandbox with DOM
// stubs and a real localStorage map. A card the page made by hand is asked for
// (POST /discard) when the reader leaves it with no title typed and nothing in
// its box, and not otherwise; a card the page did not make is never asked for.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test, beforeEach }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(APP, name), "utf8");
const noop = () => {};
const store = new Map<string, string>();
const asked: { url: string; init: { method?: string; keepalive?: boolean } }[] = [];
let answer: () => Promise<{ ok: boolean; status: number }> = async () => ({ ok: true, status: 200 });
let polls = 0;

const sandbox: DraftStoreSandbox = {
  document: { createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } }),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: {} },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, navigator: {}, location: {},
  crypto: { randomUUID: () => "op-" + Math.random().toString(16).slice(2) },
  Image: function Image() { return {}; },
  localStorage: {
    getItem: key => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  },
  fetch: (url: string, init: { method?: string; keepalive?: boolean }) => { asked.push({ url, init }); return answer(); },
  poll: () => { polls++; },
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const S = sandbox;

// a card as both pages build it, as far as the rule reads one
function card(id: string, words = "", title = "") {
  const c = { ta: { value: words }, titleEl: { isContentEditable: false, textContent: title },
    trayItems: [] as unknown[], sentItems: [] as unknown[], sentHeld: [] as unknown[] };
  S.els[id] = c;
  return c;
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const discards = () => asked.map(a => decodeURIComponent(a.url.split("box=")[1]));

beforeEach(() => {
  store.clear();
  asked.length = 0;
  polls = 0;
  answer = async () => ({ ok: true, status: 200 });
  S.els = {};
  S.macPhoneInactive = false;
  vm.runInContext("handMade.clear()", sandbox);   // a const of the script, not a property of the sandbox
});

test("a card made by hand and left with nothing typed is asked for, and the page draws again", async () => {
  card("m1");
  S.handMadeNote("m1");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m1"]);
  assert.equal(asked[0].url, "/discard?box=m1");
  assert.equal(asked[0].init.method, "POST");
  assert.equal(asked[0].init.keepalive, true, "the ask would not outlive a page that is closing");
  assert.equal(polls, 1);
});

test("the card on screen is not left, and a card is judged once", async () => {
  card("m1"); card("m2");
  S.handMadeNote("m1"); S.handMadeNote("m2");
  S.handMadeLeave(["m2"]);
  await settle();
  assert.deepEqual(discards(), ["m1"], "the card still on screen was asked for");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m1", "m2"], "the first card was asked for twice");
});

test("a title the reader typed keeps the card, a made-up name does not", async () => {
  card("m1", "", "Thistledown Pixie Waltz");   // the board's own name, drawn after the walk away
  card("m2", "", "My own name");
  S.handMadeNote("m1"); S.handMadeNote("m2");
  S.handMadeTyped("m2");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m1"]);
});

test("a name still being typed counts, and so does anything in the box", async () => {
  const typing = card("m1");
  typing.titleEl.isContentEditable = true; typing.titleEl.textContent = "half a na";
  card("m2", "   \n ");                         // blanks are nothing
  card("m3", "a few words");
  const tray = card("m4"); tray.trayItems.push({ state: "done" });
  const held = card("m5"); held.sentHeld.push({ text: "not through" });
  const sending = card("m6"); sending.sentItems.push({ text: "on its way" });
  S.draftPut("m7", "kept for a card not built", []);
  const empty = card("m8");
  empty.titleEl.isContentEditable = true;       // the name opened and nothing typed in it
  for (const id of ["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8"]) S.handMadeNote(id);
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards().sort(), ["m2", "m8"]);
});

test("a card the page did not make is never asked for", async () => {
  card("m1");
  S.handMadeLeave([]);
  S.handMadeTyped("m1");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), []);
});

test("the page's own test for what it alone sees keeps a card", async () => {
  card("m1"); card("m2");
  S.handMadeNote("m1"); S.handMadeNote("m2");
  S.handMadeLeave([], (id: string) => id === "m2");
  await settle();
  assert.deepEqual(discards(), ["m1"]);
});

test("an ask that did not get through is made again at the next leaving", async () => {
  card("m1");
  S.handMadeNote("m1");
  answer = async () => { throw new Error("offline"); };
  S.handMadeLeave([]);
  await settle(); await settle();
  assert.deepEqual(discards(), ["m1"]);
  assert.equal(polls, 0);
  answer = async () => ({ ok: true, status: 200 });
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m1", "m1"]);
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m1", "m1"], "a card that was asked for was asked for again");
});

test("a page going away asks without drawing or trying again", async () => {
  card("m1");
  S.handMadeNote("m1");
  answer = async () => { throw new Error("gone"); };
  S.handMadeLeave([], null, true);
  await settle(); await settle();
  assert.deepEqual(discards(), ["m1"]);
  assert.equal(polls, 0);
  S.handMadeLeave([], null, true);
  await settle();
  assert.deepEqual(discards(), ["m1"], "it was kept for another try by a page that was going");
});

test("the view that is not on screen leaves nothing", async () => {
  card("m1");
  S.handMadeNote("m1");
  S.macPhoneInactive = true;
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), []);
  S.macPhoneInactive = false;
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m1"], "the card was forgotten while the view was off screen");
});

test("handMadeMoved asks the page what is on screen, and does nothing before a card is made or a page has told", async () => {
  const run = (code: string) => vm.runInContext(code, sandbox);
  const view = { shown: () => ["m2"], more: (id: string) => id === "m3" };
  S.__view = view;
  card("m1"); card("m2"); card("m3"); card("m4");
  run("handMadeView = null");
  run("handMadeMoved()");
  run("handMadeView = __view");
  run("handMadeMoved()");                       // nothing made yet
  await settle();
  assert.deepEqual(discards(), []);
  for (const id of ["m1", "m2", "m3", "m4"]) S.handMadeNote(id);
  run("handMadeMoved()");
  await settle();
  assert.deepEqual(discards().sort(), ["m1", "m4"], "the card on screen or the page's own words were asked for");
  S.handMadeNote("m2");
  run("handMadeMoved(true)");                   // the page going away leaves every card
  await settle();
  assert.deepEqual(discards().sort(), ["m1", "m2", "m4"]);
  assert.equal(polls, 2, "the page is drawn again after each ask that landed, and not for one made as it goes away");
  run("handMadeView = null");
});

test("a typed name is noted by the title's own commit, on the board's page and its small card", () => {
  const logic = read("card-logic.js");
  const commit = logic.slice(logic.indexOf("function editTitle("), logic.indexOf("function cardTab("));
  assert.match(commit, /handMadeTyped\(id\);\s*fetch\("\/title\?box=" \+ encodeURIComponent\(id\), \{ method: "POST", body: name \}\)/);
  const board = read("index.html");
  const mini = board.slice(board.indexOf("function miniEditTitle("), board.indexOf("function miniHold("));
  assert.match(mini, /handMadeTyped\(id\);\s*fetch\("\/title\?box=" \+ encodeURIComponent\(id\), \{ method: "POST", body: name \}\)/);
});

// every place the card on screen can change, on both pages, asks about the cards left
// behind, and every way to make a card by hand puts the card in the page's record
test("both pages leave at each move off a card and note each card they make by hand", () => {
  const body = (source: string, header: string, end: string) => {
    const from = source.indexOf(header);
    assert.ok(from >= 0, header);
    return source.slice(from, source.indexOf(end, from));
  };
  const board = read("index.html"), phone = read("m.html");
  for (const [name, source] of [["index.html", board], ["m.html", phone]] as const) {
    assert.match(body(source, "function select(id, opts){", "\nfunction browse("), /handMadeMoved\(\);/, `${name} select`);
    assert.match(body(source, "function deselect(){", "\n}\n"), /handMadeMoved\(\);/, `${name} deselect`);
    assert.match(body(source, "function setHome(on){", "\n}\n"), /handMadeMoved\(\);/, `${name} setHome`);
    assert.match(source, /addEventListener\("pagehide", e => \{ if \(!e\.persisted\) handMadeMoved\(true\); \}\)/, `${name} pagehide`);
    assert.match(source, /handMadeView = \{\s*shown: /, `${name} says what is on screen`);
  }
  // a new card is noted at the press, under its stand-in's id, and again under the board's at landing
  assert.match(body(board, "async function newCard(project, how, small = false){", "\n}\n"), /handMadeNote\(rec\.id\)/);
  assert.match(body(board, "function macCreateLanded(", "\n}\n"), /handMadeNote\(real\)/);
  assert.match(board, /standHooks\.drop = macDropCreate;/);
  assert.match(body(board, "function miniCreate(e){", "\n}\n"), /newCard\("facilitator", "mac-small-card-key" \+ createKeys\(e\), true\)/);
  assert.match(body(board, "async function newCard(", "\n}\n"), /miniGo\(rec\.id\)[^]*handMadeMoved\(\)/);
  assert.match(body(board, "function miniStep(", "\nlet miniEditPending"), /handMadeMoved\(\)/);
  assert.match(body(phone, "function createCard(e){", "\n}\n"), /handMadeNote\(rec\.id\)/);
  assert.match(body(phone, "function landStand(op, rec, result){", "\n}\n"), /handMadeNote\(real\)/);
  assert.match(body(phone, "function landFresh(op, result){", "\n}\n"), /handMadeNote\(result\.id\)/);
  assert.match(phone, /standHooks\.drop = dropCreate;/);
  // the phone put in the background is not a leave: nothing on either page listens for it
  for (const source of [board, phone]) assert.doesNotMatch(source, /handMadeMoved\("hidden"\)|visibilitychange[^\n]*handMadeMoved/);
  // a name being typed is reported as typing in the box is, so another device's page sees it
  const logic = read("card-logic.js");
  assert.match(logic.slice(logic.indexOf("function editTitle("), logic.indexOf("function cardTab(")), /t\.oninput = \(\) => \{\s*fitTitle\(t\);\s*reportTyping\(id\);/);
  assert.match(body(board, "function miniEditTitle(id, opts){", "function miniHold("), /t\.oninput = \(\) => reportTyping\(id\);/);
});
