// the test build and the owner build (E1, E18). the test build: packaged with
// @electron/packager, its fuses flipped with @electron/fuses, moved to out/test/,
// then one ad hoc signature over the whole bundle and the checks of step 4.13. the
// owner build: a copy of the checked test build with the main checkout baked in and
// the node inspect fuse off, signed again, checked and compared file by file with
// the test build. nothing here ever opens either app
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { packager } from "@electron/packager";
import { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } from "@electron/fuses";
import { listPackage } from "@electron/asar";
import { CACHE, ELECTRON_VERSION, PROJECT, WORKTREE } from "./env.mjs";

const NAME = "Facilitator Electron";
const BUNDLE_ID = "local.facilitator.electron";
const VERSION = "0.2.246";
const OUT = path.join(PROJECT, "out");
const TEST_APP = path.join(OUT, "test", `${NAME}.app`);
const OWNER_APP = path.join(OUT, "owner", `${NAME}.app`);
const CHECKED = path.join(OUT, "test", "checked.json");
const SHARED = path.join(WORKTREE, "desktop", "shared");
const ICNS = path.join(SHARED, "build", "facilitator.icns");
const PYTHON = path.join(WORKTREE, ".venv", "bin", "python3");
const OWNER_CHECKOUT = path.join(path.dirname(WORKTREE), "facilitator");
const STATUS_PAGE = ["status.html", "status.js"];
const FUSE_NAMES = ["RunAsNode", "EnableCookieEncryption", "EnableNodeOptionsEnvironmentVariable",
  "EnableNodeCliInspectArguments", "EnableEmbeddedAsarIntegrityValidation", "OnlyLoadAppFromAsar",
  "LoadBrowserProcessSpecificV8Snapshot", "GrantFileProtocolExtraPrivileges", "WasmTrapHandlers"];

function fuseConfig(inspect) {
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

function run(cmd, args) {
  const got = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { status: got.status, out: (got.stdout || "") + (got.stderr || "") };
}

function say(step, value) {
  console.log(JSON.stringify({ step, ...value }));
}

function plist(app, key, file = path.join(app, "Contents", "Info.plist")) {
  const got = run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", file]);
  return got.status === 0 ? got.out.trim() : null;
}

function sign(app) {
  const signed = run("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", app]);
  say("codesign --force --deep --sign -", { status: signed.status, out: signed.out.trim().slice(-2000) });
  if (signed.status !== 0) throw new Error("the ad hoc signature failed");
}

async function check(app, inspect) {
  const results = {};
  const verify = run("/usr/bin/codesign", ["--verify", "--deep", "--strict", "--verbose=2", app]);
  results.verify = verify.status === 0;
  say("codesign --verify --deep --strict --verbose=2", { status: verify.status, out: verify.out.trim() });
  const shown = run("/usr/bin/codesign", ["-dv", "--verbose=4", app]);
  const flags = /flags=(\S+)/.exec(shown.out);
  results.adhoc = !!flags && flags[1].includes("adhoc");
  results.noRuntime = !!flags && !flags[1].includes("runtime");
  say("codesign -dv --verbose=4", { status: shown.status, out: shown.out.trim() });
  const attrs = run("/usr/bin/xattr", ["-lr", app]);
  results.noQuarantine = !attrs.out.includes("com.apple.quarantine");
  say("xattr -lr", { status: attrs.status, quarantine: !results.noQuarantine,
                     attributes: [...new Set((attrs.out.match(/com\.apple\.[a-zA-Z.]+/g) || []))] });
  const wire = await getCurrentFuseWire(app);
  const fuses = {};
  const want = fuseConfig(inspect);
  let fusesOk = true;
  for (let i = 0; i < FUSE_NAMES.length; i++) {
    const on = wire[i] === 49;   // "1"
    fuses[FUSE_NAMES[i]] = wire[i] === 49 ? "on" : wire[i] === 48 ? "off" : String(wire[i]);
    if (on !== want[i]) fusesOk = false;
  }
  results.fuses = fusesOk;
  say("fuse read-back", { fuses, matches: fusesOk });
  const info = {};
  for (const key of ["CFBundleName", "CFBundleDisplayName", "CFBundleExecutable", "CFBundleIdentifier",
                     "CFBundleShortVersionString", "CFBundleVersion", "CFBundleIconFile", "LSMinimumSystemVersion",
                     "NSAppleEventsUsageDescription", "LSApplicationCategoryType"])
    info[key] = plist(app, key);
  results.info = info.CFBundleName === NAME && info.CFBundleIdentifier === BUNDLE_ID &&
                 info.CFBundleShortVersionString === VERSION && !!info.NSAppleEventsUsageDescription;
  say("Info.plist", { info });
  const helperPlist = path.join(app, "Contents", "Frameworks", `${NAME} Helper (Renderer).app`, "Contents", "Info.plist");
  say("a helper's Info.plist", { CFBundleIdentifier: plist(app, "CFBundleIdentifier", helperPlist),
                                 CFBundleName: plist(app, "CFBundleName", helperPlist) });
  const icon = path.join(app, "Contents", "Resources", info.CFBundleIconFile || "");
  results.icon = fs.existsSync(icon) && fs.existsSync(ICNS) &&
                 sha256(fs.readFileSync(icon)) === sha256(fs.readFileSync(ICNS));
  say("icon", { file: info.CFBundleIconFile, same_as_shared_icns: results.icon });
  const asar = path.join(app, "Contents", "Resources", "app.asar");
  const entries = listPackage(asar, {});
  results.asar = entries.every(e => e === "/package.json" || e === "/src" || e.startsWith("/src/")) &&
                 !entries.some(e => STATUS_PAGE.some(name => e === "/src/status/" + name));
  say("app.asar", { entries, only_package_json_and_src: results.asar });
  const resources = path.join(app, "Contents", "Resources");
  const baked = JSON.parse(fs.readFileSync(path.join(resources, "facilitator-app.json"), "utf8"));
  const beside = ["board_guard.py", "usable.js", ...STATUS_PAGE];
  const present = Object.fromEntries(beside.map(name => [name, fs.existsSync(path.join(resources, name))]));
  results.resources = Object.values(present).every(Boolean);
  say("resources", { "facilitator-app.json": baked, ...present });
  const du = run("/usr/bin/du", ["-sk", app]);
  say("du -sk", { kb: Number(du.out.trim().split(/\s+/)[0]) });
  const ok = Object.values(results).every(Boolean);
  say("checks", { ok, results });
  return { ok, results, baked };
}

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// every file of a bundle, relative, with its hash (a link by its target)
function inventory(app) {
  const out = new Map();
  const walk = dir => {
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
  fs.writeFileSync(bakedFile, JSON.stringify({ checkout: null, port: 8877 }) + "\n");
  if (!fs.existsSync(ICNS)) {
    const icon = run(PYTHON, [path.join(SHARED, "icon", "make_icns.py")]);
    say("make_icns.py", { status: icon.status, out: icon.out.trim() });
  }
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
                    ...STATUS_PAGE.map(name => path.join(PROJECT, "src", "status", name))],
    extendInfo: path.join(PROJECT, "scripts", "Info.extra.plist"),
    asar: true,
    prune: true,
    junk: true,
    overwrite: true,
    // the app has no runtime packages: pruning alone leaves empty scope folders and
    // npm's hidden lockfile in the archive, so node_modules is left out whole
    ignore: [/^\/(tests|scripts|measure|native|out|\.cache|node_modules)(\/|$)/, /^\/hook\.json$/,
             /^\/src\/status\/status\.(html|js)$/],
    download: { cacheRoot: CACHE },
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

async function buildOwner() {
  if (!fs.existsSync(CHECKED)) throw new Error("build and check the test build first");
  fs.rmSync(path.join(OUT, "owner"), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, "owner"), { recursive: true });
  const copied = run("/usr/bin/ditto", [TEST_APP, OWNER_APP]);
  if (copied.status !== 0) throw new Error("ditto failed: " + copied.out);
  const baked = { checkout: OWNER_CHECKOUT, port: 8877 };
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
  say("done", { app: OWNER_APP });
}

const which = process.argv[2];
try {
  if (which === "test") await buildTest();
  else if (which === "owner") await buildOwner();
  else throw new Error("say test or owner");
} catch (error) {
  say("error", { error: String((error && error.message) || error) });
  process.exit(1);
}
