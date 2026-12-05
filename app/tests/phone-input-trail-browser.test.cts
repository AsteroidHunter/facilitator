// The phone's input trail in a real Chrome page at phone size: a board copy
// whose card-report.js sends the trail every 4 seconds rather than every
// minute, a phone page on it in developer mode, and the trail read back out of
// the copy's own dated client log. The page types in the reply box, presses
// keys with modifier keys held, opens a box page with control+shift+period,
// types in it and puts it away, lets a keyboard close, and loses and gets back
// the window's focus. Every entry is fixed words and numbers: no letter typed
// anywhere reaches the log.
//
// This file never starts a browser. It runs only against a Chrome that is
// already running with remote debugging, named by FACILITATOR_CDP_ENDPOINT
// (for example http://127.0.0.1:9222), and is skipped without one. Its page is
// a background tab made with Target.createTarget {background: true,
// newWindow: false}, drawn as on screen by focus emulation; it is never brought
// forward, no window is made, and only the tab made here is closed, never the
// window's last one. Port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const ENDPOINT = (process.env.FACILITATOR_CDP_ENDPOINT || "").replace(/\/$/, "");
const skip = ENDPOINT ? false : "set FACILITATOR_CDP_ENDPOINT to a running Chrome's debugging address";
const settle: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms));
const PERIOD = ["const PERIOD = 60000,", "const PERIOD = 4000,"];
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const BOX_PAGE = "<!doctype html><textarea id=t style='display:block;width:100%;height:140px;margin:0'></textarea>";
// what is typed, which must never appear in the log
const TYPED = "Quiet7";

let ws: WebSocket, id = 0, made: string | null = null, board: BoardFixture, card = "";
const waiting = new Map();
function send(method: string, params = {}, sessionId?: string): Promise<any> {
  const n = ++id;
  ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((resolve, reject) => waiting.set(n, { resolve, reject }));
}
before(async () => {
  if (skip) return;
  const info = await (await fetch(ENDPOINT + "/json/version")).json();
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  ws.addEventListener("message", e => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) {
      const { resolve, reject } = waiting.get(m.id);
      waiting.delete(m.id);
      m.error ? reject(new Error(m.error.message)) : resolve(m.result);
    }
  });
  board = await startBoard({ extra: ["magic-box.js"], prepare: ({ app }) => {
    const file = path.join(app, "card-report.js");
    const source = fs.readFileSync(file, "utf8");
    assert.equal(source.split(PERIOD[0]).length, 2, "the trail's period moved; the shortening did not apply");
    fs.writeFileSync(file, source.replace(PERIOD[0], PERIOD[1]));
  } });
  const made = await (await fetch(board.origin + "/create?project=facilitator", { method: "POST", body: "Typing card" })).json();
  card = made.id;
  await fetch(board.origin + `/reply?box=${card}`, { method: "POST", body: "A reply to read." });
  const boxed = await fetch(board.origin + `/magic?box=${card}&kind=html`, { method: "POST", body: BOX_PAGE });
  assert.equal(boxed.status, 200, "the box page was not made");
});
after(async () => {
  if (made) {
    // only the tab made here, and never the window's last tab
    const { targetInfos }: import("devtools-protocol").Protocol.Target.GetTargetsResponse = await send("Target.getTargets");
    if (targetInfos.some(t => t.type === "page" && t.targetId !== made))
      await send("Target.closeTarget", { targetId: made }).catch(() => {});
  }
  if (ws) ws.close();
  if (board) await board.stop();
});

function clientLines() {
  const out: { line: string; record: TrailTestRecord }[] = [];
  let names: string[] = [];
  try { names = fs.readdirSync(board.logs).filter(n => n.startsWith("client-")).sort(); } catch { return out; }
  for (const name of names)
    for (const line of fs.readFileSync(path.join(board.logs, name), "utf8").split("\n"))
      if (line.trim()) out.push({ line, record: JSON.parse(line) });
  return out;
}
const trails = () => clientLines().filter(r => r.record.kind === "inputtrail");
// every entry of every trail line, each at its own time on the phone's clock
const entries = () => trails().flatMap(({ record }) => record.events.map(e => ({ ...e, time: record.start + e.at })))
  .sort((a, b) => a.time - b.time);
async function until(fn: () => Promise<any>, what: string, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn().catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error("waited for " + what);
    await settle(100);
  }
}

test("a phone page in developer mode writes where its keys went into the board's client log, never a letter", { skip }, async () => {
  const { targetId } = await send("Target.createTarget", { url: "about:blank", background: true, newWindow: false });
  made = targetId;
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (method: string, params?: object) => send(method, params, sessionId);
  const evaluate: (expression: string) => Promise<any> = async expression => {
    const r = await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const metrics: (height: number) => Promise<any> = height => s("Emulation.setDeviceMetricsOverride", { width: 390, height, deviceScaleFactor: 2, mobile: true });
  const tap = async (x: number, y: number) => {
    await s("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await s("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await settle(250);
  };
  const tapOn: (expression: string) => Promise<void> = async expression => {
    const r = await evaluate(`(() => { const r = (${expression}).getBoundingClientRect(); return [r.left + Math.min(20, r.width / 2), r.top + Math.min(20, r.height / 2)]; })()`);
    await tap(r[0], r[1]);
  };
  // a key as a keyboard gives it: modifiers as the bits CDP takes (alt 1, ctrl 2, meta 4, shift 8)
  const KEYS: Record<string, number> = { ArrowLeft: 37, Backspace: 8, Escape: 27, Period: 190 };
  const press = async (key: string, modifiers = 0) => {
    const single = key.length === 1;
    const code = key === "." ? "Period" : single ? (/\d/.test(key) ? "Digit" + key : "Key" + key.toUpperCase()) : key;
    const vk = single ? (key === "." ? 190 : key.toUpperCase().charCodeAt(0)) : KEYS[key];
    const text = single && !(modifiers & 6) ? key : undefined;
    await s("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code, modifiers,
      windowsVirtualKeyCode: vk, ...(text ? { text, unmodifiedText: text } : {}) });
    await s("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers, windowsVirtualKeyCode: vk });
    await settle(60);
  };

  await s("Page.enable");
  await s("Runtime.enable");
  await s("Emulation.setUserAgentOverride", { userAgent: IPHONE, platform: "iPhone" });
  await metrics(844);
  await s("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await s("Emulation.setFocusEmulationEnabled", { enabled: true });
  await s("Page.addScriptToEvaluateOnNewDocument", { source: "localStorage.setItem('phoneDeveloperMode', 'on');" });
  await s("Page.navigate", { url: board.origin + "/m?box=" + card });
  await until(() => evaluate(`typeof lastState !== 'undefined' && !!lastState && !document.hidden && innerWidth === 390 &&
    !!document.querySelector('#box-${card}.sel') && !!window.inputTrail`), "the phone page on screen, reading the board");
  await settle(600);

  // typed in the reply box, then keys with modifiers held
  await tapOn(`els[selectedId].ta`);
  await until(() => evaluate("document.activeElement === els[selectedId].ta"), "the reply box focused");
  for (const ch of TYPED) await press(ch, ch === ch.toUpperCase() && /[A-Z]/.test(ch) ? 8 : 0);
  await press("Backspace");
  await press("ArrowLeft", 8);            // shift+left
  await press("a", 4);                    // command+A
  // a keyboard closing: the viewport short of the screen while the box is
  // focused, as the on-screen keyboard leaves it, then the box let go and the
  // keyboard gone a moment later
  await metrics(520);
  await until(() => evaluate("document.body.classList.contains('obstructed')"), "the keyboard's room taken");
  await evaluate("els[selectedId].ta.blur()");
  await settle(400);
  await metrics(844);
  await settle(3200);

  // the box page: control+shift+period brings it out, typed in, then put away
  await tapOn(`els[selectedId].ta`);
  await press(".", 2 | 8);
  await until(() => evaluate("!!document.querySelector('#mbface iframe') && tickets.classList.contains('boxface') && drawerOpen()"),
    "the box page out in the drawer");
  await settle(900);
  await tapOn(`[...document.querySelectorAll('#mbface iframe')].find(f => f.offsetWidth > 0)`);
  for (const ch of "ab1") await press(ch);
  await press("Backspace");
  await press("ArrowLeft", 2);            // control+left
  await settle(200);
  await tapOn(`document.querySelector('#mbface .mbclose')`);
  await settle(800);

  // the window's focus lost and back: a background tab drawn as not focused is hidden too
  await s("Emulation.setFocusEmulationEnabled", { enabled: false });
  await until(() => evaluate("document.hidden"), "the page put away");
  await s("Emulation.setFocusEmulationEnabled", { enabled: true });
  await until(() => evaluate("!document.hidden"), "the page back on screen");
  // the next periodic batch carries what came after the return
  await until(async () => entries().some(e => e.e === "app" && e.s === "shown"), "the return in the log", 15000);

  const lines = trails();
  const all = entries();
  console.log("input trail lines in the fixture's client log:\n" + lines.map(r => r.line).join("\n"));
  assert.ok(lines.length >= 2, "the trail went in one batch only");
  for (const { record } of lines) {
    assert.equal(record.page, "phone"); assert.equal(record.client, "phone"); assert.equal(record.v, 1);
    assert.ok(["period", "hidden", "pagehide"].includes(record.reason));
    assert.match(record.started, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  }
  assert.ok(lines.some(r => r.record.reason === "hidden"), "nothing went when the app was put away");
  assert.ok(lines.some(r => r.record.reason === "period"), "nothing went while on screen");

  // the reply box: letters run together as one entry, the digit, the capital
  // with shift, backspace, shift+left and command+A
  const reply = all.filter(e => e.e === "key" && e.to === "reply");
  const has = (list: any[], k: string, m: string) => list.some(e => e.k === k && (e.m || "") === m);
  assert.ok(has(reply, "letter", "shift"), "the capital letter with shift");
  // the four plain letters, run together into entries with a count (another
  // entry between, the row changing, starts a new run)
  const plain = reply.filter(e => e.k === "letter" && !e.m);
  assert.equal(plain.reduce((sum, e) => sum + (e.n || 1), 0), 4, "the plain letters typed");
  assert.ok(plain.some(e => e.n! >= 2 && e.ms! >= 0), "letters in a row are not one entry");
  assert.ok(has(reply, "digit", ""), "the digit");
  assert.ok(has(reply, "backspace", ""), "backspace");
  assert.ok(has(reply, "arrow", "shift"), "shift+left");
  assert.ok(has(reply, "letter", "meta"), "command+A");
  assert.ok(has(reply, "other", "ctrl+shift"), "control+shift+period");
  assert.ok(all.some(e => e.e === "focus" && e.to === "reply"), "the reply box taking the keys");
  assert.ok(all.some(e => e.e === "blur" && e.from === "reply"), "the reply box letting them go");
  // the bottom row hid from the finger on the typing row, was held for the
  // field and the keyboard and the close's settle, and came back
  const row = all.filter(e => e.e === "row");
  assert.ok(row.some(e => e.s === "hide" && e.why === "touch"), "the row hiding for the finger");
  for (const why of ["field", "keyboard", "settle"])
    assert.ok(row.some(e => e.s === "held" && e.why!.split("+").includes(why)), "the row held for the " + why);
  assert.ok(row.some(e => e.s === "show"), "the row coming back");
  // the keyboard's height after the close, ending at nothing
  const kb = all.find(e => e.e === "kb");
  assert.ok(kb, "no keyboard reading after the close");
  assert.ok(kb.h![0][1] > 200, `the keyboard read ${kb.h![0][1]} px at its close`);
  assert.equal(kb.h!.at(-1)![1], 0, "the keyboard still read as up at the end");
  assert.ok(kb.h!.at(-1)![0] >= 3000, "the readings stopped before 3 s");
  // the box page: its keys went to the frame, each by its kind
  const frame = all.filter(e => e.e === "key" && e.to === "frame");
  assert.ok(frame.some(e => e.k === "letter" && e.n === 2), "the two letters in the box page");
  assert.ok(has(frame, "digit", "") && has(frame, "backspace", "") && has(frame, "arrow", "ctrl"),
    "the digit, backspace and control+left in the box page");
  assert.ok(all.some(e => e.e === "focus" && e.to === "frame"), "the keys moving to the box page");
  // the window's focus and the app put away and back
  for (const state of ["blur", "hidden", "shown", "focus"])
    assert.ok(all.some(e => e.e === "app" && e.s === state), "no app " + state);

  // no letter typed anywhere, and nothing but the fixed words
  const raw = lines.map(r => r.line).join("\n");
  assert.ok(!/Quiet|"(key|code|text|value)":/.test(raw), "something typed reached the log");
  const words = new Set(["letter", "digit", "enter", "backspace", "arrow", "escape", "other", "reply", "field", "frame",
    "body", "none", "key", "focus", "blur", "app", "kb", "row", "hide", "show", "held", "hidden", "shown"]);
  for (const e of all) for (const [name, value] of Object.entries(e)) {
    if (typeof value !== "string") continue;
    for (const part of value.split("+"))
      assert.ok(words.has(part) || ["ctrl", "alt", "shift", "meta", "keyboard", "settle", "touch"].includes(part),
        `${name}: ${value}`);
  }
  // nothing on the page threw
  assert.deepEqual(clientLines().filter(r => r.record.kind === "error" || r.record.kind === "rejection").map(r => r.line), []);
});
