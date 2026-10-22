// the environment every script gives the processes it starts: the parent's, plus
// the electron download cache inside this project (the variable npm/install.js of
// the electron package reads), so the zip never lands in ~/Library/Caches/electron
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WORKTREE = path.resolve(PROJECT, "..", "..");
export const CACHE = path.join(PROJECT, ".cache", "electron");
export const ELECTRON_VERSION = "44.4.5";
export const DEV_APP = path.join(PROJECT, "node_modules", "electron", "dist", "Electron.app");
export const DEV_EXECUTABLE = path.join(DEV_APP, "Contents", "MacOS", "Electron");

export function childEnv(extra = {}) {
  return { ...process.env, electron_config_cache: CACHE, ...extra };
}
