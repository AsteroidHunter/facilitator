// The phone's bottom row of buttons and the typing row's paperclip, with speech to text
// on, run in a vm from m.html on a fake clock.
//
// 1. A finger held on the reply box talks into it (dictation.js), and brings no keyboard.
//    The row of buttons used to start its fade from every touch on the typing row, taking
//    it for a keyboard about to rise, so a hold faded the row out and the row's own clock
//    brought it back about half a second later. With speech to text on, the keyboard down
//    and the caret elsewhere, the fade now waits for the finger to lift, and starts only
//    for a lift that came before a hold would have: a tap. A hold never fades the row.
// 2. While a reply box listens its paperclip is the record button, a microphone in the
//    paperclip's place. The typing look, which hides the paperclip while the caret is in
//    the box, hid the microphone with it: with the caret in the box (the space bar of a
//    paired keyboard held), and when the phone put the caret in a box a hold had made
//    still. Now the typing row keeps its resting look while a reply box listens, and a
//    field a hold has made still is not typing.
// 3. The phone gives the send square the focus when it is pressed and leaves it there
//    (the input trail's "focus: field" just before each message reached the board). The
//    typing look took any focus in the typing row for the caret in the box, so after a
//    message was sent, typed or spoken, the row stood in the typing look with the keyboard
//    down: no paperclip, and the words where it stands. Every listening's end put that
//    look back. Now only the box itself, the field or the editor's line, is typing.
//
// No browser, no board, no network.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const PHONE = fs.readFileSync(path.join(__dirname, "..", "m.html"), "utf8");
function between(source: string, start: string, end: string) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const block = (source: string, start: string) => between(source, start, "\n}\n") + "\n}\n";
const HOLD_MS = 400;

// timers on a clock the test moves
function fakeClock() {
  let now = 10_000, next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    set: (fn: () => void, ms?: number) => { const id = next++; timers.set(id, { at: now + (ms || 0), fn }); return id; },
    clear: (id: number | null | undefined) => { if (id != null) timers.delete(id); },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        let due: [number, { at: number; fn: () => void }] | null = null;
        for (const entry of timers) if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

// a card's typing row: its foot, the paperclip, the reply field and the send square
function replyCard() {
  const classes = new Set<string>();
  const foot: any = {
    classList: {
      add: (...names: string[]) => names.forEach(n => classes.add(n)),
      remove: (...names: string[]) => names.forEach(n => classes.delete(n)),
      toggle: (n: string, on?: boolean) => { if (on ?? !classes.has(n)) classes.add(n); else classes.delete(n); },
      contains: (n: string) => classes.has(n),
    },
    querySelector: (sel: string) => (sel === ".clipbtn" ? clip : sel.includes("textarea") ? ta : null),
  };
  const compose = { parentElement: foot };
  const clip = { closest: (sel: string) => (sel === "button" ? clip : null) };
  const ta: any = {
    readOnly: false, isContentEditable: false,
    selectionStart: 0, selectionEnd: 0, selectionDirection: "none", setSelectionRange() {}, blur() {},
    matches: (sel: string) => sel === "textarea",
    closest: (sel: string) => (sel === ".compose" ? compose : sel === "button" ? null : sel.includes("textarea") ? ta : null),
    getAttribute: () => null,
  };
  const send = { isContentEditable: false, matches: (sel: string) => sel === "button",
                 closest: (sel: string) => (sel === ".compose" ? compose : sel === "button" ? send : null) };
  // the formatting editor's line, which a hold makes still by taking its contenteditable away
  const line = { isContentEditable: true, matches: () => false,
                 closest: (sel: string) => (sel === ".compose" ? compose : null) };
  const bottombar = { contains: (el: unknown) => el === ta || el === send || el === clip || el === line };
  return { foot, classes, ta, send, line, clip, bottombar, titleEl: { isContentEditable: false } };
}

// ---- 1. the row of buttons ---------------------------------------------------------------

function dock({ speech = true, kb = false } = {}) {
  const clock = fakeClock();
  const listeners: Record<string, ((e: object) => void)[]> = {};
  const body = new Set<string>([...(speech ? ["speechon"] : []), ...(kb ? ["kb"] : [])]);
  const card = replyCard();
  const state = { focus: null as unknown, away: false, fades: 0 };
  // what the page wrote to its input trail
  const trail: unknown[][] = [];
  const dockEl = {
    classList: { toggle(name: string, on: boolean) {
      if (name !== "away") return;
      if (on && !state.away) state.fades++;
      state.away = on;
    } },
    addEventListener() {}, offsetHeight: 56, style: { setProperty() {} },
  };
  // the row's bed, the row with its room over and under it, whose height the row's rise is measured by
  const dockBed = { offsetHeight: 55 };
  const ctx = vm.createContext({
    performance: { now: clock.now }, setTimeout: clock.set, clearTimeout: clock.clear,
    document: {
      getElementById: (id: string) => (id === "dock" ? dockEl : id === "dockbed" ? dockBed : null),
      addEventListener: (type: string, fn: (e: object) => void) => (listeners[type] ||= []).push(fn),
      hasFocus: () => true,
      get activeElement() { return state.focus; },
      body: { classList: { contains: (name: string) => body.has(name) } },
    },
    window: { matchMedia: () => ({ matches: true }) }, matchMedia: () => ({ matches: true }),
    getComputedStyle: () => ({ bottom: "0px" }), page: {}, trailPhone: (...said: unknown[]) => { trail.push(said); },
    els: { c1: card }, macHost: null, ComposeFormat: { focused: (ta: unknown) => ta === state.focus },
    Dictation: { HOLD_MS, MOVE_PX: 10 },
  });
  vm.runInContext("let liftUntil = 0, dockBackAt = Infinity, appliedObstruction = false, appliedInset = 0;", ctx);
  vm.runInContext(between(PHONE, "const DOCK_HIDE_MS", "// ---- the typing row: the plus steps aside"), ctx);
  vm.runInContext(block(PHONE, "function replyHoldBox("), ctx);
  const fire = (type: string, target: unknown, at: { x?: number; y?: number } = {}) => {
    for (const fn of listeners[type] || []) fn({ type, target, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0,
                                                clientX: at.x ?? 5, clientY: at.y ?? 5 });
  };
  const key = (type: string, extra: object = {}) => {
    for (const fn of listeners[type] || []) fn({ type, key: " ", repeat: false, shiftKey: false, ctrlKey: false, altKey: false,
                                                metaKey: false, isComposing: false, ...extra });
  };
  // the speech to text steps the page wrote (talk), without the action's name
  const talk = () => trail.filter(t => t[0] === "talk").map(t => t.slice(1));
  return { clock, card, state, body, fire, key, talk, trail, run: (code: string) => vm.runInContext(code, ctx) };
}

test("a finger held on the reply box with speech to text on never fades the row of buttons", () => {
  const d = dock();
  d.fire("pointerdown", d.card.ta);
  assert.equal(d.state.away, false, "the row started its fade from the touch of what may be a hold");
  d.clock.advance(HOLD_MS);
  assert.equal(d.state.away, false);
  d.clock.advance(2000);   // the hold goes on, listening
  d.fire("pointerup", d.card.ta);
  d.clock.advance(1000);
  assert.equal(d.state.fades, 0, "the row faded during or after a hold");
});

test("a tap on the reply box with speech to text on fades the row as the finger lifts, and a tap that brings no focus lets it back", () => {
  const d = dock();
  d.fire("pointerdown", d.card.ta);
  d.clock.advance(120);
  assert.equal(d.state.away, false);
  d.fire("pointerup", d.card.ta);
  assert.equal(d.state.away, true, "a tap did not start the fade for the keyboard about to rise");
  d.clock.advance(600);
  assert.equal(d.state.away, false, "a tap that brought no focus left the row out of sight");
});

test("a lift just short of a hold is a tap, and one at the hold's moment is a hold", () => {
  const short = dock();
  short.fire("pointerdown", short.card.ta);
  short.clock.advance(HOLD_MS - 1);
  short.fire("pointerup", short.card.ta);
  assert.equal(short.state.away, true);
  const held = dock();
  held.fire("pointerdown", held.card.ta);
  held.clock.advance(HOLD_MS);
  held.fire("pointerup", held.card.ta);
  assert.equal(held.state.fades, 0);
});

test("a press the phone takes as a scroll fades nothing", () => {
  const d = dock();
  d.fire("pointerdown", d.card.ta);
  d.clock.advance(80);
  d.fire("pointercancel", d.card.ta);
  d.fire("pointerup", d.card.ta);
  d.clock.advance(1000);
  assert.equal(d.state.fades, 0);
});

test("with speech to text off, or the keyboard up, the row fades from the touch as it always has", () => {
  const off = dock({ speech: false });
  off.fire("pointerdown", off.card.ta);
  assert.equal(off.state.away, true, "speech to text off: the touch is a keyboard about to rise");
  off.clock.advance(600);
  assert.equal(off.state.away, false);
  const up = dock({ kb: true });
  up.fire("pointerdown", up.card.ta);
  assert.equal(up.state.away, true, "the keyboard up: a long press in the box is the phone's own");
  const send = dock();
  send.fire("pointerdown", send.card.send);
  assert.equal(send.state.away, false, "the send square is not typing");
});

test("with the caret already in the box a finger on it is not a hold, and starts the fade from the touch", () => {
  const d = dock();
  d.state.focus = d.card.ta;   // a paired keyboard's caret: nothing is lost from the screen
  d.fire("pointerdown", d.card.ta);
  assert.equal(d.run("dockEarly"), true, "a touch on a box with the caret did not start the fade at once");
});

test("a reply box a hold has made still is not typing, so the caret the phone puts in it fades nothing", () => {
  const d = dock();
  d.fire("pointerdown", d.card.ta);
  d.clock.advance(HOLD_MS);
  d.card.ta.readOnly = true;   // holdBox, as the hold starts
  d.state.focus = d.card.ta;   // the phone puts the caret in all the same
  d.run("syncDock(false, false, 0)");
  assert.equal(d.state.away, false, "the row faded for a caret in a field that takes no typing");
});

// ---- 2. the paperclip, which is the record button while a reply box listens ---------------

function typingRow() {
  const clock = fakeClock();
  const card = replyCard();
  const state = { focus: null as unknown, reloads: [] as boolean[] };
  const ctx: any = vm.createContext({
    performance: { now: clock.now }, setTimeout: clock.set, clearTimeout: clock.clear,
    requestAnimationFrame: (fn: () => void) => clock.set(fn, 16), cancelAnimationFrame: clock.clear,
    getComputedStyle: () => ({ transform: "none", caretColor: "auto" }),
    document: {
      hasFocus: () => true, addEventListener() {},
      get activeElement() { return state.focus; },
      body: { classList: { contains: () => false } },
    },
    els: { c1: card }, selectedId: "c1", macHost: null, pickPhase: "", HTMLTextAreaElement: Object,
    ComposeFormat: { focused: (ta: unknown) => ta === state.focus, fieldOf: () => null },
    toastNote() {}, shownId: "c1", navigator: {}, soundRead() {}, soundMuted: false, activityTouch() {},
    // the page's own letting go of a field (the caret stays in the box through a send)
    letGo: (el: { blur(): void }) => el.blur(),
    // the page's reload, which waits while a reply box listens
    pageListens: (on: boolean) => state.reloads.push(on),
    Dictation: { wire: (page: DictationPage) => { ctx.page = page; return { setOn() {} }; } },
  });
  vm.runInContext("let liftUntil = 0, appliedObstruction = false; const KB_ANIM_MS = 220, LIFT_SETTLE_MS = 420;", ctx);
  vm.runInContext(between(PHONE, "// ---- the typing row: the plus steps aside", "// a Tab the page leaves to the browser"), ctx);
  vm.runInContext(between(PHONE, "let stillBox", "function speechWatch("), ctx);
  card.ta.blur = () => { state.focus = null; };
  const page: DictationPage = ctx.page;
  const hidden = () => card.classes.has("typing") || card.classes.has("wide");
  return { clock, card, state, page, hidden, run: (code: string) => vm.runInContext(code, ctx) };
}

test("while a reply box listens with the caret in it, its paperclip stands in its place to be the microphone", () => {
  const r = typingRow();
  // the caret in the box with a paired keyboard: nothing is lost from the screen
  r.state.focus = r.card.ta;
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), true, "the typing look, the paperclip stepped aside");
  // the space bar held: the box listens
  r.page.listens!(true);
  assert.equal(r.hidden(), false, "the paperclip, the record button now, stayed hidden while the box listens");
  r.clock.advance(1000);
  r.run("syncTyping(false)");   // a reading of the viewport while it listens
  r.clock.advance(1000);
  assert.equal(r.hidden(), false, "the typing look came back while the box still listens");
  assert.deepEqual(r.state.reloads, [true], "the page's reload is still told");
  // the listening over, the caret still in the box: the typing look comes back
  r.page.listens!(false);
  r.clock.advance(1000);
  assert.equal(r.hidden(), true, "the typing look did not come back once the listening was over");
  assert.deepEqual(r.state.reloads, [true, false]);
});

test("a caret the phone puts in a reply box a hold has made still hides no paperclip", () => {
  const r = typingRow();
  // a finger held on the box with the keyboard down: the hold makes the field still and listens
  const to = { box: "c1", ta: r.card.ta };
  r.page.holdBox!(to, true);
  assert.equal(r.card.ta.readOnly, true);
  r.page.listens!(true);
  r.state.focus = r.card.ta;   // the phone puts the caret in all the same (focusin)
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), false, "the record button was hidden while the box listened");
  // the listening closes before the hold's quiet is over: the field is still held
  r.page.listens!(false);
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), false, "the paperclip was hidden for a caret in a field that takes no typing");
  r.page.holdBox!(to, false);
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), false);
});

test("with no listening the typing row is as it was: the caret in the box hides the paperclip, and its leaving brings it back", () => {
  const r = typingRow();
  r.state.focus = r.card.ta;
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), true);
  r.state.focus = null;
  r.run("syncTyping(false)");
  assert.equal(r.hidden(), false);
});

// ---- 3. the send square, which keeps the focus after a press ----------------------------

test("a message spoken and sent leaves the paperclip in its place while the send square keeps the focus", () => {
  const r = typingRow();
  // the words landed with the keyboard down, and the send square was pressed: the phone
  // gives it the focus and leaves it there
  r.state.focus = r.card.send;
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), false, "the send square's focus was taken for the caret in the box");
});

test("a message typed and sent brings the paperclip back as the keyboard goes down", () => {
  const r = typingRow();
  r.state.focus = r.card.ta;
  r.run("syncTyping(true)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), true, "the typing look, the paperclip stepped aside");
  // the send square pressed: the box lets go of the caret, the square takes the focus and
  // the keyboard goes down
  r.state.focus = r.card.send;
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), false, "the paperclip did not come back once the keyboard was down");
});

test("a listening that ends while the send square keeps the focus leaves the paperclip in its place", () => {
  const r = typingRow();
  r.state.focus = r.card.send;   // a message sent before this hold
  r.run("syncTyping(false)");
  const to = { box: "c1", ta: r.card.ta };
  r.page.holdBox!(to, true);
  r.page.listens!(true);
  r.clock.advance(1000);
  assert.equal(r.hidden(), false, "the record button was hidden while the box listened");
  // let go: the last words land and the listening closes, the send square still focused
  r.page.holdBox!(to, false);
  r.page.listens!(false);
  r.clock.advance(1000);
  assert.equal(r.hidden(), false, "the paperclip went away as the listening ended");
});

test("an editor line a hold has made still is not typing", () => {
  const r = typingRow();
  // a hold on the formatting editor takes its contenteditable away, and the phone puts the
  // caret in its line all the same; the listening ends before the hold's quiet is over
  r.card.line.isContentEditable = false;
  r.state.focus = r.card.line;
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), false, "the paperclip was hidden for a caret in a line that takes no typing");
  // given back its typing, the line with the caret is the box
  r.card.line.isContentEditable = true;
  r.run("syncTyping(false)");
  r.clock.advance(1000);
  assert.equal(r.hidden(), true, "the editor's line with the caret did not take the typing look");
});

// ---- 4. presses that could not talk, in the input trail -----------------------------------------
// A finger held on a reply row that replyHoldBox turns down, or any while speech to text is off, left
// nothing in any record, so a hold that started nothing for one of those reasons showed no cause. The
// phone page now writes each one held as long as a hold takes, as it ends, with the one word of why.

test("a finger held on the reply row that could not talk is written to the trail as it ends, with why; a tap, a scroll and a hold that talks are not", () => {
  const cases: [string, (d: ReturnType<typeof dock>) => unknown, string][] = [
    ["speech to text off", d => { d.body.delete("speechon"); return d.card.ta; }, "off"],
    ["the keyboard up", d => { d.body.add("kb"); return d.card.ta; }, "keyboard"],
    ["the caret in the box", d => { d.state.focus = d.card.ta; return d.card.ta; }, "caret"],
    ["the card's name being typed", d => { (d.card.titleEl as any).isContentEditable = true; return d.card.ta; }, "title"],
    ["off the field itself", d => ({ closest: (sel: string) => (sel === ".compose" ? d.card.ta.closest(".compose") : null) }), "field"],
  ];
  for (const [name, set, why] of cases) {
    const d = dock();
    const at = set(d);
    d.fire("pointerdown", at);
    d.clock.advance(HOLD_MS + 500);
    assert.deepEqual(d.talk(), [], name + ": nothing before it ends");
    d.fire("pointerup", at);
    assert.deepEqual(d.talk(), [["refuse", "finger", HOLD_MS + 500, why]], name);
    // one the phone took for itself (its magnifier) ends it as a lift does
    d.fire("pointerdown", at);
    d.clock.advance(HOLD_MS + 100);
    d.fire("pointercancel", at);
    assert.deepEqual(d.talk().at(-1), ["refuse", "finger", HOLD_MS + 100, why], name + ": taken by the phone");
    // a tap, and a press that moved off (a scroll), are not holds
    const before = d.talk().length;
    d.fire("pointerdown", at);
    d.clock.advance(HOLD_MS - 1);
    d.fire("pointerup", at);
    d.fire("pointerdown", at);
    d.fire("pointermove", at, { x: 5, y: 40 });
    d.clock.advance(HOLD_MS + 300);
    d.fire("pointerup", at);
    assert.equal(d.talk().length, before, name + ": a tap or a scroll writes nothing");
  }
  // a finger that may talk is dictation.js's to write, and the send square is no press to talk
  const ok = dock();
  ok.fire("pointerdown", ok.card.ta);
  ok.clock.advance(HOLD_MS + 500);
  ok.fire("pointerup", ok.card.ta);
  ok.fire("pointerdown", ok.card.send);
  ok.clock.advance(HOLD_MS + 500);
  ok.fire("pointerup", ok.card.send);
  assert.deepEqual(ok.talk(), []);
});

test("a Space held in a reply box while speech to text is off, the keyboard reads up or words are picked is written to the trail as it is let go of", () => {
  const cases: [string, (d: ReturnType<typeof dock>) => void, string][] = [
    ["off", d => { d.body.delete("speechon"); }, "off"],
    ["keyboard", d => { d.body.add("kb"); }, "keyboard"],
    ["select", d => { d.card.ta.selectionEnd = 3; }, "select"],
  ];
  for (const [name, set, why] of cases) {
    const d = dock();
    d.state.focus = d.card.ta;
    set(d);
    d.key("keydown");
    d.clock.advance(300);
    d.key("keydown", { repeat: true });
    d.clock.advance(400);
    d.key("keyup");
    assert.deepEqual(d.talk(), [["refuse", "space", 700, why]], name);
    // a Space typed, not held, writes nothing
    d.key("keydown");
    d.clock.advance(90);
    d.key("keyup");
    assert.equal(d.talk().length, 1, name + ": a typed space");
  }
  // with speech to text on in a box with the caret and nothing picked it is dictation.js's own, and a
  // Space outside a reply box is nothing of speech to text
  const on = dock();
  on.state.focus = on.card.ta;
  on.key("keydown");
  on.clock.advance(800);
  on.key("keyup");
  const elsewhere = dock({ speech: false });
  elsewhere.key("keydown");
  elsewhere.clock.advance(800);
  elsewhere.key("keyup");
  assert.deepEqual([on.talk(), elsewhere.talk()], [[], []]);
});
