// The Mac board's pass over the cards (applyPass, index.html) passes over a card it drew last time from
// this very card, under the same of everything else its draw reads (the card on show, browsing, the
// history view, focus mode, the open project, the page's writes into cards, the titles the links show,
// the lanes' names), and draws every other card as it always did. Node-only: card-logic.js whole, with
// the page's pass cut out of index.html, run in a window of doubles; the parts of a card's draw are
// counted instead of drawn. Every card is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PASS = HTML.slice(HTML.indexOf("let drawnTitles = "), HTML.indexOf("// listener presence, per agent"));

interface Card { id: string; [field: string]: any }
interface Win { [name: string]: any }

const card = (id: string, extra: Partial<Card> = {}): Card => ({ id, project: "lane", bucket: "meta", title: "card " + id,
  state: "yours", ball: "you", replies: 1, agentTs: 1, ts: 1, pending: 0, done: false, parked: false, docked: false,
  reply: "an answer on " + id, ...extra });
const freezeAll = (cards: Card[]) => cards.map(c => Object.freeze({ ...c }) as Card);

// a node that takes what a draw does to it
function node(extra: Win = {}){
  const classes = new Set<string>();
  return { style: {}, dataset: {}, textContent: "", innerHTML: "", className: "", children: [] as unknown[],
    classList: { contains: (c: string) => classes.has(c), add: (...cs: string[]) => cs.forEach(c => classes.add(c)),
      remove: (...cs: string[]) => cs.forEach(c => classes.delete(c)),
      toggle(c: string, on?: boolean){ if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); } },
    appendChild(){}, remove(){}, setAttribute(){}, removeAttribute(){}, addEventListener(){}, closest: () => null, ...extra };
}
const cardParts = () => ({ box: node(), toc: node(), reply: node(), titleEl: node({ isContentEditable: false }), tocTitle: node(),
  wstat: node(), metaNote: node(), cardSpin: node(), sec: "", ta: node(), tage: node(), sentItems: [] as unknown[] });

// the page, its els and its counted parts. every card is drawn from state.boxes by applyPass
function page(cards: Card[]){
  const drawn: Record<string, number> = {};
  const count = (b: Card) => { drawn[b.id] = (drawn[b.id] || 0) + 1; };
  const ctx: Win = vm.createContext({
    console, Date, Math, JSON, Map, Set, WeakMap, WeakSet, Object, Array, Promise, String, Number, setTimeout, clearTimeout,
    document: { createElement: () => node(), body: node(), getElementById: () => node(), querySelectorAll: () => [], activeElement: null,
      elementFromPoint: () => null, title: "", visibilityState: "visible", hasFocus: () => true },
    localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
    AbortSignal: { timeout: () => undefined }, CardMarkdown: { render: (text: string) => String(text || "") },
    fetch: () => new Promise(() => {}), innerWidth: 1000, innerHeight: 800, window: { scrollBy(){} },
    requestAnimationFrame(){}, performance,
    els: {}, lastState: null, selectedId: "c1", browsing: false, hist: null, FOCUS: true, activeProject: "lane", lastSel: {},
    NAME: { facilitator: "facilitator agent" }, histCache: {}, secEls: {}, tocGroups: {}, SECTIONS: [],
    apply(){}, poll(){},
  });
  vm.runInContext(LOGIC, ctx, { filename: "card-logic.js" });
  // the parts of one card's draw, counted rather than drawn, and what the pass is given around them
  Object.assign(ctx, {
    composeSync(){}, composeShow(){}, showRemoteFade(){}, showFolderTrouble(){}, folderHost: () => "", remoteFaded: () => false,
    draftKeep(){}, outboxCards(){}, outboxAttach(){}, landFocus(){}, makeBox(){ throw new Error("a card was made"); },
    deselect(){}, applySelection(){}, handMadeMoved(){}, renderTabs(){}, renderPages(){}, renderHome(){}, renderWorkspaces(){},
    renderTrio(){}, renderCarousel(){}, renderMiniCards(){}, drawListeners(){}, draft: null, DRAFT: "draft",
    dropAnswered(){}, dropSent(){}, trayDrop(){},
    sentTyping(el: Win, on: boolean){ el.agentTyping = on; }, turnBegin: () => null, turnGo(){}, headOnSwap(){}, replyDraw(){ drawnReplies++; },
    replyRefsFollow(){}, histExit(){}, setDesktopHistoryAvailability(){}, olderReplies: () => 0, readOnArrival: () => false,
    fitTitle(){}, syncOmniCard(){}, syncSent(){}, syncAnswered(){}, snapCard(){}, writeAge(){ aged++; },
    paintSectionChips(_el: Win, b: Card){ count(b); }, setCardSpinner(){},
    cardSpinning: () => false, statusOf: () => "now", ord: (n: number) => n + "th",
  });
  let drawnReplies = 0, aged = 0;
  ctx.replyDraw = () => { drawnReplies++; };
  ctx.writeAge = () => { aged++; };
  Object.assign(ctx, { SECTIONS: [["now"], ["later"], ["done"]], secEls: Object.fromEntries(["now", "later", "done", "toolmeta", "triagemeta"].map(k => [k, { list: node(), cnt: node() }])),
    tocGroups: Object.fromEntries(["now", "later", "done", "toolmeta", "triagemeta"].map(k => [k, node()])) });
  vm.runInContext(PASS + "\nglobalThis.pass = applyPass;", ctx, { filename: "index.html" });
  for (const b of cards) ctx.els[b.id] = cardParts();
  const state = (list: Card[], extra: Win = {}) => ({ boxes: list.slice(), now: 1, fetchedAt: 1000, ...extra });
  // one draw of the reading, as the page makes it: the reading is the page's own by then
  const run = (s: Win, held = true) => {
    for (const k of Object.keys(drawn)) delete drawn[k];
    drawnReplies = 0; aged = 0;
    if (held) ctx.lastState = s;
    const it = ctx.pass(s);
    while (!it.next().done);
    if (!held) ctx.lastState = s;
    return { drawn: { ...drawn }, replies: drawnReplies, aged };
  };
  return { ctx, run, state, inside: (code: string): any => vm.runInContext(code, ctx) };
}
const ids = (seen: Record<string, number>) => Object.keys(seen).sort();

test("a reading that changes one card draws that card alone; the rest are passed over with their age written", () => {
  const cards = freezeAll([card("c1"), card("c2"), card("c3"), card("c4")]);
  const p = page(cards);
  const first = p.run(p.state(cards));
  assert.deepEqual(ids(first.drawn), ["c1", "c2", "c3", "c4"], "the first pass did not draw every card");
  // the next reading: the same cards, the board standing still
  const same = p.run(p.state(cards));
  assert.deepEqual(ids(same.drawn), [], "a card that did not change was drawn again");
  assert.equal(same.aged, 4, "a card passed over did not have its age written");   // every card's, drawn or passed over
  // a reading that changes one card: a new object in a new list
  const next = freezeAll([card("c1"), card("c2", { reply: "a new answer" }), card("c3"), card("c4")]);
  const second = p.run(p.state([cards[0], next[1], cards[2], cards[3]]));
  assert.deepEqual(ids(second.drawn), ["c2"], "only the changed card is drawn");
  assert.equal(second.aged, 4, "a card's age was not written");
  // and drawn again as it was before it changed, it is drawn again
  const back = p.run(p.state(cards));
  assert.deepEqual(ids(back.drawn), ["c2"]);
});

test("a change of anything every card's draw reads draws every card", () => {
  const cards = freezeAll([card("c1"), card("c2"), card("c3")]);
  const p = page(cards);
  const every = ["c1", "c2", "c3"];
  const reading = () => p.state(cards);
  p.run(reading());
  const changes: [string, () => void][] = [
    ["the card on show", () => { p.ctx.selectedId = "c2"; }],
    ["browsing", () => { p.ctx.browsing = true; }],
    ["the history view's card", () => { p.inside("hist = { id: 'c3' }"); }],
    ["focus mode", () => { p.ctx.FOCUS = false; }],
    ["the open project", () => { p.ctx.activeProject = "other"; }],
    ["a lane's name", () => { p.ctx.NAME.lane = "the lane agent"; }],
    ["a write into a card", () => { p.inside("cardsWritten++"); }],
  ];
  for (const [what, change] of changes){
    assert.deepEqual(ids(p.run(reading()).drawn), [], "a pass before " + what + " changed drew a card");
    change();
    assert.deepEqual(ids(p.run(reading()).drawn), every, what + " changed and a card was not drawn");
    assert.deepEqual(ids(p.run(reading()).drawn), [], "the pass after " + what + " drew a card again");
  }
  // a title anywhere, even of a card nothing names: every link may name it
  const renamed = freezeAll([card("c1"), card("c2", { title: "another name" }), card("c3")]);
  assert.deepEqual(ids(p.run(p.state([cards[0], renamed[1], cards[2]])).drawn), every, "a card's new title did not reach every card");
  // a card that comes, and a card that goes
  const grown = freezeAll([card("c4")]);
  p.ctx.els.c4 = cardParts();
  assert.deepEqual(ids(p.run(p.state([cards[0], renamed[1], cards[2], grown[0]])).drawn), ["c1", "c2", "c3", "c4"]);
  delete p.ctx.els.c4;
  assert.deepEqual(ids(p.run(p.state([cards[0], renamed[1], cards[2]])).drawn), every, "a card gone was not seen");
  // a card that goes as a card with no title yet comes, in the same reading: as many cards as before,
  // and a link to the one gone now reads its title as typed
  const untitled = freezeAll([card("c5", { title: undefined })]);
  p.ctx.els.c5 = cardParts();
  assert.deepEqual(ids(p.run(p.state([renamed[1], cards[2], untitled[0]])).drawn), ["c2", "c3", "c5"], "a card gone as an untitled one came was not seen");
});

test("a link follows a rename as it always has: a pass drawn before the page takes the reading up reads the reading before it", () => {
  const cards = freezeAll([card("c1"), card("c2"), card("c3")]);
  const p = page(cards);
  p.run(p.state(cards));
  const renamed = freezeAll([card("c1"), card("c2", { title: "another name" }), card("c3")]);
  const reading = p.state([cards[0], renamed[1], cards[2]]);
  // the draw made before the page holds this reading: the titles links read are the old ones, and the changed card is the only one drawn
  assert.deepEqual(ids(p.run(reading, false).drawn), ["c2"]);
  // the next draw reads the new titles, and every card is drawn with them
  assert.deepEqual(ids(p.run(reading).drawn), ["c1", "c2", "c3"]);
  assert.deepEqual(ids(p.run(reading).drawn), []);
});

test("a card's agent starting to write, its send guard passing, a title edit ending and an Omni sweep ending each draw that card", () => {
  const cards = freezeAll([card("c1"), card("c2"), card("c3")]);
  const p = page(cards);
  p.run(p.state(cards));
  // the agent of c2's lane starts writing on it: the reading's agentTyping names the card
  assert.deepEqual(ids(p.run(p.state(cards, { agentTyping: { lane: "c2" } })).drawn), ["c2"], "the agent started writing and the card was not drawn");
  assert.deepEqual(ids(p.run(p.state(cards, { agentTyping: { lane: "c2" } })).drawn), [], "a card the agent still writes on was drawn again");
  assert.deepEqual(ids(p.run(p.state(cards)).drawn), ["c2"], "the agent stopped writing and the card was not drawn");
  // a send is out on c3: no reading asked before it landed may draw its panels, and the one asked after may
  p.ctx.els.c3.sendGuard = 5000;
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 1000 })).drawn), ["c3"], "a send out on a card did not draw it");
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 2000 })).drawn), [], "a card drawn under the same guard was drawn again");
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 6000 })).drawn), ["c3"], "a reading past the guard did not draw the card");
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), []);
  // the title is being edited: the card is drawn each pass, and again once the edit ends
  p.ctx.els.c1.titleEl.isContentEditable = true;
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), ["c1"]);
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), ["c1"], "a card whose title is being edited was passed over");
  p.ctx.els.c1.titleEl.isContentEditable = false;
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), ["c1"], "the pass after the edit did not draw the card");
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), []);
  // an Omni sweep across the card is running
  p.ctx.els.c2.omniSweep = { latest: null };
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), ["c2"]);
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), ["c2"]);
  p.ctx.els.c2.omniSweep = null;
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), ["c2"]);
  assert.deepEqual(ids(p.run(p.state(cards, { fetchedAt: 7000 })).drawn), []);
});

test("a stand-in is drawn every pass, and a card whose answer waits for a page turn is left to be drawn again", () => {
  const stand = { ...card("p~op1"), standIn: "pending" } as Card;
  const cards = [...freezeAll([card("c1"), card("c2")]), stand];
  const p = page(cards);
  p.run(p.state(cards));
  assert.deepEqual(ids(p.run(p.state(cards)).drawn), ["p~op1"], "a stand-in was passed over");
  assert.deepEqual(ids(p.run(p.state(cards)).drawn), ["p~op1"]);
  // c2 has a new answer which waits for a merge of the waiting bubbles: the pass leaves it, and the next draws it
  const next = Object.freeze(card("c2", { reply: "a new answer" })) as Card;
  p.ctx.turnBegin = () => "wait";
  const waiting = p.run(p.state([cards[0], next, stand]));
  assert.deepEqual(ids(waiting.drawn), ["c2", "p~op1"]);
  p.ctx.turnBegin = () => null;
  assert.deepEqual(ids(p.run(p.state([cards[0], next, stand])).drawn), ["c2", "p~op1"], "a card left for its page turn was not drawn again");
  assert.deepEqual(ids(p.run(p.state([cards[0], next, stand])).drawn), ["p~op1"]);
});
