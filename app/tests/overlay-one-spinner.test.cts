// Every full-screen waiting screen shows the one spinner: the four frames | / - \ of the card
// spinner (SPIN_FRAMES in card-logic.js), drawn one after another. The restart cover and the
// update panel step them from script, the page's loading veil from a keyframes list (.pv-sp), and
// the phone's server-down screen from its own copy of that list (m.html and the worker's
// DOWN_STYLE), and Home's small refresh marker from that same list (home-widgets.css); none of them
// draws a single bar turned by a rotation. No browser, no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (name: string) => fs.readFileSync(path.join(ROOT, name), "utf8");
const LOGIC = read("card-logic.js"), SHEET = read("card-tokens.css"), PHONE = read("m.html"), WORKER = read("m-sw.js");
const FRAMES: string[] = JSON.parse(LOGIC.match(/const SPIN_FRAMES = (\[[^\]]*\])/)![1]);

// the frames a keyframes list names, in order, as the characters the CSS draws
function listed(css: string, name: string) {
  const block = css.match(new RegExp(`@keyframes ${name}\\{([^@]*?\\})\\}`));
  assert.ok(block, `no @keyframes ${name}`);
  const marks = [...block[1].matchAll(/\d+%\{content:"((?:\\\\|[^"\\])*)"\}/g)].map(found => found[1].replace(/\\\\/g, "\\"));
  return marks;
}

test("the card spinner has the four frames", () => {
  assert.deepEqual(FRAMES, ["|", "/", "-", "\\"]);
});

test("the restart cover and the update panel step the card spinner's frames", () => {
  const cover = LOGIC.slice(LOGIC.indexOf("function restartCover(o){"));
  assert.match(cover, /const spin = makeCardSpinner\(\);/);
  assert.match(cover, /spin\.dataset\.f = SPIN_FRAMES\[Math\.floor\(Date\.now\(\) \/ SPIN_STEP_MS\) % SPIN_FRAMES\.length\]/);
  const panel = LOGIC.slice(LOGIC.indexOf("function updateView(host, opts){"), LOGIC.indexOf("// ---- Settings, General: the Updates row"));
  assert.match(panel, /spin\.dataset\.f = SPIN_FRAMES\[\+\+frame % SPIN_FRAMES\.length\]/);
  assert.match(SHEET, /\.up-spin::before\{content:attr\(data-f\)/);
  assert.match(SHEET, /\.cardspin::before\{\s*content:attr\(data-f\)/);
});

test("the loading veil's spinner draws the same four frames", () => {
  assert.deepEqual(listed(SHEET, "pv-spin"), FRAMES);
});

test("the phone's server-down screen draws the same four frames, in the page and in the worker", () => {
  assert.deepEqual(listed(PHONE, "downturn"), FRAMES);
  assert.deepEqual(listed(WORKER.replace(/\\\\/g, "\\"), "downturn"), FRAMES);
  for (const [name, css] of [["m.html", PHONE], ["m-sw.js", WORKER]]) {
    assert.match(css, /#serverdown \.spin::before\{content:"\|"; display:block; font:600 1em\/1em var\(--mono\); text-align:center;\s*animation:downturn \.8s steps\(1\) infinite\}/, `${name}: the spinner is not stepped in four frames`);
    assert.equal(/@keyframes downturn\{[^@]*transform/.test(css), false, `${name}: a bar is turned by a rotation`);
  }
});

test("Home's refresh marker steps the same four frames from the shared list", () => {
  const home = read("home-widgets.css");
  assert.match(home, /\.tk-refresh\.on::before\{animation:pv-spin \.8s steps\(1\) infinite\}/);
  assert.equal(/tk-refresh-turn/.test(home), false, "Home's marker is turned by a rotation");
  assert.deepEqual(listed(SHEET, "pv-spin"), FRAMES);
});
