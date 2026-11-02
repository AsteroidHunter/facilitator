// the test build and the owner build (E1, E18). the test build: packaged with
// @electron/packager, its fuses flipped with @electron/fuses, moved to out/test/,
// then one signature over the whole bundle and the checks of step 4.13. the owner
// build: a copy of the checked test build with the board's checkout baked in
// (--checkout, else the folder beside this worktree) and the node inspect fuse off,
// signed again, checked and compared file by file with the test build, and with
// --install <folder> copied there with ditto and compared again. each build is
// signed ad hoc, or with the identity FACILITATOR_SIGN_IDENTITY names (a local
// certificate, so macOS keeps its answers across rebuilds). every build bakes the
// fingerprints of what it was built from (source.mjs), which facilitator restart
// compares with the checkout to tell whether the app changed. an install is two
// steps, which facilitator restart runs apart, with the running copy closed between
// them: stage <folder> copies the checked owner copy in beside the installed one,
// and switch <folder> puts it in its place. nothing here ever opens either app
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { packager } from "@electron/packager";
import { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } from "@electron/fuses";
import { extractFile, listPackage } from "@electron/asar";
import { ELECTRON_VERSION, PROJECT, WORKTREE, electronDownload } from "./env.mjs";
import { stagePty } from "./pty.mjs";
import { boardDataIn } from "./board-data.mjs";
import { fingerprint } from "./source.mjs";

const NAME = "Facilitator";
const BUNDLE_ID = "local.facilitator.app";
const OUT = path.join(PROJECT, "out");
const TEST_APP = path.join(OUT, "test", `${NAME}.app`);
const OWNER_APP = path.join(OUT, "owner", `${NAME}.app`);
const CHECKED = path.join(OUT, "test", "checked.json");
const OWNER_CHECKED = path.join(OUT, "owner", "checked.json");
const SHARED = path.join(WORKTREE, "desktop", "shared");
const ICNS = path.join(SHARED, "build", "facilitator.icns");
const MARK = path.join(WORKTREE, "app", "assets", "m-icon-512.png");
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
// the terminal's page, the shared folder whole (terminal/ beside the archive), and
// node-pty's runtime files (node-pty/ beside it), whose spawn-helper must stay
// executable and whose pty.node is loaded by the main process
const TERMINAL = path.join(SHARED, "terminal");
const TERMINAL_FILES = ["terminal.html", "terminal.css", "terminal.js", "keys.js", "vendor/xterm.js",
                        "vendor/xterm.css", "vendor/addon-fit.js", "vendor/LICENSE-xterm.txt"];
const PTY_STAGE = path.join(OUT, "staging", "node-pty");
const PTY_FILES = ["package.json", "LICENSE", "lib/index.js", "lib/unixTerminal.js", "prebuilds/darwin-arm64/pty.node",
                   "prebuilds/darwin-arm64/spawn-helper"];
// what macOS shows when the app asks: programs in its terminal sending Apple Events,
// and the board's folder picker listing the person's protected folders (the server
// the app starts asks in the app's name)
const USAGE_KEYS = ["NSAppleEventsUsageDescription", "NSDesktopFolderUsageDescription",
                    "NSDocumentsFolderUsageDescription", "NSDownloadsFolderUsageDescription"];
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

function sign(app: string) {
  const identity = SIGN_IDENTITY || "-";
  const signed = run("/usr/bin/codesign", ["--force", "--deep", "--sign", identity, app]);
  say(`codesign --force --deep --sign ${SIGN_IDENTITY ? "<FACILITATOR_SIGN_IDENTITY>" : "-"}`,
      { status: signed.status, out: signed.out.trim().slice(-2000) });
  if (signed.status !== 0) throw new Error(SIGN_IDENTITY ? "the signature with FACILITATOR_SIGN_IDENTITY failed"
                                                         : "the ad hoc signature failed");
}

async function check(app: string, inspect: boolean) {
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
  results.noRuntime = !!flags && !flags[1].includes("runtime");
  say("codesign -dv --verbose=4", { status: shown.status, out: shown.out.trim() });
  say("signature", { kind: adhoc ? "ad hoc" : "identity", authority, as_asked: results.signature });
  const attrs = run("/usr/bin/xattr", ["-lr", app]);
  results.noQuarantine = !attrs.out.includes("com.apple.quarantine");
  say("xattr -lr", { status: attrs.status, quarantine: !results.noQuarantine,
                     attributes: [...new Set((attrs.out.match(/com\.apple\.[a-zA-Z.]+/g) || []))] });
  const wire: FuseWire = await getCurrentFuseWire(app);
  const fuses: Record<string, string> = {};
  const want = fuseConfig(inspect);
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
  results.info = info.CFBundleName === NAME && info.CFBundleIdentifier === BUNDLE_ID &&
                 info.CFBundleShortVersionString === VERSION && USAGE_KEYS.every(key => !!info[key]);
  say("Info.plist", { info });
  const helperPlist = path.join(app, "Contents", "Frameworks", `${NAME} Helper (Renderer).app`, "Contents", "Info.plist");
  say("a helper's Info.plist", { CFBundleIdentifier: plist(app, "CFBundleIdentifier", helperPlist),
                                 CFBundleName: plist(app, "CFBundleName", helperPlist) });
  const icon = path.join(app, "Contents", "Resources", info.CFBundleIconFile || "");
  results.icon = fs.existsSync(icon) && fs.existsSync(ICNS) &&
                 sha256(fs.readFileSync(icon)) === sha256(fs.readFileSync(ICNS));
  say("icon", { file: info.CFBundleIconFile, same_as_shared_icns: results.icon });
  const asar = path.join(app, "Contents", "Resources", "app.asar");
  const entries = listPackage(asar, {} as import("@electron/asar").ListOptions);
  results.asar = entries.every(e => e === "/package.json" || e === "/src" || e.startsWith("/src/")) &&
                 !entries.some(e => PAGES.some(([dir, name]) => e === `/src/${dir}/${name}`)) &&
                 entries.includes("/src/find/find-preload.js") && entries.includes("/src/status/status-preload.js") &&
                 entries.includes("/src/terminal/terminal-preload.js") && entries.includes("/src/terminal/shade-preload.js") &&
                 entries.includes("/src/board/board-preload.js");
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
  results.baked = !("port" in baked) && (baked.checkout === null || path.isAbsolute(baked.checkout)) &&
                  /^[0-9a-f]{64}$/.test(baked.source || "");
  const beside = ["board_guard.py", "usable.js", ...PAGE_NAMES, ...TRAY.map(file => path.basename(file))];
  const present = Object.fromEntries(beside.map(name => [name, fs.existsSync(path.join(resources, name))]));
  results.resources = Object.values(present).every(Boolean);
  say("resources", { "facilitator-app.json": baked, port_baked: "port" in baked, ...present });
  // the terminal's page byte for byte the shared folder's; node-pty's files there,
  // with spawn-helper executable
  const terminalSame = Object.fromEntries(TERMINAL_FILES.map(name => {
    const inApp = path.join(resources, "terminal", name);
    return [name, fs.existsSync(inApp) && sha256(fs.readFileSync(inApp)) === sha256(fs.readFileSync(path.join(TERMINAL, name)))];
  }));
  const ptyPresent = Object.fromEntries(PTY_FILES.map(name => [name, fs.existsSync(path.join(resources, "node-pty", name))]));
  const helper = path.join(resources, "node-pty", "prebuilds", "darwin-arm64", "spawn-helper");
  const helperExecutable = fs.existsSync(helper) && (fs.statSync(helper).mode & 0o111) === 0o111;
  results.terminal = Object.values(terminalSame).every(Boolean) && Object.values(ptyPresent).every(Boolean) &&
                     helperExecutable;
  say("terminal", { page_same_as_shared: terminalSame, node_pty: ptyPresent, spawn_helper_executable: helperExecutable });
  // no file the board writes may travel inside an app (board-data.mjs)
  const data = boardDataIn(app);
  results.noBoardData = data.length === 0;
  say("board data files", { found: data });
  const du = run("/usr/bin/du", ["-sk", app]);
  say("du -sk", { kb: Number(du.out.trim().split(/\s+/)[0]) });
  const ok = Object.values(results).every(Boolean);
  say("checks", { ok, results });
  return { ok, results, baked };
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

async function buildTest() {
  const staging = path.join(OUT, "staging");
  fs.mkdirSync(staging, { recursive: true });
  const bakedFile = path.join(staging, "facilitator-app.json");
  const built = fingerprint();
  say("fingerprints", built);
  fs.writeFileSync(bakedFile, JSON.stringify({ checkout: null, ...built }) + "\n");
  // the icon is made again whenever the board's mark is newer than it
  if (!fs.existsSync(ICNS) || fs.statSync(ICNS).mtimeMs < fs.statSync(MARK).mtimeMs) {
    const icon = run(PYTHON, [path.join(SHARED, "icon", "make_icns.py")]);
    say("make_icns.py", { status: icon.status, out: icon.out.trim() });
    if (icon.status !== 0) throw new Error("the icon could not be made");
  }
  // and the menu bar item's two images, whenever the squid is newer than either
  if (TRAY.some(file => !fs.existsSync(file) || fs.statSync(file).mtimeMs < fs.statSync(SQUID).mtimeMs)) {
    const tray = run(PYTHON, [path.join(SHARED, "icon", "make_tray.py")]);
    say("make_tray.py", { status: tray.status, out: tray.out.trim() });
    if (tray.status !== 0) throw new Error("the menu bar item's images could not be made");
  }
  const pty = stagePty(PTY_STAGE, "arm64");
  say("node-pty staged", pty);
  fs.rmSync(path.join(OUT, "packager"), { recursive: true, force: true });
  const [appDir] = await packager({
    dir: PROJECT,
    name: NAME,
    platform: "darwin",
    arch: "arm64",
    electronVersion: ELECTRON_VERSION,
    appBundleId: BUNDLE_ID,
    appVersion: VERSION,
    buildVersion: VERSION,
    appCategoryType: "public.app-category.productivity",
    icon: ICNS,
    // the status page sits beside the archive, not in it: with the file protocol's
    // extra privileges fused off (E1), file:// pages are read by chromium's own file
    // loader, which cannot look inside app.asar
    extraResource: [path.join(SHARED, "board_guard.py"), path.join(SHARED, "probes", "usable.js"), bakedFile,
                    ...PAGES.map(([dir, name]) => path.join(PROJECT, "src", dir, name)), TERMINAL, PTY_STAGE, ...TRAY],
    extendInfo: path.join(PROJECT, "scripts", "Info.extra.plist"),
    asar: true,
    prune: true,
    junk: true,
    overwrite: true,
    // the app has no runtime packages: pruning alone leaves empty scope folders and
    // npm's hidden lockfile in the archive, so node_modules is left out whole. ts holds
    // the typescript that src/ is erased from, which the app never runs
    ignore: [/^\/(tests|scripts|measure|native|out|\.cache|node_modules|ts)(\/|$)/, /^\/(hook\.json|README\.md)$/,
             /^\/src\/status\/status\.(html|js)$/, /^\/src\/find\/find\.(html|js)$/],
    download: electronDownload(),
    out: path.join(OUT, "packager"),
  });
  const packaged = path.join(appDir, `${NAME}.app`);
  say("packager", { out: packaged });
  await flipFuses(packaged, fuseConfig(true));
  fs.rmSync(path.join(OUT, "test"), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, "test"), { recursive: true });
  fs.renameSync(packaged, TEST_APP);
  fs.rmSync(path.join(OUT, "packager"), { recursive: true, force: true });
  sign(TEST_APP);
  const checked = await check(TEST_APP, true);
  if (!checked.ok) throw new Error("the test build's checks did not all pass");
  fs.writeFileSync(CHECKED, JSON.stringify({ checked: new Date().toISOString(), results: checked.results }) + "\n");
  say("done", { app: TEST_APP });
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

// the checked owner copy into a folder of the person's (~/Applications), in two steps
// so the copy that runs is closed only for the moment of the second: stage copies it
// whole with ditto beside the installed one (.Facilitator.app.new, which is no
// bundle) and compares it file by file; switch, once nothing runs from the installed
// copy, renames it aside, renames the staged one into its place and removes the old
const installedIn: (folder: string) => string = folder => path.join(folder, `${NAME}.app`);
const stagedIn: (folder: string) => string = folder => path.join(folder, `.${NAME}.app.new`);
const runningFrom: (target: string) => boolean = target => run("/usr/bin/pgrep", ["-f", path.join(target, "Contents", "MacOS") + "/"]).status === 0;

function stage(folder: string) {
  if (!fs.existsSync(OWNER_CHECKED)) throw new Error("build and check the owner copy first");
  const staged = stagedIn(folder);
  fs.mkdirSync(folder, { recursive: true });
  fs.rmSync(staged, { recursive: true, force: true });
  const copied = run("/usr/bin/ditto", [OWNER_APP, staged]);
  if (copied.status !== 0) throw new Error("ditto failed: " + copied.out);
  const a = inventory(OWNER_APP);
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
async function switchIn(folder: string) {
  const target = installedIn(folder);
  const staged = stagedIn(folder);
  if (!fs.existsSync(staged)) throw new Error("nothing is staged in " + folder);
  const deadline = Date.now() + 5000;
  while (runningFrom(target)) {
    if (Date.now() > deadline) throw new Error(`${NAME} is running from ${folder}; quit it first`);
    await new Promise(done => setTimeout(done, 200));
  }
  const old = path.join(folder, `.${NAME}.app.old`);
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(target)) fs.renameSync(target, old);
  fs.renameSync(staged, target);
  fs.rmSync(old, { recursive: true, force: true });
  const verify = run("/usr/bin/codesign", ["--verify", "--deep", "--strict", target]);
  say("install", { app: target, verify: verify.status === 0 });
  if (verify.status !== 0) throw new Error("the installed copy's signature does not verify");
  return target;
}

async function install(folder: string) {
  if (runningFrom(installedIn(folder))) throw new Error(`${NAME} is running from ${folder}; quit it first`);
  stage(folder);
  return switchIn(folder);
}

async function buildOwner(argv: string[]) {
  if (!fs.existsSync(CHECKED)) throw new Error("build and check the test build first");
  const options = ownerOptions(argv);
  fs.rmSync(path.join(OUT, "owner"), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, "owner"), { recursive: true });
  const copied = run("/usr/bin/ditto", [TEST_APP, OWNER_APP]);
  if (copied.status !== 0) throw new Error("ditto failed: " + copied.out);
  // the test build's fingerprints stay: the owner copy is built from the same files
  const fromTest = JSON.parse(fs.readFileSync(path.join(TEST_APP, "Contents", "Resources", "facilitator-app.json"), "utf8"));
  const baked = { checkout: options.checkout, source: fromTest.source, packages: fromTest.packages };
  // the owner's CLAUDE_CONFIG_DIR or CODEX_HOME would go into baked.env only from the
  // owner's own answer (root Q6), never from this session's environment
  fs.writeFileSync(path.join(OWNER_APP, "Contents", "Resources", "facilitator-app.json"), JSON.stringify(baked) + "\n");
  await flipFuses(OWNER_APP, fuseConfig(false));
  sign(OWNER_APP);
  const checked = await check(OWNER_APP, false);
  const a = inventory(TEST_APP);
  const b = inventory(OWNER_APP);
  const differ = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k)).sort();
  say("compare with the test build", { differing: differ });
  const lines = [...b.entries()].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([k, v]) => `${v}  ${k}`);
  say("owner build", { app: OWNER_APP, sha256: sha256(Buffer.from(lines.join("\n") + "\n")), files: lines.length });
  if (!checked.ok) throw new Error("the owner build's checks did not all pass");
  fs.writeFileSync(OWNER_CHECKED, JSON.stringify({ checked: new Date().toISOString(), results: checked.results }) + "\n");
  const installed = options.install ? await install(options.install) : null;
  say("done", { app: OWNER_APP, installed });
}

// stage and switch name the folder the installed copy is in
function folderArg() {
  const folder = process.argv[3];
  if (!folder) throw new Error("name the folder the app is installed in");
  return path.resolve(folder);
}

const which = process.argv[2];
try {
  if (which === "test") await buildTest();
  else if (which === "owner") await buildOwner(process.argv.slice(3));
  else if (which === "stage") say("done", { staged: stage(folderArg()) });
  else if (which === "switch") say("done", { installed: await switchIn(folderArg()) });
  else throw new Error("say test, owner, stage or switch");
} catch (error) {
  say("error", { error: String((error && error.message) || error) });
  process.exit(1);
}
