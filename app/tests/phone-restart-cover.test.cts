// The phone page while the board restarts, and when the page's own files change
// under it (m.html, THE BOARD RESTARTING). The white screen over the whole page
// says "Your board is restarting…" after two readings in a row the board did not
// answer, never after one, and when an answered reading names another run of
// the board; it goes when a reading is answered, once it has stood a second. A
// new mark of the page's files reloads the page once nothing is being typed, no
// input method is composing and no reply box listens, after "Facilitator was
// updated. Reloading…", and only once for each new mark; a new version waits for
// a listening too, and both go ahead once its words have landed. Its words stand
// a sentence to a line with the card's spinner beside the last, turning while the
// screen is up and until it has faded; in the Mac's narrow view it stays in the
// card, on one line with no spinner. The first tests run the page's functions and
// its listeners on their own; one runs its reading code (the block from "reading
// the board" up to resume()) against answers this test writes, so what is
// checked is what a reading does; the last two run the reloads with the page's
// speech to text wiring on dictation.js itself. Every clock is the test's own.
// No browser and no server, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const HTML = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const RESTART = "Your board is restarting…";
const UPDATED = "Facilitator was updated. Reloading…";

function between(text: string, from: string, to: string){
  const a = text.indexOf(from), b = text.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `m.html has no block from ${from}`);
  return text.slice(a, b);
}
// the page's listeners for the cover and the reload, the block that ends the
// page's script beside its live line
function listenerBlock(){
  const head = "// ---- the board restarting, and the page's own new code";
  const a = HTML.indexOf(head);
  assert.ok(a >= 0, "m.html has no listeners for the cover");
  return HTML.slice(a, HTML.indexOf("\n}\n", a) + 2);
}

type Listener = (e: FakeEvent) => void;
interface FakeEvent { type: string; prevented: boolean; stopped: boolean; preventDefault(): void; stopPropagation(): void }
function event(type: string): FakeEvent{
  return { type, prevented: false, stopped: false,
    preventDefault(){ this.prevented = true; }, stopPropagation(){ this.stopped = true; } };
}
function clock(){
  let now = 1_000_000, next = 1;
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  return {
    now: () => now,
    setTimeout(fn: () => void, ms = 0){ const id = next++; timers.set(id, { at: now + Math.max(0, ms), fn }); return id; },
    clearTimeout(id?: number | null){ if (id != null) timers.delete(id); },
    setInterval(fn: () => void, ms = 0){ const id = next++; timers.set(id, { at: now + Math.max(1, ms), fn, every: Math.max(1, ms) }); return id; },
    clearInterval(id?: number | null){ if (id != null) timers.delete(id); },
    running: () => timers.size,
    advance(ms: number){
      const end = now + ms;
      for (;;){
        let due: [number, { at: number; fn: () => void; every?: number }] | null = null;
        for (const entry of timers) if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
        if (!due) break;
        if (due[1].every) due[1].at += due[1].every; else timers.delete(due[0]);
        now = due[1].at - (due[1].every || 0);
        due[1].fn();
      }
      now = end;
    },
  };
}

// the few parts of the page's markup the cover's code makes and moves: an element
// with its classes, its data, its words and the elements in it
type FakeNode = {
  tag: string; className: string; text: string; kids: FakeNode[]; parent: FakeNode | null;
  dataset: Record<string, string>; on: Record<string, Listener>;
  classList: { add(k: string): void; remove(k: string): void; contains(k: string): boolean; toggle(k: string, on?: boolean): void };
  readonly firstElementChild: FakeNode | null; readonly lastElementChild: FakeNode | null;
  replaceChildren(...kids: FakeNode[]): void; prepend(kid: FakeNode): void; insertBefore(kid: FakeNode, before: FakeNode | null): void;
  addEventListener(type: string, fn: Listener): void;
};
function node(tag: string, className = "", text = ""): FakeNode{
  const classes = new Set(className.split(" ").filter(Boolean));
  const el: FakeNode = {
    tag, className, text, kids: [], parent: null, dataset: {}, on: {},
    classList: { add: k => { classes.add(k); }, remove: k => { classes.delete(k); }, contains: k => classes.has(k),
                 toggle: (k, on = !classes.has(k)) => { if (on) classes.add(k); else classes.delete(k); } },
    get firstElementChild(){ return el.kids[0] ?? null; },
    get lastElementChild(){ return el.kids[el.kids.length - 1] ?? null; },
    replaceChildren(...kids){ for (const k of el.kids) k.parent = null; el.kids = []; for (const k of kids) el.insertBefore(k, null); },
    prepend(kid){ el.insertBefore(kid, el.kids[0] ?? null); },
    insertBefore(kid, before){
      if (kid.parent) kid.parent.kids.splice(kid.parent.kids.indexOf(kid), 1);
      const at = before ? el.kids.indexOf(before) : -1;
      el.kids.splice(at < 0 ? el.kids.length : at, 0, kid);
      kid.parent = el;
    },
    addEventListener(type, fn){ el.on[type] = fn; },
  };
  return el;
}

// a page: the cover, the box with the caret, the tab's storage, its history
// entry and its reloads, all fakes the test reads
function fakes(kept = new Map<string, string>()){
  const c = clock();
  const body = node("body"), pane = node("main"), home = node("section");
  pane.insertBefore(home, null);
  const cover = node("div");
  cover.insertBefore(node("div", "say"), null);
  body.insertBefore(pane, null);
  body.insertBefore(cover, null);
  const coverOn = cover.on;
  const listeners: Record<string, Listener[]> = {};
  const history = { state: null as Record<string, unknown> | null, replaced: 0,
    replaceState(state: Record<string, unknown>){ this.state = state; this.replaced++; } };
  const say = () => cover.firstElementChild!;
  const spinner = () => say().kids.flatMap(p => p.kids).find(k => k.className === "cardspin") ?? null;
  const page = {
    clock: c, cover, coverOn, kept, history, reloads: 0, body, pane,
    on: () => cover.classList.contains("on"),
    // each line's words, and the spinner: the line it stands in, whether it is on, its frame
    lines: () => say().kids.map(p => p.text),
    words: () => page.lines().join(" "),
    spinner,
    spinLine: () => say().kids.findIndex(p => p.kids.includes(spinner()!)),
    document: {
      hidden: true,
      activeElement: { tagName: "BODY", isContentEditable: false } as { tagName: string; isContentEditable: boolean },
      addEventListener(type: string, fn: Listener){ (listeners[type] ||= []).push(fn); },
      getElementById: (id: string) => id === "restarting" ? cover : id === "pane" ? pane : id === "home" ? home : null,
    },
    fire(type: string){ for (const fn of listeners[type] || []) fn(event(type)); },
    // an event of the test's own making, to every listener of its type
    emit(type: string, e: unknown){ for (const fn of listeners[type] || []) fn(e as FakeEvent); },
    typing(on: boolean){ page.document.activeElement = { tagName: on ? "TEXTAREA" : "BODY", isContentEditable: false }; },
  };
  return page;
}
// the card spinner as card-logic.js makes it, and its frames and step
const FRAMES = ["|", "/", "-", "\\"];
function sandbox(page: ReturnType<typeof fakes>, macHost: unknown = null){
  return {
    macHost,
    h: (tag: string, cls: string | null, text?: string) => node(tag, cls || "", text ?? ""),
    makeCardSpinner: () => { const spin = node("span", "cardspin"); spin.dataset.f = FRAMES[0]; return spin; },
    SPIN_FRAMES: FRAMES, SPIN_STEP_MS: 180,
    setInterval: page.clock.setInterval, clearInterval: page.clock.clearInterval,
    document: page.document,
    sessionStorage: { getItem: (k: string) => page.kept.get(k) ?? null, setItem: (k: string, v: string) => { page.kept.set(k, String(v)); },
                      removeItem: (k: string) => { page.kept.delete(k); } },
    history: page.history,
    location: { reload: () => { page.reloads++; } },
    setTimeout: page.clock.setTimeout, clearTimeout: page.clock.clearTimeout,
    Date: { now: page.clock.now },
  };
}

// the version's reload, the cover and the page's own reload, as m.html has them,
// with the page's listeners for them
function pageParts(kept?: Map<string, string>, macHost: unknown = null){
  const page = fakes(kept);
  const ctx = vm.createContext(sandbox(page, macHost));
  vm.runInContext(between(HTML, "// A NEW VERSION OF THE BOARD", "// the fetch and the render each get") + "\n" +
    listenerBlock() + "\n" +
    "globalThis.probe = { boardAway, boardAnswered, pageCodeSeen, versionSeen, AWAY_READS, COVER_MIN_MS, COVER_FADE_MS,\n" +
    "  RELOAD_SAY_MS, RESTART_WORDS, UPDATED_WORDS };", ctx, { filename: "m.html" });
  return { page, p: ctx.probe as {
    boardAway(response: { status: number } | null): void; boardAnswered(run: string | null): void;
    pageCodeSeen(mark: string): void; versionSeen(version: string): void;
    AWAY_READS: number; COVER_MIN_MS: number; COVER_FADE_MS: number; RELOAD_SAY_MS: number;
    RESTART_WORDS: string; UPDATED_WORDS: string;
  } };
}

test("the two lines are the ones the person was shown, and the measures are as stated", () => {
  const { p } = pageParts();
  assert.equal(p.RESTART_WORDS, RESTART);
  assert.equal(p.UPDATED_WORDS, UPDATED);
  assert.equal(p.AWAY_READS, 2);
  assert.equal(p.COVER_MIN_MS, 1000);
  assert.equal(p.COVER_FADE_MS, 300);
  assert.equal(p.RELOAD_SAY_MS, 1000);
});

test("one reading not answered never brings the cover up, a second in a row does", () => {
  const { page, p } = pageParts();
  p.boardAnswered("E1");
  p.boardAway(null);
  assert.equal(page.on(), false, "one stray failure brought the cover up");
  p.boardAnswered("E1");
  p.boardAway(null);
  assert.equal(page.on(), false, "an answer between two failures did not start the count again");
  p.boardAway(null);
  assert.equal(page.on(), true);
  assert.equal(page.words(), RESTART);
  // a refusal is the board answering: it starts the count again
  const second = pageParts();
  second.p.boardAway(null);
  second.p.boardAway({ status: 403 });
  second.p.boardAway(null);
  assert.equal(second.page.on(), false, "a 403 was counted as the board away");
  second.p.boardAway({ status: 502 });
  assert.equal(second.page.on(), true, "a proxy's 502 is the board away");
});

test("the cover goes when a reading is answered, once it has stood a second", () => {
  const { page, p } = pageParts();
  p.boardAnswered("E1");
  p.boardAway(null); p.boardAway(null);
  assert.equal(page.on(), true);
  page.clock.advance(300);
  p.boardAnswered("E1");
  assert.equal(page.on(), true, "the cover was a flicker");
  page.clock.advance(699);
  assert.equal(page.on(), true);
  page.clock.advance(1);
  assert.equal(page.on(), false, "the cover stayed after the board answered");
  // up for longer than the second, it goes with the answer
  p.boardAway(null); p.boardAway(null);
  page.clock.advance(20000);
  p.boardAway(null);
  assert.equal(page.on(), true);
  p.boardAnswered("E1");
  assert.equal(page.on(), false);
});

test("an answered reading from another run of the board brings the cover up for its second", () => {
  const { page, p } = pageParts();
  p.boardAnswered("E1");
  p.boardAnswered("E1");
  assert.equal(page.on(), false, "the first run heard brought the cover up");
  p.boardAnswered("E2");
  assert.equal(page.on(), true, "a restart quicker than two readings went unseen");
  assert.equal(page.words(), RESTART);
  page.clock.advance(999);
  assert.equal(page.on(), true);
  page.clock.advance(1);
  assert.equal(page.on(), false);
  // a reading with no run named (an older board) says nothing of a restart
  p.boardAnswered(null);
  assert.equal(page.on(), false);
});

test("the cover takes the touches on it and moves no focus", () => {
  const { page } = pageParts();
  for (const type of ["touchstart", "mousedown", "click"]){
    const e = event(type);
    page.coverOn[type](e);
    assert.equal(e.prevented, true, `${type} on the cover went on to the page`);
    assert.equal(e.stopped, true, `${type} on the cover reached the page's own listeners`);
  }
  const down = event("pointerdown");
  page.coverOn.pointerdown(down);
  assert.equal(down.stopped, true);
  assert.equal(page.cover.parent, page.body, "the phone's cover was put in the card");
  // the cover is a child of the body, out of the card and the page, takes no focus of its
  // own, and is drawn in the page's tokens
  assert.doesNotMatch(between(HTML, '<main id="pane"', "</main>"), /id="restarting"/);
  const markup = between(HTML, '<div id="diagnostictoast"', '<div id="serverdown"');
  assert.match(markup, /<div id="restarting" role="status" aria-live="polite"><div class="say"><\/div><\/div>/);
  assert.doesNotMatch(markup, /tabindex/);
  const rule = between(HTML, "  #restarting{", "}");
  assert.match(rule, /background:#FFFFFF; color:var\(--ink\); font:400 17px\/1\.4 var\(--sans\)/);
  assert.match(between(HTML, "  #restarting.on{", "}"), /pointer-events:auto/);
  assert.doesNotMatch(rule, /#432BFF/i);
});

test("the cover takes the whole screen as the startup curtain does, just under it, and fades on the gentle curve", () => {
  const { p } = pageParts();
  const rule = between(HTML, "  #restarting{", "}");
  const curtain = between(HTML, "  #loading{", "}");
  const measure = "position:fixed; left:0; right:0; top:0; height:var(--screen-h, var(--root-h));";
  assert.ok(curtain.includes(measure), "the curtain is no longer measured as the cover is");
  assert.ok(rule.includes(measure), "the cover is not measured as the curtain is");
  const z = (text: string) => Number(/z-index:(\d+)/.exec(text)![1]);
  assert.ok(z(rule) < z(curtain) && z(rule) < z(between(HTML, "  #serverdown{", "}")),
    "the cover stood over the curtain or the server-down screen");
  // over the page's own layers: the menus, their shade, the toasts and the log out question
  for (const layer of ["  #settings{", "  #scrim{", "  #projshade{", "  #signoutask{", "  #diagnostictoast{"]){
    const found = /z-index:(\d+)/.exec(between(HTML, layer, "}"));
    assert.ok(found && z(rule) > Number(found[1]), `${layer.trim()} stood over the cover`);
  }
  // the fade, in and out, on the page's own curve over the length the script waits for it
  const length = String(p.COVER_FADE_MS / 1000).replace(/^0\./, ".") + "s", fade = `opacity ${length} var(--gentle)`;
  assert.ok(rule.includes(`transition:${fade}, visibility 0s linear ${length}`), "the fade out is not the gentle one");
  assert.ok(between(HTML, "  #restarting.on{", "}").includes(`transition:${fade}`), "the fade in is not the gentle one");
  assert.match(between(HTML, "@media (prefers-reduced-motion:reduce){ #restarting", "}"), /transition:none/);
  // the spinner is the card's own, at the words' size, to the left of the line
  assert.match(between(HTML, "  #restarting .cardspin{", "}"), /--cardspin-s:1em; position:absolute; right:100%/);
});

test("the words stand a sentence to a line, with the card spinner beside the last, turning until the cover has faded", () => {
  const { page, p } = pageParts();
  p.boardAnswered("E1");
  p.boardAway(null); p.boardAway(null);
  assert.deepEqual(page.lines(), [RESTART]);
  assert.equal(page.spinLine(), 0);
  const spin = page.spinner()!;
  assert.equal(spin.classList.contains("on"), true, "the spinner was not on with the cover");
  const seen = new Set<string>();
  for (let i = 0; i < 4; i++){ seen.add(spin.dataset.f); page.clock.advance(180); }
  assert.equal(seen.size, 4, "the spinner did not turn through its four frames");
  // the board answers: the cover fades, and the spinner turns until it has
  page.clock.advance(1000);
  p.boardAnswered("E1");
  assert.equal(page.on(), false);
  assert.equal(spin.classList.contains("on"), true, "the spinner went before the cover had faded");
  page.clock.advance(p.COVER_FADE_MS);
  assert.equal(spin.classList.contains("on"), false, "the spinner stayed on after the cover had faded");
  assert.equal(page.clock.running(), 0, "a timer still runs for a cover that has gone");
  // the reload's line: the two sentences on two lines, the spinner beside the second
  p.pageCodeSeen("A");
  p.pageCodeSeen("B");
  assert.deepEqual(page.lines(), ["Facilitator was updated.", "Reloading…"]);
  assert.equal(page.words(), UPDATED, "the words changed");
  assert.equal(page.spinLine(), 1);
  assert.equal(page.spinner(), spin, "a second spinner was made");
  assert.equal(spin.classList.contains("on"), true);
});

test("in the Mac's narrow view the cover stays in the card, on one line with no spinner", () => {
  const { page, p } = pageParts(undefined, { listen(){} });
  assert.equal(page.cover.parent, page.pane, "the Mac's cover was not put in the card");
  assert.equal(page.pane.kids.indexOf(page.cover), page.pane.kids.length - 2, "the cover is not just before the home page");
  p.boardAnswered("E1");
  p.boardAway(null); p.boardAway(null);
  assert.deepEqual(page.lines(), [RESTART]);
  assert.equal(page.spinner(), null);
  p.pageCodeSeen("A");
  p.pageCodeSeen("B");
  assert.deepEqual(page.lines(), [UPDATED]);
  assert.equal(page.spinner(), null);
  // its rules are the ones it had in the card
  const rule = between(HTML, "  #pane > #restarting{", "}");
  assert.match(rule, /position:absolute; inset:0; height:auto; z-index:30/);
  assert.match(rule, /background:var\(--card\); font:400 calc\(17 \* var\(--u\)\)\/1\.4 var\(--sans\)/);
  assert.match(rule, /transition:opacity \.18s ease, visibility 0s linear \.18s/);
  assert.match(between(HTML, "  #pane > #restarting .say{", "}"), /padding-left:0; text-align:center/);
  assert.match(between(HTML, "  body.home #pane > #restarting{", "}"), /inset:calc\(-1 \* var\(--edge-drawn\)\)/);
});

test("a new mark of the page's files reloads it once nothing is typed or composed, after the line", () => {
  const { page, p } = pageParts();
  p.pageCodeSeen("A");
  p.pageCodeSeen("A");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the mark the page loaded with reloaded it");
  page.typing(true);
  p.pageCodeSeen("B");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded under the caret");
  assert.equal(page.on(), false, "the line covered the card while a box held the caret");
  // the caret goes while an input method is still composing: still nothing
  page.fire("compositionstart");
  page.typing(false);
  page.fire("focusout");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded in the middle of a composition");
  page.fire("compositionend");
  page.clock.advance(0);
  assert.equal(page.on(), true);
  assert.equal(page.words(), UPDATED);
  assert.equal(page.kept.get("facilitator-page-reload"), "B");
  assert.equal(page.history.state?.phonePage, "board", "a notification's address would open its card again");
  // the board going away now does not take the line's place
  p.boardAway(null); p.boardAway(null);
  assert.equal(page.words(), UPDATED);
  page.clock.advance(999);
  assert.equal(page.reloads, 0, "the line was not on screen for its second");
  page.clock.advance(1);
  assert.equal(page.reloads, 1);
  p.boardAnswered("E1");
  p.pageCodeSeen("B");
  page.fire("focusout");
  page.clock.advance(5000);
  assert.equal(page.reloads, 1, "asked to reload twice for one mark");
  assert.equal(page.on(), true, "the line went before the reload");
});

test("a page told a mark it has already reloaded for does not reload for it again", () => {
  const kept = new Map([["facilitator-page-reload", "B"]]);
  const { page, p } = pageParts(kept);
  p.pageCodeSeen("A");
  p.pageCodeSeen("B");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "a page still on the old files reloaded over and over");
  assert.equal(page.on(), false);
  p.pageCodeSeen("C");
  page.clock.advance(1000);
  assert.equal(page.reloads, 1, "a mark not yet reloaded for was passed over");
  assert.equal(kept.get("facilitator-page-reload"), "C");
});

test("a new version heard with new page files waits for the page's own reload and its line", () => {
  const { page, p } = pageParts();
  p.pageCodeSeen("A");
  p.versionSeen("v0.4.1");
  p.pageCodeSeen("B");
  p.versionSeen("v0.4.2");
  assert.equal(page.reloads, 0, "the version reloaded the page before its line was seen");
  assert.equal(page.words(), UPDATED);
  page.clock.advance(1000);
  assert.equal(page.reloads, 1);
  // a new version alone reloads at once, as it always did
  const alone = pageParts();
  alone.p.pageCodeSeen("A");
  alone.p.versionSeen("v0.4.1");
  alone.p.pageCodeSeen("A");
  alone.p.versionSeen("v0.4.2");
  assert.equal(alone.page.reloads, 1);
});

// the page's reading code, with each answer the test's own: a reading the board
// answers, with its run and its mark, or one it does not
test("the page's readings bring the cover up and down and reload it onto new files", async () => {
  const page = fakes();
  const flags = { add(){}, remove(){}, toggle(){}, contains: () => false };
  const answers: (Record<string, unknown> | null)[] = [];
  const reading = (epoch: string, mark: string) => ({ rev: 7, changed: false, now: 1, incidentSchema: 8, version: "v0.4.1",
    epoch, page: mark, live: {} });
  const ctx = vm.createContext({
    ...sandbox(page),
    console, TextDecoder, AbortController, AbortSignal, Response,
    localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
    document: { ...page.document, body: { classList: flags },
                querySelector: () => ({ textContent: "", classList: flags, querySelector: () => ({ textContent: "" }) }) },
    window: {}, phoneDeveloperMode: false,
    tracePhone: () => ({}), endPhoneTrace(){}, noteDoing(){}, askIds: () => [], reconcileOps(){},
    validateOwners(){}, holdFlags: (state: unknown) => state, apply(){}, renderTickets(){}, syncSelectedHistory(){},
    startupTrouble(){}, startupAnswered(){}, startupRendered: async () => {}, pageMended(){}, wakeOps(){},
    cardsMoving: () => false, listMoving: () => false, stampText: () => "", speechWatch(){}, sentCatchUp(){},
    remoteFaded: () => false, showRemoteFade(){}, reportProblem(_kind: string, e: Error){ throw e; },
    async fetch(url: string){
      assert.match(url, /^\/m\/state\?/);
      const next = answers.shift();
      if (!next) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(next), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  vm.runInContext(
    "let lastState = null, pollFails = 0, wantBox = null, validOwners = new Set(), activeOwner = \"facilitator\"," +
    " selectedId = null, opsStarted = true;\n" + between(HTML, "// ---- reading the board", "// waking up: the phone was locked") +
    "\nglobalThis.probe = { poll };", ctx, { filename: "m.html" });
  const poll = (ctx.probe as { poll(): Promise<void> }).poll;
  const read = async (answer: Record<string, unknown> | null) => { answers.push(answer); await poll(); };

  await read(reading("E1", "A"));
  assert.equal(page.on(), false);
  await read(null);
  assert.equal(page.on(), false, "one reading not answered brought the cover up");
  await read(null);
  assert.equal(page.on(), true);
  assert.equal(page.words(), RESTART);
  page.clock.advance(5000);
  await read(reading("E2", "A"));
  assert.equal(page.on(), false, "the board answered and the cover stayed");
  // new files with no restart: the line, then one reload
  await read(reading("E2", "B"));
  assert.equal(page.words(), UPDATED);
  assert.equal(page.on(), true);
  page.clock.advance(1000);
  assert.equal(page.reloads, 1);
  await read(reading("E2", "B"));
  page.clock.advance(5000);
  assert.equal(page.reloads, 1);
});

// ---- a reply box listening ---------------------------------------------------------

// the page's reload code and its speech to text wiring, as m.html has them, on
// dictation.js itself, with a made-up microphone and board: the board answers the
// first audio post with faint words and the end with the finished phrase. A long press
// on the reply box listens without putting the caret in it, so nothing is typed
const D: DictationApi = require(path.join(ROOT, "dictation.js"));
async function listeningPhone(){
  const page = fakes();
  const doc = page.document as typeof page.document & { body: unknown };
  doc.body = { classList: { contains: () => false, toggle(){} } };
  const winListeners: Record<string, ((e: unknown) => void)[]> = {};
  const calls: [string, string | null][] = [];
  const compose = {
    focused: () => false, fieldOf: () => null, unType: () => true,
    listening: (_ta: unknown, state: { words: string } | null) => { calls.push(["faint", state ? state.words : null]); },
    insertWords: (_ta: unknown, text: string) => { calls.push(["text", text]); return true; },
  };
  const nodes: { port: { onmessage: ((e: { data: Float32Array }) => void) | null; postMessage(): void } }[] = [];
  class Context {
    state = "suspended"; sampleRate = 48000; destination = {};
    audioWorklet = { addModule: async () => {} };
    resume(){ this.state = "running"; return Promise.resolve(); }
    suspend(){ this.state = "suspended"; return Promise.resolve(); }
    createMediaStreamSource(){ return { connect(){}, disconnect(){} }; }
  }
  class WorkletNode {
    port = { onmessage: null, postMessage(){} };
    constructor(){ nodes.push(this); }
    connect(){}
    disconnect(){}
  }
  const asked: string[] = [];
  const win = {
    addEventListener(type: string, fn: (e: unknown) => void){ (winListeners[type] ||= []).push(fn); },
    removeEventListener(){},
    performance: { now: page.clock.now },
    setTimeout: page.clock.setTimeout, clearTimeout: page.clock.clearTimeout,
    ComposeFormat: compose, AudioContext: Context, AudioWorkletNode: WorkletNode,
    navigator: {
      permissions: { query: async () => ({ state: "granted" }) },
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop(){} }] }) },
    },
    async fetch(url: string){
      asked.push(url);
      const data = url.startsWith("/speech/start") ? { session: "s1" }
        : url.startsWith("/speech/end") ? { events: [{ kind: "final", text: "So the build is green and the tests pass.", n: 2 }], done: true }
        : url.endsWith("seq=0") ? { events: [{ kind: "update", text: "So the build is green and the", n: 1 }] } : { events: [] };
      return { ok: true, status: 200, json: async () => data };
    },
  };
  class TextArea { readOnly = false; }
  const ta = new TextArea();
  const field = { closest: (sel: string) => (sel.includes("textarea") ? field : null) };
  const clip = { classList: { add(){}, remove(){} }, getAttribute: () => null, setAttribute(){}, removeAttribute(){} };
  const notes: string[] = [];
  const ctx = vm.createContext({
    ...sandbox(page),
    Dictation: { ...D, wire: (wired: DictationPage) => D.wire(wired, { doc: doc as unknown as Document, win: win as unknown as Window & typeof globalThis }) },
    ComposeFormat: compose, HTMLTextAreaElement: TextArea, navigator: {}, pickPhase: "", shownId: "b1",
    els: { b1: { ta, clip, bottombar: { contains: (at: unknown) => at === field }, titleEl: { isContentEditable: false } } },
    toastNote: (text: string) => { notes.push(text); },
  });
  vm.runInContext(between(HTML, "// A NEW VERSION OF THE BOARD", "// the fetch and the render each get") + "\n" +
    between(HTML, "// ---- speech to text ---", "// Editor, Speech to text:") + "\n" + listenerBlock() + "\n" +
    "globalThis.probe = { pageCodeSeen, versionSeen, speechWatch };", ctx, { filename: "m.html" });
  const p = ctx.probe as { pageCodeSeen(mark: string): void; versionSeen(version: string): void; speechWatch(data: { speech: boolean }): void };
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
  const finger = { pointerType: "touch", pointerId: 1, button: 0, isPrimary: true, clientX: 5, clientY: 5 };
  p.speechWatch({ speech: true });
  // a finger held on the reply box: a hold, with no caret in the box
  page.emit("pointerdown", { ...finger, target: field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  for (const node of nodes) node.port.onmessage?.({ data: new Float32Array(4800) });
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(calls.at(-1), ["faint", "So the build is green and the"], "the words stand faint at the caret");
  const letGo = async () => {
    page.emit("pointerup", { pointerId: 1 });
    await settle();
  };
  return { page, p, calls, asked, notes, letGo, words: () => calls.filter(c => c[0] === "text").map(c => c[1]) };
}

test("a new mark of the page's files heard while a reply box listens waits until its words have landed", async () => {
  const { page, p, calls, letGo, words, notes } = await listeningPhone();
  p.pageCodeSeen("A");
  p.pageCodeSeen("B");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded while a reply box listened");
  assert.equal(page.on(), false, "the line covered the card while a reply box listened");
  await letGo();
  assert.deepEqual(words(), ["So the build is green and the tests pass."], "the finished phrase is in the box");
  assert.deepEqual(calls.at(-1), ["faint", null]);
  assert.equal(page.reloads, 0);
  page.clock.advance(0);
  assert.equal(page.on(), true, "the line did not come once the listening was over");
  assert.equal(page.words(), UPDATED);
  page.clock.advance(1000);
  assert.equal(page.reloads, 1, "the page did not reload once the listening was over");
  assert.deepEqual(notes, []);
});

test("a new version heard while a reply box listens reloads the page only once its words have landed", async () => {
  const { page, p, letGo, words } = await listeningPhone();
  p.pageCodeSeen("A");
  p.versionSeen("v0.4.1");
  p.versionSeen("v0.4.2");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded while a reply box listened");
  await letGo();
  assert.deepEqual(words(), ["So the build is green and the tests pass."]);
  page.clock.advance(0);
  assert.equal(page.reloads, 1, "the page did not reload once the listening was over");
});
