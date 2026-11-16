// Facilitator Uno at start, as rules, apart from electron so a test can read them. Uno is
// the maintainer's own build laid out as a downloaded copy is: its own name, app ID and
// settings folder (<appData>/Facilitator Uno), and a board folder inside that folder
// whose program a cloned folder copies in after each merge (facilitator _uno-program;
// app/uno.py names the same folder and record). what each kind of build does as it
// starts is one table here (startSteps), which every start step in main.js asks; a
// downloaded copy on an account that has Uno's folder steps aside before anything else
// (releaseBlocked, W1). W1 and W2 are fixed words, used exactly
const path: typeof import("node:path") = require("node:path");

const UNO_NAME = "Facilitator Uno";
// in Uno's board folder: the cloned folder its program is copied from (app/uno.py, RECORD)
const UNO_RECORD = "uno.json";
const UNO_RECORD_VERSION = 1;

// W1: a downloaded copy opened on an account that has Uno
const STEP_ASIDE = "Facilitator Uno is set up on this Mac account, so this copy of Facilitator won't open here.";
// W2: Uno opened before its board is set up
const NOT_SET_UP = "Facilitator Uno isn't set up yet. Set it up from your cloned folder, as desktop/electron/README.md says.";

// the steps of each kind of build at start. the test build (no layout) and the personal build
// (a cloned folder baked in) run the board from that folder as it is. a release build
// copies its program out of the bundle into its own board folder, with the Python copy and
// data/.venv beside it, shows the setup screen while its setup has not run (the screen also
// moves in a board set up earlier), checks an old folder moved in for 7 days and then sends
// it to the Trash, moves itself into Applications and updates itself. Uno is a release
// build but where its design says otherwise: its own settings folder, the program
// already in its board folder, W2 in place of the setup screen, and never the 7-day check
// with its Trash (the old folder is the person's cloned folder), the move into Applications
// or updates. every build carries Node (the board's operator runs the agents on it), which is no step of a
// kind: the app puts it in place at every start (node-copy.js)
const TEST: StartSteps = { stepAside: false, settingsFolder: null, program: null, setupMissing: null,
                           moveCheck: false, selfMove: false, updates: false };
const OWNER: StartSteps = { ...TEST };
const RELEASE: StartSteps = { stepAside: true, settingsFolder: null, program: "bundle", setupMissing: "setup",
                              moveCheck: true, selfMove: true, updates: true };
const UNO: StartSteps = { stepAside: false, settingsFolder: UNO_NAME, program: "present", setupMissing: "not-set-up",
                          moveCheck: false, selfMove: false, updates: false };

function startSteps(layout: Layout): StartSteps {
  if (layout === "app") return { ...RELEASE };
  if (layout === "uno") return { ...UNO };
  if (layout === "checkout") return { ...OWNER };
  return { ...TEST };
}

// Uno's own folder in a folder of application data: electron's settings for Uno, its
// board folder and the copy of its Python
function unoFolder(appData: string): string {
  return path.join(appData, UNO_NAME);
}

// the folder of application data a start looks in for Uno's folder: in a test run the
// folder holding the test profile, a scratch folder, never the account's; else electron's
// own (the account's ~/Library/Application Support)
function appDataFor(testProfile: string, appData: string): string {
  return testProfile ? path.dirname(path.resolve(testProfile)) : appData;
}

// whether this copy steps aside (W1): a build whose steps say so (a release build), on an
// account that has Uno's folder
function releaseBlocked(layout: Layout, unoFolderExists: boolean): boolean {
  return startSteps(layout).stepAside && unoFolderExists;
}

// the cloned folder a Uno board's uno.json names, from its text: {"version": 1,
// "checkout": <an absolute path>}, as app/uno.py writes it; null for anything else
function unoCheckoutOf(text: string | null): string | null {
  if (typeof text !== "string") return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || value.version !== UNO_RECORD_VERSION) return null;
  return typeof value.checkout === "string" && path.isAbsolute(value.checkout) ? value.checkout : null;
}

module.exports = { UNO_NAME, UNO_RECORD, STEP_ASIDE, NOT_SET_UP, startSteps, unoFolder, appDataFor, releaseBlocked, unoCheckoutOf } satisfies Api;
export type Api = { UNO_NAME: typeof UNO_NAME; UNO_RECORD: typeof UNO_RECORD; STEP_ASIDE: typeof STEP_ASIDE; NOT_SET_UP: typeof NOT_SET_UP; startSteps: typeof startSteps; unoFolder: typeof unoFolder; appDataFor: typeof appDataFor; releaseBlocked: typeof releaseBlocked; unoCheckoutOf: typeof unoCheckoutOf };
