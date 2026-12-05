// the eraser's own tests: each deletion gives back the javascript it was written
// from, each refusal names its place, and the checks catch what deletion alone
// would get wrong. the four fixtures are real files of this repository, typed by
// adding type syntax only, which must come back byte for byte
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crossCheck, erase, eraseChecked, Refused, sameProgram } from "./erase.mts";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "test", "fixtures");

// [typescript, the javascript it must erase to, file name]
const DELETIONS: [string, string, string?][] = [
  ["let a: number = 1;\n", "let a = 1;\n"],
  ["let b: string;\n", "let b;\n"],
  ["let c!: string;\n", "let c;\n"],
  ["const { x, y }: Point = p;\n", "const { x, y } = p;\n"],
  ["function f(a: number, b?: string, c: T = d, ...rest: unknown[]) {}\n", "function f(a, b, c = d, ...rest) {}\n"],
  ["function g(a?) {}\n", "function g(a) {}\n"],
  ["function h(): void {}\n", "function h() {}\n"],
  ["function is(x): x is string { return true; }\n", "function is(x) { return true; }\n"],
  ["const k = (a: number): number => a;\n", "const k = (a) => a;\n"],
  ["const l = function (a: A): B { return a; };\n", "const l = function (a) { return a; };\n"],
  ["try {} catch (e: any) {}\n", "try {} catch (e) {}\n"],
  ["x = y as T;\n", "x = y;\n"],
  ["x = y as unknown as T;\n", "x = y;\n"],
  ["x = y satisfies T;\n", "x = y;\n"],
  ["x = y!.z!;\n", "x = y.z;\n"],
  ["x = [1, 2] as const;\n", "x = [1, 2];\n"],
  ["f<T>(x);\n", "f(x);\n"],
  ["new Map<string, Array<number>>();\n", "new Map();\n"],
  ["tag<T>`a${b}c`;\n", "tag`a${b}c`;\n"],
  ["const g2 = f<string>;\n", "const g2 = f;\n"],
  ["function id<T>(v: T): T { return v; }\n", "function id(v) { return v; }\n"],
  ["const id2 = <T,>(v: T) => v;\n", "const id2 = (v) => v;\n"],
  ["function t(this: Window, a) {}\n", "function t(a) {}\n"],
  ["function u(this: Window) {}\n", "function u() {}\n"],
  ["class A<T> extends B<T> implements C, D {}\n", "class A extends B {}\n"],
  ["class E extends Base {\n  private a = 1;\n  public static b = 2;\n  protected c() {}\n  readonly d: number = 4;\n  override e() {}\n}\n",
   "class E extends Base {\n  a = 1;\n  static b = 2;\n  c() {}\n  d = 4;\n  e() {}\n}\n"],
  ["class F {\n  x?: number;\n  y!: string;\n  z?;\n  m?() {}\n  get v(): number { return 1; }\n  set v(n: number) {}\n}\n",
   "class F {\n  x;\n  y;\n  z;\n  m() {}\n  get v() { return 1; }\n  set v(n) {}\n}\n"],
  ["class G {\n  declare win: Electron.BrowserWindow;\n  declare count: number;\n  constructor(w: W) { this.win = w; }\n}\n",
   "class G {\n  constructor(w) { this.win = w; }\n}\n"],
  ["const { a }: import(\"./a\").Api = require(\"./a\");\nmodule.exports = { a } satisfies Api;\nexport type Api = { a: typeof a };\n",
   "const { a } = require(\"./a\");\nmodule.exports = { a };\n"],
  ["const o = { m(a: number): string { return \"\"; } };\n", "const o = { m(a) { return \"\"; } };\n"],
  ["import fs from \"node:fs\";\nexport const n: number = 1;\nexport default function main(a: string): void {}\n",
   "import fs from \"node:fs\";\nexport const n = 1;\nexport default function main(a) {}\n", "x.mts"],
  ["const t2: `a${string}` = `a${b}`;\n", "const t2 = `a${b}`;\n"],
  ["if (a < b) c = /x>y/.test(d as string);\n", "if (a < b) c = /x>y/.test(d);\n"],
];

test("each deletion gives back the javascript", () => {
  for (const [source, expected, name] of DELETIONS) {
    const fileName = name ?? "x.ts";
    assert.equal(eraseChecked(source, fileName), expected, source);
  }
});

// [typescript, a word the refusal must hold, file name]
const REFUSALS: [string, RegExp, string?][] = [
  ["enum E { A }\n", /enum/],
  ["const enum E { A }\n", /enum/],
  ["namespace N { export const a = 1; }\n", /namespace/],
  ["declare namespace N { const a: number; }\n", /namespace/],
  ["class C { constructor(private x: number) {} }\n", /parameter property/],
  ["class C { constructor(readonly x) {} }\n", /parameter property/],
  ["import fs = require(\"node:fs\");\n", /import =/],
  ["module.exports = 1;\nexport = 1;\n", /export =/],
  ["const x = <string>y;\n", /<T>x/],
  ["@dec class C {}\n", /decorator/],
  ["class C { @dec m() {} }\n", /decorator/],
  ["abstract class C {}\n", /abstract/],
  ["interface I { a: number }\n", /interface/],
  ["type T = number;\nconst a = 1;\n", /type alias/],
  ["export type Api = { a: number };\nconst a = 1;\n", /type alias/],
  ["declare const a: number;\n", /declare statement/],
  ["declare function f(): void;\n", /declare statement/],
  ["import type { A } from \"./a\";\n", /type-only import/, "x.mts"],
  ["import { type A, b } from \"./a\";\n", /type-only import/, "x.mts"],
  ["export type { A } from \"./a\";\n", /type-only export/, "x.mts"],
  ["import fs from \"node:fs\";\n", /only for \.mts/],
  ["export const a = 1;\n", /only for \.mts/],
  ["function f(a: string): void;\nfunction f(a) {}\n", /overload/],
  ["class C { m(): void;\n  m() {} }\n", /overload/],
  ["class C { [key: string]: number }\n", /index signature/],
  ["class C {\n  declare a: number; b = 1;\n}\n", /line to itself/],
  ["class C {\n  x = 1; declare a: number;\n}\n", /line to itself/],
  ["class C {\n  declare a: number; // a note\n}\n", /line to itself/],
  ["class C {\n  declare a: {\n    b: number;\n  };\n}\n", /one line/],
  ["let a: {\n  b: number;\n} = c;\n", /stay on its line/],
  ["function f(a: {\n  b: number }) {}\n", /stay on its line/],
  ["const a = 1;\r\nconst b = 2;\r\n", /carriage return/],
  ["const a = ;\n", /does not parse/],
];

test("each refusal says why and where", () => {
  for (const [source, why, name] of REFUSALS) {
    assert.throws(() => erase(source, name ?? "x.ts"), (e: unknown) => e instanceof Refused && why.test((e as Error).message),
                  source);
  }
});

test("a refusal names the file, line and column", () => {
  assert.throws(() => erase("const a = 1;\n\n  enum E { A }\n", "dir/x.ts"), /dir\/x\.ts:3:3: an enum/);
});

test("declaration files and other names are never erased", () => {
  assert.throws(() => erase("declare const a: number;\n", "x.d.ts"), /declaration file is never erased/);
  assert.throws(() => erase("const a = 1;\n", "x.js"), /only \.ts, \.cts and \.mts/);
});

test("a removed line before a line starting with ( [ or a template is caught by the checks", () => {
  // the eraser deletes the declare field's line; the next member then joins the one
  // before it (x = b[k] = 1), which the source did not say
  const source = "class A {\n  x = b\n  declare y: number\n  [k] = 1\n}\n";
  assert.throws(() => eraseChecked(source, "x.ts"), /syntax tree differs/);
  // and a removed type line with ( or a template after it, given to the checks as
  // a deleting eraser would write it: amaro puts a ; there, so the tokens differ too
  for (const [ts, js] of [["const a = b\ntype T = number\n(c || d).run()\n", "const a = b\n(c || d).run()\n"],
                          ["const a = b\ninterface X {}\n`t`.length\n", "const a = b\n`t`.length\n"]]) {
    const problems = crossCheck(ts, js, "x.ts").join("\n");
    assert.match(problems, /tokens differ from amaro's/);
    assert.match(problems, /syntax tree differs/);
  }
});

test("the checks catch an output that is not the source's program", () => {
  assert.match(crossCheck("const a: number = 1;\n", "const a = 2;\n", "x.ts").join("\n"), /tokens differ.*syntax tree differs/s);
  assert.match(crossCheck("const a = 1;\n", "const a = ;\n", "x.ts").join("\n"), /does not parse as javascript/);
});

test("an output for a page may not hold </script", () => {
  const source = "const s: string = \"</script>\";\n";
  assert.equal(eraseChecked(source, "x.ts"), "const s = \"</script>\";\n");
  assert.throws(() => eraseChecked(source, "x.ts", { html: true }), /<\/script/);
});

test("parentheses alone leave the program the same; anything else does not", () => {
  const same = sameProgram("log.attach = send => {\n  sink = send;\n};\n", "log.attach = (send) => {\n  sink = send;\n};\n", "x.ts");
  assert.deepEqual(same, { same: true, at: null, lines: [1] });
  assert.equal(sameProgram("x = a + b * c;\n", "x = a + (b * c);\n", "x.ts").same, true);
  assert.equal(sameProgram("x = (a + b) * c;\n", "x = a + b * c;\n", "x.ts").same, false);
  assert.equal(sameProgram("f(send => 1);\n", "f(sent => 1);\n", "x.ts").same, false);
});

test("the four fixtures come back byte for byte", () => {
  const names = ["floor", "window-state", "leave-question", "card-logic-head"];
  for (const name of names) {
    const source = fs.readFileSync(path.join(FIXTURES, `${name}.ts.txt`), "utf8");
    const original = fs.readFileSync(path.join(FIXTURES, `${name}.js.txt`), "utf8");
    assert.notEqual(source, original, `${name}: the fixture carries no types`);
    assert.equal(eraseChecked(source, `${name}.ts`), original, name);
  }
});
