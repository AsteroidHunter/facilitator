// Settings' Check for Updates button (updateCheckRow in card-logic.js, its row in app/index.html and its
// call, facilitatorApp.checkForUpdates, in the Mac app's preload). The row stands only where the Facilitator
// app's bridge has that call; pressing it turns the button off, says "Checking for updates" under the row's
// name, then shows the one line the app's check came to, in place; an answer that never came says the check
// could not be made, in the app's own words. The phone's page has the same row, made with a call of its own
// (see phone-general-section.test.cts). Run in a vm with a few fake elements; nothing here asks a real board or an app.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const BRIDGE = fs.readFileSync(path.resolve(ROOT, "..", "desktop", "electron", "src", "board", "board-preload.js"), "utf8");
// the app's words, read from its pure file as text: the app's code is another project
const APP_WORDS = fs.readFileSync(path.resolve(ROOT, "..", "desktop", "electron", "src", "pure", "app-update.js"), "utf8");
const words = (name: string) => {
  const found = new RegExp(`^  ${name}: "([^"]+)",$`, "m").exec(APP_WORDS);
  assert.ok(found, `the app has no ${name} line`);
  return found[1];
};
const CHECK_LINES = { failed: words("failed") };

interface FakeEl { hidden: boolean; disabled: boolean; textContent: string; click(): Promise<void>; addEventListener(type: string, fn: () => Promise<void>): void }

function fake(): FakeEl {
  let press: (() => Promise<void>) | null = null;
  return {
    hidden: false, disabled: false, textContent: "",
    addEventListener(type, fn) { if (type === "click") press = fn; },
    click: async () => { if (press) await press(); },
  };
}

// card-logic.js with a document that builds nothing, and the row made as the board's page makes it
function made(check: (() => Promise<{ line?: string } | null>) | null) {
  const context = vm.createContext({ console, document: { createElement: () => fake(), addEventListener() {} } });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const [row, button, note] = [fake(), fake(), fake()];
  const api = vm.runInContext("updateCheckRow", context)({ row, button, note, check });
  const failed: string = vm.runInContext("UPDATE_CHECK_FAILED", context);
  const running: string = vm.runInContext("UPDATE_CHECK_RUNNING", context);
  return { row, button, note, api, failed, running };
}

test("the row is there only where the app's bridge has the check", () => {
  assert.equal(made(async () => ({ line: "x" })).row.hidden, false);
  assert.equal(made(null).row.hidden, true, "a browser has no app to download an update");
});

test("a press turns the button off, says Checking for updates, then shows the app's line in place", async () => {
  let release: (answer: { line: string }) => void = () => {};
  const asked: number[] = [];
  const page = made(() => { asked.push(1); return new Promise(done => { release = done; }); });
  const pressed = page.button.click();
  assert.equal(page.button.disabled, true);
  assert.equal(page.note.textContent, "Checking for updates");
  assert.equal(page.api.running(), true);
  await page.button.click();   // a second press while one runs
  assert.deepEqual(asked, [1], "a second check was asked for");
  release({ line: "Facilitator is up to date. You have v0.5.29." });
  await pressed;
  assert.equal(page.button.disabled, false);
  assert.equal(page.note.textContent, "Facilitator is up to date. You have v0.5.29.");
  assert.equal(page.api.running(), false);
  // Settings opening again takes the last line away, and a new press starts afresh
  page.api.reset();
  assert.equal(page.note.textContent, "");
});

test("an answer that never came, or a call that threw, says the check could not be made, in the app's words", async () => {
  for (const check of [async () => null, async () => { throw new Error("the app is gone"); }, async () => ({}), async () => ({ line: "" })]) {
    const page = made(check);
    await page.button.click();
    assert.equal(page.note.textContent, CHECK_LINES.failed);
    assert.equal(page.failed, CHECK_LINES.failed, "the page's words are the app's");
    assert.equal(page.button.disabled, false);
  }
});

test("reset leaves a check that is still running alone", async () => {
  let release: (answer: { line: string }) => void = () => {};
  const page = made(() => new Promise(done => { release = done; }));
  const pressed = page.button.click();
  page.api.reset();
  assert.equal(page.note.textContent, "Checking for updates");
  release({ line: "done" });
  await pressed;
  assert.equal(page.note.textContent, "done");
});

test("the Mac board's General section holds the row, after the automatic check's switch, with the button's words; Improvements has none", () => {
  const general = BOARD.slice(BOARD.indexOf('<div data-section="general"'), BOARD.indexOf('<div data-section="profile"'));
  assert.ok(general.includes('id="setcheckrow"'), "the row is in General");
  assert.ok(general.indexOf('id="setupdates"') < general.indexOf('id="setcheckrow"'));
  assert.match(general, /<button type="button" id="setcheck" class="sp-btn"[^>]*>Check for Updates<\/button>/);
  assert.ok(!/Check for Updates…|Check for Updates\.\.\./.test(general), "an ellipsis on the button");
  assert.match(general, /id="setcheckrow" hidden/, "shown only once the page finds the app's bridge");
  const improvements = BOARD.slice(BOARD.indexOf('<div data-section="improvements"'), BOARD.indexOf('<div data-section="bin"'));
  assert.ok(!/setcheck|setupdates|Check for Updates/.test(improvements), "Improvements still has the moved rows");
  assert.match(PHONE, /<button type="button" id="setcheck" class="sp-btn"[^>]*>Check for Updates<\/button>/, "the phone has no button");
  // the colours are the Settings page's own: its button class, and nothing purple in the row
  assert.ok(!/432bff/i.test(general));
});

test("the app's bridge gives the page the check, and the page's call is that one", () => {
  assert.match(BRIDGE, /checkForUpdates: \(\) => ipcRenderer\.invoke\("facilitator-update-check"\)/);
  assert.match(BOARD, /window\.facilitatorApp\.checkForUpdates \? \(\) => window\.facilitatorApp\.checkForUpdates\(\) : null/);
  assert.match(BOARD, /updateNow\.reset\(\);/);
});
