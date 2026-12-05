// The board's small notices (showNotice in card-logic.js; its look in card-tokens.css): one at a time, rising
// from the bottom, two seconds, fading out. Run against card-logic.js alone on a fake page and a fake clock, with
// no browser or board: the boxes it draws, where it puts them and what it does to the phone's five glass buttons.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const source: (name: string) => string = name => readFileSync(path.join(ROOT, name), "utf8");

interface FakeBox {
  tag: string; className: string; textContent: string; children: FakeBox[]; parent: FakeBox | null;
  style: Record<string, string>; classList: { add(c: string): void; remove(c: string): void; contains(c: string): boolean };
  animations: { keyframes: Record<string, string>[]; opts: { duration: number; easing: string; fill?: string } }[];
  rect: { left: number; top: number; width: number; height: number; right: number; bottom: number };
  id: string; parentElement: FakeBox | null; offsetWidth: number; offsetHeight: number; isConnected: boolean;
  appendChild(c: FakeBox): FakeBox; remove(): void; setAttribute(k: string, v: string): void;
  addEventListener(type: string, fn: (e: any) => void): void; handlers: Record<string, ((e: any) => void)[]>; setPointerCapture(id: number): void;
  animate(k: Record<string, string>[], o: { duration: number; easing: string; fill?: string }): unknown;
  querySelector(sel: string): FakeBox | null; getBoundingClientRect(): FakeBox["rect"];
  innerHTML: string; dataset: Record<string, string>;
}

// one fake page: a layer's parent, the phone's row of buttons when asked, a clock the test turns
function page(phone: boolean, cardRect?: { left: number; top: number; width: number; height: number }) {
  let now = 0, next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const made: FakeBox[] = [];
  const classes = (box: FakeBox) => box.className.split(" ").filter(Boolean);
  const make = (tag: string): FakeBox => {
    const box: FakeBox = {
      tag, id: "", className: "", textContent: "", children: [], parent: null, style: {}, animations: [], dataset: {}, handlers: {},
      get parentElement() { return box.parent; },
      rect: { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }, offsetWidth: 0, offsetHeight: 0, isConnected: true,
      classList: {
        add(c) { if (!classes(box).includes(c)) box.className = (box.className + " " + c).trim(); },
        remove(c) { box.className = classes(box).filter(x => x !== c).join(" "); },
        contains: c => classes(box).includes(c),
      },
      appendChild(c) { c.parent = box; box.children.push(c); return c; },
      remove() { if (box.parent) box.parent.children = box.parent.children.filter(x => x !== box); box.parent = null; box.isConnected = false; },
      setAttribute() {}, setPointerCapture() {},
      addEventListener(type, fn) { (box.handlers[type] = box.handlers[type] || []).push(fn); },
      animate(keyframes, opts) { box.animations.push({ keyframes, opts }); return {}; },
      querySelector(sel) {
        if (sel === ".nttx") return box.children.find(c => classes(c).includes("nttx")) || null;
        return null;
      },
      getBoundingClientRect: () => (box.id === "noticelayer" ? parent.rect : box.rect),
      innerHTML: "",
    };
    Object.defineProperty(box, "innerHTML", { get: () => "", set(html: string) {
      box.children = [];
      const words = make("span"); words.className = "nttx"; words.parent = box; box.children.push(words);
      // its words take as many lines as the fixture says, each 16.56 px (12 px at 1.38)
      Object.defineProperty(words, "offsetHeight", { get: () => sizes.lines * 16.56 });
      void html;
    } });
    made.push(box);
    return box;
  };
  const body = make("body");
  const parent: FakeBox = make("div"); parent.rect = { left: 0, top: 0, width: phone ? 390 : 1512, height: phone ? 844 : 949, right: 0, bottom: 0 };
  const dock = make("nav");
  dock.rect = { left: 18.7, top: 780.6, width: 352.7, height: 47.3, right: 371.4, bottom: 827.9 };
  parent.appendChild(dock);
  body.appendChild(parent);
  const layerHost = phone ? parent : body;
  const card = cardRect ? make("main") : null;
  if (card && cardRect) card.rect = { ...cardRect, right: cardRect.left + cardRect.width, bottom: cardRect.top + cardRect.height };
  const sizes = { width: 285.4, height: 31.4, lines: 1 };
  const document = {
    createElement: (tag: string) => {
      const el = make(tag);
      // a notice's box measures as the fixture says, once it is in the layer
      Object.defineProperty(el, "offsetWidth", { get: () => sizes.width });
      Object.defineProperty(el, "offsetHeight", { get: () => sizes.height });
      return el;
    },
    createTextNode: (text: string) => { const node = make("#text"); node.textContent = text; return node; },
    getElementById: (id: string) => (id === "dock" && phone ? dock : null),
    body,
  };
  const ctx: any = vm.createContext({
    document, console, setTimeout: (fn: () => void, ms = 0) => { const id = next++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id: number) => { timers.delete(id); },
    getComputedStyle: () => ({ borderTopLeftRadius: "12px", lineHeight: "16.56px" }),
    openReport: () => null, Date: { now: () => now },
  });
  vm.runInContext(source("card-logic.js"), ctx);
  vm.runInContext(`noticeHost.phone = ${phone};`, ctx);
  if (card) { ctx.pageCard = card; vm.runInContext("noticeHost.card = () => pageCard;", ctx); }
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      let due: [number, { at: number; fn: () => void }] | null = null;
      for (const entry of timers) if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
      if (!due) break;
      timers.delete(due[0]); now = due[1].at; due[1].fn();
    }
    now = end;
  };
  const layer = () => made.find(b => b.id === "noticelayer" && b.isConnected);
  // the notices standing in the layer: each is a wrap with a box, whose words are its .nttx
  const standing = () => {
    const l = layer();
    return l ? l.children.map(w => ({ wrap: w, box: w.children[0], words: w.children[0].children[0].textContent })) : [];
  };
  return { ctx, advance, standing, dock, sizes };
}

test("a notice rises from below the window, stays two seconds, then fades out over 280 ms", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("photo.heic: Upload failed. Please try again.");
  let now = p.standing();
  assert.equal(now.length, 1);
  assert.equal(now[0].words, "photo.heic: Upload failed. Please try again.");
  const rise = now[0].wrap.animations[0];
  assert.equal(rise.opts.duration, 280, "it rises over 280 ms");
  assert.match(rise.keyframes[0].transform, /^translateY\(\d/, "it starts below its place");
  assert.equal(rise.keyframes[1].transform, "translateY(0)", "and ends in it");
  assert.equal(now[0].box.className, "notice err");
  p.advance(280 + 2000 - 1);
  assert.equal(now[0].box.animations.length, 0, "it is still standing a moment before its two seconds are over");
  p.advance(2);
  const fade = now[0].box.animations[0];
  assert.equal(fade.opts.duration, 280, "it fades over 280 ms");
  assert.deepEqual(Array.from(fade.keyframes, k => k.opacity), [1, 0]);
  assert.ok(now[0].box.classList.contains("leaving"));
  p.advance(300);
  now = p.standing();
  assert.equal(now.length, 0, "and is gone once the fade is over");
});

test("one at a time: a new notice replaces the one showing, which leaves first", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("Can't reach the board.");
  p.advance(500);
  p.ctx.showNotice("Your Cartesia credits have run out.");
  let now = p.standing();
  assert.equal(now.length, 1, "the second waits while the first leaves");
  assert.equal(now[0].words, "Can't reach the board.");
  assert.ok(now[0].box.classList.contains("leaving"));
  p.advance(300);
  now = p.standing();
  assert.equal(now.length, 1, "never two on the screen");
  assert.equal(now[0].words, "Your Cartesia credits have run out.");
  assert.equal(now[0].box.className, "notice warn", "a thing held back is a warning");
  // three in a row: only the newest of the two that wait comes
  p.ctx.showNotice("first of two");
  p.ctx.showNotice("second of two");
  p.advance(300);
  assert.equal(p.standing().length, 1);
  assert.equal(p.standing()[0].words, "second of two");
  p.advance(5000);
  assert.equal(p.standing().length, 0);
});

test("the same words again while they stand keep standing a little longer and nothing moves", () => {
  const p = page(false);
  p.ctx.showNotice("Can't reach Cartesia.");
  p.advance(1500);
  p.ctx.showNotice("Can't reach Cartesia.");
  const now = p.standing();
  assert.equal(now.length, 1);
  assert.equal(now[0].box.animations.length, 0, "no second motion");
  p.advance(1999);
  assert.equal(now[0].box.animations.length, 0, "it is given its two seconds again");
  p.advance(2);
  assert.equal(now[0].box.animations.length, 1);
});

test("a place takes back its own line: the one showing, or the one waiting", () => {
  const p = page(false);
  p.ctx.showNotice("snooze failed (503): try again", { source: "flag:1" });
  p.advance(400);
  p.ctx.hideNotice("flag:2");
  assert.ok(!p.standing()[0].box.classList.contains("leaving"), "another card's tap takes nothing back");
  p.ctx.showNotice("", { source: "flag:1" });
  assert.ok(p.standing()[0].box.classList.contains("leaving"), "the next tap on the same card, with no words, takes it back");
  p.advance(300);
  assert.equal(p.standing().length, 0);
  p.ctx.showNotice("one", { source: "a" });
  p.advance(400);
  p.ctx.showNotice("two", { source: "b" });
  p.ctx.hideNotice("b");
  p.advance(5000);
  assert.equal(p.standing().length, 0, "the waiting line was taken back before it came");
});

test("the kind a line has: failures red, things held back or skipped amber, good news green", () => {
  const p = page(false);
  const kind: (text: string) => string = text => p.ctx.noticeKindOf(text);
  for (const text of ["photo.heic: Upload failed. Please try again.", "snooze failed (503): try again", "Can't reach the board.",
    "send held: fifty messages are still unconfirmed on this phone; wait for the board, or take some back"]) assert.equal(kind(text), "err", text);
  for (const text of ["done not confirmed: try again", "snooze skipped: a new message arrived", "Your Cartesia credits have run out.",
    "Add a Cartesia key in Settings first.", "Already listening on another screen.", "Listening stops after an hour.",
    "that folder is already open as facilitator"]) assert.equal(kind(text), "warn", text);
  for (const text of ["Microphone allowed. Hold again to talk.", "Developer mode on", "Developer mode off"]) assert.equal(kind(text), "ok", text);
});

test("on the Mac it stands 24 px under the card on show, centred on it, and no wider than 440 px", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("photo.heic: Upload failed. Please try again.");
  const now = p.standing()[0];
  assert.equal(now.box.style.maxWidth, "440px");
  assert.equal(now.wrap.style.top, 93 + 766 + 24 + "px");
  assert.equal(Number.parseFloat(now.wrap.style.left), 497 + 518 / 2 - 285.4 / 2);
  assert.equal(now.box.style.borderBottomLeftRadius, undefined, "the Mac's corners are the sheet's own");
});

test("on the phone it stands 5 px above the row's bottom edge, over the glass buttons, with its bottom corners 22 px", () => {
  const p = page(true);
  p.ctx.showNotice("photo.heic: Upload failed. Please try again.");
  const now = p.standing()[0];
  assert.equal(now.box.style.maxWidth, "352.7px", "no wider than the row of buttons");
  assert.equal(Number.parseFloat(now.wrap.style.top).toFixed(1), (827.9 - 5 - 31.4).toFixed(1));
  assert.equal(now.box.style.borderBottomLeftRadius, "19.4px", "22 px, but never more than the height leaves under the top corners");
  assert.equal(now.box.style.borderBottomRightRadius, "19.4px");
  p.sizes.height = 58;
  p.ctx.hideNotice(); p.advance(300);
  p.ctx.showNotice("a two line notice that is long enough to need a second line to say it");
  const tall = p.standing()[0];
  assert.equal(tall.box.style.borderBottomLeftRadius, "22px");
});

test("on the phone the five glass buttons go to a tenth while a notice shows, and come back after it, over 220 ms evenly", () => {
  const p = page(true);
  assert.equal(p.dock.className, "");
  p.ctx.showNotice("Can't reach your Mac.");
  assert.equal(p.dock.className, "ntdim");
  p.advance(2600);
  assert.equal(p.dock.className, "ntback", "the row comes back once the notice is gone");
  p.advance(300);
  assert.equal(p.dock.className, "", "and its own look after the fade back");
  // a notice that replaces another keeps the buttons where they are: no flicker between the two
  p.ctx.showNotice("one"); p.advance(300);
  p.ctx.showNotice("two"); p.advance(300);
  assert.equal(p.dock.className, "ntdim");
  const row = source("m.html");
  assert.match(row, /#dock\.ntdim \.dockbtn\.dockbtn\{opacity:\.1; transition:opacity \.22s linear\}/);
  assert.match(row, /#dock\.ntback \.dockbtn\.dockbtn\{transition:opacity \.22s linear\}/);
});

test("a failure that can be reported carries the button after its words", () => {
  const p = page(false);
  p.ctx.showNotice("Cartesia couldn't transcribe that. Hold again.", { report: { step: "speech to text: failed", reason: "x", error: "y" } });
  const now = p.standing()[0];
  const words = now.box.children[0];
  assert.ok(words.children.some(c => /rptbtn rptnote/.test(c.className)), "the button is in the words");
});

test("the look is the sheet: 12 px text, white, 440 px at most, a neutral grey shadow at 35 percent, no purple", () => {
  const css = source("card-tokens.css");
  const rule = (selector: string) => {
    const from = css.indexOf(selector);
    assert.ok(from >= 0, selector);
    return css.slice(from, css.indexOf("}", from) + 1);
  };
  const box = rule("#noticelayer .notice{");
  assert.match(box, /max-width:440px/);
  assert.match(box, /font:400 12px\/1\.38 var\(--sans\)/);
  assert.match(box, /background:#fff; border-radius:12px/);
  assert.match(box, /box-shadow:0 1px 2px rgba\(0,0,0,\.028\), 0 8px 26px rgba\(0,0,0,\.056\)/, "the mock's two shadows, each at 35 percent");
  assert.doesNotMatch(css.slice(css.indexOf("the board's small notices")), /432bff/i);
  assert.match(rule("#noticelayer{"), /pointer-events:none/, "the layer takes no touch");
  assert.match(rule("#noticelayer .rptbtn.rptnote{"), /pointer-events:auto/, "only the report button does");
});

test("the times are 2 s on screen (3.5 s for a long one), 280 ms in and out, 220 ms for the row", () => {
  const logic = source("card-logic.js");
  assert.match(logic, /const NOTICE_STAY_MS = 2000;/);
  assert.match(logic, /const NOTICE_STAY_LONG_MS = 3500;/);
  assert.match(logic, /const NOTICE_LONG_WORDS = 10;/);
  assert.match(logic, /const NOTICE_MS = 280;/);
  assert.match(logic, /const NOTICE_DOCK_MS = 220;/);
  assert.match(logic, /const NOTICE_GAP_MAC = 24;/);
  assert.match(logic, /const NOTICE_GAP_PHONE = 5;/);
  assert.match(logic, /const NOTICE_BOTTOM_ROUND = 22;/);
});

test("a long notice, or one with the Report to developer button, stays 3.5 s; every other stays 2 s", () => {
  const rep = { step: "s", reason: "x", error: "y" };
  const long = [
    "send held: fifty messages are still unconfirmed on this phone; wait for the board, or take some back",
    "The microphone is off for Facilitator. Turn it on in System Settings, Privacy and Security, Microphone.",
    "The microphone is off for Facilitator. Turn it on in the iPhone's Settings.",
    "No card can be made while fifty messages are still unconfirmed on this phone",
    "Could not confirm the card was made; it will show here if it was",
    "a.png: Upload failed. Please try again.\nb.mov: Unsupported file type.",
    "one two three four five six seven eight nine ten eleven",
  ];
  const short = [
    "photo.heic: Upload failed. Please try again.", "snooze failed (503): try again", "snooze skipped: a new message arrived",
    "done skipped: a newer tap replaced it", "Can't reach the board.", "Can't reach your Mac.", "Cartesia refused the key. Check it in Settings.",
    "Your Cartesia credits have run out.", "Add a Cartesia key in Settings first.", "Already listening on another screen.",
    "Open Facilitator on your Mac to use speech to text.", "Listening stops after an hour.", "Stopped listening after 2 minutes of silence.",
    "Microphone allowed. Hold again to talk.", "Developer mode on", "The folder picker needs the server restart.",
    "that folder is outside your home folder", "one two three four five six seven eight nine ten",
  ];
  const p = page(false);
  for (const text of long) assert.equal(p.ctx.noticeStay({ text }), 3500, text);
  for (const text of short) assert.equal(p.ctx.noticeStay({ text }), 2000, text);
  for (const text of ["Cartesia couldn't transcribe that. Hold again.", "Stopped listening: the connection dropped.", "The card could not be made: x"]) {
    assert.equal(p.ctx.noticeStay({ text, report: rep }), 3500, text);
  }
  // timed: a long one fades after 3.5 s, a short one after 2 s, and the same long words again stand 3.5 s more
  const q = page(false);
  q.ctx.showNotice(long[3]);
  const now = q.standing();
  q.advance(280 + 3500 - 1);
  assert.equal(now[0].box.animations.length, 0, "still standing a moment before 3.5 s are over");
  q.advance(2);
  assert.equal(now[0].box.animations.length, 1, "fading once they are");
  q.advance(300);
  q.ctx.showNotice("Cartesia couldn't transcribe that. Hold again.", { report: rep });
  const withButton = q.standing();
  q.advance(280 + 3500 - 1);
  assert.equal(withButton[0].box.animations.length, 0);
  q.advance(2);
  assert.equal(withButton[0].box.animations.length, 1);
  q.advance(300);
  q.ctx.showNotice(long[4]);
  q.advance(2000);
  q.ctx.showNotice(long[4]);
  const again = q.standing();
  q.advance(3499);
  assert.equal(again[0].box.animations.length, 0, "the same long words again are given 3.5 s again");
  q.advance(2);
  assert.equal(again[0].box.animations.length, 1);
  const r = page(true);
  r.ctx.showNotice("Can't reach your Mac.");
  const shortNow = r.standing();
  r.advance(280 + 2000 + 1);
  assert.equal(shortNow[0].box.animations.length, 1, "a short one fades after 2 s, on the phone too");
});

test("ten words or fewer that wrap onto a second line where they stand stay 3.5 s, and on one line 2 s", () => {
  const text = "Screenshot 2026-12-03 at 10.42.11 AM.png: Upload failed. Please try again.";
  const p = page(true);
  assert.equal(p.ctx.noticeStay({ text }), 2000, "ten words, no line break: short by its words alone");
  p.sizes.lines = 2;
  p.ctx.showNotice(text);
  const now = p.standing();
  p.advance(280 + 3500 - 1);
  assert.equal(now[0].box.animations.length, 0, "two lines as drawn: still standing a moment before 3.5 s are over");
  p.advance(2);
  assert.equal(now[0].box.animations.length, 1, "fading once they are");
  p.advance(300);
  p.ctx.showNotice(text);
  p.advance(1000);
  p.ctx.showNotice(text);
  const again = p.standing();
  p.advance(3499);
  assert.equal(again[0].box.animations.length, 0, "the same wrapped words again are given 3.5 s again");
  p.advance(2);
  assert.equal(again[0].box.animations.length, 1);
  const q = page(false);
  q.ctx.showNotice(text);
  const one = q.standing();
  q.advance(280 + 2000 + 1);
  assert.equal(one[0].box.animations.length, 1, "on one line it fades after 2 s");
});

// the pointer or a finger on a notice: the fake box takes the events the page's script listens for
function pointer(box: FakeBox, type: string, x: number, y: number, t: number, extra: Record<string, unknown> = {}) {
  const e = { type, pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y, timeStamp: t, stopped: false, prevented: false,
    stopPropagation() { e.stopped = true; }, preventDefault() { e.prevented = true; }, ...extra };
  for (const fn of box.handlers[type] || []) fn(e);
  return e;
}
// a drag of the box from (0, 0), one move every 16 ms along the path, ending where the last point is
function drag(p: ReturnType<typeof page>, box: FakeBox, path: [number, number][], stepMs = 16, extra: Record<string, unknown> = {}) {
  let t = 1000;
  pointer(box, "pointerdown", 0, 0, t, extra);
  for (const [x, y] of path) { t += stepMs; pointer(box, "pointermove", x, y, t, extra); }
  pointer(box, "pointerup", path[path.length - 1][0], path[path.length - 1][1], t, extra);
}

test("a press that moves under a few pixels is a click and moves nothing", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("Can't reach the board.");
  p.advance(400);
  const { box, wrap } = p.standing()[0];
  drag(p, box, [[1, 1], [2, 2], [3, 0]]);
  assert.equal(wrap.style.transform, undefined, "it never followed");
  assert.equal(wrap.animations.length, 1, "only its rise");
  const click = { stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
  for (const fn of box.handlers.click) fn(click);
  assert.ok(!click.stopped && !click.prevented, "its click goes through to a button on it");
});

test("a notice follows the pointer, sideways and down freely and up by a quarter", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("Can't reach the board.");
  p.advance(400);
  const { box, wrap } = p.standing()[0];
  pointer(box, "pointerdown", 0, 0, 1000);
  pointer(box, "pointermove", 20, 12, 1100);
  assert.equal(wrap.style.transform, "translate(20px,12px)");
  pointer(box, "pointermove", -30, -40, 1200);
  assert.equal(wrap.style.transform, "translate(-30px,-10px)", "upward it gives a quarter");
});

test("let go past a third of its width, it slides off that way and fades, as if its time ran out", () => {
  for (const [path, to] of [[[[40, 0], [100, 0]], "translate(100px,0px)"], [[[-40, 0], [-100, 0]], "translate(-100px,0px)"]] as [[number, number][], string][]) {
    const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
    p.ctx.showNotice("Can't reach the board.");
    p.advance(400);
    const { box, wrap } = p.standing()[0];
    drag(p, box, path, 200);
    assert.ok(box.classList.contains("leaving"));
    const slide = wrap.animations[wrap.animations.length - 1];
    assert.equal(slide.keyframes[0].transform, to);
    assert.equal(slide.opts.duration, 280);
    assert.equal(slide.opts.fill, "forwards");
    assert.ok(Math.abs(parseFloat(slide.keyframes[1].transform.slice(10))) > 100, "and carries on the way it went");
    assert.deepEqual(Array.from(box.animations[0].keyframes, k => k.opacity), [1, 0]);
    p.advance(300);
    assert.equal(p.standing().length, 0, "gone as when its time runs out");
  }
});

test("a pull downward past a third of its height dismisses; upward never does", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("Can't reach the board.");
  p.advance(400);
  let { box } = p.standing()[0];
  drag(p, box, [[0, -60], [0, -120]], 200);
  assert.ok(!box.classList.contains("leaving"), "a long pull up springs back");
  p.ctx.hideNotice();
  p.advance(300);
  p.ctx.showNotice("Can't reach the board again.");
  p.advance(400);
  ({ box } = p.standing()[0]);
  drag(p, box, [[0, 6], [0, 12]], 200);
  assert.ok(box.classList.contains("leaving"), "12 px down is past a third of a 31 px notice");
  p.advance(300);
  assert.equal(p.standing().length, 0);
});

test("a short drag springs back over the board's own curve and its time carries on", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("Can't reach the board.");
  p.advance(400);
  const { box, wrap } = p.standing()[0];
  drag(p, box, [[20, 0], [30, 0]], 200);
  assert.ok(!box.classList.contains("leaving"));
  assert.equal(wrap.style.transform, "");
  const back = wrap.animations[wrap.animations.length - 1];
  assert.equal(back.keyframes[0].transform, "translate(30px,0px)");
  assert.equal(back.keyframes[1].transform, "translate(0px,0px)");
  assert.equal(back.opts.duration, 280);
  assert.equal(back.opts.easing, "cubic-bezier(.2,.8,.2,1)");
  p.advance(700);
  assert.ok(!box.classList.contains("leaving"), "it stands at least 600 ms more");
  p.advance(2000);
  assert.ok(box.classList.contains("leaving"), "and then hides by itself");
});

test("while held the notice's time to hide waits, then carries on with what was left", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("Can't reach the board.");
  p.advance(1500);   // 780 ms of its 2280 are left
  const { box } = p.standing()[0];
  pointer(box, "pointerdown", 0, 0, 1000);
  pointer(box, "pointermove", 20, 0, 1500);
  p.advance(10000);
  assert.ok(!box.classList.contains("leaving"), "held for ten seconds, it is still there");
  p.ctx.showNotice("Can't reach the board.");
  p.advance(10000);
  assert.ok(!box.classList.contains("leaving"), "the same words again do not start its time while held");
  pointer(box, "pointerup", 20, 0, 1600);
  p.advance(1990);
  assert.ok(!box.classList.contains("leaving"));
  p.advance(20);
  assert.ok(box.classList.contains("leaving"), "let go, it stands its time once more");
});

test("a quick flick dismisses however short, a slow short drag does not", () => {
  const quick = page(false, { left: 497, top: 93, width: 518, height: 766 });
  quick.ctx.showNotice("Can't reach the board.");
  quick.advance(400);
  const a = quick.standing()[0];
  drag(quick, a.box, [[10, 0], [22, 0], [34, 0]], 16);   // 34 px, but 0.75 px/ms
  assert.ok(a.box.classList.contains("leaving"));
  const slow = page(false, { left: 497, top: 93, width: 518, height: 766 });
  slow.ctx.showNotice("Can't reach the board.");
  slow.advance(400);
  const b = slow.standing()[0];
  drag(slow, b.box, [[10, 0], [22, 0], [34, 0]], 200);   // the same pull, 0.06 px/ms
  assert.ok(!b.box.classList.contains("leaving"));
});

test("a quick short pull held still before letting go is no flick: it springs back", () => {
  const p = page(false, { left: 497, top: 93, width: 518, height: 766 });
  p.ctx.showNotice("Can't reach the board.");
  p.advance(400);
  const { box, wrap } = p.standing()[0];
  pointer(box, "pointerdown", 0, 0, 1000);
  for (const [x, t] of [[10, 1016], [22, 1032], [34, 1048]]) pointer(box, "pointermove", x, 0, t);
  pointer(box, "pointerup", 34, 0, 1548);   // held still for 500 ms
  assert.ok(!box.classList.contains("leaving"));
  assert.equal(wrap.animations[wrap.animations.length - 1].keyframes[1].transform, "translate(0px,0px)");
});

test("a drag that ends on a button does not click it, and a finger on a notice does not reach the page under it", () => {
  const p = page(true);
  p.ctx.showNotice("The microphone is off for Facilitator.");
  p.advance(400);
  const { box } = p.standing()[0];
  const touch = { stopped: false, stopPropagation() { this.stopped = true; } };
  for (const fn of box.handlers.touchstart) fn(touch);
  assert.ok(touch.stopped, "the phone's drawer and card swipes never see it");
  drag(p, box, [[20, 0], [30, 0]], 200, { pointerType: "touch" });
  const click = { stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
  for (const fn of box.handlers.click) fn(click);
  assert.ok(click.stopped && click.prevented, "the click right after a drag is swallowed");
  p.advance(100);
  const later = { stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
  for (const fn of box.handlers.click) fn(later);
  assert.ok(!later.stopped, "and the next one is not");
});

test("a pull is the same on the phone, and a replacing notice still takes a held one away", () => {
  const p = page(true);
  p.ctx.showNotice("The microphone is off for Facilitator.");
  p.advance(400);
  const { box } = p.standing()[0];
  pointer(box, "pointerdown", 0, 0, 1000, { pointerType: "touch" });
  pointer(box, "pointermove", 30, 0, 1016, { pointerType: "touch" });
  p.ctx.showNotice("Can't reach the board.");
  assert.ok(box.classList.contains("leaving"));
  pointer(box, "pointerup", 30, 0, 1032, { pointerType: "touch" });
  p.advance(300);
  assert.equal(p.standing().length, 1);
  assert.equal(p.standing()[0].words, "Can't reach the board.");
});
