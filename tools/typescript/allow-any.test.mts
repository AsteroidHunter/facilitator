// the explicit any allowlist's own tests: an any on a listed line passes wherever the
// line has moved to, and an unlisted any, an entry that matches nothing and an entry with
// no reason are each reported
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAny } from "./allow-any.mts";

const LIST = [{ file: "a.ts", text: "x as any", why: "a flag sorted by subtraction" }];

test("an any on a listed line passes, wherever the line has moved to", () => {
  assert.deepEqual(checkAny([{ file: "a.ts", line: 40, text: "  const y = x as any;" }], LIST),
                   { allowed: 1, notAllowed: [], unused: [], noReason: [] });
});

test("an unlisted any, an entry that matches nothing and an entry with no reason are reported", () => {
  const got = checkAny([{ file: "b.ts", line: 3, text: "let z: any = 1;" }, { file: "a.ts", line: 9, text: "const w: any = 2;" }],
                       [...LIST, { file: "c.ts", text: "y: any", why: " " }]);
  assert.deepEqual(got.notAllowed, ["b.ts:3 let z: any = 1;", "a.ts:9 const w: any = 2;"]);
  assert.deepEqual(got.unused, ["a.ts: x as any", "c.ts: y: any"]);
  assert.deepEqual(got.noReason, ["c.ts: y: any"]);
});
