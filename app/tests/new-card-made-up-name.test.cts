// A new card whose naming is walked away from shows its made-up name at once, on a slow
// network too.
//
// The phone's name box lets go (a tap on the typing box, or the phone itself dropping the
// keyboard a second after the plus) before a slow board has answered the card being made.
// The made-up name used to be the board's alone: the page asked for it only once the card
// was made, with a second request, and saw it only in the reading after that, so the card
// stood nameless for seconds (one made at 8:01:40 PM, named on the board at 8:01:44,
// on the phone by 8:01:49). Now the page picks the name (madeUpName, card-logic.js) and
// shows it the moment the box lets go:
//   - on a card the board has not made yet the name is kept with the stand-in (standGate),
//     and goes up once the card is made, as the board's own to give (pick=, no words);
//   - a reading taken before the board had the name brings the card still nameless, and
//     the name stays (holdNamesPass); the board's own title ends the hold;
//   - the board keeps the name the page asked for while no card wears it, and otherwise
//     gives another, as before; a card that already has a title is not renamed;
//   - the page's list of names is the board's, name for name.
// card-logic.js runs whole in a vm with the network as a double, and the board is a copy
// on a free pair of ports in a throwaway folder. No browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const read: (name: string) => string = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const LOGIC = read("card-logic.js");
const SERVER = read("server.py");
const STAND = "p~op1";

function boardNames() {
  const tuple = /\nFAIRY_NAMES = \(([\s\S]*?)\n\)/.exec(SERVER);
  assert.ok(tuple, "server.py FAIRY_NAMES");
  return [...tuple![1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
}

// one new card on a page, its name box open, with card-logic.js whole and the network a double.
// the card is a stand-in the board has not made yet, as on a slow network
function page() {
  const sent: { url: string; body?: string }[] = [];
  const named: string[] = [];
  const store = new Map<string, string>();
  let active: object | null = null;
  const title = {
    textContent: "", isContentEditable: false, onblur: null as null | (() => void),
    onkeydown: null as null | ((e: object) => void), oninput: null as null | (() => void),
    setAttribute(n: string) { if (n === "contenteditable") this.isContentEditable = true; },
    removeAttribute(n: string) { if (n === "contenteditable") this.isContentEditable = false; },
    focus() { active = this; },
  };
  const sandbox: Record<string, unknown> = {
    Date, Math, Response, setTimeout, clearTimeout,
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k) },
    document: { get activeElement() { return active; }, hasFocus: () => true, createRange: () => ({ selectNodeContents() {} }),
      addEventListener() {} },
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
    fetch: (url: string, init?: { body?: string }) => { sent.push({ url, body: init?.body }); return Promise.resolve(new Response("{}")); },
    poll() {},
    els: { [STAND]: { titleEl: title, ta: { focus() {} } } },
    // what the page holds: another card wearing one of the names, and the stand-in
    lastState: { boxes: [{ id: "m1", title: "Acorn Imp Heist" }, { id: STAND, title: "" }] },
  };
  sandbox["window"] = sandbox;   // the stand-ins' gate wraps window.fetch, which is fetch
  const ctx = vm.createContext(sandbox);
  vm.runInContext(LOGIC, ctx, { filename: "card-logic.js" });
  // the pages' own hook (standNamed in m.html, its twin in index.html): a stand-in record already
  // wearing the name is left as it is and its ticket is not drawn again
  vm.runInContext(`standHooks.named = (stand, name) => {
    const rec = lastState.boxes.find(b => b.id === stand);
    if (!rec || rec.title === name) return;
    rec.title = name;
    named.push(stand + ' ' + name);
  };`, Object.assign(ctx, { named }));
  const run = <T,>(code: string): T => vm.runInContext(code, ctx);
  return { ctx, run, sent, named, title, store,
    // the name box opens on the new card, and lets go with nothing typed in it
    walkAway() { run<(id: string) => void>("editTitle")(STAND); title.onblur!(); },
  };
}

test("a naming walked away from shows a made-up name at once, while the card is still on its way", async () => {
  const p = page();
  p.walkAway();
  const shown = p.title.textContent;
  assert.ok(boardNames().includes(shown), `the card shows a made-up name the moment its box lets go, not "${shown}"`);
  assert.notEqual(shown, "Acorn Imp Heist", "a name another card wears is not given");
  assert.equal(p.title.isContentEditable, false);
  await Promise.resolve();
  assert.deepEqual(p.sent, [], "nothing went to the board for a card it has not made");
  assert.deepEqual(p.named, [STAND + " " + shown], "the card's ticket shows the name too");
  // once the board has made it, the name is asked of the board as its own to give: no words
  p.run(`standLanded(${JSON.stringify(STAND)}, "m9")`);
  assert.deepEqual(p.sent, [{ url: "/title?box=m9&pick=" + encodeURIComponent(shown), body: undefined }]);
});

test("a reading taken before the board had the name does not take it off the card; the board's title ends the hold", () => {
  const p = page();
  p.walkAway();
  const shown = p.title.textContent;
  assert.ok(boardNames().includes(shown), `not "${shown}"`);
  p.run(`standLanded(${JSON.stringify(STAND)}, "m9")`);
  const early = { boxes: [{ id: "m1", title: "Acorn Imp Heist" }, { id: "m9", title: "" }] };
  p.run<(s: object) => object>("holdFlags")(early);
  assert.equal(early.boxes[1].title, shown, "the card read still nameless keeps the name the page shows");
  // the reading held drawn again (flagRepaint, after a tap on any card) wears the name the page wrote
  // into it, which is no word of the board's: the hold stays for the next reading
  p.run<(s: object) => object>("holdFlags")(early);
  const again = { boxes: [{ id: "m1", title: "Acorn Imp Heist" }, { id: "m9", title: "" }] };
  p.run<(s: object) => object>("holdFlags")(again);
  assert.equal(again.boxes[1].title, shown, "a redraw of the reading held ended the hold");
  const named = { boxes: [{ id: "m1", title: "Acorn Imp Heist" }, { id: "m9", title: "Willow Wisp Detour" }] };
  p.run<(s: object) => object>("holdFlags")(named);
  assert.equal(named.boxes[1].title, "Willow Wisp Detour", "the board's own title is the card's");
  const later = { boxes: [{ id: "m1", title: "Acorn Imp Heist" }, { id: "m9", title: "" }] };
  p.run<(s: object) => object>("holdFlags")(later);
  assert.equal(later.boxes[1].title, "", "the hold ended with the board's title");
});

test("a name typed after a made-up one is the card's, and goes up as the words", async () => {
  const p = page();
  p.walkAway();
  p.run<(id: string, o: object) => void>("editTitle")(STAND, { fromClick: true });
  p.title.textContent = "Plan the trip";
  p.title.onblur!();
  p.run(`standLanded(${JSON.stringify(STAND)}, "m9")`);
  assert.deepEqual(p.sent, [{ url: "/title?box=m9", body: "Plan the trip" }]);
  const early = { boxes: [{ id: "m9", title: "" }] };
  p.run<(s: object) => object>("holdFlags")(early);
  assert.equal(early.boxes[0].title, "", "no made-up name is held over a typed one");
});

test("a page loaded again before the card was made still holds the made-up name kept with the stand-in", () => {
  const p = page();
  p.walkAway();
  const shown = p.title.textContent;
  p.run("madeUpShown.clear()");   // what a reload forgets: the stand-in's kept name stays (standKeep)
  p.run(`standLanded(${JSON.stringify(STAND)}, "m9")`);
  assert.deepEqual(p.sent, [{ url: "/title?box=m9&pick=" + encodeURIComponent(shown), body: undefined }]);
  const early = { boxes: [{ id: "m9", title: "" }] };
  p.run<(s: object) => object>("holdFlags")(early);
  assert.equal(early.boxes[0].title, shown, "the card read still nameless keeps the name kept with its stand-in");
});

test("a stand-in dropped before it was made lets its made-up name go", () => {
  const p = page();
  p.walkAway();
  const shown = p.title.textContent;
  assert.equal(p.run("madeUpShown.size"), 1);
  p.run(`standForget(${JSON.stringify(STAND)})`);   // what the pages' drop does (dropCreate, macDropCreate)
  p.run<(s: object) => object>("holdFlags")({ boxes: [{ id: "m1", title: "Acorn Imp Heist" }] });
  assert.equal(p.run("madeUpShown.size"), 0, `"${shown}" is still kept from the next made-up name`);
});

test("the page's made-up names are the board's, name for name", () => {
  const list = /\nconst MADE_UP_NAMES = \[([\s\S]*?)\n\];/.exec(LOGIC);
  assert.ok(list, "card-logic.js MADE_UP_NAMES");
  assert.deepEqual([...list![1].matchAll(/"([^"]+)"/g)].map(m => m[1]), boardNames());
});

// ---- the board ---------------------------------------------------------------------------------
let board: BoardFixture;
before(async () => { board = await startBoard(); });
after(async () => { if (board) await board.stop(); });

async function made() {
  const r = await board.call("POST", "/create?project=facilitator&op=" + crypto.randomUUID(), "");
  assert.equal(r.status, 200, r.text);
  return JSON.parse(r.text).id as string;
}
async function title(id: string) {
  const state: { boxes: { id: string; title: string }[] } = JSON.parse((await board.call("GET", "/state")).text);
  return state.boxes.find(b => b.id === id)!.title;
}

test("the board keeps the made-up name the page asked for while no card wears it, and gives another otherwise", async () => {
  const names = boardNames();
  const a = await made();
  let r = await board.call("POST", `/title?box=${a}&pick=` + encodeURIComponent("Bramble Elf Sonata"));
  assert.equal(r.status, 200, r.text);
  assert.equal(JSON.parse(r.text).title, "Bramble Elf Sonata");
  assert.equal(await title(a), "Bramble Elf Sonata");
  // worn by a card already: another free one
  const b = await made();
  r = await board.call("POST", `/title?box=${b}&pick=` + encodeURIComponent("Bramble Elf Sonata"));
  assert.equal(r.status, 200, r.text);
  const other = await title(b);
  assert.ok(names.includes(other) && other !== "Bramble Elf Sonata", other);
  // a pick that is no made-up name is never a title
  const c = await made();
  r = await board.call("POST", `/title?box=${c}&pick=` + encodeURIComponent("Anything at all"));
  assert.equal(r.status, 200, r.text);
  assert.ok(names.includes(await title(c)));
  // and a card that has a title keeps it, as a naming walked away from always left it
  r = await board.call("POST", `/title?box=${a}&pick=` + encodeURIComponent("Acorn Imp Heist"));
  assert.equal(r.status, 400, r.text);
  assert.equal(await title(a), "Bramble Elf Sonata");
});
