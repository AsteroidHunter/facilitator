// the board folder and port (root S2): the folder from the environment first, then
// the file baked into the bundle, then nothing; the port from the environment, else
// the board's own data/run.config.json read the way the server reads it, else 8877.
// the words are the root's own
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { unoFolder }: import("./uno").Api = require("./uno");

const NO_FOLDER = "No board folder is set for this app.";
// the board's checkout: the program in app/, everything it writes in data/ beside it
const NEEDED = ["app/server.py", "app/facilitator", "data/.venv/bin/python3"];
// what a checkout keeps at its top until facilitator update has moved it into data/
const UNMOVED = [".venv", "state.json"];
const RUN_CONFIG = path.join("data", "run.config.json");
const DEFAULT_PORT = 8877;
const PORT_MIN = 1024;
const PORT_MAX = 65534;   // so that port + 1, the phone bridge's, is a port too

function realOrSame(folder: string, realpath: (folder: string) => string): string {
  try {
    return realpath(folder);
  } catch (e) {
    return folder;   // a folder that is not there is reported by checkFiles
  }
}

// the board's data/run.config.json as an object, or null when it is missing,
// unreadable or not one json object
function readRunConfig(folder: string, readFile: (file: string, encoding: "utf8") => string = fs.readFileSync): RunConfig | null {
  try {
    const value = JSON.parse(readFile(path.join(folder, RUN_CONFIG), "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch (e) {
    return null;
  }
}

// the port in a run config as the server reads it (app/server.py, _configured_port):
// python's int() of the value, true and false refused, 1 to 65534, else the default
function configuredPort(config: RunConfig | null): number {
  const value = config ? config.port : undefined;
  let number = null;
  if (typeof value === "number" && Number.isFinite(value)) number = Math.trunc(value);
  else if (typeof value === "string" && /^\s*[+-]?\d+(_\d+)*\s*$/.test(value)) number = Number(value.replace(/_/g, ""));
  return number !== null && number >= 1 && number <= PORT_MAX ? number : DEFAULT_PORT;
}

// whether a first launch opens in full screen: app_fullscreen, as facilitator run
// reads it (app/facilitator, open_app): only the value true
function firstFullScreen(config: RunConfig | null): boolean {
  return !!config && config.app_fullscreen === true;
}

function settle(folder: unknown, portText: string, source: ConfigSource, env: unknown, realpath: (folder: string) => string): ResolvedConfig {
  if (typeof folder !== "string" || !path.isAbsolute(folder)) return { error: NO_FOLDER, source };
  const text = String(portText).trim();
  const port = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isInteger(port) || port < PORT_MIN || port > PORT_MAX)
    return { error: `The board port ${text} is not one this app can use.`, source };
  const kept: Environment = {};
  for (const [name, value] of Object.entries(env && typeof env === "object" ? env : {}))
    if (typeof value === "string") kept[name] = value;
  return { folder: realOrSame(folder, realpath), port, source, env: kept };
}

// the board folder of a release build: the app's own folder in the person's Library,
// holding the program the app copied there and the board's data/
function appBoardFolder(home: string = os.homedir()): string {
  return path.join(home, "Library", "Application Support", "Facilitator", "board");
}

// Facilitator Uno's board folder: inside Uno's own folder in the person's Library
// (pure/uno.js), holding the program a cloned folder copied in and the board's data/, the
// folder facilitator _uno-program lays out (app/uno.py, board)
function unoBoardFolder(home: string = os.homedir()): string {
  return path.join(unoFolder(path.join(home, "Library", "Application Support")), "board");
}

function resolveConfig(env: EnvVars, baked: BakedApp | null, realpath: (folder: string) => string = fs.realpathSync, readFile: (file: string, encoding: "utf8") => string = fs.readFileSync, home: string = os.homedir()): ResolvedConfig {
  let folder = null;
  let source: ConfigSource = baked ? "file" : "none";
  let extra = {};
  if (baked && (baked.layout === "app" || baked.layout === "uno")) {
    // a release build keeps its board in its own folder, and Facilitator Uno in Uno's. only
    // a test run, which also names a profile of its own, may name another folder, so a
    // stray variable on a person's Mac never moves the board; FACILITATOR_APP_CHECKOUT
    // means nothing here
    const own = baked.layout === "uno" ? unoBoardFolder(home) : appBoardFolder(home);
    folder = env.FACILITATOR_APP_BOARD && env.FACILITATOR_APP_PROFILE ? env.FACILITATOR_APP_BOARD : own;
    source = baked.layout === "uno" ? "uno" : "app";
    extra = baked.env ?? {};
  } else if (env.FACILITATOR_APP_CHECKOUT) {
    folder = env.FACILITATOR_APP_CHECKOUT;
    source = "env";
  } else if (baked && baked.checkout) {
    folder = baked.checkout;
    extra = baked.env ?? {};
  } else {
    return { error: NO_FOLDER, source };
  }
  if (typeof folder !== "string" || !path.isAbsolute(folder)) return { error: NO_FOLDER, source };
  // facilitator run moves a board to a free pair and writes the new port into the
  // config, so the config is read at every launch; agent runs name their own port
  const port = env.FACILITATOR_APP_PORT ?? String(configuredPort(readRunConfig(folder, readFile)));
  return settle(folder, port, source, extra, realpath);
}

// the first of the three files the folder lacks, as the error page's sentence, or
// null. a checkout whose board files are still at its top, with no data/ yet, is
// told to run the update that moves them
function checkFiles(folder: string, exists: (file: string) => boolean = fs.existsSync): { missing: string; text: string } | null {
  if (!exists(path.join(folder, "data")) && UNMOVED.some(name => exists(path.join(folder, name))))
    return { missing: "data", text: `Run facilitator update in ${folder} first.` };
  for (const name of NEEDED)
    if (!exists(path.join(folder, name))) return { missing: name, text: `The board folder ${folder} has no ${name}.` };
  return null;
}

// the board's address is always the loopback address, never localhost (root S2)
function originOf(port: number): string {
  return `http://127.0.0.1:${port}`;
}

// the board's address from a ready event's url, only when it is exactly the loopback
// root on a port this app can use; null for anything else, which is never loaded
function originFromReady(url: unknown): string | null {
  const m = /^http:\/\/127\.0\.0\.1:(\d+)\/$/.exec(typeof url === "string" ? url : "");
  const port = m ? Number(m[1]) : NaN;
  return Number.isInteger(port) && port >= PORT_MIN && port <= PORT_MAX ? originOf(port) : null;
}

// whether the window loads the board again at a ready: the ready that ends a
// restart (facilitator restart through the app, the guard's `why` is "restart"), over
// a page that has loaded and on the same address; a board that moved is loaded at its
// new address by the move's own rule, and any other ready leaves the page alone
function reloadsAtReady(event: GuardEvent, page: { committed: boolean; moved: boolean }): boolean {
  return event.event === "ready" && event.why === "restart" && page.committed && !page.moved;
}

// the guard's flags beyond its folder, port and engine: the app owns the board it
// starts or finds (--own-board); it may move the board to a free pair, as facilitator
// run does, only when the port came from the board's own config, so a run that
// names its port (FACILITATOR_APP_PORT) is refused as before; and a packaged app
// names its bundle for the record the CLI reads (--bundle)
function guardFlags(env: EnvVars, bundle: string | null): string[] {
  const flags = ["--own-board"];
  if (env.FACILITATOR_APP_PORT === undefined || env.FACILITATOR_APP_PORT === "") flags.push("--may-move");
  if (bundle) flags.push("--bundle", bundle);
  return flags;
}

module.exports = { resolveConfig, appBoardFolder, unoBoardFolder, readRunConfig, configuredPort, firstFullScreen, checkFiles, originOf, originFromReady, reloadsAtReady,
                   guardFlags, NO_FOLDER, NEEDED, DEFAULT_PORT, PORT_MIN, PORT_MAX } satisfies Api;
export type Api = { resolveConfig: typeof resolveConfig; appBoardFolder: typeof appBoardFolder; unoBoardFolder: typeof unoBoardFolder; readRunConfig: typeof readRunConfig; configuredPort: typeof configuredPort; firstFullScreen: typeof firstFullScreen; checkFiles: typeof checkFiles; originOf: typeof originOf; originFromReady: typeof originFromReady; reloadsAtReady: typeof reloadsAtReady; guardFlags: typeof guardFlags; NO_FOLDER: typeof NO_FOLDER; NEEDED: typeof NEEDED; DEFAULT_PORT: typeof DEFAULT_PORT; PORT_MIN: typeof PORT_MIN; PORT_MAX: typeof PORT_MAX };
