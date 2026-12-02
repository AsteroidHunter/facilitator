// "Set up your phone": the round phone button at the right of the Mac board's bar (#phonebtn) and the Phone app row
// in Settings, General (#setphonerow), which both ask the Facilitator app to open its setup screen with the phone's steps
// in it (facilitatorApp.phoneSetup, in the app's board preload, answered by the app for the board's own page alone).
// A phone not set up yet is asked about first, in a pop-up of the update box's glass (phoneAsk): the app answers "ask",
// and Open installer calls it again with true; a phone already set up is opened at once.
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
function made(open: ((confirmed: boolean) => Promise<unknown>) | null) {
  const context = vm.createContext({ console, document: { createElement: () => fake(), addEventListener() {} } });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const [bar, row, button] = [fake(true), fake(true), fake()];
  const api: { shown(): boolean; asking(): boolean } = vm.runInContext("phoneSetupItems", context)({ open, bar, row, button });
  return { bar, row, button, api };
}

test("both items stand where the app's bridge has the call, and the bar's button and Settings' button open the same box", async () => {
  const asked: string[] = [];
  const page = made(async confirmed => { asked.push("open" + (confirmed ? " yes" : "")); return "opened"; });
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
function wired(bridge: { phoneSetup?: (confirmed?: boolean) => Promise<string> } | undefined) {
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
  const inApp = wired({ phoneSetup: async confirmed => { asked.push("phoneSetup " + confirmed); return "opened"; } });
  assert.equal(inApp.phonebtn.hidden, false);
  assert.equal(inApp.setphonerow.hidden, false);
  await inApp.phonebtn.click();
  await inApp.setphone.click();
  assert.deepEqual(asked, ["phoneSetup false", "phoneSetup false"], "a press is not yet the person's yes");
  for (const bridge of [undefined, {}]) {
    const none = wired(bridge);
    assert.equal(none.phonebtn.hidden, true, "the button shows where the page has no phoneSetup");
    assert.equal(none.setphonerow.hidden, true, "the row shows where the page has no phoneSetup");
    await none.phonebtn.click();
    await none.setphone.click();
  }
});

test("the app's bridge gives the page the call, answered by the app for the board's own page alone", () => {
  assert.match(BRIDGE, /phoneSetup: \(confirmed\) => ipcRenderer\.invoke\("facilitator-phone-setup", confirmed === true\)/);
  assert.ok(MAIN.includes('ipcMain.handle("facilitator-phone-setup", (event, confirmed) => (share.fromBoard(event) ? openPhoneSetup(confirmed === true) : "refused"));'),
    "the app answers a page other than the board's own");
  // the call's wording on the page
  assert.match(BOARD, /window\.facilitatorApp && window\.facilitatorApp\.phoneSetup \? \(confirmed\) => window\.facilitatorApp\.phoneSetup\(confirmed\) : null/);
  // the app's answer: "ask" for a phone with no password and a press that is not yet the person's yes, else the screen opens
  assert.ok(MAIN.includes('if (!confirmed && !phoneIsSetUpHere()) return "ask";'), "the app does not ask first");
  assert.ok(MAIN.includes('path.join(config.folder, "data", "bridge-auth.json")'), "the app reads another file for the phone's password");
  assert.ok(!PHONE.includes("phoneSetup"), "the phone's page has a way to open a Mac app's box");
});

test("the bar's button is the board's glass circle between the bug and the squid, hidden until the page finds the app", () => {
  const order = ["searchbtn", "chimebtn", "feedbackbtn", "phonebtn", "setbtn"].map(id => BAR.indexOf('id="' + id + '"'));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), "the bar's order is not search bar, speaker, bug, phone, squid");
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
  // the spacing: the bar's 8px and 3px more before it, as before the speaker, the bug and the squid; the date line's room before the search bar holds the run at the edge
  assert.match(SHEET, /body\.focus \.bar :is\(#searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn\)\{margin-left:3px\}/);
  assert.match(SHEET, /body\.focus #datebar\{display:flex; flex:1 1 0;/);   // the date line's room takes what the bar has over, so the run stands at the right edge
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

// ---- the question before the screen opens -------------------------------------------------

// a few more members of a fake element, for the pop-up (phoneAsk) that card-logic.js builds with the page's own
// h() helper: its classes, words, attributes, children, listeners and focus; keys are dispatched to the listeners of the
// veil as they bubble to it
interface Node2 { tag: string; className: string; textContent: string; id: string; type: string; hidden: boolean; tabIndex: number;
                  attrs: Record<string, string>; children: Node2[]; listeners: Record<string, ((e: any) => void)[]>; focused: number;
                  isConnected: boolean; parent: Node2 | null; classes: Set<string>; measured: boolean[]; readonly offsetWidth: number;
                  classList: { add(...n: string[]): void; remove(...n: string[]): void; contains(n: string): boolean };
                  setAttribute(k: string, v: string): void; append(...c: Node2[]): void; appendChild(c: Node2): Node2;
                  addEventListener(t: string, f: (e: any) => void): void; focus(): void; click(): Promise<unknown>; contains(n: unknown): boolean }
function node(tag: string): Node2 {
  const classes = new Set<string>();
  const n: Node2 = {
    tag, className: "", textContent: "", id: "", type: "", hidden: false, tabIndex: 0, attrs: {}, children: [], listeners: {}, focused: 0,
    isConnected: true, parent: null, classes, measured: [],
    // a read of the node's size draws it as it stands: whether it was open then is kept
    get offsetWidth() { n.measured.push(classes.has("open")); return 0; },
    classList: { add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)), contains: c => classes.has(c) },
    setAttribute(k, v) { n.attrs[k] = v; },
    append(...c) { for (const x of c) { x.parent = n; n.children.push(x); } },
    appendChild(c) { c.parent = n; n.children.push(c); return c; },
    addEventListener(t, f) { (n.listeners[t] ||= []).push(f); },
    focus() { n.focused++; },
    click() { return Promise.all((n.listeners.click || []).map(f => f({ target: n }))); },
    contains(other) { return other === n || n.children.some(c => c.contains(other)); },
  };
  return n;
}
function asked(open: (confirmed: boolean) => Promise<unknown>) {
  const body = node("body");
  const documentListeners: Record<string, ((e: any) => void)[]> = {};
  const all: Node2[] = [];
  const document = {
    createElement: (tag: string) => { const n = node(tag); all.push(n); return n; },
    addEventListener: (t: string, f: (e: any) => void) => { (documentListeners[t] ||= []).push(f); },
    activeElement: null as Node2 | null, body,
  };
  const context = vm.createContext({ console, document });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const [bar, row, button] = [node("button"), node("div"), node("button")];
  row.hidden = true; bar.hidden = true;
  const api: { shown(): boolean; asking(): boolean; asked(): boolean } = vm.runInContext("phoneSetupItems", context)({ open, bar, row, button, host: body });
  const byClass = (c: string) => all.find(n => n.className.split(" ").includes(c))!;
  const veil = () => all.find(n => n.className === "qn-veil sp-veil up-veil")!;
  const key = (name: string, extra: Record<string, unknown> = {}, target: Node2 = veil()) => {
    let stopped = false, prevented = false;
    const e = { key: name, isComposing: false, keyCode: 0, repeat: false, target, stopPropagation() { stopped = true; }, preventDefault() { prevented = true; }, ...extra };
    for (const f of veil().listeners.keydown || []) f(e);
    return { stopped, prevented };
  };
  return { body, bar, button, api, all, document, documentListeners, veil, key,
           no: () => all.find(n => n.tag === "button" && n.className === "up-later")!,
           yes: () => all.find(n => n.tag === "button" && n.className === "qn-glass up-yes")!,
           box: () => all.find(n => n.className === "qn-glass up-box pa-box")! };
}

test("a phone not set up is asked first: the pop-up has the update box's glass and exactly the words, and nothing opens yet", async () => {
  const calls: boolean[] = [];
  const page = asked(async confirmed => { calls.push(confirmed); return "ask"; });
  await page.bar.click();
  assert.deepEqual(calls, [false], "the app was asked once, as a press");
  assert.equal(page.api.asked(), true);
  assert.equal(page.veil().classes.has("open"), true);
  assert.equal(page.veil().attrs["aria-hidden"], "false");
  // the update box's own classes: the veil, the glass box, the quiet button and the glass one
  assert.equal(page.box().attrs.role, "alertdialog");
  assert.equal(page.box().attrs["aria-modal"], "true");
  assert.equal(page.box().tabIndex, -1, "no button holds the focus when it comes up");
  assert.ok(page.box().focused >= 1, "the box takes the focus");
  assert.equal(page.body.children.includes(page.veil()), true, "the pop-up stands in the page's body");
  assert.equal(page.all.find(n => n.className === "up-title")!.textContent, "Set up the phone app");
  const lines = page.all.filter(n => n.className.split(" ").includes("up-line")).map(n => n.textContent);
  assert.deepEqual(lines, [
    "The phone app is still early, and it needs Tailscale to work. Once Tailscale is installed and set up on this Mac and your phone, setting up the app takes about 5 minutes.",
    "Open the installer now?",
  ]);
  assert.equal(page.no().textContent, "Not now");
  assert.equal(page.yes().textContent, "Open installer");
  assert.deepEqual(page.box().children[3].children.map(n => n.textContent), ["Not now", "Open installer"], "the buttons' order");
});

test("the pop-up comes and goes as the settings page does: its box fades with the veil's dimming, together, and its first opening fades in too", async () => {
  const page = asked(async () => "ask");
  await page.bar.click();
  // built at the first press, just before it opens: its closed look is drawn first, or the opening would have nothing to fade from
  assert.deepEqual(page.veil().measured, [false], "the new pop-up was not drawn closed before it opened");
  assert.equal(page.veil().classes.has("open"), true);
  // the box's fade, beside the settings page's (.sp-mac) and the veil's own: the same length and curve, and none with Reduce motion
  const css = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (selector: string) => {
    const at = css.indexOf(selector + "{");
    assert.ok(at >= 0, "no rule for " + selector);
    return css.slice(at + selector.length + 1, css.indexOf("}", at));
  };
  assert.match(rule(".sp-veil.up-veil .pa-box"), /^opacity:0; transition:opacity \.26s ease$/);
  assert.match(rule(".sp-veil.up-veil.open .pa-box"), /^opacity:1$/);
  assert.match(rule(".sp-veil .sp-page.sp-mac"), /opacity:0; transition:opacity \.26s ease;/);
  assert.match(rule(".sp-veil"), /transition:background-color \.26s ease, visibility 0s linear \.26s/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{\s*\.sp-veil\.up-veil \.pa-box\{transition-duration:0s\}\s*\}/);
});

test("Not now and Escape close the pop-up and open nothing; the app is not asked again", async () => {
  const calls: boolean[] = [];
  const page = asked(async confirmed => { calls.push(confirmed); return "ask"; });
  await page.button.click();
  page.no().click();
  assert.equal(page.api.asked(), false);
  assert.equal(page.veil().classes.has("open"), false);
  assert.equal(page.veil().attrs["aria-hidden"], "true");
  await page.bar.click();
  const out = page.key("Escape");
  assert.equal(out.prevented, true);
  assert.equal(page.api.asked(), false, "Escape did not close it");
  assert.deepEqual(calls, [false, false], "nothing asked the app to open the screen");
});

test("Open installer and Enter open the installer: the app is asked again, with the person's yes", async () => {
  const calls: boolean[] = [];
  const page = asked(async confirmed => { calls.push(confirmed); return confirmed ? "opened" : "ask"; });
  await page.bar.click();
  page.yes().click();
  await new Promise(done => setTimeout(done, 5));
  assert.deepEqual(calls, [false, true]);
  assert.equal(page.api.asked(), false, "the pop-up stays up after the answer");
  // Enter does the same, wherever in the pop-up it is typed but on Not now
  await page.button.click();
  assert.equal(page.api.asked(), true);
  const out = page.key("Enter");
  assert.equal(out.prevented, true);
  await new Promise(done => setTimeout(done, 5));
  assert.deepEqual(calls, [false, true, false, true]);
  assert.equal(page.api.asked(), false);
});

test("the pop-up's keys stay in it: nothing reaches the board, a held Enter, Enter on Not now and a key an input method takes answer nothing", async () => {
  const calls: boolean[] = [];
  const page = asked(async confirmed => { calls.push(confirmed); return "ask"; });
  await page.bar.click();
  assert.equal(page.key("a").stopped, true, "a key reached the board behind the pop-up");
  assert.equal(page.key("Enter", { repeat: true }).prevented, false, "a held Enter answered it");
  assert.equal(page.key("Enter", { isComposing: true }).prevented, false, "an Enter the input method took answered it");
  assert.equal(page.key("Escape", { isComposing: true }).prevented, false);
  assert.equal(page.key("Enter", {}, page.no()).prevented, false, "Enter on Not now is Not now's own press");
  assert.equal(page.api.asked(), true);
  assert.deepEqual(calls, [false]);
  // focus cannot wander onto the board behind it
  const before = page.box().focused;
  for (const f of page.documentListeners.focusin || []) f({ target: node("div") });
  assert.equal(page.box().focused, before + 1);
  for (const f of page.documentListeners.focusin || []) f({ target: page.yes() });
  assert.equal(page.box().focused, before + 1, "the focus on the pop-up's own button was taken away");
});

test("a phone already set up is not asked: the app opens its screen at once, and no pop-up is built", async () => {
  const calls: boolean[] = [];
  const page = asked(async confirmed => { calls.push(confirmed); return "opened"; });
  await page.bar.click();
  await page.button.click();
  assert.deepEqual(calls, [false, false]);
  assert.equal(page.api.asked(), false);
  assert.equal(page.all.length, 0, "a pop-up was built for a phone already set up");
});

test("the app's answer decides: busy, unavailable and refused show no pop-up either", async () => {
  for (const answer of ["busy", "unavailable", "refused", null, undefined]) {
    const page = asked(async () => answer);
    await page.bar.click();
    assert.equal(page.api.asked(), false, String(answer));
    assert.equal(page.all.length, 0, String(answer));
  }
});

test("the pop-up asks the app with a yes once, and a press while it is up asks for nothing more", async () => {
  const calls: boolean[] = [];
  const page = asked(async confirmed => { calls.push(confirmed); return confirmed ? "opened" : "ask"; });
  await page.bar.click();
  await page.button.click();
  assert.equal(page.all.filter(n => n.className === "qn-veil sp-veil up-veil").length, 1, "two pop-ups were built");
  page.yes().click();
  page.yes().click();
  await new Promise(done => setTimeout(done, 5));
  assert.deepEqual(calls.filter(c => c), [true], "the yes reached the app more than once");
});
