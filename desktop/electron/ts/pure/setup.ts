// two decisions of the first-open setup, apart from electron so a test can read them.
// how the installer's end is answered: it ended well (exit 0), the person answered no to
// both agent questions or a yes whose agent is not signed in (exit 3, the installer's own
// word for those) or it stopped some other way (a failure, a download of the agent copies
// that did not finish, Ctrl+C, a closed terminal); and whether a release build moves
// itself into an Applications folder before it shows anything

// "done" starts the board; "check-again" and "try-again" keep the box and show a button
// with those words, which runs the whole installer again, its two questions too
function setupOutcome(code: number | null | undefined): "done" | "check-again" | "try-again" {
  if (code === 0) return "done";
  if (code === 3) return "check-again";
  return "try-again";
}

const BUTTONS = { "check-again": "Check again", "try-again": "Try again" };

// the only addresses the setup box opens, in the person's default browser and never in the
// app's window: the official install pages install.sh shows in the app to a person who
// answers no to both agent questions (keep in step with CLAUDE_CODE_URL and CODEX_URL there)
const LINKS = ["https://code.claude.com/docs/en/setup", "https://learn.chatgpt.com/docs/codex/cli"];

// only a release build, outside a test run, that is not already in an Applications
// folder (electron says so through app.isInApplicationsFolder) moves itself
function movesToApplications({ layout, testRun, inApplications }: MoveFacts): boolean {
  return layout === "app" && !testRun && !inApplications;
}

// what "Report to developer" sends for a run of the installer that stopped with Try again
// (failure-report.js), or null where there is nothing to report: a run that ended well or
// asked the person to Check again, and one the person cancelled themselves (Ctrl+C, which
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
  // DRAFT-WORDS: the raw error when the installer printed none
  return { step, reason, error: under || `The setup ended with exit status ${code}.`, lines: shown };
}

module.exports = { setupOutcome, BUTTONS, LINKS, movesToApplications, setupReport } satisfies Api;
export type Api = { setupOutcome: typeof setupOutcome; BUTTONS: typeof BUTTONS; LINKS: typeof LINKS; movesToApplications: typeof movesToApplications; setupReport: typeof setupReport };
