// the port's own tests, on scratch sources in .scratch/ beside this file (ignored by
// git, removed after each test), with the two sides' outputs handed in as git would
// show them: what changed is found entry by entry and page region by region, a
// typed source takes a change made to its javascript and keeps its types, a change
// to a typed line is a conflict, a page whose inline scripts changed in number is
// left for the hand, and a clean port erases to exactly what arrived
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { merge, plan, port, type Show } from "./port.mts";
import type { Manifest } from "./build.mts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
let root = "";

beforeEach(() => {
  root = path.join(HERE, ".scratch", `port-${process.pid}-${Date.now()}`);
  fs.mkdirSync(root, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function put(rel: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
}
const get = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const manifest = (m: Partial<Manifest>): Manifest => ({ outputs: [], pages: [], vendored: [], ...m });
// the two sides as git would show them: a file per commit, null where it has none
const sides = (files: Record<string, Record<string, string>>): Show => (commit, rel) => files[commit]?.[rel] ?? null;
const scratch = () => path.join(root, ".merge");

const BASE_JS = [
  "function add(a, b){",
  "  return a + b;",
  "}",
  "",
  "function twice(x){",
  "  return add(x, x);",
  "}",
  "",
].join("\n");
const OURS_TS = BASE_JS.replace("function add(a, b){", "function add(a: number, b: number): number{")
                       .replace("function twice(x){", "function twice(x: number): number{");

test("the plan names each output and region that changed, what went, and a page to map by hand", () => {
  const PAGE = "<p>a</p>\n<script>\nvar a = 1;\n</script>\n<script>var b = 2;</script>\n";
  const show = sides({
    BASE: { "src/a.js": "a\n", "src/b.js": "b\n", "src/c.js": "c\n", "page.html": PAGE, "two.html": PAGE },
    THEIRS: { "src/a.js": "a2\n", "src/b.js": "b\n", "page.html": PAGE.replace("var b = 2;", "var b = 3;"),
              "two.html": PAGE + "<script>var c = 3;</script>\n" },
  });
  const m = manifest({
    outputs: [{ source: "ts/a.ts", output: "src/a.js" }, { source: "ts/b.ts", output: "src/b.js" },
              { source: "ts/c.ts", output: "src/c.js" }, { source: "ts/d.ts", output: "src/d.js" }],
    pages: [{ page: "page.html", regions: ["ts/page/1-a.ts", "ts/page/2-b.ts"] },
            { page: "two.html", regions: ["ts/two/1-a.ts", "ts/two/2-b.ts"] }],
  });
  const p = plan(m, "BASE", "THEIRS", show);
  assert.deepEqual(p.ports.map(e => [e.source, e.output, e.base, e.theirs, e.html]),
                   [["ts/a.ts", "src/a.js", "a\n", "a2\n", false], ["ts/page/2-b.ts", "page.html#2", "var b = 2;", "var b = 3;", true]]);
  assert.deepEqual(p.gone, [{ source: "ts/c.ts", output: "src/c.js" }], "an output gone on the other side");
  assert.deepEqual(p.byHand, [{ page: "two.html", regions: 2, base: 2, theirs: 3 }]);
});

test("a typed source takes a change made to its javascript elsewhere, keeps its types, and erases to it", () => {
  const theirs = BASE_JS + "function thrice(x){\n  return add(add(x, x), x);\n}\n";
  const merged = merge(OURS_TS, BASE_JS, theirs, scratch());
  assert.equal(merged.conflicts, 0);
  assert.equal(merged.text, OURS_TS + "function thrice(x){\n  return add(add(x, x), x);\n}\n");
  assert.deepEqual(fs.readdirSync(scratch()), [], "the merge's own files are removed");
});

test("a change to a line the source typed is a conflict, marked in the source", () => {
  const theirs = BASE_JS.replace("function add(a, b){", "function add(a, b, c){").replace("return a + b;", "return a + b + (c || 0);");
  const merged = merge(OURS_TS, BASE_JS, theirs, scratch());
  assert.equal(merged.conflicts, 1);
  assert.match(merged.text, /<<<<<<< ours \(typescript\)\nfunction add\(a: number, b: number\): number\{\n/);
  assert.match(merged.text, />>>>>>> theirs\n/);
});

test("a change on the line next to a typed one is a conflict too, as git merges", () => {
  const theirs = BASE_JS.replace("  return add(x, x);", "  return add(x, x) || 0;");
  assert.equal(merge(OURS_TS, BASE_JS, theirs, scratch()).conflicts, 1);
});

test("a port writes each merged source and says whether it erases to what arrived", () => {
  put("ts/a.ts", OURS_TS);
  put("ts/page/1-a.ts", "\nvar a: number = 1;\n\nvar c = 2;\n");
  const theirs = BASE_JS + "function thrice(x){\n  return add(add(x, x), x);\n}\n";
  const show = sides({
    BASE: { "src/a.js": BASE_JS, "page.html": "<script>\nvar a = 1;\n\nvar c = 2;\n</script>\n" },
    THEIRS: { "src/a.js": theirs, "page.html": "<script>\nvar a = 1;\n\nvar c = 3;\n</script>\n" },
  });
  const m = manifest({ outputs: [{ source: "ts/a.ts", output: "src/a.js" }],
                       pages: [{ page: "page.html", regions: ["ts/page/1-a.ts"] }] });
  const p = plan(m, "BASE", "THEIRS", show);
  const dry = port(root, p, { write: false, scratch: scratch() });
  assert.deepEqual(dry.map(r => [r.output, r.status, r.erasesToTheirs]), [["src/a.js", "clean", true], ["page.html#1", "clean", true]]);
  assert.equal(get("ts/a.ts"), OURS_TS, "a dry port writes nothing");
  port(root, p, { write: true, scratch: scratch() });
  assert.equal(get("ts/a.ts"), OURS_TS + "function thrice(x){\n  return add(add(x, x), x);\n}\n");
  assert.equal(get("ts/page/1-a.ts"), "\nvar a: number = 1;\n\nvar c = 3;\n");
});

test("a port whose source erases to something else says where, and a missing source is named", () => {
  // ours carries a change of its own on that line: the merge is clean, the erasure is not theirs
  put("ts/a.ts", OURS_TS.replace("  return a + b;", "  return (a + b);"));
  const theirs = BASE_JS + "// more\n";
  const show = sides({ BASE: { "src/a.js": BASE_JS, "src/b.js": "b\n" }, THEIRS: { "src/a.js": theirs, "src/b.js": "b2\n" } });
  const m = manifest({ outputs: [{ source: "ts/a.ts", output: "src/a.js" }, { source: "ts/b.ts", output: "src/b.js" }] });
  const got = port(root, plan(m, "BASE", "THEIRS", show), { write: true, scratch: scratch() });
  assert.equal(got[0].status, "clean");
  assert.equal(got[0].erasesToTheirs, false);
  assert.match(got[0].differs ?? "", /^line 2: /);
  assert.deepEqual(got[1], { source: "ts/b.ts", output: "src/b.js", status: "missing source" });
});
