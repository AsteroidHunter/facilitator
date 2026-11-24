// The phone's reply history is asked for before the arrows are pressed.
//
// A press on a card's history arrows (or control shift up) steps through the
// list the page holds for that card (histStep in card-logic.js). The phone
// page used to ask the board for that list only when the board had not sent
// the card's count of older replies, and the board always sends it, so the
// first press on a card, and the first press after every new reply on it,
// waited on a fresh GET /history over the phone's own link before anything
// changed on screen. The page now asks for the selected card's list as soon
// as the card is selected or its replies change, the way the desktop does, so
// the press draws from the list it already holds.
//
// m.html's own syncPhoneHistory and card-logic.js's own histList and histStep
// run here in a vm over a stand-in card; the board's answers are held until a
// test lets them go. No browser and no board. Every card and reply is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PHONE = readFileSync(process.env.PHONE_HISTORY_SOURCE || path.join(ROOT, "m.html"), "utf8");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");

function between(source: string, start: string, end: string) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `source block ${start}`);
  return source.slice(a, b);
}
const block = (source: string, start: string) => between(source, start, "\n}\n") + "\n}\n";
const line = (source: string, start: string) => between(source, start, "\n") + "\n";

type Asked = { url: string; answer(replies: string[] | null): Promise<void> };

// a card as the phone builds it, down to what the stepper writes on
function card() {
  const marks = new Set<string>();
  return {
    box: { classList: { toggle(name: string, on: boolean) { if (on) marks.add(name); else marks.delete(name); },
                        add(name: string) { marks.add(name); }, remove(name: string) { marks.delete(name); },
                        contains: (name: string) => marks.has(name) } },
    reply: { innerHTML: "", dataset: {} as Record<string, string> },
    histPos: { textContent: "" }, histUp: { disabled: false }, histDown: { disabled: true },
    historyVersion: undefined as number | undefined, historyRequest: null as unknown, historyCount: null as number | null,
  };
}

function page() {
  const asked: Asked[] = [];
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const ctx: any = vm.createContext({
    console,
    // GET /history, answered only when a test says so: replies, or null for a
    // board that could not answer
    fetch(url: string) {
      return new Promise(resolve => {
        asked.push({ url, async answer(replies) {
          resolve(replies ? { ok: true, status: 200, json: async () => ({ replies }) }
                          : { ok: false, status: 503, json: async () => ({}) });
          await settle();
        } });
      });
    },
    // the rest of a step: the page's drawing, which this does not judge
    fmt: (text: string) => text, histRefs: () => [], refsKey: () => "", stateBoxOf: () => null,
    scrollCardTop() {}, syncAnswered() {}, histAnswered: () => null,
    stepsOf: () => null, stepsRow() {},
    histExit(id: string) { ctx.probe.exits.push(id); },
  });
  vm.runInContext(
    `let selectedId = null;\nconst els = {};\n` +
    line(LOGIC, "const histCache") + line(LOGIC, "let hist = null") + line(LOGIC, "const HIST_UNKNOWN") +
    block(LOGIC, "function histList(") + block(LOGIC, "async function histStep(") +
    block(LOGIC, "function histDraw(") +
    block(PHONE, "function syncPhoneHistory(") +
    `globalThis.probe = { els, histCache, syncPhoneHistory, histStep, exits: [],\n` +
    `  get selectedId(){ return selectedId; }, set selectedId(id){ selectedId = id; } };\n`, ctx);
  return { probe: ctx.probe, asked, settle };
}

const history = (asked: Asked[]) => asked.filter(a => a.url.startsWith("/history?")).map(a => a.url);

test("the selected card's older replies are asked for before any press, and a press draws at once", async () => {
  const { probe, asked, settle } = page();
  const el = card();
  probe.els.m7 = el;
  probe.selectedId = "m7";
  // the board's reading: three replies, two of them older pages
  probe.syncPhoneHistory({ id: "m7", replies: 3, olderReplies: 2 });
  assert.deepEqual(history(asked), ["/history?box=m7"],
    "the selected card's history was not asked for until it was pressed");
  assert.equal(el.box.classList.contains("hashist"), true);
  await asked[0].answer(["First invented reply", "Second invented reply"]);

  // a poll that changes nothing asks nothing more
  probe.syncPhoneHistory({ id: "m7", replies: 3, olderReplies: 2 });
  assert.equal(history(asked).length, 1);

  // the press: drawn from the list already held, with no request of its own
  let drawn = false;
  const press = probe.histStep("m7", 1).then(() => { drawn = true; });
  await settle();
  assert.equal(drawn, true, "the press waited");
  await press;
  assert.equal(history(asked).length, 1, "the press asked the board again");
  assert.equal(el.reply.innerHTML, "Second invented reply");
  assert.equal(el.histPos.textContent, "2 of 3");
  await probe.histStep("m7", 1);
  assert.equal(el.reply.innerHTML, "First invented reply");
  assert.equal(el.histPos.textContent, "1 of 3");
  assert.equal(history(asked).length, 1);
});

test("a new reply on the selected card is asked for again at once, not at the next press", async () => {
  const { probe, asked } = page();
  const el = card();
  probe.els.m7 = el;
  probe.selectedId = "m7";
  probe.syncPhoneHistory({ id: "m7", replies: 2, olderReplies: 1 });
  assert.equal(history(asked).length, 1, "the selected card's history was not asked for until it was pressed");
  await asked[0].answer(["First invented reply"]);
  probe.syncPhoneHistory({ id: "m7", replies: 3, olderReplies: 2 });
  assert.deepEqual(history(asked), ["/history?box=m7", "/history?box=m7"]);
  await asked[1].answer(["First invented reply", "Second invented reply"]);
  await probe.histStep("m7", 1);
  assert.equal(el.reply.innerHTML, "Second invented reply");
  assert.equal(history(asked).length, 2);
});

test("only the selected card with older replies is asked for, and the board's count keeps the marks", async () => {
  const { probe, asked } = page();
  const shown = card(), other = card(), single = card();
  Object.assign(probe.els, { m7: shown, m8: other, m9: single });
  probe.selectedId = "m7";
  probe.syncPhoneHistory({ id: "m8", replies: 4, olderReplies: 3 });
  assert.equal(history(asked).length, 0, "a card not on show was asked for");
  assert.equal(other.box.classList.contains("hashist"), true);
  probe.selectedId = "m9";
  probe.syncPhoneHistory({ id: "m9", replies: 1, olderReplies: 0 });
  assert.equal(history(asked).length, 0, "a card with no older reply was asked for");
  assert.equal(single.box.classList.contains("hashist"), false);

  // a board that could not answer: the marks stay as the board's count drew
  // them, and the next reading asks again
  probe.selectedId = "m7";
  probe.syncPhoneHistory({ id: "m7", replies: 2, olderReplies: 1 });
  assert.equal(history(asked).length, 1, "the selected card's history was not asked for until it was pressed");
  await asked[0].answer(null);
  assert.equal(shown.box.classList.contains("hashist"), true);
  assert.equal(shown.historyCount, 1);
  probe.syncPhoneHistory({ id: "m7", replies: 2, olderReplies: 1 });
  assert.equal(history(asked).length, 2, "a failed request was not asked again");
  await asked[1].answer(["First invented reply"]);
  assert.equal(shown.historyCount, 1);
  probe.syncPhoneHistory({ id: "m7", replies: 2, olderReplies: 1 });
  assert.equal(history(asked).length, 2);
});

test("a board that sends no count is still counted from the list it answers", async () => {
  const { probe, asked } = page();
  const el = card();
  probe.els.m7 = el;
  probe.selectedId = "m7";
  probe.syncPhoneHistory({ id: "m7", replies: 2 });
  assert.equal(history(asked).length, 1);
  assert.equal(el.box.classList.contains("hashist"), false);
  await asked[0].answer(["First invented reply"]);
  assert.equal(el.historyCount, 1);
  assert.equal(el.box.classList.contains("hashist"), true);
  probe.syncPhoneHistory({ id: "m7", replies: 2 });
  assert.equal(history(asked).length, 1);
});
