// The phone's keyboard stays up through a send. The send arrow and the bare row
// refuse the mouse press (phone-row-guard.test.cts), and past that the reply box
// takes the caret straight back when it loses it in the three seconds after a
// send's press: to the arrow, to the rest of the card's foot or to nothing, with
// no finger on the page since, no Escape, Tab or shortcut key, and the page in
// front. It is put back in the focusout, never the blur: the phone hears of a
// blur just after the blur event, and a focus inside it would leave the phone
// believing the box let go. The page's own letting go is never undone, and a
// keyboard that goes down all the same soon after a hand-back lets the box go
// with it. m.html's own section runs here in node:vm on a fake page and clock;
// no browser, no board, no network.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const PHONE: string = fs.readFileSync(path.join(__dirname, "..", "m.html"), "utf8");
const START = "// ---- the caret stays in the box through a send";
const END = "// ---- what the phone has asked the board and not yet heard back on";
function section() {
  const a = PHONE.indexOf(START), b = PHONE.indexOf(END);
  assert.ok(a >= 0 && b > a, "the hand-back's section is in the phone page");
  return PHONE.slice(a, b);
}
// a function of the phone page's, whole, from its first line to its closing brace
function fn(name: string) {
  const a = PHONE.indexOf("\nfunction " + name + "(");
  assert.ok(a >= 0, name);
  return PHONE.slice(a, PHONE.indexOf("\n}\n", a) + 2);
}

type Node = { name: string; tag: string; isConnected: boolean; isContentEditable: boolean; focused: { preventScroll?: boolean }[];
  matches(sel: string): boolean; focus(o?: { preventScroll?: boolean }): void; blur(): void };

function page() {
  let now = 0;
  const docListeners: Record<string, ((e: unknown) => void)[]> = {}, winListeners: Record<string, ((e: unknown) => void)[]> = {};
  const trail: unknown[][] = [];
  const body = { name: "body" };
  const document = {
    activeElement: body as unknown, body, hidden: false, win: true,
    hasFocus() { return this.win; },
    addEventListener(type: string, f: (e: unknown) => void) { (docListeners[type] ||= []).push(f); },
  };
  let onBlur: ((n: Node) => void) | null = null;
  // who the page said was letting go, as the input trail reads it at each blur
  const reasons: string[] = [];
  const node = (name: string, tag: string): Node => ({
    name, tag, isConnected: true, isContentEditable: false, focused: [],
    matches(sel) { return sel.split(",").map(s => s.trim()).includes(tag); },
    focus(o) { this.focused.push(o || {}); document.activeElement = this; },
    blur() {
      reasons.push((ctx.letGoCaller as () => string)());
      if (document.activeElement !== this) return;
      document.activeElement = body; onBlur?.(this);
    },
  });
  const ta = node("ta", "textarea"), send = node("send", "button"), clip = node("clip", "button"), sentLine = node("sent", "button");
  const footField = node("foot field", "textarea"), title = node("title", "span"), other = node("other card's box", "textarea");
  title.isContentEditable = true;
  const foot = new Set<Node>([ta, send, clip, sentLine, footField]);
  const card = { ta, pendwrap: { contains: (n: Node) => foot.has(n) },
    field: { focusEl: () => ta, focused: () => document.activeElement === ta } };
  const ctx: Record<string, unknown> = vm.createContext({
    document, performance: { now: () => now }, els: { m1: card },
    ComposeFormat: { focused: (t: Node) => document.activeElement === t },
    trailPhone: (...a: unknown[]) => trail.push(a), appliedSoftKeyboard: true,
    addEventListener: (type: string, f: (e: unknown) => void) => (winListeners[type] ||= []).push(f),
  });
  vm.runInContext(section(), ctx);
  const call = (name: string, ...args: unknown[]) => (ctx[name] as (...a: unknown[]) => unknown)(...args);
  // the box loses the caret: the focusout each card's row hears, with where it went
  const lose = (to: Node | null = null) => { document.activeElement = to || body; call("handBack", "m1", { target: ta, relatedTarget: to }); };
  return {
    ta, send, clip, sentLine, footField, title, other, document, trail, call, lose, reasons,
    at(ms: number) { now = ms; },
    get(name: string) { return vm.runInContext(name, ctx); },
    set(name: string, value: unknown) { ctx.__value = value; vm.runInContext(name + " = __value", ctx); },
    // a blur the page makes reaches the row's focusout as a real one does
    blurs() { onBlur = n => call("handBack", "m1", { target: n, relatedTarget: null }); },
    touch() { for (const f of docListeners.pointerdown || []) f({}); },
    key(key: string, mods: Record<string, boolean> = {}) { for (const f of winListeners.keydown || []) f({ isTrusted: true, key, ...mods }); },
    hide(on = true) { document.hidden = on; for (const f of docListeners.visibilitychange || []) f({}); },
    typing() { document.activeElement = ta; },
  };
}

test("a box let go of with nothing focused just after a send's press takes the caret straight back, without scrolling, and says so", () => {
  const p = page();
  p.typing();
  p.at(1000); p.call("sendPressed", "m1", "arrow", p.ta);
  p.at(1600); p.lose(null);
  assert.equal(p.document.activeElement, p.ta);
  assert.equal(JSON.stringify(p.ta.focused), JSON.stringify([{ preventScroll: true }]));
  assert.deepEqual(p.trail.at(-1), ["back", "done", null, 600, true]);
});

test("the caret jumping to the arrow or anywhere else on the card's foot at the press is taken back too", () => {
  for (const to of ["send", "clip", "sentLine"] as const) {
    const p = page();
    p.typing();
    p.call("sendPressed", "m1", "arrow", p.ta);
    p.at(50); p.lose(p[to]);
    assert.equal(p.document.activeElement, p.ta, to);
    assert.equal((p.trail.at(-1) as unknown[])[2], p[to], to);
  }
});

test("a caret sent into another field, or off the card's foot, is left where it went", () => {
  for (const to of ["footField", "title", "other"] as const) {
    const p = page();
    p.typing();
    p.call("sendPressed", "m1", "enter", p.ta);
    p.at(300); p.lose(p[to]);
    assert.equal(p.document.activeElement, p[to], to);
    assert.equal(p.ta.focused.length, 0, to);
  }
});

test("a finger on the page, an Escape, Tab or shortcut key, or the page put away ends it, and typed keys do not", () => {
  const ended: [string, (p: ReturnType<typeof page>) => void][] = [
    ["touch", p => p.touch()], ["escape", p => p.key("Escape")], ["tab", p => p.key("Tab")],
    ["control", p => p.key("k", { ctrlKey: true })], ["command", p => p.key("Enter", { metaKey: true })],
    ["option", p => p.key("a", { altKey: true })], ["hidden", p => p.hide()],
  ];
  for (const [name, end] of ended) {
    const p = page();
    p.typing();
    p.call("sendPressed", "m1", "arrow", p.ta);
    p.at(200); end(p);
    p.at(400); p.lose(null);
    assert.notEqual(p.document.activeElement, p.ta, name);
  }
  const p = page();
  p.typing();
  p.call("sendPressed", "m1", "enter", p.ta);
  for (const key of ["a", "B", "Backspace", "Enter", "Shift"]) p.key(key, key === "B" ? { shiftKey: true } : {});
  p.at(900); p.lose(null);
  assert.equal(p.document.activeElement, p.ta);
});

test("past three seconds, on a hidden page or in a window without the focus, nothing is taken back", () => {
  const late = page();
  late.typing(); late.call("sendPressed", "m1", "arrow", late.ta);
  late.at(3001); late.lose(null);
  assert.notEqual(late.document.activeElement, late.ta);
  const hidden = page();
  hidden.typing(); hidden.call("sendPressed", "m1", "arrow", hidden.ta);
  hidden.document.hidden = true; hidden.at(100); hidden.lose(null);
  assert.notEqual(hidden.document.activeElement, hidden.ta);
  const away = page();
  away.typing(); away.call("sendPressed", "m1", "arrow", away.ta);
  away.document.win = false; away.at(100); away.lose(null);
  assert.notEqual(away.document.activeElement, away.ta);
  // and a press with the caret not in the box opens nothing
  const idle = page();
  idle.call("sendPressed", "m1", "arrow", idle.ta);
  assert.equal(idle.get("keepCaret"), null);
});

test("the page's own letting go is never undone", () => {
  const p = page();
  p.blurs();
  p.typing();
  p.call("sendPressed", "m1", "enter", p.ta);
  p.at(500); p.call("letGo", p.ta, "holdRelease");
  assert.notEqual(p.document.activeElement, p.ta);
  assert.equal(p.ta.focused.length, 0);
  // while a blur the page did not mark is handed back
  p.typing();
  p.at(600); p.ta.blur();
  assert.equal(p.document.activeElement, p.ta);
});

test("the page's own letting go names the call that lets go while it does, and not after", () => {
  const p = page();
  p.typing();
  p.call("letGo", p.ta, "dismissEditor");
  assert.deepEqual(p.reasons, ["dismissEditor"]);
  assert.equal(p.call("letGoCaller"), "");
  p.typing();
  p.call("letGo", p.ta, "unselectShown");
  assert.deepEqual(p.reasons, ["dismissEditor", "unselectShown"]);
  // the keyboard going down all the same is let go of under its own name
  const q = page();
  q.blurs(); q.typing();
  q.call("sendPressed", "m1", "arrow", q.ta);
  q.at(800); q.lose(null);
  q.at(1500); q.call("backLost");
  assert.deepEqual(q.reasons, ["backLost"]);
  // a blur the page makes by itself, with no letting go, names nothing
  q.typing(); q.ta.blur();
  assert.equal(q.reasons.at(-1), "");
});

test("each of the page's own lettings go names itself, and the trail is told how to read the name and the card", () => {
  const names = [...PHONE.matchAll(/\bletGo\((?!el, why\))[^;{}]*?, "([A-Za-z]+)"\)/g)].map(m => m[1]).sort();
  assert.deepEqual(names, ["backLost", "dismissEditor", "escapeKey", "holdRelease", "menuEscapeKey", "unselectShown"]);
  // every call of it, the definition apart, carries a name
  assert.equal([...PHONE.matchAll(/\bletGo\(/g)].length, 1 + names.length);
  assert.match(PHONE, /why: letGoCaller,/);
  assert.match(PHONE, /card: trailCard,/);
});

test("the trail's word for a reply box's card: shown, browsed, off the screen or gone", () => {
  const els: Record<string, { box: { contains(n: unknown): boolean } }> = {
    m1: { box: { contains: (n: unknown) => n === "in m1" } }, m2: { box: { contains: (n: unknown) => n === "in m2" } } };
  const ctx: Record<string, unknown> = vm.createContext({ els, shownId: "m1", browsing: false });
  vm.runInContext(fn("trailCard"), ctx);
  const word = (n: string) => (ctx.trailCard as (n: string) => string)(n);
  assert.equal(word("in m1"), "shown");
  assert.equal(word("in m2"), "off");
  assert.equal(word("in a card taken down"), "gone");
  vm.runInContext("browsing = true", ctx);
  assert.equal(word("in m1"), "browsed");
  assert.equal(word("in m2"), "off");
});

test("a box let go of again and again in one send is let go after three hand-backs", () => {
  const p = page();
  p.typing();
  p.call("sendPressed", "m1", "arrow", p.ta);
  for (let i = 1; i <= 4; i++) { p.at(i * 100); p.lose(null); }
  assert.equal(p.ta.focused.length, 3);
  assert.notEqual(p.document.activeElement, p.ta);
});

test("a send counts the hand-back from itself when the caret is in the box, and its record says how it was made", () => {
  const p = page();
  p.typing();
  p.at(100); p.call("sendPressed", "m1", "arrow", p.ta);
  p.call("sendPressRefused", "m1", true);
  p.at(250); p.call("sendNoted", "m1", { ta: p.ta });
  assert.deepEqual(p.trail.at(-1), ["send", "arrow", p.ta, p.ta, true]);
  assert.equal(p.get("keepCaret.at"), 250);
  // the window runs from the send: 2.9 s after it, still taken back
  p.at(3150); p.lose(null);
  assert.equal(p.document.activeElement, p.ta);
  // a send with no press of its own (a held send going when its files land) is "other"
  const q = page();
  q.typing();
  q.call("sendNoted", "m1", { ta: q.ta });
  assert.deepEqual(q.trail.at(-1), ["send", "other", undefined, q.ta, undefined]);
  // one sent with the caret out of the box opens nothing
  const r = page();
  r.call("sendNoted", "m1", { ta: r.ta });
  assert.equal(r.get("keepCaret"), null);
});

test("a keyboard that goes down soon after a hand-back lets the box go with it, unless a finger came since or it was a paired keyboard", () => {
  const p = page();
  p.blurs();
  p.typing();
  p.call("sendPressed", "m1", "arrow", p.ta);
  p.at(800); p.lose(null);
  assert.equal(p.document.activeElement, p.ta);
  p.at(1500); p.call("backLost");
  assert.notEqual(p.document.activeElement, p.ta);
  assert.deepEqual(p.trail.at(-1), ["back", "lost", null, 700]);
  // late, after a touch, or with no on-screen keyboard up at the hand-back: the box keeps it
  for (const how of ["late", "touch", "paired"]) {
    const q = page();
    q.typing();
    if (how === "paired") q.set("appliedSoftKeyboard", false);
    q.call("sendPressed", "m1", "arrow", q.ta);
    q.at(800); q.lose(null);
    if (how === "touch") { q.at(900); q.touch(); }
    q.at(how === "late" ? 2400 : 1000); q.call("backLost");
    assert.equal(q.document.activeElement, q.ta, how);
  }
});

test("the hand-back hangs on each card's focusout, every send, the keyboard's close and the page's own letting go", () => {
  assert.equal(PHONE.split('compose.addEventListener("focusout", e => handBack(b.id, e));').length - 1, 1);
  assert.doesNotMatch(PHONE, /addEventListener\("blur", [^\n]*handBack/);
  const send = fn("doSend");
  assert.ok(send.indexOf("sendNoted(id, el);") > send.indexOf("if (!typed && !traySendable(el) && !speechHeard(id))"));
  assert.ok(send.indexOf("sendNoted(id, el);") < send.indexOf("const to = { box: id, ta: el.ta };"));
  assert.match(fn("keyboardClosed"), /backLost\(\);/);
  assert.match(fn("dismissEditor"), /letGo\(at, "dismissEditor"\);/);
  assert.match(fn("unselectShown"), /letGo\(held, "unselectShown"\);/);
  assert.doesNotMatch(fn("dismissEditor") + fn("unselectShown"), /\.blur\(\)/);
  assert.match(PHONE, /if \(document\.activeElement === held\.el\) letGo\(held\.el, "holdRelease"\);/);
  // the Enter that sends and the arrow's and row's presses open it
  assert.match(PHONE, /sendPressed\(b\.id, "enter", ta\);\n\s*const op = doSend\(b\.id, \{ advance: false \}\);/);
  assert.match(PHONE, /sendPressed\(b\.id, "arrow", ta\);/);
  assert.match(PHONE, /if \(ComposeFormat\.focused\(ta\) && bareRow\(e\)\) sendPressed\(b\.id, "row", ta\);/);
});
