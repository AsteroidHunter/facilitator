// The sign under the reader's last message while the card's agent is writing
// words for it (card-logic.js: agentTypingOn, sentTyping, and the seat syncSent
// puts each new bubble in): three dots on the phone, and on the Mac board a
// turning symbol, a word of Facilitator's own and an ellipsis, as "✻ Drafting …".
// Pinned the way the reference app pins its own typing dots (paratrooper's
// pwa/tests/dots.test.ts): against a stand-in of the few node calls the module
// makes, with the order of the seat's children as what is checked, so no
// browser is needed. The device bug that reference was written for: a message
// sent while the dots showed was added past them and landed below them. Here
// every new bubble is seated before the sign, so it stays under whatever the
// reader sends.
//
// Beside it: the desktop sign's form and words, its word kept for one answer,
// its symbol's turn with the word left still, the phone keeping the dots, the
// sheet's row of its own in the owner's measures with every length in --u, and
// both pages drawing the sign before an answer turns its page, so a landed
// answer never carries it. Where it stands on screen, on the Mac board and on
// the phone, is agent-typing-dots-browser.test.cts; the board's signal is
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
const sandbox: Record<string, any> = {
  document: { createElement: node, createTextNode: (text: string) => Object.assign(node("#text"), { textContent: text }),
              getElementById: () => null, querySelector: () => null,
              querySelectorAll: () => [], addEventListener: noop, body: node() },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: (fn: (now: number) => void) => { frames.push(fn); return frames.length; },
  performance: { now: () => clock }, matchMedia: () => calm,
  console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {},
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(LOGIC, sandbox);
const { agentTypingOn, sentTyping, sentSignIn, dropSent, typingFrame } = sandbox;
// the list, as an array of this file's own, so it compares with one written here
const WORDS: string[] = Array.from(vm.runInContext("TYPING_WORDS", sandbox));
// the kind of sign the page has set: the phone's dots, as card-logic.js starts, or the desktop's word
const kind = (sign: "dots" | "word") => vm.runInContext(`typingSign = "${sign}"`, sandbox);

// a card's seat with its bubbles, the newest last, as syncSent leaves it
function card(...ids: string[]): any {
  const sentwrap = node();
  sentwrap.page = true;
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
  sentTyping(el, true, "m9");
  assert.deepEqual(order(el), ["m1", "m2", "sentdots"]);
  const dots = el.sentwrap.lastElementChild;
  assert.equal(dots, el.sentSign);
  assert.equal(dots.children.length, 3);
  assert.equal(dots.attributes["aria-hidden"], "true");
  assert.equal(dots.attributes.tabindex, undefined, "the dots take no keys");
});

test("a send during the dots is seated above them", () => {
  const el = card("m1");
  sentTyping(el, true, "m9");
  send(el, "w1");
  assert.deepEqual(order(el), ["m1", "w1", "sentdots"]);
});

test("two sends during the dots stack as a run with the dots below both", () => {
  const el = card("m1");
  sentTyping(el, true, "m9");
  for (const id of ["w1", "w2"]) send(el, id);
  sentTyping(el, true, "m9");   // the next reading
  assert.deepEqual(order(el), ["m1", "w1", "w2", "sentdots"]);
});

test("no dots on screen: a send lands at the end as it always did", () => {
  const el = card("m1");
  send(el, "w1");
  assert.deepEqual(order(el), ["m1", "w1"]);
  sentTyping(el, false, "m9");
  assert.deepEqual(order(el), ["m1", "w1"]);
});

test("dots already under the newest bubble are not touched, so their blink runs on", () => {
  const el = card("m1");
  sentTyping(el, true, "m9");
  const dots = el.sentSign;
  const before = moves;
  sentTyping(el, true, "m9");
  sentTyping(el, true, "m9");
  assert.equal(moves, before, "the dots were moved again");
  assert.equal(el.sentSign, dots);
});

test("the words stopping take the dots away, and words again bring them back", () => {
  const el = card("m1");
  sentTyping(el, true, "m9");
  sentTyping(el, false, "m9");
  assert.deepEqual(order(el), ["m1"]);
  assert.equal(el.sentSign, null);
  sentTyping(el, true, "m9");
  assert.deepEqual(order(el), ["m1", "sentdots"]);
});

test("a card with nothing of the reader's at its foot shows none, and its first bubble brings them", () => {
  const el = card();
  sentTyping(el, true, "m9");
  assert.deepEqual(order(el), []);
  el.sentwrap.appendChild(bubble("m1"));
  sentTyping(el, true, "m9");
  assert.deepEqual(order(el), ["m1", "sentdots"]);
});

test("the bubbles leaving the card, as an answer lands, take the dots with them", () => {
  const el = card("m1", "m2");
  sentTyping(el, true, "m9");
  dropSent(el);
  assert.deepEqual(order(el), []);
  assert.equal(el.sentSign, null);
});

test("syncSent seats every new bubble before the dots and draws them last", () => {
  const body = LOGIC.slice(LOGIC.indexOf("function syncSent("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function syncSent(")));
  assert.match(body, /else el\.sentwrap\.insertBefore\(panel, sentSignIn\(el\)\);/);
  assert.doesNotMatch(body, /sentwrap\.appendChild\(/, "a bubble appended past the dots lands below them");
  assert.match(body, /sentCoalesce\(el\);\s*sentTypingDraw\(el\);\s*$/);
  // and nothing else adds to the seat after its bubbles
  const adds = LOGIC.match(/sentwrap!?\.(appendChild|append)\(/g) || [];
  assert.deepEqual(adds, [], "something else adds to the seat");
});

// ---- the desktop's sign -------------------------------------------------------------------
// the sign's text as the page reads it: the symbol, then the words after it
const said = (sign: any) => sign.children.map((n: any) => n.textContent).join("");
const SYMBOLS = ["·", "✢", "✳", "✶", "✻", "✽"];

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

test("the desktop's sign reads as the symbol, a space, a word of the list, a space and an ellipsis, with nothing after it", () => {
  kind("word");
  try {
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++){
      const el = card("m1");
      sentTyping(el, true, "w" + i);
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
    // a word is drawn at random from the whole list
    assert.ok(seen.size >= 30, "only " + seen.size + " of the 34 words came up in 400 signs");
  } finally { kind("dots"); }
});

test("one word an answer: kept through a pause in the words and on the card's other face, and a new pick once the answer lands", () => {
  kind("word");
  const pageMath = vm.runInContext("Math", sandbox), random = pageMath.random;
  try {
    let next = 0;
    pageMath.random = () => next;
    const word = (el: any) => /^\S+ (\S+) …$/u.exec(said(el.sentSign))![1];
    const large = card("m1"), small = card("m1");
    next = 0;
    sentTyping(large, true, "c1");
    assert.equal(word(large), WORDS[0]);
    next = 0.5;
    sentTyping(small, true, "c1");
    assert.equal(word(small), WORDS[0], "the card's small face shows another word");
    // the agent pauses: the sign goes, and comes back with the same word
    sentTyping(large, false, "c1");
    assert.equal(large.sentSign, null);
    sentTyping(large, true, "c1");
    assert.equal(word(large), WORDS[0], "a pause in the words took a new word");
    // another card takes its own
    const other = card("m2");
    sentTyping(other, true, "c2");
    assert.equal(word(other), WORDS[17]);
    // the answer lands: the waiting messages leave, and the next answer takes a new word
    dropSent(large);
    dropSent(small);
    large.sentwrap.appendChild(bubble("m3"));
    next = 0.99;
    sentTyping(large, true, "c1");
    assert.equal(word(large), WORDS[33]);
    // and the signs go, so the frames the next test counts are its own
    dropSent(large);
    dropSent(other);
  } finally { pageMath.random = random; kind("dots"); }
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

  // on the page: the frames write the symbol and leave the words alone
  kind("word");
  try {
    frame(10000);   // what is still asked for runs, and lets go of the symbols already gone
    const el = card("m1");
    sentTyping(el, true, "t1");
    const [sym, words] = el.sentSign.children;
    const text = words.textContent;
    const shown: string[] = [];
    for (let t = 0; t <= 2000; t += 50){
      frame(10000 + t);
      shown.push(sym.textContent);
      assert.equal(words.textContent, text, "the word was written again");
      assert.equal(words.style.color, undefined);
    }
    assert.ok(new Set(shown).size >= 6, "the symbol did not turn: " + [...new Set(shown)].join(" "));
    assert.equal(frames.length, 1, "more than one frame asked for at a time");
    // less motion changes nothing: the symbol keeps turning
    calm.matches = true;
    const calmShown: string[] = [];
    for (let t = 3000; t <= 5000; t += 50){
      frame(10000 + t);
      calmShown.push(sym.textContent);
    }
    assert.ok(new Set(calmShown).size >= 6 && !calmShown.includes("●"), "the symbol stopped for less motion: " + [...new Set(calmShown)].join(" "));
    calm.matches = false;
    // the sign gone, the frames stop
    sentTyping(el, false, "t1");
    frame(14000);
    assert.equal(frames.length, 0, "the frames ran on with no sign");
  } finally { calm.matches = false; kind("dots"); }
});

test("a reader who asked for less motion sees the desktop's symbol come as the first of its turn", () => {
  kind("word");
  calm.matches = true;
  try {
    const el = card("m1");
    sentTyping(el, true, "s1");
    assert.equal(el.sentSign.children[0].textContent, "·\uFE0E");
  } finally { calm.matches = false; kind("dots"); }
});

test("the phone keeps its three dots: only the desktop sets the word", () => {
  assert.match(LOGIC, /\nlet typingSign = "dots";\n/);
  const board = fs.readFileSync(path.join(APP, "index.html"), "utf8");
  assert.equal([...board.matchAll(/\btypingSign = "word";/g)].length, 1, "the desktop does not show the word");
  const phone = fs.readFileSync(path.join(APP, "m.html"), "utf8");
  assert.doesNotMatch(phone, /\btypingSign\s*=/, "the phone sets a sign of its own");
  const el = card("m1");
  sentTyping(el, true, "p1");
  assert.equal(el.sentSign.className, "sentdots");
  assert.equal(el.sentSign.children.length, 3);
  assert.ok(el.sentSign.children.every((dot: any) => dot.textContent === ""), "the phone's dots carry words");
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
// a length worked out in --u, with the names it reads given (a fallback is read past)
function px(expression: string, names: Record<string, number> = {}){
  const plain = expression.replace(/var\((--[\w-]+)(?:, *[^)]+)?\)/g, (_, name: string) => {
    if (name === "--u") return "1";
    assert.ok(name in names, "no value for " + name + " in " + expression);
    return String(names[name]);
  }).replace(/calc\(/g, "(");
  assert.match(plain, /^[0-9+\-*/(). ]+$/, "not a plain length: " + expression);
  return Function("return (" + plain + ")")() as number;
}

test("the sign stands in a row of its own, in the owner's measures: 22 under the bubble, its gap over the typing row's line, and in from the seat's left", () => {
  const tag = px(declared(rule(".answered"), "--answ-tag"));
  assert.equal(tag, 17);
  assert.equal(px(declared(rule(".sentdots, .sentsign"), "--answ-tag")), tag, "the sign reads another room than the bubble keeps");
  const both = /\n\.sentdots, \.sentsign\{\n([^}]+)\}/.exec(AGENT);
  assert.ok(both, "no rule the two signs share");
  const [top, right, bottom, left] = words(declared(both[1], "margin"));
  assert.match(both[1], /align-self:flex-start/);
  assert.match(both[1], /pointer-events:none/);
  // the owner's values: the Mac's (the desktop's word) and the phone's (its dots)
  for (const [selector, under, over, inset] of [[".sentsign", 22, 11.9625, 7], [".sentdots", 22, 17, 5]] as const){
    const own = rule(selector, AGENT);
    const names = { "--answ-tag": tag, "--sp-s": 8.55,
      "--sign-under": px(declared(own, "--sign-under")), "--sign-over": px(declared(own, "--sign-over")),
      "--sign-in": px(declared(own, "--sign-in")) };
    // under the bubble's foot, past the room it keeps for its word
    assert.equal(px(top, names) + tag, under, selector + ": under the bubble");
    // over the typing row's line, past the seat's own step under it
    for (const step of [8.55, 8, 0]) assert.ok(Math.abs(px(bottom, { ...names, "--sp-s": step }) + step - over) < 1e-9, selector + ": over the line");
    assert.equal(px(right, names), 0);
    assert.equal(px(left, names), inset, selector + ": in from the seat's left");
  }
  // the desktop's type, and its line held, so no frame of the symbol moves the bubbles over it
  const sign = rule(".sentsign", AGENT);
  assert.match(sign, /font:400 calc\(12 \* var\(--u\)\)\/1\.25 "SF Mono", ui-monospace, Menlo, monospace;/);
  assert.equal(px(declared(sign, "height")), 15);
  assert.match(sign, /color:#660000;/);
  assert.match(sign, /white-space:nowrap/);
  assert.match(rule(".sentsign > .sym", AGENT), /^display:inline-block; width:1ch$/);
  // the phone's dots stand in a row as tall as they are
  assert.doesNotMatch(rule(".sentdots", AGENT), /height/);
});

test("every length of the sign is in --u or in its own type, never a bare pixel", () => {
  const lengths = AGENT.replace(/\/\*[\s\S]*?\*\//g, "").replace(/var\(--sp-s, 0px\)/g, "");
  assert.doesNotMatch(lengths, /\d(px|pt|rem|em|vw|vh|vmin|vmax)\b/, "a length that does not follow the page's scale");
  assert.ok((lengths.match(/\* var\(--u\)/g) || []).length >= 12);
});

test("no glimmer on the word: the desktop's sign has no animation, sweep or gradient of its own", () => {
  const css = AGENT.replace(/\/\*[\s\S]*?\*\//g, "");
  const signRules = [...css.matchAll(/(^|\n)([^{}\n]*\.sentsign[^{}\n]*)\{([^}]*)\}/g)].map(m => m[2] + "{" + m[3]);
  assert.ok(signRules.length >= 2);
  for (const one of signRules) assert.doesNotMatch(one, /animation|transition|gradient|background|clip|mask|opacity/, one);
  assert.doesNotMatch(css, /@keyframes\s+(?!sentdots\{)/, "a motion other than the phone's dots");
  // nor does the page's frame touch the word: it writes the symbol alone
  const turn = LOGIC.slice(LOGIC.indexOf("function typingTurn("), LOGIC.indexOf("\n}\n", LOGIC.indexOf("function typingTurn(")));
  assert.match(turn, /sym\.textContent = glyph/);
  assert.doesNotMatch(turn, /style|color|childNodes|lastChild/);
});

test("the dots are the card's own quiet ink, and blink in a wave for every reader", () => {
  const dot = rule(".sentdots > span", AGENT);
  assert.match(dot, /background:var\(--sub\)/);
  assert.match(dot, /animation:sentdots 1\.2s infinite both/);
  assert.match(AGENT, /\.sentdots > span:nth-child\(2\)\{animation-delay:\.2s\}/);
  assert.match(AGENT, /\.sentdots > span:nth-child\(3\)\{animation-delay:\.4s\}/);
  assert.match(AGENT, /@keyframes sentdots\{/);
  assert.doesNotMatch(AGENT.slice(AGENT.indexOf(".sentdots, .sentsign{"), AGENT.indexOf(".sentsign > .sym")), /prefers-reduced-motion/);
  assert.doesNotMatch(AGENT, /#432BFF|purple|violet/i);
});

test("both pages draw the sign before an answer turns its page, and the phone again on an unchanged reading", () => {
  for (const [page, draws] of [["index.html", 2], ["m.html", 1]] as const){
    const text = fs.readFileSync(path.join(APP, page), "utf8");
    const calls = [...text.matchAll(/sentTyping\(el, agentTypingOn\(state, b\), b\.id\);/g)].map(m => m.index!);
    assert.equal(calls.length, draws, page);
    for (const at of calls){
      const turn = text.indexOf("turnBegin(el, b)", at);
      assert.ok(turn > at && turn - at < 900, page + ": the sign is not drawn just before the page turn");
    }
  }
  const phone = fs.readFileSync(path.join(APP, "m.html"), "utf8");
  assert.match(phone, /if \(JSON\.stringify\(lastState\.agentTyping \|\| null\) !== typingWas\)\s+for \(const b of lastState\.boxes\) if \(els\[b\.id\]\) sentTyping\(els\[b\.id\], agentTypingOn\(lastState, b\), b\.id\);/);
});
