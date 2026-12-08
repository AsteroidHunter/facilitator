// The accidental presses the audit found on the Mac board and the phone page, and their fixes:
//   - a typed key with the caret in no box goes into the card's box, and [, ] and \ move no card;
//   - a new card's request names the keys behind it (shift, repeat, where the focus was);
//   - a held plain arrow key moves one card (a held Control + Shift + arrow keeps hopping at the key's repeat);
//   - Remove on the saved speech key asks first, in the confirmation window the page already has;
//   - the cross on a project row says "Project closed" with an Undo.
// (the half second after a hop is in sun-section-chips.test.cts, the new card key's shift and repeat in
// card-shortcuts.test.cts, the project's Undo in mac-project-pill.test.cts, Remove's question in
// dictation-unit.test.cts.) card-logic.js and the pages' own code run in a vm with the page as doubles.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const read: (name: string) => string = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const MAC = read("index.html");
const PHONE = read("m.html");
const LOGIC = read("card-logic.js");
function between(source: string, start: string, end: string) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
class FakeElement {
  matches: string[];
  isTitle: boolean;
  constructor(matches: string[] = [], isTitle = false) { this.matches = matches; this.isTitle = isTitle; }
  closest(selector: string) {
    const wanted = selector.split(",").map(s => s.trim());
    if (this.isTitle && wanted.includes(".title")) return this;
    return wanted.some(s => this.matches.includes(s)) ? this : null;
  }
}
function logic() {
  const body = new FakeElement(), root = new FakeElement();
  const sandbox: Record<string, unknown> = { Element: FakeElement, document: { body, documentElement: root } };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(LOGIC, ctx);
  return { ctx, body, root };
}
const keyEvent = (over: object) => ({ key: "a", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
  repeat: false, isComposing: false, defaultPrevented: false, keyCode: 65, ...over });

test("a key no command took is typing, and [, ] and \\ are as much typing as a letter", () => {
  const { ctx } = logic();
  const typed = (over: object) => vm.runInContext("typedKey", ctx)(keyEvent(over));
  for (const key of ["a", "Z", "[", "]", "\\", "{", "7", ".", "é", "'"]) assert.equal(typed({ key }), true, key);
  assert.equal(typed({ key: "A", shiftKey: true }), true);
  // the space is the dictation's, and what is not one character is a named key
  for (const key of [" ", "Enter", "Escape", "Tab", "ArrowLeft", "Backspace", "Delete", "Shift", "Dead", "Process"])
    assert.equal(typed({ key }), false, key);
  // a command's key, a held composition, an answered key and an input method's key are not typing
  assert.equal(typed({ ctrlKey: true }), false);
  assert.equal(typed({ metaKey: true }), false);
  assert.equal(typed({ isComposing: true }), false);
  assert.equal(typed({ keyCode: 229 }), false);
  assert.equal(typed({ defaultPrevented: true }), false);
  // the option key still types the characters it types
  assert.equal(typed({ key: "å", altKey: true }), true);
});

test("the pages put a typed key into the card's box and nothing else, after every command has had its turn", () => {
  const board = between(MAC, "function boardTypedKey(e){", "addEventListener(\"keydown\", e => {");
  assert.match(board, /!typedKey\(e\) \|\| draft \|\| cardTabOwned\(target\) \|\| projOpen\(\) \|\| pinMenuId != null \|\| !boardResponseCard\(\)/);
  assert.match(board, /chooseShown\(\);\n\s+els\[selectedId\]\.ta\.focus\(\{ preventScroll: true \}\);/);
  assert.doesNotMatch(board, /preventDefault/, "the key itself must reach the box it was moved to");
  assert.match(MAC, /if \(!dispatchCardShortcut\(e, boardShortcutActions\)\) boardTypedKey\(e\);/);
  const phone = between(PHONE, "function phoneTypedKey(e){", "addEventListener(\"keydown\", e => {\n  if (!dispatch");
  assert.match(phone, /!typedKey\(e\) \|\| cardTabOwned\(target\) \|\| !phoneResponseCard\(\)/);
  assert.doesNotMatch(phone, /preventDefault/);
  assert.match(PHONE, /if \(!dispatchCardShortcut\(e, homeOpen \? homeShortcutActions : phoneShortcutActions\) && !homeOpen\) phoneTypedKey\(e\);/);
  // no table of either page names a bare key for a card's move
  for (const page of [MAC, PHONE]) {
    assert.doesNotMatch(page, /sectionKey\(e, shortcut\)/);
    assert.doesNotMatch(page, /sectionKeyOf/);
    assert.doesNotMatch(page, /or [\[\]\\] when not typing/);
  }
});

test("a new card made by a key names the keys behind it, and a click names none", () => {
  const { ctx, body, root } = logic();
  const keys = (target: unknown, over: object = {}) =>
    vm.runInContext("createKeys", ctx)({ type: "keydown", target, shiftKey: false, repeat: false, ...over });
  assert.equal(keys(body), ",shift=0,repeat=0,in=page");
  assert.equal(keys(root), ",shift=0,repeat=0,in=page");
  assert.equal(keys(null), ",shift=0,repeat=0,in=page");
  assert.equal(keys(new FakeElement(["textarea"])), ",shift=0,repeat=0,in=box");
  assert.equal(keys(new FakeElement([".cm-editor"])), ",shift=0,repeat=0,in=box");
  assert.equal(keys(new FakeElement([], true)), ",shift=0,repeat=0,in=name");
  assert.equal(keys(new FakeElement(["input"])), ",shift=0,repeat=0,in=field");
  assert.equal(keys(new FakeElement(["button"])), ",shift=0,repeat=0,in=other");
  assert.equal(keys(body, { shiftKey: true, repeat: true }), ",shift=1,repeat=1,in=page");
  assert.equal(vm.runInContext("createKeys", ctx)({ type: "click", target: body }), "");
  assert.equal(vm.runInContext("createKeys", ctx)(undefined), "");
  // the board's log takes it: one short word, then plain pairs
  const logRule = /^[a-z0-9][a-z0-9=,._-]{0,119}$/;
  assert.match("mac-small-card-key" + keys(new FakeElement([".cm-editor"]), { shiftKey: true, repeat: true }), logRule);
  // both pages add it to the src they send, for the plus and for a key
  assert.match(MAC, /"mac-plus" : "mac-key"\) \+ createKeys\(e\)/);
  assert.match(MAC, /"mac-small-card-key" \+ createKeys\(e\)/);
  assert.match(PHONE, /"phone-plus" : "phone-key"\) \+ createKeys\(e\)/);
  assert.match(MAC, /create\(e\)\{\n\s+e\.preventDefault\(\);\n\s+newCardHere\(e\);/);
  assert.match(PHONE, /create\(e\)\{\n\s+e\.preventDefault\(\);\n\s+createCard\(e\);/);
});

test("a held plain arrow key moves one card on the board, the small card and the phone, and a held Control + Shift + arrow keeps hopping", () => {
  let plain = 0, chord = 0;
  for (const page of [MAC, PHONE]) {
    for (const match of page.matchAll(/\n  (navigate|plainNavigate)\(e, shortcut\)\{\n((?:    [^\n]*\n)+?)  \},/g)) {
      if (match[1] === "plainNavigate") {
        plain++;
        assert.match(match[2], /if \(e\.repeat\) return;/, match[1] + " lets a held key through");
        // the key is cancelled whether or not it repeats, so the browser does not scroll under it
        assert.ok(match[2].indexOf("preventDefault") < match[2].indexOf("e.repeat"));
      } else {
        chord++;
        assert.doesNotMatch(match[2], /e\.repeat/, "a held Control + Shift + arrow is dropped by " + match[1]);
        assert.match(match[2], /preventDefault/);
      }
    }
  }
  // the plain keys in the board's, the small card's and the phone's tables; the chord in those and the phone's card list
  assert.equal(plain, 3);
  assert.equal(chord, 4);
});

test("Remove on the speech key goes through the page's own question window, worded as asked", () => {
  assert.match(MAC, /ask: askBox,/);
  assert.match(PHONE, /ask: askPhone,/);
  assert.match(read("dictation.js"), /parts\.ask\("Remove your saved key\?", "Remove"\)/);
});

// the Mac's window (#pagewarn), run with the page as doubles
function macWindow() {
  const classes = new Set<string>();
  const node = (text = "") => ({ textContent: text, hidden: false, focused: 0, listeners: {} as Record<string, ((e: unknown) => void)[]>,
    addEventListener(type: string, fn: (e: unknown) => void) { (this.listeners[type] ||= []).push(fn); },
    focus() { this.focused++; }, closest: () => null });
  const ids: Record<string, ReturnType<typeof node>> = {
    pagewarnq: node("Are you sure you want to delete the page?"), pagewarnkept: node("This project keeps its cards."),
    pagewarnyes: node("Delete page"), pagewarnno: node("Cancel"), pagewarnbox: node(), pagewarn: node() };
  const body = { classList: { add: (n: string) => classes.add(n), remove: (n: string) => classes.delete(n) } };
  const dropped: string[] = [];
  const ctx = vm.createContext({ document: { body, getElementById: (id: string) => ids[id], activeElement: body,
    querySelector: () => null }, pageWarn: null, activeProject: "facilitator", dropPage: async (pid: string) => { dropped.push(pid); } });
  vm.runInContext("var pageWarn = null; var activeProject = 'facilitator';", ctx);
  vm.runInContext(between(MAC, "const pageWarnWords", "// Escape shuts the menu wherever"), ctx);
  return { ctx, ids, classes, dropped };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const press = (el: { listeners: Record<string, ((e: unknown) => void)[]> }, type: string, event: object = {}) => {
  const e = { prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; },
    target: { closest: () => null }, shiftKey: false, ...event } as { prevented: boolean; stopped: boolean };
  for (const fn of el.listeners[type] || []) fn(e);
  return e;
};

test("the Mac's question window asks Remove, answers by its buttons and goes back to the page delete's words", async () => {
  const w = macWindow();
  const answers: boolean[] = [];
  const asked = vm.runInContext("askBox", w.ctx)("Remove your saved key?", "Remove") as Promise<boolean>;
  asked.then(ok => answers.push(ok));
  assert.equal(w.ids.pagewarnq.textContent, "Remove your saved key?");
  assert.equal(w.ids.pagewarnyes.textContent, "Remove");
  assert.equal(w.ids.pagewarnkept.hidden, true);
  assert.equal(w.classes.has("pagewarn"), true);
  assert.equal(w.ids.pagewarnbox.focused, 1, "no button holds the focus, so Enter answers nothing");
  assert.equal(w.ids.pagewarnno.focused, 0);
  // Enter with no button chosen is swallowed; on a button it is that button's own
  assert.equal(press(w.ids.pagewarn, "keydown", { key: "Enter" }).prevented, true);
  assert.equal(press(w.ids.pagewarn, "keydown", { key: "Enter", target: { closest: (s: string) => s === "button" ? {} : null } }).prevented, false);
  await settle();
  assert.deepEqual([...answers], [], "Enter answered the question");
  // a second question while one is up is refused, not stacked
  assert.equal(await (vm.runInContext("askBox", w.ctx)("Again?", "Yes") as Promise<boolean>), false);
  assert.equal(w.ids.pagewarnq.textContent, "Remove your saved key?");
  // Escape cancels, and the window is the page delete's again
  press(w.ids.pagewarn, "keydown", { key: "Escape" });
  await settle();
  assert.deepEqual([...answers], [false]);
  assert.equal(w.classes.has("pagewarn"), false);
  assert.equal(w.ids.pagewarnq.textContent, "Are you sure you want to delete the page?");
  assert.equal(w.ids.pagewarnyes.textContent, "Delete page");
  assert.equal(w.ids.pagewarnkept.hidden, false);
  assert.equal(w.ids.pagewarnkept.textContent, "This project keeps its cards.");
  // Remove answers true once, and the page delete is not run for it
  const second = vm.runInContext("askBox", w.ctx)("Remove your saved key?", "Remove") as Promise<boolean>;
  second.then(ok => answers.push(ok));
  press(w.ids.pagewarnyes, "click");
  await settle();
  assert.deepEqual([...answers], [false, true]);
  assert.deepEqual(w.dropped, []);
  // and the answer Remove gave leaves the window the page delete's again, as Cancel and Escape do
  assert.equal(w.classes.has("pagewarn"), false);
  assert.equal(w.ids.pagewarnq.textContent, "Are you sure you want to delete the page?");
  assert.equal(w.ids.pagewarnyes.textContent, "Delete page");
  assert.equal(w.ids.pagewarnkept.hidden, false);
  assert.equal(w.ids.pagewarnkept.textContent, "This project keeps its cards.");
  // Cancel answers false
  const third = vm.runInContext("askBox", w.ctx)("Remove your saved key?", "Remove") as Promise<boolean>;
  third.then(ok => answers.push(ok));
  press(w.ids.pagewarnno, "click");
  await settle();
  assert.deepEqual([...answers], [false, true, false]);
});

test("the page delete's own window still deletes on its button and keeps its Cancel focus", async () => {
  const w = macWindow();
  vm.runInContext("pageWarn = { pid: 'p2', project: 'facilitator', from: null }; document.body.classList.add('pagewarn');", w.ctx);
  press(w.ids.pagewarnyes, "click");
  await settle();
  assert.deepEqual(w.dropped, ["p2"]);
  assert.equal(w.classes.has("pagewarn"), false);
  // and no render closes a question the settings page is holding (its pid is no page of the project)
  assert.match(MAC, /if \(pageWarn && !pageWarn\.answer && \(pageWarn\.project !== activeProject/);
});

test("the phone's question window asks Remove with Cancel and Escape, and gives Log Out its own words back", async () => {
  const classes = new Set<string>();
  const el = (text = "") => ({ textContent: text, hidden: true, focused: 0, listeners: {} as Record<string, ((e: unknown) => void)[]>,
    classList: { add: (n: string) => classes.add(n), remove: (n: string) => classes.delete(n) },
    addEventListener(type: string, fn: (e: unknown) => void) { (this.listeners[type] ||= []).push(fn); },
    focus() { this.focused++; }, querySelector() { return card; }, offsetWidth: 1 });
  const card = el();
  const ids: Record<string, ReturnType<typeof el>> = { signoutask: el(), signoutaskcopy: el("Are you sure you want to log out?"),
    signoutyes: el("Log Out"), signoutno: el("Cancel"), signout: el() };
  const timers: (() => void)[] = [];
  const out: string[] = [];
  const ctx = vm.createContext({ document: { getElementById: (id: string) => ids[id] }, setTimeout: (fn: () => void) => { timers.push(fn); return 1; },
    clearTimeout() {}, signOut: () => { out.push("signed out"); } });
  vm.runInContext(between(PHONE, "const signoutAsk = ", "// the size of the words (Settings, Appearance, Text size)"), ctx);
  const ask = (q: string, yes: string) => vm.runInContext("askPhone", ctx)(q, yes) as Promise<boolean>;
  const answers: boolean[] = [];
  ask("Remove your saved key?", "Remove").then(ok => answers.push(ok));
  assert.equal(ids.signoutaskcopy.textContent, "Remove your saved key?");
  assert.equal(ids.signoutyes.textContent, "Remove");
  assert.equal(ids.signoutask.hidden, false);
  assert.equal(card.focused, 1);
  assert.equal(ids.signoutno.focused, 0, "Cancel holds the focus, so Enter would answer");
  // Enter with no button chosen does nothing; Cancel answers false after the fade
  assert.equal(press(ids.signoutask, "keydown", { key: "Enter" }).prevented, true);
  press(ids.signoutno, "click");
  timers.splice(0).forEach(fn => fn());
  await settle();
  assert.deepEqual([...answers], [false]);
  assert.equal(ids.signoutaskcopy.textContent, "Are you sure you want to log out?");
  assert.equal(ids.signoutyes.textContent, "Log Out");
  // Escape cancels, Remove answers true, and neither signs out
  ask("Remove your saved key?", "Remove").then(ok => answers.push(ok));
  press(ids.signoutask, "keydown", { key: "Escape" });
  timers.splice(0).forEach(fn => fn());
  await settle();
  ask("Remove your saved key?", "Remove").then(ok => answers.push(ok));
  press(ids.signoutyes, "click");
  timers.splice(0).forEach(fn => fn());
  await settle();
  assert.deepEqual([...answers], [false, false, true]);
  assert.deepEqual(out, [], "a question answered signed the phone out");
  // the log out question is what it was: Enter on its Cancel button, Log Out signs out
  vm.runInContext("askSignOut()", ctx);
  assert.equal(ids.signoutno.focused, 1);
  press(ids.signoutyes, "click");
  timers.splice(0).forEach(fn => fn());
  assert.deepEqual(out, ["signed out"]);
});

test("the notice's Undo is the Report button's look, held a little longer, and takes its line back as it goes", () => {
  const tokens = read("card-tokens.css");
  assert.match(tokens, /#noticelayer \.rptbtn\.rptnote\{/);
  const box = between(LOGIC, "  // a line that can be taken back", "  return box;");
  assert.match(box, /h\("button", "rptbtn rptnote", "Undo"\)/);
  assert.match(box, /noticeLeave\(noticeNow\);\n\s+undo\(\);/);
  assert.match(LOGIC, /return ask\.report \|\| ask\.undo \|\|/);
  // the line said again while it stands is a new ask when it carries an Undo
  assert.match(LOGIC, /!ask\.undo && !noticeNow\.undo && !noticeNext/);
});

test("the settings page lets the question window take the focus, so Escape and Enter go to the question and not to the page under it", () => {
  const overlay = between(LOGIC, "function settingsOverlay(host, source, opts){", "\n}\n");
  assert.match(overlay, /closest\("\.up-veil\.open, #pagewarn"\)/);
  // the page's own pop-up keeps its exemption, and the question window's keys stop at its own handler
  assert.match(MAC, /document\.getElementById\("pagewarn"\)\.addEventListener\("keydown", e => \{\n  if \(e\.key === "Escape"\)\{ e\.preventDefault\(\); e\.stopPropagation\(\); shutPageWarn\(\); return; \}/);
});
