// The phone's service worker and the page's code: the worker never cuts a
// download of the page's shared files off while it is arriving and never serves an
// older copy of one in place of the Mac's, so what the app runs is the Mac's latest
// files or nothing. (What it keeps by mark between starts, and how, is
// phone-worker-kept-code.test.cts's; this file holds the rule that stands under
// it: no total deadline, nothing to fall back to, and one watch, on silence.)
//
// Before the worker kept the page's code, it asked for card-markdown.js,
// card-logic.js, compose-format.js and the sheet itself, gave all four 8 seconds
// in total, and cut a download off even while it was arriving. A file it holds
// no current copy of is now asked of the board and waited for however slow it is
// as long as bytes keep coming. A download that starts and then sends nothing for
// 8 seconds, or whose answer does not start in 8 seconds, fails like one that
// fails, so the page's guard shows its screen instead of the globe turning forever.
//
// The worker runs in node:vm on a clock this test moves by hand. No browser
// opens and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://board.test";
const PAGE_CODE = ["/card-markdown.js", "/card-logic.js", "/compose-format.js", "/card-tokens.css"];
const keyPath = (key: string | PhoneWorkerPageCodeRequest) => (typeof key === "string" ? key : new URL(key.url).pathname);
const flush = () => new Promise(resolve => setImmediate(resolve));

// a clock the test moves by hand
function fakeClock() {
  let now = 1_000_000, seq = 0;
  const timers = new Map<number, PhoneWorkerPageCodeTimer>();
  return {
    get now() { return now; },
    pending: () => timers.size,
    setTimeout(fn: (...args: any[]) => void, ms = 0, ...args: any[]) {
      const id = ++seq;
      timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, args, seq: id });
      return id;
    },
    clearTimeout(id: number) { timers.delete(id); },
    async advance(ms: number) {
      const until = now + ms;
      for (;;) {
        await flush();
        let next: { id: number; timer: PhoneWorkerPageCodeTimer } | null = null;
        for (const [id, timer] of timers) {
          if (timer.at > until) continue;
          if (!next || timer.at < next.timer.at) next = { id, timer };
        }
        if (!next) break;
        timers.delete(next.id);
        now = next.timer.at;
        next.timer.fn(...next.timer.args);
      }
      now = until;
      await flush();
    },
  };
}

// the worker, with everything it can ask of the network or its cache written down
async function loadWorker({ kept = new Map() }: { kept?: Map<string, Response | undefined> } = {}) {
  const clock = fakeClock();
  const handlers = {} as PhoneWorkerPageCodeHandlers;
  const seen: PhoneWorkerPageCodeSeen = { fetches: [], timeouts: [], adds: [], addAll: 0, puts: [] };
  const context: PhoneWorkerPageCodeSandbox = {
    URL, Promise, Response, Request, Headers, AbortController, ReadableStream, TextEncoder, TextDecoder,
    setTimeout: (...args) => clock.setTimeout(...args),
    clearTimeout: id => clock.clearTimeout(id),
    // any deadline the worker makes for itself comes through here
    AbortSignal: { timeout: ms => { seen.timeouts.push(ms); return new AbortController().signal; } },
    fetch: (request, init) => new Promise((resolve, reject) => {
      seen.fetches.push({ request, init, resolve, reject });
    }),
    caches: {
      keys: async () => [],
      match: async request => kept.get(keyPath(request)),
      open: async () => ({
        add: async path => { seen.adds.push(path); },
        addAll: async () => { seen.addAll += 1; },
        put: async (request, response) => { seen.puts.push(keyPath(request)); },
        // an old copy lying in a cache, with no mark: the worker has no use for it
        match: async request => kept.get(keyPath(request)),
      }),
    },
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type, fn) => { handlers[type] = fn; },
      skipWaiting() {}, registration: {}, clients: { claim: async () => {} },
    },
  };
  vm.runInNewContext(await readFile(path.join(ROOT, "m-sw.js"), "utf8"), context, { filename: "m-sw.js" });
  return { handlers, clock, seen };
}

// a script, sheet or picture the page asks for, and whether the worker took it
function askFor(handlers: PhoneWorkerPageCodeHandlers, pathname: string, mode = "no-cors"): Promise<Response> | null {
  let answered: Promise<Response> | null = null;
  handlers.fetch({
    request: { url: ORIGIN + pathname, mode, method: "GET" },
    respondWith: promise => { answered = promise; },
    waitUntil: () => {},
  });
  return answered;
}

// an answer whose body comes in pieces the test sends, and ends when the test says
function trickle() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  return {
    response: new Response(stream, { status: 200 }),
    send: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
    end: () => controller.close(),
  };
}

test("the page's code is asked of the Mac, a download that keeps coming is waited for however slow, and an old copy with no mark is never served", async () => {
  const { handlers, clock, seen } = await loadWorker({
    // an old copy lying in the cache is no answer: nothing says it is current
    kept: new Map(PAGE_CODE.map(p => [p, new Response("// an old copy")])),
  });
  for (const pathname of PAGE_CODE) {
    const answered = askFor(handlers, pathname);
    assert.ok(answered, `the worker left ${pathname} to the browser`);
    let result = null as Response | null;
    answered.then(value => { result = value; });
    await clock.advance(0);
    const asked = seen.fetches[seen.fetches.length - 1];
    assert.equal(new URL((asked.request as { url: string }).url).pathname, pathname, "the Mac was not asked for the file");
    // the answer starts, then the rest takes a minute and a half, a piece every 5 seconds
    const body = trickle();
    asked.resolve(body.response);
    let text = "";
    for (let piece = 0; piece < 18; piece++) {
      await clock.advance(5000);
      const sent = `// piece ${piece}\n`;
      body.send(sent);
      text += sent;
      await clock.advance(0);
    }
    assert.equal<Response | null>(result, null, `the worker gave up on ${pathname} while it was still coming`);
    body.end();
    await clock.advance(0);
    assert.equal(await result!.text(), text, `${pathname} was answered with the old copy or a part of the file`);
  }
  assert.equal(seen.fetches.length, PAGE_CODE.length);
  assert.deepEqual(seen.timeouts, [], "the worker started a deadline of its own on the page's code");
  assert.equal(clock.pending(), 0, "a timer is still running on a download of the page's code");
});

test("a download of the page's code that goes quiet for 8 seconds, or whose answer never starts, fails, and the old copy is never served", async () => {
  const { handlers, clock, seen } = await loadWorker({ kept: new Map([["/card-logic.js", new Response("// an old copy")]]) });
  // the answer starts, a piece comes, then nothing
  const quiet = askFor(handlers, "/card-logic.js")!;
  const failed = assert.rejects(quiet, /went quiet/);
  await clock.advance(0);
  const body = trickle();
  seen.fetches[0].resolve(body.response);
  await clock.advance(0);
  body.send("// the first piece\n");
  await clock.advance(7999);
  await clock.advance(1);
  await failed;
  // no answer at all
  const silent = askFor(handlers, "/card-markdown.js")!;
  const never = assert.rejects(silent, /did not answer/);
  await clock.advance(7999);
  await clock.advance(1);
  await never;
  assert.equal(clock.pending(), 0, "a timer is still running after the downloads failed");
});

test("a download of the page's code that fails is the browser's failure to report, never the old copy", async () => {
  const { handlers, seen } = await loadWorker({ kept: new Map([["/card-logic.js", new Response("// an old copy")]]) });
  const answered = askFor(handlers, "/card-logic.js");
  await flush();
  seen.fetches[0].reject(new TypeError("Failed to fetch"));
  await assert.rejects(answered!, /Failed to fetch/);
});

test("an install keeps the editor and the white screen's fonts, and nothing of the page's code or the squid", async () => {
  const { handlers, seen } = await loadWorker();
  let work: Promise<unknown> | null = null;
  handlers.install({ waitUntil: promise => { work = promise; } });
  await work;
  assert.deepEqual(seen.adds.sort(), ["/cm-markdown.js", "/fonts/board.css", "/fonts/ibm-plex-mono-400-latin.woff2",
                                      "/fonts/ibm-plex-mono-500-latin.woff2"]);
  assert.equal(seen.addAll, 0, "the install fetched a list of the page's files");
});

test("the white screen's font files come from the kept copy before the Mac is asked, and the page's other fonts are left alone", async () => {
  const fonts = ["/fonts/board.css", "/fonts/ibm-plex-mono-400-latin.woff2", "/fonts/ibm-plex-mono-500-latin.woff2"];
  const { handlers, seen } = await loadWorker({ kept: new Map(fonts.map(f => [f, new Response("kept " + f)])) });
  for (const font of fonts) {
    const answered = askFor(handlers, font);
    assert.ok(answered, `the worker left ${font} alone`);
    assert.equal(await (await answered).text(), "kept " + font);
  }
  assert.equal(seen.fetches.length, 0, "the Mac was asked for a font the worker keeps");
  // a font the screen is not set in is the browser's to ask for, as the page's code is
  for (const font of ["/fonts/inter.css", "/fonts/ibm-plex-sans-latin.woff2", "/fonts/ibm-plex-sans-greek.woff2", "/fonts/newsreader-normal-latin.woff2"]) {
    assert.equal(askFor(handlers, font), null, `the worker answered for ${font}`);
  }
});

test("a font file not yet kept is asked of the Mac, however long it takes, and kept for the next open", async () => {
  const { handlers, clock, seen } = await loadWorker({ kept: new Map([["/fonts/board.css", undefined]]) });
  const answered = askFor(handlers, "/fonts/board.css");
  assert.ok(answered);
  let result = null as Response | null;
  answered.then(value => { result = value; });
  await clock.advance(0);
  assert.equal(seen.fetches.length, 1);
  assert.equal(seen.fetches[0].init, undefined, "the sheet was asked for with a deadline or a signal");
  await clock.advance(90_000);
  assert.equal<Response | null>(result, null, "the worker gave up on the sheet");
  seen.fetches[0].resolve(new Response("@font-face{}", { status: 200 }));
  await clock.advance(0);
  assert.equal(await result!.text(), "@font-face{}");
  assert.deepEqual(seen.puts, ["/fonts/board.css"]);
});

test("the editor's first download is waited for however long it takes, and arrives whole", async () => {
  const { handlers, clock, seen } = await loadWorker();
  const answered = askFor(handlers, "/cm-markdown.js");
  assert.ok(answered, "the worker left the editor bundle alone");
  let result = null as Response | null;
  answered.then(value => { result = value; });
  await clock.advance(0);
  assert.equal(seen.fetches.length, 1);
  assert.equal(seen.fetches[0].init, undefined, "the editor was asked for with a deadline or a signal");
  // the answer starts, then the rest takes more than a minute
  await clock.advance(90_000);
  assert.equal<Response | null>(result, null, "the worker gave up on the editor download");
  assert.equal(clock.pending(), 0, "a timer is still running on the editor download");
  assert.deepEqual(seen.timeouts, []);
  const bundle = new Response("export const editor = 1;", { status: 200 });
  seen.fetches[0].resolve(bundle);
  await clock.advance(0);
  assert.equal(result, bundle);
  assert.equal(await result.text(), "export const editor = 1;");
  assert.deepEqual(seen.puts, ["/cm-markdown.js"], "the editor was not kept for the next open");
});

test("a download that fails is the browser's failure to report, not a copy to serve", async () => {
  const { handlers, seen } = await loadWorker({ kept: new Map([["/cm-markdown.js", undefined]]) });
  const answered = askFor(handlers, "/cm-markdown.js");
  await flush();
  seen.fetches[0].reject(new TypeError("Failed to fetch"));
  await assert.rejects(answered!, /Failed to fetch/);
});

test("the editor and fonts keep their cache name, the code has a cache of its own, and the other jobs stay", async () => {
  const { handlers } = await loadWorker();
  const source = await readFile(path.join(ROOT, "m-sw.js"), "utf8");
  assert.match(source, /const CACHE = "facilitator-m-14";/, "the cache name moved, which would download the editor again on every phone");
  assert.match(source, /const CODE_CACHE = "facilitator-m-code";/, "the worker keeps its code under another name");
  const asked = await new Promise<Record<string, unknown>>(resolve => {
    handlers.message({ data: { kind: "diagnostic-worker" }, ports: [{ postMessage: resolve }], waitUntil() {} });
  });
  assert.deepEqual({ ...asked }, { kind: "diagnostic-worker", cache: "facilitator-m-14" });
  for (const type of ["push", "notificationclick", "install", "activate", "fetch", "message"]) {
    assert.equal(typeof handlers[type], "function", `the worker lost its ${type} job`);
  }
});
