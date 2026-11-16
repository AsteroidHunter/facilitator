// the environment every script gives the processes it starts: the parent's, plus
// the electron download cache inside this project (the variable npm/install.js of
// the electron package reads), so the zip never lands in ~/Library/Caches/electron
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WORKTREE = path.resolve(PROJECT, "..", "..");
export const CACHE = path.join(PROJECT, ".cache", "electron");
export const ELECTRON_VERSION = "44.11.3";
// the chips a release is built for; --arch names one, and arm64 is the default
export const CHIPS: Chip[] = ["arm64", "x64"];
export const DEFAULT_CHIP: Chip = "arm64";
export const DEV_APP = path.join(PROJECT, "node_modules", "electron", "dist", "Electron.app");
export const DEV_EXECUTABLE = path.join(DEV_APP, "Contents", "MacOS", "Electron");

// a mirror, or a switch to the checksums a mirror serves, would let the zip and its
// sums come from the same place; electron's own locked checksums.json decides instead
const DROPPED = ["ELECTRON_MIRROR", "electron_use_remote_checksums", "npm_config_electron_use_remote_checksums"];

// the chip a command line asks for: --arch arm64 or --arch x64, else the default
export function parseArch(argv: string[]): Chip {
  const at = argv.indexOf("--arch");
  if (at < 0) return DEFAULT_CHIP;
  const chip = CHIPS.find(known => known === argv[at + 1]);
  if (!chip) throw new Error("--arch must be arm64 or x64");
  return chip;
}

export function childEnv(extra = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env, electron_config_cache: CACHE, ...extra };
  for (const name of DROPPED) if (!(name in extra)) delete env[name];
  return env;
}

// the options the packager downloads electron with (its download option, passed on to
// @electron/get): the cache inside this project and the sums electron's package locks
// for this version, so the zip is checked against sums that did not come with it
export function electronDownload() {
  const file = path.join(PROJECT, "node_modules", "electron", "checksums.json");
  const checksums: Record<string, string> = JSON.parse(fs.readFileSync(file, "utf8"));
  return { cacheRoot: CACHE, checksums };
}
