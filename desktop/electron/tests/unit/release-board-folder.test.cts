// a release build's board folder (ts/board-folder.ts, ts/pure/board-folder.ts): the
// rules for telling programs and Pythons apart, and the laying out of a folder from a
// stand-in Resources folder (a small program with its program.json, a small Python that
// makes environments, with its python.json) in a temporary folder whose path has a space
// in it: the program copied into the board folder, the Python copied beside it, and the
// environment made from that copy. and Facilitator Uno's board folder, whose program is
// already there (the "present" program step): nothing copied or stopped for it, nothing
// made before it is set up, and the Python and the environment as a release's
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { after, afterEach, before, test }: typeof import("node:test") = require("node:test");
const rules: import("../../ts/pure/board-folder").Api = require("../../src/pure/board-folder");
const { prepareBoardFolder, installProgram, SETUP_MARKER, NO_REASON }: import("../../ts/board-folder").Api = require("../../src/board-folder");

const { parseManifest, sameProgram, topLevelEntries, droppedEntries, venvHome, venvMadeFrom, pythonCopyOf, parsePythonList, samePython } = rules;
const HASH = "a".repeat(64);
const manifest = (files: Record<string, string>, version = "0.4.15") => JSON.stringify({ layout: "app", version, files });

test("a manifest is the build's layout, a version and a hash for every path inside the folder", () => {
  const good = parseManifest(manifest({ "app/server.py": HASH, facilitator: HASH, ".agents/skills/x/SKILL.md": HASH }));
  assert.ok(good);
  assert.equal(good.version, "0.4.15");
  for (const bad of [null, "", "broken", "[]", "null", manifest({}), JSON.stringify({ layout: "app", version: "1" }),
                     JSON.stringify({ layout: "checkout", version: "1", files: { a: HASH } }),
                     JSON.stringify({ layout: "app", version: "", files: { a: HASH } }),
                     manifest({ a: "short" }), manifest({ a: HASH.toUpperCase() }),
                     // nothing may leave the folder, take data/, or be the manifest itself
                     manifest({ "../x": HASH }), manifest({ "/etc/x": HASH }), manifest({ "app/../../x": HASH }),
                     manifest({ "app//x": HASH }), manifest({ "data/state.json": HASH }), manifest({ data: HASH }),
                     manifest({ ".program-new/x": HASH }), manifest({ ".program-old": HASH }), manifest({ "program.json": HASH })])
    assert.equal(parseManifest(bad), null, String(bad));
});

test("two programs are the same when version, files and hashes all are", () => {
  const a = parseManifest(manifest({ x: HASH, "app/y": "b".repeat(64) }))!;
  assert.equal(sameProgram(a, parseManifest(manifest({ "app/y": "b".repeat(64), x: HASH }))), true);
  assert.equal(sameProgram(a, parseManifest(manifest({ x: HASH, "app/y": "b".repeat(64) }, "0.4.16"))), false);
  assert.equal(sameProgram(a, parseManifest(manifest({ x: HASH, "app/y": "c".repeat(64) }))), false);
  assert.equal(sameProgram(a, parseManifest(manifest({ x: HASH }))), false);
  assert.equal(sameProgram(a, parseManifest(manifest({ x: HASH, "app/y": "b".repeat(64), z: HASH }))), false);
  assert.equal(sameProgram(a, null), false);
  assert.equal(sameProgram(null, a), false);
  assert.equal(sameProgram(null, null), false);
});

test("the top-level entries are what gets swapped, and the dropped ones what the old program had alone", () => {
  const before = parseManifest(manifest({ "app/a": HASH, "app/b/c": HASH, facilitator: HASH, old: HASH, ".agents/s": HASH }))!;
  const now = parseManifest(manifest({ "app/a": HASH, facilitator: HASH, "LICENSE.md": HASH }))!;
  assert.deepEqual(topLevelEntries(before), [".agents", "app", "facilitator", "old"]);
  assert.deepEqual(topLevelEntries(now), ["LICENSE.md", "app", "facilitator"]);
  assert.deepEqual(droppedEntries(before, now), [".agents", "old"]);
  assert.deepEqual(droppedEntries(null, now), []);
});

test("an environment is made from a Python by its pyvenv.cfg home", () => {
  const cfg = "home = /Applications/Facilitator.app/Contents/Resources/python/bin\ninclude-system-site-packages = true\nversion = 3.14.0\n";
  assert.equal(venvHome(cfg), "/Applications/Facilitator.app/Contents/Resources/python/bin");
  assert.equal(venvHome("  home=/a b/bin  \n"), "/a b/bin");
  assert.equal(venvHome("version = 3.14\n"), null);
  assert.equal(venvHome(null), null);
  assert.equal(venvMadeFrom(cfg, "/Applications/Facilitator.app/Contents/Resources/python/bin"), true);
  assert.equal(venvMadeFrom(cfg, "/Users/o/Applications/Facilitator.app/Contents/Resources/python/bin"), false);
  assert.equal(venvMadeFrom(null, "/x"), false);
  assert.equal(venvMadeFrom("home = /private/x\n", "/x", (a, b) => a.replace("/private", "") === b), true);
});

const pyList = (files: Record<string, string>, links: Record<string, string> = {}, version = "3.14.10+20261110") =>
  JSON.stringify({ version, files, links });

test("the Python copy sits beside the board folder, in the app's own Library folder", () => {
  assert.equal(pythonCopyOf("/Users/o/Library/Application Support/Facilitator/board"), "/Users/o/Library/Application Support/Facilitator/python");
  assert.equal(pythonCopyOf("/Users/o/Library/Application Support/Facilitator/board/"), "/Users/o/Library/Application Support/Facilitator/python");
});

test("a Python list is a version, a hash for every file and a target for every link, all inside the copy", () => {
  const good = parsePythonList(pyList({ "bin/python3.14": HASH, "lib/x.py": HASH }, { "bin/python3": "python3.14", "lib/up": "../bin/python3.14" }));
  assert.ok(good);
  assert.equal(good.version, "3.14.10+20261110");
  assert.deepEqual(good.links, { "bin/python3": "python3.14", "lib/up": "../bin/python3.14" });
  for (const bad of [null, "", "broken", "[]", "null", pyList({}), JSON.stringify({ version: "1", files: { a: HASH } }),
                     JSON.stringify({ version: "", files: { a: HASH }, links: {} }), pyList({ a: "short" }), pyList({ a: HASH.toUpperCase() }),
                     pyList({ "../x": HASH }), pyList({ "/etc/x": HASH }), pyList({ "a/../../x": HASH }), pyList({ "a//x": HASH }),
                     pyList({ "python.json": HASH }), pyList({ a: HASH }, { "python.json": "a" }), pyList({ a: HASH }, { a: "b" }),
                     // a link may not lead out of the copy
                     pyList({ a: HASH }, { "bin/x": "/usr/bin/python3" }), pyList({ a: HASH }, { "bin/x": "../../x" }),
                     pyList({ a: HASH }, { x: "" }), JSON.stringify({ version: "1", files: { a: HASH }, links: [] })])
    assert.equal(parsePythonList(bad), null, String(bad));
});

test("two Pythons are the same when version, files, hashes and links all are", () => {
  const a = parsePythonList(pyList({ x: HASH, "lib/y": "b".repeat(64) }, { "bin/p": "q" }))!;
  assert.equal(samePython(a, parsePythonList(pyList({ "lib/y": "b".repeat(64), x: HASH }, { "bin/p": "q" }))), true);
  assert.equal(samePython(a, parsePythonList(pyList({ x: HASH, "lib/y": "b".repeat(64) }, { "bin/p": "q" }, "3.14.11+1"))), false);
  assert.equal(samePython(a, parsePythonList(pyList({ x: HASH, "lib/y": "c".repeat(64) }, { "bin/p": "q" }))), false);
  assert.equal(samePython(a, parsePythonList(pyList({ x: HASH, "lib/y": "b".repeat(64) }, { "bin/p": "r" }))), false);
  assert.equal(samePython(a, parsePythonList(pyList({ x: HASH, "lib/y": "b".repeat(64) }))), false);
  assert.equal(samePython(a, null), false);
  assert.equal(samePython(null, a), false);
});

let root: string;
const logs: LogLine[][] = [];
before(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "release board folder "))); });
after(() => fs.rmSync(root, { recursive: true, force: true }));
afterEach(() => { for (const name of fs.readdirSync(root)) fs.rmSync(path.join(root, name), { recursive: true, force: true }); });

function sha(text: string) { return crypto.createHash("sha256").update(text).digest("hex"); }

// the stand-in python: `-m venv --without-pip --system-site-packages <dir>` makes <dir> with a
// pyvenv.cfg naming this script's folder and a python3 link to it, and notes its arguments
const FAKE_PYTHON = `#!/bin/sh
echo "$@" >> "$FAKE_MARKER.python"
if [ "$1" = "-m" ] && [ "$2" = "venv" ] && [ "$3" = "--without-pip" ] && [ "$4" = "--system-site-packages" ]; then
  mkdir -p "$5/bin"
  printf 'home = %s\\ninclude-system-site-packages = true\\nversion = 3.14.0\\n' "$(cd "$(dirname "$0")" && pwd -P)" > "$5/pyvenv.cfg"
  ln -s "$0" "$5/bin/python3"
  exit \${FAKE_VENV_STATUS:-0}
fi
exit 3
`;
const FAKE_COMMAND = `#!/bin/sh
echo "$@" >> "$FAKE_MARKER"
echo "keep=$FACILITATOR_KEEP_OPERATOR" >> "$FAKE_MARKER.env"
[ -n "$FAKE_STOP_QUIET" ] || echo "stop said this" >&2
exit \${FAKE_STOP_STATUS:-0}
`;

interface Stand { resources: string; folder: string; python: string; marker: string }

// the stand-in Python's files (name to text; a #! file is executable) and links, as the
// bundle carries them: python3 a link to the program, as python-build-standalone has it
const PYTHON: Record<string, string> = {
  "bin/python3.14": FAKE_PYTHON,
  "lib/python3.14/os.py": "# os\n",
  "lib/python3.14/site-packages/uvicorn/__init__.py": "# uvicorn\n",
  "lib/libpython3.14.dylib": "not really a library\n",
};
const PYTHON_LINKS: Record<string, string> = { "bin/python3": "python3.14", "bin/python": "python3.14" };

interface PythonStand { files?: Record<string, string>; links?: Record<string, string>; version?: string; corrupt?: string; wrongLink?: string }

// a Resources folder holding a program of the given files (name to text) and a Python with
// its list, and the board folder and the Python copy's place beside it, whose path has a
// space
function stand(files: Record<string, string>, version = "0.4.15", { corrupt = "" } = {}, py: PythonStand = {}): Stand {
  const resources = path.join(root, "Facilitator.app", "Contents", "Resources");
  const board = path.join(resources, "board");
  fs.rmSync(board, { recursive: true, force: true });
  const listed: Record<string, string> = {};
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(board, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    fs.chmodSync(file, text.startsWith("#!") ? 0o755 : 0o644);
    listed[rel] = sha(text);
  }
  if (corrupt) fs.writeFileSync(path.join(board, corrupt), "changed after the build");
  fs.writeFileSync(path.join(board, "program.json"), manifest(listed, version));
  const python = path.join(resources, "python");
  fs.rmSync(python, { recursive: true, force: true });
  const pyFiles: Record<string, string> = {};
  for (const [rel, text] of Object.entries(py.files ?? PYTHON)) {
    const file = path.join(python, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    fs.chmodSync(file, text.startsWith("#!") ? 0o755 : 0o644);
    pyFiles[rel] = sha(text);
  }
  const links = py.links ?? PYTHON_LINKS;
  for (const [rel, target] of Object.entries(links)) fs.symlinkSync(rel === py.wrongLink ? "elsewhere" : target, path.join(python, rel));
  if (py.corrupt) fs.writeFileSync(path.join(python, py.corrupt), "changed after the build");
  fs.writeFileSync(path.join(resources, "python.json"), pyList(pyFiles, links, py.version));
  const library = path.join(root, "Application Support", "Facilitator");
  return { resources, folder: path.join(library, "board"), python: path.join(library, "python"), marker: path.join(root, "marker") };
}

// every file (text and mode) and link under a folder, by relative path
function treeOf(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (here: string) => {
    for (const entry of fs.readdirSync(here, { withFileTypes: true })) {
      const full = path.join(here, entry.name);
      const rel = path.relative(dir, full);
      if (entry.isSymbolicLink()) out[rel] = "link:" + fs.readlinkSync(full);
      else if (entry.isDirectory()) walk(full);
      else out[rel] = `${(fs.statSync(full).mode & 0o777).toString(8)}:${fs.readFileSync(full, "utf8")}`;
    }
  };
  walk(dir);
  return out;
}

const PROGRAM: Record<string, string> = {
  facilitator: "#!/usr/bin/env python3\nprint('top')\n",
  "facilitator-command": FAKE_COMMAND,
  "install.sh": "#!/bin/sh\nexit 0\n",
  "app/server.py": "print('server')\n",
  "app/facilitator": "#!/usr/bin/env python3\nprint('cli')\n",
  ".agents/skills/facilitator/SKILL.md": "# skill\n",
};

function prepare(s: Stand, extra: Partial<BoardFolderOptions> = {}) {
  const lines: LogLine[] = [];
  logs.push(lines);
  const env = { ...process.env, FAKE_MARKER: s.marker, ...(extra.env ?? {}) };
  return prepareBoardFolder({ folder: s.folder, resources: s.resources, python: s.python, port: 38167, log: line => lines.push(line),
                              probe: async () => false, ...extra, env }).then(result => ({ result, lines }));
}

const read = (file: string) => fs.readFileSync(file, "utf8");
const mode = (file: string) => fs.statSync(file).mode & 0o777;
const called = (s: Stand) => (fs.existsSync(s.marker) ? read(s.marker).trim().split("\n") : []);

test("the first launch makes the folder, copies the program and the Python, makes the environment and asks for the setup", async () => {
  const s = stand(PROGRAM);
  const { result, lines } = await prepare(s);
  assert.deepEqual(result, { ok: true, copied: true, pythonCopied: true, stopped: false, venvMade: true, setupNeeded: true });
  for (const [rel, text] of Object.entries(PROGRAM)) {
    assert.equal(read(path.join(s.folder, rel)), text, rel);
    assert.equal(mode(path.join(s.folder, rel)), text.startsWith("#!") ? 0o755 : 0o644, rel + "'s mode");
  }
  assert.equal(read(path.join(s.folder, "program.json")), read(path.join(s.resources, "board", "program.json")));
  assert.equal(mode(path.join(s.folder, "data")), 0o700);
  assert.deepEqual(fs.readdirSync(s.folder).sort(), [".agents", "app", "data", "facilitator", "facilitator-command", "install.sh", "program.json"]);
  // the Python is copied beside the board folder: every file with its mode, every link as
  // it was, and the bundle's list last; nothing of it goes into the board folder
  const copied = treeOf(s.python);
  assert.equal(read(path.join(s.python, "python.json")), read(path.join(s.resources, "python.json")));
  delete copied["python.json"];
  assert.deepEqual(copied, treeOf(path.join(s.resources, "python")));
  assert.equal(mode(path.join(s.python, "bin", "python3.14")), 0o755);
  assert.equal(fs.readlinkSync(path.join(s.python, "bin", "python3")), "python3.14");
  assert.deepEqual(fs.readdirSync(path.dirname(s.python)).sort(), ["board", "python"], "a staging folder was left");
  // the environment is the copy's, made without pip and seeing its packages, and run from it
  const venv = path.join(s.folder, "data", ".venv");
  assert.match(read(path.join(venv, "pyvenv.cfg")), new RegExp(`^home = ${path.join(s.python, "bin").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  assert.equal(read(s.marker + ".python").trim(), `-m venv --without-pip --system-site-packages ${venv}`);
  assert.equal(fs.realpathSync(path.join(venv, "bin", "python3")), path.join(s.python, "bin", "python3.14"));
  // nothing was run from the bundle, and nothing was stopped
  assert.deepEqual(called(s), []);
  const ready = lines.find(l => l.kind === "board-folder" && l.event === "ready")!;
  assert.deepEqual([ready.copied, ready.python_copied, ready.stopped, ready.venv_made, ready.setup_needed, ready.version],
                   [true, true, false, true, true, "0.4.15"]);
  // the bundle itself is as it was
  assert.deepEqual(fs.readdirSync(s.resources).sort(), ["board", "python", "python.json"]);
});

test("a second launch with the same program copies nothing and keeps the environment", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  fs.writeFileSync(path.join(s.folder, "data", ".facilitator-app-setup.json"), "{}");
  fs.writeFileSync(path.join(s.folder, "data", ".venv", "kept"), "same environment");
  const old = new Date(Date.now() - 3600 * 1000);
  fs.utimesSync(path.join(s.folder, "app", "server.py"), old, old);
  const { result, lines } = await prepare(s, { probe: async () => { throw new Error("a board was looked for"); } });
  assert.deepEqual(result, { ok: true, copied: false, pythonCopied: false, stopped: false, venvMade: false, setupNeeded: false });
  // the time set comes back through whole seconds and nanoseconds, so to the nearest millisecond
  // (it read 1795542936519.999 for 1795542936520 once)
  assert.equal(Math.round(fs.statSync(path.join(s.folder, "app", "server.py")).mtimeMs), old.getTime(), "a file was written");
  assert.equal(read(path.join(s.folder, "data", ".venv", "kept")), "same environment");
  assert.equal(fs.existsSync(path.join(s.folder, ".program-new")), false);
  assert.equal(fs.existsSync(path.join(s.folder, ".program-old")), false);
  assert.equal(fs.existsSync(s.marker + ".python") && read(s.marker + ".python").trim().split("\n").length, 1, "python was run again");
  assert.equal(lines.filter(l => l.kind === "board-folder").length, 1);
  assert.equal(SETUP_MARKER, path.join("data", ".facilitator-app-setup.json"));
});

test("a new version stops the board that answers, with the folder's own command, then swaps the program and leaves data alone", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  fs.writeFileSync(path.join(s.folder, "data", "state.json"), "the cards");
  fs.writeFileSync(path.join(s.folder, "LICENSE.md"), "gone with the old program");
  const manifestBefore = parseManifest(read(path.join(s.folder, "program.json")))!;
  assert.ok(manifestBefore);
  // the next version: one file changed, one added, a top-level file dropped (install.sh)
  const next = { ...PROGRAM, "app/server.py": "print('server 2')\n", "app/new.py": "new\n" };
  delete (next as Record<string, string | undefined>)["install.sh"];
  const s2 = stand(next, "0.4.16");
  const stopOrder: string[] = [];
  const { result } = await prepare(s2, { probe: async () => { stopOrder.push("probe"); return true; } });
  assert.deepEqual(result, { ok: true, copied: true, pythonCopied: false, stopped: true, venvMade: false, setupNeeded: true });
  assert.deepEqual(stopOrder, ["probe"]);
  assert.deepEqual(called(s2), ["stop"], "the folder's command was not asked to stop");
  assert.equal(read(path.join(s2.folder, "app", "server.py")), "print('server 2')\n");
  assert.equal(read(path.join(s2.folder, "app", "new.py")), "new\n");
  assert.equal(fs.existsSync(path.join(s2.folder, "install.sh")), false, "a dropped file stayed");
  assert.equal(read(path.join(s2.folder, "LICENSE.md")), "gone with the old program", "a file the program does not own was touched");
  assert.equal(read(path.join(s2.folder, "data", "state.json")), "the cards");
  assert.equal(parseManifest(read(path.join(s2.folder, "program.json")))!.version, "0.4.16");
  assert.deepEqual(fs.readdirSync(s2.folder).sort(), [".agents", "LICENSE.md", "app", "data", "facilitator", "facilitator-command", "program.json"]);
});

test("with no board answering nothing is stopped, and a stop that fails leaves the old program in place", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  const s2 = stand({ ...PROGRAM, "app/server.py": "print('server 2')\n" }, "0.4.16");
  const quiet = await prepare(s2);
  assert.equal(quiet.result.ok && quiet.result.stopped, false);
  assert.deepEqual(called(s2), []);
  // and now a board that will not stop
  const s3 = stand({ ...PROGRAM, "app/server.py": "print('server 3')\n" }, "0.4.17");
  const refused = await prepare(s3, { probe: async () => true, env: { ...process.env, FAKE_MARKER: s3.marker, FAKE_STOP_STATUS: "1" } });
  assert.equal(refused.result.ok, false);
  assert.deepEqual(refused.result, { ok: false, step: "stop", text: "The board that was running could not be stopped. stop said this" });
  assert.equal(read(path.join(s3.folder, "app", "server.py")), "print('server 2')\n", "the program changed under a running board");
  assert.equal(parseManifest(read(path.join(s3.folder, "program.json")))!.version, "0.4.16");
  const failed = refused.lines.find(l => l.event === "failed")!;
  assert.equal(failed.level, "error");
  assert.equal(failed.step, "stop");
});

test("a stop that fails without saying why gives its plain reason, and the raw line for a code block", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  const s2 = stand({ ...PROGRAM, "app/server.py": "print('server 2')\n" }, "0.4.16");
  const silent = await prepare(s2, { probe: async () => true, env: { ...process.env, FAKE_MARKER: s2.marker, FAKE_STOP_STATUS: "1", FAKE_STOP_QUIET: "1" } });
  assert.deepEqual(silent.result, { ok: false, step: "stop", text: "Could not stop your old board.", code: "facilitator stop ended with 1." });
  assert.equal(read(path.join(s2.folder, "app", "server.py")), PROGRAM["app/server.py"], "the program changed under a running board");
  const failed = silent.lines.find(l => l.event === "failed")!;
  assert.equal(failed.detail, "facilitator stop ended with 1.");
  assert.equal(failed.level, "error");
  assert.deepEqual(NO_REASON, { stop: "Could not stop your old board.", venv: "Could not set up the board's Python." });
});

test("a bundle whose file is not the one the build listed copies nothing and says so", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  const s2 = stand({ ...PROGRAM, "app/server.py": "print('server 2')\n" }, "0.4.16", { corrupt: "app/server.py" });
  const { result } = await prepare(s2);
  assert.deepEqual(result, { ok: false, step: "program", text: "Facilitator could not put the board's program in place. app/server.py in the app is not the file the build listed" });
  assert.equal(read(path.join(s2.folder, "app", "server.py")), PROGRAM["app/server.py"]);
  assert.equal(fs.existsSync(path.join(s2.folder, ".program-new")), false, "a half copy stayed");
  assert.equal(parseManifest(read(path.join(s2.folder, "program.json")))!.version, "0.4.15");
});

test("a bundle with no usable program list is called damaged", async () => {
  const s = stand(PROGRAM);
  fs.writeFileSync(path.join(s.resources, "board", "program.json"), "not json");
  const { result } = await prepare(s);
  assert.deepEqual(result, { ok: false, step: "damaged", text: "This copy of Facilitator is damaged. Download it again. Its list of program files is missing or unreadable." });
  assert.equal(fs.existsSync(path.join(s.folder, "app")), false);
});

test("an environment made from another place, or by an older Python, is made again", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  const venv = path.join(s.folder, "data", ".venv");
  // the app moved: the old home no longer names this bundle's Python
  fs.writeFileSync(path.join(venv, "pyvenv.cfg"), "home = /Applications/Elsewhere.app/Contents/Resources/python/bin\n");
  const moved = await prepare(s);
  assert.equal(moved.result.ok && moved.result.venvMade, true);
  assert.equal(venvHome(read(path.join(venv, "pyvenv.cfg"))), path.join(s.python, "bin"));
  // the link in it leads somewhere else (another minor version of Python)
  fs.rmSync(path.join(venv, "bin", "python3"));
  fs.symlinkSync("/nonexistent/python3.15", path.join(venv, "bin", "python3"));
  const older = await prepare(s);
  assert.equal(older.result.ok && older.result.venvMade, true);
  assert.equal(fs.realpathSync(path.join(venv, "bin", "python3")), fs.realpathSync(path.join(s.python, "bin", "python3")));
  // one made from the app's own Python, as before the copy, is made again from the copy, once
  fs.writeFileSync(path.join(venv, "pyvenv.cfg"), `home = ${path.join(s.resources, "python", "bin")}\n`);
  const fromApp = await prepare(s);
  assert.equal(fromApp.result.ok && fromApp.result.venvMade, true);
  assert.equal(venvHome(read(path.join(venv, "pyvenv.cfg"))), path.join(s.python, "bin"));
  const again = await prepare(s);
  assert.equal(again.result.ok && again.result.venvMade, false);
  // a link where the folder should be is removed, not followed
  fs.rmSync(venv, { recursive: true });
  const elsewhere = path.join(root, "someone else's environment");
  fs.mkdirSync(elsewhere);
  fs.writeFileSync(path.join(elsewhere, "keep"), "x");
  fs.symlinkSync(elsewhere, venv);
  const linked = await prepare(s);
  assert.equal(linked.result.ok && linked.result.venvMade, true);
  assert.equal(read(path.join(elsewhere, "keep")), "x");
  assert.equal(fs.lstatSync(venv).isSymbolicLink(), false);
});

test("an environment that cannot be made is a failure with Python's last line, or, when it says nothing, the plain reason and the raw line", async () => {
  const s = stand(PROGRAM);
  // the stand-in python says nothing when it fails
  const silent = await prepare(s, { env: { ...process.env, FAKE_MARKER: s.marker, FAKE_VENV_STATUS: "1" } });
  assert.deepEqual(silent.result, { ok: false, step: "venv", text: "Could not set up the board's Python.", code: "python3 -m venv ended with 1." });
  assert.ok(silent.lines.some(l => l.event === "failed" && l.step === "venv" && l.level === "error"));
  // one that says why keeps the step's first words and its line, with no code block (the
  // stand-in made the environment before it failed, so it is taken away first). the
  // environment is made from the Python copy beside the board folder, so that is the one
  // changed
  fs.rmSync(path.join(s.folder, "data", ".venv"), { recursive: true, force: true });
  const python = path.join(s.python, "bin", "python3");
  fs.writeFileSync(python, read(python).replace('  exit ${FAKE_VENV_STATUS:-0}', '  [ -z "$FAKE_VENV_STATUS" ] || echo "Error: no ensurepip (fake)" >&2\n  exit ${FAKE_VENV_STATUS:-0}'));
  const said = await prepare(s, { env: { ...process.env, FAKE_MARKER: s.marker, FAKE_VENV_STATUS: "1" } });
  assert.deepEqual(said.result, { ok: false, step: "venv", text: "Facilitator could not set up the board's Python. Error: no ensurepip (fake)" });
});

test("the folder's own stop leaves the operator and its agents running unless the Python copy changed, which they run on", async () => {
  const kept = (s: Stand) => (fs.existsSync(s.marker + ".env") ? read(s.marker + ".env").trim().split("\n") : []);
  const s = stand(PROGRAM);
  await prepare(s);
  // a new program on the same Python: the board is stopped and the operator is told to stay (FACILITATOR_KEEP_OPERATOR=1)
  const program = stand({ ...PROGRAM, "app/server.py": "print('server 2')\n" }, "0.4.16");
  const one = await prepare(program, { probe: async () => true });
  assert.equal(one.result.ok && one.result.stopped, true);
  assert.deepEqual(kept(program), ["keep=1"], "the operator would have been stopped with the board, and its agents with it");
  // a new Python, with a new program too: the operator runs on the Python being replaced, so it stops too, as it always did
  const both = stand({ ...PROGRAM, "app/server.py": "print('server 3')\n" }, "0.4.17", {},
                     { files: { ...PYTHON, "lib/python3.14/os.py": "# os, newer\n" }, version: "3.14.11+20261201" });
  const two = await prepare(both, { probe: async () => true });
  assert.equal(two.result.ok && two.result.stopped && two.result.pythonCopied, true);
  assert.deepEqual(kept(both), ["keep=1", "keep="], "the flag was set for a stop that had to end the operator too");
});

test("a half-done earlier copy is cleared, and the folder is made again after a swap that stopped", async () => {
  const s = stand(PROGRAM);
  fs.mkdirSync(path.join(s.folder, ".program-new", "app"), { recursive: true });
  fs.writeFileSync(path.join(s.folder, ".program-new", "app", "junk"), "x");
  fs.mkdirSync(path.join(s.folder, ".program-old"), { recursive: true });
  fs.writeFileSync(path.join(s.folder, ".program-old", "junk"), "x");
  const { result } = await prepare(s);
  assert.equal(result.ok && result.copied, true);
  assert.equal(fs.existsSync(path.join(s.folder, ".program-new")), false);
  assert.equal(fs.existsSync(path.join(s.folder, ".program-old")), false);
});

test("the same Python list copies nothing again; a new one stops the board, replaces the copy and makes the environment again", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  fs.writeFileSync(path.join(s.folder, "data", "state.json"), "the cards");
  const old = new Date(Date.now() - 3600 * 1000);
  fs.utimesSync(path.join(s.python, "lib", "python3.14", "os.py"), old, old);
  fs.writeFileSync(path.join(s.folder, "data", ".venv", "kept"), "same environment");
  const same = await prepare(s, { probe: async () => { throw new Error("a board was looked for"); } });
  assert.deepEqual(same.result, { ok: true, copied: false, pythonCopied: false, stopped: false, venvMade: false, setupNeeded: true });
  assert.equal(Math.round(fs.statSync(path.join(s.python, "lib", "python3.14", "os.py")).mtimeMs), old.getTime(),   // to the millisecond, as above
               "a file of the copy was written");
  assert.equal(read(path.join(s.folder, "data", ".venv", "kept")), "same environment");
  // the next app carries a newer Python in the same place: same program, a changed and a new file
  const newer = { ...PYTHON, "lib/python3.14/os.py": "# os, newer\n", "lib/python3.14/new.py": "# new\n" };
  const s2 = stand(PROGRAM, "0.4.15", {}, { files: newer, version: "3.14.11+20261201" });
  const stops: string[] = [];
  const { result, lines } = await prepare(s2, { probe: async () => { stops.push("probe"); return true; } });
  assert.deepEqual(result, { ok: true, copied: false, pythonCopied: true, stopped: true, venvMade: true, setupNeeded: true });
  assert.deepEqual(stops, ["probe"]);
  assert.deepEqual(called(s2), ["stop"], "the board was not stopped before its Python changed");
  assert.equal(read(path.join(s2.python, "lib", "python3.14", "os.py")), "# os, newer\n");
  assert.equal(read(path.join(s2.python, "lib", "python3.14", "new.py")), "# new\n");
  assert.equal(parsePythonList(read(path.join(s2.python, "python.json")))!.version, "3.14.11+20261201");
  // the environment names the same folder, but it is made again for the new Python
  assert.equal(fs.existsSync(path.join(s2.folder, "data", ".venv", "kept")), false, "the environment was kept on a new Python");
  assert.equal(venvHome(read(path.join(s2.folder, "data", ".venv", "pyvenv.cfg"))), path.join(s2.python, "bin"));
  assert.equal(read(path.join(s2.folder, "data", "state.json")), "the cards");
  assert.deepEqual(fs.readdirSync(path.dirname(s2.python)).sort(), ["board", "python"]);
  const ready = lines.find(l => l.event === "ready")!;
  assert.deepEqual([ready.copied, ready.python_copied, ready.stopped, ready.venv_made], [false, true, true, true]);
});

test("a copy cut off before its list, or with a list that does not read, is made again, and leftovers are cleared", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  // a copy whose swap stopped before the list was written: files there, no list
  fs.rmSync(path.join(s.python, "python.json"));
  fs.writeFileSync(path.join(s.python, "lib", "python3.14", "os.py"), "half written");
  const library = path.dirname(s.python);
  fs.mkdirSync(path.join(library, ".python-new", "lib"), { recursive: true });
  fs.writeFileSync(path.join(library, ".python-new", "lib", "junk"), "x");
  fs.mkdirSync(path.join(library, ".python-old"), { recursive: true });
  const cut = await prepare(s);
  assert.equal(cut.result.ok && cut.result.pythonCopied, true);
  assert.equal(read(path.join(s.python, "lib", "python3.14", "os.py")), PYTHON["lib/python3.14/os.py"]);
  assert.deepEqual(fs.readdirSync(library).sort(), ["board", "python"]);
  // a list that is not JSON
  fs.writeFileSync(path.join(s.python, "python.json"), "{ broken");
  const broken = await prepare(s);
  assert.equal(broken.result.ok && broken.result.pythonCopied, true);
  assert.equal(read(path.join(s.python, "python.json")), read(path.join(s.resources, "python.json")));
});

test("a bundle file or link that is not the one the build listed copies nothing and keeps the copy that was there", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  const before = treeOf(s.python);
  for (const [py, text] of [[{ files: { ...PYTHON, "lib/python3.14/os.py": "# os 2\n" }, corrupt: "lib/python3.14/os.py" },
                             "Facilitator could not set up the board's Python. lib/python3.14/os.py in the app is not the file the build listed"],
                            [{ files: { ...PYTHON, "lib/python3.14/os.py": "# os 2\n" }, wrongLink: "bin/python" },
                             "Facilitator could not set up the board's Python. bin/python in the app is not the link the build listed"]] as [PythonStand, string][]) {
    const s2 = stand(PROGRAM, "0.4.15", {}, py);
    const { result, lines } = await prepare(s2);
    assert.deepEqual(result, { ok: false, step: "python", text });
    assert.deepEqual(treeOf(s2.python), before, "the copy changed");
    assert.deepEqual(fs.readdirSync(path.dirname(s2.python)).sort(), ["board", "python"], "a half copy stayed");
    assert.ok(lines.some(l => l.event === "failed" && l.step === "python" && l.level === "error"));
  }
});

test("a bundle with no usable Python list is called damaged, and nothing is copied", async () => {
  const s = stand(PROGRAM);
  for (const text of [null, "not json", pyList({ "../x": HASH })]) {
    if (text === null) fs.rmSync(path.join(s.resources, "python.json"));
    else fs.writeFileSync(path.join(s.resources, "python.json"), text);
    const { result } = await prepare(s);
    assert.deepEqual(result, { ok: false, step: "damaged", text: "This copy of Facilitator is damaged. Download it again. Its list of Python files is missing or unreadable." });
    assert.equal(fs.existsSync(s.python), false);
    assert.equal(fs.existsSync(path.join(s.folder, "app")), false);
  }
});

test("the copy never reaches into the board folder: a link where the copy should be is replaced, not followed", async () => {
  const s = stand(PROGRAM);
  const elsewhere = path.join(root, "someone else's python");
  fs.mkdirSync(elsewhere);
  fs.writeFileSync(path.join(elsewhere, "keep"), "x");
  fs.mkdirSync(path.dirname(s.python), { recursive: true });
  fs.symlinkSync(elsewhere, s.python);
  const { result } = await prepare(s);
  assert.equal(result.ok && result.pythonCopied, true);
  assert.equal(fs.lstatSync(s.python).isSymbolicLink(), false);
  assert.deepEqual(fs.readdirSync(elsewhere), ["keep"]);
  assert.equal(read(path.join(elsewhere, "keep")), "x");
  assert.deepEqual(fs.readdirSync(s.folder).sort(), [".agents", "app", "data", "facilitator", "facilitator-command", "install.sh", "program.json"]);
});

test("the checked install is exported for Facilitator Uno's copy, and on its own writes only the program into the folder", () => {
  const s = stand(PROGRAM);
  const source = path.join(s.resources, "board");
  const text = read(path.join(source, "program.json"));
  const listed = parseManifest(text)!;
  fs.mkdirSync(path.join(s.folder, "data"), { recursive: true });
  fs.writeFileSync(path.join(s.folder, "data", "state.json"), "cards");
  fs.writeFileSync(path.join(s.folder, "uno.json"), "record");
  installProgram(s.folder, source, listed, text, null);
  for (const [rel, body] of Object.entries(PROGRAM)) assert.equal(read(path.join(s.folder, rel)), body, rel);
  assert.equal(read(path.join(s.folder, "program.json")), text);
  assert.equal(read(path.join(s.folder, "data", "state.json")), "cards");
  assert.equal(read(path.join(s.folder, "uno.json")), "record");
  assert.deepEqual(fs.readdirSync(s.folder).sort(), [".agents", "app", "data", "facilitator", "facilitator-command", "install.sh", "program.json", "uno.json"]);
  assert.deepEqual(fs.readdirSync(s.resources).sort(), ["board", "python", "python.json"]);
  assert.equal(fs.existsSync(s.python), false, "the Python was copied");
  assert.deepEqual(called(s), []);
});

// a Facilitator Uno stand: the bundle holds the Python and its list but no program, and the
// board folder in Uno's own folder already holds the program (as facilitator _uno-program
// copies it in, program.json last), uno.json naming the cloned folder, and data/ with the
// setup marker the move writes; each left out when asked
function unoStand({ program = true, record = true, marker = true }: { program?: boolean; record?: boolean; marker?: boolean } = {}, py: PythonStand = {}): Stand {
  const s = stand(PROGRAM, "0.4.15", {}, py);
  fs.rmSync(path.join(s.resources, "board"), { recursive: true, force: true });
  const library = path.join(root, "Application Support", "Facilitator Uno");
  const folder = path.join(library, "board");
  const listed: Record<string, string> = {};
  for (const [rel, text] of Object.entries(PROGRAM)) {
    const file = path.join(folder, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    fs.chmodSync(file, text.startsWith("#!") ? 0o755 : 0o644);
    listed[rel] = sha(text);
  }
  if (program) fs.writeFileSync(path.join(folder, "program.json"), manifest(listed, "0.4.20"));
  if (record) fs.writeFileSync(path.join(folder, "uno.json"), JSON.stringify({ version: 1, checkout: path.join(root, "the clone") }, null, 2) + "\n");
  if (!fs.existsSync(path.join(folder, "data"))) fs.mkdirSync(path.join(folder, "data"), { mode: 0o700 });
  fs.writeFileSync(path.join(folder, "data", "state.json"), "the cards");
  if (marker) fs.writeFileSync(path.join(folder, SETUP_MARKER), "{}\n");
  return { ...s, folder, python: path.join(library, "python") };
}

// the times of every file under a folder, to tell a file written from one left alone
function timesOf(dir: string): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (here: string) => {
    for (const entry of fs.readdirSync(here, { withFileTypes: true })) {
      const full = path.join(here, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) walk(full);
      else out[path.relative(dir, full)] = fs.lstatSync(full).mtimeMs;
    }
  };
  walk(dir);
  return out;
}

const NOT_SET_UP_RESULT = { ok: true, copied: false, pythonCopied: false, stopped: false, venvMade: false, setupNeeded: true };

test("a Uno board's program is used as it is: nothing is copied or stopped for it, and the Python copy and the environment are made as a release's", async () => {
  const s = unoStand();
  const before = treeOf(s.folder);
  const old = new Date(Date.now() - 3600 * 1000);
  for (const rel of [...Object.keys(PROGRAM), "program.json", "uno.json"]) fs.utimesSync(path.join(s.folder, rel), old, old);
  const times = timesOf(s.folder);
  const { result, lines } = await prepare(s, { program: "present" });
  assert.deepEqual(result, { ok: true, copied: false, pythonCopied: true, stopped: false, venvMade: true, setupNeeded: false });
  // the program, its list and the record are as they were, byte for byte and untouched
  const after = treeOf(s.folder);
  for (const rel of Object.keys(before)) assert.equal(after[rel], before[rel], rel);
  for (const [rel, t] of Object.entries(times)) assert.equal(fs.lstatSync(path.join(s.folder, rel)).mtimeMs, t, rel + " was written");
  assert.deepEqual(fs.readdirSync(s.folder).sort(), [".agents", "app", "data", "facilitator", "facilitator-command", "install.sh", "program.json", "uno.json"]);
  for (const left of [".program-new", ".program-old", "program.json.tmp"]) assert.equal(fs.existsSync(path.join(s.folder, left)), false, left);
  // the Python is copied beside the board folder, in Uno's own folder, and the environment made from that copy
  assert.equal(read(path.join(s.python, "python.json")), read(path.join(s.resources, "python.json")));
  const copied = treeOf(s.python);
  delete copied["python.json"];
  assert.deepEqual(copied, treeOf(path.join(s.resources, "python")));
  const venv = path.join(s.folder, "data", ".venv");
  assert.equal(venvHome(read(path.join(venv, "pyvenv.cfg"))), path.join(s.python, "bin"));
  assert.equal(read(s.marker + ".python").trim(), `-m venv --without-pip --system-site-packages ${venv}`);
  assert.equal(fs.realpathSync(path.join(venv, "bin", "python3")), path.join(s.python, "bin", "python3.14"));
  assert.deepEqual(fs.readdirSync(path.dirname(s.python)).sort(), ["board", "python"]);
  // nothing was stopped, and the board's data is as it was
  assert.deepEqual(called(s), []);
  assert.equal(read(path.join(s.folder, "data", "state.json")), "the cards");
  const ready = lines.find(l => l.kind === "board-folder" && l.event === "ready")!;
  assert.deepEqual([ready.copied, ready.python_copied, ready.stopped, ready.venv_made, ready.setup_needed, ready.version],
                   [false, true, false, true, false, "0.4.20"]);
  // the bundle carries no program, and none was asked for
  assert.deepEqual(fs.readdirSync(s.resources).sort(), ["python", "python.json"]);

  // the next start: nothing copied, made or stopped, and no board looked for
  fs.writeFileSync(path.join(venv, "kept"), "same environment");
  const again = await prepare(s, { program: "present", probe: async () => { throw new Error("a board was looked for"); } });
  assert.deepEqual(again.result, { ok: true, copied: false, pythonCopied: false, stopped: false, venvMade: false, setupNeeded: false });
  assert.equal(read(path.join(venv, "kept")), "same environment");
  for (const [rel, t] of Object.entries(times)) assert.equal(fs.lstatSync(path.join(s.folder, rel)).mtimeMs, t, rel + " was written");
});

test("a Uno board's program differing from the app's version is still left as it is; a newer Python stops the board, as a release's", async () => {
  const s = unoStand();
  await prepare(s, { program: "present" });
  // the cloned folder copied a newer program in while the board ran: the app copies nothing over it
  fs.writeFileSync(path.join(s.folder, "app", "server.py"), "print('server from the clone')\n");
  const listed = parseManifest(read(path.join(s.folder, "program.json")))!;
  fs.writeFileSync(path.join(s.folder, "program.json"),
                   manifest({ ...listed.files, "app/server.py": sha("print('server from the clone')\n") }, "0.4.21"));
  const same = await prepare(s, { program: "present", probe: async () => { throw new Error("a board was looked for"); } });
  assert.deepEqual(same.result, { ok: true, copied: false, pythonCopied: false, stopped: false, venvMade: false, setupNeeded: false });
  assert.equal(read(path.join(s.folder, "app", "server.py")), "print('server from the clone')\n");
  // a new Uno build carrying a newer Python: the running board is stopped with the folder's
  // own command, the copy replaced and the environment made again, the program untouched
  const newer = { ...PYTHON, "lib/python3.14/os.py": "# os, newer\n" };
  const s2 = unoStand({}, { files: newer, version: "3.14.11+20261201" });
  fs.writeFileSync(path.join(s2.folder, "app", "server.py"), "print('server from the clone')\n");
  const { result } = await prepare(s2, { program: "present", probe: async () => true });
  assert.deepEqual(result, { ok: true, copied: false, pythonCopied: true, stopped: true, venvMade: true, setupNeeded: false });
  assert.deepEqual(called(s2), ["stop"]);
  assert.equal(read(path.join(s2.python, "lib", "python3.14", "os.py")), "# os, newer\n");
  assert.equal(read(path.join(s2.folder, "app", "server.py")), "print('server from the clone')\n");
});

test("W2: a Uno board folder without its program, its record or its setup marker makes nothing and stops nothing", async () => {
  const library = path.join(root, "Application Support", "Facilitator Uno");
  const cases: [string, () => Stand, string][] = [
    ["no board folder at all", () => { const s = unoStand(); fs.rmSync(library, { recursive: true, force: true }); return s; }, "program.json"],
    ["no program.json", () => unoStand({ program: false }), "program.json"],
    ["a program.json that does not read", () => { const s = unoStand(); fs.writeFileSync(path.join(s.folder, "program.json"), "{ broken"); return s; }, "program.json"],
    ["no uno.json", () => unoStand({ record: false }), "uno.json"],
    ["a uno.json naming no absolute folder", () => { const s = unoStand(); fs.writeFileSync(path.join(s.folder, "uno.json"), '{"version": 1, "checkout": "clone"}'); return s; }, "uno.json"],
    ["no setup marker", () => unoStand({ marker: false }), SETUP_MARKER],
  ];
  for (const [name, make, missing] of cases) {
    for (const entry of fs.readdirSync(root)) fs.rmSync(path.join(root, entry), { recursive: true, force: true });
    const s = make();
    const tree = fs.existsSync(library) ? treeOf(library) : null;
    const { result, lines } = await prepare(s, { program: "present", probe: async () => { throw new Error("a board was looked for"); } });
    assert.deepEqual(result, NOT_SET_UP_RESULT, name);
    assert.deepEqual(fs.existsSync(library) ? treeOf(library) : null, tree, name + ": something was written");
    assert.equal(fs.existsSync(s.python), false, name + ": the Python was copied");
    assert.equal(fs.existsSync(path.join(s.folder, "data", ".venv")), false, name + ": an environment was made");
    assert.deepEqual(called(s), [], name);
    assert.equal(fs.existsSync(s.marker + ".python"), false, name + ": python ran");
    const said = lines.filter(l => l.kind === "board-folder");
    assert.deepEqual(said, [{ kind: "board-folder", event: "not-set-up", folder: s.folder, missing }], name);
  }
});

test("a release board's folder is laid out as before when no program step is named", async () => {
  const s = stand(PROGRAM);
  const named = await prepare(s, { program: "bundle" });
  assert.equal(named.result.ok && named.result.copied, true);
  for (const entry of fs.readdirSync(root)) fs.rmSync(path.join(root, entry), { recursive: true, force: true });
  const s2 = stand(PROGRAM);
  const unnamed = await prepare(s2);
  assert.deepEqual(unnamed.result, named.result);
  assert.equal(fs.existsSync(path.join(s2.folder, "uno.json")), false);
});
