// while the board starts, the window shows the board's own startup globe: the status page carries the board page's curtain
// (app/index.html #loading), its sheet and the script after it, as they stand, and shows it for a starting board alone. what
// is pinned here, with no browser and no Electron: the copy is the board's (markup, sheet, script, and the typescript the page's
// script is erased from), the page's own first script says which page it is before anything paints, the globe has no words and
// no new ones, a refusal's page is what it was, and the page fetches nothing. the globe's drawing itself is pinned for all the
// pages that carry it in app/tests/globe-sphere.test.cts; the page as it renders is in the stills of the job that made it
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");

const ELECTRON = path.join(__dirname, "..", "..");
const APP = path.join(ELECTRON, "..", "..", "app");
const PAGE = fs.readFileSync(path.join(ELECTRON, "src", "status", "status.html"), "utf8");
const BOARD = fs.readFileSync(path.join(APP, "index.html"), "utf8");
const CURTAIN_END = "      </svg>\n    </div>\n  </div>\n</div>\n";

// a page's inline scripts, in order, as they sit between their tags
function inlineScripts(text: string): { at: number; body: string }[] {
  return [...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m => !/\bsrc\s*=/i.test(m[1])).map(m => ({ at: m.index!, body: m[2] }));
}

// the curtain's markup and the script after it
function curtainOf(text: string) {
  const from = text.indexOf('<div id="loading"');
  assert.ok(from > 0, "no curtain");
  const to = text.indexOf(CURTAIN_END, from) + CURTAIN_END.length;
  assert.ok(text.startsWith("<script>", to), "no script right after the curtain");
  return { from, to, markup: text.slice(from, to), script: text.slice(to + "<script>".length, text.indexOf("</script>", to)) };
}

test("the page carries the board page's curtain, and the script after it, as they stand", () => {
  const own = curtainOf(PAGE), board = curtainOf(BOARD);
  assert.equal(own.markup, board.markup, "the curtain's markup is not the board's");
  assert.equal(own.script, board.script, "the face script is not the board's");
  // and the typescript the page's script is erased from is the board's own source, byte for byte
  assert.equal(fs.readFileSync(path.join(ELECTRON, "ts", "status", "2-curtain.ts"), "utf8"),
               fs.readFileSync(path.join(APP, "ts", "pages", "board", "4-curtain.ts"), "utf8"));
  // it is the first thing in the page's body, as it is first in the board's, so it is on screen from the first paint
  assert.match(PAGE.slice(PAGE.indexOf("<body>")), /^<body>\n<div id="loading" aria-hidden="true">/);
});

test("the sheet's rules for the curtain are the board's, word for word", () => {
  const first = "  #loading{position:fixed; inset:0; z-index:100002;";
  const last = "  #loading.down .coast{stroke:#A8442A}\n";
  const a = BOARD.indexOf(first), b = BOARD.indexOf(last, a) + last.length;
  assert.ok(a > 0 && b > a, "the board's rules are not where they were");
  const rules = BOARD.slice(a, b);
  assert.ok(rules.includes("#loading .globe{") && rules.includes("#loading .face{") && rules.includes("#loading .coast{display:none;"));
  assert.equal(PAGE.split(rules).length, 2, "the page's sheet does not carry the board's rules once, as they stand");
  // the board's white: the page behind the globe is white too, and the curtain covers the window
  assert.match(rules, /#loading\{position:fixed; inset:0; z-index:100002; background:#ffffff; opacity:1;/);
  assert.match(PAGE, /html\[data-state="starting"\], html\[data-state="starting"\] body \{ background: #fff; \}/);
});

test("the page's first script says which page this is, before the sheet and the body, from the query it is loaded with", () => {
  const scripts = inlineScripts(PAGE);
  assert.equal(scripts.length, 2, "the page has the state script and the curtain's script, and no other");
  assert.ok(scripts[0].at < PAGE.indexOf("<style>") && PAGE.indexOf("<style>") < PAGE.indexOf("<body>"), "the state is set after the page has started to paint");
  assert.ok(scripts[1].at > PAGE.indexOf('<div id="loading"'));
  const stateOf = (search: string) => {
    const documentElement = { dataset: {} as Record<string, string> };
    vm.runInNewContext(scripts[0].body, { document: { documentElement }, location: { search }, URLSearchParams });
    return documentElement.dataset.state;
  };
  assert.equal(stateOf("?state=starting&text=Starting+the+board"), "starting");
  assert.equal(stateOf("?state=error&text=The+board+could+not+start."), "error");
  assert.equal(stateOf(""), "starting", "a page with no state is a board that is starting");
});

test("the globe shows for a starting board alone, with no words, and a refusal's page is as it was", () => {
  // the sheet: a starting page hides its words and the report sheet, and anything else hides the globe
  assert.match(PAGE, /html\[data-state="starting"\] main, html\[data-state="starting"\] #reportsheet \{ display: none; \}/);
  assert.match(PAGE, /html:not\(\[data-state="starting"\]\) #loading \{ display: none; \}/);
  // the globe carries no words and no new ones: its markup holds no text at all, and it is hidden from a reader as the board's is
  const { markup } = curtainOf(PAGE);
  assert.equal(markup.replace(/<[^>]*>/g, "").trim(), "");
  assert.match(markup, /^<div id="loading" aria-hidden="true">/);
  // the page's own parts are the ones it had: the words, the raw line, Try again and the report's sheet
  assert.match(PAGE, /<main>\s*<p id="words"><\/p>\s*<pre id="code" hidden><\/pre>\s*<button id="retry" type="button" hidden>Try again<\/button><button id="report" type="button" hidden>Report to developer<\/button>/);
  assert.match(PAGE, /<div id="reportsheet" hidden>/);
  // the page's one external script is its own, and nothing is fetched: no address, no file, no image
  const outside = [...PAGE.matchAll(/\b(?:src|href)\s*=\s*"([^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(outside, ["status.js"]);
  assert.doesNotMatch(PAGE, /https?:\/\/|url\(/);
});

test("the typescript gate knows the page's two scripts and their sources", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ELECTRON, "..", "..", "tools", "typescript", "manifest.json"), "utf8"));
  const page = manifest.pages.find((p: { page: string }) => p.page === "desktop/electron/src/status/status.html");
  assert.deepEqual(page && page.regions, ["desktop/electron/ts/status/1-state.ts", "desktop/electron/ts/status/2-curtain.ts"]);
  for (const source of page.regions) assert.ok(fs.existsSync(path.join(ELECTRON, "..", "..", source)), source);
  // the sources are type-checked and linted with the page's own script, and the globe's types come from the board's
  const renderer = fs.readFileSync(path.join(ELECTRON, "ts", "tsconfig.renderer.json"), "utf8");
  for (const name of ["status/1-state.ts", "status/2-curtain.ts", "app/ts/types/globe.d.ts"]) assert.ok(renderer.includes(name), name);
});
