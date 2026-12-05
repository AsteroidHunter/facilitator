// the release job's start check (scripts/start-check.mjs) against small stand-in programs, never the
// app: one that exits at once, one that prints "uncaught:" and exits 70, one that never reaches its
// first screen, one that sets up the test channel and answers as the app does, and one that ignores
// the quit. each is a script run by this node; the check's scratch folder must be gone afterwards
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { test, after }: typeof import("node:test") = require("node:test");

const MODULE = pathToFileURL(path.resolve(__dirname, "..", "..", "scripts", "start-check.mjs")).href;
const here = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "start-check-test-"));
after(() => fs.rmSync(here, { recursive: true, force: true }));

// a stand-in program: a script whose first line names this node
function program(name: string, body: string): string {
  const file = path.join(here, name);
  fs.writeFileSync(file, `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
  return file;
}

// the channel as the app keeps it: app-instance.json, commands/ and results/, a window answer, a quit
const CHANNEL = `
const fs = require("fs"), path = require("path");
const profile = process.env.FACILITATOR_APP_PROFILE;
const results = path.join(profile, "commands", "results");
fs.mkdirSync(results, { recursive: true });
fs.writeFileSync(path.join(profile, "app-instance.json"), JSON.stringify({ pid: process.pid }) + "\\n");
setInterval(() => {
  for (const name of fs.readdirSync(path.join(profile, "commands")).filter(n => n.endsWith(".json"))) {
    const file = path.join(profile, "commands", name);
    const c = JSON.parse(fs.readFileSync(file, "utf8")); fs.unlinkSync(file);
    const value = c.do === "window" ? { id: 7, visible: VISIBLE, status: { state: "starting" } } : { ok: true };
    fs.writeFileSync(path.join(results, name), JSON.stringify({ ok: true, value }));
    if (c.do === "quit-menu" && QUITS) setTimeout(() => process.exit(0), 50);
  }
}, 30);
`;

async function check(exe: string, extra: { seconds?: number; quitSeconds?: number } = {}) {
  const { startCheck } = await import(MODULE);
  const tmp = fs.mkdtempSync(path.join(here, "run-"));
  const got = await startCheck({ exe, tmp, seconds: 5, quitSeconds: 1, ...extra });
  assert.deepEqual(fs.readdirSync(tmp), [], "the scratch folder is removed");
  return got;
}

test("an app that exits at once, whatever its code, fails the check", async () => {
  for (const code of [0, 3]) {
    const got = await check(program(`exits-${code}`, `process.exit(${code});`));
    assert.equal(got.ok, false);
    assert.match(got.said, new RegExp(`exited \\(code ${code}\\) before its first screen`));
  }
});

test("an uncaught error, which a test run prints and exits 70 on, fails the check with the app's words", async () => {
  const got = await check(program("uncaught", `process.stderr.write("uncaught: Error: Cannot find module './nope'\\n"); process.exit(70);`));
  assert.equal(got.ok, false);
  assert.match(got.said, /uncaught error/);
  assert.match(got.stderr, /Cannot find module '\.\/nope'/);
});

test("an app that never makes its window fails the check after the time given, and is stopped", async () => {
  const got = await check(program("silent", `setInterval(() => {}, 1000);`), { seconds: 1 });
  assert.equal(got.ok, false);
  assert.match(got.said, /never got as far as making its window/);
});

test("an app whose channel is up but whose window never answers fails the check", async () => {
  const got = await check(program("deaf", `const fs = require("fs"), path = require("path");
    const p = process.env.FACILITATOR_APP_PROFILE; fs.mkdirSync(path.join(p, "commands", "results"), { recursive: true });
    fs.writeFileSync(path.join(p, "app-instance.json"), "{}\\n"); setInterval(() => {}, 1000);`), { seconds: 2 });
  assert.equal(got.ok, false);
  assert.match(got.said, /window did not answer/);
});

test("an app whose channel answers with no window id fails the check when the time is up", async () => {
  const got = await check(program("windowless", CHANNEL.replace("id: 7", "id: null").replace("VISIBLE", "false").replace("QUITS", "true")),
                          { seconds: 2 });
  assert.equal(got.ok, false);
  assert.match(got.said, /channel is up but it had no window in 2 s/);
});

test("an app that writes app-instance.json before its command folder is asked once the folder is there", async () => {
  const late = `require("fs").writeFileSync(require("path").join(process.env.FACILITATOR_APP_PROFILE, "app-instance.json"), "{}\\n");
    setTimeout(() => {${CHANNEL.replace("VISIBLE", "true").replace("QUITS", "true")}}, 600);`;
  const got = await check(program("late", late));
  assert.equal(got.ok, true);
});

test("a healthy app passes, whether or not the session draws its window, and is quit through its menu", async () => {
  for (const visible of [true, false]) {
    const got = await check(program(`healthy-${visible}`, CHANNEL.replace("VISIBLE", String(visible)).replace("QUITS", "true")));
    assert.deepEqual(got, { ok: true, said: "the app reached its first screen", visible, status: "starting" });
  }
});

test("a healthy app that ignores the quit is killed by the pid the check started", async () => {
  const got = await check(program("stubborn", CHANNEL.replace("VISIBLE", "true").replace("QUITS", "false")));
  assert.equal(got.ok, true);
});
