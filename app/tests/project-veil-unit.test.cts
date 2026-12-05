// The veil over a project that is opening (veilBegin and veilFrame in card-logic.js, its sheet in
// card-tokens.css): a soft white veil, one line of words naming the step the board is at,
// and a thin bar, from the folder chosen to the new project's board. Here: its steps and the real event
// that moves it from one to the next, the bar, the thickening while the boards dissolve, "Ready" and the
// fade out, a refusal, a failure and the longest a veil is ever kept (it must never stay over the
// board), reduced motion, and where the two pages start it and end it. No browser starts: the veil runs
// on a clock and a drawing of its own made up here.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");

const sandbox: any = {
  console, Date, setTimeout, clearTimeout, setInterval, clearInterval,
  document: { getElementById: () => null },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  AbortSignal: { timeout: () => undefined },
  CardMarkdown: { render: (t: string) => String(t || "") },
  fetch: () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }),
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8"), sandbox, { filename: "card-logic.js" });
const inside = (code: string) => vm.runInContext(code, sandbox);
const WORDS: string[] = [...inside("VEIL_WORDS")];
const FADE: number = inside("VEIL_FADE"), HOLD: number = inside("VEIL_HOLD"), LONGEST: number = inside("VEIL_LONGEST");

// a clock, frames, timers and a drawing of the veil's own: advance(ms) moves time on in 16 ms frames, running
// the timers that fall due and then the frame that was asked for
function world(opts: { still?: boolean; hidden?: boolean; frames?: boolean } = {}) {
  let now = 1000, next = 1, made = 0, removed = 0;
  let frames: { id: number; go: () => void }[] = [];
  let timers: { id: number; at: number; go: () => void }[] = [];
  const painted: any[] = [];
  const host = {
    now: () => now,
    frame: (go: () => void) => { const id = next++; frames.push({ id, go }); return id; },
    unframe: (id: number) => { frames = frames.filter(f => f.id !== id); },
    later: (go: () => void, ms: number) => { const id = next++; timers.push({ id, at: now + ms, go }); return id; },
    unlater: (id: number) => { timers = timers.filter(t => t.id !== id); },
    still: () => !!opts.still,
    hidden: () => !!opts.hidden,
    make: () => { made++; return { paint: (f: any) => painted.push({ at: now, ...f }), remove: () => { removed++; } }; },
  };
  const advance = (ms: number) => {
    const end = now + ms;
    while (now < end) {
      now = Math.min(end, now + 16);
      for (const t of timers.filter(t => t.at <= now)) { timers = timers.filter(x => x !== t); t.go(); }
      if (opts.frames === false) continue;
      const due = frames; frames = [];
      for (const f of due) f.go();
    }
  };
  return { host, advance, painted, last: () => painted[painted.length - 1], made: () => made, removed: () => removed, now: () => now };
}

// the run as a board that takes its time lives it: the project made after 450 ms, the board drawn 250 ms
// later. every step has stood its least, so Ready is shown the moment the last event says so
function slowRun(w: any, veil: any) {
  w.advance(450);
  veil.step(1);
  w.advance(250);
  veil.ready();
}

test("the words name the two steps that happen, in order, and the last is Ready", () => {
  assert.deepEqual(WORDS, ["Making the project", "Opening the board"]);
  assert.equal(inside("VEIL_READY"), "Ready");
  assert.ok(WORDS.every(w => !/agent/i.test(w)), "no step names the agent, which starts only with the first message");
});

test("the times: 260 ms in and out, Ready held 600 ms", () => {
  assert.equal(FADE, 260);
  assert.equal(HOLD, 600);
  assert.equal(inside("VEIL_BASE"), .42);
  assert.equal(inside("VEIL_DENSE"), .9);
});

test("each real event moves the veil to the next step, and Ready ends the run", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  assert.equal(w.made(), 1);
  w.advance(450);
  assert.equal(w.last().words, WORDS[0], "the folder chosen: making the project");
  assert.equal(w.last().ready, false);
  veil.step(1);   // POST /project answered
  w.advance(40);
  assert.equal(w.last().words, WORDS[1]);
  w.advance(210);
  veil.ready();   // the new lane drawn, the boards dissolving
  w.advance(40);
  assert.equal(w.last().words, "Ready");
  assert.equal(w.last().ready, true);
  w.advance(100);
  assert.equal(w.last().bar, 1, "the bar is full a moment after Ready");
});

test("a board that answers in a moment still shows each step for its least, then Ready", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  veil.step(1); veil.ready();   // all in the first instant
  w.advance(300);
  assert.equal(w.last().words, WORDS[0], "making the project: 400 ms");
  w.advance(150);
  assert.equal(w.last().words, WORDS[1], "opening the board: 200 ms");
  w.advance(100);
  assert.equal(w.last().words, WORDS[1]);
  w.advance(100);
  assert.equal(w.last().words, "Ready", "and Ready the moment those have stood");
  assert.ok(w.last().veil > .99);
  w.advance(HOLD - 100);
  assert.equal(w.last().words, "Ready");
  assert.equal(w.removed(), 0);
  w.advance(100 + FADE + 40);
  assert.equal(w.removed(), 1, "600 ms of Ready, 260 ms of fade, and it is gone");
});

test("Ready is never shown before the veil is in", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  veil.ready();
  w.advance(FADE - 40);
  assert.ok(w.painted.every((f: any) => !f.ready));
});

test("the bar only moves forward, creeps through the step it is in and is full at Ready", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  w.advance(FADE + 50);
  const first = w.last().bar;
  assert.ok(first > 0 && first < 1 / 2, "inside the first half while making the project: " + first);
  veil.step(1);
  w.advance(400 + 160);
  assert.ok(w.last().bar >= 1 / 2 && w.last().bar < 1, "the second half: " + w.last().bar);
  veil.ready();
  w.advance(HOLD - 20);
  assert.equal(w.last().bar, 1);
  for (let i = 1; i < w.painted.length; i++) assert.ok(w.painted[i].bar >= w.painted[i - 1].bar - 1e-9, "the bar went back at " + i);
  assert.ok(w.painted.every((f: any) => f.bar <= 1));
});

test("the bar glides toward its goal, so a step that is over in a moment is still seen to move", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  w.advance(1000);
  const before = w.last().bar;
  veil.step(1);
  w.advance(200);
  veil.ready();   // the goal is the whole bar from here
  w.advance(16);
  const a = w.last().bar;
  w.advance(16);
  const b = w.last().bar;
  assert.ok(a < 1 && b > a && a > before, "it had not jumped to its goal: " + before + ", " + a + ", " + b);
  assert.equal(sandbox.veilGlide(.5, .4, 16), .5, "never backwards");
  assert.equal(sandbox.veilGlide(.5, 1, 1e6), 1);
  assert.ok(sandbox.veilGlide(.5, 1, 16, true) > sandbox.veilGlide(.5, 1, 16, false), "quicker once Ready is said");
});

test("the veil thickens when the project is made and thins once the new board is drawn and has dissolved in", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  w.advance(FADE + 40);
  assert.equal(w.last().wash, .42);
  veil.step(1);
  w.advance(100);
  assert.equal(w.last().wash, .9, "at its thickest while the boards swap");
  w.advance(500);
  assert.equal(w.last().wash, .9, "and held until the board is drawn");
  veil.ready();
  w.advance(90);
  assert.equal(w.last().wash, .9, "still thick while the new board dissolves in");
  w.advance(45);
  assert.ok(w.last().wash < .9 && w.last().wash > .42, "thinning");
  w.advance(120);
  assert.equal(w.last().wash, .42, "back to its own strength once the dissolve is over");
});

test("there is no step past the last: asking for one stays on it until Ready", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  w.advance(450);
  veil.step(1);
  w.advance(40);
  assert.equal(w.last().words, WORDS[1]);
  veil.step(2);
  w.advance(40);
  assert.equal(w.last().words, WORDS[1]);
  veil.ready();
  w.advance(200);
  assert.equal(w.last().words, "Ready");
});

test("after Ready the veil is held 600 ms, fades out over 260 ms, and is taken away", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  slowRun(w, veil);
  w.advance(16);
  assert.equal(w.last().words, "Ready");
  w.advance(HOLD - 56);
  assert.ok(w.last().veil > .99 && w.last().text > .99, "still whole before the hold is over");
  w.advance(56 + FADE / 2);
  assert.ok(w.last().veil < 1 && w.last().veil > 0, "going out");
  assert.ok(w.last().text < w.last().veil, "its words and bar go first, in the first half of the fade");
  assert.equal(w.removed(), 0);
  w.advance(FADE);
  assert.equal(w.removed(), 1, "taken away once it has faded");
  assert.equal(w.last().veil, 0);
});

test("a refusal or a failure takes the veil away at once, with no Ready", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  w.advance(FADE + 100);
  veil.end();     // POST /project refused, or the board did not answer
  w.advance(FADE / 2);
  assert.ok(w.last().veil < 1);
  assert.ok(w.painted.every((f: any) => !f.ready), "never says Ready");
  w.advance(FADE);
  assert.equal(w.removed(), 1);
  const n = w.painted.length;
  veil.ready(); veil.step(1); veil.end();
  w.advance(1000);
  assert.equal(w.painted.length, n, "nothing is drawn after it has gone");
  assert.equal(w.removed(), 1);
});

test("a run cut short while the veil is still coming in goes out from where it was", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  w.advance(100);
  const was = w.last().veil;
  veil.end();
  w.advance(16);
  assert.ok(w.last().veil <= was + 1e-9, "no jump up");
  w.advance(FADE + 40);
  assert.equal(w.removed(), 1);
});

test("end after Ready does nothing, and end said twice is said once", () => {
  const w = world();
  const veil = sandbox.veilBegin(w.host);
  slowRun(w, veil);
  veil.end();
  w.advance(HOLD - 56);
  assert.equal(w.last().words, "Ready", "the page's finally ends nothing once Ready is on its way");
  assert.ok(w.last().veil > .99);
  w.advance(56 + FADE + 100);
  assert.equal(w.removed(), 1);
  veil.end(); veil.end();
  assert.equal(w.removed(), 1);
});

test("a veil nothing ever ends is taken away at the longest a run is kept", () => {
  const w = world();
  sandbox.veilBegin(w.host);
  w.advance(LONGEST - 100);
  assert.equal(w.removed(), 0);
  assert.ok(w.last().veil > .99);
  w.advance(100 + FADE + 40);
  assert.equal(w.removed(), 1, "the veil never stays over the board");
});

test("a page that draws no frames still lets the veil go (a timer holds the longest, and the end of a run)", () => {
  const a = world({ frames: false });
  sandbox.veilBegin(a.host);
  a.advance(LONGEST + FADE + 200);
  assert.equal(a.removed(), 1);
  const b = world({ frames: false });
  const veil = sandbox.veilBegin(b.host);
  b.advance(500);
  veil.end();
  b.advance(FADE + 150);
  assert.equal(b.removed(), 1, "a failure with no frame drawn is still taken away");
  const c = world({ frames: false });
  const ok = sandbox.veilBegin(c.host);
  c.advance(100);
  ok.step(1); ok.ready();
  c.advance(2000);
  assert.equal(c.removed(), 1);
});

test("a hidden page gets no veil, and the page's steps go on without it", () => {
  const w = world({ hidden: true });
  const veil = sandbox.veilBegin(w.host);
  assert.equal(w.made(), 0);
  veil.step(1); veil.ready(); veil.end();
  w.advance(LONGEST);
  assert.equal(w.removed(), 0);
});

test("a veil that cannot be drawn is taken away, and never stops the project from opening", () => {
  const broken = world();
  broken.host.make = () => { throw new TypeError("no drawing here"); };
  const veil = sandbox.veilBegin(broken.host);
  veil.step(1); veil.ready(); veil.end();   // nothing throws
  const half = world();
  let removed = 0;
  half.host.make = () => ({ paint: () => { throw new TypeError("cannot paint"); }, remove: () => { removed++; } });
  const other = sandbox.veilBegin(half.host);
  assert.equal(removed, 1, "what was made is taken away at once");
  other.step(1); other.ready(); other.end();
  half.advance(LONGEST);
  assert.equal(removed, 1);
  const noClock = world();
  noClock.host.now = () => { throw new ReferenceError("performance is not defined"); };
  sandbox.veilBegin(noClock.host).ready();
  assert.equal(noClock.made(), 0);
});

test("one veil at a time: a new one takes the old one away", () => {
  const w = world();
  sandbox.veilBegin(w.host);
  w.advance(200);
  sandbox.veilBegin(w.host);
  assert.equal(w.made(), 2);
  assert.equal(w.removed(), 1);
  w.advance(LONGEST + FADE + 200);
  assert.equal(w.removed(), 2);
});

test("with reduced motion the veil comes and goes with no fade, never thickens, and holds Ready", () => {
  const w = world({ still: true });
  const veil = sandbox.veilBegin(w.host);
  assert.equal(w.last().veil, 1, "there at once");
  assert.equal(w.last().wash, .42);
  veil.step(1);
  w.advance(200);
  assert.equal(w.last().wash, .42, "no thickening");
  assert.equal(w.last().words, WORDS[1]);
  veil.ready();
  w.advance(HOLD - 40);
  assert.equal(w.last().words, "Ready");
  assert.equal(w.last().veil, 1);
  w.advance(80);
  assert.equal(w.removed(), 1, "gone at once, no fade out");
  const f = world({ still: true });
  const failed = sandbox.veilBegin(f.host);
  failed.end();
  f.advance(32);
  assert.equal(f.removed(), 1);
});

test("veilFrame: what the veil shows at a moment, from what has happened", () => {
  const run = { steps: 2, at: [0, 700], ready: null, left: null };
  const at0 = sandbox.veilFrame(run, 0, false);
  assert.equal(at0.veil, 0);
  assert.equal(at0.text, 0);
  assert.equal(at0.words, WORDS[0]);
  const mid = sandbox.veilFrame(run, 650, false);
  assert.equal(mid.veil, 1);
  assert.equal(mid.words, WORDS[0]);
  assert.equal(sandbox.veilFrame(run, 750, false).words, WORDS[1]);
  assert.equal(sandbox.veilFrame(run, 950, false).words, WORDS[1]);
  assert.ok(sandbox.veilFrame(run, 950, false).bar < 1);
  const done = { ...run, ready: 1000 };
  assert.equal(sandbox.veilFrame(done, 1000, false).words, "Ready");
  assert.equal(sandbox.veilFrame(done, 1000, false).bar, 1);
  assert.equal(sandbox.veilFrame(done, 1000 + HOLD - 1, false).out, false, "the run stands through the hold");
  assert.equal(sandbox.veilFrame(done, 1000 + HOLD, false).out, true, "and is over as the veil goes out");
  assert.equal(sandbox.veilFrame({ ...run, left: 800 }, 800, false).out, true, "a run cut short is over at once");
  assert.equal(sandbox.veilFrame(done, 1000 + HOLD + FADE - 1, false).done, false);
  assert.equal(sandbox.veilFrame(done, 1000 + HOLD + FADE, false).done, true);
  assert.equal(sandbox.veilFrame({ ...run, ready: null }, LONGEST + FADE, false).done, true, "the longest a run is kept");
});

// ---- where the two pages start the veil and where each of them ends it ----------------------------------
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const SHEET = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const bodyOf = (html: string, name: string) => {
  const at = html.indexOf("function " + name + "(");
  assert.ok(at > 0, name + " is on the page");
  const end = html.indexOf("\n}\n", at);
  return html.slice(at, end + 3);
};

test("the board's veil starts once a folder is chosen and a new project is to be made, never before", () => {
  const code = bodyOf(BOARD, "pickFolder");
  const picked = code.indexOf("FolderPicker.open(");
  const none = code.indexOf("if (!r?.path) return;");
  const reopen = code.indexOf("if (open){");
  const begun = code.indexOf("veilBegin()");
  assert.ok(picked > 0 && none > picked && reopen > none && begun > reopen,
    "a cancelled picker or trust question, and a folder already open, show no veil");
  assert.equal(code.match(/veilBegin\(/g)!.length, 1);
  const after = code.slice(begun);
  assert.match(after, /!px\?\.ok \|\| !pr\?\.id\)\{\s*\/\/[^\n]*\n[^\n]*\n\s*veil\.end\(\);\s*projNote\(folderRefusal/, "a refusal takes the veil away before it says why");
  assert.match(after, /veil\.step\(1\);/);
  assert.match(after, /await poll\(\);[^\n]*\n[\s\S]*?veil\.ready\(\);\s*\} finally \{/, "Ready once the new lane is drawn");
  assert.equal(after.match(/await poll\(\)/g)!.length, 1, "no reading is waited for past the lane drawn");
  assert.match(after, /\} finally \{\s*veil\.end\(\);\s*\}/, "whatever way it ends, the veil is taken away");
});

test("the phone's veil starts once the drop has a folder to make a project of, and ends on every way out", () => {
  const code = bodyOf(PHONE, "addFolderProject");
  const reopen = code.indexOf("if (open){");
  const begun = code.indexOf("veilBegin()");
  assert.ok(reopen > 0 && begun > reopen, "a folder already open or a closed tab reopened shows no veil");
  assert.equal(code.match(/veilBegin\(/g)!.length, 1);
  assert.match(code, /if \(!px\)\{ veil\.end\(\); return "could not reach the board"; \}/);
  assert.match(code, /if \(!px\.ok \|\| !pr\?\.id\)\{ veil\.end\(\); return folderRefusal\(pr, st, folder\); \}/);
  assert.match(code, /veil\.step\(1\);[\s\S]*?landOnProject\(pr\.id\);\s*veil\.ready\(\);\s*\} finally \{\s*veil\.end\(\);\s*\}\s*return null;/, "Ready once the phone is on the project, and the veil taken away on every way out");
});

test("no other place in either page opens a veil: a project that is only opened again, or switched to, shows none", () => {
  assert.equal(BOARD.match(/veilBegin\(/g)!.length, 1);
  assert.equal(PHONE.match(/veilBegin\(/g)!.length, 1);
});

test("the veil's sheet: over the board, under the covers, no touch, white, no purple", () => {
  const sheet = SHEET.slice(SHEET.indexOf("the veil over a project that is opening"));
  assert.match(sheet, /\.pv\{position:fixed; inset:0; z-index:90000; pointer-events:none;/);
  const covers = [...BOARD.matchAll(/#(?:loading|restarting|setupcover|appmovecover)\{[^}]*z-index:(\d+)/g)].map(m => Number(m[1]));
  assert.ok(covers.length >= 3 && covers.every(z => z > 90000), "the board's covers stand over the veil: " + covers);
  assert.match(sheet, /\.pv-wash\{[^}]*background:rgba\(255,255,255,\.42\)[^}]*blur\(7px\) saturate\(180%\)/);
  assert.match(sheet, /\.pv-bar\{[^}]*height:4px; margin-top:14px; border:1px solid var\(--line\)/);
  assert.match(sheet, /\.pv-bar\.ok i\{background:var\(--green\)\}/);
  assert.match(sheet, /body\.pv-up \.fp-veil\.fp-dim\{background-color:transparent; pointer-events:none\}/, "the phone's drop shade is gone while the veil stands");
  assert.match(sheet, /body\.pv-up \.fp-c\{animation:none; opacity:0; transform:scale\(\.97\); pointer-events:none\}/, "and the drop with it, as on closing");
  assert.doesNotMatch(sheet, /432BFF/i);
  assert.doesNotMatch(sheet, /background:#(?!fff\b)[0-9a-f]{3,6}/i, "no fill but white and the ink");
});

// a drawing of the page's own for veilParts: elements that keep their classes, style and words, and a body
function fakePage() {
  const made: any[] = [];
  const classes = () => { const set = new Set<string>(); return { add: (c: string) => set.add(c), remove: (c: string) => set.delete(c), contains: (c: string) => set.has(c), toggle: (c: string, on: boolean) => { if (on) set.add(c); else set.delete(c); } }; };
  const el = (tag: string): any => {
    const e: any = { tag, className: "", style: {}, textContent: "", kids: [] as any[], gone: false, classList: classes(),
      setAttribute() {}, append(...k: any[]) { e.kids.push(...k); }, appendChild(k: any) { e.kids.push(k); }, remove() { e.gone = true; } };
    made.push(e);
    return e;
  };
  const body = el("body");
  return { document: { createElement: el, body }, body, made };
}

test("the drawing: the phone's open drop is out of sight while the veil stands, and back as soon as the run is cut short", () => {
  const page = fakePage();
  const was = sandbox.document;
  sandbox.document = page.document;
  try {
    const w = world();
    w.host.make = () => sandbox.veilParts();
    const veil = sandbox.veilBegin(w.host);
    assert.equal(page.body.classList.contains("pv-up"), true, "from the first frame");
    w.advance(FADE + 100);
    assert.equal(page.body.classList.contains("pv-up"), true);
    veil.end();     // the board refused the folder: the drop says why
    w.advance(16);
    assert.equal(page.body.classList.contains("pv-up"), false, "the drop comes back while the veil goes");
    w.advance(FADE + 40);
    assert.equal(page.body.kids[0].gone, true, "the veil is taken away");
    const ok = world();
    ok.host.make = () => sandbox.veilParts();
    const done = sandbox.veilBegin(ok.host);
    slowRun(ok, done);
    ok.advance(HOLD - 40);
    assert.equal(page.body.classList.contains("pv-up"), true, "through Ready's hold, as the drop closes under it");
    ok.advance(40 + FADE + 40);
    assert.equal(page.body.classList.contains("pv-up"), false, "and never left behind");
  } finally {
    sandbox.document = was;
  }
});
