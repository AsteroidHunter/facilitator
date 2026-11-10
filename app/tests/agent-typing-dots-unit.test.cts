// The three dots under the reader's last message while the card's agent is
// writing words for it (card-logic.js: agentTypingOn, sentTyping, and the seat
// syncSent puts each new bubble in), pinned the way the reference app pins its
// own typing dots (paratrooper's pwa/tests/dots.test.ts): against a stand-in of
// the few node calls the module makes, with the order of the seat's children
// as what is checked, so no browser is needed. The device bug that reference
// was written for: a message sent while the dots showed was added past them
// and landed below them. Here every new bubble is seated before the dots, so
// they stay under whatever the reader sends.
//
// Beside it, the sheet's rule that the dots take no room is worked out from
// card-tokens.css, and both pages are checked to draw the dots before an
// answer turns its page, so a landed answer never carries them. Where they
// stand on screen, on the Mac board and on the phone, is
// agent-typing-dots-browser.test.cts; the board's signal is test_agent_typing.py.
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
// appendChild / insertBefore moving a node rather than copying it, as the DOM does
let moves = 0;
function node(tag = "div"): any {
  const self: any = { tagName: tag.toUpperCase(), className: "", textContent: "", children: [], parentNode: null,
                      attributes: {}, style: {}, dataset: {} };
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
  self.setAttribute = (name: string, value: unknown) => { self.attributes[name] = String(value); };
  self.addEventListener = noop;
  Object.defineProperty(self, "lastElementChild", { get: () => self.children[self.children.length - 1] || null });
  return self;
}
const sandbox: Record<string, any> = {
  document: { createElement: node, getElementById: () => null, querySelector: () => null,
              querySelectorAll: () => [], addEventListener: noop, body: node() },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {},
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(LOGIC, sandbox);
const { agentTypingOn, sentTyping, sentDotsIn, dropSent } = sandbox;

// a card's seat with its bubbles, the newest last, as syncSent leaves it
function card(...ids: string[]): any {
  const sentwrap = node();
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
  el.sentwrap.insertBefore(panel, sentDotsIn(el));
  el.sent = panel;
  return panel;
}

test("the board's reading names the card for its own lane alone", () => {
  const reading = { agentTyping: { demo: "m2" } };
  assert.equal(agentTypingOn(reading, { id: "m2", owner: "demo" }), true);
  assert.equal(agentTypingOn(reading, { id: "m3", owner: "demo" }), false);    // another card of the lane
  assert.equal(agentTypingOn(reading, { id: "m2", owner: "other" }), false);   // the same id in another lane
  assert.equal(agentTypingOn({ agentTyping: {} }, { id: "m2", owner: "demo" }), false);
  // a board from before the field sends none, and nothing shows
  assert.equal(agentTypingOn({}, { id: "m2", owner: "demo" }), false);
  assert.equal(agentTypingOn(null, { id: "m2", owner: "demo" }), false);
  assert.equal(agentTypingOn({ agentTyping: { facilitator: "m1" } }, { id: "m1" }), true);
});

test("fresh dots land after the newest bubble, hidden from a screen reader, three of them", () => {
  const el = card("m1", "m2");
  sentTyping(el, true);
  assert.deepEqual(order(el), ["m1", "m2", "sentdots"]);
  const dots = el.sentwrap.lastElementChild;
  assert.equal(dots, el.sentDots);
  assert.equal(dots.children.length, 3);
  assert.equal(dots.attributes["aria-hidden"], "true");
  assert.equal(dots.attributes.tabindex, undefined, "the dots take no keys");
});

test("a send during the dots is seated above them", () => {
  const el = card("m1");
  sentTyping(el, true);
  send(el, "w1");
  assert.deepEqual(order(el), ["m1", "w1", "sentdots"]);
});

test("two sends during the dots stack as a run with the dots below both", () => {
  const el = card("m1");
  sentTyping(el, true);
  for (const id of ["w1", "w2"]) send(el, id);
  sentTyping(el, true);   // the next reading
  assert.deepEqual(order(el), ["m1", "w1", "w2", "sentdots"]);
});

test("no dots on screen: a send lands at the end as it always did", () => {
  const el = card("m1");
  send(el, "w1");
  assert.deepEqual(order(el), ["m1", "w1"]);
  sentTyping(el, false);
  assert.deepEqual(order(el), ["m1", "w1"]);
});

test("dots already under the newest bubble are not touched, so their blink runs on", () => {
  const el = card("m1");
  sentTyping(el, true);
  const dots = el.sentDots;
  const before = moves;
  sentTyping(el, true);
  sentTyping(el, true);
  assert.equal(moves, before, "the dots were moved again");
  assert.equal(el.sentDots, dots);
});

test("the words stopping take the dots away, and words again bring them back", () => {
  const el = card("m1");
  sentTyping(el, true);
  sentTyping(el, false);
  assert.deepEqual(order(el), ["m1"]);
  assert.equal(el.sentDots, null);
  sentTyping(el, true);
  assert.deepEqual(order(el), ["m1", "sentdots"]);
});

test("a card with nothing of the reader's at its foot shows none, and its first bubble brings them", () => {
  const el = card();
  sentTyping(el, true);
  assert.deepEqual(order(el), []);
  el.sentwrap.appendChild(bubble("m1"));
  sentTyping(el, true);
  assert.deepEqual(order(el), ["m1", "sentdots"]);
});

test("the bubbles leaving the card, as an answer lands, take the dots with them", () => {
  const el = card("m1", "m2");
  sentTyping(el, true);
  dropSent(el);
  assert.deepEqual(order(el), []);
  assert.equal(el.sentDots, null);
});

test("syncSent seats every new bubble before the dots and draws them last", () => {
  const body = LOGIC.slice(LOGIC.indexOf("function syncSent("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function syncSent(")));
  assert.match(body, /else el\.sentwrap\.insertBefore\(panel, sentDotsIn\(el\)\);/);
  assert.doesNotMatch(body, /sentwrap\.appendChild\(/, "a bubble appended past the dots lands below them");
  assert.match(body, /sentCoalesce\(el\);\s*sentTypingDraw\(el\);\s*$/);
  // and nothing else adds to the seat after its bubbles
  const adds = LOGIC.match(/sentwrap!?\.(appendChild|append)\(/g) || [];
  assert.deepEqual(adds, [], "something else adds to the seat");
});

// the sheet: px for --u, and the room the newest bubble keeps under its foot
function rule(selector: string){
  const at = SHEET.indexOf("\n" + selector + "{");
  assert.ok(at >= 0, "no rule for " + selector);
  return SHEET.slice(at, SHEET.indexOf("}", at));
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
function px(expression: string, tag: number){
  const plain = expression.replace(/var\(--u\)/g, "1").replace(/var\(--answ-tag\)/g, String(tag)).replace(/calc\(/g, "(");
  assert.match(plain, /^[0-9+\-*/(). ]+$/, "not a plain length: " + expression);
  return Function("return (" + plain + ")")() as number;
}

test("the dots take no room: their margins give back exactly the room they stand in", () => {
  const tag = px(/--answ-tag:([^;]+);/.exec(rule(".answered"))![1].trim(), 0);
  assert.equal(tag, 17);
  const own = /\n\.sentdots\{--answ-tag:([^}]+)\}/.exec(SHEET);
  assert.ok(own, "the dots read no room of the bubble's");
  assert.equal(px(own[1].trim(), 0), tag, "the dots read another room than the bubble keeps");
  const dots = SHEET.match(/\n\.sentdots\{\n([^}]+)\}/)![1];
  const height = px(/height:([^;]+);/.exec(dots)![1].trim(), tag);
  const [top, , bottom] = words(/margin:([^;]+);/.exec(dots)![1].trim());
  assert.ok(Math.abs(px(top, tag) + height + px(bottom, tag)) < 1e-9, "the dots take room of their own");
  // they stand where the word does: its line, three px under the bubble's foot
  const mark = rule(".answered[data-mark]::after");
  assert.match(mark, /padding-top:calc\(3 \* var\(--u\)\)/);
  assert.match(mark, /font:calc\(10\.5 \* var\(--u\)\)\/1\.35/);
  assert.equal(px(top, tag) + tag, 3);
  assert.equal(height, 10.5 * 1.35);
  assert.match(dots, /align-self:flex-start/);
  assert.match(dots, /pointer-events:none/);
});

test("the dots are the card's own quiet ink, blink in a wave, and stand still for less motion", () => {
  const dot = rule(".sentdots > span");
  assert.match(dot, /background:var\(--sub\)/);
  assert.match(dot, /animation:sentdots 1\.2s infinite both/);
  assert.match(SHEET, /\.sentdots > span:nth-child\(2\)\{animation-delay:\.2s\}/);
  assert.match(SHEET, /\.sentdots > span:nth-child\(3\)\{animation-delay:\.4s\}/);
  assert.match(SHEET, /@keyframes sentdots\{/);
  const own = SHEET.slice(SHEET.indexOf("/* ---- the agent writing"));
  const still = own.slice(own.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(still.slice(0, still.indexOf("\n}")), /\.sentdots > span\{animation:none/);
  assert.doesNotMatch(own.slice(0, own.indexOf("\n}", own.indexOf("@media")) + 2), /#432BFF|purple|violet/i);
});

test("both pages draw the dots before an answer turns its page, and the phone again on an unchanged reading", () => {
  for (const [page, draws] of [["index.html", 2], ["m.html", 1]] as const){
    const text = fs.readFileSync(path.join(APP, page), "utf8");
    const calls = [...text.matchAll(/sentTyping\(el, agentTypingOn\(state, b\)\);/g)].map(m => m.index!);
    assert.equal(calls.length, draws, page);
    for (const at of calls){
      const turn = text.indexOf("turnBegin(el, b)", at);
      assert.ok(turn > at && turn - at < 900, page + ": the dots are not drawn just before the page turn");
    }
  }
  const phone = fs.readFileSync(path.join(APP, "m.html"), "utf8");
  assert.match(phone, /if \(JSON\.stringify\(lastState\.agentTyping \|\| null\) !== typingWas\)\s+for \(const b of lastState\.boxes\) if \(els\[b\.id\]\) sentTyping\(els\[b\.id\], agentTypingOn\(lastState, b\)\);/);
});
