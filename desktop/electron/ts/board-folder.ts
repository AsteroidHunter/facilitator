// a release build's board folder: the board's program copied out of the bundle into one
// folder of the app's own, the bundled Python copied beside that folder, a virtual
// environment of that copy in data/.venv, and the check that the person's setup has run.
// the bundle is never written and never run from, since the board's files and the
// agents' key live in a folder that looks like a cloned one (desktop/electron/README.md).
// called before the board is started, for the release layout and for Facilitator Uno's,
// whose board folder holds its program already (copied in from a cloned folder) and gets
// everything else as a release's does
const fs: typeof import("node:fs") = require("node:fs");
const net: typeof import("node:net") = require("node:net");
const path: typeof import("node:path") = require("node:path");
const crypto: typeof import("node:crypto") = require("node:crypto");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { parseManifest, sameProgram, topLevelEntries, droppedEntries, venvMadeFrom, parsePythonList, samePython, PYTHON_LIST }: import("./pure/board-folder").Api =
  require("./pure/board-folder");
const { parseAnswer, decideMoveAction }: import("./pure/move-check").Api = require("./pure/move-check");
const { UNO_RECORD, unoCheckoutOf }: import("./pure/uno").Api = require("./pure/uno");

// the file the setup writes when it has run, which the first-open screen fills
const SETUP_MARKER = path.join("data", ".facilitator-app-setup.json");
// the record the move into this folder left (which the move's command writes), and how
// long the check may take
const MOVE_RECORD = path.join("data", ".moved-from.json");
const MOVE_CHECK_MS = 10 * 60 * 1000;
const STOP_WAIT_MS = 60000;
const VENV_WAIT_MS = 120000;
const PROBE_MS = 800;
// what the folder's own stop is told in its environment so it stops the board and leaves the operator (app/facilitator,
// KEEP_OPERATOR): the agents the operator keeps then run on across an update that changed no Python
const KEEP_OPERATOR = "FACILITATOR_KEEP_OPERATOR";
// the first words of each failure, then the reason; drafts for the person to approve
const WORDS = {
  folder: "Facilitator could not make its board folder.",
  damaged: "This copy of Facilitator is damaged. Download it again.",
  stop: "The board that was running could not be stopped.",
  program: "Facilitator could not put the board's program in place.",
  python: "Facilitator could not set up the board's Python.",
  venv: "Facilitator could not set up the board's Python.",
  node: "Facilitator could not set up the program its agents run on.",
};
// a step whose command fails without saying why: a plain reason in place of the first
// words, and the command's raw line under it, in a code block; drafts for the person to approve
const NO_REASON = {
  stop: "Could not stop your old board.",
  venv: "Could not set up the board's Python.",
};
// what a Python started from here must not inherit
const PYTHON_VARS = ["PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "VIRTUAL_ENV", "__PYVENV_LAUNCHER__"];

function readOr(file: string): string | null {
  try { return fs.readFileSync(file, "utf8"); } catch (e) { return null; }
}

function lexists(file: string): boolean {
  try { fs.lstatSync(file); return true; } catch (e) { return false; }
}

function sha256(bytes: Buffer): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

// whether two paths are the same place on disk, links resolved; false when either is not there
function samePlace(a: string, b: string): boolean {
  try { return fs.realpathSync(a) === fs.realpathSync(b); } catch (e) { return false; }
}

function lastLine(text: string): string {
  const lines = String(text || "").trim().split("\n").map(line => line.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : "";
}

function run(file: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; timeout: number }): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise(resolve => {
    execFile(file, args, { ...options, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ status: error ? (typeof error.code === "number" ? error.code : null) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

// whether anything answers on the loopback port: a plain connect, which asks nothing
function answers(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (value: boolean) => { socket.destroy(); resolve(value); };
    socket.setTimeout(PROBE_MS, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

// the program copied beside the folder's own, every file checked against the manifest
// (the bundle's file before it is written and the copy after), then each top-level entry
// swapped into place and program.json written last, so a copy that stopped half way
// is told from a whole one by that file. data/ is never touched. throws with the reason
function installProgram(folder: string, source: string, manifest: ProgramManifest, manifestText: string, before: ProgramManifest | null) {
  const staging = path.join(folder, ".program-new");
  const aside = path.join(folder, ".program-old");
  fs.rmSync(staging, { recursive: true, force: true });
  fs.rmSync(aside, { recursive: true, force: true });
  try {
    for (const [rel, hash] of Object.entries(manifest.files)) {
      const from = path.join(source, rel);
      const bytes = fs.readFileSync(from);
      if (sha256(bytes) !== hash) throw new Error(`${rel} in the app is not the file the build listed`);
      const to = path.join(staging, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, bytes);
      fs.chmodSync(to, (fs.statSync(from).mode & 0o777) | 0o200);
      if (sha256(fs.readFileSync(to)) !== hash) throw new Error(`${rel} was not copied whole`);
    }
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.mkdirSync(aside);
  const moved: string[] = [];
  const placed: string[] = [];
  try {
    const staged = topLevelEntries(manifest);
    for (const entry of [...staged, ...droppedEntries(before, manifest)]) {
      const target = path.join(folder, entry);
      if (lexists(target)) {
        fs.renameSync(target, path.join(aside, entry));
        moved.push(entry);
      }
      if (staged.includes(entry)) {
        fs.renameSync(path.join(staging, entry), target);
        placed.push(entry);
      }
    }
    const tmp = path.join(folder, "program.json.tmp");
    fs.writeFileSync(tmp, manifestText);
    fs.renameSync(tmp, path.join(folder, "program.json"));
  } catch (error) {
    for (const entry of placed) fs.rmSync(path.join(folder, entry), { recursive: true, force: true });
    for (const entry of moved) { try { fs.renameSync(path.join(aside, entry), path.join(folder, entry)); } catch (e) { /* the next launch copies again */ } }
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(aside, { recursive: true, force: true });
  fs.rmSync(staging, { recursive: true, force: true });
}

// the copy of the bundle's Python kept beside the board folder
// (~/Library/Application Support/Facilitator/python). it is kept so the facilitator
// command, the board and its operator, which all run on data/.venv made from this copy,
// still work after the app is dragged to the Trash, for facilitator cleanup to run on; it
// is a stopgap, meant to be simplified later. installed the way the program is: staged
// beside the copy, every file checked against the bundle's list (the bundle's file before
// it is written and the copy after) with its executable bits kept, every link made as
// listed, then swapped in whole and the list written into it last, so a copy that stopped
// half way has no list and is made again at the next start. nothing in the board folder
// is touched. throws with the reason, leaving the copy that was there
function installPython(copy: string, source: string, list: PythonList, listText: string) {
  const staging = path.join(path.dirname(copy), ".python-new");
  const aside = path.join(path.dirname(copy), ".python-old");
  fs.rmSync(staging, { recursive: true, force: true });
  fs.rmSync(aside, { recursive: true, force: true });
  try {
    for (const [rel, hash] of Object.entries(list.files)) {
      const from = path.join(source, rel);
      const stat = fs.lstatSync(from);
      const bytes = stat.isFile() ? fs.readFileSync(from) : null;
      if (!bytes || sha256(bytes) !== hash) throw new Error(`${rel} in the app is not the file the build listed`);
      const to = path.join(staging, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, bytes);
      fs.chmodSync(to, (stat.mode & 0o777) | 0o200);
      if (sha256(fs.readFileSync(to)) !== hash) throw new Error(`${rel} was not copied whole`);
    }
    // the links after every file, so no file is ever written through one
    for (const [rel, target] of Object.entries(list.links)) {
      let found = null;
      try { found = fs.readlinkSync(path.join(source, rel)); } catch (e) { found = null; }
      if (found !== target) throw new Error(`${rel} in the app is not the link the build listed`);
      const to = path.join(staging, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.symlinkSync(target, to);
    }
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  try {
    if (lexists(copy)) fs.renameSync(copy, aside);
    fs.renameSync(staging, copy);
    const tmp = path.join(copy, PYTHON_LIST + ".tmp");
    fs.writeFileSync(tmp, listText);
    fs.renameSync(tmp, path.join(copy, PYTHON_LIST));
  } catch (error) {
    if (lexists(aside)) {
      fs.rmSync(copy, { recursive: true, force: true });
      try { fs.renameSync(aside, copy); } catch (e) { /* the next launch copies again */ }
    }
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(aside, { recursive: true, force: true });
}

// what a Facilitator Uno board folder lacks before it is set up, the first of: its program
// (program.json, which facilitator _uno-program writes last), the record naming the cloned
// folder it comes from (uno.json), and the setup marker (which the move into it writes);
// null when it has all three
function unoMissing(folder: string): string | null {
  if (!parseManifest(readOr(path.join(folder, "program.json")))) return "program.json";
  if (!unoCheckoutOf(readOr(path.join(folder, UNO_RECORD)))) return UNO_RECORD;
  if (!fs.existsSync(path.join(folder, SETUP_MARKER))) return SETUP_MARKER;
  return null;
}

// lays the folder out and leaves it ready to start the board from; never starts it.
//  - program "present" (Facilitator Uno): the folder must already hold its program, the
//    record naming its cloned folder and the setup marker; while one is missing nothing is
//    made, nothing is stopped and setupNeeded is true. the program is never copied, so no
//    board is stopped for it, and the bundle's own program list is never read
//  - the folder and its data/ (mode 0700) are made
//  - when the folder's program differs from the bundle's (program "bundle", a release's),
//    or the Python copy's list from the bundle's, a board answering on the port is stopped
//    with the folder's own command, and what differs is copied in. the operator, and the
//    agents it keeps, are left running by that stop (FACILITATOR_KEEP_OPERATOR=1 in the
//    command's environment, which a program that knows it honours and an older one ignores)
//    unless the Python copy changed: the operator runs on that Python, whose old files the copy
//    is about to replace, so it stops too
//  - data/.venv is made again unless it is a virtual environment of the Python copy, and
//    whenever the copy was replaced: the environment sees the copy's packages
//    (--system-site-packages) and its pyvenv.cfg names the same folder before and after,
//    so a newer Python in the same place would otherwise go unnoticed
//  - setupNeeded tells whether the setup has not run yet (its marker is missing)
async function prepareBoardFolder({ folder, resources, python, port, log, program = "bundle", env = process.env, probe = answers }: BoardFolderOptions): Promise<BoardFolderResult> {
  const fail = (step: keyof typeof WORDS, detail: string): BoardFolderResult => {
    log({ kind: "board-folder", event: "failed", step, folder, detail, level: "error" });
    return { ok: false, step, text: `${WORDS[step]} ${detail}` };
  };
  const failSilent = (step: keyof typeof NO_REASON, raw: string): BoardFolderResult => {
    log({ kind: "board-folder", event: "failed", step, folder, detail: raw, level: "error" });
    return { ok: false, step, text: NO_REASON[step], code: raw };
  };
  const said = (done: { stdout: string; stderr: string }) => lastLine(done.stderr) || lastLine(done.stdout);
  const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
  const bundled = program === "bundle";
  if (!bundled) {
    const missing = unoMissing(folder);
    if (missing) {
      log({ kind: "board-folder", event: "not-set-up", folder, missing });
      return { ok: true, copied: false, pythonCopied: false, stopped: false, venvMade: false, setupNeeded: true };
    }
  }
  try {
    fs.mkdirSync(folder, { recursive: true });
    const data = path.join(folder, "data");
    if (!lexists(data)) fs.mkdirSync(data, { mode: 0o700 });
  } catch (error) {
    return fail("folder", `${folder}: ${reason(error)}`);
  }

  const source = path.join(resources, "board");
  const present = parseManifest(readOr(path.join(folder, "program.json")));
  const manifestText = bundled ? readOr(path.join(source, "program.json")) : null;
  const manifest = bundled ? parseManifest(manifestText) : present;
  if (!manifest || (bundled && manifestText === null)) return fail("damaged", "Its list of program files is missing or unreadable.");
  const pythonListText = readOr(path.join(resources, PYTHON_LIST));
  const pythonListed = parsePythonList(pythonListText);
  if (!pythonListed || pythonListText === null) return fail("damaged", "Its list of Python files is missing or unreadable.");
  const programChanged = bundled && !sameProgram(manifest, present);
  const pythonChanged = !samePython(pythonListed, parsePythonList(readOr(path.join(python, PYTHON_LIST))));
  let copied = false;
  let pythonCopied = false;
  let stopped = false;
  if (programChanged || pythonChanged) {
    const command = path.join(folder, "facilitator-command");
    if (fs.existsSync(command) && await probe(port)) {
      const done = await run(command, ["stop"], { cwd: folder, env: pythonChanged ? env : { ...env, [KEEP_OPERATOR]: "1" },
                                                   timeout: STOP_WAIT_MS });
      if (done.status !== 0) {
        return said(done) ? fail("stop", said(done)) : failSilent("stop", `facilitator stop ended with ${done.status}.`);
      }
      stopped = true;
    }
  }
  if (programChanged) {
    try {
      installProgram(folder, source, manifest, manifestText!, present);
      copied = true;
    } catch (error) {
      return fail("program", reason(error));
    }
  }
  if (pythonChanged) {
    try {
      installPython(python, path.join(resources, "python"), pythonListed, pythonListText);
      pythonCopied = true;
    } catch (error) {
      return fail("python", reason(error));
    }
  }

  const pythonBin = path.join(python, "bin");
  const venv = path.join(folder, "data", ".venv");
  const venvPython = path.join(venv, "bin", "python3");
  const madeFrom = () => venvMadeFrom(readOr(path.join(venv, "pyvenv.cfg")), pythonBin, samePlace) && samePlace(venvPython, path.join(pythonBin, "python3"));
  let venvMade = false;
  if (pythonCopied || !madeFrom()) {
    fs.rmSync(venv, { recursive: true, force: true });
    const clean: NodeJS.ProcessEnv = { ...env, PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1" };
    for (const name of PYTHON_VARS) delete clean[name];
    const done = await run(path.join(pythonBin, "python3"), ["-m", "venv", "--without-pip", "--system-site-packages", venv],
                           { cwd: folder, env: clean, timeout: VENV_WAIT_MS });
    if (done.status !== 0) {
      return said(done) ? fail("venv", said(done)) : failSilent("venv", `python3 -m venv ended with ${done.status}.`);
    }
    if (!madeFrom()) return fail("venv", "The environment it made does not use the app's Python.");
    venvMade = true;
  }

  const setupNeeded = !fs.existsSync(path.join(folder, SETUP_MARKER));
  log({ kind: "board-folder", event: "ready", folder, version: manifest.version, copied, python_copied: pythonCopied, stopped,
        venv_made: venvMade, setup_needed: setupNeeded });
  return { ok: true, copied, pythonCopied, stopped, venvMade, setupNeeded };
}

// the 7 days after an old cloned folder's board was moved in: at each app start, once the
// folder is ready, `facilitator _move-check` says whether the old folder is still as the
// move left it and its cards are all here. due (7 days of that): the old folder goes to
// the Trash through trash() and the record is deleted. fail: the old folder and its marker
// stay, and the failure is written into the record so the countdown stops for good. every
// start with no record costs one file read. never throws; logs one line
async function checkMoveFrom({ folder, log, trash, env = process.env, now = () => new Date() }: MoveCheckOptions): Promise<MoveCheckResult> {
  const recordFile = path.join(folder, MOVE_RECORD);
  const text = readOr(recordFile);
  if (text === null) return { did: "nothing", why: "no record" };
  let record: MoveRecord | null = null;
  try { record = JSON.parse(text); } catch (e) { record = null; }
  let answer = null;
  if (record && typeof record.old === "string" && !record.failed) {
    const done = await run(path.join(folder, "facilitator-command"), ["_move-check"], { cwd: folder, env, timeout: MOVE_CHECK_MS });
    answer = parseAnswer(done.stdout);
    if (!answer) log({ kind: "move-check", event: "no-answer", status: done.status, detail: lastLine(done.stderr) || lastLine(done.stdout) });
  }
  const action = decideMoveAction(record, answer);
  if (action.do === "trash") {
    try {
      await trash(action.path);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      log({ kind: "move-check", event: "trash-failed", old: action.path, detail: reason, level: "error" });
      return { did: "nothing", why: `the old folder could not be moved to the Trash: ${reason}` };
    }
    try { fs.unlinkSync(recordFile); } catch (e) { /* the next start finds no old folder and says so once */ }
    log({ kind: "move-check", event: "trashed", old: action.path });
    return { did: "trashed", path: action.path };
  }
  if (action.do === "stop") {
    const failed = { reason: action.reason, at: now().toISOString() };
    try {
      const tmp = recordFile + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify({ ...record, failed }, null, 2) + "\n");
      fs.renameSync(tmp, recordFile);
    } catch (e) { /* the check fails the same way next start */ }
    log({ kind: "move-check", event: "failed", old: record && record.old, detail: action.reason, level: "error" });
    return { did: "stopped", reason: action.reason };
  }
  return { did: "nothing", why: action.why };
}

// installProgram is also Facilitator Uno's copy from a cloned folder (scripts/uno-program.mjs)
module.exports = { prepareBoardFolder, checkMoveFrom, installProgram, SETUP_MARKER, MOVE_RECORD, WORDS, NO_REASON } satisfies Api;
export type Api = { prepareBoardFolder: typeof prepareBoardFolder; checkMoveFrom: typeof checkMoveFrom; installProgram: typeof installProgram; SETUP_MARKER: typeof SETUP_MARKER; MOVE_RECORD: typeof MOVE_RECORD; WORDS: typeof WORDS; NO_REASON: typeof NO_REASON };
