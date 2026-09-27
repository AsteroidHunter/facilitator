// the board folder and port (root S2): the environment first, then the file baked
// into the bundle, then nothing. the words are the root's own
const fs = require("node:fs");
const path = require("node:path");

const NO_FOLDER = "No board folder is set for this app.";
const NEEDED = ["server.py", "facilitator", ".venv/bin/python3"];
const PORT_MIN = 1024;
const PORT_MAX = 65534;   // so that port + 1, the phone bridge's, is a port too

function realOrSame(folder, realpath) {
  try {
    return realpath(folder);
  } catch (e) {
    return folder;   // a folder that is not there is reported by checkFiles
  }
}

function settle(folder, portText, source, env, realpath) {
  if (typeof folder !== "string" || !path.isAbsolute(folder)) return { error: NO_FOLDER, source };
  const text = String(portText).trim();
  const port = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isInteger(port) || port < PORT_MIN || port > PORT_MAX)
    return { error: `The board port ${text} is not one this app can use.`, source };
  const kept = {};
  for (const [name, value] of Object.entries(env && typeof env === "object" ? env : {}))
    if (typeof value === "string") kept[name] = value;
  return { folder: realOrSame(folder, realpath), port, source, env: kept };
}

function resolveConfig(env, baked, realpath = fs.realpathSync) {
  if (env.FACILITATOR_APP_CHECKOUT)
    return settle(env.FACILITATOR_APP_CHECKOUT, env.FACILITATOR_APP_PORT ?? "8877", "env", {}, realpath);
  if (baked && baked.checkout)
    return settle(baked.checkout, String(baked.port ?? 8877), "file", baked.env ?? {}, realpath);
  return { error: NO_FOLDER, source: baked ? "file" : "none" };
}

// the first of the three files the folder lacks, as the error page's sentence, or null
function checkFiles(folder, exists = fs.existsSync) {
  for (const name of NEEDED)
    if (!exists(path.join(folder, name))) return { missing: name, text: `The board folder ${folder} has no ${name}.` };
  return null;
}

// the board's address is always the loopback address, never localhost (root S2)
function originOf(port) {
  return `http://127.0.0.1:${port}`;
}

module.exports = { resolveConfig, checkFiles, originOf, NO_FOLDER, NEEDED, PORT_MIN, PORT_MAX };
