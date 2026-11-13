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

module.exports = { setupOutcome, BUTTONS, LINKS, movesToApplications } satisfies Api;
export type Api = { setupOutcome: typeof setupOutcome; BUTTONS: typeof BUTTONS; LINKS: typeof LINKS; movesToApplications: typeof movesToApplications };
