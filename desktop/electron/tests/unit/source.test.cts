// the fingerprints facilitator restart compares (scripts/source.mjs), over a
// temporary checkout: an edit to the app's code changes source, one to the board or
// to the app's tests and docs does not, the lockfile has its own, and the version
// in the two package files counts for neither: the build stamps the board's label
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
    "app/server.py": "server", "app/index.html": "v0.2.461", "app/assets/m-icon-phone-512.png": "mark",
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
                        "app/assets/m-icon-phone-512.png"]) {
      fs.appendFileSync(path.join(root, name), " changed");
      const now = fingerprint(root).source;
      assert.notEqual(now, last, `${name} did not change the app's source`);
      last = now;
    }
    fs.writeFileSync(path.join(root, "desktop/electron/src/added.js"), "new");
    assert.notEqual(fingerprint(root).source, last, "a new file in src/ did not count");
    const packages = fingerprint(root).packages;
    // the package files are read as JSON (their version left out), so an edit is a changed value
    fs.writeFileSync(path.join(root, "desktop/electron/package-lock.json"), "{\"v\": 2}");
    assert.notEqual(fingerprint(root).packages, packages);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the bundled Python's three requirements files count in source; the rest of the board still does not", async () => {
  const { SOURCE, fingerprint } = await import(MODULE);
  const wanted = ["app/requirements.txt", "app/build-constraints.txt", "desktop/electron/scripts/requirements-x64.txt"];
  for (const name of wanted) assert.ok(SOURCE.includes(name), `${name} is not fingerprinted`);
  const root = checkout();
  try {
    for (const name of wanted) {
      fs.mkdirSync(path.join(root, path.dirname(name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), "pinned==1.0 --hash=sha256:" + "0".repeat(64) + "\n");
    }
    let last = fingerprint(root).source;
    for (const name of wanted) {
      fs.appendFileSync(path.join(root, name), "another==2.0\n");
      const now = fingerprint(root).source;
      assert.notEqual(now, last, `${name} did not change the app's source`);
      last = now;
    }
    // the rest of the board still does not
    fs.appendFileSync(path.join(root, "app/server.py"), " changed");
    assert.equal(fingerprint(root).source, last, "app/server.py changed the app's source");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a new version in package.json or the lockfile changes neither fingerprint; any other edit there does", async () => {
  const { fingerprint } = await import(MODULE);
  const root = checkout();
  const manifest = path.join(root, "desktop/electron/package.json");
  const lock = path.join(root, "desktop/electron/package-lock.json");
  const write = (version: string, dependency: string) => {
    fs.writeFileSync(manifest, JSON.stringify({ name: "app", version, dependencies: { pty: dependency } }, null, 2) + "\n");
    fs.writeFileSync(lock, JSON.stringify({
      name: "app", version, lockfileVersion: 3,
      packages: { "": { name: "app", version, dependencies: { pty: dependency } }, "node_modules/pty": { version: dependency } },
    }, null, 2) + "\n");
  };
  try {
    write("0.3.77", "1.1.0");
    const first = fingerprint(root);
    assert.match(first.packages, /^[0-9a-f]{64}$/);
    write("0.3.80", "1.1.0");
    assert.deepEqual(fingerprint(root), first, "a new version changed a fingerprint");
    // the version of a package the app depends on is not the app's own
    write("0.3.80", "1.2.0");
    const moved = fingerprint(root);
    assert.notEqual(moved.source, first.source, "a new dependency did not change source");
    assert.notEqual(moved.packages, first.packages, "a new dependency did not change packages");
    // a file that is not JSON counts whole, and a missing lockfile has no fingerprint
    fs.writeFileSync(lock, "not json");
    const odd = fingerprint(root);
    assert.match(odd.packages, /^[0-9a-f]{64}$/);
    fs.rmSync(lock);
    assert.equal(fingerprint(root).packages, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the build stamps the board's label, so the version in package.json is not kept in step with it", () => {
  // the packager writes appVersion into the archive's package.json; the build checks it
  // against the label it read from the board's page
  const build = fs.readFileSync(path.resolve(__dirname, "..", "..", "scripts", "build.mjs"), "utf8");
  assert.match(build, /appVersion: VERSION,/);
  assert.match(build, /results\.version = packaged === VERSION;/);
  // and the label is read from the board's page, never from this project's package.json
  assert.match(build, /readFileSync\(path\.join\(WORKTREE, "app", "index\.html"\)/);
  assert.doesNotMatch(build, /readFileSync\([^)]*package\.json/);
});
