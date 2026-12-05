// step 4.14: the guard client against a fake guard: event parsing, log lines after
// hello, retry, quit and its wait for bye, and the restart-once rule
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const { GuardClient, TWICE_TEXT }: import("../../ts/guard").Api = require("../../src/guard");
const { createLog }: import("../../ts/log").Api = require("../../src/log");

const FAKE = path.join(__dirname, "fake-guard.cts");
const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));

function client(mode: string, opts: Partial<GuardClientOptions> = {}) {
  const record = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-guard-client-")), "input.txt");
  const events: GuardEvent[] = [];
  const fatal: string[] = [];
  const log = createLog();
  const g = new GuardClient({
    argv: [process.execPath, FAKE, mode, record], cwd: __dirname, env: process.env, log,
    onEvent: e => events.push(e), onFatal: text => fatal.push(text), ...opts,
  });
  return { g, events, fatal, log, record, input: () => (fs.existsSync(record) ? fs.readFileSync(record, "utf8") : "") };
}

async function until(check: () => unknown, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await sleep(20);
  }
  return false;
}

test("events are parsed, and log lines made before hello go after it", async () => {
  const c = client("normal");
  c.log({ kind: "launch", pid: 1 });
  c.g.start();
  assert.ok(await until(() => c.events.some(e => e.event === "ready")));
  assert.deepEqual(c.events.map(e => e.event), ["hello", "probing", "ready"]);
  c.log({ kind: "usable", trigger: "launch" });
  assert.ok(await until(() => c.input().split("\n").filter(Boolean).length >= 2));
  const lines = c.input().split("\n").filter(Boolean);
  assert.ok(lines[0].startsWith("log ") && JSON.parse(lines[0].slice(4)).kind === "launch");
  assert.equal(JSON.parse(lines[1].slice(4)).kind, "usable");
  const done = await c.g.quit(2000);
  assert.deepEqual(done, { bye: true });
});

test("retry is sent to a live guard", async () => {
  const c = client("normal");
  c.g.start();
  assert.ok(await until(() => c.events.some(e => e.event === "ready")));
  c.g.retry();
  assert.ok(await until(() => c.events.filter(e => e.event === "ready").length === 2));
  assert.match(c.input(), /^retry$/m);
  await c.g.quit(2000);
});

test("quit waits for bye, or the guard's exit, or its time", async () => {
  const silent = client("silent-quit");
  silent.g.start();
  assert.ok(await until(() => silent.events.some(e => e.event === "ready")));
  const exited = await silent.g.quit(3000);
  assert.equal(exited.exited, true);
  const hang = client("hang");
  hang.g.start();
  assert.ok(await until(() => hang.events.some(e => e.event === "ready")));
  const began = Date.now();
  const timed = await hang.g.quit(300);
  assert.deepEqual(timed, { timedOut: true });
  assert.ok(Date.now() - began < 1500);
  hang.g.current!.end();
});

test("detach is sent as itself and waits for bye, and the guard is not started again", async () => {
  const c = client("normal");
  c.g.start();
  assert.ok(await until(() => c.events.some(e => e.event === "ready")));
  const done = await c.g.detach(2000);
  assert.deepEqual(done, { bye: true });
  assert.match(c.input(), /^detach$/m);
  assert.doesNotMatch(c.input(), /^quit$/m);
  assert.ok(!c.events.some(e => e.event === "stopping"));
  await sleep(300);
  assert.equal(c.events.filter(e => e.event === "hello").length, 1, "the guard was started again");
});

test("an unexpected exit starts the guard once more; a second within a minute is fatal", async () => {
  let now = 1000;
  const c = client("crash", { now: () => now });
  c.g.start();
  assert.ok(await until(() => c.events.filter(e => e.event === "hello").length >= 2), "no second guard");
  now += 5000;
  assert.ok(await until(() => c.fatal.length === 1));
  assert.equal(c.fatal[0], TWICE_TEXT);
  assert.equal(TWICE_TEXT, "The board helper stopped twice within a minute.");
  assert.equal(c.g.alive(), false);
  // Try again starts a new one
  c.g.retry();
  assert.ok(await until(() => c.events.filter(e => e.event === "hello").length >= 3));
});

test("exits more than a minute apart are each restarted", async () => {
  let now = 1000;
  const c = client("crash", { now: () => now, restartWindowMs: 60000 });
  c.g.start();
  assert.ok(await until(() => c.events.filter(e => e.event === "hello").length >= 2));
  now += 61000;
  assert.ok(await until(() => c.events.filter(e => e.event === "hello").length >= 3));
  assert.equal(c.fatal.length, 0);
  c.g.quitting = true;
  if (c.g.current) c.g.current.end();
});
