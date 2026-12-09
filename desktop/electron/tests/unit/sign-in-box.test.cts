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

// the word wrapper on its own, with a small screen to read what its output draws: letters wrap at the width, \r goes to the row's
// start, \n down a row, and the escape sequences the installer uses (up, erase the row, erase from here down) do what they say;
// a NUL is nothing, as it is to xterm
function screenOf(text: string, cols: number) {
  const rows: string[][] = [[]];
  let y = 0, x = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\x1b") {
      const csi = /^\x1b\[([0-9;?]*)([A-Za-z])/.exec(text.slice(i));
      assert.ok(csi, "an escape sequence this screen does not know: " + JSON.stringify(text.slice(i, i + 8)));
      i += csi[0].length - 1;
      const n = Number(csi[1]) || 1;
      if (csi[2] === "A") y = Math.max(0, y - n);
      else if (csi[2] === "K" && csi[1] === "2") rows[y] = [];
      else if (csi[2] === "K") rows[y] = rows[y].slice(0, x);
      else if (csi[2] === "J") { rows[y] = rows[y].slice(0, x); rows.length = y + 1; }
      continue;
    }
    if (c === "\0") continue;
    if (c === "\r") { x = 0; continue; }
    if (c === "\n") { y += 1; rows[y] ||= []; continue; }
    if (x >= cols) { y += 1; x = 0; rows[y] ||= []; }
    rows[y][x++] = c;
  }
  return rows.map(row => Array.from(row, ch => ch ?? " ").join("").trimEnd());
}

function wrapperOf(cols: number) {
  const b = fakeBox();
  b.window.setTimeout = setTimeout;      // the wrapper lets its last word out after a moment
  const out: string[] = [];
  const sent: string[] = [];
  const wrap = b.window.FacilitatorSignInBox.wrapper(() => cols, (text: string) => out.push(text));
  return { feed(text: string) { sent.push(text); wrap.write(text); }, sent: () => sent.join(""), text: () => out.join(""),
           screen: () => screenOf(out.join(""), cols), resize(to: number) { cols = to; } };
}

const MOMENT = () => new Promise<void>(done => setTimeout(done, 60));
const FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
const DOWNLOADING = "Downloading Facilitator's copy of Claude Code";
const AGAIN = "\r\x1b[2K";
const frameOf = (n: number, words: string) => AGAIN + FRAMES[n % FRAMES.length] + " " + words;
const READY = "\u2713 Facilitator's copy of Claude Code is ready.";
const PYTHON = "\u2713 Python 3.14 is inside the app.";

// the installer's download line as setup draws it: the spinner's frame and the words again every moment, each with the next count
async function download(w: ReturnType<typeof wrapperOf>, words: string[]) {
  w.feed(PYTHON + "\r\n");
  for (const [n, line] of words.entries()) {
    w.feed(frameOf(n, line));
    await MOMENT();
  }
}
const counted = (counts: string[]) => counts.map(count => `${DOWNLOADING}: ${count}`);

test("a download line that wraps onto a second row is drawn again where it began: one line on the screen, never a stack of them", async () => {
  const w = wrapperOf(47);
  await download(w, counted(["0 of 188 MB", "1 of 188 MB", "2 of 188 MB", "44 of 188 MB", "45 of 188 MB", "45 of 188 MB"]));
  assert.deepEqual(w.screen(), [PYTHON, "\u2834 Downloading Facilitator's copy of Claude", "Code: 45 of 188 MB"]);
  // the line ends: its erase clears both rows, and the tick line stands where the line began
  w.feed(AGAIN);
  w.feed(READY + "\r\n");
  await MOMENT();
  assert.deepEqual(w.screen(), [PYTHON, READY, ""]);
});

test("a count that grows to more digits leaves one line too", async () => {
  const w = wrapperOf(47);
  await download(w, counted(["9 of 188 MB", "10 of 188 MB", "99 of 188 MB", "100 of 188 MB", "188 of 188 MB"]));
  assert.deepEqual(w.screen(), [PYTHON, "\u283c Downloading Facilitator's copy of Claude", "Code: 188 of 188 MB"]);
});

test("a download line that fits its row is drawn again as it always was: no cursor movement is added", async () => {
  const w = wrapperOf(80);
  await download(w, counted(["0 of 188 MB", "1 of 188 MB", "45 of 188 MB"]));
  assert.doesNotMatch(w.text(), /\x1b\[\d*[AJ]/);
  assert.deepEqual(w.screen(), [PYTHON, `\u2839 ${DOWNLOADING}: 45 of 188 MB`]);
  w.feed(AGAIN);
  w.feed(READY + "\r\n");
  await MOMENT();
  assert.deepEqual(w.screen(), [PYTHON, READY, ""]);
});

test("the plain line and the line with a count take each other's place, whichever is wider than its row", async () => {
  const w = wrapperOf(47);
  await download(w, [DOWNLOADING, ...counted(["0 of 188 MB"]), DOWNLOADING, ...counted(["1 of 188 MB"]), DOWNLOADING]);
  assert.deepEqual(w.screen(), [PYTHON, `\u283c ${DOWNLOADING}`]);
  w.feed(frameOf(6, DOWNLOADING + ": 2 of 188 MB"));
  await MOMENT();
  assert.deepEqual(w.screen(), [PYTHON, "\u2826 Downloading Facilitator's copy of Claude", "Code: 2 of 188 MB"]);
});

test("a line that ends with a space has its last word shown at once, only the space held back; without the space the word waits for its moment", async () => {
  // the spinner draws its line again every moment, and a word held for a moment is a word missing from the line in the frames painted then
  const count = `${DOWNLOADING}: 45 of 188 MB`;
  const held = wrapperOf(80);
  held.feed(frameOf(0, count));
  assert.doesNotMatch(held.text(), /MB/, "the word at the end of a write waits to see whether more of it follows");
  const shown = wrapperOf(80);
  shown.feed(frameOf(0, count) + " ");
  assert.match(shown.text(), /45 of 188 MB/, "the word before the space is already on the screen");
  assert.deepEqual(shown.screen(), [`\u280b ${count}`]);
  await MOMENT();
  assert.deepEqual(shown.screen(), [`\u280b ${count}`], "the space shows nothing");
  assert.deepEqual(held.screen(), [`\u280b ${count}`]);
  // drawn again as the spinner does, each frame with its space: the word is on the screen at every one of them
  for (let n = 1; n < 25; n++) {
    shown.feed(frameOf(n, count) + " ");
    assert.match(shown.screen().at(-1) ?? "", /45 of 188 MB$/, `frame ${n}`);
  }
});

test("a line that fills its row exactly and ends with a NUL has its last word shown at once and keeps its one row: the NUL takes no cell", async () => {
  // setup's line on Windows where it fills its row exactly: a space would be left out at the row's end, so the program ends it with a NUL
  const count = `${DOWNLOADING}: 45 of 188 MB`;
  const cols = `⠋ ${count}`.length;
  const w = wrapperOf(cols);
  w.feed(PYTHON + "\r\n");
  for (let n = 0; n < 25; n++) {
    w.feed(frameOf(n, count) + "\0");
    assert.deepEqual(w.screen(), [PYTHON, `${FRAMES[n % FRAMES.length]} ${count}`], `frame ${n}`);
  }
  await MOMENT();
  assert.deepEqual(w.screen(), [PYTHON, `${FRAMES[24 % FRAMES.length]} ${count}`]);
  assert.match(w.text(), /\x00/, "the NUL is passed on to xterm");
  const held = wrapperOf(cols);
  held.feed(frameOf(0, count));
  assert.doesNotMatch(held.text(), /MB/, "with nothing after it the word waits for its moment");
});

test("a wrapped line that ends with a line end is not pulled up by the carriage return before it", async () => {
  const w = wrapperOf(30);
  w.feed("Facilitator works with a paid Claude plan or a ChatGPT plan.\r\nnext line\r\n");
  await MOMENT();
  assert.doesNotMatch(w.text(), /\x1b\[\d*A/);
  assert.deepEqual(w.screen(), ["Facilitator works with a paid", "Claude plan or a ChatGPT plan.", "next line", ""]);
});

test("the installer's output drawn again at another width, as the page does once it has ended, is one line there too", async () => {
  const wide = wrapperOf(47);
  await download(wide, counted(["0 of 188 MB", "1 of 188 MB", "45 of 188 MB"]));
  wide.feed(AGAIN);
  wide.feed(READY + "\r\n");
  await MOMENT();
  for (const cols of [30, 47, 64]) {
    // the two lines that stay are what they are at that width when no line was ever drawn again
    const plain = wrapperOf(cols);
    plain.feed(PYTHON + "\r\n" + READY + "\r\n");
    const again = wrapperOf(cols);
    again.feed(wide.sent());
    await MOMENT();
    assert.deepEqual(again.screen(), plain.screen(), `at ${cols} cells`);
    assert.equal(again.screen().filter(row => row.includes("Downloading")).length, 0, `at ${cols} cells`);
  }
  // and the line itself, not yet ended, stands once at each width
  const going = wrapperOf(47);
  await download(going, counted(["0 of 188 MB", "45 of 188 MB"]));
  for (const cols of [30, 36, 64]) {
    const plain = wrapperOf(cols);
    plain.feed(PYTHON + "\r\n\u2819 " + DOWNLOADING + ": 45 of 188 MB");
    const again = wrapperOf(cols);
    again.feed(going.sent());
    await MOMENT();
    assert.deepEqual(again.screen(), plain.screen(), `at ${cols} cells`);
  }
});

// the installer on Windows draws a line again the other way: a carriage return, up the rows the last drawing took at the console's width
// (counted by character), and everything below cleared; a line that took one row is erased as on the Mac. its count follows the
// last drawing, as the program's redraw_start does. an app box's spinner line ends with a space, or with a NUL where it fills its row
function windowsProgram(cols: number) {
  let length = 0;
  return {
    draw(line: string) {
      const up = length > 0 ? Math.floor((length - 1) / cols) : 0;
      const start = up ? `\r\x1b[${up}A\x1b[J` : length > 0 ? AGAIN : "";
      length = line.length;
      return start + line + (line.length % cols === 0 ? "\0" : " ");
    },
  };
}
const ABOVE = ["Above 1: setup's text.", "Above 2: setup's text.", PYTHON];
// the rows a text takes at a width when it is written there once, with nothing drawn again
const onScreen = (text: string, cols: number) => {
  const alone = wrapperOf(cols);
  alone.feed(text + "\r");
  return alone.screen().filter(row => row.length > 0);
};
const aboveRows = (cols: number) => onScreen(ABOVE.join("\r\n"), cols);

test("a line the installer on Windows draws again with its own way up and then on one row, as a download that starts again does, leaves the lines above it", () => {
  // a download cut and begun again counts from 0: its line goes from two rows back to one, at the box widths between the two lengths
  for (const glyph of ["", `${FRAMES[0]} `]) {
    for (let cols = glyph ? 58 : 56; cols <= (glyph ? 63 : 61); cols++) {
      const w = wrapperOf(cols);
      const program = windowsProgram(cols);
      w.feed(ABOVE.join("\r\n") + "\r\n");
      const lines = [...Array(20).keys()].map(n => `${glyph}${DOWNLOADING}: ${39 + (n % 3)} of 188 MB`)
        .concat([...Array(6).keys()].map(n => `${glyph}${DOWNLOADING}: ${n} of 188 MB`));
      for (const [n, line] of lines.entries()) {
        w.feed(program.draw(line));
        const above = aboveRows(cols);
        assert.deepEqual(w.screen().slice(0, above.length), above, `${glyph ? "setup" : "Settings"} at ${cols} cells, drawing ${n}`);
        assert.deepEqual(w.screen().slice(above.length), onScreen(line, cols), `${glyph ? "setup" : "Settings"} at ${cols} cells, drawing ${n}`);
      }
    }
  }
});

test("a line the installer on Windows draws again at every box width from 20 to 100 cells stands once, wherever the words wrap, and keeps the lines above it", () => {
  // the installer counts the rows of a line by its characters and the wrapper puts the words on rows by word: they differ at the narrowest boxes
  const counts = ["", ": 0 of 188 MB", ": 9 of 188 MB", ": 10 of 188 MB", ": 99 of 188 MB", ": 100 of 188 MB", ": 188 of 188 MB", ": 0 of 188 MB", ""];
  for (let cols = 20; cols <= 100; cols++) {
    const w = wrapperOf(cols);
    const program = windowsProgram(cols);
    w.feed(ABOVE.join("\r\n") + "\r\n");
    for (const [n, count] of counts.entries()) {
      const line = `${FRAMES[n % FRAMES.length]} ${DOWNLOADING}${count}`;
      w.feed(program.draw(line));
      const above = aboveRows(cols);
      assert.deepEqual(w.screen().slice(0, above.length), above, `at ${cols} cells, drawing ${n}`);
      assert.deepEqual(w.screen().slice(above.length), onScreen(line, cols), `at ${cols} cells, drawing ${n}`);
    }
  }
});

test("the box made wider or narrower while the installer on Windows draws a line again leaves the lines above it: the way up is the rows the line is on", () => {
  // the installer's own count is for the width it was told, and a line a box has changed width under stays on the rows it was written on
  for (const [from, to] of [[56, 64], [64, 56], [50, 70], [70, 50], [58, 60], [60, 58], [47, 51], [51, 47]]) {
    const w = wrapperOf(from);
    const program = windowsProgram(from);
    w.feed(ABOVE.join("\r\n") + "\r\n");
    const line = (count: number) => `${DOWNLOADING}: ${count} of 188 MB`;
    for (let n = 28; n < 32; n++) w.feed(program.draw(line(n)));
    const wrote = onScreen(line(31), from).length;           // the rows the line was written on
    w.resize(to);
    const after = w.text().length;
    const resized = windowsProgram(to);
    resized.draw(line(31));                // the installer, told the new width, counts the line it last drew
    w.feed(resized.draw(line(32)));
    const first = /\x1b\[(\d+)A/.exec(w.text().slice(after));
    assert.equal(first ? Number(first[1]) : 0, wrote - 1, `${from} to ${to} cells: the line was on ${wrote} rows`);
    // and from then on the line is on the rows of the new width
    for (let n = 33; n < 36; n++) {
      const mark = w.text().length;
      w.feed(resized.draw(line(n)));
      const up = /\x1b\[(\d+)A/.exec(w.text().slice(mark));
      const now = onScreen(line(n), to).length;
      assert.equal(up ? Number(up[1]) : 0, now - 1, `${from} to ${to} cells: the line is on ${now} rows`);
    }
  }
});

test("the installer's output on Windows drawn again at another box width, as the page does once it has ended, keeps its lines above the download line", () => {
  // a run made at 41 to 46 cells puts the plain first line on two rows, and its first count line goes up a row from it
  for (let ran = 36; ran <= 62; ran++) {
    const w = wrapperOf(ran);
    const program = windowsProgram(ran);
    w.feed(ABOVE.join("\r\n") + "\r\n");
    const lines = ["", ": 0 of 188 MB", ": 1 of 188 MB", ": 44 of 188 MB", ": 45 of 188 MB", ": 100 of 188 MB"];
    for (const [n, count] of lines.entries()) w.feed(program.draw(`${FRAMES[n % FRAMES.length]} ${DOWNLOADING}${count}`));
    w.feed(program.draw(READY));
    w.feed("\r\n");
    for (const shown of [36, 41, 46, 47, 51, 62, 80]) {
      const again = wrapperOf(shown);
      again.feed(w.sent());
      const plain = wrapperOf(shown);
      plain.feed(ABOVE.join("\r\n") + "\r\n" + READY + "\r\n");
      assert.deepEqual(again.screen(), plain.screen(), `run at ${ran} cells, shown at ${shown} cells`);
    }
  }
});

test("a way up that is not the installer's redraw of its line is left as it is", () => {
  // up and clear one line, a way up after a line end or in the middle of a line (no carriage return before it): not the redraw of the install line
  for (const sent of ["first\r\n\r\x1b[1A\x1b[2Ksecond ", "first\r\nsecond\n\x1b[1A\x1b[Jthird ", "first\r\nthird\x1b[1Afourth ", "first\r\n\x1b[2A\x1b[Jsecond "]) {
    const w = wrapperOf(80);
    w.feed(sent);
    assert.equal(w.text(), sent.replace(/ $/, ""), JSON.stringify(sent));
  }
});
