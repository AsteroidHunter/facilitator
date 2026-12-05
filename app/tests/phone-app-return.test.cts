// The phone's return record (card-report.js inputTrail's appreturn, m.html in
// developer mode): one record per return to the app, with when the page was
// shown and how long it was away, the window's focus event, document.hasFocus()
// at the show and a second later, what held the focus at the hide and at the
// show (tag, id and classes, never text), the first touch and its tag and id,
// the first key press (never the key), and the userAgent on a page load's first
// record. Then the records go through the server's own validator into the dated
// client log, and anything else is refused. The real card-report.js runs in
// node:vm on a fake clock; no browser, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const path: typeof import("node:path") = require("node:path");
const { copyFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { promisify }: typeof import("node:util") = require("node:util");
const { fixture }: import("./phone-history-fixture.cts").Api = require("./phone-history-fixture.cts");

const ROOT = path.resolve(__dirname, "..");
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const START = 1800000000000;   // the fixture's Date.now() at its clock's zero

type ReturnTestElement = { tagName: string; id: string; textContent?: string; value?: string; getAttribute(name: string): string | null };
function element(tagName: string, id = "", classes = "", text = ""): ReturnTestElement {
  return { tagName, id, textContent: text, value: text, getAttribute: name => name === "class" ? classes : null };
}

// the phone page with its trail on, as m.html has it in developer mode
function phone({ on = true } = {}) {
  let focused = true, time = 0;
  const f = fixture("phone", { setup: c => {
    c.navigator.userAgent = UA;
    c.document.hasFocus = () => focused;
    c.startReporter("phone", { phoneHistory: false });
    if (on) c.inputTrail.setEnabled(true);
  } });
  const w = {
    f, trail: f.context.inputTrail,
    win: vm.runInContext("globalThis", f.context),
    async to(at: number) {
      while (time < at) { time = Math.min(at, time + 50); f.now(time); await f.run(); }
    },
    focused(value: boolean) { focused = value; },
    holding(el: ReturnTestElement) { f.document.activeElement = el; },
    hide() { f.hidden(true); },
    show() { f.hidden(false); },
    windowFocus() { f.fire("focus", { target: w.win }); },
    touch(target: ReturnTestElement) { f.fireDocument("touchstart", { isTrusted: true, target }); },
    key(key: string) { f.fire("keydown", { isTrusted: true, key }); },
    posts: (): AppReturnRecord[] => f.calls.filter(b => b.reports[0].kind === "appreturn").map(b => b.reports[0]),
    async beaconed(): Promise<AppReturnRecord[]> {
      const out: AppReturnRecord[] = [];
      for (const b of f.beacons) out.push(...JSON.parse(await b.body.text()).reports);
      return out.filter(r => r.kind === "appreturn");
    },
  };
  return w;
}

test("each return is one record: the show, the window's focus, the focus and the first touch and key", async () => {
  const w = phone();
  const title = element("DIV", "", "title  editing\tnew", "Typed words the record must never hold");
  w.holding(title);
  await w.to(1000); w.hide();
  // nothing is said about a hide on its own
  assert.equal(w.posts().length + (await w.beaconed()).length, 0);
  // the window's focus comes back 10 ms before the page is shown, which says it is shown
  w.focused(false);
  await w.to(30990); w.windowFocus();
  await w.to(31000); w.holding(element("BODY")); w.show();
  await w.to(31600); w.focused(true);
  await w.to(33000); w.touch(element("ARTICLE", "m12", "box"));
  await w.to(33400); w.key("q");
  await w.to(34000); w.touch(element("BUTTON", "tikadd")); w.key("w"); w.windowFocus();
  await w.to(40000);
  const [r, ...more] = w.posts();
  assert.equal(more.length, 0);
  assert.deepEqual(r, { kind: "appreturn", v: 1, n: 1, start: START + 31000, away: 30000, reason: "done",
    hide: { tag: "div", id: "", cls: "title editing new" }, show: { tag: "body", id: "", cls: "" },
    focus: -10, hasFocus: false, hasFocus1s: true, touch: 2000, touchOn: { tag: "article", id: "m12" }, key: 2400, ua: UA });
  // never the key, the typed words or the element's text
  const sent = JSON.stringify(w.f.calls);
  assert.doesNotMatch(sent, /Typed words|"q"|"w"/);

  // a return the app is put away from before anything came: by beacon, its firsts empty,
  // and the userAgent only went with the page load's first
  await w.to(50000); w.hide();
  await w.to(52000); w.show();
  await w.to(53500); w.hide();
  const [cut] = await w.beaconed();
  assert.deepEqual(cut, { kind: "appreturn", v: 1, n: 2, start: START + 52000, away: 2000, reason: "hidden",
    hide: { tag: "body", id: "", cls: "" }, show: { tag: "body", id: "", cls: "" },
    focus: null, hasFocus: true, hasFocus1s: true, touch: null, touchOn: null, key: null });

  // one that never gets a key goes two minutes after the show with what came, and a touch
  // on an element with other characters in its names keeps only the plain ones
  await w.to(60000); w.show();
  await w.to(60400); w.touch(element("svg:path", "a.b c"));
  await w.to(60000 + 119000);
  assert.equal(w.posts().length, 1);
  await w.to(60000 + 120100);
  const last = w.posts()[1];
  assert.equal(last.reason, "timeout");
  assert.deepEqual([last.n, last.touch, last.touchOn, last.key, last.focus], [3, 400, { tag: "svgpath", id: "abc" }, null, null]);
  assert.equal("ua" in last, false);
});

test("a return is kept only while the trail is, and a board that refuses the kind is not sent to again", async () => {
  const off = phone({ on: false });
  await off.to(1000); off.hide();
  await off.to(2000); off.show(); off.touch(element("DIV")); off.key("a");
  await off.to(200000); off.hide();
  assert.equal(off.posts().length + (await off.beaconed()).length, 0);

  const w = phone();
  await w.to(1000); w.hide();
  w.trail.setEnabled(false);
  await w.to(2000); w.show();
  w.trail.setEnabled(true);
  await w.to(200000);
  assert.equal(w.posts().length, 0, "a return begun with the trail off is not recorded");
  w.f.answer(() => ({ ok: false, status: 400 }));
  w.hide(); await w.to(201000); w.show();
  await w.to(201000 + 121000);
  assert.equal(w.posts().length, 1);
  w.hide(); await w.to(330000); w.show();
  await w.to(330000 + 121000); w.hide();
  assert.equal(w.posts().length + (await w.beaconed()).length, 1, "the board refused the kind once and was not asked again");
});

test("the server writes a return to the dated client log and refuses any other word, field or shape", async () => {
  const w = phone();
  w.holding(element("TEXTAREA", "", "compose-ta"));
  await w.to(1000); w.hide();
  await w.to(5000); w.show(); w.focused(false); w.windowFocus();
  await w.to(5500); w.touch(element("DIV", "pane")); w.key("x");
  await w.to(7000);
  const batch = w.f.calls.find(b => b.reports[0].kind === "appreturn");
  assert.ok(batch);
  const { appFolder, copyBridgeFiles }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
  const dir = appFolder("facilitator-app-return-");
  try {
    await copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
    copyBridgeFiles(dir);
    await writeFile(path.join(dir, "batch.json"), JSON.stringify(batch));
    const { stdout } = await promisify(execFile)(process.env.FACILITATOR_TEST_PYTHON || "python3", ["-c", `
import copy, json
from pathlib import Path
import server as s
batch = json.loads(Path("batch.json").read_text())
r = batch["reports"][0]
assert r["reason"] == "done" and r["ua"] and r["hide"]["tag"] == "textarea", r
post = lambda b: s._post_clientlog(s.Query(), json.dumps(b).encode())
assert post(batch) == (200, {"ok": True, "written": 1, "dropped": 0})
lines = [json.loads(line) for p in sorted(s.LOG_DIR.glob("client-*.jsonl")) for line in p.read_text().splitlines()]
assert len(lines) == 1, lines
line = lines[0]
assert line["kind"] == "appreturn" and line["level"] == "info" and "box" not in line
assert line["page"] == "phone" and line["client"] == batch["client"] and line["window"] == batch["window"]
assert line["started"] == "2027-01-15T08:00:05.000Z", line["started"]
assert {k: v for k, v in line.items() if k not in ("ts", "level", "kind", "page", "client", "window", "started")} == \\
    {k: v for k, v in r.items() if k != "kind"}, line
def changed(fn):
    bad = copy.deepcopy(r); fn(bad); return bad
# a later return, cut short by the app being put away, without the userAgent
later = changed(lambda b: (b.pop("ua"), b.update(n=2, reason="hidden", touch=None, touchOn=None, key=None, hasFocus1s=None, focus=None, show=None)))
assert s._return_valid("phone", later), later
assert s._return_valid("phone", changed(lambda b: b.pop("ua")))
assert s._return_valid("phone", changed(lambda b: b.update(focus=-60000, key=120000, touch=0, away=0)))
assert s._return_valid("phone", changed(lambda b: b["hide"].update(tag="my_el-2", id="", cls="")))
refused = [
    changed(lambda b: b.update(v=2)), changed(lambda b: b.update(v="1")), changed(lambda b: b.update(v=True)),
    # no field more and none fewer
    changed(lambda b: b.update(box="m12")), changed(lambda b: b.update(message="anything")), changed(lambda b: b.pop("away")),
    changed(lambda b: b.update(keyName="x")), changed(lambda b: b.update(text="hello")),
    # the userAgent only on a page load's first record, and only its own characters
    changed(lambda b: b.update(n=2)), changed(lambda b: b.update(ua="")), changed(lambda b: b.update(ua="a" * 301)),
    changed(lambda b: b.update(ua="Mozilla <script>")), changed(lambda b: b.update(ua=7)),
    changed(lambda b: b.update(n=0)), changed(lambda b: b.update(n=1.0)), changed(lambda b: b.update(start=-1)),
    changed(lambda b: b.update(away=-1)), changed(lambda b: b.update(away=2592000001)),
    changed(lambda b: b.update(reason="manual")), changed(lambda b: b.update(reason=None)),
    changed(lambda b: b.update(hasFocus=None)), changed(lambda b: b.update(hasFocus=1)), changed(lambda b: b.update(hasFocus1s="yes")),
    # each time a whole number of ms within a minute before and two minutes after the show
    changed(lambda b: b.update(focus=-60001)), changed(lambda b: b.update(key=120001)), changed(lambda b: b.update(touch=1.5)),
    changed(lambda b: b.update(key=True)), changed(lambda b: b.update(focus="0")),
    # a touch says where, and only its tag and id
    changed(lambda b: b.update(touchOn=None)), changed(lambda b: b.update(touch=None)),
    changed(lambda b: b["touchOn"].update(cls="box")), changed(lambda b: b["touchOn"].pop("id")),
    changed(lambda b: b["touchOn"].update(text="words")),
    # an element is its tag, id and classes, and never its text or its value
    changed(lambda b: b["hide"].update(text="typed words")), changed(lambda b: b["hide"].update(value="typed words")),
    changed(lambda b: b["hide"].pop("cls")), changed(lambda b: b["show"].update(tag="")),
    changed(lambda b: b["show"].update(tag="DIV")), changed(lambda b: b["show"].update(tag="a" * 33)),
    changed(lambda b: b["show"].update(id="has space")), changed(lambda b: b["show"].update(id="x" * 65)),
    changed(lambda b: b["show"].update(cls="two  spaces")), changed(lambda b: b["show"].update(cls=" lead")),
    changed(lambda b: b["show"].update(cls="a" * 161)), changed(lambda b: b["show"].update(cls="quote\\"d")),
    changed(lambda b: b.update(hide="div")), changed(lambda b: b.update(show=["div"])),
    # a record that went as done has all of its firsts
    changed(lambda b: b.update(key=None)), changed(lambda b: b.update(hasFocus1s=None)),
]
for bad in refused:
    assert not s._return_valid("phone", bad), bad
    assert post({**batch, "reports": [bad]}) == (400, {"error": "bad return record"}), bad
assert not s._return_valid("board", r)
assert post({**batch, "page": "board"}) == (400, {"error": "bad return record"})
# a refused batch stores nothing, not even its good reports
assert post({**batch, "reports": [r, refused[0]]})[0] == 400
# ten a minute are written, and the rest dropped and counted
answers = [post(batch) for _ in range(10)]
assert [a[1]["written"] for a in answers] == [1] * 9 + [0], answers
lines = [json.loads(line) for p in s.LOG_DIR.glob("client-*.jsonl") for line in p.read_text().splitlines()]
assert [l["kind"] for l in lines].count("appreturn") == 10
assert any(l["kind"] == "dropped" and l["report"] == "appreturn" for l in lines)
print("return written; other words, fields and shapes refused")
`], { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(dir, "logs") } });
    assert.match(stdout, /refused/);
  } finally { await rm(path.dirname(dir), { recursive: true, force: true }); }
});
