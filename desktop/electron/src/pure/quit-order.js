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
const STARTS = new Set(["menu", "signal", "quit-asked", "shutdown"]);

function quitQuestions(start) {
  const how = STARTS.has(start) ? start : "menu";
  const asks = how !== "signal";
  return { terminal: asks, agents: how === "menu", leave: asks };
}

// the projects whose agents would lose the board: an agent listening on it, or a
// card of it claimed, from the board's own /state
function lanesAtStake(state) {
  if (!state || typeof state !== "object") return 0;
  const listening = state.listening && typeof state.listening === "object" ? state.listening : {};
  const busy = state.busy && typeof state.busy === "object" ? state.busy : {};
  const lanes = new Set([...Object.keys(listening).filter(ow => listening[ow]),
                         ...Object.keys(busy).filter(ow => busy[ow])]);
  return lanes.size;
}

// the agents question's words for n projects
function agentsQuestion(n) {
  return {
    message: "Quit Facilitator?",
    detail: `The board stops: the agents listening on ${n} project${n === 1 ? "" : "s"} lose it, and your phone ` +
            "cannot reach it until you open Facilitator again.",
    buttons: ["Quit", "Cancel"],
    checkboxLabel: "Don't ask again",
  };
}

module.exports = { quitQuestions, lanesAtStake, agentsQuestion, STARTS };
