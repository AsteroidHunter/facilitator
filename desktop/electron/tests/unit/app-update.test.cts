// the downloaded app's own update (src/app-update.js, src/pure/app-update.js) under plain
// node, with a stand-in for electron's updater and for the board: the update file's
// address for each chip, made from app/release-feed.json as the board makes it; the
// version compare; the updater pointed only at the release feed's own address, or in a
// test run only at the loopback address the test names; Squirrel.Mac asked once per
// version found, again after a failure only once a later look has run; each step told to
// the board, again when the board forgot it; and nothing quits by itself: update-downloaded is
// told to the board and the app goes on, and only install, which the person's Restart now
// reaches (update-restart.test.cts), asks the updater to restart the app; the plan it follows
// is read from the board's word on whether anything runs now
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { EventEmitter }: typeof import("node:events") = require("node:events");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const { versionKey, newerThan, feedAddress, loopback, feedToUse, nextStep, reportDue }: import("../../ts/pure/app-update").Api =
  require("../../src/pure/app-update");
const { AppUpdate }: import("../../ts/app-update").Api = require("../../src/app-update");

const PROJECT = path.resolve(__dirname, "..", "..");
const FEED = JSON.parse(fs.readFileSync(path.resolve(PROJECT, "..", "..", "app", "release-feed.json"), "utf8"));
const BASE = "https://github.com/AsteroidHunter/facilitator/releases/download/updates";
const ARM = `${BASE}/Facilitator-darwin-arm64.json`;
const ORIGIN = "http://127.0.0.1:47001";
const KEY = { Authorization: "Bearer " + "k".repeat(43) };
const IDLE: UpdaterState = { state: "idle", version: null, tried: null };

test("the update file's address for each chip is the board's, on the updates release", () => {
  assert.equal(feedAddress(FEED, "arm64"), ARM);
  assert.equal(feedAddress(FEED, "x64"), `${BASE}/Facilitator-darwin-x64.json`);
  assert.equal(feedAddress(FEED, "ia32"), null);
  assert.equal(feedAddress(null, "arm64"), null);
  assert.equal(feedAddress({ ...FEED, repository: undefined }, "arm64"), null, "a pattern nothing fills");
  assert.equal(feedAddress({ ...FEED, update_address: "{nothing}" }, "arm64"), null);
});

test("versions are compared number by number, and one that cannot be read is never newer", () => {
  assert.deepEqual(versionKey("v0.4.102"), [0, 4, 102]);
  assert.deepEqual(versionKey("0.4.102"), [0, 4, 102]);
  assert.equal(newerThan("v0.5.0", "0.4.102"), true);
  assert.equal(newerThan("v0.4.103", "0.4.102"), true);
  assert.equal(newerThan("v0.4.100", "0.4.99"), true, "compared as text");
  assert.equal(newerThan("v0.4.102", "0.4.102"), false);
  assert.equal(newerThan("v0.4.101", "0.4.102"), false);
  for (const bad of [null, "v0.5", "v0.5.0-rc", 5, "latest"]) assert.equal(newerThan(bad, "0.4.102"), false, String(bad));
});

test("the updater is pointed only at the release feed's own address, or in a test run at the loopback one it names", () => {
  assert.equal(feedToUse(ARM, ARM, false, ""), ARM);
  assert.equal(feedToUse("https://example.com/Facilitator-darwin-arm64.json", ARM, false, ""), null);
  assert.equal(feedToUse("http://127.0.0.1:9100/Facilitator-darwin-arm64.json", ARM, false, ""), null,
               "a loopback address outside a test run");
  assert.equal(feedToUse(ARM, null, false, ""), null, "no feed file in the bundle");
  const named = "http://127.0.0.1:9100/Facilitator-darwin-arm64.json";
  assert.equal(feedToUse(named, ARM, true, named), named);
  assert.equal(feedToUse(ARM, ARM, true, named), null, "GitHub in a test run");
  assert.equal(feedToUse(ARM, ARM, true, ""), null, "a test run that names none");
  for (const bad of ["https://127.0.0.1:9100/x.json", "http://example.com:9100/x.json", "http://127.0.0.1/x.json", "nonsense"]) {
    assert.equal(loopback(bad), false, bad);
    assert.equal(feedToUse(bad, ARM, true, bad), null, bad);
  }
  assert.equal(loopback("http://localhost:9100/Facilitator-darwin-x64.json"), true);
});

test("what one answer of the board asks of the updater", () => {
  const answer = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null };
  const check = { do: "check", version: "v0.5.0", key: "v0.5.0@100" };
  assert.deepEqual(nextStep(answer, IDLE, "0.4.102", ARM), check);
  assert.deepEqual(nextStep(answer, IDLE, "0.4.102", null), { do: "none" }, "no address it may use");
  assert.deepEqual(nextStep({ ...answer, app: undefined }, IDLE, "0.4.102", ARM), { do: "none" }, "a cloned folder's board");
  assert.deepEqual(nextStep({ ...answer, latest: undefined }, IDLE, "0.4.102", ARM), { do: "none" }, "nothing newer found");
  assert.deepEqual(nextStep(answer, IDLE, "0.5.0", ARM), { do: "none" }, "the version the app already is");
  for (const state of ["checking", "downloading"] as const)
    assert.deepEqual(nextStep(answer, { state, version: "v0.5.0", tried: "v0.5.0@100" }, "0.4.102", ARM), { do: "none" }, state);
  assert.deepEqual(nextStep(answer, { state: "downloaded", version: "v0.5.0", tried: "v0.5.0@100" }, "0.4.102", ARM), { do: "none" });
  assert.deepEqual(nextStep({ ...answer, latest: "v0.5.1", checked: 200 }, { state: "downloaded", version: "v0.5.0", tried: "v0.5.0@100" }, "0.4.102", ARM),
                   { do: "check", version: "v0.5.1", key: "v0.5.1@200" }, "a newer one than the one downloaded");
  for (const state of ["failed", "current"] as const) {
    const tried: UpdaterState = { state, version: "v0.5.0", tried: "v0.5.0@100" };
    assert.deepEqual(nextStep(answer, tried, "0.4.102", ARM), { do: "none" }, `${state}: the same look again`);
    assert.deepEqual(nextStep({ ...answer, checked: 200 }, tried, "0.4.102", ARM), { do: "check", version: "v0.5.0", key: "v0.5.0@200" },
                     `${state}: a later look`);
  }
  assert.equal(reportDue(answer, IDLE), false);
  const downloaded: UpdaterState = { state: "downloaded", version: "v0.5.0", tried: "v0.5.0@100" };
  assert.equal(reportDue(answer, downloaded), true, "the board knows nothing of it");
  assert.equal(reportDue({ ...answer, download: { state: "downloaded", version: "v0.5.0" } }, downloaded), false);
  assert.equal(reportDue({ ...answer, download: { state: "downloading", version: "v0.5.0" } }, downloaded), true);
});

// electron's updater, standing in: what it was asked, and quitAndInstall, which must
// never be called
function fakeUpdater({ throws = false }: { throws?: boolean } = {}) {
  const u = new EventEmitter() as InstanceType<typeof EventEmitter> & UpdaterLike & { calls: string[]; feeds: unknown[]; quitAndInstall(): void };
  u.calls = [];
  u.feeds = [];
  u.setFeedURL = options => {
    u.calls.push("setFeedURL");
    if (throws) throw new Error("Could not get code signature for running application");
    u.feeds.push(options);
  };
  u.checkForUpdates = () => { u.calls.push("checkForUpdates"); };
  u.quitAndInstall = () => { u.calls.push("quitAndInstall"); };
  return u;
}

// the board, standing in: GET /update answers what the test sets, POST /update/app is
// written down with its headers
function fakeBoard() {
  const board = { answer: null as UncheckedJson | null, told: [] as string[], headers: [] as unknown[] };
  const fetcher = (async (url: string, init?: RequestInit) => {
    board.headers.push(init && init.headers);
    if (url === ORIGIN + "/update") return { ok: !!board.answer, json: async () => board.answer };
    const told = new URL(url);
    assert.equal(told.pathname, "/update/app");
    assert.equal(init && init.method, "POST");
    board.told.push(`${told.searchParams.get("state")} ${told.searchParams.get("version")}`);
    return { ok: true, json: async () => ({ ok: true }) };
  }) as unknown as typeof fetch;
  return { board, fetcher };
}

const settle = () => new Promise(done => setImmediate(done));

function made(options: Partial<AppUpdateOptions> & { updater: UpdaterLike; fetch: typeof fetch }) {
  const lines: LogLine[] = [];
  const update = new AppUpdate({ appVersion: "0.4.102", expected: ARM, testRun: false, named: "", origin: () => ORIGIN,
                                 headers: () => KEY, log: line => lines.push(line), everyMs: 3600000, ...options });
  return { update, lines };
}

test("a newer version found by the board is downloaded by itself, each step told to the board, and nothing quits", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = fakeBoard();
  board.answer = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null };
  const { update, lines } = made({ updater, fetch: fetcher });
  update.start();
  await settle();
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates"]);
  assert.deepEqual(updater.feeds, [{ url: ARM, serverType: "json" }]);
  assert.deepEqual(board.told, ["checking v0.5.0"]);
  assert.ok(board.headers.every(h => JSON.stringify(h) === JSON.stringify(KEY)), "a request without the agent key");
  updater.emit("update-available");
  updater.emit("update-downloaded", {}, "", "v0.5.0", new Date(), ARM);
  await settle();
  assert.deepEqual(board.told, ["checking v0.5.0", "downloading v0.5.0", "downloaded v0.5.0"]);
  assert.ok(!updater.calls.includes("quitAndInstall"), "the app quit to install the update");
  // the board's next answers: nothing is asked twice
  board.answer = { ...board.answer, download: { state: "downloaded", version: "v0.5.0" } };
  await update.poll();
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates"]);
  assert.equal(board.told.length, 3);
  // a board started again knows nothing of it, and is told
  board.answer = { ...board.answer, download: null };
  await update.poll();
  assert.deepEqual(board.told.slice(3), ["downloaded v0.5.0"]);
  update.stop();
  assert.deepEqual(lines.map(l => l.event), ["check", "downloading", "downloaded"]);
  assert.ok(lines.every(l => l.kind === "update"));
  // and no code of the app's calls it but Restart now's: one call, in the update's install, which only the
  // person's press reaches (update-restart.js), and none in main.js
  const calls = (file: string) => (fs.readFileSync(path.join(PROJECT, file), "utf8").match(/quitAndInstall\s*\(/g) || []).length;
  assert.equal(calls("src/app-update.js"), 1);
  assert.equal(calls("src/main.js"), 0);
});

test("Restart now's plan reads the board's own word on whether anything runs, and only install asks the updater to restart", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = fakeBoard();
  board.answer = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null, quiet: false };
  const { update, lines } = made({ updater, fetch: fetcher });
  assert.deepEqual(await update.restartPlan(), { go: false, ask: false }, "nothing is downloaded yet");
  update.start();
  await settle();
  updater.emit("update-available");
  updater.emit("update-downloaded", {}, "", "v0.5.0", new Date(), ARM);
  await settle();
  board.headers.length = 0;
  assert.deepEqual(await update.restartPlan(), { go: true, ask: true }, "something runs: Quit's question is asked");
  assert.ok(board.headers.length === 1 && JSON.stringify(board.headers[0]) === JSON.stringify(KEY), "the plan was asked without the agent key");
  board.answer = { ...board.answer, quiet: true };
  assert.deepEqual(await update.restartPlan(), { go: true, ask: false }, "nothing runs");
  board.answer = null;
  assert.deepEqual(await update.restartPlan(), { go: true, ask: true }, "the board did not answer");
  assert.ok(!updater.calls.includes("quitAndInstall"), "asking the plan restarted the app");
  update.install();
  assert.equal(updater.calls.filter(c => c === "quitAndInstall").length, 1);
  assert.deepEqual(lines.at(-1), { kind: "update", event: "restart", version: "v0.5.0" });
  update.stop();
});

test("a download that failed is tried again only once a later look has run, and the error is told and logged", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = fakeBoard();
  board.answer = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null };
  const { update, lines } = made({ updater, fetch: fetcher });
  update.start();
  await settle();
  updater.emit("error", new Error("The network connection was lost."));
  await settle();
  assert.deepEqual(board.told, ["checking v0.5.0", "failed v0.5.0"]);
  const failed = lines.find(l => l.event === "failed")!;
  assert.equal(failed.level, "error");
  assert.equal(failed.detail, "The network connection was lost.");
  board.answer = { ...board.answer, download: { state: "failed", version: "v0.5.0" } };
  await update.poll();
  assert.equal(updater.calls.filter(c => c === "checkForUpdates").length, 1, "tried again before a later look");
  board.answer = { ...board.answer, checked: 200 };
  await update.poll();
  assert.equal(updater.calls.filter(c => c === "checkForUpdates").length, 2);
  update.stop();
});

test("an updater that cannot be pointed at the file is a failure, told and logged", async () => {
  const updater = fakeUpdater({ throws: true });
  const { board, fetcher } = fakeBoard();
  board.answer = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null };
  const { update, lines } = made({ updater, fetch: fetcher });
  await update.poll();
  await settle();
  assert.deepEqual(updater.calls, ["setFeedURL"]);
  assert.deepEqual(board.told, ["failed v0.5.0"]);
  assert.equal(lines.find(l => l.event === "failed")!.detail, "Could not get code signature for running application");
});

test("an address that is not the release feed's own, or a test run naming none, points the updater nowhere", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = fakeBoard();
  board.answer = { app: true, feed: "https://example.com/Facilitator-darwin-arm64.json", latest: "v0.5.0", checked: 100, download: null };
  const { update, lines } = made({ updater, fetch: fetcher });
  await update.poll();
  await update.poll();
  assert.deepEqual(updater.calls, []);
  assert.deepEqual(board.told, []);
  assert.deepEqual(lines, [{ kind: "update", event: "feed-refused", level: "error" }], "said once");

  const named = "http://127.0.0.1:9100/Facilitator-darwin-arm64.json";
  const inTest = made({ updater, fetch: fetcher, testRun: true, named });
  board.answer = { ...board.answer, feed: named };
  await inTest.update.poll();
  assert.deepEqual(updater.feeds, [{ url: named, serverType: "json" }], "the loopback address the test named");
  const unnamed = fakeUpdater();
  await made({ updater: unnamed, fetch: fetcher, testRun: true, named: "" }).update.poll();
  assert.deepEqual(unnamed.calls, [], "a test run that names no address");
});

test("a board that does not answer, or answers for a cloned folder, asks nothing of the updater", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = fakeBoard();
  const { update } = made({ updater, fetch: fetcher });
  await update.poll();
  board.answer = { epoch: "E0", version: "v0.4.102", state: "idle" };
  await update.poll();
  const nowhere = made({ updater, fetch: fetcher, origin: () => null });
  await nowhere.update.poll();
  assert.deepEqual(updater.calls, []);
  assert.deepEqual(board.told, []);
});
