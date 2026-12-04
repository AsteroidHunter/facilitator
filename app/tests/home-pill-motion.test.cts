// The Mac board's project pill grows as Home comes up (its chevron eases in) and shrinks back as a project
// opens again. That motion is a width, drawn on the page's own thread, so any frame the page spends on
// other work stalls it. The board under it is hidden by visibility, which every element on the board
// inherits, so each flip of it restyles the whole board, a frame of its own on a full one.
// Source checks only: nothing starts a browser.
//
// What it guards:
//   - coming back from Home (or a blank page) the board turns visible at once, in the press's own frame,
//     and fades in on its opacity alone, with the same .18s and curve as before
//   - going to Home the board fades out over the same .18s and turns hidden only after the pill's
//     chevron has finished easing in, so the restyle lands after the pill's motion and not inside it
//   - a blank page still fades out over .18s and flips at the end, as it did
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const HTML = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const sheet = [...HTML.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
// every rule written for exactly this selector, outside any @media block, in sheet order
const rules = (selector: string) => {
  const flat = sheet.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  const found: Record<string, string>[] = [];
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() !== selector) continue;
    found.push(Object.fromEntries(m[2].split(";").filter(d => d.includes(":")).map(d => {
      const i = d.indexOf(":");
      return [d.slice(0, i).trim(), d.slice(i + 1).replace(/\s+/g, " ").trim()];
    })));
  }
  assert.ok(found.length, selector + " has no rule");
  return Object.assign({}, ...found);
};
// a transition list as {property: [duration s, delay s, curve]}
const transitions = (value: string) => Object.fromEntries(value.split(",").map(part => {
  const words = part.trim().split(/\s+/);
  const times = words.filter(w => /^-?[\d.]+m?s$/.test(w)).map(w => w.endsWith("ms") ? parseFloat(w) / 1000 : parseFloat(w));
  const curve = words.slice(1).filter(w => !/^-?[\d.]+m?s$/.test(w)).join(" ") || "ease";
  return [words[0], [times[0] ?? 0, times[1] ?? 0, curve]];
}));

test("coming back, the board is visible at once and fades in on its opacity over .18s", () => {
  const back = transitions(rules("body.focus #stage").transition);
  assert.deepEqual(back.opacity, [0.18, 0, "ease"], "the fade keeps its length and curve");
  assert.deepEqual(back.visibility.slice(0, 2), [0, 0], "no frame of the motion waits on a visibility flip");
});

test("going to Home, the board turns hidden after the pill's chevron has finished, and fades as before", () => {
  const home = rules("body.focus.home #stage");
  assert.equal(home.visibility, "hidden");
  assert.equal(home.opacity, "0");
  const t = transitions(home.transition);
  assert.deepEqual(t.opacity, [0.18, 0, "ease"], "the fade keeps its length and curve");
  const chevron = transitions(rules("body.focus #projchev").transition);
  const pill = Math.max(...["width", "margin"].map(p => chevron[p][0] + chevron[p][1]));
  const flip = t.visibility[0] + t.visibility[1];
  assert.ok(flip >= 0.18, "never before the fade has reached 0");
  assert.ok(flip > pill, `the flip (${flip}s) comes after the pill's ${pill}s`);
  assert.ok(flip <= pill + 0.05, "and within a few frames of it");
});

test("a blank page still fades out over .18s and flips at the end", () => {
  const blank = rules("body.focus.pageblank #stage");
  assert.equal(blank.visibility, "hidden");
  const t = transitions(blank.transition);
  assert.deepEqual(t.opacity, [0.18, 0, "ease"]);
  assert.deepEqual(t.visibility, [0.18, 0, "ease"]);
});

test("the home rule written later wins over the blank page's when both are on", () => {
  const order = [...sheet.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(m => /transition:/.test(m[2]) && ["body.focus.pageblank #stage", "body.focus.home #stage"].includes(m[1].trim()))
    .map(m => m[1].trim());
  assert.deepEqual(order, ["body.focus.pageblank #stage", "body.focus.home #stage"]);
});
