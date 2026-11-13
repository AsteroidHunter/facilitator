// a release build's board folder (ts/board-folder.ts, ts/pure/board-folder.ts): the
// rules for telling programs apart, and the laying out of a folder from a stand-in
// Resources folder (a small program with its program.json, a Python that makes
// environments) in a temporary folder whose path has a space in it
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { after, afterEach, before, test }: typeof import("node:test") = require("node:test");
const rules: import("../../ts/pure/board-folder").Api = require("../../src/pure/board-folder");
const { prepareBoardFolder, installProgram, SETUP_MARKER }: import("../../ts/board-folder").Api = require("../../src/board-folder");

const { parseManifest, sameProgram, topLevelEntries, droppedEntries, venvHome, venvMadeFrom } = rules;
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
echo "stop said this" >&2
exit \${FAKE_STOP_STATUS:-0}
`;

interface Stand { resources: string; folder: string; marker: string }

// a Resources folder holding a program of the given files (name to text) and a python, and
// the board folder beside it, whose path has a space
function stand(files: Record<string, string>, version = "0.4.15", { corrupt = "" } = {}): Stand {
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
  const bin = path.join(resources, "python", "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "python3"), FAKE_PYTHON, { mode: 0o755 });
  return { resources, folder: path.join(root, "Application Support", "Facilitator", "board"), marker: path.join(root, "marker") };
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
  return prepareBoardFolder({ folder: s.folder, resources: s.resources, port: 38167, log: line => lines.push(line),
                              probe: async () => false, ...extra, env }).then(result => ({ result, lines }));
}

const read = (file: string) => fs.readFileSync(file, "utf8");
const mode = (file: string) => fs.statSync(file).mode & 0o777;
const called = (s: Stand) => (fs.existsSync(s.marker) ? read(s.marker).trim().split("\n") : []);

test("the first launch makes the folder, copies the program, makes the environment and asks for the setup", async () => {
  const s = stand(PROGRAM);
  const { result, lines } = await prepare(s);
  assert.deepEqual(result, { ok: true, copied: true, stopped: false, venvMade: true, setupNeeded: true });
  for (const [rel, text] of Object.entries(PROGRAM)) {
    assert.equal(read(path.join(s.folder, rel)), text, rel);
    assert.equal(mode(path.join(s.folder, rel)), text.startsWith("#!") ? 0o755 : 0o644, rel + "'s mode");
  }
  assert.equal(read(path.join(s.folder, "program.json")), read(path.join(s.resources, "board", "program.json")));
  assert.equal(mode(path.join(s.folder, "data")), 0o700);
  assert.deepEqual(fs.readdirSync(s.folder).sort(), [".agents", "app", "data", "facilitator", "facilitator-command", "install.sh", "program.json"]);
  // the environment is the bundled Python's, made without pip and seeing its packages
  const venv = path.join(s.folder, "data", ".venv");
  assert.match(read(path.join(venv, "pyvenv.cfg")), new RegExp(`^home = ${path.join(s.resources, "python", "bin").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  assert.equal(read(s.marker + ".python").trim(), `-m venv --without-pip --system-site-packages ${venv}`);
  // nothing was run from the bundle but the python, and nothing was stopped
  assert.deepEqual(called(s), []);
  const ready = lines.find(l => l.kind === "board-folder" && l.event === "ready")!;
  assert.deepEqual([ready.copied, ready.stopped, ready.venv_made, ready.setup_needed, ready.version], [true, false, true, true, "0.4.15"]);
  // the bundle itself is as it was
  assert.deepEqual(fs.readdirSync(s.resources).sort(), ["board", "python"]);
});

test("a second launch with the same program copies nothing and keeps the environment", async () => {
  const s = stand(PROGRAM);
  await prepare(s);
  fs.writeFileSync(path.join(s.folder, "data", ".facilitator-app-setup.json"), "{}");
  fs.writeFileSync(path.join(s.folder, "data", ".venv", "kept"), "same environment");
  const old = new Date(Date.now() - 3600 * 1000);
  fs.utimesSync(path.join(s.folder, "app", "server.py"), old, old);
  const { result, lines } = await prepare(s, { probe: async () => { throw new Error("a board was looked for"); } });
  assert.deepEqual(result, { ok: true, copied: false, stopped: false, venvMade: false, setupNeeded: false });
  assert.equal(fs.statSync(path.join(s.folder, "app", "server.py")).mtimeMs, old.getTime(), "a file was written");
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
  assert.deepEqual(result, { ok: true, copied: true, stopped: true, venvMade: false, setupNeeded: true });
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
  assert.equal(venvHome(read(path.join(venv, "pyvenv.cfg"))), path.join(s.resources, "python", "bin"));
  // the link in it leads somewhere else (another minor version of Python)
  fs.rmSync(path.join(venv, "bin", "python3"));
  fs.symlinkSync("/nonexistent/python3.15", path.join(venv, "bin", "python3"));
  const older = await prepare(s);
  assert.equal(older.result.ok && older.result.venvMade, true);
  assert.equal(fs.realpathSync(path.join(venv, "bin", "python3")), fs.realpathSync(path.join(s.resources, "python", "bin", "python3")));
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

test("an environment that cannot be made is a failure with Python's last line", async () => {
  const s = stand(PROGRAM);
  const { result, lines } = await prepare(s, { env: { ...process.env, FAKE_MARKER: s.marker, FAKE_VENV_STATUS: "1" } });
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.step, "venv");
  assert.match(!result.ok ? result.text : "", /^Facilitator could not set up the board's Python\./);
  assert.ok(lines.some(l => l.event === "failed" && l.step === "venv" && l.level === "error"));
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

// the move at first open, with a stand-in for the board folder's command: `_old-board` prints
// FAKE_OLD (or fails with FAKE_LOOK_STATUS, saying FAKE_LOOK_SAYS), and `_move-from` writes the
// setup marker and the move's line, or refuses with FAKE_REFUSE on standard error. every call is
// noted in FAKE_MARKER
const { moveOldBoard }: import("../../ts/board-folder").Api = require("../../src/board-folder");
const FAKE_MOVER = `#!/bin/sh
echo "$@" >> "$FAKE_MARKER"
case "$1" in
  _old-board)
    if [ -n "$FAKE_LOOK_SAYS" ]; then echo "$FAKE_LOOK_SAYS" >&2; fi
    if [ -n "$FAKE_OLD" ]; then echo "$FAKE_OLD"; fi
    exit \${FAKE_LOOK_STATUS:-0} ;;
  _move-from)
    if [ -n "$FAKE_REFUSE" ]; then echo "$FAKE_REFUSE" >&2; exit 1; fi
    if [ -z "$FAKE_NO_MARKER" ]; then printf '{"version": 1}\\n' > "$(dirname "$0")/data/.facilitator-app-setup.json"; fi
    echo "Your cards and settings are now in the Facilitator app!" ;;
esac
`;

function mover(extra: Record<string, string> = {}) {
  const folder = path.join(root, "Application Support", "Facilitator", "board");
  fs.mkdirSync(path.join(folder, "data"), { recursive: true });
  fs.writeFileSync(path.join(folder, "facilitator-command"), FAKE_MOVER, { mode: 0o755 });
  const marker = path.join(root, "mover-calls");
  const lines: LogLine[] = [];
  return moveOldBoard({ folder, log: line => lines.push(line), env: { ...process.env, FAKE_MARKER: marker, ...extra } })
    .then(result => ({ result, lines, folder, calls: fs.existsSync(marker) ? read(marker).trim().split("\n") : [] }));
}

test("at first open a board set up earlier is moved in with no window: the folder's command looks, then moves it, which writes the setup marker", async () => {
  const old = path.join(root, "my old clone");
  const { result, lines, folder, calls } = await mover({ FAKE_OLD: old });
  assert.deepEqual(result, { did: "moved" });
  assert.deepEqual(calls, ["_old-board", `_move-from ${old}`]);
  assert.equal(fs.existsSync(path.join(folder, SETUP_MARKER)), true);
  assert.deepEqual(lines, [{ kind: "first-open", event: "moved" }]);
});

test("with no board set up earlier nothing is moved, and the setup window comes next", async () => {
  const { result, lines, folder, calls } = await mover();
  assert.deepEqual(result, { did: "none" });
  assert.deepEqual(calls, ["_old-board"]);
  assert.equal(fs.existsSync(path.join(folder, SETUP_MARKER)), false);
  assert.deepEqual(lines, [{ kind: "first-open", event: "none" }]);
});

test("a move that is refused comes back with the move's own words for the setup window, and the setup is still not written down", async () => {
  const old = path.join(root, "my old clone");
  const refusal = `The old board in ${old} could not be stopped (TimeoutExpired).`;
  const { result, lines, folder } = await mover({ FAKE_OLD: old, FAKE_REFUSE: refusal });
  assert.deepEqual(result, { did: "refused", text: refusal });
  assert.equal(fs.existsSync(path.join(folder, SETUP_MARKER)), false);
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].kind, lines[0].event, lines[0].status, lines[0].level], ["first-open", "refused", 1, "error"]);
  assert.doesNotMatch(JSON.stringify(lines), /my old clone/, "a path was logged");
});

test("a move that ends well but leaves no setup marker is not taken as done", async () => {
  const { result } = await mover({ FAKE_OLD: path.join(root, "my old clone"), FAKE_NO_MARKER: "1" });
  assert.deepEqual(result, { did: "refused", text: "Your cards and settings are now in the Facilitator app!" });
});

test("a look that fails is shown like a refused move, never taken as no board, with what it said or how it ended", async () => {
  const said = await mover({ FAKE_LOOK_STATUS: "1", FAKE_LOOK_SAYS: "Traceback: the look broke" });
  assert.deepEqual(said.result, { did: "refused", text: "Traceback: the look broke" });
  assert.deepEqual(said.calls, ["_old-board"], "a move was tried after a failed look");
  assert.deepEqual([said.lines[0].event, said.lines[0].level], ["look-failed", "error"]);
  fs.rmSync(path.join(root, "mover-calls"), { force: true });
  const quiet = await mover({ FAKE_LOOK_STATUS: "2", FAKE_OLD: path.join(root, "my old clone") });
  assert.equal(quiet.result.did, "refused");
  assert.match(quiet.result.did === "refused" ? quiet.result.text : "", /my old clone/);
  const silent = await mover({ FAKE_LOOK_STATUS: "2" });
  assert.deepEqual(silent.result, { did: "refused", text: "facilitator _old-board ended with 2." });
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
  assert.deepEqual(fs.readdirSync(s.resources).sort(), ["board", "python"]);
  assert.deepEqual(called(s), []);
});
