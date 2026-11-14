// a development launch on a fresh fixture (E18): electron from node_modules with
// this project as its one argument, exactly the fixture's environment plus the
// electron cache, and nothing of this script's own. it waits until the app exits or
// --seconds pass (default 60), sends SIGTERM to the pid it started, and removes the
// fixture. --no-profile, for step 4.17 only, leaves FACILITATOR_APP_PROFILE out and
// reports the app's exit status, which must be 2: a development launch without a
// test profile refuses before any window
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { CACHE, DEV_EXECUTABLE, PROJECT } from "./env.mjs";

const require = createRequire(import.meta.url);
const { checkLaunch, ownerProfileExists }: IsolationHelpers = require("../tests/helpers/isolation.cts");
const { makeFixture, removeFixture }: FixtureHelpers = require("../tests/helpers/fixture.cts");

const argv = process.argv.slice(2);
const noProfile = argv.includes("--no-profile");
const at = argv.indexOf("--seconds");
const seconds = at >= 0 ? Number(argv[at + 1]) : 60;

// the personal build's profile folder, before and after (E17's isolation check)
const ownerProfile: { before: boolean; after: boolean | null } = { before: ownerProfileExists(), after: null };
const info = makeFixture();
const env = { ...info.env };
if (noProfile) delete env.FACILITATOR_APP_PROFILE;
let status: ChildExit | null = null;
try {
  checkLaunch({ env, executable: DEV_EXECUTABLE, allowNoProfile: noProfile });
  const child = spawn(DEV_EXECUTABLE, [PROJECT], { env: { ...env, electron_config_cache: CACHE },
                                                    stdio: ["ignore", "inherit", "inherit"] });
  const began = Date.now();
  status = await new Promise<ChildExit>(resolve => {
    const timer = setTimeout(() => { child.kill("SIGTERM"); }, seconds * 1000);
    child.on("exit", (code, signal) => { clearTimeout(timer); resolve({ code, signal, ms: Date.now() - began }); });
  });
} finally {
  // the app's guard stops the fixture's server on its way out; give it the time
  await new Promise(done => setTimeout(done, noProfile ? 0 : 3000));
  try { removeFixture(info); } catch (e) { console.error(String(e.message || e)); }
}
ownerProfile.after = ownerProfileExists();
console.log(JSON.stringify({ noProfile, exit: status, ownerProfileExists: ownerProfile }));
process.exit(noProfile ? (status && status.code === 2 && !ownerProfile.after ? 0 : 1) : 0);
