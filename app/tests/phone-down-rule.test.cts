// THE RULE FOR "THE BOARD IS DOWN", on the phone page and in its service worker. The white
// "Your board isn't answering" screen comes up only when the board has stayed unreachable across
// several tries spanning a few seconds, never on one lost request: right after the phone wakes the
// app, one request often fails on the phone's own side while the board is up.
//
// The first tests run the page's reading code (the block from "reading the board" up to resume()
// in m.html, as phone-restart-cover.test.cts does) against a board the test steers: a reading that
// fails after 200 ms, one that is never answered, an answer from another request, a refusal. Every
// clock is the test's own. The last tests run m-sw.js itself, as phone-server-down-fresh-open.test.cts
// does, with a fake fetch and a fake clock. No browser, no server, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const HTML = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const WORKER = fs.readFileSync(path.join(ROOT, "m-sw.js"), "utf8");

function between(text: string, from: string, to: string){
  const a = text.indexOf(from), b = text.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `no block from ${from}`);
  return text.slice(a, b);
}
interface Timer { at: number; fn: () => void }
function clock(){
  let now = 1_000_000, next = 1;
  const timers = new Map<number, Timer>();
  const api = {
    now: () => now,
    setTimeout(fn: (...args: never[]) => void, ms = 0, ...args: unknown[]){
      const id = next++;
      timers.set(id, { at: now + Math.max(0, ms), fn: () => (fn as (...a: unknown[]) => void)(...args) });
      return id;
    },
    clearTimeout(id?: number | null){ if (id != null) timers.delete(id); },
    // time passes in steps of 25 ms, the promises that are ready settling between them
    async run(ms: number){
      const end = now + ms;
      for (;;){
        await new Promise(resolve => setImmediate(resolve));
        let due: [number, Timer] | null = null;
        for (const entry of timers) if (entry[1].at <= now && (!due || entry[1].at < due[1].at)) due = entry;
        if (due){ timers.delete(due[0]); due[1].fn(); continue; }
        if (now >= end) return;
        now = Math.min(end, now + 25);
      }
    },
  };
  return api;
}

// ---- the page's reading code ------------------------------------------------------------

type Step = "fail" | "hang" | "body" | number | Record<string, unknown>;
interface Notice { kind: string; event: string; face: string; tries: number; span: number; first: number; last: number;
  error: string; stood: number }

// a board the test steers: each /m/state reading takes the next step of its script (and the last one for
// good): "fail" is a request lost after 200 ms, "hang" one never answered, "body" one whose headers come
// (200) and whose body is lost on the way, a number a refusal or other status, an object a good reading.
// Any other request is answered 200 at once
function phone(script: Step[], { drawn = false, session = "" } = {}){
  const time = clock();
  const reads: number[] = [];
  const notices: Notice[] = [];
  const screens: [number, boolean][] = [];
  const classes = new Set<string>();
  let away = 0;
  const flags = { add(){}, remove(){}, toggle(){}, contains: () => false };
  const body = { classList: { add: (k: string) => classes.add(k), remove: (k: string) => classes.delete(k),
    contains: (k: string) => classes.has(k), toggle(){} }, appendChild(){}, prepend(){}, insertBefore(){}, addEventListener(){} };
  const whiteScreen = { querySelector: () => ({ lastChild: { textContent: "" }, childNodes: [{ textContent: "" }, { textContent: "" }] }),
                        classList: { toggle(){} } };
  const reading = { rev: 7, changed: false, now: 1, incidentSchema: 8, version: "v0.4.1", epoch: "E1", page: "A", live: {} };
  const begun = time.now();
  const win: Record<string, unknown> = {
    reportNotice: (report: Notice) => { notices.push(report); },
    async fetch(url: string, init?: { signal?: AbortSignal }){
      if (!/^\/m\/state/.test(url)) return new Response("{}", { status: 200 });
      const step = script[Math.min(reads.length, script.length - 1)];
      reads.push(time.now() - begun);
      if (step === "fail"){
        await new Promise<void>(resolve => time.setTimeout(resolve, 200));
        throw new TypeError("Failed to fetch");
      }
      if (step === "hang"){
        await new Promise<void>((_, reject) => { init?.signal?.addEventListener("abort", () => reject(new TypeError("aborted"))); });
      }
      if (step === "body"){
        const lost = new ReadableStream<Uint8Array>({ start(control){ time.setTimeout(() => control.error(new TypeError("Load failed")), 10); } });
        return new Response(lost, { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (typeof step === "number") return new Response("no", { status: step });
      return new Response(JSON.stringify(step), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  };
  const ctx = vm.createContext({
    console, TextDecoder, AbortController, AbortSignal, Response, URLSearchParams,
    setTimeout: time.setTimeout, clearTimeout: time.clearTimeout, Date: { now: time.now },
    macHost: null, navigator: { onLine: true }, location: { hostname: "board.tail1234.ts.net", href: "https://board.tail1234.ts.net/m", reload(){} },
    sessionStorage: { getItem: () => session || null, setItem(){}, removeItem(){} },
    document: { body, hidden: false, querySelector: () => ({ textContent: "", classList: flags, querySelector: () => ({ textContent: "" }) }),
                getElementById: (id: string) => (id === "serverdown" ? whiteScreen : null), addEventListener(){} },
    window: win,
    fetch: (...args: [string, { signal?: AbortSignal }?]) => (win.fetch as (...a: unknown[]) => Promise<Response>)(...args),
    phoneDeveloperMode: false,
    // when a reading was last drawn, which the input trail reads (phone-keyboard-stays.test.cts)
    performance: { now: () => 0 },
    tracePhone: () => ({}), endPhoneTrace(){}, noteDoing(){}, askIds: () => [], reconcileOps(){},
    validateProjects(){}, holdFlags: (state: unknown) => state, apply(){}, renderTickets(){}, syncSelectedHistory(){},
    startupTrouble(){}, startupAnswered(){}, startupRendered: async () => {}, pageMended(){}, wakeOps(){},
    downScreen: (on: boolean) => { screens.push([time.now() - begun, on]); if (on) classes.add("down"); else classes.delete("down"); },
    cardsMoving: () => false, listMoving: () => false, stampText: () => "", speechWatch(){}, sentCatchUp(){},
    remoteFaded: () => false, showRemoteFade(){}, reportProblem(_kind: string, e: Error){ throw e; },
    setupView: () => ({ see(){}, isOpen: () => false }), crashNotices(){}, magicChecks(){},
    // the restart cover's count of readings not answered, and the page's other asks of a reading
    restartCover: () => ({ away(){ away++; }, answered(){ away = 0; }, codeSeen(){}, listens(){}, retry(){}, recheck(){},
      reloading: () => false, waiting: () => false, listening: () => false }),
    brandVersion(){}, versionSeen(){}, copyEnd: async () => {}, copyDrop: async () => {},
    PAGE_RELOAD_MARK: "x", typingHere: () => false, markCovers(){}, pageReload: () => Promise.resolve(true),
  });
  vm.runInContext(
    "let lastState = null, pollFails = 0, wantBox = null, validProjects = new Set(), activeProject = \"facilitator\"," +
    " selectedId = null, opsStarted = true, downWhy = null; const boardDrawn = () => " + (drawn ? "true" : "false") + ";\n" +
    between(HTML, "function downOffline(){", "\n}\n") + "\n}\n" +
    between(HTML, "function downFace(){", "\n}\n") + "\n}\n" +
    between(HTML, "function downWords(screen, mode){", "\n}\n") + "\n}\n" +
    between(HTML, "// ---- reading the board", "// waking up: the phone was locked") +
    "\nglobalThis.probe = { poll, linkOpened, linkTouched, tries: () => downTries.length, opening: () => opening, pollGap: () => pollGap };",
    ctx, { filename: "m.html" });
  const probe = ctx.probe as { poll(): Promise<void>; linkOpened(): void; linkTouched(): void; tries(): number; opening(): boolean; pollGap(): number };
  const asked = () => reads.length;
  return { time, reads, notices, screens, classes, away: () => away, probe, win, asked, reading,
    down: () => classes.has("down") };
}

test("one lost reading on a return is tried again, the board answers, and no screen comes", async () => {
  const p = phone(["fail", { rev: 7, changed: false, now: 1, incidentSchema: 8, version: "v0.4.1", epoch: "E1", page: "A", live: {} }]);
  p.probe.linkOpened();
  void p.probe.poll();
  await p.time.run(150);
  assert.equal(p.down(), false);
  await p.time.run(3000);
  assert.deepEqual(p.screens.filter(([, on]) => on), [], "the screen came up over a board that answered the second try");
  assert.equal(p.reads.length >= 2, true, "the lost reading was not tried again");
  assert.ok(p.reads[1] >= 500 && p.reads[1] < 1500, `the second try came at ${p.reads[1]} ms`);
  assert.equal(p.probe.opening(), false, "an answered reading is an app in use");
  assert.equal(p.away(), 0, "a try waited on counted as a reading the board did not answer for the restart cover");
  assert.equal(p.notices.length, 1);
  assert.equal(p.notices[0].event, "recovered");
  assert.equal(p.notices[0].tries, 1);
  assert.equal(p.notices[0].error, "fetch");
});

// the phone's log of a return through a notification: the first reading's headers came, 200, in 109 ms, and its
// body was lost in the same moment as another request of the page ("Load failed"), a connection kept from before
// the app slept going dead. Before the rule that was the screen, for three seconds, over a board that was up
test("a return whose first reading gets its headers and then loses its body is tried again, and no screen comes", async () => {
  const p = phone(["body", { rev: 7, changed: false, now: 1, incidentSchema: 8, version: "v0.4.1", epoch: "E1", page: "A", live: {} }]);
  p.probe.linkOpened();
  void p.probe.poll();
  await p.time.run(100);
  assert.equal(p.down(), false, "the lost body brought the screen");
  assert.equal(p.probe.tries(), 1, "the lost body was not counted as a try");
  await p.time.run(3000);
  assert.deepEqual(p.screens.filter(([, on]) => on), [], "the screen came up over a board that answered the second try");
  assert.ok(p.reads.length >= 2 && p.reads[1] >= 500 && p.reads[1] < 1500, `the second try came at ${p.reads[1]} ms`);
  assert.equal(p.probe.opening(), false);
  assert.equal(p.away(), 0, "a try waited on counted for the restart cover");
  assert.deepEqual(p.notices.map(n => [n.event, n.tries, n.error]), [["recovered", 1, "fetch"]]);
});

test("a lost reading and then an answer from another request is the board up: no screen, and the reading is made at once", async () => {
  const p = phone(["fail", "fail", { rev: 7, changed: false, now: 1, incidentSchema: 8, version: "v0.4.1", epoch: "E1", page: "A", live: {} }]);
  p.probe.linkOpened();
  void p.probe.poll();
  await p.time.run(250);
  assert.equal(p.probe.tries(), 1);
  const before = p.reads.length;
  // the push subscription, the log, anything the page asks: the board answered it
  await (p.win.fetch as (url: string) => Promise<Response>)("/clientlog");
  await p.time.run(50);
  assert.equal(p.probe.tries(), 0, "the tries were not dropped by an answer");
  assert.equal(p.down(), false);
  assert.ok(p.reads.length > before, "no reading was made at once");
  assert.ok(p.reads[before] < 600, `the reading came ${p.reads[before]} ms in, not at once`);
  await p.time.run(8000);
  assert.deepEqual(p.screens.filter(([, on]) => on), [], "a screen came after the board had answered");
  assert.equal(p.notices.some(n => n.event === "recovered"), true);
});

test("the board truly down: the screen comes after the window of tries, not before, with the tries in the log", async () => {
  const p = phone(["fail"]);
  p.probe.linkOpened();
  void p.probe.poll();
  await p.time.run(2900);
  assert.equal(p.down(), false, "the screen came up inside the three seconds");
  await p.time.run(3000);
  assert.equal(p.down(), true);
  const [at] = p.screens.find(([, on]) => on)!;
  assert.ok(at >= 3000 && at <= 4500, `the screen came at ${at} ms`);
  assert.equal(p.reads.length, 4, "four tries: the reading and three more");
  // each try takes 200 ms to fail, then waits 0.5, 1 and 1.5 seconds
  assert.deepEqual(p.reads.slice(1).map((t, i) => t - p.reads[i]), [700, 1200, 1700]);
  const shown = p.notices.find(n => n.event === "shown")!;
  assert.equal(shown.kind, "downscreen");
  assert.equal(shown.face, "board");
  assert.equal(shown.tries, 4);
  assert.ok(shown.span >= 3000 && shown.span < 4500);
  assert.equal(shown.first, 200);
  assert.equal(shown.last, 200);
  assert.equal(shown.error, "fetch");
  assert.equal(shown.stood, 0);
  // the board comes back: the screen goes on the answer, and the log says how long it stood
  p.win.fetch = async (url: string) => new Response(/^\/m\/state/.test(url) ? JSON.stringify(p.reading) : "{}", { status: 200 });
  await p.probe.poll();
  assert.equal(p.down(), false);
  const cleared = p.notices.find(n => n.event === "cleared")!;
  assert.equal(cleared.tries, 4);
  assert.equal(cleared.face, "board");
});

test("a board that takes the connection and says nothing: the first deadline, then two short tries, then the screen", async () => {
  const p = phone(["hang"]);
  p.probe.linkOpened();
  void p.probe.poll();
  await p.time.run(7900);
  assert.equal(p.down(), false, "the screen came before the first reading's deadline");
  await p.time.run(9000);
  assert.equal(p.down(), true);
  const [at] = p.screens.find(([, on]) => on)!;
  assert.ok(at >= 11000 && at <= 17000, `the screen came at ${at} ms`);
  const shown = p.notices.find(n => n.event === "shown")!;
  assert.equal(shown.error, "timeout");
  assert.ok(shown.first >= 8000, "the first try gave up at its own deadline");
  assert.ok(shown.last >= 3000 && shown.last < 4000, "a try after the first gives up at three seconds");
});

test("what the board itself says is not waited on: a refusal, or an answer that is not ok, brings the screen at once", async () => {
  for (const [status, face, why] of [[403, "refused", "a 403"], [401, "signin", "a 401 that has already opened the page once"]] as const) {
    const p = phone([status], { session: "1" });
    p.probe.linkOpened();
    await p.probe.poll();
    assert.equal(p.down(), true, `${why} did not bring the screen`);
    assert.equal(p.reads.length, 1);
    assert.equal(p.notices[0].face, face);
    assert.equal(p.notices[0].event, "shown");
  }
  const bad = phone([502]);
  bad.probe.linkOpened();
  await bad.probe.poll();
  assert.equal(bad.down(), true, "a 502 is the board's proxy saying it is gone");
  assert.equal(bad.reads.length, 1);
  assert.equal(bad.notices[0].error, "status");
  // a refusal on a page that has a board drawn is an answer, and no screen
  const drawn = phone([403], { drawn: true });
  drawn.probe.linkOpened();
  await drawn.probe.poll();
  assert.equal(drawn.down(), false);
});

test("a hand on the app before the board is known down ends the opening: no screen, ever", async () => {
  const p = phone(["fail"]);
  p.probe.linkOpened();
  void p.probe.poll();
  await p.time.run(300);
  assert.equal(p.probe.tries(), 1);
  p.probe.linkTouched();
  assert.equal(p.probe.tries(), 0);
  await p.time.run(20000);
  assert.deepEqual(p.screens.filter(([, on]) => on), [], "the screen came up over an app that was touched");
});

test("a new opening starts the tries again: the old failures do not add to the new ones", async () => {
  const p = phone(["fail"]);
  p.probe.linkOpened();
  void p.probe.poll();
  await p.time.run(1800);
  assert.ok(p.probe.tries() >= 2);
  p.probe.linkOpened();
  assert.equal(p.probe.tries(), 0);
});

// ---- the service worker's cold open --------------------------------------------------------

type Handlers = Record<string, (event: { request: { url: string; mode: string; method: string; clone?: () => unknown }; respondWith(p: Promise<Response>): void }) => void>;

// m-sw.js on a fake clock and a fake fetch: each ask of the board takes the next step, "lost" a request that
// fails after 100 ms, "silent" one never answered, a number an answer with that status
function worker(steps: ("lost" | "silent" | number)[]){
  const time = clock();
  const handlers: Handlers = {};
  const asks: number[] = [];
  const begun = time.now();
  const context = {
    URL, AbortSignal, Promise, Response, Headers, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout,
    Date: class extends Date { static override now(){ return time.now(); } },
    fetch: async () => {
      const step = steps[Math.min(asks.length, steps.length - 1)];
      asks.push(time.now() - begun);
      if (step === "lost"){
        await new Promise<void>(resolve => time.setTimeout(resolve, 100));
        throw new TypeError("Failed to fetch");
      }
      if (step === "silent") return new Promise<Response>(() => {});
      return { status: step, ok: step < 300 } as Response;
    },
    caches: { keys: async () => [], open: async () => ({ addAll: async () => {} }), match: async () => undefined },
    self: {
      location: { origin: "https://board.test" },
      addEventListener: (type: string, fn: Handlers[string]) => { handlers[type] = fn; },
      skipWaiting(){}, registration: {}, clients: { claim: async () => {} },
    },
  };
  vm.runInNewContext(WORKER, context, { filename: "m-sw.js" });
  // a page open, begun now; run(ms) lets time pass, and what the worker has answered so far is read off it
  const open = () => {
    let answered: Promise<Response> | undefined;
    const request = { url: "https://board.test/m", mode: "navigate", method: "GET", clone(){ return this; } };
    handlers.fetch({ request, respondWith: p => { answered = p; } });
    const seen: { answer: Response | null } = { answer: null };
    void answered!.then(r => { seen.answer = r; });
    return { run: (ms: number) => time.run(ms), answer: () => seen.answer, at: () => time.now() - begun };
  };
  return { open, asks };
}

test("a cold open whose first request is lost is asked again and the page it brings is the answer", async () => {
  const w = worker(["lost", 200]);
  const open = w.open();
  await open.run(2000);
  assert.equal(open.answer()!.status, 200, "the lost request gave the down page");
  assert.equal(w.asks.length, 2);
  assert.ok(w.asks[1] >= 500 && w.asks[1] <= 800, `the second ask came at ${w.asks[1]} ms`);
});

test("a cold open of a board that stays unreachable gets the down page after the window of tries, not before", async () => {
  const w = worker(["lost"]);
  const open = w.open();
  await open.run(2500);
  assert.equal(open.answer(), null, "the down page came inside the three seconds");
  await open.run(4500);
  const down = open.answer()!;
  assert.equal(down.status, 503);
  assert.match(await down.text(), /Your board isn't answering/);
  assert.equal(w.asks.length, 4);
  assert.ok(w.asks[3] >= 2900, `the last ask came at ${w.asks[3]} ms`);
});

test("a proxy's 502 needs no second try, and a board that says nothing gets the screen at the 8 second limit as before", async () => {
  const bad = worker([502]);
  const first = bad.open();
  await first.run(100);
  assert.equal(first.answer()!.status, 503);
  assert.equal(bad.asks.length, 1);
  const quiet = worker(["silent"]);
  const held = quiet.open();
  await held.run(7500);
  assert.equal(held.answer(), null);
  await held.run(1500);
  assert.equal(held.answer()!.status, 503);
  assert.equal(quiet.asks.length, 1);
});

test("a lost request, then a silent board: the screen comes at the one 8 second limit, not after more tries", async () => {
  const w = worker(["lost", "silent"]);
  const open = w.open();
  await open.run(7500);
  assert.equal(open.answer(), null);
  await open.run(1500);
  assert.equal(open.answer()!.status, 503);
});

test("the page's numbers and the worker's are the same", () => {
  const page = HTML.match(/const DOWN_TRIES_MIN = (\d+), DOWN_SPAN_MS = (\d+), DOWN_TRY_DEADLINE_MS = (\d+);\s*const DOWN_GAPS_MS = (\[[^\]]*\]);/)!;
  const sw = WORKER.match(/const OPEN_TRIES_MIN = (\d+), OPEN_SPAN_MS = (\d+);\s*const OPEN_GAPS_MS = (\[[^\]]*\]);/)!;
  assert.ok(page && sw, "the numbers are not where the test looks");
  assert.deepEqual([page[1], page[2], page[4]], [sw[1], sw[2], sw[3]]);
});
