// the panel of messages a reply was given, the same panel holding what has been
// sent and not answered yet, and the page turn between the two, with no browser
// and no board. the real card-logic.js and card-markdown.js run in a sandbox
// over a small stand-in dom, so the markup the panels are built from, the batch
// each reply shows, the history stepper's own batches, the press that opens and
// cuts back a long batch on the old answered box's fold run, a send landing the
// sent panel cut, and the order of a page turn are all read off the code the
// pages ship. the stand-in lays nothing out: a test writes the heights a browser
// would report, and ends a run by firing the transition's end or the timer
// behind it. what a browser alone can say, how it looks and how the motion runs
// on screen, is not claimed here: the sheet and the pages are read as text only
// for the rules and the wiring the design rests on. every card, reply and
// message below is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const TOKENS = readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const DESKTOP = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
const markdown: CardMarkdownApi = require("../card-markdown.js");
const { drawn }: import("./sent-flight-drawn.cts").Api = require("./sent-flight-drawn.cts");

// ---- the stand-in dom ---------------------------------------------------------
// just enough of an element for the panel: classes, attributes, children, a
// click, inline style with a record of every height written, and an innerHTML
// that builds the child elements its tags name, and the text between them as
// text nodes, so the panel's own markup and its words can be walked. a text
// node reports whatever line boxes a test lays it out on (rects), and an
// element can be given a box of its own (rect), the way a picture has one
const VOID = new Set(["br", "img", "hr", "input", "source", "wbr"]);
function textNode(text: string) {
  const node: AnsweredPanelText = {
    nodeType: 3, textContent: text, parentNode: null, rects: [],
    // the browser's own for a text node: its words by another name, and a split at an offset
    // that leaves the first part here and gives the rest to a node standing right after it
    get data() { return node.textContent; },
    set data(value) { node.textContent = String(value); },
    splitText(at) {
      const tail = textNode(node.textContent.slice(at));
      node.textContent = node.textContent.slice(0, at);
      const parent = node.parentNode;
      if (parent) parent.insertBefore(tail, parent.childNodes[parent.childNodes.indexOf(node) + 1] || null);
      return tail;
    },
    remove() {
      const parent = node.parentNode;
      if (!parent) return;
      parent.childNodes.splice(parent.childNodes.indexOf(node), 1);
      node.parentNode = null;
    },
  };
  return node;
}
function inlineStyle(): AnsweredPanelStyle {
  const props: Record<string, string> = {};
  const priorities: Record<string, string> = {};
  return {
    heights: [],
    // every transform written, in order, the way heights are kept
    transforms: [],
    get transform() { return props.transform || ""; },
    set transform(value) {
      if (value) props.transform = String(value); else delete props.transform;
      this.transforms.push(String(value));
    },
    setProperty(name, value, priority = "") { props[name] = String(value); priorities[name] = priority; },
    removeProperty(name) { delete props[name]; delete priorities[name]; },
    getPropertyValue(name) { return props[name] || ""; },
    getPropertyPriority(name) { return priorities[name] || ""; },
    get opacity() { return props.opacity || ""; },
    set opacity(value) { props.opacity = String(value); },
    get height() { return props.height || ""; },
    set height(value) {
      if (value) { props.height = String(value); this.heights.push(String(value)); }
      else delete props.height;
    },
  };
}
// the height a browser would report for a node. the cut stands at whatever is
// written inline, else at its full batch while open or running, else at the
// stop the script wrote, else at the preview the test says the sheet cuts it
// to. midRun stands for a run caught part way, so it only holds while a run
// has its height written in
// the cut the sheet gives a panel's batch, the panel over the answer and a sent
// bubble alike, which the stand-in lays out only while a test names the panel's
// line (sheetLine): two lines, or three once the script has
// set .gap on the panel
let sheetLine = 0;
function sheetCut(node: AnsweredPanelElement) {
  const panel = node.parentNode;
  if (!sheetLine || !node.classList.contains("answclip") || !panel || !panel.classList.contains("answered")) return 0;
  return Math.round(sheetLine * (panel.classList.contains("gap") ? 3 : 2));
}
function laidOutHeight(node: AnsweredPanelElement) {
  if (node.midRun != null && node.style.height) return node.midRun;
  if (node.style.height) return parseFloat(node.style.height);
  const panel = node.parentNode;
  if (node.classList.contains("answclip") && panel &&
      (panel.classList.contains("open") || panel.classList.contains("motion"))) return node.scrollHeight;
  const stop = node.style.getPropertyValue("--answ-stop");
  if (stop) return parseFloat(stop);
  return node.clientHeight;
}
function element(tag: string) {
  const classes = new Set<string>();
  const attrs = new Map<string, string>();
  const listeners: Record<string, AnsweredPanelListener[]> = {};
  const nodes: AnsweredPanelNode[] = [];
  let html = "";
  let held = 0;
  const el: AnsweredPanelElement = {
    tagName: String(tag).toUpperCase(), nodeType: 1,
    parentNode: null, dataset: {}, style: inlineStyle(), id: "",
    get clientHeight() { return held || sheetCut(el); }, set clientHeight(value) { held = value; },
    scrollHeight: 0, scrollTop: 0, offsetWidth: 0, midRun: null, midShade: null, rect: null,
    get parentElement() { return el.parentNode; },
    get childNodes() { return nodes; },
    get children() { return nodes.filter(node => node.nodeType === 1); },
    get firstElementChild() { return nodes.find(node => node.nodeType === 1) || null; },
    getBoundingClientRect() {
      if (el.rect) return { left: 0, right: 0, width: 0, ...el.rect, height: el.rect.bottom - el.rect.top };
      return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: laidOutHeight(el) };
    },
    // a copy of the node and, deep, of everything under it: its classes and its
    // data, which is what a still picture of it is read by here
    cloneNode(deep) {
      const copy = element(tag);
      copy.className = el.className;
      Object.assign(copy.dataset, el.dataset);
      if (deep) {
        for (const child of nodes)
          copy.appendChild(child.nodeType === 3 ? textNode(child.textContent) : child.cloneNode(true));
        copy.keepMarkup(html);
      }
      return copy;
    },
    keepMarkup(value) { html = value; },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter(f => f !== fn); },
    listening(type) { return (listeners[type] || []).length; },
    get className() { return [...classes].join(" "); },
    set className(value) {
      classes.clear();
      for (const name of String(value).split(/\s+/).filter(Boolean)) classes.add(name);
    },
    classList: {
      add(...names) { for (const name of names) classes.add(name); },
      remove(...names) { for (const name of names) classes.delete(name); },
      contains(name) { return classes.has(name); },
      toggle(name, on) {
        const want = on === undefined ? !classes.has(name) : !!on;
        if (want) classes.add(name); else classes.delete(name);
        return want;
      },
    },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name)! : null; },
    removeAttribute(name) { attrs.delete(name); },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    fire(type, event) { for (const fn of listeners[type] || []) fn(event); },
    appendChild(node) {
      node.remove();
      nodes.push(node);
      node.parentNode = el;
      return node;
    },
    append(...added) { for (const node of added) el.appendChild(node); },
    prepend(...added) {
      for (const node of [...added].reverse()) {
        node.remove();
        nodes.unshift(node);
        node.parentNode = el;
      }
    },
    // a row's words drawn again and its own nodes given back (sentTyped)
    replaceChildren(...added) {
      clear();
      html = "";
      for (const node of added) el.appendChild(node);
    },
    insertBefore(node, ref) {
      if (!ref) return el.appendChild(node);
      node.remove();
      nodes.splice(nodes.indexOf(ref), 0, node);
      node.parentNode = el;
      return node;
    },
    remove() {
      const parent = el.parentNode;
      if (!parent) return;
      parent.childNodes.splice(parent.childNodes.indexOf(el), 1);
      el.parentNode = null;
    },
    get textContent() { return html; },
    set textContent(value) { clear(); html = String(value); },
    get innerHTML() { return html; },
    set innerHTML(value) { clear(); html = String(value); build(el, html); },
    querySelector(selector) { return all(el).find(node => matches(node, selector)) || null; },
    querySelectorAll(selector) { return all(el).filter(node => matches(node, selector)); },
    closest(selector) {
      for (let at: AnsweredPanelElement | null = el; at; at = at.parentNode) if (matches(at, selector)) return at;
      return null;
    },
    contains(node) {
      for (let at = node; at; at = at.parentNode) if (at === el) return true;
      return false;
    },
  };
  function clear() {
    for (const child of nodes) child.parentNode = null;
    nodes.length = 0;
  }
  return el;
}
// every text node under a node, in document order
function textsOf(node: AnsweredPanelElement): AnsweredPanelText[] {
  const out: AnsweredPanelText[] = [];
  for (const child of node.childNodes) {
    if (child.nodeType === 3) out.push(child);
    else out.push(...textsOf(child));
  }
  return out;
}
// every element under a node, depth first, in document order
function all(node: AnsweredPanelElement): AnsweredPanelElement[] {
  const out: AnsweredPanelElement[] = [];
  for (const child of node.children) out.push(child, ...all(child));
  return out;
}
// a selector list of plain tags, plain classes, a tag with a class, a data
// attribute that is present, and a node under another
function matchesOne(node: AnsweredPanelElement, part: string) {
  if (part === "*") return true;
  const attrs = [...part.matchAll(/\[data-([\w-]+)\]/g)].map(m => m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase()));
  const [tag, ...cls] = part.replace(/\[[^\]]*\]/g, "").split(".");
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  if (!cls.every(name => node.classList.contains(name))) return false;
  return attrs.every(name => node.dataset && node.dataset[name] !== undefined);
}
function matches(node: AnsweredPanelElement, selector: string) {
  return selector.split(",").map(part => part.trim()).some(part => {
    const chain = part.split(/\s+/);
    if (!matchesOne(node, chain.pop()!)) return false;
    let at = node.parentNode;
    for (let i = chain.length - 1; i >= 0; i--) {
      while (at && !matchesOne(at, chain[i])) at = at.parentNode;
      if (!at) return false;
      at = at.parentNode;
    }
    return true;
  });
}
// the tags of an html string, nested as written, and the text between them as
// text nodes where it falls
function build(parent: AnsweredPanelElement, html: string) {
  const stack = [parent];
  const tags = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let last = 0;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    if (m.index > last) stack[stack.length - 1].appendChild(textNode(html.slice(last, m.index)));
    last = tags.lastIndex;
    const [, closing, tag, attrs, selfClosing] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const node = element(tag);
    const cls = /\bclass\s*=\s*"([^"]*)"/.exec(attrs);
    if (cls) node.className = cls[1];
    stack[stack.length - 1].appendChild(node);
    if (!selfClosing && !VOID.has(tag.toLowerCase())) stack.push(node);
  }
  if (last < html.length) stack[stack.length - 1].appendChild(textNode(html.slice(last)));
}

// a size watch the test drives by hand, standing in for the browser's
class FakeResizeObserver {
  declare static made: FakeResizeObserver[];
  declare callback: (entries: unknown[]) => void;
  declare targets: AnsweredPanelElement[];
  declare live: boolean;
  constructor(callback: (entries: unknown[]) => void) {
    this.callback = callback;
    this.targets = [];
    this.live = true;
    FakeResizeObserver.made.push(this);
  }
  observe(target: AnsweredPanelElement) { this.targets.push(target); }
  disconnect() { this.live = false; this.targets = []; }
  fire() { if (this.live) this.callback([]); }
}

// ---- the sandbox ------------------------------------------------------------------
// no localStorage is handed in on purpose: a panel that tried to remember a
// word about a reply would throw here rather than pass quietly. timers are held
// rather than run, so a test decides when the one behind a run goes off, and
// the reduced motion setting is the test's to turn on. animation frames are held
// too: frame() lets go of the callbacks waiting for one, and callbacks they ask
// for wait for the next
// the strength the sheet gives the dissolve at the cut: whole while a long batch
// stands cut, nothing otherwise, unless a run has written it inline
function shadeOf(clip: AnsweredPanelElement) {
  const inline = clip.style.getPropertyValue("--answ-shade");
  if (inline) return inline;
  const panel = clip.parentNode;
  return panel && panel.classList.contains("more") && !panel.classList.contains("open") ? "1" : "0";
}
// the selectors a query names, one compound each: a list split at its commas,
// and a compound ending in :is(...) once for each selector inside it
function selectorParts(selector: string) {
  const is = selector.match(/^([^,(]*):is\(([^)]*)\)$/);
  if (is) return is[2].split(",").map(inner => is[1] + inner.trim());
  return selector.split(",").map(part => part.trim());
}
function sandbox() {
  FakeResizeObserver.made = [];
  const counts = { timers: 0, rooms: 0 };
  const timers = new Map<number, AnsweredPanelTimer>();
  const frames = new Map<number, (now: number) => void>();
  let seq = 0;
  const context = vm.createContext({
    Date, Promise, console, AbortSignal, crypto: require("node:crypto").webcrypto,
    // a range reports the line boxes the test laid its text node out on, and a
    // query for the card's own motion finds whatever the test says is moving
    document: {
      createElement: element,
      // the text nodes under a node, in document order, one at a time
      createTreeWalker: root => {
        const texts = textsOf(root);
        let at = 0;
        return { nextNode: () => texts[at++] || null };
      },
      createRange: () => ({
        node: null,
        selectNodeContents(node) { this.node = node; },
        getClientRects() { return this.node ? this.node.rects : []; },
      }),
      querySelector: selector =>
        selectorParts(selector).some(part => (context.moving || []).includes(part)) ? {} : null,
    },
    CardMarkdown: markdown,
    NodeFilter: { SHOW_TEXT: 4 },
    line: 21,   // the panel's line, the desktop's own unless a test says otherwise
    ResizeObserver: FakeResizeObserver,
    setTimeout: (fn, ms) => { counts.timers++; timers.set(++seq, { fn, ms }); return seq; },
    clearTimeout: id => { timers.delete(id); },
    requestAnimationFrame: fn => { frames.set(++seq, fn); return seq; },
    cancelAnimationFrame: id => { frames.delete(id); },
    setInterval: () => 0, clearInterval: () => {},
    stillness: false,
    matchMedia: query => ({ matches: /prefers-reduced-motion: reduce/.test(query) && context.stillness }),
    // every node stands on the panel's one line, and the dissolve's strip reports
    // the strength it stands at: a run caught part way (midShade), or else what
    // the sheet and the inline hold give it
    getComputedStyle: (node, pseudo) => ({
      get lineHeight() { return context.line + "px"; },
      get opacity() {
        if (pseudo !== "::after") return "1";
        return node.midShade != null ? String(node.midShade) : shadeOf(node);
      },
      getPropertyValue(name) {
        const inline = node.style.getPropertyValue(name);
        if (inline) return inline;
        if (name === "--answ-shade") return shadeOf(node);
        return "";
      },
    }),
    picked: null,
    boxHasSelection: node => context.picked === node,
    roomSpy: () => { counts.rooms++; },
  } satisfies AnsweredPanelGlobals) as AnsweredPanelContext;
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const run: (source: string) => any = source => vm.runInContext(source, context);
  // the timers waiting now, and a way to let the newest one go off
  const pending = () => [...timers.values()];
  const ring = () => {
    const [id, timer] = [...timers].pop()!;
    timers.delete(id);
    timer.fn();
  };
  // the newest timer waiting for this many ms, let go
  const ringFor: (ms: number) => void = ms => {
    const found = [...timers].filter(([, timer]) => timer.ms === ms).pop();
    assert.ok(found, `no timer waits ${ms}ms`);
    timers.delete(found[0]);
    found[1].fn();
  };
  const frame = (now = 0) => {
    const due = [...frames.values()];
    frames.clear();
    for (const fn of due) fn(now);
  };
  const waiting = () => frames.size;
  return { context, counts, run, pending, ring, ringFor, frame, waiting };
}
// the end of the height's transition on a panel's cut, as a browser fires it
function landRun(panel: AnsweredPanelElement) {
  const clip = panel.querySelector(".answclip")!;
  clip.fire("transitionend", { target: clip, propertyName: "height" });
}
// lays the batch's words out the way a browser reports them: the nth text node
// of the column, in document order, stands on a line starting at tops[n], and
// its letters fill six sevenths of that line in the middle of it, the way the
// panel's face stands in its line. a null top leaves a node unlaid. with no
// tops given, every text node takes the next line down with no gaps
function layText(panel: AnsweredPanelElement, line = 21, tops: (number | null)[] | null = null) {
  const texts = textsOf(panel.querySelector(".answstack")!);
  const glyph = line * 6 / 7;
  texts.forEach((node, i) => {
    const top = tops ? tops[i] : i * line;
    node.rects = top == null ? [] :
      [{ top: top + (line - glyph) / 2, bottom: top + (line + glyph) / 2, height: glyph }];
  });
  return texts;
}
// a long batch laid out: its words on line after line, the sheet cutting it at
// a 58px preview over its 240px whole, and the size watch telling the panel so
function layOutLong(panel: AnsweredPanelElement, watch: FakeResizeObserver) {
  const clip = panel.querySelector(".answclip")!;
  layText(panel);
  clip.clientHeight = 58; clip.scrollHeight = 240;
  watch.fire();
  return clip;
}
// a batch laid out by hand: the words on the tops given, the sheet's cut and the
// batch's whole height, and the watch telling the panel
function layOut(panel: AnsweredPanelElement, watch: FakeResizeObserver, { tops, cut, whole, line = 21 }: { tops: (number | null)[] | null; cut: number; whole: number; line?: number }) {
  const clip = panel.querySelector(".answclip")!;
  const texts = layText(panel, line, tops);
  clip.clientHeight = cut; clip.scrollHeight = whole;
  watch.fire();
  return { clip, texts };
}

// a card as both pages build it: the scroller holding the empty seat over the
// answer, and the history marks the stepper writes
function card(id: string): AnsweredPanelCard {
  const box = element("div");
  box.id = "box-" + id;
  const replyview = element("div");
  replyview.className = "replyview";
  const answwrap = element("div");
  answwrap.className = "answwrap";
  const reply = element("div");
  reply.className = "reply cardmd";
  replyview.append(answwrap, reply);
  box.append(replyview);
  return { box, replyview, answwrap, reply, answ: null, answId: null,
           histPos: { textContent: "" }, histUp: { disabled: false }, histDown: { disabled: true } };
}

const LIVE = [
  { text: "Invented first paragraph of the first message, with a question?\n\nInvented second paragraph of the first message.", ts: 1760000000 },
  { text: "Invented second message with **some emphasis**.", ts: 1760000010 },
  { text: "Invented third message, one line.", ts: 1760000020 },
];
const liveBox = (answered: AnsweredMessage[] | null = LIVE) =>
  ({ id: "c1", replyKind: "agent", replyId: "reply-live", replyTs: 1760000100, answered });

// what the panel shows, read the way a reader would name it: one entry per
// message block, with the html the block holds
function blocks(panel: AnsweredPanelElement) {
  return panel.querySelector(".answstack")!.children.map(node => ({ cls: node.className, html: node.innerHTML }));
}
const OLD_PARTS = ["pendlist", "pendhead", "pendbody", "pendstamp", "pendscroll", "pendslide",
  "pendmsg", "pendcontent", "ptime", "rcpt", "chev", "chevmid", "chevtop", "stamp"];

test("the live reply's messages are one plain panel of message blocks, in the order sent", () => {
  const { context, counts } = sandbox();
  const el = card("c1");
  const timers = counts.timers;
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  const panel = el.answ;
  assert.ok(panel, "no panel was mounted for a reply the board recorded a batch for");
  assert.equal(panel.parentNode, el.answwrap, "the panel is not in the seat over the answer");
  assert.equal(el.answwrap.children.length, 1, "the seat holds more than the one panel");
  assert.equal(panel.className, "answered kept");
  assert.equal(el.answId, "reply-live");
  assert.deepEqual(panel.children.map(node => node.className), ["answclip", "answfoot"],
    "the panel is not the cut over the strip at its foot");
  const foot = panel.children[1];
  assert.deepEqual(foot.children.map(node => node.className), ["answchev"], "the strip does not hold the one arrow");
  assert.equal(foot.children[0].tagName, "SVG", "the arrow is not the drawn chevron");
  assert.deepEqual(panel.querySelector(".answclip")!.children.map(node => node.className), ["answstack"]);
  assert.deepEqual(blocks(panel), LIVE.map(m => ({ cls: "answmsg cardmd", html: markdown.render(m.text) })),
    "the blocks are not the batch's messages, rendered by the card's own markdown, in order");
  // the old box's parts, the bubbles, the run stamp, the pulled times and the
  // receipts, are all gone: the words stand in the panel and nothing else does
  for (const node of all(panel))
    for (const name of OLD_PARTS)
      assert.ok(!node.classList.contains(name), `the panel still carries the old box's ${name}`);
  assert.ok(!/\d:\d\d/.test(blocks(panel).map(b => b.html).join("")), "a time is printed in the panel");
  assert.equal(panel.getAttribute("role"), "group");
  assert.equal(panel.getAttribute("aria-label"), "your messages that the reply below answers");
  // mounted cut and not open, and with nothing armed to open it later
  assert.equal(panel.classList.contains("open"), false, "the panel was mounted open");
  assert.equal(counts.timers, timers, "mounting the panel armed a timer");
});

test("several messages stack one block under another, and one message is one block", () => {
  const { context } = sandbox();
  const many = Array.from({ length: 6 }, (_, i) => ({ text: `Invented stacked message ${i + 1}.`, ts: 1760000000 + i }));
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox(many)));
  assert.deepEqual(blocks(el.answ!).map(b => b.html), many.map(m => markdown.render(m.text)));
  const one = card("c2");
  context.syncAnswered(one, context.liveAnswered({ ...liveBox([many[0]]), id: "c2", replyId: "reply-one" }));
  assert.equal(blocks(one.answ!).length, 1, "a batch of one is not one block");
});

test("an older reply in the history shows its own batch, and live shows the live batch again", async () => {
  const { context, run } = sandbox();
  const el = card("c1");
  el.reply.dataset.raw = "The invented live answer.";
  const live = liveBox();
  context.els = { c1: el };
  context.selectedId = "c1";
  context.lastState = { boxes: [live] };
  const older = [
    { id: "reply-first", ts: 1750000000, answered: [{ text: "Invented message the first reply was given.", ts: 1749999990 }] },
    { id: "reply-second", ts: 1755000000, answered: [
      { text: "Invented first message the second reply was given.", ts: 1754999980 },
      { text: "Invented second message the second reply was given.", ts: 1754999990 },
    ] },
  ];
  run(`histCache.c1 = Promise.resolve(Object.assign(
    ["The invented first answer.", "The invented second answer."], { meta: ${JSON.stringify(older)} }))`);
  context.syncAnswered(el, context.liveAnswered(live));
  const panel = el.answ;
  const html: (batch: AnsweredMessage[]) => string[] = batch => batch.map(m => markdown.render(m.text));

  await context.histStep("c1", 1);
  assert.equal(el.answ, panel, "a history step threw the panel away instead of refilling it");
  assert.equal(el.answId, "reply-second");
  assert.deepEqual(blocks(el.answ!).map(b => b.html), html(older[1].answered),
    "one step back does not show the reply's own batch");
  await context.histStep("c1", 1);
  assert.equal(el.answId, "reply-first");
  assert.deepEqual(blocks(el.answ!).map(b => b.html), html(older[0].answered),
    "two steps back does not show the oldest reply's own batch");
  await context.histStep("c1", -1);
  assert.deepEqual(blocks(el.answ!).map(b => b.html), html(older[1].answered));
  await context.histStep("c1", -1);
  assert.equal(run("hist"), null, "the stepper did not come back to the live reply");
  assert.equal(el.answ, panel, "coming back to live threw the panel away");
  assert.equal(el.answId, "reply-live");
  assert.deepEqual(blocks(el.answ!).map(b => b.html), html(LIVE), "live does not show the live batch again");
});

test("a reply with no batch, an empty one or a progress note shows no panel", () => {
  const { context } = sandbox();
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  const watch = FakeResizeObserver.made[0];
  context.syncAnswered(el, context.liveAnswered({ ...liveBox([]), replyId: "reply-empty" }));
  assert.equal(el.answ, null, "an empty batch still shows a panel");
  assert.equal(el.answwrap.children.length, 0, "the seat was left holding a panel");
  assert.equal(watch.live, false, "the panel's size watch outlived the panel");
  context.syncAnswered(el, context.liveAnswered({ ...liveBox(null), replyId: "reply-unknown" }));
  assert.equal(el.answ, null, "a reply the board recorded nothing for shows a panel");
  context.syncAnswered(el, context.liveAnswered({ ...liveBox(), replyKind: "note" }));
  assert.equal(el.answ, null, "a progress note borrowed the answer's batch");
});

test("a pass carrying the same reply again touches nothing, and an open panel stays open", () => {
  const { context } = sandbox();
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  const panel = el.answ!;
  const clip = layOutLong(panel, FakeResizeObserver.made[0]);
  panel.fire("click", { target: panel });
  const kids = all(panel);
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  assert.equal(el.answ, panel);
  const now = all(panel);
  assert.ok(now.length === kids.length && now.every((node, i) => node === kids[i]),
    "a pass with the same reply rebuilt the panel");
  assert.equal(panel.classList.contains("open"), true, "a pass with the same reply cut the panel back");
  assert.equal(panel.classList.contains("motion"), true, "a pass with the same reply cut the run short");
  // a different reply is another batch: it starts cut, and the run still going
  // on the batch it replaces is finished where it stands
  context.syncAnswered(el, context.liveAnswered({ ...liveBox([LIVE[2]]), replyId: "reply-next" }));
  assert.equal(el.answ, panel);
  assert.equal(panel.classList.contains("open"), false, "a new batch arrived open");
  assert.equal(panel.classList.contains("motion"), false, "a new batch arrived mid run");
  assert.equal(clip.style.height, "", "a new batch kept the old run's height");
  assert.equal(clip.style.getPropertyValue("--answ-shade"), "", "a new batch kept the old run's dissolve");
  assert.deepEqual(blocks(panel).map(b => b.html), [markdown.render(LIVE[2].text)]);
  // and the old run's end, arriving late, changes nothing
  landRun(panel);
  assert.equal(panel.classList.contains("open"), false, "the replaced batch's run landed on the new one");
});

// a message that names a card by [[its title]], and the card it named
const NAMING = { text: "Invented message naming [[Invented garden plan]].", ts: 1760000005,
                 refs: { "Invented garden plan": "c9" } };
const drawnWith = (title: string) => markdown.render(NAMING.text, NAMING.refs, () => title);

test("a card the messages name is renamed: only those messages are drawn again, in place, and an open panel stays open", () => {
  const { context } = sandbox();
  const el = card("c1");
  const live = liveBox([LIVE[0], NAMING, LIVE[2]]);
  const garden = { id: "c9", title: "Invented garden plan" };
  context.lastState = { boxes: [live, garden] };
  context.syncAnswered(el, context.liveAnswered(live));
  const panel = el.answ!;
  layOutLong(panel, FakeResizeObserver.made[0]);
  panel.fire("click", { target: panel });
  const kids = panel.querySelector(".answstack")!.children.slice();
  assert.equal(blocks(panel)[1].html, drawnWith("Invented garden plan"));
  context.syncAnswered(el, context.liveAnswered(live));
  assert.equal(blocks(panel)[1].html, drawnWith("Invented garden plan"), "a pass with nothing renamed drew it again");
  garden.title = "Invented garden plan, renamed";
  context.syncAnswered(el, context.liveAnswered(live));
  assert.equal(el.answ, panel, "a rename rebuilt the panel");
  const now = panel.querySelector(".answstack")!.children;
  assert.ok(now.length === kids.length && now.every((node, i) => node === kids[i]), "a rename rebuilt the messages");
  assert.equal(blocks(panel)[1].html, drawnWith("Invented garden plan, renamed"), "the message does not read the new title");
  assert.deepEqual([blocks(panel)[0].html, blocks(panel)[2].html], [markdown.render(LIVE[0].text), markdown.render(LIVE[2].text)]);
  assert.equal(panel.classList.contains("open"), true, "a rename cut the panel back");
  // the card goes to the Bin: the page holds it no longer, and the title is the one typed
  context.lastState = { boxes: [live] };
  context.syncAnswered(el, context.liveAnswered(live));
  assert.equal(blocks(panel)[1].html, drawnWith("Invented garden plan"));
});

test("an older page on show reads a rename of a card it names, in its reply and its messages, and stays on its page", async () => {
  const { context, run } = sandbox();
  const el = card("c1");
  el.reply.dataset.raw = "The invented live answer.";
  const live = liveBox();
  const garden = { id: "c9", title: "Invented garden plan" };
  context.els = { c1: el };
  context.selectedId = "c1";
  context.lastState = { boxes: [live, garden] };
  const older = [{ id: "reply-first", ts: 1750000000, refs: NAMING.refs, answered: [NAMING] }];
  const page = "The invented first answer names [[Invented garden plan]].";
  run(`histCache.c1 = Promise.resolve(Object.assign([${JSON.stringify(page)}], { meta: ${JSON.stringify(older)} }))`);
  context.syncAnswered(el, context.liveAnswered(live));
  await context.histStep("c1", 1);
  assert.equal(el.reply.innerHTML, markdown.render(page, NAMING.refs, () => "Invented garden plan"));
  garden.title = "Invented garden plan, renamed";
  context.replyRefsFollow(el, live);
  assert.equal(el.reply.innerHTML, markdown.render(page, NAMING.refs, () => "Invented garden plan, renamed"),
    "the older page does not read the new title");
  assert.equal(blocks(el.answ!)[0].html, drawnWith("Invented garden plan, renamed"), "its message does not read the new title");
  assert.equal(run("hist && hist.step"), 1, "the older page was left");
  assert.equal(el.answId, "reply-first");
  // a small card of the same card is never drawn with the older page
  const small = card("c1");
  small.reply.dataset.raw = "The invented live answer.";
  small.reply.innerHTML = "kept";
  context.replyRefsFollow(small, live);
  assert.equal(small.reply.innerHTML, "kept");
  await context.histStep("c1", -1);
  assert.equal(run("hist"), null);
  assert.equal(el.reply.innerHTML, markdown.render("The invented live answer."));
});

test("a long batch opens on the old fold's run, from its cut to its whole height, and lands once", () => {
  const { context, counts, run, pending } = sandbox();
  run("answeredRoomChanged = roomSpy");
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  const panel = el.answ!, clip = panel.querySelector(".answclip")!;
  const rooms = counts.rooms;
  // not laid out yet, so nothing is claimed about its length
  assert.equal(panel.classList.contains("more"), false);
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "a panel not known to be long opened");
  // laid out: the batch runs past the preview, and the watch says so. the strip
  // at the foot arrives with the word, which is a change in the room
  layOutLong(panel, FakeResizeObserver.made[0]);
  assert.equal(panel.classList.contains("more"), true, "a batch longer than the preview was not marked");
  assert.equal(counts.rooms, rooms + 1, "the strip arrived without the answer being re-snapped");
  const before = counts.rooms;
  const waiting = pending().length;
  panel.fire("click", { target: panel });
  // the run: open is where it is heading, and the cut is written from where it
  // stood, 58px, to the whole batch, 240px, with the dissolve's strip fading
  // from whole to nothing on the same run. the two ends stay on the panel for
  // the length of the run
  assert.equal(panel.classList.contains("open"), true, "the press did not head for the whole batch");
  assert.equal(panel.classList.contains("motion"), true, "the press did not start a run");
  assert.deepEqual(clip.style.heights, ["58px", "240px"], "the run is not from the cut to the whole batch");
  assert.equal(clip.style.getPropertyValue("--answ-shade"), "0", "the dissolve does not fade to nothing");
  assert.deepEqual({ ...panel.answSpan }, { from: 58, to: 240, band: null }, "the run's two ends are not on the panel");
  assert.equal(clip.listening("transitionend"), 1, "the run is not waiting on its own end");
  assert.equal(pending().length, waiting + 1, "no timer stands behind the run");
  assert.equal(pending().at(-1)!.ms, run("FOLD_TIMER_MS"), "the timer behind the run is not the fold's own");
  assert.equal(run("FOLD_TIMER_MS"), 430, "the timer behind the run is not the old fold's");
  assert.equal(counts.rooms, before, "the answer was re-snapped on a frame of the run");
  // an end that is not the height's is not the run's end
  clip.fire("transitionend", { target: clip, propertyName: "opacity" });
  assert.equal(panel.classList.contains("motion"), true, "another transition ended the run");
  landRun(panel);
  assert.equal(panel.classList.contains("motion"), false, "the run did not land");
  assert.equal(clip.style.height, "", "the run left its height written in");
  assert.equal(clip.style.getPropertyValue("--answ-shade"), "", "the run left its dissolve written in");
  assert.equal(panel.answSpan, null, "the run's two ends outlived it");
  assert.equal(clip.listening("transitionend"), 0, "the run kept listening after it landed");
  assert.equal(pending().length, waiting, "the timer behind the run outlived it");
  assert.equal(counts.rooms, before + 1, "the answer was not re-snapped once the panel landed");
  // a press on a link inside a message, or one ending a pick of the words, is
  // not a request to cut it back
  const link = element("a");
  panel.querySelector(".answmsg")!.appendChild(link);
  panel.fire("click", { target: link });
  assert.equal(panel.classList.contains("open"), true, "a press on a link cut the panel back");
  context.picked = panel;
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), true, "picking out words cut the panel back");
  context.picked = null;
});

test("a second press cuts it back on the same run, and the timer lands a run with nothing to move", () => {
  const { context, counts, run, pending, ring } = sandbox();
  run("answeredRoomChanged = roomSpy");
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  const panel = el.answ!;
  const clip = layOutLong(panel, FakeResizeObserver.made[0]);
  panel.fire("click", { target: panel });
  landRun(panel);
  clip.style.heights.length = 0;
  const before = counts.rooms;
  const waiting = pending().length;
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "the second press did not head back for the cut");
  assert.equal(panel.classList.contains("motion"), true, "cutting back did not run");
  assert.deepEqual(clip.style.heights, ["240px", "58px"], "the run back is not from the whole batch to the cut");
  assert.equal(clip.style.getPropertyValue("--answ-shade"), "1", "the dissolve does not fade back in");
  assert.equal(panel.classList.contains("more"), true, "the cut panel lost its strip");
  // the transition never ended here, so the timer behind the run lands it
  assert.equal(pending().length, waiting + 1);
  ring();
  assert.equal(panel.classList.contains("motion"), false, "the timer did not land the run");
  assert.equal(clip.style.height, "");
  assert.equal(counts.rooms, before + 1, "the answer was not re-snapped once the panel was cut back");
});

test("a press that catches a run turns it round from where it stands", () => {
  const { context, counts, run } = sandbox();
  run("answeredRoomChanged = roomSpy");
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  const panel = el.answ!;
  const clip = layOutLong(panel, FakeResizeObserver.made[0]);
  panel.fire("click", { target: panel });
  // part way down, a second press: the run is frozen where it stands, 131px,
  // with its dissolve part faded, and aimed back at the cut from there rather
  // than started over
  clip.midRun = 131;
  clip.midShade = 0.4;
  const shades: string[] = [];
  const set = clip.style.setProperty;
  clip.style.setProperty = (name, value) => { if (name === "--answ-shade") shades.push(value); set(name, value); };
  panel.fire("click", { target: panel });
  clip.midRun = null;
  clip.midShade = null;
  assert.equal(panel.classList.contains("open"), false, "the press mid run did not turn it round");
  assert.deepEqual(clip.style.heights, ["58px", "240px", "131px", "58px"],
    "the turned run did not start from where the first one stood");
  assert.deepEqual(shades, ["0.4", "1"], "the dissolve did not turn round from the strength it had reached");
  // the first run's end, arriving now, belongs to a run that is over
  const before = counts.rooms;
  landRun(panel);
  assert.equal(counts.rooms, before + 1, "both runs landed, or neither did");
  assert.equal(panel.classList.contains("motion"), false);
  assert.equal(panel.classList.contains("open"), false, "the turned run landed open");
});

test("with reduced motion asked for, a press is a plain flip with nothing timed", () => {
  const { context, counts, run, pending } = sandbox();
  run("answeredRoomChanged = roomSpy");
  context.stillness = true;
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  const panel = el.answ!;
  const clip = layOutLong(panel, FakeResizeObserver.made[0]);
  const before = counts.rooms;
  const waiting = pending().length;
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), true, "the press did not open the batch");
  assert.equal(panel.classList.contains("motion"), false, "a run was started against the setting");
  assert.deepEqual(clip.style.heights, [], "a height was written for a run");
  assert.equal(pending().length, waiting, "a timer was armed for a run");
  assert.equal(counts.rooms, before + 1, "the answer was not re-snapped at once");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "the second press did not cut it back");
  assert.equal(panel.classList.contains("motion"), false);
  assert.equal(counts.rooms, before + 2);
});

test("a batch that fits the preview is shown whole and takes no press", () => {
  const { context } = sandbox();
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox([LIVE[2]])));
  const panel = el.answ!, clip = panel.querySelector(".answclip")!;
  clip.clientHeight = 21; clip.scrollHeight = 21;
  FakeResizeObserver.made[0].fire();
  assert.equal(panel.classList.contains("more"), false, "a short batch was marked as cut");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "a short batch took a press");
});

// ---- blank lines --------------------------------------------------------------------
// the invisible characters a paste brings along, named by code point so none of
// them sits unseen in this file: a zero width space and a word joiner
const ZWSP = String.fromCharCode(0x200b);
const JOINER = String.fromCharCode(0x2060);
const stopOf: (panel: AnsweredPanelElement) => string = panel => panel.querySelector(".answclip")!.style.getPropertyValue("--answ-stop");

test("a message's blank tail is taken off before it is drawn, and a blank message draws nothing", () => {
  const { context } = sandbox();
  const el = card("c1");
  const batch = [
    { text: "Invented line one\nInvented line two\n\n\n", ts: 1 },
    { text: "Invented line one\nInvented line two\n" + ZWSP, ts: 2 },
    { text: "Invented paragraph\n\n" + ZWSP, ts: 3 },
    { text: "Invented tail with spaces \t \n  \n" + JOINER + "\n" + ZWSP, ts: 4 },
    { text: "   \n" + ZWSP + "\n\n", ts: 5 },
  ];
  // left as typed, the renderer would draw the invisible tails as blank lines
  assert.notEqual(markdown.render(batch[1].text), markdown.render("Invented line one\nInvented line two"),
    "the renderer no longer draws a zero width tail, so this case proves nothing");
  context.syncAnswered(el, context.liveAnswered(liveBox(batch)));
  assert.deepEqual(blocks(el.answ!).map(b => b.html), [
    markdown.render("Invented line one\nInvented line two"),
    markdown.render("Invented line one\nInvented line two"),
    markdown.render("Invented paragraph"),
    markdown.render("Invented tail with spaces"),
  ], "a blank tail was drawn, or a blank message added a block and its blank line");
  for (const b of blocks(el.answ!))
    assert.ok(!b.html.includes(ZWSP) && !b.html.includes(JOINER), `an invisible tail survived: ${JSON.stringify(b.html)}`);
  // a batch whose every message is blank has nothing to show
  context.syncAnswered(el, context.liveAnswered({ ...liveBox([batch[4], { text: "\n\n", ts: 6 }]), replyId: "reply-blank" }));
  assert.equal(el.answ, null, "a batch of blank messages still shows a panel");
});

test("in the history, an older batch's blank tails are taken off the same way", async () => {
  const { context, run } = sandbox();
  const el = card("c1");
  el.reply.dataset.raw = "The invented live answer.";
  const live = liveBox();
  context.els = { c1: el };
  context.selectedId = "c1";
  context.lastState = { boxes: [live] };
  const older = [
    { id: "reply-blank", ts: 1, answered: [{ text: "  \n" + ZWSP, ts: 1 }] },
    { id: "reply-tail", ts: 2, answered: [
      { text: "\n\n", ts: 2 },
      { text: "Invented older line\n" + ZWSP + "\n\n", ts: 3 },
    ] },
  ];
  run(`histCache.c1 = Promise.resolve(Object.assign(
    ["The invented first answer.", "The invented second answer."], { meta: ${JSON.stringify(older)} }))`);
  context.syncAnswered(el, context.liveAnswered(live));
  await context.histStep("c1", 1);
  assert.equal(el.answId, "reply-tail");
  assert.deepEqual(blocks(el.answ!).map(b => b.html), [markdown.render("Invented older line")],
    "an older batch kept its blank tail or its blank message");
  await context.histStep("c1", 1);
  assert.equal(el.answ, null, "an older batch of blank messages still shows a panel");
  await context.histStep("c1", -1);
  await context.histStep("c1", -1);
  assert.deepEqual(blocks(el.answ!).map(b => b.html), LIVE.map(m => markdown.render(m.text)),
    "live does not show the live batch again");
});

test("a batch with no text past the cut has no strip and no fade, and stands exactly as tall as its text", () => {
  const { context } = sandbox();
  // the person's case: two lines of text and a third that is blank
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox([{ text: "Invented line one\nInvented line two\n" + ZWSP, ts: 1 }])));
  const two = layOut(el.answ!, FakeResizeObserver.made[0], { tops: [0, 21], cut: 42, whole: 42 });
  assert.equal(two.texts.length, 2, "the blank third line was drawn");
  assert.equal(el.answ!.classList.contains("more"), false, "two lines of text were taken for a long batch");
  assert.equal(stopOf(el.answ!), "", "a batch that ends on its text was stopped short");
  // and a batch whose drawing still ends on a blank band past its text: the
  // band is not text, so it hides nothing and the panel stops at the text
  const band = card("c2");
  context.syncAnswered(band, context.liveAnswered({ ...liveBox([{ text: "Invented line one\nInvented line two", ts: 1 }]), id: "c2", replyId: "reply-band" }));
  const { clip } = layOut(band.answ!, FakeResizeObserver.made[1], { tops: [0, 21], cut: 57.75, whole: 84 });
  assert.equal(band.answ!.classList.contains("more"), false, "a blank band was taken for hidden text");
  assert.equal(stopOf(band.answ!), "42px", "the panel did not stop at its last line of text");
  assert.equal(clip.getBoundingClientRect().height, 42, "the panel is taller than its text");
  band.answ!.fire("click", { target: band.answ });
  assert.equal(band.answ!.classList.contains("open"), false, "a batch with nothing hidden took a press");
});

test("a cut that lands in blank stops at the foot of the last line with text", () => {
  const cases: [string, AnsweredMessage[], number[], number][] = [
    ["a paragraph break", [{ text: "Invented line a\nInvented line b\n\nInvented line c", ts: 1 }], [0, 21, 63], 84],
    ["the gap between two messages", [{ text: "Invented line a\nInvented line b", ts: 1 }, { text: "Invented line c", ts: 2 }], [0, 21, 63], 84],
    ["a line with nothing on it but an invisible joiner",
      [{ text: "Invented line a\nInvented line b\n" + ZWSP + "\nInvented line d", ts: 1 }], [0, 21, 42, 63], 84],
    ["a line that shows under half of itself", [{ text: "Invented line a\nInvented line b", ts: 1 }, { text: "Invented line c", ts: 2 }], [0, 21, 52], 73],
  ];
  for (const [what, batch, tops, whole] of cases) {
    const { context } = sandbox();
    const el = card("c1");
    context.syncAnswered(el, context.liveAnswered(liveBox(batch)));
    layOut(el.answ!, FakeResizeObserver.made[0], { tops, cut: 57.75, whole });
    assert.equal(el.answ!.classList.contains("more"), true, `${what}: the text past the cut was not marked`);
    assert.equal(stopOf(el.answ!), "42px", `${what}: the preview did not stop at the last line with text`);
  }
});

// ---- the preview of a cut panel ------------------------------------------------------------
// the panel over the answer and the sent bubbles are cut by one rule: up to two
// lines a batch is shown whole; past them it is cut at two lines, or at
// three when its second line is blank. the stand-in lays a panel out the
// moment it is drawn, as a browser would, so a send is measured by the same call
// that draws it: the words stand on the tops given, one entry per text node of the
// column (a list of tops where the browser wrapped the node onto several lines,
// none where it is not laid out), and the sheet's cut is the one the panel's own
// class gives. the returned lay() moves the words to other tops
function laidWords(context: AnsweredPanelContext, tops: AnsweredPanelTops, line: number): (next: AnsweredPanelTops) => AnsweredPanelTops {
  context.line = line;
  const glyph = line * 6 / 7;
  const placed = [...tops];
  context.document.createRange = (): AnsweredPanelRange => ({
    node: null,
    selectNodeContents(node) { this.node = node; },
    getClientRects() {
      let stack = this.node!.parentNode;
      while (stack && !stack.classList.contains("answstack")) stack = stack.parentNode;
      const at = textsOf(stack!).indexOf(this.node!);
      return ([] as number[]).concat(placed[at] ?? []).map(top =>
        ({ top: top + (line - glyph) / 2, bottom: top + (line + glyph) / 2, height: glyph }));
    },
  });
  sheetLine = line;
  return next => placed.splice(0, placed.length, ...next);
}
function sentShown(texts: string[], tops: AnsweredPanelTops, { line = 21, arrive = false } = {}) {
  const { context, run } = sandbox();
  const lay = laidWords(context, tops, line);
  const el = fullCard("c1");
  context.syncSent(el, context.sentBatch(texts), arrive);
  const panel = el.sent!, clip = panel.querySelector(".answclip")!;
  return { context, run, el, panel, clip, lay };
}
// the panel over the answer, drawn from a reply's batch the way the pages draw
// it; mini draws it as the small card does, which has nobody to tell
function answeredShown(texts: string[], tops: AnsweredPanelTops, { line = 21, mini = false } = {}) {
  const { context, run } = sandbox();
  const lay = laidWords(context, tops, line);
  const id = mini ? "m1" : "c1";
  const el = card(id);
  const draw = (words: string[], replyId: string) => context.syncAnswered(el,
    context.liveAnswered({ ...liveBox(words.map((text, i) => ({ text, ts: 1760000000 + i }))), id, replyId }),
    ...(mini ? [null] : []));
  draw(texts, "reply-live");
  const panel = el.answ!, clip = panel.querySelector(".answclip")!;
  let replies = 0;
  return { context, run, el, panel, clip, lay,
    // another reply's batch, taken into the panel already standing (the same
    // reply again would touch nothing)
    redraw: (words: string[], next: AnsweredPanelTops) => { lay(next); draw(words, "reply-next-" + (++replies)); } };
}
const cutOf: (clip: AnsweredPanelElement) => number = clip => clip.getBoundingClientRect().height;
const gapOf: (panel: AnsweredPanelElement) => boolean = panel => panel.classList.contains("gap");
const shown: (fn: () => void) => void = fn => { try { fn(); } finally { sheetLine = 0; } };

test("a sent bubble of one line is shown whole, with no cut, strip or fade", () => shown(() => {
  const { context, panel, clip } = sentShown(["Invented one line."], [0]);
  assert.equal(panel.classList.contains("more"), false, "one line was taken for a long batch");
  assert.equal(gapOf(panel), false);
  assert.equal(stopOf(panel), "21px", "the bubble does not stand as tall as its line");
  assert.equal(cutOf(clip), 21);
  assert.equal(context.answeredShade(panel), "0", "one line dissolves");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "one line took a press");
}));

// a code block laid out: the stand-in keeps only an element's classes, so the block's own
// data-lines is put on it as the renderer writes it, the block is given its box, and the
// column and the block read their words from their text nodes, as a browser's textContent does
function codeLaidOut(panel: AnsweredPanelElement, box: { top: number; bottom: number }, lines = 1) {
  const stack = panel.querySelector(".answstack")!, wrap = stack.querySelector(".codeblockwrap")!;
  for (const node of [stack, wrap])
    Object.defineProperty(node, "textContent", { get: () => textsOf(node).map(text => text.textContent).join(""), configurable: true });
  if (lines === 1) wrap.setAttribute("data-lines", "1");   // the renderer marks a one-line block only
  wrap.rect = box;
}

test("a sent bubble of one one-line code block stands as tall as the whole block, at any text size", () => shown(() => {
  // the line stands 12px inside the block, which pads as much again under it: cut at the line's
  // foot, the bubble lost the block's lower edge
  const plain = sentShown(["```\nInvented code line;\n```"], [12]);
  codeLaidOut(plain.panel, { top: 0, bottom: 45 });
  plain.context.fitAnswered(plain.panel);
  assert.equal(plain.panel.classList.contains("more"), false, "one line of code was taken for a long batch");
  assert.equal(stopOf(plain.panel), "45px", "the bubble does not reach the block's lower edge");
  assert.equal(plain.context.answeredShade(plain.panel), "0", "a whole block dissolves");
  // a block with its language over the line, at a small text size: the label stands across the
  // second line and the code line under the cut, and it was cut to the label with an arrow
  const label = sentShown(["```js\nInvented code line;\n```"], [12, 40], { line: 17.6 });
  codeLaidOut(label.panel, { top: 0, bottom: 67 });
  label.context.fitAnswered(label.panel);
  assert.equal(label.panel.classList.contains("more"), false, "a labelled line of code was taken for a long batch");
  assert.equal(stopOf(label.panel), "67px", "the labelled block is not shown whole");
}));

test("a sent bubble of one two-line code block stands as tall as the whole block", () => shown(() => {
  // the lines stand 9.5px inside the block, which pads as much again under them: cut at the second
  // line's foot, the bubble lost the block's lower edge
  const { context, panel } = sentShown(["```\nInvented code line a;\nInvented code line b;\n```"], [[9.5, 29.5]], { line: 20 });
  codeLaidOut(panel, { top: 0, bottom: 60 }, 2);
  context.fitAnswered(panel);
  assert.equal(panel.classList.contains("more"), false, "two lines of code were taken for a long batch");
  assert.equal(stopOf(panel), "60px", "the bubble does not reach the block's lower edge");
  assert.equal(context.answeredShade(panel), "0", "a whole block dissolves");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "a whole block took a press");
}));

test("a sent bubble of one code block of three lines or more folds as text of that height does", () => shown(() => {
  // the lines run past the cut: the block is a long batch, cut with an arrow, not shown to its lower edge
  const { context, panel } = sentShown(["```\nInvented code line a;\nInvented code line b;\nInvented code line c;\n```"], [[9.5, 29.5, 49.5]], { line: 20 });
  codeLaidOut(panel, { top: 0, bottom: 80 }, 3);
  context.fitAnswered(panel);
  assert.equal(panel.classList.contains("more"), true, "three lines of code were shown whole, past the cut");
  assert.notEqual(stopOf(panel), "80px", "the folded bubble reaches the block's lower edge");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), true, "a folded block took no press");
}));

test("a one-line code block under words keeps the bubble's own fit, in one message or two", () => shown(() => {
  for (const texts of [["Invented words first.\n\n```\nInvented code line;\n```"], ["Invented words first.", "```\nInvented code line;\n```"]]) {
    const { context, panel } = sentShown(texts, [0, 33]);
    codeLaidOut(panel, { top: 21, bottom: 66 });
    context.fitAnswered(panel);
    assert.equal(stopOf(panel), "54px", `the block's own box moved the bubble of ${texts.length} message(s)`);
  }
}));

test("a sent bubble of two lines is shown whole, with no fade over its second line", () => shown(() => {
  const { context, panel, clip } = sentShown(["Invented line a\nInvented line b"], [0, 21]);
  assert.equal(panel.classList.contains("more"), false, "two lines were taken for a long batch");
  assert.equal(gapOf(panel), false);
  assert.equal(stopOf(panel), "", "the sheet's cut is the foot of the second line, and needs no stop");
  assert.equal(cutOf(clip), 42, "the second line is cut");
  assert.equal(context.answeredShade(panel), "0", "two lines dissolve");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "two lines took a press");
}));

test("lines are the lines the browser wrapped, not the breaks typed", () => shown(() => {
  // one paragraph with no break in it, wrapped onto two lines, and then onto three
  const words = ["Invented words that run on past the width of the bubble and wrap."];
  const two = sentShown(words, [[0, 21]]);
  assert.equal(two.panel.classList.contains("more"), false, "two wrapped lines were taken for a long batch");
  assert.equal(stopOf(two.panel), "", "the sheet's cut is the foot of the second line, and needs no stop");
  assert.equal(cutOf(two.clip), 42);
  const three = sentShown(words, [[0, 21, 42]]);
  assert.equal(three.panel.classList.contains("more"), true, "three wrapped lines were shown whole");
  assert.equal(gapOf(three.panel), false);
  assert.equal(cutOf(three.clip), 42);
}));

test("a sent bubble past two lines is cut at two lines and dissolves over the second", () => shown(() => {
  for (const [what, tops] of [["three lines", [0, 21, 42]], ["six lines", [0, 21, 42, 63, 84, 105]]] satisfies [string, number[]][]) {
    const texts = tops.map((_, i) => "Invented line " + String.fromCharCode(97 + i));
    const { context, panel, clip } = sentShown([texts.join("\n")], tops);
    assert.equal(panel.classList.contains("more"), true, `${what}: the text past the cut was not marked`);
    assert.equal(gapOf(panel), false, `${what}: the cut was deepened`);
    assert.equal(stopOf(panel), "", `${what}: the cut was stopped short`);
    assert.equal(cutOf(clip), 42, `${what}: the cut is not two lines`);
    assert.equal(context.answeredShade(panel), "1", `${what}: the cut does not dissolve`);
    assert.equal(context.fitAnswered(panel), false, `${what}: a second look changed the bubble`);
  }
}));

test("a sent bubble whose second line is blank is cut at three lines, and dissolves over the third", () => shown(() => {
  // a paragraph break after the first line: the second line is the air between,
  // and a fourth line is past the cut
  const { context, panel, clip } = sentShown(["Invented line a\n\nInvented line c\nInvented line d"], [0, 42, 63]);
  assert.equal(panel.classList.contains("more"), true, "the fourth line was not marked as past the cut");
  assert.equal(gapOf(panel), true, "a blank second line did not deepen the cut");
  assert.equal(stopOf(panel), "", "the deeper cut was stopped short");
  assert.equal(cutOf(clip), 63, "the cut is not three lines");
  assert.equal(context.answeredShade(panel), "1", "the deeper cut does not dissolve");
  assert.equal(context.fitAnswered(panel), false, "a second look changed the bubble");
}));

test("a sent bubble holds its words below an attachment: a space above the first line is inside the cut and counted", () => shown(() => {
  // an attachment's margin runs out through the stack, so the first line stands 8px below the cut's top and
  // the words after its blank line stand at 48 where, measured from the stack, they would be read at 40
  const line = 20, lift = 8;
  const { context, panel, clip } = sentShown(["Invented-report.pdf\n\nthe words"], [lift, lift + 40], { line });
  panel.querySelector(".answstack")!.rect = { top: lift, bottom: lift + 60 };
  clip.rect = { top: 0, bottom: 60 };
  context.fitAnswered(panel);
  assert.equal(panel.classList.contains("more"), false, "words below the attachment were taken for a long batch");
  const ink = lift + 40 + line - (line - line * 6 / 7) / 2;
  assert.ok(parseFloat(stopOf(panel)) >= ink - 1, `the cut stands at ${stopOf(panel) || "the sheet's 60px"}, above the foot of the words at ${ink}`);
}));

// a bubble whose first message opens with a row of upload squares (answeredPending): the row stands whole at the
// head, 64px tall with 10px of air under it, and the preview is counted from its foot. the stand-in lays the row
// out as one box, the words on the tops given, and reports the sheet's own cut for the clip, which knows
// nothing of the row
function squared(texts: string[], tops: AnsweredPanelTops, { line = 21, foot = 64, air = 10 } = {}) {
  // the label inside the row is a text node too, and stands on no line of the words
  const made = sentShown(texts, [null, ...tops], { line });
  const { context, panel, clip } = made;
  const row = panel.querySelector(".answmsg")!;
  const files = element("div");
  files.className = "answfiles";
  files.innerHTML = '<span class="tsqkind">MP4</span>';
  files.rect = { top: 0, bottom: foot };
  row.insertBefore(files, row.childNodes[0] || null);
  const natural = context.getComputedStyle;
  context.getComputedStyle = (node, pseudo) => ({ ...natural(node, pseudo),
    ...(node === files ? { marginBottom: air + "px" } : {}),
    ...(node === clip ? { maxHeight: line * (panel.classList.contains("gap") ? 3 : 2) + "px" } : {}) });
  context.fitAnswered(panel);
  return { ...made, files, base: foot + air };
}
const headOf: (panel: AnsweredPanelElement) => string = panel => panel.querySelector(".answclip")!.style.getPropertyValue("--answ-head");

test("a sent bubble that opens with a row of squares is cut under the row, at the two lines it shows with no row", () => shown(() => {
  const { context, panel, clip } = squared(["Invented line a\nInvented line b\nInvented line c\nInvented line d"], [74, 95, 116, 137]);
  assert.equal(panel.classList.contains("more"), true, "the words past the preview were not marked");
  assert.equal(gapOf(panel), false);
  assert.equal(stopOf(panel), "116px", "the preview is not the row and two lines under it");
  assert.equal(headOf(panel), "74px", "the row's foot is not written for the rings under it");
  assert.equal(cutOf(clip), 116);
  assert.equal(context.answeredShade(panel), "1", "the cut does not dissolve");
  assert.equal(context.fitAnswered(panel), false, "a second look changed the bubble");
  // a press opens it and a second cuts it back, as for any bubble
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), true, "a press did not open the bubble");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "a second press did not cut it back");
}));

test("under a row of squares the cut is three lines when the words' second line is blank", () => shown(() => {
  const { panel } = squared(["Invented line a\n\nInvented line c\nInvented line d"], [74, 116, 137]);
  assert.equal(gapOf(panel), true, "a blank second line under the row did not deepen the cut");
  assert.equal(panel.classList.contains("more"), true);
  assert.equal(stopOf(panel), "137px", "the preview is not the row and three lines under it");
}));

test("a row of squares with two lines under it, or one, is shown whole, to the foot of its words", () => shown(() => {
  const two = squared(["Invented line a\nInvented line b"], [74, 95]);
  assert.equal(two.panel.classList.contains("more"), false, "two lines under the row were cut");
  assert.equal(stopOf(two.panel), "116px", "the bubble is not as tall as the row and its two lines");
  assert.equal(two.context.answeredShade(two.panel), "0", "a whole bubble dissolves");
  const one = squared(["Invented one line."], [74]);
  assert.equal(one.panel.classList.contains("more"), false);
  assert.equal(stopOf(one.panel), "95px");
  one.panel.fire("click", { target: one.panel });
  assert.equal(one.panel.classList.contains("open"), false, "a whole bubble took a press");
}));

test("a row of squares with no words under it is shown whole, with no arrow", () => shown(() => {
  const { context, panel } = squared(["Invented words not laid out"], [null]);
  assert.equal(panel.classList.contains("more"), false, "a row of squares alone was cut");
  assert.equal(stopOf(panel), "none", "the row's own height does not stand");
  assert.equal(headOf(panel), "74px");
  assert.equal(context.answeredShade(panel), "0");
}));

test("a bubble with no row of squares has no row's foot written", () => shown(() => {
  const { panel } = sentShown(["Invented line a\nInvented line b\nInvented line c"], [0, 21, 42]);
  assert.equal(headOf(panel), "");
  assert.equal(stopOf(panel), "");
}));

test("the microphone of a dictated message stands before its first word, not in the row of squares or the mark of files that are gone", () => {
  const { context } = sandbox();
  for (const cls of ["answfiles", "answup"]) {
    const row = element("div");
    row.className = "answmsg dictated";
    row.innerHTML = "<p>Invented first words</p>";
    const lead = element("div");
    lead.className = cls;
    lead.innerHTML = '<span class="tsqkind">MP4</span>';
    row.insertBefore(lead, row.childNodes[0] || null);
    context.answeredVia(row, true);
    assert.equal(lead.querySelector(".answvia"), null, `the microphone stands inside the ${cls} row`);
    const via = row.querySelector(".answvia");
    assert.ok(via, "the message wears no microphone");
    assert.equal(via.parentNode, row.querySelector("p"), "the microphone is not in the paragraph of the first words");
    assert.equal((via.parentNode as AnsweredPanelElement).childNodes[0], via, "the microphone is not before the first word");
  }
});

test("the microphone of a dictated message stands before its first word, not on the ring laid over a picture still going up", () => {
  const { context } = sandbox();
  const row = element("div");
  row.className = "answmsg dictated";
  row.innerHTML = '<p><span class="shotwrap"><img class="shot"><div class="tsq over drawn"><div class="tsqface">' +
    '<span class="tsqveil"></span><span class="tsqbang">!</span></div></div></span></p><p>Invented first words</p>';
  context.answeredVia(row, true);
  assert.equal(row.querySelector(".tsq")!.querySelector(".answvia"), null, "the microphone stands on the picture's ring");
  const via = row.querySelector(".answvia");
  assert.ok(via, "the message wears no microphone");
  assert.equal(via.parentNode, row.querySelectorAll("p")[1], "the microphone is not in the paragraph of the first words");
  assert.equal((via.parentNode as AnsweredPanelElement).childNodes[0], via, "the microphone is not before the first word");
});

test("a long sent bubble below an attachment shows the line its cut runs through whole, down to that line's foot", () => shown(() => {
  // the attachment's margin stands every line 8px off the sheet's line steps, so the three-line cut at 60
  // runs through the middle of the words' first line, 48 to 68, and sliced its letters under the dissolve
  const line = 20;
  const long = sentShown(["Invented-report.pdf\n\nInvented words wrapped onto three lines"], [8, [48, 68, 88]], { line });
  assert.equal(long.panel.classList.contains("more"), true, "the words past the cut were not marked");
  assert.equal(gapOf(long.panel), true, "the air under the attachment did not deepen the cut");
  assert.equal(stopOf(long.panel), "68px", "the cut slices the words' first line");
  assert.equal(long.context.fitAnswered(long.panel), false, "a second look changed the bubble");
  // a line with less than half of itself above the cut stays under it, and the line above is the last shown
  const deep = sentShown(["Invented-report.pdf\nInvented words wrapped onto two lines"], [12, [32, 52]], { line });
  assert.equal(gapOf(deep.panel), false);
  assert.equal(stopOf(deep.panel), "32px", "a line mostly past the cut was shown, or the line above it sliced");
  // a picture the cut runs through is its preview: the cut stands where the sheet puts it
  const pic = sentShown(["Invented caption"], [180], { line });
  const img = element("img");
  img.rect = { top: 8, bottom: 168 };
  pic.panel.querySelector(".answmsg")!.appendChild(img);
  pic.context.fitAnswered(pic.panel);
  assert.equal(pic.panel.classList.contains("more"), true);
  assert.equal(stopOf(pic.panel), "", "the picture's preview was moved");
}));

test("on the Mac board's scaled stage a sent bubble is measured in the sheet's pixels, so its foot is not cut off", () => shown(() => {
  // the stage drawn at three quarters of its size: the screen's pixels are three quarters of the sheet's,
  // while the sheet's cut and its line are counted in its own, and two lines stand whole
  const line = 20, scale = .75;
  const { context, panel, clip } = sentShown(["Invented line a\nInvented line b"], [0, line * scale], { line: line * scale });
  context.line = line; sheetLine = line;
  clip.rect = { top: 0, bottom: 2 * line * scale, width: 300 * scale };
  const natural = context.getComputedStyle;
  context.getComputedStyle = (node, pseudo) => node === clip ? { ...natural(node, pseudo), width: "300px" } : natural(node, pseudo);
  context.fitAnswered(panel);
  assert.equal(panel.classList.contains("more"), false, "two lines were taken for a long batch");
  assert.equal(stopOf(panel), "", `the bubble was cut at ${stopOf(panel)}, short of its two lines`);
}));

test("a blank second line and a third with nothing past it is shown whole: nothing is hidden, so nothing is cut or faded", () => shown(() => {
  const { context, panel, clip } = sentShown(["Invented line a\n\nInvented line c"], [0, 42]);
  assert.equal(gapOf(panel), true, "a blank second line did not deepen the cut");
  assert.equal(panel.classList.contains("more"), false, "three lines with nothing past them were cut");
  assert.equal(context.answeredShade(panel), "0", "a whole bubble dissolves");
  assert.ok(cutOf(clip) <= 63, "the bubble is taller than its three lines");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "a bubble with nothing hidden took a press");
}));

test("two messages joined by their blank line are shown whole when short, and cut at three lines when a third line follows", () => shown(() => {
  const short = sentShown(["Invented message one.", "Invented message two."], [0, 42]);
  assert.equal(blocks(short.panel).length, 2, "the two messages are not two blocks in one bubble");
  assert.equal(gapOf(short.panel), true);
  assert.equal(short.panel.classList.contains("more"), false, "two short messages with nothing hidden were cut");
  assert.equal(short.context.answeredShade(short.panel), "0");
  const { context, panel, clip } = sentShown(["Invented message one.", "Invented message two.", "Invented message three."], [0, 42, 84]);
  assert.equal(blocks(panel).length, 3);
  assert.equal(panel.classList.contains("more"), true, "a third message past the cut was not marked");
  assert.equal(gapOf(panel), true);
  assert.equal(cutOf(clip), 63);
  assert.equal(context.answeredShade(panel), "1");
  // and opened, it is the whole of them; cut back, it returns to three lines
  panel.querySelector(".answclip")!.scrollHeight = 105;
  panel.fire("click", { target: panel });
  landRun(panel);
  panel.fire("click", { target: panel });
  landRun(panel);
  assert.deepEqual(clip.style.heights, ["63px", "105px", "105px", "63px"], "the fold did not run between the cut and the whole");
  assert.equal(cutOf(clip), 63, "the cut back bubble lost its deeper cut");
}));

test("a second line with words on it keeps the cut at two lines, in one message or two", () => shown(() => {
  const one = sentShown(["Invented line a\nInvented line b\n\nInvented line d"], [0, 21, 63]);
  assert.equal(gapOf(one.panel), false);
  assert.equal(cutOf(one.clip), 42);
  const two = sentShown(["Invented a\nInvented b", "Invented c"], [0, 21, 63]);
  assert.equal(gapOf(two.panel), false, "a first message of two lines was taken for a blank second line");
  assert.equal(cutOf(two.clip), 42);
  assert.equal(two.panel.classList.contains("more"), true);
  // a picture under the first line stands across the second
  const pic = sentShown(["Invented line a", "Invented caption"], [0, null]);
  const img = element("img");
  img.rect = { top: 21, bottom: 121 };
  pic.panel.querySelectorAll(".answmsg")[1].appendChild(img);
  pic.context.fitAnswered(pic.panel);
  assert.equal(gapOf(pic.panel), false, "a picture on the second line was taken for blank");
}));

test("the cut that lands in blank still stops at the last line with text, on a blank second line too", () => shown(() => {
  // a, a blank line, another blank line's worth of air, then the next words
  const { panel, clip } = sentShown(["Invented line a\n\n\nInvented line d"], [0, 63]);
  assert.equal(gapOf(panel), true);
  assert.equal(panel.classList.contains("more"), true);
  assert.equal(stopOf(panel), "21px", "the cut in blank did not stop at the foot of the line with text");
  assert.equal(cutOf(clip), 21);
}));

test("the cut follows the words: a message coming into a bubble fits it again, and one not laid out keeps its cut", () => shown(() => {
  const { context, el, panel, clip, lay } = sentShown(["Invented line a"], [0]);
  assert.equal(panel.classList.contains("more"), false);
  assert.equal(gapOf(panel), false, "a bubble of one line has a blank second line");
  assert.equal(cutOf(clip), 21);
  // a second message comes into the bubble, a blank line under the first: the
  // bubble stands at three lines, whole, with nothing past them to cut
  lay([0, 42]);
  context.syncSent(el, context.sentBatch(["Invented line a", "Invented line c"]));
  assert.equal(el.sent, panel, "the message did not come into the bubble");
  assert.equal(gapOf(panel), true);
  assert.equal(panel.classList.contains("more"), false, "a bubble with nothing past its third line was cut");
  // a third message comes in and there is more than the three lines: it is cut at three
  lay([0, 42, 84]);
  context.syncSent(el, context.sentBatch(["Invented line a", "Invented line c", "Invented line e"]));
  assert.equal(panel.classList.contains("more"), true, "the bubble was not cut for the message");
  assert.equal(gapOf(panel), true);
  assert.equal(cutOf(clip), 63);
  // a bubble that is not laid out (its seat hidden) measures nothing and says nothing
  sheetLine = 0;
  assert.equal(context.fitAnswered(panel), false, "a bubble not laid out said it had changed");
  assert.equal(gapOf(panel), true, "a bubble not laid out lost its deeper cut");
  sheetLine = 21;
  // and a first message of two lines, shown whole, which a second message cuts
  // at two lines, its own second line having words on it
  const two = sentShown(["Invented line a\nInvented line b"], [0, 21]);
  assert.equal(two.panel.classList.contains("more"), false);
  assert.equal(cutOf(two.clip), 42);
  two.lay([0, 21, 63]);
  two.context.syncSent(two.el, two.context.sentBatch(["Invented line a\nInvented line b", "Invented line c"]));
  assert.equal(two.el.sent, two.panel, "the message did not come into the bubble");
  assert.equal(two.panel.classList.contains("more"), true);
  assert.equal(gapOf(two.panel), false, "a second line with words on it deepened the cut");
  assert.equal(cutOf(two.clip), 42);
}));

test("the phone's line is not a whole number of points, and the cut still stands where it should", () => shown(() => {
  const line = 21 * .9;
  const lines: (n: number) => number[] = n => Array.from({ length: n }, (_, i) => i * line);
  // three lines: the cut stands under the second, which is shown whole
  const three = sentShown(["Invented a\nInvented b\nInvented c"], lines(3), { line });
  assert.equal(three.panel.classList.contains("more"), true);
  assert.equal(stopOf(three.panel), "", "the second line was taken for blank (cut " + cutOf(three.clip) + ")");
  assert.equal(cutOf(three.clip), Math.round(line * 2));
  // a blank second line: the cut stands under the third
  const gap = sentShown(["Invented a\n\nInvented c\nInvented d"], [0, 2 * line, 3 * line], { line });
  assert.equal(gapOf(gap.panel), true);
  assert.equal(gap.panel.classList.contains("more"), true);
  assert.equal(stopOf(gap.panel), "", "the third line was taken for blank (cut " + cutOf(gap.clip) + ")");
  assert.equal(cutOf(gap.clip), Math.round(line * 3));
  // two lines still whole
  const two = sentShown(["Invented a\nInvented b"], lines(2), { line });
  assert.equal(two.panel.classList.contains("more"), false);
  assert.equal(stopOf(two.panel), "");
  assert.equal(cutOf(two.clip), Math.round(2 * line));
}));

test("a send is measured as it is drawn, so it lands on the preview it will keep", () => shown(() => {
  for (const [what, words, tops, cut, gap, more] of [
    ["one line", ["Invented one."], [0], 21, false, false],
    ["two lines", ["Invented a\nInvented b"], [0, 21], 42, false, false],
    ["three lines", ["Invented a\nInvented b\nInvented c"], [0, 21, 42], 42, false, true],
    ["a blank second line", ["Invented a\n\nInvented c\nInvented d"], [0, 42, 63], 63, true, true],
  ] satisfies [string, string[], number[], number, boolean, boolean][]) {
    // the bubble has not been looked at again since the send drew it
    const { context, panel, clip } = sentShown(words, tops, { arrive: true });
    assert.equal(panel.classList.contains("arrive"), true, `${what}: the send did not come in as a send`);
    assert.equal(panel.classList.contains("more"), more, `${what}: the bubble was drawn before it was fitted`);
    assert.equal(gapOf(panel), gap, `${what}: the bubble was drawn before it was fitted`);
    assert.equal(cutOf(clip), cut, `${what}: the landing height is not the preview's`);
    // looking again changes nothing, so nothing moves after the landing
    assert.equal(context.fitAnswered(panel), false, `${what}: the bubble moved after it landed`);
    assert.equal(cutOf(clip), cut);
  }
  // a send standing in a bubble of its own beside the bubble before it, each of
  // one line and whole, and the two coming together: the joined bubble is fitted
  // as it is joined, to three lines
  const { context, el, panel, clip } = sentShown(["Invented first."], [0, 42, 63]);
  context.syncSent(el, [{ text: "Invented first." }, { text: "Invented second.\nInvented more.", stage: "local" }], true);
  const [a, b] = context.sentPanels(el);
  assert.equal(a, panel);
  assert.ok(b && b !== a, "the send has no bubble of its own");
  assert.equal(cutOf(a.querySelector(".answclip")!), 21, "a bubble of one line was cut");
  assert.equal(b.classList.contains("more"), false, "a send of two lines was cut");
  context.sentJoin(el, a, b);
  assert.equal(context.sentPanels(el).length, 1, "the two bubbles did not become one");
  assert.equal(context.sentPanels(el)[0], a);
  assert.equal(gapOf(a), true, "the joined bubble was not fitted as it joined");
  assert.equal(a.classList.contains("more"), true);
  assert.equal(cutOf(clip), 63, "the joined bubble does not stand at three lines");
  // and the same two when they are on screen together at once, as a reading of
  // the board brings them: the one bubble is fitted as it is drawn
  const read = sentShown(["Invented first.", "Invented second.\nInvented more."], [0, 42, 63]);
  assert.equal(read.context.sentPanels(read.el).length, 1, "a reading of two messages drew two bubbles");
  assert.equal(cutOf(read.clip), 63);
}));

// ---- the same rule on the panel over the answer ------------------------------------------
// the person's messages shown there once the reply has answered them are cut the way
// the sent bubbles are: whole to two lines, cut at two lines past them, or at
// three with a blank second line, the dissolve over the last line shown, and opened
// they show everything
test("the panel over the answer shows one line whole, with no cut, strip or fade", () => shown(() => {
  const { context, panel, clip } = answeredShown(["Invented one line."], [0]);
  assert.equal(panel.classList.contains("sent"), false, "the stand-in drew a sent bubble");
  assert.equal(panel.classList.contains("more"), false, "one line was taken for a long batch");
  assert.equal(gapOf(panel), false);
  assert.equal(stopOf(panel), "21px", "the panel does not stand as tall as its line");
  assert.equal(cutOf(clip), 21);
  assert.equal(context.answeredShade(panel), "0", "one line dissolves");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "one line took a press");
}));

test("the panel over the answer shows two lines whole, with no fade through the third", () => shown(() => {
  const { context, panel, clip } = answeredShown(["Invented line a\nInvented line b"], [0, 21]);
  assert.equal(panel.classList.contains("more"), false, "two lines were taken for a long batch");
  assert.equal(gapOf(panel), false);
  assert.equal(stopOf(panel), "", "the sheet's cut is the foot of the second line, and needs no stop");
  assert.equal(cutOf(clip), 42, "the second line is cut");
  assert.equal(context.answeredShade(panel), "0", "two lines dissolve");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), false, "two lines took a press");
  // the same two lines when the browser wrapped one paragraph onto them
  const wrapped = answeredShown(["Invented words that run on past the width of the panel and wrap."], [[0, 21]]);
  assert.equal(wrapped.panel.classList.contains("more"), false, "two wrapped lines were taken for a long batch");
  assert.equal(cutOf(wrapped.clip), 42);
}));

test("the panel over the answer is cut at two lines past two, and dissolves over the second", () => shown(() => {
  const words = ["Invented line a\nInvented line b\nInvented line c"];
  for (const [what, texts, tops] of [
    ["three lines", words, [0, 21, 42]],
    ["six lines", ["a\nb\nc\nd\ne\nf"], [0, 21, 42, 63, 84, 105]],
    ["three wrapped lines", ["Invented words that run on and wrap onto a third line."], [[0, 21, 42]]],
  ] satisfies [string, string[], AnsweredPanelTops][]) {
    const { context, panel, clip } = answeredShown(texts, tops);
    assert.equal(panel.classList.contains("more"), true, `${what}: the text past the cut was not marked`);
    assert.equal(gapOf(panel), false, `${what}: the cut was deepened`);
    assert.equal(stopOf(panel), "", `${what}: the cut was stopped short`);
    assert.equal(cutOf(clip), 42, `${what}: the cut is not two lines`);
    assert.equal(context.answeredShade(panel), "1", `${what}: the cut does not dissolve`);
    assert.equal(context.fitAnswered(panel), false, `${what}: a second look changed the panel`);
  }
}));

test("the panel over the answer is cut at three lines when its second line is blank, and whole when nothing is past them", () => shown(() => {
  // a paragraph break after the first line, then one message joined to another
  for (const [what, texts, tops] of [
    ["a paragraph break", ["Invented line a\n\nInvented line c\nInvented line d"], [0, 42, 63]],
    ["two short messages and a third", ["Invented message one.", "Invented message two.", "Invented message three."], [0, 42, 84]],
  ] satisfies [string, string[], number[]][]) {
    const { context, panel, clip } = answeredShown(texts, tops);
    assert.equal(panel.classList.contains("more"), true, `${what}: the text past the cut was not marked`);
    assert.equal(gapOf(panel), true, `${what}: a blank second line did not deepen the cut`);
    assert.equal(stopOf(panel), "", `${what}: the deeper cut was stopped short`);
    assert.equal(cutOf(clip), 63, `${what}: the cut is not three lines`);
    assert.equal(context.answeredShade(panel), "1", `${what}: the deeper cut does not dissolve`);
    assert.equal(context.fitAnswered(panel), false, `${what}: a second look changed the panel`);
  }
  // three lines with nothing past them are shown whole: nothing is hidden
  for (const texts of [["Invented line a\n\nInvented line c"], ["Invented message one.", "Invented message two."]]) {
    const whole = answeredShown(texts, [0, 42]);
    assert.equal(gapOf(whole.panel), true);
    assert.equal(whole.panel.classList.contains("more"), false, "three lines with nothing past them were cut");
    assert.equal(whole.context.answeredShade(whole.panel), "0");
  }
  // two messages are two blocks of one panel
  assert.equal(blocks(answeredShown(["Invented one.", "Invented two."], [0, 42]).panel).length, 2);
}));

test("the panel over the answer opens to everything and cuts back to its preview, a deeper one too", () => shown(() => {
  for (const [what, texts, tops, whole, cut] of [
    ["two lines", ["Invented a\nInvented b\nInvented c"], [0, 21, 42], 63, 42],
    ["three lines", ["Invented message one.", "Invented message two.", "Invented message three."], [0, 42, 84], 105, 63],
  ] satisfies [string, string[], number[], number, number][]) {
    const { panel, clip } = answeredShown(texts, tops);
    clip.scrollHeight = whole;
    panel.fire("click", { target: panel });
    landRun(panel);
    assert.equal(panel.classList.contains("open"), true, `${what}: the press did not open the panel`);
    assert.equal(cutOf(clip), whole, `${what}: the opened panel does not show everything`);
    panel.fire("click", { target: panel });
    landRun(panel);
    assert.equal(panel.classList.contains("open"), false, `${what}: the second press did not cut it back`);
    assert.deepEqual(clip.style.heights, [cut + "px", whole + "px", whole + "px", cut + "px"], `${what}: the fold did not run between the cut and the whole`);
    assert.equal(cutOf(clip), cut, `${what}: the cut back panel lost its cut`);
  }
}));

test("the panel over the answer keeps two lines when its second line has words, and a blank landing stops at the text", () => shown(() => {
  const words = answeredShown(["Invented line a\nInvented line b\n\nInvented line d"], [0, 21, 63]);
  assert.equal(gapOf(words.panel), false);
  assert.equal(cutOf(words.clip), 42);
  const first = answeredShown(["Invented a\nInvented b", "Invented c"], [0, 21, 63]);
  assert.equal(gapOf(first.panel), false, "a first message of two lines was taken for a blank second line");
  assert.equal(cutOf(first.clip), 42);
  // a blank second line with another blank line's worth of air after it: the
  // three line cut lands in blank, and stops at the foot of the text
  const blank = answeredShown(["Invented line a\n\n\nInvented line d"], [0, 63]);
  assert.equal(gapOf(blank.panel), true);
  assert.equal(blank.panel.classList.contains("more"), true);
  assert.equal(stopOf(blank.panel), "21px", "the cut in blank did not stop at the foot of the line with text");
  assert.equal(cutOf(blank.clip), 21);
  // a picture under the first line stands across the second
  const pic = answeredShown(["Invented line a", "Invented caption"], [0, null]);
  const img = element("img");
  img.rect = { top: 21, bottom: 121 };
  pic.panel.querySelectorAll(".answmsg")[1].appendChild(img);
  pic.context.fitAnswered(pic.panel);
  assert.equal(gapOf(pic.panel), false, "a picture on the second line was taken for blank");
}));

test("another reply's batch taken into the panel brings its own cut, and one not laid out keeps its cut", () => shown(() => {
  const { context, el, panel, clip, redraw } = answeredShown(["Invented line a\n\nInvented line c\nInvented line d"], [0, 42, 63]);
  assert.equal(gapOf(panel), true);
  assert.equal(cutOf(clip), 63);
  // the next reply's batch is three lines in a row: the deeper cut goes
  redraw(["Invented a\nInvented b\nInvented c"], [0, 21, 42]);
  assert.equal(el.answ, panel, "the next reply drew another panel");
  assert.equal(gapOf(panel), false, "the deeper cut stayed on words with a second line");
  assert.equal(panel.classList.contains("more"), true);
  assert.equal(cutOf(clip), 42);
  // and then one line: shown whole
  redraw(["Invented line a"], [0]);
  assert.equal(panel.classList.contains("more"), false);
  assert.equal(cutOf(clip), 21);
  // and then a blank second line again
  redraw(["Invented one.", "Invented two.", "Invented three."], [0, 42, 84]);
  assert.equal(gapOf(panel), true);
  assert.equal(cutOf(clip), 63);
  // a panel that is not laid out (its seat hidden) measures nothing and says nothing
  sheetLine = 0;
  assert.equal(context.fitAnswered(panel), false, "a panel not laid out said it had changed");
  assert.equal(gapOf(panel), true, "a panel not laid out lost its deeper cut");
}));

test("the panel over the answer holds its cut on the phone's fractional line and on the small card's", () => shown(() => {
  const line = 21 * .9;
  const lines: (n: number) => number[] = n => Array.from({ length: n }, (_, i) => i * line);
  // the cut stands under the second line, which is shown whole
  const three = answeredShown(["Invented a\nInvented b\nInvented c"], lines(3), { line });
  assert.equal(three.panel.classList.contains("more"), true);
  assert.equal(stopOf(three.panel), "", "the second line was taken for blank (cut " + cutOf(three.clip) + ")");
  assert.equal(cutOf(three.clip), Math.round(line * 2));
  const gap = answeredShown(["Invented a\n\nInvented c\nInvented d"], [0, 2 * line, 3 * line], { line });
  assert.equal(gapOf(gap.panel), true);
  assert.equal(gap.panel.classList.contains("more"), true);
  assert.equal(stopOf(gap.panel), "", "the third line was taken for blank (cut " + cutOf(gap.clip) + ")");
  assert.equal(cutOf(gap.clip), Math.round(line * 3));
  const two = answeredShown(["Invented a\nInvented b"], lines(2), { line });
  assert.equal(two.panel.classList.contains("more"), false);
  // the small card draws the same panel on its own 17px line, and tells nobody
  const mini = (texts: string[], tops: AnsweredPanelTops) => answeredShown(texts, tops, { line: 17, mini: true });
  const small = mini(["Invented a\nInvented b\nInvented c"], [0, 17, 34]);
  assert.equal(small.panel.classList.contains("more"), true);
  assert.equal(cutOf(small.clip), 17 * 2);
  const smallGap = mini(["Invented a\n\nInvented c\nInvented d"], [0, 34, 51]);
  assert.equal(gapOf(smallGap.panel), true);
  assert.equal(cutOf(smallGap.clip), 17 * 3);
  const smallTwo = mini(["Invented a\nInvented b"], [0, 17]);
  assert.equal(smallTwo.panel.classList.contains("more"), false);
  assert.equal(stopOf(smallTwo.panel), "");
  assert.equal(cutOf(smallTwo.clip), 34);
}));

test("a batch is cut the same in the panel over the answer and in a sent bubble", () => shown(() => {
  for (const [what, texts, tops] of [
    ["one line", ["Invented one."], [0]],
    ["two lines", ["Invented a\nInvented b"], [0, 21]],
    ["three lines", ["Invented a\nInvented b\nInvented c"], [0, 21, 42]],
    ["a blank second line", ["Invented a\n\nInvented c"], [0, 42]],
    ["a blank second line and a fourth", ["Invented a\n\nInvented c\nInvented d"], [0, 42, 63]],
    ["two messages", ["Invented first.", "Invented second."], [0, 42]],
    ["three messages", ["Invented first.", "Invented second.", "Invented third."], [0, 42, 84]],
    ["a first message of two lines", ["Invented a\nInvented b", "Invented c"], [0, 21, 63]],
  ] satisfies [string, string[], number[]][]) {
    const over = answeredShown(texts, tops);
    const sent = sentShown(texts, tops);
    assert.equal(cutOf(over.clip), cutOf(sent.clip), `${what}: the two are not cut at one height`);
    for (const name of ["more", "gap"])
      assert.equal(over.panel.classList.contains(name), sent.panel.classList.contains(name), `${what}: ${name} differs`);
    assert.equal(stopOf(over.panel), stopOf(sent.panel), `${what}: the two do not stop alike`);
    assert.equal(over.context.answeredShade(over.panel), sent.context.answeredShade(sent.panel), `${what}: the dissolve differs`);
  }
}));

test("a line of text through the cut keeps the cut, and so does a picture", () => {
  const { context } = sandbox();
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox([{ text: "Invented line a\nInvented line b\nInvented line c\nInvented line d", ts: 1 }])));
  layOut(el.answ!, FakeResizeObserver.made[0], { tops: [0, 21, 42, 63], cut: 57.75, whole: 84 });
  assert.equal(el.answ!.classList.contains("more"), true);
  assert.equal(stopOf(el.answ!), "", "a line dissolving through the cut was stopped short");
  // a picture has no text in it, but it is still something to see
  const pic = card("c2");
  context.syncAnswered(pic, context.liveAnswered({ ...liveBox([{ text: "Invented line a", ts: 1 }, { text: "Invented caption", ts: 2 }]), id: "c2", replyId: "reply-pic" }));
  const img = element("img");
  img.rect = { top: 30, bottom: 130 };
  pic.answ!.querySelectorAll(".answmsg")[1].appendChild(img);
  layOut(pic.answ!, FakeResizeObserver.made[1], { tops: [0, null], cut: 57.75, whole: 130 });
  assert.equal(pic.answ!.classList.contains("more"), true, "a picture past the cut was not counted");
  assert.equal(stopOf(pic.answ!), "", "a picture through the cut was taken for blank");
});

test("the small card's shorter preview stops the same way on its own line", () => {
  const { context } = sandbox();
  context.line = 17;
  const mini = card("m1");
  context.syncAnswered(mini, context.liveAnswered({ ...liveBox([{ text: "Invented line a", ts: 1 }, { text: "Invented line b", ts: 2 }]), id: "m1" }), null);
  layOut(mini.answ!, FakeResizeObserver.made[0], { tops: [0, 34], cut: 29.75, whole: 51, line: 17 });
  assert.equal(mini.answ!.classList.contains("more"), true);
  assert.equal(stopOf(mini.answ!), "17px", "the small card's preview did not stop at its last line with text");
});

test("a stopped preview opens from its stop and cuts back to it on the fold's run", () => {
  const { context, run } = sandbox();
  run("answeredRoomChanged = roomSpy");
  const el = card("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox([{ text: "Invented line a\nInvented line b", ts: 1 }, { text: "Invented line c", ts: 2 }])));
  const { clip } = layOut(el.answ!, FakeResizeObserver.made[0], { tops: [0, 21, 63], cut: 57.75, whole: 84 });
  el.answ!.fire("click", { target: el.answ });
  landRun(el.answ!);
  el.answ!.fire("click", { target: el.answ });
  assert.deepEqual(clip.style.heights, ["42px", "84px", "84px", "42px"],
    "the run did not open from the stop, or did not cut back to it");
  landRun(el.answ!);
  assert.equal(stopOf(el.answ!), "42px", "the cut back panel lost its stop");
});

test("the small card draws the same panel and tells nobody when it opens", () => {
  const { context, counts, run } = sandbox();
  run("answeredRoomChanged = roomSpy");
  const mini = card("m1");
  context.syncAnswered(mini, context.liveAnswered({ ...liveBox(), id: "m1" }), null);
  assert.equal(mini.answ!.className, "answered kept");
  // the small card's own 17px line, cut at a line and three quarters
  context.line = 17;
  const { clip } = layOut(mini.answ!, FakeResizeObserver.made[0], { tops: null, cut: 30, whole: 200, line: 17 });
  mini.answ!.fire("click", { target: mini.answ });
  assert.equal(mini.answ!.classList.contains("open"), true);
  assert.equal(mini.answ!.classList.contains("motion"), true, "the small card's panel did not run");
  assert.deepEqual(clip.style.heights, ["30px", "200px"]);
  landRun(mini.answ!);
  assert.equal(mini.answ!.classList.contains("motion"), false);
  assert.equal(counts.rooms, 0, "the small card's panel re-snapped the large card");
  // and the page hands it the very same pass, with nobody to tell, and seats
  // the sent panel between its reply and its row
  assert.match(DESKTOP, /syncAnswered\(el, liveAnswered\(b\), null\);/);
  assert.match(DESKTOP, /box\.append\(x, arc, dock, sun, title, answwrap, reply, sentwrap, compose\);/);
});

test("nothing opens by itself: the clock, the stored word and the visit guard are gone", () => {
  for (const name of ["ANSWERED_AUTO_EXPAND", "ANSWERED_OPEN_AFTER_SEC", "answbox.", "answeredChoice",
      "armAnsweredClock", "clearAnsweredClock", "protectAnsweredVisit", "releaseAnsweredVisit",
      "answeredOpensNow", "answeredChose", "holdAnswerScroll", "answeredPlace", "answeredStrip"])
    assert.ok(!LOGIC.includes(name), `card-logic.js still carries ${name}`);
  for (const [page, text] of [["index.html", DESKTOP], ["m.html", PHONE]])
    for (const name of ["growAnswered", "foldAnswered", "answeredChose", "AnsweredVisit", "AnsweredClock",
        "holdAnswerScroll", "pendwrap-answered", "manswered", "hasansw", "answFoldRun", "answKey",
        "--answ-open", "--answ-keep", "--cardroom", "--footband"])
      assert.ok(!text.includes(name), `${page} still carries ${name}`);
  // a reply of any age is mounted cut, and the pass arms nothing
  const { context, counts } = sandbox();
  const el = card("c1");
  const timers = counts.timers;
  for (const age of [0, 30, 61, 86400]) {
    context.syncAnswered(el, context.liveAnswered({ ...liveBox(), replyId: "reply-" + age,
      replyTs: Date.now() / 1000 - age }));
    assert.equal(el.answ!.classList.contains("open"), false, `a reply ${age}s old was mounted open`);
  }
  assert.equal(counts.timers, timers, "the pass armed a clock");
});

// the rule a selector opens, as written in a sheet
function rule(css: string, selector: string) {
  const at = css.indexOf("\n" + selector + "{");
  assert.ok(at >= 0, `no rule for ${selector}`);
  return css.slice(at, css.indexOf("}", at) + 1);
}
// a design length a surface sets, as plain px on the desktop and as n of the
// page's own pixel (--u) on the phone
function designLength(body: string, name: string) {
  const found = new RegExp(name + ":(?:calc\\(([\\d.]+) \\* var\\(--u\\)\\)|([\\d.]+)px)").exec(body);
  assert.ok(found, `${name} is not a length`);
  return parseFloat(found[1] || found[2]);
}
// every rule a selector opens, the last selector of a list included
function rules(css: string, selector: string) {
  const out: string[] = [];
  for (let at = css.indexOf("\n" + selector + "{"); at >= 0; at = css.indexOf("\n" + selector + "{", at + 1))
    out.push(css.slice(at, css.indexOf("}", at) + 1));
  return out;
}

test("the sheet draws one grey panel with no frame, a blank line between messages and an arrow only when long", () => {
  const panel = rule(TOKENS, ".answered");
  assert.match(panel, /background:var\(--answ-fill\)/, "the panel is not drawn in its own fill");
  assert.match(panel, /--answ-fill:var\(--bubble-fill\)/, "the panel's fill is not the bubble's grey");
  assert.match(panel, /border-radius:var\(--answ-round\)/);
  assert.match(panel, /margin-left:auto/, "the panel does not hug the right end of its column");
  assert.match(panel, /font:var\(--answ-font\)/);
  assert.ok(!/border:|box-shadow|outline/.test(panel), "the panel wears a frame or a shade");
  assert.match(rule(TOKENS, ".answclip"), /max-height:var\(--answ-stop, var\(--answ-peek\)\); overflow:hidden/,
    "the cut does not take the script's stop before the sheet's preview");
  // the preview is the sheet's own, for the panel over the answer and the sent
  // bubbles alike, counted in the surface's own line on every surface: two
  // lines, the second shown whole and dissolving over its whole line, and three
  // when the second line is blank (the script sets .gap), the third dissolving.
  // no surface and no panel types another
  assert.match(panel, /--answ-peek:calc\(var\(--answ-line\) \* 2\); --answ-fade:var\(--answ-line\)/,
    "the panel's preview is not two lines dissolving over the second");
  assert.ok(rules(TOKENS, ".answered.gap").some(one => /--answ-peek:calc\(var\(--answ-line\) \* 3\)/.test(one)),
    "a panel with a blank second line is not cut at three lines");
  assert.ok(!/--sent-peek/.test(TOKENS + DESKTOP + PHONE + LOGIC), "a sent preview of its own is still in the sources");
  assert.ok(!rules(TOKENS, ".answered.sent").some(one => /--answ-(?:peek|fade)/.test(one)),
    "the sent bubbles are given a preview other than the panel's");
  assert.ok(!/--answ-(?:peek|fade):/.test(DESKTOP + PHONE), "a page types a preview of its own");
  assert.match(rule(TOKENS, ".answered.open .answclip"), /max-height:none/);
  // the dissolve: a strip of the panel's own grey, the surface's own depth,
  // laid over the foot of the cut and whole only while a long batch stands cut
  const strip = rule(TOKENS, ".answclip::after");
  assert.match(strip, /position:absolute; left:0; right:0; bottom:0; height:var\(--answ-fade\);/,
    "the dissolve is not a strip the surface's own depth over the foot of the cut");
  assert.match(strip, /opacity:var\(--answ-shade\)/, "the strip's strength is not the one the run holds");
  // its grey, shared with the merge's still foot: the panel's own, coming in
  // straight from nothing at the top of the line, where its letters are whole,
  // to the whole grey at its foot, with no stop written out between: the plain
  // reading of a fade that gets steadily stronger down the line
  const fuzz = rule(TOKENS, ".answclip::after, .sentgoo-fuzz");
  assert.match(fuzz, /background:linear-gradient\(to bottom, transparent, var\(--answ-fill\)\);/,
    "the fuzz is not a straight run from nothing to the panel's own grey");
  assert.ok(!/color-mix/.test(fuzz), "the fuzz is bent by stops between its ends");
  assert.match(rule(TOKENS, ".answclip"), /position:relative;.*--answ-shade:0/);
  assert.match(rule(TOKENS, ".answered.more:not(.open) .answclip"), /--answ-shade:1/,
    "a cut batch does not dissolve");
  // one message from the next: a whole blank line of the panel's type, half
  // over the message's edge and half under it, and no rule drawn in it
  const between = rule(TOKENS, ".answmsg + .answmsg");
  assert.ok(!/border/.test(between), "two messages are split by a rule");
  assert.match(between, /margin-top:calc\(var\(--answ-line\) \/ 2\);/);
  assert.match(between, /padding-top:calc\(var\(--answ-line\) \/ 2\);/);
  assert.match(rule(TOKENS, ".answmsg p, .answmsg ul, .answmsg ol"), /margin-bottom:var\(--answ-line\)/);
  assert.match(rule(TOKENS, ".answfoot"), /display:none/, "the strip shows on a batch that fits");
  assert.match(rule(TOKENS, ".answered.more .answfoot"), /display:flex/, "a long batch has no strip");
  assert.ok(!TOKENS.includes("--raised-soft"), "the old box's raised shade is still a token");
});

test("the sheet runs the fold on the old box's length and curve, turns the arrow over and stands it in a taller strip", () => {
  // the old answered box folded over --pend-move, 330ms, on --gentle
  assert.match(rule(TOKENS, ".answered"), /--answ-move:\.33s;/, "the panel does not fold on the old box's length");
  assert.match(TOKENS, /--gentle:cubic-bezier\(\.42,\.06,\.38,1\);/, "the card's gentle curve is not the old one");
  const running = rules(TOKENS, ".answered.motion .answclip").find(body => body.includes("transition:"));
  assert.ok(running, "the cut has no run of its own");
  assert.match(running, /max-height:none;/, "the preview's cap holds the run back");
  assert.match(running, /transition:height var\(--answ-move\) var\(--gentle\);/,
    "the height does not run on the old fold's length and curve");
  assert.match(rule(TOKENS, ".answered.motion .answclip::after"),
    /transition:opacity var\(--answ-move\) var\(--gentle\)/,
    "the dissolve does not fade on the old fold's length and curve");
  assert.match(rule(TOKENS, ".answclip"), /overflow:hidden/, "the run's edge is not clipped");
  // the arrow: at the foot both ways, turned over while open, on the same run
  const chev = rule(TOKENS, ".answchev");
  assert.match(chev, /display:block/);
  assert.match(chev, /transition:transform var\(--answ-move\) var\(--gentle\);/, "the arrow's turn is not on the fold's run");
  assert.match(rule(TOKENS, ".answered.open .answchev"), /transform:rotate\(180deg\)/, "the open arrow does not point up");
  assert.match(rule(TOKENS, ".answfoot"), /height:var\(--answ-strip\);/);
  assert.match(rule(TOKENS, ".answfoot"), /align-items:center; justify-content:center;/, "the arrow is not centred in its strip");
  assert.match(rule(TOKENS, ".answered.more"), /padding-bottom:0/, "the panel's own air still stands under the strip");
  // each surface's strip, taller than the air it replaces, with clear room
  // over and under the 7px arrow
  for (const [where, css, selector, strip] of [["the desktop card", DESKTOP, "  body.focus .box.sel", 36],
      ["the small card", DESKTOP, "  #magic2 .mbox", 24], ["the phone card", PHONE, "  .box", 32]] satisfies [string, string, string, number][]) {
    const at = css.indexOf("\n" + selector + "{\n    --answ-font:");
    const body = css.slice(at, css.indexOf("}", at));
    const air = designLength(body, "--answ-pad-y");
    const got = designLength(body, "--answ-strip");
    assert.equal(got, strip, `${where}'s strip is not ${strip}px`);
    assert.ok(got > air, `${where}'s strip is no taller than the air it replaces`);
    assert.ok((got - 7) / 2 >= 8, `${where}'s arrow has under 8px clear over and under it`);
  }
  // reduced motion: both pages still take every transition away, and the
  // script's own check makes a plain flip of it
  assert.match(DESKTOP, /@media \(prefers-reduced-motion: reduce\)\{ \*\{animation:none !important; transition:none !important\} \}/);
  assert.match(PHONE, /@media \(prefers-reduced-motion: reduce\)\{\n    \*, \*::before, \*::after\{animation:none !important; transition:none !important\}/);
  // the small card's seat keeps its cap for the whole of a run, and the
  // desktop leaves the answer alone while the panel moves: the snap that had to wait out a run is gone, and what
  // is left of snapCard only fits the title and clears the foot margin, so a panel's run has nothing to move
  assert.match(DESKTOP, /#magic2 \.answwrap:has\(\.answered\.open\),\n  #magic2 \.answwrap:has\(\.answered\.motion\)\{/);
  const snapBody = DESKTOP.slice(DESKTOP.indexOf("function snapCard(){"), DESKTOP.indexOf("\n}\n", DESKTOP.indexOf("function snapCard(){")));
  assert.doesNotMatch(snapBody, /answ\.classList|rem\b/, "the snap spends room on the answer again");
});

test("each surface types the panel's measures and seats it in the answer's column", () => {
  const measures = ["--answ-font", "--answ-line", "--answ-pad-y", "--answ-pad-x", "--answ-round",
    "--answ-strip"];
  for (const [where, css, selector] of [["the desktop card", DESKTOP, "  body.focus .box.sel"],
      ["the small card", DESKTOP, "  #magic2 .mbox"], ["the phone card", PHONE, "  .box"]]) {
    const at = css.indexOf("\n" + selector + "{\n    --answ-font:");
    assert.ok(at >= 0, `${where} does not type the panel's measures`);
    const body = css.slice(at, css.indexOf("}", at));
    for (const name of measures) assert.ok(body.includes(name + ":"), `${where} leaves ${name} unset`);
    assert.match(body, /var\(--inter\)/, `${where} does not set the panel in the title's face`);
    // the cut and its dissolve are the sheet's, counted in the surface's own line
    assert.ok(!/--answ-(?:peek|fade)/.test(body), `${where} types a preview of its own`);
  }
  // the large card's seat stands in the answer's own column on both pages
  const column = "padding:0 calc(var(--pad-x)*5/3 - var(--sbar)) var(--sp-s) calc(var(--pad-x)*2/3);";
  assert.ok(rule(DESKTOP, "  body.focus .box.sel .answwrap").includes(column), "the desktop seat is not the answer's column");
  assert.ok(rule(PHONE, "  .answwrap").includes(column), "the phone seat is not the answer's column");
  // and both pages build the seat into the scroller over the answer
  for (const text of [DESKTOP, PHONE]) {
    assert.match(text, /const answwrap = h\("div", "answwrap"\);/);
    assert.match(text, /replyview\.append\(answwrap, reply\);/);
  }
});

// ---- the messages waiting for a reply --------------------------------------------------
// a large card as both pages build it: the answer's scroller in the card's body,
// and laid over it at the floor the wrapper holding the sent panel's seat. the
// card is the one on show, and has a row to type in
function fullCard(id: string): AnsweredPanelFullCard {
  const el = card(id);
  const body = element("div");
  body.className = "body";
  el.replyview.remove();
  body.appendChild(el.replyview);
  const pendwrap = element("div");
  pendwrap.className = "pendwrap";
  const sentwrap = element("div");
  sentwrap.className = "sentwrap";
  pendwrap.appendChild(sentwrap);
  body.appendChild(pendwrap);
  el.box.appendChild(body);
  el.box.classList.add("sel");
  return Object.assign(el, { body, pendwrap, sentwrap, sent: null, sentKey: "", sentItems: [], ta: element("textarea") });
}
const SENT = ["Invented first sent message.", "Invented second sent message with **emphasis**."];

test("a send lands its message in a bubble of its own at the card's foot, cut to its preview", () => {
  const { context, counts, pending, ring } = sandbox();
  const el = fullCard("c1");
  el.sentRoom = context.roomSpy;
  context.syncSent(el, context.sentBatch(SENT.slice(0, 1)), true);
  const panel = el.sent;
  assert.ok(panel, "a send brought no panel in");
  assert.equal(panel.parentNode, el.sentwrap, "the panel is not in the seat at the card's foot");
  assert.equal(el.sentwrap.children.length, 1);
  // the panel over the answer to the letter: its markup, its blocks, its arrow
  assert.equal(panel.className, "answered sent arrive");
  assert.deepEqual(panel.children.map(node => node.className), ["answclip", "answfoot"],
    "the sent panel is not the answered panel's cut over its strip");
  assert.deepEqual(panel.querySelector(".answfoot")!.children.map(node => node.className), ["answchev"]);
  assert.deepEqual(blocks(panel), [{ cls: "answmsg cardmd", html: markdown.render(SENT[0]) }]);
  for (const node of all(panel))
    for (const name of OLD_PARTS)
      assert.ok(!node.classList.contains(name), `the sent panel still carries the old box's ${name}`);
  assert.equal(panel.getAttribute("role"), "group");
  assert.equal(panel.getAttribute("aria-label"), "your messages waiting for a reply");
  // cut, and told to its card
  assert.equal(panel.classList.contains("open"), false, "a send landed the panel open");
  assert.equal(counts.rooms, 1, "the card was not told the panel took its room");
  // the arrival is a dress the clock takes off again
  assert.equal(pending().at(-1)!.ms, 460, "the arrival is not the sheet's own length");
  ring();
  assert.equal(panel.classList.contains("arrive"), false, "the arrival's dress stayed on");
  // the same list again touches no dom at all
  const kids = all(panel);
  context.syncSent(el, context.sentBatch(SENT.slice(0, 1)));
  assert.ok(all(panel).every((node, i) => node === kids[i]), "a pass with the same list redrew the panel");
  assert.equal(counts.rooms, 1);
  // a second send, while the first stands Delivered and the new one is still
  // on its way: the bubble standing is kept as it stands, and the new message
  // comes in under it, in a bubble of its own, the way the first came in
  context.syncSent(el, [{ text: SENT[0], stage: "sent" }]);
  const first = panel.querySelector(".answmsg")!;
  context.syncSent(el, [{ text: SENT[0], stage: "sent" }, { text: SENT[1], stage: "local" }], true);
  assert.deepEqual(panel.querySelector(".answstack")!.children, [first], "a send drew into the bubble above it");
  assert.equal(first.classList.contains("arrive"), false, "the message already there came in again");
  const bubbles = context.sentPanels(el);
  assert.equal(bubbles.length, 2, "the new message has no bubble of its own");
  assert.equal(bubbles[0], panel, "the bubble standing moved in the seat");
  assert.equal(el.sent, bubbles[1], "the newest bubble is not the one at the foot");
  assert.equal(bubbles[1].classList.contains("arrive"), true, "the new bubble did not come in");
  assert.deepEqual(blocks(bubbles[1]).map(one => one.html), [markdown.render(SENT[1])]);
  assert.equal(panel.classList.contains("open"), false, "a send left the panel open");
  // the answer lands, the board's list empties, and every bubble goes with it
  const watches = FakeResizeObserver.made.slice(0, 2);
  context.syncSent(el, context.sentBatch([]));
  assert.equal(el.sent, null, "the panel outlived the list it was drawn from");
  assert.equal(el.sentwrap.children.length, 0);
  assert.ok(watches.every(watch => !watch.live), "a bubble's size watch outlived the bubble");
});

test("the sent panel opens on the same arrow and run, and a send cuts it back on that run", () => {
  const { context, counts, run } = sandbox();
  const el = fullCard("c1");
  el.sentRoom = context.roomSpy;
  const texts = LIVE.map(m => m.text);
  context.syncSent(el, context.sentBatch(texts));
  const panel = el.sent!;
  const clip = layOutLong(panel, FakeResizeObserver.made[0]);
  assert.equal(panel.classList.contains("more"), true, "a long batch was not cut with the fade and the arrow");
  panel.fire("click", { target: panel });
  assert.equal(panel.classList.contains("open"), true, "the press did not open the sent panel");
  assert.equal(panel.classList.contains("motion"), true, "the sent panel did not open on the fold's run");
  assert.deepEqual(clip.style.heights, ["58px", "240px"]);
  landRun(panel);
  clip.style.heights.length = 0;
  const rooms = counts.rooms;
  // a send while it stands open: the message comes in under it in a bubble of
  // its own, and the open one is cut back to its preview on the fold's own run,
  // from where it stood
  context.syncSent(el, context.sentBatch([...texts, "Invented message sent while it stood open."]), true);
  assert.equal(panel.classList.contains("open"), false, "a send left the panel standing open");
  assert.equal(panel.classList.contains("motion"), true, "the send cut the panel back without the fold's run");
  assert.deepEqual(clip.style.heights, ["240px", "58px"], "the cut back did not run from where the panel stood");
  assert.equal(blocks(panel).length, 3, "the message went into the panel it cut back");
  assert.equal(context.sentPanels(el).length, 2, "the message has no bubble of its own");
  // the card is told the new bubble took its room, and again once the run on
  // the other has landed
  assert.equal(counts.rooms, rooms + 1, "the card was not told the new bubble took its room");
  landRun(panel);
  assert.ok(counts.rooms >= rooms + 2, "the card was not told once the panel had landed");
  // the two stand in one place (a board too old to say), and with the seat not
  // laid out they become one at once once the run has landed
  assert.equal(context.sentPanels(el).length, 1, "two bubbles standing in one place stayed apart");
  assert.equal(blocks(panel).length, 4);
  // a reading that brings a message sent somewhere else is no arrival: a panel
  // the reader opened stays open
  panel.fire("click", { target: panel });
  landRun(panel);
  context.syncSent(el, context.sentBatch([...texts, "Invented message sent while it stood open.", "Invented from elsewhere."]));
  assert.equal(panel.classList.contains("open"), true, "a reading cut the reader's open panel back");
  assert.equal(panel.classList.contains("motion"), false);
  assert.equal(blocks(panel).length, 5);
  assert.equal(run("SENT_ARRIVE_MS"), 400, "the arrival is not the sheet's --answ-come");
});

// a card whose foot moves with its waiting bubble, as the page's would: the foot's top stands
// higher while the bubble is open, and the card carries the band the page measured
function footCard(context: AnsweredPanelContext, band = 118) {
  const el = fullCard("c1");
  el.box.classList.add("box");
  el.box.style.setProperty("--boxband", band + "px");
  context.syncSent(el, context.sentBatch(LIVE.map(m => m.text)));
  const panel = el.sent!;
  Object.defineProperty(el.pendwrap, "rect", { get: () => ({ top: panel.classList.contains("open") ? 300 : 480, bottom: 700 }) });
  el.replyview.rect = { top: 100, bottom: 600 };
  const clip = layOutLong(panel, FakeResizeObserver.made[0]);
  return { el, panel, clip };
}

test("the band over the answer is held through a run that moves the foot, and written once at the landing", () => {
  // the answer's fade over the foot is drawn by the foot itself for the run (footrun), so the band
  // the answer's mask reads stands where the run found it on every frame, opening and cut back
  const { context } = sandbox();
  const { el, panel, clip } = footCard(context);
  assert.equal(context.sentBand(el, 118), 118, "a panel at rest held the band");
  // opening, 58px to 240px
  panel.fire("click", { target: panel });
  assert.equal(el.box.classList.contains("footrun"), true, "the card does not wear the run");
  assert.equal(el.pendwrap.style.getPropertyValue("--foot-air") !== "", true, "the strip has no air");
  assert.ok(parseFloat(el.replyview.style.getPropertyValue("--foot-cut")) >= 0, "the answer has no cut");
  clip.midRun = 100;
  assert.equal(context.sentBand(el, 160), 118, "the band moved on a frame of the opening");
  clip.midRun = 180;
  assert.equal(context.sentBand(el, 240), 118, "the band moved on a frame of the opening");
  clip.midRun = null;
  landRun(panel);
  assert.equal(el.box.classList.contains("footrun"), false, "the run was not taken off at the landing");
  assert.equal(el.pendwrap.style.getPropertyValue("--foot-air"), "");
  assert.equal(el.replyview.style.getPropertyValue("--foot-cut"), "");
  assert.equal(context.sentBand(el, 300), 300, "the band is not the open panel's once the run has landed");
  // cutting back, 240px to 58px, from a band of 300
  el.box.style.setProperty("--boxband", "300px");
  panel.fire("click", { target: panel });
  assert.equal(el.box.classList.contains("footrun"), true);
  clip.midRun = 120;
  assert.equal(context.sentBand(el, 180), 300, "the band moved on a frame of the cut back");
  clip.midRun = null;
  landRun(panel);
  assert.equal(el.box.classList.contains("footrun"), false);
  assert.equal(context.sentBand(el, 118), 118);
  // and a card with no sent panel is simply measured
  assert.equal(context.sentBand(fullCard("c2"), 77), 77);
});

test("a foot that does not move gets no run, and the band follows the panel as it always did", () => {
  const { context } = sandbox();
  const { el, panel, clip } = footCard(context);
  Object.defineProperty(el.pendwrap, "rect", { get: () => ({ top: 480.4, bottom: 700 }) });
  panel.fire("click", { target: panel });
  assert.equal(el.box.classList.contains("footrun"), false, "a foot that stands still got a run");
  clip.midRun = 100;
  assert.equal(context.sentBand(el, 160), 160, "the band did not follow the opening panel");
  clip.midRun = null;
  landRun(panel);
});

test("the run's air is read before the toggle: a cut back's equals an opening's", () => {
  const { context } = sandbox();
  const { el, panel } = footCard(context);
  const air = () => parseFloat(el.pendwrap.style.getPropertyValue("--foot-air"));
  panel.fire("click", { target: panel });
  const opening = air();
  landRun(panel);
  panel.fire("click", { target: panel });
  const cut = air();
  landRun(panel);
  assert.ok(Math.abs(opening - cut) <= 1, "the air of the cut back is not the opening's: " + opening + " against " + cut);
});

test("a run ends at its landing, on a reversal's landing and when the bubble leaves the page", () => {
  const { context } = sandbox();
  const { el, panel, clip } = footCard(context);
  // turned back halfway: the first run's landing is the newer run's to tell, and only the last landing ends it
  panel.fire("click", { target: panel });
  clip.midRun = 120;
  panel.fire("click", { target: panel });
  landRun(panel);
  assert.equal(el.box.classList.contains("footrun"), false, "the reversal's landing left the card in its run");
  assert.equal(context.sentBand(el, 77), 77);
  // the bubble taken off the page halfway: the next band ends the run
  clip.midRun = null;
  panel.fire("click", { target: panel });
  assert.equal(el.box.classList.contains("footrun"), true);
  panel.classList.remove("motion");
  panel.remove();
  assert.equal(context.sentBand(el, 90), 90, "the band stayed held after the bubble left");
  assert.equal(el.box.classList.contains("footrun"), false, "the card stayed in the run");
  assert.equal(el.pendwrap.style.getPropertyValue("--foot-air"), "");
  assert.equal(el.replyview.style.getPropertyValue("--foot-cut"), "");
});

test("a reader at the end of the answer comes down with a cut back, and one higher up stays", () => {
  const { context } = sandbox();
  const { el, panel, clip } = footCard(context, 300);
  el.replyview.scrollHeight = 1000; el.replyview.clientHeight = 500;
  // open it first so the cut back has a foot that moves
  panel.fire("click", { target: panel });
  landRun(panel);
  el.box.style.setProperty("--boxband", "300px");
  el.replyview.scrollTop = 500;
  panel.fire("click", { target: panel });
  clip.midRun = 150;
  assert.equal(context.sentBand(el, 200), 300);
  assert.equal(el.replyview.scrollTop, 400, "a reader at the end was not brought down with the bubble");
  el.replyview.scrollTop = 120;
  context.sentBand(el, 150);
  assert.equal(el.replyview.scrollTop, 120, "a reader higher up was moved");
  clip.midRun = null;
  landRun(panel);
});

test("a bubble cut back while another bubble's run goes on takes the cut down with it, and a run turned back on its own bubble leaves the cut alone", () => {
  // the first bubble opened and the second cut back a frame later: the second's drop took the foot
  // below the cut the first run had set, and the answer stood cut hard above the strip
  const { context } = sandbox();
  const el = fullCard("c1");
  el.box.classList.add("box");
  // a Read bubble over a Delivered one, each long enough to be cut to its preview
  context.syncSent(el, [...LIVE.map(m => ({ text: m.text, stage: "delivered" })),
    ...LIVE.map(m => ({ text: m.text + " Sent after it.", stage: "sent" }))]);
  const [a, b] = context.sentPanels(el);
  assert.ok(a && b, "two bubbles were not drawn");
  const ca = layOutLong(a, a.answWatch), cb = layOutLong(b, b.answWatch);
  // each bubble opened stands the foot's top 182px higher (240 against 58)
  Object.defineProperty(el.pendwrap, "rect", { get: () => ({
    top: 480 - (a.classList.contains("open") ? 182 : 0) - (b.classList.contains("open") ? 182 : 0), bottom: 700 }) });
  el.replyview.rect = { top: 100, bottom: 600 };
  const cut = () => el.replyview.style.getPropertyValue("--foot-cut");
  b.fire("click", { target: b });
  landRun(b);
  el.box.style.setProperty("--boxband", "300px");
  a.fire("click", { target: a });
  assert.equal(el.box.classList.contains("footrun"), true, "the first bubble's opening made no run");
  assert.equal(cut(), "300px", "the opening's cut is not where its run starts");
  b.fire("click", { target: b });
  assert.equal(cut(), "118px", "the second bubble's cut back left the cut over its drop");
  // the first lands while the second still runs: the card stays in the run until the second lands
  landRun(a);
  assert.equal(el.box.classList.contains("footrun"), true, "the run ended with a bubble still running");
  landRun(b);
  assert.equal(el.box.classList.contains("footrun"), false, "the second bubble's landing left the card in the run");
  assert.equal(cut(), "");
  // one bubble on its own, opened and turned back halfway: its cut stays where the opening set it
  el.box.style.setProperty("--boxband", "300px");
  b.fire("click", { target: b });
  assert.equal(cut(), "300px");
  cb.midRun = 150;
  b.fire("click", { target: b });
  assert.equal(cut(), "300px", "a run turned back on its own bubble moved the cut");
  cb.midRun = null;
  landRun(b);
  assert.equal(el.box.classList.contains("footrun"), false);
  ca.midRun = null;
});

test("a message the phone has not had confirmed carries its state and its badge, and keeps its block as it lands", () => {
  const { context } = sandbox();
  const el = fullCard("c1");
  const confirmed = { text: "Invented confirmed message." };
  const onWay = { text: "Invented message on its way.", op: "op-1" };
  context.syncSent(el, [confirmed, { ...onWay, state: "pending", badge: "ring" }], true);
  const row = el.sent!.querySelector(".answstack")!.children[1];
  assert.equal(row.classList.contains("pending"), true, "the unconfirmed message is not dressed as one");
  assert.equal(row.dataset.op, "op-1", "the message does not name its operation");
  assert.equal(row.dataset.badge, "ring");
  assert.ok(row.querySelector(".answmark")!.querySelector(".tsqring"), "the send still being tried wears no ring");
  assert.equal(textsOf(row.querySelector(".answmark")!).length, 0, "the ring has words on it");
  // the board refuses it: the same block wears the red mark and the cross
  context.syncSent(el, [confirmed, { ...onWay, state: "failed", badge: "fail" }]);
  const same = el.sent!.querySelector(".answstack")!.children[1];
  assert.equal(same, row, "a new state drew the message again");
  assert.equal(row.classList.contains("failed"), true);
  assert.equal(row.classList.contains("pending"), false);
  assert.equal(row.dataset.badge, "fail");
  const mark = row.querySelector(".answmark")!;
  assert.deepEqual(mark.children.map(node => node.dataset.act), ["cross", "retry"], "the mark is not the arrow with a cross");
  assert.equal(mark.querySelector(".tsqring"), null, "the ring stayed under the mark");
  assert.equal(row.querySelectorAll(".answmark").length, 1, "a new badge stood beside the old one");
  assert.equal(textsOf(mark).length, 0, "the mark has words on it");
  // confirmed after all: the block stays, and its badge and dress go
  context.syncSent(el, [confirmed, { text: onWay.text }]);
  assert.equal(el.sent!.querySelector(".answstack")!.children[1], row, "landing drew the message again");
  assert.equal(row.querySelector(".answmark"), null, "a confirmed message kept its badge");
  assert.equal(row.dataset.badge, undefined);
  assert.equal(row.classList.contains("failed"), false);
  assert.equal(row.dataset.op, undefined);
});

// ---- the page turn ------------------------------------------------------------------------
// a card on show with a sent panel standing, laid out the way a browser would
// report it: the card's body, the answer's view under the title, scrolled a
// little, and the seat at the foot
function turningCard(context: AnsweredPanelContext, batch = context.sentBatch(SENT)) {
  const el = fullCard("c1");
  context.syncSent(el, batch, true);
  el.body.rect = { top: 100, bottom: 900 };
  el.replyview.rect = { top: 120, bottom: 900 };
  el.sentwrap.rect = { top: 700, bottom: 790 };
  el.replyview.scrollTop = 35;
  el.reply.dataset.raw = "The invented old answer.";
  el.reply.innerHTML = markdown.render(el.reply.dataset.raw);
  return el;
}
const NEXT = { id: "c1", replyKind: "agent", replyId: "reply-next", answered: SENT.map(text => ({ text })) };

test("a new answer turns the page in one motion: it rides up under the sent messages, and nothing fades in after", () => {
  const { context, run, pending } = sandbox();
  context.boxBand = () => 64;
  const el = turningCard(context);
  const turn = context.turnBegin(el, NEXT);
  assert.equal(turn.mode, "glide", "a new answer under a standing sent panel did not glide");
  // the still picture of the page the reader was on, over the card's column
  // down to the foot of the seat
  const sheet = el.body.querySelector(".turnsheet");
  assert.ok(sheet && sheet.parentNode === el.body, "no still picture was laid over the card");
  assert.equal(sheet.getAttribute("aria-hidden"), "true");
  assert.equal(sheet.style.top, "0px");
  assert.equal(sheet.style.height, "690px", "the picture does not reach down to the foot of the seat");
  const page = sheet.querySelector(".turnpage")!;
  assert.deepEqual(page.children.map(node => node.className), ["replyview", "sentwrap"],
    "the picture is not the answer and the sent panel as they stood");
  const [was, seat] = page.children;
  assert.equal(was.scrollTop, 35, "the picture is not at the reader's scroll");
  assert.equal(was.style.getPropertyValue("--boxband"), "64px", "the picture's foot is not cut where the reader saw it");
  assert.equal(was.style.top, "20px");
  assert.equal(seat.style.top, "600px", "the picture's sent panel is not where the reader saw it");
  assert.equal(seat.querySelector(".answered")!.classList.contains("arrive"), false,
    "the picture's panel would come in all over again");
  assert.equal(el.replyview.scrollTop, 0, "the new page does not open at its head");
  // the page draws the new page under the sheet, the way both pages' passes do:
  // the answer, the sent panel emptied, and its messages as the new answer's panel
  el.reply.dataset.raw = "The invented new answer.";
  el.reply.innerHTML = markdown.render(el.reply.dataset.raw);
  context.syncSent(el, context.sentBatch([]));
  el.answwrap.rect = { top: 120, bottom: 200 };
  context.syncAnswered(el, context.liveAnswered(NEXT));
  assert.deepEqual(blocks(el.answ!).map(b => b.html), SENT.map(text => markdown.render(text)),
    "the sent messages did not become the panel at the head of the new page");
  context.turnGo(el, turn);
  // the new page is pictured too, under the old picture and a glide's length
  // further down: its panel exactly behind the old sent panel, and the new
  // answer already in it, just under
  assert.deepEqual(page.children.map(node => node.className), ["replyview", "replyview", "sentwrap"],
    "the new page is not pictured under the old one");
  const now = page.children[0];
  assert.notEqual(now, was);
  assert.equal(now.style.top, "600px", "the new page's panel does not wait behind the old sent panel");
  assert.equal(now.querySelector(".reply")!.innerHTML, markdown.render("The invented new answer."),
    "the new answer is not in place in the picture that glides");
  const newPanel = now.querySelector(".answered")!;
  assert.equal(newPanel.dataset.mark, undefined, "the new page's panel still says read");
  assert.equal(newPanel.classList.contains("kept"), true, "the new page's panel gave up the room under it");
  // one glide: one transform, up by exactly the distance from the seat to the
  // new page's own panel, carrying the old page out and the new one in
  assert.equal(page.classList.contains("gliding"), true, "the picture does not glide");
  assert.equal(page.style.transform, "translate3d(0, -580px, 0)",
    "the glide does not carry the sent panel onto the new page's own panel");
  assert.equal(el.reply.classList.contains("printing"), false, "the answer is faded in beside the glide");
  assert.equal(pending().at(-1)!.ms, run("TURN_GLIDE_MS") + 80, "no timer stands behind the glide");
  // an end that is not the transform's is not the glide's end
  page.fire("transitionend", { target: page, propertyName: "opacity" });
  assert.equal(sheet.parentNode, el.body, "another transition ended the glide");
  // landed: the pictures go, the new page stands where they stood, and nothing
  // is faded in after
  page.fire("transitionend", { target: page, propertyName: "transform" });
  assert.equal(sheet.parentNode, null, "the picture outlived the glide");
  assert.equal(el.turning, null);
  assert.equal(el.reply.classList.contains("printing"), false, "the answer was faded in after the glide");
  assert.ok(pending().every(t => t.ms !== run("PRINT_MS") + 60), "a print was armed after the glide");
  assert.equal(run("TURN_GLIDE_MS"), 560);
});

test("the new page comes up from its lowered place on the clock the old messages' picture loses its foot on", () => {
  const { context, run } = sandbox();
  context.boxBand = () => 64;
  const el = turningCard(context);
  const turn = context.turnBegin(el, NEXT);
  // the seat's picture stands taller than the new panel (the agent's sign was
  // under the messages), so the new page starts lower by the difference
  const seat = animated(turn.seat!);
  el.reply.dataset.raw = "The invented new answer.";
  el.reply.innerHTML = markdown.render(el.reply.dataset.raw);
  context.syncSent(el, context.sentBatch([]));
  el.answwrap.rect = { top: 120, bottom: 200 };
  context.syncAnswered(el, context.liveAnswered(NEXT));
  // the pictures of the new page are made from its parts: give each copy an
  // animate of its own, which the stand-in nodes do not have
  for (const node of [el.replyview, el.answwrap, el.reply, el.answ].filter(Boolean)) {
    const copy = node!.cloneNode.bind(node);
    node!.cloneNode = deep => animated(copy(deep));
  }
  context.turnGo(el, turn);
  const glide = run("TURN_GLIDE_MS");
  const shrink = seat.animations!.find(one => one.keys.some(key => "height" in key));
  assert.ok(shrink, "the seat's picture does not lose its foot");
  const lowered = [...turn.page!.children].flatMap(node => (node as AnsweredPanelElement).animations || []);
  assert.ok(lowered.length, "the new page's pictures are not lowered");
  for (const one of lowered) {
    assert.equal(one.options.duration, shrink.options.duration, "the new page does not come up as long as the picture loses its foot");
    assert.equal(one.options.delay, shrink.options.delay, "the new page does not start with the picture losing its foot");
    assert.ok(one.options.duration < glide, "the new page still comes up over the whole glide");
  }
  assert.equal(shrink.options.duration, glide * 0.2);
  assert.equal(shrink.options.delay, glide * 0.14);
});

test("a glide that never ends is landed by its timer, and a new page with no panel is only printed", () => {
  const { context, ring } = sandbox();
  const el = turningCard(context);
  const turn = context.turnBegin(el, NEXT);
  el.answwrap.rect = { top: 120, bottom: 200 };
  context.syncAnswered(el, context.liveAnswered(NEXT));
  context.turnGo(el, turn);
  ring();
  assert.equal(el.body.querySelector(".turnsheet"), null, "the timer did not land the glide");
  assert.equal(el.reply.classList.contains("printing"), false, "a glide was followed by a print");
  // a page whose answer was given nothing has no panel to glide to
  const bare = sandbox();
  const other = turningCard(bare.context);
  const next = bare.context.turnBegin(other, { ...NEXT, answered: [] });
  bare.context.syncAnswered(other, bare.context.liveAnswered({ ...NEXT, answered: [] }));
  bare.context.turnGo(other, next);
  assert.equal(other.body.querySelector(".turnsheet"), null, "a page with nowhere to glide to glided");
  assert.equal(other.reply.classList.contains("printing"), true, "a page with nowhere to glide to was not printed");
  // nor has a card with no sent panel standing: its answer is printed in place
  const plain = sandbox();
  const lone = fullCard("c1");
  lone.replyview.rect = { top: 120, bottom: 900 };
  const only = plain.context.turnBegin(lone, NEXT);
  assert.equal(only.mode, "print");
  assert.equal(lone.body.querySelector(".turnsheet"), null);
  plain.context.turnGo(lone, only);
  assert.equal(lone.reply.classList.contains("printing"), true);
});

// a card whose agent took the first message (Read) while two sent after it wait
// unread (Delivered), laid out with the seat at the foot: the read bubble over
// the waiting one, and the seat's empty room between them
const TAKEN = "Invented message the agent took.";
const WAITING = ["Invented message sent after it.", "Invented one more sent after it."];
function waitingCard(context: AnsweredPanelContext, batch: AnsweredPanelSentItem[]) {
  const el = fullCard("c1");
  context.syncSent(el, batch);
  el.body.rect = { top: 100, bottom: 900 };
  el.replyview.rect = { top: 120, bottom: 900 };
  el.sentwrap.rect = { top: 640, bottom: 800 };
  const panels = context.sentPanels(el);
  panels[0].rect = { top: 640, bottom: 700 };
  if (panels[1]) panels[1].rect = { top: 727, bottom: 787 };
  el.reply.dataset.raw = "The invented old answer.";
  el.reply.innerHTML = markdown.render(el.reply.dataset.raw);
  // the answer's clear air over the seat, and the room the seat keeps empty
  // over a bubble that follows another
  const natural = context.getComputedStyle;
  context.getComputedStyle = (node, pseudo) => ({ ...natural(node, pseudo),
    marginBottom: node === el.replyview ? "13.5px" : "0px", marginTop: node === panels[1] ? "9px" : "0px" });
  return el;
}

test("a reply to the first message alone carries only its bubble up, and the bubbles still waiting stand where they stood with nothing gliding drawn over them", () => {
  const { context } = sandbox();
  context.boxBand = () => 64;
  const el = waitingCard(context, [{ text: TAKEN, stage: "delivered" }, ...WAITING.map(text => ({ text, stage: "sent" }))]);
  const [taken, waiting] = context.sentPanels(el);
  assert.deepEqual([...context.sentPanels(el)].map(panel => panel.dataset.mark), ["Read", "Delivered"],
    "the message taken and the two waiting do not stand as a Read bubble over a Delivered one");
  const answer = { ...NEXT, answered: [{ text: TAKEN }] };
  const turn = context.turnBegin(el, answer);
  assert.equal(turn.mode, "glide");
  // the sheet stops at the head of the bubble left standing, and the answer
  // coming in stops on the clear air an answer keeps over the seat at rest, as
  // far as the seat keeps that room empty
  const sheet = el.body.querySelector(".turnsheet")!;
  assert.equal(sheet.style.height, "627px", "the sheet reaches over the bubble still waiting");
  assert.equal(sheet.style.getPropertyValue("--turnair"), "9px", "the answer coming in is not stopped above the waiting bubble");
  // the seat's picture holds the bubble that rises alone, cut at the sheet's foot
  const page = sheet.querySelector(".turnpage")!;
  const seat = page.children.find(node => node.classList.contains("sentwrap"))!;
  const rising = seat.querySelectorAll(".answered.sent");
  assert.equal(rising.length, 1, "a bubble still waiting is pictured to rise");
  assert.deepEqual(rising[0].querySelectorAll(".answmsg").map(row => row.dataset.text), [TAKEN]);
  assert.equal(seat.style.height, "87px", "the seat's picture carries room under the bubble that rises");
  assert.equal(seat.style.overflow, "hidden");
  // the page draws the new page under the sheet: the message taken is the panel
  // at its head, and the bubble still waiting is the same bubble, left in the seat
  el.reply.dataset.raw = "The invented new answer.";
  el.reply.innerHTML = markdown.render(el.reply.dataset.raw);
  context.syncSent(el, WAITING.map(text => ({ text, stage: "sent" })));
  assert.deepEqual([...context.sentPanels(el)], [waiting], "the bubble still waiting was drawn again");
  assert.equal(taken.parentNode, null);
  el.answwrap.rect = { top: 120, bottom: 200 };
  context.syncAnswered(el, context.liveAnswered(answer));
  context.turnGo(el, turn);
  assert.equal(page.style.transform, "translate3d(0, -520px, 0)",
    "the glide does not carry the read bubble onto the new page's own panel");
  // only the bubble that rises lets its word go on the way up
  assert.equal(rising[0].classList.contains("markgone"), true, "the rising bubble kept its Read");
  assert.equal(waiting.classList.contains("markgone"), false, "the waiting bubble's word was faded");
  assert.equal(waiting.dataset.mark, "Delivered");
  assert.equal(waiting.parentNode, el.sentwrap);
});

test("a batch the board could not state, or a bubble holding both a message answered and one waiting, carries the whole seat up as before", () => {
  // the board could not say what the reply was given
  const unknown = sandbox();
  unknown.context.boxBand = () => 64;
  const el = waitingCard(unknown.context, [{ text: TAKEN, stage: "delivered" }, ...WAITING.map(text => ({ text, stage: "sent" }))]);
  unknown.context.turnBegin(el, { ...NEXT, answered: null });
  const sheet = el.body.querySelector(".turnsheet")!;
  assert.equal(sheet.style.height, "700px", "an unknown batch left bubbles standing");
  assert.equal(sheet.style.getPropertyValue("--turnair"), "");
  const seat = sheet.querySelector(".turnpage")!.children.find(node => node.classList.contains("sentwrap"))!;
  assert.equal(seat.querySelectorAll(".answered.sent").length, 2, "the whole seat is not pictured");
  assert.equal(seat.style.height, "160px");
  // one bubble holding the message answered and the two still waiting
  const mixed = sandbox();
  mixed.context.boxBand = () => 64;
  const one = waitingCard(mixed.context, [TAKEN, ...WAITING].map(text => ({ text, stage: "sent" })));
  assert.equal(mixed.context.sentPanels(one).length, 1);
  mixed.context.turnBegin(one, { ...NEXT, answered: [{ text: TAKEN }] });
  assert.equal(one.body.querySelector(".turnsheet")!.style.height, "700px", "a bubble holding both kinds was left standing");
});

test("a sent message standing open when the answer lands is pictured open, where it stands, and closes in the glide; the real one is cut under the sheet, and one part way through a run is cut where it stands", () => {
  const { context } = sandbox();
  context.boxBand = () => 64;
  const el = turningCard(context);
  const sent = el.sent!;
  const clip = layOutLong(sent, FakeResizeObserver.made[0]);
  // the seat as a browser lays it out: its foot stays where it is, and its head
  // is higher by what the open message adds
  el.sentwrap.getBoundingClientRect = () => ({ left: 0, right: 0, width: 0, bottom: 790,
    top: sent.classList.contains("open") ? 560 : 700, height: 790 - (sent.classList.contains("open") ? 560 : 700) });
  // the real lane's fades, as the page's styles give them to a bubble over the typing row
  const natural = context.getComputedStyle;
  context.getComputedStyle = (node, pseudo) => ({ ...natural(node, pseudo),
    maskImage: node === clip ? "linear-gradient(to bottom, rgb(0, 0, 0), rgba(0, 0, 0, 0))" : "none" });
  // opened by a press, the run landed, and scrolled a little in its own lane
  sent.fire("click", { target: sent });
  landRun(sent);
  clip.scrollTop = 33;
  const laneHeight = clip.clientHeight;
  assert.equal(sent.classList.contains("open"), true, "the message did not open");
  assert.equal(sent.classList.contains("motion"), false, "the run was still going");
  const turn = context.turnBegin(el, NEXT);
  assert.equal(turn.mode, "glide");
  // the picture is the message open, in its own lane where the reader left it, and the glide
  // starts from where the open message's head stands, so nothing drops at its first frame
  const page = el.body.querySelector(".turnpage")!;
  const seat = page.children.find(node => node.classList.contains("sentwrap"))!;
  const picture = seat.querySelector(".answered.sent")!;
  assert.equal(picture.classList.contains("open"), true, "the picture of an open message was cut before it was taken");
  const pictured = picture.querySelector(".answclip")!;
  assert.equal(pictured.scrollTop, 33, "the picture's lane is not where the reader left it");
  assert.equal(pictured.style.height, laneHeight + "px", "the picture's lane is not as tall as the reader's");
  assert.equal(pictured.style.overflow, "hidden", "the picture's lane is not held to its height");
  assert.equal(pictured.style.maskImage, "linear-gradient(to bottom, rgb(0, 0, 0), rgba(0, 0, 0, 0))",
    "the picture's lane lost its fades");
  assert.equal(turn.from, 560, "the glide does not start where the open message stood");
  assert.equal(seat.style.height, "230px", "the picture's seat is not as tall as the open message stood");
  // the real message is cut to its preview behind the sheet, as it always was
  assert.equal(sent.classList.contains("open"), false, "the real message stayed open under the sheet");
  assert.equal(clip.scrollTop, 0, "the real message kept its lane scrolled");
  assert.equal(sent.classList.contains("motion"), false);
  assert.equal(el.sentwrap.getBoundingClientRect().top, 700);
  // a message part way through its run is cut where it stands, before anything is pictured
  const mid = sandbox();
  mid.context.boxBand = () => 64;
  const caught = turningCard(mid.context);
  const midClip = layOutLong(caught.sent!, FakeResizeObserver.made[0]);
  caught.sent!.fire("click", { target: caught.sent });
  assert.equal(caught.sent!.classList.contains("motion"), true, "the press did not start a run");
  const midTurn = mid.context.turnBegin(caught, NEXT);
  const caughtPicture = caught.body.querySelector(".turnpage")!.querySelector(".answered.sent")!;
  assert.equal(caught.sent!.classList.contains("open"), false, "a run part way through was not cut");
  assert.equal(caught.sent!.classList.contains("motion"), false, "a run part way through was left going");
  assert.equal(caughtPicture.classList.contains("open"), false, "a run part way through was pictured as it was drawn");
  assert.equal(midClip.scrollTop, 0);
  assert.equal(midTurn.mode, "glide");
  // a message that is not open is left alone: nothing to cut
  const shut = sandbox();
  shut.context.boxBand = () => 64;
  const plain = turningCard(shut.context);
  layOutLong(plain.sent!, FakeResizeObserver.made[0]);
  shut.context.turnBegin(plain, NEXT);
  assert.equal(plain.body.querySelector(".turnpage")!.querySelector(".answered.sent")!.classList.contains("open"), false);
});

test("an open message's picture closes to its preview on the clock its seat loses its foot on, and the new page comes up on its top, never a transform", () => {
  const { context } = sandbox();
  context.boxBand = () => 64;
  const el = turningCard(context);
  const sent = el.sent!;
  const clip = layOutLong(sent, FakeResizeObserver.made[0]);
  // the lane as a browser lays it out: its whole words open, its preview cut
  Object.defineProperty(clip, "clientHeight", { configurable: true, get: () => sent.classList.contains("open") ? 182 : 58 });
  el.sentwrap.getBoundingClientRect = () => ({ left: 0, right: 0, width: 0, bottom: 790,
    top: sent.classList.contains("open") ? 560 : 700, height: 790 - (sent.classList.contains("open") ? 560 : 700) });
  sent.fire("click", { target: sent });
  landRun(sent);
  assert.equal(sent.classList.contains("open"), true, "the message did not open");
  const turn = context.turnBegin(el, NEXT);
  const seat = animated(turn.seat!);
  const lane = animated(seat.querySelector(".answered.sent")!.querySelector(".answclip")!);
  assert.equal(lane.style.height, "182px", "the picture's lane is not as tall as the open message's");
  // the page draws the new page under the sheet, and its pictures can animate
  el.reply.dataset.raw = "The invented new answer.";
  el.reply.innerHTML = markdown.render(el.reply.dataset.raw);
  context.syncSent(el, context.sentBatch([]));
  el.answwrap.rect = { top: 120, bottom: 200 };
  context.syncAnswered(el, context.liveAnswered(NEXT));
  for (const node of [el.replyview, el.answwrap, el.reply, el.answ].filter(Boolean)) {
    const copy = node!.cloneNode.bind(node);
    node!.cloneNode = deep => animated(copy(deep));
  }
  context.turnGo(el, turn);
  const shrink = seat.animations!.find(one => one.keys.some(key => "height" in key))!;
  assert.ok(shrink, "the seat's picture does not lose its foot");
  // the open message comes down to the preview the real one was cut to, as the seat's
  // picture loses its foot, so its own foot rises over its words
  const closes = lane.animations!.find(one => one.keys.some(key => "height" in key));
  assert.ok(closes, "the open message's picture does not close as it rises");
  assert.equal(JSON.stringify(closes.keys), JSON.stringify([{ height: "182px" }, { height: "58px" }]),
    "the open message's picture does not close to its preview");
  assert.deepEqual(closes.options, shrink.options, "the open message's picture does not close on the seat's clock");
  // the new page comes up on the frames the seat's foot moves on, and lands where it was laid
  const fresh = [...turn.page!.children].filter(node => node !== seat && (node as AnsweredPanelElement).animations);
  assert.ok(fresh.length, "the new page's pictures are not lowered");
  for (const node of fresh) for (const one of (node as AnsweredPanelElement).animations!) {
    assert.ok(one.keys.every(key => !("transform" in key) && "top" in key), "the new page comes up on a transform");
    assert.deepEqual(one.options, shrink.options, "the new page does not come up on the seat's clock");
    assert.equal(JSON.stringify(one.keys.at(-1)), JSON.stringify({ top: node.style.top }), "the new page does not land where it was laid");
  }
});

test("a new answer turns the page at once whatever the reader is doing with the card, and the row they type in is left as it stands", () => {
  const busy: [string, (el: AnsweredPanelFullCard, context: AnsweredPanelContext, run: (source: string) => any) => void][] = [
    ["scrolling the answer", el => { el.replyview.scrollTop = 80; el.replyview.fire("scroll"); }],
    ["typing in the row", el => { el.ta.fire("input"); }],
    ["on an older page of the history", (el, context, run) => { run("hist = { id: 'c1', step: 1 }"); }],
    ["picking out words in the answer", (el, context) => { context.picked = el.replyview; }],
    ["with the caret in the answer", (el, context) => { context.document.activeElement = el.reply; }],
  ];
  for (const [what, start] of busy) {
    const { context, run, pending } = sandbox();
    context.ComposeFormat = { focused: ta => ta === context.caret };
    const el = turningCard(context);
    context.caret = el.ta;
    el.ta.value = "Invented words half typed";
    start(el, context, run);
    const turn = context.turnBegin(el, NEXT);
    assert.equal(turn.mode, "glide", `${what}: the new answer did not turn the page at once`);
    assert.ok(el.body.querySelector(".turnsheet"), `${what}: the page the reader was on was not pictured`);
    assert.equal(el.replyview.scrollTop, 0, `${what}: the new page does not open at its head`);
    assert.ok(!pending().some(timer => timer.ms === 500), `${what}: the card still looks again on a clock`);
    landReply(context, el, turn);
    assert.equal(el.ta.value, "Invented words half typed", `${what}: the turn touched the words in the row`);
    assert.equal(context.caret, el.ta, `${what}: the turn took the caret out of the row`);
  }
  // nothing of the hold is left on the shared file or the pages
  for (const [where, text] of [["card-logic.js", LOGIC], ["index.html", DESKTOP], ["m.html", PHONE]])
    for (const name of ["turnHolding", "turnHold", "TURN_HELD", "turnHeld", "noteTyping", "watchReading",
                        "typedAt", "quietScroll", "READ_QUIET_MS", "TYPE_QUIET_MS", "HOLD_LOOK_MS", "liveMeta"])
      assert.ok(!text.includes(name), `${where} still carries the hold's ${name}`);
});

test("a step back to live from an older page shows the live reply's own panel, from the reading the page holds", async () => {
  const { context, run } = sandbox();
  const el = turningCard(context);
  context.els = { c1: el };
  context.selectedId = "c1";
  context.syncAnswered(el, { id: "reply-old", answered: [{ text: "Invented message the old answer was given.", ts: 1 }] });
  context.lastState = { boxes: [NEXT] };
  run(`histCache.c1 = Promise.resolve(Object.assign(["The invented older answer."], { meta: [{ id: "reply-older", answered: [{ text: "Invented message the older answer was given.", ts: 0 }] }] }))`);
  await context.histStep("c1", 1);
  assert.equal(el.answId, "reply-older", "the older page did not show its own panel");
  await context.histStep("c1", -1);
  assert.equal(el.answId, "reply-next", "stepping back to live did not show the live reply's panel");
});

test("a progress note, a card not on show, or a reader who asked for no motion turn nothing", () => {
  const { context } = sandbox();
  const el = turningCard(context);
  assert.equal(context.turnBegin(el, { ...NEXT, replyKind: "note" }), null, "a progress note turned the page");
  el.box.classList.remove("sel");
  assert.equal(context.turnBegin(el, NEXT), null, "a card not on show turned");
  el.box.classList.add("sel");
  context.stillness = true;
  assert.equal(context.turnBegin(el, NEXT), null, "a new answer moved against the setting");
  assert.equal(el.body.querySelector(".turnsheet"), null);
  // and a print is the answer shown at once
  context.printReply(el);
  assert.equal(el.reply.classList.contains("printing"), false, "the answer was printed against the setting");
  // the sent panel opens and cuts back as a plain flip too
  const { context: still } = sandbox();
  still.stillness = true;
  const other = fullCard("c2");
  still.syncSent(other, still.sentBatch(LIVE.map(m => m.text)), true);
  layOutLong(other.sent!, FakeResizeObserver.made[0]);
  other.sent!.fire("click", { target: other.sent });
  assert.equal(other.sent!.classList.contains("open"), true);
  assert.equal(other.sent!.classList.contains("motion"), false, "the sent panel ran against the setting");
});

test("the board's timed refresh waits out a panel's run or a page turn", () => {
  const { context } = sandbox();
  context.moving = [];
  assert.equal(context.cardsMoving(), false);
  context.moving = [".answered.motion"];
  assert.equal(context.cardsMoving(), true, "a panel's run did not hold the refresh");
  context.moving = [".turnsheet"];
  assert.equal(context.cardsMoving(), true, "a page turn did not hold the refresh");
  // the desktop skips a timed tick; the phone puts its timed reading off a moment
  assert.match(DESKTOP, /setInterval\(\(\) => \{ if \(!cardsMoving\(\)\) poll\(true\); \}, 1200\);/);
  assert.ok(!/setInterval\(poll, 1200\)/.test(DESKTOP), "the desktop still refreshes through a run");
  assert.match(PHONE, /if \(cardsMoving\(\)\)\{ schedulePoll\(RUN_WAIT_MS\); return; \}/);
});

// the body of the rule a selector opens, and every @keyframes block by name
function keyframes(css: string, name: string) {
  const at = css.indexOf("@keyframes " + name + "{");
  assert.ok(at >= 0, `no keyframes ${name}`);
  let depth = 0, i = css.indexOf("{", at);
  for (; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) break;
  }
  return css.slice(at, i + 1);
}

test("every new motion is a transform or a fade, and nothing in a run is a mask", () => {
  // the panels' and the turn's own part of the shared sheet
  const from = TOKENS.indexOf("/* ---- the messages the answer was given");
  const to = TOKENS.indexOf(".cardmd .attachment");
  const part = TOKENS.slice(from, to);
  assert.ok(from > 0 && to > from);
  // the two masks in the block are scroll fades on lanes that stand still: the open waiting message's, drawn
  // only while it stands open and is not running, and the waiting messages' seat's top fade, drawn only
  // while its bubbles outgrow the room and it scrolls inside itself (the keyboard up); no run and no turn
  // draws one
  const fades = rule(TOKENS, ".pendwrap .answered.sent.open:not(.motion) .answclip");
  assert.ok(part.includes(fades), "the open bubble's fades are not in the block the run's rules are read in");
  const seatFade = rule(TOKENS, ".pendwrap > .sentwrap.scrolls");
  assert.ok(part.includes(seatFade), "the seat's scroll fade is not in the block the run's rules are read in");
  assert.match(seatFade, /overflow-y:auto/, "the seat's fade is drawn on a seat that does not scroll");
  assert.ok(!/transition|animation/.test(seatFade), "the seat's scroll fade runs");
  assert.ok(!/mask/.test(part.replace(fades, "").replace(seatFade, "").replace(/\/\*[\s\S]*?\*\//g, "")), "a panel or the turn still draws a mask");
  // the panel's one registered property is its grey, so that it can run with the words; the sheet's only
  // other one is the paused ticket's green (--pg, its fade as the work pauses and wakes), outside the block
  assert.deepEqual([...TOKENS.matchAll(/@property (--[a-z-]+)/g)].map(m => m[1]), ["--pg", "--answ-fill"], "a custom property is still run");
  assert.ok(!/@property --pg/.test(part), "the paused ticket's green is registered in the panel's block");
  assert.ok(!/--answ-cut/.test(TOKENS + LOGIC), "the old run dissolve is still there");
  assert.ok(!/blur|filter/.test(part.replace(/\/\*[\s\S]*?\*\//g, "")), "a panel or the turn draws a blur");
  // every transition there: the fold's own height run, carried over as it was,
  // and otherwise strength and transforms alone, but for the bottom margin that
  // is the room for the mark and the panel's grey: a panel cut back is never held
  // down by a margin that grows, its head stays where it is. four of them run the
  // margin: the panel's own two (at rest and in a run) and the seat's two for the
  // bubble the agent's sign stands under and the one the sign has just left, whose
  // room eases with the sign's row
  const transitions = [...part.matchAll(/transition:([^;}]+)/g)].map(m => m[1].trim());
  for (const t of transitions.filter(t => !t.startsWith("none")))
    for (const one of t.split(","))
      assert.ok(/^(height|opacity|transform|margin-bottom|--answ-fill) /.test(one.trim()), `a run moves something other than height, strength or a transform: ${one}`);
  assert.equal(transitions.filter(t => t.startsWith("height")).length, 1, "a new run changes a height");
  assert.equal(transitions.filter(t => /margin-top/.test(t)).length, 0, "a margin holds a panel down while it is cut back");
  assert.equal(transitions.filter(t => /margin-bottom/.test(t)).length, 4, "the room for the mark runs somewhere other than the panel and the seat's bubbles at the agent's sign");
  assert.match(rule(TOKENS, ".answered.motion"),
    /transition:transform var\(--answ-move\) var\(--gentle\),\s*margin-bottom var\(--answ-move\) var\(--gentle\), --answ-fill var\(--answ-move\) var\(--gentle\)/,
    "the panel's run does not carry the room's and the grey's own run on the cut's length and curve");
  assert.ok(!/margin-top/.test(LOGIC.replace(/\/\/[^\n]*/g, "")), "the script still holds a panel down with a margin");
  // the arrival and the print are strength and a transform, and the glide a transform
  for (const name of ["answarrive", "cardprint"]) {
    const block = keyframes(TOKENS, name);
    const props = [...block.matchAll(/([a-z-]+):/g)].map(m => m[1]);
    assert.deepEqual([...new Set(props)].sort(), ["opacity", "transform"], `${name} moves more than strength and a transform`);
  }
  assert.match(rule(TOKENS, ".answered.arrive, .answmsg.arrive"), /animation:answarrive var\(--answ-come\) var\(--sent-ease\)/);
  assert.match(rule(TOKENS, ".turnpage.gliding"), /transition:transform var\(--turn-glide\) var\(--gentle\)/);
  assert.match(rule(TOKENS, ".turnpage"), /will-change:transform/, "the picture is not on a layer of its own");
  // what a run moves is on a layer of its own only while the run is on
  assert.match(part, /\.answered\.motion \.answstack, \.answered\.motion \.answfoot,\n\.replyview:has\(> \.answwrap \.answered\.motion\) > \.reply\{will-change:transform\}/,
    "the moving parts of a run are not handed layers of their own");
  assert.ok(!/\n\.answstack\{[^}]*will-change/.test(part) && !/\n\.answfoot\{[^}]*will-change/.test(part),
    "a layer is held at rest");
  assert.match(DESKTOP, /#magic2 \.mbox:has\(\.answwrap \.answered\.motion\) \.mreply\{will-change:transform\}/);
});

test("a new answer with nothing to glide with prints on the board's ease-out, not the gentle curve", () => {
  assert.match(rule(TOKENS, ".printing > *"), /animation:cardprint var\(--print-move\) cubic-bezier\(\.22,1,\.36,1\) backwards/);
  assert.match(TOKENS, /:root\{--turn-glide:\.56s; --print-move:\.38s; --print-rise:6px\}/);
});

test("an opened waiting message stands as tall as the room under the title, ends on a whole line and wears the board's fades", () => {
  const fades = rule(TOKENS, ".pendwrap .answered.sent.open:not(.motion) .answclip");
  // the sent panel opens as far as the room under the title gives it: in a large card's foot the open bubble gives
  // way inside the seat and its cut is the one lane that scrolls, ending on the stop the script writes. every
  // give-way rule is scoped to the seat (.pendwrap): in the small card's seat, which holds the other waiting bubble
  // too, they shrank the open bubble to a line
  assert.match(rule(TOKENS, ".pendwrap .answered.sent.open .answclip"),
    /min-height:calc\(var\(--answ-line\) \* 2\);\s*max-height:var\(--sent-stop, none\); overflow-y:auto; overscroll-behavior:contain/);
  assert.match(rule(TOKENS, ".pendwrap .answered.sent.open"), /display:flex; flex-direction:column; flex:0 1 auto;\s*min-height:calc\(var\(--answ-pad-y\) \+ var\(--answ-line\) \* 2 \+ var\(--answ-strip\)\)/);
  assert.match(rule(TOKENS, ".pendwrap .answered.sent.open .answfoot"), /flex:none/);
  assert.ok(!TOKENS.includes("\n.answered.sent.open .answclip{"), "an open bubble's lane rule reaches the small card's seat");
  // the board's own ramp, from the two bands the script writes, and never on a run
  assert.match(fades, /rgba\(0,0,0,1\) var\(--upband, 0px\)[\s\S]*rgba\(0,0,0,1\) calc\(100% - var\(--downband, 0px\)\)/);
  assert.equal((fades.match(/mask-image:linear-gradient/g) || []).length, 2, "the fades are not written for both engines");
  // no page keeps the old caps: the stop is the room under the title, and the lane's end is the script's
  const ONBOARDING = readFileSync(path.join(ROOT, "onboarding.html"), "utf8");
  for (const [where, text] of [["card-tokens.css", TOKENS], ["index.html", DESKTOP], ["m.html", PHONE], ["onboarding.html", ONBOARDING]])
    for (const name of ["--sent-cap", "--pend-cap", "--under-bar"])
      assert.ok(!text.includes(name), `${where} still carries ${name}`);
  // each large card's seat may stand as tall as the room under the title, less the white the panel over the answer
  // stands under it, and the seat's other parts keep their size
  const capped = /max-height:calc\(100% - var\(--titleair\) - var\(--first-gap-panel, 0px\)\)/;
  for (const [where, text, seat] of [["the desktop", DESKTOP, "  body.focus .box.sel .pendwrap"],
      ["the phone", PHONE, "  .pendwrap"], ["onboarding", ONBOARDING, "  body.focus .box.sel .pendwrap"]]) {
    assert.match(rule(text, seat), capped, `${where} does not cap the seat at the room under the title`);
    assert.match(text, /\.sentwrap\{\s*display:flex; flex-direction:column; flex:0 1 auto; min-height:0;/, `${where} keeps the waiting list from giving way`);
    assert.match(text, /\.sentwrap > :not\(\.open\)\{flex:none\}/, `${where} lets a bubble that is not open give way`);
    assert.match(text, /\.pendwrap > :not\(\.sentwrap\)\{flex:none\}/, `${where} lets the bar or the row give way`);
  }
  // the seat reads the three measures of the white under the title (--answ-tag, --first-gap, --first-gap-panel) that the
  // answer's scroller reads, so the cap above leaves the white the panel over the answer stands under the title
  assert.match(TOKENS, /\n\.replyview, \.pendwrap\{\s*--answ-tag:calc\(17 \* var\(--u\)\);\s*--first-gap:[^;]+;\s*--first-gap-panel:/,
    "the card's foot does not read the white under the title");
  // the small card's two seats wear the same ramp only while a panel stands open and not running
  assert.match(rule(DESKTOP, "  #magic2 :is(.answwrap, .sentwrap):has(.answered.open):not(:has(.answered.motion))"), /mask-image:linear-gradient/);
  assert.match(DESKTOP, /armLaneBands\(answwrap\);\s*armLaneBands\(sentwrap\);/, "the small card's seats are not armed for their fades");
  // the script writes the stop and the bands, and not on a run
  assert.match(LOGIC, /function sentStop\(panel\)\{[\s\S]*?panel\.classList\.contains\("motion"\)\) return;[\s\S]*?setProperty\("--sent-stop"/);
  assert.match(LOGIC, /if \(open\) sentStop\(panel\);/, "an opening bubble is not given its stop before the run is measured");
});

test("both pages seat the sent panel at the foot and hand the turn a pass that draws nothing first", () => {
  const retired = ["growPend", "foldStrip", "foldWants", "risePend", "dropPend", "syncPend", "pendRow",
    "stampRcpts", "stampRun", "pendBottom", "foldPend", "foldBox", "wirePend", "padPair", "pendTimes",
    "pendRoomChanged", "drawLocalRows", "opRows", "pendlist", "pendslide", "pendstamp", "mpend", "--bubble-tail"];
  for (const [where, text] of [["card-logic.js", LOGIC], ["card-tokens.css", TOKENS], ["index.html", DESKTOP], ["m.html", PHONE]])
    for (const name of retired)
      assert.ok(!text.includes(name), `${where} still carries the old sent box's ${name}`);
  // the file tray sits between the sent panel and the row, on both pages
  assert.ok(!DESKTOP.includes("composebox"), "the desktop's tray and row are held in a box of their own");
  for (const [where, text, foot] of [["the desktop", DESKTOP, "meta, sentwrap, tray, bottombar"],
    ["the phone", PHONE, "meta, sentwrap, tray, bottombar"]]) {
    assert.match(text, /const sentwrap = h\("div", "sentwrap"\);/, `${where} builds no seat for the sent panel`);
    assert.ok(text.includes(`pendwrap.append(${foot});`), `${where} does not seat it over the row`);
    // the turn is asked before anything of the new answer is drawn, and handed
    // the new page once both panels have been drawn
    const ask = text.indexOf("const turn = el.reply.dataset.raw !== rawReply ? turnBegin(el, b) : null;");
    const swap = text.indexOf("replyDraw(el, b, rawReply);", ask);
    const sent = text.search(/syncSent(Phone)?\(el, /);
    const answered = text.indexOf("syncAnswered(el, liveAnswered(b))");
    const go = text.indexOf("turnGo(el, turn);");
    assert.ok(ask > 0 && ask < swap && swap < go && sent < go && answered < go,
      `${where} does not lay the picture first and glide once the new page is drawn`);
    // a new answer takes an older page of the history back to the live one
    assert.match(text, /if \(!waits && el\.reply\.dataset\.raw !== rawReply\)\{\s*el\.reply\.dataset\.raw = rawReply;[\s\S]{0,120}if \(hist && hist\.id === b\.id\) histExit\(b\.id\);/,
      `${where} does not show a new answer over an older page`);
    // and one that waits for a merge leaves both panels as they stand, and is drawn again once it ends
    assert.match(text, /const waits = turn === TURN_WAIT;/, `${where} does not let a new answer wait for a merge`);
    assert.match(text, /if \(!waits && !\(hist && hist\.id === b\.id\)\) syncAnswered\(el, liveAnswered\(b\)\);/);
    assert.match(text, /turnAgain = /, `${where} cannot show an answer that waited for a merge`);
    // (the Mac board reads the band in its stage's pixels, which the phone does not
    // scale, and adds the white it leaves over a waiting message)
    assert.match(text, /sentBand\(el, boxBand\(el\.replyview, el\.pendwrap(, 0, stageScale \|\| 1)?\)( \+ waitAir\(el\))?\)/, `${where} does not hold the band for a run`);
  }
  // the sends: both pages draw the message faded as an arrival when it is sent,
  // and the desktop saves it as sent once the board has answered
  // (a send that waited for its last words has its bubble from the press and fills it, so the launch is
  // the bubble's own or a new one, and the route names a card that stays where it was put)
  assert.match(DESKTOP, /const route = "\/send\?box=" \+ encodeURIComponent\(id\) \+ \(dictated \? "&via=dictation" \+ sentFromQuery\(from\) : ""\) \+ \(stays \? "&stay=1" : ""\);/);
  assert.match(DESKTOP, /const sentItem = stood && late\.item \? late\.item : sentLaunch\(el, text, route, dictated, \{ viaFrom: from \}\);/);
  assert.match(DESKTOP, /sentLanded\(el, sentItem\);/);
  assert.match(DESKTOP, /sentFailed\(el, sentItem, result === "refused"\);/);
  assert.match(DESKTOP, /const sentItem = stood && late\.item \? late\.item : sentLaunch\(own, text, route, dictated, \{ viaFrom: from \}\);/);
  assert.match(DESKTOP, /sentLanded\(own, sentItem\);/);
  assert.match(LOGIC, /el\.sentItems = \[\.\.\.el\.sentItems, item\];[\s\S]{0,200}syncSent\(el, el\.sentItems, true\);/);
  assert.match(PHONE, /drawSent\(el, id, true\);/);
  assert.match(LOGIC, /panel\.addEventListener\("click", e => sentBadgePress\(el, e\)\);/,
    "the press on a badge is not heard on the shared panel");
});

test("the turn keeps to the composer the reader is in, and to a board that is covered", () => {
  const { context } = sandbox();
  // the reader typing in the card's composer: the page turns at once, and the
  // caret and the words stay in the composer
  const typing = element("textarea");
  context.ComposeFormat = { focused: ta => ta === context.caret };
  context.caret = typing;
  typing.value = "Invented words being typed";
  const el = turningCard(context);
  el.ta = typing;
  // with the seat standing at the card's floor, the picture reaches down to the
  // seat's foot wherever the seat stands
  el.sentwrap.rect = { top: 780, bottom: 900 };
  const turn = context.turnBegin(el, NEXT);
  assert.equal(turn.mode, "glide", "typing in the composer held the answer back");
  assert.equal(el.body.querySelector(".turnsheet")!.style.height, "800px", "the picture does not reach the seat at the floor");
  assert.equal(context.caret, typing, "the turn took the caret out of the composer");
  assert.equal(typing.value, "Invented words being typed", "the turn touched the words in the composer");
  // a board the page has covered, as the desktop's home page covers its stage,
  // is not on show: the answer swaps as it always did
  const covered = sandbox();
  const hidden = turningCard(covered.context);
  const see = covered.context.getComputedStyle;
  covered.context.getComputedStyle = (node, pseudo) => node === hidden.box
    ? { ...see(node, pseudo), visibility: "hidden" } : see(node, pseudo);
  assert.equal(covered.context.turnBegin(hidden, NEXT), null, "a covered card turned");
  assert.equal(hidden.body.querySelector(".turnsheet"), null);
  // the pages: a reply landing on the card in use is read on every pass of a card
  for (const [where, text, rule] of [["the desktop", DESKTOP, "readOnArrival(el, b, b.id === selectedId && !browsing);"],
      ["the phone", PHONE, "readOnArrival(el, b, b.id === selectedId && !browsing && !drawerOpen());"]]) {
    const ask = text.indexOf("const turn = el.reply.dataset.raw !== rawReply ? turnBegin(el, b) : null;");
    const read = text.indexOf(rule, ask);
    const go = text.indexOf("turnGo(el, turn);", ask);
    assert.ok(ask > 0 && read > ask && read < go, `${where} does not ask the read rule on every pass of a card`);
  }
});

// ---- the delivery marks ------------------------------------------------------------------
const stagesOf: (panel: AnsweredPanelElement) => boolean[] = panel => panel.querySelector(".answstack")!.children.map(node => node.classList.contains("undelivered"));

test("the sent panel reads the board's own record: faded until the board has it, then Delivered, then Read", () => {
  const { context, counts } = sandbox();
  const el = fullCard("c1");
  el.sentRoom = context.roomSpy;
  // not yet saved by the board: the panel and the words faded, and no word
  context.syncSent(el, [{ text: "Invented one.", stage: "local" }], true);
  const panel = el.sent!;
  assert.equal(panel.classList.contains("undelivered"), true, "a message the board has not saved is not faded");
  assert.deepEqual(stagesOf(panel), [true]);
  assert.equal(panel.dataset.tag, undefined, "a message the board has not saved carries a mark");
  assert.equal(panel.querySelector(".answmark"), null, "a message still on its way carries a mark");
  assert.equal(panel.getAttribute("aria-label"), "your messages waiting for a reply");
  // the board saved it: full ink, and Delivered under the panel. a message sent
  // after it, from somewhere else, that the board has not saved stands faded in
  // a bubble of its own, since the two stand in different places
  const first = panel.querySelector(".answmsg");
  const rooms = counts.rooms;
  context.syncSent(el, [{ text: "Invented one.", stage: "sent" }, { text: "Invented two.", stage: "local" }]);
  assert.equal(panel.querySelector(".answmsg"), first, "a change of stage drew the message again");
  assert.equal(panel.classList.contains("undelivered"), false, "the panel stayed faded with a message saved");
  assert.deepEqual(stagesOf(panel), [false]);
  assert.equal(panel.dataset.tag, "Delivered");
  assert.equal(panel.getAttribute("aria-label"), "your messages waiting for a reply, delivered");
  const later = context.sentPanels(el)[1];
  assert.ok(later && later !== panel, "a message standing somewhere else joined the Delivered bubble");
  assert.deepEqual(stagesOf(later), [true], "the message not yet saved is not faded on its own");
  assert.equal(later.dataset.tag, undefined, "a message not yet saved carries a word");
  assert.ok(counts.rooms > rooms, "the card was not told the mark took its room");
  // an agent picked it up, its listener confirmed the claim: Read, at full ink
  context.syncSent(el, [{ text: "Invented one.", stage: "delivered" }]);
  assert.equal(panel.dataset.tag, "Read", "a message an agent picked up was not called read");
  assert.deepEqual(stagesOf(panel), [false]);
  assert.equal(panel.getAttribute("aria-label"), "your messages waiting for a reply, read");
  assert.equal(context.sentPanels(el).length, 1, "the bubble whose message went stayed");
  // each bubble names where its newest message stands: Read over Delivered
  // stays two bubbles, each with its own word
  context.syncSent(el, [{ text: "Invented one.", stage: "read" }, { text: "Invented two.", stage: "sent" }]);
  const [readOne, savedTwo] = context.sentPanels(el);
  assert.equal(readOne.dataset.tag, "Read", "the earlier message lost its Read");
  assert.equal(savedTwo && savedTwo.dataset.tag, "Delivered", "a later message only saved was called read");
  // once both are read they are one bubble saying Read
  context.syncSent(el, [{ text: "Invented one.", stage: "read" }, { text: "Invented two.", stage: "delivered" }]);
  assert.equal(context.sentPanels(el).length, 1, "two bubbles both read stayed apart");
  assert.equal(el.sent, panel);
  assert.equal(panel.dataset.tag, "Read");
  context.syncSent(el, [{ text: "Invented one.", stage: "read" }, { text: "Invented two.", stage: "read" }]);
  assert.equal(panel.dataset.tag, "Read");
  // the phone's own message, not yet on the board: faded, with nothing in its
  // row while it is on its way, and with the ring only when it is being tried again
  const phone = fullCard("c2");
  context.syncSent(phone, [{ text: "Invented from the phone.", stage: "local", state: "pending", op: "op-1" }], true);
  assert.equal(phone.sent!.classList.contains("undelivered"), true);
  const row = phone.sent!.querySelector(".answmsg")!;
  assert.equal(row.classList.contains("pending"), true);
  assert.equal(row.querySelector(".answmark"), null, "a send on its way wears a badge");
  context.syncSent(phone, [{ text: "Invented from the phone.", stage: "local", state: "pending", badge: "ring", op: "op-1" }]);
  assert.ok(phone.sent!.querySelector(".tsqring"), "a send being tried again wears no ring");
  assert.equal(textsOf(phone.sent!.querySelector(".answmark")!).length, 0, "the ring has words on it");
  assert.equal(phone.sent!.classList.contains("undelivered"), true);
  // a board too old to say leaves the panel as it always was
  const old = fullCard("c3");
  context.syncSent(old, context.sentBatch(["Invented unmarked."]));
  assert.equal(old.sent!.classList.contains("undelivered"), false);
  assert.equal(old.sent!.dataset.tag, undefined);
  // the panel over an answer carries no word: the answer under it is all there
  // is to say. the room a word would stand in is kept
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  assert.equal(el.answ!.dataset.tag, undefined, "the panel over an answer is recorded with a word");
  assert.equal(el.answ!.dataset.mark, undefined, "the panel over an answer is drawn with a word");
  assert.equal(el.answ!.classList.contains("kept"), true, "the panel over an answer gave up the room under it");
});

// the mark's own motion: the record (data-tag), the word on show (data-mark), and
// the two classes the sheet draws the run by
const markOf: (panel: AnsweredPanelElement) => [string | undefined, string | undefined, boolean, boolean] = panel => [panel.dataset.tag, panel.dataset.mark, panel.classList.contains("markin"), panel.classList.contains("markout")];

test("a mark comes in on a panel that is standing without changing its reserved room", () => {
  const { context, counts, run, pending, ringFor } = sandbox();
  const el = fullCard("c1");
  el.sentRoom = context.roomSpy;
  context.syncSent(el, [{ text: "Invented one.", stage: "local" }], true);
  const panel = el.sent!;
  panel.isConnected = true;
  assert.deepEqual(markOf(panel), [undefined, undefined, false, false]);
  assert.equal(run("MARK_IN_MS"), 400, "the mark does not come in over the send's run");
  assert.equal(run("MARK_OUT_MS"), 200, "the mark does not go out over half of it");
  // saved by the board: the word is on show and comes in at once, over the run
  context.syncSent(el, [{ text: "Invented one.", stage: "sent" }]);
  assert.deepEqual(markOf(panel), ["Delivered", "Delivered", true, false], "the mark did not come in");
  assert.ok(pending().some(t => t.ms === 420), "no clock ends the mark's run");
  // The reserved room stays constant when the mark finishes painting.
  const rooms = counts.rooms;
  ringFor(420);
  assert.equal(panel.classList.contains("markin"), false, "the mark's dress outlived its run");
  assert.equal(counts.rooms, rooms, "a receipt changed the reserved room");
  // the same word again does nothing
  const runs = () => pending().filter(t => t.ms === 200 || t.ms === 420).length;
  const armed = runs();
  context.syncSent(el, [{ text: "Invented one.", stage: "sent" }, { text: "Invented two.", stage: "local" }]);
  assert.deepEqual(markOf(panel), ["Delivered", "Delivered", false, false], "the same word ran again");
  assert.equal(runs(), armed, "the same word armed a run");
});

test("a mark giving way to the next goes out, is swapped while it is not seen, and comes in: two words are never on show", () => {
  const { context, counts, pending, ringFor } = sandbox();
  const el = fullCard("c1");
  el.sentRoom = context.roomSpy;
  // a panel drawn already marked shows its word at once and runs nothing
  context.syncSent(el, [{ text: "Invented one.", stage: "sent" }], true);
  const panel = el.sent!;
  panel.isConnected = true;
  assert.deepEqual(markOf(panel), ["Delivered", "Delivered", false, false], "a panel drawn marked ran a mark in");
  assert.ok(!pending().some(t => t.ms === 200 || t.ms === 420), "a panel drawn marked armed a run");
  // an agent picked it up: the record says Read at once, and the word on show is
  // still the old one while it fades out
  context.syncSent(el, [{ text: "Invented one.", stage: "delivered" }]);
  assert.deepEqual(markOf(panel), ["Read", "Delivered", false, true], "the old word was not faded out first");
  const rooms = counts.rooms;
  ringFor(200);
  assert.deepEqual(markOf(panel), ["Read", "Read", true, false], "the new word did not come in when the old had gone");
  ringFor(420);
  assert.deepEqual(markOf(panel), ["Read", "Read", false, false]);
  assert.equal(counts.rooms, rooms, "a word for a word moved the room");
  // A word that goes with none after it fades out, keeping its reserved room.
  context.syncSent(el, [{ text: "Invented one.", stage: "local" }]);
  assert.deepEqual(markOf(panel), [undefined, "Read", false, true]);
  const closing = counts.rooms;
  ringFor(200);
  assert.deepEqual(markOf(panel), [undefined, undefined, false, false], "a word with nothing after it was left on show");
  ringFor(420);
  assert.equal(counts.rooms, closing, "removing the mark changed the reserved room");
});

test("a change that lands while a mark is going out is not started again, and the last word is the one that lands", () => {
  const { context, pending, ringFor } = sandbox();
  const el = fullCard("c1");
  context.syncSent(el, [{ text: "Invented one.", stage: "sent" }], true);
  const panel = el.sent;
  context.syncSent(el, [{ text: "Invented one.", stage: "delivered" }]);
  assert.equal(pending().filter(t => t.ms === 200).length, 1);
  // the record moves again before the swap: no second run is armed, and the word
  // that lands is the record's when the swap is made
  context.syncSent(el, [{ text: "Invented one.", stage: "local" }]);
  assert.equal(pending().filter(t => t.ms === 200).length, 1, "a second fade out was armed");
  assert.deepEqual(markOf(panel!), [undefined, "Delivered", false, true]);
  ringFor(200);
  assert.deepEqual(markOf(panel!), [undefined, undefined, false, false], "an old target was swapped in");
  // a word still coming in when the next change has swapped it again: the clock
  // of the run before leaves the dress of the run that is on
  const { context: again, pending: waiting, ringFor: letGo } = sandbox();
  const two = fullCard("c1");
  again.syncSent(two, [{ text: "Invented one.", stage: "sent" }], true);
  again.syncSent(two, [{ text: "Invented one.", stage: "delivered" }]);
  letGo(200);
  again.syncSent(two, [{ text: "Invented one.", stage: "sent" }]);
  letGo(200);
  const clocks = waiting().filter(t => t.ms === 420);
  assert.equal(clocks.length, 2, "each run has its own clock");
  clocks[0].fn();
  assert.equal(two.sent!.classList.contains("markin"), true, "an older run's clock took the newer run's dress off");
  clocks[1].fn();
  assert.equal(two.sent!.classList.contains("markin"), false);
});

test("a reader who asked for no motion, or a panel that was not standing, is given the word at once", () => {
  const { context, pending } = sandbox();
  context.stillness = true;
  const el = fullCard("c1");
  context.syncSent(el, [{ text: "Invented one.", stage: "local" }], true);
  context.syncSent(el, [{ text: "Invented one.", stage: "sent" }]);
  assert.deepEqual(markOf(el.sent!), ["Delivered", "Delivered", false, false], "the mark ran against the setting");
  context.syncSent(el, [{ text: "Invented one.", stage: "delivered" }]);
  assert.deepEqual(markOf(el.sent!), ["Read", "Read", false, false], "the mark was swapped with a run against the setting");
  context.syncSent(el, [{ text: "Invented one.", stage: "local" }]);
  assert.deepEqual(markOf(el.sent!), [undefined, undefined, false, false]);
  assert.ok(!pending().some(t => t.ms === 200 || t.ms === 420), "a clock stands behind a mark that did not run");
  // the panel over an answer is drawn with no word, and a page that draws it again keeps it so
  const { context: live } = sandbox();
  const card = fullCard("c2");
  live.syncAnswered(card, live.liveAnswered(liveBox()));
  assert.deepEqual(markOf(card.answ!), [undefined, undefined, false, false], "the panel over an answer ran a word in");
  live.syncAnswered(card, live.liveAnswered(liveBox()));
  assert.deepEqual(markOf(card.answ!), [undefined, undefined, false, false]);
  // and the timed refresh waits out a mark's run as it does a panel's
  live.moving = [".answered.markin"];
  assert.equal(live.cardsMoving(), true, "a mark coming in did not hold the refresh");
  live.moving = [".answered.markout"];
  assert.equal(live.cardsMoving(), true, "a mark going out did not hold the refresh");
  live.moving = [".answered.markgone"];
  assert.equal(live.cardsMoving(), true, "a mark fading away did not hold the refresh");
});

// the reply lands under a sent panel and the card turns its page: the draw of
// the new page the way both pages' passes make it, then the glide
function landReply(context: AnsweredPanelContext, el: AnsweredPanelFullCard, turn: unknown) {
  el.reply.dataset.raw = "The invented new answer.";
  el.reply.innerHTML = markdown.render(el.reply.dataset.raw);
  context.syncSent(el, context.sentBatch([]));
  el.answwrap.rect = { top: 120, bottom: 200 };
  context.syncAnswered(el, context.liveAnswered(NEXT));
  context.turnGo(el, turn);
}

test("the page turn fades the sent panel's word out on the way up and keeps its room, and the panel that takes its place carries no word", () => {
  const { context, pending, run, ringFor } = sandbox();
  const read = SENT.map(text => ({ text, stage: "delivered" }));
  const el = turningCard(context, read);
  ringFor(run("SENT_ARRIVE_MS") + 60);
  assert.deepEqual(markOf(el.sent!), ["Read", "Read", false, false], "the panel did not stand with its Read");
  const turn = context.turnBegin(el, NEXT);
  const page = el.body.querySelector(".turnpage")!;
  const old = page.querySelector(".answered.sent")!;
  assert.equal(old.dataset.mark, "Read", "the picture of the panel lost its Read before the reply was drawn");
  landReply(context, el, turn);
  // the picture's word is going: its record is cleared, the sheet fades the
  // word out, and the room under the panel is kept so nothing under it moves
  assert.deepEqual(markOf(old), [undefined, "Read", false, false], "the old panel's word was not let go");
  assert.equal(old.classList.contains("markgone"), true, "the old panel's word does not fade out");
  assert.equal(old.classList.contains("kept"), true, "the old panel gave up the room under it");
  assert.equal(old.classList.contains("markout") || old.classList.contains("markin"), false, "the word swapped instead of fading");
  assert.ok(!pending().some(t => t.ms === 200 || t.ms === 420), "the fade ran as a swap, with the swap's clocks");
  // the new page's panel stands behind it with no word, in the same room
  const fresh = page.children[0].querySelector(".answered")!;
  assert.equal(fresh.dataset.mark, undefined, "the new page's panel carries a word");
  assert.equal(fresh.classList.contains("kept"), true, "the new page's panel gave up the room under it");
  assert.equal(fresh.classList.contains("markgone"), false);
  // the panel that stays is the card's own: no word, never faded
  assert.deepEqual(markOf(el.answ!), [undefined, undefined, false, false]);
  assert.equal(el.answ!.classList.contains("markgone"), false);
  assert.equal(el.answ!.classList.contains("kept"), true);
  // a panel caught in the middle of Delivered turning to Read is pictured still,
  // as the word on show, and that word is the one that fades
  const mid = sandbox();
  const caught = turningCard(mid.context, SENT.map(text => ({ text, stage: "sent" })));
  mid.ringFor(mid.run("SENT_ARRIVE_MS") + 60);
  mid.context.syncSent(caught, SENT.map(text => ({ text, stage: "delivered" })));
  assert.equal(caught.sent!.classList.contains("markout"), true);
  const midTurn = mid.context.turnBegin(caught, NEXT);
  const picked = caught.body.querySelector(".turnpage")!.querySelector(".answered.sent")!;
  assert.equal(picked.classList.contains("markout") || picked.classList.contains("markin"), false,
    "the picture of the panel carried a mark's motion in");
  assert.equal(picked.dataset.mark, "Delivered");
  landReply(mid.context, caught, midTurn);
  assert.deepEqual(markOf(picked), [undefined, "Delivered", false, false], "the word on show did not fade");
  assert.equal(picked.classList.contains("markgone"), true);
  // one that was still faded when the reply landed takes its full ink up with it,
  // and has no word to fade
  const other = sandbox();
  const faded = turningCard(other.context, SENT.map(text => ({ text, stage: "local" })));
  const held = other.context.turnBegin(faded, NEXT);
  const picture = faded.body.querySelector(".turnpage")!.querySelector(".answered.sent")!;
  assert.equal(picture.classList.contains("undelivered"), true);
  assert.equal(picture.querySelectorAll(".undelivered").length > 1, true, "the picture's messages were not faded");
  landReply(other.context, faded, held);
  assert.equal(picture.querySelectorAll(".undelivered").length, 0, "the picture stayed faded on its way to the new page");
  assert.deepEqual(markOf(picture), [undefined, undefined, false, false], "a word was made for a panel that had none");
  assert.equal(picture.classList.contains("markgone"), false, "a panel with no word was told to fade one");
  assert.equal(picture.classList.contains("kept"), true);
});

test("a panel drawn with its reply already there shows no Read, and a message sent after the newest reply keeps its marks until a reply comes after it", () => {
  const { context, pending } = sandbox();
  // a reload, a card opened, a card scrolled to: the reply is there when the panel is built
  const el = fullCard("c1");
  context.syncAnswered(el, context.liveAnswered(liveBox()));
  assert.deepEqual(markOf(el.answ!), [undefined, undefined, false, false], "a panel drawn with its reply says read");
  assert.equal(el.answ!.classList.contains("markgone"), false, "a panel drawn with its reply fades a word");
  assert.equal(el.answ!.classList.contains("kept"), true);
  assert.ok(!pending().some(t => t.ms === 200 || t.ms === 420), "a clock stands behind a word that was never drawn");
  // a message sent after that reply: Delivered, then Read, as ever, under its own panel
  context.syncSent(el, [{ text: "Invented later message.", stage: "sent" }], true);
  assert.deepEqual(markOf(el.sent!), ["Delivered", "Delivered", false, false], "a message after the reply lost Delivered");
  context.syncSent(el, [{ text: "Invented later message.", stage: "delivered" }]);
  assert.equal(el.sent!.dataset.tag, "Read", "a message after the reply lost Read");
  assert.equal(el.sent!.classList.contains("markgone"), false, "the older reply took the later message's Read away");
  assert.deepEqual(markOf(el.answ!), [undefined, undefined, false, false], "the panel over the reply took a word from the later message");
  // the history stepper's older page is a page drawn with its reply too
  const old = fullCard("c2");
  context.syncAnswered(old, { id: "reply-old", answered: [{ text: "Invented older message." }] });
  assert.equal(old.answ!.dataset.mark, undefined, "an older page says read");
});

test("both pages draw the marks from the shared files alone, and the sheet runs their entrance on the send's curve and length", () => {
  assert.ok(!/data-mark|data-tag|markin|markout|markgone/.test(DESKTOP + PHONE), "a page draws a mark of its own");
  assert.match(TOKENS, /@property --answ-fill\{syntax:"<color>"; inherits:true; initial-value:transparent\}/,
    "the panel's grey cannot run without being a colour");
  assert.ok(rules(TOKENS, ".answered").some(one => /transition:margin-bottom var\(--answ-move\) var\(--gentle\), --answ-fill var\(--answ-move\) var\(--gentle\)/.test(one)),
    "the room and the grey do not run on the fold's length and curve");
  assert.match(rule(TOKENS, ".answered.motion"), /margin-bottom var\(--answ-move\) var\(--gentle\),\s*--answ-fill var\(--answ-move\) var\(--gentle\)/,
    "a run in progress dropped the room's and the grey's own run");
  const props = [...keyframes(TOKENS, "markin").matchAll(/([a-z-]+):/g)].map(m => m[1]);
  assert.deepEqual([...new Set(props)].sort(), ["opacity", "transform"], "the mark comes in on more than strength and a transform");
  assert.match(rule(TOKENS, ".answered.markin::after"), /animation:markin var\(--answ-come\) var\(--sent-ease\) backwards/);
  assert.match(rule(TOKENS, ".answered.markout::after"), /opacity:0; transition:opacity calc\(var\(--answ-come\) \/ 2\) var\(--sent-ease\)/);
  assert.match(TOKENS, /--answ-come:\.4s/, "the send's run is not the length the mark's clocks are set for");
  // the word that goes when the reply lands: about 0.4s, strength only, on the
  // card's curve, with the room under the panel kept at the length the word's was
  assert.match(TOKENS, /--answ-gone:\.4s/, "the word does not fade out over about 0.4s");
  const gone = rule(TOKENS, ".answered.markgone::after");
  assert.match(gone, /opacity:0; transition:opacity var\(--answ-gone\) var\(--gentle\)/);
  assert.ok(!/transform|margin|height|animation/.test(gone), "the word's fade moves more than its strength");
  assert.match(rule(TOKENS, ".answered[data-mark], .answered.kept"), /margin-bottom:var\(--answ-tag\)/,
    "the room a word stood in is not kept once it is gone");
  assert.ok(!/accent|purple|color/.test(gone), "the fade changes the word's colour");
});

test("the panel's list is the board's reading: a note's messages first, read, then the queue where it stands", () => {
  const { context } = sandbox();
  const list = context.sentFrom({ notedTexts: ["Invented noted."], pendingTexts: ["Invented queued.", "Invented later."],
    pendingStates: ["delivered", "sent"] });
  assert.deepEqual(JSON.parse(JSON.stringify(list)), [
    { text: "Invented noted.", stage: "read" },
    { text: "Invented queued.", stage: "delivered" },
    { text: "Invented later.", stage: "sent" },
  ]);
  // an older board with no record leaves every stage blank
  assert.deepEqual(JSON.parse(JSON.stringify(context.sentFrom({ pendingTexts: ["Invented bare."] }))),
    [{ text: "Invented bare.", stage: "" }]);
  // what a turn that posted nothing read keeps what its bubble wore while it was queued: the microphone and
  // where the dictation begins, the robot of an agent's message, the cards it names
  const refs = { "Invented card": "m9" };
  assert.deepEqual(JSON.parse(JSON.stringify(context.sentFrom({ notedTexts: ["Invented spoken.", "Invented by agent."],
    noted: [{ text: "Invented spoken.", ts: 1, via: "dictation", viaFrom: 0, refs },
            { text: "Invented by agent.", ts: 2, by: "agent", agent: "invented-agent", agentShown: "Invented" }],
    pendingTexts: [] }))), [
    { text: "Invented spoken.", stage: "read", via: "dictation", viaFrom: 0, refs },
    { text: "Invented by agent.", stage: "read", by: "agent" },
  ]);
  // the pages draw from it on every reading, and a send lands as sent
  assert.match(DESKTOP, /el\.sentItems = sentFrom\(b\);\s*syncSent\(el, el\.sentItems\);/);
  assert.match(PHONE, /el\.sentItems = sentFrom\(b\);\s*drawSent\(el, b\.id\);/);
  assert.match(PHONE, /el\.sentItems = \[\.\.\.el\.sentItems, \{ text: op\.text, \.\.\.\(typeof op\.saved === "string" \? \{ saved: op\.saved \} : \{\}\),\s*op: op\.id, stage: "sent", \.\.\.\(op\.refs \? \{ refs: op\.refs \} : \{\}\), \.\.\.\(op\.via === "dictation" \? \{ via: op\.via, \.\.\.opPlace\(op\) \} : \{\}\) \}\];/,
    "the phone's landed send does not keep the id the reading finds it by, or the saved words worked out at its press");
  assert.match(PHONE, /batch\.push\(\{ text: op\.text, \.\.\.\(op\.hold && op\.coming && \/\\S\/\.test\(op\.text\) \? \{ late: true \} : \{\}\), \.\.\.\(op\.lateIn \? \{ lateIn: true \} : \{\}\),\s*\.\.\.\(typeof op\.saved === "string" \? \{ saved: op\.saved \} : \{\}\), op: op\.id, state: op\.state,\s*badge: opBadge\(op\), stage: "local", \.\.\.\(op\.refs \? \{ refs: op\.refs \} : \{\}\),\s*\.\.\.\(op\.via === "dictation" \? \{ via: op\.via, \.\.\.opPlace\(op\) \} : \{\}\), \.\.\.\(pend \? \{ pend \} : \{\}\) \}\);/,
    "the phone's own messages are not marked as not yet on the board");
  // and the sheet draws the stages: faded words and grey, the one quiet mark in its room
  assert.match(rule(TOKENS, ".answered.undelivered"), /--answ-fill:color-mix\(in srgb, var\(--bubble-fill\) 50%, var\(--card, #fff\)\)/);
  assert.match(rule(TOKENS, ".answmsg.undelivered > :not(.answmark)"), /opacity:\.5/);
  assert.match(rule(TOKENS, ".answmsg > *"), /transition:opacity var\(--answ-move\) var\(--gentle\)/);
  assert.match(rule(TOKENS, ".answered[data-mark], .answered.kept"), /margin-bottom:var\(--answ-tag\)/);
  const mark = rule(TOKENS, ".answered[data-mark]::after");
  assert.match(mark, /content:attr\(data-mark\); position:absolute; top:100%; right:calc\(11 \* var\(--u\)\);/);
  assert.match(mark, /font:calc\(10\.5 \* var\(--u\)\)\/1\.35 var\(--mono\); color:var\(--sub\);/);
  assert.match(mark, /pointer-events:none/);
});

// a reading asked before a page's own last send landed may not draw the sent panel
// from the board's list, but the new answer it brings is drawn, with the panel of
// the messages it was given over it. those messages leave the sent panel with it, or
// they stood twice, over the answer and under it, until the next reading
test("a new answer a reading brings takes the messages it was given out of a sent list that reading may not replace", () => {
  const { context } = sandbox();
  const items = [{ text: "Invented ok.", stage: "read" }, { text: "Invented typed.", saved: "Invented saved.", stage: "read" },
    { text: "Invented ok.", stage: "sent" }, { text: "Invented later.", stage: "local" }];
  const answer = { id: "c1", replyKind: "agent", answered: [{ text: "Invented ok.", ts: 1 }, { text: "Invented saved.", ts: 2 }] };
  // matched by the words the board keeps, each once, from the oldest down: a later
  // message with the same words is not the one answered, and stays
  assert.deepEqual(JSON.parse(JSON.stringify(context.sentUnanswered(items, answer))),
    [{ text: "Invented ok.", stage: "sent" }, { text: "Invented later.", stage: "local" }]);
  // a send still on its way, or held for its words or files, is not one the board has,
  // so it is in no answer: it stays whatever its words, and takes nothing from the count
  assert.deepEqual(JSON.parse(JSON.stringify(context.sentUnanswered(
    [{ text: "Invented ok.", stage: "local" }, { text: "Invented ok.", stage: "sent" }], answer))),
    [{ text: "Invented ok.", stage: "local" }]);
  // a note over the answer, or an answer whose batch the board could not state, takes nothing
  assert.equal(context.sentUnanswered(items, { ...answer, replyKind: "note" }), items);
  assert.equal(context.sentUnanswered(items, { ...answer, answered: null }), items);
  // the phone's card, the desktop's card and its small card each take them out on a
  // new answer, from the list the guard keeps, and draw the panel
  for (const [where, text, raw] of [["the phone", PHONE, "rawReply"], ["the desktop", DESKTOP, "rawReply"],
      ["the small card", DESKTOP, "shortReply"]] satisfies [string, string, string][])
    assert.ok(text.includes("const answerNew = el.reply.dataset.raw !== " + raw + ";"), where + " does not tell a new answer");
  assert.match(PHONE, /\} else if \(!waits && answerNew\)\{\n\s*\/\/[^\n]*\n\s*el\.sentItems = sentUnanswered\(el\.sentItems, b\);\s*drawSent\(el, b\.id\);/,
    "the phone's card keeps the messages a new answer was given under it");
  assert.match(DESKTOP, /\} else if \(!waits && answerNew\)\{\s*el\.sentItems = sentUnanswered\(el\.sentItems, b\);\s*syncSent\(el, el\.sentItems\);/,
    "the desktop's card keeps the messages a new answer was given under it");
  assert.match(DESKTOP, /\} else if \(!waits && answerNew\)\{\s*el\.sentItems = sentUnanswered\(el\.sentItems \|\| \[\], b\);\s*syncSent\(el, el\.sentItems\);/,
    "the small card keeps the messages a new answer was given under it");
});

test("a send is faded from the press, Delivered once the board answers, and taken out again if the board does not", () => {
  const { context } = sandbox();
  const el = fullCard("c1");
  const item = context.sentLaunch(el, "Invented one.");
  assert.equal(item.stage, "local");
  assert.equal(el.sent!.classList.contains("undelivered"), true, "a send on its way is not faded");
  assert.equal(el.sent!.dataset.tag, undefined, "a send on its way carries a word");
  assert.equal(el.sendGuard, Infinity, "a reading asked before the board had it may replace the list");
  // a second send while the first is out: the guard stands until both have settled
  const second = context.sentLaunch(el, "Invented two.");
  context.sentLanded(el, item);
  assert.equal(item.stage, "sent");
  assert.equal(el.sendGuard, Infinity, "the guard came down with a send still out");
  assert.equal(el.sent!.dataset.tag, "Delivered");
  assert.deepEqual(stagesOf(el.sent!), [false, true], "the send still out is not faded on its own");
  context.sentLanded(el, second);
  assert.ok(Number.isFinite(el.sendGuard), "the guard did not come down once every send had settled");
  assert.equal(el.sent!.classList.contains("undelivered"), false);
  // landing again, or failing one that landed, changes nothing
  context.sentLanded(el, second);
  context.sentFailed(el, second, false);
  assert.deepEqual([...el.sentItems.map(m => m.stage)], ["sent", "sent"]);
  assert.equal(el.sendsOut, 0);
  assert.equal((el.sentHeld || []).length, 0);
  // a send the board did not take stays in the seat, held out of the board's
  // readings: in a bubble of its own, since it stands nowhere the Delivered
  // bubble stands
  const lost = context.sentLaunch(el, "Invented three.");
  assert.equal(el.sentwrap.querySelectorAll(".answmsg").length, 3);
  assert.equal(context.sentPanels(el).length, 2, "a send not yet saved joined a Delivered bubble");
  context.sentFailed(el, lost, false);
  assert.equal(lost.stage, "local", "a send the board did not take was called sent");
  assert.deepEqual([...el.sentItems.map(m => m.text)], ["Invented one.", "Invented two."]);
  assert.deepEqual([...el.sentHeld!.map(m => m.text)], ["Invented three."]);
  assert.equal(el.sentwrap.querySelectorAll(".answmsg").length, 3, "a send the board did not take left the seat");
  assert.equal(el.sendsOut, 0);
  assert.ok(Number.isFinite(el.sendGuard));
  // the board's reading replaces its own list and the held send is still drawn
  context.syncSent(el, [{ text: "Invented one.", stage: "sent" }]);
  assert.deepEqual(el.sentwrap.querySelectorAll(".answmsg").map(row => row.dataset.text), ["Invented one.", "Invented three."],
    "the board's reading took the held send away");
  // the only message failed: the panel stays, holding it
  const alone = fullCard("c2");
  const only = context.sentLaunch(alone, "Invented only.");
  context.sentFailed(alone, only, false);
  assert.ok(alone.sent, "a panel holding the one failed message went");
  assert.equal(alone.sent.classList.contains("undelivered"), true);
});

// the badge of a failed send, and what each press on it does. fetch is the
// test's own, so each answer the board could give is the test's to choose
function held(context: AnsweredPanelContext, text: string, route = "/send?box=c1") {
  const el = fullCard("c1");
  Object.assign(el, { tick() {} });
  el.ta.value = "";
  const item = context.sentLaunch(el, text, route);
  context.sentFailed(el, item, false);
  return { el, item };
}
const reply = (status: number, body?: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("a failed send wears the red round mark with its cross, and no words", () => {
  const { context } = sandbox();
  const { el, item } = held(context, "Invented failed.");
  const mark = el.sent!.querySelector(".answmark");
  assert.ok(mark, "a failed send wears no mark");
  assert.equal(mark.dataset.kind, "fail");
  assert.equal(textsOf(mark).length, 0, "the mark carries words");
  assert.ok(mark.querySelector(".answretry"), "no circular arrow");
  assert.ok(mark.querySelector(".answcross"), "no cross");
  assert.match(mark.querySelector(".answretry")!.innerHTML, /<polyline/);
  assert.equal(el.sent!.querySelector(".answmsg")!.dataset.op, item.op);
  assert.equal(el.sent!.querySelector(".answnote"), null);
  // the same message tried again by the phone itself shows the ring and no buttons
  item.badge = "ring";
  context.syncSent(el, el.sentItems);
  assert.ok(el.sent!.querySelector(".tsqring"));
  assert.equal(el.sent!.querySelector(".answretry"), null);
  assert.equal(el.sent!.querySelector(".answcross"), null);
});

test("the arrow sends the held message again under its own id, and lands it once", async () => {
  const { context } = sandbox();
  const { el, item } = held(context, "Invented retry.");
  const id = item.op;
  const seen: unknown[][] = [];
  context.fetch = async (url: string, init: RequestInit) => { seen.push([url, init.method, init.body]); return reply(200, { ok: true }); };
  let landed = 0;
  item.landed = () => { landed++; };
  await context.sentRetry(el, item);
  assert.deepEqual(seen, [["/send?box=c1&op=" + encodeURIComponent(id), "POST", "Invented retry."]], "the retry did not reuse the id");
  assert.equal(item.stage, "sent");
  assert.equal(landed, 1);
  assert.equal((el.sentHeld || []).length, 0);
  assert.equal(el.sent!.dataset.tag, "Delivered");
  assert.equal(el.sent!.querySelector(".answmark"), null, "a landed message kept its mark");
  // pressing it again does nothing: it is no longer held
  await context.sentRetry(el, item);
  assert.equal(seen.length, 1);
  // a retry that does not get through puts the mark back
  const second = context.sentLaunch(el, "Invented again.", "/send?box=c1");
  context.sentFailed(el, second, false);
  context.fetch = async () => { throw new Error("offline"); };
  await context.sentRetry(el, second);
  assert.equal(second.badge, "fail");
  assert.equal(el.sentHeld!.length, 1);
  assert.equal(el.sendsOut, 0);
});

test("a refused message is never sent again, and its mark holds Report to developer in the arrow's place", async () => {
  const { context } = sandbox();
  const el = fullCard("c1");
  const item = context.sentLaunch(el, "Invented refused.", "/send?box=c1");
  context.sentFailed(el, item, true);
  let asked = 0;
  context.fetch = async () => { asked++; return reply(200, {}); };
  await context.sentRetry(el, item);
  assert.equal(asked, 0, "the arrow sent a refused message again");
  assert.equal(item.badge, "refused");
  assert.equal(el.sentHeld!.length, 1);
  const mark = el.sent!.querySelector(".answmark")!;
  assert.ok(mark);
  assert.equal(textsOf(mark).length, 0);
  assert.deepEqual([...mark.querySelectorAll("button")].map(b => b.dataset.act), ["cross", "report"]);
  assert.equal(mark.querySelector(".answreport")!.getAttribute("aria-label"), "Report to developer");
});

test("a refused try keeps the board's reason for the report, and the report never holds the words", async () => {
  const { context } = sandbox();
  const item: { text: string; op: string; route: string; why?: string } = { text: "Invented private words.", op: "op-y", route: "/send?box=c1" };
  context.fetch = async () => reply(400, { error: "message too long" });
  assert.equal(await context.sentTry(item), "refused");
  assert.equal(item.why, "message too long");
  const fields = context.sentRefusedReport(item.why);
  assert.equal(fields.error, "message too long");
  assert.ok(!JSON.stringify(fields).includes("Invented private words."));
});

test("a try is told landed, refused or failed by what the board answers", async () => {
  const { context } = sandbox();
  const item = { text: "Invented.", op: "op-x", route: "/send?box=c1" };
  const tries: unknown[] = [];
  context.fetch = async (url: string, init: RequestInit) => { tries.push(init.signal && typeof init.signal.aborted); return reply(context.said); };
  for (const [status, want] of [[200, "landed"], [400, "refused"], [409, "refused"], [413, "refused"], [500, "failed"], [502, "failed"], [401, "failed"]]) {
    context.said = status;
    assert.equal(await context.sentTry(item), want, `${status}`);
  }
  assert.ok(tries.every(t => t === "boolean"), "a try has no time limit");
  context.fetch = async () => { throw new Error("offline"); };
  assert.equal(await context.sentTry(item), "failed");
});

test("the cross asks the board first: landed makes the row Delivered, not landed gives the words back", async () => {
  const { context } = sandbox();
  // the board has it
  let h = held(context, "Invented landed.");
  h.el.ta.value = "Invented draft.";
  let asked: string[] = [];
  context.fetch = async url => { asked.push(url); return reply(200, { status: "applied", kind: "send", box: "c1", result: {} }); };
  let landed = 0;
  h.item.landed = () => { landed++; };
  await context.sentCross(h.el, h.item);
  assert.deepEqual(asked, ["/op?id=" + encodeURIComponent(h.item.op)]);
  assert.equal(h.el.ta.value, "Invented draft.", "words were taken back for a message that landed");
  assert.equal(h.item.stage, "sent");
  assert.equal(h.el.sent!.dataset.tag, "Delivered");
  assert.equal(h.el.sent!.querySelector(".answmark"), null);
  assert.equal(landed, 1);
  // the board does not have it
  h = held(context, "Invented not landed.");
  h.el.ta.value = "Invented draft.";
  context.fetch = async () => reply(200, { status: "unknown" });
  await context.sentCross(h.el, h.item);
  assert.equal(h.el.ta.value, "Invented draft.\n\nInvented not landed.", "the words did not go back after the draft");
  assert.equal(h.el.sent, null, "the message stayed in the panel");
  // with nothing in the bar the words go in alone
  h = held(context, "Invented alone.");
  context.fetch = async () => reply(200, { status: "unknown" });
  await context.sentCross(h.el, h.item);
  assert.equal(h.el.ta.value, "Invented alone.");
});

test("the cross does nothing while the board cannot be asked, and a refused message gives its words back at once", async () => {
  const { context } = sandbox();
  let h = held(context, "Invented unreachable.");
  context.fetch = async () => { throw new Error("offline"); };
  await context.sentCross(h.el, h.item);
  assert.equal(h.el.ta.value, "");
  assert.equal(h.el.sentHeld!.length, 1, "the message was taken back with no answer from the board");
  assert.ok(h.el.sent!.querySelector(".answmark"));
  context.fetch = async () => reply(503, {});
  await context.sentCross(h.el, h.item);
  assert.equal(h.el.sentHeld!.length, 1);
  assert.equal(h.el.ta.value, "");
  // past the receipt's certain window "unknown" proves nothing
  h.item.ts = Date.now() - 37 * 3600 * 1000;
  context.fetch = async () => reply(200, { status: "unknown" });
  await context.sentCross(h.el, h.item);
  assert.equal(h.el.sentHeld!.length, 1);
  assert.equal(h.el.ta.value, "");
  // once it can be asked, it is
  h.item.ts = Date.now();
  await context.sentCross(h.el, h.item);
  assert.equal(h.el.ta.value, "Invented unreachable.");
  // a refused message is known not to have landed: no question is asked
  const el = fullCard("c2");
  Object.assign(el, { tick() {} });
  el.ta.value = "";
  const refused = context.sentLaunch(el, "Invented refused.", "/send?box=c2");
  context.sentFailed(el, refused, true);
  let asked = 0;
  context.fetch = async () => { asked++; return reply(200, {}); };
  await context.sentCross(el, refused);
  assert.equal(asked, 0);
  assert.equal(el.ta.value, "Invented refused.");
  assert.equal(el.sent, null);
});

test("a reading the board answers asks once about each held message, and a landed one becomes Delivered", async () => {
  const { context } = sandbox();
  const h = held(context, "Invented late.");
  let asked = 0;
  context.fetch = async () => { asked++; return reply(200, { status: "unknown" }); };
  await context.sentAskHeld(h.el);
  await context.sentAskHeld(h.el);
  assert.equal(asked, 1, "the board was asked again for a message it had already said unknown for");
  assert.equal(h.el.sentHeld!.length, 1);
  const g = held(context, "Invented landed late.");
  context.fetch = async () => reply(200, { status: "applied", kind: "send", box: "c1", result: {} });
  await context.sentAskHeld(g.el);
  assert.equal(g.item.stage, "sent");
  assert.equal(g.el.sentHeld!.length, 0);
  assert.equal(g.el.sent!.dataset.tag, "Delivered");
  // a board that could not be reached is asked again at the next reading
  const k = held(context, "Invented waiting.");
  context.fetch = async () => { throw new Error("offline"); };
  await context.sentAskHeld(k.el);
  assert.equal(k.item.checked, false);
});

test("a press on the mark's buttons goes to the page, and no press on its row opens the panel", () => {
  const { context } = sandbox();
  const { el, item } = held(context, "Invented pressed.");
  const calls: [string, string][] = [];
  context.sentMarkAct = (card: AnsweredPanelFullCard, op: string, act: string) => { calls.push([op, act]); };
  const cross = el.sent!.querySelector(".answcross");
  const retry = el.sent!.querySelector(".answretry");
  let stopped = 0;
  context.sentBadgePress(el, { target: retry, stopPropagation() { stopped++; } });
  context.sentBadgePress(el, { target: cross, stopPropagation() { stopped++; } });
  assert.deepEqual(calls, [[item.op, "retry"], [item.op, "cross"]]);
  assert.equal(stopped, 2);
});

test("the small card turns the same way, its three pieces pictured and carried up in one glide", () => {
  const { context, run } = sandbox();
  // the small card: its panel over the answer, its answer, its sent panel, one column in the card
  const box = element("div");
  box.className = "mbox";
  const answwrap = element("div"); answwrap.className = "answwrap";
  const reply = element("div"); reply.className = "mreply cardmd";
  const sentwrap = element("div"); sentwrap.className = "sentwrap";
  box.append(answwrap, reply, sentwrap);
  const el = { box, reply, answwrap, answ: null, answId: null, sentwrap, sent: null, sentKey: "", sentItems: [],
               ta: element("textarea") };
  context.syncSent(el, [{ text: SENT[0], stage: "sent" }], true);
  box.rect = { top: 0, bottom: 400 };
  reply.rect = { top: 40, bottom: 300 };
  sentwrap.rect = { top: 300, bottom: 360 };
  reply.scrollTop = 12;
  // a card only held in the list and not the one on show turns nothing
  box.classList.add("off");
  assert.equal(context.turnBegin(el, NEXT), null, "a small card not on show turned");
  box.classList.remove("off");
  const turn = context.turnBegin(el, NEXT);
  assert.equal(turn.mode, "glide", "the small card did not glide");
  const sheet = box.querySelector(".turnsheet");
  assert.ok(sheet && sheet.parentNode === box, "the small card's picture is not over its column");
  assert.equal(sheet.style.top, "40px", "the picture does not start at the card's first piece");
  assert.equal(sheet.style.height, "320px");
  const page = sheet.querySelector(".turnpage")!;
  assert.deepEqual(page.children.map(node => node.className), ["mreply cardmd", "sentwrap"],
    "the small card's picture is not its answer and its sent panel");
  assert.equal(page.children[0].scrollTop, 12, "the picture is not at the reader's scroll");
  // the new page under it: the sent messages as the panel over the answer, and the answer
  reply.innerHTML = markdown.render("Invented short answer.");
  context.syncSent(el, []);
  context.syncAnswered(el, context.liveAnswered(NEXT), null);
  answwrap.rect = { top: 40, bottom: 100 };
  reply.rect = { top: 100, bottom: 300 };
  context.turnGo(el, turn);
  assert.deepEqual(page.children.map(node => node.className), ["answwrap", "mreply cardmd", "mreply cardmd", "sentwrap"]);
  assert.equal(page.children[0].style.top, "260px", "the new panel does not wait behind the old sent panel");
  assert.equal(page.children[1].style.top, "320px", "the new answer is not in place under the new panel");
  assert.equal(page.style.transform, "translate3d(0, -260px, 0)");
  page.fire("transitionend", { target: page, propertyName: "transform" });
  assert.equal(box.querySelector(".turnsheet"), null);
  assert.equal(reply.classList.contains("printing"), false, "the small card faded its answer in after the glide");
  // and the page hands its small cards the same turn around the same passes
  const mini = DESKTOP.slice(DESKTOP.indexOf("function renderMiniCards(state){"));
  const ask = mini.indexOf("? turnBegin(el, b) : null;");
  const go = mini.indexOf("turnGo(el, turn);");
  assert.ok(ask > 0 && go > mini.indexOf("syncSent(el, el.sentItems);") && go > ask,
    "the small card does not lay its picture first and glide once its new page is drawn");
  assert.match(DESKTOP, /#magic2 \.turnsheet\{background:inherit\}/);
});

// ---- cutting back the way it opened ----------------------------------------------------------
// the answer's scroller as a browser keeps it: its content is the panel's cut at
// the head of it (seat down from the start of the content), the answer (base)
// under it and whatever room is held at its foot, and whenever the page is laid
// out a scroll past the new end is pulled back to it (pulled). the cut is laid
// out, and so pulls the scroll, whenever the panel reads how tall its preview
// stands. every scroll a layout leaves is kept (seen) and every scroll the
// script writes (writes), so a pull inside a press shows even when the script
// writes the scroll back before the press is over. the view's top is at 0 on
// the screen unless a test puts it elsewhere, and the panel reports where its
// own head stands. head is where the panel's head stands on the screen, foot
// where its foot does, which is where the answer under the panel stands too,
// both from the view's top. a run caught part way stands its cut at clip.midRun
function scrollingView(view: AnsweredPanelElement, clip: AnsweredPanelElement, base: number, height: number, seat = 0) {
  let top = 0;
  let laying = false;
  const seen: number[] = [];
  const pulled: { from: number; to: number }[] = [];
  const writes: number[] = [];
  const slack = () => parseFloat(view.style.getPropertyValue("--answ-slack")) || 0;
  Object.defineProperty(view, "scrollHeight", { configurable: true,
    get: () => base + clip.getBoundingClientRect().height + slack() });
  const layout = () => {
    const max = Math.max(0, view.scrollHeight - view.clientHeight);
    if (top > max) { pulled.push({ from: top, to: max }); top = max; }
    seen.push(top);
  };
  Object.defineProperty(view, "scrollTop", { configurable: true,
    get: () => top, set: value => { writes.push(value); top = Math.max(0, value); layout(); } });
  view.clientHeight = height;
  const cut = clip.clientHeight;
  Object.defineProperty(clip, "clientHeight", { configurable: true,
    get: () => {
      if (!laying) { laying = true; layout(); laying = false; }
      return cut;
    } });
  clip.parentNode!.getBoundingClientRect = () => {
    const at = (view.rect ? view.rect.top : 0) + seat - top;
    const tall = clip.getBoundingClientRect().height;
    return { top: at, bottom: at + tall, left: 0, right: 0, width: 0, height: tall };
  };
  const foot = () => seat + clip.getBoundingClientRect().height - top;
  const head = () => seat - top;
  return { layout, slack, seen, pulled, writes, foot, head, seat, top: () => top };
}
// a run played the way a browser plays it: at each height the transition has the
// cut at, the layout it leaves, then the frame's own callbacks, then what the
// frame draws
function playRun(view: ReturnType<typeof scrollingView>, clip: AnsweredPanelElement, frame: (now?: number) => void, heights: number[]) {
  const drawn: { cut: number; scroll: number | undefined; foot: number; head: number }[] = [];
  for (const h of heights) {
    clip.midRun = h;
    view.layout();
    frame();
    view.layout();
    drawn.push({ cut: h, scroll: view.seen.at(-1), foot: view.foot(), head: view.head() });
  }
  return drawn;
}
// the press that cuts an open panel back. the transition starts from the height
// the panel stands at, which is what any layout inside the press itself reads
function cutBack(panel: AnsweredPanelElement, clip: AnsweredPanelElement, from: number) {
  clip.midRun = from;
  panel.fire("click", { target: panel });
}
// a card whose panel has been opened, standing in a scroller as the test says: base
// of answer under the 240 batch, a view height tall, the panel seat down from the
// start of the content
function openedCard(base: number, height: number, seat = 0) {
  const s = sandbox();
  const el = card("c1");
  s.context.syncAnswered(el, s.context.liveAnswered(liveBox()));
  const clip = layOutLong(el.answ!, FakeResizeObserver.made[0]);
  el.answ!.fire("click", { target: el.answ });
  landRun(el.answ!);
  return { ...s, el, panel: el.answ!, clip, view: scrollingView(el.replyview, clip, base, height, seat) };
}
// a cut played from its press over the heights given, checked for what the reader
// sees. the part of the panel above the view's top (hidden) is given up first: the
// scroll goes back on every frame by what the cut has taken so far, no further
// than the hidden part, so the foot and the answer under it stay where they stand
// until the hidden part is used up and come up by the rest of the cut, and the
// panel's head is never scrolled into sight. the press writes the scroll once, the
// frames once each, and the browser never pulls it
function cutOnScreen(view: ReturnType<typeof scrollingView>, panel: AnsweredPanelElement, clip: AnsweredPanelElement, frame: (now?: number) => void, from: number, heights: number[], where: string) {
  const scroll = view.top();
  const hidden = Math.floor(Math.max(0, 0 - view.head()));
  const scrolls = heights.map(h => scroll - Math.max(0, Math.min(hidden, from - h)));
  view.writes.length = 0;
  view.pulled.length = 0;
  cutBack(panel, clip, from);
  assert.equal(panel.classList.contains("motion"), true, `${where}: the cut back did not run`);
  assert.deepEqual(view.writes, [scroll], `${where}: the press did more to the scroll than put the reader back where they were`);
  const frames = playRun(view, clip, frame, heights);
  assert.deepEqual(frames.map(f => f.scroll), scrolls, `${where}: the scroll did not go back by what the cut had taken, up to the hidden part`);
  assert.deepEqual(frames.map(f => f.foot), heights.map((h, i) => view.seat + h - scrolls[i]),
    `${where}: the foot did not come up by what the cut takes past the hidden part`);
  assert.deepEqual(frames.map(f => f.head), scrolls.map(s => view.seat - s), `${where}: the panel's head is not where the scroll leaves it`);
  if (hidden > 0)
    assert.ok(frames.every(f => f.head <= 0), `${where}: the panel's head came into sight during the run`);
  assert.deepEqual(view.pulled, [], `${where}: the browser pulled the view during the run`);
  assert.deepEqual(view.writes, hidden > 0 ? [scroll, ...scrolls] : [scroll],
    `${where}: the scroll was written other than once for the press and once for each frame of a followed run`);
  return frames;
}

test("a cut back with more of the panel above the view than the cut takes off scrolls the view back with the cut, so the answer stays where it stands", () => {
  const { el, panel, clip, view, frame, waiting } = openedCard(400, 400);
  assert.equal(panel.answView, el.replyview, "the panel does not know the scroller it rides in");
  // 400 of answer under a 240 batch in a 400 view, scrolled 200 down: the head
  // stands 200 above the view's top, the foot 40 below it, and the cut takes 182
  // off the batch, which is less than the 200 hidden
  el.replyview.scrollTop = 200;
  assert.equal(view.head(), -200);
  assert.equal(view.foot(), 40);
  view.seen.length = 0;
  view.pulled.length = 0;
  view.writes.length = 0;
  cutBack(panel, clip, 240);
  assert.equal(panel.classList.contains("motion"), true, "the cut back did not run");
  assert.deepEqual(clip.style.heights.slice(-2), ["240px", "58px"], "the run is not the panel's cut shrinking");
  // the press itself moves nothing: the view is where it was, room is held under
  // the answer for what the cut takes so no layout of the run pulls the scroll,
  // and the view is asked to follow the cut on its frames
  assert.deepEqual([...new Set(view.seen)], [200], "the view was pulled while the press was handled");
  assert.deepEqual(view.writes, [200], "the press did more to the scroll than put the reader back where they were");
  assert.equal(view.slack(), 142, "the room held is not what the run needs");
  assert.equal(panel.style.getPropertyValue("margin-top"), "", "the panel is held down by a margin");
  assert.equal(waiting(), 1, "the view is not asked to follow the cut on its frames");
  // the frames: the cut at heights the transition passes through. the scroll goes
  // back by what the cut has taken, so the foot and the answer under it do not move
  // at all, and the head, still above the view, comes down with the scroll
  const frames = playRun(view, clip, frame, [240, 208, 149, 100, 72, 58]);
  assert.deepEqual(frames.map(f => f.scroll), [200, 168, 109, 60, 32, 18], "the scroll did not go back with the cut");
  assert.deepEqual(frames.map(f => f.foot), Array(6).fill(40), "the foot and the answer under it moved");
  assert.deepEqual(frames.map(f => f.head), [-200, -168, -109, -60, -32, -18]);
  assert.ok(frames.every(f => f.head < 0), "the panel's head came into sight during the run");
  assert.deepEqual(view.pulled, [], "the browser pulled the view during the run");
  assert.deepEqual(view.writes, [200, 200, 168, 109, 60, 32, 18], "the scroll was written other than once per frame");
  assert.equal(panel.style.getPropertyValue("margin-top"), "", "a margin was written during the run");
  assert.equal(waiting(), 1, "the follow does not ask for the frame after this one");
  // landed: the far end is written for a run that ends between frames, the room
  // the view no longer stands on is let go, and the frame that was still waiting
  // finds the run over and asks for no more
  clip.midRun = null;
  landRun(panel);
  assert.equal(el.replyview.scrollTop, 18, "the scroll did not land where the cut leaves it");
  assert.equal(view.foot(), 40, "the answer moved as the panel landed");
  assert.equal(view.head(), -18);
  assert.deepEqual(view.pulled, [], "the browser pulled the scroll as the panel landed");
  assert.equal(view.slack(), 0, "room was kept that the view does not stand on");
  frame();
  assert.equal(waiting(), 0, "the follow went on asking for frames after the run landed");
  assert.deepEqual(view.writes, [200, 200, 168, 109, 60, 32, 18, 18], "the landing wrote more than the far end");
});

test("a cut back with less of the panel above the view than the cut takes off scrolls back by the hidden part, and the answer rises by the rest", () => {
  const { el, panel, clip, view, frame, waiting } = openedCard(400, 400);
  // scrolled 100 down: 100 of the head is above the view, the cut takes 182
  el.replyview.scrollTop = 100;
  assert.equal(view.foot(), 140);
  const frames = cutOnScreen(view, panel, clip, frame, 240, [240, 208, 149, 100, 72, 58], "the hidden part shorter than the cut");
  assert.deepEqual(frames.map(f => f.scroll), [100, 68, 9, 0, 0, 0], "the scroll did not go back by the hidden part");
  assert.deepEqual(frames.map(f => f.foot), [140, 140, 140, 100, 72, 58],
    "the answer did not stay put while the hidden part lasted and come up by the rest");
  assert.deepEqual(frames.map(f => f.head), [-100, -68, -9, 0, 0, 0], "the panel's head went past the top of the view");
  assert.equal(view.slack(), 42, "the room held is not what the run needs");
  clip.midRun = null;
  landRun(panel);
  assert.equal(el.replyview.scrollTop, 0);
  assert.equal(view.foot(), 58);
  assert.equal(frames[0].foot - view.foot(), 182 - 100, "the answer did not rise by what the hidden part could not give");
  assert.equal(view.slack(), 0, "room was kept that the view does not stand on");
  assert.deepEqual(view.pulled, []);
  frame();
  assert.equal(waiting(), 0);

  // a hidden part that is not a whole number of points is counted down, so the
  // scroll stops with the head still above the view, not at its top
  const part = openedCard(400, 400, 0.6);
  part.el.replyview.scrollTop = 100;
  const rounded = cutOnScreen(part.view, part.panel, part.clip, part.frame, 240, [240, 208, 149, 100, 58], "the hidden part in fractions");
  assert.deepEqual(rounded.map(f => f.scroll), [100, 68, 9, 1, 1]);
  assert.ok(rounded.every(f => f.head < 0), "the panel's head reached the view's top");
  part.clip.midRun = null;
  landRun(part.panel);
  assert.equal(part.el.replyview.scrollTop, 1);
  assert.equal(part.view.head(), 0.6 - 1, "the head was scrolled into sight");
});

test("a cut back with nothing of the panel above the view is cut from its foot with the scroll left alone, as ever", () => {
  // the panel at the top, its head in sight
  const top = openedCard(400, 400);
  assert.equal(top.view.top(), 0);
  const flush = cutOnScreen(top.view, top.panel, top.clip, top.frame, 240, [240, 149, 58], "the panel at the top");
  assert.deepEqual(flush.map(f => f.foot), [240, 149, 58], "the answer under the panel does not come up with its foot");
  assert.deepEqual(flush.map(f => f.scroll), [0, 0, 0]);
  assert.equal(top.waiting(), 0, "the view is asked to follow a cut that has nothing above the view");
  assert.equal(top.view.slack(), 0, "room was held under a view standing at its top");
  top.clip.midRun = null;
  landRun(top.panel);
  assert.equal(top.el.replyview.scrollTop, 0);
  assert.equal(top.view.foot(), 58);
  assert.equal(top.waiting(), 0);
  // the view scrolled a little, but the panel standing further down than that:
  // its head is in sight, so nothing is above the view and the scroll stays
  const seated = openedCard(400, 400, 30);
  seated.el.replyview.scrollTop = 20;
  assert.equal(seated.view.head(), 10);
  const kept = cutOnScreen(seated.view, seated.panel, seated.clip, seated.frame, 240, [240, 149, 58], "the head in sight");
  assert.deepEqual(kept.map(f => f.scroll), [20, 20, 20]);
  assert.deepEqual(kept.map(f => f.foot), [250, 159, 68]);
  assert.equal(seated.waiting(), 0, "the view is asked to follow a cut that has nothing above the view");
  seated.clip.midRun = null;
  landRun(seated.panel);
  assert.equal(seated.el.replyview.scrollTop, 20, "the scroll moved as the panel landed");
});

test("a cut back that is turned, taken by the reader, met by a short answer or a keyboard, or made plain, keeps the reader where the cut puts them", () => {
  // a press that catches the cut part way turns it round where it stands: the
  // scroll has not moved, the opening starts from the height the cut had reached,
  // the foot does not jump, nothing is written, and the follow of the cut stops
  const turned = openedCard(400, 400);
  turned.el.replyview.scrollTop = 200;
  cutBack(turned.panel, turned.clip, 240);
  playRun(turned.view, turned.clip, turned.frame, [240, 149]);
  assert.equal(turned.view.top(), 109);
  turned.view.seen.length = 0;
  turned.view.writes.length = 0;
  turned.panel.fire("click", { target: turned.panel });
  assert.equal(turned.panel.classList.contains("open"), true, "the second press did not turn the run round");
  assert.equal(turned.el.replyview.scrollTop, 109, "the scroll moved as the run turned round");
  assert.equal(turned.clip.style.heights.at(-2), "149px", "the opening run did not start where the cut stood");
  assert.equal(turned.view.foot(), 40, "the foot jumped as the run turned round");
  assert.ok(turned.view.seen.every(at => at === 109), "the view was pulled while the run turned round");
  assert.deepEqual(turned.view.writes, [], "the scroll was written as the run turned round");
  turned.frame();
  assert.equal(turned.waiting(), 0, "the cut's follow went on after a press turned the run round");
  assert.deepEqual(turned.view.writes, [], "the cut's follow wrote the scroll after a press turned the run round");
  turned.clip.midRun = null;
  landRun(turned.panel);
  assert.equal(turned.el.replyview.scrollTop, 109);
  assert.equal(turned.view.slack(), 0);

  // a press that catches the opening part way and cuts it back: the room is
  // counted from the whole the panel stands at when the run is settled, not from
  // the height the opening had reached, so the cut's end is not pulled
  const caught = openedCard(400, 400);
  caught.el.replyview.scrollTop = 200;
  cutBack(caught.panel, caught.clip, 240);
  playRun(caught.view, caught.clip, caught.frame, [240, 100]);
  caught.clip.midRun = null;
  landRun(caught.panel);
  assert.equal(caught.view.top(), 18);
  caught.panel.fire("click", { target: caught.panel });
  playRun(caught.view, caught.clip, caught.frame, [58, 149]);
  caught.el.replyview.scrollTop = 140;
  const back = cutOnScreen(caught.view, caught.panel, caught.clip, caught.frame, 149, [149, 100, 58], "the opening caught and cut back");
  assert.deepEqual(back.map(f => f.foot), [9, 9, 9], "the answer moved while the hidden part lasted");
  assert.equal(caught.view.slack(), 82, "the room is not counted from the whole panel");
  caught.clip.midRun = null;
  landRun(caught.panel);
  assert.equal(caught.el.replyview.scrollTop, 49);
  assert.deepEqual(caught.view.pulled, [], "the cut's end was pulled after the opening was caught");

  // a reader who takes the scroll during the run keeps it: the follow writes
  // nothing more, the room is not let go of while the run is on, and the landing
  // lets go of what the reader no longer stands on
  const taken = openedCard(400, 400);
  taken.el.replyview.scrollTop = 200;
  cutBack(taken.panel, taken.clip, 240);
  playRun(taken.view, taken.clip, taken.frame, [240, 149]);
  taken.el.replyview.scrollTop = 30;
  taken.el.replyview.fire("scroll");
  assert.equal(taken.view.slack(), 142, "room was let go of while the run was on");
  taken.view.pulled.length = 0;
  taken.view.writes.length = 0;
  playRun(taken.view, taken.clip, taken.frame, [100]);
  assert.equal(taken.el.replyview.scrollTop, 30, "the run fought the reader for the scroll");
  assert.deepEqual(taken.view.writes, [], "the run wrote the scroll a reader had taken");
  assert.equal(taken.waiting(), 0, "the follow went on after the reader took the scroll");
  taken.clip.midRun = null;
  landRun(taken.panel);
  assert.equal(taken.el.replyview.scrollTop, 30, "the landing moved a scroll the reader had taken");
  assert.equal(taken.view.slack(), 0);
  assert.deepEqual(taken.view.pulled, []);

  // an answer too short to stand the view on: 100 of answer under the 240 batch
  // in a 300 view, scrolled 40 to its end. the whole 40 is hidden, so the scroll
  // goes back to the top with the cut, the answer holds still until then, and
  // room is held for the run
  const short = openedCard(100, 300);
  short.el.replyview.scrollTop = 40;
  assert.equal(short.el.replyview.scrollTop, 40);
  const shortFrames = cutOnScreen(short.view, short.panel, short.clip, short.frame, 240, [240, 149, 58], "the short answer");
  assert.equal(short.view.slack(), 182, "the room held is not what the short answer needs");
  assert.deepEqual(shortFrames.map(f => f.foot), [200, 149, 58]);
  short.clip.midRun = null;
  landRun(short.panel);
  assert.equal(short.el.replyview.scrollTop, 0, "the short answer's view did not land at its top");
  assert.equal(short.view.foot(), 58);
  assert.equal(short.view.slack(), 0, "room was kept that the short answer's view does not stand on");
  assert.deepEqual(short.view.pulled, [], "the short answer's view was pulled as the panel landed");

  // the phone's keyboard, put away by the press: the view grows while the run
  // goes, as far as the window under its top, and the room held covers it. 100
  // of answer under the 240 batch in a 150 view with the keyboard up, scrolled
  // 190 to its end, the view's top 100 down a 450 window
  const typing = openedCard(100, 150);
  typing.context.innerHeight = 450;
  typing.el.replyview.rect = { top: 100, bottom: 250 };
  typing.el.replyview.scrollTop = 190;
  assert.equal(typing.view.foot(), 50);
  typing.view.writes.length = 0;
  cutBack(typing.panel, typing.clip, 240);
  assert.equal(typing.view.slack(), 382, "no room was held for the view to grow into");
  // part way, the keyboard is gone and the view stands 350 tall
  const grown = playRun(typing.view, typing.clip, typing.frame, [240]);
  typing.el.replyview.clientHeight = 350;
  grown.push(...playRun(typing.view, typing.clip, typing.frame, [149, 100]));
  assert.deepEqual(grown.map(f => f.scroll), [190, 99, 50], "the scroll did not go back with the cut as the view grew");
  assert.deepEqual(grown.map(f => f.head), [-190, -99, -50]);
  assert.deepEqual(grown.map(f => f.foot), [50, 50, 50], "the answer moved as the view grew");
  assert.deepEqual(typing.view.pulled, [], "the view was pulled as it grew");
  assert.deepEqual(typing.view.writes, [190, 190, 99, 50], "the scroll was written other than once per frame as the view grew");
  typing.clip.midRun = null;
  landRun(typing.panel);
  assert.equal(typing.el.replyview.scrollTop, 8, "the scroll did not land where the cut leaves it with the keyboard gone");
  assert.equal(typing.view.foot(), 50, "the answer jumped as the panel landed with the keyboard gone");
  assert.equal(typing.view.slack(), 200, "the room the grown view stands on was let go under it");
  assert.deepEqual(typing.view.pulled, []);
  typing.el.replyview.scrollTop = 0;
  typing.el.replyview.fire("scroll");
  assert.equal(typing.view.slack(), 0, "room was kept once the reader had scrolled off it");

  // with no motion asked for, the flip is the same on the screen: the scroll goes
  // back by what the cut takes up to the hidden part, at once, and the answer
  // under the panel is where the run would have left it
  const flat = openedCard(400, 400);
  flat.context.stillness = true;
  flat.el.replyview.scrollTop = 200;
  flat.panel.fire("click", { target: flat.panel });
  assert.equal(flat.panel.classList.contains("open"), false);
  assert.equal(flat.panel.classList.contains("motion"), false, "a run went against the setting");
  assert.equal(flat.el.replyview.scrollTop, 18, "the plain flip did not scroll back with the cut");
  assert.equal(flat.view.foot(), 40, "the plain flip moved the answer under the panel");
  assert.deepEqual(flat.view.pulled, [], "the plain flip pulled the view");
  assert.equal(flat.view.slack(), 0);
  assert.equal(flat.waiting(), 0, "a plain flip asked for frames");
  const level = openedCard(400, 400);
  level.context.stillness = true;
  level.panel.fire("click", { target: level.panel });
  assert.equal(level.el.replyview.scrollTop, 0, "the plain flip of a panel at the top moved the view");
  assert.equal(level.view.foot(), 58);
});

test("the room a cut back holds and the answer's run-out are one spacer under the answer, never the scroller's own padding", () => {
  // the answer's scroller is a flex item, which cannot stand shorter than its
  // padding: room held in it pushed the scroller past the card, and the band
  // the fade over the typing row is cut to, read off the scroller's foot, grew
  // with it and masked the answer out. the run-out is a spacer for the other
  // reason: an engine may leave padding out of the scrollable height, and an
  // answer that ends inside the run-out then cannot be scrolled
  for (const [where, css, spacer] of [["the phone", PHONE, "\n  .replyview::after{"],
      ["the desktop", DESKTOP, "\n  body.focus .box.sel .replyview::after{"]]) {
    assert.doesNotMatch(css, /padding-bottom:[^;}]*--answ-slack/, `${where} still holds the room in the scroller's padding`);
    assert.doesNotMatch(css, /padding-bottom:[^;}]*--boxband/, `${where} still hands the run-out back as padding`);
    const at = css.indexOf(spacer);
    assert.ok(at > 0, `${where} has no spacer for the held room`);
    assert.match(css.slice(at, css.indexOf("}", at) + 1),
      /content:""; flex:none; height:calc\(var\(--answ-slack, 0px\) \+ var\(--boxband, 0px\) \+ var\(--foot-end, var\(--replyfade, 0px\)\)\)/,
      `${where} spacer does not carry the held room and the run-out`);
  }
});

test("a panel whose own lane was scrolled comes down to its head on the run, not in a jump first", () => {
  const { context } = sandbox();
  // the large cards' sent panel: the opened batch scrolls inside its own cut
  const el = fullCard("c1");
  context.syncSent(el, context.sentBatch(LIVE.map(m => m.text)));
  const panel = el.sent!;
  const clip = layOutLong(panel, FakeResizeObserver.made[0]);
  panel.fire("click", { target: panel });
  landRun(panel);
  clip.scrollTop = 90;
  const stack = panel.querySelector(".answstack")!;
  panel.fire("click", { target: panel });
  assert.equal(clip.scrollTop, 0, "the cut does not end on the head of the batch");
  assert.deepEqual(stack.style.transforms, ["translate3d(0, -90px, 0)", ""],
    "the words jumped to the head of the batch instead of travelling there on the run");
  assert.equal(panel.classList.contains("motion"), true);
  landRun(panel);
  assert.equal(stack.style.transform, "", "the words were left moved once the run had landed");
  // the small card's panel: the opened batch scrolls in the panel's seat, and
  // the card has no scroller of the answer's that the panel rides in
  const mbox = element("div");
  const mini: AnsweredPanelSmallCard = { box: mbox, answwrap: element("div"), reply: element("div"), answ: null, answId: null };
  mini.answwrap.className = "answwrap";
  mbox.append(mini.answwrap, mini.reply);
  context.syncAnswered(mini, context.liveAnswered({ ...liveBox(), id: "m1" }), null);
  // the card's own watch of its words: the sent panel above has made one of its own on the room (sentStop)
  const miniWatch = FakeResizeObserver.made.find(w => w.targets.includes(mini.answ!.querySelector(".answstack")!))!;
  const miniClip = layOutLong(mini.answ!, miniWatch);
  assert.equal(mini.answ!.answView, null, "a small card's panel took a scroller it does not ride in");
  mini.answ!.fire("click", { target: mini.answ });
  landRun(mini.answ!);
  mini.answwrap.scrollTop = 50;
  mini.answ!.fire("click", { target: mini.answ });
  assert.equal(mini.answwrap.scrollTop, 0);
  assert.deepEqual(mini.answ!.style.transforms, ["translate3d(0, -50px, 0)", ""],
    "the small card's panel jumped to its head instead of travelling there");
  landRun(mini.answ!);
  assert.equal(miniClip.style.height, "");
  // the sheet runs the travel on the fold's own length and curve
  assert.match(rule(TOKENS, ".answered.motion"), /transition:transform var\(--answ-move\) var\(--gentle\)/);
  assert.match(rule(TOKENS, ".answered.motion .answstack"), /transition:transform var\(--answ-move\) var\(--gentle\)/);
});

// Synthetic viewport rectangles exercise the real send code and its frames.
// They do not simulate layout or claim a rendered appearance.
// the browser's animations, kept on the node so a test can read back what the
// flight hands it: given to the scene's own nodes only, the typing field and
// whatever the code makes, so no other test's stand-in learns to animate
function animated(node: AnsweredPanelElement) {
  node.animations = [];
  node.animate = (keys, options) => {
    const run = { keys, options, playState: "running", cancel() { run.playState = "idle"; } };
    node.animations!.push(run);
    return run;
  };
  return node;
}
function motionScene(formatted = false) {
  const s = sandbox(), { context } = s;
  const make = context.document.createElement;
  context.document.createElement = tag => animated(make(tag));
  context.navigator = { userAgentData: { brands: [] } };   // Chromium, as the Mac board's browser
  const el = fullCard("motion");
  animated(el.ta);
  const body = element("body");
  context.document.body = body;
  body.appendChild(el.box);
  el.box.appendChild(el.ta);
  context.performance = { now: () => 0 };
  const naturalStyle = context.getComputedStyle;
  context.getComputedStyle = (node, pseudo) => {
    const inherited = naturalStyle(node, pseudo);
    const values: Record<string, string> = {
      "--card": "#fff", "background-color": "rgb(243, 243, 243)",
      "font-size": "17px", "line-height": "21px", "color": "rgb(33, 29, 23)",
      "width": "200px", "height": "40px", "opacity": "1", "display": "block",
    };
    return {
      ...inherited, display: node.hidden ? "none" : "block", visibility: "visible",
      lineHeight: "21px", backgroundColor: "rgb(243, 243, 243)",
      borderTopLeftRadius: "12px", borderTopRightRadius: "12px",
      borderBottomLeftRadius: "12px", borderBottomRightRadius: "12px",
      getPropertyValue: name => node.style.getPropertyValue(name) || values[name] || inherited.getPropertyValue(name),
    };
  };
  const source = formatted ? animated(element("div")) : el.ta;
  if (formatted) {
    source.innerHTML = "<div><b>Invented formatted draft.</b></div>";
    el.box.appendChild(source);
    context.ComposeFormat = { fieldOf: () => ({ formatted: () => true, view: { scrollDOM: source } }) };
  }
  el.ta.value = "Invented draft.";
  rect(source, 20, 300, 300, 60);
  source.isConnected = true;
  function insert(text = "Invented sent words.") {
    const item = context.sentLaunch(el, text, "/invented");
    rect(el.sent!, 150, 210, 170, 45);
    el.sent!.isConnected = true;
    const rows = el.sent!.querySelectorAll(".answmsg");
    for (const row of rows) { row.isConnected = true; rect(row, 160, 220, 150, 21); }
    rect(el.sent!.querySelector(".answclip")!, 160, 220, 150, 21);
    return item;
  }
  return { ...s, el, source, body, insert, shell: () => body.querySelector(".sentmorph") };
}
function rect(node: AnsweredPanelElement, left: number, top: number, width: number, height: number, scale = 1) {
  node.rect = { left, top, width, right: left + width, bottom: top + height };
  node.offsetWidth = width / scale; node.offsetHeight = height / scale;
}

test("send morph starts at the typed field, carries one copy of the words at full strength, tracks its seat and hands off a frame after landing", () => {
  for (const formatted of [false, true]) {
    const s = motionScene(formatted), { context, el, source, frame } = s;
    const motion = context.armSentMotion(el);
    const shell = s.shell();
    assert.ok(shell);
    // the box the clips cut out at a moment of the flight, ms from the press
    const at: (ms: number) => ReturnType<typeof drawn> = ms => drawn(shell as SentFlightDrawnShell, ms);
    assert.equal(at(0).left, 20);
    assert.equal(at(0).top, 300);
    assert.equal(at(0).width, 300);
    assert.equal(shell.getAttribute("aria-hidden"), "true");
    const item = s.insert();
    motion.play();
    assert.equal(el.sent!.classList.contains("arrive"), false, "two entrances own the same bubble");
    assert.equal(el.sent!.style.opacity, "0", "real bubble must hold its layout while hidden");
    // before the first frame: the start box, the typing box itself, which
    // compresses into the bubble from there
    assert.equal(at(0).left, 20);
    assert.equal(at(0).top, 300);
    assert.equal(at(0).width, 300, "the start box is not the typing box's width");
    assert.equal(at(0).height, 60, "the start box is not the typing box's height");
    assert.equal(!!shell.querySelector(".sentmorph-source"), false, "the typed words fly as a second copy");
    assert.equal(shell.querySelector(".sentmorph-target")!.style.opacity, "1");
    // the first frame drawn is a frame into the flight: ms below are from the press
    frame(1000 / 60);
    frame(140);
    assert.equal(shell.querySelector(".sentmorph-target")!.style.opacity, "1");
    frame(240);
    assert.equal(shell.querySelector(".sentmorph-target")!.style.opacity, "1");
    context.sentLanded(el, item);
    assert.equal(el.sent!.dataset.tag, "Delivered");
    assert.equal(el.sent!.dataset.mark, undefined, "receipt must wait until the hidden bubble is visible");
    rect(el.sent!, 140, 190, 180, 45);
    frame(400);
    assert.ok(s.shell(), "the flight landed before its 650ms");
    assert.equal(el.sent!.dataset.mark, undefined, "receipt must wait until the hidden bubble is visible");
    frame(650);
    assert.ok(Math.abs(at(650).top - 190) < 1e-9, "flight aimed at a stale seat");
    assert.ok(Math.abs(at(650).width - 180) < 1e-9);
    assert.equal(shell.querySelector(".sentmorph-target")!.style.opacity, "1");
    assert.ok(s.shell(), "landing frame was removed before painting");
    frame(667);
    assert.equal(s.shell(), null);
    assert.equal(el.sent!.style.opacity, "");
    assert.equal(el.sent!.dataset.mark, "Delivered");
    assert.equal(el.sent!.classList.contains("markin"), true);
    assert.equal(el.sentMotion, null);
    assert.equal(source.style.opacity, "", "flight changed the live editor");
  }
});

test("send morph shifts the bubbles standing on its own curve without replaying their entrance", () => {
  const s = motionScene(), { context, el, frame } = s;
  s.insert("Invented older message.");
  const older = el.sent!, first = older.querySelector(".answmsg")!;
  let animation: AnsweredPanelGlide | undefined;
  older.animate = (keys, options) => {
    animation = { keys, options, cancelled: false, cancel() { this.cancelled = true; } };
    return animation;
  };
  rect(older, 150, 210, 170, 45, .5);
  const motion = context.armSentMotion(el);
  s.insert("Invented newer message.");
  assert.notEqual(el.sent, older, "the later send went into the bubble standing");
  // the new bubble under it pushes the one standing up
  rect(older, 150, 180, 170, 45, .5);
  motion.play();
  assert.equal(animation!.keys[0].transform!.trim(), "translate(0px,60px)", "viewport shift was not converted to local scale");
  assert.equal(animation!.options.duration, 340, "the glide is not the iPhone's length");
  assert.equal(animation!.options.easing, "cubic-bezier(.24,.1,.15,1)", "the glide is not the iPhone's curve");
  assert.equal(older.querySelector(".answmsg"), first);
  assert.equal(first.style.opacity, "", "an existing row was hidden");
  assert.equal(older.style.opacity, "", "an existing bubble was hidden");
  assert.equal(el.sent!.style.opacity, "0", "the new bubble showed under its own flight");
  frame(1000 / 60); frame(650); frame(667);
  assert.equal(animation!.cancelled, true);
  assert.equal(s.shell(), null);
});

test("send morph lands a later send whole on a bubble of its own, never on a row of the bubble standing", () => {
  // the flight is the first send's to the letter, only its seat is new: the
  // later message's own bubble under the one standing
  const s = motionScene(), { context, el, frame } = s;
  s.insert("Invented first message.");
  const older = el.sent!, oldRow = older.querySelector(".answmsg")!;
  const motion = context.armSentMotion(el);
  s.insert("Invented second message.");
  const fresh = el.sent!;
  assert.notEqual(fresh, older, "the later send has no bubble of its own");
  assert.equal(older.querySelectorAll(".answmsg").length, 1, "the later send went into the bubble standing");
  rect(fresh, 150, 262, 170, 45);
  motion.play();
  frame(1000 / 60);
  frame(320);
  assert.equal(s.shell()!.querySelector(".sentmorph-target")!.style.opacity, "1");
  assert.equal(s.shell()!.style.opacity, "", "the box fades");
  assert.equal(oldRow.style.opacity, "", "a row of the bubble standing was hidden");
  frame(650);
  const landed = drawn(s.shell() as SentFlightDrawnShell, 650);
  assert.ok(Math.abs(landed.top - 262) < 1e-9, "the box did not land on the new bubble");
  assert.ok(Math.abs(landed.height - 45) < 1e-9, "the box did not land whole");
  assert.deepEqual([landed.words.x, landed.words.y, landed.words.k, landed.words.ky].map(v => Math.round(v * 1e9) / 1e9), [0, 0, 1, 1],
    "the words did not land on the new bubble's own place");
  frame(667);
  assert.equal(s.shell(), null);
  assert.equal(fresh.style.opacity, "");
  assert.equal(older.style.opacity, "");
});

test("send morph never glides the answer, even when something moved it while the first panel took room", () => {
  // the answer stands still under the bubbles; nothing the send does gives it
  // a glide of its own
  const s = motionScene(), { context, el, frame } = s;
  el.reply.isConnected = true;
  rect(el.reply, 20, 70, 300, 120);
  let shift: AnsweredPanelGlide | null = null;
  el.reply.animate = (keys, options) => {
    shift = { keys, options, cancel() {} };
    return shift;
  };
  const motion = context.armSentMotion(el);
  s.insert();
  rect(el.reply, 20, 50, 300, 120);
  motion.play();
  assert.equal(shift, null, "the answer glided with the send");
  frame(1000 / 60); frame(650); frame(667);
  assert.equal(s.shell(), null);
  assert.equal(shift, null);
});

test("send morph cleans an unplayed send and preserves a preexisting inline opacity", () => {
  const s = motionScene();
  s.context.armSentMotion(s.el);
  s.context.dropSent(s.el);
  assert.equal(s.shell(), null);
  const motion = s.context.armSentMotion(s.el);
  s.insert();
  s.el.sent!.style.setProperty("opacity", ".8", "important");
  motion.play(); motion.cancel();
  assert.equal(s.el.sent!.style.getPropertyValue("opacity"), ".8");
  assert.equal(s.el.sent!.style.getPropertyPriority("opacity"), "important");
});

test("send morph cancels cleanly on removal, hiding and a changed motion preference", () => {
  for (const reason of ["remove", "hide", "reduce"]) {
    const s = motionScene(), { context, el, frame } = s;
    const first = context.armSentMotion(el);
    s.insert(); first.play(); frame(100);
    const panel = el.sent!;
    if (reason === "remove") context.dropSent(el);
    else {
      if (reason === "hide") panel.hidden = true;
      else context.stillness = true;
      frame(150);
    }
    assert.equal(s.shell(), null, reason);
    assert.equal(panel.style.opacity, "", reason + " left real content hidden");
    assert.equal(panel.classList.contains("sentflight"), false, reason);
    assert.equal(el.sentMotion, null, reason);
  }
  const s = motionScene();
  s.context.stillness = true;
  assert.equal(s.context.armSentMotion(s.el), null);
  assert.equal(s.shell(), null);
});

test("send morph keeps an earlier flight in the air through a rapid second send", () => {
  const s = motionScene(), { context, el, frame } = s;
  const first = context.armSentMotion(el);
  // the first flight's first frame is drawn at 1/60s, so its ms are from its press
  s.insert("Invented first flight."); first.play(); frame(1000 / 60); frame(100);
  const firstShell = s.shell()!, top = drawn(firstShell as SentFlightDrawnShell, 100).top;
  context.performance.now = () => 100;
  const firstBubble = el.sent!;
  const second = context.armSentMotion(el);
  assert.equal(firstShell.parentNode, s.body, "second send removed an unfinished flight");
  assert.equal(drawn(firstShell as SentFlightDrawnShell, 100).top, top, "second send teleported the first bubble");
  assert.equal(firstBubble.style.opacity, "0", "second send exposed the first bubble at its destination");
  const item = s.insert("Invented second flight."); second.play();
  const secondBubble = el.sent!;
  assert.notEqual(secondBubble, firstBubble, "the second send has no bubble of its own");
  // the second is Delivered while the first is still on its way: two places,
  // two bubbles, and each word waits for its own bubble's landing. its first
  // frame is drawn at 116.7, a frame after its press at 100
  context.sentLanded(el, item);
  assert.equal(s.body.querySelectorAll(".sentmorph").length, 2);
  frame(100 + 1000 / 60);
  frame(650); frame(667);
  assert.equal(firstShell.parentNode, null);
  assert.equal(firstBubble.style.opacity, "");
  assert.equal(secondBubble.style.opacity, "0", "first landing exposed the second bubble early");
  assert.equal(secondBubble.classList.contains("sentflight"), true);
  assert.equal(secondBubble.dataset.mark, undefined, "receipt must wait until its own flight lands");
  frame(750); frame(767);
  assert.equal(s.shell(), null);
  assert.equal(secondBubble.style.opacity, "");
  assert.equal(secondBubble.classList.contains("sentflight"), false);
  assert.equal(secondBubble.dataset.mark, "Delivered");
  assert.equal(context.sentPanels(el).length, 2, "a Delivered bubble joined one still on its way");
  assert.equal(el.sentMotions!.size, 0);
});

// the board can save other words than the ones typed ("Replace curse words",
// _curse_free in server.py), and the reading behind the send brings them while
// the send is still in the air. the send is found by the operation id it went
// under (pendingOps), so it keeps its flight and its bubble, as a send whose
// words came back the same does, and lands showing the words as saved
test("a send the board saves with other words keeps its flight and its bubble, and lands on the saved words", () => {
  const typed = "Invented words, damn it.", saved = "Invented words, [expletive] it.";
  for (const ops of [true, false]) {
    const s = motionScene(), { context, el, frame } = s;
    // a message already standing, Delivered, where the new one will stand
    const older = s.insert("Invented older message.");
    context.sentLanded(el, older);
    const olderBubble = el.sent;
    const motion = context.armSentMotion(el);
    const item = s.insert(typed);
    const bubble = el.sent!;
    rect(olderBubble!, 150, 150, 170, 45);
    motion.play();
    frame(1000 / 60); frame(60);
    context.sentLanded(el, item);
    // the reading the landing asks for: the words as the board kept them
    const reading = { pendingTexts: [older.text, ops ? saved : typed], pendingStates: ["sent", "sent"],
                      ...(ops ? { pendingOps: [older.op, item.op] } : {}) };
    el.sentItems = context.sentFrom(reading);
    context.syncSent(el, el.sentItems);
    const why = ops ? "saved words" : "same words";
    assert.deepEqual([...context.sentPanels(el)], [olderBubble, bubble], why + ": the reading took the send out of its bubble");
    assert.equal(bubble.parentNode, el.sentwrap, why + ": the bubble the send flies to was dropped");
    assert.ok(s.shell(), why + ": the reading cut the flight off");
    assert.equal(bubble.classList.contains("sentflight"), true, why + ": the bubble showed under its own flight");
    assert.equal(bubble.style.opacity, "0", why + ": the bubble showed under its own flight");
    assert.deepEqual([...context.sentRows(olderBubble!)].map(row => row.dataset.text), [older.text],
      why + ": the send joined the bubble standing at once");
    assert.deepEqual([...context.sentRows(bubble)].map(row => row.dataset.text), [ops ? saved : typed],
      why + ": the bubble does not hold the words as saved");
    frame(300); frame(650); frame(667);
    assert.equal(s.shell(), null, why + ": the flight did not land");
    assert.equal(bubble.style.opacity, "", why);
    assert.equal(bubble.classList.contains("sentflight"), false, why);
    assert.deepEqual([...context.sentRows(bubble)].map(row => row.dataset.text), [ops ? saved : typed], why);
  }
});

// a dictated send whose saved words the page works out at the press flies from
// a copy of its bubble laid out with the typed words (sentTyped) to the bubble
// with the saved ones, and both copies wear the microphone before the first
// word, as the bubble does. the typed copy drawn without it stood its first
// line a microphone's width to the left, so on a dictated send with a curse
// word in it the words of that line started on top of the bubble's microphone
// and slid over off it, and a word pushed off the line rolled down
test("a dictated send whose saved words differ flies from the typed words with the microphone before them", () => {
  const typed = "Invented words, damn it.", saved = "Invented words, [expletive] it.";
  const s = motionScene(), { context, el, run } = s;
  run(`SENT_CURSES.on = true; SENT_CURSES.words = curseWords({ anywhere: [], alone: ["damn"], never: [],
    endings: [], infixes: [], tag: "[expletive]", linkTag: "[expletive]" })`);
  try {
    const motion = context.armSentMotion(el);
    const item = context.sentLaunch(el, typed, "/invented", true);
    assert.equal(item.saved, saved, "the page did not work out the saved words at the press");
    rect(el.sent!, 150, 210, 170, 45);
    el.sent!.isConnected = true;
    for (const row of el.sent!.querySelectorAll(".answmsg")) { row.isConnected = true; rect(row, 160, 220, 150, 21); }
    rect(el.sent!.querySelector(".answclip")!, 160, 220, 150, 21);
    const row = el.sent!.querySelector(".answmsg")!;
    assert.ok(row.classList.contains("dictated") && row.querySelector(".answvia"), "the bubble does not wear the microphone");
    motion.play();
    const copies = s.shell()!.querySelector(".sentmorph-target")!.children;
    assert.equal(copies.length, 2, "the flight does not start on a copy of the typed words");
    const words = (copy: AnsweredPanelElement) => textsOf(copy.querySelector(".answmsg")!).map(one => one.textContent).join("");
    assert.match(words(copies[0]), /damn/, "the first copy is not the typed words");
    assert.match(words(copies[1]), /\[expletive\]/, "the second copy is not the saved words");
    assert.ok(copies[0].querySelector(".answmsg .answvia"), "the typed words' copy lost the microphone, so its first line stands over it");
    assert.ok(copies[1].querySelector(".answmsg .answvia"), "the saved words' copy lost the microphone");
    // the bubble itself has its own row back, microphone and all
    assert.equal(row.querySelectorAll(".answvia").length, 1);
    assert.ok(row.parentNode, "the bubble's row was taken out");
  } finally {
    run(`Object.assign(SENT_CURSES, { on: false, words: null, switch: null })`);
  }
});

// ---- one bubble for each send, and the merge ------------------------------------------
// the person's rule: a new message goes as
// a bubble of its own and joins the one above it only once the two stand in the
// same place, not delivered, Delivered or Read: the word under the earlier one
// fades out, and the moment it is gone the earlier bubble falls into the new
// one while the word comes in under it. the seat is laid out by hand, one bubble
// over the next, so the merge runs on its own clocks and frames; a seat left
// unlaid is one not on screen, where the two become one at once
const W = ["Invented first.", "Invented second.", "Invented third."];
const at = (text: string, stage: string) => ({ text, stage });
function seatScene() {
  const s = motionScene();
  const bubbles = () => s.context.sentPanels(s.el);
  const lay = () => {
    let top = 300;
    for (const panel of bubbles()) {
      panel.isConnected = true;
      rect(panel, 150, top, 170, 45);
      for (const row of panel.querySelector(".answstack")!.children) { row.isConnected = true; rect(row, 168, top + 12, 134, 21); }
      rect(panel.querySelector(".answclip")!, 168, top + 12, 134, 21);
      top += 62;
    }
    s.el.sentwrap.isConnected = true;
    rect(s.el.sentwrap, 0, 300, 390, Math.max(1, top - 300));
    // and the card on show, its answer laid out over the seat
    s.el.replyview.rect = { top: 100, bottom: 700 };
  };
  const draw = (list: AnsweredPanelSentItem[], arrive?: boolean) => { s.context.syncSent(s.el, list, arrive); lay(); };
  // the merge's own lengths, read off the script
  const merge = Object.fromEntries(["OUT_MS", "IN_MS", "MS"].map(k => [k, s.run("MERGE_" + k)]));
  return { ...s, bubbles, lay, draw, merge };
}
const marks: (panels: Iterable<AnsweredPanelElement>) => string[] = panels => [...panels].map(panel => panel.dataset.mark || "");

test("a second message stands in a bubble of its own, and joins only once it stands where the first stands, its word moving down first", () => {
  const s = seatScene(), { context, el, ringFor, frame, bubbles, draw } = s;
  draw([at(W[0], "sent")]);
  const [first] = bubbles();
  assert.deepEqual(marks(bubbles()), ["Delivered"]);
  // sent, not yet saved by the board: its own bubble, faded, under the Delivered one
  draw([at(W[0], "sent"), at(W[1], "local")], true);
  assert.equal(bubbles().length, 2, "the second message went into the first bubble");
  const second = bubbles()[1];
  assert.equal(bubbles()[0], first);
  assert.equal(second.classList.contains("undelivered"), true);
  assert.deepEqual(marks(bubbles()), ["Delivered", ""]);
  assert.equal(el.sentMerge || null, null, "bubbles standing in two places began to merge");
  // the board has it: the two stand in one place. the word under the first goes
  // out, gently, while nothing new stands under the second
  draw([at(W[0], "sent"), at(W[1], "sent")]);
  assert.equal(el.sentMerge!.stage, "move", "two bubbles both Delivered did not begin to merge");
  assert.equal(bubbles().length, 2, "the bubbles joined before the word moved");
  assert.ok(first.classList.contains("markout") && first.classList.contains("markmove"), "the first word does not go out gently");
  assert.equal(second.dataset.mark, undefined, "a word stood under the second while the first was still going");
  assert.ok(first.classList.contains("coalesce"), "the refresh does not wait out the merge");
  // a new answer landing now waits for this merge, and the page draws its cards
  // again on the frame the merge ends (turnWaits)
  let again = 0;
  context.turnAgain = () => { again++; };
  s.run("turnAgain = () => globalThis.turnAgain()");
  assert.equal(context.turnWaits(el), true, "a page turn would cut the merge short");
  assert.equal(context.turnWaits(el), true, "a second pass while the merge runs did not wait");
  // the moment the word is gone the first falls into the second, and the word
  // comes in under it on the mark's own run as it falls
  ringFor(s.merge.OUT_MS);
  assert.equal(el.sentMerge!.stage, "merge", "the first did not start to fall as its word went");
  assert.equal(bubbles().length, 1, "the two did not become one");
  assert.equal(bubbles()[0], first, "the joined bubble is not the first one");
  assert.deepEqual(first.querySelector(".answstack")!.children.map(row => row.dataset.text), [W[0], W[1]]);
  const layer = first.querySelector(".sentgoo");
  assert.ok(layer, "the merge has no layer to draw in");
  assert.equal(first.style.visibility, "hidden", "the joined bubble showed before the merge was drawn");
  assert.equal(layer.style.visibility, "visible");
  const word = layer.querySelector(".sentgoo-mark")!;
  assert.equal(word.textContent, "Delivered", "the word under the two is not the moved one");
  assert.ok(word.classList.contains("markin"), "the word did not come in under the second as the first fell");
  // the first frame drawn is the two bubbles as they stood, two shapes with their own corners
  const face = layer.querySelector(".sentgoo-face")!;
  assert.equal((face.style.clipPath!.match(/M/g) || []).length, 2);
  assert.equal((face.style.clipPath!.match(/A/g) || []).length, 8);
  frame(500);
  assert.ok(first.querySelector(".sentgoo"), "the merge landed half way");
  frame(s.merge.MS);
  frame(s.merge.MS + 17);
  assert.equal(el.sentMerge, null);
  assert.equal(first.querySelector(".sentgoo"), null, "the merge's layer stayed");
  assert.equal(el.sentwrap.querySelector(".sentgoo-ground"), null, "the seat's ground stayed");
  assert.equal(first.style.visibility, "", "the joined bubble stayed hidden");
  assert.equal(first.classList.contains("coalesce"), false);
  assert.deepEqual(marks(bubbles()), ["Delivered"], "the joined bubble lost its word");
  frame(s.merge.MS + 34);
  assert.equal(again, 1, "the page was not drawn again once the merge ended");
  assert.equal(context.turnWaits(el), false, "the new answer still waited after the merge ended");
});

test("two bubbles standing in different places never merge, each keeping its own word, and join the moment they match", () => {
  const s = seatScene(), { context, el, pending, bubbles, draw } = s;
  draw([at(W[0], "delivered")]);
  draw([at(W[0], "delivered"), at(W[1], "local")], true);
  // Read over not delivered, then Read over Delivered: two bubbles, two words
  for (const stage of ["local", "sent"]) {
    draw([at(W[0], "delivered"), at(W[1], stage)]);
    assert.equal(bubbles().length, 2, `Read and ${stage} joined`);
    assert.equal(el.sentMerge || null, null, `Read and ${stage} began to merge`);
    assert.ok(!bubbles().some(one => one.classList.contains("markmove")), "a word moved between bubbles that differ");
    // every clock let go changes nothing
    for (const timer of pending()) timer.fn();
    assert.equal(bubbles().length, 2);
  }
  assert.deepEqual(marks(bubbles()), ["Read", "Delivered"]);
  // not delivered under Delivered stays two as well
  const t = seatScene();
  t.draw([at(W[0], "sent")]);
  t.draw([at(W[0], "sent"), at(W[1], "local")], true);
  t.draw([at(W[0], "sent"), at(W[1], "local")].map(m => ({ ...m, state: "pending" })));
  for (const timer of t.pending()) timer.fn();
  assert.equal(t.bubbles().length, 2, "Delivered and not delivered joined");
  // both Read: the words go, and the first falls into the second under Read
  draw([at(W[0], "delivered"), at(W[1], "read")]);
  assert.equal(el.sentMerge!.stage, "move", "two bubbles both Read did not begin to merge");
  const [first, second] = bubbles();
  assert.ok(first.classList.contains("markout") && second.classList.contains("markout"),
    "Read under the first and Delivered under the second do not both go out");
  s.ringFor(s.merge.OUT_MS);
  assert.equal(el.sentMerge!.stage, "merge");
  assert.deepEqual(marks(bubbles()), ["Read"]);
  assert.equal(first.querySelector(".sentgoo-mark")!.textContent, "Read");
});

test("a move whose bubbles stop matching before the fall gives each its own word back and merges nothing", () => {
  const s = seatScene(), { context, el, ringFor, bubbles, draw } = s;
  draw([at(W[0], "sent")]);
  draw([at(W[0], "sent"), at(W[1], "local")], true);
  draw([at(W[0], "sent"), at(W[1], "sent")]);
  assert.equal(el.sentMerge!.stage, "move");
  // an agent picks up the second while the first word is going: Delivered over Read
  draw([at(W[0], "sent"), at(W[1], "delivered")]);
  ringFor(s.merge.OUT_MS);
  assert.equal(el.sentMerge, null);
  assert.equal(bubbles().length, 2, "bubbles that no longer match were merged");
  assert.deepEqual([...bubbles()].map(one => one.dataset.tag), ["Delivered", "Read"]);
  assert.equal(bubbles()[0].dataset.mark, "Delivered", "the first bubble's word did not come back");
  assert.ok(!bubbles().some(one => one.classList.contains("coalesce")));
});

test("a reader who asked for no motion sees the two become one the moment they match, with nothing moving", () => {
  const s = seatScene(), { context, el, pending, bubbles, draw } = s;
  context.stillness = true;
  draw([at(W[0], "sent")]);
  draw([at(W[0], "sent"), at(W[1], "local")], true);
  assert.equal(bubbles().length, 2, "a message not yet saved joined a Delivered bubble");
  draw([at(W[0], "sent"), at(W[1], "sent")]);
  assert.equal(bubbles().length, 1, "the two stayed apart against the rule");
  const [one] = bubbles();
  assert.deepEqual(one.querySelector(".answstack")!.children.map(row => row.dataset.text), [W[0], W[1]]);
  assert.equal(one.dataset.mark, "Delivered");
  assert.equal(el.sentMerge || null, null, "a merge ran against the setting");
  assert.equal(one.querySelector(".sentgoo"), null, "a merge was drawn against the setting");
  for (const name of ["markout", "markmove", "markin", "coalesce"])
    assert.equal(one.classList.contains(name), false, `the joined bubble wears ${name}`);
  assert.ok(!pending().some(t => t.ms === s.merge.OUT_MS), "a merge's clock stands behind a merge that did not run");
});

test("a bubble once joined stays one, whatever its messages do next", () => {
  const { context } = sandbox();
  const el = fullCard("c1");
  context.syncSent(el, [at(W[0], "local")], true);
  context.syncSent(el, [at(W[0], "local"), at(W[1], "local")], true);
  // the seat is not on screen, so the two not yet delivered become one at once
  assert.equal(context.sentPanels(el).length, 1);
  // the first lands, the second not yet: the bubble stays one, saying Delivered
  context.syncSent(el, [at(W[0], "sent"), at(W[1], "local")]);
  assert.equal(context.sentPanels(el).length, 1, "a joined bubble came apart");
  assert.equal(el.sent!.dataset.tag, "Delivered");
  assert.deepEqual(stagesOf(el.sent!), [false, true]);
  // a third, Delivered: the bubble stands where its newest message stands, not
  // yet delivered, so the third stands apart until the second lands
  context.syncSent(el, [at(W[0], "sent"), at(W[1], "local"), at(W[2], "sent")]);
  assert.equal(context.sentPanels(el).length, 2);
  context.syncSent(el, [at(W[0], "sent"), at(W[1], "sent"), at(W[2], "sent")]);
  assert.equal(context.sentPanels(el).length, 1);
});

// a send flown into its seat the way a page sends it: armed, drawn as an
// arrival, played and flown to its landing at 650ms. board is what the board
// says of the messages while the send is in the air, drawn as a reading
function flySecond(s: ReturnType<typeof seatScene>, after: AnsweredPanelSentItem[], board?: AnsweredPanelSentItem[]) {
  const motion = s.context.armSentMotion(s.el);
  s.draw(after, true);
  motion.play();
  s.frame(1000 / 60);
  if (board) s.draw(board);
  s.frame(650);
  s.frame(667);
}
// where a copy of words stands in the merge's layer
const shifted: (node: AnsweredPanelElement) => number = node => Number(/translate\([^,]+px,([^)]+)px\)/.exec(node.style.transform)![1]);
// the seat laid out the way the pages lay it out, up from its foot: a bubble of
// one message 45px tall, a joined one cut to its preview at 87px, its rows 42px
// apart, 26px between two bubbles (the word's room and the step), and laid out
// again the moment two bubbles join, as a browser would before the merge reads it
function fallScene() {
  const s = seatScene(), { context, el, bubbles } = s;
  const lay = () => {
    let foot = 480;
    const panels = bubbles();
    for (let i = panels.length - 1; i >= 0; i--) {
      const panel = panels[i], rows = context.sentRows(panel);
      const height = rows.length > 1 ? 87 : 45, top = foot - height;
      panel.isConnected = true;
      rect(panel, 150, top, 170, height);
      rows.forEach((row, n) => { row.isConnected = true; rect(row, 168, top + 12 + 42 * n, 134, 21); });
      rect(panel.querySelector(".answclip")!, 168, top + 12, 134, Math.min(height - 24, 52));
      foot = top - 26;
    }
    el.sentwrap.isConnected = true;
    rect(el.sentwrap, 0, foot + 26, 390, Math.max(1, 480 - foot - 26));
    el.replyview.rect = { top: 100, bottom: 700 };
  };
  const join = context.sentJoin;
  context.sentJoin = (...args) => { join(...args); lay(); };
  const draw = (list: AnsweredPanelSentItem[], arrive?: boolean) => { context.syncSent(el, list, arrive); lay(); };
  return { ...s, lay, draw };
}

test("the earlier bubble starts to fall the moment the word under it has faded, and only it moves", () => {
  const s = fallScene(), { context, el, bubbles, pending, ringFor, frame } = s;
  s.draw([at(W[0], "sent")]);
  const [first] = bubbles();
  // the second is Delivered while it flies: two bubbles both Delivered once it lands
  flySecond(s, [at(W[0], "sent"), at(W[1], "local")], [at(W[0], "sent"), at(W[1], "sent")]);
  assert.equal(bubbles().length, 2);
  assert.equal(el.sentMerge!.stage, "move", "the two did not begin to join as the second landed");
  assert.ok(first.classList.contains("markout") && first.classList.contains("markmove"), "the first word is not fading out");
  // one clock, the word's own fade (the sheet's 300ms), and nothing falls before it rings
  assert.deepEqual(pending().filter(t => t.ms >= s.merge.OUT_MS && t.ms <= 1000).map(t => t.ms), [s.merge.OUT_MS]);
  assert.equal(first.querySelector(".sentgoo"), null, "the first fell while its word was still there");
  ringFor(s.merge.OUT_MS);
  assert.equal(first.classList.contains("markout"), false, "the word is still going as the first falls");
  assert.equal(el.sentMerge!.stage, "merge", "the first did not start to fall as its word went");
  // the first frame is the two where they stood; a frame later the first is on its way down and the second has not moved
  const [upper, lower] = first.querySelectorAll(".sentgoo .sentgoo-words");
  const from = shifted(upper), stays = shifted(lower);
  frame(50);
  assert.ok(shifted(upper) > from, "the first had not started down 50ms after its word went");
  for (const ms of [100, 300, 500, 700, 800]) {
    frame(ms);
    assert.equal(shifted(lower), stays, `the second's words moved at ${ms}ms`);
  }
  frame(s.merge.MS);
  frame(s.merge.MS + 17);
  assert.ok(el.sentMerge === null, "the fall did not land");
  assert.equal(bubbles().length, 1);
  assert.deepEqual(marks(bubbles()), ["Delivered"]);
});

test("the answer's band comes down with the falling bubble's head rather than dropping on the fall's first frame", () => {
  const s = fallScene(), { context, el, ringFor, frame } = s;
  // what the page measures: the depth of the answer the seat stands over, from
  // an answer whose foot is at 600, and what it writes, which sentBand says
  const measured = () => 600 - el.sentwrap.rect!.top;
  const written: [number, number][] = [];
  el.sentRoom = () => { if (el.sentwrap.rect) written.push([measured(), context.sentBand(el, measured())]); };
  s.draw([at(W[0], "sent")]);
  flySecond(s, [at(W[0], "sent"), at(W[1], "local")], [at(W[0], "sent"), at(W[1], "sent")]);
  const before = context.sentBand(el, measured());
  written.length = 0;
  ringFor(s.merge.OUT_MS);
  // the seat already stands at its joined height, lower by the whole fall
  const fall = before - measured();
  assert.ok(fall > 20, `the seat did not come down for the fall (${fall}px)`);
  assert.ok(written.length, "the page was not told of the band as the fall began");
  assert.equal(written.at(-1)![1], before, "the band dropped the whole fall on its first frame");
  let last = before;
  for (let ms = 17; ms <= 1000; ms += 17) {
    frame(ms);
    const band = written.at(-1)![1];
    assert.ok(band <= last && band >= measured(), `the band went back up or past the seat at ${ms}ms`);
    assert.ok(last - band <= 4, `the band dropped ${last - band}px in one frame at ${ms}ms`);
    last = band;
  }
  frame(s.merge.MS);
  assert.equal(written.at(-1)![1], measured(), "the band is not the joined seat's on the fall's last frame");
  frame(s.merge.MS + 17);
  assert.ok(el.sentMerge === null, "the fall did not land");
  assert.equal(context.sentBand(el, measured()), measured(), "the band is still held once the fall has landed");
});

// ---- the joined bubble's cut, fuzz and arrow stand still through a merge -----------------
// the stand-in lays nothing out, so which bubble is cut is written by hand, as a
// browser's measure would set it: the earlier bubble cut or not (topCut), the
// later one cut or not (bottomCut), and the joined one always, its cut 40px deep
// from 12px under its head, so 35px over its foot (the joined bubble stands at
// 393 to 480)
const JOINED_TOP = 393, JOINED_CUT = 12 + 40;
function cutScene(topCut: boolean, bottomCut: boolean) {
  const s = fallScene(), { context, el, bubbles } = s;
  const join = context.sentJoin;
  context.sentJoin = (one, a, b) => {
    join(one, a, b);
    a.classList.add("more");
    const clip = a.querySelector(".answclip")!;
    rect(clip, clip.rect!.left!, clip.rect!.top, clip.rect!.width!, 40);
  };
  const cut = (panel: AnsweredPanelElement, on: boolean) => panel.classList.toggle("more", on);
  s.draw([at(W[0], "sent")]);
  cut(bubbles()[0], topCut);
  flySecond(s, [at(W[0], "sent"), at(W[1], "local")], [at(W[0], "sent"), at(W[1], "sent")]);
  cut(bubbles()[0], topCut);
  cut(bubbles()[1], bottomCut);
  s.ringFor(s.merge.OUT_MS);
  assert.equal(el.sentMerge!.stage, "merge");
  const layer = bubbles()[0].querySelector(".sentgoo")!;
  const kid: (name: string) => AnsweredPanelElement | undefined = name => layer.children.find(one => one.classList.contains(name));
  const win = kid("sentgoo-cut")!, fuzz = kid("sentgoo-fuzz")!, strip = kid("answfoot")!;
  // the line the words go under, in the joined bubble's own px
  const line = () => parseFloat(win.style.top!) + parseFloat(win.style.height) -
    Number(/^inset\(0 0 ([-\d.e]+)px 0\)$/.exec(win.style.clipPath!)![1]);
  // the copies of the earlier and the later words, told by their words (the
  // joined bubble's copy carries both)
  const copyOf: (text: string) => AnsweredPanelElement | undefined = text => layer.querySelectorAll(".sentgoo-words").find(one =>
    one.querySelectorAll(".answmsg").map(row => row.dataset.text).join("|") === text);
  const copies = [copyOf(W[0])!, copyOf(W[1])!];
  assert.ok(copies.every(Boolean), "a bubble's words are not drawn in the merge");
  return { ...s, layer, win, fuzz, strip, line, copies };
}

test("a joined bubble that is cut keeps the later bubble's arrow and fuzz exactly where they stood, the whole way", () => {
  for (const topCut of [false, true]) {
    const s = cutScene(topCut, true), { frame, win, fuzz, strip, line, copies } = s;
    assert.ok(win && fuzz && strip, "the merge draws no cut, fuzz or arrow of its own");
    const [, later] = copies;
    // the later bubble's own fuzz and arrow give way to the ones that stand still
    assert.equal(later.querySelector(".answfoot")!.style.visibility, "hidden", "the later copy still carries its arrow");
    assert.equal(later.querySelector(".answclip")!.style.getPropertyValue("--answ-shade"), "0",
      "the later copy still carries its fuzz");
    const first = { line: line(), strip: strip.style.top, fuzz: fuzz.style.top };
    assert.equal(first.line, JOINED_CUT, "the words do not go under the joined bubble's cut");
    assert.equal(parseFloat(first.strip!), JOINED_CUT, "the arrow does not stand in the joined bubble's strip");
    for (let ms = 17; ms <= s.merge.MS; ms += 17) {
      frame(ms);
      assert.equal(strip.style.opacity, "1", `the arrow faded at ${ms}ms`);
      assert.equal(fuzz.style.opacity, "1", `the fuzz faded at ${ms}ms`);
      assert.equal(strip.style.top, first.strip, `the arrow moved at ${ms}ms`);
      assert.equal(fuzz.style.top, first.fuzz, `the fuzz moved at ${ms}ms`);
      assert.equal(line(), first.line, `the cut moved at ${ms}ms`);
    }
  }
});

test("every copy of words a merge draws stands in a window cut at the joined bubble's cut, so none is drawn over its arrow or under it", () => {
  for (const [topCut, bottomCut] of [[false, false], [false, true], [true, true]]) {
    const s = cutScene(topCut, bottomCut), { frame, win, line, copies } = s;
    for (const copy of copies) assert.ok(copy.parentNode === win, "a copy of words is drawn outside the window");
    let last = Infinity;
    for (let ms = 17; ms <= s.merge.MS; ms += 17) {
      frame(ms);
      assert.ok(line() <= last + 1e-9, `the cut went down at ${ms}ms`);
      last = line();
    }
    assert.ok(Math.abs(line() - JOINED_CUT) < 1e-9, "the words do not stand under the joined cut once landed");
  }
});

test("over a later bubble that was not cut, the joined arrow comes in only once the cut has cleared it, and is whole on landing", () => {
  const s = cutScene(false, false), { frame, strip, fuzz, line } = s;
  assert.equal(strip.style.opacity, "0", "an arrow stood under a bubble that had none");
  assert.equal(fuzz.style.opacity, "0", "fuzz stood on a bubble that had none");
  // the arrow's head stands half the strip under the strip's head, less half the
  // arrow's own height, which the stand-in gives none
  const head = JOINED_CUT + (87 - JOINED_CUT) / 2;
  let last = 0;
  for (let ms = 17; ms <= s.merge.MS; ms += 17) {
    frame(ms);
    const shown = Number(strip.style.opacity);
    assert.ok(shown >= last - 1e-12, `the arrow went back at ${ms}ms`);
    if (shown > 0) assert.ok(line() <= head + 1e-9, `the arrow showed at ${ms}ms with words drawn over it`);
    last = shown;
  }
  assert.equal(strip.style.opacity, "1", "the arrow is not whole on landing");
  assert.equal(fuzz.style.opacity, "1", "the fuzz is not whole on landing");
});

test("a cut earlier bubble over a later one that was not brings its own arrow down, drawn over the fuzz, and no second one comes in", () => {
  const s = cutScene(true, false), { frame, layer, fuzz, strip, copies } = s;
  const [earlier, later] = copies;
  assert.ok(earlier.parentNode === layer, "the earlier copy, with its arrow, is cut by the window");
  assert.ok(layer.children.indexOf(earlier) > layer.children.indexOf(fuzz), "the earlier copy is drawn under the fuzz");
  assert.notEqual(earlier.querySelector(".answfoot")!.style.visibility, "hidden", "the earlier copy lost its arrow");
  assert.ok(later.parentNode === s.win, "the later copy is drawn outside the window");
  for (let ms = 17; ms <= s.merge.MS; ms += 17) {
    frame(ms);
    assert.equal(strip.style.opacity, "0", `a second arrow came in at ${ms}ms`);
  }
});

test("a joined bubble that is not cut is drawn as it was, with no cut, fuzz or arrow of the merge's own", () => {
  const s = fallScene(), { el, bubbles } = s;
  s.draw([at(W[0], "sent")]);
  flySecond(s, [at(W[0], "sent"), at(W[1], "local")], [at(W[0], "sent"), at(W[1], "sent")]);
  s.ringFor(s.merge.OUT_MS);
  assert.equal(el.sentMerge!.stage, "merge");
  const layer = bubbles()[0].querySelector(".sentgoo")!;
  for (const name of ["sentgoo-cut", "sentgoo-fuzz", "answfoot"])
    assert.ok(!layer.children.some(one => one.classList.contains(name)), `a joined bubble not cut drew ${name}`);
});

// ---- a column falling together ----------------------------------------------------------
// bubbles standing apart, each in a place of its own from the one before it
// (Read and Delivered taking turns), laid out; then a reading that puts them
// where stands says, so those standing together become one column
const V = ["Invented one.", "Invented two.", "Invented three.", "Invented four.", "Invented five."];
function columnScene(count: number, stands: string[], first: string[] | null = null) {
  const s = fallScene();
  s.draw(V.slice(0, count).map((text, i) => at(text, first ? first[i] : i % 2 ? "sent" : "delivered")));
  assert.equal(s.bubbles().length, count, "the bubbles did not stand apart");
  s.draw(V.slice(0, count).map((text, i) => at(text, stands[i])));
  return s;
}
// the merge's pictures of each bubble's words, in the layer, top first, and where one stands across
const wordCopies: (layer: AnsweredPanelElement) => AnsweredPanelElement[] = layer => layer.querySelectorAll(".sentgoo-words").filter(one =>
  one.querySelectorAll(".answmsg").length === 1);
const across: (node: AnsweredPanelElement) => number = node => Number(/translate\(([-\d.e]+)px/.exec(node.style.transform)![1]);

test("a column whose foot is cut keeps the foot's arrow and fuzz still while the bubbles over it fall, and no word goes under the joined cut", () => {
  const s = fallScene(), { context, el, bubbles, frame } = s;
  const join = context.sentJoin;
  context.sentJoin = (one, a, b) => {
    join(one, a, b);
    a.classList.add("more");
    const clip = a.querySelector(".answclip")!;
    rect(clip, clip.rect!.left!, clip.rect!.top, clip.rect!.width!, 40);
  };
  s.draw(V.slice(0, 3).map((text, i) => at(text, i % 2 ? "sent" : "delivered")));
  assert.equal(bubbles().length, 3);
  bubbles()[2].classList.add("more");
  s.draw(V.slice(0, 3).map(text => at(text, "delivered")));
  bubbles()[2].classList.add("more");
  s.ringFor(s.merge.OUT_MS);
  assert.equal(el.sentMerge!.stage, "merge", "the column did not fall");
  const layer = bubbles()[0].querySelector(".sentgoo")!;
  const kid: (name: string) => AnsweredPanelElement | undefined = name => layer.children.find(one => one.classList.contains(name));
  const win = kid("sentgoo-cut"), fuzz = kid("sentgoo-fuzz"), strip = kid("answfoot");
  assert.ok(win && fuzz && strip, "the column draws no cut, fuzz or arrow of its own");
  const words = layer.querySelectorAll(".sentgoo-words").filter(one => one.querySelectorAll(".answmsg").length === 1);
  assert.equal(words.length, 3);
  assert.ok(words.every(one => one.parentNode === win), "a bubble's words are drawn outside the window");
  const first = { strip: strip.style.top, fuzz: fuzz.style.top, cut: win.style.clipPath };
  for (let ms = 17; ms <= el.sentMerge!.end!; ms += 17) {
    frame(ms);
    if (!el.sentMerge) break;
    assert.equal(strip.style.opacity, "1", `the foot's arrow faded at ${ms}ms`);
    assert.equal(strip.style.top, first.strip, `the foot's arrow moved at ${ms}ms`);
    assert.equal(fuzz.style.top, first.fuzz, `the foot's fuzz moved at ${ms}ms`);
    assert.equal(win.style.clipPath, first.cut, `the cut moved at ${ms}ms`);
  }
});

test("three, four or five bubbles standing in one place fall together: one pause for all their words, then all let go on one frame", () => {
  for (const count of [3, 4, 5]) {
    const s = columnScene(count, Array(count).fill("delivered")), { el, bubbles, pending, ringFor, frame } = s;
    const run = el.sentMerge;
    assert.ok(run && run.stage === "move", `${count} bubbles standing together did not begin to come together`);
    assert.equal(run.panels.length, count, `${count} bubbles began to join ${run.panels.length} at a time`);
    // every word over the foot goes on the one clock (the foot's too where it said
    // something else), and nothing falls before it rings
    const going = bubbles().map(one => one.classList.contains("markout"));
    assert.ok(going.slice(0, -1).every(Boolean), "the words over the column did not all go together");
    assert.equal(going.at(-1), count % 2 === 0, "the foot's word went, or stayed, against what it says");
    assert.deepEqual(pending().filter(t => t.ms >= s.merge.OUT_MS && t.ms <= 2000).map(t => t.ms), [s.merge.OUT_MS]);
    ringFor(s.merge.OUT_MS);
    assert.equal(el.sentMerge!.stage, "merge");
    const [joined] = bubbles();
    const layer = joined.querySelector(".sentgoo")!;
    assert.equal(layer.querySelectorAll(".sentgoo-face").length, count - 1, "the outline is not drawn a joint at a time");
    const copies = wordCopies(layer);
    assert.equal(copies.length, count, "not every bubble's words are carried");
    const from = copies.map(shifted);
    frame(40);
    const moved = copies.map((one, i) => shifted(one) - from[i]);
    // all of them over the foot start down on the same frame, the same way, and the foot stands
    for (let i = 0; i < count - 1; i++) {
      assert.ok(moved[i] > 0, `bubble ${i + 1} of ${count} had not let go 40ms in`);
      assert.ok(Math.abs(moved[i] - moved[0]) < 1e-9, `bubble ${i + 1} of ${count} fell another way than the top one`);
    }
    assert.equal(moved[count - 1], 0, "the bubble at the foot moved");
    for (let ms = 40; ms <= 1400 && el.sentMerge; ms += 17) frame(ms);
    frame(1417);
    assert.ok(el.sentMerge === null, `the column of ${count} did not land`);
    assert.equal(bubbles().length, 1, `${count} bubbles did not end as one`);
    assert.deepEqual(bubbles()[0].querySelector(".answstack")!.children.map(row => row.dataset.text), V.slice(0, count));
    assert.deepEqual(marks(bubbles()), ["Read"]);
    assert.equal(joined.style.visibility, "");
  }
});

test("in a column, the one over the foot lands first and each one above a moment later, from the foot up", () => {
  const s = columnScene(5, Array(5).fill("delivered")), { el, bubbles, ringFor, frame } = s;
  ringFor(s.merge.OUT_MS);
  const copies = wordCopies(bubbles()[0].querySelector(".sentgoo")!);
  const stopped = Array(5).fill(null);
  for (let ms = 17; ms <= 1400 && el.sentMerge; ms += 2) {
    frame(ms);
    // the moment each one's words reach the joined head (0 here), where its fall stops
    copies.forEach((one, i) => { if (stopped[i] === null && i < 4 && shifted(one) >= -1e-6) stopped[i] = ms; });
  }
  // the moment each one landed, top first: each later than the one under it
  for (let i = 0; i < 3; i++) assert.ok(stopped[i] > stopped[i + 1], `bubble ${i + 1} stopped before bubble ${i + 2} under it`);
  // and the moments come closer as the ones above have gathered speed
  const gaps = [stopped[2] - stopped[3], stopped[1] - stopped[2], stopped[0] - stopped[1]];
  assert.ok(gaps[0] > gaps[1] && gaps[1] > gaps[2], `the landings did not come closer: ${gaps}`);
});

test("no two messages ever stand at the joined head together: a middle bubble's words have left it before the one above lands", () => {
  const s = columnScene(5, Array(5).fill("delivered")), { el, bubbles, ringFor, frame } = s;
  // the top one laid out narrow, as a short message stands, so its words have to travel across too
  const [first] = bubbles(), row = s.context.sentRows(first)[0];
  rect(first, 260, first.rect!.top, 60, first.rect!.bottom - first.rect!.top);
  rect(row, 278, row.rect!.top, 24, row.rect!.bottom - row.rect!.top);
  ringFor(s.merge.OUT_MS);
  const layer = bubbles()[0].querySelector(".sentgoo")!;
  const copies = wordCopies(layer), joined = layer.querySelectorAll(".sentgoo-words").at(-1)!;
  const strength: (one: AnsweredPanelElement) => number = one => Number(one.style.opacity || 1);
  const landedAt = Array(5).fill(null), seen: { ms: number; x: number[]; y: number[]; strength: number[]; joined: number }[] = [];
  for (let ms = 17; ms <= 1400 && el.sentMerge; ms += 2) {
    frame(ms);
    seen.push({ ms, x: copies.map(across), y: copies.map(shifted), strength: copies.map(strength), joined: Number(joined.style.opacity) });
    // landed: at the joined head (0 here) or past it, on the way to its own place
    copies.forEach((one, i) => { if (i < 4 && landedAt[i] === null && shifted(one) >= -1e-6) landedAt[i] = seen.length - 1; });
  }
  const end = seen.at(-1)!;
  // the top's words stand in their joined place, across as well as down, on the frame it lands,
  // which is before the joined bubble's copy comes up over them
  const top = seen[landedAt[0]];
  assert.ok(top, "the top bubble never landed");
  assert.equal(top.x[0], end.x[0], "the top's words were still on their way across when it landed");
  assert.equal(top.y[0], end.y[0]);
  assert.ok(seen.slice(0, landedAt[0]).every(f => f.joined === 0), "the joined bubble's copy came up before the top landed");
  // the second message's first line stands in the joined bubble's preview here; the others are under its cut
  assert.ok(end.y[1] > 0 && end.strength[1] === 1, "the second message's words did not go to their place");
  for (let i = 1; i <= 3; i++) {
    const at = seen[landedAt[i - 1]];
    assert.ok(at, `bubble ${i} never landed`);
    if (i === 1) assert.equal(at.y[1], end.y[1], "the second message's words were still on their way when the top one landed");
    else assert.equal(at.strength[i], 0, `bubble ${i + 1}'s words were still at the joined head when bubble ${i} landed`);
  }
});

test("only the bubbles standing together fall together: a column stops where the place changes", () => {
  // three Read, then two Delivered: the three fall as one column, then the two as a pair
  const s = columnScene(5, ["delivered", "delivered", "delivered", "sent", "sent"]), { el, bubbles, ringFor, frame } = s;
  assert.deepEqual([...el.sentMerge!.panels.map(one => one.querySelector(".answmsg")!.dataset.text)], V.slice(0, 3));
  const [, , , fourth, fifth] = bubbles();
  ringFor(s.merge.OUT_MS);
  assert.ok(!fourth.querySelector(".sentgoo") && fourth.style.visibility !== "hidden", "a Delivered bubble fell with the Read ones");
  for (let ms = 17; ms <= 1400 && el.sentMerge && el.sentMerge.panels.length === 3; ms += 17) frame(ms);
  frame(1417);
  // the pair after it is a pair's merge, as before
  assert.equal(bubbles().length, 3);
  const run = el.sentMerge;
  assert.ok(run && run.panels.length === 2 && run.a === fourth && run.b === fifth, "the two Delivered bubbles do not join as a pair");
  ringFor(s.merge.OUT_MS);
  assert.equal(fourth.querySelectorAll(".sentgoo-face").length, 1);
  // and a bubble not delivered yet, between them, splits a column in two
  const t = columnScene(5, ["delivered", "delivered", "local", "delivered", "delivered"]);
  assert.equal(t.el.sentMerge!.panels.length, 2, "a bubble not delivered was let into a column of Read ones");
});

test("two bubbles standing together keep the pair's fall, and a pair whose pause ends with a third beside it falls as a column", () => {
  const s = columnScene(2, ["delivered", "delivered"]), { el, ringFor } = s;
  assert.equal(el.sentMerge!.panels.length, 2);
  ringFor(s.merge.OUT_MS);
  assert.equal(s.bubbles()[0].querySelectorAll(".sentgoo-face").length, 1, "a pair is not drawn as a pair's merge");
  // a pair's move under way when the bubble under them, not delivered yet, comes to stand where they stand
  const t = columnScene(3, ["delivered", "delivered", "local"], ["delivered", "sent", "local"]);
  assert.equal(t.el.sentMerge!.panels.length, 2);
  t.draw(V.slice(0, 3).map(text => at(text, "delivered")));
  const third = t.bubbles()[2];
  assert.equal(third.className.split(" ").filter(c => /^(markout|sentflight|motion)$/.test(c)).length, 0,
    `the third is busy: ${third.className}`);
  t.ringFor(t.merge.OUT_MS);
  const run = t.el.sentMerge!;
  assert.equal(run.stage, "move", "the pair fell without the third");
  assert.equal(run.panels.length, 3, "the pause did not start again for the whole column");
  t.ringFor(t.merge.OUT_MS);
  assert.equal(t.el.sentMerge!.stage, "merge");
  assert.equal(t.bubbles()[0].querySelectorAll(".sentgoo-face").length, 2);
});

test("a column with no motion to show becomes one bubble at once, and a reading that changes its messages lands it", () => {
  const s = columnScene(4, ["sent", "delivered", "sent", "delivered"]);
  s.context.stillness = true;
  s.draw(V.slice(0, 4).map(text => at(text, "sent")));
  assert.equal(s.bubbles().length, 1, "four bubbles did not become one at once with no motion");
  const t = columnScene(4, Array(4).fill("delivered"));
  t.ringFor(t.merge.OUT_MS);
  t.frame(200);
  assert.equal(t.el.sentMerge!.stage, "merge");
  t.draw(V.slice(0, 4).map(text => at(text, "read")));
  assert.ok(t.el.sentMerge === null, "a reading that changed the falling column's messages did not land it");
  assert.equal(t.bubbles().length, 1);
  assert.equal(t.bubbles()[0].querySelector(".sentgoo"), null, "the column's layer was left behind");
});

test("two bubbles neither delivered wait as long as the word takes to fade, then fall the same way", () => {
  const s = fallScene(), { el, bubbles, pending, ringFor, frame } = s;
  s.draw([at(W[0], "local")]);
  const [first] = bubbles();
  // nothing reaches the board while the second flies: both stand not delivered as it lands
  flySecond(s, [at(W[0], "local"), at(W[1], "local")]);
  assert.equal(bubbles().length, 2);
  assert.deepEqual(marks(bubbles()), ["", ""], "a word stands under a message not delivered");
  assert.equal(el.sentMerge!.stage, "move", "the two did not begin to join as the second landed");
  assert.ok(!bubbles().some(one => one.classList.contains("markout")), "a word goes out where there was none");
  // the same clock as the word's fade, and nothing falls before it rings
  assert.deepEqual(pending().filter(t => t.ms >= s.merge.OUT_MS && t.ms <= 1000).map(t => t.ms), [s.merge.OUT_MS]);
  assert.equal(first.querySelector(".sentgoo"), null, "the first fell before the pause was out");
  ringFor(s.merge.OUT_MS);
  assert.equal(el.sentMerge!.stage, "merge", "the first did not start to fall after the pause");
  assert.equal(first.querySelector(".sentgoo-mark"), null, "a word came in under messages not delivered");
  const [upper] = first.querySelectorAll(".sentgoo .sentgoo-words");
  const from = shifted(upper);
  frame(50);
  assert.ok(shifted(upper) > from, "the first had not started down 50ms after the pause");
  frame(s.merge.MS);
  frame(s.merge.MS + 17);
  assert.ok(el.sentMerge === null, "the fall did not land");
  assert.equal(bubbles().length, 1);
  assert.equal(bubbles()[0].classList.contains("undelivered"), true, "the joined bubble lost its faded grey");
});

test("a third message sent while the first falls into the second leaves the fall going, and all three end as one bubble", () => {
  const s = seatScene(), { context, el, bubbles, ringFor, frame } = s;
  s.draw([at(W[0], "sent")]);
  s.draw([at(W[0], "sent"), at(W[1], "local")], true);
  s.draw([at(W[0], "sent"), at(W[1], "sent")]);
  ringFor(s.merge.OUT_MS);
  frame(300);
  const run = el.sentMerge!, [joined] = bubbles();
  assert.equal(run.stage, "merge");
  // the third, sent part way down: a bubble of its own under the falling one, and the fall goes on
  s.draw([at(W[0], "sent"), at(W[1], "sent"), at(W[2], "local")], true);
  assert.ok(el.sentMerge === run, "the send landed the fall part way down");
  assert.ok(joined.querySelector(".sentgoo"), "the fall's layer went under the send");
  assert.equal(joined.style.visibility, "hidden", "the joined bubble showed part way through the fall");
  assert.equal(bubbles().length, 2);
  assert.ok(bubbles()[0] === joined, "the falling bubble is not the first in the seat");
  frame(s.merge.MS);
  frame(s.merge.MS + 17);
  assert.ok(el.sentMerge === null, "the fall did not land");
  assert.equal(joined.style.visibility, "");
  // the third is not delivered yet, so it stands apart under Delivered
  assert.equal(bubbles().length, 2);
  // the board has it: the word under the joined bubble fades, and the joined bubble falls into it
  s.draw([at(W[0], "sent"), at(W[1], "sent"), at(W[2], "sent")]);
  assert.equal((el.sentMerge as AnsweredPanelMerge).stage, "move");
  ringFor(s.merge.OUT_MS);
  assert.equal((el.sentMerge as AnsweredPanelMerge).stage, "merge");
  frame(s.merge.MS);
  frame(s.merge.MS + 17);
  assert.ok(el.sentMerge === null, "the second fall did not land");
  assert.equal(bubbles().length, 1, "three messages did not end as one bubble");
  assert.deepEqual(bubbles()[0].querySelector(".answstack")!.children.map(row => row.dataset.text), W);
  assert.deepEqual(marks(bubbles()), ["Delivered"]);
});

test("a send made part way through a fall glides the falling bubble and the seat's ground up with the rest", () => {
  const s = seatScene(), { context, el, bubbles, ringFor, frame } = s;
  s.draw([at(W[0], "sent")]);
  s.draw([at(W[0], "sent"), at(W[1], "local")], true);
  s.draw([at(W[0], "sent"), at(W[1], "sent")]);
  ringFor(s.merge.OUT_MS);
  frame(300);
  const run = el.sentMerge!, [joined] = bubbles(), floor = run.floor!;
  // the stand-in reads a hidden node as hidden, as a browser does
  const seen = context.getComputedStyle;
  context.getComputedStyle = (node, pseudo) => ({ ...seen(node, pseudo),
    visibility: node.style && node.style.visibility === "hidden" ? "hidden" : "visible" });
  assert.equal(context.sentMotionVisible(joined), false, "the falling bubble is not hidden");
  floor.isConnected = true;
  rect(floor, 0, 290, 390, 10);
  const motion = context.armSentMotion(el);
  s.draw([at(W[0], "sent"), at(W[1], "sent"), at(W[2], "local")], true);
  // the seat grows up from its foot: what stood moves up by the new bubble's room
  rect(joined, 150, 238, 170, 45);
  rect(floor, 0, 228, 390, 10);
  const third = bubbles()[1];
  rect(third, 150, 300, 170, 45);
  for (const row of third.querySelector(".answstack")!.children) rect(row, 168, 312, 134, 21);
  motion.play();
  for (const node of [joined, floor]) {
    const glide = node.animations!.at(-1);
    assert.ok(glide, "a node of the fall did not glide with the send");
    assert.match(glide.keys[0].transform!, /^translate\(0px,62px\)/);
    assert.equal(glide.options.duration, s.run("SENT_GLIDE_MS"));
  }
  assert.ok(el.sentMerge === run, "the send landed the fall");
  assert.ok(joined.querySelector(".sentgoo"));
});

test("a merge lands at once under a reading that changes its messages, or when the seat is taken away, and leaves nothing behind", () => {
  const start = () => {
    const s = seatScene();
    s.draw([at(W[0], "sent")]);
    s.draw([at(W[0], "sent"), at(W[1], "local")], true);
    s.draw([at(W[0], "sent"), at(W[1], "sent")]);
    s.ringFor(s.merge.OUT_MS);
    s.frame(300);
    assert.equal(s.el.sentMerge!.stage, "merge");
    return s;
  };
  // an agent picks up the first part way down: the fall lands, and the joined bubble is drawn as it is now
  const s = start();
  const [joined] = s.bubbles();
  s.draw([at(W[0], "delivered"), at(W[1], "sent")]);
  assert.ok(s.el.sentMerge === null, "a reading that changed the falling bubble's messages did not land the fall");
  assert.equal(joined.querySelector(".sentgoo"), null, "the merge's layer stayed under a new pass");
  assert.equal(s.el.sentwrap.querySelector(".sentgoo-ground"), null);
  assert.equal(joined.style.visibility, "");
  assert.equal(s.bubbles().length, 1);
  assert.deepEqual(joined.querySelector(".answstack")!.children.map(row => row.dataset.text), [W[0], W[1]]);
  // the answer lands mid merge: everything goes
  const t = start();
  t.context.dropSent(t.el);
  assert.ok(t.el.sentMerge === null, "the seat taken away left the fall going");
  assert.equal(t.el.sentwrap.children.length, 0, "the merge left its layer or ground in the seat");
});

// ---- the messages an agent sent for the reader ---------------------------------------
// a message sent with by=agent on /send is an agent's (a voice or text
// assistant's), and the board says so beside it: pendingBy on a reading, by on
// a batch's message. its row wears .agent, which the sheet draws as a small
// robot before its first word; the reader's own rows wear nothing, the word
// under a bubble stays plain, and the two kinds never share a bubble
test("a message an agent sent wears the robot in a bubble of its own, over the answer and in the history, and the reader's own wear none", async () => {
  const { context, run } = sandbox();
  const el = fullCard("c1");
  const reading = {
    pendingTexts: ["Invented typed first.", "Invented sent by the assistant.", "Invented sent by the assistant again.", "Invented typed last."],
    pendingStates: ["sent", "sent", "sent", "sent"], pendingBy: [null, "agent", "agent", null],
  };
  el.sentItems = context.sentFrom(reading);
  context.syncSent(el, el.sentItems);
  const bubbles = Array.from(context.sentPanels(el));
  assert.deepEqual(bubbles.map(panel => blocks(panel).map(b => b.cls)),
    [["answmsg cardmd"], ["answmsg cardmd agent", "answmsg cardmd agent"], ["answmsg cardmd"]],
    "an agent's message shares a bubble with the reader's, or a row does not say who sent it");
  assert.deepEqual(bubbles.map(panel => panel.dataset.mark), ["Delivered", "Delivered", "Delivered"],
    "a bubble's word is not its own plain Delivered");
  assert.ok(bubbles.every(panel => panel.className.split(" ").every(name => name !== "agent")),
    "the mark went on the bubble rather than on the message");
  // a board without the field reads every message as the reader's
  const older = fullCard("c2");
  older.sentItems = context.sentFrom({ pendingTexts: reading.pendingTexts, pendingStates: reading.pendingStates });
  context.syncSent(older, older.sentItems);
  assert.ok(context.sentPanels(older).every(panel => blocks(panel).every(b => b.cls === "answmsg cardmd")));

  // the panel over the answer holds both kinds, each message marked on its own
  const batch: AnsweredMessage[] = [
    { text: "Invented typed.", ts: 1760000000 },
    { text: "Invented sent by the assistant.", ts: 1760000010, by: "agent", agent: "voice-assistant" },
    { text: "Invented typed again.", ts: 1760000020 },
  ];
  const live = liveBox(batch);
  context.syncAnswered(el, context.liveAnswered(live));
  assert.deepEqual(blocks(el.answ!).map(b => b.cls), ["answmsg cardmd", "answmsg cardmd agent", "answmsg cardmd"]);

  // and an older page of the history carries its own batch's marks
  el.reply.dataset.raw = "The invented live answer.";
  context.els = { c1: el };
  context.selectedId = "c1";
  context.lastState = { boxes: [live] };
  const pages = [{ id: "reply-first", ts: 1750000000, answered: [
    { text: "Invented sent by a text assistant.", ts: 1749999980, by: "agent", agent: "text-assistant" },
    { text: "Invented typed before the first answer.", ts: 1749999990 },
  ] }];
  run(`histCache.c1 = Promise.resolve(Object.assign(["The invented first answer."], { meta: ${JSON.stringify(pages)} }))`);
  await context.histStep("c1", 1);
  assert.equal(el.answId, "reply-first");
  assert.deepEqual(blocks(el.answ!).map(b => b.cls), ["answmsg cardmd agent", "answmsg cardmd"]);
  await context.histStep("c1", -1);
  assert.deepEqual(blocks(el.answ!).map(b => b.cls), ["answmsg cardmd", "answmsg cardmd agent", "answmsg cardmd"],
    "back on the live answer, a row kept the older page's mark");
});

test("the sheet draws the robot before an agent's message's first word, at the drawing's size, and nothing on the reader's", () => {
  const rule = TOKENS.match(/\.answmsg\.agent > :first-child::before\{([^}]*)\}/);
  assert.ok(rule, "the sheet draws nothing before an agent's message");
  const body = rule[1];
  // 12px, 6px from the first word and 2px under its baseline at the large card's 15px type
  assert.match(body, /width:calc\(12em \/ 15\); height:calc\(12em \/ 15\)/);
  assert.match(body, /margin-right:calc\(6em \/ 15\); vertical-align:calc\(-2em \/ 15\)/);
  assert.match(body, /display:inline-block/);
  // the robot line icon in the board's soft grey ink
  assert.match(body, /viewBox='0 0 24 24'/);
  assert.match(body, /stroke='%2375695A' stroke-width='2\.2' stroke-linecap='round' stroke-linejoin='round'/);
  assert.match(body, /%3Crect x='4\.5' y='7' width='15' height='12\.5' rx='3\.2'\/%3E/);
  // the mark is the message's alone: no rule marks a bubble or its word
  assert.doesNotMatch(TOKENS.replace(/\/\*[\s\S]*?\*\//g, ""), /\.answered[^{,]*\.agent|\.agent[^{,]*::after/);
});

// "Report to developer" (card-logic.js): what the sheet shows, what the board is asked, and
// the button where a reply or a note says a failure
test("a report reads as its properties under their labels, in the board's order", () => {
  const { context } = sandbox();
  const shown = context.reportShown({ step: "setup: 2. Python", reason: "uv could not install Python.", error: "timed out",
                                      lines: "one\ntwo", facilitator_version: "v0.4.98", macos_version: "26.5" });
  assert.equal(shown, "Where it failed: setup: 2. Python\nWhat you saw: uv could not install Python.\nError: timed out\n" +
                      "Last lines:\none\ntwo\nFacilitator version: v0.4.98\nmacOS version: 26.5");
});

test("a report asks the board alone, with the four fields and nothing else, and says why it did not go", async () => {
  const { context } = sandbox();
  const seen: unknown[][] = [];
  context.fetch = async (url: string, init: RequestInit) => { seen.push([url, init.method, JSON.parse(String(init.body))]); return reply(200, { report: { step: "s" } }); };
  const asked = await context.reportAsk({ step: "speech to text: failed", reason: "r", error: "e", extra: "x" }, true);
  assert.deepEqual({ ...asked }, { ok: true, report: { step: "s" } });
  assert.deepEqual(seen, [["/report?preview=1", "POST", { step: "speech to text: failed", reason: "r", error: "e" }]]);
  context.fetch = async () => reply(502, { error: "the report service could not be reached (URLError)", report: { step: "s" } });
  const failed = await context.reportAsk({ step: "s" }, false);
  assert.equal(failed.ok, false);
  assert.equal(failed.error, "the report service could not be reached (URLError)");
  context.fetch = async () => { throw new Error("offline"); };
  assert.deepEqual({ ...(await context.reportAsk({ step: "s" }, false)) }, { ok: false, error: "the board could not be reached" });
});

test("a reply that says a failure carries the button under its words, and every other reply none", () => {
  const { context } = sandbox();
  const el = { reply: element("div") };
  context.replyDraw(el, { id: "c1", replyReport: { step: "agent start: sign-in", error: "not signed in" } }, "Claude Code is not signed in.");
  const button = el.reply.querySelector(".rptrow .rptbtn")!;
  assert.ok(button, "no button under the reply");
  assert.equal(button.textContent, "Report to developer");
  assert.equal(el.reply.dataset.report, JSON.stringify({ step: "agent start: sign-in", error: "not signed in" }));
  context.replyDraw(el, { id: "c1" }, "An ordinary reply.");
  assert.equal(el.reply.querySelector(".rptbtn"), null);
  assert.equal(el.reply.dataset.report, "");
});

test("a note that says a failure keeps its words for its timer and carries the button only with a report", () => {
  const { context } = sandbox();
  const note = element("div");
  context.reportNote(note, "Cartesia couldn't transcribe that. Hold again.", { step: "speech to text: failed" });
  assert.equal(note.dataset.said, "Cartesia couldn't transcribe that. Hold again.");
  assert.ok(note.querySelector(".rptbtn.rptnote"));
  context.reportNote(note, "Listening stops after an hour.", null);
  assert.equal(note.querySelector(".rptbtn"), null);
  context.reportNote(note, "", null);
  assert.equal(note.dataset.said, undefined);
});

test("the pop-ups for stopped agents show oldest first, one at a time, each once", () => {
  const { context } = sandbox();
  const opened: string[] = [];
  context.openReport = (_fields: unknown, opts: { notice: string }) => { opened.push(opts.notice); return null; };
  const list = [{ id: 1, text: "Invented older notice.", report: { step: "a" } }, { id: 2, text: "Invented newer notice.", report: { step: "b" } }];
  context.crashNotices(list);
  assert.deepEqual(opened, ["Invented older notice."]);
  context.crashNotices(list);
  context.crashNotices(list);
  assert.deepEqual(opened, ["Invented older notice.", "Invented newer notice."]);
});

// ---- the messages the reader sent with dictated words in them -------------------------
// a message sent with words speech to text put in the box still in it is
// dictated (via=dictation on /send), and the board says so beside it:
// pendingVia on a reading, via on a batch's message, and the page's own send
// says it from the press (sentLaunch). its row wears .dictated, which the sheet
// draws as a small microphone before its first word, at the robot's size and
// ink; a voice call's message, a typed one and an agent's wear none of it, an
// agent's wearing the robot whatever it says, and a dictated message shares a
// bubble with the reader's typed ones, since both are the reader's
test("a dictated message wears the microphone in the sent panel, over the answer, in the history and from the press", async () => {
  const { context, run } = sandbox();
  const el = fullCard("c1");
  const reading = {
    pendingTexts: ["Invented typed first.", "Invented dictated.", "Invented spoken on a call.", "Invented by an agent."],
    pendingStates: ["sent", "sent", "sent", "sent"], pendingBy: [null, null, null, "agent"],
    pendingVia: ["", "dictation", null, "dictation"],
  };
  el.sentItems = context.sentFrom(reading);
  context.syncSent(el, el.sentItems);
  assert.deepEqual(Array.from(context.sentPanels(el)).map(panel => blocks(panel).map(b => b.cls)),
    [["answmsg cardmd", "answmsg cardmd dictated", "answmsg cardmd"], ["answmsg cardmd agent"]],
    "a dictated message does not wear the microphone, keeps a bubble of its own, or an agent's wears both marks");
  // a board without the field marks nothing
  const older = fullCard("c2");
  older.sentItems = context.sentFrom({ pendingTexts: reading.pendingTexts, pendingStates: reading.pendingStates });
  context.syncSent(older, older.sentItems);
  assert.ok(context.sentPanels(older).every(panel => blocks(panel).every(b => b.cls === "answmsg cardmd")));

  // the panel over the answer, each message marked on its own
  const batch: AnsweredMessage[] = [
    { text: "Invented typed.", ts: 1760000000 },
    { text: "Invented dictated.", ts: 1760000010, via: "dictation" },
    { text: "Invented sent by the assistant.", ts: 1760000020, by: "agent", agent: "voice-assistant", via: "dictation" },
  ];
  const live = liveBox(batch);
  context.syncAnswered(el, context.liveAnswered(live));
  assert.deepEqual(blocks(el.answ!).map(b => b.cls), ["answmsg cardmd", "answmsg cardmd dictated", "answmsg cardmd agent"]);

  // an older page of the history carries its own batch's marks
  el.reply.dataset.raw = "The invented live answer.";
  context.els = { c1: el };
  context.selectedId = "c1";
  context.lastState = { boxes: [live] };
  const pages = [{ id: "reply-first", ts: 1750000000, answered: [
    { text: "Invented typed before the first answer.", ts: 1749999980 },
    { text: "Invented dictated before the first answer.", ts: 1749999990, via: "dictation" },
  ] }];
  run(`histCache.c1 = Promise.resolve(Object.assign(["The invented first answer."], { meta: ${JSON.stringify(pages)} }))`);
  await context.histStep("c1", 1);
  assert.deepEqual(blocks(el.answ!).map(b => b.cls), ["answmsg cardmd", "answmsg cardmd dictated"]);
  await context.histStep("c1", -1);
  assert.deepEqual(blocks(el.answ!).map(b => b.cls), ["answmsg cardmd", "answmsg cardmd dictated", "answmsg cardmd agent"]);

  // the page's own send wears it from the press, and keeps it once the board has it
  const own = fullCard("c3");
  const item = context.sentLaunch(own, "Invented dictated and sent.", "/send?box=c3&via=dictation", true);
  const typedItem = context.sentLaunch(own, "Invented typed and sent.", "/send?box=c3");
  assert.equal(item.via, "dictation");
  assert.equal(typedItem.via, undefined);
  const rows = () => Array.from(context.sentPanels(own)).flatMap(panel => blocks(panel).map(b => b.cls));
  assert.deepEqual(rows(), ["answmsg cardmd undelivered dictated", "answmsg cardmd undelivered"]);
  context.sentLanded(own, item);
  context.sentLanded(own, typedItem);
  assert.deepEqual(rows(), ["answmsg cardmd dictated", "answmsg cardmd"]);
});

test("the sheet draws the microphone before a dictated message's first word, one space from the words, standing on their baseline", () => {
  const rule = TOKENS.match(/\.answmsg\.dictated \.answvia::before\{([^}]*)\}/);
  assert.ok(rule, "the sheet draws nothing before a dictated message");
  const body = rule[1];
  const robot = TOKENS.match(/\.answmsg\.agent > :first-child::before\{([^}]*)\}/)![1];
  // the mark's box is the shape and nothing more: no room of its own on either side, so the
  // only gap is the space of the words' own type (the no-break space the mark's ::after puts in,
  // and the space the reader's words already have before it)
  assert.doesNotMatch(body, /margin/, "the microphone carries room of its own, which is more than one space");
  assert.match(TOKENS, /\.answvia::after\{content:"\\00a0"\}/, "the microphone is not followed by one no-break space");
  // and the mark is kept with its word: a browser still breaks a line between the mark's box and
  // the no-break space after it, so the mark alone could end a line and the next line would start a
  // space in. the mark itself holds white-space: nowrap, in a rule of its own at the sheet's top
  // level, so a line can only break before the mark, and no later rule lets it wrap again. the
  // stand-in lays nothing out, so this reads the sheet; the lines themselves are only measured in a
  // browser (a typed lead of 1 to 30 words, the mark's getClientRects() one box on the word's line)
  const sheet = TOKENS.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(sheet, /^\.answvia\{white-space:nowrap\}$/m, "the mark can still be left alone at the end of a line");
  const wraps = [...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, selector, decls]) => /\.answvia\b/.test(selector) && /white-space/.test(decls)).map(([, selector]) => selector.trim());
  assert.deepEqual(wraps, [".answvia"], "another rule lets the mark wrap again");
  // its bottom stands on the baseline (the robot's drop of -2/15 em hung it under the letters),
  // as tall as before, 10.3 of the 15px type, and the box is as wide as the shape is
  assert.match(body, /--mic-rise: 0px;/);
  assert.match(body, /vertical-align:var\(--mic-rise\)/);
  assert.match(body, /--mic-h: calc\(10\.3em \/ 15\)/);
  assert.match(body, /width:calc\(var\(--mic-h\) \* 160 \/ 232\); height:var\(--mic-h\)/);
  assert.doesNotMatch(body, /vertical-align:calc\(-2em/);
  const box = (text: string) => text.replace(/background:[^;]*;/, "").replace(/\s+/g, " ").trim();
  assert.notEqual(box(body), box(robot), "the microphone stands where the robot does, which is lower than the letters");
  // the record button's microphone, Phosphor's microphone-fill with its path unchanged, cut to
  // its own bounds, one solid shape in the robot's own ink, still and with no red
  const PHOSPHOR = "M80,128V64a48,48,0,0,1,96,0v64a48,48,0,0,1-96,0Zm128,0a8,8,0,0,0-16,0,64,64,0,0,1-128,0," +
    "8,8,0,0,0-16,0,80.11,80.11,0,0,0,72,79.6V240a8,8,0,0,0,16,0V207.6A80.11,80.11,0,0,0,208,128Z";
  const ink = robot.match(/stroke='(%23[0-9A-Fa-f]{6})'/)![1];
  assert.equal(ink, "%2375695A");
  assert.ok(body.includes(`viewBox='48 16 160 232' fill='${ink}'%3E%3Cpath d='${PHOSPHOR}'/%3E%3C/svg%3E`),
    "the microphone is not Phosphor's, in the robot's ink");
  assert.doesNotMatch(body, /stroke|ff3b30|--fill|animation|transition/, "a still mark, with no red and no outline");
  for (const page of [DESKTOP, PHONE]) assert.ok(page.includes(PHOSPHOR), "the record button wears the same drawing");
  // as tall as the line microphone it took over from stood, 20.6 of its 24 at the robot's 12 of 15
  assert.match(body, /no-repeat center \/ 100% 100%;/);
  assert.ok(Math.abs(12 * 20.6 / 24 - 10.3) < 1e-9);
  // the mark is the message's alone, and a voice call's message has none
  assert.doesNotMatch(TOKENS.replace(/\/\*[\s\S]*?\*\//g, ""), /\.answered[^{,]*\.dictated|\.dictated[^{,]*::after|\.voice\b/);
});

// ---- where a dictated message's microphone stands ----------------------------------------
// the microphone stands right before the first word the reader dictated, whatever the reader typed,
// pasted or attached before it. the page sends where that is (from=, viaFrom), and the row
// is drawn with a private-use character put in at that place, which is then swapped for the
// mark in the text it landed in. a message with no place (one sent before the board kept it,
// or by an older page) is read for it: the words after the quote blocks and the fenced code
// blocks it opens with, which speech to text never writes
// the stand-in keeps the string it was handed as a row's markup and text, which cannot tell
// what the nodes hold after the swap, so these rows read them back from their nodes
function faithful(el: AnsweredPanelElement) {
  const text = (node: AnsweredPanelNode): string => node.nodeType === 3 ? node.textContent : node.childNodes.map(text).join("");
  const markup = (node: AnsweredPanelNode): string => {
    if (node.nodeType === 3) return node.textContent;
    const tag = node.tagName.toLowerCase(), open = "<" + tag + (node.className ? ' class="' + node.className + '"' : "") + ">";
    return VOID.has(tag) ? open : open + node.childNodes.map(markup).join("") + "</" + tag + ">";
  };
  Object.defineProperty(el, "textContent", { configurable: true, get: () => text(el),
    set: (value: string) => { el.replaceChildren(); if (value) el.appendChild(textNode(String(value))); } });
  Object.defineProperty(el, "innerHTML", { configurable: true, get: () => el.childNodes.map(markup).join(""),
    set: (value: string) => { el.replaceChildren(); build(el, String(value)); } });
  return el;
}
function micSandbox() {
  const box = sandbox();
  const make = box.context.document.createElement;
  box.context.document.createElement = (tag: string) => faithful(make(tag));
  return box;
}
const MIC = '<span class="answvia"></span>';
const SAID = "One small thing that bugs me is the clock on the ticket.";
// the words after the row's microphone, as text; null for a row with none
function afterMic(row: AnsweredPanelElement) {
  const html = row.innerHTML, at = html.indexOf(MIC);
  return at < 0 ? null : html.slice(at + MIC.length).replace(/<[^>]*>/g, "").replace(/&#39;/g, "'");
}
function micRow(context: AnsweredPanelContext, message: object) {
  const row = context.document.createElement("div");
  row.className = "answmsg cardmd dictated";
  // as the panel draws a row: the words, then the mark where the words themselves did not place it
  context.answeredDraw(row, message, true, null);
  context.answeredVia(row, true);
  return row;
}
// no character of the private-use range is left anywhere in the row
const clean = (row: AnsweredPanelElement) => !/[\ue000-\ue0ff]/.test(row.textContent) && !/[\ue000-\ue0ff]/.test(row.innerHTML);

test("a dictated row wears the microphone right before the first word the reader dictated, whatever stands before it", () => {
  const { context } = micSandbox();
  const before: [string, string][] = [
    ["a quote", "> A line the reader quoted from the reply.\n\n"],
    ["a quote of several lines and paragraphs", "> A first quoted line.\n> A second quoted line.\n>\n> A second quoted paragraph.\n\n"],
    ["a block of code", "```\nnpm run build --watch\n```\n\n"],
    ["typed words in the same line", "About the timer, "],
    ["a link", "[the design doc](https://example.com/doc) "],
    ["a picture with a typed caption", "/uploads/1700000000000-IMG_1.png\n\nTyped caption: "],
    ["inline code", "`answeredWords` "],
    ["bold words", "**Important:** "],
    ["a typed heading", "# Timer on tickets\n\n"],
    ["a typed list", "- Typed item one\n- Typed item two\n\n"],
    ["nothing", ""],
  ];
  for (const [what, typed] of before) {
    const text = typed + SAID;
    const row = micRow(context, { text, via: "dictation", viaFrom: text.indexOf("One small") });
    assert.equal(row.querySelectorAll(".answvia").length, 1, what + ": the row does not wear one microphone");
    assert.ok(afterMic(row)!.startsWith("One small thing that bugs me"), what + ": the microphone is not before the first dictated word, but before " + afterMic(row)!.slice(0, 30));
    assert.ok(clean(row), what + ": a private-use character was left in the row");
    // the row reads as the words alone draw it: the same markup less the microphone
    const alone = context.document.createElement("div");
    alone.innerHTML = context.fmt(context.sentOrder(text), null);
    assert.equal(row.innerHTML.replace(MIC, ""), alone.innerHTML, what + ": the microphone changed how the words are drawn");
  }
  // typed, spoken, typed, spoken: the place is the first spoken word
  const mixed = "Note: first spoken words [a typed link](https://example.com) and more spoken words.";
  const row = micRow(context, { text: mixed, via: "dictation", viaFrom: mixed.indexOf("first spoken") });
  assert.ok(afterMic(row)!.startsWith("first spoken words"));
});

test("a dictated row with no place keeps the microphone before its first written word, as it always has", () => {
  const { context } = micSandbox();
  for (const [text, first] of [["About the timer, " + SAID, "About the timer"], ["[the design doc](https://example.com/doc) " + SAID, "the design doc"],
                                ["- Typed item one\n\n" + SAID, "Typed item one"], ["# Timer on tickets\n\n" + SAID, "Timer on tickets"],
                                ["**Important:** " + SAID, "Important:"], [SAID, "One small"]]) {
    const row = micRow(context, { text, via: "dictation" });
    assert.equal(row.querySelectorAll(".answvia").length, 1);
    assert.ok(afterMic(row)!.startsWith(first), "the microphone moved from the first written word: " + afterMic(row)!.slice(0, 30));
    assert.ok(clean(row));
  }
  // a place that points at white space, or past the words, is no place
  for (const viaFrom of [16, 9999, -3]) {
    const row = micRow(context, { text: "About the timer, " + SAID, via: "dictation", viaFrom });
    assert.ok(afterMic(row)!.startsWith("About the timer"), "a place that is no character of the words moved the microphone");
  }
});

test("a dictated row with no place is read for where the dictation begins: after the quotes and the code the message opens with", () => {
  const { context } = micSandbox();
  const quote = "> A line the reader quoted from the reply.\n\n", code = "```\nnpm run build --watch\n```\n\n";
  const wears = (text: string) => afterMic(micRow(context, { text, via: "dictation" }))!;
  assert.ok(wears(quote + SAID).startsWith("One small"), "a quote, then words");
  assert.ok(wears(code + SAID).startsWith("One small"), "a block of code, then words");
  assert.ok(wears(quote + code + SAID).startsWith("One small"), "a quote and a block of code, then words");
  assert.ok(wears(code + quote + SAID).startsWith("One small"), "a block of code and a quote, then words");
  assert.ok(wears("> A first quote.\n\n> A second quote.\n\n" + SAID).startsWith("One small"), "two quotes, then words");
  assert.ok(wears("~~~js\nlet x = 1;\n~~~\n" + SAID).startsWith("One small"), "a tilde fence with a language, then words on the next line");
  assert.ok(wears("> A quoted line.\nAnd my dictated words on the very next line.").startsWith("And my dictated words"), "a quote, then words with no blank line");
  assert.ok(wears("> The quote.\n\n- item one\n- item two").startsWith("item one"), "after the quote, the first word of the list that follows it");
  // typed words, a list, a link, a heading or bold words ahead of the dictation cannot be told from it
  assert.ok(wears("About the timer, " + SAID).startsWith("About the timer"));
  assert.ok(wears("- Typed item one\n\n" + SAID).startsWith("Typed item one"));
  assert.ok(wears("# A heading\n\n" + SAID).startsWith("A heading"));
  assert.ok(wears("**Bold** " + SAID).startsWith("Bold"));
  // a message that is only a quote or code keeps the first written word, and so does one with typed words before a quote
  assert.ok(wears("> Only a quote, all of it.").startsWith("Only a quote"));
  assert.ok(wears("> A quote.\n>\n> Another paragraph of it.").startsWith("A quote"));
  assert.ok(wears("```\nonly code\n```").startsWith("only code"));
  assert.ok(wears("```\ncode that never ends\nand goes on").startsWith("code that never ends"), "a fence never closed is code to the end");
  assert.ok(wears("Typed first.\n\n> A quote.\n\n" + SAID).startsWith("Typed first"));
  // a typed message has none
  const typedRow = context.document.createElement("div");
  context.answeredDraw(typedRow, { text: quote + SAID }, true, null);
  assert.equal(typedRow.querySelectorAll(".answvia").length, 0, "a message that was not dictated wears a microphone");
});

test("a place the markdown would break, or that lands outside the row's text, falls back to the first written word with nothing left over", () => {
  const { context } = micSandbox();
  // a place before a list's dash would make it a plain line
  const list = micRow(context, { text: "- a typed item\n\n" + SAID, via: "dictation", viaFrom: 0 });
  assert.equal(list.querySelectorAll(".answvia").length, 1);
  assert.ok(afterMic(list)!.startsWith("a typed item"), "the microphone broke the list or went missing");
  assert.ok(list.innerHTML.includes("<li"), "the list is no longer a list");
  assert.ok(clean(list));
  // a place inside a link's address
  const text = "See [the doc](https://example.com/abcdef) " + SAID;
  const inside = micRow(context, { text, via: "dictation", viaFrom: text.indexOf("abcdef") + 2 });
  assert.equal(inside.querySelectorAll(".answvia").length, 1);
  assert.ok(clean(inside), "a private-use character was left in the row");
  // a message that holds the character itself is drawn with another, and never loses it
  const own = "Typed \ue000 mark. " + SAID;
  const mine = micRow(context, { text: own, via: "dictation", viaFrom: own.indexOf("One small") });
  assert.ok(afterMic(mine)!.startsWith("One small"));
  assert.ok(mine.textContent.includes("\ue000"), "a character the reader's own words hold was taken out");
});

test("a row stands while its words and the place of its microphone are the same, and is drawn again when the place moves", () => {
  const { context } = micSandbox();
  const panel = context.answeredPanel(null);
  const text = "About the timer, " + SAID;
  const stack = panel.querySelector(".answstack")!;
  context.stackAnswered(panel, [{ text, via: "dictation", viaFrom: 17 }]);
  const row = stack.children[0];
  assert.equal(row.dataset.from, "17");
  assert.ok(afterMic(row)!.startsWith("One small"));
  context.stackAnswered(panel, [{ text, via: "dictation", viaFrom: 17, stage: "sent" }]);
  assert.equal(stack.children[0], row, "a pass that brings the same drew the row again");
  context.stackAnswered(panel, [{ text, via: "dictation", viaFrom: 0 }]);
  assert.notEqual(stack.children[0], row, "a place that moved did not draw the row again");
  assert.ok(afterMic(stack.children[0])!.startsWith("About the timer"));
  // the board's copy with no place, for the same words, reads them for it
  const placed = stack.children[0];
  context.stackAnswered(panel, [{ text, via: "dictation" }]);
  assert.notEqual(stack.children[0], placed, "a row that lost its place was not drawn again");
  assert.equal(stack.children[0].dataset.from, undefined);
  assert.ok(afterMic(stack.children[0])!.startsWith("About the timer"));
  // and a row that is no longer dictated loses the microphone with the place
  context.stackAnswered(panel, [{ text }]);
  assert.equal(stack.children[0].querySelectorAll(".answvia").length, 0);
  assert.equal(stack.children[0].dataset.from, undefined);
});

test("the board's reading and the batches carry where the dictation begins to the row", () => {
  const { context } = micSandbox();
  const items = context.sentFrom({ pendingTexts: ["Quote first.\n\nDictated words.", "Typed.", "Another."], pendingStates: ["sent", "sent", "sent"],
    pendingVia: ["dictation", null, "dictation"], pendingViaFrom: [14, null, null] });
  assert.deepEqual(JSON.parse(JSON.stringify(items.map((m: any) => [m.via ?? null, m.viaFrom ?? null]))), [["dictation", 14], [null, null], ["dictation", null]]);
  // the sent panel draws each message from its own place
  const el = fullCard("c1");
  el.sentItems = items;
  context.syncSent(el, el.sentItems);
  const rows = Array.from(context.sentPanels(el)).flatMap(panel => context.sentRows(panel));
  assert.ok(afterMic(rows[0])!.startsWith("Dictated words."));
  // the panel over the answer draws a batch's messages the same way
  const batch: AnsweredMessage[] = [{ text: "Quote first.\n\nDictated words.", ts: 1, via: "dictation", viaFrom: 14 }];
  context.syncAnswered(el, context.liveAnswered(liveBox(batch)));
  assert.ok(afterMic(el.answ!.querySelector(".answmsg")!)!.startsWith("Dictated words."));
});

test("the page's own send keeps the place, and moves it through each curse swap before it as the board does", () => {
  const { context, run } = micSandbox();
  run(`SENT_CURSES.on = true; SENT_CURSES.words = curseWords({ anywhere: [], alone: ["damn"], never: [],
    endings: [], infixes: [], tag: "[expletive]", linkTag: "[expletive]" })`);
  try {
    const typed = "That was a damn long wait, damn it, I think so.";
    const from = typed.indexOf("I think");
    const el = fullCard("c1");
    const item = context.sentLaunch(el, typed, "/send?box=c1&via=dictation&from=" + from, true, { viaFrom: from });
    assert.equal(item.saved, "That was a [expletive] long wait, [expletive] it, I think so.");
    assert.equal(item.viaFrom, from, "the place among the words typed");
    assert.equal(item.savedFrom, item.saved.indexOf("I think"), "the place among the saved words moved by each swap before it");
    const row = context.sentRows(context.sentPanels(el)[0])[0];
    assert.ok(afterMic(row)!.startsWith("I think so."), "the bubble draws the saved words with the microphone at the moved place");
    // a first dictated word that is itself swapped keeps the place at the start of its tag
    const first = context.sentLaunch(fullCard("c2"), "damn it, I think so.", "/send?box=c2&via=dictation&from=0", true, { viaFrom: 0 });
    assert.equal(first.savedFrom, 0);
    // a send that is not dictated, or has no place, keeps neither
    const none = context.sentLaunch(fullCard("c3"), typed, "/send?box=c3", false, { viaFrom: from });
    assert.deepEqual([none.viaFrom, none.savedFrom, none.via], [undefined, undefined, undefined]);
    const unplaced = context.sentLaunch(fullCard("c4"), typed, "/send?box=c4&via=dictation", true);
    assert.deepEqual([unplaced.viaFrom, unplaced.savedFrom], [undefined, undefined]);
    // the held send takes its finished words with a place, and loses it with the dictation
    const own = fullCard("c6");
    const waiting = context.sentLaunch(own, "typed so far", "/send?box=c6", false);
    assert.equal(context.sentFill(own, waiting, typed, true, "/send?box=c6&via=dictation&from=" + from, from), true);
    assert.deepEqual([waiting.viaFrom, waiting.savedFrom], [from, waiting.saved.indexOf("I think")]);
    assert.equal(context.sentFill(own, waiting, typed, false, "/send?box=c6"), true);
    assert.deepEqual([waiting.viaFrom, waiting.savedFrom, waiting.via], [undefined, undefined, undefined]);
    assert.equal(context.sentFromQuery(5), "&from=5");
    assert.equal(context.sentFromQuery(0), "&from=0");
    assert.equal(context.sentFromQuery(-1) + context.sentFromQuery(undefined), "");
  } finally {
    run(`Object.assign(SENT_CURSES, { on: false, words: null, switch: null })`);
  }
});

test("a dictated send whose saved words differ flies from a typed copy that holds the microphone before the first dictated word", () => {
  const typed = "Damn, I think so.", saved = "[expletive], I think so.";
  const s = motionScene(), { context, el, run } = s;
  // the rows read their markup and text back from their nodes (faithful)
  const made = context.document.createElement;
  context.document.createElement = (tag: string) => faithful(made(tag));
  run(`SENT_CURSES.on = true; SENT_CURSES.words = curseWords({ anywhere: [], alone: ["damn"], never: [],
    endings: [], infixes: [], tag: "[expletive]", linkTag: "[expletive]" })`);
  try {
    const motion = context.armSentMotion(el);
    const item = context.sentLaunch(el, typed, "/invented", true, { viaFrom: typed.indexOf("I think") });
    assert.equal(item.saved, saved);
    rect(el.sent!, 150, 210, 170, 45);
    el.sent!.isConnected = true;
    for (const row of el.sent!.querySelectorAll(".answmsg")) { row.isConnected = true; rect(row, 160, 220, 150, 21); }
    rect(el.sent!.querySelector(".answclip")!, 160, 220, 150, 21);
    motion.play();
    const copies = s.shell()!.querySelector(".sentmorph-target")!.children;
    assert.equal(copies.length, 2);
    // the words that stand before the microphone in each copy: the typed words' copy and the saved words'
    const head = (copy: AnsweredPanelElement) => {
      const line = copy.querySelector(".answmsg p")!;
      let out = "";
      for (const node of line.childNodes) {
        if (node.nodeType === 1 && node.classList.contains("answvia")) return out;
        out += node.textContent;
      }
      return null;
    };
    assert.equal(head(copies[0]), "Damn, ", "the typed copy's microphone is not before the first dictated word");
    assert.equal(head(copies[1]), "[expletive], ", "the saved words' microphone is not before the first dictated word");
  } finally {
    run(`Object.assign(SENT_CURSES, { on: false, words: null, switch: null })`);
  }
});
