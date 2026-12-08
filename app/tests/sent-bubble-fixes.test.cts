// The person's fixes to the sent bubbles,
// one group of checks for each, every one of them failing on the code before
// the fix. No browser and no board runs: card-logic.js is loaded into a bare
// context and given synthetic boxes, and the sheets are read as text, so
// nothing here claims how it looks.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { drawn, running }: import("./sent-flight-drawn.cts").Api = require("./sent-flight-drawn.cts");
const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");

function load(extra: SentBubbleFixesFakes = {}) {
  const context = vm.createContext({ console, ...extra }) as SentBubbleFixesContext;
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  // the file's constants are not properties of the context; this reads them
  context.read = name => vm.runInContext(name, context);
  return context;
}

// ---- 1. the send motion: sideways, then up, compressing from the typing box into the bubble -----
// the phone's one-line example: the typing box, and the bubble the send lands on
const FROM = { left: 17.5, top: 500, width: 317.6, height: 43.3 };
const TO = { left: 199.7, top: 422.1, width: 160, height: 52.5 };
// the compress in the person's reference recording (the reference app's
// send): 400ms on cubic-bezier(.22, 1, .36, 1)
function compress(ms: number) {
  const at = (a: number, b: number, t: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  const f = ms / 400;
  if (f <= 0) return 0;
  if (f >= 1) return 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) { const t = (lo + hi) / 2; if (at(.22, .36, t) < f) lo = t; else hi = t; }
  return at(1, 1, (lo + hi) / 2);
}
function flight() {
  const c = load();
  const out = [], length = c.read("SENT_FLIGHT_MS");
  assert.ok(length > 0, "the flight has no length");
  for (let ms = 0; ms <= length; ms++) out.push({ ms, box: c.sentMorphBox(FROM, TO, c.sentTrack(ms)) });
  return out;
}

test("a send moves sideways and up with no zoom in and out: nothing shrinks and grows back, the right end, top and foot pass no landing", () => {
  let before = null;
  for (const { ms, box } of flight()) {
    // the left edge only goes from the typing box's to the bubble's, the top
    // only up to the bubble's, and neither goes back
    assert.ok(box.left >= FROM.left - 1e-9 && box.left <= TO.left + 1e-9, "the left edge is out of its run at " + ms + "ms (" + box.left + ")");
    assert.ok(box.top >= TO.top - 1e-9 && box.top <= FROM.top + 1e-9, "the top is out of its run at " + ms + "ms (" + box.top + ")");
    assert.ok(box.left + box.width <= TO.left + TO.width + 1e-9, "the right end passed its landing at " + ms + "ms");
    assert.ok(box.top + box.height >= TO.top + TO.height - 1e-9, "the foot passed its landing at " + ms + "ms");
    if (before) {
      assert.ok(box.left >= before.left - 1e-9, "the left edge went back at " + ms + "ms");
      assert.ok(box.top <= before.top + 1e-9, "the top came back down at " + ms + "ms");
    }
    before = box;
  }
});

test("a send compresses from the typing box's width and height into the bubble's on the reference recording's curve, once", () => {
  const frames = flight();
  let before = null;
  for (const { ms, box } of frames) {
    const p = compress(ms);
    assert.ok(Math.abs(box.width - (FROM.width + (TO.width - FROM.width) * p)) < 1e-5, "the box is " + box.width + " wide at " + ms + "ms, off the recording's curve");
    assert.ok(Math.abs(box.height - (FROM.height + (TO.height - FROM.height) * p)) < 1e-5, "the box is " + box.height + " tall at " + ms + "ms, off the recording's curve");
    // never past the bubble's size or back: the typing box is wider and
    // shorter than the bubble, so the box only narrows and only grows taller
    assert.ok(box.width >= TO.width - 1e-9 && box.height <= TO.height + 1e-9, "the box passed the bubble's size at " + ms + "ms");
    if (before) {
      assert.ok(box.width <= before.width + 1e-9, "the box widened again at " + ms + "ms");
      assert.ok(box.height >= before.height - 1e-9, "the box grew shorter again at " + ms + "ms");
    }
    before = box;
  }
  // half way at 53ms, as in the recording, and whole by 400ms
  const at: (ms: number) => number = ms => frames[ms].box.width;
  assert.ok(Math.abs((FROM.width - at(53)) / (FROM.width - TO.width) - .5) < .01, "the compress is not half way at 53ms");
  assert.ok(Math.abs(at(400) - TO.width) < 1e-9, "the compress is not whole at 400ms");
  for (const key of Object.keys(FROM) as (keyof typeof FROM)[]) assert.ok(Math.abs(frames[0].box[key] - FROM[key]) < 1e-9, "the box does not start as the typing box (" + key + " " + frames[0].box[key] + ")");
  const end = frames.at(-1)!.box;
  for (const key of Object.keys(TO) as (keyof typeof TO)[]) assert.ok(Math.abs(end[key] - TO[key]) < 1e-9, "the box does not land on the bubble's " + key + " (" + end[key] + ")");
});

test("on the page's own frames the flying box starts as the typing row and compresses into the bubble, every edge one way, whatever the row's size", () => {
  // the box is read off the shell on every frame the page draws, from the
  // press: the iPhone simulator's one-line send (the typing row 52.8 to
  // 335.2, the bubble 68.7 to 359.8: the row is narrower and shorter), a
  // typing row wider than its bubble as on the Mac, a long message whose
  // typing row is taller than its bubble, and a short one
  const CASES = {
    "the phone's one line": { row: { left: 52.8, top: 560.1, width: 282.4, height: 66 }, bubble: { left: 68.7, top: 484.1, width: 291.1, height: 73.5 } },
    "a row wider than its bubble": { row: { left: 20, top: 500, width: 370, height: 40 }, bubble: { left: 100, top: 430, width: 300, height: 60 } },
    "a row taller than its bubble": { row: { left: 52.8, top: 484.1, width: 282.4, height: 142 }, bubble: { left: 68.7, top: 432.7, width: 291.1, height: 124.8 } },
    "a short message": { row: { left: 52.8, top: 560.1, width: 282.4, height: 66 }, bubble: { left: 304.9, top: 505, width: 54.9, height: 52.5 } },
  };
  for (const [name, { row, bubble }] of Object.entries(CASES)) {
    const p = page();
    p.set(p.el.ta, row);
    p.seat(p.arm(), bubble);
    // before the first frame, and then every frame to the landing
    const readings = [{ ms: 0, box: p.box() }];
    for (const ms of [1000 / 60, ...Array.from({ length: 634 }, (_, i) => 17 + i)]) {
      p.frame(ms);
      readings.push({ ms, box: p.box() });
    }
    const R0 = row.left + row.width, R1 = bubble.left + bubble.width;
    const between = (v: number, a: number, b: number) => v >= Math.min(a, b) - 1e-6 && v <= Math.max(a, b) + 1e-6;
    // the keyframes the browser is handed, joined straight, keep each edge
    // within 0.1px of the curves on every ms, so a width or height within 0.2px
    const within: (ms: number, span: number) => number = () => 0.2 + 1e-9;
    let before = null;
    for (const { ms, box } of readings) {
      const c = compress(ms), at = ms.toFixed(1) + "ms";
      assert.ok(Math.abs(box.width - (row.width + (bubble.width - row.width) * c)) <= within(ms, bubble.width - row.width), name + ": the box is " + box.width + " wide at " + at + ", off the recording's curve");
      assert.ok(Math.abs(box.height - (row.height + (bubble.height - row.height) * c)) <= within(ms, bubble.height - row.height), name + ": the box is " + box.height + " tall at " + at + ", off the recording's curve");
      // the side edges and the top stay on their way from the row's to the
      // bubble's and only ever go one way
      assert.ok(between(box.left, row.left, bubble.left), name + ": the left edge left its run at " + at);
      assert.ok(between(box.left + box.width, R0, R1), name + ": the right end left its run at " + at);
      assert.ok(between(box.top, row.top, bubble.top), name + ": the top left its run at " + at);
      if (before) {
        assert.ok((box.left - before.left) * Math.sign(bubble.left - row.left) >= -1e-6, name + ": the left edge went back at " + at);
        assert.ok((box.left + box.width - before.left - before.width) * Math.sign(R1 - R0) >= -1e-6, name + ": the right end went back at " + at);
        assert.ok(box.top <= before.top + 1e-6, name + ": the top came back down at " + at);
      }
      before = box;
    }
    const start = readings[0].box, end = readings.at(-1)!.box;
    for (const [key, want] of Object.entries(row) as [keyof typeof row, number][]) assert.ok(Math.abs(start[key] - want) < 1e-6, name + ": the box does not start as the typing row (" + key + " " + start[key] + ")");
    for (const [key, want] of Object.entries(bubble) as [keyof typeof bubble, number][]) assert.ok(Math.abs(end[key] - want) < 1e-6, name + ": the box did not land on the bubble's " + key + " (" + end[key] + ")");
  }
});

// ---- a stand-in page for a flight -------------------------------------------------------
// just enough of a page for armSentMotion: elements with boxes, styles that
// note every write, and reads of boxes and computed styles that note every
// read, so the order a frame reads and writes the page in can be checked
function page(): SentBubbleFixesPage {
  const log: string[] = [];
  let logging = false;
  const note: (what: string) => void = what => { if (logging) log.push(what); };
  function style() {
    const props: Record<string | symbol, string> = {};
    const api: SentBubbleFixesStyleApi = {
      setProperty(name, value) { note("write"); props[name] = String(value); },
      getPropertyValue(name) { return props[name] || ""; },
      getPropertyPriority() { return ""; },
      removeProperty(name) { delete props[name]; },
    };
    return new Proxy(api, {
      get: (target, key) => key in target ? target[key] : props[key] || "",
      set: (target, key, value) => { note("write"); props[key] = String(value); return true; },
    }) as SentBubbleFixesStyle;
  }
  const body = element("body");
  function element(tag = "div", cls = "") {
    const node: SentBubbleFixesNode = {
      tagName: tag.toUpperCase(), classes: new Set(cls.split(/\s+/).filter(Boolean)), style: style(),
      dataset: {}, attrs: {}, children: [], parentElement: null, layout: { left: 0, top: 0, width: 0, height: 0 },
      offsetWidth: 0, offsetHeight: 0, scrollTop: 0, scrollLeft: 0, value: "", textContent: "",
      font: 15, line: 21, fill: "rgb(243, 243, 243)", radius: 18,
      get className() { return [...node.classes].join(" "); },
      set className(value) { node.classes = new Set(String(value).split(/\s+/).filter(Boolean)); },
      classList: {
        add: (...n) => n.forEach(x => node.classes.add(x)), remove: (...n) => n.forEach(x => node.classes.delete(x)),
        contains: n => node.classes.has(n),
        toggle: (n, on) => ((on === undefined ? !node.classes.has(n) : on) ? node.classes.add(n) : node.classes.delete(n)),
      },
      get isConnected() { let at = node; while (at.parentElement) at = at.parentElement; return at === body; },
      getBoundingClientRect() {
        note("read");
        const r = node.layout;
        return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height };
      },
      setAttribute: (k, v) => { node.attrs[k] = v; }, getAttribute: k => node.attrs[k] ?? null, removeAttribute: k => { delete node.attrs[k]; },
      appendChild(child) { child.remove(); node.children.push(child); child.parentElement = node; return child; },
      append: (...kids) => kids.forEach(kid => node.appendChild(kid)),
      remove() { const p = node.parentElement; if (p){ p.children.splice(p.children.indexOf(node), 1); node.parentElement = null; } },
      querySelectorAll(sel) {
        const out: SentBubbleFixesNode[] = [], want = sel.split(",").map(s => s.trim());
        const walk: (at: SentBubbleFixesNode) => void = at => at.children.forEach(kid => { if (want.some(w => w.startsWith(".") ? kid.classes.has(w.slice(1)) : kid.tagName === w.toUpperCase())) out.push(kid); walk(kid); });
        walk(node);
        return out;
      },
      querySelector: sel => node.querySelectorAll(sel)[0] || null,
      cloneNode(deep) { const copy = element(tag, [...node.classes].join(" ")); if (deep) node.children.forEach(k => copy.appendChild(k.cloneNode(true))); return copy; },
      // an animation handed to the browser, kept so the test can read it back
      animations: [],
      animate(keys, options) {
        note("animate");
        const run = { keys, options, playState: "running", cancel() { run.playState = "idle"; } };
        node.animations.push(run);
        return run;
      },
    };
    return node;
  }
  const set = (node: SentBubbleFixesNode, r: SentBubbleFixesRect) => { node.layout = r; node.offsetWidth = r.width; node.offsetHeight = r.height; };
  const frames: SentBubbleFixesFrame[] = [];
  const clock = { now: 0 };
  const context = load({
    document: { body, createElement: tag => element(tag) },
    navigator: { userAgentData: { brands: [] } },   // Chromium, as the Mac board's browser
    performance: { now: () => clock.now },
    requestAnimationFrame: fn => frames.push(fn), cancelAnimationFrame: () => {},
    setTimeout: () => 0, clearTimeout: () => {},
    matchMedia: () => ({ matches: false }),
    getComputedStyle: node => {
      note("read");
      return { visibility: "visible", display: "block", transform: "none", opacity: "1",
        fontSize: node.font + "px", lineHeight: node.line + "px", paddingLeft: "0px", paddingTop: "0px",
        backgroundColor: node.fill, borderTopLeftRadius: node.radius + "px", borderTopRightRadius: node.radius + "px",
        borderBottomRightRadius: node.radius + "px", borderBottomLeftRadius: node.radius + "px",
        getPropertyValue: name => name === "--card" ? "#ffffff" : name === "--answ-fill" ? node.fill : "" };
    },
  });
  const card = element("div", "box");
  body.appendChild(card);
  const ta = element("textarea");
  card.appendChild(ta);
  set(ta, FROM);
  ta.font = 17; ta.line = 25.5;
  ta.value = "Looks good, ship it";
  const sentwrap = element("div", "sentwrap");
  card.appendChild(sentwrap);
  const el: SentBubbleFixesCardParts = { box: card, ta, sent: null, sentwrap, answwrap: null, reply: null };
  // arm, put the new bubble in the seat, lay it out at TO, and play
  const arm = () => context.armSentMotion(el);
  const fly = () => seat(arm());
  function seat(motion: SentBubbleFixesMotion, landing = TO) {
    const p = element("div", "answered sent");
    const clip = element("div", "answclip"), stack = element("div", "answstack"), row = element("div", "answmsg");
    p.appendChild(clip); clip.appendChild(stack); stack.appendChild(row);
    sentwrap.appendChild(p);
    el.sent = p;
    set(p, landing);
    set(row, { left: landing.left + 18, top: landing.top + 16, width: landing.width - 36, height: 21 });
    motion.play();
    return p;
  }
  const frame: (now: number) => void = now => { clock.now = now; for (const fn of frames.splice(0)) fn(now); };
  const shell = () => body.children.find(n => n.classes.has("sentmorph")) || null;
  // the box the browser draws at the moment of the clock, ms from the press
  const box = () => { const { left, top, width, height } = drawn(shell()!, clock.now); return { left, top, width, height }; };
  return { context, el, arm, seat, fly, frame, shell, box, make: element, set, log,
    logging: on => { if (on) log.length = 0; logging = on; } };
}

// ---- 2. a clear gap under Delivered and Read before the next bubble ---------------------
test("the word under a bubble has clear room under it before the next bubble, more than over it", () => {
  // in --u: the word stands under its bubble, 3 down, on a line of 10.5 at 1.35,
  // in the bubble's room (--answ-tag); the next bubble starts after that room
  // and any step a bubble after another takes
  const css = readFileSync(path.join(ROOT, "card-tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const units: (text: string) => number = text => { const m = /calc\(([\d.]+) \* var\(--u\)\)/.exec(text || ""); return m ? +m[1] : 0; };
  const tag = units(/--answ-tag:([^;}]+)/.exec(css)![1]);
  const word = /\.answered\[data-mark\]::after\{[^}]*padding-top:([^;]+);[^}]*font:calc\(([\d.]+) \* var\(--u\)\)\/([\d.]+)/.exec(css);
  assert.ok(word, "the word's rule moved");
  const over = units(word[1]), line = +word[2] * +word[3];
  const step = /\n\.answered\.sent \+ \.answered\.sent\{margin-top:([^;}]+)/.exec(css);
  const under = tag - over - line + (step ? units(step[1]) : 0);
  assert.ok(under >= 8, `the word's line ends ${under.toFixed(2)}u from the next bubble`);
  assert.ok(under > over, `the word stands nearer the next bubble (${under.toFixed(2)}u) than its own (${over}u)`);
  // the step is never run as a transition: the bubbles' own glides carry it
  for (const rule of css.match(/transition:[^;}]+/g) || []) assert.doesNotMatch(rule, /margin-top/);
});

// ---- 3. the agent's answer stands still while the bubbles move and merge -----------------
// a scroller the answer stands in: its content is the answer, the band's run-out
// at its foot, and any slack held there
function scroller({ top = 0, client = 500, answer = 1810 } = {}): SentBubbleFixesScroller {
  const props: Record<string, string> = {};
  return {
    scrollTop: top, clientHeight: client, band: 0,
    get scrollHeight() { return answer + this.band + (parseFloat(props["--answ-slack"]) || 0); },
    style: { setProperty: (k, v) => { props[k] = String(v); }, getPropertyValue: k => props[k] || "", removeProperty: k => { delete props[k]; } },
    addEventListener() {},
  };
}

test("a band coming down under the bubbles never pulls the answer's scroll: its room is held, then let go where the reader is not", () => {
  // the reader at the very end of the answer (1810 + 190 - 500), or at its head
  for (const [where, top] of [["at its end", 1500], ["at its head", 0]] as const) {
    const frames: SentBubbleFixesFrame[] = [];
    const c = load({ requestAnimationFrame: fn => frames.push(fn) });
    const view = scroller({ top });
    const el = { replyview: view, sentwrap: { children: [] } };
    view.band = c.sentBand(el, 190);
    // two bubbles join and the seat comes down by 27px
    view.band = c.sentBand(el, 163);
    assert.equal(view.band, 163);
    assert.ok(view.scrollHeight - view.clientHeight >= top, `the scroll would be pulled back (${where})`);
    assert.equal(c.heldSlack(view), 27, `the room the band gave up was not held under the answer (${where})`);
    // a frame later, once the new band stands
    for (const fn of frames.splice(0)) fn();
    assert.equal(c.heldSlack(view), top ? 27 : 0, `the held room was not let go as far as the reader does not stand on it (${where})`);
  }
});

// a sent bubble opened, the answer scrolled to its very end under it, and the bubble
// cut back again (seen on a recording): the cut is run by openAnswered
// itself, frame by frame as the sheet's transition would draw it, and the band is
// written on each frame as the page's watch writes it. the scroller is pulled back to
// its end on each write, as the browser pulls a scroll its content no longer reaches.
// read on every frame: the white between the answer's last line and the bubble's top
// edge, past the white that stands there at rest (gap), and the scroll
const CUT_OPEN = 240, CUT_SHUT = 58, CUT_BASE = 60, CUT_ANSWER = 1810;
function cutBack({ top, still = false }: { top: "end" | number; still?: boolean }) {
  const frames: SentBubbleFixesFrame[] = [];
  const flush = () => { while (frames.length) for (const fn of frames.splice(0)) fn(); };
  const heard: Record<string, (e: { target: unknown; propertyName: string }) => void> = {};
  const c = load({
    requestAnimationFrame: (fn: SentBubbleFixesFrame) => frames.push(fn),
    setTimeout: () => 0, clearTimeout: () => {},
    getComputedStyle: () => ({ opacity: "0", lineHeight: "20px" }),
    matchMedia: () => ({ matches: still }),
  });
  const view = scroller({ answer: CUT_ANSWER });
  const classes = new Set(["answered", "sent", "more", "open"]);
  const props: Record<string, string> = {};
  const clip = {
    frame: CUT_OPEN, scrollTop: 0, clientHeight: 0, offsetWidth: 0,
    // a height written on it is the run's own, drawn at the frame's value; none, and
    // it stands at the height the sheet gives it open or cut
    getBoundingClientRect() { return { height: props.height ? this.frame : classes.has("open") ? CUT_OPEN : CUT_SHUT }; },
    style: {
      get height() { return props.height || ""; }, set height(v: string) { props.height = v; },
      setProperty: (k: string, v: string) => { props[k] = v; }, removeProperty: (k: string) => { delete props[k]; },
      getPropertyValue: (k: string) => props[k] || "",
    },
    addEventListener: (type: string, fn: (e: { target: unknown; propertyName: string }) => void) => { heard[type] = fn; },
    removeEventListener: (type: string) => { delete heard[type]; },
  };
  const stack = { style: { transform: "" } };
  const el = { replyview: view, sentwrap: { children: [] as unknown[] } };
  const write = (band: number) => {
    view.band = c.sentBand(el, band);
    view.scrollTop = Math.max(0, Math.min(view.scrollTop, view.scrollHeight - view.clientHeight));
  };
  const panel = {
    classList: {
      contains: (k: string) => classes.has(k),
      toggle: (k: string, on: boolean) => { if (on) classes.add(k); else classes.delete(k); return on; },
      add: (...k: string[]) => { for (const one of k) classes.add(one); },
      remove: (...k: string[]) => { for (const one of k) classes.delete(one); },
    },
    querySelector: (sel: string) => sel === ".answclip" ? clip : stack,
    parentNode: { scrollTop: 0 },
    style: { transform: "" },
    // what the page's room does: the band written again at the panel's height
    answRoom: () => write(CUT_BASE + clip.getBoundingClientRect().height),
  };
  el.sentwrap.children.push(panel);
  write(CUT_BASE + CUT_OPEN);
  view.scrollTop = top === "end" ? view.scrollHeight - view.clientHeight : top;
  const seen: { gap: number; top: number }[] = [];
  const read = () => seen.push({ gap: (view.clientHeight - view.band) - (CUT_ANSWER - view.scrollTop), top: view.scrollTop });
  c.openAnswered(panel, false);
  flush(); read();
  if (!still) {
    // the run's frames, the last one a step short of the cut, which the landing takes
    for (const h of [CUT_OPEN, 205, 150, 100, 72, 61]) {
      clip.frame = h;
      write(CUT_BASE + h);
      flush(); read();
    }
    heard.transitionend({ target: clip, propertyName: "height" });
    flush(); read();
  }
  return { seen, view, held: c.heldSlack(view) };
}

test("a bubble cut back with the answer scrolled to its end leaves no blank space: the answer comes down with the bubble", () => {
  for (const still of [false, true]) {
    const how = still ? "with motion turned off" : "on the run";
    const { seen, view, held } = cutBack({ top: "end", still });
    for (const [i, frame] of seen.entries())
      assert.ok(Math.abs(frame.gap) <= 0.5, `${frame.gap}px of blank space between the answer and the bubble on frame ${i} (${how})`);
    assert.equal(held, 0, `room was left held under the answer once the bubble was cut back (${how})`);
    assert.equal(view.scrollTop, CUT_ANSWER + CUT_BASE + CUT_SHUT - view.clientHeight, `the answer does not end at the cut bubble (${how})`);
  }
});

test("a bubble cut back with the reader higher up the answer moves nothing the reader sees", () => {
  const { seen, held } = cutBack({ top: 600 });
  assert.deepEqual([...new Set(seen.map(frame => frame.top))], [600], "the answer moved while the bubble was cut back");
  assert.equal(held, 0, "room was left held under the answer");
});

test("a send never glides the answer, whatever moved it", () => {
  const s = page();
  const moved: string[] = [];
  for (const key of ["reply", "answwrap"] as const) {
    const part = s.make("div");
    s.el.box.appendChild(part);
    s.set(part, { left: 20, top: 70, width: 300, height: 120 });
    part.animate = () => { moved.push(key); return { cancel() {} } as SentFlightDrawnLayerRun; };
    s.el[key] = part;
  }
  const motion = s.arm();
  // something lays the answer out 20px higher while the bubble takes its room
  for (const key of ["reply", "answwrap"] as const) s.set(s.el[key]!, { left: 20, top: 50, width: 300, height: 120 });
  s.seat(motion);
  assert.deepEqual(moved, [], "the answer glided with the send");
});

test("the merge never glides the answer either", () => {
  const merge = LOGIC.slice(LOGIC.indexOf("function sentMerge(el, run){"), LOGIC.indexOf("function sentMergeLand(el){"));
  const around = merge.slice(merge.indexOf("const around ="), merge.indexOf(";", merge.indexOf("const around =")));
  assert.ok(around, "the merge names nothing it moves");
  assert.doesNotMatch(around, /el\.reply|el\.answwrap/, "the merge moves the answer");
});

test("the Mac board's snap fits the answer the same whatever stands in the bubbles' seat", () => {
  // the desktop's own boxBand, snapCard and answerLines, run on a stand-in card: the
  // answer's scroller 500px tall, its line 28px with its letters' boxes 21px tall in
  // it, the bar 40px under it, and a seat of bubbles of three heights over the bar
  const DESKTOP = readFileSync(path.join(ROOT, "index.html"), "utf8");
  const fn: (name: string) => string = name => { const at = DESKTOP.indexOf("function " + name + "("); return DESKTOP.slice(at, DESKTOP.indexOf("\n}\n", at) + 2); };
  const written = [];
  for (const seat of [0, 73, 150]) {
    const style = () => { const p: Record<string | symbol, string> = {}; return new Proxy<SentBubbleFixesSnapStyle>({ getPropertyValue: k => p[k] || "", setProperty: (k, v) => { p[k] = v; } }, { get: (t, k) => k in t ? t[k] : p[k] || "", set: (t, k, v) => { p[k] = String(v); return true; } }); };
    const rect: (r: { top: number; height: number }) => () => SentBubbleFixesClientRect = r => () => ({ left: 0, right: 0, width: 0, ...r, bottom: r.top + r.height });
    const first = { getBoundingClientRect: rect({ top: 100, height: 28 }) };
    const reply: SentBubbleFixesSnapCard["reply"] = { style: style(), children: [first], childNodes: [] };
    // the answer's words, one line of them every 28px from its top
    reply.childNodes.push({ nodeType: 3, textContent: "words", parentElement: reply,
      rects: Array.from({ length: 18 }, (_, k) => rect({ top: 100 + 28 * k + 3.5, height: 21 })()) });
    const view = { style: style(), scrollTop: 0, getBoundingClientRect: rect({ top: 100, height: 500 }) };
    const pendwrap = { getBoundingClientRect: rect({ top: 560 - seat, height: 40 + seat }) };
    const sentwrap = { getBoundingClientRect: rect({ top: 560 - seat, height: seat }) };
    const el: SentBubbleFixesSnapCard = { box: { classList: { contains: c => c === "sel" } },
      reply, replyview: view, pendwrap, sentwrap, answ: null, answwrap: null, titleEl: { style: style() } };
    const context = vm.createContext({
      FOCUS: true, els: { card: el }, selectedId: "card", stageScale: 1,
      sentPanels: () => [],
      getComputedStyle: node => ({ lineHeight: "28px", marginBottom: node === view ? "3.5px" : "0px", paddingTop: "0px", font: "18px x" }),
      // a range reads back the lines of the words it was set on
      document: { createRange: () => { let on: SentBubbleFixesSnapText | null = null;
        return { selectNodeContents: n => { on = n; }, getClientRects: () => on ? on.rects : [] }; } },
      Element: class {},
    } satisfies SentBubbleFixesSnapGlobals);
    // the title is fitted to its lines first, by card-logic.js's own fitTitle,
    // which leaves a title that is not laid out, as this stand-in is, as it is
    const at = LOGIC.indexOf("function fitTitle(");
    vm.runInContext(fn("boxBand") + fn("snapCard") + fn("answerLines") + LOGIC.slice(at, LOGIC.indexOf("\n}\n", at) + 2), context);
    vm.runInContext("snapCard()", context);
    written.push(view.style.marginBottom);
  }
  assert.ok(written[0], "the snap wrote nothing");
  // the cut stood at 556, the clear air over the bar's line at 560 (rounded up in the
  // band), in the letters of the 17th line (551.5 to 572.5): the answer ends at the foot of
  // the 16th, whose letters end at 544.5, at 548, 8px up
  assert.equal(written[0], "11.50px", "the answer did not end on its last line clear of the bar's line");
  assert.deepEqual(written, [written[0], written[0], written[0]], `the answer was snapped to another place for each seat: ${written.join(", ")}`);
});

// ---- 4. the fade over the answer does not jump once a bubble stands open ----------------
test("the answer's fade follows a bubble opening and cut back on every frame, so nothing changes once it stops", () => {
  // a bubble opening from 58px to 240px and cut back again, as openAnswered
  // leaves it for the length of each run (answSpan), and the band the page
  // measures to its top edge on each frame: the band written on the frame the
  // run lands must already be the one the open (or cut) bubble stands at
  const c = load({ requestAnimationFrame: () => 0 });
  const clip = { height: 58, getBoundingClientRect() { return { height: this.height }; } };
  const panel: SentBubbleFixesFadePanel = { classList: { contains: k => k === "answered" }, answSpan: null, querySelector: () => clip };
  const el = { sentwrap: { children: [panel] } };
  const run = (from: number, to: number, steps: number[]) => {
    panel.answSpan = { from, to, band: null };
    const written = [];
    for (const h of steps){ clip.height = h; written.push(c.sentBand(el, 60 + h)); }
    panel.answSpan = null;
    const landed = c.sentBand(el, 60 + to);
    return { written, landed };
  };
  const open = run(58, 240, [58, 100, 160, 210, 240]);
  assert.deepEqual(open.written, [118, 160, 220, 270, 300], "the band did not follow the bubble opening");
  assert.equal(open.landed, open.written.at(-1), "the band jumped once the bubble stood open");
  const cut = run(240, 58, [240, 180, 110, 70, 58]);
  assert.equal(cut.written[0], 300, "the band left the bubble's top edge as the cut back set off");
  assert.deepEqual(cut.written, [300, 240, 170, 130, 118], "the band did not follow the bubble coming down");
  assert.equal(cut.landed, cut.written.at(-1));
});

// ---- 7. a shorter message moves left at a gentler pace as the bubbles join ---------------
test("as two bubbles join, the shorter message moves left at a gentler pace and still lands before the joined bubble comes up", () => {
  // the share of its sideways move a shorter message's words (and its drop's
  // edge) have made at each ms of the 1000ms merge: before, 450ms on a smooth
  // step, its fastest a third of the whole move in 100ms
  const c = load();
  const spec = { U0: { left: 0, top: 0, right: 300, bottom: 50 }, L0: { left: 200, top: 76, right: 300, bottom: 126 },
    U1: { left: 0, top: 0, right: 300, bottom: 68 }, L1: { left: 0, top: 50, right: 300, bottom: 100 }, r: 18 };
  const travel = c.read("MERGE_TRAVEL"), length = c.read("MERGE_MS");
  let peak = 0, from = null, to = null, prev = 0;
  for (let ms = 0; ms <= length; ms++) {
    const ew = c.sentMergeShape(spec, ms / length).ew;
    assert.ok(ew >= prev - 1e-12, `the move went back at ${ms}ms`);
    peak = Math.max(peak, (ew - prev) * 1000);
    if (from === null && ew > .001) from = ms;
    if (to === null && ew >= .999) to = ms;
    prev = ew;
  }
  assert.ok(peak <= 2.2, `its fastest is ${peak.toFixed(2)} of the move a second`);
  assert.ok(to! - from! >= 600, `the move takes only ${to! - from!}ms`);
  assert.equal(c.sentMergeShape(spec, travel).ew, 1, "the words have not landed when the joined bubble starts to come up");
});

// ---- 5. no Open and Download under an attachment ----------------------------------------
test("an attachment shows its name with no Open and Download links: a document's name opens it, a player stays a player", () => {
  // every message and answer is drawn by the shared renderer, sent bubbles and
  // the Mac's chat included, so this is what all of them show
  const markdown: CardMarkdownApi = require(path.join(ROOT, "card-markdown.js"));
  const files = {
    pdf: "/uploads/1791398534302337000-Meeting%20report.pdf", doc: "/uploads/1791398534302337001-Notes.docx",
    audio: "/uploads/1791398534302337002-Voice%20memo.wav", video: "/uploads/1791398534302337003-Clip.mp4",
  };
  for (const [kind, file] of Object.entries(files)) {
    const html = markdown.render("Here it is:\n\n" + file);
    assert.doesNotMatch(html, />\s*Open\s*</, `${kind}: an Open link stands under it`);
    assert.doesNotMatch(html, />\s*Download\s*</, `${kind}: a Download link stands under it`);
    assert.doesNotMatch(html, /attachment-links|download=1|\sdownload[\s>]/, `${kind}: download markup is drawn`);
    const name = /class="attachment-name"[^>]*>([^<]+)</.exec(html);
    assert.ok(name, `${kind}: the file's name is not shown`);
    assert.doesNotMatch(name[1], /^\d{13}/, `${kind}: the name carries the upload's stamp`);
    if (kind === "pdf" || kind === "doc")
      assert.match(html, new RegExp('<a class="attachment-name" href="' + file.replace(/[.]/g, "\\.") + '" target="_blank" rel="noopener">'),
        `${kind}: the document's name is not its link`);
    else assert.match(html, new RegExp("<" + kind + " controls"), `${kind}: the player is gone`);
  }
  // an image is still drawn as a picture
  assert.match(markdown.render("/uploads/1791398534302337004-plot.png"), /<img class="shot"/);
});

// ---- 6. the send flight on the Mac: no pause as it flies out, no lag, no hold ------------
test("the first frame drawn after a send already has the box on its way, on time or late", () => {
  // the browser holds the flight a frame in until it draws it, however late
  // that first frame comes after the send's own work
  for (const first of [1000 / 60, 500]) {
    const s = page();
    s.fly();
    const start = drawn(s.shell()!, 0);
    s.frame(first);
    const layers = s.shell()!.querySelectorAll(".sentmorph-clip, .sentmorph-ground, .sentmorph-target");
    for (const node of layers)
      assert.equal(running(node)!.currentTime, 1000 / 60, `a layer is not held a frame into the flight for its first frame at ${first.toFixed(1)}ms`);
    const got = drawn(s.shell()!, 1000 / 60), want = s.context.sentMorphBox(FROM, TO, s.context.sentTrack(1000 / 60));
    assert.ok((got.left - start.left) / (TO.left - FROM.left) >= 0.1,
      `the box stands on the row on the first frame drawn at ${first.toFixed(1)}ms (left ${got.left})`);
    for (const key of ["left", "top", "width", "height"] as const)
      assert.ok(Math.abs(got[key] - want[key]) <= 0.2, `the first frame drawn at ${first.toFixed(1)}ms is not one frame into the flight (${key} ${got[key]}, ${want[key]})`);
  }
});

test("the page's own frames in the air only read the seat: they write nothing and hand nothing over, so the browser moves the box", () => {
  // the frame-by-frame flight laid the page out every frame and stood still
  // whenever the page was busy; now the page's frames only watch the seat
  const s = page();
  s.fly();
  s.frame(1000 / 60);
  for (const now of [100, 200, 300]) {
    s.logging(true);
    s.frame(now);
    s.logging(false);
    assert.ok(s.log.includes("read"), `the frame at ${now}ms did not look at the seat`);
    assert.deepEqual(s.log.filter(what => what !== "read"), [], `the frame at ${now}ms wrote to the page or handed the flight over (${s.log.join(" ")})`);
  }
});

test("a seat that moves in the air is met from the frame it is seen on, and the flight carries on from there", () => {
  // the frame-by-frame flight followed the seat it read every frame; the
  // watching page does the same, handing the rest of the flight over once
  const s = page();
  const p = s.fly();
  s.frame(1000 / 60);
  s.frame(200);
  const moved = { left: TO.left - 20, top: TO.top - 30, width: TO.width + 20, height: TO.height + 10 };
  s.set(p, moved);
  s.logging(true);
  s.frame(217);
  s.logging(false);
  assert.ok(s.log.includes("animate"), "the moved seat was not handed over");
  for (const ms of [217, 300, 450, 650]) {
    const got = drawn(s.shell()!, ms), want = s.context.sentMorphBox(FROM, moved, s.context.sentTrack(ms));
    for (const key of ["left", "top", "width", "height"] as const)
      assert.ok(Math.abs(got[key] - want[key]) <= 0.2, `the flight is not going to the moved seat at ${ms}ms (${key} ${got[key]}, ${want[key]})`);
  }
  s.logging(true);
  s.frame(233);
  s.logging(false);
  assert.ok(!s.log.includes("animate"), "the flight was handed over again with the seat standing still");
});

test("the flying box has a layer of its own, so the page under it is not painted again as it moves", () => {
  const css = readFileSync(path.join(ROOT, "card-tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const at = css.indexOf(".sentmorph{");
  assert.ok(at >= 0, "no rule for the flying box");
  assert.match(css.slice(at, css.indexOf("}", at)), /will-change:transform/);
});
