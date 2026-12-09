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
  // a page that answers by running a script (the white screen's own): it is handed the message and the port
  runs?: (message: { box?: string; tap?: string }, port: MessagePort) => void;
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
      if (fake.runs) { fake.runs(message, port); return; }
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
  return { navigate, loaded, told, context: context as typeof context & { downPage?: () => Response } };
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

test("a page that declines or cannot be written to leaves the navigation to load", async () => {
  for (const answer of ["decline", "throw"] as const) {
    const open = page(BOARD, answer);
    const harness = await worker([open]);
    const response = await harness.navigate("/m?box=m101");
    assert.equal(response?.status, 200, answer);
    assert.deepEqual(harness.loaded, ["/m?box=m101"], answer);
    assert.equal(open.handed.length, 1, answer);
  }
});

// a page iOS has asleep, or one still loading, may not answer within the worker's 4 s. loading the
// address then put that page behind the new one for good, and the phone's own back swipe took the left
// edge from the card list (Dec 8). the page holds the card it was told and takes it when it runs
test("a page that says nothing in time holds the card, and the navigation stays where it is", async () => {
  const open = page(BOARD, "silent");
  const harness = await worker([open]);
  const response = await harness.navigate("/m?box=m101");
  assert.equal(response?.status, 204);
  assert.deepEqual(harness.loaded, []);
  assert.equal(open.handed.length, 1);
  assert.deepEqual([open.handed[0].message.box, open.handed[0].port], ["m101", true]);
});

test("a page that says nothing and one that declines: the card stays with the silent one, nothing loads", async () => {
  for (const order of [["silent", "decline"], ["decline", "silent"]] as const) {
    const first = page(BOARD, order[0], { visible: true, focused: true });
    const second = page(BOARD, order[1], { visible: false });
    const harness = await worker([second, first]);
    const response = await harness.navigate("/m?box=m7");
    assert.equal(response?.status, 204, order.join(" "));
    assert.deepEqual(harness.loaded, [], order.join(" "));
    assert.deepEqual([first.handed.length, second.handed.length], [1, 1], order.join(" "));
  }
});

test("a page that says nothing is followed by one that takes the card: it is handed once more, and taken", async () => {
  const front = page(BOARD, "silent", { visible: true, focused: true });
  const behind = page(BOARD, "take", { visible: false });
  const harness = await worker([behind, front]);
  const response = await harness.navigate("/m?box=m7");
  assert.equal(response?.status, 204);
  assert.deepEqual([front.handed.length, behind.handed.length], [1, 1]);
});

test("a navigation held for a page that said nothing is told as a message", async () => {
  const open = page(BOARD, "silent");
  const harness = await worker([open]);
  await harness.navigate("/m?box=m101");
  await new Promise(resolve => setTimeout(resolve, 50));
  const lines = harness.told.filter(line => line.kind === "notifytap");
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].route, lines[0].windows], ["message", 1]);
});

// the white screen the worker shows while the board cannot be reached stands for the page, and has no
// card list to take a card into: it takes the card by standing at its address, so the reload it makes
// once the board answers opens on that card. the script is the one the screen is served with
async function downScreenScript() {
  const { context } = await worker([]);
  const html = await context.downPage!().text();
  const start = html.indexOf("  // a card from a notification's tap");
  assert.ok(start > 0, "the white screen takes a tap's card");
  return html.slice(start, html.indexOf("</script>", start));
}
// the screen as the browser has it: it stands at an address (location), has the entry's state (history.state,
// where the page marks its own entry, { phonePage: "board" }: every update reload and the spare page write it,
// and a reload keeps it), and moves its address with replaceState
function runDownScreen(script: string, pageScript: boolean, search = "") {
  const listeners: ((event: object) => void)[] = [];
  const addresses: unknown[][] = [];
  const state = { phonePage: "board" };
  const context: Record<string, unknown> = {
    URLSearchParams,
    location: { search },
    navigator: { serviceWorker: { addEventListener: (type: string, fn: (event: object) => void) => { if (type === "message") listeners.push(fn); } } },
    history: {
      state,
      replaceState: (...args: unknown[]) => {
        addresses.push(args);
        // the screen now stands at the new address
        const address = String(args[2]);
        (context.location as { search: string }).search = address.slice(address.indexOf("?"));
      },
    },
  };
  if (pageScript) context.tapArrived = () => {};
  vm.runInNewContext(script, context);
  const hand = (data: unknown) => {
    const said: unknown[] = [];
    for (const fn of listeners) fn({ data, ports: [{ postMessage: (value: unknown) => said.push(value) }] });
    return said;
  };
  return { listeners, addresses, hand, state };
}

test("the white screen takes a tap's card by standing at the card's address", async () => {
  const screen = runDownScreen(await downScreenScript(), false);
  assert.equal(screen.listeners.length, 1);
  assert.deepEqual(screen.hand({ box: "m101", tap: "0a1b2c3d" }), [true]);
  // the entry's state is dropped: the page's mark ({ phonePage }) on it would make the app the screen reloads
  // into read the card's address as one it has already seen (addressSeen), and open on its last card, so the
  // tapped card would be lost. the spare page writes the mark again on the next touch
  assert.deepEqual(screen.state, { phonePage: "board" }, "the entry carries the page's real mark");
  assert.deepEqual(screen.addresses, [[null, "", "/m?box=m101"]]);
  assert.equal(screen.addresses[0][0], null);
  // a message with no card, or no port, is not one
  assert.deepEqual(screen.hand({ kind: "diagnostic" }), []);
  assert.equal(screen.addresses.length, 1);
});

test("the white screen over a page whose own script runs leaves the card to that script", async () => {
  const screen = runDownScreen(await downScreenScript(), true);
  assert.equal(screen.listeners.length, 0);
});

// the worker lists a page at the address it was opened with, and the white screen has moved its own since
// (a replaced address does not reach the worker's list), so the reload the screen makes into the app at the
// card it took is, to the worker, a tap for a card on another page: it is handed to the screen, which must
// say no to the card it already stands at, or the reload is answered 204 for good and the screen never
// leaves (Dec 8, review of this branch)
test("the white screen says no to the card it already stands at, and yes to another", async () => {
  const screen = runDownScreen(await downScreenScript(), false, "?box=m5");
  assert.deepEqual(screen.hand({ box: "m5", tap: "0a1b2c3d" }), [false]);
  assert.deepEqual(screen.addresses, [], "the screen moved to the address it stands at");
  assert.deepEqual(screen.hand({ box: "m6", tap: "0a1b2c3e" }), [true]);
  assert.deepEqual(screen.hand({ box: "m6", tap: "0a1b2c3f" }), [false], "the card it has taken is the one it stands at now");
  assert.equal(screen.addresses.length, 1);
});

test("a tap's address for a card the white screen took, loaded by the screen's own reload, is let through", async () => {
  // the screen opened at card m1 and the worker lists it there; a tap for m2 is taken by the screen; its
  // reload into the app then asks for /m?box=m2
  const script = await downScreenScript();
  const screen = runDownScreen(script, false, "?box=m1");
  const standing = page(BOARD + "?box=m1", "take", {
    visible: true, focused: true,
    runs: (message, port) => { port.postMessage(screen.hand(message)[0]); },
  });
  const harness = await worker([standing]);
  const tapped = await harness.navigate("/m?box=m2");
  assert.equal(tapped?.status, 204, "the tap is taken by the screen");
  assert.deepEqual(harness.loaded, []);
  assert.deepEqual(screen.addresses.map(item => item[2]), ["/m?box=m2"]);
  // the screen's reload, as the browser makes it from the screen's page, goes to the card's address
  const reload = await harness.navigate("/m?box=m2", "navigate", standing.id);
  assert.equal(reload?.status, 200, "the screen's own reload was answered as a tap");
  assert.deepEqual(harness.loaded, ["/m?box=m2"]);
  assert.equal(standing.handed.length, 2);
  // and a tap for a third card is taken by the screen again
  const third = await harness.navigate("/m?box=m3");
  assert.equal(third?.status, 204);
  assert.deepEqual(screen.addresses.map(item => item[2]), ["/m?box=m2", "/m?box=m3"]);
});

// the page's own white screen: a shared file that did not load stops the page's script at the check on
// lostFiles, before the listener that takes a tap's card, so the page said nothing and the worker, which
// now holds a tap for a page that says nothing, swallowed the tap: the page mended itself on its old card
// and the tapped one was never shown. the page's block is read from m.html and run against a page that
// has not started
const PAGE_HTML = process.env.PHONE_PAGE_SOURCE || path.resolve(__dirname, "..", "m.html");
async function pageBrokenBlock() {
  const html = await readFile(PAGE_HTML, "utf8");
  const start = html.indexOf("function boardDrawn(){");
  const end = html.indexOf("// the first board has been drawn after all", start);
  assert.ok(start > 0 && end > start, "no block for a page that did not start");
  return html.slice(start, end);
}
async function brokenPage(over: Record<string, unknown> = {}) {
  const listeners: ((event: object) => void)[] = [];
  const context: Record<string, unknown> = {
    pageRetry: null, lostFiles: ["/card-logic.js"], downWhy: null,
    downRetry: () => ({ start() {}, stop() {}, now() {} }),
    downFace() {}, downScreen() {}, pageReload: () => false,
    document: { querySelector: () => ({}), addEventListener() {}, hidden: false },
    addEventListener() {},
    navigator: { serviceWorker: { addEventListener: (type: string, fn: (event: object) => void) => { if (type === "message") listeners.push(fn); } } },
    ...over,
  };
  vm.createContext(context);
  vm.runInContext(await pageBrokenBlock(), context);
  const said: unknown[] = [];
  return {
    context, listeners, said,
    break: () => vm.runInContext("pageBroken()", context),
    hand: (data: unknown) => { for (const fn of listeners) fn({ data, ports: [{ postMessage: (value: unknown) => said.push(value) }] }); },
  };
}

test("a page that did not start says no to a tap's card, so the worker lets the tap's address load", async () => {
  const broken = await brokenPage();
  broken.break();
  assert.equal(broken.listeners.length, 1);
  broken.hand({ box: "m101", tap: "0a1b2c3d" });
  assert.deepEqual(broken.said, [false]);
  // a message that is no card is not answered
  broken.hand({ kind: "diagnostic-worker" });
  assert.deepEqual(broken.said, [false]);
  // the screen is raised again by the next error: the listener is added once
  broken.break();
  assert.equal(broken.listeners.length, 1);
});

test("the page's own listener answers once the board is drawn, or when it is there to answer", async () => {
  const drawn = await brokenPage();
  drawn.break();
  vm.runInContext("var drewBoard = true", drawn.context);
  drawn.hand({ box: "m101", tap: "0a1b2c3d" });
  assert.deepEqual(drawn.said, [], "a drawn board is answered by the page's own listener");
  // a page that has got past its listener's line and has not drawn yet answers for itself
  const loading = await brokenPage();
  loading.break();
  vm.runInContext("var tapListening = true", loading.context);
  loading.hand({ box: "m101", tap: "0a1b2c3d" });
  assert.deepEqual(loading.said, [], "the page's listener says yes, and no is not said first");
});

test("the page's listener is set where the page's script gets to it, and the page's own answer is yes", async () => {
  const html = await readFile(PAGE_HTML, "utf8");
  const listener = html.indexOf('tapArrived(e.data.box, e.data.tap, "message");');
  assert.ok(listener > 0);
  const after = html.slice(listener, listener + 400);
  assert.ok(after.indexOf("postMessage(true)") > 0 && after.indexOf("tapListening = true") > after.indexOf("postMessage(true)"),
    "the flag that says the listener is there is set after the listener is added");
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
