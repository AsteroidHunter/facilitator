// what the app is built from, as two fingerprints the build bakes into
// facilitator-app.json and facilitator restart compares with the checkout's files:
// source, one sha256 over every file that goes into the bundle or decides how it is
// built (the archive's package.json and src/, the build scripts, the guard, the
// terminal's page, the usable probe, the icon scripts and the board's two images the
// icon and the menu bar item are made from); and packages, the lockfile's own, which
// says whether npm ci must run before a build. the board's version label is left
// out, so a board that only changed brings no rebuild. run directly, it prints
// {"source": ..., "packages": ...} for the checkout it lies in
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
  "desktop/electron/scripts/env.mjs",
  "desktop/electron/scripts/fetch-electron.mjs",
  "desktop/electron/scripts/pty.mjs",
  "desktop/electron/scripts/source.mjs",
  "desktop/shared/board_guard.py",
  "desktop/shared/probes/usable.js",
  "desktop/shared/terminal",
  "desktop/shared/icon",
  "app/assets/m-icon-512.png",
  "app/assets/m-splash-squid.png",
];
const PACKAGES = "desktop/electron/package-lock.json";

function sha256(buf: Buffer) {
  return crypto.createHash("sha256").update(buf).digest("hex");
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
    const full = path.join(root, rel);
    return `${fs.existsSync(full) ? sha256(fs.readFileSync(full)) : "-"}  ${rel}`;
  });
  let packages = null;
  try { packages = sha256(fs.readFileSync(path.join(root, PACKAGES))); } catch (e) { packages = null; }
  return { source: sha256(Buffer.from(lines.join("\n") + "\n")), packages };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.stdout.write(JSON.stringify(fingerprint()) + "\n");
}
