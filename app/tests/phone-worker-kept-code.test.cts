// The phone's service worker keeps the app's own code between starts. The page and
// each of its files are kept under the mark of their bytes; the page open (the sign-in
// check the app already makes on every start) asks with the mark of the page it holds,
// the board answers 304 when nothing changed and lists the current mark of every file,
// and a file is answered from its kept copy exactly when the copy carries the listed
// mark. A file whose mark moved is downloaded on that same start and kept; an older
// copy is never served in its place. The kept page is shown only on the board's own 304,
// so offline and signed-out starts are what they were.
//
// A changed page goes out in two parts, the curtain at its head as soon as it is whole and
// the rest once it is whole, and an answer that goes quiet for 8 seconds is the white screen
// (as the whole page before the curtain, laid over the curtain after it). A page that is about
// to reload itself asks the worker for the page first, and the reload that follows is answered
// from what the worker then holds, once, with no ask of the board.
//
// The worker runs in node:vm against a fake board, a fake Cache API that keeps what it
// is given between worker lives, and a clock this test moves by hand. No browser opens
// and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://board.test";
const CODE = "facilitator-m-code";
const EDITOR_CACHE = "facilitator-m-14";
const flush = () => new Promise(resolve => setImmediate(resolve));

type Stored = { status: number; headers: Record<string, string>; body: ArrayBuffer };
type Storage = Map<string, Map<string, Stored>>;
type Fetched = { url: string; path: string; inm: string | null; request: any; init: unknown };
type Pending = { url: string; resolve(answer: Response): void; reject(error: Error): void };
type Event = { answered: Promise<Response> | null; work: Promise<unknown>[] };

// the files the worker keeps by mark, as the worker's own source states them
async function keptFiles(): Promise<string[]> {
  const source = await readFile(path.join(ROOT, "m-sw.js"), "utf8");
  const block = /const KEPT_FILES = \[([^\]]*)\];/.exec(source);
  assert.ok(block, "the worker has no KEPT_FILES");
  return [...block[1].matchAll(/"([^"]+)"/g)].map(found => found[1]);
}

// a clock the test moves by hand
function fakeClock() {
  let now = 1_000_000, seq = 0;
  const timers = new Map<number, { at: number; fn: (...args: any[]) => void; args: any[] }>();
  return {
    pending: () => timers.size,
    now: () => now,
    setTimeout(fn: (...args: any[]) => void, ms = 0, ...args: any[]) {
      const id = ++seq;
      timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, args });
      return id;
    },
    clearTimeout(id: number) { timers.delete(id); },
    async advance(ms: number) {
      const until = now + ms;
      for (;;) {
        await flush();
        let next: { id: number; at: number } | null = null;
        for (const [id, timer] of timers) if (timer.at <= until && (!next || timer.at < next.at)) next = { id, at: timer.at };
        if (!next) break;
        const timer = timers.get(next.id)!;
        timers.delete(next.id);
        now = timer.at;
        timer.fn(...timer.args);
      }
      now = until;
      await flush();
    },
  };
}

const mark = (n: number) => n.toString(16).padStart(12, "0");

// the board as the worker meets it: a page, the files it lists, and how it answers
function fakeBoard(files: string[]) {
  const board = {
    page: { etag: '"aaaaaaaaaaaa"', body: "<html>page one</html>" },
    files: new Map(files.map((file, i) => [file, { mark: mark(i + 1), body: `// ${file} one` }])),
    signedIn: true,
    // false: the page open comes back without X-Phone-Files (an older board, a proxy that drops the header)
    sendList: true,
    // the headers the board's door puts on every answer over the phone's bridge (server.py _unframeable): no other
    // site may frame the page or the password page. none unless a test sets them
    guard: {} as Record<string, string>,
    answered: [] as number[],
    list: () => [...board.files].map(([file, held]) => `${file}=${held.mark}`).join(", "),
    change(file: string, text: string) {
      const held = board.files.get(file)!;
      board.files.set(file, { mark: mark(parseInt(held.mark, 16) + 100), body: text });
    },
    respond(url: string, inm: string | null): Response {
      const route = new URL(url).pathname;
      let answer: Response;
      if (route === "/m") {
        if (!board.signedIn) {
          answer = new Response("<html>sign in</html>", { status: 200, headers: { "content-type": "text/html", ...board.guard } });
        } else {
          const head = { "content-type": "text/html", etag: board.page.etag, ...(board.sendList ? { "x-phone-files": board.list() } : {}), ...board.guard };
          answer = inm === board.page.etag
            ? new Response(null, { status: 304, headers: head })
            : new Response(board.page.body, { status: 200, headers: head });
        }
      } else if (board.files.has(route)) {
        const held = board.files.get(route)!;
        answer = new Response(held.body, { status: 200, headers: { etag: `"${held.mark}"` } });
      } else {
        answer = new Response("not found", { status: 404 });
      }
      board.answered.push(answer.status);
      return answer;
    },
  };
  return board;
}

type Board = ReturnType<typeof fakeBoard>;
type Control = { mode: "board" | "manual" | "fail" | "502"; failPutsFor: Set<string>; hangPutsFor: Set<string>; deleted: string[]; broken: boolean; hangOpen: boolean; hangMatch: boolean };

// one life of the worker; storage outlives it, as the browser's caches do
async function loadWorker(board: Board, { storage = new Map() as Storage, origin = ORIGIN }: { storage?: Storage; origin?: string } = {}) {
  const clock = fakeClock();
  const handlers: Record<string, (event: any) => void> = {};
  const fetches: Fetched[] = [];
  const pending: Pending[] = [];
  const control: Control = { mode: "board", failPutsFor: new Set(), hangPutsFor: new Set(), deleted: [], broken: false, hangOpen: false, hangMatch: false };
  const claimed = { n: 0 };
  const keyOf = (key: string | { url: string }) => new URL(typeof key === "string" ? key : key.url, origin + "/m-sw.js").pathname;
  const build = ({ status, headers, body }: Stored) => new Response(status === 304 ? null : body, { status, headers });
  const context: Record<string, unknown> = {
    URL, Promise, Response, Request, Headers, AbortController, DOMException, ReadableStream, TextEncoder, TextDecoder,
    setTimeout: (...args: [(...args: any[]) => void, number?, ...any[]]) => clock.setTimeout(...args),
    // the worker's own reading of the time (the tries of a page open, askOpen) follows the hand-moved clock
    Date: class extends Date { static override now() { return clock.now(); } },
    clearTimeout: (id: number) => clock.clearTimeout(id),
    AbortSignal: { timeout: () => new AbortController().signal },
    fetch: (request: any, init?: unknown) => {
      const url: string = request.url;
      const inm: string | null = request.headers?.get?.("if-none-match") ?? null;
      fetches.push({ url, path: new URL(url).pathname, inm, request, init });
      if (control.mode === "manual") return new Promise<Response>((resolve, reject) => { pending.push({ url, resolve, reject }); });
      if (control.mode === "fail") return Promise.reject(new TypeError("Failed to fetch"));
      if (control.mode === "502") return Promise.resolve(new Response("bad gateway", { status: 502 }));
      return Promise.resolve(board.respond(url, inm));
    },
    caches: {
      keys: async () => [...storage.keys()],
      delete: async (name: string) => { control.deleted.push(name); return storage.delete(name); },
      match: async (request: string | { url: string }) => {
        for (const entries of storage.values()) { const held = entries.get(keyOf(request)); if (held) return build(held); }
        return undefined;
      },
      open: async (name: string) => {
        if (control.hangOpen) return new Promise<never>(() => {});   // a Cache Storage call that never finishes
        if (control.broken) throw new DOMException("storage is unavailable", "QuotaExceededError");
        if (!storage.has(name)) storage.set(name, new Map());
        const entries = storage.get(name)!;
        return {
          add: async (key: string) => { entries.set(keyOf(key), { status: 200, headers: {}, body: new TextEncoder().encode("added").buffer as ArrayBuffer }); },
          match: async (key: string | { url: string }) => {
            if (control.hangMatch) await new Promise<never>(() => {});
            const held = entries.get(keyOf(key));
            return held ? build(held) : undefined;
          },
          put: async (key: string | { url: string }, response: Response) => {
            if (name === CODE && control.failPutsFor.has(keyOf(key))) throw new Error("the store is full");
            if (name === CODE && control.hangPutsFor.has(keyOf(key))) await new Promise<never>(() => {});
            entries.set(keyOf(key), { status: response.status, headers: Object.fromEntries(response.headers), body: await response.arrayBuffer() });
          },
          delete: async (key: string | { url: string }) => entries.delete(keyOf(key)),
        };
      },
    },
    self: {
      location: { origin },
      addEventListener: (type: string, fn: (event: any) => void) => { handlers[type] = fn; },
      skipWaiting() {}, registration: {},
      clients: { claim: async () => { claimed.n++; }, matchAll: async () => [] },
    },
  };
  vm.runInNewContext(await readFile(path.join(ROOT, "m-sw.js"), "utf8"), context, { filename: "m-sw.js" });
  const fire = (request: { url: string; mode: string; method: string }): Event => {
    const event: Event = { answered: null, work: [] };
    handlers.fetch({ request, clientId: "", respondWith: (promise: Promise<Response>) => { event.answered = promise; },
                     waitUntil: (promise: Promise<unknown>) => { event.work.push(promise); } });
    return event;
  };
  // a page's ask for the page first (pageReload): what the worker says over the port, and when it is done
  const getPage = (url: string) => {
    const replies: Record<string, unknown>[] = [], work: Promise<unknown>[] = [];
    handlers.message({ data: { kind: "get-page", url }, ports: [{ postMessage: (message: Record<string, unknown>) => { replies.push(message); } }],
                       waitUntil: (promise: Promise<unknown>) => { work.push(promise); } });
    return { replies, finished: () => Promise.all(work) };
  };
  const navigation = (route = "/m") => ({ url: origin + route, mode: "navigate", method: "GET" });
  const subresource = (route: string) => ({ url: origin + route, mode: "no-cors", method: "GET" });
  // an event's answer, once the worker has finished what it kept running past it
  const settle = async (event: Event) => { await Promise.all(event.work); };
  const open = async (route = "/m") => {
    const request = navigation(route);
    const event = fire(request);
    assert.ok(event.answered, "the worker left the page open to the browser");
    const answer = await event.answered;
    await settle(event);
    return { answer, request, text: await answer.clone().text() };
  };
  // one file the page asks for: the worker's answer, or null when it left the file alone
  const file = async (route: string) => {
    const event = fire(subresource(route));
    if (!event.answered) return null;
    const answer = await event.answered;
    await settle(event);
    return { answer, text: await answer.clone().text() };
  };
  return { handlers, clock, fetches, pending, control, storage, claimed, fire, navigation, subresource, open, file, settle, getPage, board };
}

type Worker = Awaited<ReturnType<typeof loadWorker>>;

// one start of the app: the open, then every kept file the page asks for. What came
// from the network is what `fetches` gained, by path
async function start(worker: Worker, files: string[]) {
  const before = worker.fetches.length;
  const page = await worker.open();
  const got: Record<string, string | null> = {};
  for (const route of files) got[route] = (await worker.file(route))?.text ?? null;
  return { page, got, fetched: worker.fetches.slice(before).map(asked => asked.path) };
}

const keptKeys = (worker: Worker) => [...(worker.storage.get(CODE)?.keys() ?? [])];

test("with a kept page the open asks the board with its mark, and a 304 is answered with the kept page as a 200", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  const first = await start(worker, files);
  assert.equal(first.page.text, "<html>page one</html>");
  const second = await worker.open();
  const asked = worker.fetches[worker.fetches.length - 1];
  assert.equal(asked.path, "/m");
  assert.equal(asked.inm, '"aaaaaaaaaaaa"', "the open did not ask with the mark of the page it holds");
  assert.equal(asked.request.url, ORIGIN + "/m");
  assert.equal(asked.request.cache, "no-store", "the open may be answered from the browser's own copy");
  assert.equal(asked.request.credentials, "same-origin", "the open does not carry the session");
  assert.equal(worker.board.answered[worker.board.answered.length - 1], 304, "the board did not answer 304");
  assert.equal(second.answer.status, 200, "a navigation was answered with the 304");
  assert.equal(second.text, "<html>page one</html>", "the kept page was not the answer");
});

test("a start whose page is the same asks a page open the same address with its search, a card tap's included", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  const tapped = await worker.open("/m?box=m12");
  const asked = worker.fetches[worker.fetches.length - 1];
  assert.equal(asked.url, ORIGIN + "/m?box=m12");
  assert.equal(asked.inm, '"aaaaaaaaaaaa"');
  assert.equal(tapped.text, "<html>page one</html>");
});

test("after a 304 every listed file whose mark matches is answered from its kept copy, with no network request", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  const again = await start(worker, files);
  assert.deepEqual(again.fetched, ["/m"], "a file was asked of the board that the worker holds the current copy of");
  for (const route of files) assert.equal(again.got[route], `// ${route} one`, route);
  assert.deepEqual(worker.board.answered.slice(-1), [304]);
});

test("when the list names a new mark for one file, only that file is downloaded and kept, and the others stay kept", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  worker.board.change("/card-logic.js", "// /card-logic.js two");
  const changed = await start(worker, files);
  assert.deepEqual(changed.fetched, ["/m", "/card-logic.js"], "more than the changed file was downloaded");
  assert.equal(changed.got["/card-logic.js"], "// /card-logic.js two");
  assert.equal(changed.got["/card-markdown.js"], "// /card-markdown.js one");
  const next = await start(worker, files);
  assert.deepEqual(next.fetched, ["/m"], "the changed file was not kept with its new mark");
  assert.equal(next.got["/card-logic.js"], "// /card-logic.js two");
});

test("a changed page is the answer on that same start, with the files that moved, and replaces the kept page", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  worker.board.page = { etag: '"bbbbbbbbbbbb"', body: "<html>page two</html>" };
  worker.board.change("/card-tokens.css", "/* two */");
  const changed = await start(worker, files);
  assert.equal(changed.page.text, "<html>page two</html>", "a changed page was not loaded on the start that found it");
  assert.equal(changed.page.answer.status, 200);
  assert.deepEqual(changed.fetched, ["/m", "/card-tokens.css"]);
  const next = await worker.open();
  assert.equal(worker.fetches[worker.fetches.length - 1].inm, '"bbbbbbbbbbbb"', "the new page was not kept");
  assert.equal(next.text, "<html>page two</html>");
});

test("with nothing kept the navigation is passed on unchanged, and the page and each file are kept; the next open is a 304 and fetches no file", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  const first = await start(worker, files);
  const asked = worker.fetches[0];
  assert.equal(asked.request, first.page.request, "the navigation was not passed on as the browser made it");
  assert.equal(asked.inm, null, "the first open asked with a mark it does not hold");
  assert.equal(asked.init, undefined);
  assert.equal(first.page.text, "<html>page one</html>");
  assert.deepEqual(first.fetched, ["/m", ...files], "a file was not asked of the board on a start with nothing kept");
  assert.deepEqual(keptKeys(worker).sort(), ["/m", "/m-sw-kept/files", ...files].sort());
  assert.equal(worker.storage.has(EDITOR_CACHE), false, "the code was put in the editor's cache");
  const next = await start(worker, files);
  assert.deepEqual(next.fetched, ["/m"]);
});

test("a file whose copy failed to store is downloaded again, and one with an older mark than the list is never served, even when the download fails", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  worker.control.failPutsFor.add("/magic-box.js");
  await start(worker, files);
  assert.equal(keptKeys(worker).includes("/magic-box.js"), false);
  worker.control.failPutsFor.clear();
  const second = await start(worker, files);
  assert.deepEqual(second.fetched, ["/m", "/magic-box.js"], "a file that was never kept was not downloaded again");
  assert.equal(second.got["/magic-box.js"], "// /magic-box.js one");
  // the board moves a file on, and the download of it fails
  worker.board.change("/card-logic.js", "// /card-logic.js two");
  await worker.open();
  worker.control.mode = "fail";
  await assert.rejects(worker.file("/card-logic.js"), /Failed to fetch/, "the old copy was served in place of the failed download");
  worker.control.mode = "502";
  const refused = await worker.file("/card-logic.js");
  assert.equal(refused!.answer.status, 502, "the old copy was served in place of the board's refusal");
  assert.equal(refused!.text, "bad gateway");
  const held = worker.storage.get(CODE)!.get("/card-logic.js")!;
  assert.equal(new TextDecoder().decode(held.body), "// /card-logic.js one", "a refusal replaced the kept copy");
});

test("activate keeps the editor's cache and the code's, and deletes every other", async () => {
  const worker = await loadWorker(fakeBoard([]));
  for (const name of [EDITOR_CACHE, CODE, "facilitator-m-13", "facilitator-m-12", "some-other"]) worker.storage.set(name, new Map());
  const event: Event = { answered: null, work: [] };
  worker.handlers.activate({ waitUntil: (promise: Promise<unknown>) => { event.work.push(promise); } });
  await worker.settle(event);
  assert.deepEqual(worker.control.deleted.sort(), ["facilitator-m-12", "facilitator-m-13", "some-other"]);
  assert.deepEqual([...worker.storage.keys()].sort(), [EDITOR_CACHE, CODE]);
  assert.equal(worker.claimed.n, 1);
});

test("the squid follows its mark: kept, and downloaded only when its mark moves", async () => {
  const files = await keptFiles();
  const squid = "/m-splash-squid.png";
  assert.ok(files.includes(squid), "the squid is no longer a file kept by mark");
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  assert.ok(keptKeys(worker).includes(squid));
  assert.equal((await start(worker, files)).fetched.includes(squid), false, "the squid was downloaded though its mark had not moved");
  worker.board.change(squid, "squid two");
  const moved = await start(worker, files);
  assert.deepEqual(moved.fetched, ["/m", squid]);
  assert.equal(moved.got[squid], "squid two");
  assert.equal((await start(worker, files)).fetched.includes(squid), false);
});

test("the list survives a worker that was stopped, and a list that could not be stored is not left for the next start to read", async () => {
  const files = await keptFiles();
  const board = fakeBoard(files);
  const first = await loadWorker(board);
  await start(first, files);
  // the browser stops an idle worker between the open and the files; the next life has only the store
  const second = await loadWorker(board, { storage: first.storage });
  const alone = await second.file("/card-logic.js");
  assert.equal(alone!.text, "// /card-logic.js one");
  assert.deepEqual(second.fetches, [], "a file was asked of the board though the list in the store says its copy is current");
  // a start whose list cannot be stored: the old list must not stay to be believed
  board.change("/card-logic.js", "// /card-logic.js two");
  const third = await loadWorker(board, { storage: first.storage });
  third.control.failPutsFor.add("/m-sw-kept/files");
  await third.open();
  assert.equal(keptKeys(third).includes("/m-sw-kept/files"), false, "an old list was left in the store");
  const fourth = await loadWorker(board, { storage: first.storage });
  const downloaded = await fourth.file("/card-logic.js");
  assert.equal(downloaded!.text, "// /card-logic.js two");
  assert.deepEqual(fourth.fetches.map(asked => asked.path), ["/card-logic.js"], "a file was served on a list that no longer holds");
});

test("a store that cannot be opened leaves every answer as it came: the page open and the files are the board's", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  worker.control.broken = true;
  const opened = await worker.open();
  assert.equal(opened.text, "<html>page one</html>", "the page open failed because nothing could be kept");
  assert.equal(opened.answer.status, 200);
  assert.equal((await worker.file("/card-logic.js"))!.text, "// /card-logic.js one", "a file failed because nothing could be kept");
  assert.equal((await worker.open()).text, "<html>page one</html>");
  assert.equal(worker.fetches.every(asked => asked.inm === null), true, "a mark was sent that nothing holds");
});

test("a page that no list was sent for (loaded before this worker took over) has every file asked of the board", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  const got = await worker.file("/card-logic.js");
  assert.equal(got!.text, "// /card-logic.js one");
  assert.deepEqual(worker.fetches.map(asked => asked.path), ["/card-logic.js"]);
  assert.equal(worker.fetches[0].request.url, ORIGIN + "/card-logic.js", "the file was not asked for as the page asked");
});

test("a file with a query, and anything that is not a kept file, is left to the browser", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  for (const route of ["/card-logic.js?v=2", "/m/state?since=", "/m/state", "/state", "/dictation-worklet.js?x=1", "/clientlog"]) {
    assert.equal(await worker.file(route), null, `${route} was answered by the worker`);
  }
});

const settled = (promise: Promise<unknown>) => {
  const box = { done: false };
  promise.then(() => { box.done = true; }, () => { box.done = true; });
  return box;
};

test("an open that brings no list (the sign-in page, an older board, a proxy that drops the header) takes the list away: nothing is served from the kept copies until one comes again", async () => {
  const files = await keptFiles();
  const board = fakeBoard(files);
  const worker = await loadWorker(board);
  await start(worker, files);
  const cases: [string, () => void][] = [
    ["the sign-in page", () => { board.signedIn = false; }],
    ["an older board", () => { board.sendList = false; board.page = { etag: '"cccccccccccc"', body: "<html>older page</html>" }; }],
    ["a proxy that drops the header on a 304", () => { board.sendList = false; }],
  ];
  for (const [why, arrange] of cases) {
    board.signedIn = true; board.sendList = true; board.page = { etag: '"aaaaaaaaaaaa"', body: "<html>page one</html>" };
    await worker.open();   // a start that brings the list again
    arrange();
    board.change("/m-splash.js", `// /m-splash.js ${why}`);
    await worker.open();
    assert.equal(keptKeys(worker).includes("/m-sw-kept/files"), false, `${why}: the stored list was left`);
    const before = worker.fetches.length;
    const splash = await worker.file("/m-splash.js");
    assert.equal(splash!.text, `// /m-splash.js ${why}`, `${why}: the page ran the old code from the kept copy`);
    assert.deepEqual(worker.fetches.slice(before).map(asked => asked.path), ["/m-splash.js"], `${why}: the file was not asked of the board`);
    // nor does a later life of the worker believe a list that is gone
    const later = await loadWorker(board, { storage: worker.storage });
    assert.equal((await later.file("/m-splash.js"))!.text, `// /m-splash.js ${why}`);
    assert.deepEqual(later.fetches.map(asked => asked.path), ["/m-splash.js"], `${why}: a later life served from the kept copy`);
    // a list again, and the kept copies are served as they should be
    board.signedIn = true; board.sendList = true; board.page = { etag: '"aaaaaaaaaaaa"', body: "<html>page one</html>" };
    await worker.open();
    const back = await start(worker, files);
    assert.deepEqual(back.fetched, ["/m"], `${why}: a list that came back did not bring the kept copies back`);
  }
});

test("a kept-page read or a list write that never finishes is inside the open's 8 seconds: the white screen, or the answer, never a hang", async () => {
  const files = await keptFiles();
  for (const hang of ["hangOpen", "hangMatch"] as const) {
    const worker = await loadWorker(fakeBoard(files));
    await start(worker, files);
    worker.control[hang] = true;
    const event = worker.fire(worker.navigation());
    const done = settled(event.answered!);
    await worker.clock.advance(7999);
    assert.equal(done.done, false, `${hang}: the screen came before the limit`);
    await worker.clock.advance(1);
    assert.equal(done.done, true, `${hang}: an open waited for a store that never answered`);
    const answer = await event.answered!;
    assert.equal(answer.status, 503, hang);
    assert.ok((await answer.text()).includes("Your board isn't answering"), `${hang}: not the white screen`);
    assert.equal(worker.clock.pending(), 0, `${hang}: the limit was left running`);
  }
  // the board answered, but the list cannot be written: the answer is passed on at the limit, and the list in hand serves the files
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  worker.control.hangPutsFor.add("/m-sw-kept/files");
  const event = worker.fire(worker.navigation());
  const done = settled(event.answered!);
  await worker.clock.advance(7999);
  assert.equal(done.done, false);
  await worker.clock.advance(1);
  assert.equal(done.done, true, "an open waited for a list that was never stored");
  const answer = await event.answered!;
  assert.equal(answer.status, 200);
  assert.equal(await answer.text(), "<html>page one</html>");
  const before = worker.fetches.length;
  assert.equal((await worker.file("/card-logic.js"))!.text, "// /card-logic.js one");
  assert.equal(worker.fetches.length, before, "the list in hand was not used while its write hung");
  assert.equal(worker.clock.pending(), 0);
});

// ---- guards: these held before the worker kept anything, and still must ----

test("a sign-in page (a 200 with no marks) is passed on and nothing is stored, with or without a kept page", async () => {
  const files = await keptFiles();
  const board = fakeBoard(files);
  board.signedIn = false;
  const bare = await loadWorker(board);
  const signIn = await bare.open();
  assert.equal(signIn.text, "<html>sign in</html>");
  assert.deepEqual(keptKeys(bare), [], "the sign-in page, or a list, was kept");
  // an app that had kept the page and has been signed out
  board.signedIn = true;
  const worker = await loadWorker(board);
  await start(worker, files);
  const kept = [...keptKeys(worker)].sort();
  board.signedIn = false;
  const out = await worker.open();
  assert.equal(out.text, "<html>sign in</html>", "a signed-out app was shown its kept page");
  assert.equal(worker.fetches[worker.fetches.length - 1].inm, '"aaaaaaaaaaaa"');
  assert.deepEqual([...keptKeys(worker)].sort(), kept.filter(key => key !== "/m-sw-kept/files"),
    "the sign-in page changed what is kept, but for the list, which an open with none takes away");
  assert.equal(new TextDecoder().decode(worker.storage.get(CODE)!.get("/m")!.body), "<html>page one</html>");
});

test("with a kept page, no answer in 8 seconds, a failed request, or a 502, 503 or 504 gives the white screen, never the kept page", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  const down = async (answered: Promise<Response>, why: string) => {
    const answer = await answered;
    assert.equal(answer.status, 503, why);
    const text = await answer.text();
    assert.ok(text.includes("Your board isn't answering"), `${why}: not the white screen`);
    assert.ok(!text.includes("page one"), `${why}: the kept page was shown`);
  };
  worker.control.mode = "manual";
  const silent = worker.fire(worker.navigation());
  await worker.clock.advance(7999);
  assert.equal(worker.pending.length, 1, "the open was not asked of the board");
  await worker.clock.advance(1);
  await down(silent.answered!, "no answer in 8 seconds");
  // a lost request is asked again on a fresh request (askOpen, b45511e16): the screen comes after three
  // failed tries over three seconds, waits of 500, 1000 and 1500 ms between them, and not before
  worker.control.mode = "fail";
  const askedBefore = worker.fetches.length;
  const lost = worker.fire(worker.navigation());
  await worker.clock.advance(2999);
  assert.equal(worker.fetches.length - askedBefore, 3, "a failed request was not tried three times before the screen");
  await worker.clock.advance(1);
  await down(lost.answered!, "a failed request");
  for (const status of [502, 503, 504]) {
    worker.control.mode = "manual";
    const event = worker.fire(worker.navigation());
    await flush();
    worker.pending[worker.pending.length - 1].resolve(new Response("down", { status }));
    await down(event.answered!, `a ${status}`);
  }
  // the board then answers again: the kept page is what a 304 gives
  worker.control.mode = "board";
  assert.equal((await worker.open()).text, "<html>page one</html>");
});

// an answer whose body comes in pieces the test sends, and ends when the test says
function trickle(headers: Record<string, string> = {}) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  return {
    response: new Response(stream, { status: 200, headers }),
    send: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
    end: () => controller.close(),
  };
}

test("a slow file download is waited for for as long as bytes keep coming, and given up on after 8 seconds of none", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  worker.control.mode = "manual";
  const event = worker.fire(worker.subresource("/card-logic.js"));
  assert.ok(event.answered);
  let result: Response | null = null;
  event.answered.then(answer => { result = answer; });
  await worker.clock.advance(0);
  assert.equal(worker.fetches.length, 1);
  // the answer starts, then the rest takes a minute and a half, a piece every 5 seconds
  const body = trickle({ etag: '"000000000002"' });
  worker.pending[0].resolve(body.response);
  let text = "";
  for (let piece = 0; piece < 18; piece++) {
    await worker.clock.advance(5000);
    body.send(`// piece ${piece}\n`);
    text += `// piece ${piece}\n`;
    await worker.clock.advance(0);
  }
  assert.equal<Response | null>(result, null, "the worker gave up on a download that was still coming");
  body.end();
  await worker.clock.advance(0);
  assert.equal(await result!.text(), text);
  assert.equal(worker.clock.pending(), 0, "a timer is left running on the download");
  // the same file, and the board goes quiet part way: the download fails, and no copy stands in for it
  const quiet = worker.fire(worker.subresource("/card-logic.js"));
  const failed = assert.rejects(quiet.answered!, /went quiet/);
  await worker.clock.advance(0);
  const second = trickle();
  worker.pending[1].resolve(second.response);
  await worker.clock.advance(0);
  second.send("// a first piece\n");
  await worker.clock.advance(7999);
  await worker.clock.advance(1);
  await failed;
  // and an answer that never starts is given up on the same way
  const silent = worker.fire(worker.subresource("/card-markdown.js"));
  const never = assert.rejects(silent.answered!, /did not answer/);
  await worker.clock.advance(8000);
  await never;
});

test("on a loopback address nothing new is intercepted, and the navigation passes unchanged", async () => {
  const files = await keptFiles();
  for (const origin of ["http://localhost:8877", "http://127.0.0.1:8877", "http://[::1]:8877"]) {
    const worker = await loadWorker(fakeBoard(files), { origin });
    const opened = await worker.open();
    assert.equal(worker.fetches[0].request, opened.request, `${origin}: the navigation was not passed on as it came`);
    assert.equal(worker.fetches[0].inm, null);
    assert.equal(opened.text, "<html>page one</html>");
    assert.deepEqual(keptKeys(worker), [], `${origin}: the worker kept something`);
    for (const route of files) assert.equal(await worker.file(route), null, `${origin}: ${route} was answered by the worker`);
    // and a second open is again asked whole, with no mark
    await worker.open();
    assert.equal(worker.fetches[worker.fetches.length - 1].inm, null);
    assert.equal(worker.fetches.length, 2);
  }
});

// ---- a changed page in two parts, and the silence watch on the page itself ----

const CURTAIN = "<!doctype html><html><head><style>#loading{}</style></head><body><div id=\"loading\"></div>\n<script>/* the ball */</script>\n<!-- the curtain ends here -->";
const REST = "\n<style>/* the page's sheet */</style><div id=\"page\">the board</div><script>/* the page */</script></body></html>";
const text = (bytes: BufferSource | undefined) => new TextDecoder().decode(bytes);

// a worker that has kept a page once, and the board's next answer to its open held in the test's hand
async function holdingPageOne() {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  const body = trickle({ "content-type": "text/html", etag: '"bbbbbbbbbbbb"', "x-phone-files": worker.board.list() });
  worker.control.mode = "manual";
  const event = worker.fire(worker.navigation());
  await flush();
  worker.pending[worker.pending.length - 1].resolve(body.response);
  return { worker, body, event, answered: settled(event.answered!) };
}

test("a changed page goes out in two parts: the curtain as soon as it is whole, the rest once it is whole, and the page is kept when it has all come", async () => {
  const { worker, body, event, answered } = await holdingPageOne();
  // the curtain comes in two pieces and its marker is cut in the middle: nothing is answered until it is whole
  body.send(CURTAIN.slice(0, 40));
  await worker.clock.advance(5000);
  body.send(CURTAIN.slice(40, CURTAIN.length - 10));
  await worker.clock.advance(5000);
  assert.equal(answered.done, false, "the page was answered before its curtain was whole");
  body.send(CURTAIN.slice(CURTAIN.length - 10));
  await worker.clock.advance(0);
  assert.equal(answered.done, true, "the curtain was not forwarded when it was whole");
  const answer = await event.answered!;
  assert.equal(answer.status, 200);
  const reader = answer.body!.getReader();
  const first = await reader.read();
  assert.equal(text(first.value), CURTAIN, "the first part is not the curtain up to its marker");
  // the rest takes a while, a piece every 5 seconds, and goes out once, whole
  const secondRead = reader.read(), second = settled(secondRead);
  body.send(REST.slice(0, 30));
  await worker.clock.advance(5000);
  body.send(REST.slice(30, 60));
  await worker.clock.advance(5000);
  assert.equal(second.done, false, "a part of the rest went out before it was whole");
  body.send(REST.slice(60));
  body.end();
  await worker.clock.advance(0);
  assert.equal(second.done, true);
  const rest = await secondRead;
  assert.equal(rest.done, false);
  assert.equal(text(rest.value), REST, "the rest did not go out whole, as one piece");
  assert.equal((await reader.read()).done, true);
  await worker.settle(event);
  assert.equal(text(worker.storage.get(CODE)!.get("/m")!.body), CURTAIN + REST, "the whole page was not kept");
  assert.equal(worker.storage.get(CODE)!.get("/m")!.headers["etag"], '"bbbbbbbbbbbb"');
  assert.equal(worker.storage.get(CODE)!.get("/m")!.headers["content-encoding"], undefined, "a content-encoding was kept with plain bytes");
  assert.equal(worker.clock.pending(), 0, "a timer is left running on the page");
});

test("a page that goes quiet before its curtain is whole is the white screen, whole; one that goes quiet after it gets the screen over the curtain, and is not kept", async () => {
  // before the curtain is whole
  const early = await holdingPageOne();
  early.body.send(CURTAIN.slice(0, 40));
  await early.worker.clock.advance(7999);
  assert.equal(early.answered.done, false, "the screen came before 8 seconds of silence");
  await early.worker.clock.advance(1);
  assert.equal(early.answered.done, true);
  const down = await early.event.answered!;
  assert.equal(down.status, 503);
  const downText = await down.text();
  assert.ok(downText.includes("Your board isn't answering") && downText.startsWith("<!doctype html>"), "not the white screen as a whole page");
  assert.ok(!downText.includes("the ball"), "a part of the page went out with the screen");
  // after it
  const late = await holdingPageOne();
  late.body.send(CURTAIN + REST.slice(0, 20));
  await late.worker.clock.advance(0);
  const answer = await late.event.answered!;
  const reader = answer.body!.getReader();
  assert.equal(text((await reader.read()).value), CURTAIN);
  const nextRead = reader.read(), next = settled(nextRead);
  await late.worker.clock.advance(7999);
  assert.equal(next.done, false, "the screen came before 8 seconds of silence");
  await late.worker.clock.advance(1);
  assert.equal(next.done, true);
  const tail = text((await nextRead).value);
  assert.ok(tail.includes("Your board isn't answering"), "the screen did not follow the curtain");
  assert.ok(!tail.includes("the page's sheet"), "a part of the rest went out with the screen");
});

test("the screen laid over a curtain is the sheet and the body of the white screen, with the body marked, and it ends the page", async () => {
  const { worker, body, event } = await holdingPageOne();
  body.send(CURTAIN + REST.slice(0, 20));
  await worker.clock.advance(0);
  const reader = (await event.answered!).body!.getReader();
  assert.equal(text((await reader.read()).value), CURTAIN);
  const after = reader.read();
  await worker.clock.advance(8000);
  const tail = text((await after).value);
  assert.ok(tail.startsWith("<style>"), "the screen does not begin with its sheet");
  assert.ok(tail.includes('document.body.classList.add("down");'), "the body is not marked for the screen");
  assert.ok(tail.includes('<div id="serverdown"') && tail.includes("Your board isn't answering") && tail.includes("Trying again"));
  assert.ok(!tail.includes("<!doctype") && !tail.includes("<title>"), "a second document began in the middle of the first");
  assert.equal((await reader.read()).done, true);
  // the page that went quiet is not the kept one
  await worker.settle(event);
  assert.equal(text(worker.storage.get(CODE)!.get("/m")!.body), "<html>page one</html>", "a page that did not come whole was kept");
});

test("a page with no marker in it is answered whole or not at all", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  const body = trickle({ "content-type": "text/html", etag: '"bbbbbbbbbbbb"', "x-phone-files": worker.board.list() });
  worker.control.mode = "manual";
  const event = worker.fire(worker.navigation());
  await flush();
  worker.pending[worker.pending.length - 1].resolve(body.response);
  const answered = settled(event.answered!);
  body.send("<html>half a page");
  await worker.clock.advance(5000);
  assert.equal(answered.done, false, "half of a page with no curtain was forwarded");
  body.send(" and the other half</html>");
  body.end();
  await worker.clock.advance(0);
  assert.equal(await (await event.answered!).text(), "<html>half a page and the other half</html>");
  // and when it goes quiet, nothing but the screen
  const quiet = worker.fire(worker.navigation());
  await flush();
  const second = trickle({ "content-type": "text/html", etag: '"cccccccccccc"', "x-phone-files": worker.board.list() });
  worker.pending[worker.pending.length - 1].resolve(second.response);
  second.send("<html>half a page");
  await worker.clock.advance(8000);
  const down = await quiet.answered!;
  assert.equal(down.status, 503);
  assert.ok((await down.text()).includes("Your board isn't answering"));
});

// ---- a page that is about to reload itself asks for the page first ----

const said = (replies: Record<string, unknown>[]) => replies.map(reply => ({ ...reply }));

test("a page asks for the page first: the worker has it, every file that moved and the page's list, and the reload is answered from that, once, with no ask of the board", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  worker.board.page = { etag: '"bbbbbbbbbbbb"', body: "<html>page two</html>" };
  worker.board.change("/card-logic.js", "// /card-logic.js two");
  const before = worker.fetches.length;
  const ask = worker.getPage(ORIGIN + "/m");
  assert.deepEqual(said(ask.replies), [{ kind: "get-page", asked: true }], "the ask was not taken at once");
  await ask.finished();
  assert.deepEqual(said(ask.replies), [{ kind: "get-page", asked: true }, { kind: "get-page", ok: true }]);
  assert.deepEqual(worker.fetches.slice(before).map(asked => asked.path), ["/m", "/card-logic.js"], "more than the page and the file that moved was asked of the board");
  assert.equal(worker.fetches[before].inm, '"aaaaaaaaaaaa"', "the page was asked for without the mark of the one the worker holds");
  assert.equal(text(worker.storage.get(CODE)!.get("/m")!.body), "<html>page two</html>", "the new page was not kept");
  // the reload: answered at once with the board's answer, and no ask
  const after = worker.fetches.length;
  const reloaded = await worker.open();
  assert.equal(reloaded.answer.status, 200);
  assert.equal(reloaded.text, "<html>page two</html>");
  assert.equal(worker.fetches.length, after, "the reload asked the board");
  assert.equal((await worker.file("/card-logic.js"))!.text, "// /card-logic.js two", "the file that moved was not in hand for the reload");
  assert.equal(worker.fetches.length, after, "a file was asked of the board by the reload");
  // used once: the next open asks, with the mark of the page now kept
  const next = await worker.open();
  assert.equal(worker.fetches.length, after + 1);
  assert.equal(worker.fetches[after].inm, '"bbbbbbbbbbbb"');
  assert.equal(next.text, "<html>page two</html>");
  assert.equal(worker.clock.pending(), 0);
});

test("a page whose copy the board says is current is answered from the copy for the reload, with its files in hand and nothing fetched but the page's mark", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  const before = worker.fetches.length;
  const ask = worker.getPage(ORIGIN + "/m");
  await ask.finished();
  assert.deepEqual(said(ask.replies), [{ kind: "get-page", asked: true }, { kind: "get-page", ok: true }]);
  assert.deepEqual(worker.fetches.slice(before).map(asked => asked.path), ["/m"]);
  assert.equal(worker.board.answered[worker.board.answered.length - 1], 304);
  const after = worker.fetches.length;
  assert.equal((await worker.open()).text, "<html>page one</html>");
  assert.equal(worker.fetches.length, after, "the reload asked the board");
});

test("a file that was never kept is fetched too, so the reload needs nothing from the board", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  const ask = worker.getPage(ORIGIN + "/m");   // a worker that holds nothing yet: the page is fetched whole, with every file
  await ask.finished();
  assert.deepEqual(said(ask.replies), [{ kind: "get-page", asked: true }, { kind: "get-page", ok: true }]);
  assert.deepEqual(worker.fetches.map(asked => asked.path), ["/m", ...files]);
  assert.equal(worker.fetches[0].inm, null);
  const after = worker.fetches.length;
  const start1 = await start(worker, files);
  assert.deepEqual(start1.fetched, [], "the reload asked the board for something");
  assert.equal(start1.page.text, "<html>page one</html>");
  assert.equal(worker.fetches.length, after);
});

test("when the board does not give the page the worker says so, holds nothing, and the open that follows asks the board as it always did", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  // no answer at all in 8 seconds
  worker.control.mode = "manual";
  const silent = worker.getPage(ORIGIN + "/m");
  await worker.clock.advance(7999);
  assert.deepEqual(said(silent.replies), [{ kind: "get-page", asked: true }], "the worker answered before 8 seconds");
  await worker.clock.advance(1);
  await silent.finished();
  assert.deepEqual(said(silent.replies), [{ kind: "get-page", asked: true }, { kind: "get-page", ok: false }]);
  // a proxy's 502, and a failed request
  for (const how of ["502", "fail"] as const) {
    worker.control.mode = how;
    const ask = worker.getPage(ORIGIN + "/m");
    await ask.finished();
    assert.deepEqual(said(ask.replies).at(-1), { kind: "get-page", ok: false }, how);
  }
  // a page that goes quiet in the middle of its body
  worker.control.mode = "manual";
  worker.board.page = { etag: '"bbbbbbbbbbbb"', body: "<html>page two</html>" };
  const half = worker.getPage(ORIGIN + "/m");
  await flush();
  const body = trickle({ "content-type": "text/html", etag: '"bbbbbbbbbbbb"', "x-phone-files": worker.board.list() });
  worker.pending[worker.pending.length - 1].resolve(body.response);
  body.send("<html>page t");
  await worker.clock.advance(8000);
  await half.finished();
  assert.deepEqual(said(half.replies).at(-1), { kind: "get-page", ok: false });
  assert.equal(text(worker.storage.get(CODE)!.get("/m")!.body), "<html>page one</html>", "half a page was kept");
  // a file that goes quiet: the page came, and the file that moved is asked for and never comes
  worker.board.change("/card-logic.js", "// /card-logic.js two");
  const mark = worker.pending.length;
  const filesAsk = worker.getPage(ORIGIN + "/m");
  const until = async (done: () => boolean) => { for (let k = 0; k < 50 && !done(); k++) await flush(); };
  await until(() => worker.pending.length > mark);
  worker.pending[mark].resolve(worker.board.respond(worker.pending[mark].url, '"aaaaaaaaaaaa"'));
  await until(() => worker.pending.length > mark + 1);
  assert.equal(new URL(worker.pending[mark + 1].url).pathname, "/card-logic.js");
  await worker.clock.advance(8000);
  await filesAsk.finished();
  assert.deepEqual(said(filesAsk.replies).at(-1), { kind: "get-page", ok: false });
  // nothing was held for the open: it asks the board
  worker.control.mode = "board";
  const before = worker.fetches.length;
  await worker.open();
  assert.equal(worker.fetches.length > before, true, "an open was answered from a page the worker never had whole");
});

test("a signed-out phone's reload is the board's own answer, the password page, and it takes the list away", async () => {
  const files = await keptFiles();
  const board = fakeBoard(files);
  const worker = await loadWorker(board);
  await start(worker, files);
  board.signedIn = false;
  const ask = worker.getPage(ORIGIN + "/m");
  await ask.finished();
  assert.deepEqual(said(ask.replies), [{ kind: "get-page", asked: true }, { kind: "get-page", ok: true }]);
  assert.equal(keptKeys(worker).includes("/m-sw-kept/files"), false, "the list was left though the board turned the session away");
  const after = worker.fetches.length;
  const reloaded = await worker.open();
  assert.equal(reloaded.text, "<html>sign in</html>");
  assert.equal(worker.fetches.length, after);
});

test("what is held is for the address that asked, for 30 seconds, and goes with the worker; the Mac's own address and a stranger's are nothing to hold", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  worker.board.page = { etag: '"bbbbbbbbbbbb"', body: "<html>page two</html>" };
  // another address asked for: the one open of /m is not it
  await worker.getPage(ORIGIN + "/m?box=m12").finished();
  const before = worker.fetches.length;
  await worker.open("/m");
  assert.equal(worker.fetches.length > before, true, "an open of another address was given the held page");
  // and held for the address that asked, an open of it is not given it after 30 seconds
  await worker.getPage(ORIGIN + "/m?box=m12#top").finished();
  const held = worker.fetches.length;
  await worker.clock.advance(29999);
  await worker.clock.advance(1);
  await worker.open("/m?box=m12");
  assert.equal(worker.fetches.length > held, true, "a held page was given after 30 seconds");
  assert.equal(worker.clock.pending(), 0);
  // an address that is not the page's, and one of another origin, are answered as given and fetch nothing
  const count = worker.fetches.length;
  for (const url of [ORIGIN + "/state", "https://elsewhere.test/m", "not a url", undefined as unknown as string]) {
    const ask = worker.getPage(url);
    await ask.finished();
    assert.deepEqual(said(ask.replies).at(-1), { kind: "get-page", ok: true }, String(url));
  }
  assert.equal(worker.fetches.length, count);
  // the Mac's own address keeps nothing
  const here = await loadWorker(fakeBoard(files), { origin: "http://127.0.0.1:8877" });
  const ask = here.getPage("http://127.0.0.1:8877/m");
  await ask.finished();
  assert.deepEqual(said(ask.replies).at(-1), { kind: "get-page", ok: true });
  assert.deepEqual(here.fetches, []);
  assert.deepEqual(keptKeys(here), []);
});

test("two asks for the same page while one is out share the one fetch", async () => {
  const files = await keptFiles();
  const worker = await loadWorker(fakeBoard(files));
  await start(worker, files);
  const before = worker.fetches.length;
  const first = worker.getPage(ORIGIN + "/m"), second = worker.getPage(ORIGIN + "/m");
  await Promise.all([first.finished(), second.finished()]);
  assert.deepEqual(said(first.replies).at(-1), { kind: "get-page", ok: true });
  assert.deepEqual(said(second.replies).at(-1), { kind: "get-page", ok: true });
  assert.equal(worker.fetches.length - before, 1, "the page was fetched twice");
});

test("the page and the password page keep the board's frame headers however the worker answers them: split, kept, or held for a reload", async () => {
  const GUARD = { "content-security-policy": "frame-ancestors 'none'", "x-frame-options": "DENY" };
  const guarded = (answer: Response, what: string) => {
    assert.equal(answer.headers.get("content-security-policy"), GUARD["content-security-policy"], `${what} lost the board's frame policy`);
    assert.equal(answer.headers.get("x-frame-options"), GUARD["x-frame-options"], `${what} lost the board's X-Frame-Options`);
  };
  const files = await keptFiles();
  const board = fakeBoard(files);
  board.guard = GUARD;
  const worker = await loadWorker(board);
  await start(worker, files);
  // a changed page with the curtain's marker goes out in two parts, and is kept, with the board's headers
  board.page = { etag: '"bbbbbbbbbbbb"', body: CURTAIN + REST };
  const split = await worker.open();
  assert.equal(split.text, CURTAIN + REST);
  guarded(split.answer, "a page sent in two parts");
  assert.equal(worker.storage.get(CODE)!.get("/m")!.headers["x-frame-options"], "DENY", "the kept page lost the board's X-Frame-Options");
  // the next open, a 304, is answered from the kept page
  const same = await worker.open();
  assert.equal(worker.board.answered.at(-1), 304);
  guarded(same.answer, "the kept page answering a 304");
  // a page fetched first for a reload, changed and then the same
  board.page = { etag: '"cccccccccccc"', body: "<html>page three</html>" };
  await worker.getPage(ORIGIN + "/m").finished();
  guarded((await worker.open()).answer, "a changed page held for the reload");
  await worker.getPage(ORIGIN + "/m").finished();
  guarded((await worker.open()).answer, "a current page held for the reload");
  // and the password page, when the board turned the session away
  board.signedIn = false;
  await worker.getPage(ORIGIN + "/m").finished();
  const signin = await worker.open();
  assert.equal(signin.text, "<html>sign in</html>");
  guarded(signin.answer, "the password page held for the reload");
});
