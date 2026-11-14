// the 7 days after an old folder's board was moved into the app (ts/pure/move-check.ts and
// checkMoveFrom in ts/board-folder.ts): the pure decision from the move's record and the
// check's answer, and the folder acted on, with a stand-in `facilitator-command` that
// answers as the real check does and a recorder in place of the Trash, in a temporary
// folder whose path has a space; and that it is a release build's start step alone, never
// asked on Facilitator Uno. nothing real is ever moved to the Trash
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { after, before, beforeEach, test }: typeof import("node:test") = require("node:test");
const { parseAnswer, decideMoveAction }: import("../../ts/pure/move-check").Api = require("../../src/pure/move-check");
const { checkMoveFrom, MOVE_RECORD }: import("../../ts/board-folder").Api = require("../../src/board-folder");
const { startSteps }: import("../../ts/pure/uno").Api = require("../../src/pure/uno");

test("the answer is the command's last line of JSON, or nothing", () => {
  assert.deepEqual(parseAnswer('{"answer": "ok"}\n'), { answer: "ok" });
  assert.deepEqual(parseAnswer('noise\n{"answer": "fail", "reason": "x"}\n'), { answer: "fail", reason: "x" });
  for (const bad of [null, "", "\n", "not json", "[]", "null", '{"reason": "x"}', '{"answer": 1}']) assert.equal(parseAnswer(bad), null, String(bad));
});

test("what to do: only a due answer on a live record trashes; a fail stops the countdown; the rest wait", () => {
  const record = { old: "/Users/a b/Old Clone" };
  assert.deepEqual(decideMoveAction(record, { answer: "due" }), { do: "trash", path: "/Users/a b/Old Clone" });
  assert.deepEqual(decideMoveAction(record, { answer: "fail", reason: "settings.json changed" }), { do: "stop", reason: "settings.json changed" });
  assert.deepEqual(decideMoveAction(record, { answer: "fail" }), { do: "stop", reason: "The check failed." });
  for (const answer of ["ok", "none"]) assert.equal(decideMoveAction(record, { answer }).do, "nothing", answer);
  assert.equal(decideMoveAction(record, null).do, "nothing");
  assert.equal(decideMoveAction(record, { answer: "later" }).do, "nothing");
  // no record, a record with no old folder, and a record that already failed never trash, whatever is said
  assert.equal(decideMoveAction(null, { answer: "due" }).do, "nothing");
  assert.equal(decideMoveAction({}, { answer: "due" }).do, "nothing");
  assert.equal(decideMoveAction({ old: "" }, { answer: "due" }).do, "nothing");
  assert.equal(decideMoveAction({ old: "/x", failed: { reason: "r" } }, { answer: "due" }).do, "nothing");
});

let root: string;
let folder: string;
let old: string;
const trashed: string[] = [];
const lines: LogLine[] = [];
before(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "move check "))); });
after(() => fs.rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  trashed.length = 0;
  lines.length = 0;
  folder = path.join(root, "Board Folder");
  old = path.join(root, "Old Clone");
  fs.rmSync(folder, { recursive: true, force: true });
  fs.rmSync(old, { recursive: true, force: true });
  fs.mkdirSync(path.join(folder, "data"), { recursive: true });
  fs.mkdirSync(old, { recursive: true });
});

// facilitator-command stand-in: answers FAKE_ANSWER (or fails) and notes that it ran
function command(answer: string | null) {
  const file = path.join(folder, "facilitator-command");
  fs.writeFileSync(file, `#!/bin/sh\necho "$@" >> "${folder}/ran"\n` + (answer === null ? "echo broken >&2\nexit 1\n" : `echo '${answer}'\n`));
  fs.chmodSync(file, 0o755);
}
const record = (more: object = {}) => fs.writeFileSync(path.join(folder, MOVE_RECORD), JSON.stringify({ old, moved_at: 1000, ...more }));
const readRecord = () => JSON.parse(fs.readFileSync(path.join(folder, MOVE_RECORD), "utf8"));
const check = () => checkMoveFrom({ folder, log: line => lines.push(line), trash: async p => { trashed.push(p); }, now: () => new Date("2026-11-20T10:00:00Z") });

test("with no record nothing runs", async () => {
  command('{"answer": "due"}');
  assert.deepEqual(await check(), { did: "nothing", why: "no record" });
  assert.equal(fs.existsSync(path.join(folder, "ran")), false);
  assert.deepEqual(trashed, []);
});

test("an ok answer changes nothing", async () => {
  command('{"answer": "ok", "days_left": 3}');
  record();
  assert.equal((await check()).did, "nothing");
  assert.equal(fs.readFileSync(path.join(folder, "ran"), "utf8").trim(), "_move-check");
  assert.deepEqual(trashed, []);
  assert.equal(readRecord().failed, undefined);
});

test("a due answer trashes the old folder, through the Trash call, and deletes the record", async () => {
  command('{"answer": "due"}');
  record();
  assert.deepEqual(await check(), { did: "trashed", path: old });
  assert.deepEqual(trashed, [old]);
  assert.equal(fs.existsSync(path.join(folder, MOVE_RECORD)), false);
  assert.ok(fs.existsSync(old), "the stand-in Trash call moves nothing");
  assert.ok(lines.some(line => line.kind === "move-check" && line.event === "trashed"));
});

test("a Trash call that fails keeps the record and the folder", async () => {
  command('{"answer": "due"}');
  record();
  const got = await checkMoveFrom({ folder, log: line => lines.push(line), trash: async () => { throw new Error("no Trash here"); } });
  assert.equal(got.did, "nothing");
  assert.equal(fs.existsSync(path.join(folder, MOVE_RECORD)), true);
  assert.ok(lines.some(line => line.event === "trash-failed" && line.level === "error"));
});

test("a fail answer writes the failure into the record and trashes nothing; later starts do not ask again", async () => {
  command('{"answer": "fail", "reason": "settings.json in the old folder changed after the move."}');
  record();
  assert.deepEqual(await check(), { did: "stopped", reason: "settings.json in the old folder changed after the move." });
  assert.deepEqual(readRecord().failed, { reason: "settings.json in the old folder changed after the move.", at: "2026-11-20T10:00:00.000Z" });
  assert.equal(readRecord().old, old);
  assert.equal(lines.filter(line => line.event === "failed").length, 1);
  fs.rmSync(path.join(folder, "ran"));
  command('{"answer": "due"}');
  assert.equal((await check()).did, "nothing");
  assert.equal(fs.existsSync(path.join(folder, "ran")), false);
  assert.deepEqual(trashed, []);
});

test("a command that cannot answer touches nothing and keeps the countdown", async () => {
  command(null);
  record();
  assert.equal((await check()).did, "nothing");
  assert.equal(readRecord().failed, undefined);
  assert.deepEqual(trashed, []);
  assert.ok(lines.some(line => line.event === "no-answer"));
  fs.writeFileSync(path.join(folder, MOVE_RECORD), "not json");
  command('{"answer": "due"}');
  assert.equal((await check()).did, "nothing");
  assert.deepEqual(trashed, []);
});

test("the check is a release build's start step alone: Facilitator Uno never asks it, so its old folder, the cloned one, never goes to the Trash", () => {
  assert.equal(startSteps("app").moveCheck, true);
  // main.js calls checkMoveFrom only when the steps say so (uno.test.cts reads that)
  for (const layout of ["uno", "checkout", null] as Layout[]) assert.equal(startSteps(layout).moveCheck, false, String(layout));
});
