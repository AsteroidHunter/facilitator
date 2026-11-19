// the shared sign-in box (src/setup/sign-in-box.js) on its own, with stand-ins for the DOM and xterm: what it
// builds in its host, the x that is there only where the page can close the box, the words it is drawn with, the
// fade that shows once the output has scrolled, the room it gives the text block and its bar, and the focus it
// asks for (the black outline) after a failure. both pages that show it, setup's and Settings', make it the same way
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");
const { SIGN_IN_LAYOUT }: import("../../ts/pure/setup").Api = require("../../src/pure/setup");

const SRC = path.join(__dirname, "..", "..", "src");
type Fake = any;

function fakeBox({ close = false, scrollable = true }: { close?: boolean; scrollable?: boolean } = {}) {
  const made: Fake[] = [];
  const element = (tag: string): Fake => {
    const listeners: Record<string, Function[]> = {};
    const classes = new Set<string>();
    const e: Fake = {
      tag, className: "", type: "", innerHTML: "", textContent: "", hidden: false, disabled: false, style: { vars: {} as Record<string, string>,
        setProperty(name: string, value: string) { this.vars[name] = value; } }, children: [] as Fake[], attributes: {} as Record<string, string>,
      focusedWith: [] as unknown[], clientWidth: 0, clientHeight: 0, firstElementChild: { style: {} },
      classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); },
                   add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name), contains: (name: string) => classes.has(name) },
      appendChild(child: Fake) { e.children.push(child); return child; },
      setAttribute(name: string, value: string) { e.attributes[name] = value; },
      addEventListener(type: string, f: Function) { (listeners[type] ||= []).push(f); },
      click() { for (const f of listeners.click || []) f({}); },
      focus(options?: unknown) { e.focusedWith.push(options); },
    };
    made.push(e);
    return e;
  };
  const writes: string[] = [];
  const sizes: [number, number][] = [];
  const state = { viewportY: 0, focused: 0, scroll: (() => {}) as () => void };
  class Terminal {
    cols = 80; rows = 24; options: Fake;
    _core = { _renderService: { dimensions: { css: { cell: { width: 10, height: 20 } } } } };
    constructor(options: Fake) { this.options = options; }
    open() {}
    resize(c: number, r: number) { this.cols = c; this.rows = r; }
    write(text: string) { writes.push(text); }
    reset() { writes.push("<reset>"); }
    focus() { state.focused += 1; }
    onData() {}
    registerLinkProvider() {}
    get buffer() { return { active: { length: 0, viewportY: state.viewportY, getLine: () => undefined } }; }
  }
  if (scrollable) (Terminal.prototype as Fake).onScroll = function (f: () => void) { state.scroll = f; };
  const window: Fake = {};
  const context = vm.createContext({ window, document: { createElement: element }, Terminal, ResizeObserver: class { observe() {} }, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(path.join(SRC, "setup", "sign-in-box.js"), "utf8"), context);
  const host = element("div");
  const calls: { name: string; args: unknown[] }[] = [];
  const said = (name: string) => (...args: unknown[]) => { calls.push({ name, args }); };
  const box = window.FacilitatorSignInBox.signInBox(host, {
    open: said("open"), keys: said("keys"), size: said("size"), press: said("press"), ...(close ? { close: said("close") } : {}),
    layout: SIGN_IN_LAYOUT,
  });
  const part = (name: string) => made.find(e => e.className === name);
  return { window, host, box, calls, writes, state, part, made, term: () => box.box.term, sizes };
}

test("the box is made in its host: the box with its bar and terminal room, then the button row, with the bar's and the fade's numbers from the app's layout", () => {
  const b = fakeBox();
  assert.deepEqual(b.host.children.map((e: Fake) => e.className), ["sib-box", "sib-acts"]);
  const frame = b.part("sib-box");
  assert.deepEqual(frame.children.map((e: Fake) => e.className), ["sib-bar", "sib-term"]);
  assert.deepEqual(b.part("sib-bar").children.map((e: Fake) => e.className), ["sib-title"], "no x where the page cannot close the box");
  assert.equal(b.part("sib-acts").children[0].className, "sib-btn");
  assert.equal(b.part("sib-btn").type, "button");
  assert.deepEqual({ ...frame.style.vars }, { "--sib-bar": "60px", "--sib-fade": "12px" });
});

test("where the page can close the box the bar has an x, read aloud as the app words it, and a press of it is the page's close", () => {
  const b = fakeBox({ close: true });
  assert.deepEqual(b.part("sib-bar").children.map((e: Fake) => e.className), ["sib-title", "sib-x"]);
  const x = b.part("sib-x");
  assert.equal(x.type, "button");
  assert.match(x.innerHTML, /<svg[^>]*aria-hidden="true"><path d="M6\.5 6\.5l11 11M17\.5 6\.5l-11 11"\/><\/svg>/);
  b.box.draw({ title: "Sign in to Codex", lines: [], button: "Open the page again", close: "Close the sign-in" });
  assert.equal(x.attributes["aria-label"], "Close the sign-in");
  x.click();
  assert.deepEqual(b.calls.map(c => c.name), ["close"]);
});

test("drawing puts the title in the bar and only the lines in the terminal, each with a blank row after it, and gives the button back", () => {
  const b = fakeBox();
  b.part("sib-btn").disabled = true;
  b.part("sib-acts").hidden = true;
  b.part("sib-acts").classList.add("empty");
  b.box.draw({ title: "Sign in to Claude Code", lines: ["one", "two"], button: "Open the page again" });
  assert.equal(b.part("sib-title").textContent, "Sign in to Claude Code");
  assert.equal(b.box.title(), "Sign in to Claude Code");
  assert.equal(b.writes[0], "<reset>", "the terminal is emptied first");
  // the wrapper lets the last word out after a moment: the lines are in what it was given
  return new Promise<void>(done => setTimeout(() => {
    assert.equal(b.writes.join("").replace(/<reset>/g, ""), "one\r\n\r\ntwo\r\n\r\n");
    assert.equal(b.part("sib-btn").textContent, "Open the page again");
    assert.equal(b.part("sib-btn").disabled, false);
    assert.equal(b.part("sib-acts").hidden, false);
    assert.equal(b.part("sib-acts").classList.contains("empty"), false);
    done();
  }, 80));
});

test("a failure gives the button's words and focuses it with the outline asked for; the done line leaves the row empty, its height kept", () => {
  const b = fakeBox();
  b.box.draw({ title: "t", lines: [], button: "Open the page again" });
  b.box.end({ ok: false, line: "⚠ Codex is not signed in yet.", button: "Try again" });
  assert.equal(b.part("sib-btn").textContent, "Try again");
  assert.deepEqual({ ...b.part("sib-btn").focusedWith.at(-1) }, { focusVisible: true });
  assert.equal(b.part("sib-acts").classList.contains("empty"), false);
  assert.ok(b.writes.includes("\x1b[?25l"), "the cursor goes once the program has ended");
  // where the page asks a question in the button's place, the button is not focused
  const n = b.part("sib-btn").focusedWith.length;
  b.box.end({ ok: false, line: "⚠ x", button: "Try again" }, false);
  assert.equal(b.part("sib-btn").focusedWith.length, n);
  b.box.end({ ok: true, line: "✓ Signed in to Codex." });
  assert.equal(b.part("sib-acts").classList.contains("empty"), true);
  assert.equal(b.part("sib-acts").hidden, false);
  assert.ok(b.writes.join("").includes("\x1b[32m✓\x1b[0m Signed in to Codex."), "the tick in the installer's green");
});

test("the button's press asks for another run with the terminal's cells, and is disabled until the next draw; a click anywhere in the box focuses the terminal", () => {
  const b = fakeBox();
  b.term().cols = 41;
  b.term().rows = 9;
  b.part("sib-btn").click();
  assert.deepEqual(b.calls.map(c => c.name), ["press"]);
  assert.deepEqual({ ...(b.calls[0].args[0] as object) }, { cols: 41, rows: 9 });
  assert.equal(b.part("sib-btn").disabled, true);
  const was = b.state.focused;
  b.part("sib-box").click();
  assert.equal(b.state.focused, was + 1);
});

test("the text block has the room under the bar the layout gives it, centred, and the bar's sides follow it; the cells that fill the box are told", () => {
  const b = fakeBox();
  const room = b.part("sib-term");
  room.clientWidth = 484 - 2;
  room.clientHeight = 297 - 60 - 2;
  assert.equal(b.box.refit(), true);
  // 482 wide: 47 cells of 10 and 6 px each side beyond the 18 the layout asks at the least
  const cols = Math.floor((482 - 36) / 10);
  const side = Math.floor((482 - cols * 10) / 2);
  assert.equal(b.term().cols, cols);
  assert.equal(b.term().rows, Math.floor((room.clientHeight - 6 - 16) / 20));
  assert.equal(room.firstElementChild.style.padding, `6px ${side}px 16px`);
  assert.equal(b.part("sib-bar").style.padding, `0 ${side}px`, "the title stands where the text block begins");
  assert.deepEqual(b.calls.filter(c => c.name === "size").map(c => c.args), [[cols, b.term().rows]]);
});

test("the rows of a box stand 1.3 apart unless the page asks for another: the phone's box asks for 1 so that the code's half-blocks meet", () => {
  const b = fakeBox();
  const tell = { size() {}, keys() {}, open() {} };
  const plain = b.window.FacilitatorSignInBox.makeBox(b.host, tell);
  assert.equal(plain.term.options.lineHeight, 1.3);
  const phone = b.window.FacilitatorSignInBox.makeBox(b.host, { ...tell, lineHeight: 1 });
  assert.equal(phone.term.options.lineHeight, 1);
});

test("a box with no size, one Settings' section that is not showing, is not fitted and its program is told nothing", () => {
  const b = fakeBox();
  const room = b.part("sib-term");
  room.clientWidth = 0;
  room.clientHeight = 0;
  assert.equal(b.box.refit(), false);
  assert.equal(b.calls.filter(c => c.name === "size").length, 0);
  assert.equal(b.term().cols, 80, "its cells are as they were");
});

test("the fade under the bar shows once the output has scrolled and goes when the box is drawn again; a terminal with no scroll event just never shows it", () => {
  const b = fakeBox();
  const frame = b.part("sib-box");
  assert.equal(frame.classList.contains("scrolled"), false);
  b.state.viewportY = 3;
  b.state.scroll();
  assert.equal(frame.classList.contains("scrolled"), true);
  b.state.viewportY = 0;
  b.box.draw({ title: "t", lines: [], button: "b" });
  assert.equal(frame.classList.contains("scrolled"), false);
  const plain = fakeBox({ scrollable: false });
  assert.equal(plain.part("sib-box").classList.contains("scrolled"), false);
});

test("the module is a plain script: it sets window.FacilitatorSignInBox and nothing else, and speaks to no app", () => {
  const code = fs.readFileSync(path.join(SRC, "setup", "sign-in-box.js"), "utf8");
  assert.doesNotMatch(code, /require\(|facilitatorSetup|facilitatorApp|ipcRenderer|#432BFF/i);
  const b = fakeBox();
  assert.deepEqual(Object.keys(b.window).sort(), ["FacilitatorSignInBox"]);
  assert.deepEqual(Object.keys(b.window.FacilitatorSignInBox).sort(),
                   ["SYSTEM_MONO", "THEME", "addressLinks", "focusRing", "makeBox", "marked", "signInBox", "wrapper"]);
});
