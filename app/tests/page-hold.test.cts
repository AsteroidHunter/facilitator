// The page held behind a cover that stands (coverHold in card-logic.js). A white screen that says the
// board is away, or that an update runs, is a promise that nothing done to the page just then counts:
// once it has fully faded in, and until it starts to fade out, no key, paste, press, click, touch,
// swipe or wheel and no word an input method puts into a box reaches the page, and what stood in the
// reply box stands there still. Until it has fully faded in the page works as it always did.
//
// card-logic.js is run whole in a vm, with a small fake window and document whose dispatch keeps the
// listeners' order (capture first, then the target's, then bubbling up), and honours
// stopImmediatePropagation, stopPropagation and preventDefault (a passive listener's cancel counts
// for nothing). The cover's fade in is a transition the test settles by hand: its `finished` promise
// resolves when the test says the white has fully faded in, and rejects when the test cuts it short.
// The restart cover and the Mac's update progress view are the real ones, made by card-logic.js.
// No browser and no server, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const settle = () => new Promise(done => setImmediate(done));

// ---- the page's events and the way they travel ------------------------------------------------

interface HoldEvent {
  type: string; target: HoldNode | null; cancelable: boolean; bubbles: boolean; isTrusted: boolean;
  defaultPrevented: boolean; stopped: boolean; immediate: boolean; inPassive: boolean; passiveCancels: number;
  key?: string; metaKey?: boolean; inputType?: string; dataTransfer?: { dropEffect: string };
  preventDefault(): void; stopPropagation(): void; stopImmediatePropagation(): void;
}
type HoldFn = (e: HoldEvent) => void;
interface HoldListener { fn: HoldFn; capture: boolean; passive: boolean }
type HoldInit = Partial<Pick<HoldEvent, "cancelable" | "bubbles" | "isTrusted" | "key" | "metaKey" | "inputType" | "dataTransfer">>;

class FakeEvent implements HoldEvent {
  type: string; target: HoldNode | null = null; cancelable = true; bubbles = true; isTrusted = false;
  defaultPrevented = false; stopped = false; immediate = false; inPassive = false; passiveCancels = 0;
  key?: string; metaKey?: boolean; inputType?: string; dataTransfer?: { dropEffect: string };
  constructor(type: string, init: HoldInit = {}){ this.type = type; Object.assign(this, init); }
  preventDefault(){
    if (this.inPassive){ this.passiveCancels++; return; }
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation(){ this.stopped = true; }
  stopImmediatePropagation(){ this.stopped = true; this.immediate = true; }
}

// everything an event can be sent to: its listeners, and the thing above it in the path
class HoldNode {
  name: string; parent: HoldNode | null = null; world: HoldWorld;
  listeners = new Map<string, HoldListener[]>();
  constructor(name: string, world: HoldWorld){ this.name = name; this.world = world; }
  addEventListener(type: string, fn: HoldFn, opts?: boolean | { capture?: boolean; passive?: boolean; once?: boolean }){
    const capture = opts === true || (typeof opts === "object" && !!opts.capture);
    const passive = typeof opts === "object" && !!opts.passive;
    const list = this.listeners.get(type) ?? [];
    list.push({ fn, capture, passive });
    this.listeners.set(type, list);
    if ((this.name === "window" || this.name === "document") && this.world.loading) this.world.loadLog.push(this.name + ":" + type);
  }
  removeEventListener(type: string, fn: HoldFn){
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter(l => l.fn !== fn));
  }
  dispatchEvent(e: HoldEvent){ this.world.fire(this, e); return !e.defaultPrevented; }
}

// an element: enough of one for restartCover, updateView and the hold to be made out of
class HoldEl extends HoldNode {
  tag: string; tagName: string; kids: HoldEl[] = []; attrs: Record<string, string> = {}; dataset: Record<string, string> = {};
  style: Record<string, string> = {}; hidden = false; isConnected = true; ownText = ""; classes = new Set<string>();
  ops: string[] = []; animations: HoldTransition[] = []; frameDoc: HoldFrameDoc | null = null;
  classList = {
    add: (...names: string[]) => { for (const n of names){ this.classes.add(n); this.ops.push("add " + n); } },
    remove: (...names: string[]) => { for (const n of names){ this.classes.delete(n); this.ops.push("remove " + n); } },
    contains: (n: string) => this.classes.has(n),
    toggle: (n: string, want?: boolean) => { if (want ?? !this.classes.has(n)) this.classList.add(n); else this.classList.remove(n); },
  };
  constructor(tag: string, world: HoldWorld){ super(tag, world); this.tag = tag; this.tagName = tag.toUpperCase(); }
  get id(){ return this.attrs.id ?? ""; }
  set id(v: string){ this.attrs.id = v; }
  get className(){ return [...this.classes].join(" "); }
  set className(v: string){ this.classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get tabIndex(){ return this.attrs.tabindex === undefined ? -1 : Number(this.attrs.tabindex); }
  set tabIndex(v: number){ this.attrs.tabindex = String(v); }
  get textContent(){ return this.ownText; }
  set textContent(v: string){ this.ownText = String(v); }
  get contentDocument(){ return this.frameDoc; }
  setAttribute(k: string, v: unknown){ this.attrs[k] = String(v); }
  getAttribute(k: string){ return this.attrs[k] ?? null; }
  removeAttribute(k: string){ delete this.attrs[k]; }
  hasAttribute(k: string){ return k in this.attrs; }
  insertBefore(kid: HoldEl, before: HoldEl | null){
    if (kid.parent) (kid.parent as HoldEl).kids.splice((kid.parent as HoldEl).kids.indexOf(kid), 1);
    const at = before ? this.kids.indexOf(before) : -1;
    this.kids.splice(at < 0 ? this.kids.length : at, 0, kid);
    kid.parent = this;
  }
  appendChild(kid: HoldEl){ this.insertBefore(kid, null); return kid; }
  append(...kids: HoldEl[]){ for (const k of kids) this.insertBefore(k, null); }
  prepend(kid: HoldEl){ this.insertBefore(kid, this.kids[0] ?? null); }
  replaceChildren(...kids: HoldEl[]){ for (const k of this.kids) k.parent = null; this.kids = []; for (const k of kids) this.insertBefore(k, null); }
  contains(node: unknown): boolean { return node === this || this.kids.some(k => k.contains(node)); }
  focus(){ this.world.document.activeElement = this; }
  blur(){ if (this.world.document.activeElement === this) this.world.document.activeElement = null; }
  click(){ this.world.send(this, "click"); }
  // the transitions the element has running, as the browser would hand them
  getAnimations(){ return this.animations; }
}

// a box's words and selection, as a textarea keeps them
class HoldBox extends HoldEl {
  value = ""; selectionStart = 0; selectionEnd = 0; selectionDirection: "forward" | "backward" | "none" = "none";
  selections: number[][] = [];
  setSelectionRange(a: number, b: number, dir?: "forward" | "backward" | "none"){
    this.selectionStart = a; this.selectionEnd = b; this.selectionDirection = dir ?? "none"; this.selections.push([a, b]);
  }
  // what the browser's own typing does with words: they go in at the selection
  typeIn(text: string){
    this.value = this.value.slice(0, this.selectionStart) + text + this.value.slice(this.selectionEnd);
    this.selectionStart = this.selectionEnd = this.selectionStart + text.length;
  }
}

interface HoldTransition { transitionProperty: string; playState: string; finished: Promise<unknown> }
interface HoldFade { list: HoldTransition[]; finish(): void; cancel(): void }
// a CSS transition on the element, as getAnimations gives it: finished resolves at its end and rejects if it is cut short
function fade(props: string[] = ["opacity"]): HoldFade{
  const list: HoldTransition[] = [], ends: { done: () => void; cut: () => void }[] = [];
  for (const transitionProperty of props){
    let done!: () => void, cut!: () => void;
    const finished = new Promise<unknown>((resolve, reject) => { done = () => resolve(null); cut = () => reject(new Error("AbortError")); });
    finished.catch(() => {});
    const t: HoldTransition = { transitionProperty, playState: "running", finished };
    list.push(t);
    ends.push({ done: () => { t.playState = "finished"; done(); }, cut });
  }
  return { list, finish: () => { for (const e of ends) e.done(); }, cancel: () => { for (const e of ends) e.cut(); } };
}

interface HoldFrameDoc { activeElement: HoldBox | null; body: HoldEl }

// the world card-logic.js runs in: a window above a document above a body, and the clock's timers
class HoldWorld {
  loading = false; loadLog: string[] = []; now = 1_000_000; nextTimer = 1;
  timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  window: HoldNode; document: HoldNode & { activeElement: HoldEl | null; body: HoldEl; hidden: boolean; createElement(tag: string): HoldEl; getElementById(id: string): HoldEl | null };
  constructor(){
    this.window = new HoldNode("window", this);
    const doc = new HoldNode("document", this) as HoldWorld["document"];
    const body = new HoldEl("body", this);
    doc.activeElement = null; doc.body = body; doc.hidden = false;
    doc.createElement = tag => new HoldEl(tag, this);
    doc.getElementById = id => {
      const walk = (el: HoldEl): HoldEl | null => (el.id === id ? el : el.kids.map(walk).find(Boolean) ?? null);
      return walk(body);
    };
    body.parent = doc; doc.parent = this.window;
    this.document = doc;
  }
  fire(target: HoldNode, e: HoldEvent){
    e.target = target as HoldEl;
    const path: HoldNode[] = [];
    for (let t: HoldNode | null = target; t; t = t.parent) path.push(t);
    const call = (node: HoldNode, capture: boolean) => {
      for (const l of [...(node.listeners.get(e.type) ?? [])]){
        if (l.capture !== capture) continue;
        e.inPassive = l.passive;
        try { l.fn.call(node, e); } finally { e.inPassive = false; }
        if (e.immediate) return;
      }
    };
    for (let i = path.length - 1; i > 0 && !e.stopped; i--) call(path[i], true);
    if (!e.stopped) call(path[0], true);
    if (!e.stopped && !e.immediate) call(path[0], false);
    for (let i = 1; i < path.length && !e.stopped && e.bubbles; i++) call(path[i], false);
  }
  send(target: HoldNode, type: string, init: HoldInit = {}){
    const e = new FakeEvent(type, init);
    this.fire(target, e);
    return e;
  }
  // timers and the clock, turned by hand
  setTimeout = (fn: () => void, ms = 0) => { const id = this.nextTimer++; this.timers.set(id, { at: this.now + Math.max(0, ms), fn }); return id; };
  clearTimeout = (id?: number) => { if (id != null) this.timers.delete(id); };
  advance(ms: number){
    const end = this.now + ms;
    for (;;){
      let due: [number, { at: number; fn: () => void }] | null = null;
      for (const entry of this.timers) if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
      if (!due) break;
      this.timers.delete(due[0]);
      this.now = due[1].at;
      due[1].fn();
    }
    this.now = end;
  }
}

interface HoldApi {
  page(o: { box?: () => HoldBox | null; quiet?: () => void }): void;
  on(who: string, cover: HoldEl | null): void;
  off(who: string): void;
  own<T>(fn: () => T): T;
  held(): boolean;
}
interface HoldCover {
  away(): void; answered(run: string | null | undefined): void; reloading(): boolean; root: HoldEl;
}
interface HoldUpdateView { see(update: object | null, held: boolean): void; mode(): string; root: HoldEl }

// card-logic.js loaded into a world, and the page's own listeners (added after it, as a page's are)
// that count what reaches them
function load(){
  const world = new HoldWorld();
  const Clock = class extends Date { static override now(){ return world.now; } };
  const told = { count: 0, fields: new Map<HoldBox, { changed(): void }>() };
  const compose = {
    fieldOf: (ta: HoldBox) => told.fields.get(ta) ?? null,
    focused: (ta: HoldBox) => world.document.activeElement === ta,
  };
  const context = vm.createContext({
    console, window: world.window, document: world.document, navigator: { onLine: true },
    Event: class extends FakeEvent { constructor(type: string, init: HoldInit = {}){ super(type, init); } },
    ComposeFormat: compose, AbortController, Promise,
    Date: Clock, setTimeout: world.setTimeout, clearTimeout: world.clearTimeout, setInterval: () => 0, clearInterval(){},
  });
  world.loading = true;
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  world.loading = false;
  const hold = vm.runInContext("coverHold", context) as HoldApi;
  const heard: string[] = [];
  const types = ["keydown", "keypress", "keyup", "beforeinput", "input", "paste", "cut", "drop", "dragenter", "dragover", "pointerdown",
    "pointermove", "pointerup", "pointercancel", "mousedown", "mousemove", "mouseup", "click", "dblclick", "auxclick", "contextmenu",
    "touchstart", "touchmove", "touchend", "touchcancel", "wheel"];
  // the page's own listeners, added after card-logic.js has loaded: on the window and the document, on the capture pass
  // and the bubbling one, as the page's are
  for (const type of types){
    world.window.addEventListener(type, e => heard.push("window capture " + e.type), true);
    world.document.addEventListener(type, e => heard.push("document capture " + e.type), true);
    world.document.addEventListener(type, e => heard.push("document " + e.type));
  }
  const box = new HoldBox("textarea", world);
  world.document.body.appendChild(box);
  box.value = "abc"; box.selectionStart = box.selectionEnd = 3;
  for (const type of types) box.addEventListener(type, e => heard.push("box " + e.type));
  const pageSaw = { inputs: [] as boolean[] };
  box.addEventListener("input", e => pageSaw.inputs.push(e.isTrusted));
  const calls = { quiet: 0 };
  hold.page({ box: () => (compose.focused(box) ? box : null), quiet: () => { calls.quiet++; } });
  box.focus();
  const restart = (vm.runInContext("restartCover", context) as (o: object) => HoldCover)({
    root: world.document.body, kept: "kept", typing: () => false, reload(){},
  });
  const cover = world.document.body.kids.find(k => k.id === "restarting")!;
  const flush = () => { world.advance(0); };
  return { world, context, hold, heard, box, pageSaw, calls, restart, cover, compose, told, flush };
}
type Page = ReturnType<typeof load>;

// the cover is brought up (two readings not answered, the board silent for 5 s between them) while a fade in runs,
// which the test finishes or cuts
function coverUp(p: Page, f: HoldFade = fade()){
  p.cover.animations = f.list;
  p.restart.away(); p.world.advance(5000); p.restart.away();
  return f;
}
// what a person does to the page, each sent to the box with the caret
const doKey = (p: Page, init: HoldInit = {}, type = "keydown") => p.world.send(p.box, type, { key: "x", isTrusted: true, ...init });
const doInput = (p: Page, type = "input", init: HoldInit = {}) => p.world.send(p.box, type, { isTrusted: true, inputType: "insertText", ...init });
const heardCount = (p: Page, what: string) => p.heard.filter(h => h.includes(what)).length;

test("nothing the cover's own listeners did not add comes before the hold's: card-logic.js adds no listener at load but the hold's", () => {
  const p = load();
  // the hold's listeners are on the window's capture pass, which every event meets first, and they are the first the window has;
  // no top-level statement before them added a listener to the window or the document at load
  const first = p.world.loadLog;
  assert.ok(first.length > 0, "the hold put no listener on the window");
  assert.ok(first.every(l => l.startsWith("window:")), `a listener was added to the document at load: ${first.filter(l => !l.startsWith("window:")).join(", ")}`);
  for (const type of ["keydown", "keypress", "beforeinput", "paste", "cut", "drop", "dragenter", "dragover", "pointerdown", "pointermove", "mousedown",
    "mousemove", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchmove", "wheel", "input"])
    assert.ok(first.includes("window:" + type), `the hold listens for no ${type}`);
  for (const type of ["keyup", "pointerup", "pointercancel", "mouseup", "touchend", "touchcancel"])
    assert.ok(!first.includes("window:" + type), `the hold listens for ${type}, which lets a press go`);
  // and the window's listeners for them stand first in its list, ahead of any the page adds
  const keydowns = p.world.window.listeners.get("keydown")!;
  assert.ok(keydowns[0].capture, "the hold's key listener is not on the capture pass");
  assert.equal(keydowns.length, 2, "the window had a keydown listener of someone else's at load");
  for (const type of ["touchstart", "touchmove", "wheel"]){
    const first = p.world.window.listeners.get(type)![0];
    assert.ok(first.capture && first.passive, `the hold's ${type} listener is not a passive one on the capture pass`);
  }
});

test("a key, a trusted input, a click and a touch reach the page while the cover fades in, and none does from the moment the fade has ended", async () => {
  const p = load();
  const f = coverUp(p);
  assert.equal(p.cover.classes.has("on"), true);
  assert.equal(p.cover.classes.has("held"), false, "the cover took the pointer from the first frame of its fade in");
  assert.equal(p.hold.held(), false);
  // while it fades in: everything lands, as it did
  const key = doKey(p);
  doInput(p);
  p.world.send(p.box, "click", { isTrusted: true });
  p.world.send(p.box, "touchstart", { isTrusted: true });
  assert.equal(key.defaultPrevented, false, "a key was cancelled while the cover faded in");
  for (const what of ["keydown", "input", "click", "touchstart"]) {
    assert.ok(heardCount(p, "window capture " + what) === 1 && heardCount(p, "document capture " + what) === 1 && heardCount(p, "box " + what) === 1,
      `${what} did not reach the page's own listeners during the fade in`);
  }
  // the white has fully faded in: the transition's end
  p.heard.length = 0;
  f.finish();
  await settle();
  assert.equal(p.hold.held(), true, "the cover did not hold the page at the end of its fade in");
  assert.equal(p.cover.classes.has("held"), true);
  const held = [doKey(p), doKey(p, {}, "keypress")];
  assert.ok(held.every(e => e.defaultPrevented && e.stopped), "a key was not cancelled and stopped");
  doInput(p);
  doInput(p, "beforeinput");
  for (const type of ["paste", "cut", "drop", "dragenter", "dragover", "pointerdown", "pointermove", "mousedown", "mousemove", "click", "dblclick", "auxclick", "contextmenu"]){
    const e = p.world.send(p.box, type, { isTrusted: true });
    assert.equal(e.defaultPrevented, true, `${type} was not cancelled`);
  }
  p.world.send(p.box, "touchstart", { isTrusted: true });
  p.world.send(p.box, "touchmove", { isTrusted: true });
  p.world.send(p.box, "wheel", { isTrusted: true });
  assert.deepEqual(p.heard, [], `the page heard ${p.heard.join(", ")} while the cover held it`);
  // dragover says it takes nothing
  const drag = p.world.send(p.box, "dragover", { isTrusted: true, dataTransfer: { dropEffect: "copy" } });
  assert.equal(drag.dataTransfer!.dropEffect, "none");
});

test("a Command key is stopped and keeps its default, so the app's quit, hide and menus still work", async () => {
  const p = load();
  coverUp(p, { ...fade(), list: [], finish(){}, cancel(){} });
  assert.equal(p.hold.held(), true);
  const meta = doKey(p, { metaKey: true });
  assert.equal(meta.stopped, true);
  assert.equal(meta.defaultPrevented, false, "a Command key was cancelled");
  assert.equal(heardCount(p, "keydown"), 0, "a Command key reached the page");
  const plain = doKey(p);
  assert.equal(plain.defaultPrevented, true);
});

test("the end of a press passes, so a press begun before the hold lets go", async () => {
  const p = load();
  coverUp(p, { ...fade(), list: [], finish(){}, cancel(){} });
  assert.equal(p.hold.held(), true);
  for (const type of ["keyup", "pointerup", "pointercancel", "mouseup", "touchend", "touchcancel"]){
    const e = p.world.send(p.box, type, { isTrusted: true });
    assert.equal(e.defaultPrevented, false, `${type} was cancelled`);
    assert.equal(heardCount(p, "box " + type), 1, `${type} did not reach the page`);
  }
});

test("an input of the page's own goes through the hold, a trusted one does not, and what the page types with the browser's own typing is its own", async () => {
  const p = load();
  coverUp(p, { ...fade(), list: [], finish(){}, cancel(){} });
  assert.equal(p.hold.held(), true);
  p.world.send(p.box, "input", { isTrusted: false });
  assert.deepEqual(p.pageSaw.inputs, [false], "an input the page made itself was kept from the page");
  doInput(p);
  assert.deepEqual(p.pageSaw.inputs, [false], "the browser's own input reached the page");
  p.world.advance(0);
  // the browser's typing the page asks for (execCommand, which compose-format.js uses for the last words a listening heard):
  // the events it makes are trusted, and they go through while the page does it
  p.heard.length = 0;
  p.hold.own(() => {
    doInput(p, "beforeinput");
    p.box.typeIn(" heard");
    doInput(p);
  });
  assert.deepEqual(p.pageSaw.inputs, [false, true], "the page's own typing was kept from the page");
  assert.equal(heardCount(p, "box beforeinput"), 1);
  // the words it typed stand: a stray input after it puts the box back to them, not to what it held when the hold began
  p.box.typeIn("kana");
  doInput(p);
  p.world.advance(0);
  assert.equal(p.box.value, "abc heard", "a stray input put the box back to the words from before the page's own typing");
});

test("a trusted input during a composition is put back after compositionend, and the page is told once", async () => {
  const p = load();
  const field = { changes: 0, changed(){ field.changes++; p.world.send(p.box, "input", { isTrusted: false }); } };
  p.told.fields.set(p.box, field);
  coverUp(p, { ...fade(), list: [], finish(){}, cancel(){} });
  assert.equal(p.hold.held(), true);
  p.box.setSelectionRange(1, 3, "backward");
  p.box.selections.length = 0;
  p.box.selectionStart = 3; p.box.selectionEnd = 3;
  // the box with the caret as it stands when the hold begins is the one kept: begin again with the selection set
  p.hold.off("restart");
  p.box.setSelectionRange(1, 3, "backward");
  p.hold.on("restart", p.cover);
  p.pageSaw.inputs.length = 0;
  p.world.send(p.box, "compositionstart", { isTrusted: true });
  // the input method writes its text into the box, and the browser says so
  p.box.value = "abkana"; p.box.selectionStart = p.box.selectionEnd = 6;
  doInput(p, "input", { inputType: "insertCompositionText" });
  p.world.advance(0);
  assert.equal(p.box.value, "abkana", "the box was changed under the composition, which is still going");
  assert.equal(field.changes, 0);
  p.world.send(p.box, "compositionend", { isTrusted: true });
  p.world.advance(0);
  assert.equal(p.box.value, "abc", "the box was not put back to its words");
  assert.deepEqual([p.box.selectionStart, p.box.selectionEnd, p.box.selectionDirection], [1, 3, "backward"], "the selection was not put back");
  assert.equal(field.changes, 1, "the page was not told once that the words changed");
  assert.deepEqual(p.pageSaw.inputs, [false], "the page heard the browser's own input, or heard of the change more than once");
  // with no composition about, a stray input is put back at once, and the page is told once
  p.box.value = "abc zz"; p.box.selectionStart = p.box.selectionEnd = 6;
  doInput(p);
  p.world.advance(0);
  assert.equal(p.box.value, "abc");
  assert.equal(field.changes, 2);
  // with no editor on the box the page is told with an input event of its own
  p.told.fields.clear();
  p.pageSaw.inputs.length = 0;
  p.box.value = "abc q";
  doInput(p);
  p.world.advance(0);
  assert.equal(p.box.value, "abc");
  assert.deepEqual(p.pageSaw.inputs, [false], "a plain box was not told once, with an input of the page's own");
  // nothing is put back, and nobody told, when the words are the same
  p.pageSaw.inputs.length = 0;
  doInput(p);
  p.world.advance(0);
  assert.deepEqual(p.pageSaw.inputs, []);
});

test("a fade cut short never holds, and the latest wait is the one that counts", async () => {
  const p = load();
  const first = coverUp(p);
  first.cancel();
  await settle();
  assert.equal(p.hold.held(), false, "a fade that was cut short held the page");
  assert.equal(p.cover.classes.has("held"), false);
  // the cover goes away and comes up again: only the new fade counts
  p.restart.answered("E1");
  p.world.advance(1000);
  p.restart.answered("E1");
  assert.equal(p.cover.classes.has("on"), false);
  const second = fade(), third = fade();
  p.cover.animations = second.list;
  p.restart.away(); p.world.advance(5000); p.restart.away();
  p.cover.animations = third.list;
  p.restart.away();
  third.finish();
  await settle();
  assert.equal(p.hold.held(), true, "the latest fade's end did not hold the page");
  // the earlier fade ending later changes nothing, and the hold is not begun twice
  second.finish();
  await settle();
  assert.equal(p.calls.quiet, 1);
  assert.equal(p.hold.held(), true);
});

test("with no transition running the hold begins at once: less motion asked for, or a cover that already stands", async () => {
  const p = load();
  p.cover.animations = [];
  p.restart.away();
  assert.equal(p.hold.held(), false, "one reading not answered brought the cover up");
  p.world.advance(5000);
  p.restart.away();
  assert.equal(p.cover.classes.has("on"), true);
  assert.equal(p.hold.held(), true, "the hold waited for a fade that never ran");
  assert.equal(p.cover.classes.has("held"), true);
  assert.equal(doKey(p).defaultPrevented, true);
});

test("a page that cannot say what its cover runs waits for the opacity's own transitionend on the cover", async () => {
  const p = load();
  p.cover.getAnimations = undefined as unknown as HoldEl["getAnimations"];
  p.restart.away(); p.world.advance(5000); p.restart.away();
  assert.equal(p.hold.held(), false);
  p.world.send(p.cover, "transitionend", { bubbles: false });
  const wrong = new FakeEvent("transitionend", { bubbles: false });
  Object.assign(wrong, { propertyName: "color" });
  p.world.fire(p.cover, wrong);
  assert.equal(p.hold.held(), false, "another property's transition held the page");
  const right = new FakeEvent("transitionend", { bubbles: false });
  Object.assign(right, { propertyName: "opacity" });
  p.world.fire(p.cover, right);
  assert.equal(p.hold.held(), true);
});

test("hide() lets go before the fade out: .held comes off in the same turn .on does, and the page is free then", async () => {
  const p = load();
  const f = coverUp(p);
  f.finish();
  await settle();
  assert.equal(p.hold.held(), true);
  p.cover.ops.length = 0;
  p.restart.answered("E1");
  assert.equal(p.cover.classes.has("on"), true, "the cover went before it had stood a second");
  p.world.advance(1000);
  assert.equal(p.cover.classes.has("on"), false);
  assert.equal(p.cover.classes.has("held"), false, ".held stayed on when .on came off");
  assert.ok(p.cover.ops.indexOf("remove held") >= 0 && p.cover.ops.indexOf("remove held") < p.cover.ops.indexOf("remove on"),
    `.held did not come off with .on: ${p.cover.ops.join(", ")}`);
  assert.equal(p.hold.held(), false, "the page stayed held while the cover faded out");
  p.heard.length = 0;
  const key = doKey(p);
  assert.equal(key.defaultPrevented, false, "a key was cancelled as the cover started to fade out");
  assert.equal(heardCount(p, "box keydown"), 1);
  // a cover up again during that fade out waits for the new fade in
  const g = fade();
  p.cover.animations = g.list;
  p.restart.away(); p.world.advance(5000); p.restart.away();
  assert.equal(p.cover.classes.has("on"), true);
  assert.equal(p.hold.held(), false, "a cover that was coming up again held at once");
  g.finish();
  await settle();
  assert.equal(p.hold.held(), true);
  assert.equal(p.calls.quiet, 2, "quiet was not called once for each hold");
});

test("the words changing while the cover holds keep the hold, and the cover's reload words keep it too", async () => {
  const p = load();
  p.restart.answered("E1");
  const f = coverUp(p);
  f.finish();
  await settle();
  assert.equal(p.hold.held(), true);
  p.cover.ops.length = 0;
  p.restart.answered("E2");   // another run of the board: the words change to say it restarted
  assert.equal(p.hold.held(), true, "the words changing let the page go");
  assert.equal(p.cover.classes.has("held"), true);
  assert.deepEqual(p.cover.ops.filter(o => o.endsWith("held")), [], "the hold was begun or ended again for the words");
  assert.equal(p.calls.quiet, 1);
});

test("a second cover holding keeps the page held until both let go, and quiet is called once for the hold", async () => {
  const p = load();
  const a = new HoldEl("div", p.world), b = new HoldEl("div", p.world);
  p.world.document.body.append(a, b);
  p.hold.on("a", a);
  p.hold.on("b", b);
  assert.equal(p.calls.quiet, 1, "quiet was called for the second cover");
  assert.equal(doKey(p).defaultPrevented, true);
  p.hold.off("a");
  assert.equal(p.hold.held(), true, "the page was freed while one cover still held it");
  assert.equal(doKey(p).defaultPrevented, true);
  p.hold.off("b");
  assert.equal(p.hold.held(), false);
  assert.equal(doKey(p).defaultPrevented, false);
  p.hold.on("a", a);
  assert.equal(p.calls.quiet, 2, "a new hold did not call quiet again");
  p.hold.off("nobody");
  assert.equal(p.hold.held(), true, "a cover that never held let the page go");
});

test("a touch that lands outside the covers that hold is stopped at the window, one that lands on a cover goes on to the cover, and no window listener cancels a touch", async () => {
  const p = load();
  p.hold.on("restart", p.cover);
  // the cover's own listeners, which take what lands on them whole (restartCover's hold)
  const outside = p.world.send(p.box, "touchstart", { isTrusted: true });
  assert.equal(heardCount(p, "document touchstart"), 0, "a touch outside the cover reached the page");
  assert.equal(outside.passiveCancels, 0, "the hold cancelled a touch from a passive listener on the window");
  p.heard.length = 0;
  for (const type of ["touchstart", "touchmove", "wheel"]){
    const on = p.world.send(p.cover, type, { isTrusted: true });
    assert.equal(on.defaultPrevented, true, `${type} on the cover was not cancelled`);
    assert.equal(on.stopped, true, `${type} on the cover went on to the page`);
    assert.equal(on.passiveCancels, 0);
  }
  // what lands on the cover passes the window's passive listener on its way down to the cover, so a listener the page put on the
  // capture pass of the document hears it, as it always has; the page's bubbling listeners never do
  assert.deepEqual(p.heard.filter(h => !h.includes("capture")), [], "a touch on the cover reached the page's own bubbling listeners");
});

test("a focused frame has the focus taken onto the cover for the hold and given back after, to its own element with its selection", async () => {
  const p = load();
  const frame = new HoldEl("iframe", p.world);
  frame.id = "magicframe";
  p.world.document.body.append(frame);
  const field = new HoldBox("input", p.world);
  field.selectionStart = 2; field.selectionEnd = 4;
  frame.frameDoc = { activeElement: field, body: new HoldEl("body", p.world) };
  const was: string[] = [];
  field.focus = () => { was.push("field"); };
  const frameFocus = frame.focus.bind(frame);
  frame.focus = () => { was.push("frame"); frameFocus(); };
  frame.focus();
  was.length = 0;
  p.hold.on("restart", p.cover);
  assert.equal(p.world.document.activeElement, p.cover, "the focus stayed in the frame, which hears the keys itself");
  assert.equal(p.cover.attrs.tabindex, "-1");
  p.hold.off("restart");
  assert.equal(p.world.document.activeElement, frame, "the frame did not have the focus back");
  assert.deepEqual(was, ["frame", "field"]);
  assert.deepEqual(field.selections.at(-1), [2, 4], "the frame's selection was not put back");
  assert.equal(p.cover.hasAttribute("tabindex"), false, "the cover kept its tabindex after the hold");
  // the person put the focus somewhere else meanwhile: the frame does not take it back
  p.hold.on("restart", p.cover);
  p.box.focus();
  was.length = 0;
  p.hold.off("restart");
  assert.equal(p.world.document.activeElement, p.box);
  assert.deepEqual(was, []);
  // a frame the focus is not in, and a box with the caret, keep it: the focus stays where it is
  p.box.focus();
  p.hold.on("restart", p.cover);
  assert.equal(p.world.document.activeElement, p.box, "the box lost its caret under the cover");
  p.hold.off("restart");
});

test("the Mac's narrow view keeps the focus: its page has a cover and a hold of its own", async () => {
  const p = load();
  const frame = new HoldEl("iframe", p.world);
  frame.id = "phoneview";
  p.world.document.body.append(frame);
  frame.focus();
  p.hold.on("restart", p.cover);
  assert.equal(p.world.document.activeElement, frame, "the Mac's hold took the focus from the narrow view's page");
  assert.equal(p.cover.hasAttribute("tabindex"), false);
  p.hold.off("restart");
  assert.equal(p.world.document.activeElement, frame);
});

test("the cover keeps the box with the caret and its words: nothing moves while it holds, and everything works once it is gone", async () => {
  const p = load();
  const f = coverUp(p);
  doKey(p);
  p.box.typeIn("f");
  f.finish();
  await settle();
  const before = [p.box.value, p.box.selectionStart, p.world.document.activeElement === p.box];
  for (const k of ["X", "Y", "Z"]) { const e = doKey(p, { key: k }); if (!e.defaultPrevented) p.box.typeIn(k); }
  doInput(p, "beforeinput");
  assert.deepEqual([p.box.value, p.box.selectionStart, p.world.document.activeElement === p.box], before);
  assert.deepEqual(before, ["abcf", 4, true]);
  p.restart.answered("E1");
  p.world.advance(1000);
  const h = doKey(p, { key: "h" });
  assert.equal(h.defaultPrevented, false);
  p.box.typeIn("h");
  assert.equal(p.box.value, "abcfh");
});

// ---- the Mac's update progress view -----------------------------------------------------------

// the update view, made by card-logic.js, with the veil's own fade in the test's to finish or cut
function updating(){
  const p = load();
  const answers: unknown[] = [];
  const calls = { start: 0 };
  let startWith: ((a: unknown) => void) | null = null;
  const view = (vm.runInContext("updateView", p.context) as (host: HoldEl, o: object) => HoldUpdateView)(p.world.document.body, {
    ask: async () => (answers.length ? answers.shift() : null),
    start: () => { calls.start++; return new Promise(done => { startWith = done as (a: unknown) => void; }); },
    later(){}, reload(){},
  });
  const veil = view.root;
  const [dialog, work] = veil.kids;
  const [, , , row] = dialog.kids;
  const yes = row.kids[1];
  return { ...p, view, veil, dialog, work, yes, answerStart: async (a: unknown) => { startWith!(a); await settle(); } };
}
const UPDATE_PROPS = ["background-color", "backdrop-filter"];

test("the update's progress view holds the page from the end of its own fade in, takes its pointer then, and moves the focus into itself then", async () => {
  const u = updating();
  const f = fade(UPDATE_PROPS);
  u.veil.animations = f.list;
  // another window's reading says an update runs: the view frosts the board over, the focus stays where it was for now
  u.view.see({ running: true }, false);
  assert.equal(u.view.mode(), "work");
  assert.equal(u.veil.classes.has("frost"), true);
  assert.equal(u.veil.classes.has("up-fading"), true, "the veil took the pointer from the first frame of its fade in");
  assert.equal(u.hold.held(), false);
  assert.equal(u.world.document.activeElement, u.box, "the focus moved before the fade in had ended");
  const key = doKey(u);
  doInput(u);
  assert.equal(key.defaultPrevented, false, "a key was cancelled while the view faded in");
  assert.equal(heardCount(u, "box keydown"), 1);
  // the colour has finished and the blur has not: not yet
  u.veil.animations = f.list;
  f.list[0].playState = "finished";
  await settle();
  assert.equal(u.hold.held(), false, "the hold began before the blur had finished");
  f.finish();
  await settle();
  assert.equal(u.hold.held(), true, "the view did not hold the page at the end of its fade in");
  assert.equal(u.veil.classes.has("up-fading"), false, "the veil never took the pointer");
  assert.equal(u.world.document.activeElement, u.work, "the focus did not move into the view at the end of its fade in");
  u.heard.length = 0;
  const held = doKey(u);
  doInput(u);
  u.world.send(u.work, "keydown", { key: "Escape", isTrusted: true });
  assert.equal(held.defaultPrevented, true);
  assert.deepEqual(u.heard, [], "the page heard what was done under the update's view");
  // a touch or the wheel on the veil is taken whole
  for (const type of ["touchstart", "touchmove", "wheel"]){
    const on = u.world.send(u.work, type, { isTrusted: true });
    assert.equal(on.defaultPrevented && on.stopped, true, `${type} on the update's view was not taken`);
  }
});

test("the update's progress view lets go as it gives way to a message, and a fade cut short never holds", async () => {
  const u = updating();
  u.view.see({ offer: "v0.2.516", version: "v0.2.513" }, false);
  assert.equal(u.view.mode(), "ask");
  assert.equal(u.hold.held(), false, "the pop-up that asks held the page");
  const f = fade(UPDATE_PROPS);
  u.veil.animations = f.list;
  u.yes.click();
  await settle();
  assert.equal(u.view.mode(), "work");
  assert.equal(u.veil.classes.has("up-fading"), true);
  f.finish();
  await settle();
  assert.equal(u.hold.held(), true);
  // the board refuses: the message takes the view's place, and the page is free for it
  await u.answerStart({ ok: false, error: "The board could not start the update." });
  assert.equal(u.view.mode(), "told");
  assert.equal(u.hold.held(), false, "the page stayed held under the message");
  assert.equal(u.veil.classes.has("up-fading"), false);
  assert.equal(u.world.document.activeElement, u.dialog, "the message did not take the focus");
  // Close puts the view away
  u.yes.click();
  assert.equal(u.view.mode(), "shut");
  assert.equal(u.hold.held(), false);
  // a view whose fade is cut short (the update ended at once) never holds
  const g = fade(UPDATE_PROPS);
  u.veil.animations = g.list;
  u.view.see({ running: true }, false);
  g.cancel();
  await settle();
  assert.equal(u.hold.held(), false, "a fade that was cut short held the page");
});
