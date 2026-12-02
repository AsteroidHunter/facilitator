// The page never writes into a card the board sent. The cards of a reading are the board's own, frozen
// and shared from one reading to the next; what the page lays over a card (a held tap, a send held grey,
// a held pin, a held made-up name, the magic box's cross) is written through cardWrite in card-logic.js,
// which puts a copy in the card's place in that reading's list and counts the write. Node-only:
// card-logic.js whole, run in a window of doubles, every card of the reading frozen deeply (the card and
// every object and list in it), so a write that slips past cardWrite throws or changes a card the test
// then finds changed. Every card and message is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const LOGIC = fs.readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8");

interface Card { id: string; [field: string]: any }
interface Reading { boxes: Card[]; now: number; fetchedAt: number }
interface Win { [name: string]: any }

const card = (id: string, extra: Partial<Card> = {}): Card => ({ id, project: "lane", bucket: "meta", title: "card " + id,
  state: "yours", ball: "you", replies: 1, agentTs: 1, ts: 1, pending: 0, done: false, parked: false, docked: false,
  pinnedTs: 0, answered: [{ id: "r1", text: "an answer" }], replyRefs: [{ title: "card b" }], magic: { open: true, rev: 1 }, ...extra });
// the board's card as the page is handed it: frozen, and every object and list in it
function deepFreeze<T>(value: T): T{
  if (value && typeof value === "object" && !Object.isFrozen(value)){
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}
// a reading as the page is handed it: its own list of the board's frozen cards
const reading = (asked: number, ...cards: Card[]): Reading => ({ boxes: cards.map(c => deepFreeze(c)), now: asked / 1000, fetchedAt: asked });
const before = (cards: Card[]) => cards.map(c => JSON.stringify(c));

function page(state: Reading){
  const drawn: Reading[] = [];
  const node = () => ({ classList: { toggle(){}, add(){}, remove(){}, contains: () => false }, dataset: {}, style: {},
    setAttribute(){}, addEventListener(){}, set innerHTML(v: string){} });
  const sandbox: Win = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Object, Array, Set, Map, Math, JSON, parseFloat, String, Number,
    document: { createElement: node, body: node() },
    localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: (text: string) => String(text || "") },
    // a request that is never answered: the holds stand as the press left them
    fetch: () => new Promise(() => {}),
    els: {}, lastState: state, selectedId: null, activeProject: "lane", lastSel: {},
    apply: (s: Reading) => { drawn.push(s); },
    poll(){},
  };
  vm.createContext(sandbox);
  vm.runInContext(LOGIC, sandbox, { filename: "card-logic.js" });
  for (const b of state.boxes) sandbox.els[b.id] = { box: node(), metaNote: node(), meta: node(), sentItems: [] };
  const written = (): number => vm.runInContext("cardsWritten", sandbox);
  // the page's own constants and lets are not properties of its window: read by name
  const inside = (name: string): any => vm.runInContext(name, sandbox);
  // a reading taken as both pages take it: the holds laid over it, then it is the one the page holds
  const take = (next: Reading) => { sandbox.holdFlags(next); sandbox.lastState = next; return next; };
  return { ctx: sandbox, state, drawn, written, inside, take };
}

test("cardWrite puts a copy of a frozen card in its place, and leaves a card the page already copied as it is", () => {
  const state = reading(100, card("a"), card("b"));
  const { ctx, written } = page(state);
  const [a, b] = state.boxes;
  const copy = ctx.cardWrite(state, a);
  assert.notEqual(copy, a, "a frozen card was handed back to be written into");
  assert.equal(state.boxes[0], copy, "the copy is not in the card's place");
  assert.equal(state.boxes[1], b, "another card was touched");
  assert.ok(!Object.isFrozen(copy));
  assert.notEqual(copy.magic, a.magic, "the magic box is shared with the board's card, which the cross writes into");
  assert.equal(JSON.stringify(copy), JSON.stringify(a));
  assert.equal(written(), 1);
  // a copy the page already made is written in place, and the write is counted all the same
  assert.equal(ctx.cardWrite(state, copy), copy);
  assert.equal(written(), 2);
  // a card that is not there is handed back, as it is
  assert.equal(ctx.cardWrite(state, undefined), undefined);
  assert.equal(ctx.cardWrite(null, { id: "loose" }).id, "loose");
});

test("a tap held on a card: the frozen card is left as it was, a copy carries the tap, and a redraw does not judge it again", () => {
  const state = reading(100, card("a"), card("b"));
  const p = page(state);
  const [a, b] = state.boxes;
  const was = before(state.boxes);
  const count = p.written();
  p.ctx.setFlag("a", "dock", true);
  assert.notEqual(p.state.boxes[0], a, "the card holding the tap is the board's own");
  assert.equal(p.state.boxes[0].docked, true, "the tap is not on the card");
  assert.equal(p.state.boxes[1], b, "a card nothing was tapped on was copied");
  assert.deepEqual(before([a, b]), was, "a frozen card changed");
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.answered[0]), "the board's card was unfrozen");
  assert.ok(p.written() > count, "the write was not counted");
  // a redraw of the same reading finds the copy the hold wrote, and the board's word kept aside is not overwritten with it
  const copy = p.state.boxes[0];
  p.ctx.holdFlags(p.state);
  assert.equal(p.state.boxes[0], copy, "a redraw copied the card again");
  assert.equal(p.inside("flagHolds")["a/dock"].truth.docked, false, "a redraw took the page's own tap for the board's word");
  // a write in place into the copy is counted too
  const again = p.written();
  p.ctx.holdFlags(p.state);
  assert.ok(p.written() > again);
  // a new reading brings the board's card, which is fresh: judged as ever, and the tap laid over a new copy
  const next = reading(200, card("a"), card("b"));
  p.take(next);
  assert.equal(p.inside("flagHolds")["a/dock"].truth.docked, false, "the new reading's word was not read");
  assert.notEqual(next.boxes[0], copy);
  assert.equal(next.boxes[0].docked, true);
  assert.ok(Object.isFrozen(deepFreeze(card("z"))));
});

test("a tap held on a card ends with the board agreeing, or with the card gone, and the board's own card stands again", () => {
  const p = page(reading(100, card("a"), card("b")));
  p.ctx.setFlag("a", "dock", true);
  // the tap has reached the board (the hold is neither owed nor out) and the board's word is asked for after it
  Object.assign(p.inside("flagHolds")["a/dock"], { owed: false, sending: 0, guard: 0 });
  // the board agrees: the hold is over and the card in the list is the board's own, frozen
  const agrees = reading(300, card("a", { docked: true }), card("b"));
  p.take(agrees);
  assert.equal(p.inside("flagHolds")["a/dock"], undefined, "the hold outlived the board's agreement");
  assert.equal(agrees.boxes[0].docked, true);
  assert.ok(Object.isFrozen(agrees.boxes[0]), "the board's card was replaced by a copy once the hold was over");
  // the card is gone: the tap goes with it, and nothing throws
  const q = page(reading(100, card("a"), card("b")));
  q.ctx.setFlag("a", "park", true);
  assert.doesNotThrow(() => q.take(reading(400, card("b"))));
  assert.equal(q.inside("flagHolds")["a/park"], undefined);
});

test("a hold's end gives the board's word back to the copy it wrote, and counts that write", () => {
  const state = reading(100, card("a"), card("b"));
  const p = page(state);
  const original = state.boxes[0];
  p.ctx.setFlag("a", "dock", true);
  const copy = p.state.boxes[0];
  assert.equal(copy.docked, true);
  const count = p.written();
  p.ctx.dropFlag("a/dock");
  assert.equal(copy.docked, false, "the board's word was not put back");
  assert.ok(p.written() > count, "the write-back was not counted");
  assert.equal(original.docked, false);
  assert.ok(Object.isFrozen(original));
});

test("a send held grey: the frozen card is left as it was, a copy carries the grey, and the press and the end write into the copy", () => {
  const state = reading(100, card("a"), card("b"));
  const p = page(state);
  const [a, b] = state.boxes;
  const was = before(state.boxes);
  const count = p.written();
  p.ctx.sendHoldPress("a", "op1");
  const copy = p.state.boxes[0];
  assert.notEqual(copy, a, "the card holding the grey is the board's own");
  assert.equal(copy.state, "queued");
  assert.equal(copy.ball, "me");
  assert.equal(p.state.boxes[1], b);
  assert.deepEqual(before([a, b]), was, "a frozen card changed");
  assert.ok(p.written() > count);
  // a redraw of the same reading finds the copy and does not judge the card again: the board's word on it stays the one it brought
  const seen = p.inside("sendHolds").a.seen;
  p.state.fetchedAt = 250;
  p.ctx.holdFlags(p.state);
  assert.equal(p.state.boxes[0], copy);
  assert.equal(p.inside("sendHolds").a.seen, seen, "a redraw was read as a reading of the board's");
  // a second press stamps the copy it wrote, in place
  const stamped = p.written();
  p.ctx.sendHoldPress("a", "op2");
  assert.ok(p.written() > stamped, "the stamp was not counted");
  assert.equal(copy.ts, p.inside("sendHolds").a.stamp);
  // a new reading is the board's word: fresh, judged, and the grey laid over a new copy
  const next = reading(300, card("a"), card("b"));
  p.take(next);
  assert.equal(p.inside("sendHolds").a.seen, 300);
  assert.notEqual(next.boxes[0], copy);
  assert.equal(next.boxes[0].state, "queued");
  // the sends are refused: the card is given back as the board had it, written into the copy
  const end = p.written();
  p.ctx.sendHoldDone("a", "op1", false);
  p.ctx.sendHoldDone("a", "op2", false);
  assert.equal(p.inside("sendHolds").a, undefined);
  assert.equal(next.boxes[0].state, "yours", "the board's word was not put back");
  assert.ok(p.written() > end, "the write-back was not counted");
  assert.equal(a.state, "yours");
  assert.ok(Object.isFrozen(a));
});

test("a send held grey ends with the board's word, or with the card gone, and the board's own card stands again", () => {
  const p = page(reading(100, card("a"), card("b")));
  p.ctx.sendHoldPress("a", "op1");
  p.ctx.sendHoldDone("a", "op1", true);   // the board has it: the hold waits for a reading asked after
  assert.ok(p.inside("sendHolds").a);
  const answered = reading(Date.now() + 5000, card("a", { state: "queued", pending: 1, ball: "agent" }), card("b"));
  p.take(answered);
  assert.equal(p.inside("sendHolds").a, undefined, "the hold outlived the board's word");
  assert.ok(Object.isFrozen(answered.boxes[0]), "the board's card was replaced by a copy once the hold was over");
  const q = page(reading(100, card("a"), card("b")));
  q.ctx.sendHoldPress("a", "op1");
  assert.doesNotThrow(() => q.take(reading(400, card("b"))));
  assert.equal(q.inside("sendHolds").a, undefined);
});

test("a pin held on a card: the frozen card is left as it was, a copy carries the pin, and the end writes the board's word back", () => {
  const state = reading(100, card("a"), card("b"));
  const p = page(state);
  const [a, b] = state.boxes;
  const was = before(state.boxes);
  const count = p.written();
  p.ctx.setPin("a", true);
  const copy = p.state.boxes[0];
  assert.notEqual(copy, a, "the card holding the pin is the board's own");
  assert.ok(copy.pinnedTs > 0, "the pin is not on the card");
  assert.equal(p.state.boxes[1], b);
  assert.deepEqual(before([a, b]), was, "a frozen card changed");
  assert.ok(p.written() > count);
  // a redraw finds the copy again and does not take the page's own pin for the board's word
  p.ctx.holdFlags(p.state);
  assert.equal(p.state.boxes[0], copy);
  assert.equal(p.inside("pinHolds").a.truth, 0, "a redraw took the page's own pin for the board's word");
  // a new reading is the board's word, and the pin is laid over a new copy
  const next = reading(200, card("a"), card("b"));
  p.take(next);
  assert.notEqual(next.boxes[0], copy);
  assert.ok(next.boxes[0].pinnedTs > 0);
  assert.equal(p.inside("pinHolds").a.truth, 0);
  // the hold is dropped: the board's word goes back into the copy, and the write is counted
  const end = p.written();
  p.ctx.dropPin("a");
  assert.equal(next.boxes[0].pinnedTs, 0, "the board's word was not put back");
  assert.ok(p.written() > end);
  assert.equal(a.pinnedTs, 0);
  assert.ok(Object.isFrozen(a));
});

test("a pin held on a card ends with the board agreeing, or with the card gone, and the board's own card stands again", () => {
  const p = page(reading(100, card("a"), card("b")));
  p.ctx.setPin("a", true);
  // the board agrees (the hold has been sent, and the board's word is asked for after)
  Object.assign(p.inside("pinHolds").a, { settled: true, sending: 0, guard: 0 });
  const agrees = reading(300, card("a", { pinnedTs: 50 }), card("b"));
  p.take(agrees);
  assert.equal(p.inside("pinHolds").a, undefined, "the hold outlived the board's word");
  assert.ok(Object.isFrozen(agrees.boxes[0]), "the board's card was replaced by a copy once the hold was over");
  const q = page(reading(100, card("a"), card("b")));
  q.ctx.setPin("a", true);
  assert.doesNotThrow(() => q.take(reading(400, card("b"))));
  assert.equal(q.inside("pinHolds").a, undefined);
});

test("a made-up name held on a card: the frozen card is left as it was, a copy carries the name, and a redraw leaves that copy", () => {
  const state = reading(100, card("a", { title: "" }), card("b"));
  const p = page(state);
  const [a, b] = state.boxes;
  const was = before(state.boxes);
  const count = p.written();
  p.ctx.madeUpHold("a", "Toadstool Fae Council");
  const copy = p.state.boxes[0];
  assert.notEqual(copy, a, "the card holding the name is the board's own");
  assert.equal(copy.title, "Toadstool Fae Council");
  assert.equal(p.state.boxes[1], b);
  assert.deepEqual(before([a, b]), was, "a frozen card changed");
  assert.ok(p.written() > count);
  // a redraw of the same reading finds the record it wrote the name into, and does not copy it again
  const settled = p.written();
  p.ctx.holdFlags(p.state);
  assert.equal(p.state.boxes[0], copy);
  assert.equal(p.written(), settled, "a redraw wrote the name again");
  // a new reading still brings the card nameless: the name goes on a new copy
  const next = reading(200, card("a", { title: "" }), card("b"));
  p.take(next);
  assert.notEqual(next.boxes[0], copy);
  assert.equal(next.boxes[0].title, "Toadstool Fae Council");
  assert.equal(next.boxes[1].title, "card b");
  assert.ok(Object.isFrozen(next.boxes[1]));
  // the board names the card: the hold is over, and the board's card stands as it came
  const named = reading(300, card("a", { title: "Real name" }), card("b"));
  p.take(named);
  assert.ok(Object.isFrozen(named.boxes[0]), "the board's card was replaced by a copy once it named it");
  assert.equal(named.boxes[0].title, "Real name");
  assert.equal(p.inside("madeUpShown").has("a"), false);
  // the card is gone: the name goes with it, and nothing throws
  const q = page(reading(100, card("a", { title: "" }), card("b")));
  q.ctx.madeUpHold("a", "Willow Wisp Detour");
  assert.doesNotThrow(() => q.take(reading(400, card("b"))));
  assert.equal(q.inside("madeUpShown").has("a"), false);
});

test("the card on a reading with none of a page's holds is left exactly as the board sent it, every card the same object", () => {
  const state = reading(100, card("a"), card("b"), card("c"));
  const p = page(state);
  const cards = [...state.boxes];
  const count = p.written();
  p.ctx.holdFlags(state);
  assert.deepEqual(state.boxes, cards);
  state.boxes.forEach((b, i) => assert.equal(b, cards[i], "a card with no hold on it was copied"));
  assert.equal(p.written(), count, "a pass with nothing held counted a write");
});
