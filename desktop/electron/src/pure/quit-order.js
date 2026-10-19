// the order of a quit (root S12), as data: which questions it asks, by how it
// started, before anything is ended. the terminal's "terminate running processes?"
// comes first, then the page's own "Leave site?" for unsaved file work, asked as the
// page is unloaded (leave-question.js); only once the page has gone are the
// terminal's shells ended and the guard told to quit. a signal is someone's own word
// to end the app, so it asks nothing
const STARTS = new Set(["menu", "signal"]);

function quitQuestions(start) {
  const how = STARTS.has(start) ? start : "menu";
  const asks = how !== "signal";
  return { terminal: asks, leave: asks };
}

module.exports = { quitQuestions, STARTS };
