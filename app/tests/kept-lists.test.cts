// What the page works out once for a list of cards and shares (card-logic.js): the sorted pool (poolOf),
// a section of it (viewPoolFor), the pinned strip (pinnedStrip), the index of cards by number the links read
// (stateBoxOf) and a card's green (ticketGreen). Each is kept for the list of cards it was made from, so one
// reading shares one sort, and made again when anything it reads besides the cards moves: the open project,
// the page's scope, the held order, the waiting order setting, a write into a card (cardWrite). Node-only:
// card-logic.js whole in a window of doubles, on a fixture of 300 invented cards with question cards, pins
// and every section, the cards frozen as the board's are. Every kept answer is checked against what the
// plain function gives for the same list.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const LOGIC = fs.readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8");

interface Card { id: string; [field: string]: any }
interface Reading { boxes: Card[]; now: number; fetchedAt: number }
interface Win { [name: string]: any }

// invented cards from a fixed seed: most in the open project, some elsewhere, in two workspaces, in every
// section, some pinned, some asking about another card
function fixture(count = 300): Card[]{
  let seed = 7;
  const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const cards: Card[] = [];
  for (let i = 0; i < count; i++){
    const kind = next(9);
    const card: Card = { id: "c" + i, project: next(6) ? "lane" : "other", ws: 1 + next(2), bucket: "meta", title: "card " + i,
      state: "yours", ball: "you", replies: 1, agentTs: 100 + next(500), ts: 100 + next(500), pending: 0, done: false, parked: false, docked: false, pinnedTs: 0 };
    if (kind === 1) Object.assign(card, { state: "queued", ball: "me" });
    if (kind === 2) Object.assign(card, { state: "working", ball: "me" });
    if (kind === 3) Object.assign(card, { state: "new", ball: "me", replies: 0, agentTs: 0 });
    if (kind === 4) Object.assign(card, { state: "done", done: true, doneTs: 100 + next(500) });
    if (kind === 5) Object.assign(card, { state: "parked", parked: true, parkedTs: 100 + next(500) });
    if (kind === 6) Object.assign(card, { docked: true, dockedTs: 100 + next(500) });
    if (kind === 7) Object.assign(card, { state: "queued", ball: "me", settled: 1 });
    if (next(12) === 0) card.pinnedTs = 1000 + next(500);
    if (i > 3 && next(10) === 0) card.asks = { to: "c" + (i - 1 - next(3)), ts: 100 + next(500) };
    cards.push(card);
  }
  return cards;
}
const freezeCards = (cards: Card[]) => cards.map(c => Object.freeze({ ...c }) as Card);
// a reading as the page is handed it: a list of its own, holding the board's frozen cards
const reading = (cards: Card[], asked = 100): Reading => ({ boxes: freezeCards(cards), now: asked, fetchedAt: asked * 1000 });

function page(state: Reading){
  const node = () => ({ classList: { toggle(){}, add(){}, remove(){}, contains: () => false }, dataset: {}, style: {},
    setAttribute(){}, addEventListener(){}, set innerHTML(v: string){} });
  const sandbox: Win = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Object, Array, Set, Map, WeakMap, Math, JSON, parseFloat, String, Number,
    document: { createElement: node, body: node() },
    localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: (text: string) => String(text || "") },
    fetch: () => new Promise(() => {}),
    els: {}, lastState: state, selectedId: null, activeProject: "lane", lastSel: {},
    apply(){}, poll(){},
  };
  vm.createContext(sandbox);
  vm.runInContext(LOGIC, sandbox, { filename: "card-logic.js" });
  const inside = (code: string): any => vm.runInContext(code, sandbox);
  return { ctx: sandbox, state, inside };
}
const ids = (list: readonly Card[]): string[] => [...list].map(b => b.id);
const VIEWS = ["todo", "docked", "deferred", "done"];

test("the sorted pool is made once for a list and a key, shared, frozen, and equal to what the plain sort gives", () => {
  const p = page(reading(fixture()));
  const pool = p.ctx.poolOf(p.state);
  assert.equal(p.ctx.poolOf(p.state), pool, "the same list and key made the sort again");
  assert.ok(Object.isFrozen(pool), "the shared list can be changed");
  assert.deepEqual(ids(pool), ids(p.ctx.sortedPool(p.state)), "the kept pool is not the sort of the list");
  assert.ok(pool.length > 150 && pool.some((b: Card) => b.asks) && pool.some((b: Card) => b.pinnedTs), "the fixture has no question cards or pins");
  // with no order held, the real order is the same one
  assert.equal(p.ctx.poolOf(p.state, true), pool);
  // another reading is another list: its own sort
  const other = reading(fixture());
  p.ctx.lastState = other;
  assert.notEqual(p.ctx.poolOf(other), pool);
  assert.deepEqual(ids(p.ctx.poolOf(other)), ids(pool));
});

test("the sorted pool is made again, and correctly, when the open project, the workspace, the waiting order or a write into a card changes", () => {
  const p = page(reading(fixture()));
  const was = p.ctx.poolOf(p.state);
  // another project
  p.ctx.activeProject = "other";
  const other = p.ctx.poolOf(p.state);
  assert.notEqual(other, was);
  assert.deepEqual(ids(other), ids(p.ctx.sortedPool(p.state)));
  assert.ok(other.every((b: Card) => b.project === "other"));
  p.ctx.activeProject = "lane";
  assert.equal(p.ctx.poolOf(p.state), was, "the project's list is made afresh coming back");
  // another workspace, as the board scopes its list
  p.inside("var openWs = 1; poolScope = () => b => b.ws === openWs; poolScopeKey = () => String(openWs)");
  const ws1 = p.ctx.poolOf(p.state);
  assert.notEqual(ws1, was);
  assert.ok(ws1.length > 0 && ws1.length < was.length && ws1.every((b: Card) => b.ws === 1));
  assert.deepEqual(ids(ws1), ids(p.ctx.sortedPool(p.state)));
  p.inside("openWs = 2");
  const ws2 = p.ctx.poolOf(p.state);
  assert.notEqual(ws2, ws1);
  assert.ok(ws2.length > 0 && ws2.every((b: Card) => b.ws === 2));
  assert.deepEqual(ids(ws2), ids(p.ctx.sortedPool(p.state)));
  p.inside("poolScope = null; poolScopeKey = null");
  assert.equal(p.ctx.poolOf(p.state), was);
  // the waiting order setting
  p.inside("waitNewestFirst = () => true");
  const newest = p.ctx.poolOf(p.state);
  assert.notEqual(newest, was);
  assert.notDeepEqual(ids(newest), ids(was), "the fixture has no waiting group to turn over");
  assert.deepEqual(ids(newest), ids(p.ctx.sortedPool(p.state)));
  p.inside("waitNewestFirst = () => false");
  assert.equal(p.ctx.poolOf(p.state), was);
  // a write into a card of the list: a copy goes in its place and the order is made again
  const top = was.find((b: Card) => b.state === "yours" && !b.docked && !b.asks && !b.pinnedTs) as Card;
  const own = p.ctx.cardWrite(p.state, top);
  Object.assign(own, { state: "working", ball: "me", ts: 99999 });
  const written = p.ctx.poolOf(p.state);
  assert.notEqual(written, was);
  assert.deepEqual(ids(written), ids(p.ctx.sortedPool(p.state)));
  assert.notDeepEqual(ids(written), ids(was), "the write did not move the card");
  assert.ok(written.includes(own));
  // a write in place into the copy is counted, and the order is made again
  Object.assign(own, { state: "queued", ts: 5 });
  p.ctx.cardWrite(p.state, own);
  const again = p.ctx.poolOf(p.state);
  assert.notEqual(again, written);
  assert.deepEqual(ids(again), ids(p.ctx.sortedPool(p.state)));
});

test("a held order taken or let go makes the order again; the real order never reads it", () => {
  const cards = fixture();
  const first = reading(cards);
  const p = page(first);
  // a card waiting on the reader that no question card hangs under and that asks nothing itself
  const asked = new Set(first.boxes.map(b => b.asks?.to));
  const plain = (b: Card) => b.state === "yours" && !b.asks && !asked.has(b.id) && !b.pinnedTs && !b.docked && !b.done && !b.parked;
  const target = ids(p.ctx.viewPoolFor(first, "todo")).find(id => plain(first.boxes.find(b => b.id === id)!))!;
  p.ctx.selectedId = target;
  p.ctx.holdListOrder(target);   // taken from the reading the page holds
  // the board's next reading has the card sent: grey, and sorting down the list, but held where it was
  const sent = freezeCards(first.boxes.map(b => b.id === target ? { ...b, state: "queued", ball: "me", ts: 99999 } : b));
  const next: Reading = { boxes: sent, now: 200, fetchedAt: 200000 };
  p.ctx.lastState = next;
  const real = p.ctx.poolOf(next, true);
  const held = p.ctx.poolOf(next);
  assert.notEqual(held, real);
  assert.deepEqual(ids(real), ids(p.ctx.sortedPool(next, null)));
  assert.deepEqual(ids(held), ids(p.ctx.sortedPool(next, p.ctx.heldCards())));
  assert.ok(held.findIndex((b: Card) => b.id === target) < real.findIndex((b: Card) => b.id === target), "the held card did not keep its place");
  assert.equal(p.ctx.poolOf(next), held, "the same held order made the sort again");
  assert.equal(p.ctx.poolOf(next, true), real);
  // the held order is let go: the real order is the one the page draws
  p.ctx.releaseHeldOrder();
  assert.equal(p.ctx.poolOf(next), real);
  // taken again, the card is held as it is now, a new held order: made again, equal to the plain sort
  p.ctx.holdListOrder(target);
  const retaken = p.ctx.poolOf(next);
  assert.notEqual(retaken, real);
  assert.deepEqual(ids(retaken), ids(p.ctx.sortedPool(next, p.ctx.heldCards())));
  // a held order is not changed in place: a second card held is a new one
  const second = ids(real).find(id => id !== target && plain(next.boxes.find(b => b.id === id)!))!;
  const was = p.inside("heldOrder");
  p.ctx.holdListOrder(second);
  assert.notEqual(p.inside("heldOrder"), was);
  assert.equal(was.cards.size, 1, "the held order that was kept was changed in place");
  assert.ok(p.inside("heldOrder").cards.has(second));
  assert.notEqual(p.ctx.poolOf(next), retaken);
  // the waiting order setting lets a held order go
  p.inside("waitNewestFirst = () => true");
  assert.equal(p.inside("heldCards()"), null);
  assert.deepEqual(ids(p.ctx.poolOf(next)), ids(p.ctx.sortedPool(next, null)));
});

test("a section is made once for a pool, shared, frozen, and equal to the plain filter; the four sections lie one after another", () => {
  const p = page(reading(fixture()));
  const pool = p.ctx.poolOf(p.state);
  let seen = 0;
  for (const view of VIEWS){
    const section = p.ctx.viewPoolFor(p.state, view);
    assert.equal(p.ctx.viewPoolFor(p.state, view), section, view + " was made again for the same pool");
    assert.ok(Object.isFrozen(section));
    assert.deepEqual(ids(section), ids([...pool].filter((b: Card) => p.ctx.viewFilterFor(b, view))));
    assert.ok(section.length > 0, "no card in " + view);
    seen += section.length;
  }
  assert.equal(seen, pool.length, "a card is in no section or in two");
  assert.deepEqual(ids(p.ctx.viewPool(p.state)), ids(p.ctx.viewPoolFor(p.state, p.ctx.curView())));
  // the pool made again (another project) is its own sections
  p.ctx.activeProject = "other";
  const other = p.ctx.viewPoolFor(p.state, "todo");
  assert.deepEqual(ids(other), ids([...p.ctx.sortedPool(p.state)].filter((b: Card) => p.ctx.viewFilterFor(b, "todo"))));
  assert.notEqual(other, p.ctx.viewPoolFor(p.state, "docked"));
});

test("the pinned strip is made once for a pool, shared, and equal to the plain strip; a write, the project or a held order makes it again", () => {
  const p = page(reading(fixture()));
  const strip = p.ctx.pinnedStrip(p.state);
  assert.equal(p.ctx.pinnedStrip(p.state), strip, "the strip was made again for the same pool");
  assert.ok(Object.isFrozen(strip.cards));
  const plain = p.ctx.pinnedStripOf(p.state, p.ctx.poolOf(p.state));
  assert.deepEqual(ids(strip.cards), ids(plain.cards));
  assert.deepEqual([...strip.shape.entries()], [...plain.shape.entries()]);
  assert.ok(strip.cards.length > 3, "the fixture has no pins");
  // the phone hands the pool it drew from: the same strip
  assert.equal(p.ctx.pinnedStrip(p.state, p.ctx.poolOf(p.state)), strip);
  // a list some caller made itself is made afresh, and never kept
  const mine = [...p.ctx.poolOf(p.state)];
  assert.notEqual(p.ctx.pinnedStrip(p.state, mine), p.ctx.pinnedStrip(p.state, mine));
  // a pin written into a card: a new strip, with the card in it
  const bare = p.ctx.poolOf(p.state).find((b: Card) => !b.pinnedTs && b.state === "yours" && !b.docked && !b.asks && !b.done && !b.parked) as Card;
  const own = p.ctx.cardWrite(p.state, bare);
  own.pinnedTs = 5;
  const pinned = p.ctx.pinnedStrip(p.state);
  assert.notEqual(pinned, strip);
  assert.ok(ids(pinned.cards).includes(bare.id), "the pin written into a card is not in the strip");
  assert.deepEqual(ids(pinned.cards), ids(p.ctx.pinnedStripOf(p.state, p.ctx.poolOf(p.state)).cards));
  // another project
  p.ctx.activeProject = "other";
  const other = p.ctx.pinnedStrip(p.state);
  assert.deepEqual(ids(other.cards), ids(p.ctx.pinnedStripOf(p.state, p.ctx.poolOf(p.state)).cards));
  assert.ok(other.cards.every((b: Card) => b.project === "other"));
});

test("the index of cards by number: one card for an id, the first of an id held twice, and a write puts the copy in its place", () => {
  const cards = fixture(50);
  cards.push({ ...cards[3], title: "the same number again" });
  const p = page(reading(cards));
  for (const b of p.state.boxes) assert.equal(p.ctx.stateBoxOf(b.id), p.state.boxes.find(x => x.id === b.id));
  assert.equal(p.ctx.stateBoxOf("c3").title, "card 3", "the first card of an id is the one a search finds");
  assert.equal(p.ctx.stateBoxOf("nobody"), null);
  assert.equal(p.ctx.stateBoxOf(undefined), null);
  const was = p.ctx.stateBoxOf("c5");
  const own = p.ctx.cardWrite(p.state, was);
  own.title = "written";
  assert.equal(p.ctx.stateBoxOf("c5"), own, "the index kept the card the write replaced");
  // a list of another length is its own index
  p.ctx.lastState = { ...p.state, boxes: p.state.boxes.slice(0, 10) };
  assert.equal(p.ctx.stateBoxOf("c40"), null);
  assert.equal(p.ctx.stateBoxOf("c4"), p.state.boxes[4]);
  p.ctx.lastState = null;
  assert.equal(p.ctx.stateBoxOf("c4"), null);
});

test("a card's green is kept for a frozen card only: a copy the page writes into is read afresh", () => {
  const p = page(reading(fixture(20)));
  let reads = 0;
  const queueState = p.ctx.queueState;
  p.ctx.queueState = (b: Card) => { reads++; return queueState(b); };
  const frozen = p.state.boxes.find(b => b.state === "working")!;
  assert.ok(Object.isFrozen(frozen));
  assert.equal(p.ctx.ticketGreen(frozen), true);
  const once = reads;
  assert.ok(once > 0);
  assert.equal(p.ctx.ticketGreen(frozen), true);
  assert.equal(reads, once, "a frozen card's green was worked out again");
  // a card that is not frozen can change, and is read each time
  const loose: Card = { ...frozen };
  assert.equal(p.ctx.ticketGreen(loose), true);
  const first = reads;
  loose.state = "yours";
  loose.ball = "you";
  assert.equal(p.ctx.ticketGreen(loose), false, "a card the page wrote into was read from the answer kept for it");
  assert.ok(reads > first);
  // every frozen card's kept answer is the plain one
  p.ctx.queueState = queueState;
  for (const b of p.state.boxes) assert.equal(p.ctx.ticketGreen(b), p.ctx.ticketGreen({ ...b }), b.id);
});
