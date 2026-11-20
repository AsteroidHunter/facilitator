// the Uno build (build.mjs uno, the kinds table's uno row in scripts/kinds.mjs): its
// name, app ID and signing; what it bakes and what the check of a built copy accepts;
// what it carries beside the archive (the board's Python with its fingerprint list, never
// a program); where an install puts it; and the build script's refusals, which stop
// before anything is built or written. nothing here builds, signs or opens an app
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const childProcess: typeof import("node:child_process") = require("node:child_process");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { test }: typeof import("node:test") = require("node:test");

const PROJECT = path.resolve(__dirname, "..", "..");
const SCRIPTS = path.join(PROJECT, "scripts");
const BUILD = path.join(SCRIPTS, "build.mjs");
const KINDS_MODULE = pathToFileURL(path.join(SCRIPTS, "kinds.mjs")).href;
const RELEASE_MODULE = pathToFileURL(path.join(SCRIPTS, "release.mjs")).href;
const BUILT = { source: "a".repeat(64), packages: "b".repeat(64) };

// a function's text as the generated script has it, from its line to the closing brace
// at the start of a line
function functionText(script: string, name: string): string {
  const found = new RegExp(`^(async )?function ${name}\\(.*\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(script);
  assert.ok(found, `build.mjs has no ${name}`);
  return found[0];
}

test("the uno row: its own name and app ID, signed with one signature over the whole bundle, the inspect fuse off", async () => {
  const { KINDS } = await import(KINDS_MODULE);
  assert.deepEqual(KINDS.uno, { kind: "uno", name: "Facilitator Uno", appId: "com.theonetrueakash.facilitator.uno",
                                signing: "plain", inspect: false, baked: "uno" });
  assert.notEqual(KINDS.uno.appId, KINDS.release.appId);
  assert.notEqual(KINDS.uno.name, KINDS.release.name);
});

test("Uno bakes its layout and no checkout, and the check accepts only that shape", async () => {
  const { KINDS, bakedFor, bakedMatches } = await import(KINDS_MODULE);
  const baked = bakedFor(KINDS.uno, { ...BUILT, extra: 1 });
  assert.equal(JSON.stringify(baked), JSON.stringify({ layout: "uno", ...BUILT }), "a checkout was baked into Uno");
  assert.equal(bakedMatches(KINDS.uno, baked), true);
  assert.equal(bakedMatches(KINDS.uno, { ...baked, checkout: "/Users/x/facilitator" }), false, "a checkout passed");
  assert.equal(bakedMatches(KINDS.uno, { ...baked, checkout: null }), false, "a checkout key passed");
  assert.equal(bakedMatches(KINDS.uno, { ...baked, port: 8877 }), false, "a baked port passed");
  assert.equal(bakedMatches(KINDS.uno, { ...baked, layout: "app" }), false, "a release's layout passed");
  assert.equal(bakedMatches(KINDS.uno, bakedFor(KINDS.release, BUILT)), false);
  assert.equal(bakedMatches(KINDS.uno, bakedFor(KINDS.test, BUILT)), false);
  assert.equal(bakedMatches(KINDS.uno, { layout: "uno", source: "short" }), false);
  // and no other kind takes Uno's
  for (const other of ["test", "release"]) assert.equal(bakedMatches(KINDS[other], baked), false, other);
});

test("Uno carries the board's Python and no program; the release both; the test build neither; every kind carries Node", async () => {
  const { KINDS, carried } = await import(KINDS_MODULE);
  assert.deepEqual(carried(KINDS.uno), ["python", "node"]);
  assert.deepEqual(carried(KINDS.release), ["python", "board", "node"]);
  assert.deepEqual(carried(KINDS.test), ["node"]);
  // the Uno build copies in the folders carried() names but Node, which placeNodeIn puts in (its program in
  // Contents/Helpers, its licence and pin in Resources/node), and stages no program at all
  const script = fs.readFileSync(BUILD, "utf8");
  const buildUno = functionText(script, "buildUno");
  assert.match(buildUno, /for \(const name of carried\(UNO\)\.filter\(name => name !== "node"\)\)/);
  assert.match(buildUno, /await stageNodeFor\(arch, staging\)/);
  assert.match(buildUno, /placeNodeIn\(packaged, node\);/);
  assert.doesNotMatch(buildUno, /stageProgram|"board"/);
  assert.match(buildUno, /bakedFor\(UNO, built\)\)/);
  assert.match(buildUno, /await stagePython\(arch, staging\)/);
  assert.match(buildUno, /const arch = hostChip\(\);/);
  assert.match(buildUno, /await sign\(UNO_APP, UNO\);/);
  assert.match(buildUno, /await check\(UNO_APP, UNO, \{ arch, python: python\.python, version: VERSION \}\)/);
  // the check holds every build to carried(), and runs the board's half only for a release
  const check = functionText(script, "check");
  assert.match(check, /results\.carried = CARRIED\.every\(name => folders\[name\] === carried\(kind\)\.includes\(name\)\);/);
  assert.match(check, /if \(staged\) Object\.assign\(results, checkPython\(app, kind, staged\)\);/);
  assert.match(check, /if \(staged && holdsBoard\(staged\)\) Object\.assign\(results, checkBoard\(app, staged\)\);/);
  assert.doesNotMatch(functionText(script, "checkPython"), /board/);
});

test("Uno carries the Python's list beside it, written before its one signature and checked after it, as the app copies the Python by it", async () => {
  const script = fs.readFileSync(BUILD, "utf8");
  const buildUno = functionText(script, "buildUno");
  // the list after the Python is copied in, before the fuses are flipped and the bundle is
  // signed, so the signature seals it; the Python's own files are left as they are
  const copied = buildUno.indexOf("for (const name of carried(UNO).filter(");
  const listed = buildUno.indexOf("const listed = writePythonList(packaged);");
  assert.ok(copied >= 0 && listed > copied, "the list is not written after the Python is copied in");
  assert.ok(listed < buildUno.indexOf("await flipFuses(packaged"), "the list is written after the fuses");
  assert.ok(listed < buildUno.indexOf("await sign(UNO_APP, UNO);"), "the list is written after the signature");
  // the check holds a plainly signed build's list to its Python; a release's hardened checks already do
  const checkPython = functionText(script, "checkPython");
  assert.match(checkPython, /if \(kind\.signing !== "hardened"\) \{\n\s+results\.pythonList = pythonListMatches\(app\);/);
  // the list itself: every file and link of the Python, beside it, read back by the check
  const { writePythonList, pythonListMatches, PYTHON_LIST_FILE } = await import(RELEASE_MODULE);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uno python list "));
  try {
    const app = path.join(dir, "Facilitator Uno.app");
    const python = path.join(app, "Contents", "Resources", "python");
    fs.mkdirSync(path.join(python, "bin"), { recursive: true });
    fs.mkdirSync(path.join(python, "lib"), { recursive: true });
    fs.writeFileSync(path.join(python, "bin", "python3.14"), "#!/bin/sh\n");
    fs.writeFileSync(path.join(python, "lib", "os.py"), "# os\n");
    fs.symlinkSync("python3.14", path.join(python, "bin", "python3"));
    const list = writePythonList(app);
    assert.deepEqual(Object.keys(list.files).sort(), ["bin/python3.14", "lib/os.py"]);
    assert.deepEqual(list.links, { "bin/python3": "python3.14" });
    assert.equal(fs.readFileSync(path.join(app, PYTHON_LIST_FILE), "utf8"), JSON.stringify(list, null, 2) + "\n");
    assert.equal(fs.existsSync(path.join(python, "python.json")), false, "the list went into the Python");
    assert.equal(pythonListMatches(app), true);
    fs.appendFileSync(path.join(python, "lib", "os.py"), "# changed\n");
    assert.equal(pythonListMatches(app), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an install puts Uno under its own name, and the standalone halves install Uno's", async () => {
  const { KINDS, installedIn, stagedIn, installKindFrom } = await import(KINDS_MODULE);
  assert.equal(installedIn("/Applications", KINDS.uno), "/Applications/Facilitator Uno.app");
  assert.equal(stagedIn("/Applications", KINDS.uno), "/Applications/.Facilitator Uno.app.new");
  assert.equal(installKindFrom(["/some/folder"]), KINDS.uno);
  assert.equal(installKindFrom(["/some/folder", "--kind", "uno"]), KINDS.uno);
  for (const odd of [["--kind", "owner"], ["--kind", "release"], ["--kind", "test"], ["--kind"]])
    assert.throws(() => installKindFrom(["/some/folder", ...odd]), /--kind must be uno/);
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT, "package.json"), "utf8"));
  assert.equal(pkg.scripts["build:uno"], "node scripts/build.mjs uno");
  assert.match(fs.readFileSync(BUILD, "utf8"), /await install\(options\.install, UNO\)/);
});

test("the checkout build is gone: no owner kind, script, function or output name is left in the build", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT, "package.json"), "utf8"));
  assert.equal("build:owner" in pkg.scripts, false);
  assert.deepEqual(Object.keys(pkg.scripts).filter(name => name.startsWith("build:")).sort(), ["build:release", "build:test", "build:uno"]);
  const script = fs.readFileSync(BUILD, "utf8");
  assert.doesNotMatch(script, /OWNER|buildOwner|ownerOptions|"owner"|out\/owner/);
  assert.doesNotMatch(fs.readFileSync(path.join(SCRIPTS, "kinds.mjs"), "utf8"), /\bowner\b:|OWNER/);
  // the build script says so, before it builds or writes anything
  const got = childProcess.spawnSync(process.execPath, [BUILD, "owner"], { encoding: "utf8", cwd: os.tmpdir() });
  assert.equal(got.status, 1, got.stdout + got.stderr);
  assert.match(JSON.parse(got.stdout.trim().split("\n")[0]).error, /^say test, release, uno, stage or switch$/);
});

test("the build script refuses what Uno does not take, before it builds or writes anything", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "uno-build-"));
  const out = path.join(PROJECT, "out", "uno");
  const before = fs.existsSync(out) ? fs.readdirSync(out).sort() : null;
  try {
    const cases: [string[], RegExp][] = [
      [["uno", "--arch", "arm64"], /^--arch is for the release build; build:uno is for this Mac's chip$/],
      [["uno", "--arch", "x64"], /^--arch is for the release build; build:uno is for this Mac's chip$/],
      [["uno", "--checkout", scratch], /^build:uno bakes no checkout, so it takes no --checkout$/],
      [["uno", "--install"], /^name the folder after --install$/],
      [["uno", "--install", "--checkout"], /bakes no checkout/],
      [["switch", scratch, "--kind", "release"], /^--kind must be uno$/],
      [["switch", scratch, "--kind", "owner"], /^--kind must be uno$/],
      [["switch", scratch, "--kind", "uno"], /^nothing is staged in /],
      [["switch", "--kind", "uno"], /^name the folder the app is installed in$/],
      [["unknown"], /^say test, release, uno, stage or switch$/],
      [["owner"], /^say test, release, uno, stage or switch$/],
    ];
    for (const [args, wanted] of cases) {
      const got = childProcess.spawnSync(process.execPath, [BUILD, ...args], { encoding: "utf8", cwd: scratch });
      assert.equal(got.status, 1, `${args.join(" ")}: ${got.stdout}${got.stderr}`);
      const lines = got.stdout.trim().split("\n");
      assert.equal(lines.length, 1, `${args.join(" ")} printed more than its refusal: ${got.stdout}`);
      const line = JSON.parse(lines[0]);
      assert.equal(line.step, "error");
      assert.match(line.error, wanted, args.join(" "));
    }
    assert.deepEqual(fs.readdirSync(scratch), [], "a refusal wrote into the folder");
    assert.deepEqual(fs.existsSync(out) ? fs.readdirSync(out).sort() : null, before, "a refusal changed out/uno");
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
