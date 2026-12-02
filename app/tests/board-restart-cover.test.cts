// The Mac board's page while the board restarts, and when its own files change
// under it (index.html's use of restartCover, card-logic.js), as the phone's does
// (phone-restart-cover.test.cts checks the cover itself). The board's readings
// (poll) hand the cover what they say: a reading not answered, one the board's lock
// refused, which is the board answering, and an answer's run and the mark of the
// page's files, read from the reading held. The reload onto new files waits, as on
// the phone, for a box with the caret, a composition and a reply box listening, and
// also while the narrow view is on show and while a file in the panel has work not
// saved; it keeps its mark under a key of its own. While the update's progress, or
// how it ended, is up, that is the one screen: the cover stays back and the page
// does not reload itself. The page's blocks run in a vm with fakes and a clock of
// the test's own; no browser and no server, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const AWAY = ["Your board isn't answering", "Trying again"];
const RESTART = ["Your board is restarting", "Back in a moment"];
const UPDATED = ["Facilitator was updated.", "Reloading"];

function between(text: string, from: string, to: string){
  const a = text.indexOf(from), b = text.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `no block from ${from}`);
  return text.slice(a, b);
}
const COVER = LOGIC.slice(LOGIC.indexOf("// ---- the board restarting, and the page's own new code"));
const BOARD_COVER = between(BOARD, "// ---- the board restarting, and the page's own new code", "let pollFails = 0;");
const POLL = between(BOARD, "async function poll(timed = false){", "\n}\n") + "\n}\n";
const LOCK = /const LOCK_REFUSED = "[^"]+";/.exec(BOARD)![0];
const UPDATE_WATCH = between(BOARD, "function updateWatch(state){", "\n}\n") + "\n}\n";

// the cover as restartCover hands it to its page (RestartCoverApi in card-logic.d.ts)
interface CoverApi {
  away(): void; longAway(): boolean; answered(run: string | null | undefined): void; codeSeen(mark: string | null | undefined): void;
  listens(on: boolean): void; retry(): void; reloading(): boolean; waiting(): boolean; listening(): boolean;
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
type FakeNode = {
  id: string; className: string; text: string; kids: FakeNode[]; dataset: Record<string, string>; innerHTML: string;
  classList: { add(...k: string[]): void; remove(...k: string[]): void; contains(k: string): boolean; toggle(k: string, on?: boolean): void };
  readonly firstElementChild: FakeNode | null;
  setAttribute(): void; appendChild(kid: FakeNode): FakeNode; replaceChildren(...kids: FakeNode[]): void; prepend(kid: FakeNode): void;
  addEventListener(): void;
};
function node(className = "", text = ""): FakeNode{
  const classes = new Set(className.split(" ").filter(Boolean));
  const el: FakeNode = {
    id: "", className, text, kids: [], dataset: {}, innerHTML: "",
    classList: { add: (...k) => { for (const c of k) classes.add(c); }, remove: (...k) => { for (const c of k) classes.delete(c); },
                 contains: k => classes.has(k), toggle: (k, on = !classes.has(k)) => { if (on) classes.add(k); else classes.delete(k); } },
    get firstElementChild(){ return el.kids[0] ?? null; },
    setAttribute(){},
    appendChild(kid){ el.kids.push(kid); return kid; },
    replaceChildren(...kids){ el.kids = kids; },
    prepend(kid){ el.kids.unshift(kid); },
    addEventListener(){},
  };
  return el;
}

// the board's page: its body, the box with the caret, the narrow view, a file with
// work not saved, the tab's storage and its reloads; and its readings, each the
// test's own
function board(){
  const c = clock();
  const body = node();
  const listeners: Record<string, (() => void)[]> = {};
  const kept = new Map<string, string>();
  // the Mac's connection, which the browser says is gone only when it is, and the events it fires
  const nav = { onLine: true };
  const windowListeners: Record<string, (() => void)[]> = {};
  const answers: ({ fail: Error } | { run: string; code: string; same?: boolean; update?: { running: boolean } })[] = [];
  const state = { reloads: 0, narrow: false, unsaved: false, offline: false, update: "shut" };
  const offlineLine = { textContent: "" };
  const document = {
    body: Object.assign(body, { classList: Object.assign(body.classList, { add: (k: string) => { if (k === "offline") state.offline = true; } }) }),
    activeElement: { tagName: "BODY", isContentEditable: false },
    hidden: false,
    addEventListener(type: string, fn: () => void){ (listeners[type] ||= []).push(fn); },
    getElementById: (id: string) => (id === "offline" ? offlineLine : null),
  };
  const watched: string[] = [];
  // a frame of the board's own, the onboarding's, with its own box that may hold the caret
  class HTMLIFrameElement { contentDocument = { activeElement: { tagName: "BODY", isContentEditable: false } }; }
  const ctx = vm.createContext({
    answers, document, HTMLIFrameElement,
    // the update's pop-up and progress (updateView): a reading saying an update runs puts the progress up
    updates: { mode: () => state.update, see(update: { running?: boolean } | undefined){ if (update?.running) state.update = "work"; } },
    onboard: { frame: null },
    navigator: nav,
    window: { macPhoneHost: { active: () => state.narrow }, addEventListener(type: string, fn: () => void){ (windowListeners[type] ||= []).push(fn); } },
    fileNavUnsaved: () => state.unsaved,
    h: (_tag: string, cls?: string | null, text?: string) => node(cls || "", text ?? ""),
    makeCardSpinner: () => node("cardspin"),
    SPIN_FRAMES: ["|", "/", "-", "\\"], SPIN_STEP_MS: 180,
    sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); } },
    // the Mac board is on the Mac's own address, which reaches the board with no network
    location: { hostname: "127.0.0.1", reload: () => { state.reloads++; } },
    setTimeout: c.setTimeout, clearTimeout: c.clearTimeout, setInterval: c.setInterval, clearInterval: c.clearInterval,
    Date: { now: c.now },
    noteDoing(){}, curtainTrouble(){}, curtainDrawn(){}, curtain: null, els: {}, miniEls: {}, sentAskHeld(){},
    deskStill: () => false, drawIdle(){}, deskBehind: () => false, validateActiveProject: () => false,
    onboardingWatch(){ watched.push("onboarding"); }, speechWatch(){}, crashNotices(){}, magicChecks(){}, chimeWatch(){}, drawClock(){},
    // the cover over the downloads the agents wait on (setupView), never up here
    setupCover: { isOpen: () => false }, setupWatch(){},
    // the cover over a move into the Mac app (appMoveView, app-move-view-unit.test.cts), never up here
    appMoves: { isOpen: () => false }, appMoveWatch(){},
    // the settings' revision, which the still branch hands on (the page's settingsStore)
    settingsStore: { notice(){} },
    reportProblem(_kind: string, e: Error){ throw e; },
  });
  vm.runInContext(COVER + "\n" + LOCK + "\n" + BOARD_COVER + "\n" +
    "let pollFails = 0, lastState = null, drawnAsked = 0, deskHeld = null;\n" +
    "const DESK_SAME = Object.freeze({ same: true });\n" +
    "async function readState(){\n" +
    "  const next = answers.shift();\n" +
    "  if (next.fail) throw next.fail;\n" +
    "  deskHeld = { run: next.run, reading: { code: next.code, update: next.update } };\n" +
    "  return next.same ? DESK_SAME : { ...deskHeld.reading };\n" +
    "}\n" + UPDATE_WATCH + POLL +
    // the lock's refusal as lockRefused makes it, an Error of the page's own
    "globalThis.probe = { restart, poll, BOARD_RELOAD_MARK, refused: () => new Error(LOCK_REFUSED) };", ctx, { filename: "index.html" });
  const p = ctx.probe as { restart: CoverApi; poll(): Promise<void>; BOARD_RELOAD_MARK: string; refused(): Error };
  const cover = () => body.kids.find(k => k.id === "restarting")!;
  return {
    c, p, state, kept, document, watched, nav, frame: () => new HTMLIFrameElement(),
    windowFire: (type: string) => { for (const fn of windowListeners[type] || []) fn(); },
    on: () => cover().classList.contains("on"),
    lines: () => cover().firstElementChild!.kids.map(k => k.text),
    fire: (type: string) => { for (const fn of listeners[type] || []) fn(); },
    read: async (answer: (typeof answers)[number]) => { answers.push(answer); await p.poll(); },
  };
}

test("the board's readings bring the cover up after two not answered, and a lock's refusal is an answer", async () => {
  const b = board();
  await b.read({ run: "E1", code: "A" });
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), false, "one reading not answered brought the cover up");
  await b.read({ fail: b.p.refused() });
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), false, "the lock's refusal was counted as the board away");
  // two in a row are not enough: the board must have been silent for 5 s, longer than a restart takes
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), false, "two readings not answered, in no time, brought the cover up");
  b.c.advance(5000);
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), true);
  assert.deepEqual(b.lines(), AWAY);
  // the board's own line about it, three in a row over the same 5 s
  assert.equal(b.state.offline, true);
  b.c.advance(5000);
  await b.read({ run: "E1", code: "A", same: true });
  assert.equal(b.on(), false, "an answer that moved only the clock did not take the cover down");
  // a restart quicker than two readings: an answer from another run
  await b.read({ run: "E2", code: "A" });
  assert.equal(b.on(), true, "a new run of the board went unseen");
  assert.deepEqual(b.lines(), RESTART, "a run the page heard change was not named a restart");
  b.c.advance(1000);
  await b.read({ run: "E2", code: "A", same: true });
  assert.equal(b.on(), false);
  assert.equal(b.state.reloads, 0);
});

// the board's own timed readings while its line is down come every 1.2 s: a restart takes 4.4 s at the most, so a
// board that is back by then is never said to be away, by the cover or by the red line, and one that is not is,
// 5 s after the first reading it did not answer
test("a board back within a restart's longest wait brings no cover and no red line, one silent for 6 s brings both", async () => {
  const b = board();
  await b.read({ run: "E1", code: "A" });
  // 4.4 s of readings not answered, at 0, 1.2, 2.4 and 3.6 s and the board's answer at 4.4 s
  for (let i = 0; i < 4; i++){
    if (i) b.c.advance(1200);
    await b.read({ fail: new TypeError("Failed to fetch") });
    assert.equal(b.on(), false, `the cover came up ${i * 1.2} s into a restart`);
    assert.equal(b.state.offline, false, `the red line came up ${i * 1.2} s into a restart`);
  }
  assert.equal(b.p.restart.longAway(), false);
  b.c.advance(800);
  await b.read({ run: "E2", code: "A" });
  assert.equal(b.p.restart.longAway(), false, "an answer did not clear the time the board went quiet");
  assert.equal(b.state.offline, false);
  assert.deepEqual(b.lines(), RESTART, "the restarted board was not named");
  b.c.advance(1000);
  await b.read({ run: "E2", code: "A", same: true });
  assert.equal(b.on(), false);
  // the count starts again from the answer: a second restart as long as the first brings nothing either
  for (let i = 0; i < 4; i++){
    if (i) b.c.advance(1200);
    await b.read({ fail: new TypeError("Failed to fetch") });
  }
  b.c.advance(800);
  await b.read({ run: "E3", code: "A" });
  assert.equal(b.state.offline, false, "the red line counted the first restart's silence into the second");
  // a board that stays away: readings at 0, 1.2, 2.4, 3.6, 4.8 and 6 s
  b.c.advance(1000);
  await b.read({ run: "E3", code: "A", same: true });
  for (let i = 0; i < 6; i++){
    if (i) b.c.advance(1200);
    await b.read({ fail: new TypeError("Failed to fetch") });
    const silent = i * 1.2 >= 5;
    assert.equal(b.on(), silent, `the cover was ${b.on() ? "up" : "not up"} ${(i * 1.2).toFixed(1)} s into a board that did not answer`);
    assert.equal(b.state.offline, silent, `the red line was ${b.state.offline ? "up" : "not up"} ${(i * 1.2).toFixed(1)} s in`);
    assert.equal(b.p.restart.longAway(), silent);
  }
  assert.deepEqual(b.lines(), AWAY);
});

test("the /page view's red line waits for 5 s of silence too, and one answer starts the count again", async () => {
  const PAGE = fs.readFileSync(path.join(ROOT, "page.html"), "utf8");
  const POLL_PAGE = between(PAGE, "let pollFails = 0;", "\n}\n") + "\n}\n";
  const c = clock();
  const banner = { shown: false, said: "" };
  const reading: { fails: boolean } = { fails: true };
  const ctx = vm.createContext({
    Date: { now: c.now },
    noteDoing(){},
    document: { body: { classList: { add: (k: string) => { if (k === "offline") banner.shown = true; } } },
                getElementById: () => ({ set textContent(v: string){ banner.said = v; } }) },
    // an answer that is not a refusal, read as a state the page then does not draw (no project is active)
    fetch: async () => { if (reading.fails) throw new TypeError("Failed to fetch"); return {}; },
    lockChecked: async (answer: object) => answer,
    validateActiveProject: () => false,
  });
  vm.runInContext(POLL_PAGE + "\nglobalThis.poll = poll; globalThis.fails = () => pollFails;", ctx, { filename: "page.html" });
  const poll = ctx.poll as () => Promise<void>;
  // readings every 1.2 s for 4.8 s: three or more in a row not answered, and still no red line
  for (let i = 0; i < 5; i++){
    if (i) c.advance(1200);
    await poll();
  }
  assert.equal((ctx.fails as () => number)(), 5);
  assert.equal(banner.shown, false, "the /page view's red line came up 4.8 s into a restart");
  // an answer clears the count
  reading.fails = false;
  await poll();
  assert.equal((ctx.fails as () => number)(), 0);
  reading.fails = true;
  for (let i = 0; i < 5; i++){
    if (i) c.advance(1200);
    await poll();
  }
  assert.equal(banner.shown, false, "the silence before the answer was counted into the next one");
  c.advance(1200);
  await poll();
  assert.equal(banner.shown, true, "the red line did not come up after 6 s of silence");
  assert.match(banner.said, /^Your board isn't answering\./);
});

test("readings the board did not answer never say it is restarting: the page does not know why", async () => {
  const b = board();
  await b.read({ run: "E1", code: "A" });
  for (let i = 0; i < 6; i++){
    // the board has been silent for 5 s by the second reading not answered
    if (i) b.c.advance(5000);
    await b.read({ fail: new TypeError("Failed to fetch") });
    if (i >= 1){
      assert.equal(b.on(), true);
      assert.deepEqual(b.lines(), AWAY);
      assert.doesNotMatch(b.lines().join(" "), /restart/i, "a reason the page cannot know was given");
    }
  }
  // the same run answers again: the cover fades on the words it had
  b.c.advance(5000);
  await b.read({ run: "E1", code: "A", same: true });
  assert.equal(b.on(), false);
  assert.deepEqual(b.lines(), AWAY, "the words changed as the cover went");
  // the board's own page names a restart only where it knows of one: a reading that names another run
  await b.read({ fail: new TypeError("Failed to fetch") });
  b.c.advance(5000);
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.deepEqual(b.lines(), AWAY);
  await b.read({ run: "E2", code: "A" });
  assert.deepEqual(b.lines(), RESTART);
});

test("a Mac with no Wi-Fi keeps the board's words: its page reaches the board on its own address, with no network", async () => {
  const b = board();
  await b.read({ run: "E1", code: "A" });
  b.nav.onLine = false;
  await b.read({ fail: new TypeError("Failed to fetch") });
  b.c.advance(5000);
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), true);
  assert.deepEqual(b.lines(), AWAY, "the board's page said the Mac was offline when it is the board that did not answer");
  b.windowFire("offline");
  assert.deepEqual(b.lines(), AWAY);
  b.nav.onLine = true;
  b.windowFire("online");
  assert.deepEqual(b.lines(), AWAY);
  // the board answers: the cover goes on its second, the connection coming and going changing nothing
  b.c.advance(5000);
  await b.read({ run: "E1", code: "A", same: true });
  b.windowFire("online");
  assert.equal(b.on(), false, "the connection returning kept the cover up");
});

test("a new mark of the board page's files reloads it once, after the lines, under a key of its own", async () => {
  const b = board();
  assert.equal(b.p.BOARD_RELOAD_MARK, "facilitator-board-reload");
  await b.read({ run: "E1", code: "A" });
  await b.read({ run: "E1", code: "A", same: true });
  b.c.advance(5000);
  assert.equal(b.state.reloads, 0, "the mark the page loaded with reloaded it");
  await b.read({ run: "E1", code: "B", same: true });
  assert.equal(b.on(), true);
  assert.deepEqual(b.lines(), UPDATED);
  assert.equal(b.kept.get("facilitator-board-reload"), "B");
  assert.equal(b.kept.get("facilitator-page-reload"), undefined, "the board took the narrow view's key");
  b.c.advance(999);
  assert.equal(b.state.reloads, 0);
  b.c.advance(1);
  assert.equal(b.state.reloads, 1);
  await b.read({ run: "E1", code: "B" });
  b.c.advance(5000);
  assert.equal(b.state.reloads, 1, "asked to reload twice for one mark");
});

test("the board's reload waits for the caret, the narrow view and unsaved files, then goes ahead", async () => {
  const b = board();
  await b.read({ run: "E1", code: "A" });
  // the caret in a box of the onboarding's frame
  const frame = b.frame();
  frame.contentDocument.activeElement = { tagName: "INPUT", isContentEditable: false };
  b.document.activeElement = frame as unknown as typeof b.document.activeElement;
  await b.read({ run: "E1", code: "B" });
  b.c.advance(5000);
  assert.equal(b.on(), false, "the lines covered the board while a box in its frame held the caret");
  b.document.activeElement = { tagName: "TEXTAREA", isContentEditable: false };
  b.state.narrow = true;
  b.state.unsaved = true;
  b.c.advance(5000);
  assert.equal(b.on(), false, "the lines covered the board while a box held the caret");
  b.document.activeElement = { tagName: "BODY", isContentEditable: false };
  b.fire("focusout");
  b.c.advance(5000);
  assert.equal(b.on(), false, "the board reloaded under the narrow view");
  b.state.narrow = false;
  b.p.restart.retry();
  assert.equal(b.on(), false, "the board reloaded over a file with work not saved");
  b.state.unsaved = false;
  b.p.restart.listens(true);
  b.p.restart.retry();
  assert.equal(b.on(), false, "the board reloaded while a reply box listened");
  b.p.restart.listens(false);
  b.c.advance(0);
  assert.equal(b.on(), true);
  assert.deepEqual(b.lines(), UPDATED);
  b.c.advance(1000);
  assert.equal(b.state.reloads, 1);
});

test("a window that is not on screen holds the reload, which goes ahead once when it is shown", async () => {
  const b = board();
  await b.read({ run: "E1", code: "A" });
  b.document.hidden = true;
  // several new marks while hidden: nothing reloads, no cover, and the page keeps reading as it did
  await b.read({ run: "E1", code: "B" });
  b.c.advance(5000);
  await b.read({ run: "E1", code: "C" });
  b.c.advance(5000);
  assert.equal(b.on(), false, "the cover came up over a window nobody sees");
  assert.equal(b.state.reloads, 0, "a hidden page reloaded");
  assert.equal(b.kept.get("facilitator-board-reload"), undefined);
  // a retry or a box letting go of the caret while hidden changes nothing
  b.p.restart.retry();
  b.fire("focusout");
  b.c.advance(5000);
  assert.equal(b.state.reloads, 0);
  assert.equal(b.p.restart.waiting(), true);
  // shown: the cover and its words come up, and the reload runs once, for the newest mark
  b.document.hidden = false;
  b.fire("visibilitychange");
  b.c.advance(0);
  assert.equal(b.on(), true);
  assert.deepEqual(b.lines(), UPDATED);
  b.c.advance(1000);
  assert.equal(b.state.reloads, 1);
  assert.equal(b.kept.get("facilitator-board-reload"), "C");
  b.fire("visibilitychange");
  b.p.restart.retry();
  b.c.advance(5000);
  assert.equal(b.state.reloads, 1, "shown twice, reloaded twice");
  // shown while a box holds the caret: the other holds still hold
  const c = board();
  await c.read({ run: "E1", code: "A" });
  c.document.hidden = true;
  await c.read({ run: "E1", code: "B" });
  c.document.activeElement = { tagName: "TEXTAREA", isContentEditable: false };
  c.document.hidden = false;
  c.fire("visibilitychange");
  c.c.advance(5000);
  assert.equal(c.state.reloads, 0, "a box with the caret did not hold a page that was shown");
  c.document.activeElement = { tagName: "BODY", isContentEditable: false };
  c.fire("focusout");
  c.c.advance(1000);
  c.c.advance(0);
  assert.equal(c.state.reloads, 1);
});

test("the board hands its reply box's listening to the cover and tries a waiting reload when the board is back on show", () => {
  const wire = between(BOARD, "const dictation = typeof Dictation === \"object\" && Dictation ? Dictation.wire({", "}) : null;");
  // the cover is handed it, and so is the update's ready box, which waits for speech to text to end
  assert.match(wire, /listens: on => \{ handsNote\(on\); restart\.listens\(on\); \},/);
  const host = between(BOARD, "window.macPhoneHost = view.createHost({", "window.macPhoneHost.request(phoneWanted);");
  assert.match(host, /changed\(\) \{ fitStage\(\); restart\.retry\(\); \}/);
  // the leave question and the reload read one test for unsaved file work
  assert.match(between(BOARD, "addEventListener(\"beforeunload\", e => {", "});"), /if \(!fileNavUnsaved\(\)\) return;/);
});

test("while the update's progress is up the cover stays back, goes at once, and leaves the reload to it", async () => {
  const b = board();
  await b.read({ run: "E1", code: "A" });
  // the progress comes up with a reading, over a cover that was up: the cover goes at once
  await b.read({ fail: new TypeError("Failed to fetch") });
  b.c.advance(5000);
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), true);
  await b.read({ run: "E1", code: "A", same: true, update: { running: true } });
  assert.equal(b.state.update, "work");
  assert.equal(b.on(), false, "the cover and the update's progress stood together");
  // the board stops for the update: readings not answered bring no cover, however long
  await b.read({ fail: new TypeError("Failed to fetch") });
  b.c.advance(5000);
  await b.read({ fail: new TypeError("Failed to fetch") });
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), false, "the cover came up over the update's progress");
  // the board comes back as another run on new files: no cover, and the update reloads the page, not the cover
  await b.read({ run: "E2", code: "B", update: { running: true } });
  b.c.advance(5000);
  assert.equal(b.on(), false, "a new run brought the cover up over the update's progress");
  assert.equal(b.state.reloads, 0, "the page reloaded itself under the update's progress");
  // how the update ended, still up: the same
  b.state.update = "told";
  await b.read({ fail: new TypeError("Failed to fetch") });
  b.c.advance(5000);
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), false, "the cover came up over how the update ended");
  // with the pop-up shut, the board's own rules are back
  b.state.update = "shut";
  await b.read({ fail: new TypeError("Failed to fetch") });
  assert.equal(b.on(), true);
  b.p.restart.retry();
  b.c.advance(1000);
  await b.read({ run: "E2", code: "B" });
  assert.deepEqual(b.lines(), UPDATED);
  b.c.advance(1000);
  assert.equal(b.state.reloads, 1);
});

// what the Mac board tells the hold behind its cover (coverHold, card-logic.js): the reply box that has the caret, the large card's
// or the small card's, and how to end a listening
test("the Mac board tells the hold which reply box has the caret, the large card's or the small card's, and ends a listening as a release does", () => {
  const block = between(BOARD, "// the page's word to the hold behind a cover (coverHold, card-logic.js), once", "// the minutes this page is in front and touched");
  type Told = { box(): unknown; quiet(): void };
  let told: Told | null = null;
  const big = { ta: { name: "large" } }, small = { ta: { name: "small" } };
  const caret: { at: unknown } = { at: null };
  const stops: string[] = [];
  const make = (dictation: { stop(why: string): void } | null) => {
    told = null;
    const ctx = vm.createContext({
      coverHold: { page(o: Told){ told = o; } },
      els: { a: big }, miniEls: { b: small }, dictation,
      ComposeFormat: { focused: (ta: unknown) => ta === caret.at },
    });
    vm.runInContext(block, ctx, { filename: "index.html" });
    return told as unknown as Told;
  };
  const hold = make({ stop: why => { stops.push(why); } });
  assert.equal(hold.box(), null, "a box was found with the caret nowhere");
  caret.at = big.ta;
  assert.equal(hold.box(), big.ta, "the large card's box with the caret was not the one kept");
  caret.at = small.ta;
  assert.equal(hold.box(), small.ta, "the small card's box with the caret was not the one kept");
  hold.quiet();
  assert.deepEqual(stops, ["cover"], "a listening was not ended as a release ends it, once");
  // a board with no speech to text (no dictation) has nothing to end
  assert.doesNotThrow(() => make(null).quiet());
  // the page tells the hold in the one place, and the cover is the page's own restartCover
  assert.equal((BOARD.match(/coverHold\.page\(/g) || []).length, 1);
});
