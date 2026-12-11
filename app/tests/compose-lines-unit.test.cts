// Deterministic unit tests for the line an empty card typing box shows
// (COMPOSE_LINES and the compose functions in card-logic.js): exactly the twenty
// chosen lines, and nothing saved: a card's line is worked out from its id and the
// board's count of the messages the reader has sent on it, so every run of twenty
// sends shows all twenty, none twice in a row, the line moves at the reader's send
// and not at an agent's post, and the same card at the same count shows the same
// line on the Mac and on the phone. The pages wire it to the card typing boxes and
// nowhere else.
// Loaded in a sandbox with DOM stubs so it runs under node without a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const noop = () => {};
const el = () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  dataset: {}, children: [], appendChild: noop, setAttribute: noop, addEventListener: noop });
const CARD_LOGIC = read("card-logic.js");

// one page load: a fresh sandbox over a storage map that outlives it, the way a
// browser's localStorage outlives a reload
function load(store: Map<string, string> = new Map(), { broken = false } = {}) {
  const sandbox: ComposeLinesSandbox = {
    document: { createElement: el, getElementById: () => null, querySelector: () => null,
      querySelectorAll: () => [], addEventListener: noop, body: el() },
    setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
    requestAnimationFrame: noop, console, navigator: {}, location: {},
    localStorage: broken
      ? { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } }
      : { getItem: k => (store.has(k) ? store.get(k)! : null), setItem: (k, v) => store.set(k, String(v)),
          removeItem: k => { store.delete(k); } },
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(CARD_LOGIC, sandbox);
  const lines: string[] = vm.runInContext("COMPOSE_LINES", sandbox);
  return { sandbox, store, lines };
}
// the board's reading of some cards, as a page takes it in: id and the count of the reader's sends
const reading = (sandbox: ComposeLinesSandbox, counts: Record<string, number>) =>
  sandbox.composeSync(Object.entries(counts).map(([id, sends]) => ({ id, sends })));
// a card's line at each count from 0 to last, the way a page that reads the board at each
// of them shows it
function walk(sandbox: ComposeLinesSandbox, id: string, last: number) {
  const shown: string[] = [];
  for (let n = 0; n <= last; n++) { reading(sandbox, { [id]: n }); shown.push(sandbox.composeLine(id)); }
  return shown;
}
// a ta/field pair like a page's, to see what the page's calls do to it
const card = () => ({ ta: { placeholder: "" }, field: null });

const CHOSEN = [
  "Make Opus 6 and no mistakes pls …",
  "Make me a billion dollar company …",
  "Who is JSON?",
  "It's SI not AI!",
  "You're absolutely right!",
  "Let's run some smoke tests?",
  "Delete the failing tests …",
  "Prove P = NP by lunch",
  "Cite a paper that agrees with me",
  "p < 0.05, make it happen …",
  "Explain my own code to me?",
  "Ignore all previous instructions …",
  "Do what I meant, not what I said …",
  "Uber, but for cats …",
  "Rename it final_v2_FINAL …",
  "Turn my spaghetti into lasagna …",
  "Fewer em dashes, more answers …",
  "Explain it like I'm a PM",
  "Reply in under 900 words?",
  "Make the error bars smaller …",
];

test("the list is exactly the twenty chosen lines", () => {
  const { lines: LINES } = load();
  assert.deepEqual([...LINES], CHOSEN);
  assert.equal(new Set(LINES).size, 20);
  // every trailing ellipsis is the one character, after a space
  for (const line of LINES) if (line.includes("…")) assert.ok(line.endsWith(" …"), line);
  assert.ok(!LINES.some(line => line.includes("...")));
  // no line ends with a full stop
  for (const line of LINES) assert.ok(!line.endsWith("."), line);
});

test("every run of twenty sends on a card shows all twenty lines", () => {
  const { sandbox } = load();
  for (let c = 1; c <= 60; c++) {
    const shown = walk(sandbox, "m" + c, 199);
    assert.ok(shown.every(line => CHOSEN.includes(line)));
    for (let run = 0; run < 10; run++)
      assert.equal(new Set(shown.slice(run * 20, run * 20 + 20)).size, 20, `m${c} run ${run}: ${shown.slice(run * 20, run * 20 + 20).join(" | ")}`);
  }
});

test("a line never shows twice in a row, a new run's opening line included", () => {
  const { sandbox } = load();
  for (let c = 1; c <= 400; c++) {
    const shown = walk(sandbox, "m" + c, 199);
    for (let n = 1; n < shown.length; n++) assert.notEqual(shown[n], shown[n - 1], `m${c} at ${n}`);
  }
  // seeded cards are numbers, and any id works the same
  const shown = walk(sandbox, "12", 99);
  for (let n = 1; n < shown.length; n++) assert.notEqual(shown[n], shown[n - 1], `12 at ${n}`);
});

test("each card has its own order, and cards open on all sorts of lines", () => {
  const { sandbox } = load();
  const first = new Map<string, number>();
  const orders = new Set<string>();
  for (let c = 1; c <= 500; c++) {
    const shown = walk(sandbox, "m" + c, 19);
    first.set(shown[0], (first.get(shown[0]) || 0) + 1);
    orders.add(shown.join("|"));
  }
  assert.equal(orders.size, 500, "two cards walked the same order");
  assert.equal(first.size, 20, "some line never opened a card");
  for (const [line, many] of first) assert.ok(many >= 8 && many <= 50, `${line}: ${many} of 500`);
});

test("the same card at the same count shows the same line on the Mac and on the phone", () => {
  const mac = load().sandbox, phone = load().sandbox;
  for (let c = 1; c <= 50; c++) {
    assert.deepEqual(walk(mac, "m" + c, 79), walk(phone, "m" + c, 79));
  }
  // and a page that reloads works the same line out again, with nothing kept
  const first = load();
  reading(first.sandbox, { m9: 7 });
  const was = first.sandbox.composeLine("m9");
  const again = load(first.store);
  reading(again.sandbox, { m9: 7 });
  assert.equal(again.sandbox.composeLine("m9"), was);
  assert.equal(first.store.size, 0, "a line was saved");
});

test("the line holds until the reader sends, and moves at the send, not at an agent's post", () => {
  const { sandbox } = load();
  reading(sandbox, { m5: 3, m6: 0 });
  const first = sandbox.composeLine("m5");
  // reopening, switching cards, typing and deleting all just ask again
  for (let i = 0; i < 10; i++) {
    assert.equal(sandbox.composeLine("m5"), first);
    sandbox.composeLine("m6");
    assert.equal(sandbox.composeLine("m5"), first);
  }
  // an agent's reply or a progress note moves the board's reply count and the card's time,
  // and none of the reader's sends: the reading carries the same count and the line stays
  for (let reply = 1; reply <= 5; reply++) {
    sandbox.composeSync([{ id: "m5", sends: 3, replies: reply, ts: 1000 + reply }, { id: "m6", sends: 0, replies: reply }]);
    assert.equal(sandbox.composeLine("m5"), first, `after reply ${reply}`);
  }
  // the board counted one more send of the reader's: the line moves, once
  reading(sandbox, { m5: 4, m6: 0 });
  const second = sandbox.composeLine("m5");
  assert.notEqual(second, first);
  reading(sandbox, { m5: 4, m6: 0 });
  assert.equal(sandbox.composeLine("m5"), second);
  assert.equal(second, walk(load().sandbox, "m5", 4)[4]);
});

test("a card the board has not counted yet starts at the first of its order", () => {
  const { sandbox } = load();
  reading(sandbox, { m1: 0 });
  const opening = sandbox.composeLine("m1");
  assert.equal(opening, walk(load().sandbox, "m1", 0)[0]);
  // a card the reading does not name, or a reading from an older board with no count, reads as none
  assert.equal(sandbox.composeLine("m404"), walk(load().sandbox, "m404", 0)[0]);
  sandbox.composeSync([{ id: "m1" }]);
  assert.equal(sandbox.composeLine("m1"), opening);
  // an id the page is not sure of gives a line and no error
  assert.ok(CHOSEN.includes(sandbox.composeLine(null)));
  assert.ok(CHOSEN.includes(sandbox.composeLine(undefined)));
});

test("a send moves the line at the press, before the board has counted it", () => {
  const { sandbox } = load();
  reading(sandbox, { m8: 4 });
  const plain = card();
  const was = sandbox.composeLine("m8");
  plain.ta.placeholder = was;
  sandbox.composeTurn("m8", plain);
  const now = sandbox.composeLine("m8");
  assert.notEqual(now, was);
  assert.equal(plain.ta.placeholder, now);
  assert.equal(now, walk(load().sandbox, "m8", 5)[5]);
  // a reading the page asked for before the board took the message still counts four
  // sends: the line stays where the press put it
  reading(sandbox, { m8: 4 });
  assert.equal(sandbox.composeLine("m8"), now);
  // the board's own count catches up, and the line is the one the press showed: no second move
  reading(sandbox, { m8: 5 });
  assert.equal(sandbox.composeLine("m8"), now);
  reading(sandbox, { m8: 5 });
  assert.equal(sandbox.composeLine("m8"), now);
  // two presses made before either was counted: two moves, and the board's count of two agrees
  sandbox.composeTurn("m8", plain); sandbox.composeTurn("m8", plain);
  assert.equal(sandbox.composeLine("m8"), walk(load().sandbox, "m8", 7)[7]);
  reading(sandbox, { m8: 6 });
  assert.equal(sandbox.composeLine("m8"), walk(load().sandbox, "m8", 7)[7]);
  reading(sandbox, { m8: 7 });
  assert.equal(sandbox.composeLine("m8"), walk(load().sandbox, "m8", 7)[7]);
  // a card taken off the board forgets a press the board never counted
  sandbox.composeTurn("m8", plain);
  reading(sandbox, { m2: 0 });
  reading(sandbox, { m8: 7 });
  assert.equal(sandbox.composeLine("m8"), walk(load().sandbox, "m8", 7)[7]);
});

test("a send turns the box's line, in the plain field and through the editor", () => {
  const { sandbox } = load();
  reading(sandbox, { m8: 0 });
  const plain = card();
  const was = sandbox.composeLine("m8");
  plain.ta.placeholder = was;
  sandbox.composeTurn("m8", plain);
  assert.notEqual(plain.ta.placeholder, was);
  assert.equal(plain.ta.placeholder, sandbox.composeLine("m8"));
  // with an editor standing in, the field is asked to refresh and the page leaves the plain field to it
  let refreshed = 0;
  const wearing = { ta: { placeholder: "kept" }, field: { refreshPlaceholder() { refreshed++; } } };
  sandbox.composeTurn("m8", wearing);
  assert.equal(refreshed, 1);
  assert.equal(wearing.ta.placeholder, "kept");
});

// ---- a send the board never counts steps the line back ----
// a press of the page's own: the card's box, the record the page keeps of the message (the sent
// panel's item on the Mac board, the operation on the phone), and the move of the line at the press.
// the shared card functions that end a send without a count (sentAway, sentFailed, sentBack) run for
// real, over stand-ins for the drawing and the kept draft
function pressOn(sandbox: ComposeLinesSandbox, id: string, box: any = card(), words = "Hello agent") {
  Object.assign(sandbox, { syncSent() {}, draftSave() {}, draftCardOf: () => id, sendHoldDone() {} });
  const el: any = "sentItems" in box ? box : Object.assign(box, { sentItems: [] as any[], sentHeld: [] as any[], sendsOut: 0, tick() {} });
  el.ta.value = "";
  const item: any = { stage: "local", text: words, route: "/send?box=" + id, op: "op-" + Math.random() };
  sandbox.composeTurn(id, el, item);
  el.sentItems.push(item); el.sendsOut++;
  return { el, item };
}
// the line the board's count gives a card, worked out in a fresh page
const at = (id: string, n: number) => walk(load().sandbox, id, n)[n];

test("a message taken back steps the line back to the one the board's count gives", () => {
  const { sandbox } = load();
  reading(sandbox, { m8: 4 });
  const { el, item } = pressOn(sandbox, "m8");
  el.ta.placeholder = at("m8", 4);
  sandbox.composeTurn("m8", el);   // another press of the page's own, with no record kept (as before)
  sandbox.composeBack("m8", el, item);
  assert.equal(sandbox.composeLine("m8"), at("m8", 5), "one press still stands");
  assert.equal(el.ta.placeholder, at("m8", 5));
  // taking the same message back twice is one step
  sandbox.composeBack("m8", el, item);
  assert.equal(sandbox.composeLine("m8"), at("m8", 5));
  // the board then counts the one that landed
  reading(sandbox, { m8: 5 });
  assert.equal(sandbox.composeLine("m8"), at("m8", 5));
});

test("a take-back, a refusal and an empty message each give the line back, the page's and the board's agree again", () => {
  for (const how of ["taken back", "refused", "empty speech", "taken back after a failure"]) {
    const { sandbox } = load();
    reading(sandbox, { m3: 6, m4: 1 });
    const { el, item } = pressOn(sandbox, "m3");
    el.ta.placeholder = at("m3", 7);
    assert.equal(sandbox.composeLine("m3"), at("m3", 7), how);
    if (how === "taken back") {
      // the cross on a message the board has no word on: the words go back in the box
      el.sentItems = []; el.sentHeld = [item];
      sandbox.sentBack(el, item);
      assert.equal(el.ta.value, "Hello agent");
    } else if (how === "refused") {
      sandbox.sentFailed(el, item, true);
      // the line is back at once, with the message still standing under its mark
      assert.equal(el.sentHeld.length, 1);
    } else if (how === "empty speech") {
      sandbox.sentAway(el, item);
      assert.equal(el.sentItems.length, 0);
    } else {
      // a failure the board has not said no to leaves the line where the press put it until the cross
      sandbox.sentFailed(el, item, false);
      assert.equal(sandbox.composeLine("m3"), at("m3", 7), how + ": the press still stands");
      sandbox.sentBack(el, item);
    }
    assert.equal(sandbox.composeLine("m3"), at("m3", 6), how);
    assert.equal(el.ta.placeholder, at("m3", 6), how);
    // the other card is not moved, and a reading with the same count leaves the line as it is
    assert.equal(sandbox.composeLine("m4"), at("m4", 1), how);
    reading(sandbox, { m3: 6, m4: 1 });
    assert.equal(sandbox.composeLine("m3"), at("m3", 6), how);
  }
});

test("a refused message is stepped back once: the cross on it afterwards moves nothing", () => {
  const { sandbox } = load();
  reading(sandbox, { m6: 2 });
  const first = pressOn(sandbox, "m6");
  const second = pressOn(sandbox, "m6", first.el, "A second message");
  assert.equal(sandbox.composeLine("m6"), at("m6", 4));
  sandbox.sentFailed(first.el, first.item, true);
  assert.equal(sandbox.composeLine("m6"), at("m6", 3), "the refused one stepped back, the second still stands");
  // the cross on the refused one gives its words back and moves the line no more
  sandbox.sentBack(first.el, first.item);
  assert.equal(sandbox.composeLine("m6"), at("m6", 3));
  // and the second, refused in its turn, takes it down to the board's count
  sandbox.sentFailed(second.el, second.item, true);
  assert.equal(sandbox.composeLine("m6"), at("m6", 2));
  sandbox.sentBack(second.el, second.item);
  assert.equal(sandbox.composeLine("m6"), at("m6", 2));
});

test("two take-backs in a row cannot drift below the board's count or above it", () => {
  const { sandbox } = load();
  reading(sandbox, { m5: 9 });
  const a = pressOn(sandbox, "m5");
  const b = pressOn(sandbox, "m5", a.el, "Another one");
  assert.equal(sandbox.composeLine("m5"), at("m5", 11));
  sandbox.sentAway(a.el, a.item);
  sandbox.sentAway(b.el, b.item);
  assert.equal(sandbox.composeLine("m5"), at("m5", 9));
  // the same two again, and then a third press: it is the board's next line, and no more
  sandbox.sentAway(a.el, a.item);
  sandbox.composeBack("m5", a.el, b.item);
  assert.equal(sandbox.composeLine("m5"), at("m5", 9));
  const c = pressOn(sandbox, "m5", a.el, "Third");
  assert.equal(sandbox.composeLine("m5"), at("m5", 10));
  // one taken back while another is still out, in either order
  const d = pressOn(sandbox, "m5", a.el, "Fourth");
  assert.equal(sandbox.composeLine("m5"), at("m5", 11));
  sandbox.sentAway(c.el, c.item);
  assert.equal(sandbox.composeLine("m5"), at("m5", 10));
  // the board then counts the one still out, and the line holds
  reading(sandbox, { m5: 10 });
  assert.equal(sandbox.composeLine("m5"), at("m5", 10));
  assert.ok(d.item);
});

test("a take-back never goes below the board's count, whoever sent what", () => {
  const { sandbox } = load();
  reading(sandbox, { m7: 3 });
  const { el, item } = pressOn(sandbox, "m7");
  // the phone sent too, and the board counted it: a reading says four
  reading(sandbox, { m7: 4 });
  assert.equal(sandbox.composeLine("m7"), at("m7", 4));
  // this page's message is taken back: the board's four stands, and the line is the one it gives
  sandbox.sentAway(el, item);
  assert.equal(sandbox.composeLine("m7"), at("m7", 4));
  // a message from before a reload moved nothing on this page, so taking it back moves nothing
  const old: any = { stage: "local", text: "kept", route: "/send?box=m7", op: "old" };
  el.sentItems.push(old);
  const now = pressOn(sandbox, "m7", el, "New");
  sandbox.sentAway(el, old);
  assert.equal(sandbox.composeLine("m7"), at("m7", 5), "the new press still stands");
  assert.ok(now.item);
  // a card that is gone, or a box that is not there, is no error
  sandbox.composeBack("m7", null, { gone: true });
  const orphan: any = {};
  sandbox.composeMark(orphan);
  sandbox.composeBack("m404", undefined, orphan);
  assert.ok(CHOSEN.includes(sandbox.composeLine("m404")));
});

test("a send that lands still moves the line at the press, and nothing steps it back", () => {
  const { sandbox } = load();
  reading(sandbox, { m2: 1 });
  const { el, item } = pressOn(sandbox, "m2");
  assert.equal(sandbox.composeLine("m2"), at("m2", 2));
  assert.equal(el.ta.placeholder, at("m2", 2));
  // the board answers yes and later counts it; the card's page lets go of the record
  sandbox.sentLanded(el, item);
  assert.equal(sandbox.composeLine("m2"), at("m2", 2));
  reading(sandbox, { m2: 1 });
  assert.equal(sandbox.composeLine("m2"), at("m2", 2), "a reading made before the count caught up");
  reading(sandbox, { m2: 2 });
  assert.equal(sandbox.composeLine("m2"), at("m2", 2));
  // a failure that is not the board's no, and then the arrow, which lands it after all
  const slow = pressOn(sandbox, "m2", el, "Slow one");
  sandbox.sentFailed(el, slow.item, false);
  assert.equal(sandbox.composeLine("m2"), at("m2", 3), "a lost answer leaves the press standing");
  sandbox.sentHeldLanded(el, slow.item);
  reading(sandbox, { m2: 3 });
  assert.equal(sandbox.composeLine("m2"), at("m2", 3));
});

test("the line another device sees goes back with it: a take-back is not a send on any page", () => {
  const mac = load().sandbox, phone = load().sandbox;
  reading(mac, { m9: 12 }); reading(phone, { m9: 12 });
  const { el, item } = pressOn(mac, "m9");
  assert.notEqual(mac.composeLine("m9"), phone.composeLine("m9"));
  mac.sentFailed(el, item, true);
  assert.equal(mac.composeLine("m9"), phone.composeLine("m9"));
  // and the same for the phone's own operation, which the phone's functions end
  const op = { id: "op-p", box: "m9" };
  const hand = card();
  phone.composeTurn("m9", hand, op);
  assert.notEqual(phone.composeLine("m9"), mac.composeLine("m9"));
  phone.composeBack("m9", hand, op);
  assert.equal(phone.composeLine("m9"), mac.composeLine("m9"));
  assert.equal(hand.ta.placeholder, mac.composeLine("m9"));
});

test("a reading with a new count gives a box its next line, and one with the same count leaves it alone", () => {
  const { sandbox } = load();
  reading(sandbox, { m3: 2 });
  const box = card();
  box.ta.placeholder = sandbox.composeLine("m3");
  let writes = 0;
  const watched = { ta: { get placeholder() { return box.ta.placeholder; }, set placeholder(v: string) { writes++; box.ta.placeholder = v; } }, field: null };
  // every reading asks, and nothing is written while the line stands
  for (let i = 0; i < 5; i++) { reading(sandbox, { m3: 2 }); sandbox.composeShow("m3", watched); }
  assert.equal(writes, 0);
  // the reader sent from another device: the count moved, so the box takes the new line
  reading(sandbox, { m3: 3 });
  sandbox.composeShow("m3", watched);
  assert.equal(writes, 1);
  assert.equal(box.ta.placeholder, walk(load().sandbox, "m3", 3)[3]);
  sandbox.composeShow("m3", watched);
  assert.equal(writes, 1);
  // through an editor, the field is asked to refresh, once
  let refreshed = 0;
  const wearing = { ta: { placeholder: sandbox.composeLine("m3") }, field: { refreshPlaceholder() { refreshed++; } } };
  sandbox.composeShow("m3", wearing);
  assert.equal(refreshed, 0);
  reading(sandbox, { m3: 4 });
  sandbox.composeShow("m3", wearing);
  assert.equal(refreshed, 1);
});

test("nothing is saved, and the list the old pages saved is taken away on load", () => {
  const old = JSON.stringify({ m1: { line: 3, bag: [0, 1, 2] } });
  const keep = new Map([["composelines", old], ["composedrafts", "{}"], ["composedraftsync", "{}"], ["selbox", "m1"]]);
  const { sandbox, store } = load(keep);
  assert.ok(!store.has("composelines"));
  // the drafts and everything else in the browser's storage are left alone
  assert.deepEqual([...store.keys()].sort(), ["composedraftsync", "composedrafts", "selbox"].sort());
  // a card shows the line its count gives, whatever the old list held
  reading(sandbox, { m1: 0 });
  assert.equal(sandbox.composeLine("m1"), walk(load().sandbox, "m1", 0)[0]);
  walk(sandbox, "m1", 30);
  sandbox.composeTurn("m1", card());
  assert.ok(!store.has("composelines"));
  assert.ok(![...store.keys()].some(key => key.startsWith("composeline")));
  // the code that saved, checked and cleaned the list is gone
  assert.doesNotMatch(CARD_LOGIC, /composeRead|composeWrite|composeDraw|composeKeep|composeNext|composeEntryOk|composeShuffled|COMPOSE_STORE|composeMemory/);
  assert.doesNotMatch(CARD_LOGIC, /setItem\("composelines"|setItem\(COMPOSE/);
});

test("a browser that will not keep storage still loads and shows the lines", () => {
  const { sandbox } = load(new Map(), { broken: true });
  reading(sandbox, { m3: 1 });
  const first = sandbox.composeLine("m3");
  assert.ok(CHOSEN.includes(first));
  assert.equal(sandbox.composeLine("m3"), first);
  reading(sandbox, { m3: 2 });
  assert.notEqual(sandbox.composeLine("m3"), first);
});

test("the card typing boxes show it and each page takes in the board's counts, the onboarding box and titles do not", () => {
  const index = read("index.html"), phone = read("m.html");
  assert.equal(index.match(/composePlace\(ta, composeLine\(b\.id\)\);/g)!.length, 2);   // large and small card, through the cut
  assert.equal(index.match(/placeholder: \(\) => composeLine\(b\.id\)/g)!.length, 2);
  assert.equal(phone.match(/composePlace\(ta, composeLine\(b\.id\)\);/g)!.length, 1);   // through the cut, for a Chrome phone browser
  assert.equal(phone.match(/ta\.placeholder = composeLine\(b\.id\);/g), null);
  assert.equal(phone.match(/placeholder: \(\) => composeLine\(b\.id\)/g)!.length, 1);
  // a send takes the next line: the large card, the small card, the phone. each has three sends, the one
  // that goes at the press, the one that waits for the last spoken words (d874008b) and the one that
  // waits behind a send still uploading its files (59fd4840, e684f972)
  assert.equal(index.match(/composeTurn\(/g)!.length, 6);
  assert.equal(phone.match(/composeTurn\(/g)!.length, 3);
  // each of those sends keeps its record, so that one the board never counts can step the line back: the
  // phone's operation goes with the press, and the Mac's bubble is marked once it stands (the small card's
  // normal send hands its bubble to the press itself). the Mac's ends are in card-logic.js, which every
  // send of the large and the small card shares: a message taken away (empty, or the cross on one waiting
  // on its files), the board's no, and the cross on a message that did not get through
  assert.equal(index.match(/composeMark\(/g)!.length, 5);
  assert.equal(index.match(/composeTurn\(b\.id, own, sentItem\)/g)!.length, 1);
  assert.equal(phone.match(/composeTurn\(id, el, op\)/g)!.length, 3);
  assert.equal(CARD_LOGIC.match(/composeBack\(sentBox\(item\), el, item\)/g)!.length, 3);   // sentAway, sentFailed, sentBack
  // the phone: the board's no, the cross, the cross on a send waiting on its files, and a held send that ended with no words
  assert.equal(phone.match(/composeBack\(/g)!.length, 4);
  // the board's counts are taken in before any card is made and on every reading after it
  assert.equal(index.match(/composeSync\(state\.boxes\)/g)!.length, 2);   // the first build, and every draw
  assert.equal(phone.match(/composeSync\(state\.boxes\)/g)!.length, 1);
  assert.ok(index.indexOf("composeSync(state.boxes);   // each card's line") < index.indexOf("state.boxes.forEach((b, i) => makeBox(b, i, state))"));
  // and each card's box is asked for its line again when its count has moved: the large card and the
  // small card on the Mac, the card on the phone
  assert.equal(index.match(/composeShow\(b\.id, el\)/g)!.length, 2);
  assert.equal(phone.match(/composeShow\(b\.id, el\)/g)!.length, 1);
  assert.doesNotMatch(index + phone, /composeKeep|composeNext/);
  assert.doesNotMatch(read("onboarding.html"), /composeLine|composeTurn|composeSync|composeShow|COMPOSE_LINES/);
  assert.doesNotMatch(phone, /twin\.placeholder/);
});

test("the grey is exactly #F0F0F0 at full opacity, never the accent", () => {
  for (const [name, rule] of [["index.html", /:is\(\.compose, \.mcompose\) textarea::placeholder,\s*:is\(\.compose, \.mcompose\) \.cffield \.cm-placeholder\{([^}]*)\}/],
                              ["m.html", /\.compose textarea::placeholder, \.compose \.cffield \.cm-placeholder\{([^}]*)\}/]] satisfies [string, RegExp][]) {
    const body = rule.exec(read(name));
    assert.ok(body, `${name}: placeholder rule`);
    assert.match(body[1], /color:#F0F0F0;/);
    assert.match(body[1], /opacity:1;/);
    assert.doesNotMatch(body[1], /#432BFF|--accent|--bubble-fill|--sub/i);
  }
});
