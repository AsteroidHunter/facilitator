// The Mac board page's hands on the downloaded app's "Update ready" pop-up (index.html, the
// update section, from app/ts/pages/board/5-board.ts): what it hands updateView so the box
// comes up only when the person has pressed no key and is not talking to speech to text for a
// few seconds (keys typed in the app's terminal and in an agent's page in the magic box among
// them), never over the restart cover, another pop-up or the phone view, and with the app's Restart now
// only inside the Facilitator app; and that the restart cover stays back while the box is up
// and a crash notice waits for it. The page's blocks run in a vm with fakes and a clock of the
// test's own; no browser, no server, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

function between(text: string, from: string, to: string){
  const a = text.indexOf(from), b = text.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `no block from ${from}`);
  return text.slice(a, b);
}
const HANDS = between(BOARD, "// the person's hands, for the downloaded app's ready box", "function updateWatch(state){");
const COVER = between(BOARD, "const restart = restartCover({", "let pollFails = 0;");

interface Captured { hands(): number; covered(): boolean; restart?: () => Promise<string | null> | null }

// the block as the page runs it: updateView captured for the options it is given, the restart
// cover a fake that says whether it is up and whether a reply box listens
function page({ app = true, covers = false, listening = false, veils = 0, asked = "kept", phone = false } = {}){
  const keys: ((e: object) => void)[] = [];
  const terminalKeys: ((e: object) => void)[] = [];
  let now = 1_000_000;
  const invoked: string[] = [];
  const state = { covers, listening, veils, mode: "shut", phone };
  const macPhoneHost = { active: () => state.phone };
  const document = {
    body: {},
    addEventListener(type: string, fn: (e: object) => void, capture?: boolean){
      if (type === "keydown" && capture === true) keys.push(fn);
      if (type === "facilitator-terminal-key") terminalKeys.push(fn);
    },
    querySelector(selector: string){ return state.veils && selector.includes(".qn-veil.open:not(.up-veil)") ? {} : null; },
  };
  let opts: Captured | null = null;
  const ctx = vm.createContext({
    document, Date: { now: () => now },
    window: app ? { macPhoneHost, facilitatorApp: { restartForUpdate: async () => { invoked.push("restart"); return asked; } } }
                : { macPhoneHost },
    restart: { root: { classList: { contains: (c: string) => c === "on" && state.covers } }, listening: () => state.listening,
               reloading: () => false, listens(){}, recheck(){}, retry(){} },
    updateView(_host: unknown, given: Captured){ opts = given; return { mode: () => state.mode, see(){} }; },
    fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }),
    AbortSignal: { timeout: () => undefined },
    location: { reload(){} },
    onboard: { frame: null },
  });
  vm.runInContext(HANDS + "\nfunction updateWatch(){}", ctx, { filename: "index.html" });
  return { opts: opts as unknown as Captured, state, invoked, ctx,
           key: () => { for (const fn of keys) fn({}); },
           terminalKey: () => { for (const fn of terminalKeys) fn({}); }, advance: (ms: number) => { now += ms; } };
}

test("the box waits 5 seconds after the last key, and while speech to text listens, and for 5 seconds after", () => {
  const p = page();
  assert.ok(p.opts.hands() >= 5000, "a page nobody has typed on is not still");
  p.key();
  assert.equal(p.opts.hands(), 0);
  p.advance(4999);
  assert.equal(p.opts.hands(), 4999);
  p.advance(1);
  assert.equal(p.opts.hands(), 5000);
  // a hold that talks into a reply box: still as long as it listens, whatever the clock says
  p.advance(60000);
  p.state.listening = true;
  assert.equal(p.opts.hands(), 0, "speech to text counted as still hands");
  p.advance(30000);
  assert.equal(p.opts.hands(), 0);
  // and the moment it lets go it counts as a key pressed then
  p.state.listening = false;
  p.ctx.handsNote(false);
  assert.equal(p.opts.hands(), 0);
  p.advance(5000);
  assert.equal(p.opts.hands(), 5000);
});

test("a key pressed in the app's terminal, which the page cannot see, counts as a key pressed: the app tells the page", () => {
  const p = page();
  assert.ok(p.opts.hands() >= 5000);
  p.terminalKey();
  assert.equal(p.opts.hands(), 0, "typing in the terminal did not keep the box away");
  p.advance(5000);
  assert.equal(p.opts.hands(), 5000);
});

test("the box is covered by the restart cover and by any other pop-up of the page, not by its own veil", () => {
  const p = page();
  assert.equal(p.opts.covered(), false);
  p.state.covers = true;
  assert.equal(p.opts.covered(), true, "the restart cover is up");
  p.state.covers = false;
  p.state.veils = 1;
  assert.equal(p.opts.covered(), true, "another pop-up is up");
  assert.match(HANDS, /\.qn-veil\.open:not\(\.up-veil\)/, "the update's own veil counted as another pop-up");
});

test("the box waits while the phone view holds the window, whose keys and pop-ups are its own page's", () => {
  const p = page({ phone: true });
  assert.equal(p.opts.covered(), true, "the box came up behind the phone view, where it cannot be used");
  p.state.phone = false;
  assert.equal(p.opts.covered(), false);
});

test("a key typed in an agent's page in the magic box, which the page cannot see, counts as a key pressed", () => {
  const p = page();
  assert.ok(p.opts.hands() >= 5000);
  assert.equal(typeof p.ctx.handsKeyed, "function", "nothing takes a key the page hears of from elsewhere");
  p.ctx.handsKeyed();
  assert.equal(p.opts.hands(), 0, "typing in the magic box did not keep the box away");
  p.advance(5000);
  assert.equal(p.opts.hands(), 5000);
  // the box's page says each key it is typed (magic-box.js, PAGE_SCROLL), and the board's hook passes the
  // ones pressed down on, never a key let go of or a page losing the focus
  assert.match(BOARD, /key: ev => \{ if \(ev\.type === "keydown"\) handsKeyed\(\); magicPageKey\(ev\); \}/,
    "the magic box's keys are not counted as the person's hands");
});

test("Restart now is the app's alone: inside the Facilitator app it asks the app, in a browser there is none", async () => {
  const inApp = page();
  assert.equal(typeof inApp.opts.restart, "function");
  assert.equal(await inApp.opts.restart!(), "kept");
  assert.deepEqual(inApp.invoked, ["restart"]);
  const browser = page({ app: false });
  assert.equal(browser.opts.restart, undefined, "a browser tab was given a restart it cannot make");
});

test("the restart cover stays back while the ready box is up, and a crash notice waits for it", () => {
  assert.match(BOARD, /back: \(\) => updates\.mode\(\) === "work" \|\| updates\.mode\(\) === "told" \|\| updates\.mode\(\) === "note"/,
    "the cover can come up over the ready box");
  assert.equal((BOARD.match(/crashNotices\([^)]*updates\.mode\(\) === "note"\)/g) || []).length, 2,
    "a crash notice can come up over the ready box");
});
