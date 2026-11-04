// the electron package's first run: its own install.js downloads the pinned zip into
// .cache/electron and unpacks electron into node_modules/electron/dist, then the
// package's cli prints the version it now runs. --arch x64 only fetches the Intel zip
// into the same cache, checked against the same locked sums, for the release build:
// nothing is unpacked, so node_modules' electron stays the one this Mac runs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { downloadArtifact } from "@electron/get";
import { CACHE, ELECTRON_VERSION, PROJECT, childEnv, electronDownload, parseArch } from "./env.mjs";

const arch = parseArch(process.argv.slice(2));
if (arch !== "arm64") {
  const zip = await downloadArtifact({ ...electronDownload(), version: ELECTRON_VERSION, artifactName: "electron",
                                       platform: "darwin", arch });
  console.log(JSON.stringify({ version: `v${ELECTRON_VERSION}`, status: 0, zip: [zip] }));
  process.exit(0);
}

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
