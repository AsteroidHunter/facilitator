// the board's agent key (data/agent.key in the board's checkout), which its lock asks
// of anything but its own window and reads as `Authorization: Bearer <key>`. the app's
// reads of the board's /state (the quit's agents question and the terminal's folders)
// and its update checks are not the window's, so they carry the key. it is read from
// the file each time it is asked for, since the board makes a new one at every start,
// and it goes nowhere but in that one header: never into the log, an address or a message.
// and it is sent only to a board the board guard has shown is this folder's (ProvenBoard):
// a program that took the board's port while the board was down is handed nothing
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { originFromReady }: import("./config").Api = require("./config");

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

// whether the board at an address is the one the guard has shown to be this folder's: its
// last word about the board is a `ready` for that address, for a board it started itself
// (mode "owned") or one it read back as this folder's own server (`verified`: the guard
// proves it by the process that listens, and by the proof the command asks of the board
// before it sends it the key). any other word about the board takes it away until the next
// ready, so a board that was lost, moved, stopped or is starting again is sent no key. the
// guard's own `pass` and `hello` say nothing about the board and change nothing
class ProvenBoard {
  declare origin: string | null;

  constructor() {
    this.origin = null;
  }

  onGuardEvent(event: GuardEvent) {
    if (event.event === "ready") {
      this.origin = event.mode === "owned" || event.verified === true ? originFromReady(event.url) : null;
    } else if (event.event !== "pass" && event.event !== "hello") {
      this.origin = null;
    }
  }

  proves(origin: string | null): boolean {
    return origin !== null && origin === this.origin;
  }

  // the key's header for a call to the board at this address: none while that board is not proven
  headers(origin: string | null, folder: string | null,
          readFile: (file: string, encoding: "utf8") => string = fs.readFileSync): Record<string, string> {
    return this.proves(origin) ? keyHeaders(folder, readFile) : {};
  }
}

// the board's /state with the key, or null when it does not answer within waitMs, refuses
// or answers something that is not json (the quit's agents question asks nothing then). the
// key goes only to a board the guard has proven at this address
async function readState(origin: string, folder: string | null, waitMs: number, board: ProvenBoard): Promise<UncheckedJson | null> {
  try {
    const got = await fetch(origin + "/state", { headers: board.headers(origin, folder), signal: AbortSignal.timeout(waitMs) });
    if (!got.ok) return null;
    return await got.json() as UncheckedJson;
  } catch (e) {
    return null;
  }
}

module.exports = { keyHeaders, readState, ProvenBoard } satisfies Api;
export type Api = { keyHeaders: typeof keyHeaders; readState: typeof readState; ProvenBoard: typeof ProvenBoard };
