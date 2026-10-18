// one command file of the test channel (root S17, E17): what the hook asks the app
// to do. only while FACILITATOR_APP_PROFILE is set does the channel exist at all.
// full-screen, find and window are this build's own, no shared hook verbs:
// full-screen puts a window that was opened the way Finder opens it, with no driver
// attached, in or out of native full screen (refused in a background run); find
// opens Edit > Find with words in it and answers the count; window answers the
// window's id for a picture of that window alone (screencapture -l), its bounds and
// whether the app or the window ever took the focus
const path = require("node:path");

const VERBS = new Set(["probe", "close-window", "reopen", "reload", "quit-menu", "capture", "full-screen", "find",
                       "window"]);

function parseCommand(text) {
  let c;
  try {
    c = JSON.parse(text);
  } catch (e) {
    return { error: "the command is not JSON" };
  }
  if (!c || typeof c !== "object" || !VERBS.has(c.do)) return { error: "unknown verb" };
  if (c.do === "probe") {
    if (typeof c.file !== "string" || !path.isAbsolute(c.file) || !c.file.endsWith(".js"))
      return { error: "probe needs an absolute .js file" };
    return { verb: "probe", file: c.file };
  }
  if (c.do === "capture") {
    if (typeof c.path !== "string" || !path.isAbsolute(c.path) || !c.path.endsWith(".png"))
      return { error: "capture needs an absolute .png path" };
    return { verb: "capture", path: c.path };
  }
  if (c.do === "full-screen") {
    if (typeof c.on !== "boolean") return { error: "full-screen needs on: true or false" };
    return { verb: "full-screen", on: c.on };
  }
  if (c.do === "find") {
    if (typeof c.text !== "string" || !c.text) return { error: "find needs words" };
    return { verb: "find", text: c.text };
  }
  return { verb: c.do };
}

module.exports = { parseCommand, VERBS };
