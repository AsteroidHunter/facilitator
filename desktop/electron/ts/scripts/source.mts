// what the app is built from, as two fingerprints the build bakes into
// facilitator-app.json and facilitator restart compares with the checkout's files:
// source, one sha256 over every file that goes into the bundle or decides how it is
// built (the archive's package.json and src/, the build scripts, the guard, the
// terminal's page, the usable probe, the icon scripts, the board's two images the
// icon and the menu bar item are made from, and the requirements the bundled Python's
// libraries are installed from, for the builds that carry it); and packages, the
// lockfile's own, which says whether npm ci must run before a build. a change to the
// requirements rebuilds a personal build too, once, and so does a change to the Node
// pin (app/agent_operator/node.json) or to how Node is packed and signed (node.mjs,
// node-entitlements.plist). the board's version label is left
// out, and so is the version in package.json and in the lockfile: the build stamps
// the label into the archive's package.json by itself, so a board that only changed
// brings no rebuild. run directly, it prints {"source": ..., "packages": ...} for
// the checkout it lies in
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WORKTREE } from "./env.mjs";

// files, or folders taken whole, relative to the checkout
export const SOURCE = [
  "desktop/electron/package.json",
  "desktop/electron/package-lock.json",
  "desktop/electron/src",
  "desktop/electron/scripts/Info.extra.plist",
  "desktop/electron/scripts/board-data.mjs",
  "desktop/electron/scripts/build.mjs",
  "desktop/electron/scripts/entitlements.plist",
  "desktop/electron/scripts/env.mjs",
  "desktop/electron/scripts/fetch-electron.mjs",
  "desktop/electron/scripts/kinds.mjs",
  "desktop/electron/scripts/node-entitlements.plist",
  "desktop/electron/scripts/node.mjs",
  "desktop/electron/scripts/program.mjs",
  "desktop/electron/scripts/pty.mjs",
  "desktop/electron/scripts/python.mjs",
  "desktop/electron/scripts/release.mjs",
  "desktop/electron/scripts/requirements-x64.txt",
  "desktop/electron/scripts/source.mjs",
  "desktop/shared/board_guard.py",
  "desktop/shared/probes/usable.js",
  "desktop/shared/terminal",
  "desktop/shared/icon",
  "app/assets/m-icon-phone-512.png",
  "app/assets/m-splash-squid.png",
  "app/requirements.txt",
  "app/build-constraints.txt",
  // the Node the build packs and the app copies, and which release it is: a new pin rebuilds every
  // kind of app, Facilitator Uno's included, since its board's program comes from the cloned folder
  "app/agent_operator/node.json",
];
const PACKAGE = "desktop/electron/package.json";
const PACKAGES = "desktop/electron/package-lock.json";

function sha256(buf: Buffer | string) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// what a file is hashed as. the two package files are read as JSON with their version
// left out (the lockfile's has two: its own and its root package's), so a new label
// never changes a fingerprint; any other file, or one that is not JSON, whole
function hashed(root: string, rel: string): string {
  const raw = fs.readFileSync(path.join(root, rel));
  if (rel !== PACKAGE && rel !== PACKAGES) return sha256(raw);
  let json: unknown;
  try { json = JSON.parse(raw.toString("utf8")); } catch (e) { return sha256(raw); }
  if (json === null || typeof json !== "object" || Array.isArray(json)) return sha256(raw);
  const file = json as { version?: unknown; packages?: Record<string, { version?: unknown } | null> };
  delete file.version;
  const rootPackage = file.packages && typeof file.packages === "object" ? file.packages[""] : null;
  if (rel === PACKAGES && rootPackage && typeof rootPackage === "object") delete rootPackage.version;
  return sha256(JSON.stringify(file));
}

// every file under a name, relative and sorted; hidden names and caches left out
function filesUnder(root: string, rel: string): string[] {
  const full = path.join(root, rel);
  let stat;
  try { stat = fs.statSync(full); } catch (e) { return [rel]; }   // a missing file counts as "-"
  if (stat.isFile()) return [rel];
  const out = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "__pycache__") continue;
    out.push(...filesUnder(root, path.join(rel, entry.name)));
  }
  return out;
}

export function fingerprint(root = WORKTREE) {
  const lines = SOURCE.flatMap(rel => filesUnder(root, rel)).sort().map(rel => {
    return `${fs.existsSync(path.join(root, rel)) ? hashed(root, rel) : "-"}  ${rel}`;
  });
  let packages = null;
  try { packages = hashed(root, PACKAGES); } catch (e) { packages = null; }
  return { source: sha256(Buffer.from(lines.join("\n") + "\n")), packages };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.stdout.write(JSON.stringify(fingerprint()) + "\n");
}
