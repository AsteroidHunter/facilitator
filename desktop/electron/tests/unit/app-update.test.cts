// the person's Check for Updates (checkNow, checkResult) is here too: the board's look at once, the
// updater asked about what it found without the wait for the next minute, and the one line each
// answer comes to, the same for the app menu and for Settings.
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
const { versionKey, newerThan, feedAddress, loopback, feedToUse, bundledFeed, updatesOff, bundledStep, nextStep, reportDue, checkResult, CHECK_LINES }: import("../../ts/pure/app-update").Api =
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

test("Restart now's plan is only whether an update is downloaded, asks the board nothing, and only install asks the updater to restart", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = fakeBoard();
  board.answer = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null, quiet: false };
  const { update, lines } = made({ updater, fetch: fetcher });
  assert.deepEqual(update.restartPlan(), { go: false }, "nothing is downloaded yet");
  update.start();
  await settle();
  updater.emit("update-available");
  updater.emit("update-downloaded", {}, "", "v0.5.0", new Date(), ARM);
  await settle();
  board.headers.length = 0;
  // something of an agent runs, and the answer is the same: the operator keeps the agents running across the restart
  assert.deepEqual(update.restartPlan(), { go: true });
  assert.equal(board.headers.length, 0, "the plan asked the board about the agents");
  board.answer = null;
  assert.deepEqual(update.restartPlan(), { go: true }, "the board's answer is no part of it");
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

// Check for Updates: the board stands in with POST /update/look (what the look came to, and the newer version it
// found) and GET /update (what the app polls); each request is written down with its method and headers
function lookBoard(look: UncheckedJson | "down" | "refused", feedAnswer: UncheckedJson | null = null) {
  const board = { requests: [] as { method: string; path: string; headers: unknown }[], told: [] as string[] };
  const fetcher = (async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    board.requests.push({ method: (init && init.method) || "GET", path, headers: init && init.headers });
    if (path === "/update/look") {
      if (look === "down") throw new TypeError("fetch failed");
      if (look === "refused") return { ok: false, status: 500, json: async () => ({ error: "no" }) };
      return { ok: true, json: async () => look };
    }
    if (path === "/update") return { ok: !!feedAnswer, json: async () => feedAnswer };
    board.told.push(new URL(url).searchParams.get("state") + " " + new URL(url).searchParams.get("version"));
    return { ok: true, json: async () => ({ ok: true }) };
  }) as unknown as typeof fetch;
  return { board, fetcher };
}

const FOUND = { ok: true, outcome: "ok", version: "v0.4.102", latest: "v0.5.0", app: true, download: null };
const FOUND_FEED = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null };

test("each answer of the look is one line: up to date with the version, found and where its download stands, or failed with no cause named", () => {
  const idle = IDLE;
  const current = checkResult({ ok: true, outcome: "ok", version: "v0.4.102", latest: null, app: true }, idle, "0.4.102");
  assert.deepEqual(current, { kind: "current", line: "Facilitator is up to date. You have v0.4.102." });
  assert.equal(checkResult({ ok: true, outcome: "ok", version: null, latest: null }, idle, "0.4.102").line,
               "Facilitator is up to date. You have v0.4.102.", "the app's own version when the board gives none");
  assert.equal(checkResult({ ok: true, outcome: "ok", version: "v0.4.102", latest: "v0.4.100" }, idle, "0.4.102").kind, "current",
               "nothing newer than the app's own");
  const at = (state: UpdaterState["state"], version: string | null = "v0.5.0"): UpdaterState => ({ state, version, tried: "v0.5.0@100" });
  assert.deepEqual(checkResult(FOUND, at("checking"), "0.4.102"),
                   { kind: "downloading", latest: "v0.5.0",
                     line: "Facilitator v0.5.0 was found. It is downloading now, and Facilitator will tell you when it is ready." });
  assert.equal(checkResult(FOUND, at("downloading"), "0.4.102").kind, "downloading");
  assert.deepEqual(checkResult(FOUND, at("downloaded"), "0.4.102"),
                   { kind: "downloaded", latest: "v0.5.0", line: "Facilitator v0.5.0 is downloaded. Restart Facilitator to start using it." });
  assert.equal(checkResult(FOUND, at("failed"), "0.4.102").kind, "download-failed");
  assert.equal(checkResult(FOUND, IDLE, "0.4.102").line, "Facilitator v0.5.0 was found. The download has not started yet.");
  assert.equal(checkResult(FOUND, at("downloaded", "v0.4.200"), "0.4.102").kind, "found", "a state about another version is not read");
  // nothing came, or the look did not go through: the one failed line, which names no cause (no GitHub, no network)
  for (const bad of [null, { ok: true, outcome: "failed", version: "v0.4.102", latest: null }, { ok: true, outcome: "skipped" }, { error: "x" }])
    assert.deepEqual(checkResult(bad, idle, "0.4.102"), { kind: "failed", line: "Facilitator could not check for updates. Try again later." }, JSON.stringify(bad));
  assert.doesNotMatch(CHECK_LINES.failed, /github|network|internet|offline|connect/i);
  for (const line of [CHECK_LINES.failed, CHECK_LINES.notTheApp, CHECK_LINES.current("v0.5.0"), CHECK_LINES.downloading("v0.5.0"),
                      CHECK_LINES.downloaded("v0.5.0"), CHECK_LINES.notStarted("v0.5.0"), CHECK_LINES.downloadFailed("v0.5.0")])
    assert.doesNotMatch(line, /\u2014|\u2013|\.\.\./, line);
});

test("Check for Updates asks the board to look, asks the updater about a newer version at once, and says how far the download stands", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = lookBoard(FOUND, FOUND_FEED);
  const { update, lines } = made({ updater, fetch: fetcher });
  const got = await update.checkNow();
  assert.deepEqual(board.requests.map(r => `${r.method} ${r.path}`), ["POST /update/look", "GET /update", "POST /update/app"]);
  assert.ok(board.requests.every(r => JSON.stringify(r.headers) === JSON.stringify(KEY)), "a request without the agent key");
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates"], "the updater waited for the next minute");
  assert.deepEqual(board.told, ["checking v0.5.0"]);
  assert.equal(got.kind, "downloading");
  assert.equal(got.line, CHECK_LINES.downloading("v0.5.0"));
  assert.deepEqual(lines.map(l => l.event), ["check", "look"]);
  assert.deepEqual(lines.at(-1), { kind: "update", event: "look", found: "downloading", version: "v0.5.0" });
  // the download ends (the updater's event, which start() listens for): the same press now says it is
  // downloaded, and asks the updater nothing more
  update.moved("downloaded");
  await settle();
  const again = await update.checkNow();
  assert.equal(again.kind, "downloaded");
  assert.equal(again.line, CHECK_LINES.downloaded("v0.5.0"));
  assert.equal(updater.calls.filter(c => c === "checkForUpdates").length, 1);
  assert.ok(!updater.calls.includes("quitAndInstall"), "a check restarted the app");
});

test("Check for Updates with nothing newer says the app is up to date with its version and leaves the updater alone", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = lookBoard({ ok: true, outcome: "ok", version: "v0.4.102", latest: null, app: true, download: null });
  const { update } = made({ updater, fetch: fetcher });
  const got = await update.checkNow();
  assert.deepEqual(got, { kind: "current", line: "Facilitator is up to date. You have v0.4.102." });
  assert.deepEqual(board.requests.map(r => `${r.method} ${r.path}`), ["POST /update/look"], "a find was asked about that is not there");
  assert.deepEqual(updater.calls, []);
});

test("a check that could not be made says so in the one failed line: no board, a board that refuses, a look that failed", async () => {
  const failed = { kind: "failed", line: "Facilitator could not check for updates. Try again later." };
  for (const [name, look] of [["down", "down"], ["refused", "refused"], ["failed look", { ok: true, outcome: "failed", version: "v0.4.102", latest: null }]] as const) {
    const updater = fakeUpdater();
    const { board, fetcher } = lookBoard(look);
    const { update, lines } = made({ updater, fetch: fetcher });
    assert.deepEqual(await update.checkNow(), failed, name);
    assert.deepEqual(updater.calls, [], name);
    assert.deepEqual(board.requests.map(r => r.path), ["/update/look"], name);
    assert.deepEqual(lines, [{ kind: "update", event: "look", found: "failed", version: undefined }], name);
  }
  const updater = fakeUpdater();
  const { board, fetcher } = lookBoard(FOUND);
  assert.deepEqual(await made({ updater, fetch: fetcher, origin: () => null }).update.checkNow(), failed, "no board address yet");
  assert.deepEqual(board.requests, []);
});

test("a download that cannot be started after a find is said as found and failed, not as a failed look", async () => {
  const updater = fakeUpdater({ throws: true });
  const { fetcher } = lookBoard(FOUND, FOUND_FEED);
  const { update } = made({ updater, fetch: fetcher });
  const got = await update.checkNow();
  assert.equal(got.kind, "download-failed");
  assert.equal(got.line, CHECK_LINES.downloadFailed("v0.5.0"));
});

// the board's start failed: the updater goes on with no board. the stand-in board here answers every request with
// a refusal to connect, and any request to it is written down
function deadBoard() {
  const asked: string[] = [];
  const fetcher = (async (url: string) => { asked.push(url); throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  return { asked, fetcher };
}

test("while the board is down the updater is pointed at the address the app carries, and the board is asked nothing", async () => {
  const updater = fakeUpdater();
  const { asked, fetcher } = deadBoard();
  const { update, lines } = made({ updater, fetch: fetcher });
  update.setBoardDown(true);
  update.start();
  await settle();
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates"]);
  assert.deepEqual(updater.feeds, [{ url: ARM, serverType: "json" }], "the bundle's own address");
  assert.deepEqual(asked, [], "the board was asked");
  updater.emit("update-available");
  updater.emit("update-downloaded", {}, "", "v0.5.0", new Date(), ARM);
  await settle();
  assert.deepEqual(asked, [], "the board was told");
  assert.ok(!updater.calls.includes("quitAndInstall"), "the app quit to install the update");
  assert.deepEqual(lines.map(l => l.event), ["check", "downloading", "downloaded"]);
  update.stop();
});

test("while the board is down a check is asked again only after the wait, and never while one is under way or downloaded", async () => {
  let clock = 1000;
  const updater = fakeUpdater();
  const { fetcher } = deadBoard();
  const { update } = made({ updater, fetch: fetcher, now: () => clock, recheckMs: 600000 });
  update.setBoardDown(true);
  update.start();
  await settle();
  updater.emit("update-not-available");
  clock += 599000;
  await update.poll();
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates"], "before the wait is over");
  clock += 2000;
  await update.poll();
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates", "setFeedURL", "checkForUpdates"], "after it");
  updater.emit("update-downloaded", {}, "", "v0.5.0", new Date(), ARM);
  clock += 10 * 600000;
  await update.poll();
  assert.equal(updater.calls.length, 4, "a downloaded update is left as it is");
  update.stop();
  assert.deepEqual([bundledStep({ state: "checking", version: null, tried: "k" }, 9e9, 0, 1).do,
                    bundledStep({ state: "downloading", version: null, tried: "k" }, 9e9, 0, 1).do,
                    bundledStep({ state: "failed", version: null, tried: "k" }, 9e9, null, 1).do], ["none", "none", "check"]);
});

test("the board ready as today: asked, pointed at the address it names, and the bundle's address is not used", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = fakeBoard();
  board.answer = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null };
  const { update } = made({ updater, fetch: fetcher });
  update.setBoardDown(false);
  update.start();
  await settle();
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates"]);
  assert.deepEqual(board.told, ["checking v0.5.0"]);
  const quiet = fakeUpdater();
  board.answer = { epoch: "E0", version: "v0.4.102", state: "idle" };
  const none = made({ updater: quiet, fetch: fetcher });
  none.update.start();
  await settle();
  assert.deepEqual(quiet.calls, [], "a ready board with nothing newer: no check from the bundle's address");
  update.stop();
  none.update.stop();
});

test("a board that fails and later starts leaves one updater, one timer and one feed, and the board is asked again", async () => {
  const updater = fakeUpdater();
  const { board, fetcher } = fakeBoard();
  const asked: string[] = [];
  const counted = (async (url: string, init?: RequestInit) => { asked.push(new URL(url).pathname); return fetcher(url, init); }) as typeof fetch;
  const { update } = made({ updater, fetch: counted });
  update.setBoardDown(true);
  update.start();
  await settle();
  const timer = update.timer;
  assert.ok(timer);
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates"]);
  update.setBoardDown(true);
  update.start();
  assert.equal(update.timer, timer, "a second loop");
  updater.emit("update-not-available");
  board.answer = { app: true, feed: ARM, latest: "v0.5.0", checked: 100, download: null };
  update.setBoardDown(false);
  await settle();
  assert.deepEqual(asked.slice(0, 1), ["/update"], "the board asked at once when it is back");
  assert.equal(update.timer, timer, "a second loop after the board came back");
  assert.equal(updater.listenerCount("update-downloaded"), 1, "listeners added twice");
  update.stop();
});

test("updates off, read from the board's settings file, means no check while the board is down; no reading means check", async () => {
  assert.equal(updatesOff(JSON.stringify({ rev: 3, values: { updatecheck: "0" } })), true);
  assert.equal(updatesOff(JSON.stringify({ rev: 3, values: { updatecheck: "1" } })), false);
  assert.equal(updatesOff(JSON.stringify({ rev: 3, values: {} })), false);
  for (const bad of ["", "not json", "null", "[]", JSON.stringify({ values: null }), null, undefined, 7]) assert.equal(updatesOff(bad), false, String(bad));
  const updater = fakeUpdater();
  const { fetcher } = deadBoard();
  const off = made({ updater, fetch: fetcher, updatesOff: () => true });
  off.update.setBoardDown(true);
  await off.update.poll();
  await off.update.poll();
  assert.deepEqual(updater.calls, [], "checked with updates off");
  assert.deepEqual(off.lines, []);
  // the setting is read at each look, so turning it on again is seen
  let on = false;
  const later = made({ updater, fetch: fetcher, updatesOff: () => !on });
  later.update.setBoardDown(true);
  await later.update.poll();
  assert.deepEqual(updater.calls, []);
  on = true;
  await later.update.poll();
  assert.deepEqual(updater.calls, ["setFeedURL", "checkForUpdates"]);
});

test("while the board is down a test run is pointed only at the loopback address it names, and a bundle without an address says so once", async () => {
  const named = "http://127.0.0.1:9100/Facilitator-darwin-arm64.json";
  assert.equal(bundledFeed(ARM, false, ""), ARM);
  assert.equal(bundledFeed(null, false, ""), null);
  assert.equal(bundledFeed(ARM, true, named), named);
  assert.equal(bundledFeed(ARM, true, ""), null, "GitHub in a test run");
  const updater = fakeUpdater();
  const { fetcher } = deadBoard();
  const none = made({ updater, fetch: fetcher, expected: null });
  none.update.setBoardDown(true);
  await none.update.poll();
  await none.update.poll();
  assert.deepEqual(updater.calls, []);
  assert.deepEqual(none.lines, [{ kind: "update", event: "feed-refused", level: "error" }], "said once");
});

test("main starts the updater on every way the board fails, not for a board someone stopped, and a ready turns it back to the board", () => {
  const main = fs.readFileSync(path.join(PROJECT, "src", "main.js"), "utf8");
  const after = (start: RegExp, length: number) => {
    const at = main.search(start);
    assert.ok(at >= 0, `found ${start}`);
    return main.slice(at, at + length);
  };
  assert.match(main, /startAppUpdate\(false\)/, "the ready path");
  assert.match(main, /event\.reason !== "board-stopped"\) startAppUpdate\(true\)/, "a refusal, except a stopped board");
  assert.match(after(/board helper stopped twice/, 1500), /startAppUpdate\(true\)/, "the helper stopped twice");
  assert.match(after(/app start: node \(/, 400), /startAppUpdate\(true\)/, "nodeInPlace's failure");
  assert.match(after(/app start: board folder \(unexpected\)/, 300), /startAppUpdate\(true\)/, "failPrepare");
  assert.match(after(/app start: board folder \(\$\{got\.step\}\)/, 300), /startAppUpdate\(true\)/, "the folder failure");
  assert.match(after(/status\.show\("error", missing\.text, begin\)/, 120), /startAppUpdate\(true\)/, "the missing-files branch");
  assert.match(main, /\.catch\(error => \{[^}]*startAppUpdate\(true\)[\s\S]{0,200}throw error;/, "the ready handler's catch rethrows");
  assert.equal((main.match(/startAppUpdate\(true\)/g) || []).length, 7, "each of the seven ways, once");
  assert.equal((main.match(/new AppUpdate\(/g) || []).length, 1, "one place makes the updater");
});

// the first look goes to the app's own board: at a ready the address is set before the updater starts, so a
// board that moved off the usual port (because another board holds it) is asked, not the one on the usual port.
// the ready's two steps run here in the order main.js takes them, so this fails too if that order goes back
test("the first update look asks the board's moved address when the usual port is taken, and the usual one when it is free", async () => {
  const main = fs.readFileSync(path.join(PROJECT, "src", "main.js"), "utf8");
  const branch = main.slice(main.search(/event\.event === "ready"\) \{/));
  const setAt = branch.indexOf("origin = now;");
  const startAt = branch.indexOf("startAppUpdate(false)");
  assert.ok(setAt > 0 && startAt > 0, "both found in main's ready branch");
  const USUAL = "http://127.0.0.1:8877";
  const MOVED = "http://127.0.0.1:8879";
  for (const [name, readyAt, want] of [["taken", MOVED, MOVED], ["free", USUAL, USUAL]] as const) {
    let origin = USUAL;
    const asked: string[] = [];
    const fetcher = (async (url: string) => { asked.push(new URL(url).origin); return { ok: false, json: async () => null }; }) as unknown as typeof fetch;
    const { update } = made({ updater: fakeUpdater(), fetch: fetcher, origin: () => origin });
    // a ready at an address: main's two steps, the address set and the updater started (or turned back to the
    // board once it runs), in main's order
    const ready = (at: string) => {
      const setAddress = () => { origin = at; };
      const startUpdater = () => { update.setBoardDown(false); update.start(); };
      for (const step of setAt < startAt ? [setAddress, startUpdater] : [startUpdater, setAddress]) step();
    };
    // stopped however it ends: a timer left behind would keep the file's run open for an hour
    try {
      ready(readyAt);
      await settle();
      assert.deepEqual(asked, [want], `the first look with the usual port ${name}`);
      // the board fails, and its next ready is at the moved address
      update.setBoardDown(true);
      ready(MOVED);
      await settle();
      assert.equal(asked[asked.length - 1], MOVED, `a later look follows the address (${name})`);
    } finally {
      update.stop();
    }
  }
});

test("main sets the board's address at a ready before it starts the updater, so the first look is the app's own board's", () => {
  const main = fs.readFileSync(path.join(PROJECT, "src", "main.js"), "utf8");
  const ready = main.slice(main.search(/event\.event === "ready"\) \{/));
  const setAt = ready.indexOf("origin = now;");
  const startAt = ready.indexOf("startAppUpdate(false)");
  assert.ok(setAt > 0 && startAt > 0, "both found in the ready branch");
  assert.ok(setAt < startAt, "the updater started before the address was set");
  assert.equal((main.match(/startAppUpdate\(false\)/g) || []).length, 1, "one start for a ready");
});
