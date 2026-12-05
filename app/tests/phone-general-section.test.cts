// The phone's Settings has the Mac board's General section, first in its list, with the two of the Mac's three
// rows that mean something on a phone: the automatic "Check for updates automatically" switch and the "Version" row (the
// version and a "Check Now" button). Open at login starts the app on the Mac and is left off the phone.
//
// What is checked here, with nothing started and no browser (the page itself is in
// phone-general-section-browser.test.cts):
//  - the markup in m.html: the section first, its two rows in the Mac's order, in the Mac's words, the row
//    visible and the Mac-only row absent;
//  - the line the phone makes of the board's answer (updateLookLine in card-logic.js) is, for every answer the
//    board gives, the line the Mac app's own check (checkResult in the app's pure/app-update.js) comes to, in
//    the same words;
//  - the page's wiring in m.html, read as text: the switch reads and writes the board's updatecheck setting
//    as the Mac's does, the button asks POST /update/check and the row is the Mac's (updateCheckRow).
// updateLookLine runs in a vm with a document that builds nothing.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const APP = path.resolve(ROOT, "..", "desktop", "electron");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const CSS = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
// the app's own words and its own check, from its pure file (the app's code is another project, so its types are
// not imported here)
interface AppUpdate {
  CHECK_LINES: { failed: string; current(version: string | null): string; notTheApp: string };
  checkResult(answer: unknown, state: { state: string; version: string | null; tried: string | null }, appVersion: string): { line: string };
}
const appUpdate: AppUpdate = require(path.join(APP, "src", "pure", "app-update.js"));
const { CHECK_LINES, checkResult } = appUpdate;

function between(source: string, from: string, to: string) {
  const start = source.indexOf(from);
  assert.ok(start >= 0, "missing: " + from);
  const end = source.indexOf(to, start);
  assert.ok(end > start, "missing: " + to);
  return source.slice(start, end);
}
const sections = (setsrc: string) => [...setsrc.matchAll(/<div data-section="([^"]+)" data-label="([^"]+)">/g)]
  .map((m, i, all) => ({ id: m[1], label: m[2], html: setsrc.slice(m.index, i + 1 < all.length ? all[i + 1].index : undefined) }));
const PHONE_SECTIONS = sections(between(PHONE, '<div id="setsrc">', '<div id="setfoot">'));
const PHONE_GENERAL = PHONE_SECTIONS[0];
const MAC_SECTIONS = sections(between(BOARD, '<div id="setsrc" hidden>', '<div id="appframe"'));
const MAC_GENERAL = MAC_SECTIONS[0];

// the markup between two tags' angle brackets, one row of a section by its first id
function rowOf(general: string, id: string) {
  const at = general.indexOf(`id="${id}"`);
  assert.ok(at >= 0, "missing " + id);
  const start = general.lastIndexOf('<div class="setrow', at);
  const next = general.indexOf('<div class="setrow', at);
  return general.slice(start, next < 0 ? undefined : next);
}
const words = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\s+/g, " ").replace(/\|(\s*\|)+/g, "|").trim();

// ---- the markup ----------------------------------------------------------------------

test("General is the first section of the phone's settings, named General", () => {
  assert.equal(PHONE_GENERAL.id, "general");
  assert.equal(PHONE_GENERAL.label, "General");
  assert.deepEqual(PHONE_SECTIONS.map(s => s.id), ["general", "profile", "appearance", "editor", "agents", "notifications", "improvements", "experimental", "diagnostics"]);
  assert.match(LOGIC, /const SETTINGS_ICONS[^]*?\n  general: '/, "General has no icon for the section list");
});

test("General holds the Mac's three rows in the Mac's order and nothing else: Check for updates automatically, Credit Facilitator on commits, then Version", () => {
  const rows = [...PHONE_GENERAL.html.matchAll(/<div class="setrow[^"]*"/g)];
  assert.equal(rows.length, 3, "General holds something besides the three rows");
  const at = (needle: string) => { const i = PHONE_GENERAL.html.indexOf(needle); assert.ok(i >= 0, "missing " + needle); return i; };
  assert.ok(at('id="setupdates"') < at('id="setcoauthor"') && at('id="setcoauthor"') < at('id="setcheckrow"'), "Credit Facilitator on commits is not between Check for updates automatically and Version");
  assert.ok(at('id="setversion"') < at('id="setchecknote"') && at('id="setchecknote"') < at('id="setcheck"'));
  assert.match(PHONE_GENERAL.html, /<span>Check for updates automatically<\/span>/);
  assert.match(PHONE_GENERAL.html, /<span>Version<\/span>/);
  assert.match(PHONE_GENERAL.html, /<button type="button" id="setcheck" class="sp-btn"[^>]*>Check Now<\/button>/);
});

test("Open at login is left off the phone, whatever the Mac's rows are", () => {
  assert.doesNotMatch(PHONE, /setlogin|Open at login|Allow Facilitator in System Settings|facilitator-login/);
  assert.match(MAC_GENERAL.html, /id="setloginrow"/, "the Mac's General lost its Open at login row");
});

test("each of the phone's two rows is the Mac's row, with the same words", () => {
  for (const id of ["setupdates", "setcheckrow"]) {
    const phone = words(rowOf(PHONE_GENERAL.html, id));
    const mac = words(rowOf(MAC_GENERAL.html, id));
    assert.equal(phone, mac, "the words of " + id + " differ from the Mac's");
  }
  const phoneRow = rowOf(PHONE_GENERAL.html, "setupdates");
  const macRow = rowOf(MAC_GENERAL.html, "setupdates");
  assert.equal(phoneRow.replace(/\s+/g, " "), macRow.replace(/\s+/g, " "), "the switch's markup differs from the Mac's");
  assert.match(phoneRow, /<input type="checkbox" role="switch" id="setupdates" checked>/, "the switch is not on by default");
});

test("the Updates row stands on the phone from the start: the page gives it a check, so it is not hidden in the markup", () => {
  assert.doesNotMatch(rowOf(PHONE_GENERAL.html, "setcheckrow"), /hidden/);
  assert.match(CSS, /\.sp-pane \.setrow\.setcheckrow\[hidden\]/, "the sheet no longer keeps the hidden row hidden");
});

test("none of the ids in the section stands twice on the page, and nothing in it is purple", () => {
  for (const id of ["setupdates", "setcheckrow", "setversion", "setchecknote", "setcheck"]) {
    assert.equal(PHONE.split(`id="${id}"`).length, 2, id + " stands more or fewer than once in m.html");
  }
  assert.ok(!/432bff/i.test(PHONE_GENERAL.html));
});

// ---- the line the phone makes of the board's answer --------------------------------------

function made() {
  const context = vm.createContext({ console, document: { createElement: () => ({}), addEventListener() {} } });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const line: (answer: unknown) => string = vm.runInContext("updateLookLine", context);
  const notApp: string = vm.runInContext("UPDATE_NOT_APP", context);
  const failed: string = vm.runInContext("UPDATE_CHECK_FAILED", context);
  return { line, notApp, failed };
}

interface Case { name: string; answer: Record<string, unknown> | null; state: { state: string; version: string | null } }
const IDLE = { state: "idle", version: null };
const at = (state: string, version = "v0.5.43") => ({ state, version });
const LOOK = { ok: true, outcome: "ok", version: "v0.5.42", latest: null, app: true, download: null };
const FOUND = { ...LOOK, latest: "v0.5.43" };
const CASES: Case[] = [
  { name: "nothing newer", answer: LOOK, state: IDLE },
  { name: "nothing newer, with the app current", answer: { ...LOOK, download: { state: "current", version: "v0.5.42" } }, state: at("current", "v0.5.42") },
  { name: "a newer version, no download begun", answer: FOUND, state: IDLE },
  { name: "a newer version, the app asked", answer: { ...FOUND, download: { state: "checking", version: "v0.5.43" } }, state: at("checking") },
  { name: "a newer version, downloading", answer: { ...FOUND, download: { state: "downloading", version: "v0.5.43" } }, state: at("downloading") },
  { name: "a newer version, downloaded", answer: { ...FOUND, download: { state: "downloaded", version: "v0.5.43" } }, state: at("downloaded") },
  { name: "a newer version, its download failed", answer: { ...FOUND, download: { state: "failed", version: "v0.5.43" } }, state: at("failed") },
  { name: "a newer version, the app's word is about an older one", answer: { ...FOUND, download: { state: "downloaded", version: "v0.5.41" } }, state: at("downloaded", "v0.5.41") },
  { name: "the look failed", answer: { ...LOOK, outcome: "failed" }, state: IDLE },
  { name: "the look was not made", answer: { ...LOOK, outcome: "skipped" }, state: IDLE },
  { name: "no answer", answer: null, state: IDLE },
  { name: "an answer that is not ok", answer: { ok: false }, state: IDLE },
];

test("for every answer the board gives, the phone's line is the line the Mac app's own check comes to", () => {
  const { line } = made();
  for (const one of CASES) {
    const mac = checkResult(one.answer, { ...one.state, tried: null }, "0.5.42").line;
    assert.equal(line(one.answer), mac, one.name);
  }
});

test("an answer with no version the phone can read says Facilitator is up to date and leaves the version out, as the Mac's own line does with none", () => {
  const { line } = made();
  for (const version of ["not a version", null, undefined, 42]) {
    assert.equal(line({ ...LOOK, version }), CHECK_LINES.current(null), String(version));
  }
});

test("a board that is not the downloaded app says what the Mac app of such a build says, and the failed line is the app's too", () => {
  const { line, notApp, failed } = made();
  assert.equal(notApp, CHECK_LINES.notTheApp);
  assert.equal(failed, CHECK_LINES.failed);
  assert.equal(line({ ok: true, app: false }), CHECK_LINES.notTheApp, "a Uno board, a checkout or a server");
  assert.equal(line({ ok: true, app: false, outcome: "ok", latest: "v9.9.9" }), CHECK_LINES.notTheApp, "a look that found a version for a board that does not update by an app");
  assert.equal(line({ ok: true }), CHECK_LINES.notTheApp);
});

test("the lines are the plain ones", () => {
  const { line } = made();
  assert.equal(line(LOOK), "Facilitator is up to date. You have v0.5.42.");
  assert.equal(line(FOUND), "Facilitator v0.5.43 was found. The download has not started yet.");
  assert.equal(line(null), "Facilitator could not check for updates. Try again later.");
  assert.equal(line({ ok: true, app: false }), "This copy of Facilitator is not the downloaded app, so it does not update itself.");
});

// ---- the page's wiring ---------------------------------------------------------------------

test("the switch reads and writes the board's updatecheck setting as the Mac's does: on unless it says 0", () => {
  assert.match(PHONE, /updates\.checked = answer\.values\.updatecheck !== "0"/);
  assert.match(PHONE, /JSON\.stringify\(\{ updatecheck: on \? null : "0" \}\)/);
  assert.match(BOARD, /const checking = \(\) => settingsStore\.getItem\("updatecheck"\) !== "0";/);
  assert.match(BOARD, /if \(updateCheck\.checked\) settingsStore\.removeItem\("updatecheck"\);\s*else settingsStore\.setItem\("updatecheck", "0"\);/);
});

test("the button's row is the Mac's (updateCheckRow), asking the board's door for the phone and making the line of its answer", () => {
  const block = between(PHONE, "const updateNow = updateCheckRow({", "read();\n}");
  assert.match(block, /row: document\.getElementById\("setcheckrow"\)/);
  assert.match(block, /button: document\.getElementById\("setcheck"\)/);
  assert.match(block, /note: document\.getElementById\("setchecknote"\)/);
  assert.match(block, /fetch\("\/update\/check", \{ method: "POST", body: "" \}\)/);
  assert.match(block, /\(\{ line: updateLookLine\(answer\) \}\)/);
  assert.doesNotMatch(block, /\/update\/look|facilitatorApp/, "the phone has no app and no way to the Mac's own look");
  assert.match(block, /data-section="general"[^]*updateNow\.reset\(\); read\(\);/, "opening the section does not clear the last line and read the setting");
});

test("the version line reads the phone's own heading, which the board's page names, as the Mac reads its own", () => {
  assert.match(PHONE, /version\.textContent = label;/);
  assert.match(PHONE, /const heading = document\.getElementById\("homeversion"\);/);
  assert.match(BOARD, /document\.getElementById\("setversion"\)\.textContent = versionLabel;/);
  assert.match(PHONE, /new MutationObserver\(youAreOn\)\.observe\(heading,/, "a version that arrives after the page starts is not shown");
});

test("the Mac's own page keeps the Mac's five rows, the phone's drawer none of the app's", () => {
  assert.deepEqual([...MAC_GENERAL.html.matchAll(/<div class="setrow[^"]*"/g)].length, 5);
  assert.doesNotMatch(PHONE, /setphone|phonebtn|Set up your phone/, "the phone has no setup box to open: its page is the one being set up");
});
