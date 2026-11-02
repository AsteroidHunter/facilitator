// the app without the driver: launched through the engine hook (measure/hook.mjs) as
// Finder would start it, detached and with exactly the fixture's environment, and
// reached only through its own test channel. the driver, once attached, emulates a
// focused page, which chromium keeps counted as shown, so whatever reads the page's
// visibility, or must see the app as a person's launch has it, goes this way
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const crypto: typeof import("node:crypto") = require("node:crypto");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { PROJECT }: import("./isolation.cts").Api = require("./isolation.cts");
const h: import("./app.cts").Api = require("./app.cts");

const hookModule = import(pathToFileURL(path.join(PROJECT, "measure", "hook.mjs")).href);

async function launch(info?) {
  const hook = await hookModule;
  return hook.launch({ bundle: h.TEST_APP, envFile: info.env_file, profile: info.profile });
}

async function command(info?, body?, timeoutMs?) {
  return (await hookModule).command(info.profile, body, timeoutMs);
}

// one expression run in the board window's main frame: written as a probe file inside
// the fixture, since the channel runs files and nothing else
async function evaluate(info?, expression?, timeoutMs?) {
  const dir = path.join(info.fixture, "probes");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, crypto.randomBytes(6).toString("hex") + ".js");
  fs.writeFileSync(file, expression);
  try {
    return await command(info, { do: "probe", file }, timeoutMs);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

const probe = (info?, name?) => command(info, { do: "probe", file: path.join(PROJECT, "..", "shared", "probes", name + ".js") });
const windowFacts = (info?, op?) => command(info, op ? { do: "window", op } : { do: "window" });

async function reopen(info?) {
  return (await hookModule).reopen({ profile: info.profile, bundle: h.TEST_APP });
}

// the app's own Quit; then the app gone and, for a board it owned, both ports free
async function quit(info?, launched?, ownedBoard = true) {
  if (!launched) return { quit: false };
  let answered = true;
  try { await command(info, { do: "quit-menu" }); } catch (e) { answered = false; }
  const gone = await h.waitFor(() => !h.alive(launched.pid), ok => ok, 20000, 100).catch(() => false);
  const free = ownedBoard ? await h.waitFor(() => h.listenerPids(info.port).length === 0 &&
    h.listenerPids(info.port + 1).length === 0, ok => ok, 20000, 100).catch(() => false) : null;
  if (!gone) { try { process.kill(launched.pid, "SIGKILL"); } catch (e) { /* gone */ } }
  return { answered, gone, free };
}

module.exports = { launch, command, evaluate, probe, windowFacts, reopen, quit } satisfies Api;
export type Api = { launch: typeof launch; command: typeof command; evaluate: typeof evaluate; probe: typeof probe; windowFacts: typeof windowFacts; reopen: typeof reopen; quit: typeof quit };
