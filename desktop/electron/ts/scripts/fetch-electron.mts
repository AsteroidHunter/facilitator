// the electron package's first run: its own install.js downloads the pinned zip into
// .cache/electron and unpacks electron into node_modules/electron/dist, then the
// package's cli prints the version it now runs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CACHE, ELECTRON_VERSION, PROJECT, childEnv } from "./env.mjs";

const pkg = path.join(PROJECT, "node_modules", "electron");
fs.mkdirSync(CACHE, { recursive: true });
const install = spawnSync(process.execPath, [path.join(pkg, "install.js")],
  { cwd: pkg, env: childEnv(), stdio: "inherit" });
if (install.status !== 0) {
  console.error(JSON.stringify({ error: "electron's install.js failed", status: install.status }));
  process.exit(1);
}
const version = spawnSync(process.execPath, [path.join(pkg, "cli.js"), "--version"],
  { cwd: PROJECT, env: childEnv(), encoding: "utf8" });
const zips: string[] = [];
const walk: (dir: string) => void = dir => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name === `electron-v${ELECTRON_VERSION}-darwin-arm64.zip`) zips.push(full);
  }
};
walk(CACHE);
console.log(JSON.stringify({ version: (version.stdout || "").trim(), status: version.status, zip: zips }));
process.exit(version.status === 0 && zips.length ? 0 : 1);
