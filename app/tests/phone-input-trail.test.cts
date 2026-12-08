// The phone's input trail (card-report.js inputTrail, m.html in developer
// mode): each key's kind and never the key, the modifier keys held and the
// place that held the keys, focus moving, the app's own focus, the keyboard's
// height for 3 seconds after a close and the bottom row hiding and showing
// with why. Batches go at most once a minute on screen, only when something
// was recorded, and at once by beacon when the app is put away; the queue is
// bounded and what it drops is counted. A box page says the kind of each key
// typed in it (MagicBox.pageDoc). Then the batches go through the server's own
// validator into the dated client log, and anything else is refused. The real
// card-report.js runs in node:vm on a fake clock; no browser, and port 8877 is
// never touched.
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
const MINUTE = 60000;
const WORDS = new Set(["letter", "digit", "enter", "backspace", "arrow", "escape", "other", "reply", "field", "frame",
  "body", "none", "key", "focus", "blur", "app", "kb", "row", "hide", "show", "held", "hidden", "shown",
  "ctrl", "alt", "shift", "meta", "keyboard", "settle", "touch", "send", "back", "done", "lost", "page", "sel",
  "browsed", "off", "gone"]);

// the phone page with its trail on, as m.html has it in developer mode
function phone({ on = true } = {}) {
  let px = 0;
  const reply = { tagName: "TEXTAREA", reply: true, isConnected: true, getClientRects: () => [{}] }, title = { tagName: "INPUT" }, frame = { tagName: "IFRAME" };
  const f = fixture("phone", { setup: c => {
    c.startReporter("phone", { phoneHistory: false });
    c.inputTrail.configure({ reply: (el: TrailTestElement) => el.reply === true, keyboard: () => px });
    if (on) c.inputTrail.setEnabled(true);
  } });
  let time = 0;
  const w = {
    f, trail: f.context.inputTrail, reply, title, frame,
    // the page's own window as its scripts see it, which a window event targets
    win: vm.runInContext("globalThis", f.context),
    get time() { return time; },
    async to(at: number) {
      // the timers in order, each due one run at its own time
      while (time < at) { time = Math.min(at, time + 50); f.now(time); await f.run(); }
    },
    focus(el: TrailTestElement) { f.document.activeElement = el; f.fireDocument("focusin", { target: el }); },
    blur() { const el = f.document.activeElement; f.document.activeElement = f.document.body; f.fireDocument("focusout", { target: el }); },
    key(key: string, mods = {}) { f.fire("keydown", { isTrusted: true, key, ...mods }); },
    height(value: number) { px = value; },
    posts: (): TrailTestReport[] => f.calls.filter(b => b.reports[0].kind === "inputtrail").map(b => b.reports[0]),
    batches: (): TrailTestBatch[] => f.calls.filter(b => b.reports[0].kind === "inputtrail"),
  };
  return w;
}
// what a beacon carried, read back out of its Blob
async function beaconed(w: ReturnType<typeof phone>) {
  const out: TrailTestBatch[] = [];
  for (const b of w.f.beacons) out.push(JSON.parse(await b.body.text()));
  return out.filter(b => b.reports[0].kind === "inputtrail");
}
function onlyWords(events: TrailTestEvent[]) {
  for (const e of events) for (const [name, value] of Object.entries(e)) {
    // a page function's own name, or its file and line, is the one word not from the list
    if (name === "fn") { assert.match(String(value), /^(?:[A-Za-z_$][A-Za-z0-9_$]{0,47}|@[A-Za-z0-9_-]{1,24}:\d{1,7})$/); continue; }
    if (typeof value === "string") for (const part of value.split("+")) assert.ok(WORDS.has(part), `${name}: ${value}`);
    else if (name !== "h") assert.equal(typeof value, "number", name);
  }
}

test("each key is kept by its kind, the modifier keys and its place, never the key itself", async () => {
  const w = phone();
  w.focus(w.reply);
  const typed = ["Q", "u", "7", "Enter", "Backspace", "ArrowDown", "Escape", " ", "é", "٣", "Unidentified", "Dead", "Tab"];
  for (const [i, key] of typed.entries()) { await w.to(100 + i * 3000); w.key(key, key === "Q" ? { shiftKey: true } : {}); }
  await w.to(40000); w.key(".", { ctrlKey: true, shiftKey: true });
  await w.to(40100); w.key("a", { metaKey: true, altKey: true });
  w.focus(w.title); await w.to(40200); w.key("z");
  w.blur(); await w.to(40300); w.key("z");
  await w.to(MINUTE + 200);
  const [r] = w.posts();
  assert.deepEqual(r.events.filter(e => e.e === "key").map(e => [e.k, e.m || "", e.to]), [
    ["letter", "shift", "reply"], ["letter", "", "reply"], ["digit", "", "reply"], ["enter", "", "reply"],
    ["backspace", "", "reply"], ["arrow", "", "reply"], ["escape", "", "reply"], ["other", "", "reply"],
    ["letter", "", "reply"], ["digit", "", "reply"], ["other", "", "reply"], ["other", "", "reply"], ["other", "", "reply"],
    ["other", "ctrl+shift", "reply"], ["letter", "alt+meta", "reply"], ["letter", "", "field"], ["letter", "", "body"]]);
  assert.deepEqual(r.events.filter(e => e.e !== "key").map(e => [e.e, e.to || e.from]),
    [["focus", "reply"], ["focus", "field"], ["blur", "field"]]);
  onlyWords(r.events);
  const body = JSON.stringify(w.batches()[0]);
  for (const key of ["Q", "é", "٣", "Unidentified", "Dead", "Tab", "\"z\""]) assert.ok(!body.includes(key), key);
  // a key the page made itself is not the person's
  w.f.fire("keydown", { isTrusted: false, key: "x" });
  await w.to(3 * MINUTE);
  assert.equal(w.posts().length, 1);
});

test("keys alike, to one place, each within 2 s of the last, are one entry with a count and a span", async () => {
  const w = phone();
  w.focus(w.reply);
  for (const at of [1000, 1100, 1250, 3200]) { await w.to(at); w.key("k"); }
  await w.to(5300); w.key("k");                      // 2.1 s after the last: a gap, a new entry
  await w.to(5400); w.key("k", { shiftKey: true });  // a modifier: a new entry
  await w.to(5500); w.key("k");
  await w.to(5600); w.key("5");
  await w.to(MINUTE + 1100);
  const keys = w.posts()[0].events.filter(e => e.e === "key").map(({ at, e, ...rest }) => rest);
  assert.deepEqual(keys, [
    { k: "letter", to: "reply", n: 4, ms: 2200 }, { k: "letter", to: "reply" }, { k: "letter", to: "reply", m: "shift" },
    { k: "letter", to: "reply" }, { k: "digit", to: "reply" }]);
});

test("a batch goes at most once a minute on screen, and only when something was recorded", async () => {
  const w = phone();
  await w.to(5 * MINUTE);
  assert.equal(w.posts().length, 0, "a quiet page sent something");
  w.key("a");
  await w.to(6 * MINUTE - 100);
  assert.equal(w.posts().length, 0, "sent before its minute");
  await w.to(6 * MINUTE + 100);
  assert.equal(w.posts().length, 1);
  await w.to(6 * MINUTE + 1000); w.key("Enter");
  await w.to(7 * MINUTE);
  assert.equal(w.posts().length, 1, "a second batch inside the minute");
  await w.to(7 * MINUTE + 1100);
  const [first, second] = w.posts();
  assert.equal(w.posts().length, 2);
  assert.deepEqual([first.n, second.n, first.reason, second.reason, first.lost], [1, 2, "period", "period", 0]);
  assert.equal(first.start, 1800000000000 + 5 * MINUTE);
  assert.equal(second.events.length, 1, "the first batch's entries went again");
});

test("put away, what is held goes at once by beacon, the hide with it; a page hide after sends nothing more", async () => {
  const w = phone();
  w.focus(w.reply);
  await w.to(1000); w.key("a");
  await w.to(2000); w.f.fire("blur", { target: w.win });
  w.f.hidden(true);
  w.f.fire("pagehide", {});
  const sent = await beaconed(w);
  assert.equal(sent.length, 1);
  const r = sent[0].reports[0];
  assert.equal(r.reason, "hidden");
  assert.deepEqual(r.events.map(e => [e.e, e.s || e.k || e.to]), [["focus", "reply"], ["key", "letter"], ["app", "blur"], ["app", "hidden"]]);
  assert.deepEqual(r.events.map(e => e.at), [0, 1000, 2000, 2000]);
  // back on screen: the return goes in the next minute's batch
  await w.to(3000); w.f.hidden(false); w.f.fire("focus", { target: w.win });
  await w.to(3000 + MINUTE + 100);
  assert.deepEqual(w.posts().map(p => p.events.map(e => e.s)), [["shown", "focus"]]);
});

test("the window's focus going to a box page is the keys moving there, and its return their leaving", async () => {
  const w = phone();
  w.focus(w.reply); w.blur();
  w.f.document.activeElement = w.frame;
  w.f.fire("blur", { target: w.win });
  w.trail.frameKey("letter", ""); w.trail.frameKey("letter", "ctrl+shift");
  w.f.document.activeElement = w.f.document.body;
  await w.to(100); w.f.fire("focus", { target: w.win });
  await w.to(MINUTE + 100);
  assert.deepEqual(w.posts()[0].events.map(({ at, ...e }) => e), [
    { e: "focus", to: "reply" }, { e: "blur", from: "reply", to: "none", by: "none", vis: 1, win: 0, on: 1, sh: 1 }, { e: "focus", to: "frame" },
    { e: "key", k: "letter", to: "frame" }, { e: "key", k: "letter", to: "frame", m: "ctrl+shift" },
    { e: "blur", from: "frame" }]);
  // a box page's word for a key is taken only as one of the fixed ones
  w.trail.frameKey("q", ""); w.trail.frameKey("letter", "shift+ctrl"); w.trail.frameKey("letter", "hyper");
  w.trail.frameKey("letter", "ctrl+ctrl");
  await w.to(3 * MINUTE);
  assert.equal(w.posts().length, 1);
});

test("the keyboard's height is read for 3 s after each close, each change and the last", async () => {
  const w = phone();
  w.height(336);
  await w.to(1000); w.trail.closed();
  await w.to(1100); w.height(336);
  await w.to(1300); w.height(140);
  await w.to(1600); w.height(0);
  await w.to(5000);
  assert.deepEqual(w.f.calls.length, 0);
  await w.to(MINUTE + 5000);
  const [kb] = w.posts()[0].events;
  assert.equal(kb.e, "kb");
  assert.equal(kb.at, 0);
  assert.deepEqual(kb.h, [[0, 336], [500, 140], [750, 0], [3000, 0]]);
  // a close put away before its 3 s is cut short, and still goes
  w.height(300); w.trail.closed();
  await w.to(MINUTE + 5600);
  w.f.hidden(true);
  const r = (await beaconed(w))[0].reports[0];
  assert.deepEqual(r.events.find(e => e.e === "kb")!.h, [[0, 300], [600, 300]]);
});

test("the row says when it hides, each change of what holds it, and when it shows", async () => {
  const w = phone();
  for (const why of ["touch", "touch+field", "touch+field", "keyboard+field", "settle", "", ""]) { w.trail.row(why); await w.to(w.time + 100); }
  await w.to(MINUTE + 100);
  assert.deepEqual(w.posts()[0].events.map(({ at, e, ...rest }) => rest), [
    { s: "hide", why: "touch" }, { s: "held", why: "touch+field" }, { s: "held", why: "keyboard+field" },
    { s: "held", why: "settle" }, { s: "show" }]);
});

test("a failed send keeps its entries for the next; past 150 or 5 minutes the oldest go and are counted", async () => {
  const w = phone();
  w.f.answer("throw");
  w.key("a");
  await w.to(MINUTE + 100);
  assert.equal(w.posts().length, 1);
  w.f.answer("saved");
  await w.to(2 * MINUTE + 200);
  assert.equal(w.posts().length, 2);
  assert.deepEqual(w.posts()[1].events.map(e => e.k), ["letter"], "the failed batch's entry did not go again");
  assert.equal(w.posts()[1].n, 2);
  // 200 entries, each unlike the one before, while offline
  w.f.navigator.onLine = false;
  for (let i = 0; i < 200; i++) { w.key(i % 2 ? "a" : "1"); await w.to(w.time + 10); }
  w.f.navigator.onLine = true;
  await w.to(w.time + MINUTE + 100);
  const held = w.posts()[2];
  assert.equal(held.events.length, 120, "a batch holds at most 120");
  assert.equal(held.lost, 50);
  await w.to(w.time + MINUTE + 100);
  assert.equal(w.posts()[3].events.length, 30);
  assert.equal(w.posts()[3].lost, 0, "the drop was counted twice");
  // older than 5 minutes, while the board cannot be reached
  w.f.navigator.onLine = false;
  w.key("Enter");
  await w.to(w.time + 6 * MINUTE);
  w.f.navigator.onLine = true;
  w.key("Escape");
  await w.to(w.time + MINUTE + 100);
  const late = w.posts()[4];
  assert.deepEqual([late.events.map(e => e.k), late.lost], [["escape"], 1]);
});

test("a board that refuses the kind is not sent to again on this page load", async () => {
  const w = phone();
  w.f.answer(() => ({ ok: false, status: 400 }));
  w.key("a");
  await w.to(MINUTE + 100);
  assert.equal(w.posts().length, 1);
  w.key("b"); w.trail.row("field");
  await w.to(5 * MINUTE);
  w.f.hidden(true);
  assert.equal(w.posts().length, 1);
  assert.equal((await beaconed(w)).length, 0);
});

test("off, nothing is kept or sent, and turning it off drops what was held", async () => {
  const off = phone({ on: false });
  off.focus(off.reply); off.key("a"); off.trail.row("field"); off.trail.closed();
  await off.to(5 * MINUTE);
  off.f.hidden(true);
  assert.equal(off.posts().length + (await beaconed(off)).length, 0);
  const w = phone();
  w.key("a");
  w.trail.setEnabled(false);
  await w.to(2 * MINUTE);
  w.trail.setEnabled(true);
  await w.to(4 * MINUTE);
  assert.equal(w.posts().length, 0);
  // m.html keeps one only in developer mode, and only in the phone app's own page
  const html = readFileSync(path.join(ROOT, "m.html"), "utf8");
  assert.equal(html.split('trailPhone("setEnabled", phoneDeveloperMode);').length, 3);
  assert.ok(html.includes('if (macHost) window.inputTrail = null;\ntrailPhone("setEnabled", phoneDeveloperMode);'));
});

test("a box page in the phone's drawer says the kind of each key typed in it and never the key", () => {
  const sandbox: TrailTestSandbox = {}; sandbox.globalThis = sandbox;
  vm.runInNewContext(readFileSync(path.join(ROOT, "magic-box.js"), "utf8"), sandbox);
  const { pageDoc } = sandbox.MagicBox!;
  const tall = pageDoc("<p>x</p>", "w", false, true), sized = pageDoc("<p>x</p>", "w", true, false);
  assert.ok(tall.includes("' trail '") && !sized.includes("' trail '") && !pageDoc("<p>x</p>", "w").includes("' trail '"),
    "only the phone's drawer pages say their keys' kinds");
  const script = tall.match(/<script>addEventListener\("load"[^]*?<\/script>/)![0].slice(8, -9);
  const said: string[] = [], heard: Record<string, ((e: unknown) => void)[]> = {};
  const page: TrailTestFramePage = { parent: { postMessage: m => said.push(m) }, document: { addEventListener() {} }, scrollY: 0, setTimeout: () => {},
    addEventListener: (name: string, fn: (e: unknown) => void) => (heard[name] ||= []).push(fn), getComputedStyle: () => ({}) };
  page.window = page;
  vm.runInNewContext(script, page);
  const press = (key: string, mods = {}) => { for (const fn of heard.keydown) fn({ isTrusted: true, key, ...mods, preventDefault() {} }); };
  press("h"); press("H", { shiftKey: true }); press("4"); press("Enter"); press("Backspace"); press("ArrowUp", { ctrlKey: true, altKey: true });
  press("Escape"); press("/", { metaKey: true }); press("Process");
  for (const fn of heard.keydown) fn({ isTrusted: false, key: "x" });
  assert.deepEqual(said.filter(m => m.startsWith("w trail")), ["w trail letter", "w trail letter shift", "w trail digit",
    "w trail enter", "w trail backspace", "w trail arrow ctrl+alt", "w trail escape", "w trail other meta", "w trail other"]);
});

test("the server writes the trail to the dated client log and refuses any other word, field or shape", async () => {
  const w = phone();
  w.focus(w.reply);
  for (const at of [100, 200, 300]) { await w.to(at); w.key("a"); }
  await w.to(400); w.key("ArrowLeft", { shiftKey: true });
  w.trail.row("field");
  w.height(320); w.trail.closed();
  await w.to(500); w.height(0);
  w.blur();
  await w.to(3900); w.trail.row("");   // before the batch the blur asked for (soon after it)
  w.f.hidden(true);
  const batches = await beaconed(w);
  assert.equal(batches.length, 1);
  const { appFolder, copyBridgeFiles }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
  const dir = appFolder("facilitator-input-trail-");
  try {
    await copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
    copyBridgeFiles(dir);
    await writeFile(path.join(dir, "batch.json"), JSON.stringify(batches[0]));
    const { stdout } = await promisify(execFile)(process.env.FACILITATOR_TEST_PYTHON || "python3", ["-c", `
import copy, json
from pathlib import Path
import server as s
batch = json.loads(Path("batch.json").read_text())
r = batch["reports"][0]
assert {e["e"] for e in r["events"]} == {"focus", "key", "row", "kb", "blur", "app"}, r["events"]
post = lambda b: s._post_clientlog(s.Query(), json.dumps(b).encode())
assert post(batch) == (200, {"ok": True, "written": 1, "dropped": 0})
lines = [json.loads(line) for p in sorted(s.LOG_DIR.glob("client-*.jsonl")) for line in p.read_text().splitlines()]
assert len(lines) == 1, lines
line = lines[0]
assert line["kind"] == "inputtrail" and line["level"] == "info" and "box" not in line
assert line["page"] == "phone" and line["client"] == batch["client"] and line["window"] == batch["window"]
assert line["started"] == "2027-01-15T08:00:00.000Z", line["started"]
assert {k: v for k, v in line.items() if k not in ("ts", "level", "kind", "page", "client", "window", "started")} == \\
    {k: v for k, v in r.items() if k != "kind"}, line
def changed(fn):
    bad = copy.deepcopy(r); fn(bad); return bad
def edit(kind, fn):
    def go(b):
        fn(next(e for e in b["events"] if e["e"] == kind))
    return changed(go)
refused = [
    changed(lambda b: b.update(v=2)), changed(lambda b: b.update(v="1")), changed(lambda b: b.update(v=1.0)),
    # no field more and none fewer
    changed(lambda b: b.update(box="m12")), changed(lambda b: b.update(message="anything")), changed(lambda b: b.pop("lost")),
    changed(lambda b: b.update(reason="manual")), changed(lambda b: b.update(n=0)), changed(lambda b: b.update(start=-1)),
    changed(lambda b: b.update(events=[])), changed(lambda b: b.update(events=[b["events"][0]] * 129)),
    changed(lambda b: b["events"].append({"at": 5, "e": "paste", "to": "reply"})),
    changed(lambda b: b["events"].append({"at": 5, "e": ["key"], "to": "reply"})), changed(lambda b: b["events"].append("key")),
    # a key carries its kind and never the key, its text or its code
    edit("key", lambda e: e.update(key="a")), edit("key", lambda e: e.update(text="hello")),
    edit("key", lambda e: e.update(code="KeyA")), edit("key", lambda e: e.update(k="a")),
    edit("key", lambda e: e.update(k="Letter")), edit("key", lambda e: e.update(to="composer")),
    edit("key", lambda e: e.update(m="shift+ctrl")), edit("key", lambda e: e.update(m="ctrl+ctrl")),
    edit("key", lambda e: e.update(m="")), edit("key", lambda e: e.update(m="hyper")),
    edit("key", lambda e: e.update(n=1)), edit("key", lambda e: e.pop("ms")), edit("key", lambda e: e.update(n=True)),
    edit("key", lambda e: e.update(at=600001)), edit("key", lambda e: e.update(at=-1)), edit("key", lambda e: e.update(at=1.5)),
    edit("focus", lambda e: e.update(to="title")), edit("focus", lambda e: e.update(value="words")),
    edit("blur", lambda e: e.update(to="title")), edit("app", lambda e: e.update(s="gone")),
    edit("row", lambda e: e.update(why="field+keyboard")), edit("row", lambda e: e.update(why="because")),
    edit("row", lambda e: e.pop("why")),
    edit("kb", lambda e: e.update(h=[])), edit("kb", lambda e: e.update(h=[[0, 1]] * 17)),
    edit("kb", lambda e: e.update(h=[[500, 1], [0, 0]])), edit("kb", lambda e: e.update(h=[[0, -1]])),
    edit("kb", lambda e: e.update(h=[[0, 10001]])), edit("kb", lambda e: e.update(h=[[0, 1, 2]])),
]
for bad in refused:
    assert not s._trail_valid("phone", bad), bad
    assert post({**batch, "reports": [bad]}) == (400, {"error": "bad input trail"}), bad
# a row that shows has nothing holding it
assert not s._trail_valid("phone", changed(lambda b: [e.update(why="field") for e in b["events"] if e.get("s") == "show"]))
assert not s._trail_valid("board", r)
assert post({**batch, "page": "board"}) == (400, {"error": "bad input trail"})
# a refused batch stores nothing, not even its good reports
assert post({**batch, "reports": [r, refused[0]]})[0] == 400
# ten a minute are written, and the rest dropped and counted
answers = [post(batch) for _ in range(10)]
assert [a[1]["written"] for a in answers] == [1] * 9 + [0], answers
lines = [json.loads(line) for p in s.LOG_DIR.glob("client-*.jsonl") for line in p.read_text().splitlines()]
assert [l["kind"] for l in lines].count("inputtrail") == 10
assert any(l["kind"] == "dropped" and l["report"] == "inputtrail" for l in lines)
print("trail written; other words, fields and shapes refused")
`], { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(dir, "logs") } });
    assert.match(stdout, /refused/);
  } finally { await rm(path.dirname(dir), { recursive: true, force: true }); }
});

// the page's own calls as the trail wraps them: a blur, a focus and a move of the
// selection, each of which here takes the keys out of the reply box the way the
// browser does, by a focusout inside the call
function phoneWithCalls() {
  const w = phone({ on: false });
  const c = w.f.context;
  const out = (el: unknown) => { w.f.document.activeElement = w.f.document.body; w.f.fireDocument("focusout", { target: el, relatedTarget: null }); };
  vm.runInContext(`
    function HTMLElement() {}
    HTMLElement.prototype.blur = function () { __out(this); };
    HTMLElement.prototype.focus = function () {};
    function Selection() {}
    Selection.prototype.removeAllRanges = function () { __out(__reply); };
    Selection.prototype.addRange = function () {};
  `, Object.assign(c, { __out: out }));
  const reply = vm.runInContext("Object.assign(Object.create(HTMLElement.prototype), { tagName: 'TEXTAREA', reply: true, isConnected: true, getClientRects: () => [{}] })", c);
  c.__reply = reply;
  (w.f.document as unknown as { hasFocus(): boolean }).hasFocus = () => true;
  w.trail.setEnabled(true);
  return { ...w, reply, run: (src: string) => vm.runInContext(src, c) };
}

test("a blur from the reply box says where the keys went, which of the page's calls made it, the page's state and how long since the send, the reading and the last touch", async () => {
  const w = phoneWithCalls();
  w.trail.configure({ part: (el: TrailTestElement & { part?: string }) => el.part || "", since: () => ({ send: 1200.4, reading: 30 }),
    card: () => "shown" });
  w.run("function letGoNow(el) { el.blur(); } function moveSelection() { new Selection().removeAllRanges(); }");
  w.focus(w.reply);
  await w.to(100); w.f.fireDocument("pointerdown", { isTrusted: true });
  await w.to(600); w.run("letGoNow(__reply)");
  w.focus(w.reply);
  await w.to(700); w.run("moveSelection()");
  w.focus(w.reply);
  // the phone's own ending of the typing: no call of the page's under it
  await w.to(800); w.f.document.activeElement = w.f.document.body; w.f.fireDocument("focusout", { target: w.reply, relatedTarget: null });
  // the caret jumping to the arrow
  w.focus(w.reply);
  await w.to(900); w.f.fireDocument("focusout", { target: w.reply, relatedTarget: { tagName: "BUTTON", part: "send" } });
  w.f.fireDocument("focusin", { target: { tagName: "BUTTON", part: "send" } });
  // a blur from anything else stays as it was
  w.focus(w.title); w.blur();
  // the first such blur sends the batch 3.5 s after it, with the keyboard's readings in
  await w.to(4000);
  assert.equal(w.posts().length, 0);
  await w.to(4100);
  assert.equal(w.posts().length, 1);
  const blurs = w.posts()[0].events.filter(e => e.e === "blur").map(({ at, e, ...rest }) => rest);
  const common = { vis: 1, win: 1, on: 1, sh: 1, cd: "shown", sm: 1200, rm: 30 };
  assert.deepEqual(blurs, [
    { from: "reply", to: "none", by: "page", fn: "letGoNow", ...common, tm: 500 },
    { from: "reply", to: "none", by: "sel", fn: "moveSelection", ...common, tm: 600 },
    { from: "reply", to: "none", by: "none", ...common, tm: 700 },
    { from: "reply", to: "send", by: "none", ...common, tm: 800 },
    { from: "field" }]);
  assert.ok(w.posts()[0].events.some(e => e.e === "focus" && e.to === "send"));
  onlyWords(w.posts()[0].events);
});

test("a blur from the reply box says whether the box was still on the page and shown, and the state of its card", async () => {
  const w = phoneWithCalls();
  const box = w.reply as unknown as TrailTestElement & { visibility?: string };
  (w.f.context as unknown as { getComputedStyle: (el: TrailTestElement & { visibility?: string }) => { visibility: string } }).getComputedStyle =
    el => ({ visibility: el.visibility || "visible" });
  let card = "shown";
  w.trail.configure({ card: () => { if (card === "throws") throw new Error("no card"); return card; } });
  const lose = async (at: number) => {
    w.focus(w.reply);
    await w.to(at); w.f.document.activeElement = w.f.document.body; w.f.fireDocument("focusout", { target: w.reply, relatedTarget: null });
  };
  await lose(100);                                             // on the page, shown, the card on screen and chosen
  box.getClientRects = () => []; card = "browsed"; await lose(200);   // taking no room (display none): the card only browsed
  box.getClientRects = () => [{}]; box.visibility = "hidden"; card = "off"; await lose(300);   // hidden, the card not on screen
  box.visibility = "visible"; box.isConnected = false; card = "gone"; await lose(400);   // taken off the page, its card gone
  box.isConnected = true; card = "elsewhere"; await lose(500);   // a word that is none of the four is left out
  card = "throws"; await lose(600);                            // a hook that fails leaves it out and the record still goes
  await w.to(MINUTE + 100);
  const blurs = w.posts()[0].events.filter(e => e.e === "blur").map(({ at, e, ...rest }) => rest);
  assert.deepEqual(blurs.map(b => { const { from, to, by, vis, win, ...state } = b as Record<string, unknown>; return state; }), [
    { on: 1, sh: 1, cd: "shown" }, { on: 1, sh: 0, cd: "browsed" }, { on: 1, sh: 0, cd: "off" },
    { on: 0, sh: 0, cd: "gone" }, { on: 1, sh: 1 }, { on: 1, sh: 1 }]);
  onlyWords(w.posts()[0].events);
});

test("a blur the page makes through its letting go says which of its calls let go, and any other blur still says the function that made it", async () => {
  const w = phoneWithCalls();
  let caller = "";
  w.trail.configure({ why: () => caller });
  w.run(`function letGo(el, why) { try { __named(why); el.blur(); } finally { __named(""); } }
         function dismissEditor() { letGo(__reply, "dismissEditor"); }
         function letGoNow(el) { el.blur(); }`);
  (w.f.context as unknown as { __named: (name: string) => void }).__named = (name: string) => { caller = name; };
  w.focus(w.reply);
  await w.to(100); w.run("dismissEditor()");
  w.focus(w.reply);
  await w.to(200); w.run('letGo(__reply, "menuEscapeKey")');
  w.focus(w.reply);
  await w.to(300); w.run('letGo(__reply, "not a name!")');   // cleaned to the words a name has
  w.focus(w.reply);
  await w.to(400); w.run('letGo(__reply, "9lives")');        // not a name: the stack's own answer stands
  w.focus(w.reply);
  await w.to(500); w.run("letGoNow(__reply)");               // a blur no letting go made
  await w.to(MINUTE + 100);
  const blurs = w.posts()[0].events.filter(e => e.e === "blur").map(({ at, e, ...rest }) => rest);
  assert.deepEqual(blurs.map(b => [(b as Record<string, unknown>).by, (b as Record<string, unknown>).fn]), [
    ["page", "dismissEditor"], ["page", "menuEscapeKey"], ["page", "notaname"], ["page", "letGo"], ["page", "letGoNow"]]);
  onlyWords(w.posts()[0].events);
});

test("a send and the reply box taking the keys back are kept as fixed words and numbers, and a hand-back sends the batch soon", async () => {
  const w = phone();
  w.trail.configure({ part: (el: TrailTestElement & { part?: string }) => el.part || "" });
  const arrow = { tagName: "BUTTON", part: "send" };
  await w.to(100);
  w.trail.send("arrow", w.reply, w.reply, true);
  w.trail.send("row", w.reply, arrow, false);
  w.trail.send("enter", w.reply, w.reply);
  w.trail.send("tap", undefined, w.f.document.body as unknown as TrailTestElement);
  w.trail.back("done", arrow, 640.4, true);
  w.trail.back("done", null, 900, false);
  w.trail.back("lost", null, 700.2);
  w.trail.back("maybe", null, 1);
  await w.to(100 + 3500);
  const events = w.posts()[0].events.map(({ at, ...rest }) => rest);
  assert.deepEqual(events, [
    { e: "send", via: "arrow", to: "reply", from: "reply", md: 1 },
    { e: "send", via: "row", to: "send", from: "reply", md: 0 },
    { e: "send", via: "enter", to: "reply", from: "reply" },
    { e: "send", via: "other", to: "body" },
    { e: "back", s: "done", ms: 640, from: "send", kb: 1 },
    { e: "back", s: "done", ms: 900, from: "none", kb: 0 },
    { e: "back", s: "lost", ms: 700 }]);
  onlyWords(w.posts()[0].events);
});

test("the server takes a send, a hand-back and a reply blur's detail, and refuses any other word, field or shape of them", async () => {
  const w = phone();
  w.trail.configure({ part: (el: TrailTestElement & { part?: string }) => el.part || "", since: () => ({ send: 300, reading: 20 }),
    card: () => "browsed" });
  const arrow = { tagName: "BUTTON", part: "send" };
  w.focus(w.reply);
  await w.to(100); w.f.fireDocument("pointerdown", { isTrusted: true });
  await w.to(200); w.trail.send("arrow", w.reply, w.reply, true);
  await w.to(300); w.f.fireDocument("focusout", { target: w.reply, relatedTarget: arrow });
  w.trail.back("done", arrow as unknown as TrailTestElement, 120, true);
  await w.to(400); w.trail.back("lost", null, 100);
  w.focus(arrow as unknown as TrailTestElement);
  w.f.hidden(true);
  const batches = await beaconed(w);
  assert.equal(batches.length, 1);
  const { appFolder, copyBridgeFiles }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
  const dir = appFolder("facilitator-input-trail-");
  try {
    await copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
    copyBridgeFiles(dir);
    await writeFile(path.join(dir, "batch.json"), JSON.stringify(batches[0]));
    const { stdout } = await promisify(execFile)(process.env.FACILITATOR_TEST_PYTHON || "python3", ["-c", `
import copy, json
from pathlib import Path
import server as s
batch = json.loads(Path("batch.json").read_text())
r = batch["reports"][0]
kinds = [e["e"] for e in r["events"]]
assert {"send", "back", "blur"} <= set(kinds), kinds
blur = next(e for e in r["events"] if e["e"] == "blur")
assert blur["from"] == "reply" and blur["to"] == "send" and blur["by"] == "none" and blur["sm"] == 300, blur
assert (blur["on"], blur["sh"], blur["cd"]) == (1, 1, "browsed"), blur
assert any(e["e"] == "focus" and e["to"] == "send" for e in r["events"]), r["events"]
post = lambda b: s._post_clientlog(s.Query(), json.dumps(b).encode())
assert post(batch) == (200, {"ok": True, "written": 1, "dropped": 0})
def changed(fn):
    bad = copy.deepcopy(r); fn(bad); return bad
def edit(pick, fn):
    def go(b):
        fn(next(e for e in b["events"] if pick(e)))
    return changed(go)
send = lambda e: e["e"] == "send"
done = lambda e: e["e"] == "back" and e["s"] == "done"
lost = lambda e: e["e"] == "back" and e["s"] == "lost"
reply_blur = lambda e: e["e"] == "blur"
refused = [
    edit(send, lambda e: e.update(via="tap")), edit(send, lambda e: e.update(md=2)), edit(send, lambda e: e.update(md=True)),
    edit(send, lambda e: e.update(from_="reply")), edit(send, lambda e: e.update(to="title")), edit(send, lambda e: e.pop("to")),
    edit(send, lambda e: e.update(text="hello")), edit(send, lambda e: e.update(**{"from": "composer"})),
    edit(done, lambda e: e.pop("from")), edit(done, lambda e: e.update(kb=2)), edit(done, lambda e: e.update(ms=-1)),
    edit(done, lambda e: e.update(ms=600001)), edit(done, lambda e: e.update(s="maybe")), edit(done, lambda e: e.pop("ms")),
    edit(lost, lambda e: e.update(**{"from": "none"})), edit(lost, lambda e: e.update(why="keyboard")),
    edit(reply_blur, lambda e: e.update(by="script")), edit(reply_blur, lambda e: e.update(by="page", fn="a b")),
    edit(reply_blur, lambda e: e.update(by="page", fn="x" * 49)), edit(reply_blur, lambda e: e.update(fn="letGo")),
    edit(reply_blur, lambda e: e.update(by="page", fn="@m:12345678")), edit(reply_blur, lambda e: e.update(vis=2)),
    edit(reply_blur, lambda e: e.update(win=True)), edit(reply_blur, lambda e: e.update(sm=-1)),
    edit(reply_blur, lambda e: e.update(rm=1.5)), edit(reply_blur, lambda e: e.update(tm=600001)),
    edit(reply_blur, lambda e: e.update(on=2)), edit(reply_blur, lambda e: e.update(on=True)), edit(reply_blur, lambda e: e.update(sh=-1)),
    edit(reply_blur, lambda e: e.update(sh="1")), edit(reply_blur, lambda e: e.update(cd="front")), edit(reply_blur, lambda e: e.update(cd=1)),
    edit(reply_blur, lambda e: e.update(to="anywhere")), edit(reply_blur, lambda e: e.update(text="words")),
    # the detail is the reply box's alone
    edit(reply_blur, lambda e: e.update(**{"from": "field"})),
]
for bad in refused:
    assert not s._trail_valid("phone", bad), bad
    assert post({**batch, "reports": [bad]}) == (400, {"error": "bad input trail"}), bad
taken = [
    edit(reply_blur, lambda e: e.update(by="page", fn="letGo")), edit(reply_blur, lambda e: e.update(by="sel", fn="@card-logic:12553")),
    edit(reply_blur, lambda e: e.update(by="focus", fn="$x_1")), edit(send, lambda e: e.pop("md")), edit(send, lambda e: e.pop("from")),
    edit(done, lambda e: e.pop("kb")), edit(reply_blur, lambda e: [e.pop(k) for k in ("to", "by", "vis", "win", "on", "sh", "cd", "sm", "rm", "tm")]),
    *[edit(reply_blur, lambda e, cd=cd: e.update(cd=cd)) for cd in ("shown", "browsed", "off", "gone")],
    edit(reply_blur, lambda e: e.update(on=0, sh=0)),
]
for good in taken:
    assert s._trail_valid("phone", good), good
print("send, hand-back and blur detail taken; other words, fields and shapes refused")
`], { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(dir, "logs") } });
    assert.match(stdout, /refused/);
  } finally { await rm(path.dirname(dir), { recursive: true, force: true }); }
});

test("speech to text's steps go in the trail as fixed words and times only, and the server takes them and refuses any other", async () => {
  const w = phone();
  // what dictation.js says (the phone page's trail hook): a finger press, its hold waiting for the last
  // listening, that one starting, and the listening's own steps
  w.trail.talk("press", "finger", 0, "ending");
  w.trail.talk("held", "finger", 0, "wait");
  await w.to(700);
  w.trail.talk("start", "finger", 700);
  w.trail.talk("go", undefined, 180, "ok");
  w.trail.talk("mic", undefined, 520, "granted");
  w.trail.talk("listen", undefined, 520);
  w.trail.talk("end", undefined, 4000, "release");
  w.trail.talk("close", undefined, 5100, "done");
  w.trail.talk("tap", "finger", 120);
  w.trail.talk("busy", "space", 0, "listening");
  // the phone page's own: a press held as long as a hold that could not talk, and why
  w.trail.talk("refuse", "finger", 900, "keyboard");
  w.trail.talk("refuse", "space", 1200, "off");
  // and nothing it does not know: a step, a way or a word of another shape is never kept
  w.trail.talk("words", "finger", 1, "hello");
  w.trail.talk("close", "voice", 1, "Hello there");
  w.trail.talk("close", undefined, -5, "no key");
  w.f.hidden(true);
  const batches = await beaconed(w);
  assert.equal(batches.length, 1);
  const r = batches[0].reports[0];
  const talk = r.events.filter(e => e.e === "talk").map(({ at, e, ...rest }) => rest);
  assert.deepEqual(talk, [
    { s: "press", w: "finger", ms: 0, why: "ending" }, { s: "held", w: "finger", ms: 0, why: "wait" },
    { s: "start", w: "finger", ms: 700 }, { s: "go", ms: 180, why: "ok" }, { s: "mic", ms: 520, why: "granted" },
    { s: "listen", ms: 520 }, { s: "end", ms: 4000, why: "release" }, { s: "close", ms: 5100, why: "done" },
    { s: "tap", w: "finger", ms: 120 }, { s: "busy", w: "space", ms: 0, why: "listening" },
    { s: "refuse", w: "finger", ms: 900, why: "keyboard" }, { s: "refuse", w: "space", ms: 1200, why: "off" },
    { s: "close", ms: 1 }, { s: "close", ms: 0 }]);
  const { appFolder, copyBridgeFiles }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
  const dir = appFolder("facilitator-input-trail-talk-");
  try {
    await copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
    copyBridgeFiles(dir);
    await writeFile(path.join(dir, "batch.json"), JSON.stringify(batches[0]));
    const { stdout } = await promisify(execFile)(process.env.FACILITATOR_TEST_PYTHON || "python3", ["-c", `
import copy, json
from pathlib import Path
import server as s
batch = json.loads(Path("batch.json").read_text())
r = batch["reports"][0]
post = lambda b: s._post_clientlog(s.Query(), json.dumps(b).encode())
assert post(batch) == (200, {"ok": True, "written": 1, "dropped": 0})
def edit(fn):
    bad = copy.deepcopy(r)
    fn(next(e for e in bad["events"] if e["e"] == "talk" and e["s"] == "end"))
    return bad
refused = [edit(lambda e: e.update(s="said")), edit(lambda e: e.update(w="voice")), edit(lambda e: e.update(why="Hello")),
           edit(lambda e: e.update(why="two words")), edit(lambda e: e.update(why="x" * 25)), edit(lambda e: e.update(ms=-1)),
           edit(lambda e: e.update(ms=1.5)), edit(lambda e: e.update(ms=600001)), edit(lambda e: e.update(text="hello")),
           edit(lambda e: e.update(words="so the build")), edit(lambda e: e.pop("s"))]
for bad in refused:
    assert not s._trail_valid("phone", bad), bad
    assert post({**batch, "reports": [bad]}) == (400, {"error": "bad input trail"}), bad
print("talk steps written; other words, fields and shapes refused")
`], { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(dir, "logs") } });
    assert.match(stdout, /refused/);
  } finally { await rm(path.dirname(dir), { recursive: true, force: true }); }
});

// ---- the draw records of a picked photo or video (card-logic.js mediaTrail) ----------------
// entries of kind media: types, sizes, durations and times only, never a name. The trail adds who
// the phone is (its software and whether the page is the installed app) once, ahead of the first
const MEDIA_SAMPLE = [
  { w: "pick", id: 1, t: "video", b: 5587872 },
  { w: "meta", id: 1, ms: 420, d: 7250 },
  { w: "draw", id: 1, ms: 1630, how: "loadeddata" },
  { w: "press", id: 1, ms: 2100, drew: true, kept: true, rs: 2 },
  { w: "keep", id: 1, ms: 1700, ok: true, p: false },
  { w: "keep", id: 2, ms: 900, ok: false, p: true, why: "decode" },
  { w: "err", id: 3, ms: 50, code: 4 },
  { w: "bnew", id: 4, open: true, poster: false },
  { w: "bmeta", id: 4, ms: 800, d: 7250 },
  { w: "bdraw", id: 4, ms: 3300, how: "rvfc" },
  { w: "brs", id: 4, sec: "10", rs: 4, poster: true, on: false },
  { w: "berr", id: 4, ms: 10 },
];
test("media entries are kept with the phone's software and whether the page is the installed app, and anything off-shape is dropped", async () => {
  const w = phone();
  const win = w.win as { navigator: Record<string, unknown> };
  Object.assign(win.navigator, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1", standalone: true });
  for (const entry of MEDIA_SAMPLE) w.trail.media(entry);
  const bad: Record<string, unknown>[] = [
    { w: "pick", id: 1, t: "document", b: 5 },
    { w: "pick", id: "1", t: "video", b: 5 }, { w: "pick", id: 1, t: "video" }, { w: "nope" }, {},
    { w: "keep", id: 1, ms: 5, ok: false, p: true }, { w: "keep", id: 1, ms: 5, ok: true, p: true, why: "size" },
    { w: "draw", id: 1, ms: 5, how: "clip.mov" }, { w: "brs", id: 1, sec: "2", rs: 1 },
  ];
  for (const entry of bad) w.trail.media(entry);
  // a field outside the entry's shape is left behind, a name above all
  w.trail.media({ w: "pick", id: 6, t: "video", b: 5, name: "clip.mov", text: "words" });
  await w.to(MINUTE + 200);
  const [r] = w.posts();
  const media = r.events.filter(e => e.e === "media");
  assert.equal(media.length, MEDIA_SAMPLE.length + 2, "the bad ones were kept, or the phone's software was not added once");
  assert.deepEqual(media.at(-1), { at: media.at(-1)!.at, e: "media", w: "pick", id: 6, t: "video", b: 5 });
  assert.deepEqual(media[0], { at: media[0].at, e: "media", w: "env", os: "18_6", saf: "27.2", app: true });
  assert.deepEqual(media.slice(1, -1).map(({ at, ...rest }) => rest), MEDIA_SAMPLE.map(e => ({ e: "media", ...e })));
  // a number past its bound is cut to it
  w.trail.media({ w: "pick", id: 5, t: "image", b: 1e15 });
  await w.to(2 * MINUTE + 400);
  const last = w.posts().at(-1)!.events.find(e => e.e === "media")!;
  assert.equal(last.b, 10000000000);
  assert.ok(!JSON.stringify(w.posts()).match(/clip\.mov|\.jpg|uploads/));
});
test("with the trail off nothing is kept of the media", async () => {
  const w = phone({ on: false });
  for (const entry of MEDIA_SAMPLE) w.trail.media(entry);
  await w.to(MINUTE + 200);
  assert.equal(w.posts().length, 0);
});
test("the server writes media entries to the client log and refuses an entry with another field, word or value", async () => {
  const w = phone();
  for (const entry of MEDIA_SAMPLE) w.trail.media(entry);
  w.f.hidden(true);
  const batches = await beaconed(w);
  assert.equal(batches.length, 1);
  const { appFolder, copyBridgeFiles }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
  const dir = appFolder("facilitator-media-trail-");
  try {
    await copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
    copyBridgeFiles(dir);
    await writeFile(path.join(dir, "batch.json"), JSON.stringify(batches[0]));
    const { stdout } = await promisify(execFile)(process.env.FACILITATOR_TEST_PYTHON || "python3", ["-c", `
import copy, json
from pathlib import Path
import server as s
batch = json.loads(Path("batch.json").read_text())
r = batch["reports"][0]
assert [e["w"] for e in r["events"] if e["e"] == "media"] == ["env", "pick", "meta", "draw", "press", "keep", "keep", "err", "bnew", "bmeta", "bdraw", "brs", "berr"], r["events"]
post = lambda b: s._post_clientlog(s.Query(), json.dumps(b).encode())
assert post(batch) == (200, {"ok": True, "written": 1, "dropped": 0})
lines = [json.loads(line) for p in sorted(s.LOG_DIR.glob("client-*.jsonl")) for line in p.read_text().splitlines()]
assert len(lines) == 1 and lines[0]["kind"] == "inputtrail" and lines[0]["events"] == r["events"], lines
def edit(w, fn):
    bad = copy.deepcopy(r)
    fn(next(e for e in bad["events"] if e.get("w") == w))
    return bad
refused = [
    edit("pick", lambda e: e.update(name="clip.mov")), edit("pick", lambda e: e.update(t="document")),
    edit("pick", lambda e: e.update(b=-1)), edit("pick", lambda e: e.update(b=10000000001)), edit("pick", lambda e: e.update(id="1")),
    edit("pick", lambda e: e.update(id=True)), edit("pick", lambda e: e.pop("t")), edit("pick", lambda e: e.update(w="other")),
    edit("meta", lambda e: e.update(d=1.5)), edit("meta", lambda e: e.update(ms=3600001)),
    edit("draw", lambda e: e.update(how="clip.mov")), edit("draw", lambda e: e.pop("how")),
    edit("press", lambda e: e.update(drew="yes")), edit("press", lambda e: e.update(rs=5)), edit("press", lambda e: e.pop("kept")),
    edit("env", lambda e: e.update(os="18 6")), edit("env", lambda e: e.update(saf="x" * 13)), edit("env", lambda e: e.update(app=1)),
    edit("err", lambda e: e.update(code=10)), edit("brs", lambda e: e.update(on="yes")), edit("brs", lambda e: e.update(poster=1)), edit("brs", lambda e: e.update(sec="2")), edit("brs", lambda e: e.update(sec=10)),
    edit("bnew", lambda e: e.update(poster=None)),
]
# a keep says why exactly when it did not make the picture
bad = copy.deepcopy(r)
[e.update(ok=True) for e in bad["events"] if e.get("w") == "keep" and not e["ok"]]
refused.append(bad)
bad = copy.deepcopy(r)
[e.update(why="size") for e in bad["events"] if e.get("w") == "keep" and e["ok"]]
refused.append(bad)
for bad in refused:
    assert not s._trail_valid("phone", bad), bad
    assert post({**batch, "reports": [bad]}) == (400, {"error": "bad input trail"}), bad
print("media written; others refused")
`], { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(dir, "logs") } });
    assert.match(stdout, /refused/);
  } finally { await rm(path.dirname(dir), { recursive: true, force: true }); }
});

// ---- a long card cannot push out the entries that answer the question, and the trail says when it is on ----
test("the trail says whether it is on, so the draw records start nothing when it is off", () => {
  assert.equal(phone().trail.on(), true);
  assert.equal(phone({ on: false }).trail.on(), false);
  const w = phone();
  w.trail.setEnabled(false);
  assert.equal(w.trail.on(), false);
});
test("media entries keep a share of the queue of their own, and a flood of other entries drops the others first", async () => {
  const w = phone();
  // 30 picks' worth of records in one minute: the share is full, the rest is counted as lost
  for (let i = 0; i < 300; i++) w.trail.media({ w: "bmeta", id: i, ms: 5 });
  await w.to(MINUTE + 200);
  const first = w.posts();
  const held = first.flatMap(r => r.events).filter(e => e.e === "media");
  assert.ok(held.length <= 100, "the media share was not held: " + held.length);
  assert.ok(first.at(-1)!.lost > 0 || first.length > 1, "nothing was counted as dropped");
  // 20 media entries, then a flood of keys: the media entries all stay, the keys are what is dropped
  const v = phone();
  for (let i = 0; i < 20; i++) v.trail.media({ w: "pick", id: i, t: "video", b: 5 });
  for (let i = 0; i < 400; i++) { v.focus(i % 2 ? v.reply : v.title); v.blur(); }
  await v.to(MINUTE + 200);
  const posted = v.posts().flatMap(r => r.events);
  assert.equal(posted.filter(e => e.e === "media" && e.w === "pick").length, 20, "the flood pushed media entries out");
  assert.ok(v.posts().some(r => r.lost > 0), "the keys that went were not counted");
});
