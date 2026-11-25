// The page's own reload, fetch first. A phone page that reloads itself (onto new files after an
// update, out of the white screen, after its sign-in ended) used to be blank from the moment the
// reload began until the new page's first paint. So it asks its worker for the page first, over a
// channel, and reloads only when the worker has it from the board, whole, so the reload is answered
// at once. The board not giving the page is an answer too: the caller's screen stays and tries
// again, and the page never reloads into a wait. A page with no worker that can fetch it (none, or
// one from before this) asks the board itself, as it did, and reloads once the board has answered.
// The Mac's own address keeps its plain reload, unless the caller asks for the board to be heard first.
//
// The function is the worker's own text in m-sw.js, which its white screen runs, and a copy in
// m.html; the two are held to the same text here. Everything runs in node:vm on a clock this test
// moves by hand, against a fake page and a fake worker. No browser and no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read = (name: string) => readFile(path.join(ROOT, name), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));

// a top-level function as the file writes it, from its first line to its closing brace
function functionText(source: string, head: string, file: string): string {
  const start = source.indexOf(head);
  assert.notEqual(start, -1, `${file} has no ${head}`);
  const end = source.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `${file}'s ${head} does not end`);
  return source.slice(start, end + 2);
}

// a clock the test moves by hand
function fakeClock() {
  let now = 0, seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout(fn: () => void, ms = 0) { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout(id: number) { timers.delete(id); },
    pending: () => timers.size,
    async advance(ms: number) {
      const until = now + ms;
      for (;;) {
        await flush();
        let next: [number, { at: number; fn: () => void }] | null = null;
        for (const entry of timers) if (entry[1].at <= until && (!next || entry[1].at < next[1].at)) next = entry;
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = until;
      await flush();
    },
  };
}

type Worker = { messages: { message: Record<string, unknown>; reply(data: unknown): void }[]; postMessage(message: Record<string, unknown>, ports: MessagePort[]): void };

// the page the function runs in, and the worker that controls it
function pageOf(options: { host?: string; controller?: boolean; fetch?: (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean }> } = {}) {
  const clock = fakeClock();
  const { host = "board.tail1234.ts.net", controller = true } = options;
  const page = { reloads: 0, fetches: [] as string[] };
  const worker: Worker = {
    messages: [],
    postMessage(message, ports) { this.messages.push({ message, reply: data => ports[0].postMessage(data) }); },
  };
  const context: Record<string, unknown> = {
    Promise, AbortController, MessageChannel, setTimeout: (fn: () => void, ms?: number) => clock.setTimeout(fn, ms),
    clearTimeout: (id: number) => clock.clearTimeout(id),
    location: { hostname: host, href: "https://board.tail1234.ts.net/m?box=m12", reload: () => { page.reloads++; } },
    navigator: { serviceWorker: controller ? { controller: worker } : {} },
    fetch: (url: string, init: { signal: AbortSignal }) => {
      page.fetches.push(url);
      return options.fetch ? options.fetch(url, init) : Promise.resolve({ ok: true });
    },
  };
  return { clock, page, worker, context };
}

async function load(context: Record<string, unknown>, source: string): Promise<(still?: () => boolean, hearFirst?: boolean) => Promise<boolean>> {
  vm.createContext(context);
  return vm.runInContext(source + "\n;pageReload", context, { filename: "pageReload" });
}

const settled = (promise: Promise<unknown>) => {
  const box = { done: false, value: undefined as unknown };
  promise.then(value => { box.done = true; box.value = value; }, () => { box.done = true; });
  return box;
};

test("the two copies of the page's reload are the same text, and the worker's white screen runs it", async () => {
  const worker = functionText(await read("m-sw.js"), "function pageReload(", "m-sw.js");
  const page = functionText(await read("m.html"), "function pageReload(", "m.html");
  assert.equal(page, worker, "m.html's reload is not the worker's");
  const screen = (await read("m-sw.js")).match(/const DOWN_BODY = `[\s\S]*?<\/script>`;/)![0];
  assert.ok(screen.includes("${pageReload}"), "the white screen does not carry the reload");
  // the board heard first, on the Mac's own address too, as the screen's try always did
  assert.ok(screen.includes("downRetry(document.querySelector(\"#serverdown .retry\"), () => pageReload(undefined, true))"),
    "the white screen's try is not the reload that hears the board first");
});

test("with a worker that has the page, the page reloads once the worker says it has, and not before", async () => {
  const { clock, page, worker, context } = pageOf();
  const pageReload = await load(context, functionText(await read("m-sw.js"), "function pageReload(", "m-sw.js"));
  const done = settled(pageReload());
  await clock.advance(0);
  assert.equal(worker.messages.length, 1);
  assert.deepEqual({ ...worker.messages[0].message }, { kind: "get-page", url: "https://board.tail1234.ts.net/m?box=m12" });
  // the worker has taken the ask, and the board's answer takes a minute: the page is still where it was
  worker.messages[0].reply({ kind: "get-page", asked: true });
  await clock.advance(59000);
  assert.equal(page.reloads, 0, "the page reloaded before the worker had the page");
  assert.equal(done.done, false);
  worker.messages[0].reply({ kind: "get-page", ok: true });
  await clock.advance(0);
  assert.equal(page.reloads, 1);
  assert.equal(done.value, true);
  assert.deepEqual(page.fetches, [], "the page asked the board itself beside the worker");
  assert.equal(clock.pending(), 0, "a timer is left running");
});

test("a board that did not give the page is false, and the page stays where it is, ready to ask again", async () => {
  const { clock, page, worker, context } = pageOf();
  const pageReload = await load(context, functionText(await read("m-sw.js"), "function pageReload(", "m-sw.js"));
  const done = settled(pageReload());
  await clock.advance(0);
  worker.messages[0].reply({ kind: "get-page", asked: true });
  worker.messages[0].reply({ kind: "get-page", ok: false });
  await clock.advance(0);
  assert.equal(done.value, false);
  assert.equal(page.reloads, 0, "the page reloaded into a board that did not answer");
  // a worker that took the ask and then said nothing for a minute is the same
  const second = settled(pageReload());
  await clock.advance(0);
  worker.messages[1].reply({ kind: "get-page", asked: true });
  await clock.advance(59999);
  assert.equal(second.done, false);
  await clock.advance(1);
  assert.equal(second.value, false);
  assert.equal(page.reloads, 0);
});

test("a page that is no longer wanted when the page has come is not reloaded, and the answer is still true", async () => {
  const { clock, page, worker, context } = pageOf();
  const pageReload = await load(context, functionText(await read("m-sw.js"), "function pageReload(", "m-sw.js"));
  let wanted = true;
  const done = settled(pageReload(() => wanted));
  await clock.advance(0);
  worker.messages[0].reply({ kind: "get-page", asked: true });
  wanted = false;
  worker.messages[0].reply({ kind: "get-page", ok: true });
  await clock.advance(0);
  assert.equal(done.value, true);
  assert.equal(page.reloads, 0);
});

test("with no worker, or one that never answers the ask (from before this), the page asks the board itself and reloads once the board has", async () => {
  for (const how of ["no controller", "a worker that says nothing"] as const) {
    const answers: { resolve(value: { ok: boolean }): void; reject(error: Error): void; signal: AbortSignal }[] = [];
    const { clock, page, worker, context } = pageOf({
      controller: how !== "no controller",
      fetch: (url, init) => new Promise((resolve, reject) => { answers.push({ resolve, reject, signal: init.signal }); }),
    });
    const pageReload = await load(context, functionText(await read("m-sw.js"), "function pageReload(", "m-sw.js"));
    const done = settled(pageReload());
    await clock.advance(0);
    if (how !== "no controller") {
      assert.equal(worker.messages.length, 1, `${how}: the worker was not asked`);
      assert.equal(answers.length, 0, `${how}: the page fetched before giving the worker its 3 seconds`);
      await clock.advance(2999);
      assert.equal(answers.length, 0);
      await clock.advance(1);
    }
    assert.equal(answers.length, 1, `${how}: the page did not ask the board itself`);
    assert.equal(page.reloads, 0, `${how}: the page reloaded before the board answered`);
    // the board refuses, then fails, then says nothing for 8 seconds: never a reload
    answers[0].resolve({ ok: false });
    await clock.advance(0);
    assert.equal(done.value, false);
    const again = settled(pageReload());
    await clock.advance(0);
    if (how !== "no controller") await clock.advance(3000);
    answers[1].reject(new TypeError("Failed to fetch"));
    await clock.advance(0);
    assert.equal(again.value, false);
    const silent = settled(pageReload());
    await clock.advance(0);
    if (how !== "no controller") await clock.advance(3000);
    await clock.advance(7999);
    assert.equal(answers[2].signal.aborted, false);
    await clock.advance(1);
    assert.equal(answers[2].signal.aborted, true, `${how}: a try the board never answers was waited on for ever`);
    answers[2].reject(new DOMException("aborted", "AbortError"));
    await clock.advance(0);
    assert.equal(silent.value, false);
    assert.equal(page.reloads, 0, `${how}: a reload into a board that did not answer`);
    // the board answers: reload
    const good = settled(pageReload());
    await clock.advance(0);
    if (how !== "no controller") await clock.advance(3000);
    answers[3].resolve({ ok: true });
    await clock.advance(0);
    assert.equal(good.value, true);
    assert.equal(page.reloads, 1);
    assert.equal(answers[3].signal.aborted, true, "the page's words were waited for instead of reloading");
  }
});

test("the Mac's own address reloads at once as it always did, unless the caller says the board is to be heard first", async () => {
  for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
    const answers: { resolve(value: { ok: boolean }): void }[] = [];
    const { clock, page, worker, context } = pageOf({ host, fetch: () => new Promise(resolve => { answers.push({ resolve }); }) });
    const pageReload = await load(context, functionText(await read("m-sw.js"), "function pageReload(", "m-sw.js"));
    assert.equal(await pageReload(), true);
    assert.equal(page.reloads, 1, `${host}: the reload was not made at once`);
    assert.deepEqual([worker.messages.length, answers.length], [0, 0], `${host}: something was asked first`);
    // the white screen and the page that did not start hear the board first, there too, and never ask the worker
    const heard = settled(pageReload(undefined, true));
    await clock.advance(0);
    assert.equal(page.reloads, 1, `${host}: reloaded before the board was heard`);
    assert.equal(worker.messages.length, 0, `${host}: the worker was asked on the Mac's own address`);
    answers[0].resolve({ ok: true });
    await clock.advance(0);
    assert.equal(heard.value, true);
    assert.equal(page.reloads, 2);
  }
});
