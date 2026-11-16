// the test build, the personal build (E1, E18) and the release build. the test build: packaged with
// @electron/packager, its fuses flipped with @electron/fuses, moved to out/test/,
// then one signature over the whole bundle and the checks of step 4.13. the personal
// build: a copy of the checked test build with the board's checkout baked in
// (--checkout, else the folder beside this worktree) and the node inspect fuse off,
// signed again, checked and compared file by file with the test build, and with
// --install <folder> copied there with ditto and compared again. each build is
// signed ad hoc, or with the identity FACILITATOR_SIGN_IDENTITY names (a local
// certificate, so macOS keeps its answers across rebuilds). every build bakes the
// fingerprints of what it was built from (source.mjs), which facilitator restart
// compares with the checkout to tell whether the app changed. an install is two
// steps, which facilitator restart runs apart, with the running copy closed between
// them: stage <folder> copies the checked personal copy in beside the installed one,
// and switch <folder> puts it in its place. the release build (--arch arm64|x64, one
// chip per build, arm64 unless asked) is packaged like the test build with the inspect
// fuse off, carries the board's Python (python.mjs) and the board's program
// (program.mjs) in Resources/python and Resources/board, bakes {"layout": "app"}
// where the others bake a checkout, is signed inside out with the hardened runtime
// under its own app ID (release.mjs; ad hoc, or with the identity
// FACILITATOR_SIGN_IDENTITY names), which also writes the Python's fingerprint list,
// Resources/python.json, from the signed files, and is moved to out/release-<arch>/. the Uno build
// (this Mac's chip only, no --arch) is packaged like the release build under its own
// name and app ID with the inspect fuse off, carries the board's Python but no program,
// with the Python's fingerprint list beside it as a release's (written before its one
// signature, which seals it), bakes {"layout": "uno"} and no checkout, is signed and
// checked as the personal build is with the release build's Python checks added, is moved
// to out/uno/, and with
// --install <folder> is staged and switched in there as the personal copy is. each kind's
// name, app ID, signing and the folders it carries come from kinds.mjs. nothing here
// ever opens any app it builds
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { packager } from "@electron/packager";
import { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } from "@electron/fuses";
import { extractFile, listPackage } from "@electron/asar";
import { ELECTRON_VERSION, PROJECT, WORKTREE, electronDownload, parseArch } from "./env.mjs";
import { stagePty } from "./pty.mjs";
import { boardDataIn } from "./board-data.mjs";
import { fingerprint } from "./source.mjs";
import { LIPO_ARCH, PYTHON_MINOR, binOf, canRun, hostChip, machOArchs, stagePython } from "./python.mjs";
import { programFiles, stageProgram } from "./program.mjs";
import { checkNodeProgram, placeNode, stageNode } from "./node.mjs";
import { KINDS, bakedFor, bakedMatches, carried, installKindFrom, installedIn, stagedIn } from "./kinds.mjs";
import { hardenedChecks, pythonListMatches, signHardened, signingFrom, timestampWanted, writePythonList } from "./release.mjs";

const { test: TEST, owner: OWNER, release: RELEASE, uno: UNO } = KINDS;
const OUT = path.join(PROJECT, "out");
const TEST_APP = path.join(OUT, "test", `${TEST.name}.app`);
const OWNER_APP = path.join(OUT, "owner", `${OWNER.name}.app`);
const UNO_APP = path.join(OUT, "uno", `${UNO.name}.app`);
const CHECKED = path.join(OUT, "test", "checked.json");
const OWNER_CHECKED = path.join(OUT, "owner", "checked.json");
const UNO_CHECKED = path.join(OUT, "uno", "checked.json");
// the checked copy each kind that installs is installed from
const CHECKED_COPY: Partial<Record<BuildKindName, { app: string; checked: string }>> = {
  owner: { app: OWNER_APP, checked: OWNER_CHECKED },
  uno: { app: UNO_APP, checked: UNO_CHECKED },
};
const CARRIED: CarriedFolder[] = ["python", "board", "node"];
const SHARED = path.join(WORKTREE, "desktop", "shared");
const ICNS = path.join(SHARED, "build", "facilitator.icns");
// the icon's source, as make_icns.py reads it: the Mac icon, a rounded tile on a transparent 1024 px canvas
const MARK = path.join(WORKTREE, "app", "assets", "m-icon-mac-1024.png");
// the menu bar item's template images, made from the board's squid (make_tray.py)
const SQUID = path.join(WORKTREE, "app", "assets", "m-splash-squid.png");
const TRAY = ["trayTemplate.png", "trayTemplate@2x.png"].map(name => path.join(SHARED, "build", name));
const PYTHON = path.join(WORKTREE, "data", ".venv", "bin", "python3");
// the folder that was cloned, beside this worktree, unless --checkout names another;
// the board's port is its own data/run.config.json's, read at every launch, so no
// port is baked
const OWNER_CHECKOUT = path.join(path.dirname(WORKTREE), "facilitator");
// a signing identity of the person's own (a local code signing certificate), else ad hoc
const SIGN_IDENTITY = process.env.FACILITATOR_SIGN_IDENTITY || "";
// the app's version is the board's it was built from: the label on the board's home
// page, which the board's usage counts read the same way (app/usage_counts.py). the
// build stamps it: the packager writes appVersion into the archive's package.json, so
// the version in this project's own package.json and lockfile is not kept in step
// with the label, and the fingerprints (source.mts) leave it out
const VERSION = (() => {
  const label = /id="npversion">v([0-9]+\.[0-9]+\.[0-9]+)</.exec(
    fs.readFileSync(path.join(WORKTREE, "app", "index.html"), "utf8"));
  if (!label) throw new Error("app/index.html carries no version label");
  return label[1];
})();
// pages read by chromium's own file loader, beside the archive (deviation 15)
const PAGES = [["status", "status.html"], ["status", "status.js"], ["find", "find.html"], ["find", "find.js"]];
const PAGE_NAMES = PAGES.map(([, name]) => name);
// the first-open screen's page, its sheet, script and the board's mark, and the sign-in box's script and
// sheet (which Settings on the board's page has the app hand it too, settings-sign-in.ts), in a folder of
// their own beside the archive (Resources/setup/), where the page finds xterm's files at ../terminal/vendor
const SETUP_FILES = ["setup.html", "setup.css", "setup.js", "sign-in-box.js", "sign-in-box.css", "mark.png"];
const SETUP_STAGE = path.join(OUT, "staging", "setup");
// the terminal's page, the shared folder whole (terminal/ beside the archive), and
// node-pty's runtime files (node-pty/ beside it), whose spawn-helper must stay
// executable and whose pty.node is loaded by the main process
const TERMINAL = path.join(SHARED, "terminal");
// the page's fonts are in it too (terminal/fonts: the sheet, IBM Plex's files, their licence),
// as the page's policy lets it read nothing but its own files
const TERMINAL_FILES = ["terminal.html", "terminal.css", "terminal.js", "keys.js", "vendor/xterm.js",
                        "vendor/xterm.css", "vendor/addon-fit.js", "vendor/LICENSE-xterm.txt",
                        ...fs.readdirSync(path.join(TERMINAL, "fonts")).sort().map(name => `fonts/${name}`)];
const PTY_STAGE = path.join(OUT, "staging", "node-pty");
const ptyFiles: (arch: Chip) => string[] = arch => ["package.json", "LICENSE", "lib/index.js", "lib/unixTerminal.js",
  `prebuilds/darwin-${arch}/pty.node`, `prebuilds/darwin-${arch}/spawn-helper`];
// what the bundled Python must import: the board's libraries (cryptography by the
// module that loads its compiled core) and the standard modules the board leans on
const PYTHON_IMPORTS = ["uvicorn", "starlette", "anyio", "cryptography.hazmat.primitives.asymmetric.ec", "http_ece",
                        "dateutil.rrule", "ssl", "sqlite3"];
// what macOS shows when the app asks: programs in its terminal sending Apple Events,
// and the board's folder picker listing the person's protected folders (the server
// the app starts asks in the app's name)
const USAGE_KEYS = ["NSAppleEventsUsageDescription", "NSDesktopFolderUsageDescription",
                    "NSDocumentsFolderUsageDescription", "NSDownloadsFolderUsageDescription",
                    "NSMicrophoneUsageDescription"];
const FUSE_NAMES = ["RunAsNode", "EnableCookieEncryption", "EnableNodeOptionsEnvironmentVariable",
  "EnableNodeCliInspectArguments", "EnableEmbeddedAsarIntegrityValidation", "OnlyLoadAppFromAsar",
  "LoadBrowserProcessSpecificV8Snapshot", "GrantFileProtocolExtraPrivileges", "WasmTrapHandlers"];

function fuseConfig(inspect: boolean): FuseWanted {
  return {
    version: FuseVersion.V1,
    strictlyRequireAllFuses: true,
    resetAdHocDarwinSignature: false,   // the whole bundle is signed below, with no old flags kept
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: inspect,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: false,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    [FuseV1Options.WasmTrapHandlers]: true,
  };
}

function run(cmd: string, args: string[]) {
  const got = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { status: got.status, out: (got.stdout || "") + (got.stderr || "") };
}

function say(step: string, value: object) {
  console.log(JSON.stringify({ step, ...value }));
}

function plist(app: string, key: string, file = path.join(app, "Contents", "Info.plist")) {
  const got = run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", file]);
  return got.status === 0 ? got.out.trim() : null;
}

// test, `owner` and uno: one signature over the whole bundle, as always; release: inside
// out with the hardened runtime (release.mjs)
async function sign(app: string, kind: BuildKind) {
  if (kind.signing === "hardened") {
    const asked = signingFrom();
    say("sign inside out with the hardened runtime", await signHardened(app, asked, timestampWanted(asked, false)));
    return;
  }
  const identity = SIGN_IDENTITY || "-";
  const signed = run("/usr/bin/codesign", ["--force", "--deep", "--sign", identity, app]);
  say(`codesign --force --deep --sign ${SIGN_IDENTITY ? "<FACILITATOR_SIGN_IDENTITY>" : "-"}`,
      { status: signed.status, out: signed.out.trim().slice(-2000) });
  if (signed.status !== 0) throw new Error(SIGN_IDENTITY ? "the signature with FACILITATOR_SIGN_IDENTITY failed"
                                                         : "the ad hoc signature failed");
}

// staged is what a build carrying the board's Python staged (a release's holds its
// program folder too); null for the test and personal builds
async function check(app: string, kind: BuildKind, staged: PythonStaged | ReleaseStaged | null = null) {
  const arch: Chip = staged ? staged.arch : "arm64";
  const results: Record<string, boolean> = {};
  const verify = run("/usr/bin/codesign", ["--verify", "--deep", "--strict", "--verbose=2", app]);
  results.verify = verify.status === 0;
  say("codesign --verify --deep --strict --verbose=2", { status: verify.status, out: verify.out.trim() });
  const shown = run("/usr/bin/codesign", ["-dv", "--verbose=4", app]);
  const flags = /flags=(\S+)/.exec(shown.out);
  // ad hoc, or signed by the identity FACILITATOR_SIGN_IDENTITY names (C5)
  const adhoc = !!flags && flags[1].includes("adhoc");
  const authority = (/^Authority=(.*)$/m.exec(shown.out) || [])[1] || null;
  results.signature = SIGN_IDENTITY ? !adhoc && !!authority && authority.includes(SIGN_IDENTITY) : adhoc;
  if (kind.signing === "hardened") {
    // the hardened runtime and the release ID, on the bundle and on every Mach-O file in it
    const hardened = hardenedChecks(app, kind);
    Object.assign(results, hardened.results);
    say("hardened signature", { ...hardened.said, results: hardened.results });
  } else {
    results.noRuntime = !!flags && !flags[1].includes("runtime");
  }
  say("codesign -dv --verbose=4", { status: shown.status, out: shown.out.trim() });
  say("signature", { kind: adhoc ? "ad hoc" : "identity", authority, as_asked: results.signature });
  const attrs = run("/usr/bin/xattr", ["-lr", app]);
  results.noQuarantine = !attrs.out.includes("com.apple.quarantine");
  say("xattr -lr", { status: attrs.status, quarantine: !results.noQuarantine,
                     attributes: [...new Set((attrs.out.match(/com\.apple\.[a-zA-Z.]+/g) || []))] });
  const wire: FuseWire = await getCurrentFuseWire(app);
  const fuses: Record<string, string> = {};
  const want = fuseConfig(kind.inspect);
  let fusesOk = true;
  for (let i = 0; i < FUSE_NAMES.length; i++) {
    const on = wire[i] === 49;   // "1"
    fuses[FUSE_NAMES[i]] = wire[i] === 49 ? "on" : wire[i] === 48 ? "off" : String(wire[i]);
    if (on !== want[i]) fusesOk = false;
  }
  results.fuses = fusesOk;
  say("fuse read-back", { fuses, matches: fusesOk });
  const info: Record<string, string | null> = {};
  for (const key of ["CFBundleName", "CFBundleDisplayName", "CFBundleExecutable", "CFBundleIdentifier",
                     "CFBundleShortVersionString", "CFBundleVersion", "CFBundleIconFile", "LSMinimumSystemVersion",
                     ...USAGE_KEYS, "LSApplicationCategoryType"])
    info[key] = plist(app, key);
  results.info = info.CFBundleName === kind.name && info.CFBundleIdentifier === kind.appId &&
                 info.CFBundleShortVersionString === VERSION && USAGE_KEYS.every(key => !!info[key]);
  say("Info.plist", { info });
  // the Node the app carries (every kind runs agents): its program in Contents/Helpers for the build's
  // chip, signed (the whole bundle's signature, or a release's own inside-out one, which hardenedChecks
  // holds to node-entitlements.plist), not needing a newer macOS than the app, and, as a copy outside
  // the bundle, running a script that works the JIT hard and WebAssembly and a stand-in adapter's round trip
  const nodeChecked = checkNodeProgram(app, arch, info.LSMinimumSystemVersion);
  Object.assign(results, nodeChecked.results);
  say("node", { ...nodeChecked.said, results: nodeChecked.results });
  // the renderer helper is named after the app, and its ID is the app's with .helper, as
  // the packager names them
  const helperPlist = path.join(app, "Contents", "Frameworks", `${kind.name} Helper (Renderer).app`, "Contents", "Info.plist");
  const renderer = { CFBundleIdentifier: plist(app, "CFBundleIdentifier", helperPlist),
                     CFBundleName: plist(app, "CFBundleName", helperPlist) };
  results.helper = renderer.CFBundleIdentifier === `${kind.appId}.helper` &&
                   renderer.CFBundleName === `${kind.name} Helper (Renderer)`;
  say("a helper's Info.plist", renderer);
  const icon = path.join(app, "Contents", "Resources", info.CFBundleIconFile || "");
  results.icon = fs.existsSync(icon) && fs.existsSync(ICNS) &&
                 sha256(fs.readFileSync(icon)) === sha256(fs.readFileSync(ICNS));
  say("icon", { file: info.CFBundleIconFile, same_as_shared_icns: results.icon });
  const asar = path.join(app, "Contents", "Resources", "app.asar");
  const entries = listPackage(asar, {} as import("@electron/asar").ListOptions);
  results.asar = entries.every(e => e === "/package.json" || e === "/src" || e.startsWith("/src/")) &&
                 !entries.some(e => PAGES.some(([dir, name]) => e === `/src/${dir}/${name}`)) &&
                 !entries.some(e => SETUP_FILES.some(name => e === `/src/setup/${name}`)) &&
                 entries.includes("/src/find/find-preload.js") && entries.includes("/src/status/status-preload.js") &&
                 entries.includes("/src/setup/setup-preload.js") &&
                 entries.includes("/src/terminal/terminal-preload.js") && entries.includes("/src/terminal/shade-preload.js") &&
                 entries.includes("/src/board/board-preload.js") &&
                 // the operator runs the agents on the Node the app carries, so no agent host and no utility
                 // process's entry are in the archive
                 !entries.includes("/src/agent-host.js") && !entries.includes("/src/agent-shim.js");
  say("app.asar", { entries, only_package_json_and_src: results.asar });
  // electron's app.getVersion() reads the archive's package.json, not the plist: the
  // launch line and the terminal's TERM_PROGRAM_VERSION carry it, so it is the board's
  // too, as the build stamped it (whatever version this project's package.json holds)
  let packaged = null;
  try { packaged = JSON.parse(extractFile(asar, "package.json").toString("utf8")).version; } catch (e) { packaged = null; }
  results.version = packaged === VERSION;
  say("version", { board: VERSION, package_json: packaged, same: results.version });
  const resources = path.join(app, "Contents", "Resources");
  const baked = JSON.parse(fs.readFileSync(path.join(resources, "facilitator-app.json"), "utf8"));
  // a release build bakes the layout of an installed app and no checkout at all, and a
  // Uno build its own layout and no checkout either
  results.baked = bakedMatches(kind, baked);
  // the board's Python and program beside the archive exactly when the kind carries them
  const folders = Object.fromEntries(CARRIED.map(name => [name, fs.existsSync(path.join(resources, name))]));
  results.carried = CARRIED.every(name => folders[name] === carried(kind).includes(name));
  say("carried beside the archive", { wanted: carried(kind), present: folders });
  const beside = ["board_guard.py", "usable.js", ...PAGE_NAMES, ...TRAY.map(file => path.basename(file))];
  const present = Object.fromEntries(beside.map(name => [name, fs.existsSync(path.join(resources, name))]));
  // the setup page, byte for byte the source's, beside the archive
  const setupSame = Object.fromEntries(SETUP_FILES.map(name => {
    const inApp = path.join(resources, "setup", name);
    return [`setup/${name}`, fs.existsSync(inApp) && sha256(fs.readFileSync(inApp)) === sha256(fs.readFileSync(path.join(PROJECT, "src", "setup", name)))];
  }));
  results.resources = Object.values(present).every(Boolean) && Object.values(setupSame).every(Boolean);
  say("resources", { "facilitator-app.json": baked, port_baked: "port" in baked, ...present, ...setupSame });
  // the terminal's page byte for byte the shared folder's; node-pty's files there,
  // with spawn-helper executable
  const terminalSame = Object.fromEntries(TERMINAL_FILES.map(name => {
    const inApp = path.join(resources, "terminal", name);
    return [name, fs.existsSync(inApp) && sha256(fs.readFileSync(inApp)) === sha256(fs.readFileSync(path.join(TERMINAL, name)))];
  }));
  const ptyPresent = Object.fromEntries(ptyFiles(arch).map(name => [name, fs.existsSync(path.join(resources, "node-pty", name))]));
  const helper = path.join(resources, "node-pty", "prebuilds", `darwin-${arch}`, "spawn-helper");
  const helperExecutable = fs.existsSync(helper) && (fs.statSync(helper).mode & 0o111) === 0o111;
  results.terminal = Object.values(terminalSame).every(Boolean) && Object.values(ptyPresent).every(Boolean) &&
                     helperExecutable;
  say("terminal", { page_same_as_shared: terminalSame, node_pty: ptyPresent, spawn_helper_executable: helperExecutable });
  // no file the board writes may travel inside an app (board-data.mjs)
  const data = boardDataIn(app);
  results.noBoardData = data.length === 0;
  say("board data files", { found: data });
  if (staged) Object.assign(results, checkPython(app, kind, staged));
  if (staged && holdsBoard(staged)) Object.assign(results, checkBoard(app, staged));
  const du = run("/usr/bin/du", ["-sk", app]);
  say("du -sk", { kb: Number(du.out.trim().split(/\s+/)[0]) });
  const ok = Object.values(results).every(Boolean);
  say("checks", { ok, results });
  return { ok, results, baked };
}

// whether what a build staged holds a program folder (a release's)
function holdsBoard(staged: PythonStaged | ReleaseStaged): staged is ReleaseStaged {
  return typeof (staged as Partial<ReleaseStaged>).board === "string";
}

// runs the bundled Python on the modules the board needs, from a folder of its own, with
// bytecode writing left on, as the board would run it. a build for the other chip runs
// under Rosetta where that is installed; otherwise nothing runs and the line says so
function importsRun(app: string, arch: Chip) {
  const python = path.join(app, "Contents", "Resources", "python");
  if (!canRun(arch)) return null;
  const code = "import importlib, json, platform, sys\n" +
    "mods = [importlib.import_module(name) for name in sys.argv[1:]]\n" +
    "from cryptography.hazmat.primitives import hashes\n" +
    "from cryptography.hazmat.primitives.asymmetric import ec\n" +
    "ec.generate_private_key(ec.SECP256R1()).sign(b'x', ec.ECDSA(hashes.SHA256()))\n" +
    "print(json.dumps({'version': sys.version.split()[0], 'machine': platform.machine(), 'prefix': sys.prefix, " +
    "'outside': [m.__name__ for m in mods if not getattr(m, '__file__', sys.prefix).startswith(sys.prefix)]}))";
  const env = { ...process.env };
  delete env.PYTHONDONTWRITEBYTECODE;
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "release-python-"));
  const args = [binOf(python), "-I", "-c", code, ...PYTHON_IMPORTS];
  const direct = arch === hostChip();
  const got = spawnSync(direct ? args[0] : "/usr/bin/arch", direct ? args.slice(1) : ["-x86_64", ...args],
                        { encoding: "utf8", cwd, env });
  fs.rmSync(cwd, { recursive: true, force: true });
  return { status: got.status, out: (got.stdout || "").trim(), err: (got.stderr || "").trim().slice(-1000) };
}

// the checks of a build that carries the board's Python (release and uno): the app and
// every Mach-O file in the Python are for the asked chip alone, the Python is the staged
// one, imports the board's modules and signs with the push key's curve, and running
// Python wrote nothing into the bundle
function checkPython(app: string, kind: BuildKind, staged: PythonStaged) {
  const results: Record<string, boolean> = {};
  const resources = path.join(app, "Contents", "Resources");
  const python = path.join(resources, "python");
  const want = LIPO_ARCH[staged.arch];
  const main = run("/usr/bin/lipo", ["-archs", path.join(app, "Contents", "MacOS", kind.name)]);
  results.electronChip = main.status === 0 && main.out.trim() === want;
  const archs = machOArchs(python);
  const wrong = [...archs].filter(([, list]) => list.length !== 1 || list[0] !== want).map(([name, list]) => `${name}: ${list.join(" ")}`);
  results.pythonChip = archs.has(path.join("bin", `python${PYTHON_MINOR}`)) && wrong.length === 0;
  say("python chips", { want, mach_o_files: archs.size, not_the_chip: wrong });
  // signing inside out writes a new signature into each of Python's Mach-O files, so
  // those are matched by name, and every other file byte for byte
  results.pythonSame = (() => {
    const a = inventory(staged.python);
    const b = inventory(python);
    return [...new Set([...a.keys(), ...b.keys()])].every(key => a.has(key) && b.has(key) &&
                                                         (archs.has(key) || a.get(key) === b.get(key))) && a.size > 0;
  })();
  const before = inventory(app);
  const ran = importsRun(app, staged.arch);
  if (ran === null) {
    say("python imports", { skipped: `${staged.arch} code cannot run on this Mac` });
  } else {
    let seen: PythonProbe = {};
    try { seen = JSON.parse(ran.out); } catch (e) { seen = {}; }
    results.pythonImports = ran.status === 0 && seen.machine === LIPO_ARCH[staged.arch] && seen.prefix !== undefined && fs.realpathSync(python) === fs.realpathSync(seen.prefix) &&
                            Array.isArray(seen.outside) && seen.outside.length === 0;
    say("python imports", { modules: PYTHON_IMPORTS, status: ran.status, ...seen, err: ran.err });
  }
  const after = inventory(app);
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(key => before.get(key) !== after.get(key));
  results.bundleUnchanged = changed.length === 0;
  say("bundle after running python", { files: after.size, changed });
  // the Python's list beside it names its files as they are in the signed app (a release's
  // hardened checks hold it to that already, after its inside-out signing)
  if (kind.signing !== "hardened") {
    results.pythonList = pythonListMatches(app);
    say("python list", { matches: results.pythonList });
  }
  return results;
}

// the checks only a release build has: the board's program folder holds exactly the
// files git tracks for it, matching its manifest, modes included
function checkBoard(app: string, staged: ReleaseStaged) {
  const results: Record<string, boolean> = {};
  const resources = path.join(app, "Contents", "Resources");
  const python = path.join(resources, "python");
  const board = path.join(resources, "board");
  let manifest: ProgramManifest = {};
  try { manifest = JSON.parse(fs.readFileSync(path.join(board, "program.json"), "utf8")); } catch (e) { manifest = {}; }
  const listed = manifest.files || {};
  const tracked = programFiles(WORKTREE);
  const held = inventory(board);
  held.delete("program.json");
  const sameFiles = tracked.length === Object.keys(listed).length && tracked.length === held.size &&
                    tracked.every(file => listed[file.rel] !== undefined && held.get(file.rel) === listed[file.rel]);
  const modesOk = tracked.every(file => {
    const mode = fs.statSync(path.join(board, file.rel)).mode;
    return file.executable ? (mode & 0o111) === 0o111 : (mode & 0o111) === 0;
  });
  results.program = manifest.layout === "app" && manifest.version === staged.version && sameFiles && modesOk;
  say("program", { layout: manifest.layout, version: manifest.version, files: tracked.length, listed: Object.keys(listed).length,
                   on_disk: held.size, same_as_manifest: sameFiles, modes_match_git: modesOk,
                   no_tests_or_ts: !tracked.some(file => /^app\/(tests|ts)\//.test(file.rel)) });
  const kb = (dir: string) => Number(run("/usr/bin/du", ["-sk", dir]).out.trim().split(/\s+/)[0]);
  say("sizes", { python_kb: kb(python), board_kb: kb(board), python: staged.python });
  return results;
}

function sha256(buf: Buffer) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// every file of a bundle, relative, with its hash (a link by its target)
function inventory(app: string) {
  const out: Map<string, string> = new Map();
  const walk: (dir: string) => void = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(app, full);
      if (entry.isSymbolicLink()) out.set(rel, "link:" + fs.readlinkSync(full));
      else if (entry.isDirectory()) walk(full);
      else out.set(rel, sha256(fs.readFileSync(full)));
    }
  };
  walk(app);
  return out;
}

// Node for a chip staged into the build's staging folder, checked against the pin (node.mjs); the program, the
// licence and the pin are put into a bundle by placeNodeIn
async function stageNodeFor(chip: Chip, staging: string): Promise<NodeStaged> {
  const staged = await stageNode(chip, staging);
  say("node staged", { chip, version: staged.version, tarball_sha256: staged.tarballSha256, bytes: staged.bytes,
                       gzip_bytes: staged.gzipBytes });
  return staged;
}

// the staged Node put into the packaged bundle, with the bundle's size before and after, the sizes the plan
// measured (about 113 MB more in the app and 37 MB more to download), so a run's report holds them for each chip
function placeNodeIn(packaged: string, staged: NodeStaged) {
  const kb = (dir: string) => Number(run("/usr/bin/du", ["-sk", dir]).out.trim().split(/\s+/)[0]);
  const before = kb(packaged);
  placeNode(packaged, staged);
  say("node placed", { chip: staged.chip, bundle_kb_before: before, bundle_kb_after: kb(packaged), node_bytes: staged.bytes,
                       node_gzip_bytes: staged.gzipBytes });
}

// the icon is made again whenever the board's mark is newer than it, and the menu
// bar item's two images whenever the squid is newer than either
function makeImages() {
  if (!fs.existsSync(ICNS) || fs.statSync(ICNS).mtimeMs < fs.statSync(MARK).mtimeMs) {
    const icon = run(PYTHON, [path.join(SHARED, "icon", "make_icns.py")]);
    say("make_icns.py", { status: icon.status, out: icon.out.trim() });
    if (icon.status !== 0) throw new Error("the icon could not be made");
  }
  if (TRAY.some(file => !fs.existsSync(file) || fs.statSync(file).mtimeMs < fs.statSync(SQUID).mtimeMs)) {
    const tray = run(PYTHON, [path.join(SHARED, "icon", "make_tray.py")]);
    say("make_tray.py", { status: tray.status, out: tray.out.trim() });
    if (tray.status !== 0) throw new Error("the menu bar item's images could not be made");
  }
}

// the packager's copy of the app for a chip, in a folder of its own that is removed
// first; returns the .app inside it
async function pack(kind: BuildKind, arch: Chip, bakedFile: string, ptyStage: string, out: string) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.rmSync(SETUP_STAGE, { recursive: true, force: true });
  fs.mkdirSync(SETUP_STAGE, { recursive: true });
  for (const name of SETUP_FILES) fs.copyFileSync(path.join(PROJECT, "src", "setup", name), path.join(SETUP_STAGE, name));
  const [appDir] = await packager({
    dir: PROJECT,
    name: kind.name,
    platform: "darwin",
    arch,
    electronVersion: ELECTRON_VERSION,
    appBundleId: kind.appId,
    appVersion: VERSION,
    buildVersion: VERSION,
    appCategoryType: "public.app-category.productivity",
    icon: ICNS,
    // the status page sits beside the archive, not in it: with the file protocol's
    // extra privileges fused off (E1), file:// pages are read by chromium's own file
    // loader, which cannot look inside app.asar
    extraResource: [path.join(SHARED, "board_guard.py"), path.join(SHARED, "probes", "usable.js"), bakedFile,
                    ...PAGES.map(([dir, name]) => path.join(PROJECT, "src", dir, name)), TERMINAL, SETUP_STAGE, ptyStage, ...TRAY],
    extendInfo: path.join(PROJECT, "scripts", "Info.extra.plist"),
    asar: true,
    prune: true,
    junk: true,
    overwrite: true,
    // the app has no runtime packages: pruning alone leaves empty scope folders and
    // npm's hidden lockfile in the archive, so node_modules is left out whole. ts holds
    // the typescript that src/ is erased from, which the app never runs. .npmrc is
    // npm's setting for this folder, which the app never reads either
    ignore: [/^\/(tests|scripts|measure|native|out|\.cache|node_modules|ts)(\/|$)/, /^\/(hook\.json|README\.md|\.npmrc)$/,
             /^\/src\/status\/status\.(html|js)$/, /^\/src\/find\/find\.(html|js)$/,
             /^\/src\/setup\/(setup\.(html|css|js)|sign-in-box\.(css|js)|mark\.png)$/],
    download: electronDownload(),
    out,
  });
  return path.join(appDir, `${kind.name}.app`);
}

async function buildTest() {
  const staging = path.join(OUT, "staging");
  fs.mkdirSync(staging, { recursive: true });
  const bakedFile = path.join(staging, "facilitator-app.json");
  const built = fingerprint();
  say("fingerprints", built);
  fs.writeFileSync(bakedFile, JSON.stringify(bakedFor(TEST, built)) + "\n");
  makeImages();
  const pty = stagePty(PTY_STAGE, "arm64");
  say("node-pty staged", pty);
  const node = await stageNodeFor("arm64", staging);
  const packaged = await pack(TEST, "arm64", bakedFile, PTY_STAGE, path.join(OUT, "packager"));
  say("packager", { out: packaged });
  placeNodeIn(packaged, node);
  await flipFuses(packaged, fuseConfig(TEST.inspect));
  fs.rmSync(path.join(OUT, "test"), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, "test"), { recursive: true });
  fs.renameSync(packaged, TEST_APP);
  fs.rmSync(path.join(OUT, "packager"), { recursive: true, force: true });
  await sign(TEST_APP, TEST);
  const checked = await check(TEST_APP, TEST);
  if (!checked.ok) throw new Error("the test build's checks did not all pass");
  fs.writeFileSync(CHECKED, JSON.stringify({ checked: new Date().toISOString(), results: checked.results }) + "\n");
  say("done", { app: TEST_APP });
}

// the release build for one chip: the test build's packaging, the board's Python and
// program copied in beside the archive, the inspect fuse off, {"layout": "app"} baked
// in place of a checkout, then signed inside out with the hardened runtime and checked.
// Resources/python and Resources/board are copied with ditto after packaging: the
// packager's own copy of extra resources rewrites a relative link to an absolute path
// into this build's folders, and Python's bin/ is made of such links
async function buildRelease(arch: Chip) {
  const staging = path.join(OUT, "staging");
  const here = path.join(staging, `release-${arch}`);
  const outDir = path.join(OUT, `release-${arch}`);
  const app = path.join(outDir, `${RELEASE.name}.app`);
  fs.mkdirSync(here, { recursive: true });
  const bakedFile = path.join(here, "facilitator-app.json");
  const built = fingerprint();
  say("fingerprints", built);
  fs.writeFileSync(bakedFile, JSON.stringify(bakedFor(RELEASE, built)) + "\n");
  makeImages();
  say("node-pty staged", stagePty(path.join(here, "node-pty"), arch));
  const python = await stagePython(arch, staging);
  say("python staged", { ...python, python: path.relative(PROJECT, python.python), runner: path.relative(PROJECT, python.runner) });
  const board = path.join(staging, "board");
  say("program staged", stageProgram(WORKTREE, board, VERSION));
  const node = await stageNodeFor(arch, staging);
  const packagerOut = path.join(OUT, `packager-release-${arch}`);
  const packaged = await pack(RELEASE, arch, bakedFile, path.join(here, "node-pty"), packagerOut);
  say("packager", { out: packaged });
  const resources = path.join(packaged, "Contents", "Resources");
  for (const [from, name] of [[python.python, "python"], [board, "board"]]) {
    const copied = run("/usr/bin/ditto", [from, path.join(resources, name)]);
    if (copied.status !== 0) throw new Error(`ditto could not copy ${name} into the app: ${copied.out}`);
  }
  placeNodeIn(packaged, node);
  await flipFuses(packaged, fuseConfig(RELEASE.inspect));
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.renameSync(packaged, app);
  fs.rmSync(packagerOut, { recursive: true, force: true });
  await sign(app, RELEASE);
  const checked = await check(app, RELEASE, { arch, python: python.python, board, version: VERSION });
  if (!checked.ok) throw new Error(`the ${arch} release build's checks did not all pass`);
  fs.writeFileSync(path.join(outDir, "checked.json"), JSON.stringify({ checked: new Date().toISOString(), arch, results: checked.results }) + "\n");
  say("done", { app, arch });
}

// --checkout <folder> and --install <folder> after "owner"
function ownerOptions(argv: string[]) {
  const at: (name: string) => string | undefined = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const checkout = path.resolve(at("--checkout") || OWNER_CHECKOUT);
  if (!fs.existsSync(path.join(checkout, "app", "facilitator")))
    throw new Error("--checkout must name a board's checkout (a folder with app/facilitator)");
  const install = at("--install") === undefined ? null : path.resolve(at("--install")!);
  return { checkout: fs.realpathSync(checkout), install };
}

// the checked copy of a kind (the personal build's, or Uno's) into a folder of the person's
// (~/Applications for the personal build), in two steps so the copy that runs is closed
// only for the moment of the second: stage copies it whole with ditto beside the
// installed one (.Facilitator.app.new or .Facilitator Uno.app.new, which is no bundle)
// and compares it file by file; switch, once nothing runs from the installed copy,
// renames it aside, renames the staged one into its place and removes the old. the
// names come from kinds.mjs (installedIn, stagedIn)
const runningFrom: (target: string) => boolean = target => run("/usr/bin/pgrep", ["-f", path.join(target, "Contents", "MacOS") + "/"]).status === 0;

function checkedCopy(kind: BuildKind) {
  const copy = CHECKED_COPY[kind.kind];
  if (!copy) throw new Error(`a ${kind.kind} build is never installed`);
  return copy;
}

function stage(folder: string, kind: BuildKind) {
  const copy = checkedCopy(kind);
  if (!fs.existsSync(copy.checked)) throw new Error(`build and check the ${kind.kind} copy first`);
  const staged = stagedIn(folder, kind);
  fs.mkdirSync(folder, { recursive: true });
  fs.rmSync(staged, { recursive: true, force: true });
  const copied = run("/usr/bin/ditto", [copy.app, staged]);
  if (copied.status !== 0) throw new Error("ditto failed: " + copied.out);
  const a = inventory(copy.app);
  const b = inventory(staged);
  const differ = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
  const verify = run("/usr/bin/codesign", ["--verify", "--deep", "--strict", staged]);
  say("stage", { app: staged, same_as_checked: differ.length === 0, differing: differ, verify: verify.status === 0 });
  if (differ.length || verify.status !== 0) {
    fs.rmSync(staged, { recursive: true, force: true });
    throw new Error("the staged copy differs from the checked one");
  }
  return staged;
}

// a copy that has just quit can leave a helper behind for a moment, so the check
// that nothing runs from the installed copy waits a few seconds before it refuses
async function switchIn(folder: string, kind: BuildKind) {
  checkedCopy(kind);
  const target = installedIn(folder, kind);
  const staged = stagedIn(folder, kind);
  if (!fs.existsSync(staged)) throw new Error("nothing is staged in " + folder);
  const deadline = Date.now() + 5000;
  while (runningFrom(target)) {
    if (Date.now() > deadline) throw new Error(`${kind.name} is running from ${folder}; quit it first`);
    await new Promise(done => setTimeout(done, 200));
  }
  const old = path.join(folder, `.${kind.name}.app.old`);
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(target)) fs.renameSync(target, old);
  fs.renameSync(staged, target);
  fs.rmSync(old, { recursive: true, force: true });
  const verify = run("/usr/bin/codesign", ["--verify", "--deep", "--strict", target]);
  say("install", { app: target, verify: verify.status === 0 });
  if (verify.status !== 0) throw new Error("the installed copy's signature does not verify");
  return target;
}

async function install(folder: string, kind: BuildKind) {
  if (runningFrom(installedIn(folder, kind))) throw new Error(`${kind.name} is running from ${folder}; quit it first`);
  stage(folder, kind);
  return switchIn(folder, kind);
}

async function buildOwner(argv: string[]) {
  if (!fs.existsSync(CHECKED)) throw new Error("build and check the test build first");
  const options = ownerOptions(argv);
  fs.rmSync(path.join(OUT, "owner"), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, "owner"), { recursive: true });
  const copied = run("/usr/bin/ditto", [TEST_APP, OWNER_APP]);
  if (copied.status !== 0) throw new Error("ditto failed: " + copied.out);
  // the test build's fingerprints stay: the personal copy is built from the same files
  const fromTest = JSON.parse(fs.readFileSync(path.join(TEST_APP, "Contents", "Resources", "facilitator-app.json"), "utf8"));
  const baked = bakedFor(OWNER, fromTest, options.checkout);
  // the person's CLAUDE_CONFIG_DIR or CODEX_HOME would go into baked.env only from the
  // person's own answer (root Q6), never from this session's environment
  fs.writeFileSync(path.join(OWNER_APP, "Contents", "Resources", "facilitator-app.json"), JSON.stringify(baked) + "\n");
  await flipFuses(OWNER_APP, fuseConfig(OWNER.inspect));
  await sign(OWNER_APP, OWNER);
  const checked = await check(OWNER_APP, OWNER);
  const a = inventory(TEST_APP);
  const b = inventory(OWNER_APP);
  const differ = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k)).sort();
  say("compare with the test build", { differing: differ });
  const lines = [...b.entries()].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([k, v]) => `${v}  ${k}`);
  say("owner build", { app: OWNER_APP, sha256: sha256(Buffer.from(lines.join("\n") + "\n")), files: lines.length });
  if (!checked.ok) throw new Error("the personal build's checks did not all pass");
  fs.writeFileSync(OWNER_CHECKED, JSON.stringify({ checked: new Date().toISOString(), results: checked.results }) + "\n");
  const installed = options.install ? await install(options.install, OWNER) : null;
  say("done", { app: OWNER_APP, installed });
}

// --install <folder> after "uno"; Uno bakes no checkout, so --checkout is refused
function unoOptions(argv: string[]) {
  if (argv.includes("--checkout")) throw new Error("build:uno bakes no checkout, so it takes no --checkout");
  const at = argv.indexOf("--install");
  if (at < 0) return { install: null };
  const folder = argv[at + 1];
  if (!folder || folder.startsWith("--")) throw new Error("name the folder after --install");
  return { install: path.resolve(folder) };
}

// the Uno build for this Mac's chip: the release build's packaging under the uno kind's
// name and app ID, the board's Python copied in beside the archive as a release's is,
// and no program (a Uno board gets its program from the checkout, never from the
// bundle); the inspect fuse off, one signature over the whole bundle as the personal build
// has, the personal build's checks with the release's Python checks, then out/uno/ and its
// checked.json. which folders go in is kinds.mjs's carried(), which the check holds the
// bundle to. never opened
async function buildUno(argv: string[]) {
  const options = unoOptions(argv);
  const arch = hostChip();
  const staging = path.join(OUT, "staging");
  const here = path.join(staging, `uno-${arch}`);
  const outDir = path.dirname(UNO_APP);
  fs.mkdirSync(here, { recursive: true });
  const bakedFile = path.join(here, "facilitator-app.json");
  const built = fingerprint();
  say("fingerprints", built);
  fs.writeFileSync(bakedFile, JSON.stringify(bakedFor(UNO, built)) + "\n");
  makeImages();
  say("node-pty staged", stagePty(path.join(here, "node-pty"), arch));
  const python = await stagePython(arch, staging);
  say("python staged", { ...python, python: path.relative(PROJECT, python.python), runner: path.relative(PROJECT, python.runner) });
  const from: Partial<Record<CarriedFolder, string>> = { python: python.python };
  const node = await stageNodeFor(arch, staging);
  const packagerOut = path.join(OUT, `packager-uno-${arch}`);
  const packaged = await pack(UNO, arch, bakedFile, path.join(here, "node-pty"), packagerOut);
  say("packager", { out: packaged });
  const resources = path.join(packaged, "Contents", "Resources");
  // Node is put in by placeNodeIn: its program in Contents/Helpers, not a folder copied whole
  for (const name of carried(UNO).filter(name => name !== "node")) {
    const source = from[name];
    if (!source) throw new Error(`the Uno build stages no ${name}`);
    const copied = run("/usr/bin/ditto", [source, path.join(resources, name)]);
    if (copied.status !== 0) throw new Error(`ditto could not copy ${name} into the app: ${copied.out}`);
  }
  placeNodeIn(packaged, node);
  // the Python's list, by which the app copies the Python out beside the board folder
  // (board-folder.js), as a release's; the signature over the whole bundle seals it
  const listed = writePythonList(packaged);
  say("python list", { files: Object.keys(listed.files).length, links: Object.keys(listed.links).length });
  await flipFuses(packaged, fuseConfig(UNO.inspect));
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.renameSync(packaged, UNO_APP);
  fs.rmSync(packagerOut, { recursive: true, force: true });
  await sign(UNO_APP, UNO);
  const checked = await check(UNO_APP, UNO, { arch, python: python.python, version: VERSION });
  if (!checked.ok) throw new Error("the Uno build's checks did not all pass");
  fs.writeFileSync(UNO_CHECKED, JSON.stringify({ checked: new Date().toISOString(), arch, results: checked.results }) + "\n");
  const installed = options.install ? await install(options.install, UNO) : null;
  say("done", { app: UNO_APP, arch, installed });
}

// stage and switch name the folder the installed copy is in
function folderArg() {
  const folder = process.argv[3];
  if (!folder || folder.startsWith("--")) throw new Error("name the folder the app is installed in");
  return path.resolve(folder);
}

const which = process.argv[2];
try {
  const argv = process.argv.slice(3);
  // the Uno build is for this Mac's chip alone, so it takes no --arch at all
  if (which === "uno" && argv.includes("--arch")) throw new Error("--arch is for the release build; build:uno is for this Mac's chip");
  const arch = parseArch(argv);
  if (which !== "release" && arch !== "arm64") throw new Error("--arch is for the release build; the others are arm64");
  if (which === "release") await buildRelease(arch);
  else if (which === "test") await buildTest();
  else if (which === "owner") await buildOwner(argv);
  else if (which === "uno") await buildUno(argv);
  else if (which === "stage") say("done", { staged: stage(folderArg(), installKindFrom(argv)) });
  else if (which === "switch") say("done", { installed: await switchIn(folderArg(), installKindFrom(argv)) });
  else throw new Error("say test, owner, release, uno, stage or switch");
} catch (error) {
  say("error", { error: String((error && error.message) || error) });
  process.exit(1);
}
