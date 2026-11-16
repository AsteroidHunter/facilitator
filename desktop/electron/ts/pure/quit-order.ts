// the order of a quit (root S12), as data: which questions it asks, by how it
// started, before anything is ended. the terminal's "terminate running processes?"
// comes first, then "Quit Facilitator?" while agents are listening, then the page's
// own "Leave site?" for unsaved file work, asked as the page is unloaded
// (leave-question.js); only once the page has gone are the terminal's shells ended
// and the guard told to quit, which stops the board. how a quit starts:
//   menu        the app's own Quit, from its menu, the Dock or the menu bar item
//   signal      SIGTERM or SIGINT: someone's own word to end the app, so nothing is asked
//   quit-asked  facilitator stop, which the person typed: no agents question
//   shutdown    the Mac logging out, restarting or shutting down: no agents
//               question, so it never holds that up
//   replace     facilitator restart bringing in a new copy of the app: the board
//               keeps running for the new copy, so no agents question, and the
//               guard is told to detach instead of quit
//   update      Restart now on the "Update ready" pop-up: the updater restarts the app
//               onto the version it downloaded. the agents are the operator's, and it
//               keeps them and the board running across the restart, so no agents
//               question, and the guard is told to detach as for a replace
const STARTS = new Set(["menu", "signal", "quit-asked", "shutdown", "replace", "update"]);

function quitQuestions(start: string): QuitAsks {
  const how = STARTS.has(start) ? start : "menu";
  const asks = how !== "signal";
  return { terminal: asks, agents: how === "menu", leave: asks };
}

// whether this quit leaves the board, the operator and the agents running for a new copy of the app
const keepsBoard: (start: string) => boolean = start => start === "replace" || start === "update";

// the projects whose agents would lose the board: an agent listening on it, or a
// card of it claimed, from the board's own /state
function lanesAtStake(state: UncheckedJson | null): number {
  if (!state || typeof state !== "object") return 0;
  const listening = state.listening && typeof state.listening === "object" ? state.listening : {};
  const busy = state.busy && typeof state.busy === "object" ? state.busy : {};
  const lanes = new Set([...Object.keys(listening).filter(lane => listening[lane]),
                         ...Object.keys(busy).filter(lane => busy[lane])]);
  return lanes.size;
}

// the agents question's words for n projects
function agentsQuestion(n: number): { message: string; detail: string; buttons: string[]; checkboxLabel: string } {
  return {
    message: "Quit Facilitator?",
    detail: `Quitting also stops the agents this app started, and the board. Agents listening on ${n} project${n === 1 ? "" : "s"} ` +
            "lose the board, and your phone can't reach it until you open Facilitator again. " +
            "Workers they started carry on when you open Facilitator again.",
    buttons: ["Quit", "Cancel"],
    checkboxLabel: "Don't ask again",
  };
}

// a launch right after a replace: the closing copy notes in the profile whether its
// window was shown, and the new copy, opened within REPLACED_MS, starts the same way
// without making itself the active app. anything older or unreadable is no replace
const REPLACED_MS = 120000;

function replacedLaunch(text: string | null, now: number): { hidden: boolean } | null {
  if (typeof text !== "string") return null;
  try {
    const note = JSON.parse(text);
    if (!note || !Number.isFinite(note.t) || now - note.t < 0 || now - note.t > REPLACED_MS) return null;
    return { hidden: note.hidden === true };
  } catch (e) {
    return null;
  }
}

module.exports = { quitQuestions, lanesAtStake, agentsQuestion, keepsBoard, replacedLaunch, REPLACED_MS, STARTS } satisfies Api;
export type Api = { quitQuestions: typeof quitQuestions; lanesAtStake: typeof lanesAtStake; agentsQuestion: typeof agentsQuestion; keepsBoard: typeof keepsBoard; replacedLaunch: typeof replacedLaunch; REPLACED_MS: typeof REPLACED_MS; STARTS: typeof STARTS };
