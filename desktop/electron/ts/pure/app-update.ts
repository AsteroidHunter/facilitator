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

// the address the updater is pointed at while the board is down, with no board to name one: the release
// feed's own address the app carries (expected); in a test run only the loopback address the test names
function bundledFeed(expected: string | null, testRun: boolean, named: string): string | null {
  if (testRun) return loopback(named) ? named : null;
  return expected || null;
}

// whether the board's "updates off" setting (the updatecheck entry of its settings file, "0" when off) is set,
// read from the file's text with no board: only a file that says so is off; one that cannot be read, is not
// settings or holds no such entry is not, since a board that cannot start is the case the check is for
function updatesOff(text: unknown): boolean {
  if (typeof text !== "string") return false;
  try {
    const values = (JSON.parse(text) as UncheckedJson | null)?.values;
    return !!values && typeof values === "object" && values.updatecheck === "0";
  } catch (e) {
    return false;
  }
}

// what the updater does while the board is down: check at once, then again once recheckMs has passed since the
// last check was asked for (the board's own look is not there to say when a newer version was found, and
// Squirrel compares the versions itself); nothing while a check or a download is under way or one is downloaded
function bundledStep(state: UpdaterState, now: number, askedAt: number | null, recheckMs: number): { do: "check" | "none" } {
  if (state.state === "checking" || state.state === "downloading" || state.state === "downloaded") return { do: "none" };
  if (askedAt !== null && now - askedAt < recheckMs) return { do: "none" };
  return { do: "check" };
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

// what Restart now does, given where the updater stands: go only with a downloaded update. no question about
// the agents comes with it: the operator keeps them running across the restart
function restartPlan(state: UpdaterState): { go: boolean } {
  return { go: state.state === "downloaded" };
}

// the lines the person's Check for Updates answers with, in the app menu and in Settings alike. the failed line
// names no cause, since the look that failed (the board's, GitHub's, the update file's) is not told apart. the
// page's own copy of it (UPDATE_CHECK_FAILED in card-logic.js, for an answer that never came) is kept equal by a test
const CHECK_LINES = {
  failed: "Facilitator could not check for updates. Try again later.",
  current: (version: string | null) => (version ? `Facilitator is up to date. You have ${version}.` : "Facilitator is up to date."),
  downloading: (latest: string) => `Facilitator ${latest} was found. It is downloading now, and Facilitator will tell you when it is ready.`,
  downloaded: (latest: string) => `Facilitator ${latest} is downloaded. Restart Facilitator to start using it.`,
  notStarted: (latest: string) => `Facilitator ${latest} was found. The download has not started yet.`,
  downloadFailed: (latest: string) => `Facilitator ${latest} was found, but it could not be downloaded. Facilitator will try again tomorrow.`,
  notTheApp: "This copy of Facilitator is not the downloaded app, so it does not update itself.",
};

// what one answer of the board's look at once (POST /update/look) came to, and its line. the updater's state is read
// after it was asked about the version the look found (app-update.js, checkNow), and counts only when it is about that
// version. an answer that never came, or a look that failed or was not made, is the failed line; a look that found
// nothing newer than the app's own is the current line, with the version the board shows
function checkResult(answer: UncheckedJson | null, state: UpdaterState, appVersion: string): CheckResult {
  if (!answer || answer.ok !== true || answer.outcome !== "ok") return { kind: "failed", line: CHECK_LINES.failed };
  const latest = typeof answer.latest === "string" && newerThan(answer.latest, appVersion) ? answer.latest : null;
  if (!latest) {
    const shown = typeof answer.version === "string" && versionKey(answer.version) ? answer.version : "v" + appVersion;
    return { kind: "current", line: CHECK_LINES.current(shown) };
  }
  const word = state.version === latest ? state.state : null;
  if (word === "downloaded") return { kind: "downloaded", latest, line: CHECK_LINES.downloaded(latest) };
  if (word === "checking" || word === "downloading") return { kind: "downloading", latest, line: CHECK_LINES.downloading(latest) };
  if (word === "failed") return { kind: "download-failed", latest, line: CHECK_LINES.downloadFailed(latest) };
  return { kind: "found", latest, line: CHECK_LINES.notStarted(latest) };
}

module.exports = { versionKey, newerThan, feedAddress, loopback, feedToUse, bundledFeed, updatesOff, bundledStep, nextStep, reportDue, restartPlan, CHECK_LINES, checkResult } satisfies Api;
export type Api = { versionKey: typeof versionKey; newerThan: typeof newerThan; feedAddress: typeof feedAddress; loopback: typeof loopback; feedToUse: typeof feedToUse; bundledFeed: typeof bundledFeed; updatesOff: typeof updatesOff; bundledStep: typeof bundledStep; nextStep: typeof nextStep; reportDue: typeof reportDue; restartPlan: typeof restartPlan; CHECK_LINES: typeof CHECK_LINES; checkResult: typeof checkResult };
