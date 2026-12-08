// The phone's search: Command + F from a paired keyboard opens the Mac board's own
// search panel (cardSearchBar, card-logic.js), and nothing else does. The phone's
// search section (m.html) runs on a small synthetic page beside card-logic.js:
// opening with the field holding the keys, Escape and its focus, a tap on the
// shade, the arrows, Enter and a tap on a card (each opening that card as a link
// to it opens it), the keys left alone, the places it is left alone, what shuts as
// it opens, the narrow view's project, and the board's keys that wait. Then the
// markup, sheet and values, read as written. No browser starts; the same page in a
// real browser is phone-search-browser.test.cts.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const TOKENS = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
function between(text: string, start: string, end: string) {
  const a = text.indexOf(start), b = text.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return text.slice(a, b);
}
const SECTION = between(PHONE, "// ---- the search ---", "// ---- installing, and being told");

// ---- a clock, a board that answers when told to, and a small page ---------------------
function clock(): CardSearchPanelClock {
  let next = 1;
  const timers = new Map<number, { fn: () => void; ms: number }>();
  return {
    later: (fn, ms) => { const id = next++; timers.set(id, { fn, ms }); return id; },
    cancel: id => { timers.delete(id); },
    pending: () => [...timers.values()].map(t => t.ms),
    run() { const due = [...timers.values()]; timers.clear(); for (const t of due) t.fn(); },
  };
}
// a deaf board answers even a search the panel has cancelled
function board(deaf = false): CardSearchPanelBoard {
  const calls: CardSearchPanelCall[] = [];
  const ask = (url: string, signal?: AbortSignal | null) => new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const call = { url, signal, aborted: false, answer: (status: number, body: unknown) => resolve({ status, body }), fail: reject };
    if (!deaf) signal?.addEventListener("abort", () => {
      call.aborted = true;
      const err = new Error("aborted");
      err.name = "AbortError";
      reject(err);
    });
    calls.push(call);
  });
  return { ask, calls };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
// an answer from GET /search: each card [id, lane, title, snippet, marks, kind, section]
const answer = (cards: CardSearchPanelCard[], ready = true): CardSearchPanelAnswer => ({
  q: "", mode: "keyword", total: cards.length, index: { ready, building: !ready },
  results: cards.map(([card, lane, title, snippet = "", marks = [], kind = "user", section = "doing"]) =>
    ({ card, lane, title, section, created: 1, changed: 2, score: 1, mode: "keyword",
       match: { kind, message: "@1", ts: 1, snippet, marks } })),
});

const dom: { active: CardSearchPanelElement | null } = { active: null };
const textNode: (s: string) => CardSearchPanelText = s => ({ nodeType: 3, textContent: s, parentNode: null });
function element(tag: string, cls = "") {
  const el: CardSearchPanelElement = {
    tagName: tag.toUpperCase(), nodeType: 1, id: "", classes: new Set(String(cls || "").split(/\s+/).filter(Boolean)),
    children: [], parentNode: null, dataset: {}, attributes: {}, listeners: {}, scrollTop: 0, value: "", seen: 0,
    get className() { return [...this.classes].join(" "); },
    set className(v) { this.classes = new Set(String(v).split(/\s+/).filter(Boolean)); },
    get classList(): CardSearchPanelClassList {
      const c = this.classes;
      return { add: n => c.add(n), remove: n => c.delete(n), contains: n => c.has(n),
        toggle: (n, on) => { if (on === undefined ? !c.has(n) : on) c.add(n); else c.delete(n); } };
    },
    get textContent() { return this.children.map(c => c.textContent).join(""); },
    set textContent(v) { this.children = []; if (v != null && v !== "") this.children.push(textNode(String(v))); },
    get isConnected() { let at = this; while (at.parentNode) at = at.parentNode; return at.tagName === "BODY"; },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] ?? null; },
    removeAttribute(k) { delete this.attributes[k]; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    contains(o) { for (let at = o; at; at = at.parentNode) if (at === this) return true; return false; },
    closest(sel) { for (let at: CardSearchPanelElement | null = this; at && at.classes; at = at.parentNode) if (at.classes.has(sel.slice(1))) return at; return null; },
    querySelectorAll(sel) {
      const out: CardSearchPanelElement[] = [], name = sel.slice(1);
      const walk: (n: CardSearchPanelElement) => void = n => n.children.forEach(c => { if (c.classes?.has(name)) out.push(c); if (c.children) walk(c); });
      walk(this);
      return out;
    },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    focus() { dom.active = this; },
    blur() { if (dom.active === this) dom.active = null; },
    select() { this.selected = true; },
    scrollIntoView() { this.seen++; },
    fire(type, extra = {}) {
      const e = { type, target: this, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
      for (let at: CardSearchPanelElement | null = this; at; at = at.parentNode) for (const fn of at.listeners?.[type] || []) fn(e);
      return e;
    },
  };
  return el;
}


const answerOf = (cards: CardSearchPanelCard[]): CardSearchPanelAnswer => answer(cards);

// the phone page the section runs on. macHost and the narrow view's project, the settings
// panel and what is out (menuOut), and the page's own ways to open a card and to let go
interface PhonePageOptions { macProject?: string; out?: "settings" | "tickets" | null; cover?: boolean }
function page(over: PhonePageOptions = {}) {
  dom.active = null;
  const ids: Record<string, CardSearchPanelElement> = {}, win: Record<string, ((e: any) => void)[]> = {}, calls: string[] = [];
  const make = (id: string, tag: string) => { const el = element(tag); el.id = id; ids[id] = el; return el; };
  const body = element("body");
  for (const [id, tag] of [["searchshade", "div"], ["searchpanel", "div"], ["dock", "button"], ["srchbtn", "button"]]) body.appendChild(make(id, tag));
  ids.searchpanel.appendChild(make("searchq", "input"));
  ids.searchpanel.appendChild(make("searchlist", "div"));
  const settings = element("aside");
  const tickets = element("aside");
  const clk = clock(), b = board();
  const state = { pwds: { facilitator: "/Users/me/facilitator", garden: "/Users/me/my-garden" },
    boxes: [{ id: "f1", project: "facilitator", bucket: "must", ball: "you", replies: 0, ts: 1, agentTs: 1, title: "f1" },
            { id: "g1", project: "garden", bucket: "must", ball: "you", replies: 0, ts: 1, agentTs: 1, title: "g1" }] };
  const context: CardSearchPanelContext = {
    console, Date, AbortController, Promise,
    MutationObserver: class { observe() {} },
    setTimeout: clk.later, clearTimeout: clk.cancel,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: {
      body, createElement: tag => element(tag), createTextNode: textNode,
      getElementById: id => ids[id] || null,
      addEventListener() {},
      get activeElement() { return dom.active; },
    },
    addEventListener(type, fn) { (win[type] ||= []).push(fn); },
    fetch: (url, opts) => b.ask(url, opts && opts.signal).then(({ status, body }) => ({ status, json: async () => body })),
    macHost: over.macProject ? {} : null, parent: { macPhoneProject: over.macProject },
    lastState: state, settings, tickets,
    menuOut: () => (over.out === "settings" ? settings : over.out === "tickets" ? tickets : null),
    closeProjects: () => calls.push("closeProjects"), pinMenuShut: () => calls.push("pinMenuShut"),
    openCardLink: (id: string) => { calls.push("openCardLink " + id); return true; },
    // the board's own, which the phone page has none of and the search never calls
    miniHold() {}, tabClosed: () => false, setTab() {}, reopenTab() {}, setView() {}, select() {}, chromeShortcutBlocked: () => false,
  };
  if (over.cover) body.classes.add("overlayup");
  vm.createContext(context);
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  vm.runInContext(SECTION, context, { filename: "m.html search" });
  // the keys as the page hears them: every window listener in the order it was added, until one stops the key
  const key = (k: string, extra: Record<string, unknown> = {}) => {
    let stopped = false, later = false;
    const e = { key: k, target: dom.active || body, keyCode: 0, defaultPrevented: false, cancelable: true,
      preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { stopped = true; }, ...extra };
    for (const fn of win.keydown || []) {
      fn(e);
      if (stopped) break;
    }
    if (!stopped) later = true;
    return { prevented: e.defaultPrevented, stopped, later };
  };
  const type: (q: string) => void = q => { ids.searchq.value = q; ids.searchq.fire("input"); };
  return { context, ids, body, calls, clk, b, key, type,
    cmdF: () => key("f", CMD_F),
    isOpen: () => body.classes.has("searchopen"),
    list: () => ids.searchlist.children,
    rows: () => ids.searchlist.querySelectorAll(".srow"),
    hot: () => ids.searchlist.querySelectorAll(".srow").filter(r => r.classes.has("hot")).map(r => r.dataset.at) };
}
const CMD_F = { metaKey: true, code: "KeyF" };
async function found(p: ReturnType<typeof page>, q: string, cards: CardSearchPanelCard[]) {
  p.type(q);
  p.clk.run();
  p.b.calls.at(-1)!.answer(200, answerOf(cards));
  await settle();
}

// ---- opening, and shutting ---------------------------------------------------------------
test("Command + F opens the search with the field holding the keys and its words picked whole; no board keys heard", () => {
  const p = page();
  assert.equal(p.list().length, 0, "no line under the box");
  assert.equal(p.isOpen(), false);
  const k = p.cmdF();
  assert.deepEqual([k.prevented, k.stopped], [true, true], "the key is the search's, not the page's");
  assert.equal(p.isOpen(), true);
  assert.equal(dom.active, p.ids.searchq);
  assert.equal(p.ids.searchq.selected, true);
  assert.equal(p.b.calls.length, 0, "an empty field asks nothing");
  // the project list and a card's pin menu let go
  assert.deepEqual(p.calls, ["closeProjects", "pinMenuShut"]);
});

test("the keyboard's Done button takes the focus out of the field and the search shuts by its own close; a touch that began in the panel keeps it open", () => {
  const touched = page();
  touched.cmdF();
  assert.equal(touched.isOpen(), true);
  // a touch on the list, then the focus leaving the field: the touch is the panel's
  touched.ids.searchpanel.fire("touchstart");
  touched.ids.searchq.fire("blur", { relatedTarget: null });
  assert.equal(touched.isOpen(), true, "a blur right after a touch in the panel shuts nothing");
  const p = page();
  p.cmdF();
  assert.equal(p.isOpen(), true);
  // the blur the checkmark makes: shut, nothing left focused, nothing opened
  p.ids.searchq.blur();
  p.ids.searchq.fire("blur", { relatedTarget: null });
  assert.equal(p.isOpen(), false);
  assert.ok(dom.active !== p.ids.searchq, "nothing is left focused in the field");
  assert.ok(!p.calls.some(c => c.startsWith("openCardLink")), "a card was opened");
  // open again after, and the shade's tap still shuts it
  p.cmdF();
  assert.equal(p.isOpen(), true);
  p.ids.searchshade.fire("click");
  assert.equal(p.isOpen(), false);
  // the Mac's narrow view runs the same page with no keyboard of its own: a blur there
  // is the window losing the focus, and the bar stays up as on the Mac board
  const narrow = page({ macProject: "garden" });
  narrow.cmdF();
  narrow.ids.searchq.blur();
  narrow.ids.searchq.fire("blur", { relatedTarget: null });
  assert.equal(narrow.isOpen(), true, "the narrow view's bar shut on a blur");
  // the section asks for it on the phone alone, and the Mac board's own bar does not
  assert.match(SECTION, /shutOnBlur: !macHost/);
  assert.doesNotMatch(BOARD, /shutOnBlur/);
});

test("Escape shuts it and gives the focus back to what held it, the typing box say; a tap on the shade shuts it and opens nothing", () => {
  const p = page();
  const box = p.body.appendChild(element("textarea"));
  box.focus();
  p.cmdF();
  assert.ok(dom.active === p.ids.searchq);
  const esc = p.key("Escape");
  assert.deepEqual([esc.prevented, esc.stopped], [true, true]);
  assert.equal(p.isOpen(), false);
  assert.ok(dom.active === box, "the typing box did not get the focus back");
  // the shade's click shuts it; the dock button under it hears nothing
  let pressed = 0;
  p.ids.dock.addEventListener("click", () => { pressed++; });
  p.cmdF();
  p.ids.searchshade.fire("click");
  assert.equal(p.isOpen(), false);
  assert.equal(pressed, 0);
  assert.deepEqual(p.calls.filter(c => c.startsWith("openCardLink")), []);
  // the shade holds no focus of its own: nothing is left in the field
  assert.notEqual(dom.active, p.ids.searchq);
  // and once it is shut its keys are the page's again
  assert.deepEqual(p.key("ArrowDown"), { prevented: false, stopped: false, later: true });
});

test("the words typed are searched and drawn; the arrows move the pick, Enter and a tap on a card open it as a link to it opens", async () => {
  const p = page();
  p.cmdF();
  await found(p, "gut", [["g1", "garden", "Gutter repair", "The downpipe leaks", [[4, 12]], "user", "doing"], ["f1", "facilitator", "Gutters", "Gutters", [[0, 7]], "title"]]);
  assert.equal(p.b.calls[0].url, "/search?q=gut&prefix=1&limit=20");
  assert.deepEqual(p.list().filter(n => n.classes.has("sgroup")).map(n => n.textContent), ["my-garden", "facilitator"]);
  assert.deepEqual(p.hot(), ["0"]);
  const down = p.key("ArrowDown");
  assert.deepEqual([down.prevented, down.stopped], [true, true]);
  assert.deepEqual(p.hot(), ["1"]);
  p.key("ArrowUp");
  assert.deepEqual(p.hot(), ["0"]);
  p.key("Enter");
  assert.deepEqual(p.calls.filter(c => c.startsWith("openCardLink")), ["openCardLink g1"]);
  assert.equal(p.isOpen(), false, "a card found shuts it");
  // a tap on the second card
  p.cmdF();
  await found(p, "gut", [["g1", "garden", "Gutter repair"], ["f1", "facilitator", "Gutters"]]);
  p.rows()[1].fire("click");
  assert.equal(p.calls.filter(c => c.startsWith("openCardLink")).at(-1), "openCardLink f1");
  assert.equal(p.isOpen(), false);
});

test("Enter before the pause has run waits for the search and opens its first card", async () => {
  const p = page();
  p.cmdF();
  p.type("gut");
  p.key("Enter");
  assert.equal(p.b.calls.length, 1, "the search went at once");
  assert.deepEqual(p.calls.filter(c => c.startsWith("openCardLink")), []);
  p.b.calls[0].answer(200, answerOf([["g1", "garden", "Gutter"]]));
  await settle();
  assert.deepEqual(p.calls.filter(c => c.startsWith("openCardLink")), ["openCardLink g1"]);
  assert.equal(p.isOpen(), false);
});

test("Command + F with it open keeps it open, brings the keys back to the field and picks its words", () => {
  const p = page();
  p.cmdF();
  p.ids.searchq.selected = false;
  p.ids.dock.focus();
  const again = p.cmdF();
  assert.deepEqual([again.prevented, again.stopped], [true, true]);
  assert.equal(p.isOpen(), true);
  assert.ok(dom.active === p.ids.searchq);
  assert.equal(p.ids.searchq.selected, true);
  assert.equal(p.calls.filter(c => c === "closeProjects").length, 1, "it did not open again");
});

test("Tab stays in the field, and the board's keys wait while it is open: nothing reaches a later listener, nothing is cancelled that the field needs", () => {
  const p = page();
  let heard = 0;
  p.context.addEventListener("keydown", () => { heard++; });
  p.cmdF();
  for (const [k, extra] of [["ArrowLeft", {}], ["s", { ctrlKey: true }], ["a", { metaKey: true, code: "KeyA" }], ["x", {}], ["Tab", {}]] as [string, Record<string, unknown>][])
    assert.equal(p.key(k, extra).stopped, true, k);
  assert.equal(heard, 0);
  // the phone keeps its own caret and the field's own commands: only Tab is cancelled
  assert.equal(p.key("s", { ctrlKey: true }).prevented, false);
  assert.equal(p.key("Tab").prevented, true);
  // a key the input method is working on is the field's
  assert.deepEqual(p.key("a", { isComposing: true }), { prevented: false, stopped: true, later: false });
});

// ---- what is left alone ---------------------------------------------------------------------
test("only Command + F opens it: Control + F, Control + Command + F, Option, Shift, a plain f, other letters and an input method's keys are left alone", () => {
  const p = page();
  const left: [string, Record<string, unknown>][] = [
    ["f", { ctrlKey: true, code: "KeyF" }],
    ["f", { ...CMD_F, ctrlKey: true }],
    ["ƒ", { ...CMD_F, altKey: true }],
    ["F", { ...CMD_F, shiftKey: true }],
    ["f", { code: "KeyF" }],
    ["g", { metaKey: true, code: "KeyG" }],
    ["f", { ...CMD_F, isComposing: true }],
    ["f", { ...CMD_F, keyCode: 229 }],
    ["f", { ...CMD_F, defaultPrevented: true }],
  ];
  for (const [k, extra] of left) {
    assert.deepEqual(p.key(k, extra), { prevented: !!extra.defaultPrevented, stopped: false, later: true }, JSON.stringify(extra));
    assert.equal(p.isOpen(), false, JSON.stringify(extra));
  }
  assert.deepEqual(p.calls, []);
  // the F key on another layout is still F, and another layout's A is not
  assert.equal(p.key("а", CMD_F).stopped, true);
  p.key("Escape");
  assert.equal(p.key("а", { metaKey: true, code: "KeyA" }).stopped, false);
});

test("with the settings out or a cover up Command + F is left alone; with the card list out, or at home, it opens", () => {
  for (const [what, over] of [["the settings out", { out: "settings" }], ["a cover up", { cover: true }]] as [string, PhonePageOptions][]) {
    const p = page(over);
    assert.deepEqual(p.cmdF(), { prevented: false, stopped: false, later: true }, what);
    assert.equal(p.isOpen(), false, what);
    assert.deepEqual(p.calls, [], what);
  }
  for (const over of [{ out: "tickets" }, { out: null }] as PhonePageOptions[]) {
    const p = page(over);
    assert.equal(p.cmdF().stopped, true, JSON.stringify(over));
    assert.equal(p.isOpen(), true, JSON.stringify(over));
  }
  // from the typing box it opens too
  const p = page();
  const box = p.body.appendChild(element("textarea"));
  box.focus();
  assert.equal(p.key("f", { ...CMD_F, target: box }).stopped, true);
  assert.equal(p.isOpen(), true);
});

test("the Mac's narrow view searches that view's project alone", () => {
  const p = page({ macProject: "garden" });
  p.cmdF();
  assert.equal(p.list().length, 0, "no line under the box");
  p.type("fence");
  p.clk.run();
  assert.equal(p.b.calls[0].url, "/search?q=fence&prefix=1&limit=20&lane=garden");
  assert.equal(page().list().length, 0, "no line under the box");
});

// ---- the markup, the sheet and the values, as written ---------------------------------------
const panelMarkup = (html: string) => {
  const a = html.indexOf('<div id="searchshade"></div>');
  const end = '<div id="searchlist" role="listbox" aria-label="Cards"></div>\n</div>';
  const b = html.indexOf(end, a);
  assert.ok(a > 0 && b > a, "the panel's markup");
  return html.slice(a, b + end.length);
};

test("the panel's markup is the same bytes on the board and on the phone, and keeps iOS from changing the words typed", () => {
  assert.equal(panelMarkup(PHONE), panelMarkup(BOARD));
  const markup = panelMarkup(PHONE);
  assert.match(markup, /<input id="searchq" type="text" placeholder="Search your board" autocomplete="off" spellcheck="false" autocorrect="off" autocapitalize="off" role="combobox"/);
  assert.equal([...PHONE.matchAll(/id="searchpanel"/g)].length, 1);
});

test("the sheet is the shared one: 21 px in the field, the Mac's sizes, and a shade, a white and a room the phone sets", () => {
  const sheet = TOKENS.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(sheet, /#searchq\{[^}]*font:400 21px\/28px var\(--sans\)/);
  assert.match(sheet, /body #searchpanel\{--search-top:max\(64px, 16vh\); --qn-tint:var\(--search-white, \.77\);/);
  assert.match(sheet, /width:min\(640px, calc\(100vw - 48px\)\); max-height:calc\(var\(--search-room, 100vh\) - var\(--search-top\) - 48px\)/);
  assert.match(sheet, /var\(--ink\) var\(--search-shade, 24%\), transparent/);
  // the phone's own three values: the shade and the white on its root, the room on the panel, which is
  // where the page writes the visual viewport's height (--vvh)
  assert.match(PHONE, /:root\{--search-shade:42%; --search-white:1\}/);
  assert.match(PHONE, /#searchpanel\{--search-room:var\(--vvh, 100vh\)\}/);
  // nothing on the phone sets the field's size by the Text size setting
  assert.doesNotMatch(PHONE, /#searchq\{[^}]*--ts/);
  assert.doesNotMatch(sheet.slice(sheet.indexOf("#searchshade")), /--ts\b/);
});

test("no button and no other way in on the phone: the key is the one opener, a tap on the shade shuts it, no touch pulls a drawer from it", () => {
  assert.doesNotMatch(PHONE, /searchbtn|searchwords/);
  assert.doesNotMatch(SECTION, /touchstart|pointerdown/);
  assert.equal(SECTION.match(/\.open\(\)/g)!.length, 1, "the row's glass is the one other opener");
  assert.match(SECTION, /shade\.addEventListener\("click", \(\) => bar\.close\(false\)\);/);
  assert.match(PHONE, /if \(document\.body\.classList\.contains\("searchopen"\)\)\{ panel = null; return; \}/);
});

test("no purple, no em dash, and no words beyond the Mac's three lines and its placeholder", () => {
  const mine = SECTION + panelMarkup(PHONE) + between(PHONE, "the search Command + F opens", ":root{--search-shade");
  assert.doesNotMatch(mine, /#432BFF|purple|violet|\u2014/i);
  const sheet = TOKENS.slice(TOKENS.indexOf("/* ---- the search ---"));
  assert.doesNotMatch(sheet, /#432BFF|purple|violet|\u2014/i);
  const said = [...SECTION.matchAll(/"([^"]{12,})"/g)].map(m => m[1]);
  assert.deepEqual(said.filter(s => /\s/.test(s) && /^[A-Z]/.test(s)), [], "a sentence the section says of its own");
});
