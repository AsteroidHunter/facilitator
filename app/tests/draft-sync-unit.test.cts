// The draft on the board (card-logic.js, "the draft on the board"): two devices, a
// phone and a Mac board, each loading the real card-logic.js into a sandbox of its
// own with its own localStorage and its own clock, and one board between them that
// keeps what server.py keeps for GET /drafts and POST /draft (the newer stamp
// stands; test_draft_sync.py has the real board's side). Time is moved by hand, so
// the ten seconds of quiet, the retries and the clocks that disagree all run at once.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(APP, "card-logic.js"), "utf8");
const noop = () => {};
const CARD = "12";
const START = 1_800_000_000_000;

interface BoardCall { method: string; url: string; keepalive: boolean; }
interface Stamped { text: string; at: number; }

// the board: the drafts it holds and the rule it keeps them by, the same as _post_draft
class Board {
  drafts: Record<string, Stamped> = {};
  live = new Set<string>([CARD, "13", "14"]);
  down = false;
  oldBoard = false;   // a board from before GET /drafts?box=ID, which answers every draft whatever it is asked
  calls: BoardCall[] = [];
  respond(method: string, url: string, body: string, keepalive: boolean) {
    this.calls.push({ method, url, keepalive });
    if (this.down) throw new TypeError("network down");
    if (method === "GET" && (url === "/drafts" || url.startsWith("/drafts?box="))) {
      const only = this.oldBoard ? "" : decodeURIComponent(url.split("box=")[1] || "");
      const drafts: Record<string, Stamped> = {};
      for (const id of Object.keys(this.drafts)) if (this.live.has(id) && (!only || id === only)) drafts[id] = { ...this.drafts[id] };
      return { status: 200, body: { drafts } };
    }
    const id = decodeURIComponent(url.split("box=")[1] || "");
    if (!this.live.has(id)) return { status: 400, body: { error: "bad box" } };
    const said = JSON.parse(body);
    const held = this.drafts[id];
    if (held && (said.at < held.at || (said.at === held.at && said.text !== held.text))) return { status: 200, body: { ok: true, draft: { ...held } } };
    this.drafts[id] = { text: said.text, at: said.at };
    return { status: 200, body: { ok: true, draft: { ...this.drafts[id] } } };
  }
}

interface Timer { at: number; fn: () => void; id: number; }
interface Row { value: string; sets: number; selectionStart: number; selectionEnd: number; setSelectionRange(a: number, b: number): void; }
interface Face { ta: Row; ticks: number; tick(): void; trayItems: unknown[]; sentItems: unknown[]; sentHeld?: unknown[]; }

// one device: its own sandbox, store, clock (the shared time plus its skew) and timers
function device(board: Board, shared: { now: number }, skew = 0) {
  const store = new Map<string, string>();
  const writes: Record<string, number> = {};   // how many times each store was written
  const reads: Record<string, number> = {};    // and read: a read of a big store costs by its size
  const timers: Timer[] = [];
  let next = 1;
  const listeners: Record<string, Array<() => void>> = {};
  const hidden = { value: false };
  const clock = () => shared.now + skew;
  const el = (): any => ({ style: {}, className: "", children: [], dataset: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    appendChild: noop, append: noop, addEventListener: noop, setAttribute: noop, querySelector: () => el(), querySelectorAll: () => [] });
  const S: any = {
    document: { createElement: el, createElementNS: el, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      body: el(), get hidden() { return hidden.value; },
      addEventListener: (type: string, fn: () => void) => { (listeners[type] ||= []).push(fn); } },
    addEventListener: (type: string, fn: () => void) => { (listeners["window:" + type] ||= []).push(fn); },
    setInterval: noop, clearInterval: noop, requestAnimationFrame: noop, console, navigator: {}, location: {},
    crypto: { randomUUID: () => "op-1" }, Image: function Image() { return el(); },
    Date: class extends Date { static override now() { return clock(); } },
    setTimeout: (fn: () => void, ms: number) => { const timer = { at: clock() + ms, fn, id: next++ }; timers.push(timer); return timer.id; },
    clearTimeout: (id: number) => { const at = timers.findIndex(t => t.id === id); if (at >= 0) timers.splice(at, 1); },
    localStorage: { getItem: (k: string) => { reads[k] = (reads[k] || 0) + 1; return store.has(k) ? store.get(k)! : null; }, setItem: (k: string, v: string) => { writes[k] = (writes[k] || 0) + 1; store.set(k, String(v)); },
      removeItem: (k: string) => store.delete(k) },
    fetch: async (url: string, init?: { method?: string; body?: string; keepalive?: boolean }) => {
      const answer = board.respond(init?.method || "GET", url, init?.body || "", !!init?.keepalive);
      return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
    },
  };
  S.window = S; S.globalThis = S;
  vm.createContext(S);
  vm.runInContext(SOURCE, S);
  S.els = {};
  for (const name of ["trayLeave", "sentStillFor", "trayPump", "syncSent"]) S[name] = noop;
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(done => setImmediate(done)); };
  const self = {
    S, store, listeners, board, writes, reads,
    // a built card whose row can be typed in
    card(id: string, value = ""): Face {
      const ta: Row = { value: "", sets: 0, selectionStart: 0, selectionEnd: 0,
        setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; } };
      let held = value;
      Object.defineProperty(ta, "value", { get: () => held, set: (v: string) => { held = v; ta.sets++; }, enumerable: true });
      ta.sets = 0;
      const face: Face = { ta, ticks: 0, tick() { face.ticks++; }, trayItems: [], sentItems: [] };
      S.els[id] = face;
      return face;
    },
    // the page's own keystroke handler: the row changes and the draft is kept
    type(id: string, text: string) { S.els[id].ta.value = text; S.draftSave(id); },
    // a send, as the page does it: the row is emptied and the draft cleared
    send(id: string) { S.els[id].ta.value = ""; S.draftClear(id); },
    // the page says which cards are on the board (and so arms the trips), then settles
    async open(ids: string[] = [CARD, "13", "14"]) { S.draftKeep(ids); await settle(); },
    // the card opened, as select() does it: a card's id asks for that card's draft alone
    async select(id?: string) { S.draftSync(true, id); await settle(); },
    // time passes, and the timers that come due run in order
    async advance(ms: number) {
      const end = shared.now + ms;
      for (;;) {
        const due = timers.filter(t => t.at - skew <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        shared.now = Math.max(shared.now, due.at - skew);
        due.fn();
        await settle();
      }
      shared.now = end;
      await settle();
    },
    hide() { hidden.value = true; for (const fn of listeners["visibilitychange"] || []) fn(); return settle(); },
    show() { hidden.value = false; for (const fn of listeners["visibilitychange"] || []) fn(); return settle(); },
    marks: () => JSON.parse(store.get("composedraftsync") || "{}"),
    drafts: () => JSON.parse(store.get("composedrafts") || "{}"),
    timers: () => timers.length,
  };
  return self;
}

// the Mac board and the phone, on one board, started at the same moment
function pair(skew = 0) {
  const board = new Board(), shared = { now: START };
  return { board, shared, mac: device(board, shared), phone: device(board, shared, skew) };
}

test("words are given to the board after ten seconds without typing, and not before", async () => {
  const { board, phone } = pair();
  phone.card(CARD);
  await phone.open();
  phone.type(CARD, "first words");
  await phone.advance(9_000);
  assert.deepEqual(board.drafts, {}, "nine seconds in, nothing has gone");
  phone.type(CARD, "first words, and more");
  await phone.advance(9_000);
  assert.deepEqual(board.drafts, {}, "typing again starts the ten seconds over");
  await phone.advance(1_000);
  assert.equal(board.drafts[CARD].text, "first words, and more");
  assert.deepEqual(board.calls.filter(c => c.method === "POST").length, 1, "one trip for the whole of it");
});

test("a draft typed on the phone is in the Mac's box when the card is opened there, and the other way round", async () => {
  const { phone, mac } = pair();
  phone.card(CARD);
  const row = mac.card(CARD);
  await phone.open(); await mac.open();
  phone.type(CARD, "dictated on the phone");
  await phone.advance(10_000);
  await mac.select();
  assert.equal(row.ta.value, "dictated on the phone");
  assert.equal(row.ta.selectionStart, "dictated on the phone".length, "the caret stands at the end of the words");
  assert.ok(row.ticks > 0, "the row is measured again for its new words");
  assert.equal(mac.drafts()[CARD].text, "dictated on the phone", "and kept on the Mac like any draft");

  mac.type(CARD, "dictated on the phone, then typed on the Mac");
  await mac.advance(10_000);
  await phone.select();
  assert.equal(phone.S.els[CARD].ta.value, "dictated on the phone, then typed on the Mac");
});

test("a send clears the draft on the other device as well", async () => {
  const { phone, mac } = pair();
  const row = mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  phone.type(CARD, "going to be sent");
  await phone.advance(10_000);
  await mac.select();
  assert.equal(row.ta.value, "going to be sent");
  phone.send(CARD);
  await phone.advance(1_000);
  assert.deepEqual(phone.board.drafts[CARD].text, "", "an emptied row reaches the board a second later");
  await mac.select();
  assert.equal(row.ta.value, "");
  assert.equal(mac.drafts()[CARD], undefined, "nothing is kept on the Mac either");
  await mac.advance(60_000);
  assert.equal(mac.board.drafts[CARD].text, "", "and the Mac does not hand the old words back");
});

test("a row typed in during the last ten seconds is never written over, and its words go up in place of the board's", async () => {
  const { phone, mac } = pair(60_000);                // the phone's clock runs a minute ahead, so its stamp is the later one
  const row = mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  phone.type(CARD, "from the phone");
  await phone.advance(10_000);
  mac.type(CARD, "typing on the Mac right now");
  await mac.advance(3_000);
  await mac.select();                                 // the Mac's words are refused for their older stamp, and stand
  assert.equal(row.ta.value, "typing on the Mac right now");
  assert.equal(mac.board.drafts[CARD].text, "from the phone", "not on the board yet");
  await mac.advance(10_000);
  assert.equal(mac.board.drafts[CARD].text, "typing on the Mac right now", "they are the newest, and go up when the row is quiet");
  await phone.select();
  assert.equal(phone.S.els[CARD].ta.value, "typing on the Mac right now");
});

test("words changed on a device long ago and never given to the board lose to a newer draft there", async () => {
  const { phone, mac } = pair(60_000);
  const row = mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  mac.board.down = true;
  mac.type(CARD, "typed on the Mac, offline");
  await mac.advance(30_000);
  mac.board.down = false;
  phone.type(CARD, "from the phone");
  await phone.advance(10_000);
  await mac.select();
  assert.equal(row.ta.value, "from the phone", "the newest edit stands, and nothing was being typed");
});

test("a row nobody has typed in for ten seconds takes a newer draft", async () => {
  const { phone, mac } = pair();
  const row = mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  mac.type(CARD, "early words");
  await mac.advance(10_000);
  phone.type(CARD, "later words from the phone");
  await phone.advance(10_000);
  await mac.select();
  assert.equal(row.ta.value, "later words from the phone");
});

test("an older draft on the board does not replace newer words kept here", async () => {
  const { phone, mac, board: shared } = pair();
  const row = mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  phone.type(CARD, "old words");
  await phone.advance(10_000);
  mac.type(CARD, "newer words on the Mac");
  await mac.advance(10_000);
  shared.drafts[CARD] = { text: "old words", at: shared.drafts[CARD].at - 5_000 };   // a board that is behind
  await mac.select();
  assert.equal(row.ta.value, "newer words on the Mac");
});

test("words the draft has not saved, sends the board has not confirmed and words still being heard are not written over", async () => {
  const { phone, mac } = pair();
  const row = mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  phone.type(CARD, "the phone's words");
  await phone.advance(10_000);

  row.ta.value = "handed over from the phone view";          // written with no keystroke, so not yet saved
  await mac.advance(20_000);
  await mac.select();
  assert.equal(row.ta.value, "handed over from the phone view");

  row.ta.value = "";
  row.sentItems = [{ text: "on its way", stage: "local" }];   // a Mac send the board has not confirmed
  await mac.select();
  assert.equal(row.ta.value, "");

  row.sentItems = [];
  mac.S.speechHeard = () => true;                              // speech to text still has words for the row
  await mac.select();
  assert.equal(row.ta.value, "");
  mac.S.speechHeard = () => false;
  await mac.select();
  assert.equal(row.ta.value, "the phone's words", "all clear, the draft comes in");
});

test("a page put away gives the board everything at once, and one coming back asks for the board's drafts", async () => {
  const { phone, mac } = pair();
  mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  phone.type(CARD, "typed a moment ago");
  await phone.hide();
  assert.equal(phone.board.drafts[CARD].text, "typed a moment ago");
  const last = phone.board.calls[phone.board.calls.length - 1];
  assert.deepEqual([last.method, last.keepalive], ["POST", true], "sent so that it outlives the page");
  mac.S.els[CARD].ta.value = "";
  await mac.hide();
  await mac.show();
  assert.equal(mac.S.els[CARD].ta.value, "typed a moment ago");
  phone.listeners["window:pagehide"] ||= [];
  phone.type(CARD, "typed after");
  for (const fn of phone.listeners["window:pagehide"]) fn();
  await phone.advance(0);
  assert.equal(phone.board.drafts[CARD].text, "typed after", "a page closed outright does the same");
});

test("a board that cannot be reached keeps the draft and is asked again", async () => {
  const { phone, board: shared } = pair();
  phone.card(CARD);
  await phone.open();
  shared.down = true;
  phone.type(CARD, "typed offline");
  await phone.advance(10_000);
  assert.deepEqual(shared.drafts, {});
  assert.ok(phone.timers() > 0, "another try is waiting");
  assert.equal(phone.drafts()[CARD].text, "typed offline", "the words are still kept on the phone");
  shared.down = false;
  await phone.advance(30_000);
  assert.equal(shared.drafts[CARD].text, "typed offline");
});

test("a draft saved before the update goes up to a board that holds none, and is joined with one that does", async () => {
  const { phone, mac, board: shared } = pair();
  phone.card(CARD, "saved before the update");
  mac.card(CARD);
  mac.card("13", "older, from before");
  phone.store.set("composedrafts", JSON.stringify({ [CARD]: { text: "saved before the update", files: [] } }));
  mac.store.set("composedrafts", JSON.stringify({ "13": { text: "older, from before", files: [] } }));
  shared.drafts["13"] = { text: "newer, on the board", at: START - 1_000 };
  await phone.open(); await mac.open();
  assert.equal(shared.drafts[CARD].text, "saved before the update", "it went up with no keystroke");
  assert.equal(phone.drafts()[CARD].text, "saved before the update", "and is still the phone's");
  assert.equal(mac.drafts()["13"].text, "newer, on the board\n\nolder, from before", "the board's words, a blank line, then the ones saved here");
  assert.equal(mac.S.els["13"].ta.value, "newer, on the board\n\nolder, from before");
  await mac.select();
  assert.equal(mac.S.els[CARD].ta.value, "saved before the update");
});

test("two devices that each saved a different draft before the update end with both drafts in the box", async () => {
  const { phone, mac, board: shared } = pair();
  const row = mac.card(CARD, "mac words");
  const phoneRow = phone.card(CARD, "phone words");
  phone.store.set("composedrafts", JSON.stringify({ [CARD]: { text: "phone words", files: [] } }));
  mac.store.set("composedrafts", JSON.stringify({ [CARD]: { text: "mac words", files: [] } }));
  await phone.open();
  assert.equal(shared.drafts[CARD].text, "phone words", "the first to load gives the board its draft");
  await mac.open();
  assert.equal(row.ta.value, "phone words\n\nmac words", "the second joins: the board's words, a blank line, its own");
  assert.equal(mac.drafts()[CARD].text, "phone words\n\nmac words");
  await mac.advance(1_000);
  assert.equal(shared.drafts[CARD].text, "phone words\n\nmac words", "and the joined draft goes up");
  await phone.select();
  assert.equal(phoneRow.ta.value, "phone words\n\nmac words", "the first device takes the joined draft too");
  await mac.advance(60_000); await phone.advance(60_000);
  assert.equal(shared.drafts[CARD].text, "phone words\n\nmac words", "and nothing is joined again");
});

test("a draft saved before the update that holds the board's, or is held by it, leaves the longer one", async () => {
  for (const [board, local, longer] of [["short", "short and then more", "short and then more"], ["the whole draft", "whole", "the whole draft"]]) {
    const { phone, mac, board: shared } = pair();
    const row = mac.card(CARD, local);
    phone.card(CARD);
    shared.drafts[CARD] = { text: board, at: START - 1_000 };
    mac.store.set("composedrafts", JSON.stringify({ [CARD]: { text: local, files: [] } }));
    await mac.open();
    assert.equal(row.ta.value, longer);
    await mac.advance(1_000);
    assert.equal(shared.drafts[CARD].text, longer);
    await phone.open();
    assert.equal(phone.S.els[CARD].ta.value, longer);
  }
});

test("a clock that runs behind the other device's never puts a change before the draft it was given", async () => {
  const { phone, mac } = pair(-5 * 60_000);          // the phone's clock is five minutes slow
  mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  mac.type(CARD, "typed on the Mac");
  await mac.advance(10_000);
  await phone.select();
  assert.equal(phone.S.els[CARD].ta.value, "typed on the Mac");
  phone.type(CARD, "typed on the Mac, and then on the phone");
  await phone.advance(10_000);
  assert.equal(phone.board.drafts[CARD].text, "typed on the Mac, and then on the phone");
  await mac.select();
  assert.equal(mac.S.els[CARD].ta.value, "typed on the Mac, and then on the phone");
});

test("the other view of the Mac board, which is not on show, says and asks nothing", async () => {
  const { mac, board: shared } = pair();
  mac.card(CARD);
  mac.S.macPhoneInactive = true;
  await mac.open();
  mac.type(CARD, "words in the hidden view");
  await mac.advance(60_000);
  await mac.hide(); await mac.show();
  assert.deepEqual(shared.calls, []);
  assert.equal(mac.marks()[CARD], undefined);
});

test("a card that has left the board is not given to it, and its mark goes", async () => {
  const { phone, board: shared } = pair();
  phone.card(CARD);
  await phone.open();
  phone.type(CARD, "words");
  assert.ok(phone.marks()[CARD]);
  phone.S.draftKeep(["13"]);
  assert.equal(phone.marks()[CARD], undefined);
  assert.equal(phone.drafts()[CARD], undefined);
  await phone.advance(20_000);
  assert.deepEqual(shared.drafts, {});
});

test("words the board already shows in the row leave the row alone, and files are never touched", async () => {
  const { phone, mac } = pair();
  const row = mac.card(CARD);
  phone.card(CARD);
  await phone.open(); await mac.open();
  const file = { url: "/uploads/ab12/pic.png", name: "pic.png", kind: "image", ext: "PNG", total: 10 };
  mac.store.set("composedrafts", JSON.stringify({ [CARD]: { text: "", files: [file] } }));
  phone.type(CARD, "shared words");
  await phone.advance(10_000);
  await mac.select();
  assert.equal(row.ta.value, "shared words");
  assert.deepEqual(mac.drafts()[CARD], { text: "shared words", files: [file] }, "the file stays on the Mac");
  assert.equal(mac.board.drafts[CARD].text, "shared words");
  const sets = row.ta.sets;
  phone.S.draftSync(true); await mac.select();
  await mac.select();
  assert.equal(row.ta.sets, sets, "the same words are not written into the row again");
  assert.ok(!JSON.stringify(mac.board.drafts).includes("uploads"), "the board is given words and no file");
});

test("a draft written by a page of an older version in the same browser is given to the board too", async () => {
  const { phone, board: shared } = pair();
  phone.card(CARD);
  await phone.open();
  phone.type(CARD, "first");
  await phone.advance(10_000);
  phone.store.set("composedrafts", JSON.stringify({ [CARD]: { text: "first, then more from an old page", files: [] } }));
  await phone.S.draftSync(false);
  await phone.advance(0);
  assert.equal(shared.drafts[CARD].text, "first, then more from an old page");
  phone.store.delete("composedrafts");                       // the old page emptied it
  await phone.S.draftSync(false);
  await phone.advance(0);
  assert.equal(shared.drafts[CARD].text, "", "an emptied draft is told as well");
});

test("both pages tell the board where a card is opened, and the script is the built one", () => {
  const source = fs.readFileSync(path.join(APP, "card-logic.js"), "utf8");
  assert.match(source, /async function draftSync\(pull, only\)/);
  for (const page of ["index.html", "m.html"]) {
    const html = fs.readFileSync(path.join(APP, page), "utf8");
    const select = html.slice(html.indexOf("function select(id, opts){"));
    assert.match(select.slice(0, select.indexOf("\n}\n")), /if \(left\) draftSync\(true, id\);/, page + " asks the board when the card on screen changes");
    assert.match(html, /draftKeep\(onBoard\);/, page + " says which cards are on the board");
  }
});

test("a step asks the board for the card opened alone, and takes that card's draft", async () => {
  const { board, phone, mac } = pair();
  phone.card(CARD); phone.card("13");
  const row = mac.card("13");
  await phone.open(); await mac.open();
  phone.type(CARD, "words for the first card");
  phone.type("13", "words for the second card");
  await phone.advance(10_000);
  board.calls.length = 0;
  await mac.select("13");
  assert.deepEqual(board.calls.map(c => c.url), ["/drafts?box=13"], "one ask, for the card opened");
  assert.equal(row.ta.value, "words for the second card");
  assert.equal(mac.drafts()[CARD], undefined, "the other card's draft was not asked for");
  board.calls.length = 0;
  await mac.select();
  assert.deepEqual(board.calls.map(c => c.url), ["/drafts"], "a page loading or coming back still asks for everything");
  assert.equal(mac.drafts()[CARD].text, "words for the first card");
});

test("a board that answers every draft to a one card ask is still taken from, all of them", async () => {
  const { board, phone, mac } = pair();
  phone.card(CARD); phone.card("13");
  mac.card(CARD); mac.card("13");
  await phone.open(); await mac.open();
  phone.type(CARD, "first"); phone.type("13", "second");
  await phone.advance(10_000);
  board.oldBoard = true;
  await mac.select("13");
  assert.equal(mac.drafts()[CARD].text, "first");
  assert.equal(mac.drafts()["13"].text, "second");
});

test("passes asked for while one runs follow it as one pass for the card they name, or for every card", async () => {
  const { board, phone, mac } = pair();
  phone.card(CARD); phone.card("13");
  mac.card(CARD); mac.card("13");
  await phone.open(); await mac.open();
  board.calls.length = 0;
  mac.S.draftSync(true, CARD);
  mac.S.draftSync(true, CARD);
  mac.S.draftSync(true, "13");
  await mac.select("14").then(() => mac.advance(0));
  const asks = board.calls.map(c => c.url);
  assert.equal(asks[0], "/drafts?box=12", "the first asks for its card");
  assert.ok(asks.includes("/drafts"), "two cards named while one ran are one pass for every card: " + asks.join(" "));
});

test("a pass that takes many drafts writes each store once, and a pass with nothing new writes none", async () => {
  const { board, phone, mac } = pair();
  const ids: string[] = [];
  for (let i = 0; i < 20; i++) { ids.push("c" + i); board.live.add("c" + i); board.drafts["c" + i] = { text: "words " + i, at: START + i + 1 }; }
  for (const id of ids) mac.card(id);
  await mac.open(ids);
  assert.equal(mac.writes["composedrafts"], 1, "twenty drafts taken, the drafts written once");
  assert.equal(mac.writes["composedraftsync"], 1, "and the marks written once");
  assert.equal(Object.keys(mac.drafts()).length, 20);
  assert.equal(mac.marks()["c19"].text, "words 19");
  const before = { ...mac.writes };
  await mac.select("c3");
  await mac.select();
  assert.deepEqual(mac.writes, before, "a pass that finds nothing new writes nothing");
  void phone;
});

test("a store another document of the same browser wrote is read again, and a store read twice is parsed once", async () => {
  const { mac } = pair();
  mac.card(CARD);
  await mac.open();
  mac.type(CARD, "typed here");
  assert.equal(mac.S.draftOf(CARD).text, "typed here");
  // the Mac board's phone view shares the store and writes it
  mac.store.set("composedrafts", JSON.stringify({ [CARD]: { text: "typed in the other document", files: [] } }));
  assert.equal(mac.S.draftOf(CARD).text, "typed in the other document");
  mac.store.delete("composedrafts");
  assert.equal(mac.S.draftOf(CARD), null, "an emptied store is an empty store");
  const read = mac.S.draftsRead();
  mac.store.set("composedrafts", JSON.stringify({ [CARD]: { text: "again", files: [] } }));
  assert.notEqual(mac.S.draftsRead(), read);
  assert.equal(mac.S.draftsRead(), mac.S.draftsRead(), "the same stored text is parsed once");
});

test("a step reads each store a few times and not once for each drafted card", async () => {
  const { board, mac } = pair();
  const ids: string[] = [];
  for (let i = 0; i < 60; i++) { ids.push("c" + i); board.live.add("c" + i); board.drafts["c" + i] = { text: "words " + i, at: START + i + 1 }; }
  for (const id of ids) mac.card(id);
  await mac.open(ids);
  for (const k of Object.keys(mac.reads)) mac.reads[k] = 0;
  await mac.select("c7");
  assert.ok(mac.reads["composedrafts"] <= 4, "the drafts store was read " + mac.reads["composedrafts"] + " times for sixty drafted cards");
  assert.ok(mac.reads["composedraftsync"] <= 4, "the marks store was read " + mac.reads["composedraftsync"] + " times");
  assert.deepEqual(mac.writes, { composedrafts: 1, composedraftsync: 1 }, "and nothing was written by a step that found nothing new");
});
