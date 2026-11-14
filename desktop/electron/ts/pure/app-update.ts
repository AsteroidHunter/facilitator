// the downloaded app's own update, the parts with no electron in them (app-update.js
// drives electron's updater with them): the update file's address for this Mac's chip,
// made from the release feed (app/release-feed.json) as the board makes it; which
// address the updater may be pointed at; the version compare; and what one answer of
// the board's GET /update asks of the updater, given where it stands

const LABEL = /^v?(\d+)\.(\d+)\.(\d+)$/;
const LOOPBACK = ["127.0.0.1", "localhost"];

// a version as three numbers: v0.5.0 (the board's labels) or 0.5.0 (the app's own
// version); null for anything else
function versionKey(label: unknown): [number, number, number] | null {
  const found = typeof label === "string" ? LABEL.exec(label.trim()) : null;
  return found ? [Number(found[1]), Number(found[2]), Number(found[3])] : null;
}

// whether latest is a higher version than current, number by number; never when
// either cannot be read
function newerThan(latest: unknown, current: unknown): boolean {
  const a = versionKey(latest), b = versionKey(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// a pattern's {name} parts filled in; null when it names one nothing fills
function fill(pattern: unknown, values: Record<string, string>): string | null {
  if (typeof pattern !== "string") return null;
  let missing = false;
  const out = pattern.replace(/\{([a-z_]+)\}/g, (all: string, name: string) => {
    if (typeof values[name] !== "string") { missing = true; return all; }
    return values[name];
  });
  return missing ? null : out;
}

// the update file's address for a chip (arm64 or x64, as process.arch names them), as
// the board makes it (server.py, _update_app_address): the feed's update_address with
// its update_file filled in; null when the feed does not hold what that takes
function feedAddress(feed: unknown, arch: string): string | null {
  if (!feed || typeof feed !== "object" || (arch !== "arm64" && arch !== "x64")) return null;
  const given = feed as Record<string, unknown>;
  const file = fill(given.update_file, { arch });
  if (!file || typeof given.repository !== "string" || typeof given.update_tag !== "string") return null;
  return fill(given.update_address, { repository: given.repository, update_tag: given.update_tag, file });
}

// whether an address is plain http on this Mac, with a port: what a test run may name
function loopback(address: unknown): boolean {
  if (typeof address !== "string" || !address) return false;
  try {
    const url = new URL(address);
    return url.protocol === "http:" && LOOPBACK.includes(url.hostname) && url.port !== "";
  } catch (e) {
    return false;
  }
}

// the address the updater may be pointed at, or null for none, when the board's answer
// names given: outside a test run only the release feed's own address for this chip
// (expected); in a test run only the loopback address the test names
// (FACILITATOR_APP_UPDATE_FEED), and nothing when it names none
function feedToUse(given: unknown, expected: string | null, testRun: boolean, named: string): string | null {
  if (typeof given !== "string" || !given) return null;
  if (testRun) return loopback(named) && given === named ? given : null;
  return expected && given === expected ? given : null;
}

// what one answer of the board asks of the updater: check for latest (key names the
// look that found it, so a download that failed is tried again only after a later
// look), or nothing: no newer version than the app's own, no address the updater may
// use, a check or a download already under way, that version already downloaded, or
// the same look's version already tried and failed or found not newer
function nextStep(answer: UncheckedJson | null, state: UpdaterState, appVersion: string, feed: string | null): UpdaterStep {
  if (!answer || answer.app !== true || !feed) return { do: "none" };
  const latest = answer.latest;
  if (typeof latest !== "string" || !newerThan(latest, appVersion)) return { do: "none" };
  const key = latest + "@" + String(answer.checked);
  if (state.state === "checking" || state.state === "downloading") return { do: "none" };
  if (state.state === "downloaded" && state.version === latest) return { do: "none" };
  if ((state.state === "failed" || state.state === "current") && state.tried === key) return { do: "none" };
  return { do: "check", version: latest, key };
}

// whether the board should be told again where the updater stands: it has something to
// say, and the board's answer holds something else (a board started again since, which
// knows nothing of it)
function reportDue(answer: UncheckedJson | null, state: UpdaterState): boolean {
  if (!answer || answer.app !== true || state.state === "idle" || !state.version) return false;
  const said = answer.download;
  return !said || typeof said !== "object" || said.state !== state.state || said.version !== state.version;
}

// what Restart now does, given the board's answer to GET /update and where the updater stands: go
// only with a downloaded update; ask (leave Quit's own question to the quit that follows) unless the
// board says, for the app's own board, that nothing of any agent runs now. An answer that says
// nothing, or none, is not read as a quiet moment
function restartPlan(answer: UncheckedJson | null, state: UpdaterState): { go: boolean; ask: boolean } {
  if (state.state !== "downloaded") return { go: false, ask: false };
  return { go: true, ask: !(answer && answer.app === true && answer.quiet === true) };
}

module.exports = { versionKey, newerThan, feedAddress, loopback, feedToUse, nextStep, reportDue, restartPlan } satisfies Api;
export type Api = { versionKey: typeof versionKey; newerThan: typeof newerThan; feedAddress: typeof feedAddress; loopback: typeof loopback; feedToUse: typeof feedToUse; nextStep: typeof nextStep; reportDue: typeof reportDue; restartPlan: typeof restartPlan };
