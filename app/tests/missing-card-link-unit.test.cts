// A press on a title no card has yet, without a browser: card-logic.js's window handler
// (installCardLinks) and cardLinkMake run against a small fake window and a fake board. The press
// is a link: a click or tap on the faint title (.cardwait) asks the board for the card with exactly
// that title in the project of the card the press was on (POST /create, once=1, from=), and opens
// the card the board answers; two presses on the one title are one request; a press while the
// board does not answer, or turns the title down, makes nothing and says so.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const noop = () => {};
const sandbox: Record<string, any> = {
  document: { createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } }),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: {} },
  setInterval: noop, setTimeout: (fn: () => void) => { fn(); return 0; }, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {}, AbortSignal,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, "..", "card-logic.js"), "utf8"), sandbox);

interface Asked { url: string; body: string; method: string }
interface Said { ok: boolean; status: number; json: () => Promise<unknown> }
// the page: a window with the handler on it, a faint title on a card (id m7, in project "facilitator"), a fake board
function page(options: { answer?: (asked: Asked) => Promise<Said>; opens?: (id: string, tries: number) => boolean; holder?: boolean; project?: string | null } = {}) {
  const heard: Record<string, ((e: any) => void)[]> = {};
  const win = { addEventListener: (type: string, fn: (e: any) => void) => { (heard[type] ||= []).push(fn); },
    getSelection: () => ({ isCollapsed: true, anchorNode: "words" }) };
  const holder = options.holder === false ? null : { id: "box-m7" };
  const wait = { dataset: { wait: "Later card" }, classList: { contains: (name: string) => name === "cardwait" },
    contains: () => false, closest: (sel: string) => sel === "article.box" ? holder : null };
  const target = { closest: (sel: string) => sel.includes(".cardwait") ? wait : null };
  const asked: Asked[] = [], opened: string[] = [], said: string[] = [], told: string[] = [];
  let reads = 0, tries = 0;
  sandbox.__fetch = (url: string, init: { body: string; method: string }) => {
    const ask = { url, body: init.body, method: init.method };
    asked.push(ask);
    return (options.answer || (async () => ({ ok: true, status: 200, json: async () => ({ ok: true, id: "m99" }) })))(ask);
  };
  sandbox.__open = (id: string) => { opened.push(id); return options.opens ? options.opens(id, ++tries) : true; };
  sandbox.__read = () => { reads++; return Promise.resolve(); };
  sandbox.__notice = (words: string) => { said.push(words); };
  sandbox.__told = (id: string) => { told.push(id); };
  sandbox.__box = options.project === null ? null : { id: "m7", project: options.project || "facilitator" };
  vm.runInContext(`cardLinkOpen = globalThis.__open; cardLinkReadNow = globalThis.__read; cardLinkPressed = globalThis.__told;
    showNotice = globalThis.__notice; fetch = globalThis.__fetch; cardTrailNow = () => "m7";
    lastState = { boxes: globalThis.__box ? [globalThis.__box] : [] }; cardsWritten = (typeof cardsWritten === "number" ? cardsWritten : 0) + 1;`, sandbox);
  sandbox.installCardLinks(win);
  const fire = (e: Record<string, unknown>) => {
    const event: any = { type: "click", button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target, timeStamp: 100,
      pointerType: "mouse", preventDefault() { event.prevented = true; }, stopImmediatePropagation() { event.stopped = true; }, ...e };
    for (const fn of heard[event.type] || []) fn(event);
    return event;
  };
  const later = () => new Promise<void>(done => setImmediate(done));
  return { fire, asked, opened, said, told, reads: () => reads, later };
}
const settle = async (p: ReturnType<typeof page>) => { for (let i = 0; i < 20; i++) await p.later(); };

test("a click or a tap on a faint title asks the board for that card in the card's project, then opens it", async () => {
  for (const pointerType of ["mouse", "touch", ""]) {
    const p = page();
    const click = p.fire({ pointerType });
    assert.ok(click.prevented && click.stopped, "the press is the link's, and no other handler takes it");
    await settle(p);
    assert.deepEqual(p.asked, [{ url: "/create?project=facilitator&once=1&from=m7&src=missing-link", body: "Later card", method: "POST" }], pointerType);
    assert.deepEqual(p.opened, ["m99"], "the card the board answered is opened");
    assert.deepEqual(p.said, [], "nothing is said when it went well");
    assert.deepEqual(p.told, [], "a title no card has is no card's press: the log is told nothing");
  }
});

test("the project is the one of the card the press was on, and a title is sent as itself", async () => {
  const p = page({ project: "pastureland" });
  p.fire({});
  await settle(p);
  assert.equal(p.asked[0].url, "/create?project=pastureland&once=1&from=m7&src=missing-link");
  // a title with marks that need care in an address travels as the body, not in the address
  sandbox.__title = "Plan & more: 100% [done] ✓";
  const odd = page();
  vm.runInContext(`cardLinkMake({ dataset: { wait: globalThis.__title }, closest: () => ({ id: "box-m7" }) })`, sandbox);
  await settle(odd);
  assert.equal(odd.asked[0].body, "Plan & more: 100% [done] ✓");
  assert.ok(!odd.asked[0].url.includes("Plan"));
});

test("two presses on the one title, one after the other, are one request", async () => {
  let release: (said: Said) => void = () => {};
  const p = page({ answer: () => new Promise<Said>(done => { release = done; }) });
  p.fire({});
  p.fire({});
  p.fire({});
  assert.equal(p.asked.length, 1, "a press while the first is out is the first's");
  release({ ok: true, status: 200, json: async () => ({ ok: true, id: "m99" }) });
  await settle(p);
  assert.deepEqual(p.opened, ["m99"]);
  // once it is done, a press is a press again
  p.fire({});
  assert.equal(p.asked.length, 2);
  release({ ok: true, status: 200, json: async () => ({ ok: true, id: "m99" }) });
  await settle(p);
});

test("the card is read for and opened when this page's reading has it, and not given up on at once", async () => {
  const p = page({ opens: (_id, tries) => tries >= 4 });
  p.fire({});
  await settle(p);
  assert.equal(p.opened.length, 4, "asked again after each reading");
  assert.ok(p.reads() >= 3, "the page reads the board between the tries");
  // a card that never opens is not asked for for ever
  const never = page({ opens: () => false });
  never.fire({});
  await settle(never);
  assert.equal(never.opened.length, 12);
});

test("a press while the board does not answer, or turns the title down, makes nothing and says so", async () => {
  const down = page({ answer: async () => { throw new TypeError("Failed to fetch"); } });
  down.fire({});
  await settle(down);
  assert.deepEqual(down.opened, []);
  assert.equal(down.said.length, 1);
  assert.match(down.said[0], /could not be made/);
  const refused = page({ answer: async () => ({ ok: false, status: 400, json: async () => ({ error: "a card cannot be made with that title" }) }) });
  refused.fire({});
  await settle(refused);
  assert.deepEqual(refused.opened, []);
  assert.equal(refused.said.length, 1);
  const lost = page({ answer: async () => ({ ok: true, status: 200, json: async () => ({ ok: false }) }) });
  lost.fire({});
  await settle(lost);
  assert.deepEqual(lost.opened, []);
  assert.equal(lost.said.length, 1);
  // and the title can be pressed again afterwards
  lost.fire({});
  assert.equal(lost.asked.length, 2);
  await settle(lost);
});

test("a press with a key held, a drag that picked the words and another button are not presses", async () => {
  for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) {
    const p = page();
    const click = p.fire({ [key]: true });
    await settle(p);
    assert.deepEqual(p.asked, [], key);
    assert.ok(!click.prevented, `${key}: left to the browser`);
  }
  const right = page();
  right.fire({ button: 2 });
  await settle(right);
  assert.deepEqual(right.asked, []);
  // a finger's tap with a key held by a paired keyboard is still a tap
  const tap = page();
  tap.fire({ pointerType: "touch", ctrlKey: true });
  await settle(tap);
  assert.equal(tap.asked.length, 1);
  await settle(tap);
});

test("a press the page cannot place on a card makes nothing", async () => {
  // the card the title stands on is not in the page's reading
  const unknown = page({ project: null });
  unknown.fire({});
  await settle(unknown);
  assert.deepEqual(unknown.asked, []);
  assert.deepEqual(unknown.said, []);
});
