// the release build's Python: the pin table for both chips (scripts/python.mjs), the
// check on a downloaded file, the Intel copy's libraries against the board's, the
// --arch option (scripts/env.mjs), and its fingerprint list, written by the signing step
// (scripts/release.mjs, signPython) from the signed files with a stand-in codesign.
// nothing here downloads, builds or signs
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const childProcess: typeof import("node:child_process") = require("node:child_process");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { syncBuiltinESMExports }: typeof import("node:module") = require("node:module");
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

type SysctlAnswer = { status: number | null; stdout?: string; stderr?: string } | undefined;

// hostChip() with a stand-in sysctl: each name answers as given, and one left out is a
// sysctl that did not start (status null, as spawnSync reports it)
async function chipWith(answers: Record<string, SysctlAnswer>): Promise<string> {
  const { hostChip } = await import(PYTHON);
  const real = childProcess.spawnSync;
  (childProcess as { spawnSync: unknown }).spawnSync = (cmd: string, args: string[], ...rest: unknown[]) => {
    if (cmd !== "/usr/sbin/sysctl") return (real as (...all: unknown[]) => unknown)(cmd, args, ...rest);
    assert.equal(args[0], "-in");
    return answers[args[1]] || { status: null, stdout: "", stderr: "" };
  };
  syncBuiltinESMExports();
  try {
    return hostChip();
  } finally {
    (childProcess as { spawnSync: unknown }).spawnSync = real;
    syncBuiltinESMExports();
  }
}

const SAYS = (stdout: string) => ({ status: 0, stdout, stderr: "" });
const NO_TRANSLATION = { "sysctl.proc_translated": SAYS("0\n") };

test("the chip is arm64 when sysctl says 1, even under Rosetta, and x64 when it says 0 or has no such name", async () => {
  assert.equal(await chipWith({ "hw.optional.arm64": SAYS("1\n"), ...NO_TRANSLATION }), "arm64");
  assert.equal(await chipWith({ "hw.optional.arm64": SAYS("0\n"), "sysctl.proc_translated": SAYS("1\n") }), "arm64");
  assert.equal(await chipWith({ "hw.optional.arm64": SAYS("0\n"), ...NO_TRANSLATION }), "x64");
  // an Intel Mac: sysctl -i prints nothing for the names it lacks
  assert.equal(await chipWith({ "hw.optional.arm64": SAYS(""), "sysctl.proc_translated": SAYS("") }), "x64");
  assert.equal(await chipWith({ "hw.optional.arm64": SAYS(""), ...NO_TRANSLATION }), "x64");
});

test("a chip that cannot be read stops the build instead of reading as Intel", async () => {
  const stops = /this Mac's chip could not be read \(sysctl [a-z0-9._]+ gave no clear answer\); try again/;
  // sysctl did not start
  await assert.rejects(chipWith({}), stops);
  await assert.rejects(chipWith({ "hw.optional.arm64": { status: null }, ...NO_TRANSLATION }), stops);
  // sysctl started and failed, or said something that is not 0 or 1
  await assert.rejects(chipWith({ "hw.optional.arm64": { status: 1, stdout: "", stderr: "denied" }, ...NO_TRANSLATION }), stops);
  await assert.rejects(chipWith({ "hw.optional.arm64": SAYS("2\n"), ...NO_TRANSLATION }), stops);
  await assert.rejects(chipWith({ "hw.optional.arm64": SAYS("yes\n"), ...NO_TRANSLATION }), stops);
  // a 0 is not trusted while the Rosetta answer is unreadable: Apple silicon under Rosetta could be behind it
  await assert.rejects(chipWith({ "hw.optional.arm64": SAYS("0\n") }), stops);
  await assert.rejects(chipWith({ "hw.optional.arm64": SAYS("0\n"), "sysctl.proc_translated": SAYS("7\n") }), stops);
});

const RELEASE = pathToFileURL(path.join(SCRIPTS, "release.mjs")).href;
const MACH_O = Buffer.concat([Buffer.from("cffaedfe", "hex"), Buffer.alloc(60, 1)]);
const sha = (bytes: Buffer | string) => crypto.createHash("sha256").update(bytes).digest("hex");

// a stand-in app holding a small Python as the release build carries it: its program and
// library as Mach-O files, a link to the program, a module and its bytecode
function standInApp(): { dir: string; app: string; python: string } {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "release python list ")));
  const app = path.join(dir, "Facilitator.app");
  const python = path.join(app, "Contents", "Resources", "python");
  fs.mkdirSync(path.join(python, "bin"), { recursive: true });
  fs.mkdirSync(path.join(python, "lib", "python3.14", "__pycache__"), { recursive: true });
  fs.writeFileSync(path.join(python, "bin", "python3.14"), MACH_O, { mode: 0o755 });
  fs.symlinkSync("python3.14", path.join(python, "bin", "python3"));
  fs.writeFileSync(path.join(python, "lib", "libpython3.14.dylib"), MACH_O);
  fs.writeFileSync(path.join(python, "lib", "python3.14", "os.py"), "# os\n");
  fs.writeFileSync(path.join(python, "lib", "python3.14", "__pycache__", "os.cpython-314.pyc"), Buffer.from([0x2b, 0x0e, 0x0d, 0x0a, 0, 1]));
  return { dir, app, python };
}

test("the Python's list holds every file's SHA-256 and every link's target, and refuses a link out of it", async () => {
  const { pythonList, PYTHON_LIST, PYTHON_LIST_VERSION, PYTHON_BUILD, PYTHON_RELEASE } = await import(PYTHON);
  const { dir, python } = standInApp();
  try {
    assert.equal(PYTHON_LIST, "python.json");
    assert.equal(PYTHON_LIST_VERSION, `${PYTHON_BUILD}+${PYTHON_RELEASE}`);
    const list = pythonList(python);
    assert.equal(list.version, PYTHON_LIST_VERSION);
    assert.deepEqual(list.files, {
      "bin/python3.14": sha(MACH_O),
      "lib/libpython3.14.dylib": sha(MACH_O),
      "lib/python3.14/__pycache__/os.cpython-314.pyc": sha(Buffer.from([0x2b, 0x0e, 0x0d, 0x0a, 0, 1])),
      "lib/python3.14/os.py": sha("# os\n"),
    });
    assert.deepEqual(list.links, { "bin/python3": "python3.14" });
    for (const [name, target] of [["bin/abs", "/usr/bin/python3"], ["bin/out", "../../elsewhere"]]) {
      fs.symlinkSync(target, path.join(python, name));
      assert.throws(() => pythonList(python), /outside the Python/, name);
      fs.rmSync(path.join(python, name));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the Python is signed file by file first, then its list is written from the signed files, which the check reads back", async () => {
  const { signPython, codesignArgs, pythonListMatches, insidePython, PYTHON_LIST_FILE } = await import(RELEASE);
  const { dir, app, python } = standInApp();
  try {
    const calls: string[][] = [];
    // signing rewrites a Mach-O file: the stand-in adds bytes to it, as a signature would
    const codesign = (args: string[]) => {
      calls.push(args);
      fs.appendFileSync(args[args.length - 1], "signed");
      return { status: 0, out: "" };
    };
    const said = signPython(app, { identity: "", keychain: "" }, false, { none: "/none.plist", python: "/python.plist" }, codesign);
    assert.deepEqual(said, { mach_o_files: 2, files: 4, links: 1 });
    assert.deepEqual(calls.map(args => path.relative(python, args[args.length - 1])).sort(), ["bin/python3.14", "lib/libpython3.14.dylib"]);
    const program = calls.find(args => args[args.length - 1].endsWith("python3.14"))!;
    assert.deepEqual(program, codesignArgs(path.join(python, "bin", "python3.14"), { identity: "", keychain: "" }, false, "/python.plist"));
    assert.deepEqual(program.slice(0, -1), ["--sign", "-", "--force", "--timestamp=none", "--options", "runtime", "--entitlements", "/python.plist"]);
    const library = calls.find(args => args[args.length - 1].endsWith(".dylib"))!;
    assert.equal(library[library.indexOf("--entitlements") + 1], "/none.plist");
    // the list names the files as signed, and lies beside the Python, not in it
    const list = JSON.parse(fs.readFileSync(path.join(app, PYTHON_LIST_FILE), "utf8"));
    assert.equal(PYTHON_LIST_FILE, "Contents/Resources/python.json");
    assert.equal(list.files["bin/python3.14"], sha(Buffer.concat([MACH_O, Buffer.from("signed")])));
    assert.equal(list.files["lib/python3.14/os.py"], sha("# os\n"));
    assert.equal(fs.existsSync(path.join(python, "python.json")), false);
    assert.equal(pythonListMatches(app), true);
    fs.appendFileSync(path.join(python, "lib", "python3.14", "os.py"), "# changed after signing\n");
    assert.equal(pythonListMatches(app), false);
    // osx-sign leaves every file of the Python alone, and signs everything else
    assert.equal(insidePython(app, path.join(python, "bin", "python3.14")), true);
    assert.equal(insidePython(app, python), false);
    assert.equal(insidePython(app, path.join(app, PYTHON_LIST_FILE)), false);
    assert.equal(insidePython(app, path.join(app, "Contents", "Resources", "python-other", "x")), false);
    assert.equal(insidePython(app, path.join(app, "Contents", "MacOS", "Facilitator")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a real identity signs with its keychain and a secure timestamp; a failed signature writes no list", async () => {
  const { signPython, PYTHON_LIST_FILE } = await import(RELEASE);
  const { dir, app } = standInApp();
  try {
    const calls: string[][] = [];
    signPython(app, { identity: "Developer ID Application: X", keychain: "/k.keychain-db" }, true, { none: "/n", python: "/p" },
               (args: string[]) => { calls.push(args); return { status: 0, out: "" }; });
    for (const args of calls) {
      assert.deepEqual(args.slice(0, 5), ["--sign", "Developer ID Application: X", "--force", "--keychain", "/k.keychain-db"]);
      assert.ok(args.includes("--timestamp") && !args.includes("--timestamp=none"));
    }
    fs.rmSync(path.join(app, PYTHON_LIST_FILE));
    assert.throws(() => signPython(app, { identity: "", keychain: "" }, false, { none: "/n", python: "/p" },
                                   () => ({ status: 1, out: "refused" })), /could not be signed: refused/);
    assert.equal(fs.existsSync(path.join(app, PYTHON_LIST_FILE)), false);
    // an app with no Python is left as it is
    fs.rmSync(path.join(app, "Contents", "Resources", "python"), { recursive: true });
    assert.equal(signPython(app, { identity: "", keychain: "" }, false, { none: "/n", python: "/p" }, () => { throw new Error("signed"); }), null);
    assert.equal(fs.existsSync(path.join(app, PYTHON_LIST_FILE)), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
