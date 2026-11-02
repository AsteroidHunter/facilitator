// the build's own tests, on scratch pages and sources in .scratch/ beside this file
// (ignored by git, removed after each test): outputs written and checked, a page's
// inline scripts written back in order with every other byte kept, the manifest's
// own mistakes, the coverage report, and --compare
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, compare, inlineScripts, sameAs, type Manifest } from "./build.mts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
let root = "";

beforeEach(() => {
  root = path.join(HERE, ".scratch", `build-${process.pid}-${Date.now()}`);
  fs.mkdirSync(root, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function put(rel: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
}
const get = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const manifest = (m: Partial<Manifest>): Manifest => ({ outputs: [], pages: [], vendored: [], ...m });

test("an output is written from its source, and --check holds the two equal", () => {
  put("ts/a.ts", "const a: number = 1;\n");
  put("ts/b.mts", "export const b: string = \"b\";\n");
  const m = manifest({ outputs: [{ source: "ts/a.ts", output: "src/a.js" }, { source: "ts/b.mts", output: "src/b.mjs" }] });
  assert.deepEqual(build(root, m, { write: false, files: null }).problems,
                   ["src/a.js: missing; run node tools/typescript/build.mts", "src/b.mjs: missing; run node tools/typescript/build.mts"]);
  assert.deepEqual(build(root, m, { write: true, files: null }).written, ["src/a.js", "src/b.mjs"]);
  assert.equal(get("src/a.js"), "const a = 1;\n");
  assert.equal(get("src/b.mjs"), "export const b = \"b\";\n");
  assert.deepEqual(build(root, m, { write: false, files: null }).problems, []);
  assert.deepEqual(build(root, m, { write: true, files: null }).written, [], "an output that is right is not written again");
  put("src/a.js", "const a = 2;\n");
  assert.match(build(root, m, { write: false, files: null }).problems.join(), /src\/a\.js: is not ts\/a\.ts erased/);
  put("src/a.js", "const a = 1;\n");
  put("ts/a.ts", "const a: number = 3;\n");
  assert.match(build(root, m, { write: false, files: null }).problems.join(), /src\/a\.js: is not ts\/a\.ts erased/);
});

test("a source the eraser refuses is a problem with its place, and nothing is written", () => {
  put("ts/a.ts", "const a = 1;\nenum E { A }\n");
  const got = build(root, manifest({ outputs: [{ source: "ts/a.ts", output: "src/a.js" }] }), { write: true, files: null });
  assert.match(got.problems.join(), /ts\/a\.ts:2:1: an enum/);
  assert.equal(fs.existsSync(path.join(root, "src/a.js")), false);
});

const PAGE = [
  "<!doctype html>",
  "<script src=\"x.js\"></script>",
  "<script>window.a = 1;</script>",
  "<p>words</p>",
  "<SCRIPT id=\"guard\">",
  "  window.b = 2;",
  "</SCRIPT>",
  "<script defer src='y.js'></script>",
  "",
].join("\n");

test("the inline scripts are found in order, src scripts left out", () => {
  const spans = inlineScripts(PAGE);
  assert.deepEqual(spans.map(s => PAGE.slice(s.start, s.end)), ["window.a = 1;", "\n  window.b = 2;\n"]);
});

test("a page's inline scripts are written back in order, every other byte kept", () => {
  put("page.html", PAGE);
  put("ts/page/1-a.ts", "window.a = 1 as number;");
  put("ts/page/2-b.ts", "\n  window.b = 2 satisfies number;\n");
  const m = manifest({ pages: [{ page: "page.html", regions: ["ts/page/1-a.ts", "ts/page/2-b.ts"] }] });
  assert.deepEqual(build(root, m, { write: false, files: null }).problems, []);
  put("ts/page/2-b.ts", "\n  window.b = 3 satisfies number;\n");
  assert.match(build(root, m, { write: false, files: null }).problems.join(), /page\.html: inline script 2 is not ts\/page\/2-b\.ts erased/);
  assert.deepEqual(build(root, m, { write: true, files: null }).written, ["page.html"]);
  assert.equal(get("page.html"), PAGE.replace("window.b = 2;", "window.b = 3;"));
  assert.deepEqual(build(root, m, { write: false, files: null }).problems, []);
});

test("a page whose inline scripts differ in number from the manifest is refused", () => {
  put("page.html", PAGE);
  put("ts/page/1-a.ts", "window.a = 1;");
  const got = build(root, manifest({ pages: [{ page: "page.html", regions: ["ts/page/1-a.ts"] }] }), { write: true, files: null });
  assert.deepEqual(got.problems, ["page.html: has 2 inline scripts, the manifest names 1"]);
  assert.equal(get("page.html"), PAGE);
});

test("a region whose output holds </script is refused", () => {
  put("page.html", PAGE);
  put("ts/page/1-a.ts", "window.a = \"</script>\";");
  put("ts/page/2-b.ts", "\n  window.b = 2;\n");
  const got = build(root, manifest({ pages: [{ page: "page.html", regions: ["ts/page/1-a.ts", "ts/page/2-b.ts"] }] }),
                    { write: true, files: null });
  assert.match(got.problems.join(), /<\/script/);
  assert.equal(get("page.html"), PAGE);
});

test("the manifest's own mistakes are problems", () => {
  put("ts/a.ts", "const a = 1;\n");
  put("ts/c.cts", "const c = 1;\n");
  const twice = build(root, manifest({ outputs: [{ source: "ts/a.ts", output: "src/a.js" }, { source: "ts/a.ts", output: "src/b.js" }] }),
                      { write: false, files: null });
  assert.match(twice.problems.join(), /ts\/a\.ts: listed twice/);
  const wrong = build(root, manifest({ outputs: [{ source: "ts/c.cts", output: "src/c.js" }] }), { write: false, files: null });
  assert.match(wrong.problems.join(), /the output of a \.cts source ends in \.cjs/);
  const dts = build(root, manifest({ outputs: [{ source: "ts/t.d.ts", output: "src/t.js" }] }), { write: false, files: null });
  assert.match(dts.problems.join(), /a source is a \.ts, \.cts or \.mts file/);
});

test("the coverage report lists tracked javascript and inline scripts with no source; strict makes each a problem", () => {
  put("ts/a.ts", "const a = 1;\n");
  put("src/a.js", "const a = 1;\n");
  put("src/b.js", "const b = 1;\n");
  put("vendor/v.js", "v();\n");
  put("page.html", PAGE);
  put("tests/t.test.cjs", "\n");
  const files = ["ts/a.ts", "src/a.js", "src/b.js", "vendor/v.js", "page.html", "tests/t.test.cjs"];
  const m = manifest({ outputs: [{ source: "ts/a.ts", output: "src/a.js" }], vendored: ["vendor/v.js"] });
  const got = build(root, m, { write: false, files });
  assert.deepEqual(got.notConverted, ["src/b.js", "page.html#1", "page.html#2", "tests/t.test.cjs"]);
  assert.deepEqual(got.problems, []);
  const strict = build(root, { ...m, coverage: "strict" }, { write: false, files });
  assert.equal(strict.problems.length, 4);
});

test("strict coverage lets a pending file wait and nothing else, and a pending file converted or gone comes off the list", () => {
  put("ts/a.ts", "const a = 1;\n");
  put("src/a.js", "const a = 1;\n");
  put("src/b.js", "const b = 1;\n");
  put("tests/t.test.cjs", "\n");
  const files = ["ts/a.ts", "src/a.js", "src/b.js", "tests/t.test.cjs"];
  const m = manifest({ outputs: [{ source: "ts/a.ts", output: "src/a.js" }], coverage: "strict",
                       pending: { why: "its step cannot run yet", files: ["tests/t.test.cjs"] } });
  const got = build(root, m, { write: false, files });
  assert.deepEqual(got.problems, ["src/b.js: javascript with no typescript source"]);
  assert.equal(got.pending, 1);
  const stale = build(root, { ...m, pending: { why: "", files: ["tests/t.test.cjs", "src/a.js", "tests/gone.test.cjs"] } },
                      { write: false, files });
  assert.deepEqual(stale.problems.slice(1), [
    "src/a.js: is pending in the manifest, but it is converted or gone; take it off the list",
    "tests/gone.test.cjs: is pending in the manifest, but it is converted or gone; take it off the list",
  ]);
  const report = build(root, { ...m, coverage: "report" }, { write: false, files });
  assert.deepEqual(report.problems, [], "the pending list is read only with strict coverage");
});

test("--compare erases a source and compares it with a file or a page's inline script as git holds it", () => {
  put("ts/a.ts", "const a: number = 1;\n");
  put("ts/1-a.ts", "window.a = 1 as number;");
  const show = (commit: string, rel: string) => {
    assert.equal(commit, "BASE");
    return rel === "page.html" ? PAGE : "const a = 1;\n";
  };
  assert.equal(compare(path.join(root, "ts/a.ts"), "BASE:src/a.js", show).identical, true);
  assert.equal(compare(path.join(root, "ts/1-a.ts"), "BASE:page.html#1", show).identical, true);
  const off = compare(path.join(root, "ts/1-a.ts"), "BASE:page.html#2", show);
  assert.equal(off.identical, false);
  assert.equal(off.line, 1);
});

test("--same-program says a source that had to add parentheses erases to the same program, and where", () => {
  put("ts/log.ts", "const f = 1;\nlog.attach = (send: (text: string) => void) => {\n  sink = send;\n};\n");
  const show = () => "const f = 1;\nlog.attach = send => {\n  sink = send;\n};\n";
  assert.deepEqual(sameAs(path.join(root, "ts/log.ts"), "BASE:src/log.js", show), { same: true, at: null, lines: [2] });
  put("ts/log.ts", "const f = 2;\nlog.attach = (send: (text: string) => void) => {\n  sink = send;\n};\n");
  assert.equal(sameAs(path.join(root, "ts/log.ts"), "BASE:src/log.js", show).same, false);
});
