// Restart now on the downloaded app's "Update ready" pop-up (src/update-restart.js, with
// src/app-update.js and src/pure/app-update.js) under plain node, with stand-ins for the app's
// update, its quit and the board. The person's press asks the app to restart onto the version it
// downloaded. Quit's own question (the agents one, "Quit Facilitator?") comes first when anything
// runs now: this module only says whether that question is skipped, since nothing runs, or left
// to the quit that follows, and the quit does what a Quit does with the answer: Quit goes on and
// the app is restarted by the updater once the quit is done, Cancel keeps everything as it was.
// Nothing here restarts the app by itself.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { restartPlan }: import("../../ts/pure/app-update").Api = require("../../src/pure/app-update");
const { UpdateRestart }: import("../../ts/update-restart").Api = require("../../src/update-restart");

const DOWNLOADED: UpdaterState = { state: "downloaded", version: "v0.5.0", tried: "v0.5.0@100" };

test("the plan: only a downloaded update can be restarted onto, and Quit's question is skipped only when the board says nothing runs", () => {
  assert.deepEqual(restartPlan({ app: true, quiet: true }, DOWNLOADED), { go: true, ask: false });
  assert.deepEqual(restartPlan({ app: true, quiet: false }, DOWNLOADED), { go: true, ask: true }, "something runs");
  assert.deepEqual(restartPlan({ app: true }, DOWNLOADED), { go: true, ask: true }, "the board does not say");
  assert.deepEqual(restartPlan(null, DOWNLOADED), { go: true, ask: true }, "the board did not answer");
  assert.deepEqual(restartPlan({ quiet: true }, DOWNLOADED), { go: true, ask: true }, "not the app's board");
  for (const state of ["idle", "checking", "downloading", "failed", "current"] as const)
    assert.deepEqual(restartPlan({ app: true, quiet: true }, { ...DOWNLOADED, state }), { go: false, ask: false }, state);
});

// the app's update, standing in: whether it holds a download, what the board says, and the updater's install
function fakeUpdate({ downloaded = true, quiet = true as boolean | null } = {}) {
  const u = { downloaded, quiet, installs: 0, plans: 0, install() { u.installs++; },
              async restartPlan() { u.plans++; return u.downloaded ? { go: true, ask: u.quiet !== true } : { go: false, ask: false }; } };
  return u;
}
function made(update: ReturnType<typeof fakeUpdate> | null, { running = true } = {}) {
  const quits: boolean[] = [];
  const lines: LogLine[] = [];
  const state = { running };
  const restart = new UpdateRestart({ update: () => update, running: () => state.running, startQuit: skip => { quits.push(skip); },
                                      log: line => lines.push(line) });
  return { restart, quits, lines, state };
}

test("Restart now with nothing running quits without Quit's agents question, and the updater restarts the app once the quit is done", async () => {
  const update = fakeUpdate({ quiet: true });
  const { restart, quits, lines } = made(update);
  const answer = restart.request();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(quits, [true], "the question was asked of a person with nothing running");
  assert.equal(update.installs, 0, "the app restarted before the quit was done");
  assert.equal(restart.finish(), true);
  assert.equal(update.installs, 1);
  assert.equal(restart.finish(), false, "restarted twice");
  assert.deepEqual(lines.map(l => l.event), ["restart-asked"]);
  assert.ok(lines.every(l => l.kind === "update"));
  assert.equal(await Promise.race([answer, Promise.resolve("still waiting")]), "still waiting", "answered while the app was quitting");
});

test("Restart now with something running leaves Quit's question to the quit, and a Cancel keeps everything as it was", async () => {
  const update = fakeUpdate({ quiet: false });
  const { restart, quits } = made(update);
  const answer = restart.request();
  await new Promise(done => setImmediate(done));
  assert.deepEqual(quits, [false], "Quit's question was skipped while an agent worked");
  assert.equal(update.installs, 0);
  // the person answered Cancel: the quit was taken back
  restart.kept();
  assert.equal(await answer, "kept");
  assert.equal(restart.finish(), false, "a quit that went on later restarted the app for a Restart now taken back");
  assert.equal(update.installs, 0);
  // and the next Restart now starts again
  const again = restart.request();
  await new Promise(done => setImmediate(done));
  assert.deepEqual(quits, [false, false]);
  restart.kept();
  assert.equal(await again, "kept");
});

test("Restart now with no download held does nothing, and one while a quit is going on or asking is not a second quit", async () => {
  const none = made(fakeUpdate({ downloaded: false }));
  assert.equal(await none.restart.request(), "none");
  assert.deepEqual(none.quits, []);
  assert.equal(await made(null).restart.request(), "none", "an app with no update");
  const quitting = made(fakeUpdate(), { running: false });
  assert.equal(await quitting.restart.request(), "kept", "a quit already going on");
  assert.deepEqual(quitting.quits, []);
  const update = fakeUpdate({ quiet: false });
  const { restart, quits } = made(update);
  const first = restart.request();
  const second = restart.request();
  await new Promise(done => setImmediate(done));
  assert.equal(await second, "kept", "a second press while the first is asking");
  assert.deepEqual(quits, [false], "two quits were started");
  restart.kept();
  assert.equal(await first, "kept");
});

test("a quit that was not asked for by Restart now never restarts the app", () => {
  const update = fakeUpdate();
  const { restart } = made(update);
  assert.equal(restart.finish(), false);
  restart.kept();
  assert.equal(update.installs, 0);
});

test("an updater that cannot restart leaves the quit to finish as any quit, and the update is used at the next start", async () => {
  const update = fakeUpdate();
  update.install = () => { throw new Error("no update available"); };
  const { restart, lines } = made(update);
  const answer = restart.request();
  await new Promise(done => setImmediate(done));
  assert.equal(restart.finish(), false, "the caller must quit by itself");
  assert.equal(lines.find(l => l.event === "restart-failed")!.level, "error");
  void answer;
});

// the "Update ready" pop-up comes up only when the person has pressed no key for 5 seconds. the board's
// page sees only its own keys, so a key pressed in the terminal's page is carried to it: the panel says
// it (onKey), the app tells the board's page at most once a second, the preload turns that into an event
// on the page's document, and the page counts the event as a key. each link is checked where it is made
test("a key pressed in the terminal is carried to the page's hands: the panel, the app, the preload and the page", () => {
  const PROJECT = path.resolve(__dirname, "..", "..");
  const read = (...p: string[]) => fs.readFileSync(path.join(PROJECT, ...p), "utf8");
  const flat: (s: string) => string = s => s.replace(/\s+/g, " ");
  const panel = flat(read("src", "terminal-panel.js")), main = flat(read("src", "main.js")), preload = flat(read("src", "board", "board-preload.js"));
  const page = flat(fs.readFileSync(path.join(PROJECT, "..", "..", "app", "index.html"), "utf8"));
  assert.ok(panel.includes('if (input.type !== "keyDown") return; this.onKey();'), "a key pressed in the panel's page is not said");
  assert.ok(main.includes("onKey: () => {") && main.includes('w.webContents.send("facilitator-terminal-key")'), "the app does not tell the board's page");
  assert.ok(main.includes("now - keyToldAt < KEY_TOLD_MS"), "the app tells the page at every key");
  assert.ok(/KEY_TOLD_MS = 1000;/.test(main));
  assert.ok(preload.includes('ipcRenderer.on("facilitator-terminal-key", () => { document.dispatchEvent(new Event("facilitator-terminal-key")); });'),
    "the preload does not turn it into an event");
  assert.ok(page.includes('document.addEventListener("facilitator-terminal-key", () => { handsAt = Date.now(); });'), "the page does not count it as a key");
});
