// the app's own few settings, kept in its profile (app-settings.json) as the window's
// place is: askBeforeQuit (false once "Don't ask again" was ticked at the agents
// question) and loginTurnedOn (the person's copy has turned Open at Login on once,
// so turning it off sticks). a file that cannot be read is no settings
const fs: typeof import("node:fs") = require("node:fs");

function readSettings(file: string): AppSettings {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch (e) {
    return {};
  }
}

function writeSettings(file: string, settings: AppSettings): boolean {
  try {
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(settings) + "\n");
    fs.renameSync(tmp, file);
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = { readSettings, writeSettings } satisfies Api;
export type Api = { readSettings: typeof readSettings; writeSettings: typeof writeSettings };
