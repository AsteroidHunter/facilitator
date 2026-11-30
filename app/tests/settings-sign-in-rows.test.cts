// Settings, Default orchestrator: the rows that say whether Claude Code and Codex are signed in and, in the Mac app, open the
// app's sign-in box in the row (agentSignInRows, card-logic.js). the function is card-logic.js's own, run in a vm
// over stand-ins for the page's rows, the app's bridge and the shared box, and a clock the test moves; the pages'
// own wiring is checked in their sources. no browser, no app, no server, no sign-in
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
// the app's own words and numbers (desktop/electron/src/pure/setup.js), which the row's copies must equal
type SetupWords = { SIGN_IN_LAYOUT: Record<string, unknown>;
                    SIGN_IN_WORDS: { close: string; freePlan: string; waiting: Record<string, string>; failure: Record<string, string> } };
const { SIGN_IN_LAYOUT, SIGN_IN_WORDS }: SetupWords = require("../../desktop/electron/src/pure/setup");
// what the rows' code is given and gives back, as the page's own types name them (the tests' project does not read them)
type AgentSignInEntry = { name: string; label?: string; state: string; used?: boolean };
type AgentSignInMessage = { type: "signin-open" | "signin-reset"; title: string; lines: string[]; button: string; close?: string }
  | { type: "signin-data"; text: string } | { type: "signin-end"; ok: boolean; line: string; button?: string } | { type: "signin-close" };
type AgentSignInRowsApi = { read(): Promise<void>; close(): void; lines(): string[]; begin(name: string): void; press(): void; stop(): void; isOpen(): boolean };

const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
const CSS = readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const BLOCK = (() => {
  const from = LOGIC.indexOf("// ---- Settings, Default orchestrator: where each agent's sign-in stands");
  const to = LOGIC.indexOf("// ---- end of the agents' sign-in rows");
  assert.ok(from >= 0 && to > from, "the rows' code is not in card-logic.js");
  return LOGIC.slice(from, to);
})();
const settle = async () => { for (let n = 0; n < 30; n++) await new Promise(resolve => setImmediate(resolve)); };
type Fake = any;

// the room a Mac window of 1512 by 982 gives the section: the page's panes are 639 tall with 28 above and 40 below
const PANES = { clientHeight: 639, paddingTop: 28, paddingBottom: 40 };
const LAYOUT = { ...SIGN_IN_LAYOUT, FADE_MS: 5, DONE_HOLD_MS: 5 };
const BUTTON_ROW = 48;   // the box's button row with its 12px above: as tall as the shared box's sheet makes it

function stand(over: { bridge?: boolean; reduce?: boolean; panesHeight?: number; scrollHeight?: number; entries?: AgentSignInEntry[] | null; assets?: Fake; gemini?: boolean } = {}) {
  const { bridge: withBridge = true, reduce = false, panesHeight = PANES.clientHeight, scrollHeight = 1400 } = over;
  const log: string[] = [];
  const el = (name = "el"): Fake => {
    const listeners: Record<string, Function[]> = {};
    const e: Fake = { name, textContent: "", className: "", hidden: false, disabled: false, children: [] as Fake[], style: {} as Record<string, string>, focused: [] as unknown[],
      replaceChildren(...nodes: Fake[]) { e.children = nodes; },
      addEventListener(type: string, f: Function) { (listeners[type] ||= []).push(f); },
      click() { for (const f of listeners.click || []) f({}); },
      focus(options?: unknown) { e.focused.push(options); },
      text() { return e.children.length ? e.children.map((c: Fake) => c.textContent).join("") : e.textContent; },
      get offsetHeight() { return 0; } };
    return e;
  };
  // the section's scroller, its size and scroll
  const panes: Fake = { clientHeight: panesHeight, scrollTop: 0, scrollHeight, getBoundingClientRect: () => ({ top: 0 }) };
  // with gemini, a third row as the pages hold it: data-optional, and hidden until the board's answer lists it
  const rows: Fake[] = (over.gemini ? ["claude", "codex", "gemini"] : ["claude", "codex"]).map((name, i) => {
    const parts: Record<string, Fake> = { ".agentstate": el("state"), ".agentnote": el("note"), ".agentsignin": el("button"), ".agentslot": el("slot"), ".agentslotin": el("slotin") };
    parts[".agentnote"].hidden = true;
    parts[".agentsignin"].hidden = true;
    parts[".agentslot"].hidden = true;
    parts[".agentslot"].style.height = "0px";
    const top = 300 + i * 90;           // where each row's slot is in the scroller, with no scroll
    parts[".agentslot"].getBoundingClientRect = () => ({ top: top - panes.scrollTop });
    // the open height the row has: the gap, the box and the button's row under it, as they stand
    Object.defineProperty(parts[".agentslot"], "offsetHeight", { get: () => {
      const h = parts[".agentslot"].style.height;
      return parts[".agentslot"].hidden ? 0 : /^[\d.]+px$/.test(h) ? parseFloat(h) : parts[".agentslotin"].offsetHeight;
    } });
    Object.defineProperty(parts[".agentslotin"], "offsetHeight", { get: () => (parseFloat(parts[".agentslotin"].style.paddingTop) || 0) + (parseFloat(parts[".agentslotin"].box?.frame.style.height) || 0) + BUTTON_ROW });
    return { dataset: name === "gemini" ? { agent: name, optional: "" } : { agent: name }, hidden: name === "gemini", name, parts, querySelector: (sel: string) => parts[sel], closest: (sel: string) => (sel === ".sp-panes" ? panes : null), watched: false };
  });
  // the shared box, as the page gets it from the app: made in the host, drawn, written to, ended
  const boxes: Fake[] = [];
  const boxApi = {
    signInBox(host: Fake, options: Fake) {
      const frame = el("frame"), acts = el("acts"), tryButton = el("try");
      acts.querySelector = () => tryButton;
      tryButton.click = () => options.press({ cols: handle.box.term.cols, rows: handle.box.term.rows });
      const handle: Fake = { host, options, frame, acts, draws: [] as unknown[], writes: [] as string[], ends: [] as unknown[], focused: 0, refits: 0, told: 0,
        box: { term: { cols: 41, rows: 9 }, told() { handle.told += 1; } },
        draw(words: unknown) { handle.draws.push(words); }, write(text: string) { handle.writes.push(text); },
        end(message: unknown, focus?: boolean) { handle.ends.push([message, focus]); },
        focus() { handle.focused += 1; }, refit() { handle.refits += 1; return true; }, lines: () => ["a line"] };
      host.box = handle;
      boxes.push(handle);
      return handle;
    },
  };
  // the clock and the frames the page's motion asks for
  let now = 0;
  const frames: ((time: number) => void)[] = [];
  const resizes: Function[] = [];
  const appended: Fake[] = [];
  const win: Fake = {
    matchMedia: (q: string) => ({ matches: reduce && q.includes("reduce") }),
    getComputedStyle: () => ({ paddingTop: PANES.paddingTop + "px", paddingBottom: PANES.paddingBottom + "px" }),
    requestAnimationFrame: (f: (time: number) => void) => { frames.push(f); },
    performance: { now: () => now }, setTimeout, addEventListener: (type: string, f: Function) => { if (type === "resize") resizes.push(f); },
  };
  const doc: Fake = {
    querySelectorAll: () => rows, createElement: (tag: string) => el(tag), createTextNode: (text: string) => ({ textContent: text }),
    head: { appendChild: (node: Fake) => { appended.push(node); log.push("append " + node.name); if (node.textContent === "BOX-JS") win.FacilitatorSignInBox = boxApi; } },
  };
  // the app's bridge, with what was asked of it
  const calls: { name: string; args: unknown[] }[] = [];
  let listen: (m: AgentSignInMessage) => void = () => {};
  const answers = { begin: "opening" as string, assets: over.assets === undefined ? { xtermJs: "XTERM-JS", xtermCss: "XTERM-CSS", boxJs: "BOX-JS", boxCss: "BOX-CSS", layout: LAYOUT } : over.assets };
  const bridge: Fake = { on: (f: (m: AgentSignInMessage) => void) => { listen = f; } };
  for (const n of ["assets", "begin", "start", "write", "resize", "again", "stop", "closed", "open"])
    bridge[n] = (...args: unknown[]) => { calls.push({ name: n, args }); return Promise.resolve(n === "assets" ? answers.assets : n === "begin" ? answers.begin : true); };
  // the page's reading of the board
  let board: AgentSignInEntry[] | null = over.entries === undefined ? [{ name: "claude", label: "Claude Code", state: "signed-out", used: true }, { name: "codex", label: "Codex", state: "ok", used: true }] : over.entries;
  let reads = 0;
  const focusPage: Fake = { count: 0 };
  const context = vm.createContext({ document: doc, window: win, console, Promise, Number, Math, parseFloat, Object, Array, Error, ResizeObserver: class { observe(e: Fake) { e.watched = true; } } });
  vm.runInContext(BLOCK + "\nthis.agentSignInRows = agentSignInRows; this.agentSignInLine = agentSignInLine; this.AGENT_SIGN_IN_WORDS = AGENT_SIGN_IN_WORDS;", context);
  const api = context.agentSignInRows({
    read: () => { reads += 1; return Promise.resolve(board === null ? null : { agents: board }); },
    bridge: withBridge ? bridge : null, focusPage: () => { focusPage.count += 1; }, doc, win,
  }) as AgentSignInRowsApi;
  // run the frames the page asked for until it asks for no more, the clock moving 16ms each time
  const play = async (ms = 1000) => {
    const end = now + ms;
    while (frames.length && now < end) {
      now += 16;
      const batch = frames.splice(0);
      for (const f of batch) f(now);
      await settle();
    }
  };
  const said = (name: string) => calls.filter(c => c.name === name);
  const slot = (name: string) => rows.find(r => r.name === name)!.parts[".agentslot"];
  const parts = (name: string) => rows.find(r => r.name === name)!.parts;
  return { api, rows, panes, boxes, calls, said, send: (m: AgentSignInMessage) => listen(m), play, settle, answers, win, doc, appended, resizes, frames,
           setBoard(next: AgentSignInEntry[] | null) { board = next; }, reads: () => reads, focusPage, slot, parts, log, context, setNow(n: number) { now = n; } };
}
const OPEN_CLAUDE: AgentSignInMessage = { type: "signin-open", title: "Sign in to Claude Code", lines: [SIGN_IN_WORDS.waiting.claude, SIGN_IN_WORDS.freePlan], button: "Open the page again", close: "Close the sign-in" };

test("each state's words, on the Mac app and on a page with no app: a signed-in line has its tick, and only the app has Sign in", async () => {
  const entries: AgentSignInEntry[] = [{ name: "claude", state: "signed-out", used: true }, { name: "codex", state: "ok", used: true }];
  const app = stand({ entries });
  assert.equal(app.parts("claude")[".agentstate"].text(), "", "until the first answer a row shows its name alone");
  assert.equal(app.parts("claude")[".agentsignin"].hidden, true);
  await app.api.read();
  assert.equal(app.parts("claude")[".agentstate"].text(), "Not signed in");
  assert.equal(app.parts("claude")[".agentsignin"].hidden, false);
  assert.equal(app.parts("claude")[".agentsignin"].textContent, "Sign in");
  assert.equal(app.parts("claude")[".agentnote"].hidden, true, "the app has the sign-in, so no line saying to use the app");
  assert.equal(app.parts("codex")[".agentstate"].text(), "✓ Signed in with your ChatGPT account");
  assert.equal(app.parts("codex")[".agentstate"].children[0].className, "tick");
  assert.equal(app.parts("codex")[".agentsignin"].hidden, true, "no Sign in on a signed-in row");
  // a browser or the phone: the state alone, and the one line under a row that is not signed in
  const page = stand({ entries, bridge: false });
  await page.api.read();
  assert.equal(page.parts("claude")[".agentstate"].text(), "Not signed in");
  assert.equal(page.parts("claude")[".agentsignin"].hidden, true);
  assert.equal(page.parts("claude")[".agentnote"].hidden, false);
  assert.equal(page.parts("claude")[".agentnote"].textContent, "Sign in from Settings in the Facilitator app on your Mac.");
  assert.equal(page.parts("codex")[".agentnote"].hidden, true, "a signed-in row has no line under it");
  page.setBoard([{ name: "claude", state: "ok", used: true }, { name: "codex", state: "signed-out", used: true }]);
  await page.api.read();
  assert.equal(page.parts("claude")[".agentstate"].text(), "✓ Signed in with your Claude account");
  assert.equal(page.parts("claude")[".agentnote"].hidden, true);
  assert.equal(page.parts("codex")[".agentnote"].hidden, false);
});

test("an agent signed in another way, with an API key, or that could not be read gets setup's own approved line, with Sign in in the app", async () => {
  const s = stand({ entries: [{ name: "claude", state: "other-way", used: true }, { name: "codex", state: "api-key", used: true }] });
  await s.api.read();
  assert.equal(s.parts("claude")[".agentstate"].text(), SIGN_IN_WORDS.failure.claudeOtherWay);
  assert.equal(s.parts("codex")[".agentstate"].text(), SIGN_IN_WORDS.failure.codexApiKey);
  assert.equal(s.parts("claude")[".agentsignin"].hidden, false);
  assert.equal(s.parts("codex")[".agentsignin"].hidden, false);
  s.setBoard([{ name: "claude", state: "unread", used: true }, { name: "codex", state: "other-way", used: true }]);
  await s.api.read();
  assert.equal(s.parts("claude")[".agentstate"].text(), SIGN_IN_WORDS.failure.unread);
  assert.equal(s.parts("codex")[".agentstate"].text(), SIGN_IN_WORDS.failure.codexOtherWay);
  // on a page with no app the line stays, and the one line about the app stands under it
  const page = stand({ bridge: false, entries: [{ name: "claude", state: "other-way", used: true }, { name: "codex", state: "ok", used: true }] });
  await page.api.read();
  assert.equal(page.parts("claude")[".agentstate"].text(), SIGN_IN_WORDS.failure.claudeOtherWay);
  assert.equal(page.parts("claude")[".agentnote"].hidden, false);
});

test("the row's four reused lines equal setup's approved words, and the new ones are the drafts", () => {
  const s = stand();
  const words = s.context.AGENT_SIGN_IN_WORDS;
  assert.equal(words.codexApiKey, SIGN_IN_WORDS.failure.codexApiKey);
  assert.equal(words.claudeOtherWay, SIGN_IN_WORDS.failure.claudeOtherWay);
  assert.equal(words.codexOtherWay, SIGN_IN_WORDS.failure.codexOtherWay);
  assert.equal(words.unread, SIGN_IN_WORDS.failure.unread);
  assert.equal(words.notStarted, SIGN_IN_WORDS.failure.notStarted);
  assert.deepEqual({ signIn: words.signIn, notSignedIn: words.notSignedIn, claude: words.signedIn.claude, codex: words.signedIn.codex, noApp: words.noApp },
    { signIn: "Sign in", notSignedIn: "Not signed in", claude: "Signed in with your Claude account", codex: "Signed in with your ChatGPT account",
      noApp: "Sign in from Settings in the Facilitator app on your Mac." });
  assert.equal(SIGN_IN_WORDS.close, "Close the sign-in");
});

test("an agent the board does not use gets its row, and Sign in even when it is signed in already, which turns it on; a used one signed in has none", async () => {
  const s = stand({ entries: [{ name: "claude", state: "ok", used: false }, { name: "codex", state: "ok", used: true }] });
  await s.api.read();
  assert.equal(s.parts("claude")[".agentstate"].text(), "✓ Signed in with your Claude account");
  assert.equal(s.parts("claude")[".agentsignin"].hidden, false);
  assert.equal(s.parts("codex")[".agentsignin"].hidden, true);
  // pressed: the app says it is signed in already (and has turned it on): the row is signed in, the button goes, and the board is read again
  s.answers.begin = "ok";
  s.setBoard([{ name: "claude", state: "ok", used: true }, { name: "codex", state: "ok", used: true }]);   // as the board answers once the operator has turned it on
  const before = s.reads();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  assert.deepEqual(s.said("begin").map(c => c.args), [["claude"]]);
  assert.equal(s.parts("claude")[".agentsignin"].hidden, true);
  assert.equal(s.reads(), before + 1);
  assert.equal(s.api.isOpen(), false);
  assert.equal(s.boxes.length, 0, "no box for an agent that is signed in");
});

test("the button says Turn on only for an agent that is signed in and not used; every other state keeps Sign in", async () => {
  const s = stand({ entries: [{ name: "claude", state: "ok", used: false }, { name: "codex", state: "signed-out", used: false }] });
  await s.api.read();
  assert.equal(s.parts("claude")[".agentsignin"].hidden, false);
  assert.equal(s.parts("claude")[".agentsignin"].textContent, "Turn on", "signed in and not used: pressing turns the agent on");
  assert.equal(s.parts("codex")[".agentsignin"].hidden, false);
  assert.equal(s.parts("codex")[".agentsignin"].textContent, "Sign in", "not signed in, used or not: Sign in");
  // the other states, each with Sign in
  for (const state of ["signed-out", "other-way", "api-key", "unread"]) {
    for (const used of [true, false, undefined]) {
      s.setBoard([{ name: "claude", state, used }, { name: "codex", state, used }]);
      await s.api.read();
      assert.equal(s.parts("claude")[".agentsignin"].textContent, "Sign in", `${state}, used ${used}`);
    }
  }
  // signed in and used has no button; an entry that does not say whether it is used is not "not used"
  s.setBoard([{ name: "claude", state: "ok", used: true }, { name: "codex", state: "ok" }]);
  await s.api.read();
  assert.equal(s.parts("claude")[".agentsignin"].hidden, true);
  assert.equal(s.parts("codex")[".agentsignin"].hidden, true);
  // the press that turns it on: the label goes with the button, and the words are one entry
  const words = s.context.AGENT_SIGN_IN_WORDS;
  assert.equal(words.turnOn, "Turn on");
  assert.equal(words.signIn, "Sign in");
});

test("the board is read when asked and never while a box is open; an answer that comes late over a newer one, or after a box opened, is dropped", async () => {
  const s = stand();
  await s.api.read();
  assert.equal(s.reads(), 1);
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.settle();
  await s.api.read();
  assert.equal(s.reads(), 1, "no reading while a box is open");
  // a read that fails keeps what the rows show
  const f = stand({ entries: null });
  await f.api.read();
  assert.equal(f.parts("claude")[".agentstate"].text(), "");
});

test("the first Sign in puts xterm's and the box's files into the page once: a style element, then the two scripts; the second sign-in adds nothing", async () => {
  const s = stand();
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  assert.deepEqual(s.said("assets").length, 1);
  assert.deepEqual(s.log, ["append style", "append script", "append script"]);
  assert.equal(s.appended[0].textContent, "XTERM-CSS\nBOX-CSS");
  assert.deepEqual([s.appended[1].textContent, s.appended[2].textContent], ["XTERM-JS", "BOX-JS"]);
  s.send(OPEN_CLAUDE);
  await s.settle();
  await s.play();
  s.send({ type: "signin-end", ok: true, line: "✓ Signed in to Claude Code." });
  s.send({ type: "signin-close" });
  await s.play();
  await s.settle();
  s.parts("claude")[".agentsignin"].hidden = false;
  s.setBoard([{ name: "claude", state: "signed-out", used: true }, { name: "codex", state: "ok", used: true }]);
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  assert.equal(s.said("assets").length, 1, "the files are asked for once");
  assert.equal(s.appended.length, 3);
});

test("the box opens under the agent's name: its height is 52 percent of the section's room, at least 186; the row grows by the open height, the section scrolls the button into view, and the program starts only then", async () => {
  const s = stand();
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  assert.deepEqual(s.said("begin").map(c => c.args), [["claude"]]);
  assert.equal(s.said("start").length, 0);
  s.send(OPEN_CLAUDE);
  await s.settle();
  const box = s.boxes[0];
  // made in the row's own slot, as tall as 52 percent of 639 less its 68 of padding, and counted before its words are drawn
  assert.strictEqual(box.host, s.parts("claude")[".agentslotin"]);
  assert.equal(box.frame.style.height, Math.round(0.52 * (639 - 28 - 40)) + "px");
  assert.equal(box.frame.style.height, "297px");
  assert.equal(s.parts("claude")[".agentslotin"].style.paddingTop, "16px");
  assert.equal(box.refits >= 1 && box.draws.length === 1, true);
  assert.deepEqual({ ...box.draws[0] }, { type: "signin-open", title: "Sign in to Claude Code", lines: OPEN_CLAUDE.type === "signin-open" ? OPEN_CLAUDE.lines : [], button: "Open the page again", close: "Close the sign-in" });
  assert.equal(s.slot("claude").hidden, false);
  assert.equal(s.slot("claude").style.height, "0px", "the row is closed, and clips the box, while it is made");
  assert.equal(s.slot("claude").style.overflow, "hidden");
  const opened = 16 + 297 + BUTTON_ROW;
  // the row grows on the app's curve, frame by frame, to the open height; the other row does not move
  s.setNow(0);
  await s.play(120);
  const mid = parseFloat(s.slot("claude").style.height);
  assert.ok(mid > 0 && mid < opened, String(mid));
  assert.equal(s.slot("codex").hidden, true);
  assert.equal(s.said("start").length, 0, "nothing starts while the row is moving");
  await s.play();
  // the section scrolls just far enough that the box and its button come into view, SCROLL_MARGIN_PX under the button
  const top = 300, bottom = top + opened + 14, visible = 639;
  assert.equal(s.panes.scrollTop, Math.min(bottom - visible, 1400 + opened - visible));
  assert.ok(s.panes.scrollTop > 0);
  // once open the slot stops clipping, so the box's shadow shows, and grows with what is in it
  assert.equal(s.slot("claude").style.height, "auto");
  assert.equal(s.slot("claude").style.overflow, "");
  assert.deepEqual(JSON.parse(JSON.stringify(s.said("start").map(c => c.args))), [[{ cols: 41, rows: 9 }]]);
  assert.ok(box.focused >= 1, "the terminal takes the focus once the row has opened");
  assert.equal(box.told, 1);
});

test("a small window gives the box its least height, 186, and a row near the top needs no scroll", async () => {
  const s = stand({ panesHeight: 300 });
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.settle();
  assert.equal(s.boxes[0].frame.style.height, "186px");
  const big = stand({ panesHeight: 2000, scrollHeight: 2000 });
  await big.api.read();
  big.parts("claude")[".agentsignin"].click();
  await big.settle();
  big.send(OPEN_CLAUDE);
  await big.settle();
  await big.play();
  assert.equal(big.panes.scrollTop, 0, "the button was in view already");
});

test("while a box is open both rows' Sign in are disabled, and a second press does nothing; they come back when it closes", async () => {
  const s = stand({ entries: [{ name: "claude", state: "signed-out", used: true }, { name: "codex", state: "signed-out", used: true }] });
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  assert.equal(s.parts("codex")[".agentsignin"].disabled, true);
  assert.equal(s.parts("claude")[".agentsignin"].disabled, true);
  s.parts("codex")[".agentsignin"].click();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  assert.equal(s.said("begin").length, 1);
  s.send(OPEN_CLAUDE);
  await s.play();
  s.api.stop();
  await s.play();
  await s.settle();
  assert.equal(s.parts("codex")[".agentsignin"].disabled, false);
  assert.equal(s.parts("claude")[".agentsignin"].disabled, false);
});

test("the program's output, the next run's words and the failure line go to the box; a failure leaves the row as it was, with Try again focused by the box", async () => {
  const s = stand();
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.play();
  const box = s.boxes[0];
  s.send({ type: "signin-data", text: "Opening browser…\r\n" });
  assert.deepEqual(box.writes, ["Opening browser…\r\n"]);
  s.send({ type: "signin-end", ok: false, line: "⚠ Claude Code is not signed in yet.", button: "Try again" });
  assert.deepEqual(JSON.parse(JSON.stringify(box.ends.map((e: Fake) => e[0]))), [{ type: "signin-end", ok: false, line: "⚠ Claude Code is not signed in yet.", button: "Try again" }]);
  assert.equal(s.parts("claude")[".agentstate"].text(), "Not signed in");
  s.send({ ...OPEN_CLAUDE, type: "signin-reset" });
  assert.equal(box.draws.length, 2);
  assert.ok(box.focused >= 2);
  // Try again's press goes to the app with the box's cells
  s.boxes[0].options.press({ cols: 41, rows: 9 });
  assert.deepEqual(JSON.parse(JSON.stringify(s.said("again").map(c => c.args))), [[{ cols: 41, rows: 9 }]]);
  // keys, the new size and a link go to the app
  box.options.keys("x");
  box.options.size(50, 10);
  box.options.open("https://claude.com/x");
  assert.deepEqual([s.said("write")[0].args, s.said("resize")[0].args, s.said("open")[0].args], [["x"], [50, 10], ["https://claude.com/x"]]);
});

test("signed in: the row says so at that moment, the done line shows, then the row closes on the same curve without scrolling back, the app is told, and the board is read again", async () => {
  const s = stand();
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.play();
  const scrolled = s.panes.scrollTop;
  const reads = s.reads();
  s.send({ type: "signin-end", ok: true, line: "✓ Signed in to Claude Code." });
  assert.equal(s.parts("claude")[".agentstate"].text(), "✓ Signed in with your Claude account");
  assert.equal(s.parts("claude")[".agentsignin"].hidden, true);
  assert.equal(s.said("closed").length, 0);
  s.send({ type: "signin-close" });
  await s.settle();
  assert.equal(s.slot("claude").style.overflow, "hidden");
  await s.play(100);
  const mid = parseFloat(s.slot("claude").style.height);
  assert.ok(mid > 0 && mid < 361, String(mid));
  await s.play();
  await s.settle();
  assert.equal(s.slot("claude").hidden, true);
  assert.equal(s.slot("claude").style.height, "0px");
  assert.equal(s.panes.scrollTop, scrolled, "the section is not scrolled back");
  assert.equal(s.said("closed").length, 1, "the app is told the row has shrunk");
  assert.equal(s.said("stop").length, 0);
  assert.equal(s.api.isOpen(), false);
  assert.equal(s.reads(), reads + 1);
  assert.equal(s.focusPage.count, 1, "the signed-in row has no Sign in, so the focus goes to the page");
});

test("the x stops the sign-in, closes the row, and leaves the focus on Sign in, which is still there; the app is not told closed", async () => {
  const s = stand();
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.play();
  s.boxes[0].options.close();
  await s.settle();
  assert.equal(s.said("stop").length, 1);
  await s.play();
  await s.settle();
  assert.equal(s.slot("claude").hidden, true);
  assert.equal(s.said("closed").length, 0);
  assert.equal(s.parts("claude")[".agentstate"].text(), "Not signed in");
  assert.equal(s.parts("claude")[".agentsignin"].focused.length, 1, "the focus goes to the row's Sign in");
  assert.equal(s.focusPage.count, 0);
  // the x pressed while the row is still opening ends it at once
  const t = stand();
  await t.api.read();
  t.parts("claude")[".agentsignin"].click();
  await t.settle();
  t.send(OPEN_CLAUDE);
  await t.play(40);
  t.boxes[0].options.close();
  await t.settle();
  assert.equal(t.slot("claude").hidden, true);
  await t.play();
  assert.equal(t.slot("claude").hidden, true, "the opening motion did not go on");
  assert.equal(t.said("start").length, 0, "and the program was never started");
  assert.equal(t.said("stop").length, 1);
});

test("Settings closing ends a sign-in at once, with no motion, and leaves the row closed as it was before Sign in", async () => {
  const s = stand();
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.play();
  s.api.close();
  assert.equal(s.said("stop").length, 1);
  assert.equal(s.slot("claude").hidden, true);
  assert.equal(s.slot("claude").style.height, "0px");
  assert.equal(s.api.isOpen(), false);
  assert.equal(s.parts("claude")[".agentstate"].text(), "Not signed in");
  assert.equal(s.parts("claude")[".agentsignin"].disabled, false);
  assert.equal(s.frames.length, 0, "nothing was left moving");
  // a close with nothing open does nothing
  s.api.close();
  assert.equal(s.said("stop").length, 1);
  // Settings closed before the app answered Sign in: whatever it opens is ended
  const t = stand();
  await t.api.read();
  t.parts("claude")[".agentsignin"].click();
  t.api.close();
  await t.settle();
  assert.equal(t.said("stop").length >= 1, true);
  assert.equal(t.boxes.length, 0);
});

test("with Reduce motion nothing travels: the row takes its open height at once and the box fades in, and out on closing", async () => {
  const s = stand({ reduce: true });
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.settle();
  await new Promise(done => setTimeout(done, 30));
  await s.settle();
  const box = s.boxes[0];
  assert.equal(s.frames.length, 0, "no frame was asked for");
  assert.equal(s.slot("claude").style.height, "auto", "the row is at its open height");
  assert.equal(box.frame.style.transition, "opacity 5ms linear");
  assert.equal(box.frame.style.opacity, "1");
  assert.equal(s.said("start").length, 1);
  s.send({ type: "signin-close" });
  await s.settle();
  assert.equal(box.frame.style.opacity, "0", "it fades out first");
  await new Promise(done => setTimeout(done, 30));
  await s.settle();
  assert.equal(s.slot("claude").hidden, true);
  assert.equal(s.frames.length, 0);
  assert.equal(box.frame.style.opacity, "", "and is whole for next time");
});

test("a window resized while the box is open measures it again at once, with no motion; one that is not showing is left as it was", async () => {
  const s = stand();
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.play();
  const box = s.boxes[0];
  const refits = box.refits;
  s.panes.clientHeight = 500;
  for (const f of s.resizes) f();
  assert.equal(box.frame.style.height, Math.round(0.52 * (500 - 68)) + "px");
  assert.ok(box.refits > refits);
  assert.equal(s.frames.length, 0);
  const kept = box.frame.style.height;
  s.panes.clientHeight = 0;
  for (const f of s.resizes) f();
  assert.equal(box.frame.style.height, kept, "a section not showing is not measured");
  assert.equal(s.rows[0].watched, true, "the row is watched, so a section shown again is measured");
});

test("an app that cannot hand over its files, or says no, shows the sign-in could not start in the row; another row is still free", async () => {
  const s = stand({ assets: null });
  await s.api.read();
  s.parts("claude")[".agentsignin"].click();
  await s.settle();
  assert.equal(s.parts("claude")[".agentstate"].text(), SIGN_IN_WORDS.failure.notStarted);
  assert.equal(s.api.isOpen(), false);
  assert.equal(s.parts("claude")[".agentsignin"].disabled, false);
  assert.equal(s.said("begin").length, 0);
  // busy: another sign-in is running; the row is as it was
  const b = stand();
  await b.api.read();
  b.answers.begin = "busy";
  b.parts("claude")[".agentsignin"].click();
  await b.settle();
  assert.equal(b.api.isOpen(), false);
  assert.equal(b.parts("claude")[".agentstate"].text(), "Not signed in");
  assert.equal(b.boxes.length, 0);
});

test("a message when no sign-in is open is dropped, and the test channel's hooks read the box, press Sign in and the box's button, and stop", async () => {
  const s = stand();
  await s.api.read();
  s.send({ type: "signin-data", text: "stray" });
  s.send(OPEN_CLAUDE);
  await s.settle();
  assert.equal(s.boxes.length, 0);
  assert.equal(s.api.lines().length, 0);
  s.api.begin("claude");
  await s.settle();
  s.send(OPEN_CLAUDE);
  await s.play();
  assert.deepEqual(s.api.lines(), ["a line"]);
  s.api.press();
  assert.equal(s.said("again").length, 1);
  s.api.stop();
  assert.equal(s.said("stop").length, 1);
});

test("the pages are wired: Mac reads on opening on Default orchestrator and on a press on it, ends a sign-in as Settings closes, and takes the bridge only where the app has one; the phone has no bridge", () => {
  const mac = readFileSync(path.join(ROOT, "ts", "pages", "board", "5-board.ts"), "utf8");
  assert.match(mac, /const signIns = agentSignInRows\(\{\s*read: \(\) => fetch\("\/agent-sign-ins"\)/);
  assert.match(mac, /bridge: \(window\.facilitatorApp && window\.facilitatorApp\.signIn\) \|\| null/);
  assert.match(mac, /if \(view\.page\.shows\("agents"\)\) signIns\.read\(\);/);
  assert.match(mac, /onSection\(id\)\{ if \(id === "agents"\) signIns\.read\(\); \}/);
  assert.match(mac, /onClose\(\)\{\s*signIns\.close\(\);/);
  const phone = readFileSync(path.join(ROOT, "ts", "pages", "phone", "6-phone.ts"), "utf8");
  assert.match(phone, /agentSignInRows\(\{ read: \(\) => fetch\("\/agent-sign-ins"\)/);
  assert.doesNotMatch(phone.slice(phone.indexOf("agentSignInRows"), phone.indexOf("agentSignInRows") + 400), /bridge|facilitatorApp/);
  assert.match(phone, /querySelector\('#setpage \.sp-item\[data-section="agents"\]'\)\?\.addEventListener\("click", \(\) => \{ signIns\.read\(\); \}\)/);
  // and the built pages carry what the sources do
  assert.ok(MAC.includes('fetch("/agent-sign-ins")') && PHONE.includes('fetch("/agent-sign-ins")'));
});

test("both pages hold the two agents' rows above Harness in Default orchestrator, with the parts the rows' code finds, and the sheet gives them their look and the black outline", () => {
  for (const [page, name] of [[MAC, "Mac"], [PHONE, "phone"]] as const) {
    const from = page.indexOf('<div data-section="agents"');
    const section = page.slice(from, page.indexOf('<div data-section="', from + 10));
    for (const agent of ["claude", "codex"]) {
      assert.match(section, new RegExp(`<div class="setrow agentrow" id="setagent-${agent}" data-agent="${agent}">\\s*<div class="agenttop">\\s*<div class="setlabel"><span>${agent === "claude" ? "Claude Code" : "Codex"}</span>\\s*<small class="agentstate" role="status" aria-live="polite"></small>\\s*<small class="agentnote" hidden></small></div>\\s*<button type="button" class="sp-btn agentsignin" hidden></button>\\s*</div>\\s*<div class="agentslot" hidden><div class="agentslotin"></div></div>\\s*</div>`), `${name} ${agent}`);
    }
    assert.ok(section.indexOf("setagent-claude") < section.indexOf("setagent-codex") && section.indexOf("setagent-codex") < section.indexOf('id="setharness"'), name);
  }
  assert.match(CSS, /\.sp-pane \.setrow\.agentrow\{display:block\}/);
  assert.match(CSS, /\.agentsignin:focus-visible\{outline:2px solid var\(--ink\); outline-offset:2px\}/);
  assert.match(CSS, /\.agentsignin\{[^}]*outline:none/);
  assert.match(CSS, /\.agentstate \.tick\{color:var\(--green\)\}/);
  assert.doesNotMatch(CSS.slice(CSS.indexOf(".sp-pane .setrow.agentrow"), CSS.indexOf(".sp-btn:disabled{opacity:.6")), /#432BFF/i);
  // the row's words live in card-logic.js, none in the pages' markup
  assert.doesNotMatch(MAC.slice(MAC.indexOf('id="setagent-claude"'), MAC.indexOf('id="setharness"')), />Sign in<|Not signed in|Signed in/);
});

test("the board's block caret is never given to the hidden field the box's terminal types through, which draws its own cursor", () => {
  // the Mac page's own trackable, as built into index.html, run over stand-ins for the focused element
  const from = MAC.indexOf("  const trackable = el => {");
  assert.ok(from >= 0, "the block caret's trackable is not in index.html");
  const source = MAC.slice(from, MAC.indexOf("\n  };", from) + 5);
  const context = vm.createContext({});
  const trackable = vm.runInContext("(() => {\n" + source + "\nreturn trackable;\n})()", context) as (el: unknown) => unknown;
  const field = (tagName: string, inTerminal: boolean) => ({ nodeType: 1, tagName,
    closest: (sel: string) => (sel === ".xterm" && inTerminal ? {} : null) });
  const terminal = field("TEXTAREA", true), composer = field("TEXTAREA", false);
  assert.equal(trackable(terminal), null, "the terminal's hidden field takes the block, which stays behind once the terminal hides its cursor");
  assert.equal(trackable(composer), composer, "a page's own text field lost the block");
});

test("the Gemini row is optional: hidden until the board's answer lists it, then it shows its state, with no Sign in and no line about the app, on the Mac app and on a page", async () => {
  const two: AgentSignInEntry[] = [{ name: "claude", state: "ok", used: true }, { name: "codex", state: "signed-out", used: true }];
  for (const bridge of [true, false]) {
    const s = stand({ gemini: true, bridge, entries: two });
    const row = s.rows.find((r: Fake) => r.name === "gemini");
    assert.equal(row.hidden, true, "hidden before any answer");
    await s.api.read();
    assert.equal(row.hidden, true, "an answer that does not list it leaves it hidden");
    assert.equal(s.parts("claude")[".agentstate"].text(), "✓ Signed in with your Claude account");
    assert.equal(s.parts("codex")[".agentstate"].text(), "Not signed in");
    assert.equal(s.parts("codex")[".agentsignin"].hidden, !bridge, "Claude Code's and Codex's rows are as they were");
    const words: Record<string, string> = { missing: "Not installed", old: "Needs an update: run agy update in Terminal",
      unread: "Facilitator could not check the sign-in." };
    for (const state of Object.keys(words)) {
      s.setBoard([...two, { name: "gemini", label: "Antigravity CLI", state, used: true }]);
      await s.api.read();
      assert.equal(row.hidden, false, state + " lists the row");
      assert.equal(s.parts("gemini")[".agentstate"].text(), words[state], state);
      assert.equal(s.parts("gemini")[".agentsignin"].hidden, true, "no Sign in on the Gemini row, " + state);
      assert.equal(s.parts("gemini")[".agentnote"].hidden, true, "no line about the app on the Gemini row, " + state);
    }
    // an agent signed in and not used would have Sign in as Turn on on a mandatory row; an optional row never does
    s.setBoard([...two, { name: "gemini", state: "ok", used: false }]);
    await s.api.read();
    assert.equal(s.parts("gemini")[".agentsignin"].hidden, true);
    // listed no more: hidden again
    s.setBoard(two);
    await s.api.read();
    assert.equal(row.hidden, true, "a later answer that leaves it out hides it again");
  }
});

test("both pages hold the Gemini row hidden, after Codex's and above Harness, and the sheet makes hidden win over the row's display", () => {
  for (const [page, name] of [[MAC, "Mac"], [PHONE, "phone"]] as const) {
    const from = page.indexOf('<div data-section="agents"');
    const section = page.slice(from, page.indexOf('<div data-section="', from + 10));
    assert.match(section, /<div class="setrow agentrow" id="setagent-gemini" data-agent="gemini" data-optional hidden>/, name);
    assert.ok(section.indexOf("setagent-codex") < section.indexOf("setagent-gemini") && section.indexOf("setagent-gemini") < section.indexOf('id="setharness"'), name);
    assert.equal((section.match(/class="setrow agentrow"/g) || []).length, 3, name);
  }
  assert.match(CSS, /\.sp-pane \.setrow\.agentrow\[hidden\]\{display:none\}/);
  assert.ok(CSS.indexOf(".sp-pane .setrow.agentrow{display:block}") < CSS.indexOf(".sp-pane .setrow.agentrow[hidden]{display:none}"));
});
