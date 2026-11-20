// the decisions of the first-open setup, apart from electron so a test can read them.
// how the installer's end is answered: it ended well (exit 0), the person answered no to
// both plan questions (exit 3, the installer's own word for that), every other step is
// done and an agent the person said yes to is not signed in (exit 4: the app signs the
// person in itself, in a second box beside the install box), or it stopped some other way
// (a failure, a download of the agent copies that did not finish, Ctrl+C, a closed
// terminal); and whether a release build moves itself into an Applications folder before
// it shows anything. the sign-in box's constants, words and the addresses it may open are
// here too, each in one place, and Settings' sign-in in the agent's row (settings-sign-in.ts) draws
// the same box with the same words

// "done" starts the board; "check-again" and "try-again" keep the box and show a button
// with those words, which runs the whole installer again, its two questions too; "sign-in"
// shows no button: the app signs the person in, and then starts the board
function setupOutcome(code: number | null | undefined): "done" | "check-again" | "try-again" | "sign-in" {
  if (code === 0) return "done";
  if (code === 3) return "check-again";
  if (code === 4) return "sign-in";
  return "try-again";
}

const BUTTONS = { "check-again": "Check again", "try-again": "Try again" };

// the phone's steps in the same box (setup-view.ts, "Set up your phone": the bar's round button and Settings'
// Phone app row): app/phone-setup.sh runs `facilitator bridge setup`, then `facilitator bridge on` with its QR
// code, and a phone already set up goes straight to `bridge on`. exit 0 is done: the code is on show and the box
// stays, with Done, until the person puts it away; every other end (the script's own 3 when no phone was set up,
// a failure of either command, Ctrl+C) keeps the box with Try again, which runs the steps again. the box is never
// left but by its Close, so the person is never held in it
function phoneOutcome(code: number | null | undefined): "done" | "try-again" {
  return code === 0 ? "done" : "try-again";
}

// done is the button of a good end; wait the words of the installer's wait line, which the box shows while it has nothing yet to
// show (a draft)
const PHONE_WORDS = { done: "Done", wait: "Getting the QR code" };

// whether the phone has its password: the text of the board's data/bridge-auth.json (null where there is none) is the
// record bridge_auth.configured() (app/bridge_auth.py) reads, version 1 with a list of sessions; anything else is a phone not
// set up. a phone set up has its screen opened at once, with the code, and one not is asked about first
function phoneIsSetUp(text: string | null | undefined): boolean {
  if (typeof text !== "string") return false;
  try {
    const record = JSON.parse(text);
    return !!record && typeof record === "object" && record.version === 1 && Array.isArray(record.sessions);
  } catch (e) {
    return false;
  }
}

// the version the box shows under the logo: the board's own, as the label on its home page (app/index.html, the npversion
// element) has it, which is what Settings says "You are on" and what the build stamps the app with. a program copied into the
// board's folder after the app was built moves the label on while the app's own version stays the build's. "" where the text has
// no label
function boardVersionLabel(html: string | null | undefined): string {
  const label = typeof html === "string" ? /id="npversion">v([0-9]+\.[0-9]+\.[0-9]+)</.exec(html) : null;
  return label ? label[1] : "";
}

// the sign-in box's layout and motion, in one place. the app hands them to the page in its
// query and the page sets them as CSS variables before anything is drawn, so setup.css holds
// no copy. the box comes from the window's right edge (ENTER_FROM; "below" is the other way
// it may come, which is one change here). a window whose stage is narrower than
// 2 * PAIR_MIN_BOX_PX + PAIR_GAP_PX shows one box at a time
const SIGN_IN_LAYOUT = {
  PAIR_GAP_PX: 24,                         // the space between the two boxes
  SLIDE_MS: 300,                           // how long the slide in and out takes
  SLIDE_EASE: "cubic-bezier(0.25, 1, 0.5, 1)",
  ENTER_FROM: "right-edge" as "right-edge" | "below",   // where the sign-in box comes from
  FADE_MS: 160,                            // the fade in place of the slide, with Reduce motion
  PAIR_MIN_BOX_PX: 420,                    // the narrowest box the two-box layout is shown with
  DONE_HOLD_MS: 1200,                      // how long the done line shows before the next agent or the slide out
  // the box itself, which setup's page and Settings' row both draw (setup/sign-in-box.ts)
  BAR_PX: 60,                              // the bar at its top that holds the title (and the x, in Settings)
  BOX_PAD: { top: 6, side: 18, foot: 16 }, // the text block's room under the bar: above it, at the least at each side, below it
  FADE_UNDER_BAR_PX: 12,                   // the white fade under the bar, once the output has scrolled
  // the box in Settings' row (the Default orchestrator section, settings-sign-in.ts hands these over with the box's files)
  ROW_GAP_PX: 16,                          // the space between the agent's line and the box
  ROW_BOX_SHARE: 0.52,                     // the box's height as a share of the section's height
  ROW_MIN_BOX_PX: 186,                     // the box is never shorter: the bar, 6 px, four rows of text and 16 px
  SCROLL_MARGIN_PX: 14,                    // how far below the button the section scrolls to when the row opens
};

// the agents the sign-in knows by name, with their labels: Settings' sign-in opens its box for one of
// them even when the operator cannot be asked what it is called (the operator's own list is
// agents.CHOICE, in this order)
const SIGN_IN_AGENTS: Record<string, string> = { claude: "Claude Code", codex: "Codex" };

// every word the sign-in shows that the app writes, in one table so that a change is one edit;
// all approved but wentOn, which is still a draft. the installer's own are in install.sh
// ("4. Signing in" and the line under it). the programs' own lines (Claude Code's "Paste code
// here if prompted >", Codex's line about --device-auth) are theirs and show as they are
const SIGN_IN_WORDS = {
  // in the install box, written by the app
  signedIn: (label: string) => `✓ Signed in to ${label}.`,
  wentOn: (label: string) => `⊘ Going on without ${label}.`,   // a draft
  ready: "✦ Facilitator is ready!",
  starting: "Starting the board",
  couldNotStart: "⚠ Facilitator could not start the sign-in.",
  // at the top of the sign-in box, and the x in its bar (Settings'), which is read aloud
  close: "Close the sign-in",   // a draft
  title: (label: string) => `Sign in to ${label}`,
  waiting: {
    claude: "Your browser opens a sign-in page. Sign in with your Claude account, then come back here.",
    codex: "Your browser opens a sign-in page. Sign in with your ChatGPT account, then come back here.",
  } as Record<string, string>,
  freePlan: "Claude Code needs a paid Claude plan, Pro or higher.",
  // at the end of the sign-in box, after the program's own output; each failure after a warning sign
  failure: {
    notYet: (label: string) => `${label} is not signed in yet.`,
    stopped: "Sign-in stopped.",
    codexApiKey: "Codex is signed in with an API key. Facilitator needs your ChatGPT account.",
    claudeOtherWay: "Claude Code is signed in without a Claude plan. Facilitator needs your Claude account with a paid plan.",
    codexOtherWay: "Codex is signed in another way. Facilitator needs your ChatGPT account.",
    unread: "Facilitator could not check the sign-in.",
    notStarted: "The sign-in could not start.",
  },
  // under the sign-in box
  openAgain: "Open the page again",
  tryAgain: BUTTONS["try-again"],
  // under it after a failure, where another chosen agent remains: the question in place of Try
  // again, and its two answers (No gives Try again back)
  continueWithout: (label: string) => `Would you like to continue without ${label}?`,
  yes: "Yes",
  no: "No",
};

// the failure line the sign-in box shows once the program has ended and the operator's own
// read of the sign-in is not "ok", without its warning sign. the read decides; the exit only
// chooses the words for a program the person stopped (exit 130, or the interrupt itself)
function signInLine(state: string, name: string, label: string, code: number | null, signal = 0): string {
  const failure = SIGN_IN_WORDS.failure;
  if (state === "unread") return failure.unread;
  if (state === "api-key") return name === "codex" ? failure.codexApiKey : failure.notYet(label);
  if (state === "other-way") return name === "codex" ? failure.codexOtherWay : failure.claudeOtherWay;
  return code === 130 || signal === 2 ? failure.stopped : failure.notYet(label);
}

// the only sign-in pages the box opens, in the person's default browser, while a sign-in
// program runs: Claude Code's sign-in goes through claude.com, claude.ai and
// platform.claude.com, Codex's through auth.openai.com. https only, no user name, password or
// port, and the host exactly one of these
const SIGN_IN_HOSTS = ["claude.com", "claude.ai", "platform.claude.com", "auth.openai.com"];
function isSignInAddress(url: unknown): boolean {
  if (typeof url !== "string") return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (e) {
    return false;
  }
  return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port &&
    SIGN_IN_HOSTS.includes(parsed.hostname);
}

// a line the app writes into the install box in the installer's own look: its mark (the
// tick, the warning sign) in the colour the installer gives it, then the words, and a line end
const MARK_COLOURS: Record<string, string> = { "✓": "\x1b[32m", "✦": "\x1b[32m", "⊘": "\x1b[2m" };
function installLine(text: string): string {
  const colour = MARK_COLOURS[text[0]];
  return (colour ? colour + text[0] + "\x1b[0m" + text.slice(1) : text) + "\r\n";
}

// the only addresses the setup box opens, in the person's default browser and never in the
// app's window: the plan pages install.sh shows in the app to a person who answers no to
// both plan questions (keep in step with CLAUDE_PLANS_URL and CHATGPT_PLANS_URL there)
const LINKS = ["https://claude.com/pricing", "https://chatgpt.com/pricing"];

// only a release build, outside a test run, that is not already in an Applications
// folder (electron says so through app.isInApplicationsFolder) moves itself. electron's
// answer counts every Applications folder: its source (electron_bundle_mover.mm in
// shell/browser/ui/cocoa, read at v44.11.3) is true for a bundle under any domain's
// Applications folder, /Applications and the personal ~/Applications the move into the
// app falls back to, and for a bundle with an Applications folder anywhere in its path.
// A copy in ~/Applications never moves itself, so nothing here looks at paths
function movesToApplications({ layout, testRun, inApplications }: MoveFacts): boolean {
  return layout === "app" && !testRun && !inApplications;
}

// what "Report to developer" sends for a run of the installer that stopped with Try again
// (failure-report.js), or null where there is nothing to report: a run that ended well, asked
// the person to Check again or went on to the sign-in, and one the person cancelled themselves (Ctrl+C, which
// the installer ends with status 130, or the interrupt itself). output is what the box
// showed. where it failed is the last step title the box showed (a line with a line of
// rules under it, as the installer's section draws one); the reason is the stop line it
// showed (the installer's own, after its warning sign), else the last line; the raw error
// is what the installer printed under that stop line, else the exit status; and the box's
// last lines go as they were
const SETUP_STEP = "setup";
const RULES = /^─+$/;
const ESCAPE_CODES = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g;
function setupReport(output: string, code: number | null, signal = 0): ReportFields | null {
  if (setupOutcome(code) !== "try-again" || code === 130 || signal === 2) return null;
  // each line as the box shows it: escape codes out, and a line drawn over (\r) as it ended
  const lines = String(output || "").replace(ESCAPE_CODES, "").split("\n")
    .map(line => line.split("\r").filter(part => part !== "").pop() || "").map(line => line.replace(/\s+$/, ""));
  let step = SETUP_STEP;
  for (let i = 0; i + 1 < lines.length; i++) if (lines[i].trim() && RULES.test(lines[i + 1].trim())) step = `${SETUP_STEP}: ${lines[i].trim()}`;
  let at = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i].startsWith("⚠ ")) at = i;
  const shown = lines.filter(line => line.trim());
  const reason = at >= 0 ? lines[at].slice(2).trim() : (shown.length ? shown[shown.length - 1].trim() : "");
  const under = at >= 0 ? lines.slice(at + 1).filter(line => line.trim()).join("\n") : "";
  return { step, reason, error: under || `The setup ended with exit status ${code}.`, lines: shown };
}

module.exports = { setupOutcome, phoneOutcome, phoneIsSetUp, boardVersionLabel, PHONE_WORDS, BUTTONS, LINKS, movesToApplications, setupReport, SIGN_IN_LAYOUT, SIGN_IN_WORDS, SIGN_IN_AGENTS, SIGN_IN_HOSTS,
                   isSignInAddress, signInLine, installLine } satisfies Api;
export type Api = { setupOutcome: typeof setupOutcome; phoneOutcome: typeof phoneOutcome; phoneIsSetUp: typeof phoneIsSetUp; boardVersionLabel: typeof boardVersionLabel; PHONE_WORDS: typeof PHONE_WORDS; BUTTONS: typeof BUTTONS; LINKS: typeof LINKS; movesToApplications: typeof movesToApplications; setupReport: typeof setupReport; SIGN_IN_LAYOUT: typeof SIGN_IN_LAYOUT; SIGN_IN_WORDS: typeof SIGN_IN_WORDS; SIGN_IN_AGENTS: typeof SIGN_IN_AGENTS; SIGN_IN_HOSTS: typeof SIGN_IN_HOSTS; isSignInAddress: typeof isSignInAddress; signInLine: typeof signInLine; installLine: typeof installLine };
