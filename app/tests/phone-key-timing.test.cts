// A key press in a card's name, timed step by step in the phone's diagnostic history
// (schema 8): the keydown, the beforeinput and input that follow it, and the next frame.
// Each step writes the time since the one before into the press's one entry as it arrives,
// so a page that stalls inside a press shows the steps up to the stall. The history runs
// as card-report.js on a fake clock; the page's three listeners are the real ones cut out
// of m.html; the server's own validator reads what is saved. No browser and no network.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const path: typeof import("node:path") = require("node:path");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { copyFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { promisify }: typeof import("node:util") = require("node:util");
const { fixture }: import("./phone-history-fixture.cts").Api = require("./phone-history-fixture.cts");

const ROOT = path.resolve(__dirname, "..");
const html = readFileSync(path.join(ROOT, "m.html"), "utf8");

class FakeKeyboardEvent {
  key = ""; altKey = false; ctrlKey = false; metaKey = false; shiftKey = false; timeStamp = 0; target: unknown = null;
  constructor(init: Partial<FakeKeyboardEvent>) { Object.assign(this, init); }
}
const asKey = (init: Partial<FakeKeyboardEvent>) => new FakeKeyboardEvent(init) as unknown as KeyboardEvent;
type Entry = Record<string, unknown>;
const keysOf = (f: ReturnType<typeof fixture>): Entry[] => f.calls.at(-1).reports[0].events.filter((e: Entry) => e.event === "key");

async function save(f: ReturnType<typeof fixture>, at = 2000) {
  f.now(at);
  const pending = f.history.mark("settings", { box: "m12" });
  f.now(at + 20000); await f.run();
  return pending;
}

test("a key press writes the time each step took, as the step arrives", async () => {
  const f = fixture(); f.history.capability(8);
  f.now(1000);
  f.history.key("down", asKey({ key: "Backspace", altKey: true, timeStamp: 988 }), "m12");
  f.now(1010); f.history.key("edit");
  f.now(1060); f.history.key("input");
  f.now(1100); f.frame(1100);
  assert.equal((await save(f)).status, "saved");
  assert.deepEqual(keysOf(f), [{ event: "key", at: -1000, visible: true, online: true, resume: 0,
    kind: "backspace", alt: true, box: "m12", lag: 12, down: 10, edit: 50, paint: 40 }]);
});

test("a press that stalls shows the steps up to the stall", async () => {
  const f = fixture(); f.history.capability(8);
  f.now(1000); f.history.key("down", asKey({ key: "Backspace", altKey: true, timeStamp: 1000 }), "m12");
  f.now(1004); f.history.key("edit");
  // the input and the frame have not come: the history is saved with the press as it stands
  const pending = f.history.mark("settings", { box: "m12" });
  f.now(22000); await f.run(); await pending;
  assert.deepEqual(keysOf(f).map(e => [e.kind, e.lag, e.down, e.edit, e.paint]), [["backspace", 0, 4, undefined, undefined]]);
});

test("a key is recorded by its kind and its modifier keys, never which key it was", async () => {
  const f = fixture(); f.history.capability(8);
  const play: [string, Partial<FakeKeyboardEvent>][] = [["z", {}], ["7", {}], ["Enter", {}], ["ArrowLeft", { altKey: true }],
    ["Escape", {}], ["F5", { ctrlKey: true, metaKey: true, shiftKey: true }], ["Shift", {}], ["Alt", {}], ["Meta", {}]];
  play.forEach(([key, extra], i) => { f.now(1000 + i * 100); f.history.key("down", asKey({ key, ...extra }), "m12"); });
  assert.equal((await save(f)).status, "saved");
  const entries = keysOf(f);
  assert.deepEqual(entries.map(e => [e.kind, !!e.alt, !!e.ctrl, !!e.meta, !!e.shift]), [
    ["letter", false, false, false, false], ["digit", false, false, false, false], ["enter", false, false, false, false],
    ["arrow", true, false, false, false], ["escape", false, false, false, false], ["other", false, true, true, true]]);
  assert.doesNotMatch(JSON.stringify(f.calls[0]), /"(z|7|F5|ArrowLeft)"/);
});

test("keys that go to the field holding the keyboard up before the card exists are marked early, with no card", async () => {
  const f = fixture(); f.history.capability(8);
  f.now(1000); f.history.key("down", asKey({ key: "a" }), "");
  assert.equal((await save(f)).status, "saved");
  const [entry] = keysOf(f);
  assert.equal(entry.early, true);
  assert.equal("box" in entry, false);
});

test("only the last sixteen presses are kept, and a receiver that does not know them is never sent them", async () => {
  const f = fixture(); f.history.capability(8);
  for (let i = 0; i < 40; i++) { f.now(1000 + i * 50); f.history.key("down", asKey({ key: "a" }), "m12"); f.now(1010 + i * 50); f.history.key("edit"); }
  assert.equal((await save(f, 5000)).status, "saved");
  assert.equal(keysOf(f).length, 16);
  assert.deepEqual(keysOf(f).map(e => e.at).slice(-1), [1000 + 39 * 50 - 5000]);

  const older = fixture(); older.history.capability(7);
  older.now(1000); older.history.key("down", asKey({ key: "a" }), "m12");
  assert.equal((await save(older)).status, "saved");
  assert.equal(older.calls.at(-1).reports[0].v, 7);
  assert.equal(keysOf(older).length, 0);

  const none = fixture();   // schema 1 until the board says otherwise
  none.now(1000); none.history.key("down", asKey({ key: "a" }), "m12");
  assert.equal((await save(none)).status, "saved");
  assert.equal(keysOf(none).length, 0);
});

test("a save the board refuses as v8 steps down to v7 without the presses", async () => {
  const f = fixture(); f.history.capability(8);
  f.answer((url, init, batch) => batch.reports[0].v === 8 ? { ok: false, status: 400 }
    : { ok: true, json: async () => ({ ok: true, written: 1, dropped: 0 }) });
  f.now(1000); f.history.key("down", asKey({ key: "a" }), "m12");
  f.now(1500); f.history.note("render", { phase: "end", rev: 4, ms: 80 });
  assert.equal((await save(f)).status, "saved-legacy");
  assert.deepEqual(f.calls.map(c => c.reports[0].v), [8, 7]);
  assert.equal(f.calls[0].reports[0].events.filter((e: Entry) => e.event === "key").length, 1);
  assert.equal(keysOf(f).length, 0);
  assert.ok(f.calls[1].reports[0].events.some((e: Entry) => e.event === "render"), "the step down dropped more than the presses");
});

test("switching the recorder off clears the presses", async () => {
  const f = fixture(); f.history.capability(8);
  f.now(1000); f.history.key("down", asKey({ key: "a" }), "m12");
  f.history.setEnabled(false); f.history.setEnabled(true);
  f.history.key("edit");
  assert.equal((await save(f)).status, "saved");
  assert.equal(keysOf(f).length, 0);
});

// the page's three listeners, cut out of m.html, on the same fixture
function page(mode = true) {
  const name = { isContentEditable: true } as Entry, reply = { isContentEditable: true } as Entry, holder = {} as Entry;
  const f = fixture("phone", { setup(context: any) {
    context.startReporter("phone", { phoneHistory: true });
    context.phoneDeveloperMode = mode;
    context.KeyboardEvent = FakeKeyboardEvent;
    context.titleCatch = holder; context.selectedId = "m12"; context.els = { m12: { titleEl: name } };
    context.tracePhone = (action: string, ...args: unknown[]) => context.phoneHistory[action](...args);
    const start = html.indexOf("function noteNameKey("), end = html.indexOf("function editing(){", start);
    assert.ok(start >= 0 && end > start, "the page's name box listeners are not in m.html");
    vm.runInContext(html.slice(start, end), context);
  } });
  f.history.capability(8);
  // a keydown is a keyboard event; the beforeinput and input after it are not
  const fire = (type: string, target: unknown, init: Partial<FakeKeyboardEvent> = {}) =>
    f.fireDocument(type, type === "keydown" ? new FakeKeyboardEvent({ target, ...init }) : { target });
  return { f, name, reply, holder, fire };
}

test("the page times every key press in a card's name while it is renamed, and nothing else", async () => {
  const { f, name, reply, fire } = page();
  f.now(1000); fire("keydown", name, { key: "Backspace", altKey: true, timeStamp: 1000 });
  f.now(1003); fire("beforeinput", name);
  f.now(1030); fire("input", name);
  f.now(1050); f.frame(1050);
  // a key in the reply box, in a name that is not being edited, and on a card that is not selected are not timed
  f.now(1100); fire("keydown", reply, { key: "a" }); fire("beforeinput", reply); fire("input", reply);
  name.isContentEditable = false;
  f.now(1200); fire("keydown", name, { key: "a" });
  name.isContentEditable = true;
  assert.equal((await save(f)).status, "saved");
  assert.deepEqual(keysOf(f).map(e => [e.kind, e.alt, e.box, e.down, e.edit, e.paint]), [["backspace", true, "m12", 3, 27, 20]]);
});

test("the page times keys typed before the card exists, in the field that holds the keyboard up", async () => {
  const { f, holder, fire } = page();
  f.now(1000); fire("keydown", holder, { key: "h", timeStamp: 995 });
  f.now(1002); fire("beforeinput", holder);
  f.now(1004); fire("input", holder);
  assert.equal((await save(f)).status, "saved");
  assert.deepEqual(keysOf(f).map(e => [e.kind, e.early, "box" in e, e.lag, e.down, e.edit]), [["letter", true, false, 5, 2, 2]]);
});

test("the page times nothing outside developer mode", async () => {
  const { f, name, fire } = page(false);
  f.now(1000); fire("keydown", name, { key: "a" }); fire("beforeinput", name); fire("input", name);
  assert.equal((await save(f)).status, "saved");
  assert.equal(keysOf(f).length, 0);
});

test("the server stores the presses under schema 8 and refuses every other shape of them", async () => {
  const f = fixture(); f.history.capability(8);
  f.now(1000); f.history.key("down", asKey({ key: "Backspace", altKey: true, timeStamp: 990 }), "m12");
  f.now(1010); f.history.key("edit");
  f.now(1060); f.history.key("input");
  f.now(1100); f.frame(1100);
  f.now(1200); f.history.key("down", asKey({ key: "b" }), "");
  assert.equal((await save(f)).status, "saved");
  assert.equal(keysOf(f).length, 2);

  const { appFolder, copyBridgeFiles }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
  const dir = appFolder("facilitator-key-timing-");
  try {
    await copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
    copyBridgeFiles(dir);
    await writeFile(path.join(dir, "batch.json"), JSON.stringify(f.calls[0]));
    const { stdout } = await promisify(execFile)(process.env.FACILITATOR_TEST_PYTHON || "python3", ["-c", `
import copy, json
from pathlib import Path
import server as s
batch = json.loads(Path("batch.json").read_text())
r = batch["reports"][0]
assert s.INCIDENT_SCHEMA == 8 and r["v"] == 8
assert s._incident_valid("phone", r)
assert s._post_clientlog(s.Query(), json.dumps(batch).encode()) == (200, {"ok": True, "written": 1, "dropped": 0})
lines = [json.loads(line) for p in s.LOG_DIR.glob("client-*.jsonl") for line in p.read_text().splitlines()]
assert len(lines) == 1 and lines[0]["events"] == r["events"]
first = next(i for i, e in enumerate(r["events"]) if e["event"] == "key")
def changed(fn):
    bad = copy.deepcopy(r); fn(bad); return bad
refused = [
    # no older schema has a name for a key press
    changed(lambda b: b.update(v=7)),
    # a press carries its kind, its modifiers, its early flag, its card and its times, and nothing else
    changed(lambda b: b["events"][first].update(key="a")),
    changed(lambda b: b["events"][first].update(text="private words")),
    changed(lambda b: b["events"][first].update(code="KeyA")),
    changed(lambda b: b["events"][first].update(kind="Backspace")),
    changed(lambda b: b["events"][first].update(kind="private words")),
    changed(lambda b: b["events"][first].update(alt="yes")),
    changed(lambda b: b["events"][first].update(early=1)),
    changed(lambda b: b["events"][first].update(down=-1)),
    changed(lambda b: b["events"][first].update(edit=600001)),
    changed(lambda b: b["events"][first].update(paint=1.5)),
    changed(lambda b: b["events"][first].update(lag="3")),
    changed(lambda b: b["events"][first].update(box="private words")),
]
for bad in refused:
    assert not s._incident_valid("phone", bad), bad
# the same words on another event are still not taken
other = changed(lambda b: next(e for e in b["events"] if e["event"] == "mark").update(down=3))
assert not s._incident_valid("phone", other)
# v7 without the presses is still read
older = copy.deepcopy(r); older["v"] = 7
older["events"] = [e for e in older["events"] if e["event"] != "key"]
assert s._incident_valid("phone", older)
print("schema 8 presses written; older schemas and stray fields refused")
`], { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(dir, "logs") } });
    assert.match(stdout, /refused/);
  } finally { await rm(path.dirname(dir), { recursive: true, force: true }); }
});
