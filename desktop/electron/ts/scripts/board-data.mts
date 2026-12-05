// what the board writes in data/, which no app may carry (app/data_folder.py
// TOP_FILES, and what lives beside them), and the walk that finds any of it inside a
// bundle. apart from build.mjs, which runs a build as soon as it is loaded, so the
// unit tests can run the walk
import fs from "node:fs";
import path from "node:path";

export const BOARD_DATA = ["state.json", "transcript.jsonl", "settings.json", "profile.json", "run.config.json",
  "seed.json", "vapid-key.pem", "bridge-auth.json", "bridge-auth.lock", "server.lock", "tokens-cache.json",
  "tokens-cache.sqlite", "tokens-cache.sqlite-journal", "claude-limits.json", "usage-counts.json",
  "usage-install.json", "usage-phone.json",
  // card search's index and sqlite's files beside it while it is open (app/server.py)
  "search-index.sqlite", "search-index.sqlite-wal", "search-index.sqlite-shm",
  // the board's own database and sqlite's files beside it while it is open (app/board_db.py)
  "board.sqlite", "board.sqlite-wal", "board.sqlite-shm",
  // the desktop app's own record, which the CLI reads (data/desktop-app.json)
  "desktop-app.json"];
// the servers and their agents' keys (app/operator_link.py, Store): names too common to
// refuse anywhere but in a folder named remote
export const REMOTE_DATA = ["servers.json", "keys.json"];

function isBoardData(name: string, parent: string) {
  return BOARD_DATA.includes(name) || /^usage-.*\.json$/.test(name) || name === "uploads" ||
         (parent === "remote" && REMOTE_DATA.includes(name));
}

// every file or folder under dir the board would have written, relative to dir
export function boardDataIn(dir: string) {
  const found: string[] = [];
  const walk: (here: string) => void = here => {
    for (const entry of fs.readdirSync(here, { withFileTypes: true })) {
      const full = path.join(here, entry.name);
      if (isBoardData(entry.name, path.basename(here))) found.push(path.relative(dir, full));
      else if (entry.isDirectory() && !entry.isSymbolicLink()) walk(full);
    }
  };
  walk(dir);
  return found;
}
