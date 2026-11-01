// the fingerprints facilitator restart compares (scripts/source.mjs), over a
// temporary checkout: an edit to the app's code changes source, one to the board or
// to the app's tests and docs does not, and the lockfile has its own
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { test }: typeof import("node:test") = require("node:test");

const MODULE = pathToFileURL(path.resolve(__dirname, "..", "..", "scripts", "source.mjs")).href;

function checkout() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "source-test-"));
  const files = {
    "desktop/electron/package.json": "{}", "desktop/electron/package-lock.json": "{\"v\": 1}",
    "desktop/electron/src/main.js": "main", "desktop/electron/src/pure/quit-order.js": "order",
    "desktop/electron/scripts/build.mjs": "build", "desktop/electron/README.md": "readme",
    "desktop/electron/tests/smoke.test.cjs": "test", "desktop/shared/board_guard.py": "guard",
    "desktop/shared/terminal/terminal.js": "terminal", "desktop/shared/README.md": "shared readme",
    "app/server.py": "server", "app/index.html": "v0.2.461", "app/assets/m-icon-512.png": "mark",
  };
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

test("the app's code changes source; the board, the tests and the docs do not", async () => {
  const { fingerprint } = await import(MODULE);
  const root = checkout();
  try {
    const first = fingerprint(root);
    assert.match(first.source, /^[0-9a-f]{64}$/);
    assert.deepEqual(fingerprint(root), first, "the same files give the same fingerprints");
    for (const name of ["app/server.py", "app/index.html", "desktop/electron/README.md",
                        "desktop/electron/tests/smoke.test.cjs", "desktop/shared/README.md"]) {
      fs.appendFileSync(path.join(root, name), " changed");
      assert.equal(fingerprint(root).source, first.source, `${name} changed the app's source`);
    }
    let last = first.source;
    for (const name of ["desktop/electron/src/pure/quit-order.js", "desktop/electron/scripts/build.mjs",
                        "desktop/shared/board_guard.py", "desktop/shared/terminal/terminal.js",
                        "app/assets/m-icon-512.png"]) {
      fs.appendFileSync(path.join(root, name), " changed");
      const now = fingerprint(root).source;
      assert.notEqual(now, last, `${name} did not change the app's source`);
      last = now;
    }
    fs.writeFileSync(path.join(root, "desktop/electron/src/added.js"), "new");
    assert.notEqual(fingerprint(root).source, last, "a new file in src/ did not count");
    const packages = fingerprint(root).packages;
    fs.appendFileSync(path.join(root, "desktop/electron/package-lock.json"), " ");
    assert.notEqual(fingerprint(root).packages, packages);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
