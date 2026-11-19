// "Set up your phone": the round phone button at the right of the Mac board's bar (#phonebtn) and the Phone app row
// in Settings, General (#setphonerow), which both ask the Facilitator app to open its setup box with the phone's steps
// in it (facilitatorApp.phoneSetup, in the app's board preload, answered by the app for the board's own page alone).
// The button is a glass circle of the bar's own, drawn as the others are, in the bar's spacing; both stand only where
// the app's bridge has the call, so a browser tab, which has no setup box, shows neither. Run in a vm with a few fake
// elements; nothing here asks a real board or an app. The steps themselves are phone-setup-script.test.cts's, and the box's
// is the Mac app's own tests (desktop/electron/tests/unit/phone-setup.test.cts).
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const ONBOARDING = fs.readFileSync(path.join(ROOT, "onboarding.html"), "utf8");
const DESKTOP = path.resolve(ROOT, "..", "desktop", "electron", "src");
const BRIDGE = fs.readFileSync(path.join(DESKTOP, "board", "board-preload.js"), "utf8");
const MAIN = fs.readFileSync(path.join(DESKTOP, "main.js"), "utf8");
// the style sheets of the Mac page, without their comments
const SHEET = [...BOARD.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
const BAR = BOARD.slice(BOARD.indexOf('<div class="bar">'), BOARD.indexOf('<div id="projshade">'));

interface FakeEl { hidden: boolean; listeners: Record<string, () => Promise<void>>; click(): Promise<void>;
                   addEventListener(type: string, fn: () => Promise<void>): void }
function fake(hidden = false): FakeEl {
  const el: FakeEl = {
    hidden, listeners: {},
    addEventListener(type, fn) { el.listeners[type] = fn; },
    click: async () => { if (el.listeners.click) await el.listeners.click(); },
  };
  return el;
}

// card-logic.js in a vm, and the items made as the board's page makes them
function made(open: (() => Promise<unknown>) | null) {
  const context = vm.createContext({ console, document: { createElement: () => fake(), addEventListener() {} } });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const [bar, row, button] = [fake(true), fake(true), fake()];
  const api: { shown(): boolean; asking(): boolean } = vm.runInContext("phoneSetupItems", context)({ open, bar, row, button });
  return { bar, row, button, api };
}

test("both items stand where the app's bridge has the call, and the bar's button and Settings' button open the same box", async () => {
  const asked: string[] = [];
  const page = made(async () => { asked.push("open"); return "opened"; });
  assert.equal(page.bar.hidden, false, "the bar's button is hidden in the app");
  assert.equal(page.row.hidden, false, "Settings' row is hidden in the app");
  assert.equal(page.api.shown(), true);
  await page.bar.click();
  assert.deepEqual(asked, ["open"], "the bar's button did not ask the app");
  await page.button.click();
  assert.deepEqual(asked, ["open", "open"], "Settings' button did not ask the app");
});

test("in a browser tab, with no app and so no setup box, neither the button nor the row shows, and a press asks nothing", async () => {
  const page = made(null);
  assert.equal(page.bar.hidden, true, "the bar's button shows in a browser");
  assert.equal(page.row.hidden, true, "Settings' row shows in a browser");
  assert.equal(page.api.shown(), false);
  await page.bar.click();
  await page.button.click();
  assert.equal(page.api.asking(), false);
});

test("one press at a time: a second press while the app has not answered asks nothing more, and an answer that throws is no news", async () => {
  let release: (answer: string) => void = () => {};
  let calls = 0;
  const page = made(() => { calls++; return new Promise<string>(done => { release = done; }); });
  const first = page.bar.click();
  assert.equal(page.api.asking(), true);
  await page.button.click();
  assert.equal(calls, 1, "a second box was asked for");
  release("opened");
  await first;
  assert.equal(page.api.asking(), false);
  const next = page.button.click();
  assert.equal(calls, 2, "the next press did not ask again");
  release("busy");
  await next;
  const broken = made(async () => { throw new Error("the app is gone"); });
  await broken.bar.click();
  assert.equal(broken.api.asking(), false, "a call that threw left the button held");
});

// the real wiring, as index.html has it, run with the bridge there and not there
function wired(bridge: { phoneSetup?: () => Promise<string> } | undefined) {
  const start = BOARD.indexOf("  phoneSetupItems({");
  assert.ok(start >= 0, "the page does not make the phone's setup items");
  const code = BOARD.slice(start, BOARD.indexOf("\n  });", start) + 5);
  const elements: Record<string, FakeEl> = { phonebtn: fake(true), setphonerow: fake(true), setphone: fake() };
  const context = vm.createContext({
    document: { getElementById: (id: string) => elements[id] },
    window: { facilitatorApp: bridge ? { restartForUpdate: async () => null, ...bridge } : undefined },
    console, createElement: () => fake(),
  });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  vm.runInContext(code, context);
  return elements;
}

test("the page's own wiring shows both items with the app's call and neither without it, a browser or an app that does not have it", async () => {
  const asked: string[] = [];
  const inApp = wired({ phoneSetup: async () => { asked.push("phoneSetup"); return "opened"; } });
  assert.equal(inApp.phonebtn.hidden, false);
  assert.equal(inApp.setphonerow.hidden, false);
  await inApp.phonebtn.click();
  await inApp.setphone.click();
  assert.deepEqual(asked, ["phoneSetup", "phoneSetup"]);
  for (const bridge of [undefined, {}]) {
    const none = wired(bridge);
    assert.equal(none.phonebtn.hidden, true, "the button shows where the page has no phoneSetup");
    assert.equal(none.setphonerow.hidden, true, "the row shows where the page has no phoneSetup");
    await none.phonebtn.click();
    await none.setphone.click();
  }
});

test("the app's bridge gives the page the call, answered by the app for the board's own page alone", () => {
  assert.match(BRIDGE, /phoneSetup: \(\) => ipcRenderer\.invoke\("facilitator-phone-setup"\)/);
  assert.ok(MAIN.includes('ipcMain.handle("facilitator-phone-setup", event => (share.fromBoard(event) ? openPhoneSetup() : "refused"));'),
    "the app answers a page other than the board's own");
  // the call's wording on the page
  assert.match(BOARD, /window\.facilitatorApp && window\.facilitatorApp\.phoneSetup \? \(\) => window\.facilitatorApp\.phoneSetup\(\) : null/);
  assert.ok(!PHONE.includes("phoneSetup"), "the phone's page has a way to open a Mac app's box");
});

test("the bar's button is the board's glass circle between the bug and the squid, hidden until the page finds the app", () => {
  const order = ["searchbtn", "chimebtn", "feedbackbtn", "phonebtn", "setbtn"].map(id => BAR.indexOf('id="' + id + '"'));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), "the bar's order is not magnifier, speaker, bug, phone, squid");
  const tag = BAR.slice(order[3], BAR.indexOf("</button>", order[3]));
  assert.match(tag, /^id="phonebtn" class="qn-glass" type="button" hidden aria-label="Set up your phone" data-tip="Set Up Your Phone">/);
  // drawn as the bar draws its marks: 15px on the 24 unit box, 2 units of stroke, round ends; Lucide's phone
  const drawn = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  assert.ok(tag.includes(drawn + '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/></svg>'), "the phone is not drawn as the bar draws");
  assert.ok(BAR.slice(order[2]).includes(drawn), "the bug's drawing moved");
  // the bar's rules, shared with the other circles: size, glass, hover, press and the press script
  assert.match(SHEET, /body\.focus :is\(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn\)\{\s*flex:none; position:relative; box-sizing:border-box; width:32px; height:32px;/);
  assert.match(SHEET, /body\.focus :is\(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn\):hover\{color:var\(--ink\)\}/);
  assert.match(SHEET, /body\.focus :is\(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn\) svg\{display:block; flex:none\}/);
  assert.match(SHEET, /body\.focus :is\(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn, #projpill\)\.pressed\{transform:scale\(1\.06\)/);
  assert.ok(BOARD.includes('for (const btn of ["homeico", "projpill", "searchbtn", "chimebtn", "feedbackbtn", "phonebtn", "setbtn"]'));
  // the spacing: the bar's 8px and 3px more before it, as before the speaker, the bug and the squid; the magnifier alone starts the run
  assert.match(SHEET, /body\.focus \.bar :is\(#chimebtn, #feedbackbtn, #phonebtn, #setbtn\)\{margin-left:3px\}/);
  assert.match(SHEET, /body\.focus \.bar #searchbtn\{margin-left:auto\}/);
  assert.doesNotMatch(SHEET, /#phonebtn\{[^}]*margin-left:auto/, "the phone button pushes the run");
  // the flex of the circles would keep the hidden attribute from hiding it
  assert.match(SHEET, /body\.focus #phonebtn\[hidden\]\{display:none\}/);
  assert.match(SHEET, /body\.focus \.bar\{height:40px; padding:1px 0 6px; gap:8px\}/);
});

test("the bar's hover label and its words are the others' kind: capitalised, with no key", () => {
  assert.match(BAR, /id="phonebtn"[^>]*data-tip="Set Up Your Phone"/);
  assert.match(BAR, /id="phonebtn"[^>]*aria-label="Set up your phone"/);
  assert.doesNotMatch(BAR, /id="phonebtn"[^>]*title=/, "a title would show the browser's label under ours");
});

test("Settings, General holds the Phone app row after Updates, hidden until the page finds the app, with the button's words", () => {
  const general = BOARD.slice(BOARD.indexOf('<div data-section="general"'), BOARD.indexOf('<div data-section="profile"'));
  assert.ok(general.indexOf('id="setcheckrow"') < general.indexOf('id="setphonerow"'), "the row is not after Updates");
  assert.match(general, /<div class="setrow setphonerow" id="setphonerow" hidden>/);
  assert.match(general, /<span>Phone app<\/span>/);
  assert.match(general, /<button type="button" id="setphone" class="sp-btn">Set up your phone<\/button>/);
  const phoneDrawer = PHONE.slice(PHONE.indexOf('<div id="setsrc">'), PHONE.indexOf('<div id="setfoot">'));
  assert.doesNotMatch(phoneDrawer, /setphone|Set up your phone/, "the phone's drawer has the row");
  const tokens = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
  assert.match(tokens, /\.sp-pane \.setrow\.setphonerow\[hidden\]\{display:none\}/, "the row's flex would keep the hidden attribute from hiding it");
  assert.match(tokens, /\.setphonerow \.sp-btn\{flex:none; border:var\(--edge\) solid var\(--line\)\}/);
  assert.ok(!/432bff/i.test(general), "purple in the row");
});

test("the first-run onboarding's three corner buttons stay the board's three: the phone button is the app's alone", () => {
  assert.ok(!ONBOARDING.includes("phonebtn") && !ONBOARDING.includes("obphone"));
});
