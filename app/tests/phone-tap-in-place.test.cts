// A tap on a notification that iOS shows itself loads /m?box=<card> in the window
// the app is already in, which leaves a page behind the board and takes the left
// edge swipe away from the drawer. The worker answers that navigation itself when
// the page is open: it hands the card to the page and answers 204, so nothing is
// loaded. These tests run the worker's own file against fake clients, with no
// browser and no board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { fakeIndexedDB }: import("./push-record-fixture.cts").Api = require("./push-record-fixture.cts");

const SOURCE = process.env.PHONE_WORKER_SOURCE || path.resolve(__dirname, "..", "m-sw.js");

// what a fake page does when the worker hands it a card over a port
type Answer = "take" | "decline" | "silent" | "throw";
interface FakePage {
  id: string;
  url: string;
  answer?: Answer;
  focused?: boolean;
  visible?: boolean;
  handed: { message: { box?: string; tap?: string }; port: boolean }[];
}

let made = 0;
function page(url: string, answer: Answer, over: Partial<FakePage> = {}): FakePage {
  return { id: "page-" + ++made, url, answer, handed: [], ...over };
}

async function worker(pages: FakePage[]) {
  const handlers: Record<string, (event: object) => void> = {};
  const loaded: string[] = [];
  // what the board is told, in the batches the worker sends to /clientlog
  const told: { kind: string; [field: string]: unknown }[] = [];
  const clients = pages.map(fake => ({
    id: fake.id,
    url: fake.url,
    focused: !!fake.focused,
    visibilityState: fake.visible ? "visible" : "hidden",
    postMessage(message: { box?: string; tap?: string }, transfer?: MessagePort[]) {
      fake.handed.push({ message: JSON.parse(JSON.stringify(message)), port: !!transfer?.length });
      if (fake.answer === "throw") throw new Error("client disappeared");
      const port = transfer?.[0];
      if (!port) return;
      if (fake.answer === "take") port.postMessage(true);
      if (fake.answer === "decline") port.postMessage(false);
    },
  }));
  const context = {
    URL, Promise, Response, MessageChannel, AbortSignal, crypto,
    // the deadline for a page that says nothing, and the 8 seconds the page open waits, are shortened
    setTimeout: (fn: (...args: unknown[]) => void, ms: number, ...args: unknown[]) => setTimeout(fn, Math.min(ms, 40), ...args),
    clearTimeout,
    indexedDB: fakeIndexedDB(),
    fetch: async (request: string | { url: string }, init?: { body: string }) => {
      if (typeof request === "string") {
        assert.equal(request, "/clientlog");
        told.push(...JSON.parse(init!.body).reports);
        return { ok: true, status: 200 };
      }
      loaded.push(new URL(request.url).pathname + new URL(request.url).search);
      return new Response("the board", { status: 200 });
    },
    caches: { keys: async () => [], open: async () => ({ addAll: async () => {} }) },
    self: {
      location: { origin: "https://board.test" },
      addEventListener: (type: string, fn: (event: object) => void) => { handlers[type] = fn; },
      skipWaiting() {},
      registration: { showNotification: async () => {} },
      clients: {
        claim: async () => {},
        matchAll: async () => clients,
        openWindow: async () => {},
      },
    },
  };
  vm.runInNewContext(await readFile(SOURCE, "utf8"), context, { filename: "m-sw.js" });
  // a navigation, as the browser hands it to the fetch listener: what the worker
  // answers it with, or null when it leaves the navigation alone
  const navigate = async (address: string, mode = "navigate", clientId = "") => {
    const given: { answer?: Promise<Response> } = {};
    const extended: Promise<unknown>[] = [];
    handlers.fetch({
      request: { method: "GET", url: "https://board.test" + address, mode },
      clientId,
      respondWith: (promise: Promise<Response>) => { given.answer = promise; },
      waitUntil: (promise: Promise<unknown>) => { extended.push(promise); },
    });
    const response = given.answer ? await given.answer : null;
    await Promise.all(extended);
    return response;
  };
  return { navigate, loaded, told };
}

const BOARD = "https://board.test/m";

test("a tap's navigation with the page open is answered 204 and the page is handed the card", async () => {
  const open = page(BOARD, "take", { focused: true, visible: true });
  const harness = await worker([open]);
  const answer = await harness.navigate("/m?box=m101");
  assert.equal(answer?.status, 204);
  assert.deepEqual(harness.loaded, [], "the navigation reached the server");
  assert.equal(open.handed.length, 1);
  assert.equal(open.handed[0].port, true, "no port was handed to answer on");
  assert.deepEqual(Object.keys(open.handed[0].message), ["box", "tap"]);
  assert.equal(open.handed[0].message.box, "m101");
  assert.match(open.handed[0].message.tap!, /^[0-9a-f]{8}$/);
});

test("the page may be in the background, or sit at another card's address", async () => {
  for (const url of [BOARD, BOARD + "?box=m5", BOARD + "?mac=1", BOARD + "?box=m5#top"]) {
    const open = page(url, "take", { visible: false });
    const harness = await worker([open]);
    const answer = await harness.navigate("/m?box=m9");
    assert.equal(answer?.status, 204, url);
    assert.deepEqual(harness.loaded, [], url);
    assert.equal(open.handed[0].message.box, "m9", url);
  }
});

// a page's own reload, the white screen's retry and a page sent where it already is
// all ask for the address the page is on, and the browser makes that load replace
// the page in its place: nothing is added behind the board, so it is left to load
test("a page asked for the address it is already at is left to load", async () => {
  for (const url of [BOARD + "?box=m5", BOARD + "?box=m5#top"]) {
    const open = page(url, "take", { focused: true, visible: true });
    const harness = await worker([open]);
    const answer = await harness.navigate("/m?box=m5");
    assert.equal(answer?.status, 200, url);
    assert.deepEqual(harness.loaded, ["/m?box=m5"], url);
    assert.deepEqual(open.handed, [], url);
  }
});

test("a page asked for its own address by the browser is not swapped for another page that is open", async () => {
  const reloading = page(BOARD + "?box=m5", "take", { visible: true });
  const other = page(BOARD, "take", { focused: true, visible: true });
  const harness = await worker([reloading, other]);
  // the browser says which page the navigation comes from
  const answer = await harness.navigate("/m?box=m5", "navigate", reloading.id);
  assert.equal(answer?.status, 200);
  assert.deepEqual(harness.loaded, ["/m?box=m5"]);
  assert.deepEqual([reloading.handed.length, other.handed.length], [0, 0]);
});

test("the page a navigation comes from is asked first, ahead of the one in front", async () => {
  const front = page(BOARD, "take", { focused: true, visible: true });
  const from = page(BOARD + "?box=m5", "take", { visible: false });
  const harness = await worker([front, from]);
  const answer = await harness.navigate("/m?box=m9", "navigate", from.id);
  assert.equal(answer?.status, 204);
  assert.deepEqual([from.handed.length, front.handed.length], [1, 0]);
});

test("a page at the same address as the navigation is never asked, whichever page it comes from", async () => {
  const same = page(BOARD + "?box=m5", "take", { focused: true, visible: true });
  const other = page(BOARD, "take", { visible: false });
  const harness = await worker([same, other]);
  const answer = await harness.navigate("/m?box=m5");   // no page named: the one at another address is asked
  assert.equal(answer?.status, 204);
  assert.deepEqual([same.handed.length, other.handed.length], [0, 1]);
});

test("with no page open the navigation loads as it always did", async () => {
  const harness = await worker([]);
  const answer = await harness.navigate("/m?box=m101");
  assert.equal(answer?.status, 200);
  assert.deepEqual(harness.loaded, ["/m?box=m101"]);
});

test("a page that is not the phone's board is not handed the card", async () => {
  const other = page("https://board.test/m-splash-squid.png", "take");
  const outside = page("https://board.test/", "take");
  const harness = await worker([other, outside]);
  const answer = await harness.navigate("/m?box=m101");
  assert.equal(answer?.status, 200);
  assert.deepEqual(harness.loaded, ["/m?box=m101"]);
  assert.deepEqual([other.handed, outside.handed], [[], []]);
});

test("a page that declines, says nothing or cannot be written to leaves the navigation to load", async () => {
  for (const answer of ["decline", "silent", "throw"] as const) {
    const open = page(BOARD, answer);
    const harness = await worker([open]);
    const response = await harness.navigate("/m?box=m101");
    assert.equal(response?.status, 200, answer);
    assert.deepEqual(harness.loaded, ["/m?box=m101"], answer);
    assert.equal(open.handed.length, 1, answer);
  }
});

test("of several pages the one in front and in focus is asked first, and the first to take the card ends it", async () => {
  const behind = page(BOARD, "take", { visible: false });
  const visible = page(BOARD, "take", { visible: true });
  const front = page(BOARD, "take", { visible: true, focused: true });
  const harness = await worker([behind, visible, front]);
  const answer = await harness.navigate("/m?box=t9");
  assert.equal(answer?.status, 204);
  assert.deepEqual([behind.handed.length, visible.handed.length, front.handed.length], [0, 0, 1]);
});

test("a page that will not take the card passes it to the next, and a taken card is handed once", async () => {
  const front = page(BOARD, "decline", { visible: true, focused: true });
  const behind = page(BOARD, "take", { visible: false });
  const harness = await worker([behind, front]);
  const answer = await harness.navigate("/m?box=m7");
  assert.equal(answer?.status, 204);
  assert.deepEqual([front.handed.length, behind.handed.length], [1, 1]);
});

test("only an address that asks for a card is handed over", async () => {
  for (const address of [
    "/m",                              // the app opened plain
    "/m?mac=1",                        // the Mac's narrow view
    "/m?box=",                         // no card
    "/m?box=a%20title",                // not a card's id
    "/m?box=m101&tap=0a1b2c3d",        // the worker's own openWindow below
  ]) {
    const open = page(BOARD, "take", { focused: true, visible: true });
    const harness = await worker([open]);
    const answer = await harness.navigate(address);
    assert.equal(answer?.status, 200, address);
    assert.deepEqual(harness.loaded, [address], address);
    assert.deepEqual(open.handed, [], address);
  }
});

test("only a navigation is answered, and the card ids the board makes are all handed over", async () => {
  const open = page(BOARD, "take");
  const harness = await worker([open]);
  assert.equal(await harness.navigate("/m?box=m101", "cors"), null);
  assert.equal(open.handed.length, 0);
  for (const box of ["m101", "t202", "1.2", "q", "m12.3"]) {
    assert.equal((await harness.navigate("/m?box=" + box))?.status, 204, box);
  }
  assert.deepEqual(open.handed.map(item => item.message.box), ["m101", "t202", "1.2", "q", "m12.3"]);
});

// the log's own line for a tap, as a tap on the notification itself writes it
test("the tap is told to the board the way a tap on the notification is, with the page's own id for it", async () => {
  const open = page(BOARD, "take", { focused: true, visible: true });
  const harness = await worker([open]);
  await harness.navigate("/m?box=m101");
  await new Promise(resolve => setTimeout(resolve, 50));
  const lines = harness.told.filter(line => line.kind === "notifytap");
  assert.equal(lines.length, 1);
  assert.equal(lines[0].box, "m101");
  assert.equal(lines[0].tap, open.handed[0].message.tap, "the worker's line and the page's carry different ids");
  assert.deepEqual([lines[0].route, lines[0].focus, lines[0].windows], ["message", "none", 1]);
  assert.equal(lines[0].age, undefined, "an age was made up for a tap with no notification in the worker");
});

test("a navigation the page did not take is told as a route that failed", async () => {
  const open = page(BOARD, "decline");
  const harness = await worker([open]);
  await harness.navigate("/m?box=m101");
  await new Promise(resolve => setTimeout(resolve, 50));
  const lines = harness.told.filter(line => line.kind === "notifytap");
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].route, lines[0].windows], ["failed", 1]);
});

test("with no page open nothing is told: the page that opens tells of its own arrival", async () => {
  const harness = await worker([]);
  await harness.navigate("/m?box=m101");
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(harness.told, []);
});
