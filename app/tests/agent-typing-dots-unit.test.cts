// The sign under the reader's last message while the card's agent is writing
// words for it (card-logic.js: agentTypingOn, sentTyping, and the seat syncSent
// puts each new bubble in): on the Mac board and on the phone alike, a turning
// symbol, a word of Facilitator's own and an ellipsis, as "✻ Drafting …".
// Pinned the way the reference app pins its own typing dots (in a unit
// test of their own): against a stand-in of the few node calls the module
// makes, with the order of the seat's children as what is checked, so no
// browser is needed. The device bug that reference was written for: a message
// sent while the dots showed was added past them and landed below them. Here
// every new bubble is seated before the sign, so it stays under whatever the
// reader sends.
//
// Beside it: the sign's form and words, its word worked out from the answer
// alone, so the Mac board and the phone show the same one for one answer and
// a new answer takes its own pick, its symbol's turn with the word left still,
// nothing left of the phone's old three dots, the sheet's row of its own in the
// chosen measures for each page with every length in --u, and both pages
// drawing the sign before an answer turns its page. It stays from the first
// words until the answer while the lane holds the card, the answer landing
// leaves it standing for the page turn, which carries it up with the message
// over it, and it comes and goes gently: its row opens from nothing as it
// fades in and closes the same way as it fades out. Where it stands on screen,
// and how the message over it moves, on the Mac board and on the phone, is
// agent-typing-dots-browser.test.cts; the board's signal is
// test_agent_typing.py.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(APP, "card-logic.js"), "utf8");
const SHEET = fs.readFileSync(path.join(APP, "card-tokens.css"), "utf8");
const noop = () => {};

// the node calls card-logic.js makes on the seat: children, their classes, and
// appendChild / insertBefore moving a node rather than copying it, as the DOM does.
// a node is on the page when the top of its parents is a card's seat (card, below)
let moves = 0;
function node(tag = "div"): any {
  const self: any = { tagName: tag.toUpperCase(), className: "", textContent: "", children: [], parentNode: null,
                      attributes: {}, style: {}, dataset: {}, page: false };
  Object.defineProperty(self, "isConnected", { get: () => {
    let at = self;
    while (at.parentNode) at = at.parentNode;
    return at.page;
  } });
  const names = () => self.className.split(/\s+/).filter(Boolean);
  self.classList = {
    add: (...more: string[]) => { self.className = [...new Set([...names(), ...more])].join(" "); },
    remove: (...gone: string[]) => { self.className = names().filter((n: string) => !gone.includes(n)).join(" "); },
    contains: (name: string) => names().includes(name),
  };
  const detach = (child: any) => {
    if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child), 1);
    child.parentNode = null;
  };
  self.appendChild = (child: any) => { moves++; detach(child); child.parentNode = self; self.children.push(child); return child; };
  self.insertBefore = (child: any, ref: any) => {
    if (!ref) return self.appendChild(child);
    moves++;
    detach(child);
    child.parentNode = self;
    self.children.splice(self.children.indexOf(ref), 0, child);
    return child;
  };
  self.remove = () => detach(self);
  self.replaceChildren = (...kids: any[]) => { for (const child of [...self.children]) detach(child); for (const kid of kids) self.appendChild(kid); };
  Object.defineProperty(self, "childNodes", { get: () => [...self.children] });
  self.setAttribute = (name: string, value: unknown) => { self.attributes[name] = String(value); };
  self.addEventListener = noop;
  Object.defineProperty(self, "lastElementChild", { get: () => self.children[self.children.length - 1] || null });
  return self;
}
// the page's clock, its frames, which the test runs by hand, and the reader's motion setting
let clock = 0;
let frames: ((now: number) => void)[] = [];
const calm = { matches: false };
function frame(at: number){
  clock = at;
  const due = frames;
  frames = [];
  for (const fn of due) fn(at);
}
// a page with card-logic.js on it: the Mac board here, and a second one where a test
// needs the phone beside it (otherPage)
function page(): Record<string, any> {
  const globals: Record<string, any> = {
    document: { createElement: node, createTextNode: (text: string) => Object.assign(node("#text"), { textContent: text }),
                getElementById: () => null, querySelector: () => null,
                querySelectorAll: () => [], addEventListener: noop, body: node() },
    setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
    requestAnimationFrame: (fn: (now: number) => void) => { frames.push(fn); return frames.length; },
    performance: { now: () => clock }, matchMedia: () => calm,
    console, localStorage: { getItem: () => null, setItem: noop },
    navigator: {}, location: {},
  };
  globals.window = globals; globals.globalThis = globals;
  vm.createContext(globals);
  vm.runInContext(LOGIC, globals);
  return globals;
}
const sandbox = page();
const { agentTypingOn, sentTyping, sentSignIn, dropSent, typingFrame } = sandbox;
// the list, as an array of this file's own, so it compares with one written here
const WORDS: string[] = Array.from(vm.runInContext("TYPING_WORDS", sandbox));
// a card as the board's reading gives it, by its id and the name of its last reply, and
// one its lane holds (writing)
const box = (id: string, replyId = "") => ({ id, replyId });
const held = (id: string, replyId = "") => ({ id, replyId, writing: true });

// a card's seat with its bubbles, the newest last, as syncSent leaves it. every seat is
// kept, so a test can take the cards of the tests before it off the page
const seats: any[] = [];
function card(...ids: string[]): any {
  const sentwrap = node();
  sentwrap.page = true;
  seats.push(sentwrap);
  for (const id of ids) sentwrap.appendChild(bubble(id));
  return { sentwrap, sent: sentwrap.children[sentwrap.children.length - 1] || null, sentKey: "", sentItems: [] };
}
function bubble(id: string){
  const panel = node();
  panel.className = "answered sent";
  panel.id = id;
  return panel;
}
const order = (el: any) => el.sentwrap.children.map((n: any) => n.id || n.className);
// a send, seated as syncSent seats a new bubble that has none standing after it
function send(el: any, id: string){
  const panel = bubble(id);
  el.sentwrap.insertBefore(panel, sentSignIn(el));
  el.sent = panel;
  return panel;
}

test("the board's reading names the card for its own lane alone", () => {
  const reading = { agentTyping: { demo: "m2" } };
  assert.equal(agentTypingOn(reading, { id: "m2", project: "demo" }), true);
  assert.equal(agentTypingOn(reading, { id: "m3", project: "demo" }), false);    // another card of the lane
  assert.equal(agentTypingOn(reading, { id: "m2", project: "other" }), false);   // the same id in another lane
  assert.equal(agentTypingOn({ agentTyping: {} }, { id: "m2", project: "demo" }), false);
  // a board from before the field sends none, and nothing shows
  assert.equal(agentTypingOn({}, { id: "m2", project: "demo" }), false);
  assert.equal(agentTypingOn(null, { id: "m2", project: "demo" }), false);
  assert.equal(agentTypingOn({ agentTyping: { facilitator: "m1" } }, { id: "m1" }), true);
});

test("a lane that names several cards, as the board does while it holds the replies of more than one back for the sign, shows it on each", () => {
  // a reply an agent posts itself is held by the board for the sign's minimum (server.py,
  // REPLY_SIGN_MIN), and the card is named like the operator's: one card by its id, several
  // as a list. the one function both pages draw the sign by reads either
  const reading = { agentTyping: { demo: ["m2", "m4"], other: "m7" } };
  assert.equal(agentTypingOn(reading, { id: "m2", project: "demo" }), true);
  assert.equal(agentTypingOn(reading, { id: "m4", project: "demo" }), true);
  assert.equal(agentTypingOn(reading, { id: "m3", project: "demo" }), false);
  assert.equal(agentTypingOn(reading, { id: "m2", project: "other" }), false);
  assert.equal(agentTypingOn(reading, { id: "m7", project: "other" }), true);
  assert.equal(agentTypingOn({ agentTyping: { demo: [] } }, { id: "m2", project: "demo" }), false);
});

test("a reply the board held back for the sign stands as the operator's does: the sign under the message, then the page turn carries it", () => {
  // the board names the card with no claim held (a reply posted by the agent itself, a worker's
  // result): the sign comes on the naming alone, and the reply landing under a name of its own
  // leaves it standing for the page turn, as the operator's words do
  const el = card("m1");
  const waiting = { id: "m2", project: "demo", replyId: "r1" };
  sentTyping(el, agentTypingOn({ agentTyping: { demo: ["m2"] } }, waiting), waiting);
  assert.deepEqual(order(el), ["m1", "sentsign"]);
  const sign = el.sentSign;
  const landed = { id: "m2", project: "demo", replyId: "r2" };
  sentTyping(el, agentTypingOn({ agentTyping: {} }, landed), landed);
  assert.equal(el.sentSign, sign, "the sign was taken away before the page turned");
  assert.equal(el.signAnswered, true);
});

test("a fresh sign lands after the newest bubble, hidden from a screen reader", () => {
  const el = card("m1", "m2");
  sentTyping(el, true, box("m9"));
  assert.deepEqual(order(el), ["m1", "m2", "sentsign"]);
  const sign = el.sentwrap.lastElementChild;
  assert.equal(sign, el.sentSign);
  assert.equal(sign.attributes["aria-hidden"], "true");
  assert.equal(sign.attributes.tabindex, undefined, "the sign takes no keys");
});

test("a send during the sign is seated above it", () => {
  const el = card("m1");
  sentTyping(el, true, box("m9"));
  send(el, "w1");
  assert.deepEqual(order(el), ["m1", "w1", "sentsign"]);
});

test("two sends during the sign stack as a run with the sign below both", () => {
  const el = card("m1");
  sentTyping(el, true, box("m9"));
  for (const id of ["w1", "w2"]) send(el, id);
  sentTyping(el, true, box("m9"));   // the next reading
  assert.deepEqual(order(el), ["m1", "w1", "w2", "sentsign"]);
});

test("no sign on screen: a send lands at the end as it always did", () => {
  const el = card("m1");
  send(el, "w1");
  assert.deepEqual(order(el), ["m1", "w1"]);
  sentTyping(el, false, box("m9"));
  assert.deepEqual(order(el), ["m1", "w1"]);
});

test("a sign already under the newest bubble is not touched, so its symbol turns on", () => {
  const el = card("m1");
  sentTyping(el, true, box("m9"));
  const sign = el.sentSign;
  const before = moves;
  sentTyping(el, true, box("m9"));
  sentTyping(el, true, box("m9"));
  assert.equal(moves, before, "the sign was moved again");
  assert.equal(el.sentSign, sign);
});

test("a pause in the words keeps the sign while the lane holds the card; the lane letting it go takes it away, and words again bring it back", () => {
  const el = card("m1");
  sentTyping(el, true, held("m9"));
  const sign = el.sentSign;
  // the words stop, and the readings stop naming the card, but the lane still holds it
  for (let i = 0; i < 3; i++) sentTyping(el, false, held("m9"));
  assert.deepEqual(order(el), ["m1", "sentsign"]);
  assert.equal(el.sentSign, sign, "the pause took the sign away");
  // a lane that holds the card brings no sign before the words
  const quiet = card("m2");
  sentTyping(quiet, false, held("m9"));
  assert.deepEqual(order(quiet), ["m2"]);
  // the turn ends with no answer: the lane lets the card go
  sentTyping(el, false, box("m9"));
  assert.deepEqual(order(el), ["m1"]);
  assert.equal(el.sentSign, null);
  sentTyping(el, true, held("m9"));
  assert.deepEqual(order(el), ["m1", "sentsign"]);
  dropSent(el);
});

test("the answer landing leaves the sign standing for the page turn, and the seat's draw after it lets it go", () => {
  // the bubbles leave with the answer: the sign goes with them
  const el = card("m1", "m2");
  sentTyping(el, true, held("c1", "c1:7"));
  const sign = el.sentSign;
  sentTyping(el, false, box("c1", "c1:8"));   // the answer, which ends the lane's hold
  assert.deepEqual(order(el), ["m1", "m2", "sentsign"], "the sign went before the page turn");
  assert.equal(el.sentSign, sign);
  sentTyping(el, false, box("c1", "c1:8"));   // a pass that drew no seat yet keeps it too
  assert.equal(el.sentSign, sign);
  dropSent(el);
  assert.deepEqual(order(el), []);
  assert.equal(el.sentSign, null);
  // bubbles sent after the answered ones stay: the sign goes from under them
  const left = card("m1", "m2");
  sentTyping(left, true, held("c2", "c2:3"));
  sentTyping(left, false, held("c2", "c2:4"));   // the answer, and the lane holds the card again
  assert.deepEqual(order(left), ["m1", "m2", "sentsign"]);
  left.sentwrap.children[0].remove();             // the answered bubble rises with the page
  sandbox.sentTypingDraw(left);                   // the seat's draw (syncSent)
  assert.deepEqual(order(left), ["m2"], "the answered sign stayed under the bubble still waiting");
  assert.equal(left.sentSign, null);
  dropSent(left);
});

test("a card with nothing of the reader's at its foot shows none, and its first bubble brings it", () => {
  const el = card();
  sentTyping(el, true, box("m9"));
  assert.deepEqual(order(el), []);
  el.sentwrap.appendChild(bubble("m1"));
  sentTyping(el, true, box("m9"));
  assert.deepEqual(order(el), ["m1", "sentsign"]);
});

test("the bubbles leaving the card, as an answer lands, take the sign with them", () => {
  const el = card("m1", "m2");
  sentTyping(el, true, box("m9"));
  dropSent(el);
  assert.deepEqual(order(el), []);
  assert.equal(el.sentSign, null);
});

test("syncSent seats every new bubble before the sign and draws it last", () => {
  const body = LOGIC.slice(LOGIC.indexOf("function syncSent("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function syncSent(")));
  assert.match(body, /else el\.sentwrap\.insertBefore\(panel, sentSignIn\(el\)\);/);
  assert.doesNotMatch(body, /sentwrap\.appendChild\(/, "a bubble appended past the sign lands below it");
  assert.match(body, /sentCoalesce\(el\);\s*sentTypingDraw\(el\);\s*$/);
  // and nothing else adds to the seat after its bubbles
  const adds = LOGIC.match(/sentwrap!?\.(appendChild|append)\(/g) || [];
  assert.deepEqual(adds, [], "something else adds to the seat");
});

// ---- the sign -------------------------------------------------------------------------------
// the sign's text as the page reads it: the symbol, then the words after it
const said = (sign: any) => sign.children.map((n: any) => n.textContent).join("");
const wordOf = (el: any) => /^\S+ (\S+) …$/u.exec(said(el.sentSign))![1];
const SYMBOLS = ["·", "✢", "✳", "✶", "✻", "✽"];
// the moments in a round, from the sign's coming, at which the symbol changes: where
// (1 - cos(2πt/2s)) / 2 crosses halfway between two of its six frames, out and back
const STEPS = [1, 2, 3, 4, 5].map(k => Math.acos(1 - 2 * (k - 0.5) / 5) / (2 * Math.PI) * 2000);
STEPS.push(...STEPS.map(t => 2000 - t).reverse());
// a page's timers on the test's clock (timersOn): run(to) moves the clock to `to` and
// runs each timer that comes due on the way at its own time; count is how many are
// set; restore puts the page's own back
function timersOn(on: Record<string, any>){
  const set = new Map<number, { fn: () => void; at: number }>();
  let serial = 0;
  const saved = { setTimeout: on.setTimeout, clearTimeout: on.clearTimeout };
  on.setTimeout = (fn: () => void, ms: number) => { set.set(++serial, { fn, at: clock + ms }); return serial; };
  on.clearTimeout = (id: number) => { set.delete(id); };
  return {
    run(to: number){
      for (;;){
        let first: [number, { fn: () => void; at: number }] | null = null;
        for (const one of set) if (!first || one[1].at < first[1].at) first = one;
        if (!first || first[1].at > to) break;
        set.delete(first[0]);
        clock = first[1].at;
        first[1].fn();
      }
      clock = to;
    },
    count: () => set.size,
    restore(){ Object.assign(on, saved); },
  };
}
// each write of a symbol, with the clock's time
function writes(sym: any){
  const log: [number, string][] = [];
  let text = sym.textContent;
  Object.defineProperty(sym, "textContent", { get: () => text, set: (value: string) => { text = value; log.push([clock, value]); } });
  return log;
}

test("the words are Facilitator's own list, the 34 picked for it, worded as picked", () => {
  assert.deepEqual(WORDS, [
    "Facilitating", "Drafting", "Atomizing", "Triaging", "Rubber-ducking", "Inking", "Juggling",
    "Tentacling", "Octotasking", "Divvying", "Chunking", "Dovetailing", "Triangulating",
    "Sanity-checking", "Cherry-picking", "Forking", "Spawning", "Matchmaking", "Tag-teaming",
    "Load-balancing", "Multiplexing", "Swarming", "Ringmastering", "Quarterbacking",
    "Masterminding", "Conducting", "Grokking", "Spitballing", "Whiteboarding", "Scaffolding",
    "Scribbling", "Grasping", "Nine-braining", "Stage-managing",
  ]);
  assert.equal(new Set(WORDS).size, 34);
});

test("the sign reads as the symbol, a space, a word of the list, a space and an ellipsis, with nothing after it", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 400; i++){
    const el = card("m1");
    sentTyping(el, true, box("m1", "m1:" + (i + 1)));
    const sign = el.sentwrap.lastElementChild;
    assert.equal(sign, el.sentSign);
    assert.equal(sign.className, "sentsign");
    assert.equal(sign.attributes["aria-hidden"], "true");
    // the symbol in a box of its own, and the words as one run of text after it, and nothing more
    assert.equal(sign.children.length, 2);
    assert.equal(sign.children[0].className, "sym");
    assert.equal(sign.children[1].tagName, "#TEXT");
    const m = /^([·✢✳✶✻✽])\uFE0E (\S+) …$/u.exec(said(sign));
    assert.ok(m, "not the symbol, a space, a word, a space and an ellipsis: " + JSON.stringify(said(sign)));
    assert.ok(WORDS.includes(m[2]), m[2] + " is not one of the words");
    assert.ok(said(sign).endsWith(" …"), "something stands after the ellipsis");
    seen.add(m[2]);
    dropSent(el);
  }
  // the answers of one card come to words from the whole list
  assert.ok(seen.size >= 30, "only " + seen.size + " of the 34 words came up for 400 answers");
});


test("the word is worked out from the answer alone: the same on the Mac board and the phone, with no chance in it", () => {
  // the phone: card-logic.js on a page of its own, beside the Mac board's
  const phone = page();
  const pageMath = vm.runInContext("Math", sandbox), random = pageMath.random;
  // chance on either page would differ, and neither page asks it
  pageMath.random = () => { throw new Error("the Mac board's word was left to chance"); };
  vm.runInContext("Math", phone).random = () => { throw new Error("the phone's word was left to chance"); };
  try {
    for (const b of [box("m1"), box("m1", "m1:7"), box("m2", "m2:8"), box("m40", "m40:1200"), box("m3")]){
      const mac = card("x"), there = card("x");
      sentTyping(mac, true, b);
      phone.sentTyping(there, true, b);
      assert.equal(wordOf(mac), wordOf(there), "the Mac board and the phone show other words for " + JSON.stringify(b));
      dropSent(mac);
      phone.dropSent(there);
    }
  } finally { pageMath.random = random; }
  // the answer is named by the card and its last reply's own name, which both pages read alike
  assert.equal(vm.runInContext(`typingAnswer({ id: "m4", replyId: "m4:12" })`, sandbox), "m4 m4:12");
  assert.equal(vm.runInContext(`typingAnswer({ id: "m4", replyId: "" })`, sandbox), "m4 ");
  assert.equal(vm.runInContext(`typingAnswer({ id: "m4" })`, sandbox), "m4 ");
  // and the name's mix, written out again here (FNV-1a, 32 bits), picks the word
  const fnv = (text: string) => {
    let mix = 0x811c9dc5;
    for (const unit of text.split("").map(c => c.charCodeAt(0))) mix = Math.imul(mix ^ unit, 0x01000193);
    return WORDS[(mix >>> 0) % WORDS.length];
  };
  for (let i = 0; i < 200; i++){
    const name = "m" + (i % 13) + " m" + (i % 13) + ":" + i;
    assert.equal(vm.runInContext(`typingWordFor(${JSON.stringify(name)})`, sandbox), fnv(name), name);
  }
});

test("one word an answer: kept through a pause in the words and on the card's other face, and a fresh pick for the next answer", () => {
  const large = card("m1"), small = card("m1");
  sentTyping(large, true, box("c1", "c1:7"));
  const first = wordOf(large);
  sentTyping(small, true, box("c1", "c1:7"));
  assert.equal(wordOf(small), first, "the card's small face shows another word");
  // the agent pauses, holding the card: the sign stays with its word
  sentTyping(large, false, held("c1", "c1:7"));
  assert.equal(wordOf(large), first, "a pause in the words took a new word");
  // the lane lets the card go and words come again: the sign comes back with the same word
  sentTyping(large, false, box("c1", "c1:7"));
  assert.equal(large.sentSign, null);
  sentTyping(large, true, box("c1", "c1:7"));
  assert.equal(wordOf(large), first, "the same answer took a new word");
  // the answer lands, under its own name, and the waiting messages leave; the next
  // answer is the one after it, and takes the pick for that
  dropSent(large);
  dropSent(small);
  large.sentwrap.appendChild(bubble("m3"));
  sentTyping(large, true, box("c1", "c1:8"));
  assert.equal(wordOf(large), vm.runInContext(`typingWordFor("c1 c1:8")`, sandbox));
  assert.notEqual(wordOf(large), first, "the next answer kept the last one's word");
  dropSent(large);
  // over a card's answers one after another the word moves on nearly every time
  let moved = 0, last = "";
  for (let i = 1; i <= 40; i++){
    const el = card("m1");
    sentTyping(el, true, box("c1", "c1:" + i));
    if (i > 1 && wordOf(el) !== last) moved++;
    last = wordOf(el);
    dropSent(el);
  }
  assert.ok(moved >= 33, "the word moved on only " + moved + " times in 39 new answers");
});

test("a sign still standing for an answer that has landed takes the next answer's word where it stands", () => {
  // a page that missed the reading between them: the reply landed and the next
  // answer began while its sign stood. the sign stays in its row, so nothing moves
  const el = card("m1");
  sentTyping(el, true, box("c1", "c1:7"));
  const was = el.sentSign;
  sentTyping(el, true, box("c1", "c1:8"));
  assert.equal(el.sentSign, was, "the sign left its row");
  assert.deepEqual(order(el), ["m1", "sentsign"]);
  assert.equal(wordOf(el), vm.runInContext(`typingWordFor("c1 c1:8")`, sandbox));
  assert.equal(el.sentSign.children.length, 2, "the last answer's word stayed beside the next one's");
  // and one the answer left standing for the page turn, when the next words come
  const turned = card("m1");
  sentTyping(turned, true, held("c1", "c1:7"));
  const sign = turned.sentSign;
  sentTyping(turned, false, box("c1", "c1:8"));
  sentTyping(turned, true, held("c1", "c1:8"));
  assert.equal(turned.sentSign, sign);
  assert.equal(wordOf(turned), vm.runInContext(`typingWordFor("c1 c1:8")`, sandbox));
  sentTyping(turned, false, held("c1", "c1:8"));   // and it is the next answer's: a pause keeps it
  assert.equal(turned.sentSign, sign);
  dropSent(el);
  dropSent(turned);
});

test("the sign comes and goes gently: its row opens from nothing as it fades in, and closes the same way as it fades out", () => {
  // a page that runs motion: the sheet's row for the sign, a seat on screen, the clock
  // and each motion asked for written down
  const whole = { height: "15px", marginTop: "5px", marginBottom: "3.4125px", opacity: "1" };
  const shut = { height: "0px", marginTop: "0px", marginBottom: "0px", opacity: "0" };
  const asked: any[] = [], timers: { fn: () => void; ms: number }[] = [];
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value));   // the page's objects, as this file's
  let live: any = null;   // the values a running motion stands at, until it is called off
  const saved = { getComputedStyle: sandbox.getComputedStyle, setTimeout: sandbox.setTimeout, createElement: sandbox.document.createElement };
  sandbox.getComputedStyle = () => ({ ...(live || whole), visibility: "visible", display: "block" });
  // the motion's own timers; the symbol's turn has its tests above
  sandbox.setTimeout = (fn: () => void, ms: number) => { if (fn !== sandbox.typingTurn) timers.push({ fn, ms }); return timers.length; };
  sandbox.document.createElement = (tag: string) => {
    const made = node(tag);
    made.animate = (keys: any[], timing: any) => {
      const run = { keys, timing, cancelled: false, cancel(){ run.cancelled = true; live = null; } };
      asked.push(run);
      return run;
    };
    return made;
  };
  try {
    const el = card("m1");
    el.sentwrap.getBoundingClientRect = () => ({ width: 300, height: 60 });
    sentTyping(el, true, held("g1"));
    assert.deepEqual(order(el), ["m1", "sentsign"]);
    assert.equal(asked.length, 1, "the sign came with no motion");
    const [come] = asked;
    assert.deepEqual(plain(come.keys), [{ ...shut, clipPath: "inset(0px)" }, { ...whole, clipPath: "inset(0px)" }]);
    assert.equal(come.timing.duration, 340, "not the glide the bubbles make room on");
    assert.equal(come.timing.easing, "cubic-bezier(.24,.1,.15,1)");
    assert.equal(come.timing.duration, vm.runInContext("SENT_GLIDE_MS", sandbox));
    assert.equal(come.timing.easing, vm.runInContext("SENT_GLIDE_EASE", sandbox));
    // the clock ends it, and the sign stands as the sheet sets it
    assert.equal(timers.at(-1)!.ms, 400);
    timers.at(-1)!.fn();
    assert.equal(come.cancelled, true);
    assert.equal(el.signRun, null);
    // a pause in the words while the lane holds the card moves nothing
    sentTyping(el, false, held("g1"));
    assert.equal(asked.length, 1);
    // the lane lets the card go: the row closes as the sign fades out, and the sign
    // leaves the seat once the clock says it is shut
    sentTyping(el, false, box("g1"));
    assert.equal(asked.length, 2);
    const go = asked[1];
    assert.deepEqual(plain(go.keys), [{ ...whole, clipPath: "inset(0px)" }, { ...shut, clipPath: "inset(0px)" }]);
    assert.equal(go.timing.duration, 340);
    assert.deepEqual(order(el), ["m1", "sentsign"], "the sign left before its row had closed");
    timers.at(-1)!.fn();
    assert.deepEqual(order(el), ["m1"]);
    assert.equal(el.sentSign, null);
    // words again half way through going: it opens again from where it stands, for the
    // part of the glide that is left
    sentTyping(el, true, held("g1"));
    timers.at(-1)!.fn();
    sentTyping(el, false, box("g1"));
    const midway = live = { height: "6px", marginTop: "2px", marginBottom: "1.365px", opacity: "0.4" };
    sentTyping(el, true, held("g1"));
    const back = asked.at(-1);
    assert.equal(asked.at(-2).cancelled, true, "the going went on under the coming");
    assert.deepEqual(plain(back.keys), [{ ...midway, clipPath: "inset(0px)" }, { ...whole, clipPath: "inset(0px)" }]);
    assert.ok(Math.abs(back.timing.duration - 340 * (1 - 9.365 / 23.4125)) < 1e-9, "not the part of the glide left: " + back.timing.duration);
    assert.deepEqual(order(el), ["m1", "sentsign"]);
    // a reader who asked for no motion: it comes and goes at once
    dropSent(el);
    const before = asked.length;
    calm.matches = true;
    const still = card("m1");
    still.sentwrap.getBoundingClientRect = () => ({ width: 300, height: 60 });
    sentTyping(still, true, held("g2"));
    assert.deepEqual(order(still), ["m1", "sentsign"]);
    sentTyping(still, false, box("g2"));
    assert.deepEqual(order(still), ["m1"]);
    assert.equal(asked.length, before, "a motion for a reader who asked for none");
    // nor for a seat that is not on screen
    calm.matches = false;
    const hidden = card("m1");
    hidden.sentwrap.getBoundingClientRect = () => ({ width: 0, height: 0 });
    sentTyping(hidden, true, held("g3"));
    sentTyping(hidden, false, box("g3"));
    assert.deepEqual(order(hidden), ["m1"]);
    assert.equal(asked.length, before, "a motion on a seat not on screen");
  } finally {
    calm.matches = false;
    Object.assign(sandbox, { getComputedStyle: saved.getComputedStyle, setTimeout: saved.setTimeout });
    sandbox.document.createElement = saved.createElement;
  }
});

test("only the symbol moves: · ✢ ✳ ✶ ✻ ✽ and back over 2 s, the word never written again, whatever the reader's motion setting", () => {
  // the turn itself, eased as the mock draws it: frame k of the six at (1 - cos(2πt/2s)) / 2
  const round = [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000];
  const want = (t: number) => SYMBOLS[Math.round((1 - Math.cos(2 * Math.PI * t / 2000)) / 2 * 5)] + "\uFE0E";
  for (const t of round) assert.equal(typingFrame(t), want(t), "at " + t + " ms");
  assert.equal(typingFrame(0), "·\uFE0E");
  assert.equal(typingFrame(1000), "✽\uFE0E");
  const order: string[] = [];
  for (let t = 0; t <= 2000; t += 10){
    const glyph = typingFrame(t)[0];
    if (order[order.length - 1] !== glyph) order.push(glyph);
  }
  assert.deepEqual(order, ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢", "·"]);

  // on the page: a timer writes the symbol at each of its own steps, the ten changes of
  // a round each within 2 ms after its moment, and leaves the words alone. no frame is
  // asked for, and one timer stands for the page at a time
  const timers = timersOn(sandbox);
  try {
    // the cards of the tests above leave the page, and their symbols are let go
    for (const seat of seats) seat.page = false;
    clock = 10000;
    const el = card("m1");
    sentTyping(el, true, box("t1"));
    const [sym, words] = el.sentSign.children;
    const text = words.textContent;
    const log = writes(sym);
    timers.run(12000);
    assert.deepEqual(log.map(([, glyph]) => glyph[0]), ["✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢", "·"]);
    log.forEach(([at, glyph], i) => {
      assert.ok(at - 10000 >= STEPS[i] && at - 10000 <= STEPS[i] + 2, "step " + i + " written at " + (at - 10000) + " ms");
      assert.equal(glyph, typingFrame(at - 10000));
    });
    assert.equal(words.textContent, text, "the word was written again");
    assert.equal(words.style.color, undefined);
    assert.equal(timers.count(), 1, "more than one timer at a time");
    assert.equal(frames.length, 0, "a frame asked for: the symbol turns on its own steps");
    // less motion changes nothing: the symbol keeps turning
    calm.matches = true;
    log.length = 0;
    timers.run(14000);
    assert.equal(log.length, 10, "the symbol stopped for less motion: " + log.map(([, glyph]) => glyph[0]).join(" "));
    calm.matches = false;
    // the sign gone, the timer stops
    sentTyping(el, false, box("t1"));
    timers.run(16000);
    assert.equal(timers.count(), 0, "the timer ran on with no sign");
  } finally { calm.matches = false; timers.restore(); }
});

test("the symbol's timer runs only while its card is in view and the page is shown, and it comes back on its turn", () => {
  // a page whose watcher of what is in view the test plays: it says when a symbol came
  // into view or went out of it, and the page's hidden and shown
  const other = page();
  let watcher: any = null;
  other.IntersectionObserver = class {
    fn: (seen: unknown[]) => void; watched = new Set<unknown>();
    constructor(fn: (seen: unknown[]) => void){ this.fn = fn; watcher = this; }
    observe(target: unknown){ this.watched.add(target); }
    unobserve(target: unknown){ this.watched.delete(target); }
  };
  const events: Record<string, () => void> = {};
  other.document.addEventListener = (type: string, fn: () => void) => { events[type] = fn; };
  const view = (sym: any, on: boolean) => watcher.fn([{ target: sym, isIntersecting: on }]);
  const timers = timersOn(other);
  try {
    clock = 20000;
    const el = card("m1");
    other.sentTyping(el, true, box("v1"));
    const sym = el.sentSign.children[0];
    const log = writes(sym);
    assert.ok(watcher.watched.has(sym), "the symbol is not watched");
    assert.equal(timers.count(), 0, "a timer before the symbol is known to be in view");
    // in view: it turns on its steps
    view(sym, true);
    assert.equal(timers.count(), 1);
    timers.run(22000);
    assert.equal(log.length, 10);
    // out of view (another card on show, or this one scrolled away): no timer, nothing written
    view(sym, false);
    assert.equal(timers.count(), 0, "a timer for a symbol out of view");
    log.length = 0;
    timers.run(25000);
    assert.equal(log.length, 0, "a symbol out of view was written");
    // back in view part way through a round: the frame of its turn at that moment, at
    // once, and its steps from there
    clock = 25300;
    view(sym, true);
    assert.deepEqual(log, [[25300, typingFrame(5300)]]);
    assert.equal(timers.count(), 1);
    // the page hidden: no timer, nothing written; shown again, the frame of that moment
    other.document.hidden = true; events.visibilitychange();
    assert.equal(timers.count(), 0, "a timer on a hidden page");
    log.length = 0;
    timers.run(28000);
    assert.equal(log.length, 0, "a hidden page's symbol was written");
    clock = 28100;
    other.document.hidden = false; events.visibilitychange();
    assert.deepEqual(log, [[28100, typingFrame(8100)]]);
    assert.equal(timers.count(), 1);
    // laid out in view but hidden under a page drawn over the card: nothing written, and
    // the timer goes on, so the symbol turns again as soon as that page goes
    sym.checkVisibility = () => false;
    log.length = 0;
    timers.run(30000);
    assert.equal(log.length, 0, "a symbol under a page drawn over its card was written");
    assert.equal(timers.count(), 1);
    sym.checkVisibility = () => true;
    timers.run(30600);
    assert.ok(log.length >= 1);
    assert.equal(log.at(-1)![1], typingFrame(log.at(-1)![0] - 20000));
    // the sign gone: the watch lets go of the symbol and the timer stops
    other.sentTyping(el, false, box("v1"));
    timers.run(32000);
    assert.equal(timers.count(), 0, "the timer ran on with no sign");
    assert.equal(watcher.watched.size, 0, "the symbol is still watched");
  } finally { timers.restore(); }
});

test("a reader who asked for less motion sees the symbol come as the first of its turn", () => {
  calm.matches = true;
  try {
    const el = card("m1");
    sentTyping(el, true, box("s1"));
    assert.equal(el.sentSign.children[0].textContent, "·\uFE0E");
    dropSent(el);
  } finally { calm.matches = false; }
});

test("both pages show the one sign: no page picks a sign of its own, and nothing of the phone's three dots is left", () => {
  const board = fs.readFileSync(path.join(APP, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(APP, "m.html"), "utf8");
  for (const [name, text] of [["card-logic.js", LOGIC], ["index.html", board], ["m.html", phone], ["card-tokens.css", SHEET]] as const){
    assert.doesNotMatch(text, /\btypingSign\b/, name + " still chooses a sign");
    assert.doesNotMatch(text, /sentdots|typingDots|sentDots/, name + " still has the three dots");
  }
  // the phone's card draws the same sign as the Mac board's
  const el = card("m1");
  sentTyping(el, true, box("p1", "p1:3"));
  assert.equal(el.sentSign.className, "sentsign");
  assert.match(said(el.sentSign), /^·\uFE0E \S+ …$/u);
  dropSent(el);
});

// ---- the sheet ------------------------------------------------------------------------------
const AGENT = SHEET.slice(SHEET.indexOf("/* ---- the agent writing"), SHEET.indexOf("/* ---- the page turn"));
// a rule's body: the first one written for the selector exactly, alone or opening a block
function rule(selector: string, sheet = SHEET){
  const at = sheet.indexOf("\n" + selector + "{");
  assert.ok(at >= 0, "no rule for " + selector);
  return sheet.slice(at + selector.length + 2, sheet.indexOf("}", at));
}
function declared(body: string, name: string){
  const m = new RegExp("(?:^|[\\s;{])" + name.replace(/[-]/g, "\\-") + ":([^;]+)(?:;|$)").exec(body);
  assert.ok(m, "no " + name + " in " + body);
  return m[1].trim();
}
// a value's words, split at the spaces that stand outside every bracket
function words(value: string){
  const out = [""];
  let depth = 0;
  for (const c of value){
    if (c === " " && !depth){ out.push(""); continue; }
    if (c === "(") depth++;
    if (c === ")") depth--;
    out[out.length - 1] += c;
  }
  return out.filter(Boolean);
}
// a length worked out in --u, with the names it reads given (a fallback is read past, and one
// that is itself a var() is read past too: the innermost goes first)
function px(expression: string, names: Record<string, number> = {}){
  let plain = expression;
  for (let again = true; again;){
    again = false;
    plain = plain.replace(/var\((--[\w-]+)(?:, *[^()]+)?\)/, (_, name: string) => {
      again = true;
      if (name === "--u") return "1";
      assert.ok(name in names, "no value for " + name + " in " + expression);
      return String(names[name]);
    });
  }
  plain = plain.replace(/calc\(/g, "(");
  assert.match(plain, /^[0-9+\-*/(). ]+$/, "not a plain length: " + expression);
  return Function("return (" + plain + ")")() as number;
}

// the phone's own sheet, the page's style in m.html's head (the second one: the first is the
// curtain's, which comes first in the file), which the shared sheet is read after
const PHONE = fs.readFileSync(path.join(APP, "m.html"), "utf8");
const PHONE_SHEET_AT = PHONE.indexOf("<style>", PHONE.indexOf("</style>"));
const PHONE_SHEET = PHONE.slice(PHONE_SHEET_AT, PHONE.indexOf("</style>", PHONE_SHEET_AT));

test("the sign stands in a row of its own, in the chosen measures: 22 under the bubble, its gap over the typing row's line, and in from the seat's left", () => {
  const tag = px(declared(rule(".answered"), "--answ-tag"));
  assert.equal(tag, 17);
  assert.equal(px(declared(rule(".sentsign"), "--answ-tag")), tag, "the sign reads another room than the bubble keeps");
  const sign = rule(".sentsign", AGENT);
  const [top, right, bottom, left] = words(declared(sign, "margin"));
  assert.match(sign, /align-self:flex-start/);
  assert.match(sign, /pointer-events:none/);
  // the phone gives its own measures in its own sheet, on a rule that wins over the
  // shared one read after it, and the Mac board none of its own
  const phoneRule = /\n {2}\.sentwrap > \.sentsign\{([^}]+)\}/.exec(PHONE_SHEET);
  assert.ok(phoneRule, "the phone gives no measures of its own");
  assert.doesNotMatch(fs.readFileSync(path.join(APP, "index.html"), "utf8"), /\.sentsign/, "the Mac board sets the sign's measures again");
  // the chosen values: the Mac's and the phone's
  for (const [name, own, under, over, inset] of [["the Mac board", sign, 22, 11.9625, 7], ["the phone", phoneRule[1], 22, 17, 5]] as const){
    const names: Record<string, number> = { "--answ-tag": tag, "--sp-s": 8.55,
      "--sign-under": px(declared(own, "--sign-under")), "--sign-over": px(declared(own, "--sign-over")),
      "--sign-in": px(declared(own, "--sign-in")) };
    // under the bubble's foot, past the room it keeps for its word
    assert.equal(px(top, names) + tag, under, name + ": under the bubble");
    // over the typing row's line, past the seat's own step under it
    for (const step of [8.55, 8, 0]) assert.ok(Math.abs(px(bottom, { ...names, "--sp-s": step + 3, "--seat-foot": step }) + step - over) < 1e-9, name + ": over the line");
    assert.equal(px(right, names), 0);
    assert.equal(px(left, names), inset, name + ": in from the seat's left");
  }
  // the type, and its line held, so no frame of the symbol moves the bubbles over it
  assert.match(sign, /font:400 calc\(12 \* var\(--u\)\)\/1\.25 "SF Mono", ui-monospace, Menlo, monospace;/);
  assert.equal(px(declared(sign, "height")), 15);
  assert.match(sign, /color:#660000;/);
  assert.match(sign, /white-space:nowrap/);
  assert.match(rule(".sentsign > .sym", AGENT), /^display:inline-block; width:1ch$/);
  // the phone changes the measures alone: its look is the Mac board's
  assert.doesNotMatch(phoneRule[1].replace(/--sign-(under|over|in):calc\([^;]+\)(;|$)/g, ""), /\S/, "the phone changes more than the measures");
});

test("every length of the sign is in --u or in its own type, never a bare pixel", () => {
  const phoneRule = /\n {2}\.sentwrap > \.sentsign\{[^}]+\}/.exec(PHONE_SHEET)![0];
  for (const css of [AGENT, phoneRule]){
    const lengths = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/var\(--sp-s, 0px\)/g, "");
    assert.doesNotMatch(lengths, /\d(px|pt|rem|em|vw|vh|vmin|vmax)\b/, "a length that does not follow the page's scale");
  }
  assert.equal((AGENT.match(/\* var\(--u\)/g) || []).length, 5);
  assert.equal((phoneRule.match(/\* var\(--u\)/g) || []).length, 3);
});

test("no glimmer on the word, and one style for every reader: no animation, sweep or gradient of the sheet's", () => {
  const css = AGENT.replace(/\/\*[\s\S]*?\*\//g, "");
  const signRules = [...css.matchAll(/(^|\n)([^{}\n]*\.sentsign[^{}\n]*)\{([^}]*)\}/g)].map(m => m[2] + "{" + m[3]);
  assert.ok(signRules.length >= 2);
  for (const one of signRules) assert.doesNotMatch(one, /animation|transition|gradient|background|clip|mask|opacity/, one);
  assert.doesNotMatch(css, /@keyframes|prefers-reduced-motion/, "a motion of the sheet's, or a style for less motion");
  assert.doesNotMatch(AGENT, /#432BFF|purple|violet/i);
  // nor does the page's frame touch the word: it writes the symbol alone
  const turn = LOGIC.slice(LOGIC.indexOf("function typingTurn("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function typingTurn(")));
  assert.match(turn, /sym\.textContent = glyph/);
  assert.doesNotMatch(turn, /style|color|childNodes|lastChild/);
});

test("the page turn carries the sign up as it stands, and leaves it with bubbles that stay", () => {
  const sheet = LOGIC.slice(LOGIC.indexOf("function turnSheet("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function turnSheet(")));
  // pictured where it stands in its motion, and left out of the picture with the bubbles that stay
  assert.match(sheet, /if \(signAt >= 0 && el\.signRun && seatCopy\)\s+Object\.assign\(\(seatCopy\.children\[signAt\]\)\.style, \{ \.\.\.signRow\(el\.sentSign\), clipPath:"inset\(0px\)" \}\);/);
  assert.match(sheet, /if \(stays\.includes\(node\) \|\| i === signAt\) copies\[i\]\.remove\(\);/);
  // on the way up it gives way before the seat's picture does (turnhand, from 45%), so the
  // new answer comes up in its room with nothing over it
  assert.match(SHEET, /\n@keyframes turnsign\{45%, to\{opacity:0\}\}\n\.turnpage\.gliding > \.sentwrap > \.sentsign\{animation:turnsign var\(--turn-glide\) var\(--gentle\) both\}/);
  assert.match(SHEET, /\n@keyframes turnhand\{45%\{opacity:1\} to\{opacity:0\}\}/);
  // under bubbles that stay, its row closes on the glide itself (turnGo), with the sheet's foot
  // following the bubble over it down, so that bubble settles once and never stands raised
  const go = LOGIC.slice(LOGIC.indexOf("function turnGo("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function turnGo(")));
  assert.match(go, /turnSignShut\(el, turn\);/);
  const shut = LOGIC.slice(LOGIC.indexOf("function turnSignShut("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function turnSignShut(")));
  assert.match(shut, /signMove\(el, false, TURN_GLIDE_MS\);/);
  assert.match(shut, /sheet\.animate\(\[\{ height:region \+ "px" \}, \{ height:\(region \+ depth\) \+ "px" \}\],\s+\{ duration:TURN_GLIDE_MS, easing:SENT_GLIDE_EASE, fill:"both" \}\);/);
  // and drawn again once the glide has landed, for a sign the glide did not close
  const end = LOGIC.slice(LOGIC.indexOf("function turnEnd("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function turnEnd(")));
  assert.match(end, /if \(turn\.sheet\) turn\.sheet\.remove\(\);[\s\S]*\/\/[^\n]*\n\s+if \(el\.sentSign\) sentTypingDraw\(el\);\s*$/);
  // the rest of the reading that brought the answer waits for the glide: the board's draw pass and the phone's building of cards
  assert.match(fs.readFileSync(path.join(APP, "index.html"), "utf8"), /if \(turnsGoing\(\)\)\{\s+await turnsLanded\(\);/);
  assert.match(PHONE, /if \(turnsGoing\(\)\)\{ const asked = reachAsk; turnsLanded\(\)/);
  // a seat drawn again with the same bubbles still lets go of a sign whose answer landed
  const sync = LOGIC.slice(LOGIC.indexOf("function syncSent("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function syncSent(")));
  assert.match(sync, /if \(el\.sent && el\.sentKey === key\)\{\s+if \(el\.signAnswered\) sentTypingDraw\(el\);\s+return;\s+\}/);
});

test("both pages draw the sign before an answer turns its page, and the phone again on an unchanged reading", () => {
  for (const [file, draws] of [["index.html", 2], ["m.html", 1]] as const){
    const text = fs.readFileSync(path.join(APP, file), "utf8");
    const calls = [...text.matchAll(/sentTyping\(el, agentTypingOn\(state, b\), b\);/g)].map(m => m.index!);
    assert.equal(calls.length, draws, file);
    for (const at of calls){
      const turn = text.indexOf("turnBegin(el, b)", at);
      assert.ok(turn > at && turn - at < 900, file + ": the sign is not drawn just before the page turn");
    }
  }
  assert.match(PHONE, /if \(JSON\.stringify\(lastState\.agentTyping \|\| null\) !== typingWas\)\s+for \(const b of lastState\.boxes\) if \(els\[b\.id\]\) sentTyping\(els\[b\.id\], agentTypingOn\(lastState, b\), b\);/);
});
