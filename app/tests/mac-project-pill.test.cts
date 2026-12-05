// The Mac board's top bar: the project pill, its list and the faint
// suggestions beside it. The real script (renderTabs, the list's clicks,
// hover, carry and cross, the suggestions, setTab, closeTab and the folder
// chooser) runs in a VM on a small synthetic DOM with fixed geometry. This
// checks behaviour, not rendering; no browser starts.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const root = path.resolve(__dirname, "..");
const html = readFileSync(path.join(root, "index.html"), "utf8");
const logic = readFileSync(path.join(root, "card-logic.js"), "utf8");
function between(start: string, end: string) {
  const a = html.indexOf(start), b = html.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return html.slice(a, b);
}

// ---- a small DOM: enough elements, classes, selectors and events for the bar
function matchesOne(el: MacProjectPillElement, part: string) {
  const m = part.match(/^([a-z]+)?(#[\w-]+)?((?:\.[\w-]+)*)$/);
  if (!m) throw new Error("selector " + part);
  if (m[1] && el.tagName !== m[1]) return false;
  if (m[2] && el.id !== m[2].slice(1)) return false;
  return (m[3].match(/\.[\w-]+/g) || []).every(c => el.classes.has(c.slice(1)));
}
function matches(el: MacProjectPillElement, sel: string) {
  const parts = sel.trim().split(/\s+/);
  if (!matchesOne(el, parts.at(-1)!)) return false;
  let at = el.parentNode;
  for (let i = parts.length - 2; i >= 0; i--) {
    while (at && !(at.classes && matchesOne(at, parts[i]))) at = at.parentNode;
    if (!at) return false;
    at = at.parentNode;
  }
  return true;
}
function element(tag: string, cls = "", text?: string) {
  const el: MacProjectPillElement = {
    tagName: tag, id: "", classes: new Set(cls.split(/\s+/).filter(Boolean)), children: [], parentNode: null,
    dataset: {}, style: { setProperty(k, v) { this[k] = String(v); } }, attributes: {}, listeners: {}, hidden: false, disabled: false, title: "", type: "",
    _text: text || "",
    get classList(): MacProjectPillClassList {
      const c = this.classes;
      return { add: (...n) => n.forEach(x => c.add(x)), remove: (...n) => n.forEach(x => c.delete(x)), contains: n => c.has(n),
        toggle: (n, on) => { if (on === undefined ? !c.has(n) : on) c.add(n); else c.delete(n); } };
    },
    get className() { return [...this.classes].join(" "); },
    set className(v) { this.classes = new Set(String(v).split(/\s+/).filter(Boolean)); },
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); },
    set textContent(v) { this.children.forEach(c => { c.parentNode = null; }); this.children = []; this._text = String(v); },
    set innerHTML(v: string) { this._html = v; },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] ?? null; },
    appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this.children.push(c); return c; },
    remove() { const p = this.parentNode; if (p) { p.children = p.children.filter(x => x !== this); this.parentNode = null; } },
    contains(o) { for (let at = o; at; at = at.parentNode) if (at === this) return true; return false; },
    closest(sel) { for (let at: MacProjectPillElement | null = this; at && at.classes; at = at.parentNode) if (matches(at, sel)) return at; return null; },
    querySelectorAll(sel) { const out: MacProjectPillElement[] = []; const walk: (n: MacProjectPillElement) => void = n => n.children.forEach(c => { if (matches(c, sel)) out.push(c); walk(c); }); walk(this); return out; },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    // an event at this element bubbles up the tree, as the browser's does
    fire(type, extra = {}) {
      let stopped = false;
      const e = { type, target: this, button: 0, buttons: 1, detail: 1, clientX: 0, clientY: 0, screenX: 0, screenY: 0,
        defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; }, ...extra };
      for (let at: MacProjectPillElement | null = this; at && !stopped; at = at.parentNode) for (const fn of at.listeners?.[type] || []) fn(e);
      return e;
    },
    getBoundingClientRect() { return this.rect ? this.rect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    focus() { dom.active = this; },
    scrollIntoView() {},
    click() { return this.fire("click", { detail: 0 }); },
  };
  return el;
}
const dom: { active: MacProjectPillElement | null } = { active: null };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });

function fixture(over: MacProjectPillOptions = {}) {
  const ids: Record<string, MacProjectPillElement> = {}, windowListeners: Record<string, MacProjectPillListener[]> = {}, docListeners: Record<string, MacProjectPillListener[]> = {}, writes: MacProjectPillTabs[] = [], opens: string[][] = [], fetches: MacProjectPillFetch[] = [], calls: string[] = [], pickers: MacProjectPillPicker[] = [];
  const make = (id: string, tag = "div", cls = "") => { const el = element(tag, cls); el.id = id; ids[id] = el; return el; };
  const body = make("body", "body", "focus");
  for (const id of ["homeico", "projpill", "chimebtn", "setbtn"]) body.appendChild(make(id, "button", "qn-glass"));
  ids.projpill.appendChild(make("projname", "span"));
  ids.projpill.appendChild(make("projchev", "span")).appendChild(make("projchevsvg", "svg"));
  body.appendChild(make("tabbar", "span"));
  const menu = body.appendChild(make("projmenu", "div", "qn-glass"));
  const list = menu.appendChild(make("projlist"));
  menu.appendChild(make("projsep"));
  const fresh = menu.appendChild(make("projnew", "button", "projrow"));
  body.appendChild(make("npstart", "button"));   // the new tab's own folder button
  // the home page's list, which the pill's code paints in the same pass: the
  // glass box holding the rows and the words for none, then the folder row
  const homeBox = body.appendChild(make("homelistbox"));
  const homeGlass = homeBox.appendChild(make("homeglass", "div", "qn-glass"));
  const homeRows = homeGlass.appendChild(make("homerows"));
  const homeEmpty = homeGlass.appendChild(make("homeempty", "p"));
  homeEmpty.hidden = true;
  const homeNew = homeBox.appendChild(make("homenew", "button", "homerow"));
  ids.projpill.rect = () => box(48, 7, 120, 32);
  menu.rect = () => box(48, 45, 220, 12 + 32 * (list.children.length + 1) + 9);
  homeGlass.rect = () => box(1040, 200, 360, 600);
  homeBox.rect = () => box(1040, 200, 360, 660);
  const now = Date.now() / 1000, day = 86400;
  const card = (id: string, project: string, extra = {}) => ({ id, project: project, bucket: "must", title: id, ball: "you", replies: 0, ts: now - 30 * day, agentTs: 0, ...extra });
  const state: MacProjectPillState = over.state || {
    boxes: [
      card("f1", "facilitator", { ts: now - 60, pending: 1 }),                       // the reader's message, a minute
      card("m1", "moonbase", { replies: 2, agentTs: now - 2 * day }),                 // unread, 2 days
      card("a1", "alder-workshop", { replies: 1, agentTs: now - 10 * day }),         // unread, 10 days
      card("w1", "wayside", { ts: now - 3 * day, pending: 1 }),                       // the reader's message, 3 days
      card("k1", "marlow", { replies: 3, agentTs: now - 3600 }),                      // unread, an hour
    ],
    projects: [], tabs: { order: ["facilitator", "moonbase", "alder-workshop", "wayside", "marlow"], closed: [] },
  };
  const store = new Map(Object.entries(over.store || {}));
  const context = vm.createContext({
    Date, Math, JSON, Promise, setTimeout: (fn) => { calls.push("timer"); fn(); return 0; }, clearTimeout() {},
    performance: { now: () => 0 },
    FOCUS: true, LOCKED: over.LOCKED || null, projectReady: true, draft: null, homeOpen: !!over.homeOpen, homeChecked: true,
    activeProject: over.activeProject || "marlow", selectedId: "k1", browsing: false, lastSel: {},
    validActiveProjectIds: new Set(state.tabs.order), lastState: state, editMode: false, magicSync() {},
    location: { pathname: "/" },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    document: {
      body, getElementById: id => ids[id] || null, createElement: tag => element(tag),
      addEventListener(type, fn, capture) { (docListeners[type] ||= []).push(fn); },
      get activeElement() { return dom.active; },
      visibilityState: "visible",
    },
    addEventListener(type, fn) { (windowListeners[type] ||= []).push(fn); },
    h: (tag, cls, text) => element(tag, cls, text),
    fetch: async (url, options) => {
      fetches.push({ url, method: options?.method || "GET", body: options?.body });
      if (url === "/tabs") { writes.push(JSON.parse(options!.body!)); return { json: async () => ({}) }; }
      if (url.startsWith("/project?")) return { ok: true, json: async () => ({ id: "garden" }) };
      throw new Error("unexpected fetch " + url);
    },
    open: (...args) => { opens.push(args); },
    // the board's folder picker (folder-picker.js), answering with the folder chosen in it
    FolderPicker: { open: async opts => { pickers.push(opts); return { machine: "this", path: "/Users/me/garden", name: "garden", short: "~/garden" }; } },
    browse(id) { context.selectedId = id; context.browsing = true; },
    deselect() { context.selectedId = null; },
    unselectShown() { calls.push("unselect"); context.browsing = true; },
    applySavedLayout() {}, panelPoll() {}, chatPoll() {}, fileNavPoll() {},
    apply(st) { context.renderTabs(st); },
    setHome(on) { context.homeOpen = !!on; context.renderTabs(state); },
    endDraft() { context.draft = null; },
    projNote(msg) { calls.push("note " + msg); },
    homeFitSoon() { calls.push("fit"); },   // the home page's sizes, measured in a browser
    poll: async () => { calls.push("poll"); state.boxes.push(card("g1", "garden")); state.tabs.order.push("garden"); context.validActiveProjectIds.add("garden"); },
  } satisfies MacProjectPillPage);
  const run: (source: string) => unknown = source => vm.runInContext(source, context);
  run(logic);
  // the board's small notice, which a close of a project speaks through: the page's words and what its Undo does
  const notices: { text: string; undo: (() => void) | null | undefined }[] = [];
  (context as unknown as Record<string, unknown>).showNotice = (text: string, opts: { undo?: (() => void) | null }) => { notices.push({ text, undo: opts.undo }); };
  context.folderPickerBundle = async () => true;   // the picker and its sheet, as if fetched
  run(between("function setTab(project){", "// clear the selection entirely:"));
  run(between("function tabClosed(lane, st){", "// ---- the project pill, its list and the faint suggestions"));
  run(between("function rowsOf(state){", "function nav("));
  run(between("// ---- the project pill, its list and the faint suggestions", "// ---- the press on the bar's glass"));
  run(between("// closing a project works exactly", "// the new project tab:"));
  run(between("const homePick =", "// ---- the home page"));
  context.renderTabs(state);
  const rows = () => list.children;
  const row: (pid: string) => MacProjectPillElement | undefined = pid => rows().find(r => r.dataset.project === pid);
  const homeRow: (pid: string) => MacProjectPillElement | undefined = pid => homeRows.children.find(r => r.dataset.project === pid);
  // rows stand edge to edge, 32px each, from 51px down; home's 40px each, from 200px down
  const place = () => {
    rows().forEach((r, i) => { r.rect = () => box(54, 51 + 32 * i, 208, 32); });
    homeRows.children.forEach((r, i) => { r.rect = () => box(1040, 200 + 40 * i, 360, 40); });
  };
  place();
  const win = (type: string, extra = {}) => { for (const fn of windowListeners[type] || []) fn({ buttons: 1, button: 0, preventDefault() {}, stopImmediatePropagation() {}, ...extra }); };
  return { context, state, ids, body, menu, list, fresh, homeBox, homeGlass, homeRows, homeEmpty, homeNew, homeRow, writes, notices, opens, fetches, calls, pickers, store, rows, row, place, win,
    homeNames: () => homeRows.children.map(r => r.dataset.project),
    homeNumbers: () => homeRows.children.map(r => r.querySelector(".homenum")!.textContent),
    get: code => vm.runInContext(code, context),
    open: () => ids.projpill.fire("click"),
    isOpen: () => body.classes.has("projopen"),
    names: () => rows().map(r => r.dataset.project),
    checked: () => rows().filter(r => r.classes.has("on")).map(r => r.dataset.project),
    suggestions: () => ids.tabbar.children.map(b => b.dataset.project),
    pill: () => ids.projname.textContent,
    doc: (type, e) => { for (const fn of docListeners[type] || []) fn(e); },
  } satisfies MacProjectPillFixtureCalls;
}

test("the pill names the open project, and its list holds every open project, the open one first and checked and the rest by newest message", () => {
  const f = fixture();
  assert.equal(f.pill(), "marlow");
  assert.equal(f.ids.projpill.hidden, false); assert.equal(f.ids.projpill.disabled, false);
  // marlow in the pill, then facilitator (a minute), moonbase (2 days), wayside (3 days), alder-workshop (10 days)
  assert.deepEqual(f.names(), ["marlow", "facilitator", "moonbase", "wayside", "alder-workshop"]);
  assert.deepEqual(f.checked(), ["marlow"]);
  // the board's saved order sets nothing
  assert.deepEqual(f.state.tabs.order, ["facilitator", "moonbase", "alder-workshop", "wayside", "marlow"]);
  // unread projects are heavier, as their tabs were
  assert.deepEqual(f.rows().filter(r => r.classes.has("unread")).map(r => r.dataset.project), ["marlow", "moonbase", "alder-workshop"]);
  // "Open a new folder" is the list's last row, after the projects
  assert.equal(f.menu.children.at(-1), f.fresh);
  assert.match(html, /<button id="projnew" class="projrow" type="button">[\s\S]*?<span class="pname">Open a new folder<\/span>(<\/span>)?<\/button>/);
  // a closed project is not in the list, the faint names or the keys' order
  f.state.tabs.closed = ["wayside"]; f.context.renderTabs(f.state);
  assert.deepEqual(f.names(), ["marlow", "facilitator", "moonbase", "alder-workshop"]);
});

test("while Home is open the pill names the project you came from, with the chevron on, and no row is checked", () => {
  const f = fixture({ homeOpen: true, activeProject: "wayside" });
  assert.deepEqual(f.checked(), []); assert.equal(f.pill(), "wayside");
  assert.equal(f.ids.projpill.hidden, false); assert.equal(f.ids.projpill.disabled, false);
  assert.equal(f.ids.projname.dataset.label, "wayside");
  assert.equal(f.ids.projpill.classes.has("athome"), true);
  assert.equal(f.ids.projchev.tabIndex, 0); assert.equal(f.ids.projchev.attributes["aria-hidden"], "false");
  assert.equal(f.ids.projpill.attributes["aria-haspopup"], "false", "the pill itself opens a project, the chevron opens the list");
  assert.match(f.ids.projpill.attributes["aria-label"], /^wayside, unread replies elsewhere, open project$/);
  // the name takes its bold as on a board: marlow holds an unread reply
  assert.equal(f.ids.projpill.classes.has("unread"), false);
  assert.equal(fixture({ homeOpen: true }).ids.projpill.classes.has("unread"), true);
  // off Home there is no chevron to reach and the whole pill opens the list
  const g = fixture({ activeProject: "wayside" });
  assert.equal(g.ids.projpill.classes.has("athome"), false);
  assert.equal(g.ids.projchev.tabIndex, -1); assert.equal(g.ids.projchev.attributes["aria-hidden"], "true");
  assert.equal(g.ids.projpill.attributes["aria-haspopup"], "true");
  assert.match(g.ids.projpill.attributes["aria-label"], /, choose a project$/);
  // a board with no project to name has no pill on Home either
  const h = fixture({ homeOpen: true, activeProject: "gone" });
  assert.equal(h.ids.projpill.hidden, true); assert.equal(h.ids.projpill.classes.has("athome"), false);
  // and a project's own window never grows a chevron
  assert.equal(fixture({ LOCKED: "wayside", activeProject: "wayside", homeOpen: true }).ids.projpill.classes.has("athome"), false);
});

test("on Home a click on the chevron opens the list, as on a project, with no row checked; the list shuts as before", () => {
  const f = fixture({ homeOpen: true, activeProject: "wayside" });
  f.ids.projchev.fire("click"); assert.equal(f.isOpen(), true);
  assert.equal(f.ids.projpill.attributes["aria-expanded"], "true"); assert.equal(f.ids.projchev.attributes["aria-expanded"], "true");
  // the project the pill names on Home stands first
  assert.deepEqual(f.names(), ["wayside", "facilitator", "marlow", "moonbase", "alder-workshop"]);
  assert.deepEqual(f.checked(), []);
  assert.equal(f.row("wayside")!.attributes["aria-current"], "false");
  assert.equal(f.context.homeOpen, true, "opening the list leaves Home up");
  // the same list sits under the pill's left edge
  assert.equal(f.menu.style.left, "48px"); assert.equal(f.menu.style.top, "45px");
  f.ids.projchev.fire("click"); assert.equal(f.isOpen(), false, "a second click shuts it");
  assert.equal(f.ids.projchev.attributes["aria-expanded"], "false");
  // the chevron's own drawing counts as the chevron
  f.ids.projchev.children[0].fire("click"); assert.equal(f.isOpen(), true);
  // Escape shuts it and the focus goes back to the pill
  f.win("keydown", { key: "Escape" }); assert.equal(f.isOpen(), false); assert.equal(dom.active, f.ids.projpill);
  // from the keyboard the chevron answers Enter and Space, and the first row takes the focus
  for (const key of ["Enter", " "]) {
    const e = f.ids.projchev.fire("keydown", { key }); assert.equal(e.defaultPrevented, true);
    assert.equal(f.isOpen(), true); assert.equal(dom.active, f.rows()[0]);
    f.ids.projchev.fire("click");
  }
  f.ids.projchev.fire("keydown", { key: "a" }); assert.equal(f.isOpen(), false);
  // a press outside shuts it, the pill and the chevron being inside
  f.ids.projchev.fire("click"); f.doc("pointerdown", { target: f.ids.projchev }); assert.equal(f.isOpen(), true);
  f.doc("pointerdown", { target: f.ids.chimebtn }); assert.equal(f.isOpen(), false);
});

test("on Home a click on the name opens that project, and the list shuts if it was open", () => {
  for (const hit of ["projname", "projpill"]) {
    const f = fixture({ homeOpen: true, activeProject: "wayside" });
    f.ids[hit].fire("click");
    assert.equal(f.context.homeOpen, false, hit); assert.equal(f.context.activeProject, "wayside");
    assert.equal(f.pill(), "wayside"); assert.deepEqual(f.checked(), ["wayside"]);
    assert.equal(f.isOpen(), false);
    assert.equal(f.ids.projpill.classes.has("athome"), false);
  }
  const g = fixture({ homeOpen: true, activeProject: "wayside" });
  g.ids.projchev.fire("click"); assert.equal(g.isOpen(), true);
  g.ids.projname.fire("click");
  assert.equal(g.isOpen(), false); assert.equal(g.context.homeOpen, false); assert.equal(g.pill(), "wayside");
  // off Home the whole pill is one button for the list, the name included
  const h = fixture({ activeProject: "wayside" });
  h.ids.projname.fire("click"); assert.equal(h.isOpen(), true); assert.equal(h.context.activeProject, "wayside");
  h.ids.projname.fire("click"); assert.equal(h.isOpen(), false);
  // pressed from the keyboard, the pill itself opens the project
  const k = fixture({ homeOpen: true, activeProject: "wayside" });
  k.ids.projpill.fire("click", { detail: 0 }); assert.equal(k.context.homeOpen, false);
});

test("on Home the project you came from is the pill's name, not a faint name; the faint names are the same on Home as on it", () => {
  for (const pid of ["facilitator", "moonbase", "alder-workshop", "wayside", "marlow"]) {
    const f = fixture({ activeProject: pid }), off = f.suggestions();
    assert.ok(!off.includes(pid));
    f.context.setHome(true);
    assert.equal(f.pill(), pid);
    assert.deepEqual(f.suggestions(), off, pid);
    assert.ok(!f.suggestions().includes(pid), pid + " is shown twice on Home");
    assert.ok(f.suggestions().length <= 4);
  }
  // the names follow the pill's list on Home as off it
  const g = fixture({ activeProject: "wayside" });
  assert.deepEqual(g.suggestions(), ["facilitator", "marlow", "moonbase", "alder-workshop"]);
  g.context.setHome(true); assert.deepEqual(g.suggestions(), ["facilitator", "marlow", "moonbase", "alder-workshop"]); assert.equal(g.pill(), "wayside");
  // a faint name on Home leaves it for that project, and the project came from takes its place by its newest message
  g.ids.tabbar.children[0].fire("pointerdown");
  assert.equal(g.context.homeOpen, false); assert.equal(g.pill(), "facilitator");
  assert.deepEqual(g.suggestions(), ["marlow", "moonbase", "wayside", "alder-workshop"]);
});

test("leaving Home by the name, a faint name, a list row or Command + 1 to 9 takes the chevron away and names the project", () => {
  const home: (over?: MacProjectPillOptions) => ReturnType<typeof fixture> = over => { const f = fixture({ homeOpen: true, activeProject: "wayside", ...over }); assert.equal(f.ids.projpill.classes.has("athome"), true); return f; };
  const gone: (f: ReturnType<typeof fixture>) => void = f => { assert.equal(f.context.homeOpen, false); assert.equal(f.ids.projpill.classes.has("athome"), false);
    assert.equal(f.ids.projchev.tabIndex, -1); assert.equal(f.ids.projchev.attributes["aria-hidden"], "true"); };
  // the name
  let f = home(); f.ids.projname.fire("click"); gone(f); assert.equal(f.pill(), "wayside");
  // a faint name
  f = home(); f.ids.tabbar.children[0].fire("pointerdown"); gone(f); assert.equal(f.pill(), "facilitator"); assert.deepEqual(f.checked(), ["facilitator"]);
  // a row of the list
  f = home(); f.ids.projchev.fire("click"); f.row("moonbase")!.fire("click");
  gone(f); assert.equal(f.pill(), "moonbase"); assert.equal(f.isOpen(), false);
  // the row of the project Home came from
  f = home(); f.ids.projchev.fire("click"); f.row("wayside")!.fire("click"); gone(f); assert.equal(f.pill(), "wayside");
  // Command + 1 to 9: the tab key's handler is setTab on the list's order, here Command + 3
  f = home(); f.context.setTab(f.context.rowsOf(f.state)[2]); gone(f); assert.equal(f.pill(), "marlow");
  // and the pill takes its bold again when that project holds a reply not yet read
  assert.equal(f.ids.projpill.classes.has("unread"), true);
  // arriving at Home brings it back
  f.context.setHome(true); assert.equal(f.ids.projpill.classes.has("athome"), true); assert.equal(f.pill(), "marlow");
});

test("the chevron is a small down arrow inside the pill after the name, faded in on Home and out off it, with a hit area of its own", () => {
  const pill = html.match(/<button id="projpill"[^>]*>([\s\S]*?)<\/button>/)![1];
  assert.deepEqual([...pill.matchAll(/<(\w+)/g)].map(m => m[1]), ["span", "span", "svg", "path"], "the pill carries more than its name and the chevron");
  assert.match(pill, /^<span id="projname"><\/span><span id="projchev" /, "the chevron stands after the name");
  assert.doesNotMatch(html, /id="projico"|#projico/, "the house is gone from the pill");
  const chev = pill.match(/<span id="projchev"[^>]*>(<svg[\s\S]*?<\/svg>)<\/span>/)![1];
  assert.match(chev, /width="12" height="12"/); assert.match(chev, /stroke="currentColor"/); assert.match(chev, /aria-hidden="true"/);
  assert.match(chev, /<path d="m6 9 6 6 6-6"\/>/, "a down chevron");
  // it takes no room and is invisible off Home, and eases to its size and full opacity on Home, both ways
  const off = rule(sheet, "body.focus #projchev"), on = rule(sheet, "body.focus #projpill.athome #projchev");
  assert.equal(decl(off, "width"), "0"); assert.equal(decl(off, "opacity"), "0"); assert.equal(decl(off, "pointer-events"), "none");
  assert.equal(decl(on, "width"), "12px"); assert.equal(decl(on, "opacity"), "1"); assert.equal(decl(on, "pointer-events"), "auto");
  assert.equal(decl(on, "margin-left"), "6px");
  assert.match(decl(off, "transition"), /opacity \.22s/); assert.match(decl(off, "transition"), /width \.22s/);
  assert.equal(decl(off, "color"), "var(--sub)");
  assert.equal(decl(rule(sheet, "body.focus #projchev:hover"), "color"), "var(--ink)");
  // the hit area reaches the pill's top, bottom and right edge (14px of padding) and no further left than the name's end
  const hit = rule(sheet, "body.focus #projchev::before");
  assert.equal(decl(hit, "top"), "0"); assert.equal(decl(hit, "bottom"), "0");
  assert.equal(decl(hit, "right"), "-14px"); assert.ok(parseFloat(decl(hit, "left")) >= -6);
  // the pill's own height, padding, corners and type are as they were, and nothing is purple or a new colour
  const p = rule(sheet, "body.focus #projpill");
  assert.equal(decl(p, "height"), "32px"); assert.equal(decl(p, "padding"), "0 14px");
  assert.equal(decl(p, "border-radius"), "16px"); assert.equal(decl(p, "font"), "400 14px/17px var(--sans)");
  assert.match(sheet, /body\.focus #projpill\{[^}]*display:flex; align-items:center/);
  assert.doesNotMatch(off + on + hit, /#[0-9a-f]{3,6}\b|rgb|--accent/i);
});

test("the round glass Home button is back at the bar's left as it was, pressed while Home is up, and the list has no Home row", () => {
  const house = '<button id="homeico" class="qn-glass" type="button" aria-label="Home" data-tip="Home (Cmd + 0)" aria-pressed="false"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5"/></svg></button>';
  const bar = html.slice(html.indexOf('<div class="bar">'), html.indexOf("<!-- the pill's list"));
  assert.ok(bar.includes('<span id="tabrow">\n  ' + house + '\n  <button id="projpill"'), "the Home button is the bar's first piece, before the pill");
  assert.doesNotMatch(html, /id="projhome"|id="homesep"|#projhome|#homesep/, "a Home row is left in the list");
  const list = html.slice(html.indexOf('<div id="projmenu"'), html.indexOf("</div>\n", html.indexOf('<button id="projnew"')) + 7);
  assert.deepEqual([...list.matchAll(/id="(\w+)"/g)].map(m => m[1]), ["projmenu", "projlist", "projsep", "projnew"]);
  // its look: the 32px glass circle, the sub ink and the full ink under a pointer, 11px of glass gap to the pill
  const c = rule(sheet, "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)");
  assert.equal(decl(c, "width"), "32px"); assert.equal(decl(c, "height"), "32px"); assert.equal(decl(c, "border-radius"), "50%");
  assert.equal(decl(c, "color"), "var(--sub)");
  assert.equal(decl(rule(sheet, "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn):hover"), "color"), "var(--ink)");
  assert.equal(parseFloat(decl(rule(sheet, "body.focus #tabrow"), "gap")), 11);
  // the press, and stays pressed while Home is up
  assert.match(sheet, /body\.focus :is\(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn, #projpill\)\.pressed\{transform:scale\(1\.06\)/);
  assert.match(sheet, /body\.focus\.home #homeico\{color:var\(--ink\); --qn-tint:\.95; --qn-edge:3\}/);
  assert.match(html, /for \(const btn of \["homeico", "projpill", "searchbtn", "chimebtn", "feedbackbtn", "phonebtn", "setbtn"\]/);
  assert.match(html, /document\.getElementById\("homeico"\)\.setAttribute\("aria-pressed", String\(homeOpen\)\)/);
  // Command + 0 clicks it, and a press on it opens Home
  assert.match(html, /if \(!homeOpen\) document\.getElementById\("homeico"\)\.click\(\)/);
  assert.match(html, /document\.getElementById\("homeico"\)\.addEventListener\("click", \(\) => \{ if \(!homeOpen\)\{ setHome\(true\); squidHome\(\); \} \}\)/);
});

test("a project's own window shows its name on a pill that opens nothing, and no faint names", () => {
  const f = fixture({ LOCKED: "wayside", activeProject: "wayside" });
  assert.equal(f.pill(), "wayside"); assert.equal(f.ids.projpill.disabled, true);
  assert.deepEqual(f.suggestions(), []); f.open(); assert.equal(f.isOpen(), false);
});

test("the faint names are the pill's list after the project the pill names, in its order, at most 4", () => {
  const f = fixture();
  // facilitator (a minute), moonbase (2 days), wayside (3 days), alder-workshop (10 days): unread or
  // not, and whichever project was left last, makes no difference
  assert.deepEqual(f.suggestions(), ["facilitator", "moonbase", "wayside", "alder-workshop"]);
  assert.deepEqual(f.suggestions(), f.names().slice(1));
  assert.deepEqual([...f.context.suggestedProjects(f.state, "marlow")], f.suggestions());
  // never the open project, and never a closed one
  f.context.setTab("moonbase");
  assert.deepEqual(f.suggestions(), ["facilitator", "marlow", "wayside", "alder-workshop"]);
  f.state.tabs.closed = ["wayside"]; f.context.renderTabs(f.state);
  assert.deepEqual(f.suggestions(), ["facilitator", "marlow", "alder-workshop"]);
  f.state.tabs.closed = [];
  // never more than 4, the newest first
  const now = Date.now() / 1000;
  for (const [i, pid] of ["p1", "p2", "p3", "p4", "p5"].entries())
    f.state.boxes.push({ id: pid + "c", project: pid, ball: "you", replies: 1, agentTs: now - 100 * (i + 1), ts: 0 });
  f.context.renderTabs(f.state);
  assert.deepEqual(f.suggestions(), ["facilitator", "p1", "p2", "p3"]);
});

test("the order counts the reader's messages and the agents' replies alike, unread or not; a card made and never written on counts nothing", () => {
  const now = Date.now() / 1000, day = 86400;
  const c = (id: string, project: string, replies: number, at: number) => ({ id, project: project, ball: "you", replies, agentTs: at, ts: 0 });
  const state: MacProjectPillState = { projects: [], tabs: { order: ["e", "d", "c", "b", "a"], closed: [] }, boxes: [
    c("a1", "a", 0, now - day), c("b1", "b", 1, now - 20 * day), c("b2", "b", 1, now - 21 * day),
    c("c1", "c", 1, now - 9 * day), c("d1", "d", 0, now - 2 * day), c("e1", "e", 0, 0) ] };
  const f = fixture({ state, activeProject: "a" });
  // d's reply 2 days ago, c's 9 days ago (unread), b's newest 20 days ago (two unread); e was never written on
  assert.deepEqual(f.names(), ["a", "d", "c", "b", "e"]);
  assert.deepEqual(f.suggestions(), ["d", "c", "b", "e"]);
  // reading c's reply moves nothing
  f.get("seenReplies.c1 = 1"); f.context.renderTabs(state);
  assert.deepEqual(f.suggestions(), ["d", "c", "b", "e"]);
  // the reader's own message, still waiting for its answer, counts as a reply does
  state.boxes.push({ id: "e2", project: "e", ball: "me", replies: 0, agentTs: 0, ts: now - 60, pending: 1 });
  f.context.renderTabs(state);
  assert.deepEqual(f.names(), ["a", "e", "d", "c", "b"]);
  // so does one an agent answered: the card's time is its newest message, the reader's or the agent's
  state.boxes.push({ id: "b3", project: "b", ball: "me", replies: 1, agentTs: now - 30 * day, ts: now - 30, pending: 1 });
  f.context.renderTabs(state);
  assert.deepEqual(f.names(), ["a", "b", "e", "d", "c"]);
  // a card only made just now, with no message on it, moves nothing
  state.boxes.push({ id: "c2", project: "c", ball: "me", replies: 0, agentTs: 0, ts: now, pending: 0 });
  f.context.renderTabs(state);
  assert.deepEqual(f.names(), ["a", "b", "e", "d", "c"]);
  // the list, home's list and the faint names stay one order
  assert.deepEqual(f.homeNames(), f.names()); assert.deepEqual(f.suggestions(), f.names().slice(1));
});

test("a press on a faint name switches to it: it moves into the pill and the project left takes its place by its newest message", () => {
  const f = fixture();
  assert.deepEqual(f.suggestions(), ["facilitator", "moonbase", "wayside", "alder-workshop"]);
  f.ids.tabbar.children[1].fire("pointerdown");
  assert.equal(f.context.activeProject, "moonbase"); assert.equal(f.pill(), "moonbase");
  assert.deepEqual(f.suggestions(), ["facilitator", "marlow", "wayside", "alder-workshop"]);
  assert.deepEqual(f.checked(), ["moonbase"]);
  assert.deepEqual(f.names(), ["moonbase", "facilitator", "marlow", "wayside", "alder-workshop"]);
  // and back again
  f.ids.tabbar.children[1].fire("pointerdown");
  assert.equal(f.pill(), "marlow"); assert.deepEqual(f.suggestions(), ["facilitator", "moonbase", "wayside", "alder-workshop"]);
});

test("a faint name switches when it is pressed, before any release: the click after the press, a right press and a control press switch nothing more", () => {
  const f = fixture();
  const moon = f.ids.tabbar.children[1];
  assert.equal(moon.dataset.project, "moonbase");
  moon.fire("pointerdown");   // the press alone
  assert.equal(f.context.activeProject, "moonbase", "the project is open before the button comes up");
  assert.equal(f.pill(), "moonbase");
  // the click the release makes (a real one carries detail 1) is the press answered: no second switch, whichever name stands under it
  const names = f.suggestions();
  for (const b of [moon, ...f.ids.tabbar.children]) b.fire("click", { detail: 1 });
  assert.equal(f.context.activeProject, "moonbase"); assert.deepEqual(f.suggestions(), names);
  // a key's click and one made by code carry no detail and still switch
  f.ids.tabbar.children[0].click();
  assert.equal(f.context.activeProject, names[0], "Enter or Space on a focused name switches");
  // a press with the right button, the middle one or the control key is not a choice (control-click opens the menu)
  const g = fixture();
  const first = g.ids.tabbar.children[0];
  first.fire("pointerdown", { button: 2 }); first.fire("pointerdown", { button: 1 }); first.fire("pointerdown", { ctrlKey: true });
  assert.equal(g.context.activeProject, "marlow");
  first.fire("pointerdown", { button: 0, ctrlKey: false });
  assert.equal(g.context.activeProject, first.dataset.project);
});

test("a project switch has no fade: no copy of the old board, no crossfade styles, and the faint names it draws stand at once", () => {
  const phone = readFileSync(path.join(root, "m.html"), "utf8");
  for (const [name, text] of [["index.html", html], ["m.html", phone], ["card-logic.js", logic]] as const)
    assert.doesNotMatch(text, /boardFade|boardGhost|boardghost|boardswap|paneFade|paneGhost|paneghost|paneswap|stillCopy|panefade|boardfadeout/, name + " still holds the switch's fade");
  assert.match(sheet, /body\.focus #tabbar \.psug\.cut\{animation:none\}/, "the names a switch draws take no fade");
  const f = fixture();
  assert.ok(f.ids.tabbar.children.length > 0);
  for (const b of f.ids.tabbar.children) assert.equal(b.classes.has("cut"), false, "the first draw fades in as before");
  f.ids.tabbar.children[1].fire("pointerdown");
  assert.ok(f.ids.tabbar.children.length > 0);
  for (const b of f.ids.tabbar.children) assert.equal(b.classes.has("cut"), true, "a switch draws the names at once");
  // a message that reorders the names without a switch fades them in as it did
  f.state.boxes.push({ id: "w2", project: "wayside", ball: "me", replies: 0, agentTs: 0, ts: Date.now() / 1000, pending: 1 });
  f.context.renderTabs(f.state);
  assert.equal(f.suggestions()[0], "wayside");
  for (const b of f.ids.tabbar.children) assert.equal(b.classes.has("cut"), false, "a reorder from a new message keeps its fade");
});

test("switching projects moves only the two projects involved; every other row and faint name keeps its place by its newest message", () => {
  const f = fixture();
  const now = Date.now() / 1000;
  for (const [i, pid] of ["p1", "p2", "p3"].entries())
    f.state.boxes.push({ id: pid + "c", project: pid, ball: "me", replies: 0, ts: now - 7200 * (i + 1), agentTs: 0, pending: 1 });
  for (const pid of ["p1", "p2", "p3"]) f.context.validActiveProjectIds.add(pid);
  f.context.renderTabs(f.state);
  const all = f.names();
  for (const a of all) for (const b of all) {
    if (a === b) continue;
    f.context.setTab(a); const onA = f.names(), namesA = f.suggestions();
    f.context.setTab(b); const onB = f.names(), namesB = f.suggestions();
    assert.equal(onA[0], a); assert.equal(onB[0], b);
    const others: (list: string[]) => string[] = list => list.filter(pid => pid !== a && pid !== b);
    assert.deepEqual(others(onA), others(onB), a + " and " + b);
    assert.deepEqual(namesA, onA.slice(1, 5)); assert.deepEqual(namesB, onB.slice(1, 5));
  }
});

test("the pill opens the list under itself and shuts it; Escape, a press outside and a choice shut it too", () => {
  const f = fixture();
  f.open(); assert.equal(f.isOpen(), true);
  assert.equal(f.ids.projpill.attributes["aria-expanded"], "true");
  assert.equal(f.menu.style.left, "48px"); assert.equal(f.menu.style.top, "45px");
  f.open(); assert.equal(f.isOpen(), false, "a second click shuts it");
  f.open(); let stopped = false;
  f.win("keydown", { key: "Escape", stopImmediatePropagation() { stopped = true; } });
  assert.equal(f.isOpen(), false); assert.equal(stopped, true, "Escape went on to the board");
  assert.equal(dom.active, f.ids.projpill, "the focus goes back to the pill");
  f.open(); f.doc("pointerdown", { target: f.row("wayside") }); assert.equal(f.isOpen(), true, "a press inside shut it");
  f.doc("pointerdown", { target: f.ids.chimebtn }); assert.equal(f.isOpen(), false);
  f.open(); f.row("wayside")!.fire("click");
  assert.equal(f.isOpen(), false); assert.equal(f.context.activeProject, "wayside");
  // opened by a key, the open project's row takes the focus, first in the list now; the arrows walk the rows
  f.ids.projpill.fire("click", { detail: 0 }); assert.equal(dom.active, f.row("wayside")); assert.equal(f.rows()[0], f.row("wayside"));
  f.win("keydown", { key: "ArrowDown" }); assert.equal(dom.active, f.row("facilitator"));
  f.win("keydown", { key: "ArrowUp" }); assert.equal(dom.active, f.row("wayside"));
  f.win("keydown", { key: "ArrowUp" }); assert.equal(dom.active, f.fresh);
});

test("the open project's own row lets go of the selected card, as a click on its tab did", () => {
  const f = fixture();
  f.open(); f.row("marlow")!.fire("click");
  assert.deepEqual(f.calls.filter(c => c === "unselect"), ["unselect"]); assert.equal(f.context.activeProject, "marlow");
});

test("resting on a row fades in its cross alone; the cross closes only that project, and the last one stays", () => {
  const f = fixture();
  f.open();
  f.row("wayside")!.children[1].fire("mouseover");
  assert.deepEqual(f.rows().filter(r => r.classes.has("hot")).map(r => r.dataset.project), ["wayside"]);
  f.row("moonbase")!.fire("mouseover");
  assert.deepEqual(f.rows().filter(r => r.classes.has("hot")).map(r => r.dataset.project), ["moonbase"], "never a column of crosses");
  f.menu.listeners.mouseleave[0]();
  assert.equal(f.rows().some(r => r.classes.has("hot")), false);
  // the cross is out of the row's flow and takes the row's press for itself
  const cross = f.row("wayside")!.querySelector(".projx")!;
  assert.equal(cross.attributes["aria-label"], "close project");
  assert.equal(cross.dataset.tip, "Close Project");
  assert.equal(cross.title, "", "the cross carries no browser tooltip");
  assert.equal(cross.fire("mousedown").type, "mousedown"); assert.equal(f.get("projCarry"), null, "the cross started a carry");
  cross.fire("click");
  assert.deepEqual(f.writes.at(-1)!.closed, ["wayside"]); assert.equal(f.context.activeProject, "marlow", "the cross switched project");
  assert.equal(f.isOpen(), true); assert.equal(f.row("wayside"), undefined);
  // closing the open project, first in the list, steps to the one after it, the newest of the rest
  f.row("marlow")!.querySelector(".projx")!.fire("click");
  assert.equal(f.context.activeProject, "facilitator");
  // the last project stays open, its cross pale
  f.context.closeTab("facilitator"); assert.equal(f.context.activeProject, "moonbase");
  f.context.closeTab("moonbase");
  const last = f.row("alder-workshop")!.querySelector(".projx")!;
  assert.equal(last.classes.has("off"), true); assert.equal(last.dataset.tip, "Stays Open");
  const before = f.writes.length; last.fire("click"); assert.equal(f.writes.length, before);
});

test("closing a project says so with an Undo that brings it back as it was, and the screen too", () => {
  const f = fixture();
  const before = f.names();
  f.context.closeTab("marlow");
  assert.equal(f.notices.length, 1);
  assert.equal(f.notices[0].text, "Project closed");
  assert.equal(typeof f.notices[0].undo, "function");
  assert.notEqual(f.context.activeProject, "marlow", "the open project was closed");
  assert.deepEqual(f.writes.at(-1)!.closed, ["marlow"]);
  f.notices[0].undo!();
  assert.deepEqual(f.writes.at(-1)!.closed, [], "undo wrote the closed list as it was");
  assert.equal(f.context.activeProject, "marlow", "undo put the project that was on screen back on screen");
  assert.equal(f.row("marlow") !== undefined || f.names().includes("marlow"), true);
  assert.deepEqual(f.names(), before);
  // a project that was not the open one comes back without taking the screen
  f.context.closeTab("wayside");
  f.notices.at(-1)!.undo!();
  assert.equal(f.context.activeProject, "marlow");
  assert.deepEqual(f.writes.at(-1)!.closed, []);
  // the last project stays: nothing is closed and nothing is said
  for (const pid of f.names().slice(1)) f.context.closeTab(pid);
  const said = f.notices.length;
  f.context.closeTab(f.names()[0]);
  assert.equal(f.notices.length, said, "the last project's close said something");
});

test("a row held and dragged along the list lifts where it stands and reorders nothing, and the release is not a choice", () => {
  const f = fixture();
  f.open();
  const held = f.row("facilitator")!;
  held.fire("mousedown", { clientX: 100, clientY: 90 });
  f.win("mousemove", { clientX: 100, clientY: 93 }); assert.equal(held.classes.has("lifted"), false, "under 5px is still a click");
  f.win("mousemove", { clientX: 100, clientY: 160 });
  assert.equal(held.classes.has("lifted"), true);
  assert.equal(f.rows().some(r => r.style.transform), false, "a row moved along the list");
  assert.equal(f.menu.classes.has("carrying"), false);
  // the click that follows the release comes before the page's next timer, as in a browser
  const later: (() => void)[] = []; f.context.setTimeout = (fn: () => void) => { later.push(fn); return 0; };
  f.win("mouseup", { clientX: 100, clientY: 160 }); held.fire("click");
  for (const fn of later.splice(0)) fn();
  assert.equal(held.classes.has("lifted"), false);
  assert.equal(f.writes.length, 0, "a carry wrote an order");
  assert.equal(f.context.activeProject, "marlow", "the release chose the carried project");
  assert.deepEqual(f.names(), ["marlow", "facilitator", "moonbase", "wayside", "alder-workshop"]);
  // Command + 1 to 9 follow the list's order
  assert.deepEqual([...f.context.rowsOf(f.state)], f.names());
  assert.doesNotMatch(html, /function moveRow\(|translateY\(" \+ dy/, "the reorder is still in the page");
});

test("a row dragged out of the list opens its project in a window of its own; back inside it goes back to its place", () => {
  const f = fixture();
  f.open();
  const held = f.row("wayside")!;
  held.fire("mousedown", { clientX: 100, clientY: 160 });
  f.win("mousemove", { clientX: 100, clientY: 170 });
  f.win("mousemove", { clientX: 320, clientY: 170 });
  assert.equal(held.classes.has("tearing"), true);
  f.win("mousemove", { clientX: 200, clientY: 170 }); assert.equal(held.classes.has("tearing"), false, "back over the list");
  f.win("mousemove", { clientX: 400, clientY: 300 });
  f.win("mouseup", { clientX: 400, clientY: 300, screenX: 900, screenY: 400 });
  assert.equal(f.opens.length, 1); assert.equal(f.opens[0][0], "/?project=wayside");
  assert.match(f.opens[0][2], /popup=yes,width=1100,height=850,left=700,top=380/);
  assert.equal(f.writes.length, 0); assert.equal(f.isOpen(), false); assert.equal(f.context.activeProject, "marlow");
  // let go outside the window (the next move has no button down): nothing opens
  const g = fixture(); g.open();
  g.row("wayside")!.fire("mousedown", { clientX: 100, clientY: 160 });
  g.win("mousemove", { clientX: 400, clientY: 300 }); g.win("mousemove", { clientX: 400, clientY: 300, buttons: 0 });
  assert.equal(g.opens.length, 0); assert.equal(g.get("projCarry"), null);
});

test("\"Open a new folder\" opens the board's folder picker and lands on the new project, from Home too", async () => {
  const f = fixture({ homeOpen: true });
  f.open(); f.fresh.fire("click");
  assert.equal(f.isOpen(), false);
  for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r));
  assert.equal(f.pickers.length, 1);
  assert.equal(f.pickers[0].kind, "panel");
  assert.equal(f.pickers[0].back, f.ids.projpill, "the focus goes back to the pill once the list has shut");
  assert.deepEqual(f.fetches.map(x => x.url), ["/project?name=garden"]);
  assert.equal(f.fetches[0].body, "/Users/me/garden");
  assert.doesNotMatch(html, /\/pickdir/);
  assert.equal(f.context.activeProject, "garden"); assert.equal(f.store.get("activeproj"), "garden");
  assert.equal(f.context.homeOpen, false);
});

// ---- the home page's list: the pill's list's rows in a glass box -------------
test("home's list holds the pill list's projects in its order and numbers, a carry reorders neither, and a new message reorders both", () => {
  const f = fixture({ homeOpen: true });
  assert.deepEqual(f.homeNames(), f.names());
  assert.deepEqual(f.homeNames(), ["marlow", "facilitator", "moonbase", "wayside", "alder-workshop"]);
  assert.deepEqual(f.homeNumbers(), ["1", "2", "3", "4", "5"]);
  assert.equal(f.homeBox.style["--pnum"], "1ch", "the number column is as wide as the longest number");
  // a number, a name and the cross: no path, no box
  const r = f.homeRow("wayside")!;
  assert.deepEqual(r.children.map(c => c.className), ["homenum", "homename", "projx"]);
  assert.equal(r.querySelector(".homename")!.textContent, "wayside");
  assert.equal(r.querySelector(".homenum")!.attributes["aria-hidden"], "true");
  // the unread names take the bold in both
  const unread: (rows: MacProjectPillElement[]) => string[] = rows => rows.filter(x => x.classes.has("unread")).map(x => x.dataset.project);
  assert.deepEqual(unread(f.homeRows.children), unread(f.rows()));
  assert.ok(unread(f.homeRows.children).length > 0);
  // held on home and carried two rows down: it lifts where it stands and nothing moves
  const held = f.homeRow("facilitator")!;
  held.fire("mousedown", { clientX: 1100, clientY: 260 });
  f.win("mousemove", { clientX: 1100, clientY: 263 }); assert.equal(held.classes.has("lifted"), false, "under 5px is still a click");
  f.win("mousemove", { clientX: 1100, clientY: 345 });
  assert.equal(held.classes.has("lifted"), true); assert.equal(f.homeGlass.classes.has("carrying"), false);
  assert.equal(f.homeRows.children.some(x => x.style.transform), false, "a row moved along the list");
  // the click that follows the release comes before the page's next timer, as in a browser
  const later: (() => void)[] = []; f.context.setTimeout = (fn: () => void) => { later.push(fn); return 0; };
  f.win("mouseup", { clientX: 1100, clientY: 345 }); held.fire("click");
  for (const fn of later.splice(0)) fn();
  assert.equal(f.writes.length, 0, "a carry wrote an order");
  assert.equal(f.context.homeOpen, true, "the release is not a choice");
  assert.deepEqual(f.homeNames(), ["marlow", "facilitator", "moonbase", "wayside", "alder-workshop"]);
  // a message that lands moves its project in both lists, renumbered, the pill's project still first
  f.state.boxes.push({ id: "a2", project: "alder-workshop", ball: "me", replies: 0, agentTs: 0, ts: Date.now() / 1000, pending: 1 });
  f.context.renderTabs(f.state);
  assert.deepEqual(f.homeNames(), ["marlow", "alder-workshop", "facilitator", "moonbase", "wayside"]);
  assert.deepEqual(f.names(), f.homeNames(), "the pill's list follows");
  assert.deepEqual(f.homeNumbers(), ["1", "2", "3", "4", "5"], "renumbered");
});

test("the cross on a home row closes that project in both lists, and a project that arrives joins both", () => {
  const f = fixture({ homeOpen: true });
  const cross = f.homeRow("wayside")!.querySelector(".projx")!;
  assert.equal(cross.attributes["aria-label"], "close project");
  cross.fire("mousedown"); assert.equal(f.get("projCarry"), null, "the cross started a carry");
  cross.fire("click");
  assert.deepEqual(f.writes.at(-1)!.closed, ["wayside"]);
  assert.equal(f.homeRow("wayside"), undefined); assert.equal(f.row("wayside"), undefined);
  assert.equal(f.context.homeOpen, true, "closing a project the pill does not name stays on home");
  // the last project's cross is pale on home too
  for (const pid of ["facilitator", "moonbase", "alder-workshop"]) f.context.closeTab(pid);
  assert.equal(f.homeRow("marlow")!.querySelector(".projx")!.classes.has("off"), true);
  // a new project joins both under the next number
  const g = fixture({ homeOpen: true });
  g.state.boxes.push({ id: "g1", project: "garden", bucket: "must", title: "g1", ball: "you", replies: 0, ts: 0, agentTs: 0 });
  g.state.tabs.order.push("garden"); g.context.validActiveProjectIds.add("garden");
  g.context.renderTabs(g.state);
  assert.deepEqual(g.homeNames(), g.names()); assert.equal(g.homeNames().at(-1), "garden");
  assert.equal(g.homeNumbers().at(-1), "6");
});

// closing the project the pill names from home's list used to leave home for
// the project beside it, a board nobody chose, and a blank one when that
// project had no cards. home stays up and the pill names the project stepped onto
test("the cross on home closes the project the pill names and home stays up, naming the project stepped onto", () => {
  const f = fixture({ homeOpen: true });   // marlow is open, the first in the list
  f.homeRow("marlow")!.querySelector(".projx")!.fire("click");
  assert.deepEqual(f.writes.at(-1)!.closed, ["marlow"]);
  assert.equal(f.context.homeOpen, true, "closing the open project from home left home");
  assert.equal(f.context.activeProject, "facilitator", "the one after it, the newest of the rest");
  assert.equal(f.pill(), "facilitator");
  assert.deepEqual(f.homeNames(), ["facilitator", "moonbase", "wayside", "alder-workshop"]);
  // from any project it is the newest of the rest
  const g = fixture({ homeOpen: true, activeProject: "alder-workshop" });
  g.homeRow("alder-workshop")!.querySelector(".projx")!.fire("click");
  assert.equal(g.context.homeOpen, true);
  assert.equal(g.context.activeProject, "facilitator");
  // closed in another window while home is up: the first project left, and home stays
  const w = fixture({ homeOpen: true });
  w.state.tabs.closed = ["marlow"]; w.context.renderTabs(w.state);
  assert.equal(w.context.homeOpen, true, "a close from another window left home");
  assert.equal(w.context.activeProject, "facilitator");
  // choosing a project from home still leaves home for its board
  w.homeRow("wayside")!.querySelector(".homename")!.fire("click");
  assert.equal(w.context.homeOpen, false); assert.equal(w.context.activeProject, "wayside");
});

test("a click on a home row opens its project, a row carried out opens its own window, and the folder row opens the picker", async () => {
  const f = fixture({ homeOpen: true });
  f.homeRow("wayside")!.querySelector(".homename")!.fire("click");
  assert.equal(f.context.activeProject, "wayside"); assert.equal(f.context.homeOpen, false, "home is left for the project");
  // carried out past the glass box's edge it fades, and let go there it opens in a window of its own
  const t = fixture({ homeOpen: true });
  const held = t.homeRow("moonbase")!;
  held.fire("mousedown", { clientX: 1100, clientY: 260 });
  t.win("mousemove", { clientX: 1100, clientY: 270 });
  t.win("mousemove", { clientX: 900, clientY: 270 });
  assert.equal(held.classes.has("tearing"), true);
  t.win("mouseup", { clientX: 900, clientY: 270, screenX: 900, screenY: 400 });
  assert.equal(t.opens.length, 1); assert.equal(t.opens[0][0], "/?project=moonbase");
  assert.equal(t.writes.length, 0); assert.equal(t.context.homeOpen, true);
  // "+ Open a new folder" on home: the board's folder picker, the focus going back to it
  const g = fixture({ homeOpen: true });
  g.homeNew.fire("click");
  for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r));
  assert.equal(g.pickers.length, 1); assert.equal(g.pickers[0].kind, "panel");
  assert.equal(g.pickers[0].back, g.homeNew, "the focus goes back to the folder row");
  assert.equal(g.context.activeProject, "garden"); assert.equal(g.context.homeOpen, false);
});

test("the house, the pill and the right-hand circles keep their places: no plus, no lens, no row of names", () => {
  const bar = html.slice(html.indexOf('<div class="bar">'), html.indexOf("<!-- the pill's list"));
  const order = ["homeico", "projpill", "tabbar", "searchbtn", "chimebtn", "feedbackbtn", "phonebtn", "setbtn"].map(id => bar.indexOf('id="' + id + '"'));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), "the bar's order changed");
  assert.doesNotMatch(html, /installbtn|beforeinstallprompt|Install app/, "the install button is gone for good");
  assert.doesNotMatch(html, /ptabplus|class="ptab"|"ptab"\)|tabKillMark|function placeSeat/);
  // nothing in the bar's new rules is the board's purple
  const css = html.slice(html.indexOf("/* ---- the bar's glass"), html.indexOf("/* ---- new-project tab"));
  assert.doesNotMatch(css, /--accent|#432BFF/i);
});

// ---- round 2 (20261010): the five notes ------------------------------
const sheet = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = readFileSync(path.join(root, "card-tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
// the last rule written for exactly this selector (the settings sheet says .sp-veil.open twice; the later one dims)
const rule = (text: string, selector: string) => {
  const at = text.lastIndexOf("\n  " + selector + "{") >= 0 ? text.lastIndexOf("\n  " + selector + "{") + 3 : text.lastIndexOf("\n" + selector + "{") + 1;
  assert.ok(at > 0, selector + " has no rule");
  return text.slice(at + selector.length + 1, text.indexOf("}", at)).replace(/\s+/g, " ").trim();
};
const decl = (block: string, property: string) => (block.match(new RegExp("(?:^|[;\\s])" + property + ":([^;]+)")) || [])[1]?.trim();

test("nothing below the bar clips its glass's shadows: only the root keeps the page from scrolling", () => {
  assert.match(sheet, /html\.focus\{overflow:hidden\}/);
  assert.match(html, /<html lang="en" class="focus">/, "the root does not carry focus from the first paint");
  assert.match(html, /<body class="focus">/);
  assert.doesNotMatch(sheet, /:has\(body\.focus\)/, "the root asks the whole page again on every write");
  assert.doesNotMatch(sheet, /body\.focus\s*(,[^{]*)?\{[^}]*overflow:\s*(hidden|clip)/, "the body clips the bar's shadows at its foot again");
  assert.doesNotMatch(sheet, /body\.focus \.bar\{[^}]*overflow/);
});

test("the pill is the name and the chevron, and the list's rows have no check mark", () => {
  const pill = html.match(/<button id="projpill"[^>]*>([\s\S]*?)<\/button>/)![1];
  assert.deepEqual([...pill.matchAll(/<(\w+)/g)].map(m => m[1]), ["span", "span", "svg", "path"], "the pill carries more than its name and the chevron");
  assert.match(pill, /^<span id="projname"><\/span>/);
  const list = html.slice(html.indexOf('<div id="projmenu"'), html.indexOf("</div>\n", html.indexOf('<div id="projsep"')) + 20);
  assert.doesNotMatch(list, /<svg/, "the list carries a mark");
  assert.doesNotMatch(html, /PROJ_CHECK|pcheck|class="pmark"|"pmark"/);
  // the open project's row still says so, to assistive tech only
  const f = fixture();
  assert.equal(f.row("marlow")!.attributes["aria-current"], "true");
  assert.deepEqual(f.row("marlow")!.children.map(c => [...c.classes][0]), ["pline", "projx"],
    "the open row holds more than its line and its cross");
  assert.deepEqual(f.row("marlow")!.children[0].children.map(c => [...c.classes][0]), ["pnum", "pname"],
    "the open row's line holds more than its number and its name");
});

test("project names are one step larger, 14px, in the pill, the faint names and the list alike", () => {
  for (const selector of ["body.focus #projpill", "body.focus #tabbar .psug", "#projmenu .projrow"])
    assert.equal(decl(rule(sheet, selector), "font"), "400 14px/17px var(--sans)", selector);
  // and the row stays 32px high
  assert.equal(decl(rule(sheet, "body.focus #projpill"), "height"), "32px");
  assert.equal(decl(rule(sheet, "body.focus #tabbar .psug"), "height"), "32px");
});

test("the open list dims the board exactly as the settings page does, and the dim fades away on close", () => {
  const shut = rule(sheet, "body.focus #projshade"), open = rule(sheet, "body.focus.projopen #projshade");
  const veil = rule(tokens, ".sp-veil"), veilOpen = rule(tokens, ".sp-veil.open");
  const strength = decl(veil, "--qn-veil");
  assert.equal(strength, "24%");
  // the same colour and strength, open and shut
  assert.equal(decl(open, "background-color"), decl(veilOpen, "background-color").replace("var(--qn-veil)", strength));
  assert.equal(decl(shut, "background-color"), decl(veil, "background-color"));
  // the same fade, in and out, and hidden from the pointer once it has faded out
  assert.equal(decl(shut, "transition"), decl(veil, "transition"));
  assert.equal(decl(open, "transition"), decl(veilOpen, "transition"));
  for (const [a, b] of [[shut, veil], [open, veilOpen]]) {
    assert.equal(decl(a, "visibility"), decl(b, "visibility")); assert.equal(decl(a, "pointer-events"), decl(b, "pointer-events"));
  }
  // over the whole window and the bar, under the list
  assert.equal(decl(shut, "position"), "fixed"); assert.equal(decl(shut, "inset"), "0");
  assert.equal(Number(decl(shut, "z-index")), Number(decl(rule(sheet, "body.focus #projmenu"), "z-index")) - 1);
  assert.ok(Number(decl(shut, "z-index")) > 10, "the bar is not under the dim");
  assert.ok(html.indexOf('<div id="projshade"></div>') < html.indexOf('<div id="projmenu"'));
  // a press on the dim shuts the list (the capture listener: a press outside the list and the pill)
  const f = fixture(); f.open();
  f.doc("pointerdown", { target: { nodeType: 1 } }); assert.equal(f.isOpen(), false);
});

test("the list's top edge is one line: it wears the bar's rim, not the glass's doubled top", () => {
  const head = "body.focus :is(.bar .qn-glass, #projmenu, #homeglass){";
  assert.ok(sheet.includes(head), "the bar, the list and home's box share one stack");
  const rim = sheet.slice(sheet.indexOf(head));
  const stack = rim.slice(0, rim.indexOf("}"));
  assert.doesNotMatch(stack, /inset 0 1px 0 rgba\(255,255,255/, "the white first row over the ring");
  assert.doesNotMatch(stack, /inset 0 2px 0 rgba\(0,0,0/, "the dark band a row inside the ring");
  assert.match(stack, /inset 0 0 0 1px var\(--qn-ring\)/);
  // and that rule outranks the glass's own (an id beats the class)
  assert.match(tokens, /\.qn-glass\{\s*border:none;[^}]*inset 0 2px 0 rgba\(0,0,0,\.045\)/);
});

test("home's projects stand in a rounded box of the board's glass with the update pop-up's rim, and the new tab keeps its white well", () => {
  // one piece of glass, the box; the rows and the folder row wear none of their own
  const markup = html.slice(html.indexOf('<nav id="homelist"'), html.indexOf("</nav>", html.indexOf('<nav id="homelist"')));
  assert.match(markup, /<div id="homeglass" class="qn-glass">\s*<div id="homerows"><\/div>\s*<p id="homeempty" hidden>No active projects just yet \.\.\.<\/p>\s*<\/div>/);
  assert.equal(markup.match(/qn-glass/g)!.length, 1, "only the box is glass");
  // the glass's own material (.qn-glass), with the one line rim and shadows the bar, the pill's list and the update pop-up wear
  const rim = rule(sheet, "body.focus :is(.bar .qn-glass, #projmenu, #homeglass)");
  assert.equal(decl(rim, "box-shadow"), decl(rule(tokens, ".up-box"), "box-shadow"));
  assert.match(tokens, /\.qn-glass\{\s*border:none;[^}]*backdrop-filter:blur\(var\(--qn-blur\)\) saturate\(var\(--qn-sat\)\)/);
  // well rounded, 32px at the reference window, with the rows cut at its corners
  const glass = rule(sheet, "#homeglass");
  assert.equal(decl(glass, "border-radius"), "var(--home-round)");
  assert.equal(decl(glass, "overflow"), "hidden");
  assert.equal(decl(rule(sheet, "body.focus.home #homelist"), "--home-round"), "calc(32px * var(--home-u, 1))");
  for (const selector of ["#homelistbox", "#homelist .homerow"]) {
    const r = rule(sheet, selector);
    assert.ok([undefined, "none"].includes(decl(r, "background")), selector + " has a fill");
    assert.ok([undefined, "none"].includes(decl(r, "border")), selector + " has an edge");
    assert.equal(decl(r, "box-shadow"), undefined, selector + " has a shadow");
  }
  assert.doesNotMatch(html, /getElementById\("(nppanel|npstart)"\)\?\.classList\.toggle\("qn-glass"/, "the new tab's picker takes no glass");
  // the white sunken well is the new tab's
  assert.match(sheet, /body:not\(\.home\) #nppanel\{background:#FFFFFF; border-radius:4px;\s*box-shadow:inset 0 1px 6px rgba\(60,45,20,\.14\), inset 0 0 0 1px rgba\(60,45,20,\.08\)\}/);
  assert.doesNotMatch(/\n  #nppanel\{([^}]*)\}/.exec(sheet)![1], /background|box-shadow|border-radius/);
});

test("home's box holds the projects or the words for none with the folder row under it, and the two stand as one block centred on the left part's content at every count", () => {
  // the glass box, then the folder row; inside the box the rows and the
  // words for none, and no heading or line anywhere
  const markup = html.slice(html.indexOf('<nav id="homelist"'), html.indexOf("</nav>", html.indexOf('<nav id="homelist"')));
  let at = 0;
  for (const piece of ['<div id="homelistbox">', '<div id="homeglass"', '<div id="homerows"></div>', '<p id="homeempty"', "</div>", '<button id="homenew"']) {
    const next = markup.indexOf(piece, at);
    assert.ok(next >= at, "in order: " + piece);
    at = next + piece.length;
  }
  assert.doesNotMatch(html, /homelistsep|id="homehead|#homehead|"homehead/, "no line and no heading");
  // the rows in the box's face and size
  assert.equal(decl(rule(sheet, "#homelistbox"), "font"), "400 var(--home-font)/calc(var(--home-font) * 17 / 14) var(--sans)");
  assert.equal(decl(rule(sheet, "#homelist .homerow"), "font"), "inherit");
  // the box is one height whatever the count, set by homeFit from the look, and
  // stands where homeFit puts its top; the rows fill the glass and scroll
  // inside it, with no cap
  const part = rule(sheet, "body.focus.home #homelist"), box = rule(sheet, "#homelistbox");
  const glass = rule(sheet, "#homeglass"), rows = rule(sheet, "#homerows");
  assert.equal(decl(part, "flex-direction"), "column");
  assert.equal(decl(part, "justify-content"), undefined, "homeFit places the block, the sheet does not centre it");
  assert.equal(decl(box, "flex"), "none");
  assert.equal(decl(box, "width"), "var(--home-box-w)");
  assert.equal(decl(box, "margin"), "var(--home-list-top, 0px) var(--home-box-right) 0 0");
  assert.equal(decl(glass, "flex"), "none");
  assert.equal(decl(glass, "height"), "var(--home-box-h)");
  assert.doesNotMatch(html, /--home-list-foot/, "the foot is not set: the block is placed by its top");
  assert.equal(decl(rows, "flex"), "1 1 auto");
  assert.equal(decl(rows, "overflow-y"), "auto");
  assert.equal(decl(rows, "max-height"), undefined, "the rows are not capped");
  assert.doesNotMatch(html, /HOME_ROWS_MAX|--home-room-max|--home-room-min/, "no cap and no floor on the rows");
  assert.equal(decl(rule(sheet, "#homelist .homerow"), "flex"), "none", "a row keeps its height");
  // the first number, the words for none and the folder row's plus start
  // --home-pad in from the box's left edge, the folder row with no room for a cross
  assert.match(decl(rows, "padding"), / var\(--home-pad\)$/);
  const empty = rule(sheet, "#homeempty");
  assert.equal(decl(empty, "position"), "absolute");
  assert.equal(decl(empty, "left"), "var(--home-pad)");
  assert.equal(decl(empty, "font"), "inherit");
  assert.equal(decl(empty, "color"), "color-mix(in srgb, var(--sub) 14%, transparent)", "the words for none are fainter than the names");
  // the folder row: its plus and words one line centred across the box, in the
  // folder row's own size, the plus and the gap following that size
  const folder = rule(sheet, "#homelist #homenew");
  assert.equal(decl(folder, "padding-left"), "0");
  assert.equal(decl(folder, "padding-right"), "0");
  assert.equal(decl(folder, "justify-content"), "center");
  assert.equal(decl(folder, "--home-font"), "var(--home-folder-font)");
  assert.equal(decl(folder, "font"), "400 var(--home-font)/calc(var(--home-font) * 17 / 14) var(--sans)");
  assert.equal(decl(rule(sheet, "#homelist #homenew .homenum"), "width"), "auto", "the plus is no wider than itself, so the line centres");
  // the sizes at the reference window, the same in the sheet's defaults and the
  // fit, each times --home-u as the charts' own sizes are: names 24, the folder
  // row 30, rows 21 apart, the box 375 wide and 526 tall
  assert.match(html, /font: 24, folder: 30, rows: 21 \/ 24, box: 375, boxH: 526, boxGap: 215, pad: 34 \/ 28,/);
  assert.equal(decl(part, "--home-font"), "calc(24px * var(--home-u, 1))");
  assert.equal(decl(part, "--home-folder-font"), "calc(30px * var(--home-u, 1))");
  assert.equal(decl(part, "--home-rows"), "calc(var(--home-font) * 21 / 24)");
  assert.equal(decl(part, "--home-box-w"), "calc(375px * var(--home-u, 1))");
  assert.equal(decl(part, "--home-box-h"), "calc(526px * var(--home-u, 1))");
  assert.equal(decl(part, "--home-box-right"), "calc(135px * var(--home-u, 1))");
  assert.equal(decl(part, "--home-pad"), "calc(var(--home-font) * 34 / 28)");
  // homeFit stands the block, the box's top to the folder row's ink foot,
  // centred on the middle of the logo's top (its mark or its word, whichever
  // stands higher) and the ink of the last "Last updated" line, moving it by
  // the difference of the middles from where it stands, its height unchanged
  const fit = between("function homeFit(){", "// fitted on the frame");
  assert.match(fit, /homeInk\(document\.getElementById\("homebrandname"\), t\)/);
  assert.match(fit, /homePair\.querySelectorAll\("\.tk-updated, \.lm-updated"\)\]\.map\(el => homeInk\(el, t\)\)\.filter\(Boolean\)\.pop\(\)/);
  assert.match(fit, /const logoAt = word \? \(mark\.height > 0 \? Math\.min\(word\.top, mark\.top\) : word\.top\) : shown\?\.top;/);
  assert.match(fit, /const lastAt = updated\?\.bottom \?\? shown\?\.bottom;/);
  assert.match(fit, /const standsAt = parseFloat\(getComputedStyle\(homeListBox\)\.marginTop\) \|\| 0;/);
  assert.match(fit, /homeSet\(homeListPart, "--home-list-top", Math\.max\(0, standsAt \+ \(logoAt \+ lastAt\) \/ 2 - \(box\.top \+ folder\.bottom\) \/ 2\)\)/);
  assert.match(fit, /homeSet\(homeListPart, "--home-box-w", boxW\)/);
  assert.match(fit, /homeSet\(homeListPart, "--home-box-h", L\.boxH \* k\)/);
  assert.match(fit, /homeSet\(homeListPart, "--home-folder-font", Math\.max\(L\.fontMin, L\.folder \* k\)\)/);
  // and stands the look's gap from where the left half's ink ends, not a fixed way in from the frame's edge, so the
  // two halves keep their proportion wherever the left half lands in a wider or taller window
  assert.match(fit, /if \(shown\) homeSet\(homeListPart, "--home-box-right", Math\.max\(0, list\.right - \(shown\.right \+ L\.boxGap \* k \+ boxW\)\)\)/);
  assert.match(fit, /shown = \{ top: top \+ dy, bottom: bottom \+ dy, right: right \+ dx \};/);
  assert.doesNotMatch(fit, /L\.boxRight|boxRight =/, "no fixed margin from the frame's right edge");
  assert.match(fit, /homeSet\(homeListPart, "--home-rows", font \* L\.rows\)/);
  // every length of the right half is the look's times k, how large the left half is drawn as a share of the look's
  // (u unless the part's room took from it), so the two halves keep one proportion on any screen, and the left half's
  // own sizes are the board's as before
  assert.match(fit, /const k = u \* t \/ t0;/);
  assert.doesNotMatch(fit, /L\.(box|boxH|folder|font) \* (u\b|frame|innerWidth|innerHeight)/);
  assert.match(fit, /const width = L\.chartW \* refW \* L\.scale \* u, chartH = L\.chartH \* refH \* L\.scale \* u;/, "the charts' size is untouched");
});

test("home's box keeps one width and its names one size whatever the names are, and a name too long for it fades at its end", () => {
  // the box, the names and the split come from the window alone
  const fit = between("function homeFit(){", "// fitted on the frame");
  assert.match(fit, /const split = L\.split;/);
  assert.match(fit, /const font = Math\.max\(L\.fontMin, L\.font \* k\), boxW = L\.box \* k;/);
  assert.match(html, /const HOME_LOOK = \{ split: 1 \/ 3, /);
  // nothing measures the names to widen the box, shrink the names or move the split
  assert.doesNotMatch(fit, /scrollWidth \+|widest|need|room\(\)|splitMax|L\.inner/, "no name moves the box");
  assert.doesNotMatch(html, /splitMax/);
  // a name wider than its room is cut there and fades, never in dots
  assert.match(fit, /name\.classList\.toggle\("cut", name\.scrollWidth > name\.clientWidth\)/);
  const name = rule(sheet, "#homelist .homename"), cut = rule(sheet, "#homelist .homename.cut");
  assert.equal(decl(name, "overflow"), "hidden");
  assert.equal(decl(name, "text-overflow"), "clip", "no dots");
  assert.equal(decl(name, "min-width"), "0", "a long name gives way inside its row");
  // its end fades one name's height long while its start is in view, and the
  // fade follows the slide: --lead at the start, --trail at the end
  assert.equal(decl(cut, "mask-image").replace(/\s+/g, " "), "linear-gradient(to right, transparent 0, #000 var(--lead, 0px), #000 calc(100% - var(--trail, var(--home-font))), transparent 100%)");
  assert.equal(decl(cut, "-webkit-mask-image"), decl(cut, "mask-image"));
});

test("a name too long for its box slides while the pointer rests on its row, and a name that fits never moves", () => {
  // the look: 40px a second at the reference window times u, after 0.4 seconds, holding 0.8 at each end
  assert.match(html, /slide: 40, slideWait: \.4, slideHold: \.8 \};/);
  const slide = between("const HOME_EASE", "const homeNameOf");
  assert.match(slide, /const ms = far \/ \(HOME_LOOK\.slide \* homeUnit \* \(1 - r\)\) \* 1000;/);
  assert.match(slide, /if \(!name\?\.classList\.contains\("cut"\)\) return;/, "only a cut name slides");
  assert.match(slide, /hold\(HOME_LOOK\.slideWait, run\)/);
  assert.match(slide, /homeSlideTo\(name, room, \(\) => hold\(HOME_LOOK\.slideHold, \(\) =>\s*homeSlideTo\(name, 0, \(\) => hold\(HOME_LOOK\.slideHold, run\)\)\)\)/);
  assert.match(html, /homeUnit = k;/, "the speed follows the size of the page as the sizes do");
  // the pointer's coming and going on a row start and end it; a press stops it
  for (const type of ["pointerover", "pointerout", "pointerdown"]) assert.match(html, new RegExp('homeRows\\.addEventListener\\("' + type + '"'));
  assert.match(slide, /name\.style\.removeProperty\("--lead"\);\s*name\.style\.removeProperty\("--trail"\)/, "back at rest the sheet's own fade stands");
  // the speed holds through the middle of a slide and climbs and falls over HOME_EASE at each end
  const done: (k: number) => number = k => { const r = .3; return k < r ? k * k / (2 * r * (1 - r)) : k > 1 - r ? 1 - (1 - k) ** 2 / (2 * r * (1 - r)) : (k - r / 2) / (1 - r); };
  assert.equal(done(0), 0); assert.ok(Math.abs(done(1) - 1) < 1e-12);
  assert.ok(Math.abs(done(.3) - (.3 / 2) / .7) < 1e-12, "the two pieces meet");
  assert.ok(Math.abs((done(.6) - done(.5)) / .1 - 1 / .7) < 1e-9, "a steady 1 / (1 - r) of the average speed through the middle");
  assert.match(slide, /const done = k < r \? k \* k \/ \(2 \* r \* \(1 - r\)\) : k > 1 - r \? 1 - \(1 - k\) \*\* 2 \/ \(2 \* r \* \(1 - r\)\) : \(k - r \/ 2\) \/ \(1 - r\);/);
});

test("home's box shows at every count from none up, says so when there is none, and the logo and charts never move with the count", () => {
  // nothing hides the box or moves the wide part for the count
  assert.doesNotMatch(html, /homefew|homeglide|HOME_LIST_FROM|homeFewSet/);
  assert.doesNotMatch(sheet, /#homeside\{[^}]*translate/, "the wide part stays where it stands");
  assert.equal(decl(rule(sheet, "body.focus.home #homeside"), "transition"), undefined);
  // the count, live: five open on home, then two, one, three and four
  const f = fixture({ homeOpen: true });
  const openOnly: (n: number) => void = n => {
    f.state.tabs.closed = f.state.tabs.order.filter(pid => pid !== "marlow").slice(n - 1);
    f.context.renderTabs(f.state);
    assert.equal(f.homeNames().length, n);
  };
  for (const n of [5, 2, 1, 3, 4]) {
    if (n !== 5) openOnly(n);
    assert.equal(f.homeEmpty.hidden, true, n + " open: no words for none");
    assert.ok(!f.homeBox.inert && !f.homeGlass.inert, n + " open: the box takes clicks and keys");
    assert.ok(!f.body.classes.has("homefew") && !f.body.classes.has("homeglide"), n + " open");
  }
  // a board with no project: the box stands and says so, and the first
  // project to arrive takes the words away
  const none = fixture({ homeOpen: true, state: { boxes: [], projects: [], tabs: { order: [], closed: [] } } });
  assert.deepEqual(none.homeNames(), []);
  assert.equal(none.homeEmpty.hidden, false, "none open: the box says so");
  assert.match(html, /<p id="homeempty" hidden>No active projects just yet \.\.\.<\/p>/);
  none.state.boxes.push({ id: "g1", project: "garden", bucket: "must", title: "g1", ball: "you", replies: 0, ts: 0, agentTs: 0 });
  none.state.tabs.order.push("garden"); none.context.validActiveProjectIds.add("garden");
  none.context.renderTabs(none.state);
  assert.deepEqual(none.homeNames(), ["garden"]);
  assert.equal(none.homeEmpty.hidden, true);
});

test("home's rows fade at the box's top and bottom edges under the ticket list's ramp, only where there is more to scroll", () => {
  // the very mask the ticket list's sections wear, fed the same two bands
  const rows = rule(sheet, "#homerows"), pane = rule(sheet, ".tikpane");
  assert.ok(decl(rows, "mask-image"), "the rows wear a mask");
  // the sections' mask also leaves the room for the last ticket's shade (--room-cut, set only on them), which the rows have
  // none of: with that room taken out the two are the same text
  const noRoom = (text: string) => text.replaceAll("calc(100% - var(--room-cut))", "100%").replace(/ - var\(--room-cut\)/g, "");
  assert.equal(decl(rows, "mask-image"), noRoom(decl(pane, "mask-image")));
  assert.equal(decl(rows, "-webkit-mask-image"), noRoom(decl(pane, "-webkit-mask-image")));
  assert.equal(decl(rows, "scroll-padding-block"), "calc(var(--home-font) * 1.6)", "a row scrolled into view stands clear of both ramps");
  assert.doesNotMatch(html, /more-up|more-down|--home-fade-top|--home-fade-bot/, "the old fade is gone");
  // the bands: how far the rows have scrolled and how far they still can,
  // capped at the ramp's depth, which homeFit sets at 1.6 names' height
  assert.match(between("function homeFit(){", "// fitted on the frame"), /homeFadeDepth = Math\.round\(font \* 1\.6\);/);
  const f = fixture({ homeOpen: true });
  assert.ok(f.homeRows.listeners.scroll?.length, "read on every scroll");
  f.get("homeFadeDepth = 45");
  const bands = (scrollTop: number, scrollHeight = 1700) => {
    Object.assign(f.homeRows, { scrollTop, scrollHeight, clientHeight: 600 });
    f.get("homeFades()");
    return [f.homeRows.style["--upband"], f.homeRows.style["--downband"]];
  };
  assert.deepEqual(bands(0), ["0px", "45px"], "at the top only the foot fades");
  assert.deepEqual(bands(20), ["20px", "45px"], "the head's band follows the scroll in");
  assert.deepEqual(bands(550), ["45px", "45px"], "in the middle both fade");
  assert.deepEqual(bands(1100), ["45px", "0px"], "at the end only the head fades");
  assert.deepEqual(bands(0, 600), ["0px", "0px"], "a list that fits wears no fade");
});

// ---- rounds 3 and 4 (20261010): spacing, numbers and weights ------------------
test("glass stands about 10px from glass, and every project name the same distance from the next", () => {
  const sug = rule(sheet, "body.focus #tabbar .psug"), bar = rule(sheet, "body.focus #tabbar");
  assert.equal(decl(sug, "padding"), "0 14px", "the faint names have the pill's room, the whole box clickable");
  assert.equal(decl(rule(sheet, "body.focus #projpill"), "padding"), "0 14px");
  assert.equal(decl(sug, "margin"), "0");
  assert.equal(decl(sug, "text-align"), "left", "a word centred in a wider box draws a wider gap");
  assert.equal(decl(sug, "border"), "none"); assert.equal(decl(sug, "background"), "none", "no glass on a faint name");
  const houseToPill = parseFloat(decl(rule(sheet, "body.focus #tabrow"), "gap"));
  assert.equal(houseToPill, 11, "house to pill");
  // house to pill: 11px of box, and the rings draw 0.4px outside their boxes, so about 10px drawn.
  // the first faint box starts where the pill's glass ends (the margin takes back #tabrow's gap) and the
  // faint boxes touch, so pill word to first word and word to word are both 14 + 14 = 28px of box, about
  // 30px drawn, a word's ink standing about 1px inside its box at each end
  assert.equal(parseFloat(decl(bar, "margin-left")), -houseToPill, "the bar takes back #tabrow's gap");
  assert.equal(parseFloat(decl(bar, "gap")), 0);
  // the faint names hold no room for a bold self (it drew as a gap after a regular word)
  const f = fixture();
  assert.ok(f.ids.tabbar.children.length > 0);
  for (const b of f.ids.tabbar.children) assert.equal(b.children[0].dataset.label, undefined);
});

test("each row has its number in the monospace face and a greyer ink, as tall as the names, and the plus stands in the same column", () => {
  const f = fixture(), numOf: (r: MacProjectPillElement) => MacProjectPillElement | null = r => r.querySelector(".pnum");
  assert.deepEqual(f.rows().map(r => numOf(r)!.textContent), ["1", "2", "3", "4", "5"]);
  assert.ok(f.rows().every(r => numOf(r)!.attributes["aria-hidden"] === "true"));
  assert.equal(f.menu.style["--pnum"], "1ch", "the column is as wide as the longest number");
  const num = rule(sheet, "#projmenu .pnum");
  // Plex Mono's figures are 9.94px tall at 14px, Plex Sans's tall letters 10.36px: the figures are set at
  // 14 x 10.36 / 9.94 = 14.6px, on the names' 17px line, so they stand as tall as the names
  assert.equal(decl(num, "font"), "400 14.6px/17px var(--mono)");
  assert.ok(Math.abs(14 * 10.359 / 9.938 - 14.6) < .05);
  // the number and the name share one baseline, and the row centres that line
  const line = rule(sheet, "#projmenu .pline");
  assert.equal(decl(line, "display"), "flex"); assert.equal(decl(line, "align-items"), "baseline");
  assert.equal(decl(num, "color"), "var(--sub)", "the numbers are not greyer than the names");
  assert.equal(decl(num, "width"), "var(--pnum, 1ch)"); assert.equal(decl(num, "text-align"), "right");
  assert.equal(decl(rule(sheet, "#projmenu .projrow"), "color"), "var(--ink)");
  // "Open a new folder" carries the monospace plus in that column
  assert.match(html, /<button id="projnew" class="projrow" type="button"><span class="pline"><span class="pnum" aria-hidden="true">\+<\/span><span class="pname">Open a new folder<\/span><\/span><\/button>/);
  // a new message renumbers: the numbers follow the list, as Command + 1 to 9 do
  const now = Date.now() / 1000;
  f.state.boxes.push({ id: "w2", project: "wayside", ball: "you", replies: 1, agentTs: now, ts: now });
  f.context.renderTabs(f.state);
  assert.deepEqual(f.rows().map(r => [numOf(r)!.textContent, r.dataset.project]),
    [["1", "marlow"], ["2", "wayside"], ["3", "facilitator"], ["4", "moonbase"], ["5", "alder-workshop"]]);
  // ten projects make the column two digits wide
  for (let i = 0; i < 6; i++) { f.state.boxes.push({ id: "x" + i, project: "extra" + i, ball: "you", replies: 0, ts: now, agentTs: 0 }); }
  f.context.renderTabs(f.state);
  assert.equal(f.rows().length, 11); assert.equal(numOf(f.rows()[10])!.textContent, "11"); assert.equal(f.menu.style["--pnum"], "2ch");
});

test("unread names are Plex's 600 and the rest its 400, in the pill, the faint names and the list, and the fonts come from the board", () => {
  assert.match(html, /<link href="\/fonts\/board\.css" rel="stylesheet">/, "the page does not load the board's own font stylesheet");
  assert.match(html, /<link href="\/fonts\/inter\.css" rel="stylesheet">/);
  assert.doesNotMatch(html, /<link[^>]*fonts\.googleapis\.com/, "the page still links Google Fonts");
  assert.equal(decl(rule(sheet, "body.focus #projpill.unread #projname"), "font-weight"), "600");
  assert.equal(decl(rule(sheet, "body.focus #tabbar .psug.unread .plabel"), "font-weight"), "600");
  assert.equal(decl(rule(sheet, "#projmenu .projrow.unread .pname"), "font-weight"), "600");
  assert.doesNotMatch(sheet.slice(sheet.indexOf("body.focus #projpill{"), sheet.indexOf("#projsep{")), /font-weight:700/, "a project name is still 700");
  // the pill's name holds room for its bold self, so a reply landing never moves the pill or the names after it
  assert.equal(decl(rule(sheet, "body.focus #projname[data-label]::after"), "font-weight"), "600");
  // the pill takes the bold for its own project's unread replies, and holds its label for the bold width
  const f = fixture();
  assert.equal(f.ids.projpill.classes.has("unread"), true, "marlow holds an unread reply");
  assert.equal(f.ids.projname.dataset.label, "marlow");
  f.ids.tabbar.children[1].fire("pointerdown");   // to moonbase, which is unread too
  assert.equal(f.ids.projpill.classes.has("unread"), true);
  f.context.setTab("facilitator"); f.context.renderTabs(f.state);
  assert.equal(f.ids.projpill.classes.has("unread"), false, "facilitator has nothing unread");
  assert.equal(f.ids.projname.dataset.label, "facilitator");
});

// ---- round 5 (20261010): the right-hand pair ------------------------------------
test("the search bar, the speaker, the bug and the squid stand the house's gap to the pill apart, and the squid the house's inset from its edge", () => {
  const houseToPill = parseFloat(decl(rule(sheet, "body.focus #tabrow"), "gap"));
  const barGap = parseFloat(decl(rule(sheet, "body.focus .bar"), "gap"));
  const squid = parseFloat(decl(rule(sheet, "body.focus .bar :is(#searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)"), "margin-left"));
  assert.equal(barGap + squid, houseToPill, "search bar to speaker to bug to squid is not house to pill");
  assert.equal(houseToPill, 11);
  // the bar is inset the same on both sides and has no side padding, so the squid is as far from the right
  // edge as the house is from the left
  assert.match(sheet, /body\.focus \.bar\{\s*margin:var\(--app-inset\) var\(--app-inset\) 0;/);
  assert.equal(decl(rule(sheet, "body.focus .bar"), "padding"), "1px 0 6px");
  // the squid is the bar's last piece, and the search bar, just before the speaker, starts the right end's
  // run; the date line's room before it takes all the room the bar has over, so the run stands at the end
  const bar = html.slice(html.indexOf('<div class="bar">'), html.indexOf("<!-- the pill's list"));
  assert.ok(bar.lastIndexOf('id="setbtn"') > bar.lastIndexOf('id="chimebtn"'));
  assert.ok(bar.lastIndexOf('id="chimebtn"') > bar.lastIndexOf('id="searchbtn"'));
  assert.equal(decl(rule(sheet, "body.focus #datebar"), "flex"), "1 1 0");
});

// ---- the onboarding's sample project ---------------------------------------------
// a board holding the sample project the onboarding made (sample on its record):
// it has an unread reply, a folder, the newest message and a place in the board's
// saved order, and still no list names it
function sampleBoard({ mark = true, others = ["orchard", "quarry", "rookery"] } = {}) {
  const now = Date.now() / 1000;
  const card = (id: string, project: string, extra = {}) => ({ id, project: project, bucket: "must", title: id, ball: "you", replies: 0, ts: now - 60, agentTs: 0, ...extra });
  const lane: (pid: string) => MacProjectPillLane = pid => ({ id: pid, name: pid, dir: "/Users/me/" + pid, ...(mark && pid === "facilitator-sample" ? { sample: true } : {}) });
  const all = ["facilitator-sample", ...others];
  return {
    boxes: [card("s1", "facilitator-sample", { replies: 1, agentTs: now - 30 }), ...others.map((pid, i) => card("o" + i, pid))],
    projects: all.map(lane), pwds: Object.fromEntries(all.map(pid => [pid, "/Users/me/" + pid])),
    tabs: { order: all, closed: [] },
  };
}

test("the onboarding's sample project is in no list: not the pill's, Home's or the faint names, and its reply bolds nothing", () => {
  for (const homeOpen of [false, true]) {
    const f = fixture({ state: sampleBoard(), activeProject: "orchard", homeOpen });
    assert.deepEqual(f.names(), ["orchard", "quarry", "rookery"]);
    assert.deepEqual(f.homeNames(), ["orchard", "quarry", "rookery"]);
    assert.deepEqual(f.homeNumbers(), ["1", "2", "3"], "the sample still takes a number");
    assert.deepEqual(f.suggestions(), ["quarry", "rookery"]);
    assert.equal(f.pill(), "orchard");
    assert.doesNotMatch(f.ids.projpill.attributes["aria-label"], /unread replies elsewhere/, "the sample's reply counted");
    assert.equal(f.body.classes.has("homefew"), false, "three projects and the sample are not four");
  }
  // one project beside the sample is the last one open, its cross pale
  const one = fixture({ state: sampleBoard({ others: ["orchard"] }), activeProject: "orchard" });
  assert.deepEqual(one.names(), ["orchard"]);
  assert.equal(one.row("orchard")!.querySelector(".projx")!.dataset.tip, "Stays Open");
  // the same board without the mark lists it as any project, by its newest message
  const plain = fixture({ state: sampleBoard({ mark: false }), activeProject: "orchard" });
  assert.deepEqual(plain.names(), ["orchard", "facilitator-sample", "quarry", "rookery"]);
  assert.deepEqual(plain.homeNames(), ["orchard", "facilitator-sample", "quarry", "rookery"]);
  assert.equal(plain.suggestions()[0], "facilitator-sample");
});

test("a board whose saved project was the sample opens on Home once, and a board without the sample as it did", () => {
  for (const [left, home] of [[true, true], [false, false]]) {
    const f = fixture({ state: sampleBoard(), activeProject: "orchard" });
    f.context.homeChecked = false; f.context.sampleLeft = left;
    f.context.renderTabs(f.state);
    assert.equal(f.context.homeOpen, home);
    f.context.homeOpen = false; f.context.renderTabs(f.state);
    assert.equal(f.context.homeOpen, false, "home was put up again on a later paint");
  }
});
