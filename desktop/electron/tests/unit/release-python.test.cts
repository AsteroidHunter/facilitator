// the release build's Python: the pin table for both chips (scripts/python.mjs), the
// check on a downloaded file, the Intel copy's libraries against the board's, and the
// --arch option (scripts/env.mjs). nothing here downloads or builds
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { test }: typeof import("node:test") = require("node:test");

const SCRIPTS = path.resolve(__dirname, "..", "..", "scripts");
const PYTHON = pathToFileURL(path.join(SCRIPTS, "python.mjs")).href;
const ENV = pathToFileURL(path.join(SCRIPTS, "env.mjs")).href;
const BOARD_REQUIREMENTS = path.resolve(__dirname, "..", "..", "..", "..", "app", "requirements.txt");

// a requirements file as {name==version: [hashes]}
function pins(file: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let current = "";
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const named = /^([A-Za-z0-9_.-]+==[^\s\\]+)/.exec(line);
    if (named) { current = named[1]; out[current] = []; }
    const hash = /--hash=sha256:([0-9a-f]{64})/.exec(line);
    if (hash && current) out[current].push(hash[1]);
  }
  return out;
}

test("each chip has one pinned build of Python 3.14 from one release, with its own SHA-256", async () => {
  const { PINS, PYTHON_BUILD, PYTHON_RELEASE, PYTHON_MINOR } = await import(PYTHON);
  assert.deepEqual(Object.keys(PINS).sort(), ["arm64", "x64"]);
  assert.equal(PYTHON_MINOR, "3.14");
  assert.ok(PYTHON_BUILD.startsWith("3.14."));
  const triples = { arm64: "aarch64-apple-darwin", x64: "x86_64-apple-darwin" };
  for (const chip of ["arm64", "x64"] as const) {
    const pin = PINS[chip];
    assert.equal(pin.triple, triples[chip]);
    assert.equal(pin.file, `cpython-${PYTHON_BUILD}+${PYTHON_RELEASE}-${triples[chip]}-install_only_stripped.tar.gz`);
    assert.equal(pin.url, `https://github.com/astral-sh/python-build-standalone/releases/download/${PYTHON_RELEASE}/` +
                          `cpython-${PYTHON_BUILD}%2B${PYTHON_RELEASE}-${triples[chip]}-install_only_stripped.tar.gz`);
    assert.match(pin.sha256, /^[0-9a-f]{64}$/);
  }
  assert.notEqual(PINS.arm64.sha256, PINS.x64.sha256);
});

test("a download is accepted only when its SHA-256 is the pin's", async () => {
  const { matchesPin, sha256Of } = await import(PYTHON);
  const bytes = Buffer.from("not a python");
  const pin = { triple: "t", file: "f", url: "u", sha256: sha256Of(bytes) };
  assert.equal(matchesPin(bytes, pin), true);
  assert.equal(matchesPin(Buffer.from("not a pythoN"), pin), false);
  assert.equal(matchesPin(Buffer.alloc(0), pin), false);
});

test("the Intel libraries differ from the board's in cryptography alone, and every line is pinned with a hash", async () => {
  const { REQUIREMENTS } = await import(PYTHON);
  assert.equal(REQUIREMENTS.arm64, BOARD_REQUIREMENTS);
  const board = pins(BOARD_REQUIREMENTS);
  const intel = pins(REQUIREMENTS.x64);
  for (const table of [board, intel]) {
    assert.ok(Object.keys(table).length >= 8);
    for (const [name, hashes] of Object.entries(table)) assert.ok(hashes.length > 0, `${name} has no hash`);
  }
  const differ = [...new Set([...Object.keys(board), ...Object.keys(intel)])]
    .filter(name => JSON.stringify(board[name]) !== JSON.stringify(intel[name]))
    .map(name => name.split("==")[0]);
  assert.deepEqual([...new Set(differ)], ["cryptography"]);
});

test("the libraries install with every file and every build tool checked against a listed fingerprint", async () => {
  const { installArgs, BUILD_CONSTRAINTS, REQUIREMENTS } = await import(PYTHON);
  assert.equal(BUILD_CONSTRAINTS, path.join(path.dirname(BOARD_REQUIREMENTS), "build-constraints.txt"));
  const tools = pins(BUILD_CONSTRAINTS);
  assert.ok(Object.keys(tools).some(name => name.startsWith("setuptools==")), "setuptools, which builds http-ece, is not pinned");
  for (const [name, hashes] of Object.entries(tools)) assert.ok(hashes.length > 0, `${name} has no hash`);
  for (const chip of ["arm64", "x64"] as const) {
    const args: string[] = installArgs("/runner/python3.14", "/target", chip);
    assert.deepEqual(args.slice(0, 3), ["pip", "install", "--no-config"]);
    for (const flag of ["--require-hashes", "--require-build-hashes"]) assert.ok(args.includes(flag), `${chip}: no ${flag}`);
    assert.equal(args[args.indexOf("--build-constraints") + 1], BUILD_CONSTRAINTS);
    assert.equal(args[args.indexOf("-r") + 1], REQUIREMENTS[chip]);
  }
});

test("--arch names arm64 or x64, arm64 when absent, and nothing else", async () => {
  const { parseArch, CHIPS, DEFAULT_CHIP } = await import(ENV);
  assert.deepEqual(CHIPS, ["arm64", "x64"]);
  assert.equal(DEFAULT_CHIP, "arm64");
  assert.equal(parseArch([]), "arm64");
  assert.equal(parseArch(["--checkout", "/x"]), "arm64");
  assert.equal(parseArch(["--arch", "x64"]), "x64");
  assert.equal(parseArch(["--checkout", "/x", "--arch", "arm64"]), "arm64");
  assert.throws(() => parseArch(["--arch", "i386"]), /arm64 or x64/);
  assert.throws(() => parseArch(["--arch"]), /arm64 or x64/);
});
