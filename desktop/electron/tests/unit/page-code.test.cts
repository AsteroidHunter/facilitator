// the page code the app keeps as text and runs in a page: the board window's refit after
// full screen (board-window.js's refitScript, through executeJavaScript), the terminal
// panel's read of the board's lane (terminal-panel.js's LANE_SCRIPT) and every shared
// probe (desktop/shared/probes, read as text by the app's test hooks and the driver
// tests). the type checker never sees inside a string, so this checks that each one
// parses as javascript. it is compiled, never run. electron is a stand-in, so the two
// modules load in plain node: of it, only terminal-panel.js reads app.isPackaged as it loads
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");

const ELECTRON = require.resolve("electron");
require.cache[ELECTRON] = { id: ELECTRON, filename: ELECTRON, loaded: true, exports: { app: { isPackaged: false } } } as NodeJS.Module;
const { refitScript }: import("../../ts/board-window").Api = require("../../src/board-window");
const { LANE_SCRIPT }: import("../../ts/terminal-panel").Api = require("../../src/terminal-panel");
const PROBES = path.join(__dirname, "..", "..", "..", "shared", "probes");

// the code compiled as the script executeJavaScript and page.evaluate run, or the
// syntax error that stops it, with where it is
function parseError(code: string, name: string){
  try {
    new vm.Script(code, { filename: name });
    return null;
  } catch (e) {
    return e instanceof SyntaxError ? `${name}: ${e.message}\n${String(e.stack).split("\n").slice(0, 3).join("\n")}` : String(e);
  }
}

test("the board window's refit script parses, for a whole and a fractional height", () => {
  for (const height of [900, 812.5]) assert.equal(parseError(refitScript(height), `refitScript(${height})`), null);
});

test("the terminal panel's lane script parses", () => {
  assert.equal(parseError(LANE_SCRIPT, "LANE_SCRIPT"), null);
});

test("every shared probe parses", () => {
  const names = fs.readdirSync(PROBES).filter(name => name.endsWith(".js")).sort();
  assert.ok(names.length > 0, "no probe in " + PROBES);
  const errors = names.map(name => parseError(fs.readFileSync(path.join(PROBES, name), "utf8"), name)).filter(Boolean);
  assert.deepEqual(errors, []);
});
