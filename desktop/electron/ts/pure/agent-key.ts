// the board's agent key (data/agent.key in the board's checkout), which its lock asks
// of anything but its own window and reads as `Authorization: Bearer <key>`. the app's
// two reads of the board's /state (the quit's agents question and the terminal's
// folders) are not the window's, so they carry the key. it is read from the file each
// time it is asked for, since the board makes a new one when its data is deleted, and
// it goes nowhere but in that one header: never into the log, an address or a message
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

// the header for a read of /state, or none when the file is missing, empty or is not the shape
// the board makes (secrets.token_urlsafe(32)) (the board then answers as it does to anything keyless)
function keyHeaders(folder: string | null, readFile: (file: string, encoding: "utf8") => string = fs.readFileSync): Record<string, string> {
  if (!folder) return {};
  try {
    const key = readFile(path.join(folder, "data", "agent.key"), "utf8").trim();
    return /^[A-Za-z0-9_-]{43}$/.test(key) ? { Authorization: "Bearer " + key } : {};
  } catch (e) {
    return {};
  }
}

// the board's /state with the key, or null when it does not answer within waitMs, refuses
// or answers something that is not json (the quit's agents question asks nothing then)
async function readState(origin: string, folder: string | null, waitMs: number): Promise<UncheckedJson | null> {
  try {
    const got = await fetch(origin + "/state", { headers: keyHeaders(folder), signal: AbortSignal.timeout(waitMs) });
    if (!got.ok) return null;
    return await got.json() as UncheckedJson;
  } catch (e) {
    return null;
  }
}

module.exports = { keyHeaders, readState } satisfies Api;
export type Api = { keyHeaders: typeof keyHeaders; readState: typeof readState };
