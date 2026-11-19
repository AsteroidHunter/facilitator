// the isolation guard (root isolation rules 1 to 4 and 13), run before every launch
// and spawn by the launch helper, scripts/dev.mjs and the hook's launch: a fixture
// port, a fixture board in the system temporary folder, every fixture variable set
// and pointing inside the fixture, the fixture's fake home, and an executable inside
// this worktree that is neither under /Applications nor the personal build
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");

const PROJECT = path.resolve(__dirname, "..", "..");
const WORKTREE = path.resolve(PROJECT, "..", "..");
const LIVE_PORTS = new Set(["8877", "8878"]);
const INSIDE_FIXTURE = ["FACILITATOR_APP_PROFILE", "FACILITATOR_APP_OPEN_LOG", "FACILITATOR_LOG_DIR",
  "FACILITATOR_APP_PATH_PREFIX"];
// the account's own profile folder (the downloaded app's), under the real home as the system reports
// it (os.userInfo, unlike os.homedir, ignores HOME)
const ACCOUNT_PROFILE = path.join(os.userInfo().homedir, "Library", "Application Support", "Facilitator");

function real(p?) {
  try { return fs.realpathSync(p); } catch (e) { return path.resolve(p); }
}

function within(child?, parent?) {
  const rel = path.relative(parent, child);
  return rel === "" || (!!rel && !rel.startsWith("..") && !path.isAbsolute(rel));
}

// the port a board's own data/run.config.json names, which the app reads when no
// FACILITATOR_APP_PORT is set
function configPort(checkout?) {
  try {
    const port = JSON.parse(fs.readFileSync(path.join(checkout, "data", "run.config.json"), "utf8")).port;
    return Number.isInteger(port) ? String(port) : "";
  } catch (e) {
    return "";
  }
}

// throws when a launch would break a rule; returns the fixture folder. a release build and
// a Facilitator Uno build keep their board in a folder of their own, which the run names
// (FACILITATOR_APP_BOARD) and which may lie anywhere inside the fixture, as the app's
// Application Support folder does on a person's Mac; the other builds run in the
// fixture's board
function checkLaunch({ env, executable, allowNoProfile = false }) {
  const fail = why => { throw new Error("isolation: " + why); };
  const release = executable.includes("/out/release-") || executable.includes("/out/uno/");
  if (release && !env.FACILITATOR_APP_BOARD) fail("a release or Uno build needs FACILITATOR_APP_BOARD, or it runs in the account's own folder");
  if (!release && env.FACILITATOR_APP_BOARD) fail("only a release or Uno build takes FACILITATOR_APP_BOARD");
  const port = String(env.FACILITATOR_APP_PORT || configPort(real(env.FACILITATOR_APP_BOARD || env.FACILITATOR_APP_CHECKOUT || "/")) || "");
  if (!port || LIVE_PORTS.has(port) || LIVE_PORTS.has(String(Number(port) + 1)))
    fail("the port must be a fixture's, never 8877 or 8878");
  if (env.FACILITATOR_TEST_PORT && env.FACILITATOR_TEST_PORT !== port) fail("the fixture's two port variables differ");
  const checkout = real(env.FACILITATOR_APP_BOARD || env.FACILITATOR_APP_CHECKOUT || "/");
  const tmp = real(os.tmpdir());
  let fixture = path.dirname(checkout);
  if (release) {
    fixture = checkout;
    while (path.dirname(fixture) !== tmp && path.dirname(fixture) !== fixture) fixture = path.dirname(fixture);
  }
  if (path.dirname(fixture) !== tmp || !path.basename(fixture).startsWith("facilitator-app-fixture-") ||
      path.basename(checkout) !== "board")
    fail("the board must be a fixture's board in the system temporary folder");
  for (const name of INSIDE_FIXTURE) {
    if (name === "FACILITATOR_APP_PROFILE" && allowNoProfile && !env[name]) continue;
    if (!env[name]) fail(`${name} is not set`);
    if (!within(path.resolve(env[name]), fixture) && !within(real(env[name]), fixture))
      fail(`${name} does not point inside the fixture`);
  }
  if (!env.HOME || !within(real(env.HOME), fixture)) fail("HOME must be the fixture's fake home");
  const exe = real(executable);
  if (!within(exe, real(WORKTREE))) fail("the executable must lie inside this worktree");
  if (exe.startsWith("/Applications/") || exe.includes("/out/owner/")) fail("never /Applications, never the personal build");
  return fixture;
}

function ownerProfileExists() {
  return fs.existsSync(ACCOUNT_PROFILE);
}

module.exports = { checkLaunch, ownerProfileExists, ACCOUNT_PROFILE, PROJECT, WORKTREE, within, real } satisfies Api;
export type Api = { checkLaunch: typeof checkLaunch; ownerProfileExists: typeof ownerProfileExists; ACCOUNT_PROFILE: typeof ACCOUNT_PROFILE; PROJECT: typeof PROJECT; WORKTREE: typeof WORKTREE; within: typeof within; real: typeof real };
